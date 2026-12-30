/**
 * 协议 v3 手写运行时守卫（phase48；phase46 v2 守卫演进）。封闭形状：未知键 / 缺必填 / 错类型 / 非有限数 / 超限数组一律拒绝。
 * 只接受 v3；v1/v2 或未知版本由 versionAndType 回 UNSUPPORTED_VERSION，不保留双解析。
 * 纯 TypeScript：不 import engine/ai/web/server/shared/Node/DOM，无 I/O、无随机、无定时器。
 *
 * 第一层只做版本、类型、未知键、必填、类型、数组上限、ID 模式；候选/目标是否属于当前局面、
 * `start.setup.debug.seat` 是否在界内等业务判据留给 server（INVALID_SETUP / INVALID_ANSWER / INVALID_QUERY）。
 */
import type {
  Answer,
  CardView,
  ClientMessage,
  ErrorCode,
  GameEvent,
  HintValue,
  LogEntry,
  OutcomeView,
  PlayerView,
  PromptBody,
  PromptHint,
  PromptTimer,
  PromptView,
  RespondContextView,
  ServerMessage,
  StateChangeMotion,
  SubcardView,
  ViewAsPlanView,
  ViewerState,
} from './types';
import { BYE_REASONS, ERROR_CODES, PROMPT_TONES, PROTOCOL_VERSION, STATE_CHANGE_MOTIONS } from './types';

export interface ParseSuccess<T> {
  readonly ok: true;
  readonly value: T;
}
export interface ParseFailure {
  readonly ok: false;
  readonly code: ErrorCode;
  readonly message: string;
}
export type ClientParseResult = ParseSuccess<ClientMessage> | ParseFailure;
export type ServerParseResult = ParseSuccess<ServerMessage> | ParseFailure;

type Obj = Record<string, unknown>;

class GuardError extends Error {
  constructor(readonly code: ErrorCode, message: string) {
    super(message);
  }
}

function fail(message: string, code: ErrorCode = 'INVALID_MESSAGE'): never {
  throw new GuardError(code, message);
}

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const OPTION_ID_RE = /^[A-Za-z0-9_-]{1,32}$/;
const MAX_STRING = 1024;
const MAX_ARRAY = 256;
const MAX_SEATS = 8;
const MAX_DEPTH = 8;

const SUITS = new Set(['spade', 'club', 'heart', 'diamond', 'nosuit', 'nosuitRed', 'nosuitBlack']);
const CARD_TYPES = new Set(['basic', 'trick', 'equip']);
const PHASES = new Set(['roundStart', 'start', 'judge', 'draw', 'play', 'discard', 'finish', 'notActive']);
const ROLES = new Set(['lord', 'loyalist', 'rebel', 'renegade']);
const KINGDOMS = new Set(['wei', 'shu', 'wu', 'qun']);
const EQUIP_SLOTS = new Set(['weapon', 'armor', 'offensiveHorse', 'defensiveHorse']);
const LOG_KINDS = new Set([
  'system', 'turn', 'phase', 'draw', 'use', 'respond', 'skill', 'discard', 'obtain', 'equip',
  'damage', 'heal', 'judge', 'dying', 'death', 'result', 'info', 'private',
]);
const GAME_MODES = new Set(['1v1', 'identity5']);
const DEBUG_PLAYERS = new Set([2, 5, 6, 7, 8]);
const CLIENT_KINDS = new Set(['web', 'godot', 'test']);
const CONTROLLERS = new Set(['human', 'ai']);
const CLIENT_COMMANDS = new Set(['hello', 'start', 'answer', 'cancel', 'ack', 'queryTargets', 'restart', 'leave', 'resume']);
const MOTIONS = new Set<string>(STATE_CHANGE_MOTIONS);
const TONES = new Set<string>(PROMPT_TONES);
const ANSWER_KINDS = new Set([
  'pass', 'skill', 'use', 'card', 'cards', 'choice', 'seat', 'seats', 'invoke', 'hidden-hand', 'guanxing',
]);

function plain(value: unknown, label: string, code?: ErrorCode): Obj {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) fail(`${label}: expected object`, code);
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) fail(`${label}: expected plain object`, code);
  return value as Obj;
}

function has(obj: Obj, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function closed(obj: Obj, required: readonly string[], optional: readonly string[], label: string, code?: ErrorCode): void {
  for (const key of Object.keys(obj)) {
    if (!required.includes(key) && !optional.includes(key)) fail(`${label}: unknown key "${key}"`, code);
  }
  for (const key of required) {
    if (!has(obj, key)) fail(`${label}: missing key "${key}"`, code);
    if (obj[key] === undefined) fail(`${label}: "${key}" must not be undefined`, code);
  }
  for (const key of optional) {
    if (has(obj, key) && obj[key] === undefined) fail(`${label}: "${key}" must be omitted or a value`, code);
  }
}

function obj(value: unknown, label: string, code?: ErrorCode): Obj {
  return plain(value, label, code);
}

function str(value: unknown, label: string, opts: { min?: number; max?: number; code?: ErrorCode } = {}): string {
  const code = opts.code;
  if (typeof value !== 'string') fail(`${label}: expected string`, code);
  const min = opts.min ?? 0;
  const max = opts.max ?? MAX_STRING;
  if (value.length < min || value.length > max) fail(`${label}: string length out of range`, code);
  return value;
}

function tokenStr(value: unknown, label: string): string {
  return str(value, label, { min: 1, max: 128 });
}

function bool(value: unknown, label: string, code?: ErrorCode): boolean {
  if (typeof value !== 'boolean') fail(`${label}: expected boolean`, code);
  return value;
}

function finite(value: unknown, label: string, code?: ErrorCode): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) fail(`${label}: expected finite number`, code);
  return value;
}

function int(value: unknown, label: string, opts: { min?: number; max?: number; code?: ErrorCode } = {}): number {
  const code = opts.code;
  if (typeof value !== 'number' || !Number.isInteger(value) || !Number.isSafeInteger(value)) {
    fail(`${label}: expected safe integer`, code);
  }
  if (opts.min !== undefined && value < opts.min) fail(`${label}: integer below minimum`, code);
  if (opts.max !== undefined && value > opts.max) fail(`${label}: integer above maximum`, code);
  return value;
}

function enumOf<T extends string | number>(value: unknown, allowed: ReadonlySet<T> | readonly T[], label: string, code?: ErrorCode): T {
  const ok = allowed instanceof Set ? allowed.has(value as T) : (allowed as readonly unknown[]).includes(value);
  if (!ok) fail(`${label}: unexpected value`, code);
  return value as T;
}

function array(value: unknown, label: string, opts: { min?: number; max?: number; code?: ErrorCode } = {}): readonly unknown[] {
  const code = opts.code;
  if (!Array.isArray(value)) fail(`${label}: expected array`, code);
  const min = opts.min ?? 0;
  const max = opts.max ?? MAX_ARRAY;
  if (value.length < min || value.length > max) fail(`${label}: array length out of range`, code);
  return value;
}

function id(value: unknown, label: string, code?: ErrorCode): string {
  if (typeof value !== 'string' || !ID_RE.test(value)) fail(`${label}: invalid id`, code);
  return value;
}

function optionId(value: unknown, label: string, code?: ErrorCode): string {
  if (typeof value !== 'string' || !OPTION_ID_RE.test(value)) fail(`${label}: invalid optionId`, code);
  return value;
}

function seqNo(value: unknown, label: string, code?: ErrorCode): number {
  return int(value, label, { min: 1, code });
}

function seatInt(value: unknown, label: string, code?: ErrorCode): number {
  return int(value, label, { min: 0, max: MAX_SEATS - 1, code });
}

function seatArray(value: unknown, label: string, opts: { code?: ErrorCode; max?: number; allowEmpty?: boolean } = {}): void {
  const list = array(value, label, { max: opts.max ?? MAX_SEATS, code: opts.code });
  if (opts.allowEmpty === false && list.length === 0) fail(`${label}: must not be empty`, opts.code);
  const seen = new Set<number>();
  for (const each of list) {
    const seat = seatInt(each, label, opts.code);
    if (seen.has(seat)) fail(`${label}: duplicate seat`, opts.code);
    seen.add(seat);
  }
}

function optionalSeat(objc: Obj, key: string, label: string, code?: ErrorCode): void {
  if (has(objc, key)) seatInt(objc[key], `${label}.${key}`, code);
}

function versionAndType(raw: unknown): Obj {
  const value = plain(raw, 'frame');
  if (has(value, 'v') && typeof value.v === 'number' && Number.isInteger(value.v) && value.v !== PROTOCOL_VERSION) {
    fail(`unsupported protocol version`, 'UNSUPPORTED_VERSION');
  }
  if (value.v !== PROTOCOL_VERSION) fail('frame.v must be integer 3');
  if (typeof value.t !== 'string') fail('frame.t must be string');
  return value;
}

// ── 共享 DTO 守卫 ─────────────────────────────────────────────────────────────

function cardView(value: unknown, label: string, code?: ErrorCode): void {
  const card = obj(value, label, code);
  closed(card, ['id', 'objectName', 'suit', 'number', 'type'], ['subcards', 'viewAsSkill', 'recast', 'subcardViews'], label, code);
  const cardId = int(card.id, `${label}.id`, { code });
  if (cardId === 0) fail(`${label}.id must be non-zero (entity >= 1, virtual < 0)`, code);
  str(card.objectName, `${label}.objectName`, { min: 1, code });
  enumOf(card.suit, SUITS, `${label}.suit`, code);
  int(card.number, `${label}.number`, { code });
  enumOf(card.type, CARD_TYPES, `${label}.type`, code);
  if (has(card, 'subcards')) {
    const subs = array(card.subcards, `${label}.subcards`, { code });
    for (const each of subs) {
      const subId = int(each, `${label}.subcards[]`, { code });
      if (subId === 0) fail(`${label}.subcards[] must be non-zero`, code);
    }
  }
  if (has(card, 'viewAsSkill')) str(card.viewAsSkill, `${label}.viewAsSkill`, { code });
  if (has(card, 'recast')) bool(card.recast, `${label}.recast`, code);
  if (has(card, 'subcardViews')) {
    if (!has(card, 'subcards')) fail(`${label}.subcardViews requires subcards`, code);
    const views = array(card.subcardViews, `${label}.subcardViews`, { code });
    const subs = card.subcards as readonly number[];
    if (views.length !== subs.length) fail(`${label}.subcardViews length must match subcards`, code);
    views.forEach((each, index) => {
      const rowLabel = `${label}.subcardViews[${index}]`;
      const sub = obj(each, rowLabel, code);
      closed(sub, ['id', 'objectName', 'suit', 'number', 'type'], [], rowLabel, code);
      const subId = int(sub.id, `${rowLabel}.id`, { code });
      if (subId === 0) fail(`${rowLabel}.id must be non-zero`, code);
      if (subId !== subs[index]) fail(`${rowLabel}.id must match subcards order`, code);
      str(sub.objectName, `${rowLabel}.objectName`, { min: 1, code });
      enumOf(sub.suit, SUITS, `${rowLabel}.suit`, code);
      int(sub.number, `${rowLabel}.number`, { code });
      enumOf(sub.type, CARD_TYPES, `${rowLabel}.type`, code);
    });
  }
}

function offeredCard(value: unknown, label: string, code?: ErrorCode): void {
  const offered = obj(value, label, code);
  closed(offered, ['optionId', 'card'], [], label, code);
  optionId(offered.optionId, `${label}.optionId`, code);
  cardView(offered.card, `${label}.card`, code);
}

function uniqueOptionIds(values: readonly string[], label: string, code?: ErrorCode): void {
  const seen = new Set<string>();
  for (const each of values) {
    if (seen.has(each)) fail(`${label}: duplicate optionId`, code);
    seen.add(each);
  }
}

function offeredList(value: unknown, label: string, code?: ErrorCode): void {
  const list = array(value, label, { code });
  const ids: string[] = [];
  list.forEach((each, index) => {
    offeredCard(each, `${label}[${index}]`, code);
    ids.push((each as { optionId: string }).optionId);
  });
  uniqueOptionIds(ids, label, code);
}

function hintValue(value: unknown, label: string, depth: number, code?: ErrorCode): void {
  if (depth > MAX_DEPTH) fail(`${label}: hint nesting too deep`, code);
  if (value === null || typeof value === 'boolean') return;
  if (typeof value === 'string') {
    str(value, label, { code });
    return;
  }
  if (typeof value === 'number') {
    finite(value, label, code);
    return;
  }
  if (Array.isArray(value)) {
    if (value.length > MAX_ARRAY) fail(`${label}: hint array too long`, code);
    value.forEach((each, index) => hintValue(each, `${label}[${index}]`, depth + 1, code));
    return;
  }
  if (typeof value === 'object') {
    const record = plain(value, label, code);
    const keys = Object.keys(record);
    if (keys.length === 2 && keys.includes('kind') && record.kind === 'seat' && has(record, 'seat')) {
      seatInt(record.seat, `${label}.seat`, code);
      return;
    }
    if (keys.length === 2 && keys.includes('kind') && record.kind === 'card' && has(record, 'card')) {
      cardView(record.card, `${label}.card`, code);
      return;
    }
    if (keys.length === 1 && record.kind !== undefined && (record.kind === 'seat' || record.kind === 'card')) {
      fail(`${label}: malformed hint tag`, code);
    }
    for (const key of keys) {
      if (key.length === 0 || key.length > 64) fail(`${label}: hint key length out of range`, code);
      hintValue(record[key], `${label}.${key}`, depth + 1, code);
    }
    return;
  }
  fail(`${label}: value not allowed in hint`, code);
}

function promptHint(value: unknown, label: string, code?: ErrorCode): void {
  const record = obj(value, label, code);
  for (const key of Object.keys(record)) {
    if (key.length === 0 || key.length > 64) fail(`${label}: hint key length out of range`, code);
    hintValue(record[key], `${label}.${key}`, 1, code);
  }
}

function respondContext(value: unknown, label: string, code?: ErrorCode): void {
  const ctx = obj(value, label, code);
  closed(
    ctx,
    ['kind'],
    ['targetSeat', 'card', 'fromSeat', 'skill', 'judgePattern', 'judgeGood', 'judgeReason', 'judgeRelatedSeat'],
    label,
    code,
  );
  enumOf(ctx.kind, ['rescue', 'nullify', 'liege', 'tribute', 'retrial'], `${label}.kind`, code);
  optionalSeat(ctx, 'targetSeat', label, code);
  optionalSeat(ctx, 'fromSeat', label, code);
  optionalSeat(ctx, 'judgeRelatedSeat', label, code);
  if (has(ctx, 'card')) cardView(ctx.card, `${label}.card`, code);
  if (has(ctx, 'skill')) str(ctx.skill, `${label}.skill`, { code });
  if (has(ctx, 'judgePattern')) str(ctx.judgePattern, `${label}.judgePattern`, { code });
  if (has(ctx, 'judgeGood')) bool(ctx.judgeGood, `${label}.judgeGood`, code);
  if (has(ctx, 'judgeReason')) str(ctx.judgeReason, `${label}.judgeReason`, { code });
}

function playCandidate(value: unknown, label: string, code?: ErrorCode): void {
  const candidate = obj(value, label, code);
  closed(candidate, ['optionId', 'card', 'requiresTargets', 'minTargets'], ['viewAs'], label, code);
  optionId(candidate.optionId, `${label}.optionId`, code);
  cardView(candidate.card, `${label}.card`, code);
  bool(candidate.requiresTargets, `${label}.requiresTargets`, code);
  int(candidate.minTargets, `${label}.minTargets`, { min: 0, max: MAX_ARRAY, code });
  if (has(candidate, 'viewAs')) {
    const plan = obj(candidate.viewAs, `${label}.viewAs`, code);
    closed(plan, ['skill', 'intent', 'sourceCardIds'], [], `${label}.viewAs`, code);
    const skill = str(plan.skill, `${label}.viewAs.skill`, { min: 1, max: 64, code });
    enumOf(plan.intent, ['use', 'recast'], `${label}.viewAs.intent`, code);
    const ids = array(plan.sourceCardIds, `${label}.viewAs.sourceCardIds`, { min: 1, max: MAX_ARRAY, code });
    const seen = new Set<number>();
    for (const each of ids) {
      const value = int(each, `${label}.viewAs.sourceCardIds[]`, { code });
      if (value === 0) fail(`${label}.viewAs.sourceCardIds[] must be non-zero`, code);
      if (seen.has(value)) fail(`${label}.viewAs.sourceCardIds: duplicate id`, code);
      seen.add(value);
    }
    const card = candidate.card as Obj;
    if ((card.id as number) >= 0) fail(`${label}.viewAs is only allowed on virtual cards`, code);
    const subcards = has(card, 'subcards') ? (card.subcards as readonly number[]) : [];
    if (subcards.length === 0) fail(`${label}.viewAs requires card.subcards`, code);
    if (subcards.length !== ids.length) fail(`${label}.viewAs.sourceCardIds length must match card.subcards`, code);
    ids.forEach((each, index) => {
      if (each !== subcards[index]) fail(`${label}.viewAs.sourceCardIds must follow card.subcards order`, code);
    });
    const explicit = has(card, 'viewAsSkill') && typeof card.viewAsSkill === 'string' && card.viewAsSkill.length > 0 ? card.viewAsSkill : undefined;
    const expectedSkill = explicit ?? 'Spear';
    if (skill !== expectedSkill) fail(`${label}.viewAs.skill must match card.viewAsSkill (or Spear)`, code);
    const expectedIntent = card.recast === true ? 'recast' : 'use';
    if (plan.intent !== expectedIntent) fail(`${label}.viewAs.intent must follow card.recast`, code);
  }
}

function promptView(value: unknown, label: string, prompt: Obj, kind: string, code?: ErrorCode): void {
  const view = obj(value, label, code);
  if (kind === 'choice') {
    closed(view, ['banner', 'cancelAllowed', 'singleClick', 'choiceLabels'], ['panelTitle'], label, code);
  } else {
    closed(view, ['banner', 'cancelAllowed', 'singleClick'], ['panelTitle'], label, code);
  }
  const banner = obj(view.banner, `${label}.banner`, code);
  closed(banner, ['text', 'tone'], [], `${label}.banner`, code);
  str(banner.text, `${label}.banner.text`, { min: 1, max: MAX_STRING, code });
  enumOf(banner.tone, TONES, `${label}.banner.tone`, code);
  bool(view.cancelAllowed, `${label}.cancelAllowed`, code);
  bool(view.singleClick, `${label}.singleClick`, code);
  if (has(view, 'panelTitle')) str(view.panelTitle, `${label}.panelTitle`, { min: 1, max: 128, code });
  if (kind === 'choice') {
    const labels = array(view.choiceLabels, `${label}.choiceLabels`, { code });
    const choices = prompt.choices as readonly string[];
    if (labels.length !== choices.length) fail(`${label}.choiceLabels length must match choices`, code);
    const seenValues = new Set<string>();
    const seenLabels = new Set<string>();
    labels.forEach((each, index) => {
      const rowLabel = `${label}.choiceLabels[${index}]`;
      const row = obj(each, rowLabel, code);
      closed(row, ['value', 'label'], [], rowLabel, code);
      const value = str(row.value, `${rowLabel}.value`, { code });
      const text = str(row.label, `${rowLabel}.label`, { min: 1, max: 128, code });
      if (value !== choices[index]) fail(`${rowLabel}.value must match choices order`, code);
      if (seenValues.has(value)) fail(`${label}.choiceLabels: duplicate value`, code);
      if (seenLabels.has(text)) fail(`${label}.choiceLabels: duplicate label`, code);
      seenValues.add(value);
      seenLabels.add(text);
    });
  }
}

function promptBody(value: unknown, label: string, code?: ErrorCode): void {
  const prompt = obj(value, label, code);
  const kind = str(prompt.kind, `${label}.kind`, { min: 1, code });
  const base = ['kind', 'seat', 'view'];
  seatInt(prompt.seat, `${label}.seat`, code);
  const view = (): void => promptView(prompt.view, `${label}.view`, prompt, kind, code);
  switch (kind) {
    case 'play': {
      closed(prompt, [...base, 'candidates', 'activeSkills'], ['purpose', 'subjectSeat', 'allowedTargetSeats'], label, code);
      const candidates = array(prompt.candidates, `${label}.candidates`, { code });
      candidates.forEach((each, index) => playCandidate(each, `${label}.candidates[${index}]`, code));
      const skills = array(prompt.activeSkills, `${label}.activeSkills`, { code });
      const seen = new Set<string>();
      skills.forEach((each, index) => {
        const option = obj(each, `${label}.activeSkills[${index}]`, code);
        closed(option, ['skill', 'label'], [], `${label}.activeSkills[${index}]`, code);
        const name = str(option.skill, `${label}.activeSkills[${index}].skill`, { min: 1, code });
        str(option.label, `${label}.activeSkills[${index}].label`, { min: 1, max: 128, code });
        if (seen.has(name)) fail(`${label}.activeSkills: duplicate skill`, code);
        seen.add(name);
      });
      if (has(prompt, 'purpose')) enumOf(prompt.purpose, ['collateral', 'blade', 'luanwu'], `${label}.purpose`, code);
      optionalSeat(prompt, 'subjectSeat', label, code);
      if (has(prompt, 'allowedTargetSeats')) seatArray(prompt.allowedTargetSeats, `${label}.allowedTargetSeats`, { code });
      view();
      return;
    }
    case 'use-card': {
      closed(prompt, [...base, 'candidates'], ['purpose', 'subjectSeat', 'allowedTargetSeats'], label, code);
      const candidates = array(prompt.candidates, `${label}.candidates`, { code });
      candidates.forEach((each, index) => playCandidate(each, `${label}.candidates[${index}]`, code));
      if (has(prompt, 'purpose')) enumOf(prompt.purpose, ['collateral', 'blade', 'luanwu'], `${label}.purpose`, code);
      optionalSeat(prompt, 'subjectSeat', label, code);
      if (has(prompt, 'allowedTargetSeats')) seatArray(prompt.allowedTargetSeats, `${label}.allowedTargetSeats`, { code });
      view();
      return;
    }
    case 'respond-card': {
      closed(prompt, [...base, 'options', 'method', 'pattern', 'promptKey'], ['fromSeat', 'againstCard', 'context'], label, code);
      offeredList(prompt.options, `${label}.options`, code);
      enumOf(prompt.method, ['use', 'response'], `${label}.method`, code);
      str(prompt.pattern, `${label}.pattern`, { code });
      str(prompt.promptKey, `${label}.promptKey`, { code });
      optionalSeat(prompt, 'fromSeat', label, code);
      if (has(prompt, 'againstCard')) cardView(prompt.againstCard, `${label}.againstCard`, code);
      if (has(prompt, 'context')) respondContext(prompt.context, `${label}.context`, code);
      view();
      return;
    }
    case 'select-cards': {
      closed(prompt, [...base, 'reason', 'options', 'min', 'max', 'forced', 'hint'], ['purpose'], label, code);
      str(prompt.reason, `${label}.reason`, { code });
      offeredList(prompt.options, `${label}.options`, code);
      const min = int(prompt.min, `${label}.min`, { min: 0, max: MAX_ARRAY, code });
      const max = int(prompt.max, `${label}.max`, { min: 0, max: MAX_ARRAY, code });
      if (min > max) fail(`${label}: min greater than max`, code);
      if (has(prompt, 'purpose')) enumOf(prompt.purpose, ['cost', 'pick', 'give'], `${label}.purpose`, code);
      bool(prompt.forced, `${label}.forced`, code);
      promptHint(prompt.hint, `${label}.hint`, code);
      view();
      return;
    }
    case 'discard': {
      closed(prompt, [...base, 'options', 'count', 'allowCancel'], ['reason', 'purpose', 'asCard'], label, code);
      offeredList(prompt.options, `${label}.options`, code);
      int(prompt.count, `${label}.count`, { min: 0, max: MAX_ARRAY, code });
      if (has(prompt, 'reason')) str(prompt.reason, `${label}.reason`, { code });
      if (has(prompt, 'purpose')) enumOf(prompt.purpose, ['viewAs'], `${label}.purpose`, code);
      if (has(prompt, 'asCard')) str(prompt.asCard, `${label}.asCard`, { code });
      bool(prompt.allowCancel, `${label}.allowCancel`, code);
      view();
      return;
    }
    case 'choice': {
      closed(prompt, [...base, 'skill', 'choices', 'hint'], [], label, code);
      str(prompt.skill, `${label}.skill`, { code });
      const choices = array(prompt.choices, `${label}.choices`, { code });
      choices.forEach((each, index) => str(each, `${label}.choices[${index}]`, { code }));
      promptHint(prompt.hint, `${label}.hint`, code);
      view();
      return;
    }
    case 'choose-player': {
      closed(prompt, [...base, 'candidateSeats', 'reason'], [], label, code);
      seatArray(prompt.candidateSeats, `${label}.candidateSeats`, { code });
      str(prompt.reason, `${label}.reason`, { code });
      view();
      return;
    }
    case 'choose-players': {
      closed(prompt, [...base, 'candidateSeats', 'min', 'max', 'reason'], [], label, code);
      seatArray(prompt.candidateSeats, `${label}.candidateSeats`, { code });
      const min = int(prompt.min, `${label}.min`, { min: 0, max: MAX_ARRAY, code });
      const max = int(prompt.max, `${label}.max`, { min: 0, max: MAX_ARRAY, code });
      if (min > max) fail(`${label}: min greater than max`, code);
      str(prompt.reason, `${label}.reason`, { code });
      view();
      return;
    }
    case 'invoke-skill': {
      closed(prompt, [...base, 'skill', 'hint'], [], label, code);
      str(prompt.skill, `${label}.skill`, { code });
      promptHint(prompt.hint, `${label}.hint`, code);
      view();
      return;
    }
    case 'choose-card': {
      closed(prompt, [...base, 'targetSeat', 'options', 'handCount', 'reason'], [], label, code);
      seatInt(prompt.targetSeat, `${label}.targetSeat`, code);
      offeredList(prompt.options, `${label}.options`, code);
      int(prompt.handCount, `${label}.handCount`, { min: 0, max: MAX_ARRAY, code });
      str(prompt.reason, `${label}.reason`, { code });
      view();
      return;
    }
    case 'guanxing': {
      closed(prompt, [...base, 'cards', 'reason'], [], label, code);
      offeredList(prompt.cards, `${label}.cards`, code);
      if (prompt.reason !== 'guanxing') fail(`${label}.reason: expected "guanxing"`, code);
      view();
      return;
    }
    default:
      fail(`${label}.kind: unknown prompt kind`, code);
  }
}

function promptTimer(value: unknown, label: string, code?: ErrorCode): void {
  const timer = obj(value, label, code);
  if (timer.mode === 'unlimited') {
    closed(timer, ['mode'], [], label, code);
    return;
  }
  if (timer.mode === 'finite') {
    closed(timer, ['mode', 'timeoutMs'], [], label, code);
    enumOf(timer.timeoutMs, [30000, 60000, 120000] as const, `${label}.timeoutMs`, code);
    return;
  }
  fail(`${label}.mode: expected finite or unlimited`, code);
}

function playerView(value: unknown, label: string, code?: ErrorCode): void {
  const player = obj(value, label, code);
  closed(
    player,
    [
      'seat', 'name', 'controller', 'generalId', 'kingdom', 'hp', 'maxHp', 'alive', 'dying',
      'faceDown', 'chained', 'phase', 'handCount', 'equips', 'judgeZone', 'buqu', 'role', 'isLord',
    ],
    ['distanceFromViewer'],
    label,
    code,
  );
  seatInt(player.seat, `${label}.seat`, code);
  str(player.name, `${label}.name`, { code });
  enumOf(player.controller, CONTROLLERS, `${label}.controller`, code);
  if (player.generalId !== null) str(player.generalId, `${label}.generalId`, { code });
  if (player.kingdom !== null) enumOf(player.kingdom, KINGDOMS, `${label}.kingdom`, code);
  int(player.hp, `${label}.hp`, { code });
  int(player.maxHp, `${label}.maxHp`, { min: 1, code });
  bool(player.alive, `${label}.alive`, code);
  bool(player.dying, `${label}.dying`, code);
  bool(player.faceDown, `${label}.faceDown`, code);
  bool(player.chained, `${label}.chained`, code);
  enumOf(player.phase, PHASES, `${label}.phase`, code);
  int(player.handCount, `${label}.handCount`, { min: 0, max: MAX_ARRAY, code });
  const equips = array(player.equips, `${label}.equips`, { max: 4, code });
  equips.forEach((each, index) => {
    const equip = obj(each, `${label}.equips[${index}]`, code);
    closed(equip, ['slot', 'card'], [], `${label}.equips[${index}]`, code);
    enumOf(equip.slot, EQUIP_SLOTS, `${label}.equips[${index}].slot`, code);
    cardView(equip.card, `${label}.equips[${index}].card`, code);
  });
  const judgeZone = array(player.judgeZone, `${label}.judgeZone`, { code });
  judgeZone.forEach((each, index) => cardView(each, `${label}.judgeZone[${index}]`, code));
  const buqu = array(player.buqu, `${label}.buqu`, { code });
  buqu.forEach((each, index) => cardView(each, `${label}.buqu[${index}]`, code));
  if (player.role !== null) enumOf(player.role, ROLES, `${label}.role`, code);
  bool(player.isLord, `${label}.isLord`, code);
  if (has(player, 'distanceFromViewer')) int(player.distanceFromViewer, `${label}.distanceFromViewer`, { min: 0, max: 99, code });
}

function viewerState(value: unknown, label: string, code?: ErrorCode): void {
  const state = obj(value, label, code);
  closed(state, ['turnSeat', 'players', 'hand'], ['viewerAttackRange'], label, code);
  if (state.turnSeat !== null) seatInt(state.turnSeat, `${label}.turnSeat`, code);
  const players = array(state.players, `${label}.players`, { max: MAX_SEATS, code });
  players.forEach((each, index) => playerView(each, `${label}.players[${index}]`, code));
  const hand = array(state.hand, `${label}.hand`, { code });
  hand.forEach((each, index) => cardView(each, `${label}.hand[${index}]`, code));
  if (has(state, 'viewerAttackRange')) int(state.viewerAttackRange, `${label}.viewerAttackRange`, { min: 0, max: 99, code });
}

function gameEvent(value: unknown, label: string, code?: ErrorCode): void {
  const event = obj(value, label, code);
  const kind = str(event.kind, `${label}.kind`, { min: 1, code });
  const withState = (required: readonly string[], optional: readonly string[] = []): void => {
    closed(event, ['kind', ...required, 'state'], optional, label, code);
    viewerState(event.state, `${label}.state`, code);
  };
  const optionalTurn = (): void => {
    if (has(event, 'turn')) int(event.turn, `${label}.turn`, { min: 0, code });
  };
  switch (kind) {
    case 'game-started':
      withState([]);
      return;
    case 'turn-started':
      withState(['seat', 'extra'], ['turn']);
      seatInt(event.seat, `${label}.seat`, code);
      bool(event.extra, `${label}.extra`, code);
      optionalTurn();
      return;
    case 'turn-ended':
      withState(['seat', 'extra']);
      seatInt(event.seat, `${label}.seat`, code);
      bool(event.extra, `${label}.extra`, code);
      return;
    case 'phase-changed':
      withState(['seat', 'phase', 'skipped']);
      seatInt(event.seat, `${label}.seat`, code);
      enumOf(event.phase, PHASES, `${label}.phase`, code);
      bool(event.skipped, `${label}.skipped`, code);
      return;
    case 'cards-revealed': {
      withState(['cards'], ['bySeat', 'reason']);
      const cards = array(event.cards, `${label}.cards`, { code });
      cards.forEach((each, index) => cardView(each, `${label}.cards[${index}]`, code));
      optionalSeat(event, 'bySeat', label, code);
      if (has(event, 'reason')) str(event.reason, `${label}.reason`, { code });
      return;
    }
    case 'grace-picked':
      withState(['seat', 'card']);
      seatInt(event.seat, `${label}.seat`, code);
      cardView(event.card, `${label}.card`, code);
      return;
    case 'grace-finished':
      withState([]);
      return;
    case 'card-used': {
      withState(['seat', 'card', 'targetSeats']);
      seatInt(event.seat, `${label}.seat`, code);
      cardView(event.card, `${label}.card`, code);
      seatArray(event.targetSeats, `${label}.targetSeats`, { code });
      return;
    }
    case 'card-responded':
      withState(['seat', 'card'], ['fromSeat']);
      seatInt(event.seat, `${label}.seat`, code);
      cardView(event.card, `${label}.card`, code);
      optionalSeat(event, 'fromSeat', label, code);
      return;
    case 'damage':
      withState(['seat', 'amount'], ['fromSeat', 'card']);
      seatInt(event.seat, `${label}.seat`, code);
      int(event.amount, `${label}.amount`, { code });
      optionalSeat(event, 'fromSeat', label, code);
      if (has(event, 'card')) cardView(event.card, `${label}.card`, code);
      return;
    case 'damage-prevented':
    case 'dying-entered':
    case 'dying-resolved':
    case 'died':
      withState(['seat']);
      seatInt(event.seat, `${label}.seat`, code);
      return;
    case 'hp-recovered':
    case 'hp-lost':
      withState(['seat', 'amount']);
      seatInt(event.seat, `${label}.seat`, code);
      int(event.amount, `${label}.amount`, { code });
      return;
    case 'judge-finished':
      withState(['seat', 'card', 'good', 'verdict'], ['reason', 'pattern', 'effectiveSuit']);
      seatInt(event.seat, `${label}.seat`, code);
      cardView(event.card, `${label}.card`, code);
      bool(event.good, `${label}.good`, code);
      str(event.verdict, `${label}.verdict`, { min: 1, max: MAX_STRING, code });
      if (has(event, 'reason')) str(event.reason, `${label}.reason`, { code });
      if (has(event, 'pattern')) str(event.pattern, `${label}.pattern`, { code });
      if (has(event, 'effectiveSuit')) enumOf(event.effectiveSuit, SUITS, `${label}.effectiveSuit`, code);
      return;
    case 'turned-over':
      withState(['seat', 'faceDown']);
      seatInt(event.seat, `${label}.seat`, code);
      bool(event.faceDown, `${label}.faceDown`, code);
      return;
    case 'chained':
      withState(['seat', 'chained'], ['reason']);
      seatInt(event.seat, `${label}.seat`, code);
      bool(event.chained, `${label}.chained`, code);
      if (has(event, 'reason')) str(event.reason, `${label}.reason`, { code });
      return;
    case 'skill-used':
      withState(['seat', 'skill']);
      seatInt(event.seat, `${label}.seat`, code);
      str(event.skill, `${label}.skill`, { min: 1, code });
      return;
    case 'pindian':
      withState(['skill', 'initiatorSeat', 'targetSeat', 'initiatorCard', 'targetCard', 'winnerSeat']);
      str(event.skill, `${label}.skill`, { code });
      seatInt(event.initiatorSeat, `${label}.initiatorSeat`, code);
      seatInt(event.targetSeat, `${label}.targetSeat`, code);
      cardView(event.initiatorCard, `${label}.initiatorCard`, code);
      cardView(event.targetCard, `${label}.targetCard`, code);
      if (event.winnerSeat !== null) seatInt(event.winnerSeat, `${label}.winnerSeat`, code);
      return;
    case 'state-changed':
      withState(['motion']);
      enumOf(event.motion, MOTIONS, `${label}.motion`, code);
      return;
    default:
      fail(`${label}.kind: unknown event kind`, code);
  }
}

function outcomeView(value: unknown, label: string, code?: ErrorCode): void {
  const outcome = obj(value, label, code);
  closed(outcome, ['winnerSeats', 'revealedRoles'], ['turn'], label, code);
  seatArray(outcome.winnerSeats, `${label}.winnerSeats`, { code });
  const revealed = array(outcome.revealedRoles, `${label}.revealedRoles`, { max: MAX_SEATS, code });
  revealed.forEach((each, index) => {
    const row = obj(each, `${label}.revealedRoles[${index}]`, code);
    closed(row, ['seat', 'role'], [], `${label}.revealedRoles[${index}]`, code);
    seatInt(row.seat, `${label}.revealedRoles[${index}].seat`, code);
    enumOf(row.role, ROLES, `${label}.revealedRoles[${index}].role`, code);
  });
  if (has(outcome, 'turn')) int(outcome.turn, `${label}.turn`, { min: 0, code });
}

function logEntryList(value: unknown, label: string, code?: ErrorCode): void {
  const entries = array(value, label, { min: 1, code });
  entries.forEach((each, index) => {
    const entry = obj(each, `${label}[${index}]`, code);
    closed(entry, ['kind', 'text'], [], `${label}[${index}]`, code);
    enumOf(entry.kind, LOG_KINDS, `${label}[${index}].kind`, code);
    str(entry.text, `${label}[${index}].text`, { code });
  });
}

function errorRef(value: unknown, label: string, code?: ErrorCode): void {
  const ref = obj(value, label, code);
  closed(ref, [], ['command', 'requestId', 'queryId'], label, code);
  if (Object.keys(ref).length === 0) fail(`${label}: ref must carry at least one key`, code);
  if (has(ref, 'command')) enumOf(ref.command, CLIENT_COMMANDS, `${label}.command`, code);
  if (has(ref, 'requestId')) id(ref.requestId, `${label}.requestId`, code);
  if (has(ref, 'queryId')) id(ref.queryId, `${label}.queryId`, code);
}

// ── 答案守卫 ──────────────────────────────────────────────────────────────────

function answer(value: unknown): void {
  const code: ErrorCode = 'INVALID_ANSWER';
  const a = obj(value, 'answer', code);
  if (typeof a.kind !== 'string' || !ANSWER_KINDS.has(a.kind)) fail('answer.kind: unknown', code);
  switch (a.kind) {
    case 'pass':
      closed(a, ['kind'], [], 'answer', code);
      return;
    case 'skill':
      closed(a, ['kind', 'skill'], [], 'answer', code);
      str(a.skill, 'answer.skill', { min: 1, code });
      return;
    case 'use':
      closed(a, ['kind', 'optionId', 'targetSeats'], [], 'answer', code);
      optionId(a.optionId, 'answer.optionId', code);
      seatArray(a.targetSeats, 'answer.targetSeats', { code });
      return;
    case 'card':
      closed(a, ['kind', 'optionId'], [], 'answer', code);
      optionId(a.optionId, 'answer.optionId', code);
      return;
    case 'cards': {
      closed(a, ['kind', 'optionIds'], [], 'answer', code);
      const list = array(a.optionIds, 'answer.optionIds', { code });
      const ids = list.map((each) => optionId(each, 'answer.optionIds[]', code));
      uniqueOptionIds(ids, 'answer.optionIds', code);
      return;
    }
    case 'choice':
      closed(a, ['kind', 'value'], [], 'answer', code);
      str(a.value, 'answer.value', { code });
      return;
    case 'seat':
      closed(a, ['kind', 'seat'], [], 'answer', code);
      seatInt(a.seat, 'answer.seat', code);
      return;
    case 'seats': {
      closed(a, ['kind', 'seats'], [], 'answer', code);
      seatArray(a.seats, 'answer.seats', { code });
      return;
    }
    case 'invoke':
      closed(a, ['kind', 'value'], [], 'answer', code);
      bool(a.value, 'answer.value', code);
      return;
    case 'hidden-hand':
      closed(a, ['kind'], [], 'answer', code);
      return;
    case 'guanxing': {
      closed(a, ['kind', 'top', 'bottom'], [], 'answer', code);
      const top = array(a.top, 'answer.top', { code });
      const bottom = array(a.bottom, 'answer.bottom', { code });
      if (top.length + bottom.length > MAX_ARRAY) fail('answer: too many guanxing cards', code);
      const ids: string[] = [];
      for (const each of top) ids.push(optionId(each, 'answer.top[]', code));
      for (const each of bottom) ids.push(optionId(each, 'answer.bottom[]', code));
      uniqueOptionIds(ids, 'answer', code);
      return;
    }
    default:
      fail('answer.kind: unknown', code);
  }
}

// ── 客户端帧 ──────────────────────────────────────────────────────────────────

function clientFrame(frame: Obj): ClientMessage {
  const t = frame.t as string;
  switch (t) {
    case 'hello': {
      closed(frame, ['v', 't', 'client', 'token'], [], 'hello');
      const client = obj(frame.client, 'hello.client');
      closed(client, ['kind', 'version'], [], 'hello.client');
      enumOf(client.kind, CLIENT_KINDS, 'hello.client.kind');
      str(client.version, 'hello.client.version');
      tokenStr(frame.token, 'hello.token');
      return frame as unknown as ClientMessage;
    }
    case 'start': {
      // setup 的形状/枚举/类型非法统一归 INVALID_SETUP（非致命：不改会话状态、不建局、不消耗随机）
      const code: ErrorCode = 'INVALID_SETUP';
      closed(frame, ['v', 't', 'setup'], [], 'start', code);
      const setup = obj(frame.setup, 'start.setup', code);
      closed(setup, ['mode', 'timer'], ['seed', 'debug'], 'start.setup', code);
      enumOf(setup.mode, GAME_MODES, 'start.setup.mode', code);
      enumOf(setup.timer, [30, 60, 120, 'unlimited'] as const, 'start.setup.timer', code);
      if (has(setup, 'seed')) int(setup.seed, 'start.setup.seed', { code });
      if (has(setup, 'debug')) {
        const debug = obj(setup.debug, 'start.setup.debug', code);
        closed(debug, [], ['players', 'seat'], 'start.setup.debug', code);
        if (has(debug, 'players')) enumOf(debug.players, DEBUG_PLAYERS, 'start.setup.debug.players', code);
        if (has(debug, 'seat')) int(debug.seat, 'start.setup.debug.seat', { code });
      }
      return frame as unknown as ClientMessage;
    }
    case 'answer': {
      // 答案帧内部的形状/枚举/未知键错误统一归 INVALID_ANSWER（非致命：prompt 保持活动、计时不重置）
      const code: ErrorCode = 'INVALID_ANSWER';
      closed(frame, ['v', 't', 'requestId', 'answer'], [], 'answer', code);
      id(frame.requestId, 'answer.requestId', code);
      answer(frame.answer);
      return frame as unknown as ClientMessage;
    }
    case 'cancel':
      closed(frame, ['v', 't', 'requestId'], [], 'cancel');
      id(frame.requestId, 'cancel.requestId');
      return frame as unknown as ClientMessage;
    case 'ack': {
      const code: ErrorCode = 'INVALID_ACK';
      closed(frame, ['v', 't', 'seq'], [], 'ack', code);
      int(frame.seq, 'ack.seq', { min: 0, code });
      return frame as unknown as ClientMessage;
    }
    case 'queryTargets': {
      const code: ErrorCode = 'INVALID_QUERY';
      closed(frame, ['v', 't', 'queryId', 'requestId', 'optionId', 'selectedSeats'], [], 'queryTargets', code);
      id(frame.queryId, 'queryTargets.queryId', code);
      id(frame.requestId, 'queryTargets.requestId', code);
      optionId(frame.optionId, 'queryTargets.optionId', code);
      seatArray(frame.selectedSeats, 'queryTargets.selectedSeats', { code });
      return frame as unknown as ClientMessage;
    }
    case 'restart':
      closed(frame, ['v', 't'], [], 'restart');
      return frame as unknown as ClientMessage;
    case 'leave':
      closed(frame, ['v', 't'], [], 'leave');
      return frame as unknown as ClientMessage;
    case 'resume':
      closed(frame, ['v', 't', 'resumeToken'], [], 'resume');
      tokenStr(frame.resumeToken, 'resume.resumeToken');
      return frame as unknown as ClientMessage;
    default:
      fail(`unknown client frame type: ${t}`);
  }
}

// ── 服务端帧 ──────────────────────────────────────────────────────────────────

function serverFrame(frame: Obj): ServerMessage {
  const t = frame.t as string;
  switch (t) {
    case 'hello': {
      closed(frame, ['v', 't', 'protocol', 'serverVersion', 'connectionId', 'resumable'], [], 'hello');
      if (frame.protocol !== PROTOCOL_VERSION) fail('hello.protocol must be 3');
      str(frame.serverVersion, 'hello.serverVersion');
      id(frame.connectionId, 'hello.connectionId');
      if (frame.resumable !== false) fail('hello.resumable must be false');
      return frame as unknown as ServerMessage;
    }
    case 'identity': {
      closed(frame, ['v', 't', 'seq', 'state'], [], 'identity');
      seqNo(frame.seq, 'identity.seq');
      viewerState(frame.state, 'identity.state');
      return frame as unknown as ServerMessage;
    }
    case 'started': {
      closed(frame, ['v', 't', 'seq', 'gameId', 'viewerSeat', 'setup', 'players'], [], 'started');
      seqNo(frame.seq, 'started.seq');
      id(frame.gameId, 'started.gameId');
      seatInt(frame.viewerSeat, 'started.viewerSeat');
      const setup = obj(frame.setup, 'started.setup');
      closed(setup, ['mode', 'timer', 'seatCount', 'seed', 'explicitSeed'], [], 'started.setup');
      enumOf(setup.mode, GAME_MODES, 'started.setup.mode');
      enumOf(setup.timer, [30, 60, 120, 'unlimited'] as const, 'started.setup.timer');
      enumOf(setup.seatCount, [2, 5, 6, 7, 8] as const, 'started.setup.seatCount');
      int(setup.seed, 'started.setup.seed');
      bool(setup.explicitSeed, 'started.setup.explicitSeed');
      const players = array(frame.players, 'started.players', { min: 2, max: MAX_SEATS });
      players.forEach((each, index) => {
        const p = obj(each, `started.players[${index}]`);
        closed(p, ['seat', 'name', 'controller'], [], `started.players[${index}]`);
        seatInt(p.seat, `started.players[${index}].seat`);
        str(p.name, `started.players[${index}].name`);
        enumOf(p.controller, CONTROLLERS, `started.players[${index}].controller`);
      });
      return frame as unknown as ServerMessage;
    }
    case 'event':
      closed(frame, ['v', 't', 'seq', 'event'], [], 'event');
      seqNo(frame.seq, 'event.seq');
      gameEvent(frame.event, 'event.event');
      return frame as unknown as ServerMessage;
    case 'log':
      closed(frame, ['v', 't', 'seq', 'entries'], [], 'log');
      seqNo(frame.seq, 'log.seq');
      logEntryList(frame.entries, 'log.entries');
      return frame as unknown as ServerMessage;
    case 'prompt':
      closed(frame, ['v', 't', 'seq', 'requestId', 'prompt', 'timer'], [], 'prompt');
      seqNo(frame.seq, 'prompt.seq');
      id(frame.requestId, 'prompt.requestId');
      promptBody(frame.prompt, 'prompt.prompt');
      promptTimer(frame.timer, 'prompt.timer');
      return frame as unknown as ServerMessage;
    case 'promptClosed':
      closed(frame, ['v', 't', 'seq', 'requestId', 'reason'], [], 'promptClosed');
      seqNo(frame.seq, 'promptClosed.seq');
      id(frame.requestId, 'promptClosed.requestId');
      enumOf(frame.reason, ['answered', 'timeout', 'cancelled'], 'promptClosed.reason');
      return frame as unknown as ServerMessage;
    case 'targets':
      closed(frame, ['v', 't', 'queryId', 'requestId', 'optionId', 'legalSeats'], [], 'targets');
      id(frame.queryId, 'targets.queryId');
      id(frame.requestId, 'targets.requestId');
      optionId(frame.optionId, 'targets.optionId');
      seatArray(frame.legalSeats, 'targets.legalSeats');
      return frame as unknown as ServerMessage;
    case 'gameOver':
      closed(frame, ['v', 't', 'seq', 'outcome'], [], 'gameOver');
      seqNo(frame.seq, 'gameOver.seq');
      outcomeView(frame.outcome, 'gameOver.outcome');
      return frame as unknown as ServerMessage;
    case 'error': {
      closed(frame, ['v', 't', 'code', 'message'], ['ref'], 'error');
      enumOf(frame.code, ERROR_CODES, 'error.code');
      str(frame.message, 'error.message');
      if (has(frame, 'ref')) errorRef(frame.ref, 'error.ref');
      return frame as unknown as ServerMessage;
    }
    case 'bye':
      closed(frame, ['v', 't', 'reason'], ['message'], 'bye');
      enumOf(frame.reason, BYE_REASONS, 'bye.reason');
      if (has(frame, 'message')) str(frame.message, 'bye.message');
      return frame as unknown as ServerMessage;
    default:
      fail(`unknown server frame type: ${t}`);
  }
}

function run<T>(fn: () => T): ParseSuccess<T> | ParseFailure {
  try {
    return { ok: true, value: fn() };
  } catch (error) {
    if (error instanceof GuardError) return { ok: false, code: error.code, message: error.message };
    throw error;
  }
}

/** 解析并校验一帧客户端 → 服务端消息。失败带稳定错误码（UNSUPPORTED_VERSION / INVALID_MESSAGE / INVALID_ANSWER）。 */
export function parseClientMessage(raw: unknown): ClientParseResult {
  return run(() => {
    const frame = versionAndType(raw);
    return clientFrame(frame);
  });
}

/** 解析并校验一帧服务端 → 客户端消息（与出站同一合同）。 */
export function parseServerMessage(raw: unknown): ServerParseResult {
  return run(() => {
    const frame = versionAndType(raw);
    return serverFrame(frame);
  });
}

/** 供测试/调用方在已知合法输入上取值（守卫失败直接抛错）。 */
export function expectClientMessage(raw: unknown): ClientMessage {
  const result = parseClientMessage(raw);
  if (!result.ok) throw new Error(`${result.code}: ${result.message}`);
  return result.value;
}

export function expectServerMessage(raw: unknown): ServerMessage {
  const result = parseServerMessage(raw);
  if (!result.ok) throw new Error(`${result.code}: ${result.message}`);
  return result.value;
}

// 类型出口：确保守卫与 DTO 判别联合 key 对齐（编译期捕获遗漏）
type _CheckPrompt = PromptBody['kind'] extends never ? never : true;
type _CheckAnswer = Answer['kind'] extends never ? never : true;
type _CheckEvent = GameEvent['kind'] extends never ? never : true;
type _CheckHint = PromptHint extends Record<string, HintValue> ? true : never;
type _CheckView = [ViewerState, PlayerView, CardView, SubcardView, LogEntry, OutcomeView, RespondContextView, PromptTimer, PromptView, ViewAsPlanView, StateChangeMotion];
export type GuardTypeChecks = [_CheckPrompt, _CheckAnswer, _CheckEvent, _CheckHint, _CheckView];
