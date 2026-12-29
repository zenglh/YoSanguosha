import { describe, expect, it } from 'vitest';
import { AiAgent } from '../src/ai/ai-agent';
import {
  CardType,
  Notify,
  Phase,
  Player,
  Place,
  Room,
  Suit,
  assignRoles,
  buildStandardDeck,
  landGeneral,
  playPhases,
} from '../src/engine';
import type { Card, GuanxingAnswer } from '../src/engine';
import { give, ofType, silent, stack, table } from './m2-batch6-helpers';

/**
 * 终审轮 R-final-b6b7 的发现 GX-R1-01（后经观星 GX 定向复核 R-gx-guanxing 验证关闭）：
 * 观星 AI 多个自有延时锦囊的判定牌全局最优一一分配。
 * 真实 AiAgent + 真实 Room/playPhases；另含全 AI 自然对局的稳定性/自伤/最优性统计。
 */

interface Judged {
  who: Player;
  reason: string;
  card?: Card;
  good: boolean;
}

const judgedOf = (room: Room, notes: readonly { type: Notify; payload: unknown }[], who: Player): Judged[] =>
  ofType<Judged>(notes, Notify.JudgeFinished).filter((j) => j.who === who && ['indulgence', 'lightning', 'supply_shortage'].includes(j.reason));

const drawnOf = (room: Room, notes: readonly { type: Notify; payload: unknown }[], who: Player): Card[] =>
  ofType<{ player: Player; cards: Card[] }>(notes, Notify.CardsDrawn).filter((d) => d.player === who).flatMap((d) => d.cards);

const damageTo = (notes: readonly { type: Notify; payload: unknown }[], who: Player) =>
  ofType<{ to?: Player; who?: Player; amount: number; nature?: string }>(notes, Notify.DamageTaken).filter((d) => (d.to ?? d.who) === who);

/** 一位带诸葛亮的真实 AI 玩家 + 其余沉默玩家 */
function zhRoom(count: number, seed: number) {
  const t = table(count, seed);
  for (const p of t.players) p.agent = silent();
  const zg = t.players[0]!;
  landGeneral(zg, 'zhugeliang');
  const agent = new AiAgent();
  zg.agent = agent;
  return { ...t, zg, agent };
}

describe('GX-R1-01 多自有延时：全局最优分配（真实 AI + 真实引擎）', () => {
  it('R7 1v1 自有[先闪电,后乐] 看[闪♥3,杀♠7]：乐吃杀♠7失败、闪♥3留给闪电安全 → 0伤 hp3 存活，摸到两张未见牌', async () => {
    const { room, notes, zg, agent } = zhRoom(2, 7101);
    give(room, zg, 'lightning', Suit.Heart, 1, CardType.Trick, Place.DelayedTrick);
    give(room, zg, 'indulgence', Suit.Spade, 6, CardType.Trick, Place.DelayedTrick);
    const [jink, slash, peach, clubSlash] = stack(room, [
      ['jink', Suit.Heart, 3, CardType.Basic],
      ['slash', Suit.Spade, 7, CardType.Basic],
      ['peach', Suit.Heart, 4, CardType.Basic],
      ['slash', Suit.Club, 5, CardType.Basic],
    ]) as [Card, Card, Card, Card];
    expect(zg.judgeZone.map((c) => c.objectName)).toEqual(['lightning', 'indulgence']); // judgeZone 数组顺序：先入在前
    // 直接问 AI（1v1 观星只看 2 张）：全局最优交换 —— 旧贪心给 [闪♥3,杀♠7]，自身分 -7；交换后 17
    const direct = await agent.askForGuanxing(zg, { cards: [jink, slash], reason: 'guanxing' });
    expect(direct?.top.map((c) => c.id)).toEqual([slash.id, jink.id]);
    expect(direct?.bottom).toEqual([]);
    // 真实整段：Start(观星) → Judge → Draw
    await playPhases(room, zg, [Phase.Start, Phase.Judge, Phase.Draw]);
    const judged = judgedOf(room, notes, zg);
    expect(judged.map((j) => [j.reason, j.good, j.card?.id])).toEqual([
      ['indulgence', false, slash.id], // 先结算的乐（后进先出）吃非红桃杀♠7 → 失败
      ['lightning', true, jink.id], // 后结算的闪电吃红桃闪♥3 → 未命中安全
    ]);
    expect(damageTo(notes, zg)).toEqual([]);
    expect(zg.hp).toBe(3); // 原生体力，不再被自排闪电劈至 0/阵亡
    expect(zg.alive).toBe(true);
    expect(drawnOf(room, notes, zg).map((c) => c.id)).toEqual([peach.id, clubSlash.id]); // 判定消耗仍同两张，自摸同样两张未见牌
    expect(zg.skippedPhases.has(Phase.Play)).toBe(true); // 仅乐失败的代价，无雷伤
  });

  it('R8 1v1 自有[先闪电,后乐] 看[闪♥3,实体闪电♠A]：两判定都安全（♥给乐、♠A给闪电）→ 无跳Play、0伤，摸到未见两张', async () => {
    const { room, notes, zg, agent } = zhRoom(2, 7102);
    give(room, zg, 'lightning', Suit.Heart, 1, CardType.Trick, Place.DelayedTrick);
    give(room, zg, 'indulgence', Suit.Spade, 6, CardType.Trick, Place.DelayedTrick);
    const [jink, spadeLightning, peach, clubSlash] = stack(room, [
      ['jink', Suit.Heart, 3, CardType.Basic],
      ['lightning', Suit.Spade, 1, CardType.Trick],
      ['peach', Suit.Heart, 4, CardType.Basic],
      ['slash', Suit.Club, 5, CardType.Basic],
    ]) as [Card, Card, Card, Card];
    // 全局最优：♥闪给乐(-1) + ♠A实体闪电给闪电(30) = 29；旧贪心♠A给乐(0)+♥闪给闪电(23) = 23
    const direct = await agent.askForGuanxing(zg, { cards: [jink, spadeLightning], reason: 'guanxing' });
    expect(direct?.top.map((c) => c.id)).toEqual([jink.id, spadeLightning.id]); // 按真实结算顺序输出：先乐后闪电
    await playPhases(room, zg, [Phase.Start, Phase.Judge, Phase.Draw]);
    const judged = judgedOf(room, notes, zg);
    expect(judged.map((j) => [j.reason, j.good, j.card?.id])).toEqual([
      ['indulgence', true, jink.id],
      ['lightning', true, spadeLightning.id], // 实体闪电♠A 点数 A 不在 2–9：对闪电安全
    ]);
    expect(damageTo(notes, zg)).toEqual([]);
    expect(zg.skippedPhases.has(Phase.Play)).toBe(false); // 不再白丢整个出牌阶段
    expect(zg.hp).toBe(3);
    expect(zg.alive).toBe(true);
    expect(drawnOf(room, notes, zg).map((c) => c.id)).toEqual([peach.id, clubSlash.id]);
  });

  it('兵粮+闪电共用唯一安全牌：1v1 自有[先闪电,后兵粮] 看[杀♣8,杀♠7] → 兵粮吃♠7失败跳摸牌、♣8给闪电安全0伤', async () => {
    const { room, notes, zg, agent } = zhRoom(2, 7103);
    give(room, zg, 'lightning', Suit.Heart, 1, CardType.Trick, Place.DelayedTrick);
    give(room, zg, 'supply_shortage', Suit.Spade, 6, CardType.Trick, Place.DelayedTrick);
    const [clubSlash, spadeSlash] = stack(room, [
      ['slash', Suit.Club, 8, CardType.Basic],
      ['slash', Suit.Spade, 7, CardType.Basic],
      ['peach', Suit.Heart, 4, CardType.Basic],
      ['slash', Suit.Diamond, 5, CardType.Basic],
    ]) as [Card, Card, Card, Card];
    // 全局：兵粮吃♠7(-6) + 闪电吃♣8(24) = 18；旧贪心兵粮先抢♣8(0) + 闪电吃♠7(-6) = -6 → 3雷伤
    const direct = await agent.askForGuanxing(zg, { cards: [clubSlash, spadeSlash], reason: 'guanxing' });
    expect(direct?.top.map((c) => c.id)).toEqual([spadeSlash.id, clubSlash.id]);
    await playPhases(room, zg, [Phase.Start, Phase.Judge, Phase.Draw]);
    const judged = judgedOf(room, notes, zg);
    expect(judged.map((j) => [j.reason, j.good, j.card?.id])).toEqual([
      ['supply_shortage', false, spadeSlash.id], // 先结算的兵粮（后进先出）吃非梅花 → 生效、跳摸牌
      ['lightning', true, clubSlash.id],
    ]);
    expect(damageTo(notes, zg)).toEqual([]);
    expect(zg.hp).toBe(3);
    expect(zg.alive).toBe(true);
    expect(drawnOf(room, notes, zg)).toEqual([]); // 兵粮失败：不摸牌，不再把判定/摸牌价值算给闪电
  });

  it('两延时多张安全牌：4人局看4张[杀♥7,闪♥3,桃♥Q,杀♣8]，自有[先闪电,后乐] → 顶序唯一最优[杀♥7给乐,杀♣8给闪电,桃♥Q+闪♥3自摸]，不重复用牌', async () => {
    const { room, notes, zg, agent } = zhRoom(4, 7104);
    give(room, zg, 'lightning', Suit.Heart, 1, CardType.Trick, Place.DelayedTrick);
    give(room, zg, 'indulgence', Suit.Spade, 6, CardType.Trick, Place.DelayedTrick);
    const [heartSlash, jink, peach, clubSlash] = stack(room, [
      ['slash', Suit.Heart, 7, CardType.Basic],
      ['jink', Suit.Heart, 3, CardType.Basic],
      ['peach', Suit.Heart, 12, CardType.Basic],
      ['slash', Suit.Club, 8, CardType.Basic],
    ]) as [Card, Card, Card, Card];
    // 乐：杀♥7=0 最优（闪♥-1、桃♥-4、♣杀-6）；闪电：♣杀=24 最优（杀♥24 但已被乐用掉，闪♥23、桃♥20）
    const direct = await agent.askForGuanxing(zg, { cards: [heartSlash, jink, peach, clubSlash], reason: 'guanxing' });
    expect(direct?.top.map((c) => c.id)).toEqual([heartSlash.id, clubSlash.id, peach.id, jink.id]);
    expect(direct?.bottom).toEqual([]);
    expect(new Set(direct?.top.map((c) => c.id)).size).toBe(4); // 一一分配，无重复
    await playPhases(room, zg, [Phase.Start, Phase.Judge, Phase.Draw]);
    const judged = judgedOf(room, notes, zg);
    expect(judged.map((j) => [j.reason, j.good, j.card?.id])).toEqual([
      ['indulgence', true, heartSlash.id],
      ['lightning', true, clubSlash.id],
    ]);
    expect(damageTo(notes, zg)).toEqual([]);
    expect(zg.hp).toBe(3);
    expect(zg.skippedPhases.has(Phase.Play)).toBe(false);
    // 判定牌不再算摸牌：剩余桃♥Q(值10)优先于闪♥3(值7)置顶自摸
    expect(drawnOf(room, notes, zg).map((c) => c.id)).toEqual([peach.id, jink.id]);
    expect(zg.hand.map((c) => c.id)).toEqual([peach.id, jink.id]);
  });

  it('三自有延时牌少降级：judgeZone[闪电,乐,兵粮] → 实际先兵粮、再乐、最后闪电；仅2张牌时只控前两判且最优安全分配，不崩', async () => {
    const { room, zg, agent } = zhRoom(4, 7105);
    give(room, zg, 'lightning', Suit.Heart, 1, CardType.Trick, Place.DelayedTrick);
    give(room, zg, 'indulgence', Suit.Spade, 6, CardType.Trick, Place.DelayedTrick);
    give(room, zg, 'supply_shortage', Suit.Club, 6, CardType.Trick, Place.DelayedTrick);
    expect(zg.judgeZone.map((c) => c.objectName)).toEqual(['lightning', 'indulgence', 'supply_shortage']);
    const heartJink = room.createCard('jink', Suit.Heart, 3, CardType.Basic);
    const clubSlash = room.createCard('slash', Suit.Club, 8, CardType.Basic);
    // 结算序 = judgeZone 逆序 [兵粮, 乐, 闪电]；仅前 2 个会被所置顶牌命中
    // 全局最优：兵粮吃♣杀(6-6=0 通过) + 乐吃♥闪(6-7=-1 通过)；闪电无顶牌可控（不硬塞第3张、不重复用牌）
    const two = await agent.askForGuanxing(zg, { cards: [heartJink, clubSlash], reason: 'guanxing' });
    expect(two?.top.map((c) => c.id)).toEqual([clubSlash.id, heartJink.id]);
    expect(two?.bottom).toEqual([]);
    // 仅 1 张：只够先结算的兵粮；安全降级不抛错、不重复、不伪造第2/3张
    const one = await agent.askForGuanxing(zg, { cards: [heartJink], reason: 'guanxing' });
    expect(one?.top.map((c) => c.id)).toEqual([heartJink.id]);
    expect(one?.bottom).toEqual([]);
    // 0 张：两堆皆空也不崩
    const zero = await agent.askForGuanxing(zg, { cards: [], reason: 'guanxing' });
    expect(zero).toEqual({ top: [], bottom: [] });
  });

  it('单延时旧回归保留：乐看[桃♦Q,桃♥3,闪♥2]判♥闪通过摸两桃；闪电看[杀♠7,杀♣8,实体闪电♠A]判♠A安全0伤摸两杀', async () => {
    {
      const { room, notes, zg } = zhRoom(3, 7106);
      give(room, zg, 'indulgence', Suit.Spade, 6, CardType.Trick, Place.DelayedTrick);
      const [diamondPeach, heartPeach, heartJink] = stack(room, [
        ['peach', Suit.Diamond, 12, CardType.Basic],
        ['peach', Suit.Heart, 3, CardType.Basic],
        ['jink', Suit.Heart, 2, CardType.Basic],
        ['slash', Suit.Spade, 8, CardType.Basic],
      ]) as [Card, Card, Card, Card];
      await playPhases(room, zg, [Phase.Start, Phase.Judge, Phase.Draw]);
      expect(judgedOf(room, notes, zg).map((j) => [j.reason, j.good, j.card?.id])).toEqual([['indulgence', true, heartJink.id]]);
      expect(zg.skippedPhases.has(Phase.Play)).toBe(false);
      expect(drawnOf(room, notes, zg).map((c) => c.id)).toEqual([diamondPeach.id, heartPeach.id]);
    }
    {
      const { room, notes, zg } = zhRoom(3, 7107);
      give(room, zg, 'lightning', Suit.Heart, 1, CardType.Trick, Place.DelayedTrick);
      const [spadeSlash, clubSlash, spadeLightning] = stack(room, [
        ['slash', Suit.Spade, 7, CardType.Basic],
        ['slash', Suit.Club, 8, CardType.Basic],
        ['lightning', Suit.Spade, 1, CardType.Trick],
        ['peach', Suit.Heart, 4, CardType.Basic],
      ]) as [Card, Card, Card, Card];
      await playPhases(room, zg, [Phase.Start, Phase.Judge, Phase.Draw]);
      expect(judgedOf(room, notes, zg).map((j) => [j.reason, j.good, j.card?.id])).toEqual([['lightning', true, spadeLightning.id]]);
      expect(damageTo(notes, zg)).toEqual([]);
      expect(zg.hp).toBe(3);
      expect(drawnOf(room, notes, zg).map((c) => c.id)).toEqual([spadeSlash.id, clubSlash.id]);
    }
  });

  it('GX-02 旧回归保留：1v1 看[闪电♠A,闪♥3]只置顶闪、闪电置底，真实摸 2 张不摸闪电；低值牌置底门槛不变', async () => {
    const { room, notes, zg, agent } = zhRoom(2, 7108);
    const [lightning, jink, unseenSlash, unseenPeach] = stack(room, [
      ['lightning', Suit.Spade, 1, CardType.Trick],
      ['jink', Suit.Heart, 3, CardType.Basic],
      ['slash', Suit.Club, 7, CardType.Basic],
      ['peach', Suit.Heart, 8, CardType.Basic],
    ]) as [Card, Card, Card, Card];
    const direct = await agent.askForGuanxing(zg, { cards: [lightning, jink], reason: 'guanxing' });
    expect(direct?.top.map((c) => c.id)).toEqual([jink.id]);
    expect(direct?.bottom.map((c) => c.id)).toEqual([lightning.id]);
    await playPhases(room, zg, [Phase.Start, Phase.Draw]);
    expect(drawnOf(room, notes, zg).map((c) => c.id)).toEqual([jink.id, unseenSlash.id]);
    expect(zg.hand.some((c) => c.objectName === 'lightning')).toBe(false);
    // 两张均低于留牌门槛（闪电0、万箭4）→ 全置底换未知牌；观星仍已发动
    const low = [
      room.createCard('lightning', Suit.Spade, 1, CardType.Trick),
      room.createCard('archery_attack', Suit.Heart, 1, CardType.Trick),
    ];
    const lowAns = await agent.askForGuanxing(zg, { cards: low, reason: 'guanxing' });
    expect(lowAns?.top).toEqual([]);
    expect(lowAns?.bottom.map((c) => c.id)).toEqual(low.map((c) => c.id));
    expect(unseenPeach).toBeDefined();
  });
});

// ════════════════════════════════════════════════════════════════════════════
// 全 AI 自然对局：稳定性、多个自有延时决策的全局最优性、闪电自伤 0
// ════════════════════════════════════════════════════════════════════════════

interface GxDecision {
  zone: string[];
  cards: Card[];
  top: number[];
  bottom: number[];
}

class RecordingAi extends AiAgent {
  readonly decisions: GxDecision[] = [];
  override async askForGuanxing(
    player: Player,
    req: Parameters<AiAgent['askForGuanxing']>[1],
  ): ReturnType<AiAgent['askForGuanxing']> {
    const answer: GuanxingAnswer | null = await super.askForGuanxing(player, req);
    this.decisions.push({
      zone: player.judgeZone.map((c) => c.objectName),
      cards: [...req.cards],
      top: answer ? answer.top.map((c) => c.id) : [],
      bottom: answer ? answer.bottom.map((c) => c.id) : [],
    });
    return answer;
  }
}

/** 独立评分口径（与 AI 同权重）：判断某次分配是否达到全局最大总分 */
function judgeScore(trick: string, card: Card): number {
  let safe = true;
  if (trick === 'lightning') safe = !(card.suit === Suit.Spade && card.number >= 2 && card.number <= 9);
  else if (trick === 'indulgence') safe = card.suit === Suit.Heart;
  else if (trick === 'supply_shortage') safe = card.suit === Suit.Club;
  const value =
    card.objectName === 'peach' ? 10
      : card.objectName === 'nullification' ? 9
        : ['ex_nihilo', 'snatch', 'dismantlement'].includes(card.objectName) ? 8
          : card.objectName === 'jink' ? 7
            : card.objectName === 'slash' ? 6
              : card.objectName === 'lightning' ? 0
                : card.type === CardType.Equip ? 5 : 4;
  const weight = trick === 'lightning' ? 30 : trick === 'supply_shortage' ? 6 : trick === 'indulgence' ? 6 : 0;
  return (safe ? weight : 0) - value;
}

/** 自己延时结算顺序 = judgeZone 逆序；牌不足 m 时只有前 min(m,n) 个吃得到顶牌 */
function scoreOfOrder(tricks: readonly string[], cards: readonly Card[], pick: readonly number[]): number {
  let total = 0;
  for (let t = 0; t < pick.length; t += 1) total += judgeScore(tricks[t]!, cards[pick[t]!]!);
  return total;
}

function bruteOptimum(tricks: readonly string[], cards: readonly Card[]): number {
  const k = Math.min(tricks.length, cards.length);
  const used = new Array<boolean>(cards.length).fill(false);
  let best = Number.NEGATIVE_INFINITY;
  const dfs = (t: number, total: number): void => {
    if (t === k) {
      if (total > best) best = total;
      return;
    }
    for (let i = 0; i < cards.length; i += 1) {
      if (used[i]) continue;
      used[i] = true;
      dfs(t + 1, total + judgeScore(tricks[t]!, cards[i]!));
      used[i] = false;
    }
  };
  dfs(0, 0);
  return best;
}

/** 旧逐张贪心的选择（仅用于自然统计对照：贪心总分差多少） */
function greedyPicks(tricks: readonly string[], cards: readonly Card[]): number[] {
  const remaining = cards.map((_, i) => i);
  const picks: number[] = [];
  for (const trick of tricks) {
    if (!remaining.length) break;
    let bestPos = 0;
    let bestScore = Number.NEGATIVE_INFINITY;
    for (let pos = 0; pos < remaining.length; pos += 1) {
      const score = judgeScore(trick, cards[remaining[pos]!]!);
      if (score > bestScore) {
        bestScore = score;
        bestPos = pos;
      }
    }
    picks.push(remaining.splice(bestPos, 1)[0]!);
  }
  return picks;
}

interface GameResult {
  finished: boolean;
  turns: number;
  error?: string;
  decisions: GxDecision[];
  outcomes: Array<{ trick: string; good: boolean; card?: string; fromDecision: boolean; zone: string[]; decisionIndex: number }>;
  used: number;
  asked: number;
  declined: number;
  topLen: Record<string, number>;
  bottomLen: Record<string, number>;
}

interface GxPayload {
  skill?: string;
  player?: Player;
  who?: Player;
  reason?: string;
  good?: boolean;
  card?: Card;
  detail?: { top?: number; bottom?: number };
}

async function runFullAiGame(seed: number, lineup: readonly string[], lordSeat: number): Promise<GameResult> {
  const res: GameResult = { finished: false, turns: 0, decisions: [], outcomes: [], used: 0, asked: 0, declined: 0, topLen: {}, bottomLen: {} };
  const ctx: { room?: Room } = {};
  const notes: Array<{ type: Notify; payload: GxPayload }> = [];
  const room = new Room({
    seed,
    presenter: {
      onNotify: (type, rawPayload) => {
        const payload = rawPayload as GxPayload;
        notes.push({ type, payload });
        if (!ctx.room) return;
        const zh = ctx.room.players.find((p) => p.generalId === 'zhugeliang');
        if (!zh) return;
        if (type === Notify.SkillInvokeAsked && payload.skill === 'guanxing') res.asked += 1;
        if (type === Notify.SkillDeclined && payload.skill === 'guanxing') res.declined += 1;
        if (type === Notify.SkillUsed && payload.skill === 'guanxing') {
          res.used += 1;
          const top = String(payload.detail?.top);
          const bottom = String(payload.detail?.bottom);
          res.topLen[top] = (res.topLen[top] ?? 0) + 1;
          res.bottomLen[bottom] = (res.bottomLen[bottom] ?? 0) + 1;
        }
      },
    },
    turnLimit: 1800,
  });
  ctx.room = room;
  const players: Player[] = [];
  const agents: RecordingAi[] = [];
  for (let i = 0; i < lineup.length; i += 1) {
    const ai = new RecordingAi();
    agents.push(ai);
    players.push(room.addPlayer(new Player(i, i, `P${i}`, 4, ai)));
  }
  const zh = players[0]!;
  room.setDrawPile(buildStandardDeck(room, 108));
  assignRoles(room, players, lordSeat);
  for (let i = 0; i < lineup.length; i += 1) landGeneral(players[i]!, lineup[i]!);
  for (const p of players) await room.drawCards(p, 4);
  try {
    await room.start();
    res.finished = room.finished;
  } catch (e) {
    res.error = String(e);
  }
  res.turns = room.turnCount;
  const zhDecisions = agents[0]!.decisions;
  // 决策顺序与 zh 的 SkillUsed(guanxing) 一一对应；判定先于自己的摸牌，消费顺序固定
  let pending: { decisionIndex: number; consumed: number } | null = null;
  for (const n of notes) {
    if (n.type === Notify.SkillUsed && n.payload.skill === 'guanxing' && n.payload.player === zh) {
      res.decisions.push(zhDecisions[res.decisions.length]!);
      const idx = res.decisions.length - 1;
      pending = { decisionIndex: idx, consumed: 0 };
    } else if (n.type === Notify.JudgeFinished && n.payload.who === zh && pending) {
      const d = res.decisions[pending.decisionIndex]!;
      const reason = n.payload.reason ?? '';
      if (['indulgence', 'lightning', 'supply_shortage'].includes(reason)) {
        res.outcomes.push({
          trick: reason,
          good: Boolean(n.payload.good),
          card: n.payload.card?.objectName,
          fromDecision: d.zone.includes(reason),
          zone: d.zone,
          decisionIndex: pending.decisionIndex,
        });
        pending.consumed += 1;
      }
    } else if (n.type === Notify.TurnStart && n.payload.player === zh) {
      pending = null;
    }
  }
  return res;
}

/** 自然对局统计（只读导出给 tmp 探针写报告；测试断言不依赖它） */
export const naturalStats: { five?: Record<string, unknown>; oneVsOne?: Record<string, unknown> } = {};

describe('GX-R1-01 全 AI 自然对局（真实引擎/真实 AI）', () => {
  it('5人全AI 24局（含诸葛亮/徐晃/周瑜/貂蝉/关羽）：全终局无异常；自有延时每次决策均达全局最优（含多延时）；自有闪电自伤0', async () => {
    const results: GameResult[] = [];
    for (let k = 0; k < 24; k += 1) {
      results.push(await runFullAiGame(4101 + k * 23, ['zhugeliang', 'xuhuang', 'zhouyu', 'diaochan', 'guanyu'], (k + 1) % 5));
    }
    expect(results.filter((r) => r.error).map((r) => r.error)).toEqual([]);
    expect(results.every((r) => r.finished)).toBe(true);
    expect(Math.max(...results.map((r) => r.turns))).toBeLessThan(1800);
    const used = results.reduce((s, r) => s + r.used, 0);
    const asked = results.reduce((s, r) => s + r.asked, 0);
    const declined = results.reduce((s, r) => s + r.declined, 0);
    expect(used).toBeGreaterThan(0);
    expect(declined).toBe(0);
    expect(used).toBe(asked);

    let nonOptimal = 0;
    let multiDecisions = 0;
    let greedyRegretCases = 0;
    let greedyRegretTotal = 0;
    for (const r of results) {
      for (const d of r.decisions) {
        if (d.zone.length === 0) continue;
        const tricks = [...d.zone].reverse();
        const k = Math.min(tricks.length, d.cards.length);
        const pick = d.top.map((id) => d.cards.findIndex((c) => c.id === id));
        // 顶牌前 k 张必须都是本次观看的牌、互不重复、且落在对应结算序的锦囊上
        if (pick.length < k || new Set(pick).size !== pick.length || pick.some((i) => i < 0)) nonOptimal += 1;
        else {
          const got = scoreOfOrder(tricks, d.cards, pick.slice(0, k));
          const opt = bruteOptimum(tricks, d.cards);
          if (got !== opt) nonOptimal += 1;
          if (tricks.length >= 2) {
            multiDecisions += 1;
            const greedy = scoreOfOrder(tricks, d.cards, greedyPicks(tricks, d.cards));
            if (opt > greedy) {
              greedyRegretCases += 1;
              greedyRegretTotal += opt - greedy;
            }
          }
        }
      }
    }
    expect(nonOptimal).toBe(0);

    const ownJudgments = results.flatMap((r) => r.outcomes.filter((o) => o.fromDecision));
    const ownLightning = ownJudgments.filter((o) => o.trick === 'lightning');
    const ownLightningHits = ownLightning.filter((o) => !o.good);
    const ownIndulgence = ownJudgments.filter((o) => o.trick === 'indulgence');
    const ownSupply = ownJudgments.filter((o) => o.trick === 'supply_shortage');
    const multiJudgments = ownJudgments.filter((o) => o.zone.length >= 2);
    // 主断言：自有闪电在 AI 自己观星后 0 命中（不再自伤）
    expect(ownLightningHits).toEqual([]);
    expect(ownLightning.length).toBeGreaterThan(0);
    expect(multiDecisions).toBeGreaterThan(0); // 自然样本覆盖到多自有延时决策
    // 观测记录（报告用）
    naturalStats.five = {
      games: results.length,
      finished: results.filter((r) => r.finished).length,
      turns: results.map((r) => r.turns),
      asked, declined, used,
      topLen: results.reduce((acc, r) => { for (const [k2, v] of Object.entries(r.topLen)) acc[k2] = (acc[k2] ?? 0) + v; return acc; }, {} as Record<string, number>),
      bottomLen: results.reduce((acc, r) => { for (const [k2, v] of Object.entries(r.bottomLen)) acc[k2] = (acc[k2] ?? 0) + v; return acc; }, {} as Record<string, number>),
      decisionsWithOwn: results.flatMap((r) => r.decisions).filter((d) => d.zone.length > 0).length,
      multiDecisions, greedyRegretCases, greedyRegretTotal, nonOptimal,
      ownJudgments: ownJudgments.length, multiJudgments: multiJudgments.length,
      ownLightning: ownLightning.length, ownLightningHits: ownLightningHits.length,
      ownIndulgencePass: ownIndulgence.filter((o) => o.good).length, ownIndulgenceFail: ownIndulgence.filter((o) => !o.good).length,
      ownSupplyPass: ownSupply.filter((o) => o.good).length, ownSupplyFail: ownSupply.filter((o) => !o.good).length,
      ownJudgmentsByZone: ownJudgments.reduce((acc, o) => { const key = `${o.zone.join('+')}|${o.trick}|${o.good}`; acc[key] = (acc[key] ?? 0) + 1; return acc; }, {} as Record<string, number>),
      multiDecisionDetails: results.flatMap((r) => r.decisions).filter((d) => d.zone.length >= 2).map((d) => ({ zone: d.zone, cards: d.cards.map((c) => `${c.objectName}:${c.suit}${c.number}`), top: d.top.map((id) => { const c = d.cards.find((x) => x.id === id); return `${c?.objectName}:${c?.suit}${c?.number}`; }) })),
    };
  }, 180000);

  it('1v1 全AI 12局（诸葛亮/关羽）：全终局无异常；自有闪电自伤0；1v1 置底换牌仍生效且保留正向置顶两张；自有延时决策均全局最优', async () => {
    const results: GameResult[] = [];
    for (let k = 0; k < 12; k += 1) results.push(await runFullAiGame(4301 + k * 13, ['zhugeliang', 'guanyu'], k % 2));
    expect(results.filter((r) => r.error).map((r) => r.error)).toEqual([]);
    expect(results.every((r) => r.finished)).toBe(true);
    expect(Math.max(...results.map((r) => r.turns))).toBeLessThan(1800);
    const used = results.reduce((s, r) => s + r.used, 0);
    expect(used).toBeGreaterThan(0);
    expect(results.reduce((s, r) => s + r.declined, 0)).toBe(0);
    const topLen: Record<string, number> = {};
    const bottomLen: Record<string, number> = {};
    for (const r of results) {
      for (const [k, v] of Object.entries(r.topLen)) topLen[k] = (topLen[k] ?? 0) + v;
      for (const [k, v] of Object.entries(r.bottomLen)) bottomLen[k] = (bottomLen[k] ?? 0) + v;
    }
    // 1v1 X=2 恒看 2 张；GX-02：仍有正向置顶 2 张，也有非空置底换未知牌
    expect(Object.keys(topLen).sort()).toEqual(['0', '1', '2']);
    expect(topLen['2'] ?? 0).toBeGreaterThan(0);
    expect((bottomLen['1'] ?? 0) + (bottomLen['2'] ?? 0)).toBeGreaterThan(0);

    let nonOptimal = 0;
    let multiDecisions = 0;
    for (const r of results) {
      for (const d of r.decisions) {
        if (d.zone.length === 0) continue;
        const tricks = [...d.zone].reverse();
        const k = Math.min(tricks.length, d.cards.length);
        const pick = d.top.map((id) => d.cards.findIndex((c) => c.id === id));
        if (pick.length < k || new Set(pick).size !== pick.length || pick.some((i) => i < 0)) nonOptimal += 1;
        else if (scoreOfOrder(tricks, d.cards, pick.slice(0, k)) !== bruteOptimum(tricks, d.cards)) nonOptimal += 1;
        if (tricks.length >= 2) multiDecisions += 1;
      }
    }
    expect(nonOptimal).toBe(0);
    const ownJudgments = results.flatMap((r) => r.outcomes.filter((o) => o.fromDecision));
    const ownLightning = ownJudgments.filter((o) => o.trick === 'lightning');
    expect(ownLightning.filter((o) => !o.good)).toEqual([]);
    expect(ownLightning.length).toBeGreaterThan(0);
    naturalStats.oneVsOne = {
      games: results.length,
      finished: results.filter((r) => r.finished).length,
      turns: results.map((r) => r.turns),
      used, topLen, bottomLen, multiDecisions, nonOptimal,
      ownJudgments: ownJudgments.length,
      ownLightning: ownLightning.length, ownLightningHits: ownLightning.filter((o) => !o.good).length,
      ownJudgmentsByZone: ownJudgments.reduce((acc, o) => { const key = `${o.zone.join('+')}|${o.trick}|${o.good}`; acc[key] = (acc[key] ?? 0) + 1; return acc; }, {} as Record<string, number>),
      decisions: results.flatMap((r) => r.decisions).filter((d) => d.zone.length > 0).map((d) => ({ zone: d.zone, cards: d.cards.map((c) => `${c.objectName}:${c.suit}${c.number}`), top: d.top.map((id) => { const c = d.cards.find((x) => x.id === id); return `${c?.objectName}:${c?.suit}${c?.number}`; }), bottom: d.bottom.map((id) => { const c = d.cards.find((x) => x.id === id); return `${c?.objectName}:${c?.suit}${c?.number}`; }) })),
    };
  }, 180000);
});
