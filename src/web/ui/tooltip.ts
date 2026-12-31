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
/** phase49 M1：选将纸签与悬停牌顶的留白；也是翻到下方/侧边的间距。 */
export const TOOLTIP_ABOVE_GAP = 20;

export type AbovePlacement = Placement & { readonly placement: 'above' | 'below' | 'right' | 'left' };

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

/**
 * phase49 M1：选将纸签默认浮在牌正上方居中，与牌顶留 TOOLTIP_ABOVE_GAP。
 * 上方空间不足则优先翻到正下方；仍不足时试右侧、左侧；全放不下回退夹在视口内。
 * 返回的 placement 供 CSS 把指向三角翻到正确一边。纯函数，node 可穷举边界。
 */
export function placeAboveAnchor(anchor: Box, size: Size, viewport: Viewport): AbovePlacement {
  const maxLeft = Math.max(TOOLTIP_MARGIN, viewport.width - size.width - TOOLTIP_MARGIN);
  const maxTop = Math.max(TOOLTIP_MARGIN, viewport.height - size.height - TOOLTIP_MARGIN);
  const centeredLeft = clamp(anchor.left + (anchor.right - anchor.left - size.width) / 2, TOOLTIP_MARGIN, maxLeft);
  const above = anchor.top - TOOLTIP_ABOVE_GAP - size.height;
  if (above >= TOOLTIP_MARGIN) {
    return { left: Math.round(centeredLeft), top: Math.round(clamp(above, TOOLTIP_MARGIN, maxTop)), placement: 'above' };
  }
  const below = anchor.bottom + TOOLTIP_ABOVE_GAP;
  if (below + size.height <= viewport.height - TOOLTIP_MARGIN) {
    return { left: Math.round(centeredLeft), top: Math.round(below), placement: 'below' };
  }
  const centeredTop = clamp(anchor.top + (anchor.bottom - anchor.top - size.height) / 2, TOOLTIP_MARGIN, maxTop);
  const right = anchor.right + TOOLTIP_ABOVE_GAP;
  if (right + size.width <= viewport.width - TOOLTIP_MARGIN) {
    return { left: Math.round(right), top: Math.round(centeredTop), placement: 'right' };
  }
  const left = anchor.left - TOOLTIP_ABOVE_GAP - size.width;
  if (left >= TOOLTIP_MARGIN) {
    return { left: Math.round(left), top: Math.round(centeredTop), placement: 'left' };
  }
  return { left: Math.round(centeredLeft), top: Math.round(clamp(above, TOOLTIP_MARGIN, maxTop)), placement: 'above' };
}

export class InfoTooltip {
  private readonly root: HTMLElement;
  /** 纸签指针三角是 root 的兄弟（root 需要 overflow-y:auto 防大字体/极小窗裁正文，伪元素会被滚动容器裁掉）。 */
  private readonly arrow: HTMLElement;
  private current: TooltipModel | null = null;
  /** 当前由 aria-describedby 关联到纸签的候选（仅选将悬停/聚焦时存在；隐藏即清） */
  private described: HTMLElement | null = null;

  private setDescribed(node: HTMLElement | null): void {
    if (this.described === node) return;
    if (this.described && this.described.getAttribute('aria-describedby') === 'uiTooltip') this.described.removeAttribute('aria-describedby');
    this.described = node;
    if (node) node.setAttribute('aria-describedby', 'uiTooltip');
  }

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
    this.arrow = document.createElement('div');
    this.arrow.className = 'ui-tooltip-arrow';
    this.arrow.setAttribute('aria-hidden', 'true');
    this.arrow.hidden = true;
    this.host.append(this.root, this.arrow);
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
    this.setDescribed(null);
    this.arrow.hidden = true;
    this.root.hidden = false;
    delete this.root.dataset.variant;
    delete this.root.dataset.placement;
    this.move(x, y);
  }

  /** 锚定到元素矩形（选将候选卡，视口坐标）：同一模型重复调用不重建内容、位置不变 */
  showAnchored(model: TooltipModel, anchor: Box): void {
    this.paint(model);
    this.setDescribed(null);
    this.arrow.hidden = true;
    this.root.hidden = false;
    delete this.root.dataset.variant;
    delete this.root.dataset.placement;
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

  /** phase49 M1：选将纸签锚在整张原版武将牌正上方；带 variant 给纸面专属排版。 */
  showAboveAnchor(model: TooltipModel, anchor: Box, describedBy?: HTMLElement): void {
    this.paint(model);
    this.setDescribed(describedBy ?? null);
    this.root.hidden = false;
    this.root.dataset.variant = 'general-lineup';
    const { rect: host, viewport } = this.hostBox();
    const local: Box = {
      left: anchor.left - host.left,
      top: anchor.top - host.top,
      right: anchor.right - host.left,
      bottom: anchor.bottom - host.top,
    };
    const size = this.root.getBoundingClientRect();
    const placed = placeAboveAnchor(local, size, viewport);
    this.root.dataset.placement = placed.placement;
    this.root.style.left = `${placed.left}px`;
    this.root.style.top = `${placed.top}px`;
    const anchorCenter = (local.left + local.right) / 2;
    const arrow = Math.max(18, Math.min(size.width - 18, anchorCenter - placed.left));
    this.root.style.setProperty('--tip-arrow-left', `${Math.round(arrow)}px`);
    const anchorMiddle = (local.top + local.bottom) / 2;
    const arrowY = Math.max(18, Math.min(size.height - 18, anchorMiddle - placed.top));
    this.root.style.setProperty('--tip-arrow-top', `${Math.round(arrowY)}px`);
    // 13×13 方块旋转 45° 成菱形（半对角约 9.19px）；中心压进纸边 3.5px，只露出约 5.7px 的小尖。
    const half = 6.5;
    let ax: number;
    let ay: number;
    if (placed.placement === 'above') { ax = placed.left + arrow - half; ay = placed.top + size.height - 10; }
    else if (placed.placement === 'below') { ax = placed.left + arrow - half; ay = placed.top - 3; }
    else if (placed.placement === 'left') { ax = placed.left + size.width - 10; ay = placed.top + arrowY - half; }
    else { ax = placed.left - 3; ay = placed.top + arrowY - half; }
    this.arrow.dataset.placement = placed.placement;
    this.arrow.style.left = `${Math.round(ax * 100) / 100}px`;
    this.arrow.style.top = `${Math.round(ay * 100) / 100}px`;
    this.arrow.hidden = false;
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
    this.setDescribed(null);
    this.root.hidden = true;
    this.arrow.hidden = true;
    delete this.arrow.dataset.placement;
    delete this.root.dataset.variant;
    delete this.root.dataset.placement;
  }
}
