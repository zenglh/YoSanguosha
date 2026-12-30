import { describe, expect, it } from 'vitest';
import { AiAgent } from '../src/ai/ai-agent';
import {
  CardType,
  DamageNature,
  EquipSlot,
  Notify,
  Phase,
  Place,
  Role,
  Suit,
  canSelectTarget,
  grantGeneralSkills,
  landGeneral,
  playPhases,
} from '../src/engine';
import type { Agent, Card, CardCandidate, GuanxingAnswer, GuanxingRequest, Player, Room } from '../src/engine';
import { logEntries } from '../src/shared/log';
import { at, give, ofType, scripted, silent, stack, table, used, wear } from './m2-batch6-helpers';
import type { Note } from './m2-batch6-helpers';

/**
 * M2 批次 8（旧经典 Chibi 2011）：不屈 buqu / 观星 guanxing / 断粮 duanliang /
 * 连环 lianhuan（含横置、重铸、属性伤害传导）/ 火计 huoji。全部走真实 Room / 事件 / 响应询问。
 */

const quiet = (players: readonly Player[]): void => {
  for (const p of players) p.agent = silent();
};

const skillUsed = (notes: readonly Note[], skill: string) => used(notes, skill);

// ── 周泰 · 不屈 ──────────────────────────────────────────────────────────────

function buquTable(count = 3, seed = 801) {
  const t = table(count, seed);
  quiet(t.players);
  const zt = at(t.players, 0);
  landGeneral(zt, 'zhoutai');
  return { ...t, zt };
}

describe('周泰 · 不屈 buqu（旧经典 Chibi）', () => {
  it('1 点伤害降到 0：亮 1 张不屈牌置于武将牌上，点数不同选择「存活」不进入死亡，体力保持 0', async () => {
    const { room, notes, players, zt } = buquTable();
    const saver = at(players, 2);
    void saver;
    zt.setHp(1);
    const s = scripted({ choice: (req) => (req.skill === 'buqu' ? 'alive' : (req.choices[0] ?? '')) });
    zt.agent = s.agent;
    const [top] = stack(room, [['slash', Suit.Heart, 7, CardType.Basic]]);
    await room.damage({ to: zt, damage: 1, nature: DamageNature.Normal, chain: false });
    expect(zt.alive).toBe(true);
    expect(zt.hp).toBe(0);
    expect(zt.buquCards.map((c) => c.id)).toEqual([top!.id]);
    expect(room.getCardOwner(top!.id)).toBe(zt);
    expect(room.getCardPlace(top!.id)).toBe(Place.Special);
    expect(room.getCardPlace(top!.id)).not.toBe(Place.DrawPile);
    expect(room.deck.some((c) => c.id === top!.id)).toBe(false);
    expect(room.discardPile.some((c) => c.id === top!.id)).toBe(false);
    expect(s.choices.map((c) => c.skill)).toEqual(['buqu']);
    const u = skillUsed(notes, 'buqu');
    expect(u.map((x) => x.detail.phase)).toEqual(['reveal', 'alive']);
    expect(u[0]!.detail).toMatchObject({ hp: 0, need: 1, duplicates: [] });
    expect((u[0]!.detail.revealed as Card[]).map((c) => c.id)).toEqual([top!.id]);
    expect(u[1]!.detail).toMatchObject({ hp: 0 });
  });

  it('一次多点伤害：每扣 1 点亮 1 张（3 点伤害从 1 到 -2 亮 3 张），点数全不同仍存活', async () => {
    const { room, notes, zt } = buquTable();
    zt.setHp(1);
    zt.agent = scripted({ choice: (req) => (req.skill === 'buqu' ? 'alive' : req.choices[0]!) }).agent;
    const top = stack(room, [
      ['slash', Suit.Heart, 2, CardType.Basic],
      ['jink', Suit.Spade, 5, CardType.Basic],
      ['peach', Suit.Club, 9, CardType.Basic],
    ]);
    await room.damage({ to: zt, damage: 3, nature: DamageNature.Normal, chain: false });
    expect(zt.alive).toBe(true);
    expect(zt.hp).toBe(-2);
    expect(zt.buquCards.map((c) => c.id)).toEqual(top.map((c) => c.id));
    const reveal = skillUsed(notes, 'buqu').find((x) => x.detail.phase === 'reveal')!;
    expect(reveal.detail).toMatchObject({ hp: -2, need: 3, duplicates: [] });
    expect((reveal.detail.revealed as Card[]).length).toBe(3);
    expect((reveal.detail.all as Card[]).length).toBe(3);
  });

  it('失去体力（非伤害）同样进入不屈：苦肉/乱武类 loseHp 到 0 亮牌存活，且不发 DamageTaken', async () => {
    const { room, notes, zt } = buquTable();
    zt.setHp(1);
    zt.agent = scripted({ choice: (req) => (req.skill === 'buqu' ? 'alive' : req.choices[0]!) }).agent;
    const [top] = stack(room, [['jink', Suit.Diamond, 8, CardType.Basic]]);
    await room.loseHp(zt, 1);
    expect(zt.alive).toBe(true);
    expect(zt.hp).toBe(0);
    expect(zt.buquCards.map((c) => c.id)).toEqual([top!.id]);
    expect(ofType(notes, Notify.DamageTaken)).toHaveLength(0);
    expect(ofType(notes, Notify.HpLost)).toHaveLength(1);
    expect(skillUsed(notes, 'buqu').map((x) => x.detail.phase)).toEqual(['reveal', 'alive']);
  });

  it('一次失去多点体力（乱武/强袭类）也逐点亮牌', async () => {
    const { room, zt } = buquTable();
    zt.setHp(1);
    zt.agent = scripted({ choice: (req) => (req.skill === 'buqu' ? 'alive' : req.choices[0]!) }).agent;
    const top = stack(room, [
      ['slash', Suit.Club, 3, CardType.Basic],
      ['slash', Suit.Heart, 6, CardType.Basic],
      ['jink', Suit.Spade, 11, CardType.Basic],
    ]);
    await room.loseHp(zt, 3);
    expect(zt.hp).toBe(-2);
    expect(zt.alive).toBe(true);
    expect(zt.buquCards.map((c) => c.id)).toEqual(top.map((c) => c.id));
  });

  it('亮出点数与已有不屈牌重复：不能免死，询问都不问直接进入正常濒死→死亡，不屈牌随死亡进弃牌堆', async () => {
    const { room, notes, zt } = buquTable();
    zt.setHp(1);
    const s = scripted({ choice: (req) => (req.skill === 'buqu' ? 'alive' : req.choices[0]!) });
    zt.agent = s.agent;
    const top = stack(room, [
      ['slash', Suit.Heart, 5, CardType.Basic],
      ['jink', Suit.Spade, 5, CardType.Basic],
    ]);
    await room.damage({ to: zt, damage: 2, nature: DamageNature.Normal, chain: false });
    expect(zt.alive).toBe(false);
    expect(zt.hp).toBe(-1);
    expect(zt.buquCards).toHaveLength(0);
    expect(s.choices).toHaveLength(0);
    for (const card of top) expect(room.getCardPlace(card.id)).toBe(Place.DiscardPile);
    const u = skillUsed(notes, 'buqu');
    expect(u.map((x) => x.detail.phase)).toEqual(['reveal', 'duplicate']);
    expect(u[1]!.detail.numbers).toEqual([5]);
    const died = ofType<{ player: Player; thrownCards: Array<{ card: Card; place: string }> }>(notes, Notify.Died);
    expect(died).toHaveLength(1);
    const thrown = died[0]!.thrownCards.filter((x) => x.place === Place.Special).map((x) => x.card.id);
    expect(thrown.sort()).toEqual(top.map((c) => c.id).sort());
  });

  it('新牌与已有不屈牌点数重复（跨两次伤害）：第一次存活，第二次重复后死亡，两张同点牌均进弃牌堆', async () => {
    const { room, notes, zt } = buquTable();
    zt.setHp(1);
    zt.agent = scripted({ choice: (req) => (req.skill === 'buqu' ? 'alive' : req.choices[0]!) }).agent;
    const [first] = stack(room, [['slash', Suit.Heart, 5, CardType.Basic]]);
    await room.damage({ to: zt, damage: 1, nature: DamageNature.Normal, chain: false });
    expect(zt.alive).toBe(true);
    expect(zt.buquCards.map((c) => c.id)).toEqual([first!.id]);
    const [second] = stack(room, [['jink', Suit.Club, 5, CardType.Basic]]);
    await room.damage({ to: zt, damage: 1, nature: DamageNature.Normal, chain: false });
    expect(zt.alive).toBe(false);
    expect(room.getCardPlace(first!.id)).toBe(Place.DiscardPile);
    expect(room.getCardPlace(second!.id)).toBe(Place.DiscardPile);
    expect(skillUsed(notes, 'buqu').map((x) => x.detail.phase)).toEqual(['reveal', 'alive', 'reveal', 'duplicate']);
  });

  it('可选「放弃不屈」：点数全不同时选择 dead 仍进入死亡结算，不屈牌进弃牌堆', async () => {
    const { room, notes, zt } = buquTable();
    zt.setHp(1);
    zt.agent = scripted({ choice: (req) => (req.skill === 'buqu' ? 'dead' : req.choices[0]!) }).agent;
    const [top] = stack(room, [['slash', Suit.Spade, 9, CardType.Basic]]);
    await room.damage({ to: zt, damage: 1, nature: DamageNature.Normal, chain: false });
    expect(zt.alive).toBe(false);
    expect(room.getCardPlace(top!.id)).toBe(Place.DiscardPile);
    expect(skillUsed(notes, 'buqu').map((x) => x.detail.phase)).toEqual(['reveal', 'dead']);
  });

  it('濒死求桃期间回复体力：桃救回到 1 后移除全部不屈牌进弃牌堆，不再进入不屈存活询问', async () => {
    const { room, notes, players, zt } = buquTable();
    zt.setHp(1);
    const saver = at(players, 2);
    const peach = give(room, saver, 'peach', Suit.Heart, 8, CardType.Basic);
    saver.agent = scripted({ card: (req) => (req.pattern === 'peach' && req.context?.kind === 'rescue' && req.context.target === zt ? peach : null) }).agent;
    const [top] = stack(room, [['slash', Suit.Heart, 7, CardType.Basic]]);
    await room.damage({ to: zt, damage: 1, nature: DamageNature.Normal, chain: false });
    expect(zt.alive).toBe(true);
    expect(zt.hp).toBe(1);
    expect(zt.buquCards).toHaveLength(0);
    expect(room.getCardPlace(top!.id)).toBe(Place.DiscardPile);
    expect(saver.hand).toHaveLength(0);
    expect(ofType(notes, Notify.DyingResolved)).toHaveLength(1);
    expect(skillUsed(notes, 'buqu').map((x) => x.detail.phase)).toEqual(['reveal', 'clear']);
  });

  it('濒死中桃只回复到 0 且恰好移除重复牌：剩余点数全不同→可再次选择存活（经典 Chibi AskForPeachesDone 移除）', async () => {
    const { room, notes, players, zt } = buquTable(2);
    zt.setHp(1);
    zt.agent = scripted({ choice: (req) => (req.skill === 'buqu' ? 'alive' : req.choices[0]!) }).agent;
    const [first] = stack(room, [['slash', Suit.Heart, 5, CardType.Basic]]);
    await room.damage({ to: zt, damage: 1, nature: DamageNature.Normal, chain: false });
    expect(zt.alive).toBe(true);
    expect(zt.buquCards.map((c) => c.id)).toEqual([first!.id]);
    const saver = at(players, 1);
    const peach = give(room, saver, 'peach', Suit.Heart, 8, CardType.Basic);
    let usedPeach = false;
    saver.agent = scripted({
      card: (req) => {
        if (req.pattern === 'peach' && req.context?.kind === 'rescue' && req.context.target === zt && !usedPeach) {
          usedPeach = true;
          return peach;
        }
        return null;
      },
    }).agent;
    const s2 = scripted({
      choice: (req) => (req.skill === 'buqu' ? 'alive' : req.choices[0]!),
      chosen: (req) => (req.reason === 'buqu' ? req.visible[0] ?? null : (req.visible[0] ?? null)),
    });
    zt.agent = s2.agent;
    const [second] = stack(room, [['jink', Suit.Spade, 5, CardType.Basic]]);
    await room.damage({ to: zt, damage: 1, nature: DamageNature.Normal, chain: false });
    // 到 -1 时两张同点 5→重复；桃只回到 0，濒死中先移除 1 张，剩 1 张点数全不同 → 再次选存活
    expect(zt.alive).toBe(true);
    expect(zt.hp).toBe(0);
    expect(zt.buquCards).toHaveLength(1);
    expect(s2.choices.map((c) => c.skill)).toEqual(['buqu']);
    const discardPhase = skillUsed(notes, 'buqu').filter((x) => x.detail.phase === 'discard');
    expect(discardPhase).toHaveLength(1);
    const gone = [...room.discardPile.map((c) => c.id)];
    expect([first!.id, second!.id].filter((id) => gone.includes(id))).toHaveLength(1);
  });

  it('不屈存活后回复体力：从 -2 逐点回血，每点移除多出的 1 张（由周泰自选），到 1 时全部弃置', async () => {
    const { room, notes, zt } = buquTable();
    zt.setHp(1);
    const picks: Card[] = [];
    const s = scripted({
      choice: (req) => (req.skill === 'buqu' ? 'alive' : req.choices[0]!),
      chosen: (req) => {
        if (req.reason !== 'buqu') return req.visible[0] ?? null;
        // 第一次移除点数 7 的牌，第二次移除点数 2 的牌
        const want = picks.length === 0 ? 7 : 2;
        const card = req.visible.find((c) => c.number === want) ?? req.visible[0] ?? null;
        if (card) picks.push(card);
        return card;
      },
    });
    zt.agent = s.agent;
    const top = stack(room, [
      ['slash', Suit.Heart, 2, CardType.Basic],
      ['jink', Suit.Spade, 7, CardType.Basic],
      ['peach', Suit.Club, 9, CardType.Basic],
    ]);
    await room.damage({ to: zt, damage: 3, nature: DamageNature.Normal, chain: false });
    expect(zt.hp).toBe(-2);
    expect(zt.buquCards.map((c) => c.id)).toEqual(top.map((c) => c.id));
    await room.recover(zt, 1, 'test');
    expect(zt.hp).toBe(-1);
    expect(zt.alive).toBe(true);
    expect(zt.buquCards.map((c) => c.number)).toEqual([2, 9]);
    expect(room.getCardPlace(top[1]!.id)).toBe(Place.DiscardPile);
    await room.recover(zt, 1, 'test');
    expect(zt.hp).toBe(0);
    expect(zt.buquCards.map((c) => c.number)).toEqual([9]);
    expect(room.getCardPlace(top[0]!.id)).toBe(Place.DiscardPile);
    await room.recover(zt, 1, 'test');
    expect(zt.hp).toBe(1);
    expect(zt.buquCards).toHaveLength(0);
    expect(room.getCardPlace(top[2]!.id)).toBe(Place.DiscardPile);
    expect(skillUsed(notes, 'buqu').map((x) => x.detail.phase)).toEqual(['reveal', 'alive', 'discard', 'discard', 'clear']);
    expect(picks.map((c) => c.number)).toEqual([7, 2]);
  });

  it('与卖血技能并存：负体力不屈存活后仍触发反馈（Damaged），获得伤害来源一张手牌；不屈牌不参与手牌/顺手', async () => {
    const { room, notes, players, zt } = buquTable();
    grantGeneralSkills(zt, ['fankui']);
    expect(zt.skills.map((s) => s.name)).toEqual(['buqu', 'fankui']);
    zt.setHp(1);
    const source = at(players, 1);
    const loot = give(room, source, 'slash', Suit.Spade, 6, CardType.Basic);
    zt.agent = scripted({
      choice: (req) => (req.skill === 'buqu' ? 'alive' : req.choices[0]!),
      invoke: (skill) => skill === 'fankui',
      chosen: (req) => (req.reason === 'fankui' ? (req.visible[0] ?? null) : (req.visible[0] ?? null)),
    }).agent;
    const [top] = stack(room, [['jink', Suit.Heart, 10, CardType.Basic]]);
    await room.damage({ from: source, to: zt, damage: 1, nature: DamageNature.Normal, chain: false });
    expect(zt.alive).toBe(true);
    expect(zt.hp).toBe(0);
    expect(skillUsed(notes, 'fankui')).toHaveLength(1);
    expect(zt.hand.map((c) => c.id)).toEqual([loot.id]);
    expect(zt.buquCards.map((c) => c.id)).toEqual([top!.id]);
    expect(room.discardPile.some((c) => c.id === loot.id)).toBe(false);
  });

  it('闪电式 3 点雷电伤害（无来源）：从 1 到 -2 亮 3 张，不屈牌公开在特殊区且不在牌堆/手牌', async () => {
    const { room, notes, zt } = buquTable();
    zt.setHp(1);
    zt.agent = scripted({ choice: (req) => (req.skill === 'buqu' ? 'alive' : req.choices[0]!) }).agent;
    const top = stack(room, [
      ['slash', Suit.Spade, 3, CardType.Basic],
      ['jink', Suit.Heart, 8, CardType.Basic],
      ['peach', Suit.Diamond, 12, CardType.Basic],
    ]);
    await room.damage({ to: zt, damage: 3, nature: DamageNature.Thunder, chain: false });
    expect(zt.alive).toBe(true);
    expect(zt.hp).toBe(-2);
    expect(zt.buquCards.map((c) => c.id)).toEqual(top.map((c) => c.id));
    for (const c of top) {
      expect(room.getCardOwner(c.id)).toBe(zt);
      expect(room.getCardPlace(c.id)).toBe(Place.Special);
    }
    expect(zt.hand).toHaveLength(0);
    const dmg = ofType<{ to: Player; amount: number; nature: string }>(notes, Notify.DamageTaken);
    expect(dmg).toHaveLength(1);
    expect(dmg[0]).toMatchObject({ to: zt, amount: 3, nature: DamageNature.Thunder });
  });

  it('AI 总选不死：真实 AiAgent 驱动周泰从 1 血到 0 仍存活并保留不屈牌', async () => {
    const { room, zt } = buquTable();
    zt.setHp(1);
    zt.agent = new AiAgent();
    const [top] = stack(room, [['slash', Suit.Club, 4, CardType.Basic]]);
    await room.damage({ to: zt, damage: 1, nature: DamageNature.Normal, chain: false });
    expect(zt.alive).toBe(true);
    expect(zt.hp).toBe(0);
    expect(zt.buquCards.map((c) => c.id)).toEqual([top!.id]);
  });

  it('AI 在移除多余不屈牌时优先弃置重复点数的牌（保留不同点数）', async () => {
    const { room, zt } = buquTable();
    zt.setHp(-1);
    const a = room.createCard('slash', Suit.Heart, 4, CardType.Basic);
    const b = room.createCard('jink', Suit.Spade, 4, CardType.Basic);
    const c = room.createCard('peach', Suit.Club, 9, CardType.Basic);
    for (const card of [a, b, c]) {
      zt.buquCards.push(card);
      room.setCardMapping(card.id, zt, Place.Special);
    }
    zt.agent = new AiAgent();
    await room.recover(zt, 1, 'test');
    expect(zt.hp).toBe(0);
    expect(zt.buquCards).toHaveLength(1);
    expect(zt.buquCards[0]!.number).toBe(9);
  });
});

// ── 诸葛亮 · 观星 ────────────────────────────────────────────────────────────

function guanxingTable(count: number, seed: number, arrange: (req: GuanxingRequest) => GuanxingAnswer | null | 'invalid-missing' | 'invalid-dup') {
  const t = table(count, seed);
  quiet(t.players);
  const zg = at(t.players, 0);
  landGeneral(zg, 'zhugeliang');
  const s = scripted({ invoke: (skill) => skill === 'guanxing' });
  const asked: GuanxingRequest[] = [];
  (s.agent as Agent).askForGuanxing = async (_p: Player, req: GuanxingRequest) => {
    asked.push(req);
    const answer = arrange(req);
    if (answer === 'invalid-missing') return { top: req.cards.slice(0, -1), bottom: [] };
    if (answer === 'invalid-dup') return { top: [req.cards[0]!, req.cards[0]!], bottom: req.cards.slice(1) };
    return answer;
  };
  zg.agent = s.agent;
  return { ...t, zg, s, asked };
}

describe('诸葛亮 · 观星 guanxing（旧经典 Chibi）', () => {
  it('X = 存活角色数且最多 5：2 人看 2、5 人看 5、8 人看 5；死者不计入', async () => {
    for (const [count, alive, expected] of [[2, 2, 2], [5, 5, 5], [8, 8, 5], [7, 5, 5], [4, 3, 3]] as const) {
      const { room, zg, asked } = guanxingTable(count, 810 + count, (req) => ({ top: [...req.cards], bottom: [] }));
      const specs: Array<[string, Suit, number, CardType]> = Array.from({ length: 8 }, (_, i) => ['slash', Suit.Heart, ((i % 9) + 2) as number, CardType.Basic]);
      stack(room, specs);
      for (const p of room.players.slice(alive)) p.alive = false;
      await playPhases(room, zg, [Phase.Start]);
      expect(asked).toHaveLength(1);
      expect(asked[0]!.cards).toHaveLength(expected);
      expect(asked[0]!.reason).toBe('guanxing');
      expect(zg.hp).toBe(zg.maxHp); // 正常存活
    }
  });

  it('任意数量任意顺序置顶/置底：牌 identity 不丢不重，后续摸牌按新顶序（含未观看的牌夹在中间）', async () => {
    const { room, zg } = guanxingTable(3, 820, (req) => ({ top: [req.cards[2]!, req.cards[0]!], bottom: [req.cards[1]!] }));
    const specs: Array<[string, Suit, number, CardType]> = [
      ['slash', Suit.Heart, 2, CardType.Basic],
      ['jink', Suit.Spade, 3, CardType.Basic],
      ['peach', Suit.Club, 4, CardType.Basic],
      ['slash', Suit.Diamond, 6, CardType.Basic],
      ['jink', Suit.Club, 7, CardType.Basic],
    ];
    const cards = stack(room, specs);
    const before = room.deck.map((c) => c.id);
    await playPhases(room, zg, [Phase.Start]);
    const [a, b, c, d, e] = cards as [Card, Card, Card, Card, Card];
    expect(room.deck.map((x) => x.id)).toEqual([c.id, a.id, d.id, e.id, b.id]);
    expect([...room.deck.map((x) => x.id)].sort()).toEqual([...before].sort());
    expect(new Set(room.deck.map((x) => x.id)).size).toBe(5);
    const drawn = await room.drawCards(zg, 4, true);
    expect(drawn.map((x) => x.id)).toEqual([c.id, a.id, d.id, e.id]);
  });

  it('拒绝发动：不观看不重排，日志写 SkillDeclined，牌堆保持原顺序', async () => {
    const t = table(3, 821);
    quiet(t.players);
    const zg = at(t.players, 0);
    landGeneral(zg, 'zhugeliang');
    const s = scripted({ invoke: (skill) => skill !== 'guanxing' });
    let asked = 0;
    (s.agent as Agent).askForGuanxing = async () => {
      asked += 1;
      return null;
    };
    zg.agent = s.agent;
    const cards = stack(t.room, [
      ['slash', Suit.Heart, 2, CardType.Basic],
      ['jink', Suit.Spade, 3, CardType.Basic],
      ['peach', Suit.Club, 4, CardType.Basic],
      ['slash', Suit.Diamond, 6, CardType.Basic],
    ]);
    await playPhases(t.room, zg, [Phase.Start]);
    expect(asked).toBe(0);
    expect(t.room.deck.map((c) => c.id)).toEqual(cards.map((c) => c.id));
    expect(s.invoked).toEqual(['guanxing']);
    expect(ofType<{ player: Player; skill: string }>(t.notes, Notify.SkillDeclined).some((d) => d.player === zg && d.skill === 'guanxing')).toBe(true);
    expect(skillUsed(t.notes, 'guanxing')).toHaveLength(0);
  });

  it('观星后影响判定与摸牌：置顶的牌先做判定牌，再被摸到', async () => {
    const { room, zg } = guanxingTable(3, 822, (req) => ({ top: [req.cards[1]!, req.cards[0]!], bottom: [req.cards[2]!] }));
    const cards = stack(room, [
      ['slash', Suit.Heart, 2, CardType.Basic],
      ['peach', Suit.Club, 9, CardType.Basic],
      ['jink', Suit.Spade, 3, CardType.Basic],
      ['slash', Suit.Diamond, 6, CardType.Basic],
    ]);
    const [a, b] = cards as [Card, Card];
    await playPhases(room, zg, [Phase.Start]);
    const judging: import('../src/engine').JudgeStruct = { who: zg, pattern: '.|club', good: true, reason: 'test-guanxing' };
    await room.judge(judging);
    expect(judging.card?.id).toBe(b.id);
    expect(room.discardPile.some((c) => c.id === b.id)).toBe(true);
    const drawn = await room.drawCards(zg, 1, true);
    expect(drawn.map((c) => c.id)).toEqual([a.id]);
  });

  it('隐私：公开日志只写观看 X 张/置顶 N/置底 M，不写牌名花色点数；GuanxingAsked 通知不进日志', async () => {
    const { room, notes, players, zg, asked } = guanxingTable(3, 823, (req) => ({ top: [req.cards[0]!], bottom: [req.cards[1]!, req.cards[2]!] }));
    stack(room, [
      ['peach', Suit.Heart, 2, CardType.Basic],
      ['lightning', Suit.Spade, 4, CardType.Trick],
      ['jink', Suit.Diamond, 8, CardType.Basic],
    ]);
    await playPhases(room, zg, [Phase.Start]);
    const other = at(players, 1);
    const payload = notes.find((n) => n.type === Notify.SkillUsed && (n.payload as { skill: string }).skill === 'guanxing')!.payload;
    const pub = logEntries(Notify.SkillUsed, payload, { human: other });
    expect(pub).toHaveLength(1);
    expect(pub[0]!.text).toContain('发动【观星】');
    expect(pub[0]!.text).toContain('观看牌堆顶 3 张牌');
    expect(pub[0]!.text).toContain('置顶 1 张');
    expect(pub[0]!.text).toContain('置底 2 张');
    for (const secret of ['桃', '闪电', '闪', '♥', '♠', '♦', 'peach', 'lightning']) {
      expect(pub[0]!.text).not.toContain(secret);
    }
    const askedNote = notes.find((n) => n.type === Notify.GuanxingAsked)!;
    expect(logEntries(Notify.GuanxingAsked, askedNote.payload, { human: other })).toEqual([]);
    expect(logEntries(Notify.GuanxingAsked, askedNote.payload, { human: zg })).toEqual([]);
    expect(asked[0]!.cards).toHaveLength(3);
  });

  it('返回非法排序（漏牌/重复牌）由引擎拒绝抛错', async () => {
    const missing = guanxingTable(3, 824, () => 'invalid-missing');
    stack(missing.room, [
      ['slash', Suit.Heart, 2, CardType.Basic],
      ['jink', Suit.Spade, 3, CardType.Basic],
      ['peach', Suit.Club, 4, CardType.Basic],
    ]);
    await expect(playPhases(missing.room, missing.zg, [Phase.Start])).rejects.toThrow('观星');
    const dup = guanxingTable(3, 825, () => 'invalid-dup');
    stack(dup.room, [
      ['slash', Suit.Heart, 2, CardType.Basic],
      ['jink', Suit.Spade, 3, CardType.Basic],
      ['peach', Suit.Club, 4, CardType.Basic],
    ]);
    await expect(playPhases(dup.room, dup.zg, [Phase.Start])).rejects.toThrow('观星');
  });

  it('与空城并存：skills 为 kongcheng+guanxing；无手牌时仍不能成为【杀】目标', async () => {
    const { room, zg } = guanxingTable(2, 826, (req) => ({ top: [...req.cards], bottom: [] }));
    expect(zg.skills.map((s) => s.name)).toEqual(['kongcheng', 'guanxing']);
    const enemy = at(room.players, 1);
    const slash = room.createCard('slash', Suit.Spade, 7, CardType.Basic);
    expect(canSelectTarget(room, enemy, slash, [], zg)).toBe(false);
    zg.hand.push(room.createCard('jink', Suit.Heart, 2, CardType.Basic));
    expect(canSelectTarget(room, enemy, slash, [], zg)).toBe(true);
  });

  it('真实 AiAgent 策略：好牌置顶给自己摸（桃、闪优先），废牌闪电置底', async () => {
    const t = table(3, 827);
    quiet(t.players);
    const zg = at(t.players, 0);
    landGeneral(zg, 'zhugeliang');
    zg.agent = new AiAgent();
    const cards = stack(t.room, [
      ['lightning', Suit.Spade, 1, CardType.Trick],
      ['peach', Suit.Heart, 3, CardType.Basic],
      ['slash', Suit.Club, 7, CardType.Basic],
    ]);
    const [lightning, peach, slash] = cards as [Card, Card, Card];
    await playPhases(t.room, zg, [Phase.Start]);
    expect(t.room.deck.map((c) => c.id)).toEqual([peach.id, slash.id, lightning.id]);
    const drawn = await t.room.drawCards(zg, 2, true);
    expect(drawn.map((c) => c.id)).toEqual([peach.id, slash.id]);
  });

  it('真实 AiAgent 策略：下家是敌方且有【乐不思蜀】判定时，第三张放对其不利的判定牌；下家是友方时不干扰', async () => {
    const setup = async (zgRole: Role, nextRole: Role) => {
      const t = table(4, 828);
      quiet(t.players);
      const zg = at(t.players, 0);
      const next = at(t.players, 1);
      zg.role = zgRole;
      next.role = nextRole;
      landGeneral(zg, 'zhugeliang');
      zg.agent = new AiAgent();
      give(t.room, next, 'indulgence', Suit.Heart, 6, CardType.Trick, Place.DelayedTrick);
      const [peach, jink, heartSlash, lightning] = stack(t.room, [
        ['peach', Suit.Heart, 3, CardType.Basic],
        ['jink', Suit.Diamond, 2, CardType.Basic],
        ['slash', Suit.Heart, 9, CardType.Basic],
        ['lightning', Suit.Spade, 1, CardType.Trick],
      ]) as [Card, Card, Card, Card];
      await playPhases(t.room, zg, [Phase.Start]);
      return { order: t.room.deck.map((c) => c.id), peach, jink, heartSlash, lightning };
    };
    // 反贼观星看主公下家（敌）：前两张桃/闪给自己，第三张黑桃闪电让下家乐不思蜀判定失败（非红桃）
    const enemy = await setup(Role.Rebel, Role.Lord);
    expect(enemy.order).toEqual([enemy.peach.id, enemy.jink.id, enemy.lightning.id, enemy.heartSlash.id]);
    // 忠臣观星看主公下家（友）：不干扰，只把桃/闪置顶，其余按原顺序置底
    const ally = await setup(Role.Loyalist, Role.Lord);
    expect(ally.order).toEqual([ally.peach.id, ally.jink.id, ally.heartSlash.id, ally.lightning.id]);
  });
});

// ── 徐晃 · 断粮 ──────────────────────────────────────────────────────────────

function duanliangTable(count = 6, seed = 831) {
  const t = table(count, seed);
  quiet(t.players);
  const xh = at(t.players, 0);
  landGeneral(xh, 'xuhuang');
  xh.phase = Phase.Play;
  return { ...t, xh };
}

const supplyCandidates = (room: Room, player: Player): CardCandidate[] =>
  room.usableCardsOf(player).filter((c) => c.card.objectName === 'supply_shortage' && c.card.viewAsSkill === 'duanliang');

describe('徐晃 · 断粮 duanliang（虚拟【兵粮寸断】）', () => {
  it('转化范围：黑桃/梅花基本牌或装备牌（手牌与装备区）→虚拟兵粮寸断；红牌与黑色锦囊不可', () => {
    const { room, xh } = duanliangTable();
    const blackSlash = give(room, xh, 'slash', Suit.Spade, 7, CardType.Basic);
    const clubJink = give(room, xh, 'jink', Suit.Club, 3, CardType.Basic);
    give(room, xh, 'slash', Suit.Heart, 8, CardType.Basic);
    give(room, xh, 'dismantlement', Suit.Spade, 3, CardType.Trick);
    give(room, xh, 'peach', Suit.Diamond, 12, CardType.Basic);
    const blackEquip = wear(room, xh, 'QinggangSword', EquipSlot.Weapon, Suit.Spade, 6);
    wear(room, xh, 'EightDiagram', EquipSlot.Armor, Suit.Heart, 2);
    const cands = supplyCandidates(room, xh);
    expect(cands.map((c) => c.card.subcards?.[0]).sort()).toEqual([blackSlash.id, clubJink.id, blackEquip.id].sort());
    for (const c of cands) {
      expect(c.card.objectName).toBe('supply_shortage');
      expect(c.card.type).toBe(CardType.Trick);
      expect(c.card.viewAsSkill).toBe('duanliang');
      expect(c.card.id).toBeLessThan(0);
    }
    expect(room.usableCardsOf(xh).some((c) => c.card.objectName === 'supply_shortage' && c.card.subcards?.[0] === blackSlash.id && c.card.recast === true)).toBe(false);
  });

  it('使用距离：徐晃对兵粮寸断距离上限 +1（距离 1、2 可用，距离 3 不可）；其他角色基础距离仍为 1；奇才忽略距离', () => {
    const { room, players, xh } = duanliangTable(6);
    const blackSlash = give(room, xh, 'slash', Suit.Spade, 7, CardType.Basic);
    const virtual = room.createVirtualCard('supply_shortage', CardType.Trick, [blackSlash]);
    virtual.viewAsSkill = 'duanliang';
    const targets = players.slice(1);
    expect(targets.map((t) => xh.distanceTo(t))).toEqual([1, 2, 3, 2, 1]);
    expect(room.correctTrickDistanceLimit(xh, virtual)).toBe(1);
    expect(canSelectTarget(room, xh, virtual, [], at(players, 1))).toBe(true); // d1
    expect(canSelectTarget(room, xh, virtual, [], at(players, 2))).toBe(true); // d2
    expect(canSelectTarget(room, xh, virtual, [], at(players, 3))).toBe(false); // d3
    expect(canSelectTarget(room, xh, virtual, [], at(players, 4))).toBe(true); // d2
    expect(canSelectTarget(room, xh, virtual, [], xh)).toBe(false); // 不能对自己
    // 其他人（无断粮）用同名虚拟牌：基础距离 1，距离 2 不可
    const other = at(players, 1);
    const plain = room.createVirtualCard('supply_shortage', CardType.Trick, [room.createCard('slash', Suit.Club, 2, CardType.Basic)]);
    expect(room.correctTrickDistanceLimit(other, plain)).toBe(0);
    expect(canSelectTarget(room, other, plain, [], at(players, 3))).toBe(false); // 他人到 seat3 距离 2
    expect(canSelectTarget(room, other, plain, [], at(players, 2))).toBe(true);
    // 奇才：使用锦囊无距离限制（+1000）
    grantGeneralSkills(xh, ['qicai']);
    expect(room.correctTrickDistanceLimit(xh, virtual)).toBeGreaterThanOrEqual(1000);
    expect(canSelectTarget(room, xh, virtual, [], at(players, 3))).toBe(true);
  });

  it('帷幕（贾诩）：黑色锦囊兵粮寸断不能指定贾诩；目标判定区已有兵粮寸断时不能再指定', async () => {
    const { room, players, xh } = duanliangTable(3);
    const jiaxu = at(players, 1);
    landGeneral(jiaxu, 'jiaxu');
    const blackSlash = give(room, xh, 'slash', Suit.Spade, 7, CardType.Basic);
    const cand = supplyCandidates(room, xh)[0]!;
    expect(canSelectTarget(room, xh, cand.card, [], jiaxu)).toBe(false);
    await expect(room.useCard({ from: xh, card: cand.card, to: [jiaxu], reason: 'play' })).rejects.toThrow('被禁止');
    // 非贾诩目标可用；已有同名兵粮寸断后不能再指定
    const p2 = at(players, 2);
    const club = give(room, xh, 'jink', Suit.Club, 4, CardType.Basic);
    const virtual = room.createVirtualCard('supply_shortage', CardType.Trick, [club]);
    virtual.viewAsSkill = 'duanliang';
    await room.useCard({ from: xh, card: virtual, to: [p2], reason: 'play' });
    expect(p2.judgeZone.some((c) => c.objectName === 'supply_shortage')).toBe(true);
    expect(p2.containsTrick('supply_shortage')).toBe(true);
    const third = give(room, xh, 'jink', Suit.Spade, 9, CardType.Basic);
    const virtual2 = room.createVirtualCard('supply_shortage', CardType.Trick, [third]);
    virtual2.viewAsSkill = 'duanliang';
    expect(canSelectTarget(room, xh, virtual2, [], p2)).toBe(false);
    expect(room.getCardPlace(blackSlash.id)).toBe(Place.Hand);
  });

  it('真实使用进判定区：虚拟牌在目标判定区、子牌进入虚拟延时保留区（不发弃牌堆/非手牌），记录最初使用者并通知', async () => {
    const { room, notes, players, xh } = duanliangTable(3);
    const solo = at(players, 1);
    const blackSlash = give(room, xh, 'slash', Suit.Spade, 7, CardType.Basic);
    const cand = supplyCandidates(room, xh)[0]!;
    expect(cand.targets[0]).toBe(solo);
    await room.useCard({ from: xh, card: cand.card, to: [solo], reason: 'play' });
    expect(xh.hand).toHaveLength(0);
    expect(solo.judgeZone.map((c) => c.id)).toEqual([cand.card.id]);
    expect(room.getCardPlace(cand.card.id)).toBe(Place.DelayedTrick);
    expect(room.getCardPlace(blackSlash.id)).toBe(Place.Special);
    expect(room.discardPile.some((c) => c.id === blackSlash.id)).toBe(false);
    expect(xh.hand.some((c) => c.id === blackSlash.id)).toBe(false);
    expect(room.delayedTrickUserOf(cand.card.id)).toBe(xh);
    const placed = ofType<{ card: Card; from: Player; to: Player }>(notes, Notify.DelayedTrickPlaced);
    expect(placed).toHaveLength(1);
    expect(placed[0]).toMatchObject({ card: cand.card, from: xh, to: solo });
    const usedNotes = ofType<{ player: Player; card: Card; targets: Player[] }>(notes, Notify.CardUsed);
    expect(usedNotes).toHaveLength(1);
    expect(usedNotes[0]!.card.objectName).toBe('supply_shortage');
    expect(usedNotes[0]!.targets).toEqual([solo]);
  });

  it('判定梅花：不跳过摸牌阶段，兵粮寸断结算进弃牌堆且子牌保留区释放进弃牌堆', async () => {
    const { room, notes, players, xh } = duanliangTable(3);
    const target = at(players, 1);
    const blackSlash = give(room, xh, 'slash', Suit.Spade, 7, CardType.Basic);
    const cand = supplyCandidates(room, xh)[0]!;
    const virtual = cand.card;
    await room.useCard({ from: xh, card: virtual, to: [target], reason: 'play' });
    const [clubJudge] = stack(room, [['slash', Suit.Club, 4, CardType.Basic]]);
    await playPhases(room, target, [Phase.Judge]);
    expect(target.skippedPhases.size).toBe(0);
    expect(target.judgeZone).toHaveLength(0);
    expect(room.getCardPlace(virtual.id)).toBe(Place.DiscardPile);
    expect(room.getCardPlace(blackSlash.id)).toBe(Place.DiscardPile);
    expect(room.discardPile.map((c) => c.id)).toContain(blackSlash.id);
    const jf = ofType<{ who: Player; reason: string; good: boolean; card?: Card }>(notes, Notify.JudgeFinished);
    expect(jf[jf.length - 1]).toMatchObject({ who: target, reason: 'supply_shortage', good: true });
    expect(jf[jf.length - 1]!.card?.id).toBe(clubJudge!.id);
    const cleared = ofType<{ card: Card; player: Player; reason?: string }>(notes, Notify.DelayedTrickCleared);
    expect(cleared.some((c) => c.card.id === virtual.id && c.player === target && c.reason !== 'nullified')).toBe(true);
  });

  it('判定非梅花（红桃/方块/黑桃）：跳过摸牌阶段；出牌阶段仍正常进行（乐与兵粮分别跳不同阶段）', async () => {
    for (const suit of [Suit.Heart, Suit.Diamond, Suit.Spade]) {
      const { room, notes, players, xh } = duanliangTable(2, 840);
      const target = at(players, 1);
      const playsAgent = scripted({ play: () => null });
      target.agent = playsAgent.agent;
      const blackSlash = give(room, xh, 'slash', Suit.Club, 7, CardType.Basic);
      const cand = supplyCandidates(room, xh)[0]!;
      await room.useCard({ from: xh, card: cand.card, to: [target], reason: 'play' });
      stack(room, [['jink', suit, 6, CardType.Basic], ['slash', Suit.Club, 2, CardType.Basic]]);
      const handBefore = target.hand.length;
      const plays = playsAgent.plays;
      await playPhases(room, target);
      expect(target.skippedPhases.has(Phase.Draw)).toBe(true);
      expect(target.hand.length).toBe(handBefore); // 没摸牌
      expect(plays.length).toBe(1); // 出牌阶段照常询问过
      expect(ofType<{ player: Player; phase: string }>(notes, Notify.PhaseSkipped).some((p) => p.player === target && p.phase === Phase.Draw)).toBe(true);
      expect(ofType<{ player: Player; phase: string }>(notes, Notify.PhaseSkipped).some((p) => p.player === target && p.phase === Phase.Play)).toBe(false);
      expect(room.getCardPlace(blackSlash.id)).toBe(Place.DiscardPile);
    }
  });

  it('无懈可击抵消：不进行判定、不跳摸牌阶段，虚拟兵粮与子牌都进弃牌堆', async () => {
    const { room, notes, players, xh } = duanliangTable(3);
    const target = at(players, 1);
    const user = at(players, 2);
    const blackSlash = give(room, xh, 'slash', Suit.Spade, 7, CardType.Basic);
    const cand = supplyCandidates(room, xh)[0]!;
    const virtual = cand.card;
    await room.useCard({ from: xh, card: virtual, to: [target], reason: 'play' });
    const nullCard = give(room, user, 'nullification', Suit.Spade, 11, CardType.Trick);
    user.agent = scripted({ card: (req) => (req.pattern === 'nullification' && req.context?.kind === 'nullify' && req.context.card === virtual ? nullCard : null) }).agent;
    stack(room, [['slash', Suit.Club, 4, CardType.Basic]]);
    await playPhases(room, target, [Phase.Judge]);
    expect(target.judgeZone).toHaveLength(0);
    expect(target.skippedPhases.size).toBe(0);
    expect(ofType(notes, Notify.JudgeFinished).filter((j) => (j as { reason: string }).reason === 'supply_shortage')).toHaveLength(0);
    expect(room.getCardPlace(virtual.id)).toBe(Place.DiscardPile);
    expect(room.getCardPlace(blackSlash.id)).toBe(Place.DiscardPile);
    expect(room.deck).toHaveLength(1); // 判定牌没被抽走
    expect(ofType<{ card: Card; reason?: string }>(notes, Notify.DelayedTrickCleared).some((c) => c.card.id === virtual.id && c.reason === 'nullified')).toBe(true);
    expect(ofType(notes, Notify.Nullified)).toHaveLength(1);
  });

  it('被过河拆桥弃置 / 被顺手牵羊获得：虚拟牌离区、子牌保留区正确释放（不留给判定阶段、不重复）', async () => {
    const { room, notes, players, xh } = duanliangTable(3);
    const target = at(players, 1);
    const user = at(players, 2);
    const first = give(room, xh, 'slash', Suit.Spade, 7, CardType.Basic);
    const cand = supplyCandidates(room, xh)[0]!;
    const virtual = cand.card;
    await room.useCard({ from: xh, card: virtual, to: [target], reason: 'play' });
    // 过河拆桥：拆掉判定区的虚拟兵粮
    const dismantle = give(room, user, 'dismantlement', Suit.Spade, 3, CardType.Trick);
    user.agent = scripted({ chosen: (req) => (req.reason === 'dismantlement' ? (req.visible.find((c) => c.id === virtual.id) ?? null) : (req.visible[0] ?? null)) }).agent;
    await room.useCard({ from: user, card: dismantle, to: [target], reason: 'play' });
    expect(target.judgeZone).toHaveLength(0);
    expect(room.getCardPlace(first.id)).toBe(Place.DiscardPile);
    expect(room.getCardPlace(virtual.id)).toBe(Place.DiscardPile);
    // 顺手牵羊：虚拟牌换成子牌拿到使用者手里
    const xh2 = at(players, 0);
    const second = give(room, xh2, 'jink', Suit.Club, 4, CardType.Basic);
    const cand2 = supplyCandidates(room, xh2)[0]!;
    const virtual2 = cand2.card;
    await room.useCard({ from: xh2, card: virtual2, to: [target], reason: 'play' });
    const snatch = give(room, user, 'snatch', Suit.Spade, 3, CardType.Trick);
    user.agent = scripted({ chosen: (req) => (req.reason === 'snatch' ? (req.visible.find((c) => c.id === virtual2.id) ?? null) : (req.visible[0] ?? null)) }).agent;
    await room.useCard({ from: user, card: snatch, to: [target], reason: 'play' });
    expect(target.judgeZone).toHaveLength(0);
    expect(room.getCardPlace(virtual2.id)).toBe(Place.DiscardPile);
    expect(room.getCardPlace(second.id)).toBe(Place.Hand);
    expect(room.getCardOwner(second.id)).toBe(user);
    expect(user.hand.some((c) => c.id === second.id)).toBe(true);
    expect(notes.length).toBeGreaterThan(0);
  });

  it('与乐不思蜀共存：两个延时锦囊各自判定、分别跳过摸牌/出牌阶段；后放先判', async () => {
    const { room, notes, players, xh } = duanliangTable(2);
    const target = at(players, 1);
    const ind = give(room, target, 'indulgence', Suit.Heart, 6, CardType.Trick, Place.DelayedTrick);
    // 先给判定区放乐不思蜀（上面直接放进判定区），再用断粮把兵粮放进判定区（排在乐之后）
    const xhSeat = at(players, 0);
    const blackSlash = give(room, xhSeat, 'slash', Suit.Spade, 7, CardType.Basic);
    const cand = supplyCandidates(room, xhSeat)[0]!;
    void xh;
    await room.useCard({ from: xhSeat, card: cand.card, to: [target], reason: 'play' });
    expect(target.judgeZone.map((c) => c.objectName)).toEqual(['indulgence', 'supply_shortage']);
    stack(room, [
      ['slash', Suit.Spade, 3, CardType.Basic], // 兵粮先判：非梅花 → 跳摸牌
      ['jink', Suit.Diamond, 4, CardType.Basic], // 乐后判：非红桃 → 跳出牌
      ['slash', Suit.Club, 5, CardType.Basic],
    ]);
    const plays = scripted({ play: () => null });
    target.agent = plays.agent;
    await playPhases(room, target, [Phase.Judge]);
    expect(target.judgeZone).toHaveLength(0);
    expect(target.skippedPhases.has(Phase.Draw)).toBe(true);
    expect(target.skippedPhases.has(Phase.Play)).toBe(true);
    const judges = ofType<{ reason: string; good: boolean }>(notes, Notify.JudgeFinished).map((j) => `${j.reason}:${j.good}`);
    expect(judges).toEqual(['supply_shortage:false', 'indulgence:false']);
    expect(room.getCardPlace(ind.id)).toBe(Place.DiscardPile);
    expect(room.getCardPlace(blackSlash.id)).toBe(Place.DiscardPile);
    // 阶段真的被跳过：摸牌不摸、出牌不询问
    const handBefore = target.hand.length;
    await playPhases(room, target, [Phase.Draw, Phase.Play]);
    expect(target.hand.length).toBe(handBefore);
    expect(plays.plays).toHaveLength(0);
  });

  it('AI：敌方在可及范围时选断粮（虚拟兵粮寸断）而非不用；只对友方可用时拒绝（不资敌）', async () => {
    const enemy = duanliangTable(2, 850);
    const xh = enemy.xh;
    const foe = at(enemy.players, 1);
    xh.role = Role.Rebel;
    foe.role = Role.Lord;
    give(enemy.room, xh, 'slash', Suit.Spade, 7, CardType.Basic);
    const cands = supplyCandidates(enemy.room, xh);
    expect(cands).toHaveLength(1);
    const answer = await new AiAgent().askForUseCard(xh, { candidates: cands });
    expect(answer?.card.objectName).toBe('supply_shortage');
    expect(answer?.targets).toEqual([foe]);

    const ally = duanliangTable(2, 851);
    const xh2 = ally.xh;
    const lord = at(ally.players, 1);
    xh2.role = Role.Loyalist;
    lord.role = Role.Lord;
    give(ally.room, xh2, 'slash', Suit.Spade, 7, CardType.Basic);
    const cands2 = supplyCandidates(ally.room, xh2);
    expect(cands2).toHaveLength(1);
    expect(await new AiAgent().askForUseCard(xh2, { candidates: cands2 })).toBeNull();
  });
});

void skillUsed;
