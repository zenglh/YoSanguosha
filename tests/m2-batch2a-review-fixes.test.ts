import { describe, expect, it } from 'vitest';
import { AiAgent } from '../src/ai/ai-agent';
import {
  CardType, CardUseReason, EquipSlot, Notify, Phase, Place, Player, Role, Room, Suit, buildStandardDeck,
  landGeneral,
} from '../src/engine';
import type { Agent, Card, CardChoiceRequest, CardRequest, ChoiceRequest, DiscardRequest, Presenter } from '../src/engine';
import { logEntries } from '../src/shared/log';
import { askText } from './support/legacy-prompt-adapter';

interface Note { readonly type: Notify; readonly payload: unknown }
function table(count = 2, seed = 5) {
  const notes: Note[] = [];
  const presenter: Presenter = { onNotify: (type, payload) => void notes.push({ type, payload }) };
  const room = new Room({ seed, presenter, turnLimit: 500 });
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
const give = (room: Room, p: Player, name: string, suit: Suit = Suit.Heart, n = 7, type: CardType = CardType.Basic, place: Place = Place.Hand): Card => {
  const c = room.createCard(name, suit, n, type); p.addCard(c, place); room.setCardMapping(c.id, p, place); return c;
};
const wear = (room: Room, p: Player, name: string, slot: EquipSlot, suit: Suit = Suit.Club, n = 1): Card => {
  const c = room.createCard(name, suit, n, CardType.Equip); p.equip(c, slot); room.setCardMapping(c.id, p, Place.Equip); return c;
};
const scripted = (opts: { invoke?: (skill: string, data?: unknown) => boolean; card?: (req: CardRequest) => Card | null } = {}) => {
  const asked: string[] = [];
  const agent: Agent = {
    ...silent,
    askForCard: async (_p, req) => (opts.card ? opts.card(req) : (req.candidates[0] ?? null)),
    askForSkillInvoke: async (_p, skill, data) => { asked.push(skill); return opts.invoke ? opts.invoke(skill, data) : false; },
  };
  return { agent, asked };
};
const used = (notes: readonly Note[], skill: string) =>
  notes.filter((n) => n.type === Notify.SkillUsed).map((n) => n.payload as { player: Player; skill: string; detail: Record<string, unknown> }).filter((p) => p.skill === skill);
const typeIndex = (notes: readonly Note[], type: Notify) => notes.findIndex((n) => n.type === type);

describe('phase27阻断：鬼道旧牌归张角', () => {
  it('鬼道手牌改判：旧牌进张角手牌、不弃置；鬼才同款旧牌仍弃置', async () => {
    const { room, players, notes } = table(2);
    const zj = at(players, 0);
    const who = at(players, 1);
    landGeneral(zj, 'zhangjiao');
    const club = give(room, zj, 'slash', Suit.Club, 6);
    room.setDrawPile([room.createCard('slash', Suit.Spade, 8, CardType.Basic)]);
    zj.agent = scripted({ invoke: (skill) => skill === 'guidao', card: (req) => req.candidates.find((c) => c.id === club.id) ?? null }).agent;
    const j: { who: Player; pattern: string; good: boolean; reason: string; card?: Card } = { who, pattern: '.|heart', good: true, reason: 'test' };
    await room.judge(j);
    expect(j.card?.id).toBe(club.id);
    expect(zj.hand).toHaveLength(1);
    expect(zj.hand[0]?.suit).toBe(Suit.Spade);
    expect(zj.hand[0]?.objectName).toBe('slash');
    expect(room.discardPile.map((c) => c.id)).not.toContain(zj.hand[0]?.id);
    expect(used(notes, 'guidao')[0]?.detail).toMatchObject({ fromPlace: Place.Hand });

    const b = table(2);
    const sima = at(b.players, 0);
    const who2 = at(b.players, 1);
    landGeneral(sima, 'simayi');
    const heart = give(b.room, sima, 'peach', Suit.Heart, 5);
    const top = b.room.createCard('slash', Suit.Spade, 8, CardType.Basic);
    b.room.setDrawPile([top]);
    sima.agent = scripted({ invoke: () => true, card: () => heart }).agent;
    await b.room.judge({ who: who2, pattern: '.|club', good: true, reason: 'test' });
    expect(sima.hand).toHaveLength(0); // 鬼才旧牌不进手牌
    expect(b.room.discardPile.map((c) => c.id)).toContain(top.id);
  });

  it('鬼道改自己八卦阵红桃判定：先获得红桃【闪】旧牌，再以手牌顶上，八卦失败后仍可用刚获得的手牌【闪】响应', async () => {
    const { room, players, notes } = table(2);
    const zj = at(players, 0);
    const atk = at(players, 1);
    landGeneral(zj, 'zhangjiao');
    wear(room, zj, 'EightDiagram', EquipSlot.Armor, Suit.Spade, 2);
    const black = give(room, zj, 'slash', Suit.Club, 6);
    const redJink = room.createCard('jink', Suit.Heart, 2, CardType.Basic);
    room.setDrawPile([redJink]);
    zj.agent = scripted({
      invoke: (skill) => skill === 'EightDiagram' || skill === 'guidao',
      card: (req) => {
        if (req.prompt === 'guidao') return req.candidates.find((c) => c.id === black.id) ?? null;
        return req.candidates.find((c) => c.objectName === 'jink') ?? null;
      },
    }).agent;
    atk.agent = silent;
    const slash = give(room, atk, 'slash', Suit.Spade, 7);
    atk.phase = Phase.Play;
    await room.useCard({ from: atk, card: slash, to: [zj], reason: CardUseReason.Play });
    expect(zj.hp).toBe(3); // 张角 3/3，最终仍打出红桃闪，杀未命中
    expect(used(notes, 'guidao')[0]?.detail).toMatchObject({ previous: redJink, card: black });
    // 红桃闪由旧判定牌获得后作为手牌响应并进入弃牌堆（非被鬼道直接丢掉）
    const obtained = notes.filter((n) => n.type === Notify.CardsObtained).map((n) => n.payload as { player?: Player; cards?: Card[] });
    expect(obtained.some((p) => p.player === zj && p.cards?.some((c) => c.id === redJink.id))).toBe(true);
    expect(notes.some((n) => n.type === Notify.CardResponded && (n.payload as { player?: Player }).player === zj)).toBe(true);
  });

  it('天妒吃鬼道后的最终牌，旧牌仍归张角；双改判司马懿先弃原牌、张角得中间牌、最终牌由判定收尾', async () => {
    const { room, players } = table(3);
    const sima = at(players, 0);
    const zj = at(players, 1);
    const guo = at(players, 2);
    landGeneral(sima, 'simayi');
    landGeneral(zj, 'zhangjiao');
    landGeneral(guo, 'guojia');
    const h = give(room, sima, 'peach', Suit.Heart, 5);
    const c = give(room, zj, 'slash', Suit.Club, 9);
    const top = room.createCard('slash', Suit.Spade, 7, CardType.Basic);
    room.setDrawPile([top]);
    sima.agent = scripted({ invoke: (s) => s === 'guicai', card: () => h }).agent;
    zj.agent = scripted({ invoke: (s) => s === 'guidao', card: () => c }).agent;
    guo.agent = scripted({ invoke: (s) => s === 'tiandu', card: () => null }).agent;
    const j: { who: Player; pattern: string; good: boolean; reason: string; card?: Card } = { who: guo, pattern: '.|heart', good: true, reason: 'test' };
    await room.judge(j);
    expect(j.card?.id).toBe(c.id);
    expect(guo.hand.map((x) => x.id)).toEqual([c.id]); // 天妒得最终牌
    expect(zj.hand.map((x) => x.id)).toContain(h.id); // 张角得中间旧牌
    expect(room.discardPile.map((x) => x.id)).toContain(top.id); // 鬼才弃原牌
    expect(room.discardPile.map((x) => x.id)).not.toContain(h.id);
  });
});

describe('phase27重要：AI改判语义不自伤', () => {
  it('张角雷击：已命中不改成未命中、未命中会用黑桃翻转命中；AI鬼道选牌优先手牌不弃装备', async () => {
    const { room, players } = table(2);
    const zj = at(players, 0);
    const enemy = at(players, 1);
    landGeneral(zj, 'zhangjiao');
    zj.role = Role.Lord;
    enemy.role = Role.Rebel;
    const spade = room.createCard('slash', Suit.Spade, 8, CardType.Basic);
    const heart = room.createCard('peach', Suit.Heart, 3, CardType.Basic);
    const ai = new AiAgent();
    const base = { who: enemy, reason: 'leiji', pattern: '.|spade', good: true, candidates: [spade] };
    expect(await ai.askForSkillInvoke(zj, 'guidao', { ...base, currentCard: spade })).toBe(false); // 命中已有利
    expect(await ai.askForSkillInvoke(zj, 'guidao', { ...base, currentCard: heart })).toBe(true); // 未命中改成命中
    const chosen = await ai.askForCard(zj, {
      pattern: '.|black', prompt: 'guidao', candidates: [spade, heart], method: 'use',
      context: { kind: 'retrial', target: enemy, card: heart, skill: 'guidao', judgePattern: '.|spade', judgeGood: true, judgeReason: 'leiji' },
    });
    expect(chosen?.id).toBe(spade.id);

    // 装备区黑牌与手牌黑牌都能翻转为命中时优先手牌，保留装备
    const equip = wear(room, zj, 'Crossbow', EquipSlot.Weapon, Suit.Spade, 1);
    const handBlack = give(room, zj, 'slash', Suit.Spade, 4);
    const picked = await ai.askForCard(zj, {
      pattern: '.|black', prompt: 'guidao', candidates: [equip, handBlack], method: 'use',
      context: { kind: 'retrial', target: enemy, card: heart, skill: 'guidao', judgePattern: '.|spade', judgeGood: true, judgeReason: 'leiji' },
    });
    expect(picked?.id).toBe(handBlack.id);
  });

  it('司马懿被雷击：不把未命中改黑桃自伤；铁骑保自己/友方目标不被封闪、敌方目标可封', async () => {
    const { room, players } = table(2);
    const sima = at(players, 0);
    const machao = at(players, 1);
    landGeneral(sima, 'simayi');
    sima.role = Role.Rebel;
    machao.role = Role.Lord;
    const spade = room.createCard('slash', Suit.Spade, 8, CardType.Basic);
    const heart = room.createCard('peach', Suit.Heart, 3, CardType.Basic);
    const ai = new AiAgent();
    const base = { who: sima, reason: 'leiji', pattern: '.|spade', good: true, candidates: [heart] };
    expect(await ai.askForSkillInvoke(sima, 'guicai', { ...base, currentCard: heart })).toBe(false); // 未命中已安全
    expect(await ai.askForSkillInvoke(sima, 'guicai', { ...base, currentCard: spade })).toBe(true); // 将吃2雷伤，用红桃改掉
    const fix = await ai.askForCard(sima, {
      pattern: '.', prompt: 'guicai', candidates: [heart], method: 'use',
      context: { kind: 'retrial', target: sima, card: heart, skill: 'guicai', judgePattern: '.|spade', judgeGood: true, judgeReason: 'leiji' },
    });
    expect(fix?.id).toBe(heart.id);

    // 铁骑：司马懿自己是杀目标 → 希望判定不红（可闪）；候选黑桃可翻转则发动
    const tieSelf = { who: machao, related: sima, reason: 'tieqi', pattern: '.|red', good: true, candidates: [spade] };
    expect(await ai.askForSkillInvoke(sima, 'guicai', { ...tieSelf, currentCard: heart })).toBe(true);
    const save = await ai.askForCard(sima, {
      pattern: '.', prompt: 'guicai', candidates: [spade], method: 'use',
      context: { kind: 'retrial', target: machao, card: heart, skill: 'guicai', judgePattern: '.|red', judgeGood: true, judgeReason: 'tieqi', judgeRelated: sima },
    });
    expect(save?.id).toBe(spade.id);
    // 铁骑目标是敌方：已红命中则不改；黑未命中时用红桃改为封锁
    const enemyTarget = at(players, 0); // sima role not lord: relation unknown -> 用 5 人明确 enemy 另测；此处只验不会替敌方改红
    void enemyTarget;
    const { room: r5, players: p5 } = table(5);
    const s = at(p5, 0); const lord = at(p5, 1); const rebel = at(p5, 2);
    landGeneral(s, 'simayi'); s.role = Role.Loyalist; lord.role = Role.Lord; rebel.role = Role.Rebel;
    const rb = r5.createCard('slash', Suit.Spade, 8, CardType.Basic);
    const hh = r5.createCard('peach', Suit.Heart, 3, CardType.Basic);
    // 友方主公目标已红（不能闪）→ 用黑桃改回可闪
    expect(await ai.askForSkillInvoke(s, 'guicai', { who: at(p5, 3), related: lord, reason: 'tieqi', pattern: '.|red', good: true, currentCard: hh, candidates: [rb] })).toBe(true);
    // 敌方主公目标已红命中 → 不改；黑未命中 → 用红桃改成必中（简单档只公开识别主公为敌）
    s.role = Role.Rebel;
    expect(await ai.askForSkillInvoke(s, 'guicai', { who: at(p5, 3), related: lord, reason: 'tieqi', pattern: '.|red', good: true, currentCard: hh, candidates: [rb] })).toBe(false);
    expect(await ai.askForSkillInvoke(s, 'guicai', { who: at(p5, 3), related: lord, reason: 'tieqi', pattern: '.|red', good: true, currentCard: rb, candidates: [hh] })).toBe(true);
    void rebel;
  });
});

describe('phase27重要：濒死先于Damaged（Chibi时序A）', () => {
  it('1血郭嘉致命伤先濒死：无人救则死亡且不询问遗计；被桃救回后才询问遗计并摸2', async () => {
    const a = table(2);
    const guo = at(a.players, 0);
    const other = at(a.players, 1);
    landGeneral(guo, 'guojia');
    guo.setHp(1);
    guo.agent = scripted({ invoke: () => true }).agent;
    other.agent = silent;
    a.room.setDrawPile([a.room.createCard('peach', Suit.Heart, 3, CardType.Basic), a.room.createCard('jink', Suit.Heart, 4, CardType.Basic), a.room.createCard('slash', Suit.Club, 5, CardType.Basic)]);
    await a.room.damage({ to: guo, damage: 1, nature: 'normal', chain: false });
    expect(guo.alive).toBe(false);
    expect(guo.hand).toEqual([]);
    expect(used(a.notes, 'yiji')).toEqual([]);
    expect(a.notes.some((n) => n.type === Notify.SkillInvokeAsked && (n.payload as { skill?: string }).skill === 'yiji')).toBe(false);
    expect(typeIndex(a.notes, Notify.Died)).toBeGreaterThanOrEqual(0);

    const b = table(2);
    const g2 = at(b.players, 0);
    const saver = at(b.players, 1);
    landGeneral(g2, 'guojia');
    g2.setHp(1);
    g2.agent = scripted({ invoke: () => true }).agent;
    const peach = give(b.room, saver, 'peach', Suit.Heart, 3);
    saver.agent = { ...silent, askForCard: async (_p, req) => (req.context?.kind === 'rescue' ? (req.candidates.find((c) => c.id === peach.id) ?? null) : null) };
    b.room.setDrawPile([b.room.createCard('jink', Suit.Heart, 4, CardType.Basic), b.room.createCard('slash', Suit.Club, 5, CardType.Basic), b.room.createCard('peach', Suit.Diamond, 6, CardType.Basic)]);
    await b.room.damage({ to: g2, damage: 1, nature: 'normal', chain: false });
    expect(g2.alive).toBe(true);
    expect(g2.hp).toBe(1);
    expect(used(b.notes, 'yiji').filter((u) => u.detail.phase === 'invoke')).toHaveLength(1);
    expect(typeIndex(b.notes, Notify.DyingResolved)).toBeLessThan(typeIndex(b.notes, Notify.SkillUsed));
    expect(b.notes.some((n) => n.type === Notify.CardsDrawn && (n.payload as { player?: Player }).player === g2)).toBe(true);
  });

  it('1血荀彧致命伤死亡不问节命；1血夏侯惇死亡不刚烈；1血曹操死亡不奸雄拿牌（伤害牌照常弃置）', async () => {
    const a = table(2);
    const xun = at(a.players, 0);
    landGeneral(xun, 'xunyu');
    xun.setHp(1);
    xun.agent = scripted({ invoke: () => true }).agent;
    await a.room.damage({ to: xun, damage: 1, nature: 'normal', chain: false });
    expect(xun.alive).toBe(false);
    expect(a.notes.some((n) => n.type === Notify.SkillInvokeAsked && (n.payload as { skill?: string }).skill === 'jieming')).toBe(false);

    const b = table(2);
    const xia = at(b.players, 0);
    const enemy = at(b.players, 1);
    landGeneral(xia, 'xiahoudun');
    xia.setHp(1);
    xia.agent = scripted({ invoke: () => true }).agent;
    enemy.agent = silent;
    b.room.setDrawPile([b.room.createCard('slash', Suit.Club, 7, CardType.Basic)]);
    await b.room.damage({ from: enemy, to: xia, damage: 1, nature: 'normal', chain: false });
    expect(xia.alive).toBe(false);
    expect(enemy.hp).toBe(4);
    expect(b.notes.some((n) => n.type === Notify.JudgeFinished && (n.payload as { reason?: string }).reason === 'ganglie')).toBe(false);

    const c = table(2);
    const cao = at(c.players, 0);
    const atk = at(c.players, 1);
    landGeneral(cao, 'caocao');
    cao.setHp(1);
    cao.agent = scripted({ invoke: () => true }).agent;
    atk.agent = silent;
    const slash = give(c.room, atk, 'slash', Suit.Spade, 8);
    atk.phase = Phase.Play;
    await c.room.useCard({ from: atk, card: slash, to: [cao], reason: CardUseReason.Play });
    expect(cao.alive).toBe(false);
    expect(cao.hand).toEqual([]);
    expect(used(c.notes, 'jianxiong')).toEqual([]);
    expect(c.room.discardPile.map((x) => x.id)).toContain(slash.id);
  });
});

describe('phase27重要/一般：Web提示、节命门控、集智顺序', () => {
  it('人类选目标提示中文：遗计/节命/雷击专用文案；旧中文原样；AI洛神等待态为 wait 无禁用操作条', () => {
    const me = new Player(0, 0, '你', 4, silent);
    const ai = new Player(1, 1, '电脑1', 4, silent);
    const ask = (reason: string) => askText({ kind: 'player-chosen', player: me, candidates: [], reason }, me).text;
    expect(ask('yiji')).toBe('请选择【遗计】要交给谁');
    expect(ask('jieming')).toBe('请选择【节命】的目标');
    expect(ask('leiji')).toBe('请选择【雷击】的目标');
    expect(ask('麒麟弓')).toBe('请选择一名角色（麒麟弓）');
    expect(ask('yiji')).not.toContain('yiji');
    const wait = askText({ kind: 'skill-invoke', player: ai, skill: 'luoshen', data: { phase: 'invoke' } }, me);
    expect(wait.tone).toBe('wait');
    expect(wait.text).toContain('等待');
    expect(wait.text).not.toContain('【洛神】');
    expect(wait.text).not.toContain('是否发动技能：【洛神】');
    expect(wait.countdownMs).toBeUndefined();
    const continueWait = askText({ kind: 'skill-invoke', player: ai, skill: 'luoshen', data: { phase: 'continue' } }, me);
    expect(continueWait.tone).toBe('wait');
    expect(continueWait.text).not.toContain('是否继续');
    // 真人类洛神仍有继续提示
    expect(askText({ kind: 'skill-invoke', player: me, skill: 'luoshen', data: { phase: 'continue' } }, me).text).toBe('是否继续发动【洛神】？');
    // 改判取消日志无内部表达式
    const declined = logEntries(Notify.CardDeclined, { player: me, pattern: '.|black', method: 'use', context: { kind: 'retrial', target: ai, skill: 'guidao' } })[0]?.text ?? '';
    expect(declined).toContain('放弃发动【鬼道】改判 电脑1 的判定');
    expect(declined).not.toContain('.|black');
    expect(declined).not.toContain('guidao');
    const gc = logEntries(Notify.CardDeclined, { player: me, pattern: '.', method: 'use', context: { kind: 'retrial', target: ai, skill: 'guicai' } })[0]?.text ?? '';
    expect(gc).toContain('放弃发动【鬼才】');
    expect(gc).not.toContain('（.）');
  });

  it('节命询问前门控且候选仅缺口角色；全满不问；AI选缺口最大', async () => {
    const { room, players, notes } = table(3);
    const xun = at(players, 0);
    const full = at(players, 1);
    const gap = at(players, 2);
    landGeneral(xun, 'xunyu');
    for (let i = 0; i < 4; i += 1) give(room, full, 'jink', Suit.Heart, i + 2);
    for (let i = 0; i < 3; i += 1) give(room, xun, 'jink', Suit.Heart, i + 2); // 荀彧手牌3=上限3已满，唯一缺口是 gap
    xun.role = Role.Loyalist;
    gap.role = Role.Lord;
    full.role = Role.Rebel;
    const offered: number[][] = [];
    xun.agent = {
      ...silent,
      askForSkillInvoke: async (_p, skill) => skill === 'jieming',
      askForPlayerChosen: async (_p, candidates, reason) => {
        if (reason === 'jieming') offered.push(candidates.map((c) => c.seat));
        return reason === 'jieming' ? (candidates.find((c) => c === gap) ?? null) : null;
      },
    };
    room.setDrawPile(buildStandardDeck(room, 108).slice(0, 20));
    expect(await new AiAgent().askForPlayerChosen(xun, [full, gap], 'jieming')).toBe(gap);
    await room.damage({ to: xun, damage: 1, nature: 'normal', chain: false });
    expect(offered).toEqual([[gap.seat]]); // 满手的 P1 与荀彧自己都不在候选，只除缺口角色
    expect(gap.hand).toHaveLength(4);
    expect(used(notes, 'jieming')[0]?.detail).toMatchObject({ target: gap, count: 4, handBefore: 0, handAfter: 4 });
  });

  it('集智日志顺序：Notify.CardUsed 使用行先于集智发动/摸牌', async () => {
    const { room, players, notes } = table(2);
    const hy = at(players, 0);
    landGeneral(hy, 'huangyueying');
    hy.agent = scripted({ invoke: (s) => s === 'jizhi' }).agent;
    hy.phase = Phase.Play;
    room.setDrawPile([room.createCard('peach', Suit.Heart, 3, CardType.Basic), room.createCard('jink', Suit.Heart, 4, CardType.Basic), room.createCard('slash', Suit.Spade, 5, CardType.Basic)]);
    const ex = give(room, hy, 'ex_nihilo', Suit.Heart, 7, CardType.Trick);
    await room.useCard({ from: hy, card: ex, to: [], reason: CardUseReason.Play });
    const iUsed = typeIndex(notes, Notify.CardUsed);
    const iSkill = notes.findIndex((n) => n.type === Notify.SkillUsed && (n.payload as { skill?: string }).skill === 'jizhi');
    const iDraw = notes.findIndex((n) => n.type === Notify.CardsDrawn && (n.payload as { player?: Player }).player === hy);
    expect(iUsed).toBeGreaterThanOrEqual(0);
    expect(iSkill).toBeGreaterThan(iUsed);
    expect(iDraw).toBeGreaterThan(iSkill);
  });
});
