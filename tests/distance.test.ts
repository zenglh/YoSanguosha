import { describe, expect, it } from 'vitest';
import { CardType, EquipSlot, Frequency, Phase, Player, Suit, defineSkill } from '../src/engine';
import type { TriggerSkill } from '../src/engine/event';
import { Room } from '../src/engine/room';
import { AiAgent } from '../src/ai/ai-agent';
import { recorder } from './helpers';

const makeRoom = (count: number) => {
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

/** 造一个只提供距离修正的技能 */
const horseSkill = (owner: Player, correct: (from: Player, to: Player) => number): TriggerSkill =>
  defineSkill({
    name: 'test-horse',
    events: [],
    frequency: Frequency.Compulsory,
    triggerable: () => [],
    distanceCorrect: (from, to) => (to === owner ? correct(from, to) : 0),
  });

describe('座位环形距离', () => {
  it('不同人数的环形取短', () => {
    const two = makeRoom(2);
    expect(at(two.players, 0).distanceTo(at(two.players, 1))).toBe(1);

    const five = makeRoom(5);
    expect(at(five.players, 0).distanceTo(at(five.players, 2))).toBe(2);
    expect(at(five.players, 0).distanceTo(at(five.players, 3))).toBe(2);

    const eight = makeRoom(8);
    expect(at(eight.players, 0).distanceTo(at(eight.players, 4))).toBe(4);
    expect(at(eight.players, 0).distanceTo(at(eight.players, 3))).toBe(3);
    expect(at(eight.players, 0).distanceTo(at(eight.players, 5))).toBe(3);
  });

  it('三人局首尾相邻（环形两方向取短）', () => {
    const { players } = makeRoom(3);
    expect(at(players, 0).distanceTo(at(players, 2))).toBe(1);
    expect(at(players, 2).distanceTo(at(players, 0))).toBe(1);
  });

  it('自己到自己为 0', () => {
    const { players } = makeRoom(4);
    expect(at(players, 1).distanceTo(at(players, 1))).toBe(0);
  });

  it('任一方死亡则短路为 0', () => {
    const { players } = makeRoom(4);
    at(players, 1).alive = false;
    expect(at(players, 0).distanceTo(at(players, 1))).toBe(0);
    expect(at(players, 1).distanceTo(at(players, 0))).toBe(0);
  });

  it('死亡角色不占步数（死者落在顺时针一侧）', () => {
    const { players } = makeRoom(4);
    // 0 与 2 之间隔着 1；把 1 打死，两者距离应为 1（绕另一侧）而不是 2
    at(players, 1).alive = false;
    expect(at(players, 0).distanceTo(at(players, 2))).toBe(1);
  });

  it('死亡角色不占步数（死者落在逆时针一侧，能区分周长算错）', () => {
    // 8 人局打死 5/6/7，只剩 0..4。
    // 0 到 4 沿顺时针要跨 4 步、存活周长 5 → 逆时针那侧只有 1 步。
    // 若周长误用 players.length(8)，逆时针会算成 4，取短得 4 而不是 1。
    const { players } = makeRoom(8);
    for (const seat of [5, 6, 7]) at(players, seat).alive = false;

    expect(at(players, 0).distanceTo(at(players, 4))).toBe(1);
    expect(at(players, 4).distanceTo(at(players, 0))).toBe(1);
  });

  it('下限钳到 1', () => {
    const { players } = makeRoom(3);
    const target = at(players, 1);
    players[0]!.skills.push(
      defineSkill({
        name: 'shrink',
        events: [],
        frequency: Frequency.Compulsory,
        triggerable: () => [],
        distanceCorrect: () => -5,
      }),
    );
    expect(at(players, 0).distanceTo(target)).toBe(1);
  });

  it('调用方的临时修正参与最后一档', () => {
    const { players } = makeRoom(5);
    const base = at(players, 0).distanceTo(at(players, 2));
    expect(base).toBe(2);
    expect(at(players, 0).distanceTo(at(players, 2), -1)).toBe(1);
    expect(at(players, 0).distanceTo(at(players, 2), 1)).toBe(3);
  });
});

describe('固定距离覆盖', () => {
  it('设定后直接返回该值', () => {
    const { players } = makeRoom(8);
    at(players, 0).setFixedDistance(at(players, 4), 1);
    expect(at(players, 0).distanceTo(at(players, 4))).toBe(1);
  });

  it('绕过技能修正', () => {
    const { players } = makeRoom(8);
    const owner = at(players, 0);
    const target = at(players, 4);
    const base = target.distanceTo(owner);

    // 这个技能对「owner → target」方向加 3；先确认它确实在起作用
    owner.skills.push(
      defineSkill({
        name: 'far',
        events: [],
        frequency: Frequency.Compulsory,
        triggerable: () => [],
        distanceCorrect: () => 3,
      }),
    );
    expect(owner.distanceTo(target)).toBe(base + 3);

    // 固定距离把它整个盖住
    owner.setFixedDistance(target, 1);
    expect(owner.distanceTo(target)).toBe(1);
  });

  it('绕过下限钳制', () => {
    const { players } = makeRoom(8);
    const owner = at(players, 0);
    const target = at(players, 4);
    // 固定距离直接返回，不走「小于 1 就钳到 1」那一档
    owner.setFixedDistance(target, 0);
    expect(owner.distanceTo(target)).toBe(0);
  });

  it('只影响设定的一方', () => {
    const { players } = makeRoom(8);
    at(players, 0).setFixedDistance(at(players, 4), 1);
    expect(at(players, 4).distanceTo(at(players, 0))).toBe(4);
  });

  it('传 -1 清除', () => {
    const { players } = makeRoom(8);
    at(players, 0).setFixedDistance(at(players, 4), 1);
    at(players, 0).setFixedDistance(at(players, 4), -1);
    expect(at(players, 0).distanceTo(at(players, 4))).toBe(4);
  });
});

describe('技能的距离修正有方向', () => {
  it('「他人到我 +1」只加在该方向', () => {
    const { players } = makeRoom(5);
    const owner = at(players, 0);
    const other = at(players, 2);
    const before = other.distanceTo(owner);

    owner.skills.push(horseSkill(owner, () => 1));

    expect(other.distanceTo(owner)).toBe(before + 1);
    // 只测一个方向测不出写反：反方向必须不变
    expect(owner.distanceTo(other)).toBe(before);
  });

  it('多个技能累加', () => {
    const { players } = makeRoom(8);
    const owner = at(players, 0);
    const other = at(players, 4);
    const before = other.distanceTo(owner);
    owner.skills.push(horseSkill(owner, () => 1));
    owner.skills.push(horseSkill(owner, () => 1));
    expect(other.distanceTo(owner)).toBe(before + 2);
  });

  it('房间级规则也能提供修正', () => {
    const { room, players } = makeRoom(5);
    const owner = at(players, 0);
    const other = at(players, 2);
    const before = other.distanceTo(owner);
    room.addRule(
      defineSkill({
        name: 'room-distance',
        events: [],
        frequency: Frequency.Compulsory,
        triggerable: () => [],
        distanceCorrect: (_from, to) => (to === owner ? 1 : 0),
      }),
    );
    expect(other.distanceTo(owner)).toBe(before + 1);
  });
});

describe('攻击范围', () => {
  const equipWeapon = (room: Room, player: Player, objectName: string) => {
    const card = room.createCard(objectName, Suit.Spade, 5, CardType.Equip);
    player.equips.set(EquipSlot.Weapon, card);
  };

  it('无武器为 1', () => {
    const { players } = makeRoom(2);
    expect(at(players, 0).attackRange()).toBe(1);
  });

  it('武器范围低于 1 时仍取 1', () => {
    const { room, players } = makeRoom(2);
    equipWeapon(room, at(players, 0), 'Crossbow');
    expect(at(players, 0).attackRange()).toBe(1);
  });

  it('按武器的实际范围', () => {
    const { room, players } = makeRoom(2);
    equipWeapon(room, at(players, 0), 'KylinBow');
    expect(at(players, 0).attackRange()).toBe(5);
  });

  it('装备元数据表里查不到时不提供加成', () => {
    const { room, players } = makeRoom(2);
    equipWeapon(room, at(players, 0), 'NotAWeapon');
    expect(at(players, 0).attackRange()).toBe(1);
  });

  it('技能的额外值累加', () => {
    const { room, players } = makeRoom(2);
    const self = at(players, 0);
    equipWeapon(room, self, 'Spear');
    self.skills.push(
      defineSkill({
        name: 'extra-range',
        events: [],
        frequency: Frequency.Compulsory,
        triggerable: () => [],
        attackRangeExtra: () => 1,
      }),
    );
    expect(self.attackRange()).toBe(4);
  });

  it('技能的固定值整体覆盖', () => {
    const { room, players } = makeRoom(2);
    const self = at(players, 0);
    equipWeapon(room, self, 'KylinBow');
    self.skills.push(
      defineSkill({
        name: 'fixed-range',
        events: [],
        frequency: Frequency.Compulsory,
        triggerable: () => [],
        attackRangeFixed: () => 2,
      }),
    );
    expect(self.attackRange()).toBe(2);
  });

  it('技能把范围压到负值时钳为 0', () => {
    const { players } = makeRoom(2);
    const self = at(players, 0);
    self.skills.push(
      defineSkill({
        name: 'shrink-range',
        events: [],
        frequency: Frequency.Compulsory,
        triggerable: () => [],
        attackRangeExtra: () => -5,
      }),
    );
    expect(self.attackRange()).toBe(0);
  });

  it('includeWeapon 为假时不算武器', () => {
    const { room, players } = makeRoom(2);
    equipWeapon(room, at(players, 0), 'KylinBow');
    expect(at(players, 0).attackRange(false)).toBe(1);
  });
});

describe('攻击范围内判定', () => {
  it('在范围内 / 超出 / 已死亡', () => {
    const { players } = makeRoom(5);
    const self = at(players, 0);
    const near = at(players, 1);
    const far = at(players, 2);

    expect(near.alive && far.alive).toBe(true);
    expect(self.inMyAttackRange(near)).toBe(true);
    expect(self.inMyAttackRange(far)).toBe(false);

    near.alive = false;
    expect(self.inMyAttackRange(near)).toBe(false);
  });
});

describe('能否使用【杀】', () => {
  const playPhase = (player: Player) => {
    player.phase = Phase.Play;
  };

  it('正常可杀', () => {
    const { players } = makeRoom(5);
    const self = at(players, 0);
    playPhase(self);
    expect(self.canSlash(at(players, 1))).toBe(true);
  });

  it('目标是自己 / 已死亡 / 超出范围', () => {
    const { players } = makeRoom(5);
    const self = at(players, 0);
    playPhase(self);

    expect(self.canSlash(self)).toBe(false);
    expect(self.canSlash(at(players, 1))).toBe(true);
    expect(self.canSlash(at(players, 2))).toBe(false); // 距离 2，范围 1

    const far = at(players, 2);
    far.alive = false;
    expect(self.canSlash(far)).toBe(false);
  });

  it('次数限制：默认 1，用尽后不可再杀', () => {
    const { players } = makeRoom(5);
    const self = at(players, 0);
    const target = at(players, 1);
    playPhase(self);

    expect(self.canSlash(target)).toBe(true);
    self.addHistory('slash');
    expect(self.canSlash(target)).toBe(false);

    // 用【闪】不影响【杀】的计数
    self.addHistory('jink');
    expect(self.slashCount()).toBe(1);
    expect(self.usedTimes('jink')).toBe(1);

    // 换个人不受影响（用相邻的 3 号，距离 1）
    playPhase(at(players, 2));
    expect(at(players, 2).canSlash(at(players, 3))).toBe(true);
  });

  it('次数上限可被技能提高', () => {
    const { players } = makeRoom(5);
    const self = at(players, 0);
    playPhase(self);
    self.skills.push(
      defineSkill({
        name: 'more-slash',
        events: [],
        frequency: Frequency.Compulsory,
        triggerable: () => [],
        slashLimitExtra: () => 1,
      }),
    );

    self.addHistory('slash');
    expect(self.canSlash(at(players, 1))).toBe(true);
    self.addHistory('slash');
    expect(self.canSlash(at(players, 1))).toBe(false);
  });

  it('「禁止指定目标」恒为未禁止（桩）', () => {
    const { room, players } = makeRoom(5);
    expect(room.isProhibited(at(players, 0), at(players, 1))).toBe(false);
  });

  it('被禁止指定时不可杀——canSlash 确实读了那一道', () => {
    const { room, players } = makeRoom(5);
    const self = at(players, 0);
    playPhase(self);
    expect(self.canSlash(at(players, 1))).toBe(true);

    // 桩恒为 false，暂时把判据换掉，验证 canSlash 的那一条分支是通的
    room.isProhibited = () => true;
    expect(self.canSlash(at(players, 1))).toBe(false);
  });

  it('判定不改状态', () => {
    const { players } = makeRoom(5);
    const self = at(players, 0);
    playPhase(self);
    const before = { history: [...self.history], hand: self.hand.length };
    self.canSlash(at(players, 1));
    expect([...self.history]).toEqual(before.history);
    expect(self.hand.length).toBe(before.hand);
  });
});
