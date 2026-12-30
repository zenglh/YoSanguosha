import type { DisplayMessage, GameEvent } from '../../protocol';
import { eventHoldMs, type Pace } from './pace';
import { transientKindFor } from './playback';
import type { ClientAction, ClientState } from './store';

/**
 * phase46 B §4.3：展示帧 FIFO 回放 + 累计 ack（纯控制器，时钟/调度/render/store 全注入）。
 *
 * 常态：队首一帧 → 应用 store reducer → 同步 render → (afterPaint / hold) → ack 最高连续已呈现 seq。
 * - ack 绝不是「收到即发」：必须 render 到可决策/可见并等完该帧停留；
 * - started/gameOver/promptClosed/单独 log：render 后过一帧 afterPaint 即 ack；
 * - prompt：记录本地显示单调时刻 shownAt 后 render，过一帧 afterPaint 才 ack（不套动画 hold）；
 * - event：按 v2 kind/motion 查 pace 得 holdMs；render → 等满 hold → 清瞬态（如需）→ 再 render → ack；
 *   hold=0 的 event 同普通帧走 afterPaint；
 * - event 的 hold 进行中，后续 log 帧一到立即应用并追加渲染（不改 hold、不重播动画），计入该拍结束后的累计 ack；
 * - 五谷 grace-distribution：只应用 store 不单独 render/hold；随后 log 缓冲不 render；到 grace-finished
 *   一次 render 最新完整状态 + 累积日志，再停 700/360ms 后累计 ack；
 * - 缺口/旧 epoch：缺口 fail-closed（停定时器、清队列、store 进入 protocol-error、通知 onFault）；
 *   旧 epoch 回调按 token+epoch 丢弃。
 */

export interface RenderInfo {
  readonly frame: DisplayMessage['t'] | 'state-changed';
  readonly seq?: number;
  readonly event?: GameEvent;
  readonly settled?: boolean;
  /** 五谷批次收口/缓冲快照整批呈现 */
  readonly batch?: boolean;
  /** event hold 进行中到达的 log：仅追加日志，不重播动画/不打断焦点 */
  readonly duringHold?: boolean;
}

export interface ReplayScheduler {
  scheduleTimeout(fn: () => void, ms: number): unknown;
  cancelScheduledTimeout(handle: unknown): void;
  /** 浏览器一帧调度（rAF 或兼容；确保 render 已提交） */
  afterPaint(fn: () => void): unknown;
  cancelAfterPaint?(handle: unknown): void;
}

export interface ReplayClock {
  now(): number;
}

export interface ReplayOptions {
  readonly scheduler: ReplayScheduler;
  readonly clock: ReplayClock;
  readonly getState: () => ClientState;
  readonly dispatch: (action: ClientAction) => void;
  readonly render: (state: ClientState, info: RenderInfo) => void;
  readonly pace: () => Pace;
  readonly onFault?: (reason: string) => void;
}

export class ReplayRunner {
  private epoch = -1;
  private lastAcceptedSeq = 0;
  private renderedSeq = 0;
  private ackedSeq = 0;
  private queue: DisplayMessage[] = [];
  private busy = false;
  private holdingEvent = false;
  private holdingEventSeq: number | undefined;
  private distributionBuffered = false;
  private stepToken = 0;
  private holdHandle: unknown;
  private paintHandle: unknown;

  constructor(private readonly options: ReplayOptions) {}

  get queueLength(): number {
    return this.queue.length;
  }

  get isBusy(): boolean {
    return this.busy;
  }

  get bufferedDistribution(): boolean {
    return this.distributionBuffered;
  }

  get acceptedSeq(): number {
    return this.lastAcceptedSeq;
  }

  get presentedSeq(): number {
    return this.renderedSeq;
  }

  get ackedWatermark(): number {
    return this.ackedSeq;
  }

  /** 入站展示帧（已经过 parseServerMessage）：FIFO seq 校验、重复幂等忽略、缺口 fail-closed */
  enqueue(message: DisplayMessage): void {
    const state = this.options.getState();
    if (state.connection.phase === 'disconnected' || state.connection.phase === 'protocol-error' || state.connection.phase === 'idle') {
      return;
    }
    if (state.connection.epoch !== this.epoch) this.resetForEpoch(state.connection.epoch);

    const seq = message.seq;
    if (seq <= this.lastAcceptedSeq) return; // dup ≤ last 幂等
    if (seq !== this.lastAcceptedSeq + 1) {
      this.failGap(seq);
      return;
    }
    this.lastAcceptedSeq = seq;

    // event hold 进行中到达的 log：立即应用并追加渲染（不打断 hold、不改队列顺序）
    if (this.busy && this.holdingEvent && message.t === 'log' && this.holdingEventSeq !== undefined && message.seq === this.holdingEventSeq + 1 && !this.distributionBuffered) {
      this.applyLogDuringHold(message);
      return;
    }
    this.queue.push(message);
    this.pump();
  }

  /** 断开/bye/致命错误/返回设置时调用：取消 hold/afterPaint、清队列与批次缓冲 */
  abort(): void {
    this.cancelPending();
    this.queue = [];
    this.busy = false;
    this.holdingEvent = false;
    this.holdingEventSeq = undefined;
    this.distributionBuffered = false;
  }

  private resetForEpoch(epoch: number): void {
    this.cancelPending();
    this.epoch = epoch;
    this.lastAcceptedSeq = 0;
    this.renderedSeq = 0;
    this.ackedSeq = 0;
    this.queue = [];
    this.busy = false;
    this.holdingEvent = false;
    this.holdingEventSeq = undefined;
    this.distributionBuffered = false;
  }

  private cancelPending(): void {
    this.stepToken += 1;
    if (this.holdHandle !== undefined) {
      this.options.scheduler.cancelScheduledTimeout(this.holdHandle);
      this.holdHandle = undefined;
    }
    if (this.paintHandle !== undefined) {
      this.options.scheduler.cancelAfterPaint?.(this.paintHandle);
      this.paintHandle = undefined;
    }
  }

  private failGap(seq: number): void {
    const expected = this.lastAcceptedSeq + 1;
    const reason = `seq-gap: expected ${expected}, got ${seq}`;
    const epoch = this.epoch;
    this.cancelPending();
    this.queue = [];
    this.busy = false;
    this.holdingEvent = false;
    this.holdingEventSeq = undefined;
    this.distributionBuffered = false;
    this.options.dispatch({ type: 'local/protocolError', reason, epoch });
    this.options.onFault?.(reason);
  }

  private alive(token: number): boolean {
    if (token !== this.stepToken) return false;
    const state = this.options.getState();
    return state.connection.epoch === this.epoch && state.connection.phase !== 'disconnected' && state.connection.phase !== 'protocol-error' && state.connection.phase !== 'idle';
  }

  private dispatchFrame(message: DisplayMessage): void {
    this.options.dispatch({ type: 'server', epoch: this.epoch, message });
  }

  private ack(seq: number): void {
    if (seq <= this.ackedSeq) return;
    const state = this.options.getState();
    const clamped = Math.min(seq, state.wire.lastQueuedSeq);
    if (clamped <= this.ackedSeq) return;
    this.ackedSeq = clamped;
    this.options.dispatch({ type: 'local/ack', seq: clamped });
  }

  private scheduleHold(token: number, ms: number, fn: () => void): void {
    this.holdingEvent = true;
    this.holdHandle = this.options.scheduler.scheduleTimeout(() => {
      this.holdHandle = undefined;
      if (!this.alive(token)) return;
      fn();
    }, ms);
  }

  private scheduleAfterPaint(token: number, fn: () => void): void {
    this.paintHandle = this.options.scheduler.afterPaint(() => {
      this.paintHandle = undefined;
      if (!this.alive(token)) return;
      fn();
    });
  }

  private finishFrame(): void {
    this.busy = false;
    this.pump();
  }

  private applyLogDuringHold(message: Extract<DisplayMessage, { t: 'log' }>): void {
    this.dispatchFrame(message);
    this.renderedSeq = message.seq;
    // 只追加日志/字幕，不重播已播动画、不打断焦点；不触碰 hold 定时器
    this.options.render(this.options.getState(), { frame: 'log', seq: message.seq, duringHold: true });
  }

  private pump(): void {
    if (this.busy) return;
    const message = this.queue.shift();
    if (!message) return;
    const state = this.options.getState();
    if (state.connection.epoch !== this.epoch || state.connection.phase === 'disconnected' || state.connection.phase === 'protocol-error' || state.connection.phase === 'idle') {
      this.queue = [];
      return;
    }
    this.busy = true;
    const token = ++this.stepToken;

    const event = message.t === 'event' ? message.event : undefined;
    const isDistribution = event?.kind === 'state-changed' && event.motion === 'grace-distribution';
    const isGraceFinished = event?.kind === 'grace-finished';

    // 五谷批次缓冲期间若来了非 log / 非 finished 的帧：先把已缓冲的完整状态（含日志）呈现出来，再处理新帧
    if (this.distributionBuffered && message.t !== 'log' && !isDistribution && !isGraceFinished) {
      this.distributionBuffered = false;
      this.renderedSeq = message.seq - 1;
      this.options.render(this.options.getState(), { frame: 'state-changed', batch: true });
    }

    this.dispatchFrame(message);
    const after = this.options.getState();
    if (after.connection.phase === 'protocol-error' || after.connection.phase === 'disconnected' || after.connection.epoch !== this.epoch) {
      this.busy = false;
      this.queue = [];
      return;
    }

    if (isDistribution) {
      // 只更新 store.viewer/记录待呈现状态；不单独 render/hold/ack
      this.distributionBuffered = true;
      this.finishFrame();
      return;
    }
    if (message.t === 'log' && this.distributionBuffered) {
      // 批次内 log 先缓冲（已追加进 store.logs），等 grace-finished 一次呈现
      this.finishFrame();
      return;
    }

    switch (message.t) {
      case 'prompt': {
        const shownAt = this.options.clock.now();
        this.options.dispatch({ type: 'local/markPromptShown', requestId: message.requestId, shownAt });
        this.renderedSeq = message.seq;
        this.options.render(this.options.getState(), { frame: 'prompt', seq: message.seq });
        this.scheduleAfterPaint(token, () => {
          this.ack(this.renderedSeq);
          this.finishFrame();
        });
        return;
      }
      case 'event': {
        if (isGraceFinished) this.distributionBuffered = false;
        this.renderedSeq = message.seq;
        const hold = eventHoldMs(this.options.pace(), message.event);
        this.options.render(after, {
          frame: 'event',
          seq: message.seq,
          event: message.event,
          ...(isGraceFinished ? { batch: true } : {}),
        });
        if (hold > 0) {
          this.holdingEventSeq = message.seq;
          this.scheduleHold(token, hold, () => {
            this.holdingEvent = false;
            this.holdingEventSeq = undefined;
            const transient = transientKindFor(message.event);
            if (transient === 'aim' || transient === 'effect') {
              this.options.dispatch({ type: 'local/settleTransient', kind: transient });
            }
            this.options.render(this.options.getState(), {
              frame: 'event',
              seq: message.seq,
              event: message.event,
              settled: true,
              ...(isGraceFinished ? { batch: true } : {}),
            });
            this.ack(this.renderedSeq);
            this.finishFrame();
          });
          return;
        }
        this.scheduleAfterPaint(token, () => {
          this.ack(this.renderedSeq);
          this.finishFrame();
        });
        return;
      }
      case 'started':
      case 'gameOver':
      case 'promptClosed':
      case 'log':
      default: {
        this.renderedSeq = message.seq;
        this.options.render(after, { frame: message.t, seq: message.seq });
        this.scheduleAfterPaint(token, () => {
          this.ack(this.renderedSeq);
          this.finishFrame();
        });
        return;
      }
    }
  }
}
