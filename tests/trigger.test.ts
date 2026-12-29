import { describe, expect, it } from 'vitest';
import { Event, defineSkill } from '../src/engine/event';
import { Frequency } from '../src/engine/types';
import { makeRoom } from './helpers';

interface SkillSpec {
  name: string;
  priority?: number;
  compulsory?: boolean;
  /** 非锁定技的 cost 返回值，默认 true */
  cost?: boolean;
  /** effect 是否返回 true（打断） */
  interrupt?: boolean;
}

/** 挂一组技能到玩家身上，触发 TurnEnd，返回调用顺序与是否被打断 */
async function fire(specs: SkillSpec[]): Promise<{ order: string[]; broken: boolean }> {
  const { room } = makeRoom(1, ['甲'], 0);
  const player = room.players[0];
  if (!player) throw new Error('没有玩家');

  const order: string[] = [];
  for (const spec of specs) {
    player.addSkill(
      defineSkill({
        name: spec.name,
        events: [Event.TurnEnd],
        frequency: spec.compulsory ? Frequency.Compulsory : Frequency.NotFrequent,
        ...(spec.priority === undefined ? {} : { priority: spec.priority }),
        triggerable: () => [player],
        ...(spec.compulsory
          ? {}
          : {
              cost: async () => {
                order.push(`cost:${spec.name}`);
                return spec.cost ?? true;
              },
            }),
        effect: async () => {
          order.push(`effect:${spec.name}`);
          return spec.interrupt ?? false;
        },
      }),
    );
  }

  const broken = await room.trigger(Event.TurnEnd, undefined, player);
  return { order, broken };
}

describe('触发总线', () => {
  it('按优先级降序触发，未声明的按默认 3', async () => {
    const { order } = await fire([
      { name: 'low', priority: 1 },
      { name: 'default' },
      { name: 'high', priority: 5 },
    ]);
    expect(order).toEqual([
      'cost:high',
      'effect:high',
      'cost:default',
      'effect:default',
      'cost:low',
      'effect:low',
    ]);
  });

  it('同优先级保持注册顺序', async () => {
    const { order } = await fire([{ name: 'a' }, { name: 'b' }, { name: 'c' }]);
    expect(order).toEqual(['cost:a', 'effect:a', 'cost:b', 'effect:b', 'cost:c', 'effect:c']);
  });

  it('锁定技不问直接生效', async () => {
    const { order } = await fire([{ name: 'compulsory', compulsory: true }]);
    expect(order).toEqual(['effect:compulsory']);
  });

  it('cost 返回 false 时 effect 不执行', async () => {
    const { order } = await fire([{ name: 'declined', cost: false }]);
    expect(order).toEqual(['cost:declined']);
  });

  it('effect 返回 true 时打断后续技能', async () => {
    const { order, broken } = await fire([
      { name: 'first', priority: 5, interrupt: true },
      { name: 'second', priority: 1 },
    ]);
    expect(broken).toBe(true);
    expect(order).toEqual(['cost:first', 'effect:first']);
  });

  it('未被任何技能登记的事件不触发任何东西', async () => {
    const { room } = makeRoom(1, ['甲'], 0);
    const player = room.players[0];
    if (!player) throw new Error('没有玩家');
    expect(await room.trigger(Event.PhaseEnd, undefined, player)).toBe(false);
  });

  it('房间级规则不向任何人询问，直接生效', async () => {
    const { room } = makeRoom(1, ['甲', '乙'], 0);
    const calls: string[] = [];
    room.addRule(
      defineSkill({
        name: 'rule',
        events: [Event.TurnEnd],
        frequency: Frequency.Compulsory,
        triggerable: () => [undefined],
        effect: async () => {
          calls.push('rule');
          return false;
        },
      }),
    );
    await room.trigger(Event.TurnEnd, undefined, room.players[0]);
    expect(calls).toEqual(['rule']);
  });

  it('triggerable 返回空数组时技能不参与', async () => {
    const { room } = makeRoom(1, ['甲'], 0);
    const player = room.players[0];
    if (!player) throw new Error('没有玩家');
    let called = false;
    player.addSkill(
      defineSkill({
        name: 'silent',
        events: [Event.TurnEnd],
        frequency: Frequency.Compulsory,
        triggerable: () => [],
        effect: async () => {
          called = true;
          return false;
        },
      }),
    );
    await room.trigger(Event.TurnEnd, undefined, player);
    expect(called).toBe(false);
  });

  it('事件栈在触发结束后必须清空（异常路径也一样）', async () => {
    const { room } = makeRoom(1, ['甲'], 0);
    const player = room.players[0];
    if (!player) throw new Error('没有玩家');
    player.addSkill(
      defineSkill({
        name: 'boom',
        events: [Event.TurnEnd],
        frequency: Frequency.Compulsory,
        triggerable: () => [player],
        effect: async () => {
          throw new Error('技能炸了');
        },
      }),
    );
    await expect(room.trigger(Event.TurnEnd, undefined, player)).rejects.toThrow('技能炸了');
    expect(room.eventStack).toHaveLength(0);
  });
});
