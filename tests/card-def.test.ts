import { describe, expect, it } from 'vitest';
import { CardType, HandlingMethod, Player, Suit, defaultCardDef, cardDefOf, registerCardDef } from '../src/engine';
import type { CardDef } from '../src/engine';
import { Room } from '../src/engine/room';
import { AiAgent } from '../src/ai/ai-agent';
import { recorder } from './helpers';

const makePlayers = (count = 3) => {
  const room = new Room({ seed: 1, presenter: recorder() });
  const players: Player[] = [];
  for (let seat = 0; seat < count; seat++) {
    players.push(room.addPlayer(new Player(seat, seat, `P${seat}`, 4, new AiAgent())));
  }
  return { room, players };
};

    /** 只为传参造的探针牌：这些用例不关心 `card` 参数本身 */
const probeCard = (room: Room) => room.createCard('probe', Suit.Spade, 1, CardType.Basic);

const at = (players: Player[], index: number): Player => {
  const player = players[index];
  if (!player) throw new Error(`没有第 ${index} 号角色`);
  return player;
};

describe('HandlingMethod', () => {
  it('六个取值互不重复', () => {
    const values = Object.values(HandlingMethod);
    expect(values).toHaveLength(6);
    expect(new Set(values).size).toBe(6);
  });

  it('「使用」与「打出」是两个不同的值', () => {
    expect(HandlingMethod.Use).not.toBe(HandlingMethod.Response);
  });
});

describe('默认行为', () => {
  it('逐候选：未选过目标且候选不是自己 → 真', () => {
    const { players, room } = makePlayers();
    expect(defaultCardDef.targetFilter([], at(players, 1), at(players, 0), probeCard(room))).toBe(true);
  });

  it('逐候选：已经选过目标 → 假', () => {
    const { players, room } = makePlayers();
    expect(defaultCardDef.targetFilter([at(players, 1)], at(players, 2), at(players, 0), probeCard(room))).toBe(false);
  });

  it('逐候选：候选就是自己 → 假', () => {
    const { players, room } = makePlayers();
    expect(defaultCardDef.targetFilter([], at(players, 0), at(players, 0), probeCard(room))).toBe(false);
  });

  it('整组：目标不固定时空集合为假', () => {
    const { players } = makePlayers();
    expect(defaultCardDef.targetsFeasible([], at(players, 0))).toBe(false);
    expect(defaultCardDef.targetsFeasible([at(players, 1)], at(players, 0))).toBe(true);
  });

  it('整组：目标固定时空集合为真', () => {
    const { players } = makePlayers();
    const fixed: CardDef = { ...defaultCardDef, targetFixed: () => true };
    expect(fixed.targetsFeasible([], at(players, 0))).toBe(true);
  });

  it('其余默认项', async () => {
    const { room, players } = makePlayers();
    const self = at(players, 0);
    const other = at(players, 1);
    const card = room.createCard('slash', Suit.Spade, 7, CardType.Basic);

    // 默认「可主动使用」的含义就是「没被禁限」
    expect(defaultCardDef.isAvailable(self, card)).toBe(true);
    self.setCardLimitation(HandlingMethod.Use, 'slash', true);
    expect(defaultCardDef.isAvailable(self, card)).toBe(false);
    self.clearCardLimitation();
    expect(defaultCardDef.targetFixed()).toBe(false);
    expect(defaultCardDef.getHandlingMethod()).toBe(HandlingMethod.Use);
    await expect(
      defaultCardDef.onUse(room, { from: self, card, to: [other] }),
    ).resolves.toBeUndefined();
    await expect(
      defaultCardDef.onEffect(room, { from: self, to: other, card }),
    ).resolves.toBeUndefined();
  });
});

describe('注册表', () => {
  it('注册后取到自定义实现', () => {
    const custom: CardDef = { ...defaultCardDef, targetFixed: () => true };
    registerCardDef('test.custom-fixed', custom);
    expect(cardDefOf('test.custom-fixed')).toBe(custom);
    expect(cardDefOf('test.custom-fixed').targetFixed()).toBe(true);
  });

  it('未注册的牌型回退到同一个默认对象', () => {
    const a = cardDefOf('test.not-registered-a');
    const b = cardDefOf('test.not-registered-b');
    expect(a).toBe(defaultCardDef);
    expect(b).toBe(defaultCardDef);
  });

  it('可以只覆写一两个方法', () => {
    const partial: CardDef = { ...defaultCardDef, getHandlingMethod: () => HandlingMethod.Response };
    registerCardDef('test.partial', partial);
    expect(cardDefOf('test.partial').getHandlingMethod()).toBe(HandlingMethod.Response);
    // 没覆写的仍走默认
    expect(cardDefOf('test.partial').targetFixed()).toBe(false);
  });
});

describe('按牌型索引的两个场景', () => {
  it('同一牌型的不同实例共用一份定义', () => {
    const { room } = makePlayers();
    const spade = room.createCard('test.shared', Suit.Spade, 3, CardType.Basic);
    const heart = room.createCard('test.shared', Suit.Heart, 12, CardType.Basic);
    const def = { ...defaultCardDef, targetFixed: () => true };
    registerCardDef('test.shared', def);

    const defOf = (c: typeof spade) => cardDefOf(c.objectName);
    expect(defOf(spade)).toBe(defOf(heart));
    expect(defOf(spade)).toBe(def);
  });

  it('逐候选判断是纯函数，不改任何状态', () => {
    const { players, room } = makePlayers();
    const self = at(players, 0);
    const selected = [at(players, 1)];
    const snapshot = [...selected];

    const first = defaultCardDef.targetFilter(selected, at(players, 2), self, probeCard(room));
    const second = defaultCardDef.targetFilter(selected, at(players, 2), self, probeCard(room));

    expect(second).toBe(first);
    expect(selected).toEqual(snapshot);
  });
});
