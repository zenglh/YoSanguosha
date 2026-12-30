import { describe, expect, it } from 'vitest';
import { AiAgent } from '../src/ai/ai-agent';
import {
  Notify, Player, Room, assignRoles, buildStandardDeck, landGeneral, selectGenerals,
} from '../src/engine';
import type { Card } from '../src/engine';
import { formatLog, logEntries } from '../src/shared/log';

/**
 * M2 批次 6 全 AI 强制上阵 + 自然随机对局冒烟：
 * - 新将（荀彧/祝融/太史慈/大乔/小乔/鲁肃/张昭＆张纭/吕布/貂蝉/贾诩）在真实 AiAgent 下强制上阵：
 *   收敛、无抛错、无超时/回合上限、真实触发各自技能；日志无英文 key / undefined / NaN。
 * - 自然随机 5/8 人身份局（全 AI）同样收敛且日志无泄露。
 */

interface Stats {
  games: number; finished: number; errors: string[]; turns: number[];
  used: Record<string, number>;
  asked: Record<string, number>;
  pindian: Record<string, number>;
  damagedTaken: number;
  log: string[];
}

const empty = (): Stats => ({ games: 0, finished: 0, errors: [], turns: [], used: {}, asked: {}, pindian: {}, damagedTaken: 0, log: [] });
const bump = (o: Record<string, number>, k: string): void => { o[k] = (o[k] ?? 0) + 1; };

const NEW_SKILLS = ['quhu', 'lieren', 'tianyi', 'liuli', 'tianxiang', 'haoshi', 'dimeng', 'guzheng', 'wushuang', 'lijian', 'luanwu'] as const;

async function runGame(s: Stats, seed: number, count: number, generals: readonly string[] | 'random'): Promise<void> {
  s.games += 1;
  try {
    const notes: Array<{ type: string; payload: unknown }> = [];
    const room = new Room({ seed, presenter: { onNotify: (type, payload) => void notes.push({ type, payload }) }, turnLimit: 1800 });
    const players: Player[] = [];
    for (let i = 0; i < count; i += 1) players.push(room.addPlayer(new Player(i, i, i === 0 ? 'P0' : `P${i}`, 4, new AiAgent())));
    room.setDrawPile(buildStandardDeck(room, 108));
    assignRoles(room, players, seed % count);
    if (generals === 'random') {
      // 真实选将流程（rng 确定性）：主公先选 5 候选，其余 4 候选
      await selectGenerals(room, players);
    } else {
      for (let i = 0; i < count; i += 1) landGeneral(players[i]!, generals[i] ?? 'zhanghe');
    }
    for (const p of players) await room.drawCards(p, 4);
    await room.start();
    if (room.finished) s.finished += 1;
    s.turns.push(room.turnCount);
    for (const n of notes) {
      const p = (n.payload ?? {}) as { player?: Player; skill?: string; card?: Card; viewAsSkill?: string; detail?: Record<string, unknown> };
      if (n.type === Notify.SkillUsed && typeof p.skill === 'string') bump(s.used, p.skill);
      if (n.type === Notify.SkillInvokeAsked && typeof p.skill === 'string') bump(s.asked, p.skill);
      if (n.type === Notify.Pindian && typeof p.skill === 'string') bump(s.pindian, p.skill);
      if (n.type === Notify.DamageTaken) s.damagedTaken += 1;
    }
    const log = formatLog(notes.flatMap((n) => logEntries(n.type as Notify, n.payload)));
    s.log.push(log);
  } catch (e) {
    s.errors.push(`seed=${seed} count=${count} gens=${generals === 'random' ? 'random' : generals.join(',')}: ${String(e)}`);
  }
}

const NO_LEAK = /\b(quhu|lieren|tianyi|liuli|tianxiang|haoshi|dimeng|guzheng|wushuang|lijian|luanwu|pindian|undefined|NaN|null)\b/;

describe('批次 6 全 AI 强制上阵与自然对局', () => {
  it('新将强制上阵（5/8 人，多种子）：收敛、无错误、11 条技能真实触发、日志无英文 key', async () => {
    const s = empty();
    const lineups: Array<[number, string[]]> = [
      [5, ['xunyu', 'zhurong', 'taishici', 'daqiao', 'xiaoqiao']],
      [5, ['lusu', 'erzhang', 'lvbu', 'diaochan', 'jiaxu']],
      [8, ['xunyu', 'zhurong', 'taishici', 'daqiao', 'xiaoqiao', 'lusu', 'erzhang', 'lvbu']],
      [8, ['diaochan', 'jiaxu', 'zhurong', 'taishici', 'daqiao', 'xiaoqiao', 'lusu', 'erzhang']],
      [8, ['jiaxu', 'lusu', 'xunyu', 'lvbu', 'diaochan', 'erzhang', 'daqiao', 'taishici']],
    ];
    let seed = 9000;
    for (const [count, gens] of lineups) {
      for (let k = 0; k < 6; k += 1) { seed += 17; await runGame(s, seed, count, gens); }
    }
    // 自然随机 5/8 人身份局：全 AI 真实选将 + 对局
    for (let k = 0; k < 12; k += 1) { seed += 23; await runGame(s, 7000 + seed, 5, 'random'); }
    for (let k = 0; k < 8; k += 1) { seed += 29; await runGame(s, 8000 + seed, 8, 'random'); }
    // 自然 1v1（2 人）含新将时无死锁
    for (let k = 0; k < 10; k += 1) { seed += 31; await runGame(s, 6000 + seed, 2, 'random'); }
    console.log('BATCH6 FULLAI STATS', JSON.stringify({ games: s.games, finished: s.finished, errors: s.errors.slice(0, 3), maxTurns: Math.max(...s.turns), minTurns: Math.min(...s.turns), used: s.used, asked: s.asked, pindian: s.pindian }));
    expect(s.errors).toEqual([]);
    expect(s.games).toBe(60);
    expect(s.finished).toBe(s.games);
    // 新技能全部在真实 AI 对局中至少触发一次（被询问或生效均算真实出现；生效以 SkillUsed/Pindian 计）
    for (const skill of NEW_SKILLS) {
      const seen = (s.used[skill] ?? 0) + (s.asked[skill] ?? 0) + (s.pindian[skill] ?? 0);
      expect(seen, `${skill} 在强制上阵中未触发（used=${s.used[skill] ?? 0} asked=${s.asked[skill] ?? 0} pindian=${s.pindian[skill] ?? 0}）`).toBeGreaterThan(0);
    }
    // 日志不得泄露英文 key / undefined / NaN / null / [object Object]
    for (const log of s.log) {
      expect(log).not.toMatch(NO_LEAK);
      expect(log).not.toContain('[object Object]');
    }
  }, 120000);
});
