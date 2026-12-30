import { describe, expect, it } from 'vitest';
import {
  CardType, Notify, Phase, Player, Role, Room, Suit, buildStandardDeck, landGeneral, playPhases,
} from '../src/engine';
import type {
  Agent, Card, CardChoiceRequest, CardRequest, ChoiceRequest, DiscardRequest, Presenter, UseCardAnswer, UseCardRequest,
} from '../src/engine';
import { formatLog, logEntries } from '../src/shared/log';
import { cardLabel, virtualSourceLabel } from '../src/shared/names';
import { askText, narrowRequest } from './support/legacy-prompt-adapter';
import { ScriptedAgent as HumanAgent } from './support/scripted-agent';

/** phase30 批次4 复验一般项：日志归因/双雄文案/无懈虚拟乐/人类 ViewAs 交互/转化候选来源标签/空候选不询问 */

interface Note { readonly type: Notify; readonly payload: unknown }
function table(count = 2, seed = 41) {
  const notes: Note[] = [];
  const presenter: Presenter = { onNotify: (type, payload) => void notes.push({ type, payload }) };
  const room = new Room({ seed, presenter, turnLimit: 1600 });
  const players: Player[] = [];
  for (let s = 0; s < count; s += 1) players.push(room.addPlayer(new Player(s, s, s === 0 ? 'P0' : `P${s}`, 4, newAi())));
  room.setDrawPile(buildStandardDeck(room, 108));
  return { room, players, notes };
}
const silent: Agent = {
  askForCard: async () => null, askForUseCard: async () => null, askForChoice: async (_p, r: ChoiceRequest) => r.choices[0] ?? '',
  askForPlayerChosen: async () => null, askForSkillInvoke: async () => false,
  askForDiscard: async (_p, r: DiscardRequest) => r.candidates.slice(0, r.count),
  askForCardChosen: async (_p, r: CardChoiceRequest) => r.visible[0] ?? null,
};
function newAi(): Agent { return { ...silent }; }
const at = (ps: readonly Player[], i: number): Player => { const p = ps[i]; if (!p) throw new Error('no player'); return p; };
interface Opts {
  invoke?: (skill: string, data?: unknown) => boolean;
  discard?: (req: DiscardRequest) => Card[];
  cards?: (req: CardRequest) => Card | null;
}
const scripted = (opts: Opts = {}) => {
  const invoked: string[] = []; const discards: DiscardRequest[] = []; const uses: UseCardRequest[] = [];
  const agent: Agent = {
    ...silent,
    askForSkillInvoke: async (_p, skill, data) => { invoked.push(skill); return opts.invoke ? opts.invoke(skill, data) : false; },
    askForDiscard: async (_p, req) => { discards.push(req); return opts.discard ? opts.discard(req) : req.candidates.slice(0, req.count); },
    askForCard: async (_p, req) => (opts.cards ? opts.cards(req) : (req.candidates[0] ?? null)),
    askForUseCard: async (_p, req) => { uses.push(req); return null as UseCardAnswer | null; },
  };
  return { agent, invoked, discards, uses };
};
const give = (room: Room, p: Player, name: string, suit: Suit = Suit.Spade, n = 7, type: CardType = CardType.Basic): Card => {
  const c = room.createCard(name, suit, n, type); p.addCard(c, 'hand' as never); room.setCardMapping(c.id, p, 'hand' as never); return c;
};
const stack = (room: Room, specs: Array<[string, Suit, number]>) => {
  const cards = specs.map(([name, suit, n]) => room.createCard(name, suit, n, CardType.Basic));
  room.setDrawPile(cards);
  return [...cards];
};
interface NotePayload {
  player: Player;
  skill: string;
  detail: { providedBy?: Player; providedVia?: string; subcards?: Card[]; phase?: string };
  providedVia: string;
  subcards: Card[];
  pattern: string;
  req: DiscardRequest;
  cards: Card[];
  card: Card;
}
const notesOf = (notes: readonly Note[], type: Notify): NotePayload[] => notes.filter((n) => n.type === type).map((n) => n.payload as NotePayload);
const transcript = (notes: readonly Note[], human?: Player) =>
  formatLog(notes.flatMap((n) => logEntries(n.type, n.payload, human ? { human } : {})));

describe('批次4 日志归因（V1-6 / V2-4 / V2-5）', () => {
  it('护驾×倾国：CardResponded 与 SkillUsed 两行都写出倾国、子牌♣9与护驾', async () => {
    const a = table(3, 701);
    const cc = at(a.players, 0); const zj = at(a.players, 1); const atk = at(a.players, 2);
    cc.role = Role.Lord; zj.role = Role.Loyalist; atk.role = Role.Rebel;
    landGeneral(cc, 'caocao'); landGeneral(zj, 'zhenji'); landGeneral(atk, 'zhanghe'); // 白板将（吕布已实装无双）
    atk.agent = silent; atk.phase = Phase.Play; a.room.currentPlayer = atk;
    cc.agent = scripted({ invoke: (skill) => skill === 'hujia' }).agent;
    const s = scripted({ invoke: (skill) => skill === 'qingguo', discard: (req) => [req.candidates[0]!] });
    zj.agent = s.agent;
    const black = give(a.room, zj, 'slash', Suit.Club, 9);
    const slash = give(a.room, atk, 'slash', Suit.Spade, 8);
    await a.room.useCard({ from: atk, card: slash, to: [cc], reason: 'play' as never });
    expect(cc.hp).toBe(cc.maxHp);
    const resp = notesOf(a.notes, Notify.CardResponded).find((p) => p.player === cc)!;
    expect(resp.providedVia).toBe('qingguo');
    expect((resp.subcards as Card[]).map((c) => c.id)).toEqual([black.id]);
    const respLine = logEntries(Notify.CardResponded, resp)[0]?.text ?? '';
    expect(respLine).toContain('倾国');
    expect(respLine).toContain('【杀】♣9');
    expect(respLine).toContain('护驾');
    expect(respLine).not.toMatch(/undefined|qingguo/);
    const skill = notesOf(a.notes, Notify.SkillUsed).find((p) => p.skill === 'hujia' && p.detail?.providedBy)!;
    expect(skill.detail.providedVia).toBe('qingguo');
    expect((skill.detail.subcards as Card[]).map((c) => c.id)).toEqual([black.id]);
    const skillLine = logEntries(Notify.SkillUsed, skill)[0]?.text ?? '';
    expect(skillLine).toContain('护驾');
    expect(skillLine).toContain('倾国');
    expect(skillLine).toContain('【杀】♣9');
    expect(skillLine).toContain('当作【闪】');
    expect(skillLine).not.toMatch(/undefined|qingguo/);
  });

  it('激将×武圣 / 激将×龙胆：代出转化牌两行都写内层技能中文名与子牌', async () => {
    for (const [inner, general, cardName, suit, n, label] of [
      ['wusheng', 'guanyu', 'peach', Suit.Heart, 3, '武圣'],
      ['longdan', 'zhaoyun', 'jink', Suit.Diamond, 6, '龙胆'],
    ] as Array<[string, string, string, Suit, number, string]>) {
      const a = table(3, 703);
      const lb = at(a.players, 0); const helper = at(a.players, 1); const atk = at(a.players, 2);
      lb.role = Role.Lord; helper.role = Role.Loyalist; atk.role = Role.Rebel;
      landGeneral(lb, 'liubei'); landGeneral(helper, general); landGeneral(atk, 'zhanghe'); // 白板将（吕布已实装无双）
      atk.agent = silent; atk.phase = Phase.Play; a.room.currentPlayer = atk;
      lb.agent = scripted({ invoke: (skill) => skill === 'jijiang' }).agent;
      const s = scripted({ invoke: (skill) => skill === inner, discard: (req) => [req.candidates[0]!] });
      helper.agent = s.agent;
      const sub = give(a.room, helper, cardName, suit, n);
      const duel = give(a.room, atk, 'duel', Suit.Spade, 1, CardType.Trick);
      await a.room.useCard({ from: atk, card: duel, to: [lb], reason: 'play' as never });
      expect(atk.hp, inner).toBe(atk.maxHp - 1);
      const resp = notesOf(a.notes, Notify.CardResponded).find((p) => p.player === lb)!;
      expect(resp.providedVia).toBe(inner);
      expect((resp.subcards as Card[]).map((c) => c.id)).toEqual([sub.id]);
      const respLine = logEntries(Notify.CardResponded, resp)[0]?.text ?? '';
      expect(respLine).toContain(label);
      expect(respLine).toContain(cardLabel(sub));
      expect(respLine).toContain('激将');
      expect(respLine).not.toMatch(/undefined|wusheng|longdan/);
      const skill = notesOf(a.notes, Notify.SkillUsed).find((p) => p.skill === 'jijiang' && p.detail?.providedBy)!;
      expect(skill.detail.providedVia).toBe(inner);
      const skillLine = logEntries(Notify.SkillUsed, skill)[0]?.text ?? '';
      expect(skillLine).toContain('激将');
      expect(skillLine).toContain(label);
      expect(skillLine).toContain(cardLabel(sub));
      expect(skillLine).toContain('当作【杀】');
      expect(skillLine).not.toMatch(/undefined|wusheng|longdan/);
    }
  });

  it('双雄：判定行写「红色/黑色，本回合…可当决斗」不露表达式；判定牌只获得一次；真实 TurnEnd 写清标记日志并清标记', async () => {
    const a = table(2, 707);
    const yw = at(a.players, 0); const t = at(a.players, 1);
    landGeneral(yw, 'yanliangwenchou'); landGeneral(t, 'lvbu');
    t.agent = silent;
    yw.agent = scripted({ invoke: (skill) => skill === 'shuangxiong' }).agent;
    const [judgeCard] = stack(a.room, [['peach', Suit.Heart, 3]]);
    const black = give(a.room, yw, 'slash', Suit.Spade, 8);
    await playPhases(a.room, yw, [Phase.Draw]);
    const text = transcript(a.notes, yw);
    expect(text).toContain('判定牌为红色，本回合黑色手牌可当【决斗】');
    expect(text).not.toContain('表达式 .');
    expect(text).not.toContain('表达式.');
    // 获得判定牌只出现一行（SkillUsed gain），不再有重复的 CardsObtained「获得了 判定牌区」
    const lines = text.split('\n');
    expect(lines.filter((l) => l.includes('获得判定牌'))).toHaveLength(1);
    expect(lines.filter((l) => l.includes('获得了') && l.includes('判定牌区'))).toHaveLength(0);
    expect(text).toContain(cardLabel(judgeCard!));
    // 真实 runTurn 走完到 TurnEnd：清除标记并发日志
    yw.phase = Phase.Play; a.room.currentPlayer = yw;
    expect(a.room.usableCardsOf(yw).some((c) => c.card.viewAsSkill === 'shuangxiong' && c.card.subcards?.[0] === black.id)).toBe(true);
    yw.agent = silent;
    await a.room.runTurn(yw);
    const unmark = notesOf(a.notes, Notify.SkillUsed).filter((p) => p.skill === 'shuangxiong' && p.detail?.phase === 'unmark');
    expect(unmark).toHaveLength(1);
    const full = transcript(a.notes, yw);
    expect(full).toContain('【双雄】效果结束');
    yw.phase = Phase.Play; a.room.currentPlayer = yw;
    expect(a.room.usableCardsOf(yw).some((c) => c.card.viewAsSkill === 'shuangxiong')).toBe(false);
  });

  it('被无懈抵消的虚拟乐日志写「因被【无懈可击】抵消」，不再写「结算完毕」', async () => {
    const a = table(3, 711);
    const dq = at(a.players, 0); const t = at(a.players, 1); const enemy = at(a.players, 2);
    for (const p of a.players) p.agent = silent;
    landGeneral(dq, 'daqiao'); landGeneral(t, 'lvbu'); landGeneral(enemy, 'sunquan');
    dq.phase = Phase.Play; a.room.currentPlayer = dq;
    const dia = give(a.room, dq, 'jink', Suit.Diamond, 7);
    const cand = a.room.usableCardsOf(dq).find((c) => c.card.viewAsSkill === 'guose')!;
    await a.room.useCard({ from: dq, card: cand.card, to: [t], reason: 'play' as never });
    const virt = t.judgeZone[0]!;
    const nullCard = give(a.room, enemy, 'nullification', Suit.Diamond, 12, CardType.Trick);
    enemy.agent = scripted({ cards: (req) => (req.context?.kind === 'nullify' ? (req.candidates[0] ?? null) : null) }).agent;
    stack(a.room, [['slash', Suit.Spade, 8]]);
    await playPhases(a.room, t, [Phase.Judge]);
    expect(notesOf(a.notes, Notify.Nullified)).toHaveLength(1);
    const text = transcript(a.notes, dq);
    expect(text).toContain('【乐不思蜀】 因被【无懈可击】抵消，进入弃牌堆（原判定者：P1）');
    expect(text).not.toContain('【乐不思蜀】 结算完毕');
    expect(t.judgeZone).toHaveLength(0);
    expect(a.room.getCardPlace(virt.id)).toBe('discardPile');
    expect(a.room.discardPile.filter((c) => c.id === dia.id)).toHaveLength(1);
    expect(a.room.discardPile.map((c) => c.id)).toContain(nullCard.id);
  });
});

describe('批次4 人类 ViewAs 交互与提示', () => {
  it('取消转化不代选首张、不扣牌：空数组应答 = 放弃发动；无真实候选不再弹空询问', async () => {
    const a = table(2, 721);
    const zj = at(a.players, 0); const atk = at(a.players, 1);
    landGeneral(zj, 'zhenji'); landGeneral(atk, 'lvbu');
    const black = give(a.room, zj, 'slash', Suit.Club, 9);
    const s = scripted({ invoke: (skill) => skill === 'qingguo', discard: () => [] });
    zj.agent = s.agent; atk.agent = silent; atk.phase = Phase.Play; a.room.currentPlayer = atk;
    const slash = give(a.room, atk, 'slash', Suit.Spade, 8);
    await a.room.useCard({ from: atk, card: slash, to: [zj], reason: 'play' as never });
    expect(zj.hp).toBe(zj.maxHp - 1); // 取消转化 → 没有闪 → 掉血
    expect(zj.hand.map((c) => c.id)).toEqual([black.id]); // 黑牌一张未扣
    expect(a.room.discardPile.map((c) => c.id)).not.toContain(black.id);
    expect(s.discards).toHaveLength(1);
    expect(s.discards[0]).toMatchObject({ count: 1, reason: 'qingguo', purpose: 'viewAs', asCard: 'jink', allowCancel: true });
    expect(notesOf(a.notes, Notify.DiscardAsked)).toHaveLength(1);
    expect(notesOf(a.notes, Notify.CardAsked).filter((p) => p.player === zj)).toHaveLength(0); // 空候选不弹
    expect(notesOf(a.notes, Notify.CardDeclined).some((p) => p.player === zj && p.pattern === 'jink')).toBe(true);
    // 横幅明确是「当作【闪】使用/打出」而非「弃置」
    const req = narrowRequest(Notify.DiscardAsked, notesOf(a.notes, Notify.DiscardAsked)[0]!);
    const banner = askText(req!, zj).text;
    expect(banner).toContain('当作【闪】');
    expect(banner).toContain('倾国');
    expect(banner).toContain('取消');
    expect(banner).not.toContain('弃置');
  });

  it('真实 HumanAgent：确认倾国后点取消提交空数组 → 放弃转化、黑牌保留；超时托管同样放弃不代选', async () => {
    const a = table(2, 723);
    const zj = at(a.players, 0); const atk = at(a.players, 1);
    landGeneral(zj, 'zhenji'); landGeneral(atk, 'lvbu');
    const black = give(a.room, zj, 'slash', Suit.Club, 9);
    const human = new HumanAgent(1000);
    const seen: string[] = [];
    human.onRequest = (pending) => {
      seen.push(pending.kind);
      const payload = pending.payload as { skill?: string };
      if (pending.kind === Notify.SkillInvokeAsked) human.submit(payload.skill === 'qingguo');
      else if (pending.kind === Notify.DiscardAsked) human.submit([]); // 取消
      else if (pending.kind === Notify.CardAsked) human.submit(null);
      else human.submit(null);
    };
    zj.agent = human; atk.agent = silent; atk.phase = Phase.Play; a.room.currentPlayer = atk;
    const slash = give(a.room, atk, 'slash', Suit.Spade, 8);
    await a.room.useCard({ from: atk, card: slash, to: [zj], reason: 'play' as never });
    expect(seen).toEqual([Notify.SkillInvokeAsked, Notify.DiscardAsked]);
    expect(zj.hp).toBe(zj.maxHp - 1);
    expect(zj.hand.map((c) => c.id)).toEqual([black.id]);
    expect(human.current).toBeNull();
    // 超时托管：viewAs 选源牌按放弃（[]）而不是代选候选首张
    const h2 = new HumanAgent(5);
    const out = await h2.askForDiscard(zj, { count: 1, candidates: [black], reason: 'qingguo', purpose: 'viewAs', asCard: 'jink', allowCancel: true });
    expect(out).toEqual([]);
    const h3 = new HumanAgent(5);
    const out3 = await h3.askForDiscard(zj, { count: 1, candidates: [black], reason: 'Axe' });
    expect(out3).toEqual([black]); // 普通弃牌超时托管保持原行为
  });

  it('拒绝看破/倾国后真实候选为空：不发空 CardAsked，仍记 SkillDeclined 与 CardDeclined', async () => {
    // 看破：敌方无中生有，忠臣? 用普通局势（无角色关系）卧龙只有黑闪
    const a = table(2, 725);
    const wl = at(a.players, 0); const enemy = at(a.players, 1);
    landGeneral(wl, 'wolong'); landGeneral(enemy, 'lvbu');
    const black = give(a.room, wl, 'jink', Suit.Spade, 2);
    const ex = give(a.room, enemy, 'ex_nihilo', Suit.Heart, 7, CardType.Trick);
    const s = scripted({ invoke: (skill) => skill === 'qingguo' }); // 只同意别的；对 kanpo 返回 false
    wl.agent = s.agent; enemy.agent = silent; enemy.phase = Phase.Play; a.room.currentPlayer = enemy;
    await a.room.useCard({ from: enemy, card: ex, to: [enemy], reason: 'play' as never });
    expect(s.invoked).toContain('kanpo');
    expect(notesOf(a.notes, Notify.CardAsked).filter((p) => p.player === wl)).toHaveLength(0);
    expect(notesOf(a.notes, Notify.SkillDeclined).some((p) => p.player === wl && p.skill === 'kanpo')).toBe(true);
    expect(notesOf(a.notes, Notify.CardDeclined).some((p) => p.player === wl && p.pattern === 'nullification')).toBe(true);
    expect(black.id).toBeGreaterThan(0);
    expect(wl.hand.some((c) => c.id === black.id)).toBe(true);
    expect(notesOf(a.notes, Notify.CardsDrawn).some((p) => p.player === enemy)).toBe(true);
    // 人类拒绝看破：下发到界面的询问只有 SkillInvokeAsked 与随后的事实通知，没有 0 候选卡片询问
    const cardAsks = notesOf(a.notes, Notify.CardAsked).filter((p) => p.player === wl);
    expect(cardAsks).toEqual([]);
  });

  it('急救横幅写明救谁（他人 / 自救）；源牌选择横幅不写弃置', () => {
    const a = table(3, 727);
    const ht = at(a.players, 0); const victim = at(a.players, 1); const other = at(a.players, 2);
    landGeneral(ht, 'huatuo'); landGeneral(victim, 'lvbu'); landGeneral(other, 'sunquan');
    const toOther = narrowRequest(Notify.SkillInvokeAsked, { player: ht, skill: 'jijiu', data: { beneficiary: victim, hasReal: false } })!;
    const textOther = askText(toOther, ht).text;
    expect(textOther).toContain('急救');
    expect(textOther).toContain(`救 ${victim.name}`);
    expect(textOther).toContain('红色牌');
    const toSelf = narrowRequest(Notify.SkillInvokeAsked, { player: ht, skill: 'jijiu', data: { beneficiary: ht, hasReal: false } })!;
    const textSelf = askText(toSelf, ht).text;
    expect(textSelf).toContain('自救');
    expect(textSelf).not.toBe('是否发动技能：【急救】？');
    // 等待态也写救谁
    const wait = narrowRequest(Notify.SkillInvokeAsked, { player: ht, skill: 'jijiu', data: { beneficiary: victim } })!;
    expect(askText(wait, other).text).toContain(victim.name);
    // 源牌选择（viewAs）横幅
    const disc = narrowRequest(Notify.DiscardAsked, { player: ht, req: { count: 1, candidates: [], reason: 'jijiu', purpose: 'viewAs', asCard: 'peach', allowCancel: true } })!;
    const dText = askText(disc, ht).text;
    expect(dText).toContain('当作【桃】');
    expect(dText).toContain('急救');
    expect(dText).not.toContain('弃置');
    const waitDisc = askText(disc, other).text;
    expect(waitDisc).toContain('等待');
    expect(waitDisc).not.toContain('弃置');
  });
});

describe('批次4 转化候选来源标签（V2-3 / W2 纯函数）', () => {
  it('乱击三个同形候选的副标题各不相同并列出两张子牌；丈八标明丈八蛇矛；真实牌无标签', () => {
    const a = table(2, 731);
    const ys = at(a.players, 0); const t = at(a.players, 1);
    landGeneral(ys, 'yuanshao'); landGeneral(t, 'lvbu'); ys.agent = silent; t.agent = silent;
    const s1 = give(a.room, ys, 'slash', Suit.Spade, 8);
    const s2 = give(a.room, ys, 'jink', Suit.Spade, 9);
    const s3 = give(a.room, ys, 'slash', Suit.Spade, 10);
    ys.phase = Phase.Play; a.room.currentPlayer = ys;
    const cands = a.room.usableCardsOf(ys).filter((c) => c.card.viewAsSkill === 'luanji');
    expect(cands).toHaveLength(3);
    const resolve = (id: number) => a.room.getCard(id);
    const labels = cands.map((c) => virtualSourceLabel(c.card, resolve));
    for (const label of labels) {
      expect(label).toBeDefined();
      expect(label).toContain('【乱击】');
      expect(label).toContain('由 ');
      expect(label).toContain(' + ');
      expect(label).toContain('转化');
    }
    expect(new Set(labels).size).toBe(3);
    const c12 = cands.find((c) => [...(c.card.subcards ?? [])].sort().join(',') === [s1.id, s2.id].sort().join(','))!;
    const l12 = virtualSourceLabel(c12.card, resolve)!;
    expect(l12).toContain(cardLabel(s1));
    expect(l12).toContain(cardLabel(s2));
    expect(l12).not.toContain(cardLabel(s3));
    expect(virtualSourceLabel(s1, resolve)).toBeUndefined();
  });

  it('丈八蛇矛合成杀：标签写丈八蛇矛与两张手牌', () => {
    const a = table(2, 733);
    const p = at(a.players, 0); const t = at(a.players, 1);
    landGeneral(p, 'lvbu'); landGeneral(t, 'sunquan'); p.agent = silent; t.agent = silent;
    const w = a.room.createCard('Spear', Suit.Spade, 12, CardType.Equip);
    p.equip(w, 'weapon' as never); a.room.setCardMapping(w.id, p, 'equip' as never);
    const c1 = give(a.room, p, 'jink', Suit.Heart, 4);
    const c2 = give(a.room, p, 'peach', Suit.Club, 3);
    p.phase = Phase.Play; a.room.currentPlayer = p;
    const cand = a.room.usableCardsOf(p).find((c) => c.card.id < 0 && c.card.objectName === 'slash')!;
    const label = virtualSourceLabel(cand.card, (id) => a.room.getCard(id))!;
    expect(label).toContain('【丈八蛇矛】');
    expect(label).toContain(cardLabel(c1));
    expect(label).toContain(cardLabel(c2));
  });
});

