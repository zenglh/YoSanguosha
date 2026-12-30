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
  Room,
  Suit,
  grantGeneralSkills,
  landGeneral,
  playPhases,
} from '../src/engine';
import type { Card, CardCandidate } from '../src/engine';
import { askText } from './support/legacy-prompt-adapter';
import { give, ofType, scripted, silent, stack, table, used } from './m2-batch6-helpers';

/**
 * phase35 HJ（火攻实体花色 / 火计 AI 目标与成本）、GX（观星 AI 自判定与置底）、
 * DL-02（行殇后 Died 遗牌）与 DL-03（断粮/单目标有害牌全目标枚举）回归。
 */

function at<T>(ps: readonly T[], i: number): T {
  const p = ps[i];
  if (p === undefined) throw new Error(`no player ${i}`);
  return p;
}
function quiet(players: readonly Player[]): void {
  for (const p of players) p.agent = silent();
}
const huojiCands = (room: Room, player: Player): CardCandidate[] =>
  room.usableCardsOf(player).filter((c) => c.card.viewAsSkill === 'huoji');
const duanliangCands = (room: Room, player: Player): CardCandidate[] =>
  room.usableCardsOf(player).filter((c) => c.card.viewAsSkill === 'duanliang');

// ════════════════════════════════════════════════════════════════════════════
// HJ-01 火攻同花色用实体花色（红颜只影响判定，不转换展示牌/手牌）
// ════════════════════════════════════════════════════════════════════════════

describe('HJ-01 火攻同花色按实体花色：小乔展示实体♠不被红颜当♥', () => {
  const setup = (seed: number) => {
    const t = table(2, seed);
    quiet(t.players);
    const wl = at(t.players, 0);
    const xq = at(t.players, 1);
    landGeneral(wl, 'wolong'); // bazhen + kanpo + huoji
    landGeneral(xq, 'xiaoqiao'); // hongyan + tianxiang
    wl.role = Role.Rebel;
    xq.role = Role.Lord;
    wl.phase = Phase.Play;
    return { ...t, wl, xq };
  };
  const fireCardOf = (room: Room, wl: Player, subId: number): Card => {
    const cand = huojiCands(room, wl).find((c) => c.card.subcards?.[0] === subId);
    if (!cand) throw new Error('no huoji candidate for subcard');
    return cand.card;
  };

  it('小乔强制展示♠8【闪】，卧龙子牌♥杀后余牌仅♥（♥闪/♥杀）→ 不询问同花色成本、no-discard 实体 suit=spade、无伤害', async () => {
    const { room, notes, wl, xq } = setup(3801);
    const sub = give(room, wl, 'slash', Suit.Heart, 7);
    give(room, wl, 'jink', Suit.Heart, 2);
    give(room, wl, 'slash', Suit.Heart, 9);
    const spadeShow = give(room, xq, 'jink', Suit.Spade, 8);
    give(room, xq, 'peach', Suit.Heart, 3);
    const costAsked: SelectCardsLike[] = [];
    xq.agent = scripted({
      cards: (req) => {
        if (req.reason === 'huoji-reveal') return [-1, -1].includes(-1) ? (req.candidates.find((c) => c.id === spadeShow.id) ? [spadeShow] : [req.candidates[0]!]) : req.candidates.slice(0, req.min);
        return req.candidates.slice(0, req.min);
      },
    }).agent;
    wl.agent = scripted({
      cards: (req) => {
        if (req.reason === 'huoji') {
          costAsked.push({ reason: req.reason, candidates: [...req.candidates] });
          return [req.candidates[0]!];
        }
        return req.candidates.slice(0, req.min);
      },
    }).agent;
    const card = fireCardOf(room, wl, sub.id);
    await room.useCard({ from: wl, card, to: [xq], reason: 'play' });
    const revealed = ofType<{ cards: Card[] }>(notes, Notify.CardsRevealed)[0]!;
    expect(revealed.cards[0]).toMatchObject({ id: spadeShow.id, suit: Suit.Spade });
    expect(costAsked).toHaveLength(0); // 不再把♥当同花色
    const u = used(notes, 'huoji')[0]!;
    expect(u.detail).toMatchObject({ phase: 'no-discard', suit: Suit.Spade, revealed: expect.objectContaining({ id: spadeShow.id }) });
    expect((u.detail.suit as string)).not.toBe('heart');
    expect(xq.hp).toBe(3);
    expect(ofType(notes, Notify.DamageTaken)).toHaveLength(0);
    // ♥手牌未被要求/弃置
    expect(wl.hand).toHaveLength(2);
  });

  it('小乔展示♠8，卧龙余牌有♠杀/♠闪（另有♥）→ 成本候选仅♠实体牌，弃♠造成 1 点火焰伤害', async () => {
    const { room, notes, wl, xq } = setup(3802);
    const sub = give(room, wl, 'slash', Suit.Heart, 7);
    const spadeSlash = give(room, wl, 'slash', Suit.Spade, 8);
    give(room, wl, 'jink', Suit.Spade, 10);
    give(room, wl, 'jink', Suit.Heart, 2); // ♥不应进候选
    const spadeShow = give(room, xq, 'jink', Suit.Spade, 8);
    give(room, xq, 'peach', Suit.Heart, 3);
    let seen: Array<{ suit: Suit; objectName: string }> = [];
    let seenDataSuit: string | undefined;
    xq.agent = scripted({ cards: (req) => (req.reason === 'huoji-reveal' ? [spadeShow] : req.candidates.slice(0, req.min)) }).agent;
    wl.agent = scripted({
      cards: (req) => {
        if (req.reason === 'huoji') {
          seen = req.candidates.map((c) => ({ suit: c.suit, objectName: c.objectName }));
          seenDataSuit = (req.data as { suit?: string } | undefined)?.suit;
          return [spadeSlash];
        }
        return req.candidates.slice(0, req.min);
      },
    }).agent;
    stack(room, [['slash', Suit.Club, 3, CardType.Basic]]);
    const card = fireCardOf(room, wl, sub.id);
    await room.useCard({ from: wl, card, to: [xq], reason: 'play' });
    expect(seenDataSuit).toBe('spade');
    expect(seen.length).toBe(2);
    expect(seen.every((c) => c.suit === Suit.Spade)).toBe(true); // 仅♠候选；♥不进
    expect(room.getCardPlace(spadeSlash.id)).toBe(Place.DiscardPile);
    expect(wl.hand.map((c) => c.suit).sort()).toEqual([Suit.Heart, Suit.Spade].sort()); // ♥闪保留、♠闪保留
    const discarded = ofType<{ player: Player; cards: Card[]; skill?: string }>(notes, Notify.CardsDiscarded)
      .filter((d) => d.skill === 'huoji')[0]!;
    expect(discarded.cards.map((c) => c.id)).toEqual([spadeSlash.id]);
    expect(discarded.cards[0]!.suit).toBe(Suit.Spade);
    expect(xq.hp).toBe(2); // 3→2 真实火焰伤害
    const dmg = ofType<{ to: Player; nature: string; amount: number }>(notes, Notify.DamageTaken)[0]!;
    expect(dmg).toMatchObject({ to: xq, amount: 1, nature: DamageNature.Fire });
  });

  it('小乔展示♥桃（实体♥）仍按♥匹配：卧龙弃♥闪造成伤害；UI 提示展示牌♠/♥ 与实体一致', async () => {
    const { room, notes, wl, xq } = setup(3803);
    const sub = give(room, wl, 'slash', Suit.Heart, 7);
    const heartJink = give(room, wl, 'jink', Suit.Heart, 2);
    const heartPeach = give(room, xq, 'peach', Suit.Heart, 3);
    give(room, xq, 'jink', Suit.Spade, 8);
    let seen: Suit[] = [];
    xq.agent = scripted({ cards: (req) => (req.reason === 'huoji-reveal' ? [heartPeach] : req.candidates.slice(0, req.min)) }).agent;
    wl.agent = scripted({
      cards: (req) => {
        if (req.reason === 'huoji') {
          seen = req.candidates.map((c) => c.suit);
          // UI 提示：展示牌应与候选同为实体♥
          const ui = askText({ kind: 'select-cards', player: wl, req }, wl).text;
          expect(ui).toContain('【桃】♥3');
          expect(ui).toContain('同花色');
          expect(ui).not.toContain('♠');
          return [heartJink];
        }
        return req.candidates.slice(0, req.min);
      },
    }).agent;
    stack(room, [['slash', Suit.Club, 3, CardType.Basic]]);
    const card = fireCardOf(room, wl, sub.id);
    await room.useCard({ from: wl, card, to: [xq], reason: 'play' });
    expect(seen).toEqual([Suit.Heart]);
    expect(xq.hp).toBe(2);
    const disc = ofType<{ player: Player; cards: Card[]; skill?: string }>(notes, Notify.CardsDiscarded)
      .filter((d) => d.skill === 'huoji')[0]!;
    expect(disc.cards.map((c) => c.id)).toEqual([heartJink.id]);
    // UI 提示：展示♠时文本展示实体♠（不是♥）
    const uiSpade = askText(
      {
        kind: 'select-cards', player: wl,
        req: {
          reason: 'huoji', candidates: [heartJink], min: 1, max: 1, purpose: 'cost',
          data: { target: xq, revealed: { id: 999, objectName: 'jink', suit: Suit.Spade, number: 8, type: CardType.Basic } as Card, suit: Suit.Spade },
        },
      },
      wl,
    ).text;
    expect(uiSpade).toContain('【闪】♠8');
    expect(uiSpade).not.toContain('♥8');
  });
});

type SelectCardsLike = { reason: string; candidates: Card[] };

// ════════════════════════════════════════════════════════════════════════════
// HJ-AI1 / DL-03 火计与断粮目标全枚举：未知在前、已知敌在后 → 打敌
// ════════════════════════════════════════════════════════════════════════════

describe('HJ-AI1 火计 AI 目标全枚举：已知敌方优先于行动序在前的未知者', () => {
  it('3 人卧龙反贼：P1 内奸(未知，行动序在前)与 P2 主公(明敌)均有手牌，两张♥杀火计只打主公', async () => {
    const a = table(3, 3810);
    quiet(a.players);
    const wl = at(a.players, 0);
    const p1 = at(a.players, 1);
    const lord = at(a.players, 2);
    landGeneral(wl, 'wolong');
    wl.role = Role.Rebel;
    p1.role = Role.Renegade;
    lord.role = Role.Lord;
    wl.phase = Phase.Play;
    a.room.currentPlayer = wl;
    give(a.room, wl, 'slash', Suit.Heart, 7);
    give(a.room, wl, 'slash', Suit.Heart, 9);
    give(a.room, p1, 'jink', Suit.Club, 2);
    give(a.room, lord, 'slash', Suit.Heart, 5);
    const agent = new AiAgent();
    wl.agent = agent;
    p1.agent = silent();
    lord.agent = new AiAgent();
    // 引擎原始候选 targets 仍只带行动序首个（P1）；AI 不应受其限制
    const raw = huojiCands(a.room, wl);
    expect(raw.length).toBeGreaterThan(0);
    for (const c of raw) expect(c.targets.map((t) => t.seat)).toEqual([1]);
    stack(a.room, [['slash', Suit.Club, 3, CardType.Basic], ['slash', Suit.Club, 4, CardType.Basic]]);
    const action = await agent.askForPlayAction(wl, { candidates: a.room.usableCardsOf(wl), activeSkills: [] });
    expect(action).not.toBeNull();
    if (!action || !('card' in action)) throw new Error('AI 未选择火计');
    expect(action.card.objectName).toBe('fire_attack');
    expect(action.card.viewAsSkill).toBe('huoji');
    expect(action.targets.map((t) => t.seat)).toEqual([2]); // 主公 P2，非未知 P1
    await a.room.useCard({ from: wl, card: action.card, to: action.targets, reason: 'play' });
    const dmg = ofType<{ to: Player; nature: string }>(a.notes, Notify.DamageTaken).filter((d) => d.nature === DamageNature.Fire);
    expect(dmg.map((d) => d.to.seat)).toEqual([2]);
    expect(lord.hp).toBe(3);
    expect(p1.hp).toBe(4);
  });

  it('只有友方（主公）有手牌：火计不发动', async () => {
    const a = table(2, 3811);
    quiet(a.players);
    const wl = at(a.players, 0);
    const lord = at(a.players, 1);
    landGeneral(wl, 'wolong');
    wl.role = Role.Loyalist;
    lord.role = Role.Lord;
    wl.phase = Phase.Play;
    give(a.room, wl, 'slash', Suit.Heart, 7);
    give(a.room, lord, 'jink', Suit.Heart, 5);
    const agent = new AiAgent();
    wl.agent = agent;
    const cands = huojiCands(a.room, wl);
    expect(cands.length).toBeGreaterThan(0);
    expect(await agent.askForPlayAction(wl, { candidates: a.room.usableCardsOf(wl), activeSkills: [] })).toBeNull();
    expect(await agent.askForUseCard(wl, { candidates: cands })).toBeNull();
  });

  it('多目标一敌一未知时敌方残血加分：敌方 hp1 比 hp4 更值得（同一选敌逻辑）', async () => {
    const build = (seed: number, lordHp: number) => {
      const a = table(3, seed);
      quiet(a.players);
      const wl = at(a.players, 0);
      const p1 = at(a.players, 1);
      const lord = at(a.players, 2);
      landGeneral(wl, 'wolong');
      wl.role = Role.Rebel;
      p1.role = Role.Renegade;
      lord.role = Role.Lord;
      lord.setHp(lordHp);
      wl.phase = Phase.Play;
      a.room.currentPlayer = wl;
      give(a.room, wl, 'slash', Suit.Heart, 7);
      give(a.room, wl, 'slash', Suit.Heart, 9);
      give(a.room, p1, 'jink', Suit.Club, 2);
      give(a.room, lord, 'slash', Suit.Heart, 5);
      return { ...a, wl, p1, lord };
    };
    const r1 = build(3812, 4);
    const action1 = await new AiAgent().askForPlayAction(r1.wl, { candidates: r1.room.usableCardsOf(r1.wl), activeSkills: [] });
    expect(action1 && 'card' in action1 && action1.targets.map((t) => t.seat)).toEqual([2]);
    const r2 = build(3813, 1);
    const action2 = await new AiAgent().askForPlayAction(r2.wl, { candidates: r2.room.usableCardsOf(r2.wl), activeSkills: [] });
    expect(action2 && 'card' in action2 && action2.targets.map((t) => t.seat)).toEqual([2]);
  });
});

describe('DL-03 断粮 AI 目标全枚举：未知在前真敌在后打敌；只有友方不用；净分>0', () => {
  it('① 忠臣徐晃仅♣4黑【闪】做断粮：引擎贪心只给友方主公，AI 自行选合法真反贼（未知非友方）为目标', async () => {
    const a = table(3, 3820);
    quiet(a.players);
    const xh = at(a.players, 0);
    const lord = at(a.players, 1);
    const rebel = at(a.players, 2);
    landGeneral(xh, 'xuhuang');
    xh.role = Role.Loyalist;
    lord.role = Role.Lord;
    rebel.role = Role.Rebel;
    xh.phase = Phase.Play;
    a.room.currentPlayer = xh;
    give(a.room, xh, 'jink', Suit.Club, 4);
    const agent = new AiAgent();
    xh.agent = agent;
    const raw = duanliangCands(a.room, xh);
    expect(raw).toHaveLength(1);
    expect(raw[0]!.targets.map((t) => t.seat)).toEqual([1]); // 引擎贪心只收行动序首个合法目标（友方主公）
    const action = await agent.askForPlayAction(xh, { candidates: a.room.usableCardsOf(xh), activeSkills: [] });
    expect(action).not.toBeNull();
    if (!action || !('card' in action)) throw new Error('AI 未选断粮');
    expect(action.card.viewAsSkill).toBe('duanliang');
    expect(action.targets.map((t) => t.seat)).toEqual([2]); // 真反贼座2（未知但合法），不是友方主公
  });

  it('② 反贼徐晃：座1真同伙(未知，行动序在前) + 座2主公(明敌)，断粮选主公而非同伙', async () => {
    const a = table(3, 3821);
    quiet(a.players);
    const xh = at(a.players, 0);
    const fellow = at(a.players, 1);
    const lord = at(a.players, 2);
    landGeneral(xh, 'xuhuang');
    xh.role = Role.Rebel;
    fellow.role = Role.Rebel;
    lord.role = Role.Lord;
    xh.phase = Phase.Play;
    a.room.currentPlayer = xh;
    give(a.room, xh, 'jink', Suit.Club, 4);
    give(a.room, fellow, 'jink', Suit.Diamond, 2);
    const agent = new AiAgent();
    xh.agent = agent;
    const raw = duanliangCands(a.room, xh);
    expect(raw).toHaveLength(1);
    expect(raw[0]!.targets.map((t) => t.seat)).toEqual([1]);
    const action = await agent.askForPlayAction(xh, { candidates: a.room.usableCardsOf(xh), activeSkills: [] });
    expect(action && 'card' in action && action.card.viewAsSkill).toBe('duanliang');
    if (!action || !('card' in action)) throw new Error('AI 未选断粮');
    expect(action.targets.map((t) => t.seat)).toEqual([2]);
    expect(fellow.hp).toBe(4);
  });

  it('只有友方可选：AI 不用断粮（净分被友方否决）；未知目标低值基本子牌仍有正净分可用', async () => {
    // 2 人 主公 + 忠臣（不是 1v1 敌我判据档）→ 徐晃看主公=ally，唯一合法目标被否决
    const a = table(2, 3822);
    quiet(a.players);
    const xh = at(a.players, 0);
    const lord = at(a.players, 1);
    landGeneral(xh, 'xuhuang');
    xh.role = Role.Loyalist;
    lord.role = Role.Lord;
    xh.phase = Phase.Play;
    give(a.room, xh, 'jink', Suit.Club, 4);
    const agent = new AiAgent();
    expect(await agent.askForPlayAction(xh, { candidates: a.room.usableCardsOf(xh), activeSkills: [] })).toBeNull();
    // 对照：3 人忠臣徐晃另有一名未知角色合法 → 该未知目标净分 >0，会用（见 ① 已证）；这里直接测 askForUseCard
    const b = table(3, 3823);
    quiet(b.players);
    const xh2 = at(b.players, 0);
    const lord2 = at(b.players, 1);
    const other = at(b.players, 2);
    landGeneral(xh2, 'xuhuang');
    xh2.role = Role.Rebel;
    lord2.role = Role.Lord; // ally? 反贼看主公=enemy，不是未知；换一个忠臣场景
    const c = table(3, 3824);
    quiet(c.players);
    const xh3 = at(c.players, 0);
    const lord3 = at(c.players, 1);
    landGeneral(xh3, 'xuhuang');
    xh3.role = Role.Loyalist; // 看主公 ally、座2未知
    lord3.role = Role.Lord;
    xh3.phase = Phase.Play;
    c.room.currentPlayer = xh3;
    give(c.room, xh3, 'jink', Suit.Club, 4);
    const action = await new AiAgent().askForPlayAction(xh3, { candidates: c.room.usableCardsOf(xh3), activeSkills: [] });
    if (!action || !('card' in action)) throw new Error('AI 未选断粮(未知合法目标)');
    expect(action.card.viewAsSkill).toBe('duanliang');
    expect(action.targets.map((t) => t.seat)).toEqual([2]);
    void other;
  });
});

// ════════════════════════════════════════════════════════════════════════════
// HJ-AI2 / HJ 建议：火计成本保护表、展示低暴露牌
// ════════════════════════════════════════════════════════════════════════════

describe('HJ-AI2 火计 AI 同花色成本：只弃低值基本，保护桃/无中/无懈/装备', () => {
  const costRoom = (seed: number) => {
    const a = table(2, seed);
    quiet(a.players);
    const wl = at(a.players, 0);
    const foe = at(a.players, 1);
    landGeneral(wl, 'wolong');
    wl.role = Role.Rebel;
    foe.role = Role.Lord;
    wl.phase = Phase.Play;
    return { ...a, wl, foe };
  };
  const req = (target: Player, candidates: Card[], revealed: Card): Parameters<AiAgent['askForCards']>[1] => ({
    reason: 'huoji', candidates, min: 1, max: 1, purpose: 'cost', data: { target, revealed, suit: revealed.suit },
  });

  it('候选矩阵：混有♥杀→选杀（成本5<闪6）；[♥桃,♥无中,♥麒麟弓]→null 不烧；仅[♥无中,♥麒麟弓]→null；桃只在致死收尾放宽', async () => {
    const { room, wl, foe } = costRoom(3830);
    const agent = new AiAgent();
    const peach = give(room, wl, 'peach', Suit.Heart, 8);
    const slash = give(room, wl, 'slash', Suit.Heart, 7);
    const jink = give(room, wl, 'jink', Suit.Heart, 2);
    const ex = give(room, wl, 'ex_nihilo', Suit.Heart, 9, CardType.Trick);
    const kylin = give(room, wl, 'KylinBow', Suit.Heart, 5, CardType.Equip);
    const reveal = room.createCard('jink', Suit.Heart, 3, CardType.Basic);
    // 混有低值基本：选杀（桃/无中/装备都不选）
    expect((await agent.askForCards(wl, req(foe, [peach, ex, kylin, jink, slash], reveal)))?.map((c) => c.id)).toEqual([slash.id]);
    expect((await agent.askForCards(wl, req(foe, [peach, ex, kylin, jink], reveal)))?.map((c) => c.id)).toEqual([jink.id]);
    // 只剩桃/无中/麒麟弓：全部受保护 → null（引擎 decline，不扣牌不受伤）
    expect(await agent.askForCards(wl, req(foe, [peach, ex, kylin], reveal))).toBeNull();
    // 仅无中+麒麟弓：同样拒绝，不再把无中(旧54)排桃前烧掉
    expect(await agent.askForCards(wl, req(foe, [ex, kylin], reveal))).toBeNull();
    // 桃：目标非残血拒绝；目标 hp<=1 致死收尾才允许
    foe.setHp(4);
    expect(await agent.askForCards(wl, req(foe, [peach], reveal))).toBeNull();
    foe.setHp(1);
    expect((await agent.askForCards(wl, req(foe, [peach], reveal)))?.map((c) => c.id)).toEqual([peach.id]);
    // 友方目标仍拒绝（即使有廉价基本）
    const ally = wl;
    expect(await agent.askForCards(wl, req(ally, [slash, jink], reveal))).toBeNull();
  });

  it('真实 AI 选牌：手里只剩受保护同花色牌时不打火计（不白烧子牌/不弃无中装备）；有廉价基本时正常发动并只弃基本', async () => {
    // 仅受保护余牌：候选强制只看火计候选，AI 应一个都不选
    {
      const { room, wl, foe } = costRoom(3831);
      const agent = new AiAgent();
      wl.agent = agent;
      give(room, wl, 'slash', Suit.Heart, 7); // 可作转化子牌的低值基本
      give(room, wl, 'ex_nihilo', Suit.Heart, 9, CardType.Trick);
      give(room, wl, 'KylinBow', Suit.Heart, 5, CardType.Equip);
      give(room, wl, 'peach', Suit.Heart, 8);
      give(room, foe, 'jink', Suit.Heart, 3);
      const cands = huojiCands(room, wl);
      expect(cands.length).toBeGreaterThan(0);
      expect(await agent.askForUseCard(wl, { candidates: cands })).toBeNull();
    }
    // 有廉价基本：发动；真实结算弃基本、保留无中/桃/装备
    {
      const { room, notes, wl, foe } = costRoom(3832);
      const agent = new AiAgent();
      wl.agent = agent;
      foe.agent = new AiAgent();
      const sub = give(room, wl, 'slash', Suit.Heart, 7);
      const cheap = give(room, wl, 'slash', Suit.Heart, 9);
      const ex = give(room, wl, 'ex_nihilo', Suit.Heart, 4, CardType.Trick);
      const kylin = give(room, wl, 'KylinBow', Suit.Heart, 5, CardType.Equip);
      const peach = give(room, wl, 'peach', Suit.Heart, 8);
      give(room, foe, 'jink', Suit.Heart, 3);
      stack(room, [['slash', Suit.Club, 2, CardType.Basic]]);
      wl.phase = Phase.Play;
      const action = await agent.askForPlayAction(wl, { candidates: room.usableCardsOf(wl), activeSkills: [] });
      expect(action && 'card' in action && action.card.viewAsSkill).toBe('huoji');
      if (!action || !('card' in action)) throw new Error('AI 未选火计');
      await room.useCard({ from: wl, card: action.card, to: action.targets, reason: 'play' });
      expect(foe.hp).toBe(3);
      const disc = ofType<{ player: Player; cards: Card[]; skill?: string }>(notes, Notify.CardsDiscarded)
        .filter((d) => d.skill === 'huoji')[0]!;
      expect(disc.cards.map((c) => c.id)).toEqual([cheap.id]);
      expect(room.getCardPlace(cheap.id)).toBe(Place.DiscardPile);
      expect(room.getCardPlace(ex.id)).toBe(Place.Hand);
      expect(room.getCardPlace(kylin.id)).toBe(Place.Hand);
      expect(room.getCardPlace(peach.id)).toBe(Place.Hand);
      void sub;
    }
  });

  it('AI 作为展示目标：不再优先亮无中/桃；[♥无中,♥杀,♥闪,♦桃] 亮低值基本♥杀（不是♥无中）', async () => {
    const { room, wl, foe } = costRoom(3833);
    const ex = give(room, foe, 'ex_nihilo', Suit.Heart, 9, CardType.Trick);
    const slash = give(room, foe, 'slash', Suit.Heart, 7);
    const jink = give(room, foe, 'jink', Suit.Heart, 2);
    const peach = give(room, foe, 'peach', Suit.Diamond, 3);
    const picked = await new AiAgent().askForCards(foe, {
      reason: 'huoji-reveal', candidates: [ex, slash, jink, peach], min: 1, max: 1, purpose: 'pick', forced: true, data: { from: wl },
    });
    expect(picked?.map((c) => c.id)).toEqual([slash.id]);
    expect(picked?.map((c) => c.id)).not.toContain(ex.id);
    expect(picked?.map((c) => c.id)).not.toContain(peach.id);
  });
});

// ════════════════════════════════════════════════════════════════════════════
// GX-01 / GX-02 / GX-03 观星 AI
// ════════════════════════════════════════════════════════════════════════════

describe('GX-01 观星 AI 按自己判定区实际消耗顺序置顶：乐给红桃低值、闪电避命中、兵粮给梅花', () => {
  const setupZg = (seed: number, count = 3) => {
    const t = table(count, seed);
    quiet(t.players);
    const zg = at(t.players, 0);
    landGeneral(zg, 'zhugeliang'); // kongcheng + guanxing
    zg.agent = new AiAgent();
    return { ...t, zg };
  };

  it('自己带真实【乐不思蜀】看[桃♦Q,桃♥3,闪♥2]：顶牌判♥闪（非桃）→ 乐不生效正常进摸牌，桃♦Q/桃♥3留作摸牌', async () => {
    const { room, notes, zg } = setupZg(3840);
    give(room, zg, 'indulgence', Suit.Spade, 6, CardType.Trick, Place.DelayedTrick);
    stack(room, [
      ['peach', Suit.Diamond, 12, CardType.Basic],
      ['peach', Suit.Heart, 3, CardType.Basic],
      ['jink', Suit.Heart, 2, CardType.Basic],
    ]);
    await playPhases(room, zg, [Phase.Start, Phase.Judge, Phase.Draw]);
    const judged = ofType<{ who: Player; reason: string; card?: Card; good: boolean }>(notes, Notify.JudgeFinished)
      .find((j) => j.who === zg && j.reason === 'indulgence')!;
    expect(judged).toBeDefined();
    expect(judged.card?.suit).toBe(Suit.Heart); // 红桃 → 乐判定成功
    expect(judged.good).toBe(true);
    expect(judged.card?.objectName).toBe('jink'); // 低值♥闪而非桃
    expect(judged.card?.suit).not.toBe(Suit.Diamond);
    expect(zg.judgeZone).toHaveLength(0);
    // 没有跳过出牌阶段（Draw 阶段正常摸 2 张桃）
    expect(ofType<{ player: Player; phase: string }>(notes, Notify.PhaseSkipped).some((p) => p.player === zg && p.phase === Phase.Play)).toBe(false);
    const drawn = ofType<{ player: Player; cards: Card[] }>(notes, Notify.CardsDrawn).filter((d) => d.player === zg).flatMap((d) => d.cards);
    expect(drawn.map((c) => c.objectName)).toEqual(['peach', 'peach']);
    expect(zg.hand.filter((c) => c.objectName === 'peach')).toHaveLength(2);
  });

  it('自己带真实【闪电】看[杀♠7,杀♣8,闪电♠A]：顶牌避开♠2–9（用低值安全牌闪电♠A）→ 判定未命中不受伤，不送杀♠7给闪电', async () => {
    const { room, notes, zg } = setupZg(3841);
    give(room, zg, 'lightning', Suit.Spade, 1, CardType.Trick, Place.DelayedTrick);
    stack(room, [
      ['slash', Suit.Spade, 7, CardType.Basic],
      ['slash', Suit.Club, 8, CardType.Basic],
      ['lightning', Suit.Spade, 1, CardType.Trick],
    ]);
    const agent = new AiAgent();
    const answer = await agent.askForGuanxing(zg, {
      cards: [...room.deck],
      reason: 'guanxing',
    });
    expect(answer?.top[0]).toMatchObject({ suit: Suit.Spade, number: 1 }); // 闪电♠A 对闪电判定是未命中（不在2~9）
    expect(answer?.top[0]?.objectName).not.toBe('slash');
    await playPhases(room, zg, [Phase.Start, Phase.Judge]);
    const judged = ofType<{ who: Player; reason: string; card?: Card; good: boolean }>(notes, Notify.JudgeFinished)
      .find((j) => j.who === zg && j.reason === 'lightning')!;
    expect(judged.card).toMatchObject({ suit: Suit.Spade, number: 1 });
    const zgDamage = ofType<{ to: Player; nature: string; amount: number }>(notes, Notify.DamageTaken).filter((d) => d.to === zg);
    expect(zgDamage).toHaveLength(0);
    expect(zg.alive).toBe(true);
    expect(zg.hp).toBe(3);
    // 桃/高价值牌不被送判定：此处两张杀（价值高于闪电）留给后续，闪电低值安全牌先消耗
    expect(judged.card?.objectName).toBe('lightning');
  });

  it('自己带真实【兵粮寸断】看[桃♣Q,杀♣8,桃♥3]：顶牌给梅花低值【杀】♣8 → 判定生效不跳摸牌；不烧桃', async () => {
    const { room, notes, zg } = setupZg(3842);
    give(room, zg, 'supply_shortage', Suit.Spade, 6, CardType.Trick, Place.DelayedTrick);
    stack(room, [
      ['peach', Suit.Club, 12, CardType.Basic],
      ['slash', Suit.Club, 8, CardType.Basic],
      ['peach', Suit.Heart, 3, CardType.Basic],
    ]);
    await playPhases(room, zg, [Phase.Start, Phase.Judge, Phase.Draw]);
    const judged = ofType<{ who: Player; reason: string; card?: Card; good: boolean }>(notes, Notify.JudgeFinished)
      .find((j) => j.who === zg && j.reason === 'supply_shortage')!;
    expect(judged.card?.objectName).toBe('slash');
    expect(judged.card?.suit).toBe(Suit.Club);
    expect(judged.good).toBe(true); // 梅花：兵粮不生效，正常摸牌
    expect(ofType<{ player: Player; phase: string }>(notes, Notify.PhaseSkipped).some((p) => p.player === zg && p.phase === Phase.Draw)).toBe(false);
    const drawn = ofType<{ player: Player; cards: Card[] }>(notes, Notify.CardsDrawn).filter((d) => d.player === zg).flatMap((d) => d.cards);
    expect(drawn).toHaveLength(2);
    expect(drawn.every((c) => c.objectName === 'peach')).toBe(true);
  });

  it('有效花色：自己带红颜时实体♠2–9 视为红桃，对闪电不再是命中危险牌（room.effectiveSuit）', async () => {
    const { room, zg } = setupZg(3843);
    grantGeneralSkills(zg, ['hongyan']);
    give(room, zg, 'lightning', Suit.Spade, 1, CardType.Trick, Place.DelayedTrick);
    const spade7 = room.createCard('slash', Suit.Spade, 7, CardType.Basic); // 实体♠7：无红颜时对闪电命中
    const club = room.createCard('jink', Suit.Club, 2, CardType.Basic); // 安全牌
    expect(room.effectiveSuit(spade7, zg)).toBe(Suit.Heart);
    // 红颜下两张都安全且同价值（6）→ 取先出现的♠7（按有效花色视为安全）；若无红颜会避开♠7选♣2
    const withHongyan = await new AiAgent().askForGuanxing(zg, { cards: [spade7, club], reason: 'guanxing' });
    expect(withHongyan?.top[0]?.id).toBe(spade7.id);
    const { room: r2, zg: zg2 } = setupZg(3844);
    takeJudgeZoneCard(r2, zg2);
    const s7 = r2.createCard('slash', Suit.Spade, 7, CardType.Basic);
    const c2 = r2.createCard('jink', Suit.Club, 2, CardType.Basic);
    const noHongyan = await new AiAgent().askForGuanxing(zg2, { cards: [s7, c2], reason: 'guanxing' });
    expect(noHongyan?.top[0]?.id).toBe(c2.id); // 无红颜：♠7是闪电命中牌，避开它
  });
});

function takeJudgeZoneCard(room: Room, zg: Player): void {
  give(room, zg, 'lightning', Suit.Spade, 1, CardType.Trick, Place.DelayedTrick);
}

describe('GX-02 观星 AI 1v1 置底低值牌换未知牌；GX-03 两堆全空不发动', () => {
  it('1v1 看[闪电♠A,闪♥3]（另有未观看牌）：只置顶好牌闪，闪电置底；真实抽 2 张不摸到闪电', async () => {
    const t = table(2, 3850);
    quiet(t.players);
    const zg = at(t.players, 0);
    landGeneral(zg, 'zhugeliang');
    zg.agent = new AiAgent();
    const [lightning, jink, unviewed] = stack(t.room, [
      ['lightning', Suit.Spade, 1, CardType.Trick],
      ['jink', Suit.Heart, 3, CardType.Basic],
      ['slash', Suit.Club, 7, CardType.Basic],
    ]) as [Card, Card, Card];
    const answer = await new AiAgent().askForGuanxing(zg, { cards: [lightning, jink], reason: 'guanxing' });
    expect(answer).not.toBeNull();
    expect(answer!.top.map((c) => c.id)).toEqual([jink.id]);
    expect(answer!.bottom.map((c) => c.id)).toEqual([lightning.id]); // 1v1 不再 bottom 恒空
    await playPhases(t.room, zg, [Phase.Start]);
    // 牌堆：顶(闪♥3) → 未观看牌(杀♣7) → 底(闪电♠A)
    expect(t.room.deck.map((c) => c.id)).toEqual([jink.id, unviewed.id, lightning.id]);
    const drawn = await t.room.drawCards(zg, 2, true);
    expect(drawn.map((c) => c.id)).toEqual([jink.id, unviewed.id]);
    expect(drawn.map((c) => c.id)).not.toContain(lightning.id);
  });

  it('GX-03 两堆全空：AI askForSkillInvoke(guanxing)=false，真实准备阶段无 GuanxingAsked/SkillUsed，不卡死', async () => {
    const t = table(2, 3851);
    quiet(t.players);
    const zg = at(t.players, 0);
    landGeneral(zg, 'zhugeliang');
    zg.agent = new AiAgent();
    t.room.setDrawPile([]);
    expect(t.room.discardPile).toHaveLength(0);
    expect(await new AiAgent().askForSkillInvoke(zg, 'guanxing')).toBe(false);
    await playPhases(t.room, zg, [Phase.Start]);
    expect(used(t.notes, 'guanxing')).toHaveLength(0);
    expect(t.notes.some((n) => n.type === Notify.GuanxingAsked)).toBe(false);
    expect(t.notes.some((n) => n.type === Notify.PhaseChanged && (n.payload as { phase?: string }).phase === Phase.Start)).toBe(true);
  });
});

void grantGeneralSkills;

// ════════════════════════════════════════════════════════════════════════════
// DL-02 行殇取走虚拟延时子牌后 Died 遗牌不再误报它进弃牌堆
// ════════════════════════════════════════════════════════════════════════════

describe('DL-02 行殇虚拟延时锦囊（断粮兵粮）：Died.thrownCards 不含已归曹丕的虚拟牌，日志不称其进弃牌堆', () => {
  it('曹丕杀徐晃局：行殇获得实体子牌+桃；Died 遗牌为空；实体唯一在曹丕手，判定区清空', async () => {
    const a = table(3, 3860);
    quiet(a.players);
    const xh = at(a.players, 0);
    const target = at(a.players, 1);
    const caopi = at(a.players, 2);
    landGeneral(xh, 'xuhuang');
    landGeneral(caopi, 'caopi');
    xh.phase = Phase.Play;
    a.room.currentPlayer = xh;
    const black = give(a.room, xh, 'slash', Suit.Club, 7);
    const peach = give(a.room, target, 'peach', Suit.Heart, 9);
    const cand = duanliangCands(a.room, xh).find((c) => c.card.subcards?.[0] === black.id)!;
    expect(cand).toBeDefined();
    await a.room.useCard({ from: xh, card: cand.card, to: [target], reason: 'play' });
    const virt = target.judgeZone[0]!;
    expect(virt.objectName).toBe('supply_shortage');
    expect(virt.id).toBeLessThan(0);
    caopi.agent = scripted({ invoke: (skill) => skill === 'xingshang' }).agent;
    // 曹丕是杀手：构造死亡负载 from=caopi
    await a.room.killPlayer(target, { from: caopi, to: target, damage: 1, nature: DamageNature.Normal, chain: false });
    expect(target.alive).toBe(false);
    expect(target.judgeZone).toHaveLength(0);
    // 曹丕得到实体子牌+桃（不是虚拟牌）
    expect(caopi.hand.map((c) => c.id).sort()).toEqual([black.id, peach.id].sort());
    expect(a.room.getCardOwner(black.id)).toBe(caopi);
    expect(a.room.getCardPlace(black.id)).toBe(Place.Hand);
    expect(a.room.getCardPlace(peach.id)).toBe(Place.Hand);
    expect(a.room.discardPile.filter((c) => c.id === black.id)).toHaveLength(0);
    expect(a.room.discardPile.filter((c) => c.id === peach.id)).toHaveLength(0);
    expect(a.room.getCardPlace(virt.id)).toBe(Place.DiscardPile); // 虚拟本体已离场（不再是 DelayedTrick）
    expect(a.room.getCardPlace(virt.id)).not.toBe(Place.DelayedTrick);
    // Died 遗牌快照不含已行殇取走的虚拟牌/实体牌
    const died = ofType<{ player: Player; thrownCards?: Array<{ card: Card; place: string }> }>(a.notes, Notify.Died)
      .find((d) => d.player === target)!;
    expect(died).toBeDefined();
    expect(died.thrownCards ?? []).toEqual([]);
    const diedLog = logEntriesLocal(Notify.Died, died).map((e) => e.text).join(' | ');
    expect(diedLog).toContain('遗牌：无');
    expect(diedLog).not.toContain('兵粮寸断');
    expect(diedLog).not.toContain('判定区');
    expect(diedLog).not.toContain('特殊区');
    // 行殇通知本身仍只列死者实际牌（judgeZone 快照可含虚拟牌，但日志由实体归一）
    expect(used(a.notes, 'xingshang')).toHaveLength(1);
  });
});

import { logEntries as logEntriesLocal } from '../src/shared/log';

void EquipSlot;
void Room;
void scripted;
