import { cardFaceMark } from '../../shared/names';
import type { CentralPickModel } from '../client/pick';

/**
 * phase49 M3 · 中央选牌 / 五谷明牌舞台组件（`#centralPick`）。
 *
 * 只读 ViewModel 的 `CentralPickModel`：一行题注 + 原版牌行 + 唯一确认。不自判规则、不发协议、
 * 不解析隐藏手牌；点选只回调 onPick(key)，确认只回调 onConfirm()，右键/Esc/空白回调 onClear()。
 * 节点按卡键复用：选中/等待/已选只改类与 ARIA，不重建按钮，保住 Tab 焦点与悬停。
 * 五谷模式保留 `#graceZone` / `#graceTitle` / `#graceRow` 兼容 hook（根仍为 `#centralPick`）。
 */

export interface CentralPickCallbacks {
  /** 点选/切换/再点取消一张牌；参数为本机视觉选中键（card: optionId 或 hidden-hand:<k>；grace: optionId） */
  onPick(key: string): void;
  /** 唯一确认按钮（仅可用且未提交时回调；控制器另有提交锁） */
  onConfirm(): void;
  /** Esc / 右键 / 点击空白：只清本机高亮，零协议帧 */
  onClear(): void;
}

function create(tag: string, className: string): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  return node;
}

export class CentralPick {
  private readonly root: HTMLElement;
  private readonly inner: HTMLElement;
  private readonly titleNode: HTMLElement;
  private readonly sepNode: HTMLElement;
  private readonly whatNode: HTMLElement;
  private readonly timerNode: HTMLElement;
  private readonly row: HTMLElement;
  private readonly confirm: HTMLButtonElement;
  private signature = '';

  constructor(stage: HTMLElement, private readonly callbacks: CentralPickCallbacks) {
    const root = document.createElement('section');
    root.id = 'centralPick';
    root.className = 'central-pick';
    root.hidden = true;
    root.setAttribute('role', 'region');
    root.setAttribute('aria-label', '中央选牌');
    this.root = root;

    const inner = create('div', 'cp-inner');
    this.inner = inner;

    const caption = create('div', 'cp-caption');
    // 题注只在询问/阶段变换时更新；倒计时节点单列在外，不进 aria-live，避免 ticker 刷屏。
    const head = create('span', 'cp-head');
    head.setAttribute('aria-live', 'polite');
    this.titleNode = create('span', 'cp-title');
    this.sepNode = create('span', 'cp-sep');
    this.sepNode.textContent = '·';
    this.sepNode.setAttribute('aria-hidden', 'true');
    this.whatNode = create('span', 'cp-what');
    head.append(this.titleNode, this.sepNode, this.whatNode);
    this.timerNode = create('span', 'cp-timer');
    this.timerNode.setAttribute('role', 'timer');
    this.timerNode.hidden = true;
    caption.append(head, this.timerNode);

    const row = create('div', 'cp-row');
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', '可选择的牌');
    this.row = row;

    const actions = create('div', 'cp-actions');
    const confirm = document.createElement('button');
    confirm.type = 'button';
    confirm.id = 'btnPickConfirm';
    confirm.className = 'btn-cinnabar cp-confirm';
    confirm.textContent = '确认';
    confirm.disabled = true;
    confirm.addEventListener('click', () => {
      if (confirm.disabled) return;
      this.callbacks.onConfirm();
    });
    this.confirm = confirm;
    actions.append(confirm);

    inner.append(caption, row, actions);
    root.append(inner);
    // 右键任意处 / 点击非按钮空白：只清本机高亮（不提交、不发答案）。
    root.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      this.callbacks.onClear();
    });
    root.addEventListener('click', (event) => {
      const target = event.target as Element | null;
      if (target && target.closest('button')) return;
      this.callbacks.onClear();
    });
    stage.append(root);
  }

  /** 渲染或隐藏；同一询问内只在选项集合变化时重建按钮，其余原地更新。 */
  render(model: CentralPickModel | undefined): void {
    if (!model) {
      this.hide();
      return;
    }
    const root = this.root;
    root.hidden = false;
    root.classList.add('open');
    root.classList.toggle('grace-mode', model.scene === 'grace');
    root.dataset.scene = model.scene;
    root.dataset.reason = model.reason;
    root.dataset.phase = model.phase;
    root.setAttribute('aria-label', `中央选牌：${model.ariaLabel}`);
    // 五谷沿用 phase42 的稳定 hook；非五谷用普通 id。
    this.inner.id = model.scene === 'grace' ? 'graceZone' : 'centralPickBody';
    this.inner.dataset.scene = model.scene;
    this.titleNode.id = model.scene === 'grace' ? 'graceTitle' : 'centralPickTitle';
    this.row.id = model.scene === 'grace' ? 'graceRow' : 'centralPickRow';

    const signature = `${model.scene}|${model.requestId ?? ''}|${model.options
      .map((option) => {
        const face = option.face;
        if (face.kind === 'hidden-hand') return `h:${face.key}:${face.backing}`;
        if (face.kind === 'taken') return `t:${face.cardId}:${face.objectName}:${face.takenByName}`;
        return `c:${face.key}:${face.objectName}:${face.image}`;
      })
      .join('|')}`;
    if (signature !== this.signature) {
      this.buildRow(model);
      this.signature = signature;
    }
    this.paint(model);
  }

  /** ticker 轻更新：只改题注计时与确认可用态，不重建牌行、不动焦点。 */
  syncTimer(model: CentralPickModel | undefined): void {
    if (!model || this.root.hidden) return;
    this.paintTimer(model);
    this.paintConfirm(model);
  }

  hide(): void {
    if (this.root.hidden && this.signature === '') return;
    this.root.hidden = true;
    this.root.classList.remove('open', 'grace-mode');
    delete this.root.dataset.scene;
    delete this.root.dataset.reason;
    delete this.root.dataset.phase;
    this.signature = '';
    this.row.textContent = '';
    this.timerNode.hidden = true;
    this.timerNode.textContent = '';
    this.timerNode.dataset.timer = 'none';
    this.confirm.disabled = true;
  }

  private buildRow(model: CentralPickModel): void {
    this.row.textContent = '';
    model.options.forEach((option, index) => {
      const face = option.face;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cp-card';
      btn.dataset.index = String(index);
      btn.dataset.key = face.key;
      btn.dataset.face = face.kind;
      if (model.scene === 'grace') btn.classList.add('cp-grace-card');
      if (face.kind === 'hidden-hand') btn.classList.add('cp-back');
      if (face.kind !== 'hidden-hand') btn.dataset.card = String(face.cardId);

      const art = create('span', 'cp-art');
      const img = document.createElement('img');
      img.className = 'cp-face';
      img.src = face.kind === 'hidden-hand' ? face.backing : face.image;
      img.alt = '';
      img.draggable = false;
      art.append(img);
      if (model.scene === 'grace') {
        const veil = create('span', 'cp-veil');
        veil.setAttribute('aria-hidden', 'true');
        const taken = create('span', 'cp-taken');
        taken.hidden = true;
        art.append(veil, taken);
      }
      btn.append(art);
      if (model.scene === 'grace' && face.kind !== 'hidden-hand') {
        const mark = cardFaceMark({ id: face.cardId, suit: face.suit, number: face.number });
        if (mark) {
          const suit = create('span', `cp-suit tone-${mark.tone}`);
          suit.dataset.tone = mark.tone;
          suit.setAttribute('aria-hidden', 'true');
          for (const [cls, text] of [['cp-sym', mark.symbol], ['cp-sname', mark.suitName], ['cp-rank', mark.rank]] as const) {
            const part = create('span', cls);
            part.textContent = text;
            suit.append(part);
          }
          btn.append(suit);
        }
      }
      btn.addEventListener('click', () => {
        if (btn.disabled) return;
        if (this.currentKey(index) === undefined) return;
        this.callbacks.onPick(this.currentKey(index)!);
      });
      this.row.append(btn);
    });
  }

  private latest?: CentralPickModel;
  private currentKey(index: number): string | undefined {
    const option = this.latest?.options[index];
    if (!option || option.face.kind === 'taken') return undefined;
    return option.face.key;
  }

  private paint(model: CentralPickModel): void {
    this.latest = model;
    this.titleNode.textContent = model.title;
    this.whatNode.textContent = model.caption;
    this.sepNode.hidden = model.caption === '';
    this.row.setAttribute('aria-label', model.scene === 'grace' ? '五谷丰登亮出的牌' : '可选择的牌');
    this.paintTimer(model);
    this.paintConfirm(model);
    const buttons = [...this.row.querySelectorAll<HTMLButtonElement>('button.cp-card')];
    buttons.forEach((btn, index) => {
      const option = model.options[index];
      if (!option) return;
      const face = option.face;
      const taken = face.kind === 'taken';
      btn.disabled = option.disabled;
      btn.classList.toggle('is-selectable', option.selectable);
      btn.classList.toggle('is-selected', option.selected);
      btn.classList.toggle('is-taken', taken);
      btn.classList.toggle('is-waiting', !option.selectable && !taken);
      btn.setAttribute('aria-pressed', String(option.selected));
      btn.setAttribute('aria-label', option.ariaLabel);
      btn.title = option.label;
      if (taken) {
        btn.dataset.takenBy = String(face.takenByName);
        const label = btn.querySelector<HTMLElement>('.cp-taken');
        if (label) {
          label.hidden = false;
          label.textContent = `${face.takenByName}·已选`;
        }
      } else {
        delete btn.dataset.takenBy;
      }
    });
  }

  private paintTimer(model: CentralPickModel): void {
    const label = model.timerLabel;
    if (!label) {
      this.timerNode.hidden = true;
      this.timerNode.textContent = '';
      this.timerNode.dataset.timer = 'none';
      return;
    }
    this.timerNode.hidden = false;
    this.timerNode.textContent = label;
    this.timerNode.dataset.timer = model.timerMode === 'unlimited' ? 'unlimited' : 'finite';
  }

  private paintConfirm(model: CentralPickModel): void {
    this.confirm.textContent = model.confirmLabel;
    this.confirm.disabled = !model.confirmEnabled;
    this.confirm.setAttribute('aria-disabled', String(!model.confirmEnabled));
    this.confirm.setAttribute('aria-busy', String(model.submitting));
    this.confirm.dataset.submitting = String(model.submitting);
  }
}
