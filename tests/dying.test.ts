import { describe, expect, it } from 'vitest';
import {
  CardType,
  DamageNature,
  EquipSlot,
  Event,
  Frequency,
  Notify,
  Phase,
  Place,
  Player,
  Room,
  Suit,
  defineSkill,
} from '../src/engine';
import type { Agent, DamageStruct, DeathStruct, DyingStruct } from '../src/engine';
import { AiAgent } from '../src/ai/ai-agent';
import { recorder } from './helpers';

/** 有候选就出第一张（= 手里有【桃】就救），其余询问走最小合法 */
const responder: Agent = {
  askForCard: async (_player, req) => req.candidates[0] ?? null,
  askForUseCard: async () => null,
  askForChoice: async (_player, req) => req.choices[0] ?? '',
  askForPlayerChosen: async () => null,
  askForSkillInvoke: async () => false,
  askForCardChosen: async (_player, req) => req.visible[0] ?? null,
  askForDiscard: async (_player, req) => req.candidates.slice(0, req.count),
};

/** 谁都不出牌（放弃一切询问） */
const silent: Agent = { ...responder, askForCard: async () => null };

const makeRoom = (count = 3) => {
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

const giveCard = (room: Room, player: Player, name: string, place: Place = Place.Hand) => {
  const card = room.createCard(name, Suit.Heart, 7, CardType.Basic);
  if (place === Place.Hand) player.hand.push(card);
  else if (place === Place.Equip) player.equip(card, EquipSlot.Weapon);
  else player.addCard(card, place);
  room.setCardMapping(card.id, player, place);
  return card;
};

const strike = (to: Player, from: Player, damage = 1): DamageStruct => ({
  to,
  from,
  damage,
  nature: DamageNature.Normal,
  chain: false,
});

describe('进入濒死', () => {
  it('伤害打到 0 以下进入濒死，求桃结束后摘掉标志', async () => {
    const { room, players } = makeRoom();
    const a = at(players, 0);
    const b = at(players, 1);
    b.setHp(1);
    b.agent = silent;
    let flagDuringEvent: boolean | undefined;
    room.addRule(
      defineSkill({
        name: 'spy-dying-flag',
        events: [Event.Dying],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async () => {
          flagDuringEvent = b.dying;
          return false;
        },
      }),
    );

    await room.damage(strike(b, a, 2));

    expect(b.hp).toBe(-1);
    expect(flagDuringEvent).toBe(true);
    expect(b.dying).toBe(false);
  });

  it('失去体力打到 0 也进入濒死，且因此死亡时没有来源', async () => {
    const { room, players } = makeRoom();
    const b = at(players, 1);
    b.setHp(1);
    b.agent = silent;
    const deaths: DeathStruct[] = [];
    room.addRule(
      defineSkill({
        name: 'spy-death-no-source',
        events: [Event.Death],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async (_ev, payload) => {
          deaths.push(payload);
          return false;
        },
      }),
    );

    await room.loseHp(b, 1);

    expect(b.alive).toBe(false);
    expect(deaths[0]?.damage).toBeUndefined();
    expect(deaths[0]?.killer).toBeUndefined();
  });

  it('体力回到正值时不进入濒死', async () => {
    const { room, players } = makeRoom();
    const a = at(players, 0);
    const b = at(players, 1);
    let entered = false;
    room.addRule(
      defineSkill({
        name: 'spy-dying-entered',
        events: [Event.Dying],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async () => {
          entered = true;
          return false;
        },
      }),
    );

    await room.damage(strike(b, a, 1));

    expect(b.hp).toBe(3);
    expect(entered).toBe(false);
  });
});

describe('求桃', () => {
  it('无人出桃 → 死亡，三个区域全部清空', async () => {
    const { room, players } = makeRoom();
    const a = at(players, 0);
    const b = at(players, 1);
    b.setHp(1);
    b.agent = silent;
    giveCard(room, b, 'jink');
    giveCard(room, b, 'peach');
    giveCard(room, b, 'Blade', Place.Equip);
    const delayed = giveCard(room, b, 'indulgence', Place.DelayedTrick);

    await room.damage(strike(b, a, 2));

    expect(b.alive).toBe(false);
    expect(b.hand).toEqual([]);
    expect(b.equips.size).toBe(0);
    expect(b.judgeZone).toEqual([]);
    expect(room.getCardPlace(delayed.id)).toBe(Place.DiscardPile);
    expect(room.discardPile.map((card) => card.objectName).sort()).toEqual([
      'Blade',
      'indulgence',
      'jink',
      'peach',
    ]);
  });

  it('一个人连出三张桃把 -2 救回 1（每人一个循环，不预先累加所需张数）', async () => {
    const { room, players } = makeRoom();
    const a = at(players, 0);
    const b = at(players, 1);
    const c = at(players, 2);
    b.setHp(1);
    b.agent = silent;
    giveCard(room, c, 'peach');
    giveCard(room, c, 'peach');
    giveCard(room, c, 'peach');
    c.agent = responder;

    await room.damage(strike(b, a, 3));

    expect(b.hp).toBe(1);
    expect(b.alive).toBe(true);
    expect(c.hand).toEqual([]);
  });

  it('中途被救活就不再问后面的人（顺序从当前回合玩家起）', async () => {
    const { room, players } = makeRoom(3);
    const a = at(players, 0);
    room.currentPlayer = a;
    const b = at(players, 1);
    b.setHp(1);
    b.agent = silent;
    const c = at(players, 2);
    giveCard(room, c, 'peach');
    c.agent = responder;
    let askedToFirst = 0;
    a.agent = {
      ...silent,
      askForCard: async () => {
        askedToFirst += 1;
        return null;
      },
    };

    // 1 → 0，一张桃就够救回来
    await room.damage(strike(b, a, 1));

    expect(b.hp).toBe(1);
    // P0 是当前回合玩家 → 第一个被问，他没桃；P2 出桃救活；P1（濒死者本人）没被问到
    expect(askedToFirst).toBe(1);
  });

  it('满血的人也能出桃救别人', async () => {
    const { room, players } = makeRoom(2);
    const a = at(players, 0);
    const b = at(players, 1);
    b.setHp(1);
    b.agent = silent;
    giveCard(room, a, 'peach');
    a.agent = responder;

    expect(a.getLostHp()).toBe(0);

    await room.damage(strike(b, a, 1));

    expect(b.hp).toBe(1);
    expect(a.hp).toBe(4);
  });

  it('濒死者中途死亡则不再问任何人', async () => {
    const { room, players } = makeRoom(3);
    const a = at(players, 0);
    const b = at(players, 1);
    b.setHp(1);
    b.agent = silent;
    let asked = 0;
    room.players.forEach((player) => {
      player.agent = {
        ...silent,
        askForCard: async () => {
          asked += 1;
          return null;
        },
      };
    });
    // `Dying` 通知期间直接判死：之后的求桃一个都不该发生
    room.addRule(
      defineSkill({
        name: 'kill-in-dying',
        events: [Event.Dying],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async () => {
          if (b.alive) await room.killPlayer(b);
          return false;
        },
      }),
    );

    await room.damage(strike(b, a, 1));

    expect(b.alive).toBe(false);
    expect(asked).toBe(0);
    // 濒死结束的通知照发（照 `room.cpp:307`）
    expect(a.alive).toBe(true);
  });

  it('濒死结束会发「退出濒死」通知', async () => {
    const { room, players } = makeRoom(2);
    const a = at(players, 0);
    const b = at(players, 1);
    b.setHp(1);
    b.agent = silent;
    giveCard(room, a, 'peach');
    a.agent = responder;
    const log: string[] = [];
    room.addRule(
      defineSkill({
        name: 'spy-quit-dying',
        events: [Event.QuitDying],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async (ev) => {
          log.push(ev);
          return false;
        },
      }),
    );

    await room.damage(strike(b, a, 1));

    expect(b.alive).toBe(true);
    expect(log).toEqual([Event.QuitDying]);
  });

  it('求桃期间的伤害不打断当前流程：每轮按当前体力重算，不重开一轮', async () => {
    const { room, players } = makeRoom(3);
    const a = at(players, 0);
    const b = at(players, 1);
    b.setHp(1);
    b.agent = silent;
    const c = at(players, 2);
    giveCard(room, c, 'peach');
    giveCard(room, c, 'peach');
    // 第三张是**判别用的**：正确实现只用掉两张（每轮重读体力，第二张之后就出循环）；
    // 若把体力在循环外快照一次，它会一直问到没牌为止，把三张全打光
    giveCard(room, c, 'peach');
    c.agent = responder;
    const dyings: DyingStruct[] = [];
    room.addRule(
      defineSkill({
        name: 'spy-dying-count',
        events: [Event.Dying],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async (_ev, payload) => {
          dyings.push(payload);
          return false;
        },
      }),
    );
    // 第一张桃刚把他从 0 救回 1，紧接着又被扣回 0：仍在**同一次**求桃里继续问
    let once = false;
    room.addRule(
      defineSkill({
        name: 'hit-between-peaches',
        events: [Event.CardFinished],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async (_ev, payload) => {
          if (payload.card.objectName === 'peach' && !once) {
            once = true;
            await room.damage(strike(b, a, 1));
          }
          return false;
        },
      }),
    );

    await room.damage(strike(b, a, 1));

    expect(b.alive).toBe(true);
    expect(b.hp).toBe(1);
    // 只用掉两张：第一张救回 1，第二张补回被扣掉的那 1 点。第三张原样留着
    expect(c.hand).toHaveLength(1);
    // 没有重开一轮：`Dying` 仍是「每个存活角色各一次」的 3 次
    expect(dyings).toHaveLength(3);
  });

  it('濒死中再受伤不重入：只开一轮', async () => {
    const { room, players } = makeRoom(2);
    const a = at(players, 0);
    const b = at(players, 1);
    b.setHp(1);
    b.agent = silent;
    const dyings: DyingStruct[] = [];
    let extraHits = 0;
    room.addRule(
      defineSkill({
        name: 'spy-dying-once',
        events: [Event.Dying],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async (_ev, payload) => {
          dyings.push(payload);
          // 濒死刚开、还没求桃：再补一刀。此时标志已置，不该重开一轮
          if (extraHits === 0) {
            extraHits += 1;
            await room.damage(strike(payload.who, a, 1));
          }
          return false;
        },
      }),
    );

    await room.damage(strike(b, a, 2));

    // `Dying` 是**逐人**触发的（2 个存活角色 → 2 次）。若内层那一刀把濒死又开了一轮，
    // 这里会是 4 次——这就是这条用例的判别点
    expect(dyings).toHaveLength(2);
    expect(b.hp).toBe(-2);
    expect(b.alive).toBe(false);
  });
});

describe('死亡的判定与通知顺序', () => {
  it('标记阵亡先于一切通知，且「死亡」通知早于清空区域', async () => {
    const { room, players } = makeRoom(3);
    const a = at(players, 0);
    const b = at(players, 1);
    b.setHp(1);
    b.agent = silent;
    giveCard(room, b, 'peach');
    const seen: string[] = [];
    room.addRule(
      defineSkill({
        name: 'spy-death-order',
        events: [Event.GameOverJudge, Event.Death, Event.BuryVictim],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async (ev) => {
          seen.push(`${ev}:alive=${b.alive}:hand=${b.hand.length}`);
          return false;
        },
      }),
    );

    await room.damage(strike(b, a, 2));

    // 「已阵亡」在一切通知之前；三道通知的时点上都还看得到死者的手牌（清空在最后）
    expect(seen.filter((line) => line.startsWith(Event.GameOverJudge))).toEqual([
      `${Event.GameOverJudge}:alive=false:hand=1`,
    ]);
    expect(seen.filter((line) => line.startsWith(Event.Death))).toEqual([
      `${Event.Death}:alive=false:hand=1`,
      `${Event.Death}:alive=false:hand=1`,
      `${Event.Death}:alive=false:hand=1`,
    ]);
    expect(seen.filter((line) => line.startsWith(Event.BuryVictim))).toEqual([
      `${Event.BuryVictim}:alive=false:hand=1`,
    ]);

    // 相对顺序也钉住：只看内容与条数的话，「先退场再发死亡」也能过
    const firstJudge = seen.findIndex((line) => line.startsWith(Event.GameOverJudge));
    const deaths = seen.flatMap((line, index) => (line.startsWith(Event.Death) ? [index] : []));
    const bury = seen.findIndex((line) => line.startsWith(Event.BuryVictim));
    expect(firstJudge).toBeLessThan(deaths[0] ?? -1);
    expect(Math.max(...deaths)).toBeLessThan(bury);
  });

  it('「死亡」通知发给当时存活的人与死者自己', async () => {
    const { room, players } = makeRoom(3);
    const a = at(players, 0);
    const b = at(players, 1);
    b.setHp(1);
    b.agent = silent;
    const got: string[] = [];
    room.addRule(
      defineSkill({
        name: 'spy-death-audience',
        events: [Event.Death],
        frequency: Frequency.Compulsory,
        triggerable: (_ev, _payload, _room, target) => {
          if (target) got.push(target.name);
          return [];
        },
        effect: async () => false,
      }),
    );

    await room.damage(strike(b, a, 2));

    expect(got.sort()).toEqual(['P0', 'P1', 'P2']);
  });

  it('被救回正值的角色不死', async () => {
    const { room, players } = makeRoom(2);
    const a = at(players, 0);
    const b = at(players, 1);
    b.setHp(1);
    b.agent = silent;
    giveCard(room, a, 'peach');
    a.agent = responder;

    await room.damage(strike(b, a, 1));

    expect(b.hp).toBe(1);
    expect(b.alive).toBe(true);
  });

  it('表现层收到一次阵亡通知', async () => {
    const presenter = recorder();
    const room = new Room({ seed: 1, presenter });
    const a = room.addPlayer(new Player(0, 0, 'A', 4, new AiAgent()));
    const b = room.addPlayer(new Player(1, 1, 'B', 4, new AiAgent()));
    b.setHp(1);
    b.agent = silent;

    await room.damage(strike(b, a, 2));

    expect(presenter.log.some((line) => line.startsWith(Notify.Died))).toBe(true);
  });

  it('技能可以直接判死（room.killPlayer），不经过濒死', async () => {
    const { room, players } = makeRoom(3);
    const b = at(players, 1);
    giveCard(room, b, 'peach');

    await room.killPlayer(b);

    expect(b.alive).toBe(false);
    expect(b.hand).toEqual([]);
    expect(room.getCardPlace(room.discardPile[0]?.id ?? -1)).toBe(Place.DiscardPile);
  });
});

describe('阵亡角色退出后续流程', () => {
  it('死在自己的回合中途：剩余阶段不执行，阶段被复位', async () => {
    const { room, players } = makeRoom(2);
    const a = at(players, 0);
    a.agent = silent;
    const proceeded: string[] = [];
    room.addRule(
      defineSkill({
        name: 'spy-phases',
        events: [Event.PhaseProceeding],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async () => {
          if (room.currentPlayer === a) proceeded.push(a.phase);
          return false;
        },
      }),
    );
    room.addRule(
      defineSkill({
        name: 'kill-during-play',
        events: [Event.PhaseProceeding],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async () => {
          if (a.phase === Phase.Play && a.alive) await room.killPlayer(a);
          return false;
        },
      }),
    );

    await room.runTurn(a);

    // 出牌阶段开始时死的：它自己记上了，之后的弃牌/结束阶段一个都没进行
    expect(proceeded.at(-1)).toBe(Phase.Play);
    expect(proceeded).not.toContain(Phase.Discard);
    expect(proceeded).not.toContain(Phase.Finish);
    expect(a.alive).toBe(false);
    // 中途离场也要把阶段复位（照 `serverplayer.cpp:800-801`）
    expect(a.phase).toBe(Phase.NotActive);
  });

  it('三个区域为空时死亡不报错', async () => {
    const { room, players } = makeRoom(2);
    const b = at(players, 1);

    await expect(room.killPlayer(b)).resolves.toBeUndefined();

    expect(b.alive).toBe(false);
    expect(room.discardPile).toEqual([]);
  });

  it('跳过他的回合', async () => {
    const { room, players } = makeRoom(3);
    const b = at(players, 1);
    const seen: string[] = [];
    room.addRule(
      defineSkill({
        name: 'spy-whose-turn',
        events: [Event.TurnStart],
        frequency: Frequency.Compulsory,
        triggerable: (_ev, _payload, _room, target) => {
          if (target) seen.push(target.name);
          return [];
        },
        effect: async () => false,
      }),
    );
    await room.killPlayer(b);

    await room.runRounds(1);

    expect(seen).toEqual(['P0', 'P2']);
  });

  it('死者不计入环形距离', () => {
    const { players } = makeRoom(4);
    const a = at(players, 0);
    const b = at(players, 1);
    const c = at(players, 2);

    expect(a.distanceTo(c)).toBe(2);

    b.alive = false;

    expect(a.distanceTo(c)).toBe(1);
  });
});
