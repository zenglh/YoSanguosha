import { describe, expect, it } from 'vitest';
import { AiAgent } from '../src/ai/ai-agent';
import { CardType, EquipSlot, Notify, Phase, Role, Suit, landGeneral, playPhases } from '../src/engine';
import type { Card, SelectCardsRequest } from '../src/engine';
import { logEntries } from '../src/shared/log';
import { askText } from './support/legacy-prompt-adapter';
import { at, give, ofType, scripted, silent, skillOnce, table, used, wear } from './m2-batch5-helpers';

/** phase31 强袭（旧经典）武器成本补齐：手牌武器也可弃；手牌/装备区武器的范围差异与选择路径。 */

describe('强袭 · 武器牌成本支持手牌与装备区', () => {
  it('仅手牌武器（无已装备武器）：可选弃手牌武器造成 1 伤害，不失去体力、武器进弃牌（places=hand）', async () => {
    const a = table(2, 951);
    const dw = at(a.players, 0); const p1 = at(a.players, 1);
    landGeneral(dw, 'dianwei'); p1.maxHp = 4; p1.setHp(4);
    const bow = give(a.room, dw, 'Crossbow', Suit.Club, 1, CardType.Equip);
    expect(dw.equips.size).toBe(0);
    const s = scripted({
      play: skillOnce('qiangxi'),
      choice: (req) => (req.skill === 'qiangxi' ? 'discardWeapon' : (req.choices[0] ?? '')),
      cards: (req) => [req.candidates[0]!],
      pick: (cands, reason) => (reason === 'qiangxi' ? cands[0] ?? null : null),
    });
    dw.agent = s.agent; p1.agent = silent();
    await playPhases(a.room, dw, [Phase.Play]);
    expect(s.choices).toHaveLength(1);
    expect(s.choices[0]).toMatchObject({
      skill: 'qiangxi',
      choices: ['cancel', 'loseHp', 'discardWeapon'],
      data: { canLoseHp: true, canDiscardWeapon: true, handWeapon: true, equipWeapon: false },
    });
    expect(s.cardReqs).toHaveLength(1);
    expect(s.cardReqs[0]).toMatchObject({ reason: 'qiangxi', min: 1, max: 1, purpose: 'cost' });
    expect(s.cardReqs[0]!.candidates.map((c) => c.id)).toEqual([bow.id]);
    expect(dw.hp).toBe(4); // 未失去体力
    expect(dw.equips.size).toBe(0);
    expect(dw.hand).toHaveLength(0);
    expect(p1.hp).toBe(3);
    expect(a.room.discardPile.map((c) => c.id)).toEqual([bow.id]);
    const disc = ofType<{ cards: Card[]; places: string[]; skill?: string }>(a.notes, Notify.CardsDiscarded);
    expect(disc).toHaveLength(1);
    expect(disc[0]?.cards.map((c) => c.id)).toEqual([bow.id]);
    expect(disc[0]?.places).toEqual(['hand']);
    expect(ofType(a.notes, Notify.HpLost)).toEqual([]);
    const rows = used(a.notes, 'qiangxi');
    expect(rows).toHaveLength(1);
    expect(rows[0]?.detail).toMatchObject({ mode: 'discardWeapon', target: p1, card: bow, fromHand: true });
    expect(logEntries(Notify.SkillUsed, { player: dw, skill: 'qiangxi', detail: rows[0]!.detail })[0]?.text)
      .toContain('弃置手牌的武器【诸葛连弩】♣A');
  });

  it('同时有手牌武器与装备区武器：弃手牌武器保留已装备武器与范围；弃装备区武器后原范围外目标不合法', async () => {
    const setup = (seed: number) => {
      const a = table(4, seed);
      const dw = at(a.players, 0); const near = at(a.players, 1); const far = at(a.players, 2);
      landGeneral(dw, 'dianwei'); near.maxHp = 4; near.setHp(4); far.maxHp = 4; far.setHp(4);
      for (const p of a.players) p.agent = silent();
      const equipWeapon = wear(a.room, dw, 'KylinBow', EquipSlot.Weapon, Suit.Heart, 5); // 攻击范围 5
      const handWeapon = give(a.room, dw, 'Crossbow', Suit.Club, 1, CardType.Equip);
      expect(dw.distanceTo(near)).toBe(1); expect(dw.distanceTo(far)).toBe(2);
      expect(dw.attackRange(true)).toBe(5); expect(dw.attackRange(false)).toBe(1);
      return { ...a, dw, near, far, equipWeapon, handWeapon };
    };

    // (a) 弃手牌武器：装备区麒麟弓仍在 → 范围 5，距离 2 的 far 仍合法；选择 far 受击
    {
      const t = setup(953);
      const s = scripted({
        play: skillOnce('qiangxi'),
        choice: (req) => (req.skill === 'qiangxi' ? 'discardWeapon' : (req.choices[0] ?? '')),
        cards: (req) => req.candidates.filter((c) => c.id === t.handWeapon.id),
        pick: (cands, reason) => (reason === 'qiangxi' ? cands.find((p) => p === t.far) ?? null : null),
      });
      t.dw.agent = s.agent;
      await playPhases(t.room, t.dw, [Phase.Play]);
      expect(s.choices[0]?.data).toMatchObject({ handWeapon: true, equipWeapon: true });
      expect(s.cardReqs).toHaveLength(1);
      expect(s.cardReqs[0]!.candidates.map((c) => c.id).sort()).toEqual([t.handWeapon.id, t.equipWeapon.id].sort());
      expect(s.picks[0]?.candidates.map((p) => p.seat).sort()).toEqual([1, 2, 3]);
      expect(t.dw.hp).toBe(4);
      expect(t.dw.equips.get(EquipSlot.Weapon)?.id).toBe(t.equipWeapon.id); // 装备区武器保留
      expect(t.dw.hand.some((c) => c.id === t.handWeapon.id)).toBe(false);
      expect(t.far.hp).toBe(3); expect(t.near.hp).toBe(4);
      expect(t.room.discardPile.map((c) => c.id)).toEqual([t.handWeapon.id]);
      const rows = used(t.notes, 'qiangxi');
      expect(rows[0]?.detail).toMatchObject({ mode: 'discardWeapon', target: t.far, card: t.handWeapon, fromHand: true });
      expect(logEntries(Notify.SkillUsed, { player: t.dw, skill: 'qiangxi', detail: rows[0]!.detail })[0]?.text).toContain('弃置手牌的武器【诸葛连弩】♣A');
    }

    // (b) 弃装备区武器：攻击范围按失去后重算为 1 → 距离 2 的 far 不可选（候选只剩近处），near 受击
    {
      const t = setup(955);
      const s = scripted({
        play: skillOnce('qiangxi'),
        choice: (req) => (req.skill === 'qiangxi' ? 'discardWeapon' : (req.choices[0] ?? '')),
        cards: (req) => req.candidates.filter((c) => c.id === t.equipWeapon.id),
        pick: (cands, reason) => (reason === 'qiangxi' ? cands[0] ?? null : null),
      });
      t.dw.agent = s.agent;
      await playPhases(t.room, t.dw, [Phase.Play]);
      expect(s.picks[0]?.candidates.map((p) => p.seat)).toEqual([1, 3]); // 距离 1 的 1、3 在候选；far(seat2 距离 2) 不在
      expect(s.picks[0]?.candidates.some((p) => p === t.far)).toBe(false);
      expect(t.dw.hp).toBe(4);
      expect(t.dw.equips.has(EquipSlot.Weapon)).toBe(false);
      expect(t.dw.hand.map((c) => c.id)).toEqual([t.handWeapon.id]); // 手牌武器未动
      expect(t.near.hp).toBe(3); expect(t.far.hp).toBe(4);
      expect(t.room.discardPile.map((c) => c.id)).toEqual([t.equipWeapon.id]);
      expect(t.dw.attackRange(true)).toBe(1);
      const disc = ofType<{ cards: Card[]; places: string[] }>(t.notes, Notify.CardsDiscarded);
      expect(disc[0]?.places).toEqual(['equip']);
      const rows = used(t.notes, 'qiangxi');
      expect(rows[0]?.detail).toMatchObject({ mode: 'discardWeapon', target: t.near, card: t.equipWeapon, fromHand: false });
      expect(logEntries(Notify.SkillUsed, { player: t.dw, skill: 'qiangxi', detail: rows[0]!.detail })[0]?.text).toContain('弃置装备区的武器【麒麟弓】♥5');
    }

    // (c) 两者都有但选择失去体力：不问弃哪张武器；范围按现装备武器；武器全保留
    {
      const t = setup(957);
      const s = scripted({
        play: skillOnce('qiangxi'),
        choice: (req) => (req.skill === 'qiangxi' ? 'loseHp' : (req.choices[0] ?? '')),
        pick: (cands, reason) => (reason === 'qiangxi' ? cands.find((p) => p === t.far) ?? null : null),
      });
      t.dw.agent = s.agent;
      await playPhases(t.room, t.dw, [Phase.Play]);
      expect(s.cardReqs).toEqual([]);
      expect(t.dw.hp).toBe(3);
      expect(t.dw.equips.get(EquipSlot.Weapon)?.id).toBe(t.equipWeapon.id);
      expect(t.dw.hand.map((c) => c.id)).toEqual([t.handWeapon.id]);
      expect(t.far.hp).toBe(3); expect(t.near.hp).toBe(4);
      expect(used(t.notes, 'qiangxi')[0]?.detail).toMatchObject({ mode: 'loseHp', target: t.far });
      expect(t.room.discardPile).toHaveLength(0);
    }
  });

  it('两张手牌武器时由玩家挑选具体弃哪张；取消选牌则不扣成本、不造成伤害', async () => {
    const a = table(2, 959);
    const dw = at(a.players, 0); const p1 = at(a.players, 1);
    landGeneral(dw, 'dianwei'); p1.maxHp = 4; p1.setHp(4);
    const w1 = give(a.room, dw, 'Crossbow', Suit.Club, 1, CardType.Equip);
    const w2 = give(a.room, dw, 'Blade', Suit.Spade, 5, CardType.Equip);
    const s = scripted({
      play: skillOnce('qiangxi'),
      choice: (req) => (req.skill === 'qiangxi' ? 'discardWeapon' : (req.choices[0] ?? '')),
      cards: (req) => req.candidates.filter((c) => c.id === w2.id),
      pick: (cands, reason) => (reason === 'qiangxi' ? cands[0] ?? null : null),
    });
    dw.agent = s.agent; p1.agent = silent();
    await playPhases(a.room, dw, [Phase.Play]);
    expect(s.cardReqs[0]!.candidates.map((c) => c.id).sort()).toEqual([w1.id, w2.id].sort());
    expect(dw.hand.map((c) => c.id)).toEqual([w1.id]);
    expect(a.room.discardPile.map((c) => c.id)).toEqual([w2.id]);
    expect(p1.hp).toBe(3);

    // 取消选武器：不弃牌、不失去体力、无伤害、不记次数（按钮仍在）
    const b = table(2, 961);
    const d2 = at(b.players, 0); const q1 = at(b.players, 1);
    landGeneral(d2, 'dianwei'); q1.maxHp = 4; q1.setHp(4);
    const hw = give(b.room, d2, 'Crossbow', Suit.Club, 1, CardType.Equip);
    const rem: SelectCardsRequest[] = [];
    const sc = scripted({
      play: () => (b.room.activeSkillsOf(d2).some((o) => o.skill === 'qiangxi') && rem.length < 2 ? (rem.push({} as SelectCardsRequest), { skill: 'qiangxi' }) : null),
      choice: (req) => (req.skill === 'qiangxi' ? 'discardWeapon' : (req.choices[0] ?? '')),
      cards: (req) => { rem[rem.length - 1] = req; return null; }, // 取消
      pick: (cands, reason) => (reason === 'qiangxi' ? cands[0] ?? null : null),
    });
    d2.agent = sc.agent; q1.agent = silent();
    await playPhases(b.room, d2, [Phase.Play]);
    expect(rem.length).toBeGreaterThanOrEqual(1);
    expect(rem[0]).toMatchObject({ reason: 'qiangxi', min: 1, max: 1 });
    expect([hw.id]).toEqual(d2.hand.map((c) => c.id));
    expect(d2.hp).toBe(4); expect(q1.hp).toBe(4);
    expect(used(b.notes, 'qiangxi')).toEqual([]);
    expect(b.room.discardPile).toHaveLength(0);
    expect(d2.hasUsed('qiangxi')).toBe(false);
  });

  it('AI：仅手牌武器时主动选弃手牌武器造成伤害；两者都有时优先弃手牌武器保留装备区武器与范围', async () => {
    // 仅手牌武器（无装备武器）
    {
      const a = table(2, 963);
      const dw = at(a.players, 0); const p1 = at(a.players, 1);
      landGeneral(dw, 'dianwei'); p1.maxHp = 4; p1.setHp(4);
      dw.role = Role.Rebel; p1.role = Role.Lord; // 敌方目标，简单档会主动攻击
      const hw = give(a.room, dw, 'Crossbow', Suit.Club, 1, CardType.Equip);
      dw.agent = new AiAgent(); p1.agent = silent();
      await playPhases(a.room, dw, [Phase.Play]);
      expect(p1.hp).toBe(3);
      expect(dw.hp).toBe(4);
      expect(dw.hand.some((c) => c.id === hw.id)).toBe(false);
      expect(a.room.discardPile.map((c) => c.id)).toContain(hw.id);
      const rows = used(a.notes, 'qiangxi');
      expect(rows).toHaveLength(1);
      expect(rows[0]?.detail).toMatchObject({ mode: 'discardWeapon', card: hw, fromHand: true, target: p1 });
    }
    // 两者都有：弃手牌 Crossbow，保留装备区麒麟弓（范围仍 5）
    {
      const a = table(4, 965);
      const dw = at(a.players, 0); const p1 = at(a.players, 1);
      landGeneral(dw, 'dianwei'); p1.maxHp = 4; p1.setHp(4);
      dw.role = Role.Rebel; p1.role = Role.Lord; for (const p of a.players) p.agent = silent();
      const eq = wear(a.room, dw, 'KylinBow', EquipSlot.Weapon, Suit.Heart, 5);
      const hw = give(a.room, dw, 'Crossbow', Suit.Club, 1, CardType.Equip);
      dw.agent = new AiAgent();
      await playPhases(a.room, dw, [Phase.Play]);
      expect(dw.hp).toBe(4);
      expect(dw.equips.get(EquipSlot.Weapon)?.id).toBe(eq.id);
      expect(dw.hand.some((c) => c.id === hw.id)).toBe(false);
      expect(a.room.discardPile.map((c) => c.id)).toEqual([hw.id]);
      const rows = used(a.notes, 'qiangxi');
      expect(rows).toHaveLength(1);
      expect(rows[0]?.detail).toMatchObject({ mode: 'discardWeapon', card: hw, fromHand: true });
      expect(p1.hp).toBe(3);
    }
  });

  it('UI：选牌横幅写明选武器牌（手牌或装备区）；成本选项与日志区分手牌/装备区', () => {
    const a = table(2, 967);
    const dw = at(a.players, 0); const p1 = at(a.players, 1);
    const req = { reason: 'qiangxi', candidates: [], min: 1, max: 1, purpose: 'cost' as const };
    const text = askText({ kind: 'select-cards', player: dw, req }, dw).text;
    expect(text).toContain('【强袭】');
    expect(text).toContain('武器牌');
    expect(text).toContain('手牌或装备区');
    expect(text).toContain('取消');
    const waitText = askText({ kind: 'select-cards', player: dw, req }, p1).text;
    expect(waitText).toContain('等待');
    expect(waitText).toContain('【强袭】');
    // 日志：fromHand 决定写「手牌的武器」或「装备区的武器」
    const handLine = logEntries(Notify.SkillUsed, { player: dw, skill: 'qiangxi', detail: { mode: 'discardWeapon', target: p1, card: { id: 1, objectName: 'Crossbow', suit: 'club', number: 1, type: CardType.Equip }, fromHand: true } })[0]?.text ?? '';
    expect(handLine).toBe('你 发动【强袭】（目标：电脑1），弃置手牌的武器【诸葛连弩】♣A');
    const equipLine = logEntries(Notify.SkillUsed, { player: dw, skill: 'qiangxi', detail: { mode: 'discardWeapon', target: p1, card: { id: 1, objectName: 'Crossbow', suit: 'club', number: 1, type: CardType.Equip }, fromHand: false } })[0]?.text ?? '';
    expect(equipLine).toBe('你 发动【强袭】（目标：电脑1），弃置装备区的武器【诸葛连弩】♣A');
  });
});
