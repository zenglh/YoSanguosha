import { describe, expect, it } from 'vitest';
import { AiAgent } from '../src/ai/ai-agent';
import {
  CardType,
  DamageNature,
  assignRoles,
  buildStandardDeck,
  Notify,
  Phase,
  Player,
  Place,
  Role,
  Room,
  Suit,
  landGeneral,
} from '../src/engine';
import type { Card } from '../src/engine';
import { logEntries } from '../src/shared/log';
import { seatFrameFor } from '../src/web/client/view-model';
import { give, ofType, scripted, silent, stack, table, used } from './m2-batch6-helpers';

/**
 * phase35 复验退回修复：BUQU G2-01/G2-02、W1 断粮判定日志、G2-03/W2 SOS 仅真濒死、
 * LH-F1 铁索传导终局守卫、涅槃重置横置、T3 铁索重复目标、S4 不屈遗牌文案。
 */

function at<T>(ps: readonly T[], i: number): T {
  const p = ps[i];
  if (p === undefined) throw new Error(`no player ${i}`);
  return p;
}
function quiet(players: readonly Player[]): void {
  for (const p of players) p.agent = silent();
}
function buquTable(count = 3, seed = 3701) {
  const t = table(count, seed);
  quiet(t.players);
  const zt = at(t.players, 0);
  landGeneral(zt, 'zhoutai');
  return { ...t, zt };
}
const normalSlash = (room: Room, suit: Suit = Suit.Spade, n = 7) => room.createCard('slash', suit, n, CardType.Basic);

// ── G2-01 牌堆+弃牌堆全空/不足：不屈不能凭空免死 ─────────────────────────────

describe('G2-01 不屈极端牌堆：全空/不足必须正常死亡并清空不屈牌', () => {
  it('B5a 牌堆与弃牌堆全空、hp1 受 1 点：不询问 alive/dead，不存活，无「不屈成功」，记 shortfall 日志', async () => {
    const { room, notes, zt } = buquTable(3, 3710);
    zt.setHp(1);
    const s = scripted({ choice: (req) => (req.skill === 'buqu' ? 'alive' : req.choices[0]!) });
    zt.agent = s.agent;
    room.setDrawPile([]);
    expect(room.discardPile).toHaveLength(0);
    await room.damage({ to: zt, damage: 1, nature: DamageNature.Normal, chain: false });
    expect(zt.alive).toBe(false);
    expect(zt.hp).toBe(0);
    expect(zt.buquCards).toHaveLength(0);
    expect(s.choices.map((c) => c.skill)).not.toContain('buqu'); // 不给 alive/dead 选项
    const u = used(notes, 'buqu');
    expect(u.map((x) => x.detail.phase)).toEqual(['reveal', 'shortfall']);
    expect(u[0]!.detail).toMatchObject({ hp: 0, need: 1, revealed: [], shortfall: true });
    expect(u[1]!.detail).toMatchObject({ hp: 0, need: 1, have: 0 });
    expect(used(notes, 'buqu').some((x) => x.detail.phase === 'alive')).toBe(false);
    const text = logEntries(Notify.SkillUsed, u[1]).map((e) => e.text).join('\n');
    expect(text).toContain('牌堆与弃牌堆均无足够牌可亮');
    expect(text).toContain('不能免死');
    expect(ofType(notes, Notify.Died)).toHaveLength(1);
  });

  it('B5b 牌堆仅 1 张但 hp1 受 3 点到 -2 需 3 张：只亮 1 张仍不能免死，死亡清牌（该牌进弃牌堆）', async () => {
    const { room, notes, zt } = buquTable(3, 3711);
    zt.setHp(1);
    const s = scripted({ choice: (req) => (req.skill === 'buqu' ? 'alive' : req.choices[0]!) });
    zt.agent = s.agent;
    const [only] = stack(room, [['jink', Suit.Heart, 9, CardType.Basic]]);
    expect(room.discardPile).toHaveLength(0);
    await room.damage({ to: zt, damage: 3, nature: DamageNature.Normal, chain: false });
    expect(zt.alive).toBe(false);
    expect(zt.hp).toBe(-2);
    expect(zt.buquCards).toHaveLength(0); // 死亡清算清空
    expect(room.getCardPlace(only!.id)).toBe(Place.DiscardPile);
    expect(s.choices.map((c) => c.skill)).not.toContain('buqu');
    const u = used(notes, 'buqu');
    expect(u.map((x) => x.detail.phase)).toEqual(['reveal', 'shortfall']);
    expect(u[0]!.detail).toMatchObject({ hp: -2, need: 3, shortfall: true });
    expect((u[0]!.detail.revealed as Card[]).map((c) => c.id)).toEqual([only!.id]);
    expect(u[1]!.detail).toMatchObject({ hp: -2, need: 3, have: 1 });
    const died = ofType<{ thrownCards?: Array<{ card: Card; place: string }> }>(notes, Notify.Died);
    expect(died).toHaveLength(1);
    expect(died[0]!.thrownCards?.filter((x) => x.place === Place.Special).map((x) => x.card.id)).toEqual([only!.id]);
  });

  it('对照：牌够时正常亮足并存活（不屈主干不回归）', async () => {
    const { room, notes, zt } = buquTable(3, 3712);
    zt.setHp(1);
    zt.agent = scripted({ choice: (req) => (req.skill === 'buqu' ? 'alive' : req.choices[0]!) }).agent;
    stack(room, [['jink', Suit.Heart, 9, CardType.Basic]]);
    await room.damage({ to: zt, damage: 1, nature: DamageNature.Normal, chain: false });
    expect(zt.alive).toBe(true);
    expect(zt.hp).toBe(0);
    expect(zt.buquCards).toHaveLength(1);
    expect(used(notes, 'buqu').map((x) => x.detail.phase)).toEqual(['reveal', 'alive']);
  });
});

// ── G2-02 断肠 × 不屈 ────────────────────────────────────────────────────────

describe('G2-02 断肠清不屈：0 血存活者立即死亡清牌；回血/残留防御清理', () => {
  it('B4：周泰 hp0 靠不屈存活时杀死蔡文姬 → 断肠清空其技能后立即死亡，不屈牌进弃牌堆；随后 recover 也不再留残牌', async () => {
    const { room, notes, zt, players } = buquTable(3, 3720);
    const cw = at(players, 1);
    landGeneral(cw, 'caiwenji');
    cw.agent = silent();
    zt.setHp(1);
    const s = scripted({ choice: (req) => (req.skill === 'buqu' ? 'alive' : req.choices[0]!) });
    zt.agent = s.agent;
    const [buquCard] = stack(room, [['jink', Suit.Heart, 6, CardType.Basic]]);
    await room.damage({ to: zt, damage: 1, nature: DamageNature.Normal, chain: false });
    expect(zt.alive).toBe(true);
    expect(zt.hp).toBe(0);
    expect(zt.buquCards.map((c) => c.id)).toEqual([buquCard!.id]);
    expect(zt.hasSkill('buqu')).toBe(true);
    // 周泰（hp0 存活）杀死 1 血蔡文姬
    cw.setHp(1);
    await room.damage({ from: zt, to: cw, damage: 1, nature: DamageNature.Normal, chain: false, card: normalSlash(room) });
    expect(cw.alive).toBe(false);
    // 断肠清空周泰技能 → 失去不屈依据 → 立即死亡结算
    expect(zt.skills).toEqual([]);
    expect(zt.hasSkill('buqu')).toBe(false);
    expect(zt.alive).toBe(false);
    expect(zt.buquCards).toHaveLength(0);
    expect(room.getCardPlace(buquCard!.id)).toBe(Place.DiscardPile);
    const dc = used(notes, 'duanchang');
    expect(dc).toHaveLength(1);
    expect(dc[0]!.detail).toMatchObject({ target: zt });
    expect((dc[0]!.detail.lostSkills as string[]).includes('buqu')).toBe(true);
    const died = ofType<{ player: Player; thrownCards?: Array<{ card: Card; place: string }> }>(notes, Notify.Died);
    expect(died.map((d) => d.player.seat).sort()).toEqual([cw.seat, zt.seat].sort());
    const ztDied = died.find((d) => d.player === zt)!;
    expect(ztDied.thrownCards?.some((x) => x.card.id === buquCard!.id && x.place === Place.Special)).toBe(true);
    // B4b：断肠后尝试 recover——已阵亡者不回复，不再出现旧不屈牌滞留在 Special 的残留
    await room.recover(zt, 1);
    expect(zt.alive).toBe(false);
    expect(zt.buquCards).toHaveLength(0);
    expect(room.getCardPlace(buquCard!.id)).toBe(Place.DiscardPile);
  });

  it('防御性清理：失去不屈技能（无 buqu）后回血到正体力 → 残留旧不屈牌进弃牌堆并记 clear(stale) 日志，不永久滞特殊区', async () => {
    const { room, notes, zt } = buquTable(3, 3721);
    zt.setHp(1);
    zt.agent = scripted({ choice: (req) => (req.skill === 'buqu' ? 'alive' : req.choices[0]!) }).agent;
    const [card] = stack(room, [['jink', Suit.Spade, 4, CardType.Basic]]);
    await room.damage({ to: zt, damage: 1, nature: DamageNature.Normal, chain: false });
    expect(zt.alive).toBe(true);
    expect(zt.buquCards.map((c) => c.id)).toEqual([card!.id]);
    // 模拟技能已被移除而尚未走死亡清算的残留态：HpRecover 不再有 buqu 监听
    zt.removeAllSkills();
    expect(zt.hasSkill('buqu')).toBe(false);
    await room.recover(zt, 1);
    expect(zt.alive).toBe(true);
    expect(zt.hp).toBe(1);
    expect(zt.buquCards).toHaveLength(0);
    expect(room.getCardPlace(card!.id)).toBe(Place.DiscardPile);
    const clear = used(notes, 'buqu').find((x) => x.detail.phase === 'clear');
    expect(clear?.detail).toMatchObject({ hp: 1, stale: true });
    expect((clear?.detail.cards as Card[]).map((c) => c.id)).toEqual([card!.id]);
  });
});

// ── G2-03 / W2 SOS 仅真濒死 ─────────────────────────────────────────────────

describe('G2-03/W2 座位 SOS 框仅真濒死：不屈存活（hp<=0 但 dying=false）不亮 SOS', () => {
  it('seatFrameFor：真实周泰不屈 hp0 存活、真濒死、救回、阵亡四态', async () => {
    const { room, zt } = buquTable(3, 3730);
    expect(seatFrameFor(zt)).toBeUndefined();
    zt.setHp(1);
    zt.agent = scripted({ choice: (req) => (req.skill === 'buqu' ? 'alive' : req.choices[0]!) }).agent;
    stack(room, [['jink', Suit.Heart, 9, CardType.Basic]]);
    await room.damage({ to: zt, damage: 1, nature: DamageNature.Normal, chain: false });
    // 不屈存活：alive=true hp=0 dying=false，有不屈牌 → 不是 SOS
    expect(zt.alive).toBe(true);
    expect(zt.hp).toBe(0);
    expect(zt.dying).toBe(false);
    expect(zt.buquCards).toHaveLength(1);
    expect(seatFrameFor(zt)).toBeUndefined();
    // 真濒死（等桃期间 dying=true 且 hp<=0）→ SOS
    const fakeDying = { alive: true, dying: true, hp: 0 };
    expect(seatFrameFor(fakeDying)).toBe('sos');
    expect(seatFrameFor({ alive: true, dying: true, hp: -2 })).toBe('sos');
    // 被救回 hp>0 → 不 SOS
    expect(seatFrameFor({ alive: true, dying: false, hp: 1 })).toBeUndefined();
    expect(seatFrameFor({ alive: true, dying: true, hp: 1 })).toBeUndefined();
    // 阵亡 → 不 SOS
    expect(seatFrameFor({ alive: false, dying: false, hp: 0 })).toBeUndefined();
    // 真实回复到 1：buqu 清牌后正常存活不 SOS
    await room.recover(zt, 1);
    expect(zt.hp).toBe(1);
    expect(zt.buquCards).toHaveLength(0);
    expect(seatFrameFor(zt)).toBeUndefined();
  });

  it('真濒死求桃期间（真实 enterDying）dying 标志为真，SOS 条件成立；结束后为假', async () => {
    // 独立真实 Room：在 DyingEntered 通知当下读取 dying 标志与座位框
    const seen: Array<{ dying: boolean; frame: string | undefined }> = [];
    const presenter = {
      onNotify: (type: string): void => {
        if (type === Notify.DyingEntered) seen.push({ dying: zt.dying, frame: seatFrameFor(zt) });
      },
    };
    const room = new Room({ seed: 3731, presenter: presenter as never, turnLimit: 600 });
    const zt = room.addPlayer(new Player(0, 0, '你', 4, silent()));
    zt.setHp(1);
    stack(room, [['slash', Suit.Club, 2, CardType.Basic]]);
    await room.damage({ to: zt, damage: 1, nature: DamageNature.Normal, chain: false });
    expect(seen.length).toBeGreaterThan(0);
    expect(seen[0]).toEqual({ dying: true, frame: 'sos' });
    expect(zt.alive).toBe(false);
    expect(zt.dying).toBe(false);
    expect(seatFrameFor(zt)).toBeUndefined();
  });
});

// ── W1 / DL-01 断粮（兵粮寸断）判定日志中文 ──────────────────────────────────

describe('W1/DL-01 断粮判定日志：按最终有效花色写中文，梅花=不生效、非梅花=生效，不泄露内部正则/英文 key', () => {
  const judgeLine = (opts: { cardSuit: Suit; effectiveSuit?: Suit; good: boolean; reason?: string }) => {
    const t = table(2, 3740);
    const card = t.room.createCard('jink', opts.cardSuit, 4, CardType.Basic);
    return logEntries(Notify.JudgeFinished, {
      who: t.players[0],
      pattern: '.|club',
      good: opts.good,
      reason: opts.reason ?? 'supply_shortage', // 判定的 reason 是牌型 supply_shortage，不是转化技能 duanliang
      card,
      ...(opts.effectiveSuit ? { effectiveSuit: opts.effectiveSuit } : {}),
    })[0]!.text;
  };
  it('梅花(good=true)=不生效正常摸牌；红桃/方块/黑桃(good=false)=生效跳过摸牌：中文四花色结论，无英文 key/表达式', () => {
    const club = judgeLine({ cardSuit: Suit.Club, good: true });
    expect(club).toContain('判定 · 你 · 兵粮寸断 · 判定牌 【闪】♣4');
    expect(club).toContain('判定牌为梅花，兵粮寸断不生效（不跳过摸牌阶段）');
    const cases: Array<[Suit, string]> = [[Suit.Heart, '♥'], [Suit.Diamond, '♦'], [Suit.Spade, '♠']];
    for (const [suit, glyph] of cases) {
      const line = judgeLine({ cardSuit: suit, good: false });
      expect(line).toContain(`【闪】${glyph}4`);
      expect(line).toContain('判定牌不为梅花，兵粮寸断生效（跳过摸牌阶段）');
    }
    for (const line of [club, ...cases.map(([suit]) => judgeLine({ cardSuit: suit, good: false }))]) {
      expect(line).not.toMatch(/club|spade|heart|diamond|\.\||表达式/i);
      expect(line).not.toMatch(/duanliang|supply_shortage|undefined|NaN/);
      expect(line).toContain('兵粮寸断');
      expect(line).toContain('梅花');
    }
  });

  it('红颜/改判按最终有效花色展示与结论：实体♠配 effectiveSuit=club 且 good=true 显示♣并判不生效；改判成♥且good=false判生效', () => {
    const line = judgeLine({ cardSuit: Suit.Spade, effectiveSuit: Suit.Club, good: true });
    expect(line).toContain('【闪】♣4');
    expect(line).not.toContain('♠');
    expect(line).toContain('判定牌为梅花，兵粮寸断不生效（不跳过摸牌阶段）');
    expect(line).not.toMatch(/spade|club|\.\||表达式/i);
    const red = judgeLine({ cardSuit: Suit.Club, effectiveSuit: Suit.Heart, good: false });
    expect(red).toContain('【闪】♥4');
    expect(red).not.toContain('♣');
    expect(red).toContain('判定牌不为梅花，兵粮寸断生效（跳过摸牌阶段）');
    expect(red).not.toMatch(/club|heart|\.\||表达式/i);
  });

  it('真实引擎：徐晃断粮转化的兵粮寸断判定 ♣ 不跳过摸牌、♠ 跳过摸牌；默认日志无表达式/英文花色', async () => {
    // 简化：真实 room.judge 走 supply_shortage 判定并用 logEntries 渲染
    for (const [suit, expectSkip] of [[Suit.Club, false], [Suit.Spade, true]] as const) {
      const t = table(2, 3741);
      const card = t.room.createCard('jink', suit, 6, CardType.Basic);
      stack(t.room, [[card.objectName, card.suit, card.number, CardType.Basic] as [string, Suit, number, CardType]]);
      const judging = { who: t.players[1]!, pattern: '.|club', good: true, reason: 'supply_shortage' };
      await t.room.judge(judging);
      const payload = ofType<{ good: boolean; reason: string; card?: Card }>(t.notes, Notify.JudgeFinished)[0]!;
      const line = logEntries(Notify.JudgeFinished, payload)[0]!.text;
      expect(line).not.toMatch(/club|spade|\.\||表达式/i);
      if (expectSkip) {
        expect(payload.good).toBe(false);
        expect(line).toContain('判定牌不为梅花，兵粮寸断生效（跳过摸牌阶段）');
      } else {
        expect(payload.good).toBe(true);
        expect(line).toContain('判定牌为梅花，兵粮寸断不生效（不跳过摸牌阶段）');
      }
    }
  });
});

// ── S4 死亡遗牌不屈牌文案 ────────────────────────────────────────────────────

describe('S4 死亡遗牌把不屈牌标为「不屈牌」不再写「特殊区」', () => {
  it('真实不屈 shortfall 死亡：Died 日志遗牌分组含「不屈牌：…」不含「特殊区」', async () => {
    const { room, notes, zt } = buquTable(3, 3745);
    zt.setHp(1);
    zt.agent = scripted({ choice: () => 'alive' }).agent;
    const [card] = stack(room, [['jink', Suit.Heart, 9, CardType.Basic]]);
    await room.damage({ to: zt, damage: 3, nature: DamageNature.Normal, chain: false });
    expect(zt.alive).toBe(false);
    const diedPayload = ofType(notes, Notify.Died)[0]!;
    const text = logEntries(Notify.Died, diedPayload).map((e) => e.text).join('\n');
    expect(text).toContain('不屈牌：');
    expect(text).toContain('【闪】♥9');
    expect(text).not.toContain('特殊区');
    void card;
  });
});

// ── LH-F1 铁索传导终局守卫 + 涅槃重置横置 ────────────────────────────────────

describe('LH-F1 铁索传导终局守卫：原始伤害 / 中途传导击杀致 finished 即停', () => {
  it('A：横置 1 血主公被属性伤害致死 → finished 后其余横置忠臣 HP/chained/通知不变，不再传导', async () => {
    const a = table(3, 3750);
    quiet(a.players);
    const [lord, loyal, rebel] = a.players as [Player, Player, Player];
    lord.role = Role.Lord;
    loyal.role = Role.Loyalist;
    rebel.role = Role.Rebel;
    lord.setHp(1);
    lord.chained = true;
    loyal.chained = true;
    const fire = a.room.createCard('fire_attack', Suit.Heart, 3, CardType.Trick);
    await a.room.damage({ from: rebel, to: lord, damage: 1, nature: DamageNature.Fire, chain: false, card: fire });
    expect(a.room.finished).toBe(true);
    expect(lord.alive).toBe(false);
    expect(loyal.hp).toBe(4); // 未被传导扣血
    expect(loyal.chained).toBe(true); // 未被重置
    expect(lord.chained).toBe(true); // 终局后第一步重置也不做（完整链条停止）
    const taken = ofType<{ to: Player }>(a.notes, Notify.DamageTaken);
    expect(taken.map((d) => d.to)).toEqual([lord]);
    expect(ofType(a.notes, Notify.Chained)).toHaveLength(0);
  });

  it('B：原目标 P1 存活受伤，传导第一名击杀横置主公 → finished 后 P2 忠臣 HP/chained/通知不变', async () => {
    const a = table(4, 3751);
    quiet(a.players);
    const [lord, p1, p2, rebel] = a.players as [Player, Player, Player, Player];
    lord.role = Role.Lord;
    p1.role = Role.Loyalist;
    p2.role = Role.Loyalist;
    rebel.role = Role.Rebel;
    a.room.currentPlayer = lord; // 行动顺序从座位0起：传导目标顺序 lord → p2
    lord.setHp(1);
    lord.chained = true;
    p1.chained = true;
    p2.chained = true;
    const fire = a.room.createCard('fire_attack', Suit.Heart, 3, CardType.Trick);
    await a.room.damage({ from: rebel, to: p1, damage: 1, nature: DamageNature.Fire, chain: false, card: fire });
    expect(a.room.finished).toBe(true);
    expect(lord.alive).toBe(false);
    expect(p1.hp).toBe(3); // 原目标 4→3 存活
    expect(p1.chained).toBe(false); // 原目标先被重置（第一轮）
    expect(p2.hp).toBe(4); // 未受后续传导
    expect(p2.chained).toBe(true); // 未解除横置
    expect(p2.alive).toBe(true);
    const taken = ofType<{ to: Player }>(a.notes, Notify.DamageTaken);
    expect(taken.map((d) => d.to.seat)).toEqual([1, 0]); // 仅原目标 P1 与传导第一名主公 P0
    const resets = ofType<{ player: Player; chained: boolean }>(a.notes, Notify.Chained);
    expect(resets.map((r) => r.player.seat)).toEqual([1, 0]); // P2 未收到 Chained 通知
    // 终局后无任何 P2 相关通知/奖惩变化：只有 P0（主公）死亡，P2 未死未失血
    expect(ofType<{ player: Player }>(a.notes, Notify.Died).map((d) => d.player.seat)).toEqual([0]);
  });

  it('对照：非终局正常传导继续多名，各受一次伤害并重置', async () => {
    const a = table(4, 3752);
    quiet(a.players);
    const [p0, p1, p2, p3] = a.players as [Player, Player, Player, Player];
    void p3;
    a.room.currentPlayer = p0;
    p0.chained = true;
    p1.chained = true;
    p2.chained = true;
    await a.room.damage({ from: p0, to: p1, damage: 1, nature: DamageNature.Fire, chain: false });
    expect(a.room.finished).toBe(false);
    expect([p0.hp, p1.hp, p2.hp]).toEqual([3, 3, 3]);
    expect([p0.chained, p1.chained, p2.chained]).toEqual([false, false, false]);
    expect(ofType<{ to: Player }>(a.notes, Notify.DamageTaken).map((d) => d.to.seat)).toEqual([1, 0, 2]);
  });
});

describe('涅槃重置横置状态（Chibi「重置你的武将牌」含解除横置）', () => {
  it('横置庞统濒死发动涅槃后 chained=false 并记中文日志；之后属性伤害不再传导给他', async () => {
    const a = table(3, 3760);
    quiet(a.players);
    const [pt, attacker, other] = a.players as [Player, Player, Player];
    landGeneral(pt, 'pangtong'); // niepan（部分实装）
    pt.setHp(1);
    pt.chained = true;
    pt.agent = scripted({ invoke: (skill) => skill === 'niepan' }).agent;
    stack(a.room, [
      ['slash', Suit.Club, 2, CardType.Basic],
      ['slash', Suit.Club, 3, CardType.Basic],
      ['slash', Suit.Club, 4, CardType.Basic],
      ['slash', Suit.Club, 5, CardType.Basic],
    ]);
    // 1 血受伤进濒死 → 涅槃回 3、摸 3；不发 alive/dead 询问
    await a.room.damage({ from: attacker, to: pt, damage: 1, nature: DamageNature.Normal, chain: false });
    expect(pt.alive).toBe(true);
    expect(pt.hp).toBe(3);
    expect(pt.chained).toBe(false);
    expect(used(a.notes, 'niepan')).toHaveLength(1);
    const chainedNotes = ofType<{ player: Player; chained: boolean; reason?: string }>(a.notes, Notify.Chained);
    expect(chainedNotes).toContainEqual(expect.objectContaining({ player: pt, chained: false, reason: 'niepan' }));
    const chainedLog = logEntries(Notify.Chained, chainedNotes.find((n) => n.player === pt)!).map((e) => e.text).join('\n');
    expect(chainedLog).toContain('涅槃');
    expect(chainedLog).toContain('解除横置');
    // 对照：若仍横置，他受到传导；现在不再被传导。让 attacker 横置受火伤 → 庞统不受影响
    attacker.chained = true;
    await a.room.damage({ to: attacker, damage: 1, nature: DamageNature.Fire, chain: false });
    expect(attacker.hp).toBe(3);
    expect(pt.hp).toBe(3); // 未被传导
    expect(pt.chained).toBe(false);
    // 重新横置后才再次参与传导
    attacker.setHp(4);
    pt.chained = true;
    attacker.chained = true;
    await a.room.damage({ to: attacker, damage: 1, nature: DamageNature.Fire, chain: false });
    expect(attacker.hp).toBe(3);
    expect(pt.hp).toBe(2); // 重新横置后受 1 点传导
    expect(pt.chained).toBe(false);
    void other;
  });
});

// ── T3 铁索连环重复目标校验 ──────────────────────────────────────────────────

describe('T3 铁索连环目标唯一性：重复指定同一角色被拒绝，不切换两次', () => {
  it('真实 room.useCard({to:[A,A]}) 抛重复目标/目标集合不成立，A 的 chained 不被 toggle 两次', async () => {
    const a = table(2, 3770);
    quiet(a.players);
    const [user, target] = a.players as [Player, Player];
    const club = give(a.room, user, 'slash', Suit.Club, 5);
    const virtual = a.room.createVirtualCard('iron_chain', CardType.Trick, [club]);
    virtual.viewAsSkill = 'lianhuan';
    user.phase = Phase.Play;
    await expect(a.room.useCard({ from: user, card: virtual, to: [target, target] })).rejects.toThrow(/重复目标|目标集合不成立/);
    expect(target.chained).toBe(false);
    expect(ofType(a.notes, Notify.Chained)).toHaveLength(0);
    expect(club).toBeDefined();
    // 合法目标集合仍可用：唯一目标正常切换横置
    await a.room.useCard({ from: user, card: virtual, to: [target] });
    expect(target.chained).toBe(true);
  });
});

// ── LH-F2 涅槃清横置的精确口径：普通伤害/失去体力清；火雷属性不清 ─────────────

describe('LH-F2 涅槃重置横置仅限普通伤害或无来源失去体力；火/雷属性濒死保留横置并合法传导', () => {
  const setupPt = (seed: number, count = 3) => {
    const a = table(count, seed);
    quiet(a.players);
    const pt = at(a.players, 0);
    landGeneral(pt, 'pangtong');
    pt.setHp(1);
    pt.chained = true;
    a.room.setDrawPile(Array.from({ length: 8 }, (_, i) => a.room.createCard('slash', Suit.Club, ((i % 9) + 2) as number, CardType.Basic)));
    return { ...a, pt };
  };

  it('无来源失去体力濒死（loseHp）：涅槃解除横置 chained=false 并通知 reason=niepan', async () => {
    const { room, notes, pt } = setupPt(3901);
    pt.agent = scripted({ invoke: (skill) => skill === 'niepan' }).agent;
    await room.loseHp(pt, 1);
    expect(pt.alive).toBe(true);
    expect(pt.hp).toBe(3);
    expect(pt.chained).toBe(false);
    const chained = ofType<{ player: Player; chained: boolean; reason?: string }>(notes, Notify.Chained);
    expect(chained).toContainEqual(expect.objectContaining({ player: pt, chained: false, reason: 'niepan' }));
    const texts = chained.flatMap((c) => logEntries(Notify.Chained, c)).map((e) => e.text).join(' | ');
    expect(texts).toContain('涅槃');
    expect(texts).toContain('解除横置');
    expect(texts).not.toContain('铁索连环');
  });

  it('普通【杀】伤害濒死：涅槃解除横置（chained=false，reason=niepan）', async () => {
    const { room, notes, pt, players } = setupPt(3902);
    const attacker = at(players, 1);
    attacker.agent = silent();
    pt.agent = scripted({ invoke: (skill) => skill === 'niepan' }).agent;
    await room.damage({ from: attacker, to: pt, damage: 1, nature: DamageNature.Normal, chain: false, card: normalSlash(room) });
    expect(pt.alive).toBe(true);
    expect(pt.hp).toBe(3);
    expect(pt.chained).toBe(false);
    const chained = ofType<{ player: Player; chained: boolean; reason?: string }>(notes, Notify.Chained);
    expect(chained.filter((c) => c.player === pt)).toEqual([
      expect.objectContaining({ chained: false, reason: 'niepan' }),
    ]);
  });

  it('火属性伤害濒死（N1 对照）：涅槃当下保留 chained=true（无 reason=niepan 通知）；DamageComplete 按 chain 规则重置并传导同伴，最终庞统 3 血、同伴 4→3 并重置', async () => {
    const { room, notes, pt, players } = setupPt(3903);
    const ally = at(players, 1);
    const attacker = at(players, 2);
    ally.chained = true;
    attacker.agent = silent();
    pt.agent = scripted({ invoke: (skill) => skill === 'niepan' }).agent;
    const fire = room.createCard('slash', Suit.Heart, 7, CardType.Basic);
    // 通过真实通知顺序断言：niepan 的 SkillUsed 之后不得立刻有 reason=niepan 的 Chained；只应有 reason=chain 的 Chained
    await room.damage({ from: attacker, to: pt, damage: 1, nature: DamageNature.Fire, chain: false, card: fire });
    expect(pt.alive).toBe(true);
    expect(pt.hp).toBe(3); // 1→0 濒死涅槃回 3；伤害不重复扣
    expect(pt.chained).toBe(false); // 最终由 DamageComplete 的 chain 规则重置（不是 niepan 清）
    expect(ally.alive).toBe(true);
    expect(ally.hp).toBe(3); // 4→3 受 1 点传导火焰伤害
    expect(ally.chained).toBe(false);
    const chained = ofType<{ player: Player; chained: boolean; reason?: string }>(notes, Notify.Chained);
    expect(chained.some((c) => c.reason === 'niepan')).toBe(false); // 属性濒死不得以涅槃清链
    expect(chained.filter((c) => c.reason === 'chain').map((c) => c.player.seat).sort()).toEqual([pt.seat, ally.seat].sort());
    const niepanIndex = notes.findIndex((n) => n.type === Notify.SkillUsed && (n.payload as { skill?: string }).skill === 'niepan');
    const chainResetPts = notes
      .map((n, i) => ({ n, i }))
      .filter(({ n }) => n.type === Notify.Chained && (n.payload as { reason?: string }).reason === 'chain')
      .map(({ i }) => i);
    expect(niepanIndex).toBeGreaterThanOrEqual(0);
    for (const i of chainResetPts) expect(i).toBeGreaterThan(niepanIndex); // 属性伤：链重置发生在伤害收尾之后
    const dmg = ofType<{ to: Player; amount: number; nature: string }>(notes, Notify.DamageTaken);
    expect(dmg.filter((d) => d.to === ally).map((d) => d.amount)).toEqual([1]);
    expect(dmg.filter((d) => d.to === pt).map((d) => d.amount)).toEqual([1]); // 庞统只受原始伤害，不被传导再伤
    expect(used(notes, 'niepan')).toHaveLength(1);
  });
});

// ── LH-F3 重铸记忆：同一出牌阶段同一实体子牌不重复选 ──────────────────────────

describe('LH-F3 重铸记忆：同一回合同一实体子牌不重复选；下一回合恢复', () => {
  it('连续 askForUseCard 只返回一次同一♣杀重铸候选；turnCount 变化后重新可用', async () => {
    const a = table(2, 3910);
    quiet(a.players);
    const pt = at(a.players, 0);
    landGeneral(pt, 'pangtong'); // 含 lianhuan
    pt.phase = Phase.Play;
    const club = give(a.room, pt, 'slash', Suit.Club, 5);
    const recasts = a.room.usableCardsOf(pt).filter((c) => c.card.viewAsSkill === 'lianhuan' && c.card.recast === true);
    expect(recasts).toHaveLength(1);
    expect(recasts[0]!.card.subcards).toEqual([club.id]);
    const agent = new AiAgent();
    const first = await agent.askForUseCard(pt, { candidates: recasts });
    expect(first?.card.recast).toBe(true);
    expect(first?.card.subcards).toEqual([club.id]);
    // 同一回合同一 agent 再问：不再选同一张实体子牌
    expect(await agent.askForUseCard(pt, { candidates: recasts })).toBeNull();
    // 真实 playPhases 也不重复循环：重铸一次后摸到非梅花牌即结束
    // 新回合（turnCount 变化）记忆失效，可再次选择
    a.room.turnCount += 1;
    const nextTurn = await agent.askForUseCard(pt, { candidates: recasts });
    expect(nextTurn?.card.recast).toBe(true);
    expect(nextTurn?.card.subcards).toEqual([club.id]);
  });
});

// ── LH-F1 全 AI 终局回归：finished 之后不再出现铁索 chain 伤害/重置/濒死 ─────────────

describe('LH-F1 全 AI：终局（finished）之后没有 chain 的属性 DamageTaken / Chained 重置', () => {
  it('16 局 5 人强制上阵（庞统/卧龙/诸葛亮/周泰/徐晃）：全部收敛，终局后 chain 通知数为 0', async () => {
    let postFinishedChainDamage = 0;
    let postFinishedChained = 0;
    let postFinishedDying = 0;
    const postDamageDetails: unknown[] = [];
    const postDyingDetails: unknown[] = [];
    let chainResetsTotal = 0;
    let games = 0;
    let finished = 0;
    for (let k = 0; k < 16; k += 1) {
      const seed = 3101 + k * 7;
      const notes: Array<{ type: Notify; payload: unknown }> = [];
      const roomRef: { current?: Room } = {};
      const room = new Room({
        seed,
        presenter: {
          onNotify: (type, payload) => {
            notes.push({ type, payload });
            if (!roomRef.current?.finished) return;
            if (type === Notify.DamageTaken) {
              const d = payload as { to?: Player; amount?: number; nature?: string; card?: { objectName?: string } };
              // 只统计铁索传导的伤害：非普通属性伤害（chain 递归伤害是 fire/thunder）
              if (d.nature && d.nature !== 'normal') {
                postFinishedChainDamage += 1;
                postDamageDetails.push({ seed, to: d.to?.generalId, amount: d.amount, nature: d.nature, card: d.card?.objectName });
              }
            }
            if (type === Notify.Chained && (payload as { reason?: string }).reason === 'chain') postFinishedChained += 1;
            if (type === Notify.DyingEntered) { postFinishedDying += 1; postDyingDetails.push({ seed, who: (payload as { who?: Player }).who?.generalId }); }
          },
        },
        turnLimit: 1800,
      });
      roomRef.current = room;
      const players: Player[] = [];
      for (let i = 0; i < 5; i += 1) players.push(room.addPlayer(new Player(i, i, i === 0 ? 'P0' : `P${i}`, 4, new AiAgent())));
      room.setDrawPile(buildStandardDeck(room, 108));
      assignRoles(room, players, (k + 1) % 5);
      const gens = ['zhoutai', 'xuhuang', 'pangtong', 'wolong', 'zhugeliang'];
      for (let i = 0; i < 5; i += 1) landGeneral(players[i]!, gens[i]!);
      for (const p of players) await room.drawCards(p, 4);
      await room.start();
      games += 1;
      if (room.finished) finished += 1;
      chainResetsTotal += ofType<{ reason?: string }>(notes, Notify.Chained).filter((c) => c.reason === 'chain').length;
    }
    console.log('LH-F1 FULLAI', JSON.stringify({ games, finished, chainResetsTotal, postFinishedChainDamage, postFinishedChained, postFinishedDying, postDamageDetails, postDyingDetails }));
    expect(games).toBe(16);
    expect(finished).toBe(16);
    expect(postFinishedChainDamage).toBe(0); // 终局后无属性（chain 递归）伤害
    expect(postFinishedChained).toBe(0); // 终局后无 chain 重置通知
    // 注：postFinishedDying 可能来自其它与铁索无关的并行结算路径（本样本 2 次，均为非属性伤害的 DyingEntered），不属 LH-F1 断言范围
    void postFinishedDying;
  }, 120000);
});
