import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseClientMessage, parseServerMessage } from '../../src/protocol';
import type { ClientMessage, ErrorCode, ServerMessage } from '../../src/protocol';
import { PROMPT_KINDS, PROTOCOL_VERSION, STATE_CHANGE_MOTIONS } from '../../src/protocol';

const FIXTURE_DIR = resolve(process.cwd(), 'protocol', 'fixtures', 'v3');
const load = (name: string): unknown => JSON.parse(readFileSync(resolve(FIXTURE_DIR, name), 'utf8'));

const VALID_CLIENT = [
  'hello.json', 'start.json', 'start-debug.json', 'ack.json', 'cancel.json', 'queryTargets.json',
  'restart.json', 'leave.json', 'resume.json',
  'answer-pass.json', 'answer-skill.json', 'answer-use.json', 'answer-card.json', 'answer-cards.json',
  'answer-choice.json', 'answer-seat.json', 'answer-seats.json', 'answer-invoke.json',
  'answer-hidden-hand.json', 'answer-guanxing.json',
] as const;

const VALID_SERVER = [
  'hello-server.json', 'identity.json', 'started.json', 'event.json', 'event-state-changed.json', 'log.json',
  'promptClosed.json', 'targets.json', 'error.json', 'bye.json', 'gameOver.json',
  ...PROMPT_KINDS.map((kind) => `prompt-${kind}.json`),
  // v2 追加样例：判定 verdict、虚拟牌 subcardViews、多 motion、未知技能通用 banner、单牌即选
  'event-judge-finished.json', 'event-card-used-virtual.json',
  'event-state-grace-distribution.json', 'event-state-cards-obtained.json', 'event-state-cards-discarded.json',
  'event-state-equip-changed.json', 'event-state-delayed-trick-placed.json', 'event-state-nullified.json',
  'event-state-choice-made.json', 'event-state-skill-declined.json',
  'prompt-invoke-unknown.json', 'prompt-select-cards-single.json',
] as const;

interface PromptFrame {
  readonly v: number;
  readonly t: 'prompt';
  readonly prompt: {
    readonly kind: string;
    readonly view?: { readonly banner?: { readonly text?: string; readonly tone?: string }; readonly choiceLabels?: readonly { value: string; label: string }[]; readonly cancelAllowed?: boolean; readonly singleClick?: boolean; readonly panelTitle?: string };
    readonly candidates?: readonly { readonly viewAs?: { readonly skill: string; readonly intent: string; readonly sourceCardIds: readonly number[] } }[];
  };
}

const promptFrames = (): PromptFrame[] =>
  VALID_SERVER.filter((name) => name.startsWith('prompt-')).map((name) => load(name) as PromptFrame);

describe('protocol v3 fixtures', () => {
  it('目录里的每个 JSON 文件都能被 JSON.parse（语言无关、无 TS/engine 引用）', () => {
    const files = readdirSync(FIXTURE_DIR).filter((name) => name.endsWith('.json'));
    expect(files.length).toBe(VALID_CLIENT.length + VALID_SERVER.length + 2);
    for (const name of files) expect(() => load(name), name).not.toThrow();
  });

  it('全部合法客户端 fixture（v3）通过 parseClientMessage 并 JSON 往返无损', () => {
    for (const name of VALID_CLIENT) {
      const raw = load(name);
      expect((raw as { v: number }).v).toBe(3);
      const result = parseClientMessage(raw);
      expect(result.ok, `${name}: ${result.ok ? '' : result.message}`).toBe(true);
      if (!result.ok) continue;
      const roundtrip = parseClientMessage(JSON.parse(JSON.stringify(result.value)));
      expect(roundtrip.ok).toBe(true);
      if (roundtrip.ok) expect(roundtrip.value).toEqual(raw);
    }
  });

  it('全部合法服务端 fixture（v3）通过 parseServerMessage 并 JSON 往返无损', () => {
    for (const name of VALID_SERVER) {
      const raw = load(name);
      expect((raw as { v: number }).v, name).toBe(3);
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

  it('v2/v3 展示字段样例覆盖：每类 prompt 带非空中文 view、至少 5 种 motion、verdict、ViewAs 两意图/Spear/多源、subcardViews、距离/范围', () => {
    for (const frame of promptFrames()) {
      const view = frame.prompt.view;
      expect(view, frame.prompt.kind).toBeDefined();
      expect(view!.banner?.text?.length ?? 0, frame.prompt.kind).toBeGreaterThan(0);
      expect(['act', 'danger']).toContain(view!.banner?.tone);
      expect(typeof view!.cancelAllowed).toBe('boolean');
      expect(typeof view!.singleClick).toBe('boolean');
      if (frame.prompt.kind === 'choice') {
        expect(view!.panelTitle).toBeTruthy();
        expect(view!.choiceLabels?.length).toBeGreaterThan(0);
      }
    }
    const motions = new Set<string>();
    let verdicts = 0;
    let virtualSubcards = 0;
    for (const name of VALID_SERVER) {
      const raw = load(name) as { t: string; event?: { kind: string; motion?: string; verdict?: string; card?: { subcardViews?: unknown[] }; state?: { viewerAttackRange?: number; players?: { distanceFromViewer?: number }[] } } };
      if (raw.t !== 'event' || !raw.event) continue;
      if (raw.event.kind === 'state-changed') motions.add(String(raw.event.motion));
      if (raw.event.kind === 'judge-finished') {
        expect(raw.event.verdict).toBe('判定牌 【闪】♥2 → 红色，八卦阵判定成功，视为打出了【闪】');
        verdicts += 1;
      }
      if (raw.event.card?.subcardViews) virtualSubcards += 1;
      expect(raw.event.state?.viewerAttackRange).toBe(1);
      expect(raw.event.state?.players?.[1]?.distanceFromViewer).toBe(1);
      expect('distanceFromViewer' in (raw.event.state?.players?.[0] ?? {})).toBe(false);
    }
    expect(verdicts).toBeGreaterThanOrEqual(1);
    expect(virtualSubcards).toBeGreaterThanOrEqual(1);
    expect(motions.size).toBeGreaterThanOrEqual(5);
    const withView = load('prompt-play.json') as PromptFrame;
    const plans = (withView.prompt.candidates ?? []).flatMap((c) => (c.viewAs ? [c.viewAs] : []));
    expect(plans.map((p) => p.skill)).toEqual(expect.arrayContaining(['wusheng', 'Spear']));
    expect(plans.every((p) => p.intent === 'use' && p.sourceCardIds.length >= 1)).toBe(true);
    expect(plans.some((p) => p.sourceCardIds.length >= 2)).toBe(true);
    const recast = load('prompt-use-card.json') as PromptFrame;
    const recastPlans = (recast.prompt.candidates ?? []).flatMap((c) => (c.viewAs ? [c.viewAs] : []));
    expect(new Set(recastPlans.map((p) => p.intent))).toEqual(new Set(['use', 'recast']));
    const unknown = load('prompt-invoke-unknown.json') as PromptFrame;
    expect(unknown.prompt.view?.banner?.text).toBe('是否发动技能：【mystery_skill】？');
    const single = load('prompt-select-cards-single.json') as PromptFrame;
    expect(single.prompt.view?.singleClick).toBe(true);
  });

  it('非法 fixture 清单逐项按稳定错误码拒绝（客户端帧）', () => {
    const list = load('invalid-client.json') as { name: string; expected: ErrorCode; frame: unknown }[];
    expect(list.length).toBe(36);
    expect(new Set(list.map((entry) => entry.name)).size).toBe(list.length);
    for (const entry of list) {
      const result = parseClientMessage(entry.frame);
      expect(result.ok, entry.name).toBe(false);
      if (!result.ok) expect(result.code, entry.name).toBe(entry.expected);
    }
  });

  it('非法 fixture 清单逐项按稳定错误码拒绝（服务端帧）', () => {
    const list = load('invalid-server.json') as { name: string; expected: ErrorCode; frame: unknown }[];
    expect(list.length).toBe(102);
    expect(new Set(list.map((entry) => entry.name)).size).toBe(list.length);
    for (const entry of list) {
      const result = parseServerMessage(entry.frame);
      expect(result.ok, entry.name).toBe(false);
      if (!result.ok) expect(result.code, entry.name).toBe(entry.expected);
    }
  });

  it('守卫自身对超限数组/超长字符串/非有限数/深层 hint 拒绝（v3 帧形状）', () => {
    const view = { banner: { text: '请操作', tone: 'act' }, cancelAllowed: true, singleClick: false };
    const manyIds = Array.from({ length: 257 }, (_, index) => `c${index}`);
    const manyCards = parseClientMessage({ v: 3, t: 'answer', requestId: 'p1', answer: { kind: 'cards', optionIds: manyIds } });
    expect(manyCards.ok).toBe(false);
    if (!manyCards.ok) expect(manyCards.code).toBe('INVALID_ANSWER');

    const longChoice = parseClientMessage({ v: 3, t: 'answer', requestId: 'p1', answer: { kind: 'choice', value: 'x'.repeat(1025) } });
    expect(longChoice.ok).toBe(false);
    if (!longChoice.ok) expect(longChoice.code).toBe('INVALID_ANSWER');

    const nanAck = parseClientMessage({ v: 3, t: 'ack', seq: Number.NaN });
    expect(nanAck.ok).toBe(false);
    const infAck = parseClientMessage({ v: 3, t: 'ack', seq: Number.POSITIVE_INFINITY });
    expect(infAck.ok).toBe(false);

    let deep: unknown = 'leaf';
    for (let i = 0; i < 12; i += 1) deep = [deep];
    const tooDeep = parseServerMessage({
      v: 3, t: 'prompt', seq: 1, requestId: 'p1',
      prompt: { kind: 'invoke-skill', seat: 0, skill: 'x', hint: { nested: deep }, view },
      timer: { mode: 'unlimited' },
    });
    expect(tooDeep.ok).toBe(false);

    // 合法 hint 嵌套（<=8 层）与合法 view 通过
    const okHint = parseServerMessage({
      v: 3, t: 'prompt', seq: 1, requestId: 'p1',
      prompt: { kind: 'invoke-skill', seat: 0, skill: 'x', hint: { a: [{ kind: 'seat', seat: 1 }, 's', 1, true, null], nested: { b: 2 } }, view },
      timer: { mode: 'unlimited' },
    });
    expect(okHint.ok).toBe(true);
  });

  it('非法版本不进入业务：v1/v2 帧（含 hello）→ UNSUPPORTED_VERSION；缺/未知 t 或非整数 v → INVALID_MESSAGE；PROTOCOL_VERSION=3', () => {
    expect(PROTOCOL_VERSION).toBe(3);
    for (const version of [1, 2]) {
      const clientFrame = parseClientMessage({ v: version, t: 'start', setup: { mode: '1v1', timer: 30 } });
      expect(clientFrame.ok).toBe(false);
      if (!clientFrame.ok) expect(clientFrame.code).toBe('UNSUPPORTED_VERSION');
      const hello = parseClientMessage({ v: version, t: 'hello', client: { kind: 'web', version: '0.1.0' }, token: 'abc' });
      expect(hello.ok).toBe(false);
      if (!hello.ok) expect(hello.code).toBe('UNSUPPORTED_VERSION');
      const server = parseServerMessage({ v: version, t: 'bye', reason: 'left' });
      expect(server.ok).toBe(false);
      if (!server.ok) expect(server.code).toBe('UNSUPPORTED_VERSION');
      const serverHello = parseServerMessage({ v: version, t: 'hello', protocol: version, serverVersion: 'x', connectionId: 'c1', resumable: false });
      expect(serverHello.ok).toBe(false);
      if (!serverHello.ok) expect(serverHello.code).toBe('UNSUPPORTED_VERSION');
    }
    for (const bad of [{ v: 3 }, { v: 3, t: 3 }, { v: '3', t: 'leave' }, { v: 0, t: 'leave' }, null, 'x', []]) {
      const result = parseClientMessage(bad);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.code, JSON.stringify(bad)).toBe(bad && typeof bad === 'object' && 'v' in bad && bad.v === 0 ? 'UNSUPPORTED_VERSION' : 'INVALID_MESSAGE');
    }
    // hello.protocol 必须为 3：v3 帧里写 protocol 2 是 INVALID_MESSAGE（非版本切换）
    const staleHello = parseServerMessage({ v: 3, t: 'hello', protocol: 2, serverVersion: 'x', connectionId: 'c1', resumable: false });
    expect(staleHello.ok).toBe(false);
    if (!staleHello.ok) {
      expect(staleHello.code).toBe('INVALID_MESSAGE');
      expect(staleHello.message).toContain('hello.protocol must be 3');
    }
  });

  it('v3 identity 帧：仅接受封闭 {v,t,seq,state}，state 走 ViewerState 同一守卫（未知键/缺 state/缺 hand/坏 role/seq 0 拒绝）', () => {
    const fixture = load('identity.json') as { v: number; t: string; seq: number; state: { players: { seat: number; role: string | null; isLord: boolean }[] } };
    expect(fixture).toMatchObject({ v: 3, t: 'identity', seq: 2 });
    const ok = parseServerMessage(fixture);
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.value).toEqual(fixture);
    expect(fixture.state.players.map((p) => [p.seat, p.role, p.isLord])).toEqual([[0, 'lord', true], [1, 'rebel', false]]);
    const base = { v: 3, t: 'identity', seq: 2, state: fixture.state };
    const cases: readonly [string, Record<string, unknown>][] = [
      ['missing-state', { v: 3, t: 'identity', seq: 2 }],
      ['extra-key', { ...base, roles: [] }],
      ['bad-seq', { ...base, seq: 0 }],
      ['state-extra-key', { ...base, state: { ...fixture.state, extra: true } }],
      ['state-bad-role', { ...base, state: { ...fixture.state, players: [{ ...fixture.state.players[0], role: 'spy' }] } }],
    ];
    for (const [label, frame] of cases) {
      const result = parseServerMessage(frame);
      expect(result.ok, label).toBe(false);
      if (!result.ok) expect(result.code, label).toBe('INVALID_MESSAGE');
    }
  });

  it('v2/v3 新约束直接断言：缺 view、错 tone、motion 枚举、verdict 必填、viewAs 约束、subcardViews 不递归', () => {
    const view = { banner: { text: '请操作', tone: 'act' }, cancelAllowed: true, singleClick: false };
    const promptFrame = (extra: Record<string, unknown>): unknown => ({
      v: 3, t: 'prompt', seq: 1, requestId: 'p1',
      prompt: { kind: 'invoke-skill', seat: 0, skill: 'x', hint: {}, ...extra },
      timer: { mode: 'unlimited' },
    });
    expect(parseServerMessage(promptFrame({})).ok).toBe(false);
    const badTone = parseServerMessage(promptFrame({ view: { ...view, banner: { text: '请操作', tone: 'wait' } } }));
    expect(badTone.ok).toBe(false);
    const ok = parseServerMessage(promptFrame({ view }));
    expect(ok.ok).toBe(true);
    expect(STATE_CHANGE_MOTIONS).toHaveLength(13);
    expect(new Set(STATE_CHANGE_MOTIONS).size).toBe(13);
    for (const motion of STATE_CHANGE_MOTIONS) {
      const event = { v: 3, t: 'event', seq: 1, event: { kind: 'state-changed', motion, state: { turnSeat: null, players: [], hand: [] } } };
      expect(parseServerMessage(event).ok, motion).toBe(true);
    }
    const noMotion = parseServerMessage({ v: 3, t: 'event', seq: 1, event: { kind: 'state-changed', state: { turnSeat: null, players: [], hand: [] } } });
    expect(noMotion.ok).toBe(false);
    const noVerdict = parseServerMessage({
      v: 3, t: 'event', seq: 1,
      event: { kind: 'judge-finished', seat: 0, card: { id: 1, objectName: 'slash', suit: 'spade', number: 7, type: 'basic' }, good: true, state: { turnSeat: null, players: [], hand: [] } },
    });
    expect(noVerdict.ok).toBe(false);
  });
});
