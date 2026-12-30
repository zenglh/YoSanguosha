import type { DisplayMessage, DisplayPayload, ServerMessage } from '../../protocol';

/**
 * 每物理连接一个 ConnectionChannel：跨重开单调的 `seq` / `requestId`、`ack` 水位与有界 FIFO。
 * 只认 `OutboundPort`（同步 trySend + close），不懂 ws / http。入队即序列化、不 await 网络。
 */

export interface OutboundPort {
  /** 尝试立即交给传输层；返回 false 表示传输层此刻塞不进（帧留在 channel 队列，等 `flush()`）。 */
  trySend(text: string): boolean;
  close(code: number, reason: string): void;
}

export interface ChannelOptions {
  /** 出站队列帧上限（默认 1024） */
  readonly maxFrames?: number;
  /** 出站队列字节上限（默认 8 MiB） */
  readonly maxBytes?: number;
}

export const DEFAULT_MAX_OUTBOX_FRAMES = 1024;
export const DEFAULT_MAX_OUTBOX_BYTES = 8 * 1024 * 1024;

/** WebSocket 关闭码（传输层端口用；核心只透传数字）。 */
export const CloseCode = {
  normal: 1000,
  unsupportedData: 1003,
  policy: 1008,
  tooBig: 1009,
  internal: 1011,
} as const;

type ControlMessage = Exclude<ServerMessage, DisplayMessage>;

interface QueuedFrame {
  readonly text: string;
  readonly bytes: number;
}

/** UTF-8 字节数（不依赖 Buffer / TextEncoder，保持传输无关）。 */
export function utf8ByteLength(text: string): number {
  let bytes = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      i += 1;
    } else bytes += 3;
  }
  return bytes;
}

export class ConnectionChannel {
  private seqCounter = 0;
  private requestCounter = 0;
  private ackSeqValue = 0;
  private queue: QueuedFrame[] = [];
  private queuedBytesValue = 0;
  private closedValue = false;
  private overflowed = false;

  /** ack 水位推进后触发（RemoteHumanAgent 借此释放等待中的 prompt）。由当前 GameSession 设置。 */
  onAck: ((ackSeq: number) => void) | null = null;
  /** 队列超限（慢消费者）时触发一次；由 SessionHost 设置。 */
  onOverflow: (() => void) | null = null;
  /** 通道被关闭（任一方）时触发一次；由 SessionHost 设置以回收连接级资源。 */
  onClosed: (() => void) | null = null;

  constructor(
    private readonly port: OutboundPort,
    private readonly options: ChannelOptions = {},
  ) {}

  private get maxFrames(): number {
    return this.options.maxFrames ?? DEFAULT_MAX_OUTBOX_FRAMES;
  }

  private get maxBytes(): number {
    return this.options.maxBytes ?? DEFAULT_MAX_OUTBOX_BYTES;
  }

  /** 最后一个已分配展示 seq（0 = 尚未分配） */
  get lastAssignedSeq(): number {
    return this.seqCounter;
  }

  get ackSeq(): number {
    return this.ackSeqValue;
  }

  get closed(): boolean {
    return this.closedValue;
  }

  get queuedFrames(): number {
    return this.queue.length;
  }

  get queuedBytes(): number {
    return this.queuedBytesValue;
  }

  /** 不复用的请求 ID（跨重开延续，`p1,p2...`） */
  nextRequestId(): string {
    this.requestCounter += 1;
    return `p${this.requestCounter}`;
  }

  /**
   * 入队一条展示帧：同步分配 `seq`、序列化并尝试交给传输层；不 await。
   * 返回分配的 seq（连接已关闭时返回当前水位且不入队）。
   */
  pushDisplay(payload: DisplayPayload): number {
    if (this.closedValue) return this.seqCounter;
    this.seqCounter += 1;
    const seq = this.seqCounter;
    const frame = { ...payload, seq } as DisplayMessage;
    this.deliver(JSON.stringify(frame));
    return seq;
  }

  /** 连接/请求相关帧（hello/targets/error/bye）：不占 seq；走同一 FIFO。 */
  sendControl(frame: ControlMessage): void {
    if (this.closedValue) return;
    this.deliver(JSON.stringify(frame));
  }

  /** 关闭前的最后一条控制帧（bye/error）：绕过积压队列直接尝试一次，发不出去也就算了。 */
  sendControlFinal(frame: ControlMessage): void {
    if (this.closedValue) return;
    try {
      this.port.trySend(JSON.stringify(frame));
    } catch {
      // 传输层已断开：best-effort
    }
  }

  private deliver(text: string): void {
    const bytes = utf8ByteLength(text);
    if (this.queue.length > 0) {
      this.enqueueOrOverflow(text, bytes);
      return;
    }
    let accepted: boolean;
    try {
      accepted = this.port.trySend(text);
    } catch {
      accepted = false;
    }
    if (accepted) return;
    this.enqueueOrOverflow(text, bytes);
  }

  private enqueueOrOverflow(text: string, bytes: number): void {
    if (this.queue.length + 1 > this.maxFrames || this.queuedBytesValue + bytes > this.maxBytes) {
      this.triggerOverflow();
      return;
    }
    this.queue.push({ text, bytes });
    this.queuedBytesValue += bytes;
  }

  private triggerOverflow(): void {
    if (this.overflowed || this.closedValue) return;
    this.overflowed = true;
    const handler = this.onOverflow;
    if (handler) handler();
    else this.closeTransport(CloseCode.policy, 'slow-consumer');
  }

  /** 传输层表示已可继续写入时调用：按 FIFO 冲刷队列。 */
  flush(): void {
    while (!this.closedValue && this.queue.length > 0) {
      const head = this.queue[0]!;
      let accepted: boolean;
      try {
        accepted = this.port.trySend(head.text);
      } catch {
        accepted = false;
      }
      if (!accepted) break;
      this.queue.shift();
      this.queuedBytesValue -= head.bytes;
    }
  }

  /**
   * 客户端累计 ack：只推进展示水位，幂等不倒退；超过已分配最大 seq 或 < 1 为非法。
   * 推进后同步通知当前会话检查 pending prompt 释放。
   */
  acknowledge(seq: number): 'ok' | 'invalid' {
    if (!Number.isInteger(seq) || seq < 1 || seq > this.seqCounter) return 'invalid';
    if (seq <= this.ackSeqValue) return 'ok';
    this.ackSeqValue = seq;
    this.onAck?.(this.ackSeqValue);
    return 'ok';
  }

  /** 传输层已断开：标记关闭并清队列（不再调 port.close）。幂等。 */
  markClosedFromRemote(): void {
    if (this.closedValue) return;
    this.closedValue = true;
    this.queue = [];
    this.queuedBytesValue = 0;
    this.onAck = null;
    this.onOverflow = null;
    const closed = this.onClosed;
    this.onClosed = null;
    if (closed) closed();
  }

  /** 服务端主动关闭：标记关闭、清队列与回调，再让传输层关闭物理连接。幂等。 */
  closeTransport(code: number, reason: string): void {
    if (this.closedValue) return;
    this.markClosedFromRemote();
    try {
      this.port.close(code, reason);
    } catch {
      // 传输层已断开：忽略
    }
  }
}
