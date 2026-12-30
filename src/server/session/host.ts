import { randomBytes, timingSafeEqual } from 'node:crypto';
import { parseClientMessage } from '../../protocol';
import type { Answer, ErrorCode, ErrorRef, ServerMessage, StartSetup } from '../../protocol';
import type { ConnectionChannel, OutboundPort } from './channel';
import { CloseCode, ConnectionChannel as Channel, utf8ByteLength } from './channel';
import type { Clock, Scheduler, TimerHandle } from './clock';
import { createNodeScheduler, systemClock } from './clock';
import { GameSession } from './game-session';

/**
 * 进程级 SessionHost（phase45）：连接准入、令牌、配额、TTL、慢消费者与关停。
 * 传输无关：只认 `OutboundPort`；ws/http 只在 transport 适配层。每连接至多一个单人局、连接间完全隔离。
 */

export const DEFAULT_MAX_SESSIONS = 8;
export const DEFAULT_HELLO_TIMEOUT_MS = 5000;
export const DEFAULT_IDLE_TIMEOUT_MS = 30000;
export const DEFAULT_FINISHED_TIMEOUT_MS = 300000;
export const DEFAULT_MAX_INBOUND_BYTES = 65536;
export const DEFAULT_SERVER_VERSION = 'sanguosha-server/0.1.0';

export interface SessionHostOptions {
  /** 进程级随机令牌；缺省用 node:crypto.randomBytes(32).base64url 生成 */
  readonly token?: string;
  readonly serverVersion?: string;
  readonly clock?: Clock;
  readonly scheduler?: Scheduler;
  readonly maxSessions?: number;
  readonly helloTimeoutMs?: number;
  readonly idleTimeoutMs?: number;
  readonly finishedTimeoutMs?: number;
  readonly maxOutboxFrames?: number;
  readonly maxOutboxBytes?: number;
  readonly maxInboundBytes?: number;
  readonly randomSeed?: () => number;
  /** 服务端诊断（stderr）；只写最小会话/错误码，不含 token/手牌/raw payload */
  readonly logError?: (message: string) => void;
}

export interface ConnectionHandle {
  readonly connectionId: string;
  readonly channel: ConnectionChannel;
  /** 传输层收到一条文本帧时调用（raw 是 UTF-8 文本） */
  receive(raw: string): void;
  /** 传输层物理关闭（close 事件）时调用；幂等 */
  close(): void;
}

interface Connection {
  readonly id: string;
  readonly channel: Channel;
  readonly port: OutboundPort;
  authenticated: boolean;
  started: boolean;
  closed: boolean;
  session: GameSession | null;
  helloTimer: TimerHandle | null;
  idleTimer: TimerHandle | null;
  finishedTimer: TimerHandle | null;
}

type ControlMessage = Exclude<ServerMessage, Extract<ServerMessage, { seq: number }>>;

function safeTokenEqual(given: string, expected: string): boolean {
  const a = Buffer.from(given, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) {
    // 长度不同仍做一次等长比较，避免长度差提前返回
    timingSafeEqual(b, b);
    return false;
  }
  return timingSafeEqual(a, b);
}

export class SessionHost {
  readonly token: string;
  readonly clock: Clock;
  readonly scheduler: Scheduler;
  private readonly serverVersion: string;
  private readonly maxSessions: number;
  private readonly helloTimeoutMs: number;
  private readonly idleTimeoutMs: number;
  private readonly finishedTimeoutMs: number;
  private readonly maxOutboxFrames: number;
  private readonly maxOutboxBytes: number;
  private readonly maxInboundBytes: number;
  private readonly randomSeed: (() => number) | undefined;
  private readonly logError: ((message: string) => void) | undefined;
  private readonly connections = new Map<string, Connection>();
  private connectionCounter = 0;
  private gameCounter = 0;
  private shut = false;

  constructor(options: SessionHostOptions = {}) {
    this.token = options.token ?? randomBytes(32).toString('base64url');
    this.clock = options.clock ?? systemClock;
    this.scheduler = options.scheduler ?? createNodeScheduler();
    this.serverVersion = options.serverVersion ?? DEFAULT_SERVER_VERSION;
    this.maxSessions = options.maxSessions ?? DEFAULT_MAX_SESSIONS;
    this.helloTimeoutMs = options.helloTimeoutMs ?? DEFAULT_HELLO_TIMEOUT_MS;
    this.idleTimeoutMs = options.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS;
    this.finishedTimeoutMs = options.finishedTimeoutMs ?? DEFAULT_FINISHED_TIMEOUT_MS;
    this.maxOutboxFrames = options.maxOutboxFrames ?? 1024;
    this.maxOutboxBytes = options.maxOutboxBytes ?? 8 * 1024 * 1024;
    this.maxInboundBytes = options.maxInboundBytes ?? DEFAULT_MAX_INBOUND_BYTES;
    this.randomSeed = options.randomSeed;
    this.logError = options.logError;
  }

  /** 已建立的（未关闭）连接数（测试用） */
  get connectionCount(): number {
    return this.connections.size;
  }

  /** 已通过 hello 的连接数（含已开局；测试用） */
  get authenticatedCount(): number {
    let count = 0;
    for (const conn of this.connections.values()) if (conn.authenticated && !conn.closed) count += 1;
    return count;
  }

  /** 接入一条新的物理连接（transport 在 ws 连接建立时调用）。返回句柄给 transport 喂帧/物理关闭。 */
  accept(port: OutboundPort): ConnectionHandle {
    if (this.shut) throw new Error('SessionHost is shut down');
    this.connectionCounter += 1;
    const id = `c${this.connectionCounter}`;
    const channel = new Channel(port, { maxFrames: this.maxOutboxFrames, maxBytes: this.maxOutboxBytes });
    const conn: Connection = {
      id,
      channel,
      port,
      authenticated: false,
      started: false,
      closed: false,
      session: null,
      helloTimer: null,
      idleTimer: null,
      finishedTimer: null,
    };
    this.connections.set(id, conn);
    channel.onOverflow = () => this.handleOverflow(conn);
    channel.onClosed = () => this.cleanup(conn);
    conn.helloTimer = this.scheduler.setTimeout(() => this.onHelloTimeout(conn), this.helloTimeoutMs);
    return {
      connectionId: id,
      channel,
      receive: (raw: string) => this.receive(conn, raw),
      close: () => {
        conn.channel.markClosedFromRemote();
      },
    };
  }

  /** 关停：给所有连接尽力发 bye{server-shutdown} 并释放；幂等。 */
  shutdown(): void {
    if (this.shut) return;
    this.shut = true;
    for (const conn of [...this.connections.values()]) {
      if (conn.closed) continue;
      conn.channel.sendControl({ v: 2, t: 'bye', reason: 'server-shutdown' });
      conn.channel.closeTransport(CloseCode.normal, 'server-shutdown');
    }
    for (const conn of [...this.connections.values()]) this.cleanup(conn);
  }

  // ── 入站 ────────────────────────────────────────────────────────────────────

  private receive(conn: Connection, raw: string): void {
    if (conn.closed || conn.channel.closed) return;
    if (typeof raw !== 'string') {
      this.fatal(conn, 'INVALID_MESSAGE', 'expected text frame');
      return;
    }
    if (utf8ByteLength(raw) > this.maxInboundBytes) {
      conn.channel.sendControlFinal({ v: 2, t: 'error', code: 'PAYLOAD_TOO_LARGE', message: 'frame too large' });
      conn.channel.closeTransport(CloseCode.tooBig, 'payload-too-large');
      return;
    }
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      if (!conn.authenticated) this.fatal(conn, 'UNAUTHENTICATED', 'hello required');
      else this.fatal(conn, 'INVALID_MESSAGE', 'malformed json');
      return;
    }
    const parsed = parseClientMessage(json);
    if (!parsed.ok) {
      if (parsed.code === 'UNSUPPORTED_VERSION') {
        this.fatal(conn, 'UNSUPPORTED_VERSION', parsed.message);
        return;
      }
      if (!conn.authenticated) {
        // 首帧必须是合法 v1 hello：形状/缺字段/缺 token 都按未认证处理，不泄露细节
        this.fatal(conn, 'UNAUTHENTICATED', 'hello required');
        return;
      }
      if (conn.authenticated && (parsed.code === 'INVALID_ANSWER' || parsed.code === 'INVALID_SETUP' || parsed.code === 'INVALID_ACK' || parsed.code === 'INVALID_QUERY')) {
        // 语义型入站错误：回稳定错误码但不关闭连接、不结清/不改变当前状态
        this.sendError(conn, parsed.code, parsed.message, this.refForCode(parsed.code, json));
        return;
      }
      this.fatal(conn, parsed.code, parsed.message);
      return;
    }
    const msg = parsed.value;

    if (!conn.authenticated) {
      if (msg.t !== 'hello') {
        this.fatal(conn, 'UNAUTHENTICATED', 'hello required');
        return;
      }
      this.handleHello(conn, msg.token);
      return;
    }

    switch (msg.t) {
      case 'hello':
        this.fatal(conn, 'INVALID_MESSAGE', 'duplicate hello');
        return;
      case 'resume':
        this.sendError(conn, 'RESUME_UNSUPPORTED', 'resume is not supported in protocol v2', { command: 'resume' });
        return;
      case 'ack':
        if (conn.channel.acknowledge(msg.seq) === 'invalid') {
          this.sendError(conn, 'INVALID_ACK', 'ack exceeds assigned seq or is below 1', { command: 'ack' });
        }
        return;
      case 'start':
        this.handleStart(conn, msg.setup);
        return;
      case 'answer':
        this.handleAnswer(conn, msg.requestId, msg.answer);
        return;
      case 'cancel':
        this.handleCancel(conn, msg.requestId);
        return;
      case 'queryTargets':
        this.handleQueryTargets(conn, msg.queryId, msg.requestId, msg.optionId, msg.selectedSeats);
        return;
      case 'restart':
        this.handleRestart(conn);
        return;
      case 'leave':
        conn.channel.sendControl({ v: 2, t: 'bye', reason: 'left' });
        conn.channel.closeTransport(CloseCode.normal, 'left');
        return;
      default:
        this.fatal(conn, 'INVALID_MESSAGE', 'unsupported command');
    }
  }

  private refForCode(code: ErrorCode, json: unknown): ErrorRef | undefined {
    const raw = typeof json === 'object' && json !== null ? (json as Record<string, unknown>) : {};
    const idOf = (value: unknown): string | undefined =>
      typeof value === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(value) ? value : undefined;
    if (code === 'INVALID_ANSWER') {
      const requestId = idOf(raw.requestId);
      return requestId ? { command: 'answer', requestId } : { command: 'answer' };
    }
    if (code === 'INVALID_SETUP') return { command: 'start' };
    if (code === 'INVALID_ACK') return { command: 'ack' };
    if (code === 'INVALID_QUERY') {
      const queryId = idOf(raw.queryId);
      const requestId = idOf(raw.requestId);
      return { command: 'queryTargets', ...(requestId ? { requestId } : {}), ...(queryId ? { queryId } : {}) };
    }
    return undefined;
  }

  private handleHello(conn: Connection, token: string): void {
    if (!safeTokenEqual(token, this.token)) {
      this.fatal(conn, 'UNAUTHENTICATED', 'authentication failed');
      return;
    }
    if (this.authenticatedCount >= this.maxSessions) {
      this.fatal(conn, 'SESSION_LIMIT', 'too many sessions');
      return;
    }
    if (conn.helloTimer !== null) {
      this.scheduler.clearTimeout(conn.helloTimer);
      conn.helloTimer = null;
    }
    conn.authenticated = true;
    conn.channel.sendControl({
      v: 2,
      t: 'hello',
      protocol: 2,
      serverVersion: this.serverVersion,
      connectionId: conn.id,
      resumable: false,
    });
    conn.idleTimer = this.scheduler.setTimeout(() => this.onIdleTimeout(conn), this.idleTimeoutMs);
  }

  private handleStart(conn: Connection, setup: StartSetup): void {
    if (conn.session) {
      this.sendError(conn, 'ALREADY_STARTED', 'game already started on this connection', { command: 'start' });
      return;
    }
    const ref: { current: GameSession | null } = { current: null };
    const deps = {
      channel: conn.channel,
      clock: this.clock,
      scheduler: this.scheduler,
      nextGameId: () => {
        this.gameCounter += 1;
        return `g${this.gameCounter}`;
      },
      ...(this.randomSeed ? { randomSeed: this.randomSeed } : {}),
      onFinished: () => {
        if (ref.current !== null && conn.session === ref.current && !conn.closed) this.scheduleFinished(conn);
      },
      ...(this.logError ? { logError: this.logError } : {}),
    };
    const session = new GameSession(deps);
    ref.current = session;
    if (!session.start(setup)) {
      session.dispose();
      this.sendError(conn, 'INVALID_SETUP', 'invalid setup', { command: 'start' });
      return;
    }
    conn.session = session;
    conn.started = true;
    if (conn.idleTimer !== null) {
      this.scheduler.clearTimeout(conn.idleTimer);
      conn.idleTimer = null;
    }
  }

  private handleAnswer(conn: Connection, requestId: string, answer: Answer): void {
    const session = conn.session;
    if (!session) {
      this.sendError(conn, 'NOT_STARTED', 'game not started', { command: 'answer', requestId });
      return;
    }
    const result = session.handleAnswer(requestId, answer);
    if (!result.ok) {
      this.sendError(conn, result.code, result.code === 'STALE_REQUEST' ? 'request is not active' : 'answer is not valid for this prompt', {
        command: 'answer',
        requestId,
      });
    }
  }

  private handleCancel(conn: Connection, requestId: string): void {
    const session = conn.session;
    if (!session) {
      this.sendError(conn, 'NOT_STARTED', 'game not started', { command: 'cancel', requestId });
      return;
    }
    const result = session.handleCancel(requestId);
    if (!result.ok) {
      this.sendError(conn, 'STALE_REQUEST', 'request is not active', { command: 'cancel', requestId });
    }
  }

  private handleQueryTargets(
    conn: Connection,
    queryId: string,
    requestId: string,
    optionId: string,
    selectedSeats: readonly number[],
  ): void {
    const session = conn.session;
    const ref: ErrorRef = { command: 'queryTargets', queryId, requestId };
    if (!session) {
      this.sendError(conn, 'NOT_STARTED', 'game not started', ref);
      return;
    }
    const result = session.handleQueryTargets(requestId, optionId, selectedSeats);
    if (!result.ok) {
      this.sendError(conn, 'INVALID_QUERY', 'target query is not valid for the active prompt', ref);
      return;
    }
    conn.channel.sendControl({ v: 2, t: 'targets', queryId, requestId, optionId, legalSeats: result.legalSeats });
  }

  private handleRestart(conn: Connection): void {
    const session = conn.session;
    if (!session) {
      this.sendError(conn, 'NOT_STARTED', 'game not started', { command: 'restart' });
      return;
    }
    if (!session.canRestart()) {
      this.sendError(conn, 'NOT_FINISHED', 'game has not finished', { command: 'restart' });
      return;
    }
    this.clearFinishedTimer(conn);
    if (!session.restart()) {
      this.sendError(conn, 'NOT_FINISHED', 'game has not finished', { command: 'restart' });
    }
  }

  // ── 计时器/清理 ──────────────────────────────────────────────────────────────

  private onHelloTimeout(conn: Connection): void {
    conn.helloTimer = null;
    if (conn.closed || conn.authenticated) return;
    conn.channel.sendControlFinal({ v: 2, t: 'error', code: 'UNAUTHENTICATED', message: 'hello timeout' });
    conn.channel.closeTransport(CloseCode.policy, 'hello-timeout');
  }

  private onIdleTimeout(conn: Connection): void {
    conn.idleTimer = null;
    if (conn.closed || conn.started || conn.session) return;
    conn.channel.sendControlFinal({ v: 2, t: 'bye', reason: 'idle-expired' });
    conn.channel.closeTransport(CloseCode.normal, 'idle-expired');
  }

  private scheduleFinished(conn: Connection): void {
    this.clearFinishedTimer(conn);
    conn.finishedTimer = this.scheduler.setTimeout(() => {
      conn.finishedTimer = null;
      if (conn.closed) return;
      if (conn.session?.state !== 'finished') return;
      conn.channel.sendControlFinal({ v: 2, t: 'bye', reason: 'finished-expired' });
      conn.channel.closeTransport(CloseCode.normal, 'finished-expired');
    }, this.finishedTimeoutMs);
  }

  private clearFinishedTimer(conn: Connection): void {
    if (conn.finishedTimer !== null) {
      this.scheduler.clearTimeout(conn.finishedTimer);
      conn.finishedTimer = null;
    }
  }

  private handleOverflow(conn: Connection): void {
    if (conn.closed) return;
    const final: ControlMessage = { v: 2, t: 'bye', reason: 'slow-consumer' };
    conn.channel.sendControlFinal({ v: 2, t: 'error', code: 'SLOW_CONSUMER', message: 'outbox limit exceeded' });
    conn.channel.sendControlFinal(final);
    conn.channel.closeTransport(CloseCode.policy, 'slow-consumer');
  }

  private cleanup(conn: Connection): void {
    if (conn.closed) return;
    conn.closed = true;
    if (conn.helloTimer !== null) {
      this.scheduler.clearTimeout(conn.helloTimer);
      conn.helloTimer = null;
    }
    if (conn.idleTimer !== null) {
      this.scheduler.clearTimeout(conn.idleTimer);
      conn.idleTimer = null;
    }
    this.clearFinishedTimer(conn);
    const session = conn.session;
    conn.session = null;
    session?.dispose();
    this.connections.delete(conn.id);
  }

  private sendError(conn: Connection, code: ErrorCode, message: string, ref?: ErrorRef): void {
    conn.channel.sendControl({ v: 2, t: 'error', code, message, ...(ref ? { ref } : {}) });
  }

  /** 立即回复错误并关闭（协议/鉴权失败）。 */
  private fatal(conn: Connection, code: ErrorCode, message: string): void {
    conn.channel.sendControlFinal({ v: 2, t: 'error', code, message });
    conn.channel.closeTransport(
      code === 'PAYLOAD_TOO_LARGE' ? CloseCode.tooBig : CloseCode.policy,
      code.toLowerCase(),
    );
  }
}

