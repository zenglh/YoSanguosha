import { describe, expect, it } from 'vitest';
import {
  CardType,
  DamageNature,
  Event,
  Frequency,
  Place,
  Role,
  Suit,
  applyLordBonus,
  assignRoles,
  defineSkill,
  rolesFor,
} from '../src/engine';
import type { GameOverStruct } from '../src/engine';
import { playPhase } from '../src/engine/play-phase';
import { makeRoom } from './helpers';

const seats = (count: number) => Array.from({ length: count }, (_, index) => `P${index}`);

const withRoles = (count: number, roles: Role[]) =>
  makeRoom(1, seats(count), 30, {
    init: (player, index) => {
      player.role = roles[index];
    },
  });

const watchGameOver = (room: ReturnType<typeof makeRoom>['room']) => {
  const results: GameOverStruct[] = [];
  room.addRule(
    defineSkill({
      name: 'spy-game-over',
      events: [Event.GameOver],
      frequency: Frequency.Compulsory,
      triggerable: () => [undefined],
      effect: async (_ev, payload) => {
        results.push(payload);
        return false;
      },
    }),
  );
  return results;
};

describe('身份分配表', () => {
  it('四档逐项对表', () => {
    expect(rolesFor(5).filter((role) => role === Role.Lord)).toHaveLength(1);
    expect(rolesFor(5).filter((role) => role === Role.Loyalist)).toHaveLength(1);
    expect(rolesFor(5).filter((role) => role === Role.Rebel)).toHaveLength(2);
    expect(rolesFor(5).filter((role) => role === Role.Renegade)).toHaveLength(1);

    expect(rolesFor(6).filter((role) => role === Role.Rebel)).toHaveLength(3);
    expect(rolesFor(7).filter((role) => role === Role.Loyalist)).toHaveLength(2);
    expect(rolesFor(7).filter((role) => role === Role.Rebel)).toHaveLength(3);
    expect(rolesFor(8).filter((role) => role === Role.Rebel)).toHaveLength(4);
    expect(rolesFor(8).filter((role) => role === Role.Loyalist)).toHaveLength(2);

    for (const count of [5, 6, 7, 8]) {
      expect(rolesFor(count)).toHaveLength(count);
      expect(rolesFor(count).filter((role) => role === Role.Lord)).toHaveLength(1);
      expect(rolesFor(count).filter((role) => role === Role.Renegade)).toHaveLength(1);
    }
  });

  it('不在档内的人数抛错', () => {
    expect(() => rolesFor(4)).toThrow('只支持');
    expect(() => rolesFor(9)).toThrow('只支持');
  });
});

describe('身份分配', () => {
  it('主公在指定座次，其余身份来自表中剩下的那些', () => {
    const { room } = makeRoom(1, seats(5), 30);

    assignRoles(room, room.players, 2);

    const lord = room.players.find((player) => player.seat === 2);
    expect(lord?.role).toBe(Role.Lord);
    const others = room.players.filter((player) => player !== lord).map((player) => player.role);
    expect(others.sort()).toEqual([Role.Loyalist, Role.Rebel, Role.Rebel, Role.Renegade].sort());
  });

  it('默认第一个玩家当主公', () => {
    const { room } = makeRoom(1, seats(5), 30);

    assignRoles(room, room.players);

    expect(room.players[0]?.role).toBe(Role.Lord);
  });

  it('同一个种子分配结果一致', () => {
    const a = makeRoom(7, seats(6), 30);
    const b = makeRoom(7, seats(6), 30);

    assignRoles(a.room, a.room.players);
    assignRoles(b.room, b.room.players);

    expect(a.room.players.map((player) => player.role)).toEqual(
      b.room.players.map((player) => player.role),
    );
  });

  it('不动体力', () => {
    const { room } = makeRoom(1, seats(5), 30);

    assignRoles(room, room.players);

    for (const player of room.players) {
      expect(player.hp).toBe(4);
      expect(player.maxHp).toBe(4);
    }
  });
});

describe('主公的体力加成', () => {
  it('主公上限与当前体力各加 1', () => {
    const { room } = makeRoom(1, seats(2), 30);
    const [lord, other] = room.players;
    if (!lord || !other) throw new Error('没有玩家');
    lord.role = Role.Lord;

    applyLordBonus(lord);

    expect(lord.maxHp).toBe(5);
    expect(lord.hp).toBe(5);
  });

  it('非主公不加', () => {
    const { room } = makeRoom(1, seats(2), 30);
    const player = room.players[1];
    if (!player) throw new Error('没有玩家');
    player.role = Role.Loyalist;

    applyLordBonus(player);

    expect(player.maxHp).toBe(4);
    expect(player.hp).toBe(4);
  });
});

describe('胜负判定', () => {
  it('内奸单挑获胜：主公死时内奸是唯一存活者', async () => {
    const { room } = withRoles(3, [Role.Lord, Role.Renegade, Role.Rebel]);
    const results = watchGameOver(room);
    const [lord, renegade, rebel] = room.players;
    if (!lord || !renegade || !rebel) throw new Error('没有玩家');

    await room.killPlayer(rebel);
    expect(room.finished).toBe(false);
    await room.killPlayer(lord);

    expect(room.finished).toBe(true);
    expect(results[0]?.winners).toEqual([renegade]);
  });

  it('主公倒在别人手里：反贼胜（内奸没赢）', async () => {
    const { room } = withRoles(3, [Role.Lord, Role.Renegade, Role.Rebel]);
    const results = watchGameOver(room);
    const [lord, , rebel] = room.players;
    if (!lord || !rebel) throw new Error('没有玩家');

    await room.killPlayer(lord);

    expect(results[0]?.winners).toEqual([rebel]);
  });

  it('反贼活着时局面不结束：反贼死光但内奸还在，也还没结束', async () => {
    const { room } = withRoles(4, [Role.Lord, Role.Loyalist, Role.Rebel, Role.Renegade]);
    const results = watchGameOver(room);
    const [, , rebel] = room.players;
    if (!rebel) throw new Error('没有玩家');

    // 反贼死了，但内奸还活着 → 「反贼与内奸全灭」不成立 → 局面继续
    await room.killPlayer(rebel);

    expect(room.finished).toBe(false);
    expect(results).toEqual([]);
  });

  it('反贼已全灭也算反贼胜：胜方含已阵亡的反贼', async () => {
    const { room } = withRoles(4, [Role.Lord, Role.Loyalist, Role.Rebel, Role.Renegade]);
    const results = watchGameOver(room);
    const [lord, , rebel] = room.players;
    if (!lord || !rebel) throw new Error('没有玩家');

    await room.killPlayer(rebel); // 局面继续（内奸还在）
    await room.killPlayer(lord); // 主公死，且内奸不是唯一存活者 → 反贼胜

    expect(room.finished).toBe(true);
    // **胜方按身份算，包含已经阵亡的反贼**——这是「反贼方达成了目标」
    expect(results[0]?.winners).toEqual([rebel]);
  });

  it('反贼与内奸全灭：主公与忠臣胜', async () => {
    const { room } = withRoles(3, [Role.Lord, Role.Loyalist, Role.Rebel]);
    const results = watchGameOver(room);
    const [lord, loyalist, rebel] = room.players;
    if (!lord || !loyalist || !rebel) throw new Error('没有玩家');

    await room.killPlayer(rebel);

    expect(room.finished).toBe(true);
    expect(results[0]?.winners).toEqual([lord, loyalist]);
  });

  it('局面结束之后不再判第二次', async () => {
    const { room } = withRoles(3, [Role.Lord, Role.Loyalist, Role.Rebel]);
    const results = watchGameOver(room);
    const [lord, , rebel] = room.players;
    if (!lord || !rebel) throw new Error('没有玩家');

    await room.killPlayer(rebel); // 主公方胜
    const first = results[0];
    await room.killPlayer(lord); // 再死人也不改结论

    expect(results).toHaveLength(1);
    expect(results[0]).toBe(first);
  });

  it('没有身份时规则早退：不死不判、判了不改', async () => {
    const { room } = makeRoom(1, seats(3), 30);
    const results = watchGameOver(room);

    await room.killPlayer(room.players[0]!);
    await room.killPlayer(room.players[1]!);
    await room.killPlayer(room.players[2]!);

    expect(room.finished).toBe(false);
    expect(results).toEqual([]);
  });

  it('局面结束后出牌循环不再问牌', async () => {
    const { room } = makeRoom(1, seats(2), 30);
    const player = room.players[0]!;
    let asked = 0;
    player.agent = {
      ...player.agent,
      askForUseCard: async () => {
        asked += 1;
        return null;
      },
    };
    room.finished = true;

    await playPhase(room, player);

    expect(asked).toBe(0);
  });
});

describe('击杀奖惩', () => {
  it('杀反贼：击杀者摸三张', async () => {
    const { room } = withRoles(3, [Role.Lord, Role.Loyalist, Role.Rebel]);
    const [lord, loyalist, rebel] = room.players;
    if (!lord || !loyalist || !rebel) throw new Error('没有玩家');
    const before = loyalist.hand.length;

    await room.killPlayer(rebel, {
      to: rebel,
      from: loyalist,
      damage: 1,
      nature: DamageNature.Normal,
      chain: false,
    });

    expect(loyalist.hand).toHaveLength(before + 3);
  });

  it('主公杀忠臣：弃光手牌与装备', async () => {
    const { room } = withRoles(3, [Role.Lord, Role.Loyalist, Role.Rebel]);
    const [lord, loyalist] = room.players;
    if (!lord || !loyalist) throw new Error('没有玩家');
    await room.drawCards(lord, 2);
    const weapon = room.createCard('KylinBow', Suit.Spade, 7, CardType.Equip);
    lord.addCard(weapon, Place.Equip);
    room.setCardMapping(weapon.id, lord, Place.Equip);
    expect(lord.hand.length + lord.equips.size).toBeGreaterThan(0);

    await room.killPlayer(loyalist, {
      to: loyalist,
      from: lord,
      damage: 1,
      nature: DamageNature.Normal,
      chain: false,
    });

    // 手牌与装备区全空，牌都进了弃牌堆
    expect(lord.hand).toEqual([]);
    expect(lord.equips.size).toBe(0);
    expect(room.getCardPlace(weapon.id)).toBe(Place.DiscardPile);
  });

  it('杀内奸无奖惩', async () => {
    const { room } = withRoles(3, [Role.Lord, Role.Loyalist, Role.Renegade]);
    const [lord, loyalist, renegade] = room.players;
    if (!lord || !loyalist || !renegade) throw new Error('没有玩家');
    const before = loyalist.hand.length;

    await room.killPlayer(renegade, {
      to: renegade,
      from: loyalist,
      damage: 1,
      nature: DamageNature.Normal,
      chain: false,
    });

    expect(loyalist.hand).toHaveLength(before);
  });

  it('杀主公无奖惩', async () => {
    const { room } = withRoles(3, [Role.Lord, Role.Rebel, Role.Rebel]);
    const results = watchGameOver(room);
    const [lord, rebel] = room.players;
    if (!lord || !rebel) throw new Error('没有玩家');
    const before = rebel.hand.length;

    await room.killPlayer(lord, {
      to: lord,
      from: rebel,
      damage: 1,
      nature: DamageNature.Normal,
      chain: false,
    });

    // 反贼杀了主公：这是反贼胜，但击杀者本人没有奖励
    expect(results[0]?.winners).toContain(rebel);
    expect(rebel.hand).toHaveLength(before);
  });

  it('无来源的死亡不奖惩', async () => {
    const { room } = withRoles(3, [Role.Lord, Role.Loyalist, Role.Rebel]);
    const [, loyalist, rebel] = room.players;
    if (!loyalist || !rebel) throw new Error('没有玩家');
    const before = loyalist.hand.length;

    await room.killPlayer(rebel); // 没有 damage → 没有 killer

    expect(loyalist.hand).toHaveLength(before);
  });

  it('击杀者已阵亡不奖惩', async () => {
    const { room } = withRoles(3, [Role.Lord, Role.Loyalist, Role.Rebel]);
    const [, loyalist, rebel] = room.players;
    if (!loyalist || !rebel) throw new Error('没有玩家');
    const before = loyalist.hand.length;
    loyalist.alive = false;

    await room.killPlayer(rebel, {
      to: rebel,
      from: loyalist,
      damage: 1,
      nature: DamageNature.Normal,
      chain: false,
    });

    expect(loyalist.hand).toHaveLength(before);
  });

  it('没有身份时不结算奖惩', async () => {
    const { room } = makeRoom(1, seats(2), 30);
    const [killer, victim] = room.players;
    if (!killer || !victim) throw new Error('没有玩家');
    const before = killer.hand.length;

    await room.killPlayer(victim, {
      to: victim,
      from: killer,
      damage: 1,
      nature: DamageNature.Normal,
      chain: false,
    });

    expect(killer.hand).toHaveLength(before);
  });
});

