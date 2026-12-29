import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Player } from '../src/engine';
import { HumanAgent } from '../src/web/human-agent';
import { askText } from '../src/web/request';
import type { UiRequest } from '../src/web/request';
import {
  DEFAULT_SETUP,
  formatCountdown,
  parseModePreset,
  parseTimerPreset,
  presetForRuntime,
  resolveLaunch,
  runtimeForSetup,
  seatsForMode,
  timeoutMsFor,
  timerBannerLabel,
} from '../src/web/setup';

/**
 * phase44 开局设置 + 每次人类操作思考时限（30/60/120 秒 / 不限时）。
 * 纯配置解析、倒计时文案与 HumanAgent 到期行为均在此用 fake timers 固化；
 * 真实产品页的 DOM/键盘/5 人局/不限时挂机由 `tmp/phase44-setup-mode-timer/` 的 Chromium 证据覆盖。
 */

const me = { name: '你', seat: 0 } as unknown as Player;
const other = { name: '电脑1', seat: 1 } as unknown as Player;
const choiceReq = { skill: 'test', choices: ['a', 'b'] } as never;
const player = {} as never;

describe('phase44 开局设置解析（纯逻辑）', () => {
  it('默认值：1v1 人机 + 30 秒；普通根 URL 与未知统计参数都先停在设置，不直启', () => {
    expect(DEFAULT_SETUP).toEqual({ mode: '1v1', timer: 30 });
    for (const search of ['', '?', '?utm_source=test', '?setup=1']) {
      const plan = resolveLaunch(search);
      expect(plan.startInSetup, search).toBe(true);
      expect(plan.preset, search).toEqual({ mode: '1v1', timer: 30 });
      expect(plan.seats, search).toBe(2);
      expect(plan.timer, search).toBe(30);
    }
  });

  it('设置页可由 mode/timer 预选（含 setup=1 强制）且不自动开局；非法值回退默认值', () => {
    expect(resolveLaunch('?setup=1&mode=identity5&timer=60')).toMatchObject({
      startInSetup: true,
      preset: { mode: 'identity5', timer: 60 },
      seats: 5,
      timer: 60,
    });
    for (const timer of [30, 60, 120, 'unlimited'] as const) {
      expect(resolveLaunch(`?timer=${timer}`)).toMatchObject({
        startInSetup: true,
        preset: { mode: '1v1', timer },
        seats: 2,
        timer,
      });
    }
    // 只有新参数不触发直启；setup=1 即使带旧 players/seed 也停在设置
    for (const search of [
      '?mode=identity5&timer=120',
      '?setup=1&players=5&seed=42&pace=fast',
      '?setup=1&players=2&mode=identity5&timer=unlimited',
    ]) {
      const plan = resolveLaunch(search);
      expect(plan.startInSetup, search).toBe(true);
    }
    expect(resolveLaunch('?setup=1&players=5&seed=42')).toMatchObject({
      preset: { mode: 'identity5', timer: 30 },
      seats: 5,
    });
    expect(resolveLaunch('?setup=1&mode=identity5&players=2')).toMatchObject({
      preset: { mode: 'identity5', timer: 30 },
    });
    for (const bad of ['?mode=bogus&timer=999', '?setup=1&mode=5&timer=unlimitedx', '?mode=IDENTITY5&timer=']) {
      expect(resolveLaunch(bad)).toMatchObject({
        startInSetup: true,
        preset: { mode: '1v1', timer: 30 },
        seats: 2,
        timer: 30,
      });
    }
  });

  it('旧运行时参数（players/seed/seat/pace/debug）仍按显式 URL 直接开局，players 优先且非法人数回退 2', () => {
    const legacy = [
      ['?players=2&seed=42&pace=fast', 2],
      ['?players=5&seed=7', 5],
      ['?players=6&timer=60', 6],
      ['?players=7&timer=120', 7],
      ['?players=8&timer=unlimited', 8],
      ['?players=9&seed=1', 2],
      ['?players=abc&seed=1', 2],
      ['?players=&seed=1', 2],
      ['?seed=42', 2],
      ['?pace=fast', 2],
      ['?seat=1', 2],
      ['?debug=overlap', 2],
    ] as const;
    for (const [search, seats] of legacy) {
      const plan = resolveLaunch(search);
      expect(plan.startInSetup, search).toBe(false);
      expect(plan.seats, search).toBe(seats);
    }
    expect(resolveLaunch('?players=5&timer=60')).toMatchObject({ startInSetup: false, seats: 5, timer: 60 });
    expect(resolveLaunch('?players=5&timer=unlimited')).toMatchObject({ startInSetup: false, seats: 5, timer: 'unlimited' });
    expect(resolveLaunch('?players=2&timer=999')).toMatchObject({ startInSetup: false, seats: 2, timer: 30 });
    // 直启允许 mode 在缺 players 时选 2/5；同时带 players 时以 players 为准（旧调试口径优先）
    expect(resolveLaunch('?seed=42&mode=identity5&timer=120')).toMatchObject({ startInSetup: false, seats: 5, timer: 120 });
    expect(resolveLaunch('?players=2&mode=identity5&timer=60')).toMatchObject({ startInSetup: false, seats: 2, timer: 60 });
    expect(resolveLaunch('?players=5&mode=1v1&timer=60')).toMatchObject({ startInSetup: false, seats: 5, timer: 60 });
  });

  it('单项解析：预设值/非法值回退与中文标签', () => {
    expect(parseModePreset('1v1')).toBe('1v1');
    expect(parseModePreset('identity5')).toBe('identity5');
    expect(parseModePreset('5')).toBeUndefined();
    expect(parseModePreset(null)).toBeUndefined();
    for (const [raw, expected] of [
      ['30', 30],
      ['60', 60],
      ['120', 120],
      ['unlimited', 'unlimited'],
      ['0', undefined],
      ['45', undefined],
      ['INFINITY', undefined],
      ['', undefined],
      [null, undefined],
    ] as const) {
      expect(parseTimerPreset(raw)).toBe(expected);
    }
    expect(seatsForMode('1v1')).toBe(2);
    expect(seatsForMode('identity5')).toBe(5);
  });
});

describe('phase44 会话配置传递：开始/重启沿用/返回设置预选', () => {
  it('开始 1v1 或 5 人身份局：模式映射为传给 startSession 的 2/5 人配置，时限映射为 HumanAgent 毫秒数', () => {
    expect(runtimeForSetup({ mode: '1v1', timer: 30 })).toEqual({ seats: 2, timer: 30 });
    expect(runtimeForSetup({ mode: 'identity5', timer: 60 })).toEqual({ seats: 5, timer: 60 });
    expect(runtimeForSetup({ mode: 'identity5', timer: 120 })).toEqual({ seats: 5, timer: 120 });
    expect(runtimeForSetup({ mode: '1v1', timer: 'unlimited' })).toEqual({ seats: 2, timer: 'unlimited' });

    expect(timeoutMsFor(30)).toBe(30_000);
    expect(timeoutMsFor(60)).toBe(60_000);
    expect(timeoutMsFor(120)).toBe(120_000);
    expect(timeoutMsFor('unlimited')).toBe(0);
  });

  it('重新开始沿用当前模式与时限；返回设置预选当前选择（可改），不退回首次默认', () => {
    const active = runtimeForSetup({ mode: 'identity5', timer: 'unlimited' });
    // 重启只读同一份 active 配置，不重新取默认值
    expect(runtimeForSetup({ ...presetForRuntime(active) })).toEqual(active);
    expect(presetForRuntime(active)).toEqual({ mode: 'identity5', timer: 'unlimited' });
    expect(presetForRuntime(runtimeForSetup({ mode: '1v1', timer: 120 }))).toEqual({ mode: '1v1', timer: 120 });
    // 返回设置后再改并开始：新模式/时限覆盖当前配置
    const changed = runtimeForSetup({ mode: '1v1', timer: 60 });
    expect(changed).toEqual({ seats: 2, timer: 60 });
  });
});

describe('phase44 倒计时格式与提示条时限文案（30/60/120/不限时）', () => {
  it('formatCountdown 向上取整到秒并夹在 0；30/60/120 完整秒数与 29→1 递减正确', () => {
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

  it('askText 默认仍是 30 秒；60/120 给对应总时长与文案；不限时无 countdownMs（不画会走的进度条）', () => {
    const req: UiRequest = { kind: 'skill-invoke', player: me, skill: 'luoshen' };
    expect(askText(req, me)).toMatchObject({ countdownMs: 30_000, countdownLabel: '剩余 30 秒' });
    expect(askText(req, me, 60_000)).toMatchObject({ countdownMs: 60_000, countdownLabel: '剩余 60 秒' });
    expect(askText(req, me, 120_000)).toMatchObject({ countdownMs: 120_000, countdownLabel: '剩余 120 秒' });
    expect(askText(req, me, 60_000, 59_000)).toMatchObject({ countdownMs: 60_000, countdownLabel: '剩余 59 秒' });
    expect(askText(req, me, 120_000, 1_001).countdownLabel).toBe('剩余 2 秒');
    const unlimited = askText(req, me, 0);
    expect(unlimited.tone).toBe('act');
    expect(unlimited.countdownMs).toBeUndefined();
    expect(unlimited.countdownLabel).toBe('不限时');
    // 等电脑操作时不显示任何时限文案，配置只影响人类自己的操作
    const waitingReq: UiRequest = { kind: 'skill-invoke', player: other, skill: 'luoshen' };
    const waiting = askText(waitingReq, me, 120_000);
    expect(waiting.tone).toBe('wait');
    expect(waiting.countdownMs).toBeUndefined();
    expect(waiting.countdownLabel).toBeUndefined();
    expect(askText(waitingReq, me, 0).countdownLabel).toBeUndefined();
  });
});

describe('phase44 HumanAgent 每次操作时限（fake timers）', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('30/60/120 秒：到期前保持 pending，整点才触发各自原有 fallback，结清后无残留计时器', async () => {
    // 30 秒 → 选择询问 fallback 现有首选 'a'
    const a30 = new HumanAgent(30_000);
    let settled30 = 0;
    a30.onSettled = () => void (settled30 += 1);
    let done30 = false;
    let value30: string | undefined;
    const p30 = a30.askForChoice(player, choiceReq).then((v) => {
      done30 = true;
      value30 = v;
    });
    await vi.advanceTimersByTimeAsync(29_999);
    expect(done30).toBe(false);
    expect(settled30).toBe(0);
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    await p30;
    expect(done30).toBe(true);
    expect(value30).toBe('a');
    expect(settled30).toBe(1);
    expect(a30.current).toBeNull();
    expect(vi.getTimerCount()).toBe(0);

    // 60 秒 → 技能询问 fallback 现有 false（不发动）
    const a60 = new HumanAgent(60_000);
    let settled60 = 0;
    a60.onSettled = () => void (settled60 += 1);
    let done60 = false;
    let value60: boolean | undefined;
    const p60 = a60.askForSkillInvoke(player, 'test').then((v) => {
      done60 = true;
      value60 = v;
    });
    await vi.advanceTimersByTimeAsync(59_999);
    expect(done60).toBe(false);
    expect(settled60).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    await p60;
    expect(done60).toBe(true);
    expect(value60).toBe(false);
    expect(settled60).toBe(1);
    expect(vi.getTimerCount()).toBe(0);

    // 120 秒 → 出牌询问 fallback 现有 null（放弃）
    const a120 = new HumanAgent(120_000);
    a120.onRequest = () => {};
    let settled120 = 0;
    a120.onSettled = () => void (settled120 += 1);
    let done120 = false;
    let value120: unknown = 'unset';
    const p120 = a120.askForPlayAction(player, { candidates: [], activeSkills: [] }).then((v) => {
      done120 = true;
      value120 = v;
    });
    await vi.advanceTimersByTimeAsync(119_999);
    expect(done120).toBe(false);
    expect(settled120).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    await p120;
    expect(done120).toBe(true);
    expect(value120).toBeNull();
    expect(settled120).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('手动先答：清掉本次计时器；超过原时限也不再触发 fallback/onSettled', async () => {
    for (const ms of [30_000, 60_000, 120_000]) {
      const agent = new HumanAgent(ms);
      let settled = 0;
      agent.onSettled = () => void (settled += 1);
      const pending = agent.askForChoice(player, choiceReq);
      await vi.advanceTimersByTimeAsync(ms - 5_000);
      agent.submit('b');
      expect(await pending).toBe('b'); // 手动答案优先，fallback 'a' 不生效
      expect(settled).toBe(1);
      expect(agent.current).toBeNull();
      expect(vi.getTimerCount()).toBe(0);
      await vi.advanceTimersByTimeAsync(ms * 2);
      expect(settled).toBe(1);
      expect(agent.current).toBeNull();
    }
  });

  it('下一次询问重新计满：不累计上一操作的已用时间或剩余时间（手动后/超时后都重置）', async () => {
    // 手动在 59 秒作答后，第二次询问仍获得完整 60 秒（不只在旧剩余的 1 秒后到期）
    const manual = new HumanAgent(60_000);
    let settledManual = 0;
    manual.onSettled = () => void (settledManual += 1);
    const first = manual.askForChoice(player, choiceReq);
    await vi.advanceTimersByTimeAsync(59_000);
    manual.submit('b');
    expect(await first).toBe('b');
    let secondDone = false;
    let secondValue: string | undefined;
    const second = manual.askForChoice(player, choiceReq).then((v) => {
      secondDone = true;
      secondValue = v;
    });
    await vi.advanceTimersByTimeAsync(59_999);
    expect(secondDone).toBe(false);
    expect(manual.current).not.toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    await second;
    expect(secondDone).toBe(true);
    expect(secondValue).toBe('a');
    expect(settledManual).toBe(2);

    // 超时托管后，下一次仍从零计满 30 秒
    const timed = new HumanAgent(30_000);
    let settledTimed = 0;
    timed.onSettled = () => void (settledTimed += 1);
    const timeoutFirst = timed.askForChoice(player, choiceReq);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(await timeoutFirst).toBe('a');
    let thirdDone = false;
    const third = timed.askForChoice(player, choiceReq).then(() => {
      thirdDone = true;
    });
    await vi.advanceTimersByTimeAsync(29_999);
    expect(thirdDone).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await third;
    expect(thirdDone).toBe(true);
    expect(settledTimed).toBe(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('不限时（0）：不启动任何定时器；远超 30 秒仍 pending 不自动代选，手动提交/取消正常', async () => {
    const agent = new HumanAgent(0);
    let requests = 0;
    let settled = 0;
    agent.onRequest = () => void (requests += 1);
    agent.onSettled = () => void (settled += 1);

    let done = false;
    let value: string | undefined;
    const pending = agent.askForChoice(player, choiceReq).then((v) => {
      done = true;
      value = v;
    });
    expect(requests).toBe(1);
    expect(agent.current).not.toBeNull();
    expect(vi.getTimerCount()).toBe(0);
    // 31 秒（刚过原默认）、10 分钟、2 小时：没有超时回调、没有自动选择
    await vi.advanceTimersByTimeAsync(31_000);
    expect(done).toBe(false);
    expect(settled).toBe(0);
    await vi.advanceTimersByTimeAsync(9 * 60_000);
    expect(done).toBe(false);
    expect(agent.current).not.toBeNull();
    await vi.advanceTimersByTimeAsync(2 * 60 * 60_000);
    expect(done).toBe(false);
    expect(settled).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    // 玩家终于手动提交：正常结清，接受的是玩家选择而不是 fallback 首选 'a'
    agent.submit('b');
    await pending;
    expect(done).toBe(true);
    expect(value).toBe('b');
    expect(settled).toBe(1);
    expect(agent.current).toBeNull();
    expect(vi.getTimerCount()).toBe(0);

    // 原允许取消的操作：不限时同样一直等，手动取消仍返回 null
    let cancelDone = false;
    let cancelValue: unknown = 'unset';
    const waitCancel = agent.askForPlayAction(player, { candidates: [], activeSkills: [] }).then((v) => {
      cancelDone = true;
      cancelValue = v;
    });
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(cancelDone).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    agent.submit(null);
    await waitCancel;
    expect(cancelDone).toBe(true);
    expect(cancelValue).toBeNull();
    expect(settled).toBe(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('清理/重开不串：旧局 dispose 清掉旧计时器且不再 resolve；新局 60 秒不受旧局 30 秒影响', async () => {
    const oldAgent = new HumanAgent(30_000);
    let oldSettled = 0;
    oldAgent.onSettled = () => void (oldSettled += 1);
    let oldDone = false;
    const oldPending = oldAgent.askForChoice(player, choiceReq).then(() => {
      oldDone = true;
    });
    expect(vi.getTimerCount()).toBe(1);
    oldAgent.dispose();
    expect(vi.getTimerCount()).toBe(0);
    expect(oldAgent.current).toBeNull();

    const newAgent = new HumanAgent(60_000);
    let newSettled = 0;
    newAgent.onSettled = () => void (newSettled += 1);
    let newDone = false;
    let newValue: string | undefined;
    const newPending = newAgent.askForChoice(player, choiceReq).then((v) => {
      newDone = true;
      newValue = v;
    });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(oldDone).toBe(false); // 旧局回调已被 dispose：即使旧时限到达也不触发
    expect(oldSettled).toBe(0);
    expect(newDone).toBe(false); // 新局是新的 60 秒，不继承旧局 30 秒
    expect(newSettled).toBe(0);
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(29_999);
    expect(newDone).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await newPending;
    expect(newDone).toBe(true);
    expect(newValue).toBe('a');
    expect(newSettled).toBe(1);
    expect(oldDone).toBe(false);
    expect(oldSettled).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    // 旧局 Promise 永不 resolve，不能污染新局
    expect(await Promise.race([oldPending.then(() => 'resolved'), Promise.resolve('still-pending')])).toBe('still-pending');
  });
});
