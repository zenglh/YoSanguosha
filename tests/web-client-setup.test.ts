import { describe, expect, it } from 'vitest';
import { Notify } from '../src/engine';
import {
  ALLOWED_SEAT_COUNTS as SHARED_ALLOWED_SEATS,
  DEFAULT_SETUP as SHARED_DEFAULT_SETUP,
  parseModePreset as sharedParseMode,
  parseTimerPreset as sharedParseTimer,
  successorSeed,
} from '../src/shared/game-setup';
import type { GameEvent, PromptTimer } from '../src/protocol';
import { AMAZING_GRACE_REVEAL_MS, HOLD_MS, eventHoldMs, holdKeyFor } from '../src/web/client/pace';
import { PointerLatch, RESTART_POINTER_LATCH_MS } from '../src/web/client/pointer-latch';
import {
  ALLOWED_SEAT_COUNTS,
  AUTO_STARTED_KEY,
  AUTO_STARTED_VALUE,
  DEFAULT_SETUP,
  MODE_CHOICES,
  SETUP_DISPLAY,
  SETUP_NOTE,
  TIMER_CHOICES,
  UNLIMITED_LABEL,
  explicitSeed,
  explicitSuccessor,
  formatCountdown,
  formStartSetup,
  parseModePreset,
  parseSeedInput,
  parseTimerPreset,
  presetFromStarted,
  resolveLaunch,
  timerBannerLabel,
  withSeed,
  withSeedInLocation,
} from '../src/web/client/setup';
import {
  COUNTDOWN_TICK_MS,
  PromptTimerRunner,
  remainingMsOf,
  shouldTickTimer,
  startTimerAnchor,
  timerDisplay,
  type IntervalScheduler,
} from '../src/web/client/timers';
import {
  eventMessage,
  parseServerFixture,
  viewerStateFromEventFixture,
} from './web-client-support';

describe('web client setup · 表单常量与 shared 口径一致', () => {
  it('默认值/允许人数/模式时限解析与 shared/game-setup 逐值一致；默认 1v1 + 30 秒', () => {
    expect(DEFAULT_SETUP).toEqual({ mode: '1v1', timer: 30 });
    expect(DEFAULT_SETUP).toEqual(SHARED_DEFAULT_SETUP);
    expect(ALLOWED_SEAT_COUNTS).toEqual(SHARED_ALLOWED_SEATS);
    expect(MODE_CHOICES.map((choice) => choice.value)).toEqual(['1v1', 'identity5']);
    expect(TIMER_CHOICES.map((choice) => choice.value)).toEqual([30, 60, 120, 'unlimited']);
    expect(UNLIMITED_LABEL).toBe('不限时');
    expect(SETUP_NOTE.length).toBeGreaterThan(0);
    for (const raw of ['1v1', 'identity5', 'bad', '', null, undefined]) {
      expect(parseModePreset(raw)).toBe(sharedParseMode(raw));
    }
    for (const raw of ['30', '60', '120', 'unlimited', '31', '', null, undefined]) {
      expect(parseTimerPreset(raw)).toBe(sharedParseTimer(raw));
    }
    expect(AUTO_STARTED_KEY).toBe('sgs.autoStarted');
    expect(AUTO_STARTED_VALUE).toBe('1');
  });

  it('phase49 M1 展示副句集中映射：不改真值顺序，开机画面短句齐全、默认仍 1v1 + 30 秒', () => {
    expect(DEFAULT_SETUP).toEqual({ mode: '1v1', timer: 30 });
    expect(MODE_CHOICES.map((choice) => [choice.value, choice.label])).toEqual([['1v1', '1v1 人机'], ['identity5', '5 人身份局']]);
    expect(TIMER_CHOICES.map((choice) => [choice.value, choice.label])).toEqual([[30, '30 秒'], [60, '60 秒'], [120, '120 秒'], ['unlimited', '不限时']]);
    expect(SETUP_DISPLAY).toEqual({
      kicker: '一卷山河 · 单机身份对战',
      english: 'INK & RIVER',
      titleLead: '三国',
      titleAccent: '杀',
      poem: '大江东去　浪花淘尽英雄',
      chapter: '卷壹 · 向晚',
      modeLegend: '对局模式',
      modeHint: '择一局，入此山河',
      timerLegend: '操作时限',
      timerHint: '每次询问独立计时',
      modeLines: { '1v1': '一将当关 · 与电脑单挑', identity5: '五人同席 · 各怀心事' },
      start: '开始游戏',
      connecting: '正在连接…',
      footnote: '单机对局 · 其余席位由电脑执掌 · 无需登录',
    });
  });

  it('formatCountdown 向上取整并夹在 0；timerBannerLabel 有限/不限时', () => {
    expect(formatCountdown(30000)).toBe('剩余 30 秒');
    expect(formatCountdown(29001)).toBe('剩余 30 秒');
    expect(formatCountdown(29000)).toBe('剩余 29 秒');
    expect(formatCountdown(200)).toBe('剩余 1 秒');
    expect(formatCountdown(1)).toBe('剩余 1 秒');
    expect(formatCountdown(0)).toBe('剩余 0 秒');
    expect(formatCountdown(-500)).toBe('剩余 0 秒');
    expect(timerBannerLabel('unlimited')).toBe('不限时');
    expect(timerBannerLabel('unlimited', 0)).toBe('不限时');
    expect(timerBannerLabel(30)).toBe('剩余 30 秒');
    expect(timerBannerLabel(60, 59500)).toBe('剩余 60 秒');
    expect(timerBannerLabel(120, 0)).toBe('剩余 0 秒');
  });
});

describe('web client setup · resolveLaunch 根/设置/旧 debug 直启/刷新闸', () => {
  it('普通根与未知参数：进设置默认 1v1+30，不直启、无 seed 预填、不生成种子', () => {
    for (const search of ['', '?utm_source=x', '?foo=bar', '?pace=fast&debug=overlap']) {
      // pace/debug 本身是旧键（legacyPresent）！只有无旧键才落这里；见下逐项
      if (search.includes('pace') || search.includes('debug')) continue;
      const plan = resolveLaunch(search);
      expect(plan).toEqual({ startInSetup: true, preset: { mode: '1v1', timer: 30 } });
      expect('start' in plan).toBe(false);
      expect(plan.start?.seed).toBeUndefined();
    }
    expect(resolveLaunch('?mode=identity5&timer=120')).toEqual({
      startInSetup: true,
      preset: { mode: 'identity5', timer: 120 },
    });
    expect(resolveLaunch('?mode=bad&timer=999')).toEqual({
      startInSetup: true,
      preset: { mode: '1v1', timer: 30 },
    });
  });

  it('setup=1 强制设置：mode/timer 预选、players=2/5 兜底、合法安全整数 seed 只预填不发送', () => {
    expect(resolveLaunch('?setup=1&players=5&timer=60')).toEqual({
      startInSetup: true,
      preset: { mode: 'identity5', timer: 60 },
    });
    expect(resolveLaunch('?setup=1&players=2&mode=identity5')).toEqual({
      startInSetup: true,
      preset: { mode: 'identity5', timer: 30 },
    });
    expect(resolveLaunch('?setup=1&mode=1v1&players=5')).toEqual({
      startInSetup: true,
      preset: { mode: '1v1', timer: 30 },
    });
    expect(resolveLaunch('?setup=1&players=6&mode=bad')).toEqual({
      startInSetup: true,
      preset: { mode: '1v1', timer: 30 },
    });
    expect(resolveLaunch('?setup=1&seed=42&timer=unlimited')).toEqual({
      startInSetup: true,
      preset: { mode: '1v1', timer: 'unlimited' },
      prefillSeed: 42,
    });
    expect(resolveLaunch('?setup=1&seed=1.5')).toEqual({ startInSetup: true, preset: { mode: '1v1', timer: 30 } });
    expect(resolveLaunch('?setup=1&seed=abc')).toEqual({ startInSetup: true, preset: { mode: '1v1', timer: 30 } });
    expect(resolveLaunch('?setup=1&players=2&seed=42&pace=fast')).toEqual({
      startInSetup: true,
      preset: { mode: '1v1', timer: 30 },
      prefillSeed: 42,
    });
  });

  it('旧参数直启：players 2/5/6/7/8 映射 StartSetup；缺 players 用 mode；非法回退；不可用 URL 生成种子', () => {
    expect(resolveLaunch('?players=2&seed=42&pace=fast')).toEqual({
      startInSetup: false,
      preset: { mode: '1v1', timer: 30 },
      start: { mode: '1v1', timer: 30, seed: 42 },
    });
    expect(resolveLaunch('?players=5&seed=45&pace=fast&timer=60')).toEqual({
      startInSetup: false,
      preset: { mode: 'identity5', timer: 60 },
      start: { mode: 'identity5', timer: 60, seed: 45, debug: { players: 5 } },
    });
    for (const players of [6, 7, 8] as const) {
      expect(resolveLaunch(`?players=${players}&timer=120`)).toEqual({
        startInSetup: false,
        preset: { mode: 'identity5', timer: 120 },
        start: { mode: 'identity5', timer: 120, debug: { players } },
      });
    }
    expect(resolveLaunch('?players=5')).toEqual({
      startInSetup: false,
      preset: { mode: 'identity5', timer: 30 },
      start: { mode: 'identity5', timer: 30, debug: { players: 5 } },
    });
    // players 非法 → 2 人回退（旧行为）；不声明 debug.players 非法值
    expect(resolveLaunch('?players=3&seed=1')).toEqual({
      startInSetup: false,
      preset: { mode: '1v1', timer: 30 },
      start: { mode: '1v1', timer: 30, seed: 1 },
    });
    expect(resolveLaunch('?players=abc&seed=1')).toEqual({
      startInSetup: false,
      preset: { mode: '1v1', timer: 30 },
      start: { mode: '1v1', timer: 30, seed: 1 },
    });
    // 缺 players、有其它旧键时 mode 生效
    expect(resolveLaunch('?mode=identity5&seed=7&timer=60')).toEqual({
      startInSetup: false,
      preset: { mode: 'identity5', timer: 60 },
      start: { mode: 'identity5', timer: 60, seed: 7 },
    });
    expect(resolveLaunch('?mode=bad&seed=7')).toEqual({
      startInSetup: false,
      preset: { mode: '1v1', timer: 30 },
      start: { mode: '1v1', timer: 30, seed: 7 },
    });
    // 只有 pace/debug 也算旧运行时参数（旧 main 会直启）
    expect(resolveLaunch('?pace=fast')).toEqual({
      startInSetup: false,
      preset: { mode: '1v1', timer: 30 },
      start: { mode: '1v1', timer: 30 },
    });
    expect(resolveLaunch('?debug=overlap&timer=bad')).toEqual({
      startInSetup: false,
      preset: { mode: '1v1', timer: 30 },
      start: { mode: '1v1', timer: 30 },
    });
  });

  it('seed 仅安全整数进 StartSetup（含 0/负数）；小数/超范围/非数值省略由服务端生成（旧有限小数不再支持）', () => {
    expect(explicitSeed('?seed=0')).toBe(0);
    expect(explicitSeed('?seed=-5')).toBe(-5);
    expect(explicitSeed('?seed=4294967295')).toBe(4294967295);
    expect(explicitSeed('?seed=1.5')).toBeUndefined();
    expect(explicitSeed('?seed=9007199254740992')).toBeUndefined();
    expect(explicitSeed('?seed=abc')).toBeUndefined();
    expect(explicitSeed('?seed=')).toBeUndefined();
    expect(explicitSeed('')).toBeUndefined();
    for (const raw of ['0', '-5', '4294967295']) {
      const plan = resolveLaunch(`?players=2&seed=${raw}`);
      expect(plan.start?.seed).toBe(Number(raw));
    }
    for (const raw of ['1.5', '9007199254740992', 'abc', '']) {
      const plan = resolveLaunch(`?players=2&seed=${raw}`);
      expect(plan.start).toBeDefined();
      expect('seed' in (plan.start ?? {})).toBe(false);
    }
    expect(parseSeedInput(' 42 ')).toBe(42);
    expect(parseSeedInput('-0')).toBe(0);
    expect(parseSeedInput(null)).toBeUndefined();
  });

  it('seat 按旧规则夹到 [0, seatCount-1]（非整数截断、非有限忽略）并放入 debug.seat', () => {
    expect(resolveLaunch('?players=2&seat=1')).toEqual({
      startInSetup: false,
      preset: { mode: '1v1', timer: 30 },
      start: { mode: '1v1', timer: 30, debug: { seat: 1 } },
    });
    expect(resolveLaunch('?players=2&seat=5').start?.debug).toEqual({ seat: 1 });
    expect(resolveLaunch('?players=2&seat=-3').start?.debug).toEqual({ seat: 0 });
    expect(resolveLaunch('?players=5&seat=9').start?.debug).toEqual({ players: 5, seat: 4 });
    expect(resolveLaunch('?players=5&seat=1.9').start?.debug).toEqual({ players: 5, seat: 1 });
    expect(resolveLaunch('?players=2&seat=abc').start?.debug).toBeUndefined();
    expect(resolveLaunch('?players=2&seat=').start?.debug).toEqual({ seat: 0 }); // 旧 Number('')=0 有限数语义
  });

  it('刷新闸：本标签页发过 start 后，旧 URL 回设置预选（不自动连接）；setup=1/普通根仍设置；其它标记不触发', () => {
    expect(resolveLaunch('?players=2&seed=43&pace=fast', true)).toEqual({
      startInSetup: true,
      preset: { mode: '1v1', timer: 30 },
      prefillSeed: 43,
    });
    expect(resolveLaunch('?players=5&timer=60&seed=45', '1')).toEqual({
      startInSetup: true,
      preset: { mode: 'identity5', timer: 60 },
      prefillSeed: 45,
    });
    expect(resolveLaunch('?players=5&seed=45', '0').startInSetup).toBe(false);
    expect(resolveLaunch('?players=5&seed=45', null).startInSetup).toBe(false);
    expect(resolveLaunch('?setup=1&seed=42&players=2', true)).toEqual({
      startInSetup: true,
      preset: { mode: '1v1', timer: 30 },
      prefillSeed: 42,
    });
    expect(resolveLaunch('', true)).toEqual({ startInSetup: true, preset: { mode: '1v1', timer: 30 } });
  });

  it('withSeed/withSeedInLocation 保留其它 query 与 hash；设置表单提交 StartSetup；started.setup 预填映射', () => {
    const next = withSeed('?players=2&pace=fast&seed=1&debug=overlap', 43);
    const params = new URLSearchParams(next);
    expect(params.get('players')).toBe('2');
    expect(params.get('pace')).toBe('fast');
    expect(params.get('debug')).toBe('overlap');
    expect(params.get('seed')).toBe('43');
    expect(withSeed('?players=2', 0)).toBe('?players=2&seed=0');
    expect(withSeedInLocation({ pathname: '/', search: '?a=1&seed=2&b=3', hash: '#h' }, 99)).toBe('/?a=1&seed=99&b=3#h');
    expect(withSeedInLocation({ pathname: '/p', search: '', hash: '' }, 5)).toBe('/p?seed=5');
    expect(formStartSetup('identity5', 60)).toEqual({ mode: 'identity5', timer: 60 });
    expect(formStartSetup('1v1', 30, '42')).toEqual({ mode: '1v1', timer: 30, seed: 42 });
    expect(formStartSetup('1v1', 30, ' 42 ')).toEqual({ mode: '1v1', timer: 30, seed: 42 });
    expect(formStartSetup('1v1', 'unlimited', '1.5')).toEqual({ mode: '1v1', timer: 'unlimited' });
    expect(formStartSetup('1v1', 30, '')).toEqual({ mode: '1v1', timer: 30 });
    expect(formStartSetup('1v1', 30, 7)).toEqual({ mode: '1v1', timer: 30, seed: 7 });
    expect(formStartSetup('1v1', 30, 1.5)).toEqual({ mode: '1v1', timer: 30 });
    expect(presetFromStarted({ mode: 'identity5', timer: 60, seatCount: 5 })).toEqual({ mode: 'identity5', timer: 60 });
    expect(presetFromStarted({ mode: 'identity5', timer: 120, seatCount: 6 })).toEqual({ mode: '1v1', timer: 120 });
    expect(presetFromStarted({ mode: 'identity5', timer: 'unlimited', seatCount: 5 })).toEqual({ mode: 'identity5', timer: 'unlimited' });
    expect(presetFromStarted({ mode: '1v1', timer: 30, seatCount: 2 })).toEqual({ mode: '1v1', timer: 30 });
  });

  it('explicitSuccessor 与 shared successorSeed 逐值一致（含溢出回绕）；仅用于断线显式 seed 新局', () => {
    for (const value of [0, 1, 41, 42, 123, 0xfffffffe, 0xffffffff, -1, -5, -0]) {
      expect(explicitSuccessor(value)).toBe(successorSeed(value));
    }
    expect(explicitSuccessor(0xffffffff)).toBe(0);
    expect(explicitSuccessor(-1)).toBe(0);
  });
});

describe('web client timers · 纯显示与注入式 ticker（绝不本地 fallback）', () => {
  class FakeIntervals implements IntervalScheduler {
    next = 0;
    active = new Map<number, { fn: () => void; ms: number }>();
    cleared: number[] = [];
    scheduleInterval(fn: () => void, ms: number): unknown {
      this.next += 1;
      this.active.set(this.next, { fn, ms });
      return this.next;
    }
    cancelInterval(handle: unknown): void {
      this.cleared.push(handle as number);
      this.active.delete(handle as number);
    }
    fireAll(): void {
      for (const entry of [...this.active.values()]) entry.fn();
    }
  }

  it('有限档：shownAt=本地 now、ceil 文案、进度条总时长、到 0 只显示 0/等待不提交；200ms ticker 只回调显示', () => {
    let now = 1000;
    const scheduler = new FakeIntervals();
    const ticks: ReturnType<typeof timerDisplay>[] = [];
    const runner = new PromptTimerRunner(() => now, scheduler, (display) => ticks.push(display));
    const timer: PromptTimer = { mode: 'finite', timeoutMs: 30000 };
    const start = runner.start(timer);
    expect(start).toMatchObject({ mode: 'finite', countdownMs: 30000, countdownLabel: '剩余 30 秒', progress: 1, expired: false });
    expect(runner.ticking).toBe(true);
    expect([...scheduler.active.values()].map((entry) => entry.ms)).toEqual([COUNTDOWN_TICK_MS]);
    expect(COUNTDOWN_TICK_MS).toBe(200);
    expect(runner.currentAnchor).toEqual({ mode: 'finite', timeoutMs: 30000, shownAt: 1000 });
    now = 11500;
    expect(runner.display()).toMatchObject({ mode: 'finite', countdownMs: 30000, countdownLabel: '剩余 20 秒', remainingMs: 19500 });
    expect(runner.display().progress).toBeCloseTo(0.65, 10);
    scheduler.fireAll();
    expect(ticks.at(-1)).toMatchObject({ countdownLabel: '剩余 20 秒', expired: false });
    now = 31000; // now - shownAt = 30000 → remaining 0
    expect(runner.display()).toMatchObject({ mode: 'finite', countdownMs: 30000, countdownLabel: '剩余 0 秒', remainingMs: 0, expired: true });
    expect(runner.display().progress).toBe(0);
    for (let i = 0; i < 5; i += 1) scheduler.fireAll();
    expect(ticks.at(-1)?.expired).toBe(true);
    expect(ticks.every((tick) => tick.countdownLabel !== undefined)).toBe(true);
    now = 990000; // 超过很久仍只显示 0；ticker 仍在直到服务端 closed 清
    expect(runner.display()).toMatchObject({ remainingMs: 0, countdownLabel: '剩余 0 秒', expired: true });
    expect(runner.ticking).toBe(true);
    runner.stop();
    expect(runner.ticking).toBe(false);
    expect(scheduler.active.size).toBe(0);
    expect(runner.display()).toEqual({ mode: 'none', expired: false });
    expect(ticks.every((tick) => tick.countdownLabel !== undefined)).toBe(true);
    // PromptTimerRunner 没有任何发送/fallback 回调面
  });

  it('无限时：只显示稳定「不限时」、无 countdownMs、不启动任何 ticker；挂机不代答', () => {
    let now = 5000;
    const scheduler = new FakeIntervals();
    const ticks: unknown[] = [];
    const runner = new PromptTimerRunner(() => now, scheduler, (display) => ticks.push(display));
    const display = runner.start({ mode: 'unlimited' });
    expect(display).toEqual({ mode: 'unlimited', countdownLabel: '不限时', expired: false });
    expect('countdownMs' in display).toBe(false);
    expect(runner.ticking).toBe(false);
    expect(scheduler.active.size).toBe(0);
    now = 5000 + 3_600_000;
    expect(runner.display()).toEqual({ mode: 'unlimited', countdownLabel: '不限时', expired: false });
    expect(ticks).toEqual([]);
    runner.stop();
    expect(runner.display().mode).toBe('none');
  });

  it('新 prompt 重新计满 shownAt；60/120 秒对应总时长；stop/新 start 清旧 ticker；无询问无 ticker', () => {
    let now = 2000;
    const scheduler = new FakeIntervals();
    const ticks: unknown[] = [];
    const runner = new PromptTimerRunner(() => now, scheduler, (d) => ticks.push(d));
    expect(runner.display()).toEqual({ mode: 'none', expired: false });
    expect(runner.ticking).toBe(false);
    runner.start({ mode: 'finite', timeoutMs: 60000 });
    const firstHandle = [...scheduler.active.keys()][0];
    now = 2000 + 59999;
    expect(runner.display().countdownLabel).toBe('剩余 1 秒');
    now = 2000 + 60000;
    expect(runner.display().countdownLabel).toBe('剩余 0 秒');
    // 新 prompt（120s）在 now=100000：清旧 ticker，shownAt=now，重新计满
    now = 100000;
    const d = runner.start({ mode: 'finite', timeoutMs: 120000 });
    expect(scheduler.cleared).toContain(firstHandle);
    expect(scheduler.active.size).toBe(1);
    expect(runner.currentAnchor).toEqual({ mode: 'finite', timeoutMs: 120000, shownAt: 100000 });
    expect(d).toMatchObject({ countdownMs: 120000, countdownLabel: '剩余 120 秒', progress: 1, expired: false });
    // 从无限时切到有限时：无限时不产生 ticker，有限时启动
    runner.start({ mode: 'unlimited' });
    expect(runner.ticking).toBe(false);
    expect(scheduler.active.size).toBe(0);
    now = 100500;
    runner.start({ mode: 'finite', timeoutMs: 30000 });
    expect(scheduler.active.size).toBe(1);
    expect(runner.display().countdownLabel).toBe('剩余 30 秒'); // 新问从 100500 重新计满，不累计上次
    runner.stop();
    expect(scheduler.active.size).toBe(0);
    expect(runner.currentAnchor).toBeUndefined();
    // 纯函数 helper
    expect(shouldTickTimer({ mode: 'finite', timeoutMs: 30000 })).toBe(true);
    expect(shouldTickTimer({ mode: 'unlimited' })).toBe(false);
    expect(shouldTickTimer(undefined)).toBe(false);
    const anchor = startTimerAnchor({ mode: 'finite', timeoutMs: 60000 }, 123);
    expect(remainingMsOf(anchor, 124)).toBe(59999);
    expect(remainingMsOf(anchor, 50)).toBe(60000); // 单调时钟倒退也不超过总时长
    expect(remainingMsOf(anchor, 999999)).toBe(0);
    expect(remainingMsOf(startTimerAnchor({ mode: 'unlimited' }, 1), 2)).toBeUndefined();
    expect(timerDisplay(undefined, 0)).toEqual({ mode: 'none', expired: false });
  });
});

describe('web client pace · v2 event.kind/motion 键数值逐项同旧表', () => {
  // 旧 Notify 表快照（phase38 D1；旧 src/web/pace.ts 已在 C2 删除，值冻结在本测试作迁移对照）
  const OLD_HOLD_MS: Readonly<Record<'slow' | 'fast', Partial<Record<Notify, number>>>> = {
    slow: {
      [Notify.TurnStart]: 450, [Notify.CardsDrawn]: 400, [Notify.CardUsed]: 1200, [Notify.CardResponded]: 1000,
      [Notify.CardsDiscarded]: 600, [Notify.CardsObtained]: 500, [Notify.AmazingGracePicked]: 420,
      [Notify.AmazingGraceFinished]: 700, [Notify.EquipChanged]: 550, [Notify.DelayedTrickPlaced]: 500,
      [Notify.SkillUsed]: 650, [Notify.HpRecovered]: 500, [Notify.DyingEntered]: 600, [Notify.Nullified]: 650,
      [Notify.Died]: 800, [Notify.JudgeFinished]: 1300, [Notify.DamageTaken]: 700, [Notify.HpLost]: 700,
      [Notify.TurnEnd]: 450,
    },
    fast: {
      [Notify.TurnStart]: 250, [Notify.CardsDrawn]: 200, [Notify.CardUsed]: 700, [Notify.CardResponded]: 700,
      [Notify.CardsDiscarded]: 300, [Notify.CardsObtained]: 250, [Notify.AmazingGracePicked]: 200,
      [Notify.AmazingGraceFinished]: 360, [Notify.EquipChanged]: 300, [Notify.DelayedTrickPlaced]: 250,
      [Notify.SkillUsed]: 350, [Notify.HpRecovered]: 450, [Notify.DyingEntered]: 350, [Notify.Nullified]: 350,
      [Notify.Died]: 450, [Notify.JudgeFinished]: 900, [Notify.DamageTaken]: 450, [Notify.HpLost]: 450,
      [Notify.TurnEnd]: 300,
    },
  };
  const OLD_REVEAL_MS = { slow: 600, fast: 260 };

  const pairs: readonly (readonly [Notify, keyof (typeof HOLD_MS)['slow']])[] = [
    [Notify.TurnStart, 'turn-started'],
    [Notify.CardsDrawn, 'cards-drawn'],
    [Notify.CardUsed, 'card-used'],
    [Notify.CardResponded, 'card-responded'],
    [Notify.CardsDiscarded, 'cards-discarded'],
    [Notify.CardsObtained, 'cards-obtained'],
    [Notify.AmazingGracePicked, 'grace-picked'],
    [Notify.AmazingGraceFinished, 'grace-finished'],
    [Notify.EquipChanged, 'equip-changed'],
    [Notify.DelayedTrickPlaced, 'delayed-trick-placed'],
    [Notify.SkillUsed, 'skill-used'],
    [Notify.HpRecovered, 'hp-recovered'],
    [Notify.DyingEntered, 'dying-entered'],
    [Notify.Nullified, 'nullified'],
    [Notify.Died, 'died'],
    [Notify.JudgeFinished, 'judge-finished'],
    [Notify.DamageTaken, 'damage'],
    [Notify.HpLost, 'hp-lost'],
    [Notify.TurnEnd, 'turn-ended'],
  ];

  it('HOLD_MS 慢/快每个键逐值等于旧 Notify 表；收录键数一致；五谷亮牌 600/260 等同旧', () => {
    for (const pace of ['slow', 'fast'] as const) {
      expect(Object.keys(HOLD_MS[pace])).toHaveLength(Object.keys(OLD_HOLD_MS[pace]).length);
      for (const [notify, key] of pairs) {
        expect(HOLD_MS[pace][key]).toBe(OLD_HOLD_MS[pace][notify]);
        expect(HOLD_MS[pace][key]).toBeGreaterThan(0);
        expect(HOLD_MS[pace][key]!).toBeLessThanOrEqual(HOLD_MS.slow[key] ?? Number.POSITIVE_INFINITY);
      }
    }
    expect(AMAZING_GRACE_REVEAL_MS).toEqual(OLD_REVEAL_MS);
    expect(AMAZING_GRACE_REVEAL_MS).toEqual({ slow: 600, fast: 260 });
  });

  it('eventHoldMs 按 v2 kind/motion 取值；grace-distribution/未收录 motion/普通亮牌等为 0；amazing_grace 亮牌专属 600/260', () => {
    const state = viewerStateFromEventFixture('event');
    const card = (state.hand as Record<string, unknown>[])[0]!;
    const simple = (ev: Record<string, unknown>): GameEvent =>
      eventMessage('event-state-changed', (event) => {
        for (const key of Object.keys(event)) delete event[key];
        Object.assign(event, { ...ev, state });
      }).event;
    const cases: readonly (readonly [GameEvent, number, number])[] = [
      [parseServerFixture('event.json', 'event').event, 450, 250],
      [parseServerFixture('event-card-used-virtual.json', 'event').event, 1200, 700],
      [parseServerFixture('event-judge-finished.json', 'event').event, 1300, 900],
      [parseServerFixture('event-state-changed.json', 'event').event, 400, 200],
      [parseServerFixture('event-state-cards-discarded.json', 'event').event, 600, 300],
      [parseServerFixture('event-state-cards-obtained.json', 'event').event, 500, 250],
      [parseServerFixture('event-state-equip-changed.json', 'event').event, 550, 300],
      [parseServerFixture('event-state-delayed-trick-placed.json', 'event').event, 500, 250],
      [parseServerFixture('event-state-nullified.json', 'event').event, 650, 350],
      [parseServerFixture('event-state-grace-distribution.json', 'event').event, 0, 0],
      [parseServerFixture('event-state-choice-made.json', 'event').event, 0, 0],
      [parseServerFixture('event-state-skill-declined.json', 'event').event, 0, 0],
      [simple({ kind: 'card-responded', seat: 0, card, fromSeat: 1 }), 1000, 700],
      [simple({ kind: 'grace-picked', seat: 0, card }), 420, 200],
      [simple({ kind: 'grace-finished' }), 700, 360],
      [simple({ kind: 'skill-used', seat: 0, skill: 'zhiheng' }), 650, 350],
      [simple({ kind: 'hp-recovered', seat: 0, amount: 1 }), 500, 450],
      [simple({ kind: 'dying-entered', seat: 0 }), 600, 350],
      [simple({ kind: 'died', seat: 0 }), 800, 450],
      [simple({ kind: 'damage', seat: 0, amount: 1 }), 700, 450],
      [simple({ kind: 'hp-lost', seat: 0, amount: 1 }), 700, 450],
      [simple({ kind: 'turn-ended', seat: 0, extra: false }), 450, 300],
      [simple({ kind: 'cards-revealed', cards: [card], reason: 'amazing_grace' }), 600, 260],
      [simple({ kind: 'cards-revealed', cards: [card], reason: 'fanjian' }), 0, 0],
      [simple({ kind: 'state-changed', motion: 'delayed-trick-moved' }), 0, 0],
      [simple({ kind: 'state-changed', motion: 'delayed-trick-cleared' }), 0, 0],
      [simple({ kind: 'state-changed', motion: 'card-declined' }), 0, 0],
      [simple({ kind: 'state-changed', motion: 'use-card-declined' }), 0, 0],
      [simple({ kind: 'game-started' }), 0, 0],
      [simple({ kind: 'phase-changed', seat: 0, phase: 'play', skipped: false }), 0, 0],
      [simple({ kind: 'damage-prevented', seat: 0 }), 0, 0],
      [simple({ kind: 'dying-resolved', seat: 0 }), 0, 0],
      [simple({ kind: 'chained', seat: 0, chained: true }), 0, 0],
      [simple({ kind: 'turned-over', seat: 0, faceDown: true }), 0, 0],
      [simple({ kind: 'pindian', skill: 'tianyi', initiatorSeat: 0, targetSeat: 1, initiatorCard: card, targetCard: card, winnerSeat: 0 }), 0, 0],
    ];
    for (const [event, slow, fast] of cases) {
      expect(eventHoldMs('slow', event)).toBe(slow);
      expect(eventHoldMs('fast', event)).toBe(fast);
    }
    expect(holdKeyFor({ kind: 'state-changed', motion: 'grace-distribution' })).toBeUndefined();
    expect(holdKeyFor({ kind: 'cards-revealed', reason: 'amazing_grace' })).toBeUndefined();
  });

  it('parsePace/resolvePace 仍只在合法值时切换', async () => {
    const pace = await import('../src/web/client/pace');
    expect(pace.DEFAULT_PACE).toBe('slow');
    expect(pace.PACE_STORAGE_KEY).toBe('sgs.table.pace');
    expect(pace.parsePace('fast')).toBe('fast');
    expect(pace.parsePace('slow')).toBe('slow');
    expect(pace.parsePace('FAST')).toBeUndefined();
    expect(pace.parsePace(null)).toBeUndefined();
    expect(pace.resolvePace(null, 'fast')).toBe('fast');
    expect(pace.resolvePace('slow', 'fast')).toBe('slow');
    expect(pace.resolvePace('bad', 'bad')).toBe('slow');
    expect(pace.resolvePace(undefined)).toBe('slow');
  });
});

describe('web client pointer-latch · 600ms 滑动静默期（单调时间注入）', () => {
  it('真实指针在静默期内被吞并续期；到期后放行；键盘 detail=0 永不吞；clear/arm(0) 清除', () => {
    expect(RESTART_POINTER_LATCH_MS).toBe(600);
    const latch = new PointerLatch();
    expect(latch.until).toBe(0);
    expect(latch.shouldSwallow(1, 0)).toBe(false);
    latch.arm(1000, RESTART_POINTER_LATCH_MS);
    expect(latch.until).toBe(1600);
    // 键盘/AT 的 detail=0：即使在窗口内也放行且不续期
    expect(latch.shouldSwallow(0, 1000)).toBe(false);
    expect(latch.until).toBe(1600);
    // 真实指针在窗口内被吞，滑动续到 now+600
    expect(latch.shouldSwallow(1, 1000)).toBe(true);
    expect(latch.until).toBe(1600);
    expect(latch.shouldSwallow(2, 1599)).toBe(true);
    expect(latch.until).toBe(2199);
    expect(latch.shouldSwallow(1, 2198)).toBe(true);
    expect(latch.until).toBe(2798);
    // 停止点击满一个窗口后放行且不续期
    expect(latch.shouldSwallow(1, 2798)).toBe(false);
    expect(latch.until).toBe(2798);
    expect(latch.shouldSwallow(3, 5000)).toBe(false);
    // clear 后不再吞
    latch.clear();
    expect(latch.until).toBe(0);
    expect(latch.shouldSwallow(1, 3000)).toBe(false);
    // arm(0/负) 等同未启用
    latch.arm(100, 0);
    expect(latch.until).toBe(0);
    expect(latch.shouldSwallow(1, 100)).toBe(false);
    latch.arm(100, -50);
    expect(latch.until).toBe(0);
    // 负 detail 不吞
    latch.arm(100, 600);
    expect(latch.shouldSwallow(-1, 100)).toBe(false);
    expect(latch.until).toBe(700);
  });
});
