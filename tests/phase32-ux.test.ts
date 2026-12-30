import { describe, expect, it } from 'vitest';
import type { CardView, PlayCandidate } from '../src/protocol';
import { virtualSourceBadge, virtualSourceLabel } from '../src/shared/names';
import { handHeaderText, type HandView } from '../src/web/client/view-model';
import { deriveViewAsPlans, enterViewAs, toggleViewAsPick, viewAsStatus } from '../src/web/client/plans';

/** phase46 C2 迁移：phase32 的虚拟来源纯文案保留（shared/names）；原位 ViewAs 计划改由 v2 `PlayCandidate.viewAs` 显式驱动。 */

interface SourceCard {
  readonly id: number;
  readonly objectName: string;
  readonly suit: string;
  readonly number: number;
}
const cards = new Map<number, SourceCard>([
  [1, { id: 1, objectName: 'jink', suit: 'diamond', number: 11 }],
  [2, { id: 2, objectName: 'slash', suit: 'spade', number: 8 }],
  [3, { id: 3, objectName: 'jink', suit: 'spade', number: 9 }],
  [4, { id: 4, objectName: 'peach', suit: 'heart', number: 13 }],
  [5, { id: 5, objectName: 'Crossbow', suit: 'diamond', number: 1 }],
]);
const resolve = (id: number): SourceCard | undefined => cards.get(id);
const virtual = (id: number, objectName: string, viewAsSkill: string | undefined, subs: number[]) => ({
  id,
  objectName,
  suit: 'nosuit',
  number: 0,
  type: 'trick',
  ...(viewAsSkill ? { viewAsSkill } : {}),
  subcards: subs,
});

describe('phase32 UX-2：虚拟来源文案保留（shared/names）与手牌头只数真实手牌', () => {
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
    const plain = { ...virtual(-6, 'slash', '', [4]), viewAsSkill: undefined };
    expect(virtualSourceBadge(plain, resolve)).toBe('由 ♥K桃 转化');
    expect(virtualSourceBadge(cards.get(1)!, resolve)).toBeUndefined();
    expect(virtualSourceLabel(lj, resolve)).toBe('【乱击】由 【杀】♠8 + 【闪】♠9 转化');
  });

  it('手牌头（phase43/46）：只数真实手牌，不出现「另有转化候选/另有装备区牌」等克隆计数', () => {
    const c = (id: number, objectName: string, suit: CardView['suit'], number: number): CardView => ({
      id,
      objectName,
      suit,
      number,
      type: 'basic',
    });
    const hand: HandView[] = [
      { card: c(2, 'slash', 'spade', 8), selectable: true, selected: false },
      { card: c(4, 'peach', 'heart', 13), selectable: false, selected: false },
    ];
    expect(handHeaderText(hand)).toBe('手牌 2');
    expect(handHeaderText([])).toBe('手牌 0');
    expect(handHeaderText(hand)).not.toContain('另有');
  });
});

describe('phase32 UX-1 → phase43/46：原位计划只由显式 viewAs 派生，不再产生克隆节点或重复 selected', () => {
  it('乱击虚拟【万箭齐发】按 viewAs.sourceCardIds 派生一份计划；点实体子牌后只标这两张；无 viewAs 不猜', () => {
    const lj: PlayCandidate = {
      optionId: 'c0',
      card: {
        id: -3,
        objectName: 'archery_attack',
        suit: 'nosuit',
        number: 0,
        type: 'trick',
        viewAsSkill: 'luanji',
        subcards: [2, 3],
        subcardViews: [
          { id: 2, objectName: 'slash', suit: 'spade', number: 8, type: 'basic' },
          { id: 3, objectName: 'jink', suit: 'spade', number: 9, type: 'basic' },
        ],
      },
      requiresTargets: true,
      minTargets: 1,
      viewAs: { skill: 'luanji', intent: 'use', sourceCardIds: [2, 3] },
    };
    const realCard: PlayCandidate = {
      optionId: 'c1',
      card: { id: 1, objectName: 'slash', suit: 'spade', number: 8, type: 'basic' },
      requiresTargets: true,
      minTargets: 1,
    };
    const plans = deriveViewAsPlans([lj]);
    expect(plans).toHaveLength(1);
    expect(plans[0]?.sourceIds).toEqual([2, 3]);
    expect(plans[0]?.skill).toBe('luanji');
    expect(deriveViewAsPlans([realCard])).toEqual([]);
    // 只有旧编码（负 id + subcards），但没有显式 viewAs 的候选不再被猜成计划
    const guessed = { ...lj, viewAs: undefined };
    expect(deriveViewAsPlans([guessed])).toEqual([]);
    let state = enterViewAs('luanji');
    state = toggleViewAsPick(plans, state, 2);
    expect([...viewAsStatus(plans, state).picked]).toEqual([2]);
    expect(viewAsStatus(plans, state).matched).toBeUndefined();
    state = toggleViewAsPick(plans, state, 3);
    const status = viewAsStatus(plans, state);
    expect(status.matched?.candidate.optionId).toBe('c0');
    const handIds = [2, 3, 4];
    expect(handIds.filter((id) => status.picked.has(id))).toEqual([2, 3]);
    expect(status.picked.has(-3)).toBe(false);
  });
});
