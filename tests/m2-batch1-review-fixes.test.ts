import { describe, expect, it } from 'vitest';
import { AiAgent } from '../src/ai/ai-agent';
import {
  CardType,
  CardUseReason,
  EquipSlot,
  Notify,
  Phase,
  Place,
  Player,
  Role,
  Room,
  Suit,
  buildStandardDeck,
  canSelectTarget,
  landGeneral,
} from '../src/engine';
import type { Agent, Card, CardChoiceRequest, CardRequest, ChoiceRequest, DiscardRequest, Presenter, UseCardAnswer, UseCardRequest } from '../src/engine';

function table(count = 2, seed = 3) {
  const notes: { type: Notify; payload: unknown }[] = [];
  const presenter: Presenter = { onNotify: (type, payload) => void notes.push({ type, payload }) };
  const room = new Room({ seed, presenter, turnLimit: 500 });
  const players: Player[] = [];
  for (let seat = 0; seat < count; seat += 1) {
    players.push(room.addPlayer(new Player(seat, seat, seat === 0 ? '你' : `电脑${seat}`, 4, new AiAgent())));
  }
  room.setDrawPile(buildStandardDeck(room, 108));
  return { room, players, notes };
}
const at = (ps: readonly Player[], i: number): Player => {
  const p = ps[i];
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
  invoke?: (skill: string, data?: unknown) => boolean;
  choice?: (req: ChoiceRequest) => string;
  card?: (req: CardRequest) => Card | null;
  discard?: (req: DiscardRequest) => Card[];
  chosen?: (req: CardChoiceRequest) => Card | null;
  play?: (req: UseCardRequest) => UseCardAnswer | null;
}
const scripted = (opts: Opts = {}) => {
  const invoked: string[] = [];
  const agent: Agent = {
    askForCard: async (_p, req) => (opts.card ? opts.card(req) : (req.candidates[0] ?? null)),
    askForUseCard: async (_p, req) => (opts.play ? opts.play(req) : null),
    askForChoice: async (_p, req) => (opts.choice ? opts.choice(req) : (req.choices[0] ?? '')),
    askForPlayerChosen: async () => null,
    askForSkillInvoke: async (_p, skill, data) => {
      invoked.push(skill);
      return opts.invoke ? opts.invoke(skill, data) : false;
    },
    askForDiscard: async (_p, req) => (opts.discard ? opts.discard(req) : req.candidates.slice(0, req.count)),
    askForCardChosen: async (_p, req) => (opts.chosen ? opts.chosen(req) : (req.visible[0] ?? null)),
  };
  return { agent, invoked };
};
const give = (room: Room, p: Player, name: string, suit: Suit = Suit.Heart, number = 7, type: CardType = CardType.Basic, place: Place = Place.Hand): Card => {
  const card = room.createCard(name, suit, number, type);
  p.addCard(card, place);
  room.setCardMapping(card.id, p, place);
  return card;
};
const wear = (room: Room, p: Player, name: string, slot: EquipSlot, suit: Suit = Suit.Club, number = 1): Card => {
  const card = room.createCard(name, suit, number, CardType.Equip);
  p.equip(card, slot);
  room.setCardMapping(card.id, p, Place.Equip);
  return card;
};
const used = (notes: readonly { type: Notify; payload: unknown }[], skill: string) =>
  notes.filter((n) => n.type === Notify.SkillUsed).map((n) => n.payload as { skill: string; player: Player; detail: Record<string, unknown> }).filter((p) => p.skill === skill);

describe('复验修复1：烈弓改到 SlashProceeding（防具/无效之后、求闪之前）现算', () => {
  it('雌雄双股剑弃1后手牌4→3不满足不再发动，目标正常出闪；3→2满足则发动封闪', async () => {
    // 4→3：黄忠 hp4 攻程2（雌雄双股剑），目标4手牌（含闪+桃），雌雄弃1后3（3<4 且 3>2）→ 不问烈弓，可闪
    const a = table(2);
    const hz = at(a.players, 0);
    const t = at(a.players, 1);
    landGeneral(hz, 'huangzhong');
    landGeneral(t, 'lvbu');
    hz.gender = 'male';
    t.gender = 'female';
    wear(a.room, hz, 'DoubleSword', EquipSlot.Weapon, Suit.Spade, 2);
    expect(hz.attackRange()).toBe(2);
    const hzAgent = scripted({ invoke: (skill) => skill === 'liegong' });
    hz.agent = hzAgent.agent;
    const tAgent: Agent = {
      ...silent,
      askForChoice: async (_p, req) => (req.skill === 'DoubleSword' ? 'discard' : (req.choices[0] ?? '')),
      askForDiscard: async (_p, req) => req.candidates.filter((c) => c.objectName !== 'jink').slice(0, req.count),
      askForCard: async (_p, req) => req.candidates.find((c) => c.objectName === 'jink') ?? null,
    };
    t.agent = tAgent;
    for (let i = 0; i < 3; i += 1) give(a.room, t, 'peach', Suit.Heart, i + 2);
    const jink = give(a.room, t, 'jink', Suit.Heart, 10);
    const slash = give(a.room, hz, 'slash', Suit.Club, 7);
    hz.phase = Phase.Play;
    await a.room.useCard({ from: hz, card: slash, to: [t], reason: CardUseReason.Play });
    expect(hzAgent.invoked.filter((x) => x === 'liegong')).toEqual([]);
    expect(used(a.notes, 'liegong')).toEqual([]);
    expect(t.hp).toBe(4);
    expect(t.hand.some((c) => c.id === jink.id)).toBe(false); // 正常出闪

    // 3→2：目标3手牌（闪+2桃），雌雄弃1后2 ≤ 攻程2 → 烈弓发动封闪
    const b = table(2);
    const hz2 = at(b.players, 0);
    const t2 = at(b.players, 1);
    landGeneral(hz2, 'huangzhong');
    hz2.gender = 'male';
    t2.gender = 'female';
    wear(b.room, hz2, 'DoubleSword', EquipSlot.Weapon, Suit.Spade, 2);
    const hzAgent2 = scripted({ invoke: (skill) => skill === 'liegong' });
    hz2.agent = hzAgent2.agent;
    t2.agent = {
      ...silent,
      askForChoice: async (_p, req) => (req.skill === 'DoubleSword' ? 'discard' : (req.choices[0] ?? '')),
      askForDiscard: async (_p, req) => req.candidates.filter((c) => c.objectName !== 'jink').slice(0, req.count),
      askForCard: async () => null,
    };
    for (let i = 0; i < 2; i += 1) give(b.room, t2, 'peach', Suit.Heart, i + 2);
    const j2 = give(b.room, t2, 'jink', Suit.Heart, 10);
    const s2 = give(b.room, hz2, 'slash', Suit.Club, 7);
    hz2.phase = Phase.Play;
    await b.room.useCard({ from: hz2, card: s2, to: [t2], reason: CardUseReason.Play });
    expect(hzAgent2.invoked.filter((x) => x === 'liegong')).toHaveLength(1);
    expect(used(b.notes, 'liegong')[0]?.detail).toMatchObject({ handCount: 2, hp: 4, attackRange: 2, byHandLteRange: true, byHandGteHp: false });
    expect(used(b.notes, 'liegong').some((u) => u.detail.skipped === true)).toBe(true);
    expect(t2.hp).toBe(3);
    expect(t2.hand.map((c) => c.id)).toContain(j2.id); // 被封锁，闪仍在手里
  });

  it('黑色【杀】被仁王盾无效：不询问烈弓、不写发动日志；普通黄忠杀无防具仍按新时点发动', async () => {
    const a = table(2);
    const hz = at(a.players, 0);
    const t = at(a.players, 1);
    landGeneral(hz, 'huangzhong');
    landGeneral(t, 'lvbu');
    wear(a.room, t, 'RenwangShield', EquipSlot.Armor, Suit.Club, 2);
    give(a.room, t, 'peach', Suit.Heart, 3);
    const hzAgent = scripted({ invoke: (skill) => skill === 'liegong' });
    hz.agent = hzAgent.agent;
    const blackSlash = give(a.room, hz, 'slash', Suit.Spade, 7);
    hz.phase = Phase.Play;
    await a.room.useCard({ from: hz, card: blackSlash, to: [t], reason: CardUseReason.Play });
    expect(t.hp).toBe(4);
    expect(hzAgent.invoked.filter((x) => x === 'liegong')).toEqual([]);
    expect(used(a.notes, 'liegong')).toEqual([]);
    expect(a.notes.some((n) => n.type === Notify.SkillInvokeAsked && (n.payload as { skill?: string }).skill === 'liegong')).toBe(false);
    // 无仁王盾的 1 手牌目标依然发动（1 ≤ 攻程1）
    const b = table(2);
    const hz2 = at(b.players, 0);
    const t2 = at(b.players, 1);
    landGeneral(hz2, 'huangzhong');
    give(b.room, t2, 'jink', Suit.Heart, 3);
    const ag = scripted({ invoke: (skill) => skill === 'liegong' });
    hz2.agent = ag.agent;
    t2.agent = silent;
    const s2 = give(b.room, hz2, 'slash', Suit.Club, 8);
    hz2.phase = Phase.Play;
    await b.room.useCard({ from: hz2, card: s2, to: [t2], reason: CardUseReason.Play });
    expect(ag.invoked.filter((x) => x === 'liegong')).toHaveLength(1);
    expect(t2.hp).toBe(3);
  });
});

describe('复验修复2：帷幕下黑色借刀第一目标', () => {
  it('黑借刀：贾诩不能作第一目标（被借刀者），可作第二目标（被杀者）；红借刀第一目标允许', () => {
    const { room, players } = table(3);
    const jia = at(players, 0);
    const user = at(players, 1);
    const other = at(players, 2);
    landGeneral(jia, 'jiaxu');
    wear(room, jia, 'Crossbow', EquipSlot.Weapon, Suit.Club, 1);
    wear(room, other, 'Crossbow', EquipSlot.Weapon, Suit.Club, 1);
    jia.phase = Phase.Play;
    user.phase = Phase.Play;
    const black = give(room, user, 'collateral', Suit.Club, 12, CardType.Trick);
    const red = room.createCard('collateral', Suit.Heart, 12, CardType.Trick);
    // 第一目标：持武器的贾诩（黑借刀禁止；红借刀允许）
    expect(canSelectTarget(room, user, black, [], jia)).toBe(false);
    expect(canSelectTarget(room, user, red, [], jia)).toBe(true);
    // 第二目标：已选持武器的 other 为杀手，被杀者可指向贾诩
    expect(canSelectTarget(room, user, black, [other], jia)).toBe(true);
    // AI 候选不含以贾诩为第一目标的借刀：1v1 式只留 user+jia 时没有合法第一目标
    const { room: r2, players: p2 } = table(2);
    const jia2 = at(p2, 0);
    const user2 = at(p2, 1);
    landGeneral(jia2, 'jiaxu');
    wear(r2, jia2, 'Crossbow', EquipSlot.Weapon, Suit.Club, 1);
    user2.phase = Phase.Play;
    give(r2, user2, 'collateral', Suit.Club, 12, CardType.Trick);
    expect(r2.usableCardsOf(user2).some((c) => c.card.objectName === 'collateral')).toBe(false);
  });
});

describe('复验修复3：黑色 AOE 无有效目标不入候选/AI 不选；有他人时只结算未被禁者', () => {
  it('1v1 对贾诩：黑南蛮/黑万箭不进候选且真实 AI 不选；红 AOE 与贾诩自用黑 AOE 正常；三人局黑万箭只结算第三人', async () => {
    const a = table(2);
    const jia = at(a.players, 0);
    const user = at(a.players, 1);
    landGeneral(jia, 'jiaxu');
    const blackNanman = give(a.room, user, 'savage_assault', Suit.Spade, 7, CardType.Trick);
    const blackArrows = give(a.room, user, 'archery_attack', Suit.Club, 7, CardType.Trick);
    const redArrows = give(a.room, user, 'archery_attack', Suit.Heart, 7, CardType.Trick);
    user.phase = Phase.Play;
    user.agent = new AiAgent();
    const cands = a.room.usableCardsOf(user);
    expect(cands.some((c) => c.card.id === blackNanman.id)).toBe(false);
    expect(cands.some((c) => c.card.id === blackArrows.id)).toBe(false);
    expect(cands.some((c) => c.card.id === redArrows.id)).toBe(true);
    const ans = await new AiAgent().askForUseCard(user, { candidates: cands.filter((c) => c.card.id !== redArrows.id) });
    expect(ans).toBeNull();

    // 贾诩自己使用黑色南蛮：其他目标未被禁，仍可用并结算
    const b = table(2);
    const j2 = at(b.players, 0);
    const victim = at(b.players, 1);
    landGeneral(j2, 'jiaxu');
    const selfBlack = give(b.room, j2, 'savage_assault', Suit.Spade, 7, CardType.Trick);
    j2.phase = Phase.Play;
    j2.agent = silent;
    victim.agent = silent;
    expect(b.room.usableCardsOf(j2).some((c) => c.card.id === selfBlack.id)).toBe(true);
    await b.room.useCard({ from: j2, card: selfBlack, to: [], reason: CardUseReason.Play });
    expect(victim.hp).toBe(3);
    expect(j2.hp).toBe(3); // 贾诩未受伤（3/3），AOE 不指定自己

    // 三人局：user 用黑万箭，贾诩被帷幕排除，仅第三人成为目标并结算
    const c = table(3);
    const j3 = at(c.players, 0);
    const u3 = at(c.players, 1);
    const third = at(c.players, 2);
    landGeneral(j3, 'jiaxu');
    const arrows = give(c.room, u3, 'archery_attack', Suit.Club, 7, CardType.Trick);
    u3.agent = silent;
    j3.agent = silent;
    third.agent = silent;
    u3.phase = Phase.Play;
    await c.room.useCard({ from: u3, card: arrows, to: [], reason: CardUseReason.Play });
    const usedCard = c.notes.filter((n) => n.type === Notify.CardUsed).map((n) => n.payload as { card: Card; targets: Player[] }).find((p) => p.card.id === arrows.id);
    expect(usedCard?.targets.map((p) => p.seat)).toEqual([third.seat]);
    expect(j3.hp).toBe(3); // 贾诩 3/3 未受伤
    expect(third.hp).toBe(3);
  });
});

describe('复验修复4：单目标牌不使用贪心候选当白名单', () => {
  it('4人黄月英红桃顺手：候选只有首位，确定第二合法目标不抛错并实际结算；被谦逊/帷幕禁止的仍不可选', async () => {
    const { room, players, notes } = table(4);
    const hy = at(players, 0);
    const p1 = at(players, 1);
    const p2 = at(players, 2);
    const p3 = at(players, 3);
    landGeneral(hy, 'huangyueying'); // 奇才：锦囊无距离限制
    const targetCard = give(room, p2, 'peach', Suit.Heart, 9);
    give(room, p1, 'jink', Suit.Diamond, 2);
    give(room, p3, 'jink', Suit.Diamond, 3);
    const snatch = give(room, hy, 'snatch', Suit.Heart, 3, CardType.Trick);
    hy.phase = Phase.Play;
    const cands = room.usableCardsOf(hy);
    const cand = cands.find((c) => c.card.id === snatch.id)!;
    expect(cand).toBeDefined();
    expect(cand.targets.map((t) => t.seat)).toEqual([p1.seat]); // 贪心只给首个
    expect(canSelectTarget(room, hy, snatch, [], p2)).toBe(true); // 但完整合法集含第二目标
    const ag = scripted({
      play: (req) => ({ card: req.candidates.find((c) => c.card.id === snatch.id)!.card, targets: [p2] }),
      chosen: () => null,
    });
    hy.agent = ag.agent;
    const answer = await room.askForUseCard(hy, { candidates: cands });
    expect(answer?.targets.map((t) => t.seat)).toEqual([p2.seat]);
    await room.useCard({ from: hy, card: answer!.card, to: answer!.targets, reason: CardUseReason.Play });
    expect(p2.hand).toEqual([]);
    expect(hy.hand.map((c) => c.id)).toContain(targetCard.id);
    expect(notes.some((n) => n.type === Notify.CardUsed && (n.payload as { targets?: Player[] }).targets?.[0]?.seat === p2.seat)).toBe(true);

    // 非法目标仍被引擎拒：对谦逊陆逊用顺手（即使不是贪心首位）
    const b = table(4);
    const u = at(b.players, 0);
    const lu = at(b.players, 2);
    landGeneral(lu, 'luxun');
    give(b.room, lu, 'peach');
    const redSnatch = give(b.room, u, 'snatch', Suit.Heart, 4, CardType.Trick);
    u.phase = Phase.Play;
    u.agent = scripted({ play: () => ({ card: redSnatch, targets: [lu] }) }).agent;
    const uCands = b.room.usableCardsOf(u);
    expect(uCands.some((c) => c.card.id === redSnatch.id)).toBe(false); // 只剩陆逊合法目标为零
    await expect(b.room.askForUseCard(u, { candidates: [{ card: redSnatch, targets: [at(b.players, 1)] }] })).rejects.toThrow('不合法的目标');
  });
});

describe('一般项：反馈AI不吸友方 / Chibi GlobalEffect含贾诩 / 非法延时锦囊不残留判定区', () => {
  it('司马懿反馈对忠臣来源的友方不发动，对敌方发动', async () => {
    const { room, players } = table(5);
    const sima = at(players, 0);
    const lord = at(players, 1);
    const enemy = at(players, 2);
    sima.role = Role.Loyalist;
    lord.role = Role.Lord;
    enemy.role = Role.Rebel;
    give(room, lord, 'peach');
    give(room, enemy, 'peach');
    const ai = new AiAgent();
    expect(await ai.askForSkillInvoke(sima, 'fankui', { source: lord })).toBe(false);
    expect(await ai.askForSkillInvoke(sima, 'fankui', { source: enemy })).toBe(true);
  });

  it('黑色桃园结义/五谷丰登按 Chibi GlobalEffect 含贾诩（候选可用、全场结算/亮牌数一致）', async () => {
    const { room, players, notes } = table(2);
    const jia = at(players, 0);
    const other = at(players, 1);
    landGeneral(jia, 'jiaxu');
    jia.setHp(2);
    other.setHp(2);
    jia.phase = Phase.Play;
    const blackSalvation = give(room, jia, 'god_salvation', Suit.Spade, 3, CardType.Trick);
    expect(room.usableCardsOf(jia).some((c) => c.card.id === blackSalvation.id)).toBe(true);
    jia.agent = silent;
    other.agent = silent;
    await room.useCard({ from: jia, card: blackSalvation, to: [], reason: CardUseReason.Play });
    expect(jia.hp).toBe(3); // 全场含贾诩自己回复
    expect(other.hp).toBe(3);
    const blackGrace = give(room, jia, 'amazing_grace', Suit.Club, 3, CardType.Trick);
    expect(room.usableCardsOf(jia).some((c) => c.card.id === blackGrace.id)).toBe(true);
    const drawBefore = room.deck.length;
    await room.useCard({ from: jia, card: blackGrace, to: [], reason: CardUseReason.Play });
    const graceUse = notes.filter((n) => n.type === Notify.CardUsed).map((n) => n.payload as { card: Card; targets: Player[] }).find((p) => p.card.id === blackGrace.id);
    expect(graceUse?.targets.map((p) => p.seat).sort()).toEqual([jia.seat, other.seat].sort());
    expect(room.deck.length).toBe(drawBefore - 2); // 亮出池按存活2人取2（含贾诩）
  });

  it('非法延时锦囊（贾诩黑闪电自用 / 对谦逊陆逊用乐）在 onUse 前拒绝：牌留在原手牌，判定区为空，合法红闪电仍可用', async () => {
    const { room, players } = table(2);
    const jia = at(players, 0);
    landGeneral(jia, 'jiaxu');
    const black = give(room, jia, 'lightning', Suit.Spade, 1, CardType.Trick);
    const red = give(room, jia, 'lightning', Suit.Heart, 12, CardType.Trick);
    jia.phase = Phase.Play;
    await expect(room.useCard({ from: jia, card: black, to: [], reason: CardUseReason.Play })).rejects.toThrow('被禁止');
    expect(jia.hand.map((c) => c.id)).toContain(black.id);
    expect(jia.judgeZone).toEqual([]);
    expect(room.getCardPlace(black.id)).toBe(Place.Hand);
    expect(room.usableCardsOf(jia).some((c) => c.card.id === red.id)).toBe(true);
    const b = table(2);
    const caster = at(b.players, 0);
    const lu = at(b.players, 1);
    landGeneral(lu, 'luxun');
    const ind = give(b.room, caster, 'indulgence', Suit.Club, 6, CardType.Trick);
    caster.phase = Phase.Play;
    await expect(b.room.useCard({ from: caster, card: ind, to: [lu], reason: CardUseReason.Play })).rejects.toThrow('被禁止');
    expect(caster.hand.map((c) => c.id)).toContain(ind.id);
    expect(lu.judgeZone).toEqual([]);
    expect(b.room.getCardPlace(ind.id)).toBe(Place.Hand);
  });
});
