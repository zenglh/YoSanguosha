import { describe, expect, it } from 'vitest';
import { CardType, Suit } from '../src/engine';
import type { Card, CardCandidate, Player } from '../src/engine';
import { equipmentTooltip, generalTooltip, judgmentTooltip } from '../src/web/info';
import { canConfirmPlay, canRightClickConfirm, emptyPlay, pickCard, toggleTarget } from '../src/web/selection';
import type { PlaySelection } from '../src/web/selection';

/** phase39：Web UX（右键确认出牌 + 悬停信息卡）纯逻辑测试（node 环境，不依赖 DOM） */

const card = (id: number, objectName = 'slash'): Card =>
  ({ id, objectName, suit: Suit.Spade, number: 7, type: CardType.Basic }) as Card;
const player = (seat: number): Player => ({ seat, name: `P${seat}` }) as Player;
const candidate = (c: Card, targets: Player[] = [], minTargets?: number): CardCandidate => ({
  card: c,
  targets,
  ...(minTargets !== undefined ? { minTargets } : {}),
});

describe('右键确认出牌条件', () => {
  const mine = card(11);
  const other = card(12);
  const target = player(1);
  const targeted = candidate(mine, [target]);
  const fixed = candidate(mine, []);

  it('未选中任何牌：右键不触发', () => {
    expect(canRightClickConfirm('use-card', emptyPlay, targeted, mine.id)).toBe(false);
    expect(canRightClickConfirm('use-card', emptyPlay, fixed, mine.id)).toBe(false);
  });

  it('选中后：右键别的牌不触发，右键选中的牌才触发', () => {
    const selected = pickCard(emptyPlay, mine);
    expect(canRightClickConfirm('use-card', selected, fixed, other.id)).toBe(false);
    expect(canRightClickConfirm('use-card', selected, fixed, mine.id)).toBe(true);
  });

  it('需要目标的牌未选够目标时不可确认，右键不触发；选够后触发', () => {
    const selected = pickCard(emptyPlay, mine);
    expect(canConfirmPlay(targeted, selected)).toBe(false);
    expect(canRightClickConfirm('use-card', selected, targeted, mine.id)).toBe(false);
    const withTarget: PlaySelection = toggleTarget(targeted, selected, target);
    expect(canConfirmPlay(targeted, withTarget)).toBe(true);
    expect(canRightClickConfirm('use-card', withTarget, targeted, mine.id)).toBe(true);
  });

  it('非出牌询问（弃牌/响应/技能选牌等）即使选中也不右键确认', () => {
    const selected = pickCard(emptyPlay, mine);
    for (const kind of ['discard', 'select-cards', 'card', 'skill-invoke', 'player-chosen', undefined]) {
      expect(canRightClickConfirm(kind, selected, fixed, mine.id)).toBe(false);
    }
  });

  it('候选缺失（不可出牌）时不触发', () => {
    const selected = pickCard(emptyPlay, mine);
    expect(canRightClickConfirm('use-card', selected, undefined, mine.id)).toBe(false);
  });
});

describe('悬停信息模型：数据来自 src/data', () => {
  it('武将：名称、势力、体力、技能；主公技只给主公显示', () => {
    const lord = generalTooltip({ generalId: 'caocao', name: '曹操', hp: 3, maxHp: 4, isLord: true });
    expect(lord?.title).toBe('曹操');
    expect(lord?.kind).toContain('主公');
    expect(lord?.subtitle).toBe('势力 魏 · 体力 3 / 4');
    expect(lord?.sections.map((s) => s.heading)).toEqual(['奸雄', '护驾']);
    expect(lord?.sections[0]?.text).toContain('获得造成此伤害的牌');
    expect(lord?.sections[1]?.text).toContain('主公技');
    const subject = generalTooltip({ generalId: 'caocao', name: '曹操', hp: 4, maxHp: 4, isLord: false });
    expect(subject?.sections.map((s) => s.heading)).toEqual(['奸雄']);
    const zhaoyun = generalTooltip({ generalId: 'zhaoyun', name: '赵云', hp: 4, maxHp: 4, isLord: false });
    expect(zhaoyun?.subtitle).toBe('势力 蜀 · 体力 4 / 4');
    expect(zhaoyun?.sections[0]).toMatchObject({ heading: '龙胆' });
    expect(zhaoyun?.sections[0]?.text).toContain('当【闪】');
    expect(generalTooltip({ generalId: '', name: '白板', hp: 4, maxHp: 4, isLord: false })).toBeUndefined();
  });

  it('装备牌：名称、槽位、攻击范围、效果全部来自 cards/equips', () => {
    const qinggang = equipmentTooltip('QinggangSword');
    expect(qinggang.title).toBe('青釭剑');
    expect(qinggang.kind).toBe('装备牌');
    expect(qinggang.subtitle).toBe('武器 · 攻击范围 2');
    expect(qinggang.sections[0]?.heading).toBe('牌面效果');
    expect(qinggang.sections[0]?.text).toContain('无视其防具');
    const eight = equipmentTooltip('EightDiagram');
    expect(eight.title).toBe('八卦阵');
    expect(eight.subtitle).toBe('防具');
    expect(eight.sections[0]?.text).toContain('若结果为红色');
    const horse = equipmentTooltip('ChiTu');
    expect(horse.title).toBe('赤兔');
    expect(horse.subtitle).toBe('进攻马');
    expect(horse.sections[0]?.text).toContain('始终-1');
  });

  it('判定牌：乐不思蜀/闪电查 cards.json，虚拟兵粮寸断查 virtual-cards.json', () => {
    const indulgence = judgmentTooltip('indulgence');
    expect(indulgence.title).toBe('乐不思蜀');
    expect(indulgence.kind).toContain('延时锦囊');
    expect(indulgence.sections[0]?.text).toContain('若结果不为红桃');
    const lightning = judgmentTooltip('lightning');
    expect(lightning.title).toBe('闪电');
    expect(lightning.sections[0]?.text).toContain('黑桃2~9');
    expect(lightning.sections[0]?.text).toContain('雷电伤害');
    const supply = judgmentTooltip('supply_shortage');
    expect(supply.title).toBe('兵粮寸断');
    expect(supply.sections[0]?.text).toContain('若结果不为梅花');
    expect(supply.sections[0]?.text).toContain('跳过摸牌阶段');
  });
});
