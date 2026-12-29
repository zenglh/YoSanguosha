import { describe, expect, it } from 'vitest';
import { DamageNature, Event, Frequency, Player, Room, defineSkill } from '../src/engine';
import type { DamageStruct } from '../src/engine';
import { AiAgent } from '../src/ai/ai-agent';
import { recorder } from './helpers';

const makeRoom = (count = 2, maxHp = 4) => {
  const room = new Room({ seed: 1, presenter: recorder() });
  const players: Player[] = [];
  for (let seat = 0; seat < count; seat++) {
    players.push(room.addPlayer(new Player(seat, seat, `P${seat}`, maxHp, new AiAgent())));
  }
  return { room, players };
};

const at = (players: Player[], index: number): Player => {
  const player = players[index];
  if (!player) throw new Error(`没有第 ${index} 号角色`);
  return player;
};

/** 记下伤害链各道通知的**名字序列**。顺序就是 M2 技能的契约，只断言体力不够 */
const spyChain = (room: Room, events: readonly Event[], log: string[]) => {
  room.addRule(
    defineSkill({
      name: `spy-${log.length}`,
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

const CHAIN = [
  Event.ConfirmDamage,
  Event.Predamage,
  Event.DamageForseen,
  Event.DamageCaused,
  Event.DamageInflicted,
  Event.PreDamageDone,
  Event.DamageDone,
  Event.Damage,
  Event.Damaged,
  Event.DamageComplete,
] as const;

/**
 * 当事角色是**来源**的那四道；其余六道的当事角色是目标
 * （照 `room.cpp:3415/3419/3430/3445` 传 from，`:3424/3438/3451/3454/3456/3459/3467` 传 to）。
 */
const FROM_TARGET_EVENTS: ReadonlySet<Event> = new Set([
  Event.ConfirmDamage,
  Event.Predamage,
  Event.DamageCaused,
  Event.Damage,
]);

/**
 * 造一次伤害。`from` 可省（省掉的那条路径不发 `DamageCaused` 与 `Damage`）。
 * `chain: false` 是 DamageStruct 的必填字段，照参照的默认值。
 */
const hit = (to: Player, from?: Player, damage = 1): DamageStruct => ({
  to,
  ...(from ? { from } : {}),
  damage,
  nature: DamageNature.Normal,
  chain: false,
});

describe('伤害链', () => {
  it('普通伤害：十道通知按序各一次，体力 4 → 3', async () => {
    const { room, players } = makeRoom();
    const a = at(players, 0);
    const b = at(players, 1);
    const log: string[] = [];
    spyChain(room, CHAIN, log);

    await room.damage(hit(b, a));

    expect(log).toEqual([...CHAIN]);
    expect(b.hp).toBe(3);
  });

  it('没有来源的伤害不发 DamageCaused 与 Damage，其余八道照发', async () => {
    const { room, players } = makeRoom();
    const b = at(players, 1);
    const log: string[] = [];
    spyChain(room, CHAIN, log);

    await room.damage(hit(b));

    expect(log).toEqual([
      Event.ConfirmDamage,
      Event.Predamage,
      Event.DamageForseen,
      Event.DamageInflicted,
      Event.PreDamageDone,
      Event.DamageDone,
      Event.Damaged,
      Event.DamageComplete,
    ]);
    expect(b.hp).toBe(3);
  });

  it('目标已阵亡时一道通知都不发，体力不变', async () => {
    const { room, players } = makeRoom();
    const a = at(players, 0);
    const b = at(players, 1);
    b.alive = false;
    const log: string[] = [];
    spyChain(room, CHAIN, log);

    await room.damage(hit(b, a));

    expect(log).toEqual([]);
    expect(b.hp).toBe(4);
  });

  it('体力扣减落在 DamageDone 之后、Damage 之前', async () => {
    const { room, players } = makeRoom();
    const a = at(players, 0);
    const b = at(players, 1);
    const seen: string[] = [];
    room.addRule(
      defineSkill({
        name: 'spy-hp',
        events: [Event.DamageDone, Event.Damage],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async (ev) => {
          seen.push(`${ev}:${b.hp}`);
          return false;
        },
      }),
    );

    await room.damage(hit(b, a));

    expect(seen).toEqual([`${Event.DamageDone}:4`, `${Event.Damage}:3`]);
  });

  it('伤害进行中读得到当前伤害（含收尾那一道），结束后不再指向它', async () => {
    const { room, players } = makeRoom();
    const a = at(players, 0);
    const b = at(players, 1);
    const seen = new Map<string, DamageStruct[]>();
    // 收尾的 DamageComplete 也要读得到——它**早于出栈**（M1.5 的铁索传导靠这个）
    for (const ev of [Event.DamageDone, Event.Damaged, Event.DamageComplete]) {
      room.addRule(
        defineSkill({
          name: `spy-stack-${ev}`,
          events: [ev],
          frequency: Frequency.Compulsory,
          triggerable: () => [undefined],
          effect: async () => {
            seen.set(ev, [...room.damageStack]);
            return false;
          },
        }),
      );
    }

    await room.damage(hit(b, a));

    for (const ev of [Event.DamageDone, Event.Damaged, Event.DamageComplete]) {
      expect(seen.get(ev)).toHaveLength(1);
      expect(seen.get(ev)?.[0]?.to).toBe(b);
    }
    expect(room.damageStack).toHaveLength(0);
  });

  it('不改调用方传进来的那个结构', async () => {
    const { room, players } = makeRoom();
    const a = at(players, 0);
    const b = at(players, 1);
    room.addRule(
      defineSkill({
        name: 'rewrite-caller',
        events: [Event.ConfirmDamage],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async (_ev, payload) => {
          payload.damage = 3;
          return false;
        },
      }),
    );
    room.addRule(
      defineSkill({
        name: 'prevent-caller',
        events: [Event.DamageInflicted],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async () => true,
      }),
    );
    const input = hit(b, a);

    await room.damage(input);

    // 同一个结构复用第二次时，不该带着上一次的改写与 prevented
    expect(input.damage).toBe(1);
    expect(input.prevented).toBeUndefined();
  });

  it('当事角色按参照逐道挑：四道给来源，其余给目标', async () => {
    const { room, players } = makeRoom();
    const a = at(players, 0);
    const b = at(players, 1);
    const targets = new Map<string, Player | undefined>();
    room.addRule(
      defineSkill({
        name: 'spy-target',
        events: [...CHAIN],
        frequency: Frequency.Compulsory,
        triggerable: (ev, _payload, _room, target) => {
          targets.set(ev, target);
          return [];
        },
        effect: async () => false,
      }),
    );

    await room.damage(hit(b, a));

    for (const ev of CHAIN) {
      const expected = FROM_TARGET_EVENTS.has(ev) ? a : b;
      expect(`${ev}:${targets.get(ev)?.name}`).toBe(`${ev}:${expected.name}`);
    }
  });

  it('重复的是同一个负载对象：ConfirmDamage 的改写贯穿到底', async () => {
    const { room, players } = makeRoom();
    const a = at(players, 0);
    const b = at(players, 1);
    const seen: DamageStruct[] = [];
    let confirmed: DamageStruct | undefined;
    room.addRule(
      defineSkill({
        name: 'rewrite-damage',
        events: [Event.ConfirmDamage],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async (_ev, payload) => {
          confirmed = payload;
          payload.damage = 2;
          payload.nature = DamageNature.Fire;
          return false;
        },
      }),
    );
    room.addRule(
      defineSkill({
        name: 'spy-rewritten',
        events: [Event.Damaged],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async (_ev, payload) => {
          seen.push(payload);
          return false;
        },
      }),
    );

    await room.damage(hit(b, a));

    expect(b.hp).toBe(2);
    // 全程是同一个负载对象：改写直接落在结算用的那一个上，不是副本
    expect(seen[0]).toBe(confirmed);
    expect(seen[0]?.damage).toBe(2);
    expect(seen[0]?.nature).toBe(DamageNature.Fire);
  });
});

describe('伤害的防止', () => {
  it('Predamage 返回真：整个伤害作废，连 DamageComplete 都不发', async () => {
    const { room, players } = makeRoom();
    const a = at(players, 0);
    const b = at(players, 1);
    const log: string[] = [];
    spyChain(room, CHAIN, log);
    room.addRule(
      defineSkill({
        name: 'prevent-predamage',
        events: [Event.Predamage],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async () => true,
      }),
    );

    await room.damage(hit(b, a));

    expect(log).toEqual([Event.ConfirmDamage, Event.Predamage]);
    expect(b.hp).toBe(4);
  });

  it.each([Event.DamageForseen, Event.DamageCaused, Event.DamageInflicted])(
    '%s 返回真：不扣体力，prevented 为真，收尾通知照发',
    async (prevented) => {
      const { room, players } = makeRoom();
      const a = at(players, 0);
      const b = at(players, 1);
      const log: string[] = [];
      let final: DamageStruct | undefined;
      // 侦听全链，才能断言「被防止那道之后的链中通知一道都不发」
      spyChain(room, CHAIN, log);
      room.addRule(
        defineSkill({
          name: `prevent-${prevented}`,
          events: [prevented],
          frequency: Frequency.Compulsory,
          triggerable: () => [undefined],
          effect: async () => true,
        }),
      );
      room.addRule(
        defineSkill({
          name: 'spy-complete',
          events: [Event.DamageComplete],
          frequency: Frequency.Compulsory,
          triggerable: () => [undefined],
          effect: async (_ev, payload) => {
            final = payload;
            return false;
          },
        }),
      );

      await room.damage(hit(b, a));

      expect(b.hp).toBe(4);
      expect(final?.prevented).toBe(true);
      // 全序列：到被防止的那一道为止，然后直接跳收尾
      const upTo = CHAIN.indexOf(prevented as (typeof CHAIN)[number]);
      expect(log).toEqual([...CHAIN.slice(0, upTo + 1), Event.DamageComplete]);
    },
  );

  it('没被防止时 prevented 为假，体力照扣', async () => {
    const { room, players } = makeRoom();
    const a = at(players, 0);
    const b = at(players, 1);
    let final: DamageStruct | undefined;
    room.addRule(
      defineSkill({
        name: 'spy-complete-2',
        events: [Event.DamageComplete],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async (_ev, payload) => {
          final = payload;
          return false;
        },
      }),
    );

    await room.damage(hit(b, a));

    // 「省略即假」是本项目的字段级约定（同 CardEffectStruct.nullified）：
    // 没被防止时这个字段留空，而不是显式写 false
    expect(final?.prevented).toBeUndefined();
    expect(b.hp).toBe(3);
  });
});

describe('失去体力', () => {
  it('不走伤害链：十道通知一道都不发', async () => {
    const { room, players } = makeRoom();
    const b = at(players, 1);
    const log: string[] = [];
    spyChain(room, CHAIN, log);

    await room.loseHp(b, 2);

    expect(log).toEqual([]);
    expect(b.hp).toBe(2);
  });

  it('失去 0 点是空操作，负数是调用方的 bug', async () => {
    const { room, players } = makeRoom();
    const b = at(players, 1);

    await room.loseHp(b, 0);
    expect(b.hp).toBe(4);
    await expect(room.loseHp(b, -1)).rejects.toThrow('不能是负数');
  });

  it('回复负数也是调用方的 bug（否则「回复」会变成扣血）', async () => {
    const { room, players } = makeRoom();
    const b = at(players, 1);
    b.setHp(2);

    await expect(room.recover(b, -1)).rejects.toThrow('不能是负数');
    expect(b.hp).toBe(2);
  });

  it('对已阵亡角色不生效', async () => {
    const { room, players } = makeRoom();
    const b = at(players, 1);
    b.alive = false;

    await room.loseHp(b, 2);

    expect(b.hp).toBe(4);
  });
});

describe('回复体力', () => {
  it('普通回复', async () => {
    const { room, players } = makeRoom();
    const b = at(players, 1);
    b.setHp(2);

    await room.recover(b, 1);

    expect(b.hp).toBe(3);
  });

  it('回复超过上限时钳到上限', async () => {
    const { room, players } = makeRoom();
    const b = at(players, 1);
    b.setHp(3);

    await room.recover(b, 3);

    expect(b.hp).toBe(4);
  });

  it('满体力时不发生', async () => {
    const { room, players } = makeRoom();
    const b = at(players, 1);

    await room.recover(b, 1);

    expect(b.hp).toBe(4);
  });

  it('对已阵亡角色不生效', async () => {
    const { room, players } = makeRoom();
    const b = at(players, 1);
    b.setHp(1);
    b.alive = false;

    await room.recover(b, 1);

    expect(b.hp).toBe(1);
  });
});

describe('体力可以为负', () => {
  it('打到 0 以下不钳', async () => {
    const { room, players } = makeRoom();
    const a = at(players, 0);
    const b = at(players, 1);
    b.setHp(1);

    await room.damage(hit(b, a, 3));

    expect(b.hp).toBe(-2);
  });

  it('getLostHp 不因负体力而超过上限，isWounded 为真', async () => {
    const { players } = makeRoom();
    const b = at(players, 1);
    b.setHp(-2);

    expect(b.getLostHp()).toBe(4);
    expect(b.isWounded()).toBe(true);
  });

  it('已受伤与未受伤', async () => {
    const { players } = makeRoom();
    const b = at(players, 1);

    expect(b.isWounded()).toBe(false);
    expect(b.getLostHp()).toBe(0);

    b.setHp(3);

    expect(b.isWounded()).toBe(true);
    expect(b.getLostHp()).toBe(1);
  });
});
