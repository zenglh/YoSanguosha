import { describe, expect, it, vi } from 'vitest';
import { newSeed, resolveSeed } from '../src/web/seed';

/**
 * 默认随机种子（phase24）：不带 `seed` 参数时每次用 Web Crypto 取新 uint32 正整数；
 * 显式 `?seed=<n>` 保持完全确定可复现。引擎 `room.rng` 的确定性不变——这里只测入口解析。
 */
describe('开局的随机种子解析', () => {
  it('显式 seed 原样采用且可复现：0 不被当成缺省', () => {
    expect(resolveSeed('?seed=0')).toBe(0);
    expect(resolveSeed('?players=2&seed=0')).toBe(0);
    for (const raw of ['0', '1', '7', '42', '123456', '4294967295']) {
      const a = resolveSeed(`?players=2&seed=${raw}`);
      const b = resolveSeed(`?players=2&seed=${raw}`);
      expect(a, raw).toBe(Number(raw));
      expect(b, raw).toBe(a);
    }
  });

  it('显式 seed 不去碰随机源：注入的随机函数一次都不该被调用', () => {
    const random = vi.fn(() => 0xdeadbeef);
    expect(resolveSeed('?seed=0', random)).toBe(0);
    expect(resolveSeed('?seed=99', random)).toBe(99);
    expect(random).not.toHaveBeenCalled();
  });

  it('不带 seed 参数：每次调用都生成新种子，来自注入的 uint32 源', () => {
    const values = [0x9e3779b9, 0x12345678, 0xffffffff];
    let index = 0;
    const random = vi.fn(() => values[index++]!);
    expect(resolveSeed('', random)).toBe(0x9e3779b9);
    expect(resolveSeed('?players=2', random)).toBe(0x12345678);
    expect(resolveSeed('?players=2&seat=0', random)).toBe(0xffffffff);
    expect(random).toHaveBeenCalledTimes(3);
  });

  it('空值与非数值按缺省处理；0 源映射到 1，种子始终是正整数', () => {
    expect(resolveSeed('?seed=', () => 123)).toBe(123);
    expect(resolveSeed('?seed=%20', () => 456)).toBe(456);
    expect(resolveSeed('?seed=abc', () => 789)).toBe(789);
    expect(resolveSeed('?seed=NaN', () => 790)).toBe(790);
    expect(newSeed(() => 0)).toBe(1);
    expect(newSeed(() => 0x80000000)).toBe(0x80000000);
    expect(newSeed(() => 0xffffffff)).toBe(0xffffffff);
  });

  it('真实 Web Crypto：连续生成 64 个种子均为 uint32 正整数且几乎不重复', () => {
    const seeds = Array.from({ length: 64 }, () => resolveSeed(''));
    for (const seed of seeds) {
      expect(Number.isInteger(seed)).toBe(true);
      expect(seed).toBeGreaterThan(0);
      expect(seed).toBeLessThanOrEqual(0xffffffff);
    }
    expect(new Set(seeds).size).toBeGreaterThanOrEqual(63);
  });

  it('crypto 不可用时退到时间源：仍返回正整数，不抛错', () => {
    try {
      vi.stubGlobal('crypto', undefined);
      for (let i = 0; i < 5; i += 1) {
        const seed = newSeed();
        expect(Number.isInteger(seed)).toBe(true);
        expect(seed).toBeGreaterThan(0);
        expect(seed).toBeLessThanOrEqual(0xffffffff);
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('crypto.getRandomValues 存在但抛错时也退到时间源：不抛错、返回正整数，显式 seed 仍确定', () => {
    try {
      vi.stubGlobal('crypto', {
        getRandomValues: () => {
          throw new Error('getRandomValues blocked');
        },
      });
      for (let i = 0; i < 5; i += 1) {
        const seed = newSeed();
        expect(Number.isInteger(seed)).toBe(true);
        expect(seed).toBeGreaterThan(0);
        expect(seed).toBeLessThanOrEqual(0xffffffff);
      }
      expect(resolveSeed('')).toBeGreaterThan(0);
      expect(resolveSeed('?seed=0')).toBe(0);
      expect(resolveSeed('?seed=42')).toBe(42);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
