import { describe, expect, it } from 'vitest';
import {
  CardType, CardUseReason, EquipSlot, Notify, Phase, Place, Player, Room, Suit, buildStandardDeck, landGeneral,
} from '../src/engine';
import type { Agent, Card, ChoiceRequest, DiscardRequest, Presenter } from '../src/engine';
import { formatLog, logEntries } from '../src/shared/log';

/** 狂骨正式回归（从 tmp/review-phase30/x2/probe-kuanggu-deep 提炼）：击杀回复、上限、距离、死来源、寒冰剑防止。 */
interface Note { readonly type: Notify; readonly payload: unknown }
const silent: Agent = {
  askForCard: async () => null, askForUseCard: async () => null, askForChoice: async (_p, r: ChoiceRequest) => r.choices[0] ?? '',
  askForPlayerChosen: async () => null, askForSkillInvoke: async () => false,
  askForDiscard: async (_p, r: DiscardRequest) => r.candidates.slice(0, r.count),
  askForCardChosen: async () => null,
};
function table(count: number, seed: number) {
  const notes: Note[] = [];
  const presenter: Presenter = { onNotify: (type, payload) => void notes.push({ type, payload }) };
  const room = new Room({ seed, presenter, turnLimit: 1600 });
  const players: Player[] = [];
  for (let s = 0; s < count; s += 1) players.push(room.addPlayer(new Player(s, s, s === 0 ? 'P0' : `P${s}`, 4, { ...silent })));
  room.setDrawPile(buildStandardDeck(room, 108));
  return { room, players, notes };
}
const at = (ps: readonly Player[], i: number): Player => { const p = ps[i]; if (!p) throw new Error('no player'); return p; };
const deal = (room: Room, p: Player, name: string, suit: Suit, n: number, type: CardType = CardType.Basic): Card => {
  const c = room.createCard(name, suit, n, type); p.addCard(c, Place.Hand); room.setCardMapping(c.id, p, Place.Hand); return c;
};
const wear = (room: Room, p: Player, name: string, slot: EquipSlot, suit: Suit, n: number): Card => {
  const c = room.createCard(name, suit, n, CardType.Equip); p.equip(c, slot); room.setCardMapping(c.id, p, Place.Equip); return c;
};
interface NotePayload {
  player: Player;
  skill: string;
  detail: { target?: Player; amount?: number; recovered?: number; hpBefore?: number; hpAfter?: number; damage?: number };
  source: string;
  amount: number;
  hpBefore: number;
  hpAfter: number;
}
const notesOf = (notes: readonly Note[], type: Notify): NotePayload[] => notes.filter((n) => n.type === type).map((n) => n.payload as NotePayload);
const kuangguUses = (notes: readonly Note[]) => notesOf(notes, Notify.SkillUsed).filter((p) => p.skill === 'kuanggu');
const hpRec = (notes: readonly Note[]) => notesOf(notes, Notify.HpRecovered).filter((p) => p.source === 'kuanggu');

function setup(seed: number, count = 2) {
  const t = table(count, seed);
  const wei = at(t.players, 0); const victim = at(t.players, 1);
  landGeneral(wei, 'weiyan'); landGeneral(victim, 'guanyu');
  return { ...t, wei, victim };
}

describe('狂骨回归（正式）', () => {
  it('1 点击杀：目标阵亡后来源侧仍回复 1 点，只回复一次；锁定技不询问；日志准确', async () => {
    const { room, notes, wei, victim } = setup(801);
    wei.setHp(2); victim.setHp(1);
    await room.damage({ from: wei, to: victim, damage: 1, nature: 'normal', chain: false });
    expect(victim.alive).toBe(false); expect(victim.hp).toBe(0);
    expect(wei.alive).toBe(true); expect(wei.hp).toBe(3);
    expect(kuangguUses(notes)).toHaveLength(1);
    expect(kuangguUses(notes)[0]!.detail).toMatchObject({ amount: 1, recovered: 1, hpBefore: 2, hpAfter: 3, damage: 1 });
    expect(kuangguUses(notes)[0]!.detail.target).toBe(victim);
    expect(hpRec(notes)).toHaveLength(1);
    expect(hpRec(notes)[0]).toMatchObject({ player: wei, amount: 1, hpBefore: 2, hpAfter: 3, source: 'kuanggu' });
    expect(notesOf(notes, Notify.SkillInvokeAsked).filter((p) => p.skill === 'kuanggu')).toEqual([]);
    const text = formatLog(notes.flatMap((n) => logEntries(n.type, n.payload, { human: wei })));
    expect(text).toContain('P0 的【狂骨】生效：对 P1 造成伤害后回复 1 点体力（体力 2 → 3）');
    expect(text).not.toMatch(/undefined|NaN/);
  });

  it('2 点击杀按点数回复；受上限钳制；满血击杀仍触发一次但实回 0 且无 HpRecovered', async () => {
    // 1→3 回 2
    {
      const { room, notes, wei, victim } = setup(803);
      wei.setHp(1); victim.setHp(1);
      await room.damage({ from: wei, to: victim, damage: 2, nature: 'normal', chain: false });
      expect(victim.alive).toBe(false); expect(victim.hp).toBe(-1);
      expect(wei.hp).toBe(3);
      expect(kuangguUses(notes)).toHaveLength(1);
      expect(kuangguUses(notes)[0]!.detail).toMatchObject({ amount: 2, recovered: 2, hpBefore: 1, hpAfter: 3, damage: 2 });
      expect(hpRec(notes).map((p) => p.amount)).toEqual([2]);
    }
    // 3/4 缺 1，2 点伤害只回 1 到 4
    {
      const { room, notes, wei, victim } = setup(805);
      wei.setHp(3); victim.setHp(1);
      await room.damage({ from: wei, to: victim, damage: 2, nature: 'normal', chain: false });
      expect(victim.alive).toBe(false);
      expect(wei.hp).toBe(4);
      expect(kuangguUses(notes)).toHaveLength(1);
      expect(kuangguUses(notes)[0]!.detail).toMatchObject({ amount: 1, recovered: 1, hpBefore: 3, hpAfter: 4, damage: 2 });
      expect(hpRec(notes).map((p) => p.amount)).toEqual([1]);
    }
    // 满血击杀
    {
      const { room, notes, wei, victim } = setup(807);
      wei.setHp(4); victim.setHp(1);
      await room.damage({ from: wei, to: victim, damage: 2, nature: 'normal', chain: false });
      expect(victim.alive).toBe(false);
      expect(wei.hp).toBe(4);
      expect(kuangguUses(notes)).toHaveLength(1);
      expect(kuangguUses(notes)[0]!.detail).toMatchObject({ amount: 0, recovered: 0, hpBefore: 4, hpAfter: 4, damage: 2 });
      expect(hpRec(notes)).toEqual([]);
    }
  });

  it('距离判定按 DamageDone 时目标存活的距离：距离 2 非致死/致死都不回；进攻马使距离 1 可回；目标防御马使距离 3 不回', async () => {
    const far = (seed: number) => {
      const t = setup(seed, 4);
      const wei = at(t.players, 0); const victim = at(t.players, 2);
      expect(wei.distanceTo(victim)).toBe(2);
      return { ...t, wei, victim };
    };
    // 非致死远离
    {
      const x = far(811);
      x.wei.setHp(1); x.victim.maxHp = 10; x.victim.setHp(10);
      await x.room.damage({ from: x.wei, to: x.victim, damage: 1, nature: 'normal', chain: false });
      expect(x.victim.hp).toBe(9); expect(x.wei.hp).toBe(1);
      expect(kuangguUses(x.notes)).toEqual([]);
    }
    // 远离致死：死后 distanceTo(dead) 变 0 但不得据此回复
    {
      const x = far(813);
      x.wei.setHp(2); x.victim.setHp(1);
      await x.room.damage({ from: x.wei, to: x.victim, damage: 1, nature: 'normal', chain: false });
      expect(x.victim.alive).toBe(false);
      expect(x.wei.hp).toBe(2);
      expect(kuangguUses(x.notes)).toEqual([]);
      expect(x.wei.distanceTo(x.victim)).toBe(0); // 死后距离变 0 的陷阱仍在，但不影响已判定的不回
    }
    // 魏延装进攻马赤兔：距离 2→1，致死击杀回复
    {
      const x = far(815);
      wear(x.room, x.wei, 'ChiTu', EquipSlot.OffensiveHorse, Suit.Heart, 5);
      x.wei.setHp(2); x.victim.setHp(1);
      expect(x.wei.distanceTo(x.victim)).toBe(1);
      await x.room.damage({ from: x.wei, to: x.victim, damage: 1, nature: 'normal', chain: false });
      expect(x.victim.alive).toBe(false);
      expect(x.wei.hp).toBe(3);
      expect(kuangguUses(x.notes)).toHaveLength(1);
      expect(kuangguUses(x.notes)[0]!.detail).toMatchObject({ recovered: 1 });
    }
    // 目标装防御马绝影：距离 2→3，致死不回
    {
      const x = far(817);
      wear(x.room, x.victim, 'JueYing', EquipSlot.DefensiveHorse, Suit.Club, 5);
      x.wei.setHp(2); x.victim.setHp(1);
      expect(x.wei.distanceTo(x.victim)).toBe(3);
      await x.room.damage({ from: x.wei, to: x.victim, damage: 1, nature: 'normal', chain: false });
      expect(x.victim.alive).toBe(false);
      expect(x.wei.hp).toBe(2);
      expect(kuangguUses(x.notes)).toEqual([]);
    }
  });

  it('来源已阵亡则不回复：死者仍能造成伤害，但狂骨不再生效', async () => {
    const { room, notes, wei, victim } = setup(821);
    wei.setHp(2);
    await room.killPlayer(wei);
    await room.damage({ from: wei, to: victim, damage: 1, nature: 'normal', chain: false });
    expect(wei.alive).toBe(false);
    expect(victim.hp).toBe(3);
    expect(kuangguUses(notes)).toEqual([]);
    expect(hpRec(notes)).toEqual([]);
  });

  it('寒冰剑防止伤害：不触发狂骨（无技能行、无 HpRecovered、来源未失血也未回复）', async () => {
    const { room, notes, wei, victim } = setup(823);
    wei.setHp(2); victim.setHp(3); victim.maxHp = 4;
    wear(room, wei, 'IceSword', EquipSlot.Weapon, Suit.Spade, 2);
    deal(room, victim, 'slash', Suit.Club, 4); deal(room, victim, 'jink', Suit.Heart, 5);
    const slash = deal(room, wei, 'slash', Suit.Spade, 8);
    wei.phase = Phase.Play; room.currentPlayer = wei;
    const asked: string[] = [];
    wei.agent = {
      ...silent,
      askForSkillInvoke: async (_p, skill) => { asked.push(skill); return skill === 'IceSword'; },
    };
    victim.agent = { ...silent };
    await room.useCard({ from: wei, card: slash, to: [victim], reason: CardUseReason.Play });
    expect(asked).toEqual(['IceSword']);
    expect(notesOf(notes, Notify.SkillUsed).filter((p) => p.skill === 'IceSword')).toHaveLength(1);
    expect(kuangguUses(notes)).toEqual([]);
    expect(hpRec(notes)).toEqual([]);
    expect(wei.hp).toBe(2);
    expect(victim.hp).toBe(3);
    expect(victim.hand).toEqual([]);
  });
});
