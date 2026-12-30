import { describe, expect, it } from 'vitest';
import { AiAgent } from '../src/ai/ai-agent';
import {
  CardType, Notify, Phase, Suit, landGeneral, playPhases,
} from '../src/engine';
import type { Agent, Card, UseCardAnswer } from '../src/engine';
import { ScriptedAgent as HumanAgent } from './support/scripted-agent';
import { at, give, scripted, silent, stack, table, used } from './m2-batch5-helpers';

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

describe('出牌阶段主动技能通道：协议与 HumanAgent', () => {
  it('activeSkillsOf 只在拥有者存活、出牌阶段、局面未结束列出可发动项；invoke 对非法输入抛错', async () => {
    const a = table(2, 1);
    const hg = at(a.players, 0);
    landGeneral(hg, 'huanggai');
    expect(a.room.activeSkillsOf(hg)).toEqual([]); // 非出牌阶段
    hg.phase = Phase.Play;
    expect(a.room.activeSkillsOf(hg)).toEqual([{ skill: 'kurou' }]);
    hg.alive = false;
    expect(a.room.activeSkillsOf(hg)).toEqual([]);
    hg.alive = true;
    await expect(a.room.invokeActiveSkill(hg, 'zhiheng')).rejects.toThrow('没有可发动的主动技能');
    a.room.finished = true;
    await expect(a.room.invokeActiveSkill(hg, 'kurou')).rejects.toThrow('此刻不能发动');
    expect(a.room.activeSkillsOf(hg)).toEqual([]);
  });

  it('askForPlayAction 拒绝不在 activeSkills 里的技能；旧 Agent（无 askForPlayAction）回退为只能出牌；旧 Agent 无 askForCards 取前 min 张', async () => {
    const a = table(2, 2);
    const sq = at(a.players, 0);
    landGeneral(sq, 'sunquan');
    give(a.room, sq, 'slash', Suit.Spade, 7);
    sq.phase = Phase.Play;
    sq.agent = { ...scripted().agent, askForPlayAction: async () => ({ skill: 'kurou' }) };
    await expect(a.room.askForPlayAction(sq, { candidates: [], activeSkills: [{ skill: 'zhiheng' }] })).rejects.toThrow('不在候选里的技能');

    // 旧 Agent：silent() 没有 askForPlayAction / askForCards；只用 askForUseCard
    const b = table(2, 3);
    const sq2 = at(b.players, 0); const p1 = at(b.players, 1);
    landGeneral(sq2, 'sunquan');
    const sl = give(b.room, sq2, 'slash', Suit.Spade, 7);
    let oldPlays = 0;
    const old: Agent = {
      ...silent(),
      askForUseCard: async (): Promise<UseCardAnswer | null> => {
        oldPlays += 1;
        return oldPlays === 1 ? { card: sl, targets: [p1] } : null;
      },
    };
    sq2.agent = old; p1.agent = silent();
    await playPhases(b.room, sq2, [Phase.Play]);
    expect(oldPlays).toBe(2); // 第一次出杀，第二次放弃结束
    expect(p1.hp).toBe(3); // 旧路径仍能正常出牌
    expect(used(b.notes, 'zhiheng')).toEqual([]);
    // 旧 Agent 未实现 askForCards：Room 回退取候选前 min 张
    sq2.phase = Phase.Play;
    expect((await b.room.askForCards(sq2, { reason: 'test', candidates: [sl], min: 1, max: 1 }))?.map((c) => c.id)).toEqual([sl.id]);
  });

  it('HumanAgent：出牌询问带 activeSkills；submit 技能应答结算；超时放弃（null）；选牌 submit/超时取消', async () => {
    const a = table(2, 4);
    const hg = at(a.players, 0);
    landGeneral(hg, 'huanggai');
    const human = new HumanAgent();
    const seen: Array<{ kind: Notify; payload: unknown }> = [];
    let settled = 0;
    human.onRequest = (req) => void seen.push(req);
    human.onSettled = () => void (settled += 1);
    hg.agent = human;
    const req = { candidates: [], activeSkills: [{ skill: 'kurou' }] };
    const p = human.askForPlayAction(hg, req);
    expect(seen[0]?.kind).toBe(Notify.UseCardAsked);
    expect((seen[0]?.payload as { req: { activeSkills: unknown[] } }).req.activeSkills).toEqual([{ skill: 'kurou' }]);
    expect(human.current?.kind).toBe(Notify.UseCardAsked);
    human.submit({ skill: 'kurou' });
    expect(await p).toEqual({ skill: 'kurou' });
    expect(settled).toBe(1);
    expect(human.current).toBeNull();

    // 超时托管：出牌询问 → null（放弃）
    const timed = new HumanAgent(5);
    expect(await timed.askForPlayAction(hg, req)).toBeNull();

    // 选牌询问：submit 返回选牌；超时 → null（取消不扣成本）
    const c1 = give(a.room, hg, 'peach', Suit.Heart, 3);
    const h2 = new HumanAgent();
    const seen2: Array<{ kind: Notify; payload: unknown }> = [];
    h2.onRequest = (r) => void seen2.push(r);
    hg.agent = h2;
    const p2 = h2.askForCards(hg, { reason: 'zhiheng', candidates: [c1], min: 1, max: 1, purpose: 'cost' });
    expect(seen2[0]?.kind).toBe(Notify.SelectCardsAsked);
    h2.submit([c1]);
    expect(await p2).toEqual([c1]);
    const timed2 = new HumanAgent(5);
    expect(await timed2.askForCards(hg, { reason: 'zhiheng', candidates: [c1], min: 1, max: 1 })).toBeNull();
  });

  it('人类完整流程（HumanAgent + 真实引擎）：点制衡→选牌→确定；取消扣费为零；苦肉反复两次后取消结束出牌；超时取消不扣牌', async () => {
    // 制衡：onRequest 直接 submit（HumanAgent 约定允许同步 submit）
    const a = table(2, 5);
    const sq = at(a.players, 0); const p1 = at(a.players, 1);
    landGeneral(sq, 'sunquan');
    const c1 = give(a.room, sq, 'slash', Suit.Spade, 7);
    const c2 = give(a.room, sq, 'peach', Suit.Heart, 3);
    const [d1] = stack(a.room, [['jink', Suit.Diamond, 4], ['jink', Suit.Club, 5]]);
    const human = new HumanAgent(30_000);
    let useAsks = 0;
    human.onRequest = (r) => {
      if (r.kind === Notify.UseCardAsked) {
        useAsks += 1;
        const ask = r.payload as { req: { activeSkills?: Array<{ skill: string }> } };
        if (ask.req.activeSkills?.some((o) => o.skill === 'zhiheng')) human.submit({ skill: 'zhiheng' });
        else human.submit(null); // 第二次询问：无按钮，取消结束出牌
      } else if (r.kind === Notify.SelectCardsAsked) {
        const ask = r.payload as { req: { candidates: Card[] } };
        human.submit(ask.req.candidates.filter((c) => c.id === c1.id));
      }
    };
    sq.agent = human; p1.agent = silent();
    await playPhases(a.room, sq, [Phase.Play]);
    expect(useAsks).toBe(2);
    expect(sq.hand.map((c) => c.id).sort()).toEqual([c2.id, d1!.id].sort()); // 弃 1 张摸 1 张
    expect(used(a.notes, 'zhiheng')).toHaveLength(1);

    // 苦肉反复：前两次点苦肉，第三次点取消（放弃出牌，结束出牌阶段）
    const b = table(2, 6);
    const hg = at(b.players, 0);
    landGeneral(hg, 'huanggai');
    stack(b.room, [['jink', Suit.Diamond, 4], ['slash', Suit.Club, 5], ['peach', Suit.Heart, 6], ['jink', Suit.Spade, 8]]);
    const hb = new HumanAgent(30_000);
    let asks = 0;
    hb.onRequest = (r) => {
      if (r.kind !== Notify.UseCardAsked) return;
      asks += 1;
      hb.submit(asks <= 2 ? { skill: 'kurou' } : null);
    };
    hg.agent = hb;
    await playPhases(b.room, hg, [Phase.Play]);
    expect(asks).toBe(3);
    expect(hg.hp).toBe(2);
    expect(hg.hand).toHaveLength(4);
    expect(used(b.notes, 'kurou')).toHaveLength(2);

    // 超时取消：点开制衡后选牌询问无人应答 → 20ms 后 null（取消），不扣牌不记次数；下一次出牌询问取消结束
    const c = table(2, 7);
    const sq2 = at(c.players, 0); const q1 = at(c.players, 1);
    landGeneral(sq2, 'sunquan');
    const keep = give(c.room, sq2, 'peach', Suit.Heart, 3);
    const hc = new HumanAgent(20);
    let cAsks = 0;
    hc.onRequest = (r) => {
      if (r.kind !== Notify.UseCardAsked) return;
      cAsks += 1;
      hc.submit(cAsks === 1 ? { skill: 'zhiheng' } : null);
      // SelectCardsAsked 不应答 → 超时 null
    };
    sq2.agent = hc; q1.agent = silent();
    await playPhases(c.room, sq2, [Phase.Play]);
    expect(cAsks).toBe(2);
    expect(sq2.hand.map((x) => x.id)).toEqual([keep.id]);
    expect(used(c.notes, 'zhiheng')).toEqual([]);
  });
});

describe('出牌阶段主动技能通道：AI 与全局不变量', () => {
  it('AiAgent 同时实现 askForPlayAction / askForCards；无合法牌/无正收益技能返回 null', async () => {
    const ai = new AiAgent();
    expect(typeof ai.askForPlayAction).toBe('function');
    expect(typeof ai.askForCards).toBe('function');
    const a = table(2, 8);
    const p = at(a.players, 0);
    expect(await ai.askForPlayAction(p, { candidates: [], activeSkills: [] })).toBeNull();
    landGeneral(p, 'liubei');
    p.phase = Phase.Play;
    expect(await ai.askForPlayAction(p, { candidates: [], activeSkills: [{ skill: 'rende' }] })).toBeNull(); // 满血不发动
  });

  it('askForCards：制衡只选低价值非装备手牌；仁德选够达阈值的张数；其余取最低价值 min 张且同种子可复现', async () => {
    const ai = new AiAgent();
    const a = table(2, 9);
    const p = at(a.players, 0);
    landGeneral(p, 'sunquan');
    const junk = give(a.room, p, 'lightning', Suit.Spade, 1, CardType.Trick);
    const peach = give(a.room, p, 'peach', Suit.Heart, 3);
    const equip = give(a.room, p, 'Crossbow', Suit.Club, 1, CardType.Equip);
    const picked = await ai.askForCards(p, { reason: 'zhiheng', candidates: [junk, peach, equip], min: 1, max: 3, purpose: 'cost' });
    expect(picked?.map((c) => c.id)).toEqual([junk.id]);

    p.phase = Phase.Play;
    p.addHistory('rende', 1); // 已累计给出 1 张 → 再给 1 张达阈值
    const r = await ai.askForCards(p, { reason: 'rende', candidates: [peach, junk, equip], min: 1, max: 3, purpose: 'give' });
    expect(r).toHaveLength(1); // 已累计 1 张 → 只再给 1 张即达阈值
    expect(r?.[0]?.id).not.toBe(peach.id); // 不会给高价值的桃
    expect([junk.id, equip.id]).toContain(r?.[0]?.id); // 低价值牌（同分随机取一）

    // 同种子可复现：jieyin 两张同为低价值，按 rng 洗后稳定排序取前 2
    const run = async () => {
      const t = table(2, 77);
      const s = at(t.players, 0);
      const cards = [
        give(t.room, s, 'jink', Suit.Diamond, 4), give(t.room, s, 'jink', Suit.Club, 5), give(t.room, s, 'jink', Suit.Heart, 6),
      ];
      return (await new AiAgent().askForCards(s, { reason: 'jieyin', candidates: cards, min: 2, max: 2, purpose: 'cost' }))?.map((c) => c.id);
    };
    const a1 = await run(); const a2 = await run();
    expect(a1).toHaveLength(2);
    expect(a1).toEqual(a2);
  });

  it('AI 选择技能后完整跑完 playPhase 并收敛（苦肉由引擎结算，不只人类可用）', async () => {
    const a = table(2, 10);
    const hg = at(a.players, 0);
    landGeneral(hg, 'huanggai');
    stack(a.room, [['jink', Suit.Diamond, 4], ['jink', Suit.Club, 5], ['jink', Suit.Heart, 6], ['jink', Suit.Spade, 8]]);
    hg.agent = new AiAgent();
    await playPhases(a.room, hg, [Phase.Play]);
    expect(used(a.notes, 'kurou')).toHaveLength(2);
    expect(hg.hp).toBe(2);
    expect(hg.hand).toHaveLength(4);
    expect(hg.alive).toBe(true);
  });

  it('多个 AI 同时带主动技能混战：出牌阶段不卡死，技能与出牌交替结算', async () => {
    const a = table(3, 12);
    const [p0, p1, p2] = [at(a.players, 0), at(a.players, 1), at(a.players, 2)];
    landGeneral(p0, 'huanggai'); landGeneral(p1, 'sunquan'); landGeneral(p2, 'dianwei');
    for (const p of [p0, p1, p2]) { p.agent = new AiAgent(); }
    a.room.setDrawPile([]);
    for (let round = 0; round < 2; round += 1) {
      for (const p of [p0, p1, p2]) {
        if (p.alive) await playPhases(a.room, p, [Phase.Play]);
      }
    }
    // 每个技能都真实结算而非死锁：至少有人失去体力/造成伤害（按简单档 AI 的必然选择）
    expect(a.notes.some((n) => n.type === Notify.HpLost)).toBe(true);
    await sleep(0);
  });
});
