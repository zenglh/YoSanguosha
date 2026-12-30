import type { BotTransport } from './protocol-bot';
import type { ReceivedFrame } from './memory-client';

export interface ClosedInfo {
  readonly code: number;
  readonly reason: string;
}

/** 真实 WebSocket 客户端的最小传输适配（满足 ProtocolBot 的 BotTransport）。 */
export class SocketTransport implements BotTransport {
  readonly frames: ReceivedFrame[] = [];
  readonly raw: string[] = [];
  closed: ClosedInfo | null = null;
  private readonly backlog: ReceivedFrame[] = [];
  private pending: { resolve: (frame: ReceivedFrame) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> } | null = null;
  private closedWaiters: ((info: ClosedInfo) => void)[] = [];
  private errorValue: Error | null = null;

  constructor(private readonly socketSend: (text: string) => void) {}

  pushRaw(text: string): void {
    this.raw.push(text);
    const frame = JSON.parse(text) as ReceivedFrame;
    this.frames.push(frame);
    if (this.pending) {
      const pending = this.pending;
      this.pending = null;
      clearTimeout(pending.timer);
      pending.resolve(frame);
    } else {
      this.backlog.push(frame);
    }
  }

  markClosed(code: number, reason: string): void {
    if (this.closed) return;
    this.closed = { code, reason };
    if (this.pending) {
      const pending = this.pending;
      this.pending = null;
      clearTimeout(pending.timer);
      pending.reject(new Error(`socket closed (${code} ${reason})`));
    }
    for (const waiter of this.closedWaiters.splice(0)) waiter(this.closed);
  }

  markError(error: Error): void {
    this.errorValue = error;
    if (this.pending) {
      const pending = this.pending;
      this.pending = null;
      clearTimeout(pending.timer);
      pending.reject(this.errorValue);
    }
  }

  next(timeoutMs = 5000): Promise<ReceivedFrame> {
    const queued = this.backlog.shift();
    if (queued) return Promise.resolve(queued);
    if (this.closed) return Promise.reject(new Error(`socket closed (${this.closed.code} ${this.closed.reason})`));
    if (this.errorValue) return Promise.reject(this.errorValue);
    return new Promise<ReceivedFrame>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending = null;
        reject(new Error('timed out waiting for ws frame'));
      }, timeoutMs);
      (timer as { unref?: () => void }).unref?.();
      this.pending = { resolve, reject, timer };
    });
  }

  send(message: Record<string, unknown>): void {
    this.socketSend(JSON.stringify({ v: 3, ...message }));
  }

  ack(seq: number): void {
    this.send({ t: 'ack', seq });
  }

  waitClosed(timeoutMs = 5000): Promise<ClosedInfo> {
    if (this.closed) return Promise.resolve(this.closed);
    return new Promise<ClosedInfo>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('timed out waiting for ws close')), timeoutMs);
      (timer as { unref?: () => void }).unref?.();
      this.closedWaiters.push((info) => {
        clearTimeout(timer);
        resolve(info);
      });
    });
  }

  waitFor(predicate: (frame: ReceivedFrame) => boolean, timeoutMs = 5000): Promise<ReceivedFrame> {
    const found = this.frames.find(predicate);
    if (found) return Promise.resolve(found);
    return new Promise<ReceivedFrame>((resolve, reject) => {
      const started = Date.now();
      const tick = (): void => {
        const hit = this.frames.find(predicate);
        if (hit) {
          resolve(hit);
          return;
        }
        if (this.closed || Date.now() - started > timeoutMs) {
          reject(new Error('timed out waiting for ws frame predicate'));
          return;
        }
        setTimeout(tick, 5);
      };
      tick();
    });
  }
}

/* eslint-disable @typescript-eslint/no-explicit-any */
type NodeWsLike = {
  on(event: string, listener: (...args: any[]) => void): void;
  send(text: string): void;
  close(code?: number, reason?: string): void;
  terminate(): void;
};

export function attachNodeWs(ws: NodeWsLike): SocketTransport {
  const transport = new SocketTransport((text) => ws.send(text));
  ws.on('message', (data: { toString(encoding: string): string }, isBinary: boolean) => {
    if (isBinary) return;
    transport.pushRaw(data.toString('utf8'));
  });
  ws.on('close', (code: number, reason: { toString(encoding: string): string }) => {
    transport.markClosed(code, reason ? reason.toString('utf8') : '');
  });
  // 错误事件可能在 close 之前到达；保持连接状态由 close 处理
  ws.on('error', () => undefined);
  return transport;
}

export function attachGlobalWs(socket: {
  addEventListener(type: string, listener: (event: any) => void): void;
  send(data: string): void;
}): SocketTransport {
  const transport = new SocketTransport((text) => socket.send(text));
  socket.addEventListener('message', (event: { data: unknown }) => {
    const data = event.data;
    if (typeof data === 'string') transport.pushRaw(data);
    else if (data instanceof ArrayBuffer) transport.pushRaw(Buffer.from(data).toString('utf8'));
    else if (ArrayBuffer.isView(data)) transport.pushRaw(Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString('utf8'));
  });
  socket.addEventListener('close', (event: { code: number; reason: string }) => {
    transport.markClosed(event.code, event.reason ?? '');
  });
  socket.addEventListener('error', () => transport.markError(new Error('global websocket error')));
  return transport;
}
/* eslint-enable @typescript-eslint/no-explicit-any */
