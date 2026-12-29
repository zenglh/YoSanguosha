import type { CardCandidate } from './card-use';
import type { Card } from './types';
import type { Player } from './player';

/**
 * 询问请求。每个请求自带候选集，Agent 不需要读局面也能应答——
 * 这让人机两条路径共用同一个接口，也让 AI 的输入边界清晰。
 */

/**
 * 询问的背景：这次问的是**为谁**。**可选**——省略即「没有上下文」，行为与从前一致。
 *
 * `kind` 说明这几项字段**该怎么读**，因为同一组字段在不同询问里含义相反：
 * 「出一张【桃】」是**帮他**，「出一张【无懈可击】」是**打掉他的牌**。
 * 应答方据此挑判据——少了它，一个「不救想害的人」的判据会被无懈询问误用成
 * 「不抵消想害的人的无懈」，恰好反了。
 *
 * 四类：
 *   - **濒死求桃**（`rescue`）：`target` 是**被救的人**。缺了它，应答方只能对**任何**濒死角色出【桃】。
 *   - **无懈可击**（`nullify`）：`card` 是**被无懈的那张牌**、`from` 是它的使用者、
 *     `target` 是那张牌要对谁生效。
 *   - **护驾/激将**（`liege`）：`target` 是**受益者（发动技能的主公）**、`skill` 是技能 key。
 *     出的这张牌是在帮 `target` 挡刀——敌方受益者不该帮（AI 不得资敌）。
 *   - **黄天**（`tribute`）：`target` 是**受益者（持有黄天的张角）**、`skill` 是 `huangtian`。
 *     交出的牌会进 `target` 的手里。
 */
export interface CardRequestContext {
  /** 这一类询问的语义——「出的这张牌」对 `target` 是帮他（`rescue`/`liege`/`tribute`）还是打他（`nullify`） */
  kind: 'rescue' | 'nullify' | 'liege' | 'tribute' | 'retrial';
  /** 这次询问针对的那个人（受益者 / 被救者 / 被无懈的目标） */
  target?: Player;
  /** 起因的那张牌（濒死求桃没有这一项——救人的牌还没打出来） */
  card?: Card;
  /** 起因那张牌的使用者 */
  from?: Player;
  /** 发起询问的技能 key（`liege` 是护驾/激将，`tribute` 是黄天，`retrial` 是鬼才/鬼道） */
  skill?: string;
  /** 改判询问：当前判定的表达式与期望语义（供 AI 判断能否翻转到有利结果） */
  judgePattern?: string;
  judgeGood?: boolean;
  /** 改判语义：判定原因（如 leiji/tieqi）与关联目标（铁骑的【杀】目标） */
  judgeReason?: string;
  judgeRelated?: Player;
}

export interface CardRequest {
  /**
   * 候选过滤用的表达式（见 `exp-pattern.ts` 的语法）。
   * 裸牌名（`'jink'` / `'slash'`）本来就是这个语法里的合法写法，所以旧调用点不用改；
   * 也可以写 `'jink,peach'`、`.|red||3~9` 这类带花色点数的表达式。
   */
  pattern: string;
  /** 提示文本 key，对应 lang 里 '@' 前缀的词条 */
  prompt: string;
  /** 候选牌，引擎已按 pattern 过滤好 */
  candidates: Card[];
  /** 'use' = 出牌阶段主动使用，'response' = 响应（打出） */
  method: 'use' | 'response';
  /** 这次询问的背景（见 `CardRequestContext`）；省略即「没有上下文」 */
  context?: CardRequestContext;
  /**
   * 这次询问的**来源**（谁在用那张牌），会透传进 `CardAsked` 事件的负载。
   * 目前只有【杀】问【闪】填它（青釭剑的「无视防具」要用）。省略即「没有来源」。
   */
  from?: Player;
  /**
   * 这次响应针对的**那张牌**（【杀】问【闪】填那张【杀】，决斗问【杀】填【决斗】……）。
   * 进 `Notify.CardResponded.against`，日志据此写「响应的是谁的哪张牌」。省略即没有。
   */
  against?: Card;
}

export interface DiscardRequest {
  /** 需要弃置的张数 */
  count: number;
  candidates: Card[];
  /** 这是哪个技能在要牌（技能 key，如 `Axe` / `Spear` / `DoubleSword`）——只用于界面提示 */
  reason?: string;
  /**
   * 选牌用途（仅界面提示）：`viewAs` = 为转化技能挑选**源牌**（作为虚拟牌的子牌消耗，不是弃置）。
   * 省略即普通弃置。
   */
  purpose?: 'viewAs';
  /** `viewAs` 时源牌将当作哪张牌（虚拟牌牌名，仅界面提示） */
  asCard?: string;
  /** 是否允许取消：为真时回答空数组表示放弃本次转化（引擎不扣牌、不视为弃置错误） */
  allowCancel?: boolean;
}

export interface ChoiceRequest {
  skill: string;
  choices: string[];
  data?: unknown;
}

/**
 * 观星（批次 8）：观看牌堆顶的 `cards`（按牌堆原顺序，`cards[0]` 是最顶一张），
 * 把它们分成「置顶」与「置底」两组并各自排好序——`top[0]` 是之后最先摸到的牌，
 * `bottom[0]` 是最先被放到牌堆底的一张（在 `bottom` 组里排最前）。
 * 返回 `null` = 不调整（保持原顺序全部置于牌堆顶）。
 */
export interface GuanxingRequest {
  readonly cards: Card[];
  readonly reason: 'guanxing';
}

/** 观星的应答：必为 `cards` 的一个排列（每张恰好出现一次，不重不漏） */
export interface GuanxingAnswer {
  readonly top: Card[];
  readonly bottom: Card[];
}

/**
 * 发动出牌阶段主动技能时的一次选牌（可多选、有上下限，可取消）。
 * 与 `DiscardRequest` 分开：弃牌要求恰好 count 张且没有「取消」，这里选的是成本或要交出的牌，
 * 返回 `null` 表示取消（引擎据此不扣任何成本）。
 */
export interface SelectCardsRequest {
  /** 技能 key（提示/日志/中文横幅用） */
  reason: string;
  candidates: Card[];
  min: number;
  max: number;
  /** 选牌用途：cost=将弃置的成本；pick=将被处理/交出的牌。仅界面提示用 */
  purpose?: 'cost' | 'pick' | 'give';
  /**
   * 强制选择：为真时不能取消（拼点的目标方必须亮出一张手牌）。界面点取消/超时托管时
   * 由界面取候选前 `min` 张作答，而不是交回 `null`。省略即假（可取消，取消不扣成本）。
   */
  forced?: boolean;
  /** 这次选牌的公开上下文（如流离：被转移的【杀】与使用者），供 AI 取舍；界面不依赖它 */
  data?: unknown;
}

/**
 * 「从某角色的区域里选一张牌」（过河拆桥 / 顺手牵羊 / 五谷丰登共用）。
 *
 * **手牌是暗的**，所以不列具体手牌、只给张数；应答方表示「要一张手牌」时，具体哪张由
 * 引擎从目标手牌里随机取（走 `room.rng`，确定性）——照参照 `room.cpp:1271-1275` 的
 * 「只可能选到手牌时由被选者自己随机」。
 */
export interface CardChoiceRequest {
  /** 被选牌的角色 */
  target: Player;
  /** 看得见的具体牌（装备区与判定区） */
  visible: Card[];
  /** 手牌张数。0 表示该区域为空，此时不能选「一张手牌」 */
  handCount: number;
  /** 提示文本 key */
  reason: string;
}

/**
 * 出牌阶段的询问：出哪张牌、打谁。**候选由引擎算好**（含每张牌此刻的合法目标），
 * 应答方不需要自己重算合法性——人机两条路径因此共用同一份规则。
 */
export interface UseCardRequest {
  candidates: CardCandidate[];
  /**
   * 这次出牌询问的**用途**——省略即出牌阶段的常规询问。
   * `collateral`：【借刀杀人】问杀手是否对 `subject` 使用【杀】（拒绝则交武器）；
   * `blade`：【青龙偃月刀】被【闪】后问是否追刀。
   */
  purpose?: 'collateral' | 'blade' | 'luanwu';
  /** `purpose` 涉及的对象（借刀的靶子 / 追刀的目标） */
  subject?: Player;
  /**
   * 本次询问允许选择的目标白名单（乱武：只能是「距离最近且能合法出杀」的候选）。
   * 省略即不额外限制（按牌型自己的 targetFilter）。给了就必须非空，且答案里的目标都得在表内。
   */
  allowedTargets?: readonly Player[];
  /** 出牌阶段此刻可发动的非牌主动技能（仅 `PlayRequest` 必填；其它询问省略） */
  activeSkills?: readonly ActiveSkillOption[];
}

/** 出牌阶段可发动的非牌主动技能（已由引擎筛为「此刻合法可发动」）。 */
export interface ActiveSkillOption {
  /** 技能 key（中文名由界面查表） */
  readonly skill: string;
}

/**
 * 出牌阶段的完整决策请求：能出的牌（`candidates`）+ 此刻能发动的非牌主动技能（`activeSkills`）。
 * 出牌阶段用 `Room.askForPlayAction` 发它；借刀/追刀等其它出牌询问仍走 `UseCardRequest`。
 */
export interface PlayRequest extends UseCardRequest {
  readonly activeSkills: readonly ActiveSkillOption[];
}

/** 一次用牌的应答。两类结果：给出牌与目标，或 `null`（放弃）。 */
export interface UseCardAnswer {
  card: Card;
  targets: Player[];
}

/** 出牌阶段的应答：出牌，或发动某个主动技能。`null` = 放弃（结束出牌）。 */
export type PlayAnswer = UseCardAnswer | { readonly skill: string };

/** 是不是「发动主动技能」的应答 */
export function isSkillAnswer(answer: PlayAnswer): answer is { readonly skill: string } {
  return typeof (answer as { skill?: unknown }).skill === 'string';
}

/**
 * 人类与 AI 的唯一汇合点。
 *
 * 参照仓库把 AI 分支散在每个 `Room::askFor*` 里（`src/server/room.cpp:1045`
 * 的 `if (ai) {...} else { doRequest(...) }`），本项目把两条路径收进这个接口，
 * Room 完全不关心对面是人还是 AI。
 */
export interface Agent {
  /** 返回 null = 放弃/不响应 */
  askForCard(player: Player, req: CardRequest): Promise<Card | null>;
  /**
   * 出牌阶段的询问。返回 null = 放弃（出牌阶段收尾）。
   * 给出的牌必须属于 `req.candidates`、目标必须是该牌那一刻的合法目标，否则引擎抛错。
   */
  askForUseCard(player: Player, req: UseCardRequest): Promise<UseCardAnswer | null>;
  /**
   * 出牌阶段的完整决策（出牌或发动主动技能）。**可选实现**：旧 Agent 没有它时，
   * Room 退回 `askForUseCard`（只能出牌，看不到主动技能按钮）。
   */
  askForPlayAction?(player: Player, req: PlayRequest): Promise<PlayAnswer | null>;
  /**
   * 主动技能流程里的选牌询问（可多选、有上下限，返回 `null` = 取消）。
   * **可选实现**：缺省时 Room 取候选前 `min` 张（不取消）。
   */
  askForCards?(player: Player, req: SelectCardsRequest): Promise<Card[] | null>;
  askForChoice(player: Player, req: ChoiceRequest): Promise<string>;
  /** 返回 null = 放弃选择 */
  askForPlayerChosen(
    player: Player,
    candidates: Player[],
    reason: string,
  ): Promise<Player | null>;
  /** 多选角色（突袭 1–2 名）：可选实现；缺省由 Room 用 askForPlayerChosen 顺序回退 */
  askForPlayersChosen?(
    player: Player,
    candidates: Player[],
    opts: { min: number; max: number; reason: string },
  ): Promise<Player[] | null>;
  askForSkillInvoke(player: Player, skill: string, data?: unknown): Promise<boolean>;
  /** 返回的牌必须属于 `req.candidates`，长度必须等于 `req.count` */
  askForDiscard(player: Player, req: DiscardRequest): Promise<Card[]>;
  /**
   * 从目标的区域里选一张牌。返回 `req.visible` 里的某张牌，或 `null` 表示
   * 「要一张手牌」（此时目标必须有手牌，具体哪张由引擎随机）。
   */
  askForCardChosen(player: Player, req: CardChoiceRequest): Promise<Card | null>;
  /**
   * 观星：观看牌堆顶若干张并安排顶/底顺序。**可选实现**：缺省按原顺序全部置顶。
   */
  askForGuanxing?(player: Player, req: GuanxingRequest): Promise<GuanxingAnswer | null>;
}
