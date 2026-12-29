import { cardDefOf } from './card-def';
import type { Player } from './player';
import { playPhase } from './play-phase';
import type { Room } from './room';
import { Phase, Place } from './types';

/**
 * 各阶段的通用工作。对应参照仓库 `src/server/gamerule.cpp:183-256` 的
 * `GameRule::onPhaseProceed`。通用部分照搬，模式相关部分（身份局）在 M1c 加。
 */
export async function proceedPhase(
  room: Room,
  player: Player,
  phase: Phase,
): Promise<void> {
  switch (phase) {
    case Phase.Draw:
      // drawPhase=true：英姿只在真正的摸牌阶段生效（无中/遗计/闭月等技能摸牌不带此标记）
      await room.drawCards(player, 2, true);
      break;
    case Phase.Play:
      await playPhase(room, player);
      break;
    case Phase.Judge:
      await resolveJudgeZone(room, player);
      break;
    case Phase.Discard:
      await discardExcess(room, player);
      break;
    default:
      break;
  }
}

/**
 * 判定阶段：结算判定区里的延时锦囊。
 *
 * **后放进判定区的先结算**（照参照 `gamerule.cpp:195-201` 的 `takes` 取尾）。每张牌照常
 * 走单目标结算入口——所以它可以被无懈抵消、也可以被技能拦截；被抵消的走牌型自己声明的
 * 「被取消时的处理」。
 *
 * 「来源」传目标自己：参照那边传的是空指针，而本项目的单目标结算负载里来源是必填字段
 * （延时锦囊的来源不参与判定；闪电的伤害是自己造的、**不设来源**）。
 * 仅展示用的 `originalUser` 另传放置时记录的最初使用者：无懈提示与日志的「谁使用的这张牌」
 * 必须归最初使用者，而不是当前判定区的持有者（结算语义仍用 `from`/`to`，不受影响）。
 */
async function resolveJudgeZone(room: Room, player: Player): Promise<void> {
  // **先取快照、后进先出**（照参照 `gamerule.cpp:195-201`：它先在局部副本上 `takes`，
  // 再逐张结算）。用快照而不是「边看边取」有两个好处：结算中途离开判定区的牌不会再被
  // 处理第二次；而**留在原地的牌也不会让循环转不停**——闪电判定成功又没有别人可传时
  // 就停在原地，这是规则允许的。
  const snapshot = [...player.judgeZone].reverse();

  for (const trick of snapshot) {
    if (!player.alive) return;
    // 已经不在判定区了（被前面的结算挪走或弃掉）→ 跳过
    if (player.placeOf(trick) !== Place.DelayedTrick) continue;

    const originalUser = room.delayedTrickUserOf(trick.id) ?? player;
    const effected = await room.cardEffect({ from: player, to: player, card: trick, originalUser });
    if (!effected) {
      // shortcut: 这里把「未生效」当成「被抵消」处理。单目标结算返回假的可能有三义
      // （被取消 / 目标已阵亡 / 负载被置为 nullified），M1 的延时锦囊三者等价——目标必然
      // 存活，也没有技能会去置那个负载。将来加技能时要改成显式地问「是不是被取消了」。
      await cardDefOf(trick.objectName).onCanceled?.(room, trick, player);
    }
  }
}

/** 弃牌阶段：手牌数压到手牌上限（体力下限 0 + 血裔等技能修正） */
export async function discardExcess(room: Room, player: Player): Promise<void> {
  const excess = player.hand.length - player.handLimit();
  if (excess <= 0) return;

  const chosen = await room.askForDiscard(player, {
    count: excess,
    candidates: [...player.hand],
  });
  await room.discardCards(player, chosen);
  // 固政（张昭＆张纮）：记录本弃牌阶段因手牌上限弃置、**实际进入弃牌堆**的手牌。
  // 只记手牌（discardExcess 的候选只来自手牌）；被其他技能半路截走、没落到弃牌堆的不算。
  room.recordDiscardPhaseCards(
    player,
    chosen.filter((card) => room.getCardPlace(card.id) === Place.DiscardPile),
  );
}
