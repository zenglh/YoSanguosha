import { describe, expect, it } from 'vitest';
import { AiAgent } from '../src/ai/ai-agent';
import {
  EquipSlot, Event, MoveReason, Notify, Phase, Role, Suit, discardExcess, landGeneral,
  moveCardsAtomic, obtainCard, playPhases,
} from '../src/engine';
import type { Card, Player } from '../src/engine';
import { logEntries } from '../src/shared/log';
import { cardLabel } from '../src/shared/names';
import { at, give, ofType, scripted, silent, skillOnce, stack, table, used, wear } from './m2-batch6-helpers';

/** 好施 / 缔盟（鲁肃）与固政（张昭＆张纮）——旧经典 Chibi 2011 */

const textOf = (type: Notify, payload: unknown, human?: Player): string =>
  logEntries(type, payload, human ? { human } : {}).map((e) => e.text).join('\n');

describe('鲁肃 · 好施', () => {
  const haoshiTable = (seed: number, count = 3) => {
    const a = table(count, seed);
    const ls = at(a.players, 0);
    landGeneral(ls, 'lusu'); // haoshi + dimeng
    for (let i = 1; i < count; i += 1) landGeneral(at(a.players, i), 'zhanghe');
    for (const p of a.players) p.agent = silent();
    return { ...a, ls };
  };

  it('摸牌阶段可选额外摸两张（共摸 4）：原本手牌 ≤1 时摸完 ≤5 不触发给牌；不发动则正常摸 2', async () => {
    const a = haoshiTable(401, 2);
    const ls = a.ls;
    give(a.room, ls, 'jink', Suit.Club, 4); // 原本 1 张 → 发动后共 5 张
    const deck = stack(a.room, [
      ['slash', Suit.Spade, 5], ['slash', Suit.Heart, 6], ['jink', Suit.Diamond, 7], ['peach', Suit.Club, 8], ['slash', Suit.Club, 9],
    ]);
    const s = scripted({ invoke: (skill) => skill === 'haoshi' });
    ls.agent = s.agent;
    await playPhases(a.room, ls, [Phase.Draw]);
    expect(s.invoked).toEqual(['haoshi']);
    expect(ls.hand).toHaveLength(5);
    expect(ls.hand.map((c) => c.id)).toEqual(expect.arrayContaining(deck.slice(0, 4).map((c) => c.id)));
    expect(ofType<{ player: Player; cards: Card[] }>(a.notes, Notify.CardsDrawn).filter((d) => d.player === ls)[0]?.cards).toHaveLength(4);
    expect(used(a.notes, 'haoshi')).toHaveLength(1);
    expect(used(a.notes, 'haoshi')[0]?.detail).toEqual({ phase: 'draw' });
    expect(ofType(a.notes, Notify.CardsObtained)).toHaveLength(0); // 未超过 5，没有强制给牌
    expect(s.cardReqs.filter((r) => r.reason === 'haoshi')).toHaveLength(0);

    // 不发动：正常摸 2（即使原本 4 张摸到 6 张也不触发给牌）
    const b = haoshiTable(402, 3);
    const ls2 = b.ls;
    for (let i = 0; i < 4; i += 1) give(b.room, ls2, 'jink', Suit.Club, 4 + i);
    stack(b.room, [['slash', Suit.Spade, 5], ['slash', Suit.Heart, 6]]);
    const no = scripted({ invoke: () => false });
    ls2.agent = no.agent;
    await playPhases(b.room, ls2, [Phase.Draw]);
    expect(no.invoked).toEqual(['haoshi']);
    expect(ls2.hand).toHaveLength(6);
    expect(used(b.notes, 'haoshi')).toEqual([]);
    expect(ofType(b.notes, Notify.CardsObtained)).toHaveLength(0);
  });

  it('额外摸完后手牌 >5：必须把一半（向下取整）交给手牌最少的其他角色；给牌强制不能取消；暗牌仅给受双方见牌名', async () => {
    const a = haoshiTable(403, 3);
    const ls = a.ls; const poor = at(a.players, 1); const rich = at(a.players, 2);
    const first = give(a.room, ls, 'jink', Suit.Club, 4);
    const second = give(a.room, ls, 'slash', Suit.Diamond, 6); // 原本 2 → 共摸 4 张后 6 张，须给 floor(6/2)=3
    give(a.room, poor, 'peach', Suit.Heart, 3);
    give(a.room, rich, 'jink', Suit.Spade, 7);
    give(a.room, rich, 'slash', Suit.Heart, 8);
    const deck = stack(a.room, [
      ['slash', Suit.Spade, 5], ['jink', Suit.Diamond, 9], ['peach', Suit.Heart, 10], ['slash', Suit.Club, 11],
    ]);
    let offer: { candidates: Card[]; min: number; max: number; forced?: boolean; purpose?: string } | undefined;
    const s = scripted({
      invoke: (skill) => skill === 'haoshi',
      cards: (req) => {
        if (req.reason !== 'haoshi') return req.candidates.slice(0, req.min);
        offer = { candidates: req.candidates, min: req.min, max: req.max, forced: req.forced, purpose: req.purpose };
        return null; // 模拟玩家取消/超时：强制给牌不能取消 → 托管手牌前 3 张
      },
    });
    ls.agent = s.agent;
    await playPhases(a.room, ls, [Phase.Draw]);
    expect(offer).toBeDefined();
    expect(offer).toMatchObject({ min: 3, max: 3, forced: true, purpose: 'give' });
    // 询问时鲁肃手里 6 张：原本 2 张 + 摸到的 4 张
    expect(offer!.candidates.map((c) => c.id)).toEqual([first.id, second.id, ...deck.map((c) => c.id)]);
    // 取消无效：仍强制交出原手牌顺序前 3 张（Chibi handCards().mid(0,n)）
    expect(ls.hand.map((c) => c.id)).toEqual([deck[1]!.id, deck[2]!.id, deck[3]!.id]);
    expect(poor.hand).toHaveLength(1 + 3);
    expect(rich.hand).toHaveLength(2);
    const got = ofType<{ player: Player; cards: Card[]; from?: Player; place?: string; reason?: number; skill?: string }>(a.notes, Notify.CardsObtained);
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ player: poor, from: ls, place: 'hand', reason: MoveReason.Give, skill: 'haoshi' });
    expect(got[0]!.cards.map((c) => c.id)).toEqual([first.id, second.id, deck[0]!.id]);
    // 日志隐私：第三方（无观察者）只见张数；给牌者/受赠者本人可见牌名与花色点数
    const giveLine = used(a.notes, 'haoshi').find((p) => p.detail.phase === 'give')!;
    expect(giveLine.detail).toMatchObject({ target: poor, count: 3, handCount: 6 });
    expect(giveLine.detail).not.toHaveProperty('cards');
    const hidden = textOf(Notify.CardsObtained, got[0]);
    expect(hidden).toContain('3 张手牌');
    expect(hidden).toContain('好施');
    expect(hidden).not.toContain('【');
    const shownToPoor = textOf(Notify.CardsObtained, got[0], poor);
    expect(shownToPoor).toContain('【');
    expect(shownToPoor).toContain('好施');
    const shownToGiver = textOf(Notify.CardsObtained, got[0], ls);
    expect(shownToGiver).toContain('【');
  });

  it('最少手牌者并列时由鲁肃选择；给牌张数=floor(手牌/2)（7→3、8→4）；指定哪几张由鲁肃选', async () => {
    for (const [start, total, n] of [[3, 7, 3], [4, 8, 4]] as const) {
      const a = haoshiTable(404, 3);
      const ls = a.ls; const p1 = at(a.players, 1); const p2 = at(a.players, 2);
      for (let i = 0; i < start; i += 1) give(a.room, ls, 'jink', Suit.Club, 4 + i);
      give(a.room, p1, 'slash', Suit.Heart, 8);
      give(a.room, p2, 'slash', Suit.Spade, 8); // 并列最少（各 1 张）
      stack(a.room, [['slash', Suit.Spade, 2], ['jink', Suit.Diamond, 3], ['peach', Suit.Club, 4], ['slash', Suit.Heart, 5]]);
      let offeredPlayers: Player[] = [];
      let chosen: Card[] = [];
      const s = scripted({
        invoke: () => true,
        pick: (cands, reason) => {
          if (reason !== 'haoshi') return null;
          offeredPlayers = cands;
          return p2; // 并列时鲁肃选 p2
        },
        cards: (req) => {
          if (req.reason !== 'haoshi') return req.candidates.slice(0, req.min);
          // 选最后 n 张交出去
          chosen = req.candidates.slice(-req.min);
          return chosen;
        },
      });
      ls.agent = s.agent;
      await playPhases(a.room, ls, [Phase.Draw]);
      expect(ls.hand).toHaveLength(total - n); // 7-3=4 / 8-4=4
      expect(offeredPlayers.map((p) => p.id).sort()).toEqual([p1.id, p2.id].sort());
      expect(p2.hand.map((c) => c.id)).toEqual(expect.arrayContaining(chosen.map((c) => c.id)));
      expect(p2.hand).toHaveLength(1 + n);
      expect(p1.hand).toHaveLength(1);
      expect(chosen).toHaveLength(n);
      expect(used(a.notes, 'haoshi').find((p) => p.detail.phase === 'give')?.detail).toMatchObject({ target: p2, count: n });
    }
  });

  it('好施只在鲁肃自己的摸牌阶段生效：其他来源摸牌/他人回合摸牌不触发', async () => {
    const a = haoshiTable(405, 2);
    const ls = a.ls;
    stack(a.room, [['slash', Suit.Spade, 5], ['slash', Suit.Heart, 6]]);
    const inv = scripted({ invoke: () => true });
    ls.agent = inv.agent;
    const drawn = await a.room.drawCards(ls, 1); // drawPhase=false：无中/技能类摸牌
    expect(drawn).toHaveLength(1);
    expect(inv.invoked).toEqual([]);
    // 他人摸牌阶段：鲁肃不是摸牌者
    const other = at(a.players, 1);
    stack(a.room, [['slash', Suit.Spade, 5], ['slash', Suit.Heart, 6]]);
    await playPhases(a.room, other, [Phase.Draw]);
    expect(inv.invoked).toEqual([]);
  });

  it('AI：原本手牌 ≤1 必发动；原本 ≥2 只有在最少手牌者是友方时才发动；给牌挑最低价值且张数恰好', async () => {
    const a = haoshiTable(406, 3);
    const ls = a.ls; const p1 = at(a.players, 1); const p2 = at(a.players, 2);
    ls.role = Role.Loyalist; p1.role = Role.Lord; p2.role = Role.Rebel;
    give(a.room, ls, 'jink', Suit.Club, 4);
    const agent = new AiAgent();
    expect(await agent.askForSkillInvoke(ls, 'haoshi', { handCount: 1 })).toBe(true);
    give(a.room, ls, 'jink', Suit.Diamond, 5); // 原本 2 张
    give(a.room, p1, 'slash', Suit.Heart, 8); // 友方主公 1 张（最少）
    give(a.room, p1, 'slash', Suit.Heart, 9);
    give(a.room, p2, 'slash', Suit.Spade, 8);
    give(a.room, p2, 'slash', Suit.Spade, 9); // p2 2 张
    // 最少者 p1 是友方 → 发动
    expect(await agent.askForSkillInvoke(ls, 'haoshi', { handCount: 2 })).toBe(true);
    // 让敌方 p2 成为唯一最少 → 不发动
    p2.hand.length = 0;
    give(a.room, p2, 'slash', Suit.Spade, 10);
    expect(await agent.askForSkillInvoke(ls, 'haoshi', { handCount: 2 })).toBe(false);
    // 给牌 AI：候选里挑最低价值（杀 < 闪 < 桃）；张数恰为 min
    const peach = give(a.room, ls, 'peach', Suit.Heart, 2);
    const slash = give(a.room, ls, 'slash', Suit.Spade, 3);
    const chosen = await agent.askForCards(ls, { reason: 'haoshi', candidates: [peach, slash], min: 1, max: 1, purpose: 'give', forced: true });
    expect(chosen?.map((c) => c.id)).toEqual([slash.id]);
    void p1; void p2;
  });
});

describe('鲁肃 · 缔盟', () => {
  const dimengTable = (seed: number, count = 3) => {
    const a = table(count, seed);
    const ls = at(a.players, 0);
    landGeneral(ls, 'lusu');
    for (let i = 1; i < count; i += 1) landGeneral(at(a.players, i), 'zhanghe');
    for (const p of a.players) p.agent = silent();
    return { ...a, ls };
  };

  it('出牌阶段限一次：X=|二者手牌数差|，鲁肃弃 X 张牌（手牌+装备区均可），然后原子交换二者全部手牌；不公开牌面', async () => {
    const a = dimengTable(411, 3);
    const ls = a.ls; const A = at(a.players, 1); const B = at(a.players, 2);
    const aCards = [
      give(a.room, A, 'slash', Suit.Spade, 2), give(a.room, A, 'jink', Suit.Heart, 3),
      give(a.room, A, 'peach', Suit.Diamond, 4), give(a.room, A, 'slash', Suit.Club, 5),
    ];
    const bCards = [give(a.room, B, 'peach', Suit.Heart, 9)];
    const h1 = give(a.room, ls, 'jink', Suit.Club, 6);
    const h2 = give(a.room, ls, 'slash', Suit.Spade, 7);
    const weapon = wear(a.room, ls, 'Crossbow', EquipSlot.Weapon, Suit.Diamond, 1);
    A.agent = { ...silent(), askForCardChosen: async () => null };
    B.agent = { ...silent(), askForCardChosen: async () => null };
    let askedDiscard: { count: number; candidates: Card[]; reason?: string } | undefined;
    const s = scripted({
      play: skillOnce('dimeng'),
      pick: (cands, reason) => {
        if (reason !== 'dimeng') return null;
        if (cands.includes(A)) return A;
        if (cands.includes(B)) return B;
        return null;
      },
      discard: (req) => {
        if (req.reason === 'dimeng') {
          askedDiscard = { count: req.count, candidates: req.candidates, reason: req.reason };
          return [weapon, h1, h2].filter((c) => req.candidates.some((x) => x.id === c.id)).slice(0, req.count);
        }
        return req.candidates.slice(0, req.count);
      },
    });
    ls.agent = s.agent;
    ls.phase = Phase.Play; a.room.currentPlayer = ls;
    await playPhases(a.room, ls, [Phase.Play]);
    expect(askedDiscard?.count).toBe(3); // X = |4-1| = 3
    expect(askedDiscard?.candidates.map((c) => c.id).sort()).toEqual([h1.id, h2.id, weapon.id].sort()); // 手牌+装备区皆可弃
    expect(ls.hand).toHaveLength(0);
    expect(ls.equips.size).toBe(0);
    expect(a.room.discardPile.map((c) => c.id)).toEqual(expect.arrayContaining([weapon.id, h1.id, h2.id]));
    // 交换：A 得 B 的 1 张，B 得 A 的 4 张（真实手牌对象易主）
    expect(A.hand.map((c) => c.id)).toEqual(bCards.map((c) => c.id));
    expect(B.hand.map((c) => c.id).sort()).toEqual(aCards.map((c) => c.id).sort());
    for (const c of aCards) { expect(a.room.getCardOwner(c.id)).toBe(B); expect(a.room.getCardPlace(c.id)).toBe('hand'); }
    for (const c of bCards) { expect(a.room.getCardOwner(c.id)).toBe(A); expect(a.room.getCardPlace(c.id)).toBe('hand'); }
    const phases = used(a.notes, 'dimeng').map((p) => p.detail.phase);
    expect(phases).toEqual(['invoke', 'swap']);
    const invoke = used(a.notes, 'dimeng')[0]!;
    expect(invoke.detail).toMatchObject({ x: 3 });
    // 日志：只写张数，不泄露交换手牌的牌面；弃牌明细仍逐张公开
    const log = a.notes.flatMap((n) => logEntries(n.type, n.payload)).map((e) => e.text).join('\n');
    expect(log).toContain('缔盟');
    expect(log).toContain('交换手牌');
    expect(log).toContain('4 张 → 1 张');
    expect(log).toContain('1 张 → 4 张');
    expect(log).toContain('弃置');
    for (const c of [...aCards, ...bCards]) expect(log).not.toContain(cardLabel(c)); // 交换的手牌牌面不公开
    // 交换不产生任何 CardsObtained 通知
    expect(ofType(a.notes, Notify.CardsObtained)).toHaveLength(0);
    // 每阶段限一次：下一次出牌询问无 dimeng；历史在阶段内已记
    expect(s.plays[0]!.activeSkills.some((o) => o.skill === 'dimeng')).toBe(true);
    expect(s.plays.slice(1).every((p) => !p.activeSkills.some((o) => o.skill === 'dimeng'))).toBe(true);
  });

  it('X=0：两名手牌数相同的角色可直接发动、不弃任何牌；交换后张数互换算对', async () => {
    const a = dimengTable(412, 3);
    const ls = a.ls; const A = at(a.players, 1); const B = at(a.players, 2);
    const aCards = [give(a.room, A, 'slash', Suit.Spade, 2), give(a.room, A, 'jink', Suit.Heart, 3)];
    const bCards = [give(a.room, B, 'peach', Suit.Diamond, 4), give(a.room, B, 'slash', Suit.Club, 5)];
    const s = scripted({
      play: skillOnce('dimeng'),
      pick: (cands, reason) => (reason === 'dimeng' ? (cands.includes(A) ? A : cands.includes(B) ? B : null) : null),
      discard: () => {
        throw new Error('X=0 不应要求弃牌');
      },
    });
    ls.agent = s.agent;
    ls.phase = Phase.Play; a.room.currentPlayer = ls;
    expect(a.room.activeSkillsOf(ls).some((o) => o.skill === 'dimeng')).toBe(true); // 鲁肃 0 张牌也可发动
    await playPhases(a.room, ls, [Phase.Play]);
    expect(A.hand.map((c) => c.id).sort()).toEqual(bCards.map((c) => c.id).sort());
    expect(B.hand.map((c) => c.id).sort()).toEqual(aCards.map((c) => c.id).sort());
    expect(a.room.discardPile).toHaveLength(0);
    expect(used(a.notes, 'dimeng')[0]?.detail).toMatchObject({ x: 0 });
    expect(used(a.notes, 'dimeng')).toHaveLength(2);
  });

  it('可弃牌数不足（手牌+装备 < 差值）不能选该对；第二名候选按可行差值实时筛选', async () => {
    // 鲁肃只有 1 张手牌（预算 1）。A=4 张、B=1 张、C=3 张：A-C 差 1 可行，A-B 差 3 不行，B-C 差 2 不行
    const a = dimengTable(413, 4);
    const ls = a.ls; const A = at(a.players, 1); const B = at(a.players, 2); const C = at(a.players, 3);
    give(a.room, ls, 'jink', Suit.Club, 4);
    for (let i = 0; i < 4; i += 1) give(a.room, A, 'slash', Suit.Spade, 2 + i);
    give(a.room, B, 'peach', Suit.Heart, 9);
    for (let i = 0; i < 3; i += 1) give(a.room, C, 'jink', Suit.Diamond, 5 + i);
    const firstSeen: number[] = [];
    const secondSeen: number[] = [];
    let call = 0;
    const s = scripted({
      play: skillOnce('dimeng'),
      pick: (cands, reason) => {
        if (reason !== 'dimeng') return null;
        call += 1;
        if (call === 1) { firstSeen.push(...cands.map((p) => p.seat)); return cands.includes(A) ? A : null; }
        secondSeen.push(...cands.map((p) => p.seat));
        return cands.includes(C) ? C : null;
      },
      discard: (req) => req.candidates.slice(0, req.count),
    });
    ls.agent = s.agent;
    ls.phase = Phase.Play; a.room.currentPlayer = ls;
    await playPhases(a.room, ls, [Phase.Play]);
    expect(firstSeen.sort()).toEqual([1, 3]); // B(座位2) 没有任何可行搭档 → 不出现在第一选候选
    expect(secondSeen).toEqual([3]); // 选 A 后只有 C 满足 |4-3|=1 ≤ 1
    expect(used(a.notes, 'dimeng')[0]?.detail).toMatchObject({ x: 1 });
    expect(A.hand).toHaveLength(3);
    expect(C.hand).toHaveLength(4);
    expect(B.hand).toHaveLength(1);

    // 预算 0（空手空装）且所有人手牌数不同：没有任何可行对 → 不出按钮
    const b = dimengTable(414, 3);
    const A2 = at(b.players, 1); const B2 = at(b.players, 2);
    for (let i = 0; i < 3; i += 1) give(b.room, A2, 'slash', Suit.Spade, 2 + i);
    give(b.room, B2, 'peach', Suit.Heart, 9);
    b.ls.phase = Phase.Play;
    expect(b.room.activeSkillsOf(b.ls).some((o) => o.skill === 'dimeng')).toBe(false);
  });

  it('取消选人（第一/第二名）不写次数、不弃牌、不交换', async () => {
    for (const cancelAt of [1, 2] as const) {
      const a = dimengTable(415, 3);
      const ls = a.ls; const A = at(a.players, 1); const B = at(a.players, 2);
      const aCards = [give(a.room, A, 'slash', Suit.Spade, 2), give(a.room, A, 'jink', Suit.Heart, 3)];
      give(a.room, B, 'peach', Suit.Diamond, 4);
      const cost = give(a.room, ls, 'jink', Suit.Club, 6);
      let call = 0;
      const s = scripted({
        play: skillOnce('dimeng'),
        pick: (cands, reason) => {
          if (reason !== 'dimeng') return null;
          call += 1;
          if (call === cancelAt) return null;
          return cands.includes(A) ? A : null;
        },
        discard: () => [cost],
      });
      ls.agent = s.agent;
      ls.phase = Phase.Play; a.room.currentPlayer = ls;
      await playPhases(a.room, ls, [Phase.Play]);
      expect(used(a.notes, 'dimeng'), `cancelAt=${cancelAt}`).toEqual([]);
      expect(ls.hand.map((c) => c.id)).toEqual([cost.id]);
      expect(A.hand.map((c) => c.id)).toEqual(aCards.map((c) => c.id));
      expect(B.hand).toHaveLength(1);
      expect(ofType(a.notes, Notify.CardsDiscarded)).toHaveLength(0);
    }
  });

  it('原子交换与失去手牌事件：陆逊换走最后手牌且对方原本空手 → 连营触发摸 1；双方都有手牌则不触发连营', async () => {
    const a = dimengTable(416, 3);
    const ls = a.ls; const A = at(a.players, 1); const B = at(a.players, 2);
    landGeneral(A, 'luxun'); // 谦逊 + 连营
    const aCards = [give(a.room, A, 'slash', Suit.Spade, 2), give(a.room, A, 'jink', Suit.Heart, 3)];
    give(a.room, ls, 'jink', Suit.Club, 6); give(a.room, ls, 'jink', Suit.Club, 7); // 鲁肃预算 2，够付 |2-0|
    const drawn = stack(a.room, [['peach', Suit.Club, 9]]);
    A.agent = scripted({ invoke: (skill) => skill === 'lianying' }).agent;
    const s = scripted({
      play: skillOnce('dimeng'),
      pick: (cands, reason) => (reason === 'dimeng' ? (cands.includes(A) ? A : cands.includes(B) ? B : null) : null),
    });
    ls.agent = s.agent;
    ls.phase = Phase.Play; a.room.currentPlayer = ls;
    await playPhases(a.room, ls, [Phase.Play]);
    expect(B.hand.map((c) => c.id).sort()).toEqual(aCards.map((c) => c.id).sort());
    expect(used(a.notes, 'lianying')).toHaveLength(1); // A 失去全部手牌、换后为空 → 连营
    expect(A.hand.map((c) => c.id)).toEqual([drawn[0]!.id]);

    // 双方都有手牌：互换后陆逊手里仍有牌（对方的）→ 不触发连营
    const b = dimengTable(417, 3);
    const ls2 = b.ls; const A2 = at(b.players, 1); const B2 = at(b.players, 2);
    landGeneral(A2, 'luxun');
    give(b.room, A2, 'slash', Suit.Spade, 2); give(b.room, A2, 'jink', Suit.Heart, 3);
    give(b.room, B2, 'peach', Suit.Diamond, 4);
    stack(b.room, [['slash', Suit.Club, 9]]);
    const inv = scripted({ invoke: (skill) => skill === 'lianying' });
    A2.agent = inv.agent;
    const a2Ids = A2.hand.map((c) => c.id);
    const b2Id = B2.hand[0]!.id;
    const s2 = scripted({
      play: skillOnce('dimeng'),
      pick: (cands, reason) => (reason === 'dimeng' ? (cands.includes(A2) ? A2 : cands.includes(B2) ? B2 : null) : null),
      discard: (req) => req.candidates.slice(0, req.count),
    });
    ls2.agent = s2.agent;
    give(b.room, ls2, 'jink', Suit.Club, 6); // 预算 1，|2-1|=1
    ls2.phase = Phase.Play; b.room.currentPlayer = ls2;
    await playPhases(b.room, ls2, [Phase.Play]);
    expect(A2.hand.map((c) => c.id)).toEqual([b2Id]); // 陆逊换得对方 1 张，手牌不为空
    expect(B2.hand.map((c) => c.id).sort()).toEqual(a2Ids.sort());
    expect(inv.invoked.filter((k) => k === 'lianying')).toEqual([]); // 没有「失去最后一张手牌」的时点
    expect(used(b.notes, 'lianying')).toEqual([]);
  });

  it('AI：敌方手多 ↔ 非敌方手少 且差值可负担才发动；1v1 无两名其他角色永不发动', async () => {
    const a = dimengTable(418, 4);
    const ls = a.ls; const lord = at(a.players, 1); const poor = at(a.players, 2); const mid = at(a.players, 3);
    ls.role = Role.Rebel; lord.role = Role.Lord; poor.role = Role.Renegade; mid.role = Role.Loyalist;
    for (let i = 0; i < 4; i += 1) give(a.room, lord, 'slash', Suit.Spade, 2 + i); // 敌方主公 4 张
    give(a.room, poor, 'peach', Suit.Heart, 9); // 非敌方 1 张
    give(a.room, mid, 'jink', Suit.Club, 5); give(a.room, mid, 'jink', Suit.Club, 6); // 2 张
    give(a.room, ls, 'jink', Suit.Diamond, 7); give(a.room, ls, 'jink', Suit.Diamond, 8); give(a.room, ls, 'jink', Suit.Diamond, 9); // 预算 3
    ls.phase = Phase.Play; a.room.currentPlayer = ls;
    const agent = new AiAgent();
    const choice = await agent.askForPlayAction(ls, { candidates: [], activeSkills: a.room.activeSkillsOf(ls) });
    expect(choice).toEqual({ skill: 'dimeng' });
    // AI 选人：先敌方手多者(lord)，再其可行搭档里非敌方手少者(poor)
    const first = await agent.askForPlayerChosen(ls, [lord, poor, mid], 'dimeng');
    expect(first).toBe(lord);
    const second = await agent.askForPlayerChosen(ls, [poor, mid], 'dimeng');
    expect(second).toBe(poor);
    // 1v1：只有一名其他角色 → 不可发动
    const b = dimengTable(419, 2);
    landGeneral(at(b.players, 1), 'zhanghe');
    give(b.room, b.ls, 'jink', Suit.Heart, 3);
    b.ls.phase = Phase.Play;
    expect(b.room.activeSkillsOf(b.ls).some((o) => o.skill === 'dimeng')).toBe(false);
  });
});

describe('张昭＆张纮 · 固政', () => {
  const guzhengTable = (seed: number, count = 3) => {
    const a = table(count, seed);
    const ez = at(a.players, 0);
    landGeneral(ez, 'erzhang'); // zhijian + guzheng
    for (let i = 1; i < count; i += 1) landGeneral(at(a.players, i), 'zhanghe');
    for (const p of a.players) p.agent = silent();
    return { ...a, ez };
  };

  it('其他角色弃牌阶段结束：返还其中一张手牌给该角色，并获得其余此阶段弃置的手牌；牌面公开', async () => {
    const a = guzhengTable(421, 3);
    const ez = a.ez; const d = at(a.players, 1);
    const cards = [
      give(a.room, d, 'slash', Suit.Spade, 2), give(a.room, d, 'jink', Suit.Heart, 3),
      give(a.room, d, 'peach', Suit.Diamond, 4), give(a.room, d, 'slash', Suit.Club, 5),
      give(a.room, d, 'jink', Suit.Spade, 6), give(a.room, d, 'peach', Suit.Heart, 7),
    ]; // 手牌 6、体力上限 4 → 弃 2 张
    let asked: { target: Player; count: number } | undefined;
    d.agent = { ...silent(), askForDiscard: async (_p, _req) => [cards[0]!, cards[1]!] }; // 弃 ♠2杀、♥3闪
    let offeredVisible: Card[] = [];
    ez.agent = {
      ...silent(),
      askForSkillInvoke: async (_p, skill, data) => {
        if (skill === 'guzheng') asked = data as { target: Player; count: number };
        return skill === 'guzheng';
      },
      askForCardChosen: async (_p, req) => {
        offeredVisible = [...req.visible];
        expect(req.reason).toBe('guzheng');
        expect(req.handCount).toBe(0);
        return req.visible.find((c) => c.id === cards[1]!.id) ?? null; // 返还 ♥3闪
      },
    };
    await playPhases(a.room, d, [Phase.Discard]);
    expect(asked).toMatchObject({ target: d, count: 2 });
    expect(d.hand.map((c) => c.id).sort()).toEqual([cards[1]!.id, cards[2]!.id, cards[3]!.id, cards[4]!.id, cards[5]!.id].sort());
    expect(ez.hand.map((c) => c.id)).toEqual([cards[0]!.id]); // 获得其余（♠2杀）
    expect(a.room.discardPile.filter((c) => c.id === cards[0]!.id || c.id === cards[1]!.id)).toHaveLength(0);
    expect(offeredVisible.map((c) => c.id).sort()).toEqual([cards[0]!.id, cards[1]!.id].sort());
    const phases = used(a.notes, 'guzheng').map((p) => p.detail.phase);
    expect(phases).toEqual(['invoke', 'return', 'gain']);
    const lines = used(a.notes, 'guzheng').map((p) => textOf(Notify.SkillUsed, p));
    expect(lines[0]).toContain('固政');
    expect(lines[0]).toContain(d.name);
    expect(lines[1]).toContain('【闪】♥3');
    expect(lines[1]).toContain(d.name);
    expect(lines[2]).toContain('【杀】♠2');
    expect(phases.join(',')).not.toMatch(/undefined/);
  });

  it('只记录弃牌阶段因上限弃置且实际进入弃牌堆的手牌：不含装备区/其他阶段弃牌/其他原因；已被移走的跳过', async () => {
    // 其他阶段弃牌不计入：预先把一张牌在出牌阶段弃掉，再进入弃牌阶段
    const a = guzhengTable(422, 3);
    const ez = a.ez; const d = at(a.players, 1);
    const pre = give(a.room, d, 'slash', Suit.Club, 1);
    await a.room.discardCards(d, [pre], { reason: MoveReason.Discard, playerId: d.name, skillName: 'test' });
    const cards = [
      give(a.room, d, 'slash', Suit.Spade, 2), give(a.room, d, 'jink', Suit.Heart, 3),
      give(a.room, d, 'peach', Suit.Diamond, 4), give(a.room, d, 'slash', Suit.Club, 5),
      give(a.room, d, 'jink', Suit.Spade, 6),
    ]; // 手牌 5 → 弃 1 张
    const horse = wear(a.room, d, 'ChiTu', EquipSlot.OffensiveHorse, Suit.Heart, 5); // 装备区不参与弃牌/记录
    d.agent = { ...silent(), askForDiscard: async () => [cards[0]!] };
    let seen: number[] = [];
    ez.agent = {
      ...silent(),
      askForSkillInvoke: async () => true,
      askForCardChosen: async (_p, req) => {
        seen = req.visible.map((c) => c.id);
        return req.visible[0] ?? null;
      },
    };
    await playPhases(a.room, d, [Phase.Discard]);
    expect(seen).toEqual([cards[0]!.id]); // 只有本阶段因上限弃的 1 张；不含出牌阶段弃的 pre，也不含装备
    expect(seen).not.toContain(pre.id);
    expect(seen).not.toContain(horse.id);
    expect(d.equips.get(EquipSlot.OffensiveHorse)?.id).toBe(horse.id);
    expect(ez.hand).toHaveLength(0); // 只有一张且已返还，没有「其余」
    expect(used(a.notes, 'guzheng').map((p) => p.detail.phase)).toEqual(['invoke', 'return']);
    expect(a.room.discardPile.map((c) => c.id)).toContain(pre.id); // pre 仍在弃牌堆，但不属于固政范围
  });

  it('记录的牌在阶段结束前被移出弃牌堆：只处理此刻仍在弃牌堆的；全部不在则不询问', async () => {
    const a = guzhengTable(423, 3);
    const ez = a.ez; const d = at(a.players, 1); const thief = at(a.players, 2);
    const c1 = give(a.room, d, 'slash', Suit.Spade, 2);
    const c2 = give(a.room, d, 'jink', Suit.Heart, 3);
    give(a.room, d, 'peach', Suit.Diamond, 4);
    for (let i = 0; i < 3; i += 1) give(a.room, d, 'slash', Suit.Club, 5 + i);
    d.agent = { ...silent(), askForDiscard: async () => [c1, c2] }; // 手牌 6、体力上限 4 → 弃 2 张：c1,c2
    // 直接驱动：设置阶段并调用 discardExcess，再模拟别的技能把 c1 从弃牌堆拿走
    d.phase = Phase.Discard;
    await discardExcess(a.room, d);
    // 把 c1 从弃牌堆移给 thief（模拟阶段结束前被别的技能取走）
    expect(a.room.peekDiscardPhaseCards(d).map((c) => c.id)).toEqual([c1.id, c2.id]);
    await obtainCard(a.room, thief, c1, { reason: MoveReason.GetCard, playerId: thief.name, skillName: 'test' });
    let seen: number[] = [];
    let asked = false;
    ez.agent = {
      ...silent(),
      askForSkillInvoke: async () => { asked = true; return true; },
      askForCardChosen: async (_p, req) => { seen = req.visible.map((c) => c.id); return req.visible[0] ?? null; },
    };
    await a.room.trigger(Event.PhaseEnd, undefined, d);
    expect(asked).toBe(true);
    expect(seen).toEqual([c2.id]); // c1 已不在弃牌堆：不返还也不获得
    expect(d.hand.map((c) => c.id)).toContain(c2.id);
    expect(thief.hand.map((c) => c.id)).toEqual([c1.id]);
    expect(ez.hand).toHaveLength(0);
    expect(used(a.notes, 'guzheng').map((p) => p.detail.phase)).toEqual(['invoke', 'return']);
    // 全部被移走：不询问
    const b = guzhengTable(424, 3);
    const ez2 = b.ez; const d2 = at(b.players, 1); const t2 = at(b.players, 2);
    for (let i = 0; i < 6; i += 1) give(b.room, d2, 'jink', Suit.Club, 2 + i);
    d2.phase = Phase.Discard;
    d2.agent = { ...silent(), askForDiscard: async () => [d2.hand[0]!, d2.hand[1]!] };
    await discardExcess(b.room, d2);
    const recorded = b.room.peekDiscardPhaseCards(d2).map((c) => c.id);
    for (const id of recorded) await obtainCard(b.room, t2, b.room.getCard(id)!, { reason: MoveReason.GetCard, playerId: t2.name, skillName: 'test' });
    let asked2 = false;
    ez2.agent = { ...silent(), askForSkillInvoke: async () => { asked2 = true; return true; } };
    await b.room.trigger(Event.PhaseEnd, undefined, d2);
    expect(asked2).toBe(false);
    expect(used(b.notes, 'guzheng')).toEqual([]);
  });

  it('自己的弃牌阶段不触发；拒绝发动则不返还也不获得，记录清空不复活；没有弃牌的阶段结束不询问', async () => {
    const a = guzhengTable(425, 3);
    const ez = a.ez; const other = at(a.players, 1);
    for (let i = 0; i < 6; i += 1) give(a.room, ez, 'jink', Suit.Club, 2 + i); // 二张 3 体力上限 → 弃 6-3=3 张
    ez.agent = { ...silent(), askForDiscard: async (_p, req) => req.candidates.slice(0, req.count) };
    await playPhases(a.room, ez, [Phase.Discard]);
    expect(ez.hand).toHaveLength(3); // 正常弃 3 张到弃牌堆；自己的弃牌阶段固政不发动
    expect(ofType(a.notes, Notify.CardsObtained)).toHaveLength(0);
    expect(used(a.notes, 'guzheng')).toEqual([]);
    expect(a.room.peekDiscardPhaseCards(ez)).toEqual([]); // 自己的记录被清掉，不留给以后
    void other;

    // 他人拒绝发动：弃牌留弃牌堆，记录清空
    const b = guzhengTable(426, 3);
    const ez2 = b.ez; const d = at(b.players, 1);
    for (let i = 0; i < 6; i += 1) give(b.room, d, 'jink', Suit.Club, 2 + i);
    d.agent = { ...silent(), askForDiscard: async () => [d.hand[0]!, d.hand[1]!] };
    let invoked = 0;
    ez2.agent = { ...silent(), askForSkillInvoke: async (_p, skill) => { invoked += 1; return skill === 'guzheng' ? false : false; } };
    await playPhases(b.room, d, [Phase.Discard]);
    expect(invoked).toBe(1);
    expect(ez2.hand).toHaveLength(0);
    expect(d.hand).toHaveLength(4);
    expect(b.room.peekDiscardPhaseCards(d)).toEqual([]);
    expect(used(b.notes, 'guzheng')).toEqual([]);
    // 之后没有弃牌的阶段结束：不询问
    const c = guzhengTable(427, 3);
    const d3 = at(c.players, 1);
    give(c.room, d3, 'jink', Suit.Club, 2);
    let called = false;
    c.ez.agent = { ...silent(), askForSkillInvoke: async () => { called = true; return true; } };
    await playPhases(c.room, d3, [Phase.Discard]);
    expect(called).toBe(false);
    expect(used(c.notes, 'guzheng')).toEqual([]);
  });

  it('AI：弃牌堆里选返还牌——友方返还最有价值的牌、敌方只还最不值钱的；发动时其余全收', async () => {
    const a = guzhengTable(428, 3);
    const ez = a.ez; const lord = at(a.players, 1);
    ez.role = Role.Loyalist; lord.role = Role.Lord;
    const slash = give(a.room, lord, 'slash', Suit.Spade, 2);
    const peach = give(a.room, lord, 'peach', Suit.Heart, 3);
    const agent = new AiAgent();
    const allyPick = await agent.askForCardChosen(ez, { target: lord, visible: [slash, peach], handCount: 0, reason: 'guzheng' });
    expect(allyPick?.id).toBe(peach.id); // 友方：返还桃
    ez.role = Role.Rebel; // 主公成为敌方
    const enemyPick = await agent.askForCardChosen(ez, { target: lord, visible: [slash, peach], handCount: 0, reason: 'guzheng' });
    expect(enemyPick?.id).toBe(slash.id); // 敌方：只还杀，桃收走
  });
});

void moveCardsAtomic;
