import type { GuanxingCardModel, GuanxingColumnModel, GuanxingModel } from '../client/view-model';
import type { TimerDisplay } from '../client/timers';

/**
 * 观星排序面板（由旧 main.ts 的 renderGuanxingPanel/gxMove/gxSend 迁出的独立 DOM 模块；phase46 C1）。
 * 只读 GuanxingModel（optionId/card DTO/纯文案），回调只传 side/index/dir 等纯值；
 * 保留旧选择器 `.gx-panel/#gxPanel/.gx-title/.gx-cols/.gx-col/.gx-card/.gx-actions/.gx-timer/.gx-footer/
 * #btnGxConfirm/#btnGxCancel`、按钮 id `gx-<side>-<cardId>-up|down|to-bottom|to-top` 与原生键盘可达。
 */

export interface GuanxingCallbacks {
  readonly onMove: (side: 'top' | 'bottom', index: number, dir: -1 | 1) => void;
  readonly onSend: (from: 'top' | 'bottom', index: number) => void;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
}

export class GuanxingPanel {
  readonly element: HTMLElement;
  private readonly timer: HTMLElement;

  constructor(private readonly stage: HTMLElement) {
    const panel = document.createElement('div');
    panel.className = 'gx-panel';
    panel.id = 'gxPanel';
    const timer = document.createElement('div');
    timer.className = 'overlay-timer gx-timer';
    timer.hidden = true;
    timer.dataset.timer = 'none';
    timer.setAttribute('role', 'timer');
    this.element = panel;
    this.timer = timer;
    this.attach();
  }

  /** 新局 table.mount 清空 #stage 后把同一个观星面板重新挂回牌桌舞台（旧 main 的 stage.append(gxPanel)） */
  attach(): void {
    this.stage.append(this.element);
  }

  /** 清面板内容并收起（重开/返回设置/断开时 app 调用） */
  reset(): void {
    this.element.classList.remove('open');
    this.element.textContent = '';
    this.element.append(this.timer);
    this.updateTimer(undefined);
  }

  /** 只更新面板内计时文案/属性，不重建按钮（200ms ticker 用） */
  updateTimer(display: TimerDisplay | undefined): void {
    const label = display?.countdownLabel ?? '';
    if (this.timer.textContent !== label) this.timer.textContent = label;
    this.timer.hidden = label === '';
    this.timer.dataset.timer = display?.mode === 'finite' ? 'finite' : label ? 'unlimited' : 'none';
  }

  close(): void {
    this.element.classList.remove('open');
  }

  render(model: GuanxingModel | undefined, callbacks: GuanxingCallbacks): void {
    if (!model) {
      this.close();
      return;
    }
    const panel = this.element;
    panel.classList.add('open');
    panel.textContent = '';
    const title = document.createElement('div');
    title.className = 'gx-title';
    title.textContent = model.title;

    const body = document.createElement('div');
    body.className = 'gx-cols';
    const column = (columnModel: GuanxingColumnModel): HTMLElement => {
      const side = columnModel.side;
      const col = document.createElement('div');
      col.className = 'gx-col';
      col.dataset.side = side;
      const head = document.createElement('div');
      head.className = 'gx-head';
      head.textContent = `${columnModel.heading}（${columnModel.count} 张）`;
      col.append(head);
      for (const card of columnModel.cards) col.append(this.cardRow(side, card, callbacks));
      if (!columnModel.cards.length) {
        const empty = document.createElement('div');
        empty.className = 'gx-empty';
        empty.textContent = '（无）';
        col.append(empty);
      }
      return col;
    };
    body.append(column(model.top), column(model.bottom));

    const footer = document.createElement('div');
    footer.className = 'gx-footer';
    const ok = document.createElement('button');
    ok.type = 'button';
    ok.id = 'btnGxConfirm';
    ok.className = 'gx-btn confirm';
    ok.textContent = model.confirmLabel;
    ok.addEventListener('click', () => callbacks.onConfirm());
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.id = 'btnGxCancel';
    cancel.className = 'gx-btn';
    cancel.textContent = model.cancelLabel;
    cancel.addEventListener('click', () => callbacks.onCancel());
    footer.append(ok, cancel);

    this.updateTimer(model.timer);
    panel.append(title, this.timer, body, footer);
  }

  private cardRow(side: 'top' | 'bottom', card: GuanxingCardModel, callbacks: GuanxingCallbacks): HTMLElement {
    const row = document.createElement('div');
    row.className = 'gx-card';
    row.dataset.card = String(card.card.id);
    row.dataset.side = side;
    const img = document.createElement('img');
    img.src = card.image;
    img.alt = card.label;
    const label = document.createElement('span');
    label.className = 'gx-name';
    label.textContent = card.label;
    const actions = document.createElement('span');
    actions.className = 'gx-actions';
    const make = (id: string, text: string, disabled: boolean, fn: () => void): HTMLButtonElement => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = id;
      btn.textContent = text;
      btn.disabled = disabled;
      btn.addEventListener('click', fn);
      return btn;
    };
    const cardId = card.card.id;
    actions.append(
      make(`gx-${side}-${cardId}-up`, '上移', !card.canUp, () => callbacks.onMove(side, card.index, -1)),
      make(`gx-${side}-${cardId}-down`, '下移', !card.canDown, () => callbacks.onMove(side, card.index, 1)),
      side === 'top'
        ? make(`gx-${side}-${cardId}-to-bottom`, card.transferLabel, false, () => callbacks.onSend('top', card.index))
        : make(`gx-${side}-${cardId}-to-top`, card.transferLabel, false, () => callbacks.onSend('bottom', card.index)),
    );
    row.append(img, label, actions);
    return row;
  }
}
