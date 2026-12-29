/**
 * 基础类型。
 *
 * 枚举一律用 `as const` 对象而非 TS enum：可被 esbuild 擦除、无运行时对象、
 * 且值可直接序列化（录像与调试日志会用到）。
 *
 * 命名沿用参照仓库 `src/core/card.h:59` 的 Suit / Color / HandlingMethod，
 * 以及 `src/core/player.h:83` 的 Phase。
 */

export const Suit = {
  Spade: 'spade',
  Club: 'club',
  Heart: 'heart',
  Diamond: 'diamond',
  /** 无花色（部分锦囊/装备不印花色） */
  NoSuit: 'nosuit',
  /** 无花色但整体定红：虚拟牌由多张同色牌构成时聚合出（`card.cpp:144`） */
  NoSuitRed: 'nosuitRed',
  /** 无花色但整体定黑：同上 */
  NoSuitBlack: 'nosuitBlack',
} as const;
export type Suit = (typeof Suit)[keyof typeof Suit];

export const Color = {
  Red: 'red',
  Black: 'black',
  Colorless: 'colorless',
} as const;
export type Color = (typeof Color)[keyof typeof Color];

export function colorOf(suit: Suit): Color {
  if (suit === Suit.Heart || suit === Suit.Diamond || suit === Suit.NoSuitRed) return Color.Red;
  if (suit === Suit.NoSuit) return Color.Colorless;
  return Color.Black;
}

export const CardType = {
  Basic: 'basic',
  Trick: 'trick',
  Equip: 'equip',
} as const;
export type CardType = (typeof CardType)[keyof typeof CardType];

/**
 * 装备槽位。
 *
 * **修正了 M0 的一个错误**：原值是 `OffensiveHorse: '+1'` / `DefensiveHorse: '-1'`，
 * 与参照仓库相反——那边的 `DefensiveHorse` 默认修正是 **+1**（+1 马，使「他人到你」
 * 更远，与直觉相反，`src/package/standard.h:186/194`）。两个值本身就是那对写反的数字，
 * 所以这里直接改成描述性取值：距离修正由**槽位**推出，不再在值里重复编码那个数字。
 */
/**
 * 一张牌正被如何处理。照参照仓库 `src/core/card.h` 的 `HandlingMethod`。
 *
 * 「使用」与「打出」必须分开：响应性质的出牌（打出一张【闪】）不产生「使用」语义，
 * 因此两者各有一套禁限与历史。
 */
export const HandlingMethod = {
  Use: 'use',
  Response: 'response',
  Discard: 'discard',
  Recast: 'recast',
  Pindian: 'pindian',
  /** 「无」：还没有确定如何处理，禁限判定对它恒为假 */
  None: 'none',
} as const;
export type HandlingMethod = (typeof HandlingMethod)[keyof typeof HandlingMethod];

export const EquipSlot = {
  Weapon: 'weapon',
  Armor: 'armor',
  /** 进攻马：使「你到他人」的距离减 1（参照 correct = -1） */
  OffensiveHorse: 'offensiveHorse',
  /** 防御马：使「他人到你」的距离加 1（参照 correct = +1） */
  DefensiveHorse: 'defensiveHorse',
} as const;
export type EquipSlot = (typeof EquipSlot)[keyof typeof EquipSlot];

export const Kingdom = {
  Wei: 'wei',
  Shu: 'shu',
  Wu: 'wu',
  Qun: 'qun',
} as const;
export type Kingdom = (typeof Kingdom)[keyof typeof Kingdom];

export const Gender = { Male: 'male', Female: 'female' } as const;
export type Gender = (typeof Gender)[keyof typeof Gender];

/** 身份局身份。参照仓库有同名枚举（`src/core/player.h:89`）但无任何规则实现。 */
export const Role = {
  Lord: 'lord',
  Loyalist: 'loyalist',
  Rebel: 'rebel',
  Renegade: 'renegade',
} as const;
export type Role = (typeof Role)[keyof typeof Role];

/** 阶段。照搬 `src/core/player.h:83`，去掉 PhaseNone（用 NotActive 表达）。 */
export const Phase = {
  RoundStart: 'roundStart',
  Start: 'start',
  Judge: 'judge',
  Draw: 'draw',
  Play: 'play',
  Discard: 'discard',
  Finish: 'finish',
  NotActive: 'notActive',
} as const;
export type Phase = (typeof Phase)[keyof typeof Phase];

/** 照搬 `src/core/skill.h:35-46`。 */
export const Frequency = {
  Frequent: 'frequent',
  NotFrequent: 'notFrequent',
  Compulsory: 'compulsory',
  Limited: 'limited',
  Wake: 'wake',
} as const;
export type Frequency = (typeof Frequency)[keyof typeof Frequency];

export const DamageNature = {
  Normal: 'normal',
  Fire: 'fire',
  Thunder: 'thunder',
} as const;
export type DamageNature = (typeof DamageNature)[keyof typeof DamageNature];

/**
 * 一张牌的身份。行为（可用性、目标、结算）不在这里，由 `src/engine/cards/` 的
 * CardDef 提供——同一 objectName 可有多张实例（花色点数不同）。
 */
export interface Card {
  /** 实体牌 id >= 1；虚拟牌 id < 0（照 `card.cpp:440-442` 的 `m_id < 0`） */
  readonly id: number;
  /** 沿用参照仓库 key，如 'slash' / 'jink' / 'Crossbow'（装备沿用其原始大小写） */
  readonly objectName: string;
  readonly suit: Suit;
  readonly number: number;
  readonly type: CardType;
  /**
   * 虚拟牌的子牌实体 id；实体牌不设此字段。
   * 虚拟牌的 suit/number 由子牌聚合而来，存的是聚合结果（本项目字段是数据不是方法）。
   */
  readonly subcards?: readonly number[];
  /** 神速等虚拟【杀】：无视距离限制（仅目标合法性使用，不改实体牌） */
  ignoreDistance?: boolean;
  /** ViewAs 转化技能 key（倾国/武圣/龙胆/看破/急救/奇袭/国色/乱击/双雄）：仅用于日志与归因 */
  viewAsSkill?: string;
  /** 离间虚拟【决斗】：无色、无实体子牌，且不能被【无懈可击】响应（isCancelable 直接为假） */
  nonCancelable?: boolean;
  /** 重铸候选（连环，批次 8）：出牌阶段选它 = 弃置子牌并摸一张，不视为使用 */
  recast?: boolean;
}

import type { Player } from './player';

/** 伤害结算的上下文。照搬 `src/core/structs.h` 的 DamageStruct。 */
export interface DamageStruct {
  from?: Player;
  to: Player;
  damage: number;
  nature: DamageNature;
  card?: Card;
  /** 铁索连环传导（M1.5） */
  chain: boolean;
  /** 伤害转移目标（M1.5） */
  transferredFrom?: Player;
  /**
   * 这次伤害被防止（链中任一道通知返回真）。省略即假——「默认假」是字段级约定。
   * 参照的字段名就是 prevented（`structs.h:35-59`），别改名。
   */
  prevented?: boolean;
  /** 防止这次伤害的技能 key（如 `IceSword`）——由防止方在返回真之前写进共享负载，供日志注明原因 */
  preventedBy?: string;
  /**
   * 转移标记（天香）：`DamageInflicted` 的技能在返回真之前把新目标写进 `transferTo`，
   * `damage()` 据此不再对小乔扣血/发防止通知，而是以同一来源、牌、属性与点数向新目标
   * 重入完整伤害链（新伤害负载带 `transferredFrom = 小乔` 与 `transferReason`）。
   */
  transferTo?: Player;
  /** 转移原因 key（`tianxiang`）：随重入的伤害负载带给「伤害结算结束时摸牌」的后续监听者 */
  transferReason?: string;
}

/** `DrawNCards` 事件的负载。技能可改写 `n`（如英姿），所以是可变对象。 */
export interface DrawNCardsStruct {
  player: Player;
  n: number;
  /** 是否来自摸牌阶段（`proceedPhase` Draw 传入）；无中/遗计/闭月等技能摸牌不带此标记，英姿只认它 */
  drawPhase?: boolean;
}

export interface CardsDrawnStruct {
  player: Player;
  cards: Card[];
}

/** `HpRecover` 事件的负载（批次 8，旧经典 Chibi：不屈在回复体力后移除多余的不屈牌） */
export interface HpRecoverStruct {
  player: Player;
  amount: number;
  hpBefore: number;
  hpAfter: number;
  source?: string;
}

/**
 * 用牌的起因。照搬参照仓库 `CardUseStruct::CardUseReason`（`structs.h:93-98`）。
 * 主动使用与响应式的规则差异（禁限、历史、结算）都从这里分叉。
 */
export const CardUseReason = {
  Unknown: 'unknown',
  /** 出牌阶段的主动使用 */
  Play: 'play',
  /** 响应式打出（【闪】/【无懈可击】） */
  Response: 'response',
  /** 响应式使用（如【无懈可击】这类既响应又产生「使用」语义的牌） */
  ResponseUse: 'responseUse',
} as const;
export type CardUseReason = (typeof CardUseReason)[keyof typeof CardUseReason];

/**
 * 一次用牌的上下文。**payload 是共享可变对象**：技能在 `TargetChoosing` /
 * `TargetConfirming` 里就地改 `to` 即可改写本次的目标（照 `gamerule.cpp:397-419`），
 * 结算跟着变。改目标不靠事件返回值——`TargetConfirming` 的返回值在参照里被忽略。
 */
export interface CardUseStruct {
  from: Player;
  card: Card;
  to: Player[];
  /** 由调用方声明；phase05 只带不读（响应路径属 phase09） */
  reason?: CardUseReason;
  /**
   * 这张牌是被哪个技能迫使使用的（只用于日志区分）：`collateral` =【借刀杀人】令杀手出【杀】，
   * `blade` =【青龙偃月刀】追刀。省略即主动使用/普通响应。
   */
  forcedBy?: 'collateral' | 'blade' | 'luanwu';
  /**
   * 用牌期间要跟着走到逐目标结算的附加信息（见 `UseExtras`）。
   *
   * **同一个对象**会被透传给每个目标的结算负载——`onUse` 放进去的东西、以及某个目标
   * 的 `onEffect` 就地改的东西，后面的目标都看得到。
   */
  extras?: UseExtras;
}

/**
 * 用牌过程中需要跨事件、跨目标传递的附加信息。
 *
 * 为什么需要它：本项目没有参照的 tag 系统，而有些牌的信息**不在 `to` 里**——
 * 借刀杀人的靶子在 `onUse` 里就被裁掉了，五谷丰登摆出来的牌池要跟着每个目标走。
 *
 * shortcut: 目前两个消费者，都只需要「一个可变的小袋子」。第三个消费者出现时，
 * 该考虑换成更强的类型（而不是继续往这个接口里加字段）。
 */
export interface UseExtras {
  /** 借刀杀人：使用者指定的「被杀者」 */
  collateralVictim?: Player;
  /** 五谷丰登：摆出来给全场取的牌（每被取走一张就少一张） */
  pool?: Card[];
  /**
   * 五谷丰登（phase42）：已经选走、但尚未入手的牌，按选择顺序记录。
   * 全员选完由 `onUsed` 统一发给各选牌者；`onEffect` 不再当场 obtain。
   */
  gracePicks?: { chooser: Player; card: Card }[];
  /** 五谷丰登收尾幂等标记：统一发放/余牌弃置/Finished 已收口，正常与 finally 再入不重复 */
  graceClosed?: boolean;
  /**
   * 铁骑/烈弓：这些目标已不能被【闪】响应这张【杀】（只属于这一次用牌）。
   * 由 `general-skills.ts` 的 `tieqi`/`liegong` 在 `TargetChosen` 写入，`cards/basic.ts` 的【杀】结算读取。
   */
  noJink?: Player[];
  /** 目标座位 → 封【闪】归因的技能 key（`tieqi` / `liegong`），仅用于跳过求闪日志的归因 */
  noJinkBy?: Record<number, string>;
}

export interface PhaseChangeStruct {
  from: Phase;
  to: Phase;
}

/**
 * 一次判定。照参照 `JudgeStruct`（`structs.h:351-373`），但**不缓存结果**：
 * 结果由 `judgeGood()` 按**当前判定牌现算**——改判换牌之后所有读取者自动拿到新结果，
 * 不存在参照里「改判后忘了重算」那个坑（见 change 的 design D1）。
 *
 * **这是共享可变对象**：`judge()` 会往里写 `card`，「抽牌前」那道通知的技能也可以写。
 */
export interface JudgeStruct {
  who: Player;
  /** 判定牌。抽牌前由引擎抽并填入；技能在「抽牌前」就地改写即可换掉它（甚至不抽牌） */
  card?: Card;
  /** 表达式（语法见 `exp-pattern.ts`），默认匹配任意牌 */
  pattern: string;
  /** 期望语义：表达式命中时算不算「成功」 */
  good: boolean;
  /** 判定原因（技能名 / 牌名），进移动原因的事件名，供监听者区分是哪一次判定 */
  reason: string;
  /** 可选：与该判定关联的目标（如铁骑指定的【杀】目标），供改判 AI 判断受益/受害 */
  target?: Player;
}

/**
 * 「要哪张牌」这道询问**之前**发出的通知的负载（见 `Event.CardAsked`）。
 *
 * **共享可变对象**：技能就地置 `provided` 即表示「这张牌由我提供」——引擎不再问本人、
 * 直接以它作答。与 `CardEffectStruct.nullified`、`BeforeCardsMove` 的三数组是同一约定。
 */
export interface CardAskedStruct {
  player: Player;
  /** 要求的表达式（照 `CardRequest.pattern`） */
  pattern: string;
  /**
   * 这次询问的处理方式（照 `CardRequest.method`）：`'use'` = 主动使用 / 交出，
   * `'response'` = 打出。
   *
   * 转化类技能要按它分流：「把两张手牌当【杀】**打出**」不覆盖「把一张【闪】**交给**别人」
   * （黄天），后者给出去的必须是实体牌。
   *
   * 注意 `'use'` 把「主动使用」与「交出」合在一格（求桃也是 `'use'`）。将来若出现
   * 「把牌转化后交出去」的技能，这个两值字段就不够用，要拆开。
   */
  method: 'use' | 'response';
  /**
   * 这次询问的**来源**（是「谁在用那张牌」），由调用方按需填上；省略即「没有来源」。
   *
   * 青釭剑的「无视防具」靠它判：【杀】问【闪】的那一处填使用者，八卦阵在触发时
   * 判「来源身上有没有青釭剑」。**无状态**——不记在玩家身上，就没有清理点的泄漏。
   */
  from?: Player;
  /**
   * 这次询问针对的那张牌（【杀】问【闪】时是那张【杀】，万箭/南蛮问闪/杀时是那张锦囊）。
   * 青釭剑只对【杀】的防具生效：八卦阵据此区分「杀求闪」与「万箭求闪」。
   */
  against?: Card;
  /** 技能提供的牌；省略即「没人提供」 */
  provided?: Card;
  /** 提供这张牌的**另一个人**（护驾/激将的同势力角色）；省略即由被问者自己的技能提供 */
  provider?: Player;
  /** 本次询问的语义上下文（求桃的受益者等）；仅供响应转化技能判断是否发动 */
  context?: import('./agent').CardRequestContext;
  /** 提供方式：`EightDiagram` / `Spear`（被问者自己的装备技能）或 `hujia` / `jijiang`（他人代出） */
  providedBySkill?: string;
  /**
   * 代出虚拟牌时**内层真正生成这张牌的技能**（`EightDiagram` / `Spear`）。
   * 例：关羽靠丈八蛇矛把两张牌当【杀】替刘备响应激将 —— `providedBySkill='jijiang'`、
   * `providedVia='Spear'`。外层的提供方式不能被内层覆盖，两者分别保留。
   */
  providedVia?: string;
}

/**
 * 「游戏结束」事件的负载：哪一方赢了。
 *
 * **胜方按身份算，不按存活算**——「反贼胜」可能是一群已经阵亡的反贼（他们的阵营达成了
 * 目标：「主公死了」）。
 */
export interface GameOverStruct {
  winners: Player[];
}

export interface DyingStruct {
  who: Player;
  damage?: DamageStruct;
}

export interface DeathStruct {
  who: Player;
  damage?: DamageStruct;
  killer?: Player;
}

// ── 牌的移动 ──────────────────────────────────────────────────────────────
//
// 形状照参照仓库 `src/core/player.h:84-88`（Place）、`src/core/structs.h:116-207`
// （CardMoveReason）、`:209-307`（两个移动结构）。

/**
 * 牌所处的位置。取值与顺序照 `src/core/player.h:84-88`。
 *
 * **有实体容器的**：Hand（`player.hand`）、Equip（`player.equips`）、
 * DelayedTrick（`player.judgeZone`）、DiscardPile、DrawPile。
 * **无容器的**：Table（移动中转/亮出）、Judge（判定牌暂存）、Special（自定义牌区）
 * ——这些只由位置记录承载。详见 `Room.setCardMapping`。
 */
export const Place = {
  Hand: 'hand',
  Equip: 'equip',
  DelayedTrick: 'delayedTrick',
  Judge: 'judge',
  Special: 'special',
  DiscardPile: 'discardPile',
  DrawPile: 'drawPile',
  Table: 'table',
  Unknown: 'unknown',
  WuGu: 'wuGu',
  DrawPileBottom: 'drawPileBottom',
} as const;
export type Place = (typeof Place)[keyof typeof Place];

/**
 * 移动原因。父类占低四位、子类在高位（照 `structs.h:168`），
 * 判类用 `baseReason(r) === MoveReason.Discard`。
 */
export const MoveReason = {
  Unknown: 0x00,
  Use: 0x01,
  Response: 0x02,
  Discard: 0x03,
  Recast: 0x04,
  Pindian: 0x05,
  Draw: 0x06,
  GetCard: 0x07,
  Show: 0x08,
  Transfer: 0x09,
  Put: 0x0a,

  LetUse: 0x11,
  Retrial: 0x12,
  RuleDiscard: 0x13,
  Give: 0x17,
  Turnover: 0x18,
  Swap: 0x19,
  NaturalEnter: 0x1a,
  Throw: 0x23,
  Extraction: 0x27,
  Judge: 0x28,
  Override: 0x29,
  RemoveFromPile: 0x2a,
  Dismantle: 0x33,
  GotBack: 0x37,
  Preview: 0x38,
  ExchangeFromPile: 0x39,
  Judgedone: 0x3a,
  Recycle: 0x47,
  Demonstrate: 0x48,
  ChangeEquip: 0x4a,
  Rob: 0x57,
  PreviewGive: 0x67,
} as const;
export type MoveReason = (typeof MoveReason)[keyof typeof MoveReason];

/** 取父类（`S_MASK_BASIC_REASON`） */
export const MoveReasonMask = 0x0f;

export function baseReason(reason: MoveReason): MoveReason {
  return (reason & MoveReasonMask) as MoveReason;
}

/**
 * 一次移动的原因，含附加信息。照 `structs.h:116-207` 的 class。
 *
 * `targetId` 只给 UI 用，**不要拿它做触发判定**（参照仓库原注释即此意）。
 */
export interface CardMoveReason {
  readonly reason: MoveReason;
  /** 起因角色（不是来源角色） */
  readonly playerId?: string;
  readonly targetId?: string;
  readonly skillName?: string;
  readonly eventName?: string;
}

export function moveReason(
  reason: MoveReason,
  extra: Omit<CardMoveReason, 'reason'> = {},
): CardMoveReason {
  return { reason, ...extra };
}

/**
 * 一次原子移动请求。`from` / `fromPlace` 可省略——`breakDownCardMoves` 会用
 * 位置记录（`Room.getCardOwner` / `getCardPlace`）把它们补出来，
 * 与参照仓库 `_fillMoveInfo`（`room.cpp:3839-3857`）同理。
 *
 * **不含**参照仓库的 `open`（可见性）：单机无隐藏信息面，它恒为同一个值，
 * 放进合并/拆分键里不产生任何区分度。见 proposal 的 Non-Goals。
 */
/**
 * 单目标结算的上下文，也是 `CardEffected` 事件的负载。
 *
 * **它是共享可变对象**：技能在 `CardEffected` 里就地把 `nullified` 置真，就能让这张牌
 * 对这个目标失效。不靠事件返回值表达——返回值是「打断」语义（见 `Room.trigger`）。
 */
export interface CardEffectStruct {
  from: Player;
  to: Player;
  card: Card;
  /**
   * **仅展示用**：延时锦囊的最初使用者。判定阶段重放延时锦囊时 `from` 是当前判定区的持有者
   * （实际结算语义不变），但无懈询问的提示、`Nullified.against.from` 与日志必须写最初使用者。
   * 即时牌与反无懈递归不设此字段（省略即 `from` 就是使用者）。闪电在判定区之间传递后仍保留最初使用者。
   */
  originalUser?: Player;
  /**
   * 已被预置无效（技能置真）。省略即假——「默认假」是字段级约定，不是每次构造都要写一遍。
   */
  nullified?: boolean;
  /**
   * 被闪避之后**改判为命中**（技能置真）。与 `nullified` 同形：技能置位、【杀】的结算读它。
   *
   * 贯石斧用。**不要**靠重发 `SlashHit` 表达这件事——伤害内联在【杀】的命中分支里，
   * 不在那个事件的处理器里（见 `cards/basic.ts`）。
   */
  forced?: boolean;
  /**
   * 用牌期间的附加信息，由 `useCard` 从用牌上下文**按引用**透传过来（见 `UseExtras`）。
   * 同一个对象贯穿这次用牌的全部目标。
   */
  extras?: UseExtras;
}

export interface CardsMoveStruct {
  cardIds: number[];
  from?: Player;
  to?: Player;
  fromPlace?: Place;
  toPlace: Place;
  /** 仅 Place.Special 用 */
  fromPileName?: string;
  toPileName?: string;
  reason: CardMoveReason;
  /** 本次移动是否使来源玩家的手牌恰好清空（`separateMoves` 算出） */
  isLastHandcard?: boolean;
}

/**
 * 合并后的移动。同一 `(from, to, toPlace, toPileName)` 的多次请求并成一条
 * （合并键照 `room.h:452-455`，**不含 fromPlace**），因此来源区域是**逐牌**的。
 *
 * 三个并行数组 `cardIds` / `fromPlaces` / `fromPileNames` 必须等长——
 * 技能改写时一律用 `spliceCard()`，不要手写三处 splice。
 */
export interface CardsMoveOneTimeStruct {
  cardIds: number[];
  /** 每张牌各自的来源区域 */
  fromPlaces: Place[];
  /** 每张牌各自的来源牌区名（仅 Place.Special 非空） */
  fromPileNames: string[];
  toPlace: Place;
  toPileName: string;
  from?: Player;
  to?: Player;
  reason: CardMoveReason;
  isLastHandcard?: boolean;

  // ── 两段式移动（经 PlaceTable 中转）保留的原始目标 ──
  originFrom?: Player;
  originTo?: Player;
  originFromPlace?: Place;
  originToPlace?: Place;
  originFromPileName?: string;
  originToPileName?: string;
}
