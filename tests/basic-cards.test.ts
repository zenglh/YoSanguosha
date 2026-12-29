import { describe, expect, it } from 'vitest';
import {
  CardType,
  CardUseReason,
  DamageNature,
  Event,
  Frequency,
  HandlingMethod,
  Phase,
  Place,
  Player,
  Room,
  Suit,
  defineSkill,
  registerCardDef,
} from '../src/engine';
import type {
  Agent,
  CardRequest,
  CardEffectStruct,
  CardUseStruct,
  DamageStruct,
} from '../src/engine';
import { AiAgent } from '../src/ai/ai-agent';
import { recorder } from './helpers';

/** 只控制「响应出牌」的 Agent；其余询问一律走最小合法。`pick` 决定响应哪张 */
const responder = (pick: (req: CardRequest) => Player['hand'][number] | null = () => null): Agent => ({
  askForCard: async (_player, req) => pick(req),
  askForUseCard: async () => null,
  askForChoice: async (_player, req) => req.choices[0] ?? '',
  askForPlayerChosen: async () => null,
  askForSkillInvoke: async () => false,
  askForCardChosen: async (_player, req) => req.visible[0] ?? null,
  askForDiscard: async (_player, req) => req.candidates.slice(0, req.count),
});

const makeRoom = (count = 2) => {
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

/** 记下某几个事件的名字序列 */
const spy = (room: Room, events: readonly Event[], log: string[]) => {
  room.addRule(
    defineSkill({
      name: `spy-${log.length}-${events.join('-')}`,
      events: [...events],
      frequency: Frequency.Compulsory,
      triggerable: () => [undefined],
      effect: async (ev) => {
        log.push(ev);
        return false;
      },
    }),
  );
};

describe('用牌主流程接上「使用时」回调', () => {
  it('回调早于目标校验（顺序可观测：先校验就会抛错）', async () => {
    const { room, players } = makeRoom(3);
    const a = at(players, 0);
    const b = at(players, 1);
    // 目标**不固定**、且要求至少一个目标：校验若先跑，空目标集合会当场抛错；
    // 回调若先跑（正确顺序），它把目标填出来，校验就通得过。
    // 只有这种牌型才能把「回调早于校验」变成可观测的差别
    registerCardDef('test-onuse-first', {
      isAvailable: () => true,
      targetFixed: () => false,
      targetFilter: () => true,
      targetsFeasible: (targets) => targets.length > 0,
      onUse: async (_room, use) => {
        use.to.push(b);
      },
      onEffect: async () => {},
      getHandlingMethod: () => HandlingMethod.Use,
    });

    await expect(
      room.useCard({ from: a, card: inHand(room, a, 'test-onuse-first'), to: [] }),
    ).resolves.toBeUndefined();
  });

  it('回调早于「使用前」事件', async () => {
    const { room, players } = makeRoom(3);
    const a = at(players, 0);
    const b = at(players, 1);
    const order: string[] = [];
    registerCardDef('test-onuse-order', {
      isAvailable: () => true,
      targetFixed: () => false,
      targetFilter: (selected) => selected.length === 0,
      targetsFeasible: (targets) => targets.length > 0,
      onUse: async () => {
        order.push('onUse');
      },
      onEffect: async () => {},
      getHandlingMethod: () => HandlingMethod.Use,
    });
    spy(room, [Event.PreCardUsed], order);

    await room.useCard({ from: a, card: inHand(room, a, 'test-onuse-order'), to: [b] });

    expect(order).toEqual(['onUse', Event.PreCardUsed]);
  });

  it('回调填出来的目标会被校验，结算也按改写后的目标走', async () => {
    const { room, players } = makeRoom(3);
    const a = at(players, 0);
    const b = at(players, 1);
    const c = at(players, 2);
    const effected: string[] = [];
    registerCardDef('test-onuse-fill', {
      isAvailable: () => true,
      targetFixed: () => true,
      targetFilter: () => true,
      targetsFeasible: () => true,
      onUse: async (_room, use) => {
        use.to.push(b, c);
      },
      onEffect: async (_room, effect) => {
        effected.push(effect.to.name);
      },
      getHandlingMethod: () => HandlingMethod.Use,
    });

    await room.useCard({ from: a, card: inHand(room, a, 'test-onuse-fill'), to: [] });

    expect(effected.sort()).toEqual(['P1', 'P2']);
  });

  it('禁限早退时不触发回调', async () => {
    const { room, players } = makeRoom(2);
    const a = at(players, 0);
    const b = at(players, 1);
    let called = false;
    registerCardDef('test-onuse-limited', {
      isAvailable: () => true,
      targetFixed: () => false,
      targetFilter: () => true,
      targetsFeasible: () => true,
      onUse: async () => {
        called = true;
      },
      onEffect: async () => {},
      getHandlingMethod: () => HandlingMethod.Use,
    });
    a.setCardLimitation(HandlingMethod.Use, 'test-onuse-limited', true);

    await expect(
      room.useCard({ from: a, card: inHand(room, a, 'test-onuse-limited'), to: [b] }),
    ).rejects.toThrow('被禁限');
    expect(called).toBe(false);
  });

  it('目标固定的牌：候选带空目标集合，且不因空集合被排除', async () => {
    const { room, players } = makeRoom(2);
    const a = at(players, 0);
    a.setHp(3);
    inHand(room, a, 'peach');

    const candidates = room.usableCardsOf(a);

    expect(candidates).toHaveLength(1);
    expect(candidates[0]?.card.objectName).toBe('peach');
    expect(candidates[0]?.targets).toEqual([]);
  });

  it('目标固定的牌照样逐目标判定：填了非法目标就抛错', async () => {
    const { room, players } = makeRoom(3);
    const a = at(players, 0);
    a.setHp(3);
    const other = at(players, 1);
    const peach = inHand(room, a, 'peach');

    // 【桃】在非濒死时只能对自己——把它指给别人必须被引擎挡住
    await expect(room.useCard({ from: a, card: peach, to: [other] })).rejects.toThrow(
      '不能指定',
    );
    expect(peach.id).toBeDefined();
    expect(room.getCardPlace(peach.id)).toBe(Place.Hand);
  });

  it('目标固定的牌带已阵亡目标仍抛错', async () => {
    const { room, players } = makeRoom(2);
    const a = at(players, 0);
    const dead = at(players, 1);
    dead.alive = false;
    registerCardDef('test-fixed-dead', {
      isAvailable: () => true,
      targetFixed: () => true,
      targetFilter: () => true,
      targetsFeasible: () => true,
      onUse: async () => {},
      onEffect: async () => {},
      getHandlingMethod: () => HandlingMethod.Use,
    });

    await expect(
      room.useCard({ from: a, card: inHand(room, a, 'test-fixed-dead'), to: [dead] }),
    ).rejects.toThrow('已阵亡');
  });
});

describe('响应路径', () => {
  const askJink = (room: Room, player: Player, card: ReturnType<typeof inHand>) => {
    void card;
    return room.respondCard(player, {
      pattern: 'jink',
      prompt: 'test-jink',
      candidates: player.matchingCards('jink', HandlingMethod.Response),
      method: 'response',
    });
  };

  it('打出的牌经桌面进弃牌堆，并发出「已响应」', async () => {
    const { room, players } = makeRoom(2);
    const a = at(players, 0);
    const jink = inHand(room, a, 'jink');
    a.agent = responder(() => jink);
    const log: string[] = [];
    spy(room, [Event.CardResponded], log);
    // 两段移动（手牌 → 桌面 → 弃牌堆）是参照的形状，只断言终点的话「手牌直送弃牌堆」
    // 的实现也会过
    const places: (string | undefined)[] = [];
    room.addRule(
      defineSkill({
        name: 'spy-response-move',
        events: [Event.BeforeCardsMove],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async (_ev, payload) => {
          if (payload.cardIds.includes(jink.id)) places.push(payload.toPlace);
          return false;
        },
      }),
    );

    const responded = await askJink(room, a, jink);

    expect(responded?.id).toBe(jink.id);
    expect(places).toEqual([Place.Table, Place.DiscardPile]);
    expect(room.getCardPlace(jink.id)).toBe(Place.DiscardPile);
    expect(log).toEqual([Event.CardResponded]);
  });

  it('响应不产生「使用」语义，也不写使用次数', async () => {
    const { room, players } = makeRoom(2);
    const a = at(players, 0);
    const jink = inHand(room, a, 'jink');
    a.agent = responder(() => jink);
    a.phase = Phase.Play;
    const log: string[] = [];
    spy(room, [Event.CardUsed], log);

    await askJink(room, a, jink);

    expect(log).toEqual([]);
    expect(a.usedTimes('jink')).toBe(0);
  });

  it('放弃时不发事件、不移牌', async () => {
    const { room, players } = makeRoom(2);
    const a = at(players, 0);
    const jink = inHand(room, a, 'jink');
    a.agent = responder(() => null);
    const log: string[] = [];
    spy(room, [Event.CardResponded], log);

    await expect(askJink(room, a, jink)).resolves.toBeNull();

    expect(log).toEqual([]);
    expect(room.getCardPlace(jink.id)).toBe(Place.Hand);
  });

  it('候选外的牌必须报错，且牌不动', async () => {
    const { room, players } = makeRoom(2);
    const a = at(players, 0);
    const foreign = room.createCard('foreign', Suit.Spade, 1, CardType.Basic);
    a.agent = responder(() => foreign);

    await expect(
      room.respondCard(a, {
        pattern: 'jink',
        prompt: 'test-jink',
        candidates: [],
        method: 'response',
      }),
    ).rejects.toThrow('不在候选里');
    expect(room.getCardPlace(foreign.id)).toBe(Place.Unknown);
  });

  it('禁限按响应处理方式生效：被禁的牌不进候选', async () => {
    const { room, players } = makeRoom(2);
    const a = at(players, 0);
    inHand(room, a, 'jink');
    a.setCardLimitation(HandlingMethod.Response, 'jink', false);

    expect(a.matchingCards('jink', HandlingMethod.Response)).toEqual([]);
  });
});

describe('【杀】', () => {
  it('目标须在攻击范围内', () => {
    const { room, players } = makeRoom(2);
    const a = at(players, 0);
    const b = at(players, 1);
    inHand(room, a);

    // 距离 1，攻击范围 1 → 在范围内
    expect(room.usableCardsOf(a)[0]?.targets.map((p) => p.name)).toEqual(['P1']);

    // 推到 3 格外 → 超出攻击范围 → 一个合法目标都算不出来，整张牌不进候选
    a.setFixedDistance(b, 3);
    expect(room.usableCardsOf(a)).toEqual([]);
  });

  it('不能指定自己', async () => {
    const { room, players } = makeRoom(2);
    const a = at(players, 0);

    await expect(room.useCard({ from: a, card: inHand(room, a), to: [a] })).rejects.toThrow(
      '不能指定',
    );
  });

  it('已用过一次后不再进候选', async () => {
    const { room, players } = makeRoom(2);
    const a = at(players, 0);
    const b = at(players, 1);
    const first = inHand(room, a);
    inHand(room, a);
    a.phase = Phase.Play;

    await room.useCard({ from: a, card: first, to: [b] });

    expect(room.usableCardsOf(a)).toEqual([]);
  });

  it('无闪则命中：伤害 1 点、【杀】进弃牌堆', async () => {
    const { room, players } = makeRoom(2);
    const a = at(players, 0);
    const b = at(players, 1);
    const slash = inHand(room, a);
    const log: string[] = [];
    spy(room, [Event.SlashEffected, Event.SlashHit, Event.SlashMissed], log);
    // 伤害的四个字段都是规则的一部分（来源 / 目标 / 伤害牌 / 属性），逐项钉住
    const dealt: DamageStruct[] = [];
    room.addRule(
      defineSkill({
        name: 'spy-damage-struct',
        events: [Event.DamageCaused, Event.DamageInflicted],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async (_ev, payload) => {
          dealt.push(payload);
          return false;
        },
      }),
    );

    await room.useCard({ from: a, card: slash, to: [b] });

    expect(log).toEqual([Event.SlashEffected, Event.SlashHit]);
    expect(b.hp).toBe(3);
    expect(room.getCardPlace(slash.id)).toBe(Place.DiscardPile);
    expect(dealt).toHaveLength(2);
    for (const damage of dealt) {
      expect(damage.from).toBe(a);
      expect(damage.to).toBe(b);
      expect(damage.card).toBe(slash);
      expect(damage.damage).toBe(1);
      expect(damage.nature).toBe(DamageNature.Normal);
    }
  });

  /** 记下【杀】三段事件各自的当事角色 */
  const watchSlashTargets = (room: Room) => {
    const targets = new Map<string, string | undefined>();
    room.addRule(
      defineSkill({
        name: 'spy-slash-target',
        events: [Event.SlashEffected, Event.SlashHit, Event.SlashMissed],
        frequency: Frequency.Compulsory,
        triggerable: (ev, _payload, _room, target) => {
          targets.set(ev, target?.name);
          return [];
        },
        effect: async () => false,
      }),
    );
    return targets;
  };

  it('三段事件的当事角色（命中这一路）：生效前给目标，命中给使用者', async () => {
    const { room, players } = makeRoom(2);
    const a = at(players, 0);
    const b = at(players, 1);
    const targets = watchSlashTargets(room);

    await room.useCard({ from: a, card: inHand(room, a), to: [b] });

    expect(targets.get(Event.SlashEffected)).toBe('P1');
    expect(targets.get(Event.SlashHit)).toBe('P0');
  });

  it('三段事件的当事角色（被闪避这一路）', async () => {
    const { room, players } = makeRoom(2);
    const a = at(players, 0);
    const b = at(players, 1);
    const jink = inHand(room, b, 'jink');
    b.agent = responder(() => jink);
    const targets = watchSlashTargets(room);

    await room.useCard({ from: a, card: inHand(room, a), to: [b] });

    expect(targets.get(Event.SlashEffected)).toBe('P1');
    expect(targets.get(Event.SlashMissed)).toBe('P0');
  });

  it('目标已阵亡：生效前照发，但不问闪、不发命中/闪避', async () => {
    const { room, players } = makeRoom(2);
    const a = at(players, 0);
    const dead = at(players, 1);
    dead.alive = false;
    let asked = false;
    dead.agent = {
      ...responder(() => null),
      askForCard: async () => {
        asked = true;
        return null;
      },
    };
    const log: string[] = [];
    spy(room, [Event.SlashEffected, Event.SlashHit, Event.SlashMissed], log);
    const slash = inHand(room, a);

    await room.cardEffect({ from: a, to: dead, card: slash });

    expect(log).toEqual([Event.SlashEffected]);
    expect(asked).toBe(false);
  });

  it('有闪则闪避：不造成伤害，两张牌都进弃牌堆', async () => {
    const { room, players } = makeRoom(2);
    const a = at(players, 0);
    const b = at(players, 1);
    const slash = inHand(room, a);
    const jink = inHand(room, b, 'jink');
    b.agent = responder(() => jink);
    const log: string[] = [];
    spy(room, [Event.SlashEffected, Event.SlashHit, Event.SlashMissed], log);

    await room.useCard({ from: a, card: slash, to: [b] });

    expect(log).toEqual([Event.SlashEffected, Event.SlashMissed]);
    expect(b.hp).toBe(4);
    expect(room.getCardPlace(slash.id)).toBe(Place.DiscardPile);
    expect(room.getCardPlace(jink.id)).toBe(Place.DiscardPile);
  });

  it('技能在「杀生效前」置无效：命中与闪避都不发，也不询问闪', async () => {
    const { room, players } = makeRoom(2);
    const a = at(players, 0);
    const b = at(players, 1);
    const slash = inHand(room, a);
    let asked = false;
    b.agent = {
      ...responder(() => null),
      askForCard: async () => {
        asked = true;
        return null;
      },
    };
    room.addRule(
      defineSkill({
        name: 'nullify-slash',
        events: [Event.SlashEffected],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async (_ev, payload: CardEffectStruct) => {
          payload.nullified = true;
          return false;
        },
      }),
    );
    const log: string[] = [];
    spy(room, [Event.SlashEffected, Event.SlashHit, Event.SlashMissed], log);

    await room.useCard({ from: a, card: slash, to: [b] });

    expect(log).toEqual([Event.SlashEffected]);
    expect(asked).toBe(false);
    expect(b.hp).toBe(4);
  });
});

describe('【闪】与【桃】', () => {
  it('【闪】永不出现在主动候选里', () => {
    const { room, players } = makeRoom(2);
    const a = at(players, 0);
    inHand(room, a, 'jink');

    expect(room.usableCardsOf(a)).toEqual([]);
    expect(a.matchingCards('jink', HandlingMethod.Response)).toHaveLength(1);
  });

  it('【桃】满体力时不可用，已受伤时可用且只对自己', async () => {
    const { room, players } = makeRoom(2);
    const a = at(players, 0);
    const peach = inHand(room, a, 'peach');

    expect(room.usableCardsOf(a)).toEqual([]);

    a.setHp(3);
    await room.useCard({ from: a, card: peach, to: [] });

    expect(a.hp).toBe(4);
    expect(room.getCardPlace(peach.id)).toBe(Place.DiscardPile);
  });
});

describe('AI 的最小响应策略', () => {
  it('有候选就出第一张', async () => {
    const { room, players } = makeRoom(2);
    const a = at(players, 0);
    const jink = inHand(room, a, 'jink');
    a.agent = new AiAgent();

    const card = await a.agent.askForCard(a, {
      pattern: 'jink',
      prompt: 'test',
      candidates: a.matchingCards('jink', HandlingMethod.Response),
      method: 'response',
    });

    expect(card?.id).toBe(jink.id);
  });

  it('没有候选就放弃', async () => {
    const { players } = makeRoom(2);
    const a = at(players, 0);

    await expect(
      a.agent.askForCard(a, {
        pattern: 'jink',
        prompt: 'test',
        candidates: [],
        method: 'response',
      }),
    ).resolves.toBeNull();
  });
});

describe('单目标结算的死亡门', () => {
  it('非【杀】的牌对已阵亡目标整段跳过，不发通知', async () => {
    const { room, players } = makeRoom(2);
    const a = at(players, 0);
    const dead = at(players, 1);
    dead.alive = false;
    registerCardDef('test-other-trick', {
      isAvailable: () => true,
      targetFixed: () => true,
      targetFilter: () => true,
      targetsFeasible: () => true,
      onUse: async () => {},
      onEffect: async () => {},
      getHandlingMethod: () => HandlingMethod.Use,
    });
    const log: string[] = [];
    spy(room, [Event.CardEffected], log);
    const card = inHand(room, a, 'test-other-trick');

    const effected = await room.cardEffect({ from: a, to: dead, card });

    expect(effected).toBe(false);
    expect(log).toEqual([]);
  });

  it('【杀】是例外：对已阵亡目标仍走完流程', async () => {
    const { room, players } = makeRoom(2);
    const a = at(players, 0);
    const dead = at(players, 1);
    dead.alive = false;
    const log: string[] = [];
    spy(room, [Event.CardEffected], log);
    const slash = inHand(room, a);

    const effected = await room.cardEffect({ from: a, to: dead, card: slash });

    expect(effected).toBe(true);
    expect(log).toEqual([Event.CardEffected]);
  });
});

describe('按表达式筛手牌', () => {
  it('命中 / 未命中 / 被禁限的排除', () => {
    const { players } = makeRoom(2);
    const a = at(players, 0);
    const room = a.room;
    inHand(room, a, 'jink');
    inHand(room, a, 'slash');

    expect(a.matchingCards('jink', HandlingMethod.Response)).toHaveLength(1);
    expect(a.matchingCards('peach', HandlingMethod.Response)).toEqual([]);

    a.setCardLimitation(HandlingMethod.Response, 'jink', false);
    expect(a.matchingCards('jink', HandlingMethod.Response)).toEqual([]);
    // 别的处理方式不受影响
    expect(a.matchingCards('jink', HandlingMethod.Use)).toHaveLength(1);
  });
});

describe('用牌主流程的起因由调用方声明', () => {
  it('出牌阶段的使用带「出牌阶段」起因', async () => {
    const { room, players } = makeRoom(2);
    const a = at(players, 0);
    const b = at(players, 1);
    const kinds: unknown[] = [];
    room.addRule(
      defineSkill({
        name: 'spy-use-reason',
        events: [Event.CardUsed],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async (_ev, payload: CardUseStruct) => {
          kinds.push(payload.reason);
          return false;
        },
      }),
    );

    await room.useCard({
      from: a,
      card: inHand(room, a),
      to: [b],
      reason: CardUseReason.Play,
    });

    expect(kinds).toEqual([CardUseReason.Play]);
  });
});
