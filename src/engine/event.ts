import type { Player } from './player';
import type { Room } from './room';
import type {
  Card,
  CardAskedStruct,
  CardEffectStruct,
  CardUseStruct,
  CardsDrawnStruct,
  CardsMoveOneTimeStruct,
  DamageStruct,
  DeathStruct,
  DrawNCardsStruct,
  DyingStruct,
  Frequency,
  GameOverStruct,
  HpRecoverStruct,
  JudgeStruct,
  PhaseChangeStruct,
} from './types';

/**
 * 技能触发事件。完整列表见参照仓库 `src/core/structs.h:471-577`（77 个）。
 * 这里按里程碑增量补齐，只列已实现的事件——不要提前登记用不上的事件，
 * 否则负载类型会变成一堆 `unknown`。
 *
 * M0 已列：回合/阶段/摸牌/询问骨架事件。
 * M1a 补：CardUsed / CardResponded / 伤害链 / 濒死 / 死亡。
 */
export const Event = {
  GameStart: 'GameStart',
  GameOver: 'GameOver',

  TurnStart: 'TurnStart',
  TurnEnd: 'TurnEnd',

  PhaseChanging: 'PhaseChanging',
  PhaseSkipping: 'PhaseSkipping',
  PhaseStart: 'PhaseStart',
  PhaseProceeding: 'PhaseProceeding',
  PhaseEnd: 'PhaseEnd',

  DrawNCards: 'DrawNCards',
  CardDrawn: 'CardDrawn',

  /**
   * 移动**前**，payload 是**共享可变对象**——技能就地改 `cardIds` / `fromPlaces` /
   * `fromPileNames` / `toPlace` 即可改写这次移动，改动在实体位移之前生效。
   *
   * 契约（三条，违反会静默出错）：
   * 1. 一律 `return false`。返回 true 是「打断」语义，会让后续技能看不到这次移动。
   * 2. 改并行数组一律用 `spliceCard(move, i)`，不要手写三处 splice——漏一处长度就不齐了。
   * 3. 技能若要在这里**另发起一次移动**，必须自过滤，两道都要：
   *    ① 用移动原因（`reason.skillName`）认出自已发起的移动并跳过——只按 cardIds 过滤挡不住，
   *    因为嵌套移动的事件里同样含那张牌，会无限递归；
   *    ② 只处理自己关心的牌。
   */
  BeforeCardsMove: 'BeforeCardsMove',

  /** 移动**后**（全部物理位移已完成）。参照仓库只有这两个移动事件，没有 `CardsMoved`。 */
  CardsMoveOneTime: 'CardsMoveOneTime',

  /**
   * 使用**前**，payload 是**共享可变对象**（`CardUseStruct`）——技能就地改 `to`
   * 即可改写本次目标，改动在牌离开使用者区域之前生效。
   */
  PreCardUsed: 'PreCardUsed',

  CardUsed: 'CardUsed',
  CardResponded: 'CardResponded',

  /**
   * 四个目标事件。**粒度各不相同**（写错会让技能的触发次数错，照 `gamerule.cpp:397-448`）：
   *   - `TargetChoosing`   整批 1 次，当事角色是使用者
   *   - `TargetConfirming` 逐目标各 1 次，当事角色是那个目标
   *   - `TargetChosen`     整批 1 次，当事角色是使用者
   *   - `TargetConfirmed`  遍历在场**全员**各 1 次，当事角色是遍历到的那个角色
   * 前两个是**改目标的挂点**：技能改 payload 的 `to` 即改了结算目标。
   */
  TargetChoosing: 'TargetChoosing',
  TargetConfirming: 'TargetConfirming',
  TargetChosen: 'TargetChosen',
  TargetConfirmed: 'TargetConfirmed',

  /**
   * 「要哪张牌」这道询问**之前**发出。负载是**共享可变对象**（`CardAskedStruct`）：
   * 技能就地置 `provided` 即表示「这张牌由我提供」——引擎不再问本人，直接以它作答。
   *
   * 护驾与激将挂在这里（「令其他魏势力角色依次打出一张【闪】，有人打出则视为曹操打出」）。
   *
   * **发射时机是硬约束**：它必须发在询问层的并发保护**之前**——技能的处理器里会向
   * **被问的那个人自己**再发起询问（「要不要发动护驾」），晚一步就会撞上「不能并发询问」。
   */
  CardAsked: 'CardAsked',

  /** 牌进弃牌堆之后（照 `card.cpp:752`）。 */
  CardFinished: 'CardFinished',

  /**
   * **逐目标**的「这张牌即将对这个目标生效」。粒度与 phase05 的四个目标事件不同，
   * 它是**每个目标各一次**。
   *
   * payload（`CardEffectStruct`）是**共享可变对象**，契约三条：
   * 1. 技能就地把 `nullified` 置真即可让这张牌对这个目标失效；
   * 2. 一律 `return false`——返回 true 是「打断」语义，只会让后续技能看不到这次结算；
   *    取消与否**只看负载字段**，不看返回值（这是本项目与参照的有意差别，见 change 的 spec
   *    「返回值不作数」与 proposal 的偏离 #5）；
   * 3. 改的是**这一次**结算，不影响别的目标、不影响牌进弃牌堆。
   */
  CardEffected: 'CardEffected',

  /**
   * 【杀】对该目标的三段挂点。**三道的当事角色不统一**（照 `room.cpp:567` 与 `:583-592`）：
   *
   * - `SlashEffected`：「这张【杀】即将对这个目标生效」。**当事角色是目标**——挂这里的
   *   是**被打的人**的防具（仁王盾；八卦阵挂的是 `CardAsked`，不是这里）。负载是**共享可变对象**，技能就地置
   *   `nullified` 即令这张【杀】对该目标失效（与 `CardEffected` 同一约定：取消与否看
   *   负载字段，不看返回值；参照的防具写的是 `return true`，别照抄）。
   * - `SlashHit` / `SlashMissed`：命中与被闪避。**当事角色是使用者**——挂这里的是
   *   出杀的人的武器（麒麟弓在命中时、贯石斧在被闪避时改判）。命中只在目标存活时发。
   *
   * **不发**参照的 `SlashProceed` / `JinkEffect`：前者的形态由「需要几张【闪】」决定，
   * 只有「无双」类技能会设（当前 51 将池里已实装的只有马超的马术/铁骑、张飞的咆哮与 4 个主公技，没有已实装的这类技能）；
   * 后者在标准包无监听者，其消费者（古锭刀类）在 M1.5。
   * 补它们时注意参照的位置：`SlashProceed` 要发在**目标存活守卫之前**
   * （参照的守卫在它的 handler 里，`gamerule.cpp:680`），否则挂在它上面的技能对已阵亡
   * 目标会比参照少看到一次通知。
   */
  SlashEffected: 'SlashEffected',
  /** 【杀】已通过防具/无效判定、求【闪】之前：当事角色是使用者，payload 含 from/to/card/extras（烈弓现算） */
  SlashProceeding: 'SlashProceeding',
  SlashHit: 'SlashHit',
  SlashMissed: 'SlashMissed',

  /**
   * 伤害链的十道通知，顺序即契约（照 `room.cpp:3401-3488`）。负载全程是**同一个**
   * `DamageStruct` 对象——技能在第一道里改写 `damage`/`nature`，后续每一道都读得到。
   *
   * 语义速查：
   *   - `ConfirmDamage`：仅非连环且非转移时发；**无返回值语义**，只靠改负载生效
   *   - `Predamage`：返回真 = 整个伤害作废并**直接结束**（连 `DamageComplete` 都不发）
   *   - `DamageForseen` / `DamageCaused` / `DamageInflicted`：返回真 = 防止
   *     （跳过剩余通知、不扣体力，收尾时把负载的 `prevented` 置真）
   *   - `PreDamageDone` / `Damage` / `Damaged`：返回值被忽略
   *   - `DamageComplete`：**无条件**发（`Predamage` 那条路径除外）
   *
   * `DamageCaused` 与 `Damage` 仅在伤害**有来源角色**时发。
   */
  ConfirmDamage: 'ConfirmDamage',
  Predamage: 'Predamage',
  DamageForseen: 'DamageForseen',
  DamageCaused: 'DamageCaused',
  DamageInflicted: 'DamageInflicted',
  PreDamageDone: 'PreDamageDone',
  // 体力在 DamageDone 与 Damage 之间被扣减——参照把它放在 DamageDone 的 GameRule
  // handler 里，本项目没有那一层，就落在同一个位置（见 change 的 design D1）
  DamageDone: 'DamageDone',
  Damage: 'Damage',
  Damaged: 'Damaged',
  DamageComplete: 'DamageComplete',

  /**
   * 濒死与死亡（照 `structs.h:520-528`）。
   *
   * 顺序：`Dying`（逐人一次，任一时点体力回正就停）→ 逐人求桃 → 求桃结束 →
   * `QuitDying`（濒死者身上一次）；救不回来则 `GameOverJudge` → `Death`（当时存活者
   * 与死者各一次）→ `BuryVictim`（角色退场）。
   *
   * **当事角色各不相同**：`Dying` 是当时遍历到的那个角色，`QuitDying` 与 `BuryVictim`
   * 是濒死者/死者本人，`Death` 是当时存活的每一个角色（含死者自己）。
   */
  /**
   * 判定（照 `structs.h:497-500`）。四道，顺序即契约：
   *   `StartJudge`（抽牌**前**，返回真则**不抽牌**——技能自己指定判定牌）
   *   → `AskForRetrial`（抽牌后，**对每个存活角色各一次**，改判技能在这一步换牌）
   *   → `FinishRetrial`（全部改判结束）→ `FinishJudge`（最后，判定牌的收尾在它之后）
   *
   * 注意：**没有** `PostJudge` / `Judge` 这两个事件——参照里不存在（别按常见实现猜）。
   * 判定成不成**不看事件返回值**，由 `good === 表达式是否匹配` 决定。
   */
  StartJudge: 'StartJudge',
  AskForRetrial: 'AskForRetrial',
  FinishRetrial: 'FinishRetrial',
  FinishJudge: 'FinishJudge',

  Dying: 'Dying',
  /** 求桃结束（旧经典 Chibi 的 AskForPeachesDone）：不屈在这里移除多余牌并决定是否不死 */
  AskForPeachesDone: 'AskForPeachesDone',
  QuitDying: 'QuitDying',
  /** 回复体力之后（旧经典 Chibi HpRecover）：不屈据此移除不屈牌 */
  HpRecover: 'HpRecover',
  Death: 'Death',
  GameOverJudge: 'GameOverJudge',
  BuryVictim: 'BuryVictim',
} as const;
export type Event = (typeof Event)[keyof typeof Event];

/**
 * 事件 → 负载类型。用映射表而不是 discriminated union：77 个事件里常用的约
 * 40 个，映射表能逐条增量补类型，union 会强迫一次写全。
 *
 * 未登记的事件负载是 `unknown`，调用方需要自己收窄——这是刻意的，逼着新事件
 * 先补类型再使用。
 */
export interface EventPayloadMap {
  [Event.GameStart]: undefined;
  [Event.GameOver]: GameOverStruct;
  [Event.TurnStart]: undefined;
  [Event.TurnEnd]: undefined;
  [Event.PhaseChanging]: PhaseChangeStruct;
  [Event.PhaseSkipping]: PhaseChangeStruct;
  [Event.PhaseStart]: undefined;
  [Event.PhaseProceeding]: undefined;
  [Event.PhaseEnd]: undefined;
  [Event.DrawNCards]: DrawNCardsStruct;
  [Event.CardDrawn]: CardsDrawnStruct;
  [Event.BeforeCardsMove]: CardsMoveOneTimeStruct;
  [Event.CardsMoveOneTime]: CardsMoveOneTimeStruct;
  [Event.PreCardUsed]: CardUseStruct;
  [Event.CardUsed]: CardUseStruct;
  [Event.CardResponded]: CardUseStruct;
  [Event.TargetChoosing]: CardUseStruct;
  [Event.TargetConfirming]: CardUseStruct;
  [Event.TargetChosen]: CardUseStruct;
  [Event.TargetConfirmed]: CardUseStruct;
  [Event.CardFinished]: CardUseStruct;
  [Event.CardEffected]: CardEffectStruct;
  [Event.CardAsked]: CardAskedStruct;
  [Event.SlashEffected]: CardEffectStruct;
  [Event.SlashProceeding]: CardEffectStruct;
  [Event.SlashHit]: CardEffectStruct;
  [Event.SlashMissed]: CardEffectStruct;
  [Event.ConfirmDamage]: DamageStruct;
  [Event.Predamage]: DamageStruct;
  [Event.DamageForseen]: DamageStruct;
  [Event.DamageCaused]: DamageStruct;
  [Event.DamageInflicted]: DamageStruct;
  [Event.PreDamageDone]: DamageStruct;
  [Event.DamageDone]: DamageStruct;
  [Event.Damage]: DamageStruct;
  [Event.Damaged]: DamageStruct;
  [Event.DamageComplete]: DamageStruct;
  [Event.StartJudge]: JudgeStruct;
  [Event.AskForRetrial]: JudgeStruct;
  [Event.FinishRetrial]: JudgeStruct;
  [Event.FinishJudge]: JudgeStruct;
  [Event.Dying]: DyingStruct;
  [Event.AskForPeachesDone]: DyingStruct;
  [Event.QuitDying]: DyingStruct;
  [Event.HpRecover]: HpRecoverStruct;
  [Event.Death]: DeathStruct;
  [Event.GameOverJudge]: DeathStruct;
  [Event.BuryVictim]: DeathStruct;
}

export type Payload<K extends Event> = K extends keyof EventPayloadMap
  ? EventPayloadMap[K]
  : unknown;

/**
 * 出牌阶段主动技能（非牌）的发动入口。拥有者在自己出牌阶段可以主动发动它：
 * `canInvoke` 答「此刻能否发动」（含每阶段次数、成本与合法目标），`invoke` 自己完成
 * 选成本/选目标/结算的全部询问（全部是 Promise）。`playPhase` 通过 `Room.activeSkillsOf`
 * 收集可用项、`Room.invokeActiveSkill` 执行，界面据此画技能按钮。
 */
export interface ActiveSkillSpec {
  canInvoke(room: Room, owner: Player): boolean;
  invoke(room: Room, owner: Player): Promise<void>;
}

/**
 * 技能。三段式对应参照仓库 `src/core/skill.h:143-170`：
 * `triggerable`（谁能触发）→ `cost`（是否发动）→ `effect`（结算）。
 * 返回 true 表示「打断」：当前事件的后续技能不再触发。
 */
export interface TriggerSkill {
  name: string;
  events: readonly Event[];
  frequency: Frequency;
  /** 默认 3，大者先触发（`src/core/skill.cpp:343`） */
  priority?: number;
  /** 非牌主动技能（出牌阶段按钮）的发动入口；没有它就不是主动技能 */
  active?: ActiveSkillSpec;
  /**
   * 他人授予的主动行动（黄天）：本技能属于 `owner`（张角），但其他角色（同势力）在自己
   * 的出牌阶段可点这个按钮。`Room.activeSkillsOf` 会向其他玩家的技能查询它。
   * 返回 `undefined` 表示此刻不向该角色提供入口。
   */
  grantedActive?(room: Room, actor: Player): ActiveSkillSpec | undefined;

  /**
   * 返回需要被询问的玩家。
   *   `[]`        = 本次不触发
   *   `[player]`  = 向该玩家询问（普通技能返回自己的 owner）
   *   `[undefined]` = 房间级规则，不向任何人询问，直接走 effect
   */
  triggerable(
    ev: Event,
    payload: unknown,
    room: Room,
    target: Player | undefined,
  ): Array<Player | undefined>;

  /** 是否发动。Compulsory（锁定技）不调用。Room 规则（askWho 为 undefined）不调用 */
  cost?(
    ev: Event,
    payload: unknown,
    room: Room,
    askWho: Player,
  ): Promise<boolean>;

  /** 生效。返回 true = 打断 */
  effect?(
    ev: Event,
    payload: unknown,
    room: Room,
    askWho: Player | undefined,
  ): Promise<boolean>;

  // ── 同步修正钩子 ────────────────────────────────────────────────────────
  //
  // 这几个**不是事件**：它们都是纯计算，被候选高亮之类的热路径频繁求值，
  // 做成 async 会传染整条调用链。参照仓库也是独立的同步技能家族（`DistanceSkill`
  // `src/core/skill.h:260-266`、`ProhibitSkill` `:279-286`），不走事件总线。

  /**
   * `from → to` 这段距离的修正值（正数变远、负数变近）。
   *
   * 方向约定：写在这里的值一律作用在「`from` 到 `to`」这一条方向上。
   * 要表达「他人到我更远」（防御马的效果），修正应挂在 `to` 侧——即技能自己判断
   * `to` 是不是它的持有者。聚合由 `Room.correctDistance` 逐个技能累加。
   */
  distanceCorrect?(from: Player, to: Player): number;

  /** 攻击范围的额外值，累加 */
  attackRangeExtra?(self: Player): number;

  /** 攻击范围的固定值；为正时整体覆盖武器范围与额外值 */
  attackRangeFixed?(self: Player): number;

  /** 每回合【杀】次数上限的额外值，累加在默认上限 1 之上 */
  slashLimitExtra?(self: Player): number;

  /** 使用有距离限制的锦囊时的距离上限额外值（基础 1；奇才 +1000，后续断粮等可共用） */
  trickDistanceLimit?(self: Player, card: Card): number;

  /** 手牌上限的额外值（弃牌阶段用；血裔按其他存活同势力角色数 +2） */
  handLimitBonus?(self: Player): number;

  /**
   * 正在使用的这张牌**目标数上限**的额外值，累加在 1 之上（方天画戟用）。
   *
   * 与上面几个钩子的差别：它**必须带 `card`**——「这张【杀】是不是最后一张手牌」
   * 要看正在使用的是哪张。聚合见 `Room.correctTargetLimit`。
   */
  targetLimitExtra?(self: Player, card: Card): number;

  /**
   * 技能自己产出的**额外候选牌**（转化技用：丈八蛇矛把两张手牌当【杀】）。
   *
   * 候选生成（`card-use.ts` 的 `usableCardsOf`）在遍历完手牌之后聚合这些牌，
   * **目标照常由引擎按牌型算**。不在这里静默判定「能不能用」——`isAvailable` 会跑。
   */
  extraUsableCards?(room: Room, player: Player): Card[];

  /**
   * 「求某牌型去使用」的非出牌阶段窗口（借刀杀人 / 青龙偃月刀追刀）可用的**转化候选**。
   * 与 `extraUsableCards` 的区别：不受 `phase === Play` 限制（借刀可能是别人的回合），
   * 只按牌型表达式筛（`pattern` 如 `'slash'`）；目标由调用方按指定对象构造。
   */
  useCandidatesFor?(room: Room, player: Player, pattern: string): Card[];

  /**
   * 这名玩家**此刻能不能应答「要一张 pattern」的询问**。给预筛用（护驾 / 激将：
   * 「队友手里没有这张牌就不问」）。
   *
   * 为什么要它：「手里没有这张牌」不再等于「打不出」——转化技能把别的牌变成它
   * （丈八蛇矛两张手牌当【杀】、八卦阵判定当【闪】）。预筛只查 `matchingCards` 会把
   * 这几条路挡在门外，而把装备名写进 `lord-skills.ts` 是错的（见 change 的 design D4）。
   */
  canProvide?(room: Room, player: Player, pattern: string): boolean;

  /**
   * 「source 能否对 target 使用 card」的**禁止判据**：任一技能为真即禁止
   * （聚合见 `Room.isProhibited`，照 `Engine::isProhibited` `src/core/engine.cpp:905-912`）。
   * `card` 省略时表示「不管用什么牌」的禁止。
   */
  isProhibited?(source: Player, target: Player, card?: Card): boolean;
}

/**
 * 写技能用这个，而不是直接实现 TriggerSkill：它把 payload 收窄到该技能声明的
 * 事件类型，避免每个技能实现里手写 `as DamageStruct`。注册表本身保持非泛型。
 */
export function defineSkill<K extends Event>(spec: {
  name: string;
  events: readonly K[];
  frequency: Frequency;
  priority?: number;
  active?: ActiveSkillSpec;
  grantedActive?: (room: Room, actor: Player) => ActiveSkillSpec | undefined;
  triggerable: (
    ev: K,
    payload: Payload<K>,
    room: Room,
    target: Player | undefined,
  ) => Array<Player | undefined>;
  cost?: (ev: K, payload: Payload<K>, room: Room, askWho: Player) => Promise<boolean>;
  effect?: (
    ev: K,
    payload: Payload<K>,
    room: Room,
    askWho: Player | undefined,
  ) => Promise<boolean>;
  distanceCorrect?: (from: Player, to: Player) => number;
  attackRangeExtra?: (self: Player) => number;
  attackRangeFixed?: (self: Player) => number;
  slashLimitExtra?: (self: Player) => number;
  trickDistanceLimit?: (self: Player, card: Card) => number;
  handLimitBonus?: (self: Player) => number;
  targetLimitExtra?: (self: Player, card: Card) => number;
  extraUsableCards?: (room: Room, player: Player) => Card[];
  useCandidatesFor?: (room: Room, player: Player, pattern: string) => Card[];
  canProvide?: (room: Room, player: Player, pattern: string) => boolean;
  isProhibited?: (source: Player, target: Player, card?: Card) => boolean;
}): TriggerSkill {
  return spec as unknown as TriggerSkill;
}
