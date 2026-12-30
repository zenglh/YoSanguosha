import { describe, expect, it } from 'vitest';
import { AiAgent } from '../src/ai/ai-agent';
import { Notify, Player, Room, assignRoles, buildStandardDeck, landGeneral, selectGenerals } from '../src/engine';
import type { Card } from '../src/engine';
import { formatLog, logEntries } from '../src/shared/log';

/**
 * M2 批次 8 全 AI 强制上阵 + 自然随机对局冒烟：
 * 周泰/徐晃/庞统/卧龙诸葛亮/诸葛亮 在真实 AiAgent 下完整跑完身份局——收敛、无抛错、无回合上限；
 * 五条技能与连环传导都真实发生（SkillUsed / CardUsed 转化 / 判定 / 横置传导）。
 */

interface Stats {
  games: number;
  finished: number;
  errors: string[];
  turns: number[];
  guanxing: number;
  buquReveal: number;
  buquAlive: number;
  duanliang: number;
  duanliangJudge: number;
  lianhuanUse: number;
  lianhuanRecast: number;
  huoji: number;
  huojiDamage: number;
  chainReset: number;
  logs: string[];
}

const empty = (): Stats => ({
  games: 0, finished: 0, errors: [], turns: [],
  guanxing: 0, buquReveal: 0, buquAlive: 0, duanliang: 0, duanliangJudge: 0,
  lianhuanUse: 0, lianhuanRecast: 0, huoji: 0, huojiDamage: 0, chainReset: 0, logs: [],
});

async function runGame(s: Stats, seed: number, count: number, generals: readonly string[] | 'random', lordSeat?: number): Promise<void> {
  s.games += 1;
  try {
    const notes: Array<{ type: string; payload: unknown }> = [];
    const room = new Room({ seed, presenter: { onNotify: (type, payload) => void notes.push({ type, payload }) }, turnLimit: 1800 });
    const players: Player[] = [];
    for (let i = 0; i < count; i += 1) players.push(room.addPlayer(new Player(i, i, `P${i}`, 4, new AiAgent())));
    room.setDrawPile(buildStandardDeck(room, 108));
    assignRoles(room, players, lordSeat ?? (seed % count));
    if (generals === 'random') await selectGenerals(room, players);
    else for (let i = 0; i < count; i += 1) landGeneral(players[i]!, generals[i] ?? 'zhoutai');
    for (const p of players) await room.drawCards(p, 4);
    await room.start();
    if (room.finished) s.finished += 1;
    s.turns.push(room.turnCount);
    for (const n of notes) {
      const p = (n.payload ?? {}) as {
        player?: Player; skill?: string; detail?: Record<string, unknown>; card?: Card;
        reason?: string | number; to?: Player; nature?: string;
      };
      if (n.type === Notify.SkillUsed && p.skill === 'guanxing') s.guanxing += 1;
      if (n.type === Notify.SkillUsed && p.skill === 'buqu') {
        if (p.detail?.phase === 'reveal') s.buquReveal += 1;
        if (p.detail?.phase === 'alive') s.buquAlive += 1;
      }
      if (n.type === Notify.CardUsed && p.card?.viewAsSkill === 'duanliang') s.duanliang += 1;
      if (n.type === Notify.CardUsed && p.card?.viewAsSkill === 'lianhuan') s.lianhuanUse += 1;
      if (n.type === Notify.CardUsed && p.card?.viewAsSkill === 'huoji') s.huoji += 1;
      if (n.type === Notify.CardsDiscarded && p.skill === 'lianhuan' && p.reason === 0x04) s.lianhuanRecast += 1;
      if (n.type === Notify.JudgeFinished && p.reason === 'supply_shortage') s.duanliangJudge += 1;
      if (n.type === Notify.Chained && p.reason === 'chain') s.chainReset += 1;
      if (n.type === Notify.DamageTaken && p.nature === 'fire' && p.card?.objectName === 'fire_attack') s.huojiDamage += 1;
    }
    const log = formatLog(notes.flatMap((n) => logEntries(n.type as Notify, n.payload)));
    s.logs.push(log);
  } catch (e) {
    s.errors.push(`seed=${seed} count=${count} gens=${generals === 'random' ? 'random' : generals.join(',')}: ${String(e)}`);
  }
}

const NO_LEAK = /\b(buqu|guanxing|duanliang|lianhuan|huoji|iron_chain|supply_shortage|fire_attack|undefined|NaN|null)\b/;

describe('批次 8 全 AI 强制上阵与自然对局', () => {
  it('五条技能真实生效、全 AI 对局收敛无死锁、日志无英文 key/undefined/NaN', async () => {
    const s = empty();
    // A. 五将同场：周泰/徐晃/庞统/卧龙/诸葛亮
    for (let k = 0; k < 20; k += 1) {
      await runGame(s, 3101 + k * 7, 5, ['zhoutai', 'xuhuang', 'pangtong', 'wolong', 'zhugeliang'], (k + 1) % 5);
    }
    // B. 8 人局含五将 + 龙套，更多距离/判定/传导机会
    for (let k = 0; k < 8; k += 1) {
      await runGame(s, 3301 + k * 11, 8, ['zhoutai', 'xuhuang', 'pangtong', 'wolong', 'zhugeliang', 'machao', 'diaochan', 'guanyu'], (k + 3) % 8);
    }
    // C. 自然随机 5/8/2 人身份局（全 AI 真实选将，含批8五将随机出现）
    let seed = 3400;
    for (let k = 0; k < 8; k += 1) { seed += 37; await runGame(s, seed, 5, 'random'); }
    for (let k = 0; k < 6; k += 1) { seed += 41; await runGame(s, seed, 8, 'random'); }
    for (let k = 0; k < 8; k += 1) { seed += 43; await runGame(s, seed, 2, 'random'); }

    console.log('BATCH8 FULLAI STATS', JSON.stringify({
      games: s.games, finished: s.finished, errors: s.errors.slice(0, 3), maxTurns: Math.max(...s.turns), minTurns: Math.min(...s.turns),
      guanxing: s.guanxing, buquReveal: s.buquReveal, buquAlive: s.buquAlive, duanliang: s.duanliang, duanliangJudge: s.duanliangJudge,
      lianhuanUse: s.lianhuanUse, lianhuanRecast: s.lianhuanRecast, huoji: s.huoji, huojiDamage: s.huojiDamage, chainReset: s.chainReset,
    }));
    expect(s.errors).toEqual([]);
    expect(s.games).toBe(s.finished);
    expect(Math.max(...s.turns)).toBeLessThan(1800);
    // 五条技能都在真实对局里实际发动过（不是只被询问）
    expect(s.guanxing).toBeGreaterThan(0);
    expect(s.buquReveal).toBeGreaterThan(0);
    expect(s.duanliang).toBeGreaterThan(0);
    expect(s.lianhuanUse + s.lianhuanRecast).toBeGreaterThan(0);
    expect(s.huoji).toBeGreaterThan(0);
    // 转化/判定/传导日志均为中文，不泄英文 key
    for (const log of s.logs) {
      expect(log).not.toMatch(NO_LEAK);
      expect(log).not.toContain('[object Object]');
    }
  }, 60000);
});
