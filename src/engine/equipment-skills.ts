import { defineSkill } from './event';
import { Event } from './event';
import type { TriggerSkill } from './event';
import { expPatternOf } from './exp-pattern';
import { judgeGood } from './judge';
import { isSlashKey } from './player';
import type { Player } from './player';
import type { Room } from './room';
import { Notify } from './presenter';
import {
  CardType,
  CardUseReason,
  Color,
  EquipSlot,
  Frequency,
  HandlingMethod,
  MoveReason,
  Suit,
} from './types';
import type {
  Card,
  CardAskedStruct,
  CardEffectStruct,
  DamageStruct,
  JudgeStruct,
} from './types';

/**
 * 17 件标准装备的效果。**全部是房间级规则**，靠**区域判据**门控「这个人还装着它吗」——
 * 与参照仓库同一套做法（那边的装备技能全局注册一次，触发时用 `hasWeapon` / `hasArmorEffect`
 * 自查）。
 *
 * **为什么不用「装上时把技能挂进 `Player.skills`、卸下就摘掉」**（change 的 design D1 原本
 * 选的是这条）：那条路在本项目的技能接口下不成立——
 *   1. 每个玩家的技能列表在每次询问里都会被**全部**遍历（`Room.trigger` 与 `Room.allSkills`），
 *      而技能**拿不到「我属于谁」**（`triggerable` 收到的是事件的当事角色，同步钩子收到的
 *      是 `self`/`from`/`to`，都不是持有者）；
 *   2. 同一个技能**实例**可能同时挂在两个玩家身上（牌堆里有 2 张诸葛连弩、2 张八卦阵），
 *      所以实例上也不能存「我的持有者」。
 * 区域判据没有这两个问题：它读的是「**这个**玩家的装备区里是不是这张牌」。
 *
 * 注册表按 `objectName` 索引，只用于「这件装备有没有实现」的对照断言（见
 * `tests/equipment.test.ts`）与将来的装备技能查询。
 */

const byObjectName = new Map<string, TriggerSkill>();

export function registerEquipSkill(objectName: string, skill: TriggerSkill): void {
  byObjectName.set(objectName, skill);
}

/** 某件装备对应的技能；没注册的返回 undefined（装上它不报错，只是没有效果） */
export function equipSkillOf(objectName: string): TriggerSkill | undefined {
  return byObjectName.get(objectName);
}

/** 某人某个槽位上装着的是不是这件装备 */
function wears(player: Player, objectName: string, slot: EquipSlot): boolean {
  return player.equips.get(slot)?.objectName === objectName;
}

/**
 * 此刻用这张【杀】的人身上有没有青釭剑——有则目标的防具一律不生效（锁定技）。
 *
 * 判据**现查、不记状态**：给玩家挂一个「这张【杀】无视防具」的标记就需要清理点，
 * 而清理在异常路径上做不到（`TargetChosen` 之后任何一步抛错都会漏清），后果是
 * 该目标的防具**永久失效**且被「异常即死」掩盖着。见 change 的 design D2。
 *
 * 新防具（军争的藤甲）一律调这个助手，不要各自认武器名。
 */
function armorIgnored(attacker: Player | undefined): boolean {
  return attacker !== undefined && wears(attacker, 'QinggangSword', EquipSlot.Weapon);
}

/** 判「这次询问要的是不是这张牌型」用的样板牌（花色点数取最普通的一份） */
const probeOf = (objectName: string): Card => ({
  id: -1,
  objectName,
  suit: Suit.Heart,
  number: 7,
  type: CardType.Basic,
});
const SLASH_PROBE = probeOf('slash');
const JINK_PROBE = probeOf('jink');

/** 受伤者身上的一匹坐骑（进攻马优先） */
function mountOf(player: Player): Card | undefined {
  return player.equips.get(EquipSlot.OffensiveHorse) ?? player.equips.get(EquipSlot.DefensiveHorse);
}

/** 诸葛连弩：使用【杀】不再受每回合一次的限制（复用 phase03 留好的同步钩子） */
const crossbow = defineSkill({
  name: 'Crossbow',
  events: [],
  frequency: Frequency.Compulsory,
  triggerable: () => [],
  // 一个大数而不是「无限」：`canSlash` 比的是「已用次数 < 1 + 修正」，够大即可
  slashLimitExtra: (self) => (wears(self, 'Crossbow', EquipSlot.Weapon) ? 99 : 0),
});

/** 坐骑：进攻马让「我到你」更近、防御马让「你到我」更远（方向约定 phase03 已定） */
const horse = (objectName: string, correct: number, slot: EquipSlot): TriggerSkill =>
  defineSkill({
    name: objectName,
    events: [],
    frequency: Frequency.Compulsory,
    triggerable: () => [],
    distanceCorrect: (from, to) => {
      // 进攻马（correct < 0）看**来源**：他骑着就让「他到你」变近
      // 防御马（correct > 0）看**目标**：他骑着就让「你到他」变远
      const holder = correct < 0 ? from : to;
      return wears(holder, objectName, slot) ? correct : 0;
    },
  });

/**
 * 仁王盾：黑色的【杀】对它无效。
 *
 * 挂点是 phase09 为它留的「杀生效前」，**当事角色是目标**（被打的人）。判据看
 * `payload.to` 的防具区——技能是房间级规则，不能靠「我被挂给了谁」来判断。
 */
const renwangShield = defineSkill({
  name: 'RenwangShield',
  events: [Event.SlashEffected],
  frequency: Frequency.Compulsory,
  triggerable: (ev, payload: CardEffectStruct, room) => {
    if (ev !== Event.SlashEffected) return [];
    if (!wears(payload.to, 'RenwangShield', EquipSlot.Armor)) return [];
    // 青釭剑：使用者装着它时防具一律不生效（锁定技，不问）
    if (armorIgnored(payload.from)) return [];
    // 按**有效颜色**判（红颜：小乔的黑桃【杀】视为红桃）；丈八蛇矛两张黑牌聚合为 nosuitBlack
    return room.effectiveColor(payload.card, payload.from) === Color.Black ? [undefined] : [];
  },
  effect: async (_ev, payload: CardEffectStruct, room) => {
    // 置为无效即可——**不是**返回真（phase09 定的：取消看负载字段，不看返回值）
    payload.nullified = true;
    await room.notify(Notify.SkillUsed, {
      player: payload.to,
      skill: 'RenwangShield',
      detail: { card: payload.card, from: payload.from },
    });
    return false;
  },
});

/**
 * 麒麟弓：用【杀】造成伤害时，**可以**弃置受伤者的一匹坐骑。
 *
 * 官方是「你可以……由你选择弃置哪匹马」——所以既**要问**（不是锁定技），也要在两匹都
 * 有的情况下**由持有者挑**（审查抓到过：实现成锁定技 + 固定弃进攻马，与规则不符）。
 */
const kylinBow = defineSkill({
  name: 'KylinBow',
  events: [Event.DamageCaused],
  frequency: Frequency.NotFrequent,
  triggerable: (ev, payload: DamageStruct) => {
    if (ev !== Event.DamageCaused) return [];
    const source = payload.from;
    if (!source || !wears(source, 'KylinBow', EquipSlot.Weapon)) return [];
    if (!payload.card || !isSlashKey(payload.card.objectName)) return [];
    return mountOf(payload.to) ? [source] : [];
  },
  cost: async (_ev, _payload, room, askWho) => room.askForSkillInvoke(askWho, 'KylinBow'),
  effect: async (_ev, payload, room, askWho) => {
    const target = payload.to;
    const mounts = [
      target.equips.get(EquipSlot.OffensiveHorse),
      target.equips.get(EquipSlot.DefensiveHorse),
    ].filter((card): card is Card => card !== undefined);
    if (!mounts.length || !askWho) return false;
    await room.notify(Notify.SkillUsed, {
      player: askWho,
      skill: 'KylinBow',
      detail: { target },
    });

    let chosen = mounts[0];
    if (mounts.length > 1) {
      const slot = await room.askForChoice(askWho, {
        skill: 'KylinBow',
        choices: [EquipSlot.OffensiveHorse, EquipSlot.DefensiveHorse],
      });
      chosen = target.equips.get(slot as EquipSlot) ?? mounts[0];
    }
    if (chosen) {
      await room.discardCards(target, [chosen], {
        reason: MoveReason.Discard,
        playerId: askWho.name,
        skillName: 'KylinBow',
      });
    }
    return false;
  },
});

/** 寒冰剑：用【杀】造成伤害时，可以改为**免除伤害**、弃置受伤者两张牌 */
const iceSword = defineSkill({
  name: 'IceSword',
  events: [Event.DamageCaused],
  // 「**可以**改为……」——不是锁定技，所以走 `cost`（三阶段里的「是否发动」）
  frequency: Frequency.NotFrequent,
  triggerable: (ev, payload: DamageStruct) => {
    if (ev !== Event.DamageCaused) return [];
    const source = payload.from;
    if (!source || !wears(source, 'IceSword', EquipSlot.Weapon)) return [];
    if (!payload.card || !isSlashKey(payload.card.objectName)) return [];
    return payload.to.hand.length + payload.to.equips.size > 0 ? [source] : [];
  },
  cost: async (_ev, _payload, room, askWho) => room.askForSkillInvoke(askWho, 'IceSword'),
  effect: async (_ev, payload, room, askWho) => {
    if (!askWho) return false;
    const target = payload.to;
    if (target.hand.length + target.equips.size === 0) return false;
    await room.notify(Notify.SkillUsed, {
      player: askWho,
      skill: 'IceSword',
      detail: { target, card: payload.card },
    });

    // 防止方写明原因：日志据此写「因【寒冰剑】防止」；写在共享负载上，伤害链收尾读得到
    payload.preventedBy = 'IceSword';

    // **由使用者替受伤者选**（官方：「弃置其一张牌，重复两次」）——所以用「从他人区域
    // 选一张牌」那条询问，而不是问受伤者自己弃。手牌是暗的，选「一张手牌」时由引擎随机。
    for (let i = 0; i < 2; i++) {
      if (target.hand.length + target.equips.size === 0) break;
      const chosen = await room.askForCardChosen(askWho, {
        target,
        visible: [...target.equips.values()],
        handCount: target.hand.length,
        reason: 'IceSword',
      });
      if (!chosen) break;
      await room.discardCards(target, [chosen], {
        reason: MoveReason.Discard,
        playerId: askWho.name,
        skillName: 'IceSword',
      });
    }

    // 返回真 = **防止这次伤害**（伤害链的「链中防止」）
    return true;
  },
});

/** 雌雄双股剑：对异性目标用【杀】时，目标二选一：让使用者摸一张，或自己弃一张。
 * 时点（批3复验修）：迁到 `CardEffected`（priority 1，晚于享乐 10、早于防具 SlashEffected 与求闪）。
 * 享乐令此【杀】无效时返回 true 截断事件链，雌雄不再询问/摸牌（Chibi：享乐先于 SlashEffect）。 */
const doubleSword = defineSkill({
  name: 'DoubleSword',
  events: [Event.CardEffected],
  frequency: Frequency.Compulsory,
  priority: 1,
  triggerable: (ev, payload: CardEffectStruct) => {
    if (ev !== Event.CardEffected) return [];
    const user = payload.from;
    const opponent = payload.to;
    if (!wears(user, 'DoubleSword', EquipSlot.Weapon)) return [];
    if (!isSlashKey(payload.card.objectName)) return [];
    if (payload.nullified || !opponent.alive || opponent === user) return [];
    return opponent.gender !== user.gender ? [user] : [];
  },
  effect: async (_ev, payload: CardEffectStruct, room) => {
    const user = payload.from;
    const opponent = payload.to;
    if (!opponent || !opponent.alive || opponent === user) return false;
    await room.notify(Notify.SkillUsed, {
      player: user,
      skill: 'DoubleSword',
      detail: { target: opponent },
    });

    // 目标没手牌时**没得选**：直接让持有者摸一张（照参照 `standard-equips.cpp:67-75`
    // 的 `canDiscard(target, "h")` 那条分支）。必须在 `askForChoice` 之前短路——否则会
    // 发出一次「弃置/摸牌」二选一询问并记下 ChoiceMade，实际却只能摸牌，日志会说成目标选了弃牌。
    if (opponent.hand.length === 0) {
      await room.drawCards(user, 1);
      return false;
    }
    const choice = await room.askForChoice(opponent, {
      skill: 'DoubleSword',
      choices: ['draw', 'discard'],
    });
    if (choice === 'draw') {
      await room.drawCards(user, 1);
      return false;
    }
    // **只能弃手牌**（官方与参照都只有手牌；装备区不参与）
    const chosen = await room.askForDiscard(opponent, {
      count: 1,
      candidates: [...opponent.hand],
      reason: 'DoubleSword',
    });
    await room.discardCards(opponent, chosen, {
      reason: MoveReason.Discard,
      playerId: user.name,
      skillName: 'DoubleSword',
    });
    return false;
  },
});

/**
 * 青龙偃月刀：**按官方身份局规则自写**（参照那一件是国战「势备篇」版，效果完全不同）。
 *
 * 「你使用的【杀】被【闪】抵消时，可以对其再使用一张【杀】」。
 */
const blade = defineSkill({
  name: 'Blade',
  events: [Event.SlashMissed],
  frequency: Frequency.Compulsory,
  triggerable: (ev, payload: CardEffectStruct) => {
    if (ev !== Event.SlashMissed) return [];
    const user = payload.from;
    if (!wears(user, 'Blade', EquipSlot.Weapon)) return [];
    if (!payload.to.alive) return [];
    return [user];
  },
  effect: async (_ev, payload: CardEffectStruct, room, askWho) => {
    if (!askWho) return false;
    // 候选**按目标直接构造**（见 `cards/tricks.ts` 的同款说明：`usableCardsOf` 的候选是
    // 贪心的，单目标牌只列第一个合法目标）
    // 实体【杀】+ ViewAs 转化（武圣/龙胆/丈八…）统一入口；**不能带次数上限**：追刀不占本回合
    // 那一次（官方规则）。用 `canSlash` 会把「已经出过一张【杀】」算进去，追刀永远构造不出候选
    const candidates = [
      ...askWho.matchingCards('slash', HandlingMethod.Use),
      ...room.useCandidatesFor(askWho, 'slash'),
    ]
      .filter((card) => askWho.canSlash(payload.to, card, true))
      .map((card) => ({ card, targets: [payload.to] }));
    if (!candidates.length) return false;

    const answer = await room.askForUseCard(askWho, {
      candidates,
      purpose: 'blade',
      subject: payload.to,
    });
    if (!answer) return false;
    await room.notify(Notify.SkillUsed, {
      player: askWho,
      skill: 'Blade',
      detail: { target: payload.to, card: answer.card },
    });
    await room.useCard({
      from: askWho,
      card: answer.card,
      to: [payload.to],
      reason: CardUseReason.ResponseUse,
      forcedBy: 'blade',
    });
    return false;
  },
});

/**
 * 八卦阵：需要【闪】时可以先发动它并判定，红色即视为打出了一张【闪】。
 *
 * 挂在「询问前可被提供牌」上（phase17 建立的地基）。它是房间级规则，所以判的是
 * 「**被问的人**装没装它」，而不是「我被挂给了谁」。
 */
const hasBazhenVirtual = (player: Player) =>
  player.hasSkill('bazhen') && player.equips.get(EquipSlot.Armor) === undefined;

const eightDiagram = defineSkill({
  name: 'EightDiagram',
  events: [Event.CardAsked],
  frequency: Frequency.NotFrequent,
  triggerable: (_ev, payload: CardAskedStruct) => {
    // 只覆盖「**打出**一张【闪】」——黄天那种「把【闪】交给别人」要实体牌，转化不能顶
    if (payload.method !== 'response') return [];
    if (!expPatternOf(payload.pattern).match(JINK_PROBE)) return [];
    if (!wears(payload.player, 'EightDiagram', EquipSlot.Armor) && !hasBazhenVirtual(payload.player)) return [];
    // 青釭剑：只无视【杀】的防具（连判定都不做）。万箭齐发等求【闪】不是【杀】，八卦阵照常判定
    if (armorIgnored(payload.from) && isSlashKey(payload.against?.objectName ?? '')) return [];
    return [payload.player];
  },
  cost: async (_ev, payload, room, askWho) => {
    // 代出（护驾/激将等）时带上受益者：AI 不得为敌方主公烧自己的八卦阵/八阵（V1-4 同类）
    const ctx = payload.context;
    const data = ctx && (ctx.kind === 'liege' || ctx.kind === 'tribute' || ctx.kind === 'rescue') && ctx.target
      ? { beneficiary: ctx.target }
      : undefined;
    if (!wears(payload.player, 'EightDiagram', EquipSlot.Armor) && hasBazhenVirtual(payload.player)) {
      return room.askForSkillInvoke(askWho, 'bazhen', data);
    }
    return room.askForSkillInvoke(askWho, 'EightDiagram', data);
  },
  effect: async (_ev, payload: CardAskedStruct, room) => {
    const real = wears(payload.player, 'EightDiagram', EquipSlot.Armor);
    if (!real && hasBazhenVirtual(payload.player)) {
      await room.notify(Notify.SkillUsed, { player: payload.player, skill: 'bazhen', detail: { phase: 'invoke' } });
    }
    // 判定只发四道事件，M1 没有改判技能 → 全程不询问，不会撞上并发保护
    const judging: JudgeStruct = {
      who: payload.player,
      pattern: '.|red',
      good: true,
      reason: 'EightDiagram',
    };
    await room.judge(judging);
    if (!judgeGood(judging, room)) return false;

    // 无子牌的虚拟【闪】：它的两段移动是空操作（没有实体牌要搬）
    payload.provided = room.createVirtualCard('jink', CardType.Basic, []);
    payload.providedBySkill = real ? 'EightDiagram' : 'bazhen';
    return true;
  },
  // 护驾的预筛：装着它的队友即使手里没有【闪】也可能应答
  canProvide: (_room, player, pattern) =>
    (wears(player, 'EightDiagram', EquipSlot.Armor) || hasBazhenVirtual(player)) && expPatternOf(pattern).match(JINK_PROBE),
});

/**
 * 丈八蛇矛：两张手牌当一张【杀】使用或打出。
 *
 * **「手里至少两张」要在 `triggerable` 与 `effect` 两处各判一次**——南蛮入侵与决斗是
 * 无条件对每个人问【杀】的（空手也走），而 AI 一律发动技能，少判一次就会拿不足两张
 * 去 `askForDiscard` → 抛「弃置张数错误」→ 引擎无 catch → 整局死。
 *
 * 挑牌**必须用弃牌询问**（`askForDiscard` 不发 `CardAsked`，不会重入）。
 */
/** 丈八的两张手牌组合（按手牌顺序两两配对，同种子下候选顺序不漂） */
function spearPairs(room: Room, player: Player): Card[] {
  const cards: Card[] = [];
  for (let i = 0; i < player.hand.length; i++) {
    for (let j = i + 1; j < player.hand.length; j++) {
      const first = player.hand[i]!;
      const second = player.hand[j]!;
      cards.push(room.createVirtualCard('slash', CardType.Basic, [first, second]));
    }
  }
  // shortcut: 虚拟牌登记进房间牌表后永不清（既存行为），候选生成每次求值都造十几张；
  // 量级随房间回收，真要治就单开一个 change
  return cards;
}

const spear = defineSkill({
  name: 'Spear',
  events: [Event.CardAsked],
  frequency: Frequency.NotFrequent,
  triggerable: (_ev, payload: CardAskedStruct) => {
    // 同八卦阵：只覆盖「**打出**一张【杀】」，不覆盖「把牌交给别人」
    if (payload.method !== 'response') return [];
    if (!wears(payload.player, 'Spear', EquipSlot.Weapon)) return [];
    if (payload.player.hand.length < 2) return [];
    if (!expPatternOf(payload.pattern).match(SLASH_PROBE)) return [];
    return [payload.player];
  },
  cost: async (_ev, _payload, room, askWho) => room.askForSkillInvoke(askWho, 'Spear'),
  effect: async (_ev, payload: CardAskedStruct, room) => {
    const player = payload.player;
    // 技能运行期间手牌可能变，复检一次
    if (player.hand.length < 2) return false;

    const [first, second] = await room.askForDiscard(player, {
      count: 2,
      candidates: [...player.hand],
      reason: 'Spear',
      purpose: 'viewAs',
      asCard: 'slash',
      allowCancel: true,
    });
    // 弃牌询问只校验「成员合法 + 张数正确」，同一张返回两次也能过——子牌会是 `[id,id]`
    if (!first || !second || first.id === second.id) return false;

    payload.provided = room.createVirtualCard('slash', CardType.Basic, [first, second]);
    payload.providedBySkill = 'Spear';
    return true;
  },
  // 使用支：候选生成在遍历完手牌之后聚合这一份
  extraUsableCards: (room, player) => {
    if (!wears(player, 'Spear', EquipSlot.Weapon)) return [];
    return spearPairs(room, player);
  },
  // 借刀杀人/青龙偃月刀两个「求杀使用」窗口：丈八同样能把两张手牌当【杀】使用
  useCandidatesFor: (room, player, pattern) => {
    if (!wears(player, 'Spear', EquipSlot.Weapon) || !expPatternOf(pattern).match(SLASH_PROBE)) return [];
    // 与最终 useCard 的禁限校验一致：天义没赢后「不能使用【杀】」也挡掉丈八的虚拟【杀】候选（B1-F1）
    return spearPairs(room, player).filter((virtual) => !player.isCardLimited(virtual, HandlingMethod.Use));
  },
  // 激将的预筛：装着它的队友即使手里没有真【杀】也可能应答
  canProvide: (_room, player, pattern) =>
    wears(player, 'Spear', EquipSlot.Weapon) &&
    player.hand.length >= 2 &&
    expPatternOf(pattern).match(SLASH_PROBE),
});

/**
 * 方天画戟：这张【杀】若是**最后一张手牌**，额定目标数上限 +2（最多 3 个目标）。
 *
 * 判据两半：手里只剩一张，**且**那张就是正在使用的这张。只判张数会误判
 * （别人问牌时也可能只剩一张）。
 */
const halberd = defineSkill({
  name: 'Halberd',
  events: [],
  frequency: Frequency.Compulsory,
  triggerable: () => [],
  targetLimitExtra: (self, card) => {
    if (!wears(self, 'Halberd', EquipSlot.Weapon)) return 0;
    return self.hand.length === 1 && self.hand[0]!.id === card.id ? 2 : 0;
  },
});

/**
 * 贯石斧：使用的【杀】被【闪】抵消时，可以弃置两张牌令它依然对那个目标生效。
 *
 * 弃置候选是**手牌 + 装备区**，**武器本身不算排除**（官方是「弃置两张牌」；
 * 参照把那件武器排除了，别抄）。参照的可弃牌还含判定区，本项目 `discardableCards()`
 * 不含——M1 的装备判定区没有可弃的牌，记入偏离。
 */
const axe = defineSkill({
  name: 'Axe',
  events: [Event.SlashMissed],
  frequency: Frequency.NotFrequent,
  triggerable: (_ev, payload: CardEffectStruct) => {
    const user = payload.from;
    if (!wears(user, 'Axe', EquipSlot.Weapon)) return [];
    if (!payload.to.alive) return [];
    return user.discardableCards().length >= 2 ? [user] : [];
  },
  cost: async (_ev, _payload, room, askWho) => room.askForSkillInvoke(askWho, 'Axe'),
  effect: async (_ev, payload: CardEffectStruct, room, askWho) => {
    if (!askWho) return false;
    const candidates = askWho.discardableCards();
    if (candidates.length < 2) return false;

    const chosen = await room.askForDiscard(askWho, { count: 2, candidates, reason: 'Axe' });
    // 弃牌询问不拦「同一张返回两次」，第二张会因「不在区域里」抛错 → 整局死
    if (new Set(chosen.map((card) => card.id)).size !== chosen.length) return false;
    await room.discardCards(askWho, chosen, {
      reason: MoveReason.Discard,
      playerId: askWho.name,
      skillName: 'Axe',
    });
    // 置位即可——【杀】的结算读它并落回命中分支（与 `nullified` 同形）
    payload.forced = true;
    await room.notify(Notify.SkillUsed, {
      player: askWho,
      skill: 'Axe',
      detail: { target: payload.to, card: payload.card },
    });
    return false;
  },
});

/**
 * 青釭剑：**没有触发体**。它描述的是「这张【杀】无视防具」这条性质，
 * 真正的判据在防具一侧（`armorIgnored`）。注册表要求技能名 === `objectName`，注册即可。
 */
const qinggangSword = defineSkill({
  name: 'QinggangSword',
  events: [],
  frequency: Frequency.Compulsory,
  triggerable: () => [],
});

registerEquipSkill('Crossbow', crossbow);
registerEquipSkill('EightDiagram', eightDiagram);
registerEquipSkill('Spear', spear);
registerEquipSkill('Halberd', halberd);
registerEquipSkill('Axe', axe);
registerEquipSkill('QinggangSword', qinggangSword);
registerEquipSkill('RenwangShield', renwangShield);
registerEquipSkill('KylinBow', kylinBow);
registerEquipSkill('IceSword', iceSword);
registerEquipSkill('DoubleSword', doubleSword);
registerEquipSkill('Blade', blade);

const chiTu = horse('ChiTu', -1, EquipSlot.OffensiveHorse);
const daYuan = horse('DaYuan', -1, EquipSlot.OffensiveHorse);
const ziXing = horse('ZiXing', -1, EquipSlot.OffensiveHorse);
const jueYing = horse('JueYing', 1, EquipSlot.DefensiveHorse);
const diLu = horse('DiLu', 1, EquipSlot.DefensiveHorse);
const zhuaHuangFeiDian = horse('ZhuaHuangFeiDian', 1, EquipSlot.DefensiveHorse);

registerEquipSkill('ChiTu', chiTu);
registerEquipSkill('DaYuan', daYuan);
registerEquipSkill('ZiXing', ziXing);
registerEquipSkill('JueYing', jueYing);
registerEquipSkill('DiLu', diLu);
registerEquipSkill('ZhuaHuangFeiDian', zhuaHuangFeiDian);

/** 装备技能怎么进游戏：这些技能是**房间级规则**，由 `Room` 在构造时注册（见 `room.ts`） */
export const EQUIPMENT_SKILLS: readonly TriggerSkill[] = [
  crossbow,
  renwangShield,
  kylinBow,
  iceSword,
  doubleSword,
  blade,
  eightDiagram,
  spear,
  halberd,
  axe,
  qinggangSword,
  // 六匹马
  chiTu,
  daYuan,
  ziXing,
  jueYing,
  diLu,
  zhuaHuangFeiDian,
];
