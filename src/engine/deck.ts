import rawCards from '../data/cards.json';
import type { Room } from './room';
import type { Card, CardType, Suit } from './types';

/**
 * 牌表的一项。比 `Card` 多出 `name`/`desc`（界面用），少掉 `id`（具现化时才分配）。
 * 数据本体在 `src/data/cards.json`——手写的权威数据，入 git；字段口径与来源见
 * `openspec/changes/archive/2026-10-14-phase01-add-standard-108-deck/card-fields.md`。
 */
export interface CardEntry {
  readonly objectName: string;
  readonly name: string;
  readonly suit: Suit;
  readonly number: number;
  readonly type: CardType;
  /** 界面可直接显示的完整描述；所有牌型（含六匹坐骑）都有非空描述 */
  readonly desc: string;
}

/**
 * 官方标准版 108 张。
 *
 * JSON import 推断出的字段是宽化的 `string`，这里的断言把 `suit`/`type` 收窄成
 * 联合类型；内容正确性由牌表测试兜底（组成 53/36/19、花色各 27、排除项不在表内）。
 */
export const CARD_TABLE: readonly CardEntry[] = rawCards as CardEntry[];

/**
 * 具现化整副牌并洗好。每张实例经 `room.createCard` 拿一个全牌堆唯一 id。
 *
 * `limit` 只给测试用（造一副短牌堆验摸空与洗回），生产调用不传。越界即抛错——
 * 静默截断会让写错的测试拿到近整副牌堆却仍然通过。
 */
export function buildStandardDeck(room: Room, limit: number = CARD_TABLE.length): Card[] {
  if (!Number.isInteger(limit) || limit < 0 || limit > CARD_TABLE.length) {
    throw new Error(
      `buildStandardDeck: limit 须为 0..${CARD_TABLE.length} 的整数，实得 ${limit}`,
    );
  }
  const cards = CARD_TABLE.slice(0, limit).map((entry) =>
    room.createCard(entry.objectName, entry.suit, entry.number, entry.type),
  );
  return room.rng.shuffle(cards);
}
