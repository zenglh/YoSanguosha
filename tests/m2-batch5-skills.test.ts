import { describe, expect, it } from 'vitest';
import { AiAgent } from '../src/ai/ai-agent';
import {
  CardType, EquipSlot, Notify, Phase, Place, Suit, createGeneralSkill, landGeneral, playPhases,
} from '../src/engine';
import type { Card, Player } from '../src/engine';
import { logEntries } from '../src/shared/log';
import { activeNames, at, give, ofType, scripted, silent as silentAgent, skillOnce, stack, table, used, wear } from './m2-batch5-helpers';

// ── 制衡 ──────────────────────────────────────────────────────────────────

describe('孙权 · 制衡', () => {
  it('弃任意数量手牌与装备区牌（至少1张），真实弃置后摸等量；牌面公开弃牌、摸牌隐私；每阶段仅一次，不用也能正常出牌', async () => {
    const a = table(2, 5);
    const sq = at(a.players, 0); const p1 = at(a.players, 1);
    landGeneral(sq, 'sunquan');
    // 挂上枭姬验证「装备区牌被弃」走真实离区事件（失去装备后触发枭姬）
    sq.addSkill(createGeneralSkill('xiaoji', sq));
    const s1 = give(a.room, sq, 'slash', Suit.Spade, 7);
    const peach = give(a.room, sq, 'peach', Suit.Heart, 3);
    const bow = wear(a.room, sq, 'Crossbow', EquipSlot.Weapon, Suit.Club, 1);
    const [d1, d2, d3, d4] = stack(a.room, [
      ['jink', Suit.Diamond, 4], ['slash', Suit.Club, 8], ['jink', Suit.Heart, 9], ['jink', Suit.Spade, 10],
    ]);
    let xiaojiAsked = 0;
    const s = scripted({
      play: skillOnce('zhiheng'),
      cards: (req) => req.candidates.filter((c) => c.id === s1.id || c.id === bow.id),
      invoke: (skill) => {
        if (skill !== 'xiaoji') return false;
        xiaojiAsked += 1;
        return true;
      },
    });
    sq.agent = s.agent;
    await playPhases(a.room, sq, [Phase.Play]);
    expect(s.cardReqs).toHaveLength(1);
    expect(s.cardReqs[0]).toMatchObject({ reason: 'zhiheng', min: 1, max: 3, purpose: 'cost' });
    expect(s.cardReqs[0]?.candidates.map((c) => c.id).sort()).toEqual([s1.id, peach.id, bow.id].sort());
    expect(activeNames(s.plays, 0)).toEqual(['zhiheng']);
    // 第二次询问时制衡已不在按钮里（限一次）；枭姬摸了两张所以牌堆剩两张
    expect(activeNames(s.plays, 1)).toEqual([]);
    expect(xiaojiAsked).toBe(1); // 失去装备区牌触发枭姬
    expect(sq.equips.size).toBe(0);
    expect(a.room.discardPile.map((c) => c.id)).toEqual(expect.arrayContaining([s1.id, bow.id]));
    // 制衡摸 2（d3/d4 被枭姬先摸走 d1/d2），手牌 = 桃 + d1 + d2 + d3 + d4
    expect(sq.hand.map((c) => c.id)).toEqual(expect.arrayContaining([peach.id, d1!.id, d2!.id, d3!.id, d4!.id]));
    const discarded = ofType<{ cards: Card[]; places: string[]; skill?: string }>(a.notes, Notify.CardsDiscarded);
    expect(discarded).toHaveLength(1);
    expect(discarded[0]?.skill).toBe('zhiheng');
    expect(discarded[0]?.cards.map((c) => c.id)).toEqual([s1.id, bow.id]);
    expect(discarded[0]?.places).toEqual(['hand', 'equip']);
    expect(used(a.notes, 'zhiheng')[0]?.detail).toMatchObject({ count: 2 });
    const drawn = ofType<{ player: Player; cards: Card[] }>(a.notes, Notify.CardsDrawn);
    expect(drawn.some((d) => d.player === sq && d.cards.length === 2)).toBe(true);
    // 日志：弃牌公开牌面；摸牌只对本人显示牌面，旁观者只见张数
    const skillLine = logEntries(Notify.SkillUsed, { player: sq, skill: 'zhiheng', detail: { count: 2 } })[0]?.text;
    expect(skillLine).toBe('你 发动【制衡】：弃置 2 张牌，然后摸 2 张牌');
    const discardLine = logEntries(Notify.CardsDiscarded, { player: sq, cards: [s1, bow], places: ['hand', 'equip'], skill: 'zhiheng' })[0]?.text ?? '';
    expect(discardLine).toContain('【杀】♠7');
    expect(discardLine).toContain('【诸葛连弩】♣A');
    expect(discardLine).toContain('制衡');
    const mine = logEntries(Notify.CardsDrawn, { player: sq, cards: [d2!] }, { human: sq })[0]?.text ?? '';
    const others = logEntries(Notify.CardsDrawn, { player: sq, cards: [d2!] }, { human: p1 })[0]?.text ?? '';
    expect(mine).toContain('【杀】♣8');
    expect(others).toBe('你 摸了 1 张牌');
    expect(others).not.toContain('杀');
  });

  it('不用技能仍可正常出牌；取消不扣牌；无牌按钮不出现；非法应答被拒；下个出牌阶段刷新', async () => {
    // 不用技能：正常用杀
    const a = table(2, 6);
    const sq = at(a.players, 0); const p1 = at(a.players, 1);
    landGeneral(sq, 'sunquan');
    const sl = give(a.room, sq, 'slash', Suit.Spade, 7);
    const s = scripted({ play: (req, i) => (i === 0 ? { card: sl, targets: [p1] } : null) });
    sq.agent = s.agent; p1.agent = silentAgent();
    await playPhases(a.room, sq, [Phase.Play]);
    expect(p1.hp).toBe(3);
    expect(used(a.notes, 'zhiheng')).toEqual([]);
    expect(activeNames(s.plays, 0)).toEqual(['zhiheng']);

    // 取消（选牌返回 null）：不扣牌、不摸牌、不记次数；第二次询问仍可点
    const b = table(2, 7);
    const sq2 = at(b.players, 0); const q1 = at(b.players, 1);
    landGeneral(sq2, 'sunquan');
    const hold = give(b.room, sq2, 'peach', Suit.Heart, 3);
    const [top] = stack(b.room, [['jink', Suit.Diamond, 4]]);
    const sb = scripted({ play: skillOnce('zhiheng'), cards: () => null });
    sq2.agent = sb.agent;
    await playPhases(b.room, sq2, [Phase.Play]);
    expect(sq2.hand.map((c) => c.id)).toEqual([hold.id]);
    expect(used(b.notes, 'zhiheng')).toEqual([]);
    expect(sb.plays.map((_, i) => activeNames(sb.plays, i))).toEqual([['zhiheng'], ['zhiheng']]);
    expect(top).toBeDefined();
    expect(q1.hand).toHaveLength(0);

    // 空手空装备：按钮不出现
    const c = table(2, 8);
    const sq3 = at(c.players, 0);
    landGeneral(sq3, 'sunquan');
    const sc = scripted();
    sq3.agent = sc.agent;
    await playPhases(c.room, sq3, [Phase.Play]);
    expect(sc.plays).toHaveLength(1);
    expect(activeNames(sc.plays, 0)).toEqual([]);

    // 非法应答：0 张 / 不在候选 / 重复 / 非数组 → Room.askForCards 抛错；null = 取消
    const d = table(2, 9);
    const sq4 = at(d.players, 0);
    landGeneral(sq4, 'sunquan');
    const x1 = give(d.room, sq4, 'slash', Suit.Spade, 7);
    const foreign = give(d.room, at(d.players, 1), 'jink', Suit.Heart, 2);
    sq4.phase = Phase.Play;
    for (const bad of [[] as Card[], [foreign], [x1, x1], 'oops' as unknown as Card[]] as const) {
      sq4.agent = { ...scripted().agent, askForCards: async () => (Array.isArray(bad) ? [...bad] : (bad as unknown as Card[])) };
      await expect(d.room.askForCards(sq4, { reason: 'zhiheng', candidates: [x1], min: 1, max: 1 })).rejects.toThrow();
    }
    sq4.agent = { ...scripted().agent, askForCards: async () => null };
    expect(await d.room.askForCards(sq4, { reason: 'zhiheng', candidates: [x1], min: 1, max: 1 })).toBeNull();
    // 旧 Agent 未实现 askForCards：回退取前 min 张
    sq4.agent = silentAgent();
    expect((await d.room.askForCards(sq4, { reason: 'zhiheng', candidates: [x1], min: 1, max: 1 }))?.map((c) => c.id) ?? []).toEqual([x1.id]);

    // 两个出牌阶段：次数刷新
    const e = table(2, 10);
    const sq5 = at(e.players, 0);
    landGeneral(sq5, 'sunquan');
    give(e.room, sq5, 'slash', Suit.Spade, 7);
    give(e.room, sq5, 'peach', Suit.Heart, 3);
    stack(e.room, [['jink', Suit.Diamond, 4], ['jink', Suit.Club, 5], ['jink', Suit.Heart, 6], ['jink', Suit.Spade, 8]]);
    const se = scripted({
      play: (req) => (req.activeSkills.some((o) => o.skill === 'zhiheng') ? { skill: 'zhiheng' } : null),
      cards: (req) => req.candidates.slice(0, 1),
    });
    sq5.agent = se.agent;
    await playPhases(e.room, sq5, [Phase.Play]);
    expect(used(e.notes, 'zhiheng')).toHaveLength(1);
    await playPhases(e.room, sq5, [Phase.Play]);
    expect(used(e.notes, 'zhiheng')).toHaveLength(2);
  });

  it('AI：只把低价值非装备手牌换掉；全是好牌/装备则不用', async () => {
    const a = table(2, 11);
    const sq = at(a.players, 0);
    landGeneral(sq, 'sunquan');
    const junk = give(a.room, sq, 'lightning', Suit.Spade, 1, CardType.Trick, Place.Hand);
    const peach = give(a.room, sq, 'peach', Suit.Heart, 3);
    const [top] = stack(a.room, [['jink', Suit.Diamond, 4]]);
    sq.agent = new AiAgent();
    await playPhases(a.room, sq, [Phase.Play]);
    expect(used(a.notes, 'zhiheng')).toHaveLength(1);
    expect(a.room.discardPile.map((c) => c.id)).toContain(junk.id);
    expect(a.room.discardPile.map((c) => c.id)).not.toContain(peach.id);
    expect(sq.hand.map((c) => c.id)).toEqual(expect.arrayContaining([peach.id, top!.id]));

    const b = table(2, 12);
    const sq2 = at(b.players, 0);
    landGeneral(sq2, 'sunquan');
    give(b.room, sq2, 'peach', Suit.Heart, 3);
    wear(b.room, sq2, 'Crossbow', EquipSlot.Weapon);
    b.room.setDrawPile([]);
    sq2.phase = Phase.Play;
    const decision = await new AiAgent().askForPlayAction(sq2, { candidates: [], activeSkills: b.room.activeSkillsOf(sq2) });
    expect(decision).toBeNull();
  });
});

