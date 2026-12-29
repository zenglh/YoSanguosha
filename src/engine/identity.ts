import { defineSkill, Event } from './event';
import type { TriggerSkill } from './event';
import type { Player } from './player';
import type { Room } from './room';
import { Frequency, Role } from './types';
import type { DeathStruct } from './types';

/**
 * 身份局规则：身份分配、主公体力加成、胜负判定、击杀奖惩。
 *
 * **规则来源是官方身份局规则**，不是参照仓库——参照那边 `getWinner` / `rewardAndPunish` 是
 * **国战语义**（`CLAUDE.md` 已注明），只有**调用位置**（`GameOverJudge` / `BuryVictim`）
 * 可参照。biligame wiki 上也没有身份局规则页（检索过程记在
 * `docs/reference/wiki/modes/身份局规则-未找到.md`），所以这一批是照官方规则自写。
 */

/**
 * 身份分配表：5–8 人照官方身份局；**2 人是修订后 M0 的 1v1 验收档**（`[主公, 反贼]`，
 * 见 `docs/decisions/20261228-修订后M0的1v1人机验收口径.md`）。人数不在这五档时不支持。
 */
const ROLE_TABLE: Readonly<Record<number, readonly Role[]>> = {
  2: [Role.Lord, Role.Rebel],
  5: [Role.Lord, Role.Loyalist, Role.Rebel, Role.Rebel, Role.Renegade],
  6: [Role.Lord, Role.Loyalist, Role.Rebel, Role.Rebel, Role.Rebel, Role.Renegade],
  7: [Role.Lord, Role.Loyalist, Role.Loyalist, Role.Rebel, Role.Rebel, Role.Rebel, Role.Renegade],
  8: [
    Role.Lord,
    Role.Loyalist,
    Role.Loyalist,
    Role.Rebel,
    Role.Rebel,
    Role.Rebel,
    Role.Rebel,
    Role.Renegade,
  ],
};

/** 某一档人数的身份组成；不在 2、5–8 之间抛错（不凑一个表出来） */
export function rolesFor(count: number): Role[] {
  const table = ROLE_TABLE[count];
  if (!table) throw new Error(`身份局不支持 ${count} 人（只支持 2、5、6、7、8 人）`);
  return [...table];
}

/**
 * 分配身份：主公固定在指定座次（默认第一个玩家），其余身份洗牌后依次发给其余角色。
 *
 * **只写身份，不动体力**——主公那 1 点加成要等选将定了体力上限之后（见 `applyLordBonus`）。
 * 洗牌走房间的随机源（`room.rng`），同一个种子分配出同一套身份。
 */
export function assignRoles(room: Room, players: readonly Player[], lordSeat?: number): void {
  const table = rolesFor(players.length);
  const lord =
    lordSeat === undefined
      ? players[0]
      : players.find((player) => player.seat === lordSeat);
  if (!lord) throw new Error(`找不到座次 ${lordSeat} 的玩家来当主公`);

  const rest = room.rng.shuffle(table.filter((role) => role !== Role.Lord));
  lord.role = Role.Lord;
  let index = 0;
  for (const player of players) {
    if (player === lord) continue;
    player.role = rest[index];
    index += 1;
  }
}

/**
 * 主公的体力加成：体力上限 +1，**当前体力同时 +1**（照官方）。
 *
 * 由选将在武将定了体力上限之后调用（phase16）——那时才谈得上「上限 +1」。
 * `hp` 是只读 getter，写入走 `setHp`（体力的唯一写入口）。
 */
export function applyLordBonus(player: Player): void {
  if (!player.isLord) return;
  player.maxHp += 1;
  player.setHp(player.hp + 1);
}

/** 这一局分配过身份了吗——没有身份的局（如引擎自对弈测试）不该被身份局规则打扰 */
function hasAnyRole(room: Room): boolean {
  return room.players.some((player) => player.role !== undefined);
}

/**
 * 胜负判定。判定链的**顺序是规则的一部分**：
 *
 * 1. 局面已经结束了 → 不再判第二次（后续死亡不覆盖胜负）；
 * 2. 主公阵亡 且 **内奸是唯一存活者** → 内奸胜；
 * 3. 主公阵亡（其余情形，**包括反贼已经全灭**） → 反贼胜；
 * 4. 反贼与内奸全部阵亡 → 主公与忠臣胜。
 *
 * 第 2 条若排到第 3 条之后，会被它吃掉——内奸永远赢不了。
 */
const winCondition: TriggerSkill = defineSkill({
  name: 'identity-mode-win-condition',
  events: [Event.GameOverJudge],
  frequency: Frequency.Compulsory,
  triggerable: () => [undefined],
  effect: async (_ev, _payload, room) => {
    if (room.finished) return false;
    if (!hasAnyRole(room)) return false;

    const alive = room.players.filter((player) => player.alive);
    const lordAlive = room.players.some((player) => player.isLord && player.alive);
    const renegadeLoose = alive.some(
      (player) => player.role === Role.Rebel || player.role === Role.Renegade,
    );

    let winners: Player[] | undefined;
    if (!lordAlive) {
      const renegadeAlone = alive.length === 1 && alive[0]?.role === Role.Renegade;
      winners = room.players.filter((player) =>
        renegadeAlone ? player.role === Role.Renegade : player.role === Role.Rebel,
      );
    } else if (!renegadeLoose) {
      winners = room.players.filter(
        (player) => player.role === Role.Lord || player.role === Role.Loyalist,
      );
    }
    if (!winners) return false;

    room.finished = true;
    await room.trigger(Event.GameOver, { winners });
    // 通知界面「这一局谁赢了」由 `Room` 延后到本回合 `TurnEnd` 之后发（phase23）：
    // 胜负判定的这一刻主持人还在死亡结算与回合收尾里，立刻发会让「结束」排在「阵亡」
    // 「回合结束」之前。负载仍是胜方名单——**按身份算、不按存活算**：
    // 「反贼胜」可能是一群已经阵亡的反贼（他们的阵营达成了目标）。
    room.declareGameOver(winners);
    return false;
  },
});

/**
 * 击杀奖惩（挂「角色退场」——参照的 `rewardAndPunish` 也在那个位置）。
 *
 * 两条守卫照参照 `gamerule.cpp:903` 的 `killer->isDead()` 早退：**无来源的死亡**（闪电、
 * 失去体力）与**击杀者已阵亡**都不奖惩。
 */
const rewardAndPunish: TriggerSkill = defineSkill({
  name: 'identity-mode-reward-and-punish',
  events: [Event.BuryVictim],
  frequency: Frequency.Compulsory,
  triggerable: () => [undefined],
  effect: async (_ev, payload: DeathStruct, room) => {
    // 没有身份的局面不必单独早退：下面的身份比较对「没有身份」天然为假（见 spec 的
    // 「没有身份的对局不结算奖惩」——它靠的就是这条）
    const killer = payload.killer;
    if (!killer || !killer.alive) return false;
    // 1v1 口径（phase23）：2 人局终局后不再发击杀奖励、不再改状态。5–8 人身份局保留
    // 既有行为与既有用例（「杀反贼：击杀者摸三张」）。
    if (room.finished && room.players.length === 2) return false;

    if (payload.who.role === Role.Rebel) {
      // 杀反贼：摸三张
      await room.drawCards(killer, 3);
    } else if (payload.who.role === Role.Loyalist && killer.isLord) {
      // 主公杀忠臣：弃光手牌与装备（`discardableCards` 就是「手牌 + 装备」）
      await room.discardCards(killer, killer.discardableCards());
    }
    return false;
  },
});

/** 身份局的基线规则：`Room` 构造时注册 */
export const IDENTITY_RULES: readonly TriggerSkill[] = [winCondition, rewardAndPunish];
