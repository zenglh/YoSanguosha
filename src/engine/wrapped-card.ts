import type { Card, Suit } from './types';

/**
 * 房间级「一 card id 一实例」的可变牌面。照 `src/core/wrappedcard.h:26-39` 的契约。
 *
 * 参照仓库做这一层是因为 Qt 全局共享 `Card*` 且技能要就地改牌面；本项目的实体牌
 * 是各自持有的 `readonly` 记录，改判、改花色、临时技名这些**可变状态**没地方放，
 * 所以仍需要这个旁挂载体。牌在移动通道里始终按 **id** 搬，`WrappedCard` 只是按 id
 * 查得到的可变面。
 *
 * **虚拟牌不建 `WrappedCard`**（照 `wrappedcard.h:126` 的 `isVirtualCard()` 恒 false）。
 *
 * 不用它的场合：只是读牌面时直接读 `Card`，别为了读一张牌的花色就走这一层。
 */
export class WrappedCard {
  suit: Suit;
  number: number;
  objectName: string;
  /** 临时技名（`setSkillName`），默认空串 */
  skillName = '';
  /** 旗标集合。`setFlags` 的语义见下 */
  readonly flags = new Set<string>();

  constructor(
    readonly id: number,
    private readonly inner: Card,
  ) {
    this.suit = inner.suit;
    this.number = inner.number;
    this.objectName = inner.objectName;
  }

  hasFlag(flag: string): boolean {
    return this.flags.has(flag);
  }

  /**
   * 改旗标。语义照 `card.cpp:847-861` 逐字：
   *   空串     → 什么都不做
   *   `"."`    → 清空全部
   *   `-` 前缀 → 移除该旗标（前缀里的 `-` 全部剔除后再比对）
   *   其余     → 追加该旗标（已在集合里时不重复）
   */
  setFlags(flag: string): void {
    if (flag === '') return;
    if (flag === '.') {
      this.flags.clear();
      return;
    }
    if (flag.startsWith('-')) {
      this.flags.delete(flag.replace(/-/g, ''));
      return;
    }
    this.flags.add(flag);
  }

  /**
   * 复位到内层牌面。丢弃时由执行器调用。幂等。
   *
   * **偏离**：参照仓库靠 `m_isModified` 决定要不要复位（`wrappedcard.h:232-234`），
   * 本项目不做这个标志——牌面字段是公开可变的，任何「直接赋值」都不会置位，
   * 于是标志一旦漏置就会**静默跳过复位**。改成无条件复位：没改过的牌复位本就是
   * 空操作（值已经等于内层牌面），代价为零，换掉一个静默失效的开关。
   */
  reset(): void {
    this.suit = this.inner.suit;
    this.number = this.inner.number;
    this.objectName = this.inner.objectName;
    this.skillName = '';
    this.flags.clear();
  }
}
