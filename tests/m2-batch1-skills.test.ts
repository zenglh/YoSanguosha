import { describe, expect, it } from 'vitest';
import { AiAgent } from '../src/ai/ai-agent';
import {
  CardType,
  CardUseReason,
  EquipSlot,
  Event,
  Frequency,
  defineSkill,
  Notify,
  Phase,
  Place,
  Player,
  Role,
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

const responder: Agent = {
  ...silent,
  askForCard: async (_p, req: CardRequest) => req.candidates[0] ?? null,
};

interface ScriptOptions {
  invoke?: (skill: string, data?: unknown) => boolean;
  play?: (req: UseCardRequest) => UseCardAnswer | null;
  card?: (req: CardRequest) => Card | null;
  discard?: (req: DiscardRequest) => Card[];
  chosen?: (req: CardChoiceRequest) => Card | null;
}
const scripted = (opts: ScriptOptions = {}) => {
  const invocations: string[] = [];
  const agent: Agent = {
    askForCard: async (_p, req) => (opts.card ? opts.card(req) : (req.candidates[0] ?? null)),
    askForUseCard: async (_p, req) => (opts.play ? opts.play(req) : null),
    askForChoice: async (_p, req) => req.choices[0] ?? '',
    askForPlayerChosen: async () => null,
    askForSkillInvoke: async (_p, skill, data) => {
      invocations.push(skill);
      return opts.invoke ? opts.invoke(skill, data) : false;
    },
    askForDiscard: async (_p, req) => (opts.discard ? opts.discard(req) : req.candidates.slice(0, req.count)),
    askForCardChosen: async (_p, req) => (opts.chosen ? opts.chosen(req) : (req.visible[0] ?? null)),
  };
  return { agent, invocations };
};

const slashOnly = (opts: ScriptOptions = {}) => {
  const s = scripted({
    ...opts,
    play: (req) => {
      const c = req.candidates.find((x) => x.card.objectName === 'slash');
      const t = c?.targets[0];
      return c && t ? { card: c.card, targets: [t] } : null;
    },
  });
  return s;
};

const give = (
  room: Room,
  player: Player,
  name: string,
  type: CardType = CardType.Basic,
  suit: Suit = Suit.Spade,
  number = 7,
  place: Place = Place.Hand,
): Card => {
  const card = room.createCard(name, suit, number, type);
  player.addCard(card, place);
  room.setCardMapping(card.id, player, place);
  return card;
};

const wear = (room: Room, player: Player, name: string, slot: EquipSlot): Card => {
  const card = room.createCard(name, Suit.Club, 1, CardType.Equip);
  player.equip(card, slot);
  room.setCardMapping(card.id, player, Place.Equip);
  return card;
};

const used = (notes: readonly Note[], skill: string) =>
  notes
    .filter((n) => n.type === Notify.SkillUsed)
    .map((n) => n.payload as { player: Player; skill: string; detail: Record<string, unknown> })
    .filter((p) => p.skill === skill);
const askedSkills = (notes: readonly Note[]) =>
  notes
    .filter((n) => n.type === Notify.SkillInvokeAsked)
    .map((n) => (n.payload as { skill: string }).skill);

// ── 司马懿 反馈 ────────────────────────────────────────────────────────────
describe('司马懿 · 反馈', () => {
  it('受伤后可拿来源装备（具体牌），也可随机暗抽一张手牌；来源无牌/无来源/放弃不触发', async () => {
    const { room, players, notes } = makeTable(2);
    const sima = at(players, 0);
    const attacker = at(players, 1);
    landGeneral(sima, 'simayi');
    landGeneral(attacker, 'lvbu');
    sima.setHp(3);
    const bow = wear(room, attacker, 'Crossbow', EquipSlot.Weapon);
    give(room, attacker, 'jink', CardType.Basic, Suit.Heart, 2);
    const s = scripted({ invoke: (skill) => skill === 'fankui', chosen: (req) => req.visible[0] ?? null });
    sima.agent = s.agent;
    attacker.agent = silent;

    await room.damage({ from: attacker, to: sima, damage: 1, nature: 'normal', chain: false });
    expect(sima.hp).toBe(2);
    expect(attacker.equips.size).toBe(0);
    expect(sima.hand.map((c) => c.id)).toContain(bow.id);
    expect(used(notes, 'fankui')).toHaveLength(1);
    expect((used(notes, 'fankui')[0]?.detail.card as Card | undefined)?.id).toBe(bow.id);
    expect(attacker.hand).toHaveLength(1);

    // 第二轮：来源只剩手牌，选「暗牌」由引擎 rng 随机取；技能行不带暗牌牌名
    const hidden = scripted({ invoke: (skill) => skill === 'fankui', chosen: () => null });
    sima.agent = hidden.agent;
    await room.damage({ from: attacker, to: sima, damage: 1, nature: 'normal', chain: false });
    expect(sima.hp).toBe(1);
    expect(attacker.hand).toHaveLength(0);
    expect(sima.hand).toHaveLength(2);
    expect(used(notes, 'fankui')[1]?.detail.card).toBeUndefined();
    expect(used(notes, 'fankui')[1]?.detail.place).toBe('hand');

    // 拒绝发动：来源有牌也不拿（先回到安全体力，避免死亡弃光手牌干扰断言）
    const before = sima.hand.length;
    sima.setHp(3);
    give(room, attacker, 'peach', CardType.Basic, Suit.Heart, 5);
    const refuse = scripted({ invoke: () => false });
    sima.agent = refuse.agent;
    await room.damage({ from: attacker, to: sima, damage: 1, nature: 'normal', chain: false });
    expect(sima.alive).toBe(true);
    expect(sima.hand.length).toBe(before);
    expect(attacker.hand).toHaveLength(1);
    expect(used(notes, 'fankui')).toHaveLength(2);
  });

  it('来源没有牌或无来源伤害不询问；拒绝时不获得牌', async () => {
    const { room, players, notes } = makeTable(2);
    const sima = at(players, 0);
    const attacker = at(players, 1);
    landGeneral(sima, 'simayi');
    sima.agent = scripted({ invoke: () => false }).agent;
    attacker.agent = silent;
    // 无来源（如闪电）
    await room.damage({ to: sima, damage: 1, nature: 'thunder', chain: false });
    expect(askedSkills(notes)).toEqual([]);
    expect(sima.hp).toBe(2);
    // 来源无手牌无装备
    await room.damage({ from: attacker, to: sima, damage: 1, nature: 'normal', chain: false });
    expect(askedSkills(notes)).toEqual([]);
    expect(sima.hp).toBe(1);
    // 有牌但拒绝（先把体力抬到 2：新时序下 1 血再受伤会先进入濒死，死亡后不再发 Damaged/反馈）
    give(room, attacker, 'jink', CardType.Basic, Suit.Heart, 2);
    sima.setHp(2);
    await room.damage({ from: attacker, to: sima, damage: 1, nature: 'normal', chain: false });
    expect(askedSkills(notes)).toEqual(['fankui']);
    expect(attacker.hand).toHaveLength(1);
    expect(sima.hand).toHaveLength(0);
    expect(used(notes, 'fankui')).toEqual([]);
  });
});

// ── 郭嘉 天妒 ──────────────────────────────────────────────────────────────
describe('郭嘉 · 天妒', () => {
  it('自己的判定牌生效时发动则立即获得（不进弃牌堆）；放弃则照常进弃牌堆；改判后获得最终牌', async () => {
    const { room, players, notes } = makeTable(2);
    const guo = at(players, 0);
    landGeneral(guo, 'guojia');
    const top = room.createCard('slash', Suit.Heart, 7, CardType.Basic);
    room.setDrawPile([top]);
    const g = scripted({ invoke: (skill) => skill === 'tiandu' });
    guo.agent = g.agent;
    await room.judge({ who: guo, pattern: '.|heart', good: true, reason: 'EightDiagram' });
    expect(guo.hand.map((c) => c.id)).toEqual([top.id]);
    expect(room.discardPile.some((c) => c.id === top.id)).toBe(false);
    expect(used(notes, 'tiandu')[0]?.detail.card).toMatchObject({ id: top.id });

    // 放弃
    const { room: r2, players: p2, notes: n2 } = makeTable(2);
    const guo2 = at(p2, 0);
    landGeneral(guo2, 'guojia');
    const top2 = r2.createCard('slash', Suit.Club, 8, CardType.Basic);
    r2.setDrawPile([top2]);
    guo2.agent = scripted({ invoke: () => false }).agent;
    await r2.judge({ who: guo2, pattern: '.|red', good: true, reason: 'tieqi' });
    expect(guo2.hand).toEqual([]);
    expect(r2.discardPile.some((c) => c.id === top2.id)).toBe(true);
    expect(used(n2, 'tiandu')).toEqual([]);

    // 改判：最终牌被天妒获得，原判定牌进弃牌堆
    const { room: r3, players: p3, notes: n3 } = makeTable(2);
    const guo3 = at(p3, 0);
    const other3 = at(p3, 1);
    landGeneral(guo3, 'guojia');
    const drawn = r3.createCard('slash', Suit.Spade, 9, CardType.Basic);
    const replacement = give(r3, other3, 'peach', CardType.Basic, Suit.Diamond, 5);
    r3.setDrawPile([drawn]);
    r3.addRule(
      defineSkill({
        name: 'test-retrial',
        events: [Event.FinishRetrial],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async (_ev, payload) => {
          await r3.retrial(replacement, other3, payload);
          return false;
        },
      }),
    );
    guo3.agent = scripted({ invoke: (skill) => skill === 'tiandu' }).agent;
    await r3.judge({ who: guo3, pattern: '.|red', good: true, reason: 'tieqi' });
    expect(guo3.hand.map((c) => c.id)).toEqual([replacement.id]);
    expect(r3.discardPile.some((c) => c.id === drawn.id)).toBe(true);
    expect((used(n3, 'tiandu')[0]?.detail.card as Card).id).toBe(replacement.id);
  });
});

// ── 黄月英 奇才 ────────────────────────────────────────────────────────────
describe('黄月英 · 奇才', () => {
  it('锦囊距离上限 +1000：顺手牵羊可选距离 2 的目标；普通将不行；不影响杀/非锦囊', () => {
    const { room, players } = makeTable(4);
    const hy = at(players, 0);
    const target = at(players, 2);
    landGeneral(hy, 'huangyueying');
    target.hand.push(room.createCard('jink', Suit.Heart, 2, CardType.Basic));
    room.setCardMapping(target.hand[0]!.id, target, Place.Hand);
    const snatch = give(room, hy, 'snatch', CardType.Trick);
    hy.phase = Phase.Play;
    expect(room.correctTrickDistanceLimit(hy, snatch)).toBe(1000);
    const cand = room.usableCardsOf(hy).find((c) => c.card.id === snatch.id);
    expect(cand?.targets.map((p) => p.seat)).toContain(2);
    // 奇才只作用于锦囊；杀仍受距离限制（0→2 距离 2 > 攻击范围 1）
    const slash = give(room, hy, 'slash');
    expect(room.correctTrickDistanceLimit(hy, slash)).toBe(0);
    const slashCand = room.usableCardsOf(hy).find((c) => c.card.id === slash.id);
    expect(slashCand?.targets.map((p) => p.seat) ?? []).not.toContain(2);

    // 普通将（吕布）同位置距离 2 的顺手牵羊不可选该目标
    const normal = makeTable(4);
    const lubu = at(normal.players, 0);
    const t2 = at(normal.players, 2);
    landGeneral(lubu, 'lvbu');
    t2.hand.push(normal.room.createCard('jink', Suit.Heart, 2, CardType.Basic));
    normal.room.setCardMapping(t2.hand[0]!.id, t2, Place.Hand);
    const s2 = give(normal.room, lubu, 'snatch', CardType.Trick);
    lubu.phase = Phase.Play;
    expect(normal.room.correctTrickDistanceLimit(lubu, s2)).toBe(0);
    expect(normal.room.usableCardsOf(lubu).find((c) => c.card.id === s2.id)?.targets.map((p) => p.seat) ?? []).not.toContain(2);
  });
});

// ── 诸葛亮 空城 ────────────────────────────────────────────────────────────
describe('诸葛亮 · 空城', () => {
  it('无手牌时不能成为杀/决斗目标（被引擎禁选）；有手牌后恢复；不影响其他牌', () => {
    const { room, players } = makeTable(2);
    const zg = at(players, 0);
    const attacker = at(players, 1);
    landGeneral(zg, 'zhugeliang');
    landGeneral(attacker, 'lvbu');
    attacker.phase = Phase.Play;
    const slash = give(room, attacker, 'slash');
    const duel = give(room, attacker, 'duel', CardType.Trick);
    const dismantle = give(room, attacker, 'dismantlement', CardType.Trick);
    zg.hand.push(room.createCard('jink', Suit.Heart, 2, CardType.Basic));
    room.setCardMapping(zg.hand[0]!.id, zg, Place.Hand);
    const jink = zg.hand[0]!;
    zg.hand.pop();

    expect(room.isProhibited(attacker, zg, slash)).toBe(true);
    expect(room.isProhibited(attacker, zg, duel)).toBe(true);
    expect(room.isProhibited(attacker, zg, dismantle)).toBe(false);
    expect(attacker.canSlash(zg)).toBe(false);
    // 空手的诸葛亮不能被选作杀或决斗目标
    expect(room.usableCardsOf(attacker).find((c) => c.card.id === slash.id)).toBeUndefined();
    expect(room.usableCardsOf(attacker).find((c) => c.card.id === duel.id)).toBeUndefined();
    // 有手牌后恢复为合法目标
    zg.hand.push(jink);
    room.setCardMapping(jink.id, zg, Place.Hand);
    expect(room.isProhibited(attacker, zg, slash)).toBe(false);
    expect(attacker.canSlash(zg)).toBe(true);
    expect(room.usableCardsOf(attacker).find((c) => c.card.id === slash.id)?.targets.map((p) => p.seat)).toContain(zg.seat);
    expect(room.usableCardsOf(attacker).find((c) => c.card.id === duel.id)?.targets.map((p) => p.seat)).toContain(zg.seat);
  });
});

// ── 陆逊 谦逊 ──────────────────────────────────────────────────────────────
describe('陆逊 · 谦逊', () => {
  it('不能成为顺手牵羊/乐不思蜀目标；过河拆桥/杀等不受影响；有牌也生效', () => {
    const { room, players } = makeTable(2);
    const luxun = at(players, 0);
    const attacker = at(players, 1);
    landGeneral(luxun, 'luxun');
    landGeneral(attacker, 'lvbu');
    attacker.phase = Phase.Play;
    give(room, luxun, 'jink', CardType.Basic, Suit.Heart, 2);
    const snatch = give(room, attacker, 'snatch', CardType.Trick);
    const ind = give(room, attacker, 'indulgence', CardType.Trick);
    const dis = give(room, attacker, 'dismantlement', CardType.Trick);
    expect(room.isProhibited(attacker, luxun, snatch)).toBe(true);
    expect(room.isProhibited(attacker, luxun, ind)).toBe(true);
    expect(room.isProhibited(attacker, luxun, dis)).toBe(false);
    const ids = room.usableCardsOf(attacker).map((c) => c.card.id);
    expect(ids).not.toContain(snatch.id);
    expect(ids).not.toContain(ind.id);
    expect(ids).toContain(dis.id);
  });
});

// ── 贾诩 帷幕 ──────────────────────────────────────────────────────────────
describe('贾诩 · 帷幕', () => {
  it('黑色锦囊不可指定贾诩（含延时/虚拟色）；红色锦囊、黑色借刀与杀不受影响；黑色闪电不自选', async () => {
    const { room, players, notes } = makeTable(3);
    const jia = at(players, 1);
    const attacker = at(players, 0);
    const other = at(players, 2);
    landGeneral(jia, 'jiaxu');
    landGeneral(attacker, 'lvbu');
    attacker.phase = Phase.Play;
    give(room, jia, 'jink', CardType.Basic, Suit.Heart, 2);
    const blackDismantle = give(room, attacker, 'dismantlement', CardType.Trick, Suit.Spade, 3);
    const redDismantle = give(room, attacker, 'dismantlement', CardType.Trick, Suit.Diamond, 3);
    const blackDuel = give(room, attacker, 'duel', CardType.Trick, Suit.Spade, 1);
    const blackCollateral = give(room, attacker, 'collateral', CardType.Trick, Suit.Club, 12);
    const redIndulgence = give(room, attacker, 'indulgence', CardType.Trick, Suit.Heart, 6);
    expect(room.isProhibited(attacker, jia, blackDismantle)).toBe(true);
    expect(room.isProhibited(attacker, jia, blackDuel)).toBe(true);
    expect(room.isProhibited(attacker, jia, redDismantle)).toBe(false);
    expect(room.isProhibited(attacker, jia, redIndulgence)).toBe(false);
    expect(room.isProhibited(attacker, jia, blackCollateral)).toBe(false);
    expect(room.isProhibited(attacker, jia, blackDismantle) === false).toBe(false);
    // 黑色杀不受帷幕影响
    const slash = give(room, attacker, 'slash', CardType.Basic, Suit.Spade, 7);
    expect(room.isProhibited(attacker, jia, slash)).toBe(false);
    // 黑色闪电：贾诩不能对自己使用（候选里不出现）；红色闪电可选
    const blackLightning = give(room, jia, 'lightning', CardType.Trick, Suit.Spade, 1);
    expect(room.isProhibited(jia, jia, blackLightning)).toBe(true);
    jia.phase = Phase.Play;
    expect(room.usableCardsOf(jia).some((c) => c.card.id === blackLightning.id)).toBe(false);
    const redLightning = give(room, jia, 'lightning', CardType.Trick, Suit.Heart, 12);
    expect(room.isProhibited(jia, jia, redLightning)).toBe(false);
    expect(room.usableCardsOf(jia).some((c) => c.card.id === redLightning.id)).toBe(true);

    // 黑色南蛮入侵（全场目标固定）：贾诩被排除，其他角色仍是目标，不整张抛错
    const attacker2 = at(players, 0);
    const blackNanman = give(room, attacker2, 'savage_assault', CardType.Trick, Suit.Spade, 7);
    attacker2.phase = Phase.Play;
    attacker2.agent = silent;
    other.agent = silent;
    const jiaHp = jia.hp;
    await room.useCard({ from: attacker2, card: blackNanman, to: [], reason: CardUseReason.Play });
    const nanmanUse = notes
      .filter((n) => n.type === Notify.CardUsed)
      .map((n) => n.payload as { card: Card; targets: Player[] })
      .find((p) => p.card.id === blackNanman.id);
    expect(nanmanUse?.targets.map((p) => p.seat)).toEqual([other.seat]);
    expect(jia.hp).toBe(jiaHp);
    expect(other.hp).toBe(3);
  });
});

// ── 黄忠 烈弓 ──────────────────────────────────────────────────────────────
describe('黄忠 · 烈弓', () => {
  it('满足 手牌≥体力 或 手牌≤攻击范围 时可选令目标不能闪（封真闪）；不满足/拒绝则正常闪；逐目标条件', async () => {
    // 手牌≥体力：目标 4 手牌含闪，黄忠 4 体力
    const a = makeTable(2);
    const hz = at(a.players, 0);
    const t = at(a.players, 1);
    landGeneral(hz, 'huangzhong');
    landGeneral(t, 'lvbu');
    hz.phase = Phase.Play;
    hz.agent = scripted({ invoke: (skill) => skill === 'liegong' }).agent;
    t.agent = responder;
    for (let i = 0; i < 3; i += 1) give(a.room, t, 'peach', CardType.Basic, Suit.Heart, i + 2);
    const jink = give(a.room, t, 'jink', CardType.Basic, Suit.Heart, 2);
    const slash = give(a.room, hz, 'slash');
    await a.room.useCard({ from: hz, card: slash, to: [t], reason: CardUseReason.Play });
    expect(t.hp).toBe(3);
    expect(t.hand).toContain(jink);
    const lieUses = used(a.notes, 'liegong');
    expect(lieUses).toHaveLength(2); // 发动行 + 跳过求闪行
    expect(lieUses[0]?.detail).toMatchObject({ byHandGteHp: true, handCount: 4, hp: 4 });
    expect(lieUses[1]?.detail).toMatchObject({ skipped: true });

    // 手牌≤攻击范围：目标仅 1 张闪、黄忠装备方天画戟攻击范围 4（手牌 1 张 ≤ 4）
    const b = makeTable(2);
    const hz2 = at(b.players, 0);
    const t2 = at(b.players, 1);
    landGeneral(hz2, 'huangzhong');
    landGeneral(t2, 'lvbu');
    hz2.phase = Phase.Play;
    wear(b.room, hz2, 'Halberd', EquipSlot.Weapon);
    hz2.agent = scripted({ invoke: (skill) => skill === 'liegong' }).agent;
    t2.agent = responder;
    const j2 = give(b.room, t2, 'jink', CardType.Basic, Suit.Heart, 2);
    const s2 = give(b.room, hz2, 'slash');
    await b.room.useCard({ from: hz2, card: s2, to: [t2], reason: CardUseReason.Play });
    expect(t2.hp).toBe(3);
    expect(t2.hand).toContain(j2);
    expect(used(b.notes, 'liegong')[0]?.detail).toMatchObject({ byHandLteRange: true, attackRange: 4 });
  });

  it('两个条件都不满足不询问；满足但拒绝则正常闪；非出牌阶段不触发', async () => {
    // 不满足：黄忠无武器 range1，目标 2 手牌（2<4 且 2>1）
    const a = makeTable(2);
    const hz = at(a.players, 0);
    const t = at(a.players, 1);
    landGeneral(hz, 'huangzhong');
    landGeneral(t, 'lvbu');
    hz.phase = Phase.Play;
    const s = scripted({ invoke: () => true });
    hz.agent = s.agent;
    t.agent = responder;
    give(a.room, t, 'jink', CardType.Basic, Suit.Heart, 2);
    give(a.room, t, 'peach', CardType.Basic, Suit.Heart, 3);
    const slash = give(a.room, hz, 'slash');
    await a.room.useCard({ from: hz, card: slash, to: [t], reason: CardUseReason.Play });
    expect(s.invocations).toEqual([]);
    expect(t.hp).toBe(4);
    expect(t.hand.some((c) => c.objectName === 'jink')).toBe(false);
    expect(used(a.notes, 'liegong')).toEqual([]);

    // 满足但拒绝：目标 1 手牌 jink，黄忠 range1（1<=1 满足）
    const b = makeTable(2);
    const hz2 = at(b.players, 0);
    const t2 = at(b.players, 1);
    landGeneral(hz2, 'huangzhong');
    landGeneral(t2, 'lvbu');
    hz2.phase = Phase.Play;
    const s2 = scripted({ invoke: () => false });
    hz2.agent = s2.agent;
    t2.agent = responder;
    const j2 = give(b.room, t2, 'jink', CardType.Basic, Suit.Heart, 2);
    const sl2 = give(b.room, hz2, 'slash');
    await b.room.useCard({ from: hz2, card: sl2, to: [t2], reason: CardUseReason.Play });
    expect(s2.invocations).toEqual(['liegong']);
    expect(t2.hp).toBe(4);
    expect(t2.hand).not.toContain(j2);
    expect(used(b.notes, 'liegong')).toEqual([]);

    // 非出牌阶段不触发
    const c = makeTable(2);
    const hz3 = at(c.players, 0);
    const t3 = at(c.players, 1);
    landGeneral(hz3, 'huangzhong');
    landGeneral(t3, 'lvbu');
    hz3.phase = Phase.NotActive;
    const s3 = scripted({ invoke: () => true });
    hz3.agent = s3.agent;
    t3.agent = responder;
    give(c.room, t3, 'jink', CardType.Basic, Suit.Heart, 2);
    const sl3 = give(c.room, hz3, 'slash');
    await c.room.useCard({ from: hz3, card: sl3, to: [t3], reason: CardUseReason.Play });
    expect(s3.invocations).toEqual([]);
    expect(t3.hp).toBe(4);
  });

  it('AI 对敌方/未知目标发动烈弓，对明确友方不发动', async () => {
    const { players } = makeTable(3);
    const hz = at(players, 0);
    const lord = at(players, 1);
    hz.role = Role.Loyalist;
    lord.role = Role.Lord;
    const ai = new AiAgent();
    expect(await ai.askForSkillInvoke(hz, 'liegong', { target: lord })).toBe(false);
    hz.role = Role.Rebel;
    expect(await ai.askForSkillInvoke(hz, 'liegong', { target: lord })).toBe(true);
  });
});

// ── 魏延 狂骨 ──────────────────────────────────────────────────────────────
describe('魏延 · 狂骨', () => {
  it('对距离 ≤1 的角色造成伤害后按点数回复（受上限限制）；距离 >1 不回复；满血不回；锁定不问', async () => {
    const { room, players, notes } = makeTable(2);
    const wy = at(players, 0);
    const target1 = at(players, 1);
    landGeneral(wy, 'weiyan');
    landGeneral(target1, 'lvbu');
    wy.setHp(1);
    target1.maxHp = 10;
    target1.setHp(10);
    wy.agent = silent; // 锁定技不询问
    await room.damage({ from: wy, to: target1, damage: 2, nature: 'normal', chain: false });
    expect(target1.hp).toBe(8);
    expect(wy.hp).toBe(3);
    expect(used(notes, 'kuanggu')[0]?.detail).toMatchObject({ recovered: 2, hpBefore: 1, hpAfter: 3 });
    expect(askedSkills(notes)).toEqual([]);

    // 满血：技能生效但实回 0
    wy.setHp(wy.maxHp);
    await room.damage({ from: wy, to: target1, damage: 1, nature: 'normal', chain: false });
    expect(wy.hp).toBe(wy.maxHp);
    expect(used(notes, 'kuanggu')[1]?.detail).toMatchObject({ recovered: 0 });
    expect(notes.filter((n) => n.type === Notify.HpRecovered && (n.payload as { source?: string }).source === 'kuanggu')).toHaveLength(1);

    // 距离 >1（4 人局 0 号位到 2 号位距离 2）不触发
    const far = makeTable(4);
    const w2 = at(far.players, 0);
    const t2 = at(far.players, 2);
    landGeneral(w2, 'weiyan');
    landGeneral(t2, 'lvbu');
    w2.setHp(1);
    t2.maxHp = 10;
    t2.setHp(10);
    await far.room.damage({ from: w2, to: t2, damage: 1, nature: 'normal', chain: false });
    expect(w2.hp).toBe(1);
    expect(t2.hp).toBe(9);
    expect(used(far.notes, 'kuanggu')).toEqual([]);
  });
});

// ── 庞德 猛进 + 马术 ──────────────────────────────────────────────────────
describe('庞德 · 猛进 + 马术复用', () => {
  it('杀被真闪抵消后可弃目标装备（具体牌）；也可弃手牌；目标无手牌/装备不询问；拒绝则不弃', async () => {
    const { room, players, notes } = makeTable(2);
    const pd = at(players, 0);
    const target = at(players, 1);
    landGeneral(pd, 'pangde');
    landGeneral(target, 'lvbu');
    pd.phase = Phase.Play;
    expect(pd.hasSkill('mashu')).toBe(true);
    expect(pd.hasSkill('mengjin')).toBe(true);
    const armor = wear(room, target, 'EightDiagram', EquipSlot.Armor);
    give(room, target, 'jink', CardType.Basic, Suit.Heart, 2);
    const slash = give(room, pd, 'slash');
    target.agent = responder;
    const p = scripted({ invoke: (skill) => skill === 'mengjin', chosen: (req) => req.visible[0] ?? null });
    pd.agent = p.agent;
    await room.useCard({ from: pd, card: slash, to: [target], reason: CardUseReason.Play });
    expect(target.hp).toBe(4);
    expect(target.equips.size).toBe(0);
    expect(target.hand).toHaveLength(0); // jink 已打出
    expect(used(notes, 'mengjin')[0]?.detail).toMatchObject({ target });
    expect(notes.some((n) => n.type === Notify.CardsDiscarded && (n.payload as { skill?: string }).skill === 'mengjin')).toBe(true);

    // 目标只有手牌：暗弃随机一张；目标仅剩判定区牌不触发
    const b = makeTable(2);
    const pd2 = at(b.players, 0);
    const t2 = at(b.players, 1);
    landGeneral(pd2, 'pangde');
    landGeneral(t2, 'lvbu');
    pd2.phase = Phase.Play;
    give(b.room, t2, 'jink', CardType.Basic, Suit.Heart, 2);
    give(b.room, t2, 'peach', CardType.Basic, Suit.Heart, 3);
    give(b.room, t2, 'peach', CardType.Basic, Suit.Heart, 4);
    const s2 = give(b.room, pd2, 'slash');
    t2.agent = responder;
    const p2 = scripted({ invoke: () => true, chosen: () => null });
    pd2.agent = p2.agent;
    await b.room.useCard({ from: pd2, card: s2, to: [t2], reason: CardUseReason.Play });
    expect(t2.hand).toHaveLength(1); // 2 张手牌 - 1 张被猛进弃置
    expect(used(b.notes, 'mengjin')).toHaveLength(1);

    // 拒绝发动：不弃牌
    const c = makeTable(2);
    const pd3 = at(c.players, 0);
    const t3 = at(c.players, 1);
    landGeneral(pd3, 'pangde');
    landGeneral(t3, 'lvbu');
    pd3.phase = Phase.Play;
    give(c.room, t3, 'jink', CardType.Basic, Suit.Heart, 2);
    give(c.room, t3, 'peach', CardType.Basic, Suit.Heart, 3);
    const s3 = give(c.room, pd3, 'slash');
    t3.agent = responder;
    pd3.agent = scripted({ invoke: () => false }).agent;
    await c.room.useCard({ from: pd3, card: s3, to: [t3], reason: CardUseReason.Play });
    expect(t3.hand).toHaveLength(1);
    expect(used(c.notes, 'mengjin')).toEqual([]);

    // 目标打出最后一张手牌（闪）后没有可弃牌：不触发
    const d = makeTable(2);
    const pd4 = at(d.players, 0);
    const t4 = at(d.players, 1);
    landGeneral(pd4, 'pangde');
    landGeneral(t4, 'lvbu');
    pd4.phase = Phase.Play;
    const judgeZoneCard = give(d.room, t4, 'indulgence', CardType.Trick, Suit.Spade, 6, Place.DelayedTrick);
    give(d.room, t4, 'jink', CardType.Basic, Suit.Heart, 2);
    const s4 = give(d.room, pd4, 'slash');
    t4.agent = responder;
    pd4.agent = scripted({ invoke: () => true }).agent;
    await d.room.useCard({ from: pd4, card: s4, to: [t4], reason: CardUseReason.Play });
    expect(t4.hand).toHaveLength(0);
    expect(t4.judgeZone).toContain(judgeZoneCard);
    expect(askedSkills(d.notes)).toEqual([]);
    void armor;
  });

  it('庞德马术只对其本人生效：到他人距离 -1，他人到庞德不减免', () => {
    const { room, players } = makeTable(5);
    const pd = at(players, 0);
    const p2 = at(players, 2);
    landGeneral(pd, 'pangde');
    landGeneral(p2, 'lvbu');
    expect(pd.distanceTo(p2)).toBe(1);
    expect(p2.distanceTo(pd)).toBe(2);
    expect(room.correctDistance(pd, p2)).toBe(-1);
    expect(room.correctDistance(p2, pd)).toBe(0);
  });
});

// ── 周瑜 英姿 / 貂蝉 闭月 ─────────────────────────────────────────────────
describe('周瑜 · 英姿 & 貂蝉 · 闭月', () => {
  it('英姿只在周瑜自己的摸牌阶段可选多摸 1（共3）；技能摸牌/放弃不加；其他将摸牌阶段不加', async () => {
    const { room, players, notes } = makeTable(2);
    const zy = at(players, 0);
    landGeneral(zy, 'zhouyu');
    landGeneral(at(players, 1), 'lvbu');
    zy.agent = scripted({ invoke: (skill) => skill === 'yingzi' }).agent;
    zy.phase = Phase.Draw;
    // 非摸牌阶段的 drawCards（无 drawPhase 标记）即使人在 Draw 阶段也不触发英姿
    await room.drawCards(zy, 1);
    expect(zy.hand).toHaveLength(1);
    expect(used(notes, 'yingzi')).toEqual([]);
    await playPhases(room, zy, [Phase.Draw]);
    expect(zy.hand).toHaveLength(1 + 3);
    expect(used(notes, 'yingzi')).toHaveLength(1);
    const drawn = notes.filter((n) => n.type === Notify.CardsDrawn).map((n) => (n.payload as { cards: Card[] }).cards.length);
    expect(drawn).toEqual([1, 3]);

    // 放弃英姿：只摸 2
    const b = makeTable(2);
    const zy2 = at(b.players, 0);
    landGeneral(zy2, 'zhouyu');
    zy2.agent = scripted({ invoke: () => false }).agent;
    await playPhases(b.room, zy2, [Phase.Draw]);
    expect(zy2.hand).toHaveLength(2);
    expect(used(b.notes, 'yingzi')).toEqual([]);

    // 普通将摸牌阶段仍 2 张
    const c = makeTable(2);
    const lb = at(c.players, 0);
    landGeneral(lb, 'lvbu');
    lb.agent = scripted({ invoke: () => true }).agent;
    await playPhases(c.room, lb, [Phase.Draw]);
    expect(lb.hand).toHaveLength(2);
  });

  it('闭月只在貂蝉自己的结束阶段开始时可摸 1；其他阶段/放弃/其他将不触发', async () => {
    const { room, players, notes } = makeTable(2);
    const dc = at(players, 0);
    landGeneral(dc, 'diaochan');
    landGeneral(at(players, 1), 'lvbu');
    dc.agent = scripted({ invoke: (skill) => skill === 'biyue' }).agent;
    await playPhases(room, dc, [Phase.Start, Phase.Finish]);
    expect(dc.hand).toHaveLength(1);
    expect(used(notes, 'biyue')).toHaveLength(1);
    expect(notes.filter((n) => n.type === Notify.CardsDrawn).map((n) => (n.payload as { cards: Card[] }).cards.length)).toEqual([1]);

    const b = makeTable(2);
    const dc2 = at(b.players, 0);
    landGeneral(dc2, 'diaochan');
    dc2.agent = scripted({ invoke: () => false }).agent;
    await playPhases(b.room, dc2, [Phase.Finish]);
    expect(dc2.hand).toHaveLength(0);
    expect(used(b.notes, 'biyue')).toEqual([]);

    const c = makeTable(2);
    const lv = at(c.players, 0);
    landGeneral(lv, 'lvbu');
    lv.agent = scripted({ invoke: () => true }).agent;
    await playPhases(c.room, lv, [Phase.Finish]);
    expect(lv.hand).toHaveLength(0);
  });
});

// ── 吕蒙 克己 ──────────────────────────────────────────────────────────────
describe('吕蒙 · 克己', () => {
  it('本回合未用/打出杀：询问并可跳过弃牌阶段（手牌保留）；拒绝则正常弃牌；AI 仅在需弃牌时发动', async () => {
    const { room, players, notes } = makeTable(2);
    const lm = at(players, 0);
    landGeneral(lm, 'lvmeng');
    lm.agent = scripted({ invoke: (skill) => skill === 'keji' }).agent;
    for (let i = 0; i < 6; i += 1) give(room, lm, 'jink', CardType.Basic, Suit.Heart, i + 2);
    await playPhases(room, lm, [Phase.Play, Phase.Discard]);
    expect(lm.hand).toHaveLength(6);
    expect(used(notes, 'keji')).toHaveLength(1);
    expect(notes.some((n) => n.type === Notify.PhaseSkipped && (n.payload as { phase?: Phase }).phase === Phase.Discard)).toBe(true);

    const b = makeTable(2);
    const lm2 = at(b.players, 0);
    landGeneral(lm2, 'lvmeng');
    lm2.agent = scripted({ invoke: () => false }).agent;
    for (let i = 0; i < 6; i += 1) give(b.room, lm2, 'jink', CardType.Basic, Suit.Heart, i + 2);
    await playPhases(b.room, lm2, [Phase.Play, Phase.Discard]);
    expect(lm2.hand).toHaveLength(4);
    expect(used(b.notes, 'keji')).toEqual([]);

    // AI 策略：手牌 > 上限才发动克己
    const ai = makeAiLvmeng();
    expect(ai.room.correctHandLimit(ai.lm)).toBe(0);
    for (let i = 0; i < 5; i += 1) give(ai.room, ai.lm, 'jink', CardType.Basic, Suit.Heart, i + 2);
    expect(await new AiAgent().askForSkillInvoke(ai.lm, 'keji')).toBe(true);
    ai.lm.hand.pop();
    expect(await new AiAgent().askForSkillInvoke(ai.lm, 'keji')).toBe(false);
  });

  it('出牌阶段使用过杀（含虚拟杀）：不询问不跳过；打完一张后仍照常弃牌', async () => {
    const { room, players, notes } = makeTable(2);
    const lm = at(players, 0);
    const target = at(players, 1);
    landGeneral(lm, 'lvmeng');
    landGeneral(target, 'lvbu');
    lm.phase = Phase.Play;
    lm.agent = slashOnly({ invoke: (skill) => skill === 'keji' }).agent;
    target.agent = silent;
    for (let i = 0; i < 4; i += 1) give(room, lm, 'jink', CardType.Basic, Suit.Heart, i + 2);
    const slash = give(room, lm, 'slash');
    await playPhases(room, lm, [Phase.Play, Phase.Discard]);
    expect(used(notes, 'keji')).toEqual([]);
    expect(notes.some((n) => n.type === Notify.PhaseSkipped)).toBe(false);
    expect(lm.hand).toHaveLength(4); // 5张（4闪+杀）打出杀后4张 = 体力4，无需弃

    // 虚拟杀（丈八蛇矛吞两张）也算使用过杀：不再被询问克己
    const b = makeTable(2);
    const lm2 = at(b.players, 0);
    const t2 = at(b.players, 1);
    landGeneral(lm2, 'lvmeng');
    landGeneral(t2, 'lvbu');
    wear(b.room, lm2, 'Spear', EquipSlot.Weapon);
    lm2.phase = Phase.Play;
    const s2b = slashOnly({ invoke: (skill) => skill === 'keji' });
    lm2.agent = s2b.agent;
    t2.agent = silent;
    for (let i = 0; i < 4; i += 1) give(b.room, lm2, 'jink', CardType.Basic, Suit.Heart, i + 2);
    const virtual = b.room
      .usableCardsOf(lm2)
      .find((c) => c.card.id < 0 && c.card.objectName === 'slash')!;
    expect(virtual).toBeDefined();
    await playPhases(b.room, lm2, [Phase.Play, Phase.Discard]);
    expect(s2b.invocations).not.toContain('keji');
    expect(used(b.notes, 'keji')).toEqual([]);
    expect(t2.hp).toBe(3);
    void slash;
  });

  it('乐不思蜀跳过出牌阶段（未用杀）仍可克己；其他角色/普通将不获得克己', async () => {
    const { room, players, notes } = makeTable(2);
    const lm = at(players, 0);
    landGeneral(lm, 'lvmeng');
    lm.agent = scripted({ invoke: (skill) => skill === 'keji' }).agent;
    for (let i = 0; i < 6; i += 1) give(room, lm, 'jink', CardType.Basic, Suit.Heart, i + 2);
    lm.skipPhase(Phase.Play);
    await playPhases(room, lm, [Phase.Play, Phase.Discard]);
    expect(lm.hand).toHaveLength(6);
    expect(used(notes, 'keji')).toHaveLength(1);

    const b = makeTable(2);
    const lv = at(b.players, 0);
    landGeneral(lv, 'lvbu');
    expect(lv.hasSkill('keji')).toBe(false);
    expect(b.room.correctSlashLimit(lv)).toBe(0);
  });
});

const makeAiLvmeng = () => {
  const { room, players } = makeTable(2);
  const lm = at(players, 0);
  landGeneral(lm, 'lvmeng');
  return { room, lm };
};

// ── 袁绍 血裔 ──────────────────────────────────────────────────────────────
describe('袁绍 · 血裔（主公技 + 锁定）', () => {
  it('仅主公身份授予；每有一名其他存活同势力角色手牌上限 +2（死亡/异势力不计），弃牌阶段按实际上限弃牌', async () => {
    const { room, players, notes } = makeTable(4);
    const lord = at(players, 0);
    const q1 = at(players, 1);
    const q2 = at(players, 2);
    const wei = at(players, 3);
    lord.role = Role.Lord;
    landGeneral(lord, 'yuanshao');
    q1.kingdom = 'qun';
    q2.kingdom = 'qun';
    wei.kingdom = 'wei';
    expect(lord.hasSkill('xueyi')).toBe(true);
    expect(lord.maxHp).toBe(5);
    expect(room.correctHandLimit(lord)).toBe(4); // 2 名其他存活群角色 ×2
    expect(lord.handLimit()).toBe(5 + 4);
    q1.alive = false;
    expect(room.correctHandLimit(lord)).toBe(2);
    expect(lord.handLimit()).toBe(5 + 2);
    q1.alive = true;
    wei.kingdom = 'qun';
    expect(room.correctHandLimit(lord)).toBe(6);
    wei.kingdom = 'wei';

    // 弃牌阶段：10 张手牌、实际上限 9 → 只弃 1 张（不是按裸体力 5 弃 5 张）
    for (let i = 0; i < 10; i += 1) give(room, lord, 'jink', CardType.Basic, Suit.Heart, i + 2);
    lord.agent = scripted({ invoke: () => false }).agent;
    await playPhases(room, lord, [Phase.Discard]);
    expect(lord.hand).toHaveLength(9);
    expect(notes.some((n) => n.type === Notify.CardsDiscarded && (n.payload as { cards: Card[] }).cards.length === 1)).toBe(true);

    // 非主公袁绍不授予血裔：手牌上限 = 体力 4，10 张手牌弃 6 张
    const b = makeTable(3);
    const nonLord = at(b.players, 0);
    nonLord.role = Role.Rebel;
    landGeneral(nonLord, 'yuanshao');
    at(b.players, 1).kingdom = 'qun';
    expect(nonLord.hasSkill('xueyi')).toBe(false);
    expect(nonLord.skills.map((x) => x.name)).toEqual(['luanji']); // 非主公只有一般技能乱击，无血裔
    expect(b.room.correctHandLimit(nonLord)).toBe(0);
    expect(nonLord.handLimit()).toBe(4);
    expect(at(b.players, 1).hasSkill('xueyi')).toBe(false);

    // 其他主公将（曹操）没有血裔，手牌上限仍只按体力（4+1=5）
    const c = makeTable(3);
    const caocao = at(c.players, 0);
    caocao.role = Role.Lord;
    landGeneral(caocao, 'caocao');
    at(c.players, 1).kingdom = 'qun';
    expect(caocao.hasSkill('xueyi')).toBe(false);
    expect(c.room.correctHandLimit(caocao)).toBe(0);
    expect(caocao.handLimit()).toBe(5);
  });
});
