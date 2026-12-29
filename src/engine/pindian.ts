import { throwCard } from './card-moves';
import { Notify } from './presenter';
import type { Room } from './room';
import { MoveReason, Place } from './types';
import type { Card } from './types';
import type { Player } from './player';

/**
 * 拼点（驱虎 / 烈刃 / 天义共用）。旧经典 Chibi 2011 口径：
 *
 * 1. 双方各以一张手牌暗置后同时亮出：发起者先选、目标后选；手中只有一张时直接取那一张。
 * 2. 点数大者赢；K 最大、A 算 1；**同点算发起者没赢**（`fromCard.number > toCard.number`）。
 * 3. 两张拼点牌进入弃牌堆（移动原因 `Pindian`，不算使用/打出，不写用牌历史）。
 * 4. 亮牌与结果是公开事实：发 `Notify.Pindian` 给日志与界面。
 *
 * 选牌走 `Room.askForCards`（Agent 的主动选牌通道），**不经过 `CardAsked`**——拼点不是
 * 使用/打出，不能触发倾国/武圣/八卦阵等响应转化。随机数不参与选牌（AI 出最大点数是
 * 确定性策略，人类自己选）。目标方的询问带 `forced`：必须亮一张，界面取消/超时会取
 * 候选第一张，不会因 `null` 卡死。
 *
 * 取消边界：发起者在选牌阶段返回 `null`（取消发动）时整个拼点作废——返回 `null`，
 * 不亮牌、不弃牌，调用方据此不写历史、不结算后续效果。
 */
export interface PindianResult {
  readonly success: boolean;
  readonly fromCard: Card;
  readonly toCard: Card;
}

export async function pindian(
  room: Room,
  from: Player,
  to: Player,
  skill: string,
): Promise<PindianResult | null> {
  if (!from.alive || !to.alive || from === to) return null;
  if (from.hand.length === 0 || to.hand.length === 0) return null;

  let fromCard: Card | undefined;
  if (from.hand.length === 1) {
    fromCard = from.hand[0];
  } else {
    const chosen = await room.askForCards(from, {
      reason: 'pindian',
      candidates: [...from.hand],
      min: 1,
      max: 1,
      purpose: 'pick',
      data: { skill, role: 'initiator', target: to },
    });
    fromCard = chosen?.[0];
    if (!fromCard || !from.hand.some((card) => card.id === fromCard!.id)) return null;
  }

  let toCard: Card | undefined;
  if (to.hand.length === 1) {
    toCard = to.hand[0];
  } else {
    const chosen = await room.askForCards(to, {
      reason: 'pindian',
      candidates: [...to.hand],
      min: 1,
      max: 1,
      purpose: 'pick',
      forced: true,
      data: { skill, role: 'target', from },
    });
    toCard = chosen?.[0];
    // 目标方必须亮一张：`null`（取消）的回退是手牌第一张（与界面 forced 托管同口径）。
    // 返回空数组属于 Agent 违约，会先被 `Room.askForCards` 的 min 校验拦下并抛错（B1-F2 注释校正）
    if (!toCard || !to.hand.some((card) => card.id === toCard!.id)) toCard = to.hand[0];
  }
  if (!fromCard || !toCard) return null;

  const success = fromCard.number > toCard.number;
  await room.notify(Notify.Pindian, { skill, from, to, fromCard, toCard, success });

  // 同时亮出后两张拼点牌进弃牌堆（经桌面中转的 throwCard；移动原因为 Pindian）
  await throwCard(room, fromCard, from, Place.Hand, {
    reason: MoveReason.Pindian,
    playerId: from.name,
    skillName: skill,
  });
  await throwCard(room, toCard, to, Place.Hand, {
    reason: MoveReason.Pindian,
    playerId: to.name,
    skillName: skill,
  });
  return { success, fromCard, toCard };
}
