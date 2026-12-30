import { mkdirSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { build } from 'vite';
import { describe, expect, it } from 'vitest';
import { assertClientBoundary, clientBoundaryPlugin } from '../../scripts/vite-client-boundary';

/**
 * phase46 C2：Vite 构建期客户端边界（generateBundle 检查每个输出 chunk 的 moduleIds）。
 * 真实 Vite 构建负例必须非零/拒绝；纯模块图探针与正例同时覆盖。
 */
const root = process.cwd();
const tmpBase = resolve(root, 'tmp/phase46-web-cutover/vite-boundary');

function makeFixture(name: string, entrySource: string): string {
  const dir = join(tmpBase, name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'index.html'), '<!doctype html><html><body><div id="app"></div><script type="module" src="/entry.ts"></script></body></html>\n', 'utf8');
  writeFileSync(join(dir, 'entry.ts'), entrySource, 'utf8');
  return dir;
}

describe('Vite 客户端边界插件（phase46）', () => {
  it('assertClientBoundary：engine/ai/server 模块与 node 内置出现在任意 chunk moduleIds 即抛错；正常浏览器模块通过', () => {
    expect(() =>
      assertClientBoundary({
        'assets/index.js': { type: 'chunk', moduleIds: ['\0vite/preload-helper.js', '/repo/src/web/app.ts', '/repo/src/protocol/guard.ts'] },
        'assets/style.css': { type: 'asset' },
      }),
    ).not.toThrow();
    for (const bad of [
      '/repo/src/engine/room.ts',
      'C:/repo/src/ai/ai-agent.ts',
      '/repo/src/server/session/game-session.ts',
      'node:fs',
      '\0node:crypto',
    ]) {
      expect(() =>
        assertClientBoundary({ 'assets/vendor.js': { type: 'chunk', moduleIds: ['/repo/src/web/app.ts', bad] } }),
        bad,
      ).toThrow(/phase46 client boundary violation/);
    }
    expect(clientBoundaryPlugin().name).toBe('phase46-client-boundary');
  }, 30000);

  it('真实 Vite 构建正例：仅浏览器模块 → 成功产出且 plugin 通过', async () => {
    const dir = makeFixture('ok', "import { cardLabel } from '../../../../src/shared/names';\ndocument.getElementById('app')!.textContent = cardLabel('slash');\n");
    const out = await build({
      configFile: false,
      root: dir,
      logLevel: 'silent',
      plugins: [clientBoundaryPlugin()],
      build: { outDir: join(dir, 'dist'), emptyOutDir: true, write: true },
    });
    expect(out).toBeDefined();
  }, 60000);

  it('真实 Vite 构建负例：入口 import engine（即使未使用/被 tree-shake 引用）→ 构建拒绝，错误含 phase46 client boundary violation', async () => {
    const relEngine = relative(join(tmpBase, 'bad'), join(root, 'src/engine/room')).split('\\').join('/');
    const dir = makeFixture('bad', `import { Room } from '${relEngine}';\n(globalThis as unknown as { __x?: unknown }).__x = Room;\n`);
    await expect(
      build({
        configFile: false,
        root: dir,
        logLevel: 'silent',
        plugins: [clientBoundaryPlugin()],
        build: { outDir: join(dir, 'dist'), emptyOutDir: true, write: true },
      }),
    ).rejects.toThrow(/phase46 client boundary violation/);
  }, 60000);
});
