import type {
  Answer,
  AnswerCard,
  AnswerCards,
  AnswerChoice,
  AnswerGuanxing,
  AnswerHiddenHand,
  AnswerInvoke,
  AnswerPass,
  AnswerSeat,
  AnswerSeats,
  AnswerSkill,
  AnswerUse,
  ChooseCardPrompt,
  ChoosePlayerPrompt,
  ChoosePlayersPrompt,
  ChoicePrompt,
  ClientAnswer,
  ClientCancel,
  DiscardPrompt,
  GuanxingPrompt,
  PlayPrompt,
  PromptBody,
  RespondCardPrompt,
  SelectCardsPrompt,
  UseCardPrompt,
} from '../../protocol';

/**
 * 草稿 → 协议 v2 Answer / UI Cancel intent 的纯编码器（phase46 B §4.5）。
 *
 * 只按当前 PromptBody 的 optionId / skill / choice / seat 编码；不返回 Card/Player 活对象，
 * 不猜规则合法性（服务端仍二次校验）。所有输入 id 必须属于当前 prompt；非法返回 undefined。
 */

/** choose-card 选择面板最后一格「一张手牌（暗牌）」的 UI 哨兵值（不是线上 optionId） */
export const HIDDEN_HAND_OPTION = '__hidden_hand__';

export type PlayLikePrompt = PlayPrompt | UseCardPrompt;

export type CancelIntent =
  | { readonly via: 'answer'; readonly answer: Answer }
  | { readonly via: 'client-cancel' }
  | { readonly via: 'local-exit' }
  | { readonly via: 'disabled' };

export function answerPass(): AnswerPass {
  return { kind: 'pass' };
}

export function answerInvoke(value: boolean): AnswerInvoke {
  return { kind: 'invoke', value };
}

/** play / use-card：optionId 必属当前 candidates；目标只接受不重复整数座位；数量门槛同服务端最小要求 */
export function encodeUse(prompt: PlayLikePrompt, optionId: string, targetSeats: readonly number[]): AnswerUse | undefined {
  const candidate = prompt.candidates.find((each) => each.optionId === optionId);
  if (!candidate) return undefined;
  if (!targetSeats.every((seat) => Number.isInteger(seat))) return undefined;
  if (new Set(targetSeats).size !== targetSeats.length) return undefined;
  if (!candidate.requiresTargets) {
    if (targetSeats.length !== 0) return undefined;
  } else if (targetSeats.length < candidate.minTargets) {
    return undefined;
  }
  return { kind: 'use', optionId, targetSeats: [...targetSeats] };
}

/** play 主动技能：skill 必须出现在当前 activeSkills */
export function encodeActiveSkill(prompt: PlayPrompt, skill: string): AnswerSkill | undefined {
  if (!prompt.activeSkills.some((option) => option.skill === skill)) return undefined;
  return { kind: 'skill', skill };
}

/** respond-card：选中的 optionId 必须属于当前 options */
export function encodeRespondCard(prompt: RespondCardPrompt, optionId: string): AnswerCard | undefined {
  if (!prompt.options.some((option) => option.optionId === optionId)) return undefined;
  return { kind: 'card', optionId };
}

/** select-cards / discard：optionIds 必须全属于当前 options、不重复；张数满足各自约束 */
export function encodeCards(prompt: SelectCardsPrompt | DiscardPrompt, optionIds: readonly string[]): AnswerCards | undefined {
  const offered = new Set(prompt.options.map((option) => option.optionId));
  if (new Set(optionIds).size !== optionIds.length) return undefined;
  if (!optionIds.every((id) => offered.has(id))) return undefined;
  if (prompt.kind === 'select-cards') {
    if (optionIds.length < prompt.min || optionIds.length > prompt.max) return undefined;
  } else {
    if (optionIds.length === 0 && prompt.allowCancel) return { kind: 'cards', optionIds: [] };
    if (optionIds.length !== prompt.count) return undefined;
  }
  return { kind: 'cards', optionIds: [...optionIds] };
}

/** choice：value 必须属于当前 choices（按服务端给的原文，不翻译） */
export function encodeChoice(prompt: ChoicePrompt, value: string): AnswerChoice | undefined {
  if (!prompt.choices.includes(value)) return undefined;
  return { kind: 'choice', value };
}

/** choose-player：seat 必须属于当前 candidateSeats */
export function encodeSeat(prompt: ChoosePlayerPrompt, seat: number): AnswerSeat | undefined {
  if (!prompt.candidateSeats.includes(seat)) return undefined;
  return { kind: 'seat', seat };
}

/** choose-players：不重复、全属候选、数量在 [min,max] */
export function encodeSeats(prompt: ChoosePlayersPrompt, seats: readonly number[]): AnswerSeats | undefined {
  if (new Set(seats).size !== seats.length) return undefined;
  if (!seats.every((seat) => prompt.candidateSeats.includes(seat))) return undefined;
  if (seats.length < prompt.min || seats.length > prompt.max) return undefined;
  return { kind: 'seats', seats: [...seats] };
}

/**
 * choose-card 面板：明牌发对应 optionId；`HIDDEN_HAND_OPTION` 仅当 handCount>0 发 hidden-hand。
 * 五谷丰登（amazing_grace）也走这里（由 interaction 校验亮牌池后传真实 optionId）。
 */
export function encodeChooseCard(prompt: ChooseCardPrompt, value: string): AnswerCard | AnswerHiddenHand | undefined {
  if (value === HIDDEN_HAND_OPTION) {
    if (prompt.handCount <= 0) return undefined;
    return { kind: 'hidden-hand' };
  }
  if (!prompt.options.some((option) => option.optionId === value)) return undefined;
  return { kind: 'card', optionId: value };
}

/** 观星：top + bottom 必须是当前 cards 的全部 optionId 的一个全排列（不重不漏） */
export function encodeGuanxing(
  prompt: GuanxingPrompt,
  top: readonly string[],
  bottom: readonly string[],
): AnswerGuanxing | undefined {
  const offered = new Set(prompt.cards.map((option) => option.optionId));
  const all = [...top, ...bottom];
  if (all.length !== offered.size) return undefined;
  const seen = new Set<string>();
  for (const id of all) {
    if (!offered.has(id) || seen.has(id)) return undefined;
    seen.add(id);
  }
  return { kind: 'guanxing', top: [...top], bottom: [...bottom] };
}

/**
 * UI 取消语义映射（按当前 PromptBody + 服务端 view.cancelAllowed）：
 * - play/use-card：ViewAs 模式内只退出本地模式（不提交、不扣牌）；否则 Answer pass；
 * - respond-card / choose-player / choose-players / guanxing：Answer pass（choose-players 绝不是协议 cancel）；
 * - invoke-skill：Answer invoke false（不借用超时 fallback 表达拒绝）；
 * - discard：协议 cancel 帧（服务端 fallback 与旧取消切片一致；转化选源 allowCancel 得 []）；
 * - select-cards：forced 或 cancelAllowed=false 禁用；否则 Answer pass；
 * - choice / choose-card / forced：禁用（view.cancelAllowed=false）。
 */
export function encodeCancelIntent(prompt: PromptBody, opts?: { readonly viewAsActive?: boolean }): CancelIntent {
  if (prompt.kind === 'play' || prompt.kind === 'use-card') {
    if (opts?.viewAsActive) return { via: 'local-exit' };
  }
  if (!prompt.view.cancelAllowed) return { via: 'disabled' };
  switch (prompt.kind) {
    case 'play':
    case 'use-card':
    case 'respond-card':
    case 'choose-player':
    case 'choose-players':
    case 'guanxing':
      return { via: 'answer', answer: answerPass() };
    case 'invoke-skill':
      return { via: 'answer', answer: answerInvoke(false) };
    case 'discard':
      return { via: 'client-cancel' };
    case 'select-cards':
      if (prompt.forced) return { via: 'disabled' };
      return { via: 'answer', answer: answerPass() };
    case 'choice':
    case 'choose-card':
    default:
      return { via: 'disabled' };
  }
}

export function answerMessage(requestId: string, answer: Answer): ClientAnswer {
  return { v: 2, t: 'answer', requestId, answer };
}

export function cancelMessage(requestId: string): ClientCancel {
  return { v: 2, t: 'cancel', requestId };
}
