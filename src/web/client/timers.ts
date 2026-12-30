import type { PromptTimer } from '../../protocol';
import { UNLIMITED_LABEL, formatCountdown } from './setup';

/**
 * 本地倒计时显示（phase44；phase46 B 纯层）。
 *
 * 只是展示：锚点是本地渲染时刻 `shownAt`（单调时钟，由调用方注入），不是服务端绝对 deadline。
 * 到 0 只显示 0/等待，不发送任何 answer/cancel/fallback；真正超时/托管只由服务端
 * `promptClosed{reason:'timeout'}` 或后续事件驱动。不限时没有任何 ticker，也不代答。
 */

export const COUNTDOWN_TICK_MS = 200;

export type TimerAnchor =
  | { readonly mode: 'finite'; readonly timeoutMs: 30000 | 60000 | 120000; readonly shownAt: number }
  | { readonly mode: 'unlimited' };

export interface TimerDisplay {
  readonly mode: 'none' | 'unlimited' | 'finite';
  /** 有限档总时长（进度条总长）；不限时/无询问不出现 */
  readonly countdownMs?: number;
  /** 「剩余 N 秒」或「不限时」；无询问不出现 */
  readonly countdownLabel?: string;
  /** 剩余毫秒（夹在 [0, total]）；仅供显示/样式 */
  readonly remainingMs?: number;
  /** 剩余比例 [0,1]；有限档才有 */
  readonly progress?: number;
  /** 有限档本地读数已到 0（仍只显示、不提交） */
  readonly expired: boolean;
}

/** 展示锚点：有限档从本地 now 起计满；不限时无锚点时刻 */
export function startTimerAnchor(timer: PromptTimer, now: number): TimerAnchor {
  if (timer.mode === 'finite') return { mode: 'finite', timeoutMs: timer.timeoutMs, shownAt: now };
  return { mode: 'unlimited' };
}

export function remainingMsOf(anchor: TimerAnchor | undefined, now: number): number | undefined {
  if (anchor?.mode !== 'finite') return undefined;
  const elapsed = Math.max(0, now - anchor.shownAt);
  return Math.max(0, anchor.timeoutMs - elapsed);
}

/** 当前显示快照：纯函数 */
export function timerDisplay(anchor: TimerAnchor | undefined, now: number): TimerDisplay {
  if (!anchor) return { mode: 'none', expired: false };
  if (anchor.mode === 'unlimited') {
    return { mode: 'unlimited', countdownLabel: UNLIMITED_LABEL, expired: false };
  }
  const raw = remainingMsOf(anchor, now) ?? 0;
  const remainingMs = Math.min(anchor.timeoutMs, raw);
  return {
    mode: 'finite',
    countdownMs: anchor.timeoutMs,
    countdownLabel: formatCountdown(remainingMs),
    remainingMs,
    progress: anchor.timeoutMs > 0 ? remainingMs / anchor.timeoutMs : 0,
    expired: remainingMs <= 0,
  };
}

/** 有限档是否该挂 ticker（不限时/无询问永不挂） */
export function shouldTickTimer(timer: PromptTimer | undefined): boolean {
  return timer?.mode === 'finite';
}

/** 注入式周期调度器（浏览器由 app 注入定时器；测试用 fake） */
export interface IntervalScheduler {
  scheduleInterval(fn: () => void, ms: number): unknown;
  cancelInterval(handle: unknown): void;
}

/**
 * 提示计时显示控制器：只调度 UI ticker 与产出显示快照。
 * 没有任何发送/托管回调——到 0 绝不自行 fallback。promptClosed/终局/断开/重开时调用 stop()。
 */
export class PromptTimerRunner {
  private anchor: TimerAnchor | undefined;
  private handle: unknown;

  constructor(
    private readonly now: () => number,
    private readonly scheduler: IntervalScheduler,
    private readonly onTick: (display: TimerDisplay) => void,
  ) {}

  get ticking(): boolean {
    return this.handle !== undefined;
  }

  get currentAnchor(): TimerAnchor | undefined {
    return this.anchor;
  }

  /** 新询问/新展示：停旧 ticker，记录本地 shownAt=now；仅有限档启动 200ms ticker */
  start(timer: PromptTimer): TimerDisplay {
    this.stop();
    const now = this.now();
    this.anchor = startTimerAnchor(timer, now);
    if (this.anchor.mode === 'finite') {
      this.handle = this.scheduler.scheduleInterval(() => {
        this.onTick(this.display());
      }, COUNTDOWN_TICK_MS);
    }
    return this.display();
  }

  /** 停止并清锚点（promptClosed/超时/gameOver/断开/返回设置/切换请求） */
  stop(): void {
    if (this.handle !== undefined) {
      this.scheduler.cancelInterval(this.handle);
      this.handle = undefined;
    }
    this.anchor = undefined;
  }

  /** 当前显示（按单调 now 重算；后台恢复后也一样） */
  display(): TimerDisplay {
    return timerDisplay(this.anchor, this.now());
  }
}
