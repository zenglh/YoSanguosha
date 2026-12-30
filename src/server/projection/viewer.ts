import type { Card, EquipSlot, Player, Role, Room } from '../../engine';
import type {
  CardView,
  EquipSlotKey,
  KingdomKey,
  PhaseKey,
  PlayerView,
  RoleKey,
  SubcardView,
  ViewerState,
} from '../../protocol';

/**
 * 按观察者白名单投影（phase46 v2）：只读权威 Room/Player 当刻状态，输出全新普通对象。
 * 绝不输出 drawPile / rng / AI / 对手手牌 / 虚拟延时保留区 / 引擎引用。
 * v2 只补展示派生值：虚拟牌公开子牌的 `subcardViews`、观察者的 `viewerAttackRange` 与
 * 存活非本人座位的 `distanceFromViewer`（均调引擎既有只读方法，不改变规则/随机流）。
 */

export interface RoomViewSource {
  readonly room: Room;
  /** 真实人类座位（controller 归属） */
  readonly humanSeat: number;
  /** Outbox 追踪的当前回合座位；开局首回合前 / 回合结束后为 null */
  readonly turnSeat: number | null;
}

export type CardResolver = (id: number) => Card | undefined;

const CARD_TYPES = new Set(['basic', 'trick', 'equip']);
const SUITS = new Set(['spade', 'club', 'heart', 'diamond', 'nosuit', 'nosuitRed', 'nosuitBlack']);
const SLOT_ORDER: readonly EquipSlotKey[] = ['weapon', 'armor', 'offensiveHorse', 'defensiveHorse'];
const PHASES = new Set(['roundStart', 'start', 'judge', 'draw', 'play', 'discard', 'finish', 'notActive']);
const ROLES = new Set(['lord', 'loyalist', 'rebel', 'renegade']);
const KINGDOMS = new Set(['wei', 'shu', 'wu', 'qun']);

function sanitizeSuit(suit: unknown): CardView['suit'] {
  return (typeof suit === 'string' && SUITS.has(suit) ? suit : 'nosuit') as CardView['suit'];
}

function sanitizeType(type: unknown): CardView['type'] {
  return (typeof type === 'string' && CARD_TYPES.has(type) ? type : 'basic') as CardView['type'];
}

/** 实体牌面五键（subcardViews 白名单；不含 subcards/viewAsSkill/recast，不可嵌套）。 */
function entityFace(card: Card): SubcardView {
  return {
    id: card.id,
    objectName: card.objectName,
    suit: sanitizeSuit(card.suit),
    number: card.number,
    type: sanitizeType(card.type),
  };
}

/** CardView 只拷白名单键；不保留 Card 引用。传入 resolve 且该牌所有子牌都解析到权威实体时补 `subcardViews`。 */
export function projectCard(card: Card, resolve?: CardResolver): CardView {
  const view: {
    id: number;
    objectName: string;
    suit: CardView['suit'];
    number: number;
    type: CardView['type'];
    subcards?: readonly number[];
    viewAsSkill?: string;
    recast?: boolean;
    subcardViews?: readonly SubcardView[];
  } = {
    id: card.id,
    objectName: card.objectName,
    suit: sanitizeSuit(card.suit),
    number: card.number,
    type: sanitizeType(card.type),
  };
  const subIds = Array.isArray(card.subcards) && card.subcards.length > 0 ? [...card.subcards] : undefined;
  if (subIds) {
    view.subcards = subIds;
    if (resolve) {
      const faces: SubcardView[] = [];
      for (const subId of subIds) {
        const entity = resolve(subId);
        // 只接受权威实体牌（正 id 且与子牌 id 一致）；任何一张解析不到则整组不填，避免半截牌面
        if (!entity || entity.id !== subId || entity.id <= 0) {
          faces.length = 0;
          break;
        }
        faces.push(entityFace(entity));
      }
      if (faces.length === subIds.length) view.subcardViews = faces;
    }
  }
  if (typeof card.viewAsSkill === 'string' && card.viewAsSkill.length > 0) view.viewAsSkill = card.viewAsSkill;
  if (card.recast === true) view.recast = true;
  return view;
}

function projectPlayer(
  player: Player,
  viewerSeat: number,
  humanSeat: number,
  resolve: CardResolver,
  viewer: Player | undefined,
): PlayerView {
  const roleVisible = player.isLord || player.seat === viewerSeat || !player.alive;
  const role: RoleKey | null =
    roleVisible && player.role !== undefined && ROLES.has(player.role) ? (player.role as RoleKey) : null;
  const kingdom: KingdomKey | null =
    player.kingdom !== undefined && KINGDOMS.has(player.kingdom) ? (player.kingdom as KingdomKey) : null;
  const phase: PhaseKey = PHASES.has(player.phase) ? (player.phase as PhaseKey) : 'notActive';
  const equips: { slot: EquipSlotKey; card: CardView }[] = [];
  for (const slot of SLOT_ORDER) {
    const card = player.equips.get(slot as EquipSlot);
    if (card) equips.push({ slot, card: projectCard(card, resolve) });
  }
  const alive = player.alive === true;
  let distanceFromViewer: number | undefined;
  if (viewer && player.seat !== viewer.seat && alive) {
    const distance = viewer.distanceTo(player);
    if (typeof distance === 'number' && Number.isFinite(distance) && distance >= 0) distanceFromViewer = distance;
  }
  const view: PlayerView = {
    seat: player.seat,
    name: player.name,
    controller: player.seat === humanSeat ? 'human' : 'ai',
    generalId: typeof player.generalId === 'string' && player.generalId.length > 0 ? player.generalId : null,
    kingdom,
    hp: player.hp,
    maxHp: player.maxHp,
    alive,
    dying: player.dying === true,
    faceDown: player.faceDown === true,
    chained: player.chained === true,
    phase,
    handCount: Array.isArray(player.hand) ? player.hand.length : 0,
    equips,
    judgeZone: Array.isArray(player.judgeZone) ? player.judgeZone.map((card) => projectCard(card, resolve)) : [],
    buqu: Array.isArray(player.buquCards) ? player.buquCards.map((card) => projectCard(card, resolve)) : [],
    role,
    isLord: player.isLord === true,
    ...(distanceFromViewer !== undefined ? { distanceFromViewer } : {}),
  };
  return view;
}

/** `projectViewer(session, viewerSeat)`：观察者只看到自己的手牌；其他座位只有 handCount。 */
export function projectViewer(source: RoomViewSource, viewerSeat: number): ViewerState {
  const players = [...source.room.players].sort((a, b) => a.seat - b.seat);
  const viewer = players.find((player) => player.seat === viewerSeat);
  const resolve: CardResolver = (id) => source.room.getCard(id);
  const hand = viewer ? viewer.hand.map((card) => projectCard(card, resolve)) : [];
  let viewerAttackRange: number | undefined;
  if (viewer) {
    const range = viewer.attackRange();
    if (typeof range === 'number' && Number.isFinite(range) && range >= 0) viewerAttackRange = range;
  }
  return {
    turnSeat: source.turnSeat,
    players: players.map((player) => projectPlayer(player, viewerSeat, source.humanSeat, resolve, viewer)),
    hand,
    ...(viewerAttackRange !== undefined ? { viewerAttackRange } : {}),
  };
}

const ROLES_ORDER: readonly Role[] = ['lord', 'loyalist', 'rebel', 'renegade'];
export { ROLES_ORDER };
