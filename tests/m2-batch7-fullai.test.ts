import { describe, expect, it } from 'vitest';
import { AiAgent } from '../src/ai/ai-agent';
import {
  Notify, Player, Room, assignRoles, buildStandardDeck, landGeneral, selectGenerals,
} from '../src/engine';
import type { Card } from '../src/engine';
import { formatLog, logEntries } from '../src/shared/log';

/**
 * M2 批次 7 全 AI 强制上阵 + 自然随机对局冒烟：
 * - 新将（刘备/张角/曹丕/刘禅/庞统/曹仁/蔡文姬/张郃 的组合）在真实 AiAgent 下强制上阵：
 *   收敛、无抛错、无回合上限；11 条技能都**真实生效**（SkillUsed / 实际交牌 / 主动用牌），不只「被询问」。
 * - 天香 AI 成本全 AI 断言（B2）：桃只在濒死危机被弃；正收益锦囊/装备只在 2 点以上伤害或濒死时被弃。
 * - 自然随机 5/8/2 人身份局（全 AI 真实选将）同样收敛且日志无英文 key / undefined / NaN。
 */

interface TxCost {
  objectName: string;
  type: string;
  amount: number;
  hpBefore: number;
  lethal: boolean;
}
interface Stats {
  games: number;
  finished: number;
  errors: string[];
  turns: number[];
  used: Record<string, number>;
  asked: Record<string, number>;
  jijiangActiveUsed: number;
  huangtianGiven: number;
  extraTurns: number;
  turnedOver: number;
  txCosts: TxCost[];
  log: string[];
}

const empty = (): Stats => ({
  games: 0, finished: 0, errors: [], turns: [], used: {}, asked: {},
  jijiangActiveUsed: 0, huangtianGiven: 0, extraTurns: 0, turnedOver: 0, txCosts: [], log: [],
});
const bump = (o: Record<string, number>, k: string): void => { o[k] = (o[k] ?? 0) + 1; };

async function runGame(s: Stats, seed: number, count: number, generals: readonly string[] | 'random', lordSeat?: number): Promise<void> {
  s.games += 1;
  try {
    const notes: Array<{ type: string; payload: unknown }> = [];
    const presenter = {
      onNotify(type: string, payload: unknown): void {
        notes.push({ type, payload });
        // B2：实时采集天香成本（此刻伤害尚未扣血，hp 即受伤前体力）
        const p = (payload ?? {}) as { player?: Player; skill?: string; detail?: Record<string, unknown> };
        if (type === Notify.SkillUsed && p.skill === 'tianxiang' && p.detail && p.detail.phase !== 'draw') {
          const card = p.detail.card as Card | undefined;
          const amount = typeof p.detail.amount === 'number' ? p.detail.amount : 1;
          const hpBefore = p.player?.hp ?? 0;
          if (card) {
            s.txCosts.push({
              objectName: card.objectName,
              type: card.type,
              amount,
              hpBefore,
              lethal: hpBefore - amount <= 0,
            });
          }
        }
      },
    };
    const room = new Room({ seed, presenter, turnLimit: 1800 });
    const players: Player[] = [];
    for (let i = 0; i < count; i += 1) players.push(room.addPlayer(new Player(i, i, i === 0 ? 'P0' : `P${i}`, 4, new AiAgent())));
    room.setDrawPile(buildStandardDeck(room, 108));
    assignRoles(room, players, lordSeat ?? (seed % count));
    if (generals === 'random') {
      await selectGenerals(room, players);
    } else {
      for (let i = 0; i < count; i += 1) landGeneral(players[i]!, generals[i] ?? 'xuhuang');
    }
    for (const p of players) await room.drawCards(p, 4);
    await room.start();
    if (room.finished) s.finished += 1;
    s.turns.push(room.turnCount);
    for (const n of notes) {
      const p = (n.payload ?? {}) as {
        player?: Player; skill?: string; detail?: Record<string, unknown>; extra?: boolean;
      };
      if (n.type === Notify.SkillUsed && typeof p.skill === 'string') {
        bump(s.used, p.skill);
        if (p.skill === 'jijiang' && p.detail?.mode === 'use' && p.detail?.providedBy) s.jijiangActiveUsed += 1;
      }
      if (n.type === Notify.SkillInvokeAsked && typeof p.skill === 'string') bump(s.asked, p.skill);
      if (n.type === Notify.CardsObtained && p.skill === 'huangtian') s.huangtianGiven += 1;
      if (n.type === Notify.TurnStart && p.extra === true) s.extraTurns += 1;
      if (n.type === Notify.TurnedOver) s.turnedOver += 1;
    }
    const log = formatLog(notes.flatMap((n) => logEntries(n.type as Notify, n.payload)));
    s.log.push(log);
  } catch (e) {
    s.errors.push(`seed=${seed} count=${count} gens=${generals === 'random' ? 'random' : generals.join(',')}: ${String(e)}`);
  }
}

const NO_LEAK = /\b(songwei|ruoyu|niepan|fangzhu|jushou|beige|duanchang|fangquan|qiaobian|jijiang|huangtian|pindian|undefined|NaN|null)\b/;

describe('批次 7 全 AI 强制上阵与自然对局', () => {
  it('主公技补全 / 翻面 / 额外回合 / 觉醒限定 / 悲歌断肠 / 巧变：收敛 0 错误，11 条都真实生效，日志无英文 key', async () => {
    const s = empty();
    // A. 刘备主公 + 全蜀队友：忠臣必为蜀势力，AI 刘备会点【激将】主动使用支、忠臣 AI 提供【杀】
    for (let k = 0; k < 8; k += 1) {
      await runGame(s, 1201 + k * 7, 5, ['liubei', 'guanyu', 'zhangfei', 'zhaoyun', 'machao'], 0);
    }
    // B. 张角主公 + 全群队友：忠臣群势力 AI 会把【闪】/【闪电】交给张角（黄天主动行动）
    for (let k = 0; k < 12; k += 1) {
      await runGame(s, 1301 + k * 11, 5, ['zhangjiao', 'lvbu', 'diaochan', 'huatuo', 'jiaxu'], 0);
    }
    // C. 曹丕主公 + 全魏：魏势力角色判定黑桃/梅花时 AI 颂威令主公摸牌
    for (let k = 0; k < 18; k += 1) {
      await runGame(s, 1401 + k * 13, 5, ['caopi', 'simayi', 'zhenji', 'xuchu', 'guojia'], 0);
    }
    // D. 庞统（AI 濒死必涅槃）+ 曹仁（AI 据守翻面）
    for (let k = 0; k < 16; k += 1) {
      await runGame(s, 1501 + k * 17, 5, ['pangtong', 'caoren', 'machao', 'sunquan', 'diaochan'], (k + 1) % 5);
    }
    // E. 蔡文姬（悲歌/断肠）+ 曹仁/张郃/刘禅
    for (let k = 0; k < 22; k += 1) {
      await runGame(s, 1601 + k * 19, 5, ['caiwenji', 'caoren', 'zhanghe', 'lvbu', 'machao'], (k + 2) % 5);
    }
    // F. 刘禅（忠臣 AI 会放权给友方主公）+ 曹丕（非主公 AI 会放逐敌方）
    for (let k = 0; k < 14; k += 1) {
      await runGame(s, 1701 + k * 23, 5, ['caocao', 'liushan', 'caopi', 'machao', 'diaochan'], 0);
    }
    // G. 刘禅主公 + 全 4 体力队友：开局体力并列最少 → 若愚在第一个准备阶段强制觉醒
    for (let k = 0; k < 6; k += 1) {
      await runGame(s, 1801 + k * 29, 5, ['liushan', 'guanyu', 'zhangfei', 'machao', 'zhaoyun'], 0);
    }
    // H. 小乔（天香 AI 成本/收益的自然样本）：反贼/内奸小乔会把♥基本牌转给敌方
    for (let k = 0; k < 12; k += 1) {
      await runGame(s, 1901 + k * 31, 5, ['caocao', 'xiaoqiao', 'machao', 'lvbu', 'diaochan'], 0);
    }
    // 自然随机 5/8/2 人身份局：全 AI 真实选将 + 对局（含新将的随机出现）
    let seed = 2300;
    for (let k = 0; k < 10; k += 1) { seed += 37; await runGame(s, seed, 5, 'random'); }
    for (let k = 0; k < 8; k += 1) { seed += 41; await runGame(s, seed, 8, 'random'); }
    for (let k = 0; k < 10; k += 1) { seed += 43; await runGame(s, seed, 2, 'random'); }

    console.log('BATCH7 FULLAI STATS', JSON.stringify({
      games: s.games, finished: s.finished, errors: s.errors.slice(0, 3),
      maxTurns: Math.max(...s.turns), minTurns: Math.min(...s.turns),
      used: s.used, asked: s.asked, jijiangActiveUsed: s.jijiangActiveUsed,
      huangtianGiven: s.huangtianGiven, extraTurns: s.extraTurns, turnedOver: s.turnedOver,
      txCosts: s.txCosts.length,
    }));

    expect(s.errors).toEqual([]);
    expect(s.finished).toBe(s.games);
    // 11 条技能都真实生效（不是只看「被询问」）
    expect(s.jijiangActiveUsed, 'jijiang 主动使用支未真实生效').toBeGreaterThan(0);
    expect(s.huangtianGiven, 'huangtian 未真实交牌').toBeGreaterThan(0);
    expect(s.used.ruoyu ?? 0, 'ruoyu 未觉醒').toBeGreaterThan(0);
    expect(s.used.songwei ?? 0, 'songwei 未生效').toBeGreaterThan(0);
    expect(s.used.niepan ?? 0, 'niepan 未发动').toBeGreaterThan(0);
    expect(s.used.fangzhu ?? 0, 'fangzhu 未发动').toBeGreaterThan(0);
    expect(s.used.jushou ?? 0, 'jushou 未发动').toBeGreaterThan(0);
    expect(s.used.beige ?? 0, 'beige 未发动').toBeGreaterThan(0);
    expect(s.used.duanchang ?? 0, 'duanchang 未生效').toBeGreaterThan(0);
    expect(s.used.fangquan ?? 0, 'fangquan 未发动').toBeGreaterThan(0);
    expect(s.used.qiaobian ?? 0, 'qiaobian 未发动').toBeGreaterThan(0);
    expect(s.extraTurns, '未出现真实额外回合').toBeGreaterThan(0);
    expect(s.turnedOver, '未出现真实翻面').toBeGreaterThan(0);

    // B2 天香 AI 成本全 AI 断言
    for (const c of s.txCosts) {
      const protectedCard = c.type === 'trick' || c.type === 'equip';
      if (c.objectName === 'peach') {
        expect(c.lethal, `非濒死却烧了桃：${JSON.stringify(c)}`).toBe(true);
      }
      if (protectedCard) {
        expect(c.amount >= 2 || c.lethal, `非高伤害/濒死却烧了锦囊装备：${JSON.stringify(c)}`).toBe(true);
      }
    }

    for (const log of s.log) {
      expect(log).not.toMatch(NO_LEAK);
      expect(log).not.toContain('[object Object]');
    }
  }, 180000);
});
