import { describe, expect, it } from 'vitest';
import { AiAgent } from '../src/ai/ai-agent';
import {
  CardType,
  DamageNature,
  Event,
  Frequency,
  Notify,
  Phase,
  Place,
  Role,
  Suit,
  canSelectTarget,
  landGeneral,
  playPhases,
} from '../src/engine';
import type { Card, CardCandidate, DamageStruct, Player, Room, TriggerSkill } from '../src/engine';
import { at, give, ofType, scripted, silent, stack, table, used, wear } from './m2-batch6-helpers';

const quiet = (players: readonly Player[]): void => {
  for (const p of players) p.agent = silent();
};

// ── 庞统 · 连环（横置/重置、重铸、属性伤害传导） ─────────────────────────────

function lianhuanTable(count = 4, seed = 860) {
  const t = table(count, seed);
  quiet(t.players);
  const pt = at(t.players, 0);
  landGeneral(pt, 'pangtong');
  pt.phase = Phase.Play;
  return { ...t, pt };
}

const lianhuanCandidates = (room: Room, player: Player): CardCandidate[] =>
  room.usableCardsOf(player).filter((c) => c.card.viewAsSkill === 'lianhuan');

interface SpyEntry {
  readonly event: Event;
  readonly to: number;
  readonly chain: boolean;
}

function damageSpy(room: Room): SpyEntry[] {
  const entries: SpyEntry[] = [];
  const rule = {
    name: 'test-b8-damage-spy',
    events: [
      Event.ConfirmDamage,
      Event.Predamage,
      Event.DamageCaused,
      Event.DamageInflicted,
      Event.DamageComplete,
      Event.Damaged,
    ],
    frequency: Frequency.Compulsory,
    triggerable: () => [undefined],
    effect: async (event: Event, payload: unknown) => {
      const d = payload as DamageStruct;
      entries.push({ event, to: d.to.seat, chain: d.chain });
      return false;
    },
  } as unknown as TriggerSkill;
  room.addRule(rule);
  return entries;
}

describe('庞统 · 连环 lianhuan：转化候选与使用/重铸', () => {
  it('任意梅花手牌都产出「使用」与「重铸」两张虚拟铁索连环；红桃/装备区不产出；数据绑定为 lianhuan+niepan', () => {
    const { room, pt } = lianhuanTable();
    expect(pt.skills.map((s) => s.name)).toEqual(['lianhuan', 'niepan']);
    const clubSlash = give(room, pt, 'slash', Suit.Club, 5, CardType.Basic);
    const clubJink = give(room, pt, 'jink', Suit.Club, 8, CardType.Basic);
    give(room, pt, 'slash', Suit.Heart, 9, CardType.Basic);
    give(room, pt, 'jink', Suit.Diamond, 3, CardType.Basic);
    wear(room, pt, 'QinggangSword', 'weapon' as never, Suit.Club, 6);
    const cands = lianhuanCandidates(room, pt);
    expect(cands).toHaveLength(4);
    const bySub = (id: number) => cands.filter((c) => c.card.subcards?.[0] === id);
    expect(bySub(clubSlash.id)).toHaveLength(2);
    expect(bySub(clubJink.id)).toHaveLength(2);
    for (const c of cands) {
      expect(c.card.objectName).toBe('iron_chain');
      expect(c.card.type).toBe(CardType.Trick);
      expect(c.card.id).toBeLessThan(0);
    }
    expect(bySub(clubSlash.id).filter((c) => c.card.recast === true)).toHaveLength(1);
    expect(bySub(clubSlash.id).filter((c) => c.card.recast === true).map((c) => c.card.id)).not.toEqual(
      bySub(clubSlash.id).filter((c) => c.card.recast !== true).map((c) => c.card.id),
    );
    // 使用候选可对任意角色（含自己）选 1–2 名
    const useOne = bySub(clubSlash.id).find((c) => c.card.recast !== true)!;
    expect(useOne.targets.length).toBeGreaterThanOrEqual(1);
    expect(useOne.targets.length).toBeLessThanOrEqual(2);
    for (const p of room.players) {
      expect(canSelectTarget(room, pt, useOne.card, [], p)).toBe(true);
    }
    // 非出牌阶段不产出候选
    pt.phase = Phase.Finish;
    expect(lianhuanCandidates(room, pt)).toHaveLength(0);
  });

  it('使用：选 1 名或 2 名角色（可含自己）各横置/重置；再次使用对已横置目标重置；日志与通知齐全', async () => {
    const { room, notes, players, pt } = lianhuanTable(3);
    const [p1, p2] = players.slice(1) as [Player, Player];
    give(room, pt, 'slash', Suit.Club, 5, CardType.Basic);
    const first = lianhuanCandidates(room, pt).find((c) => c.card.recast !== true)!;
    await room.useCard({ from: pt, card: first.card, to: [pt, p1], reason: 'play' });
    expect(pt.chained).toBe(true);
    expect(p1.chained).toBe(true);
    expect(p2.chained).toBe(false);
    const chainedNotes = ofType<{ player: Player; chained: boolean; reason: string; from?: Player; card?: Card }>(notes, Notify.Chained);
    expect(chainedNotes.map((n) => `${n.player.seat}:${n.chained}`)).toEqual(['0:true', '1:true']);
    expect(chainedNotes.every((n) => n.reason === 'iron_chain' && n.from === pt && n.card?.objectName === 'iron_chain')).toBe(true);
    const usedNotes = ofType<{ player: Player; card: Card; targets: Player[]; subcards?: Card[] }>(notes, Notify.CardUsed);
    expect(usedNotes).toHaveLength(1);
    expect(usedNotes[0]).toMatchObject({ player: pt, card: first.card, targets: [pt, p1] });
    expect(usedNotes[0]!.subcards?.map((c) => c.objectName)).toEqual(['slash']);
    expect(room.getCardPlace(first.card.subcards![0]!)).toBe(Place.DiscardPile);
    // 第二张梅花：只对已横置的自己使用 → 重置自己；p1 保持横置
    give(room, pt, 'jink', Suit.Club, 8, CardType.Basic);
    const second = lianhuanCandidates(room, pt).find((c) => c.card.recast !== true)!;
    await room.useCard({ from: pt, card: second.card, to: [pt], reason: 'play' });
    expect(pt.chained).toBe(false);
    expect(p1.chained).toBe(true);
    const last = ofType<{ player: Player; chained: boolean }>(notes, Notify.Chained).at(-1);
    expect(last).toMatchObject({ player: pt, chained: false });
  });

  it('可被无懈可击逐目标抵消：只取消其中一个目标，另一个照常横置；被取消目标不触发 Chained', async () => {
    const { room, notes, players, pt } = lianhuanTable(3);
    const p1 = at(players, 1);
    const p2 = at(players, 2);
    give(room, pt, 'slash', Suit.Club, 5, CardType.Basic);
    const nullCard = give(room, p2, 'nullification', Suit.Spade, 11, CardType.Trick);
    p2.agent = scripted({
      card: (req) => (req.pattern === 'nullification' && req.context?.kind === 'nullify' && req.context.target === p1 ? nullCard : null),
    }).agent;
    const cand = lianhuanCandidates(room, pt).find((c) => c.card.recast !== true)!;
    await room.useCard({ from: pt, card: cand.card, to: [pt, p1], reason: 'play' });
    expect(pt.chained).toBe(true);
    expect(p1.chained).toBe(false);
    expect(ofType(notes, Notify.Nullified)).toHaveLength(1);
    expect(ofType<{ player: Player; chained: boolean }>(notes, Notify.Chained).map((n) => `${n.player.seat}:${n.chained}`)).toEqual(['0:true']);
  });

  it('重铸：出牌阶段选重铸候选弃置该梅花手牌并摸一张（牌堆顶）；不发 CardUsed/CardResponded，不视为使用，不进用牌历史', async () => {
    const { room, notes, pt } = lianhuanTable(2);
    const clubSlash = give(room, pt, 'slash', Suit.Club, 5, CardType.Basic);
    const [top] = stack(room, [['peach', Suit.Heart, 2, CardType.Basic]]);
    const s = scripted({
      play: (req) => {
        const cand = req.candidates.find((c) => c.card.recast === true && c.card.viewAsSkill === 'lianhuan');
        return cand ? { card: cand.card, targets: [] } : null;
      },
    });
    pt.agent = s.agent;
    await playPhases(room, pt, [Phase.Play]);
    expect(s.plays.length).toBe(2); // 第一次选重铸，循环回来第二次放弃
    expect(pt.hand.map((c) => c.id)).toEqual([top!.id]);
    expect(room.getCardPlace(clubSlash.id)).toBe(Place.DiscardPile);
    expect(room.discardPile.some((c) => c.id === clubSlash.id)).toBe(true);
    const discarded = ofType<{ player: Player; cards: Card[]; reason: number; skill?: string }>(notes, Notify.CardsDiscarded);
    expect(discarded).toHaveLength(1);
    expect(discarded[0]!.reason).toBe(MoveReasonRecast());
    expect(discarded[0]!.skill).toBe('lianhuan');
    expect(discarded[0]!.cards.map((c) => c.id)).toEqual([clubSlash.id]);
    expect(ofType(notes, Notify.CardUsed).filter((p) => (p as { card?: Card }).card?.objectName === 'iron_chain')).toHaveLength(0);
    expect(ofType(notes, Notify.CardResponded)).toHaveLength(0);
    expect(ofType(notes, Notify.CardsDrawn)).toHaveLength(1);
    void clubSlash;
  });

  it('AI：真实 AiAgent 有梅花低值【杀】且无可横置敌人时选择重铸（弃摸），不把【杀】当铁索空放', async () => {
    const { room, pt } = lianhuanTable(1);
    const clubSlash = give(room, pt, 'slash', Suit.Club, 5, CardType.Basic);
    const [top] = stack(room, [['jink', Suit.Heart, 2, CardType.Basic]]);
    pt.agent = new AiAgent();
    await playPhases(room, pt, [Phase.Play]);
    expect(room.getCardPlace(clubSlash.id)).toBe(Place.DiscardPile);
    expect(pt.hand.map((c) => c.id)).toContain(top!.id);
    void room;
  });

  it('AI 选目标：优先横置未横置的非友方（1v1 敌方），不横置自己/友方；对已横置敌方不替其解链', async () => {
    const { room, players, pt } = lianhuanTable(2);
    const foe = at(players, 1);
    pt.role = Role.Lord; // 主公看反贼：目标不是主公 → unknown（非友方）；1v1 主公+反贼为 enemy
    foe.role = Role.Rebel;
    give(room, pt, 'slash', Suit.Club, 5, CardType.Basic);
    const cands = lianhuanCandidates(room, pt).filter((c) => c.card.recast !== true);
    pt.agent = new AiAgent();
    const answer = await new AiAgent().askForUseCard(pt, { candidates: cands });
    expect(answer?.card.objectName).toBe('iron_chain');
    expect(answer?.targets.map((p) => p.seat)).toEqual([1]);
    expect(foe.chained).toBe(false);
    // 敌方已横置、自己未横置：不替敌方解链；没有正收益目标 → 不使用
    foe.chained = true;
    const fresh = lianhuanCandidates(room, pt).filter((c) => c.card.recast !== true);
    expect(await new AiAgent().askForUseCard(pt, { candidates: fresh })).toBeNull();
  });
});

/** MoveReason.Recast 的数值（0x04）——单独取出避免测试到处 import 常量对象 */
function MoveReasonRecast(): number {
  return 0x04;
}

describe('连环：属性伤害传导（铁索连环）', () => {
  it('火属性伤害横向传导：按行动顺序传给所有横置角色，同来源/同属性/同点数/同来源牌，各只受一次，之后全部重置', async () => {
    const t = table(4, 861);
    quiet(t.players);
    const [p0, p1, p2, p3] = t.players as [Player, Player, Player, Player];
    t.room.currentPlayer = p0;
    p0.chained = true;
    p1.chained = true;
    p2.chained = true;
    p3.chained = false;
    const spy = damageSpy(t.room);
    const card = t.room.createCard('fire_attack', Suit.Heart, 3, CardType.Trick);
    await t.room.damage({ from: p0, to: p1, damage: 1, nature: DamageNature.Fire, card, chain: false });
    expect([p0.hp, p1.hp, p2.hp, p3.hp]).toEqual([3, 3, 3, 4]);
    expect([p0.chained, p1.chained, p2.chained, p3.chained]).toEqual([false, false, false, false]);
    const taken = ofType<{ to: Player; amount: number; nature: string; from?: Player; card?: Card }>(t.notes, Notify.DamageTaken);
    expect(taken.map((d) => d.to.seat)).toEqual([1, 0, 2]);
    for (const d of taken) {
      expect(d).toMatchObject({ amount: 1, nature: DamageNature.Fire, from: p0, card });
    }
    const resets = ofType<{ player: Player; chained: boolean; reason?: string }>(t.notes, Notify.Chained);
    expect(resets.map((r) => `${r.player.seat}:${r.chained}:${r.reason}`)).toEqual(['1:false:chain', '0:false:chain', '2:false:chain']);
    // 只对原始伤害确认/防止/来源侧修正一次；链上每个接收者都发 DamageInflicted/DamageComplete/Damaged
    expect(spy.filter((e) => e.event === Event.ConfirmDamage).map((e) => e.to)).toEqual([1]);
    expect(spy.filter((e) => e.event === Event.Predamage).map((e) => e.to)).toEqual([1]);
    expect(spy.filter((e) => e.event === Event.DamageCaused).map((e) => e.to)).toEqual([1]);
    expect(spy.filter((e) => e.event === Event.DamageInflicted).map((e) => e.to)).toEqual([1, 0, 2]);
    expect(spy.filter((e) => e.event === Event.Damaged).map((e) => e.to)).toEqual([1, 0, 2]);
    expect(spy.filter((e) => e.event === Event.DamageComplete).map((e) => e.to)).toEqual([1, 0, 2]);
    expect(spy.filter((e) => e.event === Event.DamageComplete && e.chain).map((e) => e.to)).toEqual([0, 2]);
  });

  it('2 点雷电伤害（雷击式）：横置目标各受 2 点雷伤；未横置不受影响', async () => {
    const t = table(4, 862);
    quiet(t.players);
    const [p0, p1, p2, p3] = t.players as [Player, Player, Player, Player];
    landGeneral(p0, 'zhangjiao');
    p1.chained = true;
    p2.chained = true;
    p3.chained = true;
    const [thunder, fire, normal] = [
      t.room.createCard('slash', Suit.Spade, 8, CardType.Basic),
      t.room.createCard('slash', Suit.Heart, 8, CardType.Basic),
      t.room.createCard('slash', Suit.Club, 8, CardType.Basic),
    ];
    // 雷击的 2 点雷电伤害（来源张角、无来源牌）走同一 room.damage
    await t.room.damage({ from: p0, to: p1, damage: 2, nature: DamageNature.Thunder, chain: false });
    expect([p0.hp, p1.hp, p2.hp, p3.hp]).toEqual([3, 2, 2, 2]); // 张角 3 体力；p0 未横置不受传导
    expect([p1.chained, p2.chained, p3.chained]).toEqual([false, false, false]);
    const taken = ofType<{ to: Player; amount: number; nature: string; from?: Player }>(t.notes, Notify.DamageTaken);
    expect(taken.map((d) => `${d.to.seat}:${d.amount}:${d.nature}:${d.from?.seat}`)).toEqual([
      '1:2:thunder:0',
      '2:2:thunder:0',
      '3:2:thunder:0',
    ]);
    // 普通伤害不传导：重新横置后受普通伤害只重置自己、不传给他人（普通伤害不触发连环）
    p1.chained = true;
    p2.chained = true;
    await t.room.damage({ from: p0, to: p1, damage: 1, nature: DamageNature.Normal, card: normal, chain: false });
    expect(p1.chained).toBe(true);
    expect(p2.chained).toBe(true);
    expect(p2.hp).toBe(2);
    // 火属性同样传导
    p1.setHp(4);
    p2.setHp(4);
    await t.room.damage({ from: p0, to: p1, damage: 1, nature: DamageNature.Fire, card: fire, chain: false });
    expect([p1.hp, p2.hp]).toEqual([3, 3]);
    expect([p1.chained, p2.chained]).toEqual([false, false]);
    void thunder;
  });

  it('真实【闪电】判定命中：3 点无来源雷伤命中横置者并传导给其他横置角色，各只受一次 3 点雷伤', async () => {
    const t = table(3, 863);
    quiet(t.players);
    const [p0, p1, p2] = t.players as [Player, Player, Player];
    void p0;
    p1.chained = true;
    p2.chained = true;
    give(t.room, p1, 'lightning', Suit.Spade, 1, CardType.Trick, Place.DelayedTrick);
    stack(t.room, [['jink', Suit.Spade, 2, CardType.Basic]]);
    await playPhases(t.room, p1, [Phase.Judge]);
    expect(p1.hp).toBe(1);
    expect(p2.hp).toBe(1);
    expect(p1.chained).toBe(false);
    expect(p2.chained).toBe(false);
    expect(p1.judgeZone).toHaveLength(0);
    const taken = ofType<{ to: Player; amount: number; nature: string; from?: Player; card?: Card }>(t.notes, Notify.DamageTaken);
    expect(taken.map((d) => `${d.to.seat}:${d.amount}:${d.nature}:${d.from ? d.from.seat : 'none'}`)).toEqual([
      '1:3:thunder:none',
      '2:3:thunder:none',
    ]);
    expect(taken[0]!.card?.objectName).toBe('lightning');
    expect(taken[1]!.card?.objectName).toBe('lightning');
  });

  it('传导途中死亡：死亡不阻止继续传导，横置的濒死/阵亡角色各受一次并重置，不无限循环', async () => {
    const t = table(3, 864);
    quiet(t.players);
    const [p0, p1, p2] = t.players as [Player, Player, Player];
    p1.setHp(1);
    p2.setHp(1);
    p1.chained = true;
    p2.chained = true;
    await t.room.damage({ from: p0, to: p1, damage: 1, nature: DamageNature.Fire, chain: false });
    expect(p1.alive).toBe(false);
    expect(p2.alive).toBe(false);
    expect(p1.chained).toBe(false);
    expect(p2.chained).toBe(false);
    expect(ofType<{ player: Player }>(t.notes, Notify.Died).map((d) => d.player.seat)).toEqual([1, 2]);
    expect(ofType<{ to: Player; amount: number }>(t.notes, Notify.DamageTaken).map((d) => `${d.to.seat}:${d.amount}`)).toEqual(['1:1', '2:1']);
  });

  it('传导途中被防止：该接收者先重置、不扣体力、不触发其二次传导；原始伤害仍按行动顺序传给其余横置者', async () => {
    const t = table(4, 865);
    quiet(t.players);
    const [p0, p1, p2, p3] = t.players as [Player, Player, Player, Player];
    p1.chained = true;
    p2.chained = true;
    p3.chained = true;
    const rule = {
      name: 'test-b8-prevent-p2',
      events: [Event.DamageInflicted],
      frequency: Frequency.Compulsory,
      triggerable: (_e: Event, payload: unknown) => ((payload as DamageStruct).to === p2 ? [undefined] : []),
      effect: async (_e: Event, payload: unknown) => {
        (payload as DamageStruct).preventedBy = 'test-prevent';
        return true;
      },
    } as unknown as TriggerSkill;
    t.room.addRule(rule);
    await t.room.damage({ from: p0, to: p1, damage: 1, nature: DamageNature.Thunder, chain: false });
    expect(p1.hp).toBe(3);
    expect(p2.hp).toBe(4); // 被防止
    expect(p3.hp).toBe(3); // 原始伤害的传导循环仍会传到 p3（与 Chibi DamageComplete 一致）
    expect(p1.chained).toBe(false);
    expect(p2.chained).toBe(false); // 接收前先重置（Chibi 先 setPlayerProperty(chained,false) 再 damage）
    expect(p3.chained).toBe(false);
    const prevented = ofType<{ to: Player; skill?: string; nature: string }>(t.notes, Notify.DamagePrevented);
    expect(prevented).toHaveLength(1);
    expect(prevented[0]).toMatchObject({ to: p2, skill: 'test-prevent', nature: DamageNature.Thunder });
    expect(ofType<{ to: Player }>(t.notes, Notify.DamageTaken).map((d) => d.to.seat)).toEqual([1, 3]);
  });

  it('与狂骨互动：魏延对横置目标造成的火焰伤害传导到另一名横置角色，两段伤害各触发一次狂骨回复（同源同牌）', async () => {
    const t = table(3, 866);
    quiet(t.players);
    const [wy, p1, p2] = t.players as [Player, Player, Player];
    landGeneral(wy, 'weiyan'); // kuanggu，maxHp4
    wy.setHp(2);
    p1.chained = true;
    p2.chained = true;
    const card = t.room.createCard('fire_attack', Suit.Heart, 3, CardType.Trick);
    await t.room.damage({ from: wy, to: p1, damage: 1, nature: DamageNature.Fire, card, chain: false });
    expect(p1.hp).toBe(3);
    expect(p2.hp).toBe(3);
    expect(wy.hp).toBe(4); // 2 → 3（p1）→ 4（p2），被体力上限钳制
    const kg = used(t.notes, 'kuanggu');
    expect(kg).toHaveLength(2);
    expect(kg.map((u) => (u.detail.target as Player).seat)).toEqual([1, 2]);
    expect(kg.every((u) => u.detail.recovered === 1 && u.detail.amount === 1)).toBe(true);
    expect(kg.every((u) => u.player === wy)).toBe(true);
  });

  it('与天香转移互动：横置的小乔把火焰伤害转移给未横置角色——小乔不掉血不重置（未实际受到），承接者受 1 点火焰伤害', async () => {
    const t = table(3, 867);
    quiet(t.players);
    const [xq, src, target] = t.players as [Player, Player, Player];
    landGeneral(xq, 'xiaoqiao');
    give(t.room, xq, 'jink', Suit.Heart, 2, CardType.Basic);
    stack(t.room, [['slash', Suit.Club, 9, CardType.Basic]]);
    xq.chained = true;
    let invoked = 0;
    xq.agent = scripted({
      invoke: (skill) => {
        if (skill === 'tianxiang') {
          invoked += 1;
          return true;
        }
        return false;
      },
      cards: (req) => (req.reason === 'tianxiang' ? (req.candidates[0] ? [req.candidates[0]] : null) : req.candidates.slice(0, req.min)),
      pick: (_cands, reason) => (reason === 'tianxiang' ? target : null),
    }).agent;
    const card = t.room.createCard('fire_attack', Suit.Heart, 3, CardType.Trick);
    await t.room.damage({ from: src, to: xq, damage: 1, nature: DamageNature.Fire, card, chain: false });
    expect(invoked).toBe(1);
    expect(xq.hp).toBe(3);
    expect(xq.chained).toBe(true); // 未实际受到伤害 → 不进入传导、不重置
    expect(target.hp).toBe(3);
    expect(target.chained).toBe(false);
    const taken = ofType<{ to: Player; amount: number; nature: string; from?: Player; card?: Card }>(t.notes, Notify.DamageTaken);
    expect(taken.map((d) => `${d.to.seat}:${d.amount}:${d.nature}`)).toEqual(['2:1:fire']);
    expect(taken[0]).toMatchObject({ from: src, card });
    const tx = used(t.notes, 'tianxiang');
    expect(tx.length).toBeGreaterThanOrEqual(1);
    expect(tx[0]!.detail).toMatchObject({ target, nature: DamageNature.Fire });
  });
});

// ── 卧龙诸葛亮 · 火计 ────────────────────────────────────────────────────────

function huojiTable(count = 3, seed = 880) {
  const t = table(count, seed);
  quiet(t.players);
  const wl = at(t.players, 0);
  landGeneral(wl, 'wolong');
  wl.phase = Phase.Play;
  return { ...t, wl };
}

const huojiCandidates = (room: Room, player: Player): CardCandidate[] =>
  room.usableCardsOf(player).filter((c) => c.card.viewAsSkill === 'huoji');

describe('卧龙诸葛亮 · 火计 huoji（虚拟【火攻】）', () => {
  it('红色手牌（任意花色♥♦）→虚拟火攻；黑色手牌/装备区红牌不可；与八阵/看破并存', () => {
    const { room, wl } = huojiTable();
    expect(wl.skills.map((s) => s.name)).toEqual(['bazhen', 'kanpo', 'huoji']);
    const heartSlash = give(room, wl, 'slash', Suit.Heart, 7, CardType.Basic);
    const diamondPeach = give(room, wl, 'peach', Suit.Diamond, 3, CardType.Basic);
    give(room, wl, 'slash', Suit.Spade, 8, CardType.Basic);
    give(room, wl, 'jink', Suit.Club, 2, CardType.Basic);
    wear(room, wl, 'QinggangSword', 'weapon' as never, Suit.Heart, 5);
    give(room, at(room.players, 1), 'jink', Suit.Spade, 5, CardType.Basic); // 有手牌的其他角色才让火攻可指定
    const cands = huojiCandidates(room, wl);
    expect(cands.map((c) => c.card.subcards?.[0]).sort()).toEqual([heartSlash.id, diamondPeach.id].sort());
    for (const c of cands) {
      expect(c.card.objectName).toBe('fire_attack');
      expect(c.card.type).toBe(CardType.Trick);
      expect(c.card.recast).toBeUndefined();
      for (const t of c.targets) expect(t).not.toBe(wl);
    }
  });

  it('目标须为有其他角色且有手牌：无手牌角色不可选；无合法目标时火攻不进入候选', () => {
    const { room, players, wl } = huojiTable(3);
    const p1 = at(players, 1);
    const p2 = at(players, 2);
    give(room, wl, 'slash', Suit.Heart, 7, CardType.Basic);
    const virtual = room.extraUsableCards(wl).find((c) => c.objectName === 'fire_attack')!;
    expect(virtual).toBeDefined();
    expect(canSelectTarget(room, wl, virtual, [], p1)).toBe(false);
    expect(canSelectTarget(room, wl, virtual, [], p2)).toBe(false);
    expect(canSelectTarget(room, wl, virtual, [], wl)).toBe(false);
    expect(huojiCandidates(room, wl)).toHaveLength(0);
    give(room, p1, 'jink', Suit.Spade, 4, CardType.Basic);
    const cands = huojiCandidates(room, wl);
    expect(cands).toHaveLength(1);
    expect(canSelectTarget(room, wl, cands[0]!.card, [], p1)).toBe(true);
    expect(canSelectTarget(room, wl, cands[0]!.card, [], p2)).toBe(false);
  });

  it('真实结算：目标自行选择展示手牌（公开）；使用者弃一张同花色手牌→对目标造成 1 点火焰伤害，来源卧龙、来源牌火攻', async () => {
    const { room, notes, players, wl } = huojiTable(3);
    const target = at(players, 1);
    const p2 = at(players, 2);
    void p2;
    const heartCost = give(room, wl, 'jink', Suit.Heart, 2, CardType.Basic);
    const sub = give(room, wl, 'slash', Suit.Heart, 7, CardType.Basic);
    const other = give(room, wl, 'slash', Suit.Diamond, 8, CardType.Basic);
    const reveal = give(room, target, 'jink', Suit.Heart, 5, CardType.Basic);
    const hidden = give(room, target, 'slash', Suit.Spade, 4, CardType.Basic);
    let revealAsked = 0;
    target.agent = scripted({
      cards: (req) => {
        if (req.reason === 'huoji-reveal') {
          revealAsked += 1;
          return req.candidates.some((c) => c.id === reveal.id) ? [reveal] : null;
        }
        return req.candidates.slice(0, req.min);
      },
    }).agent;
    let costAsked: CardCandidate['card'][] = [];
    wl.agent = scripted({
      cards: (req) => {
        if (req.reason === 'huoji') {
          costAsked = req.candidates;
          return req.candidates.some((c) => c.id === heartCost.id) ? [heartCost] : null;
        }
        return req.candidates.slice(0, req.min);
      },
    }).agent;
    const cand = huojiCandidates(room, wl).find((c) => c.card.subcards?.[0] === sub.id)!;
    await room.useCard({ from: wl, card: cand.card, to: [target], reason: 'play' });
    expect(revealAsked).toBe(1);
    expect(costAsked.map((c) => c.id)).toEqual([heartCost.id]); // 只列同花色手牌（不含另一张方块杀）
    expect(wl.hand.map((c) => c.id)).toEqual([other.id]);
    expect(room.getCardPlace(heartCost.id)).toBe(Place.DiscardPile);
    expect(target.hp).toBe(3);
    expect(target.hand.map((c) => c.id).sort()).toEqual([reveal.id, hidden.id].sort()); // 展示不弃牌
    const revealed = ofType<{ cards: Card[]; by: Player; reason: string; from?: Player; card?: Card }>(notes, Notify.CardsRevealed);
    expect(revealed).toHaveLength(1);
    expect(revealed[0]).toMatchObject({ by: target, reason: 'huoji', from: wl, card: cand.card });
    expect(revealed[0]!.cards.map((c) => c.id)).toEqual([reveal.id]);
    const taken = ofType<{ to: Player; amount: number; nature: string; from?: Player; card?: Card }>(notes, Notify.DamageTaken);
    expect(taken).toHaveLength(1);
    expect(taken[0]).toMatchObject({ to: target, amount: 1, nature: DamageNature.Fire, from: wl, card: cand.card });
    const disc = ofType<{ player: Player; cards: Card[]; skill?: string }>(notes, Notify.CardsDiscarded);
    expect(disc.some((d) => d.player === wl && d.skill === 'huoji' && d.cards.map((c) => c.id).join() === String(heartCost.id))).toBe(true);
  });

  it('使用者可放弃弃牌：展示后选择不弃→无伤害、不扣任何手牌；日志写放弃', async () => {
    const { room, notes, players, wl } = huojiTable(2);
    const target = at(players, 1);
    const heartCost = give(room, wl, 'jink', Suit.Heart, 2, CardType.Basic);
    const sub = give(room, wl, 'slash', Suit.Heart, 7, CardType.Basic);
    const reveal = give(room, target, 'jink', Suit.Heart, 5, CardType.Basic);
    give(room, target, 'slash', Suit.Spade, 4, CardType.Basic);
    target.agent = scripted({ cards: (req) => (req.reason === 'huoji-reveal' ? [reveal] : req.candidates.slice(0, req.min)) }).agent;
    wl.agent = scripted({ cards: (req) => (req.reason === 'huoji' ? null : req.candidates.slice(0, req.min)) }).agent;
    const cand = huojiCandidates(room, wl).find((c) => c.card.subcards?.[0] === sub.id)!;
    await room.useCard({ from: wl, card: cand.card, to: [target], reason: 'play' });
    expect(target.hp).toBe(4);
    expect(wl.hand.map((c) => c.id)).toEqual([heartCost.id]); // 未弃牌
    expect(ofType(notes, Notify.DamageTaken)).toHaveLength(0);
    expect(ofType(notes, Notify.CardsDiscarded)).toHaveLength(0);
    const h = used(notes, 'huoji');
    expect(h.map((u) => u.detail.phase)).toEqual(['decline']);
    void room;
  });

  it('手里没有与展示牌同花色的手牌：不询问弃牌、不造成伤害不扣牌；日志写无同花色', async () => {
    const { room, notes, players, wl } = huojiTable(2);
    const target = at(players, 1);
    const sub = give(room, wl, 'slash', Suit.Heart, 7, CardType.Basic);
    const blackCard = give(room, wl, 'slash', Suit.Spade, 2, CardType.Basic);
    const reveal = give(room, target, 'jink', Suit.Diamond, 5, CardType.Basic);
    let costAsked = 0;
    wl.agent = scripted({
      cards: (req) => {
        if (req.reason === 'huoji') {
          costAsked += 1;
          return null;
        }
        return req.candidates.slice(0, req.min);
      },
    }).agent;
    const cand = huojiCandidates(room, wl).find((c) => c.card.subcards?.[0] === sub.id)!;
    await room.useCard({ from: wl, card: cand.card, to: [target], reason: 'play' });
    expect(target.hp).toBe(4);
    expect(costAsked).toBe(0);
    expect(wl.hand.map((c) => c.id)).toEqual([blackCard.id]);
    expect(ofType(notes, Notify.DamageTaken)).toHaveLength(0);
    expect(used(notes, 'huoji').map((u) => u.detail.phase)).toEqual(['no-discard']);
    expect(ofType<{ cards: Card[]; by: Player }>(notes, Notify.CardsRevealed)[0]!.cards.map((c) => c.id)).toEqual([reveal.id]);
  });

  it('目标只有一张手牌时直接展示该牌（无需选择）；展示的牌仍留在目标手里', async () => {
    const { room, notes, players, wl } = huojiTable(2);
    const target = at(players, 1);
    const sub = give(room, wl, 'slash', Suit.Diamond, 7, CardType.Basic);
    const cost = give(room, wl, 'jink', Suit.Diamond, 2, CardType.Basic);
    const only = give(room, target, 'peach', Suit.Diamond, 3, CardType.Basic);
    target.agent = silent();
    wl.agent = scripted({ cards: (req) => (req.reason === 'huoji' ? [cost] : req.candidates.slice(0, req.min)) }).agent;
    const cand = huojiCandidates(room, wl).find((c) => c.card.subcards?.[0] === sub.id)!;
    await room.useCard({ from: wl, card: cand.card, to: [target], reason: 'play' });
    expect(target.hp).toBe(3);
    expect(target.hand.map((c) => c.id)).toEqual([only.id]);
    expect(ofType<{ cards: Card[]; by: Player }>(notes, Notify.CardsRevealed)[0]!.cards.map((c) => c.id)).toEqual([only.id]);
  });

  it('不弃牌/无同花色以外，目标手牌为 0 时火攻不可用；直接调用 useCard 指定无手牌目标被引擎拒绝', async () => {
    const { room, players, wl } = huojiTable(2);
    const target = at(players, 1);
    const sub = give(room, wl, 'slash', Suit.Heart, 7, CardType.Basic);
    const virtual = room.createVirtualCard('fire_attack', CardType.Trick, [sub]);
    virtual.viewAsSkill = 'huoji';
    await expect(room.useCard({ from: wl, card: virtual, to: [target], reason: 'play' })).rejects.toThrow('不能指定');
    give(room, target, 'jink', Suit.Heart, 5, CardType.Basic);
    await expect(room.useCard({ from: wl, card: virtual, to: [target], reason: 'play' })).resolves.toBeUndefined();
  });

  it('横置目标受到 1 点火焰伤害后触发连环传导：另一名横置角色同受 1 点火焰伤害（同来源卧龙、同来源牌火攻），两者重置', async () => {
    const { room, notes, players, wl } = huojiTable(3);
    const p1 = at(players, 1);
    const p2 = at(players, 2);
    p1.chained = true;
    p2.chained = true;
    const sub = give(room, wl, 'slash', Suit.Heart, 7, CardType.Basic);
    const cost = give(room, wl, 'jink', Suit.Heart, 2, CardType.Basic);
    const reveal = give(room, p1, 'jink', Suit.Heart, 5, CardType.Basic);
    give(room, p1, 'slash', Suit.Spade, 4, CardType.Basic);
    p1.agent = scripted({ cards: (req) => (req.reason === 'huoji-reveal' ? [reveal] : req.candidates.slice(0, req.min)) }).agent;
    wl.agent = scripted({ cards: (req) => (req.reason === 'huoji' ? [cost] : req.candidates.slice(0, req.min)) }).agent;
    const cand = huojiCandidates(room, wl).find((c) => c.card.subcards?.[0] === sub.id)!;
    await room.useCard({ from: wl, card: cand.card, to: [p1], reason: 'play' });
    expect(p1.hp).toBe(3);
    expect(p2.hp).toBe(3);
    expect(p1.chained).toBe(false);
    expect(p2.chained).toBe(false);
    const taken = ofType<{ to: Player; amount: number; nature: string; from?: Player; card?: Card; chain?: boolean }>(notes, Notify.DamageTaken);
    expect(taken.map((d) => `${d.to.seat}:${d.amount}:${d.nature}`)).toEqual(['1:1:fire', '2:1:fire']);
    expect(taken.every((d) => d.from === wl && d.card === cand.card)).toBe(true);
  });

  it('与防具/武器无关：目标装备仁王盾仍受火焰伤害；使用者装备雌雄双股剑不会因火攻触发', async () => {
    const { room, notes, players, wl } = huojiTable(2);
    const target = at(players, 1);
    target.gender = 'female';
    wear(room, target, 'RenwangShield', 'armor' as never, Suit.Club, 2);
    wear(room, wl, 'DoubleSword', 'weapon' as never, Suit.Spade, 2);
    const sub = give(room, wl, 'slash', Suit.Heart, 7, CardType.Basic);
    const cost = give(room, wl, 'jink', Suit.Heart, 2, CardType.Basic);
    const reveal = give(room, target, 'jink', Suit.Heart, 5, CardType.Basic);
    give(room, target, 'slash', Suit.Spade, 4, CardType.Basic);
    target.agent = scripted({ cards: (req) => (req.reason === 'huoji-reveal' ? [reveal] : req.candidates.slice(0, req.min)) }).agent;
    wl.agent = scripted({ cards: (req) => (req.reason === 'huoji' ? [cost] : req.candidates.slice(0, req.min)) }).agent;
    const cand = huojiCandidates(room, wl).find((c) => c.card.subcards?.[0] === sub.id)!;
    await room.useCard({ from: wl, card: cand.card, to: [target], reason: 'play' });
    expect(target.hp).toBe(3);
    expect(used(notes, 'DoubleSword')).toHaveLength(0);
    expect(used(notes, 'RenwangShield')).toHaveLength(0);
    expect(ofType<{ to: Player; amount: number; nature: string }>(notes, Notify.DamageTaken)[0]).toMatchObject({ to: target, amount: 1, nature: DamageNature.Fire });
  });

  it('AI：1v1 敌方有手牌时用红牌发动火计，弃同花色里价值最低的牌造成 1 点火焰伤害；对友方目标不使用也不弃牌', async () => {
    const t = table(2, 890);
    quiet(t.players);
    const wl = at(t.players, 0);
    const foe = at(t.players, 1);
    wl.role = Role.Lord;
    foe.role = Role.Rebel; // 1v1 主公+反贼 → enemy
    landGeneral(wl, 'wolong');
    wl.phase = Phase.Play;
    const heartSub = give(t.room, wl, 'slash', Suit.Heart, 7, CardType.Basic);
    const heartJink = give(t.room, wl, 'jink', Suit.Heart, 2, CardType.Basic);
    const heartSlash2 = give(t.room, wl, 'slash', Suit.Heart, 9, CardType.Basic);
    const reveal = give(t.room, foe, 'jink', Suit.Heart, 5, CardType.Basic);
    const ai = new AiAgent();
    wl.agent = ai;
    foe.agent = new AiAgent();
    // AI 目标展示手牌：选择自己最不值钱的一张（此处仅 1 张）
    const cands = huojiCandidates(t.room, wl);
    expect(cands.length).toBeGreaterThan(0);
    const play = await ai.askForPlayAction(wl, { candidates: t.room.usableCardsOf(wl), activeSkills: [] });
    expect(play && 'card' in play && play.card.viewAsSkill).toBe('huoji');
    if (!play || !('card' in play)) throw new Error('AI 未选火计');
    expect(play.card.objectName).toBe('fire_attack');
    expect(play.card.subcards?.[0]).toBe(heartSub.id); // 低值【杀】优先作转化子牌（成本 1 < 闪 3）
    await t.room.useCard({ from: wl, card: play.card, to: [foe], reason: 'play' });
    expect(foe.hp).toBe(3);
    expect(foe.hand.map((c) => c.id)).toEqual([reveal.id]);
    // 剩余同花色里 AI 弃最便宜的【杀】（heartSlash2，价值5）而不是【闪】（6）
    expect(heartJink.id === heartSlash2.id ? true : t.room.getCardPlace(heartSlash2.id)).toBe(Place.DiscardPile);
    expect(t.room.getCardPlace(heartJink.id)).toBe(Place.Hand);
    // 友方目标：AI 拒绝弃牌
    const allyReq = { reason: 'huoji', candidates: [heartJink], min: 1, max: 1, purpose: 'cost' as const, data: { target: wl, revealed: reveal } };
    // wl 自身对 wl 是 ally；另造忠臣看主公
    const t2 = table(2, 891);
    quiet(t2.players);
    const loyal = at(t2.players, 0);
    const lord = at(t2.players, 1);
    loyal.role = Role.Loyalist;
    lord.role = Role.Lord;
    const r = await new AiAgent().askForCards(loyal, {
      reason: 'huoji',
      candidates: [give(t2.room, loyal, 'jink', Suit.Heart, 2, CardType.Basic)],
      min: 1,
      max: 1,
      purpose: 'cost',
      data: { target: lord, revealed: reveal },
    });
    expect(r).toBeNull();
    // 友方为目标的火计候选 AI 不出（不害友方）
    const t3 = table(2, 892);
    quiet(t3.players);
    const l2 = at(t3.players, 0);
    const lord2 = at(t3.players, 1);
    l2.role = Role.Loyalist;
    lord2.role = Role.Lord;
    landGeneral(l2, 'wolong');
    l2.phase = Phase.Play;
    give(t3.room, l2, 'slash', Suit.Heart, 7, CardType.Basic);
    give(t3.room, lord2, 'jink', Suit.Heart, 5, CardType.Basic);
    const allyCands = huojiCandidates(t3.room, l2);
    expect(allyCands.length).toBeGreaterThan(0);
    expect(await new AiAgent().askForUseCard(l2, { candidates: allyCands })).toBeNull();
    void allyReq;
  });
});
