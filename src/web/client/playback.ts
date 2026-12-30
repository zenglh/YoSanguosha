import type { CardView, GameEvent, LogEntry, SubcardView, ViewerState } from '../../protocol';
import { cardLabel } from '../../shared/names';

/**
 * 旧 makePresenter 的反馈态 → phase46 B 纯 reducer（不碰 DOM / 计时权威 / engine / raw Notify）。
 * 输入协议 v2 `GameEvent`（+ 可选随后到达的日志文本用于旧 ANNOUNCE 字幕），只产出 Table 的
 * feed / arrows / aimed / subtitle / effect / verdict 等展示模型；停留与清除瞬态由 replay 驱动。
 */

export interface PlayedTarget {
  readonly seat: number;
  readonly name: string;
}

/** 中央出牌展示区的一张牌：座位/名字 + protocol CardView（子牌用 subcardViews，不读 Room） */
export interface PlayedView {
  readonly seq: number;
  readonly kind: 'use' | 'respond';
  readonly fromSeat: number;
  readonly fromName: string;
  readonly card: CardView;
  readonly targets: readonly PlayedTarget[];
  /** 虚拟牌的展示用实体子牌牌面（无则 undefined） */
  readonly subcards?: readonly SubcardView[];
}

export interface EffectView {
  readonly kind: 'damage' | 'judge' | 'heal';
  /** 伤害/回复飘字挂哪个座位；判定画在中央 */
  readonly seat: number;
  readonly text: string;
  readonly judge?: { readonly card: CardView | undefined };
}

export interface ArrowView {
  readonly from: number;
  readonly to: number;
}

export interface PlaybackState {
  readonly turnSeat?: number;
  readonly feed: readonly PlayedView[];
  readonly feedSeq: number;
  readonly subtitle: string;
  readonly arrows: readonly ArrowView[];
  /** 刚被打中/被指定的座位（短高亮） */
  readonly aimed: ReadonlySet<number>;
  readonly effect?: EffectView;
  /** 最近一次 ANNOUNCE 字幕（日志最后一条脱敏文本） */
  readonly lastAnnouncement?: string;
  /** 当前事件是否允许随后到达的日志更新中央字幕（旧 ANNOUNCE 集合） */
  readonly announceEligible: boolean;
}

export function createPlaybackState(): PlaybackState {
  return { feed: [], feedSeq: 0, subtitle: '', arrows: [], aimed: new Set(), announceEligible: false };
}

export function playerNameOf(state: ViewerState, seat: number): string {
  return state.players.find((each) => each.seat === seat)?.name ?? `座位${seat}`;
}

/** 「谁对谁」：目标里的自己省掉；只剩自己只写名字（旧 request.ts describeUse 同语义） */
export function describeUse(
  from: { readonly seat: number; readonly name: string },
  targets: readonly { readonly seat: number; readonly name: string }[],
): string {
  const others = targets.filter((each) => each.seat !== from.seat);
  if (!others.length) return from.name;
  return `${from.name} 对 ${others.map((each) => each.name).join('、')}`;
}

function subcardsOf(card: CardView): readonly SubcardView[] | undefined {
  return card.subcardViews && card.subcardViews.length > 0 ? card.subcardViews : undefined;
}

function isAnnounceEligible(event: GameEvent): boolean {
  switch (event.kind) {
    case 'skill-used':
    case 'hp-recovered':
    case 'dying-entered':
    case 'dying-resolved':
      return true;
    case 'state-changed':
      switch (event.motion) {
        case 'cards-drawn':
        case 'cards-discarded':
        case 'cards-obtained':
        case 'grace-distribution':
        case 'equip-changed':
        case 'delayed-trick-placed':
        case 'delayed-trick-cleared':
        case 'nullified':
          return true;
        default:
          return false;
      }
    default:
      return false;
  }
}

/** 事件 → 新反馈态（纯函数）。不 await、不计时；瞬态清理见 transientKindFor/clearTransient。 */
export function reducePlayback(state: PlaybackState, event: GameEvent): PlaybackState {
  const announceEligible = isAnnounceEligible(event);
  const base: PlaybackState = { ...state, announceEligible };
  switch (event.kind) {
    case 'turn-started': {
      const name = playerNameOf(event.state, event.seat);
      return {
        ...base,
        turnSeat: event.seat,
        feed: [],
        subtitle: event.extra === true ? `${name} 的额外回合` : `${name} 的回合`,
        arrows: [],
        aimed: new Set(),
      };
    }
    case 'turn-ended':
      return { ...base, turnSeat: undefined };
    case 'chained': {
      const name = playerNameOf(event.state, event.seat);
      const subtitle =
        event.chained === true
          ? `${name} 被横置（铁索连环）`
          : event.reason === 'niepan'
            ? `${name} 涅槃重置武将牌，解除横置`
            : `${name} 被重置（铁索连环）`;
      return { ...base, subtitle };
    }
    case 'turned-over': {
      const name = playerNameOf(event.state, event.seat);
      const subtitle = event.faceDown === true ? `${name} 的武将牌翻至背面` : `${name} 的武将牌翻回正面`;
      return { ...base, subtitle };
    }
    case 'card-used': {
      const fromName = playerNameOf(event.state, event.seat);
      const targets: PlayedTarget[] = event.targetSeats.map((seat) => ({ seat, name: playerNameOf(event.state, seat) }));
      const subcards = subcardsOf(event.card);
      const entry: PlayedView = {
        seq: state.feedSeq + 1,
        kind: 'use',
        fromSeat: event.seat,
        fromName,
        card: event.card,
        targets,
        ...(subcards ? { subcards } : {}),
      };
      return {
        ...base,
        feedSeq: entry.seq,
        feed: [entry],
        arrows: targets.map((each) => ({ from: event.seat, to: each.seat })),
        subtitle: `${describeUse({ seat: event.seat, name: fromName }, targets)} 使用了${cardLabel(event.card)}`,
        aimed: new Set(targets.map((each) => each.seat)),
      };
    }
    case 'card-responded': {
      const fromName = playerNameOf(event.state, event.seat);
      const targets: PlayedTarget[] = event.fromSeat !== undefined
        ? [{ seat: event.fromSeat, name: playerNameOf(event.state, event.fromSeat) }]
        : [];
      const subcards = subcardsOf(event.card);
      const entry: PlayedView = {
        seq: state.feedSeq + 1,
        kind: 'respond',
        fromSeat: event.seat,
        fromName,
        card: event.card,
        targets,
        ...(subcards ? { subcards } : {}),
      };
      const main = state.feed[0]?.kind === 'use' ? state.feed[0] : undefined;
      return {
        ...base,
        feedSeq: entry.seq,
        feed: main ? [main, entry] : [entry],
        subtitle: `${fromName} 打出了${cardLabel(event.card)}`,
        arrows: event.fromSeat !== undefined ? [{ from: event.seat, to: event.fromSeat }] : [],
      };
    }
    case 'damage':
      return { ...base, effect: { kind: 'damage', seat: event.seat, text: `-${event.amount}` } };
    case 'hp-lost':
      return { ...base, effect: { kind: 'damage', seat: event.seat, text: `-${event.amount}` } };
    case 'hp-recovered':
      return { ...base, effect: { kind: 'heal', seat: event.seat, text: `+${event.amount}` } };
    case 'judge-finished': {
      const name = playerNameOf(event.state, event.seat);
      return {
        ...base,
        effect: { kind: 'judge', seat: event.seat, text: `${name} 判定：${event.verdict}`, judge: { card: event.card } },
      };
    }
    case 'died': {
      const name = playerNameOf(event.state, event.seat);
      return { ...base, subtitle: `${name} 阵亡` };
    }
    default:
      return base;
  }
}

/**
 * 日志帧到达（event 之后）：旧 ANNOUNCE 通知的日志文本更新中央字幕。
 * 非 ANNOUNCE 事件/空 entries 不改字幕；返回新状态（不变时返回原对象可由调用方比较）。
 */
export function applyPlaybackLog(state: PlaybackState, entries: readonly LogEntry[]): PlaybackState {
  if (!state.announceEligible) return state;
  // 每个非询问通知恰好紧跟一个 log 帧：消费一次后，后续真正的独立 log 不再当作该事件字幕
  if (entries.length === 0) return { ...state, announceEligible: false };
  const last = entries[entries.length - 1]!;
  return { ...state, subtitle: last.text, lastAnnouncement: last.text, announceEligible: false };
}

export type TransientKind = 'aim' | 'effect';

/** 该事件停留结束时要清掉的瞬态（旧 makePresenter sleep 后的清理） */
export function transientKindFor(event: Pick<GameEvent, 'kind'>): TransientKind | undefined {
  switch (event.kind) {
    case 'card-used':
    case 'card-responded':
      return 'aim';
    case 'damage':
    case 'hp-lost':
    case 'hp-recovered':
    case 'judge-finished':
      return 'effect';
    default:
      return undefined;
  }
}

/** 清掉指定瞬态（箭头/瞄准 或 飘字/判定浮层）；其它字段不动 */
export function clearTransient(state: PlaybackState, kind: TransientKind | undefined): PlaybackState {
  if (kind === 'aim') {
    if (state.arrows.length === 0 && state.aimed.size === 0) return state;
    return { ...state, arrows: [], aimed: new Set() };
  }
  if (kind === 'effect') {
    if (state.effect === undefined) return state;
    return { ...state, effect: undefined };
  }
  return state;
}
