import type { TooltipModel } from '../client/info';

/**
 * 统一的 DOM 悬停信息卡。`position:fixed` + `pointer-events:none`：
 * 不参与布局、不拦截点击/选牌；牌桌上的信息跟随鼠标，选将候选卡的信息锚定在卡片旁
 * （鼠标在卡内移动时位置稳定不跳动），靠近视口边缘自动翻到另一侧并夹在视口内。
 *
 * 定位几何抽成纯函数（`placeNearPointer` / `placeAnchored`），node 测试可直接验边界。
 */

export interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export interface Size {
  readonly width: number;
  readonly height: number;
}

export interface Viewport {
  readonly width: number;
  readonly height: number;
}

export interface Placement {
  readonly left: number;
  readonly top: number;
}

export const TOOLTIP_MARGIN = 8;
export const TOOLTIP_GAP = 16;

const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(value, max));

/** 跟随鼠标（局内既有行为）：先放右下，放不下翻左上，最后夹进视口 */
export function placeNearPointer(x: number, y: number, size: Size, viewport: Viewport): Placement {
  let left = x + TOOLTIP_GAP;
  let top = y + TOOLTIP_GAP;
  if (left + size.width > viewport.width - TOOLTIP_MARGIN) left = x - size.width - TOOLTIP_GAP;
  if (top + size.height > viewport.height - TOOLTIP_MARGIN) top = y - size.height - TOOLTIP_GAP;
  left = clamp(left, TOOLTIP_MARGIN, Math.max(TOOLTIP_MARGIN, viewport.width - size.width - TOOLTIP_MARGIN));
  top = clamp(top, TOOLTIP_MARGIN, Math.max(TOOLTIP_MARGIN, viewport.height - size.height - TOOLTIP_MARGIN));
  return { left: Math.round(left), top: Math.round(top) };
}

/**
 * 锚定在卡片旁（选将候选）：优先卡片右侧、与卡片顶对齐；右侧放不下翻到左侧；
 * 左右都放不下（窄视口）退到卡片正上方居中再夹进视口；纵向夹在视口内。
 */
export function placeAnchored(anchor: Box, size: Size, viewport: Viewport): Placement {
  const maxLeft = Math.max(TOOLTIP_MARGIN, viewport.width - size.width - TOOLTIP_MARGIN);
  let left = anchor.right + TOOLTIP_GAP;
  if (left > maxLeft) {
    const onLeft = anchor.left - size.width - TOOLTIP_GAP;
    left = onLeft >= TOOLTIP_MARGIN ? onLeft : anchor.left + (anchor.right - anchor.left - size.width) / 2;
  }
  left = clamp(left, TOOLTIP_MARGIN, maxLeft);
  const maxTop = Math.max(TOOLTIP_MARGIN, viewport.height - size.height - TOOLTIP_MARGIN);
  // 纵向与卡片顶对齐；卡片在下半屏时上移，但不超出视口
  const top = clamp(anchor.top, TOOLTIP_MARGIN, maxTop);
  return { left: Math.round(left), top: Math.round(top) };
}

export class InfoTooltip {
  private readonly root: HTMLElement;
  private current: TooltipModel | null = null;

  /**
   * phase41 布局边界：信息卡挂在**牌桌舞台**内（不再 append 到 body），`position:absolute`
   * 相对舞台定位并夹在舞台矩形内——永远不会越过牌桌边界压到右侧独立日志栏上。
   */
  constructor(private readonly host: HTMLElement) {
    this.root = document.createElement('div');
    this.root.id = 'uiTooltip';
    this.root.className = 'ui-tooltip';
    this.root.setAttribute('role', 'tooltip');
    this.root.hidden = true;
    this.host.append(this.root);
  }

  /** 舞台在视口里的矩形：既是相对定位原点，也是夹取边界 */
  private hostBox(): { rect: DOMRect; viewport: Viewport } {
    const rect = this.host.getBoundingClientRect();
    return { rect, viewport: { width: rect.width, height: rect.height } };
  }

  private paint(model: TooltipModel): void {
    if (model === this.current) return;
    this.current = model;
    this.root.textContent = '';
    const kind = document.createElement('div');
    kind.className = 'tt-kind';
    kind.textContent = model.kind;
    const title = document.createElement('div');
    title.className = 'tt-title';
    title.textContent = model.title;
    this.root.append(kind, title);
    if (model.subtitle) {
      const sub = document.createElement('div');
      sub.className = 'tt-sub';
      sub.textContent = model.subtitle;
      this.root.append(sub);
    }
    for (const section of model.sections) {
      if (section.heading) {
        const heading = document.createElement('div');
        heading.className = 'tt-heading';
        heading.textContent = section.heading;
        this.root.append(heading);
      }
      if (section.text) {
        const body = document.createElement('div');
        body.className = 'tt-body';
        body.textContent = section.text;
        this.root.append(body);
      }
    }
  }

  show(model: TooltipModel, x: number, y: number): void {
    this.paint(model);
    this.root.hidden = false;
    this.move(x, y);
  }

  /** 锚定到元素矩形（选将候选卡，视口坐标）：同一模型重复调用不重建内容、位置不变 */
  showAnchored(model: TooltipModel, anchor: Box): void {
    this.paint(model);
    this.root.hidden = false;
    const { rect: host, viewport } = this.hostBox();
    const local: Box = {
      left: anchor.left - host.left,
      top: anchor.top - host.top,
      right: anchor.right - host.left,
      bottom: anchor.bottom - host.top,
    };
    const size = this.root.getBoundingClientRect();
    const placed = placeAnchored(local, size, viewport);
    this.root.style.left = `${placed.left}px`;
    this.root.style.top = `${placed.top}px`;
  }

  /** x/y 是视口坐标（MouseEvent.clientX/Y）；换算成相对牌桌舞台的坐标后夹在舞台内 */
  move(x: number, y: number): void {
    if (this.root.hidden) return;
    const { rect: host, viewport } = this.hostBox();
    const size = this.root.getBoundingClientRect();
    const placed = placeNearPointer(x - host.left, y - host.top, size, viewport);
    this.root.style.left = `${placed.left}px`;
    this.root.style.top = `${placed.top}px`;
  }

  hide(): void {
    this.current = null;
    this.root.hidden = true;
  }
}
