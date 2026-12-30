/**
 * 模式 / 时限映射与种子后继（phase45 从 `src/web/setup.ts`、`src/web/seed.ts` 抽出的纯规则）。
 * 全项目唯一一份：旧 Web 设置页与服务端 `GameSession` 都查这里。无 DOM / Node / timer / 随机源。
 */

export type GameMode = '1v1' | 'identity5';
export type TimerPreset = 30 | 60 | 120 | 'unlimited';

export interface GameSetup {
  readonly mode: GameMode;
  readonly timer: TimerPreset;
}

/** 实际交给会话的配置：人数 + 每次人类操作的超时毫秒数（0 = 不限时） */
export interface RuntimeSetup {
  readonly seats: number;
  readonly timer: TimerPreset;
}

export const DEFAULT_SETUP: GameSetup = Object.freeze({ mode: '1v1', timer: 30 });

/** 旧调试 URL 允许的座位数；产品设置页只暴露 2（1v1）与 5（身份局） */
export const ALLOWED_SEAT_COUNTS: readonly number[] = [2, 5, 6, 7, 8];
export const DEFAULT_SEAT_COUNT = 2;

export function seatsForMode(mode: GameMode): number {
  return mode === 'identity5' ? 5 : 2;
}

/** 人数 → 设置页模式；旧调试的 6/7/8 人只用于直启，回到设置时按默认 1v1 展示 */
export function modeForSeats(seats: number): GameMode {
  return seats === 5 ? 'identity5' : '1v1';
}

export function runtimeForSetup(setup: GameSetup): RuntimeSetup {
  return { seats: seatsForMode(setup.mode), timer: setup.timer };
}

export function presetForRuntime(runtime: RuntimeSetup): GameSetup {
  return { mode: modeForSeats(runtime.seats), timer: runtime.timer };
}

/** 每次人类操作的超时毫秒数；0 表示不限时（不启动超时定时器） */
export function timeoutMsFor(timer: TimerPreset): number {
  return timer === 'unlimited' ? 0 : timer * 1000;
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

/**
 * 显式调试种子下重开的后继种子（phase41）：取上一局种子的无符号 32 位值加一，
 * `0xffffffff` 溢出回到 `0`。`Rng` 本就按 `>>> 0` 归一，所以整串对局确定可复现。
 */
export function successorSeed(previous: number): number {
  return ((previous >>> 0) + 1) >>> 0;
}
