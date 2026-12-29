import { describe, expect, it } from 'vitest';
import { CardType, Suit } from '../src/engine';
import type { Card } from '../src/engine';
import { handHeaderText } from '../src/web/table';
import type { HandView } from '../src/web/table';
import { selectedVirtualSubcardIds } from '../src/web/selection';
import { virtualSourceBadge, virtualSourceLabel } from '../src/web/names';

/** phase32 W 复验 UX-1 / UX-2 的纯函数部分（DOM 呈现另由 5188 真实浏览器证据核对） */

const real = (id: number, objectName: string, suit: Suit, number: number, type: CardType = CardType.Basic): Card => ({
  id,
  objectName,
  suit,
  number,
  type,
});
const virtual = (id: number, objectName: string, viewAsSkill: string, subs: number[]): Card => ({
  id,
  objectName,
  suit: Suit.NoSuit,
  number: 0,
  type: CardType.Trick,
  viewAsSkill,
  subcards: subs,
});

describe('phase32 UX-2：虚拟候选可见简写角标与手牌头来源区分', () => {
  const cards = new Map<number, Card>([
    [1, real(1, 'jink', Suit.Diamond, 11)],
    [2, real(2, 'slash', Suit.Spade, 8)],
    [3, real(3, 'jink', Suit.Spade, 9)],
    [4, real(4, 'peach', Suit.Heart, 13)],
    [5, real(5, 'Crossbow', Suit.Diamond, 1, CardType.Equip)],
  ]);
  const resolve = (id: number): Card | undefined => cards.get(id);

  it('简写角标：国色三张同形虚拟乐各不相同；单子牌/双子牌/无技能来源均可读', () => {
    const g1 = virtual(-1, 'indulgence', 'guose', [1]);
    const g2 = virtual(-2, 'indulgence', 'guose', [5]);
    const lj = virtual(-3, 'archery_attack', 'luanji', [2, 3]);
    const ws = virtual(-4, 'slash', 'wusheng', [4]);
    const spear = virtual(-5, 'slash', '', [2, 3]);
    expect(virtualSourceBadge(g1, resolve)).toBe('国色·♦J闪');
    expect(virtualSourceBadge(g2, resolve)).toBe('国色·♦A诸葛连弩');
    expect(new Set([virtualSourceBadge(g1, resolve), virtualSourceBadge(g2, resolve)]).size).toBe(2);
    expect(virtualSourceBadge(lj, resolve)).toBe('乱击·♠8杀+♠9闪');
    expect(virtualSourceBadge(ws, resolve)).toBe('武圣·♥K桃');
    expect(virtualSourceBadge(spear, resolve)).toBe('丈八蛇矛·♠8杀+♠9闪');
    // 无技能归因的普通虚拟牌走「由 … 转化」；实体牌没有角标
    const plain = { ...virtual(-6, 'slash', '', [4]), viewAsSkill: undefined };
    expect(virtualSourceBadge(plain, resolve)).toBe('由 ♥K桃 转化');
    expect(virtualSourceBadge(cards.get(1)!, resolve)).toBeUndefined();
    // 完整 tooltip 文本仍保留
    expect(virtualSourceLabel(lj, resolve)).toBe('【乱击】由 【杀】♠8 + 【闪】♠9 转化');
  });

  it('手牌头：虚拟转化候选与装备区真实牌分别计数，可同时出现', () => {
    const hand: HandView[] = [
      { card: cards.get(2)!, selectable: true, selected: false },
      { card: cards.get(4)!, selectable: false, selected: false },
      // 虚拟转化候选（Spear 等）
      { card: virtual(-1, 'slash', 'wusheng', [4]), selectable: true, selected: false, extra: true, sourceLabel: 'x', sourceBadge: '武圣·♥K桃' },
      { card: virtual(-2, 'slash', 'wusheng', [5]), selectable: true, selected: false, extra: true, sourceLabel: 'y', sourceBadge: '武圣·♦A诸葛连弩' },
      // 装备区真实牌（强袭弃武器候选，id ≥ 0）
      { card: cards.get(5)!, selectable: true, selected: false, extra: true },
    ];
    expect(handHeaderText(hand)).toBe('手牌 2（另有转化候选 2；另有装备区牌 1）');
    expect(handHeaderText(hand.filter((entry) => entry.card.id >= 0))).toBe('手牌 2（另有装备区牌 1）');
    expect(handHeaderText(hand.filter((entry) => !(entry.extra && entry.card.id >= 0)))).toBe('手牌 2（另有转化候选 2）');
    expect(handHeaderText(hand.filter((entry) => !entry.extra))).toBe('手牌 2');
  });
});

describe('phase32 UX-1：选中虚拟候选时高亮其真实子牌', () => {
  it('selectedVirtualSubcardIds 只对虚拟牌取 subcards；实体牌/空选返回空集', () => {
    const lj = virtual(-3, 'archery_attack', 'luanji', [2, 3]);
    expect([...selectedVirtualSubcardIds(lj)].sort()).toEqual([2, 3]);
    expect([...selectedVirtualSubcardIds(real(1, 'slash', Suit.Spade, 8))]).toEqual([]);
    expect([...selectedVirtualSubcardIds(null)]).toEqual([]);
    // 模拟 buildView 的 selected 计算：选中乱击虚拟牌后两张真实子牌都被标 selected（源牌高亮）
    const handIds = [2, 3, 4];
    const selected = handIds.filter((id) => selectedVirtualSubcardIds(lj).has(id));
    expect(selected).toEqual([2, 3]);
  });
});
