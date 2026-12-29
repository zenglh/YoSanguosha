import type { CardCandidate, Card, Player } from '../engine';

/**
 * 界面上的「我正在选什么」——**纯状态，不碰 DOM，也不读 `Room`**。
 *
 * 输入永远只是「引擎给的候选」与「当前选择」，所以它能在 node 环境里直接单测
 * （`phase19` 是本项目唯一没有 DOM 测试的一块，这份纯净是它唯一的自动化保障）。
 *
 * 两类交互形状不同，所以分成两个状态：出牌阶段是「选一张牌 + 给它选目标」，
 * 弃牌阶段是「选够 N 张牌」。硬凑成一个会让两边都别扭。
 */

/** 出牌阶段：选中候选里的哪张牌，以及给它选了哪些目标 */
export interface PlaySelection {
  readonly card: Card | null;
  readonly targets: readonly Player[];
}

export const emptyPlay: PlaySelection = { card: null, targets: [] };

/** 选中一个候选；**换牌会清空已选目标**——目标合法性是绑在那张牌上的 */
export function pickCard(selection: PlaySelection, card: Card): PlaySelection {
  if (selection.card?.id === card.id) return selection;
  return { card, targets: [] };
}

/** 取消选中 */
export function clearCard(): PlaySelection {
  return emptyPlay;
}

/**
 * 选中/取消一个目标。**上限由该候选自己的合法目标集合给出**——
 * 界面不自己算规则，「能点谁」永远来自引擎。
 */
export function toggleTarget(
  candidate: CardCandidate,
  selection: PlaySelection,
  target: Player,
): PlaySelection {
  // 认**座位**不认对象：角色在一局里以座位唯一，而界面手上的 `Player` 未必与候选里那个
  // 是同一个对象（拿对象同一性比会静默失效——点上去没反应，且不报错）
  if (!candidate.targets.some((each) => each.seat === target.seat)) return selection;
  const already = selection.targets.some((each) => each.seat === target.seat);
  const targets = already
    ? selection.targets.filter((each) => each.seat !== target.seat)
    : [...selection.targets, target];
  return { ...selection, targets };
}

/**
 * 「确定」是否可用。
 *
 * 目标固定的牌（候选的目标集为空）**不需要选目标**——它的目标由牌型自己填，
 * 所以那类牌选了就能确定。
 */
export function canConfirmPlay(
  candidate: CardCandidate | undefined,
  selection: PlaySelection,
): boolean {
  if (!candidate || selection.card?.id !== candidate.card.id) return false;
  if (candidate.targets.length === 0) return true;
  // 多目标牌（如【借刀杀人】必须指定「被借的刀 + 挨打的人」两个目标）：
  // 选择的合法目标数不少于候选要求的最少目标数才允许确定，避免只选第一个目标就空放。
  const minTargets = Math.min(candidate.minTargets ?? 1, candidate.targets.length);
  return selection.targets.length >= minTargets;
}

/**
 * 右键确认出牌的条件（纯函数）：只认「出牌询问 + 右键的正是当前选中牌 + 已满足确定条件」。
 * 未选中、选了别的牌、目标没选够、非出牌询问（弃牌/响应/技能等）一律 false，不误触发。
 * 满足时 main.ts 调用的就是确认按钮同一条 submitCurrent(true)。
 */
export function canRightClickConfirm(
  requestKind: string | undefined,
  selection: PlaySelection,
  candidate: CardCandidate | undefined,
  clickedCardId: number,
): boolean {
  return (
    requestKind === 'use-card' &&
    selection.card?.id === clickedCardId &&
    canConfirmPlay(candidate, selection)
  );
}

/** 弃牌阶段：选中了哪些牌 */
export interface DiscardSelection {
  readonly cards: readonly Card[];
}

export const emptyDiscard: DiscardSelection = { cards: [] };

export function toggleDiscardCard(
  candidates: readonly Card[],
  selection: DiscardSelection,
  card: Card,
  max = Number.POSITIVE_INFINITY,
): DiscardSelection {
  if (!candidates.some((each) => each.id === card.id)) return selection;
  const already = selection.cards.some((each) => each.id === card.id);
  // 选牌上限守卫：已达 max 时忽略未选牌的加入；已选牌始终可以点掉取消（phase31 W 一般项）
  if (!already && selection.cards.length >= max) return selection;
  return {
    cards: already
      ? selection.cards.filter((each) => each.id !== card.id)
      : [...selection.cards, card],
  };
}

/** **张数必须恰好**——引擎会校验，多一张少一张都抛错 */
export function canConfirmDiscard(selection: DiscardSelection, count: number): boolean {
  return selection.cards.length === count;
}

/** 多选角色（如突袭 1–2 名）时某个座位此刻是否可点：必须是候选，且「已选可点取消」或「还没到 max」 */
export function multiChoiceSelectable(
  candidates: readonly { seat: number }[],
  chosen: readonly { seat: number }[],
  max: number,
  seat: number,
): boolean {
  if (!candidates.some((each) => each.seat === seat)) return false;
  if (chosen.some((each) => each.seat === seat)) return true;
  return chosen.length < max;
}

/** 当前选中的主动候选若为虚拟牌（id<0），其真实子牌 id 集合；用于手牌区同步高亮被消耗的源牌（只读展示） */
export function selectedVirtualSubcardIds(selected: Pick<Card, 'id' | 'subcards'> | null): ReadonlySet<number> {
  if (!selected || selected.id >= 0) return new Set();
  return new Set(selected.subcards ?? []);
}

/**
 * 主动技能选牌（SelectCardsAsked）里某张候选牌此刻是否可选/高亮：
 * 必须是候选，且「已选可点取消」或「已选张数还没到 max」。达上限后未选牌置灰不可点。
 */
export function cardChoiceSelectable(
  candidates: readonly Card[],
  chosen: readonly Card[],
  max: number,
  cardId: number,
): boolean {
  if (!candidates.some((each) => each.id === cardId)) return false;
  if (chosen.some((each) => each.id === cardId)) return true;
  return chosen.length < max;
}

/** 主动技能选牌：张数落在 [min, max] 内即可确定（制衡/仁德可变张数，其余恰好 min=max） */
export function canConfirmCards(selection: DiscardSelection, min: number, max: number): boolean {
  return selection.cards.length >= min && selection.cards.length <= max;
}

/**
 * 这一次询问的「取消」按钮是否可用（phase33 W 一般 UX）。
 * - 「二选一 / 从区域选牌」走选择面板直接应答，取消钮无意义 → 禁用；
 * - `forced` 的选牌（好施强制给一半、拼点目标方必须亮一张等）**不可取消**：原先取消钮仍绿可点，
 *   点下去却被静默托管取前 N 张。现在禁用取消钮，并在横幅写明超时由系统按最优顺序自动选择
 *   （托管逻辑见 `human-agent.ts` 的 `forcedFallback`）。
 * 其余询问（use-card / card / discard / 非 forced 选牌 / skill-invoke / 选人）取消均有效。
 */
export function cancelEnabledFor(kind: string, forced = false): boolean {
  if (kind === 'choice' || kind === 'card-chosen') return false;
  if (kind === 'select-cards' && forced) return false;
  return true;
}
