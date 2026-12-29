import { describe, expect, it } from 'vitest';
import { Notify, Player, Role, Room, START_HAND, startSession } from '../src/engine';
import type { GameOverStruct, Presenter } from '../src/engine';
import { AiAgent } from '../src/ai/ai-agent';

/**
 * 一局完整身份局：**开局编排 + 自对弈**。
 *
 * 这是 M1 唯一的端到端验证（引擎侧）——「1 个人类 + N 个 AI 打完一局」的自动化那一半。
 * 人工那一半（在浏览器里点着打完）归手工验收。
 */

const GAMES = 200;
/** 5 人与 8 人各跑一遍：**人数不该被硬编码**，顺带把这件事钉住 */
const TABLE_SIZES = [5, 8];
/** 显式给一个上限，好断言「确实没逼近它」 */
const TURN_LIMIT = 500;

interface Captured {
  readonly outcomes: GameOverStruct[];
  readonly starts: unknown[];
  readonly presenter: Presenter;
}

const capture = (): Captured => {
  const outcomes: GameOverStruct[] = [];
  const starts: unknown[] = [];
  const presenter: Presenter = {
    onNotify: (type, payload) => {
      if (type === Notify.GameOver) outcomes.push(payload as GameOverStruct);
      if (type === Notify.GameStart) starts.push(payload);
    },
  };
  return { outcomes, starts, presenter };
};

const openTable = (count: number, seed: number) => {
  const captured = capture();
  const room = new Room({ seed, presenter: captured.presenter, turnLimit: TURN_LIMIT });
  const players = Array.from({ length: count }, (_, seat) =>
    room.addPlayer(new Player(seat, seat, `P${seat}`, 4, new AiAgent())),
  );
  return { room, players, ...captured };
};

describe('开局编排', () => {
  it('分身份 → 选将 → 发开局通知 → 发起手牌 → 开始；第一个回合是主公', async () => {
    const { room, players, starts } = openTable(5, 1);
    expect(room.players[0]?.isLord).toBe(false); // 还没开局

    await startSession(room, players);

    expect(starts).toHaveLength(1); // 开局通知只发一次
    expect(room.players[0]?.isLord).toBe(true); // 第一个回合是主公
    expect(room.players.every((player) => player.generalId !== '')).toBe(true); // 都选了将
    expect(room.players.every((player) => player.role !== undefined)).toBe(true); // 都分了身份
    expect(room.finished).toBe(true);
  });

  it('起手牌张数是 4（本项目确认的口径）', () => {
    expect(START_HAND).toBe(4);
  });

  it('开局通知发在**发牌之前**——反了界面会把起手牌丢掉', async () => {
    const order: string[] = [];
    const room = new Room({
      seed: 2,
      presenter: {
        onNotify: (type) => {
          if (type === Notify.GameStart) order.push('start');
          if (type === Notify.CardsDrawn) order.push('draw');
        },
      },
    });
    const players = Array.from({ length: 5 }, (_, seat) =>
      room.addPlayer(new Player(seat, seat, `P${seat}`, 4, new AiAgent())),
    );

    await startSession(room, players);

    // 发牌本身会发「有人摸牌」；开局通知若在其后，界面会先收到摸牌、再收到开局，
    // 按「手上还没牌」渲染那一帧——等于把起手牌丢了
    expect(order[0]).toBe('start');
    expect(order.filter((each) => each === 'start')).toHaveLength(1);
    expect(order.filter((each) => each === 'draw').length).toBeGreaterThan(0);
  });

  it('同一个种子开两局，逐条一致——**有身份的局面下也成立**', async () => {
    const a = openTable(5, 7);
    const b = openTable(5, 7);

    await startSession(a.room, a.players);
    await startSession(b.room, b.players);

    expect(a.room.players.map((p) => p.role)).toEqual(b.room.players.map((p) => p.role));
    expect(a.room.players.map((p) => p.generalId)).toEqual(b.room.players.map((p) => p.generalId));
    expect(a.room.turnCount).toBe(b.room.turnCount);
    // 连胜负都要一样——这是「同种子复现同一局」最强的那条断言
    expect(a.outcomes[0]?.winners.map((w) => w.seat)).toEqual(
      b.outcomes[0]?.winners.map((w) => w.seat),
    );
  });
});

describe.each(TABLE_SIZES)('%i 人局自对弈', (count) => {
  it(`${GAMES} 局：每一局都分出胜负，且胜方与身份自洽`, async () => {
    const turns: number[] = [];

    for (let seed = 0; seed < GAMES; seed += 1) {
      const { room, players, outcomes } = openTable(count, seed);

      // 不抛错
      await startSession(room, players);

      expect(room.finished, `seed ${seed} 没有分出胜负`).toBe(true);
      // 钉住「不僵持」：跑到回合上限是抛错，这里再确认没有逼近它
      expect(room.turnCount, `seed ${seed} 跑了 ${room.turnCount} 回合`).toBeLessThan(TURN_LIMIT);

      const winners = outcomes[0]?.winners ?? [];
      expect(winners.length, `seed ${seed} 的胜方名单是空的`).toBeGreaterThan(0);

      // **规则不变量**：胜方与身份自洽。是不变量、不是分布断言——调 AI 不会让它变脆
      const roles = new Set(winners.map((winner) => winner.role));
      if (roles.has(Role.Rebel)) {
        expect([...roles], `seed ${seed}：反贼胜的名单里混了别的身份`).toEqual([Role.Rebel]);
      } else if (roles.has(Role.Renegade)) {
        expect([...roles], `seed ${seed}：内奸胜的名单里混了别的身份`).toEqual([Role.Renegade]);
      } else {
        expect(
          [...roles].every((role) => role === Role.Lord || role === Role.Loyalist),
          `seed ${seed}：主公方胜的名单里混了别的身份`,
        ).toBe(true);
      }

      turns.push(room.turnCount);
    }

    // 只作观察记录，**不作断言**：回合数分布是种子噪声，不是契约
    const sorted = [...turns].sort((a, b) => a - b);
    console.log(
      `${count} 人局 ${GAMES} 局：回合数 最小 ${sorted[0]} 中位 ${sorted[Math.floor(GAMES / 2)]} 最大 ${sorted[GAMES - 1]}`,
    );
  }, 180_000);
});
