import { describe, expect, it } from 'vitest';
import {
  CardType,
  Color,
  EquipSlot,
  Event,
  Frequency,
  MoveReason,
  MoveReasonMask,
  Place,
  Player,
  Suit,
  baseReason,
  breakDownCardMoves,
  buildStandardDeck,
  colorOf,
  defineSkill,
  forEachCard,
  fromPileAt,
  fromPlaceAt,
  mergeMoves,
  moveCardTo,
  moveCards,
  moveCardsAtomic,
  moveReason,
  obtainCard,
  separateMoves,
  spliceCard,
  throwCard,
} from '../src/engine';
import type { CardsMoveOneTimeStruct, CardsMoveStruct } from '../src/engine';
import { AiAgent } from '../src/ai/ai-agent';
import { Room } from '../src/engine/room';
import { recorder } from './helpers';

const newRoom = () => new Room({ seed: 1, presenter: recorder() });

const entity = (room: Room, name = 'slash') =>
  room.createCard(name, Suit.Spade, 7, CardType.Basic);

describe('Place 取值', () => {
  it('11 个值齐备且互不重复', () => {
    const values = Object.values(Place);
    expect(values).toHaveLength(11);
    expect(new Set(values).size).toBe(11);
  });

  it('顺序与参照仓库 player.h:84-88 一致', () => {
    expect(Object.values(Place)).toEqual([
      'hand',
      'equip',
      'delayedTrick',
      'judge',
      'special',
      'discardPile',
      'drawPile',
      'table',
      'unknown',
      'wuGu',
      'drawPileBottom',
    ]);
  });
});

describe('MoveReason 父子类掩码', () => {
  it('子类按掩码归入父类', () => {
    expect(baseReason(MoveReason.RuleDiscard)).toBe(MoveReason.Discard);
    expect(baseReason(MoveReason.Throw)).toBe(MoveReason.Discard);
    expect(baseReason(MoveReason.Dismantle)).toBe(MoveReason.Discard);
    expect(baseReason(MoveReason.Give)).toBe(MoveReason.GetCard);
    expect(baseReason(MoveReason.Turnover)).toBe(MoveReason.Show);
    expect(baseReason(MoveReason.NaturalEnter)).toBe(MoveReason.Put);
  });

  it('父类归到自己', () => {
    for (const parent of [
      MoveReason.Use,
      MoveReason.Response,
      MoveReason.Discard,
      MoveReason.Draw,
      MoveReason.GetCard,
      MoveReason.Show,
      MoveReason.Transfer,
      MoveReason.Put,
    ]) {
      expect(baseReason(parent)).toBe(parent);
    }
  });

  it('掩码是低四位', () => {
    expect(MoveReasonMask).toBe(0x0f);
    expect(MoveReason.Throw & MoveReasonMask).toBe(MoveReason.Discard);
  });
});

describe('无花色但定色的两值', () => {
  it('颜色查询能区分', () => {
    expect(colorOf(Suit.NoSuitRed)).toBe(Color.Red);
    expect(colorOf(Suit.NoSuitBlack)).toBe(Color.Black);
    expect(colorOf(Suit.NoSuit)).toBe(Color.Colorless);
  });

  it('原有的四花色不受影响', () => {
    expect(colorOf(Suit.Heart)).toBe(Color.Red);
    expect(colorOf(Suit.Diamond)).toBe(Color.Red);
    expect(colorOf(Suit.Spade)).toBe(Color.Black);
    expect(colorOf(Suit.Club)).toBe(Color.Black);
  });
});

describe('位置映射', () => {
  it('登记后正查得到区域与归属', () => {
    const room = newRoom();
    const player = room.addPlayer(new Player(0, 0, '甲', 4, new AiAgent()));
    const card = entity(room);
    room.setCardMapping(card.id, player, Place.Hand);
    expect(room.getCardPlace(card.id)).toBe(Place.Hand);
    expect(room.getCardOwner(card.id)).toBe(player);
  });

  it('无主的牌归属为空', () => {
    const room = newRoom();
    const card = entity(room);
    room.setCardMapping(card.id, undefined, Place.DiscardPile);
    expect(room.getCardOwner(card.id)).toBeUndefined();
    expect(room.getCardPlace(card.id)).toBe(Place.DiscardPile);
  });

  it('牌堆底归一为牌堆', () => {
    const room = newRoom();
    const card = entity(room);
    room.setCardMapping(card.id, undefined, Place.DrawPileBottom);
    expect(room.getCardPlace(card.id)).toBe(Place.DrawPile);
  });

  it('未登记的牌返回未知', () => {
    const room = newRoom();
    expect(room.getCardPlace(12345)).toBe(Place.Unknown);
    expect(room.getCardOwner(12345)).toBeUndefined();
  });

  it('虚拟牌恒返回未知', () => {
    const room = newRoom();
    const virtual = room.createVirtualCard('dummy', CardType.Trick, [entity(room)]);
    room.setCardMapping(virtual.id, undefined, Place.Table);
    expect(room.getCardPlace(virtual.id)).toBe(Place.Unknown);
  });

  it('重新登记覆盖旧值', () => {
    const room = newRoom();
    const player = room.addPlayer(new Player(0, 0, '甲', 4, new AiAgent()));
    const card = entity(room);
    room.setCardMapping(card.id, player, Place.Hand);
    room.setCardMapping(card.id, undefined, Place.DiscardPile);
    expect(room.getCardPlace(card.id)).toBe(Place.DiscardPile);
    expect(room.getCardOwner(card.id)).toBeUndefined();
  });

  it('setDrawPile 给每一张登记为牌堆', () => {
    const room = newRoom();
    const cards = [entity(room), entity(room), entity(room)];
    room.setDrawPile(cards);
    expect(room.deck).toHaveLength(3);
    for (const card of cards) {
      expect(room.getCardPlace(card.id)).toBe(Place.DrawPile);
      expect(room.getCardOwner(card.id)).toBeUndefined();
    }
  });

  it('洗回弃牌堆时把牌重新登记为牌堆', async () => {
    const room = newRoom();
    const player = room.addPlayer(new Player(0, 0, '甲', 4, new AiAgent()));
    const a = entity(room);
    const b = entity(room);
    player.hand.push(a, b);
    await room.discardCards(player, [a, b]);
    for (const card of [a, b]) expect(room.getCardPlace(card.id)).toBe(Place.DiscardPile);

    await room.drawCards(player, 1);

    expect(room.reshuffleCount).toBe(1);
    // 洗回之后两张都登记为牌堆，其中一张随即被摸进手牌
    expect([a, b].map((card) => room.getCardPlace(card.id)).sort()).toEqual([
      Place.DrawPile,
      Place.Hand,
    ]);
  });
});

describe('移动变换层', () => {
  const setup = () => {
    const room = newRoom();
    const a = room.addPlayer(new Player(0, 0, '甲', 4, new AiAgent()));
    const b = room.addPlayer(new Player(1, 1, '乙', 4, new AiAgent()));
    return { room, a, b };
  };

  it('只声明目标时来源从位置记录推断', () => {
    const { room, a } = setup();
    const card = entity(room);
    room.setDrawPile([card]);
    const moves = breakDownCardMoves(room, [
      { cardIds: [card.id], to: a, toPlace: Place.Hand, reason: moveReason(MoveReason.Draw) },
    ]);
    expect(moves).toHaveLength(1);
    expect(moves[0]?.fromPlace).toBe(Place.DrawPile);
    expect(moves[0]?.from).toBeUndefined();
  });

  it('来源区域不同的牌被拆成两组', () => {
    const { room, a, b } = setup();
    const inHand = entity(room);
    const onEquip = entity(room, 'Crossbow');
    room.setCardMapping(inHand.id, a, Place.Hand);
    room.setCardMapping(onEquip.id, a, Place.Equip);

    const moves = breakDownCardMoves(room, [
      {
        cardIds: [inHand.id, onEquip.id],
        to: b,
        toPlace: Place.DiscardPile,
        reason: moveReason(MoveReason.RuleDiscard),
      },
    ]);

    expect(moves).toHaveLength(2);
    expect(moves.map((m) => m.fromPlace).sort()).toEqual([Place.Equip, Place.Hand]);
    expect(moves.map((m) => m.cardIds.length)).toEqual([1, 1]);
  });

  it('来源与目标完全相同的牌被丢掉', () => {
    const { room, a } = setup();
    const card = entity(room);
    room.setCardMapping(card.id, a, Place.Hand);
    const moves = breakDownCardMoves(room, [
      { cardIds: [card.id], to: a, toPlace: Place.Hand, reason: moveReason(MoveReason.Use) },
    ]);
    expect(moves).toEqual([]);
  });

  it('同源不同来源区域合成一条，逐牌来源正确', () => {
    const { a, b } = setup();
    const moves = mergeMoves([
      {
        cardIds: [7],
        from: a,
        to: b,
        fromPlace: Place.Hand,
        toPlace: Place.DiscardPile,
        reason: moveReason(MoveReason.RuleDiscard),
      },
      {
        cardIds: [8],
        from: a,
        to: b,
        fromPlace: Place.Equip,
        toPlace: Place.DiscardPile,
        reason: moveReason(MoveReason.RuleDiscard),
      },
    ]);
    expect(moves).toHaveLength(1);
    expect(moves[0]?.cardIds).toEqual([7, 8]);
    expect(moves[0]?.fromPlaces).toEqual([Place.Hand, Place.Equip]);
    expect(moves[0]?.fromPileNames).toEqual(['', '']);
  });

  it('目标或落点不同则分成两条', () => {
    const { a, b } = setup();
    const base = {
      from: a,
      fromPlace: Place.Hand,
      to: b,
      toPlace: Place.DiscardPile,
      reason: moveReason(MoveReason.RuleDiscard),
    };
    expect(mergeMoves([{ ...base, cardIds: [1] }, { ...base, cardIds: [2] }])).toHaveLength(1);
    expect(
      mergeMoves([{ ...base, cardIds: [1] }, { ...base, cardIds: [2], toPlace: Place.Table }]),
    ).toHaveLength(2);
  });

  it('拆分与合并往返恒等', () => {
    setup();
    const original: CardsMoveStruct[] = [
      {
        cardIds: [3],
        fromPlace: Place.Hand,
        toPlace: Place.DiscardPile,
        reason: moveReason(MoveReason.RuleDiscard),
      },
      {
        cardIds: [4],
        fromPlace: Place.Equip,
        toPlace: Place.DiscardPile,
        reason: moveReason(MoveReason.RuleDiscard),
      },
    ];
    const roundTrip = separateMoves(mergeMoves(original));
    expect(roundTrip.map((m) => ({ ids: m.cardIds, place: m.fromPlace }))).toEqual([
      { ids: [3], place: Place.Hand },
      { ids: [4], place: Place.Equip },
    ]);
  });

  it('拆分时算出「移出后手牌恰空」', () => {
    const { room, a } = setup();
    const hand = [entity(room), entity(room)];
    a.hand.push(...hand);
    const [one] = mergeMoves([
      {
        cardIds: hand.map((c) => c.id),
        from: a,
        to: undefined,
        fromPlace: Place.Hand,
        toPlace: Place.DiscardPile,
        reason: moveReason(MoveReason.RuleDiscard),
      },
    ]);
    const moves = separateMoves([one!]);
    // 两张牌同组（拆分键不看逐卡重算值），组装完之后整组的手牌名册恰空
    expect(moves).toHaveLength(1);
    expect(moves[0]?.cardIds).toEqual(hand.map((c) => c.id));
    expect(moves[0]?.isLastHandcard).toBe(true);
  });

  it('手牌名册按来源玩家跨组共享', () => {
    const { room, a } = setup();
    const first = entity(room);
    const second = entity(room);
    a.hand.push(first, second);

    // 两条目标不同的请求 → 拆成两组，但共享同一份手牌名册
    const moves = separateMoves(
      mergeMoves([
        {
          cardIds: [first.id],
          from: a,
          to: undefined,
          fromPlace: Place.Hand,
          toPlace: Place.DiscardPile,
          reason: moveReason(MoveReason.RuleDiscard),
        },
        {
          cardIds: [second.id],
          from: a,
          to: undefined,
          fromPlace: Place.Hand,
          toPlace: Place.Table,
          reason: moveReason(MoveReason.RuleDiscard),
        },
      ]),
    );

    expect(moves).toHaveLength(2);
    // 第一组扣完还剩一张 → 不是最后手牌；第二组扣完才空
    expect(moves.map((m) => m.isLastHandcard)).toEqual([false, true]);
  });

  it('非手牌来源不算最后一张手牌', () => {
    const { a } = setup();
    a.hand.push(entity(newRoom()));
    const [one] = mergeMoves([
      {
        cardIds: [99],
        from: a,
        to: undefined,
        fromPlace: Place.Equip,
        toPlace: Place.DiscardPile,
        reason: moveReason(MoveReason.RuleDiscard),
      },
    ]);
    expect(separateMoves([one!]).map((m) => m.isLastHandcard)).toEqual([false]);
  });

  it('spliceCard 让三个并行数组同步删', () => {
    const { a } = setup();
    const [one] = mergeMoves([
      {
        cardIds: [1, 2, 3],
        from: a,
        to: undefined,
        fromPlace: Place.Hand,
        toPlace: Place.DiscardPile,
        reason: moveReason(MoveReason.RuleDiscard),
      },
    ]);
    spliceCard(one!, 1);
    expect(one!.cardIds).toEqual([1, 3]);
    expect(one!.fromPlaces).toHaveLength(2);
    expect(one!.fromPileNames).toHaveLength(2);
  });

  it('spliceCard 越界是空操作', () => {
    const { a } = setup();
    const [one] = mergeMoves([
      {
        cardIds: [1],
        from: a,
        to: undefined,
        fromPlace: Place.Hand,
        toPlace: Place.DiscardPile,
        reason: moveReason(MoveReason.RuleDiscard),
      },
    ]);
    spliceCard(one!, 5);
    expect(one!.cardIds).toEqual([1]);
  });

  it('forEachCard 逐张回调', () => {
    const { a } = setup();
    const [one] = mergeMoves([
      {
        cardIds: [4, 5],
        from: a,
        to: undefined,
        fromPlace: Place.Hand,
        toPlace: Place.DiscardPile,
        reason: moveReason(MoveReason.RuleDiscard),
      },
    ]);
    const seen: Array<[number, number]> = [];
    forEachCard(one!, (id, i) => seen.push([id, i]));
    expect(seen).toEqual([
      [4, 0],
      [5, 1],
    ]);
    expect(fromPlaceAt(one!, 0)).toBe(Place.Hand);
    expect(fromPileAt(one!, 0)).toBe('');
  });
});

describe('移动执行器', () => {
  const setup = () => {
    const room = newRoom();
    const a = room.addPlayer(new Player(0, 0, '甲', 4, new AiAgent()));
    const b = room.addPlayer(new Player(1, 1, '乙', 4, new AiAgent()));
    return { room, a, b };
  };

  const inHand = (room: Room, player: Player, name = 'slash') => {
    const card = entity(room, name);
    player.hand.push(card);
    room.setCardMapping(card.id, player, Place.Hand);
    return card;
  };

  const everywhere = (room: Room) => [
    ...room.players.flatMap((p) => [...p.hand, ...p.equips.values(), ...p.judgeZone]),
    ...room.deck,
    ...room.discardPile,
  ];

  it('手牌 → 桌面：只写位置记录，不落任何容器', async () => {
    const { room, a } = setup();
    const card = inHand(room, a);

    await moveCardsAtomic(room, {
      cardIds: [card.id],
      to: undefined,
      toPlace: Place.Table,
      reason: moveReason(MoveReason.Use),
    });

    expect(room.getCardPlace(card.id)).toBe(Place.Table);
    expect(a.hand).toHaveLength(0);
    expect(everywhere(room).map((c) => c.id)).not.toContain(card.id);
  });

  it('装备区 → 弃牌堆', async () => {
    const { room, a } = setup();
    const card = entity(room, 'Crossbow');
    a.equips.set(EquipSlot.Weapon, card);
    room.setCardMapping(card.id, a, Place.Equip);

    await moveCardsAtomic(room, {
      cardIds: [card.id],
      to: undefined,
      toPlace: Place.DiscardPile,
      reason: moveReason(MoveReason.Discard),
    });

    expect(a.equips.size).toBe(0);
    expect(room.discardPile.map((c) => c.id)).toEqual([card.id]);
    expect(room.getCardPlace(card.id)).toBe(Place.DiscardPile);
  });

  it('手牌 → 判定区：追加到尾部', async () => {
    const { room, a, b } = setup();
    const first = entity(room, 'indulgence');
    a.judgeZone.push(first);
    room.setCardMapping(first.id, a, Place.DelayedTrick);
    const second = inHand(room, b, 'lightning');

    await moveCardsAtomic(room, {
      cardIds: [second.id],
      to: a,
      toPlace: Place.DelayedTrick,
      reason: moveReason(MoveReason.Use),
    });

    expect(a.judgeZone.map((c) => c.id)).toEqual([first.id, second.id]);
    expect(b.hand).toHaveLength(0);
    expect(room.getCardOwner(second.id)).toBe(a);
  });

  it('移动原因与来源去向都进了两个事件', async () => {
    const { room, a, b } = setup();
    const card = inHand(room, a);
    const seen: Array<[string, CardsMoveOneTimeStruct]> = [];
    room.addRule(
      defineSkill({
        name: 'spy',
        events: [Event.BeforeCardsMove, Event.CardsMoveOneTime],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async (ev, payload) => {
          seen.push([ev, payload as CardsMoveOneTimeStruct]);
          return false;
        },
      }),
    );

    await moveCardsAtomic(room, {
      cardIds: [card.id],
      to: b,
      toPlace: Place.Hand,
      reason: moveReason(MoveReason.Give, { playerId: '甲' }),
    });

    expect(seen.map(([ev]) => ev)).toEqual([Event.BeforeCardsMove, Event.CardsMoveOneTime]);
    for (const [, payload] of seen) {
      expect(payload.cardIds).toEqual([card.id]);
      expect(payload.fromPlaces).toEqual([Place.Hand]);
      expect(payload.toPlace).toBe(Place.Hand);
      expect(payload.from).toBe(a);
      expect(payload.to).toBe(b);
      expect(payload.reason.reason).toBe(MoveReason.Give);
      expect(payload.reason.playerId).toBe('甲');
    }
  });

  it('来源与去向相同的牌不产生事件也不移动', async () => {
    const { room, a } = setup();
    const card = inHand(room, a);
    const returned = await moveCardsAtomic(room, {
      cardIds: [card.id],
      to: a,
      toPlace: Place.Hand,
      reason: moveReason(MoveReason.Give),
    });
    expect(returned).toHaveLength(0);
    expect(a.hand.map((c) => c.id)).toEqual([card.id]);
  });

  it('移入弃牌堆时复位被改过的牌面', async () => {
    const { room, a } = setup();
    const card = inHand(room, a);
    room.wrappedCard(card).suit = Suit.Heart;
    room.wrappedCard(card).setFlags('visible');

    await moveCardsAtomic(room, {
      cardIds: [card.id],
      to: undefined,
      toPlace: Place.DiscardPile,
      reason: moveReason(MoveReason.Discard),
    });

    expect(room.wrappedCard(card).suit).toBe(Suit.Spade);
    expect(room.wrappedCard(card).flags.size).toBe(0);
  });

  it('moveCardTo 传虚拟牌时展开实体子牌，虚拟牌不入堆', async () => {
    const { room, a, b } = setup();
    const one = inHand(room, a);
    const two = entity(room);
    a.hand.push(two);
    room.setCardMapping(two.id, a, Place.Hand);
    const virtual = room.createVirtualCard('dummy', CardType.Trick, [one, two]);

    await moveCardTo(room, virtual, b, Place.Hand, moveReason(MoveReason.Give));

    expect(b.hand.map((c) => c.id).sort()).toEqual([one.id, two.id].sort());
    expect(everywhere(room).map((c) => c.id)).not.toContain(virtual.id);
  });

  it('obtainCard 把牌交到目标手里', async () => {
    const { room, a, b } = setup();
    const card = entity(room);
    room.addToPile(Place.DiscardPile, card);
    room.setCardMapping(card.id, undefined, Place.DiscardPile);

    await obtainCard(room, b, card);

    expect(room.discardPile).toHaveLength(0);
    expect(b.hand.map((c) => c.id)).toEqual([card.id]);
    expect(room.getCardOwner(card.id)).toBe(b);
    expect(a.hand).toHaveLength(0);
  });
});

describe('两段式移动与弃置', () => {
  const setup = () => {
    const room = newRoom();
    const a = room.addPlayer(new Player(0, 0, '甲', 4, new AiAgent()));
    const b = room.addPlayer(new Player(1, 1, '乙', 4, new AiAgent()));
    return { room, a, b };
  };

  const inHand = (room: Room, player: Player, name = 'slash') => {
    const card = entity(room, name);
    player.hand.push(card);
    room.setCardMapping(card.id, player, Place.Hand);
    return card;
  };

  const spy = (room: Room, seen: string[]) =>
    room.addRule(
      defineSkill({
        name: 'spy',
        events: [Event.BeforeCardsMove, Event.CardsMoveOneTime],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async (ev) => {
          seen.push(ev);
          return false;
        },
      }),
    );

  it('两段各发一次拦截与一次完成', async () => {
    const { room, a, b } = setup();
    const card = inHand(room, a);
    const seen: string[] = [];
    spy(room, seen);

    await moveCards(room, {
      cardIds: [card.id],
      to: b,
      toPlace: Place.Hand,
      reason: moveReason(MoveReason.Give),
    });

    expect(seen).toEqual([
      Event.BeforeCardsMove,
      Event.CardsMoveOneTime,
      Event.BeforeCardsMove,
      Event.CardsMoveOneTime,
    ]);
  });

  it('第一段后牌在桌面中转区', async () => {
    const { room, a, b } = setup();
    const card = inHand(room, a);
    const seen: string[] = [];
    let placeAfterFirstLeg: Place | undefined;
    room.addRule(
      defineSkill({
        name: 'probe',
        events: [Event.CardsMoveOneTime],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async () => {
          seen.push('done');
          if (seen.length === 1) placeAfterFirstLeg = room.getCardPlace(card.id);
          return false;
        },
      }),
    );

    await moveCards(room, {
      cardIds: [card.id],
      to: b,
      toPlace: Place.Hand,
      reason: moveReason(MoveReason.Give),
    });

    expect(placeAfterFirstLeg).toBe(Place.Table);
    expect(room.getCardPlace(card.id)).toBe(Place.Hand);
  });

  it('第二段能改落点，且原始目标仍可查', async () => {
    const { room, a, b } = setup();
    const card = inHand(room, a);
    let beforeCount = 0;
    room.addRule(
      defineSkill({
        name: 'redirect',
        events: [Event.BeforeCardsMove],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async (_ev, payload) => {
          beforeCount += 1;
          if (beforeCount === 2) (payload as CardsMoveOneTimeStruct).toPlace = Place.DiscardPile;
          return false;
        },
      }),
    );

    const result = await moveCards(room, {
      cardIds: [card.id],
      to: b,
      toPlace: Place.Hand,
      reason: moveReason(MoveReason.Give),
    });

    expect(result[0]?.originTo).toBe(b);
    expect(result[0]?.originToPlace).toBe(Place.Hand);
    expect(room.getCardPlace(card.id)).toBe(Place.DiscardPile);
    expect(b.hand).toHaveLength(0);
  });

  it('弃置走两段：原区域 → 桌面 → 弃牌堆', async () => {
    const { room, a } = setup();
    const card = inHand(room, a);
    const seen: string[] = [];
    spy(room, seen);

    await throwCard(room, card, a);

    expect(seen).toEqual([
      Event.BeforeCardsMove,
      Event.CardsMoveOneTime,
      Event.BeforeCardsMove,
      Event.CardsMoveOneTime,
    ]);
    expect(a.hand).toHaveLength(0);
    expect(room.discardPile.map((c) => c.id)).toEqual([card.id]);
    expect(room.getCardPlace(card.id)).toBe(Place.DiscardPile);
  });

  it('弃置装备区的牌', async () => {
    const { room, a } = setup();
    const card = entity(room, 'Crossbow');
    a.equips.set(EquipSlot.Weapon, card);
    room.setCardMapping(card.id, a, Place.Equip);

    await throwCard(room, card, a);

    expect(a.equips.size).toBe(0);
    expect(room.discardPile.map((c) => c.id)).toEqual([card.id]);
  });

  it('弃置虚拟牌时展开实体子牌，虚拟牌自身不入弃牌堆', async () => {
    const { room, a } = setup();
    const one = inHand(room, a);
    const two = inHand(room, a);
    const virtual = room.createVirtualCard('dummy', CardType.Trick, [one, two]);

    await throwCard(room, virtual, a);

    expect(a.hand).toHaveLength(0);
    expect(room.discardPile.map((c) => c.id).sort()).toEqual([one.id, two.id].sort());
    expect(room.discardPile.map((c) => c.id)).not.toContain(virtual.id);
  });

  it('弃置多张时保持传入顺序', async () => {
    const { room, a } = setup();
    const first = inHand(room, a);
    const second = inHand(room, a);
    const third = inHand(room, a);

    for (const card of [first, second, third]) await throwCard(room, card, a);

    expect(room.discardPile.map((c) => c.id)).toEqual([first.id, second.id, third.id]);
  });
});

describe('BeforeCardsMove 的改写契约', () => {
  const setup = () => {
    const room = newRoom();
    const a = room.addPlayer(new Player(0, 0, '甲', 4, new AiAgent()));
    const b = room.addPlayer(new Player(1, 1, '乙', 4, new AiAgent()));
    return { room, a, b };
  };

  const inHand = (room: Room, player: Player, name = 'slash') => {
    const card = entity(room, name);
    player.hand.push(card);
    room.setCardMapping(card.id, player, Place.Hand);
    return card;
  };

  it('技能摘掉一张牌，该牌留在原处', async () => {
    const { room, a, b } = setup();
    const keep = inHand(room, a);
    const dropped = inHand(room, a);

    room.addRule(
      defineSkill({
        name: 'interceptor',
        events: [Event.BeforeCardsMove],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async (_ev, payload) => {
          const move = payload as CardsMoveOneTimeStruct;
          forEachCard(move, (id, i) => {
            if (id === dropped.id) spliceCard(move, i);
          });
          return false;
        },
      }),
    );

    await moveCardsAtomic(room, {
      cardIds: [keep.id, dropped.id],
      to: b,
      toPlace: Place.Hand,
      reason: moveReason(MoveReason.Give),
    });

    expect(b.hand.map((c) => c.id)).toEqual([keep.id]);
    expect(a.hand.map((c) => c.id)).toEqual([dropped.id]);
  });

  it('技能改落点，实体与完成事件都跟着变', async () => {
    const { room, a, b } = setup();
    const card = inHand(room, a);
    const completed: CardsMoveOneTimeStruct[] = [];

    room.addRule(
      defineSkill({
        name: 'redirect',
        events: [Event.BeforeCardsMove],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async (_ev, payload) => {
          (payload as CardsMoveOneTimeStruct).toPlace = Place.DiscardPile;
          return false;
        },
      }),
    );
    room.addRule(
      defineSkill({
        name: 'watcher',
        events: [Event.CardsMoveOneTime],
        frequency: Frequency.Compulsory,
        priority: 1,
        triggerable: () => [undefined],
        effect: async (_ev, payload) => {
          completed.push(payload as CardsMoveOneTimeStruct);
          return false;
        },
      }),
    );

    await moveCardsAtomic(room, {
      cardIds: [card.id],
      to: b,
      toPlace: Place.Hand,
      reason: moveReason(MoveReason.Give),
    });

    expect(b.hand).toHaveLength(0);
    expect(room.discardPile.map((c) => c.id)).toEqual([card.id]);
    expect(completed[0]?.toPlace).toBe(Place.DiscardPile);
  });

  it('两个技能都能改到同一次移动', async () => {
    const { room, a, b } = setup();
    const card = inHand(room, a);
    const completed: CardsMoveOneTimeStruct[] = [];

    for (const [name, flag] of [
      ['first', 'a'],
      ['second', 'b'],
    ] as const) {
      room.addRule(
        defineSkill({
          name,
          events: [Event.BeforeCardsMove],
          frequency: Frequency.Compulsory,
          triggerable: () => [undefined],
          effect: async (_ev, payload) => {
            const move = payload as CardsMoveOneTimeStruct;
            move.toPileName = `${move.toPileName}${flag}`;
            return false;
          },
        }),
      );
    }
    room.addRule(
      defineSkill({
        name: 'watcher',
        events: [Event.CardsMoveOneTime],
        frequency: Frequency.Compulsory,
        priority: 1,
        triggerable: () => [undefined],
        effect: async (_ev, payload) => {
          completed.push(payload as CardsMoveOneTimeStruct);
          return false;
        },
      }),
    );

    await moveCardsAtomic(room, {
      cardIds: [card.id],
      to: b,
      toPlace: Place.Hand,
      reason: moveReason(MoveReason.Give),
    });

    // 两个技能按注册序依次改到同一对象，痕迹累积；完成事件里能看到
    expect(completed[0]?.toPileName).toBe('ab');
    expect(b.hand.map((c) => c.id)).toEqual([card.id]);
  });

  it('技能在拦截事件里自行发起移动，不死循环', async () => {
    const { room, a, b } = setup();
    const trigger = inHand(room, a, 'Crossbow');
    const payload = inHand(room, a);

    room.addRule(
      defineSkill({
        name: 'nested',
        events: [Event.BeforeCardsMove],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async (_ev, move) => {
          const m = move as CardsMoveOneTimeStruct;
          // 自过滤两条都要有：① 不看自己发起的移动（否则无限递归）
          if (m.reason.skillName === 'nested') return false;
          // ② 只管自己关心的牌
          if (!m.cardIds.includes(trigger.id)) return false;
          forEachCard(m, (id, i) => {
            if (id === trigger.id) spliceCard(m, i);
          });
          await moveCardsAtomic(room, {
            cardIds: [trigger.id],
            from: a,
            fromPlace: Place.Hand,
            to: a,
            toPlace: Place.DelayedTrick,
            reason: moveReason(MoveReason.Use, { skillName: 'nested' }),
          });
          return false;
        },
      }),
    );

    await moveCardsAtomic(room, {
      cardIds: [trigger.id, payload.id],
      to: b,
      toPlace: Place.Hand,
      reason: moveReason(MoveReason.Give),
    });

    expect(a.judgeZone.map((c) => c.id)).toEqual([trigger.id]);
    expect(b.hand.map((c) => c.id)).toEqual([payload.id]);
  });
});

describe('容器与位置记录的一致性', () => {
  const setup = () => {
    const room = newRoom();
    for (const [seat, name] of ['甲', '乙'].entries()) {
      room.addPlayer(new Player(seat, seat, name, 4, new AiAgent()));
    }
    room.setDrawPile(buildStandardDeck(room, 20));
    // 本局已知的全部实体牌 id，用来做双向核对
    return { room, ids: room.deck.map((card) => card.id) };
  };

  const containerPlaces = (room: Room): Map<number, Place> => {
    const places = new Map<number, Place>();
    for (const player of room.players) {
      for (const card of player.hand) places.set(card.id, Place.Hand);
      for (const card of player.equips.values()) places.set(card.id, Place.Equip);
      for (const card of player.judgeZone) places.set(card.id, Place.DelayedTrick);
    }
    for (const card of room.deck) places.set(card.id, Place.DrawPile);
    for (const card of room.discardPile) places.set(card.id, Place.DiscardPile);
    return places;
  };

  /** 双向核对：容器 → 映射，以及 映射 → 容器（抓「幽灵记录」） */
  const expectConsistent = (room: Room, ids: readonly number[]) => {
    const inContainers = containerPlaces(room);

    for (const [id, place] of inContainers) {
      expect(room.getCardPlace(id)).toBe(place);
    }

    for (const id of ids) {
      const place = room.getCardPlace(id);
      const actual = inContainers.get(id);
      if (actual !== undefined) {
        expect(place).toBe(actual);
      } else if (place !== Place.Unknown) {
        // 不在任何容器里，就只能是「无容器」的区域；指向某个容器就是幽灵记录
        expect([Place.Table, Place.Judge, Place.Special]).toContain(place);
      }
    }
  };

  it('摸牌与弃牌若干轮之后仍然一致', async () => {
    const { room, ids } = setup();
    await room.runRounds(3);
    expectConsistent(room, ids);
  });

  it('把牌移到桌面后一致（牌不在任何容器里）', async () => {
    const { room, ids } = setup();
    const player = room.players[0]!;
    await room.drawCards(player, 2);
    const card = player.hand[0]!;

    await moveCardsAtomic(room, {
      cardIds: [card.id],
      from: player,
      fromPlace: Place.Hand,
      toPlace: Place.Table,
      reason: moveReason(MoveReason.Use),
    });

    expectConsistent(room, ids);
    expect(room.getCardPlace(card.id)).toBe(Place.Table);
  });

  it('牌堆摸空洗回之后仍然一致', async () => {
    const room = newRoom();
    const player = room.addPlayer(new Player(0, 0, '甲', 4, new AiAgent()));
    room.setDrawPile(buildStandardDeck(room, 3));
    // 固定 id 列表（不能断言时刻从容器现取，那样反向核对永远碰不到）
    const ids = room.deck.map((card) => card.id);

    await room.drawCards(player, 3);
    await room.discardCards(player, [...player.hand]);
    await room.drawCards(player, 3);

    expect(room.reshuffleCount).toBeGreaterThan(0);
    expectConsistent(room, ids);
  });
});

describe('玩家区域的三区存取', () => {
  const setup = () => {
    const room = newRoom();
    const a = room.addPlayer(new Player(0, 0, '甲', 4, new AiAgent()));
    return { room, a };
  };

  it('placeOf 认三区域，认不出返回 undefined', () => {
    const { room, a } = setup();
    const onHand = entity(room);
    const onEquip = entity(room, 'Crossbow');
    const onJudge = entity(room, 'indulgence');
    const nowhere = entity(room);
    a.hand.push(onHand);
    a.equips.set(EquipSlot.Weapon, onEquip);
    a.judgeZone.push(onJudge);

    expect(a.placeOf(onHand)).toBe(Place.Hand);
    expect(a.placeOf(onEquip)).toBe(Place.Equip);
    expect(a.placeOf(onJudge)).toBe(Place.DelayedTrick);
    expect(a.placeOf(nowhere)).toBeUndefined();
  });

  it('addCard 收手牌与判定区，判定区追加到尾', () => {
    const { room, a } = setup();
    const first = entity(room);
    const second = entity(room);
    const third = entity(room);
    a.addCard(first, Place.Hand);
    a.addCard(second, Place.DelayedTrick);
    a.addCard(third, Place.DelayedTrick);

    expect(a.hand.map((c) => c.id)).toEqual([first.id]);
    expect(a.judgeZone).toEqual([second, third]);
  });

  it('addCard 落装备区时，不是装备的牌被拒', () => {
    const { room, a } = setup();
    // phase14 起装备区能收牌了（按槽位安装）；拒的是「元数据表里查不到」的牌
    expect(() => a.addCard(entity(room), Place.Equip)).toThrow('不是装备');
  });

  it('addCard 拒绝非玩家区域', () => {
    const { room, a } = setup();
    expect(() => a.addCard(entity(room), Place.DrawPile)).toThrow('玩家区域不接受落点');
  });

  it('removeCard 三区域各删一张，不在里面是空操作', () => {
    const { room, a } = setup();
    const onHand = entity(room);
    const onEquip = entity(room, 'Crossbow');
    const onJudge = entity(room, 'indulgence');
    a.hand.push(onHand);
    a.equips.set(EquipSlot.Weapon, onEquip);
    a.judgeZone.push(onJudge);

    a.removeCard(onHand.id, Place.Hand);
    a.removeCard(onEquip.id, Place.Equip);
    a.removeCard(onJudge.id, Place.DelayedTrick);
    expect(a.hand).toHaveLength(0);
    expect(a.equips.size).toBe(0);
    expect(a.judgeZone).toHaveLength(0);

    expect(() => a.removeCard(9999, Place.Hand)).not.toThrow();
    expect(() => a.removeCard(9999, Place.Equip)).not.toThrow();
  });

  it('removeCard 拒绝非玩家区域', () => {
    const { a } = setup();
    expect(() => a.removeCard(1, Place.DiscardPile)).toThrow('玩家区域不接受来源');
  });
});

describe('位置映射的其它边界', () => {
  const setup = () => {
    const room = newRoom();
    const a = room.addPlayer(new Player(0, 0, '甲', 4, new AiAgent()));
    const b = room.addPlayer(new Player(1, 1, '乙', 4, new AiAgent()));
    return { room, a, b };
  };

  it('来源相同、目标不同的两个请求不会被并成一组', () => {
    const { room, a, b } = setup();
    const toHand = entity(room);
    const toPile = entity(room);
    room.setCardMapping(toHand.id, a, Place.Hand);
    room.setCardMapping(toPile.id, a, Place.Hand);

    const moves = breakDownCardMoves(room, [
      {
        cardIds: [toHand.id],
        to: b,
        toPlace: Place.Hand,
        reason: moveReason(MoveReason.Give),
      },
      {
        cardIds: [toPile.id],
        toPlace: Place.DiscardPile,
        reason: moveReason(MoveReason.Discard),
      },
    ]);

    expect(moves).toHaveLength(2);
    expect(moves.map((m) => m.toPlace).sort()).toEqual([Place.DiscardPile, Place.Hand]);
    expect(moves.map((m) => m.cardIds.length)).toEqual([1, 1]);
    expect(moves.map((m) => m.cardIds[0]).sort()).toEqual([toHand.id, toPile.id].sort());
  });

  it('来源区域以位置记录为准，调用方传错也不会摘错容器', async () => {
    const { room, a, b } = setup();
    const card = entity(room, 'Crossbow');
    a.equips.set(EquipSlot.Weapon, card);
    room.setCardMapping(card.id, a, Place.Equip);

    const wrong = {
      cardIds: [card.id],
      from: a,
      fromPlace: Place.Hand, // 故意传错
      to: b,
      toPlace: Place.Hand,
      reason: moveReason(MoveReason.Give),
    };

    expect(breakDownCardMoves(room, [wrong])[0]?.fromPlace).toBe(Place.Equip);

    await moveCardsAtomic(room, wrong);

    expect(a.equips.size).toBe(0);
    expect(a.hand).toHaveLength(0);
    expect(b.hand.map((c) => c.id)).toEqual([card.id]);
  });
});

describe('确定性的牌身份层面核验', () => {
  it('同种子两局的牌堆、手牌、弃牌堆逐项一致', async () => {
    const run = async () => {
      const room = new Room({ seed: 77, presenter: recorder() });
      for (const [seat, name] of ['甲', '乙', '丙'].entries()) {
        room.addPlayer(new Player(seat, seat, name, 4, new AiAgent()));
      }
      room.setDrawPile(buildStandardDeck(room));
      await room.runRounds(3);
      return {
        deck: room.deck.map((c) => c.id),
        hands: room.players.map((p) => p.hand.map((c) => c.id)),
        discard: room.discardPile.map((c) => c.id),
      };
    };

    const first = await run();
    const second = await run();
    expect(first.deck.length + first.discard.length).toBeGreaterThan(0);
    expect(second).toEqual(first);
  });
});

describe('isLastHandcard 的边界', () => {
  const setup = () => {
    const room = newRoom();
    const a = room.addPlayer(new Player(0, 0, '甲', 4, new AiAgent()));
    const b = room.addPlayer(new Player(1, 1, '乙', 4, new AiAgent()));
    return { room, a, b };
  };

  const watch = (room: Room, sink: CardsMoveOneTimeStruct[]) =>
    room.addRule(
      defineSkill({
        name: 'watch',
        events: [Event.CardsMoveOneTime],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async (_ev, payload) => {
          sink.push(payload as CardsMoveOneTimeStruct);
          return false;
        },
      }),
    );

  it('摸牌（无来源玩家）不算最后一张手牌', async () => {
    const { room, a } = setup();
    room.setDrawPile(buildStandardDeck(room, 5));
    const seen: CardsMoveOneTimeStruct[] = [];
    watch(room, seen);

    await room.drawCards(a, 1);

    expect(seen[0]?.from).toBeUndefined();
    expect(seen[0]?.isLastHandcard).toBe(false);
  });

  it('弃置的两段都不误报（手里还有别的牌）', async () => {
    const { room, a } = setup();
    room.setDrawPile(buildStandardDeck(room, 5));
    await room.drawCards(a, 2);
    const card = a.hand[0]!;
    const seen: CardsMoveOneTimeStruct[] = [];
    watch(room, seen);

    await throwCard(room, card, a);

    expect(seen).toHaveLength(2);
    for (const move of seen) {
      expect(move.from).toBe(a);
      expect(move.isLastHandcard).toBe(false);
    }
  });

  it('手牌名册被前一组扣空后，同源的另一组不再算最后手牌', () => {
    const { room, a } = setup();
    const onHand = entity(room);
    const onEquip = entity(room, 'Crossbow');
    a.hand.push(onHand);
    a.equips.set(EquipSlot.Weapon, onEquip);

    room.setCardMapping(onHand.id, a, Place.Hand);
    room.setCardMapping(onEquip.id, a, Place.Equip);

    // 走完整变换链：逐牌来源区域由位置记录得出，合并后逐牌记在 fromPlaces[]
    const moves = separateMoves(
      mergeMoves(
        breakDownCardMoves(room, [
          {
            cardIds: [onHand.id, onEquip.id],
            from: a,
            toPlace: Place.DiscardPile,
            reason: moveReason(MoveReason.RuleDiscard),
          },
        ]),
      ),
    );

    // 两张牌各自的来源区域不同（手牌 / 装备区），拆成两组
    expect(moves).toHaveLength(2);
    expect(moves.map((m) => m.fromPlace)).toEqual([Place.Hand, Place.Equip]);
    expect(moves.map((m) => m.isLastHandcard)).toEqual([true, false]);
  });
});
