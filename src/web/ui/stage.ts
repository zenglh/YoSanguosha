/**
 * 全视口响应式牌桌的界面单位。
 *
 * 旧方案是固定 1280×785 画布再整体 `transform:scale`（见决策档 20261013 的修订说明）；
 * 大屏下等比放大会把整页元素撑得过大并留下左右黑边，所以现在：
 *   - `.stage` 直接铺满视口，不再有 transform；
 *   - 几何尺寸按 `--ui` 缩放（CSS `calc(Npx * var(--ui))`），字号另有 clamp 上下限；
 *   - `--ui` 由这里按视口算出并写到根元素，窗口 resize 时更新。
 */

export const DESIGN_WIDTH = 1280;
export const DESIGN_HEIGHT = 785;

/** 界面单位：1366×768 附近约 0.86，1920×1080 约 1.14，2K/2880 约 1.52–1.55，4K 封顶 1.6 */
const UI_MIN = 0.86;
const UI_MAX = 1.6;

let unit = 1;

/** 当前界面单位（供自检把屏幕像素换回基准像素） */
export const fitScale = (): number => unit;

export function fitStage(_stage: HTMLElement): void {
  const width = window.innerWidth;
  const height = window.innerHeight;
  const next = Math.min(UI_MAX, Math.max(UI_MIN, Math.min(width / 1680, height / 945)));
  unit = next;
  document.documentElement.style.setProperty('--ui', String(next));
}

export function watchStage(stage: HTMLElement): void {
  const apply = (): void => fitStage(stage);
  window.addEventListener('resize', apply);
  apply();
}
