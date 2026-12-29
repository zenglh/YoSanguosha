import { isSkillAnswer } from './agent';
import type { Player } from './player';
import type { Room } from './room';
import { CardUseReason } from './types';

/**
 * 出牌阶段的循环：反复问「出哪张牌、打谁」，每得到一次有效回答就执行一次用牌，
 * 直到玩家放弃或已不在场上。照参照 `GameRule::onPhaseProceed` 的 Play 档
 * （`src/server/gamerule.cpp:222-232`：`while (player->isAlive()) { activate; 有牌就 useCard; 否则 break; }`）。
 *
 * 循环放在这里而不是 `playPhases`（阶段驱动器）里：驱动器只负责推进阶段，各阶段的
 * 内容由自己实现（design D2）。单独一个文件是为了它能被直接测。
 *
 * **收敛的前提是「用牌确实把牌移出了手牌」**：每轮要么放弃（`return`），要么出一张牌，
 * 而手牌有限。前提被打破的路径只有一条——技能在 `BeforeCardsMove` 里把这张牌从移动中摘掉，
 * 于是牌留在手里、下一轮又被问出来。M1 没有这种技能，**注意 `Room.start` 的回合上限不
 * 兜这个底**（它在回合之间检查，循环内部挂住它是看不见的）；phase09+ 引入这类技能时，
 * 要么在通道层保证牌一定离手，要么在这里加进度断言。应答方给出候选之外的牌会被
 * `Room.askForUseCard` 与 `Room.useCard` 双道拒绝，不构成死循环。
 */
export async function playPhase(room: Room, player: Player): Promise<void> {
  // `phase.ts` 只在**阶段之间**查 `finished`，出牌循环得自己看——否则局面结束之后还会继续问牌
  while (player.alive && !room.finished) {
    // 同一个询问里既列可出的牌、也列此刻可发动的非牌主动技能（界面画成技能按钮）
    const answer = await room.askForPlayAction(player, {
      candidates: room.usableCardsOf(player),
      activeSkills: room.activeSkillsOf(player),
    });
    if (!answer) return;

    if (isSkillAnswer(answer)) {
      // 技能自己完成全部询问与结算；循环回来重新征询（限次技能此时已不在按钮里）
      await room.invokeActiveSkill(player, answer.skill);
      continue;
    }

    // 重铸（连环，批次 8）：弃置子牌并摸一张牌，不视为使用
    if (answer.card.recast === true) {
      await room.recast(player, answer.card);
      continue;
    }

    await room.useCard({
      from: player,
      card: answer.card,
      to: answer.targets,
      reason: CardUseReason.Play,
    });
  }
}
