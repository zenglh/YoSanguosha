import type { EquipSlotKey, LogEntry, PlayerView } from '../../protocol';
import { equipmentTooltip, generalTooltip, judgmentTooltip } from '../client/info';
import type { TooltipModel } from '../client/info';
import { InfoTooltip } from './tooltip';
import { judgeTapAttrs, skillButtonTooltip } from '../client/skills';
import { cardFaceMark, cardLabel, roleLabel } from '../../shared/names';
import { describeUse } from '../client/playback';
import { DEFAULT_SETUP, MODE_CHOICES, SETUP_DISPLAY, SETUP_NOTE, TIMER_CHOICES, parseModePreset, parseTimerPreset } from '../client/setup';
import type { GameSetup } from '../client/setup';
import { fitScale } from './stage';
import { handHeaderText } from '../client/view-model';
import { PointerLatch } from '../client/pointer-latch';
import { describeHp } from '../client/hp-hud';
import { bannerLineCount, layoutTableStage } from '../client/table-layout';
import type { TableStageLayout } from '../client/table-layout';
import { CARD_BACK_SRC, CARD_FACE_SRC, EQUIP_FALLBACK_SRC, GENERAL_ART_SRC, cardFaceSrc, equipFaceSrc } from './card-art';
import type { Pace } from '../client/pace';
import type { BannerView, ChooserIdentityModel, ChooserModel, RevealModel, TableView } from '../client/view-model';
import type { SkillDecisionDockView } from '../client/decision-dock';
import type { CentralPickModel } from '../client/pick';
import { CentralPick } from './central-pick';

export type {
  BannerView,
  ChooserOptionModel as ChooserOption,
  EquipSlotState,
  HandView,
  TableView,
  ViewAsIntentButton,
} from '../client/view-model';
export type { EffectView, PlayedView } from '../client/playback';

/**
 * 牌桌渲染层（phase46 C1：旧 `src/web/table.ts` 的纯 ViewModel 版，位于 `src/web/ui/table.ts`）。
 *
 * 与旧层同一套 DOM 骨架/id/class/aria/交互：**骨架只建一次，之后原地改**（`design.md` D5）。
 * 只读 `TableView`（CardView/PlayerView/播放反馈/目录纯值）；不 import engine/ai/server，
 * 不持 Player/Card/Room 活对象；所有回调只传 cardId/seat/skill/intent 等纯值。
 */

const EQUIP_SLOTS: readonly EquipSlotKey[] = ['weapon', 'armor', 'offensiveHorse', 'defensiveHorse'];

export interface TableCallbacks {
  /** 左键点真实手牌（手牌节点或装备槽上的实体牌） */
  onCard(cardId: number): void;
  /** 右键点在已选中的手牌上（是否真的确认由交互层纯函数守卫判定） */
  onCardConfirm(cardId: number): void;
  /** 点自己装备区的武器/装备（丈八蛇矛入口或原位选牌） */
  onEquipClick(cardId: number, objectName: string): void;
  onTile(seat: number): void;
  onConfirm(): void;
  onCancel(): void;
  onCopyLog(): void;
  onExportLog(): void;
  onSkill(skill: string): void;
  onPace(): void;
  onRestart(): void;
  onChangeSetup(): void;
  /** phase49 M3：中央选牌/五谷点选一张牌（只改本机草稿，零协议帧） */
  onPick(key: string): void;
  /** 中央选牌/五谷唯一确认按钮 */
  onPickConfirm(): void;
  /** Esc/右键/空白：清本机高亮 */
  onPickClear(): void;
  /** 同源多意图分支（连环 使用/重铸） */
  onViewAsIntent(intent: 'use' | 'recast'): void;
  /** phase48：点击/键盘激活未公开对手座位的本地身份徽章，循环本地猜测标记（仅本地 UI，不发协议） */
  onIdentityMark(seat: number): void;
}

interface ChooserItem {
  readonly label: string;
  readonly sub?: string;
  readonly image?: string;
  readonly info?: TooltipModel;
  readonly value?: string;
}

const CARD_FACE = CARD_FACE_SRC;

export class Table {
  private readonly tiles = new Map<number, HTMLElement>();
  private tooltip: InfoTooltip | null = null;
  /** data-info 键 → 当前帧的悬停信息模型 */
  private readonly infoModels = new Map<string, TooltipModel>();
  private hand!: HTMLElement;
  private handHeader!: HTMLElement;
  private infobar!: HTMLElement;
  private selfCard!: HTMLElement;
  private skillDock!: HTMLElement;
  private phaseIcon!: HTMLImageElement;
  private played!: HTMLElement;
  private subtitle!: HTMLElement;
  private stageTitle!: HTMLElement;
  private judgeBox!: HTMLElement;
  private banner!: HTMLElement;
  private bannerText!: HTMLElement;
  private bannerTimer!: HTMLElement;
  private bannerBar!: HTMLElement;
  /** phase52：技能决策签（全部 invoke-skill：短句紧凑签 / 长说明响应式纸签；纯展示、不抢焦点、不拦点击） */
  private decisionDock!: HTMLElement;
  private dockLead!: HTMLElement;
  private dockSkill!: HTMLElement;
  private dockBody!: HTMLElement;
  private dockTimer!: HTMLElement;
  /** 决策签当前展示的 variant|requestId|引导句|技能名|权威全文；变了才改文字，计时 tick 只刷时限小签 */
  private dockKey = '';
  private arrowLayer!: SVGSVGElement;
  /** 上次渲染用的出牌序号：变了才重建牌节点（无关通知不该让动画重播） */
  private playedSeq = -1;
  /** 上一次的提示条文案：只有换了一条询问才重播倒计时 */
  private bannerKey = '';
  /** 人类坐哪个座位——自己的锚点是看板而不是座位方块 */
  private humanSeat = -1;
  /** 中央区：网格里牌堆与「当前动作区」并排；判定展示与出牌展示互斥 */
  private center!: HTMLElement;
  private confirmButton!: HTMLButtonElement;
  private cancelButton!: HTMLButtonElement;
  private logBox!: HTMLElement;
  private selfbar!: HTMLElement;
  private chooser!: HTMLElement;
  private chooserIdentity!: HTMLElement;
  private chooserTitle!: HTMLElement;
  /** phase44：全屏选择面板也显示当前人类操作的时限（选将/技能选项等原本走 HumanAgent 30 秒超时） */
  private chooserTimer!: HTMLElement;
  private chooserRow!: HTMLElement;
  /** phase49 M1：极简点将唯一确认钮；仅 general-lineup 显示，其它面板/终局/断线仍走旧结构。 */
  private chooserConfirm!: HTMLButtonElement;
  private onChooserConfirm: (() => void) | null = null;
  /** 极简点将已建的候选签名：同一 requestId 下只原地改选中/锁，不重建节点以保焦点。 */
  private lineupSignature = '';
  private paceButton!: HTMLButtonElement;
  private chooserBody!: HTMLElement;
  private restartRow!: HTMLElement;
  private restartButton!: HTMLButtonElement;
  /** phase44：终局次级入口「更改设置」（不抢主按钮「重新开始」） */
  private changeSetupButton!: HTMLButtonElement;
  /** phase49 M3：中央选牌 / 五谷明牌舞台（每次 mount 新建；只在对应模型存在时显示） */
  private centralPick!: CentralPick;
  /**
   * 重开后的指针短闩（单调时钟 performance.now() 滑动静默期）：只吞真实指针产生的候选点击
   * （click.detail > 0），每吞一次续期；键盘 Enter/Space 的原生 click（detail === 0）立即放行。
   * 新局 mount 时清除归零，已接受的选中也会清除。
   */
  private readonly pointerLatch = new PointerLatch();
  /** 舞台上的委托监听只挂一次（重开新局复用同一 Table 与 #stage，不能叠加监听器） */
  private infoBound = false;
  private onPick: ((value: string) => void) | null = null;
  /** 已出现过的出牌序号：重绘时只有新序号才播放入场动画（phase38） */
  private knownSeqs = new Set<number>();

  private readonly now: () => number;
  private prefillSeed: number | undefined;
  private noticeNode: HTMLElement | undefined;
  /** phase50：实时牌桌比例（CSS 变量写在本局 .table 上；ResizeObserver 只更新数值，不重建 DOM）。 */
  private table: HTMLElement | null = null;
  private foeRowTop: HTMLElement | null = null;
  private opponentCount = 0;
  /** 环周落点按 orderFrom 对手顺序；只作呈现坐标映射，不参与座次/行动顺序。 */
  private opponentSeats: number[] = [];

  constructor(
    private readonly stage: HTMLElement,
    private readonly callbacks: TableCallbacks,
    options?: { readonly now?: () => number },
  ) {
    this.now = options?.now ?? (() => performance.now());
    if (typeof ResizeObserver !== 'undefined') {
      // 观察 #stage 尺寸；showSetup/终局清空 DOM 时 table 已断开连接，apply 直接跳过。
      new ResizeObserver(() => {
        if (!this.table || !this.table.isConnected || this.humanSeat < 0) return;
        this.applyStageLayout(layoutTableStage(this.opponentCount, this.stage.clientWidth, this.stage.clientHeight));
      }).observe(this.stage);
    }
  }

  /**
   * 按座位建骨架。首局调用建表；phase41 重开新局时在同一 `#stage` 上整套重建：
   * 清掉旧局的座位映射、出牌序号、提示条键、选择面板回调与终局揭晓态，
   * 悬停信息卡只建一次（`#uiTooltip` 不重复追加），委托监听也只挂一次。
   */
  mount(players: readonly PlayerView[], humanSeat: number): void {
    const stage = this.stage;
    this.tooltip?.hide();
    this.infoModels.clear();
    this.tiles.clear();
    this.onPick = null;
    this.onChooserConfirm = null;
    this.lineupSignature = '';
    this.stage.parentElement?.classList.remove('setup-active');
    this.stage.parentElement?.classList.remove('setup-connecting');
    this.stage.parentElement?.classList.add('table-live');
    this.playedSeq = -1;
    this.bannerKey = '';
    this.dockKey = '';
    this.knownSeqs = new Set();
    stage.classList.remove('revealing');
    stage.textContent = '';
    this.humanSeat = humanSeat;
    this.noticeNode = undefined;

    // 牌桌舞台 #stage 是独立于日志栏的游戏本体区域：表盘/箭头/选择遮罩/悬停卡都只在这里
    const table = el('div', 'table');
    this.table = table;
    const rowTop = el('div', 'row-top');
    this.foeRowTop = rowTop;
    const band = el('div', 'band');
    const sideLeft = el('div', 'side');
    const sideRight = el('div', 'side');
    const center = el('div', 'center');
    this.center = center;

    const piles = el('div', 'piles');
    piles.append(pile('牌堆', 'back', 'draw'), pile('弃牌', 'back', 'discard'));
    this.subtitle = el('div', 'subtitle');
    this.stageTitle = el('div', 'stage-title');
    this.judgeBox = el('div', 'judgebox');
    this.played = el('div', 'playzone');
    center.append(this.stageTitle, this.subtitle, piles, this.judgeBox, this.played);
    // phase49 M3：五谷明牌区不再是独立旧暗面板，统一由 #centralPick（tail 挂到 stage）复用中央视觉。
    band.append(sideLeft, center, sideRight);
    // 等待/响应提示条：放在牌桌与看板之间，靠近玩家视线落点
    this.banner = el('div', 'banner');
    this.bannerText = el('div', 'text');
    // phase44：时限文案独立于正文（不改变旧 .text 断言；每秒只更新这里与进度条）
    this.bannerTimer = el('div', 'timer');
    this.bannerTimer.hidden = true;
    this.bannerTimer.dataset.timer = 'none';
    this.bannerTimer.setAttribute('role', 'timer');
    this.bannerBar = el('div', 'bar');
    this.banner.append(this.bannerText, this.bannerTimer, this.bannerBar);
    table.append(rowTop, band, this.banner);

    this.infobar = el('div', 'infobar');
    const selfbar = el('div', 'selfbar');
    this.selfbar = selfbar;
    this.selfCard = el('div', 'gcard general-frame');
    const selfImg = document.createElement('img');
    selfImg.className = 'real-general';
    selfImg.alt = '';
    selfImg.draggable = false;
    selfImg.hidden = true;
    this.selfCard.append(selfImg, createHpMeter());
    // 人类自己的看板也能作为目标（1v1【借刀杀人】的第二个合法目标就是使用者自己）：
    // 与对手座位走同一个回调，是否真的可点由 view.seats 里的 selectable/targeted 决定。
    const selfSeat = humanSeat;
    this.selfCard.addEventListener('click', () => this.callbacks.onTile(selfSeat));
    this.skillDock = el('div', 'skilldock');
    this.skillDock.id = 'skillDock';
    this.skillDock.setAttribute('aria-label', '武将技能');
    const handcol = el('div', 'handcol');
    this.handHeader = el('div', 'handhdr');
    this.hand = el('div', 'hand');
    handcol.append(this.handHeader, this.hand);
    const platter = this.buildPlatter();
    this.buildDecisionDock();
    this.phaseIcon = document.createElement('img');
    this.phaseIcon.className = 'phase';
    selfbar.append(this.selfCard, this.skillDock, handcol, platter, this.decisionDock, this.phaseIcon);
    table.append(this.infobar, selfbar);

    stage.append(table);
    this.mountLogPanel();

    // 方向指示层：与画布共用逻辑坐标（`viewBox` = 设计尺寸），所以随 stage 的
    // `transform:scale` 一起缩放，resize 不需要重算
    const NS = 'http://www.w3.org/2000/svg';
    this.arrowLayer = document.createElementNS(NS, 'svg');
    this.arrowLayer.setAttribute('class', 'arrow-layer');
    this.arrowLayer.setAttribute('viewBox', '0 0 1280 785');
    const defs = document.createElementNS(NS, 'defs');
    const marker = document.createElementNS(NS, 'marker');
    marker.setAttribute('id', 'arrow-head');
    marker.setAttribute('viewBox', '0 0 10 10');
    marker.setAttribute('refX', '8');
    marker.setAttribute('refY', '5');
    marker.setAttribute('markerWidth', '7');
    marker.setAttribute('markerHeight', '7');
    marker.setAttribute('orient', 'auto-start-reverse');
    const head = document.createElementNS(NS, 'path');
    head.setAttribute('d', 'M 0 0 L 10 5 L 0 10 z');
    marker.append(head);
    defs.append(marker);
    this.arrowLayer.append(defs);
    stage.append(this.arrowLayer);

    // 选择面板：**从候选里挑一个**（目标的区域里选一张牌 / 二选一）。
    // 这类询问的候选**不在手牌里**，所以不能靠点手牌来答——没有它那条询问就没有落点。
    this.chooser = el('div', 'chooser');
    this.pointerLatch.clear();
    this.chooserBody = el('div', 'chooser-body');
    this.chooserIdentity = el('div', 'chooser-identity');
    this.chooserIdentity.id = 'chooserIdentity';
    this.chooserIdentity.setAttribute('aria-label', '身份信息');
    this.chooserIdentity.hidden = true;
    this.chooserTitle = el('div', 'title');
    this.chooserTitle.id = 'chooserTitle';
    this.chooserTimer = el('div', 'overlay-timer chooser-timer');
    this.chooserTimer.id = 'chooserTimer';
    this.chooserTimer.hidden = true;
    this.chooserTimer.dataset.timer = 'none';
    this.chooserTimer.setAttribute('role', 'timer');
    this.chooserRow = el('div', 'row');
    this.chooserRow.id = 'chooserRow';
    // 终局揭晓层的「重新开始」是真按钮：独立于每帧重建的选项行，监听只绑一次；
    // 仅 showReveal 时取消 hidden，进行中/选将时不显示。
    this.chooserConfirm = button('btn-cinnabar lineup-confirm');
    this.chooserConfirm.id = 'btnPickGeneralConfirm';
    this.chooserConfirm.textContent = '确认选择';
    this.chooserConfirm.hidden = true;
    this.chooserConfirm.addEventListener('click', () => {
      if (this.chooserConfirm.disabled) return;
      this.onChooserConfirm?.();
    });
    this.restartRow = el('div', 'restart-row');
    this.restartRow.hidden = true;
    this.restartButton = button('restart-btn');
    this.restartButton.id = 'btnRestart';
    this.restartButton.textContent = '重新开始';
    this.restartButton.title = '结束本局，开始一局全新的游戏';
    this.restartButton.setAttribute('aria-label', '重新开始：开始一局全新的游戏');
    this.restartButton.addEventListener('click', () => this.callbacks.onRestart());
    // phase44：「更改设置」是次级入口，保留「重新开始」的主按钮地位与既有 id/SessionGate 语义
    this.changeSetupButton = button('restart-btn secondary');
    this.changeSetupButton.id = 'btnChangeSetup';
    this.changeSetupButton.textContent = '更改设置';
    this.changeSetupButton.title = '返回开局设置，重新选择模式与操作时限（将放弃当前已结束的牌局）';
    this.changeSetupButton.setAttribute('aria-label', '更改设置：返回开局设置，重新选择模式与时限');
    this.changeSetupButton.addEventListener('click', () => this.callbacks.onChangeSetup());
    this.restartRow.append(this.restartButton, this.changeSetupButton);
    // 内层 body 用 margin-block:auto 做安全居中：内容装得下时居中，溢出时从顶部开始可滚（不会把标题/首排顶出可滚区）
    this.chooserBody.append(this.chooserIdentity, this.chooserTitle, this.chooserTimer, this.chooserRow, this.chooserConfirm, this.restartRow);
    this.chooser.append(this.chooserBody);
    stage.append(this.chooser);
    // phase49 M3：中央选牌/五谷明牌舞台（独立模块；按 ViewModel.pick 原地渲染）。
    this.centralPick = new CentralPick(stage, {
      onPick: (key) => this.callbacks.onPick(key),
      onConfirm: () => this.callbacks.onPickConfirm(),
      onClear: () => this.callbacks.onPickClear(),
    });

    // 座位分配（phase49 M2）：自己左下；所有对手在上方纸雾看台按纯布局函数排成一行或多行。
    // sideLeft/sideRight 仅为旧 DOM 兼容保留空壳，不再把对手拆到左右两侧。
    const opponents = orderFrom(players, humanSeat);
    this.opponentCount = opponents.length;
    this.opponentSeats = opponents.map((player) => player.seat);
    // phase50：图幅/中央舞台/手牌安全区/环周落点统一由纯布局函数产出；DOM 仍按 orderFrom 顺序挂载。
    const seatLayout = layoutTableStage(opponents.length, this.stage.clientWidth || window.innerWidth, this.stage.clientHeight || window.innerHeight);
    const ringRow = el('div', 'foe-row');
    for (const player of opponents) ringRow.append(this.buildTile(player));
    rowTop.append(ringRow);
    this.applyStageLayout(seatLayout);
    void sideLeft; void sideRight;
    // 悬停信息统一委托：座位立绘/装备/判定/自己看板/自己的装备与判定都带 data-info。
    // 信息卡挂在牌桌舞台内；stage.textContent='' 已清掉旧卡，这里每局重建同一个 #uiTooltip（始终只 1 个）。
    this.tooltip = new InfoTooltip(this.stage);
    if (!this.infoBound) {
      this.infoBound = true;
      const onMove = (event: Event): void => this.handleInfoMove(event as MouseEvent);
      this.stage.addEventListener('pointermove', onMove);
      this.stage.addEventListener('pointerover', onMove);
      this.stage.addEventListener('pointerleave', () => this.tooltip?.hide());
    }
    // 选将候选的键盘路径：Tab 聚焦整张卡即显示同一浮层；Esc/失焦隐藏。
    // 选项行每次 mount 都是新节点，监听随节点走，不会累积。
    this.chooserRow.addEventListener('focusin', (event) => this.showInfoFor(event.target, true));
    this.chooserRow.addEventListener('focusout', () => this.tooltip?.hide());
    this.chooserRow.addEventListener('keydown', (event) => {
      if ((event as KeyboardEvent).key === 'Escape') this.tooltip?.hide();
    });
  }

  /** phase50：把纯布局结果写到本局牌桌的 CSS 变量 / data 属性；不触碰逻辑、ARIA、计时。 */
  private applyStageLayout(layout: TableStageLayout): void {
    const table = this.table;
    if (!table) return;
    table.dataset.p50Tier = layout.tier;
    const px = (name: string, value: number): void => { table.style.setProperty(name, `${value}px`); };
    px('--p50-fig-w', layout.selfW);
    px('--p50-foe-w', layout.foeCardW);
    px('--p50-self-h', layout.selfH);
    px('--p50-play-w', layout.playW);
    px('--p50-play-h', layout.playH);
    px('--p50-play-shrink-w', layout.playShrinkW);
    px('--p50-play-shrink-h', layout.playShrinkH);
    px('--p50-pile-w', layout.pileW);
    px('--p50-pile-h', layout.pileH);
    px('--p50-pile-inset', layout.pileInset);
    px('--p50-pile-x', layout.pileX);
    px('--p50-meta-w', layout.metaW);
    px('--p50-name-fs', layout.nameFs);
    px('--p50-selfbar-h', layout.selfbarH);
    px('--p50-info-h', layout.infoH);
    px('--p50-band-top', layout.bandTop);
    px('--p50-piles-top', layout.pilesTop);
    px('--p50-play-multi-w', layout.playMultiW);
    px('--p50-play-multi-h', layout.playMultiH);
    px('--p50-play-multi-top', layout.playMultiTop);
    px('--p50-play-multi-inset', layout.playMultiInset);
    px('--p50-title-top', layout.titleTop);
    px('--p50-band-bottom-offset', layout.bandBottomOffset);
    px('--p50-piles-bottom-offset', layout.pilesBottomOffset);
    px('--m3-bb', layout.bannerBottomOffset);
    px('--m3-infoh', layout.infoH);
    px('--p50-bh-single', layout.bannerSingleH);
    px('--p50-bh-extra', layout.bannerExtraLineH);
    px('--p50-safe-top', layout.handSafeTop);
    px('--p50-safe-x', layout.handSafeX);
    px('--p50-safe-bottom', layout.handSafeBottom);
    px('--p52-dock-bottom', layout.dockBottomOffset);
    px('--p50-lift-hover', layout.handLiftHover);
    px('--p50-lift-selected', layout.handLiftSelected);
    px('--hand-card-w', layout.handW);
    px('--p50-art-h', layout.artH);
    // 兼容仍被 M2/M3b 规则引用的变量名（同一数值单源）。
    px('--m2-self-cap', layout.selfW);
    px('--foe-h-cap', layout.foeCardW);
    px('--selfbar-h', layout.selfbarH);
    const rowTop = this.foeRowTop;
    if (rowTop) {
      rowTop.className = 'row-top foe-stands';
      rowTop.dataset.layout = 'ring';
      rowTop.dataset.density = layout.density;
      rowTop.dataset.rows = String(layout.ring.length);
      rowTop.dataset.columns = String(layout.ring.length);
      rowTop.style.setProperty('--foe-card-w', `${layout.foeCardW}px`);
    }
    layout.ring.forEach((slot, index) => {
      const seat = this.opponentSeats[index];
      const tile = seat === undefined ? undefined : this.tiles.get(seat);
      if (!tile) return;
      tile.style.setProperty('--p50-tile-x', `${slot.x}px`);
      tile.style.setProperty('--p50-tile-y', `${slot.y}px`);
      tile.dataset.ringSlot = slot.slot;
      tile.dataset.ringIndex = String(index);
      tile.dataset.ringCompact = layout.foeCardW < layout.selfW ? 'true' : 'false';
    });
  }

  /**
   * phase44 开局设置：只在 `#stage` 牌桌区内显示表单，独立日志栏照常挂载在 `aside.log`（空日志）。
   *
   * 两组原生 radio（同名分组，Tab 进组、方向键切换、Enter/Space/表单提交均可），默认选中
   * `preset`；唯一主按钮「开始游戏」提交时把选中的模式与时限回调给 main。不写任何全局状态：
   * 每次显示都用传入的 preset 重新建节点，旧局骨架/提示条/终局层已被清空。
   */
  showSetup(
    preset: GameSetup,
    onStart: (setup: GameSetup, prefillSeed?: number) => void,
    options?: { readonly prefillSeed?: number; readonly notice?: string },
  ): void {
    this.prefillSeed = options?.prefillSeed;
    const stage = this.stage;
    this.tooltip?.hide();
    this.tooltip = null;
    this.infoModels.clear();
    this.tiles.clear();
    this.onPick = null;
    this.onChooserConfirm = null;
    this.lineupSignature = '';
    this.playedSeq = -1;
    this.bannerKey = '';
    this.hideDecisionDock();
    this.dockKey = '';
    this.knownSeqs = new Set();
    this.pointerLatch.clear();
    stage.classList.remove('revealing');
    stage.textContent = '';
    this.humanSeat = -1;
    this.noticeNode = undefined;

    // phase49 M1：整屏《江天向晚》原创淡彩插画 + 纸签原生 radio。日志节点仍由 mountLogPanel 挂在并列 #app，
    // #app.setup-active 仅隐藏该列并让舞台铺满视口；点开始/进牌局后恢复，旧 URL 直启不添该类。
    const panel = el('section', 'setup-panel setup-screen');
    panel.id = 'setupPanel';
    panel.setAttribute('aria-labelledby', 'setupTitle');
    const form = document.createElement('form');
    form.className = 'setup-form';
    form.id = 'setupForm';
    form.noValidate = true;

    const head = el('header', 'setup-head');
    const kicker = el('div', 'setup-kicker');
    kicker.setAttribute('aria-hidden', 'true');
    const kickerDot = el('span', 'dot');
    const kickerText = el('span');
    kickerText.textContent = SETUP_DISPLAY.kicker;
    const kickerEn = el('span', 'en');
    kickerEn.textContent = SETUP_DISPLAY.english;
    kicker.append(kickerDot, kickerText, kickerEn);
    const title = document.createElement('h2');
    title.id = 'setupTitle';
    title.className = 'setup-title';
    title.setAttribute('aria-label', `${SETUP_DISPLAY.titleLead}${SETUP_DISPLAY.titleAccent}`);
    const titleLead = el('span');
    titleLead.textContent = SETUP_DISPLAY.titleLead;
    const titleAccent = el('span', 'kill');
    titleAccent.textContent = SETUP_DISPLAY.titleAccent;
    title.append(titleLead, titleAccent);
    const subline = el('p', 'setup-subline');
    subline.setAttribute('aria-hidden', 'true');
    const stroke = el('span', 'stroke');
    const poem = el('span', 'poem');
    poem.textContent = SETUP_DISPLAY.poem;
    const tail = el('span', 'tail');
    tail.textContent = SETUP_DISPLAY.chapter;
    subline.append(stroke, poem, tail);
    head.append(kicker, title, subline);

    const controls = el('div', 'setup-controls');
    const buildGroup = (
      groupId: string,
      legendText: string,
      legendHint: string,
      ordinal: string,
      name: 'mode' | 'timer',
      choices: readonly { readonly value: string; readonly label: string; readonly description: string }[],
      selected: string,
    ): HTMLElement => {
      const group = document.createElement('fieldset');
      group.className = `setup-group setup-${name}s`;
      group.id = groupId;
      const legend = document.createElement('legend');
      const num = el('span', 'setup-legend-num');
      num.setAttribute('aria-hidden', 'true');
      num.textContent = ordinal;
      const legendName = el('span', 'setup-legend-name');
      legendName.textContent = legendText;
      const rule = el('span', 'setup-legend-rule');
      rule.setAttribute('aria-hidden', 'true');
      const hint = el('span', 'setup-legend-hint');
      hint.textContent = legendHint;
      legend.append(num, legendName, rule, hint);
      const optionsWrap = el('div', 'setup-options');
      for (const choice of choices) {
        const label = el('label', 'setup-option');
        label.dataset.value = choice.value;
        const input = document.createElement('input');
        input.type = 'radio';
        input.name = name;
        input.value = choice.value;
        input.id = `setup-${name}-${choice.value}`;
        input.checked = choice.value === selected;
        input.setAttribute('aria-label', `${choice.label}。${choice.description}`);
        const body = el('span', 'setup-option-body');
        const mark = el('span', 'setup-mark');
        mark.setAttribute('aria-hidden', 'true');
        const text = el('span', 'setup-option-text');
        const optionTitle = el('span', 'setup-option-title');
        optionTitle.textContent = choice.label;
        const description = el('span', 'setup-option-desc');
        description.textContent = choice.description;
        text.append(optionTitle, description);
        body.append(mark, text);
        label.append(input, body);
        optionsWrap.append(label);
      }
      group.append(legend, optionsWrap);
      return group;
    };

    const modeGroup = buildGroup(
      'setupModeGroup',
      SETUP_DISPLAY.modeLegend,
      SETUP_DISPLAY.modeHint,
      '壹',
      'mode',
      MODE_CHOICES.map((choice) => ({ value: choice.value, label: choice.label, description: SETUP_DISPLAY.modeLines[choice.value] })),
      preset.mode,
    );
    const timerGroup = buildGroup(
      'setupTimerGroup',
      SETUP_DISPLAY.timerLegend,
      SETUP_DISPLAY.timerHint,
      '贰',
      'timer',
      TIMER_CHOICES.map((choice) => ({ value: String(choice.value), label: choice.label, description: choice.description })),
      String(preset.timer),
    );
    const note = el('p', 'setup-note');
    note.id = 'setupTimerNote';
    note.textContent = SETUP_NOTE;
    const actions = el('div', 'setup-actions');
    const startButton = button('setup-start');
    startButton.id = 'btnStartGame';
    startButton.type = 'submit';
    const startLabel = el('span', 'setup-start-label');
    startLabel.textContent = SETUP_DISPLAY.start;
    const startArrow = el('span', 'setup-arrow');
    startArrow.setAttribute('aria-hidden', 'true');
    startButton.append(startLabel, startArrow);
    const footnote = el('p', 'setup-footnote');
    footnote.textContent = SETUP_DISPLAY.footnote;
    actions.append(startButton);
    controls.append(modeGroup, timerGroup, note, actions, footnote);

    const noticeNode = options?.notice
      ? (() => {
          const p = el('p', 'setup-error');
          p.id = 'setupError';
          p.setAttribute('role', 'alert');
          p.textContent = options.notice ?? '';
          return p;
        })()
      : undefined;
    // 错误条绝对浮在控件区上方，不挤动按钮/改变布局；role=alert 同步读屏。
    if (noticeNode) actions.append(noticeNode);
    form.append(head, controls);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const data = new FormData(form);
      const mode = parseModePreset(String(data.get('mode') ?? '')) ?? DEFAULT_SETUP.mode;
      const timer = parseTimerPreset(String(data.get('timer') ?? '')) ?? DEFAULT_SETUP.timer;
      // 立即给出连接中反馈；异步失败会由 app 重建带错误的新表单并恢复可点按钮
      noticeNode?.remove();
      startButton.disabled = true;
      startLabel.textContent = SETUP_DISPLAY.connecting;
      startArrow.hidden = true;
      startButton.setAttribute('aria-busy', 'true');
      onStart({ mode, timer }, this.prefillSeed);
    });
    panel.append(form);
    stage.append(panel);
    // 设置态 #app.setup-active：隐藏日志列并让舞台铺满。app.handleSetupStart/mount 会移除，失败 presentSetup 重建再加。
    (stage.parentElement ?? document.body).classList.remove('setup-connecting');
    (stage.parentElement ?? document.body).classList.add('setup-active');
    this.mountLogPanel();
    // 键盘可达：焦点落在当前选中的模式 radio；Tab 到时限组方向键切换，再 Tab 到唯一主按钮回车/空格开始
    const initial = form.querySelector<HTMLInputElement>('input[name="mode"]:checked');
    initial?.focus({ preventScroll: true });
  }

  /**
   * 日志栏是**独立的旁栏面板**（phase41）：挂在与 `#stage` 并列的 `#app` 根下，
   * 不属于牌桌舞台、不被任何游戏遮罩或弹窗覆盖；每次重开整块重建（清空日志与滚动位置）。
   */
  private mountLogPanel(): void {
    const host = this.stage.parentElement ?? document.body;
    for (const old of [...host.querySelectorAll(':scope > aside.log')]) old.remove();
    const log = el('aside', 'log');
    log.id = 'logPanel';
    log.setAttribute('aria-label', '对局日志');
    const logHead = el('header', 'loghead');
    const logTitle = document.createElement('h3');
    logTitle.textContent = '对局记录';
    this.paceButton = button('logbtn pace');
    this.paceButton.id = 'btnPace';
    this.paceButton.textContent = '节奏：慢';
    this.paceButton.title = '点击切换牌桌节奏（慢/快）';
    this.paceButton.dataset.pace = 'slow';
    this.paceButton.addEventListener('click', () => this.callbacks.onPace());
    const copyLog = button('logbtn');
    copyLog.id = 'btnCopyLog';
    copyLog.textContent = '复制';
    copyLog.title = '复制全部日志到剪贴板';
    copyLog.addEventListener('click', () => this.callbacks.onCopyLog());
    const exportLog = button('logbtn');
    exportLog.id = 'btnExportLog';
    exportLog.textContent = '导出 txt';
    exportLog.title = '把本局日志保存为文本文件';
    exportLog.addEventListener('click', () => this.callbacks.onExportLog());
    logHead.append(logTitle, this.paceButton, copyLog, exportLog);
    this.logBox = el('div');
    this.logBox.id = 'logBox';
    log.append(logHead, this.logBox);
    host.append(log);
  }

  /** 事件目标 → 最近的带 data-info 元素对应的模型 */
  private infoOf(target: EventTarget | null): { el: HTMLElement; model: TooltipModel } | undefined {
    const node = target instanceof Element ? target : null;
    const infoEl = node?.closest('[data-info]') as HTMLElement | null;
    const model = infoEl?.dataset.info ? this.infoModels.get(infoEl.dataset.info) : undefined;
    return infoEl && model ? { el: infoEl, model } : undefined;
  }

  private handleInfoMove(event: MouseEvent): void {
    if (!this.tooltip) return;
    const hit = this.infoOf(event.target);
    if (!hit) {
      this.tooltip.hide();
      return;
    }
    // phase51：技能按钮/禁用技能悬停 → 紧凑纸签锚在技能按钮组上方/侧方，不再跟随鼠标铺开压手牌与出牌舞台。
    if (hit.model.variant === 'skill') {
      this.showSkillTip(hit.model, hit.el);
      return;
    }
    // 选将候选：phase49 M1 浮在卡片正上方居中（卡内移动位置稳定）；其余信息跟随鼠标（既有行为）
    if (hit.el.dataset.anchor === 'above') {
      this.tooltip.showAboveAnchor(hit.model, hit.el.getBoundingClientRect(), hit.el);
    } else if (hit.el.dataset.anchor === 'card') {
      this.tooltip.showAnchored(hit.model, hit.el.getBoundingClientRect());
    } else {
      this.tooltip.show(hit.model, event.clientX, event.clientY);
    }
  }

  /** phase51：技能纸签统一锚在 #skillDock 矩形（整组按钮）上，避免多技能时盖住相邻技能按钮。 */
  private showSkillTip(model: TooltipModel, button: HTMLElement): void {
    if (!this.tooltip || !this.skillDock) return;
    const dock = this.skillDock.getBoundingClientRect();
    if (dock.width <= 0 || dock.height <= 0) return;
    this.tooltip.showSkillAnchor(model, dock, { describedBy: button, tier: this.table?.dataset.p50Tier });
  }

  /** 键盘聚焦候选卡时显示与悬停相同的浮层，锚在卡片旁 */
  private showInfoFor(target: EventTarget | null, anchored: boolean): void {
    if (!this.tooltip) return;
    const hit = this.infoOf(target);
    if (!hit) {
      this.tooltip.hide();
      return;
    }
    if (hit.el.dataset.anchor === 'above') this.tooltip.showAboveAnchor(hit.model, hit.el.getBoundingClientRect(), hit.el);
    else if (anchored) this.tooltip.showAnchored(hit.model, hit.el.getBoundingClientRect());
  }

  /** 原地更新一帧。**不重建 DOM** */
  /** 本地交互反馈（非协议、来自 InteractionController.notice）；无文字即移除 */
  showNotice(text: string | undefined): void {
    if (!text) {
      this.noticeNode?.remove();
      this.noticeNode = undefined;
      return;
    }
    if (!this.noticeNode) {
      const node = el('div', 'banner open danger');
      node.id = 'clientNotice';
      node.setAttribute('role', 'alert');
      node.style.position = 'absolute';
      node.style.left = '50%';
      node.style.top = 'calc(8px * var(--ui))';
      node.style.transform = 'translateX(-50%)';
      node.style.zIndex = '30';
      node.style.pointerEvents = 'none';
      node.style.width = 'auto';
      this.stage.append(node);
      this.noticeNode = node;
    }
    this.noticeNode.textContent = text;
  }

  sync(view: TableView, pick?: CentralPickModel): void {
    // phase49 M1：极简点将的本机草稿每次 toggle/确认都 refresh；不能顺手清掉纸签内容或把仍在悬停/聚焦的纸签熄掉。
    // 其它旧组件保持原行为（整帧隐藏、全清再重建）；hideChooser/buildChooser 仍会清掉 chooser:*，不泄漏旧题。
    const keepLineupTips = this.chooser.classList.contains('general-lineup') && this.chooser.classList.contains('open');
    if (!keepLineupTips) this.tooltip?.hide();
    if (keepLineupTips) {
      for (const key of [...this.infoModels.keys()]) if (!key.startsWith('chooser:')) this.infoModels.delete(key);
    } else {
      this.infoModels.clear();
    }
    this.syncTileStates(view);
    this.syncHand(view);
    this.syncSelf(view);
    this.syncCenter(view);
    this.syncCentralPick(pick);
    this.syncBanner(view.banner);
    this.syncDecisionDock(view.decisionDock);
    this.syncEffect(view);
    this.drawArrows(view);
  }

  /**
   * phase44：只刷新倒计时显示（底部提示条 + 选择面板内的时限文案），不做整帧重绘。
   * 由 main 的 UI 倒计时 ticker 调用；不重建手牌/选将候选，避免打断焦点、悬停与选择状态。
   */
  syncTimer(banner: BannerView | undefined, pick?: CentralPickModel, decisionDock?: SkillDecisionDockView): void {
    this.syncBanner(banner);
    this.centralPick?.syncTimer(pick);
    this.syncDockTimer(decisionDock);
    if (!banner || !this.chooser.classList.contains('open') || this.chooser.classList.contains('reveal')) return;
    // phase49 M1：选将牌阵的顶部细字计时只改文本，不重建候选、不抢焦点；有限档 200ms ticker，unlimited 无 ticker。
    const base = banner.countdownLabel ?? '';
    const lineup = this.chooser.classList.contains('general-lineup');
    const label = lineup ? (base ? `选将 · ${base}` : '') : base;
    this.chooserTimer.textContent = label;
    this.chooserTimer.hidden = label === '';
    this.chooserTimer.dataset.timer = banner.countdownMs ? 'finite' : label ? 'unlimited' : 'none';
  }

  /** 追加一条结构化日志（`src/web/log.ts` 的 `LogEntry`）。样式按 `kind` 区分 */
  log(entry: LogEntry): void {
    const emphatic = entry.kind === 'turn' || entry.kind === 'system' || entry.kind === 'result';
    const row = el('div', `logrow kind-${entry.kind}${emphatic ? ' turn' : ''}`);
    row.dataset.kind = entry.kind;
    row.textContent = entry.text;
    this.logBox.append(row);
    this.logBox.scrollTop = this.logBox.scrollHeight;
  }

  /**
   * 打开选择面板。`options` 每一项是一个可选项（可带图），点中即调用 `onPick(下标)`。
   *
   * 用在**候选不在手牌里**的两类询问上：从目标的区域里选一张牌、二选一。
   */
  showChooser(model: ChooserModel, onPick: (value: string) => void, onChooserConfirm?: () => void): void {
    this.onPick = onPick ?? null;
    this.onChooserConfirm = onChooserConfirm ?? null;
    const display = model.timer;
    if (model.presentation === 'general-lineup') {
      // phase49 M1：五张原版整卡、本机草稿、唯一确认。顶部细字计时随 ticker 轻更新，不重建候选。
      this.chooser.dataset.presentation = 'general-lineup';
      this.chooserTitle.textContent = model.title;
      this.syncTimerNodes(display.countdownLabel ?? '', display.mode === 'finite' ? display.countdownMs : undefined);
      if (display.countdownLabel) this.chooserTimer.textContent = `选将 · ${display.countdownLabel}`;
      this.syncChooserIdentity(model.identity);
      this.renderGeneralLineup(model);
      return;
    }
    delete this.chooser.dataset.presentation;
    this.onChooserConfirm = null;
    this.lineupSignature = '';
    this.syncTimerNodes(display.countdownLabel ?? '', display.mode === 'finite' ? display.countdownMs : undefined);
    this.syncChooserIdentity(model.identity);
    this.buildChooser(model.options, onPick, model.title, false);
  }

  /**
   * phase49 M1 极简点将：候选按钮只装完整原版武将牌图；同一 requestId 的选中/取消/提交锁只原地改类与 ARIA，
   * 不重建节点，保住 Tab 焦点与 pointerLatch。换题或换候选签名才重建。
   */
  private renderGeneralLineup(model: ChooserModel): void {
    const options = model.options;
    const signature = options.map((option) => option.value ?? '').join('\u0001');
    const rebuild = !this.chooser.classList.contains('general-lineup') || this.lineupSignature !== signature || this.chooserRow.childElementCount !== options.length;
    if (rebuild) {
      this.chooserRow.textContent = '';
      for (const key of [...this.infoModels.keys()]) if (key.startsWith('chooser:')) this.infoModels.delete(key);
      options.forEach((option, index) => {
        const node = document.createElement('button');
        node.type = 'button';
        node.className = 'opt general-card';
        node.dataset.value = option.value ?? '';
        node.setAttribute('aria-pressed', 'false');
        if (option.image) {
          const img = document.createElement('img');
          img.className = 'real-general';
          img.src = option.image;
          img.alt = '';
          img.draggable = false;
          node.append(img);
        } else {
          // 目录外占位（仅防御性测试夹具）：真实 51 将全部有原版整卡图。
          const fallback = el('span', 'n');
          fallback.textContent = option.label;
          node.append(fallback);
        }
        const state = el('span', 'state');
        const sel = el('span', 'seltext');
        sel.textContent = '已选';
        const viewing = el('span', 'hovertext');
        viewing.textContent = '查看中';
        state.append(sel, viewing);
        node.append(state);
        if (option.info) {
          const key = `chooser:${index}`;
          node.dataset.info = key;
          node.dataset.anchor = 'above';
          this.infoModels.set(key, option.info);
        }
        node.addEventListener('click', (event) => {
          // phase41 r3 重开滑动静默期只吞真实指针（detail>0），键盘 Enter/Space（detail===0）立即放行。
          if (this.pointerLatch.shouldSwallow(event.detail, this.now())) {
            this.chooser.dataset.pointerLatchUntil = String(this.pointerLatch.until);
            return;
          }
          this.pointerLatch.clear();
          delete this.chooser.dataset.pointerLatchUntil;
          this.onPick?.(option.value ?? '');
        });
        this.chooserRow.append(node);
      });
      this.lineupSignature = signature;
    }
    const buttons = [...this.chooserRow.querySelectorAll<HTMLButtonElement>('button.opt.general-card')];
    buttons.forEach((button, index) => {
      const option = options[index];
      if (!option) return;
      const on = option.selected === true;
      button.classList.toggle('is-selected', on);
      button.setAttribute('aria-pressed', String(on));
      button.disabled = model.locked === true;
      const base = option.sub ? `${option.label}，${option.sub}` : option.label;
      button.setAttribute('aria-label', on ? `${base}，已选` : base);
    });
    this.chooserConfirm.hidden = false;
    this.chooserConfirm.disabled = model.confirmEnabled !== true;
    this.chooserConfirm.setAttribute('aria-disabled', String(model.confirmEnabled !== true));
    this.chooserConfirm.setAttribute('aria-busy', String(model.locked === true));
    this.chooserConfirm.textContent = '确认选择';
    // 视觉隐藏但保留在无障碍树与 aria-labelledby：读屏先读「选择你的武将」，再到身份/计时/候选。
    this.chooserTitle.setAttribute('role', 'heading');
    this.chooserTitle.setAttribute('aria-level', '2');
    this.chooser.setAttribute('aria-labelledby', 'chooserTitle');
    this.chooser.classList.add('general-lineup', 'open');
    this.chooser.classList.remove('reveal');
    this.restartRow.hidden = true;
  }

  /** 选将面板顶部身份摘要（phase48）：本人真实身份大徽章 + 公开主公；其余面板隐藏清空 */
  private syncChooserIdentity(identity: ChooserIdentityModel | undefined): void {
    if (!this.chooserIdentity) return;
    this.chooserIdentity.textContent = '';
    if (!identity) {
      this.chooserIdentity.hidden = true;
      return;
    }
    this.chooserIdentity.hidden = false;
    const self = el('div', `chooser-id chooser-id-self role-${identity.self.role}`);
    self.id = 'chooserSelfIdentity';
    self.dataset.role = identity.self.role;
    self.title = identity.self.title;
    self.setAttribute('aria-label', identity.self.label);
    const cap = el('span', 'ci-label');
    cap.textContent = '你的身份：';
    const val = el('span', 'ci-role');
    val.textContent = identity.self.text;
    self.append(cap, val);
    const lord = el('div', `chooser-id chooser-id-lord${identity.lordIsSelf ? ' is-self' : ''}`);
    lord.id = 'chooserLordIdentity';
    lord.dataset.lordSeat = String(identity.lordSeat);
    lord.textContent = identity.lordLabel;
    lord.title = identity.lordIsSelf ? '主公：你（公开身份）' : `主公：${identity.lordName}（公开身份，所有人可见）`;
    this.chooserIdentity.append(self, lord);
  }

  /** 选择面板 / 终局揭晓共用：普通选择项是真实 `<button>`（Tab/Enter/Space 可用），揭晓行只读 */
  private buildChooser(
    options: readonly ChooserItem[],
    onPick: ((value: string) => void) | undefined,
    title: string,
    reveal: boolean,
  ): void {
    this.onPick = onPick ?? null;
    this.onChooserConfirm = null;
    this.lineupSignature = '';
    this.chooser.classList.remove('general-lineup');
    delete this.chooser.dataset.presentation;
    if (this.chooserConfirm) { this.chooserConfirm.hidden = true; this.chooserConfirm.disabled = true; }
    this.chooserTitle.textContent = title;
    this.chooserTitle.removeAttribute('role');
    this.chooserTitle.removeAttribute('aria-level');
    this.chooser.removeAttribute('aria-labelledby');
    this.chooserRow.textContent = '';
    for (const key of [...this.infoModels.keys()]) {
      if (key.startsWith('chooser:')) this.infoModels.delete(key);
    }
    options.forEach((option, index) => {
      const node = reveal ? el('div', 'opt') : document.createElement('button');
      node.className = 'opt';
      if (!reveal) {
        (node as HTMLButtonElement).type = 'button';
        node.setAttribute('aria-label', option.sub ? `${option.label}，${option.sub}` : option.label);
      }
      if (option.image) {
        const img = document.createElement('img');
        img.src = option.image;
        img.alt = '';
        node.append(img);
      }
      const name = el('div', 'n');
      name.textContent = option.label;
      node.append(name);
      if (option.sub) {
        const sub = el('div', 'm');
        sub.textContent = option.sub;
        node.append(sub);
      }
      // 悬停/聚焦整张候选卡（图片、名称、边框）都命中同一个 data-info 模型
      if (option.info) {
        const key = `chooser:${index}`;
        node.dataset.info = key;
        node.dataset.anchor = 'card';
        this.infoModels.set(key, option.info);
      }
      node.addEventListener('click', (event) => {
        // 重开滑动静默期（phase41 r3）：单调时钟 performance.now()；被吞的真实指针点击（detail ≥ 1）
        // 每次续期，连击不会击穿；键盘 Enter/Space/AT 的原生 click detail === 0 立即接受并清除闩。
        if (!reveal && this.pointerLatch.shouldSwallow(event.detail, this.now())) {
          this.chooser.dataset.pointerLatchUntil = String(this.pointerLatch.until);
          return;
        }
        if (!reveal) {
          this.pointerLatch.clear();
          delete this.chooser.dataset.pointerLatchUntil;
        }
        this.onPick?.(option.value ?? '');
      });
      this.chooserRow.append(node);
    });
    this.chooser.classList.toggle('reveal', reveal);
    if (reveal) this.syncChooserIdentity(undefined);
    this.restartRow.hidden = !reveal;
    this.chooser.classList.add('open');
    if (reveal) this.tooltip?.hide();
  }

  /**
   * 终局揭晓：同样的面板，但**不是给人选的**——身份局的信息集在胜负已定那一刻才打开（`design.md` D3）。
   * 终局另有唯一可点的「重新开始」按钮（phase41），点击由 main 重建全新一局。
   * 揭晓暗幕只压暗牌桌；日志栏由 CSS 抬到暗幕之上，终局后仍保持原亮度可读、按钮可点。
   */
  showReveal(model: RevealModel): void {
    this.restoreRestartLabels();
    this.closeCentralPick();
    this.hideDecisionDock();
    const rows: ChooserItem[] = model.lines.map((line) => ({
      label: line.label,
      ...(line.sub ? { sub: line.sub } : {}),
      ...(line.image ? { image: line.image } : {}),
    }));
    this.buildChooser(rows, undefined, model.title, true);
    this.stage.classList.add('revealing');
  }

  /** 断线/协议错误/重连中遮罩：复用终局揭示层结构（只覆盖 #stage，日志栏仍可读），按钮改为重连/更改设置 */
  showFault(title: string, lines: readonly string[]): void {
    this.closeCentralPick();
    this.hideDecisionDock();
    this.restartButton.textContent = '重新连接并开新局';
    this.restartButton.title = '使用上一局实际设置重新连接并开始一局新游戏（不续玩旧局）';
    this.restartButton.setAttribute('aria-label', '重新连接并开新局');
    this.changeSetupButton.textContent = '更改设置';
    this.changeSetupButton.title = '返回开局设置，重新选择模式与操作时限';
    this.changeSetupButton.setAttribute('aria-label', '更改设置：返回开局设置，重新选择模式与时限');
    this.restartButton.disabled = false;
    const rows: ChooserItem[] = lines.map((line) => ({ label: line }));
    this.buildChooser(rows, undefined, title, true);
    this.stage.classList.add('revealing');
  }

  /** restart 单发锁的可视禁用（app 在发送 restart 后置 true；新 started/mount 重建后自然复位） */
  setRestartPending(pending: boolean): void {
    this.restartButton.disabled = pending;
  }

  private restoreRestartLabels(): void {
    this.restartButton.textContent = '重新开始';
    this.restartButton.title = '结束本局，开始一局全新的游戏';
    this.restartButton.setAttribute('aria-label', '重新开始：开始一局全新的游戏');
    this.changeSetupButton.textContent = '更改设置';
    this.changeSetupButton.title = '返回开局设置，重新选择模式与操作时限（将放弃当前已结束的牌局）';
    this.changeSetupButton.setAttribute('aria-label', '更改设置：返回开局设置，重新选择模式与时限');
    this.restartButton.disabled = false;
  }

  /**
   * 重开后的指针短闩（phase41 r3 滑动静默期）：重启瞬间同一坐标的物理第二击/多击会落到新局候选卡上。
   * `ms` 为静默窗口（main 传 600ms）；每次被吞的指针候选点击都会在点击入口把截止续到 now+ms。
   * 时钟用单调 `performance.now()`（不随系统校时/回拨跳变）；dataset 值同一时基供回归探针核对。
   */
  latchChooserPointer(ms: number): void {
    this.pointerLatch.arm(this.now(), ms);
    this.chooser.dataset.pointerLatchUntil = String(this.pointerLatch.until);
  }

  hideChooser(): void {
    this.onPick = null;
    this.onChooserConfirm = null;
    this.lineupSignature = '';
    this.syncChooserIdentity(undefined);
    this.chooser.classList.remove('open');
    this.chooser.classList.remove('reveal');
    this.chooser.classList.remove('general-lineup');
    delete this.chooser.dataset.presentation;
    this.chooserTitle.removeAttribute('role');
    this.chooserTitle.removeAttribute('aria-level');
    this.chooser.removeAttribute('aria-labelledby');
    if (this.chooserConfirm) { this.chooserConfirm.hidden = true; this.chooserConfirm.disabled = true; }
    this.restartRow.hidden = true;
    this.stage.classList.remove('revealing');
    for (const key of [...this.infoModels.keys()]) {
      if (key.startsWith('chooser:')) this.infoModels.delete(key);
    }
    this.tooltip?.hide();
  }

  /** 切到指定节拍档位：更新按钮文案/提示、`data-pace` 与舞台 `dataset.pace`（phase38） */
  setPace(pace: Pace): void {
    this.paceButton.textContent = pace === 'fast' ? '节奏：快' : '节奏：慢';
    this.paceButton.title = '点击切换牌桌节奏（慢/快）';
    this.paceButton.dataset.pace = pace;
    this.stage.dataset.pace = pace;
  }

  // ── 内部 ──────────────────────────────────────────────────────────────────

  private buildTile(player: PlayerView): HTMLElement {
    const tile = el('div', 'tile');
    tile.dataset.seat = String(player.seat);
    const judge = el('div', 'judge');
    const body = el('div', 'tile-body');
    // phase49 M2：外层 .art 只做纸托/投影/命中与悬停锚点；内部 .general-frame 装原版整卡 img + 兄弟 HP HUD。
    const art = el('div', 'art general-frame');
    const img = document.createElement('img');
    img.className = 'real-general';
    img.alt = '';
    img.draggable = false;
    img.hidden = true;
    const hud = createHpMeter();
    const face = el('div', 'facebadge');
    const chain = el('div', 'chainbadge');
    const buqu = el('div', 'buqu');
    const equips = el('div', 'equips');
    art.append(img, hud, face, chain, buqu, equips);
    const meta = el('div', 'tile-meta');
    const handnum = el('div', 'handnum');
    const fan = el('span', 'hand-fan');
    fan.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 4; i += 1) {
      const back = document.createElement('img');
      back.src = CARD_BACK_SRC;
      back.alt = '';
      back.draggable = false;
      fan.append(back);
    }
    const countText = document.createElement('span');
    countText.className = 'hand-count';
    const countLabel = el('span', 'hand-count-label');
    countLabel.textContent = '手牌 ';
    const countNum = el('b', 'hand-count-num');
    countNum.textContent = String(player.handCount);
    countText.append(countLabel, countNum);
    handnum.append(fan, countText);
    art.append(handnum);
    const name = el('div', 'nm');
    const nameText = el('span', 'nm-text');
    nameText.textContent = player.name;
    const idBadge = document.createElement('button');
    idBadge.type = 'button';
    idBadge.className = 'idbadge';
    idBadge.dataset.seat = String(player.seat);
    idBadge.addEventListener('click', (event) => {
      // 徽章是独立控件：阻止冒泡到座位点击，选目标/出牌时点标记不会误选该座位
      event.stopPropagation();
      this.callbacks.onIdentityMark(player.seat);
    });
    name.append(nameText, idBadge);
    const ord = el('div', 'ord');
    meta.append(name, ord);
    body.append(art, meta);
    tile.append(judge, body);
    const seat = player.seat;
    tile.addEventListener('click', () => this.callbacks.onTile(seat));
    this.tiles.set(player.seat, tile);
    return tile;
  }

  private buildPlatter(): HTMLElement {
    const platter = el('div', 'platter');
    this.confirmButton = button('pb confirm');
    this.confirmButton.id = 'btnConfirm';
    this.confirmButton.textContent = '确认';
    this.confirmButton.addEventListener('click', () => this.callbacks.onConfirm());
    this.cancelButton = button('pb cancel');
    this.cancelButton.id = 'btnCancel';
    this.cancelButton.textContent = '取消';
    this.cancelButton.addEventListener('click', () => this.callbacks.onCancel());
    platter.append(this.confirmButton, this.cancelButton);
    return platter;
  }

  /**
   * phase52：技能决策签骨架（纯展示纸签，不含按钮；确认/取消仍是 #platter 原有真按钮）。
   * 只在 ViewModel 给出 invoke-skill 时取消 hidden；无询问不留空框、不占位、不拦点击。
   * `.dd-body` 仅长说明变体显示，内容为权威 banner 全文。
   */
  private buildDecisionDock(): void {
    const dock = el('section', 'decision-dock');
    dock.id = 'skillDecisionDock';
    dock.setAttribute('role', 'group');
    dock.hidden = true;
    this.dockLead = el('p', 'dd-lead');
    this.dockLead.id = 'skillDecisionLead';
    const row = el('div', 'dd-row');
    this.dockSkill = el('span', 'dd-skill');
    this.dockSkill.id = 'skillDecisionName';
    this.dockTimer = el('span', 'dd-timer');
    this.dockTimer.id = 'skillDecisionTimer';
    this.dockTimer.setAttribute('role', 'timer');
    this.dockTimer.dataset.timer = 'none';
    this.dockTimer.hidden = true;
    this.dockBody = el('p', 'dd-body');
    this.dockBody.id = 'skillDecisionBody';
    this.dockBody.hidden = true;
    row.append(this.dockSkill, this.dockTimer);
    dock.append(this.dockLead, row, this.dockBody);
    this.decisionDock = dock;
  }

  /** 整帧同步决策签：有模型显示并按 variant+requestId+文案更新；无模型隐藏并清空，不在中央或签内重复显示同一询问。 */
  private syncDecisionDock(dock: SkillDecisionDockView | undefined): void {
    if (!this.decisionDock) return;
    if (!dock) {
      this.hideDecisionDock();
      return;
    }
    const key = `${dock.variant}\u0001${dock.requestId}\u0001${dock.lead}\u0001${dock.skillName}\u0001${dock.text}`;
    if (key !== this.dockKey) {
      this.dockKey = key;
      this.dockLead.textContent = dock.lead;
      this.dockSkill.textContent = dock.skillName;
      const long = dock.variant === 'long';
      // 正文原样写入权威全文，仅长说明变体可见；短句保持原紧凑签 DOM 外观。
      if (this.dockBody.hidden === long || this.dockBody.textContent !== (long ? dock.text : '')) {
        this.dockBody.textContent = long ? dock.text : '';
        this.dockBody.hidden = !long;
      }
      this.decisionDock.dataset.variant = dock.variant;
      this.decisionDock.dataset.skill = dock.skill;
      this.decisionDock.dataset.requestId = dock.requestId;
      this.decisionDock.setAttribute('aria-label', dock.text);
      this.table?.setAttribute('data-decision-variant', dock.variant);
    }
    this.decisionDock.hidden = false;
    this.syncDockTimer(dock);
  }

  /** 计时 ticker 只改时限小纸签文字与 data-timer，不重建骨架、不抢焦点、不动按钮。 */
  private syncDockTimer(dock: SkillDecisionDockView | undefined): void {
    if (!this.decisionDock || this.decisionDock.hidden) return;
    if (!dock) {
      this.hideDecisionDock();
      return;
    }
    const label = dock.timerLabel;
    if (this.dockTimer.textContent !== label) this.dockTimer.textContent = label;
    this.dockTimer.hidden = label === '';
    this.dockTimer.dataset.timer = label === '' ? 'none' : dock.timerMode;
  }

  private hideDecisionDock(): void {
    if (!this.decisionDock) return;
    if (this.decisionDock.hidden && this.dockKey === '') return;
    this.decisionDock.hidden = true;
    if (this.decisionDock.dataset.variant !== undefined) delete this.decisionDock.dataset.variant;
    if (this.decisionDock.dataset.skill !== undefined) delete this.decisionDock.dataset.skill;
    if (this.decisionDock.dataset.requestId !== undefined) delete this.decisionDock.dataset.requestId;
    this.decisionDock.removeAttribute('aria-label');
    this.table?.removeAttribute('data-decision-variant');
    this.dockLead.textContent = '';
    this.dockSkill.textContent = '';
    this.dockBody.textContent = '';
    this.dockBody.hidden = true;
    this.dockTimer.textContent = '';
    this.dockTimer.hidden = true;
    this.dockTimer.dataset.timer = 'none';
    this.dockKey = '';
  }

  private syncTileStates(view: TableView): void {
    for (const seat of view.seats) {
      const tile = this.tiles.get(seat.player.seat);
      if (!tile) continue;
      const frames = ['playing', 'responding', 'sos'];
      for (const frame of frames) tile.classList.remove(frame);
      tile.classList.toggle('selectable', seat.selectable);
      tile.classList.toggle('targeted', seat.targeted);
      tile.classList.toggle('aimed', seat.aimed === true);
      // 距离/攻击范围的原生 title 挪到名字上：立绘区已被自定义悬停信息卡接管，避免两套提示叠显。
      tile.removeAttribute('title');
      const nameNode = tile.querySelector<HTMLElement>('.nm');
      if (nameNode) nameNode.title = seat.title ?? '';
      const nameText = tile.querySelector<HTMLElement>('.nm-text');
      if (nameText) nameText.textContent = seat.player.name;
      const idBadge = tile.querySelector<HTMLButtonElement>('.idbadge');
      if (idBadge) {
        const ident = seat.identity;
        idBadge.className = `idbadge kind-${ident.kind}${ident.role ? ` role-${ident.role}` : ''}${ident.mark ? ` mark mark-${ident.mark}` : ''}${ident.markable ? ' markable' : ''}`;
        idBadge.textContent = ident.text;
        idBadge.title = ident.title;
        idBadge.setAttribute('aria-label', ident.ariaLabel);
        idBadge.dataset.kind = ident.kind;
        idBadge.dataset.mark = ident.mark ?? '';
        idBadge.dataset.markable = ident.markable ? 'true' : 'false';
        if (ident.markable) {
          idBadge.disabled = false;
          idBadge.removeAttribute('aria-disabled');
          idBadge.tabIndex = 0;
        } else {
          idBadge.disabled = true;
          idBadge.setAttribute('aria-disabled', 'true');
          idBadge.tabIndex = -1;
        }
      }
      const ord = tile.querySelector<HTMLElement>('.ord');
      if (ord) ord.textContent = seat.ordinal ?? '';
      tile.classList.toggle('dim', !seat.player.alive);
      // 翻面（批次 7）：背面朝上的座位亮「背面」角标；下回合翻回正面并跳过该回合
      const faceDown = seat.player.faceDown === true;
      tile.classList.toggle('facedown', faceDown);
      tile.dataset.face = faceDown ? 'down' : 'up';
      const faceBadge = tile.querySelector<HTMLElement>('.facebadge');
      if (faceBadge) faceBadge.textContent = faceDown ? '背面' : '';
      // 铁索连环（批次 8）：横置状态公开显示
      const chained = seat.player.chained === true;
      tile.classList.toggle('chained', chained);
      const chainBadge = tile.querySelector<HTMLElement>('.chainbadge');
      if (chainBadge) chainBadge.textContent = chained ? '横置' : '';
      // 不屈牌（批次 8）：亮在武将牌上，公开可见
      const buquBadge = tile.querySelector<HTMLElement>('.buqu');
      if (buquBadge) {
        buquBadge.textContent = seat.player.buqu.length
          ? `不屈 ${seat.player.buqu.map((card) => cardLabel(card)).join(' ')}`
          : '';
      }
      tile.dataset.frame = seat.frame ?? '';
      const art = tile.querySelector<HTMLElement>('.art');
      const general = seat.player.generalId;
      if (art) {
        syncGeneralCard(art, seat.player, general);
        const generalInfo = generalTooltip(seat.player);
        if (generalInfo) {
          const key = `general:${seat.player.seat}`;
          art.dataset.info = key;
          this.infoModels.set(key, generalInfo);
        }
      }
      const handCount = tile.querySelector<HTMLElement>('.hand-count-num');
      if (handCount) handCount.textContent = String(seat.player.handCount);
      const fan = tile.querySelector<HTMLElement>('.hand-fan');
      if (fan) fan.dataset.count = String(Math.max(0, Math.min(4, seat.player.handCount)));
      const equips = tile.querySelector<HTMLElement>('.equips');
      if (equips) renderEquips(equips, seat.player, this.infoModels);
      const judgeZone = tile.querySelector<HTMLElement>('.judge');
      if (judgeZone) renderJudges(judgeZone, seat.player, this.infoModels);
    }
  }

  private syncHand(view: TableView): void {
    // 键盘焦点保持：意图按钮也在手牌头里，点击后 render 重建表头，焦点还给同一意图钮
    const activeIntent = document.activeElement as HTMLElement | null;
    const focusIntent =
      activeIntent && this.handHeader.contains(activeIntent) && activeIntent.dataset.intent
        ? activeIntent.dataset.intent
        : undefined;
    this.handHeader.textContent = '';
    const label = document.createElement('span');
    label.className = 't';
    // phase43：手牌行只含真实手牌；虚拟候选只在横幅预览，装备只在底栏原槽
    label.textContent = handHeaderText(view.hand);
    this.handHeader.append(label);
    // phase43：连环等「同源多意图」专用分支（使用【铁索连环】/重铸）。普通单意图技能不渲染任何按钮。
    for (const option of view.viewAsIntents ?? []) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `intentbtn${option.pressed ? ' pressed' : ''}`;
      btn.dataset.intent = option.intent;
      btn.textContent = option.label;
      btn.title = option.pressed ? `${option.label}：已选中` : `选择${option.label}`;
      btn.setAttribute('aria-pressed', option.pressed ? 'true' : 'false');
      btn.addEventListener('click', () => this.callbacks.onViewAsIntent(option.intent));
      this.handHeader.append(btn);
    }
    if (focusIntent) {
      this.handHeader.querySelector<HTMLElement>(`.intentbtn[data-intent="${focusIntent}"]`)?.focus({ preventScroll: true });
    }

    // 按牌 id 复用已有节点：只增删差集，已存在的原地改类名（选择状态与键盘焦点因此不会被冲掉）
    const wanted = new Map(view.hand.map((entry) => [entry.card.id, entry]));
    const existing = new Map<number, HTMLElement>();
    for (const node of [...this.hand.children]) {
      const id = Number((node as HTMLElement).dataset.card);
      if (wanted.has(id)) existing.set(id, node as HTMLElement);
      else node.remove();
    }
    for (const entry of view.hand) {
      let node = existing.get(entry.card.id);
      if (!node) {
        node = el('div', 'c');
        node.dataset.card = String(entry.card.id);
        // phase49 M2：实体手牌容器装真实原版大牌面 img（不裁切/滤镜/改色）；缺图只回退一次原 card 面。
        const faceImg = document.createElement('img');
        faceImg.className = 'real-face';
        faceImg.alt = '';
        faceImg.draggable = false;
        faceImg.src = cardFaceSrc(entry.card.objectName);
        let fellBack = false;
        faceImg.addEventListener('error', () => {
          if (fellBack) return;
          fellBack = true;
          faceImg.src = CARD_FACE_SRC(entry.card.objectName);
        });
        node.append(faceImg);
        node.title = cardLabel(entry.card);
        // phase41：实体手牌直接叠印真实花色符号 + 中文花色名 + 标准点数（卡图是通用牌型图，没有实体牌面角标）。
        // phase43：手牌行只可能有实体牌（虚拟候选不克隆），所有节点都带牌面标识。
        const mark = cardFaceMark(entry.card);
        if (mark) {
          node.classList.add('has-suit-mark');
          const markNode = el('span', `suit-mark tone-${mark.tone}`);
          markNode.dataset.suit = mark.suit;
          markNode.dataset.rank = mark.rank;
          markNode.dataset.tone = mark.tone;
          markNode.setAttribute('aria-hidden', 'true');
          const sym = el('span', 'sm-sym');
          sym.textContent = mark.symbol;
          const suitName = el('span', 'sm-name');
          suitName.textContent = mark.suitName;
          const rank = el('span', 'sm-rank');
          rank.textContent = mark.rank;
          markNode.append(sym, suitName, rank);
          node.append(markNode);
        }
        node.addEventListener('click', () => this.callbacks.onCard(entry.card.id));
        node.addEventListener('contextmenu', (event) => {
          event.preventDefault();
          this.callbacks.onCardConfirm(entry.card.id);
        });
        // phase43：手牌节点原本是非聚焦 div；可交互时补 role=button / Tab 聚焦 / Enter、Space 切换。
        // 监听随持久节点只挂一次（节点按牌 id 复用，不随 sync 重建）。
        node.addEventListener('keydown', (event) => {
          if (event.key !== 'Enter' && event.key !== ' ') return;
          event.preventDefault();
          this.callbacks.onCard(entry.card.id);
        });
        this.hand.append(node);
      }
      const interactive = entry.selectable || entry.selected;
      node.classList.toggle('selectable', entry.selectable);
      node.classList.toggle('selected', entry.selected);
      node.classList.toggle('blocked', !interactive);
      node.tabIndex = interactive ? 0 : -1;
      if (interactive) {
        node.setAttribute('role', 'button');
        node.setAttribute('aria-pressed', entry.selected ? 'true' : 'false');
      } else {
        node.removeAttribute('role');
        node.removeAttribute('aria-pressed');
      }
      const mark = cardFaceMark(entry.card);
      const face = mark ? ` ${mark.suitName}${mark.rank}` : '';
      node.setAttribute(
        'aria-label',
        `${cardLabel(entry.card)}${face}${entry.selected ? '，已选' : entry.selectable ? '，可选' : '，不可选'}`,
      );
    }
  }

  private syncSkillDock(view: TableView): void {
    // 键盘焦点保持：按 Enter/Space 触发按钮后 render 会重建 dock（按钮是焦点所在），
    // 先记下 data-skill，重建后把焦点还给同一个技能钮，才能连续用键盘退出/切换。
    const active = document.activeElement as HTMLElement | null;
    const focusSkill =
      active && this.skillDock.contains(active) && active.dataset.skill ? active.dataset.skill : undefined;
    this.skillDock.textContent = '';
    for (const sk of view.skillButtons) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `skillbtn r4skill ${sk.action}${sk.pressed === true ? ' pressed' : ''}${sk.enabled ? '' : ' is-disabled'}`;
      btn.dataset.skill = sk.skill;
      btn.dataset.skillAction = sk.action;
      btn.textContent = sk.label;
      // phase51：技能按钮不再挂原生 title（否则与自定义纸签叠成两层提示）；完整技能+可用性仍在 aria-label。
      btn.setAttribute('aria-label', `${sk.label}：${sk.description}。${sk.reason}`);
      btn.setAttribute('aria-disabled', sk.enabled ? 'false' : 'true');
      if (sk.action === 'viewAs') btn.setAttribute('aria-pressed', sk.pressed === true ? 'true' : 'false');
      btn.tabIndex = sk.enabled ? 0 : -1;
      const key = `skill:${sk.skill}`;
      btn.dataset.info = key;
      this.infoModels.set(key, skillButtonTooltip(sk));
      btn.addEventListener('click', () => {
        if (!sk.enabled) return;
        this.callbacks.onSkill(sk.skill);
      });
      // phase51：键盘 Tab 聚焦可用技能钮时显示同一张紧凑纸签；失焦隐藏（悬停仍走 stage 委托）。
      btn.addEventListener('focus', () => {
        this.showSkillTip(this.infoModels.get(key) ?? skillButtonTooltip(sk), btn);
      });
      btn.addEventListener('blur', () => this.tooltip?.hide());
      this.skillDock.append(btn);
    }
    if (focusSkill) {
      this.skillDock.querySelector<HTMLElement>(`.skillbtn[data-skill="${focusSkill}"]`)?.focus({ preventScroll: true });
    }
  }

  private syncSelf(view: TableView): void {
    const selfSeatView = view.seats.find((seat) => seat.player.seat === this.humanSeat);
    if (!selfSeatView) return;
    const human: PlayerView = selfSeatView.player;
    // 人类自己的回合：看板亮起来（对手的回合另有座位上的 `playing` 框）
    this.selfbar.classList.toggle('acting', view.turnSeat === human.seat);
    syncGeneralCard(this.selfCard, human, human.generalId);
    this.selfbar.classList.toggle('facedown', human.faceDown === true);
    this.selfbar.classList.toggle('chained', human.chained === true);
    const selfGeneralInfo = generalTooltip(human);
    if (selfGeneralInfo) {
      const key = `general:${human.seat}`;
      this.selfCard.dataset.info = key;
      this.infoModels.set(key, selfGeneralInfo);
    } else {
      delete this.selfCard.dataset.info;
    }
    // 人类坐哪一号位在界面上本来看不出来（他在看板里，不在座次里）——标出来便于核对与排查
    this.selfbar.dataset.seat = String(human.seat);
    // 自己的身份已在下方 infobar 明文显示；父容器不再挂原生 title，避免与悬停信息卡叠显。
    this.selfbar.removeAttribute('title');
    // 自己能否被选为目标（1v1 借刀杀人的第二目标）：样式与对手座位一致
    const selfSeat = view.seats.find((seat) => seat.player.seat === human.seat);
    this.selfbar.classList.toggle('selectable', selfSeat?.selectable === true);
    this.selfbar.classList.toggle('targeted', selfSeat?.targeted === true);

    // phase43：syncSelf 每帧重建 .infobar；先记下焦点所在的交互装备槽（data-slot-key），
    // 重建后把焦点还给同一槽——键盘 Enter/Space 选牌后焦点不丢，监听随新节点只绑一次、不叠加。
    const activeElement = document.activeElement as HTMLElement | null;
    const focusSlot =
      activeElement && this.infobar.contains(activeElement) && activeElement.dataset
        ? activeElement.dataset.slotKey
        : undefined;
    this.infobar.textContent = '';
    if (view.selfIdentity) {
      const selfIdentity = view.selfIdentity;
      const badge = el('div', `self-identity role-${selfIdentity.role}`);
      badge.id = 'selfIdentity';
      badge.dataset.role = selfIdentity.role;
      badge.title = selfIdentity.title;
      badge.setAttribute('aria-label', `${selfIdentity.label}（仅自己可见）`);
      const cap = el('span', 'si-label');
      cap.textContent = '你的身份：';
      const val = el('span', 'si-role');
      val.textContent = selfIdentity.text;
      badge.append(cap, val);
      this.infobar.append(badge);
    } else {
      this.infobar.append(tag(`你的身份：${roleLabel(human.role ?? undefined)}`));
    }
    // phase49 M2：牌外勾玉/体力行退出主牌桌；唯一动态气血显示在原版整卡内的 .hp-hud。
    const info = el('div', 'info');
    const equipLine = el('div', 'line');
    equipLine.append(tag('装备'));
    for (const slot of EQUIP_SLOTS) {
      const slotNode = el('div', 'slot');
      slotNode.dataset.slot = slot;
      const card = human.equips.find((equip) => equip.slot === slot)?.card;
      if (card) {
        const img = document.createElement('img');
        img.src = equipFaceSrc(card.objectName);
        img.alt = cardLabel(card);
        img.draggable = false;
        img.addEventListener('error', () => { img.src = EQUIP_FALLBACK_SRC(card.objectName); }, { once: true });
        const key = `equip:${human.seat}:${slot}`;
        slotNode.dataset.info = key;
        this.infoModels.set(key, equipmentTooltip(card.objectName));
        // phase43：当前询问（成本弃牌 / 响应选源 / ViewAs 模式）把这张装备当候选时，原位标记
        // eligible/selected/blocked；未参与的槽保持原样、不可点。装备区真实牌不再克隆进手牌行。
        const state = view.equipStates?.[slot];
        const activate = (): void => {
          slotNode.setAttribute('role', 'button');
          slotNode.tabIndex = 0;
          slotNode.dataset.slotKey = slot;
          slotNode.addEventListener('click', (event) => {
            event.stopPropagation();
            this.callbacks.onEquipClick(card.id, card.objectName);
          });
          slotNode.addEventListener('keydown', (event) => {
            if (event.key !== 'Enter' && event.key !== ' ') return;
            event.preventDefault();
            event.stopPropagation();
            this.callbacks.onEquipClick(card.id, card.objectName);
          });
        };
        if (state) {
          slotNode.classList.toggle('equip-eligible', state.selectable && !state.selected);
          slotNode.classList.toggle('equip-selected', state.selected);
          slotNode.classList.toggle('equip-blocked', !state.selectable && !state.selected);
          slotNode.setAttribute('aria-pressed', state.selected ? 'true' : 'false');
          if (state.selectable) {
            slotNode.setAttribute(
              'aria-label',
              `${cardLabel(card)}（装备区）：${state.selected ? '已选，点击取消' : '合法牌，点击选择'}`,
            );
            activate();
          } else {
            slotNode.setAttribute('aria-label', `${cardLabel(card)}（装备区）：当前不可选`);
          }
        } else if (card.objectName === 'Spear') {
          // 丈八蛇矛入口保留 R4 习惯：点自己底栏武器进入原位选牌模式；模式中再点退出
          slotNode.dataset.weapon = 'Spear';
          const actionable = view.weaponCanArm === true || view.weaponMode === true;
          slotNode.classList.toggle('weapon-action', actionable);
          slotNode.classList.toggle('weapon-armed', view.weaponMode === true);
          if (actionable) {
            slotNode.setAttribute('aria-pressed', view.weaponMode === true ? 'true' : 'false');
            slotNode.setAttribute(
              'aria-label',
              view.weaponMode === true
                ? '丈八蛇矛：选牌模式进行中，点击退出'
                : '丈八蛇矛：点击进入原位选牌模式（两张手牌当【杀】）',
            );
            activate();
          }
        }
        slotNode.append(img);
      } else {
        slotNode.append(el('div', 'empty'));
      }
      equipLine.append(slotNode);
    }
    info.append(equipLine);
    const judgeLine = el('div', 'line');
    judgeLine.append(tag('判定'));
    for (const card of human.judgeZone) {
      // 虚拟延时锦囊（兵粮寸断等）没有专属延时小图：用服务端投影的 subcardViews[0] 普通卡图作图标
      const img = document.createElement('img');
      const sub = card.id < 0 ? card.subcardViews?.[0] : undefined;
      img.src = sub ? CARD_FACE(sub.objectName) : `/assets/image/delay/${card.objectName}.png`;
      img.alt = cardLabel(card);
      const key = `judge:${human.seat}:${card.id}`;
      img.dataset.info = key;
      this.infoModels.set(key, judgmentTooltip(card.objectName));
      judgeLine.append(tappedJudgeNode(img));
    }
    info.append(judgeLine);
    this.infobar.append(info);
    if (focusSlot) {
      this.infobar.querySelector<HTMLElement>(`.slot[data-slot-key="${focusSlot}"]`)?.focus({ preventScroll: true });
    }
    // 人类自己的武将牌朝向（翻面，批次 7）
    if (human.faceDown) this.infobar.append(tag('武将牌：背面（下次回合翻回正面并跳过该回合）'));
    // 横置/不屈（批次 8）公开状态
    if (human.chained) this.infobar.append(tag('武将牌：横置（铁索连环）'));
    if (human.buqu.length) {
      this.infobar.append(tag(`不屈牌（武将牌上）：${human.buqu.map((card) => cardLabel(card)).join('、')}`));
    }

    this.syncSkillDock(view);
    this.confirmButton.disabled = !view.confirmEnabled;
    this.cancelButton.disabled = !view.cancelEnabled;
    // 主操作纸签：普通确认/取消，自己的出牌阶段在没有待确认选择时把取消语境写成「结束出牌」。
    const playingTurn = view.turnSeat === human.seat && (view.subtitle ?? '').includes('出牌阶段');
    this.confirmButton.textContent = '确认';
    this.confirmButton.title = view.confirmEnabled ? '确认当前选择' : '当前没有可确认的选择';
    this.cancelButton.textContent = playingTurn && !view.confirmEnabled ? '结束出牌' : '取消';
    // forced 选牌等不可取消的询问：取消钮置灰，悬停说明原因
    this.cancelButton.title = view.cancelEnabled ? (this.cancelButton.textContent === '结束出牌' ? '结束你的出牌阶段' : '取消当前询问') : '当前询问不可取消（强制选择）';
    // 旧相位位图退出主舞台（M2）；阶段文字仍由中央 subtitle/banner 权威显示，不请求 phase PNG。
    this.phaseIcon.removeAttribute('src');
    this.phaseIcon.style.display = 'none';
  }

  /** 终局/断线遮罩打开前先收起中央选牌舞台并撤掉纸雾（防止残留在揭示层下方）。 */
  private closeCentralPick(): void {
    this.centralPick?.render(undefined);
    this.stage.classList.remove('central-active');
    this.center.classList.remove('hint-direct');
    this.stage.querySelector<HTMLElement>('.table')?.removeAttribute('inert');
  }

  /**
   * phase49 M3：中央选牌 / 五谷明牌舞台。只在有模型时显示；舞台加 `.central-active` 由 CSS
   * 淡化/锁住底层手牌/技能/确认取消，右侧日志栏是 #app 的兄弟列，不受影响。
   */
  private syncCentralPick(pick: CentralPickModel | undefined): void {
    const active = pick !== undefined;
    this.stage.classList.toggle('central-active', active);
    this.center.classList.toggle('grace-open', pick?.scene === 'grace');
    // 选牌期间整张底色牌桌 inert：鼠标/键盘/读屏都退到底层；日志栏是 #app 兄弟列不受影响。
    const tableRoot = this.stage.querySelector<HTMLElement>('.table');
    if (tableRoot) tableRoot.toggleAttribute('inert', active);
    this.centralPick.render(pick);
  }

  /**
   * 中央出牌区。**按序号增量更新**：序号没变就不重建节点——否则任何一条无关通知
   * （摸牌、阶段切换）都会让牌节点重建，动画重播、点击状态丢失。
   */
  private syncCenter(view: TableView): void {
    this.subtitle.textContent = view.subtitle ?? '';
    this.stageTitle.textContent = view.phaseTitle ?? '';
    this.stageTitle.hidden = !view.phaseTitle;
    // 有真实出牌展示时让牌面当主角；中央大字/提示退回，不压原版大牌。
    this.center.classList.toggle('has-played', view.played.length > 0);
    this.played.classList.toggle('multi', view.played.length >= 2);

    const seq = view.played.at(-1)?.seq ?? -1;
    if (seq !== this.playedSeq) {
      this.playedSeq = seq;
      this.played.textContent = '';
      for (const entry of view.played) {
        const node = el('div', 'pc');
        node.dataset.seq = String(entry.seq);
        node.classList.add(entry.kind);
        // 只有新出现的牌才播放入场动画；被响应的旧主牌重绘时不重播（phase38）
        if (!this.knownSeqs.has(entry.seq)) {
          node.classList.add('enter');
          node.classList.add(entry.fromSeat === this.humanSeat ? 'from-self' : 'from-other');
        }
        const face = document.createElement('img');
        face.className = 'face';
        // 大牌图不全（实测缺 `Blade`/`Halberd`）——已知缺失直接回退普通卡面；其它意外缺图仍由 onerror 兜底一次
        let fallback = false;
        face.addEventListener('error', () => {
          if (fallback) return;
          fallback = true;
          face.src = CARD_FACE(faceObject);
        });
        // 虚拟转化牌（兵粮寸断/铁索连环/火攻）没有自己的卡图：用 subcardViews[0] 的牌面
        const faceObject = entry.card.id < 0 && entry.subcards?.length
          ? entry.subcards[0]!.objectName
          : entry.card.objectName;
        face.src = cardFaceSrc(faceObject);
        const dir = el('div', 'dir');
        const text = describeUse({ seat: entry.fromSeat, name: entry.fromName }, entry.targets);
        dir.textContent = entry.kind === 'respond' ? `响应 · ${text}` : text;
        node.append(face, dir);
        this.played.append(node);
      }
      this.knownSeqs = new Set(view.played.map((entry) => entry.seq));
    }

    const judged = view.effect?.kind === 'judge' ? view.effect : undefined;
    // 判定亮牌期间动作区只给判定框；出牌展示让位（`.center.judging .playzone { visibility:hidden }`）
    this.center.classList.toggle('judging', !!judged);
    this.judgeBox.textContent = '';
    if (!judged) {
      this.judgeBox.style.display = 'none';
      return;
    }
    this.judgeBox.style.display = '';
    if (judged.judge?.card) {
      const face = document.createElement('img');
      face.className = 'face';
      face.src = CARD_FACE(judged.judge.card.objectName);
      this.judgeBox.append(face);
    }
    const label = el('div', 'result');
    label.textContent = judged.text;
    this.judgeBox.append(label);
  }

  /** 底部提示条：等谁、等什么。文本不变就不重建（倒计时条因此不会重播） */
  private syncBanner(banner: BannerView | undefined): void {
    if (!banner) {
      this.banner.className = 'banner';
      this.bannerText.textContent = '';
      this.syncTimerNodes('', undefined);
      this.bannerBar.style.display = 'none';
      this.bannerKey = '';
      this.center.classList.remove('hint-direct');
      this.measureBannerLines();
      return;
    }
    this.banner.className = `banner open ${banner.tone}${banner.variant ? ` ${banner.variant}` : ''}`;
    // phase49 M3 §3.3.1：普通 play/use-card 直选轻提示时收起大号「出牌阶段」，让牌桌与原牌当主角。
    this.center.classList.toggle('hint-direct', banner.variant === 'direct');
    if (this.bannerText.textContent !== banner.text) {
      this.bannerText.textContent = banner.text;
    }
    // phase44：时限文案独立更新（有限：每秒递减的「剩余 N 秒」；不限时：「不限时」，无进度条）
    this.syncTimerNodes(banner.countdownLabel ?? '', banner.countdownMs);
    // 只在**换了一条询问**时重播：人类选牌时每一步都会 sync，重播会让倒计时看起来
    // 永远满格，与 `HumanAgent` 的真实计时脱节。时限总长也进 key：换档/换询问必重播。
    const key = banner.countdownMs ? `${banner.tone}|${banner.text}|${banner.countdownMs}` : '';
    if (banner.countdownMs && key !== this.bannerKey) {
      this.bannerBar.style.display = '';
      this.bannerBar.style.animation = 'none';
      // 强制回流一次，让同一元素上的动画能重播
      void this.bannerBar.offsetWidth;
      this.bannerBar.style.animation = `countdown ${banner.countdownMs}ms linear forwards`;
    } else if (!banner.countdownMs) {
      this.bannerBar.style.display = 'none';
    }
    this.bannerKey = key;
    this.measureBannerLines();
  }

  /**
   * phase49 M3b：提示条换行数只作排版标记（---m3-lines 写在 .table 上，CSS 据此把中央大字/出牌叠层上移），
   * 不改文案、计时、class、ARIA；非浏览器布局环境（无 getClientRects）或空文本按单行处理。
   */
  private measureBannerLines(): void {
    const host = this.banner.parentElement;
    if (!host) return;
    if (!this.banner.classList.contains('open')) {
      delete this.banner.dataset.lines;
      host.style.removeProperty('--m3-lines');
      return;
    }
    // 内联 .text 的包围盒高度覆盖全部行盒：行数 = 高 / 行高（getClientRects 在部分内联片段只回流出一项）。
    let lines = 1;
    if (typeof this.bannerText.getBoundingClientRect === 'function' && typeof getComputedStyle === 'function') {
      const height = this.bannerText.getBoundingClientRect().height;
      const lineHeight = parseFloat(getComputedStyle(this.bannerText).lineHeight);
      lines = bannerLineCount(height, lineHeight);
    }
    if (lines > 1) {
      this.banner.dataset.lines = String(lines);
      host.style.setProperty('--m3-lines', String(lines));
    } else {
      delete this.banner.dataset.lines;
      host.style.removeProperty('--m3-lines');
    }
  }

  /** phase44：底部提示条与全屏选择面板同步同一份时限文案；不限时只有文字、没有 countdownMs/进度条 */
  private syncTimerNodes(label: string, countdownMs: number | undefined): void {
    const kind = countdownMs ? 'finite' : label ? 'unlimited' : 'none';
    for (const node of [this.bannerTimer, this.chooserTimer]) {
      if (!node) continue;
      if (node.textContent !== label) node.textContent = label;
      node.hidden = label === '';
      node.dataset.timer = kind;
    }
  }

  /** 短暂效果：伤害/回复飘字 / 判定结论。挂在座位内部（祖先求交时会被跳过） */
  private syncEffect(view: TableView): void {
    for (const stale of [...this.stage.querySelectorAll('.float')]) stale.remove();
    // 上一帧的受击闪红/抖动也要清掉（对手 `.art` 或人类 `.gcard`）
    for (const hit of [...this.stage.querySelectorAll('.hit')]) hit.classList.remove('hit');
    const effect = view.effect;
    if (!effect) return;
    if (effect.kind === 'heal') {
      const host = this.anchorOf(effect.seat);
      if (!host) return;
      const node = el('div', 'float heal');
      node.textContent = effect.text;
      host.append(node);
      return;
    }
    // 判定由 `syncCenter` 画判定框，这里只处理伤害
    if (effect.kind !== 'damage') return;
    const host = this.anchorOf(effect.seat);
    if (!host) return;
    host.classList.add('hit');
    const node = el('div', 'float');
    node.textContent = effect.text;
    host.append(node);
  }

  /** 座位对应的锚点元素：自己看板上的武将卡，对手的座位立绘 */
  private anchorOf(seat: number): HTMLElement | undefined {
    if (seat === this.humanSeat) {
      return this.selfCard;
    }
    return this.tiles.get(seat)?.querySelector<HTMLElement>('.art') ?? undefined;
  }

  /**
   * 方向指示：从出牌者座位画一条弧到每个目标。
   *
   * 响应式舞台没有 transform：SVG viewBox 直接取舞台当前的屏幕像素尺寸，
   * 箭头坐标就是相对舞台左上角的像素差；线宽、内缩按界面单位 `fitScale()` 缩放。
   */
  private drawArrows(view: TableView): void {
    for (const node of [...this.arrowLayer.children]) {
      if (node.tagName !== 'defs') node.remove();
    }
    if (!view.arrows.length || this.chooser.classList.contains('open')) return;

    const stageRect = this.stage.getBoundingClientRect();
    if (!stageRect.width) return;
    this.arrowLayer.setAttribute('viewBox', `0 0 ${stageRect.width} ${stageRect.height}`);
    const unit = fitScale();
    const centerOf = (seat: number): { x: number; y: number } | undefined => {
      const host = this.anchorOf(seat);
      if (!host) return undefined;
      const rect = host.getBoundingClientRect();
      return {
        x: (rect.left + rect.right) / 2 - stageRect.left,
        y: (rect.top + rect.bottom) / 2 - stageRect.top,
      };
    };

    const NS = 'http://www.w3.org/2000/svg';
    for (const arrow of view.arrows) {
      if (arrow.from === arrow.to) continue;
      const from = centerOf(arrow.from);
      const to = centerOf(arrow.to);
      if (!from || !to) continue;
      const sx = from.x;
      const sy = from.y;
      const tx = to.x;
      const ty = to.y;
      const dx = tx - sx;
      const dy = ty - sy;
      const len = Math.hypot(dx, dy) || 1;
      // 两端各内缩一段，免得线头压在牌面上
      const inset = Math.min(64 * unit, len / 3);
      const x1 = sx + (dx / len) * inset;
      const y1 = sy + (dy / len) * inset;
      const x2 = tx - (dx / len) * inset;
      const y2 = ty - (dy / len) * inset;
      // 略弯的二次贝塞尔：控制点落在中垂线上
      const mx = (x1 + x2) / 2 - (dy / len) * 40 * unit;
      const my = (y1 + y2) / 2 + (dx / len) * 40 * unit;
      const path = document.createElementNS(NS, 'path');
      path.setAttribute('d', `M ${x1} ${y1} Q ${mx} ${my} ${x2} ${y2}`);
      path.setAttribute('class', 'arrow');
      path.setAttribute('pathLength', '1');
      path.setAttribute('marker-end', 'url(#arrow-head)');
      this.arrowLayer.append(path);
    }
  }
}

// ── 小工具 ──────────────────────────────────────────────────────────────────

function el(tagName: string, className = ''): HTMLElement {
  const node = document.createElement(tagName);
  if (className) node.className = className;
  return node;
}

function button(className: string): HTMLButtonElement {
  const node = document.createElement('button');
  node.type = 'button';
  node.className = className;
  return node;
}

function tag(text: string): HTMLElement {
  const node = el('span', 'tag');
  node.textContent = text;
  return node;
}

function pile(label: string, kind: string, role: 'draw' | 'discard'): HTMLElement {
  const node = el('div', `pile pile-${role}`);
  const back = el('div', kind);
  const name = document.createElement('b');
  name.textContent = label;
  node.append(back, name);
  return node;
}

/** phase49 M2：原版整卡 + 动态气血 HUD 的唯一 DOM 构建/增量入口（对手 .art 与人类 .selfCard 共用）。 */
function createHpMeter(): HTMLElement {
  const hud = el('div', 'hp-hud');
  hud.setAttribute('role', 'meter');
  hud.setAttribute('aria-label', '体力');
  hud.setAttribute('aria-valuemin', '0');
  hud.setAttribute('aria-valuemax', '0');
  hud.setAttribute('aria-valuenow', '0');
  hud.hidden = true;
  return hud;
}

function syncHpMeter(hud: HTMLElement, player: PlayerView): void {
  const model = describeHp(player);
  const maxKey = String(model.max);
  hud.className = `hp-hud${model.stateClass ? ` ${model.stateClass}` : ''}${model.hasBuqu ? ' has-buqu' : ''}`;
  hud.dataset.state = model.state;
  hud.dataset.hp = model.text;
  hud.setAttribute('role', 'meter');
  hud.setAttribute('aria-label', `${player.name} 体力`);
  hud.setAttribute('aria-valuemin', '0');
  hud.setAttribute('aria-valuemax', String(model.ariaValueMax));
  hud.setAttribute('aria-valuenow', String(model.ariaValueNow));
  hud.setAttribute('aria-valuetext', model.ariaValueText);
  if (hud.dataset.max !== maxKey || !hud.querySelector('.hp-count')) {
    // 只有权威上限变化（如主公 4→5 / 若愚上限+1）才增删槽节点；整张原版 img 是兄弟节点，从不参与重建。
    hud.dataset.max = maxKey;
    const parts: HTMLElement[] = [];
    for (const state of model.slots) {
      const slot = document.createElement('i');
      slot.className = `hp-slot ${state}`;
      slot.setAttribute('aria-hidden', 'true');
      parts.push(slot);
    }
    const divider = el('span', 'hp-divider');
    divider.setAttribute('aria-hidden', 'true');
    const count = el('span', 'hp-count');
    count.setAttribute('aria-hidden', 'true');
    count.textContent = model.text;
    parts.push(divider, count);
    hud.replaceChildren(...parts);
    return;
  }
  const slots = hud.querySelectorAll<HTMLElement>('.hp-slot');
  model.slots.forEach((state, index) => {
    const slot = slots[index];
    if (slot && slot.className !== `hp-slot ${state}`) slot.className = `hp-slot ${state}`;
  });
  const count = hud.querySelector<HTMLElement>('.hp-count');
  if (count && count.textContent !== model.text) count.textContent = model.text;
}

/** 原图只在 generalId 对应对象变化时换 src；不重建 img、不改 filter/opacity/尺寸。 */
function syncGeneralCard(container: HTMLElement, player: PlayerView, generalId: string | null): void {
  const img = container.querySelector<HTMLImageElement>('img.real-general');
  const hud = container.querySelector<HTMLElement>('.hp-hud');
  if (!img || !hud) return;
  if (!generalId) {
    img.hidden = true;
    hud.hidden = true;
    return;
  }
  const src = GENERAL_ART_SRC(generalId);
  if (img.getAttribute('src') !== src) img.setAttribute('src', src);
  img.hidden = false;
  hud.hidden = false;
  syncHpMeter(hud, player);
}

function renderEquips(container: HTMLElement, player: Pick<PlayerView, 'seat' | 'equips'>, info: Map<string, TooltipModel>): void {
  container.textContent = '';
  for (const slot of EQUIP_SLOTS) {
    const card = player.equips.find((equip) => equip.slot === slot)?.card;
    if (!card) continue;
    const img = document.createElement('img');
    // phase50：对手明置装备用原版整牌小图（Blade/Halberd 走无大图回退 card/），叠在武将卡左下作纸签。
    img.src = cardFaceSrc(card.objectName);
    img.alt = cardLabel(card);
    img.draggable = false;
    img.addEventListener('error', () => { img.src = CARD_FACE_SRC(card.objectName); }, { once: true });
    const key = `equip:${player.seat}:${slot}`;
    img.dataset.info = key;
    info.set(key, equipmentTooltip(card.objectName));
    container.append(img);
  }
}

/** 对手判定区：实体延时锦囊用 delay 小图；虚拟延时锦囊（兵粮寸断等）用其子牌卡面，原样素材只显示不处理。 */
function renderJudges(container: HTMLElement, player: Pick<PlayerView, 'seat' | 'judgeZone'>, info: Map<string, TooltipModel>): void {
  container.textContent = '';
  for (const card of player.judgeZone) {
    const img = document.createElement('img');
    const sub = card.id < 0 ? card.subcardViews?.[0] : undefined;
    img.src = sub ? CARD_FACE(sub.objectName) : `/assets/image/delay/${card.objectName}.png`;
    img.alt = cardLabel(card);
    const key = `judge:${player.seat}:${card.id}`;
    img.dataset.info = key;
    info.set(key, judgmentTooltip(card.objectName));
    container.append(tappedJudgeNode(img));
  }
}

/** R4：判定牌 DOM 包装为横置90°的横向小卡（纯 class/属性来自 r4-interactions.judgeTapAttrs） */
function tappedJudgeNode(img: HTMLImageElement): HTMLElement {
  const attrs = judgeTapAttrs();
  const wrap = document.createElement('span');
  wrap.className = attrs.className;
  wrap.dataset.orientation = attrs.orientation;
  wrap.append(img);
  return wrap;
}

/** 从人类的下一个座位起、按坐次数一圈——座位的顺序就是桌上的顺序 */
function orderFrom(players: readonly PlayerView[], humanSeat: number): PlayerView[] {
  const sorted = [...players].sort((a, b) => a.seat - b.seat);
  const index = sorted.findIndex((player) => player.seat === humanSeat);
  if (index < 0) return sorted;
  return [...sorted.slice(index + 1), ...sorted.slice(0, index)];
}
