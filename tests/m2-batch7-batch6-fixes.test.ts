import { describe, expect, it } from 'vitest';
import { AiAgent } from '../src/ai/ai-agent';
import {
  CardType,
  DamageNature,
  EquipSlot,
  HandlingMethod,
  Notify,
  Phase,
  Player,
  Role,
  Room,
  Suit,
  grantGeneralSkills,
  landGeneral,
  playPhases,
} from '../src/engine';
import type { Card } from '../src/engine';
import { HumanAgent, forcedFallback } from '../src/web/human-agent';
import { logEntries } from '../src/web/log';
import { askText } from '../src/web/request';
import { cancelEnabledFor } from '../src/web/selection';
import {
  give,
  ofType,
  scripted,
  silent,
  skillOnce,
  table,
  used,
  wear,
} from './m2-batch6-helpers';

/**
 * 批次 7 期间插入的批次 6 复验修复回归（phase33 B1/B2/W）：
 *  - B1-F1 天义失败「不能使用【杀】」与借刀/青龙被迫用杀窗口一致（武圣/龙胆转化 + 丈八）
 *  - B2    天香 AI 成本/收益（不烧桃/无中/装备换小额非致命伤害）、0 点伤害不询问、无牌来源日志
 *  - W      forced 选牌取消钮禁用 + 明确提示 + 托管按最优顺序自动选牌
 */

describe('B1-F1 天义失败后的禁【杀】同样挡住 ViewAs 虚拟【杀】候选', () => {
  /** 让太史慈喝下「天义没赢」：低点桃拼点、目标只有一张 K；返回仍在手里的红牌。 */
  const failTianyi = async (seed: number, withWusheng: boolean) => {
    const a = table(4, seed);
    const [ts, t, user, victim] = a.players as [Player, Player, Player, Player];
    landGeneral(ts, 'taishici'); // 天义
    if (withWusheng) grantGeneralSkills(ts, ['wusheng']);
    landGeneral(t, 'zhanghe');
    ts.role = Role.Lord;
    t.role = Role.Rebel;
    const low = give(a.room, ts, 'peach', Suit.Heart, 5);
    give(a.room, t, 'jink', Suit.Club, 12);
    ts.agent = scripted({
      play: skillOnce('tianyi', () => null),
      pick: (cands, reason) => (reason === 'tianyi' ? (cands.includes(t) ? t : null) : null),
      cards: (req) => (req.reason === 'pindian' ? [low] : req.candidates.slice(0, req.min)),
    }).agent;
    await playPhases(a.room, ts, [Phase.Play]);
    expect(used(a.notes, 'tianyi')[0]?.detail).toMatchObject({ phase: 'failed' });
    return { ...a, ts, t, user, victim };
  };

  it('武圣+天义失败+借刀杀人：虚拟【杀】不进候选、不抛错，杀手交武器', async () => {
    const { room, notes, ts, user, victim } = await failTianyi(234, true);
    const blade = wear(room, ts, 'Blade', EquipSlot.Weapon, Suit.Club, 5);
    const red = give(room, ts, 'jink', Suit.Heart, 2); // 仅剩红色【闪】→ 武圣本可转成【杀】
    // 禁限生效中：真实候选与转化候选都为空
    const probe = room.createVirtualCard('slash', CardType.Basic, []);
    expect(ts.isCardLimited(probe, HandlingMethod.Use)).toBe(true);
    expect(ts.matchingCards('slash', HandlingMethod.Use)).toEqual([]);
    expect(room.useCandidatesFor(ts, 'slash')).toEqual([]);

    // 借刀杀人走真实 useCard：若候选里还混进武圣虚拟杀，会被「有候选就选第一张」的 Agent 选中并抛错
    ts.agent = scripted({
      play: (req) => (req.candidates.length ? { card: req.candidates[0]!.card, targets: [...req.candidates[0]!.targets] } : null),
    }).agent;
    victim.agent = silent();
    const collateral = give(room, user, 'collateral', Suit.Diamond, 12, CardType.Trick);
    await expect(room.useCard({ from: user, card: collateral, to: [ts, victim] })).resolves.toBeUndefined();
    // 没有出杀：武器照交；红【闪】仍在手里
    expect(room.getCardOwner(blade.id)).toBe(user);
    expect(ts.equips.get(EquipSlot.Weapon)).toBeUndefined();
    expect(ts.hand).toContain(red);
    expect(ofType<{ card: Card }>(notes, Notify.CardUsed).some((u) => u.card.objectName === 'slash')).toBe(false);
  });

  it('丈八蛇矛+天义失败+借刀杀人：两张手牌不再产出虚拟【杀】候选、不抛错，武器交出', async () => {
    const a = table(4, 235);
    const [ts, t, user, victim] = a.players as [Player, Player, Player, Player];
    landGeneral(ts, 'taishici');
    landGeneral(t, 'zhanghe');
    ts.role = Role.Lord;
    t.role = Role.Rebel;
    const spear = wear(a.room, ts, 'Spear', EquipSlot.Weapon, Suit.Club, 12);
    const low = give(a.room, ts, 'peach', Suit.Heart, 5);
    const h1 = give(a.room, ts, 'jink', Suit.Club, 3);
    const h2 = give(a.room, ts, 'jink', Suit.Heart, 4);
    give(a.room, t, 'jink', Suit.Club, 13);
    ts.agent = scripted({
      play: skillOnce('tianyi', () => null),
      pick: (cands, reason) => (reason === 'tianyi' ? (cands.includes(t) ? t : null) : null),
      cards: (req) => (req.reason === 'pindian' ? [low] : req.candidates.slice(0, req.min)),
    }).agent;
    await playPhases(a.room, ts, [Phase.Play]);
    expect(used(a.notes, 'tianyi')[0]?.detail).toMatchObject({ phase: 'failed' });
    expect(ts.hand.map((c) => c.id).sort()).toEqual([h1.id, h2.id].sort()); // 仍有两张手牌 + 丈八
    expect(a.room.useCandidatesFor(ts, 'slash')).toEqual([]); // 丈八的虚拟【杀】被 Use 禁限挡下

    ts.agent = scripted({
      play: (req) => (req.candidates.length ? { card: req.candidates[0]!.card, targets: [...req.candidates[0]!.targets] } : null),
    }).agent;
    victim.agent = silent();
    const collateral = give(a.room, user, 'collateral', Suit.Diamond, 12, CardType.Trick);
    await expect(a.room.useCard({ from: user, card: collateral, to: [ts, victim] })).resolves.toBeUndefined();
    expect(a.room.getCardOwner(spear.id)).toBe(user);
    expect(ts.equips.get(EquipSlot.Weapon)).toBeUndefined();
    expect(ofType<{ card: Card }>(a.notes, Notify.CardUsed).some((u) => u.card.objectName === 'slash')).toBe(false);
  });
});

describe('B2 天香：0 点伤害守卫、无牌来源日志、AI 成本/收益', () => {
  const txRoom = (seed = 321) => {
    const a = table(3, seed);
    const [xq, lord, other] = a.players as [Player, Player, Player];
    landGeneral(xq, 'xiaoqiao'); // hongyan + tianxiang
    xq.role = Role.Rebel;
    lord.role = Role.Lord;
    other.role = Role.Loyalist;
    return { ...a, xq, lord, other };
  };

  it('0 点伤害不询问、不弃红桃牌（damage>0 守卫）', async () => {
    const { room, notes, xq, lord } = txRoom(321);
    const heart = give(room, xq, 'jink', Suit.Heart, 2);
    const invoked: string[] = [];
    xq.agent = scripted({ invoke: (skill) => { invoked.push(skill); return true; } }).agent;
    await room.damage({ from: lord, to: xq, damage: 0, nature: DamageNature.Normal, chain: false });
    expect(invoked).not.toContain('tianxiang');
    expect(xq.hand).toContain(heart);
    expect(xq.hp).toBe(3);
    expect(used(notes, 'tianxiang')).toHaveLength(0);
  });

  it('无牌来源日志不再多「的」：有来源无牌 / 无来源无牌 / 无来源有牌三组', () => {
    const { room, xq, lord, other } = txRoom(322);
    const heart = give(room, xq, 'jink', Suit.Heart, 2);
    const textOf = (detail: Record<string, unknown>) =>
      logEntries(Notify.SkillUsed, { player: xq, skill: 'tianxiang', detail: { card: heart, target: other, amount: 1, nature: 'normal', ...detail } })[0]!.text;
    const withSourceNoCard = textOf({ source: lord });
    expect(withSourceNoCard).toContain(`将${lord.name}造成的 1 点伤害转移给 ${other.name}`);
    expect(withSourceNoCard).not.toContain(`${lord.name} 的造成`);
    const noSourceNoCard = textOf({});
    expect(noSourceNoCard).toContain('将无来源造成的 1 点伤害转移给');
    const lightning = room.createCard('lightning', Suit.Spade, 1, CardType.Trick);
    const noSourceWithCard = textOf({ sourceCard: lightning, amount: 2, nature: 'thunder' });
    expect(noSourceWithCard).toContain('将【闪电】♠A造成的 2 点伤害转移给');
  });

  it('AI：满血仅持♥桃被 1 点伤害不发动、不烧桃；♥无中+♥杀只弃杀；♥手牌装备+♥闪只弃闪', async () => {
    const agent = new AiAgent();
    // 满血仅♥桃：拒绝发动（非致命小额伤害）
    {
      const { room, xq, lord } = txRoom(323);
      const peach = give(room, xq, 'peach', Suit.Heart, 8);
      expect(await agent.askForSkillInvoke(xq, 'tianxiang', { amount: 1, source: lord })).toBe(false);
      // 若因濒死/高伤害已决定发动，成本排序仍把桃放最后（此处只有桃，需用桃）
      expect((await agent.askForCards(xq, { reason: 'tianxiang', candidates: [peach], min: 1, max: 1, purpose: 'cost' }))?.map((c) => c.id)).toEqual([peach.id]);
    }
    // ♥无中生有 + ♥杀：发动；弃杀保留无中
    {
      const { room, xq, lord } = txRoom(324);
      const ex = give(room, xq, 'ex_nihilo', Suit.Heart, 7, CardType.Trick);
      const slash = give(room, xq, 'slash', Suit.Heart, 8);
      expect(await agent.askForSkillInvoke(xq, 'tianxiang', { amount: 1, source: lord })).toBe(true);
      const picked = await agent.askForCards(xq, { reason: 'tianxiang', candidates: [ex, slash], min: 1, max: 1, purpose: 'cost' });
      expect(picked?.map((c) => c.id)).toEqual([slash.id]);
    }
    // ♥手牌装备 + ♥闪：发动；弃闪保留装备
    {
      const { room, xq, lord } = txRoom(325);
      const equip = give(room, xq, 'Crossbow', Suit.Heart, 1, CardType.Equip);
      const jink = give(room, xq, 'jink', Suit.Heart, 2);
      expect(await agent.askForSkillInvoke(xq, 'tianxiang', { amount: 1, source: lord })).toBe(true);
      const picked = await agent.askForCards(xq, { reason: 'tianxiang', candidates: [equip, jink], min: 1, max: 1, purpose: 'cost' });
      expect(picked?.map((c) => c.id)).toEqual([jink.id]);
    }
    // 非致命 1 点且只有正收益锦囊/装备：宁可自己受伤也不烧
    {
      const { room, xq, lord } = txRoom(326);
      const ex = give(room, xq, 'ex_nihilo', Suit.Heart, 7, CardType.Trick);
      expect(await agent.askForSkillInvoke(xq, 'tianxiang', { amount: 1, source: lord })).toBe(false);
      const equip = give(room, xq, 'Crossbow', Suit.Heart, 1, CardType.Equip);
      expect(await agent.askForSkillInvoke(xq, 'tianxiang', { amount: 1, source: lord })).toBe(false);
      void ex; void equip;
    }
    // 濒死危机：只有♥桃也发动自救；2 点伤害可放宽弃正收益锦囊（仍不烧桃）
    {
      const { room, xq, lord } = txRoom(327);
      const peach = give(room, xq, 'peach', Suit.Heart, 8);
      xq.setHp(1);
      expect(await agent.askForSkillInvoke(xq, 'tianxiang', { amount: 1, source: lord })).toBe(true);
      expect((await agent.askForCards(xq, { reason: 'tianxiang', candidates: [peach], min: 1, max: 1, purpose: 'cost' }))?.map((c) => c.id)).toEqual([peach.id]);
      const { room: room2, xq: xq2, lord: lord2 } = txRoom(328);
      const ex = give(room2, xq2, 'ex_nihilo', Suit.Heart, 7, CardType.Trick);
      expect(await agent.askForSkillInvoke(xq2, 'tianxiang', { amount: 2, source: lord2 })).toBe(true);
      expect((await agent.askForCards(xq2, { reason: 'tianxiang', candidates: [ex], min: 1, max: 1, purpose: 'cost' }))?.map((c) => c.id)).toEqual([ex.id]);
    }
  });

  it('AI 真机受伤：满血仅♥桃时不发动、保留桃并自己受伤；♥无中+♥杀时弃杀转给敌方主公', async () => {
    {
      const { room, notes, xq, lord } = txRoom(329);
      const peach = give(room, xq, 'peach', Suit.Heart, 8);
      await room.damage({ from: lord, to: xq, damage: 1, nature: DamageNature.Normal, chain: false });
      expect(xq.hand).toContain(peach);
      expect(xq.hp).toBe(2);
      expect(lord.hp).toBe(4);
      expect(used(notes, 'tianxiang')).toHaveLength(0);
    }
    {
      const { room, notes, xq, lord } = txRoom(330);
      const ex = give(room, xq, 'ex_nihilo', Suit.Heart, 7, CardType.Trick);
      const slash = give(room, xq, 'slash', Suit.Heart, 8);
      room.setDrawPile([room.createCard('jink', Suit.Diamond, 4, CardType.Basic), room.createCard('slash', Suit.Club, 9, CardType.Basic)]);
      await room.damage({ from: lord, to: xq, damage: 1, nature: DamageNature.Normal, chain: false });
      expect(xq.hp).toBe(3); // 伤害转出，小乔未受伤
      expect(xq.hand.map((c) => c.id)).toEqual([ex.id]); // 弃的是♥杀，无中保留
      expect(lord.hp).toBe(3);
      expect(lord.hand).toHaveLength(1); // 天香摸 1（已损失 1 点）
      expect(used(notes, 'tianxiang')[0]?.detail.card).toMatchObject({ id: slash.id });
    }
  });
});

describe('W forced 选牌：取消钮禁用 + 明确提示 + 托管按最优顺序自动选择', () => {
  it('cancelEnabledFor：forced 选牌不可取消；普通选牌/出牌/弃牌/选人/技能询问仍可取消；面板类无取消', () => {
    expect(cancelEnabledFor('select-cards', true)).toBe(false);
    expect(cancelEnabledFor('select-cards', false)).toBe(true);
    expect(cancelEnabledFor('use-card')).toBe(true);
    expect(cancelEnabledFor('card')).toBe(true);
    expect(cancelEnabledFor('discard')).toBe(true);
    expect(cancelEnabledFor('skill-invoke')).toBe(true);
    expect(cancelEnabledFor('player-chosen')).toBe(true);
    expect(cancelEnabledFor('players-chosen')).toBe(true);
    expect(cancelEnabledFor('choice')).toBe(false);
    expect(cancelEnabledFor('card-chosen')).toBe(false);
  });

  it('forcedFallback：好施强制给一半→先给低值基本牌（杀/闪），桃与锦囊装备后置；拼点目标→亮点数最大的一张', () => {
    const room = new Room({ seed: 1, presenter: { onNotify() {} } });
    const me = room.addPlayer(new Player(0, 0, '你', 4, new AiAgent()));
    const peach = give(room, me, 'peach', Suit.Heart, 8);
    const ex = give(room, me, 'ex_nihilo', Suit.Heart, 7, CardType.Trick);
    const crossbow = give(room, me, 'Crossbow', Suit.Club, 1, CardType.Equip);
    const slash = give(room, me, 'slash', Suit.Spade, 7);
    const jink = give(room, me, 'jink', Suit.Diamond, 2);
    const lightning = give(room, me, 'lightning', Suit.Spade, 1, CardType.Trick);
    const hs = forcedFallback({ reason: 'haoshi', candidates: [peach, ex, crossbow, slash, jink, lightning], min: 2, max: 2, purpose: 'give', forced: true });
    expect(hs.map((c) => c.id)).toEqual([slash.id, jink.id]);

    const pd = forcedFallback({
      reason: 'pindian',
      candidates: [slash, peach, jink],
      min: 1,
      max: 1,
      purpose: 'pick',
      forced: true,
    });
    expect(pd.map((c) => c.id)).toEqual([peach.id]); // 桃♥8 点数 8 > 其他
  });

  it('HumanAgent 超时托管：forced 好施取「最优」（低值基本牌）而不是候选前 N 张；非 forced 超时仍为取消', async () => {
    const room = new Room({ seed: 2, presenter: { onNotify() {} } });
    const me = room.addPlayer(new Player(0, 0, '你', 4, new AiAgent()));
    const peach = give(room, me, 'peach', Suit.Heart, 8);
    const ex = give(room, me, 'ex_nihilo', Suit.Heart, 7, CardType.Trick);
    const slash = give(room, me, 'slash', Suit.Spade, 7);
    const jink = give(room, me, 'jink', Suit.Diamond, 2);
    const timed = new HumanAgent(3);
    const auto = await timed.askForCards(me, {
      reason: 'haoshi',
      candidates: [peach, ex, slash, jink],
      min: 2,
      max: 2,
      purpose: 'give',
      forced: true,
    });
    expect(auto?.map((c) => c.id)).toEqual([slash.id, jink.id]);
    const cancel = await timed.askForCards(me, {
      reason: 'fangquan',
      candidates: [...me.hand],
      min: 1,
      max: 1,
      purpose: 'cost',
    });
    expect(cancel).toBeNull();
  });

  it('横幅明确写「不可取消，超时按最优顺序自动选择」；非 forced 仍写取消不发动且不扣成本', () => {
    const room = new Room({ seed: 3, presenter: { onNotify() {} } });
    const me = room.addPlayer(new Player(0, 0, '你', 4, new AiAgent()));
    const card = give(room, me, 'slash', Suit.Spade, 7);
    const base = { reason: 'haoshi', candidates: [card], min: 2, max: 2, purpose: 'give' as const, forced: true };
    const hs = askText({ kind: 'select-cards', player: me, req: base }, me).text;
    expect(hs).toContain('不可取消');
    expect(hs).toContain('超时将由系统按最优顺序自动选择');
    expect(hs).toContain('强制');
    const pindian = askText(
      { kind: 'select-cards', player: me, req: { reason: 'pindian', candidates: [card], min: 1, max: 1, purpose: 'pick', forced: true } },
      me,
    ).text;
    expect(pindian).toContain('必须亮出一张');
    expect(pindian).toContain('不可取消');
    expect(pindian).toContain('自动选择');
    const free = askText(
      { kind: 'select-cards', player: me, req: { reason: 'beige', candidates: [card], min: 1, max: 1, purpose: 'cost' } },
      me,
    ).text;
    expect(free).toContain('取消则不发动且不扣成本');
    expect(free).not.toContain('不可取消');
  });
});

describe('D2/O2 批次 6 日志：乱武放弃不再误写成青龙追刀；拼点非平点落败不附「平点算没赢」', () => {
  it('乱武放弃：UseCardDeclined(purpose=luanwu) 不产日志，仅 SkillUsed luanwu/decline 一条专属行；其它 purpose 不变', () => {
    const a = table(2, 701);
    const [jiaxu, actor] = a.players as [Player, Player];
    // 真实通知序列：room.askForUseCard 放弃 → UseCardDeclined(purpose=luanwu)；随后效果写 SkillUsed luanwu decline
    const entries = [
      ...logEntries(Notify.UseCardDeclined, { player: actor, purpose: 'luanwu', subject: jiaxu }),
      ...logEntries(Notify.SkillUsed, { player: jiaxu, skill: 'luanwu', detail: { phase: 'decline', actor, nearest: [jiaxu], distance: 1 } }),
    ];
    const lines = entries.map((e) => e.text);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain(actor.name);
    expect(lines[0]).toContain('放弃对最近角色使用【杀】（乱武）');
    expect(lines.join('\n')).not.toContain('青龙偃月刀');

    expect(logEntries(Notify.UseCardDeclined, { player: actor, purpose: 'collateral', subject: jiaxu })[0]!.text).toContain('借刀杀人');
    expect(logEntries(Notify.UseCardDeclined, { player: actor, purpose: 'blade', subject: jiaxu })[0]!.text).toContain('青龙偃月刀');
  });

  it('拼点日志：非平点落败写「没赢」不带平点注；点数相等才写「没赢（平点算没赢）」', () => {
    const a = table(2, 702);
    const [p0, p1] = a.players as [Player, Player];
    const low = a.room.createCard('slash', Suit.Spade, 7, CardType.Basic);
    const high = a.room.createCard('jink', Suit.Heart, 9, CardType.Basic);
    const high2 = a.room.createCard('slash', Suit.Club, 9, CardType.Basic);
    const lose = logEntries(Notify.Pindian, { skill: 'quhu', from: p0, to: p1, fromCard: low, toCard: high, success: false })[0]!.text;
    expect(lose).toContain(`${p0.name} 没赢`);
    expect(lose).not.toContain('平点算没赢');
    const tie = logEntries(Notify.Pindian, { skill: 'quhu', from: p0, to: p1, fromCard: high2, toCard: high, success: false })[0]!.text;
    expect(tie).toContain(`${p0.name} 没赢（平点算没赢）`);
    const win = logEntries(Notify.Pindian, { skill: 'quhu', from: p0, to: p1, fromCard: high, toCard: low, success: true })[0]!.text;
    expect(win).toContain(`${p0.name} 赢`);
  });
});

describe('B4 乱武：终局即停（阻断 B4-01）与日志只对青龙发追刀放弃行（B4-02）', () => {
  it('无杀失血把主公打到 GameOver：处理到该角色即止，后续角色不再失去体力', async () => {
    const a = table(3, 801);
    const [jiaxu, lord, loyalist] = a.players as [Player, Player, Player];
    landGeneral(jiaxu, 'jiaxu'); // weimu/wansha/luanwu
    jiaxu.role = Role.Rebel;
    lord.role = Role.Lord;
    loyalist.role = Role.Loyalist;
    lord.setHp(1);
    loyalist.setHp(4);
    jiaxu.phase = Phase.Play;
    a.room.currentPlayer = jiaxu;
    jiaxu.agent = scripted({ invoke: (skill) => skill === 'luanwu' }).agent;
    lord.agent = silent();
    loyalist.agent = silent();

    await a.room.invokeActiveSkill(jiaxu, 'luanwu');

    expect(lord.alive).toBe(false);
    expect(a.room.finished).toBe(true);
    expect(loyalist.hp).toBe(4); // 修复前会被继续扣到 3
    const lost = ofType<{ player: Player }>(a.notes, Notify.HpLost);
    expect(lost.map((p) => p.player)).toEqual([lord]);
    expect(used(a.notes, 'luanwu').some((u) => u.detail.phase === 'no-card' && u.detail.actor === lord)).toBe(true);
    expect(used(a.notes, 'luanwu').some((u) => u.detail.actor === loyalist)).toBe(false);
  });

  it('前一名 actor 响应乱武出【杀】杀死主公后：后续 actor 不再被询问出【杀】也不再失血', async () => {
    const a = table(4, 802);
    const [jiaxu, rebel, lord, loyalist] = a.players as [Player, Player, Player, Player];
    landGeneral(jiaxu, 'jiaxu');
    jiaxu.role = Role.Rebel;
    rebel.role = Role.Rebel;
    lord.role = Role.Lord;
    loyalist.role = Role.Loyalist;
    landGeneral(lord, 'zhanghe'); // 有 qiaobian 不相关；仅用于正常体力/技能
    lord.maxHp = 4;
    lord.setHp(1);
    const rebelSlash = give(a.room, rebel, 'slash', Suit.Spade, 7);
    const loyalistSlash = give(a.room, loyalist, 'slash', Suit.Club, 8);
    jiaxu.phase = Phase.Play;
    a.room.currentPlayer = jiaxu;
    jiaxu.agent = scripted({ invoke: (skill) => skill === 'luanwu' }).agent;
    rebel.agent = scripted({
      play: (req) => {
        if (req.purpose !== 'luanwu') return null;
        const candidate = req.candidates.find(
          (c) => c.card.objectName === 'slash' && c.targets.some((t) => t === lord),
        );
        return candidate ? { card: candidate.card, targets: [lord] } : null;
      },
    }).agent;
    lord.agent = silent();
    loyalist.agent = silent();

    await a.room.invokeActiveSkill(jiaxu, 'luanwu');

    expect(lord.alive).toBe(false);
    expect(a.room.finished).toBe(true);
    // 第一名 actor（反贼）真的出了【杀】并杀死主公
    expect(rebel.hand).not.toContain(rebelSlash);
    expect(ofType<{ player: Player; card: Card; targets: Player[] }>(a.notes, Notify.CardUsed).some(
      (u) => u.player === rebel && u.card.id === rebelSlash.id && u.targets.includes(lord),
    )).toBe(true);
    // 后续忠臣 actor 不再被处理：没出杀、没失血
    expect(loyalist.hand).toContain(loyalistSlash);
    expect(loyalist.hp).toBe(4);
    expect(ofType<{ player: Player; card: Card }>(a.notes, Notify.CardUsed).some((u) => u.player === loyalist)).toBe(false);
    expect(used(a.notes, 'luanwu').some((u) => u.detail.actor === loyalist)).toBe(false);
    expect(ofType<{ player: Player }>(a.notes, Notify.HpLost).some((p) => p.player === loyalist)).toBe(false);
  });

  it('UseCardDeclined 只有 blade 发青龙行；collateral 保留；luanwu/其它 purpose 一律不发；乱武用牌措辞不带「被迫」', () => {
    const a = table(2, 803);
    const [p0, p1] = a.players as [Player, Player];
    const slash = a.room.createCard('slash', Suit.Spade, 7, CardType.Basic);
    expect(logEntries(Notify.UseCardDeclined, { player: p1, purpose: 'blade', subject: p0 })[0]!.text).toBe(
      `${p1.name} 未再使用【杀】（青龙偃月刀）`,
    );
    expect(logEntries(Notify.UseCardDeclined, { player: p1, purpose: 'blade', subject: p0 })[0]!.text).toContain('青龙偃月刀');
    expect(logEntries(Notify.UseCardDeclined, { player: p1, purpose: 'collateral', subject: p0 })[0]!.text).toContain('借刀杀人');
    expect(logEntries(Notify.UseCardDeclined, { player: p1, purpose: 'collateral', subject: p0 })[0]!.text).not.toContain('青龙偃月刀');
    for (const purpose of ['luanwu', 'other', undefined, '']) {
      expect(logEntries(Notify.UseCardDeclined, { player: p1, purpose, subject: p0 }), String(purpose)).toEqual([]);
    }
    const luanwuUse = logEntries(Notify.CardUsed, { player: p1, card: slash, targets: [p0], forcedBy: 'luanwu' })[0]!.text;
    expect(luanwuUse).toContain('响应【乱武】对最近角色使用');
    expect(luanwuUse).not.toContain('被迫');
    expect(luanwuUse).not.toContain('青龙偃月刀');
    // 真实乱武放弃序列（B4-02 + D2）：只有一条 SkillUsed luanwu/decline 行，无青龙误报
    const seq = [
      ...logEntries(Notify.UseCardDeclined, { player: p1, purpose: 'luanwu' }),
      ...logEntries(Notify.SkillUsed, { player: p0, skill: 'luanwu', detail: { phase: 'decline', actor: p1, nearest: [p0], distance: 1 } }),
    ].map((e) => e.text);
    expect(seq).toHaveLength(1);
    expect(seq[0]).toContain('放弃对最近角色使用【杀】（乱武）');
    expect(seq.join('')).not.toContain('青龙偃月刀');
  });
});
