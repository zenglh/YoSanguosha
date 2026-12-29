import { describe, expect, it } from 'vitest';
import { AiAgent } from '../src/ai/ai-agent';
import {
  CardType, CardUseReason, EquipSlot, Notify, Phase, Place, Player, Role, Room, Suit,
  buildStandardDeck, landGeneral, playPhases, startSession,
} from '../src/engine';
import type { Agent, Card, CardChoiceRequest, CardRequest, ChoiceRequest, DiscardRequest, Presenter } from '../src/engine';

interface Note { readonly type: Notify; readonly payload: unknown }
function table(count = 2, seed = 9) {
  const notes: Note[] = [];
  const presenter: Presenter = { onNotify: (type, payload) => void notes.push({ type, payload }) };
  const room = new Room({ seed, presenter, turnLimit: 600 });
  const players: Player[] = [];
  for (let s = 0; s < count; s += 1) players.push(room.addPlayer(new Player(s, s, s === 0 ? 'P0' : `P${s}`, 4, new AiAgent())));
  room.setDrawPile(buildStandardDeck(room, 108));
  return { room, players, notes };
}
const at = (ps: readonly Player[], i: number): Player => {
  const p = ps[i];
  if (!p) throw new Error(`no player ${i}`);
  return p;
};
const silent: Agent = {
  askForCard: async () => null, askForUseCard: async () => null,
  askForChoice: async (_p, req: ChoiceRequest) => req.choices[0] ?? '', askForPlayerChosen: async () => null,
  askForSkillInvoke: async () => false, askForDiscard: async (_p, req: DiscardRequest) => req.candidates.slice(0, req.count),
  askForCardChosen: async (_p, req: CardChoiceRequest) => req.visible[0] ?? null,
};
interface Opts {
  invoke?: (skill: string, data?: unknown) => boolean;
  choice?: (req: ChoiceRequest) => string;
  pick?: (candidates: Player[], reason: string) => Player | null;
  cards?: (req: CardRequest) => Card | null;
  discard?: (req: DiscardRequest) => Card[];
  players?: (candidates: Player[], opts: { min: number; max: number; reason: string }) => Player[] | null;
}
const scripted = (opts: Opts = {}) => {
  const invoked: string[] = []; const choices: ChoiceRequest[] = [];
  const agent: Agent = {
    ...silent,
    askForCard: async (_p, req) => (opts.cards ? opts.cards(req) : (req.candidates[0] ?? null)),
    askForChoice: async (_p, req) => { choices.push(req); return opts.choice ? opts.choice(req) : (req.choices[0] ?? ''); },
    askForPlayerChosen: async (_p, candidates, reason) => (opts.pick ? opts.pick(candidates, reason) : null),
    askForSkillInvoke: async (_p, skill, data) => { invoked.push(skill); return opts.invoke ? opts.invoke(skill, data) : false; },
    askForDiscard: async (_p, req) => (opts.discard ? opts.discard(req) : req.candidates.slice(0, req.count)),
    ...(opts.players ? { askForPlayersChosen: async (_p, candidates, o) => opts.players!(candidates, o) } : {}),
  };
  return { agent, invoked, choices };
};
const give = (room: Room, p: Player, name: string, suit: Suit = Suit.Heart, n = 7, type: CardType = CardType.Basic, place: Place = Place.Hand): Card => {
  const c = room.createCard(name, suit, n, type); p.addCard(c, place); room.setCardMapping(c.id, p, place); return c;
};
const wear = (room: Room, p: Player, name: string, slot: EquipSlot, suit: Suit = Suit.Club, n = 1): Card => {
  const c = room.createCard(name, suit, n, CardType.Equip); p.equip(c, slot); room.setCardMapping(c.id, p, Place.Equip); return c;
};
const stack = (room: Room, specs: Array<[string, Suit, number, CardType?]>) => {
  const cards = specs.map(([name, suit, n, type]) => room.createCard(name, suit, n, type ?? CardType.Basic));
  room.setDrawPile(cards);
  return [...cards];
};
const used = (notes: readonly Note[], skill: string) =>
  notes.filter((n) => n.type === Notify.SkillUsed).map((n) => n.payload as { player: Player; skill: string; detail: Record<string, unknown> }).filter((p) => p.skill === skill);
const skipped = (notes: readonly Note[]) => notes.filter((n) => n.type === Notify.PhaseSkipped).map((n) => (n.payload as { phase: string }).phase);

describe('张辽 · 突袭', () => {
  it('摸牌阶段可放弃摸牌选 1–2 名有手牌角色各随机暗抽一张；随机确定性；取消回退正常摸2', async () => {
    const a = table(3, 11);
    const zl = at(a.players, 0); const p1 = at(a.players, 1); const p2 = at(a.players, 2);
    landGeneral(zl, 'zhangliao');
    const c11 = give(a.room, p1, 'peach', Suit.Heart, 3); const c12 = give(a.room, p1, 'jink', Suit.Diamond, 4); const c13 = give(a.room, p1, 'slash', Suit.Spade, 5);
    const c21 = give(a.room, p2, 'peach', Suit.Club, 6); const c22 = give(a.room, p2, 'jink', Suit.Spade, 7);
    const seen: number[][] = [];
    const s = scripted({ invoke: (skill) => skill === 'tuxi', players: (cands, opts) => { seen.push(cands.map((c) => c.seat)); expect(opts).toMatchObject({ min: 1, max: 2, reason: 'tuxi' }); return [p1, p2]; } });
    zl.agent = s.agent;
    await playPhases(a.room, zl, [Phase.Draw]);
    expect(seen).toEqual([[1, 2]]); // 不含自己
    expect(zl.hand).toHaveLength(2); // 放弃摸牌，只获得两张
    expect(p1.hand).toHaveLength(2); expect(p2.hand).toHaveLength(1);
    expect([c11.id, c12.id, c13.id, c21.id, c22.id]).toEqual(expect.arrayContaining(zl.hand.map((c) => c.id)));
    expect(zl.hand.every((c) => c.id >= 0)).toBe(true);
    expect(a.notes.some((n) => n.type === Notify.CardsDrawn && (n.payload as { player?: Player }).player === zl)).toBe(false);
    expect(used(a.notes, 'tuxi')).toHaveLength(2);
    expect(used(a.notes, 'tuxi')[1]?.detail.phase).toBe('result');

    // 只选 1 名
    const b = table(3);
    const z2 = at(b.players, 0); const q1 = at(b.players, 1); const q2 = at(b.players, 2);
    landGeneral(z2, 'zhangliao'); give(b.room, q1, 'peach'); give(b.room, q1, 'jink'); give(b.room, q2, 'peach');
    z2.agent = scripted({ invoke: () => true, players: () => [q1] }).agent;
    await playPhases(b.room, z2, [Phase.Draw]);
    expect(z2.hand).toHaveLength(1); expect(q1.hand).toHaveLength(1); expect(q2.hand).toHaveLength(1);

    // 取消（null）：不发动，正常摸2，目标不变
    const c = table(3);
    const z3 = at(c.players, 0); const r1 = at(c.players, 1); give(c.room, r1, 'peach');
    landGeneral(z3, 'zhangliao');
    z3.agent = scripted({ invoke: () => true, players: () => null }).agent;
    await playPhases(c.room, z3, [Phase.Draw]);
    expect(z3.hand).toHaveLength(2); expect(r1.hand).toHaveLength(1);
    expect(used(c.notes, 'tuxi')).toEqual([]);
    expect(c.notes.some((n) => n.type === Notify.CardsDrawn && (n.payload as { player?: Player }).player === z3)).toBe(true);

    // 选 0 名 / 3 名 / 自己：引擎校验拒绝
    for (const bad of [() => [], () => [at(table(2).players, 1), at(table(2).players, 1), at(table(2).players, 1)], (cands: Player[]) => [cands[0]!, cands[0]!]] as const) {
      const d = table(3);
      const z = at(d.players, 0); const x1 = at(d.players, 1); const x2 = at(d.players, 2);
      landGeneral(z, 'zhangliao'); give(d.room, x1, 'peach'); give(d.room, x2, 'jink'); z.agent = scripted({ invoke: () => true, players: bad as never }).agent;
      await expect(playPhases(d.room, z, [Phase.Draw])).rejects.toThrow();
    }
    // 真实 AI 多选：选两名非友方手牌最多
    const e = table(4); const ai = new AiAgent(); const z4 = at(e.players, 0); const g1 = at(e.players, 1); const g2 = at(e.players, 2); const g3 = at(e.players, 3);
    landGeneral(z4, 'zhangliao');
    g1.role = Role.Lord; z4.role = Role.Rebel; // 1 主 1 反未触发 2 人规则；其余身份未知
    for (let i = 0; i < 3; i += 1) give(e.room, g1, 'jink');
    for (let i = 0; i < 2; i += 1) give(e.room, g2, 'jink');
    give(e.room, g3, 'jink');
    const aiPicked = await ai.askForPlayersChosen(z4, [g1, g2, g3], { min: 1, max: 2, reason: 'tuxi' });
    expect(aiPicked).toHaveLength(2);
  });
});

describe('夏侯渊 · 神速', () => {
  it('同一回合两项皆可发动：跳判定+摸牌、弃装备跳 PLAY，各视为使用无视距离虚拟【杀】，不占实体杀次数', async () => {
    const { room, players, notes } = table(5, 13);
    const xh = at(players, 0); const target = at(players, 2);
    landGeneral(xh, 'xiahouyuan');
    expect(xh.attackRange()).toBe(1);
    expect(xh.distanceTo(target)).toBe(2); // 无视距离仍能杀到
    const equipCard = give(room, xh, 'Crossbow', Suit.Club, 1, CardType.Equip);
    const handEquip = give(room, xh, 'EightDiagram', Suit.Spade, 2, CardType.Equip);
    const s = scripted({
      invoke: (skill, data) => skill === 'shensu' && (data as { option?: number }).option !== undefined,
      pick: (cands, reason) => (reason === 'shensu' ? target : null),
      discard: (req) => [req.candidates.find((c) => c.id === equipCard.id) ?? req.candidates[0]!],
    });
    xh.agent = s.agent; target.agent = silent;
    xh.phase = Phase.NotActive;
    await playPhases(room, xh, [Phase.Judge, Phase.Draw, Phase.Play]);
    expect(xh.hp).toBe(4);
    expect(target.hp).toBe(2); // 两刀各1点
    expect(skipped(notes)).toEqual([Phase.Judge, Phase.Draw, Phase.Play]);
    expect(notes.some((n) => n.type === Notify.CardsDrawn && (n.payload as { player?: Player }).player === xh)).toBe(false);
    expect(xh.equips.size).toBe(0);
    expect(room.discardPile.map((c) => c.id)).toContain(equipCard.id);
    expect(xh.hand.map((c) => c.id)).toContain(handEquip.id); // 手牌装备未被误弃
    expect(xh.slashCount()).toBe(0); // 非出牌阶段/视为使用不占实体次数
    const rows = used(notes, 'shensu');
    expect(rows.map((r) => r.detail.option)).toEqual([1, 2]);
    expect(rows[0]?.detail.card).toMatchObject({ objectName: 'slash', subcards: [] });
    expect((rows[0]?.detail.card as Card).id).toBeLessThan(0);
    expect(rows[1]?.detail.discarded).toMatchObject({ id: equipCard.id });
    const usedCards = notes.filter((n) => n.type === Notify.CardUsed).map((n) => n.payload as { card: Card; targets: Player[]; reason?: string });
    expect(usedCards).toHaveLength(2);
    expect(usedCards.every((u) => u.card.objectName === 'slash' && u.card.id < 0 && u.targets[0] === target && u.reason === CardUseReason.ResponseUse)).toBe(true);
    expect(xh.phase).toBe(Phase.NotActive);

    // 选项2也能弃手牌里的装备牌；选项1/2 拒绝则不跳过
    const b = table(3);
    const x2 = at(b.players, 0); const t2 = at(b.players, 2);
    landGeneral(x2, 'xiahouyuan');
    const he = give(b.room, x2, 'Crossbow', Suit.Club, 1, CardType.Equip);
    let invoked = 0;
    x2.agent = scripted({ invoke: (skill, data) => { if (skill !== 'shensu') return false; invoked += 1; return (data as { option?: number }).option === 2; }, pick: () => t2, discard: () => [he] }).agent;
    t2.agent = silent;
    await playPhases(b.room, x2, [Phase.Judge, Phase.Draw, Phase.Play]);
    expect(invoked).toBe(2); // 选项1被拒，选项2发动
    expect(skipped(b.notes)).toEqual([Phase.Play]);
    expect(x2.hand.map((c) => c.id)).not.toContain(he.id);
    expect(used(b.notes, 'shensu').map((r) => r.detail.option)).toEqual([2]);
    expect(t2.hp).toBe(3);
    expect((b.notes.filter((n) => n.type === Notify.CardsDrawn) as unknown[]).length).toBeGreaterThan(0); // 跳过 PLAY 仍摸了牌
    // AI 对低血敌人会考虑发动神速
    const ai = new AiAgent();
    const c = table(3); const x3 = at(c.players, 0); const t3 = at(c.players, 2); landGeneral(x3, 'xiahouyuan'); t3.setHp(1);
    expect(await ai.askForSkillInvoke(x3, 'shensu', { option: 1, targets: [t3] })).toBe(true);
  });
});

describe('刘禅 · 享乐', () => {
  it('杀指定刘禅时使用者弃基本牌否则无效：弃/拒/无基本/仁王盾黑杀不询问/烈弓不抢跑', async () => {
    // 弃基本：杀继续生效、造成伤害
    const a = table(2, 17);
    const liu = at(a.players, 0); const atk = at(a.players, 1);
    landGeneral(liu, 'liushan');
    const slash = give(a.room, atk, 'slash', Suit.Club, 8);
    const basics = give(a.room, atk, 'peach', Suit.Heart, 3);
    const s = scripted({ choice: (req) => (req.skill === 'xiangle' ? 'discard' : (req.choices[0] ?? '')), discard: () => [basics] });
    atk.agent = s.agent; liu.agent = silent; atk.phase = Phase.Play;
    await a.room.useCard({ from: atk, card: slash, to: [liu], reason: CardUseReason.Play });
    expect(liu.hp).toBe(liu.maxHp - 1);
    expect(atk.hand.map((c) => c.id)).not.toContain(basics.id);
    expect(used(a.notes, 'xiangle')[0]?.detail).toMatchObject({ mode: 'discard', target: atk });
    expect(a.notes.some((n) => n.type === Notify.CardsDiscarded)).toBe(true);

    // 拒绝：杀无效，不问闪不伤害，基本牌保留
    const b = table(2);
    const l2 = at(b.players, 0); const a2 = at(b.players, 1);
    landGeneral(l2, 'liushan');
    const sl2 = give(b.room, a2, 'slash', Suit.Club, 8);
    const p2 = give(b.room, a2, 'peach', Suit.Heart, 3);
    const askedCards: string[] = [];
    l2.agent = { ...silent, askForCard: async (_p, req) => { askedCards.push(req.pattern); return null; } };
    a2.agent = scripted({ choice: (req) => (req.skill === 'xiangle' ? 'giveUp' : (req.choices[0] ?? '')) }).agent;
    a2.phase = Phase.Play;
    await b.room.useCard({ from: a2, card: sl2, to: [l2], reason: CardUseReason.Play });
    expect(l2.hp).toBe(l2.maxHp);
    expect(askedCards).toEqual([]);
    expect(a2.hand.map((c) => c.id)).toContain(p2.id);
    expect(used(b.notes, 'xiangle')[0]?.detail).toMatchObject({ mode: 'nullified' });
    expect(b.notes.some((n) => n.type === Notify.DamageTaken)).toBe(false);

    // 无基本牌：不询问选择直接无效
    const c = table(2);
    const l3 = at(c.players, 0); const a3 = at(c.players, 1);
    landGeneral(l3, 'liushan');
    give(c.room, a3, 'Crossbow', Suit.Club, 1, CardType.Equip);
    const sl3 = give(c.room, a3, 'slash', Suit.Spade, 9);
    const s3 = scripted({ choice: () => 'giveUp', cards: () => null });
    a3.agent = s3.agent; l3.agent = silent; a3.phase = Phase.Play;
    await c.room.useCard({ from: a3, card: sl3, to: [l3], reason: CardUseReason.Play });
    expect(l3.hp).toBe(l3.maxHp);
    expect(s3.choices).toEqual([]); // 没有基本牌，不问二选一
    expect(used(c.notes, 'xiangle')[0]?.detail).toMatchObject({ mode: 'no-basic' });

    // 黑杀 + 仁王盾：Chibi 口径享乐在 CardEffected 先于仁王盾（SlashEffected）——先问享乐；
    // 拒绝/无基本时杀已无效，仁王盾根本不必生效（批3复验修：旧断言「仁王盾先、享乐不问」已按事实更新）
    const d = table(2);
    const l4 = at(d.players, 0); const a4 = at(d.players, 1);
    landGeneral(l4, 'liushan');
    wear(d.room, l4, 'RenwangShield', EquipSlot.Armor, Suit.Club, 2);
    give(d.room, a4, 'peach', Suit.Heart, 3);
    const sl4 = give(d.room, a4, 'slash', Suit.Spade, 8);
    const s4 = scripted({ choice: () => 'giveUp' });
    a4.agent = s4.agent; l4.agent = silent; a4.phase = Phase.Play;
    await d.room.useCard({ from: a4, card: sl4, to: [l4], reason: CardUseReason.Play });
    expect(l4.hp).toBe(l4.maxHp);
    expect(s4.choices.map((c) => c.skill)).toEqual(['xiangle']);
    expect(used(d.notes, 'xiangle')[0]?.detail.mode).toBe('nullified');
    expect(d.notes.some((n) => n.type === Notify.SkillUsed && (n.payload as { skill?: string }).skill === 'RenwangShield')).toBe(false);

    // 烈弓条件满足但被享乐先无效：不问烈弓不写烈弓发动/封锁行
    const e = table(2);
    const l5 = at(e.players, 0); const hz = at(e.players, 1);
    landGeneral(l5, 'liushan'); landGeneral(hz, 'huangzhong');
    give(e.room, l5, 'jink', Suit.Heart, 3); // 1 手牌 ≤ 攻程1 满足烈弓
    give(e.room, hz, 'peach', Suit.Heart, 4);
    const sl5 = give(e.room, hz, 'slash', Suit.Club, 8);
    const hzAgent = scripted({ invoke: (skill) => skill === 'liegong', choice: (req) => (req.skill === 'xiangle' ? 'giveUp' : (req.choices[0] ?? '')) });
    hz.agent = hzAgent.agent; l5.agent = silent; hz.phase = Phase.Play;
    await e.room.useCard({ from: hz, card: sl5, to: [l5], reason: CardUseReason.Play });
    expect(l5.hp).toBe(l5.maxHp);
    expect(hzAgent.invoked.filter((x) => x === 'liegong')).toEqual([]);
    expect(used(e.notes, 'liegong')).toEqual([]);
    expect(used(e.notes, 'xiangle')[0]?.detail.mode).toBe('nullified');
  });
});

describe('贾诩 · 完杀', () => {
  it('贾诩回合内：非濒死他人不能救、贾诩能救、濒死者能自救；非贾诩回合/贾诩阵亡不限制；不产生未出桃行', async () => {
    // 他救被禁：saver 有桃但根本不被询问，濒死者死亡；无未出桃行
    const a = table(3, 19);
    const jia = at(a.players, 0); const victim = at(a.players, 1); const saver = at(a.players, 2);
    landGeneral(jia, 'jiaxu');
    victim.setHp(1);
    const peach = give(a.room, saver, 'peach', Suit.Heart, 3);
    let rescueAsked = 0;
    saver.agent = { ...silent, askForCard: async (_p, req) => { if (req.context?.kind === 'rescue') { rescueAsked += 1; return peach; } return null; } };
    victim.agent = silent; jia.agent = silent;
    a.room.currentPlayer = jia;
    await a.room.damage({ from: jia, to: victim, damage: 1, nature: 'normal', chain: false });
    expect(victim.alive).toBe(false);
    expect(rescueAsked).toBe(0);
    expect(used(a.notes, 'wansha')).toHaveLength(1);
    const declined = a.notes.filter((n) => n.type === Notify.CardDeclined).map((n) => n.payload as { player?: Player });
    expect(declined.some((p) => p.player === saver)).toBe(false);

    // 贾诩本人可救：saver=贾诩 出桃，濒死救回后再走 Damaged
    const b = table(3);
    const j2 = at(b.players, 0); const v2 = at(b.players, 1);
    landGeneral(j2, 'jiaxu'); v2.setHp(1);
    const jp = give(b.room, j2, 'peach', Suit.Heart, 4);
    j2.agent = { ...silent, askForCard: async (_p, req) => (req.context?.kind === 'rescue' && req.candidates.some((c) => c.id === jp.id) ? jp : null) };
    b.room.currentPlayer = j2;
    await b.room.damage({ to: v2, damage: 1, nature: 'normal', chain: false });
    expect(v2.alive).toBe(true); expect(v2.hp).toBe(1); expect(j2.hand).toHaveLength(0);

    // 濒死者本人可自救：saver 位置为 victim 自己
    const c = table(3);
    const j3 = at(c.players, 0); const v3 = at(c.players, 1); const s3 = at(c.players, 2);
    landGeneral(j3, 'jiaxu'); v3.setHp(1);
    const vp = give(c.room, v3, 'peach', Suit.Heart, 5);
    give(c.room, s3, 'peach', Suit.Heart, 6);
    let s3asked = 0;
    s3.agent = { ...silent, askForCard: async (_p, req) => { if (req.context?.kind === 'rescue') { s3asked += 1; return req.candidates[0] ?? null; } return null; } };
    v3.agent = { ...silent, askForCard: async (_p, req) => (req.context?.kind === 'rescue' && req.candidates.some((x) => x.id === vp.id) ? vp : null) };
    c.room.currentPlayer = j3;
    await c.room.damage({ to: v3, damage: 1, nature: 'normal', chain: false });
    expect(v3.alive).toBe(true); expect(v3.hp).toBe(1); expect(s3asked).toBe(0);

    // 非贾诩回合：saver 可正常出桃救
    const d = table(3);
    const j4 = at(d.players, 0); const v4 = at(d.players, 1); const s4 = at(d.players, 2);
    landGeneral(j4, 'jiaxu'); v4.setHp(1);
    const sp = give(d.room, s4, 'peach', Suit.Heart, 3);
    let dAsked = 0;
    s4.agent = { ...silent, askForCard: async (_p, req) => { if (req.context?.kind === 'rescue') { dAsked += 1; return sp; } return null; } };
    d.room.currentPlayer = s4;
    await d.room.damage({ to: v4, damage: 1, nature: 'normal', chain: false });
    expect(v4.alive).toBe(true); expect(dAsked).toBeGreaterThan(0); expect(used(d.notes, 'wansha')).toEqual([]);

    // 贾诩阵亡：即使 currentPlayer 指向贾诩也不再限制
    const e = table(3);
    const j5 = at(e.players, 0); const v5 = at(e.players, 1); const s5 = at(e.players, 2);
    landGeneral(j5, 'jiaxu'); j5.alive = false; v5.setHp(1);
    const epeach = give(e.room, s5, 'peach', Suit.Heart, 3);
    let eAsked = 0;
    s5.agent = { ...silent, askForCard: async (_p, req) => { if (req.context?.kind === 'rescue') { eAsked += 1; return epeach; } return null; } };
    e.room.currentPlayer = j5;
    await e.room.damage({ to: v5, damage: 1, nature: 'normal', chain: false });
    expect(v5.alive).toBe(true); expect(eAsked).toBeGreaterThan(0); expect(used(e.notes, 'wansha')).toEqual([]);
  });
});

describe('孟获/祝融 · 祸首与巨象', () => {
  it('南蛮免疫、伤害来源改为孟获、祝融获得他人使用的南蛮；祝融自用不获得；两人同场交互正确', async () => {
    const a = table(4, 23);
    const user = at(a.players, 0); const victim = at(a.players, 1); const mh = at(a.players, 2); const zr = at(a.players, 3);
    landGeneral(mh, 'menghuo'); landGeneral(zr, 'zhurong');
    const nanman = give(a.room, user, 'savage_assault', Suit.Spade, 7, CardType.Trick);
    user.agent = silent; victim.agent = silent; mh.agent = silent; zr.agent = silent;
    user.phase = Phase.Play;
    await a.room.useCard({ from: user, card: nanman, to: [], reason: CardUseReason.Play });
    expect(victim.hp).toBe(3);
    expect(mh.hp).toBe(4); // 孟获免疫
    expect(zr.hp).toBe(4); // 祝融免疫
    const dmg = a.notes.filter((n) => n.type === Notify.DamageTaken).map((n) => n.payload as { to: Player; from?: Player });
    expect(dmg[0]).toMatchObject({ to: victim }); expect(dmg[0]?.from).toBe(mh); // 来源改孟获
    expect(used(a.notes, 'huoshou').some((u) => u.detail.mode === 'source')).toBe(true);
    expect(used(a.notes, 'huoshou').some((u) => u.detail.mode === 'immune')).toBe(true);
    expect(used(a.notes, 'juxiang').some((u) => u.detail.mode === 'immune')).toBe(true);
    expect(zr.hand.map((c) => c.id)).toContain(nanman.id); // 结算完毕巨象立即获得
    expect(used(a.notes, 'juxiang').some((u) => u.detail.card !== undefined)).toBe(true);
    expect(a.room.discardPile.map((c) => c.id)).not.toContain(nanman.id);

    // 祝融自己使用南蛮：不获得，结算后进弃牌堆；免疫者不受伤
    const b = table(3);
    const u2 = at(b.players, 0); const m2 = at(b.players, 1); const r2 = at(b.players, 2);
    landGeneral(m2, 'menghuo'); landGeneral(r2, 'zhurong');
    const own = give(b.room, r2, 'savage_assault', Suit.Club, 7, CardType.Trick);
    r2.agent = silent; m2.agent = silent; u2.agent = silent; r2.phase = Phase.Play;
    await b.room.useCard({ from: r2, card: own, to: [], reason: CardUseReason.Play });
    expect(u2.hp).toBe(3); expect(m2.hp).toBe(4);
    expect(r2.hand.map((c) => c.id)).not.toContain(own.id);
    expect(b.room.discardPile.map((c) => c.id)).toContain(own.id);
    expect(used(b.notes, 'juxiang').some((u) => u.detail.card !== undefined)).toBe(false);
    const dmg2 = b.notes.filter((n) => n.type === Notify.DamageTaken).map((n) => n.payload as { from?: Player });
    expect(dmg2[0]?.from).toBe(m2); // 祝融用南蛮伤他人，来源仍是孟获

    // 1v1 对孟获/祝融：南蛮无有效目标不可用
    const c = table(2);
    const u3 = at(c.players, 0); const m3 = at(c.players, 1);
    landGeneral(m3, 'menghuo');
    const nm = give(c.room, u3, 'savage_assault', Suit.Heart, 7, CardType.Trick); // 红色也免疫
    u3.phase = Phase.Play;
    expect(c.room.usableCardsOf(u3).some((x) => x.card.id === nm.id)).toBe(false);
    expect(c.room.isProhibited(u3, m3, nm)).toBe(true);

    // 无懈可击抵消仍结算完毕弃置 → 祝融获得
    const d = table(4);
    const u4 = at(d.players, 0); const v4 = at(d.players, 1); const m4 = at(d.players, 2); const r4 = at(d.players, 3);
    landGeneral(m4, 'menghuo'); landGeneral(r4, 'zhurong');
    const nm2 = give(d.room, u4, 'savage_assault', Suit.Spade, 7, CardType.Trick);
    const nulli = give(d.room, v4, 'nullification', Suit.Club, 12, CardType.Trick);
    u4.agent = silent; m4.agent = silent; r4.agent = silent;
    v4.agent = { ...silent, askForCard: async (_p, req) => (req.context?.kind === 'nullify' && req.candidates.some((c) => c.id === nulli.id) ? nulli : null) };
    u4.phase = Phase.Play;
    await d.room.useCard({ from: u4, card: nm2, to: [], reason: CardUseReason.Play });
    expect(v4.hp).toBe(4); // 南蛮被无懈抵消
    expect(r4.hand.map((c) => c.id)).toContain(nm2.id); // 仍进入弃牌堆并被巨象获得
  });
});

describe('孟获 · 再起', () => {
  it('已受伤摸牌阶段放弃摸牌亮X张：红桃回复并弃置、其余入手；无红桃/拒绝/满血/牌堆不足边界', async () => {
    const a = table(2, 29);
    const mh = at(a.players, 0);
    landGeneral(mh, 'menghuo');
    mh.maxHp = 4; mh.setHp(2); // 已损2
    const [h1, s1, s2] = stack(a.room, [['peach', Suit.Heart, 3], ['slash', Suit.Spade, 7], ['jink', Suit.Club, 8]]);
    mh.agent = scripted({ invoke: (skill) => skill === 'zaiqi' }).agent;
    await playPhases(a.room, mh, [Phase.Draw]);
    expect(mh.hp).toBe(3); // 1 红桃回复1
    expect(mh.hand.map((c) => c.id)).toEqual([s1!.id]); // 其余入手
    expect(a.room.discardPile.map((c) => c.id)).toContain(h1!.id);
    expect(a.room.discardPile.map((c) => c.id)).not.toContain(s1!.id);
    expect(a.room.deck.map((c) => c.id)).toEqual([s2!.id]);
    const revealed = a.notes.filter((n) => n.type === Notify.CardsRevealed).map((n) => n.payload as { cards: Card[]; reason?: string });
    expect(revealed[0]?.reason).toBe('zaiqi'); expect(revealed[0]?.cards.map((c) => c.id)).toEqual([h1!.id, s1!.id]);
    expect(a.notes.some((n) => n.type === Notify.CardsDrawn && (n.payload as { player?: Player }).player === mh)).toBe(false);
    expect(used(a.notes, 'zaiqi').map((u) => u.detail.phase)).toEqual(['invoke', 'result']);
    expect(used(a.notes, 'zaiqi')[1]?.detail).toMatchObject({ x: 2, hearts: 1, recovered: 1, gained: 1 });

    // 无红桃：不回血，其余全入手
    const b = table(2);
    const m2 = at(b.players, 0);
    landGeneral(m2, 'menghuo'); m2.maxHp = 4; m2.setHp(2);
    const [k1, k2] = stack(b.room, [['slash', Suit.Spade, 7], ['jink', Suit.Club, 8]]);
    m2.agent = scripted({ invoke: () => true }).agent;
    await playPhases(b.room, m2, [Phase.Draw]);
    expect(m2.hp).toBe(2); expect(m2.hand.map((c) => c.id)).toEqual([k1!.id, k2!.id]);
    expect(used(b.notes, 'zaiqi')[1]?.detail).toMatchObject({ hearts: 0, recovered: 0, gained: 2 });

    // 拒绝：正常摸2，无再起行
    const c = table(2);
    const m3 = at(c.players, 0);
    landGeneral(m3, 'menghuo'); m3.maxHp = 4; m3.setHp(2);
    stack(c.room, [['peach', Suit.Heart, 3], ['slash', Suit.Spade, 7], ['jink', Suit.Club, 8]]);
    m3.agent = scripted({ invoke: () => false }).agent;
    await playPhases(c.room, m3, [Phase.Draw]);
    expect(m3.hp).toBe(2); expect(m3.hand).toHaveLength(2);
    expect(c.notes.some((n) => n.type === Notify.CardsRevealed)).toBe(false);
    expect(used(c.notes, 'zaiqi')).toEqual([]);

    // 满血：不询问、正常摸2
    const d = table(2);
    const m4 = at(d.players, 0);
    landGeneral(m4, 'menghuo'); // 4/4 满血
    m4.agent = scripted({ invoke: () => true }).agent;
    await playPhases(d.room, m4, [Phase.Draw]);
    expect(m4.hand).toHaveLength(2);
    expect(d.notes.some((n) => n.type === Notify.SkillInvokeAsked && (n.payload as { skill?: string }).skill === 'zaiqi')).toBe(false);

    // 牌堆只剩1张少于X=2：不崩，亮1张；红桃回复
    const e = table(2);
    const m5 = at(e.players, 0);
    landGeneral(m5, 'menghuo'); m5.maxHp = 4; m5.setHp(2);
    const [only] = stack(e.room, [['peach', Suit.Heart, 3]]);
    m5.agent = scripted({ invoke: () => true }).agent;
    await playPhases(e.room, m5, [Phase.Draw]);
    expect(e.notes.filter((n) => n.type === Notify.CardsRevealed).map((n) => (n.payload as { cards: Card[] }).cards.map((c) => c.id))).toEqual([[only!.id]]);
    expect(m5.hp).toBe(3); expect(m5.hand).toEqual([]);
  });
});

describe('孙坚 · 英魂', () => {
  it('X=1 直接摸1弃1；X>1 两模式（摸X弃1 / 摸1弃X）；手牌不足弃光；满血/拒绝不触发', async () => {
    // X=2 模式 dxt1：摸2弃1
    const a = table(2, 31);
    const sj = at(a.players, 0); const t = at(a.players, 1);
    landGeneral(sj, 'sunjian'); sj.maxHp = 4; sj.setHp(2);
    stack(a.room, [['peach', Suit.Heart, 3], ['jink', Suit.Diamond, 4]]);
    const s = scripted({ invoke: (skill) => skill === 'yinghun', pick: (c, reason) => (reason === 'yinghun' ? c[0] ?? null : null), choice: (req) => (req.skill === 'yinghun' ? 'dxt1' : (req.choices[0] ?? '')) });
    sj.agent = s.agent; t.agent = { ...silent, askForDiscard: async (_p, req) => req.candidates.slice(0, req.count) };
    await playPhases(a.room, sj, [Phase.Start]);
    expect(t.hand).toHaveLength(1); // 摸2弃1
    expect(s.choices[0]).toMatchObject({ skill: 'yinghun', choices: ['dxt1', 'd1tx'] });
    expect(used(a.notes, 'yinghun')[0]?.detail).toMatchObject({ target: t, x: 2, mode: 'dxt1', drawCount: 2, discardWanted: 1 });
    expect(a.notes.some((n) => n.type === Notify.CardsDiscarded)).toBe(true);

    // X=3 d1tx：摸1弃X；目标仅有1手牌→摸1后2张，不足X全弃光
    const b = table(2);
    const s2 = at(b.players, 0); const t2 = at(b.players, 1);
    landGeneral(s2, 'sunjian'); s2.maxHp = 4; s2.setHp(1); // X=3
    give(b.room, t2, 'peach', Suit.Heart, 3);
    stack(b.room, [['jink', Suit.Diamond, 4]]);
    s2.agent = scripted({ invoke: () => true, pick: () => t2, choice: (req) => (req.skill === 'yinghun' ? 'd1tx' : (req.choices[0] ?? '')) }).agent;
    t2.agent = { ...silent };
    await playPhases(b.room, s2, [Phase.Start]);
    expect(t2.hand).toHaveLength(0); // 原1 + 摸1 =2，弃 min(3,2)=2 全光
    expect(used(b.notes, 'yinghun')[0]?.detail).toMatchObject({ x: 3, mode: 'd1tx', drawCount: 1, discardWanted: 3 });
    expect(used(b.notes, 'yinghun')[1]?.detail).toMatchObject({ phase: 'result', discardCount: 2 });

    // X=1：不用选模式，直接摸1弃1
    const c = table(2);
    const s3 = at(c.players, 0); const t3 = at(c.players, 1);
    landGeneral(s3, 'sunjian'); s3.maxHp = 4; s3.setHp(3);
    stack(c.room, [['peach', Suit.Heart, 3]]);
    const sc = scripted({ invoke: () => true, pick: () => t3, choice: () => 'd1tx' });
    s3.agent = sc.agent; t3.agent = silent;
    await playPhases(c.room, s3, [Phase.Start]);
    expect(sc.choices).toEqual([]); // 未询问模式
    expect(t3.hand).toHaveLength(0); // 摸1弃1
    expect(used(c.notes, 'yinghun')[0]?.detail).toMatchObject({ x: 1, mode: 'dxt1', drawCount: 1, discardWanted: 1 });

    // 满血不询问；拒绝则目标无变化
    const d = table(2);
    const s4 = at(d.players, 0);
    landGeneral(s4, 'sunjian');
    s4.agent = scripted({ invoke: () => true }).agent;
    await playPhases(d.room, s4, [Phase.Start]);
    expect(d.notes.some((n) => n.type === Notify.SkillInvokeAsked && (n.payload as { skill?: string }).skill === 'yinghun')).toBe(false);
    const e = table(2);
    const s5 = at(e.players, 0); const t5 = at(e.players, 1);
    landGeneral(s5, 'sunjian'); s5.setHp(2);
    s5.agent = scripted({ invoke: () => false }).agent;
    await playPhases(e.room, s5, [Phase.Start]);
    expect(t5.hand).toEqual([]); expect(used(e.notes, 'yinghun')).toEqual([]);

    // AI：敌方目标选 d1tx，友方目标（主公）选 dxt1
    const ai = new AiAgent();
    expect(await ai.askForChoice(s5, { skill: 'yinghun', choices: ['dxt1', 'd1tx'], data: { target: t5 } })).toBe('d1tx');
    const f = table(3);
    const s6 = at(f.players, 0); const lord = at(f.players, 1);
    s6.role = Role.Loyalist; lord.role = Role.Lord;
    expect(await ai.askForChoice(s6, { skill: 'yinghun', choices: ['dxt1', 'd1tx'], data: { target: lord } })).toBe('dxt1');
    expect(await ai.askForPlayerChosen(s6, [lord, t5], 'yinghun')).toBe(lord);
  });
});

describe('批3固定种子全AI对局收敛', () => {
  it('2人/5人全AI 多种子跑到终局（含新技能无死锁）', async () => {
    for (const [count, seeds] of [[2, [5, 21, 37]], [5, [3, 17]]] as const) {
      for (const seed of seeds) {
        const room = new Room({ seed, presenter: { onNotify() {} }, turnLimit: 1500 });
        const ps: Player[] = [];
        for (let s = 0; s < count; s += 1) ps.push(room.addPlayer(new Player(s, s, s === 0 ? '人' : `AI${s}`, 4, new AiAgent())));
        await startSession(room, ps);
        expect(room.players.some((p) => !p.alive), `seed=${seed}`).toBe(true);
      }
    }
  }, 30000);
});
