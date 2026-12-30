import { describe, expect, it } from 'vitest';
import { AiAgent } from '../src/ai/ai-agent';
import {
  CardType,
  DamageNature,
  EquipSlot,
  Notify,
  Phase,
  Player,
  Role,
  Room,
  Suit,
  grantGeneralSkills,
  grantLordSkill,
  landGeneral,
  playPhases,
  assignRoles,
  buildStandardDeck,
} from '../src/engine';
import type { Card } from '../src/engine';
import { obtainCard } from '../src/engine/card-moves';
import { forcedFallback, ScriptedAgent as HumanAgent } from './support/scripted-agent';
import { formatLog, logEntries } from '../src/shared/log';
import { askText } from './support/legacy-prompt-adapter';
import { give, ofType, scripted, silent, skillOnce, table, used, wear } from './m2-batch6-helpers';

/**
 * phase34 复验退回修复（G4/G1/G3/G4-02/F6-01/W/B3）回归。
 * 全部真实 Room/Player/事件/AiAgent/HumanAgent/日志格式化；不 mock 引擎。
 */

const slashCard = (room: Room) => room.createCard('slash', Suit.Spade, 7, CardType.Basic);

// ── 1. 断肠 Death 座位依赖（G4 重要）────────────────────────────────────────

describe('断肠死结算顺序（G4）：同一次 Death 第一轮即清杀手技能，不随座位改变', () => {
  /** 曹丕亲自杀死蔡文姬（蔡 1 血带 ♥桃+♦闪）。caopiSeat 决定谁排在前面。 */
  const duel = async (caopiSeat: 0 | 1, kind: 'scripted' | 'ai', seed: number) => {
    const a = table(2, seed);
    const cp = at(a.players, caopiSeat);
    const cw = at(a.players, 1 - caopiSeat);
    landGeneral(cp, 'caopi'); // xingshang + fangzhu
    landGeneral(cw, 'caiwenji'); // beige + duanchang
    cp.role = Role.Lord;
    cw.role = Role.Rebel;
    cp.kingdom = 'wei';
    cw.setHp(1);
    const asked: string[] = [];
    if (kind === 'scripted') {
      cp.agent = scripted({
        invoke: (skill) => {
          asked.push(skill);
          return skill === 'xingshang';
        },
      }).agent;
    } else {
      cp.agent = new AiAgent();
    }
    cw.agent = silent();
    const peach = give(a.room, cw, 'peach', Suit.Heart, 13);
    const jink = give(a.room, cw, 'jink', Suit.Diamond, 2);
    a.room.setDrawPile([a.room.createCard('slash', Suit.Club, 2, CardType.Basic), a.room.createCard('slash', Suit.Club, 3, CardType.Basic), a.room.createCard('slash', Suit.Club, 4, CardType.Basic), a.room.createCard('slash', Suit.Club, 5, CardType.Basic)]);
    await a.room.damage({ from: cp, to: cw, damage: 1, nature: DamageNature.Normal, chain: false, card: slashCard(a.room) });
    return { ...a, cp, cw, peach, jink, asked };
  };

  for (const kind of ['scripted', 'ai'] as const) {
    for (const seat of [0, 1] as const) {
      it(`曹丕座${seat}（${kind}）：先断肠清空曹丕技能，行殇不再询问/生效，死者牌进弃牌堆`, async () => {
        const r = await duel(seat, kind, 3401 + seat);
        expect(r.cw.alive).toBe(false);
        expect(r.cp.alive).toBe(true);
        expect(r.asked).toEqual([]); // 技能已被清，行殇连询问都不该发生
        expect(r.cp.skills).toEqual([]);
        expect(r.cp.hasSkill('xingshang')).toBe(false);
        expect(r.cp.hasSkill('fangzhu')).toBe(false);
        expect(used(r.notes, 'xingshang')).toHaveLength(0);
        const dc = used(r.notes, 'duanchang');
        expect(dc).toHaveLength(1);
        expect((dc[0]!.detail.lostSkills as string[]).sort()).toEqual(['fangzhu', 'xingshang']);
        expect(r.cp.hand).toHaveLength(0);
        expect(r.room.getCardPlace(r.peach.id)).toBe('discardPile');
        expect(r.room.getCardPlace(r.jink.id)).toBe('discardPile');
        // 断肠一行出现在行殇本可出现的位置之前；通知序列里不存在 xingshang SkillUsed
        const skillSeq = used(r.notes, 'duanchang').length + used(r.notes, 'xingshang').length;
        expect(skillSeq).toBe(1);
      });
    }
  }

  it('被杀手已阵亡：断肠在首个 Death 轮次仍清空其技能（两向座位一致）', async () => {
    for (const cwSeat of [0, 1] as const) {
      const a = table(2, 3410 + cwSeat);
      const cw = at(a.players, cwSeat);
      const deadKiller = at(a.players, 1 - cwSeat);
      landGeneral(cw, 'caiwenji');
      grantGeneralSkills(deadKiller, ['mashu', 'tieqi']);
      deadKiller.alive = false;
      cw.agent = silent();
      await a.room.killPlayer(cw, { from: deadKiller, to: cw, damage: 1, nature: DamageNature.Normal, chain: false });
      expect(deadKiller.skills).toEqual([]);
      expect(used(a.notes, 'duanchang')).toHaveLength(1);
    }
  });

  it('旁观曹丕仍正常行殇：杀死蔡文姬的是孙权，曹丕不丢技能并拿到死者全部牌', async () => {
    const a = table(3, 3420);
    const cw = at(a.players, 0);
    const cp = at(a.players, 1);
    const killer = at(a.players, 2);
    landGeneral(cw, 'caiwenji');
    landGeneral(cp, 'caopi');
    landGeneral(killer, 'sunquan');
    grantGeneralSkills(killer, ['mashu', 'tieqi']);
    cp.agent = scripted({ invoke: (skill) => skill === 'xingshang' }).agent;
    killer.agent = silent();
    cw.agent = silent();
    cw.setHp(1);
    const peach = give(a.room, cw, 'peach', Suit.Heart, 13);
    const armor = wear(a.room, cw, 'EightDiagram', EquipSlot.Armor, Suit.Spade, 2);
    await a.room.damage({ from: killer, to: cw, damage: 1, nature: DamageNature.Normal, chain: false, card: slashCard(a.room) });
    expect(cw.alive).toBe(false);
    expect(killer.skills).toEqual([]); // 断肠只清杀手
    expect(cp.skills.map((s) => s.name).sort()).toEqual(['fangzhu', 'xingshang']);
    expect(cp.hand.map((c) => c.id).sort()).toEqual([peach.id, armor.id].sort());
    expect(used(a.notes, 'xingshang')).toHaveLength(1);
    expect(used(a.notes, 'duanchang')).toHaveLength(1);
  });

  it('被桃救回不触发断肠；同局第二次真死才清空杀手', async () => {
    const a = table(3, 3425);
    const cw = at(a.players, 0);
    const killer = at(a.players, 1);
    const saver = at(a.players, 2);
    landGeneral(cw, 'caiwenji');
    grantGeneralSkills(killer, ['mashu', 'tieqi']);
    const peach = give(a.room, saver, 'peach', Suit.Heart, 3);
    cw.setHp(1);
    cw.agent = silent();
    saver.agent = scripted({ card: (req) => (req.pattern === 'peach' ? (req.candidates.find((c) => c.id === peach.id) ?? null) : null) }).agent;
    killer.agent = silent();
    await a.room.damage({ from: killer, to: cw, damage: 1, nature: DamageNature.Normal, chain: false, card: slashCard(a.room) });
    expect(cw.alive).toBe(true);
    expect(cw.hp).toBe(1);
    expect(killer.skills.map((s) => s.name).sort()).toEqual(['mashu', 'tieqi']);
    expect(used(a.notes, 'duanchang')).toHaveLength(0);

    // 第二次真死（无人有桃）
    await a.room.damage({ from: killer, to: cw, damage: 1, nature: DamageNature.Normal, chain: false, card: slashCard(a.room) });
    expect(cw.alive).toBe(false);
    expect(killer.skills).toEqual([]);
    expect(used(a.notes, 'duanchang')).toHaveLength(1);
  });

  it('魏延杀蔡：断肠当次先清狂骨，同一伤害来源的狂骨不再回复', async () => {
    // 对照：杀未死的普通目标，狂骨回血触发
    for (const killCai of [false, true]) {
      const a = table(2, killCai ? 3431 : 3430);
      const wy = at(a.players, 0);
      const victim = at(a.players, 1);
      grantGeneralSkills(wy, ['kuanggu']);
      if (killCai) landGeneral(victim, 'caiwenji');
      wy.setHp(2);
      victim.setHp(killCai ? 1 : 4);
      wy.agent = silent();
      victim.agent = silent();
      await a.room.damage({ from: wy, to: victim, damage: 1, nature: DamageNature.Normal, chain: false, card: slashCard(a.room) });
      if (killCai) {
        expect(victim.alive).toBe(false);
        expect(wy.skills).toEqual([]);
        expect(wy.hp).toBe(2);
        expect(used(a.notes, 'kuanggu')).toHaveLength(0);
      } else {
        expect(victim.alive).toBe(true);
        expect(wy.hp).toBe(3);
        expect(used(a.notes, 'kuanggu').length).toBeGreaterThan(0);
      }
    }
  });

  it('击杀奖惩保留：忠臣杀反贼蔡后仍摸三张', async () => {
    const a = table(4, 3440);
    const killer = at(a.players, 0);
    const cw = at(a.players, 1);
    const lord = at(a.players, 2);
    const otherRebel = at(a.players, 3);
    killer.role = Role.Loyalist;
    cw.role = Role.Rebel;
    lord.role = Role.Lord;
    otherRebel.role = Role.Rebel;
    landGeneral(cw, 'caiwenji');
    grantGeneralSkills(killer, ['mashu', 'tieqi']);
    cw.setHp(1);
    for (const p of a.players) p.agent = silent();
    a.room.setDrawPile(Array.from({ length: 12 }, (_, i) => a.room.createCard('slash', Suit.Club, ((i % 9) + 2) as number, CardType.Basic)));
    await a.room.damage({ from: killer, to: cw, damage: 1, nature: DamageNature.Normal, chain: false, card: slashCard(a.room) });
    expect(cw.alive).toBe(false);
    expect(killer.skills).toEqual([]);
    expect(killer.hand).toHaveLength(3);
    expect(a.room.finished).toBe(false);
  });
});

// ── 7 附带：悲歌 0 点【杀】伤害不触发 ───────────────────────────────────────

describe('悲歌 0 点【杀】伤害守卫', () => {
  it('damage=0：不邀请、不弃成本、不判定', async () => {
    const a = table(3, 3450);
    const cw = at(a.players, 0);
    const victim = at(a.players, 1);
    const source = at(a.players, 2);
    landGeneral(cw, 'caiwenji');
    const cost = give(a.room, cw, 'slash', Suit.Club, 3);
    const invoked: string[] = [];
    cw.agent = scripted({ invoke: (skill) => { invoked.push(skill); return true; } }).agent;
    victim.agent = silent();
    source.agent = silent();
    await a.room.damage({ from: source, to: victim, damage: 0, nature: DamageNature.Normal, chain: false, card: slashCard(a.room) });
    expect(invoked).not.toContain('beige');
    expect(used(a.notes, 'beige')).toHaveLength(0);
    expect(cw.hand).toContain(cost);
    expect(ofType(a.notes, Notify.JudgeFinished)).toHaveLength(0);
  });
});

// helper reused by multiple describe blocks
function at<T>(ps: readonly T[], i: number): T {
  const p = ps[i];
  if (p === undefined) throw new Error(`no player ${i}`);
  return p;
}

void obtainCard;
void playPhases;
void Phase;
void grantLordSkill;
void forcedFallback;
void HumanAgent;
void logEntries;
void askText;
void scripted;
void skillOnce;
void used;
void Room;
void Player;

// ── 4. G1-04 日志：巧变移实体闪电不误标「闪电传递」；单目标去「各」───────────

describe('G1-04 巧变/闪电移动日志与单目标措辞', () => {
  const lightning = (room: Room) => room.createCard('lightning', Suit.Spade, 1, CardType.Trick);

  it('张郃巧变把实体【闪电】从 P1 判定区移到 P2：DelayedTrickMoved 负载带 reason=qiaobian，日志写「（巧变）」不写「闪电传递」', async () => {
    const a = table(3, 3601);
    const zh = at(a.players, 0);
    const p1 = at(a.players, 1);
    const p2 = at(a.players, 2);
    landGeneral(zh, 'zhanghe');
    give(a.room, zh, 'slash', Suit.Club, 3);
    const card = give(a.room, p1, 'lightning', Suit.Spade, 1, CardType.Trick, 'delayedTrick' as never);
    p1.agent = silent();
    p2.agent = silent();
    zh.agent = scripted({
      invoke: (skill) => skill === 'qiaobian',
      cards: (req) => (req.reason === 'qiaobian' ? [req.candidates[0]!] : req.candidates.slice(0, req.min)),
      pick: (cands, reason) => {
        if (reason === 'qiaobian-source') return cands.includes(p1) ? p1 : null;
        if (reason === 'qiaobian-target') return cands.includes(p2) ? p2 : null;
        return null;
      },
      chosen: (req) => req.visible[0] ?? null,
    }).agent;
    await playPhases(a.room, zh, [Phase.Play]);
    const moved = ofType<{ card: Card; from: Player; to: Player; reason?: string }>(a.notes, Notify.DelayedTrickMoved);
    expect(moved).toHaveLength(1);
    expect(moved[0]).toMatchObject({ card, from: p1, to: p2, reason: 'qiaobian' });
    const line = logEntries(Notify.DelayedTrickMoved, moved[0])[0]!.text;
    expect(line).toContain('【闪电】♠A');
    expect(line).toContain('（巧变）');
    expect(line).not.toContain('闪电传递');
    const all = formatLog(a.notes.flatMap((n) => logEntries(n.type, n.payload)));
    expect(all).toContain('（巧变）');
    expect(all).not.toContain('闪电传递');
  });

  it('按原因渲染：自然闪电传递 reason=lightning 写「（闪电传递）」，巧变移闪电写「（巧变）」；旧负载缺 reason 时按牌名兼容', () => {
    const a = table(3, 3602);
    const p1 = at(a.players, 1);
    const p2 = at(a.players, 2);
    const card = lightning(a.room);
    const natural = logEntries(Notify.DelayedTrickMoved, { card, from: p1, to: p2, reason: 'lightning' })[0]!.text;
    expect(natural).toContain('（闪电传递）');
    expect(natural).not.toContain('（巧变）');
    const qb = logEntries(Notify.DelayedTrickMoved, { card, from: p1, to: p2, reason: 'qiaobian' })[0]!.text;
    expect(qb).toContain('（巧变）');
    expect(qb).not.toContain('闪电传递');
    const legacy = logEntries(Notify.DelayedTrickMoved, { card, from: p1, to: p2 })[0]!.text;
    expect(legacy).toContain('（闪电传递）');
    const other = a.room.createCard('indulgence', Suit.Spade, 6, CardType.Trick);
    expect(logEntries(Notify.DelayedTrickMoved, { card: other, from: p1, to: p2, reason: 'qiaobian' })[0]!.text).toContain('（巧变）');
  });

  it('巧变跳摸牌单目标文案去「各」：1 名目标写「从 P 手里随机抽取一张手牌」，2 名仍「各随机抽取一张手牌」', () => {
    const a = table(3, 3603);
    const zh = at(a.players, 0);
    const p1 = at(a.players, 1);
    const p2 = at(a.players, 2);
    const card = a.room.createCard('slash', Suit.Club, 3, CardType.Basic);
    const single = logEntries(Notify.SkillUsed, {
      player: zh, skill: 'qiaobian',
      detail: { phase: 'result', skipped: Phase.Draw, card, targets: [{ target: p1, handBefore: 3, handAfter: 2 }] },
    })[0]!.text;
    expect(single).toContain(`从 ${p1.name} 手里随机抽取一张手牌`);
    expect(single).not.toContain('手里各随机抽取');
    const multi = logEntries(Notify.SkillUsed, {
      player: zh, skill: 'qiaobian',
      detail: { phase: 'result', skipped: Phase.Draw, card, targets: [{ target: p1, handBefore: 3, handAfter: 2 }, { target: p2, handBefore: 4, handAfter: 3 }] },
    })[0]!.text;
    expect(multi).toContain(`从 ${p1.name}、${p2.name} 手里各随机抽取一张手牌`);
  });
});

// ── 5. G3-01 黄天明牌：给方/受赠者/第三方三视角 + 全 AI 默认日志 ─────────────

describe('G3-01 黄天明牌公开：真实引擎三视角与全 AI 默认日志均含牌名', () => {
  it('真实引擎：吕布交【闪】♥10给张角，给方/受赠者/第三方/无 human 默认视图全部写出手牌【闪】♥10', async () => {
    const a = table(3, 3610);
    const zj = at(a.players, 0);
    const giver = at(a.players, 1);
    const third = at(a.players, 2);
    zj.role = Role.Lord;
    zj.kingdom = 'qun';
    giver.kingdom = 'qun';
    third.kingdom = 'shu';
    landGeneral(zj, 'zhangjiao');
    landGeneral(giver, 'lvbu');
    grantLordSkill(zj, 'huangtian');
    const jink = give(a.room, giver, 'jink', Suit.Heart, 10);
    giver.phase = Phase.Play;
    giver.agent = scripted({ cards: (req) => (req.reason === 'huangtian' ? [jink] : req.candidates.slice(0, req.min)) }).agent;
    third.agent = silent();
    await a.room.invokeActiveSkill(giver, 'huangtian');
    expect(zj.hand.map((c) => c.id)).toContain(jink.id);
    const obtained = ofType<{ player: Player; cards: Card[]; from?: Player; skill?: string }>(a.notes, Notify.CardsObtained)
      .find((p) => p.skill === 'huangtian');
    expect(obtained?.player).toBe(zj);
    expect(obtained?.from).toBe(giver);
    const views = [
      logEntries(Notify.CardsObtained, obtained, { human: giver })[0]!.text,
      logEntries(Notify.CardsObtained, obtained, { human: zj })[0]!.text,
      logEntries(Notify.CardsObtained, obtained, { human: third })[0]!.text,
      logEntries(Notify.CardsObtained, obtained)[0]!.text,
    ];
    for (const line of views) {
      expect(line).toContain('发动【黄天】');
      expect(line).toContain('【闪】♥10');
      expect(line).not.toContain('一张手牌');
    }
    expect(new Set(views).size).toBe(1);
    expect(views[0]).toContain(`${giver.name} 发动【黄天】，将手牌【闪】♥10 交给了 ${zj.name}`);
  });

  it('全 AI 默认日志：张角主公+全群阵容真实对局中每次黄天交牌都写出具体牌名，绝不出现「一张手牌」', async () => {
    let gives = 0;
    const badLines: string[] = [];
    const errors: string[] = [];
    for (let k = 0; k < 10; k += 1) {
      const seed = 1301 + k * 11;
      const notes: Array<{ type: Notify; payload: unknown }> = [];
      try {
        const room = new Room({ seed, presenter: { onNotify: (type, payload) => void notes.push({ type, payload }) }, turnLimit: 1800 });
        const players: Player[] = [];
        for (let i = 0; i < 5; i += 1) players.push(room.addPlayer(new Player(i, i, i === 0 ? 'P0' : `P${i}`, 4, new AiAgent())));
        room.setDrawPile(buildStandardDeck(room, 108));
        assignRoles(room, players, 0);
        const gens = ['zhangjiao', 'lvbu', 'diaochan', 'huatuo', 'jiaxu'];
        for (let i = 0; i < 5; i += 1) landGeneral(players[i]!, gens[i]!);
        for (const p of players) await room.drawCards(p, 4);
        await room.start();
        expect(room.finished, `seed ${seed}`).toBe(true);
        for (const n of notes) {
          if (n.type !== Notify.CardsObtained) continue;
          const p = n.payload as { skill?: string; cards?: Card[] };
          if (p.skill !== 'huangtian') continue;
          gives += 1;
          const line = logEntries(n.type, n.payload)[0]!.text;
          const cards = p.cards ?? [];
          const hasAllNames = cards.length > 0 && cards.every((c) => {
            const label = c.objectName === 'jink' ? '闪' : c.objectName === 'lightning' ? '闪电' : c.objectName;
            return line.includes(`【${label}】`);
          });
          if (!line.includes('发动【黄天】') || !line.includes('将手牌【') || line.includes('一张手牌') || !hasAllNames) badLines.push(line);
        }
      } catch (e) {
        errors.push(`seed=${seed}: ${String(e)}`);
      }
    }
    console.log('HUANGTIAN FULLAI G3-01', JSON.stringify({ gives, badLines: badLines.slice(0, 3), errors: errors.slice(0, 2) }));
    expect(errors).toEqual([]);
    expect(gives).toBeGreaterThan(0);
    expect(badLines).toEqual([]);
  }, 60000);
});
