import { describe, expect, it } from 'vitest';
import { explicitSeed, resolveLaunch, withSeed } from '../src/web/client/setup';

/**
 * phase24 默认随机种子 → phase46 C2：
 * 浏览器不再生成种子（WebCrypto/time fallback/newSeed/nextGameSeed 已随旧内嵌路径删除）；
 * 默认页面由服务端 `started.setup.seed` 生成并回传，客户端只在显式安全整数 seed 时直传/同步 URL。
 */
describe('开局种子解析（纯远程客户端）', () => {
  it('显式安全整数 seed 原样被 StartSetup 采用且可复现（含 0 与负数）', () => {
    expect(explicitSeed('?seed=0')).toBe(0);
    expect(explicitSeed('?players=2&seed=0')).toBe(0);
    for (const raw of ['0', '1', '7', '42', '123456', '4294967295', '-5']) {
      const a = resolveLaunch(`?players=2&seed=${raw}`);
      const b = resolveLaunch(`?players=2&seed=${raw}`);
      expect(a.start?.seed, raw).toBe(Number(raw));
      expect(b.start).toEqual(a.start);
    }
  });

  it('不带 seed / 空值 / 非安全整数：客户端不生成种子（StartSetup 无 seed 字段，由服务端 crypto 生成）', () => {
    for (const search of ['?players=2', '?players=2&seed=', '?players=2&seed=%20', '?players=2&seed=abc', '?players=2&seed=1.5', '?players=2&seed=9007199254740992']) {
      const plan = resolveLaunch(search);
      expect(plan.startInSetup).toBe(false);
      expect(plan.start).toBeDefined();
      expect('seed' in (plan.start ?? {})).toBe(false);
      expect(explicitSeed(search)).toBeUndefined();
    }
    const root = resolveLaunch('');
    expect(root.startInSetup).toBe(true);
    expect(root.prefillSeed).toBeUndefined();
    expect('start' in root).toBe(false);
  });

  it('withSeed 只替换显式 URL 同步的 seed，保留其它参数；默认非显式不写（由 app 依据 started.setup.explicitSeed 控制）', () => {
    expect(withSeed('?players=2&pace=fast&seed=41', 42)).toBe('?players=2&pace=fast&seed=42');
    expect(withSeed('?players=2', 0)).toBe('?players=2&seed=0');
    const params = new URLSearchParams(withSeed('?a=1&seed=2&b=3&seed=4', 99));
    expect(params.getAll('a')).toEqual(['1']);
    expect(params.getAll('b')).toEqual(['3']);
    expect(params.getAll('seed')).toEqual(['99']);
  });
});
