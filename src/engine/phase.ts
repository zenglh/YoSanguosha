import { Event } from './event';
import { proceedPhase } from './gamerule';
import type { Player } from './player';
import { Notify } from './presenter';
import type { Room } from './room';
import type { PhaseChangeStruct } from './types';
import { Phase } from './types';

/** 照搬 `src/server/serverplayer.cpp:784-786` 的阶段序列 */
export const DEFAULT_PHASES: readonly Phase[] = [
  Phase.RoundStart,
  Phase.Start,
  Phase.Judge,
  Phase.Draw,
  Phase.Play,
  Phase.Discard,
  Phase.Finish,
];

/**
 * 推进一个玩家的全部阶段。结构照搬 `src/server/serverplayer.cpp:782-842`
 * 的 `ServerPlayer::play()`：每个阶段固定四件事的顺序——改阶段（可被改写成
 * 别的阶段或被跳过）→ 阶段开始 → 阶段进行 → 阶段结束。
 */
export async function playPhases(
  room: Room,
  player: Player,
  phases: readonly Phase[] = DEFAULT_PHASES,
): Promise<void> {
  for (const target of phases) {
    if (room.finished || !player.alive) {
      // 中途离场也要把阶段复位（照 `serverplayer.cpp:800-801`：`if (isDead()) changePhase(getPhase(), NotActive)`）。
      // 不复位的话死者停在 Play 上，`Player.addHistory` 的阶段闸门就形同虚设。
      player.phase = Phase.NotActive;
      return;
    }

    const change: PhaseChangeStruct = { from: player.phase, to: target };
    player.phase = Phase.NotActive;

    // 「跳过这个阶段」有两个来源：牌挂的标记（乐不思蜀）与技能在事件里打断。
    // 区别在下面那道 `PhaseSkipping`：技能跳过是**可反悔**的（返回假就把它救回来），
    // 牌挂的标记是**硬跳过**，不再给反悔的机会。
    const skipByMarker = player.skippedPhases.has(target);
    // `PhaseChanging` **始终发**（参照 `serverplayer.cpp:814-822` 也不条件发）——
    // 标记只影响「跳过」这个结论，不该让订阅它的技能看不见这次阶段切换
    const skippedByEvent = await room.trigger(Event.PhaseChanging, change, player);
    const skipping = skipByMarker || skippedByEvent;
    player.phase = change.to;

    // 进出出牌阶段各清一次牌型计数（照 `gamerule.cpp:369` / `:334` 的
    // `addPlayerHistory(player, ".")`，那个键就是「清空」）。
    // **必须挂在这里**：被跳过的出牌阶段不会走 `proceedPhase`（跳过时下面直接 continue），
    // 挂在阶段内容里进入时的清空就漏了（design D3）。
    if (change.to === Phase.Play) player.clearHistory();

    if (skipping) {
      // `PhaseSkipping` 返回真 = 确认跳过；返回假 = 技能反悔，把这一阶段救回来
      let skip = skipByMarker;
      if (!skip) skip = await room.trigger(Event.PhaseSkipping, change, player);
      if (skip) {
        // 被跳过的阶段不走 `PhaseChanged`——补一条跳过通知，日志才看得到乐不思蜀生效
        await room.notify(Notify.PhaseSkipped, { player, phase: change.to });
        continue;
      }
    }

    player.phase = change.to;
    await room.notify(Notify.PhaseChanged, { player, phase: change.to });

    if (!(await room.trigger(Event.PhaseStart, undefined, player))) {
      await room.trigger(Event.PhaseProceeding, undefined, player);
      await proceedPhase(room, player, change.to);
    }

    await room.trigger(Event.PhaseEnd, undefined, player);

    // 退出出牌阶段也清一次（照 `gamerule.cpp:334`：`EventPhaseEnd` 时若当前是 Play）
    if (player.phase === Phase.Play) player.clearHistory();
  }
  player.phase = Phase.NotActive;
}
