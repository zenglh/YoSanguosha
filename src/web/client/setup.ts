import type { GameMode, StartSetup, TimerPreset } from '../../protocol';

/**
 * 开局设置与 URL 解析（phase44 语义；phase46 B 纯层）。
 *
 * 只做表单常量/文案、旧 URL → StartSetup、种子显式解析与字符串 helper。
 * 不读 window/history/storage（副作用归 app），不生成随机种子（默认种子只来自服务端 started.setup），
 * 也不 import shared/game-setup：客户端只用这里自己的映射，实际生效配置只信 started.setup。
 */

export interface GameSetup {
  readonly mode: GameMode;
  readonly timer: TimerPreset;
}

export const DEFAULT_SETUP: GameSetup = Object.freeze({ mode: '1v1', timer: 30 });

/** 旧调试 URL 允许的座位数；产品设置页只暴露 2（1v1）与 5（身份局） */
export const ALLOWED_SEAT_COUNTS: readonly number[] = [2, 5, 6, 7, 8];
export const DEFAULT_SEAT_COUNT = 2;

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

/**
 * phase49 M1 开局画面展示短句（只属客户端展示层，不改模式/时限真值）。
 * 集中于此便于 UI 与测试锁定；新增文案时重跑 scripts/build-water-ink-fonts.py 覆盖字形。
 */
export const SETUP_DISPLAY = Object.freeze({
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
  modeLines: Object.freeze({ '1v1': '一将当关 · 与电脑单挑', identity5: '五人同席 · 各怀心事' } as Readonly<Record<GameMode, string>>),
  start: '开始游戏',
  connecting: '正在连接…',
  footnote: '单机对局 · 其余席位由电脑执掌 · 无需登录',
});

export const UNLIMITED_LABEL = '不限时';

/** sessionStorage 刷新闸键：每次真正发送 start 时写 '1'；加载时有该标记且非 setup=1 就停在设置 */
export const AUTO_STARTED_KEY = 'sgs.autoStarted';
export const AUTO_STARTED_VALUE = '1';

/** 倒计时显示：按剩余毫秒向上取整到秒，夹在 0 以上（不提前显示 0） */
export function formatCountdown(remainingMs: number): string {
  const seconds = Math.max(0, Math.ceil(remainingMs / 1000));
  return `剩余 ${seconds} 秒`;
}

/** 操作中提示条的时限文案：不限时只显示文本；有限时限显示「剩余 N 秒」 */
export function timerBannerLabel(timer: TimerPreset, remainingMs?: number): string {
  if (timer === 'unlimited') return UNLIMITED_LABEL;
  return formatCountdown(remainingMs ?? timer * 1000);
}

export function parseModePreset(raw: string | null | undefined): GameMode | undefined {
  return raw === '1v1' || raw === 'identity5' ? raw : undefined;
}

export function parseTimerPreset(raw: string | null | undefined): TimerPreset | undefined {
  switch (raw) {
    case '30':
      return 30;
    case '60':
      return 60;
    case '120':
      return 120;
    case 'unlimited':
      return 'unlimited';
    default:
      return undefined;
  }
}

function seatsForMode(mode: GameMode): number {
  return mode === 'identity5' ? 5 : 2;
}

/** 显式 seed 只接受安全整数（旧有限小数不再支持，客户端不猜） */
export function parseSeedInput(raw: string | null | undefined): number | undefined {
  if (raw === null || raw === undefined) return undefined;
  const trimmed = raw.trim();
  if (trimmed === '') return undefined;
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed)) return undefined;
  return Object.is(parsed, -0) ? 0 : parsed;
}

/** 显式调试种子：URL 里给了安全整数就返回原值（含 0 与负数），否则 undefined */
export function explicitSeed(search: string): number | undefined {
  return parseSeedInput(new URLSearchParams(search).get('seed'));
}

/**
 * 断线后重连显式 seed 新局的纯后继（仅此一处；与 shared/game-setup successorSeed 逐值一致）。
 * 正常开局/restart 的种子一律由服务端 started.setup 给出，客户端不计算、不生成随机种子。
 */
export function explicitSuccessor(previous: number): number {
  return ((previous >>> 0) + 1) >>> 0;
}

/**
 * 把查询串里的 seed 替换为实际种子，保留其它参数（顺序按 URLSearchParams 规则）。
 * 旧 debug 链接重开/显式 seed 开局后由 app 用 history.replaceState 写回地址栏。
 */
export function withSeed(search: string, seed: number): string {
  const params = new URLSearchParams(search);
  params.set('seed', String(seed));
  return `?${params.toString()}`;
}

/** 保留 pathname 与 hash，只替换 query 里的 seed（纯字符串 helper，副作用由 app 调 history） */
export function withSeedInLocation(loc: { readonly pathname: string; readonly search: string; readonly hash: string }, seed: number): string {
  return `${loc.pathname}${withSeed(loc.search, seed)}${loc.hash}`;
}

/** 旧版调试 URL 的运行时参数：出现任意一个即按显式 URL 直接开局（`setup=1` 或刷新闸可强制回设置） */
const LEGACY_PARAM_KEYS = ['players', 'seed', 'seat', 'pace', 'debug'] as const;

/** `resolveLaunch` 的结果：首屏是否停在设置、表单预选值/预填种子，以及直启时的 StartSetup */
export interface LaunchPlan {
  readonly startInSetup: boolean;
  readonly preset: GameSetup;
  /** 仅显式安全整数 seed 预填（setup=1&seed=N 或刷新闸带 seed 的旧 URL）；普通根没有 */
  readonly prefillSeed?: number;
  /** 仅 startInSetup=false 时给出：直接发给 start 的纯描述 */
  readonly start?: StartSetup;
}

function setupPreset(params: URLSearchParams, timer: TimerPreset): GameSetup {
  const explicitMode = parseModePreset(params.get('mode'));
  let presetMode: GameMode = DEFAULT_SETUP.mode;
  if (explicitMode !== undefined) {
    presetMode = explicitMode;
  } else if (params.has('players')) {
    const requested = Number(params.get('players'));
    if (requested === 5) presetMode = 'identity5';
    else if (requested === 2) presetMode = '1v1';
  }
  return { mode: presetMode, timer };
}

/**
 * 解析 `location.search` 决定首屏（phase44 语义 + phase46 刷新闸）。
 *
 * - `setup=1`：强制进入设置；预选 mode/timer，`seed` 安全整数预填。
 * - `storedAutoStarted === true`（本标签页此前真正发过 start）且非 setup=1：即使 URL 因显式 seed
 *   同步而带旧参数，也停在设置从 URL 预选（不自动连接）。
 * - 没有任何旧参数 `players/seed/seat/pace/debug`：进入设置（mode/timer 只预选）。
 * - 有旧参数且无 setup=1、无刷新闸：映射为直启 `StartSetup`：
 *   `players=2`→`{mode:'1v1'}`；`players=5/6/7/8`→`{mode:'identity5',debug:{players}}`；
 *   缺 `players` 时按 `mode`，否则默认 1v1；`timer` 合法值否则 30；
 *   `seat` 有限数夹到 `[0, seatCount-1]`（非整数向下取整、非法忽略）；`seed` 仅安全整数才带，
 *   否则省略由服务端 crypto 生成。
 */
export function resolveLaunch(search: string, storedAutoStarted: boolean | string | null | undefined = false): LaunchPlan {
  const params = new URLSearchParams(search);
  const forceSetup = params.get('setup') === '1';
  const legacyPresent = LEGACY_PARAM_KEYS.some((key) => params.has(key));
  const timer = parseTimerPreset(params.get('timer')) ?? DEFAULT_SETUP.timer;
  const refreshed = storedAutoStarted === true || storedAutoStarted === AUTO_STARTED_VALUE;

  if (forceSetup || refreshed || !legacyPresent) {
    const preset = setupPreset(params, timer);
    const seed = explicitSeed(search);
    return {
      startInSetup: true,
      preset,
      ...(seed !== undefined ? { prefillSeed: seed } : {}),
    };
  }

  let seats = DEFAULT_SEAT_COUNT;
  if (params.has('players')) {
    const requested = Number(params.get('players'));
    seats = ALLOWED_SEAT_COUNTS.includes(requested) ? requested : DEFAULT_SEAT_COUNT;
  } else if (params.has('mode')) {
    seats = seatsForMode(parseModePreset(params.get('mode')) ?? DEFAULT_SETUP.mode);
  }
  // 直启口径：players=5/6/7/8 一律 identity5（6/7/8 带 debug.players），只有 2 人才是 1v1
  const mode: GameMode = seats === 2 ? '1v1' : 'identity5';

  const debugPlayers = params.has('players') ? Math.trunc(Number(params.get('players'))) : NaN;
  const debug: { players?: 2 | 5 | 6 | 7 | 8; seat?: number } = {};
  if (debugPlayers === 5 || debugPlayers === 6 || debugPlayers === 7 || debugPlayers === 8) {
    debug.players = debugPlayers;
  }
  if (params.has('seat')) {
    const wanted = Number(params.get('seat'));
    if (Number.isFinite(wanted)) {
      debug.seat = Math.max(0, Math.min(seats - 1, Math.trunc(wanted)));
    }
  }
  const seed = explicitSeed(search);
  const start: StartSetup = {
    mode,
    timer,
    ...(seed !== undefined ? { seed } : {}),
    ...(Object.keys(debug).length > 0 ? { debug } : {}),
  };
  return { startInSetup: false, preset: { mode, timer }, start };
}

/** 终局「更改设置」/设置预选：当前 started.setup 映射回表单（5 人且 seatCount 5 → identity5，其余 1v1；timer 原值） */
export function presetFromStarted(setup: { readonly mode: GameMode; readonly timer: TimerPreset; readonly seatCount: number }): GameSetup {
  return {
    mode: setup.mode === 'identity5' && setup.seatCount === 5 ? 'identity5' : '1v1',
    timer: setup.timer,
  };
}

/** 设置表单 → 待发 StartSetup：seed 输入只接受安全整数（空/非法省略由服务端生成） */
export function formStartSetup(mode: GameMode, timer: TimerPreset, seedInput?: string | number | null): StartSetup {
  const seed = typeof seedInput === 'number'
    ? (Number.isSafeInteger(seedInput) ? seedInput : undefined)
    : parseSeedInput(seedInput);
  return { mode, timer, ...(seed !== undefined ? { seed } : {}) };
}
