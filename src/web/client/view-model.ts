import type {
  CardView,
  EquipSlotKey,
  PlayerView,
  PromptBody,
  PromptTimer,
  RoleKey,
  ViewerState,
} from '../../protocol';
import { cardLabel, cardName, kingdomLabel, revealGeneralSub, roleLabel } from '../../shared/names';
import { LOCAL_MARK_NOTE, localMarkLabel, selfGeneralSelected, type IdentityMarks, type LocalRoleMark } from './identity';
import { buildSkillDecisionDock, type SkillDecisionDockView } from './decision-dock';
import { buildGraceView, type GraceView } from './grace';
import { generalCandidateTooltip, generalEntry } from './info';
import type { TooltipModel } from './info';
import {
  canConfirmDraft,
  isPlayLike,
  selectableTargetSeats,
  type InteractionState,
} from './interaction';
import {
  deriveViewAsPlans,
  viewAsBannerText,
  viewAsIntentOptions,
  viewAsSourceUniverse,
  viewAsStatus,
  type ViewAsPickState,
  type ViewAsStatus,
} from './plans';
import { buildCentralPick, type CentralPickModel } from './pick';
import { startTimerAnchor, timerDisplay, type TimerDisplay } from './timers';
import { buildSkillButtons, canArmWeapon, type SkillButtonView } from './skills';
import type { ArrowView, EffectView, PlayedView } from './playback';
import type { ClientState, ConnectionPhase } from './store';

/**
 * phase46 B §4.7：store DTO + 交互草稿 + 回放反馈 + 静态目录 → 旧 Table / Chooser / Guanxing /
 * Reveal / Grace / Timer 的纯显示模型。不碰 DOM、不持 engine 活对象；C 的 ui/app 只读这里。
 */

export interface BannerView {
  readonly text: string;
  readonly tone: 'act' | 'danger';
  readonly countdownMs?: number;
  readonly countdownLabel?: string;
  /** phase49 M3 §3.3.1：普通 play/use-card 的直选轻提示（单行短句）；特殊 purpose/ViewAs 不设。 */
  readonly variant?: 'direct';
}

export interface HandView {
  readonly card: CardView;
  readonly selectable: boolean;
  readonly selected: boolean;
}

export interface EquipSlotState {
  readonly selectable: boolean;
  readonly selected: boolean;
}

export type IdentityBadgeKind = 'self' | 'lord' | 'revealed' | 'hidden';

/** 单个座位的身份徽章显示模型（phase48）；hidden 时 mark 是本地猜测，与官方公开视觉/语义严格区分。 */
export interface IdentityBadgeView {
  readonly seat: number;
  readonly kind: IdentityBadgeKind;
  /** 官方可见的真实角色（本人/主公/已揭晓）；hidden 时为 null */
  readonly role: RoleKey | null;
  /** 徽章可见文字：'主公' / '身份未知' / '标记：反贼' / '已揭晓：忠臣' 等 */
  readonly text: string;
  /** 本地猜测标记；仅 hidden 且已标记时非空 */
  readonly mark: LocalRoleMark | null;
  /** 是否可点击循环本地标记（只有仍未公开的对手座位） */
  readonly markable: boolean;
  readonly ariaLabel: string;
  readonly title: string;
}

/** 观察者自己的真实身份（仅自己可见；选将面板与看板共用） */
export interface SelfIdentityView {
  readonly role: RoleKey;
  readonly text: string;
  readonly label: string;
  readonly title: string;
}

/** 选将面板顶部的身份摘要：本人真实身份 + 公开主公（真人或电脑） */
export interface ChooserIdentityModel {
  readonly self: SelfIdentityView;
  readonly lordSeat: number;
  readonly lordName: string;
  readonly lordIsSelf: boolean;
  readonly lordLabel: string;
}

export interface SeatView {
  readonly player: PlayerView;
  readonly selectable: boolean;
  readonly targeted: boolean;
  readonly aimed?: boolean;
  readonly title?: string;
  readonly ordinal?: string;
  readonly frame?: 'playing' | 'responding' | 'sos';
  readonly identity: IdentityBadgeView;
}

export interface ViewAsIntentButton {
  readonly intent: 'use' | 'recast';
  readonly label: string;
  readonly pressed: boolean;
}

export interface TableView {
  readonly hand: readonly HandView[];
  readonly seats: readonly SeatView[];
  /** 观察者自己的真实身份大徽章（看板/手牌附近）；尚无权威身份时为 undefined */
  readonly selfIdentity?: SelfIdentityView;
  readonly confirmEnabled: boolean;
  readonly cancelEnabled: boolean;
  readonly played: readonly PlayedView[];
  /** phase49 M2：自己当前权威阶段的中央大字（出牌阶段等）；不替代 playback.subtitle 过程字幕。 */
  readonly phaseTitle?: string;
  readonly subtitle?: string;
  readonly banner?: BannerView;
  /** phase52：短技能发动询问进入右下决策签；此时 banner 缺省（同一询问不在中央重复显示）。 */
  readonly decisionDock?: SkillDecisionDockView;
  readonly turnSeat?: number;
  readonly arrows: readonly ArrowView[];
  readonly effect?: EffectView;
  readonly skillButtons: readonly SkillButtonView[];
  readonly weaponMode: boolean;
  readonly weaponCanArm: boolean;
  readonly equipStates: Readonly<Partial<Record<EquipSlotKey, EquipSlotState>>>;
  readonly viewAsIntents: readonly ViewAsIntentButton[];
  readonly grace?: GraceView;
  /** 有效发送后锁定（禁用确认/取消/选择/键盘再次提交），直到 INVALID_ANSWER 或 promptClosed/断开 */
  readonly submitting: boolean;
}

export interface ChooserOptionModel {
  readonly label: string;
  readonly sub?: string;
  readonly image?: string;
  readonly info?: TooltipModel;
  /** choice 的值 / choose-card 的 optionId / HIDDEN_HAND_OPTION 哨兵 */
  readonly value: string;
  /** phase49 M1：仅 general-lineup 候选携带；只读本机草稿，不提前发送 */
  readonly selected?: boolean;
}

export interface ChooserModel {
  readonly title: string;
  readonly options: readonly ChooserOptionModel[];
  readonly timer: TimerDisplay;
  /** 仅选将（general-selection）面板携带：本人身份 + 公开主公 */
  readonly identity?: ChooserIdentityModel;
  /** phase49 M1：general-selection 使用五张原版整卡的极简牌阵；其它 choice / choose-card 不带此字段 */
  readonly presentation?: 'general-lineup';
  /** 仅 general-lineup：本机草稿有效且未提交时确认可用 */
  readonly confirmEnabled?: boolean;
  /** 仅 general-lineup：已提交等待答复时全部候选与确认锁定 */
  readonly locked?: boolean;
}

export interface GuanxingCardModel {
  readonly optionId: string;
  readonly card: CardView;
  readonly label: string;
  readonly image: string;
  readonly index: number;
  readonly canUp: boolean;
  readonly canDown: boolean;
  readonly transferLabel: string;
}

export interface GuanxingColumnModel {
  readonly side: 'top' | 'bottom';
  readonly heading: string;
  readonly count: number;
  readonly cards: readonly GuanxingCardModel[];
}

export interface GuanxingModel {
  readonly title: string;
  readonly top: GuanxingColumnModel;
  readonly bottom: GuanxingColumnModel;
  readonly confirmLabel: string;
  readonly cancelLabel: string;
  readonly timer: TimerDisplay;
}

export interface RevealLineModel {
  readonly seat: number;
  readonly label: string;
  readonly sub: string;
  readonly image?: string;
}

export interface RevealModel {
  readonly title: string;
  readonly lines: readonly RevealLineModel[];
}

export interface FaultModel {
  readonly phase: 'disconnected' | 'protocol-error';
  readonly reason?: string;
  readonly text: string;
}

export interface ViewModel {
  readonly table: TableView;
  readonly reveal?: RevealModel;
  readonly chooser?: ChooserModel;
  readonly guanxing?: GuanxingModel;
  /** phase49 M3：中央选牌/五谷明牌模型（`#centralPick` 只读它渲染；无询问/终局/断线时缺省）。 */
  readonly pick?: CentralPickModel;
  readonly timer: TimerDisplay;
  readonly phase: ConnectionPhase;
  readonly epoch: number;
  readonly fault?: FaultModel;
  readonly submitting: boolean;
  /** InteractionController 的本地反馈（如 INVALID_ANSWER/INVALID_QUERY 后提示重试）；不进协议 */
  readonly notice?: string;
}

/** 手牌区标题文案：只数真实手牌（UI 行不再有虚拟/装备克隆） */
export function handHeaderText(hand: readonly HandView[]): string {
  return `手牌 ${hand.length}`;
}

/** 座位求助框（SOS）：只在真正处于濒死流程（dying 且 hp <= 0）；不屈存活 hp<=0 但 dying=false 不亮 SOS */
export function seatFrameFor(player: Pick<PlayerView, 'alive' | 'dying' | 'hp'>): 'sos' | undefined {
  return player.alive && player.dying === true && player.hp <= 0 ? 'sos' : undefined;
}

const ORDINAL = ['一', '二', '三', '四', '五', '六', '七'] as const;

/** 对手的中文序号：从自己下家起顺时针一、二、三……（自己不在里面） */
export function ordinalsFrom(viewer: Pick<ViewerState, 'players'>, selfSeat: number): Map<number, string> {
  const total = viewer.players.length;
  const step = (seat: number) => (seat - selfSeat + total) % total;
  const others = viewer.players.filter((player) => player.seat !== selfSeat).sort((a, b) => step(a.seat) - step(b.seat));
  return new Map(others.map((player, index) => [player.seat, ORDINAL[index] ?? String(index + 1)]));
}

/** 座位悬停的距离/攻击范围：只用服务端投影的派生值；任一缺失不显示（不读装备重算） */
export function seatTitle(player: Pick<PlayerView, 'seat' | 'alive' | 'distanceFromViewer'>, viewerSeat: number, viewerAttackRange: number | undefined): string {
  if (player.seat === viewerSeat || !player.alive) return '';
  if (player.distanceFromViewer === undefined || viewerAttackRange === undefined) return '';
  return `距离 ${player.distanceFromViewer} · 你的攻击范围 ${viewerAttackRange}`;
}

export function timerPropsFor(display: TimerDisplay): Pick<BannerView, 'countdownMs' | 'countdownLabel'> {
  if (display.mode === 'finite') {
    return {
      ...(display.countdownMs !== undefined ? { countdownMs: display.countdownMs } : {}),
      ...(display.countdownLabel !== undefined ? { countdownLabel: display.countdownLabel } : {}),
    };
  }
  if (display.mode === 'unlimited') {
    return display.countdownLabel !== undefined ? { countdownLabel: display.countdownLabel } : {};
  }
  return {};
}

function timerFor(active: { readonly timer: PromptTimer; readonly shownAt?: number } | undefined, now: number): TimerDisplay {
  if (!active) return timerDisplay(undefined, now);
  return timerDisplay(startTimerAnchor(active.timer, active.shownAt ?? now), now);
}

function offeredOptions(prompt: PromptBody | undefined): readonly { readonly optionId: string; readonly card: CardView }[] {
  if (prompt?.kind === 'select-cards' || prompt?.kind === 'discard' || prompt?.kind === 'respond-card') return prompt.options;
  return [];
}

function multiSelectable(candidates: readonly number[], chosen: readonly number[], max: number, seat: number): boolean {
  if (!candidates.includes(seat)) return false;
  if (chosen.includes(seat)) return true;
  return chosen.length < max;
}

function buildChooser(prompt: PromptBody, display: TimerDisplay, draft?: InteractionState): ChooserModel | undefined {
  if (prompt.kind === 'choice') {
    const title = prompt.view.panelTitle ?? (prompt.skill === 'general-selection' ? '选择你的武将' : '请选择');
    const labels = prompt.view.choiceLabels ?? prompt.choices.map((choice) => ({ value: choice, label: choice }));
    if (prompt.skill === 'general-selection') {
      const chosen = draft?.generalSelection;
      const draftValid = chosen !== undefined && prompt.choices.includes(chosen);
      const locked = draft?.submitting === true;
      const options: ChooserOptionModel[] = labels.map((label) => {
        const entry = generalEntry(label.value);
        const selected = draftValid && label.value === chosen;
        if (!entry) return { label: label.label, value: label.value, selected };
        const info = generalCandidateTooltip(entry.objectName);
        return {
          label: label.label,
          sub: `${kingdomLabel(entry.kingdom)} · ${entry.maxHp} 体力`,
          image: `/assets/image/general/${entry.objectName}.jpg`,
          ...(info ? { info } : {}),
          value: label.value,
          selected,
        };
      });
      return {
        title,
        options,
        timer: display,
        presentation: 'general-lineup',
        confirmEnabled: draftValid && !locked,
        locked,
      };
    }
    const options: ChooserOptionModel[] = labels.map((label) => ({ label: label.label, value: label.value }));
    return { title, options, timer: display };
  }
  // phase49 M3：choose-card（含五谷与全部非五谷 reason）不再产旧全屏 chooser，改走中央选牌模型 pick。
  return undefined;
}

function buildGuanxing(prompt: Extract<PromptBody, { kind: 'guanxing' }>, draft: InteractionState, display: TimerDisplay): GuanxingModel {
  const gx = draft.guanxing ?? { top: prompt.cards.map((option) => option.optionId), bottom: [] };
  const byId = new Map(prompt.cards.map((option) => [option.optionId, option]));
  const column = (side: 'top' | 'bottom', heading: string, ids: readonly string[]): GuanxingColumnModel => {
    const cards: GuanxingCardModel[] = [];
    ids.forEach((optionId, index) => {
      const offered = byId.get(optionId);
      if (!offered) return;
      cards.push({
        optionId,
        card: offered.card,
        label: cardLabel(offered.card),
        image: `/assets/image/card/${offered.card.objectName}.png`,
        index,
        canUp: index > 0,
        canDown: index < ids.length - 1,
        transferLabel: side === 'top' ? '置底' : '置顶',
      });
    });
    return { side, heading, count: ids.length, cards };
  };
  return {
    title: `【观星】牌堆顶 ${prompt.cards.length} 张牌：置顶的牌按下列顺序依次摸到（第一张最先摸到），其余置底`,
    top: column('top', '牌堆顶', gx.top),
    bottom: column('bottom', '牌堆底', gx.bottom),
    confirmLabel: '确定排序',
    cancelLabel: '取消（原样全部置顶）',
    timer: display,
  };
}

function buildReveal(state: ClientState): RevealModel | undefined {
  const outcome = state.game.outcome;
  if (!outcome) return undefined;
  const roleBySeat = new Map(outcome.revealedRoles.map((entry) => [entry.seat, entry.role]));
  const viewer = state.game.viewer;
  const started = state.game.started;
  const nameOf = (seat: number): string =>
    viewer?.players.find((player) => player.seat === seat)?.name ??
    started?.players.find((player) => player.seat === seat)?.name ??
    `座位${seat}`;
  const title = `${outcome.winnerSeats.map(nameOf).join('、')} 胜`;
  let lines: RevealLineModel[];
  if (viewer) {
    lines = viewer.players.map((player) => {
      const role = roleBySeat.get(player.seat) ?? player.role ?? undefined;
      return {
        seat: player.seat,
        label: `${player.name}（${roleLabel(role)}）`,
        sub: revealGeneralSub(player),
        ...(player.generalId ? { image: `/assets/image/general/${player.generalId}.jpg` } : {}),
      };
    });
  } else {
    lines = (started?.players ?? []).map((player) => {
      const role = roleBySeat.get(player.seat);
      return {
        seat: player.seat,
        label: `${player.name}（${roleLabel(role)}）`,
        sub: '—',
      };
    });
  }
  return { title, lines };
}

function buildFault(state: ClientState): FaultModel | undefined {
  if (state.connection.phase === 'disconnected') {
    return {
      phase: 'disconnected',
      ...(state.connection.reason !== undefined ? { reason: state.connection.reason } : {}),
      text: '连接已断开，本局已结束，不会自动恢复',
    };
  }
  if (state.connection.phase === 'protocol-error') {
    return {
      phase: 'protocol-error',
      ...(state.connection.reason !== undefined ? { reason: state.connection.reason } : {}),
      text: '协议错误：服务端帧顺序异常，本局已停止',
    };
  }
  return undefined;
}

/**
 * 单个座位的身份徽章（phase48 纯派生）：
 * - self：本人真实角色（放大显示在看板，选将面板也显示）；
 * - lord：公开主公印章；revealed：阵亡/终局已公开的真实身份；
 * - hidden：中性「身份未知」，可带本地猜测「标记：X」；只有 hidden 且牌局进行中才 markable。
 */
export function buildSeatIdentity(
  player: Pick<PlayerView, 'seat' | 'name' | 'role' | 'isLord'>,
  viewerSeat: number,
  marks: IdentityMarks | undefined,
  outcomeRole: RoleKey | undefined,
  markableEnabled: boolean,
): IdentityBadgeView {
  const visibleRole: RoleKey | null = player.role ?? outcomeRole ?? (player.isLord ? 'lord' : null);
  if (player.seat === viewerSeat) {
    const text = visibleRole ? roleLabel(visibleRole) : '身份同步中';
    return {
      seat: player.seat,
      kind: 'self',
      role: visibleRole,
      text,
      mark: null,
      markable: false,
      ariaLabel: visibleRole ? `你的身份：${text}（仅自己可见）` : '你的身份尚在同步',
      title: visibleRole ? '你的真实身份（仅自己可见）' : '你的身份尚在同步',
    };
  }
  if (visibleRole === 'lord' || player.isLord) {
    return {
      seat: player.seat,
      kind: 'lord',
      role: 'lord',
      text: '主公',
      mark: null,
      markable: false,
      ariaLabel: `主公：${player.name}（公开身份，所有人可见）`,
      title: `主公：${player.name}。公开身份，所有人可见；不可修改。`,
    };
  }
  if (visibleRole !== null) {
    const label = roleLabel(visibleRole);
    return {
      seat: player.seat,
      kind: 'revealed',
      role: visibleRole,
      text: `已揭晓：${label}`,
      mark: null,
      markable: false,
      ariaLabel: `已揭晓真实身份：${player.name} 是${label}`,
      title: `已揭晓真实身份：${label}（${player.name}）；不可修改。`,
    };
  }
  const mark = marks?.[player.seat] ?? null;
  const markLabel = mark ? localMarkLabel(mark) : undefined;
  const text = mark ? `标记：${markLabel}` : '身份未知';
  // H48-02：只有 markable=true 才承诺可点击/循环；禁用态（选将面板/终局/其它阶段）为非动作语义。
  const ariaLabel = markableEnabled
    ? mark
      ? `${player.name}：身份未知。本地标记为${markLabel}；${LOCAL_MARK_NOTE}。点击循环切换：忠臣 → 反贼 → 内奸 → 无标记。`
      : `${player.name}：身份未知。点击添加本地标记：无标记 → 忠臣 → 反贼 → 内奸 → 无标记；${LOCAL_MARK_NOTE}。`
    : mark
      ? `${player.name}：身份未知。本地标记为${markLabel}；${LOCAL_MARK_NOTE}。当前不可切换。`
      : `${player.name}：身份未知。${LOCAL_MARK_NOTE}。当前阶段不可标记。`;
  const title = markableEnabled
    ? mark
      ? `${player.name}：本地标记：${markLabel}。${LOCAL_MARK_NOTE}。点击循环切换（忠臣 → 反贼 → 内奸 → 清除）`
      : `${player.name}：${LOCAL_MARK_NOTE}。点击循环标记：无标记 → 忠臣 → 反贼 → 内奸 → 无标记`
    : mark
      ? `${player.name}：本地标记：${markLabel}。${LOCAL_MARK_NOTE}。当前不可切换`
      : `${player.name}：${LOCAL_MARK_NOTE}。当前阶段不可标记`;
  return {
    seat: player.seat,
    kind: 'hidden',
    role: null,
    text,
    mark,
    markable: markableEnabled,
    ariaLabel,
    title,
  };
}

export function buildSelfIdentity(role: RoleKey | null): SelfIdentityView | undefined {
  if (role === null) return undefined;
  const text = roleLabel(role);
  return { role, text, label: `你的身份：${text}`, title: '你的真实身份（仅自己可见）' };
}

const TARGET_PHRASE: Readonly<Record<string, string>> = {
  slash: '请点选一名其他角色',
  dismantlement: '请点选一名其他角色',
  snatch: '请点选一名其他角色',
  duel: '请点选一名其他角色',
  indulgence: '请点选一名其他角色',
  fire_attack: '请点选一名有手牌的其他角色',
};

/**
 * phase49 M3 §3.3.1：普通 play/use-card 的直选轻提示（只做展示，不自动提交、不改答案路径）。
 * - 特殊 purpose（借刀/青龙/乱武）与 ViewAs 模式返回 undefined，继续用权威 askText/viewAsBannerText；
 * - 未选牌：一句轻提示；已选需目标牌：`牌名 · 请点选…`；目标已足可确认：提示显式确认/右键。
 */
export function directPlayHint(
  prompt: Extract<PromptBody, { kind: 'play' | 'use-card' }>,
  draft: InteractionState,
): string | undefined {
  if (prompt.purpose !== undefined) return undefined;
  if (draft.play.viewAs !== null) return undefined;
  const candidate = prompt.candidates.find((each) => each.optionId === draft.play.optionId);
  if (!candidate) {
    if (draft.submitting) return '已提交，等待服务端处理';
    if (prompt.kind === 'use-card') return '请选择要使用的牌';
    return prompt.activeSkills.length > 0 ? '出牌阶段 · 请选一张牌或发动技能' : '出牌阶段 · 请选一张牌';
  }
  const name = cardName(candidate.card.objectName);
  if (draft.submitting) return `${name} · 已提交，等待服务端处理`;
  if (!candidate.requiresTargets) return `${name} · 点确认或右键已选牌使用`;
  if (draft.play.targets.length >= candidate.minTargets && !draft.play.pendingQuery && canConfirmDraft(draft, prompt)) {
    return `${name} · 已选 ${draft.play.targets.length} 个目标，点确认或右键已选牌`;
  }
  const phrase = TARGET_PHRASE[candidate.card.objectName] ?? (candidate.minTargets > 1 ? `请点选 ${candidate.minTargets} 名目标` : '请点选一名合法角色');
  return `${name} · ${phrase}`;
}

/** 主入口：由 store 状态 + 交互草稿 + 单调 now 产出整套显示模型（纯函数） */
const PHASE_TITLES: Readonly<Record<string, string>> = {
  roundStart: '准备阶段', start: '准备阶段', judge: '判定阶段', draw: '摸牌阶段', play: '出牌阶段', discard: '弃牌阶段', finish: '结束阶段',
};

export function buildViewModel(state: ClientState, draft: InteractionState, now: number): ViewModel {
  const active = state.game.activePrompt;
  const request = active?.prompt;
  const display = timerFor(active, now);
  const viewer = state.game.viewer;
  const started = state.game.started;
  const viewerSeat = started?.viewerSeat ?? viewer?.players.find((player) => player.controller === 'human')?.seat ?? 0;
  const self = viewer?.players.find((player) => player.seat === viewerSeat);
  const playback = state.game.playback;

  const playLike = isPlayLike(request);
  const candidates = playLike ? request.candidates : [];
  const mode: ViewAsPickState | null = playLike && draft.play.viewAs !== null ? draft.play.viewAs : null;
  const plans = mode ? deriveViewAsPlans(candidates) : [];
  const status: ViewAsStatus | undefined = mode ? viewAsStatus(plans, mode) : undefined;
  const selectedOptionIds = draft.cards.selectedOptionIds;
  const offered = offeredOptions(request);

  const optionForCard = (cardId: number) => offered.find((option) => option.card.id === cardId);
  const selectedOptionForCard = (cardId: number): boolean =>
    offered.some((option) => option.card.id === cardId && selectedOptionIds.includes(option.optionId));

  const selectableNow = (cardId: number): boolean => {
    if (!request) return false;
    if (request.kind === 'select-cards') {
      const option = optionForCard(cardId);
      if (!option) return false;
      const selected = selectedOptionIds.includes(option.optionId);
      return selected || selectedOptionIds.length < request.max;
    }
    if (request.kind === 'discard') {
      const option = optionForCard(cardId);
      if (!option) return false;
      const selected = selectedOptionIds.includes(option.optionId);
      return selected || selectedOptionIds.length < request.count;
    }
    if (request.kind === 'respond-card') return optionForCard(cardId) !== undefined;
    if (playLike) return request.candidates.some((candidate) => candidate.card.id === cardId && !candidate.viewAs);
    return false;
  };

  const selectedPlayCardId = (() => {
    if (!playLike || !draft.play.optionId) return undefined;
    const candidate = request.candidates.find((each) => each.optionId === draft.play.optionId);
    return candidate?.card.id;
  })();

  const submitting = draft.submitting;
  // phase49 F49-01：活动草稿清掉后，已确认 pending 在无 active prompt 的等待窗继续叠「你·已选」；
  // 仅在当前仍是同一观察者、且无活动询问时使用；权威 taken 一出现即由 buildGraceView 优先接管。
  const pendingGrace = draft.confirmedGracePick;
  const pendingForGrace = request === undefined &&
    pendingGrace !== undefined &&
    state.game.grace !== undefined &&
    (pendingGrace.viewerSeat === undefined || pendingGrace.viewerSeat === viewerSeat)
    ? pendingGrace
    : undefined;
  const graceRequestId = active?.requestId ?? pendingForGrace?.requestId;
  const rawGrace = buildGraceView(state.game.grace, request, viewerSeat, graceRequestId, draft.graceOptimistic ?? pendingForGrace);
  const graceView = rawGrace && submitting
    ? { ...rawGrace, cards: rawGrace.cards.map((card) => ({ ...card, selectable: false })) }
    : rawGrace;
  // phase49 M3：中央选牌/五谷打开时底层手牌、装备、技能、底部确认/取消一律不可交互（app 用中央唯一确认）。
  const pickAllowed = state.game.outcome === undefined && state.connection.phase !== 'disconnected' && state.connection.phase !== 'protocol-error';
  const centralActive = pickAllowed && (request?.kind === 'choose-card' || (rawGrace !== undefined && request === undefined));
  const pickKind = request?.kind === 'choose-card' ? (request.reason === 'amazing_grace' ? 'grace' : 'card') : undefined;
  const selectedPick = pickKind !== undefined && draft.pick && draft.pick.kind === pickKind ? draft.pick.selected : undefined;
  const targetName = request?.kind === 'choose-card'
    ? (viewer?.players.find((player) => player.seat === request.targetSeat)?.name ?? '目标')
    : '目标';
  const centralPick = centralActive
    ? buildCentralPick({
        ...(request?.kind === 'choose-card' ? { prompt: request } : {}),
        ...(graceView ? { grace: graceView } : {}),
        ...(selectedPick !== undefined ? { selected: selectedPick } : {}),
        submitting,
        targetName,
        viewerSeat,
        ...(active ? { requestId: active.requestId } : pendingForGrace ? { requestId: pendingForGrace.requestId } : {}),
        ...(request?.kind === 'choose-card' && display.countdownLabel ? { timerLabel: display.countdownLabel, timerMode: display.mode } : {}),
      })
    : undefined;
  const pickActive = centralPick !== undefined;
  const hand: HandView[] = (viewer?.hand ?? []).map((card) => {
    if (mode && status) {
      const selected = status.picked.has(card.id);
      return { card, selectable: !pickActive && !submitting && (selected || status.eligible.has(card.id)), selected };
    }
    const selected = playLike ? selectedPlayCardId === card.id : selectedOptionForCard(card.id);
    return { card, selectable: !pickActive && !submitting && selectableNow(card.id), selected };
  });

  const equipStates: Partial<Record<EquipSlotKey, EquipSlotState>> = {};
  for (const equip of self?.equips ?? []) {
    const card = equip.card;
    if (mode && status) {
      const universe = viewAsSourceUniverse(plans, mode.skill);
      const selected = status.picked.has(card.id);
      if (!universe.has(card.id) && !selected) continue;
      equipStates[equip.slot] = { selectable: !pickActive && !submitting && (selected || status.eligible.has(card.id)), selected };
    } else if (request && (request.kind === 'discard' || request.kind === 'select-cards' || request.kind === 'respond-card')) {
      const option = optionForCard(card.id);
      if (!option) continue;
      const selected = selectedOptionIds.includes(option.optionId) || selectedOptionForCard(card.id);
      equipStates[equip.slot] = { selectable: !pickActive && !submitting && (selected || selectableNow(card.id)), selected };
    }
  }

  const targetSeats = selectableTargetSeats(draft, request);
  const chosenTargets = new Set(draft.play.targets);
  const chosenSeats = new Set(draft.selectedSeats);
  const ordinals = viewer ? ordinalsFrom(viewer, viewerSeat) : new Map<number, string>();
  const outcomeRoles = new Map<number, RoleKey>((state.game.outcome?.revealedRoles ?? []).map((row) => [row.seat, row.role]));
  const identityMarks = state.game.identityMarks;
  const selectionOpen = request?.kind === 'choice' && request.skill === 'general-selection';
  // S48-01：除进行中/未终局/非选将面板外，还须权威 ViewerState 中本人武将已选定（game-started 后）。
  const markableEnabled = state.connection.phase === 'playing' && state.game.outcome === undefined && !selectionOpen && selfGeneralSelected(self);
  const seats: SeatView[] = (viewer?.players ?? []).map((player) => {
    const selectable =
      request?.kind === 'choose-player'
        ? request.candidateSeats.includes(player.seat)
        : request?.kind === 'choose-players'
          ? multiSelectable(request.candidateSeats, draft.selectedSeats, request.max, player.seat)
          : targetSeats.has(player.seat);
    const targeted = request?.kind === 'choose-players' ? chosenSeats.has(player.seat) : chosenTargets.has(player.seat);
    const title = seatTitle(player, viewerSeat, viewer?.viewerAttackRange);
    const ord = ordinals.get(player.seat);
    const sos = seatFrameFor(player);
    const frame: SeatView['frame'] = sos ?? (player.seat === playback.turnSeat && player.seat !== viewerSeat ? 'playing' : undefined);
    return {
      player,
      selectable: !submitting && selectable,
      targeted,
      ...(playback.aimed.has(player.seat) ? { aimed: true } : {}),
      ...(title ? { title } : {}),
      ...(ord !== undefined ? { ordinal: ord } : {}),
      ...(frame !== undefined ? { frame } : {}),
      identity: buildSeatIdentity(player, viewerSeat, identityMarks, outcomeRoles.get(player.seat), markableEnabled),
    };
  });
  const selfRole: RoleKey | null = self
    ? (self.role ?? outcomeRoles.get(self.seat) ?? (self.isLord ? 'lord' : null))
    : null;
  const selfIdentity = buildSelfIdentity(selfRole);

  const matched = status?.matched;
  const viewText = mode && status && draft.play.viewAs
    ? viewAsBannerText(plans, draft.play.viewAs, {
        selectedTargets: draft.play.targets.length,
        confirmable: matched !== undefined && request !== undefined ? canConfirmDraft(draft, request) : false,
      })
    : '';
  const viewAsIntents: ViewAsIntentButton[] = mode && status && draft.play.viewAs
    ? viewAsIntentOptions(plans, draft.play.viewAs).map((option) => ({
        intent: option.intent,
        label: option.label,
        pressed: option.pressed,
      }))
    : [];

  const timerProps = timerPropsFor(display);
  // phase52：短技能发动询问改挂右下决策签；其余询问（含长段技能说明/选牌/出牌/五谷等）保持中央提示条原样。
  const decisionDock = request && active ? buildSkillDecisionDock(request, display, active.requestId) : undefined;
  let banner: BannerView | undefined;
  if (request) {
    if (mode && viewText) banner = { text: viewText, tone: 'act', ...timerProps };
    else if (isPlayLike(request)) {
      const hint = directPlayHint(request, draft);
      banner = hint !== undefined
        ? { text: hint, tone: 'act', variant: 'direct', ...timerProps }
        : { text: request.view.banner.text, tone: request.view.banner.tone, ...timerProps };
    } else if (!decisionDock) banner = { text: request.view.banner.text, tone: request.view.banner.tone, ...timerProps };
  }

  const rawSkillButtons = self ? buildSkillButtons(self, request, candidates, mode?.skill) : [];
  const skillButtons: SkillButtonView[] = rawSkillButtons.map((button) => {
    if (!button.enabled) return button;
    if (submitting) return { ...button, enabled: false, reason: '操作已提交，等待服务端回复', shortReason: '已提交，等待服务端回复' };
    if (pickActive) return { ...button, enabled: false, reason: '请先完成选牌', shortReason: '请先完成当前选牌' };
    return button;
  });

  const table: TableView = {
    hand,
    seats,
    ...(selfIdentity ? { selfIdentity } : {}),
    confirmEnabled: !pickActive && request ? canConfirmDraft(draft, request) : false,
    cancelEnabled: !pickActive && request !== undefined && request.view.cancelAllowed && !draft.submitting,
    played: playback.feed,
    ...(self && PHASE_TITLES[self.phase] ? { phaseTitle: PHASE_TITLES[self.phase] } : {}),
    ...(playback.subtitle ? { subtitle: playback.subtitle } : {}),
    ...(banner ? { banner } : {}),
    ...(decisionDock ? { decisionDock } : {}),
    ...(playback.turnSeat !== undefined ? { turnSeat: playback.turnSeat } : {}),
    arrows: playback.arrows,
    ...(playback.effect ? { effect: playback.effect } : {}),
    skillButtons,
    weaponMode: mode?.skill === 'Spear',
    weaponCanArm: !pickActive && !submitting && self ? canArmWeapon(self, request, candidates) : false,
    equipStates,
    viewAsIntents,
    ...(graceView ? { grace: graceView } : {}),
    submitting,
  };

  const reveal = buildReveal(state);
  let chooser = request && !reveal ? buildChooser(request, display, draft) : undefined;
  if (chooser && request?.kind === 'choice' && request.skill === 'general-selection' && selfIdentity && viewer) {
    const lord = viewer.players.find((player) => player.isLord || player.role === 'lord' || outcomeRoles.get(player.seat) === 'lord');
    if (lord) {
      chooser = {
        ...chooser,
        identity: {
          self: selfIdentity,
          lordSeat: lord.seat,
          lordName: lord.name,
          lordIsSelf: lord.seat === viewerSeat,
          lordLabel: lord.seat === viewerSeat ? '主公：你' : `主公：${lord.name}`,
        },
      };
    }
  }
  const guanxing = request?.kind === 'guanxing' && !reveal ? buildGuanxing(request, draft, display) : undefined;
  const fault = buildFault(state);

  return {
    table,
    ...(reveal ? { reveal } : {}),
    ...(chooser ? { chooser } : {}),
    ...(guanxing ? { guanxing } : {}),
    ...(centralPick ? { pick: centralPick } : {}),
    timer: display,
    phase: state.connection.phase,
    epoch: state.connection.epoch,
    ...(fault ? { fault } : {}),
    submitting,
    ...(draft.notice ? { notice: draft.notice } : {}),
  };
}
