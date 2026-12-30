import { Notify } from '../../engine';
import type { Card, Room } from '../../engine';
import type { CardView, GameEvent, OutcomeView, PhaseKey, RoleKey, SuitKey, ViewerState } from '../../protocol';
import { projectCard } from './viewer';

/**
 * 原始 `Notify` → 协议归一 `GameEvent` 的固定路由（protocol-v1 §6）。
 * 只读引擎负载的公开字段并换为白名单 DTO；原始 payload / data / detail 永不上线。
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

function cardOf(value: unknown): CardView | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const card = value as Partial<Card>;
  if (typeof card.id !== 'number' || typeof card.objectName !== 'string') return undefined;
  if (typeof card.suit !== 'string' || typeof card.number !== 'number' || typeof card.type !== 'string') return undefined;
  return projectCard(card as Card);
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

function optString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

/**
 * 归一事件；`GameStart` 给 `game-started`。`GameOver`、询问与 `AiThinking` 返回 null（由 Outbox 另行处理/丢弃）。
 */
export function normalizeGameEvent(type: Notify, payload: unknown, state: ViewerState): GameEvent | null {
  if (ASK_NOTIFIES.has(type)) return null;
  const p = rec(payload);
  switch (type) {
    case Notify.GameStart:
      return { kind: 'game-started', state };
    case Notify.GameOver:
    case Notify.AiThinking:
      return null;
    case Notify.TurnStart: {
      const seat = seatOf(p.player);
      if (seat === undefined) return { kind: 'state-changed', state };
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
      if (seat === undefined) return { kind: 'state-changed', state };
      return { kind: 'turn-ended', seat, extra: p.extra === true, state };
    }
    case Notify.PhaseChanged:
    case Notify.PhaseSkipped: {
      const seat = seatOf(p.player);
      if (seat === undefined) return { kind: 'state-changed', state };
      const phase = (typeof p.phase === 'string' && PHASES.has(p.phase) ? p.phase : 'notActive') as PhaseKey;
      return { kind: 'phase-changed', seat, phase, skipped: type === Notify.PhaseSkipped, state };
    }
    case Notify.CardsRevealed: {
      if (!Array.isArray(p.cards)) return { kind: 'state-changed', state };
      const cards: CardView[] = [];
      for (const each of p.cards) {
        const view = cardOf(each);
        if (!view) return { kind: 'state-changed', state };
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
      const card = cardOf(p.card);
      if (seat === undefined || !card) return { kind: 'state-changed', state };
      return { kind: 'grace-picked', seat, card, state };
    }
    case Notify.AmazingGraceFinished:
      return { kind: 'grace-finished', state };
    case Notify.CardUsed: {
      const seat = seatOf(p.player);
      const card = cardOf(p.card);
      if (seat === undefined || !card) return { kind: 'state-changed', state };
      const targets = Array.isArray(p.targets) ? p.targets : [];
      const targetSeats: number[] = [];
      for (const each of targets) {
        const targetSeat = seatOf(each);
        if (targetSeat === undefined) return { kind: 'state-changed', state };
        targetSeats.push(targetSeat);
      }
      return { kind: 'card-used', seat, card, targetSeats, state };
    }
    case Notify.CardResponded: {
      const seat = seatOf(p.player);
      const card = cardOf(p.card);
      if (seat === undefined || !card) return { kind: 'state-changed', state };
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
      if (seat === undefined) return { kind: 'state-changed', state };
      const amount = typeof p.amount === 'number' && Number.isFinite(p.amount) ? p.amount : 1;
      const event: { kind: 'damage'; seat: number; amount: number; fromSeat?: number; card?: CardView; state: ViewerState } = {
        kind: 'damage',
        seat,
        amount,
        state,
      };
      const fromSeat = seatOf(p.from);
      if (fromSeat !== undefined) event.fromSeat = fromSeat;
      const card = cardOf(p.card);
      if (card) event.card = card;
      return event;
    }
    case Notify.DamagePrevented: {
      const seat = seatOf(p.to);
      if (seat === undefined) return { kind: 'state-changed', state };
      return { kind: 'damage-prevented', seat, state };
    }
    case Notify.HpRecovered: {
      const seat = seatOf(p.player);
      if (seat === undefined) return { kind: 'state-changed', state };
      const amount = typeof p.amount === 'number' && Number.isFinite(p.amount) ? p.amount : 1;
      return { kind: 'hp-recovered', seat, amount, state };
    }
    case Notify.HpLost: {
      const seat = seatOf(p.player);
      if (seat === undefined) return { kind: 'state-changed', state };
      const amount = typeof p.amount === 'number' && Number.isFinite(p.amount) ? p.amount : 1;
      return { kind: 'hp-lost', seat, amount, state };
    }
    case Notify.DyingEntered:
    case Notify.DyingResolved: {
      const seat = seatOf(p.who);
      if (seat === undefined) return { kind: 'state-changed', state };
      return { kind: type === Notify.DyingEntered ? 'dying-entered' : 'dying-resolved', seat, state };
    }
    case Notify.JudgeFinished: {
      const seat = seatOf(p.who);
      const card = cardOf(p.card);
      if (seat === undefined || !card) return { kind: 'state-changed', state };
      const event: {
        kind: 'judge-finished';
        seat: number;
        card: CardView;
        good: boolean;
        reason?: string;
        pattern?: string;
        effectiveSuit?: SuitKey;
        state: ViewerState;
      } = { kind: 'judge-finished', seat, card, good: p.good === true, state };
      const reason = optString(p.reason);
      if (reason !== undefined) event.reason = reason;
      const pattern = optString(p.pattern);
      if (pattern !== undefined) event.pattern = pattern;
      if (typeof p.effectiveSuit === 'string' && SUITS.has(p.effectiveSuit)) event.effectiveSuit = p.effectiveSuit as SuitKey;
      return event;
    }
    case Notify.Died: {
      const seat = seatOf(p.player);
      if (seat === undefined) return { kind: 'state-changed', state };
      return { kind: 'died', seat, state };
    }
    case Notify.TurnedOver: {
      const seat = seatOf(p.player);
      if (seat === undefined) return { kind: 'state-changed', state };
      return { kind: 'turned-over', seat, faceDown: p.faceDown === true, state };
    }
    case Notify.Chained: {
      const seat = seatOf(p.player);
      if (seat === undefined) return { kind: 'state-changed', state };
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
      if (seat === undefined || typeof p.skill !== 'string' || p.skill.length === 0) {
        return { kind: 'state-changed', state };
      }
      // SkillUsed.detail 永不下发，只由日志 / state 表达结果
      return { kind: 'skill-used', seat, skill: p.skill, state };
    }
    case Notify.Pindian: {
      const initiatorSeat = seatOf(p.from);
      const targetSeat = seatOf(p.to);
      const initiatorCard = cardOf(p.fromCard);
      const targetCard = cardOf(p.toCard);
      if (initiatorSeat === undefined || targetSeat === undefined || !initiatorCard || !targetCard) {
        return { kind: 'state-changed', state };
      }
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
      return { kind: 'state-changed', state };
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
