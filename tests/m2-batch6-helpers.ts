import { AiAgent } from '../src/ai/ai-agent';
import { CardType, Suit } from '../src/engine';
import type { Card, CardCandidate, Player, Room, UseCardAnswer } from '../src/engine';
import { give } from './m2-batch5-helpers';

export {
  activeNames,
  at,
  give,
  ofType,
  scripted,
  silent,
  skillOnce,
  stack,
  table,
  used,
  wear,
} from './m2-batch5-helpers';
export type { Note, Opts } from './m2-batch5-helpers';

/** 主动转化候选（只留某技能的虚拟牌），与 batch4-fix G 组同口径 */
export const onlyVirtual = (room: Room, player: Player, skill: string): CardCandidate[] =>
  room.usableCardsOf(player).filter((candidate) => candidate.card.viewAsSkill === skill);

/** 直接问真实 AiAgent 出牌（不经 playPhase），返回它选的牌与目标或 null */
export const askAi = (player: Player, candidates: readonly CardCandidate[]): Promise<UseCardAnswer | null> =>
  new AiAgent().askForUseCard(player, { candidates: [...candidates] });

export interface CostSpec {
  blackTrick?: string;
  diamondTrick?: string;
  blackSlash?: boolean;
  redTricksSameSuit?: readonly [string, string];
  redTricks?: readonly string[];
  /** 额外塞一张指定花色/牌名的基本牌（用于低值支出对照） */
  extra?: readonly { name: string; suit: Suit; number?: number; type?: CardType }[];
}

/**
 * P4B-01 受控手牌：按规格往 `player` 手里塞牌并返回新牌（用于给 AI 的正收益锦囊/低值牌成本测试）。
 */
export function aiCostPile(room: Room, player: Player, spec: CostSpec): Card[] {
  const out: Card[] = [];
  const add = (name: string, suit: Suit, number: number, type: CardType): void => {
    out.push(give(room, player, name, suit, number, type));
  };
  if (spec.blackTrick) add(spec.blackTrick, Suit.Spade, 3, CardType.Trick);
  if (spec.diamondTrick) add(spec.diamondTrick, Suit.Diamond, 3, CardType.Trick);
  if (spec.blackSlash) add('slash', Suit.Spade, 7, CardType.Basic);
  if (spec.redTricksSameSuit) spec.redTricksSameSuit.forEach((name, i) => add(name, Suit.Heart, 3 + i, CardType.Trick));
  if (spec.redTricks) spec.redTricks.forEach((name, i) => add(name, Suit.Heart, 4 + i, CardType.Trick));
  for (const extra of spec.extra ?? []) add(extra.name, extra.suit, extra.number ?? 5, extra.type ?? CardType.Basic);
  return out;
}
