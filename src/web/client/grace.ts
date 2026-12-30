import type { CardView, ChooseCardPrompt, GameEvent, PromptBody } from '../../protocol';

/**
 * 五谷丰登公共展示状态（phase42 → phase46 B 纯层）。
 * 只由协议 v2 事件驱动：cards-revealed(reason='amazing_grace') 亮出全部 N 张；
 * grace-picked 只记谁选走哪张（牌仍在五谷区）；grace-finished 清场。
 * 乐观点击灰化仅 UI 层（键 requestId+optionId+cardId），不改这里的权威状态。
 */

export interface GraceTakenBy {
  readonly seat: number;
  readonly name: string;
}

export interface GraceState {
  /** 本次五谷亮出的全部牌，按牌堆顶亮出顺序（含后来无人取的余牌） */
  readonly cards: readonly CardView[];
  /** 已被选走的牌 id → 选者（公开座位/名字快照） */
  readonly taken: ReadonlyMap<number, GraceTakenBy>;
}

export interface GraceCardView {
  readonly card: CardView;
  readonly takenBy?: GraceTakenBy;
  readonly selectable: boolean;
  /** 当前 prompt 里对应这张牌的 optionId（仅当它是可选项时给出） */
  readonly optionId?: string;
}

export interface GraceView {
  readonly cards: readonly GraceCardView[];
}

/** UI 层乐观点击（尚未被服务端确认）：仅用于立即灰化防双击 */
export interface GraceOptimistic {
  readonly requestId: string;
  readonly optionId: string;
  readonly cardId: number;
}

export function createGraceState(cards: readonly CardView[]): GraceState {
  return { cards: [...cards], taken: new Map() };
}

function playerName(event: Extract<GameEvent, { kind: 'grace-picked' }>): string {
  return event.state.players.find((each) => each.seat === event.seat)?.name ?? `座位${event.seat}`;
}

/** 记一次公开选择：幂等；不在亮牌里/已记他人不生效 */
export function markGracePicked(state: GraceState | undefined, seat: number, cardId: number, name?: string): GraceState | undefined {
  if (!state) return state;
  if (!state.cards.some((each) => each.id === cardId)) return state;
  if (state.taken.has(cardId)) return state;
  const taken = new Map(state.taken);
  taken.set(cardId, { seat, name: name ?? `座位${seat}` });
  return { ...state, taken };
}

/** v2 事件 → 新五谷展示状态；game-started/started（由 store 重置）与 grace-finished 清空。其余原样。 */
export function nextGraceState(state: GraceState | undefined, event: GameEvent): GraceState | undefined {
  switch (event.kind) {
    case 'cards-revealed':
      if (event.reason === 'amazing_grace') return createGraceState(event.cards);
      return state;
    case 'grace-picked':
      return markGracePicked(state, event.seat, event.card.id, playerName(event));
    case 'grace-finished':
    case 'game-started':
      return undefined;
    default:
      return state;
  }
}

/** 是否为「五谷丰登选一张亮牌」的询问 */
export function isAmazingGracePrompt(prompt: PromptBody | undefined): prompt is ChooseCardPrompt {
  return prompt?.kind === 'choose-card' && prompt.reason === 'amazing_grace';
}

/** 只保留 grace.cards 里实际存在的卡 id（兼容 v2 options 与亮牌的交集） */
function offeredGraceOptions(prompt: ChooseCardPrompt, state: GraceState | undefined): readonly { readonly optionId: string; readonly cardId: number }[] {
  if (!state) return [];
  const shown = new Set(state.cards.map((card) => card.id));
  return prompt.options
    .filter((option) => shown.has(option.card.id))
    .map((option) => ({ optionId: option.optionId, cardId: option.card.id }));
}

/**
 * 轮到人类从五谷区选牌时可点的 optionId 集合（已选/已乐观选/非本人询问均为空）。
 * `optimistic` 若给出即视为属于当前询问（调用方负责核对 requestId）。
 */
export function graceSelectableOptionIds(
  state: GraceState | undefined,
  prompt: PromptBody | undefined,
  viewerSeat: number | undefined,
  optimistic?: GraceOptimistic,
): ReadonlySet<string> {
  if (!state || !isAmazingGracePrompt(prompt)) return new Set();
  if (viewerSeat !== undefined && prompt.seat !== viewerSeat) return new Set();
  const ids = new Set<string>();
  for (const option of offeredGraceOptions(prompt, state)) {
    if (state.taken.has(option.cardId)) continue;
    if (optimistic && optimistic.optionId === option.optionId) continue;
    ids.add(option.optionId);
  }
  return ids;
}

/** 纯投影：全部亮牌 + 已选者 + 当前是否可点/对应 optionId（乐观点击仅叠 UI 灰化，不写 taken） */
export function buildGraceView(
  state: GraceState | undefined,
  prompt: PromptBody | undefined,
  viewerSeat: number | undefined,
  requestId?: string,
  optimistic?: GraceOptimistic,
): GraceView | undefined {
  if (!state) return undefined;
  const gracePrompt = isAmazingGracePrompt(prompt) ? prompt : undefined;
  const selectable = graceSelectableOptionIds(state, gracePrompt, viewerSeat, optimistic && requestId !== undefined && optimistic.requestId === requestId ? optimistic : undefined);
  const optionByCard = new Map<number, string>();
  if (gracePrompt) {
    for (const option of offeredGraceOptions(gracePrompt, state)) {
      if (!optionByCard.has(option.cardId)) optionByCard.set(option.cardId, option.optionId);
    }
  }
  const optimisticCardId = optimistic && requestId !== undefined && optimistic.requestId === requestId ? optimistic.cardId : undefined;
  return {
    cards: state.cards.map((card) => {
      const takenBy = state.taken.get(card.id);
      const optionId = optionByCard.get(card.id);
      const taken = takenBy ?? (optimisticCardId === card.id ? { seat: viewerSeat ?? -1, name: '你' } : undefined);
      return {
        card,
        ...(taken ? { takenBy: taken } : {}),
        selectable: optionId !== undefined && selectable.has(optionId) && taken === undefined,
        ...(optionId !== undefined ? { optionId } : {}),
      };
    }),
  };
}

/** 点击五谷区一张牌（按牌 id）→ 对应 optionId；不可选一律 undefined */
export function graceChoiceOptionForCard(
  state: GraceState | undefined,
  prompt: PromptBody | undefined,
  viewerSeat: number | undefined,
  cardId: number,
): string | undefined {
  if (!state || !isAmazingGracePrompt(prompt)) return undefined;
  if (viewerSeat !== undefined && prompt.seat !== viewerSeat) return undefined;
  const option = offeredGraceOptions(prompt, state).find((each) => each.cardId === cardId);
  if (!option) return undefined;
  if (state.taken.has(cardId)) return undefined;
  return option.optionId;
}
