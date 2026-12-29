import { describe, expect, it } from 'vitest';
import { Rng, mulberry32 } from '../src/engine/rng';

describe('确定性随机数', () => {
  it('同一 seed 给出同一序列', () => {
    const a = mulberry32(12345);
    const b = mulberry32(12345);
    const seqA = Array.from({ length: 20 }, () => a());
    const seqB = Array.from({ length: 20 }, () => b());
    expect(seqB).toEqual(seqA);
  });

  it('不同 seed 给出不同序列', () => {
    const seq = (seed: number) => Array.from({ length: 20 }, mulberry32(seed));
    expect(seq(2)).not.toEqual(seq(1));
  });

  it('输出落在 [0,1)', () => {
    const rng = mulberry32(7);
    for (let i = 0; i < 500; i++) {
      const v = rng();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('int 落在 [0, n)', () => {
    const rng = new Rng(9);
    for (let i = 0; i < 500; i++) {
      const v = rng.int(6);
      expect(Number.isInteger(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(6);
    }
  });

  it('int(0) 必须抛错而不是返回 NaN', () => {
    expect(() => new Rng(1).int(0)).toThrow();
  });

  it('shuffle 只重排、不增删，且可复现', () => {
    const source = Array.from({ length: 30 }, (_, i) => i);
    const a = new Rng(3).shuffle([...source]);
    const b = new Rng(3).shuffle([...source]);
    expect(a).toEqual(b);
    expect([...a].sort((x, y) => x - y)).toEqual(source);
    expect(a).not.toEqual(source);
  });

  it('shuffle 在空数组与单元素数组上不出错', () => {
    expect(new Rng(1).shuffle([])).toEqual([]);
    expect(new Rng(1).shuffle([7])).toEqual([7]);
  });

  it('pick 空数组返回 undefined', () => {
    expect(new Rng(1).pick([])).toBeUndefined();
    expect(new Rng(1).pick(['x'])).toBe('x');
  });
});
