import { describe, expect, it } from 'vitest';
import { AiAgent } from '../src/ai/ai-agent';
import { CardType, EquipSlot, Notify, Phase, Suit, landGeneral } from '../src/engine';
import type { Card, Player } from '../src/engine';
import { at, give, ofType, silent, table, wear } from './m2-batch5-helpers';

/**
 * phase32 P4A 复验修复回归：
 * - R1：响应式 ViewAs（武圣/倾国/看破/龙胆/急救）与丈八蛇矛的源牌选择走与主动转化相同的
 *   `subcardCost` 成本表（基本杀/闪优先，桃/正收益锦囊/装备最后）；无低值源牌时 AI 不为普通
 *   响应烧受保护牌；急救濒死保留「救命可用受保护红牌」的例外。
 * - N2：借刀杀人在 `onUse` 收敛目标之前先完整校验原始两个目标；越界靶子直接拒绝且零副作用。
 */

describe('P4A-R1 响应式 ViewAs 源牌成本', () => {
  const wushengInvoke = { askedPattern: 'slash', hasReal: false, targetName: 'slash' };

  it('武圣响应：红【无中生有】+红【闪】时先用【闪】当杀，不烧无中（任意手牌顺序）；已装备红坐骑也不先烧', async () => {
    for (const reverse of [false, true]) {
      const a = table(2, 1501);
      const gy = at(a.players, 0);
      landGeneral(gy, 'guanyu');
      gy.phase = Phase.Play;
      a.room.currentPlayer = gy;
      const wuzhong = give(a.room, gy, 'ex_nihilo', Suit.Heart, 7, CardType.Trick);
      const peach = give(a.room, gy, 'peach', Suit.Diamond, 3);
      const jink = give(a.room, gy, 'jink', Suit.Diamond, 6);
      const horse = wear(a.room, gy, 'ChiTu', EquipSlot.OffensiveHorse, Suit.Heart, 5); // 红色已装备坐骑
      const candidates = reverse ? [horse, peach, wuzhong, jink] : [wuzhong, jink, horse, peach];
      const agent = new AiAgent();
      expect(await agent.askForSkillInvoke(gy, 'wusheng', wushengInvoke)).toBe(true);
      const picked = await agent.askForDiscard(gy, {
        count: 1,
        candidates,
        reason: 'wusheng',
        purpose: 'viewAs',
        asCard: 'slash',
        allowCancel: true,
      });
      expect(picked.map((c) => c.id), `reverse=${reverse}`).toEqual([jink.id]);
    }
    // 桃 + 闪：先用闪
    const b = table(2, 1502);
    const gy2 = at(b.players, 0);
    landGeneral(gy2, 'guanyu');
    const peach = give(b.room, gy2, 'peach', Suit.Heart, 3);
    const jink = give(b.room, gy2, 'jink', Suit.Diamond, 6);
    const agent = new AiAgent();
    const picked = await agent.askForDiscard(gy2, {
      count: 1,
      candidates: [peach, jink],
      reason: 'wusheng',
      purpose: 'viewAs',
      asCard: 'slash',
      allowCancel: true,
    });
    expect(picked.map((c) => c.id)).toEqual([jink.id]);
  });

  it('武圣响应：手里只有红【无中】+红【桃】+已装备红坐骑（无红杀/闪）时 AI 拒绝发动，不烧受保护牌', async () => {
    const a = table(2, 1503);
    const gy = at(a.players, 0);
    landGeneral(gy, 'guanyu');
    give(a.room, gy, 'ex_nihilo', Suit.Heart, 7, CardType.Trick);
    give(a.room, gy, 'god_salvation', Suit.Heart, 1, CardType.Trick);
    give(a.room, gy, 'peach', Suit.Heart, 3);
    wear(a.room, gy, 'ChiTu', EquipSlot.OffensiveHorse, Suit.Heart, 5);
    const agent = new AiAgent();
    expect(await agent.askForSkillInvoke(gy, 'wusheng', wushengInvoke)).toBe(false);
    // 倾国/看破：只有黑桃锦囊/黑桃装备时同样不为普通响应烧掉它们
    const b = table(2, 1504);
    const zj = at(b.players, 0);
    landGeneral(zj, 'zhenji');
    give(b.room, zj, 'snatch', Suit.Spade, 3, CardType.Trick);
    wear(b.room, zj, 'EightDiagram', EquipSlot.Armor, Suit.Spade, 2);
    expect(await agent.askForSkillInvoke(zj, 'qingguo', { askedPattern: 'jink', hasReal: false, targetName: 'jink' })).toBe(false);
    expect(await agent.askForSkillInvoke(zj, 'kanpo', { askedPattern: 'nullification', hasReal: false, targetName: 'nullification', context: { kind: 'nullify' } })).toBe(false);
    // 有黑桃基本【杀】时倾国/看破可以发动（成本有限）
    give(b.room, zj, 'slash', Suit.Spade, 8);
    expect(await agent.askForSkillInvoke(zj, 'qingguo', { askedPattern: 'jink', hasReal: false, targetName: 'jink' })).toBe(true);
  });

  it('急救例外：濒死时即使只剩受保护的红色牌（红桃【桃】/红装备）也允许发动；源牌仍按成本排序（红闪先于红桃/红装备）', async () => {
    const a = table(2, 1505);
    const ht = at(a.players, 0);
    landGeneral(ht, 'huatuo');
    const peach = give(a.room, ht, 'peach', Suit.Heart, 3);
    const jink = give(a.room, ht, 'jink', Suit.Heart, 6);
    const horse = wear(a.room, ht, 'ChiTu', EquipSlot.OffensiveHorse, Suit.Heart, 5);
    const agent = new AiAgent();
    expect(await agent.askForSkillInvoke(ht, 'jijiu', { beneficiary: ht, askedPattern: 'peach', hasReal: false, targetName: 'peach' })).toBe(true);
    const picked = await agent.askForDiscard(ht, {
      count: 1,
      candidates: [peach, horse, jink],
      reason: 'jijiu',
      purpose: 'viewAs',
      asCard: 'peach',
      allowCancel: true,
    });
    expect(picked.map((c) => c.id)).toEqual([jink.id]); // 红桃【闪】成本 3 < 受保护的桃/装备
    // 只有红桃【桃】与红装备：仍允许发动，选源牌时桃(1010)先于已装备坐骑(1104)
    const b = table(2, 1506);
    const ht2 = at(b.players, 0);
    landGeneral(ht2, 'huatuo');
    const peach2 = give(b.room, ht2, 'peach', Suit.Heart, 3);
    const horse2 = wear(b.room, ht2, 'ChiTu', EquipSlot.OffensiveHorse, Suit.Heart, 5);
    expect(await agent.askForSkillInvoke(ht2, 'jijiu', { beneficiary: ht2, askedPattern: 'peach', hasReal: false, targetName: 'peach' })).toBe(true);
    const picked2 = await agent.askForDiscard(ht2, {
      count: 1,
      candidates: [horse2, peach2],
      reason: 'jijiu',
      purpose: 'viewAs',
      asCard: 'peach',
      allowCancel: true,
    });
    expect(picked2.map((c) => c.id)).toEqual([peach2.id]);
  });

  it('丈八蛇矛响应选两张源牌：低值基本牌优先，受保护牌与已装备牌排在最后', async () => {
    const a = table(2, 1507);
    const zf = at(a.players, 0);
    landGeneral(zf, 'zhangfei');
    const peach = give(a.room, zf, 'peach', Suit.Heart, 3);
    const trick = give(a.room, zf, 'ex_nihilo', Suit.Heart, 7, CardType.Trick);
    const slash = give(a.room, zf, 'slash', Suit.Club, 8);
    const jink = give(a.room, zf, 'jink', Suit.Diamond, 6);
    const picked = await new AiAgent().askForDiscard(zf, {
      count: 2,
      candidates: [peach, trick, slash, jink],
      reason: 'Spear',
      purpose: 'viewAs',
      asCard: 'slash',
      allowCancel: true,
    });
    expect(picked.map((c) => c.id).sort()).toEqual([slash.id, jink.id].sort());
  });
});

describe('P4A-N2 借刀杀人原始目标完整校验', () => {
  const setup = (seed: number) => {
    const a = table(4, seed);
    const p0 = at(a.players, 0);
    const killer = at(a.players, 1);
    const near = at(a.players, 2);
    const far = at(a.players, 3);
    for (const p of a.players) p.agent = silent();
    p0.phase = Phase.Play;
    a.room.currentPlayer = p0;
    const weapon = wear(a.room, killer, 'Crossbow', EquipSlot.Weapon, Suit.Club, 1); // 攻击范围 1
    const col = give(a.room, p0, 'collateral', Suit.Spade, 1, CardType.Trick);
    return { ...a, p0, killer, near, far, weapon, col };
  };

  it('靶子越界（范围 1 的杀手指向距离 2 的 P3）：入口直接抛错，零副作用（杀手保留武器、借刀仍在手、无 CardUsed）', async () => {
    const t = setup(1601);
    expect(t.killer.attackRange()).toBe(1);
    expect(t.killer.distanceTo(t.far)).toBe(2);
    t.notes.length = 0;
    await expect(t.room.useCard({ from: t.p0, card: t.col, to: [t.killer, t.far], reason: 'play' as never })).rejects.toThrow();
    expect(t.killer.equips.get(EquipSlot.Weapon)?.id).toBe(t.weapon.id);
    expect(t.p0.hand.map((c) => c.id)).toContain(t.col.id);
    expect(ofType(t.notes, Notify.CardUsed)).toHaveLength(0);
    expect(t.p0.hand).toHaveLength(1); // 没有任何牌被移动出来
  });

  it('合法范围（距离 1 的 P2）：正常结算；无【杀】可出则交出武器', async () => {
    const t = setup(1602);
    expect(t.killer.distanceTo(t.near)).toBe(1);
    t.notes.length = 0;
    await t.room.useCard({ from: t.p0, card: t.col, to: [t.killer, t.near], reason: 'play' as never });
    expect(t.killer.equips.get(EquipSlot.Weapon)).toBeUndefined();
    expect(t.p0.hand.map((c) => c.id)).toContain(t.weapon.id);
    const used = ofType<{ card?: Card; player?: Player }>(t.notes, Notify.CardUsed);
    expect(used.some((u) => u.card?.id === t.col.id)).toBe(true);
  });
});
