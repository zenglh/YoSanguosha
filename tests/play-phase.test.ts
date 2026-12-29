import { describe, expect, it } from 'vitest';
import {
  CardType,
  Event,
  Frequency,
  HandlingMethod,
  Phase,
  Place,
  Player,
  Suit,
  defineSkill,
  playPhase,
} from '../src/engine';
import type {
  Agent,
  Card,
  CardChoiceRequest,
  CardRequest,
  DiscardRequest,
  UseCardAnswer,
  UseCardRequest,
} from '../src/engine';
import { AiAgent } from '../src/ai/ai-agent';
import { Room } from '../src/engine/room';
import { recorder } from './helpers';

/** 只控制出牌阶段应答的 Agent；其余询问一律走「最小合法」。 */
class StubAgent implements Agent {
  readonly asked: UseCardRequest[] = [];

  constructor(
    private readonly decide: (
      req: UseCardRequest,
      index: number,
    ) => UseCardAnswer | null = () => null,
  ) {}

  async askForCard(_player: Player, _req: CardRequest): Promise<null> {
    return null;
  }

  async askForUseCard(_player: Player, req: UseCardRequest): Promise<UseCardAnswer | null> {
    this.asked.push(req);
    return this.decide(req, this.asked.length - 1);
  }

  async askForChoice(): Promise<string> {
    return '';
  }

  async askForPlayerChosen(): Promise<null> {
    return null;
  }

  async askForSkillInvoke(): Promise<boolean> {
    return false;
  }

  async askForDiscard(_player: Player, req: DiscardRequest) {
    return req.candidates.slice(0, req.count);
  }

  async askForCardChosen(_player: Player, req: CardChoiceRequest): Promise<Card | null> {
    return req.visible[0] ?? null;
  }
}

const makeRoom = (count = 2) => {
  const presenter = recorder();
  const room = new Room({ seed: 1, presenter });
  for (let seat = 0; seat < count; seat++) {
    room.addPlayer(new Player(seat, seat, `P${seat}`, 4, new StubAgent()));
  }
  return { room, presenter };
};

const inHand = (room: Room, player: Player, name = 'slash') => {
  const card = room.createCard(name, Suit.Spade, 7, CardType.Basic);
  player.hand.push(card);
  room.setCardMapping(card.id, player, Place.Hand);
  return card;
};

/** 取第一张候选 + 它的第一个合法目标 */
const firstOf = (req: UseCardRequest): UseCardAnswer | null => {
  const candidate = req.candidates[0];
  if (!candidate) return null;
  const target = candidate.targets[0];
  return { card: candidate.card, targets: target ? [target] : [] };
};

describe('出牌阶段的询问接口', () => {
  it('正常应答：牌与目标都在候选里，并发出询问通知', async () => {
    const { room, presenter } = makeRoom();
    const player = room.players[0]!;
    player.agent = new StubAgent((req) => firstOf(req));
    inHand(room, player);

    const answer = await room.askForUseCard(player, {
      candidates: room.usableCardsOf(player),
    });

    expect(answer?.card.objectName).toBe('slash');
    expect(answer?.targets.map((p) => p.name)).toEqual(['P1']);
    expect(presenter.log.some((line) => line.startsWith('useCardAsked'))).toBe(true);
  });

  it('给出的牌不在候选里必须报错', async () => {
    const { room } = makeRoom();
    const player = room.players[0]!;
    const foreign = room.createCard('foreign', Suit.Spade, 1, CardType.Basic);
    player.agent = new StubAgent(() => ({ card: foreign, targets: [] }));
    inHand(room, player);

    await expect(
      room.askForUseCard(player, { candidates: room.usableCardsOf(player) }),
    ).rejects.toThrow('不在候选里');
  });

  it('给出的目标不合法必须报错', async () => {
    const { room } = makeRoom();
    const player = room.players[0]!;
    inHand(room, player);
    // 候选里不含自己（默认牌型不许指定自己）
    player.agent = new StubAgent((req) => {
      const candidate = req.candidates[0];
      return candidate ? { card: candidate.card, targets: [player] } : null;
    });

    await expect(
      room.askForUseCard(player, { candidates: room.usableCardsOf(player) }),
    ).rejects.toThrow('不合法的目标');
  });

  it('放弃时返回 null', async () => {
    const { room } = makeRoom();
    const player = room.players[0]!;
    inHand(room, player);

    await expect(
      room.askForUseCard(player, { candidates: room.usableCardsOf(player) }),
    ).resolves.toBeNull();
  });
});

describe('AI 的最小出牌策略', () => {
  it('有候选就出第一张，目标取它的第一个合法目标', async () => {
    const { room } = makeRoom(3);
    const player = room.players[0]!;
    player.agent = new AiAgent();
    const first = inHand(room, player);
    inHand(room, player);

    const candidates = room.usableCardsOf(player);
    expect(candidates).toHaveLength(2);

    const answer = await player.agent.askForUseCard(player, { candidates });

    expect(answer?.card.id).toBe(first.id);
    expect(answer?.targets).toEqual(candidates[0]?.targets.slice(0, 1));
  });

  it('没有候选就放弃', async () => {
    const { room } = makeRoom();
    const player = room.players[0]!;
    player.agent = new AiAgent();

    const answer = await player.agent.askForUseCard(player, {
      candidates: room.usableCardsOf(player),
    });

    expect(answer).toBeNull();
  });
});

describe('出牌阶段的循环', () => {
  it('连续两次出牌后放弃', async () => {
    const { room } = makeRoom(3);
    const player = room.players[0]!;
    const agent = new StubAgent((req, index) => (index < 2 ? firstOf(req) : null));
    player.agent = agent;
    inHand(room, player);
    inHand(room, player);
    inHand(room, player);

    await playPhase(room, player);

    expect(agent.asked).toHaveLength(3);
    expect(player.hand).toHaveLength(1);
    expect(room.discardPile).toHaveLength(2);
  });

  it('一上来就放弃则不执行任何用牌', async () => {
    const { room } = makeRoom();
    const player = room.players[0]!;
    const agent = new StubAgent(() => null);
    player.agent = agent;
    inHand(room, player);

    await playPhase(room, player);

    expect(agent.asked).toHaveLength(1);
    expect(player.hand).toHaveLength(1);
    expect(room.discardPile).toHaveLength(0);
  });

  it('询问之间玩家已不在场上就不再问', async () => {
    const { room } = makeRoom();
    const player = room.players[0]!;
    player.agent = new StubAgent((req) => {
      const answer = firstOf(req);
      player.alive = false;
      return answer;
    });
    inHand(room, player);
    inHand(room, player);

    await playPhase(room, player);

    expect((player.agent as StubAgent).asked).toHaveLength(1);
  });

  it('循环里出的牌走 useCard 主流程', async () => {
    const { room } = makeRoom();
    const player = room.players[0]!;
    player.agent = new StubAgent((req, index) => (index < 1 ? firstOf(req) : null));
    const card = inHand(room, player);
    const used: string[] = [];
    room.addRule(
      defineSkill({
        name: 'spy-used',
        events: [Event.CardUsed],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async (_ev, payload) => {
          used.push(payload.card.objectName);
          return false;
        },
      }),
    );

    await playPhase(room, player);

    expect(used).toEqual(['slash']);
    expect(room.getCardPlace(card.id)).toBe(Place.DiscardPile);
  });

  it('回合的 Play 档接上了循环：摸完牌就问、出掉一张后放弃', async () => {
    const { room } = makeRoom(3);
    const player = room.players[0]!;
    const agent = new StubAgent((req, index) => (index < 1 ? firstOf(req) : null));
    player.agent = agent;
    // **受控牌堆**：真牌堆里第一张可能是装备（phase14 起装上就不进弃牌堆了），
    // 期望值会随牌表内容漂——这条要测的是「Play 档接上了循环」，不是牌堆内容
    const deck = [
      room.createCard('slash', Suit.Spade, 7, CardType.Basic),
      room.createCard('slash', Suit.Heart, 8, CardType.Basic),
    ];
    room.setDrawPile(deck);

    await room.runTurn(player);

    // 摸牌阶段摸了 2 张 → 出掉 1 张、手里剩 1 张（≤ 体力值，弃牌阶段不动它）
    expect(agent.asked).toHaveLength(2);
    expect(player.hand).toHaveLength(1);
    expect(room.discardPile).toHaveLength(1);
  });

  it('一张能出的牌都没有时：照样问一次，放弃后阶段收尾', async () => {
    const { room } = makeRoom(2);
    const player = room.players[0]!;
    const agent = new StubAgent(() => null);
    player.agent = agent;

    await playPhase(room, player);

    // 手牌为空 → 候选为空，仍然问了一次（应答方唯一合理的选择是放弃）
    expect(agent.asked).toHaveLength(1);
    expect(agent.asked[0]?.candidates).toEqual([]);
  });
});

describe('计数与禁限的复位', () => {
  it('进入出牌阶段清空计数，退出时再清一次', async () => {
    const { room } = makeRoom();
    const player = room.players[0]!;
    // 上一回合残留的计数
    player.phase = Phase.NotActive;
    player.history.set('slash', 5);

    const seen: string[] = [];
    room.addRule(
      defineSkill({
        name: 'spy-history',
        events: [Event.PhaseProceeding, Event.TurnEnd],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async (ev) => {
          if (ev === Event.PhaseProceeding && player.phase === Phase.Play) {
            // 进入清空发生之后、出牌阶段做任何事之前
            seen.push(`enter:${player.usedTimes('slash')}`);
            player.addHistory('slash');
            seen.push(`during:${player.usedTimes('slash')}`);
          } else if (ev === Event.TurnEnd) {
            seen.push(`end:${player.usedTimes('slash')}`);
          }
          return false;
        },
      }),
    );

    await room.runTurn(player);

    expect(seen).toEqual(['enter:0', 'during:1', 'end:0']);
  });

  it('出牌阶段被跳过时，进入的清空照常发生', async () => {
    const { room } = makeRoom();
    const player = room.players[0]!;
    player.phase = Phase.NotActive;
    player.history.set('slash', 5);

    let proceededPlay = false;
    room.addRule(
      defineSkill({
        name: 'skip-play',
        events: [Event.PhaseChanging],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async (_ev, change) => change.to === Phase.Play,
      }),
    );
    room.addRule(
      defineSkill({
        name: 'confirm-skip',
        events: [Event.PhaseSkipping],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async () => true,
      }),
    );
    room.addRule(
      defineSkill({
        name: 'spy-play',
        events: [Event.PhaseProceeding],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async () => {
          if (player.phase === Phase.Play) proceededPlay = true;
          return false;
        },
      }),
    );

    await room.runTurn(player);

    expect(proceededPlay).toBe(false);
    expect(player.history.size).toBe(0);
  });

  it('本回合中途离场时，回合末的清理照样发生', async () => {
    const { room } = makeRoom();
    const player = room.players[0]!;
    const slash = room.createCard('slash', Suit.Spade, 7, CardType.Basic);
    player.setCardLimitation(HandlingMethod.Use, 'slash', true);
    // 出牌阶段中途离场（phase10 的死亡会走到这里）
    room.addRule(
      defineSkill({
        name: 'die-mid-turn',
        events: [Event.PhaseProceeding],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async () => {
          if (player.phase === Phase.Play) player.alive = false;
          return false;
        },
      }),
    );

    await room.runTurn(player);

    expect(player.isCardLimited(slash, HandlingMethod.Use)).toBe(false);
    // 中途离场的人不能停在出牌阶段上（照 `serverplayer.cpp:800-801`）
    expect(player.phase).toBe(Phase.NotActive);
  });

  it('TurnStart 被打断时，回合末的清理照样发生', async () => {
    const { room } = makeRoom();
    const player = room.players[0]!;
    const slash = room.createCard('slash', Suit.Spade, 7, CardType.Basic);
    player.setCardLimitation(HandlingMethod.Use, 'slash', true);
    room.addRule(
      defineSkill({
        name: 'break-turn-start',
        events: [Event.TurnStart],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async () => true,
      }),
    );

    await room.runTurn(player);

    expect(player.isCardLimited(slash, HandlingMethod.Use)).toBe(false);
  });

  it('回合结束时清本回合禁限、保留永久禁限', async () => {
    const { room } = makeRoom();
    const player = room.players[0]!;
    const slash = room.createCard('slash', Suit.Spade, 7, CardType.Basic);
    const jink = room.createCard('jink', Suit.Heart, 2, CardType.Basic);
    player.setCardLimitation(HandlingMethod.Use, 'slash', true);
    player.setCardLimitation(HandlingMethod.Use, 'jink', false);

    await room.runTurn(player);

    expect(player.isCardLimited(slash, HandlingMethod.Use)).toBe(false);
    expect(player.isCardLimited(jink, HandlingMethod.Use)).toBe(true);
  });
});
