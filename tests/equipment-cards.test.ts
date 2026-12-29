import { describe, expect, it } from 'vitest';
import {
  CardType,
  CardUseReason,
  EQUIP_TABLE,
  EQUIPMENT_SKILLS,
  EquipSlot,
  Event,
  Frequency,
  HandlingMethod,
  Phase,
  Place,
  Player,
  Room,
  Suit,
  MoveReason,
  buildStandardDeck,
  defineSkill,
  equipSkillOf,
} from '../src/engine';
import { moveCardsAtomic } from '../src/engine/card-moves';
import type { Agent } from '../src/engine';
import { AiAgent } from '../src/ai/ai-agent';
import { recorder } from './helpers';

/** 有牌就出（响应式）；其余最小合法 */
const responder: Agent = {
  askForCard: async (_player, req) => req.candidates[0] ?? null,
  askForUseCard: async () => null,
  askForChoice: async (_player, req) => req.choices[0] ?? '',
  askForPlayerChosen: async () => null,
  askForSkillInvoke: async () => true,
  askForDiscard: async (_player, req) => req.candidates.slice(0, req.count),
  askForCardChosen: async (_player, req) => req.visible[0] ?? null,
};

const silent: Agent = { ...responder, askForCard: async () => null, askForSkillInvoke: async () => false };

const makeRoom = (count = 2) => {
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

const give = (
  room: Room,
  player: Player,
  name: string,
  place: Place = Place.Hand,
  suit: Suit = Suit.Spade,
  number = 7,
) => {
  const type = place === Place.Equip ? CardType.Equip : CardType.Basic;
  const card = room.createCard(name, suit, number, type);
  player.addCard(card, place);
  room.setCardMapping(card.id, player, place);
  return card;
};

/** 直接装上一件装备（不走走牌流程，专测「装上之后的效果」） */
const wear = (room: Room, player: Player, name: string, slot: EquipSlot) => {
  const card = room.createCard(name, Suit.Spade, 7, CardType.Equip);
  player.equip(card, slot);
  room.setCardMapping(card.id, player, Place.Equip);
  return card;
};

describe('装备的安装与替换', () => {
  it('使用装备牌 → 进对应槽位、离开手牌', async () => {
    const { room, players } = makeRoom();
    const a = at(players, 0);
    const card = give(room, a, 'KylinBow');

    await room.useCard({ from: a, card, to: [], reason: CardUseReason.Play });

    expect(a.equips.get(EquipSlot.Weapon)?.id).toBe(card.id);
    expect(a.hand).toEqual([]);
  });

  it('同槽位替换：旧牌进弃牌堆、新牌在位', async () => {
    const { room, players } = makeRoom();
    const a = at(players, 0);
    const old = wear(room, a, 'Crossbow', EquipSlot.Weapon);
    const next = give(room, a, 'KylinBow');

    await room.useCard({ from: a, card: next, to: [], reason: CardUseReason.Play });

    expect(a.equips.get(EquipSlot.Weapon)?.id).toBe(next.id);
    expect(room.getCardPlace(old.id)).toBe(Place.DiscardPile);
  });

  it('四个槽位互不干扰', async () => {
    const { room, players } = makeRoom();
    const a = at(players, 0);

    for (const name of ['KylinBow', 'EightDiagram', 'ChiTu', 'JueYing']) {
      const entry = EQUIP_TABLE.find((e) => e.objectName === name);
      if (!entry) throw new Error(`表里没有 ${name}`);
      wear(room, a, name, entry.slot);
    }

    expect(a.equips.size).toBe(4);
  });

  it('不是装备的牌进不了装备区', () => {
    const { room, players } = makeRoom();
    const a = at(players, 0);
    const card = room.createCard('slash', Suit.Spade, 7, CardType.Basic);

    expect(() => a.addCard(card, Place.Equip)).toThrow('不是装备');
  });
});

describe('武器与坐骑的数值效果', () => {
  it('武器改变攻击范围，卸下后恢复', () => {
    const { room, players } = makeRoom();
    const a = at(players, 0);
    expect(a.attackRange()).toBe(1);

    const bow = wear(room, a, 'KylinBow', EquipSlot.Weapon);
    expect(a.attackRange()).toBe(5);

    a.removeCard(bow.id, Place.Equip);
    expect(a.attackRange()).toBe(1);
  });

  it('进攻马让「我到你」更近，反向不变', () => {
    const { room, players } = makeRoom(3);
    const a = at(players, 0);
    const c = at(players, 2);
    const before = a.distanceTo(c);

    wear(room, a, 'ChiTu', EquipSlot.OffensiveHorse);

    expect(a.distanceTo(c)).toBe(Math.max(1, before - 1));
    // 反向（c 到 a）没装马，不变
    expect(c.distanceTo(a)).toBe(before);
  });

  it('防御马让「你到我」更远，反向不变', () => {
    const { room, players } = makeRoom(3);
    const a = at(players, 0);
    const c = at(players, 2);
    const before = a.distanceTo(c);

    wear(room, c, 'JueYing', EquipSlot.DefensiveHorse);

    expect(a.distanceTo(c)).toBe(before + 1);
    expect(c.distanceTo(a)).toBe(Math.max(1, before - 1));
  });

  it('阵亡之后装备不再提供效果', async () => {
    const { room, players } = makeRoom();
    const a = at(players, 0);
    const b = at(players, 1);
    wear(room, b, 'RenwangShield', EquipSlot.Armor);
    give(room, a, 'slash', Place.Hand, Suit.Spade, 7);

    // 死前：黑杀被挡
    await room.useCard({ from: a, card: a.hand[0]!, to: [b], reason: CardUseReason.Play });
    expect(b.hp).toBe(4);

    // 死后：装备区被清空（`bury`），黑色的【杀】不再被挡
    await room.killPlayer(b);
    expect(b.equips.size).toBe(0);
  });

  it('诸葛连弩解除【杀】的次数限制，拆掉后恢复', async () => {
    const { room, players } = makeRoom();
    const a = at(players, 0);
    const b = at(players, 1);
    a.phase = Phase.Play;
    const first = give(room, a, 'slash');

    await room.useCard({ from: a, card: first, to: [b], reason: CardUseReason.Play });
    // 没有连弩时不再能出第二张
    expect(a.canSlash(b)).toBe(false);

    wear(room, a, 'Crossbow', EquipSlot.Weapon);
    expect(a.canSlash(b)).toBe(true);

    a.removeCard(a.equips.get(EquipSlot.Weapon)!.id, Place.Equip);
    expect(a.canSlash(b)).toBe(false);
  });
});

describe('仁王盾', () => {
  it('黑色的【杀】无效：不询问闪、不造成伤害', async () => {
    const { room, players } = makeRoom();
    const a = at(players, 0);
    const b = at(players, 1);
    wear(room, b, 'RenwangShield', EquipSlot.Armor);
    let asked = false;
    b.agent = {
      ...responder,
      askForCard: async () => {
        asked = true;
        return null;
      },
    };
    const slash = give(room, a, 'slash', Place.Hand, Suit.Spade, 7);

    await room.useCard({ from: a, card: slash, to: [b], reason: CardUseReason.Play });

    expect(asked).toBe(false);
    expect(b.hp).toBe(4);
  });

  it('丈八蛇矛合成的黑色【杀】照样被挡（合牌花色是 nosuitBlack）', async () => {
    const { room, players } = makeRoom();
    const a = at(players, 0);
    const b = at(players, 1);
    wear(room, a, 'Spear', EquipSlot.Weapon);
    wear(room, b, 'RenwangShield', EquipSlot.Armor);
    give(room, a, 'peach', Place.Hand, Suit.Spade, 3);
    give(room, a, 'peach', Place.Hand, Suit.Club, 4);
    let asked = false;
    b.agent = {
      ...silent,
      askForCard: async () => {
        asked = true;
        return null;
      },
    };

    const candidate = room.usableCardsOf(a).find((c) => c.card.id < 0);
    if (!candidate) throw new Error('候选里没有合成的【杀】');
    await room.useCard({ from: a, card: candidate.card, to: candidate.targets, reason: CardUseReason.Play });

    expect(asked).toBe(false); // 仁王盾生效，连【闪】都不问
    expect(b.hp).toBe(4);
  });

  it('红色的【杀】照常', async () => {
    const { room, players } = makeRoom();
    const a = at(players, 0);
    const b = at(players, 1);
    wear(room, b, 'RenwangShield', EquipSlot.Armor);
    give(room, a, 'slash', Place.Hand, Suit.Heart, 7);

    await room.useCard({
      from: a,
      card: a.hand[0]!,
      to: [b],
      reason: CardUseReason.Play,
    });

    expect(b.hp).toBe(3);
  });
});

describe('命中类武器', () => {
  it('麒麟弓：命中时弃置受伤者的坐骑', async () => {
    const { room, players } = makeRoom();
    const a = at(players, 0);
    const b = at(players, 1);
    wear(room, a, 'KylinBow', EquipSlot.Weapon);
    const horse = wear(room, b, 'ChiTu', EquipSlot.OffensiveHorse);
    give(room, a, 'slash');
    a.agent = responder;

    await room.useCard({ from: a, card: a.hand[0]!, to: [b], reason: CardUseReason.Play });

    expect(b.equips.get(EquipSlot.OffensiveHorse)).toBeUndefined();
    expect(room.getCardPlace(horse.id)).toBe(Place.DiscardPile);
    expect(b.hp).toBe(3); // 伤害照常
  });

  it('麒麟弓：受伤者没有坐骑就只是伤害', async () => {
    const { room, players } = makeRoom();
    const a = at(players, 0);
    const b = at(players, 1);
    wear(room, a, 'KylinBow', EquipSlot.Weapon);
    give(room, a, 'slash');

    await room.useCard({ from: a, card: a.hand[0]!, to: [b], reason: CardUseReason.Play });

    expect(b.hp).toBe(3);
  });

  it('寒冰剑：发动则免除伤害、改为弃两张牌', async () => {
    const { room, players } = makeRoom();
    const a = at(players, 0);
    const b = at(players, 1);
    wear(room, a, 'IceSword', EquipSlot.Weapon);
    give(room, b, 'jink');
    give(room, b, 'peach');
    give(room, a, 'slash');
    a.agent = responder;
    b.agent = silent; // 不出闪：这张【杀】要真的命中，寒冰剑才有机会发动

    await room.useCard({ from: a, card: a.hand[0]!, to: [b], reason: CardUseReason.Play });

    expect(b.hp).toBe(4); // 免伤
    expect(b.hand).toEqual([]); // 两张都被弃
  });

  it('麒麟弓：不发动就只是伤害', async () => {
    const { room, players } = makeRoom();
    const a = at(players, 0);
    const b = at(players, 1);
    wear(room, a, 'KylinBow', EquipSlot.Weapon);
    const horse = wear(room, b, 'ChiTu', EquipSlot.OffensiveHorse);
    give(room, a, 'slash');
    a.agent = { ...responder, askForSkillInvoke: async () => false };

    await room.useCard({ from: a, card: a.hand[0]!, to: [b], reason: CardUseReason.Play });

    expect(b.hp).toBe(3); // 伤害照常
    expect(b.equips.get(EquipSlot.OffensiveHorse)?.id).toBe(horse.id); // 马还在
  });

  it('麒麟弓：两匹坐骑都有时由持有者挑弃哪匹', async () => {
    const { room, players } = makeRoom();
    const a = at(players, 0);
    const b = at(players, 1);
    wear(room, a, 'KylinBow', EquipSlot.Weapon);
    const offensive = wear(room, b, 'ChiTu', EquipSlot.OffensiveHorse);
    const defensive = wear(room, b, 'JueYing', EquipSlot.DefensiveHorse);
    give(room, a, 'slash');
    a.agent = {
      ...responder,
      // 持有者选「防御马」
      askForChoice: async () => EquipSlot.DefensiveHorse,
    };

    await room.useCard({ from: a, card: a.hand[0]!, to: [b], reason: CardUseReason.Play });

    expect(b.equips.get(EquipSlot.DefensiveHorse)).toBeUndefined();
    expect(b.equips.get(EquipSlot.OffensiveHorse)?.id).toBe(offensive.id);
    expect(defensive.id).toBeGreaterThan(0);
  });

  it('寒冰剑：受伤者只有一张牌时弃一张', async () => {
    const { room, players } = makeRoom();
    const a = at(players, 0);
    const b = at(players, 1);
    wear(room, a, 'IceSword', EquipSlot.Weapon);
    give(room, b, 'jink');
    give(room, a, 'slash');
    a.agent = responder;
    b.agent = silent;

    await room.useCard({ from: a, card: a.hand[0]!, to: [b], reason: CardUseReason.Play });

    expect(b.hp).toBe(4); // 仍然免伤
    expect(b.hand).toEqual([]); // 只有一张也弃掉
  });

  it('寒冰剑：不发动就照常造成伤害', async () => {
    const { room, players } = makeRoom();
    const a = at(players, 0);
    const b = at(players, 1);
    wear(room, a, 'IceSword', EquipSlot.Weapon);
    give(room, b, 'jink');
    give(room, a, 'slash');
    a.agent = { ...responder, askForSkillInvoke: async () => false };
    b.agent = silent; // 同上：不出闪，让伤害真的发生

    await room.useCard({ from: a, card: a.hand[0]!, to: [b], reason: CardUseReason.Play });

    expect(b.hp).toBe(3);
    expect(b.hand).toHaveLength(1);
  });

  it('雌雄双股剑：异性目标二选一（让其摸牌）', async () => {
    const { room, players } = makeRoom();
    const a = at(players, 0);
    const b = at(players, 1);
    a.gender = 'male';
    b.gender = 'female';
    wear(room, a, 'DoubleSword', EquipSlot.Weapon);
    give(room, a, 'slash');
    a.agent = responder;
    b.agent = { ...responder, askForChoice: async () => 'draw' };

    const before = a.hand.length;
    await room.useCard({ from: a, card: a.hand[0]!, to: [b], reason: CardUseReason.Play });

    // 摸了一张，又出掉了一张杀 → 净不变
    expect(a.hand.length).toBe(before);
  });

  it('雌雄双股剑：目标选择弃牌（只能弃手牌）', async () => {
    const { room, players } = makeRoom();
    const a = at(players, 0);
    const b = at(players, 1);
    a.gender = 'male';
    b.gender = 'female';
    wear(room, a, 'DoubleSword', EquipSlot.Weapon);
    const bHand = give(room, b, 'peach');
    const bWeapon = wear(room, b, 'KylinBow', EquipSlot.Weapon);
    give(room, a, 'slash');
    a.agent = responder;
    const offered: number[][] = [];
    b.agent = {
      ...responder,
      askForChoice: async () => 'discard',
      askForDiscard: async (_p, req) => {
        offered.push(req.candidates.map((card) => card.id));
        return req.candidates.slice(0, req.count);
      },
    };

    await room.useCard({ from: a, card: a.hand[0]!, to: [b], reason: CardUseReason.Play });

    // **候选里只有手牌**（装备区那把刀不该出现在里面）
    expect(offered).toEqual([[bHand.id]]);
    expect(b.hand).toEqual([]);
    expect(b.equips.get(EquipSlot.Weapon)?.id).toBe(bWeapon.id);
  });

  it('雌雄双股剑：同性目标不触发', async () => {
    const { room, players } = makeRoom();
    const a = at(players, 0);
    const b = at(players, 1);
    a.gender = 'male';
    b.gender = 'male';
    wear(room, a, 'DoubleSword', EquipSlot.Weapon);
    give(room, a, 'slash');
    let asked = false;
    b.agent = {
      ...responder,
      askForChoice: async (_p, req) => {
        asked = true;
        return req.choices[0] ?? '';
      },
    };

    await room.useCard({ from: a, card: a.hand[0]!, to: [b], reason: CardUseReason.Play });

    expect(asked).toBe(false);
  });
});

describe('青龙偃月刀', () => {
  it('【杀】被闪避时可以对其再使用一张【杀】', async () => {
    const { room, players } = makeRoom();
    const a = at(players, 0);
    const b = at(players, 1);
    wear(room, a, 'Blade', EquipSlot.Weapon);
    // **必须在出牌阶段**：不在出牌阶段时历史不计数，`canSlash` 的次数档会被绕过，
    // 于是「追刀被次数限制挡住」这个缺陷测不出来（审查抓到过）
    a.phase = Phase.Play;
    give(room, a, 'slash');
    give(room, a, 'slash'); // 第二张用于追加
    give(room, b, 'jink'); // 第一张被闪
    b.agent = responder;
    a.agent = new AiAgent(); // 有候选就出（会接下追加的那张）

    await room.useCard({ from: a, card: a.hand[0]!, to: [b], reason: CardUseReason.Play });

    // 第二张杀命中了（b 只有一张闪）
    expect(b.hp).toBe(3);
    expect(a.hand).toEqual([]);
  });

  it('放弃则结束：不追加【杀】', async () => {
    const { room, players } = makeRoom();
    const a = at(players, 0);
    const b = at(players, 1);
    wear(room, a, 'Blade', EquipSlot.Weapon);
    a.phase = Phase.Play;
    give(room, a, 'slash');
    give(room, a, 'slash');
    give(room, b, 'jink');
    b.agent = responder;
    a.agent = { ...responder, askForUseCard: async () => null }; // 放弃追刀

    await room.useCard({ from: a, card: a.hand[0]!, to: [b], reason: CardUseReason.Play });

    expect(b.hp).toBe(4);
    expect(a.hand).toHaveLength(1); // 第二张【杀】还在手里
  });

  it('连续两次被闪避：追刀再次被闪，流程不炸', async () => {
    const { room, players } = makeRoom();
    const a = at(players, 0);
    const b = at(players, 1);
    wear(room, a, 'Blade', EquipSlot.Weapon);
    a.phase = Phase.Play;
    give(room, a, 'slash');
    give(room, a, 'slash');
    give(room, b, 'jink');
    give(room, b, 'jink'); // 两张闪：追刀也会被闪掉
    b.agent = responder;
    a.agent = new AiAgent();

    await room.useCard({ from: a, card: a.hand[0]!, to: [b], reason: CardUseReason.Play });

    // 两张【杀】都被闪、两张闪都进了弃牌堆，没人受伤
    expect(b.hp).toBe(4);
    expect(a.hand).toEqual([]);
    expect(room.discardPile.filter((card) => card.objectName === 'jink')).toHaveLength(2);
  });

  it('目标已阵亡则不触发', async () => {
    const { room, players } = makeRoom();
    const a = at(players, 0);
    const b = at(players, 1);
    wear(room, a, 'Blade', EquipSlot.Weapon);
    let asked = false;
    room.addRule(
      defineSkill({
        name: 'spy-blade-ask',
        events: [Event.SlashMissed],
        frequency: Frequency.Compulsory,
        // 房间级探针必须返回 `[undefined]`；`[]` 是「本次不触发」，断言会空转
        triggerable: () => [undefined],
        effect: async () => {
          asked = true;
          return false;
        },
      }),
    );
    b.alive = false;

    // 直接结算一次「被闪避」（对已阵亡目标：杀会被死亡门放行）
    await room.cardEffect({ from: a, to: b, card: give(room, a, 'slash') });

    expect(asked).toBe(false);
  });
});

describe('装备离开装备区就失效', () => {
  const equipped = () => {
    const { room, players } = makeRoom(2);
    const a = at(players, 0);
    const b = at(players, 1);
    give(room, a, 'slash');
    return { room, a, b };
  };

  /** 让 a 用掉本回合那一次【杀】——这样「能不能再出」才取决于连弩 */
  const exhaustSlashLimit = async (room: Room, a: Player, b: Player) => {
    a.phase = Phase.Play;
    const slash = give(room, a, 'slash');
    await room.useCard({ from: a, card: slash, to: [b], reason: CardUseReason.Play });
    a.phase = Phase.Play; // 用牌流程不改阶段，这里只是显式说明
    expect(a.canSlash(b)).toBe(false);
  };

  it('被弃置之后不再提供效果', async () => {
    const { room, a, b } = equipped();
    await exhaustSlashLimit(room, a, b);
    wear(room, a, 'Crossbow', EquipSlot.Weapon);
    expect(a.canSlash(b)).toBe(true);

    await room.discardCards(a, [a.equips.get(EquipSlot.Weapon)!]);

    expect(a.canSlash(b)).toBe(false);
  });

  it('被拿走之后不再提供效果，牌本身还在', async () => {
    const { room, a, b } = equipped();
    await exhaustSlashLimit(room, a, b);
    const bow = wear(room, a, 'Crossbow', EquipSlot.Weapon);
    expect(a.canSlash(b)).toBe(true);

    // 走移动通道把它交到别人手里（顺手牵羊就是这条）
    await moveCardsAtomic(room, {
      cardIds: [bow.id],
      to: b,
      toPlace: Place.Hand,
      reason: { reason: MoveReason.Extraction, playerId: b.name },
    });

    expect(a.canSlash(b)).toBe(false);
    expect(b.hand.map((card) => card.id)).toContain(bow.id);
  });
});

describe('八卦阵', () => {
  /** 判定牌由牌堆顶决定——固定牌堆，不靠随机 */
  const setJudge = (room: Room, suit: Suit) => {
    room.setDrawPile([room.createCard('slash', suit, 2, CardType.Basic)]);
  };

  it('判定为红：视为打出【闪】，不受伤', async () => {
    const { room, players } = makeRoom();
    const a = at(players, 0);
    const b = at(players, 1);
    wear(room, b, 'EightDiagram', EquipSlot.Armor);
    setJudge(room, Suit.Heart);
    give(room, a, 'slash');
    b.agent = responder;

    await room.useCard({ from: a, card: a.hand[0]!, to: [b], reason: CardUseReason.Play });

    expect(b.hp).toBe(4);
  });

  it('判定为黑：没有【闪】，照常受伤', async () => {
    const { room, players } = makeRoom();
    const a = at(players, 0);
    const b = at(players, 1);
    wear(room, b, 'EightDiagram', EquipSlot.Armor);
    setJudge(room, Suit.Spade);
    give(room, a, 'slash');
    b.agent = responder;

    await room.useCard({ from: a, card: a.hand[0]!, to: [b], reason: CardUseReason.Play });

    expect(b.hp).toBe(3);
  });

  it('可以选择不发动：不做判定', async () => {
    const { room, players } = makeRoom();
    const a = at(players, 0);
    const b = at(players, 1);
    wear(room, b, 'EightDiagram', EquipSlot.Armor);
    let judged = false;
    room.addRule(
      defineSkill({
        name: 'spy-eight-diagram-judge',
        events: [Event.StartJudge],
        frequency: Frequency.Compulsory,
        // `[undefined]` = 房间级规则直接走 effect；`[]` 是「本次不触发」，探针就永远不响
        triggerable: () => [undefined],
        effect: async () => {
          judged = true;
          return false;
        },
      }),
    );
    give(room, a, 'slash');
    b.agent = { ...responder, askForSkillInvoke: async () => false };

    await room.useCard({ from: a, card: a.hand[0]!, to: [b], reason: CardUseReason.Play });

    expect(judged).toBe(false);
    expect(b.hp).toBe(3);
  });
});

describe('贯石斧', () => {
  it('弃两张牌令被闪掉的【杀】依然生效', async () => {
    const { room, players } = makeRoom();
    const a = at(players, 0);
    const b = at(players, 1);
    wear(room, a, 'Axe', EquipSlot.Weapon);
    give(room, a, 'peach');
    give(room, a, 'peach');
    const slash = give(room, a, 'slash');
    give(room, b, 'jink');
    b.agent = responder;
    a.agent = responder;

    await room.useCard({ from: a, card: slash, to: [b], reason: CardUseReason.Play });

    expect(b.hp).toBe(3); // 改判为命中
    expect(a.hand).toEqual([]); // 两张被弃
  });

  it('凑不出两张牌就不发动', async () => {
    const { room, players } = makeRoom();
    const a = at(players, 0);
    const b = at(players, 1);
    wear(room, a, 'Axe', EquipSlot.Weapon);
    const slash = give(room, a, 'slash');
    give(room, b, 'jink');
    let invoked = false;
    b.agent = responder;
    a.agent = {
      ...responder,
      askForSkillInvoke: async () => {
        invoked = true;
        return true;
      },
    };

    await room.useCard({ from: a, card: slash, to: [b], reason: CardUseReason.Play });

    expect(invoked).toBe(false); // 只有武器本身，凑不出两张
    expect(b.hp).toBe(4);
  });

  it('可以选择不弃：那张【杀】就此结束', async () => {
    const { room, players } = makeRoom();
    const a = at(players, 0);
    const b = at(players, 1);
    wear(room, a, 'Axe', EquipSlot.Weapon);
    give(room, a, 'peach');
    give(room, a, 'peach');
    const slash = give(room, a, 'slash');
    give(room, b, 'jink');
    b.agent = responder;
    a.agent = { ...responder, askForSkillInvoke: async () => false };

    await room.useCard({ from: a, card: slash, to: [b], reason: CardUseReason.Play });

    expect(b.hp).toBe(4);
    expect(a.hand).toHaveLength(2);
  });
});

describe('方天画戟', () => {
  // AI 把候选的**整组目标**原样交回，所以装方天画戟的 AI「一次打 3 个人照打」
  // （其中可能是队友）；只有目标集含主公且自己是忠臣时才会被整组否决。
  // 这是行为差异不是缺陷，别当成 bug 修（见 change 的 design Risks）。
  it('最后一张手牌是【杀】时可以指定 3 个目标', () => {
    const { room, players } = makeRoom(4);
    const a = at(players, 0);
    wear(room, a, 'Halberd', EquipSlot.Weapon);
    give(room, a, 'slash');

    const candidate = room.usableCardsOf(a).find((c) => c.card.objectName === 'slash');

    expect(candidate?.targets).toHaveLength(3);
  });

  it('手里还有别的牌时上限照常是 1', () => {
    const { room, players } = makeRoom(4);
    const a = at(players, 0);
    wear(room, a, 'Halberd', EquipSlot.Weapon);
    give(room, a, 'peach');
    give(room, a, 'slash');

    const candidate = room.usableCardsOf(a).find((c) => c.card.objectName === 'slash');

    expect(candidate?.targets).toHaveLength(1);
  });

  it('手里只剩一张但不是这张牌时不加', () => {
    const { room, players } = makeRoom(4);
    const a = at(players, 0);
    wear(room, a, 'Halberd', EquipSlot.Weapon);
    give(room, a, 'peach');
    const otherSlash = room.createCard('slash', Suit.Spade, 7, CardType.Basic);

    // 只判「只剩一张」而不判「是不是这张」的实现，这里会返回 2
    expect(room.correctTargetLimit(a, otherSlash)).toBe(0);
  });
});

describe('丈八蛇矛', () => {
  /** 「被要求打出一张【杀】」——走响应路径，不经过候选生成 */
  const askForSlash = (room: Room, player: Player) =>
    room.respondCard(player, {
      pattern: 'slash',
      prompt: 'spear-probe',
      candidates: player.matchingCards('slash', HandlingMethod.Response),
      method: 'response',
    });

  it('两张手牌合成一张【杀】打出，两张都进弃牌堆', async () => {
    const { room, players } = makeRoom();
    const b = at(players, 1);
    wear(room, b, 'Spear', EquipSlot.Weapon);
    const first = give(room, b, 'peach');
    const second = give(room, b, 'peach');
    b.agent = responder;

    const card = await askForSlash(room, b);

    expect(card?.objectName).toBe('slash');
    expect(card?.subcards).toEqual([first.id, second.id]);
    expect(b.hand).toEqual([]);
    expect(room.getCardPlace(first.id)).toBe(Place.DiscardPile);
    expect(room.getCardPlace(second.id)).toBe(Place.DiscardPile);
  });

  it('手里一张牌：不发动，也不发出挑牌询问', async () => {
    const { room, players } = makeRoom();
    const b = at(players, 1);
    wear(room, b, 'Spear', EquipSlot.Weapon);
    give(room, b, 'peach');
    let invoked = false;
    let discarded = false;
    b.agent = {
      ...responder,
      askForSkillInvoke: async () => {
        invoked = true;
        return true;
      },
      askForDiscard: async (_p, req) => {
        discarded = true;
        return req.candidates.slice(0, req.count);
      },
    };

    const card = await askForSlash(room, b);

    expect(card).toBeNull();
    expect(invoked).toBe(false);
    expect(discarded).toBe(false);
  });

  it('手里没有牌：不发动', async () => {
    const { room, players } = makeRoom();
    const b = at(players, 1);
    wear(room, b, 'Spear', EquipSlot.Weapon);
    let invoked = false;
    b.agent = {
      ...responder,
      askForSkillInvoke: async () => {
        invoked = true;
        return true;
      },
    };

    const card = await askForSlash(room, b);

    expect(card).toBeNull();
    expect(invoked).toBe(false);
  });

  it('没装丈八蛇矛时没有合成候选、也不会发动', async () => {
    const { room, players } = makeRoom(3);
    const a = at(players, 0);
    give(room, a, 'peach');
    give(room, a, 'peach');
    let invoked = false;
    a.agent = {
      ...responder,
      askForSkillInvoke: async () => {
        invoked = true;
        return true;
      },
    };

    const candidates = room.usableCardsOf(a);
    const card = await askForSlash(room, a);

    expect(candidates.some((c) => c.card.id < 0)).toBe(false);
    expect(card).toBeNull();
    expect(invoked).toBe(false);
  });

  it('出牌阶段的候选里出现合成的【杀】，且顺序确定', () => {
    const build = () => {
      const { room, players } = makeRoom(3);
      const a = at(players, 0);
      wear(room, a, 'Spear', EquipSlot.Weapon);
      give(room, a, 'peach');
      give(room, a, 'peach');
      give(room, a, 'peach');
      return room.usableCardsOf(a).map(
        (c) => `${c.card.objectName}:${c.targets.map((t) => t.name).join(',')}`,
      );
    };

    const first = build();
    const second = build();

    expect(first.filter((entry) => entry.startsWith('slash:'))).toHaveLength(3); // 三对组合
    expect(second).toEqual(first);
  });

  it('把合成的【杀】用出去：两张子牌进弃牌堆、目标掉血', async () => {
    const { room, players } = makeRoom();
    const a = at(players, 0);
    const b = at(players, 1);
    wear(room, a, 'Spear', EquipSlot.Weapon);
    const first = give(room, a, 'peach');
    const second = give(room, a, 'peach');
    b.agent = silent;

    const candidate = room.usableCardsOf(a).find((c) => c.card.id < 0);
    if (!candidate) throw new Error('候选里没有合成的【杀】');
    await room.useCard({ from: a, card: candidate.card, to: candidate.targets, reason: CardUseReason.Play });

    expect(b.hp).toBe(3);
    expect(a.hand).toEqual([]);
    expect(room.getCardPlace(first.id)).toBe(Place.DiscardPile);
    expect(room.getCardPlace(second.id)).toBe(Place.DiscardPile);
  });
});

describe('青釭剑', () => {
  it('无视仁王盾：黑色【杀】照常造成伤害', async () => {
    const { room, players } = makeRoom();
    const a = at(players, 0);
    const b = at(players, 1);
    wear(room, a, 'QinggangSword', EquipSlot.Weapon);
    wear(room, b, 'RenwangShield', EquipSlot.Armor);
    give(room, a, 'slash', Place.Hand, Suit.Spade, 7);
    b.agent = silent;

    await room.useCard({ from: a, card: a.hand[0]!, to: [b], reason: CardUseReason.Play });

    expect(b.hp).toBe(3);
  });

  it('无视八卦阵：连判定都不做', async () => {
    const { room, players } = makeRoom();
    const a = at(players, 0);
    const b = at(players, 1);
    wear(room, a, 'QinggangSword', EquipSlot.Weapon);
    wear(room, b, 'EightDiagram', EquipSlot.Armor);
    let judged = false;
    room.addRule(
      defineSkill({
        name: 'spy-qinggang-judge',
        events: [Event.StartJudge],
        frequency: Frequency.Compulsory,
        // `[undefined]` = 房间级规则直接走 effect；`[]` 是「本次不触发」，探针就永远不响
        triggerable: () => [undefined],
        effect: async () => {
          judged = true;
          return false;
        },
      }),
    );
    give(room, a, 'slash');
    // **必须答「发动」**：否则「八卦阵被无视」与「持有者不想发动」两种情形分不开，
    // 去掉 `armorIgnored` 守卫这条用例照样绿（变异测试抓到过）
    b.agent = responder;

    await room.useCard({ from: a, card: a.hand[0]!, to: [b], reason: CardUseReason.Play });

    expect(judged).toBe(false);
    expect(b.hp).toBe(3);
  });
});

describe('装备技能的注册对照', () => {
  it('装备元数据表里每一件都查得到技能', () => {
    for (const entry of EQUIP_TABLE) {
      const skill = equipSkillOf(entry.objectName);
      expect(skill, `${entry.objectName} 没有注册装备技能`).toBeDefined();
      // 同名约定：技能名必须与 objectName 一致（否则将来按名字查会落空）
      expect(skill?.name).toBe(entry.objectName);
    }
  });

  it('注册过的技能也都进了房间规则表（只进表不进数组 = 装上没效果）', () => {
    const rules = new Set(EQUIPMENT_SKILLS.map((skill) => skill.name));
    for (const entry of EQUIP_TABLE) {
      expect(rules.has(entry.objectName), `${entry.objectName} 不在 EQUIPMENT_SKILLS 里`).toBe(true);
    }
  });
});

