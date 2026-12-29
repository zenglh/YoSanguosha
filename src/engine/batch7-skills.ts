import { moveCardsAtomic, obtainCard } from './card-moves';
import { killPlayer } from './dying';
import { equipOf } from './equipment';
import { defineSkill, Event } from './event';
import type { TriggerSkill } from './event';
import { isSlashKey } from './player';
import type { Player } from './player';
import { Notify } from './presenter';
import type { Room } from './room';
import {
  DamageNature,
  Frequency,
  MoveReason,
  Phase,
  Place,
  Suit,
} from './types';
import type {
  Card,
  DamageStruct,
  DeathStruct,
  DyingStruct,
  JudgeStruct,
  PhaseChangeStruct,
} from './types';

/**
 * M2 批次 7：主公技补全之外的一般武将技能（旧经典 Chibi 2011 口径）。
 *
 * 涅槃（限定）、放逐（翻面）、据守（翻面）、悲歌（杀伤害后四花色判定）、断肠（死亡失技）、
 * 放权（跳出牌 + 额外回合）、巧变（弃手牌跳阶段 + 抽牌/移场牌）。
 * 按持有者闭包造实例，授予路径同其他一般技能（`general-skills.ts` 的 FACTORIES）。
 */

const othersAlive = (room: Room, owner: Player): Player[] =>
  room.players.filter((player) => player.alive && player !== owner);

// ── 涅槃（庞统）─────────────────────────────────────────────────────────────

/**
 * 涅槃：限定技，当庞统处于濒死状态时（`Dying`，进入求桃之前），可发动：体力回复至 3 点
 * （主公上限 4 也只回到 3），弃置区域内所有牌（手牌 + 装备区 + 判定区），若武将牌背面朝上
 * 翻回正面（重置），然后摸三张牌。每局一次（闭包标记，整局不重置）。
 *
 * 濒死流程（`dying.ts`）：`Dying` 事件逐名存活角色各发一次；庞统在自己的那一次被询问。
 * 发动后体力回到 3（>0），`enterDying` 的循环立即结束，不再求桃；因此**完杀**（只限制
 * 别人出桃）与「桃救」都不影响涅槃自身的发动。可选：拒绝则照常求桃。阵亡后不再触发。
 */
function niepan(owner: Player): TriggerSkill {
  let used = false;
  return defineSkill({
    name: 'niepan',
    events: [Event.Dying],
    frequency: Frequency.NotFrequent,
    triggerable: (_ev, dying: DyingStruct, _room, target) =>
      target === owner && dying.who === owner && owner.alive && !used ? [owner] : [],
    cost: async (_ev, _dying, room) => room.askForSkillInvoke(owner, 'niepan', { limited: true, hp: owner.hp }),
    effect: async (_ev, dying: DyingStruct, room) => {
      if (used || !owner.alive) return false;
      used = true;
      const hpBefore = owner.hp;
      const maxHp = owner.maxHp;
      const cards = [...owner.hand, ...owner.equips.values(), ...owner.judgeZone];
      const wasFaceDown = owner.faceDown;
      // 回至 3 点（上限 4 的主公也只到 3：recover 上钳 min(hp + (3 - hp), maxHp) = min(3, maxHp)）
      await room.recover(owner, 3 - owner.hp, 'niepan');
      const hpAfter = owner.hp;
      await room.notify(Notify.SkillUsed, {
        player: owner,
        skill: 'niepan',
        detail: {
          limited: true,
          hpBefore,
          hpAfter,
          maxHp,
          cardCount: cards.length,
          discarded: cards,
          wasFaceDown,
        },
      });
      if (cards.length) {
        await room.discardCards(owner, cards, {
          reason: MoveReason.Discard,
          playerId: owner.name,
          skillName: 'niepan',
        });
      }
      if (wasFaceDown && owner.alive) await room.turnOver(owner, 'niepan');
      // LH-F2：涅槃「重置你的武将牌」只在普通伤害或无来源失去体力导致的濒死清横置；
      // 火/雷属性伤害（含铁索 chain 重入）濒死不得预先清 chained，须保留横置让 DamageComplete 正常重置并传导。
      const causedByElemental = dying.damage !== undefined && dying.damage.nature !== DamageNature.Normal;
      if (!causedByElemental && owner.chained) {
        owner.chained = false;
        await room.notify(Notify.Chained, { player: owner, chained: false, reason: 'niepan' });
      }
      if (owner.alive) await room.drawCards(owner, 3);
      return false;
    },
  });
}

// ── 放逐（曹丕）─────────────────────────────────────────────────────────────

/**
 * 放逐：每当你受到一次伤害后（`Damaged`，扣体力与濒死/死亡结算之后、仍存活才发），
 * 可令除你以外一名存活角色摸 X 张牌（X = 你已损失的体力值，此时现算），然后其将武将牌翻面。
 * 每次伤害事件只触发一次（不按伤害点数拆分）；可选，取消不产生任何效果。
 */
function fangzhu(owner: Player): TriggerSkill {
  return defineSkill({
    name: 'fangzhu',
    events: [Event.Damaged],
    frequency: Frequency.NotFrequent,
    triggerable: (_ev, damage: DamageStruct, room, target) =>
      target === owner && damage.to === owner && owner.alive && othersAlive(room, owner).length > 0 ? [owner] : [],
    cost: async (_ev, damage: DamageStruct, room) =>
      room.askForSkillInvoke(owner, 'fangzhu', { lostHp: owner.getLostHp(), source: damage.from }),
    effect: async (_ev, _damage: DamageStruct, room) => {
      if (!owner.alive) return false;
      const candidates = othersAlive(room, owner);
      if (!candidates.length) return false;
      const target = await room.askForPlayerChosen(owner, candidates, 'fangzhu');
      if (!target || !target.alive || target === owner) return false;
      const x = owner.getLostHp();
      await room.notify(Notify.SkillUsed, {
        player: owner,
        skill: 'fangzhu',
        detail: { target, x, lostHp: x },
      });
      if (x > 0) await room.drawCards(target, x);
      if (target.alive) await room.turnOver(target, 'fangzhu');
      return false;
    },
  });
}

// ── 据守（曹仁）─────────────────────────────────────────────────────────────

/**
 * 据守：回合结束阶段开始时（到达 `Finish` 阶段的 `PhaseChanging`，Chibi PhaseChange 口径），
 * 可摸三张牌，若如此做将武将牌翻面。返回 false：不跳过结束阶段本身。
 */
function jushou(owner: Player): TriggerSkill {
  return defineSkill({
    name: 'jushou',
    events: [Event.PhaseChanging],
    frequency: Frequency.NotFrequent,
    triggerable: (_ev, change: PhaseChangeStruct, _room, target) =>
      target === owner && owner.alive && change.to === Phase.Finish && !owner.skippedPhases.has(Phase.Finish)
        ? [owner]
        : [],
    cost: async (_ev, _change, room) => room.askForSkillInvoke(owner, 'jushou'),
    effect: async (_ev, _change, room) => {
      if (!owner.alive) return false;
      await room.notify(Notify.SkillUsed, { player: owner, skill: 'jushou', detail: { count: 3 } });
      await room.drawCards(owner, 3);
      if (owner.alive) await room.turnOver(owner, 'jushou');
      return false;
    },
  });
}

// ── 悲歌（蔡文姬）───────────────────────────────────────────────────────────

/**
 * 悲歌（旧经典 Chibi 2011）：一名角色每受到【杀】造成的一次伤害后（`Damaged`；致命伤害先走完
 * 濒死/死亡，已阵亡者不会再收到 Damaged，因此「已死不发动」），蔡文姬若存活且手牌/装备区
 * 有牌，可弃置其中一张（成本，手牌或装备区，不含判定区），令**受伤角色**判定，按最终
 * **有效花色**（红颜等滤镜 + 改判之后的牌）结算：
 *   ♥ 受伤角色回复 1 点体力；
 *   ♦ 受伤角色摸两张牌；
 *   ♣ 伤害来源（若存在且存活）弃置至多两张牌（手牌或装备区，不足则全弃）；
 *   ♠ 伤害来源（若存在且存活）将武将牌翻面。
 * 伤害来源无/已死不处理 ♣/♠。`damage.card` 为【杀】类（真实或虚拟转化）。每次伤害事件一次。
 */
function beige(owner: Player): TriggerSkill {
  const discardable = (): Card[] => [...owner.hand, ...owner.equips.values()];
  return defineSkill({
    name: 'beige',
    events: [Event.Damaged],
    frequency: Frequency.NotFrequent,
    triggerable: (_ev, damage: DamageStruct, _room, target) =>
      target === damage.to &&
      owner.alive &&
      damage.to.alive &&
      damage.damage > 0 &&
      damage.card !== undefined &&
      isSlashKey(damage.card.objectName) &&
      discardable().length > 0
        ? [owner]
        : [],
    cost: async (_ev, damage: DamageStruct, room) =>
      room.askForSkillInvoke(owner, 'beige', { target: damage.to, source: damage.from, card: damage.card }),
    effect: async (_ev, damage: DamageStruct, room) => {
      if (!owner.alive) return false;
      const pool = discardable();
      if (!pool.length) return false;
      // 成本：弃一张手牌或装备区的牌；取消（null）→ 本次不发动、不扣牌
      const chosen = await room.askForCards(owner, {
        reason: 'beige',
        candidates: pool,
        min: 1,
        max: 1,
        purpose: 'cost',
        data: { target: damage.to, source: damage.from },
      });
      const costCard = chosen?.[0];
      if (!costCard || chosen.length !== 1 || !pool.some((card) => card.id === costCard.id)) return false;
      await room.discardCards(owner, [costCard], {
        reason: MoveReason.Discard,
        playerId: owner.name,
        skillName: 'beige',
      });

      const victim = damage.to;
      const source = damage.from;
      const judged: JudgeStruct = { who: victim, pattern: '.', good: true, reason: 'beige' };
      await room.judge(judged);
      const finalCard = judged.card;
      const suit = finalCard ? room.effectiveSuit(finalCard, victim) : undefined;
      const sourceAlive = source !== undefined && source.alive;
      await room.notify(Notify.SkillUsed, {
        player: owner,
        skill: 'beige',
        detail: {
          phase: 'invoke',
          target: victim,
          source,
          card: costCard,
          judged: finalCard,
          suit,
          sourceAlive,
          ...(sourceAlive && source ? { sourceCardCount: source.discardableCards().length } : {}),
        },
      });
      if (!suit) return false;
      if (suit === Suit.Heart) {
        if (victim.alive) await room.recover(victim, 1, 'beige');
      } else if (suit === Suit.Diamond) {
        if (victim.alive) await room.drawCards(victim, 2);
      } else if (suit === Suit.Club) {
        if (source && source.alive) {
          const cards = source.discardableCards();
          const n = Math.min(2, cards.length);
          if (n > 0) {
            const picked = await room.askForDiscard(source, {
              count: n,
              candidates: cards,
              reason: 'beige',
            });
            await room.discardCards(source, picked, {
              reason: MoveReason.Discard,
              playerId: owner.name,
              skillName: 'beige',
            });
          }
        }
      } else if (suit === Suit.Spade) {
        if (source && source.alive) await room.turnOver(source, 'beige');
      }
      return false;
    },
  });
}

// ── 断肠（蔡文姬）───────────────────────────────────────────────────────────

/**
 * 断肠（旧经典 Chibi 2011，**不是**现行国战双将改版）：锁定技，杀死你的角色失去当前的
 * 所有技能直到游戏结束。
 *
 * `Death` 事件：`death.who === 蔡文姬` 且存在 `killer`（伤害来源；失去体力/闪电等无来源死亡
 * 不触发）→ 令 killer 失去 `player.skills` 里的全部角色技能（一般武将技能、主公技、觉醒所得
 * 等一并清空）。装备技能与房间规则不在 `skills` 里，保留。已阵亡的杀手同样会被清空技能
 * （Chibi 不判存活）。`Room.trigger` 派发途中会复查技能是否仍在持有者身上，故同一事件里
 * 后续属于 killer 的监听不会再触发；击杀奖惩（`BuryVictim`）不受影响。
 *
 * G4 座位无关：`killPlayer` 按座位对每个存活者各发一次 `Death`，若只在 `target === owner`
 * 那次才触发，座位排在死者前的曹丕会先行殇拿走死者的牌。断肠改在本次 `Death` 的**第一轮**
 * 即生效（不看外层 target），并以 priority 10 排在默认 3 的行殇等监听之前；闭包 WeakSet
 * 保证同一个 Death 只清一次（外层后续 target 不再重发/重复写日志）。
 */
function duanchang(owner: Player): TriggerSkill {
  const fired = new WeakSet<DeathStruct>();
  return defineSkill({
    name: 'duanchang',
    events: [Event.Death],
    frequency: Frequency.Compulsory,
    priority: 10,
    triggerable: (_ev, death: DeathStruct, _room, _target) =>
      death.who === owner && death.killer !== undefined && !fired.has(death) ? [undefined] : [],
    effect: async (_ev, death: DeathStruct, room) => {
      const killer = death.killer;
      if (!killer || fired.has(death)) return false;
      fired.add(death);
      const lost = killer.skills.map((skill) => skill.name);
      // G2-02：周泰靠不屈以 0/负体力存活时被断肠清掉技能——失去不屈依据，须立即死亡清算（不屈牌随 bury 进弃牌堆）
      const reliedOnBuqu = killer.buquCards.length > 0 || lost.includes('buqu');
      await room.notify(Notify.SkillUsed, {
        player: owner,
        skill: 'duanchang',
        detail: { target: killer, lostSkills: lost },
      });
      killer.removeAllSkills();
      if (killer.alive && killer.hp <= 0 && reliedOnBuqu) {
        await killPlayer(room, killer);
      }
      return false;
    },
  });
}

// ── 放权（刘禅）─────────────────────────────────────────────────────────────

/**
 * 放权（旧经典 Chibi 2011）：你可以跳过你的出牌阶段；若如此做，此回合结束时，你可以弃一张
 * **手牌**令一名其他存活角色进行一个额外回合。
 *
 * - 出牌阶段开始时（到达 `Play` 的 `PhaseChanging`；被乐不思蜀等硬跳过的出牌阶段不问）：
 *   询问是否发动；确认则记「本回合已放权」并跳过出牌阶段（`PhaseSkipping` 返回 true）。
 * - 回合结束时（到达 `Finish` 的 `PhaseChanging`，先于结束阶段内容）：若本回合以放权跳过过
 *   出牌阶段、刘禅仍存活且有手牌 → 选一张手牌（`askForCards`，取消 = 不放权、不扣牌）再选
 *   一名其他存活角色；弃置该手牌（`discardCards`）并把额外回合登记进房间队列。
 * - 额外回合在**当前回合完整结束（含 TurnEnd 与胜负通知）之后**执行（`Room.runExtraTurns`），
 *   跑完回到原座次的下一个角色；若局面已结束（`finished`）则队列作废不执行。
 * - 未跳过出牌阶段、或取消/未弃牌则不给额外回合。
 */
function fangquan(owner: Player): TriggerSkill {
  let skippedPlay = false;
  let pendingSkip: Phase | undefined;
  return defineSkill({
    name: 'fangquan',
    events: [Event.TurnStart, Event.PhaseChanging, Event.PhaseSkipping],
    frequency: Frequency.NotFrequent,
    triggerable: (ev, payload, _room, target) => {
      if (ev === Event.TurnStart) return target === owner ? [undefined] : [];
      if (target !== owner || !owner.alive) return [];
      const change = payload as PhaseChangeStruct;
      if (ev === Event.PhaseSkipping) return pendingSkip !== undefined && change.to === pendingSkip ? [undefined] : [];
      if (ev !== Event.PhaseChanging) return [];
      if (change.to === Phase.Play) {
        if (owner.skippedPhases.has(Phase.Play)) return [];
        if (skippedPlay || owner.hand.length === 0) return [];
        return [owner];
      }
      if (change.to === Phase.Finish) return skippedPlay ? [undefined] : [];
      return [];
    },
    cost: async (ev, payload, room) => {
      if (ev !== Event.PhaseChanging) return true;
      const change = payload as PhaseChangeStruct;
      if (change.to === Phase.Play) return room.askForSkillInvoke(owner, 'fangquan', { phase: 'play' });
      return true;
    },
    effect: async (ev, payload, room) => {
      if (ev === Event.TurnStart) {
        skippedPlay = false;
        pendingSkip = undefined;
        return false;
      }
      const change = payload as PhaseChangeStruct;
      if (ev === Event.PhaseSkipping) {
        pendingSkip = undefined;
        return true;
      }
      if (ev !== Event.PhaseChanging) return false;
      if (change.to === Phase.Play) {
        if (!owner.alive || owner.skippedPhases.has(Phase.Play) || skippedPlay) return false;
        skippedPlay = true;
        pendingSkip = Phase.Play;
        await room.notify(Notify.SkillUsed, { player: owner, skill: 'fangquan', detail: { phase: 'skip' } });
        return true;
      }
      if (change.to === Phase.Finish) {
        const hadSkipped = skippedPlay;
        skippedPlay = false;
        if (!hadSkipped || !owner.alive) return false;
        if (owner.hand.length === 0) return false;
        const chosen = await room.askForCards(owner, {
          reason: 'fangquan',
          candidates: [...owner.hand],
          min: 1,
          max: 1,
          purpose: 'cost',
        });
        const card = chosen?.[0];
        if (!card || chosen.length !== 1 || !owner.hand.some((each) => each.id === card.id)) return false;
        const targets = othersAlive(room, owner);
        if (!targets.length) return false;
        const target = await room.askForPlayerChosen(owner, targets, 'fangquan');
        if (!target || !target.alive || target === owner) return false;
        await room.discardCards(owner, [card], {
          reason: MoveReason.Discard,
          playerId: owner.name,
          skillName: 'fangquan',
        });
        await room.notify(Notify.SkillUsed, {
          player: owner,
          skill: 'fangquan',
          detail: { phase: 'grant', target, card },
        });
        room.queueExtraTurn(target);
        return false;
      }
      return false;
    },
  });
}

// ── 巧变（张郃）─────────────────────────────────────────────────────────────

const QIAOBIAN_PHASES: readonly Phase[] = [Phase.Judge, Phase.Draw, Phase.Play, Phase.Discard];

/**
 * 巧变（旧经典 Chibi 2011 / 现行 worktree 具体化口径）：你可以弃一张**手牌**来跳过自己的
 * 一个阶段（开始/结束阶段除外：判定、摸牌、出牌、弃牌各可发动一次，按阶段切换逐个询问）。
 *   - 跳摸牌：从至多两名有手牌的其他角色手里各随机抽取一张手牌（`room.rng` 暗抽）；
 *   - 跳出牌：将场上一名角色判定区或装备区的一张牌移到另一名角色的合理位置——
 *     装备 → 对应槽位为空的其他角色；延时锦囊 → 判定区没有同名、且张郃未禁止指定该角色的其他角色。
 *   - 跳判定 / 跳弃牌：无追加效果。
 * 成本先选牌后确认；任一步取消不扣牌、不跳过。`pendingSkip` 与 `PhaseSkipping` 配对完成跳过。
 */
function qiaobian(owner: Player): TriggerSkill {
  let pendingSkip: Phase | undefined;
  const drawTargets = (room: Room): Player[] =>
    room.players.filter((player) => player !== owner && player.alive && player.hand.length > 0);
  const movableSources = (room: Room): Player[] =>
    room.players.filter((player) => player.alive && (player.equips.size > 0 || player.judgeZone.length > 0));

  return defineSkill({
    name: 'qiaobian',
    events: [Event.TurnStart, Event.PhaseChanging, Event.PhaseSkipping],
    frequency: Frequency.NotFrequent,
    triggerable: (ev, payload, room, target) => {
      if (ev === Event.TurnStart) return target === owner ? [undefined] : [];
      if (target !== owner || !owner.alive) return [];
      const change = payload as PhaseChangeStruct;
      if (ev === Event.PhaseSkipping) return pendingSkip !== undefined && change.to === pendingSkip ? [undefined] : [];
      if (ev !== Event.PhaseChanging) return [];
      if (!QIAOBIAN_PHASES.includes(change.to)) return [];
      if (owner.skippedPhases.has(change.to)) return [];
      if (owner.hand.length === 0) return [];
      if (change.to === Phase.Draw && drawTargets(room).length === 0) return [];
      if (change.to === Phase.Play && movableSources(room).length === 0) return [];
      return [owner];
    },
    cost: async (ev, payload, room) => {
      if (ev !== Event.PhaseChanging) return true;
      const change = payload as PhaseChangeStruct;
      return room.askForSkillInvoke(owner, 'qiaobian', { phase: change.to });
    },
    effect: async (ev, payload, room) => {
      if (ev === Event.TurnStart) {
        pendingSkip = undefined;
        return false;
      }
      const change = payload as PhaseChangeStruct;
      if (ev === Event.PhaseSkipping) {
        pendingSkip = undefined;
        return true;
      }
      if (ev !== Event.PhaseChanging || !owner.alive) return false;
      if (!QIAOBIAN_PHASES.includes(change.to) || owner.skippedPhases.has(change.to)) return false;
      if (!owner.hand.length) return false;

      const skipped = change.to;
      const pickCost = async (): Promise<Card | undefined> => {
        const chosen = await room.askForCards(owner, {
          reason: 'qiaobian',
          candidates: [...owner.hand],
          min: 1,
          max: 1,
          purpose: 'cost',
          data: { phase: skipped },
        });
        const card = chosen?.[0];
        return card && chosen.length === 1 && owner.hand.some((each) => each.id === card.id) ? card : undefined;
      };
      const pay = async (card: Card): Promise<void> => {
        await room.discardCards(owner, [card], {
          reason: MoveReason.Discard,
          playerId: owner.name,
          skillName: 'qiaobian',
        });
        pendingSkip = skipped;
      };

      if (skipped === Phase.Judge || skipped === Phase.Discard) {
        const card = await pickCost();
        if (!card) return false;
        await pay(card);
        await room.notify(Notify.SkillUsed, {
          player: owner,
          skill: 'qiaobian',
          detail: { phase: 'skip', skipped, card },
        });
        return true;
      }

      if (skipped === Phase.Draw) {
        const targets = drawTargets(room);
        if (!targets.length) return false;
        const card = await pickCost();
        if (!card) return false;
        const chosen = await room.askForPlayersChosen(owner, targets, { min: 1, max: 2, reason: 'qiaobian' });
        if (!chosen || !chosen.length) return false;
        await pay(card);
        const stats: Array<{ target: Player; handBefore: number }> = [];
        for (const target of chosen) {
          if (!target.alive) continue;
          const handBefore = target.hand.length;
          const taken = room.rng.pick(target.hand);
          if (taken) {
            await obtainCard(room, owner, taken, {
              reason: MoveReason.GetCard,
              playerId: owner.name,
              skillName: 'qiaobian',
            });
          }
          stats.push({ target, handBefore });
        }
        await room.notify(Notify.SkillUsed, {
          player: owner,
          skill: 'qiaobian',
          detail: {
            phase: 'result',
            skipped,
            card,
            targets: stats.map((each) => ({
              target: each.target,
              handBefore: each.handBefore,
              handAfter: each.target.hand.length,
            })),
          },
        });
        return true;
      }

      // skipped === Phase.Play：移动场上一张牌（装备区 / 判定区）到另一名角色的合理位置
      const sources = movableSources(room);
      if (!sources.length) return false;
      const card = await pickCost();
      if (!card) return false;
      const from = await room.askForPlayerChosen(owner, sources, 'qiaobian-source');
      if (!from || !from.alive) return false;
      const visible = [...from.equips.values(), ...from.judgeZone];
      if (!visible.length) return false;
      const moved = await room.askForCardChosen(owner, {
        target: from,
        visible,
        handCount: 0,
        reason: 'qiaobian',
      });
      if (!moved || !visible.some((each) => each.id === moved.id)) return false;
      const fromEquip = [...from.equips.values()].some((each) => each.id === moved.id);
      const equipEntry = fromEquip ? equipOf(moved.objectName) : undefined;
      let destinations: Player[];
      if (fromEquip && equipEntry) {
        // 装备：只能移到对应槽位为空的其他角色（原主槽位被这张牌占着，天然不在候选里）
        destinations = room.players.filter((player) => player.alive && !player.equips.has(equipEntry.slot));
      } else {
        // 延时锦囊：目标判定区没有同名，且张郃未禁止指定该角色
        destinations = room.players.filter(
          (player) =>
            player.alive &&
            !player.containsTrick(moved.objectName) &&
            !room.isProhibited(owner, player, moved),
        );
      }
      if (!destinations.length) return false;
      const to = await room.askForPlayerChosen(owner, destinations, 'qiaobian-target');
      if (!to || !to.alive || !destinations.includes(to)) return false;
      await pay(card);
      const place = fromEquip ? Place.Equip : Place.DelayedTrick;
      await room.notify(Notify.SkillUsed, {
        player: owner,
        skill: 'qiaobian',
        detail: { phase: 'invoke', skipped, card, from, to, movedCard: moved, place },
      });
      if (fromEquip) {
        await moveCardsAtomic(room, {
          cardIds: [moved.id],
          from,
          to,
          toPlace: Place.Equip,
          reason: { reason: MoveReason.Transfer, playerId: owner.name, skillName: 'qiaobian' },
        });
        await room.notify(Notify.EquipChanged, { player: to, card: moved });
      } else {
        await moveCardsAtomic(room, {
          cardIds: [moved.id],
          from,
          to,
          toPlace: Place.DelayedTrick,
          reason: { reason: MoveReason.Transfer, playerId: owner.name, skillName: 'qiaobian' },
        });
        // 明确施动来源：实体【闪电】经巧变移动时不能由日志按牌名误判成「闪电传递」（G1-04）
        await room.notify(Notify.DelayedTrickMoved, { card: moved, from, to, reason: 'qiaobian' });
      }
      return true;
    },
  });
}

/** 批次 7 的一般技能工厂（挂进 general-skills 的 FACTORIES） */
export const BATCH7_SKILL_FACTORIES: Readonly<Record<string, (owner: Player) => TriggerSkill>> = {
  niepan,
  fangzhu,
  jushou,
  beige,
  duanchang,
  fangquan,
  qiaobian,
};
