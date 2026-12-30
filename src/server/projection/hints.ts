import type { Card, ChoiceRequest, SelectCardsRequest } from '../../engine';
import type { HintValue, PromptHint } from '../../protocol';
import { projectCard } from './viewer';

/**
 * `PromptHint` 显式投影（protocol-v2 §4 沿用 v1 白名单原则）：按 (prompt kind, skill/reason) 的固定白名单逐字段复制；
 * Player 引用换 `{kind:'seat',seat}`、Card 引用换 `{kind:'card',card:CardView}`（只拷 CardView 白名单）。
 * 未知技能 / 未知字段 / 函数 / Map / Set / 循环 / 引擎实例一律不进输出；缺省 `{}`。
 */

export type HintKind = 'select-cards' | 'choice' | 'invoke-skill';

type FieldKind = 'seat' | 'seat[]' | 'card' | 'card[]' | 'string' | 'number' | 'boolean';
type FieldSpec = Readonly<Record<string, FieldKind>>;

// 出牌阶段主动技能的选牌上下文（src/engine 各 askForCards 调用点逐项对照）
const SELECT_CARDS_HINTS: Readonly<Record<string, FieldSpec>> = {
  pindian: { skill: 'string', role: 'string', target: 'seat', from: 'seat' },
  huoji: { target: 'seat', revealed: 'card', suit: 'string', card: 'card' },
  'huoji-reveal': { from: 'seat', card: 'card' },
  liuli: { from: 'seat', card: 'card', target: 'seat' },
  beige: { target: 'seat', source: 'seat' },
  qiaobian: { phase: 'string' },
  // 黄天（张角主公技，phase46 补齐）：受益者座位只用于横幅写明交给谁
  huangtian: { beneficiary: 'seat' },
};

const CHOICE_HINTS: Readonly<Record<string, FieldSpec>> = {
  yinghun: { target: 'seat', x: 'number' },
  fanjian: { from: 'seat' },
  xiangle: { owner: 'seat' },
  qiangxi: { canLoseHp: 'boolean', canDiscardWeapon: 'boolean', handWeapon: 'boolean', equipWeapon: 'boolean' },
  buqu: { hp: 'number' },
};

const VIEW_AS_HINT: FieldSpec = { askedPattern: 'string', hasReal: 'boolean', targetName: 'string', beneficiary: 'seat' };

const INVOKE_SKILL_HINTS: Readonly<Record<string, FieldSpec>> = {
  lieren: { target: 'seat', card: 'card' },
  tianxiang: { source: 'seat', amount: 'number', card: 'card' },
  haoshi: { handCount: 'number' },
  guzheng: { target: 'seat', count: 'number' },
  luanwu: { limited: 'boolean' },
  niepan: { limited: 'boolean', hp: 'number' },
  fangzhu: { lostHp: 'number', source: 'seat' },
  beige: { target: 'seat', source: 'seat', card: 'card' },
  fangquan: { phase: 'string' },
  qiaobian: { phase: 'string' },
  tieqi: { target: 'seat', card: 'card' },
  fankui: { source: 'seat' },
  liegong: {
    target: 'seat',
    card: 'card',
    handCount: 'number',
    hp: 'number',
    attackRange: 'number',
    byHandGteHp: 'boolean',
    byHandLteRange: 'boolean',
  },
  guicai: { who: 'seat', related: 'seat', reason: 'string', pattern: 'string', good: 'boolean', currentCard: 'card', candidates: 'card[]' },
  guidao: { who: 'seat', related: 'seat', reason: 'string', pattern: 'string', good: 'boolean', currentCard: 'card', candidates: 'card[]' },
  yiji: { point: 'number', total: 'number' },
  jieming: { point: 'number', total: 'number' },
  leiji: { targets: 'seat[]' },
  xiaoji: { index: 'number', total: 'number' },
  shensu: { option: 'number', targets: 'seat[]', equipCount: 'number' },
  yinghun: { x: 'number' },
  bazhen: { beneficiary: 'seat' },
  EightDiagram: { beneficiary: 'seat' },
  songwei: { beneficiary: 'seat', card: 'card' },
  // phase46 补齐旧 UI 人类提示实际依赖的公开上下文（仍逐字段白名单）
  huangtian: { beneficiary: 'seat' },
  jijiu: { beneficiary: 'seat' },
  luoshen: { phase: 'string' },
};

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function seatTag(value: unknown): HintValue | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const seat = (value as { seat?: unknown }).seat;
  if (typeof seat !== 'number' || !Number.isInteger(seat) || seat < 0 || seat > 7) return undefined;
  return { kind: 'seat', seat };
}

function cardTag(value: unknown): HintValue | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const card = value as Partial<Card>;
  if (typeof card.id !== 'number' || typeof card.objectName !== 'string') return undefined;
  if (typeof card.suit !== 'string' || typeof card.number !== 'number' || typeof card.type !== 'string') return undefined;
  return { kind: 'card', card: projectCard(card as Card) };
}

function convert(kind: FieldKind, value: unknown): HintValue | undefined {
  switch (kind) {
    case 'seat':
      return seatTag(value);
    case 'seat[]': {
      if (!Array.isArray(value)) return undefined;
      const out: HintValue[] = [];
      for (const each of value) {
        const tag = seatTag(each);
        if (!tag) return undefined;
        out.push(tag);
      }
      return out;
    }
    case 'card':
      return cardTag(value);
    case 'card[]': {
      if (!Array.isArray(value)) return undefined;
      const out: HintValue[] = [];
      for (const each of value) {
        const tag = cardTag(each);
        if (!tag) return undefined;
        out.push(tag);
      }
      return out;
    }
    case 'string':
      return typeof value === 'string' && value.length <= 1024 ? value : undefined;
    case 'number':
      return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
    case 'boolean':
      return typeof value === 'boolean' ? value : undefined;
    default:
      return undefined;
  }
}

function projectBySpec(data: unknown, spec: FieldSpec | undefined): PromptHint {
  if (!spec || !isPlainRecord(data)) return {};
  const out: Record<string, HintValue> = {};
  for (const key of Object.keys(spec)) {
    if (!Object.prototype.hasOwnProperty.call(data, key)) continue;
    const raw = data[key];
    if (raw === undefined) continue;
    const kind = spec[key];
    if (!kind) continue;
    // 无懈上下文（看破等）：只接受字面量对象里的固定键
    const converted = convert(kind, raw);
    if (converted !== undefined) out[key] = converted;
  }
  return out;
}

/** ViewAs 响应技能（看破/武圣/龙胆/倾国/奇袭/国色/乱击/双雄等）的公开上下文提示。 */
const VIEW_AS_SKILLS = new Set([
  'qingguo', 'wusheng', 'longdan', 'qixi', 'guose', 'luanji', 'shuangxiong',
  'kanpo', 'huoji', 'lianhuan', 'duanliang',
]);

function projectViewAsHint(data: unknown): PromptHint {
  if (!isPlainRecord(data)) return {};
  const out: Record<string, HintValue> = { ...projectBySpec(data, VIEW_AS_HINT) };
  const ctx = data.context;
  if (isPlainRecord(ctx) && ctx.kind === 'nullify') {
    const nested: Record<string, HintValue> = { kind: 'nullify' };
    const from = seatTag(ctx.from);
    const target = seatTag(ctx.target);
    if (from) nested.from = from;
    if (target) nested.target = target;
    if (typeof ctx.cardName === 'string' && ctx.cardName.length <= 1024) nested.cardName = ctx.cardName;
    out.context = nested;
  }
  return out;
}

export function projectSelectCardsHint(req: SelectCardsRequest): PromptHint {
  return projectBySpec(req.data, SELECT_CARDS_HINTS[req.reason]);
}

export function projectChoiceHint(req: ChoiceRequest): PromptHint {
  return projectBySpec(req.data, CHOICE_HINTS[req.skill]);
}

export function projectInvokeSkillHint(skill: string, data: unknown): PromptHint {
  if (Object.prototype.hasOwnProperty.call(INVOKE_SKILL_HINTS, skill)) {
    return projectBySpec(data, INVOKE_SKILL_HINTS[skill]);
  }
  if (VIEW_AS_SKILLS.has(skill)) return projectViewAsHint(data);
  return {};
}
