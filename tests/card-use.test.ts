import { describe, expect, it } from 'vitest';
import {
  CardType,
  CardUseReason,
  EquipSlot,
  Event,
  Frequency,
  HandlingMethod,
  MoveReason,
  Phase,
  Place,
  Player,
  Suit,
  canSelectTarget,
  cardDefOf,
  defaultCardDef,
  defineSkill,
  registerCardDef,
  sortByActionOrder,
} from '../src/engine';
import type { CardDef, CardUseStruct } from '../src/engine';
import { moveCardsAtomic } from '../src/engine/card-moves';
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

const equip = (room: Room, player: Player, name: string, slot: EquipSlot) => {
  const card = room.createCard(name, Suit.Spade, 7, CardType.Equip);
  player.equips.set(slot, card);
  room.setCardMapping(card.id, player, Place.Equip);
  return card;
};

/** 挂一个记录用牌事件（含目标数）的房间规则 */
const spyUseEvents = (room: Room, seen: string[]) => {
  room.addRule(
    defineSkill({
      name: 'spy-use',
      events: [
        Event.PreCardUsed,
        Event.CardUsed,
        Event.TargetChoosing,
        Event.TargetConfirming,
        Event.TargetChosen,
        Event.TargetConfirmed,
        Event.CardFinished,
      ],
      frequency: Frequency.Compulsory,
      triggerable: () => [undefined],
      effect: async (ev, payload) => {
        // `payload` 已被 defineSkill 收窄成 CardUseStruct（编译期），这里顺带运行时确认
        seen.push(`${ev}:${payload.to.length}`);
        return false;
      },
    }),
  );
};

/** 目标不固定、最多两个目标的牌型（造「一张牌打多个目标」的局面） */
const twoTargetDef = (onEffect: (name: string) => void): CardDef => ({
  ...defaultCardDef,
  targetFilter: (selected, candidate, self) => candidate !== self && selected.length < 2,
  onEffect: async (_room, effect) => {
    onEffect(effect.to.name);
  },
});

describe('用牌事件的类型面', () => {
  it('七个事件都能收到，payload 收窄为 CardUseStruct', async () => {
    const { room, players } = makePlayers(2);
    const a = at(players, 0);
    const b = at(players, 1);
    const seen: string[] = [];
    spyUseEvents(room, seen);

    const card = inHand(room, a);
    await room.useCard({ from: a, card, to: [b] });

    expect(seen).toEqual([
      `${Event.PreCardUsed}:1`,
      `${Event.CardUsed}:1`,
      `${Event.TargetChoosing}:1`,
      `${Event.TargetConfirming}:1`,
      `${Event.TargetChosen}:1`,
      `${Event.TargetConfirmed}:1`,
      `${Event.TargetConfirmed}:1`,
      `${Event.CardFinished}:1`,
    ]);
  });

  it('CardUseStruct 的 reason 原样带进事件负载，不参与结算', async () => {
    const { room, players } = makePlayers(2);
    const a = at(players, 0);
    const b = at(players, 1);
    const card = inHand(room, a);

    let seen: CardUseReason | undefined;
    room.addRule(
      defineSkill({
        name: 'spy-reason',
        events: [Event.CardUsed],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async (_ev, payload) => {
          seen = payload.reason;
          return false;
        },
      }),
    );

    await room.useCard({ from: a, card, to: [b], reason: CardUseReason.Play });

    expect(seen).toBe(CardUseReason.Play);
    expect(room.discardPile.map((c) => c.id)).toEqual([card.id]);
  });

  it('不改写调用方传入的 CardUseStruct', async () => {
    const { room, players } = makePlayers(3);
    const a = at(players, 0);
    room.currentPlayer = a;
    registerCardDef('test-two', twoTargetDef(() => {}));

    const use: CardUseStruct = {
      from: a,
      card: inHand(room, a, 'test-two'),
      to: [at(players, 2), at(players, 1)],
    };
    await room.useCard(use);

    // 内部会排序，但排序的是副本
    expect(use.to.map((p) => p.name)).toEqual(['P2', 'P1']);
  });

  it('runTurn 期间 currentPlayer 有值，回合结束复位', async () => {
    const { room, players } = makePlayers(2);
    const seen: Array<string | undefined> = [];
    room.addRule(
      defineSkill({
        name: 'spy-current',
        events: [Event.TurnEnd],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async () => {
          seen.push(room.currentPlayer?.name);
          return false;
        },
      }),
    );

    await room.runRounds(2);
    // TurnEnd 在回合内发出，此时 currentPlayer 仍是本人
    expect(seen).toEqual([players[0]?.name, players[1]?.name, players[0]?.name, players[1]?.name]);
    expect(room.currentPlayer).toBeUndefined();
  });
});

describe('目标排序', () => {
  it('从当前回合玩家起按座位顺时针', () => {
    const { room, players } = makePlayers(5);
    room.currentPlayer = at(players, 2);

    const sorted = sortByActionOrder(room, [at(players, 0), at(players, 3), at(players, 4)]);
    expect(sorted.map((p) => p.name)).toEqual(['P3', 'P4', 'P0']);
  });

  it('不在回合里时退化成座位序', () => {
    const { room, players } = makePlayers(3);
    const sorted = sortByActionOrder(room, [at(players, 2), at(players, 0), at(players, 1)]);
    expect(sorted.map((p) => p.name)).toEqual(['P0', 'P1', 'P2']);
  });
});

describe('禁止指定', () => {
  it('没有技能提供判据时恒为假', () => {
    const { room, players } = makePlayers(2);
    expect(room.isProhibited(at(players, 0), at(players, 1))).toBe(false);
  });

  it('技能可以禁止某一对组合，别的不受影响', () => {
    const { room, players } = makePlayers(3);
    const a = at(players, 0);
    const b = at(players, 1);
    const c = at(players, 2);
    a.addSkill(
      defineSkill({
        name: 'no-b',
        events: [Event.TurnEnd],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        isProhibited: (source, target) => source === a && target === b,
      }),
    );

    expect(room.isProhibited(a, b)).toBe(true);
    expect(room.isProhibited(a, c)).toBe(false);
    expect(room.isProhibited(c, b)).toBe(false);
  });
});

describe('引擎侧目标校验', () => {
  it('不可选中的单个目标：抛错且不发任何用牌事件', async () => {
    const { room, players } = makePlayers(2);
    const a = at(players, 0);
    const seen: string[] = [];
    spyUseEvents(room, seen);

    const card = inHand(room, a);
    await expect(room.useCard({ from: a, card, to: [a] })).rejects.toThrow(/不能指定 P0/);
    expect(seen).toEqual([]);
    expect(room.getCardPlace(card.id)).toBe(Place.Hand);
  });

  it('整组目标不成立（不固定却为空）：抛错且不发任何用牌事件', async () => {
    const { room, players } = makePlayers(2);
    const a = at(players, 0);
    const seen: string[] = [];
    spyUseEvents(room, seen);

    const card = inHand(room, a);
    await expect(room.useCard({ from: a, card, to: [] })).rejects.toThrow(/目标集合不成立/);
    expect(seen).toEqual([]);
    expect(room.getCardPlace(card.id)).toBe(Place.Hand);
  });

  it('目标固定时空目标集合通过校验', async () => {
    const { room, players } = makePlayers(2);
    const a = at(players, 0);
    registerCardDef('test-fixed-empty', { ...defaultCardDef, targetFixed: () => true });

    const card = inHand(room, a, 'test-fixed-empty');
    await expect(room.useCard({ from: a, card, to: [] })).resolves.toBeUndefined();
    expect(room.getCardPlace(card.id)).toBe(Place.DiscardPile);
  });

  it('已阵亡的角色不能被指定：抛错且不发任何用牌事件', async () => {
    const { room, players } = makePlayers(2);
    const a = at(players, 0);
    const b = at(players, 1);
    b.alive = false;
    const seen: string[] = [];
    spyUseEvents(room, seen);

    const card = inHand(room, a);
    await expect(room.useCard({ from: a, card, to: [b] })).rejects.toThrow(/已阵亡/);
    expect(seen).toEqual([]);
    expect(room.getCardPlace(card.id)).toBe(Place.Hand);
  });

  it('被禁限的牌不能使用：抛错且牌不动', async () => {
    const { room, players } = makePlayers(2);
    const a = at(players, 0);
    const b = at(players, 1);
    const seen: string[] = [];
    spyUseEvents(room, seen);

    const card = inHand(room, a);
    a.setCardLimitation(HandlingMethod.Use, 'slash', true);
    await expect(room.useCard({ from: a, card, to: [b] })).rejects.toThrow(/被禁限/);
    expect(seen).toEqual([]);
    expect(room.getCardPlace(card.id)).toBe(Place.Hand);
  });

  it('被禁止指定的目标：抛错且不发任何用牌事件', async () => {
    const { room, players } = makePlayers(2);
    const a = at(players, 0);
    const b = at(players, 1);
    a.addSkill(
      defineSkill({
        name: 'no-b',
        events: [Event.TurnEnd],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        isProhibited: (source, target) => source === a && target === b,
      }),
    );
    const seen: string[] = [];
    spyUseEvents(room, seen);

    const card = inHand(room, a);
    await expect(room.useCard({ from: a, card, to: [b] })).rejects.toThrow(/被禁止对 P1 使用/);
    expect(seen).toEqual([]);
  });
});

describe('主流程', () => {
  it('牌的三段位置：使用前在手牌、使用事件时在桌面、结束时在弃牌堆', async () => {
    const { room, players } = makePlayers(2);
    const a = at(players, 0);
    const b = at(players, 1);
    const card = inHand(room, a);

    const places: string[] = [];
    room.addRule(
      defineSkill({
        name: 'spy-place',
        events: [Event.PreCardUsed, Event.CardUsed, Event.CardFinished],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async (ev) => {
          places.push(`${ev}:${room.getCardPlace(card.id)}`);
          return false;
        },
      }),
    );

    await room.useCard({ from: a, card, to: [b] });

    expect(places).toEqual([
      `${Event.PreCardUsed}:${Place.Hand}`,
      `${Event.CardUsed}:${Place.Table}`,
      `${Event.CardFinished}:${Place.DiscardPile}`,
    ]);
    expect(room.discardPile.map((c) => c.id)).toEqual([card.id]);
  });

  it('四个目标事件的粒度各不相同', async () => {
    const { room, players } = makePlayers(4);
    const a = at(players, 0);
    room.currentPlayer = a;
    registerCardDef('test-two', twoTargetDef(() => {}));

    const counts = new Map<string, number>();
    room.addRule(
      defineSkill({
        name: 'count-target-events',
        events: [
          Event.TargetChoosing,
          Event.TargetConfirming,
          Event.TargetChosen,
          Event.TargetConfirmed,
        ],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async (ev) => {
          counts.set(ev, (counts.get(ev) ?? 0) + 1);
          return false;
        },
      }),
    );

    const card = inHand(room, a, 'test-two');
    await room.useCard({ from: a, card, to: [at(players, 1), at(players, 2)] });

    expect(counts.get(Event.TargetChoosing)).toBe(1);
    expect(counts.get(Event.TargetConfirming)).toBe(2);
    expect(counts.get(Event.TargetChosen)).toBe(1);
    // 遍历在场全员各一次，**不是**逐目标
    expect(counts.get(Event.TargetConfirmed)).toBe(4);
  });

  it('逐目标生效按排序后的顺序各一次', async () => {
    const { room, players } = makePlayers(5);
    const a = at(players, 0);
    room.currentPlayer = at(players, 2);
    const order: string[] = [];
    registerCardDef('test-two', twoTargetDef((name) => order.push(name)));

    const card = inHand(room, a, 'test-two');
    await room.useCard({ from: a, card, to: [at(players, 1), at(players, 3)] });

    // 当前回合玩家是 2 号 → 行动顺序为 3,4,0,1,2
    expect(order).toEqual(['P3', 'P1']);
  });

  it('技能在 TargetConfirming 里改 payload 的 to，结算目标跟着变', async () => {
    const { room, players } = makePlayers(3);
    const a = at(players, 0);
    const b = at(players, 1);
    const c = at(players, 2);
    const order: string[] = [];
    registerCardDef('test-two', twoTargetDef((name) => order.push(name)));

    room.addRule(
      defineSkill({
        name: 'retarget',
        events: [Event.TargetConfirming],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async (_ev, payload) => {
          payload.to = [c];
          return false;
        },
      }),
    );

    const card = inHand(room, a, 'test-two');
    await room.useCard({ from: a, card, to: [b] });

    expect(order).toEqual(['P2']);
  });

  it('技能摘掉后面的目标后，那些目标不再确认也不生效', async () => {
    const { room, players } = makePlayers(4);
    const a = at(players, 0);
    const b = at(players, 1);
    const c = at(players, 2);
    room.currentPlayer = a;
    const order: string[] = [];
    registerCardDef('test-two', twoTargetDef((name) => order.push(name)));

    b.addSkill(
      defineSkill({
        name: 'drop-later',
        events: [Event.TargetConfirming],
        frequency: Frequency.Compulsory,
        // 只有「我是正在被确认的那个目标」时才动——这同时钉住 triggerable 收到的 `target`
        triggerable: (_ev, _payload, _room, target) => (target === b ? [b] : []),
        effect: async (_ev, payload) => {
          payload.to = payload.to.filter((t) => t !== c);
          return false;
        },
      }),
    );

    const card = inHand(room, a, 'test-two');
    await room.useCard({ from: a, card, to: [b, c] });

    // c 被摘掉：只有 b 被确认、只有 b 生效
    expect(order).toEqual(['P1']);
  });

  it('技能把目标摘空后，后面的目标事件与生效都不再发生', async () => {
    const { room, players } = makePlayers(3);
    const a = at(players, 0);
    const b = at(players, 1);
    room.currentPlayer = a;
    const order: string[] = [];
    registerCardDef('test-two', twoTargetDef((name) => order.push(name)));

    const counts = new Map<string, number>();
    room.addRule(
      defineSkill({
        name: 'count-events',
        events: [Event.TargetChosen, Event.TargetConfirmed],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async (ev) => {
          counts.set(ev, (counts.get(ev) ?? 0) + 1);
          return false;
        },
      }),
    );
    b.addSkill(
      defineSkill({
        name: 'clear-targets',
        events: [Event.TargetConfirming],
        frequency: Frequency.Compulsory,
        triggerable: (_ev, _payload, _room, target) => (target === b ? [b] : []),
        effect: async (_ev, payload) => {
          payload.to = [];
          return false;
        },
      }),
    );

    const card = inHand(room, a, 'test-two');
    await room.useCard({ from: a, card, to: [b] });

    expect(order).toEqual([]);
    expect(counts.get(Event.TargetChosen)).toBeUndefined();
    expect(counts.get(Event.TargetConfirmed)).toBeUndefined();
    // 牌照样进弃牌堆
    expect(room.getCardPlace(card.id)).toBe(Place.DiscardPile);
  });

  it('TargetConfirmed 遍历的是存活角色', async () => {
    const { room, players } = makePlayers(3);
    const a = at(players, 0);
    const b = at(players, 1);
    at(players, 2).alive = false;
    const seen: string[] = [];
    room.addRule(
      defineSkill({
        name: 'spy-confirmed',
        events: [Event.TargetConfirmed],
        frequency: Frequency.Compulsory,
        triggerable: (_ev, _payload, _room, target) => {
          if (target) seen.push(target.name);
          return [undefined];
        },
        effect: async () => false,
      }),
    );

    const card = inHand(room, a);
    await room.useCard({ from: a, card, to: [b] });

    expect(seen).toEqual(['P0', 'P1']);
  });

  it('牌的两段移动都走通道，因此都能被拦截', async () => {
    const { room, players } = makePlayers(2);
    const a = at(players, 0);
    const b = at(players, 1);
    const seen: string[] = [];
    room.addRule(
      defineSkill({
        name: 'spy-move',
        events: [Event.BeforeCardsMove],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async (_ev, move) => {
          seen.push(move.toPlace);
          return false;
        },
      }),
    );

    const card = inHand(room, a);
    await room.useCard({ from: a, card, to: [b] });

    expect(seen).toEqual([Place.Table, Place.DiscardPile]);
  });
});

describe('「使用时」回调把牌挪走之后', () => {
  /**
   * 延时锦囊的形状：`onUse` 里把牌放进目标的判定区。主流程若照旧搬牌、照旧逐目标结算，
   * 会把牌**搬回桌面**、并在**用牌期就结算一次**（那样它根本进不了判定区）。
   */
  const registerMoveAwayDef = (effected: string[]) => {
    registerCardDef('test-move-away', {
      ...defaultCardDef,
      targetFilter: (selected, candidate, self) => selected.length === 0 && candidate !== self,
      async onUse(room, use) {
        const target = use.to[0];
        if (!target) return;
        await moveCardsAtomic(room, {
          cardIds: [use.card.id],
          to: target,
          toPlace: Place.DelayedTrick,
          reason: { reason: MoveReason.Use },
        });
      },
      onEffect: async (_room, effect) => {
        effected.push(effect.to.name);
      },
    });
  };

  it('主流程不再搬它，也不结算它', async () => {
    const { room, players } = makePlayers(2);
    const a = at(players, 0);
    const b = at(players, 1);
    const effected: string[] = [];
    registerMoveAwayDef(effected);
    const card = inHand(room, a, 'test-move-away');

    await room.useCard({ from: a, card, to: [b] });

    // 牌停在判定区（没被搬回桌面、也没进弃牌堆），生效流程一次都没跑
    expect(room.getCardPlace(card.id)).toBe(Place.DelayedTrick);
    expect(effected).toEqual([]);
  });

  it('普通牌照常移桌、照常逐目标结算（回归）', async () => {
    const { room, players } = makePlayers(3);
    const a = at(players, 0);
    const b = at(players, 1);
    const c = at(players, 2);
    const effected: string[] = [];
    registerCardDef('test-ordinary', {
      ...defaultCardDef,
      targetFilter: (selected, candidate, self) => candidate !== self && selected.length < 2,
      onEffect: async (_room, effect) => {
        effected.push(effect.to.name);
      },
    });
    const card = inHand(room, a, 'test-ordinary');

    await room.useCard({ from: a, card, to: [b, c] });

    expect(effected.sort()).toEqual(['P1', 'P2']);
    expect(room.getCardPlace(card.id)).toBe(Place.DiscardPile);
  });
});

describe('候选生成', () => {
  it('每项带该牌此刻的合法目标集合', () => {
    const { room, players } = makePlayers(3);
    const a = at(players, 0);
    room.currentPlayer = a;
    const card = inHand(room, a);

    const candidates = room.usableCardsOf(a);

    expect(candidates).toHaveLength(1);
    expect(candidates[0]?.card.id).toBe(card.id);
    // 默认牌型只收一个目标：行动顺序里第一个非自己
    expect(candidates[0]?.targets.map((p) => p.name)).toEqual(['P1']);
  });

  it('一个合法目标都算不出来的牌不进候选', () => {
    const { room, players } = makePlayers(2);
    const a = at(players, 0);
    registerCardDef('test-nobody', { ...defaultCardDef, targetFilter: () => false });
    inHand(room, a, 'test-nobody');
    inHand(room, a);

    expect(room.usableCardsOf(a).map((c) => c.card.objectName)).toEqual(['slash']);
  });

  it('整组目标不成立的牌不进候选', () => {
    const { room, players } = makePlayers(3);
    const a = at(players, 0);
    // 逐候选放行（默认只收一个），但整组要求恰好两个 → 贪心算出来的一个目标不成立
    registerCardDef('test-needs-two', {
      ...defaultCardDef,
      targetsFeasible: (targets) => targets.length === 2,
    });
    inHand(room, a, 'test-needs-two');
    inHand(room, a);

    expect(room.usableCardsOf(a).map((c) => c.card.objectName)).toEqual(['slash']);
  });

  it('目标固定的牌进候选，目标集合为空（目标由牌型自己定）', () => {
    const { room, players } = makePlayers(3);
    const a = at(players, 0);
    // 目标固定的牌型不用逐候选判定（照参照，它们的 `targetFilter` 恒假），贪心必然算出空集
    registerCardDef('test-fixed', {
      ...defaultCardDef,
      targetFixed: () => true,
      targetFilter: () => false,
    });
    inHand(room, a, 'test-fixed');

    const candidates = room.usableCardsOf(a);

    expect(candidates).toHaveLength(1);
    expect(candidates[0]?.targets).toEqual([]);
  });

  it('被禁限的牌不进候选', () => {
    const { room, players } = makePlayers(2);
    const a = at(players, 0);
    inHand(room, a);
    a.setCardLimitation(HandlingMethod.Use, 'slash', true);

    expect(room.usableCardsOf(a)).toEqual([]);
  });

  it('候选里的每个目标都真的通过 targetFilter', () => {
    const { room, players } = makePlayers(4);
    const a = at(players, 0);
    room.currentPlayer = a;
    registerCardDef('test-two', twoTargetDef(() => {}));
    inHand(room, a, 'test-two');
    inHand(room, a);

    const candidates = room.usableCardsOf(a);
    expect(candidates).toHaveLength(2);
    expect(candidates[0]?.targets.map((p) => p.name)).toEqual(['P1', 'P2']);

    for (const candidate of candidates) {
      const def = cardDefOf(candidate.card.objectName);
      const selected: Player[] = [];
      for (const target of candidate.targets) {
        expect(room.isProhibited(a, target, candidate.card)).toBe(false);
        expect(def.targetFilter(selected, target, a, candidate.card)).toBe(true);
        selected.push(target);
      }
    }
  });
});

describe('使用次数写入历史', () => {
  const slashInPlay = (room: Room, a: Player) => {
    a.phase = Phase.Play;
    return inHand(room, a);
  };


  it('出牌阶段内计一次，非出牌阶段不变', async () => {
    const { room, players } = makePlayers(2);
    const a = at(players, 0);
    const b = at(players, 1);

    await room.useCard({ from: a, card: slashInPlay(room, a), to: [b] });
    expect(a.usedTimes('slash')).toBe(1);

    // 换个人用：他被计数的前提（在自己的出牌阶段）不成立，所以计不上。
    // **不接着让 a 用**——a 已用完本回合那一次，第二张【杀】不会再进候选（phase14 起
    // 次数判据在 `isAvailable` 这一层，即「能不能主动出」的候选口径，见该处的注释）
    b.phase = Phase.NotActive;
    await room.useCard({ from: b, card: inHand(room, b), to: [a] });

    expect(a.usedTimes('slash')).toBe(1);
    expect(b.usedTimes('slash')).toBe(0);
  });

  it('连弩不记多余的杀', async () => {
    const { room, players } = makePlayers(2);
    const a = at(players, 0);
    const b = at(players, 1);
    equip(room, a, 'Crossbow', EquipSlot.Weapon);

    await room.useCard({ from: a, card: slashInPlay(room, a), to: [b] });
    await room.useCard({ from: a, card: inHand(room, a), to: [b] });

    expect(a.usedTimes('slash')).toBe(1);
  });

  it('对照：不装武器时照样计数', async () => {
    const { room, players } = makePlayers(2);
    const a = at(players, 0);
    const b = at(players, 1);

    await room.useCard({ from: a, card: slashInPlay(room, a), to: [b] });
    await room.useCard({ from: a, card: inHand(room, a), to: [b] });

    expect(a.usedTimes('slash')).toBe(2);
  });

  it('装备了别的武器不算豁免', async () => {
    const { room, players } = makePlayers(2);
    const a = at(players, 0);
    const b = at(players, 1);
    equip(room, a, 'Blade', EquipSlot.Weapon);

    await room.useCard({ from: a, card: slashInPlay(room, a), to: [b] });
    await room.useCard({ from: a, card: inHand(room, a), to: [b] });

    expect(a.usedTimes('slash')).toBe(2);
  });
});

describe('逐座目标判据（界面用）', () => {
  it('【杀】装武器后距离 2 的座位可选；没装备时不可选', () => {
    const { room, players } = makePlayers(5);
    const a = at(players, 0);
    const next = at(players, 1);
    const far = at(players, 2);
    const slash = inHand(room, a);

    expect(canSelectTarget(room, a, slash, [], far)).toBe(false);
    equip(room, a, 'KylinBow', EquipSlot.Weapon);
    expect(canSelectTarget(room, a, slash, [], far)).toBe(true);
    // 已经选了一个目标之后，单目标【杀】不能再选第二个
    expect(canSelectTarget(room, a, slash, [next], far)).toBe(false);
  });

  it('顺手牵羊只到距离 1，过河拆桥不限距离', () => {
    const { room, players } = makePlayers(5);
    const a = at(players, 0);
    const near = at(players, 1);
    const far = at(players, 2);
    inHand(room, near, 'peach');
    inHand(room, far, 'peach');
    const snatch = inHand(room, a, 'snatch');
    const dismantle = inHand(room, a, 'dismantlement');

    expect(canSelectTarget(room, a, snatch, [], near)).toBe(true);
    expect(canSelectTarget(room, a, snatch, [], far)).toBe(false);
    expect(canSelectTarget(room, a, dismantle, [], far)).toBe(true);
  });
});
