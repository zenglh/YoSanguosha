import { describe, expect, it } from 'vitest';

/**
 * phase46 B 纯层边界静态探针：不启动 ESLint（C 段才启用全 Web 禁令），先用源码扫描锁住
 * `src/web/client/**` 不 import engine/ai/server/node/ws/非白名单 shared/DOM；transport 只碰浏览器
 * 凭据 API 且不写 storage/Math.random。
 */
const clientSources = import.meta.glob('../src/web/client/*.ts', { eager: true, query: '?raw', import: 'default' }) as Record<string, unknown>;
const transportSources = import.meta.glob('../src/web/transport/*.ts', { eager: true, query: '?raw', import: 'default' }) as Record<string, unknown>;

function sourceText(mod: unknown): string {
  if (typeof mod === 'string') return mod;
  if (typeof mod === 'object' && mod !== null && 'default' in (mod as Record<string, unknown>)) {
    const value = (mod as { default: unknown }).default;
    return typeof value === 'string' ? value : '';
  }
  return '';
}

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

function importSpecifiers(source: string): string[] {
  const out: string[] = [];
  const re = /(?:from\s+|import\s*)['"]([^'"]+)['"]/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(source)) !== null) out.push(match[1]!);
  return out;
}

describe('web client boundary · 纯客户端层源码扫描', () => {
  it('模块清单：transport/ws + client 全部新纯层文件存在且非空', () => {
    const clientNames = Object.keys(clientSources).map((key) => key.replace(/^.*\//, '')).sort();
    const transportNames = Object.keys(transportSources).map((key) => key.replace(/^.*\//, '')).sort();
    expect(transportNames).toEqual(['ws.ts']);
    for (const required of [
      'answers.ts', 'grace.ts', 'info.ts', 'interaction.ts', 'pace.ts', 'plans.ts', 'playback.ts',
      'pointer-latch.ts', 'replay.ts', 'setup.ts', 'skills.ts', 'store.ts', 'timers.ts', 'view-model.ts',
    ]) {
      expect(clientNames, `missing client/${required}`).toContain(required);
    }
    for (const key of [...Object.keys(clientSources), ...Object.keys(transportSources)]) {
      const text = sourceText(key in clientSources ? clientSources[key] : transportSources[key]);
      expect(text.length, key).toBeGreaterThan(100);
    }
  });

  it('src/web/client/** 只允许 protocol/shared/names/静态 data JSON/自身相对导入；无 engine/ai/server/node/ws/旧 web', () => {
    const allowed = (spec: string): boolean =>
      spec === '../../protocol' ||
      spec === '../../shared/names' ||
      spec.startsWith('../../data/') ||
      (spec.startsWith('./') && !spec.includes('..'));
    for (const [key, mod] of Object.entries(clientSources)) {
      const text = stripComments(sourceText(mod));
      const specs = importSpecifiers(text);
      // 自洽纯函数模块无需 import；其余纯层文件仍须有 import 以证明扫描确实读到非空源码。
      const selfContained = /\/(pointer-latch|table-layout)\.ts$/;
      if (!selfContained.test(key)) expect(specs.length, `${key} should have imports`).toBeGreaterThan(0);
      for (const spec of specs) {
        expect(allowed(spec), `${key} imports forbidden ${spec}`).toBe(true);
        expect(spec).not.toMatch(/engine|\/ai\/|server|\/shared\/(?!names)|node:|^ws$|^\.\.\/(answer|selection|card-plans|request|human-agent|main|table|grace|setup|pace|info|r4-interactions|log|names|seed|session-gate)/);
      }
      // 禁止任何相对上级文件（../xxx 非白名单）——协议/静态 JSON/shared names 例外上面已精确匹配
      for (const spec of specs) {
        if (spec.startsWith('../')) {
          expect(['../../protocol', '../../shared/names'].includes(spec) || spec.startsWith('../../data/'), `${key} unexpected parent import ${spec}`).toBe(true);
        }
      }
    }
  });

  it('src/web/client/** 不使用 DOM/window/document/网络/timer/storage/crypto/Math.random 全局或导入', () => {
    const banned = /\b(window|document|navigator|localStorage|sessionStorage|fetch|WebSocket|XMLHttpRequest|performance|requestAnimationFrame|cancelAnimationFrame|setTimeout|setInterval|clearTimeout|clearInterval|setImmediate|queueMicrotask|crypto|globalThis|Math\.random)\b/;
    for (const [key, mod] of Object.entries(clientSources)) {
      const text = stripComments(sourceText(mod));
      const found = banned.exec(text);
      expect(found?.[0], `${key} uses banned global ${found?.[0] ?? ''}`).toBeUndefined();
      expect(text).not.toMatch(/\bfrom\s+['"]node:/);
      expect(text).not.toMatch(/\bprocess\.|\bBuffer\b/);
      // 客户端不直接 import 传输层（app 组装）；transport 只由 app 层引入
      expect(text).not.toMatch(/from\s+['"][^'"]*transport/);
    }
  });

  it('transport/ws.ts：可用浏览器凭据 API，但不 import engine/ai/server/shared/旧 web/node；不碰 storage/localStorage/Math.random/token 日志', () => {
    const text = stripComments(sourceText(transportSources[Object.keys(transportSources)[0]!]));
    const specs = importSpecifiers(text);
    expect(specs).toEqual(['../../protocol', '../../protocol']);
    for (const spec of specs) expect(spec).toBe('../../protocol');
    for (const banned of ['localStorage', 'sessionStorage', 'indexedDB', 'document.cookie', 'Math.random', 'console.', 'navigator.sendBeacon']) {
      expect(text, `transport must not use ${banned}`).not.toContain(banned);
    }
    expect(text).not.toMatch(/from\s+['"][^'"]*(engine|\/ai\/|server|shared|node:)/);
    expect(text).toContain('history.replaceState');
    expect(text).toContain("method: 'POST'");
    expect(text).toContain('credentials:');
    expect(text).toContain('cache:');
  });
});
