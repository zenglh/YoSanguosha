import { generalOf } from '../engine';
import type { Card, CardCandidate, UseCardAnswer } from '../engine';
import { cardLabel, choiceLabel, kingdomLabel } from './names';
import type { UiRequest } from './request';
import { canConfirmDiscard, canConfirmPlay } from './selection';
import type { DiscardSelection, PlaySelection } from './selection';

/**
 * 把界面上选好的东西翻成引擎要的形状。**纯函数，不碰 DOM。**
 *
 * 每一类询问的应答形状不同（出牌是「牌 + 目标」、弃牌是「恰好 N 张」、
 * 要一张牌是「一张牌或放弃」），翻错的后果是引擎抛错、或那条询问永远收不到答复。
 */

/** 出牌阶段：成不成、成的话是什么 */
export function playAnswer(
  candidate: CardCandidate | undefined,
  selection: PlaySelection,
): UseCardAnswer | null {
  if (!candidate || !canConfirmPlay(candidate, selection)) return null;
  return { card: candidate.card, targets: [...selection.targets] };
}

/**
 * 要一张牌（打出【闪】【杀】、濒死出【桃】等）：选了就出，没选就是放弃。
 *
 * 「放弃」是**合法的应答**（返回 `null`），不是错误——引擎按「没出牌」处理。
 */
export function cardAnswer(selection: PlaySelection): Card | null {
  return selection.card;
}

/**
 * 弃牌：**张数不对就不算成**。
 *
 * 这里返回 `null` 表示「还没选够」，调用方不要拿它去应答——引擎会校验张数并抛错。
 */
export function discardAnswer(
  selection: DiscardSelection,
  count: number,
): Card[] | null {
  if (!canConfirmDiscard(selection, count)) return null;
  return [...selection.cards];
}

// ── 选择面板 ────────────────────────────────────────────────────────────────
//
// **候选不在手牌里**的两类询问走面板：从目标的区域里选一张牌、二选一。
// 它们没有别的落点——不在面板里给它们开口，那条询问就只能等兜底超时，
// 而点错还可能把引擎答崩（`room.askForCardChosen` 在目标区域全空时会抛）。
//
// 选项与「第几项等于什么应答」都做成纯函数：界面只负责把它画出来。

export interface ChooserOption {
  readonly label: string;
  readonly sub?: string;
  readonly image?: string;
}

const CARD_FACE = (objectName: string) => `/assets/image/card/${objectName}.png`;

/** 这一次询问要不要开面板；不要就返回 `undefined` */
export function chooserOptions(request: UiRequest): ChooserOption[] | undefined {
  if (request.kind === 'card-chosen') {
    // 五谷丰登（phase42）不再走全屏 chooser：由牌桌常驻五谷区原位点选。
    // 其它从区域/弃牌堆选牌（过河、顺手、寒冰、巧变、固政、不屈…）仍走本面板。
    if (request.req.reason === 'amazing_grace') return undefined;
    const guzheng = request.req.reason === 'guzheng';
    const options: ChooserOption[] = request.req.visible.map((card) => ({
      label: cardLabel(card),
      sub: guzheng ? '弃牌堆里此阶段弃置的手牌（固政）' : '区域里的明牌',
      image: CARD_FACE(card.objectName),
    }));
    // 手牌是暗的：只给一个「要一张手牌」的入口，具体哪张由引擎随机取
    if (request.req.handCount > 0) {
      options.push({ label: '一张手牌', sub: `共 ${request.req.handCount} 张（暗牌）` });
    }
    return options;
  }
  if (request.kind === 'choice') {
    // 选将的候选是武将的拼音 key，**光给 key 人看不懂**——用引擎的武将表翻成牌面
    // （中文名 / 势力 / 体力上限 + 头像）。不加协议字段，界面自己查表。
    const isGeneralSelection = request.req.skill === 'general-selection';
    const x = (request.req.data as { x?: number } | undefined)?.x;
    return request.req.choices.map((choice) => {
      // 二选一（雌雄双股剑 / 麒麟弓 / 英魂）：选项是技能 key，翻成中文动作；英魂代入当前 X
      if (!isGeneralSelection) return { label: choiceLabel(request.req.skill, choice, x) };
      const entry = generalOf(choice);
      if (!entry) return { label: choice };
      return {
        label: entry.name,
        sub: `${kingdomLabel(entry.kingdom)} · ${entry.maxHp} 体力`,
        image: `/assets/image/general/${entry.objectName}.jpg`,
      };
    });
  }
  return undefined;
}

/** 面板上第 `index` 项对应的应答 */
export function chooserAnswer(request: UiRequest, index: number): Card | string | null {
  if (request.kind === 'card-chosen') {
    // 明牌之外的最后一格是「要一张手牌」——用 `null` 表示，由引擎随机取
    return request.req.visible[index] ?? null;
  }
  if (request.kind === 'choice') {
    return request.req.choices[index] ?? request.req.choices[0] ?? '';
  }
  return null;
}
