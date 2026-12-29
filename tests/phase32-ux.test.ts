import { describe, expect, it } from 'vitest';
import { CardType, Suit } from '../src/engine';
import type { Card } from '../src/engine';
import { handHeaderText } from '../src/web/table';
import type { HandView } from '../src/web/table';
import { deriveViewAsPlans, enterViewAs, toggleViewAsPick, viewAsStatus } from '../src/web/card-plans';
import { virtualSourceBadge, virtualSourceLabel } from '../src/web/names';

/** phase32 W 复验 UX-1 / UX-2 的纯函数部分；phase43 起旧「虚拟候选克隆/子牌同步高亮」已改为原位选牌，断言随新正确行为更新 */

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

  it('手牌头（phase43）：只数真实手牌，不再出现「另有转化候选/另有装备区牌」等克隆计数', () => {
    // 新投影下手牌行只含真实手牌；即使旧形状数据里混入虚拟牌/装备克隆也不再被展示层承认
    const hand: HandView[] = [
      { card: cards.get(2)!, selectable: true, selected: false },
      { card: cards.get(4)!, selectable: false, selected: false },
    ];
    expect(handHeaderText(hand)).toBe('手牌 2');
    expect(handHeaderText([])).toBe('手牌 0');
    expect(handHeaderText(hand)).not.toContain('另有');
  });
});

describe('phase32 UX-1 → phase43：虚拟候选改为实体子牌计划，不再产生克隆节点或重复 selected', () => {
  it('乱击虚拟【万箭齐发】只派生出一份 sourceIds 计划；点选实体子牌后只有这两张被标记已选', () => {
    const lj = virtual(-3, 'archery_attack', 'luanji', [2, 3]);
    const plans = deriveViewAsPlans([{ card: lj, targets: [] }]);
    expect(plans).toHaveLength(1);
    expect(plans[0]?.sourceIds).toEqual([2, 3]);
    expect(plans[0]?.skill).toBe('luanji');
    // 单牌/实体牌不进计划：只有 id<0 且有 subcards 的虚拟转化候选才是结果预览的引用
    expect(deriveViewAsPlans([{ card: real(1, 'slash', Suit.Spade, 8), targets: [] }])).toEqual([]);
    let state = enterViewAs('luanji');
    state = toggleViewAsPick(plans, state, 2);
    expect([...viewAsStatus(plans, state).picked]).toEqual([2]);
    expect(viewAsStatus(plans, state).matched).toBeUndefined();
    state = toggleViewAsPick(plans, state, 3);
    const status = viewAsStatus(plans, state);
    expect(status.matched?.candidate.card).toBe(lj);
    // 真实手牌里的 selected 只来自实体 id 集合：未选的 4 与任何虚拟 id 都不亮
    const handIds = [2, 3, 4];
    expect(handIds.filter((id) => status.picked.has(id))).toEqual([2, 3]);
    expect(status.picked.has(lj.id)).toBe(false);
  });
});
