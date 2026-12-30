import {
  ALLOWED_SEAT_COUNTS,
  DEFAULT_SEAT_COUNT,
  DEFAULT_SETUP,
  modeForSeats,
  parseModePreset,
  parseTimerPreset,
  seatsForMode,
  timeoutMsFor,
} from '../shared/game-setup';
import type { GameMode, GameSetup, RuntimeSetup, TimerPreset } from '../shared/game-setup';

export {
  ALLOWED_SEAT_COUNTS,
  DEFAULT_SEAT_COUNT,
  DEFAULT_SETUP,
  modeForSeats,
  parseModePreset,
  parseTimerPreset,
  presetForRuntime,
  runtimeForSetup,
  seatsForMode,
  successorSeed,
  timeoutMsFor,
} from '../shared/game-setup';
export type { GameMode, GameSetup, RuntimeSetup, TimerPreset } from '../shared/game-setup';

/**
 * 开局设置与人类操作时限（phase44，纯逻辑，不碰 DOM）。
 *
 * 产品开局只提供两种模式：`1v1`（2 人，1 真人 + 1 电脑）与 `identity5`（5 人身份局，1 真人 + 4 电脑）。
 * 时限是**每次人类操作**的思考时限：30/60/120 秒，或 `unlimited`（不限时，不启动任何超时定时器）。
 *
 * URL 约定见 `resolveLaunch`：普通根路径（没有旧运行时参数）进入设置；旧调试参数
 * `players/seed/seat/pace/debug`（以及 `?setup=1` 强制设置）保留快速直启能力。
 *
 * phase45：模式/时限/种子后继的映射已抽到 `src/shared/game-setup.ts`（服务端与旧 Web 同一份），
 * 本文件保留 UI 文案与 URL 解析并再导出原符号。
 */

/** `resolveLaunch` 的结果：首屏是否停在设置，以及设置预选值/直启实际使用的配置 */
export interface LaunchPlan extends RuntimeSetup {
  readonly startInSetup: boolean;
  readonly preset: GameSetup;
}

/** 旧版调试 URL 的运行时参数：出现任意一个即按显式 URL 直接开局（`setup=1` 可强制回到设置） */
const LEGACY_PARAM_KEYS = ['players', 'seed', 'seat', 'pace', 'debug'] as const;

export const MODE_CHOICES: readonly { readonly value: GameMode; readonly label: string; readonly description: string }[] = [
  {
    value: '1v1',
    label: '1v1 人机',
    description: '默认。1 名真人对 1 名电脑，随机决定先后手，双方各 5 名候选武将。',
  },
  {
    value: 'identity5',
    label: '5 人身份局',
    description: '1 名真人 + 4 名电脑，沿用现有 5 人身份配置（主公、忠臣、2 名反贼、内奸）。',
  },
];

export const TIMER_CHOICES: readonly { readonly value: TimerPreset; readonly label: string; readonly description: string }[] = [
  {
    value: 30,
    label: '30 秒',
    description: '默认。每次操作限时 30 秒，超时按现有规则托管。',
  },
  {
    value: 60,
    label: '60 秒',
    description: '每次操作限时 60 秒，超时按现有规则托管。',
  },
  {
    value: 120,
    label: '120 秒',
    description: '每次操作限时 120 秒，超时按现有规则托管。',
  },
  {
    value: 'unlimited',
    label: '不限时',
    description: '一直等待你手动操作，不自动出牌、不自动托管。',
  },
];

export const SETUP_NOTE =
  '计时只针对你的每次操作思考时间，不含电脑行动与动画；每次新的操作重新计满所选时长。超时按现有规则自动托管；选择「不限时」时不会自动操作。';

export const UNLIMITED_LABEL = '不限时';

/** 倒计时显示：按剩余毫秒向上取整到秒，夹在 0 以上（不提前显示 0） */
export function formatCountdown(remainingMs: number): string {
  const seconds = Math.max(0, Math.ceil(remainingMs / 1000));
  return `剩余 ${seconds} 秒`;
}

/** 操作中提示条的时限文案：不限时只显示文本；有限时限显示「剩余 N 秒」 */
export function timerBannerLabel(timer: TimerPreset, remainingMs?: number): string {
  if (timer === 'unlimited') return UNLIMITED_LABEL;
  return formatCountdown(remainingMs ?? timeoutMsFor(timer));
}

/**
 * 解析 `location.search` 决定首屏。
 *
 * - `setup=1`：强制进入设置，即使同时带有旧参数。预选模式取 `mode`（`1v1|identity5`），
 *   缺省/非法时再参考 `players`（仅 2/5 可映射），否则默认 1v1；时限取 `timer`
 *   （`30|60|120|unlimited`），缺省/非法回退 30 秒。
 * - 没有任何旧运行时参数（`players/seed/seat/pace/debug`）：进入设置；新参数 `mode/timer`
 *   只负责预选，不会自动开局；未知查询参数（如统计参数）不触发直启。
 * - 带有任意旧运行时参数且没有 `setup=1`：沿用旧行为直接开局。座位数 `players` 优先
 *   （合法值 2/5/6/7/8，非法回退 2），未给 `players` 时允许 `mode` 选 2/5，否则默认 2；
 *   时限取 `timer`，缺省/非法回退 30 秒。`seed`/`seat`/`pace`/`debug` 语义完全不变。
 */
export function resolveLaunch(search: string): LaunchPlan {
  const params = new URLSearchParams(search);
  const forceSetup = params.get('setup') === '1';
  const legacyPresent = LEGACY_PARAM_KEYS.some((key) => params.has(key));
  const timer = parseTimerPreset(params.get('timer')) ?? DEFAULT_SETUP.timer;

  if (forceSetup || !legacyPresent) {
    const explicitMode = parseModePreset(params.get('mode'));
    let presetMode: GameMode = DEFAULT_SETUP.mode;
    if (explicitMode !== undefined) {
      presetMode = explicitMode;
    } else if (params.has('players')) {
      const requested = Number(params.get('players'));
      if (requested === 5) presetMode = 'identity5';
      else if (requested === 2) presetMode = '1v1';
    }
    return {
      startInSetup: true,
      preset: { mode: presetMode, timer },
      seats: seatsForMode(presetMode),
      timer,
    };
  }

  let seats = DEFAULT_SEAT_COUNT;
  if (params.has('players')) {
    const requested = Number(params.get('players'));
    seats = ALLOWED_SEAT_COUNTS.includes(requested) ? requested : DEFAULT_SEAT_COUNT;
  } else if (params.has('mode')) {
    seats = seatsForMode(parseModePreset(params.get('mode')) ?? DEFAULT_SETUP.mode);
  }
  return {
    startInSetup: false,
    preset: { mode: modeForSeats(seats), timer },
    seats,
    timer,
  };
}
