import { getSubcards, isVirtualCard } from './card';
import { Event } from './event';
import type { Player } from './player';
import { Notify } from './presenter';
import type { Room } from './room';
import { MoveReason, Place } from './types';
import type { Card, CardsMoveOneTimeStruct, CardsMoveStruct } from './types';

/**
 * 移动变换层：把一个移动请求按来源拆开、按目标合并、再按实际差异拆回来。
 * 形状照参照仓库 `src/server/room.cpp` 的 `_breakDownCardMoves` / `_mergeMoves` /
 * `_separateMoves`（`:4107-4131` / `:3885-3925` / `:3927-3990`）。
 *
 * **偏离**：参照仓库这三处用 `QMap` + 排序组织，输出的移动顺序是**座位行动序**；
 * 本项目按**首次出现序**输出。触发次数相同，顺序可能不同。
 *
 * **偏离**：参照仓库的分类器 `operator<` 是 OR / AND 串联的坏比较器（不是严格弱序），
 * `QMap` 的实际分组比 `operator==` 更细。本项目按 `operator==` 的字段拼规范字符串键，
 * 不复刻这个 bug。
 */

const noPlayer = -1;

const playerKey = (player: Player | undefined): number => player?.id ?? noPlayer;

/**
 * 合并键：**只看 4 项**（照 `room.h:452-455` 的 `_MoveMergeClassifier::operator==`）。
 * `fromPlace` 不入键，所以同一来源、不同区域的牌会并成一条，逐牌来源记在 `fromPlaces[]`。
 */
function mergeKey(move: CardsMoveStruct): string {
  return [playerKey(move.from), playerKey(move.to), move.toPlace, move.toPileName ?? ''].join('|');
}

/**
 * 拆分键：来源、目标、来源区域、目标区域、两个牌区名、原因（5 个子字段）与是否清空手牌。
 *
 * 参照仓库的 `_MoveSeparateClassifier`（`room.h:481-485`）里还有 `open`（可见性），
 * 本项目不做隐藏信息面，该字段恒为同一个值、对分组没有任何区分度，故略去。
 */
function splitKey(move: CardsMoveStruct, isLastHandcard: boolean): string {
  const { reason } = move;
  return [
    playerKey(move.from),
    playerKey(move.to),
    move.fromPlace ?? Place.Unknown,
    move.toPlace,
    move.fromPileName ?? '',
    move.toPileName ?? '',
    reason.reason,
    reason.playerId ?? '',
    reason.targetId ?? '',
    reason.skillName ?? '',
    reason.eventName ?? '',
    isLastHandcard ? '1' : '0',
  ].join('|');
}

/** 取第 i 张牌的来源区域；并行数组缺项时保守取「未知」 */
export function fromPlaceAt(move: CardsMoveOneTimeStruct, index: number): Place {
  return move.fromPlaces[index] ?? Place.Unknown;
}

/** 取第 i 张牌的来源牌区名 */
export function fromPileAt(move: CardsMoveOneTimeStruct, index: number): string {
  return move.fromPileNames[index] ?? '';
}

/**
 * 遍历一次移动里的每张牌。以 `cardIds` 的长度为上界——并行数组长度不齐时多余的项
 * 被忽略（保守退化，不崩）。
 */
export function forEachCard(
  move: CardsMoveOneTimeStruct,
  fn: (cardId: number, index: number) => void,
): void {
  for (let i = 0; i < move.cardIds.length; i++) {
    const id = move.cardIds[i];
    if (id === undefined) continue;
    fn(id, i);
  }
}

/**
 * 从一次移动里摘掉一张牌。三个并行数组必须同步删——技能改写一律用这个，
 * 不要手写三处 `splice`。
 */
export function spliceCard(move: CardsMoveOneTimeStruct, index: number): void {
  if (index < 0 || index >= move.cardIds.length) return;
  move.cardIds.splice(index, 1);
  move.fromPlaces.splice(index, 1);
  move.fromPileNames.splice(index, 1);
}

/**
 * 按来源把移动请求拆成一组「来源唯一」的请求。
 *
 * 调用方常不填 `from` / `fromPlace`（例如摸牌只知道目标），这里用位置记录
 * （`Room.getCardOwner` / `getCardPlace`）补出来——照 `_fillMoveInfo`（`room.cpp:3839-3857`）。
 *
 * 来源与目标完全相同的空移动被丢掉（照 `room.cpp:4123-4125`）。
 */
export function breakDownCardMoves(
  room: Room,
  moves: readonly CardsMoveStruct[],
): CardsMoveStruct[] {
  const out: CardsMoveStruct[] = [];

  for (const move of moves) {
    // 分组表必须在每个输入请求内部重建——否则「来源相同、目标不同」的两个请求会被并成
    // 一组，后者的 to/toPlace/reason 被静默丢掉（照 `_breakDownCardMoves`，`room.cpp:4107-4125`）
    const index = new Map<string, CardsMoveStruct>();

    for (const id of move.cardIds) {
      const from = move.from ?? room.getCardOwner(id);
      // 来源区域以**位置记录为准**（照 `_fillMoveInfo`，`room.cpp:3843` 无条件覆盖）；
      // 只有查不到记录时才用调用方给的值
      const mapped = room.getCardPlace(id);
      const fromPlace = mapped === Place.Unknown ? move.fromPlace : mapped;
      const fromPileName = move.fromPileName;

      if (from === move.to && fromPlace === move.toPlace) continue;

      const key = [playerKey(from), fromPlace, fromPileName ?? ''].join('|');
      let group = index.get(key);
      if (!group) {
        group = { ...move, cardIds: [], from, fromPlace };
        index.set(key, group);
        out.push(group);
      }
      group.cardIds.push(id);
    }
  }

  return out;
}

/**
 * 按目标把相邻的移动请求合并。合并键不含来源区域，所以来源区域是逐牌的。
 * 三个并行数组 `cardIds` / `fromPlaces` / `fromPileNames` 在这里建好并保持等长。
 */
export function mergeMoves(moves: readonly CardsMoveStruct[]): CardsMoveOneTimeStruct[] {
  const out: CardsMoveOneTimeStruct[] = [];
  const index = new Map<string, CardsMoveOneTimeStruct>();

  for (const move of moves) {
    const key = mergeKey(move);
    let one = index.get(key);
    if (!one) {
      one = {
        cardIds: [],
        fromPlaces: [],
        fromPileNames: [],
        toPlace: move.toPlace,
        toPileName: move.toPileName ?? '',
        from: move.from,
        to: move.to,
        reason: move.reason,
        isLastHandcard: move.isLastHandcard,
      };
      index.set(key, one);
      out.push(one);
    }
    // 参照是取「任一为真」（`room.cpp:3916`）：并进来的牌里只要有一张是最后手牌，整组都算
    one.isLastHandcard = (one.isLastHandcard ?? false) || (move.isLastHandcard ?? false);
    for (const id of move.cardIds) {
      one.cardIds.push(id);
      one.fromPlaces.push(move.fromPlace ?? Place.Unknown);
      one.fromPileNames.push(move.fromPileName ?? '');
    }
  }

  return out;
}

/**
 * 把合并过的移动拆回请求，按实际差异分组。
 *
 * `isLastHandcard` 在这里算：以来源玩家**当前**手牌数为起点，逐张移出的手牌往下扣，
 * 扣到 0 的那张即为「最后一张手牌」（照 `room.cpp:3975-3981`）。
 *
 * 注意：本函数在**物理位移之前**调用，所以起点是移动前的手牌数。
 */
export function separateMoves(oneTimes: readonly CardsMoveOneTimeStruct[]): CardsMoveStruct[] {
  const out: CardsMoveStruct[] = [];
  const index = new Map<string, CardsMoveStruct>();

  // ── 第一遍：分组。拆分键用的是 OneTime 上的**声明值**（照 `room.h:481-485`）──
  for (const one of oneTimes) {
    const keyIsLastHandcard = one.isLastHandcard === true;

    forEachCard(one, (id, i) => {
      const move: CardsMoveStruct = {
        cardIds: [id],
        from: one.from,
        to: one.to,
        fromPlace: fromPlaceAt(one, i),
        toPlace: one.toPlace,
        fromPileName: fromPileAt(one, i) || undefined,
        toPileName: one.toPileName || undefined,
        reason: one.reason,
      };

      const key = splitKey(move, keyIsLastHandcard);
      const group = index.get(key);
      if (group) {
        group.cardIds.push(id);
      } else {
        index.set(key, move);
        out.push(move);
      }
    });
  }

  // ── 第二遍：按「来源玩家的手牌名册」给每组算 isLastHandcard ──
  // 名册每个玩家只取一次快照、跨组共享，逐组扣掉该组移出的牌，扣空即为「最后一张手牌」
  // （照 `room.cpp:3948-3981`）。第一遍分组时不看它。
  const rosters = new Map<number, number[]>();

  for (const group of out) {
    // 无来源的组（摸牌、桌面中转→弃牌堆）不参与判定，保持 false
    // （照 `room.cpp:3975` 的 `if (from && from_handcards.contains(from))`）
    if (!group.from) {
      group.isLastHandcard = false;
      continue;
    }

    const ownerKey = playerKey(group.from);
    let roster = rosters.get(ownerKey);
    if (roster === undefined) {
      roster = group.from.hand.map((card) => card.id);
      rosters.set(ownerKey, roster);
    }

    // 名册已被前面的组扣空 → 本组不是「最后一张手牌」，也**不再扣**（照 `room.cpp:3977`
    // 的 `if (!move_ids.isEmpty())` 门槛）。少了这道门槛，混合来源（手牌 + 装备同属一人）
    // 的第二个组会误报 true。
    if (roster.length === 0) {
      group.isLastHandcard = false;
      continue;
    }

    for (const id of group.cardIds) {
      const at = roster.indexOf(id);
      if (at >= 0) roster.splice(at, 1);
    }
    group.isLastHandcard = roster.length === 0;
  }

  return out;
}

/**
 * 从来源区域摘牌。无容器的区域只由位置记录承载，这里什么都不做。
 *
 * `fromPlace` 为 `undefined`（位置记录也查不出来）时同样什么都不做——没有「从哪儿摘」
 * 这件事可言。这不会掩盖 bug：`breakDownCardMoves` 已经把能推断的都推断出来了。
 */
function removeFrom(
  room: Room,
  from: Player | undefined,
  fromPlace: Place | undefined,
  id: number,
): void {
  if (fromPlace === undefined) return;
  switch (fromPlace) {
    case Place.Hand:
    case Place.Equip:
    case Place.DelayedTrick:
      if (!from) throw new Error(`来源区域 ${fromPlace} 需要来源玩家`);
      from.removeCard(id, fromPlace);
      return;
    case Place.DrawPile:
    case Place.DrawPileBottom:
    case Place.DiscardPile:
      room.removeFromPile(fromPlace, id);
      return;
    // 无容器的区域，以及「未知」来源——后者意思是「查不出从哪儿来」，参照仓库的
    // 调用方常写 `Place::PlaceUnknown` 让 `_fillMoveInfo` 去推断（`room.cpp:3769` / `:3816`）。
    // 走到这里说明连位置记录都没有，没有可摘的容器。
    case Place.Table:
    case Place.Judge:
    case Place.Special:
    case Place.Unknown:
      return;
  }
}

/** 把牌放进目标区域。无容器的区域只写位置记录（调用方已经写过）。 */
function addTo(room: Room, to: Player | undefined, toPlace: Place, card: Card): void {
  switch (toPlace) {
    case Place.Hand:
    case Place.DelayedTrick:
    case Place.Equip:
      if (!to) throw new Error(`目标区域 ${toPlace} 需要目标玩家`);
      to.addCard(card, toPlace);
      return;
    case Place.DrawPile:
    case Place.DrawPileBottom:
    case Place.DiscardPile:
      room.addToPile(toPlace, card);
      return;
    case Place.Table:
    case Place.Judge:
    case Place.Special:
      return;
    default:
      throw new Error(`目标区域 ${toPlace} 不能作为落点`);
  }
}

/**
 * 移动执行器：**唯一的物理位移入口**。流程照参照仓库 `moveCardsAtomic`
 * （`room.cpp:3998-4105`）。
 *
 * 移动前逐条发 `BeforeCardsMove`——payload 是**共享可变对象**，技能就地改写
 * `cardIds` / `fromPlaces` / `toPlace` 即可改变这次移动。返回值是「打断」语义，
 * 这里**忽略**（可变性走对象引用，不走返回值）。
 */
export async function moveCardsAtomic(
  room: Room,
  moves: CardsMoveStruct | readonly CardsMoveStruct[],
): Promise<CardsMoveOneTimeStruct[]> {
  const list: readonly CardsMoveStruct[] = Array.isArray(moves)
    ? moves
    : [moves as CardsMoveStruct];

  const broken = breakDownCardMoves(room, list);
  const oneTimes = mergeMoves(broken);

  for (const one of oneTimes) {
    if (!one.cardIds.length) continue;
    await room.trigger(Event.BeforeCardsMove, one);
  }

  const after = separateMoves(oneTimes.filter((one) => one.cardIds.length > 0));

  // 先离源、改登记，再入目标——与参照仓库 setCardMapping 落在 addCard 之前一致
  // （`room.cpp:4055-4094`）。摸牌路径上牌已被 drawOne 取走，离源是空操作。
  //
  // **这个顺序是两条规则的前提**：① 同一张牌被同时移出与移入同一区域时不产生中间态；
  // ② **装备的替换**（一次调用里「旧牌离开装备区 + 新牌进装备区」）靠它保证先卸旧再装新
  // ——装备效果由技能读装备区推出，顺序反了会让新旧技能的生效窗口重叠。
  const moving = new Map<number, Card>();
  for (const move of after) {
    for (const id of move.cardIds) {
      const card = room.getCard(id);
      if (!card) throw new Error(`移动时找不到 id 为 ${id} 的牌对象`);
      moving.set(id, card);
      removeFrom(room, move.from, move.fromPlace, id);
      room.setCardMapping(id, move.to, move.toPlace);
    }
  }

  for (const move of after) {
    for (const id of move.cardIds) {
      const card = moving.get(id);
      if (!card) throw new Error(`移动时找不到 id 为 ${id} 的牌对象`);
      addTo(room, move.to, move.toPlace, card);
      if (move.toPlace === Place.DiscardPile) room.resetWrappedCard(id);
    }
  }

  for (const one of mergeMoves(after)) {
    await room.trigger(Event.CardsMoveOneTime, one);
  }

  return oneTimes;
}

/** 移动通道的 Room 侧入口。保持 `room.xxx(...)` 的调用形状。 */
export async function moveCardTo(
  room: Room,
  card: Card,
  to: Player | undefined,
  toPlace: Place,
  reason: CardsMoveStruct['reason'],
): Promise<void> {
  await moveCardsAtomic(room, {
    cardIds: isVirtualCard(card) ? [...getSubcards(card)] : [card.id],
    to,
    toPlace,
    reason,
  });
}

/** 把牌交到某玩家手里（照 `obtainCard`，`room.cpp:1069-1082`） */
export async function obtainCard(
  room: Room,
  target: Player,
  card: Card,
  reason: CardsMoveStruct['reason'] = { reason: MoveReason.GetCard },
): Promise<void> {
  // 先记下来源（原主与所在区域），移动之后就查不到了——日志要写「获得了谁的哪里的牌」
  const from = room.getCardOwner(card.id);
  const place = room.getCardPlace(card.id);
  await moveCardTo(room, card, target, Place.Hand, reason);
  await room.notify(Notify.CardsObtained, {
    player: target,
    cards: [card],
    ...(from && from !== target ? { from } : {}),
    place,
    reason: reason.reason,
    ...(reason.skillName ? { skill: reason.skillName } : {}),
  });
}

/** 对一次（已合并的）移动做物理位移 */
function applyOneTime(room: Room, one: CardsMoveOneTimeStruct): void {
  const cards = new Map<number, Card>();
  forEachCard(one, (id) => {
    const card = room.getCard(id);
    if (!card) throw new Error(`移动时找不到 id 为 ${id} 的牌对象`);
    cards.set(id, card);
  });

  forEachCard(one, (id, i) => {
    removeFrom(room, one.from, fromPlaceAt(one, i), id);
    room.setCardMapping(id, one.to, one.toPlace);
  });

  forEachCard(one, (id) => {
    const card = cards.get(id);
    if (!card) throw new Error(`移动时找不到 id 为 ${id} 的牌对象`);
    addTo(room, one.to, one.toPlace, card);
    if (one.toPlace === Place.DiscardPile) room.resetWrappedCard(id);
  });
}

/**
 * 经桌面中转的**两段式**移动。照参照仓库 `moveCards` / `_moveCards`（`room.cpp:4138-4342`）。
 *
 * 第一段先把牌从来源移到 `Place.Table`，原目标存进 `origin*`；第二段再从中转落到真实目标。
 * 两段各发一次 `BeforeCardsMove` 与一次 `CardsMoveOneTime`，因此**技能在两段都能改落点**
 * （第一段改的是「最终去哪」，第二段改的是「从桌面去哪」）。
 *
 * 用途：需要在「牌已离手、尚未到手」这个窗口里介入的场景。M1a 里没有消费者，
 * 它的验收只能靠直接单测——**不要**把它当成 `throwCard` 的实现（那个走
 * `moveCardsAtomic` 两连，见下）。
 *
 * 未计算 `isLastHandcard`：本路径不经过 `separateMoves`，该字段留空。
 */
export async function moveCards(
  room: Room,
  moves: CardsMoveStruct | readonly CardsMoveStruct[],
): Promise<CardsMoveOneTimeStruct[]> {
  const list: readonly CardsMoveStruct[] = Array.isArray(moves)
    ? moves
    : [moves as CardsMoveStruct];

  const oneTimes = mergeMoves(breakDownCardMoves(room, list));

  // ── 第一段：离源 → 桌面中转 ──
  const transit = oneTimes.map((one) => {
    one.originFrom = one.from;
    // shortcut: originFromPlace 只记首张牌的来源区域；来源混合（同一目标、来自手牌与装备区）
    // 时后面的会丢。M1a 没有这条路径的调用方，等第一个需要「原始来源」的技能出现时再改成逐牌数组。
    one.originFromPlace = one.fromPlaces[0];
    one.originTo = one.to;
    one.originToPlace = one.toPlace;
    one.originToPileName = one.toPileName;
    one.to = undefined;
    one.toPlace = Place.Table;
    one.toPileName = '';
    return one;
  });

  for (const one of transit) {
    if (!one.cardIds.length) continue;
    await room.trigger(Event.BeforeCardsMove, one);
  }

  const moved = transit.filter((one) => one.cardIds.length > 0);
  for (const one of moved) applyOneTime(room, one);
  for (const one of moved) await room.trigger(Event.CardsMoveOneTime, one);

  // ── 第二段：桌面中转 → 真实目标 ──
  for (const one of moved) {
    one.from = one.originFrom;
    one.fromPlaces = one.fromPlaces.map(() => Place.Table);
    one.fromPileNames = one.fromPileNames.map(() => '');
    one.to = one.originTo;
    one.toPlace = one.originToPlace ?? Place.Unknown;
    one.toPileName = one.originToPileName ?? '';
  }

  for (const one of moved) {
    if (!one.cardIds.length) continue;
    await room.trigger(Event.BeforeCardsMove, one);
  }

  const landed = moved.filter((one) => one.cardIds.length > 0);
  for (const one of landed) applyOneTime(room, one);
  for (const one of landed) await room.trigger(Event.CardsMoveOneTime, one);

  return oneTimes;
}

/**
 * 弃置：**必须经桌面中转**，所以照参照仓库 `throwCard`（`room.cpp:3737-3789`）用
 * `moveCardsAtomic` **连调两次**（原区域 → 桌面 → 弃牌堆），而不是两段式 `moveCards`。
 * 两段各自可被拦截。虚拟牌先展开成实体子牌（照 `room.cpp:3741-3745`）。
 *
 * `who` 是「牌原本在谁那里」；省略时由位置记录推断。
 */
export async function throwCard(
  room: Room,
  card: Card,
  who?: Player,
  fromPlace?: Place,
  reason: CardsMoveStruct['reason'] = { reason: MoveReason.Discard },
): Promise<void> {
  const ids = isVirtualCard(card) ? [...getSubcards(card)] : [card.id];

  await moveCardsAtomic(room, {
    cardIds: ids,
    from: who,
    fromPlace,
    toPlace: Place.Table,
    reason,
  });

  // 第一段里被技能摘掉的牌不会再进弃牌堆——照 getCardIdsOnTable 的做法只取还在桌上的
  const onTable = ids.filter((id) => room.getCardPlace(id) === Place.Table);
  if (onTable.length) {
    // 第二段保留 who：照参照 `move2(new_list, who, NULL, Table, DiscardPile, reason)`
    // （`room.cpp:3769-3773`），来源玩家在事件里不该丢
    await moveCardsAtomic(room, {
      cardIds: onTable,
      from: who,
      toPlace: Place.DiscardPile,
      reason,
    });
  }
}
