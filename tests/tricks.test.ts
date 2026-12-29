import { describe, expect, it } from 'vitest';
import {
  CardType,
  CardUseReason,
  EquipSlot,
  Event,
  Frequency,
  Place,
  Player,
  Room,
  MoveReason,
  Suit,
  buildStandardDeck,
  cardDefOf,
  defineSkill,
} from '../src/engine';
import type { Agent, CardChoiceRequest, CardEffectStruct, DamageStruct } from '../src/engine';
import { moveCardsAtomic } from '../src/engine/card-moves';
import { AiAgent } from '../src/ai/ai-agent';
import { recorder } from './helpers';

/** 响应式出牌：有候选就出第一张；选牌：优先明牌、否则一张手牌 */
const responder: Agent = {
  askForCard: async (_player, req) => req.candidates[0] ?? null,
  askForUseCard: async () => null,
  askForChoice: async (_player, req) => req.choices[0] ?? '',
  askForPlayerChosen: async () => null,
  askForSkillInvoke: async () => false,
  askForDiscard: async (_player, req) => req.candidates.slice(0, req.count),
  askForCardChosen: async (_player, req) => req.visible[0] ?? null,
};

/** 谁都不响应 */
const silent: Agent = { ...responder, askForCard: async () => null };

const makeRoom = (count = 3) => {
  const room = new Room({ seed: 1, presenter: recorder() });
  const players: Player[] = [];
  for (let seat = 0; seat < count; seat++) {
    players.push(room.addPlayer(new Player(seat, seat, `P${seat}`, 4, new AiAgent())));
  }
  // 无中生有与五谷丰登都要从牌堆拿牌——没牌堆它们什么都摸不到
  room.setDrawPile(buildStandardDeck(room, 30));
  return { room, players };
};

    /** 只为传参造的探针牌：这些用例不关心 `card` 参数本身 */
const probeCard = (room: Room) => room.createCard('probe', Suit.Spade, 1, CardType.Trick);

const at = (players: Player[], index: number): Player => {
  const player = players[index];
  if (!player) throw new Error(`没有第 ${index} 号角色`);
  return player;
};

const give = (room: Room, player: Player, name: string, place: Place = Place.Hand) => {
  const card = room.createCard(name, Suit.Spade, 7, CardType.Trick);
  if (place === Place.Hand) player.hand.push(card);
  else if (place === Place.Equip) player.equip(card, EquipSlot.Weapon);
  else player.addCard(card, place);
  room.setCardMapping(card.id, player, place);
  return card;
};

const use = (room: Room, from: Player, card: ReturnType<typeof give>, to: Player[]) =>
  room.useCard({ from, card, to, reason: CardUseReason.Play });

describe('从他人区域选牌的询问', () => {
  it('给出可见牌：必须是候选里的那张', async () => {
    const { room, players } = makeRoom(2);
    const chooser = at(players, 0);
    const target = at(players, 1);
    const equip = give(room, target, 'Blade', Place.Equip);
    give(room, target, 'slash');

    const picked = await room.askForCardChosen(chooser, {
      target,
      visible: [equip],
      handCount: target.hand.length,
      reason: 'test',
    });

    expect(picked?.id).toBe(equip.id);
  });

  it('表示「要一张暗牌」时由引擎随机取，不是固定取第一张', async () => {
    // 手里放**三张**、换**多个种子**各取一次：
    //  - 取第一张/最后一张的实现，8 个种子里只会出现一个下标 → 红
    //  - 用 Math.random 的实现不可复现，也会被「同种子两次一致」这条抓住
    const pickedIndexes = new Set<number>();
    const replay: number[] = [];

    for (let seed = 1; seed <= 8; seed++) {
      const run = async (): Promise<number> => {
        const room = new Room({ seed, presenter: recorder() });
        const chooser = room.addPlayer(new Player(0, 0, 'A', 4, new AiAgent()));
        const target = room.addPlayer(new Player(1, 1, 'B', 4, new AiAgent()));
        const hand = [
          give(room, target, 'slash'),
          give(room, target, 'peach'),
          give(room, target, 'jink'),
        ];
        chooser.agent = { ...responder, askForCardChosen: async () => null };

        const picked = await room.askForCardChosen(chooser, {
          target,
          visible: [],
          handCount: hand.length,
          reason: 'test',
        });
        return hand.findIndex((card) => card.id === picked?.id);
      };

      const index = await run();
      expect(index).toBeGreaterThanOrEqual(0);
      pickedIndexes.add(index);
      if (seed === 1) replay.push(index, await run());
    }

    expect(pickedIndexes.size).toBeGreaterThan(1);
    expect(replay[1]).toBe(replay[0]);
  });

  it('暗牌区为空却要暗牌 → 抛错', async () => {
    const { room, players } = makeRoom(2);
    const chooser = at(players, 0);
    const target = at(players, 1);
    chooser.agent = { ...responder, askForCardChosen: async () => null };

    await expect(
      room.askForCardChosen(chooser, { target, visible: [], handCount: 0, reason: 'test' }),
    ).rejects.toThrow('没有暗牌可选');
  });

  it('给出不在候选里的牌 → 抛错', async () => {
    const { room, players } = makeRoom(2);
    const chooser = at(players, 0);
    const target = at(players, 1);
    const foreign = give(room, target, 'peach');
    chooser.agent = { ...responder, askForCardChosen: async () => foreign };

    await expect(
      room.askForCardChosen(chooser, { target, visible: [], handCount: 1, reason: 'test' }),
    ).rejects.toThrow('不在候选里');
  });
});

describe('从牌堆顶取牌（不移动）', () => {
  it('取 n 张后牌堆少 n 张，且位置记录仍写着牌堆', () => {
    const { room } = makeRoom(2);
    const before = room.deck.length;

    const taken = room.takeFromDrawPile(3);

    expect(taken).toHaveLength(3);
    expect(room.deck).toHaveLength(before - 3);
    // 这是刻意的中间态：牌不在牌堆数组里，但位置记录还指着牌堆（与摸牌时先摘牌同理）
    expect(room.getCardPlace(taken[0]?.id ?? -1)).toBe(Place.DrawPile);
  });

  it('牌堆不足时走既有的洗回路径，且洗回次数增加', async () => {
    const room = new Room({ seed: 3, presenter: recorder() });
    room.addPlayer(new Player(0, 0, 'A', 4, new AiAgent()));
    room.setDrawPile(buildStandardDeck(room, 5));

    // 把牌堆掏空、掏出来的全部送进弃牌堆（洗回要有东西可洗）
    const first = room.takeFromDrawPile(5);
    expect(room.reshuffleCount).toBe(0);
    await moveCardsAtomic(room, {
      cardIds: first.map((card) => card.id),
      toPlace: Place.DiscardPile,
      reason: { reason: MoveReason.NaturalEnter },
    });

    const taken = room.takeFromDrawPile(4);

    expect(taken).toHaveLength(4);
    expect(room.reshuffleCount).toBe(1);
  });

  it('两堆都空时返回不足的数组而不抛错', () => {
    const { room } = makeRoom(1);
    const all = room.deck.length;
    room.takeFromDrawPile(all);

    expect(room.takeFromDrawPile(3)).toEqual([]);
  });
});

describe('无中生有', () => {
  it('摸两张', async () => {
    const { room, players } = makeRoom(2);
    const a = at(players, 0);

    await use(room, a, give(room, a, 'ex_nihilo'), []);

    expect(a.hand).toHaveLength(2);
  });

  it('不能指定别人', async () => {
    const { room, players } = makeRoom(2);
    const a = at(players, 0);
    const b = at(players, 1);

    await expect(use(room, a, give(room, a, 'ex_nihilo'), [b])).rejects.toThrow('不能指定');
  });
});

describe('过河拆桥与顺手牵羊', () => {
  it('目标三区都空时不可指定，也不能指定自己', () => {
    const { room, players } = makeRoom(2);
    const a = at(players, 0);
    const b = at(players, 1);
    const def = cardDefOf('dismantlement');
    const card = give(room, a, 'dismantlement');

    expect(def.targetFilter([], b, a, card)).toBe(false);

    give(room, b, 'slash');
    expect(def.targetFilter([], b, a, card)).toBe(true);
    // 自己手里有牌也不能拿自己当目标
    expect(def.targetFilter([], a, a, card)).toBe(false);
  });

  it('目标在无懈那一圈里把最后一张牌打光时，这张牌不再发询问（也不能抛错）', async () => {
    // 从「使用」到「结算」隔着无懈可击那一圈：目标可以在那里面打出**最后一张手牌**
    // （拿它当无懈），于是轮到自己结算时区域已经空了。此时这张牌**没有可选的应答**，
    // 再问一次就是一个无法回答的询问——引擎会抛「没有暗牌可选」，而引擎没有 catch。
    const { room, players } = makeRoom(3);
    const [a, b, c] = [at(players, 0), at(players, 1), at(players, 2)];
    const bNullify = give(room, b, 'nullification');
    const cNullify = give(room, c, 'nullification');
    // a、b、c 都按「有候选就出第一张」应答
    a.agent = { ...responder };
    b.agent = { ...responder };
    c.agent = { ...responder };

    await expect(
      use(room, a, give(room, a, 'dismantlement'), [b]),
    ).resolves.toBeUndefined();

    // b 的那张无懈被 c 反掉了（两层抵消 → 原牌照常结算），但它手里已经没牌可拆
    expect(b.hand).toHaveLength(0);
    expect(room.getCardPlace(bNullify.id)).toBe(Place.DiscardPile);
    expect(room.getCardPlace(cNullify.id)).toBe(Place.DiscardPile);
  });

  it('顺手牵羊遇到同样的情形也不询问、不抛错', async () => {
    const { room, players } = makeRoom(3);
    const [a, b, c] = [at(players, 0), at(players, 1), at(players, 2)];
    give(room, b, 'nullification');
    give(room, c, 'nullification');
    a.agent = { ...responder };
    b.agent = { ...responder };
    c.agent = { ...responder };

    await expect(use(room, a, give(room, a, 'snatch'), [b])).resolves.toBeUndefined();

    expect(b.hand).toHaveLength(0);
  });

  it('拆：装备区的牌被拆掉后进弃牌堆，且不再属于任何人', async () => {
    const { room, players } = makeRoom(2);
    const a = at(players, 0);
    const b = at(players, 1);
    const weapon = give(room, b, 'Blade', Place.Equip);
    a.agent = { ...responder, askForCardChosen: async (_p, req: CardChoiceRequest) => req.visible[0] ?? null };

    await use(room, a, give(room, a, 'dismantlement'), [b]);

    expect(b.equips.size).toBe(0);
    expect(room.getCardPlace(weapon.id)).toBe(Place.DiscardPile);
    expect(room.getCardOwner(weapon.id)).toBeUndefined();
  });

  it('拆：判定区的牌被拆掉后进弃牌堆且无主', async () => {
    const { room, players } = makeRoom(2);
    const a = at(players, 0);
    const b = at(players, 1);
    const trick = give(room, b, 'indulgence', Place.DelayedTrick);
    a.agent = { ...responder, askForCardChosen: async (_p, req: CardChoiceRequest) => req.visible[0] ?? null };

    await use(room, a, give(room, a, 'dismantlement'), [b]);

    expect(b.judgeZone).toEqual([]);
    expect(room.getCardPlace(trick.id)).toBe(Place.DiscardPile);
    expect(room.getCardOwner(trick.id)).toBeUndefined();
  });

  it('顺利：拿到的装备进使用者的手牌', async () => {
    const { room, players } = makeRoom(2);
    const a = at(players, 0);
    const b = at(players, 1);
    const weapon = give(room, b, 'Blade', Place.Equip);
    a.agent = { ...responder, askForCardChosen: async (_p, req: CardChoiceRequest) => req.visible[0] ?? null };

    await use(room, a, give(room, a, 'snatch'), [b]);

    expect(b.equips.size).toBe(0);
    expect(a.hand.map((card) => card.id)).toContain(weapon.id);
  });

  it('顺手牵羊：距离大于 1 不可指定', () => {
    const { room, players } = makeRoom(3);
    const a = at(players, 0);
    const c = at(players, 2);
    give(room, a, 'snatch');
    give(room, c, 'slash');

    // 3 人环形：P0 到 P2 的距离是 1（另一个方向），先把它拉远
    a.setFixedDistance(c, 3);
    expect(cardDefOf('snatch').targetFilter([], c, a, probeCard(room))).toBe(false);
  });
});

describe('决斗', () => {
  it('目标先出杀；拿不出的一方吃对方 1 点伤害', async () => {
    const { room, players } = makeRoom(2);
    const a = at(players, 0);
    const b = at(players, 1);
    b.agent = silent; // 目标拿不出杀
    const dealt: DamageStruct[] = [];
    room.addRule(
      defineSkill({
        name: 'spy-duel-damage',
        events: [Event.DamageCaused],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async (_ev, payload) => {
          dealt.push(payload);
          return false;
        },
      }),
    );

    await use(room, a, give(room, a, 'duel'), [b]);

    expect(b.hp).toBe(3);
    expect(a.hp).toBe(4);
    expect(dealt[0]?.from).toBe(a);
    expect(dealt[0]?.to).toBe(b);
  });

  it('使用者拿不出杀时自己受伤、来源是目标', async () => {
    const { room, players } = makeRoom(2);
    const a = at(players, 0);
    const b = at(players, 1);
    give(room, b, 'slash'); // 目标有杀
    a.agent = silent;
    b.agent = responder;
    const dealt: DamageStruct[] = [];
    room.addRule(
      defineSkill({
        name: 'spy-duel-damage-2',
        events: [Event.DamageCaused],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async (_ev, payload) => {
          dealt.push(payload);
          return false;
        },
      }),
    );

    await use(room, a, give(room, a, 'duel'), [b]);

    expect(a.hp).toBe(3);
    expect(dealt[0]?.from).toBe(b);
    expect(dealt[0]?.to).toBe(a);
  });

  it('交替两轮后其中一方拿不出', async () => {
    const { room, players } = makeRoom(2);
    const a = at(players, 0);
    const b = at(players, 1);
    give(room, a, 'slash'); // 使用者只有一张杀
    give(room, b, 'slash');
    give(room, b, 'slash'); // 目标有两张
    a.agent = responder;
    b.agent = responder;

    await use(room, a, give(room, a, 'duel'), [b]);

    // 目标(1) → 使用者(1) → 目标(2) → 使用者拿不出 → 使用者受伤
    expect(a.hp).toBe(3);
    expect(a.hand).toHaveLength(0);
    expect(b.hand).toHaveLength(0);
  });
});

describe('借刀杀人', () => {
  /** 造一个合法局面：a 用借刀，killer 有武器，victim 在 killer 攻击范围内 */
  const setup = (count = 3) => {
    const context = makeRoom(count);
    const a = at(context.players, 0);
    const killer = at(context.players, 1);
    const victim = at(context.players, 2);
    give(context.room, killer, 'Blade', Place.Equip);
    return { ...context, a, killer, victim, collateral: give(context.room, a, 'collateral') };
  };

  it('目标判据：第一个目标必须有武器、第二个必须在他的攻击范围内', () => {
    const { room, players } = makeRoom(3);
    const a = at(players, 0);
    const killer = at(players, 1);
    const victim = at(players, 2);
    const def = cardDefOf('collateral');

    const card = give(room, a, 'collateral');

    // 没有武器 → 不能当杀手
    expect(def.targetFilter([], killer, a, card)).toBe(false);

    give(room, killer, 'Blade', Place.Equip);
    expect(def.targetFilter([], killer, a, card)).toBe(true);
    // 靶子必须在杀手的攻击范围内（Blade 范围 3，3 人环形都在范围内）
    expect(def.targetFilter([killer], victim, a, card)).toBe(true);

    // 把靶子推出攻击范围
    killer.setFixedDistance(victim, 9);
    expect(def.targetFilter([killer], victim, a, card)).toBe(false);
  });

  it('杀手出杀：走完整【杀】流程，武器留下', async () => {
    const { room, a, killer, victim, collateral } = setup();
    give(room, killer, 'slash');
    // 这条要杀手**真的出杀**：`responder` 的 askForUseCard 是「放弃」，会走到武器转移那条路
    killer.agent = new AiAgent();

    await use(room, a, collateral, [killer, victim]);

    expect(victim.hp).toBe(3); // 命中
    expect(killer.equips.get(EquipSlot.Weapon)).toBeDefined();
    expect(killer.hand).toHaveLength(0);
  });

  it('杀手不出杀：武器交给使用者（进手牌，不是装备区）', async () => {
    const { room, a, killer, victim, collateral } = setup();
    killer.agent = silent;

    await use(room, a, collateral, [killer, victim]);

    expect(killer.equips.size).toBe(0);
    expect(a.hand.map((card) => card.objectName)).toContain('Blade');
    expect(a.equips.size).toBe(0);
  });

  it('靶子已阵亡：入口完整校验原始两个目标（P4A-N2）→ 直接拒绝、零副作用；不再进入交武器分支', async () => {
    const { room, a, killer, victim, collateral } = setup();
    let asked = false;
    killer.agent = {
      ...responder,
      askForUseCard: async () => {
        asked = true;
        return null;
      },
    };
    victim.alive = false;

    await expect(use(room, a, collateral, [killer, victim])).rejects.toThrow('不能指定已阵亡');
    expect(asked).toBe(false);
    // 零副作用：借刀仍在使用者手里，杀手武器未动，没有任何用牌通知
    expect(a.hand.map((card) => card.id)).toContain(collateral.id);
    expect(killer.equips.get(EquipSlot.Weapon)).toBeDefined();
    expect(killer.agent).toBeDefined();
  });

  it('只给一个目标：引擎直接拒绝（不再接受为空放），牌留在手里、武器不动', async () => {
    const { room, a, killer, collateral } = setup();

    await expect(use(room, a, collateral, [killer])).rejects.toThrow('至少需要 2 个目标');

    expect(killer.equips.get(EquipSlot.Weapon)).toBeDefined();
    expect(a.hand.some((card) => card.id === collateral.id)).toBe(true);
    expect(a.hand.map((card) => card.objectName)).not.toContain('Blade');
  });

  it('杀手已阵亡则什么都不做', async () => {
    const { room, a, killer, victim, collateral } = setup();
    let asked = false;
    killer.agent = {
      ...responder,
      askForUseCard: async () => {
        asked = true;
        return null;
      },
    };
    killer.alive = false;

    // 走不到 useCard（杀手已死时用牌会被目标校验挡下），直接结算这张牌
    await room.cardEffect({
      from: a,
      to: killer,
      card: collateral,
      extras: { collateralVictim: victim },
    });

    expect(asked).toBe(false);
    expect(killer.equips.get(EquipSlot.Weapon)).toBeDefined();
    expect(a.hand.map((card) => card.objectName)).not.toContain('Blade');
  });
});

describe('南蛮入侵与万箭齐发', () => {
  it('南蛮：拿不出【杀】的目标受到使用者 1 点伤害', async () => {
    const { room, players } = makeRoom(3);
    const a = at(players, 0);
    const b = at(players, 1);
    const c = at(players, 2);
    b.agent = silent;
    c.agent = silent;

    await use(room, a, give(room, a, 'savage_assault'), []);

    expect(b.hp).toBe(3);
    expect(c.hp).toBe(3);
    expect(a.hp).toBe(4);
  });

  it('逐目标独立：第一个拿不出不影响第二个出牌', async () => {
    const { room, players } = makeRoom(3);
    const a = at(players, 0);
    const b = at(players, 1);
    const c = at(players, 2);
    b.agent = silent;
    give(room, c, 'slash');
    c.agent = responder;

    await use(room, a, give(room, a, 'savage_assault'), []);

    expect(b.hp).toBe(3);
    expect(c.hp).toBe(4);
  });

  it('万箭：出【闪】免伤', async () => {
    const { room, players } = makeRoom(2);
    const a = at(players, 0);
    const b = at(players, 1);
    give(room, b, 'jink');
    b.agent = responder;

    await use(room, a, give(room, a, 'archery_attack'), []);

    expect(b.hp).toBe(4);
    expect(room.discardPile.some((card) => card.objectName === 'jink')).toBe(true);
  });
});

describe('桃园结义', () => {
  it('全体已受伤者各回 1 点', async () => {
    const { room, players } = makeRoom(3);
    const a = at(players, 0);
    const b = at(players, 1);
    a.setHp(2);
    b.setHp(3);

    await use(room, a, give(room, a, 'god_salvation'), []);

    expect(a.hp).toBe(3);
    expect(b.hp).toBe(4);
    expect(at(players, 2).hp).toBe(4);
  });

  it('只对已受伤的目标可被抵消', () => {
    const { room, players } = makeRoom(2);
    const a = at(players, 0);
    const b = at(players, 1);
    const card = give(room, a, 'god_salvation');
    b.setHp(2);

    const def = cardDefOf('god_salvation');
    expect(def.isCancelable?.({ from: a, to: b, card })).toBe(true);
    const healthy = at(players, 0);
    expect(def.isCancelable?.({ from: a, to: healthy, card })).toBe(false);
  });
});

describe('五谷丰登', () => {
  it('取牌数等于在场人数，每个目标各一张', async () => {
    const { room, players } = makeRoom(3);
    const a = at(players, 0);
    const b = at(players, 1);
    const c = at(players, 2);

    await use(room, a, give(room, a, 'amazing_grace'), []);

    expect(a.hand).toHaveLength(1);
    expect(b.hand).toHaveLength(1);
    expect(c.hand).toHaveLength(1);
    // 三张都被取走，剩下的只有五谷自己（用完之后进弃牌堆）
    expect(room.discardPile.map((card) => card.objectName)).toEqual(['amazing_grace']);
  });

  it('轮到某人时只剩一张，不询问直接给他', async () => {
    const { room, players } = makeRoom(2);
    const a = at(players, 0);
    const b = at(players, 1);
    const asked: string[] = [];
    for (const player of room.players) {
      player.agent = {
        ...responder,
        askForCardChosen: async (_p, req: CardChoiceRequest) => {
          asked.push(req.reason);
          return req.visible[0] ?? null;
        },
      };
    }

    await use(room, a, give(room, a, 'amazing_grace'), []);

    // 两人局：两轮取牌，第二轮池里只剩一张 → 只问了一次
    expect(asked).toEqual(['amazing_grace']);
    expect(a.hand).toHaveLength(1);
    expect(b.hand).toHaveLength(1);
  });

  it('目标校验就抛错时，摆出来的牌也不会丢', async () => {
    const { room, players } = makeRoom(3);
    const a = at(players, 0);
    const dead = at(players, 2);
    dead.alive = false;
    // 传一个已阵亡的目标 → `assertTargetsSelectable` 抛错。此时牌池**已经摆出来了**，
    // 收尾必须照样跑（这一条覆盖的是「try 的起点在目标校验之前」）
    const card = give(room, a, 'amazing_grace');

    await expect(use(room, a, card, [dead])).rejects.toThrow('已阵亡');

    expect(room.discardPile).toHaveLength(2);
    for (const discarded of room.discardPile) {
      expect(room.getCardPlace(discarded.id)).toBe(Place.DiscardPile);
    }
  });

  it('结算中途抛错时，摆出来的牌也不会丢', async () => {
    // 3 人局：池里 3 张，第一个目标取走一张后还剩 2 张，第二个目标才会**被询问**
    // （只剩一张时是「直接给」，问不到）
    const { room, players } = makeRoom(3);
    const a = at(players, 0);
    const b = at(players, 1);
    const foreign = room.createCard('foreign', Suit.Spade, 1, CardType.Trick);
    b.agent = { ...responder, askForCardChosen: async () => foreign };

    await expect(use(room, a, give(room, a, 'amazing_grace'), [])).rejects.toThrow('不在候选里');

    // 剩下两张必须落到弃牌堆——不能既不在任何容器里、位置记录还写着牌堆
    expect(room.discardPile).toHaveLength(2);
    expect(room.getCardPlace(room.discardPile[0]?.id ?? -1)).toBe(Place.DiscardPile);
  });

  it('没人取的剩牌进弃牌堆', async () => {
    const { room, players } = makeRoom(3);
    const a = at(players, 0);
    const b = at(players, 1);
    const c = at(players, 2);
    // 让 b 的那次结算被取消（模仿被无懈抵消）→ 他那一张没人取
    room.addRule(
      defineSkill({
        name: 'nullify-b-ag',
        events: [Event.CardEffected],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async (_ev, payload: CardEffectStruct) => {
          if (payload.card.objectName === 'amazing_grace' && payload.to === b) payload.nullified = true;
          return false;
        },
      }),
    );

    await use(room, a, give(room, a, 'amazing_grace'), []);

    expect(a.hand).toHaveLength(1);
    expect(b.hand).toHaveLength(0);
    expect(c.hand).toHaveLength(1);
    // 弃牌堆里 = 没人取的那一张 + 五谷自己
    expect(room.discardPile).toHaveLength(2);
  });
});
