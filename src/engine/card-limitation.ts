import { expPatternOf } from './exp-pattern';
import type { ExpPattern } from './exp-pattern';

/**
 * 一条禁限规则：在某种处理方式下，符合该表达式的牌被禁止处理。
 *
 * 形状照参照仓库的 `card_limitation`（`src/core/player.h:382`）——那边存的是表达式字符串，
 * 尾部加 `$1` / `$0` 区分「本回合」与「永久」。本项目把这个区分做成一个显式布尔字段，
 * 不往表达式里塞后缀。
 */
export interface CardLimitationRule {
  readonly pattern: ExpPattern;
  /** true = 本回合有效（回合末清）；false = 永久（要显式清） */
  readonly singleTurn: boolean;
}

/**
 * 编译一条禁限规则。**表达式在这里就解析**，写错立刻抛错——
 * 与「查询时才炸」相比，错误在登记点被抓住，排查成本差一个数量级。
 */
export function compileLimitation(source: string, singleTurn: boolean): CardLimitationRule {
  return { pattern: expPatternOf(source), singleTurn };
}

/** 这张牌是否命中这批规则里的任意一条 */
export function matchesLimitation(rules: readonly CardLimitationRule[], card: Parameters<ExpPattern['match']>[0]): boolean {
  return rules.some((rule) => rule.pattern.match(card));
}
