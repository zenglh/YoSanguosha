import { describe, expect, it } from 'vitest';
import { AiAgent } from '../src/ai/ai-agent';
import { CardType, Notify, Phase, Place, Suit, landGeneral } from '../src/engine';
import type { Card, Player } from '../src/engine';
import { formatLog, logEntries } from '../src/shared/log';
import { aiCostPile, askAi, onlyVirtual } from './m2-batch6-helpers';
import { at, give, silent, stack, table, ofType } from './m2-batch5-helpers';

/**
 * phase32 P4B 复验修复回归：
 * - P4B-02：国色等虚拟延时锦囊的实体子牌生效期间停在 Room 专属保留区（Place.Special），
 *   不进弃牌堆、不参与洗回、不能被无关角色摸到或当真实牌复用；离区时统一释放。
 * - P4B-01：AI 主动转化子牌成本与回复技成本共用同一份正收益锦囊保护名单。
 */

describe('P4B-02 虚拟延时锦囊子牌专属保留区', () => {
  const guose = async (seed: number, count: number) => {
    const a = table(count, seed);
    const dq = at(a.players, 0);
    const t = at(a.players, 1);
    for (const p of a.players) p.agent = silent();
    landGeneral(dq, 'daqiao');
    stack(a.room, []); // 牌堆为空
    const sub = give(a.room, dq, 'jink', Suit.Diamond, 5);
    dq.phase = Phase.Play;
    a.room.currentPlayer = dq;
    const cand = a.room.usableCardsOf(dq).find((c) => c.card.viewAsSkill === 'guose')!;
    expect(cand).toBeDefined();
    await a.room.useCard({ from: dq, card: cand.card, to: [t], reason: 'play' as never });
    const virt = t.judgeZone[0]!;
    expect(virt.id).toBeLessThan(0);
    expect(virt.objectName).toBe('indulgence');
    return { ...a, dq, t, sub, virt };
  };

  it('R1 洗回：牌堆空时国色子牌不在弃牌堆，第三方摸牌不会洗回/摸到它；虚拟乐仍生效；结算后子牌才进弃牌堆', async () => {
    const a = await guose(1301, 3);
    const holder = at(a.players, 2);
    expect(a.room.deck).toHaveLength(0);
    expect(a.room.discardPile).toHaveLength(0);
    expect(a.room.getCardPlace(a.sub.id)).toBe(Place.Special);
    expect(a.room.getCardOwner(a.sub.id)).toBeUndefined();
    expect(a.t.judgeZone.map((c) => c.id)).toEqual([a.virt.id]);

    const drawn = await a.room.drawCards(holder, 1);
    expect(a.room.reshuffleCount).toBe(0); // 弃牌堆为空：没有可洗回的牌
    expect(drawn).toEqual([]);
    expect(holder.hand).toEqual([]);
    expect(a.room.getCardPlace(a.sub.id)).toBe(Place.Special); // 仍在保留区，没被洗回也没进任何人手里
    expect(a.t.judgeZone.map((c) => c.id)).toEqual([a.virt.id]);
    expect(a.room.getCardPlace(a.virt.id)).toBe(Place.DelayedTrick);

    // 判定阶段：虚拟乐照常判定并生效（黑桃 → 跳过出牌阶段）
    const [judgeCard] = stack(a.room, [['slash', Suit.Spade, 8]]);
    await import('../src/engine').then((m) => m.playPhases(a.room, a.t, [Phase.Judge]));
    expect(a.t.skippedPhases.has(Phase.Play)).toBe(true);
    const fin = ofType<{ reason: string; good: boolean; card?: Card }>(a.notes, Notify.JudgeFinished).filter((j) => j.reason === 'indulgence');
    expect(fin).toHaveLength(1);
    expect(fin[0]!.good).toBe(false);
    expect(fin[0]!.card?.id).toBe(judgeCard!.id);
    // 虚拟乐离区后保留区才释放：子牌此时进弃牌堆且只此一份；持有者手里从来没有过它
    expect(a.room.getCardPlace(a.virt.id)).toBe(Place.DiscardPile);
    expect(a.room.getCardPlace(a.sub.id)).toBe(Place.DiscardPile);
    expect(a.room.discardPile.filter((c) => c.id === a.sub.id)).toHaveLength(1);
    expect(holder.hand).toEqual([]);
    // 没有别的弃牌来源时可以正常洗回（此刻弃牌堆有判定牌【杀】与子牌，均是可再用的真实牌）
    expect(a.room.discardPile.map((c) => c.id)).toEqual(expect.arrayContaining([a.sub.id, judgeCard!.id]));
  });

  it('R2 顺手：虚拟乐被顺手牵羊选中，实体子牌从保留区直接交到顺手者手里；第三人不受影响', async () => {
    const a = await guose(1302, 4);
    const enemy = at(a.players, 2);
    const holder = at(a.players, 3);
    // 先让第三人摸牌（牌堆空、弃牌堆空）：不会拿到保留区的♦闪
    const drawn = await a.room.drawCards(holder, 1);
    expect(drawn).toEqual([]);
    expect(holder.hand).toEqual([]);
    const sn = give(a.room, enemy, 'snatch', Suit.Spade, 3, CardType.Trick);
    expect(enemy.distanceTo(a.t)).toBe(1);
    enemy.phase = Phase.Play;
    a.room.currentPlayer = enemy;
    enemy.agent = { ...silent(), askForCardChosen: async (_p, req) => req.visible.find((c) => c.id === a.virt.id) ?? null };
    a.notes.length = 0;
    await a.room.useCard({ from: enemy, card: sn, to: [a.t], reason: 'play' as never });
    expect(a.t.judgeZone).toHaveLength(0);
    expect(a.room.getCardPlace(a.virt.id)).toBe(Place.DiscardPile);
    expect(enemy.hand.map((c) => c.id)).toEqual([a.sub.id]);
    expect(a.room.getCardOwner(a.sub.id)).toBe(enemy);
    expect(a.room.getCardPlace(a.sub.id)).toBe(Place.Hand);
    expect(holder.hand).toEqual([]);
    expect(a.room.discardPile.filter((c) => c.id === a.sub.id)).toHaveLength(0);
    const obtained = ofType<{ player: Player; cards: Card[]; from?: Player; place?: string; skill?: string; virtualCard?: Card }>(a.notes, Notify.CardsObtained);
    expect(obtained).toHaveLength(1);
    expect(obtained[0]!.player).toBe(enemy);
    expect(obtained[0]!.cards.map((c) => c.id)).toEqual([a.sub.id]);
    expect(obtained[0]!.from).toBe(a.t);
    expect(obtained[0]!.place).toBe(Place.DelayedTrick);
    expect(obtained[0]!.virtualCard?.id).toBe(a.virt.id);
    const log = formatLog(a.notes.flatMap((n) => logEntries(n.type, n.payload)));
    expect(log).toContain('判定区');
    expect(log).toContain('【乐不思蜀】');
    expect(log).toContain('【闪】♦5');
    expect(log).toContain('顺手牵羊');
    expect(log).not.toContain('弃牌堆【闪】');
  });

  it('统一释放：无懈抵消/过河拆桥/阵亡清算都把保留子牌一次性送进弃牌堆；行殇直接收入手牌且不重复', async () => {
    // 无懈：子牌在抵消后进弃牌堆
    const b = await guose(1303, 3);
    const enemy = at(b.players, 2);
    give(b.room, enemy, 'nullification', Suit.Diamond, 12, CardType.Trick);
    enemy.agent = { ...silent(), askForCard: async (_p, req) => (req.context?.kind === 'nullify' && req.context.card?.id === b.virt.id ? (req.candidates[0] ?? null) : null) };
    stack(b.room, [['slash', Suit.Spade, 8]]);
    await import('../src/engine').then((m) => m.playPhases(b.room, b.t, [Phase.Judge]));
    expect(ofType(b.notes, Notify.Nullified)).toHaveLength(1);
    expect(b.t.judgeZone).toHaveLength(0);
    expect(b.room.getCardPlace(b.sub.id)).toBe(Place.DiscardPile);
    expect(b.room.discardPile.filter((c) => c.id === b.sub.id)).toHaveLength(1);

    // 过河拆桥：弃置虚拟乐，子牌进弃牌堆一份
    const c = await guose(1304, 3);
    const dis = at(c.players, 2);
    give(c.room, dis, 'dismantlement', Suit.Spade, 3, CardType.Trick);
    dis.phase = Phase.Play;
    c.room.currentPlayer = dis;
    dis.agent = { ...silent(), askForCardChosen: async (_p, req) => req.visible.find((x) => x.id === c.virt.id) ?? null };
    await c.room.useCard({ from: dis, card: dis.hand.find((x) => x.objectName === 'dismantlement')!, to: [c.t], reason: 'play' as never });
    expect(c.t.judgeZone).toHaveLength(0);
    expect(c.room.getCardPlace(c.sub.id)).toBe(Place.DiscardPile);
    expect(c.room.discardPile.filter((x) => x.id === c.sub.id)).toHaveLength(1);

    // 阵亡清算（无行殇）：死者的虚拟乐子牌进弃牌堆
    const d = await guose(1305, 3);
    await d.room.killPlayer(d.t);
    expect(d.t.judgeZone).toHaveLength(0);
    expect(d.room.getCardPlace(d.virt.id)).toBe(Place.DiscardPile);
    expect(d.room.getCardPlace(d.sub.id)).toBe(Place.DiscardPile);
    expect(d.room.discardPile.filter((x) => x.id === d.sub.id)).toHaveLength(1);

    // 行殇：曹丕从保留区直接获得实体子牌（不是按虚拟牌去弃牌堆找）
    const e = await guose(1306, 3);
    const caopi = at(e.players, 2);
    landGeneral(caopi, 'caopi');
    caopi.agent = { ...silent(), askForSkillInvoke: async (_p, skill) => skill === 'xingshang', askForPlayerChosen: async () => null };
    const real = give(e.room, e.t, 'peach', Suit.Heart, 6);
    e.notes.length = 0;
    await e.room.killPlayer(e.t);
    expect(caopi.hand.map((x) => x.id)).toEqual(expect.arrayContaining([e.sub.id, real.id]));
    expect(e.room.getCardOwner(e.sub.id)).toBe(caopi);
    expect(e.room.discardPile.filter((x) => x.id === e.sub.id)).toHaveLength(0);
    expect(e.room.getCardPlace(e.virt.id)).toBe(Place.DiscardPile);
    const got = ofType<{ player: Player; cards: Card[]; virtualCard?: Card }>(e.notes, Notify.CardsObtained).filter((p) => p.player === caopi && p.virtualCard);
    expect(got).toHaveLength(1);
    expect(got[0]!.cards.map((x) => x.id)).toEqual([e.sub.id]);
  });
});

describe('P4B-01 AI 子牌成本与保护名单统一', () => {
  const POSITIVE_TRICKS = [
    'ex_nihilo', 'god_salvation', 'nullification', 'amazing_grace', 'snatch', 'dismantlement',
    'duel', 'savage_assault', 'archery_attack', 'indulgence', 'lightning', 'collateral',
  ] as const;

  it('奇袭/国色：正收益锦囊一律不当子牌烧（全为保护牌时放弃），只有低值基本牌才转化', async () => {
    for (const trick of POSITIVE_TRICKS) {
      // 奇袭：黑色锦囊 → 仍被保护
      const a = table(2, 1401);
      const gn = at(a.players, 0);
      landGeneral(gn, 'ganning');
      gn.phase = Phase.Play;
      a.room.currentPlayer = gn;
      give(a.room, at(a.players, 1), 'peach', Suit.Heart, 2); // 目标有牌，奇袭才有合法目标
      aiCostPile(a.room, gn, { blackTrick: trick });
      const cands = onlyVirtual(a.room, gn, 'qixi');
      expect(cands.length, `qixi ${trick} candidates`).toBeGreaterThan(0);
      expect(await askAi(gn, cands), `qixi ${trick}`).toBeNull();
    }
    for (const trick of POSITIVE_TRICKS) {
      // 国色：方块锦囊 → 仍被保护
      const a = table(2, 1402);
      const dq = at(a.players, 0);
      landGeneral(dq, 'daqiao');
      dq.phase = Phase.Play;
      a.room.currentPlayer = dq;
      aiCostPile(a.room, dq, { diamondTrick: trick });
      const cands = onlyVirtual(a.room, dq, 'guose');
      expect(cands.length, `guose ${trick} candidates`).toBeGreaterThan(0);
      expect(await askAi(dq, cands), `guose ${trick}`).toBeNull();
    }
    // 低值基本牌仍可作为子牌（黑桃杀 → 奇袭；方块杀 → 国色），选择与手牌顺序无关
    for (const order of [[0, 1], [1, 0]]) {
      const a = table(2, 1403);
      const gn = at(a.players, 0);
      landGeneral(gn, 'ganning');
      gn.phase = Phase.Play;
      a.room.currentPlayer = gn;
      give(a.room, at(a.players, 1), 'peach', Suit.Heart, 2); // 给奇袭一个合法目标
      // 低值黑【杀】与一张受保护的黑桃【顺手牵羊】同时在场：任意排列都只烧【杀】
      const cards = aiCostPile(a.room, gn, {
        blackSlash: true,
        extra: [{ name: 'snatch', suit: Suit.Spade, number: 4, type: CardType.Trick }],
      });
      gn.hand.length = 0;
      for (const idx of order) gn.hand.push(cards[idx]!);
      const ans = await askAi(gn, onlyVirtual(a.room, gn, 'qixi'));
      expect(ans?.card.viewAsSkill).toBe('qixi');
      expect(ans?.card.subcards).toEqual([cards[0]!.id]);
    }
  });

  it('乱击/双雄：两张正收益锦囊不作子牌；基本杀等低值牌可转化', async () => {
    const a = table(2, 1404);
    const ys = at(a.players, 0);
    landGeneral(ys, 'yuanshao');
    ys.phase = Phase.Play;
    a.room.currentPlayer = ys;
    aiCostPile(a.room, ys, { redTricksSameSuit: ['snatch', 'collateral'] });
    expect(await askAi(ys, onlyVirtual(a.room, ys, 'luanji'))).toBeNull();

    const b = table(2, 1405);
    const yw = at(b.players, 0);
    landGeneral(yw, 'yanliangwenchou');
    yw.phase = Phase.Play;
    b.room.currentPlayer = yw;
    aiCostPile(b.room, yw, { redTricks: ['snatch', 'archery_attack', 'collateral', 'dismantlement'] });
    stack(b.room, [['slash', Suit.Spade, 8], ['peach', Suit.Heart, 3]]);
    yw.agent = { ...silent(), askForSkillInvoke: async () => true };
    await import('../src/engine').then((m) => m.playPhases(b.room, yw, [Phase.Draw]));
    yw.phase = Phase.Play; // 进入出牌阶段才生成主动转化候选（这里只借候选问 AI，不跑完整 playPhase）
    // 双雄：黑判后红牌全是正收益锦囊 → 不做子牌烧
    const redTrickOnly = onlyVirtual(b.room, yw, 'shuangxiong').filter((c) => {
      const sub = b.room.getCard(c.card.subcards![0]!);
      return sub?.type === CardType.Trick;
    });
    expect(redTrickOnly.length).toBeGreaterThan(0);
    expect(await askAi(yw, redTrickOnly)).toBeNull();
  });

  it('保护口径一致：AI 不会把正收益锦囊选作回复技（青囊/结姻）的成本', async () => {
    const a = table(2, 1406);
    const dq = at(a.players, 0);
    landGeneral(dq, 'daqiao');
    dq.setHp(2);
    dq.phase = Phase.Play;
    a.room.currentPlayer = dq;
    const trick = give(a.room, dq, 'snatch', Suit.Diamond, 3, CardType.Trick);
    const peach = give(a.room, dq, 'peach', Suit.Heart, 3);
    const slash = give(a.room, dq, 'slash', Suit.Club, 5);
    void peach;
    // 直接走 AI 选牌询问：青囊成本只会在非保留牌里挑（正收益锦囊/桃都不烧）
    const agent = new AiAgent();
    const chosen = await agent.askForCards(dq, {
      reason: 'qingnang',
      candidates: [trick, peach, slash],
      min: 1,
      max: 1,
      purpose: 'cost',
    });
    expect(chosen?.map((c) => c.id)).toEqual([slash.id]);
  });
});
