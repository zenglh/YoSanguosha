import { describe, expect, it } from 'vitest';
import {
  CardType,
  CardUseReason,
  DamageNature,
  Event,
  Frequency,
  Notify,
  Player,
  Place,
  Room,
  Suit,
  buildStandardDeck,
  defineSkill,
} from '../src/engine';
import type { Agent, Card, CardRequest, JudgeStruct } from '../src/engine';

/** 收下全部通知的原始负载——比 `recorder()` 的压平字符串能断言更多字段 */
interface Seen {
  type: string;
  payload: Record<string, unknown>;
}

const makeRoom = (count = 2) => {
  const seen: Seen[] = [];
  const room = new Room({
    seed: 1,
    presenter: {
      onNotify(type, payload) {
        seen.push({ type, payload: (payload ?? {}) as Record<string, unknown> });
      },
    },
  });
  const players: Player[] = [];
  for (let seat = 0; seat < count; seat++) {
    players.push(room.addPlayer(new Player(seat, seat, `P${seat}`, 4, quiet())));
  }
  room.setDrawPile(buildStandardDeck(room, 40));
  return { room, players, seen };
};

/** 一律最小合法：有候选就出、问技能就发动 */
function quiet(): Agent {
  return {
    askForCard: async (_player, req: CardRequest) => req.candidates[0] ?? null,
    askForUseCard: async () => null,
    askForChoice: async (_player, req) => req.choices[0] ?? '',
    askForPlayerChosen: async () => null,
    askForSkillInvoke: async () => true,
    askForCardChosen: async (_player, req) => req.visible[0] ?? null,
    askForDiscard: async (_player, req) => req.candidates.slice(0, req.count),
  };
}

const at = (players: Player[], index: number): Player => {
  const player = players[index];
  if (!player) throw new Error(`没有第 ${index} 号角色`);
  return player;
};

const give = (
  room: Room,
  player: Player,
  name: string,
  type: CardType = CardType.Basic,
  suit: Suit = Suit.Spade,
): Card => {
  const card = room.createCard(name, suit, 7, type);
  player.hand.push(card);
  room.setCardMapping(card.id, player, Place.Hand);
  return card;
};

const of = (seen: Seen[], type: string) => seen.filter((each) => each.type === type);

describe('伤害通知', () => {
  it('1 点伤害带受伤者、点数、来源与那张牌', async () => {
    const { room, players, seen } = makeRoom();
    const a = at(players, 0);
    const b = at(players, 1);
    const slash = give(room, a, 'slash');

    await room.useCard({ from: a, card: slash, to: [b], reason: CardUseReason.Play });

    const [hit] = of(seen, Notify.DamageTaken);
    expect(hit?.payload.to).toBe(b);
    expect(hit?.payload.amount).toBe(1);
    expect(hit?.payload.from).toBe(a);
    expect((hit?.payload.card as Card).id).toBe(slash.id);
  });

  it('无来源的伤害（如闪电）只带受伤者与点数', async () => {
    const { room, players, seen } = makeRoom();
    const b = at(players, 1);

    await room.damage({ to: b, damage: 3, nature: DamageNature.Normal, chain: false });

    const [hit] = of(seen, Notify.DamageTaken);
    expect(hit?.payload.to).toBe(b);
    expect(hit?.payload.amount).toBe(3);
    expect(hit?.payload.from).toBeUndefined();
  });

  it('被防止的伤害不发通知', async () => {
    const { room, players, seen } = makeRoom();
    const a = at(players, 0);
    const b = at(players, 1);
    room.addRule(
      defineSkill({
        name: 'spy-prevent',
        events: [Event.DamageInflicted],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async () => true, // 返回真 = 防止
      }),
    );
    give(room, a, 'slash');

    await room.useCard({ from: a, card: a.hand[0]!, to: [b], reason: CardUseReason.Play });

    expect(b.hp).toBe(4);
    expect(of(seen, Notify.DamageTaken)).toHaveLength(0);
  });
});

describe('判定通知', () => {
  const judgeWith = async (room: Room, who: Player, pattern: string, good: boolean) => {
    const judging: JudgeStruct = { who, pattern, good, reason: 'probe' };
    await room.judge(judging);
    return judging;
  };

  it('红色判定：带最终判定牌与成功', async () => {
    const { room, players, seen } = makeRoom();
    const top = room.createCard('slash', Suit.Heart, 9, CardType.Basic);
    room.setDrawPile([top]);

    await judgeWith(room, at(players, 0), '.|red', true);

    const [judged] = of(seen, Notify.JudgeFinished);
    expect((judged?.payload.card as Card).id).toBe(top.id);
    expect(judged?.payload.good).toBe(true);
  });

  it('黑色判定：good 为假', async () => {
    const { room, players, seen } = makeRoom();
    const top = room.createCard('slash', Suit.Spade, 9, CardType.Basic);
    room.setDrawPile([top]);

    await judgeWith(room, at(players, 0), '.|red', true);

    const [judged] = of(seen, Notify.JudgeFinished);
    expect(judged?.payload.good).toBe(false);
  });

  it('改判之后以最终牌为准', async () => {
    const { room, players, seen } = makeRoom();
    const top = room.createCard('slash', Suit.Spade, 9, CardType.Basic);
    const replacement = room.createCard('peach', Suit.Heart, 2, CardType.Basic);
    room.setDrawPile([top]);
    const retrier = at(players, 1);
    retrier.hand.push(replacement);
    retrier.hand.forEach((card) => room.setCardMapping(card.id, retrier, Place.Hand));
    room.addRule(
      defineSkill({
        name: 'spy-retrial',
        events: [Event.AskForRetrial],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async (_ev, payload: JudgeStruct) => {
          if (payload.card?.id === replacement.id) return false;
          await room.retrial(replacement, retrier, payload);
          return false;
        },
      }),
    );

    await judgeWith(room, at(players, 0), '.|red', true);

    const [judged] = of(seen, Notify.JudgeFinished);
    expect((judged?.payload.card as Card).id).toBe(replacement.id);
    expect(judged?.payload.good).toBe(true);
  });
});

describe('响应的来源', () => {
  it('【闪】响应【杀】时带来源', async () => {
    const { room, players, seen } = makeRoom();
    const a = at(players, 0);
    const b = at(players, 1);
    give(room, a, 'slash');
    give(room, b, 'jink');

    await room.useCard({ from: a, card: a.hand[0]!, to: [b], reason: CardUseReason.Play });

    const [responded] = of(seen, Notify.CardResponded);
    expect(responded?.payload.player).toBe(b);
    expect(responded?.payload.from).toBe(a);
  });

  it('南蛮入侵的询问带来源', async () => {
    const { room, players, seen } = makeRoom();
    const a = at(players, 0);
    give(room, a, 'savage_assault', CardType.Trick);

    await room.useCard({ from: a, card: a.hand[0]!, to: [], reason: CardUseReason.Play });

    const asked = of(seen, Notify.CardAsked);
    expect(asked.length).toBeGreaterThan(0);
    for (const entry of asked) expect(entry.payload.req).toMatchObject({ from: a });
  });

  it('万箭齐发的询问带来源', async () => {
    const { room, players, seen } = makeRoom();
    const a = at(players, 0);
    give(room, a, 'archery_attack', CardType.Trick);

    await room.useCard({ from: a, card: a.hand[0]!, to: [], reason: CardUseReason.Play });

    const asked = of(seen, Notify.CardAsked);
    expect(asked.length).toBeGreaterThan(0);
    for (const entry of asked) expect(entry.payload.req).toMatchObject({ from: a });
  });

  it('决斗的询问带来源（对面那个）', async () => {
    const { room, players, seen } = makeRoom();
    const a = at(players, 0);
    const b = at(players, 1);
    give(room, a, 'duel', CardType.Trick);
    b.agent = quiet();

    await room.useCard({ from: a, card: a.hand[0]!, to: [b], reason: CardUseReason.Play });

    const asked = of(seen, Notify.CardAsked).filter(
      (entry) => (entry.payload.req as CardRequest).pattern === 'slash',
    );
    expect(asked.length).toBeGreaterThan(0);
    expect((asked[0]?.payload.req as CardRequest).from).toBe(a);
  });
});
