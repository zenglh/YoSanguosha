import { isVirtualCard } from './card';
import { throwCard } from './card-moves';
import { sortByActionOrder } from './card-use';
import { Event } from './event';
import type { Player } from './player';
import { Notify } from './presenter';
import type { Room } from './room';
import { CardUseReason, HandlingMethod, MoveReason, Place } from './types';
import type { Card, DamageStruct, DeathStruct, DyingStruct } from './types';

/**
 * 濒死与死亡。形状照参照仓库 `Room::enterDying`（`room.cpp:249-308`）、
 * `Room::askForSinglePeach`（`:1680-1722`）、`Room::killPlayer`（`:364-436`）、
 * `ServerPlayer::throwAllCards`（`serverplayer.cpp:175-188`）。
 *
 * 进入濒死的调用点在 `damage.ts` 的收尾（伤害与失去体力两条路径），**不经事件**——
 * 参照把检查挂在 `PostHpReduced` 的 GameRule handler 上（`gamerule.cpp:494-505`），
 * 本项目没有那一层，见 phase08 的 design D5。
 */

/**
 * 进入濒死：逐人给一次出【桃】的机会，救不回来就判死。
 *
 * 顺序有两趟，都按**从当前回合玩家起、沿座位顺时针**（含濒死者本人——他还活着）：
 *
 * 1. `Dying` 通知，逐人一次；**每发完一次就检查**「体力回正了没有 / 人还在不在」，
 *    满足就整段提前结束（照 `room.cpp:266-269`）；
 * 2. 仍 `hp <= 0` 且存活时，逐个角色求【桃】——**每人一个内层循环**，所以同一个人可以
 *    连出多张，而「还差几张」每轮按当前体力重算（照 `gamerule.cpp:521-528`）。
 *
 * 两趟之间与每一轮之间的判据都是**当前体力**，不是进入时的快照。
 */
export async function enterDying(
  room: Room,
  who: Player,
  damage?: DamageStruct,
): Promise<void> {
  who.dying = true;
  const dying: DyingStruct = damage ? { who, damage } : { who };
  // 濒死开始：日志要写「谁濒死、体力多少、还差几张桃」——濒死本身没有别的通知载体
  await room.notify(Notify.DyingEntered, { who, hp: who.hp, needed: 1 - who.hp });

  try {
    const alive = (): Player[] =>
      sortByActionOrder(room, room.players.filter((player) => player.alive));

    for (const player of alive()) {
      // 返回值是「打断」语义：照参照，它与后面两个条件一样让这一趟提前结束
      // （`room.cpp:265` 的 `trigger(...) || hp > 0 || isDead()`）
      const broken = await room.trigger(Event.Dying, dying, player);
      if (broken || who.hp > 0 || !who.alive) break;
    }

    if (who.alive && who.hp <= 0) {
      // **重新取一遍存活者**：`Dying` 那一趟里可能有人已经离场，而参照的第二趟是重新调
      // `getAllPlayers()`（`room.cpp:283`），不沿用第一趟的名单
      // 完杀（旧经典）：贾诩存活且当前正是贾诩的回合时，除贾诩外只有已处于濒死状态的角色能使用【桃】。
      // 被限制者根本不询问（不产生「未出桃」行）；贾诩可救任何人，濒死者本人可自救。
      const wanshaOwner = room.players.find((p) => p.alive && p.hasSkill('wansha'));
      const wanshaActive = wanshaOwner !== undefined && room.currentPlayer === wanshaOwner;
      const restrictedByWansha = (saver: Player) =>
        wanshaActive && saver !== wanshaOwner && !saver.dying;
      if (wanshaActive && wanshaOwner && alive().some((saver) => restrictedByWansha(saver))) {
        await room.notify(Notify.SkillUsed, { player: wanshaOwner, skill: 'wansha', detail: { dying: who } });
      }
      for (const saver of alive()) {
        if (who.hp > 0 || !who.alive) break;
        if (restrictedByWansha(saver)) continue;
        await askForPeaches(room, saver, who);
      }
    }

    // 死亡出口在求桃之后、摘标志之前（照 Chibi `gamerule.cpp` 的 AskForPeachesDone 处理）。
    // 旧经典 Chibi：`AskForPeachesDone` 先发给不屈（移除多余不屈牌；体力<=0 且点数全不同时可
    // 选择不死并返回 true 打断后续死亡结算）。返回 true = 被不屈判定存活（体力仍可为 0 或负数）。
    let survivedByBuqu = false;
    if (who.alive) {
      survivedByBuqu = await room.trigger(Event.AskForPeachesDone, dying, who);
    }
    if (who.alive && who.hp <= 0 && !survivedByBuqu) {
      await killPlayer(room, who, damage);
    } else if (who.alive && who.hp > 0) {
      // 被救回：体力回到 0 以上（脱离濒死）
      await room.notify(Notify.DyingResolved, { who, hp: who.hp });
    }
  } finally {
    // 异常路径也要摘标志，否则这名角色会永久免疫濒死
    who.dying = false;
  }

  await room.trigger(Event.QuitDying, dying, who);
}

/**
 * 某一个角色在濒死期间出【桃】：**一个循环**，直到体力回到 0 以上或他不再出。
 *
 * 候选是他手牌里的【桃】，**不看【桃】自己的可用条件**（那个条件只作用于出牌阶段的
 * 主动使用）——所以满血的人也能出桃救别人（照 `room.cpp:1680-1722`，那个询问不查
 * `Peach::isAvailable`）。
 *
 * 桃必须真的被**使用**（走主动使用流程）才回血，所以这里用**只问不动牌的**询问，
 * 拿到牌之后再 `useCard`。目标由调用方**显式指定**为濒死者，因此绕开了「桃只能对自己」。
 */
async function askForPeaches(room: Room, saver: Player, who: Player): Promise<void> {
  while (who.alive && who.hp <= 0) {
    const peach = await room.askForCard(saver, {
      pattern: 'peach',
      prompt: 'ask-for-peach',
      candidates: saver.matchingCards('peach', HandlingMethod.Use),
      method: 'use',
      // 应答方要知道**救的是谁**——缺了它，AI 会对任何濒死角色出桃，包括敌人
      context: { kind: 'rescue', target: who },
    });
    if (!peach) return;

    await room.useCard({
      from: saver,
      card: peach,
      to: [who],
      reason: CardUseReason.ResponseUse,
    });
  }
}

/**
 * 判一名角色死亡并清算。顺序照 `room.cpp:364-436`，**第一行动是标记阵亡**——之后所有
 * 「谁还活着」的判定都以它为准，监听者不会看到一个「已收到死亡通知却还活着」的人。
 *
 * 有意不做：**击杀奖惩**。参照的 `rewardAndPunish`（`gamerule.cpp:901-918`）是国战语义，
 * 身份局的奖惩在 phase15 照官方规则自写，这里只留「角色退场」这个挂点。
 * 也**不重排座位**：参照会把其余人的座位前移，本项目的座位是构造期只读、环形距离按
 * 「数组顺序 + 存活过滤」现算，死者自动被排除。
 */
export async function killPlayer(
  room: Room,
  victim: Player,
  damage?: DamageStruct,
): Promise<void> {
  victim.alive = false;

  const death: DeathStruct = {
    who: victim,
    ...(damage ? { damage } : {}),
    ...(damage?.from ? { killer: damage.from } : {}),
  };

  // 负载与 `Death` 相同（照参照：两处传的是同一个 `DeathStruct`，`room.cpp:383`/`:399`）
  await room.trigger(Event.GameOverJudge, death, victim);

  // 接收者是「调用时还活着的所有人」加上死者自己（照 `room.cpp:401-404`）
  for (const player of room.players.filter((each) => each.alive || each === victim)) {
    await room.trigger(Event.Death, death, player);
  }

  await room.trigger(Event.BuryVictim, death, victim);
  // 遗牌清单在弃置之前收集：日志要写「死者弃置了哪些牌、各在哪个区域」
  const thrown = await bury(room, victim);
  await room.notify(Notify.Died, {
    player: victim,
    ...(damage ? { damage } : {}),
    ...(death.killer ? { killer: death.killer } : {}),
    role: victim.role,
    thrownCards: thrown,
  });
}

/**
 * 清空死者的三个区域（照 `serverplayer.cpp:175-188` 的 throwAllCards）。
 *
 * **逐张走移动通道**而不是清容器：直接 `length = 0` 会留下「牌没了、位置记录还指着
 * 那里」的半一致状态，移动类事件也观察不到这次清算。参照把「手牌 + 装备」合成一张
 * 虚拟牌一次性弃掉——本项目不合成（M1 没有需要区分这两组的观察者），逐张弃的落点相同。
 */
async function bury(room: Room, victim: Player): Promise<Array<{ card: Card; place: Place }>> {
  const zones: Array<{ card: Card; place: Place }> = [
    ...victim.hand.map((card) => ({ card, place: Place.Hand })),
    ...[...victim.equips.values()].map((card) => ({ card, place: Place.Equip })),
    ...victim.judgeZone.map((card) => ({ card, place: Place.DelayedTrick })),
    // 不屈牌（旧经典 Chibi：死亡时武将被清空，pile("buqu") 随 bury 一并进弃牌堆）
    ...victim.buquCards.map((card) => ({ card, place: Place.Special })),
  ];

  for (const { card, place } of zones) {
    if (place === Place.Special) {
      const at = victim.buquCards.findIndex((each) => each.id === card.id);
      if (at >= 0) victim.buquCards.splice(at, 1);
    }
    if (isVirtualCard(card) && place === Place.DelayedTrick) {
      victim.removeCard(card.id, Place.DelayedTrick);
      room.setCardMapping(card.id, undefined, Place.DiscardPile);
      // 虚拟延时锦囊随死者退场：保留区里的实体子牌进弃牌堆（若行殇已先取走则保留区已空，此处空操作）
      await room.releaseVirtualDelayedSubcards(
        card,
        { toPlace: Place.DiscardPile },
        { reason: MoveReason.Throw, playerId: victim.name },
      );
      continue;
    }
    await throwCard(room, card, victim, place, {
      reason: MoveReason.Throw,
      playerId: victim.name,
    });
  }
  return zones;
}
