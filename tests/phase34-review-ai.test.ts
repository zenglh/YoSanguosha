import { describe, expect, it } from 'vitest';
import { AiAgent } from '../src/ai/ai-agent';
import {
  CardType,
  DamageNature,
  EquipSlot,
  Event,
  Notify,
  Phase,
  Place,
  Player,
  Role,
  Room,
  Suit,
  assignRoles,
  buildStandardDeck,
  grantGeneralSkills,
  landGeneral,
  playPhases,
} from '../src/engine';
import type { Card } from '../src/engine';
import type { Presenter } from '../src/engine/presenter';
import { ScriptedAgent as HumanAgent, forcedFallback, fallbackCardValue } from './support/scripted-agent';
import { give, ofType, scripted, silent, stack, table, used, wear } from './m2-batch6-helpers';

/**
 * phase34 复验修复的 AI / 日志 / 托管回归：G1-01/G1-02 巧变、G3-01 黄天、G3-02/G3-03 激将、
 * G4-02/G4-03 悲歌、G1-04 日志、F6-01 天香、W fallback、B3 固政/缔盟/好施终局。
 * 全部真实 AiAgent + 真实 Room/阶段驱动/伤害链/日志格式化。
 */

function at<T>(ps: readonly T[], i: number): T {
  const p = ps[i];
  if (p === undefined) throw new Error(`no player ${i}`);
  return p;
}
const slashOf = (room: Room, suit: Suit = Suit.Club, n = 3) => room.createCard('slash', suit, n, CardType.Basic);

// ════════════════════════════════════════════════════════════════════════════
// G1-01 / G1-02 巧变 AI
// ════════════════════════════════════════════════════════════════════════════

describe('巧变 AI（G1-01）：净收益前置、成本阈值、不空跳', () => {
  it('判定区为空：AI 拒绝跳判定；真实 Judge 阶段不弃牌、不跳过、无 SkillUsed', async () => {
    const a = table(2, 3501);
    const zh = at(a.players, 0);
    const other = at(a.players, 1);
    landGeneral(zh, 'zhanghe');
    zh.agent = new AiAgent();
    other.agent = silent();
    const slash = give(a.room, zh, 'slash', Suit.Club, 3);
    expect(await new AiAgent().askForSkillInvoke(zh, 'qiaobian', { phase: Phase.Judge })).toBe(false);
    await playPhases(a.room, zh, [Phase.Judge]);
    expect(used(a.notes, 'qiaobian')).toHaveLength(0);
    expect(zh.hand.map((c) => c.id)).toContain(slash.id);
    expect(ofType<{ phase: string }>(a.notes, Notify.PhaseSkipped)).toHaveLength(0);
    expect(ofType<{ phase: string }>(a.notes, Notify.PhaseChanged).some((p) => p.phase === Phase.Judge)).toBe(true);
  });

  it('自己判定区有真实【乐不思蜀】：AI 接受并弃一张低值基本牌跳过判定阶段（不抽判定牌）', async () => {
    const a = table(2, 3502);
    const zh = at(a.players, 0);
    const other = at(a.players, 1);
    landGeneral(zh, 'zhanghe');
    zh.agent = new AiAgent();
    other.agent = silent();
    const slash = give(a.room, zh, 'slash', Suit.Club, 3);
    give(a.room, zh, 'indulgence', Suit.Spade, 6, CardType.Trick, Place.DelayedTrick);
    stack(a.room, [['jink', Suit.Spade, 2, CardType.Basic], ['jink', Suit.Club, 3, CardType.Basic], ['jink', Suit.Heart, 4, CardType.Basic]]);
    expect(await new AiAgent().askForSkillInvoke(zh, 'qiaobian', { phase: Phase.Judge })).toBe(true);
    await playPhases(a.room, zh, [Phase.Judge]);
    const u = used(a.notes, 'qiaobian');
    expect(u).toHaveLength(1);
    expect(u[0]!.detail).toMatchObject({ phase: 'skip', skipped: Phase.Judge, card: slash });
    expect(a.room.getCardPlace(slash.id)).toBe('discardPile');
    expect(ofType(a.notes, Notify.JudgeFinished)).toHaveLength(0); // 跳过了判定，乐未结算
    expect(zh.judgeZone).toHaveLength(1);
  });

  it('1v1 跳摸牌负收益：拒绝；真实摸牌阶段正常摸 2 张（手牌 2→4），不偷主公', async () => {
    const a = table(2, 3503);
    const zh = at(a.players, 0);
    const lord = at(a.players, 1);
    landGeneral(zh, 'zhanghe');
    zh.role = Role.Rebel;
    lord.role = Role.Lord;
    zh.agent = new AiAgent();
    lord.agent = silent();
    give(a.room, zh, 'slash', Suit.Club, 3);
    give(a.room, zh, 'jink', Suit.Heart, 2);
    give(a.room, lord, 'slash', Suit.Heart, 7);
    give(a.room, lord, 'jink', Suit.Diamond, 4);
    stack(a.room, [
      ['slash', Suit.Club, 4, CardType.Basic],
      ['slash', Suit.Club, 5, CardType.Basic],
      ['slash', Suit.Club, 6, CardType.Basic],
      ['slash', Suit.Club, 7, CardType.Basic],
    ]);
    expect(await new AiAgent().askForSkillInvoke(zh, 'qiaobian', { phase: Phase.Draw })).toBe(false);
    await playPhases(a.room, zh, [Phase.Draw]);
    expect(used(a.notes, 'qiaobian')).toHaveLength(0);
    expect(zh.hand).toHaveLength(4);
    expect(lord.hand).toHaveLength(2);
    expect(ofType<{ player: Player }>(a.notes, Notify.CardsDrawn).some((d) => d.player === zh)).toBe(true);
  });

  it('3 人反贼张郃：敌方主公 + 未知目标都非友方 → 跳过摸牌并各抽 1（净手牌 2→3），不摸 2', async () => {
    const a = table(3, 3504);
    const zh = at(a.players, 0);
    const lord = at(a.players, 1);
    const other = at(a.players, 2);
    landGeneral(zh, 'zhanghe');
    zh.role = Role.Rebel;
    lord.role = Role.Lord;
    zh.agent = new AiAgent();
    lord.agent = silent();
    other.agent = silent();
    const s1 = give(a.room, zh, 'slash', Suit.Club, 3);
    give(a.room, zh, 'jink', Suit.Heart, 2);
    give(a.room, lord, 'slash', Suit.Heart, 7);
    give(a.room, lord, 'jink', Suit.Diamond, 4);
    give(a.room, other, 'peach', Suit.Heart, 3);
    give(a.room, other, 'slash', Suit.Spade, 8);
    stack(a.room, [['slash', Suit.Club, 4, CardType.Basic], ['slash', Suit.Club, 5, CardType.Basic]]);
    await playPhases(a.room, zh, [Phase.Draw]);
    const u = used(a.notes, 'qiaobian');
    expect(u).toHaveLength(1);
    expect(u[0]!.detail).toMatchObject({ phase: 'result', skipped: Phase.Draw, card: s1 });
    const ts = u[0]!.detail.targets as Array<{ target: Player; handBefore: number; handAfter: number }>;
    expect(ts.map((t) => t.target.seat).sort()).toEqual([1, 2]);
    for (const t of ts) expect(t.handAfter).toBe(t.handBefore - 1);
    expect(zh.hand).toHaveLength(3); // 2 - 1 成本 + 2 偷 = 3（净 +1，且未被强制摸 2）
    expect(lord.hand).toHaveLength(1);
    expect(other.hand).toHaveLength(1);
    expect(ofType<{ player: Player }>(a.notes, Notify.CardsDrawn).some((d) => d.player === zh)).toBe(false);
  });

  it('友方不纳入摸牌收益：只有 1 名非友方 + 1 名友方有手牌 → 拒绝跳摸牌（即使 2 人都有牌）', async () => {
    // 3 人：忠诚张郃（友方主公 + 1 名未知）；未知仅 1 名 → 非友方目标只有 1 个
    {
      const a = table(3, 3505);
      const zh = at(a.players, 0);
      const lord = at(a.players, 1);
      const other = at(a.players, 2);
      landGeneral(zh, 'zhanghe');
      zh.role = Role.Loyalist;
      lord.role = Role.Lord;
      zh.agent = new AiAgent();
      lord.agent = silent();
      other.agent = silent();
      give(a.room, zh, 'slash', Suit.Club, 3);
      give(a.room, lord, 'slash', Suit.Heart, 7);
      give(a.room, other, 'slash', Suit.Spade, 8);
      expect(await new AiAgent().askForSkillInvoke(zh, 'qiaobian', { phase: Phase.Draw })).toBe(false);
    }
    // 4 人：忠诚张郃（主公友方 + 2 名未知）→ 只抽 2 名未知，绝不抽主公
    {
      const a = table(4, 3506);
      const zh = at(a.players, 0);
      const lord = at(a.players, 1);
      const u1 = at(a.players, 2);
      const u2 = at(a.players, 3);
      landGeneral(zh, 'zhanghe');
      zh.role = Role.Loyalist;
      lord.role = Role.Lord;
      zh.agent = new AiAgent();
      for (const p of [lord, u1, u2]) p.agent = silent();
      give(a.room, zh, 'slash', Suit.Club, 3);
      const lordCards = [give(a.room, lord, 'slash', Suit.Heart, 7), give(a.room, lord, 'jink', Suit.Heart, 8)];
      give(a.room, u1, 'slash', Suit.Spade, 8);
      give(a.room, u1, 'jink', Suit.Spade, 9);
      give(a.room, u2, 'slash', Suit.Diamond, 8);
      stack(a.room, [['slash', Suit.Club, 4, CardType.Basic], ['slash', Suit.Club, 5, CardType.Basic]]);
      await playPhases(a.room, zh, [Phase.Draw]);
      const u = used(a.notes, 'qiaobian');
      expect(u).toHaveLength(1);
      const ts = u[0]!.detail.targets as Array<{ target: Player; handBefore: number; handAfter: number }>;
      expect(ts.map((t) => t.target.seat).sort()).toEqual([2, 3]);
      expect(lord.hand.map((c) => c.id).sort()).toEqual(lordCards.map((c) => c.id).sort());
      expect(u1.hand).toHaveLength(1);
      expect(u2.hand).toHaveLength(0);
    }
  });

  it('成本阈值：只剩桃/无中/装备时不发动；真实判定阶段照常判定、不丢牌', async () => {
    const a = table(2, 3507);
    const zh = at(a.players, 0);
    const other = at(a.players, 1);
    landGeneral(zh, 'zhanghe');
    zh.agent = new AiAgent();
    other.agent = silent();
    const peach = give(a.room, zh, 'peach', Suit.Heart, 8);
    const ex = give(a.room, zh, 'ex_nihilo', Suit.Heart, 7, CardType.Trick);
    const crossbow = give(a.room, zh, 'Crossbow', Suit.Club, 1, CardType.Equip);
    give(a.room, zh, 'indulgence', Suit.Spade, 6, CardType.Trick, Place.DelayedTrick);
    stack(a.room, [['jink', Suit.Club, 2, CardType.Basic], ['jink', Suit.Club, 3, CardType.Basic], ['jink', Suit.Club, 4, CardType.Basic]]);
    const agent = new AiAgent();
    expect(await agent.askForSkillInvoke(zh, 'qiaobian', { phase: Phase.Judge })).toBe(false);
    expect(await agent.askForSkillInvoke(zh, 'qiaobian', { phase: Phase.Draw })).toBe(false);
    expect(await agent.askForCards(zh, { reason: 'qiaobian', candidates: [peach, ex, crossbow], min: 1, max: 1, purpose: 'cost', data: { phase: Phase.Judge } } as never)).toBeNull();
    await playPhases(a.room, zh, [Phase.Judge]);
    expect(used(a.notes, 'qiaobian')).toHaveLength(0);
    expect(zh.hand.map((c) => c.id).sort()).toEqual([peach.id, ex.id, crossbow.id].sort());
    expect(ofType(a.notes, Notify.JudgeFinished)).toHaveLength(1); // 正常判定
  });

  it('跳弃牌仍可发动（手牌超上限时付 1 留多）；未超上限拒绝', async () => {
    const a = table(2, 3508);
    const zh = at(a.players, 0);
    const other = at(a.players, 1);
    landGeneral(zh, 'zhanghe');
    zh.agent = new AiAgent();
    other.agent = silent();
    zh.maxHp = 1;
    zh.setHp(1);
    const cards = [1, 2, 3, 4].map((n) => give(a.room, zh, 'slash', Suit.Club, n));
    expect(await new AiAgent().askForSkillInvoke(zh, 'qiaobian', { phase: Phase.Discard })).toBe(true);
    await playPhases(a.room, zh, [Phase.Discard]);
    expect(used(a.notes, 'qiaobian')).toHaveLength(1);
    expect(used(a.notes, 'qiaobian')[0]!.detail).toMatchObject({ phase: 'skip', skipped: Phase.Discard });
    expect(zh.hand).toHaveLength(3);
    expect(ofType(a.notes, Notify.DiscardAsked)).toHaveLength(0);
    expect(cards).toHaveLength(4);
    // 未超上限：拒绝
    const b = table(2, 3509);
    const zh2 = at(b.players, 0);
    landGeneral(zh2, 'zhanghe');
    zh2.agent = new AiAgent();
    give(b.room, zh2, 'slash', Suit.Club, 3);
    give(b.room, zh2, 'jink', Suit.Heart, 2);
    expect(await new AiAgent().askForSkillInvoke(zh2, 'qiaobian', { phase: Phase.Discard })).toBe(false);
  });
});

describe('巧变 AI（G1-02）：按移走这张牌对谁有利，敌方判定牌绝不搬给自己', () => {
  it('AI6：反贼张郃对仅判定区有【乐不思蜀】的主公拒绝发动，不烧杀、不背乐、正常出牌', async () => {
    const a = table(2, 3510);
    const zh = at(a.players, 0);
    const lord = at(a.players, 1);
    landGeneral(zh, 'zhanghe');
    zh.role = Role.Rebel;
    lord.role = Role.Lord;
    zh.agent = new AiAgent();
    lord.agent = silent();
    const slash = give(a.room, zh, 'slash', Suit.Club, 3);
    const jink = give(a.room, zh, 'jink', Suit.Heart, 2);
    give(a.room, lord, 'indulgence', Suit.Spade, 6, CardType.Trick, Place.DelayedTrick);
    const agent = new AiAgent();
    expect(await agent.askForSkillInvoke(zh, 'qiaobian', { phase: Phase.Play })).toBe(false);
    // 真实 playPhases(Play)：唯一【杀】照常可出（打主公），不会作为巧变成本被弃、不跳过出牌
    await playPhases(a.room, zh, [Phase.Play]);
    expect(used(a.notes, 'qiaobian')).toHaveLength(0);
    expect(lord.judgeZone).toHaveLength(1);
    expect(lord.judgeZone[0]!.objectName).toBe('indulgence');
    expect(zh.judgeZone).toHaveLength(0); // 乐没有搬到张郃自己身上
    expect(ofType<{ phase: string }>(a.notes, Notify.PhaseSkipped)).toHaveLength(0);
    // 杀用于出牌（而非巧变成本）：主公受伤或被杀打出闪，总之不是 qiaobian 弃置
    const usedQiaobianCost = a.notes.some(
      (n) => n.type === Notify.CardsDiscarded && (n.payload as { skill?: string }).skill === 'qiaobian',
    );
    expect(usedQiaobianCost).toBe(false);
    void slash;
    void jink;
  });

  it('主公同时有武器 + 乐不思蜀：只偷武器给自己，乐留在主公判定区', async () => {
    const a = table(2, 3511);
    const zh = at(a.players, 0);
    const lord = at(a.players, 1);
    landGeneral(zh, 'zhanghe');
    zh.role = Role.Rebel;
    lord.role = Role.Lord;
    zh.agent = new AiAgent();
    lord.agent = silent();
    give(a.room, zh, 'slash', Suit.Club, 3);
    give(a.room, zh, 'jink', Suit.Heart, 2);
    const crossbow = wear(a.room, lord, 'Crossbow', EquipSlot.Weapon, Suit.Club, 1);
    const indulgence = give(a.room, lord, 'indulgence', Suit.Spade, 6, CardType.Trick, Place.DelayedTrick);
    await playPhases(a.room, zh, [Phase.Play]);
    const u = used(a.notes, 'qiaobian');
    expect(u).toHaveLength(1);
    expect(u[0]!.detail).toMatchObject({ phase: 'invoke', skipped: Phase.Play, from: lord, to: zh, movedCard: crossbow });
    expect(zh.equips.get(EquipSlot.Weapon)?.id).toBe(crossbow.id);
    expect(lord.judgeZone.map((c) => c.id)).toEqual([indulgence.id]);
    expect(zh.judgeZone).toHaveLength(0);
  });

  it('自己判定区的延时锦囊 → 移给敌方主公（不留在自己/友方）', async () => {
    const a = table(3, 3512);
    const zh = at(a.players, 0);
    const lord = at(a.players, 1);
    const third = at(a.players, 2);
    landGeneral(zh, 'zhanghe');
    zh.role = Role.Rebel;
    lord.role = Role.Lord;
    zh.agent = new AiAgent();
    lord.agent = silent();
    third.agent = silent();
    give(a.room, zh, 'slash', Suit.Club, 3);
    const indulgence = give(a.room, zh, 'indulgence', Suit.Spade, 6, CardType.Trick, Place.DelayedTrick);
    await playPhases(a.room, zh, [Phase.Play]);
    const u = used(a.notes, 'qiaobian');
    expect(u).toHaveLength(1);
    expect(u[0]!.detail).toMatchObject({ phase: 'invoke', skipped: Phase.Play, from: zh, to: lord, movedCard: indulgence });
    expect(zh.judgeZone).toHaveLength(0);
    expect(lord.judgeZone.map((c) => c.id)).toEqual([indulgence.id]);
  });

  it('友方（主公）判定区的延时锦囊：无已知敌方时不乱移给未知、也不搬给自己', async () => {
    const a = table(3, 3513);
    const zh = at(a.players, 0);
    const lord = at(a.players, 1);
    const third = at(a.players, 2);
    landGeneral(zh, 'zhanghe');
    zh.role = Role.Loyalist; // 主公=友方；third 非主公 → 未知
    lord.role = Role.Lord;
    zh.agent = new AiAgent();
    lord.agent = silent();
    third.agent = silent();
    give(a.room, zh, 'slash', Suit.Club, 3);
    const indulgence = give(a.room, lord, 'indulgence', Suit.Spade, 6, CardType.Trick, Place.DelayedTrick);
    const agent = new AiAgent();
    expect(await agent.askForSkillInvoke(zh, 'qiaobian', { phase: Phase.Play })).toBe(false);
    await playPhases(a.room, zh, [Phase.Play]);
    expect(used(a.notes, 'qiaobian')).toHaveLength(0);
    expect(lord.judgeZone.map((c) => c.id)).toEqual([indulgence.id]);
    expect(zh.judgeZone).toHaveLength(0);
    expect(third.judgeZone).toHaveLength(0);
  });

  it('全 AI 样本（12 局）：无判定区为空仍跳判定；每次跳摸牌都有 2 名非友方目标且各失 1；延时只移离自己/友方', async () => {
    let emptyJudgeSkips = 0;
    let drawSkips = 0;
    let drawBadTargets = 0;
    let drawNetHand = 0; // 每次跳摸牌自身净手牌变化：+2 偷 −1 成本 = +1
    let playMoves = 0;
    let playBadDirection = 0;
    let asked = 0;
    let usedCount = 0;
    const errors: string[] = [];
    for (let k = 0; k < 12; k += 1) {
      const seed = 1601 + k * 19;
      const notes: Array<{ type: string; payload: unknown }> = [];
      const judgeZoneAtUse: number[] = [];
      const presenter: Presenter = {
        onNotify: (type, payload) => {
          notes.push({ type, payload });
          const q = (payload ?? {}) as { player?: Player; skill?: string; detail?: Record<string, unknown> };
          if (type === Notify.SkillUsed && q.skill === 'qiaobian' && q.detail?.phase === 'skip' && q.detail?.skipped === Phase.Judge && q.player) {
            judgeZoneAtUse.push(q.player.judgeZone.length); // 真实当下判定区张数（事后会结算清空）
          }
        },
      };
      try {
        const room = new Room({ seed, presenter, turnLimit: 1800 });
        const players: Player[] = [];
        for (let i = 0; i < 5; i += 1) players.push(room.addPlayer(new Player(i, i, i === 0 ? 'P0' : `P${i}`, 4, new AiAgent())));
        room.setDrawPile(buildStandardDeck(room, 108));
        assignRoles(room, players, (k + 2) % 5);
        const gens = ['caiwenji', 'caoren', 'zhanghe', 'lvbu', 'machao'];
        for (let i = 0; i < 5; i += 1) landGeneral(players[i]!, gens[i]!);
        for (const p of players) await room.drawCards(p, 4);
        await room.start();
        expect(room.finished, `seed ${seed}`).toBe(true);
        for (const n of notes) {
          const p = (n.payload ?? {}) as { player?: Player; skill?: string; detail?: Record<string, unknown> };
          if (n.type === Notify.SkillInvokeAsked && p.skill === 'qiaobian') asked += 1;
          if (n.type !== Notify.SkillUsed || p.skill !== 'qiaobian' || !p.player) continue;
          usedCount += 1;
          const d = p.detail ?? {};
          if (d.phase === 'skip' && d.skipped === Phase.Judge) {
            const atUse = judgeZoneAtUse.shift();
            if (atUse === undefined || atUse === 0) emptyJudgeSkips += 1;
          }
          if (d.phase === 'result' && d.skipped === Phase.Draw) {
            drawSkips += 1;
            const ts = (Array.isArray(d.targets) ? d.targets : []) as Array<{ target: Player; handBefore: number; handAfter: number }>;
            // 每次跳摸牌必须恰好 2 名目标、各被抽 1；忠臣绝不能抽主公（唯一可能的已知友方）
            const lordTargeted = ts.filter((t) => t.target.isLord);
            const isLoyalist = p.player.role === Role.Loyalist;
            const loyalistSafe = !(isLoyalist && lordTargeted.length > 0);
            if (ts.length !== 2 || !loyalistSafe || ts.some((t) => t.handAfter !== t.handBefore - 1)) drawBadTargets += 1;
            // 自身净手牌变化：偷到 2 张 − 付 1 张成本 = +1（不为负）
            const stolen = ts.reduce((acc, t) => acc - (t.handAfter - t.handBefore), 0);
            drawNetHand += stolen - 1;
          }
          if (d.phase === 'invoke' && d.skipped === Phase.Play) {
            playMoves += 1;
            const from = d.from as Player;
            const to = d.to as Player;
            const place = d.place as string;
            if (place === 'equip') {
              // 只偷敌方装备 → from 不可能是自己
              if (from === p.player) playBadDirection += 1;
            } else {
              // 延时锦囊只从自己/友方移走 → to 不可能是自己，且 from 不可能是非友方
              if (to === p.player) playBadDirection += 1;
            }
          }
        }
      } catch (e) {
        errors.push(`seed=${seed}: ${String(e)}`);
      }
    }
    console.log('QIAOBIAN AI STATS', JSON.stringify({ asked, usedCount, emptyJudgeSkips, drawSkips, drawBadTargets, drawNetHand, playMoves, playBadDirection, errors: errors.slice(0, 2) }));
    expect(errors).toEqual([]);
    expect(emptyJudgeSkips).toBe(0); // 空判定区白跳归零
    expect(drawBadTargets).toBe(0);
    expect(playBadDirection).toBe(0);
    expect(asked).toBeGreaterThan(0);
    // 正收益样本存在时，每次跳摸牌净手牌为 +1（偷 2 − 成本 1），不存在负收益
    if (drawSkips > 0) expect(drawNetHand).toBe(drawSkips);
  }, 60000);
});

// ════════════════════════════════════════════════════════════════════════════
// G3-02 / G3-03 激将
// ════════════════════════════════════════════════════════════════════════════

describe('激将 AI（G3-03）：愿提供判据与自身出牌规则一致 + 自身记忆防重复空点', () => {
  const setup = (seed: number) => {
    const a = table(3, seed);
    const lb = at(a.players, 0);
    const guan = at(a.players, 1);
    const enemy = at(a.players, 2);
    lb.role = Role.Lord;
    lb.kingdom = 'shu';
    guan.role = Role.Loyalist;
    guan.kingdom = 'shu';
    enemy.role = Role.Rebel;
    enemy.kingdom = 'wei';
    landGeneral(lb, 'liubei'); // rende + jijiang
    lb.phase = Phase.Play;
    return { ...a, lb, guan, enemy };
  };

  it('昂贵武圣：忠臣关羽只剩♥桃（无廉价红牌）→ 不算可提供者，AI 刘备不点激将、响应也不发动', async () => {
    const { room, lb, guan, enemy } = setup(3520);
    grantGeneralSkills(guan, ['wusheng']);
    give(room, guan, 'peach', Suit.Heart, 3);
    guan.agent = new AiAgent();
    enemy.agent = silent();
    const agent = new AiAgent();
    lb.agent = agent;
    const options = room.activeSkillsOf(lb);
    expect(options.some((o) => o.skill === 'jijiang')).toBe(true); // 引擎按规则仍给按钮
    expect(await agent.askForSkillInvoke(lb, 'jijiang')).toBe(false); // 响应支：无人愿提供不发动
    const action = await agent.askForPlayAction(lb, { candidates: room.usableCardsOf(lb), activeSkills: options });
    expect(action === null || ('skill' in action && action.skill !== 'jijiang')).toBe(true);
  });

  it('纯丈八：忠臣张飞装备丈八+两张非杀手牌 → AI 对 Spear 恒拒，不点激将', async () => {
    const { room, lb, guan, enemy } = setup(3521);
    wear(room, guan, 'Spear', EquipSlot.Weapon, Suit.Club, 12);
    give(room, guan, 'jink', Suit.Club, 3);
    give(room, guan, 'peach', Suit.Club, 4);
    guan.agent = new AiAgent();
    enemy.agent = silent();
    const agent = new AiAgent();
    lb.agent = agent;
    expect(await agent.askForSkillInvoke(lb, 'jijiang')).toBe(false);
    expect(await agent.askForPlayAction(lb, { candidates: room.usableCardsOf(lb), activeSkills: room.activeSkillsOf(lb) })).toBeNull();
  });

  it('廉价武圣：忠臣关羽仅♥闪 → AI 刘备真实发动并由关羽武圣提供（伤害源刘备、子牌进弃牌）', async () => {
    const { room, notes, lb, guan, enemy } = setup(3522);
    grantGeneralSkills(guan, ['wusheng']);
    const jink = give(room, guan, 'jink', Suit.Heart, 2);
    const agent = new AiAgent();
    lb.agent = agent;
    guan.agent = new AiAgent();
    enemy.agent = silent();
    const action = await agent.askForPlayAction(lb, { candidates: room.usableCardsOf(lb), activeSkills: room.activeSkillsOf(lb) });
    expect(action).toEqual({ skill: 'jijiang' });
    // 主公的 relation 不认非主公为敌（既有模型）：目标选择用脚本指定敌方，提供者仍是真实 AiAgent
    lb.agent = scripted({ pick: (cands, reason) => (reason === 'jijiang' ? (cands.includes(enemy) ? enemy : null) : null) }).agent;
    await room.invokeActiveSkill(lb, 'jijiang');
    expect(lb.slashCount()).toBe(1);
    expect(guan.hand).not.toContain(jink);
    expect(room.getCardPlace(jink.id)).toBe('discardPile');
    expect(enemy.hp).toBe(3);
    const entry = used(notes, 'jijiang')[0]!;
    expect(entry.detail).toMatchObject({ mode: 'use', target: enemy, providedBy: guan, providedVia: 'wusheng' });
  });

  it('廉价龙胆：忠臣赵云仅♦闪 → 愿意提供；AI 刘备点激将并真实成功', async () => {
    const { room, notes, lb, guan, enemy } = setup(3523);
    grantGeneralSkills(guan, ['longdan']);
    const jink = give(room, guan, 'jink', Suit.Diamond, 5);
    const agent = new AiAgent();
    lb.agent = agent;
    guan.agent = new AiAgent();
    enemy.agent = silent();
    const action = await agent.askForPlayAction(lb, { candidates: room.usableCardsOf(lb), activeSkills: room.activeSkillsOf(lb) });
    expect(action).toEqual({ skill: 'jijiang' });
    lb.agent = scripted({ pick: (cands, reason) => (reason === 'jijiang' ? (cands.includes(enemy) ? enemy : null) : null) }).agent;
    await room.invokeActiveSkill(lb, 'jijiang');
    expect(guan.hand).not.toContain(jink);
    expect(enemy.hp).toBe(3);
    expect(used(notes, 'jijiang')[0]!.detail).toMatchObject({ mode: 'use', target: enemy, providedBy: guan, providedVia: 'longdan' });
  });

  it('敌方提供者拒绝：反贼关羽持真实【杀】为敌方刘备 → 不点激将、不请求提供', async () => {
    const { room, notes, lb, guan, enemy } = setup(3524);
    guan.role = Role.Rebel;
    guan.kingdom = 'shu';
    give(room, guan, 'slash', Suit.Spade, 7);
    guan.agent = new AiAgent();
    enemy.agent = silent();
    const agent = new AiAgent();
    lb.agent = agent;
    expect(await agent.askForSkillInvoke(lb, 'jijiang')).toBe(false);
    expect(await agent.askForPlayAction(lb, { candidates: room.usableCardsOf(lb), activeSkills: room.activeSkillsOf(lb) })).toBeNull();
    expect(used(notes, 'jijiang')).toHaveLength(0);
  });

  it('AI 自身记忆防重复空点：提供者拒绝后同回合状态未变不再点；提供者获得【杀】后恢复选择', async () => {
    const { room, notes, lb, guan, enemy } = setup(3525);
    // 忠臣关羽持真实【杀】：AI 评分认为愿意提供，但把关羽换成脚本 Agent 模拟「当场拒绝」
    give(room, guan, 'slash', Suit.Spade, 7);
    const agent = new AiAgent();
    lb.agent = agent;
    guan.agent = scripted({ card: () => null }).agent;
    enemy.agent = silent();
    const options = room.activeSkillsOf(lb);
    expect(await agent.askForPlayAction(lb, { candidates: [], activeSkills: options })).toEqual({ skill: 'jijiang' });
    lb.agent = scripted({ pick: (cands, reason) => (reason === 'jijiang' ? (cands.includes(enemy) ? enemy : null) : null) }).agent;
    await room.invokeActiveSkill(lb, 'jijiang');
    expect(used(notes, 'jijiang')).toHaveLength(1);
    expect(used(notes, 'jijiang')[0]!.detail).toMatchObject({ mode: 'use', provided: false, target: enemy });
    expect(lb.slashCount()).toBe(0);
    // 同一回合、提供者状态未变：AI 记忆阻止再次空点（引擎按钮仍在）
    expect(room.activeSkillsOf(lb).some((o) => o.skill === 'jijiang')).toBe(true);
    expect(await agent.askForPlayAction(lb, { candidates: [], activeSkills: options })).toBeNull();
    // 提供者状态变化（新获得一张【杀】）：允许再次选择
    give(room, guan, 'slash', Suit.Spade, 8);
    expect(await agent.askForPlayAction(lb, { candidates: [], activeSkills: options })).toEqual({ skill: 'jijiang' });
    expect(enemy.hp).toBe(4);
  });

  it('响应支无人愿提供：不向队友要牌、不写失败 SkillUsed 行，刘备照常受伤', async () => {
    const { room, notes, lb, guan, enemy } = setup(3526);
    grantGeneralSkills(guan, ['wusheng']);
    give(room, guan, 'peach', Suit.Heart, 3); // 昂贵武圣：引擎 canProvide 会触发激将，但 AI 不愿烧桃
    const agent = new AiAgent();
    lb.agent = agent;
    guan.agent = new AiAgent();
    enemy.agent = silent();
    // 真实【南蛮入侵】由敌方对刘备使用
    const nanman = give(room, enemy, 'savage_assault', Suit.Club, 7, CardType.Trick);
    await room.useCard({ from: enemy, card: nanman, to: [lb] });
    expect(guan.hand).toHaveLength(1); // 桃未动
    expect(used(notes, 'jijiang')).toHaveLength(0); // 没有「发动【激将】，但无人提供」
    expect(ofType<{ skill?: string }>(notes, Notify.CardAsked).some((p) => p.skill === 'jijiang')).toBe(false);
    expect(lb.hp).toBeLessThan(5); // 未出杀受伤（主公上限+1）
  });
});

// ════════════════════════════════════════════════════════════════════════════
// G4-02 / G4-03 悲歌 AI
// ════════════════════════════════════════════════════════════════════════════

describe('悲歌 AI（G4-02）：同时看受伤者与来源关系，成本只付低值基本', () => {
  /** 3 人：cw=蔡文姬 seat0，v=受伤者 seat1，src=伤害来源 seat2（角色可调） */
  const beigeTable = (seed: number) => {
    const a = table(3, seed);
    const cw = at(a.players, 0);
    const v = at(a.players, 1);
    const src = at(a.players, 2);
    landGeneral(cw, 'caiwenji');
    cw.agent = new AiAgent();
    v.agent = silent();
    src.agent = silent();
    return { ...a, cw, v, src };
  };
  const judgeStack = (room: Room, suit: Suit) => stack(room, [['jink', suit, 5, CardType.Basic], ['jink', suit, 6, CardType.Basic]]);

  it('受伤者未知 + 来源是明确友方（主公）→ 拒绝（即使只有廉价杀）', async () => {
    const { room, notes, cw, v, src } = beigeTable(3530);
    cw.role = Role.Loyalist;
    src.role = Role.Lord; // 对忠臣蔡文姬 = ally；v 非主公 = unknown
    const cost = give(room, cw, 'slash', Suit.Club, 3);
    judgeStack(room, Suit.Spade); // ♠ 会翻面来源（友方主公）——绝不能发生
    await room.damage({ from: src, to: v, damage: 1, nature: DamageNature.Normal, chain: false, card: slashOf(room) });
    expect(used(notes, 'beige')).toHaveLength(0);
    expect(cw.hand).toContain(cost);
    expect(src.faceDown).toBe(false);
    expect(v.hp).toBe(3);
  });

  it('受伤者未知 + 来源非明确敌方（未知）：有低值基本可弃才发动（♠惩罚未知来源不乱伤友方）', async () => {
    // 有低值基本：发动
    {
      const { room, notes, cw, v, src } = beigeTable(3531);
      cw.role = Role.Rebel;
      src.role = Role.Renegade; // 非主公 → unknown；v 非主公 → unknown
      const cost = give(room, cw, 'jink', Suit.Club, 3);
      judgeStack(room, Suit.Spade);
      await room.damage({ from: src, to: v, damage: 1, nature: DamageNature.Normal, chain: false, card: slashOf(room) });
      expect(used(notes, 'beige')).toHaveLength(1);
      expect(used(notes, 'beige')[0]!.detail).toMatchObject({ target: v, source: src, card: cost });
    }
    // 只有装备/桃/锦囊：拒绝，不烧
    {
      const { room, notes, cw, v, src } = beigeTable(3532);
      cw.role = Role.Rebel;
      src.role = Role.Renegade;
      const equip = give(room, cw, 'Crossbow', Suit.Club, 1, CardType.Equip);
      const ex = give(room, cw, 'ex_nihilo', Suit.Heart, 7, CardType.Trick);
      const peach = give(room, cw, 'peach', Suit.Heart, 8);
      judgeStack(room, Suit.Heart);
      await room.damage({ from: src, to: v, damage: 1, nature: DamageNature.Normal, chain: false, card: slashOf(room) });
      expect(used(notes, 'beige')).toHaveLength(0);
      expect(cw.hand.map((c) => c.id).sort()).toEqual([equip.id, ex.id, peach.id].sort());
      expect(cw.equips.size).toBe(0);
    }
  });

  it('受伤者未知 + 来源明确敌方（反贼蔡文姬看主公来源）：只有低值基本才发；只有装备/桃拒绝', async () => {
    {
      const { room, notes, cw, v, src } = beigeTable(3533);
      cw.role = Role.Rebel;
      src.role = Role.Lord; // 敌方来源
      give(room, cw, 'slash', Suit.Club, 3);
      judgeStack(room, Suit.Heart);
      await room.damage({ from: src, to: v, damage: 1, nature: DamageNature.Normal, chain: false, card: slashOf(room) });
      expect(used(notes, 'beige')).toHaveLength(1);
    }
    {
      const { room, notes, cw, v, src } = beigeTable(3534);
      cw.role = Role.Rebel;
      src.role = Role.Lord;
      const equip = give(room, cw, 'Crossbow', Suit.Club, 1, CardType.Equip);
      const peach = give(room, cw, 'peach', Suit.Heart, 8);
      judgeStack(room, Suit.Diamond);
      await room.damage({ from: src, to: v, damage: 1, nature: DamageNature.Normal, chain: false, card: slashOf(room) });
      expect(used(notes, 'beige')).toHaveLength(0);
      expect(cw.hand.map((c) => c.id).sort()).toEqual([equip.id, peach.id].sort());
      expect(cw.equips.size).toBe(0);
    }
  });

  it('自己受伤 + 来源明确敌方：可发动（四花色全有利），弃低值基本', async () => {
    const { room, notes, cw, v, src } = beigeTable(3535);
    cw.role = Role.Rebel;
    src.role = Role.Lord;
    const peach = give(room, cw, 'peach', Suit.Heart, 8);
    const slash = give(room, cw, 'slash', Suit.Club, 3);
    judgeStack(room, Suit.Heart);
    await room.damage({ from: src, to: cw, damage: 1, nature: DamageNature.Normal, chain: false, card: slashOf(room) });
    const u = used(notes, 'beige');
    expect(u).toHaveLength(1);
    expect(u[0]!.detail).toMatchObject({ target: cw, source: src, card: slash });
    expect(cw.hand.map((c) => c.id)).toEqual([peach.id]); // 弃杀保留桃
    void v;
  });

  it('受伤者是友方（主公）+ 来源未知：低值基本可发，只剩装备拒绝', async () => {
    const { room, notes, cw, v, src } = beigeTable(3536);
    cw.role = Role.Loyalist;
    v.role = Role.Lord; // ally 受伤者
    src.role = Role.Rebel; // 对忠臣 = unknown（不是明确友方）
    const slash = give(room, cw, 'slash', Suit.Club, 3);
    judgeStack(room, Suit.Heart);
    await room.damage({ from: src, to: v, damage: 1, nature: DamageNature.Normal, chain: false, card: slashOf(room) });
    expect(used(notes, 'beige')).toHaveLength(1);
    expect(used(notes, 'beige')[0]!.detail.card).toMatchObject({ id: slash.id });
    expect(cw.hand).toHaveLength(0);
  });
});

describe('悲歌 ♣ AI 弃牌成本（G4-03）：先弃多余基本，保桃/无中/八卦', () => {
  it('B5 真实双 AI：孙权来源持♥无中/♥桃/♥闪/♥杀+♠八卦 → ♣判定只弃【杀】【闪】，桃/无中/八卦保留', async () => {
    const a = table(3, 3540);
    const cw = at(a.players, 0);
    const victim = at(a.players, 1);
    const source = at(a.players, 2);
    landGeneral(cw, 'caiwenji');
    const cwCost = give(a.room, cw, 'slash', Suit.Spade, 9);
    const ex = give(a.room, source, 'ex_nihilo', Suit.Heart, 7, CardType.Trick);
    const peach = give(a.room, source, 'peach', Suit.Heart, 8);
    const jink = give(a.room, source, 'jink', Suit.Heart, 2);
    const slash = give(a.room, source, 'slash', Suit.Heart, 10);
    const armor = wear(a.room, source, 'EightDiagram', EquipSlot.Armor, Suit.Spade, 2);
    stack(a.room, [['slash', Suit.Club, 5, CardType.Basic], ['slash', Suit.Club, 6, CardType.Basic]]);
    cw.agent = scripted({
      invoke: (skill) => skill === 'beige',
      cards: (req) => (req.reason === 'beige' ? [cwCost] : req.candidates.slice(0, req.min)),
    }).agent;
    victim.agent = silent();
    source.agent = new AiAgent();
    await a.room.damage({ from: source, to: victim, damage: 1, nature: DamageNature.Normal, chain: false, card: slashOf(a.room, Suit.Heart, 3) });
    const entry = used(a.notes, 'beige')[0]!;
    expect(entry.detail).toMatchObject({ suit: Suit.Club, source, target: victim });
    // 来源弃 2 张：只弃杀+闪；桃/无中保留在手，八卦仍装备
    expect(source.hand.map((c) => c.id).sort()).toEqual([ex.id, peach.id].sort());
    expect(source.equips.get(EquipSlot.Armor)?.id).toBe(armor.id);
    expect(a.room.getCardPlace(slash.id)).toBe('discardPile');
    expect(a.room.getCardPlace(jink.id)).toBe('discardPile');
    expect(a.room.getCardPlace(ex.id)).toBe('hand');
    expect(a.room.getCardPlace(peach.id)).toBe('hand');
  });

  it('没有低值基本时才动后置牌：先弃低值锦囊/装备，桃/无中/无懈最后保护', async () => {
    const room = new Room({ seed: 1, presenter: { onNotify() {} } });
    const me = room.addPlayer(new Player(0, 0, 'AI', 4, new AiAgent()));
    const agent = new AiAgent();
    const slash = give(room, me, 'slash', Suit.Heart, 10);
    const jink = give(room, me, 'jink', Suit.Heart, 2);
    const peach = give(room, me, 'peach', Suit.Heart, 8);
    const ex = give(room, me, 'ex_nihilo', Suit.Heart, 7, CardType.Trick);
    const nulli = give(room, me, 'nullification', Suit.Heart, 11, CardType.Trick);
    const armor = room.createCard('EightDiagram', Suit.Spade, 2, CardType.Equip);
    me.equip(armor, EquipSlot.Armor);
    room.setCardMapping(armor.id, me, 'equip');
    // 有基本：先杀+闪，绝不动桃/无中/无懈/装备
    const two = await agent.askForDiscard(me, { count: 2, candidates: [peach, ex, nulli, armor, slash, jink], reason: 'beige' });
    expect(two.map((c) => c.id).sort()).toEqual([slash.id, jink.id].sort());
    // 只剩后置牌：无懈/桃最晚；无中先于桃？至少不先丢桃/无懈，装备/其他低值锦囊先动
    const leftovers = [peach, ex, nulli, armor];
    const one = await agent.askForDiscard(me, { count: 1, candidates: leftovers, reason: 'beige' });
    expect([armor.id, ex.id]).toContain(one[0]!.id);
    expect(one[0]!.id).not.toBe(peach.id);
    expect(one[0]!.id).not.toBe(nulli.id);
    const all3 = await agent.askForDiscard(me, { count: 3, candidates: leftovers, reason: 'beige' });
    expect(all3.map((c) => c.id)).not.toContain(peach.id); // 3 张里桃最后保留
    expect(all3.map((c) => c.id)).toContain(nulli.id); // 剩 4 弃 3：装备/无中/无懈 弃，桃留
  });
});

// ════════════════════════════════════════════════════════════════════════════
// F6-01 天香致命多点伤害
// ════════════════════════════════════════════════════════════════════════════

describe('天香 AI（F6-01）：致命多点伤害在无已知敌方时也发动自救', () => {
  const fill = (room: Room) => stack(room, [
    ['jink', Suit.Club, 2, CardType.Basic], ['jink', Suit.Club, 3, CardType.Basic], ['jink', Suit.Club, 4, CardType.Basic],
    ['jink', Suit.Club, 5, CardType.Basic], ['jink', Suit.Club, 6, CardType.Basic], ['jink', Suit.Club, 7, CardType.Basic],
  ]);

  it('主公小乔 hp2/2 无公开敌方，仅♥【杀】吃 2 点致命伤害 → 发动，弃♥杀转给非友方 P1，小乔存活 hp2、P1 4→2', async () => {
    const a = table(3, 3550);
    const xq = at(a.players, 0);
    const p1 = at(a.players, 1);
    const p2 = at(a.players, 2);
    landGeneral(xq, 'xiaoqiao'); // hongyan + tianxiang
    xq.role = Role.Lord;
    xq.maxHp = 2;
    xq.setHp(2);
    p1.role = Role.Rebel;
    p2.role = Role.Renegade;
    const heart = give(a.room, xq, 'slash', Suit.Heart, 8);
    xq.agent = new AiAgent();
    p1.agent = silent();
    p2.agent = silent();
    fill(a.room);
    await a.room.damage({ from: p1, to: xq, damage: 2, nature: DamageNature.Normal, chain: false });
    expect(xq.alive).toBe(true);
    expect(xq.hp).toBe(2); // 伤害转出，未掉血
    expect(xq.hand).toHaveLength(0);
    expect(a.room.getCardPlace(heart.id)).toBe('discardPile');
    expect(p1.hp).toBe(2); // 4 → 2
    expect(p2.hp).toBe(4);
    const tx = used(a.notes, 'tianxiang');
    expect(tx.length).toBeGreaterThanOrEqual(1);
    expect(tx[0]!.detail).toMatchObject({ card: heart, target: p1, amount: 2 });
  });

  it('忠臣小乔 hp2/2 无公开敌方（主公是友方），仅♥杀吃 2 点 → 转给非友方未知 P2，不转给友方主公', async () => {
    const a = table(3, 3551);
    const xq = at(a.players, 0);
    const lord = at(a.players, 1);
    const other = at(a.players, 2);
    landGeneral(xq, 'xiaoqiao');
    xq.role = Role.Loyalist;
    lord.role = Role.Lord;
    other.role = Role.Rebel;
    xq.maxHp = 2;
    xq.setHp(2);
    const heart = give(a.room, xq, 'slash', Suit.Heart, 8);
    xq.agent = new AiAgent();
    lord.agent = silent();
    other.agent = silent();
    fill(a.room);
    await a.room.damage({ from: other, to: xq, damage: 2, nature: DamageNature.Normal, chain: false });
    expect(xq.alive).toBe(true);
    expect(xq.hp).toBe(2);
    expect(lord.hp).toBe(4); // 主公满血未动（绝不转给友方）
    expect(other.hp).toBe(2); // 4→2
    const tx = used(a.notes, 'tianxiang');
    expect(tx[0]!.detail).toMatchObject({ card: heart, target: other, amount: 2 });
  });

  it('闪电 3 点同类：忠臣小乔 hp3/3 仅♥闪吃 3 点雷电 → 发动转给非友方，存活 hp3', async () => {
    const a = table(3, 3552);
    const xq = at(a.players, 0);
    const lord = at(a.players, 1);
    const other = at(a.players, 2);
    landGeneral(xq, 'xiaoqiao');
    xq.role = Role.Loyalist;
    lord.role = Role.Lord;
    other.role = Role.Rebel;
    xq.setHp(3);
    const heart = give(a.room, xq, 'jink', Suit.Heart, 2);
    xq.agent = new AiAgent();
    lord.agent = silent();
    other.agent = silent();
    fill(a.room);
    const lightning = a.room.createCard('lightning', Suit.Spade, 1, CardType.Trick);
    await a.room.damage({ to: xq, damage: 3, nature: DamageNature.Thunder, chain: false, card: lightning });
    expect(xq.alive).toBe(true);
    expect(xq.hp).toBe(3);
    expect(lord.hp).toBe(4);
    expect(other.hp).toBe(1); // 4→1
    const tx = used(a.notes, 'tianxiang');
    expect(tx[0]!.detail).toMatchObject({ card: heart, target: other, amount: 3 });
  });

  it('对照：忠臣小乔 hp2/2 仅♥桃吃非致命 1 点 → 仍拒绝，不烧桃（ld 保持保守）', async () => {
    const a = table(3, 3553);
    const xq = at(a.players, 0);
    const lord = at(a.players, 1);
    const other = at(a.players, 2);
    landGeneral(xq, 'xiaoqiao');
    xq.role = Role.Loyalist;
    lord.role = Role.Lord;
    other.role = Role.Rebel;
    xq.maxHp = 2;
    xq.setHp(2);
    const peach = give(a.room, xq, 'peach', Suit.Heart, 8);
    xq.agent = new AiAgent();
    lord.agent = silent();
    other.agent = silent();
    await a.room.damage({ from: other, to: xq, damage: 1, nature: DamageNature.Normal, chain: false });
    expect(used(a.notes, 'tianxiang')).toHaveLength(0);
    expect(xq.hand).toContain(peach);
    expect(xq.hp).toBe(1);
  });
});

// ════════════════════════════════════════════════════════════════════════════
// W fallback 具体牌估值
// ════════════════════════════════════════════════════════════════════════════

describe('W forced fallback 具体牌价值（W）：好施 seed12 只交两基本+过河+决斗，保留青釭/麒麟/无中/无懈', () => {
  it('fallbackCardValue：低值锦囊 40–50 < 高价值武器/防具/坐骑 80–100 < 无中/无懈/桃', () => {
    const room = new Room({ seed: 1, presenter: { onNotify() {} } });
    const me = room.addPlayer(new Player(0, 0, 'AI', 4, new AiAgent()));
    const c = (name: string, type: CardType) => give(room, me, name, Suit.Spade, 5, type);
    const slash = c('slash', CardType.Basic);
    const dismantle = c('dismantlement', CardType.Trick);
    const duel = c('duel', CardType.Trick);
    const kylin = c('KylinBow', CardType.Equip);
    const qinggang = c('QinggangSword', CardType.Equip);
    const crossbow = c('Crossbow', CardType.Equip);
    const eight = c('EightDiagram', CardType.Equip);
    const horse = c('ChiTu', CardType.Equip);
    const ex = c('ex_nihilo', CardType.Trick);
    const nulli = c('nullification', CardType.Trick);
    const peach = c('peach', CardType.Basic);
    expect(fallbackCardValue(slash)).toBeLessThan(fallbackCardValue(dismantle));
    for (const trick of [dismantle, duel]) {
      expect(fallbackCardValue(trick)).toBeGreaterThanOrEqual(40);
      expect(fallbackCardValue(trick)).toBeLessThanOrEqual(50);
    }
    for (const equip of [kylin, qinggang, crossbow, eight, horse]) {
      expect(fallbackCardValue(equip)).toBeGreaterThanOrEqual(80);
      expect(fallbackCardValue(equip)).toBeLessThanOrEqual(100);
    }
    for (const equip of [kylin, qinggang, crossbow, eight, horse]) {
      expect(fallbackCardValue(equip)).toBeGreaterThan(fallbackCardValue(dismantle));
      expect(fallbackCardValue(equip)).toBeGreaterThan(fallbackCardValue(duel));
    }
    expect(fallbackCardValue(ex)).toBeGreaterThan(fallbackCardValue(kylin));
    expect(fallbackCardValue(nulli)).toBeGreaterThan(fallbackCardValue(ex));
    expect(fallbackCardValue(peach)).toBeGreaterThanOrEqual(fallbackCardValue(nulli));
  });

  it('seed12 好施手牌 8 张强制给 4 张：给两杀+过河+决斗；青釭剑/麒麟弓/无中/无懈全留', async () => {
    const room = new Room({ seed: 12, presenter: { onNotify() {} } });
    const me = room.addPlayer(new Player(0, 0, '你', 4, new AiAgent()));
    const s1 = give(room, me, 'slash', Suit.Club, 9);
    const s2 = give(room, me, 'slash', Suit.Club, 11);
    const guohe = give(room, me, 'dismantlement', Suit.Spade, 4, CardType.Trick);
    const juedou = give(room, me, 'duel', Suit.Diamond, 1, CardType.Trick);
    const wuzhong = give(room, me, 'ex_nihilo', Suit.Heart, 9, CardType.Trick);
    const wuxie = give(room, me, 'nullification', Suit.Diamond, 12, CardType.Trick);
    const qinggang = give(room, me, 'QinggangSword', Suit.Spade, 6, CardType.Equip);
    const kylin = give(room, me, 'KylinBow', Suit.Heart, 5, CardType.Equip);
    const all = [s1, s2, guohe, juedou, wuzhong, wuxie, qinggang, kylin];
    const req = { reason: 'haoshi', candidates: all, min: 4, max: 4, purpose: 'give' as const, forced: true };
    // 纯函数（超时托管与取消共用）直接验
    const auto = forcedFallback(req);
    expect(auto.map((c) => c.id).sort((a, b) => a - b)).toEqual([s1.id, s2.id, guohe.id, juedou.id].sort((a, b) => a - b));
    for (const keep of [wuzhong, wuxie, qinggang, kylin]) expect(auto.map((c) => c.id)).not.toContain(keep.id);
    // 真实 HumanAgent 超时路径（短超时）与手动 submit 路径
    const timed = new HumanAgent(5);
    const viaTimeout = await timed.askForCards(me, req);
    expect(viaTimeout?.map((c) => c.id).sort((a, b) => a - b)).toEqual(auto.map((c) => c.id).sort((a, b) => a - b));
    const manual = new HumanAgent(0);
    const p = manual.askForCards(me, req);
    manual.submit(forcedFallback(req));
    expect((await p)?.map((c) => c.id).sort((a, b) => a - b)).toEqual(auto.map((c) => c.id).sort((a, b) => a - b));
  });
});

// ════════════════════════════════════════════════════════════════════════════
// B3 固政 AI / 缔盟成本 / 好施终局
// ════════════════════════════════════════════════════════════════════════════

describe('B3 固政 AI：敌 N1 不发动、友 N1 返还最高价值；价值表不把无中当 4', () => {
  it('askForSkillInvoke(guzheng)：敌方/未知仅 1 张拒绝，友方 1 张可发；能收走其余（count>1）时非友方也发', async () => {
    const a = table(3, 3560);
    const ez = at(a.players, 0);
    const lord = at(a.players, 1);
    const other = at(a.players, 2);
    landGeneral(ez, 'erzhang');
    const agent = new AiAgent();
    ez.role = Role.Rebel;
    lord.role = Role.Lord;
    // 敌方仅 1 张：不发动（否则唯一牌还给敌、自己得 0）
    expect(await agent.askForSkillInvoke(ez, 'guzheng', { target: lord, count: 1 })).toBe(false);
    // 敌方 2 张：还 1 收 1 → 正收益
    expect(await agent.askForSkillInvoke(ez, 'guzheng', { target: lord, count: 2 })).toBe(true);
    // 未知仅 1 张：不发动；2 张：发动
    expect(await agent.askForSkillInvoke(ez, 'guzheng', { target: other, count: 1 })).toBe(false);
    expect(await agent.askForSkillInvoke(ez, 'guzheng', { target: other, count: 2 })).toBe(true);
    // 友方（主公）仅 1 张：可还其最高价值牌
    ez.role = Role.Loyalist;
    expect(await agent.askForSkillInvoke(ez, 'guzheng', { target: lord, count: 1 })).toBe(true);
    // 无目标/0张：不发动
    expect(await agent.askForSkillInvoke(ez, 'guzheng', { target: lord, count: 0 })).toBe(false);
    expect(await agent.askForSkillInvoke(ez, 'guzheng', {})).toBe(false);
  });

  it('askForCardChosen(guzheng)：敌弃杀+无中 → 只还低值杀（无中收走）；友方 → 还无中不还杀；装备对照同理', async () => {
    const a = table(2, 3561);
    const ez = at(a.players, 0);
    const lord = at(a.players, 1);
    landGeneral(ez, 'erzhang');
    ez.role = Role.Rebel;
    lord.role = Role.Lord;
    const slash = give(a.room, lord, 'slash', Suit.Spade, 7);
    const ex = give(a.room, lord, 'ex_nihilo', Suit.Heart, 7, CardType.Trick);
    const crossbow = give(a.room, lord, 'Crossbow', Suit.Club, 1, CardType.Equip);
    const peach = give(a.room, lord, 'peach', Suit.Heart, 8);
    const agent = new AiAgent();
    // 敌方：还最低价值（杀 5 < 装备 8 < 无中 9 < 桃 10）
    const enemyPick = await agent.askForCardChosen(ez, { target: lord, visible: [slash, ex, crossbow, peach], handCount: 0, reason: 'guzheng' });
    expect(enemyPick?.id).toBe(slash.id);
    const enemyEquipCmp = await agent.askForCardChosen(ez, { target: lord, visible: [ex, crossbow], handCount: 0, reason: 'guzheng' });
    expect(enemyEquipCmp?.id).toBe(crossbow.id); // 把装备还敌、无中收走（旧 cardValue 两者同 4 分不出）
    // 友方：还最高价值（桃 > 无中 > 装备 > 杀）
    ez.role = Role.Loyalist;
    const allyPick = await agent.askForCardChosen(ez, { target: lord, visible: [slash, ex, crossbow, peach], handCount: 0, reason: 'guzheng' });
    expect(allyPick?.id).toBe(peach.id);
    const allyNoPeach = await agent.askForCardChosen(ez, { target: lord, visible: [slash, ex, crossbow], handCount: 0, reason: 'guzheng' });
    expect(allyNoPeach?.id).toBe(ex.id); // 无中还友方，不是杀
    const allyEquipCmp = await agent.askForCardChosen(ez, { target: lord, visible: [slash, crossbow], handCount: 0, reason: 'guzheng' });
    expect(allyEquipCmp?.id).toBe(crossbow.id); // 装备 > 杀
  });
});

describe('B3 缔盟 AI 成本复用 activeCostValue/保护集合', () => {
  it('askForDiscard(dimeng)：优先弃低值基本（杀→闪），不烧无中/桃/装备；可付不足返回空', async () => {
    const room = new Room({ seed: 1, presenter: { onNotify() {} } });
    const me = room.addPlayer(new Player(0, 0, 'AI', 4, new AiAgent()));
    const ex = give(room, me, 'ex_nihilo', Suit.Heart, 7, CardType.Trick);
    const peach = give(room, me, 'peach', Suit.Heart, 8);
    const crossbow = give(room, me, 'Crossbow', Suit.Club, 1, CardType.Equip);
    const slash = give(room, me, 'slash', Suit.Club, 3);
    const jink = give(room, me, 'jink', Suit.Diamond, 2);
    const agent = new AiAgent();
    const one = await agent.askForDiscard(me, { count: 1, candidates: [ex, peach, crossbow, jink, slash], reason: 'dimeng' });
    expect(one.map((c) => c.id)).toEqual([slash.id]);
    const two = await agent.askForDiscard(me, { count: 2, candidates: [ex, peach, crossbow, jink, slash], reason: 'dimeng' });
    expect(two.map((c) => c.id).sort()).toEqual([slash.id, jink.id].sort());
    // 只剩桃/无中/装备：一张都不愿意烧 → 返回空（引擎因张数不符取消本次缔盟）
    const none = await agent.askForDiscard(me, { count: 1, candidates: [ex, peach, crossbow], reason: 'dimeng' });
    expect(none).toEqual([]);
  });

  it('真实鲁肃 AI：只有受保护牌（桃/无中/装备）时不选缔盟；有低值基本时真实发动只弃基本、保留桃/无中/装备', async () => {
    const make = (seed: number, lusuCards: 'protected' | 'mixed') => {
      const a = table(4, seed);
      const ls = at(a.players, 0);
      const lord = at(a.players, 1);
      const poor = at(a.players, 2);
      const mid = at(a.players, 3);
      landGeneral(ls, 'lusu');
      ls.role = Role.Rebel;
      lord.role = Role.Lord;
      poor.role = Role.Renegade;
      mid.role = Role.Loyalist;
      // 敌方主公 4 张，非敌方 poor 1 张，差值 3
      for (let i = 0; i < 4; i += 1) give(a.room, lord, 'slash', Suit.Spade, 2 + i);
      give(a.room, poor, 'peach', Suit.Heart, 9);
      const lsHand: Card[] = [];
      if (lusuCards === 'protected') {
        lsHand.push(give(a.room, ls, 'ex_nihilo', Suit.Heart, 7, CardType.Trick));
        lsHand.push(give(a.room, ls, 'peach', Suit.Heart, 8));
        const eq = a.room.createCard('Crossbow', Suit.Club, 1, CardType.Equip);
        ls.equip(eq, EquipSlot.Weapon);
        a.room.setCardMapping(eq.id, ls, 'equip');
        lsHand.push(eq);
      } else {
        lsHand.push(give(a.room, ls, 'ex_nihilo', Suit.Heart, 7, CardType.Trick));
        lsHand.push(give(a.room, ls, 'peach', Suit.Heart, 8));
        lsHand.push(give(a.room, ls, 'slash', Suit.Club, 3));
        lsHand.push(give(a.room, ls, 'jink', Suit.Diamond, 4));
        const eq = a.room.createCard('Crossbow', Suit.Club, 1, CardType.Equip);
        ls.equip(eq, EquipSlot.Weapon);
        a.room.setCardMapping(eq.id, ls, 'equip');
        lsHand.push(eq);
      }
      ls.phase = Phase.Play;
      a.room.currentPlayer = ls;
      ls.agent = new AiAgent();
      lord.agent = silent();
      poor.agent = silent();
      mid.agent = silent();
      return { ...a, ls, lord, poor, lsHand };
    };
    // 只有受保护牌：可付预算 0 → 不选缔盟（即使总牌数 3 够差 3）
    {
      const r = make(3570, 'protected');
      const action = await new AiAgent().askForPlayAction(r.ls, { candidates: [], activeSkills: r.room.activeSkillsOf(r.ls) });
      expect(action === null || !('skill' in action) || action.skill !== 'dimeng').toBe(true);
    }
    // 有 2 张低值基本：预算 2 < 差值 3 → 选不到 pair；构造差 2 才可发
    {
      const r = make(3571, 'mixed');
      // 差额 3 > 可付预算 2：AI 评分不应选缔盟
      const action = await new AiAgent().askForPlayAction(r.ls, { candidates: [], activeSkills: r.room.activeSkillsOf(r.ls) });
      expect(action === null || ('skill' in action && action.skill !== 'dimeng')).toBe(true);
      // 把 poor 手牌加到 2（与主公 4 差 2）→ 预算 2 够付，AI 真实发动只弃杀/闪
      give(r.room, r.poor, 'jink', Suit.Club, 5);
      const options = r.room.activeSkillsOf(r.ls);
      const action2 = await new AiAgent().askForPlayAction(r.ls, { candidates: [], activeSkills: options });
      expect(action2).toEqual({ skill: 'dimeng' });
      await r.room.invokeActiveSkill(r.ls, 'dimeng');
      const inv = used(r.notes, 'dimeng').find((u) => u.detail.phase === 'invoke');
      expect(inv?.detail).toMatchObject({ x: 2 });
      const discarded = ofType<{ player: Player; cards: Card[]; skill?: string }>(r.notes, Notify.CardsDiscarded)
        .filter((d) => d.player === r.ls)
        .flatMap((d) => d.cards.map((c) => c.objectName))
        .sort();
      expect(discarded).toEqual(['jink', 'slash']);
      expect(r.ls.hand.map((c) => c.objectName).sort()).toEqual(['ex_nihilo', 'peach']);
      expect(r.ls.equips.get(EquipSlot.Weapon)?.objectName).toBe('Crossbow'); // 装备未烧
      // 主公 4 张与 poor 2 张确实互换
      expect(r.lord.hand).toHaveLength(2);
      expect(r.poor.hand).toHaveLength(4);
    }
  });
});

describe('B3 好施 PhaseEnd 终局守卫：room.finished 后不给牌/不询问', () => {
  it('DrawNCards 已记 pending，room.finished=true 时 PhaseEnd 不触发固政类给牌也不再询问', async () => {
    const a = table(3, 3575);
    const ls = at(a.players, 0);
    const p1 = at(a.players, 1);
    const p2 = at(a.players, 2);
    landGeneral(ls, 'lusu');
    ls.phase = Phase.Draw;
    ls.agent = scripted({ invoke: (skill) => skill === 'haoshi' }).agent;
    p1.agent = silent();
    p2.agent = silent();
    // 真实 DrawNCards 事件：好施同意 → pending=true、摸牌数 +2
    const draw = { player: ls, n: 2, drawPhase: true };
    await a.room.trigger(Event.DrawNCards, draw, ls);
    expect(draw.n).toBe(4);
    expect(used(a.notes, 'haoshi')).toHaveLength(1);
    // 给 ls 足够手牌（>5）以具备给牌条件；但局面已结束
    for (let i = 0; i < 6; i += 1) give(a.room, ls, 'slash', Suit.Club, 2 + i);
    for (let i = 0; i < 3; i += 1) give(a.room, p1, 'jink', Suit.Heart, 2 + i);
    a.room.finished = true;
    const before = ls.hand.length;
    await a.room.trigger(Event.PhaseEnd, undefined, ls);
    expect(used(a.notes, 'haoshi')).toHaveLength(1); // 只有 draw 行，无 give
    expect(ls.hand).toHaveLength(before);
    expect(p1.hand).toHaveLength(3);
    expect(ofType(a.notes, Notify.CardsObtained).filter((p) => (p as { skill?: string }).skill === 'haoshi')).toHaveLength(0);
    // 对照：未终局时同样的 PhaseEnd 会真实给牌
    const b = table(3, 3576);
    const ls2 = at(b.players, 0);
    const q1 = at(b.players, 1);
    landGeneral(ls2, 'lusu');
    ls2.phase = Phase.Draw;
    ls2.agent = scripted({ invoke: (skill) => skill === 'haoshi', cards: (req) => req.candidates.slice(0, req.min) }).agent;
    q1.agent = scripted({}).agent;
    // 第三名玩家保持 AI/silent
    landGeneral(at(b.players, 2), 'machao');
    for (let i = 0; i < 6; i += 1) give(b.room, ls2, 'slash', Suit.Club, 2 + i);
    for (let i = 0; i < 3; i += 1) give(b.room, q1, 'jink', Suit.Heart, 2 + i);
    await b.room.trigger(Event.DrawNCards, { player: ls2, n: 2, drawPhase: true }, ls2);
    await b.room.trigger(Event.PhaseEnd, undefined, ls2);
    expect(used(b.notes, 'haoshi').map((u) => u.detail.phase)).toEqual(['draw', 'give']);
    expect(ls2.hand).toHaveLength(3); // 6 张给一半 3
  });
});
