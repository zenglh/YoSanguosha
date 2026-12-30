import { describe, expect, it } from 'vitest';
import { AiAgent } from '../src/ai/ai-agent';
import {
  CardType,
  Notify,
  Phase,
  Place,
  Player,
  Role,
  Room,
  Suit,
  landGeneral,
  playPhase,
} from '../src/engine';
import type { Presenter } from '../src/engine';
import { formatLog, logEntries } from '../src/shared/log';
import type { LogEntry } from '../src/shared/log';
import { skillLabel } from '../src/shared/names';
import { makeRoom } from './helpers';

/**
 * 张飞【咆哮】的中文映射、开局摘要与严格出牌日志（纯函数 + 真实引擎通知序列）。
 * 真实 DOM 交互与浏览器截图另见 `tmp/paoxiao/` 的浏览器证据。
 */

describe('咆哮的文案与开局摘要', () => {
  it('技能中文名：paoxiao → 咆哮；既有马超技能与装备/主公技映射不变', () => {
    expect(skillLabel('paoxiao')).toBe('咆哮');
    expect(skillLabel('paoxiao')).not.toBe('paoxiao');
    expect(skillLabel('mashu')).toBe('马术');
    expect(skillLabel('tieqi')).toBe('铁骑');
    expect(skillLabel('EightDiagram')).toBe('八卦阵');
    expect(skillLabel('hujia')).toBe('护驾');
  });

  it('开局摘要：张飞显示「已实装技能：咆哮」，马超仍「马术、铁骑」，徐晃批8后显示断粮（无白板），全程无英文键', () => {
    const { room } = makeRoom(5, ['张飞', '马超', '电脑2'], 30);
    const zhangfei = room.players[0]!;
    const machao = room.players[1]!;
    const lvbu = room.players[2]!;
    zhangfei.role = Role.Rebel;
    machao.role = Role.Loyalist;
    lvbu.role = Role.Lord;
    landGeneral(zhangfei, 'zhangfei');
    landGeneral(machao, 'machao');
    landGeneral(lvbu, 'xuhuang'); // 批6后仍为白板的武将（吕布已实装无双）

    const logs = logEntries(
      Notify.GameStart,
      { players: room.players, seed: 25, first: lvbu },
      { human: zhangfei },
    );
    const lineOf = (name: string) => logs.find((entry) => entry.text.startsWith(`${name}：`))?.text ?? '';

    expect(logs[0]?.text).toBe('—— 开局 · 种子 25 · 3 人身份局 ——');
    expect(lineOf('张飞')).toContain('张飞');
    expect(lineOf('张飞')).toContain('已实装技能：咆哮');
    expect(lineOf('张飞')).not.toContain('白板');
    expect(lineOf('张飞')).not.toContain('paoxiao');

    // 既有马超显示保持原样（回归）
    expect(lineOf('马超')).toContain('已实装技能：马术、铁骑');
    expect(lineOf('马超')).not.toContain('白板');

    // 批8 收官：徐晃已实装断粮，不再标白板
    expect(lineOf('电脑2')).toContain('徐晃');
    expect(lineOf('电脑2')).toContain('已实装技能：断粮');
    expect(lineOf('电脑2')).not.toContain('白板');
    expect(lineOf('电脑2')).not.toContain('咆哮');

    const full = formatLog(logs);
    expect(full).not.toMatch(/\b(paoxiao|mashu|tieqi|zhangfei|machao|xuhuang)\b/);
    expect(full).not.toContain('undefined');
  });
});

describe('咆哮的真实引擎日志：张飞连续两张【杀】', () => {
  it('两张【杀】各有使用行与伤害行，伤害逐次结算；不出现 paoxiao 等英文键，也不刷无意义技能行', async () => {
    const logs: LogEntry[] = [];
    const seen: { viewer?: Player } = {};
    const presenter: Presenter = {
      onNotify(type, payload) {
        logs.push(...logEntries(type, payload, { human: seen.viewer }));
      },
    };
    const room = new Room({ seed: 25, presenter, turnLimit: 100 });
    const zhangfei = room.addPlayer(new Player(0, 0, '张飞', 4, new AiAgent()));
    const computer = room.addPlayer(new Player(1, 1, '电脑1', 4, new AiAgent()));
    seen.viewer = zhangfei;
    landGeneral(zhangfei, 'zhangfei');
    landGeneral(computer, 'lvbu');
    computer.maxHp = 10;
    computer.setHp(10);
    zhangfei.phase = Phase.Play;
    const give = (suit: Suit, number: number) => {
      const card = room.createCard('slash', suit, number, CardType.Basic);
      zhangfei.hand.push(card);
      room.setCardMapping(card.id, zhangfei, Place.Hand);
      return card;
    };
    give(Suit.Spade, 7);
    give(Suit.Club, 8);

    await playPhase(room, zhangfei);

    const texts = logs.map((entry) => entry.text);
    expect(texts.filter((line) => line === '张飞 对 电脑1 使用了【杀】♠7')).toHaveLength(1);
    expect(texts.filter((line) => line === '张飞 对 电脑1 使用了【杀】♣8')).toHaveLength(1);
    expect(texts).toContain('张飞 的【杀】♠7 → 电脑1 受到 1 点普通伤害（体力 10 → 9）');
    expect(texts).toContain('张飞 的【杀】♣8 → 电脑1 受到 1 点普通伤害（体力 9 → 8）');
    expect(computer.hp).toBe(8);
    expect(zhangfei.slashCount()).toBe(2);

    // 锁定技静默生效：没有每次出杀刷英文 key 或技能行
    expect(logs.filter((entry) => entry.kind === 'skill')).toEqual([]);
    const full = formatLog(logs);
    expect(full).not.toMatch(/\b(paoxiao|mashu|tieqi|slash|jink|zhangfei|lvbu)\b/);
    expect(full).not.toContain('undefined');
    expect(full).not.toContain('NaN');
  });
});
