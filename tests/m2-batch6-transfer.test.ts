import { describe, expect, it } from 'vitest';
import { AiAgent } from '../src/ai/ai-agent';
import {
  CardType, DamageNature, EquipSlot, Notify, Phase, Role, Suit, landGeneral,
} from '../src/engine';
import type { Card, Player } from '../src/engine';
import { logEntries } from '../src/shared/log';
import { at, give, ofType, scripted, silent, stack, table, used, wear } from './m2-batch6-helpers';

/** 流离（目标重定向）与天香（伤害转移）——旧经典 Chibi 2011 */

const textOf = (type: Notify, payload: unknown): string => logEntries(type, payload).map((e) => e.text).join('\n');

describe('大乔 · 流离', () => {
  const liuliTable = (seed: number, count = 3) => {
    const a = table(count, seed);
    const dq = at(a.players, 0);
    landGeneral(dq, 'daqiao');
    for (let i = 1; i < count; i += 1) landGeneral(at(a.players, i), 'zhanghe');
    for (const p of a.players) p.agent = silent();
    return { ...a, dq };
  };

  it('成为【杀】目标时弃一张手牌，将此【杀】转移给攻击范围内另一名角色；大乔不受伤、来源仍是原使用者', async () => {
    const a = liuliTable(301, 3);
    const dq = a.dq; const atk = at(a.players, 1); const other = at(a.players, 2);
    const slash = give(a.room, atk, 'slash', Suit.Spade, 8);
    const junk = give(a.room, dq, 'jink', Suit.Club, 4);
    const keep = give(a.room, dq, 'peach', Suit.Heart, 3);
    const s = scripted({
      pick: (cands, reason) => {
        if (reason !== 'liuli') return null;
        expect(cands.map((p) => p.id)).toEqual([other.id]); // 不含大乔自己、不含【杀】使用者
        return other;
      },
      cards: (req) => (req.reason === 'liuli' ? (req.candidates.some((c) => c.id === junk.id) ? [junk] : []) : req.candidates.slice(0, req.min)),
    });
    dq.agent = s.agent;
    atk.phase = Phase.Play; a.room.currentPlayer = atk;
    await a.room.useCard({ from: atk, card: slash, to: [dq], reason: 'play' as never });
    expect(dq.hp).toBe(3); // 大乔未受伤
    expect(other.hp).toBe(3); // 新目标正常结算伤害
    expect(atk.hp).toBe(4);
    expect(dq.hand.map((c) => c.id)).toEqual([keep.id]);
    expect(a.room.discardPile.map((c) => c.id)).toEqual(expect.arrayContaining([junk.id, slash.id]));
    const dmg = ofType<{ from?: Player; to: Player; amount: number; card?: Card }>(a.notes, Notify.DamageTaken);
    expect(dmg).toHaveLength(1);
    expect(dmg[0]).toMatchObject({ from: atk, to: other, amount: 1 });
    expect(dmg[0]!.card?.id).toBe(slash.id);
    expect(used(a.notes, 'liuli')[0]?.detail).toMatchObject({ target: other, from: atk, discarded: junk, card: slash });
    const line = textOf(Notify.SkillUsed, used(a.notes, 'liuli')[0]);
    expect(line).toContain(dq.name);
    expect(line).toContain('流离');
    expect(line).toContain('转移');
    expect(line).toContain(other.name);
    expect(line).not.toContain(dq.name + ' 受到');
  });

  it('范围与顺序：新目标只需在大乔攻击范围内（不要求在原使用者范围内）；弃武器/进攻马后按失去该牌重算范围', async () => {
    // 5 人：大乔0、1近、2使用者、3远(距离2)、4近。使用者装备麒麟弓(范围5)可杀到距离2的大乔
    const a = liuliTable(302, 5);
    const dq = a.dq; const p1 = at(a.players, 1); const atk = at(a.players, 2); const far = at(a.players, 3); const p4 = at(a.players, 4);
    wear(a.room, atk, 'KylinBow', EquipSlot.Weapon, Suit.Heart, 5);
    const slash = give(a.room, atk, 'slash', Suit.Spade, 8);
    const junk = give(a.room, dq, 'jink', Suit.Club, 4);
    atk.phase = Phase.Play; a.room.currentPlayer = atk;
    // 大乔基础范围 1：合法候选只有座位 1 与 4（座位 2 是使用者被排除，座位 3 距离 2 超出范围）
    const seen: number[][] = [];
    let picked: Player | undefined;
    dq.agent = scripted({
      pick: (cands, reason) => {
        if (reason !== 'liuli') return null;
        seen.push([...cands.map((p) => p.seat)].sort((a, b) => a - b));
        picked = cands.find((p) => p.seat === 1);
        return picked ?? null;
      },
      cards: (req) => (req.reason === 'liuli' ? [junk] : []),
    }).agent;
    for (const p of [p1, atk, far, p4]) p.agent = silent();
    await a.room.useCard({ from: atk, card: slash, to: [dq], reason: 'play' as never });
    expect(seen).toEqual([[1, 4]]);
    expect(p1.hp).toBe(3);
    expect(dq.hp).toBe(3);

    // 装备长兵器（方天画戟范围 4）：距离 2 的 far 也可成为转移目标；若选 far，则能弃的牌不能是武器本身（弃后范围回到 1）
    const b = liuliTable(303, 5);
    const dq2 = b.dq; const b1 = at(b.players, 1); const atk2 = at(b.players, 2); const far2 = at(b.players, 3); const b4 = at(b.players, 4);
    wear(b.room, atk2, 'KylinBow', EquipSlot.Weapon, Suit.Heart, 5); // 原使用者
    const halberd = wear(b.room, dq2, 'Halberd', EquipSlot.Weapon, Suit.Diamond, 12);
    const h1 = give(b.room, dq2, 'jink', Suit.Club, 4);
    const slash2 = give(b.room, atk2, 'slash', Suit.Spade, 8);
    for (const p of [dq2, b1, atk2, far2, b4]) p.agent = silent();
    let offeredCards: Card[] = [];
    dq2.agent = scripted({
      pick: (cands, reason) => (reason === 'liuli' ? (expect([...cands.map((p) => p.seat)].sort((a, b) => a - b)).toEqual([1, 3, 4]), cands.find((p) => p.seat === 3) ?? null) : null),
      cards: (req) => {
        if (req.reason !== 'liuli') return [];
        offeredCards = req.candidates;
        return [h1];
      },
    }).agent;
    atk2.phase = Phase.Play; b.room.currentPlayer = atk2;
    await b.room.useCard({ from: atk2, card: slash2, to: [dq2], reason: 'play' as never });
    // 选 far(距离2) 时只能弃手牌：弃武器会让大乔范围回到 1、far 不再合法
    expect(offeredCards.map((c) => c.id)).not.toContain(halberd.id);
    expect(offeredCards.map((c) => c.id)).toContain(h1.id);
    expect(far2.hp).toBe(3);
    expect(dq2.hp).toBe(3);
    expect(dq2.equips.get(EquipSlot.Weapon)?.id).toBe(halberd.id); // 武器未被弃

    // 进攻马：大乔装备赤兔（到他人距离 -1），距离 2 的 far 进入范围 1；弃赤兔则距离回到 2 → 不能弃它来转给 far
    const c = liuliTable(304, 5);
    const dq3 = c.dq; const c1 = at(c.players, 1); const atk3 = at(c.players, 2); const far3 = at(c.players, 3); const c4 = at(c.players, 4);
    wear(c.room, atk3, 'KylinBow', EquipSlot.Weapon, Suit.Heart, 5);
    const chitu = wear(c.room, dq3, 'ChiTu', EquipSlot.OffensiveHorse, Suit.Heart, 5);
    const hand = give(c.room, dq3, 'peach', Suit.Heart, 3);
    const slash3 = give(c.room, atk3, 'slash', Suit.Spade, 8);
    for (const p of [dq3, c1, atk3, far3, c4]) p.agent = silent();
    expect(dq3.distanceTo(far3)).toBe(1); // 赤兔 -1 后距离 2→1，在范围 1 内
    let offered3: Card[] = [];
    dq3.agent = scripted({
      pick: (cands, reason) => (reason === 'liuli' ? (expect([...cands.map((p) => p.seat)].sort((a, b) => a - b)).toEqual([1, 3, 4]), cands.find((p) => p.seat === 3) ?? null) : null),
      cards: (req) => {
        if (req.reason !== 'liuli') return [];
        offered3 = req.candidates;
        return [hand];
      },
    }).agent;
    atk3.phase = Phase.Play; c.room.currentPlayer = atk3;
    await c.room.useCard({ from: atk3, card: slash3, to: [dq3], reason: 'play' as never });
    expect(offered3.map((x) => x.id)).toEqual([hand.id]); // 只有手牌桃可行；赤兔一旦弃掉 far 就出了范围
    expect(c.room.getCardPlace(chitu.id)).toBe('equip');
    expect(far3.hp).toBe(3);
    expect(dq3.hp).toBe(3);
  });

  it('多目标【杀】：不能转移给已在本次【杀】其他目标上的角色；若没有其他合法候选则不发动不扣成本', async () => {
    const a = liuliTable(305, 3);
    const dq = a.dq; const atk = at(a.players, 1); const other = at(a.players, 2);
    const junk = give(a.room, dq, 'jink', Suit.Club, 4);
    const slash = give(a.room, atk, 'slash', Suit.Spade, 8); // 使用者仅此一张手牌 + 方天 → 可指定两名目标
    wear(a.room, atk, 'Halberd', EquipSlot.Weapon, Suit.Diamond, 12);
    atk.hand.length = 0; atk.hand.push(slash); a.room.setCardMapping(slash.id, atk, 'hand');
    atk.phase = Phase.Play; a.room.currentPlayer = atk;
    const touches: string[] = [];
    dq.agent = scripted({ pick: (c, reason) => (reason === 'liuli' ? (touches.push('pick'), null) : null) }).agent;
    for (const p of [atk, other]) p.agent = silent();
    await a.room.useCard({ from: atk, card: slash, to: [dq, other], reason: 'play' as never });
    expect(touches).toEqual([]); // 唯一另一角色已是此【杀】目标 → 没有候选，不询问不扣牌
    expect(dq.hp).toBe(2);
    expect(other.hp).toBe(3);
    expect(dq.hand.map((c) => c.id)).toEqual([junk.id]);
  });

  it('取消：选转移目标时取消、或选弃牌时取消 → 不弃牌不转移，大乔照常承受此【杀】', async () => {
    for (const cancelAt of ['target', 'card'] as const) {
      const a = liuliTable(306, 3);
      const dq = a.dq; const atk = at(a.players, 1); const other = at(a.players, 2);
      const slash = give(a.room, atk, 'slash', Suit.Spade, 8);
      const junk = give(a.room, dq, 'jink', Suit.Club, 4);
      dq.agent = scripted({
        pick: (cands, reason) => (reason === 'liuli' ? (cancelAt === 'target' ? null : other) : null),
        cards: (req) => (req.reason === 'liuli' ? null : req.candidates.slice(0, req.min)),
      }).agent;
      for (const p of [atk, other]) p.agent = silent();
      atk.phase = Phase.Play; a.room.currentPlayer = atk;
      await a.room.useCard({ from: atk, card: slash, to: [dq], reason: 'play' as never });
      expect(dq.hp, cancelAt).toBe(2); // 大乔照常受伤
      expect(other.hp, cancelAt).toBe(4);
      expect(dq.hand.map((c) => c.id), cancelAt).toEqual([junk.id]); // 没扣牌
      expect(used(a.notes, 'liuli'), cancelAt).toEqual([]);
    }
  });

  it('新目标重算响应：吕布无双【杀】被流离后新目标需连续两张【闪】；只出一张仍命中；大乔不被问闪', async () => {
    const a = liuliTable(307, 3);
    const dq = a.dq; const atk = at(a.players, 1); const other = at(a.players, 2);
    landGeneral(atk, 'lvbu');
    const slash = give(a.room, atk, 'slash', Suit.Spade, 8);
    const junk = give(a.room, dq, 'jink', Suit.Club, 4);
    const dqJink = give(a.room, dq, 'jink', Suit.Heart, 2);
    const j1 = give(a.room, other, 'jink', Suit.Diamond, 6);
    const asked: Array<{ who: Player; prompt: string }> = [];
    dq.agent = {
      ...silent(),
      askForPlayerChosen: async (_p, cands, reason) => (reason === 'liuli' ? (cands.find((p) => p.id === other.id) ?? null) : null),
      askForCards: async (_p, req) => (req.reason === 'liuli' ? [junk] : req.candidates.slice(0, req.min)),
      askForCard: async (p, req) => {
        asked.push({ who: p, prompt: req.prompt });
        return null;
      },
    };
    let otherAsked = 0;
    other.agent = {
      ...silent(),
      askForCard: async (_p, req) => {
        asked.push({ who: other, prompt: req.prompt });
        otherAsked += 1;
        return otherAsked === 1 && req.candidates.some((c) => c.id === j1.id) ? j1 : null; // 只肯出第一张闪，第二张没有
      },
    };
    atk.phase = Phase.Play; a.room.currentPlayer = atk;
    await a.room.useCard({ from: atk, card: slash, to: [dq], reason: 'play' as never });
    expect(asked.every((entry) => entry.who === other)).toBe(true); // 大乔未被问闪（手里那张♥闪没被消耗）
    expect(asked.map((entry) => entry.prompt)).toEqual(['wushuang-jink-1', 'wushuang-jink-2']);
    expect(dq.hand.map((c) => c.id)).toEqual([dqJink.id]);
    expect(other.hp).toBe(3); // 只出一张【闪】不足抵消【无双】的【杀】→ 仍命中
    expect(other.hand).toHaveLength(0); // 第一张闪已消耗
    expect(a.room.discardPile.map((c) => c.id)).toEqual(expect.arrayContaining([j1.id, slash.id]));
    const dmg = ofType<{ from?: Player; to: Player }>(a.notes, Notify.DamageTaken);
    expect(dmg).toHaveLength(1);
    expect(dmg[0]).toMatchObject({ from: atk, to: other });
    expect(used(a.notes, 'wushuang').some((p) => p.detail.mode === 'slash-result' && p.detail.hit === true && p.detail.jinks === 1)).toBe(true);
  });

  it('AI：有敌方合法候选时选敌方；只有友方候选时不发动流离', async () => {
    const a = table(3, 308);
    const dq = at(a.players, 0); const lord = at(a.players, 1); const other = at(a.players, 2);
    landGeneral(dq, 'daqiao');
    dq.role = Role.Rebel; lord.role = Role.Lord; other.role = Role.Loyalist;
    // 反贼大乔：主公是敌方 → 优先转给主公；另一个是未知 → 也是非友方但优先敌方
    const agent = new AiAgent();
    const pick = await agent.askForPlayerChosen(dq, [other, lord], 'liuli');
    expect(pick).toBe(lord);
    // 忠臣大乔：主公是友方，只有一个友方候选 → 不转给友方（返回 null 放弃）
    dq.role = Role.Loyalist;
    expect(await agent.askForPlayerChosen(dq, [lord], 'liuli')).toBeNull();
  });
});

describe('小乔 · 天香', () => {
  const txTable = (seed: number, count = 2) => {
    const a = table(count, seed);
    const xq = at(a.players, 0);
    landGeneral(xq, 'xiaoqiao'); // 红颜 + 天香
    for (let i = 1; i < count; i += 1) landGeneral(at(a.players, i), 'zhanghe');
    for (const p of a.players) p.agent = silent();
    return { ...a, xq };
  };

  it('受到伤害时弃红桃手牌转移给伤害来源：小乔不掉血；来源/原牌/点数保留；承受者结算后摸 X=已损体力', async () => {
    const a = txTable(311, 2);
    const xq = a.xq; const atk = at(a.players, 1);
    const slash = give(a.room, atk, 'slash', Suit.Spade, 8);
    const heart = give(a.room, xq, 'peach', Suit.Heart, 3);
    const keep = give(a.room, xq, 'jink', Suit.Club, 4); // 非红桃不能作成本
    const drawn = stack(a.room, [['slash', Suit.Club, 5], ['jink', Suit.Diamond, 6]]);
    const seenCandidates: Array<{ reason: string; ids: number[] }> = [];
    let seenTargets: number[] = [];
    const s = scripted({
      invoke: (skill) => skill === 'tianxiang',
      cards: (req) => {
        if (req.reason !== 'tianxiang') return req.candidates.slice(0, req.min);
        seenCandidates.push({ reason: req.reason, ids: req.candidates.map((c) => c.id) });
        return [heart];
      },
      pick: (cands, reason) => {
        if (reason !== 'tianxiang') return null;
        seenTargets = cands.map((p) => p.id);
        return cands.find((p) => p.id === atk.id) ?? null; // 可转移给伤害来源本人
      },
    });
    xq.agent = s.agent;
    atk.phase = Phase.Play; a.room.currentPlayer = atk;
    await a.room.useCard({ from: atk, card: slash, to: [xq], reason: 'play' as never });
    expect(seenCandidates).toEqual([{ reason: 'tianxiang', ids: [heart.id] }]); // 只能选红桃手牌（桃）；非红桃 jink 不可选
    expect(seenTargets).not.toContain(xq.id);
    expect(xq.hp).toBe(3); // 小乔未掉血
    expect(xq.hand.map((c) => c.id)).toEqual([keep.id]);
    expect(atk.hp).toBe(3); // 4 - 1
    const dmg = ofType<{ from?: Player; to: Player; amount: number; card?: Card }>(a.notes, Notify.DamageTaken);
    expect(dmg).toHaveLength(1);
    expect(dmg[0]).toMatchObject({ from: atk, to: atk, amount: 1 });
    expect(dmg[0]!.card?.id).toBe(slash.id);
    // 承受者结算结束时已损失体力 = 4-3 = 1 → 摸 1 张
    expect(atk.hand.map((c) => c.id)).toEqual([drawn[0]!.id]);
    const phases = used(a.notes, 'tianxiang').map((p) => p.detail.phase ?? 'invoke');
    expect(phases).toEqual(['invoke', 'draw']);
    const invoke = used(a.notes, 'tianxiang')[0]!;
    expect(invoke.detail).toMatchObject({ card: heart, target: atk, source: atk, amount: 1 });
    const line = textOf(Notify.SkillUsed, invoke);
    expect(line).toContain('天香');
    expect(line).toContain('转移给');
    expect(line).not.toContain('小乔 受到');
    const drawLine = textOf(Notify.SkillUsed, used(a.notes, 'tianxiang')[1]);
    expect(drawLine).toContain('因【天香】');
    expect(drawLine).toContain('摸 1 张牌');
    expect(ofType(a.notes, Notify.DamagePrevented)).toHaveLength(0); // 不是「伤害被防止」
  });

  it('红颜：小乔的黑桃手牌视为红桃，可作天香成本（物理♠牌被弃置）；没有红颜时不可', async () => {
    const a = txTable(312, 3);
    const xq = a.xq; const atk = at(a.players, 1); const t = at(a.players, 2);
    const spade = give(a.room, xq, 'jink', Suit.Spade, 9); // 物理黑桃，红颜下视为红桃
    const slash = give(a.room, atk, 'slash', Suit.Spade, 8);
    stack(a.room, [['peach', Suit.Heart, 3], ['slash', Suit.Club, 4], ['jink', Suit.Diamond, 6]]);
    const s = scripted({ invoke: (skill) => skill === 'tianxiang', cards: () => [spade], pick: (c) => (c.includes(t) ? t : null) });
    xq.agent = s.agent;
    atk.phase = Phase.Play; a.room.currentPlayer = atk;
    await a.room.useCard({ from: atk, card: slash, to: [xq], reason: 'play' as never });
    expect(xq.hp).toBe(3);
    expect(t.hp).toBe(3);
    expect(a.room.discardPile.map((c) => c.id)).toContain(spade.id);
    expect(used(a.notes, 'tianxiang')[0]?.detail.card).toBe(spade);
    // 承受者 t 已损失 1 → 摸 1
    expect(t.hand.map((c) => c.id)).toHaveLength(1);
    // 对照：只给天香不给红颜（createGeneralSkill）→ 黑桃手牌不可作成本，天香不被询问，小乔照常受伤
    const b = txTable(313, 3);
    const data = await import('../src/engine');
    b.xq.skills.length = 0;
    b.xq.addSkill(data.createGeneralSkill('tianxiang', b.xq));
    const spade2 = give(b.room, b.xq, 'jink', Suit.Spade, 9);
    const sl2 = give(b.room, at(a.players, 1), 'slash', Suit.Spade, 8);
    const inv = scripted({ invoke: () => true });
    b.xq.agent = inv.agent;
    at(b.players, 1).phase = Phase.Play; b.room.currentPlayer = at(b.players, 1) as Player;
    await b.room.useCard({ from: at(a.players, 1), card: sl2, to: [b.xq], reason: 'play' as never });
    expect(inv.invoked).not.toContain('tianxiang');
    expect(b.xq.hp).toBe(2);
    expect(b.xq.hand.map((c) => c.id)).toEqual([spade2.id]);
  });

  it('保留原来源/原牌：转移给曹操，曹操受伤后【奸雄】拿到仍在处理区的那张【杀】；原使用者仍是伤害来源', async () => {
    const a = txTable(314, 3);
    const xq = a.xq; const atk = at(a.players, 1); const cc = at(a.players, 2);
    landGeneral(cc, 'caocao');
    const slash = give(a.room, atk, 'slash', Suit.Spade, 8);
    const heart = give(a.room, xq, 'jink', Suit.Heart, 2);
    stack(a.room, [['peach', Suit.Heart, 3], ['peach', Suit.Diamond, 4]]);
    xq.agent = scripted({ invoke: (skill) => skill === 'tianxiang', cards: () => [heart], pick: (c) => (c.includes(cc) ? cc : null) }).agent;
    cc.agent = scripted({ invoke: (skill) => skill === 'jianxiong' }).agent;
    atk.phase = Phase.Play; a.room.currentPlayer = atk;
    await a.room.useCard({ from: atk, card: slash, to: [xq], reason: 'play' as never });
    expect(xq.hp).toBe(3);
    expect(cc.hp).toBe(3);
    expect(cc.hand.map((c) => c.id)).toContain(slash.id); // 奸雄获得伤害牌（原【杀】）
    const dmg = ofType<{ from?: Player; to: Player; card?: Card }>(a.notes, Notify.DamageTaken);
    expect(dmg).toHaveLength(1);
    expect(dmg[0]).toMatchObject({ from: atk, to: cc });
    expect(dmg[0]!.card?.id).toBe(slash.id);
    expect(used(a.notes, 'jianxiong')).toHaveLength(1);
    // 曹操已损失 1 → 天香摸 1 张（牌堆第一张 peach）；奸雄只拿伤害牌、不摸牌
    expect(cc.hand).toHaveLength(2);
    expect(cc.hand.map((c) => c.id)).toContain(slash.id);
    expect(cc.hand.some((c) => c.objectName === 'peach')).toBe(true);
    expect(used(a.notes, 'tianxiang').some((p) => p.detail.phase === 'draw' && p.detail.target === cc && p.detail.x === 1)).toBe(true);
  });

  it('伤害的点数/属性/原牌保留（2 点雷电伤害转给第三人）；承受者按已损失体力摸 2 张', async () => {
    const a = txTable(315, 3);
    const xq = a.xq; const atk = at(a.players, 1); const t = at(a.players, 2);
    const heart = give(a.room, xq, 'jink', Suit.Heart, 2);
    const sourceCard = a.room.createCard('lightning', Suit.Spade, 1, CardType.Trick);
    const drawn = stack(a.room, [['peach', Suit.Heart, 3], ['slash', Suit.Club, 4], ['jink', Suit.Diamond, 6]]);
    xq.agent = scripted({ invoke: (skill) => skill === 'tianxiang', cards: () => [heart], pick: (c) => (c.includes(t) ? t : null) }).agent;
    await a.room.damage({ from: atk, to: xq, damage: 2, nature: DamageNature.Thunder, card: sourceCard, chain: false });
    expect(xq.hp).toBe(3);
    expect(t.hp).toBe(2);
    const dmg = ofType<{ from?: Player; to: Player; amount: number; nature: string; card?: Card }>(a.notes, Notify.DamageTaken);
    expect(dmg).toHaveLength(1);
    expect(dmg[0]).toMatchObject({ from: atk, to: t, amount: 2, nature: 'thunder' });
    expect(dmg[0]!.card).toBe(sourceCard);
    expect(t.hand.map((c) => c.id)).toEqual(drawn.slice(0, 2).map((c) => c.id)); // 已损失 2 → 摸 2
    expect(used(a.notes, 'tianxiang')[0]?.detail).toMatchObject({ amount: 2, nature: 'thunder', source: atk, target: t });
  });

  it('濒死：承受者被救回后按其救回后的已损体力摸牌；救不回阵亡则不摸牌', async () => {
    // 救回：来源 1 血，被转移 1 点 → 濒死 → 自己出桃回到 1；已损体力 3 → 摸 3
    const a = txTable(316, 2);
    const xq = a.xq; const atk = at(a.players, 1);
    atk.setHp(1);
    const slash = give(a.room, atk, 'slash', Suit.Spade, 8);
    const peach = give(a.room, atk, 'peach', Suit.Heart, 3);
    const heart = give(a.room, xq, 'jink', Suit.Heart, 2);
    const drawn = stack(a.room, [['slash', Suit.Club, 4], ['jink', Suit.Spade, 5], ['peach', Suit.Diamond, 6]]);
    xq.agent = scripted({ invoke: (skill) => skill === 'tianxiang', cards: () => [heart], pick: (c) => (c.includes(atk) ? atk : null) }).agent;
    atk.agent = scripted({ card: (req) => (req.context?.kind === 'rescue' && req.candidates.some((c) => c.id === peach.id) ? peach : null) }).agent;
    atk.phase = Phase.Play; a.room.currentPlayer = atk;
    await a.room.useCard({ from: atk, card: slash, to: [xq], reason: 'play' as never });
    expect(atk.alive).toBe(true);
    expect(atk.hp).toBe(1);
    expect(xq.hp).toBe(3);
    expect(ofType(a.notes, Notify.DyingEntered)).toHaveLength(1);
    expect(ofType(a.notes, Notify.DyingResolved)).toHaveLength(1);
    expect(atk.hand.map((c) => c.id)).toEqual(drawn.map((c) => c.id)); // 桃已用于自救，随后摸 3
    expect(used(a.notes, 'tianxiang').some((p) => p.detail.phase === 'draw' && p.detail.x === 3)).toBe(true);

    // 阵亡：无人救 → 不摸牌、无天香摸牌行
    const b = txTable(317, 2);
    const xq2 = b.xq; const atk2 = at(b.players, 1);
    atk2.setHp(1);
    const sl2 = give(b.room, atk2, 'slash', Suit.Spade, 8);
    const h2 = give(b.room, xq2, 'jink', Suit.Heart, 2);
    const deck2 = stack(b.room, [['slash', Suit.Club, 4], ['jink', Suit.Spade, 5]]);
    xq2.agent = scripted({ invoke: (skill) => skill === 'tianxiang', cards: () => [h2], pick: (c) => (c.includes(atk2) ? atk2 : null) }).agent;
    atk2.agent = silent();
    atk2.phase = Phase.Play; b.room.currentPlayer = atk2;
    await b.room.useCard({ from: atk2, card: sl2, to: [xq2], reason: 'play' as never });
    expect(atk2.alive).toBe(false);
    expect(xq2.alive).toBe(true);
    expect(xq2.hp).toBe(3);
    expect(ofType(b.notes, Notify.Died)).toHaveLength(1);
    expect(used(b.notes, 'tianxiang').some((p) => p.detail.phase === 'draw')).toBe(false);
    expect(ofType(b.notes, Notify.CardsDrawn).filter((d) => (d as { player?: Player }).player === atk2)).toHaveLength(0);
    expect(deck2.every((c) => b.room.deck.some((d) => d.id === c.id))).toBe(true); // 牌堆未动
  });

  it('拒绝发动/无可弃红桃手牌：不弃牌不转移，小乔正常受伤；同一伤害不会二次转移', async () => {
    // 拒绝发动
    const a = txTable(318, 3);
    const xq = a.xq; const atk = at(a.players, 1); const t = at(a.players, 2);
    const slash = give(a.room, atk, 'slash', Suit.Spade, 8);
    const heart = give(a.room, xq, 'jink', Suit.Heart, 2);
    xq.agent = scripted({ invoke: () => false }).agent;
    atk.phase = Phase.Play; a.room.currentPlayer = atk;
    await a.room.useCard({ from: atk, card: slash, to: [xq], reason: 'play' as never });
    expect(xq.hp).toBe(2);
    expect(t.hp).toBe(4);
    expect(xq.hand.map((c) => c.id)).toEqual([heart.id]);
    expect(used(a.notes, 'tianxiang')).toEqual([]);

    // 无可弃红桃手牌（只有黑桃以外的黑牌/装备红牌不能当成本）：不询问直接受伤
    const b = txTable(319, 3);
    const xq2 = b.xq; const atk2 = at(b.players, 1);
    const sl2 = give(b.room, atk2, 'slash', Suit.Spade, 8);
    const club = give(b.room, xq2, 'jink', Suit.Club, 4);
    wear(b.room, xq2, 'ChiTu', EquipSlot.OffensiveHorse, Suit.Heart, 5); // 红色装备区的牌不能作天香成本（只弃红桃手牌）
    for (const p of [atk2, at(b.players, 2)]) p.agent = silent();
    const inv = scripted({ invoke: () => true });
    xq2.agent = inv.agent; // scripted 没有 askForPlayerChosen → 若错误询问会返回 null，同时记录 invoked
    atk2.phase = Phase.Play; b.room.currentPlayer = atk2;
    await b.room.useCard({ from: atk2, card: sl2, to: [xq2], reason: 'play' as never });
    expect(inv.invoked.filter((k) => k === 'tianxiang')).toEqual([]);
    expect(xq2.hp).toBe(2); // 3-1
    expect(xq2.hand.map((c) => c.id)).toEqual([club.id]);
  });

  it('AI：有红桃手牌且存在敌方/非友方目标时发动天香并转给敌方；绝不转给已知友方', async () => {
    const a = table(3, 320);
    const xq = at(a.players, 0); const lord = at(a.players, 1); const other = at(a.players, 2);
    landGeneral(xq, 'xiaoqiao');
    xq.role = Role.Rebel; lord.role = Role.Lord; other.role = Role.Loyalist;
    const heart = give(a.room, xq, 'jink', Suit.Heart, 2);
    const agent = new AiAgent();
    expect(await agent.askForSkillInvoke(xq, 'tianxiang', { amount: 1, source: lord })).toBe(true);
    expect(await agent.askForPlayerChosen(xq, [lord, other], 'tianxiang')).toBe(lord); // 敌方优先
    // 忠臣小乔：只有友方主公可选 → 不发动
    xq.role = Role.Loyalist;
    expect(await agent.askForSkillInvoke(xq, 'tianxiang', { amount: 1, source: lord })).toBe(false);
    expect(await agent.askForPlayerChosen(xq, [lord], 'tianxiang')).toBeNull();
    void heart;
  });
});
