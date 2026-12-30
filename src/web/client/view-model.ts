import type {
  CardView,
  EquipSlotKey,
  PlayerView,
  PromptBody,
  PromptTimer,
  ViewerState,
} from '../../protocol';
import { cardLabel, kingdomLabel, revealGeneralSub, roleLabel } from '../../shared/names';
import { HIDDEN_HAND_OPTION } from './answers';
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

export interface SeatView {
  readonly player: PlayerView;
  readonly selectable: boolean;
  readonly targeted: boolean;
  readonly aimed?: boolean;
  readonly title?: string;
  readonly ordinal?: string;
  readonly frame?: 'playing' | 'responding' | 'sos';
}

export interface ViewAsIntentButton {
  readonly intent: 'use' | 'recast';
  readonly label: string;
  readonly pressed: boolean;
}

export interface TableView {
  readonly hand: readonly HandView[];
  readonly seats: readonly SeatView[];
  readonly confirmEnabled: boolean;
  readonly cancelEnabled: boolean;
  readonly played: readonly PlayedView[];
  readonly subtitle?: string;
  readonly banner?: BannerView;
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
}

export interface ChooserModel {
  readonly title: string;
  readonly options: readonly ChooserOptionModel[];
  readonly timer: TimerDisplay;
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

function buildChooser(prompt: PromptBody, display: TimerDisplay): ChooserModel | undefined {
  if (prompt.kind === 'choice') {
    const title = prompt.view.panelTitle ?? (prompt.skill === 'general-selection' ? '选择你的武将' : '请选择');
    const labels = prompt.view.choiceLabels ?? prompt.choices.map((choice) => ({ value: choice, label: choice }));
    const options: ChooserOptionModel[] = labels.map((label) => {
      if (prompt.skill !== 'general-selection') return { label: label.label, value: label.value };
      const entry = generalEntry(label.value);
      if (!entry) return { label: label.label, value: label.value };
      const info = generalCandidateTooltip(entry.objectName);
      return {
        label: label.label,
        sub: `${kingdomLabel(entry.kingdom)} · ${entry.maxHp} 体力`,
        image: `/assets/image/general/${entry.objectName}.jpg`,
        ...(info ? { info } : {}),
        value: label.value,
      };
    });
    return { title, options, timer: display };
  }
  if (prompt.kind === 'choose-card' && prompt.reason !== 'amazing_grace') {
    const title = prompt.view.panelTitle ?? '选一张牌';
    const guzheng = prompt.reason === 'guzheng';
    const options: ChooserOptionModel[] = prompt.options.map((option) => ({
      label: cardLabel(option.card),
      sub: guzheng ? '弃牌堆里此阶段弃置的手牌（固政）' : '区域里的明牌',
      image: `/assets/image/card/${option.card.objectName}.png`,
      value: option.optionId,
    }));
    if (prompt.handCount > 0) {
      options.push({ label: '一张手牌', sub: `共 ${prompt.handCount} 张（暗牌）`, value: HIDDEN_HAND_OPTION });
    }
    return { title, options, timer: display };
  }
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

/** 主入口：由 store 状态 + 交互草稿 + 单调 now 产出整套显示模型（纯函数） */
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
  const hand: HandView[] = (viewer?.hand ?? []).map((card) => {
    if (mode && status) {
      const selected = status.picked.has(card.id);
      return { card, selectable: !submitting && (selected || status.eligible.has(card.id)), selected };
    }
    const selected = playLike ? selectedPlayCardId === card.id : selectedOptionForCard(card.id);
    return { card, selectable: !submitting && selectableNow(card.id), selected };
  });

  const equipStates: Partial<Record<EquipSlotKey, EquipSlotState>> = {};
  for (const equip of self?.equips ?? []) {
    const card = equip.card;
    if (mode && status) {
      const universe = viewAsSourceUniverse(plans, mode.skill);
      const selected = status.picked.has(card.id);
      if (!universe.has(card.id) && !selected) continue;
      equipStates[equip.slot] = { selectable: !submitting && (selected || status.eligible.has(card.id)), selected };
    } else if (request && (request.kind === 'discard' || request.kind === 'select-cards' || request.kind === 'respond-card')) {
      const option = optionForCard(card.id);
      if (!option) continue;
      const selected = selectedOptionIds.includes(option.optionId) || selectedOptionForCard(card.id);
      equipStates[equip.slot] = { selectable: !submitting && (selected || selectableNow(card.id)), selected };
    }
  }

  const targetSeats = selectableTargetSeats(draft, request);
  const chosenTargets = new Set(draft.play.targets);
  const chosenSeats = new Set(draft.selectedSeats);
  const ordinals = viewer ? ordinalsFrom(viewer, viewerSeat) : new Map<number, string>();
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
    };
  });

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
  let banner: BannerView | undefined;
  if (request) {
    if (mode && viewText) banner = { text: viewText, tone: 'act', ...timerProps };
    else banner = { text: request.view.banner.text, tone: request.view.banner.tone, ...timerProps };
  }

  const rawGrace = buildGraceView(state.game.grace, request, viewerSeat, active?.requestId, draft.graceOptimistic);
  const graceView = rawGrace && submitting
    ? { ...rawGrace, cards: rawGrace.cards.map((card) => ({ ...card, selectable: false })) }
    : rawGrace;
  const rawSkillButtons = self ? buildSkillButtons(self, request, candidates, mode?.skill) : [];
  const skillButtons: SkillButtonView[] = submitting
    ? rawSkillButtons.map((button) => (button.enabled ? { ...button, enabled: false, reason: '操作已提交，等待服务端回复' } : button))
    : rawSkillButtons;

  const table: TableView = {
    hand,
    seats,
    confirmEnabled: request ? canConfirmDraft(draft, request) : false,
    cancelEnabled: request !== undefined && request.view.cancelAllowed && !draft.submitting,
    played: playback.feed,
    ...(playback.subtitle ? { subtitle: playback.subtitle } : {}),
    ...(banner ? { banner } : {}),
    ...(playback.turnSeat !== undefined ? { turnSeat: playback.turnSeat } : {}),
    arrows: playback.arrows,
    ...(playback.effect ? { effect: playback.effect } : {}),
    skillButtons,
    weaponMode: mode?.skill === 'Spear',
    weaponCanArm: !submitting && self ? canArmWeapon(self, request, candidates) : false,
    equipStates,
    viewAsIntents,
    ...(graceView ? { grace: graceView } : {}),
    submitting,
  };

  const reveal = buildReveal(state);
  const chooser = request && !reveal ? buildChooser(request, display) : undefined;
  const guanxing = request?.kind === 'guanxing' && !reveal ? buildGuanxing(request, draft, display) : undefined;
  const fault = buildFault(state);

  return {
    table,
    ...(reveal ? { reveal } : {}),
    ...(chooser ? { chooser } : {}),
    ...(guanxing ? { guanxing } : {}),
    timer: display,
    phase: state.connection.phase,
    epoch: state.connection.epoch,
    ...(fault ? { fault } : {}),
    submitting,
    ...(draft.notice ? { notice: draft.notice } : {}),
  };
}
