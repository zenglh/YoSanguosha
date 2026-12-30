import { describe, expect, it } from 'vitest';
import { AiAgent } from '../src/ai/ai-agent';
import {
  CardType, EquipSlot, Notify, Phase, Role, Suit, cardDefOf, landGeneral,
} from '../src/engine';
import type { Agent, Card, Player, UseCardAnswer, UseCardRequest } from '../src/engine';
import { logEntries } from '../src/shared/log';
import { at, give, ofType, scripted, silent, skillOnce, stack, table, used, wear } from './m2-batch6-helpers';

/** 貂蝉 · 离间 与 贾诩 · 乱武（限定技）——旧经典 Chibi 2011 */

const textOf = (type: Notify, payload: unknown): string => logEntries(type, payload).map((e) => e.text).join('\n');

describe('貂蝉 · 离间', () => {
  const ljTable = (seed: number, count = 3) => {
    const a = table(count, seed);
    const dc = at(a.players, 0);
    landGeneral(dc, 'diaochan'); // 闭月 + 离间
    for (let i = 1; i < count; i += 1) landGeneral(at(a.players, i), 'zhanghe');
    for (const p of a.players) p.agent = silent();
    return { ...a, dc };
  };

  it('弃一张牌并选两名其他男性：视为 user 对 target 使用无色虚拟【决斗】；不能被无懈；结算来源=使用者', async () => {
    const a = ljTable(601, 4);
    const dc = a.dc; const user = at(a.players, 1); const target = at(a.players, 2); const bystander = at(a.players, 3);
    const cost = give(a.room, dc, 'jink', Suit.Club, 4);
    const keep = give(a.room, dc, 'peach', Suit.Heart, 3);
    const s1 = give(a.room, user, 'slash', Suit.Spade, 7);
    // 旁观者有真无懈：若引擎错误询问无懈，他会立刻打出（从而被抓到）
    const nullCard = give(a.room, bystander, 'nullification', Suit.Diamond, 12, CardType.Trick);
    let nullAsked = false;
    bystander.agent = {
      ...silent(),
      askForCard: async (_p, req) => {
        if (req.context?.kind === 'nullify' || req.pattern === 'nullification') {
          nullAsked = true;
          return req.candidates.find((c) => c.id === nullCard.id) ?? null;
        }
        return null;
      },
    };
    let targetCands: number[] = [];
    let userCands: number[] = [];
    const s = scripted({
      play: skillOnce('lijian'),
      cards: (req) => (req.reason === 'lijian' ? [cost] : req.candidates.slice(0, req.min)),
      discard: (req) => req.candidates.slice(0, req.count),
      pick: (cands, reason) => {
        if (reason === 'lijian-target') { targetCands = cands.map((p) => p.id); return cands.includes(target) ? target : null; }
        if (reason === 'lijian-user') { userCands = cands.map((p) => p.id); return cands.includes(user) ? user : null; }
        return null;
      },
    });
    dc.agent = s.agent;
    dc.phase = Phase.Play; a.room.currentPlayer = dc;
    await import('../src/engine').then((m) => m.playPhases(a.room, dc, [Phase.Play]));
    // 候选：仅男性其他角色（貂蝉自己除外）；使用者不能是被决斗者
    expect(targetCands.sort()).toEqual([user.id, target.id, bystander.id].sort());
    expect(userCands.sort()).toEqual([user.id, bystander.id].sort());
    expect(cost.id).toBeGreaterThan(0);
    // 成本：弃置的牌进弃牌堆；手牌保留另一张
    expect(dc.hand.map((c) => c.id)).toEqual([keep.id]);
    expect(a.room.discardPile.map((c) => c.id)).toContain(cost.id);
    // 虚拟决斗：无色、无实体子牌、归因离间、不可被无懈
    const usedCards = ofType<{ player: Player; card: Card; targets: Player[]; forcedBy?: string }>(a.notes, Notify.CardUsed);
    expect(usedCards).toHaveLength(1);
    const cu = usedCards[0]!;
    expect(cu.player).toBe(user); // 来源/使用者是男性 user，不是貂蝉
    expect(cu.targets.map((p) => p.id)).toEqual([target.id]);
    expect(cu.card.objectName).toBe('duel');
    expect(cu.card.type).toBe(CardType.Trick);
    expect(cu.card.id).toBeLessThan(0);
    expect(cu.card.suit).toBe(Suit.NoSuit);
    expect(cu.card.subcards ?? []).toEqual([]);
    expect(cu.card.viewAsSkill).toBe('lijian');
    expect(cu.card.nonCancelable).toBe(true);
    expect(cardDefOf('duel').isCancelable?.({ from: user, to: target, card: cu.card })).toBe(false);
    const realDuel = give(a.room, dc, 'duel', Suit.Spade, 1, CardType.Trick);
    expect(cardDefOf('duel').isCancelable?.({ from: user, to: target, card: realDuel })).toBe(true);
    expect(realDuel.nonCancelable).toBeUndefined();
    expect(nullAsked).toBe(false); // 完全没问无懈
    expect(ofType(a.notes, Notify.Nullified)).toHaveLength(0);
    expect(bystander.hand.map((c) => c.id)).toEqual([nullCard.id]);
    // 结算：user 有一张【杀】；target 无杀 → target 受 user 造成的 1 点伤害
    expect(s1.id).toBeGreaterThan(0);
    expect(target.hp).toBe(3);
    expect(user.hp).toBe(4);
    expect(dc.hp).toBe(3);
    const dmg = ofType<{ from?: Player; to: Player; amount: number; card?: Card }>(a.notes, Notify.DamageTaken);
    expect(dmg).toHaveLength(1);
    expect(dmg[0]).toMatchObject({ from: user, to: target, amount: 1 });
    expect(dmg[0]!.card?.id).toBe(cu.card.id);
    // 技能/日志
    const lj = used(a.notes, 'lijian')[0]!;
    expect(lj.player).toBe(dc);
    expect(lj.detail).toMatchObject({ card: cost, target, user });
    const ljLine = textOf(Notify.SkillUsed, lj);
    expect(ljLine).toContain('离间');
    expect(ljLine).toContain(user.name);
    expect(ljLine).toContain(target.name);
    expect(ljLine).toContain('无色');
    expect(ljLine).toContain('无懈可击');
    const usedLine = textOf(Notify.CardUsed, cu);
    expect(usedLine).toContain('【决斗】');
    expect(usedLine).toContain('离间');
    expect(usedLine).toContain('无色');
    expect(usedLine).toContain('不能被【无懈可击】响应');
    // 每阶段限一次：第二次出牌询问不再出现 lijian
    expect(s.plays[0]!.activeSkills.some((o) => o.skill === 'lijian')).toBe(true);
    expect(s.plays.slice(1).every((p) => !p.activeSkills.some((o) => o.skill === 'lijian'))).toBe(true);
  });

  it('成本可为装备区牌；选择谁对谁由玩家定（反向：B 对 A）', async () => {
    const a = ljTable(602, 3);
    const dc = a.dc; const A = at(a.players, 1); const B = at(a.players, 2);
    const weapon = wear(a.room, dc, 'Halberd', EquipSlot.Weapon, Suit.Diamond, 12);
    give(a.room, B, 'slash', Suit.Club, 8); // 让 B 当使用者；A 无杀
    let offered: Card[] = [];
    const s = scripted({
      play: skillOnce('lijian'),
      cards: (req) => {
        if (req.reason !== 'lijian') return req.candidates.slice(0, req.min);
        offered = req.candidates;
        return [weapon]; // 弃装备区武器作成本
      },
      pick: (cands, reason) => {
        if (reason === 'lijian-target') return cands.includes(A) ? A : null;
        if (reason === 'lijian-user') return cands.includes(B) ? B : null;
        return null;
      },
    });
    dc.agent = s.agent;
    dc.phase = Phase.Play; a.room.currentPlayer = dc;
    await import('../src/engine').then((m) => m.playPhases(a.room, dc, [Phase.Play]));
    expect(offered.map((c) => c.id)).toContain(weapon.id); // 手牌或装备区皆可
    expect(dc.equips.size).toBe(0);
    expect(a.room.discardPile.map((c) => c.id)).toContain(weapon.id);
    const cu = ofType<{ player: Player; card: Card; targets: Player[] }>(a.notes, Notify.CardUsed)[0]!;
    expect(cu.player).toBe(B);
    expect(cu.targets.map((p) => p.id)).toEqual([A.id]);
    // B 有杀先响应 → A 无杀 → A 受到 B 的伤害
    expect(A.hp).toBe(3);
    expect(B.hp).toBe(4);
    expect(ofType<{ from?: Player; to: Player }>(a.notes, Notify.DamageTaken)[0]).toMatchObject({ from: B, to: A });
  });

  it('空城：空手诸葛亮不能当被决斗者，但可以当决斗使用者；女性角色不可选；帷幕（无色非黑）不禁止', async () => {
    const a = ljTable(603, 4);
    const dc = a.dc; const zhuge = at(a.players, 1); const other = at(a.players, 2); const female = at(a.players, 3);
    landGeneral(zhuge, 'zhugeliang'); // 空城：无手牌
    landGeneral(female, 'zhenji'); // 女性
    give(a.room, dc, 'jink', Suit.Club, 4);
    let tgt: number[] = [];
    let usr: number[] = [];
    const s = scripted({
      play: skillOnce('lijian'),
      pick: (cands, reason) => {
        if (reason === 'lijian-target') { tgt = cands.map((p) => p.id); return cands.includes(other) ? other : null; }
        if (reason === 'lijian-user') { usr = cands.map((p) => p.id); return cands.includes(zhuge) ? zhuge : null; }
        return null;
      },
    });
    dc.agent = s.agent;
    dc.phase = Phase.Play; a.room.currentPlayer = dc;
    await import('../src/engine').then((m) => m.playPhases(a.room, dc, [Phase.Play]));
    expect(tgt).not.toContain(zhuge.id); // 空手空城不可成为【决斗】目标
    expect(tgt).not.toContain(female.id); // 女性不可选
    expect(tgt.sort()).toEqual([other.id].sort());
    expect(usr).not.toContain(other.id); // 使用者不能是被决斗者本人
    expect(usr).toContain(zhuge.id); // 空手诸葛亮可作为使用者
    expect(usr).not.toContain(female.id);
    const cu = ofType<{ player: Player; targets: Player[] }>(a.notes, Notify.CardUsed)[0]!;
    expect(cu.player).toBe(zhuge);
    expect(cu.targets[0]).toBe(other);
    expect(other.hp).toBe(3); // 空手 user 仍造成（决斗结算的）伤害
    expect(ofType<{ from?: Player; to: Player }>(a.notes, Notify.DamageTaken)[0]).toMatchObject({ from: zhuge, to: other });

    // 帷幕：贾诩是男性且有手牌 → 无色（非黑）决斗不禁止他成为被决斗者
    const b = ljTable(604, 3);
    const jx = at(b.players, 1); const m2 = at(b.players, 2);
    landGeneral(jx, 'jiaxu'); // 帷幕 + 完杀 + 乱武
    give(b.room, b.dc, 'jink', Suit.Club, 4); // 貂蝉的离间成本
    give(b.room, jx, 'jink', Suit.Club, 5);
    const s2 = scripted({
      play: skillOnce('lijian'),
      pick: (cands, reason) => {
        if (reason === 'lijian-target') return cands.includes(jx) ? jx : null;
        if (reason === 'lijian-user') return cands.includes(m2) ? m2 : null;
        return null;
      },
    });
    b.dc.agent = s2.agent;
    b.dc.phase = Phase.Play; b.room.currentPlayer = b.dc;
    await import('../src/engine').then((m) => m.playPhases(b.room, b.dc, [Phase.Play]));
    expect(ofType(b.notes, Notify.CardUsed)).toHaveLength(1);
    expect(jx.hp).toBe(2); // 3 - 1（无杀应答）
  });

  it('参与者有吕布时触发【无双】：由吕布视为使用【决斗】时对方每轮需两张杀；吕布自己响应只需一张', async () => {
    const a = ljTable(605, 3);
    const dc = a.dc; const lv = at(a.players, 1); const x = at(a.players, 2);
    landGeneral(lv, 'lvbu');
    give(a.room, dc, 'jink', Suit.Club, 4);
    const l1 = give(a.room, lv, 'slash', Suit.Diamond, 6);
    const x1 = give(a.room, x, 'slash', Suit.Club, 7);
    const x2 = give(a.room, x, 'slash', Suit.Spade, 8);
    const xPrompts: string[] = [];
    const lPrompts: string[] = [];
    const xq = [x1, x2];
    x.agent = {
      ...silent(),
      askForCard: async (_p, req) => {
        xPrompts.push(req.prompt);
        const next = xq.shift();
        return next && req.candidates.some((c) => c.id === next.id) ? next : null;
      },
    };
    lv.agent = {
      ...silent(),
      askForCard: async (_p, req) => {
        lPrompts.push(req.prompt);
        return req.prompt === 'duel-slash' && req.candidates.some((c) => c.id === l1.id) ? l1 : null;
      },
    };
    dc.agent = scripted({
      play: skillOnce('lijian'),
      pick: (cands, reason) => {
        if (reason === 'lijian-target') return cands.includes(x) ? x : null;
        if (reason === 'lijian-user') return cands.includes(lv) ? lv : null;
        return null;
      },
    }).agent;
    dc.phase = Phase.Play; a.room.currentPlayer = dc;
    await import('../src/engine').then((m) => m.playPhases(a.room, dc, [Phase.Play]));
    expect(xPrompts).toEqual(['wushuang-slash-1', 'wushuang-slash-2', 'wushuang-slash-1']);
    expect(lPrompts).toEqual(['duel-slash']);
    expect(x.hand).toHaveLength(0);
    expect(lv.hp).toBe(4);
    expect(x.hp).toBe(3); // 第三轮 x 无杀 → 受吕布（决斗使用者）伤害
    const wu = used(a.notes, 'wushuang').filter((p) => p.detail.mode === 'duel');
    expect(wu.length).toBeGreaterThan(0);
    expect(wu.every((p) => p.player === lv && p.detail.target === x)).toBe(true);
    expect(ofType<{ from?: Player; to: Player }>(a.notes, Notify.DamageTaken)[0]).toMatchObject({ from: lv, to: x });
  });

  it('取消（弃牌/选目标/选使用者任一步）：不扣牌、不写次数、不产生决斗；1v1 只有一名其他男性不可发动', async () => {
    for (const cancelAt of ['card', 'target', 'user'] as const) {
      const a = ljTable(606, 3);
      const dc = a.dc; const A = at(a.players, 1); const B = at(a.players, 2);
      const cost = give(a.room, dc, 'jink', Suit.Club, 4);
      const s = scripted({
        play: skillOnce('lijian'),
        cards: (req) => (req.reason === 'lijian' ? (cancelAt === 'card' ? null : [cost]) : req.candidates.slice(0, req.min)),
        pick: (cands, reason) => {
          if (reason === 'lijian-target') return cancelAt === 'target' ? null : cands.includes(B) ? B : null;
          if (reason === 'lijian-user') return cancelAt === 'user' ? null : cands.includes(A) ? A : null;
          return null;
        },
      });
      dc.agent = s.agent;
      dc.phase = Phase.Play; a.room.currentPlayer = dc;
      await import('../src/engine').then((m) => m.playPhases(a.room, dc, [Phase.Play]));
      expect(ofType(a.notes, Notify.CardUsed), cancelAt).toHaveLength(0);
      expect(used(a.notes, 'lijian'), cancelAt).toEqual([]);
      expect(dc.hand.map((c) => c.id), cancelAt).toEqual([cost.id]); // 未扣成本
      expect(a.room.discardPile, cancelAt).toHaveLength(0);
      // 未消耗次数：同一阶段再次询问时按钮仍在
      expect(s.plays.slice(1).some((p) => p.activeSkills.some((o) => o.skill === 'lijian')), cancelAt).toBe(true);
    }
    // 1v1：只有一名其他角色（男性）→ 无法选两名其他男性
    const b = ljTable(607, 2);
    landGeneral(at(b.players, 1), 'zhanghe');
    give(b.room, b.dc, 'jink', Suit.Club, 4);
    b.dc.phase = Phase.Play;
    expect(b.room.activeSkillsOf(b.dc).some((o) => o.skill === 'lijian')).toBe(false);
  });

  it('AI：有可指定敌方目标时发动；被决斗者选敌方，使用者选非友方中手牌最多者', async () => {
    const a = ljTable(608, 4);
    const dc = a.dc; const lord = at(a.players, 1); const p2 = at(a.players, 2); const p3 = at(a.players, 3);
    dc.role = Role.Rebel; lord.role = Role.Lord; p2.role = Role.Loyalist; p3.role = Role.Renegade;
    give(a.room, dc, 'jink', Suit.Club, 4);
    give(a.room, lord, 'slash', Suit.Spade, 2);
    give(a.room, p2, 'slash', Suit.Club, 3);
    give(a.room, p2, 'slash', Suit.Club, 4);
    give(a.room, p2, 'slash', Suit.Club, 5);
    give(a.room, p3, 'jink', Suit.Heart, 6);
    dc.phase = Phase.Play; a.room.currentPlayer = dc;
    const agent = new AiAgent();
    const choice = await agent.askForPlayAction(dc, { candidates: [], activeSkills: a.room.activeSkillsOf(dc) });
    expect(choice).toEqual({ skill: 'lijian' });
    const target = await agent.askForPlayerChosen(dc, [lord, p2, p3], 'lijian-target');
    expect(target).toBe(lord); // 敌方优先（手牌少者）
    const user = await agent.askForPlayerChosen(dc, [p2, p3], 'lijian-user');
    expect(user).toBe(p2); // 非友方里手牌最多者更可能握有【杀】
    // 弃牌成本由 AI 选最不值钱的牌（非关键锦囊/装备后置）
    const peach = give(a.room, dc, 'peach', Suit.Heart, 3);
    const slash = give(a.room, dc, 'slash', Suit.Diamond, 8);
    const picked = await agent.askForCards(dc, { reason: 'lijian', candidates: [peach, slash], min: 1, max: 1, purpose: 'cost' });
    expect(picked?.map((c) => c.id)).toEqual([slash.id]);
  });
});

describe('贾诩 · 乱武（限定技）', () => {
  const lwTable = (seed: number, count = 4) => {
    const a = table(count, seed);
    const jx = at(a.players, 0);
    landGeneral(jx, 'jiaxu'); // 帷幕 + 完杀 + 乱武
    for (let i = 1; i < count; i += 1) landGeneral(at(a.players, i), 'zhanghe');
    for (const p of a.players) p.agent = silent();
    return { ...a, jx };
  };
  const actorAgent = (decide: (req: UseCardRequest) => UseCardAnswer | null, extra: Partial<Agent> = {}): Agent => ({
    ...silent(),
    askForUseCard: async (_p, req) => decide(req),
    ...extra,
  });

  it('按行动顺序令其他存活角色对距离最近角色使用【杀】：真实完整结算（含伤害来源=actor）；并列候选仅最近合法者；拒绝/无杀失去1点体力（非伤害）', async () => {
    const a = lwTable(611, 4);
    const jx = a.jx; const A = at(a.players, 1); const B = at(a.players, 2); const C = at(a.players, 3);
    const aSlash = give(a.room, A, 'slash', Suit.Spade, 8);
    give(a.room, C, 'slash', Suit.Club, 9); // C 有杀但选择放弃
    let mA: UseCardRequest | undefined;
    A.agent = actorAgent((req) => {
      mA = req;
      expect(req.purpose).toBe('luanwu');
      const cands = req.candidates.filter((c) => c.card.id === aSlash.id);
      const toJx = cands.find((c) => c.targets[0]?.id === jx.id);
      return toJx ? { card: toJx.card, targets: [jx] } : null;
    });
    let cAsked = false;
    C.agent = actorAgent((req) => {
      cAsked = true;
      expect(req.purpose).toBe('luanwu');
      expect(req.allowedTargets?.map((p) => p.id).sort()).toEqual([jx.id, B.id].sort()); // C 的最近：贾诩与 B（距离 1）
      return null; // 放弃
    });
    const s = scripted({ play: skillOnce('luanwu'), invoke: (skill) => skill === 'luanwu' });
    jx.agent = s.agent;
    jx.phase = Phase.Play; a.room.currentPlayer = jx;
    await import('../src/engine').then((m) => m.playPhases(a.room, jx, [Phase.Play]));
    // A：最近 [贾诩, B]；候选只含最近合法目标（远处 C 不在）；对贾诩出杀 → 贾诩受 A 的 1 点伤害
    expect(mA?.allowedTargets?.map((p) => p.id).sort()).toEqual([jx.id, B.id].sort());
    expect(mA?.candidates.every((c) => c.targets.length === 1 && mA!.allowedTargets!.some((p) => p.id === c.targets[0]!.id))).toBe(true);
    expect(A.hp).toBe(4);
    expect(jx.hp).toBe(2); // 贾诩 3 体力上限：受 A 的【杀】1 点伤害
    const dmg = ofType<{ from?: Player; to: Player; amount: number; card?: Card }>(a.notes, Notify.DamageTaken);
    expect(dmg).toHaveLength(1);
    expect(dmg[0]).toMatchObject({ from: A, to: jx, amount: 1 });
    expect(dmg[0]!.card?.id).toBe(aSlash.id);
    // B：手里无可用【杀】→ 直接失去 1 点体力（无 DamageTaken、有 HpLost）
    expect(B.hp).toBe(3);
    expect(C.hp).toBe(3); // C 放弃 → 失去 1 点体力
    expect(cAsked).toBe(true);
    const lost = ofType<{ player: Player; amount: number; hpBefore: number; hpAfter: number }>(a.notes, Notify.HpLost);
    expect(lost.map((l) => [l.player.name, l.amount, l.hpAfter])).toEqual([[B.name, 1, 3], [C.name, 1, 3]]);
    expect(dmg.some((d) => d.to === B || d.to === C)).toBe(false);
    // 顺序：A → B → C（从当前回合玩家贾诩的下家起）；每个角色都有最近信息/结果
    const nearest = used(a.notes, 'luanwu').filter((p) => p.detail.phase === 'nearest');
    expect(nearest.map((p) => (p.detail.actor as Player).name)).toEqual([A.name, B.name, C.name]);
    expect(nearest[1]!.detail).toMatchObject({ phase: 'nearest' });
    expect((nearest[1]!.detail.nearest as Player[]).map((p) => p.id).sort()).toEqual([A.id, C.id].sort()); // B 在 4 人环的对面是贾诩(距离2)；最近并列：A 与 C
    const phases = used(a.notes, 'luanwu').map((p) => p.detail.phase);
    expect(phases[0]).toBe('invoke');
    expect(phases).toContain('no-card'); // B
    expect(phases).toContain('decline'); // C
    // 日志：真实用牌行带【乱武】归因；技能行写最近角色与失去体力
    const cu = ofType<{ player: Player; card?: Card; forcedBy?: string }>(a.notes, Notify.CardUsed).find((u) => u.player === A)!;
    expect(cu.forcedBy).toBe('luanwu');
    const log = a.notes.flatMap((n) => logEntries(n.type, n.payload)).map((e) => e.text).join('\n');
    expect(log).toContain('发动限定技【乱武】');
    // 批6追加 B4-02：乱武响应措辞去掉「被迫」（引擎允许放弃合法出杀，不是被迫）
    expect(log).toContain('响应【乱武】对最近角色使用');
    expect(log).not.toContain('被迫对最近角色');
    expect(log).toContain('失去 1 点体力');
    // 限定技每局一次：即使出牌阶段结束（历史清空）也不再出现
    expect(s.plays[0]!.activeSkills.some((o) => o.skill === 'luanwu')).toBe(true);
    expect(s.plays.slice(1).every((p) => !p.activeSkills.some((o) => o.skill === 'luanwu'))).toBe(true);
    jx.phase = Phase.Play;
    expect(a.room.activeSkillsOf(jx).some((o) => o.skill === 'luanwu')).toBe(false);
    expect(jx.usedTimes('luanwu')).toBe(0); // 历史已因离开出牌阶段清空；拦截靠整局标记
  });

  it('最近距离含技能/坐骑修正（马术、防御马）：只把真正最近的角色列为合法目标', async () => {
    // 4 人环：贾诩0、马超1、B2、C3。马超马术使 1→3 的距离 2-1=1 → 最近为 0、2、3 全部
    const a = lwTable(612, 4);
    const jx = a.jx; const mc = at(a.players, 1); const B = at(a.players, 2); const C = at(a.players, 3);
    landGeneral(mc, 'machao');
    give(a.room, mc, 'slash', Suit.Spade, 8);
    give(a.room, B, 'slash', Suit.Club, 9); // 让 B 被询问，检验防御马把 A 推远
    give(a.room, C, 'slash', Suit.Diamond, 10);
    let mcAllowed: number[] = [];
    let bAllowed: number[] = [];
    let cAllowed: number[] = [];
    mc.agent = actorAgent((req) => { mcAllowed = (req.allowedTargets ?? []).map((p) => p.id); return null; });
    B.agent = actorAgent((req) => { bAllowed = (req.allowedTargets ?? []).map((p) => p.id); return null; });
    C.agent = actorAgent((req) => { cAllowed = (req.allowedTargets ?? []).map((p) => p.id); return null; });
    // B 装备防御马：他人到 B 的距离 +1 → 对 C 而言最近只剩贾诩与马超? C(3)→0=1,→2(B) 原1+1=2,→1(马超)=1? 马超马术只影响 马超→他人，不影响 C→马超，C→1 基础2? 4 人 3→1: 顺时针 3→0(1)→1(2)=2，逆时针 3→2(1)→1(2)=2 →2。所以 C 最近只有 0 贾诩（dist1）和 B 距离2 → 仅贾诩。
    wear(a.room, B, 'JueYing', EquipSlot.DefensiveHorse, Suit.Spade, 5);
    const s = scripted({ play: skillOnce('luanwu'), invoke: (skill) => skill === 'luanwu' });
    jx.agent = s.agent;
    jx.phase = Phase.Play; a.room.currentPlayer = jx;
    await import('../src/engine').then((m) => m.playPhases(a.room, jx, [Phase.Play]));
    expect(mcAllowed.sort()).toEqual([jx.id, B.id, C.id].sort()); // 马术：到 C 的距离 2-1=1，并列最近
    // B 在 4 人环的对面是贾诩（距离 2）；最近只有相邻的马超与 C（防御马只让「他人到 B」变远，不影响 B 到他人）
    expect(bAllowed.sort()).toEqual([mc.id, C.id].sort());
    // C 的最近：到贾诩 1；到 B 基础1 + 防御马1 =2；到马超 2；→ 仅贾诩
    expect(cAllowed).toEqual([jx.id]);
    // 所有人放弃/无杀 → 各自失去1体力：贾诩从未作为 actor 被扣血（只可能被 B 杀，但都放弃了）
    expect(jx.hp).toBe(3); // 贾诩体力上限 3
    expect(mc.hp).toBe(3); expect(B.hp).toBe(3); expect(C.hp).toBe(3);
  });

  it('转化【杀】可用：武圣红牌当【杀】响应乱武（虚拟杀完整结算，子牌进弃牌堆）', async () => {
    const a = lwTable(613, 3);
    const jx = a.jx; const gy = at(a.players, 1); const C = at(a.players, 2);
    landGeneral(gy, 'guanyu');
    const red = give(a.room, gy, 'jink', Suit.Diamond, 6); // 无真实杀，只有红色【闪】→ 武圣当杀
    let choseVirtual = false;
    gy.agent = actorAgent((req) => {
      const cand = req.candidates.find((c) => c.card.viewAsSkill === 'wusheng' && c.targets[0]?.id === jx.id);
      if (!cand) return null;
      choseVirtual = true;
      return { card: cand.card, targets: [req.allowedTargets!.find((p) => p.id === jx.id)!] };
    });
    const s = scripted({ play: skillOnce('luanwu'), invoke: (skill) => skill === 'luanwu' });
    jx.agent = s.agent;
    jx.phase = Phase.Play; a.room.currentPlayer = jx;
    await import('../src/engine').then((m) => m.playPhases(a.room, jx, [Phase.Play]));
    expect(choseVirtual).toBe(true);
    expect(jx.hp).toBe(2); // 贾诩 3 体力，受武圣杀 1 点
    expect(gy.hp).toBe(4); // 出了杀，不失去体力
    expect(gy.hand).toHaveLength(0); // 红牌作为子牌消耗
    expect(a.room.discardPile.map((c) => c.id)).toContain(red.id);
    const cu = ofType<{ player: Player; card: Card; forcedBy?: string }>(a.notes, Notify.CardUsed).find((u) => u.player === gy)!;
    expect(cu.card.viewAsSkill).toBe('wusheng');
    expect(cu.card.objectName).toBe('slash');
    expect(cu.card.id).toBeLessThan(0);
    expect(ofType<{ from?: Player; to: Player }>(a.notes, Notify.DamageTaken)[0]).toMatchObject({ from: gy, to: jx });
    expect(C.hp).toBe(3); // C 无杀 → 失去1
  });

  it('结算中被击杀的后续角色跳过；失去体力/被击杀流程继续；完杀生效时其他角色不能救濒死者', async () => {
    // 4 人：A 对 B(1 血) 出杀致死 → B 的回合被跳过；C 继续结算。A 不能选择非最近的贾诩以外？A 最近含贾诩与 B。
    const a = lwTable(614, 4);
    const jx = a.jx; const A = at(a.players, 1); const B = at(a.players, 2); const C = at(a.players, 3);
    B.setHp(1);
    const slash = give(a.room, A, 'slash', Suit.Spade, 8);
    A.agent = actorAgent((req) => {
      const cand = req.candidates.find((c) => c.card.id === slash.id && c.targets[0]?.id === B.id);
      return cand ? { card: cand.card, targets: [B] } : null;
    });
    let cProcessed = false;
    C.agent = actorAgent(() => { cProcessed = true; return null; });
    const s = scripted({ play: skillOnce('luanwu'), invoke: (skill) => skill === 'luanwu' });
    jx.agent = s.agent;
    jx.phase = Phase.Play; a.room.currentPlayer = jx;
    await import('../src/engine').then((m) => m.playPhases(a.room, jx, [Phase.Play]));
    expect(B.alive).toBe(false);
    expect(C.alive).toBe(true);
    expect(C.hp).toBe(3); // C 继续被结算（无杀/放弃 → 失去1体力）
    void cProcessed; // C 无可用杀：引擎直接扣体力，不弹空的出牌询问
    const actors = used(a.notes, 'luanwu').filter((p) => p.detail.phase === 'nearest').map((p) => (p.detail.actor as Player).name);
    expect(actors).toEqual([A.name, C.name]); // B 已阵亡被跳过
    expect(A.hp).toBe(4);
    expect(jx.hp).toBe(3); // 贾诩 3 体力，无人杀他
    expect(ofType<{ player: Player }>(a.notes, Notify.HpLost).map((l) => l.player.name)).toEqual([C.name]);

    // 完杀：B 因乱武失去体力进入濒死；C 手里有【桃】但在贾诩回合被完杀禁止使用（不被询问）；B 无救死亡，流程继续
    const b = lwTable(615, 3);
    const jx2 = b.jx; const B2 = at(b.players, 1); const C2 = at(b.players, 2);
    B2.setHp(1);
    const peach = give(b.room, C2, 'peach', Suit.Heart, 3);
    const rescueAsks: string[] = [];
    let cLuanwuAsked = false;
    C2.agent = actorAgent(
      () => { cLuanwuAsked = true; return null; },
      {
        askForCard: async (_p, req) => {
          if (req.context?.kind === 'rescue') rescueAsks.push(req.context.target?.name ?? '?');
          return null;
        },
      },
    );
    let rescueAsksB = 0;
    B2.agent = {
      ...silent(),
      askForCard: async (_p, req) => {
        if (req.context?.kind === 'rescue') rescueAsksB += 1;
        return null;
      },
    };
    const s2 = scripted({ play: skillOnce('luanwu'), invoke: (skill) => skill === 'luanwu' });
    jx2.agent = s2.agent;
    jx2.phase = Phase.Play; b.room.currentPlayer = jx2;
    await import('../src/engine').then((m) => m.playPhases(b.room, jx2, [Phase.Play]));
    expect(B2.alive).toBe(false);
    expect(rescueAsks).toEqual([]); // 完杀：C 不被询问出桃
    expect(C2.hand.map((c) => c.id)).toEqual([peach.id]); // 桃未被消耗
    expect(used(b.notes, 'wansha').length).toBeGreaterThanOrEqual(1);
    expect(b.room.currentPlayer).toBe(jx2);
    // 流程继续到 C：无杀（只有桃）→ 失去1体力；乱武结算在贾诩回合内，完杀标志仍当时有效
    expect(cLuanwuAsked).toBe(false); // 无可用杀，不弹空询问
    expect(C2.hp).toBe(3);
    expect(ofType<{ player: Player }>(b.notes, Notify.HpLost).map((l) => l.player.name)).toEqual([B2.name, C2.name]);
    void rescueAsksB;
  });

  it('取消确认不消耗限定技；每局一次（跨回合不恢复）；1v1/不足两名其他角色不发动', async () => {
    const a = lwTable(616, 3);
    const jx = a.jx;
    jx.phase = Phase.Play; a.room.currentPlayer = jx;
    jx.agent = scripted({ invoke: () => false }).agent;
    expect(a.room.activeSkillsOf(jx).some((o) => o.skill === 'luanwu')).toBe(true);
    await a.room.invokeActiveSkill(jx, 'luanwu'); // 确认时取消
    expect(used(a.notes, 'luanwu')).toEqual([]);
    expect(ofType(a.notes, Notify.HpLost)).toEqual([]);
    expect(a.room.activeSkillsOf(jx).some((o) => o.skill === 'luanwu')).toBe(true); // 次数未消耗，仍可发动

    // 真正发动后：整局不再可用（换出牌阶段/清历史后仍不恢复）
    jx.agent = scripted({ invoke: () => true }).agent;
    await a.room.invokeActiveSkill(jx, 'luanwu');
    expect(used(a.notes, 'luanwu')[0]?.detail).toEqual({ phase: 'invoke' });
    expect(a.room.activeSkillsOf(jx).some((o) => o.skill === 'luanwu')).toBe(false);
    jx.phase = Phase.NotActive;
    jx.phase = Phase.Play;
    expect(a.room.activeSkillsOf(jx).some((o) => o.skill === 'luanwu')).toBe(false);

    // 1v1：只有一个其他角色 → AI 评分 0、activeSkillsOf 仍列按钮但 AI 不选
    const b = lwTable(617, 2);
    const jx2 = b.jx;
    give(b.room, jx2, 'jink', Suit.Heart, 3);
    jx2.role = Role.Lord; at(b.players, 1).role = Role.Rebel;
    jx2.phase = Phase.Play; b.room.currentPlayer = jx2;
    const options = b.room.activeSkillsOf(jx2);
    expect(options.some((o) => o.skill === 'luanwu')).toBe(true); // 按钮在（规则上可发动）
    const decision = await new AiAgent().askForPlayAction(jx2, { candidates: [], activeSkills: options });
    expect(decision === null || !('skill' in decision)).toBe(true); // AI：不足两名其他角色，不发动

    // 3 人：AI 会发动（评分正）
    const c = lwTable(618, 3);
    const jx3 = c.jx;
    give(c.room, jx3, 'jink', Suit.Heart, 3);
    jx3.phase = Phase.Play; c.room.currentPlayer = jx3;
    const decision3 = await new AiAgent().askForPlayAction(jx3, { candidates: [], activeSkills: c.room.activeSkillsOf(jx3) });
    expect(decision3).toEqual({ skill: 'luanwu' });
  });

  it('AI 角色响应乱武：对敌方最近目标出【杀】；若最近合法目标全是友方则放弃（失去体力而不打友方）', async () => {
    // 直接问 AI 的 askForUseCard（purpose=luanwu）候选由引擎在乱武里构造：每个 (牌, 最近合法目标) 一项
    const a = lwTable(619, 3);
    const jx = a.jx; const actor = at(a.players, 1);
    actor.role = Role.Loyalist; jx.role = Role.Lord; // actor 是忠臣，贾诩是友方主公
    const slash = give(a.room, actor, 'slash', Suit.Spade, 8);
    const cand = [
      { card: slash, targets: [at(a.players, 2)] }, // 目标是身份未公开者（非友方）
      { card: slash, targets: [jx] }, // 目标是友方主公
    ];
    const agent = new AiAgent();
    const ans = await agent.askForUseCard(actor, { candidates: cand, purpose: 'luanwu', allowedTargets: [jx, at(a.players, 2)] });
    expect(ans?.targets.map((p) => p.seat)).toEqual([2]); // 选非友方的最近目标，不打主公
    // 只有友方主公一个候选 → 全部负分 → 放弃
    const onlyAlly = [{ card: slash, targets: [jx] }];
    const ans2 = await agent.askForUseCard(actor, { candidates: onlyAlly, purpose: 'luanwu', allowedTargets: [jx] });
    expect(ans2).toBeNull();
  });
});

void stack;
