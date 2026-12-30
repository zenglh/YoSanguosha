import type { Clock, Scheduler, TimerHandle } from '../../../src/server/session/clock';

interface FakeTimer {
  readonly id: number;
  readonly at: number;
  readonly seq: number;
  readonly cb: () => void;
}

/** 可手动推进的 fake Clock + Scheduler（零真实等待）。 */
export class FakeClock implements Clock, Scheduler {
  private nowMs = 0;
  private nextId = 1;
  private seqCounter = 0;
  private readonly timers = new Map<number, FakeTimer>();

  now(): number {
    return this.nowMs;
  }

  setTimeout(cb: () => void, ms: number): TimerHandle {
    const id = this.nextId++;
    this.timers.set(id, { id, at: this.nowMs + Math.max(0, ms), seq: this.seqCounter++, cb });
    return { id };
  }

  clearTimeout(handle: TimerHandle): void {
    this.timers.delete(handle.id);
  }

  get activeTimerCount(): number {
    return this.timers.size;
  }

  /** 当前活跃定时器相对现在的剩余毫秒（升序） */
  pendingDelays(): number[] {
    return [...this.timers.values()].map((timer) => timer.at - this.nowMs).sort((a, b) => a - b);
  }

  /** 推进 ms 毫秒：按到期时刻（同刻按注册顺序）触发到期回调；回调中新注册且仍在窗口内的也触发。 */
  advance(ms: number): void {
    if (ms < 0) throw new Error('advance must be non-negative');
    const target = this.nowMs + ms;
    for (;;) {
      let next: FakeTimer | undefined;
      for (const timer of this.timers.values()) {
        if (timer.at > target) continue;
        if (!next || timer.at < next.at || (timer.at === next.at && timer.seq < next.seq)) next = timer;
      }
      if (!next) break;
      this.timers.delete(next.id);
      this.nowMs = Math.max(this.nowMs, next.at);
      next.cb();
    }
    this.nowMs = target;
  }

  /** 只把时钟拨到某时刻而不触发排队回调（模拟事件循环延迟） */
  setNow(ms: number): void {
    this.nowMs = ms;
  }
}
