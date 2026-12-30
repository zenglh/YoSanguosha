import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseClientMessage, parseServerMessage } from '../../src/protocol';
import type { ClientMessage, ErrorCode, ServerMessage } from '../../src/protocol';
import { PROMPT_KINDS } from '../../src/protocol';

const FIXTURE_DIR = resolve(process.cwd(), 'protocol', 'fixtures', 'v1');
const load = (name: string): unknown => JSON.parse(readFileSync(resolve(FIXTURE_DIR, name), 'utf8'));

const VALID_CLIENT = [
  'hello.json', 'start.json', 'start-debug.json', 'ack.json', 'cancel.json', 'queryTargets.json',
  'restart.json', 'leave.json', 'resume.json',
  'answer-pass.json', 'answer-skill.json', 'answer-use.json', 'answer-card.json', 'answer-cards.json',
  'answer-choice.json', 'answer-seat.json', 'answer-seats.json', 'answer-invoke.json',
  'answer-hidden-hand.json', 'answer-guanxing.json',
] as const;

const VALID_SERVER = [
  'hello-server.json', 'started.json', 'event.json', 'event-state-changed.json', 'log.json',
  'promptClosed.json', 'targets.json', 'error.json', 'bye.json', 'gameOver.json',
  ...PROMPT_KINDS.map((kind) => `prompt-${kind}.json`),
] as const;

describe('protocol v1 fixtures', () => {
  it('目录里的每个 JSON 文件都能被 JSON.parse（语言无关、无 TS/engine 引用）', () => {
    const files = readdirSync(FIXTURE_DIR).filter((name) => name.endsWith('.json'));
    expect(files.length).toBeGreaterThanOrEqual(VALID_CLIENT.length + VALID_SERVER.length + 2);
    for (const name of files) expect(() => load(name), name).not.toThrow();
  });

  it('全部合法客户端 fixture 通过 parseClientMessage 并 JSON 往返无损', () => {
    for (const name of VALID_CLIENT) {
      const raw = load(name);
      const result = parseClientMessage(raw);
      expect(result.ok, `${name}: ${result.ok ? '' : result.message}`).toBe(true);
      if (!result.ok) continue;
      const roundtrip = parseClientMessage(JSON.parse(JSON.stringify(result.value)));
      expect(roundtrip.ok).toBe(true);
      if (roundtrip.ok) expect(roundtrip.value).toEqual(raw);
    }
  });

  it('全部合法服务端 fixture 通过 parseServerMessage 并 JSON 往返无损', () => {
    for (const name of VALID_SERVER) {
      const raw = load(name);
      const result = parseServerMessage(raw);
      expect(result.ok, `${name}: ${result.ok ? '' : result.message}`).toBe(true);
      if (!result.ok) continue;
      const roundtrip = parseServerMessage(JSON.parse(JSON.stringify(result.value)));
      expect(roundtrip.ok).toBe(true);
      if (roundtrip.ok) expect(roundtrip.value).toEqual(raw);
    }
  });

  it('客户端命令 union 穷举（编译期 + 运行时）', () => {
    const expected: readonly ClientMessage['t'][] = ['hello', 'start', 'answer', 'cancel', 'ack', 'queryTargets', 'restart', 'leave', 'resume'];
    const seen = new Set<string>();
    for (const name of VALID_CLIENT) seen.add((load(name) as { t: string }).t);
    for (const t of expected) expect(seen.has(t), t).toBe(true);
    const answerKinds = new Set(VALID_CLIENT.filter((name) => name.startsWith('answer-')).map((name) => ((load(name) as { answer: { kind: string } }).answer).kind));
    const expectedAnswers: readonly string[] = ['pass', 'skill', 'use', 'card', 'cards', 'choice', 'seat', 'seats', 'invoke', 'hidden-hand', 'guanxing'];
    for (const kind of expectedAnswers) expect(answerKinds.has(kind), kind).toBe(true);
  });

  it('服务端帧、11 类 prompt 与事件样例穷举', () => {
    const serverTypes: readonly ServerMessage['t'][] = ['hello', 'started', 'event', 'log', 'prompt', 'promptClosed', 'targets', 'gameOver', 'error', 'bye'];
    const seenTypes = new Set<string>();
    const seenPrompts = new Set<string>();
    for (const name of VALID_SERVER) {
      const raw = load(name) as { t: string; prompt?: { kind: string } };
      seenTypes.add(raw.t);
      if (raw.prompt) seenPrompts.add(raw.prompt.kind);
    }
    for (const t of serverTypes) expect(seenTypes.has(t), t).toBe(true);
    for (const kind of PROMPT_KINDS) expect(seenPrompts.has(kind), kind).toBe(true);
    expect(seenPrompts.size).toBe(11);
  });

  it('非法 fixture 清单逐项按稳定错误码拒绝（客户端帧）', () => {
    const list = load('invalid-client.json') as { name: string; expected: ErrorCode; frame: unknown }[];
    expect(list.length).toBeGreaterThanOrEqual(30);
    for (const entry of list) {
      const result = parseClientMessage(entry.frame);
      expect(result.ok, entry.name).toBe(false);
      if (!result.ok) expect(result.code, entry.name).toBe(entry.expected);
    }
  });

  it('非法 fixture 清单逐项按稳定错误码拒绝（服务端帧）', () => {
    const list = load('invalid-server.json') as { name: string; expected: ErrorCode; frame: unknown }[];
    expect(list.length).toBeGreaterThanOrEqual(30);
    for (const entry of list) {
      const result = parseServerMessage(entry.frame);
      expect(result.ok, entry.name).toBe(false);
      if (!result.ok) expect(result.code, entry.name).toBe(entry.expected);
    }
  });

  it('守卫自身对超限数组/超长字符串/非有限数/深层 hint 拒绝', () => {
    const manyIds = Array.from({ length: 257 }, (_, index) => `c${index}`);
    const manyCards = parseClientMessage({ v: 1, t: 'answer', requestId: 'p1', answer: { kind: 'cards', optionIds: manyIds } });
    expect(manyCards.ok).toBe(false);
    if (!manyCards.ok) expect(manyCards.code).toBe('INVALID_ANSWER');

    const longChoice = parseClientMessage({ v: 1, t: 'answer', requestId: 'p1', answer: { kind: 'choice', value: 'x'.repeat(1025) } });
    expect(longChoice.ok).toBe(false);
    if (!longChoice.ok) expect(longChoice.code).toBe('INVALID_ANSWER');

    const nanAck = parseClientMessage({ v: 1, t: 'ack', seq: Number.NaN });
    expect(nanAck.ok).toBe(false);
    const infAck = parseClientMessage({ v: 1, t: 'ack', seq: Number.POSITIVE_INFINITY });
    expect(infAck.ok).toBe(false);

    let deep: unknown = 'leaf';
    for (let i = 0; i < 12; i += 1) deep = [deep];
    const tooDeep = parseServerMessage({
      v: 1, t: 'prompt', seq: 1, requestId: 'p1',
      prompt: { kind: 'invoke-skill', seat: 0, skill: 'x', hint: { nested: deep } },
      timer: { mode: 'unlimited' },
    });
    expect(tooDeep.ok).toBe(false);

    // 合法 hint 嵌套（<=8 层）通过
    const okHint = parseServerMessage({
      v: 1, t: 'prompt', seq: 1, requestId: 'p1',
      prompt: { kind: 'invoke-skill', seat: 0, skill: 'x', hint: { a: [{ kind: 'seat', seat: 1 }, 's', 1, true, null], nested: { b: 2 } } },
      timer: { mode: 'unlimited' },
    });
    expect(okHint.ok).toBe(true);
  });

  it('非法版本不进入业务（v:2 → UNSUPPORTED_VERSION；缺/未知 t → 拒绝）', () => {
    const v2 = parseClientMessage({ v: 2, t: 'start', setup: { mode: '1v1', timer: 30 } });
    expect(v2.ok).toBe(false);
    if (!v2.ok) expect(v2.code).toBe('UNSUPPORTED_VERSION');
    const v2s = parseServerMessage({ v: 2, t: 'bye', reason: 'left' });
    expect(v2s.ok).toBe(false);
    if (!v2s.ok) expect(v2s.code).toBe('UNSUPPORTED_VERSION');
    for (const bad of [{ v: 1 }, { v: 1, t: 3 }, { v: '1', t: 'leave' }, null, 'x', []]) {
      const result = parseClientMessage(bad);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.code).toBe('INVALID_MESSAGE');
    }
  });
});
