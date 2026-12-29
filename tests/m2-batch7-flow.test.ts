import { describe, expect, it } from 'vitest';
import {
  CardType,
  DamageNature,
  EquipSlot,
  Notify,
  Phase,
  Player,
  Place,
  Role,
  Suit,
  grantGeneralSkills,
  grantLordSkill,
  landGeneral,
  playPhases,
} from '../src/engine';
import type { Card } from '../src/engine';
import {
  at,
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
 * 批次 7 的回合/阶段驱动技能：放权（fangquan · 额外回合队列）、巧变（qiaobian · 跳阶段）、
 * 断肠（duanchang · 死亡失去所有技能）。全部真实 Room/阶段循环/事件。
 */

const fillStack = (room: import('../src/engine').Room, n: number) =>
  stack(room, Array.from({ length: n }, (_, i) => ['slash', Suit.Club, ((i % 9) + 2) as number, CardType.Basic] as [string, Suit, number, CardType]));

const turnSeq = (notes: readonly { type: Notify; payload: unknown }[], type: Notify) =>
  ofType<{ player: Player; extra?: boolean }>(notes, type).map((p) => `${p.player.seat}${p.extra === true ? '*' : ''}`);

// ── 放权 ────────────────────────────────────────────────────────────────────

describe('放权（刘禅）：可跳过出牌阶段；回合结束时弃一张手牌令一名其他角色获得额外回合', () => {
  const fangquanTable = (count: number, seed: number) => {
    const a = table(count, seed);
    const ls = at(a.players, 0);
    landGeneral(ls, 'liushan'); // xiangle + fangquan，maxHp3
    return { ...a, ls };
  };
  const lsAgent = (
    target: Player,
    opts: { skip?: boolean; give?: boolean } = {},
  ) => {
    const captured: { cards: number[]; picks: number[][] } = { cards: [], picks: [] };
    const agent = scripted({
      play: () => null,
      invoke: (skill, data) =>
        skill === 'fangquan' && (data as { phase?: string } | undefined)?.phase === 'play' ? opts.skip !== false : false,
      cards: (req) => {
        if (req.reason !== 'fangquan') return req.candidates.slice(0, req.min);
        captured.cards = req.candidates.map((c) => c.id);
        return opts.give === false ? null : [req.candidates[0]!];
      },
      pick: (cands, reason) => {
        if (reason !== 'fangquan') return null;
        captured.picks.push(cands.map((p) => p.seat));
        return cands.includes(target) ? target : null;
      },
    }).agent;
    return { agent, captured };
  };

  it('跳过出牌阶段→回合结束时弃 1 手牌→目标获得完整额外回合（摸牌并行动）→回到原座次顺序', async () => {
    const { room, notes, players, ls } = fangquanTable(4, 501);
    const [p1, p2, p3] = players.slice(1) as [Player, Player, Player];
    ls.maxHp = 6;
    ls.setHp(6);
    const h1 = give(room, ls, 'slash', Suit.Club, 3);
    const h2 = give(room, ls, 'jink', Suit.Heart, 2);
    const s = lsAgent(p2);
    ls.agent = s.agent;
    for (const p of [p1, p2, p3]) p.agent = silent();
    // p2 在额外回合里真实出一张【杀】（证明额外回合的每个阶段/出牌循环都真的执行）
    give(room, p2, 'slash', Suit.Spade, 7);
    p2.agent = scripted({
      play: (req) => {
        const candidate = req.candidates.find((c) => c.card.objectName === 'slash');
        return candidate ? { card: candidate.card, targets: [...candidate.targets] } : null;
      },
    }).agent;
    fillStack(room, 40);

    await room.runRounds(1);

    expect(turnSeq(notes, Notify.TurnStart)).toEqual(['0', '2*', '1', '2', '3']);
    expect(turnSeq(notes, Notify.TurnEnd)).toEqual(['0', '2*', '1', '2', '3']);
    // p0：出牌阶段被跳过（没有出牌询问）、结束阶段弃了 h1（候选为其手牌）
    expect(s.captured.cards).toHaveLength(4); // 初始 2 张 + 摸牌阶段摸的 2 张
    expect(s.captured.cards).toContain(h1.id);
    expect(s.captured.cards).toContain(h2.id);
    expect(ls.hand.map((c) => c.id)).not.toContain(h1.id);
    expect(ls.hand.map((c) => c.id)).toContain(h2.id);
    expect(room.getCardPlace(h1.id)).toBe(Place.DiscardPile);
    expect(s.captured.picks[0]).toEqual([1, 2, 3]); // 只能选其他存活角色
    const fq = used(notes, 'fangquan');
    expect(fq.map((u) => u.detail.phase)).toEqual(['skip', 'grant']);
    expect(fq[0]!.detail).toMatchObject({ phase: 'skip' });
    expect(fq[1]!.detail).toMatchObject({ phase: 'grant', target: p2, card: h1 });
    // 跳过并弃牌后并未立刻结束回合：结束阶段照常到达
    const phases0 = ofType<{ player: Player; phase: string }>(notes, Notify.PhaseChanged);
    expect(phases0.some((p) => p.player === ls && p.phase === Phase.Play)).toBe(false);
    expect(phases0.some((p) => p.player === ls && p.phase === Phase.Finish)).toBe(true);
    // 额外回合里 p2 真的摸牌并出【杀】
    expect(ofType<{ player: Player }>(notes, Notify.CardsDrawn).filter((d) => d.player === p2)).toHaveLength(2); // 额外回合 + 正常回合各一次摸 2
    const extraStart = notes.findIndex((n) => n.type === Notify.TurnStart && (n.payload as { player: Player }).player === p2 && (n.payload as { extra?: boolean }).extra === true);
    const extraEnd = notes.findIndex((n, i) => i > extraStart && n.type === Notify.TurnEnd && (n.payload as { player: Player }).player === p2 && (n.payload as { extra?: boolean }).extra === true);
    expect(extraStart).toBeGreaterThan(0);
    expect(extraEnd).toBeGreaterThan(extraStart);
    const usedSlashInExtra = notes.slice(extraStart, extraEnd).some(
      (n) => n.type === Notify.CardUsed && (n.payload as { player: Player }).player === p2 && (n.payload as { card: Card }).card.objectName === 'slash',
    );
    expect(usedSlashInExtra).toBe(true);
    expect(p2.hand.length).toBeGreaterThanOrEqual(2);
  });

  it('跳过出牌阶段但结束时取消弃牌（或未弃牌）：不产生额外回合、不扣手牌', async () => {
    const { room, notes, players, ls } = fangquanTable(4, 502);
    ls.maxHp = 6;
    ls.setHp(6);
    give(room, ls, 'slash', Suit.Club, 3);
    give(room, ls, 'jink', Suit.Heart, 2);
    const s = lsAgent(at(players, 2), { give: false });
    ls.agent = s.agent;
    for (const p of players.slice(1)) p.agent = silent();
    fillStack(room, 30);

    await room.runRounds(1);

    expect(turnSeq(notes, Notify.TurnStart)).toEqual(['0', '1', '2', '3']);
    expect(used(notes, 'fangquan').map((u) => u.detail.phase)).toEqual(['skip']);
    expect(ls.hand).toHaveLength(4); // 初始 2 + 摸 2，没被弃
    expect(s.captured.cards).toHaveLength(4);
    expect(at(players, 2).hand).toHaveLength(2); // 只有自己的正常回合摸 2
  });

  it('不跳过出牌阶段：结束时不询问放权、不给额外回合', async () => {
    const { room, notes, players, ls } = fangquanTable(4, 503);
    ls.maxHp = 6;
    ls.setHp(6);
    give(room, ls, 'slash', Suit.Club, 3);
    const s = lsAgent(at(players, 2), { skip: false });
    ls.agent = s.agent;
    for (const p of players.slice(1)) p.agent = silent();
    fillStack(room, 30);
    await room.runRounds(1);
    expect(turnSeq(notes, Notify.TurnStart)).toEqual(['0', '1', '2', '3']);
    expect(used(notes, 'fangquan')).toHaveLength(0);
    expect(s.captured.cards).toHaveLength(0);
    expect(s.captured.picks).toHaveLength(0);
    // 出牌阶段照常跑了（收到了出牌询问）
    expect(notes.some((n) => n.type === Notify.UseCardAsked && (n.payload as { player: Player }).player === ls)).toBe(true);
  });

  it('连续额外回合按队列顺序执行；额外回合中的放权（嵌套）在当前额外回合结束后插队执行', async () => {
    // FIFO：直接排两个额外回合
    {
      const a = table(4, 510);
      const [p0, p1, p2, p3] = a.players as [Player, Player, Player, Player];
      for (const p of [p0, p1, p2, p3]) p.agent = silent();
      a.room.queueExtraTurn(p2);
      a.room.queueExtraTurn(p3);
      fillStack(a.room, 20);
      await a.room.runTurn(p0);
      expect(turnSeq(a.notes, Notify.TurnStart)).toEqual(['0', '2*', '3*']);
      expect(turnSeq(a.notes, Notify.TurnEnd)).toEqual(['0', '2*', '3*']);
      expect(p2.hand).toHaveLength(2);
      expect(p3.hand).toHaveLength(2);
    }
    // 嵌套：刘禅 A 放权给刘禅 B（额外回合），B 在额外回合中放权给 P1
    {
      const { room, notes, players } = fangquanTable(4, 511);
      const [p0, p1, p2, p3] = players as [Player, Player, Player, Player];
      landGeneral(p2, 'liushan'); // p2 也获得放权（引擎允许同技能多实例；仅用于嵌套回归）
      for (const p of [p0, p2]) { p.maxHp = 8; p.setHp(8); }
      give(room, p0, 'slash', Suit.Club, 3);
      give(room, p0, 'jink', Suit.Heart, 2);
      give(room, p2, 'slash', Suit.Club, 4);
      give(room, p2, 'jink', Suit.Heart, 3);
      p0.agent = lsAgent(p2).agent;
      p2.agent = lsAgent(p1).agent;
      p1.agent = silent();
      p3.agent = silent();
      fillStack(room, 40);
      await room.runRounds(1);
      // p0 正常 → p2 额外（其中再放权给 p1）→ p1 额外 → 回原顺序 p1 正常 → p2 正常（再次放权给 p1）
      // → p1 额外 → p3 正常
      expect(turnSeq(notes, Notify.TurnStart)).toEqual(['0', '2*', '1*', '1', '2', '1*', '3']);
      expect(turnSeq(notes, Notify.TurnEnd)).toEqual(['0', '2*', '1*', '1', '2', '1*', '3']);
      expect(used(notes, 'fangquan').filter((u) => u.detail.phase === 'grant').map((u) => `${u.player.seat}>${(u.detail.target as Player).seat}`)).toEqual(['0>2', '2>1', '2>1']);
    }
  });

  it('GameOver 已定（finished）时排队的额外回合作废不执行', async () => {
    const a = table(4, 512);
    const [p0, p1, p2, p3] = a.players as [Player, Player, Player, Player];
    for (const p of [p0, p1, p2, p3]) p.agent = silent();
    fillStack(a.room, 10);
    a.room.queueExtraTurn(p2);
    a.room.finished = true;
    await a.room.runTurn(p1);
    expect(turnSeq(a.notes, Notify.TurnStart)).toEqual(['1']);
    expect(a.notes.some((n) => n.type === Notify.TurnStart && (n.payload as { player: Player }).player === p2)).toBe(false);
    expect(p2.hand).toHaveLength(0);
    // 队列已清空：即使之后（测试里）解除 finished 也不会补跑
    a.room.finished = false;
    await a.room.runTurn(p3);
    expect(turnSeq(a.notes, Notify.TurnStart)).toEqual(['1', '3']);
  });

  it('AI：仅忠臣刘禅会跳过出牌阶段并把额外回合给友方主公；反贼刘禅对敌方主公不发动', async () => {
    // 5 人身份局造景：p0 刘禅忠臣、p1 主公（其余为反贼/内奸，AI 默认）
    {
      const a = table(5, 513);
      const ls = at(a.players, 0);
      const lord = at(a.players, 1);
      landGeneral(ls, 'liushan');
      ls.role = Role.Loyalist;
      lord.role = Role.Lord;
      lord.agent = silent(); // 只验证主公获得额外回合并摸牌（不让他出牌改变手牌数）
      ls.maxHp = 6;
      ls.setHp(6);
      give(a.room, ls, 'slash', Suit.Club, 3);
      give(a.room, ls, 'jink', Suit.Heart, 2);
      fillStack(a.room, 60);
      await a.room.runTurn(ls);
      expect(used(a.notes, 'fangquan').map((u) => u.detail.phase)).toEqual(['skip', 'grant']);
      expect(used(a.notes, 'fangquan')[1]!.detail.target).toBe(lord);
      // 额外回合紧随其后：主公在额外回合的摸牌阶段摸 2 张
      expect(turnSeq(a.notes, Notify.TurnStart)).toEqual(['0', '1*']);
      expect(lord.hand).toHaveLength(2);
      expect(ofType<{ player: Player }>(a.notes, Notify.CardsDrawn).filter((d) => d.player === lord)).toHaveLength(1);
    }
    // 反贼刘禅 vs 敌方主公：没有友方 → 不发动
    {
      const a = table(2, 514);
      const ls = at(a.players, 0);
      const lord = at(a.players, 1);
      landGeneral(ls, 'liushan');
      ls.role = Role.Rebel;
      lord.role = Role.Lord;
      ls.maxHp = 6;
      ls.setHp(6);
      give(a.room, ls, 'slash', Suit.Club, 3);
      give(a.room, ls, 'jink', Suit.Heart, 2);
      fillStack(a.room, 30);
      await a.room.runTurn(ls);
      expect(used(a.notes, 'fangquan')).toHaveLength(0);
      expect(turnSeq(a.notes, Notify.TurnStart)).toEqual(['0']);
    }
  });
});

// ── 巧变 ────────────────────────────────────────────────────────────────────

describe('巧变（张郃）：弃一张手牌跳过判定/摸牌/出牌/弃牌阶段（开始/结束除外）', () => {
  const qiaobianTable = (count: number, seed: number) => {
    const a = table(count, seed);
    const zh = at(a.players, 0);
    landGeneral(zh, 'zhanghe'); // skills ['qiaobian']
    return { ...a, zh };
  };

  it('跳判定阶段：弃 1 手牌、PhaseSkipped、不进入判定阶段内容；无手牌不可发动；取消不扣牌', async () => {
    const { room, notes, zh } = qiaobianTable(3, 521);
    const c1 = give(room, zh, 'slash', Suit.Club, 3);
    const c2 = give(room, zh, 'jink', Suit.Heart, 2);
    zh.agent = scripted({
      invoke: (skill) => skill === 'qiaobian',
      cards: (req) => (req.reason === 'qiaobian' ? [req.candidates[0]!] : req.candidates.slice(0, req.min)),
    }).agent;
    await playPhases(room, zh, [Phase.Judge]);

    expect(zh.hand.map((c) => c.id)).toEqual([c2.id]);
    expect(room.getCardPlace(c1.id)).toBe(Place.DiscardPile);
    expect(used(notes, 'qiaobian')[0]!.detail).toMatchObject({ phase: 'skip', skipped: Phase.Judge, card: c1 });
    expect(ofType<{ phase: string }>(notes, Notify.PhaseSkipped).map((p) => p.phase)).toEqual([Phase.Judge]);
    expect(ofType<{ phase: string }>(notes, Notify.PhaseChanged).some((p) => p.phase === Phase.Judge)).toBe(false);

    // 取消：不扣牌不跳过
    const t = qiaobianTable(3, 522);
    const only = give(t.room, t.zh, 'slash', Suit.Club, 3);
    t.zh.agent = scripted({ invoke: () => false }).agent;
    await playPhases(t.room, t.zh, [Phase.Judge]);
    expect(t.zh.hand).toContain(only);
    expect(used(t.notes, 'qiaobian')).toHaveLength(0);
    expect(ofType<{ phase: string }>(t.notes, Notify.PhaseSkipped)).toHaveLength(0);
    expect(ofType<{ phase: string }>(t.notes, Notify.PhaseChanged).some((p) => p.phase === Phase.Judge)).toBe(true);

    // 无手牌：不问不发动
    const n = qiaobianTable(3, 523);
    const invoked: string[] = [];
    n.zh.agent = scripted({ invoke: (skill) => { invoked.push(skill); return true; } }).agent;
    await playPhases(n.room, n.zh, [Phase.Judge]);
    expect(invoked).not.toContain('qiaobian');
    expect(used(n.notes, 'qiaobian')).toHaveLength(0);
  });

  it('跳弃牌阶段：手牌超上限时弃 1 张牌免去弃牌阶段的大量弃牌；不发动则照常弃到上限', async () => {
    {
      const { room, notes, zh } = qiaobianTable(3, 524);
      zh.setHp(1); // 手牌上限 1
      for (let i = 0; i < 4; i += 1) give(room, zh, 'slash', Suit.Club, 3 + i);
      zh.agent = scripted({
        invoke: (skill) => skill === 'qiaobian',
        cards: (req) => (req.reason === 'qiaobian' ? [req.candidates[0]!] : req.candidates.slice(0, req.min)),
      }).agent;
      await playPhases(room, zh, [Phase.Discard]);
      expect(zh.hand).toHaveLength(3); // 只付 1 张成本，不弃到上限
      expect(used(notes, 'qiaobian')[0]!.detail).toMatchObject({ phase: 'skip', skipped: Phase.Discard });
      expect(ofType<{ phase: string }>(notes, Notify.PhaseSkipped).map((p) => p.phase)).toEqual([Phase.Discard]);
      expect(notes.some((n) => n.type === Notify.DiscardAsked)).toBe(false);
    }
    {
      const { room, notes, zh } = qiaobianTable(3, 525);
      zh.setHp(1);
      for (let i = 0; i < 4; i += 1) give(room, zh, 'slash', Suit.Club, 3 + i);
      zh.agent = scripted({ invoke: () => false }).agent;
      await playPhases(room, zh, [Phase.Discard]);
      expect(zh.hand).toHaveLength(1); // 正常弃牌到上限
      expect(used(notes, 'qiaobian')).toHaveLength(0);
      expect(notes.some((n) => n.type === Notify.DiscardAsked)).toBe(true);
    }
  });

  it('跳摸牌阶段：弃 1 手牌、不摸牌，从至多两名有手牌的其他角色手里各随机抽一张；只选一名也可以', async () => {
    {
      const { room, notes, zh, players } = qiaobianTable(3, 526);
      const p1 = at(players, 1);
      const p2 = at(players, 2);
      const c1 = give(room, zh, 'slash', Suit.Club, 3);
      const c2 = give(room, zh, 'jink', Suit.Heart, 2);
      for (let i = 0; i < 3; i += 1) give(room, p1, 'slash', Suit.Spade, 6 + i);
      give(room, p2, 'jink', Suit.Diamond, 4);
      give(room, p2, 'peach', Suit.Heart, 5);
      p1.agent = silent();
      p2.agent = silent();
      const seen: number[][] = [];
      zh.agent = scripted({
        invoke: (skill) => skill === 'qiaobian',
        cards: (req) => (req.reason === 'qiaobian' ? [req.candidates[0]!] : req.candidates.slice(0, req.min)),
        pick: (cands, reason) => {
          if (reason !== 'qiaobian') return null;
          seen.push(cands.map((p) => p.seat));
          return cands[0] ?? null;
        },
      }).agent;
      await playPhases(room, zh, [Phase.Draw]);

      expect(seen).toEqual([[1, 2], [2]]);
      expect(zh.hand).toHaveLength(3); // 2 - 1(成本) + 2(各抽1)
      expect(zh.hand.map((c) => c.id)).toContain(c2.id);
      expect(zh.hand.map((c) => c.id)).not.toContain(c1.id);
      expect(p1.hand).toHaveLength(2);
      expect(p2.hand).toHaveLength(1);
      const entry = used(notes, 'qiaobian')[0]!;
      expect(entry.detail).toMatchObject({ phase: 'result', skipped: Phase.Draw, card: c1 });
      expect((entry.detail.targets as Array<{ target: Player; handBefore: number; handAfter: number }>).map((t) => [t.target.seat, t.handBefore, t.handAfter])).toEqual([[1, 3, 2], [2, 2, 1]]);
      expect(ofType<{ phase: string }>(notes, Notify.PhaseSkipped).map((p) => p.phase)).toEqual([Phase.Draw]);
      const obtained = ofType<{ player: Player; from?: Player; skill?: string }>(notes, Notify.CardsObtained).filter((o) => o.player === zh);
      expect(obtained.map((o) => [o.from?.seat, o.skill])).toEqual([[1, 'qiaobian'], [2, 'qiaobian']]);
      expect(ofType(notes, Notify.CardsDrawn).filter((d) => (d as { player?: Player }).player === zh)).toHaveLength(0); // 不摸牌阶段的 2 张
    }
    // 只抽一名：第二次选人返回 null
    {
      const { room, notes, zh, players } = qiaobianTable(3, 527);
      const p1 = at(players, 1);
      const p2 = at(players, 2);
      give(room, zh, 'slash', Suit.Club, 3);
      give(room, p1, 'slash', Suit.Spade, 6);
      give(room, p2, 'jink', Suit.Diamond, 4);
      p1.agent = silent();
      p2.agent = silent();
      let calls = 0;
      zh.agent = scripted({
        invoke: (skill) => skill === 'qiaobian',
        cards: (req) => (req.reason === 'qiaobian' ? [req.candidates[0]!] : req.candidates.slice(0, req.min)),
        pick: (cands, reason) => {
          if (reason !== 'qiaobian') return null;
          calls += 1;
          return calls === 1 ? (cands[0] ?? null) : null;
        },
      }).agent;
      await playPhases(room, zh, [Phase.Draw]);
      expect(p1.hand).toHaveLength(0);
      expect(p2.hand).toHaveLength(1);
      expect(zh.hand).toHaveLength(1);
      expect((used(notes, 'qiaobian')[0]!.detail.targets as unknown[]).length).toBe(1);
    }
    // 其他人都没有手牌：跳摸牌无追加目标 → 不提供发动（正常摸 2）
    {
      const { room, notes, zh } = qiaobianTable(3, 528);
      give(room, zh, 'slash', Suit.Club, 3);
      fillStack(room, 4);
      const invoked: string[] = [];
      zh.agent = scripted({ invoke: (skill) => { invoked.push(skill); return true; } }).agent;
      await playPhases(room, zh, [Phase.Draw]);
      expect(invoked).not.toContain('qiaobian');
      expect(zh.hand).toHaveLength(3); // 原 1 + 正常摸 2
      expect(used(notes, 'qiaobian')).toHaveLength(0);
    }
  });

  it('跳出牌阶段·移装备区的牌：只能进对应槽位为空的其他角色；真实移动并发 EquipChanged', async () => {
    const { room, notes, zh, players } = qiaobianTable(3, 529);
    const p1 = at(players, 1);
    const p2 = at(players, 2);
    const c1 = give(room, zh, 'slash', Suit.Club, 3);
    const c2 = give(room, zh, 'jink', Suit.Heart, 2);
    const ownWeapon = wear(room, zh, 'Blade', EquipSlot.Weapon, Suit.Club, 5);
    const crossbow = wear(room, p1, 'Crossbow', EquipSlot.Weapon, Suit.Club, 1);
    p1.agent = silent();
    p2.agent = silent();
    let sourceSeen: number[] = [];
    let destSeen: number[] = [];
    let visibleSeen: number[] = [];
    zh.agent = scripted({
      invoke: (skill) => skill === 'qiaobian',
      cards: (req) => (req.reason === 'qiaobian' ? [c1] : req.candidates.slice(0, req.min)),
      pick: (cands, reason) => {
        if (reason === 'qiaobian-source') { sourceSeen = cands.map((p) => p.seat); return p1; }
        if (reason === 'qiaobian-target') { destSeen = cands.map((p) => p.seat); return p2; }
        return null;
      },
      chosen: (req) => {
        visibleSeen = req.visible.map((c) => c.id);
        return req.visible[0] ?? null;
      },
    }).agent;
    await playPhases(room, zh, [Phase.Play]);

    expect(sourceSeen).toEqual([0, 1]); // 张郃自己与 p1 都有装备区牌可被移动
    expect(visibleSeen).toEqual([crossbow.id]);
    expect(destSeen).toEqual([2]); // 张郃的武器槽已占（Blade），p1 是原主槽位占用 → 只剩 p2
    expect(zh.hand.map((c) => c.id)).toEqual([c2.id]); // c1 作为成本弃置
    expect(room.getCardPlace(c1.id)).toBe(Place.DiscardPile);
    expect(p1.equips.get(EquipSlot.Weapon)).toBeUndefined();
    expect(p2.equips.get(EquipSlot.Weapon)?.id).toBe(crossbow.id);
    expect(room.getCardOwner(crossbow.id)).toBe(p2);
    expect(room.getCardPlace(crossbow.id)).toBe(Place.Equip);
    expect(zh.equips.get(EquipSlot.Weapon)?.id).toBe(ownWeapon.id);
    const entry = used(notes, 'qiaobian')[0]!;
    expect(entry.detail).toMatchObject({ phase: 'invoke', skipped: Phase.Play, card: c1, from: p1, to: p2, movedCard: crossbow, place: Place.Equip });
    expect(ofType<{ player: Player; card: Card }>(notes, Notify.EquipChanged)).toEqual([expect.objectContaining({ player: p2, card: crossbow })]);
    expect(ofType<{ phase: string }>(notes, Notify.PhaseSkipped).map((p) => p.phase)).toEqual([Phase.Play]);
    expect(notes.some((n) => n.type === Notify.UseCardAsked)).toBe(false); // 出牌阶段被跳过
  });

  it('跳出牌阶段·移判定区的牌：同名不可重复；真实移动并发 DelayedTrickMoved；无合法落点时取消不扣牌不跳过', async () => {
    // 延时锦囊从 p1 判定区移到 p2 判定区
    {
      const { room, notes, zh, players } = qiaobianTable(3, 530);
      const p1 = at(players, 1);
      const p2 = at(players, 2);
      const c1 = give(room, zh, 'slash', Suit.Club, 3);
      const indulgence = give(room, p1, 'indulgence', Suit.Spade, 6, CardType.Trick, Place.DelayedTrick);
      p1.agent = silent();
      p2.agent = silent();
      let destSeen: number[] = [];
      zh.agent = scripted({
        invoke: (skill) => skill === 'qiaobian',
        cards: (req) => (req.reason === 'qiaobian' ? [c1] : req.candidates.slice(0, req.min)),
        pick: (cands, reason) => {
          if (reason === 'qiaobian-source') return p1;
          if (reason === 'qiaobian-target') { destSeen = cands.map((p) => p.seat); return p2; }
          return null;
        },
        chosen: (req) => req.visible[0] ?? null,
      }).agent;
      await playPhases(room, zh, [Phase.Play]);
      expect(destSeen).toEqual([0, 2]); // 张郃与 p2 判定区都没有同名；原主 p1 不在候选
      expect(p1.judgeZone).toHaveLength(0);
      expect(p2.judgeZone.map((c) => c.id)).toEqual([indulgence.id]);
      expect(room.getCardOwner(indulgence.id)).toBe(p2);
      expect(room.getCardPlace(indulgence.id)).toBe(Place.DelayedTrick);
      expect(used(notes, 'qiaobian')[0]!.detail).toMatchObject({ phase: 'invoke', skipped: Phase.Play, from: p1, to: p2, movedCard: indulgence, place: Place.DelayedTrick });
      expect(ofType<{ card: Card; from: Player; to: Player }>(notes, Notify.DelayedTrickMoved)).toEqual([expect.objectContaining({ card: indulgence, from: p1, to: p2 })]);
      expect(zh.hand).toHaveLength(0);
    }
    // 同名判定区排除：p2 已有同名乐不思蜀 → 候选只剩张郃自己
    {
      const { room, zh, players } = qiaobianTable(3, 531);
      const p1 = at(players, 1);
      const p2 = at(players, 2);
      give(room, zh, 'slash', Suit.Club, 3);
      give(room, p1, 'indulgence', Suit.Spade, 6, CardType.Trick, Place.DelayedTrick);
      give(room, p2, 'indulgence', Suit.Club, 6, CardType.Trick, Place.DelayedTrick);
      p1.agent = silent();
      p2.agent = silent();
      let destSeen: number[] = [];
      zh.agent = scripted({
        invoke: (skill) => skill === 'qiaobian',
        cards: (req) => (req.reason === 'qiaobian' ? [req.candidates[0]!] : req.candidates.slice(0, req.min)),
        pick: (cands, reason) => {
          if (reason === 'qiaobian-source') return p1;
          if (reason === 'qiaobian-target') { destSeen = cands.map((p) => p.seat); return cands[0] ?? null; }
          return null;
        },
        chosen: (req) => req.visible[0] ?? null,
      }).agent;
      await playPhases(room, zh, [Phase.Play]);
      expect(destSeen).toEqual([0]); // p2 已有同名、p1 是原主，只剩张郃
    }
    // 无合法落点：不扣成本、不跳过（出牌阶段照常进行）
    {
      const { room, notes, zh, players } = qiaobianTable(2, 532);
      const p1 = at(players, 1);
      const c1 = give(room, zh, 'slash', Suit.Club, 3);
      give(room, zh, 'indulgence', Suit.Club, 6, CardType.Trick, Place.DelayedTrick);
      give(room, p1, 'indulgence', Suit.Spade, 6, CardType.Trick, Place.DelayedTrick);
      p1.agent = silent();
      zh.agent = scripted({
        play: () => null,
        invoke: (skill) => skill === 'qiaobian',
        cards: (req) => (req.reason === 'qiaobian' ? [c1] : req.candidates.slice(0, req.min)),
        pick: (cands, reason) => (reason === 'qiaobian-source' ? p1 : null),
        chosen: (req) => req.visible[0] ?? null,
      }).agent;
      await playPhases(room, zh, [Phase.Play]);
      expect(zh.hand).toContain(c1); // 未扣成本
      expect(used(notes, 'qiaobian')).toHaveLength(0);
      expect(ofType<{ phase: string }>(notes, Notify.PhaseSkipped)).toHaveLength(0);
      expect(ofType<{ phase: string }>(notes, Notify.PhaseChanged).some((p) => p.phase === Phase.Play)).toBe(true);
      expect(notes.some((n) => n.type === Notify.UseCardAsked && (n.payload as { player?: Player }).player === zh)).toBe(true);
      expect(p1.judgeZone).toHaveLength(1);
    }
  });

  it('同一回合内判定/摸牌/弃牌阶段各自可发动一次（逐阶段 PhaseChanging 询问）；结束阶段与开始阶段不询问', async () => {
    const { room, notes, zh, players } = qiaobianTable(3, 533);
    const p1 = at(players, 1);
    for (let i = 0; i < 3; i += 1) give(room, zh, 'slash', Suit.Club, 3 + i);
    give(room, p1, 'jink', Suit.Heart, 4);
    p1.agent = silent();
    zh.agent = scripted({
      invoke: (skill) => skill === 'qiaobian',
      cards: (req) => (req.reason === 'qiaobian' ? [req.candidates[0]!] : req.candidates.slice(0, req.min)),
      pick: (cands, reason) => (reason === 'qiaobian' ? (cands[0] ?? null) : null),
    }).agent;
    await playPhases(room, zh, [Phase.Judge, Phase.Draw, Phase.Discard]);
    const u = used(notes, 'qiaobian');
    expect(u).toHaveLength(3);
    expect(u.map((x) => x.detail.skipped)).toEqual([Phase.Judge, Phase.Draw, Phase.Discard]);
    expect(ofType<{ phase: string }>(notes, Notify.PhaseSkipped).map((p) => p.phase)).toEqual([Phase.Judge, Phase.Draw, Phase.Discard]);
    // 开始/结束阶段不在巧变范围：不跳过、照常进入
    const t = qiaobianTable(3, 534);
    give(t.room, t.zh, 'slash', Suit.Club, 3);
    const invoked: string[] = [];
    t.zh.agent = scripted({ invoke: (skill) => { invoked.push(skill); return true; } }).agent;
    await playPhases(t.room, t.zh, [Phase.Start, Phase.Finish]);
    expect(invoked).not.toContain('qiaobian');
    expect(used(t.notes, 'qiaobian')).toHaveLength(0);
    expect(ofType<{ phase: string }>(t.notes, Notify.PhaseChanged).map((p) => p.phase)).toEqual([Phase.Start, Phase.Finish]);
  });

  it('AI：反贼张郃跳出牌阶段，把敌方主公的武器挪给自己（真实 AiAgent 选牌/选人）', async () => {
    const a = table(2, 535);
    const zh = at(a.players, 0);
    const lord = at(a.players, 1);
    landGeneral(zh, 'zhanghe');
    zh.role = Role.Rebel;
    lord.role = Role.Lord;
    const crossbow = wear(a.room, lord, 'Crossbow', EquipSlot.Weapon, Suit.Club, 1);
    give(a.room, zh, 'slash', Suit.Club, 3);
    give(a.room, zh, 'jink', Suit.Heart, 2);
    lord.agent = silent();
    await playPhases(a.room, zh, [Phase.Play]);
    expect(lord.equips.get(EquipSlot.Weapon)).toBeUndefined();
    expect(zh.equips.get(EquipSlot.Weapon)?.id).toBe(crossbow.id);
    expect(zh.hand).toHaveLength(1);
    expect(used(a.notes, 'qiaobian')[0]!.detail).toMatchObject({ phase: 'invoke', skipped: Phase.Play, from: lord, to: zh, movedCard: crossbow });
  });
});

// ── 断肠 ────────────────────────────────────────────────────────────────────

describe('断肠（蔡文姬 · 锁定技）：杀死你的角色失去当前所有技能直到游戏结束', () => {
  const slashCard = (room: import('../src/engine').Room) => room.createCard('slash', Suit.Spade, 7, CardType.Basic);

  it('杀手失去全部角色技能（一般/主公/转化/主动/锁定）；装备技能等房间规则保留；日志列出失去技能', async () => {
    const a = table(3, 601);
    const cw = at(a.players, 0);
    const killer = at(a.players, 1);
    const other = at(a.players, 2);
    landGeneral(cw, 'caiwenji'); // beige + duanchang
    killer.role = Role.Lord;
    killer.kingdom = 'shu';
    grantGeneralSkills(killer, ['mashu', 'tieqi', 'wusheng', 'zhiheng']);
    grantLordSkill(killer, 'jijiang');
    const weapon = wear(a.room, killer, 'Crossbow', EquipSlot.Weapon, Suit.Club, 1);
    const red = give(a.room, killer, 'jink', Suit.Heart, 2);
    cw.setHp(1);
    cw.agent = silent();
    other.agent = silent();
    killer.agent = silent();

    expect(killer.skills.map((s) => s.name).sort()).toEqual(['jijiang', 'mashu', 'tieqi', 'wusheng', 'zhiheng']);
    expect(a.room.canProvide(killer, 'slash')).toBe(true); // 武圣 + 红牌
    expect(a.room.correctDistance(killer, other)).toBe(-1); // 马术
    const limitBefore = a.room.correctSlashLimit(killer);
    expect(limitBefore).toBeGreaterThan(0); // 诸葛连弩（装备技能·房间规则）
    killer.phase = Phase.Play;
    expect(a.room.activeSkillsOf(killer).map((o) => o.skill)).toContain('zhiheng');

    await a.room.damage({ from: killer, to: cw, damage: 1, nature: DamageNature.Normal, chain: false, card: slashCard(a.room) });

    expect(cw.alive).toBe(false);
    expect(killer.alive).toBe(true);
    expect(killer.skills).toEqual([]);
    for (const name of ['mashu', 'tieqi', 'wusheng', 'zhiheng', 'jijiang']) expect(killer.hasSkill(name), name).toBe(false);
    // 依赖技能的状态/钩子立即停效
    expect(a.room.correctDistance(killer, other)).toBe(0); // 马术不再生效
    expect(a.room.canProvide(killer, 'slash')).toBe(false); // 武圣转化不再可提供（红牌仍在手）
    expect(killer.hand).toContain(red);
    expect(a.room.activeSkillsOf(killer)).toEqual([]); // 主动技制衡不再出现
    // 装备牌技能/房间规则不属角色技能：连弩的攻击范围修正仍生效
    expect(a.room.correctSlashLimit(killer)).toBe(limitBefore);
    expect(killer.equips.get(EquipSlot.Weapon)?.id).toBe(weapon.id);
    const entry = used(a.notes, 'duanchang')[0]!;
    expect(entry.player).toBe(cw);
    expect(entry.detail.target).toBe(killer);
    expect((entry.detail.lostSkills as string[]).sort()).toEqual(['jijiang', 'mashu', 'tieqi', 'wusheng', 'zhiheng']);
  });

  it('只对「杀死蔡文姬」的角色生效：杀别人不触发；蔡文姬存活时别人死亡不触发', async () => {
    const a = table(3, 602);
    const cw = at(a.players, 0);
    const killer = at(a.players, 1);
    const victim = at(a.players, 2);
    landGeneral(cw, 'caiwenji');
    grantGeneralSkills(killer, ['mashu', 'tieqi']);
    victim.setHp(1);
    cw.agent = silent();
    killer.agent = silent();
    victim.agent = silent();
    await a.room.damage({ from: killer, to: victim, damage: 1, nature: DamageNature.Normal, chain: false, card: slashCard(a.room) });
    expect(victim.alive).toBe(false);
    expect(cw.alive).toBe(true);
    expect(killer.skills.map((s) => s.name).sort()).toEqual(['mashu', 'tieqi']);
    expect(used(a.notes, 'duanchang')).toHaveLength(0);
  });

  it('无击杀者不触发：失去体力死亡、无来源伤害死亡（闪电等）都不清空任何人的技能', async () => {
    // 失去体力
    {
      const a = table(3, 603);
      const cw = at(a.players, 0);
      const bystander = at(a.players, 1);
      landGeneral(cw, 'caiwenji');
      grantGeneralSkills(bystander, ['mashu', 'tieqi']);
      cw.setHp(1);
      cw.agent = silent();
      bystander.agent = silent();
      await a.room.loseHp(cw, 1);
      expect(cw.alive).toBe(false);
      expect(bystander.skills.map((s) => s.name).sort()).toEqual(['mashu', 'tieqi']);
      expect(used(a.notes, 'duanchang')).toHaveLength(0);
    }
    // 无来源伤害（闪电）
    {
      const a = table(3, 604);
      const cw = at(a.players, 0);
      const bystander = at(a.players, 1);
      landGeneral(cw, 'caiwenji');
      grantGeneralSkills(bystander, ['mashu', 'tieqi']);
      cw.setHp(1);
      cw.agent = silent();
      bystander.agent = silent();
      await a.room.damage({ to: cw, damage: 1, nature: DamageNature.Thunder, chain: false });
      expect(cw.alive).toBe(false);
      expect(bystander.skills.map((s) => s.name).sort()).toEqual(['mashu', 'tieqi']);
      expect(used(a.notes, 'duanchang')).toHaveLength(0);
    }
  });

  it('已阵亡的杀手同样被清空技能（Chibi 不判存活）', async () => {
    const a = table(3, 605);
    const cw = at(a.players, 0);
    const deadKiller = at(a.players, 1);
    landGeneral(cw, 'caiwenji');
    grantGeneralSkills(deadKiller, ['mashu', 'tieqi']);
    deadKiller.alive = false;
    cw.agent = silent();
    await a.room.killPlayer(cw, { from: deadKiller, to: cw, damage: 1, nature: DamageNature.Normal, chain: false });
    expect(cw.alive).toBe(false);
    expect(deadKiller.skills).toEqual([]);
    expect(used(a.notes, 'duanchang')[0]!.detail.target).toBe(deadKiller);
  });

  it('与击杀奖惩衔接：杀死反贼蔡文姬的忠臣照样失去所有技能，且仍获得击杀反贼摸三张的奖励', async () => {
    const a = table(4, 606);
    const killer = at(a.players, 0);
    const cw = at(a.players, 1);
    const lord = at(a.players, 2);
    const otherRebel = at(a.players, 3);
    killer.role = Role.Loyalist;
    cw.role = Role.Rebel;
    lord.role = Role.Lord;
    otherRebel.role = Role.Rebel;
    landGeneral(cw, 'caiwenji');
    grantGeneralSkills(killer, ['mashu', 'tieqi']);
    cw.setHp(1);
    cw.agent = silent();
    killer.agent = silent();
    otherRebel.agent = silent();
    stack(a.room, Array.from({ length: 10 }, (_, i) => ['slash', Suit.Club, ((i % 9) + 2) as number, CardType.Basic] as [string, Suit, number, CardType]));

    await a.room.damage({ from: killer, to: cw, damage: 1, nature: DamageNature.Normal, chain: false, card: slashCard(a.room) });

    expect(cw.alive).toBe(false);
    expect(killer.skills).toEqual([]); // 断肠：先失去技能
    expect(used(a.notes, 'duanchang')).toHaveLength(1);
    expect(killer.hand).toHaveLength(3); // 击杀反贼奖励（身份局规则，不依赖角色技能）照常摸三张
    expect(a.room.finished).toBe(false);
  });
});
