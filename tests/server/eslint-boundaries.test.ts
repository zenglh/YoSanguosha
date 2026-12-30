import { resolve } from 'node:path';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

/**
 * phase45 边界规则可被真实触发（不是只写在文档里）：
 * protocol 纯、shared 纯领域、server 禁 web/DOM/Math.random、engine/ai 禁 server/protocol/shared/node；
 * 同时 src/web 的旧本地 engine/ai import 在 phase45 仍合法（禁令留到 phase46）。
 */
const eslint = new ESLint({ cwd: process.cwd() });

async function ruleIds(file: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath: resolve(process.cwd(), file), warnIgnored: false });
  return (result?.messages ?? []).map((message) => message.ruleId ?? `fatal:${message.message}`);
}

describe('ESLint 模块方向边界（phase45 落地时点）', () => {
  it('protocol：禁任何跨层 import / node / DOM / timer / Math.random；自身 DTO import 合法', async () => {
    expect(await ruleIds('src/protocol/probe-bad.ts', "import { Room } from '../engine';\nexport const x = Room;\n")).toContain('no-restricted-imports');
    expect(await ruleIds('src/protocol/probe-bad.ts', "import { readFileSync } from 'node:fs';\nexport const x = readFileSync;\n")).toContain('no-restricted-imports');
    expect(await ruleIds('src/protocol/probe-bad.ts', "import { x } from '../shared/game-setup';\nexport const y = x;\n")).toContain('no-restricted-imports');
    expect(await ruleIds('src/protocol/probe-bad.ts', "import { z } from 'ws';\nexport const y = z;\n")).toContain('no-restricted-imports');
    expect(await ruleIds('src/protocol/probe-bad.ts', 'export const r = Math.random();\n')).toContain('no-restricted-syntax');
    expect(await ruleIds('src/protocol/probe-bad.ts', 'export const t = setTimeout(() => undefined, 1);\n')).toContain('no-restricted-globals');
    expect(await ruleIds('src/protocol/probe-bad.ts', 'export const p = process.pid;\n')).toContain('no-restricted-globals');
    expect(await ruleIds('src/protocol/probe-bad.ts', 'export const w = window.innerWidth;\n')).toContain('no-restricted-globals');
    expect(await ruleIds('src/protocol/probe-ok.ts', "import type { CardView } from './types';\nexport const x: CardView | null = null;\n")).toEqual([]);
  }, 30000);

  it('shared：禁 web/server/protocol/node/timer/crypto/Math.random；只读 engine 合法', async () => {
    expect(await ruleIds('src/shared/probe-bad.ts', "import { readFileSync } from 'node:fs';\nexport const x = readFileSync;\n")).toContain('no-restricted-imports');
    expect(await ruleIds('src/shared/probe-bad.ts', "import { x } from '../web/setup';\nexport const y = x;\n")).toContain('no-restricted-imports');
    expect(await ruleIds('src/shared/probe-bad.ts', "import { x } from '../server/main';\nexport const y = x;\n")).toContain('no-restricted-imports');
    expect(await ruleIds('src/shared/probe-bad.ts', "import { x } from '../protocol/guard';\nexport const y = x;\n")).toContain('no-restricted-imports');
    expect(await ruleIds('src/shared/probe-bad.ts', 'export const t = setTimeout(() => undefined, 1);\n')).toContain('no-restricted-globals');
    expect(await ruleIds('src/shared/probe-bad.ts', 'export const c = crypto.randomUUID();\n')).toContain('no-restricted-globals');
    expect(await ruleIds('src/shared/probe-bad.ts', 'export const r = Math.random();\n')).toContain('no-restricted-syntax');
    expect(await ruleIds('src/shared/probe-bad.ts', 'export const d = document.title;\n')).toContain('no-restricted-globals');
    expect(await ruleIds('src/shared/probe-ok.ts', "import { Color } from '../engine';\nexport const c = Color.Red;\n")).toEqual([]);
  }, 30000);

  it('server：禁 web、DOM globals、Math.random；Node/ws/engine/ai/protocol/shared 合法', async () => {
    expect(await ruleIds('src/server/probe-bad.ts', "import { x } from '../web/setup';\nexport const y = x;\n")).toContain('no-restricted-imports');
    expect(await ruleIds('src/server/probe-bad.ts', 'export const el = document.createElement("div");\n')).toContain('no-restricted-globals');
    expect(await ruleIds('src/server/probe-bad.ts', 'export const w = window.location;\n')).toContain('no-restricted-globals');
    expect(await ruleIds('src/server/probe-bad.ts', 'export const r = Math.random();\n')).toContain('no-restricted-syntax');
    const okCode = [
      "import { createServer } from 'node:http';",
      "import { randomBytes } from 'node:crypto';",
      "import { WebSocketServer } from 'ws';",
      "import { Room } from '../engine';",
      "import { AiAgent } from '../ai/ai-agent';",
      "import { parseClientMessage } from '../protocol';",
      "import { fallbackFor } from '../shared/timeout-policy';",
      'export const ok = [createServer, randomBytes, WebSocketServer, Room, AiAgent, parseClientMessage, fallbackFor];',
    ].join('\n');
    expect(await ruleIds('src/server/probe-ok.ts', okCode)).toEqual([]);
  }, 30000);

  it('engine/ai：新增禁 server/protocol/shared/node 内置；保留零 DOM / Math.random；旧 web 禁则仍在', async () => {
    for (const file of ['src/engine/probe-bad.ts', 'src/ai/probe-bad.ts']) {
      expect(await ruleIds(file, "import { x } from '../server/main';\nexport const y = x;\n"), file).toContain('no-restricted-imports');
      expect(await ruleIds(file, "import { x } from '../protocol/guard';\nexport const y = x;\n"), file).toContain('no-restricted-imports');
      expect(await ruleIds(file, "import { x } from '../shared/timeout-policy';\nexport const y = x;\n"), file).toContain('no-restricted-imports');
      expect(await ruleIds(file, "import { cwd } from 'node:process';\nexport const y = cwd;\n"), file).toContain('no-restricted-imports');
      expect(await ruleIds(file, "import { x } from '../web/setup';\nexport const y = x;\n"), file).toContain('no-restricted-imports');
      expect(await ruleIds(file, 'export const r = Math.random();\n'), file).toContain('no-restricted-syntax');
      expect(await ruleIds(file, 'export const w = document.title;\n'), file).toContain('no-restricted-globals');
    }
  }, 30000);

  it('phase45 的 src/web 仍允许旧本地 engine/ai 路径（未提前禁，不破坏旧 Web）', async () => {
    expect(await ruleIds('src/web/probe-ok.ts', "import { Room } from '../engine';\nimport { AiAgent } from '../ai/ai-agent';\nexport const x = [Room, AiAgent];\n")).toEqual([]);
    expect(await ruleIds('src/web/probe-ok.ts', "import { logEntries } from '../shared/log';\nexport const x = logEntries;\n")).toEqual([]);
  }, 30000);
});
