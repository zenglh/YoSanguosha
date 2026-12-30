import { describe, expect, it } from 'vitest';
import { AiAgent } from '../src/ai/ai-agent';
import {
  CardType, EquipSlot, Notify, Phase, Role, Suit, landGeneral, playPhases,
} from '../src/engine';
import type { Card, CardRequest, Player } from '../src/engine';
import { logEntries } from '../src/shared/log';
import { activeNames, at, give, ofType, scripted, silent, skillOnce, stack, table, used, wear } from './m2-batch5-helpers';

// ── 直谏 ──────────────────────────────────────────────────────────────────

describe('张昭＆张纮 · 直谏', () => {
  it('将手牌装备置入其他角色对应空槽（真实移动/装备变化）然后摸一张；不限次可连续发动；不含装备区已有牌', async () => {
    const a = table(2, 51);
    const ez = at(a.players, 0); const p1 = at(a.players, 1);
    landGeneral(ez, 'erzhang');
    // 张昭＆张纮自己已穿一件防具（装备区牌不能被直谏送出）
    const ownArmor = wear(a.room, ez, 'EightDiagram', EquipSlot.Armor, Suit.Spade, 2);
    const bow = give(a.room, ez, 'Crossbow', Suit.Club, 1, CardType.Equip);
    const shield = give(a.room, ez, 'RenwangShield', Suit.Club, 2, CardType.Equip);
    const slash = give(a.room, ez, 'slash', Suit.Spade, 7);
    const [d1, d2] = stack(a.room, [['jink', Suit.Diamond, 4], ['jink', Suit.Heart, 5]]);
    const order = [bow, shield];
    let call = 0;
    const s = scripted({
      play: (req) => {
        if (call < 2 && req.activeSkills.some((o) => o.skill === 'zhijian')) {
          call += 1;
          return { skill: 'zhijian' };
        }
        return null;
      },
      cards: (req) => {
        // 候选只含手牌装备（不含装备区的八卦阵、不含普通手牌杀）；第二次只剩未送出的那张
        const remaining = order.map((card) => card.id).sort();
        expect(req.candidates.map((c) => c.id).sort()).toEqual(remaining);
        const next = order.shift();
        return next ? [next] : null;
      },
      pick: (cands, reason) => (reason === 'zhijian' ? cands[0] ?? null : null),
    });
    ez.agent = s.agent; p1.agent = silent();
    await playPhases(a.room, ez, [Phase.Play]);
    expect(s.cardReqs).toHaveLength(2);
    expect(s.cardReqs.every((r) => r.reason === 'zhijian' && r.min === 1 && r.max === 1)).toBe(true);
    expect(p1.equips.get(EquipSlot.Weapon)?.id).toBe(bow.id);
    expect(p1.equips.get(EquipSlot.Armor)?.id).toBe(shield.id);
    // 自己的装备区原防具未动；手牌：杀 + 两次摸到的牌
    expect(ez.equips.get(EquipSlot.Armor)?.id).toBe(ownArmor.id);
    expect(ez.hand.map((c) => c.id)).toEqual([slash.id, d1!.id, d2!.id].sort((x, y) => x - y));
    // 每次发动后按钮仍在（无次数限制），两张都给完后消失
    expect(s.plays.length).toBe(3);
    expect(s.plays[0]?.activeSkills.map((o) => o.skill)).toEqual(['zhijian']);
    expect(s.plays[1]?.activeSkills.map((o) => o.skill)).toEqual(['zhijian']);
    expect(s.plays[2]?.activeSkills.map((o) => o.skill)).toEqual([]);
    const rows = used(a.notes, 'zhijian');
    expect(rows).toHaveLength(2);
    expect(rows[0]?.detail).toMatchObject({ target: p1, card: bow, slot: 'weapon' });
    expect(rows[1]?.detail).toMatchObject({ target: p1, card: shield, slot: 'armor' });
    const equips = ofType<{ player: Player; card: Card; replaced?: Card }>(a.notes, Notify.EquipChanged);
    expect(equips.map((e) => e.card.id)).toEqual([bow.id, shield.id]);
    expect(equips.every((e) => e.player === p1 && e.replaced === undefined)).toBe(true);
    expect(ofType<{ player: Player; cards: Card[] }>(a.notes, Notify.CardsDrawn).filter((d) => d.player === ez).map((d) => d.cards.map((c) => c.id))).toEqual([[d1!.id], [d2!.id]]);
    // 日志：发动行公开牌面与槽位；装备变化行；摸牌对本人隐私
    const line = logEntries(Notify.SkillUsed, { player: ez, skill: 'zhijian', detail: rows[0]!.detail })[0]?.text ?? '';
    expect(line).toContain('发动【直谏】');
    expect(line).toContain('【诸葛连弩】♣A');
    expect(line).toContain('电脑1 的装备区（武器）');
    expect(line).toContain('然后摸一张牌');
    const equipLine = logEntries(Notify.EquipChanged, { player: p1, card: bow })[0]?.text ?? '';
    expect(equipLine).toContain('电脑1 装备了【诸葛连弩】♣A（武器）');
    const mine = logEntries(Notify.CardsDrawn, { player: ez, cards: [d1!] }, { human: ez })[0]?.text ?? '';
    const otherView = logEntries(Notify.CardsDrawn, { player: ez, cards: [d1!] }, { human: p1 })[0]?.text ?? '';
    expect(mine).toContain('【闪】♦4');
    expect(otherView).toBe('你 摸了 1 张牌');
  });

  it('不得替换已有装备：目标对应槽位已满时不在候选；只给有合法目标的装备牌；手牌无装备/取消均不结算', async () => {
    // 3 人：p1 武器槽已占，p2 空。直谏目标候选只含 p2
    const a = table(3, 52);
    const ez = at(a.players, 0); const p1 = at(a.players, 1); const p2 = at(a.players, 2);
    landGeneral(ez, 'erzhang');
    const existing = wear(a.room, p1, 'KylinBow', EquipSlot.Weapon, Suit.Heart, 5);
    const bow = give(a.room, ez, 'Crossbow', Suit.Club, 1, CardType.Equip);
    const shield = give(a.room, ez, 'RenwangShield', Suit.Club, 2, CardType.Equip);
    // p2 武器槽空、防具槽空 → 两张都可给；p1 武器满、防具空 → 只有防具可给 p1
    const s = scripted({
      play: skillOnce('zhijian'),
      cards: (req) => [req.candidates.find((c) => c.id === bow.id) ?? req.candidates[0]!],
      pick: (cands, reason) => (reason === 'zhijian' ? cands.find((p) => p === p1) ?? cands[0] ?? null : null),
    });
    ez.agent = s.agent; p1.agent = silent(); p2.agent = silent();
    await playPhases(a.room, ez, [Phase.Play]);
    expect(s.cardReqs[0]?.candidates.map((c) => c.id).sort()).toEqual([bow.id, shield.id].sort());
    // 选的是武器牌 Crossbow：p1 武器槽已满，候选只剩 p2
    expect(s.picks[0]?.candidates.map((p) => p.seat)).toEqual([2]);
    expect(p1.equips.get(EquipSlot.Weapon)?.id).toBe(existing.id); // 未被替换
    expect(p2.equips.get(EquipSlot.Weapon)?.id).toBe(bow.id);

    // 目标唯一的其他角色武器已满，手里只有武器装备：按钮不出现（不能替换）
    const b = table(2, 53);
    const ez2 = at(b.players, 0); const q = at(b.players, 1);
    landGeneral(ez2, 'erzhang');
    wear(b.room, q, 'KylinBow', EquipSlot.Weapon, Suit.Heart, 5);
    give(b.room, ez2, 'Crossbow', Suit.Club, 1, CardType.Equip);
    ez2.phase = Phase.Play;
    expect(b.room.activeSkillsOf(ez2).map((o) => o.skill)).toEqual([]);
    // 再加一张防具（对应槽空）→ 按钮出现；选牌候选只列有合法目标的防具牌
    const armor = give(b.room, ez2, 'EightDiagram', Suit.Spade, 2, CardType.Equip);
    expect(b.room.activeSkillsOf(ez2).map((o) => o.skill)).toEqual(['zhijian']);
    ez2.agent = scripted({ play: skillOnce('zhijian'), cards: (req) => { expect(req.candidates.map((c) => c.id)).toEqual([armor.id]); return [armor]; }, pick: (c) => c[0] ?? null }).agent;
    q.agent = silent();
    stack(b.room, [['jink', Suit.Diamond, 4]]);
    await playPhases(b.room, ez2, [Phase.Play]);
    expect(q.equips.get(EquipSlot.Weapon)?.objectName).toBe('KylinBow');
    expect(q.equips.get(EquipSlot.Armor)?.id).toBe(armor.id);

    // 手牌没有装备（只有装备区的牌）→ 不可发动
    const c = table(2, 54);
    const ez3 = at(c.players, 0);
    landGeneral(ez3, 'erzhang');
    wear(c.room, ez3, 'Crossbow', EquipSlot.Weapon, Suit.Club, 1);
    give(c.room, ez3, 'slash', Suit.Spade, 7);
    ez3.phase = Phase.Play;
    expect(c.room.activeSkillsOf(ez3).map((o) => o.skill)).toEqual([]);

    // 取消（选牌 null / 选目标 null）：不移动不摸牌不记次数；按钮仍在
    for (const cancelAt of ['cards', 'pick'] as const) {
      const d = table(2, 55);
      const ez4 = at(d.players, 0); const t4 = at(d.players, 1);
      landGeneral(ez4, 'erzhang');
      const g = give(d.room, ez4, 'Crossbow', Suit.Club, 1, CardType.Equip);
      stack(d.room, [['jink', Suit.Diamond, 4]]);
      const sd = scripted({
        play: skillOnce('zhijian'),
        cards: (req) => (cancelAt === 'cards' ? null : [req.candidates[0]!]),
        pick: () => (cancelAt === 'pick' ? null : t4),
      });
      ez4.agent = sd.agent; t4.agent = silent();
      await playPhases(d.room, ez4, [Phase.Play]);
      expect(ez4.hand.map((x) => x.id)).toEqual([g.id]);
      expect(t4.equips.size).toBe(0);
      expect(used(d.notes, 'zhijian')).toEqual([]);
      expect(activeNames(sd.plays, 1)).toEqual(['zhijian']);
    }
  });

  it('AI：只给已知友方的空槽（避免资敌）；1v1/只有敌方可用时不发动', async () => {
    // 3 人：忠臣张昭＆张纮，主公友方武器槽空，反贼槽也空 → 只给主公
    const a = table(3, 56);
    const ez = at(a.players, 0); const lord = at(a.players, 1); const rebel = at(a.players, 2);
    ez.role = Role.Loyalist; lord.role = Role.Lord; rebel.role = Role.Rebel;
    landGeneral(ez, 'erzhang'); landGeneral(lord, 'caocao'); landGeneral(rebel, 'lvbu');
    const bow = give(a.room, ez, 'Crossbow', Suit.Club, 1, CardType.Equip);
    const [top] = stack(a.room, [['jink', Suit.Diamond, 4]]);
    ez.agent = new AiAgent(); lord.agent = silent(); rebel.agent = silent();
    await playPhases(a.room, ez, [Phase.Play]);
    expect(used(a.notes, 'zhijian')).toHaveLength(1);
    expect((used(a.notes, 'zhijian')[0]?.detail.target as Player).seat).toBe(1);
    expect((used(a.notes, 'zhijian')[0]?.detail.target as Player).isLord).toBe(true);
    expect(lord.equips.get(EquipSlot.Weapon)?.id).toBe(bow.id);
    expect(rebel.equips.size).toBe(0);
    expect(ez.hand.map((c) => c.id)).toContain(top!.id); // 摸了一张

    // 1v1：唯一其他角色是敌方 → AI 不发（引擎合法但资敌）
    const b = table(2, 57);
    const ez2 = at(b.players, 0); const enemy = at(b.players, 1);
    ez2.role = Role.Rebel; enemy.role = Role.Lord;
    landGeneral(ez2, 'erzhang');
    give(b.room, ez2, 'Crossbow', Suit.Club, 1, CardType.Equip);
    ez2.phase = Phase.Play;
    expect(b.room.activeSkillsOf(ez2).map((o) => o.skill)).toEqual(['zhijian']); // 引擎合法
    expect(await new AiAgent().askForPlayAction(ez2, { candidates: [], activeSkills: b.room.activeSkillsOf(ez2) })).toBeNull();
    expect(await new AiAgent().askForPlayerChosen(ez2, [enemy], 'zhijian')).toBeNull();

    // 3 人：友方主公武器槽已满，只有反贼槽空 → AI 仍不发
    const c = table(3, 58);
    const ez3 = at(c.players, 0); const l3 = at(c.players, 1); const r3 = at(c.players, 2);
    ez3.role = Role.Loyalist; l3.role = Role.Lord; r3.role = Role.Rebel;
    landGeneral(ez3, 'erzhang'); landGeneral(l3, 'caocao'); landGeneral(r3, 'lvbu');
    wear(c.room, l3, 'KylinBow', EquipSlot.Weapon, Suit.Heart, 5);
    give(c.room, ez3, 'Crossbow', Suit.Club, 1, CardType.Equip);
    ez3.phase = Phase.Play;
    expect(await new AiAgent().askForPlayAction(ez3, { candidates: [], activeSkills: c.room.activeSkillsOf(ez3) })).toBeNull();
  });
});

// ── 青囊 ──────────────────────────────────────────────────────────────────

describe('华佗 · 青囊', () => {
  it('弃一张手牌（仅手牌）令自己回复1点体力；成本先弃再回复；每阶段限一次', async () => {
    const a = table(2, 61);
    const ht = at(a.players, 0); const p1 = at(a.players, 1);
    landGeneral(ht, 'huatuo'); // 急救 + 青囊
    ht.setHp(2);
    const peach = give(a.room, ht, 'peach', Suit.Heart, 3);
    const slash = give(a.room, ht, 'slash', Suit.Spade, 7);
    wear(a.room, ht, 'Crossbow', EquipSlot.Weapon, Suit.Club, 1); // 装备区牌不得作为青囊成本
    const s = scripted({
      play: skillOnce('qingnang'),
      cards: (req) => {
        expect(req).toMatchObject({ reason: 'qingnang', min: 1, max: 1, purpose: 'cost' });
        expect(req.candidates.map((c) => c.id)).toEqual([peach.id, slash.id]); // 不含装备区
        return [peach];
      },
      pick: (cands, reason) => (reason === 'qingnang' ? cands.find((p) => p === ht) ?? null : null),
    });
    ht.agent = s.agent; p1.agent = silent();
    await playPhases(a.room, ht, [Phase.Play]);
    expect(s.picks[0]?.candidates.map((p) => p.seat)).toEqual([0, 1]); // 任一存活角色，含自己
    expect(ht.hp).toBe(3);
    expect(ht.hand.map((c) => c.id)).toEqual([slash.id]);
    expect(a.room.discardPile.map((c) => c.id)).toEqual([peach.id]);
    const disc = ofType<{ cards: Card[]; places: string[]; skill?: string }>(a.notes, Notify.CardsDiscarded);
    expect(disc[0]).toMatchObject({ skill: 'qingnang' });
    expect(disc[0]?.cards.map((c) => c.id)).toEqual([peach.id]);
    expect(disc[0]?.places).toEqual(['hand']);
    const heals = ofType<{ player: Player; amount: number; source?: string }>(a.notes, Notify.HpRecovered);
    expect(heals.map((h) => [h.player.name, h.amount, h.source])).toEqual([['你', 1, 'qingnang']]);
    const rows = used(a.notes, 'qingnang');
    expect(rows).toHaveLength(1); // 有实际回复：不另发 result 行
    expect(rows[0]?.detail).toMatchObject({ target: ht, card: peach });
    expect(activeNames(s.plays, 0)).toEqual(['qingnang']);
    expect(activeNames(s.plays, 1)).toEqual([]);
    const line = logEntries(Notify.SkillUsed, { player: ht, skill: 'qingnang', detail: rows[0]!.detail })[0]?.text ?? '';
    expect(line).toContain('发动【青囊】');
    expect(line).toContain('弃置手牌【桃】♥3');
    expect(line).toContain('令 你 回复 1 点体力');
    expect(logEntries(Notify.HpRecovered, { player: ht, amount: 1, requested: 1, hpBefore: 2, hpAfter: 3, source: 'qingnang' })[0]?.text).toContain('【青囊】');
  });

  it('旧经典口径：任一存活角色均可（含自己/满血角色/敌方）；满血可发动但实际回复0并写日志；成本照付', async () => {
    // 满血目标（其他角色）：合法、弃牌成本照付、无实际回复
    const a = table(2, 62);
    const ht = at(a.players, 0); const p1 = at(a.players, 1);
    landGeneral(ht, 'huatuo'); // 3/3 满血
    p1.maxHp = 4; p1.setHp(4);
    const cost = give(a.room, ht, 'slash', Suit.Spade, 7);
    const s = scripted({
      play: skillOnce('qingnang'),
      cards: (req) => [req.candidates[0]!],
      pick: (cands, reason) => (reason === 'qingnang' ? cands.find((p) => p.seat === 1) ?? null : null),
    });
    ht.agent = s.agent; p1.agent = silent();
    await playPhases(a.room, ht, [Phase.Play]);
    expect(ht.hand).toHaveLength(0);
    expect(a.room.discardPile.map((c) => c.id)).toEqual([cost.id]);
    expect(p1.hp).toBe(4);
    expect(ht.hp).toBe(3);
    expect(ofType(a.notes, Notify.HpRecovered)).toEqual([]);
    const rows = used(a.notes, 'qingnang');
    expect(rows.map((r) => r.detail.phase)).toEqual([undefined, 'result']);
    expect(rows[1]?.detail).toMatchObject({ phase: 'result', target: p1, recovered: 0 });
    const fullLine = logEntries(Notify.SkillUsed, { player: ht, skill: 'qingnang', detail: rows[1]!.detail })[0]?.text ?? '';
    expect(fullLine).toContain('体力已满');
    expect(fullLine).toContain('未实际回复体力');

    // 对已受伤的敌方也可发动（合法）——引擎不按关系禁止；AI 才不资敌
    const b = table(2, 63);
    const ht2 = at(b.players, 0); const enemy = at(b.players, 1);
    landGeneral(ht2, 'huatuo'); enemy.setHp(2);
    give(b.room, ht2, 'jink', Suit.Diamond, 4);
    ht2.agent = scripted({ play: skillOnce('qingnang'), cards: (req) => [req.candidates[0]!], pick: (cands) => cands.find((p) => p === enemy) ?? null }).agent;
    enemy.agent = silent();
    await playPhases(b.room, ht2, [Phase.Play]);
    expect(enemy.hp).toBe(3);
    expect(ht2.hp).toBe(3); // 自己满血，未回复
    expect(ofType<{ player: Player; source?: string }>(b.notes, Notify.HpRecovered).map((h) => [h.player.name, h.source])).toEqual([['电脑1', 'qingnang']]);
  });

  it('手牌为空（只有装备区牌）不可发动；取消不弃牌不回复不记次数；第二阶段刷新', async () => {
    const a = table(2, 64);
    const ht = at(a.players, 0);
    landGeneral(ht, 'huatuo');
    wear(a.room, ht, 'Crossbow', EquipSlot.Weapon, Suit.Club, 1);
    ht.phase = Phase.Play;
    expect(a.room.activeSkillsOf(ht).map((o) => o.skill)).toEqual([]);

    for (const cancelAt of ['cards', 'pick'] as const) {
      const b = table(2, 65);
      const h = at(b.players, 0); const t = at(b.players, 1);
      landGeneral(h, 'huatuo'); h.setHp(2);
      const c1 = give(b.room, h, 'slash', Suit.Spade, 7);
      const sb = scripted({
        play: skillOnce('qingnang'),
        cards: (req) => (cancelAt === 'cards' ? null : [req.candidates[0]!]),
        pick: () => (cancelAt === 'pick' ? null : h),
      });
      h.agent = sb.agent; t.agent = silent();
      await playPhases(b.room, h, [Phase.Play]);
      expect(h.hp).toBe(2);
      expect(h.hand.map((x) => x.id)).toEqual([c1.id]);
      expect(used(b.notes, 'qingnang')).toEqual([]);
      expect(activeNames(sb.plays, 1)).toEqual(['qingnang']);
    }

    // 两次出牌阶段刷新
    const c = table(2, 66);
    const h2 = at(c.players, 0);
    landGeneral(h2, 'huatuo');
    h2.setHp(1);
    give(c.room, h2, 'jink', Suit.Diamond, 4);
    give(c.room, h2, 'peach', Suit.Heart, 3);
    const sc = scripted({ play: skillOnce('qingnang'), cards: (req) => [req.candidates[0]!], pick: (cands) => cands.find((p) => p === h2) ?? null });
    h2.agent = sc.agent;
    await playPhases(c.room, h2, [Phase.Play]);
    expect(used(c.notes, 'qingnang')).toHaveLength(1);
    h2.setHp(1);
    h2.agent = scripted({ play: skillOnce('qingnang'), cards: (req) => [req.candidates[0]!], pick: (cands) => cands.find((p) => p === h2) ?? null }).agent;
    await playPhases(c.room, h2, [Phase.Play]);
    expect(used(c.notes, 'qingnang')).toHaveLength(2);
  });

  it('AI：自己受伤先救自己；否则救受伤友方；满血时不空放、不救明确敌方', async () => {
    // 1v1：唯一对手是敌方；华佗自己受伤 → 只对自己用
    const a = table(2, 67);
    const ht = at(a.players, 0); const e = at(a.players, 1);
    ht.role = Role.Lord; e.role = Role.Rebel;
    landGeneral(ht, 'huatuo'); ht.setHp(2);
    const junk = give(a.room, ht, 'jink', Suit.Diamond, 4);
    ht.agent = new AiAgent(); e.agent = silent(); a.room.setDrawPile([]);
    await playPhases(a.room, ht, [Phase.Play]);
    expect(ht.hp).toBe(3);
    expect(a.room.discardPile.map((c) => c.id)).toEqual([junk.id]);
    expect(used(a.notes, 'qingnang')).toHaveLength(1);
    expect((used(a.notes, 'qingnang')[0]?.detail.target as Player).seat).toBe(0);

    // 华佗满血、敌方受伤：有合法按钮但 AI 不空放/不资敌
    const b = table(2, 68);
    const ht2 = at(b.players, 0); const e2 = at(b.players, 1);
    ht2.role = Role.Lord; e2.role = Role.Rebel;
    landGeneral(ht2, 'huatuo'); e2.setHp(2);
    give(b.room, ht2, 'jink', Suit.Diamond, 4);
    ht2.phase = Phase.Play;
    expect(b.room.activeSkillsOf(ht2).map((o) => o.skill)).toEqual(['qingnang']);
    expect(await new AiAgent().askForPlayAction(ht2, { candidates: [], activeSkills: b.room.activeSkillsOf(ht2) })).toBeNull();
    expect(await new AiAgent().askForPlayerChosen(ht2, [ht2, e2], 'qingnang')).toBeNull();

    // 3 人：华佗满血，友方主公受伤 → 对主公使用
    const c = table(3, 69);
    const ht3 = at(c.players, 0); const lord = at(c.players, 1); const r = at(c.players, 2);
    ht3.role = Role.Loyalist; lord.role = Role.Lord; r.role = Role.Rebel;
    landGeneral(ht3, 'huatuo'); landGeneral(lord, 'caocao'); landGeneral(r, 'lvbu');
    lord.setHp(3);
    const j = give(c.room, ht3, 'jink', Suit.Diamond, 4);
    ht3.phase = Phase.Play;
    const ai = new AiAgent();
    expect(await ai.askForPlayAction(ht3, { candidates: [], activeSkills: c.room.activeSkillsOf(ht3) })).toEqual({ skill: 'qingnang' });
    expect(await ai.askForPlayerChosen(ht3, [ht3, lord, r], 'qingnang')).toBe(lord);
    expect((await ai.askForCards(ht3, { reason: 'qingnang', candidates: [j], min: 1, max: 1, purpose: 'cost' }))?.map((x) => x.id)).toEqual([j.id]);
  });
});

// ── 强袭 ──────────────────────────────────────────────────────────────────

describe('典韦 · 强袭', () => {
  it('无武器只能失去1点体力：非伤害（走 HpLost）→对攻击范围内其他角色造成1点普通伤害；每阶段限一次', async () => {
    const a = table(2, 71);
    const dw = at(a.players, 0); const p1 = at(a.players, 1);
    landGeneral(dw, 'dianwei'); p1.maxHp = 4; p1.setHp(4);
    const s = scripted({ play: skillOnce('qiangxi'), pick: (cands, reason) => (reason === 'qiangxi' ? cands[0] ?? null : null) });
    dw.agent = s.agent; p1.agent = silent();
    await playPhases(a.room, dw, [Phase.Play]);
    expect(s.choices).toEqual([]); // 无武器不问成本二选一
    expect(s.picks[0]?.candidates.map((p) => p.seat)).toEqual([1]);
    expect(dw.hp).toBe(3);
    expect(p1.hp).toBe(3);
    const lost = ofType<{ player: Player; amount: number; hpBefore: number; hpAfter: number }>(a.notes, Notify.HpLost);
    expect(lost.map((p) => [p.player.name, p.amount, p.hpBefore, p.hpAfter])).toEqual([['你', 1, 4, 3]]);
    const dmg = ofType<{ from?: Player; to: Player; amount: number; nature: string; card?: Card }>(a.notes, Notify.DamageTaken);
    expect(dmg).toHaveLength(1);
    expect(dmg[0]).toMatchObject({ from: dw, to: p1, amount: 1, nature: 'normal' });
    expect(dmg[0]?.card).toBeUndefined();
    const rows = used(a.notes, 'qiangxi');
    expect(rows).toHaveLength(1);
    expect(rows[0]?.detail).toMatchObject({ mode: 'loseHp', target: p1 });
    expect(activeNames(s.plays, 0)).toEqual(['qiangxi']);
    expect(activeNames(s.plays, 1)).toEqual([]);
    expect(logEntries(Notify.SkillUsed, { player: dw, skill: 'qiangxi', detail: rows[0]!.detail })[0]?.text).toBe('你 发动【强袭】（目标：电脑1），失去 1 点体力');
    expect(logEntries(Notify.HpLost, { player: dw, amount: 1, hpBefore: 4, hpAfter: 3 })[0]?.text).toBe('你 失去 1 点体力（体力 4 → 3）');
  });

  it('有武器时二选一：弃置装备区武器牌作成本（攻击范围按失去武器后重算）或失去1点体力；取消不扣成本', async () => {
    // 选弃武器
    const a = table(2, 72);
    const dw = at(a.players, 0); const p1 = at(a.players, 1);
    landGeneral(dw, 'dianwei'); p1.maxHp = 4; p1.setHp(4);
    const bow = wear(a.room, dw, 'KylinBow', EquipSlot.Weapon, Suit.Heart, 5);
    const s = scripted({ play: skillOnce('qiangxi'), choice: (req) => (req.skill === 'qiangxi' ? 'discardWeapon' : (req.choices[0] ?? '')), pick: (c) => c[0] ?? null });
    dw.agent = s.agent; p1.agent = silent();
    await playPhases(a.room, dw, [Phase.Play]);
    expect(s.choices).toHaveLength(1);
    expect(s.choices[0]).toMatchObject({ skill: 'qiangxi', choices: ['cancel', 'loseHp', 'discardWeapon'], data: { canLoseHp: true, canDiscardWeapon: true } });
    expect(s.picks[0]?.reason).toBe('qiangxi');
    expect(dw.hp).toBe(4); // 没有失去体力
    expect(dw.equips.has(EquipSlot.Weapon)).toBe(false);
    expect(a.room.discardPile.map((c) => c.id)).toEqual([bow.id]);
    expect(p1.hp).toBe(3);
    const disc = ofType<{ cards: Card[]; places: string[]; skill?: string }>(a.notes, Notify.CardsDiscarded);
    expect(disc).toHaveLength(1);
    expect(disc[0]).toMatchObject({ skill: 'qiangxi' });
    expect(disc[0]?.cards.map((c) => c.id)).toEqual([bow.id]);
    expect(disc[0]?.places).toEqual(['equip']);
    expect(ofType(a.notes, Notify.HpLost)).toEqual([]);
    const rows = used(a.notes, 'qiangxi');
    expect(rows[0]?.detail).toMatchObject({ mode: 'discardWeapon', target: p1, card: bow });
    expect(logEntries(Notify.SkillUsed, { player: dw, skill: 'qiangxi', detail: rows[0]!.detail })[0]?.text).toContain('弃置装备区的武器【麒麟弓】♥5');
    const dmg = ofType<{ from?: Player; to: Player; amount: number; nature: string }>(a.notes, Notify.DamageTaken);
    expect(dmg[0]).toMatchObject({ from: dw, to: p1, amount: 1, nature: 'normal' });

    // 选失去体力：武器保留
    const b = table(2, 73);
    const dw2 = at(b.players, 0); const q1 = at(b.players, 1);
    landGeneral(dw2, 'dianwei'); q1.maxHp = 4; q1.setHp(4);
    const weapon = wear(b.room, dw2, 'Crossbow', EquipSlot.Weapon, Suit.Club, 1);
    dw2.agent = scripted({ play: skillOnce('qiangxi'), choice: (req) => (req.skill === 'qiangxi' ? 'loseHp' : (req.choices[0] ?? '')), pick: (c) => c[0] ?? null }).agent;
    q1.agent = silent();
    await playPhases(b.room, dw2, [Phase.Play]);
    expect(dw2.hp).toBe(3);
    expect(dw2.equips.get(EquipSlot.Weapon)?.id).toBe(weapon.id);
    expect(q1.hp).toBe(3);
    expect(used(b.notes, 'qiangxi')[0]?.detail).toMatchObject({ mode: 'loseHp', target: q1 });

    // 成本选择取消：无任何扣费
    const c = table(2, 74);
    const dw3 = at(c.players, 0); const r1 = at(c.players, 1);
    landGeneral(dw3, 'dianwei'); r1.maxHp = 4; r1.setHp(4);
    const w3 = wear(c.room, dw3, 'Crossbow', EquipSlot.Weapon, Suit.Club, 1);
    const sc = scripted({ play: skillOnce('qiangxi'), choice: () => 'cancel', pick: (x) => x[0] ?? null });
    dw3.agent = sc.agent; r1.agent = silent();
    await playPhases(c.room, dw3, [Phase.Play]);
    expect(dw3.hp).toBe(4);
    expect(dw3.equips.get(EquipSlot.Weapon)?.id).toBe(w3.id);
    expect(r1.hp).toBe(4);
    expect(sc.picks).toEqual([]); // 取消成本后不再选目标
    expect(used(c.notes, 'qiangxi')).toEqual([]);
    expect(activeNames(sc.plays, 1)).toEqual(['qiangxi']); // 取消后按钮仍在

    // 取消目标选择：成本尚未支付，不扣血不弃武器
    const d = table(2, 75);
    const dw4 = at(d.players, 0); const t4 = at(d.players, 1);
    landGeneral(dw4, 'dianwei'); t4.maxHp = 4; t4.setHp(4);
    const w4 = wear(d.room, dw4, 'Crossbow', EquipSlot.Weapon, Suit.Club, 1);
    const sd = scripted({ play: skillOnce('qiangxi'), choice: () => 'discardWeapon', pick: () => null });
    dw4.agent = sd.agent; t4.agent = silent();
    await playPhases(d.room, dw4, [Phase.Play]);
    expect(dw4.hp).toBe(4);
    expect(dw4.equips.get(EquipSlot.Weapon)?.id).toBe(w4.id);
    expect(t4.hp).toBe(4);
    expect(ofType(d.notes, Notify.HpLost)).toEqual([]);
    expect(ofType(d.notes, Notify.DamageTaken)).toEqual([]);
    expect(used(d.notes, 'qiangxi')).toEqual([]);
    expect(activeNames(sd.plays, 1)).toEqual(['qiangxi']);
  });

  it('弃武器成本后攻击范围重算：攻击范围 2 的武器只能选距离≤1 的目标；失去体力成本保留武器可选距离 2 的目标', async () => {
    // 4 人：0→1 距离1、0→2 距离2、0→3 距离1。装备攻击范围 2 的武器
    const a = table(4, 76);
    const dw = at(a.players, 0);
    landGeneral(dw, 'dianwei');
    wear(a.room, dw, 'DoubleSword', EquipSlot.Weapon, Suit.Spade, 2);
    a.players.forEach((p) => { p.maxHp = 4; p.setHp(4); });
    for (const p of a.players.slice(1)) p.agent = silent();
    dw.agent = scripted({ play: skillOnce('qiangxi'), choice: () => 'loseHp', pick: (c) => c.find((p) => p.seat === 2) ?? null }).agent;
    await playPhases(a.room, dw, [Phase.Play]);
    expect(dw.attackRange()).toBe(2);
    // 失去体力：武器仍在，攻击范围 2 → 可选 1/2/3
    expect(used(a.notes, 'qiangxi')[0]?.detail.target).toBe(at(a.players, 2));
    expect(at(a.players, 2).hp).toBe(3);

    // 弃武器：范围变 1，目标候选只剩距离 1 的 1 与 3（距离 2 的 2 非法）
    const b = table(4, 77);
    const d2 = at(b.players, 0);
    landGeneral(d2, 'dianwei');
    wear(b.room, d2, 'DoubleSword', EquipSlot.Weapon, Suit.Spade, 2);
    b.players.forEach((p) => { p.maxHp = 4; p.setHp(4); });
    for (const p of b.players.slice(1)) p.agent = silent();
    const sb = scripted({ play: skillOnce('qiangxi'), choice: () => 'discardWeapon', pick: (c) => c[0] ?? null });
    d2.agent = sb.agent;
    await playPhases(b.room, d2, [Phase.Play]);
    expect(d2.attackRange(false)).toBe(1);
    expect(sb.picks[0]?.candidates.map((p) => p.seat).sort()).toEqual([1, 3]);
    expect(at(b.players, 2).hp).toBe(4); // 距离 2 的目标未被选中/未受伤
    expect(at(b.players, 1).hp).toBe(3);
  });

  it('失去体力导致濒死：死亡则后续伤害不结算；被救回存活则继续对目标造成伤害', async () => {
    // 无人救：hp1 → 失去体力到0 → 阵亡；目标满血不变
    const a = table(2, 78);
    const dw = at(a.players, 0); const p1 = at(a.players, 1);
    landGeneral(dw, 'dianwei'); dw.setHp(1); p1.maxHp = 4; p1.setHp(4);
    dw.agent = scripted({ play: skillOnce('qiangxi'), pick: (c) => c[0] ?? null }).agent;
    p1.agent = silent();
    await playPhases(a.room, dw, [Phase.Play]);
    expect(dw.alive).toBe(false);
    expect(dw.hp).toBe(0);
    expect(p1.hp).toBe(4);
    expect(ofType(a.notes, Notify.DamageTaken)).toEqual([]);
    expect(ofType(a.notes, Notify.Died).some((d) => (d as { player?: Player }).player === dw)).toBe(true);
    expect(used(a.notes, 'qiangxi')).toHaveLength(1); // 发动行已写（失去体力）；伤害不再结算

    // 自救：hp1 持桃 → 苦肉式失去体力濒死 → 桃救回 hp1 → 继续对目标造成1点伤害
    const b = table(2, 79);
    const dw2 = at(b.players, 0); const t2 = at(b.players, 1);
    landGeneral(dw2, 'dianwei'); dw2.setHp(1); t2.maxHp = 4; t2.setHp(4);
    const peach = give(b.room, dw2, 'peach', Suit.Heart, 3);
    const sb = scripted({
      play: skillOnce('qiangxi'),
      pick: (c) => c[0] ?? null,
      card: (req: CardRequest) => (req.context?.kind === 'rescue' && req.candidates.some((x) => x.id === peach.id) ? peach : null),
    });
    dw2.agent = sb.agent; t2.agent = silent();
    await playPhases(b.room, dw2, [Phase.Play]);
    expect(dw2.alive).toBe(true);
    expect(dw2.hp).toBe(1);
    expect(dw2.hand).toHaveLength(0);
    expect(t2.hp).toBe(3);
    const types = b.notes.map((n) => n.type);
    expect(types).toContain(Notify.DyingEntered);
    expect(types).toContain(Notify.DyingResolved);
    const dmg = ofType<{ from?: Player; to: Player; amount: number }>(b.notes, Notify.DamageTaken);
    expect(dmg).toHaveLength(1);
    expect(dmg[0]).toMatchObject({ from: dw2, to: t2, amount: 1 });
  });

  it('伤害来源是典韦、普通伤害：可触发反馈/刚烈等受伤后技能与濒死死亡链', async () => {
    // 反馈（司马懿）：受伤后获得伤害来源一张牌（此处为暗抽典韦唯一手牌）
    const a = table(2, 80);
    const dw = at(a.players, 0); const smy = at(a.players, 1);
    landGeneral(dw, 'dianwei'); landGeneral(smy, 'simayi');
    smy.maxHp = 3; smy.setHp(3);
    const stolen = give(a.room, dw, 'peach', Suit.Heart, 3);
    dw.agent = scripted({ play: skillOnce('qiangxi'), pick: (c) => c[0] ?? null }).agent;
    smy.agent = { ...silent(), askForSkillInvoke: async (_p, skill) => skill === 'fankui', askForCardChosen: async () => null };
    await playPhases(a.room, dw, [Phase.Play]);
    expect(dw.hp).toBe(3);
    expect(smy.hp).toBe(2);
    expect(smy.hand.map((c) => c.id)).toContain(stolen.id);
    expect(dw.hand).toHaveLength(0);
    expect(used(a.notes, 'fankui')).toHaveLength(1);
    expect(ofType<{ from?: Player; to: Player }>(a.notes, Notify.DamageTaken)[0]).toMatchObject({ from: dw, to: smy });

    // 刚烈（夏侯惇）：判定非红桃，来源典韦手牌不足2 → 受到夏侯惇造成的1点伤害
    const b = table(2, 81);
    const dw2 = at(b.players, 0); const xhd = at(b.players, 1);
    landGeneral(dw2, 'dianwei'); landGeneral(xhd, 'xiahoudun');
    xhd.maxHp = 4; xhd.setHp(4);
    stack(b.room, [['slash', Suit.Spade, 7]]); // 判定牌非红桃
    dw2.agent = scripted({ play: skillOnce('qiangxi'), pick: (c) => c[0] ?? null }).agent;
    xhd.agent = { ...silent(), askForSkillInvoke: async (_p, skill) => skill === 'ganglie' };
    await playPhases(b.room, dw2, [Phase.Play]);
    expect(xhd.hp).toBe(3);
    expect(dw2.hp).toBe(2); // 4 → 失去体力 3 → 刚烈伤害 2
    expect(used(b.notes, 'ganglie')[0]?.detail).toMatchObject({ target: dw2, mode: 'forced-damage' });
    const dmgs = ofType<{ from?: Player; to: Player; amount: number }>(b.notes, Notify.DamageTaken);
    expect(dmgs.map((d) => [d.from?.seat, d.to.seat, d.amount])).toEqual([[0, 1, 1], [1, 0, 1]]);

    // 濒死/死亡：目标 hp1 无桃 → 被强袭击杀（伤害来源典韦，击杀者典韦）
    const c = table(2, 82);
    const dw3 = at(c.players, 0); const v = at(c.players, 1);
    landGeneral(dw3, 'dianwei'); v.maxHp = 4; v.setHp(1);
    dw3.agent = scripted({ play: skillOnce('qiangxi'), pick: (x) => x[0] ?? null }).agent;
    v.agent = silent();
    await playPhases(c.room, dw3, [Phase.Play]);
    expect(v.alive).toBe(false);
    const died = ofType<{ player: Player; killer?: Player }>(c.notes, Notify.Died);
    expect(died[0]).toMatchObject({ player: v, killer: dw3 });
  });

  it('AI：血够且敌方在范围内选失去体力；hp1 有武器选弃武器保命；hp1 无武器不自杀；不攻击友方', async () => {
    // 1v1 hp4 无武器
    const a = table(2, 83);
    const dw = at(a.players, 0); const e = at(a.players, 1);
    dw.role = Role.Lord; e.role = Role.Rebel;
    landGeneral(dw, 'dianwei'); e.maxHp = 4; e.setHp(4);
    a.room.setDrawPile([]);
    dw.agent = new AiAgent(); e.agent = silent();
    await playPhases(a.room, dw, [Phase.Play]);
    expect(dw.hp).toBe(4); // 主公典韦体力上限 5：5 → 4
    expect(e.hp).toBe(3);
    expect(used(a.notes, 'qiangxi')[0]?.detail).toMatchObject({ mode: 'loseHp', target: e });

    // hp1 有武器：弃武器，自己不失去体力/不濒死
    const b = table(2, 84);
    const d2 = at(b.players, 0); const e2 = at(b.players, 1);
    d2.role = Role.Lord; e2.role = Role.Rebel;
    landGeneral(d2, 'dianwei'); d2.setHp(1); e2.maxHp = 4; e2.setHp(4);
    wear(b.room, d2, 'Crossbow', EquipSlot.Weapon, Suit.Club, 1);
    b.room.setDrawPile([]);
    d2.agent = new AiAgent(); e2.agent = silent();
    await playPhases(b.room, d2, [Phase.Play]);
    expect(d2.alive).toBe(true);
    expect(d2.hp).toBe(1);
    expect(d2.equips.size).toBe(0);
    expect(e2.hp).toBe(3);
    expect(used(b.notes, 'qiangxi')[0]?.detail).toMatchObject({ mode: 'discardWeapon', target: e2 });

    // hp1 无武器：合法（引擎按钮在）但 AI 不自杀
    const c = table(2, 85);
    const d3 = at(c.players, 0); const e3 = at(c.players, 1);
    d3.role = Role.Lord; e3.role = Role.Rebel;
    landGeneral(d3, 'dianwei'); d3.setHp(1); e3.maxHp = 4; e3.setHp(4);
    d3.phase = Phase.Play;
    expect(c.room.activeSkillsOf(d3).map((o) => o.skill)).toEqual(['qiangxi']);
    expect(await new AiAgent().askForPlayAction(d3, { candidates: [], activeSkills: c.room.activeSkillsOf(d3) })).toBeNull();

    // 只有友方在范围：AI 不攻击友方
    const d = table(3, 86);
    const d4 = at(d.players, 0); const lord = at(d.players, 1); const dead = at(d.players, 2);
    d4.role = Role.Loyalist; lord.role = Role.Lord; dead.alive = false;
    landGeneral(d4, 'dianwei'); landGeneral(lord, 'caocao');
    d4.phase = Phase.Play;
    expect(d.room.activeSkillsOf(d4).map((o) => o.skill)).toEqual(['qiangxi']);
    expect(await new AiAgent().askForPlayAction(d4, { candidates: [], activeSkills: d.room.activeSkillsOf(d4) })).toBeNull();
    expect(await new AiAgent().askForPlayerChosen(d4, [lord], 'qiangxi')).toBeNull();
  });
});

// ── 仁德 ──────────────────────────────────────────────────────────────────

describe('刘备 · 仁德', () => {
  it('将任意数量手牌以任意分配方式交给其他角色（可分多次/多目标）：累计首次达到2张回复1点且仅一次；给牌暗牌按观察者脱敏', async () => {
    const a = table(3, 91);
    const lb = at(a.players, 0); const p1 = at(a.players, 1); const p2 = at(a.players, 2);
    landGeneral(lb, 'liubei'); // 仁德 + 主公技激将(非主公不授予)
    lb.setHp(2);
    const [c1, c2, c3, c4, c5] = [
      give(a.room, lb, 'slash', Suit.Spade, 7), give(a.room, lb, 'jink', Suit.Diamond, 4),
      give(a.room, lb, 'peach', Suit.Heart, 3), give(a.room, lb, 'clubcard', Suit.Club, 9, CardType.Trick),
      give(a.room, lb, 'heartcard', Suit.Heart, 11, CardType.Trick),
    ];
    let inv = 0;
    const s = scripted({
      play: (req) => {
        if (req.activeSkills.some((o) => o.skill === 'rende') && inv < 2) {
          inv += 1;
          return { skill: 'rende' };
        }
        return null;
      },
      cards: (req) => {
        expect(req.reason).toBe('rende');
        expect(req.min).toBe(1);
        expect(req.purpose).toBe('give');
        // 仅手牌（这里自己没装备；候选恰为当时手牌）
        return inv === 1 ? [c1, c2] : [c3];
      },
      pick: (cands, reason) => (reason === 'rende' ? (inv === 1 ? p1 : p2) : null),
    });
    lb.agent = s.agent; p1.agent = silent(); p2.agent = silent();
    await playPhases(a.room, lb, [Phase.Play]);
    expect(s.cardReqs).toHaveLength(2);
    // 第一次给 p1 两张 → 累计 0→2 回首 1 点；第二次给 p2 一张 → 累计 3，不再回复
    expect(p1.hand.map((c) => c.id).sort()).toEqual([c1.id, c2.id].sort());
    expect(p2.hand.map((c) => c.id)).toEqual([c3.id]);
    expect(lb.hand.map((c) => c.id).sort()).toEqual([c4.id, c5.id].sort());
    expect(lb.hp).toBe(3);
    const rows = used(a.notes, 'rende');
    expect(rows).toHaveLength(2);
    expect(rows[0]?.detail).toMatchObject({ target: p1, count: 2, givenBefore: 0, givenAfter: 2, thresholdReached: true, recovered: 1 });
    expect(rows[1]?.detail).toMatchObject({ target: p2, count: 1, givenBefore: 2, givenAfter: 3, thresholdReached: false, recovered: 0 });
    // 公开 SkillUsed 负载不得携带牌面或牌名（H1-01 暗牌）
    expect(rows[0]?.detail).not.toHaveProperty('cards');
    expect(rows[0]?.detail).not.toHaveProperty('healed');
    expect(rows[0]?.detail).not.toHaveProperty('text');
    const heals = ofType<{ player: Player; amount: number; source?: string }>(a.notes, Notify.HpRecovered);
    expect(heals.map((h) => [h.player.name, h.amount, h.source])).toEqual([['你', 1, 'rende']]);
    // 仁德给牌是暗牌（H1-01）：CardsObtained 内部载荷带牌面，日志按观察者脱敏；
    // 给牌者（刘备）与受赠者（p1）见牌名，第三方（p2）只见张数与累计，不含牌名/花色/点数。
    const obtained = ofType<{ player: Player; from?: Player; cards: Card[]; skill?: string; givenAfter?: number }>(a.notes, Notify.CardsObtained);
    expect(obtained.map((o) => [o.player.seat, o.from?.seat, o.skill, o.cards.length, o.givenAfter])).toEqual([[1, 0, 'rende', 2, 2], [2, 0, 'rende', 1, 3]]);
    const ob0 = obtained[0]!;
    const giverLine = logEntries(Notify.CardsObtained, ob0, { human: lb })[0]?.text ?? '';
    const recipLine = logEntries(Notify.CardsObtained, ob0, { human: p1 })[0]?.text ?? '';
    const thirdLine = logEntries(Notify.CardsObtained, ob0, { human: p2 })[0]?.text ?? '';
    expect(giverLine).toBe('你 发动【仁德】，将手牌【杀】♠7、【闪】♦4交给 电脑1（本阶段累计给出 2 张）');
    expect(recipLine).toBe(giverLine);
    expect(thirdLine).toBe('你 将 2 张手牌交给 电脑1（本阶段累计给出 2 张）');
    expect(thirdLine).not.toContain('【杀】'); expect(thirdLine).not.toContain('【闪】');
    expect(thirdLine).not.toContain('♠7'); expect(thirdLine).not.toContain('♦4');
    expect(logEntries(Notify.CardsObtained, ob0)).toHaveLength(1); // 无观察者默认按第三方脱敏
    expect(logEntries(Notify.CardsObtained, ob0)[0]?.text).not.toContain('【杀】');
    // 公开 SkillUsed 只在阈值首次达成时补一行回复说明（不含牌名）
    const giveLine = logEntries(Notify.SkillUsed, { player: lb, skill: 'rende', detail: rows[0]!.detail })[0]?.text ?? '';
    expect(giveLine).toBe('你 的【仁德】累计首次达到 2 张，回复 1 点体力');
    expect(giveLine).not.toContain('【杀】');
    expect(logEntries(Notify.SkillUsed, { player: lb, skill: 'rende', detail: rows[1]!.detail })).toEqual([]); // 非阈值不给第二行重复
    expect(logEntries(Notify.HpRecovered, { player: lb, amount: 1, requested: 1, hpBefore: 2, hpAfter: 3, source: 'rende' })[0]?.text).toContain('【仁德】');
    // 不限次：邀请循环到 agent 放弃为止
    expect(s.plays.length).toBe(3);
    // 离开出牌阶段后计数清零（history 由 clearHistory 清空）
    expect(lb.usedTimes('rende')).toBe(0);
  });

  it('累计阈值：先给1张不回，再给1张达到2张回1次，之后再给也不回；满血达到阈值记录但不实际回复；每阶段重置', async () => {
    // 逐张给：1+1 跨阈值
    const a = table(3, 92);
    const lb = at(a.players, 0); const p1 = at(a.players, 1); const p2 = at(a.players, 2);
    landGeneral(lb, 'liubei'); lb.setHp(2);
    const cards = [
      give(a.room, lb, 'slash', Suit.Spade, 7), give(a.room, lb, 'jink', Suit.Diamond, 4),
      give(a.room, lb, 'clubcard', Suit.Club, 9, CardType.Trick),
    ];
    let inv = 0;
    const s = scripted({
      play: (req) => (req.activeSkills.some((o) => o.skill === 'rende') && inv < 3 ? (inv += 1, { skill: 'rende' }) : null),
      cards: () => [cards[inv - 1]!],
      pick: (c) => (inv === 2 ? c[1] ?? c[0]! : c[0] ?? null),
    });
    lb.agent = s.agent; p1.agent = silent(); p2.agent = silent();
    await playPhases(a.room, lb, [Phase.Play]);
    const rows = used(a.notes, 'rende');
    expect(rows.map((r) => [r.detail.givenBefore, r.detail.givenAfter, r.detail.thresholdReached, r.detail.recovered])).toEqual([[0, 1, false, 0], [1, 2, true, 1], [2, 3, false, 0]]);
    expect(lb.hp).toBe(3);
    expect(ofType(a.notes, Notify.HpRecovered)).toHaveLength(1);
    expect(p1.hand).toHaveLength(2);
    expect(p2.hand).toHaveLength(1);

    // 满血达到阈值：thresholdReached=true、recovered=0 → 无 HpRecovered，体力保持满；日志写明满血未回复
    const b = table(2, 93);
    const lb2 = at(b.players, 0); const q1 = at(b.players, 1);
    landGeneral(lb2, 'liubei'); // 4/4 满血
    give(b.room, lb2, 'slash', Suit.Spade, 7); give(b.room, lb2, 'jink', Suit.Diamond, 4);
    let done = false;
    lb2.agent = scripted({ play: (req) => (!done && req.activeSkills.some((o) => o.skill === 'rende') ? ((done = true), { skill: 'rende' }) : null), cards: (req) => req.candidates.slice(0, 2), pick: (c) => c[0] ?? null }).agent;
    q1.agent = silent();
    await playPhases(b.room, lb2, [Phase.Play]);
    expect(lb2.hp).toBe(4);
    expect(q1.hand).toHaveLength(2);
    const rb = used(b.notes, 'rende');
    expect(rb[0]?.detail).toMatchObject({ givenAfter: 2, thresholdReached: true, recovered: 0 });
    expect(rb[0]?.detail).not.toHaveProperty('cards');
    const rbText = logEntries(Notify.SkillUsed, { player: lb2, skill: 'rende', detail: rb[0]!.detail })[0]?.text ?? '';
    expect(rbText).toContain('累计首次达到 2 张'); expect(rbText).toContain('体力已满'); expect(rbText).toContain('未实际回复体力'); expect(rbText).not.toContain('【杀】'); expect(rbText).not.toContain('【闪】'); expect(rbText).not.toContain('♠'); expect(rbText).not.toContain('♦');
    expect(ofType(b.notes, Notify.HpRecovered)).toEqual([]);

    // 每阶段计数只在当前回合有效：两个出牌阶段各自从 0 累计并各回复一次
    const c = table(2, 94);
    const lb3 = at(c.players, 0); const r1 = at(c.players, 1);
    landGeneral(lb3, 'liubei');
    lb3.setHp(2);
    for (let i = 0; i < 4; i += 1) give(c.room, lb3, `card${i}`, Suit.Spade, 2 + i, CardType.Trick);
    const sc = scripted({ play: skillOnce('rende'), cards: (req) => req.candidates.slice(0, 2), pick: (x) => x[0] ?? null });
    lb3.agent = sc.agent; r1.agent = silent();
    await playPhases(c.room, lb3, [Phase.Play]);
    expect(lb3.hp).toBe(3);
    sc.plays.length = 0;
    // 第二阶段：重新武装 skillOnce
    lb3.agent = scripted({ play: skillOnce('rende'), cards: (req) => req.candidates.slice(0, 2), pick: (x) => x[0] ?? null }).agent;
    lb3.setHp(2);
    await playPhases(c.room, lb3, [Phase.Play]);
    expect(lb3.hp).toBe(3);
    const rc = used(c.notes, 'rende');
    expect(rc).toHaveLength(2);
    expect(rc.map((r) => [r.detail.givenBefore, r.detail.givenAfter])).toEqual([[0, 2], [0, 2]]);
    expect(ofType(c.notes, Notify.HpRecovered)).toHaveLength(2);
  });

  it('仅手牌（装备区牌不算候选）；至少给1张；取消不移动不记次数；无其他角色/无手牌按钮不出现', async () => {
    // 装备区有牌也不在候选；手牌为 0 时不可发动
    const a = table(2, 95);
    const lb = at(a.players, 0);
    landGeneral(lb, 'liubei');
    wear(a.room, lb, 'Crossbow', EquipSlot.Weapon, Suit.Club, 1);
    lb.phase = Phase.Play;
    expect(a.room.activeSkillsOf(lb).map((o) => o.skill)).toEqual([]);
    give(a.room, lb, 'slash', Suit.Spade, 7);
    expect(a.room.activeSkillsOf(lb).map((o) => o.skill)).toEqual(['rende']);

    // 取消（选牌 null / 选目标 null）：不移动、不改累计
    for (const cancelAt of ['cards', 'pick'] as const) {
      const b = table(2, 96);
      const l = at(b.players, 0); const t = at(b.players, 1);
      landGeneral(l, 'liubei'); l.setHp(2);
      const c1 = give(b.room, l, 'slash', Suit.Spade, 7);
      const sb = scripted({
        play: skillOnce('rende'),
        cards: (req) => (cancelAt === 'cards' ? null : [req.candidates[0]!]),
        pick: () => (cancelAt === 'pick' ? null : t),
      });
      l.agent = sb.agent; t.agent = silent();
      await playPhases(b.room, l, [Phase.Play]);
      expect(l.hand.map((x) => x.id)).toEqual([c1.id]);
      expect(t.hand).toHaveLength(0);
      expect(l.hp).toBe(2);
      expect(used(b.notes, 'rende')).toEqual([]);
      expect(activeNames(sb.plays, 1)).toEqual(['rende']);
    }

    // 非法张数：空数组/超过 max 被 Room.askForCards 拒绝
    const d = table(2, 97);
    const l2 = at(d.players, 0);
    landGeneral(l2, 'liubei');
    const x = give(d.room, l2, 'slash', Suit.Spade, 7);
    l2.phase = Phase.Play;
    l2.agent = { ...scripted().agent, askForCards: async () => [] };
    await expect(d.room.askForCards(l2, { reason: 'rende', candidates: [x], min: 1, max: 1, purpose: 'give' })).rejects.toThrow();
    l2.agent = { ...scripted().agent, askForCards: async () => [x, x] };
    await expect(d.room.askForCards(l2, { reason: 'rende', candidates: [x], min: 1, max: 1, purpose: 'give' })).rejects.toThrow();

    // 没有其他存活角色：不可发动
    const e = table(1, 98);
    const l3 = at(e.players, 0);
    landGeneral(l3, 'liubei');
    give(e.room, l3, 'slash', Suit.Spade, 7);
    l3.phase = Phase.Play;
    expect(e.room.activeSkillsOf(l3).map((o) => o.skill)).toEqual([]);
  });

  it('AI：受伤且有达阈值手牌才发动；只给非敌方（友方优先）；1v1 不资敌；满血简单档不主动给牌', async () => {
    // 3 人：忠臣刘备受伤，主公友方 → 给最低价值两张，回1血
    const a = table(3, 99);
    const lb = at(a.players, 0); const lord = at(a.players, 1); const rebel = at(a.players, 2);
    lb.role = Role.Loyalist; lord.role = Role.Lord; rebel.role = Role.Rebel;
    landGeneral(lb, 'liubei'); landGeneral(lord, 'caocao'); landGeneral(rebel, 'lvbu');
    lb.setHp(2);
    const h1 = give(a.room, lb, 'jink', Suit.Diamond, 4);
    const h2 = give(a.room, lb, 'jink', Suit.Club, 5);
    const h3 = give(a.room, lb, 'jink', Suit.Heart, 6);
    a.room.setDrawPile([]);
    lb.agent = new AiAgent(); lord.agent = silent(); rebel.agent = silent();
    await playPhases(a.room, lb, [Phase.Play]);
    expect(lb.hp).toBe(3);
    expect(lb.hand).toHaveLength(1);
    expect(lord.hand.map((c) => c.id)).toHaveLength(2);
    expect(rebel.hand).toHaveLength(0);
    const rows = used(a.notes, 'rende');
    expect(rows).toHaveLength(1);
    expect(rows[0]?.detail).toMatchObject({ target: lord, count: 2, thresholdReached: true, recovered: 1 });
    expect([h1.id, h2.id, h3.id]).toEqual(expect.arrayContaining([...lord.hand.map((c) => c.id), lb.hand[0]!.id]));

    // 1v1：唯一对手是敌方 → 受伤也不给敌方
    const b = table(2, 100);
    const lb2 = at(b.players, 0); const e = at(b.players, 1);
    lb2.role = Role.Lord; e.role = Role.Rebel;
    landGeneral(lb2, 'liubei'); lb2.setHp(2);
    give(b.room, lb2, 'jink', Suit.Diamond, 4); give(b.room, lb2, 'jink', Suit.Club, 5);
    lb2.phase = Phase.Play;
    expect(b.room.activeSkillsOf(lb2).map((o) => o.skill)).toEqual(['rende']);
    expect(await new AiAgent().askForPlayAction(lb2, { candidates: [], activeSkills: b.room.activeSkillsOf(lb2) })).toBeNull();
    expect(await new AiAgent().askForPlayerChosen(lb2, [e], 'rende')).toBeNull();

    // 满血（未受伤）：简单档不发动，即使有友方
    const c = table(3, 101);
    const lb3 = at(c.players, 0); const l3 = at(c.players, 1); const r3 = at(c.players, 2);
    lb3.role = Role.Loyalist; l3.role = Role.Lord; r3.role = Role.Rebel;
    landGeneral(lb3, 'liubei'); landGeneral(l3, 'caocao'); landGeneral(r3, 'lvbu');
    give(c.room, lb3, 'jink', Suit.Diamond, 4); give(c.room, lb3, 'jink', Suit.Club, 5);
    lb3.phase = Phase.Play;
    expect(await new AiAgent().askForPlayAction(lb3, { candidates: [], activeSkills: c.room.activeSkillsOf(lb3) })).toBeNull();
  });
});
