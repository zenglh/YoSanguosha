import { moveCardsAtomic, obtainCard } from './card-moves';
import { redirectTarget, sortByActionOrder } from './card-use';
import type { CardCandidate } from './card-use';
import { defineSkill, Event } from './event';
import type { TriggerSkill } from './event';
import { pindian } from './pindian';
import { isSlashKey } from './player';
import type { Player } from './player';
import { Notify } from './presenter';
import type { Room } from './room';
import {
  CardType,
  CardUseReason,
  DamageNature,
  Frequency,
  HandlingMethod,
  MoveReason,
  Phase,
  Place,
  Suit,
} from './types';
import type {
  Card,
  CardsMoveStruct,
  CardUseStruct,
  DamageStruct,
  DrawNCardsStruct,
} from './types';

/**
 * M2 批次 6：复杂交互 11 条（旧经典 Chibi 2011 口径）。
 *
 * 拼点（驱虎/烈刃/天义）、目标重定向（流离）、伤害转移（天香）、好施、缔盟、固政、
 * 无双（锁定，结算在 `cards/basic.ts` 与 `cards/tricks.ts`）、离间、乱武（限定技）。
 * 按持有者闭包造实例，授予路径同其他一般技能（`general-skills.ts` 的 FACTORIES）。
 */

const othersAlive = (room: Room, owner: Player): Player[] =>
  room.players.filter((player) => player.alive && player !== owner);

// ── 驱虎（荀彧）─────────────────────────────────────────────────────────────

const quhuTargets = (room: Room, owner: Player): Player[] =>
  room.players.filter(
    (player) => player.alive && player !== owner && player.hp > owner.hp && player.hand.length > 0,
  );

/** 驱虎拼点赢后，目标（虎）攻击范围内可被指定承受伤害的角色（不含目标自己，可含荀彧） */
const quhuWolves = (room: Room, tiger: Player): Player[] =>
  room.players.filter((player) => player.alive && player !== tiger && tiger.inMyAttackRange(player));

/**
 * 驱虎：出牌阶段限一次。与一名体力值大于你的其他角色拼点（目标须有手牌）。
 * 赢：你指定目标攻击范围内另一名角色（不能是目标自己，可为荀彧）受目标造成的 1 点伤害；
 * 没赢：目标对你造成 1 点伤害。拼点牌进弃牌堆；取消选目标/选牌不扣次数、不写历史。
 */
function quhu(owner: Player): TriggerSkill {
  return defineSkill({
    name: 'quhu',
    events: [],
    frequency: Frequency.NotFrequent,
    triggerable: () => [],
    active: {
      canInvoke: (room, player) =>
        player === owner &&
        owner.alive &&
        owner.phase === Phase.Play &&
        !owner.hasUsed('quhu') &&
        owner.hand.length > 0 &&
        quhuTargets(room, owner).length > 0,
      invoke: async (room) => {
        if (owner.hasUsed('quhu') || owner.hand.length === 0) return;
        const targets = quhuTargets(room, owner);
        if (!targets.length) return;
        const tiger = await room.askForPlayerChosen(owner, targets, 'quhu');
        if (!tiger || !tiger.alive || !targets.includes(tiger)) return;
        const result = await pindian(room, owner, tiger, 'quhu');
        if (!result) return; // 荀彧选牌时取消：不写历史、不亮牌
        owner.addHistory('quhu');
        if (result.success) {
          const wolves = quhuWolves(room, tiger);
          if (!wolves.length) {
            await room.notify(Notify.SkillUsed, {
              player: owner,
              skill: 'quhu',
              detail: { phase: 'win', target: tiger, noWolf: true },
            });
            return;
          }
          const wolf = await room.askForPlayerChosen(owner, sortByActionOrder(room, wolves), 'quhu-wolf');
          if (!wolf || !wolf.alive || !wolves.includes(wolf)) return;
          await room.notify(Notify.SkillUsed, {
            player: owner,
            skill: 'quhu',
            detail: { phase: 'win', target: tiger, wolf },
          });
          await room.damage({ from: tiger, to: wolf, damage: 1, nature: DamageNature.Normal, chain: false });
        } else {
          await room.notify(Notify.SkillUsed, {
            player: owner,
            skill: 'quhu',
            detail: { phase: 'lose', target: tiger },
          });
          await room.damage({ from: tiger, to: owner, damage: 1, nature: DamageNature.Normal, chain: false });
        }
      },
    },
  });
}

// ── 烈刃（祝融）─────────────────────────────────────────────────────────────

/**
 * 烈刃：每当你使用【杀】造成一次伤害后（Damage 来源侧，目标须存活），可与受伤角色拼点；
 * 赢则获得对方一张牌（手牌随机暗抽、装备区明选，走 askForCardChosen）。任一方无手牌不能拼点。
 * 目标已阵亡（致命伤害进了濒死/死亡）不触发——与当前 D7「Damaged 只发给存活目标」一致。
 */
function lieren(owner: Player): TriggerSkill {
  return defineSkill({
    name: 'lieren',
    events: [Event.Damage],
    frequency: Frequency.NotFrequent,
    triggerable: (_ev, damage: DamageStruct, _room, target) =>
      target === owner &&
      owner.alive &&
      damage.from === owner &&
      damage.to !== owner &&
      damage.to.alive &&
      damage.card !== undefined &&
      isSlashKey(damage.card.objectName) &&
      owner.hand.length > 0 &&
      damage.to.hand.length > 0
        ? [owner]
        : [],
    effect: async (_ev, damage: DamageStruct, room) => {
      const target = damage.to;
      if (!owner.alive || !target.alive) return false;
      if (owner.hand.length === 0 || target.hand.length === 0) return false;
      if (!(await room.askForSkillInvoke(owner, 'lieren', { target, card: damage.card }))) return false;
      const result = await pindian(room, owner, target, 'lieren');
      if (!result || !result.success) return false;
      if (target.hand.length + target.equips.size === 0) return false;
      const chosen = await room.askForCardChosen(owner, {
        target,
        visible: [...target.equips.values()],
        handCount: target.hand.length,
        reason: 'lieren',
      });
      if (!chosen) return false;
      await obtainCard(room, owner, chosen, {
        reason: MoveReason.GetCard,
        playerId: owner.name,
        skillName: 'lieren',
      });
      return false;
    },
  });
}

// ── 天义（太史慈）───────────────────────────────────────────────────────────

/**
 * 天义：出牌阶段限一次，与一名其他有手牌的角色拼点。
 * 赢：本回合攻击范围无限（attackRangeFixed=1000）、使用【杀】额外次数上限 +1（slashLimitExtra）、
 *     使用【杀】可额外指定一个目标（targetLimitExtra，与方天画戟/连弩等累加）。
 * 没赢：本回合不能使用【杀】（Use 禁限单回合，含虚拟杀；响应打出不受影响）。
 * 状态在 TurnEnd 清理，单回合禁限由引擎回合末统一清除（此处同时清一次，双保险）。
 */
function tianyi(owner: Player): TriggerSkill {
  let state: 'none' | 'success' | 'failed' = 'none';
  return defineSkill({
    name: 'tianyi',
    events: [Event.TurnStart, Event.TurnEnd],
    frequency: Frequency.NotFrequent,
    triggerable: (_ev, _payload, _room, target) =>
      target === owner && (state !== 'none' || _ev === Event.TurnEnd) ? [undefined] : [],
    effect: async (ev) => {
      if (ev === Event.TurnStart || ev === Event.TurnEnd) {
        state = 'none';
        if (ev === Event.TurnEnd) owner.clearCardLimitation(true);
      }
      return false;
    },
    attackRangeFixed: (self) => (self === owner && state === 'success' ? 1000 : 0),
    slashLimitExtra: (self) => (self === owner && state === 'success' ? 1 : 0),
    targetLimitExtra: (self, card) =>
      self === owner && state === 'success' && isSlashKey(card.objectName) ? 1 : 0,
    active: {
      canInvoke: (room, player) =>
        player === owner &&
        owner.alive &&
        owner.phase === Phase.Play &&
        !owner.hasUsed('tianyi') &&
        owner.hand.length > 0 &&
        othersAlive(room, owner).some((other) => other.hand.length > 0),
      invoke: async (room) => {
        if (owner.hasUsed('tianyi') || owner.hand.length === 0) return;
        const candidates = othersAlive(room, owner).filter((other) => other.hand.length > 0);
        if (!candidates.length) return;
        const target = await room.askForPlayerChosen(owner, candidates, 'tianyi');
        if (!target || !target.alive || target.hand.length === 0) return;
        const result = await pindian(room, owner, target, 'tianyi');
        if (!result) return; // 选牌时取消：不写历史
        owner.addHistory('tianyi');
        if (result.success) {
          state = 'success';
          await room.notify(Notify.SkillUsed, {
            player: owner,
            skill: 'tianyi',
            detail: { phase: 'success', target },
          });
        } else {
          state = 'failed';
          owner.setCardLimitation(HandlingMethod.Use, 'slash', true);
          await room.notify(Notify.SkillUsed, {
            player: owner,
            skill: 'tianyi',
            detail: { phase: 'failed', target },
          });
        }
      },
    },
  });
}

// ── 流离（大乔）─────────────────────────────────────────────────────────────

/** 临时把一张牌从大乔的容器里拿掉，同步求值后原样放回（只用于「弃掉它之后」的范围重算） */
function withoutCard<T>(owner: Player, card: Card, fn: () => T): T {
  const place = owner.placeOf(card);
  if (place === Place.Hand) {
    const index = owner.hand.findIndex((each) => each.id === card.id);
    if (index < 0) return fn();
    owner.hand.splice(index, 1);
    try {
      return fn();
    } finally {
      owner.hand.splice(index, 0, card);
    }
  }
  if (place === Place.Equip) {
    let slot: import('./types').EquipSlot | undefined;
    for (const [key, equipped] of owner.equips) {
      if (equipped.id === card.id) slot = key;
    }
    if (slot === undefined) return fn();
    owner.equips.delete(slot);
    try {
      return fn();
    } finally {
      owner.equips.set(slot, card);
    }
  }
  return fn();
}

/**
 * 流离：当你成为其他角色【杀】的目标时（`TargetConfirming`，目标确认阶段），可以弃一张牌
 * （手牌或装备区），将此【杀】转移给你攻击范围内的另一名角色（不得是【杀】使用者、不得是
 * 大乔自己、不得已是此【杀】的其他目标；空手【空城】者不可）。
 *
 * 口径（Chibi Liuli / LiuliCard）：
 * - 新目标只需在大乔的攻击范围内、不是【杀】使用者；不要求在原使用者的攻击范围内。
 * - 弃武器/进攻马后按「失去该牌之后」重算大乔的攻击范围与距离（逐张弃牌模拟）。
 * - 顺序：先选转移目标（可在任意候选里选）→ 再选要弃的牌（只剩能让该目标合法的牌）→
 *   成本先付（真实弃置）→ 用 `redirectTarget` 把 `use.to` 里的大乔就地换成新目标。
 *   任一步取消都不扣成本。
 * - 模型只改 `use.to`：后续逐目标结算对新目标完整走 `cardEffect`（求【闪】、铁骑/烈弓在
 *   `SlashProceeding` 按新目标现算、无双按新目标求两张【闪】、防具/享乐按新目标、伤害来源
 *   仍是原使用者）。大乔自己不再结算这张【杀】。
 */
function liuli(owner: Player): TriggerSkill {
  const legalTargetsFor = (room: Room, use: CardUseStruct, discard: Card): Player[] =>
    withoutCard(owner, discard, () =>
      sortByActionOrder(
        room,
        room.players.filter(
          (player) =>
            player.alive &&
            player !== owner &&
            player !== use.from &&
            !use.to.some((each) => each !== owner && each === player) &&
            owner.canSlash(player, use.card, true),
        ),
      ),
    );
  return defineSkill({
    name: 'liuli',
    events: [Event.TargetConfirming],
    frequency: Frequency.NotFrequent,
    triggerable: (_ev, use: CardUseStruct, room, target) =>
      target === owner &&
      owner.alive &&
      use.from !== owner &&
      use.to.includes(owner) &&
      isSlashKey(use.card.objectName) &&
      owner.hand.length + owner.equips.size > 0 &&
      room.players.some((player) => player.alive && player !== owner && player !== use.from)
        ? [owner]
        : [],
    effect: async (_ev, use: CardUseStruct, room) => {
      if (!owner.alive || use.from === owner || !use.to.includes(owner)) return false;
      const cards = [...owner.hand, ...owner.equips.values()];
      const options = cards
        .map((card) => ({ card, targets: legalTargetsFor(room, use, card) }))
        .filter((option) => option.targets.length > 0);
      if (!options.length) return false;
      const union: Player[] = [];
      for (const option of options) {
        for (const target of option.targets) if (!union.includes(target)) union.push(target);
      }
      const ordered = sortByActionOrder(room, union);
      const target = await room.askForPlayerChosen(owner, ordered, 'liuli');
      if (!target || !ordered.includes(target)) return false;
      const feasible = options.filter((option) => option.targets.includes(target)).map((option) => option.card);
      if (!feasible.length) return false;
      const chosen = await room.askForCards(owner, {
        reason: 'liuli',
        candidates: feasible,
        min: 1,
        max: 1,
        purpose: 'cost',
        data: { from: use.from, card: use.card, target },
      });
      const discard = chosen?.[0];
      if (!discard || !feasible.some((card) => card.id === discard.id)) return false;
      // 成本先付：弃置选定的牌（手牌或装备区）
      await room.discardCards(owner, [discard], {
        reason: MoveReason.Discard,
        playerId: owner.name,
        skillName: 'liuli',
      });
      if (!owner.alive) return false;
      if (!redirectTarget(use, owner, target)) return false;
      await room.notify(Notify.SkillUsed, {
        player: owner,
        skill: 'liuli',
        detail: { target, from: use.from, card: use.card, discarded: discard },
      });
      return false;
    },
  });
}

// ── 天香（小乔）─────────────────────────────────────────────────────────────

/** 小乔可作为天香成本的红桃手牌（红颜：小乔手里的黑桃手牌视为红桃，按有效花色判） */
const tianxiangHearts = (room: Room, owner: Player): Card[] =>
  owner.hand.filter((card) => room.effectiveSuit(card, owner) === Suit.Heart);

/**
 * 天香：每当你受到伤害时（`DamageInflicted`，扣体力之前），可弃一张红桃手牌（含红颜把黑桃
 * 视为红桃）将伤害转移给任意一名其他存活角色（可为伤害来源）。
 *
 * 引擎侧（见 `damage.ts` 转移分支）：原伤害对小乔不再扣血、不发「伤害被防止」；以同一来源、
 * 原牌、原属性与点数向新目标重入完整伤害链（`transferredFrom = 小乔`）。新目标照常结算
 * 濒死/死亡与一切受伤后技能；完杀、奸雄、反馈、刚烈、遗计、节命、狂骨都按新目标生效。
 * 同一伤害只转移一次：带 `transferredFrom` 的重入伤害不再触发天香。
 *
 * 摸牌：承受者的伤害结算结束（`DamageComplete`）时若仍存活，摸 X 张，X = 其当前已损失体力
 * （`Player.getLostHp()`：上限 − max(当前体力, 0)）。濒死被救回后按其救回后的体力算；
 * 阵亡则不摸。
 */
function tianxiang(owner: Player): TriggerSkill {
  return defineSkill({
    name: 'tianxiang',
    events: [Event.DamageInflicted, Event.DamageComplete],
    frequency: Frequency.NotFrequent,
    triggerable: (ev, payload, room, target) => {
      const damage = payload as DamageStruct;
      if (ev === Event.DamageComplete) {
        return damage.transferReason === 'tianxiang' &&
          damage.transferredFrom === owner &&
          damage.to.alive &&
          damage.to.getLostHp() > 0
          ? [undefined]
          : [];
      }
      if (target !== owner || damage.to !== owner || !owner.alive) return [];
      // 0 点伤害不是「受到伤害」（B2）：不询问、不烧红桃牌
      if (!(damage.damage > 0)) return [];
      if (damage.transferredFrom !== undefined || damage.transferTo !== undefined) return [];
      if (!tianxiangHearts(room, owner).length) return [];
      if (!room.players.some((player) => player.alive && player !== owner)) return [];
      return [owner];
    },
    cost: async (_ev, payload, room, askWho) => {
      const damage = payload as DamageStruct;
      return room.askForSkillInvoke(askWho, 'tianxiang', {
        source: damage.from,
        amount: damage.damage,
        card: damage.card,
      });
    },
    effect: async (ev, payload, room) => {
      const damage = payload as DamageStruct;
      if (ev === Event.DamageComplete) {
        const target = damage.to;
        if (!target.alive) return false;
        const x = target.getLostHp();
        if (x <= 0) return false;
        await room.notify(Notify.SkillUsed, {
          player: owner,
          skill: 'tianxiang',
          detail: { phase: 'draw', target, x },
        });
        await room.drawCards(target, x);
        return false;
      }
      if (!owner.alive || damage.to !== owner || damage.transferTo) return false;
      const hearts = tianxiangHearts(room, owner);
      if (!hearts.length) return false;
      const chosen = await room.askForCards(owner, {
        reason: 'tianxiang',
        candidates: hearts,
        min: 1,
        max: 1,
        purpose: 'cost',
      });
      const card = chosen?.[0];
      if (!card || !hearts.some((heart) => heart.id === card.id)) return false;
      const candidates = room.players.filter((player) => player.alive && player !== owner);
      if (!candidates.length) return false;
      const target = await room.askForPlayerChosen(owner, candidates, 'tianxiang');
      if (!target || !target.alive || target === owner) return false;
      await room.discardCards(owner, [card], {
        reason: MoveReason.Discard,
        playerId: owner.name,
        skillName: 'tianxiang',
      });
      await room.notify(Notify.SkillUsed, {
        player: owner,
        skill: 'tianxiang',
        detail: {
          card,
          target,
          source: damage.from,
          amount: damage.damage,
          nature: damage.nature,
          sourceCard: damage.card,
        },
      });
      damage.transferTo = target;
      damage.transferReason = 'tianxiang';
      return true;
    },
  });
}

// ── 好施（鲁肃）─────────────────────────────────────────────────────────────

/**
 * 好施：摸牌阶段可额外摸两张（`DrawNCards` n+2，仅自己的摸牌阶段）。
 * 若此时（额外摸完后）手牌数 > 5，必须把一半（向下取整）手牌交给除鲁肃外手牌数最少的一名
 * 其他角色：最少者并列时由鲁肃选；给哪几张由鲁肃选（`askForCards` 恰好 n 张，强制不能取消，
 * 取消/超时按手牌前 n 张托管——Chibi `handCards().mid(0,n)`）。给牌是暗牌：牌名只随
 * `CardsObtained` 交给日志，由 `log.ts` 对第三方脱敏（仅给牌者与受赠者见牌名）。
 */
function haoshi(owner: Player): TriggerSkill {
  let pending = false;
  return defineSkill({
    name: 'haoshi',
    events: [Event.DrawNCards, Event.PhaseEnd],
    frequency: Frequency.NotFrequent,
    triggerable: (ev, payload, room, target) => {
      if (ev === Event.DrawNCards) {
        const draw = payload as DrawNCardsStruct;
        return target === owner && draw.player === owner && draw.drawPhase === true && owner.alive && !room.finished
          ? [owner]
          : [];
      }
      // 终局后（room.finished）不再结算给牌/换牌（B3 边界）
      return target === owner && owner.alive && owner.phase === Phase.Draw && pending && !room.finished ? [undefined] : [];
    },
    effect: async (ev, payload, room) => {
      if (ev === Event.DrawNCards) {
        const draw = payload as DrawNCardsStruct;
        if (!(await room.askForSkillInvoke(owner, 'haoshi', { handCount: owner.hand.length }))) return false;
        pending = true;
        await room.notify(Notify.SkillUsed, { player: owner, skill: 'haoshi', detail: { phase: 'draw' } });
        draw.n += 2;
        return false;
      }
      pending = false;
      if (!owner.alive || room.finished) return false;
      const handCount = owner.hand.length;
      if (handCount <= 5) return false;
      const others = room.players.filter((player) => player.alive && player !== owner);
      if (!others.length) return false;
      const least = Math.min(...others.map((player) => player.hand.length));
      const tied = others.filter((player) => player.hand.length === least);
      let target: Player | undefined = tied.length === 1 ? tied[0] : undefined;
      if (!target) {
        const picked = await room.askForPlayerChosen(owner, tied, 'haoshi');
        target = picked && tied.includes(picked) ? picked : tied[0];
      }
      if (!target) return false;
      const n = Math.floor(handCount / 2);
      if (n <= 0) return false;
      await room.notify(Notify.SkillUsed, {
        player: owner,
        skill: 'haoshi',
        detail: { phase: 'give', target, count: n, handCount },
      });
      const asked = await room.askForCards(owner, {
        reason: 'haoshi',
        candidates: [...owner.hand],
        min: n,
        max: n,
        purpose: 'give',
        forced: true,
      });
      const chosen =
        asked && asked.length === n && asked.every((card) => owner.hand.some((hand) => hand.id === card.id))
          ? asked
          : owner.hand.slice(0, n);
      await moveCardsAtomic(room, {
        cardIds: chosen.map((card) => card.id),
        from: owner,
        to: target,
        toPlace: Place.Hand,
        reason: { reason: MoveReason.Give, playerId: owner.name, skillName: 'haoshi' },
      });
      await room.notify(Notify.CardsObtained, {
        player: target,
        cards: chosen,
        from: owner,
        place: Place.Hand,
        reason: MoveReason.Give,
        skill: 'haoshi',
      });
      return false;
    },
  });
}

// ── 缔盟（鲁肃）─────────────────────────────────────────────────────────────

/** 鲁肃可弃牌数：手牌 + 装备区（不含判定区） */
const dimengBudget = (owner: Player): number => owner.hand.length + owner.equips.size;

/** 选了 first 之后还能不能找到第二个合法目标（|手牌差| ≤ 鲁肃可弃牌数） */
const dimengPartners = (room: Room, owner: Player, first: Player): Player[] =>
  othersAlive(room, owner).filter(
    (other) => other !== first && Math.abs(other.hand.length - first.hand.length) <= dimengBudget(owner),
  );

const dimengFirstCandidates = (room: Room, owner: Player): Player[] =>
  othersAlive(room, owner).filter((first) => dimengPartners(room, owner, first).length > 0);

/**
 * 缔盟：出牌阶段限一次。选两名其他存活角色，X = |二者手牌数差|；鲁肃弃置 X 张牌（手牌与
 * 装备区皆可；X=0 不弃），然后交换二者全部手牌。
 * - 选人：先选一名（必须存在合法搭档），再在满足「差值 ≤ 鲁肃可弃牌数」的候选中选第二名。
 * - 成本：`askForDiscard` 恰好 X 张（手牌+装备区），先付成本再交换。
 * - 交换：一次 `moveCardsAtomic` 里两条反向移动（移动原因 `Swap`、skillName `dimeng`）原子完成
 *   （先全部离源、再全部入目标）。不公开牌面，日志只写张数与弃牌明细。
 * - 事件语义：按原子交换后的状态触发 `CardsMoveOneTime`（移动原因 Swap）。连营等「失去最后
 *   一张手牌」类技能只在交换后该角色手牌为 0（即对方原来没有手牌）时才会看到失去手牌；
 *   双方都有手牌时互换后谁的手牌都不为空，不触发连营。装备区不参与交换。
 */
function dimeng(owner: Player): TriggerSkill {
  return defineSkill({
    name: 'dimeng',
    events: [],
    frequency: Frequency.NotFrequent,
    triggerable: () => [],
    active: {
      canInvoke: (room, player) =>
        player === owner &&
        owner.alive &&
        owner.phase === Phase.Play &&
        !owner.hasUsed('dimeng') &&
        dimengFirstCandidates(room, owner).length > 0,
      invoke: async (room) => {
        if (owner.hasUsed('dimeng')) return;
        const firstCandidates = dimengFirstCandidates(room, owner);
        if (!firstCandidates.length) return;
        const first = await room.askForPlayerChosen(owner, firstCandidates, 'dimeng');
        if (!first || !first.alive || !firstCandidates.includes(first)) return;
        const secondCandidates = dimengPartners(room, owner, first);
        if (!secondCandidates.length) return;
        const second = await room.askForPlayerChosen(owner, secondCandidates, 'dimeng');
        if (!second || !second.alive || !secondCandidates.includes(second)) return;
        if (!first.alive || !second.alive) return;
        // 行动顺序在前者记作 a（与 Chibi getFront 排序一致）；交换对称，仅影响日志与移动顺序
        const ordered = sortByActionOrder(room, [first, second]);
        const a = ordered[0];
        const b = ordered[1];
        if (!a || !b) return;
        const n1 = a.hand.length;
        const n2 = b.hand.length;
        const x = Math.abs(n1 - n2);
        if (x > dimengBudget(owner)) return;

        let discarded: Card[] = [];
        if (x > 0) {
          const candidates = owner.discardableCards();
          if (candidates.length < x) return;
          discarded = await room.askForDiscard(owner, { count: x, candidates, reason: 'dimeng' });
          // 张数/成员由 askForDiscard 校验；防同一张牌重复（弃置会因不在区域里抛错）
          if (discarded.length !== x || new Set(discarded.map((card) => card.id)).size !== x) return;
        }
        owner.addHistory('dimeng');
        await room.notify(Notify.SkillUsed, {
          player: owner,
          skill: 'dimeng',
          detail: { phase: 'invoke', a, b, handA: n1, handB: n2, x },
        });
        if (discarded.length) {
          await room.discardCards(owner, discarded, {
            reason: MoveReason.Discard,
            playerId: owner.name,
            skillName: 'dimeng',
          });
        }
        // 重新现取双方当前手牌（弃牌阶段前无其他变化，保持健壮）
        const moves: CardsMoveStruct[] = [];
        const aIds = a.hand.map((card) => card.id);
        const bIds = b.hand.map((card) => card.id);
        if (aIds.length) {
          moves.push({
            cardIds: aIds,
            from: a,
            to: b,
            toPlace: Place.Hand,
            reason: { reason: MoveReason.Swap, playerId: a.name, targetId: b.name, skillName: 'dimeng' },
          });
        }
        if (bIds.length) {
          moves.push({
            cardIds: bIds,
            from: b,
            to: a,
            toPlace: Place.Hand,
            reason: { reason: MoveReason.Swap, playerId: b.name, targetId: a.name, skillName: 'dimeng' },
          });
        }
        if (moves.length) await moveCardsAtomic(room, moves);
        await room.notify(Notify.SkillUsed, {
          player: owner,
          skill: 'dimeng',
          detail: { phase: 'swap', a, b, handA: n1, handB: n2 },
        });
      },
    },
  });
}

// ── 固政（张昭＆张纮）───────────────────────────────────────────────────────

/**
 * 固政：其他角色的弃牌阶段结束时（`PhaseEnd`，该角色正处于 Discard 阶段），可将此阶段中
 * 因弃置而失去、且此刻仍在弃牌堆里的手牌中的一张返还其手牌；若如此做，获得其余这些牌。
 *
 * 记录：`discardExcess` 在弃牌阶段实际弃置完成后，把**真正落进弃牌堆的手牌**登记到房间
 * （`Room.recordDiscardPhaseCards`）——只记手牌、只记弃牌阶段因上限弃置的；其他阶段/其他
 * 原因的弃牌（过河拆桥、技能弃牌等）不进记录。结算时只取此刻仍在弃牌堆的（已被别的技能
 * 拿走的跳过）。返还哪张由张昭＆张纮选（`askForCardChosen`，弃牌堆明牌）；其余自动获得。
 * 日志：弃牌堆是公开区域，牌面公开；`CardsObtained` 的通用行被抑制，由 `SkillUsed` 分 phase 输出。
 */
function guzheng(owner: Player): TriggerSkill {
  let pending: Player | undefined;
  return defineSkill({
    name: 'guzheng',
    events: [Event.PhaseEnd],
    frequency: Frequency.NotFrequent,
    triggerable: (_ev, _payload, room, target) => {
      pending = undefined;
      if (!target) return [];
      if (target === owner) {
        // 张昭＆张纮自己的弃牌阶段：固政不发动，自己的记录也顺手清掉（不留给以后）
        room.takeDiscardPhaseCards(owner);
        return [];
      }
      if (!owner.alive || target.phase !== Phase.Discard) return [];
      if (!target.alive) {
        room.takeDiscardPhaseCards(target);
        return [];
      }
      const record = room.peekDiscardPhaseCards(target);
      if (!record.some((card) => room.getCardPlace(card.id) === Place.DiscardPile)) {
        if (record.length) room.takeDiscardPhaseCards(target);
        return [];
      }
      pending = target;
      return [owner];
    },
    cost: async (_ev, _payload, room, askWho) => {
      const target = pending;
      if (!target) return false;
      const count = room.peekDiscardPhaseCards(target).filter((card) => room.getCardPlace(card.id) === Place.DiscardPile).length;
      const invoked = await room.askForSkillInvoke(askWho, 'guzheng', { target, count });
      if (!invoked) room.takeDiscardPhaseCards(target); // 不发动：记录随阶段结束清掉
      return invoked;
    },
    effect: async (_ev, _payload, room) => {
      const target = pending;
      pending = undefined;
      if (!target || !owner.alive || !target.alive) return false;
      const live = room
        .takeDiscardPhaseCards(target)
        .filter((card) => room.getCardPlace(card.id) === Place.DiscardPile);
      if (!live.length) return false;
      await room.notify(Notify.SkillUsed, {
        player: owner,
        skill: 'guzheng',
        detail: { phase: 'invoke', target, count: live.length },
      });
      const chosen = await room.askForCardChosen(owner, {
        target,
        visible: [...live],
        handCount: 0,
        reason: 'guzheng',
      });
      const returned = chosen && live.some((card) => card.id === chosen.id) ? chosen : live[0];
      if (!returned) return false;
      await obtainCard(room, target, returned, {
        reason: MoveReason.GetCard,
        playerId: owner.name,
        skillName: 'guzheng',
      });
      await room.notify(Notify.SkillUsed, {
        player: owner,
        skill: 'guzheng',
        detail: { phase: 'return', target, card: returned },
      });
      const rest = live.filter((card) => card.id !== returned.id);
      for (const card of rest) {
        if (room.getCardPlace(card.id) !== Place.DiscardPile) continue;
        await obtainCard(room, owner, card, {
          reason: MoveReason.GetCard,
          playerId: owner.name,
          skillName: 'guzheng',
        });
      }
      if (rest.length) {
        await room.notify(Notify.SkillUsed, {
          player: owner,
          skill: 'guzheng',
          detail: { phase: 'gain', cards: rest },
        });
      }
      return false;
    },
  });
}

// ── 无双（吕布）─────────────────────────────────────────────────────────────

/**
 * 无双：锁定技。实际结算在核心牌型里：
 * - 【杀】（`cards/basic.ts`）：吕布使用的【杀】每名目标需连续使用两张【闪】才抵消；只出一张仍命中。
 * - 【决斗】（`cards/tricks.ts`）：与吕布进行【决斗】的角色每次需连续打出两张【杀】（吕布自己响应只需一张）。
 * 本技能只提供锁定标记与日志归因（`hasSkill('wushuang')`），不监听事件。
 */
function wushuang(owner: Player): TriggerSkill {
  void owner;
  return defineSkill({
    name: 'wushuang',
    events: [],
    frequency: Frequency.Compulsory,
    triggerable: () => [],
  });
}

// ── 离间（貂蝉）─────────────────────────────────────────────────────────────

/**
 * 离间：出牌阶段限一次。弃一张牌（手牌或装备区），选择两名其他男性存活角色：
 * 视为其中一名（user）对另一名（target）使用一张无色虚拟【决斗】，来源为男性使用者。
 * - 此【决斗】不能被【无懈可击】响应：虚拟牌带 `nonCancelable`，决斗 def 的 `isCancelable` 直接为假。
 * - 无色（suit NoSuit、无实体子牌）：不是黑色，帷幕不禁止；触发被使用决斗相关的技能。
 * - 目标（被决斗者）不能是空手【空城】的诸葛亮（Chibi LijianCard.targetFilter）；
 *   决斗使用者不限手牌（空手也可作为使用者）。
 * - 走完整 `useCard`：目标确认、结算、伤害来源=使用者；参与者有吕布时无双照常生效。
 * - 选牌/选人任一步取消：不扣牌、不写历史、不弃牌。
 */
function lijian(owner: Player): TriggerSkill {
  const malesAlive = (room: Room): Player[] =>
    room.players.filter((player) => player.alive && player !== owner && player.gender === 'male');
  return defineSkill({
    name: 'lijian',
    events: [],
    frequency: Frequency.NotFrequent,
    triggerable: () => [],
    active: {
      canInvoke: (room, player) =>
        player === owner &&
        owner.alive &&
        owner.phase === Phase.Play &&
        !owner.hasUsed('lijian') &&
        owner.hand.length + owner.equips.size > 0 &&
        malesAlive(room).length >= 2,
      invoke: async (room) => {
        if (owner.hasUsed('lijian')) return;
        const cards = [...owner.hand, ...owner.equips.values()];
        if (!cards.length) return;
        const picked = await room.askForCards(owner, {
          reason: 'lijian',
          candidates: cards,
          min: 1,
          max: 1,
          purpose: 'cost',
        });
        const costCard = picked?.[0];
        if (!costCard || !cards.some((card) => card.id === costCard.id)) return;

        // 无色虚拟【决斗】：无子牌 → 聚合花色 NoSuit；带离间归因与「不可无懈」标记
        const duel = room.createVirtualCard('duel', CardType.Trick, []);
        duel.viewAsSkill = 'lijian';
        duel.nonCancelable = true;

        const males = malesAlive(room);
        // 被决斗者（target）：空手空城不可成为决斗目标；其余禁止判据按无色决斗现判
        const targets = males.filter((male) => !room.isProhibited(owner, male, duel));
        if (!targets.length) return;
        const target = await room.askForPlayerChosen(owner, targets, 'lijian-target');
        if (!target || !target.alive || !targets.includes(target)) return;
        // 决斗使用者（user）：除被决斗者外的其他男性（可空手）
        const users = males.filter((male) => male !== target);
        if (!users.length) return;
        const user = await room.askForPlayerChosen(owner, users, 'lijian-user');
        if (!user || !user.alive || !users.includes(user)) return;

        owner.addHistory('lijian');
        await room.notify(Notify.SkillUsed, {
          player: owner,
          skill: 'lijian',
          detail: { card: costCard, target, user },
        });
        await room.discardCards(owner, [costCard], {
          reason: MoveReason.Discard,
          playerId: owner.name,
          skillName: 'lijian',
        });
        if (!target.alive || !user.alive) return;
        if (room.isProhibited(user, target, duel)) return;
        await room.useCard({ from: user, card: duel, to: [target], reason: CardUseReason.Play });
      },
    },
  });
}

// ── 乱武（贾诩）─────────────────────────────────────────────────────────────

/**
 * 乱武：限定技，每局一次，出牌阶段主动按钮。确认后令除贾诩外所有存活角色按行动顺序
 * （从贾诩下家起）依次对与其距离最近（`distanceTo`，含马术/坐骑修正）的另一名角色使用一张【杀】：
 * - 最近角色可能并列；只在其中筛出 actor 此刻能合法对其使用【杀】者（`canSlash(target, card)`：
 *   攻击范围、空城禁止、次数等）。
 * - 有合法最近目标且有可用【杀】（含武圣/龙胆/丈八等转化）时询问 actor：对最近目标使用一张【杀】
 *   （走完整 `useCard`：可被闪避、防具/享乐/无双/铁骑等照常；来源为 actor；不计出牌阶段历史）。
 * - 无法（无最近合法目标 / 无可用杀）或放弃：`loseHp(actor,1)`——失去体力不是伤害，不触发
 *   卖血技能，可濒死/死亡（完杀照常生效）；流程继续后续角色。
 * - 限定标记在本次技能实例闭包里，整局不再重置；取消确认不消耗次数、不写历史。
 */
function luanwu(owner: Player): TriggerSkill {
  let used = false;
  return defineSkill({
    name: 'luanwu',
    events: [],
    frequency: Frequency.NotFrequent,
    triggerable: () => [],
    active: {
      canInvoke: (room, player) =>
        player === owner && owner.alive && owner.phase === Phase.Play && !used && !owner.hasUsed('luanwu'),
      invoke: async (room) => {
        if (used || owner.hasUsed('luanwu') || !owner.alive) return;
        if (!(await room.askForSkillInvoke(owner, 'luanwu', { limited: true }))) return;
        used = true;
        owner.addHistory('luanwu');
        await room.notify(Notify.SkillUsed, { player: owner, skill: 'luanwu', detail: { phase: 'invoke' } });
        const order = sortByActionOrder(
          room,
          room.players.filter((player) => player.alive && player !== owner),
        );
        for (const actor of order) {
          // B4-01（阻断）：乱武结算中任意 actor 的失血/出杀都可能已经把局面打到 GameOver
          // （例如主公阵亡 → finished=true）。必须立即停止，不再轮到后续角色失血或出牌。
          if (room.finished) break;
          if (!actor.alive) continue;
          const others = room.players.filter((player) => player.alive && player !== actor);
          if (!others.length) continue;
          let nearest = Number.POSITIVE_INFINITY;
          const distance = new Map<Player, number>();
          for (const other of others) {
            const d = actor.distanceTo(other);
            distance.set(other, d);
            if (d < nearest) nearest = d;
          }
          const nearestPlayers = others.filter((other) => distance.get(other) === nearest);
          const legal = nearestPlayers.filter((target) => actor.canSlash(target, undefined, false));
          await room.notify(Notify.SkillUsed, {
            player: owner,
            skill: 'luanwu',
            detail: { phase: 'nearest', actor, nearest: nearestPlayers, legal, distance: nearest },
          });
          if (!legal.length) {
            await room.notify(Notify.SkillUsed, {
              player: owner,
              skill: 'luanwu',
              detail: { phase: 'no-target', actor, nearest: nearestPlayers, distance: nearest },
            });
            await room.loseHp(actor, 1);
            continue;
          }
          const slashCards = [
            ...actor.matchingCards('slash', HandlingMethod.Use),
            ...room.useCandidatesFor(actor, 'slash'),
          ];
          const candidates: CardCandidate[] = [];
          for (const card of slashCards) {
            for (const target of legal) {
              if (actor.canSlash(target, card, false)) candidates.push({ card, targets: [target] });
            }
          }
          if (!candidates.length) {
            await room.notify(Notify.SkillUsed, {
              player: owner,
              skill: 'luanwu',
              detail: { phase: 'no-card', actor, nearest: nearestPlayers, distance: nearest },
            });
            await room.loseHp(actor, 1);
            continue;
          }
          const answer = await room.askForUseCard(actor, {
            candidates,
            purpose: 'luanwu',
            allowedTargets: legal,
          });
          if (!answer) {
            await room.notify(Notify.SkillUsed, {
              player: owner,
              skill: 'luanwu',
              detail: { phase: 'decline', actor, nearest: nearestPlayers, distance: nearest },
            });
            await room.loseHp(actor, 1);
            continue;
          }
          await room.useCard({
            from: actor,
            card: answer.card,
            to: [...answer.targets],
            reason: CardUseReason.ResponseUse,
            forcedBy: 'luanwu',
          });
        }
      },
    },
  });
}

/** 批次 6 的 11 条技能工厂（挂进 general-skills 的 FACTORIES） */
export const BATCH6_SKILL_FACTORIES: Readonly<Record<string, (owner: Player) => TriggerSkill>> = {
  quhu,
  lieren,
  tianyi,
  liuli,
  tianxiang,
  haoshi,
  dimeng,
  guzheng,
  wushuang,
  lijian,
  luanwu,
};

/** 供 AI / 测试复用的纯查询：驱虎拼点赢后目标攻击范围内可指定的角色 */
export { quhuWolves, tianxiangHearts };
