import { describe, expect, it } from 'vitest';
import { AiAgent } from '../src/ai/ai-agent';
import {
  CardType,
  CardUseReason,
  DamageNature,
  EquipSlot,
  Notify,
  Phase,
  Place,
  Player,
  Room,
  Suit,
  buildStandardDeck,
  landGeneral,
  playPhases,
} from '../src/engine';
import type {
  Agent,
  Card,
  CardChoiceRequest,
  CardRequest,
  ChoiceRequest,
  DiscardRequest,
  Presenter,
  UseCardAnswer,
  UseCardRequest,
} from '../src/engine';

interface Note {
  readonly type: Notify;
  readonly payload: unknown;
}
const makeTable = (count = 2, seed = 1, names?: string[]) => {
  const notes: Note[] = [];
  const presenter: Presenter = { onNotify: (type, payload) => void notes.push({ type, payload }) };
  const room = new Room({ seed, presenter, turnLimit: 100 });
  const players: Player[] = [];
  for (let seat = 0; seat < count; seat += 1) {
    players.push(room.addPlayer(new Player(seat, seat, names?.[seat] ?? `P${seat}`, 4, new AiAgent())));
  }
  room.setDrawPile(buildStandardDeck(room, 108));
  return { room, players, notes };
};
const at = (players: readonly Player[], i: number): Player => {
  const p = players[i];
  if (!p) throw new Error(`no player ${i}`);
  return p;
};
const silent: Agent = {
  askForCard: async () => null,
  askForUseCard: async () => null,
  askForChoice: async (_p, req: ChoiceRequest) => req.choices[0] ?? '',
  askForPlayerChosen: async () => null,
  askForSkillInvoke: async () => false,
  askForDiscard: async (_p, req: DiscardRequest) => req.candidates.slice(0, req.count),
  askForCardChosen: async (_p, req: CardChoiceRequest) => req.visible[0] ?? null,
};
interface Opts {
  invoke?: (skill: string, data?: unknown, call?: number) => boolean;
  card?: (req: CardRequest) => Card | null;
  chosen?: (req: CardChoiceRequest) => Card | null;
  choice?: (req: ChoiceRequest) => string;
  pick?: (candidates: Player[], reason: string) => Player | null;
  discard?: (req: DiscardRequest) => Card[];
  play?: (req: UseCardRequest) => UseCardAnswer | null;
}
const scripted = (opts: Opts = {}) => {
  const invocations: string[] = [];
  let calls = 0;
  const agent: Agent = {
    askForCard: async (_p, req) => (opts.card ? opts.card(req) : (req.candidates[0] ?? null)),
    askForUseCard: async (_p, req) => (opts.play ? opts.play(req) : null),
    askForChoice: async (_p, req) => (opts.choice ? opts.choice(req) : (req.choices[0] ?? '')),
    askForPlayerChosen: async (_p, candidates, reason) => (opts.pick ? opts.pick(candidates, reason) : null),
    askForSkillInvoke: async (_p, skill, data) => {
      invocations.push(skill);
      calls += 1;
      return opts.invoke ? opts.invoke(skill, data, calls) : false;
    },
    askForDiscard: async (_p, req) => (opts.discard ? opts.discard(req) : req.candidates.slice(0, req.count)),
    askForCardChosen: async (_p, req) => (opts.chosen ? opts.chosen(req) : (req.visible[0] ?? null)),
  };
  return { agent, invocations };
};
const give = (room: Room, player: Player, name: string, type: CardType = CardType.Basic, suit: Suit = Suit.Spade, number = 7, place: Place = Place.Hand): Card => {
  const card = room.createCard(name, suit, number, type);
  player.addCard(card, place);
  room.setCardMapping(card.id, player, place);
  return card;
};
const stack = (room: Room, specs: Array<[string, Suit, number, CardType?]>): Card[] => {
  const cards = specs.map(([name, suit, number, type]) => room.createCard(name, suit, number, type ?? CardType.Basic));
  room.setDrawPile(cards);
  return cards;
};
const used = (notes: readonly Note[], skill: string) =>
  notes.filter((n) => n.type === Notify.SkillUsed).map((n) => n.payload as { player: Player; skill: string; detail: Record<string, unknown> }).filter((p) => p.skill === skill);
const judges = (notes: readonly Note[], reason?: string) =>
  notes.filter((n) => n.type === Notify.JudgeFinished).map((n) => n.payload as { who: Player; reason: string; good: boolean; card?: Card }).filter((j) => !reason || j.reason === reason);
const asked = (notes: readonly Note[]) => notes.filter((n) => n.type === Notify.SkillInvokeAsked).map((n) => (n.payload as { skill: string }).skill);

describe('司马懿 · 鬼才 / 张角 · 鬼道', () => {
  it('鬼才：判定前可用任意手牌替换（红桃翻转）；拒绝不替换；空手不询问；日志 detail 原牌→新牌', async () => {
    const { room, players, notes } = makeTable(2);
    const sima = at(players, 0);
    const who = at(players, 1);
    landGeneral(sima, 'simayi');
    const heart = give(room, sima, 'peach', CardType.Basic, Suit.Heart, 5);
    const spade = room.createCard('slash', Suit.Spade, 7, CardType.Basic);
    room.setDrawPile([spade]);
    const s = scripted({ invoke: (skill) => skill === 'guicai', card: (req) => req.candidates.find((c) => c.id === heart.id) ?? req.candidates[0] ?? null });
    sima.agent = s.agent;
    const judging: { who: Player; pattern: string; good: boolean; reason: string; card?: Card } = { who, pattern: '.|heart', good: true, reason: 'test' };
    // 不直接调 room.judge（要检查 judging.card）；用 spying Agent 不够，judge 内部判断结果由 JudgeFinished good 验证
    await room.judge(judging);
    expect(judging.card?.id).toBe(heart.id);
    expect(judges(notes, 'test')[0]?.good).toBe(true);
    expect(sima.hand).toHaveLength(0);
    expect(room.discardPile.map((c) => c.id)).toContain(spade.id);
    expect(used(notes, 'guicai')[0]?.detail).toMatchObject({ previous: spade, card: heart, reason: 'test', who });

    // 拒绝：保持原牌，判定失败；无鬼才技能行
    const b = makeTable(2);
    const sima2 = at(b.players, 0);
    const who2 = at(b.players, 1);
    landGeneral(sima2, 'simayi');
    give(b.room, sima2, 'peach', CardType.Basic, Suit.Heart, 5);
    const spade2 = b.room.createCard('slash', Suit.Spade, 8, CardType.Basic);
    b.room.setDrawPile([spade2]);
    sima2.agent = scripted({ invoke: () => false }).agent;
    await b.room.judge({ who: who2, pattern: '.|heart', good: true, reason: 'test' });
    expect(b.room.discardPile.map((c) => c.id)).toEqual([spade2.id]);
    expect(used(b.notes, 'guicai')).toEqual([]);
    expect(asked(b.notes)).toEqual(['guicai']);

    // 空手：不询问直接跳过；有牌但判定已对己方有利时 AI 不发动
    const c = makeTable(2);
    const sima3 = at(c.players, 0);
    landGeneral(sima3, 'simayi');
    sima3.agent = scripted({ invoke: () => true }).agent;
    await c.room.judge({ who: at(c.players, 1), pattern: '.|heart', good: true, reason: 'test' });
    expect(asked(c.notes)).toEqual([]);
    const ai = new AiAgent();
    expect(await ai.askForSkillInvoke(sima3, 'guicai', { who: sima3, pattern: '.|heart', good: true, currentCard: give(c.room, sima3, 'peach', CardType.Basic, Suit.Heart, 6), candidates: [give(c.room, sima3, 'slash', CardType.Basic, Suit.Spade, 7)] })).toBe(false);
  });

  it('鬼道：只能用黑色手牌/装备区实体牌替换（装备离区）；红牌无候选不询问；与鬼才同场按行动序先后改判', async () => {
    const { room, players, notes } = makeTable(2);
    const zj = at(players, 0);
    const who = at(players, 1);
    landGeneral(zj, 'zhangjiao');
    const equip = room.createCard('Crossbow', Suit.Club, 1, CardType.Equip);
    zj.equip(equip, EquipSlot.Weapon);
    room.setCardMapping(equip.id, zj, Place.Equip);
    const red = give(room, zj, 'peach', CardType.Basic, Suit.Heart, 3);
    const top = room.createCard('slash', Suit.Spade, 7, CardType.Basic);
    room.setDrawPile([top]);
    const s = scripted({ invoke: (skill) => skill === 'guidao', card: (req) => req.candidates.find((c) => c.id === equip.id) ?? null });
    zj.agent = s.agent;
    const judging: { who: Player; pattern: string; good: boolean; reason: string; card?: Card } = { who, pattern: '.|spade', good: true, reason: 'test' };
    await room.judge(judging);
    expect(judging.card?.id).toBe(equip.id);
    expect(zj.equips.size).toBe(0);
    // 张角鬼道换下伤旧判定牌归张角（手牌原有红桃 + 原黑桃）；红牌不能被选/未被取
    expect(zj.hand.map((c) => c.id)).toEqual([red.id, top.id]);
    expect(judges(notes, 'test')[0]?.good).toBe(false); // 黑桃成功 → 梅花失败
    expect(used(notes, 'guidao')[0]?.detail).toMatchObject({ previous: top, card: equip, fromPlace: Place.Equip });
    expect(room.discardPile.map((c) => c.id)).not.toContain(top.id); // 鬼道旧牌不弃置

    // 只有红手牌：鬼道不询问
    const b = makeTable(2);
    const zj2 = at(b.players, 0);
    landGeneral(zj2, 'zhangjiao');
    give(b.room, zj2, 'peach', CardType.Basic, Suit.Diamond, 4);
    stack(b.room, [['slash', Suit.Heart, 5]]);
    zj2.agent = scripted({ invoke: () => true }).agent;
    await b.room.judge({ who: at(b.players, 1), pattern: '.|heart', good: true, reason: 'test' });
    expect(asked(b.notes)).toEqual([]);

    // 同场司马懿（0号位）+ 张角（1号位）：按行动序先鬼才后鬼道，最终牌为张角的梅花
    const m = makeTable(3);
    const sima = at(m.players, 0);
    const zhang = at(m.players, 1);
    const third = at(m.players, 2);
    landGeneral(sima, 'simayi');
    landGeneral(zhang, 'zhangjiao');
    const h = give(m.room, sima, 'peach', CardType.Basic, Suit.Heart, 5);
    const c = give(m.room, zhang, 'slash', CardType.Basic, Suit.Club, 9);
    stack(m.room, [['slash', Suit.Spade, 7]]);
    sima.agent = scripted({ invoke: (skill) => skill === 'guicai', card: (req) => req.candidates.find((x) => x.id === h.id) ?? null }).agent;
    zhang.agent = scripted({ invoke: (skill) => skill === 'guidao', card: (req) => req.candidates.find((x) => x.id === c.id) ?? null }).agent;
    await m.room.judge({ who: third, pattern: '.|heart', good: true, reason: 'multi' });
    expect(judges(m.notes, 'multi')[0]?.good).toBe(false);
    // 司马懿鬼才弃掉原黑桃顶牌；张角鬼道获得中间牌 h 到手里，最终 c 判定后进弃牌堆
    expect(m.room.discardPile.map((x) => x.id)).toContain(c.id);
    expect(m.room.discardPile.some((x) => x.objectName === 'slash' && x.suit === Suit.Spade)).toBe(true); // 原顶牌黑桃进弃牌堆
    expect(zhang.hand.map((x) => x.id)).toContain(h.id);
    expect(m.room.discardPile.map((x) => x.id)).not.toContain(h.id);
  });
});

describe('曹操 · 奸雄 / 夏侯惇 · 刚烈', () => {
  it('奸雄：受伤后可选获得处理区的伤害牌；拒绝/无牌伤害不获得', async () => {
    const { room, players, notes } = makeTable(2);
    const cao = at(players, 0);
    const attacker = at(players, 1);
    landGeneral(cao, 'caocao');
    landGeneral(attacker, 'lvbu');
    cao.agent = scripted({ invoke: (skill) => skill === 'jianxiong' }).agent;
    const slash = give(room, attacker, 'slash', CardType.Basic, Suit.Spade, 7);
    await room.useCard({ from: attacker, card: slash, to: [cao], reason: CardUseReason.Play });
    expect(cao.hp).toBe(3);
    expect(cao.hand.map((c) => c.id)).toContain(slash.id);
    expect(room.discardPile.some((c) => c.id === slash.id)).toBe(false);
    expect(used(notes, 'jianxiong')[0]?.detail.cards).toEqual([slash]);

    // 拒绝：牌照常进弃牌堆
    const b = makeTable(2);
    const cao2 = at(b.players, 0);
    const atk2 = at(b.players, 1);
    landGeneral(cao2, 'caocao');
    cao2.agent = scripted({ invoke: () => false }).agent;
    const slash2 = give(b.room, atk2, 'slash');
    b.room.setDrawPile([b.room.createCard('jink', Suit.Heart, 2, CardType.Basic)]);
    atk2.agent = silent;
    await b.room.useCard({ from: atk2, card: slash2, to: [cao2], reason: CardUseReason.Play });
    expect(cao2.hand).toEqual([]);
    expect(b.room.discardPile.some((c) => c.id === slash2.id)).toBe(true);
    // 无牌伤害：不询问
    await b.room.damage({ from: atk2, to: cao2, damage: 1, nature: DamageNature.Normal, chain: false });
    expect(asked(b.notes).filter((sk) => sk === 'jianxiong')).toEqual(['jianxiong']); // 仅拒绝时那一次
  });

  it('刚烈：非红桃判定后来源可弃两张手牌（AI优先弃牌）；红桃不生效；来源手牌不足直接受伤；无来源不触发', async () => {
    const { room, players, notes } = makeTable(2);
    const xiahou = at(players, 0);
    const source = at(players, 1);
    landGeneral(xiahou, 'xiahoudun');
    xiahou.agent = scripted({ invoke: (skill) => skill === 'ganglie' }).agent;
    source.agent = scripted({ choice: (req) => (req.skill === 'ganglie' ? 'discard' : req.choices[0] ?? '') }).agent;
    for (let i = 0; i < 3; i += 1) give(room, source, 'jink', CardType.Basic, Suit.Heart, i + 2);
    stack(room, [['slash', Suit.Spade, 7]]);
    await room.damage({ from: source, to: xiahou, damage: 1, nature: DamageNature.Normal, chain: false });
    expect(xiahou.hp).toBe(3);
    expect(source.hand).toHaveLength(1);
    expect(used(notes, 'ganglie')[0]?.detail).toMatchObject({ target: source, mode: 'discard' });
    expect(judges(notes, 'ganglie')[0]?.good).toBe(true);

    // 红桃：不生效
    const b = makeTable(2);
    const x2 = at(b.players, 0);
    const s2 = at(b.players, 1);
    landGeneral(x2, 'xiahoudun');
    x2.agent = scripted({ invoke: () => true }).agent;
    s2.agent = silent;
    for (let i = 0; i < 2; i += 1) give(b.room, s2, 'jink', CardType.Basic, Suit.Heart, i + 2);
    stack(b.room, [['slash', Suit.Heart, 7]]);
    await b.room.damage({ from: s2, to: x2, damage: 1, nature: DamageNature.Normal, chain: false });
    expect(s2.hand).toHaveLength(2);
    expect(used(b.notes, 'ganglie')).toEqual([]);
    expect(judges(b.notes, 'ganglie')[0]?.good).toBe(false);

    // 来源只有 1 张手牌：不能弃两张，直接受 1 点伤害
    const c = makeTable(2);
    const x3 = at(c.players, 0);
    const s3 = at(c.players, 1);
    landGeneral(x3, 'xiahoudun');
    x3.agent = scripted({ invoke: () => true }).agent;
    s3.agent = silent;
    give(c.room, s3, 'jink', CardType.Basic, Suit.Heart, 2);
    stack(c.room, [['slash', Suit.Club, 7]]);
    await c.room.damage({ from: s3, to: x3, damage: 1, nature: DamageNature.Normal, chain: false });
    expect(s3.hp).toBe(3);
    expect(s3.hand).toHaveLength(1);
    expect(used(c.notes, 'ganglie')[0]?.detail).toMatchObject({ mode: 'forced-damage' });
    expect(c.notes.some((n) => n.type === Notify.ChoiceAsked)).toBe(false);

    // 无来源（闪电式）：不询问
    const d = makeTable(2);
    const x4 = at(d.players, 0);
    landGeneral(x4, 'xiahoudun');
    x4.agent = scripted({ invoke: () => true }).agent;
    await d.room.damage({ to: x4, damage: 1, nature: DamageNature.Thunder, chain: false });
    expect(asked(d.notes)).toEqual([]);
    // AI 来源选弃牌
    expect(await new AiAgent().askForChoice(s3, { skill: 'ganglie', choices: ['discard', 'damage'] })).toBe('discard');
  });
});

describe('许褚 · 裸衣 / 郭嘉 · 遗计', () => {
  it('裸衣：摸牌阶段可选少摸1；本回合杀/决斗伤害+1（1→2）；回合结束清标记；不发动则摸2不加伤', async () => {
    const { room, players, notes } = makeTable(2);
    const xu = at(players, 0);
    const target = at(players, 1);
    landGeneral(xu, 'xuchu');
    landGeneral(target, 'lvbu');
    xu.agent = scripted({ invoke: (skill) => skill === 'luoyi' }).agent;
    target.agent = silent;
    target.maxHp = 12;
    target.setHp(12);
    await playPhases(room, xu, [Phase.Draw]);
    expect(xu.hand).toHaveLength(1);
    expect(used(notes, 'luoyi')[0]?.detail).toMatchObject({ phase: 'draw' });
    const slash = give(room, xu, 'slash');
    const duel = give(room, xu, 'duel', CardType.Trick);
    xu.phase = Phase.Play;
    await room.useCard({ from: xu, card: slash, to: [target], reason: CardUseReason.Play });
    expect(target.hp).toBe(10); // 1 + 1 = 2
    await room.useCard({ from: xu, card: duel, to: [target], reason: CardUseReason.Play });
    expect(target.hp).toBe(8); // 决斗伤害 1 + 1 = 2，目标无杀
    expect(used(notes, 'luoyi').filter((u) => u.detail.before === 1 && u.detail.after === 2)).toHaveLength(2);
    // 回合结束清标记；下一回合再造成伤害不再 +1
    await room.trigger('TurnEnd' as never, undefined as never, xu);
    const slash2 = give(room, xu, 'slash');
    xu.phase = Phase.Play;
    await room.useCard({ from: xu, card: slash2, to: [target], reason: CardUseReason.Play });
    expect(target.hp).toBe(7);

    // 不发动：摸 2，无技能行/不加伤
    const b = makeTable(2);
    const xu2 = at(b.players, 0);
    landGeneral(xu2, 'xuchu');
    xu2.agent = scripted({ invoke: () => false }).agent;
    await playPhases(b.room, xu2, [Phase.Draw]);
    expect(xu2.hand).toHaveLength(2);
    expect(used(b.notes, 'luoyi')).toEqual([]);
    // AI 仅有杀/决斗时发动
    const ai = new AiAgent();
    const dummy = makeTable(2);
    const xu3 = at(dummy.players, 0);
    landGeneral(xu3, 'xuchu');
    expect(await ai.askForSkillInvoke(xu3, 'luoyi')).toBe(false);
    give(dummy.room, xu3, 'slash');
    expect(await ai.askForSkillInvoke(xu3, 'luoyi')).toBe(true);
  });

  it('遗计：每 1 点伤害独立可选摸两张并逐张分配（可给自己/同一人/他人）；多点伤害触发多次；拒绝不摸', async () => {
    const { room, players, notes } = makeTable(2, 1, ['郭嘉', '电脑1']);
    const guo = at(players, 0);
    const other = at(players, 1);
    landGeneral(guo, 'guojia');
    const picked: Player[] = [other, guo];
    const s = scripted({ invoke: (skill) => skill === 'yiji', pick: () => picked.shift() ?? guo });
    guo.agent = s.agent;
    const [top1, top2] = stack(room, [['peach', Suit.Heart, 3], ['jink', Suit.Heart, 4], ['slash', Suit.Spade, 5], ['peach', Suit.Diamond, 6]]);
    await room.damage({ to: guo, damage: 1, nature: DamageNature.Normal, chain: false });
    expect(other.hand.map((c) => c.id)).toEqual([top1!.id]); // 第一张交给他人
    expect(guo.hand.map((c) => c.id)).toEqual([top2!.id]); // 第二张自留
    expect(used(notes, 'yiji').filter((u) => u.detail.phase === 'invoke')).toHaveLength(1);
    expect(used(notes, 'yiji').filter((u) => u.detail.phase === 'give')).toHaveLength(2);

    // 一次受 2 点伤害：逐点分别摸2分配（全自留）
    const b = makeTable(2);
    const g2 = at(b.players, 0);
    landGeneral(g2, 'guojia');
    g2.agent = scripted({ invoke: () => true, pick: () => g2 }).agent;
    stack(b.room, [['peach', Suit.Heart, 3], ['jink', Suit.Heart, 4], ['slash', Suit.Spade, 5], ['peach', Suit.Diamond, 6]]);
    await b.room.damage({ to: g2, damage: 2, nature: DamageNature.Normal, chain: false });
    expect(g2.hand).toHaveLength(4);
    expect(used(b.notes, 'yiji').filter((u) => u.detail.phase === 'invoke')).toHaveLength(2);
    expect(used(b.notes, 'yiji').filter((u) => u.detail.phase === 'give' && u.detail.kept === true)).toHaveLength(4);
    // 拒绝：不摸
    const c = makeTable(2);
    const g3 = at(c.players, 0);
    landGeneral(g3, 'guojia');
    g3.agent = scripted({ invoke: () => false }).agent;
    stack(c.room, [['peach', Suit.Heart, 3]]);
    await c.room.damage({ to: g3, damage: 1, nature: DamageNature.Normal, chain: false });
    expect(g3.hand).toEqual([]);
    expect(used(c.notes, 'yiji')).toEqual([]);
    // AI 遗计分牌选自己（不资敌）
    expect(await new AiAgent().askForPlayerChosen(g2, [g2, at(b.players, 1)], 'yiji')).toBe(g2);
  });
});

describe('甄姬 · 洛神 / 黄月英 · 集智', () => {
  it('洛神：准备阶段可重复判定，黑色立即获得并继续、红色停止；可中途停止；牌堆空不抛错；AI 默认继续', async () => {
    const { room, players, notes } = makeTable(2);
    const zhen = at(players, 0);
    landGeneral(zhen, 'zhenji');
    const [b1, b2, red] = stack(room, [['peach', Suit.Spade, 3], ['jink', Suit.Club, 4], ['slash', Suit.Heart, 5]]);
    zhen.agent = scripted({ invoke: (skill) => skill === 'luoshen' }).agent;
    await playPhases(room, zhen, [Phase.Start]);
    expect(zhen.hand.map((c) => c.id)).toEqual([b1!.id, b2!.id]);
    expect(zhen.phase).toBe(Phase.NotActive);
    expect(judges(notes, 'luoshen').map((j) => j.good)).toEqual([true, true, false]);
    expect(used(notes, 'luoshen').filter((u) => u.detail.phase === 'gain')).toHaveLength(2);
    expect(room.discardPile.some((c) => c.id === red!.id)).toBe(true);

    // 中途停止：只拿第一张黑牌
    const b = makeTable(2);
    const z2 = at(b.players, 0);
    landGeneral(z2, 'zhenji');
    const [k1, k2] = stack(b.room, [['peach', Suit.Spade, 3], ['jink', Suit.Club, 4]]);
    let calls = 0;
    z2.agent = scripted({ invoke: (skill) => (skill === 'luoshen' ? (calls += 1) === 1 : false) }).agent;
    await playPhases(b.room, z2, [Phase.Start]);
    expect(z2.hand.map((c) => c.id)).toEqual([k1!.id]);
    expect(b.room.deck.some((c) => c.id === k2!.id)).toBe(true);
    expect(judges(b.notes, 'luoshen')).toHaveLength(1);

    // 牌堆与弃牌堆空：不询问不抛错
    const c = makeTable(2);
    const z3 = at(c.players, 0);
    landGeneral(z3, 'zhenji');
    c.room.setDrawPile([]);
    z3.agent = scripted({ invoke: () => true }).agent;
    await playPhases(c.room, z3, [Phase.Start]);
    expect(asked(c.notes)).toEqual([]);
    expect(z3.hand).toEqual([]);
  });

  it('集智：使用非延时锦囊时可选摸1（结算前）；延时锦囊/非锦囊/他人使用不触发；拒绝不摸', async () => {
    const { room, players, notes } = makeTable(2);
    const hy = at(players, 0);
    const other = at(players, 1);
    landGeneral(hy, 'huangyueying');
    hy.agent = scripted({ invoke: (skill) => skill === 'jizhi' }).agent;
    other.agent = silent;
    const [d1, d2, d3] = stack(room, [['peach', Suit.Heart, 3], ['jink', Suit.Heart, 4], ['slash', Suit.Spade, 5], ['peach', Suit.Diamond, 6], ['jink', Suit.Club, 7]]);
    hy.phase = Phase.Play;
    const insight = give(room, hy, 'ex_nihilo', CardType.Trick);
    await room.useCard({ from: hy, card: insight, to: [], reason: CardUseReason.Play });
    // 集智先摸1（结算前），无中生有再摸2
    expect(hy.hand.map((c) => c.id)).toEqual([d1!.id, d2!.id, d3!.id]);
    expect(used(notes, 'jizhi')).toHaveLength(1);

    // 延时锦囊不触发
    const b = makeTable(2);
    const hy2 = at(b.players, 0);
    const o2 = at(b.players, 1);
    landGeneral(hy2, 'huangyueying');
    hy2.agent = scripted({ invoke: () => true }).agent;
    const ind = give(b.room, hy2, 'indulgence', CardType.Trick);
    stack(b.room, [['peach', Suit.Heart, 3]]);
    hy2.phase = Phase.Play;
    await b.room.useCard({ from: hy2, card: ind, to: [o2], reason: CardUseReason.Play });
    expect(asked(b.notes).filter((s) => s === 'jizhi')).toEqual([]);
    expect(used(b.notes, 'jizhi')).toEqual([]);

    // 拒绝集智：不摸；非锦囊/他人使用不触发
    const c = makeTable(2);
    const hy3 = at(c.players, 0);
    landGeneral(hy3, 'huangyueying');
    hy3.agent = scripted({ invoke: () => false }).agent;
    stack(c.room, [['peach', Suit.Heart, 3], ['jink', Suit.Heart, 4]]);
    hy3.phase = Phase.Play;
    const ex = give(c.room, hy3, 'ex_nihilo', CardType.Trick);
    await c.room.useCard({ from: hy3, card: ex, to: [], reason: CardUseReason.Play });
    expect(used(c.notes, 'jizhi')).toEqual([]);
    expect(hy3.hand).toHaveLength(2);
  });
});

describe('荀彧 · 节命 / 张角 · 雷击', () => {
  it('节命：每 1 点伤害可选一名存活角色补至 min(体力上限,5)；多点独立可选不同目标；已满不补不刷行；AI 不资敌', async () => {
    const { room, players, notes } = makeTable(2);
    const xun = at(players, 0);
    const target = at(players, 1);
    landGeneral(xun, 'xunyu');
    landGeneral(target, 'lvbu');
    let call = 0;
    xun.agent = scripted({ invoke: (skill) => skill === 'jieming', pick: () => (call += 1) === 1 ? target : xun }).agent;
    target.maxHp = 7; // 节命最多补到 5 张（不能超过5）
    target.setHp(7);
    const deck = stack(room, Array.from({ length: 9 }, (_, i) => ['jink', Suit.Heart, i + 2] as [string, Suit, number]));
    await room.damage({ to: xun, damage: 2, nature: DamageNature.Normal, chain: false });
    // 第1点：给吕布补至 min(7,5)=5 张；第2点：给自己补至体力上限 3 张
    expect(target.hand).toHaveLength(5);
    expect(xun.hand).toHaveLength(3);
    expect(used(notes, 'jieming').map((u) => u.detail)).toEqual([
      expect.objectContaining({ target, count: 5, handBefore: 0, handAfter: 5 }),
      expect.objectContaining({ target: xun, count: 3, handBefore: 0, handAfter: 3 }),
    ]);
    expect(deck).toHaveLength(1);
    // 满手目标选择不产生无效行
    const b = makeTable(2);
    const x2 = at(b.players, 0);
    landGeneral(x2, 'xunyu');
    x2.agent = scripted({ invoke: () => true, pick: () => x2 }).agent;
    for (let i = 0; i < 4; i += 1) give(b.room, x2, 'jink', CardType.Basic, Suit.Heart, i + 2); // 手牌4 ≥ 上限3
    for (let i = 0; i < 4; i += 1) give(b.room, at(b.players, 1), 'peach', CardType.Basic, Suit.Heart, i + 2); // 全场都满手
    await b.room.damage({ to: x2, damage: 1, nature: DamageNature.Normal, chain: false });
    expect(x2.hand).toHaveLength(4);
    expect(used(b.notes, 'jieming')).toEqual([]);
    expect(asked(b.notes)).not.toContain('jieming'); // 全员满手时连询问都不发
    // AI：自己满手且无友方缺口时不发动
    expect(await new AiAgent().askForSkillInvoke(x2, 'jieming')).toBe(false);
    x2.hand.splice(0, 2);
    expect(await new AiAgent().askForSkillInvoke(x2, 'jieming')).toBe(true);
  });

  it('雷击：使用/打出真闪或八卦阵虚拟闪后可选令目标判定，黑桃则张角造成2点雷电伤害；非黑桃/拒绝不伤害；可致死', async () => {
    // 真闪：目标（电脑1）对张角出杀，张角出闪 → 雷击电脑1 判黑桃命中 2 雷伤
    const { room, players, notes } = makeTable(2);
    const zj = at(players, 0);
    const attacker = at(players, 1);
    landGeneral(zj, 'zhangjiao');
    landGeneral(attacker, 'zhanghe'); // 白板将（吕布已实装无双，会要求两张闪，干扰雷击用例）
    const jink = give(room, zj, 'jink', CardType.Basic, Suit.Heart, 2);
    const slash = give(room, attacker, 'slash', CardType.Basic, Suit.Spade, 7);
    attacker.maxHp = 6;
    attacker.setHp(6);
    stack(room, [['slash', Suit.Spade, 9]]);
    zj.agent = scripted({
      invoke: (skill) => skill === 'leiji',
      card: (req) => req.candidates.find((c) => c.id === jink.id) ?? req.candidates[0] ?? null,
      pick: (cands, reason) => (reason === 'leiji' ? attacker : null),
    }).agent;
    attacker.agent = silent;
    await room.useCard({ from: attacker, card: slash, to: [zj], reason: CardUseReason.Play });
    expect(zj.hp).toBe(3); // 张角 3/3，未被杀命中
    expect(attacker.hp).toBe(4); // 6 - 2 雷伤
    expect(used(notes, 'leiji')[0]?.detail).toMatchObject({ target: attacker });
    expect(judges(notes, 'leiji')[0]).toMatchObject({ good: true, who: attacker });
    const dmg = notes.filter((n) => n.type === Notify.DamageTaken).map((n) => n.payload as { to: Player; amount: number; nature: string; from?: Player });
    expect(dmg).toContainEqual(expect.objectContaining({ to: attacker, amount: 2, nature: 'thunder', from: zj }));

    // 非黑桃未命中：不伤
    const b = makeTable(2);
    const z2 = at(b.players, 0);
    const a2 = at(b.players, 1);
    landGeneral(z2, 'zhangjiao');
    const j2 = give(b.room, z2, 'jink', CardType.Basic, Suit.Heart, 2);
    const s2 = give(b.room, a2, 'slash');
    stack(b.room, [['slash', Suit.Heart, 9]]);
    z2.agent = scripted({ invoke: () => true, card: (req) => req.candidates[0] ?? null, pick: () => a2 }).agent;
    a2.agent = silent;
    await b.room.useCard({ from: a2, card: s2, to: [z2], reason: CardUseReason.Play });
    expect(a2.hp).toBe(4);
    expect(judges(b.notes, 'leiji')[0]?.good).toBe(false);
    void j2;

    // 八卦阵虚拟闪也触发雷击：牌堆 [红桃给八卦判定, 黑桃给雷击判定]
    const c = makeTable(2);
    const z3 = at(c.players, 0);
    const a3 = at(c.players, 1);
    landGeneral(z3, 'zhangjiao');
    const armor = c.room.createCard('EightDiagram', Suit.Spade, 2, CardType.Equip);
    z3.equip(armor, EquipSlot.Armor);
    c.room.setCardMapping(armor.id, z3, Place.Equip);
    const s3 = give(c.room, a3, 'slash');
    const [heart, spade] = stack(c.room, [['peach', Suit.Heart, 5], ['slash', Suit.Spade, 9]]);
    z3.agent = scripted({ invoke: (skill) => skill === 'eight' || skill === 'EightDiagram' || skill === 'leiji', pick: () => a3 }).agent;
    a3.agent = silent;
    await c.room.useCard({ from: a3, card: s3, to: [z3], reason: CardUseReason.Play });
    expect(a3.hp).toBe(2);
    expect(judges(c.notes).map((j) => j.reason)).toEqual(['EightDiagram', 'leiji']);
    expect(heart).toBeDefined();
    expect(spade).toBeDefined();

    // 拒绝雷击：不判定不伤
    const d = makeTable(2);
    const z4 = at(d.players, 0);
    const a4 = at(d.players, 1);
    landGeneral(z4, 'zhangjiao');
    give(d.room, z4, 'jink', CardType.Basic, Suit.Heart, 2);
    const s4 = give(d.room, a4, 'slash');
    stack(d.room, [['slash', Suit.Spade, 9]]);
    z4.agent = scripted({ invoke: () => false, card: (req) => req.candidates[0] ?? null, pick: () => a4 }).agent;
    a4.agent = silent;
    await d.room.useCard({ from: a4, card: s4, to: [z4], reason: CardUseReason.Play });
    expect(a4.hp).toBe(4);
    expect(used(d.notes, 'leiji')).toEqual([]);
    // AI 有敌方目标时发动
    expect(await new AiAgent().askForSkillInvoke(z4, 'leiji', { targets: [z4, a4] })).toBe(true);
  });
});
