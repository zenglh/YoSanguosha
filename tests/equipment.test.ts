import { describe, expect, it } from 'vitest';
import { CARD_TABLE, EQUIP_TABLE, EquipSlot, equipOf, weaponRangeOf } from '../src/engine';

describe('装备元数据表', () => {
  it('每个键都能在牌表里找到同名的 objectName', () => {
    const known = new Set(CARD_TABLE.map((card) => card.objectName));
    for (const entry of EQUIP_TABLE) {
      expect(known.has(entry.objectName)).toBe(true);
    }
  });

  it('覆盖全部 17 个装备牌型，无重复', () => {
    expect(EQUIP_TABLE).toHaveLength(17);
    expect(new Set(EQUIP_TABLE.map((e) => e.objectName)).size).toBe(17);
  });

  it('槽位分布：9 武器 / 2 防具 / 6 坐骑', () => {
    const counts = new Map<string, number>();
    for (const entry of EQUIP_TABLE) {
      counts.set(entry.slot, (counts.get(entry.slot) ?? 0) + 1);
    }
    expect(Object.fromEntries(counts)).toEqual({
      weapon: 9,
      armor: 2,
      defensiveHorse: 3,
      offensiveHorse: 3,
    });
  });

  it('牌表里的装备牌都能在元数据表里查到', () => {
    const equips = new Set(EQUIP_TABLE.map((e) => e.objectName));
    const inDeck = [...new Set(CARD_TABLE.filter((c) => c.type === 'equip').map((c) => c.objectName))];
    expect(inDeck.filter((name) => !equips.has(name))).toEqual([]);
  });
});

describe('武器的攻击范围', () => {
  const RANGES: Record<string, number> = {
    Crossbow: 1,
    DoubleSword: 2,
    QinggangSword: 2,
    IceSword: 2,
    Spear: 3,
    Axe: 3,
    Blade: 3,
    Halberd: 4,
    KylinBow: 5,
  };

  it('逐条与参照仓库的构造参数一致', () => {
    for (const [objectName, range] of Object.entries(RANGES)) {
      expect(weaponRangeOf(objectName)).toBe(range);
    }
  });

  it('每把武器都带范围，且范围是正整数', () => {
    const weapons = EQUIP_TABLE.filter((e) => e.slot === EquipSlot.Weapon);
    expect(weapons).toHaveLength(Object.keys(RANGES).length);
    for (const weapon of weapons) {
      expect(Number.isInteger(weapon.range)).toBe(true);
      expect(weapon.range!).toBeGreaterThanOrEqual(1);
    }
  });

  it('防具与坐骑没有范围', () => {
    for (const entry of EQUIP_TABLE) {
      if (entry.slot !== EquipSlot.Weapon) expect(entry.range).toBeUndefined();
    }
  });
});

describe('坐骑的槽位（方向由槽位决定）', () => {
  it('+1 马是防御槽，-1 马是进攻槽', () => {
    for (const name of ['JueYing', 'DiLu', 'ZhuaHuangFeiDian']) {
      expect(equipOf(name)?.slot).toBe(EquipSlot.DefensiveHorse);
    }
    for (const name of ['ChiTu', 'DaYuan', 'ZiXing']) {
      expect(equipOf(name)?.slot).toBe(EquipSlot.OffensiveHorse);
    }
  });

  it('查不到时返回 undefined', () => {
    expect(equipOf('slash')).toBeUndefined();
    expect(equipOf('Nonexistent')).toBeUndefined();
    expect(weaponRangeOf('EightDiagram')).toBeUndefined();
  });
});
