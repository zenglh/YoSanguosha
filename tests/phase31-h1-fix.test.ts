import { describe, expect, it } from 'vitest';
import { AiAgent } from '../src/ai/ai-agent';
import {
  CardType, Notify, Phase, Player, Room, Suit, buildStandardDeck, landGeneral, playPhases,
} from '../src/engine';
import type {
  Agent, Card, CardChoiceRequest, ChoiceRequest, DiscardRequest, PlayAnswer, PlayRequest, Presenter, SelectCardsRequest, UseCardRequest,
} from '../src/engine';
import { formatLog, logEntries } from '../src/shared/log';

/** phase31 H1 复审修复：仁德暗牌三视角脱敏 + 公开负载去牌面 + 满血阈值日志；AI 制衡不弃正收益锦囊 */

interface Note { readonly type: Notify; readonly payload: unknown }
function table(count = 3, seed = 41) {
  const notes: Note[] = [];
  const presenter: Presenter = { onNotify: (type, payload) => void notes.push({ type, payload }) };
  const room = new Room({ seed, presenter, turnLimit: 1600 });
  const players: Player[] = [];
  for (let s = 0; s < count; s += 1) players.push(room.addPlayer(new Player(s, s, s === 0 ? 'P0' : `P${s}`, 4, ai())));
  room.setDrawPile(buildStandardDeck(room, 108));
  return { room, players, notes };
}
const silent: Agent = {
  askForCard: async () => null, askForUseCard: async () => null, askForChoice: async (_p, r: ChoiceRequest) => r.choices[0] ?? '',
  askForPlayerChosen: async () => null, askForSkillInvoke: async () => false,
  askForDiscard: async (_p, r: DiscardRequest) => r.candidates.slice(0, r.count),
  askForCardChosen: async (_p, r: CardChoiceRequest) => r.visible[0] ?? null,
};
function ai(): Agent { return { ...silent }; }
const at = (ps: readonly Player[], i: number): Player => { const p = ps[i]; if (!p) throw new Error('no player'); return p; };
const give = (room: Room, p: Player, name: string, suit: Suit, n: number, type: CardType = CardType.Basic): Card => {
  const c = room.createCard(name, suit, n, type); p.addCard(c, 'hand' as never); room.setCardMapping(c.id, p, 'hand' as never); return c;
};
interface NotePayload { player: Player; skill: string; detail: Record<string, unknown>; cards?: Card[]; from?: Player; givenAfter?: number; source?: string; card?: Card }
const notesOf = (notes: readonly Note[], type: Notify): NotePayload[] => notes.filter((n) => n.type === type).map((n) => n.payload as NotePayload);

describe('H1 仁德暗牌与日志', () => {
  it('真实给两张：公开 SkillUsed 不带 cards/牌名；给方与受赠者见牌名，第三方只见张数与累计；满血未回复写明', async () => {
    const a = table(3, 901);
    const lb = at(a.players, 0); const p1 = at(a.players, 1); const p2 = at(a.players, 2);
    landGeneral(lb, 'liubei'); lb.setHp(lb.maxHp); // 满血达到阈值：不实际回复
    const s1 = give(a.room, lb, 'slash', Suit.Spade, 7);
    const s2 = give(a.room, lb, 'jink', Suit.Diamond, 4);
    give(a.room, lb, 'peach', Suit.Heart, 3); // 留着不给
    let done = 0;
    const reqs: SelectCardsRequest[] = []; const picks: string[] = [];
    const agent: Agent = {
      ...silent,
      askForPlayAction: async (_p: Player, req: PlayRequest): Promise<PlayAnswer | null> => {
        if (done === 0 && req.activeSkills.some((o) => o.skill === 'rende')) { done += 1; return { skill: 'rende' }; }
        return null;
      },
      askForCards: async (_p: Player, req: SelectCardsRequest) => { reqs.push(req); return [s1, s2]; },
      askForPlayerChosen: async (_p: Player, _c: Player[], reason: string) => { picks.push(reason); return p1; },
      askForUseCard: async (_p: Player, _r: UseCardRequest) => null,
    };
    lb.agent = agent; p1.agent = silent; p2.agent = silent;
    await playPhases(a.room, lb, [Phase.Play]);
    expect(reqs).toHaveLength(1); expect(picks).toEqual(['rende']);
    expect(p1.hand.map((c) => c.id).sort()).toEqual([s1.id, s2.id].sort());
    expect(lb.hp).toBe(lb.maxHp);
    // 公开 SkillUsed 负载：只含非敏感事实
    const rows = notesOf(a.notes, Notify.SkillUsed).filter((p) => p.skill === 'rende');
    expect(rows).toHaveLength(1);
    expect(rows[0]!.detail).toMatchObject({ target: p1, count: 2, givenBefore: 0, givenAfter: 2, thresholdReached: true, recovered: 0 });
    expect(rows[0]!.detail).not.toHaveProperty('cards');
    expect(rows[0]!.detail).not.toHaveProperty('healed');
    for (const key of Object.keys(rows[0]!.detail)) expect(['target', 'count', 'givenBefore', 'givenAfter', 'thresholdReached', 'recovered']).toContain(key);
    const skillJson = JSON.stringify({ ...rows[0]!.detail, target: rows[0]!.detail.target === p1 ? 'P1' : 'other' });
    expect(skillJson).not.toMatch(/slash|jink|【杀】|【闪】|♠|♦/);
    // 三视角日志
    const textFor = (viewer: Player) => formatLog(a.notes.flatMap((n) => logEntries(n.type, n.payload, { human: viewer })));
    const asGiver = textFor(lb); const asRecipient = textFor(p1); const asThird = textFor(p2);
    for (const text of [asGiver, asRecipient]) {
      expect(text).toContain('P0 发动【仁德】，将手牌【杀】♠7、【闪】♦4交给 P1（本阶段累计给出 2 张）');
      expect(text).toContain('累计首次达到 2 张');
      expect(text).toContain('体力已满，未实际回复体力');
    }
    expect(asThird).toContain('P0 将 2 张手牌交给 P1（本阶段累计给出 2 张）');
    expect(asThird).toContain('累计首次达到 2 张');
    expect(asThird).toContain('体力已满，未实际回复体力');
    for (const leaked of ['【杀】', '【闪】', '♠7', '♦4', '【桃】', 'slash', 'jink', 'peach']) {
      expect(asThird).not.toContain(leaked);
    }
    expect(asThird).not.toMatch(/undefined|NaN|\[object/);
    // CardsObtained 内部载荷仍带完整牌面（供多视角脱敏），并带公开累计数
    const obtained = notesOf(a.notes, Notify.CardsObtained).filter((p) => p.skill === 'rende');
    expect(obtained).toHaveLength(1);
    expect(obtained[0]!.cards?.map((c) => c.id)).toEqual([s1.id, s2.id]);
    expect(obtained[0]!.givenAfter).toBe(2);
  });

  it('受伤时阈值达成回复 1 点：公开负载 recovered=1，日志写回复 1 点体力；未达阈值不产生第二条重复获得行', async () => {
    const a = table(3, 903);
    const lb = at(a.players, 0); const p1 = at(a.players, 1); const p2 = at(a.players, 2);
    landGeneral(lb, 'liubei'); lb.setHp(2);
    const c1 = give(a.room, lb, 'slash', Suit.Spade, 7);
    const c2 = give(a.room, lb, 'dismantlement', Suit.Club, 3, CardType.Trick);
    const c3 = give(a.room, lb, 'peach', Suit.Heart, 3);
    let inv = 0;
    lb.agent = {
      ...silent,
      askForPlayAction: async (_p: Player, req: PlayRequest): Promise<PlayAnswer | null> => {
        if (inv < 2 && req.activeSkills.some((o) => o.skill === 'rende')) { inv += 1; return { skill: 'rende' }; }
        return null;
      },
      askForCards: async () => (inv === 1 ? [c1, c2] : [c3]),
      askForPlayerChosen: async () => (inv === 1 ? p1 : p2),
    };
    p1.agent = silent; p2.agent = silent;
    await playPhases(a.room, lb, [Phase.Play]);
    expect(lb.hp).toBe(3);
    const rows = notesOf(a.notes, Notify.SkillUsed).filter((p) => p.skill === 'rende');
    expect(rows.map((r) => [r.detail.givenBefore, r.detail.givenAfter, r.detail.thresholdReached, r.detail.recovered])).toEqual([
      [0, 2, true, 1], [2, 3, false, 0],
    ]);
    for (const r of rows) expect(r.detail).not.toHaveProperty('cards');
    const heals = notesOf(a.notes, Notify.HpRecovered).filter((p) => p.source === 'rende');
    expect(heals).toHaveLength(1);
    const text = formatLog(a.notes.flatMap((n) => logEntries(n.type, n.payload, { human: lb })));
    expect(text).toContain('P0 的【仁德】累计首次达到 2 张，回复 1 点体力');
    // 受赠者 p2 视角：自己收到的 c3【桃】♥3 见牌名；未参与的第一笔给 P1 只见张数（不含♠7/♣3）
    const asP2 = formatLog(a.notes.flatMap((n) => logEntries(n.type, n.payload, { human: p2 })));
    expect(asP2).toContain('P0 发动【仁德】，将手牌【桃】♥3交给 P2（本阶段累计给出 3 张）');
    expect(asP2).toContain('P0 将 2 张手牌交给 P1（本阶段累计给出 2 张）');
    expect(asP2).not.toContain('【杀】♠7'); expect(asP2).not.toContain('【过河拆桥】♣3');
    expect(asP2).toContain('累计首次达到 2 张'); // 阈值结算行是公开事实（不含牌名）
    // p1 只是第二次给牌（给 P2）的第三方：同样只见张数，不见 c3 牌名；但能看到自己收到那次（更早）的牌名
    const asP1 = formatLog(a.notes.flatMap((n) => logEntries(n.type, n.payload, { human: p1 })));
    expect(asP1).toContain('P0 将 1 张手牌交给 P2（本阶段累计给出 3 张）');
    expect(asP1).not.toContain('【桃】♥3');
    expect(asP1).toContain('P0 发动【仁德】，将手牌【杀】♠7、【过河拆桥】♣3交给 P1（本阶段累计给出 2 张）');
  });
});

describe('H1-02 AI 制衡不把正收益锦囊当垃圾', () => {
  it('手牌【无中生有】+【桃】：AI 不发动制衡；askForCards 对这类手牌返回 null', async () => {
    const a = table(2, 911);
    const sq = at(a.players, 0); const other = at(a.players, 1);
    landGeneral(sq, 'sunquan'); landGeneral(other, 'lvbu');
    sq.phase = Phase.Play; a.room.currentPlayer = sq; sq.agent = silent; other.agent = silent;
    const ex = give(a.room, sq, 'ex_nihilo', Suit.Heart, 7, CardType.Trick);
    const peach = give(a.room, sq, 'peach', Suit.Heart, 3);
    const aiAgent = new AiAgent();
    const options = a.room.activeSkillsOf(sq);
    expect(options.map((o) => o.skill)).toEqual(['zhiheng']);
    const answer = await aiAgent.askForPlayAction(sq, { candidates: a.room.usableCardsOf(sq), activeSkills: options });
    expect(answer).not.toBeNull();
    expect(answer && 'skill' in answer).toBe(false); // 不选制衡
    if (answer && !('skill' in answer)) expect(answer.card.objectName).toBe('ex_nihilo');
    const picked = await aiAgent.askForCards(sq, { reason: 'zhiheng', candidates: [ex, peach], min: 0, max: 2 });
    expect(picked).toBeNull();
    expect(sq.hand.map((c) => c.id).sort()).toEqual([ex.id, peach.id].sort());
  });

  it('只有【闪电】这类真低价值牌才制衡并按价值选牌；五谷/桃园/顺手/无中/桃/闪/装备都保留', async () => {
    const a = table(2, 913);
    const sq = at(a.players, 0); const other = at(a.players, 1);
    landGeneral(sq, 'sunquan'); landGeneral(other, 'lvbu');
    sq.phase = Phase.Play; a.room.currentPlayer = sq; sq.agent = silent; other.agent = silent;
    const lightning = give(a.room, sq, 'lightning', Suit.Spade, 1, CardType.Trick);
    const peach = give(a.room, sq, 'peach', Suit.Heart, 3);
    const aiAgent = new AiAgent();
    const options = a.room.activeSkillsOf(sq);
    const answer = await aiAgent.askForPlayAction(sq, { candidates: a.room.usableCardsOf(sq), activeSkills: options });
    expect(answer).toEqual({ skill: 'zhiheng' });
    const picked = await aiAgent.askForCards(sq, { reason: 'zhiheng', candidates: [peach, lightning], min: 0, max: 2 });
    expect(picked?.map((c) => c.id)).toEqual([lightning.id]);
    // 其余正收益锦囊/闪/装备均不作为垃圾
    const hand = [give(a.room, sq, 'amazing_grace', Suit.Heart, 3, CardType.Trick), give(a.room, sq, 'god_salvation', Suit.Heart, 1, CardType.Trick), give(a.room, sq, 'snatch', Suit.Spade, 3, CardType.Trick), give(a.room, sq, 'dismantlement', Suit.Spade, 3, CardType.Trick), give(a.room, sq, 'jink', Suit.Diamond, 2), give(a.room, sq, 'Crossbow', Suit.Club, 1, CardType.Equip)];
    expect(await aiAgent.askForCards(sq, { reason: 'zhiheng', candidates: [...hand, lightning], min: 0, max: hand.length + 1 })).toEqual([lightning]);
  });

  it('AI 真实出牌循环：制衡只弃闪电，无中先正常使用摸牌（不丢强牌）', async () => {
    const a = table(2, 915);
    const sq = at(a.players, 0); const other = at(a.players, 1);
    landGeneral(sq, 'sunquan'); landGeneral(other, 'lvbu');
    // 可控牌堆顶：无中摸两张牌
    const d1 = a.room.createCard('jink', Suit.Diamond, 2, CardType.Basic);
    const d2 = a.room.createCard('slash', Suit.Club, 8, CardType.Basic);
    a.room.setDrawPile([d1, d2]);
    sq.phase = Phase.Play; a.room.currentPlayer = sq; other.agent = silent;
    const ex = give(a.room, sq, 'ex_nihilo', Suit.Heart, 7, CardType.Trick);
    const peach = give(a.room, sq, 'peach', Suit.Heart, 3);
    const lightning = give(a.room, sq, 'lightning', Suit.Spade, 1, CardType.Trick);
    sq.agent = new AiAgent();
    await playPhases(a.room, sq, [Phase.Play]);
    // AI 先用制衡只弃闪电（净得分 3.5 > 无中 2），摸 1 张；随后正常使用【无中生有】摸 2 张并出杀。
    const discardedByZhiheng = notesOf(a.notes, Notify.CardsDiscarded).filter((p) => p.skill === 'zhiheng');
    expect(discardedByZhiheng).toHaveLength(1);
    expect(discardedByZhiheng[0]!.cards!.map((c) => c.id)).toEqual([lightning.id]);
    expect(discardedByZhiheng[0]!.cards!.every((c) => ['lightning'].includes(c.objectName))).toBe(true);
    const usedEx = notesOf(a.notes, Notify.CardUsed).some((p) => p.card?.objectName === 'ex_nihilo');
    expect(usedEx).toBe(true); // 无中从未被当垃圾弃掉，而是正常使用摸牌
    expect(sq.hand.some((c) => c.id === peach.id)).toBe(true); // 桃保留
    const zhihengDetail = notesOf(a.notes, Notify.SkillUsed).find((p) => p.skill === 'zhiheng');
    expect(zhihengDetail?.detail).toMatchObject({ count: 1 }); // 只弃 1 张（闪电），不是无中/桃
    expect(notesOf(a.notes, Notify.CardsDrawn).filter((p) => p.player === sq).map((p) => p.cards!.length)).toEqual([1, 2]);
    expect(a.room.discardPile.map((c) => c.id)).toContain(ex.id); // 无中是正常结算后进弃牌堆，不是被制衡弃掉
  });
});

