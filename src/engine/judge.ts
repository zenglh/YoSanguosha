import { moveCardsAtomic, obtainCard } from './card-moves';
import { sortByActionOrder } from './card-use';
import { Event } from './event';
import { expPatternOf } from './exp-pattern';
import { Notify } from './presenter';
import type { Player } from './player';
import type { Room } from './room';
import { MoveReason, Place } from './types';
import type { Card, JudgeStruct } from './types';

/**
 * 判定。形状照参照仓库 `Room::judge`（`room.cpp:438-473`）与 `Room::retrial`（`:5876-5917`）。
 *
 * 四道通知的顺序与语义见 `event.ts` 的判定段注释。
 */

/**
 * 判定成不成：**表达式是否匹配**与**期望语义**是否相等（照 `JudgeStruct::updateResult`）。
 *
 * **现算、不缓存**——这是本项目对参照的一处改进：参照把结果存进结构体，于是每个改判
 * 技能都必须记得再调一次 `updateResult()`（`Room::retrial` 里那行被注释掉了，`room.cpp:5908`），
 * 漏掉就是「换了牌、结果还是旧的」这种静默错误。这里按**当前**判定牌现算，改判之后
 * 所有读取者自动拿到新结果。
 */
export function judgeGood(judge: JudgeStruct, room?: Room): boolean {
  const { card } = judge;
  // 没有判定牌（技能打断了抽牌却没给牌）时算「不匹配」——期望为假时结论会是「成功」，
  // 那是这个纯函数的自然外延，不是特例
  if (!card) return false;
  const suit = room ? room.effectiveSuit(card, judge.who) : card.suit;
  return judge.good === expPatternOf(judge.pattern).match(card, suit);
}

/**
 * 走一次判定：抽牌 → 逐人改判 → 收尾。
 *
 * `judge` 是**共享可变对象**：判定牌写回它的 `card` 字段，调用方在 `await` 之后读
 * `judgeGood(judge)` 拿结果。
 */
export async function judge(room: Room, judging: JudgeStruct): Promise<void> {
  // 抽牌前：返回真则**不抽牌**（技能自己指定了判定牌）。
  // 契约：这时**引擎不再管这张牌的去向**——技能自己负责把它放进判定暂存区，
  // 否则收尾那一步不会弃它（参照同样把责任留给技能）。M2 写这类技能时别漏。
  const provided = await room.trigger(Event.StartJudge, judging, judging.who);
  if (!provided) {
    const drawn = room.takeFromDrawPile(1)[0];
    if (!drawn) {
      // 两堆都空时参照会直接在空容器上取牌（崩溃）；本项目把话说清楚
      throw new Error(`牌堆与弃牌堆都空了，判定抽不到牌（判定原因：${judging.reason}）`);
    }
    judging.card = drawn;
    await moveCardsAtomic(room, {
      cardIds: [drawn.id],
      to: judging.who,
      toPlace: Place.Judge,
      reason: {
        reason: MoveReason.Judge,
        playerId: judging.who.name,
        eventName: judging.reason,
      },
    });
  }

  // 逐人改判：按行动顺序，每人一次机会（技能自己决定改不改）
  for (const player of sortByActionOrder(room, room.players.filter((each) => each.alive))) {
    if (await room.trigger(Event.AskForRetrial, judging, player)) break;
  }

  await room.trigger(Event.FinishRetrial, judging, judging.who);
  await room.trigger(Event.FinishJudge, judging, judging.who);

  // 界面要看到判定牌与结论。发在改判全部结束之后（以最终牌为准），
  // 成败**现算**——判定结果不缓存是本文件定下的口径（见 `judgeGood`）
  const effectiveSuit = judging.card ? room.effectiveSuit(judging.card, judging.who) : undefined;
  await room.notify(Notify.JudgeFinished, {
    who: judging.who,
    pattern: judging.pattern,
    good: judgeGood(judging, room),
    reason: judging.reason,
    ...(judging.card ? { card: judging.card } : {}),
    ...(effectiveSuit && judging.card && effectiveSuit !== judging.card.suit ? { effectiveSuit } : {}),
  });

  // 收尾：仍留在判定暂存区的判定牌进弃牌堆（被改判换下来的那张在 `retrial` 里已经走了）
  const { card } = judging;
  if (card && room.getCardPlace(card.id) === Place.Judge) {
    await moveCardsAtomic(room, {
      cardIds: [card.id],
      toPlace: Place.DiscardPile,
      reason: {
        reason: MoveReason.Judgedone,
        playerId: judging.who.name,
        eventName: judging.reason,
      },
    });
  }
}

/**
 * 改判：把判定牌换成另一张。
 *
 * 两件事照参照 `room.cpp:5876-5917`：**给出的牌进判定暂存区**、**被换下来的旧判定牌
 * 进弃牌堆**。换完之后 `judgeGood()` 按新牌算——不需要调用方做任何刷新。
 */
export async function retrial(
  room: Room,
  card: Card,
  player: Player,
  judging: JudgeStruct,
  oldCardTo: 'discard' | 'player' = 'discard',
): Promise<void> {
  const previous = judging.card;
  judging.card = card;

  // Chibi Guicai/Guidao 唯一差别：鬼才把旧判定牌置入弃牌堆，鬼道由张角获得旧判定牌。
  // 旧牌仍在判定暂存区时先结算去向（含装备区牌来源的 CardsObtained 日志、天妒/雷击等后续读取），
  // 再让新牌进入判定暂存区成为最终判定牌。
  if (previous && previous.id !== card.id) {
    if (oldCardTo === 'player') {
      await obtainCard(room, player, previous, {
        reason: MoveReason.GetCard,
        playerId: player.name,
        skillName: 'guidao',
      });
    } else {
      await moveCardsAtomic(room, {
        cardIds: [previous.id],
        toPlace: Place.DiscardPile,
        reason: { reason: MoveReason.Judgedone, playerId: player.name },
      });
    }
  }

  // 移动原因里的「起因角色」是**发起改判的那个人**，不是被判定的人——改判别人的判定时
  // 两者不同（照参照 `room.cpp:5883/5895` 用 `player->objectName()`）
  await moveCardsAtomic(room, {
    cardIds: [card.id],
    to: judging.who,
    toPlace: Place.Judge,
    reason: { reason: MoveReason.Retrial, playerId: player.name },
  });

  // shortcut: 参照在改判之后还给这名玩家发一次「已响应」（带 `isRetrial` 标记，
  // `room.cpp:5909-5916`）。本项目 `CardResponded` 的负载是 `CardUseStruct`，表达不了
  // 「这是改判」——M1 没有监听者，等 M2 做改判武将时再给负载补字段。
}
