import { describe, expect, it } from 'vitest';
import { AiAgent } from '../src/ai/ai-agent';
import {
  CardType,
  CardUseReason,
  DamageNature,
  EquipSlot,
  HandlingMethod,
  Place,
  Player,
  Role,
  Room,
  Suit,
} from '../src/engine';
import type { Agent, Card, CardCandidate, CardRequest } from '../src/engine';
import { recorder } from './helpers';

/** 谁都不出牌、什么都不发动——用来把某个玩家的应答接管掉 */
const silent: Agent = {
  askForCard: async () => null,
  askForUseCard: async () => null,
  askForChoice: async (_player, req) => req.choices[0] ?? '',
  askForPlayerChosen: async () => null,
  askForSkillInvoke: async () => false,
  askForCardChosen: async (_player, req) => req.visible[0] ?? null,
  askForDiscard: async (_player, req) => req.candidates.slice(0, req.count),
};

const makeRoom = (seed = 1, count = 3) => {
  const room = new Room({ seed, presenter: recorder() });
  const players: Player[] = [];
  for (let seat = 0; seat < count; seat++) {
    players.push(room.addPlayer(new Player(seat, seat, `P${seat}`, 4, new AiAgent())));
  }
  return { room, players };
};

const at = (players: readonly Player[], index: number): Player => {
  const player = players[index];
  if (!player) throw new Error(`没有第 ${index} 号角色`);
  return player;
};

const give = (
  room: Room,
  player: Player,
  name: string,
  type: CardType = CardType.Basic,
  suit: Suit = Suit.Heart,
): Card => {
  const card = room.createCard(name, suit, 7, type);
  player.hand.push(card);
  room.setCardMapping(card.id, player, Place.Hand);
  return card;
};

/**
 * 手搓一条候选。**只在测「评分本身」时用**——引擎能造出来的候选另有集成用例
 * （见「走引擎算出的真实候选」一节），别让手搓的候选替引擎背书。
 */
const candidate = (card: Card, targets: Player[] = []): CardCandidate => ({ card, targets });

/** 往**判定区**塞一张延时锦囊（压在身上的那种，拿走它是帮忙） */
const giveInJudgeZone = (room: Room, player: Player, name: string): Card => {
  const card = room.createCard(name, Suit.Spade, 6, CardType.Trick);
  player.addCard(card, Place.DelayedTrick);
  room.setCardMapping(card.id, player, Place.DelayedTrick);
  return card;
};

const ask = (agent: AiAgent, player: Player, candidates: CardCandidate[]) =>
  agent.askForUseCard(player, { candidates });

// ── 询问携带上下文 ────────────────────────────────────────────────────────

describe('询问携带上下文', () => {
  it('濒死求桃的询问带上「为谁求桃」', async () => {
    const { room, players } = makeRoom(1, 3);
    const victim = at(players, 0);
    const attacker = at(players, 1);
    const saver = at(players, 2);
    victim.setHp(1);

    const seen: CardRequest[] = [];
    saver.agent = {
      ...silent,
      askForCard: async (_player, req) => {
        seen.push(req);
        return null;
      },
    };

    await room.damage({
      to: victim,
      from: attacker,
      damage: 1,
      nature: DamageNature.Normal,
      chain: false,
    });

    expect(seen.length).toBeGreaterThan(0);
    expect(seen[0]?.context?.kind).toBe('rescue');
    expect(seen[0]?.context?.target).toBe(victim);
  });

  it('无懈可击的询问带上被无懈的那张牌与它的来源', async () => {
    const { room, players } = makeRoom(1, 3);
    const attacker = at(players, 0);
    const victim = at(players, 1);
    const holder = at(players, 2);
    give(room, victim, 'slash'); // 让受害者的区域里有牌，好被拆
    give(room, holder, 'nullification', CardType.Trick);

    const seen: CardRequest[] = [];
    holder.agent = {
      ...silent,
      askForCard: async (_player, req) => {
        seen.push(req);
        return null;
      },
    };

    const dismantlement = give(room, attacker, 'dismantlement', CardType.Trick);
    await room.useCard({
      from: attacker,
      card: dismantlement,
      to: [victim],
      reason: CardUseReason.Play,
    });

    expect(seen.length).toBeGreaterThan(0);
    expect(seen[0]?.context?.kind).toBe('nullify');
    expect(seen[0]?.context?.card?.id).toBe(dismantlement.id);
    expect(seen[0]?.context?.from).toBe(attacker);
  });

  it('不带上下文的询问照常工作', async () => {
    const { room, players } = makeRoom(1, 2);
    const player = at(players, 0);
    const jink = give(room, player, 'jink');

    const card = await new AiAgent().askForCard(player, {
      pattern: 'jink',
      prompt: 'test',
      candidates: player.matchingCards('jink', HandlingMethod.Response),
      method: 'response',
    });

    expect(card?.id).toBe(jink.id);
  });
});

// ── 敌我口径 ──────────────────────────────────────────────────────────────

describe('敌我口径', () => {
  /** 造一张「我是某身份、有个主公」的桌子 */
  const withLord = (myRole: Role | undefined) => {
    const { room, players } = makeRoom(1, 3);
    const lord = at(players, 0);
    const me = at(players, 1);
    const other = at(players, 2);
    lord.role = Role.Lord;
    if (myRole !== undefined) me.role = myRole;
    return { room, lord, me, other };
  };

  it('忠臣不拿【杀】打主公', async () => {
    const { room, lord, me } = withLord(Role.Loyalist);
    const slash = give(room, me, 'slash');

    await expect(ask(new AiAgent(), me, [candidate(slash, [lord])])).resolves.toBeNull();
  });

  it('反贼会拿【杀】打主公', async () => {
    const { room, lord, me } = withLord(Role.Rebel);
    const slash = give(room, me, 'slash');

    const answer = await ask(new AiAgent(), me, [candidate(slash, [lord])]);

    expect(answer?.card.id).toBe(slash.id);
  });

  it('内奸会拿【杀】打主公', async () => {
    const { room, lord, me } = withLord(Role.Renegade);
    const slash = give(room, me, 'slash');

    const answer = await ask(new AiAgent(), me, [candidate(slash, [lord])]);

    expect(answer?.card.id).toBe(slash.id);
  });

  it('反贼在两把【杀】之间优先打主公', async () => {
    const { room, lord, me, other } = withLord(Role.Rebel);
    const slashToOther = give(room, me, 'slash', CardType.Basic, Suit.Spade); // 故意排在前面
    const slashToLord = give(room, me, 'slash', CardType.Basic, Suit.Club);

    const answer = await ask(new AiAgent(), me, [
      candidate(slashToOther, [other]),
      candidate(slashToLord, [lord]),
    ]);

    expect(answer?.card.id).toBe(slashToLord.id);
  });

  it('其余角色之间不分敌我：忠臣照打非主公', async () => {
    const { room, me, other } = withLord(Role.Loyalist);
    const slash = give(room, me, 'slash');

    const answer = await ask(new AiAgent(), me, [candidate(slash, [other])]);

    expect(answer?.card.id).toBe(slash.id);
  });

  it('没有身份的局面不崩，也不判敌我', async () => {
    const { room, me, other } = withLord(undefined);
    const slash = give(room, me, 'slash');

    const answer = await ask(new AiAgent(), me, [candidate(slash, [other])]);

    expect(answer?.card.id).toBe(slash.id);
  });

  it('对友方有益的牌照用（忠臣照样用【桃园结义】给主公回血）', async () => {
    // 【桃园结义】是**救**所有人的，方向与【杀】相反；友方保护只拦「有害」的牌。
    const { room, lord, me, other } = withLord(Role.Loyalist);
    const salvation = give(room, me, 'god_salvation', CardType.Trick);

    const answer = await ask(new AiAgent(), me, [candidate(salvation, [lord, other])]);

    expect(answer?.card.id).toBe(salvation.id);
  });

  it('有别的选择时不放弃行动', async () => {
    const { room, lord, me } = withLord(Role.Loyalist);
    const slashToLord = give(room, me, 'slash', CardType.Basic, Suit.Spade);
    const equip = give(room, me, 'Crossbow', CardType.Equip, Suit.Club);

    const answer = await ask(new AiAgent(), me, [
      candidate(slashToLord, [lord]),
      candidate(equip),
    ]);

    expect(answer?.card.id).toBe(equip.id);
  });

  // ── 对友方的取舍不只看【杀】：任何**对他有害**的牌都不出 ──

  it('忠臣不用【决斗】打主公', async () => {
    const { room, lord, me } = withLord(Role.Loyalist);
    const duel = give(room, me, 'duel', CardType.Trick);

    await expect(ask(new AiAgent(), me, [candidate(duel, [lord])])).resolves.toBeNull();
  });

  it('忠臣不用【乐不思蜀】贴主公', async () => {
    const { room, lord, me } = withLord(Role.Loyalist);
    const indulgence = give(room, me, 'indulgence', CardType.Trick);

    await expect(ask(new AiAgent(), me, [candidate(indulgence, [lord])])).resolves.toBeNull();
  });

  it('忠臣不拆主公手里的牌（判定区空着时，过河拆桥对他没好处）', async () => {
    const { room, lord, me } = withLord(Role.Loyalist);
    const dismantlement = give(room, me, 'dismantlement', CardType.Trick);

    await expect(ask(new AiAgent(), me, [candidate(dismantlement, [lord])])).resolves.toBeNull();
  });

  it('忠臣会拆主公身上的【乐不思蜀】（那是帮他解围）', async () => {
    const { room, lord, me } = withLord(Role.Loyalist);
    giveInJudgeZone(room, lord, 'indulgence');
    const dismantlement = give(room, me, 'dismantlement', CardType.Trick);

    const answer = await ask(new AiAgent(), me, [candidate(dismantlement, [lord])]);

    expect(answer?.card.id).toBe(dismantlement.id);
  });

  it('忠臣**可以**借主公这把刀去打别人（用友方当刀是正当打法）', async () => {
    const { room, lord, me, other } = withLord(Role.Loyalist);
    const collateral = give(room, me, 'collateral', CardType.Trick);

    // 目标按位置分：`targets[0]` 是被借的刀、`targets[1]` 是挨打的人
    const answer = await ask(new AiAgent(), me, [candidate(collateral, [lord, other])]);

    expect(answer?.card.id).toBe(collateral.id);
  });

  it('忠臣不借别人的刀去砍主公（挨打的人不能是友方）', async () => {
    const { room, lord, me, other } = withLord(Role.Loyalist);
    const collateral = give(room, me, 'collateral', CardType.Trick);

    await expect(
      ask(new AiAgent(), me, [candidate(collateral, [other, lord])]),
    ).resolves.toBeNull();
  });

  it('场上有明牌友方时不打【南蛮入侵】', async () => {
    // AOE 的候选里**没有 `targets`**（`targetFixed`），逐个目标那套对它不执行 ——
    // 不按牌名单独看的话，忠臣会拿它逼主公弃【杀】或掉血。
    const { room, me } = withLord(Role.Loyalist);
    const aoe = give(room, me, 'savage_assault', CardType.Trick);

    await expect(ask(new AiAgent(), me, [candidate(aoe)])).resolves.toBeNull();
  });

  it('场上没有明牌友方时【南蛮入侵】照打', async () => {
    const { room, me } = withLord(Role.Rebel); // 主公是敌方，场上没有友方
    const aoe = give(room, me, 'savage_assault', CardType.Trick);

    const answer = await ask(new AiAgent(), me, [candidate(aoe)]);

    expect(answer?.card.id).toBe(aoe.id);
  });

  it('不会借别人的刀砍自己', async () => {
    // 借刀杀人的第二个目标可以是使用者自己（引擎的 `targetFilter` 不排除 self）
    const { room, me, other } = withLord(Role.Rebel);
    const collateral = give(room, me, 'collateral', CardType.Trick);

    await expect(
      ask(new AiAgent(), me, [candidate(collateral, [other, me])]),
    ).resolves.toBeNull();
  });

  it('反贼对主公的取舍不受这些限制（【决斗】照打）', async () => {
    const { room, lord, me } = withLord(Role.Rebel);
    const duel = give(room, me, 'duel', CardType.Trick);

    const answer = await ask(new AiAgent(), me, [candidate(duel, [lord])]);

    expect(answer?.card.id).toBe(duel.id);
  });
});

// ── 走引擎算出的真实候选 ──────────────────────────────────────────────────
//
// 上面那些手搓候选只测「评分」，证明不了 AI 与**引擎真正会给的候选**对得上。
// 这一节让 `usableCardsOf` 真跑一遍，免得「引擎造不出来的候选」替实现背书。

describe('走引擎算出的真实候选', () => {
  /** 三人局，0 号位是主公，1 号位是「我」，2 号位是无关的人。手里只有一张【杀】 */
  const realTable = (myRole: Role) => {
    const { room, players } = makeRoom(1, 3);
    const lord = at(players, 0);
    const me = at(players, 1);
    lord.role = Role.Lord;
    me.role = myRole;
    const slash = give(room, me, 'slash');
    const candidates = room.usableCardsOf(me);
    return { room, lord, me, slash, candidates };
  };

  it('候选真的由引擎算出来，且带目标', () => {
    const { lord, candidates } = realTable(Role.Loyalist);

    expect(candidates).toHaveLength(1);
    expect(candidates[0]?.card.objectName).toBe('slash');
    // 三人环形距离都是 1，贪心按行动顺序取到的是 0 号位——主公
    expect(candidates[0]?.targets).toEqual([lord]);
  });

  it('忠臣面对这种候选会放弃出牌', async () => {
    const { me, candidates } = realTable(Role.Loyalist);

    await expect(ask(new AiAgent(), me, candidates)).resolves.toBeNull();
  });

  it('反贼面对同一种候选会出牌', async () => {
    const { me, candidates, slash } = realTable(Role.Rebel);

    const answer = await ask(new AiAgent(), me, candidates);

    expect(answer?.card.id).toBe(slash.id);
  });
});

// ── 出牌与响应 ────────────────────────────────────────────────────────────

describe('出牌与响应', () => {
  it('不固定取第一个候选，且进攻优先于装装备', async () => {
    const { room, players } = makeRoom(1, 2);
    const me = at(players, 0);
    const other = at(players, 1);
    const equip = give(room, me, 'Crossbow', CardType.Equip, Suit.Club); // 排在前面
    const slash = give(room, me, 'slash');

    const answer = await ask(new AiAgent(), me, [candidate(equip), candidate(slash, [other])]);

    expect(answer?.card.id).toBe(slash.id);
  });

  it('目标越脆越值得打', async () => {
    const { room, players } = makeRoom(1, 3);
    const me = at(players, 0);
    const healthy = at(players, 1);
    const wounded = at(players, 2);
    wounded.setHp(1);
    const slashToHealthy = give(room, me, 'slash', CardType.Basic, Suit.Spade);
    const slashToWounded = give(room, me, 'slash', CardType.Basic, Suit.Club);

    const answer = await ask(new AiAgent(), me, [
      candidate(slashToHealthy, [healthy]),
      candidate(slashToWounded, [wounded]),
    ]);

    expect(answer?.card.id).toBe(slashToWounded.id);
  });

  it('血少时先吃【桃】而不是贪一份斩杀', async () => {
    const { room, players } = makeRoom(1, 3);
    const me = at(players, 0);
    const nearlyDead = at(players, 1);
    nearlyDead.setHp(1);
    me.setHp(3); // 掉 1 点，伤得不轻
    const peach = give(room, me, 'peach');
    const slash = give(room, me, 'slash');

    const answer = await ask(new AiAgent(), me, [candidate(slash, [nearlyDead]), candidate(peach)]);

    expect(answer?.card.id).toBe(peach.id);
  });

  it('原样交回候选自带的目标', async () => {
    const { room, players } = makeRoom(1, 3);
    const me = at(players, 0);
    const targets = [at(players, 1), at(players, 2)];
    const slash = give(room, me, 'slash');

    const answer = await ask(new AiAgent(), me, [candidate(slash, targets)]);

    expect(answer?.targets).toEqual(targets);
    expect(answer?.targets).not.toBe(targets); // 是副本，不是同一个数组
  });

  it('没有候选就放弃', async () => {
    const { players } = makeRoom(1, 2);
    await expect(ask(new AiAgent(), at(players, 0), [])).resolves.toBeNull();
  });

  it('被要求响应时出牌', async () => {
    const { room, players } = makeRoom(1, 2);
    const me = at(players, 0);
    const jink = give(room, me, 'jink');

    const card = await new AiAgent().askForCard(me, {
      pattern: 'jink',
      prompt: 'test',
      candidates: me.matchingCards('jink', HandlingMethod.Response),
      method: 'response',
    });

    expect(card?.id).toBe(jink.id);
  });
});

// ── 濒死求桃的敌我取舍 ────────────────────────────────────────────────────

describe('濒死求桃的敌我取舍', () => {
  const rescueBy = (myRole: Role, targetIsLord: boolean) => {
    const { room, players } = makeRoom(1, 2);
    const other = at(players, 0);
    const me = at(players, 1);
    me.role = myRole;
    if (targetIsLord) other.role = Role.Lord;
    const peach = give(room, me, 'peach');
    return { me, target: other, peach };
  };

  it('反贼不救主公', async () => {
    const { me, target, peach } = rescueBy(Role.Rebel, true);

    const card = await new AiAgent().askForCard(me, {
      pattern: 'peach',
      prompt: 'test',
      candidates: [peach],
      method: 'use',
      context: { kind: 'rescue', target },
    });

    expect(card).toBeNull();
  });

  it('忠臣救主公', async () => {
    const { me, target, peach } = rescueBy(Role.Loyalist, true);

    const card = await new AiAgent().askForCard(me, {
      pattern: 'peach',
      prompt: 'test',
      candidates: [peach],
      method: 'use',
      context: { kind: 'rescue', target },
    });

    expect(card?.id).toBe(peach.id);
  });

  it('反贼救非主公的普通角色（无偏好 = 不妨碍出手）', async () => {
    const { me, target, peach } = rescueBy(Role.Rebel, false);

    const card = await new AiAgent().askForCard(me, {
      pattern: 'peach',
      prompt: 'test',
      candidates: [peach],
      method: 'use',
      context: { kind: 'rescue', target },
    });

    expect(card?.id).toBe(peach.id);
  });

  it('无懈可击：反贼会取消**保护主公**的那张牌', async () => {
    const { room, players } = makeRoom(1, 2);
    const lord = at(players, 0);
    const rebel = at(players, 1);
    lord.role = Role.Lord;
    rebel.role = Role.Rebel;
    const nullification = give(room, rebel, 'nullification', CardType.Trick);
    const salvation = room.createCard('god_salvation', Suit.Heart, 1, CardType.Trick);

    // 有人用【桃园结义】给主公回血 —— 反贼当然要取消它
    const card = await new AiAgent().askForCard(rebel, {
      pattern: 'nullification',
      prompt: 'test',
      candidates: [nullification],
      method: 'response',
      context: { kind: 'nullify', target: lord, card: salvation, from: lord },
    });

    expect(card?.id).toBe(nullification.id);
  });

  it('无懈可击：忠臣会取消**打主公**的那张牌', async () => {
    const { room, players } = makeRoom(1, 3);
    const lord = at(players, 0);
    const loyalist = at(players, 1);
    const rebel = at(players, 2);
    lord.role = Role.Lord;
    loyalist.role = Role.Loyalist;
    rebel.role = Role.Rebel;
    const nullification = give(room, loyalist, 'nullification', CardType.Trick);
    const duel = room.createCard('duel', Suit.Spade, 1, CardType.Trick);

    const card = await new AiAgent().askForCard(loyalist, {
      pattern: 'nullification',
      prompt: 'test',
      candidates: [nullification],
      method: 'response',
      context: { kind: 'nullify', target: lord, card: duel, from: rebel },
    });

    expect(card?.id).toBe(nullification.id);
  });

  it('无懈可击：反贼**不**替主公挡刀', async () => {
    const { room, players } = makeRoom(1, 3);
    const lord = at(players, 0);
    const rebel = at(players, 1);
    const mate = at(players, 2);
    lord.role = Role.Lord;
    rebel.role = Role.Rebel;
    mate.role = Role.Rebel;
    const nullification = give(room, rebel, 'nullification', CardType.Trick);
    const duel = room.createCard('duel', Suit.Spade, 1, CardType.Trick);

    // 另一个反贼拿【决斗】打主公 —— 我打无懈就是替主公挡刀，拆自己人的台
    const card = await new AiAgent().askForCard(rebel, {
      pattern: 'nullification',
      prompt: 'test',
      candidates: [nullification],
      method: 'response',
      context: { kind: 'nullify', target: lord, card: duel, from: mate },
    });

    expect(card).toBeNull();
  });

  it('无懈可击：关系未知时照常打出去', async () => {
    const { room, players } = makeRoom(1, 2);
    const stranger = at(players, 0);
    const me = at(players, 1); // 没给身份 → 与谁都未知
    const nullification = give(room, me, 'nullification', CardType.Trick);
    const duel = room.createCard('duel', Suit.Spade, 1, CardType.Trick);

    // 未知关系不做方向判断：有害的牌照取消（保守默认，最多浪费一张）
    const harmful = await new AiAgent().askForCard(me, {
      pattern: 'nullification',
      prompt: 'test',
      candidates: [nullification],
      method: 'response',
      context: { kind: 'nullify', target: stranger, card: duel, from: stranger },
    });
    expect(harmful?.id).toBe(nullification.id);

    // 有利的牌**也**照取消（这一格是「保守默认」的代价，不是方向判断）
    const blessing = room.createCard('god_salvation', Suit.Heart, 1, CardType.Trick);
    const beneficial = await new AiAgent().askForCard(me, {
      pattern: 'nullification',
      prompt: 'test',
      candidates: [nullification],
      method: 'response',
      context: { kind: 'nullify', target: stranger, card: blessing, from: stranger },
    });
    expect(beneficial?.id).toBe(nullification.id);
  });

  it('无懈可击：忠臣**不**取消对主公有利的牌', async () => {
    const { room, players } = makeRoom(1, 2);
    const lord = at(players, 0);
    const loyalist = at(players, 1);
    lord.role = Role.Lord;
    loyalist.role = Role.Loyalist;
    const nullification = give(room, loyalist, 'nullification', CardType.Trick);
    const salvation = room.createCard('god_salvation', Suit.Heart, 1, CardType.Trick);

    // 有人给主公回血 —— 取消它等于拆自己人的台
    const card = await new AiAgent().askForCard(loyalist, {
      pattern: 'nullification',
      prompt: 'test',
      candidates: [nullification],
      method: 'response',
      context: { kind: 'nullify', target: lord, card: salvation, from: lord },
    });

    expect(card).toBeNull();
  });
});

// ── 技能发动 ──────────────────────────────────────────────────────────────

describe('技能发动', () => {
  it('一律发动（不再恒 false）', async () => {
    const { players } = makeRoom(1, 2);
    const me = at(players, 0);
    const agent = new AiAgent();

    await expect(agent.askForSkillInvoke(me, 'hujia')).resolves.toBe(true);
    await expect(agent.askForSkillInvoke(me, 'EightDiagram')).resolves.toBe(true);
  });

  it('丈八蛇矛是唯一例外：默认不发动（留给人类）', async () => {
    const { players } = makeRoom(1, 2);
    const me = at(players, 0);
    const agent = new AiAgent();

    await expect(agent.askForSkillInvoke(me, 'Spear')).resolves.toBe(false);
  });
});

describe('转化候选（丈八蛇矛）', () => {
  it('AI 不选虚拟牌候选，没有别的可出就放弃', async () => {
    const { room, players } = makeRoom(1, 2);
    const me = at(players, 0);
    const spear = room.createCard('Spear', Suit.Spade, 13, CardType.Equip);
    me.equip(spear, EquipSlot.Weapon);
    room.setCardMapping(spear.id, me, Place.Equip);
    give(room, me, 'peach');
    give(room, me, 'peach');

    const candidates = room.usableCardsOf(me);
    // 候选里**确实**有合成【杀】（否则这条用例没测到东西）
    expect(candidates.some((each) => each.card.id < 0)).toBe(true);

    await expect(ask(new AiAgent(), me, candidates)).resolves.toBeNull();
  });
});

// ── 弃牌 ──────────────────────────────────────────────────────────────────

describe('弃牌', () => {
  const fourJinks = (room: Room, me: Player, count = 4) => {
    const suits = [Suit.Heart, Suit.Spade, Suit.Club, Suit.Diamond, Suit.Heart, Suit.Spade];
    return Array.from({ length: count }, (_, index) =>
      give(room, me, 'jink', CardType.Basic, suits[index % suits.length] as Suit),
    );
  };

  it('在【桃】与【杀】之间弃【杀】', async () => {
    const { room, players } = makeRoom(1, 2);
    const me = at(players, 0);
    const peach = give(room, me, 'peach');
    const slash = give(room, me, 'slash');

    const discarded = await new AiAgent().askForDiscard(me, {
      count: 1,
      candidates: [peach, slash],
    });

    expect(discarded.map((card) => card.id)).toEqual([slash.id]);
  });

  it('张数正确', async () => {
    const { room, players } = makeRoom(1, 2);
    const me = at(players, 0);
    const cards = [
      give(room, me, 'peach'),
      give(room, me, 'slash', CardType.Basic, Suit.Spade),
      give(room, me, 'jink', CardType.Basic, Suit.Club),
    ];

    const discarded = await new AiAgent().askForDiscard(me, { count: 2, candidates: cards });

    expect(discarded).toHaveLength(2);
  });

  it('同价值的牌由房间随机源破平，而不是按手牌顺序', async () => {
    // 两个**同种子**的房间：一个跑 askForDiscard，另一个直接对同样的输入做一次 shuffle
    // 当作期望值。两者都按 `room.rng` 破平时结果必然相同；把 shuffle 删掉（退化成
    // 「稳定排序取前 N 张」）就对不上——这是「同种子两次一致」证明不了的那件事。
    const a = makeRoom(1, 2);
    const b = makeRoom(1, 2);
    const handA = fourJinks(a.room, at(a.players, 0), 6);
    const handB = fourJinks(b.room, at(b.players, 0), 6);

    const discarded = await new AiAgent().askForDiscard(at(a.players, 0), {
      count: 6,
      candidates: handA,
    });
    const expected = b.room.rng.shuffle([...handB]);

    expect(discarded.map((card) => card.id)).toEqual(expected.map((card) => card.id));
    // 顺带钉住：它确实不是手牌顺序
    expect(discarded.map((card) => card.id)).not.toEqual(handA.map((card) => card.id));
  });
});

// ── 从别人的区域里选牌 ────────────────────────────────────────────────────

describe('从别人的区域里选牌', () => {
  it('明牌里挑价值最高的', async () => {
    const { room, players } = makeRoom(1, 2);
    const me = at(players, 0);
    const target = at(players, 1);
    const equip = give(room, target, 'Crossbow', CardType.Equip);
    const jink = give(room, target, 'jink');

    const chosen = await new AiAgent().askForCardChosen(me, {
      target,
      visible: [equip, jink],
      handCount: 0,
      reason: 'test',
    });

    expect(chosen?.id).toBe(jink.id); // 【闪】比一件装备更值钱
  });

  it('拆明牌友方时，选的是压在他身上的延时锦囊', async () => {
    const { room, players } = makeRoom(1, 3);
    const lord = at(players, 0);
    const loyalist = at(players, 1);
    lord.role = Role.Lord;
    loyalist.role = Role.Loyalist;
    const indulgence = giveInJudgeZone(room, lord, 'indulgence');
    const equip = give(room, lord, 'Crossbow', CardType.Equip, Suit.Club);

    const chosen = await new AiAgent().askForCardChosen(loyalist, {
      target: lord,
      visible: [equip, indulgence],
      handCount: 0,
      reason: 'test',
    });

    expect(chosen?.id).toBe(indulgence.id);
  });

  it('拆敌方时挑价值最高的，不理会判定区', async () => {
    const { room, players } = makeRoom(1, 3);
    const lord = at(players, 0);
    const rebel = at(players, 1);
    lord.role = Role.Lord;
    rebel.role = Role.Rebel;
    giveInJudgeZone(room, lord, 'indulgence');
    const jink = give(room, lord, 'jink'); // 【闪】比延时锦囊值钱
    const indulgence = lord.judgeZone[0]!;

    const chosen = await new AiAgent().askForCardChosen(rebel, {
      target: lord,
      visible: [indulgence, jink],
      handCount: 0,
      reason: 'test',
    });

    // 对敌方没有「帮他解围」这回事，按价值拿最贵的
    expect(chosen?.id).toBe(jink.id);
  });

  it('没有明牌时表示「要一张手牌」', async () => {
    const { players } = makeRoom(1, 2);
    const me = at(players, 0);
    const target = at(players, 1);

    const chosen = await new AiAgent().askForCardChosen(me, {
      target,
      visible: [],
      handCount: 2,
      reason: 'test',
    });

    expect(chosen).toBeNull();
  });
});
