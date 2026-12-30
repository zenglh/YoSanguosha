import type { Card, EquipSlot, Player, Role, Room } from '../../engine';
import type { CardView, EquipSlotKey, KingdomKey, PhaseKey, PlayerView, RoleKey, ViewerState } from '../../protocol';

/**
 * 按观察者白名单投影（phase45）：只读权威 Room/Player 当刻状态，输出全新普通对象。
 * 绝不输出 drawPile / rng / AI / 对手手牌 / 虚拟延时保留区 / 引擎引用。
 */

export interface RoomViewSource {
  readonly room: Room;
  /** 真实人类座位（controller 归属） */
  readonly humanSeat: number;
  /** Outbox 追踪的当前回合座位；开局首回合前 / 回合结束后为 null */
  readonly turnSeat: number | null;
}

const CARD_TYPES = new Set(['basic', 'trick', 'equip']);
const SUITS = new Set(['spade', 'club', 'heart', 'diamond', 'nosuit', 'nosuitRed', 'nosuitBlack']);
const SLOT_ORDER: readonly EquipSlotKey[] = ['weapon', 'armor', 'offensiveHorse', 'defensiveHorse'];
const PHASES = new Set(['roundStart', 'start', 'judge', 'draw', 'play', 'discard', 'finish', 'notActive']);
const ROLES = new Set(['lord', 'loyalist', 'rebel', 'renegade']);
const KINGDOMS = new Set(['wei', 'shu', 'wu', 'qun']);

/** CardView 只拷白名单八键；不保留 Card 引用。 */
export function projectCard(card: Card): CardView {
  const view: {
    id: number;
    objectName: string;
    suit: CardView['suit'];
    number: number;
    type: CardView['type'];
    subcards?: readonly number[];
    viewAsSkill?: string;
    recast?: boolean;
  } = {
    id: card.id,
    objectName: card.objectName,
    suit: (SUITS.has(card.suit) ? card.suit : 'nosuit') as CardView['suit'],
    number: card.number,
    type: (CARD_TYPES.has(card.type) ? card.type : 'basic') as CardView['type'],
  };
  if (Array.isArray(card.subcards) && card.subcards.length > 0) view.subcards = [...card.subcards];
  if (typeof card.viewAsSkill === 'string' && card.viewAsSkill.length > 0) view.viewAsSkill = card.viewAsSkill;
  if (card.recast === true) view.recast = true;
  return view;
}

function projectPlayer(player: Player, viewerSeat: number, humanSeat: number): PlayerView {
  const roleVisible = player.isLord || player.seat === viewerSeat || !player.alive;
  const role: RoleKey | null =
    roleVisible && player.role !== undefined && ROLES.has(player.role) ? (player.role as RoleKey) : null;
  const kingdom: KingdomKey | null =
    player.kingdom !== undefined && KINGDOMS.has(player.kingdom) ? (player.kingdom as KingdomKey) : null;
  const phase: PhaseKey = PHASES.has(player.phase) ? (player.phase as PhaseKey) : 'notActive';
  const equips: { slot: EquipSlotKey; card: CardView }[] = [];
  for (const slot of SLOT_ORDER) {
    const card = player.equips.get(slot as EquipSlot);
    if (card) equips.push({ slot, card: projectCard(card) });
  }
  return {
    seat: player.seat,
    name: player.name,
    controller: player.seat === humanSeat ? 'human' : 'ai',
    generalId: typeof player.generalId === 'string' && player.generalId.length > 0 ? player.generalId : null,
    kingdom,
    hp: player.hp,
    maxHp: player.maxHp,
    alive: player.alive === true,
    dying: player.dying === true,
    faceDown: player.faceDown === true,
    chained: player.chained === true,
    phase,
    handCount: Array.isArray(player.hand) ? player.hand.length : 0,
    equips,
    judgeZone: Array.isArray(player.judgeZone) ? player.judgeZone.map((card) => projectCard(card)) : [],
    buqu: Array.isArray(player.buquCards) ? player.buquCards.map((card) => projectCard(card)) : [],
    role,
    isLord: player.isLord === true,
  };
}

/** `projectViewer(session, viewerSeat)`：观察者只看到自己的手牌；其他座位只有 handCount。 */
export function projectViewer(source: RoomViewSource, viewerSeat: number): ViewerState {
  const players = [...source.room.players].sort((a, b) => a.seat - b.seat);
  const viewer = players.find((player) => player.seat === viewerSeat);
  const hand = viewer ? viewer.hand.map((card) => projectCard(card)) : [];
  return {
    turnSeat: source.turnSeat,
    players: players.map((player) => projectPlayer(player, viewerSeat, source.humanSeat)),
    hand,
  };
}

const ROLES_ORDER: readonly Role[] = ['lord', 'loyalist', 'rebel', 'renegade'];
export { ROLES_ORDER };
