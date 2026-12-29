import { Notify } from '../engine';
import type { Card, Player } from '../engine';
import type { UiRequest } from './request';

/**
 * 五谷丰登公共展示状态（phase42，纯函数，不碰 DOM）。
 *
 * 引擎按 owner 口径把「选中」与「入手」拆开：`CardsRevealed` 一次给全部 N 张；
 * `AmazingGracePicked` 只记谁选走了哪张（牌仍在五谷区，不进手牌）；
 * 全员选完由引擎统一发放并 `AmazingGraceFinished` 清场。这里只投影界面状态。
 */
export interface GraceState {
  /** 本次五谷亮出的全部牌，按牌堆顶亮出顺序（含后来无人取的余牌） */
  readonly cards: readonly Card[];
  /** 已被选走的牌 id → 选者；同一张只会被选一次 */
  readonly taken: ReadonlyMap<number, Player>;
}

/** 一张牌的展示状态：已被谁选走 / 现在能否点（仅轮到人类选时未选的剩余牌为真） */
export interface GraceCardView {
  readonly card: Card;
  readonly takenBy?: Player;
  readonly selectable: boolean;
}

/** TableView 的五谷区：显示全部亮牌，已选留原位并标人 */
export interface GraceView {
  readonly cards: readonly GraceCardView[];
}

/** 是否为「五谷丰登选一张亮牌」的询问（不是询问的或别的选牌一律 false） */
export function isAmazingGraceRequest(
  request: UiRequest | undefined,
): request is Extract<UiRequest, { kind: 'card-chosen' }> {
  return request?.kind === 'card-chosen' && request.req.reason === 'amazing_grace';
}

export function createGraceState(cards: readonly Card[]): GraceState {
  return { cards: [...cards], taken: new Map() };
}

/** 记一次选择（公开）。幂等：同一张再次记同一人不变；已记他人/不在亮牌里的卡不生效。 */
export function markGracePicked(state: GraceState | undefined, player: Player, card: Card): GraceState | undefined {
  if (!state || !state.cards.some((each) => each.id === card.id)) return state;
  const existing = state.taken.get(card.id);
  if (existing !== undefined) return state;
  const taken = new Map(state.taken);
  taken.set(card.id, player);
  return { ...state, taken };
}

/** 通知 → 新五谷展示状态；其余通知原样返回。Finished 必定清成 undefined。 */
export function nextGraceState(state: GraceState | undefined, type: Notify, payload: unknown): GraceState | undefined {
  const p = (payload ?? {}) as { reason?: unknown; cards?: unknown; player?: unknown; card?: unknown };
  if (type === Notify.CardsRevealed) {
    if (p.reason === 'amazing_grace' && Array.isArray(p.cards)) return createGraceState(p.cards as Card[]);
    return state;
  }
  if (type === Notify.AmazingGracePicked) {
    if (p.player && p.card) return markGracePicked(state, p.player as Player, p.card as Card);
    return state;
  }
  if (type === Notify.AmazingGraceFinished || type === Notify.GameStart) return undefined;
  return state;
}

/** 轮到人类从五谷区选牌时，可点的牌 id 集合；其余时刻为空（AI 选牌/已选牌不可点） */
export function graceSelectableIds(
  state: GraceState | undefined,
  request: UiRequest | undefined,
  human: Player,
): ReadonlySet<number> {
  if (!state || !isAmazingGraceRequest(request)) return new Set();
  if (request.player.seat !== human.seat) return new Set();
  const shown = new Set(state.cards.map((card) => card.id));
  return new Set(
    request.req.visible
      .filter((card) => shown.has(card.id) && !state.taken.has(card.id))
      .map((card) => card.id),
  );
}

/** 纯投影：全部亮牌 + 已选者 + 当前是否可点 */
export function buildGraceView(
  state: GraceState | undefined,
  request: UiRequest | undefined,
  human: Player,
): GraceView | undefined {
  if (!state) return undefined;
  const selectable = graceSelectableIds(state, request, human);
  return {
    cards: state.cards.map((card) => {
      const takenBy = state.taken.get(card.id);
      return { card, ...(takenBy ? { takenBy } : {}), selectable: selectable.has(card.id) };
    }),
  };
}

/** 人类点击五谷区一张牌 → 应答用真实 Card；已选/不在本轮 visible/非人类回合一律 undefined */
export function graceChoiceCard(
  state: GraceState | undefined,
  request: UiRequest | undefined,
  human: Player,
  cardId: number,
): Card | undefined {
  if (!state || !isAmazingGraceRequest(request)) return undefined;
  if (!graceSelectableIds(state, request, human).has(cardId)) return undefined;
  return request.req.visible.find((card) => card.id === cardId);
}

/**
 * 统一发放批次内，这些通知只入日志/字幕、不各自刷新手牌或逐张停留：
 *  - `CardsObtained(skill=amazing_grace)`：引擎逐人真实移动，但界面等整批结束一次刷新；
 *  - `PoolLeftover`：余牌入弃同样归这一批。
 * 由随后的 `AmazingGraceFinished` 一次性 render 收口。
 */
export function isGraceBatchedDistribution(
  state: GraceState | undefined,
  type: Notify,
  payload: unknown,
): boolean {
  if (!state) return false;
  if (type === Notify.PoolLeftover) return true;
  if (type === Notify.CardsObtained) return (payload as { skill?: unknown } | null)?.skill === 'amazing_grace';
  return false;
}
