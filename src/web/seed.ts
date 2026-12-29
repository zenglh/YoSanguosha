/**
 * 开局的随机种子解析（Web 入口专用，纯逻辑，不碰 DOM）。
 *
 * - 不带 `seed` 参数：每次调用 `resolveSeed` 都用 Web Crypto 取一个新的 uint32 正整数，
 *   所以打开/刷新页面就是新的一局（phase24）。
 * - 带 `?seed=<n>`：按数值原样使用，同一种子完全确定可复现（自动化、排查、回放）。
 *
 * 引擎的 `room.rng` 确定性语义不变：它拿到的永远是一个确定的数，随机只发生在这里。
 * 不用 `Math.random`（任务口径与引擎侧禁令一致）；`crypto.getRandomValues` 不可用时
 * 才退到时间与高精度计时器的异或（极端回退，熵低，仅保证页面还能开一局）。
 */

/** 0 不是合法的新种子（留作显式 `?seed=0` 的确定性入口）；其余映射到 1..0xffffffff */
function positiveUint32(value: number): number {
  const normalized = value >>> 0;
  return normalized === 0 ? 1 : normalized;
}

/** 极端回退：crypto 不可用或调用抛错时才用时间与高精度计时器的异或（熵低，仅保证还能开一局）。 */
function timeFallbackUint32(): number {
  const ticks = typeof performance !== 'undefined' ? Math.floor(performance.now() * 1000) : 0;
  return (Date.now() ^ ticks) >>> 0;
}

/** 浏览器 Web Crypto：一次取一个 uint32，转成正整数。 */
function cryptoUint32(): number {
  const source = globalThis.crypto;
  if (source?.getRandomValues) {
    try {
      const buffer = new Uint32Array(1);
      source.getRandomValues(buffer);
      return buffer[0] ?? 0;
    } catch {
      // crypto.getRandomValues 存在但抛错（如被策略禁用）：走下面同一时间回退，不让模块加载/开局崩掉
    }
  }
  return timeFallbackUint32();
}

/** 生成一个新的随机种子。`uint32` 源可注入，仅测试用。 */
export function newSeed(random: () => number = cryptoUint32): number {
  return positiveUint32(random());
}

/** 显式调试种子：URL 里给了有限数值就返回原值（含 `0` 与负数），否则 `undefined`。 */
export function explicitSeed(search: string): number | undefined {
  const raw = new URLSearchParams(search).get('seed');
  if (raw !== null && raw.trim() !== '') {
    const parsed = Number(raw);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

/**
 * 从 `location.search`（如 `?players=2&seed=42`）解析种子。
 *
 * 显式且有限的数值一律按原值返回（含 `0` 与负数：`Rng` 内部按 `>>> 0` 归一）。
 * 没有参数、空串、非数值 → 生成新种子。`random` 仅测试用注入。
 */
export function resolveSeed(search: string, random: () => number = cryptoUint32): number {
  const explicit = explicitSeed(search);
  return explicit !== undefined ? explicit : newSeed(random);
}

/**
 * 显式调试种子下重开的后继种子（phase41）：取上一局种子的无符号 32 位值加一，
 * `0xffffffff` 溢出回到 `0`。`Rng` 本就按 `>>> 0` 归一，所以整串对局确定可复现。
 */
export function successorSeed(previous: number): number {
  return ((previous >>> 0) + 1) >>> 0;
}

/**
 * 重开一局用哪个种子：
 * - 首局带 `?seed=<n>`：走确定性后继 `successorSeed`，同一起始 N 的整串对局可复现，重开不会永远同一局；
 * - 默认页面（没有显式种子）：每次重开都重新向随机源取一个新种子，不沿用上一局 rng/种子。
 */
export function nextGameSeed(
  previous: number,
  explicit: boolean,
  random: () => number = cryptoUint32,
): number {
  return explicit ? successorSeed(previous) : newSeed(random);
}

/**
 * 把查询串里的 `seed` 替换为当前实际种子，保留 `players`/`pace`/`debug`/`seat` 等其它参数
 * （显式调试模式重开时由 main 用 history.replaceState 写回地址栏，刷新/复制链接重现当前局）。
 */
export function withSeed(search: string, seed: number): string {
  const params = new URLSearchParams(search);
  params.set('seed', String(seed));
  return `?${params.toString()}`;
}
