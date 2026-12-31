/**
 * phase49 M2 · 对手坐席纯布局。生产 Table.mount 只读结果决定分行/密度；
 * 无 DOM/窗口/计时/随机，Node 可直接穷举 1/4/5/6/7 对手与多视口。
 */
import type { PlayerView } from '../../protocol';

export type TableSeat = Pick<PlayerView, 'seat' | 'name'>;

export type SeatDensity = 'roomy' | 'compact' | 'dense';

export interface SeatLayout {
  /** 每行人数；按顺序铺满。0 对手为空数组。 */
  readonly rows: readonly number[];
  readonly columns: number;
  readonly density: SeatDensity;
  /** 卡面最大预约宽度（不含纸托 2×6px 与信息栏）；CSS 可继续 flex 收缩。 */
  readonly cardWidth: number;
  readonly gap: number;
  readonly paddingX: number;
}

export function layoutSeatColumns(opponentCount: number, stageWidth: number): SeatLayout {
  const count = Math.max(0, Math.min(7, Number.isFinite(opponentCount) ? Math.trunc(opponentCount) : 0));
  const width = Number.isFinite(stageWidth) && stageWidth > 0 ? stageWidth : 0;
  if (count === 0) return { rows: [], columns: 0, density: width >= 1240 ? 'roomy' : width >= 720 ? 'compact' : 'dense', cardWidth: 0, gap: 0, paddingX: 0 };
  const density: SeatDensity = width >= 1240 ? 'roomy' : width >= 720 ? 'compact' : 'dense';
  let rows: number[];
  if (count <= 4) rows = [count];
  else if (count === 5) rows = width >= 1550 ? [5] : [3, 2];
  else if (count === 6) rows = width >= 1500 ? [6] : [3, 3];
  else rows = width >= 1700 ? [7] : [4, 3];
  const columns = Math.max(...rows);
  const paddingX = density === 'roomy' ? 20 : density === 'compact' ? 14 : 8;
  const gap = density === 'roomy' ? (columns >= 5 ? 16 : 20) : density === 'compact' ? (columns >= 5 ? 10 : 12) : (columns >= 4 ? 6 : 8);
  const usable = width - paddingX * 2 - gap * Math.max(0, columns - 1);
  const cardWidth = Math.max(1, Math.min(214, Math.floor(usable / columns)));
  return { rows, columns, density, cardWidth, gap, paddingX };
}

/**
 * phase49 M3b · 提示条换行数（纯函数）：.text 内联包围盒高度 / 行高，四舍五入至少 1 行。
 * 非浏览器布局环境（高度或行高非正/NaN）回退 1；只作 CSS 栈位（--m3-lines）排版标记，不参与业务逻辑。
 */
export function bannerLineCount(textHeight: number, lineHeight: number): number {
  if (!Number.isFinite(textHeight) || !Number.isFinite(lineHeight) || textHeight <= 0 || lineHeight <= 0) return 1;
  return Math.max(1, Math.round(textHeight / lineHeight));
}
