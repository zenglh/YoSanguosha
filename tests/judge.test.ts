import { describe, expect, it } from 'vitest';
import {
  CardType,
  CardUseReason,
  DamageNature,
  Event,
  Frequency,
  Phase,
  Place,
  Player,
  Room,
  Suit,
  buildStandardDeck,
  cardDefOf,
  defaultCardDef,
  defineSkill,
  judgeGood,
  proceedPhase,
  registerCardDef,
} from '../src/engine';
import type { Agent, DamageStruct, JudgeStruct } from '../src/engine';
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

const makeRoom = (count = 3, deckSize = 30) => {
  const room = new Room({ seed: 1, presenter: recorder() });
  const players: Player[] = [];
  for (let seat = 0; seat < count; seat++) {
    players.push(room.addPlayer(new Player(seat, seat, `P${seat}`, 4, new AiAgent())));
  }
  room.setDrawPile(buildStandardDeck(room, deckSize));
  return { room, players };
};

const at = (players: Player[], index: number): Player => {
  const player = players[index];
  if (!player) throw new Error(`没有第 ${index} 号角色`);
  return player;
};

/** 造一张牌放进某人的手牌 / 判定区，并登记位置 */
const give = (
  room: Room,
  player: Player,
  name: string,
  place: Place = Place.Hand,
  suit: Suit = Suit.Spade,
  number = 7,
) => {
  const card = room.createCard(name, suit, number, CardType.Trick);
  player.addCard(card, place);
  room.setCardMapping(card.id, player, place);
  return card;
};

/** 把牌堆换成指定的几张（判定牌要可控） */
const stackDeck = (room: Room, cards: Array<{ name: string; suit: Suit; number: number }>) => {
  const built = cards.map((spec) =>
    room.createCard(spec.name, spec.suit, spec.number, CardType.Basic),
  );
  room.setDrawPile(built);
  return built;
};

const spyEvents = (room: Room, events: readonly Event[], log: string[]) => {
  room.addRule(
    defineSkill({
      name: `spy-${events.join('-')}`,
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

describe('判定的四道通知', () => {
  it('按序各发一次', async () => {
    const { room, players } = makeRoom();
    const p = at(players, 0);
    const log: string[] = [];
    spyEvents(
      room,
      [Event.StartJudge, Event.AskForRetrial, Event.FinishRetrial, Event.FinishJudge],
      log,
    );

    await room.judge({ who: p, pattern: '.', good: true, reason: 'test' });

    expect(log.filter((ev) => ev !== Event.AskForRetrial)).toEqual([
      Event.StartJudge,
      Event.FinishRetrial,
      Event.FinishJudge,
    ]);
    // 逐人一次（3 人局）
    expect(log.filter((ev) => ev === Event.AskForRetrial)).toHaveLength(3);
  });

  it('改判通知对每个存活角色各一次', async () => {
    const { room, players } = makeRoom(3);
    const p = at(players, 0);
    let count = 0;
    room.addRule(
      defineSkill({
        name: 'count-retrial',
        events: [Event.AskForRetrial],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async () => {
          count += 1;
          return false;
        },
      }),
    );

    await room.judge({ who: p, pattern: '.', good: true, reason: 'test' });

    expect(count).toBe(3);
  });

  it('抽牌前的通知返回「打断」则不抽牌（技能自己指定判定牌）', async () => {
    const { room, players } = makeRoom();
    const p = at(players, 0);
    const given = room.createCard('slash', Suit.Heart, 3, CardType.Basic);
    // 牌堆里留一张：若真的抽了牌，它会被拿走——这条断言才有信息量
    const spare = room.createCard('jink', Suit.Club, 9, CardType.Basic);
    room.setDrawPile([spare]);
    room.addRule(
      defineSkill({
        name: 'provide-judge-card',
        events: [Event.StartJudge],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async (_ev, payload: JudgeStruct) => {
          payload.card = given;
          return true;
        },
      }),
    );

    await room.judge({ who: p, pattern: '.|heart', good: true, reason: 'test' });

    // 那张牌还在牌堆里——说明根本没抽牌（不是「牌堆空所以没得抽」）
    expect(room.deck.map((card) => card.id)).toEqual([spare.id]);
    expect(given.id).toBeGreaterThan(0);
  });
});

describe('判定结果的表达', () => {
  const judgeWith = async (suit: Suit, number: number, pattern: string, good: boolean) => {
    const { room, players } = makeRoom(1);
    const p = at(players, 0);
    stackDeck(room, [{ name: 'slash', suit, number }]);
    const judging: JudgeStruct = { who: p, pattern, good, reason: 'test' };
    await room.judge(judging);
    return { room, judging };
  };

  it('表达式命中且期望为真 → 成功', async () => {
    const { judging } = await judgeWith(Suit.Heart, 5, '.|heart', true);
    expect(judgeGood(judging)).toBe(true);
  });

  it('表达式命中但期望为假 → 失败', async () => {
    const { judging } = await judgeWith(Suit.Spade, 5, '.|spade|2~9', false);
    expect(judgeGood(judging)).toBe(false);
  });

  it('表达式没命中且期望为真 → 失败', async () => {
    const { judging } = await judgeWith(Suit.Spade, 5, '.|heart', true);
    expect(judgeGood(judging)).toBe(false);
  });

  it('判定牌进判定暂存区，结束后进弃牌堆', async () => {
    const { room, players } = makeRoom(1);
    const p = at(players, 0);
    const [card] = stackDeck(room, [{ name: 'slash', suit: Suit.Heart, number: 5 }]);
    if (!card) throw new Error('没有牌');
    let placeDuringEvent: Place | undefined;
    room.addRule(
      defineSkill({
        name: 'spy-judge-place',
        events: [Event.FinishRetrial],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async () => {
          placeDuringEvent = room.getCardPlace(card.id);
          return false;
        },
      }),
    );

    await room.judge({ who: p, pattern: '.', good: true, reason: 'test' });

    expect(placeDuringEvent).toBe(Place.Judge);
    expect(room.getCardPlace(card.id)).toBe(Place.DiscardPile);
  });
});

describe('改判', () => {
  it('换牌之后读到的是按新牌算的结果，旧牌进弃牌堆', async () => {
    const { room, players } = makeRoom(1);
    const p = at(players, 0);
    const [drawn] = stackDeck(room, [{ name: 'slash', suit: Suit.Spade, number: 5 }]);
    if (!drawn) throw new Error('没有牌');
    const replacement = give(room, p, 'jink', Place.Hand, Suit.Heart, 5);
    room.addRule(
      defineSkill({
        name: 'retrial-to-heart',
        events: [Event.AskForRetrial],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async (_ev, payload: JudgeStruct) => {
          await room.retrial(replacement, p, payload);
          return false;
        },
      }),
    );
    let placeAtFinishRetrial: Place | undefined;
    room.addRule(
      defineSkill({
        name: 'spy-retrial-place',
        events: [Event.FinishRetrial],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async () => {
          placeAtFinishRetrial = room.getCardPlace(replacement.id);
          return false;
        },
      }),
    );
    const judging: JudgeStruct = { who: p, pattern: '.|heart', good: true, reason: 'test' };

    await room.judge(judging);

    // 换成了红桃 → 判定成功（按新牌现算，没人手动刷新）
    expect(judgeGood(judging)).toBe(true);
    expect(judging.card?.id).toBe(replacement.id);
    // 改判的那一刻：新牌在判定暂存区
    expect(placeAtFinishRetrial).toBe(Place.Judge);
    // 判定收尾之后：新牌与旧牌都在弃牌堆
    expect(room.getCardPlace(replacement.id)).toBe(Place.DiscardPile);
    expect(room.getCardPlace(drawn.id)).toBe(Place.DiscardPile);
  });
});

describe('判定阶段', () => {
  it('判定区的牌后进先出', async () => {
    const { room, players } = makeRoom(2);
    const p = at(players, 0);
    const order: string[] = [];
    room.addRule(
      defineSkill({
        name: 'spy-judge-order',
        events: [Event.FinishRetrial],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async (_ev, payload: JudgeStruct) => {
          order.push(payload.reason);
          return false;
        },
      }),
    );
    const first = give(room, p, 'indulgence', Place.DelayedTrick);
    const second = give(room, p, 'lightning', Place.DelayedTrick);

    // 手动跑判定阶段（不跟回合驱动，免得被别的阶段干扰）
    await runJudgePhase(room, p);

    expect(order).toEqual(['lightning', 'indulgence']);
    expect(room.discardPile.map((card) => card.id)).toEqual(
      expect.arrayContaining([first.id, second.id]),
    );
  });

  it('判定区的牌被真正的无懈抵消 → 走 onCanceled', async () => {
    const { room, players } = makeRoom(2);
    const p = at(players, 0);
    const b = at(players, 1);
    const trick = give(room, p, 'indulgence', Place.DelayedTrick);
    give(room, b, 'nullification');
    b.agent = responder;
    const asked: string[] = [];
    for (const player of room.players) {
      const inner = player.agent;
      player.agent = {
        ...inner,
        askForCard: async (self, req) => {
          asked.push(`${self.name}:${req.pattern}`);
          return inner.askForCard(self, req);
        },
      };
    }

    await runJudgePhase(room, p);

    expect(asked).toEqual(['P1:nullification']);
    // 乐不思蜀被抵消 → 不跳过出牌阶段，牌进弃牌堆
    expect(p.skippedPhases.size).toBe(0);
    expect(room.getCardPlace(trick.id)).toBe(Place.DiscardPile);
  });

  it('被取消的牌走牌型自己声明的处理', async () => {
    const { room, players } = makeRoom(2);
    const p = at(players, 0);
    let canceled = false;
    registerCardDef('test-cancelable-trick', {
      ...defaultCardDef,
      targetFixed: () => true,
      isCancelable: () => true,
      targetFilter: (selected) => selected.length === 0,
      onEffect: async () => {
        throw new Error('被抵消的牌不该执行生效流程');
      },
      // 真实的两张延时锦囊在「被取消」时都会把牌挪走（闪电传下家、乐进弃牌堆）；
      // 这里照做，顺带钉住「取消之后牌必须离开判定区」这条
      onCanceled: async (r, c) => {
        canceled = true;
        await r.discardCards(p, [c]);
      },
    });
    const trick = give(room, p, 'test-cancelable-trick', Place.DelayedTrick);
    room.addRule(
      defineSkill({
        name: 'cancel-judge-card',
        events: [Event.CardEffected],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async (_ev, payload) => {
          payload.nullified = true;
          return false;
        },
      }),
    );

    await runJudgePhase(room, p);

    expect(canceled).toBe(true);
    expect(room.getCardPlace(trick.id)).toBe(Place.DiscardPile);
  });

  it('角色已阵亡则不结算他的判定区', async () => {
    const { room, players } = makeRoom(2);
    const p = at(players, 0);
    give(room, p, 'lightning', Place.DelayedTrick);
    p.alive = false;

    await runJudgePhase(room, p);

    expect(room.deck).toHaveLength(30); // 没抽判定牌
  });
});

describe('阶段跳过的两种来源', () => {
  const makeSkipRoom = () => {
    const { room, players } = makeRoom(1);
    const p = at(players, 0);
    const proceeded: string[] = [];
    room.addRule(
      defineSkill({
        name: 'spy-proceed',
        events: [Event.PhaseProceeding],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async () => {
          if (p.phase === Phase.Play) proceeded.push('play');
          return false;
        },
      }),
    );
    return { room, p, proceeded };
  };

  it('标记跳过是硬跳过：技能反悔也救不回来', async () => {
    const { room, p, proceeded } = makeSkipRoom();
    room.addRule(
      defineSkill({
        name: 'try-to-rescue',
        events: [Event.PhaseSkipping],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        // 返回假 = 反悔（把这一阶段救回来）——对技能声明的跳过有效，对标记无效
        effect: async () => false,
      }),
    );
    p.skipPhase(Phase.Play);

    await room.runTurn(p);

    expect(proceeded).toEqual([]);
  });

  it('技能声明的跳过可以被反悔', async () => {
    const { room, p, proceeded } = makeSkipRoom();
    room.addRule(
      defineSkill({
        name: 'ask-to-skip',
        events: [Event.PhaseChanging],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async (_ev, payload) => payload.to === Phase.Play,
      }),
    );
    room.addRule(
      defineSkill({
        name: 'rescue-it',
        events: [Event.PhaseSkipping],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async () => false,
      }),
    );

    await room.runTurn(p);

    expect(proceeded).toEqual(['play']);
  });
});

describe('判定区与标记的杂项', () => {
  it('containsTrick 按牌名查判定区', () => {
    const { room, players } = makeRoom(2);
    const p = at(players, 0);

    expect(p.containsTrick('lightning')).toBe(false);
    give(room, p, 'lightning', Place.DelayedTrick);
    expect(p.containsTrick('lightning')).toBe(true);
    expect(p.containsTrick('indulgence')).toBe(false);
  });

  it('「跳过阶段」的标记在回合结束时清掉', async () => {
    const { room, players } = makeRoom(2);
    const p = at(players, 0);
    p.skipPhase(Phase.Play);

    await room.runTurn(p);

    expect(p.skippedPhases.size).toBe(0);
  });

  it('判定阶段结算时，结算负载的来源是目标自己', async () => {
    const { room, players } = makeRoom(2);
    const p = at(players, 0);
    give(room, p, 'lightning', Place.DelayedTrick);
    const seen: string[] = [];
    room.addRule(
      defineSkill({
        name: 'spy-effect-from',
        events: [Event.CardEffected],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async (_ev, payload) => {
          seen.push(`${payload.from.name}->${payload.to.name}`);
          return false;
        },
      }),
    );

    await runJudgePhase(room, p);

    // 延时锦囊没有「使用者」，来源传的是目标自己（照 design 的 D6）
    expect(seen).toEqual(['P0->P0']);
  });
});

describe('乐不思蜀', () => {
  it('判定不是红桃 → 跳过出牌阶段，牌进弃牌堆', async () => {
    const { room, players } = makeRoom(2);
    const a = at(players, 0);
    const b = at(players, 1);
    stackDeck(room, [{ name: 'slash', suit: Suit.Spade, number: 5 }]);
    const card = give(room, a, 'indulgence');

    await room.useCard({ from: a, card, to: [b], reason: CardUseReason.Play });
    // 用牌期只是把牌放进判定区，没有结算
    expect(room.getCardPlace(card.id)).toBe(Place.DelayedTrick);

    // 判定阶段
    const proceeded: string[] = [];
    room.addRule(
      defineSkill({
        name: 'spy-play-proceed',
        events: [Event.PhaseProceeding],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async () => {
          if (b.phase === Phase.Play) proceeded.push('play');
          return false;
        },
      }),
    );
    await runJudgePhase(room, b);
    await room.runTurn(b);

    expect(proceeded).toEqual([]); // 出牌阶段被跳过
    expect(b.judgeZone).toEqual([]); // 判定走完就走了
  });

  it('判定是红桃 → 无事发生', async () => {
    const { room, players } = makeRoom(2);
    const b = at(players, 1);
    stackDeck(room, [{ name: 'slash', suit: Suit.Heart, number: 5 }]);
    give(room, b, 'indulgence', Place.DelayedTrick);

    await runJudgePhase(room, b);

    expect(b.skippedPhases.size).toBe(0);
  });

  it('不能对自己用；目标已有乐则不可指定', () => {
    const { room, players } = makeRoom(2);
    const a = at(players, 0);
    const b = at(players, 1);
    const card = give(room, a, 'indulgence');
    const def = cardDefOf('indulgence');

    expect(def.targetFilter([], a, a, card)).toBe(false);
    expect(def.targetFilter([], b, a, card)).toBe(true);

    give(room, b, 'indulgence', Place.DelayedTrick);
    expect(def.targetFilter([], b, a, card)).toBe(false);
    // 自己手上那张还没放出去，不算「别人已有」
    expect(def.targetFilter([], b, a, b.judgeZone[0]!)).toBe(true);
  });
});

describe('闪电', () => {
  it('经 useCard 使用时：进自己的判定区，不在用牌期结算、不问无懈', async () => {
    const { room, players } = makeRoom(3);
    const a = at(players, 0);
    const b = at(players, 1);
    // 有人能打无懈：若用牌期去问无懈，这条会被抓到
    give(room, b, 'nullification');
    b.agent = responder;
    const bolt = give(room, a, 'lightning');
    const asked: string[] = [];
    for (const player of room.players) {
      const inner = player.agent;
      player.agent = {
        ...inner,
        askForCard: async (self, req) => {
          asked.push(`${self.name}:${req.pattern}`);
          return inner.askForCard(self, req);
        },
      };
    }
    const deckSize = room.deck.length;

    await room.useCard({ from: a, card: bolt, to: [], reason: CardUseReason.Play });

    // 牌进了**自己**的判定区（闪电是唯一「目标就是自己」的延时锦囊——判据按 owner 写会在这里翻车）
    expect(room.getCardPlace(bolt.id)).toBe(Place.DelayedTrick);
    expect(a.judgeZone.map((card) => card.id)).toEqual([bolt.id]);
    // 用牌期不结算：没抽判定牌、没挨雷伤
    expect(room.deck).toHaveLength(deckSize);
    expect(a.hp).toBe(4);
    // 用牌期不问无懈
    expect(asked.filter((ask) => ask.endsWith('nullification'))).toEqual([]);
  });

  it('判定黑桃 2~9 → 3 点雷伤、无来源，然后进弃牌堆', async () => {
    const { room, players } = makeRoom(2);
    const p = at(players, 0);
    stackDeck(room, [{ name: 'slash', suit: Suit.Spade, number: 5 }]);
    const bolt = give(room, p, 'lightning', Place.DelayedTrick);
    const dealt: DamageStruct[] = [];
    room.addRule(
      defineSkill({
        name: 'spy-bolt-damage',
        // 无来源的伤害**不发** `DamageCaused`（它只在有来源时发）——挂 `DamageInflicted`
        events: [Event.DamageInflicted],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async (_ev, payload) => {
          dealt.push(payload);
          return false;
        },
      }),
    );

    await runJudgePhase(room, p);

    expect(p.hp).toBe(1);
    expect(dealt[0]?.damage).toBe(3);
    expect(dealt[0]?.nature).toBe(DamageNature.Thunder);
    expect(dealt[0]?.from).toBeUndefined(); // 无来源
    expect(room.getCardPlace(bolt.id)).toBe(Place.DiscardPile);
  });

  it('判定不是黑桃 2~9 → 传给下家', async () => {
    const { room, players } = makeRoom(3);
    const p = at(players, 0);
    const next = at(players, 1);
    stackDeck(room, [{ name: 'slash', suit: Suit.Heart, number: 5 }]);
    const bolt = give(room, p, 'lightning', Place.DelayedTrick);

    await runJudgePhase(room, p);

    expect(p.judgeZone).toEqual([]);
    expect(next.judgeZone.map((card) => card.id)).toEqual([bolt.id]);
    expect(p.hp).toBe(4);
  });

  it('跳过已有闪电的人；没人可传就留在原地', async () => {
    const { room, players } = makeRoom(3);
    const p = at(players, 0);
    const next = at(players, 1);
    const last = at(players, 2);
    stackDeck(room, [{ name: 'slash', suit: Suit.Heart, number: 5 }]);
    const bolt = give(room, p, 'lightning', Place.DelayedTrick);
    give(room, next, 'lightning', Place.DelayedTrick); // 下家已有 → 跳过
    give(room, last, 'lightning', Place.DelayedTrick); // 再下一个也有 → 绕回自己

    await runJudgePhase(room, p);

    expect(p.judgeZone.map((card) => card.id)).toEqual([bolt.id]);
  });

  it('只能对自己用；身上已有闪电则不可再用', () => {
    const { room, players } = makeRoom(2);
    const a = at(players, 0);
    const b = at(players, 1);
    const card = give(room, a, 'lightning');
    const def = cardDefOf('lightning');

    expect(def.targetFilter([], b, a, card)).toBe(false);
    expect(def.targetFilter([], a, a, card)).toBe(true);

    give(room, a, 'lightning', Place.DelayedTrick);
    expect(def.targetFilter([], a, a, card)).toBe(false);
  });
});

/** 判定阶段：测试里直接调阶段的通用工作（不走整个回合驱动） */
async function runJudgePhase(room: Room, player: Player): Promise<void> {
  player.phase = Phase.Judge;
  await proceedPhase(room, player, Phase.Judge);
  player.phase = Phase.NotActive;
}
