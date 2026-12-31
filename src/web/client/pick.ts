import type { CardView, ChooseCardPrompt } from '../../protocol';
import { cardLabel } from '../../shared/names';
import { HIDDEN_HAND_OPTION } from './answers';
import type { GraceView } from './grace';

/**
 * phase49 M3 · 中央选牌纯模型（非五谷 choose-card 与五谷确认共用）。
 * 只把权威 prompt/grace 投影为展示；本文件不发送答案、不推断隐藏牌身份。
 * 本机草稿只记视觉选中键：明牌/五谷 = optionId；暗背 = `hidden-hand:<序号>`（N 个背各有焦点，
 * 但映射同一个权威哨兵 HIDDEN_HAND_OPTION）。
 */
export interface PickCopy {
  readonly title: string;
  readonly confirm: string;
}

/** reason 取自引擎 `askForCardChosen` 的真实取值（含大小写）。 */
const COPY: Readonly<Record<string, PickCopy>> = {
  dismantlement: { title: '过河拆桥', confirm: '确认弃置' },
  snatch: { title: '顺手牵羊', confirm: '确认获得' },
  IceSword: { title: '寒冰剑', confirm: '确认弃置' },
  mengjin: { title: '猛进', confirm: '确认弃置' },
  fankui: { title: '反馈', confirm: '确认获得' },
  lieren: { title: '烈刃', confirm: '确认获得' },
  guzheng: { title: '固政', confirm: '确认返还' },
  qiaobian: { title: '巧变', confirm: '确认移走' },
  buqu: { title: '不屈', confirm: '确认弃置' },
  amazing_grace: { title: '五谷丰登', confirm: '确认获得' },
};
export function pickCopy(reason: string): PickCopy {
  return COPY[reason] ?? { title: '选择一张牌', confirm: '确认' };
}

/** 已知 reason 的题注第二段；不含标题与计时。 */
function pickWhat(reason: string, who: string): string | undefined {
  switch (reason) {
    case 'dismantlement':
    case 'snatch':
    case 'IceSword':
    case 'mengjin':
    case 'fankui':
    case 'lieren':
      return `选${who}一张牌`;
    case 'guzheng':
      return `选${who}弃牌堆一张牌`;
    case 'qiaobian':
      return `选${who}区域里的一张牌`;
    case 'buqu':
      return '选一张不屈牌';
    default:
      return undefined;
  }
}

const HIDDEN_KEY_PREFIX = 'hidden-hand:';
export function hiddenHandKey(ordinal: number): string {
  return `${HIDDEN_KEY_PREFIX}${ordinal}`;
}
export function hiddenHandOrdinal(key: string): number | undefined {
  const match = /^hidden-hand:([1-9]\d*)$/.exec(key);
  if (!match) return undefined;
  const ordinal = Number(match[1]);
  return Number.isInteger(ordinal) ? ordinal : undefined;
}
export function isHiddenHandKey(key: string): boolean {
  return hiddenHandOrdinal(key) !== undefined;
}

/**
 * 本机视觉选中键 → 协议值（只做形状映射，不判合法性）。
 * 任意暗背序号都映射同一个 `HIDDEN_HAND_OPTION`；可见牌仍用真实 optionId。
 */
export function pickProtocolValue(key: string): string {
  return isHiddenHandKey(key) ? HIDDEN_HAND_OPTION : key;
}

/** 非五谷 choose-card 当前 prompt 下合法草稿键 → 协议值；非法/越界返回 undefined。 */
export function cardPickProtocolValue(prompt: ChooseCardPrompt, key: string | undefined): string | undefined {
  if (key === undefined) return undefined;
  if (isHiddenHandKey(key)) {
    const ordinal = hiddenHandOrdinal(key);
    if (ordinal === undefined || ordinal > prompt.handCount) return undefined;
    return HIDDEN_HAND_OPTION;
  }
  return prompt.options.some((option) => option.optionId === key) ? key : undefined;
}

/** 本机草稿（只存视觉选中键；不进协议、不持久化）。 */
export interface PickDraft {
  readonly kind: 'card' | 'grace';
  readonly selected?: string;
}

export type PickFace =
  | { readonly kind: 'card'; readonly key: string; readonly optionId: string; readonly cardId: number; readonly objectName: string; readonly suit: string; readonly number: number; readonly image: string }
  | { readonly kind: 'hidden-hand'; readonly key: string; readonly optionId: string; readonly backing: string; readonly ordinal: number }
  | { readonly kind: 'taken'; readonly key: string; readonly cardId: number; readonly objectName: string; readonly suit: string; readonly number: number; readonly image: string; readonly takenByName: string };

export interface PickOptionView {
  readonly face: PickFace;
  readonly selected: boolean;
  readonly disabled: boolean;
  readonly selectable: boolean;
  /** 短名（title 属性/测试用）；可访问名见 ariaLabel */
  readonly label: string;
  readonly ariaLabel: string;
}

export type PickScene = 'card' | 'grace';
export type PickPhase = 'choosing' | 'waiting' | 'submitting';

export interface CentralPickModel {
  readonly presentation: 'central-pick';
  readonly scene: PickScene;
  readonly reason: string;
  readonly requestId?: string;
  readonly title: string;
  /** 题注第二段：过河拆桥=「选电脑1一张牌」；五谷=「5 张明牌，选一张获得」等。不含标题/计时。 */
  readonly caption: string;
  readonly confirmLabel: string;
  readonly options: readonly PickOptionView[];
  readonly confirmEnabled: boolean;
  readonly submitting: boolean;
  readonly allowCancel: boolean;
  readonly hiddenHandCount: number;
  readonly phase: PickPhase;
  readonly timerLabel?: string;
  readonly timerMode: 'none' | 'finite' | 'unlimited';
  readonly ariaLabel: string;
}

export interface CentralPickInput {
  readonly prompt?: ChooseCardPrompt;
  readonly grace?: GraceView;
  /** 本机视觉选中键（card: optionId / hidden-hand:<k>；grace: optionId） */
  readonly selected?: string;
  readonly submitting?: boolean;
  readonly targetName?: string;
  readonly viewerSeat?: number;
  readonly requestId?: string;
  readonly timerLabel?: string;
  readonly timerMode?: 'none' | 'finite' | 'unlimited';
}

const BACK = '/assets/image/system/card-back.png';
const cardImage = (name: string): string => `/assets/image/${name === 'Blade' || name === 'Halberd' ? 'card' : 'big-card'}/${name}.png`;

function buildCardScene(prompt: ChooseCardPrompt, input: CentralPickInput): CentralPickModel {
  const known = Object.prototype.hasOwnProperty.call(COPY, prompt.reason) ? pickCopy(prompt.reason) : undefined;
  const banner = prompt.view.banner.text?.trim();
  const title = known?.title ?? (banner || pickCopy(prompt.reason).title);
  const confirmLabel = known?.confirm ?? pickCopy(prompt.reason).confirm;
  const targetName = input.targetName?.trim() || '目标';
  const caption = (known ? pickWhat(prompt.reason, targetName) : undefined) ?? '请选择一张牌';
  const submitting = input.submitting === true;
  const selectedKey = input.selected;
  const options: PickOptionView[] = [];
  for (const option of prompt.options) {
    const card = option.card;
    const key = option.optionId;
    const label = cardLabel(card);
    options.push({
      face: { kind: 'card', key, optionId: key, cardId: card.id, objectName: card.objectName, suit: card.suit, number: card.number, image: cardImage(card.objectName) },
      selected: selectedKey === key,
      disabled: submitting,
      selectable: !submitting,
      label,
      ariaLabel: label,
    });
  }
  for (let ordinal = 1; ordinal <= prompt.handCount; ordinal += 1) {
    const key = hiddenHandKey(ordinal);
    options.push({
      face: { kind: 'hidden-hand', key, optionId: HIDDEN_HAND_OPTION, backing: BACK, ordinal },
      selected: selectedKey === key,
      disabled: submitting,
      selectable: !submitting,
      label: `暗手牌第 ${ordinal} 张，共 ${prompt.handCount} 张`,
      ariaLabel: `暗手牌第 ${ordinal} 张，共 ${prompt.handCount} 张；确认后由规则随机确定其中一张`,
    });
  }
  const valid = cardPickProtocolValue(prompt, selectedKey) !== undefined && options.some((option) => option.selected && !option.disabled);
  const timerLabel = input.timerLabel;
  return {
    presentation: 'central-pick',
    scene: 'card',
    reason: prompt.reason,
    ...(input.requestId !== undefined ? { requestId: input.requestId } : {}),
    title,
    caption,
    confirmLabel,
    options,
    confirmEnabled: valid && !submitting,
    submitting,
    allowCancel: prompt.view.cancelAllowed === true,
    hiddenHandCount: prompt.handCount,
    phase: submitting ? 'submitting' : 'choosing',
    ...(timerLabel ? { timerLabel, timerMode: input.timerMode && input.timerMode !== 'none' ? input.timerMode : 'finite' } : { timerMode: 'none' as const }),
    ariaLabel: `${title}，${caption}，共 ${options.length} 张可选牌`,
  };
}

interface GraceEntry {
  readonly card: CardView;
  readonly optionId?: string;
  readonly selectable: boolean;
  readonly takenByName?: string;
}

function buildGraceScene(input: CentralPickInput, prompt: ChooseCardPrompt | undefined): CentralPickModel | undefined {
  const grace = input.grace;
  const viewerSeat = input.viewerSeat;
  const submitting = input.submitting === true;
  const copy = pickCopy('amazing_grace');
  const gracePrompt = prompt?.kind === 'choose-card' && prompt.reason === 'amazing_grace' ? prompt : undefined;
  const myTurn = gracePrompt !== undefined && (viewerSeat === undefined || gracePrompt.seat === viewerSeat);
  let entries: GraceEntry[];
  if (grace) {
    entries = grace.cards.map((entry) => ({
      card: entry.card,
      ...(entry.optionId !== undefined ? { optionId: entry.optionId } : {}),
      selectable: entry.selectable === true,
      ...(entry.takenBy ? { takenByName: entry.takenBy.name } : {}),
    }));
  } else if (gracePrompt) {
    // 真实流程先 cards-revealed 再 prompt；纯测试/缺亮牌态时仍按 prompt.options 诚实呈现，不猜隐藏牌。
    entries = gracePrompt.options.map((option) => ({ card: option.card, optionId: option.optionId, selectable: myTurn }));
  } else {
    return undefined;
  }
  const selectedKey = input.selected;
  const options: PickOptionView[] = entries.map((entry) => {
    const card = entry.card;
    const label = cardLabel(card);
    if (entry.takenByName !== undefined) {
      return {
        face: { kind: 'taken', key: `taken:${card.id}`, cardId: card.id, objectName: card.objectName, suit: card.suit, number: card.number, image: cardImage(card.objectName), takenByName: entry.takenByName },
        selected: false,
        disabled: true,
        selectable: false,
        label: `${label}，${entry.takenByName}已选`,
        ariaLabel: `${label}，${entry.takenByName}已选`,
      };
    }
    const optionId = entry.optionId;
    const selectable = !submitting && myTurn && entry.selectable && optionId !== undefined;
    return {
      face: { kind: 'card', key: optionId ?? `grace:${card.id}`, optionId: optionId ?? '', cardId: card.id, objectName: card.objectName, suit: card.suit, number: card.number, image: cardImage(card.objectName) },
      selected: selectable && selectedKey !== undefined && selectedKey === optionId,
      disabled: !selectable,
      selectable,
      label,
      ariaLabel: selectable ? `${label}，可选` : `${label}，等待其他角色选择`,
    };
  });
  const valid = options.some((option) => option.selected && option.selectable && option.face.kind === 'card' && option.face.optionId !== '');
  const anySelectable = options.some((option) => option.selectable);
  const phase: PickPhase = submitting ? 'submitting' : myTurn && anySelectable ? 'choosing' : 'waiting';
  const count = options.length;
  const caption = phase === 'submitting'
    ? `已选，等待其他角色选择`
    : myTurn
      ? `${count} 张明牌，选一张获得`
      : `亮出 ${count} 张 · 等待其他角色选择`;
  const timerLabel = myTurn ? input.timerLabel : undefined;
  return {
    presentation: 'central-pick',
    scene: 'grace',
    reason: 'amazing_grace',
    ...(input.requestId !== undefined ? { requestId: input.requestId } : {}),
    title: copy.title,
    caption,
    confirmLabel: copy.confirm,
    options,
    confirmEnabled: valid && !submitting && myTurn,
    submitting,
    allowCancel: false,
    hiddenHandCount: 0,
    phase,
    ...(timerLabel ? { timerLabel, timerMode: input.timerMode && input.timerMode !== 'none' ? input.timerMode : 'finite' } : { timerMode: 'none' as const }),
    ariaLabel: `${copy.title}，${caption}`,
  };
}

export function buildCentralPick(input: CentralPickInput): CentralPickModel | undefined {
  const prompt = input.prompt;
  if (prompt && prompt.kind !== 'choose-card') return undefined;
  if (prompt && prompt.reason !== 'amazing_grace') return buildCardScene(prompt, input);
  return buildGraceScene(input, prompt);
}

/** 点选切换规则：重复点已选→清除；点另一张→切换；他项保持未选。 */
export function nextPickSelection(current: string | undefined, clicked: string): string | undefined {
  return current === clicked ? undefined : clicked;
}
