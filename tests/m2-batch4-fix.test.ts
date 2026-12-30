import { describe, expect, it } from 'vitest';
import { AiAgent } from '../src/ai/ai-agent';
import {
  CardType, CardUseReason, EquipSlot, Notify, Phase, Place, Player, Role, Room, Suit,
  buildStandardDeck, canSelectTarget, createGeneralSkill, landGeneral, playPhases,
} from '../src/engine';
import type {
  Agent, Card, CardChoiceRequest, CardRequest, ChoiceRequest, DiscardRequest, Presenter, UseCardAnswer, UseCardRequest,
} from '../src/engine';
import { logEntries } from '../src/shared/log';

/** phase30 批次4 复验退回修复（V1/V2）回归：A 求杀窗口 / B 国色顺手 / C 连弩自身 / D 青釭万箭 / E-G AI 决策 */

interface Note { readonly type: Notify; readonly payload: unknown }
function table(count = 2, seed = 41) {
  const notes: Note[] = [];
  const presenter: Presenter = { onNotify: (type, payload) => void notes.push({ type, payload }) };
  const room = new Room({ seed, presenter, turnLimit: 1600 });
  const players: Player[] = [];
  for (let s = 0; s < count; s += 1) players.push(room.addPlayer(new Player(s, s, s === 0 ? 'P0' : `P${s}`, 4, new AiAgent())));
  room.setDrawPile(buildStandardDeck(room, 108));
  return { room, players, notes };
}
const at = (ps: readonly Player[], i: number): Player => { const p = ps[i]; if (!p) throw new Error('no player'); return p; };
const silent: Agent = {
  askForCard: async () => null, askForUseCard: async () => null, askForChoice: async (_p, r: ChoiceRequest) => r.choices[0] ?? '',
  askForPlayerChosen: async () => null, askForSkillInvoke: async () => false,
  askForDiscard: async (_p, r: DiscardRequest) => r.candidates.slice(0, r.count),
  askForCardChosen: async (_p, r: CardChoiceRequest) => r.visible[0] ?? null,
};
interface Opts {
  invoke?: (skill: string, data?: unknown) => boolean;
  discard?: (req: DiscardRequest) => Card[];
  cards?: (req: CardRequest) => Card | null;
  choice?: (req: ChoiceRequest) => string;
  use?: (req: UseCardRequest) => UseCardAnswer | null;
  cardChosen?: (req: CardChoiceRequest) => Card | null;
}
const scripted = (opts: Opts = {}) => {
  const invoked: string[] = []; const discards: DiscardRequest[] = []; const uses: UseCardRequest[] = []; const cardAsks: CardRequest[] = [];
  const agent: Agent = {
    ...silent,
    askForSkillInvoke: async (_p, skill, data) => { invoked.push(skill); return opts.invoke ? opts.invoke(skill, data) : false; },
    askForDiscard: async (_p, req) => { discards.push(req); return opts.discard ? opts.discard(req) : req.candidates.slice(0, req.count); },
    askForCard: async (_p, req) => { cardAsks.push(req); return opts.cards ? opts.cards(req) : (req.candidates[0] ?? null); },
    askForChoice: async (_p, req) => (opts.choice ? opts.choice(req) : (req.choices[0] ?? '')),
    askForUseCard: async (_p, req) => { uses.push(req); return opts.use ? opts.use(req) : null; },
    askForCardChosen: async (_p, req) => (opts.cardChosen ? opts.cardChosen(req) : (req.visible[0] ?? null)),
  };
  return { agent, invoked, discards, uses, cardAsks };
};
const give = (room: Room, p: Player, name: string, suit: Suit = Suit.Spade, n = 7, type: CardType = CardType.Basic, place: Place = Place.Hand): Card => {
  const c = room.createCard(name, suit, n, type); p.addCard(c, place); room.setCardMapping(c.id, p, place); return c;
};
const wear = (room: Room, p: Player, name: string, slot: EquipSlot, suit: Suit = Suit.Diamond, n = 5): Card => {
  const c = room.createCard(name, suit, n, CardType.Equip); p.equip(c, slot); room.setCardMapping(c.id, p, Place.Equip); return c;
};
const stack = (room: Room, specs: Array<[string, Suit, number, CardType?]>) => {
  const cards = specs.map(([name, suit, n, type]) => room.createCard(name, suit, n, type ?? CardType.Basic));
  room.setDrawPile(cards);
  return [...cards];
};
interface ViewAsData {
  hasReal?: boolean;
  beneficiary?: Player;
  context?: { kind?: string; from?: Player; target?: Player; cardName?: string };
}
interface NotePayload {
  player: Player;
  card: Card;
  subcards: Card[];
  cards: Card[];
  skill: string;
  detail: Record<string, unknown>;
  purpose: string;
  subject: Player;
  candidates: Array<{ card: Card; targets: Player[] }>;
  context: { kind?: string; from?: Player; target?: Player; card?: Card };
  data: ViewAsData;
  against: { card: Card; from?: Player; to?: Player };
  by: Player;
  pattern: string;
  prompt: string;
  forcedBy: string;
  phase: string;
  reason: string;
  providedBy: Player;
  providedVia: string;
}
const notesOf = (notes: readonly Note[], type: Notify): NotePayload[] => notes.filter((n) => n.type === type).map((n) => n.payload as NotePayload);
const used = (notes: readonly Note[], skill: string) => notesOf(notes, Notify.SkillUsed).filter((p) => p.skill === skill);
const textOf = (type: Notify, payload: unknown) => logEntries(type, payload).map((e) => e.text).join(String.fromCharCode(10));

// ── A. 借刀杀人 / 青龙偃月刀 求杀窗口统一接纳 ViewAs（武圣/龙胆/丈八） ──────────────

describe('A 求杀窗口：借刀杀人 × 武圣/龙胆/丈八', () => {
  const collateralTable = (seed: number, general: string, weapon: string) => {
    const a = table(2, seed);
    const src = at(a.players, 0); const killer = at(a.players, 1);
    landGeneral(killer, general);
    const wp = wear(a.room, killer, weapon, EquipSlot.Weapon, Suit.Spade, 6);
    const col = give(a.room, src, 'collateral', Suit.Spade, 12, CardType.Trick);
    src.phase = Phase.Play; a.room.currentPlayer = src; src.agent = silent;
    return { ...a, src, killer, wp, col };
  };

  it('借刀×武圣：非出牌阶段的关羽用红闪转化出杀，武器保留、红闪进弃牌、日志写武圣与子牌', async () => {
    const t = collateralTable(301, 'guanyu', 'QinggangSword');
    const redJ = give(t.room, t.killer, 'jink', Suit.Diamond, 6);
    t.killer.phase = Phase.NotActive;
    const s = scripted({ use: (req) => {
      const c = req.candidates.find((x) => x.card.viewAsSkill === 'wusheng');
      return c ? { card: c.card, targets: [...c.targets] } : null;
    } });
    t.killer.agent = s.agent;
    await t.room.useCard({ from: t.src, card: t.col, to: [t.killer, t.src], reason: CardUseReason.Play });
    expect(s.uses).toHaveLength(1);
    expect(s.uses[0]!.purpose).toBe('collateral');
    expect(s.uses[0]!.candidates.some((c) => c.card.viewAsSkill === 'wusheng' && c.card.subcards?.[0] === redJ.id)).toBe(true);
    expect(t.src.hp).toBe(3);
    expect(t.killer.equips.get(EquipSlot.Weapon)?.objectName).toBe('QinggangSword');
    expect(t.room.discardPile.map((c) => c.id)).toContain(redJ.id);
    const cu = notesOf(t.notes, Notify.CardUsed).find((p) => p.card?.viewAsSkill === 'wusheng')!;
    expect(cu.card).toMatchObject({ objectName: 'slash', viewAsSkill: 'wusheng' });
    expect((cu.subcards as Card[]).map((c) => c.id)).toEqual([redJ.id]);
    expect(cu.forcedBy).toBe('collateral');
    expect(textOf(Notify.CardUsed, cu)).toContain('武圣转化');
    expect(textOf(Notify.CardUsed, cu)).toContain('【闪】♦6');
    expect((s.uses[0]!.candidates.find((c) => c.card.viewAsSkill === 'wusheng')!.card.viewAsSkill)).toBe('wusheng');
  });

  it('借刀×武圣 真杀对照：有真杀时优先出真杀，不误报无法出杀而交武器', async () => {
    const t = collateralTable(303, 'guanyu', 'QinggangSword');
    const real = give(t.room, t.killer, 'slash', Suit.Spade, 8);
    give(t.room, t.killer, 'jink', Suit.Diamond, 6);
    const s = scripted({ use: (req) => {
      const c = req.candidates.find((x) => x.card.id === real.id);
      return c ? { card: c.card, targets: [...c.targets] } : null;
    } });
    t.killer.agent = s.agent;
    await t.room.useCard({ from: t.src, card: t.col, to: [t.killer, t.src], reason: CardUseReason.Play });
    expect(s.uses[0]!.candidates.some((c) => c.card.id === real.id)).toBe(true);
    expect(t.src.hp).toBe(3);
    expect(t.killer.equips.get(EquipSlot.Weapon)?.objectName).toBe('QinggangSword');
    expect(t.room.discardPile.map((c) => c.id)).toContain(real.id);
    expect(notesOf(t.notes, Notify.CardUsed).some((p) => p.card?.viewAsSkill === 'wusheng')).toBe(false);
  });

  it('借刀×龙胆：赵云手牌闪当杀响应借刀，闪离手进弃牌并造成伤害', async () => {
    const t = collateralTable(305, 'zhaoyun', 'QinggangSword');
    const jink = give(t.room, t.killer, 'jink', Suit.Diamond, 9);
    t.killer.phase = Phase.NotActive;
    const s = scripted({ use: (req) => {
      const c = req.candidates.find((x) => x.card.viewAsSkill === 'longdan' && x.card.objectName === 'slash');
      return c ? { card: c.card, targets: [...c.targets] } : null;
    } });
    t.killer.agent = s.agent;
    await t.room.useCard({ from: t.src, card: t.col, to: [t.killer, t.src], reason: CardUseReason.Play });
    expect(t.src.hp).toBe(3);
    expect(t.killer.equips.get(EquipSlot.Weapon)?.objectName).toBe('QinggangSword');
    expect(t.killer.hand.some((c) => c.id === jink.id)).toBe(false);
    expect(t.room.discardPile.map((c) => c.id)).toContain(jink.id);
    const cu = notesOf(t.notes, Notify.CardUsed).find((p) => p.card?.viewAsSkill === 'longdan')!;
    expect(cu.card).toMatchObject({ objectName: 'slash', viewAsSkill: 'longdan' });
    expect(textOf(Notify.CardUsed, cu)).toContain('龙胆转化');
    expect(textOf(Notify.CardUsed, cu)).toContain('【闪】♦9');
  });

  it('借刀×丈八：两张手牌合成杀响应借刀，子牌双进弃牌、丈八仍装备', async () => {
    const t = collateralTable(307, 'lvbu', 'Spear');
    const c1 = give(t.room, t.killer, 'jink', Suit.Heart, 4);
    const c2 = give(t.room, t.killer, 'peach', Suit.Club, 3);
    t.killer.phase = Phase.NotActive;
    const s = scripted({ use: (req) => {
      const c = req.candidates.find((x) => x.card.objectName === 'slash' && (x.card.subcards?.length ?? 0) === 2);
      return c ? { card: c.card, targets: [...c.targets] } : null;
    } });
    t.killer.agent = s.agent;
    await t.room.useCard({ from: t.src, card: t.col, to: [t.killer, t.src], reason: CardUseReason.Play });
    expect(t.src.hp).toBe(3);
    expect(t.killer.equips.get(EquipSlot.Weapon)?.objectName).toBe('Spear');
    expect(t.killer.hand).toHaveLength(0);
    expect(t.room.discardPile.map((c) => c.id)).toEqual(expect.arrayContaining([c1.id, c2.id]));
    const cu = notesOf(t.notes, Notify.CardUsed).find((p) => p.card?.id !== undefined && p.card.id < 0 && (p.card.subcards?.length ?? 0) === 2)!;
    expect((cu.subcards as Card[]).map((c) => c.suit).sort()).toEqual([Suit.Club, Suit.Heart].sort());
    const line = textOf(Notify.CardUsed, cu);
    expect(line).toContain('丈八蛇矛转化');
    expect(line).toContain('【桃】♣3');
    expect(line).toContain('【闪】♥4');
  });

  it('借刀 AI：反贼关羽/赵云/丈八持有者用最低代价转化出杀（不交武器、不资敌）', async () => {
    for (const [seed, general, weapon, hand, expectSkill] of [
      [311, 'guanyu', 'QinggangSword', 'jink', 'wusheng'],
      [313, 'zhaoyun', 'QinggangSword', 'jink', 'longdan'],
      [317, 'lvbu', 'Spear', 'two', ''],
    ] as const) {
      const t = collateralTable(seed, general, weapon);
      t.killer.role = Role.Rebel; // 2 人 主公+反贼 → 唯一对手是敌方
      t.src.role = Role.Lord;
      if (hand === 'jink') give(t.room, t.killer, 'jink', Suit.Diamond, 6);
      else { give(t.room, t.killer, 'jink', Suit.Spade, 8); give(t.room, t.killer, 'jink', Suit.Club, 9); }
      t.killer.phase = Phase.NotActive;
      t.killer.agent = new AiAgent();
      await t.room.useCard({ from: t.src, card: t.col, to: [t.killer, t.src], reason: CardUseReason.Play });
      expect(t.src.hp, `seed=${seed}`).toBe(3);
      expect(t.killer.equips.get(EquipSlot.Weapon)?.objectName).toBe(weapon);
      const cu = notesOf(t.notes, Notify.CardUsed).find((p) => p.player === t.killer && p.card?.objectName === 'slash')!;
      expect(cu, `seed=${seed}`).toBeDefined();
      if (expectSkill) expect(cu.card.viewAsSkill).toBe(expectSkill);
      else expect((cu.card.subcards as number[]).length).toBe(2);
      expect(t.killer.hand).toHaveLength(0);
    }
  });
});

describe('A 求杀窗口：青龙偃月刀追刀 × 武圣/龙胆/真杀对照', () => {
  const bladeTable = (seed: number, general: string) => {
    const a = table(2, seed);
    const atk = at(a.players, 0); const def = at(a.players, 1);
    landGeneral(atk, general); landGeneral(def, 'lvbu');
    wear(a.room, atk, 'Blade', EquipSlot.Weapon, Suit.Spade, 5);
    atk.phase = Phase.Play; a.room.currentPlayer = atk;
    const jink = give(a.room, def, 'jink', Suit.Diamond, 2);
    def.agent = { ...silent, askForCard: async (_p, req) => req.candidates[0] ?? null };
    return { ...a, atk, def, jink };
  };

  it('青龙×武圣：首杀被闪后以红牌转化追刀，同目标受伤、不占本回合杀次数、红牌离手', async () => {
    const t = bladeTable(321, 'guanyu');
    const first = give(t.room, t.atk, 'slash', Suit.Spade, 8);
    const red = give(t.room, t.atk, 'jink', Suit.Diamond, 6);
    const s = scripted({ use: (req) => {
      const c = req.candidates.find((x) => x.card.viewAsSkill === 'wusheng');
      return c ? { card: c.card, targets: [...c.targets] } : null;
    } });
    t.atk.agent = s.agent;
    await t.room.useCard({ from: t.atk, card: first, to: [t.def], reason: CardUseReason.Play });
    expect(s.uses).toHaveLength(1);
    expect(s.uses[0]!.purpose).toBe('blade');
    expect(s.uses[0]!.subject).toBe(t.def);
    expect(s.uses[0]!.candidates.every((c) => c.targets.length === 1 && c.targets[0] === t.def)).toBe(true);
    expect(t.def.hp).toBe(3); // 首杀被闪，追刀命中
    expect(t.def.hand.some((c) => c.id === t.jink.id)).toBe(false);
    expect(t.room.discardPile.map((c) => c.id)).toEqual(expect.arrayContaining([first.id, t.jink.id, red.id]));
    expect(t.atk.slashCount()).toBe(1); // 追刀不占次数、不额外记历史
    expect(t.atk.equips.get(EquipSlot.Weapon)?.objectName).toBe('Blade');
    const cu = notesOf(t.notes, Notify.CardUsed).find((p) => p.card?.viewAsSkill === 'wusheng')!;
    expect(cu.forcedBy).toBe('blade');
    expect((cu.subcards as Card[]).map((c) => c.id)).toEqual([red.id]);
    expect(textOf(Notify.CardUsed, cu)).toContain('武圣转化');
    expect(used(t.notes, 'Blade')).toHaveLength(1);
    expect(notesOf(t.notes, Notify.UseCardDeclined)).toHaveLength(0);
  });

  it('青龙×龙胆：首杀被闪后以手牌闪转化追刀命中', async () => {
    const t = bladeTable(323, 'zhaoyun');
    const first = give(t.room, t.atk, 'slash', Suit.Spade, 8);
    const jink = give(t.room, t.atk, 'jink', Suit.Diamond, 10);
    const s = scripted({ use: (req) => {
      const c = req.candidates.find((x) => x.card.viewAsSkill === 'longdan' && x.card.objectName === 'slash');
      return c ? { card: c.card, targets: [...c.targets] } : null;
    } });
    t.atk.agent = s.agent;
    await t.room.useCard({ from: t.atk, card: first, to: [t.def], reason: CardUseReason.Play });
    expect(t.def.hp).toBe(3);
    expect(t.atk.hand.some((c) => c.id === jink.id)).toBe(false);
    expect(t.room.discardPile.map((c) => c.id)).toContain(jink.id);
    expect(t.atk.slashCount()).toBe(1);
    const cu = notesOf(t.notes, Notify.CardUsed).find((p) => p.card?.viewAsSkill === 'longdan')!;
    expect(cu.forcedBy).toBe('blade');
    expect(textOf(Notify.CardUsed, cu)).toContain('龙胆转化');
    expect(textOf(Notify.CardUsed, cu)).toContain('【闪】♦10');
  });

  it('青龙 真杀对照：第二张真实杀照常追刀；无杀可追时记放弃', async () => {
    const t = bladeTable(325, 'zhanghe'); // 白板将（吕布已实装无双）
    const first = give(t.room, t.atk, 'slash', Suit.Spade, 8);
    const second = give(t.room, t.atk, 'slash', Suit.Club, 9);
    const s = scripted({ use: (req) => {
      const c = req.candidates.find((x) => x.card.id === second.id);
      return c ? { card: c.card, targets: [...c.targets] } : null;
    } });
    t.atk.agent = s.agent;
    await t.room.useCard({ from: t.atk, card: first, to: [t.def], reason: CardUseReason.Play });
    expect(t.def.hp).toBe(3);
    expect(t.atk.slashCount()).toBe(1);
    expect(t.room.discardPile.map((c) => c.id)).toEqual(expect.arrayContaining([first.id, second.id, t.jink.id]));
    expect(notesOf(t.notes, Notify.CardUsed).filter((p) => p.player === t.atk && p.card?.objectName === 'slash')).toHaveLength(2);
    expect(used(t.notes, 'Blade')).toHaveLength(1);

    // 主动放弃追刀：有候选但不选 → 记 UseCardDeclined purpose=blade，不记 Blade 生效
    const u = bladeTable(327, 'zhanghe');
    const only = give(u.room, u.atk, 'slash', Suit.Spade, 8);
    give(u.room, u.atk, 'slash', Suit.Club, 9);
    u.atk.agent = silent;
    await u.room.useCard({ from: u.atk, card: only, to: [u.def], reason: CardUseReason.Play });
    expect(u.def.hp).toBe(u.def.maxHp);
    expect(notesOf(u.notes, Notify.UseCardDeclined).some((p) => p.purpose === 'blade' && p.player === u.atk)).toBe(true);
    expect(used(u.notes, 'Blade')).toHaveLength(0);
    // 真的无杀可追：不弹空询问、无 Blade
    const v = bladeTable(328, 'zhanghe');
    const single = give(v.room, v.atk, 'slash', Suit.Spade, 8);
    const sv = scripted(); v.atk.agent = sv.agent;
    await v.room.useCard({ from: v.atk, card: single, to: [v.def], reason: CardUseReason.Play });
    expect(v.def.hp).toBe(v.def.maxHp);
    expect(sv.uses).toHaveLength(0);
    expect(used(v.notes, 'Blade')).toHaveLength(0);
  });

  it('青龙 AI：反贼关羽首杀被闪后用红闪追刀命中（AI 同走统一候选）', async () => {
    const t = bladeTable(329, 'guanyu');
    t.atk.role = Role.Rebel; t.def.role = Role.Lord;
    const first = give(t.room, t.atk, 'slash', Suit.Spade, 8);
    const red = give(t.room, t.atk, 'jink', Suit.Diamond, 6);
    t.atk.agent = new AiAgent();
    await t.room.useCard({ from: t.atk, card: first, to: [t.def], reason: CardUseReason.Play });
    expect(t.def.hp).toBe(3);
    expect(t.atk.slashCount()).toBe(1);
    expect(t.atk.hand.some((c) => c.id === red.id)).toBe(false);
    const cu = notesOf(t.notes, Notify.CardUsed).find((p) => p.player === t.atk && p.card?.viewAsSkill === 'wusheng')!;
    expect(cu.forcedBy).toBe('blade');
    expect(used(t.notes, 'Blade')).toHaveLength(1);
  });
});

// ── B. 国色虚拟乐被真实顺手牵羊选中：原子离区、无幽灵 ────────────────────────────

describe('B 国色虚拟乐离区（真实牌型）', () => {
  const setupGuose = async (seed: number) => {
    const a = table(3, seed);
    const dq = at(a.players, 0); const t = at(a.players, 1); const enemy = at(a.players, 2);
    landGeneral(dq, 'daqiao'); landGeneral(t, 'lvbu'); landGeneral(enemy, 'sunquan');
    dq.phase = Phase.Play; dq.agent = silent; t.agent = silent; enemy.agent = silent; a.room.currentPlayer = dq;
    const diamond = give(a.room, dq, 'jink', Suit.Diamond, 5);
    const tHand = give(a.room, t, 'slash', Suit.Spade, 9);
    const cand = a.room.usableCardsOf(dq).find((c) => c.card.viewAsSkill === 'guose')!;
    await a.room.useCard({ from: dq, card: cand.card, to: [t], reason: CardUseReason.Play });
    const virt = t.judgeZone[0]!;
    expect(virt.id).toBeLessThan(0);
    // P4B-02：生效中的虚拟延时锦囊，实体子牌停在专属保留区（Place.Special），不进弃牌堆、不参与洗回
    expect(a.room.getCardPlace(diamond.id)).toBe(Place.Special);
    expect(a.room.discardPile.map((c) => c.id)).not.toContain(diamond.id);
    return { ...a, dq, t, enemy, diamond, tHand, virt };
  };

  it('真实顺手牵羊选中虚拟乐：判定区清空、顺手者只拿实体方块牌、无幽灵判定', async () => {
    const t = await setupGuose(401);
    expect(t.enemy.distanceTo(t.t)).toBe(1);
    const sn = give(t.room, t.enemy, 'snatch', Suit.Spade, 3, CardType.Trick);
    t.enemy.phase = Phase.Play; t.room.currentPlayer = t.enemy;
    const chosen: Card[] = [];
    t.enemy.agent = { ...silent, askForCardChosen: async (_p, req) => { expect(req.visible.map((c) => c.id)).toEqual([t.virt.id]); const c = req.visible[0] ?? null; if (c) chosen.push(c); return c; } };
    await t.room.useCard({ from: t.enemy, card: sn, to: [t.t], reason: CardUseReason.Play });
    expect(chosen.map((c) => c.id)).toEqual([t.virt.id]);
    expect(t.t.judgeZone).toHaveLength(0);
    expect(t.room.getCardPlace(t.virt.id)).toBe(Place.DiscardPile);
    expect(t.room.getCardOwner(t.virt.id)).toBeUndefined();
    expect(t.enemy.hand.map((c) => c.id)).toEqual([t.diamond.id]);
    expect(t.room.getCardOwner(t.diamond.id)).toBe(t.enemy);
    expect(t.room.getCardPlace(t.diamond.id)).toBe(Place.Hand);
    expect(t.t.hand.map((c) => c.id)).toEqual([t.tHand.id]);
    expect(t.room.discardPile.filter((c) => c.id === t.diamond.id)).toHaveLength(0);
    expect(t.room.discardPile.map((c) => c.id)).toEqual([sn.id]);
    const obtained = notesOf(t.notes, Notify.CardsObtained).find((p) => p.player === t.enemy)!;
    expect((obtained.cards as Card[]).map((c) => c.id)).toEqual([t.diamond.id]);
    expect((obtained.cards as Card[])[0]!.id).toBeGreaterThan(0);
    const logText = textOf(Notify.CardsObtained, obtained);
    expect(logText).toContain('【闪】♦5');
    expect(logText).toContain('顺手牵羊');
    expect(logText).not.toMatch(/undefined|#-|object Object/);
    // 之后判定阶段无乐可判、不跳过出牌
    stack(t.room, [['slash', Suit.Spade, 8]]);
    await playPhases(t.room, t.t, [Phase.Judge]);
    expect(notesOf(t.notes, Notify.JudgeFinished).filter((p) => p.reason === 'indulgence')).toHaveLength(0);
    expect(t.t.skippedPhases.has(Phase.Play)).toBe(false);
    expect(t.room.deck.map((c) => c.objectName)).toEqual(['slash']); // 牌堆顶未被抽走判定
  });

  it('真实过河拆桥：弃置虚拟乐干净、子牌仍只在弃牌堆一份', async () => {
    const t = await setupGuose(403);
    const dis = give(t.room, t.enemy, 'dismantlement', Suit.Spade, 3, CardType.Trick);
    t.enemy.phase = Phase.Play; t.room.currentPlayer = t.enemy;
    t.enemy.agent = { ...silent, askForCardChosen: async (_p, req) => req.visible.find((c) => c.id === t.virt.id) ?? null };
    await t.room.useCard({ from: t.enemy, card: dis, to: [t.t], reason: CardUseReason.Play });
    expect(t.t.judgeZone).toHaveLength(0);
    expect(t.room.getCardPlace(t.virt.id)).toBe(Place.DiscardPile);
    expect(t.enemy.hand).toHaveLength(0);
    expect(t.room.discardPile.filter((c) => c.id === t.diamond.id)).toHaveLength(1);
    expect(t.room.getCardOwner(t.diamond.id)).toBeUndefined();
    stack(t.room, [['slash', Suit.Spade, 8]]);
    await playPhases(t.room, t.t, [Phase.Judge]);
    expect(notesOf(t.notes, Notify.JudgeFinished).filter((p) => p.reason === 'indulgence')).toHaveLength(0);
  });

  it('距离与无懈：距离 2 不可顺手；虚拟乐被无懈后不判定、映射弃牌堆、子牌一份', async () => {
    // 5 人环：大乔(0) 乐 T(1)；敌人(2) 到 T 距离 1，远位(3) 到 T 距离 2
    const a = table(5, 405);
    const dq = at(a.players, 0); const t = at(a.players, 1); const enemyNear = at(a.players, 2); const far = at(a.players, 3);
    for (const p of a.players) { p.agent = silent; }
    landGeneral(dq, 'daqiao'); landGeneral(t, 'lvbu');
    dq.phase = Phase.Play; a.room.currentPlayer = dq;
    const diamond = give(a.room, dq, 'jink', Suit.Diamond, 7);
    const cand = a.room.usableCardsOf(dq).find((c) => c.card.viewAsSkill === 'guose')!;
    await a.room.useCard({ from: dq, card: cand.card, to: [t], reason: CardUseReason.Play });
    const virt = t.judgeZone[0]!;
    expect(far.distanceTo(t)).toBe(2);
    const sn = give(a.room, far, 'snatch', Suit.Spade, 3, CardType.Trick);
    far.phase = Phase.Play; a.room.currentPlayer = far;
    expect(canSelectTarget(a.room, far, sn, [], t)).toBe(false);
    expect(a.room.usableCardsOf(far).some((c) => c.card.id === sn.id)).toBe(false);
    far.phase = Phase.NotActive;
    // 距离 1 的近处敌人：可被顺手指定（不改变原判定区正确性）
    const snNear = give(a.room, enemyNear, 'snatch', Suit.Spade, 4, CardType.Trick);
    expect(canSelectTarget(a.room, enemyNear, snNear, [], t)).toBe(true);
    expect(enemyNear.hand.some((c) => c.id === snNear.id)).toBe(true);

    // 无懈：另一局，近处敌人用真无懈抵消虚拟乐（判定阶段重放时询问）
    const b = table(3, 406);
    const dq2 = at(b.players, 0); const t2 = at(b.players, 1); const enemy = at(b.players, 2);
    for (const p of b.players) { p.agent = silent; }
    landGeneral(dq2, 'daqiao'); landGeneral(t2, 'lvbu'); landGeneral(enemy, 'sunquan');
    const dia2 = give(b.room, dq2, 'jink', Suit.Diamond, 7);
    dq2.phase = Phase.Play; b.room.currentPlayer = dq2;
    const cand2 = b.room.usableCardsOf(dq2).find((c) => c.card.viewAsSkill === 'guose')!;
    await b.room.useCard({ from: dq2, card: cand2.card, to: [t2], reason: CardUseReason.Play });
    const virt2 = t2.judgeZone[0]!;
    const nullCard = give(b.room, enemy, 'nullification', Suit.Diamond, 12, CardType.Trick);
    enemy.agent = scripted({ cards: (req) => (req.context?.kind === 'nullify' && req.context.card?.objectName === 'indulgence' ? (req.candidates[0] ?? null) : null) }).agent;
    stack(b.room, [['slash', Suit.Spade, 8]]);
    await playPhases(b.room, t2, [Phase.Judge]);
    expect(notesOf(b.notes, Notify.Nullified)).toHaveLength(1);
    expect(notesOf(b.notes, Notify.JudgeFinished).filter((p) => p.reason === 'indulgence')).toHaveLength(0);
    expect(t2.judgeZone).toHaveLength(0);
    expect(b.room.getCardPlace(virt2.id)).toBe(Place.DiscardPile);
    expect(t2.skippedPhases.has(Phase.Play)).toBe(false);
    expect(b.room.discardPile.filter((c) => c.id === dia2.id)).toHaveLength(1);
    expect(b.room.discardPile.map((c) => c.id)).toContain(nullCard.id);
    expect(b.room.getCardOwner(dia2.id)).toBeUndefined();
    expect(diamond.id).toBeGreaterThan(0); expect(virt.id).toBeLessThan(0);
  });

  it('行殇：目标带虚拟乐阵亡，曹丕获得实体子牌与遗产、死者判定区清空', async () => {
    const a = table(3, 407);
    const dq = at(a.players, 0); const t = at(a.players, 1); const caopi = at(a.players, 2);
    landGeneral(dq, 'daqiao'); landGeneral(caopi, 'caopi');
    dq.phase = Phase.Play; dq.agent = silent; t.agent = silent;
    caopi.agent = scripted({ invoke: (skill) => skill === 'xingshang' }).agent;
    const diamond = give(a.room, dq, 'jink', Suit.Diamond, 5);
    const real = give(a.room, t, 'peach', Suit.Heart, 6);
    const cand = a.room.usableCardsOf(dq).find((c) => c.card.viewAsSkill === 'guose')!;
    await a.room.useCard({ from: dq, card: cand.card, to: [t], reason: CardUseReason.Play });
    const virt = t.judgeZone[0]!;
    await a.room.killPlayer(t);
    expect(t.judgeZone).toHaveLength(0);
    expect(t.room.getCardPlace(virt.id)).toBe(Place.DiscardPile);
    expect(caopi.hand.map((c) => c.id)).toEqual(expect.arrayContaining([diamond.id, real.id]));
    expect(a.room.getCardOwner(diamond.id)).toBe(caopi);
    expect(a.room.getCardPlace(diamond.id)).toBe(Place.Hand);
    expect(a.room.getCardPlace(real.id)).toBe(Place.Hand);
    expect(used(a.notes, 'xingshang')).toHaveLength(1);
    expect(a.room.discardPile.filter((c) => c.id === diamond.id)).toHaveLength(0);
  });

  it('反顺手：敌方顺走实体子牌后，原大乔方再顺手牵羊取回的是同一张实体牌，双方无幽灵', async () => {
    const t = await setupGuose(409);
    const sn = give(t.room, t.enemy, 'snatch', Suit.Spade, 3, CardType.Trick);
    t.enemy.phase = Phase.Play; t.room.currentPlayer = t.enemy;
    t.enemy.agent = { ...silent, askForCardChosen: async (_p, req) => req.visible.find((c) => c.id === t.virt.id) ?? null };
    await t.room.useCard({ from: t.enemy, card: sn, to: [t.t], reason: CardUseReason.Play });
    expect(t.enemy.hand.map((c) => c.id)).toEqual([t.diamond.id]);
    expect(t.t.judgeZone).toHaveLength(0);
    // 大乔对敌方用真顺手（手牌暗牌，只能选「一张手牌」→ 引擎随机；敌方手里仅此一张）
    const sn2 = give(t.room, t.dq, 'snatch', Suit.Spade, 4, CardType.Trick);
    t.dq.phase = Phase.Play; t.room.currentPlayer = t.dq;
    t.dq.agent = { ...silent, askForCardChosen: async (_p, req) => { expect(req.visible).toEqual([]); expect(req.handCount).toBe(1); return null; } };
    await t.room.useCard({ from: t.dq, card: sn2, to: [t.enemy], reason: CardUseReason.Play });
    expect(t.enemy.hand).toHaveLength(0);
    expect(t.dq.hand.map((c) => c.id)).toEqual([t.diamond.id]);
    expect(t.t.judgeZone).toHaveLength(0);
    expect(t.room.getCardOwner(t.diamond.id)).toBe(t.dq);
    expect(t.room.discardPile.filter((c) => c.id === t.diamond.id)).toHaveLength(0);
    expect(t.room.getCardPlace(t.virt.id)).toBe(Place.DiscardPile);
  });

  it('AI 自然不幽灵：真实 AI 用真实顺手牵羊选中虚拟乐后判定区清空、只拿到那张方块实体牌', async () => {
    const t = await setupGuose(411);
    t.enemy.role = Role.Rebel; t.t.role = Role.Lord;
    const sn = give(t.room, t.enemy, 'snatch', Suit.Spade, 3, CardType.Trick);
    t.enemy.phase = Phase.Play; t.room.currentPlayer = t.enemy;
    t.enemy.agent = new AiAgent();
    await t.room.useCard({ from: t.enemy, card: sn, to: [t.t], reason: CardUseReason.Play });
    expect(t.t.judgeZone).toHaveLength(0);
    expect(t.room.getCardPlace(t.virt.id)).toBe(Place.DiscardPile);
    expect(t.enemy.hand.map((c) => c.id)).toEqual([t.diamond.id]);
    expect(t.room.getCardPlace(t.diamond.id)).toBe(Place.Hand);
    stack(t.room, [['slash', Suit.Spade, 8]]);
    await playPhases(t.room, t.t, [Phase.Judge]);
    expect(notesOf(t.notes, Notify.JudgeFinished).filter((p) => p.reason === 'indulgence')).toHaveLength(0);
    expect(t.t.skippedPhases.has(Phase.Play)).toBe(false);
  });
});

// ── C. 武圣不能把装备区红诸葛连弩本身当第二张（或后续）杀 ─────────────────────────

describe('C 武圣 × 装备区红诸葛连弩自身', () => {
  it('已出 0 张杀：红连弩自身可当杀；已出 1 张：连弩自身不可、其他红牌仍可借连弩继续转化', async () => {
    const a = table(2, 501);
    const gy = at(a.players, 0); const t = at(a.players, 1);
    landGeneral(gy, 'guanyu'); gy.agent = silent; t.agent = silent;
    const xbow = wear(a.room, gy, 'Crossbow', EquipSlot.Weapon, Suit.Diamond, 1);
    const redJ = give(a.room, gy, 'jink', Suit.Heart, 6);
    const real = give(a.room, gy, 'slash', Suit.Spade, 8);
    gy.phase = Phase.Play; a.room.currentPlayer = gy;
    expect(gy.slashCount()).toBe(0);
    const cands0 = a.room.usableCardsOf(gy).filter((c) => c.card.viewAsSkill === 'wusheng');
    expect(cands0.map((c) => c.card.subcards?.[0]).sort()).toEqual([xbow.id, redJ.id].sort());
    // 出真杀（计入历史 → slashCount=1）
    await a.room.useCard({ from: gy, card: real, to: [t], reason: CardUseReason.Play });
    expect(gy.slashCount()).toBe(1);
    expect(t.hp).toBe(3);
    const cands1 = a.room.usableCardsOf(gy).filter((c) => c.card.viewAsSkill === 'wusheng');
    expect(cands1.map((c) => c.card.subcards?.[0])).toEqual([redJ.id]); // 连弩自身不再可选
    expect(cands1.some((c) => c.card.subcards?.[0] === xbow.id)).toBe(false);
    // 其他红牌借连弩继续转化：合法
    const pick = cands1[0]!;
    await a.room.useCard({ from: gy, card: pick.card, to: [t], reason: CardUseReason.Play });
    expect(t.hp).toBe(2);
    expect(gy.equips.get(EquipSlot.Weapon)?.id).toBe(xbow.id); // 连弩仍在装备区
    expect(gy.hand.some((c) => c.id === redJ.id)).toBe(false);
    expect(a.room.discardPile.map((c) => c.id)).toContain(redJ.id);
  });

  it('已出 0 张杀时把红连弩自身当杀是合法的：离区进弃牌、命中；之后无其他杀可用', async () => {
    const a = table(2, 503);
    const gy = at(a.players, 0); const t = at(a.players, 1);
    landGeneral(gy, 'guanyu'); gy.agent = silent; t.agent = silent;
    const xbow = wear(a.room, gy, 'Crossbow', EquipSlot.Weapon, Suit.Diamond, 1);
    gy.phase = Phase.Play; a.room.currentPlayer = gy;
    const cand = a.room.usableCardsOf(gy).find((c) => c.card.viewAsSkill === 'wusheng' && c.card.subcards?.[0] === xbow.id);
    expect(cand).toBeDefined();
    await a.room.useCard({ from: gy, card: cand!.card, to: [t], reason: CardUseReason.Play });
    expect(t.hp).toBe(3);
    expect(gy.equips.get(EquipSlot.Weapon)).toBeUndefined();
    expect(a.room.discardPile.map((c) => c.id)).toContain(xbow.id);
    expect(a.room.usableCardsOf(gy).some((c) => c.card.viewAsSkill === 'wusheng')).toBe(false);
  });

  it('咆哮等次数加成仍计入「不含连弩」的额度：张飞+武圣出 1 杀后仍可把连弩自身当杀', async () => {
    const a = table(2, 505);
    const p = at(a.players, 0); const t = at(a.players, 1);
    landGeneral(p, 'guanyu');
    p.addSkill(createGeneralSkill('paoxiao', p));
    p.agent = silent; t.agent = silent;
    const xbow = wear(a.room, p, 'Crossbow', EquipSlot.Weapon, Suit.Diamond, 1);
    const real1 = give(a.room, p, 'slash', Suit.Spade, 8);
    const real2 = give(a.room, p, 'slash', Suit.Club, 9);
    p.phase = Phase.Play; a.room.currentPlayer = p;
    await a.room.useCard({ from: p, card: real1, to: [t], reason: CardUseReason.Play });
    expect(p.slashCount()).toBe(1);
    // 咆哮额度仍在：连弩自身可以当杀（模拟无限出杀）
    const cands = a.room.usableCardsOf(p).filter((c) => c.card.viewAsSkill === 'wusheng');
    expect(cands.some((c) => c.card.subcards?.[0] === xbow.id)).toBe(true);
    expect(real2.id).toBeGreaterThan(0);
  });

  it('没有咆哮/连弩之外加成时，已出 1 杀后红连弩自身在借刀/青龙之外也不进入候选', async () => {
    const a = table(2, 507);
    const gy = at(a.players, 0); const t = at(a.players, 1);
    landGeneral(gy, 'guanyu'); gy.agent = silent; t.agent = silent;
    wear(a.room, gy, 'Crossbow', EquipSlot.Weapon, Suit.Diamond, 1);
    gy.phase = Phase.Play; a.room.currentPlayer = gy;
    gy.addHistory('slash'); // 本回合已出 1 张杀
    expect(gy.slashCount()).toBe(1);
    const cands = a.room.usableCardsOf(gy).filter((c) => c.card.viewAsSkill === 'wusheng');
    expect(cands).toHaveLength(0);
  });
});

// ── D. 青釭剑只忽略【杀】的防具，不影响万箭齐发下的八阵/真实八卦阵 ─────────────────

describe('D 青釭剑 × 万箭齐发 vs 八阵/真实八卦阵', () => {
  it('青釭+万箭：卧龙八阵照常询问并判定，红判成功免伤', async () => {
    const a = table(2, 511);
    const atk = at(a.players, 0); const wl = at(a.players, 1);
    landGeneral(atk, 'lvbu'); landGeneral(wl, 'wolong');
    wear(a.room, atk, 'QinggangSword', EquipSlot.Weapon, Suit.Spade, 6);
    atk.agent = silent; atk.phase = Phase.Play; a.room.currentPlayer = atk;
    const s = scripted({ invoke: (skill) => skill === 'bazhen' }); wl.agent = s.agent;
    stack(a.room, [['peach', Suit.Heart, 3]]);
    const archery = give(a.room, atk, 'archery_attack', Suit.Heart, 1, CardType.Trick);
    await a.room.useCard({ from: atk, card: archery, to: [], reason: CardUseReason.Play });
    expect(s.invoked).toContain('bazhen');
    expect(notesOf(a.notes, Notify.JudgeFinished).filter((p) => p.reason === 'EightDiagram')).toHaveLength(1);
    const resp = notesOf(a.notes, Notify.CardResponded).find((p) => p.player === wl);
    expect(resp?.skill).toBe('bazhen');
    expect(wl.hp).toBe(wl.maxHp);
  });

  it('青釭+万箭：普通武将真实八卦阵照常询问并判定；无青釭对照同样判定', async () => {
    for (const withQinggang of [true, false]) {
      const a = table(2, 513);
      const atk = at(a.players, 0); const t = at(a.players, 1);
      landGeneral(atk, 'lvbu'); landGeneral(t, 'sunquan');
      if (withQinggang) wear(a.room, atk, 'QinggangSword', EquipSlot.Weapon, Suit.Spade, 6);
      wear(a.room, t, 'EightDiagram', EquipSlot.Armor, Suit.Spade, 2);
      atk.agent = silent; atk.phase = Phase.Play; a.room.currentPlayer = atk;
      const s = scripted({ invoke: (skill) => skill === 'EightDiagram' }); t.agent = s.agent;
      stack(a.room, [['peach', Suit.Heart, 3]]);
      const archery = give(a.room, atk, 'archery_attack', Suit.Heart, 1, CardType.Trick);
      await a.room.useCard({ from: atk, card: archery, to: [], reason: CardUseReason.Play });
      expect(s.invoked, `qinggang=${withQinggang}`).toContain('EightDiagram');
      expect(notesOf(a.notes, Notify.JudgeFinished).filter((p) => p.reason === 'EightDiagram')).toHaveLength(1);
      expect(notesOf(a.notes, Notify.CardResponded).find((p) => p.player === t)?.skill).toBe('EightDiagram');
      expect(t.hp).toBe(t.maxHp);
    }
  });

  it('青釭+杀仍无视八阵与真实八卦阵（不询问、不判定、掉血）；无青釭杀则正常判定', async () => {
    const cases: Array<[string, boolean, boolean]> = [['wolong', true, false], ['sunquan', true, false], ['sunquan', false, true]];
    for (const [general, withQinggang, expectAsked] of cases) {
      const a = table(2, 515);
      const atk = at(a.players, 0); const t = at(a.players, 1);
      landGeneral(atk, 'zhanghe'); landGeneral(t, general); // 白板将（吕布已实装无双）
      if (withQinggang) wear(a.room, atk, 'QinggangSword', EquipSlot.Weapon, Suit.Spade, 6);
      if (general !== 'wolong') wear(a.room, t, 'EightDiagram', EquipSlot.Armor, Suit.Spade, 2);
      atk.agent = silent; atk.phase = Phase.Play; a.room.currentPlayer = atk;
      const s = scripted({ invoke: (skill) => skill === 'bazhen' || skill === 'EightDiagram' }); t.agent = s.agent;
      stack(a.room, [['peach', Suit.Heart, 3]]);
      const sl = give(a.room, atk, 'slash', Suit.Spade, 8);
      await a.room.useCard({ from: atk, card: sl, to: [t], reason: CardUseReason.Play });
      if (expectAsked) {
        expect(s.invoked).toEqual([general === 'wolong' ? 'bazhen' : 'EightDiagram']);
        expect(t.hp).toBe(t.maxHp);
      } else {
        expect(s.invoked).toEqual([]);
        expect(notesOf(a.notes, Notify.JudgeFinished).filter((p) => p.reason === 'EightDiagram')).toHaveLength(0);
        expect(t.hp).toBe(t.maxHp - 1);
      }
    }
  });
});

// ── E. AI 看破：与真无懈共用方向判定（敌/友/未知） ──────────────────────────────

describe('E AI 看破无懈方向（viewAs context 摘要与真无懈共用）', () => {
  const kanpoSetup = (withRealNull: boolean, seed: number) => {
    const a = table(3, seed);
    const wl = at(a.players, 0); const enemy = at(a.players, 1);
    landGeneral(wl, 'wolong'); landGeneral(enemy, 'lvbu');
    wl.role = Role.Renegade; enemy.role = Role.Lord; // 主公是公开敌人；wl 为内奸 → 看 enemy 为 enemy
    wl.agent = new AiAgent(); enemy.agent = silent;
    const black = give(a.room, wl, 'slash', Suit.Spade, 8);
    const realNull = withRealNull ? give(a.room, wl, 'nullification', Suit.Diamond, 12, CardType.Trick) : undefined;
    return { ...a, wl, enemy, black, realNull };
  };

  it('敌方增益牌（无中）：无真无懈→看破抵消；有真无懈→用真无懈（同一方向判定）', async () => {
    for (const withReal of [false, true]) {
      const t = kanpoSetup(withReal, 601);
      const ex = give(t.room, t.enemy, 'ex_nihilo', Suit.Heart, 7, CardType.Trick);
      t.enemy.phase = Phase.Play; t.room.currentPlayer = t.enemy;
      await t.room.useCard({ from: t.enemy, card: ex, to: [t.enemy], reason: CardUseReason.Play });
      const nullified = notesOf(t.notes, Notify.Nullified);
      expect(nullified, `real=${withReal}`).toHaveLength(1);
      expect(nullified[0]!.by).toBe(t.wl);
      expect(nullified[0]!.against.card).toBe(ex);
      if (withReal) {
        expect(nullified[0]!.card.id).toBe(t.realNull!.id);
        expect(nullified[0]!.card.viewAsSkill).toBeUndefined();
        expect(t.black.id).toBeGreaterThan(0);
        expect(t.wl.hand.some((c) => c.id === t.black.id)).toBe(true);
      } else {
        expect(nullified[0]!.card.viewAsSkill).toBe('kanpo');
        expect((nullified[0]!.subcards as Card[]).map((c) => c.id)).toEqual([t.black.id]);
        expect(t.wl.hand).toHaveLength(0);
      }
      expect(notesOf(t.notes, Notify.CardsDrawn).filter((p) => p.player === t.enemy)).toHaveLength(0);
      // 看破 cost data 透传公开 context 摘要
      const ask = notesOf(t.notes, Notify.SkillInvokeAsked).find((p) => p.skill === 'kanpo')!;
      expect(ask.data.hasReal).toBe(withReal);
      expect(ask.data.context).toMatchObject({
        kind: 'nullify',
        from: t.enemy,
        target: t.enemy,
        cardName: withReal ? ex.objectName : ex.objectName,
      });
    }
  });

  it('友方主公的增益牌（无中）：忠臣卧龙拒绝看破，主公正常摸牌；给真无懈也拒绝', async () => {
    for (const withReal of [false, true]) {
      const a = table(3, 603);
      const lord = at(a.players, 0); const wl = at(a.players, 1); const rebel = at(a.players, 2);
      lord.role = Role.Lord; wl.role = Role.Loyalist; rebel.role = Role.Rebel;
      landGeneral(lord, 'liubei'); landGeneral(wl, 'wolong'); landGeneral(rebel, 'lvbu');
      lord.agent = new AiAgent(); wl.agent = new AiAgent(); rebel.agent = silent;
      const black = give(a.room, wl, 'slash', Suit.Club, 8);
      const realNull = withReal ? give(a.room, wl, 'nullification', Suit.Diamond, 12, CardType.Trick) : undefined;
      const ex = give(a.room, lord, 'ex_nihilo', Suit.Heart, 7, CardType.Trick);
      lord.phase = Phase.Play; a.room.currentPlayer = lord;
      await a.room.useCard({ from: lord, card: ex, to: [lord], reason: CardUseReason.Play });
      expect(notesOf(a.notes, Notify.Nullified), `real=${withReal}`).toHaveLength(0);
      expect(notesOf(a.notes, Notify.CardsDrawn).filter((p) => p.player === lord)).toHaveLength(1);
      expect(lord.hand).toHaveLength(2);
      expect(wl.hand.some((c) => c.id === black.id)).toBe(true);
      if (realNull) expect(wl.hand.some((c) => c.id === realNull.id)).toBe(true);
      // 看破被询问但拒绝
      const ask = notesOf(a.notes, Notify.SkillInvokeAsked).find((p) => p.skill === 'kanpo');
      expect(ask).toBeDefined();
      expect(ask!.data.context).toMatchObject({ kind: 'nullify', from: lord, target: lord, cardName: 'ex_nihilo' });
    }
  });

  it('自己使用的牌：AI 卧龙不用看破抵消自己的无中生有、正常摸 2 张；关系未知的对手照常看破', async () => {
    // 自己：3 人无主公关系（全部无身份）→ 自己永远是 ally 分支
    const a = table(2, 605);
    const wl = at(a.players, 0); const other = at(a.players, 1);
    landGeneral(wl, 'wolong'); landGeneral(other, 'lvbu');
    wl.agent = new AiAgent(); other.agent = silent;
    const ex = give(a.room, wl, 'ex_nihilo', Suit.Heart, 7, CardType.Trick);
    const black = give(a.room, wl, 'slash', Suit.Spade, 8);
    wl.phase = Phase.Play; a.room.currentPlayer = wl;
    await a.room.useCard({ from: wl, card: ex, to: [wl], reason: CardUseReason.Play });
    expect(notesOf(a.notes, Notify.Nullified)).toHaveLength(0);
    expect(notesOf(a.notes, Notify.CardsDrawn).filter((p) => p.player === wl)).toHaveLength(1);
    expect(wl.hand.some((c) => c.id === black.id)).toBe(true);

    // 未知关系（无身份）的对手使用增益牌：照旧可看破（方向判定的中立默认）
    const b = table(2, 607);
    const wl2 = at(b.players, 0); const other2 = at(b.players, 1);
    landGeneral(wl2, 'wolong'); landGeneral(other2, 'lvbu');
    wl2.agent = new AiAgent(); other2.agent = silent;
    const black2 = give(b.room, wl2, 'slash', Suit.Spade, 8);
    const ex2 = give(b.room, other2, 'ex_nihilo', Suit.Heart, 7, CardType.Trick);
    other2.phase = Phase.Play; b.room.currentPlayer = other2;
    await b.room.useCard({ from: other2, card: ex2, to: [other2], reason: CardUseReason.Play });
    expect(notesOf(b.notes, Notify.Nullified)).toHaveLength(1);
    expect(notesOf(b.notes, Notify.Nullified)[0]!.card.viewAsSkill).toBe('kanpo');
    expect(notesOf(b.notes, Notify.CardsDrawn).filter((p) => p.player === other2)).toHaveLength(0);
    expect(wl2.hand.some((c) => c.id === black2.id)).toBe(false);
  });

  it('友方受益的牌被敌方所放（闪电落友方）：AI 允许看破保护友方', async () => {
    const a = table(3, 609);
    const lord = at(a.players, 0); const wl = at(a.players, 1); const enemy = at(a.players, 2);
    lord.role = Role.Lord; wl.role = Role.Loyalist; enemy.role = Role.Rebel;
    landGeneral(lord, 'liubei'); landGeneral(wl, 'wolong'); landGeneral(enemy, 'lvbu');
    lord.agent = silent; wl.agent = new AiAgent(); enemy.agent = silent;
    const black = give(a.room, wl, 'slash', Suit.Club, 9);
    const lightning = give(a.room, lord, 'lightning', Suit.Spade, 1, CardType.Trick);
    lord.phase = Phase.Play; a.room.currentPlayer = lord;
    await a.room.useCard({ from: lord, card: lightning, to: [lord], reason: CardUseReason.Play });
    // 主公自己放的闪电落回自己判定区：判定阶段重放时忠臣看破抵消它（有害于友方）
    stack(a.room, [['slash', Suit.Spade, 8]]);
    await playPhases(a.room, lord, [Phase.Judge]);
    const nullified = notesOf(a.notes, Notify.Nullified);
    expect(nullified).toHaveLength(1);
    expect(nullified[0]!.by).toBe(wl);
    expect(nullified[0]!.card.viewAsSkill).toBe('kanpo');
    expect(lord.judgeZone).toHaveLength(0);
    expect(notesOf(a.notes, Notify.JudgeFinished).filter((p) => p.reason === 'lightning')).toHaveLength(0);
    expect(wl.hand.some((c) => c.id === black.id)).toBe(false);
  });
});

// ── F. AI 护驾/激将/代出：受益者是敌方一律拒绝（不得用转化牌资敌） ──────────────

describe('F AI 护驾/激将不资敌', () => {
  it('护驾×倾国：反贼甄姬不用黑牌当闪资助敌方曹操；有真闪同样拒绝；友方忠臣才提供', async () => {
    for (const [role, withRealJink, expectProtected] of [[Role.Rebel, false, false], [Role.Rebel, true, false], [Role.Loyalist, false, true]] as Array<[Role, boolean, boolean]>) {
      const a = table(3, 611);
      const cc = at(a.players, 0); const zj = at(a.players, 1); const atk = at(a.players, 2);
      cc.role = Role.Lord; zj.role = role; atk.role = role === Role.Loyalist ? Role.Rebel : Role.Loyalist;
      landGeneral(cc, 'caocao'); landGeneral(zj, 'zhenji'); landGeneral(atk, 'zhanghe'); // 白板将（吕布已实装无双）
      cc.agent = new AiAgent(); zj.agent = new AiAgent(); atk.agent = silent;
      const black = withRealJink ? undefined : give(a.room, zj, 'slash', Suit.Club, 9);
      const realJink = withRealJink ? give(a.room, zj, 'jink', Suit.Heart, 2) : undefined;
      const slash = give(a.room, atk, 'slash', Suit.Spade, 8);
      atk.phase = Phase.Play; a.room.currentPlayer = atk;
      await a.room.useCard({ from: atk, card: slash, to: [cc], reason: CardUseReason.Play });
      const resp = notesOf(a.notes, Notify.CardResponded).filter((p) => p.player === cc);
      if (expectProtected) {
        expect(cc.hp).toBe(cc.maxHp);
        expect(resp).toHaveLength(1);
        expect(resp[0]!.providedBy).toBe(zj);
        expect(resp[0]!.providedVia).toBe('qingguo');
        expect(resp[0]!.card.viewAsSkill).toBe('qingguo');
        expect(zj.hand.some((c) => c.id === black!.id)).toBe(false);
      } else {
        expect(cc.hp).toBe(cc.maxHp - 1);
        expect(cc.maxHp).toBe(5); // 曹操主公 +1 体力上限
        expect(resp).toHaveLength(0);
        expect(zj.hand.some((c) => c.id === (withRealJink ? realJink!.id : black!.id))).toBe(true);
      }
    }
  });

  it('激将×武圣/龙胆：反贼关羽/赵云不用红牌当杀资助敌方刘备；真杀也拒绝', async () => {
    for (const [general, withRealSlash] of [['guanyu', false], ['guanyu', true], ['zhaoyun', false], ['zhaoyun', true]] as Array<[string, boolean]>) {
      const a = table(3, 613);
      const lb = at(a.players, 0); const helper = at(a.players, 1); const atk = at(a.players, 2);
      lb.role = Role.Lord; helper.role = Role.Rebel; atk.role = Role.Loyalist;
      landGeneral(lb, 'liubei'); landGeneral(helper, general); landGeneral(atk, 'zhanghe'); // 白板将（吕布已实装无双）
      lb.agent = new AiAgent(); helper.agent = new AiAgent(); atk.agent = silent;
      const key = withRealSlash ? give(a.room, helper, 'slash', Suit.Spade, 8) : give(a.room, helper, 'jink', Suit.Diamond, 6);
      const duel = give(a.room, atk, 'duel', Suit.Spade, 1, CardType.Trick);
      atk.phase = Phase.Play; a.room.currentPlayer = atk;
      await a.room.useCard({ from: atk, card: duel, to: [lb], reason: CardUseReason.Play });
      const resp = notesOf(a.notes, Notify.CardResponded).filter((p) => p.player === lb);
      expect(resp, `${general}:${withRealSlash}`).toHaveLength(0);
      expect(atk.hp).toBe(atk.maxHp);
      expect(helper.hand.some((c) => c.id === key.id)).toBe(true);
      // G3-03：AI 刘备识别提供者（反贼关羽/赵云）为明确敌方、不愿资助 → 连激将都不发动，
      // 因此敌方提供者不再被 asks wusheng/longdan（旧期望是「问了再拒绝」；现为「不问不写失败行」）
      const invokes = notesOf(a.notes, Notify.SkillInvokeAsked).filter((p) => p.player === helper && (p.skill === 'wusheng' || p.skill === 'longdan'));
      expect(invokes).toHaveLength(0);
      // 引擎仍会照规则就「是否发动激将」询问持有者一次（SkillInvokeAsked 是引擎通知），AI 答否；
      // 关键是不再进入 askLiegeProvide 询问敌方队友，也不产生「发动【激将】，但无人提供」失败行
      const jijiangAsked = notesOf(a.notes, Notify.SkillInvokeAsked).filter((p) => p.player === lb && p.skill === 'jijiang');
      expect(jijiangAsked.length).toBeLessThanOrEqual(1);
      expect(notesOf(a.notes, Notify.SkillUsed).filter((p) => p.skill === 'jijiang')).toHaveLength(0); // 无失败行
    }
  });

  it('激将×武圣 友方对照：忠臣关羽红牌当杀为刘备挡决斗（不是一律拒绝）', async () => {
    const a = table(3, 615);
    const lb = at(a.players, 0); const gy = at(a.players, 1); const atk = at(a.players, 2);
    lb.role = Role.Lord; gy.role = Role.Loyalist; atk.role = Role.Rebel;
    landGeneral(lb, 'liubei'); landGeneral(gy, 'guanyu'); landGeneral(atk, 'zhanghe'); // 白板将（吕布已实装无双）
    lb.agent = new AiAgent(); gy.agent = new AiAgent(); atk.agent = silent;
    const red = give(a.room, gy, 'jink', Suit.Diamond, 6);
    const duel = give(a.room, atk, 'duel', Suit.Spade, 1, CardType.Trick);
    atk.phase = Phase.Play; a.room.currentPlayer = atk;
    await a.room.useCard({ from: atk, card: duel, to: [lb], reason: CardUseReason.Play });
    const resp = notesOf(a.notes, Notify.CardResponded).find((p) => p.player === lb)!;
    expect(resp).toBeDefined();
    expect(resp.providedBy).toBe(gy);
    expect(resp.providedVia).toBe('wusheng');
    expect(resp.card.viewAsSkill).toBe('wusheng');
    expect((resp.subcards as Card[]).map((c) => c.id)).toEqual([red.id]);
    // 刘备回了一张杀，决斗转到攻击者：攻击者无杀 → 攻击者掉血
    expect(atk.hp).toBe(atk.maxHp - 1);
    expect(gy.hand).toHaveLength(0);
  });

  it('代出真实八阵：反贼甄姬装备真八卦阵+无黑手牌，也不为敌方曹操护驾而判定', async () => {
    const run = async (role: Role) => {
      const a = table(3, 617);
      const cc = at(a.players, 0); const zj = at(a.players, 1); const atk = at(a.players, 2);
      cc.role = Role.Lord; zj.role = role; atk.role = role === Role.Loyalist ? Role.Rebel : Role.Loyalist;
      landGeneral(cc, 'caocao'); landGeneral(zj, 'zhenji'); landGeneral(atk, 'zhanghe'); // 白板将（吕布已实装无双）
      cc.agent = new AiAgent(); zj.agent = new AiAgent(); atk.agent = silent;
      wear(a.room, zj, 'EightDiagram', EquipSlot.Armor, Suit.Spade, 2);
      stack(a.room, [['peach', Suit.Heart, 3]]);
      const slash = give(a.room, atk, 'slash', Suit.Spade, 8);
      atk.phase = Phase.Play; a.room.currentPlayer = atk;
      await a.room.useCard({ from: atk, card: slash, to: [cc], reason: CardUseReason.Play });
      return { cc, zj, notes: a.notes };
    };
    const enemy = await run(Role.Rebel);
    expect(enemy.cc.hp).toBe(enemy.cc.maxHp - 1);
    expect(notesOf(enemy.notes, Notify.JudgeFinished)).toHaveLength(0);
    expect(notesOf(enemy.notes, Notify.CardResponded).filter((p) => p.player === enemy.cc)).toHaveLength(0);
    const invite = notesOf(enemy.notes, Notify.SkillInvokeAsked).find((p) => p.player === enemy.zj && p.skill === 'EightDiagram')!;
    expect(invite.data.beneficiary).toBe(enemy.cc);
    const ally = await run(Role.Loyalist);
    expect(ally.cc.hp).toBe(ally.cc.maxHp);
    expect(notesOf(ally.notes, Notify.JudgeFinished).filter((p) => p.reason === 'EightDiagram')).toHaveLength(1);
    expect(notesOf(ally.notes, Notify.CardResponded).find((p) => p.player === ally.cc)?.providedBy).toBe(ally.zj);
  });
});

// ── G. AI 主动转化候选：子牌机会成本（保护关键牌、平分取低代价、与手牌顺序无关） ─────

describe('G AI 转化候选成本模型', () => {
  const onlyVirtual = (room: Room, p: Player, skill: string) =>
    room.usableCardsOf(p).filter((c) => c.card.viewAsSkill === skill);
  const askAi = async (p: Player, candidates: ReturnType<typeof onlyVirtual>) =>
    new AiAgent().askForUseCard(p, { candidates });

  it('奇袭：黑无懈/黑闪不烧（宁放弃）；有低代价黑杀时选黑杀；换手牌顺序选择不变', async () => {
    for (const reversed of [false, true]) {
      const a = table(2, 621);
      const gn = at(a.players, 0); const t = at(a.players, 1);
      landGeneral(gn, 'ganning'); landGeneral(t, 'lvbu'); gn.agent = silent; t.agent = silent;
      give(a.room, t, 'slash', Suit.Heart, 2); // 目标有牌才能成为过河拆桥的合法目标
      const cards = [give(a.room, gn, 'nullification', Suit.Spade, 12, CardType.Trick), give(a.room, gn, 'jink', Suit.Club, 6)];
      if (reversed) cards.reverse();
      gn.phase = Phase.Play; a.room.currentPlayer = gn;
      const cands = onlyVirtual(a.room, gn, 'qixi');
      expect(cands.map((c) => c.card.subcards?.[0]).sort()).toEqual(cards.map((c) => c.id).sort());
      const answer = await askAi(gn, cands);
      // nullification → −Infinity；jink → 2−3=−1；均负分 → 不出
      expect(answer, `reversed=${reversed}`).toBeNull();
      expect(gn.hand.map((c) => c.id).sort()).toEqual(cards.map((c) => c.id).sort());
    }
    // 加入一张低代价黑杀（真实杀此时不参与这次比较：只把奇袭候选交给 AI）
    for (const order of [[0, 1, 2], [2, 0, 1], [1, 2, 0]]) {
      const a = table(2, 623);
      const gn = at(a.players, 0); const t = at(a.players, 1);
      landGeneral(gn, 'ganning'); landGeneral(t, 'lvbu'); gn.agent = silent; t.agent = silent;
      give(a.room, t, 'slash', Suit.Heart, 2);
      const pool = [
        give(a.room, gn, 'nullification', Suit.Spade, 12, CardType.Trick),
        give(a.room, gn, 'jink', Suit.Club, 6),
        give(a.room, gn, 'slash', Suit.Spade, 8),
      ];
      // 重排手牌容器（同一批实体牌）
      gn.hand.length = 0;
      for (const idx of order) gn.hand.push(pool[idx]!);
      gn.phase = Phase.Play; a.room.currentPlayer = gn;
      const cands = onlyVirtual(a.room, gn, 'qixi');
      const answer = await askAi(gn, cands);
      expect(answer, `order=${order.join('')}`).not.toBeNull();
      expect(answer!.card.viewAsSkill).toBe('qixi');
      expect(answer!.card.subcards).toEqual([pool[2]!.id]);
    }
  });

  it('国色：不烧方块闪/桃/无懈/正收益锦囊/已装备的方块连弩；有低代价基本牌（方块杀）时才转化，选择与顺序无关', async () => {
    for (const reversed of [false, true]) {
      const a = table(2, 631);
      const dq = at(a.players, 0); const t = at(a.players, 1);
      landGeneral(dq, 'daqiao'); landGeneral(t, 'lvbu'); dq.agent = silent; t.agent = silent;
      const xbow = wear(a.room, dq, 'Crossbow', EquipSlot.Weapon, Suit.Diamond, 1);
      const cards = [
        give(a.room, dq, 'jink', Suit.Diamond, 5),
        give(a.room, dq, 'peach', Suit.Diamond, 3),
        give(a.room, dq, 'nullification', Suit.Diamond, 12, CardType.Trick),
      ];
      if (reversed) cards.reverse();
      dq.phase = Phase.Play; a.room.currentPlayer = dq;
      const cands = onlyVirtual(a.room, dq, 'guose');
      expect(cands.map((c) => c.card.subcards?.[0]).sort()).toEqual([xbow.id, ...cards.map((c) => c.id)].sort());
      const answer = await askAi(dq, cands);
      expect(answer, `reversed=${reversed}`).toBeNull();
      // 全部保留（含装备区连弩）
      expect(dq.equips.get(EquipSlot.Weapon)?.id).toBe(xbow.id);
      expect(dq.hand.map((c) => c.id).sort()).toEqual(cards.map((c) => c.id).sort());
    }
    for (const order of [[0, 1, 2], [2, 0, 1], [1, 2, 0]]) {
      const a = table(2, 633);
      const dq = at(a.players, 0); const t = at(a.players, 1);
      landGeneral(dq, 'daqiao'); landGeneral(t, 'lvbu'); dq.agent = silent; t.agent = silent;
      // P4B-01：♦过河拆桥是正收益锦囊，已列入共享保护名单（Infinity），不再当 1 费子牌烧
      const protectedTrick = await (async () => {
        const p = table(2, 634);
        const pz = at(p.players, 0);
        landGeneral(pz, 'daqiao'); pz.agent = silent; p.players[1]!.agent = silent;
        give(p.room, pz, 'dismantlement', Suit.Diamond, 4, CardType.Trick);
        pz.phase = Phase.Play; p.room.currentPlayer = pz;
        return askAi(pz, onlyVirtual(p.room, pz, 'guose'));
      })();
      expect(protectedTrick).toBeNull();
      const pool = [
        give(a.room, dq, 'jink', Suit.Diamond, 5),
        give(a.room, dq, 'peach', Suit.Diamond, 3),
        give(a.room, dq, 'slash', Suit.Diamond, 4),
      ];
      dq.hand.length = 0;
      for (const idx of order) dq.hand.push(pool[idx]!);
      dq.phase = Phase.Play; a.room.currentPlayer = dq;
      const cands = onlyVirtual(a.room, dq, 'guose');
      const answer = await askAi(dq, cands);
      expect(answer, `order=${order.join('')}`).not.toBeNull();
      expect(answer!.card.viewAsSkill).toBe('guose');
      expect(answer!.card.subcards).toEqual([pool[2]!.id]);
    }
  });

  it('乱击：两张红桃桃不烧；同花色低代价牌对可选，且不随手牌顺序改变', async () => {
    // 只有两张红桃桃：唯一候选（两桃）被禁烧 → 放弃
    const a = table(2, 641);
    const ys = at(a.players, 0); const t = at(a.players, 1);
    landGeneral(ys, 'yuanshao'); landGeneral(t, 'lvbu'); ys.agent = silent; t.agent = silent;
    const p1 = give(a.room, ys, 'peach', Suit.Heart, 3); const p2 = give(a.room, ys, 'peach', Suit.Heart, 4);
    ys.phase = Phase.Play; a.room.currentPlayer = ys;
    const only = onlyVirtual(a.room, ys, 'luanji');
    expect(only).toHaveLength(1);
    const ansOnly = await askAi(ys, only);
    expect(ansOnly).toBeNull();
    expect(ys.hand.map((c) => c.id).sort()).toEqual([p1.id, p2.id].sort());

    // 两张红桃杀 + 两张红桃桃：只选两张杀的配对，不烧桃；任意手牌顺序结果相同
    for (const order of [[0, 1, 2, 3], [3, 2, 1, 0], [2, 0, 3, 1]]) {
      const b = table(2, 643);
      const y2 = at(b.players, 0); const t2 = at(b.players, 1);
      landGeneral(y2, 'yuanshao'); landGeneral(t2, 'lvbu'); y2.agent = silent; t2.agent = silent;
      const pool = [
        give(b.room, y2, 'slash', Suit.Heart, 10),
        give(b.room, y2, 'slash', Suit.Heart, 11),
        give(b.room, y2, 'peach', Suit.Heart, 3),
        give(b.room, y2, 'peach', Suit.Heart, 4),
      ];
      y2.hand.length = 0;
      for (const idx of order) y2.hand.push(pool[idx]!);
      y2.phase = Phase.Play; b.room.currentPlayer = y2;
      const cands = onlyVirtual(b.room, y2, 'luanji');
      expect(cands).toHaveLength(6);
      const ans = await askAi(y2, cands);
      expect(ans, `order=${order.join('')}`).not.toBeNull();
      expect(ans!.card.viewAsSkill).toBe('luanji');
      expect([...(ans!.card.subcards ?? [])].sort()).toEqual([pool[0]!.id, pool[1]!.id].sort());
    }
  });

  it('双雄：黑判后红手牌只有桃/闪 → 不用决斗（不烧桃不因顺序烧闪）；红杀+桃+闪时恒选红杀，顺序无关', async () => {
    // 只需要判定色标记：直接走真实摸牌阶段
    const setupActive = async (seed: number, handOrder: number[]) => {
      const a = table(2, seed);
      const yw = at(a.players, 0); const t = at(a.players, 1);
      landGeneral(yw, 'yanliangwenchou'); landGeneral(t, 'lvbu');
      t.agent = silent; yw.agent = scripted({ invoke: (skill) => skill === 'shuangxiong' }).agent;
      stack(a.room, [['slash', Suit.Spade, 8]]); // 黑判 → 红手牌可当决斗
      const pool = [
        give(a.room, yw, 'peach', Suit.Heart, 3),
        give(a.room, yw, 'jink', Suit.Diamond, 4),
        give(a.room, yw, 'slash', Suit.Diamond, 10),
      ];
      yw.hand.length = 0;
      for (const idx of handOrder) yw.hand.push(pool[idx]!);
      await playPhases(a.room, yw, [Phase.Draw]);
      yw.phase = Phase.Play; a.room.currentPlayer = yw;
      yw.agent = silent;
      const cands = onlyVirtual(a.room, yw, 'shuangxiong');
      return { ...a, yw, pool, cands };
    };
    for (const order of [[0, 1, 2], [2, 1, 0], [1, 0, 2]]) {
      const t = await setupActive(651, order);
      const ans = await askAi(t.yw, t.cands);
      expect(ans, `order=${order.join('')}`).not.toBeNull();
      expect(ans!.card.viewAsSkill).toBe('shuangxiong');
      expect(ans!.card.subcards).toEqual([t.pool[2]!.id]); // 红杀（成本 1）：桃/无懈类禁烧、闪成本 3 为负
    }
    // 只有桃 + 闪：两者都被保护 → 放弃，保留全部手牌
    for (const order of [[0, 1], [1, 0]]) {
      const a = table(2, 653);
      const yw = at(a.players, 0); const t = at(a.players, 1);
      landGeneral(yw, 'yanliangwenchou'); landGeneral(t, 'lvbu');
      t.agent = silent; yw.agent = scripted({ invoke: (skill) => skill === 'shuangxiong' }).agent;
      const [judgeCard] = stack(a.room, [['slash', Suit.Spade, 8]]);
      const pool = [give(a.room, yw, 'peach', Suit.Heart, 3), give(a.room, yw, 'jink', Suit.Diamond, 4)];
      yw.hand.length = 0;
      for (const idx of order) yw.hand.push(pool[idx]!);
      await playPhases(a.room, yw, [Phase.Draw]);
      yw.phase = Phase.Play; a.room.currentPlayer = yw; yw.agent = silent;
      const cands = onlyVirtual(a.room, yw, 'shuangxiong');
      expect(cands.map((c) => c.card.subcards?.[0]).sort()).toEqual(pool.map((c) => c.id).sort());
      const ans = await askAi(yw, cands);
      expect(ans, `order=${order.join('')}`).toBeNull();
      // 判定牌（黑杀）已归双雄，与两张红牌同在；没有烧掉任何牌
      expect(yw.hand.map((c) => c.id).sort()).toEqual([judgeCard!.id, ...pool.map((c) => c.id)].sort());
    }
  });

  it('武圣主动：不烧红桃（桃/无中/桃园）；红闪当杀的净分仍为正（保留旧有闪换攻取舍，不随顺序漂移）', async () => {
    const a = table(2, 661);
    const gy = at(a.players, 0); const t = at(a.players, 1);
    gy.role = Role.Rebel; t.role = Role.Lord;
    landGeneral(gy, 'guanyu'); landGeneral(t, 'lvbu'); gy.agent = silent; t.agent = silent;
    give(a.room, gy, 'peach', Suit.Heart, 3);
    give(a.room, gy, 'ex_nihilo', Suit.Heart, 7, CardType.Trick);
    give(a.room, gy, 'god_salvation', Suit.Heart, 1, CardType.Trick);
    const jink = give(a.room, gy, 'jink', Suit.Diamond, 6);
    gy.phase = Phase.Play; a.room.currentPlayer = gy;
    const cands = onlyVirtual(a.room, gy, 'wusheng');
    expect(cands).toHaveLength(4);
    const ans = await askAi(gy, cands);
    expect(ans).not.toBeNull();
    expect(ans!.card.viewAsSkill).toBe('wusheng');
    expect(ans!.card.subcards).toEqual([jink.id]);
    // 只有桃/无中/桃园：全部禁烧 → 放弃
    const b = table(2, 663);
    const g2 = at(b.players, 0); const t2 = at(b.players, 1);
    g2.role = Role.Rebel; t2.role = Role.Lord;
    landGeneral(g2, 'guanyu'); landGeneral(t2, 'lvbu'); g2.agent = silent; t2.agent = silent;
    give(b.room, g2, 'peach', Suit.Heart, 3);
    give(b.room, g2, 'ex_nihilo', Suit.Heart, 7, CardType.Trick);
    give(b.room, g2, 'god_salvation', Suit.Heart, 1, CardType.Trick);
    g2.phase = Phase.Play; b.room.currentPlayer = g2;
    expect(await askAi(g2, onlyVirtual(b.room, g2, 'wusheng'))).toBeNull();
  });
});
