import { describe, expect, it } from 'vitest';
import {
  CardType,
  Suit,
  aggregateNumber,
  aggregateSuit,
  collectSubcards,
  getEffectiveId,
  getSubcards,
  isVirtualCard,
} from '../src/engine';
import type { Card } from '../src/engine';
import { Room } from '../src/engine/room';
import { recorder } from './helpers';

const entity = (id: number, suit: Suit, number: number): Card => ({
  id,
  objectName: 'slash',
  suit,
  number,
  type: CardType.Basic,
});

const newRoom = () => new Room({ seed: 1, presenter: recorder() });

describe('虚拟牌的判据与身份', () => {
  it('id 正负决定是不是虚拟牌', () => {
    expect(isVirtualCard(entity(1, Suit.Spade, 7))).toBe(false);
    expect(isVirtualCard({ ...entity(-1, Suit.Spade, 7), subcards: [1] })).toBe(true);
  });

  it('实体牌的子牌是它自己', () => {
    const card = entity(9, Suit.Heart, 3);
    expect(getSubcards(card)).toEqual([9]);
    expect(getEffectiveId(card)).toBe(9);
  });

  it('虚拟牌的实体身份是首张子牌', () => {
    const virtual: Card = { ...entity(-1, Suit.NoSuit, 0), subcards: [4, 5] };
    expect(getSubcards(virtual)).toEqual([4, 5]);
    expect(getEffectiveId(virtual)).toBe(4);
  });

  it('没有子牌的虚拟牌实体身份为 -1', () => {
    const empty: Card = { ...entity(-1, Suit.NoSuit, 0) };
    expect(getEffectiveId(empty)).toBe(-1);
  });
});

describe('子牌的登记约束', () => {
  it('接受实体 id', () => {
    expect(collectSubcards([3, 4])).toEqual([3, 4]);
  });

  it('非实体标识被拒绝并报错', () => {
    expect(() => collectSubcards([-2])).toThrow('子牌必须是实体牌 id');
  });

  it('接受实体牌对象，取其 id', () => {
    expect(collectSubcards([entity(7, Suit.Club, 2)])).toEqual([7]);
  });

  it('传入虚拟牌时展开成其实体子牌', () => {
    const virtual: Card = { ...entity(-1, Suit.NoSuit, 0), subcards: [4, 5] };
    expect(collectSubcards([virtual])).toEqual([4, 5]);
    expect(collectSubcards([virtual, 9])).toEqual([4, 5, 9]);
  });
});

describe('花色与点数的聚合', () => {
  it('无子牌为无花色、点数为 0', () => {
    expect(aggregateSuit([])).toBe(Suit.NoSuit);
    expect(aggregateNumber([])).toBe(0);
  });

  it('单张取其实体花色点数', () => {
    expect(aggregateSuit([entity(1, Suit.Heart, 7)])).toBe(Suit.Heart);
    expect(aggregateNumber([entity(1, Suit.Heart, 7)])).toBe(7);
  });

  it('多张同色得到「无花色但定色」', () => {
    expect(aggregateSuit([entity(1, Suit.Heart, 1), entity(2, Suit.Diamond, 2)])).toBe(
      Suit.NoSuitRed,
    );
    expect(aggregateSuit([entity(1, Suit.Spade, 1), entity(2, Suit.Club, 2)])).toBe(
      Suit.NoSuitBlack,
    );
  });

  it('多张异色为无花色', () => {
    expect(aggregateSuit([entity(1, Suit.Heart, 1), entity(2, Suit.Spade, 2)])).toBe(Suit.NoSuit);
  });

  it('多张全无花色也为无花色（不定色）', () => {
    expect(aggregateSuit([entity(1, Suit.NoSuit, 1), entity(2, Suit.NoSuit, 2)])).toBe(Suit.NoSuit);
  });

  it('点数求和', () => {
    expect(aggregateNumber([entity(1, Suit.Heart, 5), entity(2, Suit.Spade, 7)])).toBe(12);
  });
});

describe('Room.createVirtualCard', () => {
  it('分配负 id 且逐次递减', () => {
    const room = newRoom();
    const a = room.createVirtualCard('dummy', CardType.Trick, [entity(1, Suit.Heart, 1)]);
    const b = room.createVirtualCard('dummy', CardType.Trick, [entity(2, Suit.Heart, 2)]);
    expect(a.id).toBeLessThan(0);
    expect(b.id).toBeLessThan(a.id);
    expect(isVirtualCard(a)).toBe(true);
  });

  it('花色点数按子牌聚合', () => {
    const room = newRoom();
    const card = room.createVirtualCard('dummy', CardType.Trick, [
      entity(1, Suit.Spade, 5),
      entity(2, Suit.Club, 7),
    ]);
    expect(card.suit).toBe(Suit.NoSuitBlack);
    expect(card.number).toBe(12);
    expect(card.subcards).toEqual([1, 2]);
  });

  it('传入虚拟牌时展开为实体子牌，但聚合按传入对象算', () => {
    const room = newRoom();
    const inner = room.createVirtualCard('dummy', CardType.Trick, [
      entity(3, Suit.Heart, 4),
      entity(4, Suit.Diamond, 6),
    ]);
    const outer = room.createVirtualCard('dummy', CardType.Trick, [inner]);
    expect(outer.subcards).toEqual([3, 4]);
    expect(outer.suit).toBe(Suit.NoSuitRed);
    expect(outer.number).toBe(10);
  });

  it('两个 Room 的负计数互不串号', () => {
    const a = newRoom();
    const b = newRoom();
    a.createVirtualCard('dummy', CardType.Trick, [entity(1, Suit.Heart, 1)]);
    a.createVirtualCard('dummy', CardType.Trick, [entity(2, Suit.Heart, 2)]);
    expect(b.createVirtualCard('dummy', CardType.Trick, [entity(3, Suit.Heart, 3)]).id).toBe(-1);
  });
});
