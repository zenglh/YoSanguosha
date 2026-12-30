import type { OutboundPort } from '../../../src/server/session/channel';
import type { ConnectionHandle } from '../../../src/server/session/host';
import { SessionHost } from '../../../src/server/session/host';
import type { SessionHostOptions } from '../../../src/server/session/host';
import { FakeClock } from './fake-clock';

export const TEST_TOKEN = 'T'.repeat(43);

function raceTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error(label));
    }, ms);
    (timer as { unref?: () => void }).unref?.();
    promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}


export interface ClosedInfo {
  readonly code: number;
  readonly reason: string;
}

export type ReceivedFrame = Record<string, unknown> & { t: string };

export interface MemoryClientOptions {
  /** 只保留原始文本供隐私/体积扫描（仍解析用于 waitFor） */
  readonly rawOnly?: boolean;
  /** 前 N 帧可发送，之后 trySend 返回 false（慢消费者注入） */
  readonly acceptFirst?: number;
}

/** 内存 transport 客户端：直接接 SessionHost，全部帧按序记录、可阻塞发送。 */
export class MemoryClient {
  readonly rawFrames: string[] = [];
  readonly frames: ReceivedFrame[] = [];
  readonly handle: ConnectionHandle;
  closed: ClosedInfo | null = null;
  /** true = 传输层阻塞（trySend 返回 false，帧留在 channel 队列） */
  blocked = false;
  private acceptedCount = 0;
  private readonly buffer: ReceivedFrame[] = [];
  private readonly backlog: ReceivedFrame[] = [];
  private backlogClosed: ClosedInfo | null = null;
  private wake: (() => void) | null = null;
  private readonly acceptFirst: number | undefined;

  constructor(host: SessionHost, options: MemoryClientOptions = {}) {
    this.acceptFirst = options.acceptFirst;
    const port: OutboundPort = {
      trySend: (text: string): boolean => {
        if (this.blocked) return false;
        if (this.acceptFirst !== undefined && this.acceptedCount >= this.acceptFirst) return false;
        this.acceptedCount += 1;
        this.rawFrames.push(text);
        const frame = JSON.parse(text) as ReceivedFrame;
        this.frames.push(frame);
        this.backlog.push(frame);
        this.wake?.();
        return true;
      },
      close: (code: number, reason: string): void => {
        if (this.closed) return;
        this.closed = { code, reason };
        this.backlogClosed = this.closed;
        this.wake?.();
      },
    };
    this.handle = host.accept(port);
  }

  sendRaw(raw: string): void {
    this.handle.receive(raw);
  }

  send(message: Record<string, unknown>): void {
    this.handle.receive(JSON.stringify({ v: 3, ...message }));
  }

  sendMessage(message: Record<string, unknown>): void {
    this.handle.receive(JSON.stringify(message));
  }

  /** 物理断开（模拟 ws close 事件） */
  disconnect(): void {
    this.handle.close();
  }

  hello(token: string = TEST_TOKEN): void {
    this.send({ t: 'hello', client: { kind: 'test', version: '0.1.0' }, token });
  }

  ack(seq: number): void {
    this.send({ t: 'ack', seq });
  }

  /** 已收到的最大展示 seq（0 表示无） */
  get lastSeq(): number {
    let max = 0;
    for (const frame of this.frames) {
      const seq = frame.seq;
      if (typeof seq === 'number' && seq > max) max = seq;
    }
    return max;
  }

  private async pull(): Promise<ReceivedFrame | 'closed'> {
    for (;;) {
      const next = this.backlog.shift();
      if (next) return next;
      if (this.backlogClosed) return 'closed';
      await new Promise<void>((resolve) => {
        const previous = this.wake;
        this.wake = () => {
          this.wake = null;
          previous?.();
          resolve();
        };
      });
    }
  }

  /**
   * 等下一帧满足 predicate（不匹配的帧留在缓冲里，后续 waitFor/next 仍按原顺序可见）。
   * 默认最多等 5000ms 真实时间（只在测试死锁时兜底；规则/计时测试不靠它等时长）。
   */
  async waitFor(predicate: (frame: ReceivedFrame) => boolean, timeoutMs = 5000): Promise<ReceivedFrame> {
    for (;;) {
      const index = this.buffer.findIndex(predicate);
      if (index >= 0) return this.buffer.splice(index, 1)[0]!;
      if (this.backlog.some(predicate)) {
        const item = await this.pull();
        if (item === 'closed') throw new Error('connection closed while waiting for frame');
        this.buffer.push(item);
        continue;
      }
      if (this.backlogClosed) throw new Error('connection closed while waiting for frame');
      const raced = await raceTimeout(this.pull(), timeoutMs, 'timed out waiting for matching frame');
      if (raced === 'closed') throw new Error('connection closed while waiting for frame');
      this.buffer.push(raced);
    }
  }

  async waitForType(t: string, timeoutMs = 5000): Promise<ReceivedFrame> {
    return this.waitFor((frame) => frame.t === t, timeoutMs);
  }

  /** 按到达顺序取下一帧（先取缓冲，再取 backlog） */
  async next(timeoutMs = 5000): Promise<ReceivedFrame> {
    if (this.buffer.length > 0) return this.buffer.shift()!;
    const raced = await raceTimeout(this.pull(), timeoutMs, 'timed out waiting for next frame');
    if (raced === 'closed') throw new Error('connection closed before next frame');
    return raced;
  }

  /** 等连接关闭信息（已关闭立即返回） */
  async waitClosed(timeoutMs = 5000): Promise<ClosedInfo> {
    if (this.closed) return this.closed;
    const started = Date.now();
    for (;;) {
      if (this.closed) return this.closed;
      if (Date.now() - started > timeoutMs) throw new Error('timed out waiting for close');
      await new Promise<void>((resolve) => {
        const previous = this.wake;
        this.wake = () => {
          this.wake = null;
          previous?.();
          resolve();
        };
      });
    }
  }

  /** 当前缓冲（未消费）帧文本 —— 隐私扫描用全部 rawFrames 而非仅已消费 */
  get allFrames(): readonly ReceivedFrame[] {
    return this.frames;
  }
}

export interface MemoryHarnessOptions extends SessionHostOptions {
  readonly client?: MemoryClientOptions;
}

/** 建一个带 fake clock 的内存宿主 + 连接工厂。 */
export function createMemoryHost(options: MemoryHarnessOptions = {}): {
  clock: FakeClock;
  host: SessionHost;
  connect: (clientOptions?: MemoryClientOptions) => MemoryClient;
} {
  const { client: _client, ...hostOptions } = options;
  const clock = hostOptions.clock instanceof FakeClock ? hostOptions.clock : new FakeClock();
  const host = new SessionHost({ token: TEST_TOKEN, clock, scheduler: clock, ...hostOptions });
  return {
    clock,
    host,
    connect: (clientOptions: MemoryClientOptions = {}) => new MemoryClient(host, { ..._client, ...clientOptions }),
  };
}

/** 已 hello（已收到 server hello）的便捷客户端。 */
export async function connectAndHello(
  connect: () => MemoryClient,
  token: string = TEST_TOKEN,
): Promise<MemoryClient> {
  const client = connect();
  client.hello(token);
  await client.waitForType('hello');
  return client;
}
