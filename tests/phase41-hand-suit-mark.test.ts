import { describe, expect, it } from 'vitest';
import cardsJson from '../src/data/cards.json';
import { AiAgent } from '../src/ai/ai-agent';
import { CardType, Player, Room, Suit } from '../src/engine';
import type { Card } from '../src/engine';
import { cardFaceMark, cardLabel, suitRank } from '../src/shared/names';

/**
 * phase41：Web 手牌花色/点数角标（纯逻辑，node 环境）。
 * 数据来自牌对象自身的 suit/number（deck 从 cards.json 写入）；虚拟/转化候选不编造牌面。
 */

interface CardRow {
  readonly objectName: string;
  readonly name: string;
  readonly suit: string;
  readonly number: number;
  readonly type: string;
}

const ROWS = cardsJson as readonly CardRow[];

const real = (id: number, suit: string, number: number, objectName = 'slash'): Card => ({
  id,
  objectName,
  suit,
  number,
  type: CardType.Basic,
}) as Card;

describe('cardFaceMark：四花色符号+中文名+标准点数（phase41）', () => {
  it('四种花色：符号、中文名、红/黑约定色正确', () => {
    expect(cardFaceMark(real(1, Suit.Spade, 8))).toEqual({ symbol: '♠', suitName: '黑桃', rank: '8', suit: 'spade', tone: 'dark' });
    expect(cardFaceMark(real(2, Suit.Heart, 1))).toEqual({ symbol: '♥', suitName: '红桃', rank: 'A', suit: 'heart', tone: 'red' });
    expect(cardFaceMark(real(3, Suit.Club, 13))).toEqual({ symbol: '♣', suitName: '梅花', rank: 'K', suit: 'club', tone: 'dark' });
    expect(cardFaceMark(real(4, Suit.Diamond, 12))).toEqual({ symbol: '♦', suitName: '方块', rank: 'Q', suit: 'diamond', tone: 'red' });
  });

  it('点数边界：1→A、2–10 原样、11/12/13→J/Q/K', () => {
    const expected: Record<number, string> = { 1: 'A', 2: '2', 3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8', 9: '9', 10: '10', 11: 'J', 12: 'Q', 13: 'K' };
    for (let n = 1; n <= 13; n += 1) {
      expect(cardFaceMark(real(100 + n, Suit.Heart, n))?.rank).toBe(expected[n]);
    }
  });

  it('全 108 张标准牌：全部映射合法，角标与 cardLabel/suitRank 一致', () => {
    expect(ROWS).toHaveLength(108);
    const counts: Record<string, number> = { spade: 0, heart: 0, club: 0, diamond: 0 };
    for (let i = 0; i < ROWS.length; i += 1) {
      const row = ROWS[i]!;
      const card = real(i + 1, row.suit, row.number, row.objectName);
      const mark = cardFaceMark(card);
      expect(mark, `${row.objectName} ${row.suit} ${row.number}`).toBeDefined();
      expect(mark!.suit).toBe(row.suit);
      expect(mark!.rank).toBe(suitRank(card).slice(1));
      expect(cardLabel(card)).toBe(`【${row.name}】${mark!.symbol}${mark!.rank}`);
      expect(mark!.symbol).toBe({ spade: '♠', heart: '♥', club: '♣', diamond: '♦' }[row.suit as 'spade']);
      expect(mark!.suitName).toBe({ spade: '黑桃', heart: '红桃', club: '梅花', diamond: '方块' }[row.suit as 'spade']);
      expect(mark!.tone).toBe(row.suit === 'heart' || row.suit === 'diamond' ? 'red' : 'dark');
      counts[row.suit] = (counts[row.suit] ?? 0) + 1;
    }
    expect(counts).toEqual({ spade: 27, heart: 27, club: 27, diamond: 27 });
  });

  it('真实引擎牌堆：洗牌后的每张手牌都能从自身 suit/number 取标识（含各点数/花色组合）', () => {
    const room = new Room({ seed: 17, presenter: { onNotify() {} } });
    room.addPlayer(new Player(0, 0, 'A', 4, new AiAgent()));
    // 用牌表直接造牌与 buildStandardDeck 同源：逐张校验不靠种子手牌
    const seen = new Set<string>();
    for (const row of ROWS) {
      const card = room.createCard(row.objectName, row.suit as Card['suit'], row.number, row.type as Card['type']);
      const mark = cardFaceMark(card);
      expect(mark).toBeDefined();
      expect(mark!.rank).toBe(suitRank(card).slice(1));
      seen.add(`${mark!.symbol}${mark!.rank}`);
    }
    // 52 种牌面（4 花色 × 13 点数）全被 108 张覆盖
    expect(seen.size).toBe(52);
  });

  it('实体装备区牌（id≥0，如强袭弃置武器候选）同样有真实标识', () => {
    const weapon = real(5, Suit.Diamond, 1, 'Crossbow');
    expect(cardFaceMark(weapon)).toEqual({ symbol: '♦', suitName: '方块', rank: 'A', suit: 'diamond', tone: 'red' });
  });

  it('虚拟牌/转化候选不编造牌面：单子牌、多子牌、无子牌、离间无色一律无角标（保留来源角标）', () => {
    const virtual = (id: number, suit: string, number: number, subcards: number[]): Card => ({
      id,
      objectName: 'slash',
      suit,
      number,
      type: CardType.Basic,
      subcards,
    }) as Card;
    // 单子牌虚拟杀：引擎聚合值虽是 ♥K，但它是转化候选，不生成另一套牌面角标
    expect(cardFaceMark(virtual(-1, Suit.Heart, 13, [4]))).toBeUndefined();
    // 双子牌丈八蛇矛杀：number 是子牌点数之和（可能 >13）、suit 可能是无花色定色，绝不能当牌面
    expect(cardFaceMark(virtual(-2, Suit.NoSuitRed, 15, [7, 8]))).toBeUndefined();
    expect(cardFaceMark(virtual(-3, Suit.NoSuitBlack, 17, [8, 9]))).toBeUndefined();
    expect(cardFaceMark(virtual(-4, Suit.NoSuit, 12, [2, 10]))).toBeUndefined();
    // 无子牌虚拟牌 / 离间无色虚拟决斗
    expect(cardFaceMark(virtual(-5, Suit.NoSuit, 0, []))).toBeUndefined();
    expect(cardFaceMark({ id: -6, objectName: 'duel', suit: Suit.NoSuit, number: 0, type: CardType.Trick } as Card)).toBeUndefined();
  });

  it('无花色/定色/点数越界/非整数的实体牌不显示（不猜测、不出现 undefined/NaN）', () => {
    for (const suit of [Suit.NoSuit, Suit.NoSuitRed, Suit.NoSuitBlack]) {
      expect(cardFaceMark(real(1, suit, 5))).toBeUndefined();
    }
    for (const number of [0, 14, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(cardFaceMark(real(1, Suit.Spade, number))).toBeUndefined();
    }
  });

  it('只读取传入牌自身字段：不触碰对手手牌/牌堆等隐藏区域（helper 是纯函数）', () => {
    const card = real(7, Suit.Club, 3);
    const frozen = Object.freeze({ ...card });
    const mark = cardFaceMark(frozen);
    expect(mark).toEqual({ symbol: '♣', suitName: '梅花', rank: '3', suit: 'club', tone: 'dark' });
    // 没有 id/牌堆上下文也不出错；实体牌 id=0 也按实体处理
    const zeroId = cardFaceMark({ id: 0, suit: Suit.Spade, number: 9 } as Pick<Card, 'id' | 'suit' | 'number'>);
    expect(zeroId?.rank).toBe('9');
  });
});
