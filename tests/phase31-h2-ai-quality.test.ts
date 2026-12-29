import { describe, expect, it } from 'vitest';
import { AiAgent } from '../src/ai/ai-agent';
import { CardType, EquipSlot, Notify, Phase, Role, Suit, landGeneral, playPhases } from '../src/engine';
import type { Player } from '../src/engine';
import { at, give, ofType, silent, table, used, wear } from './m2-batch5-helpers';

/** phase31 H2 两项一般 AI 质量：直谏不选「只能给非友方」的装备空转；结姻/青囊保护关键锦囊装备并按净收益发动 */

describe('H2-1 AI 直谏：只从友方可用装备里挑，不空转重试', () => {
  it('askForCards(zhijian) 过滤掉只能给非友方的装备，选最低成本且确定；无可给友方的牌返回 null', async () => {
    const a = table(3, 971);
    const zhao = at(a.players, 0); const lord = at(a.players, 1); const rebel = at(a.players, 2);
    zhao.role = Role.Loyalist; lord.role = Role.Lord; rebel.role = Role.Rebel;
    landGeneral(zhao, 'erzhang'); landGeneral(lord, 'caocao'); landGeneral(rebel, 'lvbu');
    // 主公防具槽已满（仁王盾）、武器槽空；反贼空（但非友方不可给）
    wear(a.room, lord, 'RenwangShield', EquipSlot.Armor, Suit.Club, 2);
    const armor = give(a.room, zhao, 'EightDiagram', Suit.Spade, 2, CardType.Equip); // 只能给反贼（非友方）→ 必须被过滤
    const bow1 = give(a.room, zhao, 'Crossbow', Suit.Club, 1, CardType.Equip);
    const bow2 = give(a.room, zhao, 'Blade', Suit.Spade, 5, CardType.Equip);
    zhao.phase = Phase.Play;
    const ai = new AiAgent();
    // 候选顺序故意把「只能给非友方」的防具放最前；旧逻辑可能选中它 → 目标选择 null → 整次无进展
    const picked = await ai.askForCards(zhao, { reason: 'zhijian', candidates: [armor, bow2, bow1], min: 1, max: 1, purpose: 'pick' });
    expect(picked?.map((c) => c.id)).toEqual([bow1.id]);
    expect(picked?.some((c) => c.id === armor.id)).toBe(false);
    // 换候选顺序结果不变（按价值 + id 稳定挑选）
    const picked2 = await ai.askForCards(zhao, { reason: 'zhijian', candidates: [bow1, armor, bow2], min: 1, max: 1, purpose: 'pick' });
    expect(picked2?.map((c) => c.id)).toEqual([bow1.id]);
    // 只剩只能给非友方的防具：直接放弃，不选牌、不空转
    expect(await ai.askForCards(zhao, { reason: 'zhijian', candidates: [armor], min: 1, max: 1, purpose: 'pick' })).toBeNull();
    // 目标选择只在友方里挑（反贼虽空槽也不给）
    expect(await ai.askForPlayerChosen(zhao, [lord, rebel], 'zhijian')).toBe(lord);
  });

  it('真实 AI 出牌循环：多件装备时一次选中友方可用武器并送出，不再反复询问空转', async () => {
    const a = table(3, 973);
    const zhao = at(a.players, 0); const lord = at(a.players, 1); const rebel = at(a.players, 2);
    zhao.role = Role.Loyalist; lord.role = Role.Lord; rebel.role = Role.Rebel;
    landGeneral(zhao, 'erzhang'); landGeneral(lord, 'caocao'); landGeneral(rebel, 'lvbu');
    a.room.setDrawPile([]); // 直谏摸牌无牌可摸，便于精确断言手牌
    wear(a.room, lord, 'RenwangShield', EquipSlot.Armor, Suit.Club, 2);
    const armor = give(a.room, zhao, 'EightDiagram', Suit.Spade, 2, CardType.Equip);
    const bow1 = give(a.room, zhao, 'Crossbow', Suit.Club, 1, CardType.Equip);
    const bow2 = give(a.room, zhao, 'Blade', Suit.Spade, 5, CardType.Equip);
    zhao.phase = Phase.Play; a.room.currentPlayer = zhao;
    zhao.agent = new AiAgent(); lord.agent = silent(); rebel.agent = silent();
    await playPhases(a.room, zhao, [Phase.Play]);
    const asks = ofType<{ player: Player; req: { reason?: string; candidates: Array<{ id: number }> } }>(a.notes, Notify.SelectCardsAsked).filter((p) => p.player === zhao);
    expect(asks).toHaveLength(1); // 旧逻辑会在「选中不可给友方的牌→目标 null」上反复重试
    expect(asks[0]!.req.reason).toBe('zhijian');
    expect(asks[0]!.req.candidates.map((c) => c.id)).toContain(armor.id); // 引擎候选含全部有合法目标的装备（反贼空槽也算合法）
    const rows = used(a.notes, 'zhijian');
    expect(rows).toHaveLength(1);
    expect(rows[0]?.detail).toMatchObject({ target: lord, card: bow1, slot: 'weapon' });
    expect(lord.equips.get(EquipSlot.Weapon)?.id).toBe(bow1.id);
    // 防具只可给非友方 / 第二把武器主公武器槽已占 → 两张都留在张昭自己手里（或被他正常装备）；
    // 无论如何绝不落到反贼或在第一次直谏里被送走
    expect([...zhao.hand, ...zhao.equips.values()].map((c) => c.id).sort()).toEqual([armor.id, bow2.id].sort());
    expect(lord.equips.get(EquipSlot.Armor)?.id).not.toBe(armor.id);
    expect(rebel.equips.size).toBe(0);
  });
});

describe('H2-2 AI 结姻/青囊：保留关键锦囊装备，按净收益决定发动', () => {
  it('结姻选牌：桃/正收益锦囊/手牌装备不被烧，只在可弃基本牌里取最低成本两张；无可用成本返回 null', async () => {
    const a = table(2, 975);
    const ssx = at(a.players, 0);
    landGeneral(ssx, 'sunshangxiang'); ssx.phase = Phase.Play;
    const ex = give(a.room, ssx, 'ex_nihilo', Suit.Heart, 7, CardType.Trick);
    const god = give(a.room, ssx, 'god_salvation', Suit.Heart, 1, CardType.Trick);
    const nul = give(a.room, ssx, 'nullification', Suit.Spade, 11, CardType.Trick);
    const grace = give(a.room, ssx, 'amazing_grace', Suit.Heart, 3, CardType.Trick);
    const equip = give(a.room, ssx, 'Crossbow', Suit.Club, 1, CardType.Equip);
    const slash = give(a.room, ssx, 'slash', Suit.Spade, 8);
    const jink = give(a.room, ssx, 'jink', Suit.Diamond, 4);
    const peach = give(a.room, ssx, 'peach', Suit.Heart, 3);
    const ai = new AiAgent();
    // 乱序候选：应选成本最低的两张基本牌（杀5、闪6），绝不选无中/桃园/无懈/五谷/装备/桃
    const picked = await ai.askForCards(ssx, { reason: 'jieyin', candidates: [ex, jink, god, nul, peach, equip, slash, grace], min: 2, max: 2, purpose: 'cost' });
    expect(picked?.map((c) => c.id)).toEqual([slash.id, jink.id]);
    // 只有保留牌：返回 null（不烧）
    expect(await ai.askForCards(ssx, { reason: 'jieyin', candidates: [ex, god, nul, grace, equip], min: 2, max: 2, purpose: 'cost' })).toBeNull();
    // 只有桃和保留牌中的一张可弃：不足两张可弃 → null
    expect(await ai.askForCards(ssx, { reason: 'jieyin', candidates: [peach, ex, nul, equip], min: 2, max: 2, purpose: 'cost' })).toBeNull();
  });

  it('结姻发动：满血三桃对受伤友方主公不发动（净收益为负）；三张闪时仍可援助友方', async () => {
    const make = (seed: number, cards: Array<[string, Suit, number, CardType?]>) => {
      const a = table(3, seed);
      const s = at(a.players, 0); const lord = at(a.players, 1); const r = at(a.players, 2);
      s.role = Role.Loyalist; lord.role = Role.Lord; r.role = Role.Rebel;
      landGeneral(s, 'sunshangxiang'); landGeneral(lord, 'caocao'); landGeneral(r, 'lvbu');
      s.setHp(s.maxHp); lord.setHp(3); // s 满血，友方主公受伤
      for (const [name, suit, n, type] of cards) give(a.room, s, name, suit, n, type ?? CardType.Basic);
      s.phase = Phase.Play; a.room.currentPlayer = s;
      return { ...a, s, lord, r };
    };
    // 满血 3 桃：旧简单档会弃两桃只给主公回 1 点；现在不发动二技
    const peaches = make(977, [['peach', Suit.Heart, 3], ['peach', Suit.Heart, 4], ['peach', Suit.Diamond, 5]]);
    const ai = new AiAgent();
    expect(await ai.askForPlayAction(peaches.s, { candidates: [], activeSkills: peaches.room.activeSkillsOf(peaches.s) })).toBeNull();
    peaches.s.agent = ai; peaches.lord.agent = silent(); peaches.r.agent = silent();
    peaches.room.setDrawPile([]);
    await playPhases(peaches.room, peaches.s, [Phase.Play]);
    expect(used(peaches.notes, 'jieyin')).toEqual([]);
    expect(peaches.s.hand.map((c) => c.objectName)).toEqual(['peach', 'peach', 'peach']);
    expect(peaches.lord.hp).toBe(3); expect(peaches.s.hp).toBe(peaches.s.maxHp);

    // 保留旧口径正例：满血 + 友方受伤 + 3 张闪（成本 12 < 收益 13）→ 发动援助友方
    const jinks = make(979, [['jink', Suit.Diamond, 4], ['jink', Suit.Club, 5], ['jink', Suit.Heart, 6]]);
    expect(await ai.askForPlayAction(jinks.s, { candidates: [], activeSkills: jinks.room.activeSkillsOf(jinks.s) })).toEqual({ skill: 'jieyin' });
    jinks.s.agent = ai; jinks.lord.agent = silent(); jinks.r.agent = silent();
    jinks.room.setDrawPile([]);
    await playPhases(jinks.room, jinks.s, [Phase.Play]);
    expect(used(jinks.notes, 'jieyin')).toHaveLength(1);
    expect((used(jinks.notes, 'jieyin')[0]?.detail.target as Player).seat).toBe(1);
    expect(jinks.s.hand).toHaveLength(1); expect(jinks.lord.hp).toBe(4); // 只剩 1 张闪（桃/关键牌不在其中）
  });

  it('青囊：不烧无中/桃园/无懈/五谷/装备/桃；有低价值基本牌时选它并正常回复', async () => {
    const a = table(3, 981);
    const ht = at(a.players, 0); const lord = at(a.players, 1); const r = at(a.players, 2);
    ht.role = Role.Loyalist; lord.role = Role.Lord; r.role = Role.Rebel;
    landGeneral(ht, 'huatuo'); landGeneral(lord, 'caocao'); landGeneral(r, 'lvbu');
    lord.setHp(3); // 友方主公受伤；华佗满血
    ht.phase = Phase.Play; a.room.currentPlayer = ht;
    const ex = give(a.room, ht, 'ex_nihilo', Suit.Heart, 7, CardType.Trick);
    const god = give(a.room, ht, 'god_salvation', Suit.Heart, 1, CardType.Trick);
    const nul = give(a.room, ht, 'nullification', Suit.Spade, 11, CardType.Trick);
    const grace = give(a.room, ht, 'amazing_grace', Suit.Heart, 3, CardType.Trick);
    const equip = give(a.room, ht, 'Crossbow', Suit.Club, 1, CardType.Equip);
    const peach = give(a.room, ht, 'peach', Suit.Heart, 3);
    const jink = give(a.room, ht, 'jink', Suit.Diamond, 4);
    const ai = new AiAgent();
    // 选牌：乱序候选中只取最低成本的闪（6）；保留无中/桃园/无懈/五谷/装备/桃
    const picked = await ai.askForCards(ht, { reason: 'qingnang', candidates: [ex, peach, god, equip, nul, jink, grace], min: 1, max: 1, purpose: 'cost' });
    expect(picked?.map((c) => c.id)).toEqual([jink.id]);
    // 只有保留牌/桃：返回 null
    expect(await ai.askForCards(ht, { reason: 'qingnang', candidates: [ex, god, nul, grace, equip, peach], min: 1, max: 1, purpose: 'cost' })).toBeNull();
    // 只有保留牌时 AI 不发动青囊（即使友方受伤）
    ht.agent = ai; lord.agent = silent(); r.agent = silent();
    // 先把 jink 以外的牌单独另开一局验证不发动
    const b = table(3, 983);
    const ht2 = at(b.players, 0); const lord2 = at(b.players, 1); const r2 = at(b.players, 2);
    ht2.role = Role.Loyalist; lord2.role = Role.Lord; r2.role = Role.Rebel;
    landGeneral(ht2, 'huatuo'); landGeneral(lord2, 'caocao'); landGeneral(r2, 'lvbu');
    lord2.setHp(3); ht2.phase = Phase.Play;
    give(b.room, ht2, 'ex_nihilo', Suit.Heart, 7, CardType.Trick);
    give(b.room, ht2, 'god_salvation', Suit.Heart, 1, CardType.Trick);
    give(b.room, ht2, 'Crossbow', Suit.Club, 1, CardType.Equip);
    expect(await ai.askForPlayAction(ht2, { candidates: [], activeSkills: b.room.activeSkillsOf(ht2) })).toBeNull();
    // 有闪时发动，选闪弃置，友方回复 1 点；关键牌一张不动
    const c = table(3, 985);
    const ht3 = at(c.players, 0); const lord3 = at(c.players, 1); const r3 = at(c.players, 2);
    ht3.role = Role.Loyalist; lord3.role = Role.Lord; r3.role = Role.Rebel;
    landGeneral(ht3, 'huatuo'); landGeneral(lord3, 'caocao'); landGeneral(r3, 'lvbu');
    c.room.setDrawPile([]);
    lord3.setHp(3);
    const ex3 = give(c.room, ht3, 'ex_nihilo', Suit.Heart, 7, CardType.Trick);
    const nul3 = give(c.room, ht3, 'nullification', Suit.Spade, 11, CardType.Trick);
    const eq3 = give(c.room, ht3, 'Crossbow', Suit.Club, 1, CardType.Equip);
    const jink3 = give(c.room, ht3, 'jink', Suit.Diamond, 4);
    ht3.phase = Phase.Play; c.room.currentPlayer = ht3;
    ht3.agent = new AiAgent(); lord3.agent = silent(); r3.agent = silent();
    await playPhases(c.room, ht3, [Phase.Play]);
    const rows = used(c.notes, 'qingnang');
    expect(rows).toHaveLength(1);
    expect(rows[0]?.detail).toMatchObject({ target: lord3, card: jink3 });
    expect(lord3.hp).toBe(4);
    // 青囊的弃牌事件只有 jink 一张（弃后可能被后续无中洗回/摸走，不查弃牌堆终态）；关键牌绝不被青囊弃置
    const disc = ofType<{ cards: Array<{ id: number }>; skill?: string }>(c.notes, Notify.CardsDiscarded).filter((p) => p.skill === 'qingnang');
    expect(disc).toHaveLength(1);
    expect(disc[0]!.cards.map((x) => x.id)).toEqual([jink3.id]);
    // 无中/无懈/装备未被任何方式弃置：无中若被使用则仍在自己手中或已正常结算；无懈与装备仍在牌区
    const discardedIds = ofType<{ cards: Array<{ id: number }>; skill?: string }>(c.notes, Notify.CardsDiscarded).filter((p) => p.skill !== 'qingnang' && p.skill !== undefined).flatMap((p) => p.cards.map((x) => x.id));
    expect(discardedIds).not.toContain(ex3.id);
    expect(discardedIds).not.toContain(nul3.id);
    expect(discardedIds).not.toContain(eq3.id);
    const ownedIds = [...ht3.hand, ...ht3.equips.values()].map((x) => x.id);
    expect(ownedIds).toContain(nul3.id);
    expect(ownedIds).toContain(eq3.id);
    expect(ex.id).toBeGreaterThan(0); expect(jink.id).toBeGreaterThan(0);
  });
});
