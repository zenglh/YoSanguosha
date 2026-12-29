import rawEquips from '../data/equips.json';
import type { EquipSlot } from './types';

/**
 * 装备元数据：按牌的 `objectName` 给出槽位，武器再给攻击范围。
 *
 * 数据本体在 `src/data/equips.json`（手写权威数据，入 git）。为什么不并进
 * `cards.json`：那张表的字段口径在 phase01 已钉死为六项，且这 17 条只跟装备有关，
 * 单独一张表 join 点只有一个（phase14 的装备安装/替换也要用它）。
 *
 * 攻击范围的来源是参照仓库各武器的 `Weapon(suit, number, range)` 构造参数
 * （`src/package/standard-equips.cpp` 与 `src/package/strategic-advantage.cpp`）。
 */
export interface EquipEntry {
  readonly objectName: string;
  readonly slot: EquipSlot;
  /** 武器的攻击范围；非武器不设此字段 */
  readonly range?: number;
}

/**
 * JSON import 推断出的字段是宽化的 `string`，这里的断言把 `slot` 收窄成枚举。
 * 内容正确性由 `tests/equipment.test.ts` 兜底（每个键都能在牌表里找到、范围逐条对表）。
 */
export const EQUIP_TABLE: readonly EquipEntry[] = rawEquips as EquipEntry[];

const byObjectName = new Map(EQUIP_TABLE.map((entry) => [entry.objectName, entry]));

/** 按 `objectName` 查装备元数据。不是装备、或不在表里，返回 undefined。 */
export function equipOf(objectName: string): EquipEntry | undefined {
  return byObjectName.get(objectName);
}

/** 武器的攻击范围。不是武器、或不在表里，返回 undefined。 */
export function weaponRangeOf(objectName: string): number | undefined {
  return byObjectName.get(objectName)?.range;
}
