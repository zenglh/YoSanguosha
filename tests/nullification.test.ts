import { describe, expect, it } from 'vitest';
import {
  CardType,
  CardUseReason,
  Event,
  Frequency,
  HandlingMethod,
  Place,
  Player,
  Room,
  Suit,
  buildStandardDeck,
  cardDefOf,
  defineSkill,
} from '../src/engine';
import type { Agent, CardEffectStruct, CardRequest } from '../src/engine';
import { AiAgent } from '../src/ai/ai-agent';
import { recorder } from './helpers';

/** 有牌就出（响应式），选牌取第一张明牌 */
const responder: Agent = {
  askForCard: async (_player, req) => req.candidates[0] ?? null,
  askForUseCard: async () => null,
  askForChoice: async (_player, req) => req.choices[0] ?? '',
  askForPlayerChosen: async () => null,
  askForSkillInvoke: async () => false,
  askForDiscard: async (_player, req) => req.candidates.slice(0, req.count),
  askForCardChosen: async (_player, req) => req.visible[0] ?? null,
};

const silent: Agent = { ...responder, askForCard: async () => null };

const makeRoom = (count = 3) => {
  const room = new Room({ seed: 1, presenter: recorder() });
  const players: Player[] = [];
  for (let seat = 0; seat < count; seat++) {
    players.push(room.addPlayer(new Player(seat, seat, `P${seat}`, 4, new AiAgent())));
  }
  room.setDrawPile(buildStandardDeck(room, 40));
  return { room, players };
};

const at = (players: Player[], index: number): Player => {
  const player = players[index];
  if (!player) throw new Error(`没有第 ${index} 号角色`);
  return player;
};

const give = (room: Room, player: Player, name: string) => {
  const card = room.createCard(name, Suit.Spade, 7, CardType.Trick);
  player.hand.push(card);
  room.setCardMapping(card.id, player, Place.Hand);
  return card;
};

const use = (room: Room, from: Player, card: ReturnType<typeof give>, to: Player[]) =>
  room.useCard({ from, card, to, reason: CardUseReason.Play });

/** 记录「谁在什么 pattern 下被问过」 */
const watchAsks = (room: Room) => {
  const asks: string[] = [];
  for (const player of room.players) {
    const inner = player.agent;
    player.agent = {
      ...inner,
      askForCard: async (self: Player, req: CardRequest) => {
        asks.push(`${self.name}:${req.pattern}`);
        return inner.askForCard(self, req);
      },
    };
  }
  return asks;
};

describe('无懈可击的询问', () => {
  it('有人打无懈：这次生效被抵消，那张锦囊的结算不执行', async () => {
    const { room, players } = makeRoom(3);
    const a = at(players, 0);
    const b = at(players, 1);
    give(room, b, 'nullification');
    b.agent = responder;
    const before = a.hand.length;

    await use(room, a, give(room, a, 'ex_nihilo'), []);

    // 无中生有本该摸两张，被抵消了
    expect(a.hand).toHaveLength(before);
    expect(room.discardPile.some((card) => card.objectName === 'nullification')).toBe(true);
    // 打出的无懈**离开了出牌者的手牌**（它真的被「使用」了，不是「打出」）
    expect(b.hand).toEqual([]);
  });

  it('打出的无懈不会再出现在下一层的候选里', async () => {
    const { room, players } = makeRoom(3);
    const a = at(players, 0);
    const b = at(players, 1);
    give(room, b, 'nullification'); // 只有这一张
    for (const player of room.players) player.agent = silent;
    b.agent = responder;
    const askedCandidates: number[][] = [];
    const inner = b.agent;
    b.agent = {
      ...inner,
      askForCard: async (self, req) => {
        askedCandidates.push(req.candidates.map((card) => card.id));
        return inner.askForCard(self, req);
      },
    };

    await use(room, a, give(room, a, 'ex_nihilo'), []);

    // 只被问过一次；第二次询问根本不会发生（他手里已经没牌了）
    expect(askedCandidates).toHaveLength(1);
    // 而且第一次问的那张确实进了弃牌堆
    expect(room.discardPile.map((card) => card.objectName)).toContain('nullification');
  });

  it('没人打无懈：照常生效', async () => {
    const { room, players } = makeRoom(3);
    const a = at(players, 0);
    for (const player of room.players) player.agent = silent;

    await use(room, a, give(room, a, 'ex_nihilo'), []);

    expect(a.hand).toHaveLength(2);
  });

  it('手里没有无懈的人不被询问', async () => {
    const { room, players } = makeRoom(3);
    const a = at(players, 0);
    const c = at(players, 2);
    give(room, c, 'nullification');
    for (const player of room.players) player.agent = silent;
    c.agent = responder;
    const asks = watchAsks(room);

    await use(room, a, give(room, a, 'ex_nihilo'), []);

    // 只有 P2 手里有无懈 → 只有他被问
    expect(asks).toEqual(['P2:nullification']);
  });

  it('被「响应」禁限的人不出现在候选中（处理方式参数生效）', async () => {
    const { room, players } = makeRoom(3);
    const a = at(players, 0);
    const b = at(players, 1);
    give(room, b, 'nullification');
    b.setCardLimitation(HandlingMethod.Response, 'nullification', false);
    for (const player of room.players) player.agent = responder;
    const asks = watchAsks(room);

    await use(room, a, give(room, a, 'ex_nihilo'), []);

    // 他的无懈在「响应」处理方式下被禁 → 候选为空 → 不问
    expect(asks.filter((ask) => ask.endsWith('nullification'))).toEqual([]);
  });

  it('不可被抵消的牌根本不问', async () => {
    const { room, players } = makeRoom(3);
    const a = at(players, 0);
    const b = at(players, 1);
    give(room, b, 'nullification');
    for (const player of room.players) player.agent = silent;
    const asks = watchAsks(room);

    // 【杀】没有声明可被抵消
    await use(room, a, give(room, a, 'slash'), [b]);

    expect(asks.filter((ask) => ask.endsWith('nullification'))).toEqual([]);
  });
});

describe('对拼', () => {
  const setupDuel = (nullifications: number[]) => {
    const { room, players } = makeRoom(3);
    const a = at(players, 0);
    // 按索引给牌：第 i 个角色拿几张无懈
    nullifications.forEach((count, index) => {
      for (let i = 0; i < count; i++) give(room, at(players, index), 'nullification');
    });
    for (const player of room.players) player.agent = silent;
    nullifications.forEach((count, index) => {
      if (count > 0) at(players, index).agent = responder;
    });
    return { room, players, a };
  };

  it('一层：原效果被抵消', async () => {
    const { room, a } = setupDuel([0, 1, 0]);

    await use(room, a, give(room, a, 'ex_nihilo'), []);

    expect(a.hand).toHaveLength(0);
  });

  it('两层：第一张被抵消，原效果照常', async () => {
    const { room, a } = setupDuel([0, 1, 1]);

    await use(room, a, give(room, a, 'ex_nihilo'), []);

    expect(a.hand).toHaveLength(2);
  });

  it('三层：原效果又被抵消', async () => {
    const { room, a } = setupDuel([0, 2, 1]);

    await use(room, a, give(room, a, 'ex_nihilo'), []);

    // P1 连出两张、P2 出一张 → 三层
    expect(a.hand).toHaveLength(0);
    // 三张无懈都真的打出去了（三张都在弃牌堆里）
    expect(room.discardPile.filter((card) => card.objectName === 'nullification')).toHaveLength(3);
  });
});

describe('询问顺序', () => {
  it('从当前回合玩家起（不是座位序）', async () => {
    const { room, players } = makeRoom(3);
    const a = at(players, 0);
    const p1 = at(players, 1);
    const p2 = at(players, 2);
    give(room, p1, 'nullification');
    give(room, p2, 'nullification');
    for (const player of room.players) player.agent = silent;
    p1.agent = responder;
    p2.agent = responder;
    // 当前回合玩家是 P2 → 行动顺序从 P2 起，他先被问、先出牌
    room.currentPlayer = p2;
    const asks = watchAsks(room);

    await use(room, a, give(room, a, 'ex_nihilo'), []);

    // 关键在**顺序**：先问 P2（行动顺序）而不是 P1（座位序）。第二问是 P1——对拼到了第二层。
    expect(asks).toEqual(['P2:nullification', 'P1:nullification']);
    // 两层 → 第一张被抵消，原效果照常
    expect(a.hand).toHaveLength(2);
    expect(p1.hand).toEqual([]);
    expect(p2.hand).toEqual([]);
  });
});

describe('无懈可击这张牌', () => {
  it('不在主动候选里', () => {
    const { room, players } = makeRoom(2);
    const a = at(players, 0);
    give(room, a, 'nullification');

    expect(room.usableCardsOf(a)).toEqual([]);
  });

  it('可以被无懈抵消（否则对拼不成立）', () => {
    const { room, players } = makeRoom(2);
    const a = at(players, 0);
    const b = at(players, 1);
    const card = give(room, a, 'nullification');

    expect(cardDefOf('nullification').isCancelable?.({ from: a, to: b, card })).toBe(true);
  });

  it('使用时不对任何角色产生逐目标结算', async () => {
    const { room, players } = makeRoom(2);
    const a = at(players, 0);
    const b = at(players, 1);
    const effected: CardEffectStruct[] = [];
    room.addRule(
      defineSkill({
        name: 'spy-effected',
        events: [Event.CardEffected],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async (_ev, payload) => {
          effected.push(payload);
          return false;
        },
      }),
    );
    const card = give(room, a, 'nullification');
    a.agent = responder;

    await room.useCard({ from: a, card, to: [], reason: CardUseReason.ResponseUse });

    expect(effected).toEqual([]);
    expect(room.getCardPlace(card.id)).toBe(Place.DiscardPile);
    void b;
  });
});

describe('逐目标差异', () => {
  it('同一张牌里，可被抵消的目标被抵消、不可被抵消的照常', async () => {
    const { room, players } = makeRoom(3);
    const a = at(players, 0);
    const wounded = at(players, 1);
    const healthy = at(players, 2);
    wounded.setHp(2);
    healthy.setHp(3); // 满血的话「回复 1 点」看不出差别，这条断言会空转
    give(room, healthy, 'nullification');
    for (const player of room.players) player.agent = silent;
    healthy.agent = responder;

    await use(room, a, give(room, a, 'god_salvation'), []);

    // 桃园只对已受伤的目标可被抵消 → 无懈挡下的是受伤者那一次，另一个照常回血
    expect(wounded.hp).toBe(2);
    expect(healthy.hp).toBe(4);
  });
});

describe('与既有的三条语义咬合', () => {
  it('被抵消时牌照常进弃牌堆、用牌主流程照常走完', async () => {
    const { room, players } = makeRoom(3);
    const a = at(players, 0);
    const b = at(players, 1);
    give(room, b, 'nullification');
    b.agent = responder;
    const finished: string[] = [];
    room.addRule(
      defineSkill({
        name: 'spy-finished',
        events: [Event.CardFinished],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async (_ev, payload) => {
          finished.push(payload.card.objectName);
          return false;
        },
      }),
    );
    const card = give(room, a, 'ex_nihilo');

    await use(room, a, card, []);

    expect(room.getCardPlace(card.id)).toBe(Place.DiscardPile);
    // 无懈**自己也走完了用牌流程**（它先于被抵消的那张结束——它是被抵消时打出的）
    expect(finished).toEqual(['nullification', 'ex_nihilo']);
  });

  it('空手牌局面下没人能出无懈（原骨架用例的语义仍成立）', async () => {
    const { room, players } = makeRoom(2);
    const a = at(players, 0);
    const b = at(players, 1);
    for (const player of room.players) player.agent = silent;
    const card = give(room, a, 'ex_nihilo');

    await expect(
      room.isCanceled({ from: a, to: b, card }),
    ).resolves.toBe(false);
  });
});
