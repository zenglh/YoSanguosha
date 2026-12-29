import type { Player } from './player';
import type { Room } from './room';
import { HandlingMethod } from './types';
import type { Card, CardEffectStruct, CardUseStruct } from './types';

/**
 * 牌型的行为定义。按 `objectName` 索引——**不假定一卡一实体**，同一牌型的所有实例
 * （不同花色点数）共用一份定义。
 *
 * 参照仓库是 `Card : QObject` + 108 个 C++ 子类，本项目改成一堆按 `objectName` 注册的
 * 数据对象：牌实例是从 `src/data/cards.json` 具现化出来的记录，没有类可言。
 *
 * 同步 / 异步的分界：**判定类方法同步**（候选高亮会频繁调用它们），
 * **副作用类方法异步**（要走事件总线、可能询问玩家、可能等动画）。
 */
export interface CardDef {
  /**
   * 能否在出牌阶段主动使用。收 `card` 是因为「被禁限」这件事是按**具体牌**判的
   * （禁限规则是表达式，同牌型不同花色点数可能结论不同）。
   */
  isAvailable(player: Player, card: Card): boolean;

  /** 是否目标固定（不需要选目标） */
  targetFixed(): boolean;

  /**
   * 逐候选判断能否被指定。**同步纯函数**，不改任何状态。
   * `selected` 是本次已经选中的目标；`candidate` 是正在考察的那一个；
   * `card` 是正在使用的那张牌——**给「判据与这张牌本身有关」的牌型用**（延时锦囊要认
   * 出判定区里那唯一一张同名是不是自己刚放进去的）。不需要它的牌型少写一个参数即可。
   */
  targetFilter(
    selected: readonly Player[],
    candidate: Player,
    self: Player,
    card: Card,
  ): boolean;

  /** 整组目标是否构成一次有效使用 */
  targetsFeasible(targets: readonly Player[], self: Player): boolean;

  /**
   * 至少要点选几个目标才算完成一次使用（默认 1）。给「必须凑齐两个目标才有意义」的牌型用：
   * 【借刀杀人】要指定被借的刀与挨打的人，只选一个时 `onUse` 无事可做（会空放）。
   * 目标固定的牌不看它。
   */
  minTargets?(): number;

  /** 使用时做什么（结算主流程在 phase05） */
  onUse(room: Room, use: CardUseStruct): Promise<void>;

  /** 对单个目标生效时做什么（逐目标结算在 phase06） */
  onEffect(room: Room, effect: CardEffectStruct): Promise<void>;

  /**
   * **全部目标都结算完了**之后做什么（可选）。给那些「用牌期间攒了东西、收尾要清」的
   * 牌型留的挂点——参照对应的是各牌型自己覆写的 `Card::use` 尾部（如五谷丰登清剩牌）。
   * 牌进弃牌堆发生在它之后。
   */
  onUsed?(room: Room, use: CardUseStruct): Promise<void>;

  /**
   * 这张牌**被抵消**时的处理（可选，默认什么都不做）。用于判定阶段：那里的牌被无懈
   * 抵消之后不能就那样留在判定区——闪电要传给下家、乐不思蜀要进弃牌堆。
   * 参照对应的是 `Card::onNullified`。
   */
  onCanceled?(room: Room, card: Card, to: Player): Promise<void>;

  /**
   * 这张牌对**这个目标**能否被抵消（「无懈可击」那类机制的前提）。
   * 省略即不可被抵消——照参照的默认实现（`card.cpp:779-781` 恒假），
   * 锦囊覆写为真（参照的 `TrickCard` 把它做成成员变量，默认 `true`）。
   *
   * **逐目标成立**：同一张牌对不同目标可能结论不同（参照的签名就收 `CardEffectStruct`）。
   */
  isCancelable?(effect: CardEffectStruct): boolean;

  /** 这张牌被如何处理 */
  getHandlingMethod(): HandlingMethod;
}

/**
 * 默认行为：不做任何特殊声明的牌型都能直接用。
 *
 * - 可主动使用、目标不固定、处理方式为「使用」
 * - 逐候选：尚未选过目标、且候选不是自己
 * - 整组：目标固定时空集合也算可行；目标不固定时至少要有一个目标
 * - 使用时与生效时不做事
 */
/**
 * 注意两个方法的调用约定：`isAvailable` 与 `targetsFeasible` 用 `this` 读**自己这份**
 * 定义（这样只覆写 `targetFixed` / `getHandlingMethod` 的牌型也能拿到正确结果），
 * 因此必须**以 `def.xxx(...)` 的形式调用**——解构出来单独调会丢 `this`。
 * 其余方法是箭头函数，解构无妨。
 */
export const defaultCardDef: CardDef = {
  // 默认就是「没被禁限就能用」——照参照 `card.cpp:814` 的
  // `!player->isCardLimited(this, handling_method)`
  isAvailable(this: CardDef, player, card) {
    return !player.isCardLimited(card, this.getHandlingMethod());
  },
  targetFixed: () => false,
  targetFilter: (selected, candidate, self) => selected.length === 0 && candidate !== self,
  // 用 this 读自己那份 targetFixed：只覆写了 targetFixed 的牌型也能拿到正确结果
  targetsFeasible(this: CardDef, targets) {
    return this.targetFixed() ? true : targets.length > 0;
  },
  onUse: async () => {},
  onEffect: async () => {},
  isCancelable: () => false,
  getHandlingMethod: () => HandlingMethod.Use,
};

/**
 * 牌型 → 行为定义。模块级注册表，与参照仓库 `Engine::addPackage` 收集牌型同性质
 * （不随房间走）。未注册的 `objectName` 一律回退到 `defaultCardDef`。
 *
 * **注意**：它是全局可变状态。测试里注册的牌型会一直留着——用不重名的 `objectName`，
 * 别依赖「注册表是干净的」。
 */
const registry = new Map<string, CardDef>();

export function registerCardDef(objectName: string, def: CardDef): void {
  registry.set(objectName, def);
}

/** 取某牌型的行为定义；未注册返回**同一个**默认对象（不每次新建） */
export function cardDefOf(objectName: string): CardDef {
  return registry.get(objectName) ?? defaultCardDef;
}
