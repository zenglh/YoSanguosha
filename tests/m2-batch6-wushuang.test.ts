import { describe, expect, it } from 'vitest';
import { AiAgent } from '../src/ai/ai-agent';
import {
  CardType, EquipSlot, Notify, Suit, createGeneralSkill, landGeneral,
} from '../src/engine';
import type { Agent, Card, CardRequest, Player } from '../src/engine';
import { logEntries } from '../src/shared/log';
import { cardLabel } from '../src/shared/names';
import { at, give, ofType, scripted, silent, stack, table, used, wear } from './m2-batch6-helpers';

/** 吕布 · 无双（锁定技）：【杀】需连续两张【闪】；【决斗】对手每次需连续两张【杀】 */

const textOf = (type: Notify, payload: unknown): string => logEntries(type, payload).map((e) => e.text).join('\n');

interface Recorder {
  prompts: string[];
  agent: Agent;
}
/** 按 prompt 应答【闪】/【杀】的受控 Agent：每个 prompt 从队列里取一张（空了就放弃） */
const queueAgent = (byPrompt: Record<string, Card[]>, extra: Partial<Agent> = {}): Recorder => {
  const prompts: string[] = [];
  const agent: Agent = {
    ...silent(),
    askForCard: async (_p, req: CardRequest) => {
      prompts.push(req.prompt);
      const queue = byPrompt[req.prompt];
      const card = queue?.shift();
      return card && req.candidates.some((c) => c.id === card.id) ? card : null;
    },
    ...extra,
  };
  return { prompts, agent };
};

const wuTable = (seed: number, count = 2) => {
  const a = table(count, seed);
  const lv = at(a.players, 0);
  landGeneral(lv, 'lvbu');
  for (let i = 1; i < count; i += 1) landGeneral(at(a.players, i), 'zhanghe');
  for (const p of a.players) p.agent = silent();
  return { ...a, lv };
};

describe('吕布 · 无双：【杀】需连续两张【闪】', () => {
  it('连续两张【闪】才抵消：逐张询问/逐张记录，两张都进弃牌堆，无伤害', async () => {
    const a = wuTable(501, 2);
    const lv = a.lv; const t = at(a.players, 1);
    const slash = give(a.room, lv, 'slash', Suit.Spade, 8);
    const j1 = give(a.room, t, 'jink', Suit.Heart, 2);
    const j2 = give(a.room, t, 'jink', Suit.Diamond, 3);
    const rec = queueAgent({ 'wushuang-jink-1': [j1], 'wushuang-jink-2': [j2] });
    t.agent = rec.agent;
    lv.phase = 'play' as never; a.room.currentPlayer = lv;
    await a.room.useCard({ from: lv, card: slash, to: [t], reason: 'play' as never });
    expect(rec.prompts).toEqual(['wushuang-jink-1', 'wushuang-jink-2']);
    expect(t.hp).toBe(4); // 抵消成功
    const resp = ofType<{ player: Player; card?: Card; against?: Card; from?: Player }>(a.notes, Notify.CardResponded).filter((p) => p.player === t);
    expect(resp.map((p) => p.card?.id)).toEqual([j1.id, j2.id]); // 逐张、不合并
    expect(resp.every((p) => p.from === lv && p.against?.id === slash.id)).toBe(true);
    expect(a.room.discardPile.map((c) => c.id)).toEqual(expect.arrayContaining([j1.id, j2.id, slash.id]));
    expect(ofType(a.notes, Notify.DamageTaken)).toHaveLength(0);
    expect(ofType(a.notes, Notify.CardDeclined)).toHaveLength(0);
    const wu = used(a.notes, 'wushuang');
    expect(wu.map((p) => p.detail.mode)).toEqual(['slash', 'slash-result']);
    expect(wu[0]!.detail).toMatchObject({ target: t, card: slash });
    expect(wu[1]!.detail).toMatchObject({ target: t, jinks: 2, needed: 2, hit: false });
    // 每条实时日志各自成行：两张闪分别写；结算说明写「抵消」
    const log = a.notes.flatMap((n) => logEntries(n.type, n.payload)).map((e) => e.text);
    expect(log.filter((line) => line.includes(t.name) && line.includes('打出了') && line.includes('【闪】'))).toHaveLength(2);
    expect(textOf(Notify.SkillUsed, wu[0])).toContain('需连续使用两张【闪】');
    expect(textOf(Notify.SkillUsed, wu[1])).toContain('连续使用两张【闪】');
    expect(textOf(Notify.SkillUsed, wu[1])).toContain('抵消');
  });

  it('只出一张【闪】（第二张没有/放弃）：已出的那张仍被消耗、照样命中并受伤；日志说明不足两张', async () => {
    for (const mode of ['onlyOne', 'refuseSecond'] as const) {
      const a = wuTable(502, 2);
      const lv = a.lv; const t = at(a.players, 1);
      const slash = give(a.room, lv, 'slash', Suit.Spade, 8);
      const j1 = give(a.room, t, 'jink', Suit.Heart, 2);
      let rec: Recorder;
      if (mode === 'onlyOne') {
        rec = queueAgent({ 'wushuang-jink-1': [j1], 'wushuang-jink-2': [] });
      } else {
        const prompts: string[] = [];
        rec = {
          prompts,
          agent: {
            ...silent(),
            askForCard: async (_p, req) => {
              prompts.push(req.prompt);
              if (req.prompt !== 'wushuang-jink-1') return null; // 第二问主动放弃
              return req.candidates.some((c) => c.id === j1.id) ? j1 : null;
            },
          },
        };
      }
      t.agent = rec.agent;
      await a.room.useCard({ from: lv, card: slash, to: [t], reason: 'play' as never });
      expect(rec.prompts, mode).toEqual(['wushuang-jink-1', 'wushuang-jink-2']);
      expect(t.hp, mode).toBe(3); // 命中
      expect(t.hand, mode).toHaveLength(0); // 第一张闪已被消耗
      expect(a.room.discardPile.map((c) => c.id), mode).toEqual(expect.arrayContaining([j1.id, slash.id]));
      const resp = ofType<{ player: Player; card?: Card }>(a.notes, Notify.CardResponded).filter((p) => p.player === t);
      expect(resp.map((p) => p.card?.id), mode).toEqual([j1.id]);
      const declined = ofType<{ player: Player; prompt?: string }>(a.notes, Notify.CardDeclined).filter((p) => p.player === t);
      expect(declined.map((p) => p.prompt), mode).toEqual(['wushuang-jink-2']);
      const declineLine = textOf(Notify.CardDeclined, declined[0]);
      expect(declineLine, mode).toContain('未连续打出第 2 张【闪】');
      expect(declineLine, mode).toContain('无双');
      const result = used(a.notes, 'wushuang').find((p) => p.detail.mode === 'slash-result')!;
      expect(result.detail, mode).toMatchObject({ jinks: 1, hit: true });
      const resultLine = textOf(Notify.SkillUsed, result);
      expect(resultLine, mode).toContain('只使用了 1 张【闪】');
      expect(resultLine, mode).toContain('仍命中');
      const dmg = ofType<{ from?: Player; to: Player; amount: number }>(a.notes, Notify.DamageTaken);
      expect(dmg, mode).toHaveLength(1);
      expect(dmg[0], mode).toMatchObject({ from: lv, to: t, amount: 1 });
    }
  });

  it('一张【闪】也没有：只问一次即放弃（不空问第二张），仍命中', async () => {
    const a = wuTable(503, 2);
    const lv = a.lv; const t = at(a.players, 1);
    const slash = give(a.room, lv, 'slash', Suit.Spade, 8);
    const rec = queueAgent({});
    t.agent = rec.agent;
    await a.room.useCard({ from: lv, card: slash, to: [t], reason: 'play' as never });
    expect(rec.prompts).toEqual(['wushuang-jink-1']);
    expect(t.hp).toBe(3);
    expect(used(a.notes, 'wushuang').find((p) => p.detail.mode === 'slash-result')?.detail).toMatchObject({ jinks: 0, hit: true });
  });

  it('非吕布的【杀】仍只问一张【闪】；吕布自己不受限制（锁定技只作用于持有者使用的【杀】）', async () => {
    const a = wuTable(504, 3);
    const lv = a.lv; const other = at(a.players, 1); const t = at(a.players, 2);
    const slash = give(a.room, other, 'slash', Suit.Spade, 8);
    const j1 = give(a.room, t, 'jink', Suit.Heart, 2);
    const rec = queueAgent({ 'slash-jink': [j1] });
    t.agent = rec.agent;
    // 用普通【杀】打吕布自己：只问一次普通求闪（吕布自己响应只需一张）
    const lvJink = give(a.room, lv, 'jink', Suit.Diamond, 4);
    const rec2 = queueAgent({ 'slash-jink': [lvJink] });
    lv.agent = rec2.agent;
    await a.room.useCard({ from: other, card: slash, to: [lv], reason: 'play' as never });
    expect(rec2.prompts).toEqual(['slash-jink']);
    expect(lv.hp).toBe(4);
    expect(lv.hand.map((c) => c.id)).toEqual([]);
    // 普通【杀】打张郃：普通一次求闪，没有无双 SkillUsed
    const s2 = give(a.room, other, 'slash', Suit.Club, 9);
    t.agent = rec.agent;
    await a.room.useCard({ from: other, card: s2, to: [t], reason: 'play' as never });
    expect(rec.prompts).toEqual(['slash-jink']);
    expect(t.hp).toBe(4);
    expect(used(a.notes, 'wushuang')).toEqual([]);
  });

  it('仁王盾先令黑色【杀】无效：一张【闪】也不问、无无双结算行；红【杀】照常两闪', async () => {
    const a = wuTable(505, 2);
    const lv = a.lv; const t = at(a.players, 1);
    wear(a.room, t, 'RenwangShield', EquipSlot.Armor, Suit.Club, 2);
    const blackSlash = give(a.room, lv, 'slash', Suit.Spade, 8);
    const jink = give(a.room, t, 'jink', Suit.Heart, 2);
    const rec = queueAgent({ 'wushuang-jink-1': [jink], 'wushuang-jink-2': [jink] });
    t.agent = rec.agent;
    await a.room.useCard({ from: lv, card: blackSlash, to: [t], reason: 'play' as never });
    expect(rec.prompts).toEqual([]); // 黑色杀被仁王盾无效：不问闪
    expect(t.hp).toBe(4);
    expect(used(a.notes, 'wushuang')).toEqual([]);
    expect(used(a.notes, 'RenwangShield')).toHaveLength(1);
    expect(t.hand.map((c) => c.id)).toEqual([jink.id]);
    // 红【杀】不被仁王盾无效：需两闪
    const redSlash = give(a.room, lv, 'slash', Suit.Heart, 9);
    const j2 = give(a.room, t, 'jink', Suit.Diamond, 3);
    const rec2 = queueAgent({ 'wushuang-jink-1': [jink], 'wushuang-jink-2': [j2] });
    t.agent = rec2.agent;
    await a.room.useCard({ from: lv, card: redSlash, to: [t], reason: 'play' as never });
    expect(rec2.prompts).toEqual(['wushuang-jink-1', 'wushuang-jink-2']);
    expect(t.hp).toBe(4);
  });

  it('铁骑/烈弓类 noJink：整段跳过求闪（一张也不问），已出的封印日志照常；无双不单独再询问', async () => {
    const a = wuTable(506, 2);
    const lv = a.lv; const t = at(a.players, 1);
    lv.addSkill(createGeneralSkill('tieqi', lv)); // 同一角色同时有无双与铁骑，验证封闪优先于多闪
    const slash = give(a.room, lv, 'slash', Suit.Spade, 8);
    const j1 = give(a.room, t, 'jink', Suit.Heart, 2);
    const j2 = give(a.room, t, 'jink', Suit.Diamond, 3);
    stack(a.room, [['peach', Suit.Heart, 9]]); // 铁骑判定：红色命中
    const rec = queueAgent({ 'wushuang-jink-1': [j1], 'wushuang-jink-2': [j2] });
    t.agent = rec.agent;
    lv.agent = scripted({ invoke: (skill) => skill === 'tieqi' }).agent;
    await a.room.useCard({ from: lv, card: slash, to: [t], reason: 'play' as never });
    expect(rec.prompts).toEqual([]); // 一张闪也不问
    expect(t.hp).toBe(3);
    expect(t.hand.map((c) => c.id).sort()).toEqual([j1.id, j2.id].sort());
    expect(used(a.notes, 'tieqi').some((p) => p.detail.skipped === true)).toBe(true);
    expect(used(a.notes, 'wushuang')).toEqual([]);
  });

  it('八卦阵响应链：两张【闪】可各由八卦阵判定提供（连续两次询问各自发动、各自判定）', async () => {
    const a = wuTable(507, 2);
    const lv = a.lv; const t = at(a.players, 1);
    wear(a.room, t, 'EightDiagram', EquipSlot.Armor, Suit.Spade, 2);
    const slash = give(a.room, lv, 'slash', Suit.Spade, 8);
    const [r1, r2] = stack(a.room, [['peach', Suit.Heart, 2], ['peach', Suit.Diamond, 3]]);
    const inv: string[] = [];
    t.agent = {
      ...silent(),
      askForSkillInvoke: async (_p, skill) => {
        inv.push(skill);
        return skill === 'EightDiagram' || skill === 'bazhen';
      },
    };
    await a.room.useCard({ from: lv, card: slash, to: [t], reason: 'play' as never });
    expect(inv.filter((s) => s === 'EightDiagram')).toHaveLength(2);
    const judges = ofType<{ reason: string; good: boolean; card?: Card }>(a.notes, Notify.JudgeFinished).filter((j) => j.reason === 'EightDiagram');
    expect(judges.map((j) => [j.good, j.card?.id])).toEqual([[true, r1!.id], [true, r2!.id]]);
    const resp = ofType<{ player: Player; card?: Card; skill?: string }>(a.notes, Notify.CardResponded).filter((p) => p.player === t);
    expect(resp).toHaveLength(2);
    expect(resp.every((p) => p.skill === 'EightDiagram')).toBe(true);
    expect(t.hp).toBe(4); // 两张虚拟闪抵消
    expect(used(a.notes, 'wushuang').find((p) => p.detail.mode === 'slash-result')?.detail).toMatchObject({ jinks: 2, hit: false });
  });

  it('倾国响应链：两张黑色手牌各当一张【闪】连续打出（逐张消耗，两行日志各写转化子牌）', async () => {
    const a = wuTable(513, 2);
    const lv = a.lv; const t = at(a.players, 1);
    landGeneral(t, 'zhenji'); // 倾国：黑色手牌当【闪】
    const slash = give(a.room, lv, 'slash', Suit.Spade, 8);
    const b1 = give(a.room, t, 'slash', Suit.Club, 9);
    const b2 = give(a.room, t, 'jink', Suit.Spade, 10);
    const inv: string[] = [];
    const discards: number[][] = [];
    t.agent = {
      ...silent(),
      askForSkillInvoke: async (_p, skill) => { inv.push(skill); return skill === 'qingguo'; },
      askForDiscard: async (_p, req) => {
        if (req.purpose === 'viewAs' && req.reason === 'qingguo') {
          const pick = req.candidates[0] ?? null;
          discards.push(pick ? [pick.id] : []);
          return pick ? [pick] : [];
        }
        return req.candidates.slice(0, req.count);
      },
    };
    await a.room.useCard({ from: lv, card: slash, to: [t], reason: 'play' as never });
    expect(inv.filter((s) => s === 'qingguo')).toHaveLength(2); // 两次询问各自发动倾国
    expect(discards).toEqual([[b1.id], [b2.id]]);
    expect(t.hp).toBe(t.maxHp); // 甄姬 3 体力：两张虚拟闪抵消，未受伤
    expect(t.hand).toHaveLength(0);
    const resp = ofType<{ player: Player; card?: Card; skill?: string; subcards?: Card[] }>(a.notes, Notify.CardResponded).filter((p) => p.player === t);
    expect(resp).toHaveLength(2);
    expect(resp[0]!.skill).toBe('qingguo');
    expect(resp.every((p) => p.card?.objectName === 'jink')).toBe(true);
    const lines = resp.map((p) => textOf(Notify.CardResponded, p));
    expect(lines[0]).toContain('倾国');
    expect(lines[0]).toContain(cardLabel(b1));
    expect(lines[1]).toContain('倾国');
    expect(lines[1]).toContain(cardLabel(b2));
  });

  it('青龙偃月刀追刀：两张【闪】抵消首杀 → SlashMissed 触发追刀；第二张【杀】仍是无双杀（新目标求两张闪）', async () => {
    const a = wuTable(508, 2);
    const lv = a.lv; const t = at(a.players, 1);
    wear(a.room, lv, 'Blade', EquipSlot.Weapon, Suit.Spade, 5);
    const slash1 = give(a.room, lv, 'slash', Suit.Spade, 8);
    const slash2 = give(a.room, lv, 'slash', Suit.Club, 9);
    const j1 = give(a.room, t, 'jink', Suit.Heart, 2);
    const j2 = give(a.room, t, 'jink', Suit.Diamond, 3);
    const rec = queueAgent({ 'wushuang-jink-1': [j1], 'wushuang-jink-2': [j2] });
    t.agent = rec.agent;
    lv.agent = scripted({
      play: (req) => {
        if (req.purpose !== 'blade') return null;
        const cand = req.candidates.find((c) => c.card.id === slash2.id);
        return cand ? { card: cand.card, targets: [...cand.targets] } : null;
      },
    }).agent;
    await a.room.useCard({ from: lv, card: slash1, to: [t], reason: 'play' as never });
    expect(used(a.notes, 'Blade')).toHaveLength(1);
    const usedSlashes = ofType<{ player: Player; card?: Card; forcedBy?: string }>(a.notes, Notify.CardUsed).filter((p) => p.player === lv && p.card?.objectName === 'slash');
    expect(usedSlashes.map((u) => u.card?.id)).toEqual([slash1.id, slash2.id]);
    expect(usedSlashes[1]!.forcedBy).toBe('blade');
    // 首杀：两张闪抵消（无伤）；追刀：一张闪也没有 → 命中 1 点
    expect(rec.prompts).toEqual(['wushuang-jink-1', 'wushuang-jink-2', 'wushuang-jink-1']);
    expect(t.hp).toBe(3);
    const dmg = ofType<{ from?: Player; to: Player; card?: Card }>(a.notes, Notify.DamageTaken);
    expect(dmg).toHaveLength(1);
    expect(dmg[0]).toMatchObject({ from: lv, to: t });
    expect(dmg[0]!.card?.id).toBe(slash2.id);
    const results = used(a.notes, 'wushuang').filter((p) => p.detail.mode === 'slash-result');
    expect(results.map((p) => [p.detail.jinks, p.detail.hit])).toEqual([[2, false], [0, true]]);
  });

  it('贯石斧：两张【闪】抵消后可弃两张牌强制命中（SlashMissed 仅在两张都出后触发）', async () => {
    const a = wuTable(509, 2);
    const lv = a.lv; const t = at(a.players, 1);
    wear(a.room, lv, 'Axe', EquipSlot.Weapon, Suit.Diamond, 5);
    const slash = give(a.room, lv, 'slash', Suit.Spade, 8);
    give(a.room, lv, 'jink', Suit.Club, 4);
    give(a.room, lv, 'jink', Suit.Heart, 6);
    const j1 = give(a.room, t, 'jink', Suit.Heart, 2);
    const j2 = give(a.room, t, 'jink', Suit.Diamond, 3);
    t.agent = queueAgent({ 'wushuang-jink-1': [j1], 'wushuang-jink-2': [j2] }).agent;
    let axeInvoked = false;
    lv.agent = scripted({
      invoke: (skill) => {
        if (skill === 'Axe') axeInvoked = true;
        return skill === 'Axe';
      },
      discard: (req) => req.candidates.slice(0, req.count),
    }).agent;
    await a.room.useCard({ from: lv, card: slash, to: [t], reason: 'play' as never });
    expect(axeInvoked).toBe(true);
    expect(t.hp).toBe(3); // 贯石斧强制命中
    expect(t.hand).toHaveLength(0);
    expect(used(a.notes, 'Axe')).toHaveLength(1);
    expect(used(a.notes, 'wushuang').find((p) => p.detail.mode === 'slash-result')?.detail).toMatchObject({ jinks: 2, hit: false });
    expect(ofType<{ to: Player; amount: number }>(a.notes, Notify.DamageTaken)[0]).toMatchObject({ to: t, amount: 1 });
  });

  it('AI 自动连续应答：目标有 2 张【闪】时依次打出两张抵消；只有 1 张时出掉第一张后仍受伤', async () => {
    const a = wuTable(510, 2);
    const lv = a.lv; const t = at(a.players, 1);
    const slash = give(a.room, lv, 'slash', Suit.Spade, 8);
    give(a.room, t, 'jink', Suit.Heart, 2);
    give(a.room, t, 'jink', Suit.Diamond, 3);
    t.agent = new AiAgent();
    await a.room.useCard({ from: lv, card: slash, to: [t], reason: 'play' as never });
    expect(t.hp).toBe(4);
    expect(t.hand).toHaveLength(0);
    expect(ofType(a.notes, Notify.CardResponded).filter((p) => (p as { player?: Player }).player === t)).toHaveLength(2);

    const b = wuTable(511, 2);
    const lv2 = b.lv; const t2 = at(b.players, 1);
    const sl2 = give(b.room, lv2, 'slash', Suit.Spade, 8);
    give(b.room, t2, 'jink', Suit.Heart, 2);
    t2.agent = new AiAgent();
    await b.room.useCard({ from: lv2, card: sl2, to: [t2], reason: 'play' as never });
    expect(t2.hp).toBe(3);
    expect(t2.hand).toHaveLength(0);
  });
});

describe('吕布 · 无双：【决斗】对手每次需连续两张【杀】', () => {
  const duelTable = (seed: number) => {
    const a = wuTable(seed, 2);
    return { ...a, lv: a.lv, x: at(a.players, 1) };
  };

  it('吕布对他人【决斗】：对方每轮需连续两张【杀】，吕布自己响应只需一张；轮流出牌逐张记录', async () => {
    const a = duelTable(521);
    const { lv, x } = a;
    const duel = give(a.room, lv, 'duel', Suit.Spade, 1, CardType.Trick);
    const lSlash = give(a.room, lv, 'slash', Suit.Diamond, 6);
    const s1 = give(a.room, x, 'slash', Suit.Club, 7);
    const s2 = give(a.room, x, 'slash', Suit.Spade, 8);
    const lRec = queueAgent({ 'duel-slash': [lSlash] });
    const xRec = queueAgent({ 'wushuang-slash-1': [s1], 'wushuang-slash-2': [s2] });
    lv.agent = lRec.agent; x.agent = xRec.agent;
    lv.phase = 'play' as never; a.room.currentPlayer = lv;
    await a.room.useCard({ from: lv, card: duel, to: [x], reason: 'play' as never });
    // 第一轮：X 连出两张杀；第二轮：吕布作为被挑战方只出一张杀；第三轮：X 无杀 → 受伤
    expect(xRec.prompts).toEqual(['wushuang-slash-1', 'wushuang-slash-2', 'wushuang-slash-1']);
    expect(lRec.prompts).toEqual(['duel-slash']);
    expect(lv.hp).toBe(4);
    expect(x.hp).toBe(3);
    expect(x.hand).toHaveLength(0);
    const resp = ofType<{ player: Player; card?: Card }>(a.notes, Notify.CardResponded);
    expect(resp.filter((p) => p.player === x).map((p) => p.card?.id)).toEqual([s1.id, s2.id]);
    expect(resp.filter((p) => p.player === lv).map((p) => p.card?.id)).toEqual([lSlash.id]);
    expect(a.room.discardPile.map((c) => c.id)).toEqual(expect.arrayContaining([duel.id, s1.id, s2.id, lSlash.id]));
    const dmg = ofType<{ from?: Player; to: Player; card?: Card }>(a.notes, Notify.DamageTaken);
    expect(dmg).toHaveLength(1);
    expect(dmg[0]).toMatchObject({ from: lv, to: x });
    expect(dmg[0]!.card?.id).toBe(duel.id);
    const duels = used(a.notes, 'wushuang').filter((p) => p.detail.mode === 'duel');
    expect(duels.length).toBeGreaterThan(0);
    expect(duels.every((p) => p.player === lv && p.detail.target === x)).toBe(true);
    expect(textOf(Notify.SkillUsed, duels[0])).toContain('每次需连续打出两张【杀】');
    const declined = ofType<{ player: Player; prompt?: string }>(a.notes, Notify.CardDeclined).filter((p) => p.player === x);
    expect(declined.map((p) => p.prompt)).toEqual(['wushuang-slash-1']);
    expect(textOf(Notify.CardDeclined, declined[0])).toContain('未连续打出第 1 张【杀】');
    // 响应日志逐张写（两次 X 的杀分别一条，各带自己的牌面）
    const xResp = resp.filter((p) => p.player === x);
    expect(xResp).toHaveLength(2);
    const xLines = xResp.map((p) => textOf(Notify.CardResponded, p));
    expect(xLines[0]).toContain(x.name);
    expect(xLines[0]).toContain('打出了');
    expect(xLines[0]).toContain('【杀】');
    expect(xLines[0]).toContain(cardLabel(s1));
    expect(xLines[1]).toContain(cardLabel(s2));
  });

  it('只出一张【杀】不足响应：已出的杀消耗、仍受 1 点伤害', async () => {
    const a = duelTable(522);
    const { lv, x } = a;
    const duel = give(a.room, lv, 'duel', Suit.Spade, 1, CardType.Trick);
    const s1 = give(a.room, x, 'slash', Suit.Club, 7);
    const lRec = queueAgent({});
    const xRec = queueAgent({ 'wushuang-slash-1': [s1], 'wushuang-slash-2': [] });
    lv.agent = lRec.agent; x.agent = xRec.agent;
    await a.room.useCard({ from: lv, card: duel, to: [x], reason: 'play' as never });
    expect(xRec.prompts).toEqual(['wushuang-slash-1', 'wushuang-slash-2']);
    expect(lRec.prompts).toEqual([]); // 没轮到吕布响应
    expect(x.hp).toBe(3);
    expect(x.hand).toHaveLength(0); // 第一张杀已打出并弃置
    expect(a.room.discardPile.map((c) => c.id)).toEqual(expect.arrayContaining([s1.id, duel.id]));
    const dmg = ofType<{ from?: Player; to: Player; card?: Card }>(a.notes, Notify.DamageTaken);
    expect(dmg).toHaveLength(1);
    expect(dmg[0]).toMatchObject({ from: lv, to: x });
    const declined = ofType<{ player: Player; prompt?: string }>(a.notes, Notify.CardDeclined).filter((p) => p.player === x);
    expect(declined.map((p) => p.prompt)).toEqual(['wushuang-slash-2']);
  });

  it('他人对吕布【决斗】：吕布响应只需一张【杀】；对方每次需两张', async () => {
    const a = duelTable(523);
    const { lv, x } = a;
    const duel = give(a.room, x, 'duel', Suit.Spade, 1, CardType.Trick);
    const lSlash = give(a.room, lv, 'slash', Suit.Diamond, 6);
    const lRec = queueAgent({ 'duel-slash': [lSlash] });
    const xRec = queueAgent({});
    lv.agent = lRec.agent; x.agent = xRec.agent;
    x.phase = 'play' as never; a.room.currentPlayer = x;
    await a.room.useCard({ from: x, card: duel, to: [lv], reason: 'play' as never });
    // 第一轮吕布出 1 张杀；第二轮 X 需两张但一张也没有 → X 受伤
    expect(lRec.prompts).toEqual(['duel-slash']);
    expect(xRec.prompts).toEqual(['wushuang-slash-1']);
    expect(lv.hp).toBe(4);
    expect(lv.hand).toHaveLength(0);
    expect(x.hp).toBe(3);
    const dmg = ofType<{ from?: Player; to: Player }>(a.notes, Notify.DamageTaken);
    expect(dmg).toHaveLength(1);
    expect(dmg[0]).toMatchObject({ from: lv, to: x });
    expect(used(a.notes, 'wushuang').filter((p) => p.detail.mode === 'duel').every((p) => p.detail.target === x)).toBe(true);
  });

  it('AI：面对吕布的【决斗】自动连续打出两张【杀】；只有一张时出了第一张仍受伤', async () => {
    const a = duelTable(524);
    const { lv, x } = a;
    const duel = give(a.room, lv, 'duel', Suit.Spade, 1, CardType.Trick);
    give(a.room, x, 'slash', Suit.Club, 7);
    give(a.room, x, 'slash', Suit.Spade, 8);
    x.agent = new AiAgent();
    lv.agent = silent();
    await a.room.useCard({ from: lv, card: duel, to: [x], reason: 'play' as never });
    // X 用两张杀响第一轮；吕布无杀 → 吕布受伤 1
    expect(x.hand).toHaveLength(0);
    expect(lv.hp).toBe(3);
    expect(x.hp).toBe(4);

    const b = duelTable(525);
    const duel2 = give(b.room, b.lv, 'duel', Suit.Spade, 1, CardType.Trick);
    give(b.room, b.x, 'slash', Suit.Club, 7);
    b.x.agent = new AiAgent();
    b.lv.agent = silent();
    await b.room.useCard({ from: b.lv, card: duel2, to: [b.x], reason: 'play' as never });
    expect(b.x.hp).toBe(3); // 只出一张不够
    expect(b.x.hand).toHaveLength(0);
    expect(b.lv.hp).toBe(4);
  });
});
