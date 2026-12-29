import { describe, expect, it } from 'vitest';
import { CardType, Suit, WrappedCard } from '../src/engine';
import type { Card } from '../src/engine';
import { Room } from '../src/engine/room';
import { recorder } from './helpers';

const newRoom = () => new Room({ seed: 1, presenter: recorder() });

const entity = (room: Room): Card =>
  room.createCard('slash', Suit.Spade, 7, CardType.Basic);

describe('WrappedCard 的可变牌面', () => {
  it('同一 id 返回同一实例，改动互相可见', () => {
    const room = newRoom();
    const card = entity(room);
    const first = room.wrappedCard(card);
    first.suit = Suit.Heart;
    expect(room.wrappedCard(card).suit).toBe(Suit.Heart);
    expect(room.wrappedCard(card)).toBe(first);
  });

  it('初值取自内层牌面', () => {
    const room = newRoom();
    const wrapped = room.wrappedCard(entity(room));
    expect(wrapped.suit).toBe(Suit.Spade);
    expect(wrapped.number).toBe(7);
    expect(wrapped.objectName).toBe('slash');
    expect(wrapped.skillName).toBe('');
  });

  it('虚拟牌没有可变牌面', () => {
    const room = newRoom();
    const virtual = room.createVirtualCard('dummy', CardType.Trick, [entity(room)]);
    expect(() => room.wrappedCard(virtual)).toThrow('虚拟牌没有可变牌面');
  });
});

describe('setFlags 的语义（照 card.cpp:847-861）', () => {
  const flags = () => {
    const room = newRoom();
    return room.wrappedCard(entity(room));
  };

  it('普通旗标为追加', () => {
    const wrapped = flags();
    wrapped.setFlags('visible');
    expect(wrapped.hasFlag('visible')).toBe(true);
  });

  it('重复追加不产生第二条', () => {
    const wrapped = flags();
    wrapped.setFlags('visible');
    wrapped.setFlags('visible');
    expect([...wrapped.flags]).toEqual(['visible']);
  });

  it('空串什么都不做', () => {
    const wrapped = flags();
    wrapped.setFlags('');
    expect([...wrapped.flags]).toEqual([]);
  });

  it('「.」清空全部', () => {
    const wrapped = flags();
    wrapped.setFlags('a');
    wrapped.setFlags('b');
    wrapped.setFlags('.');
    expect([...wrapped.flags]).toEqual([]);
  });

  it('「-」前缀移除该旗标', () => {
    const wrapped = flags();
    wrapped.setFlags('visible');
    wrapped.setFlags('-visible');
    expect(wrapped.hasFlag('visible')).toBe(false);
  });

  it('移除不存在的旗标不报错', () => {
    const wrapped = flags();
    wrapped.setFlags('-nope');
    expect([...wrapped.flags]).toEqual([]);
  });

});

describe('reset 复位', () => {
  it('花色点数技名旗标全部回初值', () => {
    const room = newRoom();
    const wrapped = room.wrappedCard(entity(room));
    wrapped.suit = Suit.Heart;
    wrapped.number = 13;
    wrapped.skillName = 'wusheng';
    wrapped.setFlags('visible');

    wrapped.reset();
    expect(wrapped.suit).toBe(Suit.Spade);
    expect(wrapped.number).toBe(7);
    expect(wrapped.skillName).toBe('');
    expect([...wrapped.flags]).toEqual([]);
  });

  it('幂等', () => {
    const room = newRoom();
    const wrapped = room.wrappedCard(entity(room));
    wrapped.suit = Suit.Heart;
    wrapped.reset();
    wrapped.reset();
    expect(wrapped.suit).toBe(Suit.Spade);
  });

  it('独立于 Room 注册表也能用（纯类）', () => {
    const inner: Card = {
      id: 3,
      objectName: 'jink',
      suit: Suit.Diamond,
      number: 2,
      type: CardType.Basic,
    };
    const wrapped = new WrappedCard(3, inner);
    wrapped.number = 9;
    wrapped.reset();
    expect(wrapped.number).toBe(2);
  });
});

describe('Room.resetWrappedCard', () => {
  it('有牌面记录时复位', () => {
    const room = newRoom();
    const card = entity(room);
    room.wrappedCard(card).suit = Suit.Heart;
    room.resetWrappedCard(card.id);
    expect(room.wrappedCard(card).suit).toBe(Suit.Spade);
  });

  it('已经复位过再调一次不出问题', () => {
    const room = newRoom();
    const card = entity(room);
    room.wrappedCard(card).suit = Suit.Heart;
    room.resetWrappedCard(card.id);
    room.resetWrappedCard(card.id);
    expect(room.wrappedCard(card).suit).toBe(Suit.Spade);
  });

  it('未建过牌面时不动同一张牌的其它状态', () => {
    const room = newRoom();
    const card = entity(room);
    room.wrappedCard(card).skillName = 'wusheng';
    room.resetWrappedCard(999);
    expect(room.wrappedCard(card).skillName).toBe('wusheng');
  });

  it('从没建过牌面时不报错', () => {
    const room = newRoom();
    expect(() => room.resetWrappedCard(999)).not.toThrow();
  });
});
