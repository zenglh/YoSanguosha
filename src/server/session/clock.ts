import { performance } from 'node:perf_hooks';

/**
 * 可注入的权威时钟与定时器（phase45）。服务端核心不直接调用全局 timer；
 * 测试注入可手动推进的 fake `{advance(ms)}`，真实实现走 Node timers 与单调时钟。
 */

export interface TimerHandle {
  readonly id: number;
}

export interface Clock {
  /** 单调毫秒（真实实现 performance.now()；不随墙钟回拨） */
  now(): number;
}

export interface Scheduler {
  setTimeout(cb: () => void, ms: number): TimerHandle;
  clearTimeout(handle: TimerHandle): void;
}

export const systemClock: Clock = {
  now: () => performance.now(),
};

export function createNodeScheduler(): Scheduler {
  let nextId = 1;
  const timers = new Map<number, ReturnType<typeof setTimeout>>();
  return {
    setTimeout(cb, ms) {
      const id = nextId++;
      const handle = setTimeout(() => {
        timers.delete(id);
        cb();
      }, ms);
      timers.set(id, handle);
      return { id };
    },
    clearTimeout(handle) {
      const timer = timers.get(handle.id);
      if (timer !== undefined) {
        clearTimeout(timer);
        timers.delete(handle.id);
      }
    },
  };
}
