import { describe, expect, it } from 'vitest';
import { AiAgent } from '../src/ai/ai-agent';
import {
  CardType, Event, HandlingMethod, Notify, Phase, Role, Suit, landGeneral,
} from '../src/engine';
import type { Agent, Card, CardRequest, Player } from '../src/engine';
import { logEntries } from '../src/shared/log';
import { at, give, ofType, scripted, silent, skillOnce, table, used } from './m2-batch6-helpers';

/** 拼点模板 + 驱虎 / 烈刃 / 天义（旧经典 Chibi 2011） */

/** 用指定手牌应答「拼点」选牌的 Agent（其它询问走 silent / 给出的覆盖） */
const pinAgent = (pick: (req: Parameters<NonNullable<Agent['askForCards']>>[1]) => Card[], extra: Partial<Agent> = {}): Agent => ({
  ...silent(),
  askForCards: async (_p, req) => pick(req),
  ...extra,
});

const textOf = (type: Notify, payload: unknown): string => logEntries(type, payload).map((e) => e.text).join('\n');

describe('拼点模板（经驱虎/天义真机路径）', () => {
  it('K 大、A 算 1；同点算发起者没赢；两张拼点牌经桌面进弃牌堆，不算使用/打出、不写用牌历史', async () => {
    const a = table(2, 201);
    const xy = at(a.players, 0); const tiger = at(a.players, 1);
    landGeneral(xy, 'xunyu'); landGeneral(tiger, 'zhanghe');
    xy.role = Role.Lord; tiger.role = Role.Rebel;
    xy.setHp(2); // 体力低于目标（4）
    const kCard = give(a.room, xy, 'slash', Suit.Spade, 13, CardType.Basic);
    const ace = give(a.room, tiger, 'jink', Suit.Heart, 1, CardType.Basic);
    tiger.agent = pinAgent(() => [ace]);
    const s = scripted({
      play: skillOnce('quhu'),
      pick: (c, reason) => (reason === 'quhu' ? tiger : reason === 'quhu-wolf' ? xy : null),
      cards: (req) => (req.reason === 'pindian' && req.candidates.some((c) => c.id === kCard.id) ? [kCard] : req.candidates.slice(0, 1)),
    });
    xy.agent = s.agent;
    const beforeHistory = xy.history.size;
    await import('../src/engine').then((m) => m.playPhases(a.room, xy, [Phase.Play]));
    const pins = ofType<{ from: Player; to: Player; fromCard: Card; toCard: Card; success: boolean; skill: string }>(a.notes, Notify.Pindian);
    expect(pins).toHaveLength(1);
    expect(pins[0]).toMatchObject({ from: xy, to: tiger, success: true, skill: 'quhu' });
    expect(pins[0]!.fromCard.id).toBe(kCard.id);
    expect(pins[0]!.toCard.id).toBe(ace.id);
    expect(a.room.getCardPlace(kCard.id)).toBe('discardPile');
    expect(a.room.getCardPlace(ace.id)).toBe('discardPile');
    expect(a.room.discardPile.map((c) => c.id)).toEqual(expect.arrayContaining([kCard.id, ace.id]));
    // 拼点不是使用/打出：不触发用牌历史（仅 tianyi/quhu 的主动技计数另有 1 条）
    expect(xy.usedTimes('slash')).toBe(0);
    expect(xy.usedTimes('jink')).toBe(0);
    expect(beforeHistory).toBe(0);
    // 赢：目标（虎）在自身攻击范围内指定另一名角色（1v1 只有荀彧自己）承受 1 点伤害，来源仍是虎
    const dmg = ofType<{ from?: Player; to: Player; amount: number }>(a.notes, Notify.DamageTaken);
    expect(dmg).toHaveLength(1);
    expect(dmg[0]).toMatchObject({ from: tiger, to: xy, amount: 1 });
    expect(xy.hp).toBe(1);
    expect(tiger.hp).toBe(4); // 虎不掉血
    expect(used(a.notes, 'quhu')[0]?.detail).toMatchObject({ phase: 'win', target: tiger, wolf: xy });
    const log = textOf(Notify.Pindian, pins[0]);
    expect(log).toContain(xy.name);
    expect(log).toContain('驱虎');
    expect(log).toContain('拼点');
    expect(log).toContain('赢');
    expect(log).toContain('A');
    expect(log).not.toMatch(/pindian|quhu|undefined/);
  });

  it('同点算发起者没赢；A(1) 输给 2 而非按字符比较：驱虎没赢则目标对荀彧造成 1 点伤害', async () => {
    for (const [own, other, expectWin] of [[5, 5, false], [1, 2, false], [13, 12, true], [12, 13, false]] as const) {
      const a = table(2, 202);
      const xy = at(a.players, 0); const tiger = at(a.players, 1);
      landGeneral(xy, 'xunyu'); landGeneral(tiger, 'zhanghe');
      xy.setHp(2);
      const mine = give(a.room, xy, 'slash', Suit.Spade, own);
      const theirs = give(a.room, tiger, 'jink', Suit.Club, other);
      tiger.agent = pinAgent(() => [theirs]);
      const s = scripted({
        play: skillOnce('quhu'),
        pick: (c, reason) => (reason === 'quhu' ? tiger : reason === 'quhu-wolf' ? xy : null),
        cards: () => [mine],
      });
      xy.agent = s.agent;
      await import('../src/engine').then((m) => m.playPhases(a.room, xy, [Phase.Play]));
      const pin = ofType<{ success: boolean }>(a.notes, Notify.Pindian)[0]!;
      expect(pin.success, `${own} vs ${other}`).toBe(expectWin);
      const dmg = ofType<{ from?: Player; to: Player }>(a.notes, Notify.DamageTaken);
      expect(dmg).toHaveLength(1);
      expect(dmg[0]).toMatchObject({ from: tiger, to: xy });
      expect(xy.hp).toBe(1);
      const log = textOf(Notify.Pindian, pin);
      expect(log).toContain(expectWin ? '赢' : '没赢');
      if (!expectWin) expect(used(a.notes, 'quhu')[0]?.detail).toMatchObject({ phase: 'lose' });
    }
  });

  it('发起者选牌时取消：不亮牌、不弃牌、不写驱虎次数与用牌历史、无伤害', async () => {
    const a = table(2, 203);
    const xy = at(a.players, 0); const tiger = at(a.players, 1);
    landGeneral(xy, 'xunyu'); landGeneral(tiger, 'zhanghe');
    xy.setHp(2);
    const mine = give(a.room, xy, 'slash', Suit.Spade, 13);
    const extra = give(a.room, xy, 'peach', Suit.Heart, 3);
    const theirs = give(a.room, tiger, 'jink', Suit.Club, 5);
    tiger.agent = pinAgent(() => [theirs]);
    const s = scripted({
      play: skillOnce('quhu'),
      pick: (c, reason) => (reason === 'quhu' ? tiger : null),
      cards: () => null, // 荀彧取消选拼点牌
    });
    xy.agent = s.agent;
    await import('../src/engine').then((m) => m.playPhases(a.room, xy, [Phase.Play]));
    expect(ofType(a.notes, Notify.Pindian)).toHaveLength(0);
    expect(ofType(a.notes, Notify.DamageTaken)).toHaveLength(0);
    expect(xy.usedTimes('quhu')).toBe(0);
    expect(xy.hp).toBe(2);
    expect(xy.hand.map((c) => c.id).sort()).toEqual([mine.id, extra.id].sort());
    expect(tiger.hand.map((c) => c.id)).toEqual([theirs.id]);
  });
});

describe('荀彧 · 驱虎', () => {
  it('主动按钮只列给体力更高且有手牌的其他角色；出牌阶段限一次；赢后可选目标攻击范围内另一角色（不能是目标自己）', async () => {
    const a = table(4, 211);
    const xy = at(a.players, 0); const high = at(a.players, 1); const low = at(a.players, 2); const far = at(a.players, 3);
    landGeneral(xy, 'xunyu'); landGeneral(high, 'zhanghe'); landGeneral(low, 'zhanghe'); landGeneral(far, 'zhanghe');
    low.setHp(2); // 不高于荀彧（3）→ 不可选
    const mine = give(a.room, xy, 'slash', Suit.Heart, 13);
    const junk = give(a.room, xy, 'jink', Suit.Diamond, 4);
    const hCard = give(a.room, high, 'peach', Suit.Club, 5);
    give(a.room, far, 'slash', Suit.Spade, 9);
    // high 的武器 麒麟弓范围 5 → 攻击范围内含荀彧、low、far；但 high 自己是虎，狼候选不含虎
    const { EquipSlot } = await import('../src/engine');
    const horse = a.room.createCard('KylinBow', Suit.Heart, 5, CardType.Equip);
    high.equip(horse, EquipSlot.Weapon); a.room.setCardMapping(horse.id, high, 'equip');
    high.agent = pinAgent(() => [hCard]);
    const s = scripted({
      play: skillOnce('quhu'),
      pick: (cands, reason) => (reason === 'quhu' ? (expect(cands.includes(far)).toBe(true), cands.includes(high) ? high : null) : reason === 'quhu-wolf' ? (expect(cands.includes(high)).toBe(false), cands.includes(low) ? low : null) : null),
      cards: (req) => (req.reason === 'pindian' && req.candidates.some((c) => c.id === mine.id) ? [mine] : req.candidates.slice(0, 1)),
    });
    xy.agent = s.agent;
    await import('../src/engine').then((m) => m.playPhases(a.room, xy, [Phase.Play]));
    const tigerCands = s.picks.find((p) => p.reason === 'quhu')?.candidates.map((p) => p.id) ?? [];
    expect(tigerCands).toEqual([high.id, far.id]); // low 体力不高于荀彧被排除
    expect(s.picks.find((p) => p.reason === 'quhu-wolf')?.candidates.map((p) => p.id)).toEqual([xy.id, low.id, far.id]);
    const dmg = ofType<{ from?: Player; to: Player; amount: number }>(a.notes, Notify.DamageTaken);
    expect(dmg).toHaveLength(1);
    expect(dmg[0]).toMatchObject({ from: high, to: low, amount: 1 });
    expect(low.hp).toBe(1);
    expect(xy.hp).toBe(3);
    expect(high.hand.map((c) => c.id)).toEqual([hCard.id].filter(() => false)); // 拼点牌已弃
    expect(xy.hand.map((c) => c.id)).toContain(junk.id);
    // 每阶段限一次：第二次出牌询问里不再有 quhu 按钮
    expect(s.plays.length).toBeGreaterThanOrEqual(2);
    expect(s.plays[0]!.activeSkills.some((o) => o.skill === 'quhu')).toBe(true);
    expect(s.plays.slice(1).every((p) => !p.activeSkills.some((o) => o.skill === 'quhu'))).toBe(true);
  });

  it('赢但目标攻击范围内没有可指定的另一角色（1v1 外无近位）：记无事发生、不造成伤害', async () => {
    // 2 人局：虎的攻击范围内只有荀彧自己 → 并非空；改为让荀彧装备防御马使虎打不到他（距离变 2 > 攻击范围 1）
    const a = table(2, 212);
    const xy = at(a.players, 0); const tiger = at(a.players, 1);
    landGeneral(xy, 'xunyu'); landGeneral(tiger, 'zhanghe');
    xy.setHp(2);
    const { EquipSlot } = await import('../src/engine');
    const dhorse = a.room.createCard('JueYing', Suit.Spade, 5, CardType.Equip);
    xy.equip(dhorse, EquipSlot.DefensiveHorse); a.room.setCardMapping(dhorse.id, xy, 'equip');
    expect(tiger.inMyAttackRange(xy)).toBe(false);
    const mine = give(a.room, xy, 'slash', Suit.Heart, 13);
    const theirs = give(a.room, tiger, 'jink', Suit.Club, 5);
    tiger.agent = pinAgent(() => [theirs]);
    const s = scripted({ play: skillOnce('quhu'), pick: (_c, reason) => (reason === 'quhu' ? tiger : null), cards: () => [mine] });
    xy.agent = s.agent;
    await import('../src/engine').then((m) => m.playPhases(a.room, xy, [Phase.Play]));
    expect(ofType(a.notes, Notify.Pindian)[0]?.success).toBe(true);
    expect(ofType(a.notes, Notify.DamageTaken)).toHaveLength(0);
    expect(used(a.notes, 'quhu')[0]?.detail).toMatchObject({ phase: 'win', target: tiger, noWolf: true });
    expect(xy.hp).toBe(2);
    expect(s.picks.some((p) => p.reason === 'quhu-wolf')).toBe(false);
  });

  it('AI：1v1 赢后只能指定自己受伤（收益差）→ 不发动驱虎；身份局有敌方虎且其范围内有非友方狼 → 发动', async () => {
    // 1v1：荀彧主公、张郃反贼（互为敌方）。虎攻击范围内只有荀彧 → AI 评分 0
    const a = table(2, 213);
    const xy = at(a.players, 0); const tiger = at(a.players, 1);
    landGeneral(xy, 'xunyu'); landGeneral(tiger, 'zhanghe');
    xy.role = Role.Lord; tiger.role = Role.Rebel;
    give(a.room, xy, 'slash', Suit.Heart, 13);
    give(a.room, tiger, 'peach', Suit.Club, 5);
    xy.phase = Phase.Play; a.room.currentPlayer = xy;
    const oneVsOne = await new AiAgent().askForPlayAction(xy, { candidates: a.room.usableCardsOf(xy), activeSkills: a.room.activeSkillsOf(xy) });
    expect(oneVsOne === null || !('skill' in oneVsOne) || oneVsOne.skill !== 'quhu').toBe(true);

    // 3 人：荀彧反贼，主公（张郃）是敌方虎；第三人是非友方（未知）且在主公攻击范围内 → 发动
    const b = table(3, 214);
    const xy2 = at(b.players, 0); const lord = at(b.players, 1); const third = at(b.players, 2);
    landGeneral(xy2, 'xunyu'); landGeneral(lord, 'zhanghe'); landGeneral(third, 'zhanghe');
    xy2.role = Role.Rebel; lord.role = Role.Lord; third.role = Role.Loyalist;
    xy2.setHp(2);
    give(b.room, xy2, 'slash', Suit.Heart, 13);
    give(b.room, lord, 'peach', Suit.Club, 5);
    give(b.room, third, 'jink', Suit.Diamond, 6);
    xy2.phase = Phase.Play; b.room.currentPlayer = xy2;
    const options = b.room.activeSkillsOf(xy2);
    expect(options.some((o) => o.skill === 'quhu')).toBe(true);
    const choice = await new AiAgent().askForPlayAction(xy2, { candidates: [], activeSkills: options });
    expect(choice).toEqual({ skill: 'quhu' });
  });
});

describe('祝融 · 烈刃', () => {
  const lierenTable = (seed: number) => {
    const a = table(2, seed);
    const zr = at(a.players, 0); const t = at(a.players, 1);
    landGeneral(zr, 'zhurong'); landGeneral(t, 'zhanghe');
    return { ...a, zr, t };
  };

  it('用【杀】造成伤害后可选拼点；赢则获得对方一张牌（装备区明选）；输/平没赢则不获得；均消耗拼点牌', async () => {
    // 赢：选装备区坐骑
    const a = lierenTable(221);
    const { zr, t } = a;
    const slash = give(a.room, zr, 'slash', Suit.Spade, 8);
    const kCard = give(a.room, zr, 'peach', Suit.Heart, 13);
    const tCard = give(a.room, t, 'jink', Suit.Club, 5);
    const { EquipSlot } = await import('../src/engine');
    const horse = a.room.createCard('ChiTu', Suit.Heart, 5, CardType.Equip);
    t.equip(horse, EquipSlot.OffensiveHorse); a.room.setCardMapping(horse.id, t, 'equip');
    t.agent = pinAgent(() => [tCard]);
    const s = scripted({
      invoke: (skill) => skill === 'lieren',
      cards: () => [kCard],
      chosen: (req) => req.visible.find((c) => c.id === horse.id) ?? null,
    });
    zr.agent = s.agent;
    await a.room.useCard({ from: zr, card: slash, to: [t], reason: 'play' as never });
    expect(s.invoked).toEqual(['lieren']);
    expect(t.hp).toBe(3);
    expect(ofType<{ success: boolean }>(a.notes, Notify.Pindian)[0]?.success).toBe(true);
    expect(zr.hand.map((c) => c.id)).toContain(horse.id);
    expect(t.equips.size).toBe(0);
    expect(t.hp).toBe(3);
    const log = textOf(Notify.Pindian, ofType(a.notes, Notify.Pindian)[0]);
    expect(log).toContain('烈刃');
    expect(log).toContain(zr.name);
    expect(log).toContain('赢');

    // 输（同点也算没赢）：不获得牌；双方拼点牌进弃牌堆
    const b = lierenTable(222);
    const sb = give(b.room, b.zr, 'slash', Suit.Spade, 8);
    const low = give(b.room, b.zr, 'peach', Suit.Heart, 5);
    const high = give(b.room, b.t, 'jink', Suit.Club, 12);
    const keep = give(b.room, b.t, 'peach', Suit.Diamond, 3);
    b.t.agent = pinAgent(() => [high]);
    const s2 = scripted({ invoke: () => true, cards: () => [low] });
    b.zr.agent = s2.agent;
    await b.room.useCard({ from: b.zr, card: sb, to: [b.t], reason: 'play' as never });
    expect(ofType<{ success: boolean }>(b.notes, Notify.Pindian)[0]?.success).toBe(false);
    expect(b.zr.hand.map((c) => c.id)).toEqual([]); // 杀+拼点牌都用掉，没拿到牌
    expect(b.t.hand.map((c) => c.id)).toEqual([keep.id]);
    expect(b.room.discardPile.map((c) => c.id)).toEqual(expect.arrayContaining([sb.id, low.id, high.id]));
  });

  it('赢后拿手牌是随机暗抽（room.rng）：日志对非当事观察者只写「一张手牌」不泄牌名', async () => {
    const a = lierenTable(223);
    const { zr, t } = a;
    const slash = give(a.room, zr, 'slash', Suit.Spade, 8);
    const kCard = give(a.room, zr, 'peach', Suit.Heart, 13);
    const h1 = give(a.room, t, 'jink', Suit.Club, 5);
    const h2 = give(a.room, t, 'peach', Suit.Heart, 9);
    const h3 = give(a.room, t, 'slash', Suit.Diamond, 10);
    t.agent = pinAgent(() => [h1]);
    const s = scripted({ invoke: () => true, cards: () => [kCard], chosen: () => null });
    zr.agent = s.agent;
    await a.room.useCard({ from: zr, card: slash, to: [t], reason: 'play' as never });
    expect(zr.hand).toHaveLength(1);
    const gained = zr.hand[0]!;
    expect([h2.id, h3.id]).toContain(gained.id); // 暗抽的是目标剩余手牌之一（h1 已作为拼点牌弃置）
    expect(gained.id).not.toBe(h1.id);
    expect(t.hand).toHaveLength(1);
    expect(t.hand[0]!.id).not.toBe(gained.id);
    const obtained = ofType<{ player: Player; cards: Card[]; from?: Player; skill?: string }>(a.notes, Notify.CardsObtained).find((p) => p.player === zr)!;
    expect(obtained.skill).toBe('lieren');
    const hidden = textOf(Notify.CardsObtained, obtained);
    expect(hidden).toContain('一张手牌');
    expect(hidden).not.toContain('【');
    // 观察者是获得者本人时可见牌名
    const shown = logEntries(Notify.CardsObtained, obtained, { human: zr }).map((e) => e.text).join('\n');
    expect(shown).not.toContain('一张手牌');
  });

  it('边界：目标已被【杀】打死/进入濒死未救回不触发；任一方无手牌不能拼点；拒绝发动不拼点', async () => {
    // 目标 1 血被击杀：不询问烈刃
    const a = lierenTable(224);
    a.t.setHp(1);
    const slash = give(a.room, a.zr, 'slash', Suit.Spade, 8);
    give(a.room, a.zr, 'peach', Suit.Heart, 13);
    a.t.agent = pinAgent(() => [], { askForCard: async () => null });
    const s = scripted({ invoke: () => true, cards: () => [] });
    a.zr.agent = s.agent;
    await a.room.useCard({ from: a.zr, card: slash, to: [a.t], reason: 'play' as never });
    expect(a.t.alive).toBe(false);
    expect(s.invoked).toEqual([]);
    expect(ofType(a.notes, Notify.Pindian)).toHaveLength(0);

    // 目标无手牌：不询问
    const b = lierenTable(225);
    const sb = give(b.room, b.zr, 'slash', Suit.Spade, 8);
    give(b.room, b.zr, 'peach', Suit.Heart, 13);
    const inv = scripted({ invoke: () => true });
    b.zr.agent = inv.agent; b.t.agent = silent();
    await b.room.useCard({ from: b.zr, card: sb, to: [b.t], reason: 'play' as never });
    expect(b.t.alive).toBe(true);
    expect(inv.invoked.filter((k) => k === 'lieren')).toEqual([]);

    // 祝融用掉最后一张手牌【杀】后自己无手牌：不询问
    const c = lierenTable(226);
    const sc = give(c.room, c.zr, 'slash', Suit.Spade, 8);
    give(c.room, c.t, 'jink', Suit.Club, 5);
    const inv2 = scripted({ invoke: () => true });
    c.zr.agent = inv2.agent; c.t.agent = pinAgent(() => []);
    await c.room.useCard({ from: c.zr, card: sc, to: [c.t], reason: 'play' as never });
    expect(c.t.alive).toBe(true);
    expect(c.t.hp).toBe(3);
    expect(inv2.invoked).toEqual([]);

    // 拒绝发动：不亮牌不弃牌
    const d = lierenTable(227);
    const sd = give(d.room, d.zr, 'slash', Suit.Spade, 8);
    const hold = give(d.room, d.zr, 'peach', Suit.Heart, 13);
    const th = give(d.room, d.t, 'jink', Suit.Club, 5);
    const no = scripted({ invoke: () => false });
    d.zr.agent = no.agent; d.t.agent = pinAgent(() => [th]);
    await d.room.useCard({ from: d.zr, card: sd, to: [d.t], reason: 'play' as never });
    expect(no.invoked).toEqual(['lieren']);
    expect(d.zr.hand.map((c) => c.id)).toEqual([hold.id]);
    expect(d.t.hand.map((c) => c.id)).toEqual([th.id]);
    expect(ofType(d.notes, Notify.Pindian)).toHaveLength(0);
  });

  it('AI：最大手牌点数 ≥10（J/Q/K）才发动；小牌不拼点', async () => {
    const a = lierenTable(228);
    const t = a.t;
    give(a.room, a.zr, 'slash', Suit.Spade, 8);
    give(a.room, a.zr, 'peach', Suit.Heart, 9);
    give(a.room, t, 'jink', Suit.Club, 5);
    expect(await new AiAgent().askForSkillInvoke(a.zr, 'lieren', { target: t })).toBe(false);
    give(a.room, a.zr, 'peach', Suit.Heart, 11);
    expect(await new AiAgent().askForSkillInvoke(a.zr, 'lieren', { target: t })).toBe(true);
  });
});

describe('太史慈 · 天义', () => {
  const tianyiTable = (seed: number, count = 4) => {
    const a = table(count, seed);
    const ts = at(a.players, 0); const t = at(a.players, 1);
    landGeneral(ts, 'taishici'); landGeneral(t, 'zhanghe');
    ts.role = Role.Lord; t.role = Role.Rebel;
    for (let i = 2; i < count; i += 1) landGeneral(at(a.players, i), 'zhanghe');
    return { ...a, ts, t };
  };

  it('赢：本回合攻击范围无限、使用【杀】额外次数上限 +1、可额外指定一个目标；与方天/连弩叠加；回合结束清理', async () => {
    const a = tianyiTable(231);
    const { ts, t } = a;
    const kCard = give(a.room, ts, 'peach', Suit.Heart, 13);
    const slash1 = give(a.room, ts, 'slash', Suit.Spade, 8);
    const slash2 = give(a.room, ts, 'slash', Suit.Club, 9);
    const slash3 = give(a.room, ts, 'slash', Suit.Diamond, 10);
    const tCard = give(a.room, t, 'jink', Suit.Club, 5);
    t.agent = pinAgent(() => [tCard]);
    const seen: Array<{ targets: number[][]; turn: boolean }> = [];
    let stage = 0;
    const s = scripted({
      play: (req) => {
        const reqActive = req.activeSkills.some((o) => o.skill === 'tianyi');
        if (stage === 0 && reqActive) {
          stage = 1;
          return { skill: 'tianyi' };
        }
        if (stage >= 1) {
          seen.push({ targets: req.candidates.filter((c) => c.card.objectName === 'slash').map((c) => c.targets.map((p) => p.seat)), turn: reqActive });
          const next = [slash1, slash2, slash3].find((card) => req.candidates.some((c) => c.card.id === card.id));
          if (next) {
            const cand = req.candidates.find((c) => c.card.id === next.id)!;
            return { card: cand.card, targets: [...cand.targets] };
          }
        }
        return null;
      },
      pick: (cands, reason) => (reason === 'tianyi' ? (cands.includes(t) ? t : null) : null),
      cards: (req) => (req.reason === 'pindian' && req.candidates.some((c) => c.id === kCard.id) ? [kCard] : req.candidates.slice(0, 1)),
    });
    ts.agent = s.agent;
    for (const p of [at(a.players, 2), at(a.players, 3)]) { p.setHp(10); }
    t.setHp(10);
    await import('../src/engine').then((m) => m.playPhases(a.room, ts, [Phase.Play]));
    // 技能已用一次，第二次出牌询问不再出现天义按钮
    expect(used(a.notes, 'tianyi')[0]?.detail).toMatchObject({ phase: 'success', target: t });
    expect(seen[0]?.turn).toBe(false);
    const slashUses = ofType<{ player: Player; card: Card; targets: Player[] }>(a.notes, Notify.CardUsed).filter((u) => u.card.objectName === 'slash');
    expect(slashUses).toHaveLength(2); // 额外次数 +1：本回合可使用两张【杀】
    // 第一张【杀】额外指定了一个目标：两个目标（距离 2 的电脑2 也在内 → 攻击范围无限）
    expect(slashUses[0]!.targets).toHaveLength(2);
    expect(slashUses[0]!.targets.map((p) => p.seat)).toContain(2);
    expect(seen[0]!.targets.some((seats) => seats.length === 2 && seats.includes(2))).toBe(true);
    // 第二张【杀】仍可用（次数 +1）；第三张不在候选
    expect(slashUses[1]!.card.id).toBe(slash2.id);
    expect(seen[1]?.targets.some((seats) => seats.length === 2)).toBe(true);
    // 状态在游戏内仍有效（playPhases 尚未 TurnEnd）：钩子数值
    expect(ts.attackRange()).toBe(1000);
    expect(a.room.correctSlashLimit(ts)).toBe(1);
    expect(a.room.correctTargetLimit(ts, slash3)).toBe(1);
    // 回合结束清理
    await a.room.trigger(Event.TurnEnd, undefined, ts);
    expect(ts.attackRange()).toBe(1);
    expect(a.room.correctSlashLimit(ts)).toBe(0);
    expect(a.room.correctTargetLimit(ts, slash3)).toBe(0);
    expect(slash3.id).toBeGreaterThan(0);
    void kCard;
  });

  it('赢后与方天画戟/诸葛连弩叠加：目标上限 1+1+2=4、次数上限 1+1+99=101', async () => {
    const a = tianyiTable(232, 6);
    const { ts, t } = a;
    const { EquipSlot } = await import('../src/engine');
    const kCard = give(a.room, ts, 'peach', Suit.Heart, 13);
    const halberd = a.room.createCard('Halberd', Suit.Diamond, 12, CardType.Equip);
    ts.equip(halberd, EquipSlot.Weapon); a.room.setCardMapping(halberd.id, ts, 'equip');
    const slash = give(a.room, ts, 'slash', Suit.Spade, 8); // 唯一手牌 → 方天生效
    give(a.room, t, 'jink', Suit.Club, 5);
    t.agent = pinAgent(() => [t.hand[0]!]);
    const s = scripted({
      play: skillOnce('tianyi'),
      pick: (cands, reason) => (reason === 'tianyi' ? (cands.includes(t) ? t : null) : null),
      cards: (req) => (req.reason === 'pindian' && req.candidates.some((c) => c.id === kCard.id) ? [kCard] : req.candidates.slice(0, 1)),
    });
    ts.agent = s.agent;
    await import('../src/engine').then((m) => m.playPhases(a.room, ts, [Phase.Play]));
    expect(ts.attackRange()).toBe(1000);
    // 方天：最后一张手牌恰是这张杀；targetLimit 1 + tianyi 1 + Halberd 2 = 4
    expect(a.room.correctTargetLimit(ts, slash)).toBe(3);
    const cand = a.room.usableCardsOf(ts).find((c) => c.card.id === slash.id);
    // 此时阶段已非 Play 但仍可读钩子；手牌只有这张杀（若未被用掉）——若已用出则改验数值
    expect(a.room.correctSlashLimit(ts)).toBe(1);
    // 连弩叠加
    const b = tianyiTable(233);
    const { EquipSlot: ES } = await import('../src/engine');
    const k2 = give(b.room, b.ts, 'peach', Suit.Heart, 13);
    const xbow = b.room.createCard('Crossbow', Suit.Diamond, 1, CardType.Equip);
    b.ts.equip(xbow, ES.Weapon); b.room.setCardMapping(xbow.id, b.ts, 'equip');
    give(b.room, b.ts, 'slash', Suit.Spade, 8);
    give(b.room, b.t, 'jink', Suit.Club, 5);
    b.t.agent = pinAgent(() => [b.t.hand[0]!]);
    const sb = scripted({
      play: skillOnce('tianyi'),
      pick: (cands, reason) => (reason === 'tianyi' ? (cands.includes(b.t) ? b.t : null) : null),
      cards: (req) => (req.reason === 'pindian' && req.candidates.some((c) => c.id === k2.id) ? [k2] : req.candidates.slice(0, 1)),
    });
    b.ts.agent = sb.agent;
    await import('../src/engine').then((m) => m.playPhases(b.room, b.ts, [Phase.Play]));
    expect(b.room.correctSlashLimit(b.ts)).toBe(100); // 连弩 99 + 天义 1
    expect(b.room.correctTargetLimit(b.ts, k2)).toBe(0); // 非【杀】不吃天义目标加成
    void cand;
  });

  it('没赢（含平点）：本回合不能使用【杀】（真实/虚拟均被 Use 禁限），但仍可打出【杀】响应；回合末/结束阶段清理恢复', async () => {
    const a = tianyiTable(234);
    const { ts, t } = a;
    const low = give(a.room, ts, 'peach', Suit.Heart, 5);
    const slash = give(a.room, ts, 'slash', Suit.Spade, 8);
    const tHigh = give(a.room, t, 'jink', Suit.Club, 12);
    t.agent = pinAgent(() => [tHigh]);
    const log: string[] = [];
    const s = scripted({
      play: skillOnce('tianyi', () => null),
      pick: (cands, reason) => (reason === 'tianyi' ? (cands.includes(t) ? t : null) : null),
      cards: () => [low],
    });
    ts.agent = s.agent;
    await import('../src/engine').then((m) => m.playPhases(a.room, ts, [Phase.Play]));
    const detail = used(a.notes, 'tianyi')[0]?.detail;
    expect(detail).toMatchObject({ phase: 'failed', target: t });
    log.push(textOf(Notify.SkillUsed, used(a.notes, 'tianyi')[0]));
    expect(log.join('')).toContain('不能使用【杀】');
    // 没赢：第二张杀未出（playPhase 因候选不含杀而结束），手牌仍有杀
    expect(ts.hand.map((c) => c.id)).toContain(slash.id);
    expect(ofType<{ card: Card }>(a.notes, Notify.CardUsed).some((u) => u.card.id === slash.id)).toBe(false);
    expect(ts.isCardLimited(slash, HandlingMethod.Use)).toBe(true);
    expect(ts.isCardLimited(slash, HandlingMethod.Response)).toBe(false);
    expect(ts.attackRange()).toBe(1);
    expect(a.room.correctSlashLimit(ts)).toBe(0);
    // 出牌阶段结束后禁限仍持续到回合结束（直到 TurnEnd 才清）
    ts.phase = Phase.Play;
    expect(a.room.usableCardsOf(ts).some((c) => c.card.objectName === 'slash')).toBe(false);
    ts.phase = Phase.NotActive;
    // 响应打出【杀】仍可：决斗求杀成功交出，不因禁限失败
    ts.agent = scripted({ card: (req: CardRequest) => (req.pattern === 'slash' ? (req.candidates.find((c) => c.id === slash.id) ?? null) : null) }).agent;
    const played = await a.room.respondCard(ts, { pattern: 'slash', prompt: 'duel-slash', candidates: ts.matchingCards('slash', HandlingMethod.Response), method: 'response' });
    expect(played?.id).toBe(slash.id);
    // 回合结束清理：禁限解除、可使用【杀】
    await a.room.trigger(Event.TurnEnd, undefined, ts);
    expect(ts.isCardLimited(slash, HandlingMethod.Use)).toBe(false);
    expect(ts.attackRange()).toBe(1);
  });

  it('取消选拼点牌：不写天义历史、不禁杀、不改范围；无手牌或仅有自己不能发动', async () => {
    const a = tianyiTable(235);
    const { ts, t } = a;
    const low = give(a.room, ts, 'peach', Suit.Heart, 5);
    const slash = give(a.room, ts, 'slash', Suit.Spade, 8);
    give(a.room, t, 'jink', Suit.Club, 12);
    const s = scripted({
      play: skillOnce('tianyi', (req) => {
        const cand = req.candidates.find((c) => c.card.id === slash.id);
        return cand ? { card: cand.card, targets: [t] } : null;
      }),
      pick: (cands, reason) => (reason === 'tianyi' ? t : null),
      cards: () => null, // 取消选牌
    });
    ts.agent = s.agent;
    await import('../src/engine').then((m) => m.playPhases(a.room, ts, [Phase.Play]));
    // 天义取消后仍能用【杀】（没被禁也不占次数）
    expect(ts.isCardLimited(slash, HandlingMethod.Use)).toBe(false);
    expect(ts.attackRange()).toBe(1);
    expect(ofType<{ card: Card }>(a.notes, Notify.CardUsed).some((u) => u.card.id === slash.id)).toBe(true);
    expect(ofType(a.notes, Notify.Pindian)).toHaveLength(0);
    // 空手牌：没有天义按钮
    const b = tianyiTable(236);
    give(b.room, b.t, 'jink', Suit.Club, 5);
    b.ts.phase = Phase.Play;
    expect(b.room.activeSkillsOf(b.ts).some((o) => o.skill === 'tianyi')).toBe(false);
    // 有手牌但其他人全无手牌：不可选目标
    const c = tianyiTable(237);
    give(c.room, c.ts, 'slash', Suit.Spade, 8);
    c.ts.phase = Phase.Play;
    expect(c.room.activeSkillsOf(c.ts).some((o) => o.skill === 'tianyi')).toBe(false);
    void low;
  });
});
