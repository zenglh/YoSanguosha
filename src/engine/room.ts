import type {
  ActiveSkillOption,
  Agent,
  CardChoiceRequest,
  CardRequest,
  ChoiceRequest,
  DiscardRequest,
  GuanxingAnswer,
  GuanxingRequest,
  PlayAnswer,
  PlayRequest,
  SelectCardsRequest,
  UseCardAnswer,
  UseCardRequest,
} from './agent';
import { isSkillAnswer } from './agent';
import { aggregateNumber, aggregateSuit, collectSubcards, getSubcards, isVirtualCard } from './card';
import { cardDefOf } from './card-def';
import {
  canSelectTarget,
  sortByActionOrder,
  usableCardsOf as collectCandidates,
  useCard as runUseCard,
} from './card-use';
import type { CardCandidate } from './card-use';
import { cardEffect as runCardEffect } from './settlement';
import { damage as runDamage, loseHp as runLoseHp, recover as runRecover } from './damage';
import { killPlayer as runKillPlayer } from './dying';
import { judge as runJudge, retrial as runRetrial } from './judge';
import { EQUIPMENT_SKILLS } from './equipment-skills';
import { IDENTITY_RULES } from './identity';
import { Event } from './event';
import type { ActiveSkillSpec, Payload, TriggerSkill } from './event';
import { playPhases } from './phase';
import { isSlashKey } from './player';
import type { Player } from './player';
import { Notify } from './presenter';
import type { Presenter } from './presenter';
import { moveCardsAtomic, throwCard } from './card-moves';
import { Rng } from './rng';
import {
  CardUseReason,
  EquipSlot,
  Frequency,
  Color,
  colorOf,
  Suit,
  HandlingMethod,
  MoveReason,
  Phase,
  Place,
} from './types';
import type {
  Card,
  CardAskedStruct,
  CardEffectStruct,
  CardMoveReason,
  CardUseStruct,
  DamageStruct,
  DrawNCardsStruct,
  JudgeStruct,
} from './types';
import { WrappedCard } from './wrapped-card';

/**
 * 使【杀】无视次数上限的武器。M1 只有这一件（照 `room.cpp:3148` 的 `hasWeapon("Crossbow")`）。
 * 等 phase14 引入装备技能时改成按技能钩子判，而不是继续硬编码武器名。
 */
const SLASH_LIMIT_FREE_WEAPON = 'Crossbow';

export interface RoomConfig {
  seed: number;
  presenter: Presenter;
  /**
   * 回合数上限。纯粹是防跑飞的兜底：规则写错导致的死循环必须炸掉，
   * 不能静默卡住。正常的身份局远低于这个数。
   */
  turnLimit?: number;
}

interface EventFrame {
  event: Event;
  payload: unknown;
  target: Player | undefined;
}

export class Room {
  readonly rng: Rng;
  /** 这一局的种子（`GameStart` 通知与日志开头要用） */
  readonly seed: number;
  readonly players: Player[] = [];
  /** 房间级规则技能（阶段工作、胜负判定等）。triggerable 返回 [undefined] */
  readonly rules: TriggerSkill[] = [];
  /** 显式结算栈：嵌套伤害（转移/铁索）要读「当前伤害」上下文 */
  readonly damageStack: DamageStruct[] = [];
  /** 事件栈：供技能判断「我是被谁触发的」 */
  readonly eventStack: EventFrame[] = [];

  private drawPile: Card[] = [];
  private discardPileCards: Card[] = [];

  /** 读用途。写入走 `setDrawPile` 与移动通道，不要直接改这个数组。 */
  get deck(): readonly Card[] {
    return this.drawPile;
  }

  /** 读用途。写入走移动通道。 */
  get discardPile(): readonly Card[] {
    return this.discardPileCards;
  }

  turnCount = 0;
  finished = false;
  /**
   * 当前回合玩家。只在 `runTurn` 期间有值，回合结束置回 `undefined`。
   * 目标排序（`sortByActionOrder`）从它起算；回合外为 `undefined` 时退化成座位序。
   */
  currentPlayer: Player | undefined = undefined;

  private reshuffles = 0;
  private nextCardId = 1;
  private nextVirtualCardId = -1;
  private readonly wrappedCards = new Map<number, WrappedCard>();

  /** 位置映射：牌 id → 所在区域。唯一写入口是 `setCardMapping` */
  private readonly cardPlace = new Map<number, Place>();
  /** 位置映射：牌 id → 归属玩家。牌堆/弃牌堆/桌面上的牌无主（值为 undefined） */
  private readonly cardOwner = new Map<number, Player | undefined>();
  /**
   * 牌 id → 牌对象。对应参照仓库引擎级的牌表（`Sanguosha->getCard`）。
   *
   * 为什么不能只靠扫容器：摸牌时 `drawOne` 先把牌从牌堆取走、再交给移动通道，
   * 中间那一刻它不在任何容器里，只有这张表能按 id 找回来。
   */
  private readonly cards = new Map<number, Card>();
  private readonly pendingAsks = new Set<Player>();
  /** 延时锦囊牌 id → 最初使用者（仅展示/归属用；闪电传递不改，重新被使用到判定区时覆盖） */
  private readonly delayedTrickUsers = new Map<number, Player>();
  /** 弃牌阶段记录（固政）：弃置者 → 本阶段因上限弃置、实际进入弃牌堆的手牌 */
  private readonly discardPhaseCards = new Map<Player, Card[]>();
  /**
   * 生效中的虚拟延时锦囊（国色）→ 其作为代价的实体子牌。
   *
   * 这些子牌**不是**弃牌堆的牌：它们停在专属保留区（`Place.Special` / `virtualDelayedTrick`），
   * 不参与 `drawOne` 的弃牌堆洗回、不进 `discardPile` 可见列表，也不能被真实【闪】等复用。
   * 只有虚拟牌离开判定区（判完 / 被无懈 / 被弃置 / 被顺手 / 行殇 / 阵亡清算）时才由
   * `releaseVirtualDelayedSubcards` 统一释放：要么进弃牌堆，要么直接交到获得者手里。
   */
  private readonly virtualDelayedReserve = new Map<number, number[]>();

  /** 胜负已定但还没通知表现层：等当前回合 `TurnEnd` 之后由 `flushGameOver` 统一发 */
  private pendingOutcome: Player[] | undefined;
  private outcomeNotified = false;
  /**
   * 额外回合队列（放权，批次 7）：当前回合（含 TurnEnd）完整结束后依次插入执行，
   * 全部跑完再回到原座次顺序的下一个角色。胜负已定（`finished`）时清空不执行。
   */
  private readonly extraTurns: Player[] = [];

  constructor(private readonly config: RoomConfig) {
    this.rng = new Rng(config.seed);
    this.seed = config.seed;
    // 装备技能是**房间级规则**（靠区域判据门控「这个人还装着它吗」，见
    // `equipment-skills.ts` 顶部的说明）。基线规则与测试用 `addRule` 加的规则同处一列。
    this.rules.push(...EQUIPMENT_SKILLS, ...IDENTITY_RULES);
  }

  // ── 组装 ────────────────────────────────────────────────────────────────

  addPlayer(player: Player): Player {
    if (this.players.some((p) => p.seat === player.seat)) {
      throw new Error(`座位 ${player.seat} 已被占用`);
    }
    player.room = this;
    this.players.push(player);
    this.players.sort((a, b) => a.seat - b.seat);
    return player;
  }

  addRule(skill: TriggerSkill): void {
    this.rules.push(skill);
  }

  /**
   * 装配牌堆：设堆并逐张登记位置。牌堆的写入只走这里与 `drawOne` 的洗回。
   *
   * 之所以不能直接赋 `room.deck`：位置映射要求牌堆里每一张牌都有位置记录，
   * 绕过这个入口装配出来的牌堆在映射里是空的。
   */
  setDrawPile(cards: Card[]): void {
    this.drawPile = cards;
    for (const card of cards) this.setCardMapping(card.id, undefined, Place.DrawPile);
  }

  // ── 位置映射 ────────────────────────────────────────────────────────────

  /**
   * 登记一张牌的位置。**唯一写入口**。
   *
   * 权威划分：有实体容器的区域（手牌 / 装备区 / 判定区 / 牌堆 / 弃牌堆）容器与映射
   * 双写、**容器为准**；无容器的区域（桌面中转 / 判定暂存 / 自定义牌区）**只写映射**，
   * 它们不是任何容器的内容（照参照仓库 `serverplayer.cpp:423-493` 的 default 分支）。
   *
   * 牌堆底在映射里归一为牌堆（照 `room.cpp:5088`）。
   */
  setCardMapping(id: number, owner: Player | undefined, place: Place): void {
    this.cardOwner.set(id, owner);
    this.cardPlace.set(id, place === Place.DrawPileBottom ? Place.DrawPile : place);
  }

  /** 牌在哪个玩家的区域里；牌堆 / 弃牌堆 / 桌面上的牌返回 undefined */
  getCardOwner(id: number): Player | undefined {
    return this.cardOwner.get(id);
  }

  /**
   * 牌在哪个区域。未登记的、以及虚拟牌，返回「未知」。
   *
   * 偏离：参照仓库这里会落到 `QMap::value()` 的默认值 `PlaceHand`（`room.cpp:5095-5098`），
   * 让「查不到」看起来像「在某人手里」。不照抄。
   */
  getCardPlace(id: number): Place {
    if (id < 0) {
      // 国色等虚拟延时锦囊实体地存放在目标判定区；按容器现查，离区后读映射（弃牌等）
      for (const player of this.players) {
        if (player.judgeZone.some((card) => card.id === id)) return Place.DelayedTrick;
      }
      return this.cardPlace.get(id) === Place.DiscardPile ? Place.DiscardPile : Place.Unknown;
    }
    return this.cardPlace.get(id) ?? Place.Unknown;
  }

  /** 按 id 取牌对象。找不到返回 undefined */
  getCard(id: number): Card | undefined {
    return this.cards.get(id);
  }

  /** 虚拟延时锦囊进入判定区后，登记它为代价付出的实体子牌（它们已在专属保留区） */
  reserveVirtualDelayedSubcards(virtualId: number, subIds: readonly number[]): void {
    if (subIds.length) this.virtualDelayedReserve.set(virtualId, [...subIds]);
  }

  /**
   * 释放某张虚拟延时锦囊保留的实体子牌：从保留区搬到 `destination`（弃牌堆，或某玩家手牌）。
   * 返回被搬走的实体牌（按子牌顺序）。登记一次性消费：重复调用/未登记返回空数组。
   * 只搬「此刻确实还在保留区（Special）」的牌——已被其他路径取走的不会再被重复移动。
   */
  async releaseVirtualDelayedSubcards(
    virtualCard: Card,
    destination: { to?: Player; toPlace: Place },
    reason: CardMoveReason = { reason: MoveReason.NaturalEnter },
  ): Promise<Card[]> {
    const ids = this.virtualDelayedReserve.get(virtualCard.id);
    if (!ids) return [];
    this.virtualDelayedReserve.delete(virtualCard.id);
    const reserved: Card[] = [];
    for (const id of ids) {
      const card = this.cards.get(id);
      if (card && this.cardPlace.get(id) === Place.Special && this.cardOwner.get(id) === undefined) reserved.push(card);
    }
    if (!reserved.length) return [];
    await moveCardsAtomic(this, {
      cardIds: reserved.map((card) => card.id),
      ...(destination.to ? { to: destination.to } : {}),
      toPlace: destination.toPlace,
      reason,
    });
    return reserved;
  }

  /** 固政：记下某角色弃牌阶段实际进入弃牌堆的手牌（由 `gamerule.discardExcess` 调用） */
  recordDiscardPhaseCards(player: Player, cards: readonly Card[]): void {
    if (!cards.length) return;
    const list = this.discardPhaseCards.get(player) ?? [];
    list.push(...cards);
    this.discardPhaseCards.set(player, list);
  }

  /** 固政：查看弃牌阶段记录（不移除） */
  peekDiscardPhaseCards(player: Player): readonly Card[] {
    return this.discardPhaseCards.get(player) ?? [];
  }

  /** 固政：取走并清空弃牌阶段记录（弃牌阶段结束时由固政结算调用） */
  takeDiscardPhaseCards(player: Player): Card[] {
    const list = this.discardPhaseCards.get(player) ?? [];
    this.discardPhaseCards.delete(player);
    return list;
  }

  /** 记录延时锦囊的最初使用者（由放置进判定区的那一步调用） */
  rememberDelayedTrickUser(cardId: number, user: Player): void {
    this.delayedTrickUsers.set(cardId, user);
  }

  /** 取延时锦囊的最初使用者；没有记录（例如测试直接塞进判定区的牌）返回 undefined，由调用方回退 */
  delayedTrickUserOf(cardId: number): Player | undefined {
    return this.delayedTrickUsers.get(cardId);
  }

  // ── 同步修正的聚合入口 ──────────────────────────────────────────────────
  //
  // 距离与攻击范围是纯计算，做成一堆同步钩子挂在技能上，由这里统一聚合。
  // 参照仓库同理（`Engine::correctDistance` / `correctAttackRange`，`src/core/engine.cpp:914-991`），
  // 区别是那边靠 QObject 反射收集技能，这里直接遍历「全部玩家的技能 + 房间规则」。

  /** 全部在场技能的只读视图：每个玩家的技能，加上房间级规则 */
  private allSkills(): readonly TriggerSkill[] {
    const skills: TriggerSkill[] = [];
    for (const player of this.players) skills.push(...player.skills);
    skills.push(...this.rules);
    return skills;
  }

  /** 「from 到 to」的距离修正：逐个技能的修正**累加**（照 `engine.cpp:914-922`） */
  correctDistance(from: Player, to: Player): number {
    let total = 0;
    for (const skill of this.allSkills()) {
      if (skill.distanceCorrect) total += skill.distanceCorrect(from, to);
    }
    return total;
  }

  /**
   * 攻击范围修正。`fixed` 为真时取各技能固定值的**最大值**（默认 -1 = 没给），
   * 否则累加各技能的额外值（默认 0）——照 `engine.cpp:976-991`。
   *
   * 参照那边的技能钩子还接一个 `include_weapon` 参数（`AttackRangeSkill::getExtra`），
   * 本项目的三个钩子只接 `self`，用不到它，故不收。
   */
  correctAttackRange(self: Player, fixed: boolean): number {
    let total = 0;
    for (const skill of this.allSkills()) {
      if (fixed) {
        const value = skill.attackRangeFixed?.(self) ?? -1;
        if (value > 0) total = Math.max(total, value);
      } else {
        total += skill.attackRangeExtra?.(self) ?? 0;
      }
    }
    return total;
  }

  /** 每回合【杀】上限的额外值，累加在默认上限 1 之上 */
  correctSlashLimit(self: Player): number {
    let total = 0;
    for (const skill of this.allSkills()) {
      total += skill.slashLimitExtra?.(self) ?? 0;
    }
    return total;
  }

  /**
   * 同 `correctSlashLimit`，但跳过名为 `skillName` 的技能——武圣判断「装备区的诸葛连弩能不能
   * 当杀」时用：连弩自身提供的次数豁免不能替它自己买单（Chibi `canSlashWithoutCrossbow`）。
   */
  correctSlashLimitExcept(self: Player, skillName: string): number {
    let total = 0;
    for (const skill of this.allSkills()) {
      if (skill.name === skillName) continue;
      total += skill.slashLimitExtra?.(self) ?? 0;
    }
    return total;
  }

  /** 有距离限制的锦囊的距离上限额外值，累加在基础 1 之上（奇才 +1000；兵粮寸断等后续复用） */
  correctTrickDistanceLimit(self: Player, card: Card): number {
    let total = 0;
    for (const skill of this.allSkills()) {
      total += skill.trickDistanceLimit?.(self, card) ?? 0;
    }
    return total;
  }

  /** 手牌上限的额外值（弃牌阶段用；血裔） */
  correctHandLimit(self: Player): number {
    let total = 0;
    for (const skill of this.allSkills()) {
      total += skill.handLimitBonus?.(self) ?? 0;
    }
    return total;
  }

  /** 正在使用的这张牌的**目标数上限**额外值，累加在默认上限 1 之上（方天画戟） */
  correctTargetLimit(self: Player, card: Card): number {
    let total = 0;
    for (const skill of this.allSkills()) {
      total += skill.targetLimitExtra?.(self, card) ?? 0;
    }
    return total;
  }

  /**
   * 有效花色（红颜等 FilterSkill 的最小实现）：小乔的黑桃牌视为红桃。
   * - 小乔拥有的手牌/装备区/判定区/判定暂存牌：按 cardOwner 判断；
   * - 使用中的牌（桌面，cardOwner 已空）由调用方传 controller（使用者/判定者）；
   * 不改实体牌与 WrappedCard，离开小乔归属/判定上下文后自然恢复黑桃。
   */
  effectiveSuit(card: Card, controller?: Player): Suit {
    // 虚拟牌：先按每张实体子牌各自的有效花色（红颜按控制者/持有者上下文）再聚合；
    // 黑桃+梅花在小乔手里 → 红+黑混合非黑（NoSuit），不会整张仍被当作黑色。
    if (card.id < 0 && card.subcards && card.subcards.length > 0) {
      const subs = card.subcards.map((id) => this.getCard(id)).filter((c): c is Card => c !== undefined);
      if (subs.length) {
        const suits = subs.map((sub) => this.effectiveSuit(sub, controller ?? this.getCardOwner(sub.id) ?? this.getCardOwner(card.id)));
        if (suits.every((suit) => suit === suits[0])) return suits[0]!;
        const colors = suits.map((suit) => colorOf(suit));
        if (colors.every((color) => color === Color.Red)) return Suit.NoSuitRed;
        if (colors.every((color) => color === Color.Black)) return Suit.NoSuitBlack;
        return Suit.NoSuit;
      }
    }
    if (card.suit !== Suit.Spade) return card.suit;
    const holder = controller ?? this.getCardOwner(card.id);
    return holder?.hasSkill('hongyan') ? Suit.Heart : card.suit;
  }

  /** 有效颜色（colorOf(effectiveSuit)）：仁王盾等按颜色判的规则使用 */
  effectiveColor(card: Card, controller?: Player): Color {
    return colorOf(this.effectiveSuit(card, controller));
  }

  /** 这名玩家能不能应答「要一张 pattern」的询问：任一技能说能就能（护驾/激将的预筛用） */
  canProvide(player: Player, pattern: string): boolean {
    for (const skill of this.allSkills()) {
      if (skill.canProvide?.(this, player, pattern)) return true;
    }
    return false;
  }

  /** 技能自己产出的额外候选牌（转化技）。候选生成在遍历完手牌之后聚合这一份 */
  extraUsableCards(player: Player): Card[] {
    const cards: Card[] = [];
    for (const skill of this.allSkills()) {
      const extra = skill.extraUsableCards?.(this, player);
      if (extra?.length) cards.push(...extra);
    }
    return cards;
  }

  /** 非出牌阶段「求某牌型使用」窗口（借刀/青龙追刀）的转化候选；真实牌由调用方另取 */
  useCandidatesFor(player: Player, pattern: string): Card[] {
    const cards: Card[] = [];
    for (const skill of this.allSkills()) {
      const extra = skill.useCandidatesFor?.(this, player, pattern);
      if (extra?.length) cards.push(...extra);
    }
    return cards;
  }

  /**
   * 该目标是否被禁止指定：逐个技能的 `isProhibited` 判据，**任一为真即禁止**
   * （照 `Engine::isProhibited`，`src/core/engine.cpp:905-912`）。没有技能提供判据时为假。
   */
  isProhibited(source: Player, target: Player, card?: Card): boolean {
    for (const skill of this.allSkills()) {
      if (skill.isProhibited?.(source, target, card)) return true;
    }
    return false;
  }

  /**
   * 这一次用牌是否**豁免写入历史**，即「连弩不记多余的杀」（照 `room.cpp:3147-3151`）：
   * 本回合已经用过【杀】、且装备了使【杀】无视次数上限的武器时，后续的【杀】不再计数。
   *
   * 参照那条条件还有「技能的次数上限修正 > 500」一支，等 phase14 引入连弩技能时按钩子补
   * （本项目不照抄那个魔数门槛）。
   */
  correctSlashRecordExempt(player: Player, card: Card): boolean {
    if (!isSlashKey(card.objectName)) return false;
    if (player.slashCount() <= 0) return false;
    return player.equips.get(EquipSlot.Weapon)?.objectName === SLASH_LIMIT_FREE_WEAPON;
  }

  /**
   * 供移动通道使用：从牌堆或弃牌堆摘牌。牌不在里面是空操作——摸牌路径上
   * `drawOne` 已经先把牌取走了，与参照仓库 `getNCards` 先 `takeFirst`、
   * `moveCardsAtomic` 再 `removeOne` 同理。
   */
  removeFromPile(place: Place, id: number): void {
    const pile =
      place === Place.DrawPile || place === Place.DrawPileBottom
        ? this.drawPile
        : place === Place.DiscardPile
          ? this.discardPileCards
          : undefined;
    if (!pile) throw new Error(`不是牌堆或弃牌堆: ${place}`);
    const index = pile.findIndex((card) => card.id === id);
    if (index >= 0) pile.splice(index, 1);
  }

  /**
   * 供移动通道使用：把牌放进牌堆顶或弃牌堆。
   * 弃牌堆用 `push`（旧牌在下）——参照仓库是 `prepend`，不照抄。
   */
  addToPile(place: Place, card: Card): void {
    // 牌堆顶从数组头取（drawOne 用 shift），所以「顶」是 unshift、「底」是 push
    if (place === Place.DrawPile) this.drawPile.unshift(card);
    else if (place === Place.DrawPileBottom) this.drawPile.push(card);
    else if (place === Place.DiscardPile) this.discardPileCards.push(card);
    else throw new Error(`不是牌堆或弃牌堆: ${place}`);
  }

  /**
   * 建一张牌并分配唯一 id。**只是 id 分配器**：正式牌堆走 `deck.ts` 的
   * `buildStandardDeck`，这里留给内部构造与测试（如「Agent 返回牌堆外的牌」）。
   */
  createCard(
    objectName: string,
    suit: Card['suit'],
    number: number,
    type: Card['type'],
  ): Card {
    const card: Card = { id: this.nextCardId++, objectName, suit, number, type };
    this.cards.set(card.id, card);
    return card;
  }

  /**
   * 建一张虚拟牌：由若干实体牌构成，花色与点数按子牌聚合（`card.ts`）。
   *
   * 负计数放在 Room 实例上而不是模块级——模块级会让同一进程里两个 Room 互相串号，
   * 破坏「同种子复现同一局」。
   *
   * 花色点数按传入的牌对象聚合。`subs` 通常是实体牌；传虚拟牌时会展开成其实体
   * 子牌记进 `subcards`，但聚合仍按传入对象本身算（嵌套虚拟牌在 M1a 没有构造者）。
   */
  createVirtualCard(
    objectName: string,
    type: Card['type'],
    subs: readonly Card[],
  ): Card {
    const card: Card = {
      id: this.nextVirtualCardId--,
      objectName,
      type,
      suit: aggregateSuit(subs),
      number: aggregateNumber(subs),
      subcards: collectSubcards(subs),
    };
    this.cards.set(card.id, card);
    return card;
  }

  /**
   * 取该牌的可变牌面，没有就建一个。同一个 id 恒返回同一实例（照
   * `wrappedcard.h:26-39` 的「一 id 一实例」）。虚拟牌没有可变牌面。
   */
  wrappedCard(card: Card): WrappedCard {
    if (card.id < 0) {
      throw new Error('虚拟牌没有可变牌面');
    }
    const existing = this.wrappedCards.get(card.id);
    if (existing) return existing;
    const created = new WrappedCard(card.id, card);
    this.wrappedCards.set(card.id, created);
    return created;
  }

  /**
   * 丢弃时复位牌面（照 `room.cpp:4344-4353`）。**不懒创建**——没有牌面记录就什么都不做，
   * 否则每弃一张牌都会给它留一条空记录。
   *
   * 只看「有没有记录」而不看「有没有被改过」：没改过的记录复位是空操作，而
   * 「改过没改过」这个标志在公开可变字段面前不可靠（见 `WrappedCard.reset`）。
   */
  resetWrappedCard(id: number): void {
    this.wrappedCards.get(id)?.reset();
  }

  // ── 通知表现层 ──────────────────────────────────────────────────────────

  /** 表现层屏障：引擎 await 它的时机就是「等动画播完」的时机 */
  async notify(type: Notify, payload: unknown): Promise<void> {
    await this.config.presenter.onNotify(type, payload);
  }

  // ── 触发总线 ────────────────────────────────────────────────────────────

  /**
   * 触发一个事件。返回 true 表示被打断（后续技能不再触发）。
   * 排序与流程照搬 `src/server/roomthread.cpp:203-465`。
   */
  async trigger<K extends Event>(
    event: K,
    payload: Payload<K>,
    target?: Player,
  ): Promise<boolean> {
    this.eventStack.push({ event, payload, target });
    try {
      const entries: Array<{ skill: TriggerSkill; owner?: Player }> = [];
      for (const player of this.players) {
        for (const skill of player.skills) {
          if (skill.events.includes(event)) entries.push({ skill, owner: player });
        }
      }
      for (const skill of this.rules) {
        if (skill.events.includes(event)) entries.push({ skill });
      }

      // 降序稳定排序：同优先级保持注册顺序（V8 的 sort 已保证稳定）
      entries.sort((a, b) => (b.skill.priority ?? 3) - (a.skill.priority ?? 3));

      for (const entry of entries) {
        const skill = entry.skill;
        // 断肠（批次 7）：本次事件派发途中被移除的技能不再触发（事件开始时收集的快照会过期）
        if (entry.owner && !entry.owner.skills.includes(skill)) continue;
        for (const askWho of skill.triggerable(event, payload, this, target)) {
          // 内部标记：这次「要牌」询问有玩家技能愿意应答（拒绝后真实候选为空则不再弹空询问）
          if (event === Event.CardAsked && askWho !== undefined) (payload as { offeredBySkill?: boolean }).offeredBySkill = true;
          // 锁定技不问直接发；房间规则没有 owner（askWho 为 undefined），也不问
          const compulsory = skill.frequency === Frequency.Compulsory;
          if (!compulsory && askWho && skill.cost) {
            if (!(await skill.cost(event, payload, this, askWho))) continue;
          }
          if (skill.effect && (await skill.effect(event, payload, this, askWho))) {
            return true;
          }
        }
      }
      return false;
    } finally {
      this.eventStack.pop();
    }
  }

  // ── 询问层 ──────────────────────────────────────────────────────────────

  /**
   * 所有 askFor* 的公共部分：断言同一玩家没有未完成的询问（并发 await 同一
   * 玩家必然意味着引擎有 bug），发出通知，然后交给 Agent。
   */
  private async ask<T>(
    player: Player,
    notifyType: Notify,
    payload: unknown,
    fn: (agent: Agent) => Promise<T>,
  ): Promise<T> {
    if (this.pendingAsks.has(player)) {
      throw new Error(`玩家 ${player.name} 有一处未完成的询问，不能并发询问`);
    }
    this.pendingAsks.add(player);
    try {
      await this.notify(notifyType, payload);
      return await fn(player.agent);
    } finally {
      this.pendingAsks.delete(player);
    }
  }

  async askForCard(player: Player, req: CardRequest): Promise<Card | null> {
    return (await this.askForCardDetailed(player, req)).card;
  }

  /**
   * `askForCard` 的带信息版本：响应路径还要知道这张牌是**谁提供的**（护驾/激将的队友、
   * 八卦阵/丈八蛇矛），才能写进 `CardResponded` 的日志负载。
   */
  async askForCardDetailed(
    player: Player,
    req: CardRequest,
  ): Promise<{ card: Card | null; providedBy?: Player; providedBySkill?: string; providedVia?: string }> {
    // 「询问前可被提供牌」（护驾/激将）。**必须在 `this.ask` 之前发**：技能的处理器里会向
    // **这个玩家自己**再发起询问，而并发保护在进入 ask 的那一刻就生效了。
    const asked: CardAskedStruct = {
      player,
      pattern: req.pattern,
      method: req.method,
      ...(req.from ? { from: req.from } : {}),
      ...(req.against ? { against: req.against } : {}),
      ...(req.context ? { context: req.context } : {}),
    };
    await this.trigger(Event.CardAsked, asked, player);
    if (asked.provided) {
      // 提供的牌**绕过候选校验**：它本来就不在被问者的候选里（是从别人手里来的）
      return {
        card: asked.provided,
        ...(asked.provider ? { providedBy: asked.provider } : {}),
        ...(asked.providedBySkill ? { providedBySkill: asked.providedBySkill } : {}),
        ...(asked.providedVia ? { providedVia: asked.providedVia } : {}),
      };
    }

    // 响应【闪】/【杀】的候选可能在 CardAsked 里发生变化：八卦阵判定触发鬼道，旧红桃判定牌被张角
    // 获得后应能立即作为手牌【闪】响应；故未提供牌时按当前手牌重算响应候选，再询问本人。
    let effectiveReq = req;
    if (req.method === 'response' && (req.pattern === 'jink' || req.pattern === 'slash')) {
      effectiveReq = { ...req, candidates: player.matchingCards(req.pattern, req.method) };
    }
    // 本次询问确实有技能窗口（看破/倾国/八阵/护驾…）且技能已拒绝、真实候选又为空：
    // 不再弹空询问，直接按「放弃」记录（V1 一般项：拒绝看破后不再出现 0 候选提示）。
    // 普通无技能参与的询问（南蛮/万箭/决斗求牌）保持原行为；直接调 askForCard 的信任边界不变。
    if (!effectiveReq.candidates.length && (asked as { offeredBySkill?: boolean }).offeredBySkill === true) {
      await this.notify(Notify.CardDeclined, {
        player,
        pattern: req.pattern,
        prompt: req.prompt,
        ...(req.from ? { from: req.from } : {}),
        ...(req.against ? { against: req.against } : {}),
        ...(req.context ? { context: req.context } : {}),
      });
      return { card: null };
    }
    const card = await this.ask(player, Notify.CardAsked, { player, req: effectiveReq }, (agent) =>
      agent.askForCard(player, effectiveReq),
    );
    if (card && !effectiveReq.candidates.some((c) => c.id === card.id)) {
      throw new Error(`${player.name} 出了不在候选里的牌: ${card.objectName}`);
    }
    if (!card) {
      // 没出/放弃也是一条公开事实（日志要写「未打出【闪】」「未出【桃】」）。
      // 只带 pattern/prompt/来源/上下文——**绝不带 req.candidates**（那是该玩家的手牌切片）。
      await this.notify(Notify.CardDeclined, {
        player,
        pattern: req.pattern,
        prompt: req.prompt,
        ...(req.from ? { from: req.from } : {}),
        ...(req.against ? { against: req.against } : {}),
        ...(req.context ? { context: req.context } : {}),
      });
    }
    return { card };
  }

  /**
   * 问一张响应牌并把它**打出去**：询问 → 校验 → 两段移动（手牌 → 桌面 → 弃牌堆）→   * 发「已响应」事件与通知。返回打出的牌，放弃则返回 null。
   *
   * **为什么与 `askForCard` 分开**（照参照是把这一整套塞在 `askForCard` 里的，
   * `room.cpp:1446-1525`）：本项目有两条**不能**在这里被自动弃牌的路——濒死求桃要先
   * `useCard` 走桃的生效流程才能回血，无懈同理。那两条走纯询问的 `askForCard` 拿到牌
   * 之后自己决定怎么用（见 change 的 design D2）。
   *
   * 移动的中间态（牌已在桌面、还没进弃牌堆）留给「已响应」事件的监听者看。
   * 这个顺序照参照：入桌 → 事件 → 入弃（`room.cpp:1473-1488` / `:1495-1502` / `:1517-1525`）。
   */
  async respondCard(player: Player, req: CardRequest): Promise<Card | null> {
    const { card, providedBy, providedBySkill, providedVia } = await this.askForCardDetailed(player, req);
    if (!card) return null;

    const ids = isVirtualCard(card) ? [...getSubcards(card)] : [card.id];
    const reason: CardMoveReason = { reason: MoveReason.Response, playerId: player.name };

    await moveCardsAtomic(this, { cardIds: ids, toPlace: Place.Table, reason });

    const response: CardUseStruct = {
      from: player,
      card,
      to: [],
      reason: CardUseReason.Response,
    };
    await this.trigger(Event.CardResponded, response, player);
    // `from` = 这次响应**针对谁**（询问里带的来源）。界面靠它把「闪」挂回那张「杀」
    await this.notify(Notify.CardResponded, {
      player,
      card,
      ...(req.from ? { from: req.from } : {}),
      ...(req.against ? { against: req.against } : {}),
      ...(providedBy ? { providedBy } : {}),
      ...(providedBySkill ? { skill: providedBySkill } : {}),
      ...(providedVia ? { providedVia } : {}),
      ...(card.id < 0 ? { subcards: this.subcardsOf(card) } : {}),
    });

    // 只搬还在桌面上的——技能可能已经把它挪走了
    const onTable = ids.filter((id) => this.getCardPlace(id) === Place.Table);
    if (onTable.length) {
      await moveCardsAtomic(this, { cardIds: onTable, from: player, toPlace: Place.DiscardPile, reason });
    }
    return card;
  }

  async askForChoice(player: Player, req: ChoiceRequest): Promise<string> {
    const choice = await this.ask(player, Notify.ChoiceAsked, { player, req }, (agent) =>
      agent.askForChoice(player, req),
    );
    if (!req.choices.includes(choice)) {
      throw new Error(`${player.name} 选了不在候选里的项: ${choice}`);
    }
    // 选择的结果是日志要记的事实（二选一、选马）。只发选中的那一项，不发候选表。
    // 英魂的已损体力 x 是公开数值，随负载带给日志，让「摸X弃X」显示成当前数字。
    const x = (req.data as { x?: unknown } | undefined)?.x;
    await this.notify(Notify.ChoiceMade, {
      player,
      skill: req.skill,
      choice,
      ...(typeof x === 'number' ? { x } : {}),
    });
    return choice;
  }

  async askForPlayerChosen(
    player: Player,
    candidates: Player[],
    reason: string,
  ): Promise<Player | null> {
    const chosen = await this.ask(
      player,
      Notify.PlayerChosenAsked,
      { player, candidates, reason },
      (agent) => agent.askForPlayerChosen(player, candidates, reason),
    );
    if (chosen && !candidates.includes(chosen)) {
      throw new Error(`${player.name} 选了不在候选里的角色: ${chosen.name}`);
    }
    return chosen;
  }

  /**
   * 「从某角色的区域里选一张牌」（过河拆桥 / 顺手牵羊 / 五谷丰登）。
   *
   * 应答要么给出 `req.visible` 里的某张牌，要么表示「要一张手牌」（`null`）——后者
   * 由**引擎**从目标手牌里随机取一张，走 `room.rng`（确定性）。参照里那条随机也在这里
   * （`room.cpp:1271-1275`：只可能选到手牌时由被选者自己随机）。
   */
  async askForCardChosen(player: Player, req: CardChoiceRequest): Promise<Card | null> {
    const chosen = await this.ask(player, Notify.CardChosenAsked, { player, req }, (agent) =>
      agent.askForCardChosen(player, req),
    );
    if (chosen) {
      if (!req.visible.some((card) => card.id === chosen.id)) {
        throw new Error(`${player.name} 选了一张不在候选里的牌: ${chosen.objectName}`);
      }
      return chosen;
    }
    if (req.handCount <= 0) {
      // 措辞按**请求**说，不按「目标有没有手牌」说：五谷丰登这类用法里暗牌区是
      // 「牌堆顶摆出来的牌」，与目标的手牌无关
      throw new Error(`${player.name} 选了「一张暗牌」，但这次询问没有暗牌可选`);
    }
    const picked = this.rng.pick(req.target.hand);
    if (!picked) throw new Error(`取不到 ${req.target.name} 的手牌`);
    return picked;
  }

  /** 多选角色（突袭 1–2 名）。Agent 未实现 askForPlayersChosen 时用单人选顺序回退。 */
  async askForPlayersChosen(
    player: Player,
    candidates: Player[],
    opts: { min: number; max: number; reason: string },
  ): Promise<Player[] | null> {
    let chosen: Player[] | null;
    if (typeof player.agent.askForPlayersChosen === 'function') {
      chosen = await this.ask(
        player,
        Notify.PlayersChosenAsked,
        { player, candidates, min: opts.min, max: opts.max, reason: opts.reason },
        (agent) => agent.askForPlayersChosen!(player, candidates, opts),
      );
    } else {
      const picked: Player[] = [];
      const pool = [...candidates];
      while (picked.length < opts.max && pool.length > 0) {
        const one = await this.askForPlayerChosen(player, pool, opts.reason);
        if (!one) break;
        picked.push(one);
        const index = pool.findIndex((p) => p.seat === one.seat);
        if (index < 0) throw new Error(`${player.name} 选了不在候选里的角色: ${one.name}`);
        pool.splice(index, 1);
        if (opts.min > 1 && pool.length === 0) break;
      }
      chosen = picked.length > 0 ? picked : null;
    }
    if (chosen === null) return null;
    if (!Array.isArray(chosen)) throw new Error(`${player.name} 多选角色的应答不是数组`);
    const seen = new Set<number>();
    for (const each of chosen) {
      if (!candidates.some((c) => c.seat === each.seat)) {
        throw new Error(`${player.name} 选了不在候选里的角色: ${each.name}`);
      }
      if (seen.has(each.seat)) throw new Error(`${player.name} 重复选择了角色: ${each.name}`);
      seen.add(each.seat);
    }
    if (chosen.length < opts.min || chosen.length > opts.max) {
      throw new Error(`${player.name} 选择的角色数量是 ${chosen.length}，期望 ${opts.min}–${opts.max} 名`);
    }
    return chosen;
  }

  /**
   * 观星（批次 8）：把观看的牌交给本人排序并检查应答是原牌的一个排列（不重不漏）。
   * Agent 未实现或返回 null 时保持原顺序全部置顶。
   */
  async askForGuanxing(player: Player, req: GuanxingRequest): Promise<GuanxingAnswer> {
    let answer: GuanxingAnswer | null = null;
    if (typeof player.agent.askForGuanxing === 'function') {
      answer = await this.ask(player, Notify.GuanxingAsked, { player, req }, (agent) =>
        agent.askForGuanxing!(player, req),
      );
    }
    if (!answer) return { top: [...req.cards], bottom: [] };
    if (!Array.isArray(answer.top) || !Array.isArray(answer.bottom)) {
      throw new Error(`${player.name} 的观星应答不是 top/bottom 牌组`);
    }
    const wanted = new Set(req.cards.map((card) => card.id));
    const seen = new Set<number>();
    for (const card of [...answer.top, ...answer.bottom]) {
      if (!wanted.has(card.id)) throw new Error(`${player.name} 的观星排入了没观看过的牌: ${card.objectName}`);
      if (seen.has(card.id)) throw new Error(`${player.name} 的观星重复排列了同一张牌: ${card.objectName}`);
      seen.add(card.id);
    }
    if (seen.size !== req.cards.length) {
      throw new Error(`${player.name} 的观星排序漏掉了牌：${req.cards.length - seen.size} 张`);
    }
    return { top: [...answer.top], bottom: [...answer.bottom] };
  }

  async askForSkillInvoke(player: Player, skill: string, data?: unknown): Promise<boolean> {
    const invoked = await this.ask(player, Notify.SkillInvokeAsked, { player, skill, data }, (agent) =>
      agent.askForSkillInvoke(player, skill, data),
    );
    if (!invoked) {
      // `data` 只带公开事实（如受益者），可以随放弃通知进日志
      await this.notify(Notify.SkillDeclined, { player, skill, ...(data !== undefined ? { data } : {}) });
    }
    return invoked;
  }

  /**
   * 出牌阶段的询问：出哪张牌、打谁。**应答在这里先过一道闸**（牌在候选里、目标在该牌的
   * 合法目标里），比 `useCard` 的校验更早、错误信息更贴（`useCard` 那道是最后一道）。
   */
  async askForUseCard(player: Player, req: UseCardRequest): Promise<UseCardAnswer | null> {
    const answer = await this.ask(player, Notify.UseCardAsked, { player, req }, (agent) =>
      agent.askForUseCard(player, req),
    );
    if (!answer) {
      await this.notifyUseCardDeclined(player, req);
      return null;
    }
    this.validateCardAnswer(player, req, answer);
    return answer;
  }

  /**
   * 出牌阶段的完整决策：出牌（`askForUseCard` 的旧形状）或发动主动技能（`{ skill }`）。
   * 旧 Agent 没实现 `askForPlayAction` 时退回 `askForUseCard`——只能出牌，行为不变。
   */
  async askForPlayAction(player: Player, req: PlayRequest): Promise<PlayAnswer | null> {
    if (typeof player.agent.askForPlayAction !== 'function') {
      return this.askForUseCard(player, req);
    }
    const answer = await this.ask(player, Notify.UseCardAsked, { player, req }, (agent) =>
      agent.askForPlayAction!(player, req),
    );
    if (!answer) {
      await this.notifyUseCardDeclined(player, req);
      return null;
    }
    if (isSkillAnswer(answer)) {
      if (!req.activeSkills.some((option) => option.skill === answer.skill)) {
        throw new Error(`${player.name} 发动了不在候选里的技能: ${answer.skill}`);
      }
      return answer;
    }
    this.validateCardAnswer(player, req, answer);
    return answer;
  }

  private async notifyUseCardDeclined(player: Player, req: UseCardRequest): Promise<void> {
    // 出牌阶段的常规放弃（结束出牌）不记日志；借刀问杀、青龙偃月刀追刀是具体事件，要记
    if (!req.purpose) return;
    await this.notify(Notify.UseCardDeclined, {
      player,
      purpose: req.purpose,
      ...(req.subject ? { subject: req.subject } : {}),
    });
  }

  /** 牌在候选里、目标合法（与 `useCard` 同一套 `canSelectTarget`）。不合法直接抛错 */
  private validateCardAnswer(player: Player, req: UseCardRequest, answer: UseCardAnswer): void {
    const candidate = req.candidates.find((c) => c.card.id === answer.card.id);
    if (!candidate) {
      throw new Error(`${player.name} 出了不在候选里的牌: ${answer.card.objectName}`);
    }
    // 需要选目标的牌：答案至少要选满候选要求的最少目标数（借刀=2），不能只选第一个就交回
    if (candidate.targets.length > 0 && answer.targets.length < (candidate.minTargets ?? 1)) {
      throw new Error(
        `${player.name} 用 ${answer.card.objectName} 至少需要 ${candidate.minTargets ?? 1} 个目标，实得 ${answer.targets.length}`,
      );
    }
    if (candidate.targets.length === 0 && answer.targets.length > 0) {
      throw new Error(`${player.name} 给目标固定的 ${answer.card.objectName} 指定了额外目标`);
    }
    // 乱武等带白名单的询问：答案里的每个目标都必须在 allowedTargets 里
    if (req.allowedTargets) {
      for (const target of answer.targets) {
        if (!req.allowedTargets.some((each) => each.seat === target.seat)) {
          throw new Error(`${player.name} 给 ${answer.card.objectName} 指定了不在本次允许范围内的目标: ${target.name}`);
        }
      }
    }
    // 候选里的 targets 是贪心集合（单目标牌只含首个合法目标），不能当白名单；
    // 按实际已选逐目标走与 useCard 同一套 canSelectTarget 完整合法性校验
    const selected: Player[] = [];
    for (const target of answer.targets) {
      if (selected.some((each) => each.seat === target.seat) || !canSelectTarget(this, player, answer.card, selected, target)) {
        throw new Error(`${player.name} 给 ${answer.card.objectName} 指定了不合法的目标: ${target.name}`);
      }
      selected.push(target);
    }
  }

  // ── 出牌阶段主动技能 ────────────────────────────────────────────────────

  /** 此刻可发动的非牌主动技能（按技能授予顺序）。只在拥有者自己的出牌阶段、存活、局面未结束 */
  activeSkillsOf(player: Player): ActiveSkillOption[] {
    if (!player.alive || player.phase !== Phase.Play || this.finished) return [];
    const options: ActiveSkillOption[] = [];
    for (const skill of player.skills) {
      if (skill.active && skill.active.canInvoke(this, player)) options.push({ skill: skill.name });
    }
    // 他人授予的主动行动（黄天）：张角持有的主公技给其他群势力角色的出牌阶段提供入口
    for (const owner of this.players) {
      if (owner === player) continue;
      for (const skill of owner.skills) {
        if (!skill.grantedActive || options.some((option) => option.skill === skill.name)) continue;
        const spec = skill.grantedActive(this, player);
        if (spec?.canInvoke(this, player)) options.push({ skill: skill.name });
      }
    }
    return options;
  }

  /** 找到 `player` 此刻可用的主动技能规格：自己的 `active` 优先，其次他人技能授予的 `grantedActive` */
  private activeSpecOf(player: Player, name: string): ActiveSkillSpec | undefined {
    const own = player.skills.find((each) => each.name === name && each.active);
    if (own?.active) return own.active;
    for (const owner of this.players) {
      if (owner === player) continue;
      for (const skill of owner.skills) {
        if (skill.name !== name || !skill.grantedActive) continue;
        const spec = skill.grantedActive(this, player);
        if (spec) return spec;
      }
    }
    return undefined;
  }

  /** 发动一次主动技能：再次确认合法后交给技能自己的 `invoke`（内含全部询问与结算） */
  async invokeActiveSkill(player: Player, name: string): Promise<void> {
    if (!player.alive || player.phase !== Phase.Play || this.finished) {
      throw new Error(`${player.name} 此刻不能发动主动技能: ${name}`);
    }
    const spec = this.activeSpecOf(player, name);
    if (!spec) throw new Error(`${player.name} 没有可发动的主动技能: ${name}`);
    if (!spec.canInvoke(this, player)) {
      throw new Error(`${player.name} 的主动技能 ${name} 此刻不可发动`);
    }
    await spec.invoke(this, player);
  }

  /**
   * 主动技能流程里的选牌（可多选、有上下限）。返回 `null` = 取消（不扣成本）。
   * Agent 未实现 `askForCards` 时取候选前 `min` 张（旧脚本 Agent 的兼容回退，不会取消）。
   */
  async askForCards(player: Player, req: SelectCardsRequest): Promise<Card[] | null> {
    let chosen: Card[] | null;
    if (typeof player.agent.askForCards === 'function') {
      chosen = await this.ask(player, Notify.SelectCardsAsked, { player, req }, (agent) =>
        agent.askForCards!(player, req),
      );
    } else {
      chosen = req.candidates.slice(0, req.min);
    }
    if (chosen === null) return null;
    if (!Array.isArray(chosen)) throw new Error(`${player.name} 的选牌应答不是数组`);
    if (chosen.length < req.min || chosen.length > req.max) {
      throw new Error(`${player.name} 选牌张数错误: 期望 ${req.min}–${req.max}，实得 ${chosen.length}`);
    }
    const seen = new Set<number>();
    for (const card of chosen) {
      if (!req.candidates.some((each) => each.id === card.id)) {
        throw new Error(`${player.name} 选了不在候选里的牌: ${card.objectName}`);
      }
      if (seen.has(card.id)) throw new Error(`${player.name} 重复选择了牌: ${card.objectName}`);
      seen.add(card.id);
    }
    return chosen;
  }

  async askForDiscard(player: Player, req: DiscardRequest): Promise<Card[]> {
    const chosen = await this.ask(player, Notify.DiscardAsked, { player, req }, (agent) =>
      agent.askForDiscard(player, req),
    );
    // 转化选源牌（allowCancel）允许空数组 = 取消发动：不扣任何牌，由技能自己返回失败
    if (chosen.length === 0 && req.allowCancel === true) return [];
    const illegal = chosen.filter((c) => !req.candidates.some((x) => x.id === c.id));
    if (illegal.length) {
      throw new Error(
        `${player.name} 弃置了不在候选里的牌: ${illegal.map((c) => c.objectName).join(',')}`,
      );
    }
    if (chosen.length !== req.count) {
      throw new Error(`${player.name} 弃置张数错误: 期望 ${req.count}，实得 ${chosen.length}`);
    }
    return chosen;
  }

  // ── 牌堆与牌的移动 ──────────────────────────────────────────────────────

  async drawCards(player: Player, n: number, drawPhase = false): Promise<Card[]> {
    const payload: DrawNCardsStruct = { player, n, ...(drawPhase ? { drawPhase: true } : {}) };
    await this.trigger(Event.DrawNCards, payload, player);

    const drawn: Card[] = [];
    for (let i = 0; i < payload.n; i++) {
      const card = this.drawOne();
      if (!card) break;
      drawn.push(card);
    }
    if (!drawn.length) return drawn;

    // 不填来源——由位置记录推断为牌堆（照 room.cpp:3713-3718）
    await moveCardsAtomic(this, {
      cardIds: drawn.map((card) => card.id),
      to: player,
      toPlace: Place.Hand,
      reason: { reason: MoveReason.Draw, playerId: player.name },
    });

    await this.notify(Notify.CardsDrawn, { player, cards: drawn });
    await this.trigger(Event.CardDrawn, { player, cards: drawn }, player);
    return drawn;
  }

  /**
   * 摸一张。牌堆空了就把弃牌堆洗回来；两堆都空则返回 null。
   *
   * **这是引擎侧唯一的随机数消费点**（`rng.shuffle` 只在这里调一次）。摸牌改走移动
   * 通道之后，洗回逻辑**仍然留在这里**——搬进通道会让「牌堆空」的判定时机从
   * 「抽之前」漂到「移动之后」，同种子复现就断了。
   */
  private drawOne(): Card | null {
    if (!this.drawPile.length) {
      if (!this.discardPileCards.length) return null;
      this.drawPile = this.rng.shuffle([...this.discardPileCards]);
      // 洗回之后必须逐张改登记，否则映射还指着弃牌堆（照 room.cpp:2125-2126）
      for (const card of this.drawPile) this.setCardMapping(card.id, undefined, Place.DrawPile);
      this.discardPileCards.length = 0;
      this.reshuffles += 1;
    }
    return this.drawPile.shift() ?? null;
  }

  get reshuffleCount(): number {
    return this.reshuffles;
  }

  /**
   * 从牌堆顶取 n 张牌，**不移动、不发通知**——交给调用方决定它们去哪（五谷丰登把
   * 这些牌摆出来给全场取）。照参照的 `getNCards`（`room.cpp:486-495`）。
   *
   * 取走的牌**位置记录仍写着牌堆**，与「摸牌时先摘牌、再走移动通道」是同一个中间态；
   * 调用方随后用移动通道把它们送走即可（通道的摘牌找不到就是空操作）。
   *
   * 洗回逻辑与随机数消费点**原样复用** `drawOne`——同一个种子下摸到的东西与洗回时机
   * 必须与之前完全一致。
   */
  takeFromDrawPile(n: number): Card[] {
    const taken: Card[] = [];
    for (let i = 0; i < n; i++) {
      const card = this.drawOne();
      if (!card) break;
      taken.push(card);
    }
    return taken;
  }

  /**
   * 观星（批次 8）写回牌堆：`top[0]` 成为新的牌堆顶（之后最先摸到），`bottom` 依次放到牌堆底，
   * 其余未观看的牌保持原相对顺序夹在中间。不洗牌、不改牌 identity；位置记录仍是牌堆。
   */
  arrangeDrawPile(top: readonly Card[], bottom: readonly Card[]): void {
    const topIds = new Set(top.map((card) => card.id));
    const bottomIds = new Set(bottom.map((card) => card.id));
    const middle = this.drawPile.filter((card) => !topIds.has(card.id) && !bottomIds.has(card.id));
    this.drawPile = [...top, ...middle, ...bottom];
    for (const card of this.drawPile) this.setCardMapping(card.id, undefined, Place.DrawPile);
  }

  /**
   * 重铸（批次 8，连环）：把牌当作重铸弃置（弃牌堆，原因 Recast），然后摸一张牌。
   * **不是使用**：不发 CardUsed/CardResponded、不写用牌历史；cost 实体牌须都在重铸者手牌里。
   */
  async recast(player: Player, card: Card): Promise<void> {
    const cards = isVirtualCard(card)
      ? getSubcards(card)
          .map((id) => this.cards.get(id))
          .filter((each): each is Card => each !== undefined)
      : [card];
    if (!cards.length || cards.some((each) => player.placeOf(each) !== Place.Hand)) {
      throw new Error(`${player.name} 重铸的牌不在手牌里: ${card.objectName}`);
    }
    await this.discardCards(player, cards, {
      reason: MoveReason.Recast,
      playerId: player.name,
      ...(card.viewAsSkill ? { skillName: card.viewAsSkill } : {}),
    });
    await this.drawCards(player, 1);
  }

  /**
   * 把牌从玩家区域弃置到弃牌堆。逐张走 `throwCard`——**弃置必须经桌面中转**
   * （照参照仓库 `room.cpp:3768-3775`），所以每张牌发两次移动事件。
   * 每张牌各自查它当时在哪个区域（手牌 / 装备区 / 判定区），保持传入顺序。
   */
  async discardCards(
    player: Player,
    cards: Card[],
    reason: CardMoveReason = { reason: MoveReason.Discard },
  ): Promise<void> {
    const places: Place[] = [];
    for (const card of cards) {
      const place = player.placeOf(card);
      if (place === undefined) {
        throw new Error(`要弃置的牌不在 ${player.name} 的区域里: ${card.id}`);
      }
      places.push(place);
      if (isVirtualCard(card) && place === Place.DelayedTrick) {
        // 国色等虚拟延时锦囊：把虚拟牌从判定区移出，并把保留区的实体子牌释放进弃牌堆（只一次）
        player.removeCard(card.id, Place.DelayedTrick);
        this.setCardMapping(card.id, undefined, Place.DiscardPile);
        await this.releaseVirtualDelayedSubcards(card, { toPlace: Place.DiscardPile }, reason);
        continue;
      }
      await throwCard(this, card, player, place, reason);
    }
    const by = reason.playerId
      ? this.players.find((each) => each.name === reason.playerId)
      : undefined;
    await this.notify(Notify.CardsDiscarded, {
      player,
      cards,
      places,
      reason: reason.reason,
      ...(by ? { by } : {}),
      ...(reason.skillName ? { skill: reason.skillName } : {}),
    });
  }

  // ── 伤害与体力 ──────────────────────────────────────────────────────────

  /**
   * 一次伤害。薄方法，实现在 `damage.ts`——那里是伤害链的唯一入口。
   * 目标已阵亡时一道通知都不发。
   */
  async damage(data: DamageStruct): Promise<void> {
    await runDamage(this, data);
  }

  /** 失去体力。**不走伤害链**（不构造 `DamageStruct`、不发伤害事件）。 */
  async loseHp(player: Player, n: number): Promise<void> {
    await runLoseHp(this, player, n);
  }

  /** 回复体力。已满血或已阵亡时不发生，回复量上钳到体力上限。 */
  async recover(player: Player, n: number, source?: string): Promise<void> {
    await runRecover(this, player, n, source);
  }

  /** 走一次判定。实现在 `judge.ts`——四道通知的顺序都在那里。 */
  async judge(judging: JudgeStruct): Promise<void> {
    await runJudge(this, judging);
  }

  /** 改判：把判定牌换成另一张。`player` 是发起改判的人（移动原因记他）。 */
  async retrial(card: Card, player: Player, judging: JudgeStruct, oldCardTo: 'discard' | 'player' = 'discard'): Promise<void> {
    await runRetrial(this, card, player, judging, oldCardTo);
  }

  /**
   * 直接判一名角色死亡并清算三个区域。
   *
   * 「进入濒死」没有对应的 Room 方法：它只有 `damage()` / `loseHp()` 一个入口（体力降到
   * 不高于 0 时自动进）。等 M2 出现「令某人进入濒死」这类技能时再加对外开放的入口。
   */
  async killPlayer(victim: Player, damage?: DamageStruct): Promise<void> {
    await runKillPlayer(this, victim, damage);
  }

  // ── 用牌 ────────────────────────────────────────────────────────────────

  /**
   * 一次用牌。薄方法，实现在 `card-use.ts`——那里是「用牌」这件事的唯一入口，
   * 引擎的强制校验与四个目标事件的粒度都在其中。
   */
  async useCard(use: CardUseStruct): Promise<void> {
    await runUseCard(this, use);
  }

  /** 这名玩家此刻能出的牌，每项带已算好的合法目标集合 */
  usableCardsOf(player: Player): CardCandidate[] {
    return collectCandidates(this, player);
  }

  /**
   * 结算**一个**目标。实现在 `settlement.ts`。返回 true = 这张牌对这个目标生效了。
   */
  async cardEffect(effect: CardEffectStruct): Promise<boolean> {
    return runCardEffect(this, effect);
  }

  /**
   * 这张牌对**这个目标**是否被抵消（无懈可击那类机制）。实现在 phase12 补全：
   * 可被抵消时问一圈「谁打无懈可击」，有人打则抵消。
   */
  async isCanceled(effect: CardEffectStruct): Promise<boolean> {
    const def = cardDefOf(effect.card.objectName);
    // 牌型没声明可被抵消 → 直接未抵消（照 `room.cpp:1085-1086` 的早退）
    if (!def.isCancelable?.(effect)) return false;
    return this.askForNullification(effect, true);
  }

  /**
   * 问一圈无懈可击。返回「这一次的抵消成立了没有」（即原效果是否被抵消）。
   *
   * 顺序照 `room.cpp:1139-1256`：按**行动顺序**遍历存活角色，**只问手牌里有能用的无懈
   * 的人**（参照的 `hasNullification()` 筛的就是这个），**第一个应答的人**生效、后面的人
   * 不再问。
   *
   * 打出的那张无懈**本身也可以被再一张无懈抵消**——因此这里递归：把刚打出的无懈当作
   * 新的「被抵消的对象」再问一圈。奇偶语义由**逐层取反**实现（`return !countered`）：
   * 一层抵消、两层恢复、三层再抵消。`positive` 只用来挑提示文案，不参与结果。
   *
   * 递归深度受手牌数限制（每层消耗一张无懈），不会无限。
   *
   * `defeated` 是**这一圈要抵消的对象**（一张牌对某个目标的那次结算）；它被填进询问的
   * 上下文，应答方因此知道「在无懈谁的哪张牌」——参照也是这么发下去的（`room.cpp:1159-1161`）。
   */
  private async askForNullification(
    defeated: CardEffectStruct,
    positive: boolean,
  ): Promise<boolean> {
    // 顺序说明：参照遍历的是 `m_alivePlayers`（**座位序、不轮转**，`room.cpp:1157`），
    // 本项目用行动顺序（从当前回合玩家起）——这是有意的偏离：单机里「轮次从当前回合玩家
    // 起」与其它询问（濒死求桃）保持同一口径。
    // 无懈的对象归属：延时锦囊判定重放时 `defeated.from` 是当前判定区持有者，仅展示用的
    // `originalUser` 才是最初使用者；提示、AI 上下文与 Nullified 事件统一取它。
    const displayFrom = defeated.originalUser ?? defeated.from;
    for (const player of sortByActionOrder(this, this.players.filter((each) => each.alive))) {
      const candidates = player.matchingCards('nullification', HandlingMethod.Response);
      if (!candidates.length && !this.canProvide(player, 'nullification')) continue;

      // 只问不动牌：无懈要真的被「使用」（走主流程、进弃牌堆），不是「打出」
      const played = await this.askForCard(player, {
        pattern: 'nullification',
        prompt: positive ? 'nullification' : 'nullification-counter',
        candidates,
        method: 'response',
        context: {
          kind: 'nullify',
          target: defeated.to,
          card: defeated.card,
          from: displayFrom,
        },
      });
      if (!played) continue;

      await this.useCard({
        from: player,
        card: played,
        to: [],
        reason: CardUseReason.ResponseUse,
      });
      // 这张无懈抵消的是哪张牌对谁的结算——`defeated` 就是这一圈要抵消的对象。
      // 被反无懈时递归里会再发一条：抵消对象是刚打出的那张无懈。
      await this.notify(Notify.Nullified, {
        by: player,
        card: played,
        against: { from: displayFrom, to: defeated.to, card: defeated.card },
        ...(played.id < 0 ? { subcards: this.subcardsOf(played) } : {}),
      });

      // 这张无懈自己能不能被再抵消（照 `room.cpp:1245-1246` 的 `card->isCancelable(effect)`，
      // 那边 `effect.to` 填的是**应答者自己**）
      const def = cardDefOf(played.objectName);
      const counterable = def.isCancelable?.({ from: player, to: player, card: played }) ?? false;
      if (!counterable) return true;

      const countered = await this.askForNullification(
        { from: player, to: player, card: played },
        !positive,
      );
      // 我这张无懈被抵消了 → 这次抵消不成立；没被抵消 → 成立
      return !countered;
    }
    // 没人打：原效果照常
    return false;
  }

  // ── 回合驱动 ────────────────────────────────────────────────────────────

  /**
   * 翻面：正面 ↔ 背面切换并发通知（批次 7）。只改状态与通知，不改阶段；
   * 「背面角色回合开始时翻回正面并跳过整个回合」在 `runTurn` 里读 `player.faceDown`。
   * `reason` 只用于日志归因（jushou/fangzhu/beige/niepan/turn-skip）。
   */
  async turnOver(player: Player, reason?: string): Promise<void> {
    player.faceDown = !player.faceDown;
    await this.notify(Notify.TurnedOver, {
      player,
      faceDown: player.faceDown,
      ...(reason ? { reason } : {}),
    });
  }

  /** 登记一个额外回合（放权）：在当前回合完整结束后、回到原座次下一个角色之前执行 */
  queueExtraTurn(player: Player): void {
    this.extraTurns.push(player);
  }

  /** 依次跑完排队的额外回合；胜负已定则整队作废，已阵亡的角色不再行动 */
  private async runExtraTurns(): Promise<void> {
    while (this.extraTurns.length) {
      const next = this.extraTurns.shift()!;
      if (this.finished) {
        this.extraTurns.length = 0;
        return;
      }
      if (!next.alive) continue;
      await this.runTurn(next, { extra: true });
    }
  }

  /**
   * 跑一个回合。`TurnStart` 返回 true 表示打断整个回合（参照仓库的
   * TurnBroken 异常，`src/server/roomthread.cpp:124-142`）。
   *
   * 翻面（批次 7）：回合开始若武将牌背面朝上，翻回正面并跳过整回合（判定/摸牌/出牌/弃牌全不跑），
   * 仍发 TurnStart/TurnEnd 让回合级清理照常发生。`extra` 为真表示这是放权给的额外回合。
   */
  async runTurn(player: Player, opts: { extra?: boolean } = {}): Promise<void> {
    this.turnCount += 1;
    this.currentPlayer = player;
    player.phase = Phase.NotActive;
    const extra = opts.extra === true;

    try {
      try {
        await this.notify(Notify.TurnStart, { player, turn: this.turnCount, ...(extra ? { extra: true } : {}) });
        if (await this.trigger(Event.TurnStart, undefined, player)) return;

        if (player.faceDown) {
          // 背面朝上：翻回正面，整回合跳过（仍走 TurnEnd 触发做回合级清理）
          await this.turnOver(player, 'turn-skip');
        } else if (player.alive) {
          await playPhases(this, player);
        }
        await this.trigger(Event.TurnEnd, undefined, player);
        await this.notify(Notify.TurnEnd, { player, turn: this.turnCount, ...(extra ? { extra: true } : {}) });
      } finally {
        // 打断路径（TurnStart 返回 true）也要复位，否则回合外排序会以上个回合玩家起算
        this.currentPlayer = undefined;
        // 回合末清理：清掉「本回合有效」的禁限，永久的留着（照 `gamerule.cpp:341`
        // 的 `clearPlayerCardLimitation(player, true)`）。
        // 放在这里而不是 `playPhases` 收尾：`playPhases` 在「本回合中途离场」「局面中途结束」
        // 时是提前 return 出去的，而 TurnStart 被打断时压根不会被调用——只有 `runTurn` 的
        // finally 覆盖全部退出路径。参照还顺手清旗标，等真有旗标使用者时再说（design D5）。
        player.clearCardLimitation(true);
        // 与禁限同一时机：`跳过某阶段`的标记只在本回合有效
        player.clearSkippedPhases();
      }
    } finally {
      // 胜负通知延后到回合收尾（含 `TurnEnd`）之后：日志里「结束」才是最后一条（phase23）
      await this.flushGameOver();
    }
    // 当前回合（含 TurnEnd 与胜负通知）完整收尾后才插入放权给的额外回合
    await this.runExtraTurns();
  }

  /** 跑 n 轮（每人一个回合算一轮）。给测试与演示用 */
  async runRounds(rounds: number): Promise<void> {
    for (let r = 0; r < rounds; r++) {
      // 与 `start()` 同一口径：有主公时从主公起跑（测试/演示用，无身份局面仍是座位序）
      for (const player of this.startOrder()) {
        if (this.finished) return;
        if (!player.alive) continue;
        await this.runTurn(player);
      }
    }
  }

  /**
   * 起跑顺序（一轮里的先后手顺序）：**有主公时从主公起**按座位轮转，否则就是座位序。
   * 身份局规则要求主公先手；2 人局的主公座位是随机的（`startSession`），靠这里对齐起跑点。
   */
  startOrder(): Player[] {
    const lordIndex = this.players.findIndex((player) => player.isLord);
    if (lordIndex <= 0) return [...this.players];
    return [...this.players.slice(lordIndex), ...this.players.slice(0, lordIndex)];
  }

  /** 胜负判定命中：只记下胜方，等 `runTurn` 收尾后再发 `Notify.GameOver` */
  declareGameOver(winners: readonly Player[]): void {
    this.pendingOutcome = [...winners];
  }

  private async flushGameOver(): Promise<void> {
    if (this.outcomeNotified || !this.pendingOutcome) return;
    this.outcomeNotified = true;
    const winners = this.pendingOutcome;
    await this.notify(Notify.GameOver, {
      winners,
      ...(this.turnCount > 0 ? { turn: this.turnCount } : {}),
    });
  }

  /** 虚拟牌的子牌实体对象（日志要写「由哪两张牌转化」）；解析不到的忽略 */
  private subcardsOf(card: Card): Card[] {
    const out: Card[] = [];
    for (const id of card.subcards ?? []) {
      const sub = this.cards.get(id);
      if (sub) out.push(sub);
    }
    return out;
  }

  /** 一直跑到有人把 `finished` 置为 true（M1c 起由胜负判定置位） */
  async start(): Promise<void> {
    const limit = this.config.turnLimit ?? 1000;
    await this.trigger(Event.GameStart, undefined);
    while (!this.finished) {
      if (!this.players.some((p) => p.alive)) return;
      if (this.turnCount >= limit) {
        throw new Error(`回合数超过上限 ${limit}，局面没有收敛——检查胜负判定`);
      }
      for (const player of this.startOrder()) {
        if (this.finished) break;
        if (!player.alive) continue;
        await this.runTurn(player);
      }
    }
  }
}
