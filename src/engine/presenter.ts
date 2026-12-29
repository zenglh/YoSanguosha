/**
 * UI 通知。与 `Event`（技能触发总线）是两个东西，不要混：
 *   - `Event`  : 引擎内部，技能挂钩的信号，会被技能改写、打断、嵌套
 *   - `Notify` : 引擎发给表现层的信号，只读，不参与结算
 *
 * 引擎不 import 任何 UI 代码，只调注入的 `Presenter.onNotify`。引擎 `await`
 * 该回调的时机就是「等动画播完」的时机。
 *
 * **日志用的通知也在这一列**（phase23）：表现层把通知格式化成玩家可见的日志行。
 * 负载只包含事实与 key，不包含给人看的中文文案——文案在 `src/web/log.ts`。
 * 含隐藏信息的负载（`CardsDrawn.cards`、询问 `req.candidates`）由呈现层脱敏后再进日志。
 */

export const Notify = {
  GameStart: 'gameStart',
  /** 胜负通知**延后**到本回合 `TurnEnd` 之后发出（phase23）：不早于 `Died` 与 `TurnEnd` */
  GameOver: 'gameOver',
  TurnStart: 'turnStart',
  TurnEnd: 'turnEnd',
  PhaseChanged: 'phaseChanged',
  /** 某个阶段被跳过（乐不思蜀的标记或技能打断）——`PhaseChanged` 不会为被跳过的阶段发 */
  PhaseSkipped: 'phaseSkipped',
  /** 摸牌。负载 `cards` 含实际牌面：**他人摸到的牌不得进玩家日志** */
  CardsDrawn: 'cardsDrawn',
  /** 有人**用了一张牌**：负载带使用者、那张牌、以及目标名单。发在结算**之前**、无条件 */
  CardUsed: 'cardUsed',
  /** 要一张牌（出牌响应）。**注意**：它不包含「从某个区域里选一张牌」，那是下一项 */
  CardAsked: 'cardAsked',
  /** 从某个角色的区域里选一张牌——与 `CardAsked` **形状不兼容**，所以单开一个种类 */
  CardChosenAsked: 'cardChosenAsked',
  UseCardAsked: 'useCardAsked',
  CardResponded: 'cardResponded',
  /** 被问「要一张牌」而放弃/没有（不含候选列表，只有 pattern/prompt/来源/上下文） */
  CardDeclined: 'cardDeclined',
  /** 被问出牌（借刀/青龙偃月刀的追刀）而放弃——出牌阶段的正常放弃不发 */
  UseCardDeclined: 'useCardDeclined',
  DiscardAsked: 'discardAsked',
  /** 主动技能流程里的多选/限选牌询问（`SelectCardsRequest`，可取消） */
  SelectCardsAsked: 'selectCardsAsked',
  ChoiceAsked: 'choiceAsked',
  /** 一次选择的**结果**（选将、雌雄二选一、麒麟弓选马） */
  ChoiceMade: 'choiceMade',
  PlayerChosenAsked: 'playerChosenAsked',
  /** 一次选择 1–2 名（或 min..max 名）角色（突袭） */
  PlayersChosenAsked: 'playersChosenAsked',
  SkillInvokeAsked: 'skillInvokeAsked',
  /** 技能实际发动/生效（含锁定技与装备技能）；`skill` 是技能 key，`detail` 是事实字段 */
  SkillUsed: 'skillUsed',
  /** 被问是否发动技能而放弃 */
  SkillDeclined: 'skillDeclined',
  /** 一次弃牌（含过河拆桥、技能令其弃牌）。负载带逐牌区域、原因、起因角色 */
  CardsDiscarded: 'cardsDiscarded',
  /**
   * 一次伤害**实际造成**（体力已扣）之后。负载带受伤者、点数、属性、来源、来源牌、
   * 伤害前后的体力。**被防止的伤害不发**——改发 `DamagePrevented`。
   */
  DamageTaken: 'damageTaken',
  /** 一次伤害被防止（`DamageTaken` 的对应面） */
  DamagePrevented: 'damagePrevented',
  /** 回复体力（实际回复量 > 0 才发） */
  HpRecovered: 'hpRecovered',
  /** 失去体力（`room.loseHp`，非伤害）。负载带体力前后值；不触发任何伤害事件 */
  HpLost: 'hpLost',
  /** 进入濒死，开始求桃 */
  DyingEntered: 'dyingEntered',
  /** 濒死角色被救回（体力回到 0 以上） */
  DyingResolved: 'dyingResolved',
  /** 一次判定结束（改判之后）。负载带判定者、最终判定牌、成败、原因、表达式 */
  JudgeFinished: 'judgeFinished',
  /** 无懈可击被使用并抵消了某张牌对某目标的结算 */
  Nullified: 'nullified',
  /** 一次拼点亮牌与结果（驱虎/烈刃/天义共用）：双方各亮出一张手牌，点数大者赢、同点算发起者没赢 */
  Pindian: 'pindian',
  /** 有牌被某玩家获得（顺手、五谷、黄天、借刀交武器）。手牌来源的牌面对非当事观察者脱敏 */
  CardsObtained: 'cardsObtained',
  /** 牌被亮出给全场（五谷丰登的牌池） */
  CardsRevealed: 'cardsRevealed',
  /** 亮出的牌没人取走、进弃牌堆 */
  PoolLeftover: 'poolLeftover',
  /** 五谷丰登（phase42）：某角色从剩余亮牌中选走一张并记录；此时牌仍在五谷区、尚未进任何人手牌 */
  AmazingGracePicked: 'amazingGracePicked',
  /** 五谷丰登（phase42）：整批已选牌统一发放并处理完余牌；五谷区可清场 */
  AmazingGraceFinished: 'amazingGraceFinished',
  /** 装备区变更（装上 / 替换下旧牌） */
  EquipChanged: 'equipChanged',
  /** 延时锦囊置入判定区 */
  DelayedTrickPlaced: 'delayedTrickPlaced',
  /** 延时锦囊在判定区之间移动：`reason` 区分自然闪电传递（'lightning'）与巧变（'qiaobian'） */
  DelayedTrickMoved: 'delayedTrickMoved',
  /** 延时锦囊结算完毕进弃牌堆 */
  DelayedTrickCleared: 'delayedTrickCleared',
  AiThinking: 'aiThinking',
  /** 武将牌翻面（批次 7）：`faceDown` 为翻面后的朝向，`reason` 是起因技能/`turn-skip` */
  TurnedOver: 'turnedOver',
  /** 横置/重置（铁索连环，批次 8）：`chained` 为状态变更后的值；`reason` 为来源（iron_chain / chain） */
  Chained: 'chained',
  /** 观星（批次 8）：观看牌堆顶 X 张并安排顶/底。负载只给被问的诸葛亮本人，公开日志只记张数 */
  GuanxingAsked: 'guanxingAsked',
  Died: 'died',
} as const;
export type Notify = (typeof Notify)[keyof typeof Notify];

export interface Presenter {
  onNotify(type: Notify, payload: unknown): void | Promise<void>;
}

/** 测试与无界面场景用 */
export const nullPresenter: Presenter = {
  onNotify() {},
};
