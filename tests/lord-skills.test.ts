import { describe, expect, it } from 'vitest';
import {
  CardType,
  CardUseReason,
  DamageNature,
  EquipSlot,
  Event,
  Frequency,
  GENERAL_TABLE,
  HandlingMethod,
  Kingdom,
  Phase,
  Place,
  Player,
  Role,
  Room,
  Suit,
  defineSkill,
  generalOf,
  grantLordSkill,
  landGeneral,
  playPhases,
  selectGenerals,
} from '../src/engine';
import type { Agent, Card, CardAskedStruct, CardRequest, CardUseStruct } from '../src/engine';
import rawSkills from '../src/data/skills.json';
import { AiAgent } from '../src/ai/ai-agent';
import { recorder } from './helpers';

/** 四个主公技的 key。断言「某人身上没有任何主公技」时用它——不要用「该武将带什么」，
 * 那对大部分武将是 undefined，循环体会被静默跳过。 */
const LORD_SKILL_KEYS = ['hujia', 'jijiang', 'jiuyuan', 'huangtian', 'xueyi', 'songwei', 'ruoyu'];

/** 只控制「响应出牌」与「要不要发动技能」；其余询问一律走最小合法 */
const responder = (
  pick: (req: CardRequest) => Card | null = () => null,
  invoke: (skill: string) => boolean = () => false,
): Agent => ({
  askForCard: async (_player, req) => pick(req),
  askForUseCard: async () => null,
  askForChoice: async (_player, req) => req.choices[0] ?? '',
  askForPlayerChosen: async () => null,
  askForSkillInvoke: async (_player, skill) => invoke(skill),
  askForCardChosen: async (_player, req) => req.visible[0] ?? null,
  askForDiscard: async (_player, req) => req.candidates.slice(0, req.count),
});

/**
 * 记下「谁被问了要不要发动什么技能」，并一律答「不发动」。
 *
 * **黄天那几条判据必须用这个，不能用 `responder(() => { throw })`**：缺了守据时
 * `triggerable` 返回给牌者、下一步就是 `cost → askForSkillInvoke`，而 `responder` 的默认
 * 应答是「不发动」——与「被守卫挡住」殊途同归，断言照样绿。要证明「根本没被问」，
 * 只能去数询问本身。
 */
const spyInvoke = (pick: (req: CardRequest) => Card | null = () => null) => {
  const invoked: string[] = [];
  return {
    invoked,
    agent: responder(pick, (skill) => {
      invoked.push(skill);
      return false;
    }),
  };
};

interface SeatSpec {
  kingdom: Kingdom;
  role?: Role;
}

/** 造一张带「势力 / 身份」的桌子 */
const makeTable = (seed: number, specs: SeatSpec[]) => {
  const presenter = recorder();
  const room = new Room({ seed, presenter });
  const players = specs.map((spec, seat) => {
    const player = room.addPlayer(new Player(seat, seat, `P${seat}`, 4, new AiAgent()));
    player.kingdom = spec.kingdom;
    if (spec.role) player.role = spec.role;
    return player;
  });
  return { room, players, presenter };
};

const at = (players: readonly Player[], index: number): Player => {
  const player = players[index];
  if (!player) throw new Error(`没有第 ${index} 号角色`);
  return player;
};

/** 往手里塞一张牌并登记位置 */
const giveCard = (
  room: Room,
  player: Player,
  name: string,
  suit: Suit = Suit.Heart,
  number = 7,
  type: CardType = CardType.Basic,
): Card => {
  const card = room.createCard(name, suit, number, type);
  player.hand.push(card);
  room.setCardMapping(card.id, player, Place.Hand);
  return card;
};

const request = (player: Player, pattern: string): CardRequest => ({
  pattern,
  prompt: `test-${pattern}`,
  candidates: player.matchingCards(pattern, HandlingMethod.Response),
  method: 'response',
});

let spyCount = 0;

/** 记下某个事件的负载序列 */
const watch = <T>(room: Room, event: Event): T[] => {
  const log: T[] = [];
  spyCount += 1;
  room.addRule(
    defineSkill({
      name: `spy-${spyCount}`,
      events: [event],
      frequency: Frequency.Compulsory,
      triggerable: () => [undefined],
      effect: async (_ev, payload) => {
        log.push(payload as T);
        return false;
      },
    }),
  );
  return log;
};

// ── 询问前可被提供牌 ──────────────────────────────────────────────────────

describe('询问前可被提供牌', () => {
  /** 在「问某人要【闪】」之前替他填一张牌（模拟护驾，不依赖主公技） */
  const addProvider = (room: Room, asker: Player, given: () => Card | undefined) => {
    room.addRule(
      defineSkill({
        name: 'spy-provide-jink',
        events: [Event.CardAsked],
        frequency: Frequency.Compulsory,
        triggerable: (_ev, payload: CardAskedStruct, _room, target) =>
          target === asker && payload.pattern === 'jink' ? [undefined] : [],
        effect: async (_ev, payload: CardAskedStruct) => {
          const card = given();
          if (!card) return false;
          payload.provided = card;
          return true;
        },
      }),
    );
  };

  const weiPair = () => makeTable(1, [{ kingdom: Kingdom.Wei }, { kingdom: Kingdom.Wei }]);

  it('有人提供就不问本人', async () => {
    const { room, players } = weiPair();
    const asker = at(players, 0);
    const giver = at(players, 1);
    const jink = giveCard(room, giver, 'jink');

    let askedSelf = false;
    asker.agent = responder(() => {
      askedSelf = true;
      return null;
    });
    addProvider(room, asker, () => jink);

    await expect(room.askForCard(asker, request(asker, 'jink'))).resolves.toBe(jink);
    expect(askedSelf).toBe(false);
  });

  it('没人提供就照常问本人', async () => {
    const { room, players } = weiPair();
    const asker = at(players, 0);
    const ownJink = giveCard(room, asker, 'jink');
    asker.agent = responder((req) => req.candidates[0] ?? null);

    await expect(room.askForCard(asker, request(asker, 'jink'))).resolves.toBe(ownJink);
  });

  it('提供的牌不在候选里也不报错', async () => {
    const { room, players } = weiPair();
    const asker = at(players, 0);
    const giver = at(players, 1);
    // 一张【杀】——它绝不在「要一张【闪】」的候选里
    const slash = giveCard(room, giver, 'slash');
    asker.agent = responder(() => {
      throw new Error('不该问本人');
    });
    addProvider(room, asker, () => slash);

    await expect(room.askForCard(asker, request(asker, 'jink'))).resolves.toBe(slash);
  });

  it('那张牌从提供者手里进弃牌堆，而响应算被问者做的', async () => {
    const { room, players } = weiPair();
    const asker = at(players, 0);
    const giver = at(players, 1);
    const jink = giveCard(room, giver, 'jink');
    asker.agent = responder(() => {
      throw new Error('不该问本人');
    });
    addProvider(room, asker, () => jink);
    const responded = watch<CardUseStruct>(room, Event.CardResponded);

    await expect(room.respondCard(asker, request(asker, 'jink'))).resolves.toBe(jink);

    expect(giver.hand).not.toContain(jink);
    expect(room.getCardPlace(jink.id)).toBe(Place.DiscardPile);
    expect(responded[0]?.from).toBe(asker);
  });

  it('技能可以在通知里先问被问者自己，再提供牌（不能抛并发询问）', async () => {
    const { room, players } = weiPair();
    const asker = at(players, 0);
    const giver = at(players, 1);
    const jink = giveCard(room, giver, 'jink');

    // 向**被问者自己**发起询问，然后才提供牌。`CardAsked` 若在进入询问层之后才发，
    // 这一步会撞上「不能并发询问」——这条用例钉的就是那个时机。
    let selfAsked = false;
    asker.agent = responder(undefined, () => {
      selfAsked = true;
      return true;
    });
    room.addRule(
      defineSkill({
        name: 'spy-ask-self-then-provide',
        events: [Event.CardAsked],
        frequency: Frequency.Compulsory,
        triggerable: (_ev, payload: CardAskedStruct, _room, target) =>
          target === asker && payload.pattern === 'jink' ? [undefined] : [],
        effect: async (_ev, payload: CardAskedStruct, ruleRoom) => {
          if (!(await ruleRoom.askForSkillInvoke(asker, 'spy'))) return false;
          payload.provided = jink;
          return true;
        },
      }),
    );

    await expect(room.askForCard(asker, request(asker, 'jink'))).resolves.toBe(jink);
    expect(selfAsked).toBe(true);
  });
});

// ── 授予 ──────────────────────────────────────────────────────────────────

describe('主公技的授予', () => {
  it('主公拿得到', () => {
    const { players } = makeTable(1, [{ kingdom: Kingdom.Wei, role: Role.Lord }]);
    const lord = at(players, 0);

    grantLordSkill(lord, 'hujia');

    expect(lord.hasSkill('hujia')).toBe(true);
  });

  it('非主公拿不到', () => {
    const { players } = makeTable(1, [{ kingdom: Kingdom.Wei, role: Role.Loyalist }]);
    const loyalist = at(players, 0);

    grantLordSkill(loyalist, 'hujia');

    expect(loyalist.hasSkill('hujia')).toBe(false);
  });

  it('同一个主公技授予两次也只有一个实例', () => {
    const { players } = makeTable(1, [{ kingdom: Kingdom.Wei, role: Role.Lord }]);
    const lord = at(players, 0);

    grantLordSkill(lord, 'hujia');
    grantLordSkill(lord, 'hujia');

    expect(lord.skills.filter((skill) => skill.name === 'hujia')).toHaveLength(1);
  });

  it('批8后无白板：没有主公技的武将（徐晃）当主公只拿到自己的断粮，拿不到任何主公技', () => {
    const { players } = makeTable(1, [{ kingdom: Kingdom.Wei, role: Role.Lord }]);
    const lord = at(players, 0);

    landGeneral(lord, 'xuhuang'); // 批8：断粮已实装；徐晃没有 `lordSkill`

    expect(lord.skills.map((skill) => skill.name)).toEqual(['duanliang']);
    expect(lord.maxHp).toBe(5); // 顺带确认主公的 +1 还在（4 + 1）
  });

  it('选将落地时，主公拿到该武将的主公技', () => {
    const { players } = makeTable(1, [{ kingdom: Kingdom.Wei, role: Role.Lord }]);
    const lord = at(players, 0);

    landGeneral(lord, 'caocao');

    expect(lord.hasSkill('hujia')).toBe(true);
    expect(lord.maxHp).toBe(5); // 4 + 主公加成
  });

  it('同一个带主公技的武将，非主公拿不到', () => {
    const { players } = makeTable(1, [{ kingdom: Kingdom.Wei, role: Role.Loyalist }]);
    const loyalist = at(players, 0);

    landGeneral(loyalist, 'caocao'); // 同一个武将，只是身份是忠臣

    expect(loyalist.hasSkill('hujia')).toBe(false);
    expect(loyalist.maxHp).toBe(4); // 没有主公加成
  });

  it('选将全流程跑完之后，每个人身上的主公技都与身份相符', async () => {
    const { room } = makeTable(3, [
      { kingdom: Kingdom.Wei, role: Role.Lord },
      { kingdom: Kingdom.Shu, role: Role.Loyalist },
      { kingdom: Kingdom.Qun, role: Role.Rebel },
    ]);

    await selectGenerals(room, room.players);

    // 断言用**固定的 key 清单**，不用「这名玩家抽到的武将带什么」——后者对大部分武将是
    // `undefined`，循环体会被跳过，用例就成了摆设（上一轮审查抓到的恒真断言）。
    for (const player of room.players) {
      const key = generalOf(player.generalId)?.lordSkill;
      if (player.isLord && key) {
        expect(player.hasSkill(key)).toBe(true);
      } else {
        // 主公也可能抽到没主公技的武将，那时他同样一个都不该有
        for (const lordSkillKey of LORD_SKILL_KEYS) {
          expect(player.hasSkill(lordSkillKey)).toBe(false);
        }
      }
    }
    expect(room.players.every((player) => player.generalId !== '')).toBe(true);
  });
});

// ── 技能文本 ──────────────────────────────────────────────────────────────

describe('skills.json', () => {
  it('主公技七条 + 已实装一般技能（批8后共 85 条）；每条都有中文名与描述，key 有数据出处', () => {
    const entries = rawSkills as Array<{ objectName: string; name: string; desc: string }>;
    const lordKeys = GENERAL_TABLE.map((entry) => entry.lordSkill).filter(
      (key): key is string => key !== undefined,
    );
    const generalKeys = GENERAL_TABLE.flatMap((entry) => entry.skills ?? []);

    // 主公技 7 条（含血裔/颂威/若愚）；一般技能引用 79 次（mashu 被马超与庞德共用）去重 78 个；合计 85 条
    expect(entries).toHaveLength(85);
    expect(new Set(entries.map((entry) => entry.objectName)).size).toBe(85);
    expect(entries.map((entry) => entry.objectName).sort()).toEqual(
      [...new Set([...lordKeys, ...generalKeys])].sort(),
    );
    expect(lordKeys.sort()).toEqual(['huangtian', 'hujia', 'jijiang', 'jiuyuan', 'ruoyu', 'songwei', 'xueyi']);
    expect(generalKeys).toHaveLength(79);
        const expectedGeneralKeys = GENERAL_TABLE.flatMap((entry) => entry.skills ?? []).filter((key, i, all) => all.indexOf(key) === i).sort();
    expect([...new Set(generalKeys)].sort()).toEqual(expectedGeneralKeys);
    expect(expectedGeneralKeys).toHaveLength(78);
    expect(expectedGeneralKeys).toEqual(expect.arrayContaining(['beige', 'duanchang', 'fangquan', 'fangzhu', 'jushou', 'niepan', 'qiaobian', 'buqu', 'guanxing', 'duanliang', 'lianhuan', 'huoji']));
    for (const entry of entries) {
      expect(entry.name.length, entry.objectName).toBeGreaterThan(0);
      expect(entry.desc.length, entry.objectName).toBeGreaterThan(0);
    }
  });
});

// ── 护驾 / 激将 ───────────────────────────────────────────────────────────

/** 护驾与激将同构，同一套用例跑两遍 */
const liegeCases: Array<{ key: string; kingdom: Kingdom; card: string; other: string }> = [
  { key: 'hujia', kingdom: Kingdom.Wei, card: 'jink', other: 'slash' },
  { key: 'jijiang', kingdom: Kingdom.Shu, card: 'slash', other: 'jink' },
];

describe.each(liegeCases)('$key', ({ key, kingdom, card, other }) => {
  /** 持有者坐 0 号位，其余座位按传入的势力排开 */
  const table = (mates: Kingdom[]) =>
    makeTable(1, [{ kingdom, role: Role.Lord }, ...mates.map((each) => ({ kingdom: each }))]);

  it('同势力队友打出的牌，视为持有者打出', async () => {
    const { room, players } = table([kingdom, Kingdom.Qun]);
    const lord = at(players, 0);
    const mate = at(players, 1);
    grantLordSkill(lord, key);
    const mateCard = giveCard(room, mate, card);

    lord.agent = responder(undefined, (skill) => skill === key); // 发动
    mate.agent = responder((req) => req.candidates[0] ?? null); // 打出
    const responded = watch<CardUseStruct>(room, Event.CardResponded);

    await expect(room.respondCard(lord, request(lord, card))).resolves.toBe(mateCard);

    expect(mate.hand).not.toContain(mateCard);
    expect(room.getCardPlace(mateCard.id)).toBe(Place.DiscardPile);
    expect(responded[0]?.from).toBe(lord); // 响应算持有者做的
  });

  it('持有者不发动，队友就不该被打扰', async () => {
    const { room, players } = table([kingdom]);
    const lord = at(players, 0);
    const mate = at(players, 1);
    grantLordSkill(lord, key);
    giveCard(room, mate, card);

    lord.agent = responder(() => null, () => false); // 不发动
    mate.agent = responder(() => {
      throw new Error('持有者没发动，队友不该被问');
    });

    await expect(room.respondCard(lord, request(lord, card))).resolves.toBeNull();
  });

  it('已阵亡的同势力角色不会被问', async () => {
    const { room, players } = table([kingdom]);
    const lord = at(players, 0);
    const mate = at(players, 1);
    grantLordSkill(lord, key);
    giveCard(room, mate, card);
    mate.alive = false;

    lord.agent = responder(() => null, (skill) => skill === key);
    mate.agent = responder(() => {
      throw new Error('阵亡的队友不该被问');
    });

    await expect(room.respondCard(lord, request(lord, card))).resolves.toBeNull();
  });

  it('同势力队友手里没有这张牌就不问', async () => {
    const { room, players } = table([kingdom, kingdom]);
    const lord = at(players, 0);
    grantLordSkill(lord, key);
    // 两个队友，都只有一张【闪】以外的牌；`card` 是 `jink` 时他们手里都没有
    for (const mate of players.slice(1)) {
      giveCard(room, mate, other);
      mate.agent = responder(() => {
        throw new Error('手里没有对应的牌，不该被问');
      });
    }

    lord.agent = responder(() => null, (skill) => skill === key);

    await expect(room.respondCard(lord, request(lord, card))).resolves.toBeNull();
  });

  it('不同势力的人不会被问（同势力队友也没牌时）', async () => {
    const strangerKingdom = kingdom === Kingdom.Wei ? Kingdom.Shu : Kingdom.Wei;
    const { room, players } = table([
      strangerKingdom, // 手里有牌，但不该被问
      kingdom, // 同势力，手里没牌
    ]);
    const lord = at(players, 0);
    const stranger = at(players, 1);
    const mate = at(players, 2);
    grantLordSkill(lord, key);
    giveCard(room, stranger, card);

    lord.agent = responder(undefined, (skill) => skill === key);
    stranger.agent = responder(() => {
      throw new Error(`${stranger.name} 是不同的势力，不该被问`);
    });
    mate.agent = responder(() => null);

    await expect(room.respondCard(lord, request(lord, card))).resolves.toBeNull();
  });

  it('队友都不出，就得自己出', async () => {
    const { room, players } = table([kingdom]);
    const lord = at(players, 0);
    const mate = at(players, 1);
    grantLordSkill(lord, key);
    giveCard(room, mate, card);
    const own = giveCard(room, lord, card);

    lord.agent = responder((req) => req.candidates[0] ?? null, (skill) => skill === key);
    mate.agent = responder(() => null);

    await expect(room.respondCard(lord, request(lord, card))).resolves.toBe(own);
  });

  it('要的是别的牌型就不发动', async () => {
    const { room, players } = table([kingdom]);
    const lord = at(players, 0);
    grantLordSkill(lord, key);
    const invoked: string[] = [];
    lord.agent = responder(() => null, (skill) => {
      invoked.push(skill);
      return true;
    });

    await room.askForCard(lord, request(lord, other));

    expect(invoked).not.toContain(key);
  });

  it('没有同势力队友时不问无谓的发动', async () => {
    const strangerKingdom = kingdom === Kingdom.Wei ? Kingdom.Shu : Kingdom.Wei;
    const { room, players } = makeTable(1, [
      { kingdom, role: Role.Lord },
      { kingdom: strangerKingdom },
    ]);
    const lord = at(players, 0);
    const stranger = at(players, 1);
    grantLordSkill(lord, key);
    giveCard(room, stranger, card);
    const invoked: string[] = [];
    lord.agent = responder(() => null, (skill) => {
      invoked.push(skill);
      return true;
    });
    stranger.agent = responder(() => {
      throw new Error('不同势力不该被问');
    });

    await expect(room.respondCard(lord, request(lord, card))).resolves.toBeNull();
    expect(invoked).not.toContain(key);
  });
});

describe('激将 × 丈八蛇矛', () => {
  it('队友手里没有真【杀】但装着丈八蛇矛：合成一张【杀】提供给主公', async () => {
    const { room, players } = makeTable(1, [
      { kingdom: Kingdom.Shu, role: Role.Lord },
      { kingdom: Kingdom.Shu },
    ]);
    const lord = at(players, 0);
    const mate = at(players, 1);
    grantLordSkill(lord, 'jijiang');
    // 装上丈八蛇矛（不走用牌流程，专测「装上之后的效果」）
    const spear = room.createCard('Spear', Suit.Spade, 13, CardType.Equip);
    mate.equip(spear, EquipSlot.Weapon);
    room.setCardMapping(spear.id, mate, Place.Equip);
    giveCard(room, mate, 'peach');
    giveCard(room, mate, 'peach');

    lord.agent = responder(undefined, (skill) => skill === 'jijiang');
    // AI 默认**不发动**丈八蛇矛（`AiAgent.askForSkillInvoke` 的唯一例外），这里显式要它发动
    mate.agent = responder(undefined, () => true);
    const synthesized = await room.respondCard(lord, request(lord, 'slash'));

    expect(synthesized?.objectName).toBe('slash');
    expect(synthesized?.subcards).toHaveLength(2);
    expect(mate.hand).toEqual([]); // 两张牌都被用掉
  });
});

// ── 救援 ──────────────────────────────────────────────────────────────────

describe('救援', () => {
  /** 「他人对孙权用【桃】」只可能出现在濒死求桃那条路上 */
  const dyingTable = (saverKingdom: Kingdom) => {
    const { room, players } = makeTable(1, [
      { kingdom: Kingdom.Wu, role: Role.Lord },
      { kingdom: saverKingdom },
    ]);
    const sunquan = at(players, 0);
    const saver = at(players, 1);
    grantLordSkill(sunquan, 'jiuyuan');
    sunquan.setHp(1);
    sunquan.agent = responder();
    return { room, sunquan, saver };
  };

  const strike = (room: Room, to: Player, from: Player) =>
    room.damage({ to, from, damage: 1, nature: DamageNature.Normal, chain: false });

  it('同势力队友的【桃】多回 1 点', async () => {
    const { room, sunquan, saver } = dyingTable(Kingdom.Wu);
    giveCard(room, saver, 'peach');
    saver.agent = responder((req) => req.candidates[0] ?? null);

    await strike(room, sunquan, saver);

    // 1 → 0（濒死）；桃的 1 点 + 救援的 1 点 = 2
    expect(sunquan.alive).toBe(true);
    expect(sunquan.hp).toBe(2);
  });

  it('不同势力的【桃】只回 1 点', async () => {
    const { room, sunquan, saver } = dyingTable(Kingdom.Qun);
    giveCard(room, saver, 'peach');
    saver.agent = responder((req) => req.candidates[0] ?? null);

    await strike(room, sunquan, saver);

    expect(sunquan.hp).toBe(1);
  });

  it('自己吃【桃】只回 1 点', async () => {
    const { room, players } = makeTable(1, [{ kingdom: Kingdom.Wu, role: Role.Lord }]);
    const sunquan = at(players, 0);
    grantLordSkill(sunquan, 'jiuyuan');
    const peach = giveCard(room, sunquan, 'peach');
    sunquan.setHp(2);

    await room.useCard({ from: sunquan, card: peach, to: [sunquan], reason: CardUseReason.Play });

    expect(sunquan.hp).toBe(3);
  });

  it('吴势力但没有这个技能的角色不多回', async () => {
    const { room, players } = makeTable(1, [
      { kingdom: Kingdom.Wu, role: Role.Loyalist },
      { kingdom: Kingdom.Wu },
    ]);
    const wu = at(players, 0);
    const saver = at(players, 1);
    wu.setHp(1);
    wu.agent = responder();
    giveCard(room, saver, 'peach');
    saver.agent = responder((req) => req.candidates[0] ?? null);

    await strike(room, wu, saver);

    expect(wu.hp).toBe(1);
  });

  it('同势力的【桃】用在别人身上，孙权一点不回', async () => {
    // 缺了「目标判据」时这条会红：`from` 同势力、牌是【桃】、`from` 不是本人——三条全过，
    // 孙权会替一个跟自己无关的濒死角色白回 1 点。
    const { room, players } = makeTable(1, [
      { kingdom: Kingdom.Wu, role: Role.Lord },
      { kingdom: Kingdom.Wu },
      { kingdom: Kingdom.Qun },
    ]);
    const sunquan = at(players, 0);
    const saver = at(players, 1);
    const other = at(players, 2);
    grantLordSkill(sunquan, 'jiuyuan');
    sunquan.agent = responder();
    // **必须让孙权掉血**：满血时 `recover` 上钳，缺判据那次多余的回复是空操作，
    // 断言无论有没有判据都过（上一轮审查抓到的恒真）。
    sunquan.setHp(2);
    other.setHp(1);
    other.agent = responder();
    giveCard(room, saver, 'peach');
    saver.agent = responder((req) => req.candidates[0] ?? null);

    await strike(room, other, saver);

    expect(other.hp).toBe(1); // 桃把人从 0 救回 1 —— 证明那张桃真的生效了
    expect(sunquan.hp).toBe(2); // 而孙权一点没回
  });

  it('同势力角色对孙权用的不是【桃】，不多回', async () => {
    // 缺了「是【桃】」判据时这条会红：`CardEffected` 对任何牌都发，
    // 孙权会因为有人拆他一张牌而回 1 点血。
    const { room, players } = makeTable(1, [
      { kingdom: Kingdom.Wu, role: Role.Lord },
      { kingdom: Kingdom.Wu },
    ]);
    const sunquan = at(players, 0);
    const saver = at(players, 1);
    grantLordSkill(sunquan, 'jiuyuan');
    sunquan.agent = responder();
    // 同上：先掉血，否则缺判据那次多余的回复被满血上钳吃掉
    sunquan.setHp(3);
    const victim = giveCard(room, sunquan, 'slash'); // 让孙权的区域里有牌，好被拆
    const dismantlement = giveCard(room, saver, 'dismantlement', Suit.Spade, 3, CardType.Trick);

    await room.useCard({
      from: saver,
      card: dismantlement,
      to: [sunquan],
      reason: CardUseReason.Play,
    });

    expect(sunquan.hand).not.toContain(victim); // 拆桥真的生效了（否则这条也是空的）
    expect(sunquan.hp).toBe(3);
  });
});

// ── 黄天（批7：出牌阶段任意时点主动行动）──────────────────────────────────

describe('黄天', () => {
  const qunTable = (giverKingdom: Kingdom, lordRole: Role = Role.Lord) =>
    makeTable(1, [
      { kingdom: Kingdom.Qun, role: lordRole },
      { kingdom: giverKingdom },
    ]);

  const offerHuangtian = (room: Room, giver: Player) =>
    room.activeSkillsOf(giver).some((option) => option.skill === 'huangtian');

  it('出牌阶段任意时点可交：起初没有【闪】，中途拿到后入口即时出现并交出实体手牌（八卦阵不插手）', async () => {
    const { room, players } = qunTable(Kingdom.Qun);
    const zhangjiao = at(players, 0);
    const giver = at(players, 1);
    grantLordSkill(zhangjiao, 'huangtian');
    const diagram = room.createCard('EightDiagram', Suit.Spade, 2, CardType.Equip);
    giver.equip(diagram, EquipSlot.Armor);
    room.setCardMapping(diagram.id, giver, Place.Equip);
    const slash = giveCard(room, giver, 'slash');
    giver.phase = Phase.Play;
    giver.agent = responder((req) => req.candidates[0] ?? null, () => true);

    // 阶段开始不再自动询问：只有一张【杀】时没有黄天入口，也没人交牌
    expect(offerHuangtian(room, giver)).toBe(false);
    expect(zhangjiao.hand).toHaveLength(0);

    // 中途才拿到【闪】——任意时点都能交（旧版只在阶段开始问一次会漏掉）
    const jink = giveCard(room, giver, 'jink');
    room.setDrawPile([room.createCard('slash', Suit.Heart, 2, CardType.Basic)]);
    expect(offerHuangtian(room, giver)).toBe(true);
    await room.invokeActiveSkill(giver, 'huangtian');

    expect(zhangjiao.hand).toContain(jink);
    expect(giver.hand).not.toContain(jink);
    expect(giver.hand).toContain(slash);
    expect(giver.hasUsed('huangtian')).toBe(true);
    expect(room.deck).toHaveLength(1); // 没有触发八卦阵判定（交的是实体牌）
    expect(offerHuangtian(room, giver)).toBe(false); // 本出牌阶段已用过
  });

  it('同一出牌阶段限一次：第二张【闪】交不出去；下一出牌阶段清空记录后可再交', async () => {
    const { room, players } = qunTable(Kingdom.Qun);
    const zhangjiao = at(players, 0);
    const giver = at(players, 1);
    grantLordSkill(zhangjiao, 'huangtian');
    const first = giveCard(room, giver, 'jink');
    const second = giveCard(room, giver, 'jink', Suit.Spade, 8);
    giver.agent = responder((req) => req.candidates[0] ?? null, () => true);
    giver.phase = Phase.Play;

    await room.invokeActiveSkill(giver, 'huangtian');
    expect(zhangjiao.hand).toContain(first);
    expect(giver.hasUsed('huangtian')).toBe(true);
    expect(offerHuangtian(room, giver)).toBe(false);
    await expect(room.invokeActiveSkill(giver, 'huangtian')).rejects.toThrow(/不可发动/);
    expect(giver.hand).toContain(second);

    // 模拟进入下一个出牌阶段：phase.ts 在进入 Play 时 clearHistory
    giver.clearHistory();
    expect(offerHuangtian(room, giver)).toBe(true);
    await room.invokeActiveSkill(giver, 'huangtian');
    expect(zhangjiao.hand).toContain(second);
  });

  it('【闪电】也能交', async () => {
    const { room, players } = qunTable(Kingdom.Qun);
    const zhangjiao = at(players, 0);
    const giver = at(players, 1);
    grantLordSkill(zhangjiao, 'huangtian');
    const lightning = giveCard(room, giver, 'lightning', Suit.Spade, 1, CardType.Trick);
    giver.agent = responder((req) => req.candidates[0] ?? null, () => true);
    giver.phase = Phase.Play;

    await room.invokeActiveSkill(giver, 'huangtian');

    expect(zhangjiao.hand).toContain(lightning);
    expect(giver.hand).not.toContain(lightning);
  });

  it('手里没有【闪】与【闪电】就没有黄天入口，也不会询问发动', async () => {
    const { room, players } = qunTable(Kingdom.Qun);
    const zhangjiao = at(players, 0);
    const giver = at(players, 1);
    grantLordSkill(zhangjiao, 'huangtian');
    giveCard(room, giver, 'slash');
    const invoked: string[] = [];
    giver.agent = responder(undefined, (skill) => {
      invoked.push(skill);
      return true;
    });
    giver.phase = Phase.Play;

    expect(offerHuangtian(room, giver)).toBe(false);
    await expect(room.invokeActiveSkill(giver, 'huangtian')).rejects.toThrow(/不可发动/);
    expect(invoked).not.toContain('huangtian');
    expect(zhangjiao.hand).toHaveLength(0);
  });

  it('非群势力不提供黄天入口', async () => {
    const { room, players } = qunTable(Kingdom.Shu);
    const zhangjiao = at(players, 0);
    const giver = at(players, 1);
    grantLordSkill(zhangjiao, 'huangtian');
    const jink = giveCard(room, giver, 'jink');
    const { invoked, agent } = spyInvoke();
    giver.agent = agent;
    giver.phase = Phase.Play;

    expect(offerHuangtian(room, giver)).toBe(false);
    await expect(room.invokeActiveSkill(giver, 'huangtian')).rejects.toThrow();
    expect(invoked).not.toContain('huangtian');
    expect(giver.hand).toContain(jink);
  });

  it('不在出牌阶段不提供入口', async () => {
    const { room, players } = qunTable(Kingdom.Qun);
    const zhangjiao = at(players, 0);
    const giver = at(players, 1);
    grantLordSkill(zhangjiao, 'huangtian');
    const jink = giveCard(room, giver, 'jink');
    giver.agent = spyInvoke().agent;
    giver.phase = Phase.Draw;

    expect(offerHuangtian(room, giver)).toBe(false);
    await expect(room.invokeActiveSkill(giver, 'huangtian')).rejects.toThrow(/此刻不能发动主动技能/);
    expect(giver.hand).toContain(jink);
  });

  it('张角不是主公（拿不到技能）就没人给他牌', async () => {
    const { room, players } = qunTable(Kingdom.Qun, Role.Loyalist);
    const zhangjiao = at(players, 0);
    const giver = at(players, 1);
    grantLordSkill(zhangjiao, 'huangtian'); // 非主公 → 不发
    const jink = giveCard(room, giver, 'jink');
    giver.agent = spyInvoke().agent;
    giver.phase = Phase.Play;

    expect(zhangjiao.hasSkill('huangtian')).toBe(false);
    expect(offerHuangtian(room, giver)).toBe(false);
    expect(giver.hand).toContain(jink);
  });

  it('张角已阵亡就没人给他牌', async () => {
    const { room, players } = qunTable(Kingdom.Qun);
    const zhangjiao = at(players, 0);
    const giver = at(players, 1);
    grantLordSkill(zhangjiao, 'huangtian');
    const jink = giveCard(room, giver, 'jink');
    zhangjiao.alive = false;
    giver.agent = spyInvoke().agent;
    giver.phase = Phase.Play;

    expect(offerHuangtian(room, giver)).toBe(false);
    expect(giver.hand).toContain(jink);
  });

  it('持有者自己不会被提供黄天入口（他是收牌的人）', async () => {
    const { room, players } = qunTable(Kingdom.Qun);
    const zhangjiao = at(players, 0);
    grantLordSkill(zhangjiao, 'huangtian');
    const jink = giveCard(room, zhangjiao, 'jink');
    zhangjiao.agent = spyInvoke().agent;
    zhangjiao.phase = Phase.Play;

    expect(offerHuangtian(room, zhangjiao)).toBe(false);
    expect(zhangjiao.hand).toContain(jink);
  });

  it('取消选牌：不扣牌、不记已用', async () => {
    const { room, players } = qunTable(Kingdom.Qun);
    const zhangjiao = at(players, 0);
    const giver = at(players, 1);
    grantLordSkill(zhangjiao, 'huangtian');
    const jink = giveCard(room, giver, 'jink');
    giver.agent = {
      ...responder(),
      askForCards: async () => null,
    } as Agent;
    giver.phase = Phase.Play;

    await room.invokeActiveSkill(giver, 'huangtian');
    expect(giver.hand).toContain(jink);
    expect(zhangjiao.hand).toHaveLength(0);
    expect(giver.hasUsed('huangtian')).toBe(false);
    expect(offerHuangtian(room, giver)).toBe(true);
  });

  it('用主动行动交牌后出牌阶段照常进行（不再依赖 PhaseStart 的返回真/假）', async () => {
    const { room, players, presenter } = qunTable(Kingdom.Qun);
    const zhangjiao = at(players, 0);
    const giver = at(players, 1);
    grantLordSkill(zhangjiao, 'huangtian');
    giveCard(room, giver, 'jink');
    giver.agent = responder((req) => req.candidates[0] ?? null, () => true);
    giver.phase = Phase.Play;

    await room.invokeActiveSkill(giver, 'huangtian');
    expect(zhangjiao.hand).toHaveLength(1);

    const askedBefore = presenter.log.filter((line) => line.startsWith('useCardAsked')).length;
    await playPhases(room, giver, [Phase.Play]);
    const askedAfter = presenter.log.filter((line) => line.startsWith('useCardAsked')).length;
    expect(askedAfter).toBeGreaterThan(askedBefore); // 出牌阶段的询问真的发生了
  });
});
