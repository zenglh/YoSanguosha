import type { Card, Suit } from './types';
import { Color, Suit as S, colorOf } from './types';

/**
 * 虚拟牌的纯函数。形状照参照仓库 `src/core/card.cpp`，但因为本项目的 `Card` 是
 * **不可变记录**（字段 `readonly`），构造类函数一律返回新对象。
 *
 * **偏离**：参照仓库有就地可变的 `addSubcard` / `addSubcards`（`card.cpp:791-808`），
 * 本项目**不提供**——子牌集合在构造时定下，唯一构造入口是 `Room.createVirtualCard`。
 * 就地追加会让 `suit`/`number` 的聚合结果与子牌集合脱节（那两个字段是构造时算好的数据，
 * 不是虚函数）。登记约束由 `collectSubcards` 承担。
 */

/** 虚拟牌的判据：`id < 0`（照 `card.cpp:440-442`） */
export function isVirtualCard(card: Card): boolean {
  return card.id < 0;
}

/** 虚拟牌的子牌实体 id；实体牌返回自身 id（长度恒为 1） */
export function getSubcards(card: Card): readonly number[] {
  return card.subcards ?? [card.id];
}

/**
 * 实体身份：虚拟牌取第一张子牌（无子牌返回 -1），实体牌返回自身 id。
 * 照 `card.cpp:82-91`。
 */
export function getEffectiveId(card: Card): number {
  if (!isVirtualCard(card)) return card.id;
  return card.subcards?.[0] ?? -1;
}

/**
 * 把「实体牌 id 或牌对象」展平成实体 id 列表。
 *
 * 照 `card.cpp:791-804` 的两条约束：传入虚拟牌时**展开成其实体子牌**；
 * 传入非实体标识（负 id）时**报错**。
 *
 * 偏离：参照仓库是 `qWarning` 之后静默忽略，本项目抛错——与「引擎拒绝非法输入
 * 直接抛错」的既有约定一致（见 `docs/decisions/20261012-目标合法性放引擎校验.md`）。
 */
export function collectSubcards(inputs: readonly (number | Card)[]): number[] {
  const ids: number[] = [];
  for (const input of inputs) {
    if (typeof input === 'number') {
      if (input < 0) throw new Error(`子牌必须是实体牌 id，收到 ${input}`);
      ids.push(input);
    } else if (isVirtualCard(input)) {
      ids.push(...getSubcards(input));
    } else {
      ids.push(input.id);
    }
  }
  return ids;
}

/**
 * 虚拟牌的花色：无子牌为无花色；单张为其实体花色；多张同色为「无花色但定色」；
 * 多张异色为无花色。照 `card.cpp:127-149`。
 *
 * 偏离：参照仓库在多张**全无花色**的子牌时会返回 `NoSuitBlack`（`color == Colorless`
 * 落到 `(color == Red) ? NoSuitRed : NoSuitBlack` 的 else 分支，是它的 bug）。
 * 本项目返回 `NoSuit`——「定色」的前提是有色可定。
 */
export function aggregateSuit(subs: readonly Card[]): Suit {
  const first = subs[0];
  if (first === undefined) return S.NoSuit;
  if (subs.length === 1) return first.suit;

  let color: Color | undefined;
  for (const sub of subs) {
    const subColor = colorOf(sub.suit);
    if (color === undefined) color = subColor;
    else if (color !== subColor) return S.NoSuit;
  }
  if (color === Color.Red) return S.NoSuitRed;
  if (color === Color.Black) return S.NoSuitBlack;
  return S.NoSuit;
}

/** 虚拟牌的点数：子牌点数之和。照 `card.cpp:93-108`。无子牌为 0。 */
export function aggregateNumber(subs: readonly Card[]): number {
  let sum = 0;
  for (const sub of subs) sum += sub.number;
  return sum;
}
