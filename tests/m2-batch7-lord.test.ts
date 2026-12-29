import { describe, expect, it } from 'vitest';
import { AiAgent } from '../src/ai/ai-agent';
import {
  CardType,
  EquipSlot,
  Event,
  Notify,
  Phase,
  Player,
  Place,
  Role,
  Suit,
  grantGeneralSkills,
  grantLordSkill,
  landGeneral,
} from '../src/engine';
import type { Card, JudgeStruct } from '../src/engine';
import {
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
 * M2 批次 7 · 主公技补全：激将主动使用支、颂威、若愚（黄天见 lord-skills.test.ts 的「黄天」块）。
 * 全部走真实引擎：Room/skills/useCard/judge 与 AiAgent。
 */

const shuLord = (p: Player) => {
  p.role = Role.Lord;
  p.kingdom = 'shu';
  grantLordSkill(p, 'jijiang');
};

describe('激将 · 主动使用支（零张牌虚拟【杀】+ 队友提供链）', () => {
  it('真实【杀】提供：以刘备为使用者走完整 useCard（计次数、伤害来源=刘备、牌进弃牌堆、日志负载完整）', async () => {
    const { room, players, notes } = table(3);
    const [liubei, guanyu, target] = players as [Player, Player, Player];
    shuLord(liubei);
    guanyu.kingdom = 'shu';
    target.kingdom = 'wei';
    const slash = give(room, guanyu, 'slash', Suit.Spade, 7);
    guanyu.agent = scripted({ card: (req) => (req.pattern === 'slash' ? (req.candidates[0] ?? null) : null) }).agent;
    liubei.agent = scripted({ pick: (cands, reason) => (reason === 'jijiang' ? (cands.includes(target) ? target : null) : null) }).agent;
    target.agent = silent();
    liubei.phase = Phase.Play;

    expect(room.activeSkillsOf(liubei).map((option) => option.skill)).toEqual(['jijiang']);
    await room.invokeActiveSkill(liubei, 'jijiang');

    expect(liubei.slashCount()).toBe(1); // 计入刘备的出牌阶段【杀】次数
    expect(liubei.hand).toHaveLength(0); // 零张牌成本
    expect(guanyu.hand).not.toContain(slash);
    expect(room.getCardPlace(slash.id)).toBe(Place.DiscardPile);
    expect(target.hp).toBe(3); // 伤害来源是刘备（无来源加成也照常结算）
    const jijiang = used(notes, 'jijiang');
    expect(jijiang).toHaveLength(1);
    expect(jijiang[0]!.player).toBe(liubei);
    expect(jijiang[0]!.detail).toMatchObject({ mode: 'use', providedBy: guanyu, target, card: slash });
    const cardUsed = ofType<{ player: Player; card: Card; targets: Player[]; subcards?: Card[] }>(notes, Notify.CardUsed);
    expect(cardUsed).toHaveLength(1);
    expect(cardUsed[0]!.player).toBe(liubei);
    expect(cardUsed[0]!.card.viewAsSkill).toBe('jijiang');
    expect(cardUsed[0]!.card.id).toBeLessThan(0);
    expect(cardUsed[0]!.targets.map((t) => t.seat)).toEqual([target.seat]);
    expect(cardUsed[0]!.subcards?.map((c) => c.id)).toEqual([slash.id]);
    // 次数用满：本回合不能再点激将
    expect(room.activeSkillsOf(liubei).some((option) => option.skill === 'jijiang')).toBe(false);
    await expect(room.invokeActiveSkill(liubei, 'jijiang')).rejects.toThrow(/不可发动/);
  });

  it('目标合法性照普通【杀】：距离外的角色不进候选、自己不是候选', async () => {
    const { room, players } = table(5);
    const [liubei, shuAlly, far1, far2, near] = players as [Player, Player, Player, Player, Player];
    shuLord(liubei);
    shuAlly.kingdom = 'shu';
    for (const p of [far1, far2, near]) p.kingdom = 'wei';
    give(room, shuAlly, 'slash');
    let seen: number[] = [];
    liubei.agent = scripted({
      pick: (candidates, reason) => {
        if (reason !== 'jijiang') return null;
        seen = candidates.map((each) => each.seat);
        return candidates.find((each) => each === near) ?? candidates[0] ?? null;
      },
    }).agent;
    shuAlly.agent = scripted({ card: (req) => req.candidates[0] ?? null }).agent;
    near.agent = silent();
    liubei.phase = Phase.Play;
    // 5 人座次：0→1 距离 1，0→2 距离 2，0→3 距离 2，0→4 距离 1；攻击范围 1 只够到 1、4 号位
    await room.invokeActiveSkill(liubei, 'jijiang');
    expect(seen).toEqual([1, 4]);
    expect(near.hp).toBe(3);
    expect(far1.hp).toBe(4);
    expect(far2.hp).toBe(4);
  });

  it('武圣提供：把红色牌当【杀】由刘备使用（providedVia=wusheng、子牌进弃牌堆）', async () => {
    const { room, players, notes } = table(3);
    const [liubei, guanyu, target] = players as [Player, Player, Player];
    shuLord(liubei);
    guanyu.kingdom = 'shu';
    target.kingdom = 'wei';
    grantGeneralSkills(guanyu, ['wusheng']);
    const red = give(room, guanyu, 'jink', Suit.Heart, 2);
    guanyu.agent = scripted({
      invoke: (skill) => skill === 'wusheng',
      discard: (req) => req.candidates.slice(0, 1),
    }).agent;
    liubei.agent = scripted({ pick: (cands, reason) => (reason === 'jijiang' ? (cands.includes(target) ? target : null) : null) }).agent;
    target.agent = silent();
    liubei.phase = Phase.Play;

    await room.invokeActiveSkill(liubei, 'jijiang');

    expect(guanyu.hand).toHaveLength(0);
    expect(room.getCardPlace(red.id)).toBe(Place.DiscardPile);
    expect(target.hp).toBe(3);
    expect(liubei.slashCount()).toBe(1);
    const entry = used(notes, 'jijiang')[0]!;
    expect(entry.detail).toMatchObject({ mode: 'use', providedBy: guanyu, providedVia: 'wusheng' });
    expect((entry.detail.subcards as Card[]).map((c) => c.id)).toEqual([red.id]);
    const cardUsed = ofType<{ card: Card; subcards?: Card[] }>(notes, Notify.CardUsed)[0]!;
    expect(cardUsed.card.viewAsSkill).toBe('jijiang');
    expect(cardUsed.subcards?.map((c) => c.id)).toEqual([red.id]);
  });

  it('龙胆提供：把【闪】当【杀】由刘备使用', async () => {
    const { room, players, notes } = table(3);
    const [liubei, zhaoyun, target] = players as [Player, Player, Player];
    shuLord(liubei);
    zhaoyun.kingdom = 'shu';
    target.kingdom = 'wei';
    grantGeneralSkills(zhaoyun, ['longdan']);
    const jink = give(room, zhaoyun, 'jink', Suit.Diamond, 5);
    zhaoyun.agent = scripted({
      invoke: (skill) => skill === 'longdan',
      discard: (req) => req.candidates.slice(0, 1),
    }).agent;
    liubei.agent = scripted({ pick: (cands, reason) => (reason === 'jijiang' ? (cands.includes(target) ? target : null) : null) }).agent;
    target.agent = silent();
    liubei.phase = Phase.Play;

    await room.invokeActiveSkill(liubei, 'jijiang');

    expect(zhaoyun.hand).toHaveLength(0);
    expect(room.getCardPlace(jink.id)).toBe(Place.DiscardPile);
    expect(target.hp).toBe(3);
    const entry = used(notes, 'jijiang')[0]!;
    expect(entry.detail).toMatchObject({ mode: 'use', providedBy: zhaoyun, providedVia: 'longdan' });
    expect((entry.detail.subcards as Card[]).map((c) => c.id)).toEqual([jink.id]);
  });

  it('丈八蛇矛提供：两张手牌当【杀】由刘备使用，两张子牌一起进弃牌堆', async () => {
    const { room, players, notes } = table(3);
    const [liubei, holder, target] = players as [Player, Player, Player];
    shuLord(liubei);
    holder.kingdom = 'shu';
    target.kingdom = 'wei';
    wear(room, holder, 'Spear', EquipSlot.Weapon, Suit.Club, 12);
    const a = give(room, holder, 'jink', Suit.Club, 3);
    const b = give(room, holder, 'peach', Suit.Club, 4);
    holder.agent = scripted({
      invoke: (skill) => skill === 'Spear',
      discard: (req) => req.candidates.slice(0, 2),
    }).agent;
    liubei.agent = scripted({ pick: (cands, reason) => (reason === 'jijiang' ? (cands.includes(target) ? target : null) : null) }).agent;
    target.agent = silent();
    liubei.phase = Phase.Play;

    await room.invokeActiveSkill(liubei, 'jijiang');

    expect(holder.hand).toHaveLength(0);
    expect(holder.equips.get(EquipSlot.Weapon)?.objectName).toBe('Spear'); // 武器本身保留
    expect(room.getCardPlace(a.id)).toBe(Place.DiscardPile);
    expect(room.getCardPlace(b.id)).toBe(Place.DiscardPile);
    expect(target.hp).toBe(3);
    const entry = used(notes, 'jijiang')[0]!;
    expect(entry.detail).toMatchObject({ mode: 'use', providedBy: holder, providedVia: 'Spear' });
    expect((entry.detail.subcards as Card[]).map((c) => c.id).sort()).toEqual([a.id, b.id].sort());
    const cardUsed = ofType<{ subcards?: Card[] }>(notes, Notify.CardUsed)[0]!;
    expect(cardUsed.subcards?.map((c) => c.id).sort()).toEqual([a.id, b.id].sort());
  });

  it('无提供：本次不发动、不扣牌不计次、写日志；引擎不写全局失败冷却（G3-02）——蜀臣同 Play 获得【杀】后可再次激将成功', async () => {
    const { room, players, notes } = table(3);
    const [liubei, guanyu, target] = players as [Player, Player, Player];
    shuLord(liubei);
    guanyu.kingdom = 'shu';
    target.kingdom = 'wei';
    const slash = give(room, guanyu, 'slash', Suit.Spade, 7);
    guanyu.agent = scripted({ card: () => null }).agent; // 队友这次拒绝
    liubei.agent = scripted({ pick: (cands, reason) => (reason === 'jijiang' ? (cands.includes(target) ? target : null) : null) }).agent;
    target.agent = silent();
    liubei.phase = Phase.Play;

    await room.invokeActiveSkill(liubei, 'jijiang');

    expect(liubei.slashCount()).toBe(0);
    expect(liubei.usedTimes('slash')).toBe(0);
    expect(guanyu.hand).toContain(slash);
    expect(target.hp).toBe(4);
    expect(ofType(notes, Notify.CardUsed)).toHaveLength(0);
    const entry = used(notes, 'jijiang')[0]!;
    expect(entry.detail).toMatchObject({ mode: 'use', provided: false, target });
    // Chibi 无失败冷却：按钮仍在，同一出牌阶段可以再次发动
    expect(liubei.hasUsed('jijiang-failed')).toBe(false);
    expect(room.activeSkillsOf(liubei).some((option) => option.skill === 'jijiang')).toBe(true);
    // 中途蜀臣改为愿意提供【杀】→ 人类再次激将成功
    guanyu.agent = scripted({ card: (req) => (req.pattern === 'slash' ? (req.candidates.find((c) => c.id === slash.id) ?? null) : null) }).agent;
    await room.invokeActiveSkill(liubei, 'jijiang');
    expect(liubei.slashCount()).toBe(1);
    expect(guanyu.hand).not.toContain(slash);
    expect(target.hp).toBe(3);
    expect(used(notes, 'jijiang')).toHaveLength(2);
    expect(used(notes, 'jijiang')[1]!.detail).toMatchObject({ mode: 'use', providedBy: guanyu, target, card: slash });
  });

  it('队友不是同势力/没有可提供的【杀】时不出按钮；记过【杀】次数后也不出按钮', async () => {
    const { room, players } = table(3);
    const [liubei, other, target] = players as [Player, Player, Player];
    shuLord(liubei);
    other.kingdom = 'wei';
    const slash = give(room, other, 'slash', Suit.Spade, 7);
    liubei.phase = Phase.Play;
    expect(room.activeSkillsOf(liubei).some((option) => option.skill === 'jijiang')).toBe(false);

    other.kingdom = 'shu';
    expect(room.activeSkillsOf(liubei).some((option) => option.skill === 'jijiang')).toBe(true);
    void slash;
    void target;

    // 本回合已用过一张【杀】：次数已满，激将不再可用
    liubei.addHistory('slash');
    expect(liubei.slashCount()).toBe(1);
    expect(room.activeSkillsOf(liubei).some((option) => option.skill === 'jijiang')).toBe(false);
  });

  it('AI 不资敌：敌方蜀势力 AI 拒绝提供；敌方刘备 AI 也不点激将空按钮', async () => {
    const { room, players, notes } = table(2);
    const [liubei, rebel] = players as [Player, Player];
    liubei.role = Role.Lord;
    liubei.kingdom = 'shu';
    rebel.role = Role.Rebel;
    rebel.kingdom = 'shu';
    grantLordSkill(liubei, 'jijiang');
    const slash = give(room, rebel, 'slash', Suit.Spade, 7);
    liubei.phase = Phase.Play;

    const options = room.activeSkillsOf(liubei);
    expect(options.some((option) => option.skill === 'jijiang')).toBe(true);
    const action = await new AiAgent().askForPlayAction(liubei, {
      candidates: room.usableCardsOf(liubei),
      activeSkills: options,
    });
    expect(action).toBeNull(); // AI 评分：唯一可能的提供者是敌方，不会点

    await room.invokeActiveSkill(liubei, 'jijiang');
    expect(rebel.hand).toContain(slash);
    expect(liubei.slashCount()).toBe(0);
    expect(used(notes, 'jijiang')[0]!.detail).toMatchObject({ mode: 'use', provided: false });
  });

  it('队友是真人/脚本 AI 时，主动选择提供真实【杀】（AI 忠臣会提供，且以刘备为伤害来源）', async () => {
    const { room, players } = table(3);
    const [liubei, ally, target] = players as [Player, Player, Player];
    liubei.role = Role.Lord;
    liubei.kingdom = 'shu';
    ally.role = Role.Loyalist;
    ally.kingdom = 'shu';
    target.role = Role.Rebel;
    target.kingdom = 'wei';
    grantLordSkill(liubei, 'jijiang');
    const slash = give(room, ally, 'slash', Suit.Spade, 7);
    target.agent = silent();
    liubei.phase = Phase.Play;

    // AI 刘备：识别到忠臣队友可提供 → 选中激将（{skill:'jijiang'}）
    const action = await new AiAgent().askForPlayAction(liubei, {
      candidates: room.usableCardsOf(liubei),
      activeSkills: room.activeSkillsOf(liubei),
    });
    expect(action).toEqual({ skill: 'jijiang' });
    liubei.agent = scripted({ pick: (cands, reason) => (reason === 'jijiang' ? (cands.includes(target) ? target : null) : null) }).agent;
    await room.invokeActiveSkill(liubei, 'jijiang');
    expect(ally.hand).not.toContain(slash);
    expect(target.hp).toBe(3);
  });
});

describe('若愚（刘禅 · 主公技 + 觉醒技）', () => {
  const awake = async (liushan: Player, room: import('../src/engine').Room) => {
    liushan.phase = Phase.Start;
    await room.trigger(Event.PhaseStart, undefined, liushan);
  };

  it('体力并列最少也觉醒：强制不问、上限+1、回复1、永久获得激将，且觉醒后激将可主动使用', async () => {
    const { room, players, notes } = table(3);
    const [liushan, a, b] = players as [Player, Player, Player];
    liushan.role = Role.Lord;
    landGeneral(liushan, 'liushan');
    expect(liushan.hasSkill('ruoyu')).toBe(true);
    expect(liushan.maxHp).toBe(4); // 3 + 主公 +1
    liushan.setHp(2);
    a.setHp(2); // 并列最少
    b.setHp(4);
    const invoked: string[] = [];
    liushan.agent = scripted({
      invoke: (skill) => {
        invoked.push(skill);
        return false;
      },
    }).agent;

    await awake(liushan, room);

    expect(invoked).toEqual([]); // 强制：一次「是否发动」都不问
    expect(liushan.maxHp).toBe(5);
    expect(liushan.hp).toBe(3);
    expect(liushan.hasSkill('jijiang')).toBe(true);
    expect(liushan.hasSkill('ruoyu')).toBe(true);
    const entry = used(notes, 'ruoyu')[0]!;
    expect(entry.player).toBe(liushan);
    expect(entry.detail).toMatchObject({
      maxHpBefore: 4, maxHpAfter: 5, hpBefore: 2, hpAfter: 3, gainedSkill: 'jijiang',
    });

    // 觉醒所得【激将】主动支可正常发动（蜀势力持有者=刘禅，同胞队友提供【杀】）
    a.kingdom = 'shu';
    b.kingdom = 'wei';
    const slash = give(room, a, 'slash', Suit.Spade, 9);
    a.agent = scripted({ card: (req) => (req.pattern === 'slash' ? (req.candidates[0] ?? null) : null) }).agent;
    b.agent = silent();
    liushan.phase = Phase.Play;
    expect(room.activeSkillsOf(liushan).map((option) => option.skill)).toContain('jijiang');
    liushan.agent = scripted({ pick: (cands, reason) => (reason === 'jijiang' ? (cands.includes(b) ? b : null) : null) }).agent;
    await room.invokeActiveSkill(liushan, 'jijiang');
    expect(a.hand).not.toContain(slash);
    expect(b.hp).toBe(3);
    expect(liushan.slashCount()).toBe(1);
    expect(used(notes, 'jijiang').some((u) => u.player === liushan && u.detail.mode === 'use')).toBe(true);
  });

  it('不符合条件不觉醒（有别人体力更低），也不获得激将', async () => {
    const { room, players, notes } = table(3);
    const [liushan, a, b] = players as [Player, Player, Player];
    liushan.role = Role.Lord;
    landGeneral(liushan, 'liushan');
    liushan.setHp(3); // 上限 4，已受伤
    a.setHp(2);
    b.setHp(4);
    await awake(liushan, room);
    expect(liushan.maxHp).toBe(4);
    expect(liushan.hp).toBe(3);
    expect(liushan.hasSkill('jijiang')).toBe(false);
    expect(used(notes, 'ruoyu')).toHaveLength(0);
  });

  it('每局仅一次：觉醒后再满足条件（甚至更残血）也不重复加点上上限/回血', async () => {
    const { room, players, notes } = table(3);
    const [liushan, a, b] = players as [Player, Player, Player];
    liushan.role = Role.Lord;
    landGeneral(liushan, 'liushan');
    liushan.setHp(2);
    a.setHp(2);
    b.setHp(4);
    await awake(liushan, room);
    expect(used(notes, 'ruoyu')).toHaveLength(1);
    expect(liushan.maxHp).toBe(5);
    expect(liushan.hp).toBe(3);

    liushan.setHp(1);
    a.setHp(1);
    await awake(liushan, room);
    expect(used(notes, 'ruoyu')).toHaveLength(1);
    expect(liushan.maxHp).toBe(5);
    expect(liushan.hp).toBe(1); // 没有第二次回复
    expect(liushan.skills.filter((skill) => skill.name === 'jijiang')).toHaveLength(1);
  });

  it('仅主公刘禅拥有：非主公不觉醒、没有若愚/激将；阵亡的刘禅也不觉醒', async () => {
    const { room, players, notes } = table(2);
    const [liushan, other] = players as [Player, Player];
    liushan.role = Role.Rebel;
    landGeneral(liushan, 'liushan');
    expect(liushan.hasSkill('ruoyu')).toBe(false);
    expect(liushan.hasSkill('fangquan')).toBe(true); // 一般技能不看身份
    liushan.setHp(1);
    other.setHp(4);
    await awake(liushan, room);
    expect(liushan.maxHp).toBe(3);
    expect(liushan.hp).toBe(1);
    expect(liushan.hasSkill('jijiang')).toBe(false);
    expect(used(notes, 'ruoyu')).toHaveLength(0);

    const dead = table(3);
    const [lord, , b] = dead.players as [Player, Player, Player];
    lord.role = Role.Lord;
    landGeneral(lord, 'liushan');
    lord.setHp(1);
    b.setHp(4);
    lord.alive = false;
    await awake(lord, dead.room);
    expect(lord.maxHp).toBe(4);
    expect(lord.hasSkill('jijiang')).toBe(false);
    expect(used(dead.notes, 'ruoyu')).toHaveLength(0);
  });
});

describe('颂威（曹丕 · 主公技）', () => {
  const build = () => {
    const t = table(3);
    const [caopi, wei, other] = t.players as [Player, Player, Player];
    caopi.role = Role.Lord;
    landGeneral(caopi, 'caopi');
    wei.kingdom = 'wei';
    other.kingdom = 'shu';
    return { ...t, caopi, wei, other };
  };

  it('其他魏势力角色判定为黑桃且生效后：由判定者选择发动，令曹丕摸一张牌', async () => {
    const { room, notes, caopi, wei } = build();
    const judgeCard = room.createCard('slash', Suit.Spade, 7, CardType.Basic);
    const drawn = room.createCard('jink', Suit.Heart, 2, CardType.Basic);
    room.setDrawPile([judgeCard, drawn]);
    wei.agent = scripted({ invoke: (skill) => skill === 'songwei' }).agent;
    const judging: JudgeStruct = { who: wei, pattern: '.', good: true, reason: 'test' };
    await room.judge(judging);

    expect(judging.card).toBe(judgeCard);
    expect(caopi.hand).toContain(drawn);
    expect(caopi.hand).toHaveLength(1);
    const usedSw = used(notes, 'songwei');
    expect(usedSw).toHaveLength(1);
    expect(usedSw[0]!.player).toBe(wei);
    expect(usedSw[0]!.detail).toMatchObject({ target: caopi, card: judgeCard });
  });

  it('梅花也是黑色：同样可发动令曹丕摸牌', async () => {
    const { room, caopi, wei } = build();
    const judgeCard = room.createCard('slash', Suit.Club, 8, CardType.Basic);
    const drawn = room.createCard('slash', Suit.Diamond, 3, CardType.Basic);
    room.setDrawPile([judgeCard, drawn]);
    wei.agent = scripted({ invoke: (skill) => skill === 'songwei' }).agent;
    await room.judge({ who: wei, pattern: '.', good: true, reason: 'test' });
    expect(caopi.hand).toContain(drawn);
  });

  it('红色判定（红桃/方块）不触发；判定者拒绝也不摸牌', async () => {
    for (const suit of [Suit.Heart, Suit.Diamond]) {
      const { room, notes, caopi, wei } = build();
      room.setDrawPile([room.createCard('slash', suit, 7, CardType.Basic), room.createCard('jink', Suit.Heart, 2, CardType.Basic)]);
      const invoked: string[] = [];
      wei.agent = scripted({ invoke: (skill) => { invoked.push(skill); return true; } }).agent;
      await room.judge({ who: wei, pattern: '.', good: true, reason: 'test' });
      expect(invoked).not.toContain('songwei');
      expect(caopi.hand).toHaveLength(0);
      expect(used(notes, 'songwei')).toHaveLength(0);
    }
    // 黑判但判定者选择不发动
    const t = build();
    t.room.setDrawPile([t.room.createCard('slash', Suit.Spade, 7, CardType.Basic), t.room.createCard('jink', Suit.Heart, 2, CardType.Basic)]);
    t.wei.agent = scripted({ invoke: () => false }).agent;
    await t.room.judge({ who: t.wei, pattern: '.', good: true, reason: 'test' });
    expect(t.caopi.hand).toHaveLength(0);
    expect(used(t.notes, 'songwei')).toHaveLength(0);
  });

  it('非魏势力角色不触发；曹丕自己的判定不触发（「其他」魏势力角色限定）', async () => {
    const t = build();
    t.wei.kingdom = 'shu';
    t.room.setDrawPile([t.room.createCard('slash', Suit.Spade, 7, CardType.Basic), t.room.createCard('jink', Suit.Heart, 2, CardType.Basic)]);
    const invoked: string[] = [];
    t.wei.agent = scripted({ invoke: (skill) => { invoked.push(skill); return true; } }).agent;
    await t.room.judge({ who: t.wei, pattern: '.', good: true, reason: 'test' });
    expect(invoked).not.toContain('songwei');
    expect(t.caopi.hand).toHaveLength(0);

    const self = build();
    self.room.setDrawPile([self.room.createCard('slash', Suit.Spade, 7, CardType.Basic), self.room.createCard('jink', Suit.Heart, 2, CardType.Basic)]);
    self.caopi.agent = scripted({ invoke: () => true }).agent;
    await self.room.judge({ who: self.caopi, pattern: '.', good: true, reason: 'test' });
    expect(self.caopi.hand).toHaveLength(0);
    expect(used(self.notes, 'songwei')).toHaveLength(0);
  });

  it('曹丕不是主公不授予颂威：其他魏角色黑判也摸不到牌；数据里一般技能仍在', async () => {
    const { room, notes, caopi, wei } = build();
    caopi.role = Role.Rebel;
    caopi.removeAllSkills();
    landGeneral(caopi, 'caopi');
    expect(caopi.isLord).toBe(false);
    expect(caopi.hasSkill('songwei')).toBe(false);
    expect(caopi.hasSkill('xingshang')).toBe(true);
    expect(caopi.hasSkill('fangzhu')).toBe(true);
    room.setDrawPile([room.createCard('slash', Suit.Spade, 7, CardType.Basic), room.createCard('jink', Suit.Heart, 2, CardType.Basic)]);
    wei.agent = scripted({ invoke: () => true }).agent;
    await room.judge({ who: wei, pattern: '.', good: true, reason: 'test' });
    expect(caopi.hand).toHaveLength(0);
    expect(used(notes, 'songwei')).toHaveLength(0);
  });

  it('改判后按最终颜色：黑→红不触发；红→黑触发并摸牌', async () => {
    // 黑桃被鬼才改成红桃：最终红色，不触发
    {
      const { room, notes, caopi, wei } = build();
      grantGeneralSkills(wei, ['guicai']);
      give(room, wei, 'jink', Suit.Heart, 3);
      room.setDrawPile([room.createCard('slash', Suit.Spade, 7, CardType.Basic), room.createCard('peach', Suit.Heart, 4, CardType.Basic)]);
      const invoked: string[] = [];
      wei.agent = scripted({
        invoke: (skill) => { invoked.push(skill); return true; },
        card: (req) => req.candidates[0] ?? null,
      }).agent;
      const judging: JudgeStruct = { who: wei, pattern: '.', good: true, reason: 'test' };
      await room.judge(judging);
      expect(judging.card?.suit).toBe(Suit.Heart);
      expect(invoked).toContain('guicai');
      expect(invoked).not.toContain('songwei');
      expect(caopi.hand).toHaveLength(0);
      expect(used(notes, 'songwei')).toHaveLength(0);
    }
    // 红桃被鬼才改成黑桃：最终黑色，触发颂威
    {
      const { room, notes, caopi, wei } = build();
      grantGeneralSkills(wei, ['guicai']);
      give(room, wei, 'slash', Suit.Spade, 9);
      const drawn = room.createCard('jink', Suit.Diamond, 6, CardType.Basic);
      room.setDrawPile([room.createCard('slash', Suit.Heart, 7, CardType.Basic), drawn]);
      wei.agent = scripted({
        invoke: (skill) => skill === 'guicai' || skill === 'songwei',
        card: (req) => req.candidates[0] ?? null,
      }).agent;
      const judging: JudgeStruct = { who: wei, pattern: '.', good: true, reason: 'test' };
      await room.judge(judging);
      expect(judging.card?.suit).toBe(Suit.Spade);
      expect(used(notes, 'songwei')).toHaveLength(1);
      expect(caopi.hand).toContain(drawn);
    }
  });

  it('红颜有效花色：小乔（魏造景）的黑桃判定视为红桃不触发；梅花仍黑触发', async () => {
    const { room, notes, caopi, wei, other } = build();
    void other;
    wei.kingdom = 'wei';
    grantGeneralSkills(wei, ['hongyan']);
    room.setDrawPile([room.createCard('slash', Suit.Spade, 7, CardType.Basic), room.createCard('peach', Suit.Heart, 4, CardType.Basic)]);
    const invoked: string[] = [];
    wei.agent = scripted({ invoke: (skill) => { invoked.push(skill); return true; } }).agent;
    const first = { who: wei, pattern: '.', good: true, reason: 'test' };
    await room.judge(first);
    expect(invoked).not.toContain('songwei');
    expect(caopi.hand).toHaveLength(0);

    const drawn = room.createCard('jink', Suit.Club, 6, CardType.Basic);
    room.setDrawPile([room.createCard('slash', Suit.Club, 8, CardType.Basic), drawn]);
    await room.judge({ who: wei, pattern: '.', good: true, reason: 'test' });
    expect(invoked).toContain('songwei');
    expect(used(notes, 'songwei')).toHaveLength(1);
    expect(caopi.hand).toContain(drawn);
  });

  it('AI：友方（忠臣）魏势力角色对主公曹丕发动颂威；敌方魏势力反贼拒绝、不资敌', async () => {
    // 忠臣：AI 令主公摸牌
    {
      const { room, notes, caopi, wei } = build();
      wei.role = Role.Loyalist;
      const drawn = room.createCard('jink', Suit.Heart, 5, CardType.Basic);
      room.setDrawPile([room.createCard('slash', Suit.Spade, 6, CardType.Basic), drawn]);
      await room.judge({ who: wei, pattern: '.', good: true, reason: 'test' });
      expect(caopi.hand).toContain(drawn);
      expect(used(notes, 'songwei')).toHaveLength(1);
    }
    // 反贼：AI 拒绝
    {
      const { room, notes, caopi, wei } = build();
      wei.role = Role.Rebel;
      const drawn = room.createCard('jink', Suit.Heart, 5, CardType.Basic);
      room.setDrawPile([room.createCard('slash', Suit.Spade, 6, CardType.Basic), drawn]);
      await room.judge({ who: wei, pattern: '.', good: true, reason: 'test' });
      expect(caopi.hand).toHaveLength(0);
      expect(used(notes, 'songwei')).toHaveLength(0);
      expect(ofType(notes, Notify.SkillDeclined).some((p) => (p as { skill?: string }).skill === 'songwei')).toBe(true);
    }
  });
});

// 供其他批次 7 测试复用的小工具（避免重复造表）
export { stack };
