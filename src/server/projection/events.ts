import { Notify } from '../../engine';
import type { Card, Player, Room } from '../../engine';
import { describeJudge } from '../../shared/judge';
import type {
  CardView,
  GameEvent,
  OutcomeView,
  PhaseKey,
  RoleKey,
  StateChangeMotion,
  SuitKey,
  ViewerState,
} from '../../protocol';
import { projectCard } from './viewer';
import type { CardResolver } from './viewer';

/**
 * 原始 `Notify` → 协议归一 `GameEvent` 的固定路由（protocol-v2 §3）。
 * 只读引擎负载的公开字段并换为白名单 DTO；原始 payload / data / detail 永不上线。
 * 47 个已知通知全部显式列出；未知通知抛错（不伪装成某个既有 motion），增枚举须先升协议。
 */

type Rec = Record<string, unknown>;

function rec(payload: unknown): Rec {
  return typeof payload === 'object' && payload !== null ? (payload as Rec) : {};
}

function seatOf(value: unknown): number | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const seat = (value as { seat?: unknown }).seat;
  return typeof seat === 'number' && Number.isInteger(seat) ? seat : undefined;
}

function cardOf(value: unknown, resolve?: CardResolver): CardView | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const card = value as Partial<Card>;
  if (typeof card.id !== 'number' || typeof card.objectName !== 'string') return undefined;
  if (typeof card.suit !== 'string' || typeof card.number !== 'number' || typeof card.type !== 'string') return undefined;
  return projectCard(card as Card, resolve);
}

const ASK_NOTIFIES: ReadonlySet<string> = new Set<string>([
  Notify.CardAsked,
  Notify.UseCardAsked,
  Notify.DiscardAsked,
  Notify.SelectCardsAsked,
  Notify.ChoiceAsked,
  Notify.PlayerChosenAsked,
  Notify.PlayersChosenAsked,
  Notify.SkillInvokeAsked,
  Notify.CardChosenAsked,
  Notify.GuanxingAsked,
]);

const PHASES = new Set(['roundStart', 'start', 'judge', 'draw', 'play', 'discard', 'finish', 'notActive']);
const SUITS = new Set(['spade', 'club', 'heart', 'diamond', 'nosuit', 'nosuitRed', 'nosuitBlack']);
const ROLES = new Set(['lord', 'loyalist', 'rebel', 'renegade']);

export function isAskNotify(type: Notify): boolean {
  return ASK_NOTIFIES.has(type);
}

export interface NotifyRoute {
  /** 归一后的事件 kind；null = 不产生展示事件（询问/AI 思考/终局由 Outbox 处理） */
  readonly kind: GameEvent['kind'] | null;
  /** 仅 `state-changed` 路由：固定 motion（cardsObtained 的 amazing_grace 由负载改为 grace-distribution） */
  readonly motion?: StateChangeMotion;
}

const motion = (each: StateChangeMotion): NotifyRoute => ({ kind: 'state-changed', motion: each });

/** 47 个 Notify 的穷举路由表（编译期 Record<Notify,…> + 运行时测试双重锁定）。 */
export const NOTIFY_ROUTES: Readonly<Record<Notify, NotifyRoute>> = {
  [Notify.GameStart]: { kind: 'game-started' },
  [Notify.GameOver]: { kind: null },
  [Notify.TurnStart]: { kind: 'turn-started' },
  [Notify.TurnEnd]: { kind: 'turn-ended' },
  [Notify.PhaseChanged]: { kind: 'phase-changed' },
  [Notify.PhaseSkipped]: { kind: 'phase-changed' },
  [Notify.CardsDrawn]: motion('cards-drawn'),
  [Notify.CardUsed]: { kind: 'card-used' },
  [Notify.CardAsked]: { kind: null },
  [Notify.CardChosenAsked]: { kind: null },
  [Notify.UseCardAsked]: { kind: null },
  [Notify.CardResponded]: { kind: 'card-responded' },
  [Notify.CardDeclined]: motion('card-declined'),
  [Notify.UseCardDeclined]: motion('use-card-declined'),
  [Notify.DiscardAsked]: { kind: null },
  [Notify.SelectCardsAsked]: { kind: null },
  [Notify.ChoiceAsked]: { kind: null },
  [Notify.ChoiceMade]: motion('choice-made'),
  [Notify.PlayerChosenAsked]: { kind: null },
  [Notify.PlayersChosenAsked]: { kind: null },
  [Notify.SkillInvokeAsked]: { kind: null },
  [Notify.SkillUsed]: { kind: 'skill-used' },
  [Notify.SkillDeclined]: motion('skill-declined'),
  [Notify.CardsDiscarded]: motion('cards-discarded'),
  [Notify.DamageTaken]: { kind: 'damage' },
  [Notify.DamagePrevented]: { kind: 'damage-prevented' },
  [Notify.HpRecovered]: { kind: 'hp-recovered' },
  [Notify.HpLost]: { kind: 'hp-lost' },
  [Notify.DyingEntered]: { kind: 'dying-entered' },
  [Notify.DyingResolved]: { kind: 'dying-resolved' },
  [Notify.JudgeFinished]: { kind: 'judge-finished' },
  [Notify.Nullified]: motion('nullified'),
  [Notify.Pindian]: { kind: 'pindian' },
  [Notify.CardsObtained]: motion('cards-obtained'),
  [Notify.CardsRevealed]: { kind: 'cards-revealed' },
  [Notify.PoolLeftover]: motion('grace-distribution'),
  [Notify.AmazingGracePicked]: { kind: 'grace-picked' },
  [Notify.AmazingGraceFinished]: { kind: 'grace-finished' },
  [Notify.EquipChanged]: motion('equip-changed'),
  [Notify.DelayedTrickPlaced]: motion('delayed-trick-placed'),
  [Notify.DelayedTrickMoved]: motion('delayed-trick-moved'),
  [Notify.DelayedTrickCleared]: motion('delayed-trick-cleared'),
  [Notify.AiThinking]: { kind: null },
  [Notify.TurnedOver]: { kind: 'turned-over' },
  [Notify.Chained]: { kind: 'chained' },
  [Notify.GuanxingAsked]: { kind: null },
  [Notify.Died]: { kind: 'died' },
};

function optString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

/** 事件里虚拟牌的公开子牌：优先负载自带的公开 `subcards` 实体，其次权威 Room 回查。 */
function resolverFor(p: Rec, resolve?: CardResolver): CardResolver | undefined {
  const supplied = new Map<number, Card>();
  if (Array.isArray(p.subcards)) {
    for (const each of p.subcards) {
      if (typeof each === 'object' && each !== null) {
        const card = each as Partial<Card>;
        if (typeof card.id === 'number') supplied.set(card.id, each as Card);
      }
    }
  }
  if (supplied.size === 0) return resolve;
  return (id: number) => supplied.get(id) ?? resolve?.(id);
}

/**
 * 归一事件；`GameStart` 给 `game-started`。`GameOver`、询问与 `AiThinking` 返回 null（由 Outbox 另行处理/丢弃）。
 * 负载畸形时不伪造无 motion 的 state-changed：返回 null（日志仍按原口径独立生成）。
 */
export function normalizeGameEvent(type: Notify, payload: unknown, state: ViewerState, resolve?: CardResolver): GameEvent | null {
  const route = (NOTIFY_ROUTES as Readonly<Record<string, NotifyRoute | undefined>>)[type];
  if (!route) throw new Error(`normalizeGameEvent: unhandled Notify "${String(type)}" — add routing and bump protocol if needed`);
  if (route.kind === null) return null;
  const p = rec(payload);
  if (route.kind === 'state-changed') {
    const fixed = route.motion ?? 'cards-obtained';
    const actual: StateChangeMotion =
      type === Notify.CardsObtained && p.skill === 'amazing_grace' ? 'grace-distribution' : fixed;
    return { kind: 'state-changed', motion: actual, state };
  }
  const resolveCard = resolverFor(p, resolve);
  switch (type) {
    case Notify.GameStart:
      return { kind: 'game-started', state };
    case Notify.TurnStart: {
      const seat = seatOf(p.player);
      if (seat === undefined) return null;
      const event: { kind: 'turn-started'; seat: number; extra: boolean; turn?: number; state: ViewerState } = {
        kind: 'turn-started',
        seat,
        extra: p.extra === true,
        state,
      };
      if (typeof p.turn === 'number' && Number.isInteger(p.turn) && p.turn >= 0) event.turn = p.turn;
      return event;
    }
    case Notify.TurnEnd: {
      const seat = seatOf(p.player);
      if (seat === undefined) return null;
      return { kind: 'turn-ended', seat, extra: p.extra === true, state };
    }
    case Notify.PhaseChanged:
    case Notify.PhaseSkipped: {
      const seat = seatOf(p.player);
      if (seat === undefined) return null;
      const phase = (typeof p.phase === 'string' && PHASES.has(p.phase) ? p.phase : 'notActive') as PhaseKey;
      return { kind: 'phase-changed', seat, phase, skipped: type === Notify.PhaseSkipped, state };
    }
    case Notify.CardsRevealed: {
      if (!Array.isArray(p.cards)) return null;
      const cards: CardView[] = [];
      for (const each of p.cards) {
        const view = cardOf(each, resolveCard);
        if (!view) return null;
        cards.push(view);
      }
      const event: { kind: 'cards-revealed'; cards: readonly CardView[]; bySeat?: number; reason?: string; state: ViewerState } = {
        kind: 'cards-revealed',
        cards,
        state,
      };
      const bySeat = seatOf(p.by);
      if (bySeat !== undefined) event.bySeat = bySeat;
      const reason = optString(p.reason);
      if (reason !== undefined) event.reason = reason;
      return event;
    }
    case Notify.AmazingGracePicked: {
      const seat = seatOf(p.player);
      const card = cardOf(p.card, resolveCard);
      if (seat === undefined || !card) return null;
      return { kind: 'grace-picked', seat, card, state };
    }
    case Notify.AmazingGraceFinished:
      return { kind: 'grace-finished', state };
    case Notify.CardUsed: {
      const seat = seatOf(p.player);
      const card = cardOf(p.card, resolveCard);
      if (seat === undefined || !card) return null;
      const targets = Array.isArray(p.targets) ? p.targets : [];
      const targetSeats: number[] = [];
      for (const each of targets) {
        const targetSeat = seatOf(each);
        if (targetSeat === undefined) return null;
        targetSeats.push(targetSeat);
      }
      return { kind: 'card-used', seat, card, targetSeats, state };
    }
    case Notify.CardResponded: {
      const seat = seatOf(p.player);
      const card = cardOf(p.card, resolveCard);
      if (seat === undefined || !card) return null;
      const event: { kind: 'card-responded'; seat: number; card: CardView; fromSeat?: number; state: ViewerState } = {
        kind: 'card-responded',
        seat,
        card,
        state,
      };
      const fromSeat = seatOf(p.from);
      if (fromSeat !== undefined) event.fromSeat = fromSeat;
      return event;
    }
    case Notify.DamageTaken: {
      const seat = seatOf(p.to);
      if (seat === undefined) return null;
      const amount = typeof p.amount === 'number' && Number.isFinite(p.amount) ? p.amount : 1;
      const event: { kind: 'damage'; seat: number; amount: number; fromSeat?: number; card?: CardView; state: ViewerState } = {
        kind: 'damage',
        seat,
        amount,
        state,
      };
      const fromSeat = seatOf(p.from);
      if (fromSeat !== undefined) event.fromSeat = fromSeat;
      const card = cardOf(p.card, resolveCard);
      if (card) event.card = card;
      return event;
    }
    case Notify.DamagePrevented: {
      const seat = seatOf(p.to);
      if (seat === undefined) return null;
      return { kind: 'damage-prevented', seat, state };
    }
    case Notify.HpRecovered: {
      const seat = seatOf(p.player);
      if (seat === undefined) return null;
      const amount = typeof p.amount === 'number' && Number.isFinite(p.amount) ? p.amount : 1;
      return { kind: 'hp-recovered', seat, amount, state };
    }
    case Notify.HpLost: {
      const seat = seatOf(p.player);
      if (seat === undefined) return null;
      const amount = typeof p.amount === 'number' && Number.isFinite(p.amount) ? p.amount : 1;
      return { kind: 'hp-lost', seat, amount, state };
    }
    case Notify.DyingEntered:
    case Notify.DyingResolved: {
      const seat = seatOf(p.who);
      if (seat === undefined) return null;
      return { kind: type === Notify.DyingEntered ? 'dying-entered' : 'dying-resolved', seat, state };
    }
    case Notify.JudgeFinished: {
      const seat = seatOf(p.who);
      const card = cardOf(p.card, resolveCard);
      if (seat === undefined || !card) return null;
      const good = p.good === true;
      const reason = optString(p.reason);
      const pattern = optString(p.pattern);
      const effectiveSuit =
        typeof p.effectiveSuit === 'string' && SUITS.has(p.effectiveSuit) ? (p.effectiveSuit as SuitKey) : undefined;
      // 与 shared/log 的判定行同一函数、逐字同结论（不含「谁 判定：」前缀）
      const verdict = describeJudge({
        who: p.who as Player | undefined,
        pattern: pattern ?? '',
        good,
        reason: reason ?? '',
        card: card as Card,
        ...(effectiveSuit !== undefined ? { effectiveSuit } : {}),
      });
      const event: {
        kind: 'judge-finished';
        seat: number;
        card: CardView;
        good: boolean;
        verdict: string;
        reason?: string;
        pattern?: string;
        effectiveSuit?: SuitKey;
        state: ViewerState;
      } = { kind: 'judge-finished', seat, card, good, verdict, state };
      if (reason !== undefined) event.reason = reason;
      if (pattern !== undefined) event.pattern = pattern;
      if (effectiveSuit !== undefined) event.effectiveSuit = effectiveSuit;
      return event;
    }
    case Notify.Died: {
      const seat = seatOf(p.player);
      if (seat === undefined) return null;
      return { kind: 'died', seat, state };
    }
    case Notify.TurnedOver: {
      const seat = seatOf(p.player);
      if (seat === undefined) return null;
      return { kind: 'turned-over', seat, faceDown: p.faceDown === true, state };
    }
    case Notify.Chained: {
      const seat = seatOf(p.player);
      if (seat === undefined) return null;
      const event: { kind: 'chained'; seat: number; chained: boolean; reason?: string; state: ViewerState } = {
        kind: 'chained',
        seat,
        chained: p.chained === true,
        state,
      };
      const reason = optString(p.reason);
      if (reason !== undefined) event.reason = reason;
      return event;
    }
    case Notify.SkillUsed: {
      const seat = seatOf(p.player);
      if (seat === undefined || typeof p.skill !== 'string' || p.skill.length === 0) return null;
      // SkillUsed.detail 永不下发，只由日志 / state 表达结果
      return { kind: 'skill-used', seat, skill: p.skill, state };
    }
    case Notify.Pindian: {
      const initiatorSeat = seatOf(p.from);
      const targetSeat = seatOf(p.to);
      const initiatorCard = cardOf(p.fromCard, resolveCard);
      const targetCard = cardOf(p.toCard, resolveCard);
      if (initiatorSeat === undefined || targetSeat === undefined || !initiatorCard || !targetCard) return null;
      const skill = typeof p.skill === 'string' ? p.skill : '';
      return {
        kind: 'pindian',
        skill,
        initiatorSeat,
        targetSeat,
        initiatorCard,
        targetCard,
        winnerSeat: p.success === true ? initiatorSeat : targetSeat,
        state,
      };
    }
    default:
      throw new Error(`normalizeGameEvent: no builder for Notify "${String(type)}"`);
  }
}

/** 终局结果：直接从权威 winners 与全部真实 role 构造，不靠客户端猜。 */
export function buildOutcome(payload: unknown, room: Room): OutcomeView {
  const p = rec(payload);
  const winners = Array.isArray(p.winners) ? p.winners : [];
  const winnerSeats: number[] = [];
  for (const each of winners) {
    const seat = seatOf(each);
    if (seat !== undefined && !winnerSeats.includes(seat)) winnerSeats.push(seat);
  }
  const revealedRoles: { seat: number; role: RoleKey }[] = [];
  for (const player of [...room.players].sort((a, b) => a.seat - b.seat)) {
    const role = typeof player.role === 'string' && ROLES.has(player.role) ? (player.role as RoleKey) : 'rebel';
    revealedRoles.push({ seat: player.seat, role });
  }
  const outcome: { winnerSeats: number[]; revealedRoles: { seat: number; role: RoleKey }[]; turn?: number } = {
    winnerSeats,
    revealedRoles,
  };
  if (typeof p.turn === 'number' && Number.isInteger(p.turn) && p.turn >= 0) outcome.turn = p.turn;
  return outcome;
}
