import { describe, expect, it } from 'vitest';
import { AiAgent } from '../src/ai/ai-agent';
import {
  CardType, EquipSlot, Notify, Phase, Place, Role, Suit, landGeneral, playPhases,
} from '../src/engine';
import type { Card, CardRequest, Player } from '../src/engine';
import { HumanAgent } from '../src/web/human-agent';
import { logEntries } from '../src/web/log';
import { askText } from '../src/web/request';
import { multiChoiceSelectable } from '../src/web/selection';
import { at, give, ofType, scripted, silent, stack, table, used, wear } from './m2-batch5-helpers';

// ── 1. 神速②：乐不思蜀已标记跳过出牌阶段时不得发动 ─────────────────────────

describe('批3复验修 · 神速②与已跳过阶段', () => {
  it('出牌阶段已被 skipPhase(Play) 标记：不询问选项2、不弃装备、不出杀且无 pendingSkip 残留；无标记/后续回合仍可发动', async () => {
    const a = table(2, 201);
    const xh = at(a.players, 0); const t = at(a.players, 1);
    landGeneral(xh, 'xiahouyuan'); t.maxHp = 4; t.setHp(4);
    const bow = wear(a.room, xh, 'Crossbow', EquipSlot.Weapon, Suit.Club, 1);
    xh.skipPhase(Phase.Play); // 与乐不思蜀判定失败同一调用
    const s = scripted({ invoke: () => true, pick: (c) => c[0] ?? null });
    xh.agent = s.agent; t.agent = silent();
    await playPhases(a.room, xh, [Phase.Play]);
    expect(s.invoked).toEqual([]); // 未被询问选项2
    expect(used(a.notes, 'shensu')).toEqual([]);
    expect(xh.equips.get(EquipSlot.Weapon)?.id).toBe(bow.id); // 未弃装备
    expect(a.room.discardPile).toEqual([]);
    expect(t.hp).toBe(4); // 未出虚拟杀
    expect(ofType<{ phase: string }>(a.notes, Notify.PhaseSkipped).map((p) => p.phase)).toEqual(['play']);
    expect(xh.skippedPhases.has(Phase.Play)).toBe(true);

    // 正常（无标记）时选项2仍照常工作
    const b = table(2, 202);
    const x2 = at(b.players, 0); const t2 = at(b.players, 1);
    landGeneral(x2, 'xiahouyuan'); t2.maxHp = 4; t2.setHp(4);
    const bow2 = wear(b.room, x2, 'Crossbow', EquipSlot.Weapon, Suit.Club, 1);
    x2.agent = scripted({ invoke: () => true, pick: (c) => c[0] ?? null }).agent; t2.agent = silent();
    await playPhases(b.room, x2, [Phase.Play]);
    expect(used(b.notes, 'shensu').map((r) => r.detail.option)).toEqual([2]);
    expect(x2.equips.has(EquipSlot.Weapon)).toBe(false);
    expect(b.room.discardPile.map((c) => c.id)).toEqual([bow2.id]);
    expect(t2.hp).toBe(3);
    expect(ofType<{ phase: string }>(b.notes, Notify.PhaseSkipped).map((p) => p.phase)).toEqual(['play']);

    // 跨回合：标记回合不开，下一回合（TurnEnd 清标记后）可正常发动选项2
    const c = table(2, 203);
    const x3 = at(c.players, 0); const t3 = at(c.players, 1);
    landGeneral(x3, 'xiahouyuan'); t3.maxHp = 4; t3.setHp(4);
    wear(c.room, x3, 'Crossbow', EquipSlot.Weapon, Suit.Club, 1);
    c.room.setDrawPile([]);
    const sc = scripted({ invoke: () => true, pick: (x) => x[0] ?? null });
    x3.agent = sc.agent; t3.agent = silent();
    x3.skipPhase(Phase.Play);
    await playPhases(c.room, x3, [Phase.Play]);
    expect(used(c.notes, 'shensu')).toEqual([]);
    expect(t3.hp).toBe(4);
    expect(x3.equips.size).toBe(1);
    x3.clearSkippedPhases(); // 等同 TurnEnd 清理本回合跳过标记
    await playPhases(c.room, x3, [Phase.Play]); // 下一回合：选项2正常发动
    expect(used(c.notes, 'shensu').map((r) => r.detail.option)).toEqual([2]);
    expect(t3.hp).toBe(3);
    expect(x3.equips.size).toBe(0);
  });

  it('乐不思蜀真实判定失败标记出牌阶段 → 神速②不问不弃不出杀；克己不受此局部修改影响', async () => {
    const a = table(2, 204);
    const xh = at(a.players, 0); const t = at(a.players, 1);
    landGeneral(xh, 'xiahouyuan'); t.maxHp = 4; t.setHp(4);
    const bow = wear(a.room, xh, 'Crossbow', EquipSlot.Weapon, Suit.Club, 1);
    const indulgence = a.room.createCard('indulgence', Suit.Spade, 6, CardType.Trick);
    xh.addCard(indulgence, Place.DelayedTrick);
    a.room.setCardMapping(indulgence.id, xh, Place.DelayedTrick);
    // 判定牌非红桃 → 乐不思蜀生效，跳过出牌阶段；随后摸牌阶段摸两张
    stack(a.room, [['slash', Suit.Spade, 7], ['jink', Suit.Diamond, 4], ['jink', Suit.Club, 5]]);
    const s = scripted({ invoke: () => true, pick: (c) => c[0] ?? null });
    xh.agent = s.agent; t.agent = silent();
    await playPhases(a.room, xh, [Phase.Judge, Phase.Draw, Phase.Play]);
    // 选项①跳过判定与摸牌（乐不思蜀不判定、不标记出牌阶段），因此本回合选项②仍可正常发动
    expect(used(a.notes, 'shensu').map((r) => r.detail.option)).toEqual([1, 2]);
    expect(xh.equips.has(EquipSlot.Weapon)).toBe(false);
    expect(t.hp).toBe(2); // 两张虚拟杀各命中 1 次
    expect(bow).toBeDefined();
    // 另一组：不发动选项①，让乐不思蜀真实判定失败 → 标记出牌阶段 → 选项②不问
    const a2 = table(2, 2041);
    const xh2 = at(a2.players, 0); const t2b = at(a2.players, 1);
    landGeneral(xh2, 'xiahouyuan'); t2b.maxHp = 4; t2b.setHp(4);
    const bow2 = wear(a2.room, xh2, 'Crossbow', EquipSlot.Weapon, Suit.Club, 1);
    const ind2 = a2.room.createCard('indulgence', Suit.Spade, 6, CardType.Trick);
    xh2.addCard(ind2, Place.DelayedTrick);
    a2.room.setCardMapping(ind2.id, xh2, Place.DelayedTrick);
    stack(a2.room, [['slash', Suit.Spade, 7], ['jink', Suit.Diamond, 4], ['jink', Suit.Club, 5]]);
    const s2 = scripted({ invoke: (skill, data) => skill !== 'shensu' || (data as { option?: number } | undefined)?.option === 2, pick: (c) => c[0] ?? null });
    xh2.agent = s2.agent; t2b.agent = silent();
    await playPhases(a2.room, xh2, [Phase.Judge, Phase.Draw, Phase.Play]);
    expect(used(a2.notes, 'shensu')).toEqual([]);
    expect(xh2.equips.get(EquipSlot.Weapon)?.id).toBe(bow2.id);
    expect(t2b.hp).toBe(4);
    expect(ofType<{ phase: string }>(a2.notes, Notify.PhaseSkipped).map((p) => p.phase)).toContain('play');
    expect(xh2.hand.map((c) => c.objectName)).toEqual(['jink', 'jink']); // 判定牌被乐不思蜀消耗、正常摸2

    // 克己：同样被 marker 跳过出牌阶段后，弃牌阶段前仍可询问并跳过弃牌阶段
    const b = table(2, 205);
    const lm = at(b.players, 0);
    landGeneral(lm, 'lvmeng');
    lm.maxHp = 4; lm.setHp(4);
    stack(b.room, [['jink', Suit.Diamond, 4], ['jink', Suit.Club, 5], ['jink', Suit.Heart, 6], ['jink', Suit.Spade, 7], ['jink', Suit.Heart, 8]]);
    b.room.setDrawPile([]);
    lm.hand.push();
    lm.skipPhase(Phase.Play);
    const sb = scripted({ invoke: (skill) => skill === 'keji' });
    lm.agent = sb.agent;
    lm.phase = Phase.Play; // 模拟出牌阶段开始后留下的历史；直接跑 Play(标记跳过)+Discard
    await playPhases(b.room, lm, [Phase.Play, Phase.Discard]);
    expect(sb.invoked).toContain('keji');
    expect(used(b.notes, 'keji')).toHaveLength(1);
    expect(ofType<{ phase: string }>(b.notes, Notify.PhaseSkipped).map((p) => p.phase)).toEqual(expect.arrayContaining(['play', 'discard']));
  });
});

// ── 2. 享乐：CardEffected 早于雌雄/仁王盾；铁骑迁到 SlashProceeding ──────────

describe('批3复验修 · 享乐先于雌雄双股剑/仁王盾（Chibi CardEffected）', () => {
  it('A 雌雄：女性角色用最后一张杀打空手刘禅——享乐先判无基本，杀直接无效；不触发雌雄、不摸桃、刘禅不掉血', async () => {
    const a = table(2, 211);
    const liu = at(a.players, 0); const atk = at(a.players, 1);
    landGeneral(liu, 'liushan'); landGeneral(atk, 'diaochan'); // 貂蝉女性，刘禅男性
    wear(a.room, atk, 'DoubleSword', EquipSlot.Weapon, Suit.Spade, 2);
    liu.hand.length = 0; // 空手
    const slash = give(a.room, atk, 'slash', Suit.Club, 8); // 唯一手牌（最后一张）
    const [top] = stack(a.room, [['peach', Suit.Heart, 3]]);
    const s = scripted({ invoke: () => true, choice: (req) => (req.skill === 'xiangle' ? 'discard' : (req.choices[0] ?? '')) });
    atk.agent = s.agent; liu.agent = silent();
    await a.room.useCard({ from: atk, card: slash, to: [liu], reason: 'play' });
    expect(liu.hp).toBe(3);
    expect(used(a.notes, 'xiangle')[0]?.detail).toMatchObject({ mode: 'no-basic', target: atk });
    expect(s.choices).toEqual([]); // 无基本牌：不询问二选一
    expect(used(a.notes, 'DoubleSword')).toEqual([]); // 雌雄未触发
    expect(ofType<{ player: Player; cards: Card[] }>(a.notes, Notify.CardsDrawn).filter((d) => d.player === atk)).toEqual([]);
    expect(a.room.deck.map((c) => c.id)).toEqual([top!.id]); // 牌堆顶桃未被摸走
    expect(atk.hand).toHaveLength(0);
    expect(a.room.discardPile.map((c) => c.id)).toEqual([slash.id]);
  });

  it('雌雄：使用者另有基本牌并支付享乐后，雌雄才触发（顺序：享乐弃基本 → 雌雄二选一）；拒绝享乐则雌雄不触发', async () => {
    // 支付：手牌 [杀, 桃]，刘禅有 1 手牌
    const a = table(2, 212);
    const liu = at(a.players, 0); const atk = at(a.players, 1);
    landGeneral(liu, 'liushan'); landGeneral(atk, 'diaochan');
    wear(a.room, atk, 'DoubleSword', EquipSlot.Weapon, Suit.Spade, 2);
    give(a.room, liu, 'jink', Suit.Heart, 5);
    const slash = give(a.room, atk, 'slash', Suit.Club, 8);
    const peach = give(a.room, atk, 'peach', Suit.Heart, 3);
    const [drawn] = stack(a.room, [['jink', Suit.Diamond, 4]]);
    const order: string[] = [];
    atk.agent = {
      ...silent(),
      askForChoice: async (_p, req) => {
        order.push(`choice:${req.skill}`);
        return req.skill === 'xiangle' ? 'discard' : (req.choices[0] ?? '');
      },
      askForDiscard: async (_p, req) => {
        order.push(`discard:${req.reason}`);
        return req.candidates.filter((c) => c.id === peach.id).slice(0, req.count);
      },
    };
    liu.agent = {
      ...silent(),
      askForChoice: async (_p, req) => {
        order.push(`choice:${req.skill}`); // 雌雄二选一问的是目标刘禅
        return req.skill === 'DoubleSword' ? 'draw' : (req.choices[0] ?? '');
      },
      askForCard: async () => null,
    };
    await a.room.useCard({ from: atk, card: slash, to: [liu], reason: 'play' });
    expect(order).toEqual(['choice:xiangle', 'discard:xiangle', 'choice:DoubleSword']);
    expect(a.room.discardPile.map((c) => c.id)).toContain(peach.id); // 基本牌先被享乐弃掉
    const rows = a.notes.filter((n) => n.type === Notify.SkillUsed).map((n) => (n.payload as { skill: string }).skill).filter((k) => k === 'xiangle' || k === 'DoubleSword');
    expect(rows).toEqual(['xiangle', 'DoubleSword']);
    // 雌雄让刘禅选摸牌 → 貂蝉摸牌堆顶 1 张
    expect(atk.hand.map((c) => c.id)).toContain(drawn!.id);
    // 刘禅没闪 → 受到伤害
    expect(liu.hp).toBe(2);

    // 拒绝享乐：杀无效，雌雄不触发，基本牌保留
    const b = table(2, 213);
    const l2 = at(b.players, 0); const a2 = at(b.players, 1);
    landGeneral(l2, 'liushan'); landGeneral(a2, 'diaochan');
    wear(b.room, a2, 'DoubleSword', EquipSlot.Weapon, Suit.Spade, 2);
    give(b.room, l2, 'jink', Suit.Heart, 5);
    const s2 = give(b.room, a2, 'slash', Suit.Club, 8);
    const p2 = give(b.room, a2, 'peach', Suit.Heart, 3);
    const s = scripted({ invoke: () => true, choice: (req) => (req.skill === 'xiangle' ? 'giveUp' : (req.choices[0] ?? '')) });
    a2.agent = s.agent; l2.agent = silent();
    await b.room.useCard({ from: a2, card: s2, to: [l2], reason: 'play' });
    expect(l2.hp).toBe(3);
    expect(a2.hand.map((c) => c.id)).toEqual([p2.id]);
    expect(used(b.notes, 'DoubleSword')).toEqual([]);
    expect(s.choices.map((c) => c.skill)).toEqual(['xiangle']);
  });

  it('B 仁王盾：享乐先询问；付基本牌后再由仁王盾令黑杀无效（白付）；拒绝则不付基本、仁王盾无需生效；红杀不被仁王盾无效', async () => {
    // 付基本 → 仍被仁王盾无效
    const a = table(2, 214);
    const liu = at(a.players, 0); const atk = at(a.players, 1);
    landGeneral(liu, 'liushan');
    wear(a.room, liu, 'RenwangShield', EquipSlot.Armor, Suit.Club, 2);
    const sl = give(a.room, atk, 'slash', Suit.Spade, 8);
    const peach = give(a.room, atk, 'peach', Suit.Heart, 3);
    const order: string[] = [];
    atk.agent = {
      ...silent(),
      askForChoice: async (_p, req) => { order.push(req.skill ?? ''); return req.skill === 'xiangle' ? 'discard' : (req.choices[0] ?? ''); },
      askForDiscard: async (_p, req) => { order.push(`discard:${req.reason}`); return [peach]; },
    };
    liu.agent = silent();
    await a.room.useCard({ from: atk, card: sl, to: [liu], reason: 'play' });
    expect(order).toEqual(['xiangle', 'discard:xiangle']);
    const skills = a.notes.filter((n) => n.type === Notify.SkillUsed).map((n) => (n.payload as { skill: string }).skill).filter((k) => k === 'xiangle' || k === 'RenwangShield');
    expect(skills).toEqual(['xiangle', 'RenwangShield']); // 先享乐支付，后仁王盾无效
    expect(liu.hp).toBe(3);
    expect(atk.hand).toHaveLength(0); // 桃白付
    expect(a.room.discardPile.map((c) => c.id)).toEqual(expect.arrayContaining([peach.id, sl.id]));

    // 拒绝享乐 → 杀无效；仁王盾不必生效（未发 SkillUsed）；基本保留
    const b = table(2, 215);
    const l2 = at(b.players, 0); const a2 = at(b.players, 1);
    landGeneral(l2, 'liushan');
    wear(b.room, l2, 'RenwangShield', EquipSlot.Armor, Suit.Club, 2);
    const sl2 = give(b.room, a2, 'slash', Suit.Spade, 8);
    const peach2 = give(b.room, a2, 'peach', Suit.Heart, 3);
    a2.agent = scripted({ invoke: () => true, choice: (req) => (req.skill === 'xiangle' ? 'giveUp' : (req.choices[0] ?? '')) }).agent;
    l2.agent = silent();
    await b.room.useCard({ from: a2, card: sl2, to: [l2], reason: 'play' });
    expect(l2.hp).toBe(3);
    expect(a2.hand.map((c) => c.id)).toEqual([peach2.id]);
    expect(used(b.notes, 'RenwangShield')).toEqual([]);
    expect(used(b.notes, 'xiangle')[0]?.detail.mode).toBe('nullified');

    // 红杀 + 仁王盾：享乐支付后仁王盾不生效（只挡黑杀），杀照常命中
    const c = table(2, 216);
    const l3 = at(c.players, 0); const a3 = at(c.players, 1);
    landGeneral(l3, 'liushan');
    wear(c.room, l3, 'RenwangShield', EquipSlot.Armor, Suit.Club, 2);
    const red = give(c.room, a3, 'slash', Suit.Heart, 8);
    give(c.room, a3, 'peach', Suit.Heart, 3);
    a3.agent = scripted({ invoke: () => true, choice: (req) => (req.skill === 'xiangle' ? 'discard' : (req.choices[0] ?? '')), discard: () => [] }).agent;
    // discard 默认实现需要真实返回：用自定义
    a3.agent = {
      ...silent(),
      askForChoice: async (_p, req) => (req.skill === 'xiangle' ? 'discard' : (req.choices[0] ?? '')),
      askForDiscard: async (_p, req) => req.candidates.slice(0, req.count),
      askForCard: async () => null,
    };
    l3.agent = silent();
    await c.room.useCard({ from: a3, card: red, to: [l3], reason: 'play' });
    expect(l3.hp).toBe(2); // 支付基本后红杀命中（仁王盾只挡黑杀）
    expect(used(c.notes, 'RenwangShield')).toEqual([]);
    expect(used(c.notes, 'xiangle')[0]?.detail.mode).toBe('discard');
  });

  it('铁骑迁移到 SlashProceeding：享乐无效（拒付/无基本）时不询问不判定不写命中；支付后红判封闪、黑判可闪；顺序在享乐之后', async () => {
    // 拒付享乐：铁骑完全不询问/不判定
    const a = table(2, 217);
    const liu = at(a.players, 0); const mc = at(a.players, 1);
    landGeneral(liu, 'liushan'); landGeneral(mc, 'machao');
    const sl = give(a.room, mc, 'slash', Suit.Spade, 8);
    give(a.room, mc, 'peach', Suit.Heart, 3);
    give(a.room, liu, 'jink', Suit.Heart, 4);
    stack(a.room, [['peach', Suit.Heart, 9]]); // 红判定牌（若被错误消耗会看出）
    const s = scripted({ invoke: (skill) => skill === 'tieqi', choice: (req) => (req.skill === 'xiangle' ? 'giveUp' : (req.choices[0] ?? '')) });
    mc.agent = s.agent; liu.agent = silent();
    await a.room.useCard({ from: mc, card: sl, to: [liu], reason: 'play' });
    expect(s.invoked.filter((k) => k === 'tieqi')).toEqual([]);
    expect(used(a.notes, 'tieqi')).toEqual([]);
    expect(ofType(a.notes, Notify.JudgeFinished)).toEqual([]);
    expect(liu.hp).toBe(3);
    expect(a.room.deck).toHaveLength(1);

    // 支付享乐 + 红判：铁骑命中封闪，刘禅手里的闪不出、不掉血？命中则不能闪 → 受伤
    const b = table(2, 218);
    const l2 = at(b.players, 0); const m2 = at(b.players, 1);
    landGeneral(l2, 'liushan'); landGeneral(m2, 'machao');
    const sl2 = give(b.room, m2, 'slash', Suit.Spade, 8);
    give(b.room, m2, 'peach', Suit.Heart, 3);
    const jink = give(b.room, l2, 'jink', Suit.Heart, 4);
    stack(b.room, [['peach', Suit.Heart, 9]]); // 红
    const sb = scripted({ invoke: (skill) => skill === 'tieqi', choice: (req) => (req.skill === 'xiangle' ? 'discard' : (req.choices[0] ?? '')), discard: (req) => req.candidates.slice(0, req.count) });
    m2.agent = sb.agent; l2.agent = { ...silent(), askForCard: async (_p: Player, req: CardRequest) => (req.pattern === 'jink' ? jink : null) };
    const order: string[] = [];
    const origOnNotify = b.notes.length;
    await b.room.useCard({ from: m2, card: sl2, to: [l2], reason: 'play' });
    for (const n of b.notes.slice(origOnNotify)) {
      if (n.type === Notify.SkillUsed) {
        const p = n.payload as { skill: string; detail?: { hit?: boolean } };
        if (p.skill === 'xiangle' || p.skill === 'tieqi') order.push(`${p.skill}${p.detail?.hit === undefined ? '' : `:${String(p.detail.hit)}`}`);
      }
    }
    expect(order).toEqual(['xiangle', 'tieqi', 'tieqi:true', 'tieqi']); // 享乐支付 → 铁骑发动/命中 → 跳过求闪行
    expect(l2.hp).toBe(2); // 被封闪命中
    expect(l2.hand.map((c) => c.id)).toContain(jink.id); // 闪仍在手，未被询问
    expect(used(b.notes, 'tieqi').some((r) => r.detail.hit === true)).toBe(true);

    // 支付享乐 + 黑判：铁骑未命中，刘禅可正常出闪（闪被消耗、不掉血）
    const c = table(2, 219);
    const l3 = at(c.players, 0); const m3 = at(c.players, 1);
    landGeneral(l3, 'liushan'); landGeneral(m3, 'machao');
    const sl3 = give(c.room, m3, 'slash', Suit.Spade, 8);
    give(c.room, m3, 'peach', Suit.Heart, 3);
    const jink3 = give(c.room, l3, 'jink', Suit.Heart, 4);
    stack(c.room, [['slash', Suit.Spade, 9]]); // 黑
    m3.agent = scripted({ invoke: (skill) => skill === 'tieqi', choice: (req) => (req.skill === 'xiangle' ? 'discard' : (req.choices[0] ?? '')), discard: (req) => req.candidates.slice(0, req.count) }).agent;
    l3.agent = { ...silent(), askForCard: async (_p: Player, req: CardRequest) => (req.pattern === 'jink' && req.candidates.some((x) => x.id === jink3.id) ? jink3 : null) };
    await c.room.useCard({ from: m3, card: sl3, to: [l3], reason: 'play' });
    const rows = used(c.notes, 'tieqi');
    expect(rows.some((r) => r.detail.hit === false)).toBe(true);
    expect(l3.hp).toBe(3); // 出闪抵消
    expect(l3.hand.map((x) => x.id)).not.toContain(jink3.id);
    expect(ofType<{ player: Player; card: Card }>(c.notes, Notify.CardResponded).some((r) => r.player === l3 && r.card.id === jink3.id)).toBe(true);

    // 无基本牌：享乐直接无效，铁骑不问
    const d = table(2, 220);
    const l4 = at(d.players, 0); const m4 = at(d.players, 1);
    landGeneral(l4, 'liushan'); landGeneral(m4, 'machao');
    const sl4 = give(d.room, m4, 'slash', Suit.Spade, 8); // 唯一手牌是杀，无基本
    stack(d.room, [['peach', Suit.Heart, 9]]);
    const sd = scripted({ invoke: (skill) => skill === 'tieqi' });
    m4.agent = sd.agent; l4.agent = silent();
    await d.room.useCard({ from: m4, card: sl4, to: [l4], reason: 'play' });
    expect(sd.invoked).toEqual([]);
    expect(used(d.notes, 'xiangle')[0]?.detail.mode).toBe('no-basic');
    expect(used(d.notes, 'tieqi')).toEqual([]);
    expect(l4.hp).toBe(3);
  });
});

// ── 3. 英魂：弃牌含装备区；d1tx 张数含装备 ──────────────────────────────────

describe('批3复验修 · 英魂弃牌含手牌+装备区', () => {
  it('d1tx：X=3 目标手牌1+装备1 → 摸1后共3张可弃，要求弃3张并允许弃装备（弃光后装备区空）', async () => {
    const a = table(2, 231);
    const sj = at(a.players, 0); const t = at(a.players, 1);
    landGeneral(sj, 'sunjian'); sj.maxHp = 4; sj.setHp(1); // X=3
    const hand = give(a.room, t, 'peach', Suit.Heart, 3);
    const bow = wear(a.room, t, 'Crossbow', EquipSlot.Weapon, Suit.Club, 1);
    const [d1] = stack(a.room, [['jink', Suit.Diamond, 4]]);
    const asks: Array<{ count: number; ids: number[] }> = [];
    t.agent = {
      ...silent(),
      askForDiscard: async (_p, req) => {
        asks.push({ count: req.count, ids: req.candidates.map((c) => c.id) });
        return req.candidates.slice(0, req.count);
      },
    };
    sj.agent = scripted({ invoke: () => true, pick: (c) => c[0] ?? null, choice: (req) => (req.skill === 'yinghun' ? 'd1tx' : (req.choices[0] ?? '')) }).agent;
    await playPhases(a.room, sj, [Phase.Start]);
    expect(asks).toEqual([{ count: 3, ids: [hand.id, d1!.id, bow.id] }]); // 含装备区牌，张数按 3 计
    expect(t.hand).toHaveLength(0);
    expect(t.equips.size).toBe(0);
    const disc = ofType<{ cards: Card[]; places: string[]; skill?: string }>(a.notes, Notify.CardsDiscarded);
    expect(disc[0]?.skill).toBe('yinghun');
    expect(disc[0]?.places).toEqual(expect.arrayContaining(['hand', 'equip']));
    expect(disc[0]?.cards.map((c) => c.id).sort()).toEqual([hand.id, d1!.id, bow.id].sort());
    expect(used(a.notes, 'yinghun')[1]?.detail).toMatchObject({ phase: 'result', discardCount: 3 });
  });

  it('d1tx 不足钳制：X=3、目标手牌0+装备1 → 摸1后共2张（手牌1+装备1），只要求弃2张并含装备', async () => {
    const b = table(2, 232);
    const sj = at(b.players, 0); const t = at(b.players, 1);
    landGeneral(sj, 'sunjian'); sj.maxHp = 4; sj.setHp(1);
    const bow = wear(b.room, t, 'Crossbow', EquipSlot.Weapon, Suit.Club, 1);
    const [d1] = stack(b.room, [['jink', Suit.Diamond, 4]]);
    const asks: Array<{ count: number; ids: number[] }> = [];
    t.agent = { ...silent(), askForDiscard: async (_p, req) => { asks.push({ count: req.count, ids: req.candidates.map((c) => c.id) }); return req.candidates.slice(0, req.count); } };
    sj.agent = scripted({ invoke: () => true, pick: (c) => c[0] ?? null, choice: (req) => (req.skill === 'yinghun' ? 'd1tx' : (req.choices[0] ?? '')) }).agent;
    await playPhases(b.room, sj, [Phase.Start]);
    expect(asks).toEqual([{ count: 2, ids: [d1!.id, bow.id] }]);
    expect(t.hand).toHaveLength(0);
    expect(t.equips.size).toBe(0);
    expect(used(b.notes, 'yinghun')[1]?.detail).toMatchObject({ phase: 'result', discardCount: 2 });
  });

  it('dxt1：目标可主动选装备区牌弃置；目标为孙尚香时失去装备触发枭姬摸两张', async () => {
    const c = table(2, 233);
    const sj = at(c.players, 0); const ssx = at(c.players, 1);
    landGeneral(sj, 'sunjian'); sj.maxHp = 4; sj.setHp(2); // X=2
    landGeneral(ssx, 'sunshangxiang');
    const hand = give(c.room, ssx, 'peach', Suit.Heart, 3);
    const bow = wear(c.room, ssx, 'Crossbow', EquipSlot.Weapon, Suit.Club, 1);
    const [a1, a2, x1, x2] = stack(c.room, [
      ['jink', Suit.Diamond, 4], ['jink', Suit.Club, 5], ['slash', Suit.Heart, 6], ['slash', Suit.Spade, 7],
    ]);
    let offered: number[] = [];
    ssx.agent = {
      ...silent(),
      askForDiscard: async (_p, req) => {
        offered = req.candidates.map((x) => x.id);
        expect(req.count).toBe(1);
        return [bow]; // 主动选择弃置装备区的诸葛连弩
      },
      askForSkillInvoke: async (_p, skill) => skill === 'xiaoji',
    };
    sj.agent = scripted({ invoke: () => true, pick: (x) => x[0] ?? null, choice: (req) => (req.skill === 'yinghun' ? 'dxt1' : (req.choices[0] ?? '')) }).agent;
    await playPhases(c.room, sj, [Phase.Start]);
    // dxt1：先摸 2（a1,a2），再弃 1（装备区连弩）→ 枭姬摸 2（x1,x2）
    expect(offered).toEqual(expect.arrayContaining([hand.id, a1!.id, a2!.id, bow.id]));
    expect(ssx.equips.has(EquipSlot.Weapon)).toBe(false);
    expect(c.room.discardPile.map((x) => x.id)).toContain(bow.id);
    expect(ssx.hand.map((x) => x.id).sort()).toEqual([hand.id, a1!.id, a2!.id, x1!.id, x2!.id].sort());
    expect(used(c.notes, 'xiaoji')).toHaveLength(1);
    expect(used(c.notes, 'yinghun')[1]?.detail).toMatchObject({ phase: 'result', mode: 'dxt1', discardCount: 1 });
  });
});

// ── 4. 再起实际亮出数 / 英魂超时默认、动态 X、AI ───────────────────────────

describe('批3复验修 · 再起/英魂 细节', () => {
  it('再起牌堆不足 X：SkillUsed detail.revealed 报实际亮出数，日志写实际张数不是请求 X', async () => {
    const a = table(2, 241);
    const mh = at(a.players, 0);
    landGeneral(mh, 'menghuo'); mh.maxHp = 4; mh.setHp(2); // X=2
    stack(a.room, [['peach', Suit.Heart, 3]]); // 实际只有 1 张
    mh.agent = scripted({ invoke: () => true }).agent;
    await playPhases(a.room, mh, [Phase.Draw]);
    const rows = used(a.notes, 'zaiqi');
    expect(rows[0]?.detail).toMatchObject({ phase: 'invoke', x: 2, revealed: 1 });
    expect(rows[1]?.detail).toMatchObject({ phase: 'result', x: 2, revealed: 1, hearts: 1, recovered: 1 });
    expect(logEntries(Notify.SkillUsed, { player: mh, skill: 'zaiqi', detail: rows[0]!.detail })[0]?.text).toBe('你 发动【再起】放弃摸牌（亮出牌堆顶 1 张）');
    expect(logEntries(Notify.SkillUsed, { player: mh, skill: 'zaiqi', detail: rows[1]!.detail })[0]?.text).toBe('你 的【再起】：亮出 1 张，其中红桃 1 张回复 1 点体力并弃置，其余 0 张收入手牌');
    // 旧负载（无 revealed）回退按 x 显示
    expect(logEntries(Notify.SkillUsed, { player: mh, skill: 'zaiqi', detail: { phase: 'invoke', x: 2 } })[0]?.text).toContain('亮出牌堆顶 2 张');
  });

  it('HumanAgent：英魂二选一超时默认 d1tx（不是首项 dxt1）；其它选择仍默认首项', async () => {
    const p = at(table(2, 242).players, 0);
    const human = new HumanAgent(5);
    expect(await human.askForChoice(p, { skill: 'yinghun', choices: ['dxt1', 'd1tx'], data: { x: 2 } })).toBe('d1tx');
    expect(await human.askForChoice(p, { skill: 'yinghun', choices: ['dxt1', 'd1tx'], data: { x: 3 } })).toBe('d1tx');
    expect(await human.askForChoice(p, { skill: 'xiangle', choices: ['discard', 'giveUp'] })).toBe('discard');
    // 人工选择 dxt1 仍可正常返回
    const human2 = new HumanAgent(5000);
    human2.onRequest = () => human2.submit('dxt1');
    expect(await human2.askForChoice(p, { skill: 'yinghun', choices: ['dxt1', 'd1tx'], data: { x: 2 } })).toBe('dxt1');
  });

  it('英魂 AI：X=1 且只有敌方 → 不发动、不选敌；有友方时只选友方；X≥2 对敌仍发动', async () => {
    const ai = new AiAgent();
    // 2 人：唯一对手是敌方，X=1
    const a = table(2, 243);
    const sj = at(a.players, 0); const enemy = at(a.players, 1);
    sj.role = Role.Rebel; enemy.role = Role.Lord;
    landGeneral(sj, 'sunjian'); sj.setHp(3); // max4 X1
    expect(await ai.askForSkillInvoke(sj, 'yinghun', { x: 1 })).toBe(false);
    expect(await ai.askForPlayerChosen(sj, [enemy], 'yinghun')).toBeNull();

    // 3 人：有友方主公 → X=1 发动且只选友方
    const b = table(3, 244);
    const s2 = at(b.players, 0); const lord = at(b.players, 1); const rebel = at(b.players, 2);
    s2.role = Role.Loyalist; lord.role = Role.Lord; rebel.role = Role.Rebel;
    landGeneral(s2, 'sunjian'); landGeneral(lord, 'caocao'); landGeneral(rebel, 'lvbu');
    s2.setHp(3);
    expect(await ai.askForSkillInvoke(s2, 'yinghun', { x: 1 })).toBe(true);
    expect(await ai.askForPlayerChosen(s2, [lord, rebel], 'yinghun')).toBe(lord);

    // X=2 对敌：发动，选敌方
    const c = table(2, 245);
    const s3 = at(c.players, 0); const e3 = at(c.players, 1);
    s3.role = Role.Rebel; e3.role = Role.Lord;
    landGeneral(s3, 'sunjian'); s3.setHp(2); // X2
    expect(await ai.askForSkillInvoke(s3, 'yinghun', { x: 2 })).toBe(true);
    expect(await ai.askForPlayerChosen(s3, [e3], 'yinghun')).toBe(e3);
  });

  it('神速 AI 看 data.equipCount（手牌里的装备牌也算可弃）；发动横幅区分①②并写弃装备代价', async () => {
    const a = table(2, 246);
    const xh = at(a.players, 0); const t = at(a.players, 1);
    landGeneral(xh, 'xiahouyuan'); xh.setHp(3); t.maxHp = 4; t.setHp(4);
    // 未穿任何装备（equips.size=0），但手里有 1 张装备牌可弃
    const ai = new AiAgent();
    expect(await ai.askForSkillInvoke(xh, 'shensu', { option: 2, targets: [t], equipCount: 0 })).toBe(false);
    expect(await ai.askForSkillInvoke(xh, 'shensu', { option: 2, targets: [t], equipCount: 1 })).toBe(true);
    // 低血 hp2 时更积极
    xh.setHp(2);
    expect(await ai.askForSkillInvoke(xh, 'shensu', { option: 2, targets: [t], equipCount: 0 })).toBe(true);

    const me = xh;
    const one = askText({ kind: 'skill-invoke', player: me, skill: 'shensu', data: { option: 1, targets: [t] } }, me);
    expect(one.tone).toBe('act');
    expect(one.text).toContain('【神速】①');
    expect(one.text).toContain('跳过判定阶段和摸牌阶段');
    const two = askText({ kind: 'skill-invoke', player: me, skill: 'shensu', data: { option: 2, targets: [t], equipCount: 2 } }, me);
    expect(two.text).toContain('【神速】②');
    expect(two.text).toContain('弃置一张装备牌');
    expect(two.text).toContain('跳过出牌阶段');
    expect(two.text).toContain('2 张');
    const waitOne = askText({ kind: 'skill-invoke', player: me, skill: 'shensu', data: { option: 1 } }, t);
    expect(waitOne.tone).toBe('wait');
    expect(waitOne.text).toContain('【神速】①');
    const waitTwo = askText({ kind: 'skill-invoke', player: me, skill: 'shensu', data: { option: 2 } }, t);
    expect(waitTwo.text).toContain('【神速】②');
  });
});

// ── 5. 张辽多选上限 UI 状态（纯函数） ───────────────────────────────────────

describe('批3复验修 · 多选角色上限状态', () => {
  it('multiChoiceSelectable：候选且在 max 内可选；达到 max 后未选候选置灰不可点；已选保留可点以便取消；非候选恒不可选', () => {
    const cands = [{ seat: 0 }, { seat: 1 }, { seat: 2 }, { seat: 4 }];
    // 初始：全候选可选
    for (const s of cands) expect(multiChoiceSelectable(cands, [], 2, s.seat), `init ${s.seat}`).toBe(true);
    expect(multiChoiceSelectable(cands, [], 2, 3)).toBe(false);
    // 选 1 个：其余仍可选
    const one = [{ seat: 0 }];
    for (const s of cands) expect(multiChoiceSelectable(cands, one, 2, s.seat), `one ${s.seat}`).toBe(true);
    // 选满 2 个：已选 0/1 仍可点（取消），未选 2/4 禁用
    const two = [{ seat: 0 }, { seat: 1 }];
    expect(multiChoiceSelectable(cands, two, 2, 0)).toBe(true);
    expect(multiChoiceSelectable(cands, two, 2, 1)).toBe(true);
    expect(multiChoiceSelectable(cands, two, 2, 2)).toBe(false);
    expect(multiChoiceSelectable(cands, two, 2, 4)).toBe(false);
    // 取消一个后又恢复可选
    const afterCancel = [{ seat: 0 }];
    expect(multiChoiceSelectable(cands, afterCancel, 2, 2)).toBe(true);
    expect(multiChoiceSelectable(cands, afterCancel, 2, 4)).toBe(true);
    // 非候选即使数量未满也不可选
    expect(multiChoiceSelectable(cands, [], 2, 3)).toBe(false);
    expect(multiChoiceSelectable(cands, [], 2, 9)).toBe(false);
  });
});
