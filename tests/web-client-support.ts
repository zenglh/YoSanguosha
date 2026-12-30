import {
  parseClientMessage,
  parseServerMessage,
  type ClientMessage,
  type PromptBody,
  type PromptTimer,
  type ServerMessage,
} from '../src/protocol';
import { createClientState, reduceClient, type ClientState } from '../src/web/client/store';

/**
 * phase46 B 测试夹具：直接读 `protocol/fixtures/v2/*.json`，经真实 `parseServerMessage` /
 * `parseClientMessage` 守卫；只用副本调整 seq/少量字段以拼成连贯会话，不手写第二套宽松 DTO。
 */

/** 宽松可写 JSON 对象视图：仅测试里为拼会话/做变体修改副本用；发送前一律过真实 guard。 */
export interface F {
  [key: string]: unknown;
}

export function f(value: unknown): F {
  return value as F;
}

export function l(value: unknown): unknown[] {
  return value as unknown[];
}

const rawModules = import.meta.glob('../protocol/fixtures/v2/*.json', { eager: true }) as Record<string, unknown>;

function moduleValue(mod: unknown): unknown {
  if (typeof mod === 'object' && mod !== null && 'default' in (mod as Record<string, unknown>)) {
    return (mod as { default: unknown }).default;
  }
  return mod;
}

export function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function rawFixture(name: string): F {
  const base = name.endsWith('.json') ? name.slice(0, -'.json'.length) : name;
  const key = Object.keys(rawModules).find((each) => each.endsWith(`/${base}.json`) || each === `${base}.json`);
  if (key === undefined) throw new Error(`fixture not found: ${name}`);
  return cloneJson(moduleValue(rawModules[key])) as F;
}

export function fixtureNames(): string[] {
  return Object.keys(rawModules)
    .map((key) => key.replace(/^.*\//, '').slice(0, -'.json'.length))
    .sort();
}

export function parseServerFixture<T extends ServerMessage['t']>(name: string, expected?: T): Extract<ServerMessage, { t: T }> {
  const raw = rawFixture(name);
  const parsed = parseServerMessage(raw);
  if (!parsed.ok) throw new Error(`fixture ${name} rejected by parseServerMessage: ${parsed.code} ${parsed.message}`);
  if (expected !== undefined && parsed.value.t !== expected) {
    throw new Error(`fixture ${name} expected ${expected}, got ${parsed.value.t}`);
  }
  return parsed.value as Extract<ServerMessage, { t: T }>;
}

export function parseClientFixture(name: string): ClientMessage {
  const raw = rawFixture(name);
  const parsed = parseClientMessage(raw);
  if (!parsed.ok) throw new Error(`fixture ${name} rejected by parseClientMessage: ${parsed.code} ${parsed.message}`);
  return parsed.value;
}

export interface VariantResult<T> {
  readonly value: T;
  readonly raw: F;
}

/** 克隆真实 fixture 后按测试需要小改（如 seq/字段），仍过真实 guard；guard 拒绝即抛错。 */
export function parseServerVariant(name: string, mutate: (raw: F) => void): VariantResult<ServerMessage> {
  const raw = rawFixture(name);
  mutate(raw);
  const parsed = parseServerMessage(raw);
  if (!parsed.ok) throw new Error(`variant of ${name} rejected by parseServerMessage: ${parsed.code} ${parsed.message}`);
  return { value: parsed.value, raw };
}

export function parseClientVariant(name: string, mutate: (raw: F) => void): VariantResult<ClientMessage> {
  const raw = rawFixture(name);
  mutate(raw);
  const parsed = parseClientMessage(raw);
  if (!parsed.ok) throw new Error(`variant of ${name} rejected by parseClientMessage: ${parsed.code} ${parsed.message}`);
  return { value: parsed.value, raw };
}

export function deliver(state: ClientState, message: ServerMessage, epoch: number = state.connection.epoch): ClientState {
  return reduceClient(state, { type: 'server', epoch, message });
}

export function withSeq<T extends { seq: number }>(message: T, seq: number): T {
  return { ...message, seq };
}

/** started fixture 调整为 1v1、人类 0 号位、seed 42——视图模型测试统一基线 */
export function startedMessage(overrides?: (raw: F) => void): Extract<ServerMessage, { t: 'started' }> {
  const raw = rawFixture('started');
  raw.viewerSeat = 0;
  raw.setup = { mode: '1v1', timer: 30, seatCount: 2, seed: 42, explicitSeed: true };
  raw.players = [
    { seat: 0, name: '你', controller: 'human' },
    { seat: 1, name: '电脑1', controller: 'ai' },
  ];
  if (overrides) overrides(raw);
  const parsed = parseServerMessage(raw);
  if (!parsed.ok || parsed.value.t !== 'started') throw new Error('started variant rejected');
  return parsed.value;
}

/** 新连接 epoch1 + hello（lobby）；不发 start */
export function connectedState(): ClientState {
  let state = reduceClient(createClientState(), { type: 'local/newConnection', epoch: 1 });
  state = deliver(state, parseServerFixture('hello-server.json', 'hello'));
  return state;
}

/** 已开局（started seq1）但尚无事件：viewer 尚未知 */
export function stateAfterStarted(): ClientState {
  let state = connectedState();
  state = reduceClient(state, { type: 'local/startSent' });
  state = deliver(state, startedMessage());
  return state;
}

/** started seq1 + event.json (turn-started, viewer 你 caocao) seq2 → 有完整 ViewerState */
export function sessionWithViewer(variant?: (raw: F) => void): ClientState {
  let state = stateAfterStarted();
  const eventRaw = rawFixture('event');
  eventRaw.seq = 2;
  if (variant) variant(eventRaw);
  const parsed = parseServerMessage(eventRaw);
  if (!parsed.ok) throw new Error(`event variant rejected: ${parsed.code} ${parsed.message}`);
  state = deliver(state, parsed.value);
  return state;
}

/** 取 prompt fixture 的 ActivePrompt 结构（带副本，variant 可改 prompt 字段，仍过守卫） */
export function activePromptFrom(
  name: string,
  variant?: (prompt: F, raw: F) => void,
): { requestId: string; prompt: PromptBody; timer: PromptTimer } {
  const raw = rawFixture(name);
  if (variant) variant(f(raw.prompt), raw);
  const parsed = parseServerMessage(raw);
  if (!parsed.ok || parsed.value.t !== 'prompt') throw new Error(`prompt variant ${name} rejected: ${!parsed.ok ? parsed.message : ''}`);
  return { requestId: parsed.value.requestId, prompt: parsed.value.prompt, timer: parsed.value.timer };
}

/** sessionWithViewer + 第 3 帧 prompt（真实 fixture 副本，可 variant），并返回 store 状态 */
export function sessionWithPrompt(
  name: string,
  variant?: (prompt: F, raw: F) => void,
): { state: ClientState; active: { requestId: string; prompt: PromptBody; timer: PromptTimer } } {
  let state = sessionWithViewer();
  const raw = rawFixture(name);
  raw.seq = 3;
  if (variant) variant(f(raw.prompt), raw);
  const parsed = parseServerMessage(raw);
  if (!parsed.ok || parsed.value.t !== 'prompt') throw new Error(`prompt ${name} variant rejected`);
  state = deliver(state, parsed.value);
  return { state, active: { requestId: parsed.value.requestId, prompt: parsed.value.prompt, timer: parsed.value.timer } };
}

/** 用 raw 事件 fixture 深拷贝构造合法事件帧并过 guard */
export function eventMessage(
  name: string,
  mutate: (event: F, raw: F) => void,
  seq?: number,
): Extract<ServerMessage, { t: 'event' }> {
  const raw = rawFixture(name);
  if (seq !== undefined) raw.seq = seq;
  mutate(f(raw.event), raw);
  const parsed = parseServerMessage(raw);
  if (!parsed.ok || parsed.value.t !== 'event') {
    throw new Error(`event variant ${name} rejected: ${!parsed.ok ? `${parsed.code} ${parsed.message}` : ''}`);
  }
  return parsed.value;
}

export function viewerStateFromEventFixture(name = 'event'): F {
  return f(rawFixture(name).event).state as F;
}
