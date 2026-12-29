import { describe, expect, it } from 'vitest';
import {
  CardType,
  Event,
  Frequency,
  Place,
  Player,
  Suit,
  defaultCardDef,
  defineSkill,
  registerCardDef,
} from '../src/engine';
import type { CardDef, CardEffectStruct } from '../src/engine';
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

const at = (players: Player[], index: number): Player => {
  const player = players[index];
  if (!player) throw new Error(`没有第 ${index} 号角色`);
  return player;
};

const inHand = (room: Room, player: Player, name = 'slash') => {
  const card = room.createCard(name, Suit.Spade, 7, CardType.Basic);
  player.hand.push(card);
  room.setCardMapping(card.id, player, Place.Hand);
  return card;
};

/** 目标不固定、最多两个目标的牌型（造「一张牌打多个目标」的局面） */
const twoTargetDef = (over: Partial<CardDef> = {}): CardDef => ({
  ...defaultCardDef,
  targetFilter: (selected, candidate, self) => candidate !== self && selected.length < 2,
  ...over,
});

describe('单目标结算', () => {
  it('没被拦截时生效并返回真，onEffect 被调用一次', async () => {
    const { room, players } = makePlayers(2);
    const a = at(players, 0);
    const b = at(players, 1);
    const calls: string[] = [];
    registerCardDef('test-effected', {
      ...twoTargetDef(),
      onEffect: async (_room, effect) => {
        calls.push(effect.to.name);
      },
    });

    const card = inHand(room, a, 'test-effected');
    const effected = await room.cardEffect({ from: a, to: b, card });

    expect(effected).toBe(true);
    expect(calls).toEqual(['P1']);
  });

  it('技能把负载置为已无效时跳过 onEffect 并返回假', async () => {
    const { room, players } = makePlayers(2);
    const a = at(players, 0);
    const b = at(players, 1);
    const calls: string[] = [];
    registerCardDef('test-nullified', {
      ...twoTargetDef(),
      onEffect: async () => {
        calls.push('effected');
      },
    });
    room.addRule(
      defineSkill({
        name: 'pre-nullify',
        events: [Event.CardEffected],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async (_ev, payload) => {
          payload.nullified = true;
          return false;
        },
      }),
    );

    const card = inHand(room, a, 'test-nullified');
    const effected = await room.cardEffect({ from: a, to: b, card });

    expect(effected).toBe(false);
    expect(calls).toEqual([]);
  });

  it('生效前的通知早于 onEffect', async () => {
    const { room, players } = makePlayers(2);
    const a = at(players, 0);
    const b = at(players, 1);
    const order: string[] = [];
    registerCardDef('test-order', {
      ...twoTargetDef(),
      onEffect: async () => {
        order.push('onEffect');
      },
    });
    room.addRule(
      defineSkill({
        name: 'spy-effected',
        events: [Event.CardEffected],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async () => {
          order.push('CardEffected');
          return false;
        },
      }),
    );

    const card = inHand(room, a, 'test-order');
    await room.cardEffect({ from: a, to: b, card });

    expect(order).toEqual(['CardEffected', 'onEffect']);
  });

  it('事件返回「打断」不影响判定，只看负载字段', async () => {
    const { room, players } = makePlayers(2);
    const a = at(players, 0);
    const b = at(players, 1);
    const calls: string[] = [];
    registerCardDef('test-interrupt', {
      ...twoTargetDef(),
      onEffect: async () => {
        calls.push('effected');
      },
    });
    room.addRule(
      defineSkill({
        name: 'interrupt-without-nullify',
        events: [Event.CardEffected],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async () => true,
      }),
    );

    const card = inHand(room, a, 'test-interrupt');
    const effected = await room.cardEffect({ from: a, to: b, card });

    expect(effected).toBe(true);
    expect(calls).toEqual(['effected']);
  });

  it('一次只结算一个目标：调两次各管各的', async () => {
    const { room, players } = makePlayers(3);
    const a = at(players, 0);
    const b = at(players, 1);
    const c = at(players, 2);
    const calls: string[] = [];
    registerCardDef('test-one-each', {
      ...twoTargetDef(),
      onEffect: async (_room, effect) => {
        calls.push(effect.to.name);
      },
    });

    const card = inHand(room, a, 'test-one-each');
    const first = await room.cardEffect({ from: a, to: b, card });
    const second = await room.cardEffect({ from: a, to: c, card });

    expect([first, second]).toEqual([true, true]);
    expect(calls).toEqual(['P1', 'P2']);
  });

});

describe('可否被抵消的声明', () => {
  it('未声明时视为不可被抵消，且判定未抵消', async () => {
    const { room, players } = makePlayers(2);
    const a = at(players, 0);
    const b = at(players, 1);
    const card = inHand(room, a);

    expect(defaultCardDef.isCancelable?.({ from: a, to: b, card })).toBe(false);
    await expect(room.isCanceled({ from: a, to: b, card })).resolves.toBe(false);
  });

  it('覆写为真时声明成立；全场没人有无懈时判定为未抵消', async () => {
    const { room, players } = makePlayers(2);
    const a = at(players, 0);
    const b = at(players, 1);
    const def: CardDef = { ...defaultCardDef, isCancelable: () => true };
    registerCardDef('test-cancelable', def);

    const card = inHand(room, a, 'test-cancelable');
    const effect: CardEffectStruct = { from: a, to: b, card };
    expect(def.isCancelable?.(effect)).toBe(true);
    // 现在是真的会问一圈无懈可击了：这两个玩家手里都没有 → 未抵消
    await expect(room.isCanceled(effect)).resolves.toBe(false);
  });

  it('逐目标成立：同一张牌对不同目标结论可以不同', () => {
    const { room, players } = makePlayers(2);
    const a = at(players, 0);
    const b = at(players, 1);
    const card = inHand(room, a);
    const def: CardDef = {
      ...defaultCardDef,
      isCancelable: (effect) => effect.to !== a,
    };

    expect(def.isCancelable?.({ from: a, to: b, card })).toBe(true);
    expect(def.isCancelable?.({ from: a, to: a, card })).toBe(false);
  });
});

describe('接进用牌主流程', () => {
  it('生效事件逐目标各一次', async () => {
    const { room, players } = makePlayers(4);
    const a = at(players, 0);
    room.currentPlayer = a;
    registerCardDef('test-two-a', twoTargetDef());
    let count = 0;
    room.addRule(
      defineSkill({
        name: 'count-effected',
        events: [Event.CardEffected],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async () => {
          count += 1;
          return false;
        },
      }),
    );

    const card = inHand(room, a, 'test-two-a');
    await room.useCard({ from: a, card, to: [at(players, 1), at(players, 2)] });

    expect(count).toBe(2);
  });

  it('第一个目标被取消，第二个照常结算', async () => {
    const { room, players } = makePlayers(4);
    const a = at(players, 0);
    const b = at(players, 1);
    room.currentPlayer = a;
    const calls: string[] = [];
    registerCardDef('test-two-b', twoTargetDef({ onEffect: async (_room, e) => void calls.push(e.to.name) }));
    room.addRule(
      defineSkill({
        name: 'nullify-first',
        events: [Event.CardEffected],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async (_ev, payload) => {
          if (payload.to === b) payload.nullified = true;
          return false;
        },
      }),
    );

    const card = inHand(room, a, 'test-two-b');
    await room.useCard({ from: a, card, to: [b, at(players, 2)] });

    expect(calls).toEqual(['P2']);
  });

  it('全部目标被取消时牌照常进弃牌堆，主流程照常走完', async () => {
    const { room, players } = makePlayers(3);
    const a = at(players, 0);
    const b = at(players, 1);
    room.currentPlayer = a;
    const calls: string[] = [];
    registerCardDef('test-two-c', twoTargetDef({ onEffect: async () => void calls.push('effected') }));
    const seen: string[] = [];
    room.addRule(
      defineSkill({
        name: 'nullify-all',
        events: [Event.CardEffected],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async (_ev, payload) => {
          payload.nullified = true;
          return false;
        },
      }),
    );
    room.addRule(
      defineSkill({
        name: 'spy-finished',
        events: [Event.CardFinished],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async (ev) => {
          seen.push(ev);
          return false;
        },
      }),
    );

    const card = inHand(room, a, 'test-two-c');
    await room.useCard({ from: a, card, to: [b] });

    expect(calls).toEqual([]);
    expect(seen).toEqual([Event.CardFinished]);
    expect(room.discardPile.map((c) => c.id)).toEqual([card.id]);
  });
});
