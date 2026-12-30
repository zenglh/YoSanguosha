import { describe, expect, it } from 'vitest';
import { AiAgent } from '../src/ai/ai-agent';
import {
  CardType,
  DamageNature,
  Notify,
  Player,
  Role,
  Room,
  assignRoles,
  buildStandardDeck,
  generalOf,
  rolesFor,
  selectGenerals,
  startSession,
} from '../src/engine';
import type { Card, ChoiceRequest, GameOverStruct, Presenter } from '../src/engine';
import { logEntries } from '../src/shared/log';
import type { LogEntry } from '../src/shared/log';

/**
 * 修订后 M0：1v1 人机验收的引擎侧自动化（phase23）。
 * 覆盖：2 人可开局、随机先手与复现、起手 4 与首回合摸 2、双方 5 候选、200 种子收敛、
 * 终局通知顺序与 1v1 终局不再发击杀奖励。
 */

const TURN_LIMIT = 500;

interface Note {
  readonly type: Notify;
  readonly payload: unknown;
}

const openTable = (count: number, seed: number) => {
  const notes: Note[] = [];
  // 日志像浏览器那样**在通知到达的当下**格式化（Player 是可变对象，事后再读体力就晚了）
  const logs: LogEntry[] = [];
  const seen: { viewer?: Player } = {};
  const presenter: Presenter = {
    onNotify(type, payload) {
      notes.push({ type, payload });
      logs.push(...logEntries(type, payload, { human: seen.viewer }));
    },
  };
  const room = new Room({ seed, presenter, turnLimit: TURN_LIMIT });
  const players = Array.from({ length: count }, (_, seat) =>
    room.addPlayer(new Player(seat, seat, seat === 0 ? '你' : `电脑${seat}`, 4, new AiAgent())),
  );
  seen.viewer = players[0];
  return { room, players, notes, logs };
};

const of = (notes: readonly Note[], type: Notify) => notes.filter((note) => note.type === type);

const give = (room: Room, player: Player, name: string): Card => {
  const card = room.createCard(name, 'heart', 7, CardType.Basic);
  player.hand.push(card);
  room.setCardMapping(card.id, player, 'hand');
  return card;
};

describe('2 人身份局入口', () => {
  it('rolesFor(2) 是 [主公, 反贼]；其余不在档内的人数仍抛错', () => {
    expect(rolesFor(2)).toEqual([Role.Lord, Role.Rebel]);
    for (const count of [0, 1, 3, 4, 9]) {
      expect(() => rolesFor(count)).toThrow('只支持');
    }
  });

  it('startSession 能开 2 人局：双方分到身份与武将，主公获得 +1 体力', async () => {
    const { room, players, logs } = openTable(2, 3);
    await startSession(room, players);

    expect(room.finished).toBe(true);
    expect(room.players.filter((p) => p.isLord)).toHaveLength(1);
    expect(room.players.filter((p) => p.role === Role.Rebel)).toHaveLength(1);
    for (const player of room.players) {
      expect(player.generalId).not.toBe('');
      const base = generalOf(player.generalId)?.maxHp ?? 0;
      expect(player.maxHp).toBe(player.isLord ? base + 1 : base);
      // 开局那一刻的体力（日志在 GameStart 当时记下）等于体力上限——主公的 +1 同时加到上限与当前体力
      const expected = player.isLord ? base + 1 : base;
      const line = logs.find((entry) => entry.kind === 'system' && entry.text.startsWith(`${player.name}：`));
      expect(line?.text).toContain(`（体力 ${expected}/${expected}）`);
    }
  });

  it('第一个回合属于主公，主公可能是任意一个座位', async () => {
    for (const seed of [0, 1, 2, 5, 8, 13]) {
      const { room, players, notes } = openTable(2, seed);
      await startSession(room, players);
      const first = of(notes, Notify.TurnStart)[0]?.payload as { player: Player };
      expect(first.player.isLord).toBe(true);
      expect(room.startOrder()[0]?.isLord).toBe(true);
    }
  });

  it('多种子下先手不是固定座位：人类（0 号位）与 AI（1 号位）都随机到先手', async () => {
    const firstSeatCounts = [0, 0];
    for (let seed = 0; seed < 100; seed += 1) {
      const { room, players, notes } = openTable(2, seed);
      await startSession(room, players);
      const first = of(notes, Notify.TurnStart)[0]?.payload as { player: Player };
      firstSeatCounts[first.player.seat] = (firstSeatCounts[first.player.seat] ?? 0) + 1;
      // 先手即主公：主公在哪个座位，第一个回合就是谁
      expect(first.player.isLord).toBe(true);
    }
    const [humanFirst, aiFirst] = firstSeatCounts;
    expect(humanFirst ?? 0).toBeGreaterThan(20);
    expect(aiFirst ?? 0).toBeGreaterThan(20);
    expect((humanFirst ?? 0) + (aiFirst ?? 0)).toBe(100);
  }, 30000);

  it('同种子同操作：两局逐条一致（通知、日志、武将与胜方）', async () => {
    for (const seed of [7, 42, 199]) {
      const a = openTable(2, seed);
      const b = openTable(2, seed);
      await startSession(a.room, a.players);
      await startSession(b.room, b.players);

      expect(a.room.players.map((p) => p.role)).toEqual(b.room.players.map((p) => p.role));
      expect(a.room.players.map((p) => p.generalId)).toEqual(b.room.players.map((p) => p.generalId));
      expect(a.room.turnCount).toBe(b.room.turnCount);
      const winners = (notes: readonly Note[]) =>
        (of(notes, Notify.GameOver)[0]?.payload as GameOverStruct).winners.map((w) => w.seat);
      expect(winners(a.notes)).toEqual(winners(b.notes));
      expect(a.logs.map((e) => e.text)).toEqual(b.logs.map((e) => e.text));
      expect(a.logs.length).toBeGreaterThan(20);
    }
  });

  it('起手各 4 张；先手第一个回合的摸牌阶段摸 2 张', async () => {
    for (let seed = 0; seed < 20; seed += 1) {
      const { room, players, notes } = openTable(2, seed);
      await startSession(room, players);

      const firstTurnIndex = notes.findIndex((note) => note.type === Notify.TurnStart);
      expect(firstTurnIndex).toBeGreaterThan(0);
      const opening = notes
        .slice(0, firstTurnIndex)
        .filter((note) => note.type === Notify.CardsDrawn)
        .map((note) => note.payload as { player: Player; cards: Card[] });
      // 开局只发两趟起手牌：双方各 4 张
      expect(opening).toHaveLength(2);
      expect(opening.map((entry) => entry.cards.length)).toEqual([4, 4]);
      expect(new Set(opening.map((entry) => entry.player.seat)).size).toBe(2);

      const firstPlayer = (notes[firstTurnIndex]?.payload as { player: Player }).player;
      expect(firstPlayer.isLord).toBe(true);
      const firstTurnEndIndex = notes.findIndex(
        (note, index) => index > firstTurnIndex && note.type === Notify.TurnEnd,
      );
      const firstDrawInTurn = notes
        .slice(firstTurnIndex + 1, firstTurnEndIndex)
        .find((note) => note.type === Notify.CardsDrawn)?.payload as
        | { player: Player; cards: Card[] }
        | undefined;
      expect(firstDrawInTurn).toBeDefined();
      expect(firstDrawInTurn?.player.seat).toBe(firstPlayer.seat);
      expect(firstDrawInTurn?.cards).toHaveLength(2);
    }
  });

  it('日志开头记录种子、先手、武将与先手首回合摸 2；本人起手可见牌名、对方只报张数', async () => {
    const { room, players, logs: entries } = openTable(2, 11);
    await startSession(room, players);
    const openingLines = entries.slice(0, 4).map((entry) => entry.text);
    expect(openingLines[0]).toContain('种子 11');
    expect(openingLines[0]).toContain('1v1');
    expect(openingLines[1]).toMatch(/^先手：/);
    // 两名角色的开局行都写了身份、武将、体力与技能/白板标注
    expect(openingLines[2]).toMatch(/(主公|反贼) · .+（体力 \d+\/\d+）· (已实装技能|无已实装武将技能（白板）)/);
    expect(openingLines[3]).toMatch(/(主公|反贼) · .+（体力 \d+\/\d+）· (已实装技能|无已实装武将技能（白板）)/);

    const humanDraws = entries.filter((entry) => entry.kind === 'private');
    const aiDraws = entries.filter((entry) => entry.kind === 'draw');
    // 人类自己的摸牌（起手 4 + 每回合 2）带牌名
    expect(humanDraws.length).toBeGreaterThan(0);
    expect(humanDraws.every((entry) => entry.text.includes('：【') && entry.text.includes('】'))).toBe(true);
    // AI 的摸牌只写张数，不带牌名
    expect(aiDraws.length).toBeGreaterThan(0);
    expect(aiDraws.every((entry) => /摸了 \d+ 张牌$/.test(entry.text))).toBe(true);
  });

  it('1v1 选将：双方候选各 5 个、主公先选、被选走的不出现', async () => {
    for (let seed = 0; seed < 10; seed += 1) {
      const { room, players, notes } = openTable(2, seed);
      await startSession(room, players);
      const asks = of(notes, Notify.ChoiceAsked)
        .map((note) => note.payload as { player: Player; req: ChoiceRequest })
        .filter((entry) => entry.req.skill === 'general-selection');
      expect(asks).toHaveLength(2);
      expect(asks.map((entry) => entry.req.choices.length)).toEqual([5, 5]);
      expect(asks[0]?.player.isLord).toBe(true);
      expect(asks[1]?.player.isLord).toBe(false);
      const firstChoices = asks[0]?.req.choices ?? [];
      const secondChoices = asks[1]?.req.choices ?? [];
      expect(new Set(firstChoices).size).toBe(5);
      expect(new Set(secondChoices).size).toBe(5);
      // 主公选走的那张不在第二人候选里；两人的最终武将就是各自从候选里选出的
      const lordPick = asks[0]?.player.generalId ?? '';
      expect(firstChoices).toContain(lordPick);
      expect(secondChoices).not.toContain(lordPick);
      expect(secondChoices).toContain(asks[1]?.player.generalId);
    }
  });

  it('5 人局仍是主公 5、其余各 4（既有口径不变）', async () => {
    const { room, players, notes } = openTable(5, 9);
    assignRoles(room, players);
    await selectGenerals(room, players);
    const asks = of(notes, Notify.ChoiceAsked)
      .map((note) => note.payload as { player: Player; req: ChoiceRequest })
      .filter((entry) => entry.req.skill === 'general-selection');
    expect(asks.map((entry) => entry.req.choices.length)).toEqual([5, 4, 4, 4, 4]);
    expect(asks[0]?.player.isLord).toBe(true);
  });

  it('5 人局 startSession 仍把主公固定在 0 号位（既有行为不变）', async () => {
    const { room, players, notes } = openTable(5, 4);
    await startSession(room, players);
    expect(room.players[0]?.isLord).toBe(true);
    const first = of(notes, Notify.TurnStart)[0]?.payload as { player: Player };
    expect(first.player.seat).toBe(0);
  });

  it('2 人 200 个种子：全部正常分出胜负；结束通知在阵亡与回合结束之后且是最后一条', async () => {
    let lordWins = 0;
    let rebelWins = 0;
    const firstSeats = [0, 0];
    let minTurns = Number.POSITIVE_INFINITY;
    let maxTurns = 0;

    for (let seed = 0; seed < 200; seed += 1) {
      const { room, players, notes, logs } = openTable(2, seed);
      await startSession(room, players);

      expect(room.finished, `seed ${seed} 没有分出胜负`).toBe(true);
      expect(room.turnCount, `seed ${seed} 跑了 ${room.turnCount} 回合`).toBeLessThan(TURN_LIMIT);
      minTurns = Math.min(minTurns, room.turnCount);
      maxTurns = Math.max(maxTurns, room.turnCount);

      const types = notes.map((note) => note.type);
      const gameOver = of(notes, Notify.GameOver);
      expect(gameOver, `seed ${seed} 的结束通知次数`).toHaveLength(1);
      const winners = (gameOver[0]?.payload as GameOverStruct).winners;
      const winnerRoles = winners.map((w) => w.role);
      if (winnerRoles.includes(Role.Rebel)) {
        expect(winnerRoles, `seed ${seed}：反贼胜的名单`).toEqual([Role.Rebel]);
        expect(room.players.find((p) => p.isLord)?.alive).toBe(false);
        rebelWins += 1;
      } else {
        expect(winnerRoles, `seed ${seed}：主公方胜的名单`).toEqual([Role.Lord]);
        expect(room.players.find((p) => p.role === Role.Rebel)?.alive).toBe(false);
        lordWins += 1;
      }

      // 终局时序：Died → 最后一个 TurnEnd → GameOver；GameOver 是最后一条通知
      const diedIndex = types.indexOf(Notify.Died);
      const lastTurnEnd = types.lastIndexOf(Notify.TurnEnd);
      const gameOverIndex = types.indexOf(Notify.GameOver);
      expect(diedIndex, `seed ${seed} 没有 Died`).toBeGreaterThanOrEqual(0);
      expect(diedIndex).toBeLessThan(lastTurnEnd);
      expect(lastTurnEnd).toBeLessThan(gameOverIndex);
      expect(gameOverIndex).toBe(types.length - 1);
      // 终局之后（阵亡之后）不再摸牌——击杀奖励摸 3 也没有了
      expect(types.slice(diedIndex).includes(Notify.CardsDrawn), `seed ${seed} 终局后仍在摸牌`).toBe(false);

      // 日志里「结束」是最后一条
      expect(logs.at(-1)?.kind).toBe('result');
      expect(logs.at(-1)?.text.startsWith('—— 结束')).toBe(true);
      expect(logs.filter((entry) => entry.kind === 'result')).toHaveLength(1);

      const first = (of(notes, Notify.TurnStart)[0]?.payload as { player: Player }).player;
      firstSeats[first.seat] = (firstSeats[first.seat] ?? 0) + 1;
    }

    // 观察记录，不作脆弱分布断言：200 局里两种先手都应出现且大致均衡
    expect(firstSeats[0]).toBeGreaterThan(50);
    expect(firstSeats[1]).toBeGreaterThan(50);
    expect(lordWins + rebelWins).toBe(200);
    expect(lordWins).toBeGreaterThan(0);
    expect(rebelWins).toBeGreaterThan(0);
    console.log(
      `2 人局 200 局：回合数 ${minTurns}–${maxTurns}；主公胜 ${lordWins}、反贼胜 ${rebelWins}；先手座位 ${firstSeats.join('/')}`,
    );
  }, 180_000);

  it('1v1 终局不再发击杀奖励：主公杀死反贼后手牌不增加', async () => {
    const { room, players } = openTable(2, 0);
    const [lord, rebel] = players;
    if (!lord || !rebel) throw new Error('没有玩家');
    lord.role = Role.Lord;
    rebel.role = Role.Rebel;
    room.setDrawPile(buildStandardDeck(room));
    await room.drawCards(lord, 2);
    give(room, lord, 'slash');
    const before = lord.hand.length;

    await room.killPlayer(rebel, {
      to: rebel,
      from: lord,
      damage: 1,
      nature: DamageNature.Normal,
      chain: false,
    });

    expect(room.finished).toBe(true);
    // 只少了击杀用的那张【杀】的模拟之外没有 +3：这里杀牌仍在手里，所以张数应完全不变
    expect(lord.hand.length).toBe(before);
  });
});
