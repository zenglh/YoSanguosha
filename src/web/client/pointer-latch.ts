/**
 * 重开后的指针短闩（phase41 r3；纯逻辑：不碰 DOM、不读时钟，`now` 由调用方注入单调 `performance.now()`）。
 *
 * 终局「重新开始」后，同一坐标的物理多击会落到新局选将候选卡上：真实指针 click（`detail > 0`）
 * 在静默期内被吞掉；每吞一次就把静默期续到 `now + ms`（滑动静默期），因此正常双击（≤500ms）
 * 与任意间隔小于窗口的连击都不会替玩家选将；停止点击满一个窗口后，普通指针单击恢复选中。
 * 键盘 Enter/Space 与辅助技术合成的 click `detail === 0` 永不进入本闩。
 */
export const RESTART_POINTER_LATCH_MS = 600;

export class PointerLatch {
  private windowMs = 0;
  private untilMs = 0;

  /** 当前静默期截止（与传入 `now` 同一单调时基）；0 表示未启用/已清除 */
  get until(): number {
    return this.untilMs;
  }

  /** 启用/重设静默期：从 `now` 起 `ms` 毫秒内吞指针点击 */
  arm(now: number, ms: number): void {
    this.windowMs = ms;
    this.untilMs = ms > 0 ? now + ms : 0;
  }

  /**
   * 这次 click（`detail` 为原生 MouseEvent.detail）是否应被短闩吞掉。
   * 吞掉时把静默期续到 `now + ms` 并返回 true；`detail === 0`（键盘/AT）或静默期已过返回 false（不续期）。
   */
  shouldSwallow(detail: number, now: number): boolean {
    if (!(detail > 0) || this.windowMs <= 0 || now >= this.untilMs) return false;
    this.untilMs = now + this.windowMs;
    return true;
  }

  /** 已接受的选中/新局 mount 时清除闩（之后指针点击不再受影响） */
  clear(): void {
    this.windowMs = 0;
    this.untilMs = 0;
  }
}
