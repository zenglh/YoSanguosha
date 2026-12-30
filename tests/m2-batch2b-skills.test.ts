import { describe, expect, it } from 'vitest';
import { AiAgent } from '../src/ai/ai-agent';
import {
  CardType,
  CardUseReason,
  EquipSlot,
  HandlingMethod,
  MoveReason,
  Notify,
  Phase,
  Place,
  Player,
  Room,
  Suit,
  buildStandardDeck,
  canSelectTarget,
  judgeGood,
  killPlayer,
  landGeneral,
  moveCardsAtomic,
  obtainCard,
  proceedPhase,
  startSession,
} from '../src/engine';
import type {
  Agent,
  Card,
  CardChoiceRequest,
  CardRequest,
  ChoiceRequest,
  DiscardRequest,
  Presenter,
  UseCardRequest,
} from '../src/engine';
import { logEntries } from '../src/shared/log';

interface Note { readonly type: Notify; readonly payload: unknown }
const makeTable = (count = 2, seed = 1, names?: string[]) => {
  const notes: Note[] = [];
  const presenter: Presenter = { onNotify: (type, payload) => void notes.push({ type, payload }) };
  const room = new Room({ seed, presenter, turnLimit: 200 });
  const players: Player[] = [];
  for (let seat = 0; seat < count; seat += 1) {
    players.push(room.addPlayer(new Player(seat, seat, names?.[seat] ?? `P${seat}`, 4, new AiAgent())));
  }
  room.setDrawPile(buildStandardDeck(room, 108));
  return { room, players, notes };
};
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
const scripted = (opts: {
  invoke?: (skill: string, data?: unknown, call?: number) => boolean;
  card?: (req: CardRequest) => Card | null;
  chosen?: (req: CardChoiceRequest) => Card | null;
  pick?: (candidates: Player[], reason: string) => Player | null;
  play?: (req: UseCardRequest) => Card | null;
} = {}) => {
  const asked: string[] = [];
  const agent: Agent = {
    askForCard: async (_p, req) => (opts.card ? opts.card(req) : (req.candidates[0] ?? null)),
    askForUseCard: async (_p, req) => {
      const card = opts.play?.(req);
      return card ? { card, targets: req.candidates.find((c) => c.card.id === card.id)?.targets ?? [] } : null;
    },
    askForChoice: async (_p, req) => req.choices[0] ?? '',
    askForPlayerChosen: async (_p, candidates, reason) => (opts.pick ? opts.pick(candidates, reason) : null),
    askForSkillInvoke: async (_p, skill, data) => {
      asked.push(skill);
      return opts.invoke ? opts.invoke(skill, data) : false;
    },
    askForDiscard: async (_p, req) => req.candidates.slice(0, req.count),
    askForCardChosen: async (_p, req) => (opts.chosen ? opts.chosen(req) : (req.visible[0] ?? null)),
  };
  return { agent, asked };
};
const give = (room: Room, player: Player, name: string, suit: Suit = Suit.Spade, number = 7, type: CardType = CardType.Basic, place: Place = Place.Hand): Card => {
  const card = room.createCard(name, suit, number, type);
  player.addCard(card, place);
  room.setCardMapping(card.id, player, place);
  return card;
};
const equip = (room: Room, player: Player, name: string, slot: EquipSlot, suit: Suit = Suit.Club, number = 1): Card => {
  const card = room.createCard(name, suit, number, CardType.Equip);
  player.equip(card, slot);
  room.setCardMapping(card.id, player, Place.Equip);
  return card;
};
const stack = (room: Room, specs: Array<[string, Suit, number, CardType?]>): Card[] => {
  const cards = specs.map(([name, suit, number, type]) => room.createCard(name, suit, number, type ?? CardType.Basic));
  room.setDrawPile(cards);
  return [...cards];
};
const used = (notes: readonly Note[], skill: string) =>
  notes.filter((n) => n.type === Notify.SkillUsed).map((n) => n.payload as { player: Player; skill: string; detail: Record<string, unknown> }).filter((p) => p.skill === skill);
const askedSkills = (notes: readonly Note[]) =>
  notes.filter((n) => n.type === Notify.SkillInvokeAsked).map((n) => (n.payload as { skill: string }).skill);

describe('小乔 · 红颜（有效花色层）', () => {
  it('小乔的黑桃手牌/装备有效为红桃（红/黑匹配、isRed、仁王盾）；离身给他人恢复黑桃且实体牌/包裹牌不污染', async () => {
    const { room, players } = makeTable(2);
    const xiao = at(players, 0);
    const other = at(players, 1);
    landGeneral(xiao, 'xiaoqiao');
    expect(xiao.hasSkill('hongyan')).toBe(true);
    const spade = give(room, xiao, 'slash', Suit.Spade, 7);
    const heart = give(room, xiao, 'peach', Suit.Heart, 5);
    const club = give(room, xiao, 'jink', Suit.Club, 6);
    const armor = equip(room, xiao, 'EightDiagram', EquipSlot.Armor, Suit.Spade, 2);
    expect(room.effectiveSuit(spade)).toBe(Suit.Heart);
    expect(room.effectiveColor(spade)).toBe('red');
    expect(room.effectiveSuit(heart)).toBe(Suit.Heart);
    expect(room.effectiveSuit(club)).toBe(Suit.Club);
    expect(room.effectiveSuit(armor)).toBe(Suit.Heart); // 小乔装备区黑桃
    expect(spade.suit).toBe(Suit.Spade); // 原牌面不改
    expect(xiao.isRed(spade)).toBe(true);
    expect(xiao.isRed(club)).toBe(false);
    expect(xiao.matchingCards('.|red', HandlingMethod.Use)).toEqual(expect.arrayContaining([spade, heart]));
    expect(xiao.matchingCards('.|spade', HandlingMethod.Use)).not.toContain(spade);
    expect(xiao.matchingCards('.|heart', HandlingMethod.Use)).toContain(spade);
    expect(xiao.matchingCards('.|black', HandlingMethod.Use)).toEqual([club]);

    // 离开小乔归属（给电脑1）→ 有效花色恢复黑桃，实体牌仍是黑桃
    await moveCardsAtomic(room, {
      cardIds: [spade.id],
      from: xiao,
      fromPlace: Place.Hand,
      to: other,
      toPlace: Place.Hand,
      reason: { reason: MoveReason.Give, playerId: xiao.name },
    });
    expect(room.getCardOwner(spade.id)).toBe(other);
    expect(room.effectiveSuit(spade)).toBe(Suit.Spade);
    expect(spade.suit).toBe(Suit.Spade);
    expect(other.isRed(spade)).toBe(false);
    expect(other.matchingCards('.|black', HandlingMethod.Use)).toEqual([spade]);

    // 仁王盾：小乔的黑桃【杀】视为红桃，不被黑色无效；普通武将黑桃【杀】被无效
    const a = makeTable(2);
    const xq = at(a.players, 0);
    const target = at(a.players, 1);
    landGeneral(xq, 'xiaoqiao');
    equip(a.room, target, 'RenwangShield', EquipSlot.Armor, Suit.Club, 2);
    target.agent = silent;
    xq.phase = Phase.Play;
    const spadeSlash = give(a.room, xq, 'slash', Suit.Spade, 9);
    await a.room.useCard({ from: xq, card: spadeSlash, to: [target], reason: CardUseReason.Play });
    expect(target.hp).toBe(3); // 红颜有效红 → 仁王盾不生效
    const b = makeTable(2);
    const normal = at(b.players, 0);
    const t2 = at(b.players, 1);
    landGeneral(normal, 'lvbu');
    equip(b.room, t2, 'RenwangShield', EquipSlot.Armor, Suit.Club, 2);
    t2.agent = silent;
    normal.phase = Phase.Play;
    const blackSlash = give(b.room, normal, 'slash', Suit.Spade, 9);
    await b.room.useCard({ from: normal, card: blackSlash, to: [t2], reason: CardUseReason.Play });
    expect(t2.hp).toBe(4); // 普通黑杀被仁王盾无效
  });

  it('小乔为判定者：黑桃判定按红桃（闪电不中/乐视为红桃不跳过/八卦红；有效牌面日志）；鬼才改判最终黑桃也按红桃；天妒照常获得', async () => {
    // 直接判定：闪电、乐、八卦（红）
    const { room, players, notes } = makeTable(2);
    const xiao = at(players, 0);
    landGeneral(xiao, 'xiaoqiao');
    stack(room, [['slash', Suit.Spade, 5], ['jink', Suit.Spade, 8], ['peach', Suit.Spade, 4]]);
    const lightningJudge: { who: Player; pattern: string; good: boolean; reason: string; card?: Card } = { who: xiao, pattern: '.|spade|2~9', good: false, reason: 'lightning' };
    await room.judge(lightningJudge);
    expect(lightningJudge.card?.suit).toBe(Suit.Spade);
    expect(judgeGood(lightningJudge, room)).toBe(true); // 原始黑桃5命中→红颜红→不中
    const j1 = notes.filter((n) => n.type === Notify.JudgeFinished).map((n) => n.payload as { good: boolean; effectiveSuit?: Suit; card?: Card });
    expect(j1[0]).toMatchObject({ good: true, effectiveSuit: Suit.Heart });
    const line1 = logEntries(Notify.JudgeFinished, j1[0]!)[0]?.text ?? '';
    expect(line1).toContain('♥5'); // 展示有效红桃，而非黑桃却判红
    expect(line1).not.toContain('♠5');
    expect(line1).toContain('未命中（不是黑桃 2~9）');
    // 乐不思蜀：黑桃判定视为红桃 → 不跳过
    const ind: { who: Player; pattern: string; good: boolean; reason: string; card?: Card } = { who: xiao, pattern: '.|heart', good: true, reason: 'indulgence' };
    await room.judge(ind);
    expect(judgeGood(ind, room)).toBe(true);
    // 八卦：红成功
    const eight: { who: Player; pattern: string; good: boolean; reason: string; card?: Card } = { who: xiao, pattern: '.|red', good: true, reason: 'EightDiagram' };
    await room.judge(eight);
    expect(judgeGood(eight, room)).toBe(true);
    // 普通人同牌判定仍为黑桃（不全局污染）
    const other = at(players, 1);
    stack(room, [['slash', Suit.Spade, 5]]);
    const normalJudge: { who: Player; pattern: string; good: boolean; reason: string; card?: Card } = { who: other, pattern: '.|spade|2~9', good: false, reason: 'lightning' };
    await room.judge(normalJudge);
    expect(judgeGood(normalJudge, room)).toBe(false);

    // 实际乐不思蜀对判：小乔判定黑桃，不跳过出牌阶段
    const a = makeTable(2);
    const xq = at(a.players, 0);
    const caster = at(a.players, 1);
    landGeneral(xq, 'xiaoqiao');
    xq.phase = Phase.Judge;
    const indCard = give(a.room, caster, 'indulgence', Suit.Club, 6, CardType.Trick);
    stack(a.room, [['peach', Suit.Spade, 4]]);
    await a.room.useCard({ from: caster, card: indCard, to: [xq], reason: CardUseReason.Play });
    await proceedPhase(a.room, xq, Phase.Judge);
    expect(xq.skippedPhases.has(Phase.Play)).toBe(false);

    // 鬼才改判：小乔判定，司马懿把黑桃牌改判进去，最终仍按红桃生效；天妒获得该实体牌且原牌面未改
    const m = makeTable(3);
    const sima = at(m.players, 0);
    const xq2 = at(m.players, 1);
    const third = at(m.players, 2);
    landGeneral(sima, 'simayi');
    landGeneral(xq2, 'xiaoqiao');
    const spadeNew = give(m.room, sima, 'slash', Suit.Spade, 6);
    m.room.setDrawPile([m.room.createCard('peach', Suit.Club, 7, CardType.Basic)]);
    sima.agent = scripted({ invoke: (skill) => skill === 'guicai', card: (req) => req.candidates.find((c) => c.id === spadeNew.id) ?? null }).agent;
    xq2.agent = silent;
    const jj: { who: Player; pattern: string; good: boolean; reason: string; card?: Card } = { who: xq2, pattern: '.|heart', good: true, reason: 'test' };
    await m.room.judge(jj);
    expect(jj.card?.id).toBe(spadeNew.id);
    expect(judgeGood(jj, m.room)).toBe(true);
    const jf = m.notes.filter((n) => n.type === Notify.JudgeFinished).map((n) => n.payload as { good: boolean; effectiveSuit?: Suit; card?: Card })[0]!;
    expect(jf).toMatchObject({ good: true, effectiveSuit: Suit.Heart });
    expect(jf.card?.suit).toBe(Suit.Spade);
    expect(logEntries(Notify.JudgeFinished, jf)[0]?.text).toContain('♥6');
    // 不是天妒持有者：牌进弃牌堆但实体牌仍是黑桃
    expect(m.room.discardPile.map((c) => c.id)).toContain(spadeNew.id);
    expect(spadeNew.suit).toBe(Suit.Spade);
    expect(m.room.effectiveSuit(spadeNew, third)).toBe(Suit.Spade);
    void xiao;

    // 天妒（郭嘉）照常获得判定牌：普通判定黑桃仍为黑桃，不被红颜全局污染
    const t = makeTable(2);
    const guo = at(t.players, 0);
    const other2 = at(t.players, 1);
    landGeneral(guo, 'guojia');
    guo.agent = scripted({ invoke: (skill) => skill === 'tiandu' }).agent;
    const [top] = stack(t.room, [['slash', Suit.Spade, 9]]);
    const gj: { who: Player; pattern: string; good: boolean; reason: string; card?: Card } = { who: guo, pattern: '.|black', good: true, reason: 'test' };
    await t.room.judge(gj);
    expect(gj.card?.id).toBe(top!.id);
    expect(guo.hand.map((c) => c.id)).toEqual([top!.id]);
    expect(room.effectiveSuit(top!, other2)).toBe(Suit.Spade);
    expect(top!.suit).toBe(Suit.Spade);
  });
});

describe('曹丕 · 行殇', () => {
  it('其他角色死亡时可选获得手牌/装备/判定区全部牌（Death 在 bury 前，Died 在行殇后）；拒绝/无牌不询问；AI 发动；日志不泄暗手牌', async () => {
    const { room, players, notes } = makeTable(2, 1, ['曹丕', '死者']);
    const cao = at(players, 0);
    const victim = at(players, 1);
    landGeneral(cao, 'caopi');
    cao.agent = scripted({ invoke: (skill) => skill === 'xingshang' }).agent;
    const h1 = give(room, victim, 'peach', Suit.Heart, 3);
    const h2 = give(room, victim, 'slash', Suit.Spade, 4);
    const w = equip(room, victim, 'Crossbow', EquipSlot.Weapon, Suit.Club, 1);
    const j = give(room, victim, 'indulgence', Suit.Club, 6, CardType.Trick, Place.DelayedTrick);
    await killPlayer(room, victim);
    expect(cao.hand.map((c) => c.id)).toEqual(expect.arrayContaining([h1.id, h2.id, w.id, j.id]));
    expect(cao.hand).toHaveLength(4);
    expect(victim.hand).toEqual([]);
    expect(victim.equips.size).toBe(0);
    expect(victim.judgeZone).toEqual([]);
    const skillLine = used(notes, 'xingshang')[0];
    expect(skillLine?.detail).toMatchObject({ target: victim, handCount: 2, equips: [w], judgeZone: [j] });
    const iUse = notes.findIndex((n) => n.type === Notify.SkillUsed && (n.payload as { skill?: string }).skill === 'xingshang');
    const iDied = notes.findIndex((n) => n.type === Notify.Died);
    expect(iUse).toBeGreaterThanOrEqual(0);
    expect(iDied).toBeGreaterThan(iUse);
    expect((notes[iDied]?.payload as { thrownCards?: unknown[] }).thrownCards).toEqual([]);
    const text = logEntries(Notify.SkillUsed, skillLine!)[0]?.text ?? '';
    expect(text).toBe('曹丕 发动【行殇】，获得 死者 的所有牌：手牌 2 张、装备区 【诸葛连弩】♣A、判定区 【乐不思蜀】♣6');
    expect(text).not.toContain('【桃】');
    expect(text).not.toContain('【杀】');
    expect(logEntries(Notify.Died, notes[iDied]?.payload)[0]?.text ?? '').not.toMatch(/undefined|NaN/);

    // 拒绝：不拿，死者牌正常弃置，thrownCards 列出全部
    const b = makeTable(2);
    const cao2 = at(b.players, 0);
    const v2 = at(b.players, 1);
    landGeneral(cao2, 'caopi');
    cao2.agent = scripted({ invoke: () => false }).agent;
    give(b.room, v2, 'peach', Suit.Heart, 3);
    equip(b.room, v2, 'Crossbow', EquipSlot.Weapon, Suit.Club, 1);
    await killPlayer(b.room, v2);
    expect(cao2.hand).toEqual([]);
    expect(used(b.notes, 'xingshang')).toEqual([]);
    expect(askedSkills(b.notes)).toEqual(['xingshang']);
    expect((b.notes.find((n) => n.type === Notify.Died)?.payload as { thrownCards?: unknown[] }).thrownCards).toHaveLength(2);

    // 无牌死者：不询问；曹丕自己死亡不触发
    const c = makeTable(2);
    const cao3 = at(c.players, 0);
    const v3 = at(c.players, 1);
    landGeneral(cao3, 'caopi');
    cao3.agent = scripted({ invoke: () => true }).agent;
    await killPlayer(c.room, v3);
    expect(askedSkills(c.notes)).toEqual([]);
    expect(used(c.notes, 'xingshang')).toEqual([]);
    const d = makeTable(2);
    const cao4 = at(d.players, 0);
    const v4 = at(d.players, 1);
    landGeneral(cao4, 'caopi');
    give(d.room, cao4, 'peach', Suit.Heart, 3);
    cao4.agent = scripted({ invoke: () => true }).agent;
    await killPlayer(d.room, cao4);
    expect(askedSkills(d.notes)).toEqual([]);
    expect(v4.hand).toEqual([]);
    expect(await new AiAgent().askForSkillInvoke(cao3, 'xingshang')).toBe(true);
  });
});

describe('孙尚香 · 枭姬', () => {
  it('失去装备区牌逐次可选摸两张：弃置/顺手/替换装备均触发；失去手牌/判定区不触发；拒绝不摸；一次多张装备按张数逐次摸；AI 发动', async () => {
    // 弃置装备 → 摸2
    const a = makeTable(2);
    const sun = at(a.players, 0);
    landGeneral(sun, 'sunshangxiang');
    sun.agent = scripted({ invoke: (skill) => skill === 'xiaoji' }).agent;
    const w = equip(a.room, sun, 'Crossbow', EquipSlot.Weapon, Suit.Club, 1);
    stack(a.room, [['peach', Suit.Heart, 3], ['jink', Suit.Heart, 4], ['slash', Suit.Spade, 5]]);
    await a.room.discardCards(sun, [w], { reason: MoveReason.Discard, playerId: 'test' });
    expect(sun.hand).toHaveLength(2);
    expect(used(a.notes, 'xiaoji')).toHaveLength(1);
    expect(used(a.notes, 'xiaoji')[0]?.detail).toMatchObject({ index: 1, total: 1 });

    // 顺手牵羊拿走装备 → 摸2；失去判定区牌/手牌不触发
    const b = makeTable(2);
    const s2 = at(b.players, 0);
    const thief = at(b.players, 1);
    landGeneral(s2, 'sunshangxiang');
    s2.agent = scripted({ invoke: () => true }).agent;
    const armor = equip(b.room, s2, 'EightDiagram', EquipSlot.Armor, Suit.Spade, 2);
    const ind = give(b.room, s2, 'indulgence', Suit.Club, 6, CardType.Trick, Place.DelayedTrick);
    const handCard = give(b.room, s2, 'peach', Suit.Heart, 3);
    stack(b.room, [['jink', Suit.Heart, 4], ['slash', Suit.Spade, 5]]);
    const snatch = give(b.room, thief, 'snatch', Suit.Spade, 3, CardType.Trick);
    thief.phase = Phase.Play;
    thief.agent = scripted({ chosen: (req) => req.visible.find((c) => c.id === armor.id) ?? req.visible[0] ?? null }).agent;
    await b.room.useCard({ from: thief, card: snatch, to: [s2], reason: CardUseReason.Play });
    expect(thief.hand.map((c) => c.id)).toContain(armor.id);
    expect(s2.hand.map((c) => c.id)).toContain(handCard.id);
    expect(s2.hand).toHaveLength(3); // 原桃 + 枭姬摸2
    expect(used(b.notes, 'xiaoji')).toHaveLength(1);
    // 失去手牌 / 判定区牌 → 不再触发
    await b.room.discardCards(s2, [handCard], { reason: MoveReason.Discard, playerId: 'test' });
    await b.room.discardCards(s2, [ind], { reason: MoveReason.Discard, playerId: 'test' });
    expect(used(b.notes, 'xiaoji')).toHaveLength(1);

    // 替换装备：旧武器被新武器替换 → 只触发一次摸2
    const c = makeTable(2);
    const s3 = at(c.players, 0);
    landGeneral(s3, 'sunshangxiang');
    s3.agent = scripted({ invoke: () => true }).agent;
    const oldWeapon = equip(c.room, s3, 'Crossbow', EquipSlot.Weapon, Suit.Club, 1);
    const newWeapon = give(c.room, s3, 'QinggangSword', Suit.Spade, 6, CardType.Equip);
    stack(c.room, [['peach', Suit.Heart, 3], ['jink', Suit.Heart, 4], ['slash', Suit.Spade, 5]]);
    s3.phase = Phase.Play;
    await c.room.useCard({ from: s3, card: newWeapon, to: [], reason: CardUseReason.Play });
    expect(s3.equips.get(EquipSlot.Weapon)?.id).toBe(newWeapon.id);
    expect(s3.hand).toHaveLength(2);
    expect(used(c.notes, 'xiaoji')).toHaveLength(1);
    expect(c.room.discardPile.map((x) => x.id)).toContain(oldWeapon.id);

    // 一次移动失去 2 张装备 → 逐张询问/每次摸2（共4）；中途拒绝一次只拿2
    const d = makeTable(2);
    const s4 = at(d.players, 0);
    landGeneral(s4, 'sunshangxiang');
    let n = 0;
    const ag = scripted({ invoke: (skill) => (skill === 'xiaoji' ? (n += 1) === 1 : false) });
    s4.agent = ag.agent;
    const e1 = equip(d.room, s4, 'Crossbow', EquipSlot.Weapon, Suit.Club, 1);
    const e2 = equip(d.room, s4, 'EightDiagram', EquipSlot.Armor, Suit.Spade, 2);
    stack(d.room, [['peach', Suit.Heart, 3], ['jink', Suit.Heart, 4]]);
    await moveCardsAtomic(d.room, {
      cardIds: [e1.id, e2.id],
      from: s4,
      fromPlace: Place.Equip,
      toPlace: Place.DiscardPile,
      reason: { reason: MoveReason.Discard, playerId: 'test' },
    });
    expect(s4.equips.size).toBe(0);
    expect(askedSkills(d.notes).filter((x) => x === 'xiaoji')).toHaveLength(2);
    expect(s4.hand).toHaveLength(2); // 第一次同意摸2，第二次拒绝
    expect(used(d.notes, 'xiaoji')).toHaveLength(1);
    expect(await new AiAgent().askForSkillInvoke(s4, 'xiaoji')).toBe(true);
  });
});

describe('陆逊 · 连营（旧经典，不做度势）', () => {
  it('失去最后手牌后可选摸1：最后一张【杀】使用/【闪】打出/【桃】使用/弃置/给牌/被顺拆；多张同失一次；失去最后装备或仍有手牌不触发；AI 发动', async () => {
    // 使用最后一张杀 → 触发摸1（牌堆顶可控，摸到可继续用）
    const a = makeTable(2);
    const luxun = at(a.players, 0);
    const target = at(a.players, 1);
    landGeneral(luxun, 'luxun');
    expect(luxun.hasSkill('qianxun')).toBe(true);
    expect(luxun.hasSkill('lianying')).toBe(true);
    luxun.agent = scripted({ invoke: (skill) => skill === 'lianying' }).agent;
    target.agent = silent;
    target.maxHp = 10;
    target.setHp(10);
    const slash = give(a.room, luxun, 'slash', Suit.Spade, 7);
    const [next1, next2] = stack(a.room, [['slash', Suit.Club, 9], ['peach', Suit.Heart, 3]]);
    luxun.phase = Phase.Play;
    await a.room.useCard({ from: luxun, card: slash, to: [target], reason: CardUseReason.Play });
    expect(luxun.hand.map((c) => c.id)).toEqual([next1!.id]); // 摸1，且摸牌本身不再次触发
    expect(used(a.notes, 'lianying')).toHaveLength(1);
    expect(askedSkills(a.notes)).toEqual(['lianying']);
    await a.room.useCard({ from: luxun, card: next1!, to: [target], reason: CardUseReason.Play });
    expect(luxun.hand.map((c) => c.id)).toEqual([next2!.id]); // 再失去最后一张又触发摸1（牌堆第二张桃）
    expect(used(a.notes, 'lianying')).toHaveLength(2);

    // 打出最后一张【闪】→ 触发
    const b = makeTable(2);
    const l2 = at(b.players, 0);
    const atk = at(b.players, 1);
    landGeneral(l2, 'luxun');
    l2.agent = scripted({ invoke: (skill) => skill === 'lianying', card: (req) => req.candidates[0] ?? null }).agent;
    atk.agent = silent;
    const jink = give(b.room, l2, 'jink', Suit.Heart, 2);
    const atkSlash = give(b.room, atk, 'slash', Suit.Spade, 8);
    stack(b.room, [['peach', Suit.Heart, 3]]);
    atk.phase = Phase.Play;
    await b.room.useCard({ from: atk, card: atkSlash, to: [l2], reason: CardUseReason.Play });
    expect(l2.hp).toBe(3); // 陆逊 3/3，未受伤
    expect(l2.hand.map((c) => c.id)).not.toContain(jink.id);
    expect(l2.hand).toHaveLength(1);
    expect(l2.hand[0]?.objectName).toBe('peach');
    expect(used(b.notes, 'lianying')).toHaveLength(1);

    // 弃置最后手牌 → 触发；仍有其他手牌不触发；失去最后装备不触发
    const c = makeTable(2);
    const l3 = at(c.players, 0);
    landGeneral(l3, 'luxun');
    l3.agent = scripted({ invoke: () => true }).agent;
    const c1 = give(c.room, l3, 'peach', Suit.Heart, 3);
    const c2 = give(c.room, l3, 'jink', Suit.Diamond, 4);
    stack(c.room, [['slash', Suit.Spade, 5]]);
    await c.room.discardCards(l3, [c1], { reason: MoveReason.Discard, playerId: 'test' });
    expect(l3.hand.map((x) => x.id)).toEqual([c2.id]);
    expect(used(c.notes, 'lianying')).toEqual([]); // 还有一张
    await c.room.discardCards(l3, [c2], { reason: MoveReason.Discard, playerId: 'test' });
    expect(l3.hand).toHaveLength(1); // 摸1
    expect(used(c.notes, 'lianying')).toHaveLength(1);
    // 失去最后装备不触发
    const d = makeTable(2);
    const l4 = at(d.players, 0);
    landGeneral(l4, 'luxun');
    l4.agent = scripted({ invoke: () => true }).agent;
    const eq = equip(d.room, l4, 'Crossbow', EquipSlot.Weapon, Suit.Club, 1);
    stack(d.room, [['peach', Suit.Heart, 3]]);
    await d.room.discardCards(l4, [eq], { reason: MoveReason.Discard, playerId: 'test' });
    expect(l4.hand).toEqual([]);
    expect(askedSkills(d.notes)).toEqual([]);
    expect(used(d.notes, 'lianying')).toEqual([]);

    // 一次移动失去两张最后手牌 → 只触发一次摸1；拒绝不摸
    const e = makeTable(2);
    const l5 = at(e.players, 0);
    landGeneral(l5, 'luxun');
    l5.agent = scripted({ invoke: () => true }).agent;
    const m1 = give(e.room, l5, 'peach', Suit.Heart, 3);
    const m2 = give(e.room, l5, 'jink', Suit.Diamond, 4);
    stack(e.room, [['slash', Suit.Spade, 5]]);
    await moveCardsAtomic(e.room, {
      cardIds: [m1.id, m2.id],
      from: l5,
      fromPlace: Place.Hand,
      toPlace: Place.DiscardPile,
      reason: { reason: MoveReason.Discard, playerId: 'test' },
    });
    expect(l5.hand).toHaveLength(1);
    expect(askedSkills(e.notes)).toEqual(['lianying']);
    expect(used(e.notes, 'lianying')).toHaveLength(1);
    const f = makeTable(2);
    const l6 = at(f.players, 0);
    landGeneral(l6, 'luxun');
    l6.agent = scripted({ invoke: () => false }).agent;
    const only = give(f.room, l6, 'peach', Suit.Heart, 3);
    stack(f.room, [['slash', Suit.Spade, 5]]);
    await f.room.discardCards(l6, [only], { reason: MoveReason.Discard, playerId: 'test' });
    expect(l6.hand).toEqual([]);
    expect(used(f.notes, 'lianying')).toEqual([]);
    expect(await new AiAgent().askForSkillInvoke(l6, 'lianying')).toBe(true);

    // 给牌 / 被顺手 / 被过河拆桥暗抽最后一张手牌均触发
    const g = makeTable(3);
    const l7 = at(g.players, 0);
    const thief = at(g.players, 1);
    const recipient = at(g.players, 2);
    landGeneral(l7, 'luxun');
    l7.agent = scripted({ invoke: () => true }).agent;
    const gift = give(g.room, l7, 'peach', Suit.Heart, 3);
    stack(g.room, [['jink', Suit.Diamond, 4], ['jink', Suit.Club, 5], ['jink', Suit.Spade, 6]]);
    await obtainCard(g.room, recipient, gift, { reason: MoveReason.Give, playerId: l7.name });
    expect(l7.hand).toHaveLength(1);
    expect(used(g.notes, 'lianying')).toHaveLength(1);
    // 陆逊同时有锁定谦逊：不能被【顺手牵羊】指定（真实交互边界），但可被【过河拆桥】暗抽最后手牌
    const snatch = give(g.room, thief, 'snatch', Suit.Spade, 3, CardType.Trick);
    expect(canSelectTarget(g.room, thief, snatch, [], l7)).toBe(false);
    const dismantle = give(g.room, thief, 'dismantlement', Suit.Spade, 4, CardType.Trick);
    thief.agent = scripted({ chosen: () => null }).agent; // 暗抽：不指定可见牌，由引擎从手牌随机抽（此时仅一张）
    thief.phase = Phase.Play;
    await g.room.useCard({ from: thief, card: dismantle, to: [l7], reason: CardUseReason.Play });
    expect(l7.hand).toHaveLength(1); // 被拆暗抽最后一张后连营摸1
    expect(used(g.notes, 'lianying')).toHaveLength(2);
  });
});

describe('批2b固定种子全 AI 对局收敛', () => {
  it('2人/5人全 AI 含新技能多局跑到终局（不死锁）', async () => {
    for (const [count, seeds] of [[2, [11, 29, 43]], [5, [7, 19]]] as const) {
      for (const seed of seeds) {
        const room = new Room({ seed, presenter: { onNotify() {} }, turnLimit: 1500 });
        const ps: Player[] = [];
        for (let s = 0; s < count; s += 1) ps.push(room.addPlayer(new Player(s, s, s === 0 ? '人' : `AI${s}`, 4, new AiAgent())));
        await startSession(room, ps);
        expect(room.players.some((p) => !p.alive), `seed=${seed}`).toBe(true);
      }
    }
  });
});
