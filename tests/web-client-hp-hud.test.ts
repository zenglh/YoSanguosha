import { describe, expect, it } from 'vitest';
import { describeHp } from '../src/web/client/hp-hud';

/** phase49 M2：气血 HUD 纯模型。输入只读权威 hp/maxHp/alive/dying/buqu；无 DOM、无计时。 */
const base = { hp: 4, maxHp: 4, alive: true, dying: false, buqu: [] as readonly unknown[] };
const on = (s: string) => s === 'on';

describe('phase49 M2 · describeHp 气血 HUD', () => {
  it('满血 3/3、2/2 全亮；普通 4人 3/4 三亮一暗；5上限主公 4/5 四亮一暗', () => {
    const full3 = describeHp({ ...base, hp: 3, maxHp: 3 });
    expect(full3.slots).toEqual(['on', 'on', 'on']);
    expect(full3).toMatchObject({ lit: 3, state: 'normal', stateClass: '', text: '3/3', ariaValueNow: 3, ariaValueMax: 3, ariaValueMin: 0, ariaValueText: '当前体力 3，上限 3', hasBuqu: false });
    expect(describeHp({ ...base, hp: 2, maxHp: 2 }).slots).toEqual(['on', 'on']);
    const c = describeHp({ ...base, hp: 3, maxHp: 4 });
    expect(c.slots).toEqual(['on', 'on', 'on', 'off']);
    expect(c).toMatchObject({ lit: 3, state: 'normal', text: '3/4', ariaValueText: '当前体力 3，上限 4' });
    const lord = describeHp({ ...base, hp: 4, maxHp: 5 });
    expect(lord.slots).toEqual(['on', 'on', 'on', 'on', 'off']);
    expect(lord.text).toBe('4/5');
    expect(lord.ariaValueMax).toBe(5);
    expect(lord.ariaValueNow).toBe(4);
  });

  it('司马懿 2/3 两亮一暗；孙尚香 1/3 危血：一槽亮、其余空、is-danger 且深朱字；1/2 不算 danger', () => {
    const sima = describeHp({ ...base, hp: 2, maxHp: 3 });
    expect(sima.slots).toEqual(['on', 'on', 'off']);
    expect(sima).toMatchObject({ lit: 2, state: 'normal', stateClass: '', text: '2/3' });
    const danger = describeHp({ ...base, hp: 1, maxHp: 3 });
    expect(danger.slots).toEqual(['on', 'off', 'off']);
    expect(danger).toMatchObject({ lit: 1, state: 'danger', stateClass: 'is-danger', text: '1/3', ariaValueNow: 1, ariaValueMax: 3, ariaValueText: '当前体力 1，上限 3，体力告急' });
    const two = describeHp({ ...base, hp: 1, maxHp: 2 });
    expect(two).toMatchObject({ state: 'normal', stateClass: '', slots: ['on', 'off'], ariaValueText: '当前体力 1，上限 2' });
    const fourDanger = describeHp({ ...base, hp: 1, maxHp: 4 });
    expect(fourDanger.state).toBe('danger');
    expect(fourDanger.slots).toEqual(['on', 'off', 'off', 'off']);
  });

  it('0 与负血濒死：全空、不生成负槽、保留真实有符号数字与 ARIA 中文；死亡优先于 dying', () => {
    const zero = describeHp({ ...base, hp: 0, maxHp: 3, dying: true });
    expect(zero.slots).toEqual(['off', 'off', 'off']);
    expect(zero).toMatchObject({ lit: 0, state: 'dying', stateClass: 'is-dying', text: '0/3', ariaValueNow: 0, ariaValueMax: 3, ariaValueText: '当前体力 0，上限 3，濒死' });
    const neg = describeHp({ ...base, hp: -1, maxHp: 3, dying: true });
    expect(neg.slots).toEqual(['off', 'off', 'off']);
    expect(neg).toMatchObject({ lit: 0, state: 'dying', text: '-1/3', ariaValueText: '当前体力 -1，上限 3，濒死' });
    const neg3 = describeHp({ ...base, hp: -3, maxHp: 5, dying: false });
    expect(neg3).toMatchObject({ state: 'dying', text: '-3/5', ariaValueNow: 0, slots: ['off', 'off', 'off', 'off', 'off'] });
    const dead = describeHp({ ...base, hp: 0, maxHp: 4, alive: false, dying: true });
    expect(dead).toMatchObject({ state: 'dead', stateClass: 'is-dead', lit: 0, text: '0/4', ariaValueNow: 0, ariaValueText: '已阵亡，体力 0，上限 4' });
    expect(dead.slots).toEqual(['off', 'off', 'off', 'off']);
    const deadNeg = describeHp({ ...base, hp: -2, maxHp: 4, alive: false, dying: false, buqu: [1, 2] });
    expect(deadNeg).toMatchObject({ state: 'dead', stateClass: 'is-dead', text: '-2/4', ariaValueText: '已阵亡，体力 -2，上限 4' });
    expect(deadNeg.slots.every((s) => s === 'off')).toBe(true);
    expect(deadNeg.hasBuqu).toBe(false);
  });

  it('不屈：活着、未濒死、hp<=0 且有不屈牌 → is-buqu 全暗中性墨灰，不套 danger/dying；有牌但 hp>0 仍普通并标 hasBuqu', () => {
    const bq = describeHp({ ...base, hp: 0, maxHp: 4, buqu: ['club9', 'spade4'] });
    expect(bq).toMatchObject({ state: 'buqu', stateClass: 'is-buqu', lit: 0, text: '0/4', ariaValueNow: 0, ariaValueMax: 4, ariaValueText: '当前体力 0，上限 4，不屈中，不屈牌 2 张', hasBuqu: true });
    expect(bq.slots).toEqual(['off', 'off', 'off', 'off']);
    const negBq = describeHp({ ...base, hp: -1, maxHp: 4, buqu: ['heart2'] });
    expect(negBq).toMatchObject({ state: 'buqu', stateClass: 'is-buqu', text: '-1/4', ariaValueText: '当前体力 -1，上限 4，不屈中，不屈牌 1 张' });
    const savedDying = describeHp({ ...base, hp: 0, maxHp: 4, dying: true, buqu: ['club9'] });
    expect(savedDying).toMatchObject({ state: 'dying', stateClass: 'is-dying' });
    const alivePos = describeHp({ ...base, hp: 2, maxHp: 4, buqu: ['club9'] });
    expect(alivePos).toMatchObject({ state: 'normal', stateClass: '', lit: 2, hasBuqu: true, slots: ['on', 'on', 'off', 'off'], ariaValueText: '当前体力 2，上限 4' });
    const deadBq = describeHp({ ...base, hp: -1, maxHp: 4, alive: false, buqu: ['club9'] });
    expect(deadBq).toMatchObject({ state: 'dead', stateClass: 'is-dead', hasBuqu: false });
  });

  it('maxHp 每帧可重建：若愚等 4→5 加槽并保持当前亮格；上限缩小、hp 超上限只截断亮格但保留真实数字与 ARIA 说明', () => {
    const before = describeHp({ ...base, hp: 4, maxHp: 4 });
    const after = describeHp({ ...base, hp: 4, maxHp: 5 });
    expect(before.slots).toHaveLength(4);
    expect(after.slots).toEqual(['on', 'on', 'on', 'on', 'off']);
    expect(after.lit).toBe(4);
    expect(describeHp({ ...base, hp: 4, maxHp: 3 })).toMatchObject({ lit: 3, state: 'normal', slots: ['on', 'on', 'on'], text: '4/3', ariaValueNow: 3, ariaValueMax: 3, ariaValueText: '当前体力 4，上限 3，超过上限仅亮至上限' });
    expect(describeHp({ ...base, hp: 7, maxHp: 5, buqu: ['x'] })).toMatchObject({ slots: ['on', 'on', 'on', 'on', 'on'], lit: 5, hasBuqu: true, text: '7/5', ariaValueText: '当前体力 7，上限 5，超过上限仅亮至上限' });
    expect(describeHp({ ...base, hp: 1, maxHp: 3, buqu: ['x'] })).toMatchObject({ state: 'danger', slots: ['on', 'off', 'off'], hasBuqu: true });
  });

  it('非法/小数输入归一，不产生负长度/NaN；maxHp=0 安全空槽', () => {
    for (const bad of [NaN, Infinity, -Infinity]) {
      const m = describeHp({ ...base, hp: bad, maxHp: bad, dying: false });
      expect(m.slots).toEqual([]);
      expect(m.text).toBe('0/0');
      expect(m.lit).toBe(0);
      expect(Number.isFinite(m.ariaValueNow)).toBe(true);
      expect(m.ariaValueText).not.toMatch(/NaN|undefined|Infinity/);
    }
    expect(describeHp({ ...base, hp: 3.9, maxHp: 4.8 }).slots).toEqual(['on', 'on', 'on', 'off']);
    expect(describeHp({ ...base, hp: -2.9, maxHp: 3.8, dying: true })).toMatchObject({ slots: ['on', 'on', 'on'].map(() => 'off'), text: '-2/3', lit: 0 });
    expect(describeHp({ ...base, hp: 2, maxHp: -2 }).slots).toEqual([]);
    expect(describeHp({ ...base, hp: NaN, maxHp: 3 }).state).toBe('dying');
    for (const m of [describeHp(base), describeHp({ ...base, hp: 1, maxHp: 3 }), describeHp({ ...base, hp: -1, maxHp: 3, dying: true }), describeHp({ ...base, hp: 0, buqu: [1] })]) {
      expect(m.slots.every((s) => s === 'on' || s === 'off')).toBe(true);
      expect(m.slots.length).toBe(m.ariaValueMax);
      expect(m.slots.filter(on).length).toBe(m.lit);
      expect(m.ariaValueNow).toBeGreaterThanOrEqual(0);
      expect(m.ariaValueNow).toBeLessThanOrEqual(m.ariaValueMax);
    }
  });
});
