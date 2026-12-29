import { describe, expect, it } from 'vitest';
import { CardType, HandlingMethod, Phase, Player, Suit } from '../src/engine';
import type { Card } from '../src/engine';
import { Room } from '../src/engine/room';
import { AiAgent } from '../src/ai/ai-agent';
import { recorder } from './helpers';

const setup = () => {
  const room = new Room({ seed: 1, presenter: recorder() });
  const player = room.addPlayer(new Player(0, 0, '甲', 4, new AiAgent()));
  const slash = room.createCard('slash', Suit.Spade, 7, CardType.Basic);
  const jink = room.createCard('jink', Suit.Heart, 2, CardType.Basic);
  return { room, player, slash, jink };
};

describe('登记与查询', () => {
  it('登记后即生效', () => {
    const { player, slash, jink } = setup();
    player.setCardLimitation(HandlingMethod.Use, 'slash', true);

    expect(player.isCardLimited(slash, HandlingMethod.Use)).toBe(true);
    expect(player.isCardLimited(jink, HandlingMethod.Use)).toBe(false);
  });

  it('未登记的牌型为未禁止', () => {
    const { player, slash } = setup();
    expect(player.isCardLimited(slash, HandlingMethod.Use)).toBe(false);
  });

  it('处理方式为「无」时恒为未禁止', () => {
    const { player, slash } = setup();
    player.setCardLimitation(HandlingMethod.Use, 'slash', true);
    player.setCardLimitation(HandlingMethod.Use, '.', false);
    expect(player.isCardLimited(slash, HandlingMethod.None)).toBe(false);
  });

  it('每种处理方式互相独立', () => {
    const { player, slash } = setup();
    player.setCardLimitation(HandlingMethod.Use, 'slash', true);

    expect(player.isCardLimited(slash, HandlingMethod.Use)).toBe(true);
    expect(player.isCardLimited(slash, HandlingMethod.Response)).toBe(false);
    expect(player.isCardLimited(slash, HandlingMethod.Discard)).toBe(false);
  });

  it('表达式可以覆盖牌型类别与花色点数', () => {
    const { room, player } = setup();
    player.setCardLimitation(HandlingMethod.Use, 'basic||~5', true);

    expect(player.isCardLimited(room.createCard('slash', Suit.Club, 3, CardType.Basic), HandlingMethod.Use)).toBe(true);
    expect(player.isCardLimited(room.createCard('slash', Suit.Club, 9, CardType.Basic), HandlingMethod.Use)).toBe(false);
    expect(player.isCardLimited(room.createCard('duel', Suit.Club, 3, CardType.Trick), HandlingMethod.Use)).toBe(false);
  });

  it('登记时表达式写错立刻抛错', () => {
    const { player } = setup();
    expect(() => player.setCardLimitation(HandlingMethod.Use, 'slash|spade|5|hand')).toThrow(
      /位置段/,
    );
    expect(() => player.setCardLimitation(HandlingMethod.Use, 'slash||99')).toThrow(/点数段/);
  });
});

describe('清除', () => {
  it('只清本回合的，永久的仍生效', () => {
    const { player, slash } = setup();
    player.setCardLimitation(HandlingMethod.Use, 'slash', true);
    player.setCardLimitation(HandlingMethod.Use, 'jink', false);

    player.clearCardLimitation(true);

    expect(player.isCardLimited(slash, HandlingMethod.Use)).toBe(false);
    expect(player.isCardLimited(player.room.createCard('jink', Suit.Heart, 2, CardType.Basic), HandlingMethod.Use))
      .toBe(true);
  });

  it('不传参数时清全部（照参照 player.h:275 的默认参数）', () => {
    const { room, player, slash } = setup();
    const jink = room.createCard('jink', Suit.Heart, 2, CardType.Basic);
    player.setCardLimitation(HandlingMethod.Use, 'slash', true);
    player.setCardLimitation(HandlingMethod.Use, 'jink', false);

    player.clearCardLimitation();

    expect(player.isCardLimited(slash, HandlingMethod.Use)).toBe(false);
    expect(player.isCardLimited(jink, HandlingMethod.Use)).toBe(false);
  });

  it('空表达式不会禁掉一切', () => {
    const { player, slash } = setup();
    // 空子式不命中任何牌——零因子不能因为 every([]) 恒真就变成「命中一切」
    player.setCardLimitation(HandlingMethod.Use, '', true);
    expect(player.isCardLimited(slash, HandlingMethod.Use)).toBe(false);
  });
});

describe('与出牌历史互不影响', () => {
  it('两者各管各的', () => {
    const { player, slash } = setup();
    player.phase = Phase.Play;

    player.addHistory('slash');
    player.setCardLimitation(HandlingMethod.Use, 'jink', true);

    // 加了禁限不影响计数
    expect(player.usedTimes('slash')).toBe(1);
    expect(player.isCardLimited(slash, HandlingMethod.Use)).toBe(false);

    // 计数也不影响禁限
    const jink = player.room.createCard('jink', Suit.Heart, 2, CardType.Basic);
    expect(player.isCardLimited(jink, HandlingMethod.Use)).toBe(true);

    // 清禁限不动计数
    player.clearCardLimitation();
    expect(player.usedTimes('slash')).toBe(1);
  });

  it('清历史不动禁限', () => {
    const { player, slash } = setup();
    player.setCardLimitation(HandlingMethod.Use, 'slash', true);
    player.clearHistory();
    expect(player.isCardLimited(slash, HandlingMethod.Use)).toBe(true);
  });
});

describe('查询不改状态', () => {
  it('反复查询结果一致', () => {
    const { player, slash } = setup();
    player.setCardLimitation(HandlingMethod.Use, 'slash', true);
    const snapshot = [...player.cardLimitation.keys()];

    expect(player.isCardLimited(slash, HandlingMethod.Use)).toBe(true);
    expect(player.isCardLimited(slash, HandlingMethod.Use)).toBe(true);
    expect([...player.cardLimitation.keys()]).toEqual(snapshot);
  });

  it('虚拟牌也能被禁限表达式匹配', () => {
    const { room, player } = setup();
    player.setCardLimitation(HandlingMethod.Use, 'dummy|red', true);

    const red = room.createCard('slash', Suit.Heart, 3, CardType.Basic);
    const red2 = room.createCard('slash', Suit.Diamond, 4, CardType.Basic);
    const virtual: Card = room.createVirtualCard('dummy', CardType.Trick, [red, red2]);

    expect(player.isCardLimited(virtual, HandlingMethod.Use)).toBe(true);
  });
});
