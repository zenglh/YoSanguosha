/**
 * 确定性随机数。引擎内禁止 Math.random（由 ESLint 强制）。
 *
 * 同一个 seed 必须复现同一局：AI 自对弈测试、bug 复现、录像回放（种子 + 人类
 * 操作序列）全部依赖这一点。
 */

/** mulberry32：32 位种子、周期足够、实现 6 行。 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Rng {
  private readonly next: () => number;

  constructor(seed: number) {
    this.next = mulberry32(seed);
  }

  /** [0, maxExclusive) 的整数 */
  int(maxExclusive: number): number {
    if (maxExclusive <= 0) throw new Error(`int(${maxExclusive}): 上界必须为正`);
    return Math.floor(this.next() * maxExclusive);
  }

  /** Fisher-Yates，原地洗牌并返回同一数组 */
  shuffle<T>(items: T[]): T[] {
    for (let i = items.length - 1; i > 0; i--) {
      const j = this.int(i + 1);
      const tmp = items[i] as T;
      items[i] = items[j] as T;
      items[j] = tmp;
    }
    return items;
  }

  /** 空数组返回 undefined，调用方必须处理 */
  pick<T>(items: readonly T[]): T | undefined {
    if (!items.length) return undefined;
    return items[this.int(items.length)];
  }
}
