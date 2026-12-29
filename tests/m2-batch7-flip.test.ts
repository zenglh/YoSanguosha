import { describe, expect, it } from 'vitest';
import { AiAgent } from '../src/ai/ai-agent';
import {
  CardType,
  DamageNature,
  EquipSlot,
  Notify,
  Phase,
  Player,
  Place,
  Role,
  Suit,
  grantGeneralSkills,
  landGeneral,
  playPhases,
} from '../src/engine';
import type { Card } from '../src/engine';
import {
  at,
  give,
  ofType,
  scripted,
  silent,
  stack,
  table,
  used,
  wear,
} from './m2-batch6-helpers';

/**
 * 批次 7 翻面与相关受伤/濒死技能：据守（jushou）、放逐（fangzhu）、涅槃（niepan）、悲歌（beige）。
 * 全部走真实引擎事件/伤害链/濒死流程。
 */

const basicStack = (room: import('../src/engine').Room, n: number, specs?: Array<[string, Suit, number, CardType?]>) =>
  stack(room, specs ?? Array.from({ length: n }, (_, i) => ['slash', Suit.Club, ((i % 9) + 2) as number, CardType.Basic] as [string, Suit, number, CardType]));

// ── 据守 ────────────────────────────────────────────────────────────────────

describe('据守（曹仁）：结束阶段摸三张并将武将牌翻面', () => {
  const jushouTable = (seed: number) => {
    const a = table(3, seed);
    const caoren = at(a.players, 0);
    landGeneral(caoren, 'caoren');
    return { ...a, caoren };
  };

  it('结束阶段开始时发动：摸三张并 TurnedOver 到背面；结束阶段本身照常进行', async () => {
    const { room, notes, caoren } = jushouTable(401);
    caoren.agent = scripted({ invoke: (skill) => skill === 'jushou' }).agent;
    basicStack(room, 5);
    await playPhases(room, caoren, [Phase.Finish]);

    expect(caoren.hand).toHaveLength(3);
    expect(caoren.faceDown).toBe(true);
    expect(used(notes, 'jushou')).toHaveLength(1);
    expect(used(notes, 'jushou')[0]!.detail).toMatchObject({ count: 3 });
    const turned = ofType<{ player: Player; faceDown: boolean; reason?: string }>(notes, Notify.TurnedOver);
    expect(turned).toHaveLength(1);
    expect(turned[0]).toMatchObject({ player: caoren, faceDown: true, reason: 'jushou' });
    const phases = ofType<{ player: Player; phase: string }>(notes, Notify.PhaseChanged);
    expect(phases.some((p) => p.player === caoren && p.phase === Phase.Finish)).toBe(true);
  });

  it('选择不发动：不摸牌、不翻面', async () => {
    const { room, notes, caoren } = jushouTable(402);
    caoren.agent = scripted({ invoke: () => false }).agent;
    basicStack(room, 5);
    await playPhases(room, caoren, [Phase.Finish]);
    expect(caoren.hand).toHaveLength(0);
    expect(caoren.faceDown).toBe(false);
    expect(used(notes, 'jushou')).toHaveLength(0);
    expect(ofType(notes, Notify.TurnedOver)).toHaveLength(0);
    expect(ofType(notes, Notify.PhaseChanged).some((p) => (p as { phase?: string }).phase === Phase.Finish)).toBe(true);
  });

  it('AI：手牌少/血残/已翻面时发动；手牌与体力都充裕的正面状态不发动', async () => {
    {
      const { room, notes, caoren } = jushouTable(403); // 默认 AiAgent，起手 0 张
      basicStack(room, 4);
      await playPhases(room, caoren, [Phase.Finish]);
      expect(used(notes, 'jushou')).toHaveLength(1);
      expect(caoren.hand).toHaveLength(3);
      expect(caoren.faceDown).toBe(true);
    }
    {
      const { room, notes, caoren } = jushouTable(404); // 默认 AiAgent
      for (let i = 0; i < 4; i += 1) give(room, caoren, 'slash', Suit.Spade, 3 + i);
      caoren.setHp(4);
      await playPhases(room, caoren, [Phase.Finish]);
      expect(used(notes, 'jushou')).toHaveLength(0);
      expect(caoren.hand).toHaveLength(4);
      expect(caoren.faceDown).toBe(false);
    }
    {
      const { room, notes, caoren } = jushouTable(405);
      for (let i = 0; i < 4; i += 1) give(room, caoren, 'slash', Suit.Spade, 3 + i);
      caoren.faceDown = true; // 已翻面：据守翻回正面是纯收益
      basicStack(room, 4);
      await playPhases(room, caoren, [Phase.Finish]);
      expect(used(notes, 'jushou')).toHaveLength(1);
      expect(caoren.faceDown).toBe(false);
      expect(caoren.hand).toHaveLength(7);
    }
  });

  it('背面朝上的角色回合开始：翻回正面并跳过整个回合（不摸牌/不进任何阶段），仍发回合开始与结束', async () => {
    const { room, notes, caoren } = jushouTable(406); // 默认 AiAgent
    caoren.faceDown = true;
    basicStack(room, 6);
    await room.runTurn(caoren);

    expect(caoren.faceDown).toBe(false);
    expect(caoren.hand).toHaveLength(0); // 摸牌阶段整段跳过
    expect(ofType(notes, Notify.PhaseChanged)).toHaveLength(0);
    expect(ofType(notes, Notify.CardsDrawn)).toHaveLength(0);
    const turnStart = ofType<{ player: Player }>(notes, Notify.TurnStart);
    const turnEnd = ofType<{ player: Player }>(notes, Notify.TurnEnd);
    expect(turnStart).toHaveLength(1);
    expect(turnEnd).toHaveLength(1);
    const turned = ofType<{ player: Player; faceDown: boolean; reason?: string }>(notes, Notify.TurnedOver);
    expect(turned).toHaveLength(1);
    expect(turned[0]).toMatchObject({ player: caoren, faceDown: false, reason: 'turn-skip' });
    expect(room.turnCount).toBe(1);
    expect(room.currentPlayer).toBeUndefined();
  });

  it('turnOver 反复切换正面↔背面并各自发通知；翻回正面后下回合正常行动', async () => {
    const { room, notes, caoren } = jushouTable(407);
    caoren.agent = scripted({ invoke: () => false }).agent;
    basicStack(room, 6);
    await room.turnOver(caoren, 'test');
    expect(caoren.faceDown).toBe(true);
    await room.turnOver(caoren, 'test');
    expect(caoren.faceDown).toBe(false);
    const turned = ofType<{ faceDown: boolean }>(notes, Notify.TurnedOver);
    expect(turned.map((t) => t.faceDown)).toEqual([true, false]);
    // 正面：正常跑完整个回合（会进入摸牌阶段摸 2 张）
    await room.runTurn(caoren);
    expect(caoren.hand).toHaveLength(2);
    expect(ofType(notes, Notify.PhaseChanged).length).toBeGreaterThan(0);
  });
});

// ── 放逐 ────────────────────────────────────────────────────────────────────

describe('放逐（曹丕）：每次受伤后可令一名其他角色摸已损体力张牌并翻面', () => {
  const fangzhuTable = (seed: number) => {
    const a = table(3, seed);
    const caopi = at(a.players, 0);
    const p1 = at(a.players, 1);
    const p2 = at(a.players, 2);
    caopi.role = Role.Lord;
    landGeneral(caopi, 'caopi'); // maxHp 3 + 主公 1 = 4，skills xingshang/fangzhu + lordSkill songwei
    return { ...a, caopi, p1, p2 };
  };

  it('受伤后现算 X=已损失体力：摸 X 张，然后将武将牌翻面；候选不含自己', async () => {
    const { room, notes, caopi, p1, p2 } = fangzhuTable(411);
    caopi.maxHp = 3;
    caopi.setHp(3);
    p1.agent = silent();
    p2.agent = silent();
    let seen: Player[] = [];
    caopi.agent = scripted({
      invoke: (skill) => skill === 'fangzhu',
      pick: (cands, reason) => {
        if (reason !== 'fangzhu') return null;
        seen = cands;
        return p1;
      },
    }).agent;
    basicStack(room, 4);
    await room.damage({ from: p2, to: caopi, damage: 1, nature: DamageNature.Normal, chain: false });

    expect(caopi.hp).toBe(2);
    expect(seen).toEqual([p1, p2]); // 不含曹丕自己
    expect(p1.hand).toHaveLength(1); // X = 3 - 2 = 1
    expect(p1.faceDown).toBe(true);
    expect(p2.hand).toHaveLength(0);
    expect(p2.faceDown).toBe(false);
    const entry = used(notes, 'fangzhu')[0]!;
    expect(entry.player).toBe(caopi);
    expect(entry.detail).toMatchObject({ target: p1, x: 1, lostHp: 1 });
    expect(ofType<{ player: Player; faceDown: boolean; reason?: string }>(notes, Notify.TurnedOver)).toEqual([
      expect.objectContaining({ player: p1, faceDown: true, reason: 'fangzhu' }),
    ]);
  });

  it('一次 2 点伤害只触发一次（不按点数拆分）：X=2 摸两张、只翻一次面', async () => {
    const { room, notes, caopi, p1, p2 } = fangzhuTable(412);
    caopi.maxHp = 3;
    caopi.setHp(3);
    p1.agent = silent();
    p2.agent = silent();
    caopi.agent = scripted({ invoke: (skill) => skill === 'fangzhu', pick: () => p1 }).agent;
    basicStack(room, 6);
    await room.damage({ from: p2, to: caopi, damage: 2, nature: DamageNature.Normal, chain: false });
    expect(caopi.hp).toBe(1);
    expect(p1.hand).toHaveLength(2);
    expect(p1.faceDown).toBe(true);
    expect(used(notes, 'fangzhu')).toHaveLength(1);
    expect(used(notes, 'fangzhu')[0]!.detail).toMatchObject({ target: p1, x: 2 });
    expect(ofType(notes, Notify.TurnedOver)).toHaveLength(1);
  });

  it('拒绝发动：不摸牌不翻面；致命伤害阵亡后不再有「受伤后」时点', async () => {
    {
      const { room, notes, caopi, p1, p2 } = fangzhuTable(413);
      caopi.maxHp = 3;
      caopi.setHp(3);
      p1.agent = silent();
      p2.agent = silent();
      caopi.agent = scripted({ invoke: () => false }).agent;
      basicStack(room, 4);
      await room.damage({ from: p2, to: caopi, damage: 1, nature: DamageNature.Normal, chain: false });
      expect(p1.hand).toHaveLength(0);
      expect(p1.faceDown).toBe(false);
      expect(used(notes, 'fangzhu')).toHaveLength(0);
    }
    {
      const { room, notes, caopi, p1, p2 } = fangzhuTable(414);
      caopi.maxHp = 3;
      caopi.setHp(1);
      p1.agent = silent();
      p2.agent = silent();
      const invoked: string[] = [];
      caopi.agent = scripted({ invoke: (skill) => { invoked.push(skill); return true; } }).agent;
      basicStack(room, 4);
      await room.damage({ from: p2, to: caopi, damage: 1, nature: DamageNature.Normal, chain: false });
      expect(caopi.alive).toBe(false);
      expect(invoked).not.toContain('fangzhu');
      expect(used(notes, 'fangzhu')).toHaveLength(0);
      expect(p1.faceDown).toBe(false);
    }
  });

  it('AI：把翻面代价压给正面朝上的敌方（让其跳过下回合）；不把友方翻到背面', async () => {
    // 反贼曹丕 vs 敌方主公：受伤后 AI 选敌方主公
    {
      const a = table(3, 415);
      const caopi = at(a.players, 0);
      const lord = at(a.players, 1);
      caopi.role = Role.Rebel;
      lord.role = Role.Lord;
      caopi.maxHp = 3;
      caopi.setHp(3);
      landGeneral(caopi, 'caopi');
      caopi.maxHp = 3;
      caopi.setHp(3);
      for (const p of [lord, at(a.players, 2)]) p.agent = silent();
      basicStack(a.room, 4);
      await a.room.damage({ from: lord, to: caopi, damage: 1, nature: DamageNature.Normal, chain: false });
      expect(used(a.notes, 'fangzhu')).toHaveLength(1);
      expect(used(a.notes, 'fangzhu')[0]!.detail.target).toBe(lord);
      expect(lord.faceDown).toBe(true);
      expect(lord.hand).toHaveLength(1);
    }
    // 忠臣曹丕：场上只有友方主公与未知身份，没有明确敌方/已翻面友方 → 不发动
    {
      const a = table(3, 416);
      const caopi = at(a.players, 0);
      const lord = at(a.players, 1);
      caopi.role = Role.Loyalist;
      lord.role = Role.Lord;
      landGeneral(caopi, 'caopi');
      caopi.maxHp = 3;
      caopi.setHp(3);
      for (const p of [lord, at(a.players, 2)]) p.agent = silent();
      basicStack(a.room, 4);
      await a.room.damage({ from: at(a.players, 2), to: caopi, damage: 1, nature: DamageNature.Normal, chain: false });
      expect(used(a.notes, 'fangzhu')).toHaveLength(0);
      expect(lord.faceDown).toBe(false);
      expect(lord.hand).toHaveLength(0);
    }
  });
});

// ── 涅槃 ────────────────────────────────────────────────────────────────────

describe('涅槃（庞统 · 限定技）：濒死时弃三区所有牌、重置武将牌、摸三张、体力回复至 3', () => {
  const niepanTable = (seed: number) => {
    const a = table(3, seed);
    const pt = at(a.players, 0);
    const attacker = at(a.players, 1);
    const other = at(a.players, 2);
    landGeneral(pt, 'pangtong'); // maxHp3, skills ['niepan']
    attacker.agent = silent();
    other.agent = silent();
    return { ...a, pt, attacker, other };
  };

  it('只有庞统濒死时可选发动：回复至 3、弃手牌+装备区+判定区所有牌、翻回正面、摸三张；之后不再求桃', async () => {
    const { room, notes, pt, attacker } = niepanTable(421);
    pt.setHp(1);
    pt.faceDown = true;
    const h1 = give(room, pt, 'slash', Suit.Spade, 7);
    const h2 = give(room, pt, 'jink', Suit.Heart, 2);
    const weapon = wear(room, pt, 'Crossbow', EquipSlot.Weapon, Suit.Club, 1);
    const armor = wear(room, pt, 'EightDiagram', EquipSlot.Armor, Suit.Spade, 2);
    const trick = give(room, pt, 'indulgence', Suit.Heart, 6, CardType.Trick, Place.DelayedTrick);
    const d1 = room.createCard('slash', Suit.Club, 3, CardType.Basic);
    const d2 = room.createCard('slash', Suit.Club, 4, CardType.Basic);
    const d3 = room.createCard('peach', Suit.Heart, 5, CardType.Basic);
    const d4 = room.createCard('jink', Suit.Diamond, 6, CardType.Basic);
    room.setDrawPile([d1, d2, d3, d4]);
    const invoked: string[] = [];
    pt.agent = scripted({ invoke: (skill) => { invoked.push(skill); return true; } }).agent;

    await room.damage({ from: attacker, to: pt, damage: 1, nature: DamageNature.Normal, chain: false });

    expect(invoked).toEqual(['niepan']);
    expect(pt.alive).toBe(true);
    expect(pt.hp).toBe(3);
    expect(pt.maxHp).toBe(3);
    expect(pt.hand.map((c) => c.id)).toEqual([d1.id, d2.id, d3.id]); // 弃光原手牌后摸三张
    expect(pt.equips.size).toBe(0);
    expect(pt.judgeZone).toHaveLength(0);
    expect(pt.faceDown).toBe(false);
    for (const gone of [h1, h2, weapon, armor, trick]) {
      expect(room.getCardPlace(gone.id)).toBe(Place.DiscardPile);
    }
    expect(room.getCardPlace(d4.id)).toBe(Place.DrawPile);
    const entry = used(notes, 'niepan')[0]!;
    expect(entry.player).toBe(pt);
    expect(entry.detail).toMatchObject({ limited: true, hpBefore: 0, hpAfter: 3, maxHp: 3, cardCount: 5, wasFaceDown: true });
    const turned = ofType<{ player: Player; faceDown: boolean; reason?: string }>(notes, Notify.TurnedOver);
    expect(turned).toEqual([expect.objectContaining({ player: pt, faceDown: false, reason: 'niepan' })]);
    // 发动后体力回到 3：不再进入求桃，直接脱离濒死
    expect(ofType(notes, Notify.CardAsked).filter((p) => (p as { req?: { pattern?: string } }).req?.pattern === 'peach')).toHaveLength(0);
    expect(ofType(notes, Notify.DyingResolved).some((p) => (p as { who?: Player }).who === pt)).toBe(true);
  });

  it('拒绝发动：照常走求桃/死亡流程（无人救则阵亡）', async () => {
    const { room, notes, pt, attacker } = niepanTable(422);
    pt.setHp(1);
    give(room, pt, 'jink', Suit.Heart, 2);
    const invoked: string[] = [];
    pt.agent = scripted({ invoke: (skill) => { invoked.push(skill); return false; } }).agent;
    await room.damage({ from: attacker, to: pt, damage: 1, nature: DamageNature.Normal, chain: false });
    expect(invoked).toEqual(['niepan']);
    expect(pt.alive).toBe(false);
    expect(used(notes, 'niepan')).toHaveLength(0);
  });

  it('不是濒死不会询问（普通受伤不触发）', async () => {
    const { room, notes, pt, attacker } = niepanTable(423);
    pt.setHp(3);
    const invoked: string[] = [];
    pt.agent = scripted({ invoke: (skill) => { invoked.push(skill); return true; } }).agent;
    await room.damage({ from: attacker, to: pt, damage: 1, nature: DamageNature.Normal, chain: false });
    expect(pt.hp).toBe(2);
    expect(invoked).not.toContain('niepan');
    expect(used(notes, 'niepan')).toHaveLength(0);
  });

  it('每局仅一次：发动过后再次濒死不会再询问、不会再触发，最终阵亡', async () => {
    const { room, notes, pt, attacker } = niepanTable(424);
    pt.setHp(1);
    basicStack(room, 4);
    const invoked: string[] = [];
    pt.agent = scripted({ invoke: (skill) => { invoked.push(skill); return true; } }).agent;
    await room.damage({ from: attacker, to: pt, damage: 1, nature: DamageNature.Normal, chain: false });
    expect(used(notes, 'niepan')).toHaveLength(1);
    expect(pt.hp).toBe(3);
    expect(invoked.filter((s) => s === 'niepan')).toHaveLength(1);

    pt.setHp(1);
    await room.damage({ from: attacker, to: pt, damage: 1, nature: DamageNature.Normal, chain: false });
    expect(invoked.filter((s) => s === 'niepan')).toHaveLength(1);
    expect(used(notes, 'niepan')).toHaveLength(1);
    expect(pt.alive).toBe(false);
  });

  it('庞统主公发动涅槃也只回复至 3 点（上限 4 不回满）、摸三张照旧', async () => {
    const a = table(2, 425);
    const pt = at(a.players, 0);
    pt.role = Role.Lord;
    landGeneral(pt, 'pangtong');
    expect(pt.maxHp).toBe(4);
    pt.setHp(1);
    basicStack(a.room, 4);
    pt.agent = scripted({ invoke: (skill) => skill === 'niepan' }).agent;
    await a.room.damage({ from: at(a.players, 1), to: pt, damage: 1, nature: DamageNature.Normal, chain: false });
    expect(pt.alive).toBe(true);
    expect(pt.hp).toBe(3);
    expect(pt.maxHp).toBe(4);
    expect(pt.hand).toHaveLength(3);
    expect(used(a.notes, 'niepan')[0]!.detail).toMatchObject({ hpBefore: 0, hpAfter: 3, maxHp: 4 });
  });

  it('完杀生效（贾诩回合）时涅槃仍可在求桃前发动自救', async () => {
    const a = table(3, 426);
    const pt = at(a.players, 0);
    const jiaxu = at(a.players, 1);
    landGeneral(pt, 'pangtong');
    landGeneral(jiaxu, 'jiaxu'); // 含 wansha
    pt.setHp(1);
    a.room.currentPlayer = jiaxu;
    basicStack(a.room, 3);
    pt.agent = scripted({ invoke: (skill) => skill === 'niepan' }).agent;
    at(a.players, 2).agent = silent();
    await a.room.damage({ from: jiaxu, to: pt, damage: 1, nature: DamageNature.Normal, chain: false });
    expect(pt.alive).toBe(true);
    expect(pt.hp).toBe(3);
    expect(used(a.notes, 'niepan')).toHaveLength(1);
    // 完杀没有走到限制求桃那一步（体力已回正）
    expect(ofType(a.notes, Notify.CardAsked).filter((p) => (p as { req?: { pattern?: string } }).req?.pattern === 'peach')).toHaveLength(0);
  });

  it('AI 必发动：真实 AiAgent 的庞统濒死立即涅槃存活', async () => {
    const a = table(3, 427); // 默认 AiAgent
    const pt = at(a.players, 0);
    landGeneral(pt, 'pangtong');
    pt.setHp(1);
    basicStack(a.room, 3);
    await a.room.damage({ from: at(a.players, 1), to: pt, damage: 1, nature: DamageNature.Normal, chain: false });
    expect(pt.alive).toBe(true);
    expect(pt.hp).toBe(3);
    expect(used(a.notes, 'niepan')).toHaveLength(1);
    expect(used(a.notes, 'niepan')[0]!.player).toBe(pt);
  });
});

// ── 悲歌 ────────────────────────────────────────────────────────────────────

describe('悲歌（蔡文姬）：角色受到【杀】伤害后可弃一张牌令其判定，按有效花色四分支', () => {
  const beigeTable = (seed: number, count = 3) => {
    const a = table(count, seed);
    const cw = at(a.players, 0);
    const victim = at(a.players, 1);
    const source = at(a.players, 2);
    landGeneral(cw, 'caiwenji'); // skills beige + duanchang
    return { ...a, cw, victim, source };
  };
  const slashCard = (room: import('../src/engine').Room) => room.createCard('slash', Suit.Spade, 7, CardType.Basic);
  /** 只放悲歌需要的判定牌 + 后续摸牌用的牌 */
  const judgeStack = (room: import('../src/engine').Room, suit: Suit, n = 1, extra: number = 0) =>
    basicStack(room, 1 + extra, [
      ['jink', suit, n, CardType.Basic],
      ...Array.from({ length: extra }, (_, i) => ['slash', Suit.Club, ((i % 9) + 2) as number, CardType.Basic] as [string, Suit, number, CardType]),
    ]);

  it('红桃♥：受伤角色回复 1 点体力（弃置悲歌成本牌）', async () => {
    const { room, notes, cw, victim, source } = beigeTable(431);
    const cost = give(room, cw, 'slash', Suit.Club, 3);
    judgeStack(room, Suit.Heart, 5);
    cw.agent = scripted({ invoke: (skill) => skill === 'beige', cards: (req) => (req.reason === 'beige' ? [cost] : req.candidates.slice(0, req.min)) }).agent;
    source.agent = silent();
    await room.damage({ from: source, to: victim, damage: 1, nature: DamageNature.Normal, chain: false, card: slashCard(room) });

    expect(victim.hp).toBe(4); // 4 → 3（伤害）→ 4（悲歌回复）
    expect(cw.hand).toHaveLength(0);
    expect(room.getCardPlace(cost.id)).toBe(Place.DiscardPile);
    const entry = used(notes, 'beige')[0]!;
    expect(entry.player).toBe(cw);
    expect(entry.detail).toMatchObject({ phase: 'invoke', target: victim, source, suit: Suit.Heart, card: cost });
    expect(ofType<{ player: Player; source?: string }>(notes, Notify.HpRecovered).some((p) => p.player === victim && p.source === 'beige')).toBe(true);
  });

  it('方块♦：受伤角色摸两张牌', async () => {
    const { room, notes, cw, victim, source } = beigeTable(432);
    const cost = give(room, cw, 'slash', Suit.Club, 3);
    judgeStack(room, Suit.Diamond, 6, 3);
    cw.agent = scripted({ invoke: (skill) => skill === 'beige', cards: (req) => (req.reason === 'beige' ? [cost] : req.candidates.slice(0, req.min)) }).agent;
    source.agent = silent();
    await room.damage({ from: source, to: victim, damage: 1, nature: DamageNature.Normal, chain: false, card: slashCard(room) });

    expect(victim.hp).toBe(3); // 只有伤害，没有回复
    expect(victim.hand).toHaveLength(2);
    expect(used(notes, 'beige')[0]!.detail).toMatchObject({ suit: Suit.Diamond, target: victim });
  });

  it('梅花♣：伤害来源弃两张牌（手牌/装备区）；不足两张全弃；无来源或来源已死则跳过', async () => {
    // 来源有 3 张：弃 2 留 1
    {
      const { room, notes, cw, victim, source } = beigeTable(433);
      const cost = give(room, cw, 'slash', Suit.Club, 3);
      const s1 = give(room, source, 'slash', Suit.Spade, 8);
      const s2 = give(room, source, 'jink', Suit.Heart, 4);
      const s3 = give(room, source, 'peach', Suit.Diamond, 6);
      judgeStack(room, Suit.Club, 9);
      cw.agent = scripted({ invoke: (skill) => skill === 'beige', cards: (req) => (req.reason === 'beige' ? [cost] : req.candidates.slice(0, req.min)) }).agent;
      source.agent = scripted({ discard: (req) => req.candidates.slice(0, req.count) }).agent;
      await room.damage({ from: source, to: victim, damage: 1, nature: DamageNature.Normal, chain: false, card: slashCard(room) });
      expect(source.hand).toHaveLength(1);
      expect(room.getCardPlace(s1.id)).toBe(Place.DiscardPile);
      expect(room.getCardPlace(s2.id)).toBe(Place.DiscardPile);
      expect(room.getCardPlace(s3.id)).toBe(Place.Hand);
      const discarded = ofType<{ player: Player; cards: Card[]; skill?: string }>(notes, Notify.CardsDiscarded).filter((p) => p.player === source);
      expect(discarded).toHaveLength(1);
      expect(discarded[0]!.skill).toBe('beige');
      expect(discarded[0]!.cards).toHaveLength(2);
      expect(used(notes, 'beige')[0]!.detail).toMatchObject({ suit: Suit.Club, sourceAlive: true, sourceCardCount: 3 });
    }
    // 来源只有 1 张：不足两张全弃；装备区的牌也在可弃范围
    {
      const { room, notes, cw, victim, source } = beigeTable(434);
      const cost = give(room, cw, 'slash', Suit.Club, 3);
      const only = give(room, source, 'jink', Suit.Heart, 4);
      judgeStack(room, Suit.Club, 9);
      cw.agent = scripted({ invoke: (skill) => skill === 'beige', cards: (req) => (req.reason === 'beige' ? [cost] : req.candidates.slice(0, req.min)) }).agent;
      source.agent = scripted({ discard: (req) => req.candidates.slice(0, req.count) }).agent;
      await room.damage({ from: source, to: victim, damage: 1, nature: DamageNature.Normal, chain: false, card: slashCard(room) });
      expect(source.hand).toHaveLength(0);
      expect(room.getCardPlace(only.id)).toBe(Place.DiscardPile);
      expect(used(notes, 'beige')[0]!.detail).toMatchObject({ suit: Suit.Club, sourceAlive: true, sourceCardCount: 1 });
    }
    // 无来源（闪电/失去体力之后的无源伤害）：不弃牌、不报错
    {
      const { room, notes, cw, victim } = beigeTable(435);
      const cost = give(room, cw, 'slash', Suit.Club, 3);
      judgeStack(room, Suit.Club, 9);
      cw.agent = scripted({ invoke: (skill) => skill === 'beige', cards: (req) => (req.reason === 'beige' ? [cost] : req.candidates.slice(0, req.min)) }).agent;
      await room.damage({ to: victim, damage: 1, nature: DamageNature.Normal, chain: false, card: slashCard(room) });
      expect(used(notes, 'beige')[0]!.detail).toMatchObject({ suit: Suit.Club, sourceAlive: false });
      expect(victim.hp).toBe(3);
    }
    // 来源已阵亡：分支跳过
    {
      const { room, notes, cw, victim, source } = beigeTable(436);
      const cost = give(room, cw, 'slash', Suit.Club, 3);
      judgeStack(room, Suit.Club, 9);
      cw.agent = scripted({ invoke: (skill) => skill === 'beige', cards: (req) => (req.reason === 'beige' ? [cost] : req.candidates.slice(0, req.min)) }).agent;
      source.alive = false;
      const s1 = give(room, source, 'slash', Suit.Spade, 8);
      await room.damage({ from: source, to: victim, damage: 1, nature: DamageNature.Normal, chain: false, card: slashCard(room) });
      expect(used(notes, 'beige')[0]!.detail).toMatchObject({ suit: Suit.Club, sourceAlive: false });
      expect(source.hand).toContain(s1); // 死人不弃牌
    }
  });

  it('黑桃♠：伤害来源将武将牌翻面；无来源/来源已死则跳过', async () => {
    {
      const { room, notes, cw, victim, source } = beigeTable(437);
      const cost = give(room, cw, 'jink', Suit.Heart, 4);
      judgeStack(room, Suit.Spade, 9);
      cw.agent = scripted({ invoke: (skill) => skill === 'beige', cards: (req) => (req.reason === 'beige' ? [cost] : req.candidates.slice(0, req.min)) }).agent;
      source.agent = silent();
      await room.damage({ from: source, to: victim, damage: 1, nature: DamageNature.Normal, chain: false, card: slashCard(room) });
      expect(source.faceDown).toBe(true);
      expect(victim.faceDown).toBe(false);
      const turned = ofType<{ player: Player; faceDown: boolean; reason?: string }>(notes, Notify.TurnedOver);
      expect(turned).toEqual([expect.objectContaining({ player: source, faceDown: true, reason: 'beige' })]);
      expect(used(notes, 'beige')[0]!.detail).toMatchObject({ suit: Suit.Spade, sourceAlive: true });
    }
    {
      const { room, notes, cw, victim } = beigeTable(438);
      const cost = give(room, cw, 'jink', Suit.Heart, 4);
      judgeStack(room, Suit.Spade, 9);
      cw.agent = scripted({ invoke: (skill) => skill === 'beige', cards: (req) => (req.reason === 'beige' ? [cost] : req.candidates.slice(0, req.min)) }).agent;
      await room.damage({ to: victim, damage: 1, nature: DamageNature.Normal, chain: false, card: slashCard(room) });
      expect(used(notes, 'beige')[0]!.detail).toMatchObject({ suit: Suit.Spade, sourceAlive: false });
      expect(ofType(notes, Notify.TurnedOver)).toHaveLength(0);
    }
  });

  it('成本可从装备区弃（无手牌也能发动）；取消选成本不发动、不判定不扣牌', async () => {
    {
      const { room, notes, cw, victim, source } = beigeTable(439);
      const armor = wear(room, cw, 'EightDiagram', EquipSlot.Armor, Suit.Spade, 2);
      judgeStack(room, Suit.Diamond, 6, 2);
      let seen: Card[] = [];
      cw.agent = scripted({
        invoke: (skill) => skill === 'beige',
        cards: (req) => {
          if (req.reason !== 'beige') return req.candidates.slice(0, req.min);
          seen = [...req.candidates];
          return [armor];
        },
      }).agent;
      source.agent = silent();
      await room.damage({ from: source, to: victim, damage: 1, nature: DamageNature.Normal, chain: false, card: slashCard(room) });
      expect(seen.map((c) => c.id)).toEqual([armor.id]);
      expect(cw.equips.size).toBe(0);
      expect(room.getCardPlace(armor.id)).toBe(Place.DiscardPile);
      expect(victim.hand).toHaveLength(2);
      expect(used(notes, 'beige')).toHaveLength(1);
    }
    {
      const { room, notes, cw, victim, source } = beigeTable(440);
      const cost = give(room, cw, 'slash', Suit.Club, 3);
      const judge = room.createCard('jink', Suit.Heart, 5, CardType.Basic);
      room.setDrawPile([judge]);
      cw.agent = scripted({ invoke: (skill) => skill === 'beige', cards: () => null }).agent;
      source.agent = silent();
      await room.damage({ from: source, to: victim, damage: 1, nature: DamageNature.Normal, chain: false, card: slashCard(room) });
      expect(cw.hand).toContain(cost);
      expect(victim.hp).toBe(3); // 没有回复
      expect(used(notes, 'beige')).toHaveLength(0);
      expect(ofType(notes, Notify.JudgeFinished)).toHaveLength(0);
      expect(room.deck).toHaveLength(1); // 没有抽判定牌
    }
  });

  it('只有【杀】伤害才触发：决斗/无伤害牌不询问；致命阵亡者不再触发；1 次 2 点伤害只触发一次', async () => {
    // 非【杀】伤害牌
    {
      const { room, notes, cw, victim, source } = beigeTable(441);
      give(room, cw, 'slash', Suit.Club, 3);
      const invoked: string[] = [];
      cw.agent = scripted({ invoke: (skill) => { invoked.push(skill); return true; } }).agent;
      source.agent = silent();
      const duel = room.createCard('duel', Suit.Spade, 1, CardType.Trick);
      await room.damage({ from: source, to: victim, damage: 1, nature: DamageNature.Normal, chain: false, card: duel });
      expect(invoked).not.toContain('beige');
      expect(used(notes, 'beige')).toHaveLength(0);
    }
    // 致命阵亡：先濒死/死亡，Damaged 不再发 → 不发动
    {
      const { room, notes, cw, victim, source } = beigeTable(442);
      const cost = give(room, cw, 'slash', Suit.Club, 3);
      victim.setHp(1);
      const invoked: string[] = [];
      cw.agent = scripted({ invoke: (skill) => { invoked.push(skill); return true; } }).agent;
      source.agent = silent();
      victim.agent = silent();
      await room.damage({ from: source, to: victim, damage: 1, nature: DamageNature.Normal, chain: false, card: slashCard(room) });
      expect(victim.alive).toBe(false);
      expect(invoked).not.toContain('beige');
      expect(used(notes, 'beige')).toHaveLength(0);
      expect(cw.hand).toContain(cost);
    }
    // 一次 2 点伤害（杀）：只触发一次悲歌（红桃只回复 1 点）
    {
      const { room, notes, cw, victim, source } = beigeTable(443);
      const cost = give(room, cw, 'slash', Suit.Club, 3);
      judgeStack(room, Suit.Heart, 5);
      const invoked: string[] = [];
      cw.agent = scripted({ invoke: (skill) => { invoked.push(skill); return true; }, cards: (req) => (req.reason === 'beige' ? [cost] : req.candidates.slice(0, req.min)) }).agent;
      source.agent = silent();
      await room.damage({ from: source, to: victim, damage: 2, nature: DamageNature.Normal, chain: false, card: slashCard(room) });
      expect(invoked.filter((s) => s === 'beige')).toHaveLength(1);
      expect(used(notes, 'beige')).toHaveLength(1);
      expect(victim.hp).toBe(3); // 4 → 2（2 点伤害）→ 3（只回复 1 点）
      expect(ofType(notes, Notify.JudgeFinished).filter((p) => (p as { reason?: string }).reason === 'beige')).toHaveLength(1);
    }
  });

  it('红颜有效花色：小乔的♠判定视为♥ → 走回复分支而非翻面来源', async () => {
    const { room, notes, cw, victim, source } = beigeTable(444);
    grantGeneralSkills(victim, ['hongyan']);
    victim.maxHp = 3;
    victim.setHp(2); // 受伤前 2/3
    const cost = give(room, cw, 'slash', Suit.Club, 3);
    judgeStack(room, Suit.Spade, 9);
    cw.agent = scripted({ invoke: (skill) => skill === 'beige', cards: (req) => (req.reason === 'beige' ? [cost] : req.candidates.slice(0, req.min)) }).agent;
    source.agent = silent();
    await room.damage({ from: source, to: victim, damage: 1, nature: DamageNature.Normal, chain: false, card: slashCard(room) });

    expect(used(notes, 'beige')[0]!.detail).toMatchObject({ suit: Suit.Heart, target: victim });
    expect(victim.hp).toBe(2); // 2 → 1（伤害）→ 2（♥回复）
    expect(source.faceDown).toBe(false); // 没有走♠翻面
    expect(ofType(notes, Notify.TurnedOver)).toHaveLength(0);
  });

  it('改判后按最终有效花色：♠判定被鬼才改成♥ → 走回复分支', async () => {
    const a = table(4, 445);
    const cw = at(a.players, 0);
    const victim = at(a.players, 1);
    const source = at(a.players, 2);
    const retrialer = at(a.players, 3);
    landGeneral(cw, 'caiwenji');
    landGeneral(retrialer, 'simayi'); // 反馈 + 鬼才
    const cost = give(a.room, cw, 'slash', Suit.Club, 3);
    give(a.room, retrialer, 'jink', Suit.Heart, 3);
    judgeStack(a.room, Suit.Spade, 9);
    cw.agent = scripted({ invoke: (skill) => skill === 'beige', cards: (req) => (req.reason === 'beige' ? [cost] : req.candidates.slice(0, req.min)) }).agent;
    retrialer.agent = scripted({
      invoke: (skill) => skill === 'guicai',
      card: (req) => req.candidates[0] ?? null,
    }).agent;
    source.agent = silent();
    await a.room.damage({ from: source, to: victim, damage: 1, nature: DamageNature.Normal, chain: false, card: slashCard(a.room) });

    expect(used(a.notes, 'beige')[0]!.detail).toMatchObject({ suit: Suit.Heart, target: victim });
    expect(victim.hp).toBe(4); // 4 → 3（伤害）→ 4（改判为♥后回复）
    expect(source.faceDown).toBe(false);
    expect(ofType(a.notes, Notify.TurnedOver)).toHaveLength(0);
  });

  it('AI：受伤者是友方/自己时发动并弃最不值钱的牌（不烧桃）；对明确敌方受伤不资敌', async () => {
    // 友方主公受伤：忠臣蔡文姬发动，手牌 [桃, 杀] 弃杀保留桃
    {
      const a = table(3, 446);
      const cw = at(a.players, 0);
      const lord = at(a.players, 1);
      const rebel = at(a.players, 2);
      landGeneral(cw, 'caiwenji');
      cw.role = Role.Loyalist;
      lord.role = Role.Lord;
      rebel.role = Role.Rebel;
      const peach = give(a.room, cw, 'peach', Suit.Heart, 8);
      const slash = give(a.room, cw, 'slash', Suit.Club, 3);
      judgeStack(a.room, Suit.Heart, 5);
      rebel.agent = silent();
      await a.room.damage({ from: rebel, to: lord, damage: 1, nature: DamageNature.Normal, chain: false, card: slashCard(a.room) });
      expect(used(a.notes, 'beige')).toHaveLength(1);
      expect(used(a.notes, 'beige')[0]!.detail).toMatchObject({ suit: Suit.Heart, target: lord, card: slash });
      expect(cw.hand.map((c) => c.id)).toEqual([peach.id]); // 保留桃，弃了杀
      expect(lord.hp).toBe(4); // 主公 4（含+1）→ 3 → 4? landGeneral lord maxHp 4+1=5, hp5→4→5
    }
    // 明确敌方（主公）受伤：反贼蔡文姬不发动
    {
      const a = table(3, 447);
      const cw = at(a.players, 0);
      const lord = at(a.players, 1);
      const source = at(a.players, 2);
      landGeneral(cw, 'caiwenji');
      cw.role = Role.Rebel;
      lord.role = Role.Lord;
      const cost = give(a.room, cw, 'slash', Suit.Club, 3);
      // 真实 AiAgent：确实被问过是否发动【悲歌】，但 AI 拒绝发动（对明确敌方受伤不资敌）
      cw.agent = new AiAgent();
      source.agent = silent();
      await a.room.damage({ from: source, to: lord, damage: 1, nature: DamageNature.Normal, chain: false, card: slashCard(a.room) });
      expect(ofType<{ skill?: string }>(a.notes, Notify.SkillInvokeAsked).some((p) => p.skill === 'beige')).toBe(true);
      expect(used(a.notes, 'beige')).toHaveLength(0);
      expect(cw.hand).toContain(cost);
    }
  });
});
