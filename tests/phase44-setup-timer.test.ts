import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SETUP,
  UNLIMITED_LABEL,
  explicitSuccessor,
  formatCountdown,
  formStartSetup,
  parseModePreset,
  parseTimerPreset,
  presetFromStarted,
  resolveLaunch,
  timerBannerLabel,
} from '../src/web/client/setup';
import { PromptTimerRunner, startTimerAnchor, timerDisplay, type IntervalScheduler } from '../src/web/client/timers';

/**
 * phase44 开局设置 + 每次人类操作思考时限 → phase46 C2 迁移：
 * 解析/表单映射改测新纯层 client/setup；倒计时显示改测 client/timers；
 * 真实 30/60/120/unlimited 服务端超时托管由 tests/server/remote-human-agent.test.ts + session-lifecycle（fake clock）覆盖；
 * 旧内嵌 HumanAgent/浏览器 WebCrypto/askText 已随内嵌生产路径删除。
 */

describe('phase44/46 开局设置解析（client/setup 纯逻辑）', () => {
  it('默认值：1v1 人机 + 30 秒；普通根/未知统计参数/仅 mode/timer 都停在设置不直启', () => {
    expect(DEFAULT_SETUP).toEqual({ mode: '1v1', timer: 30 });
    for (const search of ['', '?', '?utm_source=test', '?setup=1', '?mode=identity5&timer=120', '?timer=unlimited']) {
      const plan = resolveLaunch(search);
      expect(plan.startInSetup, search).toBe(true);
      expect(plan.start, search).toBeUndefined();
    }
    expect(resolveLaunch('?mode=identity5&timer=60').preset).toEqual({ mode: 'identity5', timer: 60 });
    expect(resolveLaunch('?setup=1&mode=bad&timer=999').preset).toEqual({ mode: '1v1', timer: 30 });
    expect(resolveLaunch('?setup=1&players=5&timer=60').preset).toEqual({ mode: 'identity5', timer: 60 });
    expect(resolveLaunch('?setup=1&players=2&mode=identity5').preset).toEqual({ mode: 'identity5', timer: 30 });
  });

  it('旧运行时参数（players/seed/seat/pace/debug）仍显式 URL 直启；players 优先、6/7/8 映射 identity5+debug.players、非法回退 2', () => {
    expect(resolveLaunch('?players=2&seed=42&pace=fast')).toEqual({
      startInSetup: false,
      preset: { mode: '1v1', timer: 30 },
      start: { mode: '1v1', timer: 30, seed: 42 },
    });
    expect(resolveLaunch('?players=5&timer=60&seed=45')).toMatchObject({
      startInSetup: false,
      preset: { mode: 'identity5', timer: 60 },
      start: { mode: 'identity5', timer: 60, seed: 45, debug: { players: 5 } },
    });
    for (const players of [6, 7, 8] as const) {
      const plan = resolveLaunch(`?players=${players}&timer=${players === 6 ? 60 : players === 7 ? 120 : 'unlimited'}`);
      expect(plan.startInSetup).toBe(false);
      expect(plan.start?.mode).toBe('identity5');
      expect(plan.start?.debug).toEqual({ players });
    }
    for (const bad of ['?players=9&seed=1', '?players=abc&seed=1', '?players=&seed=1', '?seed=42', '?pace=fast', '?seat=1', '?debug=overlap']) {
      const plan = resolveLaunch(bad);
      expect(plan.startInSetup, bad).toBe(false);
      expect(plan.start?.mode, bad).toBe('1v1');
    }
    expect(resolveLaunch('?players=2&timer=999').start?.timer).toBe(30);
    expect(resolveLaunch('?seed=42&mode=identity5&timer=120').start).toEqual({ mode: 'identity5', timer: 120, seed: 42 });
    expect(resolveLaunch('?players=2&mode=identity5&timer=60').start?.mode).toBe('1v1');
    expect(resolveLaunch('?players=5&mode=1v1&timer=60').start?.mode).toBe('identity5');
  });

  it('单项解析与中文标签/文案常量', () => {
    expect(parseModePreset('1v1')).toBe('1v1');
    expect(parseModePreset('identity5')).toBe('identity5');
    expect(parseModePreset('5')).toBeUndefined();
    expect(parseModePreset(null)).toBeUndefined();
    for (const [raw, expected] of [
      ['30', 30], ['60', 60], ['120', 120], ['unlimited', 'unlimited'],
      ['0', undefined], ['45', undefined], ['INFINITY', undefined], ['', undefined], [null, undefined],
    ] as const) {
      expect(parseTimerPreset(raw)).toBe(expected);
    }
    expect(UNLIMITED_LABEL).toBe('不限时');
  });
});

describe('phase44/46 会话配置传递：表单→StartSetup 与 started.setup 预填', () => {
  it('开始 1v1/5 人：formStartSetup 产协议 StartSetup；显式安全整数 seed 才带', () => {
    expect(formStartSetup('1v1', 30)).toEqual({ mode: '1v1', timer: 30 });
    expect(formStartSetup('identity5', 60)).toEqual({ mode: 'identity5', timer: 60 });
    expect(formStartSetup('identity5', 120)).toEqual({ mode: 'identity5', timer: 120 });
    expect(formStartSetup('1v1', 'unlimited')).toEqual({ mode: '1v1', timer: 'unlimited' });
    expect(formStartSetup('1v1', 30, '42')).toEqual({ mode: '1v1', timer: 30, seed: 42 });
    expect(formStartSetup('1v1', 30, '1.5')).toEqual({ mode: '1v1', timer: 30 });
    expect(explicitSuccessor(42)).toBe(43);
  });

  it('重新开始沿用当前模式与时限；返回设置预选当前 started.setup（5 人且 seatCount5 → identity5，其余 1v1；timer 原值）', () => {
    expect(presetFromStarted({ mode: 'identity5', timer: 'unlimited', seatCount: 5 })).toEqual({ mode: 'identity5', timer: 'unlimited' });
    expect(presetFromStarted({ mode: 'identity5', timer: 60, seatCount: 6 })).toEqual({ mode: '1v1', timer: 60 });
    expect(presetFromStarted({ mode: 'identity5', timer: 120, seatCount: 5 })).toEqual({ mode: 'identity5', timer: 120 });
    expect(presetFromStarted({ mode: '1v1', timer: 30, seatCount: 2 })).toEqual({ mode: '1v1', timer: 30 });
  });
});

describe('phase44/46 倒计时格式与显示（client/setup + client/timers）', () => {
  it('formatCountdown 向上取整到秒并夹在 0；timerBannerLabel 30/60/120/不限时', () => {
    expect(formatCountdown(30_000)).toBe('剩余 30 秒');
    expect(formatCountdown(60_000)).toBe('剩余 60 秒');
    expect(formatCountdown(120_000)).toBe('剩余 120 秒');
    expect(formatCountdown(29_999)).toBe('剩余 30 秒');
    expect(formatCountdown(29_000)).toBe('剩余 29 秒');
    expect(formatCountdown(59_001)).toBe('剩余 60 秒');
    expect(formatCountdown(59_000)).toBe('剩余 59 秒');
    expect(formatCountdown(1_001)).toBe('剩余 2 秒');
    expect(formatCountdown(1)).toBe('剩余 1 秒');
    expect(formatCountdown(0)).toBe('剩余 0 秒');
    expect(formatCountdown(-50)).toBe('剩余 0 秒');
    expect(timerBannerLabel(30)).toBe('剩余 30 秒');
    expect(timerBannerLabel(60)).toBe('剩余 60 秒');
    expect(timerBannerLabel(120)).toBe('剩余 120 秒');
    expect(timerBannerLabel('unlimited')).toBe('不限时');
    expect(timerBannerLabel(60, 1)).toBe('剩余 1 秒');
  });

  it('30/60/120 有限档从本地 shownAt 单调 now 计算剩余与总时长；到 0 仅显示不作为；unlimited 无 countdownMs 不排 ticker', () => {
    for (const [ms, total, label] of [[30_000, 30000, '剩余 30 秒'], [60_000, 60000, '剩余 60 秒'], [120_000, 120000, '剩余 120 秒']] as const) {
      const anchor = startTimerAnchor({ mode: 'finite', timeoutMs: total as 30000 | 60000 | 120000 }, 1000);
      expect(timerDisplay(anchor, 1000)).toMatchObject({ mode: 'finite', countdownMs: ms, countdownLabel: label, remainingMs: ms, progress: 1, expired: false });
      expect(timerDisplay(anchor, 1000 + ms - 1).countdownLabel).toBe('剩余 1 秒');
      expect(timerDisplay(anchor, 1000 + ms)).toMatchObject({ countdownLabel: '剩余 0 秒', remainingMs: 0, expired: true });
      expect(timerDisplay(anchor, 999_999)).toMatchObject({ countdownLabel: '剩余 0 秒', expired: true });
    }
    const un = startTimerAnchor({ mode: 'unlimited' }, 1000);
    expect(timerDisplay(un, 999_999_999)).toEqual({ mode: 'unlimited', countdownLabel: '不限时', expired: false });
    expect('countdownMs' in timerDisplay(un, 0)).toBe(false);
  });

  it('PromptTimerRunner：有限档挂 200ms ticker 只回调显示（到 0 无 fallback 发送）；unlimited 零 timer；stop 清理', () => {
    let now = 0;
    let id = 0;
    const intervals = new Map<number, () => void>();
    const scheduler: IntervalScheduler = {
      scheduleInterval: (fn) => { id += 1; intervals.set(id, fn); return id; },
      cancelInterval: (handle) => { intervals.delete(handle as number); },
    };
    const ticks: string[] = [];
    const runner = new PromptTimerRunner(() => now, scheduler, (d) => ticks.push(d.countdownLabel ?? ''));
    runner.start({ mode: 'finite', timeoutMs: 30000 });
    expect(intervals.size).toBe(1);
    now = 15_000;
    for (const fn of intervals.values()) fn();
    expect(ticks.at(-1)).toBe('剩余 15 秒');
    now = 60_000;
    for (const fn of intervals.values()) fn();
    expect(ticks.at(-1)).toBe('剩余 0 秒');
    expect(intervals.size).toBe(1);
    runner.start({ mode: 'unlimited' });
    expect(intervals.size).toBe(0);
    expect(runner.ticking).toBe(false);
    expect(runner.display()).toEqual({ mode: 'unlimited', countdownLabel: '不限时', expired: false });
    runner.start({ mode: 'finite', timeoutMs: 120000 });
    expect(intervals.size).toBe(1);
    runner.stop();
    expect(intervals.size).toBe(0);
    expect(runner.display()).toEqual({ mode: 'none', expired: false });
  });
});
