import type { Agent } from './agent';
import type { Room } from './room';
import type { TriggerSkill } from './event';
import type { Card, Gender, Kingdom, Phase, Role } from './types';
import { compileLimitation, matchesLimitation } from './card-limitation';
import type { CardLimitationRule } from './card-limitation';
import { equipOf, weaponRangeOf } from './equipment';
import { expPatternOf } from './exp-pattern';
import { EquipSlot, HandlingMethod, Phase as Ph, Place, Role as R, colorOf } from './types';

/**
 * 玩家。照搬参照仓库 `src/server/serverplayer.h` 的字段划分：体力、手牌、
 * 装备区、判定区、技能、身份、势力、阶段。
 */
export class Player {
  /** 加入 Room 时回填。技能的 effect 里会用到 */
  room!: Room;

  /** 体力。**写入只走 `setHp`**，见下方注释。 */
  private currentHp: number;
  alive = true;
  /**
   * 处于濒死中。**这就是「濒死中再受伤不重入」的全部机制**——体力继续下降只会让
   * 「还差几张【桃】」变大，不会重新开一轮求桃。
   *
   * 参照用的是房间级 flag（`Global_Dying`，`room.cpp:250`，语义是「此刻有且只有一个
   * 濒死者」）。本项目取每人的标志：它不承诺那条「全房间只有一个」的全局不变量——
   * 该不变量在 M1 恰好成立（濒死期间不产生对他人的伤害），但不是规则要求。
   */
  dying = false;
  readonly hand: Card[] = [];
  /** 装备区。**不要直接改这个 Map**——装上/卸下走 `equip()` / `removeCard()`（容器原语），
   * 位置记录由移动通道写 */
  readonly equips = new Map<EquipSlot, Card>();
  readonly judgeZone: Card[] = [];
  readonly skills: TriggerSkill[] = [];
  /**
   * 武将牌是否背面朝上（翻面，批次 7）。只由 `Room.turnOver` 改写：
   * 回合开始时若为背面，翻回正面并跳过整个回合；放逐/据守/悲歌黑桃/涅槃重置都走它。
   */
  faceDown = false;
  /**
   * 连环状态（铁索连环，批次 8）：横置的武将在受到属性伤害后会把同属性同点数的伤害传导给
   * 其他横置角色并重置。只由铁索连环的结算与伤害传导改写，公开状态。
   */
  chained = false;
  /**
   * 不屈牌（周泰，批次 8，旧经典 Chibi 口径）：体力被扣到 0 或更低时从牌堆顶亮到武将牌上的牌。
   * 独立于手牌/装备/判定区，不参与顺手、过河、弃牌阶段与手牌上限；牌面公开。
   */
  readonly buquCards: Card[] = [];

  phase: Phase = Ph.NotActive;
  role: Role | undefined;
  kingdom: Kingdom | undefined;
  gender: Gender = 'male';
  generalId = '';

  constructor(
    readonly id: number,
    readonly seat: number,
    readonly name: string,
    public maxHp: number,
    public agent: Agent,
  ) {
    this.currentHp = maxHp;
  }

  /** 体力。读走这里，写走 `setHp`。 */
  get hp(): number {
    return this.currentHp;
  }

  /**
   * 体力的**唯一写入口**。伤害、失去体力、回复、开局设定全走它。
   *
   * **不钳制**：下限由规则决定为「无」（体力可以为负，濒死与「还差几张桃」正是用
   * `1 - hp` 表达的），上限由 `recover` 自己钳到 `maxHp`。钳制放在调用方而不是这里，
   * 因为伤害与回复的钳制方向相反，收进 setter 就只能二选一。
   */
  setHp(value: number): void {
    this.currentHp = value;
  }

  /** 已失去的体力：上限减当前体力，**体力为负时按 0 计**（照 `player.cpp:92-94`） */
  getLostHp(): number {
    return this.maxHp - Math.max(this.currentHp, 0);
  }

  /** 是否已受伤（照 `player.cpp:96-101`，体力为负也算受伤） */
  isWounded(): boolean {
    return this.currentHp < this.maxHp;
  }

  get isLord(): boolean {
    return this.role === R.Lord;
  }

  get isAlive(): boolean {
    return this.alive;
  }

  /** 手牌上限：体力（下限 0）+ 技能修正（血裔等）。弃牌阶段与克己 AI 都读它 */
  handLimit(): number {
    return Math.max(this.hp, 0) + this.room.correctHandLimit(this);
  }

  addSkill(skill: TriggerSkill): void {
    this.skills.push(skill);
  }

  hasSkill(name: string): boolean {
    return this.skills.some((s) => s.name === name);
  }

  /**
   * 失去当前所有角色技能（断肠，批次 7）：一般武将技能、主公技、觉醒所得一并清空，
   * 直到游戏结束。装备技能与房间规则不在 `skills` 里，不受影响。
   * 清空后事件总线、同步钩子、主动按钮与 AI 的 hasSkill 判据都自然读不到它们。
   * 返回被移除的技能（供日志写「失去了哪些技能」）。
   */
  removeAllSkills(): TriggerSkill[] {
    return this.skills.splice(0, this.skills.length);
  }

  /**
   * 判定区里有没有同名的延时锦囊。
   *
   * 同名去重**靠目标判据拦**（目标身上已有同名时不可被指定），不靠移动拦截——与参照
   * 一致（`player.cpp:748-757` 只提供查询，不拦移动）。
   */
  containsTrick(objectName: string): boolean {
    return this.judgeZone.some((card) => card.objectName === objectName);
  }

  /**
   * 本回合要跳过的阶段。给延时锦囊的「跳过出牌阶段」用——`phase.ts` 在阶段切换时读它。
   *
   * 参照用 `Player::skip(phase)` 置阶段完成标志；本项目用一份显式清单，清空时机与
   * `history` / 本回合禁限一致（回合末清理）。
   */
  readonly skippedPhases = new Set<Phase>();

  skipPhase(phase: Phase): void {
    this.skippedPhases.add(phase);
  }

  clearSkippedPhases(): void {
    this.skippedPhases.clear();
  }

  /** 手牌 + 装备区的牌。对应参照仓库的 "he" 区域 */
  discardableCards(): Card[] {
    return [...this.hand, ...this.equips.values()];
  }

  /**
   * 手牌里符合表达式、且在该处理方式下未被禁限的牌。
   *
   * `Room.askForCard` 的候选由调用方给，而每个调用点要算的都是这一份——收在这里，
   * 免得各处自己拼表达式与禁限判定。
   */
  matchingCards(pattern: string, method: HandlingMethod): Card[] {
    const expr = expPatternOf(pattern);
    return this.hand.filter((card) => {
      const suit = this.room ? this.room.effectiveSuit(card, this) : card.suit;
      return expr.match(card, suit) && !this.isCardLimited(card, method);
    });
  }

  findCardById(id: number): Card | undefined {
    return this.discardableCards().find((c) => c.id === id);
  }

  /** 这张牌在这名玩家的哪个区域；不在任何区域返回 undefined */
  placeOf(card: Card): Place | undefined {
    if (this.hand.some((c) => c.id === card.id)) return Place.Hand;
    for (const equipped of this.equips.values()) {
      if (equipped.id === card.id) return Place.Equip;
    }
    if (this.judgeZone.some((c) => c.id === card.id)) return Place.DelayedTrick;
    return undefined;
  }

  /**
   * 把牌放进玩家区域。**只处理三个玩家区域**——照 `serverplayer.cpp:473-493`，
   * 桌面中转 / 判定暂存 / 自定义牌区不是任何玩家的容器内容（它们只由位置记录承载）。
   *
   * **只动容器，不写位置记录**——那是移动通道的事（见 `equip` 的注释）。
   *
   * 装备区落点按 `src/data/equips.json` 的槽位解析（phase14 起）。元数据表里查不到的牌
   * 不是装备，抛错。
   */
  addCard(card: Card, place: Place): void {
    switch (place) {
      case Place.Hand:
        this.hand.push(card);
        return;
      case Place.DelayedTrick:
        // 追加到尾部（照 `player.cpp:738-746` 的 addDelayedTrick）
        this.judgeZone.push(card);
        return;
      case Place.Equip: {
        const entry = equipOf(card.objectName);
        if (!entry) {
          throw new Error(`${card.objectName} 不是装备，不能装进装备区`);
        }
        this.equip(card, entry.slot);
        return;
      }
      default:
        throw new Error(`玩家区域不接受落点 ${place}`);
    }
  }

  /** 从玩家区域取走牌。只处理三个玩家区域。牌不在里面是空操作。 */
  removeCard(id: number, place: Place): void {
    switch (place) {
      case Place.Hand: {
        const index = this.hand.findIndex((c) => c.id === id);
        if (index >= 0) this.hand.splice(index, 1);
        return;
      }
      case Place.DelayedTrick: {
        const index = this.judgeZone.findIndex((c) => c.id === id);
        if (index >= 0) this.judgeZone.splice(index, 1);
        return;
      }
      case Place.Equip: {
        for (const [slot, equipped] of this.equips) {
          if (equipped.id === id) {
            this.equips.delete(slot);
            return;
          }
        }
        return;
      }
      default:
        throw new Error(`玩家区域不接受来源 ${place}`);
    }
  }

  isRed(card: Card): boolean {
    return colorOf(this.room ? this.room.effectiveSuit(card, this) : card.suit) === 'red';
  }

  /**
   * 装上装备，返回被替换下来的旧牌（若有）。
   *
   * **只动容器**：与 `addCard`/`removeCard` 一样，位置记录由移动通道写
   * （`Room.setCardMapping` 是那份记录的唯一写入口）。这三个是容器级原语，
   * 不要在通道之外直接调——绕过它就会得到「牌在容器里但位置记录缺失」的半一致状态。
   */
  equip(card: Card, slot: EquipSlot): Card | undefined {
    const previous = this.equips.get(slot);
    this.equips.set(slot, card);
    return previous;
  }

  // ── 距离与攻击范围 ──────────────────────────────────────────────────────

  /**
   * 到目标的座位环形距离。照参照仓库 `Player::distanceTo`（`src/core/player.cpp:277-299`）。
   *
   * 顺序照抄：自己到自己 / 任一方死亡 → 0；固定距离直接覆盖；环形取短；累加技能修正；
   * 加调用方的临时修正；最后下限钳到 1。
   *
   * **偏离**：不引入「阵亡/移除」状态与它的 `-1` 哨兵——M1a 只有存活/死亡两态，
   * 那个哨兵永不为真。将来加时补在「任一方死亡」那一档旁边。
   */
  distanceTo(target: Player, distanceFix = 0): number {
    if (this === target || !this.alive || !target.alive) return 0;

    const fixed = this.fixedDistances.get(target);
    if (fixed !== undefined) return fixed;

    const right = this.clockwiseStepsTo(target);
    const distance = Math.min(right, this.aliveCount() - right)
      + this.room.correctDistance(this, target)
      + distanceFix;
    return distance < 1 ? 1 : distance;
  }

  /** 设定「我到你」的固定距离，优先级高于一切；传 -1 清除（照 `player.cpp:260-265`） */
  setFixedDistance(target: Player, distance: number): void {
    if (distance === -1) this.fixedDistances.delete(target);
    else this.fixedDistances.set(target, distance);
  }

  /** 存活角色数（环形距离的周长） */
  private aliveCount(): number {
    return this.room.players.filter((player) => player.alive).length;
  }

  /** 沿座位顺序的下一个存活角色；除自己外无人存活时返回自己 */
  private nextAlive(): Player {
    const players = this.room.players;
    const from = players.indexOf(this);
    for (let step = 1; step <= players.length; step++) {
      const candidate = players[(from + step) % players.length];
      if (candidate && candidate.alive) return candidate;
    }
    return this;
  }

  /** 沿座位顺序数到目标需要跨过几个存活角色（下家为 1） */
  private clockwiseStepsTo(target: Player): number {
    let cursor = this.nextAlive();
    for (let step = 1; step <= this.room.players.length; step++) {
      if (cursor === target) return step;
      cursor = cursor.nextAlive();
    }
    return this.aliveCount();
  }

  /**
   * 攻击范围。照参照仓库 `Player::getAttackRange`（`player.cpp:228-252`）：
   * 无武器为 1；有武器取 `max(1, 武器范围)` 加技能的额外值；技能的固定正值整体覆盖。
   *
   * 武器的范围来自 `src/data/equips.json`；查不到就当它不提供加成。
   */
  attackRange(includeWeapon = true): number {
    const fixed = this.room.correctAttackRange(this, true);
    if (fixed > 0) return fixed;

    let weaponRange = 0;
    const weapon = includeWeapon ? this.equips.get(EquipSlot.Weapon) : undefined;
    if (weapon) weaponRange = weaponRangeOf(weapon.objectName) ?? 0;

    const range = Math.max(1, weaponRange) + this.room.correctAttackRange(this, false);
    return range < 0 ? 0 : range;
  }

  /** 目标是否在我的攻击范围内。已死亡的目标不算。 */
  inMyAttackRange(target: Player): boolean {
    if (!target.alive) return false;
    return this.distanceTo(target) <= this.attackRange();
  }

  // ── 出牌历史（本出牌阶段内的牌型计数）────────────────────────────────────

  /**
   * 本出牌阶段各牌型的使用次数。键是牌的 `objectName`。
   * 进入与离开出牌阶段各清一次，由 phase07 在阶段切换处调用 `clearHistory()`。
   */
  readonly history = new Map<string, number>();

  /**
   * 记一次使用。**只在出牌阶段生效**——其它阶段的记录被忽略（需求如此）。
   * 次数限制因此天然只在出牌阶段有意义：别的阶段计数恒为 0。
   * `count` 给一次记多张的场景用（仁德本阶段累计交出的手牌数）。
   */
  addHistory(name: string, count = 1): void {
    if (this.phase !== Ph.Play) return;
    this.history.set(name, (this.history.get(name) ?? 0) + count);
  }

  /** 清空全部记录；给名字则只清那一个 */
  clearHistory(name?: string): void {
    if (name === undefined) this.history.clear();
    else this.history.delete(name);
  }

  hasUsed(name: string): boolean {
    return (this.history.get(name) ?? 0) > 0;
  }

  usedTimes(name: string): number {
    return this.history.get(name) ?? 0;
  }

  /** 本回合已使用的【杀】总数：多个【杀】类键之和，不是单一键 */
  slashCount(): number {
    let total = 0;
    for (const key of SLASH_KEYS) total += this.usedTimes(key);
    return total;
  }

  // ── 处理方式下的禁限 ────────────────────────────────────────────────────

  /**
   * 处理方式 → 禁限规则。与 `history` 是**两回事**：`history` 是「用过几次」的
   * 计数，这里是「不能用什么」的禁限。两者机制独立，清空时机相同（都由 phase07 在
   * 进出出牌阶段时处理）。
   */
  readonly cardLimitation = new Map<HandlingMethod, CardLimitationRule[]>();

  /**
   * 登记一条禁限：在 `method` 这种处理方式下，不能处理符合 `expr` 的牌。
   * `singleTurn` 为真表示本回合有效。
   *
   * 表达式在**登记点**解析并校验——写错的表达式当场抛错，不会拖到查询时才炸。
   */
  setCardLimitation(method: HandlingMethod, expr: string, singleTurn = false): void {
    const rule = compileLimitation(expr, singleTurn);
    const rules = this.cardLimitation.get(method);
    if (rules) rules.push(rule);
    else this.cardLimitation.set(method, [rule]);
  }

  /**
   * 清掉禁限规则。`singleTurnOnly` 为真时只清「本回合有效」的那些，
   * 为假时连永久的一起清——**默认清全部**，照参照 `player.h:275` 的默认参数。
   */
  clearCardLimitation(singleTurnOnly = false): void {
    for (const [method, rules] of this.cardLimitation) {
      const kept = singleTurnOnly ? rules.filter((rule) => !rule.singleTurn) : [];
      if (kept.length) this.cardLimitation.set(method, kept);
      else this.cardLimitation.delete(method);
    }
  }

  /**
   * 这张牌在某种处理方式下是否被禁止。处理方式为「无」时恒为假
   * （照参照 `player.cpp:1117`），查询不修改任何状态。
   */
  isCardLimited(card: Card, method: HandlingMethod): boolean {
    if (method === HandlingMethod.None) return false;
    const rules = this.cardLimitation.get(method);
    if (!rules?.length) return false;
    return matchesLimitation(rules, card);
  }

  /**
   * 不含诸葛连弩自身次数豁免时还能不能再出【杀】（Chibi `canSlashWithoutCrossbow`）。
   * 武圣把装备区的红诸葛连弩本身当杀时用它：连弩+99 不能替它自己买单；咆哮等其余加成照算。
   */
  canSlashWithoutCrossbow(): boolean {
    return this.slashCount() < 1 + this.room.correctSlashLimitExcept(this, 'Crossbow');
  }

  // ── 能否对某角色使用【杀】 ──────────────────────────────────────────────

  /**
   * 能否对目标使用【杀】。照参照仓库 `Player::canSlash`（`player.cpp:834-857`）
   * 的四道判定，再加上本项目的次数限制。**不改任何状态。**
   */
  canSlash(target: Player, slash?: Card, ignoreSlashLimit = false): boolean {
    if (target === this || !target.alive) return false;
    if (this.room.isProhibited(this, target, slash)) return false;
    if (!slash?.ignoreDistance && !this.inMyAttackRange(target)) return false;
    // 「再对其使用一张【杀】」那类追刀**不占**本回合的次数（青龙偃月刀），调用方传 true
    if (ignoreSlashLimit) return true;
    return this.slashCount() < 1 + this.room.correctSlashLimit(this);
  }

  private readonly fixedDistances = new Map<Player, number>();
}

/**
 * 【杀】类的牌型键。三个键都登记，即使 M1a 的牌堆里只有标准版【杀】——
 * 照参照仓库的 `getSlashCount`（`player.cpp:905-909`，= Slash + ThunderSlash + FireSlash）。
 * 军争篇（M1.5）加入雷杀/火杀时只需往牌表里加牌，`slashCount` 与次数限制都不用改。
 */
const SLASH_KEYS = ['slash', 'thunder_slash', 'fire_slash'] as const;

/** 牌型键是不是【杀】类。与「一牌型一键」的约定相配——没有「每牌一个类」可判 `isKindOf`。 */
export function isSlashKey(objectName: string): boolean {
  return (SLASH_KEYS as readonly string[]).includes(objectName);
}
