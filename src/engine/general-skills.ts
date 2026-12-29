import { ACTIVE_SKILL_FACTORIES } from './active-skills';
import { BATCH6_SKILL_FACTORIES } from './batch6-skills';
import { BATCH7_SKILL_FACTORIES } from './batch7-skills';
import { BATCH8_SKILL_FACTORIES } from './batch8-skills';
import { getSubcards, isVirtualCard } from './card';
import { moveCardsAtomic, obtainCard } from './card-moves';
import { canSelectTarget } from './card-use';
import { defineSkill, Event } from './event';
import type { TriggerSkill } from './event';
import { judgeGood } from './judge';
import { expPatternOf } from './exp-pattern';
import { isSlashKey } from './player';
import type { Player } from './player';
import { Notify } from './presenter';
import { CardType, CardUseReason, Color, colorOf, DamageNature, EquipSlot, Frequency, HandlingMethod, MoveReason, Phase, Place, Suit } from './types';
import type {
  Card,
  CardAskedStruct,
  CardEffectStruct,
  CardUseStruct,
  CardsMoveOneTimeStruct,
  DamageStruct,
  DeathStruct,
  DrawNCardsStruct,
  JudgeStruct,
  PhaseChangeStruct,
} from './types';

/**
 * 已实装的一般武将技能（非主公技）。与 `lord-skills.ts` 同一套做法：**按持有者造实例**
 * （闭包捕获 owner），因为 `TriggerSkill` 拿不到「我属于谁」，而同步钩子只收到 `from`/`to`/`self`。
 *
 * 数据侧：`src/data/generals.json` 的 `skills` 数组列出该武将已实装的技能 key；
 * `general.ts` 的 `landGeneral` 通过 `grantGeneralSkills` 授予。没有列出的武将仍是白板。
 *
 * 来源：参照仓库 `src/package/standard-shu-generals.cpp`（Mashu 约 496-501、Tieqi 约 503-572、
 * Paoxiao 约 133-147）与 `lang/zh_CN/Package/StandardShuGeneral.lua` 的官方经典文本。按本项目
 * `TriggerSkill` 形状重写，不是移植。
 */

/** 参照 `Paoxiao::getResidueNum` 返回 1000；单回合不可能用尽，等价于无次数限制（与连弩的 99 同通道累加） */
const PAOXIAO_SLASH_LIMIT_EXTRA = 1000;

/**
 * 咆哮：**锁定技**，张飞使用【杀】无次数限制。
 *
 * 复用的就是诸葛连弩那条 `slashLimitExtra` 规则通道：`Player.canSlash` 与
 * `Slash.isAvailable` 都读 `1 + Room.correctSlashLimit(player)`，`Room.correctSlashLimit`
 * 把每个技能的额外值累加。只在持有者是张飞本人时返回大数；`slashCount` 仍只在出牌阶段
 * 记录主动使用的【杀】，响应/打出的【杀】走 `respondCard` 或 `ResponseUse` 不写历史。
 * 与连弩同时存在时两者相加（1000 + 99），仍然无限制；锁定技不问直接生效。
 */
function paoxiao(owner: Player): TriggerSkill {
  return defineSkill({
    name: 'paoxiao',
    events: [],
    frequency: Frequency.Compulsory,
    triggerable: () => [],
    slashLimitExtra: (self) => (self === owner ? PAOXIAO_SLASH_LIMIT_EXTRA : 0),
  });
}

/**
 * 马术：**锁定技**，持有者计算与其他角色的距离 -1。
 *
 * 只作用在「持有人 → 其他人」这个方向：`from === owner` 才减；别人到持有人不减。
 * 聚合由 `Room.correctDistance` 逐个技能累加，`Player.distanceTo` 最后仍钳到下限 1；
 * 与进攻马/防御马（同样走这个钩子）以及武器攻击范围（另一个钩子）自然叠加。
 */
function mashu(owner: Player): TriggerSkill {
  return defineSkill({
    name: 'mashu',
    events: [],
    frequency: Frequency.Compulsory,
    triggerable: () => [],
    distanceCorrect: (from) => (from === owner ? -1 : 0),
  });
}

/**
 * 铁骑：每当你使用【杀】指定一个目标后，你可以判定，若结果为红色，其不能使用【闪】
 * 响应此【杀】。
 *
 * 时点（批3复验修）：迁到 `SlashProceeding`（享乐/防具无效之后、求闪之前，与烈弓同一时点）；
 * 只认持有者自己使用的【杀】（`isSlashKey` 覆盖合法转化的虚拟【杀】，如丈八蛇矛）。
 * **逐目标独立询问、独立判定**：每个目标各触发一次；发动才 `room.judge`（reason `tieqi`），
 * 红色（♥/♦）把该目标记进 `use.extras.noJink`。`cards/basic.ts` 的【杀】结算读到它就不问
 * 【闪】——真实手牌【闪】、八卦阵等虚拟/装备响应、护驾同势力代出与 AI 应答一起被引擎挡住。
 *
 * 状态只挂在这一次用牌的 `extras` 上：别的【杀】、别的目标、别的牌各有自己的用牌上下文，
 * 互不影响，也不需要清理点。判定牌取自牌堆顶（`room.rng` 决定洗牌与牌堆顺序），同种子可复现。
 */
function tieqi(owner: Player): TriggerSkill {
  return defineSkill({
    name: 'tieqi',
    events: [Event.SlashProceeding],
    frequency: Frequency.Frequent,
    triggerable: (_ev, slash: CardEffectStruct, _room, target) => {
      if (target !== owner || slash.from !== owner) return [];
      if (slash.nullified) return [];
      if (!owner.alive || !slash.to.alive) return [];
      if (!isSlashKey(slash.card.objectName)) return [];
      return [owner];
    },
    // 逐个目标各触发一次 SlashProceeding；此处直接处理该目标（与 Chibi SlashProceed 同义）
    effect: async (_ev, slash: CardEffectStruct, room) => {
      const target = slash.to;
      if (slash.nullified || !target.alive) return false;
      const invoked = await room.askForSkillInvoke(owner, 'tieqi', { target, card: slash.card });
      if (!invoked) return false;

      await room.notify(Notify.SkillUsed, {
        player: owner,
        skill: 'tieqi',
        detail: { target, card: slash.card },
      });
      const judging: JudgeStruct = {
        who: owner,
        pattern: '.|red',
        good: true,
        reason: 'tieqi',
        target,
      };
      await room.judge(judging);
      const hit = judgeGood(judging, room);
      if (hit) {
        const extras = (slash.extras ??= {});
        extras.noJink = [...(extras.noJink ?? []), target];
        extras.noJinkBy = { ...(extras.noJinkBy ?? {}), [target.seat]: 'tieqi' };
      }
      await room.notify(Notify.SkillUsed, {
        player: owner,
        skill: 'tieqi',
        detail: { target, card: slash.card, hit },
      });
      // 返回 true 是「打断」语义，铁骑从不打断后续技能/结算
      return false;
    },
  });
}

/**
 * 反馈（司马懿）：每当你受到伤害后，可以获得伤害来源的一张牌（手牌或装备，不含判定区）。
 * 暗抽手牌由 `Room.askForCardChosen` 用 `room.rng` 随机取；日志只对装备写牌名，暗手牌不泄露。
 */
function fankui(owner: Player): TriggerSkill {
  return defineSkill({
    name: 'fankui',
    events: [Event.Damaged],
    frequency: Frequency.NotFrequent,
    triggerable: (_ev, damage: DamageStruct, _room, target) => {
      if (target !== owner) return [];
      const source = damage.from;
      if (!source) return [];
      return source.hand.length + source.equips.size > 0 ? [owner] : [];
    },
    cost: async (_ev, payload, room, askWho) => room.askForSkillInvoke(askWho, 'fankui', { source: (payload as DamageStruct).from }),
    effect: async (_ev, damage: DamageStruct, room, askWho) => {
      if (!askWho) return false;
      const source = damage.from;
      if (!source || source.hand.length + source.equips.size === 0) return false;
      const chosen = await room.askForCardChosen(owner, {
        target: source,
        visible: [...source.equips.values()],
        handCount: source.hand.length,
        reason: 'fankui',
      });
      if (!chosen) return false;
      const place = room.getCardPlace(chosen.id);
      await room.notify(Notify.SkillUsed, {
        player: owner,
        skill: 'fankui',
        detail: { target: source, place, ...(place !== Place.Hand ? { card: chosen } : {}) },
      });
      await obtainCard(room, owner, chosen, {
        reason: MoveReason.GetCard,
        playerId: owner.name,
        skillName: 'fankui',
      });
      return false;
    },
  });
}

/** 天妒（郭嘉）：自己的判定牌生效时可选立即获得（FinishJudge 时牌仍在判定暂存区；改判后拿最终牌） */
function tiandu(owner: Player): TriggerSkill {
  return defineSkill({
    name: 'tiandu',
    events: [Event.FinishJudge],
    frequency: Frequency.NotFrequent,
    triggerable: (_ev, judging: JudgeStruct, room, target) => {
      if (target !== owner || !judging.card) return [];
      return room.getCardPlace(judging.card.id) === Place.Judge ? [owner] : [];
    },
    cost: async (_ev, _payload, room, askWho) => room.askForSkillInvoke(askWho, 'tiandu'),
    effect: async (_ev, judging: JudgeStruct, room, askWho) => {
      const card = judging.card;
      if (!askWho || !card || room.getCardPlace(card.id) !== Place.Judge) return false;
      await room.notify(Notify.SkillUsed, { player: owner, skill: 'tiandu', detail: { card } });
      await obtainCard(room, owner, card, {
        reason: MoveReason.GetCard,
        playerId: owner.name,
        skillName: 'tiandu',
      });
      return false;
    },
  });
}

/** 奇才（黄月英）：锁定，使用任何锦囊无距离限制（trickDistanceLimit +1000，仅锦囊；供断粮等复用） */
function qicai(owner: Player): TriggerSkill {
  return defineSkill({
    name: 'qicai',
    events: [],
    frequency: Frequency.Compulsory,
    triggerable: () => [],
    trickDistanceLimit: (self, card) => (self === owner && card.type === CardType.Trick ? 1000 : 0),
  });
}

/** 空城（诸葛亮）：锁定，无手牌时不能成为【杀】或【决斗】的目标（经典禁止判据，非目标确认后取消） */
function kongcheng(owner: Player): TriggerSkill {
  return defineSkill({
    name: 'kongcheng',
    events: [],
    frequency: Frequency.Compulsory,
    triggerable: () => [],
    isProhibited: (_source, target, card) =>
      target === owner &&
      owner.hand.length === 0 &&
      (card === undefined || isSlashKey(card.objectName) || card.objectName === 'duel'),
  });
}

/** 谦逊（陆逊）：锁定，不能成为【顺手牵羊】或【乐不思蜀】的目标（经典禁止判据） */
function qianxun(owner: Player): TriggerSkill {
  return defineSkill({
    name: 'qianxun',
    events: [],
    frequency: Frequency.Compulsory,
    triggerable: () => [],
    isProhibited: (_source, target, card) =>
      target === owner && card !== undefined && (card.objectName === 'snatch' || card.objectName === 'indulgence'),
  });
}

/**
 * 帷幕（贾诩）：锁定，不能成为黑色锦囊牌的目标。照 Chibi `Weimu`：`TrickCard && isBlack() && !Collateral`。
 * 虚拟/延时锦囊按 `card.type === Trick` 与 `colorOf(card.suit)` 判；黑色闪电只能对自己使用，照参照也禁止。
 */
function weimu(owner: Player): TriggerSkill {
  return defineSkill({
    name: 'weimu',
    events: [],
    frequency: Frequency.Compulsory,
    triggerable: () => [],
    isProhibited: (source, target, card) => {
      if (target !== owner || card === undefined || card.type !== CardType.Trick) return false;
      // 有效颜色：小乔的黑桃牌（含红颜转化后的虚拟牌）视为红桃，不触发帷幕
      if (source.room.effectiveColor(card, source) !== Color.Black) return false;
      // Chibi 2011：Weimu 不挡 Collateral（其第一目标由 Collateral.targetFilter 单独排除贾诩）；
      // 桃园结义/五谷丰登是 GlobalEffect，按 Chibi 结算全场含贾诩
      if (card.objectName === 'collateral' || card.objectName === 'god_salvation' || card.objectName === 'amazing_grace') return false;
      return true;
    },
  });
}

/**
 * 烈弓（黄忠）：出牌阶段使用【杀】指定目标后，若目标手牌数 ≥ 黄忠体力 或 ≤ 黄忠攻击范围，
 * 可令其不能使用【闪】响应此【杀】。逐目标独立询问，复用 `UseExtras.noJink`（与铁骑同通道、同引擎封闪）。
 */
function liegong(owner: Player): TriggerSkill {
  return defineSkill({
    name: 'liegong',
    events: [Event.SlashProceeding],
    frequency: Frequency.Frequent,
    triggerable: (_ev, slash: CardEffectStruct, _room, target) => {
      if (target !== owner || slash.from !== owner) return [];
      if (slash.nullified) return [];
      if (!owner.alive || owner.phase !== Phase.Play) return [];
      if (!isSlashKey(slash.card.objectName)) return [];
      return [owner];
    },
    effect: async (_ev, slash: CardEffectStruct, room) => {
      const target = slash.to;
      if (!target.alive) return false;
      // 结算时点：雌雄双股剑弃牌/仁王盾无效判定之后，按目标当前手牌与黄忠当前状态现算
      const handCount = target.hand.length;
      const hp = owner.hp;
      const attackRange = owner.attackRange();
      const byHandGteHp = handCount >= hp;
      const byHandLteRange = handCount <= attackRange;
      if (!byHandGteHp && !byHandLteRange) return false;
      const data = { target, card: slash.card, handCount, hp, attackRange, byHandGteHp, byHandLteRange };
      if (!(await room.askForSkillInvoke(owner, 'liegong', data))) return false;
      await room.notify(Notify.SkillUsed, { player: owner, skill: 'liegong', detail: data });
      const extras = (slash.extras ??= {});
      extras.noJink = [...(extras.noJink ?? []), target];
      extras.noJinkBy = { ...(extras.noJinkBy ?? {}), [target.seat]: 'liegong' };
      return false;
    },
  });
}

/** 狂骨（魏延）：旧经典监听 DamageDone 预记距离（目标存活时算），Damage（来源侧，目标可已死）按实际伤害点数回复。 */
function kuanggu(owner: Player): TriggerSkill {
  const inRange = new WeakSet<object>();
  return defineSkill({
    name: 'kuanggu',
    events: [Event.DamageDone, Event.Damage],
    frequency: Frequency.Compulsory,
    triggerable: (ev, damage: DamageStruct) => {
      if (ev === Event.DamageDone) {
        if (damage.from === owner && owner.alive && damage.damage > 0 && owner.distanceTo(damage.to) <= 1) {
          inRange.add(damage);
        }
        return [];
      }
      return damage.from === owner && owner.alive && inRange.has(damage) ? [undefined] : [];
    },
    effect: async (_ev, damage: DamageStruct, room) => {
      if (damage.from !== owner || !owner.alive || !inRange.has(damage)) return false;
      inRange.delete(damage);
      const hpBefore = owner.hp;
      const recovered = Math.max(0, Math.min(damage.damage, owner.maxHp - hpBefore));
      await room.notify(Notify.SkillUsed, {
        player: owner,
        skill: 'kuanggu',
        detail: { target: damage.to, amount: recovered, recovered, hpBefore, hpAfter: hpBefore + recovered, damage: damage.damage },
      });
      await room.recover(owner, recovered, 'kuanggu');
      return false;
    },
  });
}

/** 武将技能（批1/2a，从冻结快照恢复的缺失代码块） */
function mengjin(owner: Player): TriggerSkill {
  return defineSkill({
    name: 'mengjin',
    events: [Event.SlashMissed],
    frequency: Frequency.NotFrequent,
    triggerable: (_ev, payload: CardEffectStruct, _room) =>
      payload.from === owner && payload.to.alive && payload.to.hand.length + payload.to.equips.size > 0
        ? [owner]
        : [],
    cost: async (_ev, _payload, room, askWho) => room.askForSkillInvoke(askWho, 'mengjin'),
    effect: async (_ev, payload: CardEffectStruct, room, askWho) => {
      if (!askWho) return false;
      const target = payload.to;
      if (!target.alive || target.hand.length + target.equips.size === 0) return false;
      await room.notify(Notify.SkillUsed, { player: owner, skill: 'mengjin', detail: { target } });
      const chosen = await room.askForCardChosen(owner, {
        target,
        visible: [...target.equips.values()],
        handCount: target.hand.length,
        reason: 'mengjin',
      });
      if (!chosen) return false;
      await room.discardCards(target, [chosen], {
        reason: MoveReason.Discard,
        playerId: owner.name,
        skillName: 'mengjin',
      });
      return false;
    },
  });
}

/** 英姿（周瑜）：摸牌阶段可选额外摸一张。只认 `DrawNCards.drawPhase`（无中/遗计/闭月等技能摸牌不带该标记） */
function yingzi(owner: Player): TriggerSkill {
  return defineSkill({
    name: 'yingzi',
    events: [Event.DrawNCards],
    frequency: Frequency.NotFrequent,
    triggerable: (_ev, payload: DrawNCardsStruct, _room, target) =>
      target === owner && payload.player === owner && payload.drawPhase === true && owner.alive ? [owner] : [],
    cost: async (_ev, _payload, room, askWho) => room.askForSkillInvoke(askWho, 'yingzi'),
    effect: async (_ev, payload: DrawNCardsStruct, room, askWho) => {
      if (!askWho) return false;
      await room.notify(Notify.SkillUsed, { player: owner, skill: 'yingzi' });
      payload.n += 1;
      return false;
    },
  });
}

/** 闭月（貂蝉）：结束阶段开始时可选摸一张牌 */
function biyue(owner: Player): TriggerSkill {
  return defineSkill({
    name: 'biyue',
    events: [Event.PhaseStart],
    frequency: Frequency.NotFrequent,
    triggerable: (_ev, _payload, _room, target) =>
      target === owner && owner.alive && owner.phase === Phase.Finish ? [owner] : [],
    cost: async (_ev, _payload, room, askWho) => room.askForSkillInvoke(askWho, 'biyue'),
    effect: async (_ev, _payload, room, askWho) => {
      if (!askWho) return false;
      await room.notify(Notify.SkillUsed, { player: owner, skill: 'biyue' });
      await room.drawCards(owner, 1);
      return false;
    },
  });
}

/**
 * 克己（吕蒙）：出牌阶段未使用或打出过任何【杀】时，可在进入弃牌阶段前选择跳过弃牌阶段。
 * 本回合用/打出【杀】（含虚拟杀）记在闭包里：PreCardUsed/CardResponded 且当时处于 Play；
 * 每个出牌阶段开始（PhaseChanging → Play，即使被乐不思蜀跳过也经过）重置。
 * 跳过走 PhaseChanging 返回 true + PhaseSkipping 确认（phase.ts 的现有事件跳过机制）。
 */
function keji(owner: Player): TriggerSkill {
  let usedSlash = false;
  let pendingSkip = false;
  return defineSkill({
    name: 'keji',
    events: [Event.PhaseChanging, Event.PhaseSkipping, Event.PreCardUsed, Event.CardResponded],
    frequency: Frequency.NotFrequent,
    triggerable: (ev, payload, _room, target) => {
      if (target !== owner) return [];
      if (ev === Event.PhaseChanging) {
        const change = payload as unknown as PhaseChangeStruct;
        if (change.to === Phase.Play) return [undefined];
        if (change.to === Phase.Discard && owner.alive && !usedSlash) return [owner];
        return [];
      }
      if (ev === Event.PhaseSkipping) {
        const change = payload as unknown as PhaseChangeStruct;
        return pendingSkip && change.to === Phase.Discard ? [undefined] : [];
      }
      if (ev === Event.PreCardUsed || ev === Event.CardResponded) {
        const use = payload as unknown as CardUseStruct;
        return use.from === owner && isSlashKey(use.card.objectName) && owner.phase === Phase.Play
          ? [undefined]
          : [];
      }
      return [];
    },
    effect: async (ev, payload, room, askWho) => {
      if (ev === Event.PhaseChanging) {
        const change = payload as unknown as PhaseChangeStruct;
        if (change.to === Phase.Play) {
          usedSlash = false;
          pendingSkip = false;
          return false;
        }
        if (change.to === Phase.Discard && askWho) {
          if (!(await room.askForSkillInvoke(owner, 'keji'))) return false;
          pendingSkip = true;
          await room.notify(Notify.SkillUsed, { player: owner, skill: 'keji' });
          return true;
        }
        return false;
      }
      if (ev === Event.PhaseSkipping) {
        if (pendingSkip) {
          pendingSkip = false;
          return true;
        }
        return false;
      }
      if (ev === Event.PreCardUsed || ev === Event.CardResponded) {
        usedSlash = true;
      }
      return false;
    },
  });
}


/** 旧经典延时锦囊 key（M1.5 新增兵粮寸断后追加）；集智只认非延时锦囊 */
const DELAYED_TRICK_KEYS = new Set(['indulgence', 'lightning', 'supply_shortage']);

function retrialCandidates(owner: Player, blackOnly: boolean): Card[] {
  const pool = blackOnly ? [...owner.hand, ...owner.equips.values()] : [...owner.hand];
  return pool.filter((card) => !blackOnly || colorOf(card.suit) === Color.Black);
}

/** 鬼才（司马懿：任意手牌）/ 鬼道（张角：手牌或装备区黑色牌）改判。AskForRetrial 按行动序逐人一次；retrial 后 judgeGood 现算。 */
function retrialSkill(name: 'guicai' | 'guidao', owner: Player, blackOnly: boolean): TriggerSkill {
  return defineSkill({
    name,
    events: [Event.AskForRetrial],
    frequency: Frequency.NotFrequent,
    triggerable: (_ev, judging: JudgeStruct, room, target) => {
      if (target !== owner || !judging.card) return [];
      if (room.getCardPlace(judging.card.id) !== Place.Judge) return [];
      return retrialCandidates(owner, blackOnly).length > 0 ? [owner] : [];
    },
    cost: async (_ev, judging: JudgeStruct, room, askWho) => {
      const candidates = retrialCandidates(owner, blackOnly);
      if (!candidates.length || !judging.card) return false;
      return room.askForSkillInvoke(askWho, name, {
        who: judging.who,
        reason: judging.reason,
        related: judging.target,
        pattern: judging.pattern,
        good: judging.good,
        currentCard: judging.card,
        candidates,
      });
    },
    effect: async (_ev, judging: JudgeStruct, room) => {
      const candidates = retrialCandidates(owner, blackOnly);
      const previous = judging.card;
      if (!candidates.length || !previous) return false;
      const chosen = await room.askForCard(owner, {
        pattern: blackOnly ? '.|black' : '.',
        prompt: name,
        candidates,
        method: 'use',
        context: {
          kind: 'retrial',
          target: judging.who,
          card: previous,
          skill: name,
          judgePattern: judging.pattern,
          judgeGood: judging.good,
          judgeReason: judging.reason,
          judgeRelated: judging.target,
        },
      });
      if (!chosen) return false;
      const fromPlace = room.getCardPlace(chosen.id);
      await room.retrial(chosen, owner, judging, name === 'guidao' ? 'player' : 'discard');
      await room.notify(Notify.SkillUsed, {
        player: owner,
        skill: name,
        detail: { previous, card: chosen, reason: judging.reason, who: judging.who, fromPlace },
      });
      return false;
    },
  });
}

function guicai(owner: Player): TriggerSkill {
  return retrialSkill('guicai', owner, false);
}

function guidao(owner: Player): TriggerSkill {
  return retrialSkill('guidao', owner, true);
}

function jianxiongCards(room: import('./room').Room, damage: DamageStruct): Card[] {
  const card = damage.card;
  if (!card) return [];
  if (isVirtualCard(card)) {
    const subs = getSubcards(card)
      .map((id) => room.getCard(id))
      .filter((each): each is Card => each !== undefined);
    return subs.length > 0 && subs.every((each) => room.getCardPlace(each.id) === Place.Table) ? subs : [];
  }
  return room.getCardPlace(card.id) === Place.Table ? [card] : [];
}

/** 奸雄（曹操）：受到伤害后可选获得造成伤害的牌（仍在处理区的实体牌；多子虚拟牌取仍在处理区的子牌）。 */
function jianxiong(owner: Player): TriggerSkill {
  return defineSkill({
    name: 'jianxiong',
    events: [Event.Damaged],
    frequency: Frequency.NotFrequent,
    triggerable: (_ev, damage: DamageStruct, room, target) =>
      target === owner && jianxiongCards(room, damage).length > 0 ? [owner] : [],
    cost: async (_ev, _payload, room, askWho) => room.askForSkillInvoke(askWho, 'jianxiong'),
    effect: async (_ev, damage: DamageStruct, room, askWho) => {
      if (!askWho) return false;
      const cards = jianxiongCards(room, damage);
      if (!cards.length) return false;
      await room.notify(Notify.SkillUsed, { player: owner, skill: 'jianxiong', detail: { cards } });
      for (const card of cards) {
        await obtainCard(room, owner, card, {
          reason: MoveReason.GetCard,
          playerId: owner.name,
          skillName: 'jianxiong',
        });
      }
      return false;
    },
  });
}

/** 刚烈（夏侯惇）：受伤后可选判定，非红桃则来源二选一（弃两张手牌 / 受夏侯惇 1 点伤害）；无手牌来源直接受伤。 */
function ganglie(owner: Player): TriggerSkill {
  return defineSkill({
    name: 'ganglie',
    events: [Event.Damaged],
    frequency: Frequency.NotFrequent,
    triggerable: (_ev, damage: DamageStruct, _room, target) => {
      if (target !== owner) return [];
      const source = damage.from;
      return source && source.alive ? [owner] : [];
    },
    cost: async (_ev, _payload, room, askWho) => room.askForSkillInvoke(askWho, 'ganglie'),
    effect: async (_ev, damage: DamageStruct, room, askWho) => {
      if (!askWho) return false;
      const source = damage.from;
      if (!source || !source.alive) return false;
      const judging: JudgeStruct = { who: owner, pattern: '.|heart', good: false, reason: 'ganglie' };
      await room.judge(judging);
      if (!judgeGood(judging, room)) return false; // 红桃：不生效
      let mode: 'discard' | 'damage' | 'forced-damage';
      if (source.hand.length >= 2) {
        const choice = await room.askForChoice(source, { skill: 'ganglie', choices: ['discard', 'damage'] });
        mode = choice === 'discard' ? 'discard' : 'damage';
      } else {
        mode = 'forced-damage';
      }
      await room.notify(Notify.SkillUsed, {
        player: owner,
        skill: 'ganglie',
        detail: { target: source, mode },
      });
      if (mode === 'discard') {
        const chosen = await room.askForDiscard(source, {
          count: 2,
          candidates: [...source.hand],
          reason: 'ganglie',
        });
        await room.discardCards(source, chosen, {
          reason: MoveReason.Discard,
          playerId: owner.name,
          skillName: 'ganglie',
        });
      } else {
        await room.damage({ from: owner, to: source, damage: 1, nature: DamageNature.Normal, chain: false });
      }
      return false;
    },
  });
}

/** 裸衣（许褚）：摸牌阶段可选少摸 1；标记持续到回合结束，期间使用【杀】/【决斗】造成的伤害 +1。 */
function luoyi(owner: Player): TriggerSkill {
  let active = false;
  return defineSkill({
    name: 'luoyi',
    events: [Event.DrawNCards, Event.DamageCaused, Event.TurnStart, Event.TurnEnd],
    frequency: Frequency.NotFrequent,
    triggerable: (ev, payload, _room, target) => {
      if (target !== owner) return [];
      if (ev === Event.TurnStart || ev === Event.TurnEnd) return [undefined];
      if (ev === Event.DrawNCards) {
        const draw = payload as unknown as DrawNCardsStruct;
        return draw.player === owner && draw.drawPhase === true && owner.alive ? [owner] : [];
      }
      if (ev === Event.DamageCaused) {
        const damage = payload as unknown as DamageStruct;
        if (damage.from !== owner || !active || !owner.alive || damage.damage <= 0) return [];
        if (damage.chain || damage.transferredFrom) return [];
        const card = damage.card;
        return card && (isSlashKey(card.objectName) || card.objectName === 'duel') ? [owner] : [];
      }
      return [];
    },
    effect: async (ev, payload, room, askWho) => {
      if (ev === Event.TurnStart || ev === Event.TurnEnd) {
        active = false;
        return false;
      }
      if (ev === Event.DrawNCards) {
        if (!(await room.askForSkillInvoke(owner, 'luoyi'))) return false;
        active = true;
        await room.notify(Notify.SkillUsed, { player: owner, skill: 'luoyi', detail: { phase: 'draw' } });
        const draw = payload as unknown as DrawNCardsStruct;
        draw.n = Math.max(0, draw.n - 1);
        return false;
      }
      if (ev === Event.DamageCaused) {
        if (!active || !askWho) return false;
        const damage = payload as unknown as DamageStruct;
        const before = damage.damage;
        damage.damage = before + 1;
        await room.notify(Notify.SkillUsed, {
          player: owner,
          skill: 'luoyi',
          detail: { card: damage.card, target: damage.to, before, after: damage.damage },
        });
      }
      return false;
    },
  });
}

/** 遗计（郭嘉，旧经典）：每受 1 点伤害，可选摸两张牌，再将这两张牌逐张交给任意角色（可为同一人/自己，未选自留）。 */

/** 遗计（郭嘉，旧经典）：每受 1 点伤害，可选摸两张牌，再将这两张牌逐张交给任意角色（可为同一人/自己，未选自留）。 */
function yiji(owner: Player): TriggerSkill {
  return defineSkill({
    name: 'yiji',
    events: [Event.Damaged],
    frequency: Frequency.NotFrequent,
    triggerable: (_ev, damage: DamageStruct, _room, target) =>
      target === owner && damage.damage > 0 ? [owner] : [],
    effect: async (_ev, damage: DamageStruct, room) => {
      const total = damage.damage;
      for (let point = 1; point <= total; point += 1) {
        if (!(await room.askForSkillInvoke(owner, 'yiji', { point, total }))) continue;
        await room.notify(Notify.SkillUsed, {
          player: owner,
          skill: 'yiji',
          detail: { phase: 'invoke', point, total },
        });
        const drawn = await room.drawCards(owner, 2);
        for (const card of drawn) {
          const recipients = room.players.filter((player) => player.alive);
          if (!recipients.length) {
            await room.notify(Notify.SkillUsed, { player: owner, skill: 'yiji', detail: { phase: 'give', to: owner, kept: true } });
            continue;
          }
          const chosen = await room.askForPlayerChosen(owner, recipients, 'yiji');
          const to = chosen && chosen.alive ? chosen : owner;
          if (to === owner) {
            await room.notify(Notify.SkillUsed, { player: owner, skill: 'yiji', detail: { phase: 'give', to: owner, kept: true } });
          } else {
            await room.notify(Notify.SkillUsed, { player: owner, skill: 'yiji', detail: { phase: 'give', to } });
            await obtainCard(room, to, card, {
              reason: MoveReason.Give,
              playerId: owner.name,
              skillName: 'yiji',
            });
          }
        }
      }
      return false;
    },
  });
}

/** 洛神（甄姬，旧经典）：准备阶段开始可选判定；黑色则立即获得此判定牌并可重复，红色或不愿继续则止。 */
function luoshen(owner: Player): TriggerSkill {
  return defineSkill({
    name: 'luoshen',
    events: [Event.PhaseStart, Event.FinishJudge],
    frequency: Frequency.NotFrequent,
    triggerable: (ev, payload, room, target) => {
      if (ev === Event.FinishJudge) {
        const judging = payload as unknown as JudgeStruct;
        return target === owner &&
          judging.reason === 'luoshen' &&
          judging.who === owner &&
          judging.card !== undefined &&
          room.getCardPlace(judging.card.id) === Place.Judge &&
          colorOf(judging.card.suit) === Color.Black
          ? [undefined]
          : [];
      }
      return target === owner && owner.alive && owner.phase === Phase.Start ? [owner] : [];
    },
    effect: async (ev, payload, room) => {
      if (ev === Event.FinishJudge) {
        const judging = payload as unknown as JudgeStruct;
        const card = judging.card;
        if (!card || colorOf(card.suit) !== Color.Black || room.getCardPlace(card.id) !== Place.Judge) return false;
        await room.notify(Notify.SkillUsed, { player: owner, skill: 'luoshen', detail: { phase: 'gain', card } });
        await obtainCard(room, owner, card, {
          reason: MoveReason.GetCard,
          playerId: owner.name,
          skillName: 'luoshen',
        });
        return false;
      }
      if (room.deck.length + room.discardPile.length === 0) return false;
      if (!(await room.askForSkillInvoke(owner, 'luoshen', { phase: 'invoke' }))) return false;
      await room.notify(Notify.SkillUsed, { player: owner, skill: 'luoshen', detail: { phase: 'invoke' } });
      for (;;) {
        if (!owner.alive) break;
        if (room.deck.length + room.discardPile.length === 0) break;
        const judging: JudgeStruct = { who: owner, pattern: '.|black', good: true, reason: 'luoshen' };
        await room.judge(judging);
        if (!judgeGood(judging, room)) break; // 红色：结束
        if (room.deck.length + room.discardPile.length === 0) break;
        if (!(await room.askForSkillInvoke(owner, 'luoshen', { phase: 'continue' }))) break;
      }
      return false;
    },
  });
}

/** 集智（黄月英，旧经典）：使用非延时类锦囊时（结算前）可选摸一张；含虚拟转化锦囊，不含乐不思蜀/闪电/未来延时牌。 */
function jizhi(owner: Player): TriggerSkill {
  return defineSkill({
    name: 'jizhi',
    events: [Event.CardUsed],
    frequency: Frequency.NotFrequent,
    triggerable: (_ev, use: CardUseStruct, _room, target) =>
      target === owner &&
      use.from === owner &&
      use.card.type === CardType.Trick &&
      !DELAYED_TRICK_KEYS.has(use.card.objectName)
        ? [owner]
        : [],
    cost: async (_ev, _payload, room, askWho) => room.askForSkillInvoke(askWho, 'jizhi'),
    effect: async (_ev, use: CardUseStruct, room, askWho) => {
      if (!askWho) return false;
      await room.notify(Notify.SkillUsed, { player: owner, skill: 'jizhi', detail: { card: use.card } });
      await room.drawCards(owner, 1);
      return false;
    },
  });
}

/** 节命（荀彧）：每受 1 点伤害，可选一名存活角色，将手牌补至 min(体力上限,5)；逐点独立询问。 */
function jieming(owner: Player): TriggerSkill {
  return defineSkill({
    name: 'jieming',
    events: [Event.Damaged],
    frequency: Frequency.NotFrequent,
    triggerable: (_ev, damage: DamageStruct, room, target) =>
      target === owner &&
      damage.damage > 0 &&
      room.players.some((player) => player.alive && player.hand.length < Math.min(player.maxHp, 5))
        ? [owner]
        : [],
    effect: async (_ev, damage: DamageStruct, room) => {
      const total = damage.damage;
      for (let point = 1; point <= total; point += 1) {
        const candidates = room.players.filter((player) => player.alive && player.hand.length < Math.min(player.maxHp, 5));
        if (!candidates.length) break;
        if (!(await room.askForSkillInvoke(owner, 'jieming', { point, total }))) continue;
        const chosen = await room.askForPlayerChosen(owner, candidates, 'jieming');
        if (!chosen || !chosen.alive) continue;
        const cap = Math.min(chosen.maxHp, 5);
        const count = cap - chosen.hand.length;
        if (count <= 0) continue;
        const handBefore = chosen.hand.length;
        await room.notify(Notify.SkillUsed, {
          player: owner,
          skill: 'jieming',
          detail: { target: chosen, count, handBefore, handAfter: handBefore + count },
        });
        await room.drawCards(chosen, count);
      }
      return false;
    },
  });
}

/** 雷击（张角）：使用或打出一张【闪】时（CardResponded，含八卦阵虚拟闪）可选令一名存活角色判定，黑桃则张角对其造成 2 点雷电伤害。 */
function leiji(owner: Player): TriggerSkill {
  return defineSkill({
    name: 'leiji',
    events: [Event.CardResponded],
    frequency: Frequency.NotFrequent,
    triggerable: (_ev, use: CardUseStruct, _room, target) =>
      target === owner && use.from === owner && use.card.objectName === 'jink' ? [owner] : [],
    effect: async (_ev, _use: CardUseStruct, room) => {
      const targets = room.players.filter((player) => player.alive);
      if (!targets.length) return false;
      if (!(await room.askForSkillInvoke(owner, 'leiji', { targets }))) return false;
      const chosen = await room.askForPlayerChosen(owner, targets, 'leiji');
      if (!chosen || !chosen.alive) return false;
      await room.notify(Notify.SkillUsed, { player: owner, skill: 'leiji', detail: { target: chosen } });
      const judging: JudgeStruct = { who: chosen, pattern: '.|spade', good: true, reason: 'leiji' };
      await room.judge(judging);
      if (!judgeGood(judging, room)) return false;
      if (chosen.alive) {
        await room.damage({ from: owner, to: chosen, damage: 2, nature: DamageNature.Thunder, chain: false });
      }
      return false;
    },
  });
}


/** 红颜（小乔）：锁定技，你的黑桃牌均视为红桃牌。有效花色由 Room.effectiveSuit/effectiveColor 按持有者/判定者现算；本技能只提供锁定标记。 */
function hongyan(owner: Player): TriggerSkill {
  void owner;
  return defineSkill({
    name: 'hongyan',
    events: [],
    frequency: Frequency.Compulsory,
    triggerable: () => [],
  });
}

/** 行殇（曹丕）：其他角色死亡时（Death 在 bury 前），可选获得死者的手牌、装备区、判定区所有牌。 */
function xingshang(owner: Player): TriggerSkill {
  const hasCards = (victim: Player) => victim.hand.length + victim.equips.size + victim.judgeZone.length > 0;
  return defineSkill({
    name: 'xingshang',
    events: [Event.Death],
    frequency: Frequency.NotFrequent,
    triggerable: (_ev, death: DeathStruct, _room, target) =>
      target === owner && owner.alive && death.who !== owner && hasCards(death.who) ? [owner] : [],
    cost: async (_ev, _payload, room, askWho) => room.askForSkillInvoke(askWho, 'xingshang'),
    effect: async (_ev, death: DeathStruct, room, askWho) => {
      if (!askWho) return false;
      const victim = death.who;
      if (victim === owner || !hasCards(victim)) return false;
      const hand = [...victim.hand];
      const equips = [...victim.equips.values()];
      const judgeZone = [...victim.judgeZone];
      await room.notify(Notify.SkillUsed, {
        player: owner,
        skill: 'xingshang',
        detail: { target: victim, handCount: hand.length, equips, judgeZone },
      });
      for (const card of [...hand, ...equips]) {
        await obtainCard(room, owner, card, {
          reason: MoveReason.GetCard,
          playerId: owner.name,
          skillName: 'xingshang',
        });
      }
      for (const card of judgeZone) {
        if (isVirtualCard(card)) {
          // 国色虚拟乐（P4B-02）/断粮虚拟兵粮：从虚拟延时保留区取出实体子牌交给曹丕，而不是按虚拟牌通用取牌。
          // DL-02：先摘除死者判定区的虚拟本体并登记离开，bury 的遗牌快照才不会再把它当作「进弃牌堆」。
          victim.removeCard(card.id, Place.DelayedTrick);
          room.setCardMapping(card.id, undefined, Place.DiscardPile);
          const released = await room.releaseVirtualDelayedSubcards(
            card,
            { to: owner, toPlace: Place.Hand },
            { reason: MoveReason.GetCard, playerId: owner.name, skillName: 'xingshang' },
          );
          if (released.length) {
            await room.notify(Notify.CardsObtained, {
              player: owner,
              cards: released,
              from: victim,
              place: Place.DelayedTrick,
              reason: MoveReason.GetCard,
              skill: 'xingshang',
              virtualCard: card,
            });
          }
        } else {
          await obtainCard(room, owner, card, {
            reason: MoveReason.GetCard,
            playerId: owner.name,
            skillName: 'xingshang',
          });
        }
      }
      return false;
    },
  });
}

/** 枭姬（孙尚香）：每失去一张装备区里的牌（CardsMoveOneTime fromPlaces 含 Equip），逐张可选摸两张；失去手牌/判定区不触发。 */
function xiaoji(owner: Player): TriggerSkill {
  const lostEquip = (move: CardsMoveOneTimeStruct) =>
    move.from === owner && owner.alive ? move.fromPlaces.filter((place) => place === Place.Equip).length : 0;
  return defineSkill({
    name: 'xiaoji',
    events: [Event.CardsMoveOneTime],
    frequency: Frequency.NotFrequent,
    triggerable: (_ev, move: CardsMoveOneTimeStruct) => (lostEquip(move) > 0 ? [owner] : []),
    effect: async (_ev, move: CardsMoveOneTimeStruct, room) => {
      const total = lostEquip(move);
      for (let index = 1; index <= total; index += 1) {
        if (!(await room.askForSkillInvoke(owner, 'xiaoji', { index, total }))) continue;
        await room.notify(Notify.SkillUsed, { player: owner, skill: 'xiaoji', detail: { index, total } });
        await room.drawCards(owner, 2);
      }
      return false;
    },
  });
}

/** 连营（陆逊，旧经典 Chibi）：每失去最后一张手牌后，可选立即摸一张；一次事件多张最后手牌只触发一次；摸牌事件不自触发。 */
function lianying(owner: Player): TriggerSkill {
  const lostLastHand = (move: CardsMoveOneTimeStruct) =>
    owner.alive &&
    move.from === owner &&
    owner.hand.length === 0 &&
    move.fromPlaces.some((place) => place === Place.Hand);
  return defineSkill({
    name: 'lianying',
    events: [Event.CardsMoveOneTime],
    frequency: Frequency.NotFrequent,
    triggerable: (_ev, move: CardsMoveOneTimeStruct) => (lostLastHand(move) ? [owner] : []),
    cost: async (_ev, _payload, room, askWho) => room.askForSkillInvoke(askWho, 'lianying'),
    effect: async (_ev, _payload, room, askWho) => {
      if (!askWho) return false;
      await room.notify(Notify.SkillUsed, { player: owner, skill: 'lianying', detail: {} });
      await room.drawCards(owner, 1);
      return false;
    },
  });
}


/** 张辽突袭：摸牌阶段放弃摸牌，选 1–2 名有手牌的其他角色各随机暗抽一张。PhaseStart(Draw) 返回 true 跳过默认摸牌。 */
function tuxi(owner: Player): TriggerSkill {
  const targetsFor = (room: import('./room').Room) =>
    room.players.filter((p) => p !== owner && p.alive && p.hand.length > 0);
  return defineSkill({
    name: 'tuxi',
    events: [Event.PhaseStart],
    frequency: Frequency.NotFrequent,
    triggerable: (_ev, _payload, room, target) =>
      target === owner && owner.alive && owner.phase === Phase.Draw && targetsFor(room).length > 0 ? [owner] : [],
    effect: async (_ev, _payload, room) => {
      const candidates = targetsFor(room);
      if (!candidates.length) return false;
      if (!(await room.askForSkillInvoke(owner, 'tuxi'))) return false;
      const chosen = await room.askForPlayersChosen(owner, candidates, { min: 1, max: 2, reason: 'tuxi' });
      if (!chosen || chosen.length === 0) return false;
      const stats = chosen.map((target) => ({ target, handBefore: target.hand.length }));
      await room.notify(Notify.SkillUsed, { player: owner, skill: 'tuxi', detail: { targets: stats } });
      for (const target of chosen) {
        const card = room.rng.pick(target.hand);
        if (!card) continue;
        await obtainCard(room, owner, card, { reason: MoveReason.GetCard, playerId: owner.name, skillName: 'tuxi' });
      }
      await room.notify(Notify.SkillUsed, {
        player: owner,
        skill: 'tuxi',
        detail: { phase: 'result', targets: stats.map((s) => ({ target: s.target, handBefore: s.handBefore, handAfter: s.target.hand.length })) },
      });
      return true;
    },
  });
}

/** 夏侯渊神速：PhaseChanging 拦截两项——①跳判定+摸牌，②弃一张装备（手牌或装备区）跳 PLAY；每项各视为使用一张无视距离的虚拟【杀】（不占实体杀次数）。 */
function shensu(owner: Player): TriggerSkill {
  let usedOption1 = false;
  let usedOption2 = false;
  let pendingSkip: Phase | undefined;
  const equipsOf = () => [...owner.hand.filter((c) => c.type === CardType.Equip), ...owner.equips.values()];
  const makeSlash = (room: import('./room').Room): Card => {
    const card = room.createVirtualCard('slash', CardType.Basic, []);
    card.ignoreDistance = true;
    return card;
  };
  const legalTargets = (room: import('./room').Room, card: Card) =>
    [...room.players]
      .filter((p) => p !== owner && p.alive && canSelectTarget(room, owner, card, [], p))
      .sort((a, b) => room.players.indexOf(a) - room.players.indexOf(b));
  return defineSkill({
    name: 'shensu',
    events: [Event.TurnStart, Event.PhaseChanging, Event.PhaseSkipping],
    frequency: Frequency.NotFrequent,
    triggerable: (ev, payload, room, target) => {
      if (target !== owner) return [];
      if (ev === Event.TurnStart) return [undefined];
      if (ev === Event.PhaseSkipping) return pendingSkip !== undefined && (payload as PhaseChangeStruct).to === pendingSkip ? [undefined] : [];
      if (ev !== Event.PhaseChanging || !owner.alive) return [];
      const change = payload as PhaseChangeStruct;
      // 已被硬跳过的阶段（乐不思蜀 skipPhase(Play)）不再给神速机会：Chibi 的 skip 把阶段从
      // 阶段表移除，PhaseChanging 根本不会到达该阶段。只修神速局部（不动 Keji 的 PhaseChanging）
      if (owner.skippedPhases.has(change.to)) return [];
      if (change.to === Phase.Judge && !usedOption1) {
        const card = room.createVirtualCard('slash', CardType.Basic, []);
        card.ignoreDistance = true;
        return legalTargets(room, card).length > 0 ? [owner] : [];
      }
      if (change.to === Phase.Play && !usedOption2 && equipsOf().length > 0) {
        const card = room.createVirtualCard('slash', CardType.Basic, []);
        card.ignoreDistance = true;
        return legalTargets(room, card).length > 0 ? [owner] : [];
      }
      return [];
    },
    effect: async (ev, payload, room) => {
      if (ev === Event.TurnStart) {
        usedOption1 = false;
        usedOption2 = false;
        pendingSkip = undefined;
        return false;
      }
      if (ev === Event.PhaseSkipping) {
        pendingSkip = undefined;
        return true;
      }
      if (ev !== Event.PhaseChanging || !owner.alive) return false;
      const change = payload as PhaseChangeStruct;
      if (owner.skippedPhases.has(change.to)) return false;
      if (change.to === Phase.Judge && !usedOption1) {
        const card = makeSlash(room);
        const targets = legalTargets(room, card);
        if (!targets.length) return false;
        if (!(await room.askForSkillInvoke(owner, 'shensu', { option: 1, targets }))) return false;
        const target = await room.askForPlayerChosen(owner, targets, 'shensu');
        if (!target || !target.alive) return false;
        usedOption1 = true;
        pendingSkip = Phase.Judge;
        owner.skipPhase(Phase.Draw);
        await room.notify(Notify.SkillUsed, { player: owner, skill: 'shensu', detail: { option: 1, target, card } });
        await room.useCard({ from: owner, card, to: [target], reason: CardUseReason.ResponseUse });
        return true;
      }
      if (change.to === Phase.Play && !usedOption2) {
        const equips = equipsOf();
        if (!equips.length) return false;
        const card = makeSlash(room);
        const targets = legalTargets(room, card);
        if (!targets.length) return false;
        if (!(await room.askForSkillInvoke(owner, 'shensu', { option: 2, targets, equipCount: equips.length }))) return false;
        const target = await room.askForPlayerChosen(owner, targets, 'shensu');
        if (!target || !target.alive) return false;
        const chosen = await room.askForDiscard(owner, { count: 1, candidates: equips, reason: 'shensu' });
        const discarded = chosen[0];
        if (chosen.length !== 1 || !discarded || !equips.some((c) => c.id === discarded.id)) return false;
        await room.discardCards(owner, [discarded], { reason: MoveReason.Discard, playerId: owner.name, skillName: 'shensu' });
        usedOption2 = true;
        pendingSkip = Phase.Play;
        await room.notify(Notify.SkillUsed, { player: owner, skill: 'shensu', detail: { option: 2, target, card, discarded } });
        await room.useCard({ from: owner, card, to: [target], reason: CardUseReason.ResponseUse });
        return true;
      }
      return false;
    },
  });
}

/** 刘禅享乐（旧经典 Chibi）：其他角色使用【杀】指定你为目标时，须弃一张基本牌，否则此【杀】对你无效。
 * 时点：Chibi 的 `CardEffected`（priority 2 高于 GameRule 0，先于雌雄双股剑/仁王盾/SlashEffected）。
 * 无效时返回 true 截断本目标的后续 CardEffected 技能（DoubleSword 不再询问/摸牌）。 */
function xiangle(owner: Player): TriggerSkill {
  return defineSkill({
    name: 'xiangle',
    events: [Event.CardEffected],
    frequency: Frequency.Compulsory,
    priority: 10,
    triggerable: (_ev, slug: CardEffectStruct, _room, target) =>
      target === owner && slug.to === owner && slug.from !== owner && owner.alive && slug.from.alive && !slug.nullified && isSlashKey(slug.card.objectName) ? [undefined] : [],
    effect: async (_ev, slash: CardEffectStruct, room) => {
      const attacker = slash.from;
      if (!attacker.alive || slash.nullified) return false;
      const basics = attacker.hand.filter((c) => c.type === CardType.Basic);
      if (!basics.length) {
        slash.nullified = true;
        await room.notify(Notify.SkillUsed, { player: owner, skill: 'xiangle', detail: { target: attacker, mode: 'no-basic', card: slash.card } });
        return true;
      }
      const choice = await room.askForChoice(attacker, { skill: 'xiangle', choices: ['discard', 'giveUp'], data: { owner } });
      if (choice === 'discard') {
        const chosen = await room.askForDiscard(attacker, { count: 1, candidates: basics, reason: 'xiangle' });
        const card = chosen[0];
        if (chosen.length === 1 && card && basics.some((c) => c.id === card.id)) {
          await room.discardCards(attacker, [card], { reason: MoveReason.Discard, playerId: owner.name, skillName: 'xiangle' });
          await room.notify(Notify.SkillUsed, { player: owner, skill: 'xiangle', detail: { target: attacker, mode: 'discard', card, slash: slash.card } });
          return false;
        }
      }
      slash.nullified = true;
      await room.notify(Notify.SkillUsed, { player: owner, skill: 'xiangle', detail: { target: attacker, mode: 'nullified', card: slash.card } });
      return true;
    },
  });
}

/** 贾诩完杀：锁定标记；实际求桃资格过滤在 dying.ts（仅贾诩回合、贾诩存活时生效）。 */
function wansha(owner: Player): TriggerSkill {
  void owner;
  return defineSkill({ name: 'wansha', events: [], frequency: Frequency.Compulsory, triggerable: () => [] });
}

/** 孟获祸首：锁定，南蛮入侵对其无效；来源改写由 cards/tricks.ts 在结算南蛮伤害时查询本技能。 */
function huoshou(owner: Player): TriggerSkill {
  return defineSkill({
    name: 'huoshou',
    events: [],
    frequency: Frequency.Compulsory,
    triggerable: () => [],
    isProhibited: (_source, target, card) => target === owner && card?.objectName === 'savage_assault',
  });
}

/** 孟获再起：摸牌阶段若已受伤，放弃摸牌，亮出牌堆顶 X 张（已损体力），红桃回血并弃置，其余入手。 */
function zaiqi(owner: Player): TriggerSkill {
  return defineSkill({
    name: 'zaiqi',
    events: [Event.PhaseStart],
    frequency: Frequency.NotFrequent,
    triggerable: (_ev, _payload, _room, target) => target === owner && owner.alive && owner.phase === Phase.Draw && owner.maxHp > owner.hp ? [owner] : [],
    effect: async (_ev, _payload, room) => {
      if (owner.maxHp <= owner.hp) return false;
      if (!(await room.askForSkillInvoke(owner, 'zaiqi'))) return false;
      const x = owner.maxHp - owner.hp;
      const cards = room.takeFromDrawPile(x);
      const revealed = cards.length;
      await room.notify(Notify.SkillUsed, { player: owner, skill: 'zaiqi', detail: { phase: 'invoke', x, revealed } });
      await room.notify(Notify.CardsRevealed, { cards: [...cards], by: owner, reason: 'zaiqi' });
      const hearts = cards.filter((c) => c.suit === Suit.Heart);
      const others = cards.filter((c) => c.suit !== Suit.Heart);
      const hpBefore = owner.hp;
      if (hearts.length) {
        await moveCardsAtomic(room, {
          cardIds: hearts.map((c) => c.id),
          toPlace: Place.DiscardPile,
          reason: { reason: MoveReason.Discard, playerId: owner.name, skillName: 'zaiqi' },
        });
        await room.recover(owner, hearts.length, 'zaiqi');
      }
      for (const card of others) {
        await obtainCard(room, owner, card, { reason: MoveReason.GetCard, playerId: owner.name, skillName: 'zaiqi' });
      }
      await room.notify(Notify.SkillUsed, {
        player: owner,
        skill: 'zaiqi',
        detail: { phase: 'result', x, revealed, cards: [...cards], hearts: hearts.length, recovered: owner.hp - hpBefore, gained: others.length },
      });
      return true;
    },
  });
}

/** 祝融巨象：南蛮入侵对其无效；其他角色使用的南蛮结算完毕进入弃牌堆时（CardFinished 后）立即获得。 */
function juxiang(owner: Player): TriggerSkill {
  return defineSkill({
    name: 'juxiang',
    events: [Event.CardFinished],
    frequency: Frequency.Compulsory,
    triggerable: (_ev, use: CardUseStruct, room) =>
      use.card.objectName === 'savage_assault' &&
      use.from !== owner &&
      owner.alive &&
      room.getCardPlace(use.card.id) === Place.DiscardPile
        ? [undefined]
        : [],
    effect: async (_ev, use: CardUseStruct, room) => {
      if (use.card.objectName !== 'savage_assault' || use.from === owner || !owner.alive) return false;
      if (room.getCardPlace(use.card.id) !== Place.DiscardPile) return false;
      await room.notify(Notify.SkillUsed, { player: owner, skill: 'juxiang', detail: { card: use.card } });
      await obtainCard(room, owner, use.card, { reason: MoveReason.GetCard, playerId: owner.name, skillName: 'juxiang' });
      return false;
    },
    isProhibited: (_source, target, card) => target === owner && card?.objectName === 'savage_assault',
  });
}

/** 孙坚英魂：准备阶段开始若已受伤，可选令一名其他存活角色摸X弃1（dxt1）或摸1弃X（d1tx），X=已损失体力。 */
function yinghun(owner: Player): TriggerSkill {
  const lost = () => Math.max(0, owner.maxHp - owner.hp);
  return defineSkill({
    name: 'yinghun',
    events: [Event.PhaseStart],
    frequency: Frequency.NotFrequent,
    triggerable: (_ev, _payload, room, target) =>
      target === owner &&
      owner.alive &&
      owner.phase === Phase.Start &&
      lost() > 0 &&
      room.players.some((p) => p !== owner && p.alive)
        ? [owner]
        : [],
    effect: async (_ev, _payload, room) => {
      const x = lost();
      if (x <= 0 || !owner.alive) return false;
      const others = room.players.filter((p) => p !== owner && p.alive);
      if (!others.length) return false;
      if (!(await room.askForSkillInvoke(owner, 'yinghun', { x }))) return false;
      const target = await room.askForPlayerChosen(owner, others, 'yinghun');
      if (!target || !target.alive) return false;
      let mode: 'dxt1' | 'd1tx';
      if (x === 1) mode = 'dxt1';
      else {
        const chosen = await room.askForChoice(owner, { skill: 'yinghun', choices: ['dxt1', 'd1tx'], data: { target, x } });
        mode = chosen === 'd1tx' ? 'd1tx' : 'dxt1';
      }
      const drawCount = mode === 'dxt1' ? x : 1;
      const discardWanted = mode === 'dxt1' ? 1 : x;
      await room.notify(Notify.SkillUsed, { player: owner, skill: 'yinghun', detail: { target, x, mode, drawCount, discardWanted } });
      await room.drawCards(target, drawCount);
      // Chibi thicket.cpp:346,354-361：全分支 include_equip=true，d1tx 用 getCardCount(true) 计手牌+装备
      const discardable = target.discardableCards();
      const actualDiscard = Math.min(discardWanted, discardable.length);
      if (actualDiscard > 0) {
        const chosen = await room.askForDiscard(target, { count: actualDiscard, candidates: discardable, reason: 'yinghun' });
        await room.discardCards(target, chosen, { reason: MoveReason.Discard, playerId: owner.name, skillName: 'yinghun' });
      }
      await room.notify(Notify.SkillUsed, {
        player: owner,
        skill: 'yinghun',
        detail: { target, x, mode, drawCount, discardCount: actualDiscard, phase: 'result' },
      });
      return false;
    },
  });
}


/** 通用 ViewAs 模板：声明转化目标/源牌范围/时机；同一实例驱动响应 CardAsked（子牌选择经askForDiscard，无重入）、出牌阶段 extraUsableCards 与 canProvide 预筛。 */
interface ViewAsVariant {
  targetName: string;
  targetType: CardType;
  source: 'hand' | 'equipIncluded';
  filter: (card: Card, room: import('./room').Room, owner: Player) => boolean;
  play?: boolean;
  response?: boolean;
  methods?: Array<'use' | 'response'>;
  condition?: (owner: Player, room: import('./room').Room) => boolean;
}
const VIEW_AS_PROBE = (variant: ViewAsVariant, pattern: string): boolean =>
  expPatternOf(pattern).match({ id: -1, objectName: variant.targetName, type: variant.targetType, suit: Suit.Heart, number: 1 });

function viewAsSkill(owner: Player, name: string, variants: ViewAsVariant[]): TriggerSkill {
  const eligible = (room: import('./room').Room, variant: ViewAsVariant): Card[] => {
    const pool = variant.source === 'equipIncluded' ? [...owner.hand, ...owner.equips.values()] : [...owner.hand];
    return pool.filter((card) => {
      if (!variant.filter(card, room, owner)) return false;
      // 武圣：装备区的红诸葛连弩本身不能靠它自己提供的次数豁免当杀（Chibi viewFilter 特判）
      if (
        variant.targetName === 'slash' &&
        card.objectName === 'Crossbow' &&
        owner.equips.get(EquipSlot.Weapon)?.id === card.id
      ) {
        return owner.canSlashWithoutCrossbow();
      }
      return true;
    });
  };
  const matchVariant = (payload: CardAskedStruct, room: import('./room').Room): ViewAsVariant | undefined =>
    variants.find(
      (variant) =>
        variant.response === true &&
        (variant.methods ?? ['response']).includes(payload.method) &&
        VIEW_AS_PROBE(variant, payload.pattern) &&
        (!variant.condition || variant.condition(owner, room)) &&
        eligible(room, variant).length > 0,
    );
  return defineSkill({
    name,
    events: [Event.CardAsked],
    frequency: Frequency.NotFrequent,
    triggerable: (_ev, payload: CardAskedStruct, room) => (payload.player === owner && matchVariant(payload, room) ? [owner] : []),
    cost: async (_ev, payload: CardAskedStruct, room, askWho) => {
      const variant = matchVariant(payload, room);
      if (!variant) return false;
      const hasReal = owner.hand.some((card) => expPatternOf(payload.pattern).match(card));
      const data: Record<string, unknown> = { askedPattern: payload.pattern, hasReal, targetName: variant.targetName };
      const ctx = payload.context;
      // 受益者上下文（求桃/护驾/激将/黄天）：AI 据此拒绝用转化牌救敌方或资助敌方主公（V1-4）
      if (ctx && (ctx.kind === 'rescue' || ctx.kind === 'liege' || ctx.kind === 'tribute') && ctx.target) {
        data.beneficiary = ctx.target;
      }
      // 无懈上下文（公开事实：谁对谁用了什么牌）：AI 看破与真无懈共用方向判定（V1-3）
      if (ctx?.kind === 'nullify') {
        data.context = { kind: 'nullify', from: ctx.from, target: ctx.target, cardName: ctx.card?.objectName };
      }
      return room.askForSkillInvoke(askWho, name, data);
    },
    effect: async (_ev, payload: CardAskedStruct, room) => {
      const variant = matchVariant(payload, room);
      if (!variant) return false;
      const candidates = eligible(room, variant);
      if (!candidates.length) return false;
      // 选的是「源牌」（将当作虚拟牌打出），不是弃置；取消（空数组）即放弃本次转化
      const chosen = await room.askForDiscard(owner, {
        count: 1,
        candidates,
        reason: name,
        purpose: 'viewAs',
        asCard: variant.targetName,
        allowCancel: true,
      });
      const card = chosen[0];
      if (!card || chosen.length !== 1 || !candidates.some((c) => c.id === card.id)) return false;
      const virtual = room.createVirtualCard(variant.targetName, variant.targetType, [card]);
      virtual.viewAsSkill = name;
      payload.provided = virtual;
      payload.providedBySkill = name;
      return true;
    },
    extraUsableCards: (room, player) => {
      if (player !== owner || !owner.alive || owner.phase !== Phase.Play) return [];
      const out: Card[] = [];
      for (const variant of variants) {
        if (!variant.play || (variant.condition && !variant.condition(owner, room))) continue;
        for (const card of eligible(room, variant)) {
          const virtual = room.createVirtualCard(variant.targetName, variant.targetType, [card]);
          virtual.viewAsSkill = name;
          out.push(virtual);
        }
      }
      return out;
    },
    // 借刀杀人/青龙偃月刀等「求某牌型使用」窗口：不受 phase Play 限制，按牌型表达式匹配 variant
    useCandidatesFor: (room, player, pattern) => {
      if (player !== owner || !owner.alive) return [];
      const out: Card[] = [];
      for (const variant of variants) {
        if (variant.response !== true && variant.play !== true) continue;
        if (!VIEW_AS_PROBE(variant, pattern)) continue;
        if (variant.condition && !variant.condition(owner, room)) continue;
        for (const card of eligible(room, variant)) {
          const virtual = room.createVirtualCard(variant.targetName, variant.targetType, [card]);
          virtual.viewAsSkill = name;
          // 借刀/青龙等「被迫用牌」窗口：与最终 useCard 的禁限校验保持一致——
          // 天义没赢后「不能使用【杀】」同样挡掉武圣/龙胆等转化出的虚拟【杀】候选（B1-F1）
          if (player.isCardLimited(virtual, HandlingMethod.Use)) continue;
          out.push(virtual);
        }
      }
      return out;
    },
    canProvide: (room, player, pattern) =>
      player === owner &&
      variants.some(
        (variant) =>
          variant.response === true &&
          VIEW_AS_PROBE(variant, pattern) &&
          (!variant.condition || variant.condition(owner, room)) &&
          eligible(room, variant).length > 0,
      ),
  });
}

function qingguo(owner: Player): TriggerSkill {
  return viewAsSkill(owner, 'qingguo', [
    { targetName: 'jink', targetType: CardType.Basic, source: 'hand', filter: (c, room, o) => room.effectiveColor(c, o) === Color.Black, response: true },
  ]);
}
function wusheng(owner: Player): TriggerSkill {
  return viewAsSkill(owner, 'wusheng', [
    { targetName: 'slash', targetType: CardType.Basic, source: 'equipIncluded', filter: (c, room, o) => room.effectiveColor(c, o) === Color.Red, play: true, response: true },
  ]);
}
function longdan(owner: Player): TriggerSkill {
  return viewAsSkill(owner, 'longdan', [
    { targetName: 'jink', targetType: CardType.Basic, source: 'hand', filter: (c) => isSlashKey(c.objectName), response: true },
    { targetName: 'slash', targetType: CardType.Basic, source: 'hand', filter: (c) => c.objectName === 'jink', play: true, response: true },
  ]);
}
function bazhen(owner: Player): TriggerSkill {
  void owner;
  return defineSkill({ name: 'bazhen', events: [], frequency: Frequency.Compulsory, triggerable: () => [] });
}
function kanpo(owner: Player): TriggerSkill {
  return viewAsSkill(owner, 'kanpo', [
    { targetName: 'nullification', targetType: CardType.Trick, source: 'hand', filter: (c, room, o) => room.effectiveColor(c, o) === Color.Black, response: true },
  ]);
}
function qixi(owner: Player): TriggerSkill {
  return viewAsSkill(owner, 'qixi', [
    { targetName: 'dismantlement', targetType: CardType.Trick, source: 'equipIncluded', filter: (c, room, o) => room.effectiveColor(c, o) === Color.Black, play: true },
  ]);
}
function guose(owner: Player): TriggerSkill {
  return viewAsSkill(owner, 'guose', [
    { targetName: 'indulgence', targetType: CardType.Trick, source: 'equipIncluded', filter: (c) => c.suit === Suit.Diamond, play: true },
  ]);
}
function jijiu(owner: Player): TriggerSkill {
  return viewAsSkill(owner, 'jijiu', [
    {
      targetName: 'peach',
      targetType: CardType.Basic,
      source: 'equipIncluded',
      filter: (c, room, o) => room.effectiveColor(c, o) === Color.Red,
      response: true,
      methods: ['use'],
      condition: (_o, room) => room.currentPlayer !== owner,
    },
  ]);
}
/** 乱击：出牌阶段两张同花色手牌→虚拟万箭齐发；仅主动候选，不含装备。 */
function luanji(owner: Player): TriggerSkill {
  return defineSkill({
    name: 'luanji',
    events: [],
    frequency: Frequency.NotFrequent,
    triggerable: () => [],
    extraUsableCards: (room, player) => {
      if (player !== owner || !owner.alive || owner.phase !== Phase.Play) return [];
      const out: Card[] = [];
      const hand = owner.hand;
      for (let i = 0; i < hand.length; i += 1) {
        for (let j = i + 1; j < hand.length; j += 1) {
          const a = hand[i]!; const b = hand[j]!;
          if (a.suit !== b.suit) continue;
          const virtual = room.createVirtualCard('archery_attack', CardType.Trick, [a, b]);
          virtual.viewAsSkill = 'luanji';
          out.push(virtual);
        }
      }
      return out;
    },
  });
}

/** 双雄：摸牌阶段放弃摸牌改为判定并获得最终判定牌；本回合可将异色手牌当【决斗】（仅手牌，出牌阶段）。 */
function shuangxiong(owner: Player): TriggerSkill {
  let judgeColor: Color | undefined;
  return defineSkill({
    name: 'shuangxiong',
    events: [Event.PhaseStart, Event.FinishJudge, Event.TurnEnd],
    frequency: Frequency.NotFrequent,
    triggerable: (ev, payload, room, target) => {
      if (ev === Event.PhaseStart) return target === owner && owner.alive && owner.phase === Phase.Draw ? [owner] : [];
      if (ev === Event.FinishJudge) {
        const judging = payload as JudgeStruct;
        return target === owner && judging.reason === 'shuangxiong' && judging.who === owner && judging.card && room.getCardPlace(judging.card.id) === Place.Judge ? [undefined] : [];
      }
      if (ev === Event.TurnEnd) return target === owner ? [undefined] : [];
      return [];
    },
    effect: async (ev, payload, room) => {
      if (ev === Event.TurnEnd) {
        if (judgeColor !== undefined) {
          judgeColor = undefined;
          await room.notify(Notify.SkillUsed, { player: owner, skill: 'shuangxiong', detail: { phase: 'unmark' } });
        }
        return false;
      }
      if (ev === Event.FinishJudge) {
        const judging = payload as JudgeStruct;
        const card = judging.card;
        if (!card) return false;
        if (room.getCardPlace(card.id) === Place.Judge) {
          await room.notify(Notify.SkillUsed, { player: owner, skill: 'shuangxiong', detail: { phase: 'gain', card } });
          await obtainCard(room, owner, card, { reason: MoveReason.GetCard, playerId: owner.name, skillName: 'shuangxiong' });
        }
        judgeColor = colorOf(room.effectiveSuit(card, owner));
        await room.notify(Notify.SkillUsed, { player: owner, skill: 'shuangxiong', detail: { phase: 'mark', judgeColor, card } });
        return false;
      }
      if (ev === Event.PhaseStart) {
        if (!(await room.askForSkillInvoke(owner, 'shuangxiong'))) return false;
        await room.notify(Notify.SkillUsed, { player: owner, skill: 'shuangxiong', detail: { phase: 'invoke' } });
        const judging: JudgeStruct = { who: owner, pattern: '.', good: true, reason: 'shuangxiong' };
        await room.judge(judging);
        return true;
      }
      return false;
    },
    extraUsableCards: (room, player) => {
      if (player !== owner || !owner.alive || owner.phase !== Phase.Play || !judgeColor) return [];
      const out: Card[] = [];
      for (const card of owner.hand) {
        if (room.effectiveColor(card, owner) === judgeColor) continue;
        const virtual = room.createVirtualCard('duel', CardType.Trick, [card]);
        virtual.viewAsSkill = 'shuangxiong';
        out.push(virtual);
      }
      return out;
    },
  });
}

/** 技能 key → 造实例的工厂。`createGeneralSkill` 只认这张表里的 key */
const FACTORIES: Readonly<Record<string, (owner: Player) => TriggerSkill>> = {
  mashu,
  paoxiao,
  tieqi,
  fankui,
  tiandu,
  qicai,
  kongcheng,
  qianxun,
  weimu,
  liegong,
  kuanggu,
  mengjin,
  yingzi,
  biyue,
  keji,
  guicai,
  guidao,
  jianxiong,
  ganglie,
  luoyi,
  yiji,
  luoshen,
  jizhi,
  jieming,
  leiji,
  hongyan,
  xingshang,
  xiaoji,
  lianying,
  tuxi,
  shensu,
  xiangle,
  wansha,
  huoshou,
  zaiqi,
  juxiang,
  yinghun,
  qingguo,
  wusheng,
  longdan,
  bazhen,
  kanpo,
  qixi,
  guose,
  jijiu,
  luanji,
  shuangxiong,
  ...ACTIVE_SKILL_FACTORIES,
  ...BATCH6_SKILL_FACTORIES,
  ...BATCH7_SKILL_FACTORIES,
  ...BATCH8_SKILL_FACTORIES,
};

/** 按 key 造一个属于 `owner` 的武将技能实例；没实现的 key 抛错（不静默给个空技能） */
export function createGeneralSkill(key: string, owner: Player): TriggerSkill {
  const factory = FACTORIES[key];
  if (!factory) throw new Error(`没有实现的武将技能: ${key}`);
  return factory(owner);
}

/** 按武将数据里的 `skills` 数组授予技能；已有同名技能不再发（与 `grantLordSkill` 同约定） */
export function grantGeneralSkills(player: Player, keys: readonly string[] | undefined): void {
  if (!keys) return;
  for (const key of keys) {
    if (player.hasSkill(key)) continue;
    player.addSkill(createGeneralSkill(key, player));
  }
}
