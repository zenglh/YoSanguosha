import { describe, expect, it } from 'vitest';
import { AiAgent } from '../src/ai/ai-agent';
import {
  EquipSlot, Notify, Phase, Rng, Role, Suit, createGeneralSkill, landGeneral, playPhases,
} from '../src/engine';
import type { Card, CardRequest, Player } from '../src/engine';
import { logEntries } from '../src/shared/log';
import { activeNames, at, give, ofType, scripted, silent, skillOnce, stack, table, used, wear } from './m2-batch5-helpers';

// ── 苦肉 ──────────────────────────────────────────────────────────────────

describe('黄盖 · 苦肉', () => {
  it('出牌阶段可多次：每次失去1点体力（非伤害、不触发受伤后技能）然后摸两张；逐次日志与 HpLost 通知', async () => {
    const a = table(2, 21);
    const hg = at(a.players, 0);
    landGeneral(hg, 'huanggai');
    // 挂上奸雄/反馈/刚烈：失去体力不是伤害，它们不该被询问
    for (const key of ['jianxiong', 'fankui', 'ganglie']) hg.addSkill(createGeneralSkill(key, hg));
    const deck = stack(a.room, [
      ['jink', Suit.Diamond, 4], ['slash', Suit.Club, 5], ['peach', Suit.Heart, 6], ['jink', Suit.Spade, 8],
    ]);
    let count = 0;
    const s = scripted({
      play: (req) => {
        if (count < 2 && req.activeSkills.some((o) => o.skill === 'kurou')) {
          count += 1;
          return { skill: 'kurou' };
        }
        return null;
      },
      invoke: () => true,
    });
    hg.agent = s.agent;
    await playPhases(a.room, hg, [Phase.Play]);
    expect(hg.hp).toBe(2);
    expect(hg.hand.map((c) => c.id)).toEqual(deck.map((c) => c.id));
    expect(used(a.notes, 'kurou')).toHaveLength(2);
    expect(s.invoked.filter((k) => k !== 'kurou')).toEqual([]); // 没有任何受伤后技能被询问
    expect(ofType(a.notes, Notify.DamageTaken)).toEqual([]);
    expect(ofType(a.notes, Notify.DamagePrevented)).toEqual([]);
    const lost = ofType<{ player: Player; amount: number; hpBefore: number; hpAfter: number }>(a.notes, Notify.HpLost);
    expect(lost.map((p) => [p.player.name, p.amount, p.hpBefore, p.hpAfter])).toEqual([['你', 1, 4, 3], ['你', 1, 3, 2]]);
    const drawn = ofType<{ player: Player; cards: Card[] }>(a.notes, Notify.CardsDrawn);
    expect(drawn.filter((d) => d.player === hg).map((d) => d.cards.length)).toEqual([2, 2]);
    // 每次发动后按钮仍在（可多次）；直到放弃；循环第 3 次起 agent 返回 null
    expect(s.plays.length).toBe(3);
    expect(s.plays.every((p) => p.activeSkills.some((o) => o.skill === 'kurou'))).toBe(true);
    // 日志
    expect(logEntries(Notify.SkillUsed, { player: hg, skill: 'kurou', detail: {} })[0]?.text).toBe('你 发动【苦肉】，失去 1 点体力');
    expect(logEntries(Notify.HpLost, { player: hg, amount: 1, hpBefore: 4, hpAfter: 3 })[0]?.text).toBe('你 失去 1 点体力（体力 4 → 3）');
  });

  it('失去体力导致濒死：先完整求桃；救回后照常摸2；无人救则阵亡且不摸牌、不再循环', async () => {
    // 自救：hp1 持桃，苦肉到 0 → 濒死 → 自己出桃回 1 → 存活后摸 2
    const a = table(2, 22);
    const hg = at(a.players, 0); const p1 = at(a.players, 1);
    landGeneral(hg, 'huanggai'); hg.setHp(1);
    const peach = give(a.room, hg, 'peach', Suit.Heart, 3);
    const [d1, d2] = stack(a.room, [['jink', Suit.Diamond, 4], ['slash', Suit.Club, 5]]);
    const s = scripted({
      play: skillOnce('kurou'),
      card: (req: CardRequest) => (req.context?.kind === 'rescue' && req.candidates.some((c) => c.id === peach.id) ? peach : null),
    });
    hg.agent = s.agent;
    await playPhases(a.room, hg, [Phase.Play]);
    expect(hg.alive).toBe(true);
    expect(hg.hp).toBe(1);
    expect(hg.hand.map((c) => c.id)).toEqual([d1!.id, d2!.id]); // 桃已用于自救，随后摸 2
    const types = a.notes.map((n) => n.type);
    expect(types).toContain(Notify.DyingEntered);
    expect(types).toContain(Notify.DyingResolved);
    expect(types).toContain(Notify.HpRecovered);
    expect(used(a.notes, 'kurou')).toHaveLength(1);
    expect(ofType<{ player: Player; cards: Card[] }>(a.notes, Notify.CardsDrawn).some((d) => d.player === hg && d.cards.length === 2)).toBe(true);
    expect(p1.hp).toBe(4);

    // 无人救：hp1 无桃 → 失去体力到 0 → 濒死求桃无果 → 阵亡；不摸牌
    const b = table(2, 23);
    const hg2 = at(b.players, 0); const q1 = at(b.players, 1);
    landGeneral(hg2, 'huanggai'); hg2.setHp(1);
    stack(b.room, [['jink', Suit.Diamond, 4], ['slash', Suit.Club, 5]]);
    hg2.agent = scripted({ play: skillOnce('kurou') }).agent;
    q1.agent = silent();
    await playPhases(b.room, hg2, [Phase.Play]);
    expect(hg2.alive).toBe(false);
    expect(hg2.hp).toBe(0);
    expect(hg2.hand).toHaveLength(0);
    expect(ofType(b.notes, Notify.CardsDrawn).some((d) => (d as { player?: Player }).player === hg2)).toBe(false);
    expect(ofType(b.notes, Notify.Died).some((d) => (d as { player?: Player }).player === hg2)).toBe(true);
    expect(used(b.notes, 'kurou')).toHaveLength(1);
    expect(b.notes.some((n) => n.type === Notify.SkillInvokeAsked && (n.payload as { skill?: string }).skill === 'jianxiong')).toBe(false);
  });

  it('AI：血够且手牌少时连续发动到合适为止；残血（hp=1）绝不发动', async () => {
    const a = table(2, 24);
    const hg = at(a.players, 0);
    landGeneral(hg, 'huanggai');
    stack(a.room, [['jink', Suit.Diamond, 4], ['jink', Suit.Club, 5], ['jink', Suit.Heart, 6], ['jink', Suit.Spade, 8]]);
    hg.agent = new AiAgent();
    await playPhases(a.room, hg, [Phase.Play]);
    // 0 手牌 hp4 → 发动一次 hp3 手2；手牌仍 ≤2 且 hp≥2 → 再发动 hp2 手4 → 停止
    expect(hg.hp).toBe(2);
    expect(hg.hand).toHaveLength(4);
    expect(used(a.notes, 'kurou')).toHaveLength(2);

    const b = table(2, 25);
    const hg2 = at(b.players, 0);
    landGeneral(hg2, 'huanggai'); hg2.setHp(1);
    stack(b.room, [['jink', Suit.Diamond, 4], ['jink', Suit.Club, 5]]);
    hg2.agent = new AiAgent();
    await playPhases(b.room, hg2, [Phase.Play]);
    expect(hg2.hp).toBe(1);
    expect(hg2.alive).toBe(true);
    expect(used(b.notes, 'kurou')).toEqual([]);
    expect(hg2.hand).toHaveLength(0);

    // 直接问 AI：hp=1 时评分不足返回非 kurou/null
    hg2.phase = Phase.Play;
    const decision = await new AiAgent().askForPlayAction(hg2, { candidates: [], activeSkills: b.room.activeSkillsOf(hg2) });
    expect(decision).toBeNull();
  });
});

// ── 反间 ──────────────────────────────────────────────────────────────────

describe('周瑜 · 反间', () => {
  it('指定其他角色→目标选花色→room.rng 随机给出一张手牌并公开亮出；花色不同造成1点伤害；每阶段限一次', async () => {
    const a = table(2, 31);
    const zy = at(a.players, 0); const t = at(a.players, 1);
    landGeneral(zy, 'zhouyu'); // 英姿 + 反间
    const c1 = give(a.room, zy, 'slash', Suit.Spade, 7);
    const c2 = give(a.room, zy, 'peach', Suit.Heart, 3);
    const expected = new Rng(31).pick([c1, c2])!;
    const otherSuit = expected.suit === Suit.Spade ? Suit.Heart : Suit.Spade;
    let suitAskedChosen = '';
    t.agent = { ...silent(), askForChoice: async (_p, req) => { suitAskedChosen = req.choices.join(','); return otherSuit; } };
    const s = scripted({ play: skillOnce('fanjian'), pick: (cands, reason) => (reason === 'fanjian' ? cands[0] ?? null : null) });
    zy.agent = s.agent;
    await playPhases(a.room, zy, [Phase.Play]);
    expect(suitAskedChosen).toBe('spade,heart,club,diamond'); // 四花色选项
    expect(s.picks[0]?.candidates.map((p) => p.seat)).toEqual([1]);
    expect(activeNames(s.plays, 0)).toEqual(['fanjian']);
    expect(activeNames(s.plays, 1)).toEqual([]); // 限一次
    // 随机给出的是 Rng(seed) 抽中的那张（同种子确定）；所有权转移
    const moved = expected.id === c1.id ? c1 : c2;
    const kept = expected.id === c1.id ? c2 : c1;
    expect(zy.hand.map((c) => c.id)).toEqual([kept.id]);
    expect(t.hand.map((c) => c.id)).toEqual([moved.id]);
    expect(t.hp).toBe(3); // 花色不同 → 1 点伤害
    const obtained = ofType<{ player: Player; cards: Card[]; from?: Player; skill?: string }>(a.notes, Notify.CardsObtained);
    expect(obtained[0]).toMatchObject({ player: t, from: zy, skill: 'fanjian' });
    const revealed = ofType<{ cards: Card[]; player: Player; from: Player; reason: string }>(a.notes, Notify.CardsRevealed);
    expect(revealed).toHaveLength(1);
    expect(revealed[0]).toMatchObject({ reason: 'fanjian', player: t, from: zy });
    expect(revealed[0]?.cards.map((c) => c.id)).toEqual([moved.id]);
    const dmg = ofType<{ from?: Player; to: Player; amount: number; nature: string; card?: Card }>(a.notes, Notify.DamageTaken);
    expect(dmg).toHaveLength(1);
    expect(dmg[0]).toMatchObject({ from: zy, to: t, amount: 1, nature: 'normal' });
    expect(dmg[0]?.card).toBeUndefined();
    const rows = used(a.notes, 'fanjian');
    expect(rows.map((r) => r.detail.phase)).toEqual(['invoke', 'result']);
    expect(rows[1]?.detail).toMatchObject({ target: t, match: false, chosen: otherSuit });

    // 日志：发动 → 目标选花色（ChoiceMade）→ 公开亮牌 → 结果 → 伤害；不泄密旁人的暗牌，但反间展示牌公开
    const lines = [
      ...logEntries(Notify.SkillUsed, { player: zy, skill: 'fanjian', detail: { phase: 'invoke', target: t } }),
      ...logEntries(Notify.ChoiceMade, { player: t, skill: 'fanjian', choice: otherSuit }),
      ...logEntries(Notify.CardsRevealed, { cards: [moved], player: t, from: zy, reason: 'fanjian' }),
      ...logEntries(Notify.SkillUsed, { player: zy, skill: 'fanjian', detail: rows[1]!.detail }),
    ].map((e) => e.text);
    expect(lines[0]).toBe('你 对 电脑1 发动【反间】');
    expect(lines[1]).toContain('电脑1 的选择：');
    expect(lines[1]).toContain('（反间）');
    expect(lines[2]).toContain('电脑1 获得并展示了 你 的一张手牌：');
    expect(lines[2]).toContain(moved.objectName === 'slash' ? '【杀】♠7' : '【桃】♥3');
    expect(lines[3]).toContain('不同');
    expect(lines[3]).toContain('造成 1 点伤害');
    expect(logEntries(Notify.CardsObtained, { player: t, cards: [moved], from: zy, place: 'hand', skill: 'fanjian' })).toEqual([]);
  });

  it('所选花色与展示牌相同：不造成伤害；取消选目标不扣手牌不记次数；无手牌/无其他角色不可发动', async () => {
    // 相同花色
    const a = table(2, 32);
    const zy = at(a.players, 0); const t = at(a.players, 1);
    landGeneral(zy, 'zhouyu');
    const only = give(a.room, zy, 'slash', Suit.Spade, 7);
    t.agent = { ...silent(), askForChoice: async (_p, req) => { expect(req.choices).toEqual(['spade', 'heart', 'club', 'diamond']); return req.choices[0]!; } };
    zy.agent = scripted({ play: skillOnce('fanjian'), pick: (c) => c[0] ?? null }).agent;
    await playPhases(a.room, zy, [Phase.Play]);
    expect(t.hand.map((c) => c.id)).toEqual([only.id]);
    expect(t.hp).toBe(4);
    expect(ofType(a.notes, Notify.DamageTaken)).toEqual([]);
    const rows = used(a.notes, 'fanjian');
    expect(rows[1]?.detail).toMatchObject({ match: true, chosen: 'spade', suit: 'spade' });
    const log = logEntries(Notify.SkillUsed, { player: zy, skill: 'fanjian', detail: rows[1]!.detail })[0]?.text ?? '';
    expect(log).toContain('相同');
    expect(log).toContain('不造成伤害');

    // 取消选目标：返回 null → 不抽牌不发牌不记次数；按钮下次仍在
    const b = table(2, 33);
    const zy2 = at(b.players, 0); const q1 = at(b.players, 1);
    landGeneral(zy2, 'zhouyu');
    const keep = give(b.room, zy2, 'peach', Suit.Heart, 3);
    const sb = scripted({ play: skillOnce('fanjian'), pick: () => null });
    zy2.agent = sb.agent;
    await playPhases(b.room, zy2, [Phase.Play]);
    expect(zy2.hand.map((c) => c.id)).toEqual([keep.id]);
    expect(q1.hand).toHaveLength(0);
    expect(used(b.notes, 'fanjian')).toEqual([]);
    expect(sb.plays.map((_, i) => activeNames(sb.plays, i))).toEqual([['fanjian'], ['fanjian']]);
    expect(sb.choices).toEqual([]);

    // 无手牌：按钮不出现
    const c = table(2, 34);
    const zy3 = at(c.players, 0);
    landGeneral(zy3, 'zhouyu');
    const sc = scripted();
    zy3.agent = sc.agent;
    await playPhases(c.room, zy3, [Phase.Play]);
    expect(activeNames(sc.plays, 0)).toEqual([]);

    // 有手牌但没有其他存活角色：不可发动
    const d = table(1, 35);
    const zy4 = at(d.players, 0);
    landGeneral(zy4, 'zhouyu');
    give(d.room, zy4, 'peach', Suit.Heart, 3);
    zy4.phase = Phase.Play;
    expect(d.room.activeSkillsOf(zy4).map((o) => o.skill)).toEqual([]);
  });

  it('红颜交互：比较按展示牌的实际（物理）花色（Chibi card->getSuit()），不做有效花色滤镜', async () => {
    // 目标小乔（红颜：黑桃视为红桃）。展示的是 ♠7：小乔拿到后有效花色为红桃，但反间比较仍按♠
    const a = table(2, 36);
    const zy = at(a.players, 0); const xq = at(a.players, 1);
    landGeneral(zy, 'zhouyu'); landGeneral(xq, 'xiaoqiao');
    const spade = give(a.room, zy, 'slash', Suit.Spade, 7);
    let chosen = '';
    xq.agent = { ...silent(), askForChoice: async (_p, req) => (req.skill === 'fanjian' ? chosen : (req.choices[0] ?? '')) };
    // 选 ♠ → 与展示牌实际花色相同 → 无伤害（即使小乔手里它被视为红桃）
    chosen = 'spade';
    zy.agent = scripted({ play: skillOnce('fanjian'), pick: (c) => c[0] ?? null }).agent;
    await playPhases(a.room, zy, [Phase.Play]);
    expect(xq.hand.map((c) => c.id)).toEqual([spade.id]);
    expect(a.room.effectiveSuit(spade, xq)).toBe(Suit.Heart); // 红颜生效
    expect(xq.hp).toBe(3);
    expect(used(a.notes, 'fanjian')[1]?.detail).toMatchObject({ match: true, suit: 'spade', chosen: 'spade' });

    // 选 ♥ → 实际花色♠≠♥ → 仍造成伤害
    const b = table(2, 37);
    const zy2 = at(b.players, 0); const xq2 = at(b.players, 1);
    landGeneral(zy2, 'zhouyu'); landGeneral(xq2, 'xiaoqiao');
    give(b.room, zy2, 'slash', Suit.Spade, 7);
    xq2.agent = { ...silent(), askForChoice: async (_p, req) => (req.skill === 'fanjian' ? 'heart' : (req.choices[0] ?? '')) };
    zy2.agent = scripted({ play: skillOnce('fanjian'), pick: (c) => c[0] ?? null }).agent;
    await playPhases(b.room, zy2, [Phase.Play]);
    expect(xq2.hp).toBe(2);
    expect(used(b.notes, 'fanjian')[1]?.detail).toMatchObject({ match: false, suit: 'spade', chosen: 'heart' });
  });

  it('AI：1v1 有手牌对敌方发动；仅1张手牌且敌方非残血不发动；无敌人不发动；目标 AI 的花色选择来自合法选项', async () => {
    const a = table(2, 38);
    const zy = at(a.players, 0); const enemy = at(a.players, 1);
    zy.role = Role.Lord; enemy.role = Role.Rebel;
    landGeneral(zy, 'zhouyu');
    give(a.room, zy, 'slash', Suit.Spade, 7);
    give(a.room, zy, 'jink', Suit.Heart, 3);
    zy.phase = Phase.Play;
    const ai = new AiAgent();
    const decision = await ai.askForPlayAction(zy, { candidates: [], activeSkills: a.room.activeSkillsOf(zy) });
    expect(decision).toEqual({ skill: 'fanjian' });
    expect(await ai.askForPlayerChosen(zy, [enemy], 'fanjian')).toBe(enemy);
    const guess = await ai.askForChoice(enemy, { skill: 'fanjian', choices: ['spade', 'heart', 'club', 'diamond'] });
    expect(['spade', 'heart', 'club', 'diamond']).toContain(guess);

    // 仅 1 张手牌 + 敌方满血：不出
    const b = table(2, 39);
    const zy2 = at(b.players, 0); const e2 = at(b.players, 1);
    zy2.role = Role.Lord; e2.role = Role.Rebel;
    landGeneral(zy2, 'zhouyu');
    give(b.room, zy2, 'slash', Suit.Spade, 7);
    zy2.phase = Phase.Play;
    expect(await new AiAgent().askForPlayAction(zy2, { candidates: [], activeSkills: b.room.activeSkillsOf(zy2) })).toBeNull();

    // 无已知敌人（无身份局面 relation=unknown）：不用
    const c = table(3, 40);
    const zy3 = at(c.players, 0);
    landGeneral(zy3, 'zhouyu');
    give(c.room, zy3, 'slash', Suit.Spade, 7);
    give(c.room, zy3, 'jink', Suit.Heart, 3);
    zy3.phase = Phase.Play;
    expect(await new AiAgent().askForPlayAction(zy3, { candidates: [], activeSkills: c.room.activeSkillsOf(zy3) })).toBeNull();
  });
});

// ── 结姻 ──────────────────────────────────────────────────────────────────

describe('孙尚香 · 结姻', () => {
  it('弃两张手牌并选一名已受伤的其他男性：双方各回复1点；自己满血时只实际回复目标；每阶段限一次', async () => {
    const a = table(2, 41);
    const ssx = at(a.players, 0); const man = at(a.players, 1);
    landGeneral(ssx, 'sunshangxiang'); landGeneral(man, 'lvbu'); // 男 4 体力
    ssx.setHp(2); man.setHp(3);
    const [c1, c2, c3] = [give(a.room, ssx, 'peach', Suit.Heart, 3), give(a.room, ssx, 'jink', Suit.Diamond, 4), give(a.room, ssx, 'slash', Suit.Spade, 5)];
    const s = scripted({
      play: skillOnce('jieyin'),
      cards: (_req) => [c1, c2],
      pick: (cands, reason) => (reason === 'jieyin' ? cands[0] ?? null : null),
    });
    ssx.agent = s.agent; man.agent = silent();
    await playPhases(a.room, ssx, [Phase.Play]);
    expect(s.cardReqs[0]).toMatchObject({ reason: 'jieyin', min: 2, max: 2, purpose: 'cost' });
    expect(s.cardReqs[0]?.candidates.map((c) => c.id).sort()).toEqual([c1.id, c2.id, c3.id].sort());
    expect(s.picks[0]?.reason).toBe('jieyin');
    expect(s.picks[0]?.candidates.map((p) => p.seat)).toEqual([1]);
    expect(ssx.hand.map((c) => c.id)).toEqual([c3.id]);
    expect(ssx.hp).toBe(3);
    expect(man.hp).toBe(4);
    expect(a.room.discardPile.map((c) => c.id)).toEqual(expect.arrayContaining([c1.id, c2.id]));
    const disc = ofType<{ cards: Card[]; skill?: string }>(a.notes, Notify.CardsDiscarded);
    expect(disc[0]).toMatchObject({ skill: 'jieyin' });
    expect(disc[0]?.cards.map((c) => c.id)).toEqual([c1.id, c2.id]);
    const heals = ofType<{ player: Player; amount: number; source?: string }>(a.notes, Notify.HpRecovered);
    expect(heals.map((h) => [h.player.name, h.amount, h.source])).toEqual([['你', 1, 'jieyin'], ['电脑1', 1, 'jieyin']]);
    expect(activeNames(s.plays, 0)).toEqual(['jieyin']);
    expect(activeNames(s.plays, 1)).toEqual([]);
    expect(used(a.notes, 'jieyin')).toHaveLength(1);
    // 日志行
    const line = logEntries(Notify.SkillUsed, { player: ssx, skill: 'jieyin', detail: { target: man, cards: [c1, c2] } })[0]?.text ?? '';
    expect(line).toContain('孙尚香'.replace('孙尚香', '你'));
    expect(line).toContain('发动【结姻】');
    expect(line).toContain('电脑1');
    expect(logEntries(Notify.HpRecovered, { player: man, amount: 1, requested: 1, hpBefore: 3, hpAfter: 4, source: 'jieyin' })[0]?.text).toContain('【结姻】');

    // 自己满血：可发动，双方各自封顶——只有目标实际回复，自己不发 HpRecovered
    const b = table(2, 42);
    const ssx2 = at(b.players, 0); const man2 = at(b.players, 1);
    landGeneral(ssx2, 'sunshangxiang'); landGeneral(man2, 'lvbu'); // ssx 3/3 满血
    man2.setHp(2);
    const [x1, x2] = [give(b.room, ssx2, 'peach', Suit.Heart, 3), give(b.room, ssx2, 'jink', Suit.Diamond, 4)];
    ssx2.agent = scripted({ play: skillOnce('jieyin'), cards: () => [x1, x2], pick: (c) => c[0] ?? null }).agent;
    man2.agent = silent();
    await playPhases(b.room, ssx2, [Phase.Play]);
    expect(ssx2.hp).toBe(3);
    expect(man2.hp).toBe(3);
    expect(ssx2.hand).toHaveLength(0);
    const heals2 = ofType<{ player: Player; amount: number; source?: string }>(b.notes, Notify.HpRecovered);
    expect(heals2.map((h) => h.player.name)).toEqual(['电脑1']);
    expect(used(b.notes, 'jieyin')).toHaveLength(1);
  });

  it('合法边界：手牌不足2（装备区牌不算）、无已受伤的其他男性（女性/满血男性/自己均排除）时按钮不出现；取消不扣牌不记次数', async () => {
    // 只有 1 张手牌 + 2 件装备：不可发动
    const a = table(2, 43);
    const ssx = at(a.players, 0); const man = at(a.players, 1);
    landGeneral(ssx, 'sunshangxiang'); landGeneral(man, 'lvbu');
    man.setHp(2);
    give(a.room, ssx, 'peach', Suit.Heart, 3);
    wear(a.room, ssx, 'Crossbow', EquipSlot.Weapon);
    wear(a.room, ssx, 'RenwangShield', EquipSlot.Armor);
    ssx.phase = Phase.Play;
    expect(a.room.activeSkillsOf(ssx).map((o) => o.skill)).toEqual([]);

    // 男性满血：不可；女性已受伤：不可；自己已受伤（女性）：不可
    const b = table(3, 44);
    const ssx2 = at(b.players, 0); const manHealthy = at(b.players, 1); const woman = at(b.players, 2);
    landGeneral(ssx2, 'sunshangxiang'); landGeneral(manHealthy, 'lvbu'); landGeneral(woman, 'daqiao');
    ssx2.setHp(2); woman.setHp(1);
    give(b.room, ssx2, 'peach', Suit.Heart, 3); give(b.room, ssx2, 'jink', Suit.Diamond, 4);
    ssx2.phase = Phase.Play;
    expect(b.room.activeSkillsOf(ssx2).map((o) => o.skill)).toEqual([]);
    // 让男性受伤后可选；女性仍不在候选
    manHealthy.setHp(3);
    expect(b.room.activeSkillsOf(ssx2).map((o) => o.skill)).toEqual(['jieyin']);
    const sb = scripted({ play: skillOnce('jieyin'), cards: (req) => req.candidates.slice(0, 2), pick: (c) => c[0] ?? null });
    ssx2.agent = sb.agent; manHealthy.agent = silent(); woman.agent = silent();
    await playPhases(b.room, ssx2, [Phase.Play]);
    expect(sb.picks[0]?.candidates.map((p) => p.seat)).toEqual([1]); // 只含已受伤的其他男性
    expect(ssx2.hp).toBe(3);
    expect(manHealthy.hp).toBe(4);
    expect(woman.hp).toBe(1);

    // 取消选牌 / 取消选目标：都不扣牌、不记次数
    for (const cancelAt of ['cards', 'pick'] as const) {
      const c = table(2, 45);
      const s3 = at(c.players, 0); const m3 = at(c.players, 1);
      landGeneral(s3, 'sunshangxiang'); landGeneral(m3, 'lvbu');
      s3.setHp(2); m3.setHp(2);
      const h1 = give(c.room, s3, 'peach', Suit.Heart, 3); const h2 = give(c.room, s3, 'jink', Suit.Diamond, 4);
      const sc = scripted({
        play: skillOnce('jieyin'),
        cards: (req) => (cancelAt === 'cards' ? null : req.candidates.slice(0, 2)),
        pick: () => (cancelAt === 'pick' ? null : m3),
      });
      s3.agent = sc.agent; m3.agent = silent();
      await playPhases(c.room, s3, [Phase.Play]);
      expect(s3.hand.map((x) => x.id).sort()).toEqual([h1.id, h2.id].sort());
      expect(s3.hp).toBe(2); expect(m3.hp).toBe(2);
      expect(used(c.notes, 'jieyin')).toEqual([]);
      expect(activeNames(sc.plays, 1)).toEqual(['jieyin']); // 取消后按钮仍在
    }
  });

  it('AI：已受伤时对 non-enemy 受伤男性发动（友方优先）；满血只在有友方受伤且手牌有余时援助；不帮敌方', async () => {
    // 3 人：忠臣孙尚香(你) 已受伤，主公男已受伤（友方），反贼男已受伤（未知/非友）
    const a = table(3, 46);
    const ssx = at(a.players, 0); const lord = at(a.players, 1); const rebel = at(a.players, 2);
    ssx.role = Role.Loyalist; lord.role = Role.Lord; rebel.role = Role.Rebel;
    landGeneral(ssx, 'sunshangxiang'); landGeneral(lord, 'caocao'); landGeneral(rebel, 'lvbu');
    ssx.setHp(2); lord.setHp(3); rebel.setHp(3);
    give(a.room, ssx, 'jink', Suit.Diamond, 4); give(a.room, ssx, 'jink', Suit.Club, 5);
    a.room.setDrawPile([]);
    ssx.agent = new AiAgent(); lord.agent = silent(); rebel.agent = silent();
    await playPhases(a.room, ssx, [Phase.Play]);
    expect(used(a.notes, 'jieyin')).toHaveLength(1);
    expect((used(a.notes, 'jieyin')[0]?.detail.target as Player).seat).toBe(1); // 选友方主公，不选反贼
    expect(ssx.hp).toBe(3); // 3/3 回满
    expect(lord.hp).toBe(4); // 主公曹操 5 体力上限；3→4
    expect(rebel.hp).toBe(3);

    // 1v1：唯一对手是敌方男性已受伤；孙尚香受伤也不对敌方发动
    const b = table(2, 47);
    const s2 = at(b.players, 0); const e2 = at(b.players, 1);
    s2.role = Role.Lord; e2.role = Role.Rebel;
    landGeneral(s2, 'sunshangxiang'); landGeneral(e2, 'lvbu');
    s2.setHp(2); e2.setHp(2);
    give(b.room, s2, 'jink', Suit.Diamond, 4); give(b.room, s2, 'jink', Suit.Club, 5);
    s2.phase = Phase.Play;
    expect(await new AiAgent().askForPlayAction(s2, { candidates: [], activeSkills: b.room.activeSkillsOf(s2) })).toBeNull();
    expect(await new AiAgent().askForPlayerChosen(s2, [e2], 'jieyin')).toBeNull();

    // 满血 + 友方受伤 + 手牌仅2：不发动（手牌有余才援助）
    const c = table(3, 48);
    const s3 = at(c.players, 0); const l3 = at(c.players, 1); const r3 = at(c.players, 2);
    s3.role = Role.Loyalist; l3.role = Role.Lord; r3.role = Role.Rebel;
    landGeneral(s3, 'sunshangxiang'); landGeneral(l3, 'caocao'); landGeneral(r3, 'lvbu');
    l3.setHp(3);
    give(c.room, s3, 'jink', Suit.Diamond, 4); give(c.room, s3, 'jink', Suit.Club, 5);
    s3.phase = Phase.Play;
    expect(await new AiAgent().askForPlayAction(s3, { candidates: [], activeSkills: c.room.activeSkillsOf(s3) })).toBeNull();
    // 手牌 3 张时则发动援助友方
    give(c.room, s3, 'jink', Suit.Heart, 6);
    expect(await new AiAgent().askForPlayAction(s3, { candidates: [], activeSkills: c.room.activeSkillsOf(s3) })).toEqual({ skill: 'jieyin' });
  });
});
