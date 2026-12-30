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

  it('phase46 src/web 纯远程：禁 engine/ai/server/node 内置/ws/非白名单 shared；允许 protocol 类型、shared/names 纯标签、data JSON 与浏览器 DOM（transport/ui/app）', async () => {
    for (const bad of [
      "import { Room } from '../engine';\nexport const x = Room;\n",
      "import { AiAgent } from '../ai/ai-agent';\nexport const x = AiAgent;\n",
      "import { x } from '../server/main';\nexport const y = x;\n",
      "import { readFileSync } from 'node:fs';\nexport const x = readFileSync;\n",
      "import { readFileSync } from 'fs';\nexport const x = readFileSync;\n",
      "import { WebSocketServer } from 'ws';\nexport const x = WebSocketServer;\n",
      "import { logEntries } from '../shared/log';\nexport const x = logEntries;\n",
      "import { fallbackFor } from '../shared/timeout-policy';\nexport const x = fallbackFor;\n",
      "import { successorSeed } from '../shared/game-setup';\nexport const x = successorSeed;\n",
      "import { describeJudge } from '../shared/judge';\nexport const x = describeJudge;\n",
    ]) {
      expect(await ruleIds('src/web/ui/probe-bad.ts', bad), bad).toContain('no-restricted-imports');
    }
    expect(await ruleIds('src/web/ui/probe-ok.ts', "import type { CardView } from '../protocol';\nimport { cardLabel } from '../shared/names';\nimport generals from '../data/generals.json';\nexport const x: CardView | null = null; export const y = [cardLabel('slash'), generals.length, document.title];\n")).toEqual([]);
    expect(await ruleIds('src/web/transport/probe-bad.ts', "import { Room } from '../engine';\nexport const x = Room;\n")).toContain('no-restricted-imports');
    expect(await ruleIds('src/web/app-bad.ts', "import { x } from '../shared/game-setup';\nexport const y = x;\n")).toContain('no-restricted-imports');
    expect(await ruleIds('src/web/ui/probe-ok.ts', "export const x = [fetch, WebSocket, window, performance, setInterval, setTimeout, localStorage];\n")).toEqual([]);
  }, 30000);

  it('phase46 src/web/client/** 纯层：禁 DOM/window/document/网络/timer/storage/crypto/performance/Math.random 与 transport/ui/app 反向依赖；允许 protocol/shared names/静态 JSON', async () => {
    const banned = [
      ['window.innerWidth', 'no-restricted-globals'],
      ['document.title', 'no-restricted-globals'],
      ['navigator.userAgent', 'no-restricted-globals'],
      ['fetch("/x")', 'no-restricted-globals'],
      ['new WebSocket("ws://x")', 'no-restricted-globals'],
      ['localStorage.getItem("a")', 'no-restricted-globals'],
      ['sessionStorage.getItem("a")', 'no-restricted-globals'],
      ['performance.now()', 'no-restricted-globals'],
      ['setTimeout(() => undefined, 1)', 'no-restricted-globals'],
      ['setInterval(() => undefined, 1)', 'no-restricted-globals'],
      ['crypto.randomUUID()', 'no-restricted-globals'],
      ['globalThis.x = 1', 'no-restricted-globals'],
      ['Math.random()', 'no-restricted-syntax'],
    ] as const;
    for (const [expr, rule] of banned) {
      expect(await ruleIds('src/web/client/probe-bad.ts', `export const x = ${expr};\n`), expr).toContain(rule);
    }
    for (const bad of [
      "import { x } from '../transport/ws';\nexport const y = x;\n",
      "import { x } from '../ui/table';\nexport const y = x;\n",
      "import { x } from '../app';\nexport const y = x;\n",
      "import { Room } from '../../engine';\nexport const x = Room;\n",
      "import { readFileSync } from 'node:fs';\nexport const x = readFileSync;\n",
      "import { logEntries } from '../../shared/log';\nexport const x = logEntries;\n",
      "import { WebSocketServer } from 'ws';\nexport const x = WebSocketServer;\n",
    ]) {
      expect(await ruleIds('src/web/client/probe-bad.ts', bad), bad).toContain('no-restricted-imports');
    }
    expect(await ruleIds('src/web/client/probe-ok.ts', "import type { CardView } from '../../protocol';\nimport { cardLabel } from '../../shared/names';\nimport generals from '../../data/generals.json';\nexport const x: CardView | null = null; export const y = [cardLabel('slash'), generals.length, new URLSearchParams('a=1').get('a')];\n")).toEqual([]);
  }, 30000);
});
