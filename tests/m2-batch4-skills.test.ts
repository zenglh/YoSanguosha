import { describe, expect, it } from 'vitest';
import { AiAgent } from '../src/ai/ai-agent';
import {
  CardType, CardUseReason, EquipSlot, HandlingMethod, Notify, MoveReason, Phase, Place, Player, Role, Room, Suit,
  buildStandardDeck, canSelectTarget, landGeneral, playPhases, startSession,
} from '../src/engine';
import type { Agent, Card, CardChoiceRequest, CardRequest, ChoiceRequest, DiscardRequest, Presenter } from '../src/engine';
import { formatLog, logEntries } from '../src/shared/log';

interface Note { readonly type: Notify; readonly payload: unknown }
function table(count = 2, seed = 41) {
  const notes: Note[] = [];
  const presenter: Presenter = { onNotify: (type, payload) => void notes.push({ type, payload }) };
  const room = new Room({ seed, presenter, turnLimit: 600 });
  const players: Player[] = [];
  for (let s = 0; s < count; s += 1) players.push(room.addPlayer(new Player(s, s, s === 0 ? 'P0' : `P${s}`, 4, new AiAgent())));
  room.setDrawPile(buildStandardDeck(room, 108));
  return { room, players, notes };
}
const at = (ps: readonly Player[], i: number): Player => { const p = ps[i]; if (!p) throw new Error('no player'); return p; };
const silent: Agent = {
  askForCard: async () => null, askForUseCard: async () => null, askForChoice: async (_p, r: ChoiceRequest) => r.choices[0] ?? '',
  askForPlayerChosen: async () => null, askForSkillInvoke: async () => false,
  askForDiscard: async (_p, r: DiscardRequest) => r.candidates.slice(0, r.count),
  askForCardChosen: async (_p, r: CardChoiceRequest) => r.visible[0] ?? null,
};
interface Opts { invoke?: (skill: string, data?: unknown) => boolean; discard?: (req: DiscardRequest) => Card[]; cards?: (req: CardRequest) => Card | null; choice?: (req: ChoiceRequest) => string; }
const scripted = (opts: Opts = {}) => {
  const invoked: string[] = []; const discards: DiscardRequest[] = [];
  const agent: Agent = {
    ...silent,
    askForSkillInvoke: async (_p, skill, data) => { invoked.push(skill); return opts.invoke ? opts.invoke(skill, data) : false; },
    askForDiscard: async (_p, req) => { discards.push(req); return opts.discard ? opts.discard(req) : req.candidates.slice(0, req.count); },
    askForCard: async (_p, req) => (opts.cards ? opts.cards(req) : (req.candidates[0] ?? null)),
    askForChoice: async (_p, req) => (opts.choice ? opts.choice(req) : (req.choices[0] ?? '')),
  };
  return { agent, invoked, discards };
};
const give = (room: Room, p: Player, name: string, suit: Suit = Suit.Spade, n = 7, type: CardType = CardType.Basic, place: Place = Place.Hand): Card => {
  const c = room.createCard(name, suit, n, type); p.addCard(c, place); room.setCardMapping(c.id, p, place); return c;
};
const wear = (room: Room, p: Player, name: string, slot: EquipSlot, suit: Suit = Suit.Diamond, n = 5): Card => {
  const c = room.createCard(name, suit, n, CardType.Equip); p.equip(c, slot); room.setCardMapping(c.id, p, Place.Equip); return c;
};
const stack = (room: Room, specs: Array<[string, Suit, number]>) => { const cards = specs.map(([name, suit, n]) => room.createCard(name, suit, n, CardType.Basic)); room.setDrawPile(cards); return [...cards]; };
const notesOf = (notes: readonly Note[], type: Notify) => notes.filter((n) => n.type === type).map((n) => n.payload as Record<string, unknown>);
const used = (notes: readonly Note[], skill: string) => notesOf(notes, Notify.SkillUsed).filter((p) => p.skill === skill);

describe('倾国 / 龙胆 / 武圣 / 急救 响应转化', () => {
  it('倾国：无真闪可用黑手牌当闪抵消杀，黑色装备不能转化；有真闪时AI先用真闪；日志明示倾国与子牌', async () => {
    const a = table(2, 43); const zj = at(a.players, 0); const atk = at(a.players, 1);
    landGeneral(zj, 'zhenji');
    const black = give(a.room, zj, 'slash', Suit.Club, 9);
    // P4A-R1：AI 响应式 ViewAs 只在有低值源牌时发动（此时手里有黑色【杀】）；有真闪时先用真闪
    const ai = new AiAgent();
    expect(await ai.askForSkillInvoke(zj, 'qingguo', { hasReal: true })).toBe(false);
    expect(await ai.askForSkillInvoke(zj, 'qingguo', { hasReal: false })).toBe(true);
    const s = scripted({ invoke: (skill) => skill === 'qingguo', discard: (req) => [req.candidates.find((c) => c.id === black.id)!] });
    zj.agent = s.agent; atk.agent = silent; atk.phase = Phase.Play;
    const slash = give(a.room, atk, 'slash', Suit.Spade, 8);
    await a.room.useCard({ from: atk, card: slash, to: [zj], reason: CardUseReason.Play });
    expect(zj.hp).toBe(zj.maxHp); expect(zj.hand).toHaveLength(0); expect(a.room.discardPile.map((c) => c.id)).toContain(black.id);
    const responded = notesOf(a.notes, Notify.CardResponded).find((p) => p.player === zj)!;
    expect(responded.card).toMatchObject({ objectName: 'jink', viewAsSkill: 'qingguo' });
    expect(responded.skill).toBe('qingguo');
    const line = logEntries(Notify.CardResponded, responded)[0]?.text ?? '';
    expect(line).toContain('发动【倾国】'); expect(line).toContain('当作【闪】'); expect(line).toContain('【杀】♣9');
    expect(logEntries(Notify.CardUsed, { player: zj, card: responded.card, targets: [], subcards: [black] })[0]?.text).toContain('倾国转化');
    // 装备区黑色牌不进入倾国候选（此时手牌已被响应消耗光；只剩黑色装备也不能转化）
    wear(a.room, zj, 'RenwangShield', EquipSlot.Armor, Suit.Club, 2);
    expect(zj.equips.size).toBe(1);
    expect(await ai.askForSkillInvoke(zj, 'qingguo', { hasReal: false })).toBe(false); // 只有黑色装备：不烧装备
    // 未装备区不影响：ask provide candidates only hand
    expect(a.room.canProvide(zj, 'jink')).toBe(false);
  });

  it('龙胆双向：闪当杀主动候选并计次；杀当闪响应；真杀存在时AI不抢转', async () => {
    const a = table(2, 47); const zy = at(a.players, 0); const t = at(a.players, 1);
    landGeneral(zy, 'zhaoyun');
    const jink = give(a.room, zy, 'jink', Suit.Diamond, 9);
    zy.phase = Phase.Play; t.agent = silent; zy.agent = silent;
    const cand = a.room.usableCardsOf(zy).find((c) => c.card.objectName === 'slash' && c.card.viewAsSkill === 'longdan');
    expect(cand).toBeDefined();
    expect(cand!.card.subcards).toEqual([jink.id]);
    await a.room.useCard({ from: zy, card: cand!.card, to: [t], reason: CardUseReason.Play });
    expect(t.hp).toBe(3); expect(zy.slashCount()).toBe(1); // 虚拟杀按牌型计次
    expect(a.room.discardPile.map((c) => c.id)).toContain(jink.id);
    const usedLine = logEntries(Notify.CardUsed, { player: zy, card: cand!.card, targets: [t], subcards: [jink] })[0]?.text ?? '';
    expect(usedLine).toContain('龙胆转化'); expect(usedLine).toContain('【闪】♦9');

    // 杀当闪响应
    const b = table(2);
    const z2 = at(b.players, 0); const atk = at(b.players, 1);
    landGeneral(z2, 'zhaoyun');
    const slashCard = give(b.room, z2, 'slash', Suit.Club, 10);
    // P4A-R1：手里有低值黑色【杀】作源牌时可发动；有真杀（真实响应牌）时仍先用真实牌
    const ai = new AiAgent();
    expect(await ai.askForSkillInvoke(z2, 'longdan', { hasReal: true })).toBe(false);
    expect(await ai.askForSkillInvoke(z2, 'longdan', { hasReal: false })).toBe(true);
    z2.agent = scripted({ invoke: () => true, discard: () => [slashCard] }).agent; atk.agent = silent; atk.phase = Phase.Play;
    const atkSlash = give(b.room, atk, 'slash', Suit.Spade, 6);
    await b.room.useCard({ from: atk, card: atkSlash, to: [z2], reason: CardUseReason.Play });
    expect(z2.hp).toBe(4);
    expect(notesOf(b.notes, Notify.CardResponded).some((p) => p.player === z2 && (p.card as Card).viewAsSkill === 'longdan' && (p.card as Card).objectName === 'jink')).toBe(true);
  });

  it('武圣：红手牌/红装备区均可主动当杀（装备离区），也能响应求杀；黑牌不可', async () => {
    const a = table(2, 53); const gy = at(a.players, 0); const t = at(a.players, 1);
    landGeneral(gy, 'guanyu'); t.agent = silent; gy.phase = Phase.Play; gy.agent = silent;
    const redHand = give(a.room, gy, 'peach', Suit.Heart, 3);
    const black = give(a.room, gy, 'slash', Suit.Spade, 8);
    const redEquip = wear(a.room, gy, 'ZhuaHuangFeiDian', EquipSlot.DefensiveHorse, Suit.Heart, 13);
    const cands = a.room.usableCardsOf(gy).filter((c) => c.card.viewAsSkill === 'wusheng');
    expect(cands.map((c) => c.card.subcards?.[0]).sort()).toEqual([redHand.id, redEquip.id].sort());
    expect(cands.some((c) => c.card.subcards?.includes(black.id))).toBe(false);
    // 用红色装备区牌当杀：离区、真实消耗
    const equipCand = cands.find((c) => c.card.subcards?.[0] === redEquip.id)!;
    await a.room.useCard({ from: gy, card: equipCand.card, to: [t], reason: CardUseReason.Play });
    expect(gy.equips.size).toBe(0); expect(t.hp).toBe(3); expect(gy.slashCount()).toBe(1);
    expect(a.room.discardPile.map((c) => c.id)).toContain(redEquip.id);
    // 响应求杀：仅红手牌 (black slash not eligible)
    const b = table(2);
    const g2 = at(b.players, 0);
    landGeneral(g2, 'guanyu');
    give(b.room, g2, 'slash', Suit.Spade, 5);
    const heart = give(b.room, g2, 'jink', Suit.Diamond, 6);
    const s2 = scripted({ invoke: (skill) => skill === 'wusheng', discard: (req) => [req.candidates.find((c) => c.id === heart.id)!] });
    g2.agent = s2.agent;
    const provided = await b.room.respondCard(g2, { pattern: 'slash', prompt: 'duel-slash', candidates: g2.matchingCards('slash', HandlingMethod.Response), method: 'response' });
    expect(provided?.objectName).toBe('slash'); expect(provided?.viewAsSkill).toBe('wusheng'); expect(provided?.subcards).toEqual([heart.id]);
  });

  it('急救：回合外红色手牌/红装备可当桃救己方；自己回合内不可；AI不救明确敌方', async () => {
    const a = table(3, 59); const ht = at(a.players, 0); const victim = at(a.players, 1); const other = at(a.players, 2);
    landGeneral(ht, 'huatuo'); ht.setHp(3); victim.setHp(1);
    give(a.room, ht, 'jink', Suit.Diamond, 4);
    wear(a.room, ht, 'ChiTu', EquipSlot.OffensiveHorse, Suit.Heart, 5);
    let call = 0;
    ht.agent = scripted({ invoke: (skill, data) => skill === 'jijiu' && (data as { beneficiary?: Player })?.beneficiary === victim, discard: (req) => [req.candidates[call++ === 0 ? 0 : 1] ?? req.candidates[0]!] }).agent;
    victim.agent = silent; other.agent = silent; a.room.currentPlayer = other;
    // 伤害来源 other，当前回合是 other（非华佗回合）
    await a.room.damage({ from: other, to: victim, damage: 1, nature: 'normal', chain: false });
    // 一次桃即可救回 hp1→1? hp0→1
    expect(victim.alive).toBe(true); expect(victim.hp).toBe(1);
    expect(ht.hand.length + ht.equips.size).toBeLessThan(2); // 消耗了红牌
    const usedCard = notesOf(a.notes, Notify.CardUsed).find((p) => p.player === ht);
    expect(usedCard?.card).toMatchObject({ objectName: 'peach', viewAsSkill: 'jijiu' });
    const line = logEntries(Notify.CardUsed, usedCard!)[0]?.text ?? '';
    expect(line).toContain('使用了【桃】'); expect(line).toContain('急救转化'); expect(line).toContain('濒死救助');

    // 自己回合内：不能用红牌急救
    const b = table(3);
    const h2 = at(b.players, 0); const v2 = at(b.players, 1); const o2 = at(b.players, 2);
    landGeneral(h2, 'huatuo'); h2.setHp(3); v2.setHp(1);
    const red2 = give(b.room, h2, 'jink', Suit.Heart, 4);
    let jijiuAsked = 0;
    h2.agent = { ...silent, askForSkillInvoke: async (_p, skill) => { if (skill === 'jijiu') jijiuAsked += 1; return false; } };
    v2.agent = silent; o2.agent = silent; b.room.currentPlayer = h2;
    await b.room.damage({ from: o2, to: v2, damage: 1, nature: 'normal', chain: false });
    expect(v2.alive).toBe(false); expect(jijiuAsked).toBe(0); // 自己回合内 triggerable 直接不询问
    expect(h2.hand.map((c) => c.id)).toContain(red2.id);

    // AI 明确敌方不救：主公/反贼 5 人？用2人 Rebel 华佗救 Lord 敌方
    const c = table(2); const ht3 = at(c.players, 0); const lord = at(c.players, 1);
    landGeneral(ht3, 'huatuo'); ht3.role = Role.Rebel; lord.role = Role.Lord;
    expect(await new AiAgent().askForSkillInvoke(ht3, 'jijiu', { beneficiary: lord, hasReal: false })).toBe(false);
    expect(await new AiAgent().askForSkillInvoke(ht3, 'jijiu', { beneficiary: ht3, hasReal: false })).toBe(true);
  });
});

describe('八阵 / 看破 卧龙诸葛亮', () => {
  it('八阵：无防具视为八卦阵（判定红成功、日志来自八阵）；青釭剑无视；装备实防具后八阵失效且只能靠实际防具；虚拟防具不进装备区', async () => {
    const a = table(2, 61); const wl = at(a.players, 0); const atk = at(a.players, 1);
    landGeneral(wl, 'wolong');
    expect(wl.equips.size).toBe(0);
    stack(a.room, [['peach', Suit.Heart, 3]]);
    const s = scripted({ invoke: (skill) => skill === 'bazhen' });
    wl.agent = s.agent; atk.agent = silent; atk.phase = Phase.Play;
    const slash = give(a.room, atk, 'slash', Suit.Spade, 8);
    await a.room.useCard({ from: atk, card: slash, to: [wl], reason: CardUseReason.Play });
    expect(wl.hp).toBe(wl.maxHp); expect(s.invoked).toContain('bazhen');
    expect(used(a.notes, 'bazhen')[0]?.detail).toMatchObject({ phase: 'invoke' });
    const resp = notesOf(a.notes, Notify.CardResponded).find((p) => p.player === wl)!;
    expect(resp.skill).toBe('bazhen');
    expect(logEntries(Notify.CardResponded, resp)[0]?.text).toContain('【八阵】');
    expect(wl.equips.size).toBe(0); // 虚拟防具不落装备区，不可被拆顺

    // 青釭剑无视八阵：不询问、不判定
    const b = table(2);
    const w2 = at(b.players, 0); const a2 = at(b.players, 1);
    landGeneral(w2, 'wolong');
    wear(b.room, a2, 'QinggangSword', EquipSlot.Weapon, Suit.Spade, 6);
    b.room.currentPlayer = a2;
    const s2 = scripted({ invoke: () => true });
    w2.agent = s2.agent; a2.agent = silent; a2.phase = Phase.Play;
    stack(b.room, [['peach', Suit.Heart, 3]]);
    const sl2 = give(b.room, a2, 'slash', Suit.Spade, 9);
    await b.room.useCard({ from: a2, card: sl2, to: [w2], reason: CardUseReason.Play });
    expect(w2.hp).toBe(w2.maxHp - 1); expect(s2.invoked).not.toContain('bazhen'); expect(used(b.notes, 'bazhen')).toEqual([]);

    // 装备实际防具（仁王盾）后八阵失效：黑杀由仁王盾无效，不询问八阵
    const c = table(2);
    const w3 = at(c.players, 0); const a3 = at(c.players, 1);
    landGeneral(w3, 'wolong');
    const armor = wear(c.room, w3, 'RenwangShield', EquipSlot.Armor, Suit.Club, 2);
    c.room.currentPlayer = a3;
    const s3 = scripted({ invoke: () => true });
    w3.agent = s3.agent; a3.agent = silent; a3.phase = Phase.Play;
    const sl3 = give(c.room, a3, 'slash', Suit.Spade, 8);
    await c.room.useCard({ from: a3, card: sl3, to: [w3], reason: CardUseReason.Play });
    expect(w3.hp).toBe(w3.maxHp); expect(s3.invoked).not.toContain('bazhen'); expect(used(c.notes, 'bazhen')).toEqual([]);
    expect(w3.equips.get(EquipSlot.Armor)?.id).toBe(armor.id);
  });

  it('看破：无真实无懈的黑手牌可当无懈（打破预筛），并在反无懈递归继续提供；日志明示看破', async () => {
    const a = table(2, 67); const enemy = at(a.players, 0); const wl = at(a.players, 1);
    landGeneral(wl, 'wolong');
    const black1 = give(a.room, wl, 'jink', Suit.Spade, 2);
    const black2 = give(a.room, wl, 'slash', Suit.Club, 6);
    const enemyNull = give(a.room, enemy, 'nullification', Suit.Diamond, 12, CardType.Trick);
    const ex = give(a.room, enemy, 'ex_nihilo', Suit.Heart, 7, CardType.Trick);
    let wolongCalls = 0;
    wl.agent = scripted({ invoke: (skill) => skill === 'kanpo', discard: (req) => [req.candidates[wolongCalls++] ?? req.candidates[0]!] }).agent;
    enemy.agent = { ...silent, askForCard: async (_p, req) => {
      if (req.context?.kind === 'nullify' && req.prompt === 'nullification-counter' && req.candidates.some((c) => c.id === enemyNull.id)) return enemyNull;
      return null;
    } };
    enemy.phase = Phase.Play; a.room.currentPlayer = enemy;
    const before = enemy.hand.length;
    await a.room.useCard({ from: enemy, card: ex, to: [enemy], reason: CardUseReason.Play });
    // 无中生有被看破的无懈抵消；敌方真无懈被第二张看破反制
    expect(enemy.hand.length).toBe(before - 2); // 用了无中生有、真无懈，未摸到牌
    const nullified = notesOf(a.notes, Notify.Nullified).filter((p) => (p.card as Card).viewAsSkill === 'kanpo');
    expect(nullified.length).toBe(2);
    const text = formatLog(logEntries(Notify.Nullified, nullified[0]!));
    expect(text).toContain('发动【看破】'); expect(text).toContain('当作【无懈可击】使用'); expect(text).not.toMatch(/kanpo|undefined/);
    expect(a.room.discardPile.map((c) => c.id)).toEqual(expect.arrayContaining([black1.id, black2.id, enemyNull.id]));
  });
});

describe('奇袭 / 国色 主动转化', () => {
  it('奇袭：黑色手牌/装备当拆桥，拆除目标装备；帷幕贾诩不可被黑色转化拆桥指定；子牌消耗离区', async () => {
    const a = table(3, 71); const gn = at(a.players, 0); const jia = at(a.players, 1); const t = at(a.players, 2);
    landGeneral(gn, 'ganning'); landGeneral(jia, 'jiaxu');
    const black = give(a.room, gn, 'jink', Suit.Spade, 2);
    const weapon = wear(a.room, gn, 'Crossbow', EquipSlot.Weapon, Suit.Club, 1);
    const armor = wear(a.room, t, 'EightDiagram', EquipSlot.Armor, Suit.Spade, 2);
    gn.phase = Phase.Play; gn.agent = silent; jia.agent = silent;
    t.agent = silent;
    const cand = a.room.usableCardsOf(gn).find((c) => c.card.viewAsSkill === 'qixi' && c.card.subcards?.[0] === weapon.id);
    expect(cand).toBeDefined();
    expect(canSelectTarget(a.room, gn, cand!.card, [], jia)).toBe(false); // 黑色锦囊→帷幕
    expect(canSelectTarget(a.room, gn, cand!.card, [], t)).toBe(true);
    // 选择目标装备：使用 agent 选择可见八卦阵
    gn.agent = { ...silent, askForCardChosen: async (_p, req) => req.visible.find((c) => c.id === armor.id) ?? null };
    await a.room.useCard({ from: gn, card: cand!.card, to: [t], reason: CardUseReason.Play });
    expect(gn.equips.size).toBe(0); expect(t.equips.size).toBe(0);
    expect(a.room.discardPile.map((c) => c.id)).toEqual(expect.arrayContaining([weapon.id, armor.id]));
    expect(black.id).toBeDefined();
    expect(logEntries(Notify.CardUsed, notesOf(a.notes, Notify.CardUsed).find((p) => (p.card as Card).viewAsSkill === 'qixi')!)[0]?.text).toContain('奇袭转化');
  });

  it('国色：方块手牌/装备当乐，置入目标判定区（虚拟延时锦囊）、判定重放与黑桃跳过、谦逊禁选；虚拟乐可被拆桥弃置', async () => {
    const a = table(2, 73); const dq = at(a.players, 0); const t = at(a.players, 1);
    landGeneral(dq, 'daqiao');
    const diamond = give(a.room, dq, 'jink', Suit.Diamond, 5);
    dq.phase = Phase.Play; dq.agent = silent; t.agent = silent;
    const cand = a.room.usableCardsOf(dq).find((c) => c.card.viewAsSkill === 'guose');
    expect(cand).toBeDefined(); expect(cand!.card).toMatchObject({ objectName: 'indulgence', type: CardType.Trick });
    await a.room.useCard({ from: dq, card: cand!.card, to: [t], reason: CardUseReason.Play });
    expect(t.judgeZone).toHaveLength(1);
    const virt = t.judgeZone[0]!;
    expect(virt).toMatchObject({ objectName: 'indulgence', id: cand!.card.id });
    expect(a.room.getCardPlace(virt.id)).toBe(Place.DelayedTrick);
    // P4B-02：子牌是虚拟延时锦囊的代价，生效期间停在专属保留区（Place.Special）；
    // 不进弃牌堆，因此不会被洗回牌堆重新摸到或当真实牌复用
    expect(a.room.getCardPlace(diamond.id)).toBe(Place.Special);
    expect(a.room.discardPile.map((c) => c.id)).not.toContain(diamond.id);
    // 第二张同目标不可选（已有同名乐）
    give(a.room, dq, 'peach', Suit.Diamond, 4, CardType.Basic);
    // 目标已有同名虚拟乐：不再有可选目标，国色候选消失
    expect(a.room.usableCardsOf(dq).some((c) => c.card.viewAsSkill === 'guose')).toBe(false);
    // 判定阶段重放：黑桃乐生效跳过 PLAY
    stack(a.room, [['slash', Suit.Spade, 8]]);
    await playPhases(a.room, t, [Phase.Judge]);
    expect(t.skippedPhases.has(Phase.Play)).toBe(true);
    expect(t.judgeZone).toHaveLength(0); // 虚拟乐结算完离开判定区，不重复移动子牌
    expect(notesOf(a.notes, Notify.JudgeFinished).some((p) => p.reason === 'indulgence')).toBe(true);
    // 结算完毕离区时保留区子牌才释放进弃牌堆（只此一份）
    expect(a.room.getCardPlace(diamond.id)).toBe(Place.DiscardPile);
    expect(a.room.discardPile.filter((c) => c.id === diamond.id)).toHaveLength(1);
    // 谦逊陆逊不可被国色指定
    const b = table(2);
    const dq2 = at(b.players, 0); const lu = at(b.players, 1);
    landGeneral(dq2, 'daqiao'); landGeneral(lu, 'luxun');
    give(b.room, dq2, 'jink', Suit.Diamond, 6); dq2.phase = Phase.Play;
    b.room.currentPlayer = dq2;
    const c2 = b.room.usableCardsOf(dq2).find((c) => c.card.viewAsSkill === 'guose');
    expect(c2).toBeUndefined(); // 唯一其他角色为陆逊被谦逊禁止，目标为空
    // 虚拟乐可被拆桥弃置
    const c = table(3);
    const dq3 = at(c.players, 0); const t3 = at(c.players, 1); const enemy = at(c.players, 2);
    landGeneral(dq3, 'daqiao'); give(c.room, dq3, 'jink', Suit.Diamond, 7); dq3.phase = Phase.Play; dq3.agent = silent; t3.agent = silent;
    const cc = c.room.usableCardsOf(dq3).find((x) => x.card.viewAsSkill === 'guose')!;
    await c.room.useCard({ from: dq3, card: cc.card, to: [t3], reason: CardUseReason.Play });
    const v = t3.judgeZone[0]!;
    await c.room.discardCards(t3, [v], { reason: MoveReason.Dismantle, playerId: enemy.name });
    expect(t3.judgeZone).toHaveLength(0);
    expect(c.room.getCardPlace(v.id)).toBe(Place.DiscardPile);
    // 被拆桥弃置：保留区里那张方块子牌随虚拟乐一起进弃牌堆且只一份
    const sub3 = c.room.discardPile.filter((x) => x.objectName === 'jink');
    expect(sub3).toHaveLength(1);
    expect(c.room.getCardPlace(sub3[0]!.id)).toBe(Place.DiscardPile);
  });
});

describe('乱击 / 双雄', () => {
  it('乱击：两张同花色手牌成虚拟万箭（多目标求闪/伤害/子牌消耗），异花色或装备不生成', async () => {
    const a = table(3, 79); const ys = at(a.players, 0); const t1 = at(a.players, 1); const t2 = at(a.players, 2);
    landGeneral(ys, 'yuanshao');
    const s1 = give(a.room, ys, 'slash', Suit.Spade, 8); const s2 = give(a.room, ys, 'jink', Suit.Spade, 9);
    give(a.room, ys, 'peach', Suit.Heart, 3);
    wear(a.room, ys, 'Crossbow', EquipSlot.Weapon, Suit.Spade, 1);
    ys.phase = Phase.Play; ys.agent = silent; t1.agent = silent; t2.agent = silent; a.room.currentPlayer = ys;
    const cands = a.room.usableCardsOf(ys).filter((c) => c.card.viewAsSkill === 'luanji');
    expect(cands).toHaveLength(1);
    expect(cands[0]!.card).toMatchObject({ objectName: 'archery_attack', type: CardType.Trick });
    expect([...(cands[0]!.card.subcards ?? [])].sort()).toEqual([s1.id, s2.id].sort());
    await a.room.useCard({ from: ys, card: cands[0]!.card, to: [], reason: CardUseReason.Play });
    expect(t1.hp).toBe(3); expect(t2.hp).toBe(3); expect(ys.hp).toBe(4);
    expect(a.room.discardPile.map((c) => c.id)).toEqual(expect.arrayContaining([s1.id, s2.id]));
    const cu = notesOf(a.notes, Notify.CardUsed).find((p) => (p.card as Card).viewAsSkill === 'luanji')!;
    const line = logEntries(Notify.CardUsed, cu)[0]?.text ?? '';
    expect(line).toContain('乱击转化'); expect(line).toContain('【杀】♠8'); expect(line).toContain('【闪】♠9');
    // 不同花色/仅装备同花色不可
    const b = table(2); const y2 = at(b.players, 0);
    landGeneral(y2, 'yuanshao'); give(b.room, y2, 'slash', Suit.Spade, 8); give(b.room, y2, 'jink', Suit.Club, 9);
    y2.phase = Phase.Play; b.room.currentPlayer = y2;
    expect(b.room.usableCardsOf(y2).some((c) => c.card.viewAsSkill === 'luanji')).toBe(false);
  });

  it('双雄：放弃摸牌判定并获得最终牌；红判→黑手牌当决斗、黑判→红手牌当决斗；同色不可；回合结束失效；日志', async () => {
    const a = table(3, 83); const yw = at(a.players, 0); const t = at(a.players, 1);
    landGeneral(yw, 'yanliangwenchou'); t.agent = silent; yw.agent = scripted({ invoke: (skill) => skill === 'shuangxiong' }).agent;
    const [judgeCard] = stack(a.room, [['peach', Suit.Heart, 3]]);
    // 留一张红桃与一张黑桃手牌用于后续转化测试
    const black = give(a.room, yw, 'slash', Suit.Spade, 8);
    const red = give(a.room, yw, 'peach', Suit.Heart, 4);
    await playPhases(a.room, yw, [Phase.Draw]);
    expect(yw.hand.map((c) => c.id)).toEqual(expect.arrayContaining([judgeCard!.id, black.id, red.id]));
    expect(yw.hand).toHaveLength(3); // 未摸2，只获得判定牌
    expect(used(a.notes, 'shuangxiong').map((u) => (u.detail as Record<string, unknown>).phase)).toEqual(['invoke', 'gain', 'mark']);
    expect(used(a.notes, 'shuangxiong')[2]?.detail).toMatchObject({ judgeColor: 'red' });
    expect(a.notes.some((n) => n.type === Notify.CardsDrawn && (n.payload as { player?: Player }).player === yw)).toBe(false);
    yw.phase = Phase.Play; a.room.currentPlayer = yw;
    const cands = a.room.usableCardsOf(yw).filter((c) => c.card.viewAsSkill === 'shuangxiong');
    expect(cands).toHaveLength(1); expect(cands[0]!.card).toMatchObject({ objectName: 'duel', type: CardType.Trick });
    expect(cands[0]!.card.subcards).toEqual([black.id]); // 红判→仅黑手牌可转化
    await a.room.useCard({ from: yw, card: cands[0]!.card, to: [t], reason: CardUseReason.Play });
    expect(t.hp).toBe(3); expect(a.room.discardPile.map((c) => c.id)).toContain(black.id);
    // 回合结束清标记
    await a.room.trigger('TurnEnd' as never, undefined as never, yw);
    expect(a.room.usableCardsOf(yw).some((c) => c.card.viewAsSkill === 'shuangxiong')).toBe(false);

    // 黑判→红手牌可转化、黑牌不可；改判最终黑桃归自己
    const b = table(2); const y2 = at(b.players, 0);
    landGeneral(y2, 'yanliangwenchou'); y2.agent = scripted({ invoke: (skill) => skill === 'shuangxiong' }).agent;
    const [bk] = stack(b.room, [['slash', Suit.Spade, 8]]);
    const hb = give(b.room, y2, 'jink', Suit.Club, 4);
    const hr = give(b.room, y2, 'peach', Suit.Heart, 5);
    await playPhases(b.room, y2, [Phase.Draw]);
    expect(y2.hand.map((c) => c.id)).toEqual(expect.arrayContaining([bk!.id, hb.id, hr.id]));
    expect(used(b.notes, 'shuangxiong')[2]?.detail).toMatchObject({ judgeColor: 'black' });
    y2.phase = Phase.Play; b.room.currentPlayer = y2;
    const c2 = b.room.usableCardsOf(y2).filter((c) => c.card.viewAsSkill === 'shuangxiong');
    expect(c2).toHaveLength(1); expect(c2[0]!.card.subcards).toEqual([hr.id]); // 黑判→仅红手牌可当决斗
    // AI 手牌>=2 才发动双雄
    const ai = new AiAgent();
    expect(await ai.askForSkillInvoke(y2, 'shuangxiong')).toBe(true);
  });
});

describe('批4固定种子全AI对局收敛', () => {
  it('2人/5人全AI 多种子终局（含新转化技能无死锁）', async () => {
    for (const [count, seeds] of [[2, [7, 31]], [5, [11, 23]]] as const) {
      for (const seed of seeds) {
        const room = new Room({ seed, presenter: { onNotify() {} }, turnLimit: 1600 });
        const ps: Player[] = [];
        for (let s = 0; s < count; s += 1) ps.push(room.addPlayer(new Player(s, s, s === 0 ? '人' : `AI${s}`, 4, new AiAgent())));
        await startSession(room, ps);
        expect(room.players.some((p) => !p.alive), `seed=${seed}`).toBe(true);
      }
    }
  }, 30000);
});
