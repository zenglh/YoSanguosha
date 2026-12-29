import { enterDying } from './dying';
import { clearStaleBuquCards } from './batch8-skills';
import { Event } from './event';
import { Notify } from './presenter';
import type { Player } from './player';
import { sortByActionOrder } from './card-use';
import type { Room } from './room';
import { DamageNature } from './types';
import type { DamageStruct, HpRecoverStruct } from './types';

/**
 * 伤害与体力变化。形状照参照仓库 `Room::damage`（`room.cpp:3401-3488`）、
 * `Room::loseHp`（`:3244-3276`）、`Room::recover`（`:3337-3361`）。
 *
 * 技能对伤害的一切干预都走事件：改数量/属性（第一道）、防止（二至五道）。
 */

/**
 * 一次伤害。十道通知的顺序与条件见 `event.ts` 的伤害段注释。
 *
 * **通知的「当事角色」按参照逐道挑，不是一律目标**（`room.cpp:3415/3419/3430/3445` 传
 * `from`，其余六道传 `to`）：`ConfirmDamage` / `Predamage` / `DamageCaused` / `Damage` 的
 * 当事角色是**来源**，其余六道是**目标**。来源为空时传「无」。
 *
 * 伤害转移（天香，批次 6）：`DamageInflicted` 的监听者把新目标写进 `transferTo` 并返回真，
 * 这里改为向新目标递归重入完整伤害链（见下方转移分支）。铁索传导仍属 M1.5。
 */
async function notifyPrevented(room: Room, data: DamageStruct): Promise<void> {
  await room.notify(Notify.DamagePrevented, {
    to: data.to,
    amount: data.damage,
    nature: data.nature,
    ...(data.from !== undefined ? { from: data.from } : {}),
    ...(data.card !== undefined ? { card: data.card } : {}),
    ...(data.preventedBy !== undefined ? { skill: data.preventedBy } : {}),
    hpAfter: data.to.hp,
  });
}

export async function damage(room: Room, input: DamageStruct): Promise<void> {
  // 浅拷贝，不改调用方传进来的那个结构（照 `room.cpp:3406` 的 `DamageStruct damage_data = data`）。
  // 不同时拷贝的话，技能在第一道里改过的 damage/nature 与收尾置的 prevented 会残留在
  // 调用方手里——同一个结构复用第二次时就带着上一次的改写。
  const data: DamageStruct = { ...input };
  const { to } = data;
  // 目标已阵亡就不再结算——一道通知都不发（照 `room.cpp:3403-3404`）
  if (!to.alive) return;

  // 第一道：确认伤害的数量与属性。只在「非连环、非转移」时发，所以它改的值不会被
  // 传导链重复确认。**看返回值不作数**，技能改负载即可。
  if (!data.chain && !data.transferredFrom) {
    await room.trigger(Event.ConfirmDamage, data, data.from);
  }

  // 第二道：最前置的防止。返回真即**整个伤害作废**——直接返回，
  // 连收尾的 `DamageComplete` 都不发（照 `room.cpp:3416`）。
  // 被转移重入的伤害（天香）不再走这道：来源侧的伤害修正（裸衣等）在原伤害上已经算过，
  // 与 Chibi `chain=true` 跳过 Predamage 同义，避免对同一份伤害重复加成。
  if (!data.transferredFrom && !data.chain && (await room.trigger(Event.Predamage, data, data.from))) {
    await notifyPrevented(room, data);
    return;
  }

  // 第三至五道：链中防止。任一道返回真都只跳掉**剩余**通知。
  // 这三道都在「进栈之前」，所以没进栈 = 被防止（`prevented` 的判定由此而来）。
  // 来源侧的 `DamageCaused`（裸衣增伤、麒麟弓、寒冰剑）只在原始伤害上触发一次：
  // 转移后的重入伤害带着已经算好的点数与来源牌，再触发一次会重复加伤/重复发动武器。
  const seen =
    (await room.trigger(Event.DamageForseen, data, to)) ||
    (data.from !== undefined && !data.transferredFrom && !data.chain && (await room.trigger(Event.DamageCaused, data, data.from))) ||
    (await room.trigger(Event.DamageInflicted, data, to));

  // 伤害转移（天香）：`DamageInflicted` 的监听者在负载上写了 `transferTo` 并返回真。
  // 原目标不掉血、不发「伤害被防止」；以同一来源 / 原牌 / 属性 / 点数对新目标重入完整伤害链。
  // 新伤害负载带 `transferredFrom`（原目标）与 `transferReason`，供承受者结算结束时摸牌等收尾。
  if (seen && data.transferTo) {
    const target = data.transferTo;
    if (target.alive && target !== to) {
      await damage(room, {
        ...(data.from !== undefined ? { from: data.from } : {}),
        to: target,
        damage: data.damage,
        nature: data.nature,
        ...(data.card !== undefined ? { card: data.card } : {}),
        chain: false,
        transferredFrom: to,
        ...(data.transferReason !== undefined ? { transferReason: data.transferReason } : {}),
      });
    }
    return;
  }

  // 进栈：伤害进行中，供技能读「当前伤害」。被防止时从未进栈，收尾时也就没有可弹的
  if (!seen) room.damageStack.push(data);

  try {
    if (seen) {
      data.prevented = true;
      // 被防止的伤害不发 `DamageTaken`，改发 `DamagePrevented`（日志要写「伤害被防止」）
      await notifyPrevented(room, data);
    } else {
      await room.trigger(Event.PreDamageDone, data, to);
      await room.trigger(Event.DamageDone, data, to);
      // 体力实际在这一步扣。参照放在 `DamageDone` 的 GameRule handler 里
      // （`gamerule.cpp:584` 调 `applyDamage`），本项目没有那一层，就落在同一位置。
      // **不钳下限**：体力可以为负，濒死与「还差几张桃」正是用 1 - hp 表达的
      to.setHp(to.hp - data.damage);
      // 界面要知道「谁被砍了几点」。发在扣血之后（被防止的伤害走不到这里），
      // 且早于 `Event.Damage`——伤害数字与技能反应同帧可见。
      // **0 点不发**：M2 的减伤技能可以把数量改成 0，那时界面不该飘「-0」
      if (data.damage > 0) {
        await room.notify(Notify.DamageTaken, {
          to,
          amount: data.damage,
          nature: data.nature,
          hpBefore: to.hp + data.damage,
          hpAfter: to.hp,
          ...(data.from !== undefined ? { from: data.from } : {}),
          ...(data.card !== undefined ? { card: data.card } : {}),
        });
      }
      // 旧经典 Chibi 时序（gamerule.cpp:311-317）：扣血 → 体力归零先进入濒死/死亡结算 →
      // 存活回来后（含被救回或未濒死）才发 Damage / Damaged。致命伤害不再允许「先遗计摸桃自救」；
      // 已阵亡者不触发受伤后技能。
      if (to.alive && to.hp <= 0 && !to.dying) {
        await enterDying(room, to, data);
      }
      // 来源侧 Damage 按旧经典 Chibi 始终发（即使目标已阵亡）；Damaged 只发给存活目标（含被救回）
      if (data.from !== undefined) await room.trigger(Event.Damage, data, data.from);
      if (to.alive) {
        await room.trigger(Event.Damaged, data, to);
      }
    }

    // 第十道：**无条件**发（被防止也发），且**在出栈之前**——收尾逻辑（M1.5 的铁索
    // 传导）正是靠读「当前伤害」认出自己处理的是哪一次（照 `room.cpp:3467` 早于 `:3471`）
    await room.trigger(Event.DamageComplete, data, to);

    // 铁索连环传导（旧经典 Chibi gamerule.cpp DamageComplete；批次 8）：
    // 横置角色受到属性伤害并实际结算后，重置自己，并按行动顺序把同来源/同属性/同点数的伤害
    // 传导给其他横置角色；每个接收者在受伤前先重置，因此不会来回传导（不无限循环）。
    if (!seen && !data.prevented) await propagateChain(room, data);
  } finally {
    if (!seen) room.damageStack.pop();
  }
}

/**
 * 铁索连环的属性伤害传导（在原始伤害的 `DamageComplete` 之后调用）。
 * 只对「横置且受到非普通属性伤害、未被防止且点数 > 0」的伤害生效。
 * 每个被重置的角色都发 `Notify.Chained`（chained=false）。
 */
async function propagateChain(room: Room, data: DamageStruct): Promise<void> {
  // S1：原始伤害可能已致死并触发 GameOverJudge 置 finished；终局后不再重置/传导/追加伤害与通知
  if (room.finished) return;
  const first = data.to;
  if (!first.chained || data.nature === DamageNature.Normal || data.damage <= 0 || data.prevented) return;
  first.chained = false;
  await room.notify(Notify.Chained, {
    player: first,
    chained: false,
    reason: 'chain',
    ...(data.from !== undefined ? { from: data.from } : {}),
    ...(data.card !== undefined ? { card: data.card } : {}),
  });
  const targets = sortByActionOrder(
    room,
    room.players.filter((player) => player.alive && player !== first && player.chained),
  );
  for (const target of targets) {
    // 终局即停（同乱武 B4-01）：剩余横置者体力/横置状态/牌不变，不再发 Chained 或递归伤害
    if (room.finished) break;
    // 前面的传导可能已把该角色重置/阵亡（例如被传导伤害击杀前已重置）——重查当前状态
    if (!target.alive || !target.chained) continue;
    target.chained = false;
    await room.notify(Notify.Chained, {
      player: target,
      chained: false,
      reason: 'chain',
      ...(data.from !== undefined ? { from: data.from } : {}),
      ...(data.card !== undefined ? { card: data.card } : {}),
    });
    if (room.finished) break;
    await damage(room, {
      ...(data.from !== undefined ? { from: data.from } : {}),
      to: target,
      damage: data.damage,
      nature: data.nature,
      ...(data.card !== undefined ? { card: data.card } : {}),
      chain: true,
    });
    // 本次传导可能已击杀主公/最后反贼并置 finished（LH-F1）：立即停止，不再处理后续横置目标
    if (room.finished) break;
  }
}

/**
 * 失去体力。**不走伤害链**：不构造 `DamageStruct`、十道伤害通知一道都不发
 * （照 `room.cpp:3244-3276`）。
 *
 * 与伤害分开是规则上的实质差别而非实现风格：若把它实现成「数量为 n 的无源伤害」，
 * 一切「受到伤害时」的技能都会错误发动。
 */
export async function loseHp(room: Room, player: Player, n: number): Promise<void> {
  // 失去 0 点没有任何事要发生；**负数**是调用方的 bug——那会让「失去体力」变成回血
  if (n < 0) throw new Error(`失去体力不能是负数，实得 ${n}`);
  if (n === 0 || !player.alive) return;

  const hpBefore = player.hp;
  player.setHp(player.hp - n);
  // 可视通知/日志：体力 a→b。它不是伤害——不发任何伤害事件，因此奸雄/反馈/刚烈等受伤后
  // 技能不会因失去体力触发（苦肉、强袭的成本走这条）。
  await room.notify(Notify.HpLost, { player, amount: n, hpBefore, hpAfter: player.hp });

  // 与伤害共用同一个濒死出口，只是没有伤害负载（因此这次死亡没有来源，照
  // `gamerule.cpp:502` 的 `enterDying(player, NULL)`）
  if (player.alive && player.hp <= 0 && !player.dying) {
    await enterDying(room, player);
  }
}

/**
 * 回复体力。已满体力（`getLostHp()` 为 0）或已阵亡时**直接不发生**
 * （照 `room.cpp:3338-3339`），否则回复指定数量并**上钳到体力上限**（`:3349` 的 `qMin`）。
 */
export async function recover(
  room: Room,
  player: Player,
  n: number,
  source?: string,
): Promise<void> {
  // 与 `loseHp` 同一条口径：负数会让「回复」变成扣血，是调用方的 bug
  if (n < 0) throw new Error(`回复体力不能是负数，实得 ${n}`);
  if (!player.alive || player.getLostHp() === 0) return;

  const hpBefore = player.hp;
  player.setHp(Math.min(player.hp + n, player.maxHp));
  const amount = player.hp - hpBefore;
  // 实际回复量 > 0 才通知（`source` 是来源 key：peach / god_salvation / jiuyuan）
  if (amount > 0) {
    await room.notify(Notify.HpRecovered, {
      player,
      amount,
      requested: n,
      hpBefore,
      hpAfter: player.hp,
      ...(source ? { source } : {}),
    });
    // 旧经典 Chibi HpRecover（批次 8）：不屈据此移除多余的不屈牌；濒死求桃期间由
    // AskForPeachesDone 统一移除（与 Chibi BuquRemove 的 `!hasFlag("dying")` 一致）。
    const payload: HpRecoverStruct = {
      player,
      amount,
      hpBefore,
      hpAfter: player.hp,
      ...(source ? { source } : {}),
    };
    await room.trigger(Event.HpRecover, payload, player);
    // G2-02：已失去不屈技能（断肠）但武将牌上仍残留旧不屈牌时，回复到正体力即清空并记日志
    if (player.alive && player.hp > 0 && !player.hasSkill('buqu') && player.buquCards.length > 0) {
      await clearStaleBuquCards(room, player);
    }
  }
}

// shortcut: 体力变化类事件（`PreHpLost` / `PostHpReduced` / `PreHpRecover` / `HpRecover` /
// `HpChanged`）未实现（M1 零监听者，第一个消费者是 M1.5 的白银狮子）。加它们时注意：
// `recover` 的早退（未受伤直接返回）发生在事件之前，「回血事件」与「回血不发生」是两件事。
