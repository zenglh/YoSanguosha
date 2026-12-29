import { describe, expect, it } from 'vitest';
import { CardType, Suit } from '../src/engine';
import type { Card } from '../src/engine';
import { canConfirmCards, cardChoiceSelectable, emptyDiscard, toggleDiscardCard } from '../src/web/selection';

/** phase31 W 二审核验一般 UI：主动技选牌（select-cards）达 max 后未选牌不可点/置灰，已选可取消，取消后恢复可选。 */

const c = (id: number): Card => ({ id, objectName: 'Crossbow', suit: Suit.Club, number: 1, type: CardType.Equip });
const visible = (candidates: readonly Card[], chosen: readonly Card[], max: number) =>
  candidates.filter((card) => cardChoiceSelectable(candidates, chosen, max, card.id)).map((card) => card.id);

describe('select-cards 选牌上限守卫（直谏 max1 / 结姻 max2 同类）', () => {
  it('max=1（直谏/青囊）：初始全部可选；选一张后仅已选可选/可取消，第二张被拒绝加入且置灰；取消后恢复', () => {
    const [a, b, d] = [c(1), c(2), c(3)];
    const candidates = [a!, b!, d!];
    expect(visible(candidates, [], 1)).toEqual([1, 2, 3]);
    let sel = toggleDiscardCard(candidates, emptyDiscard, a!, 1);
    expect(sel.cards.map((x) => x.id)).toEqual([1]);
    expect(canConfirmCards(sel, 1, 1)).toBe(true);
    // 达上限：未选 b/d 不可选（界面置灰 blocked、点击无效），已选 a 仍可选（取消）
    expect(cardChoiceSelectable(candidates, sel.cards, 1, a!.id)).toBe(true);
    expect(cardChoiceSelectable(candidates, sel.cards, 1, b!.id)).toBe(false);
    expect(cardChoiceSelectable(candidates, sel.cards, 1, d!.id)).toBe(false);
    expect(visible(candidates, sel.cards, 1)).toEqual([1]);
    // 点击未选牌被守住：不会超选，确定仍可用
    sel = toggleDiscardCard(candidates, sel, b!, 1);
    sel = toggleDiscardCard(candidates, sel, d!, 1);
    expect(sel.cards.map((x) => x.id)).toEqual([1]);
    expect(canConfirmCards(sel, 1, 1)).toBe(true);
    // 点已选 a 取消 → 恢复全部可选
    sel = toggleDiscardCard(candidates, sel, a!, 1);
    expect(sel.cards).toEqual([]);
    expect(visible(candidates, sel.cards, 1)).toEqual([1, 2, 3]);
    expect(canConfirmCards(sel, 1, 1)).toBe(false);
    // 取消后改选 b 然后确定：恰好一张
    sel = toggleDiscardCard(candidates, sel, b!, 1);
    expect(sel.cards.map((x) => x.id)).toEqual([2]);
    expect(canConfirmCards(sel, 1, 1)).toBe(true);
  });

  it('max=2（结姻）：选满两张后第三张置灰且点击被忽略；取消任一已选后第三张恢复可选；始终不会超过 max', () => {
    const cards = [c(11), c(12), c(13)];
    const candidates = cards;
    let sel = emptyDiscard;
    sel = toggleDiscardCard(candidates, sel, cards[0]!, 2);
    expect(visible(candidates, sel.cards, 2)).toEqual([11, 12, 13]);
    sel = toggleDiscardCard(candidates, sel, cards[1]!, 2);
    expect(sel.cards.map((x) => x.id)).toEqual([11, 12]);
    expect(canConfirmCards(sel, 2, 2)).toBe(true);
    expect(visible(candidates, sel.cards, 2)).toEqual([11, 12]);
    expect(cardChoiceSelectable(candidates, sel.cards, 2, cards[2]!.id)).toBe(false);
    sel = toggleDiscardCard(candidates, sel, cards[2]!, 2);
    expect(sel.cards.map((x) => x.id)).toEqual([11, 12]); // 超选被忽略
    expect(canConfirmCards(sel, 2, 2)).toBe(true);
    // 取消第一张：只剩 12，第三张 13 恢复可选
    sel = toggleDiscardCard(candidates, sel, cards[0]!, 2);
    expect(sel.cards.map((x) => x.id)).toEqual([12]);
    expect(visible(candidates, sel.cards, 2)).toEqual([11, 12, 13]);
    expect(canConfirmCards(sel, 2, 2)).toBe(false);
    sel = toggleDiscardCard(candidates, sel, cards[2]!, 2);
    expect(sel.cards.map((x) => x.id)).toEqual([12, 13]);
    expect(visible(candidates, sel.cards, 2)).toEqual([12, 13]);
    expect(canConfirmCards(sel, 2, 2)).toBe(true);
    // 已选牌都可点取消（不受上限影响）
    const afterCancel = toggleDiscardCard(candidates, sel, cards[2]!, 2);
    expect(afterCancel.cards.map((x) => x.id)).toEqual([12]);
    expect(visible(candidates, afterCancel.cards, 2)).toEqual([11, 12, 13]);
  });

  it('非候选牌永不可选；普通弃牌（不传 max）保持旧行为：可多选但确定仍要求恰好 count 张', () => {
    const cards = [c(21), c(22), c(23)];
    expect(cardChoiceSelectable(cards, [], 2, 999)).toBe(false);
    let sel = toggleDiscardCard(cards, emptyDiscard, c(999));
    expect(sel.cards).toEqual([]);
    // 普通弃牌没有 max 守卫参数时行为不变（UI 的计数校验负责挡确定）
    sel = toggleDiscardCard(cards, sel, cards[0]!);
    sel = toggleDiscardCard(cards, sel, cards[1]!);
    sel = toggleDiscardCard(cards, sel, cards[2]!);
    expect(sel.cards.map((x) => x.id)).toEqual([21, 22, 23]);
    expect(canConfirmCards(sel, 2, 2)).toBe(false);
  });
});
