import type {
  ChooseCardPrompt,
  ClientMessage,
  ErrorCode,
  ErrorRef,
  PromptBody,
  PromptKind,
  PromptTimer,
} from '../../protocol';

type TargetsFrame = {
  readonly queryId: string;
  readonly requestId: string;
  readonly optionId: string;
  readonly legalSeats: readonly number[];
};
import {
  HIDDEN_HAND_OPTION,
  answerInvoke,
  answerMessage,
  answerPass,
  cancelMessage,
  encodeActiveSkill,
  encodeCancelIntent,
  encodeCards,
  encodeChoice,
  encodeChooseCard,
  encodeGuanxing,
  encodeRespondCard,
  encodeSeat,
  encodeSeats,
  encodeUse,
} from './answers';
import { type GraceOptimistic, type GraceState } from './grace';
import {
  cardPickProtocolValue,
  hiddenHandKey,
  hiddenHandOrdinal,
  isHiddenHandKey,
  nextPickSelection,
  type PickDraft,
} from './pick';
import {
  deriveViewAsPlans,
  enterViewAs,
  setViewAsIntent,
  toggleViewAsPick,
  viewAsSourceUniverse,
  viewAsStatus,
  type ViewAsIntent,
  type ViewAsPickState,
  type ViewAsPlan,
  type ViewAsStatus,
} from './plans';

/**
 * DTO 驱动的交互草稿 reducer（phase46 B §4.4；store 之外的独立 UI 状态）。
 *
 * 所有选择都以当前 prompt 的 requestId + optionId / seat / value 表示：不持有 Card/Player 对象，
 * 不猜规则，不本地判合法目标（只用 queryTargets 的合法下一目标），不发送本地 fallback/托管。
 * 副作用（发送 ClientMessage / 生成 queryId）全部注入，便于 Node 单测。
 */

export interface ActivePrompt {
  readonly requestId: string;
  readonly prompt: PromptBody;
  readonly timer: PromptTimer;
}

export interface PendingQuery {
  readonly queryId: string;
  readonly requestId: string;
  readonly optionId: string;
  readonly prefix: readonly number[];
}

export interface TargetResult {
  readonly queryId: string;
  readonly requestId: string;
  readonly optionId: string;
  readonly prefix: readonly number[];
  readonly legalSeats: readonly number[];
}

export interface PlayDraft {
  readonly optionId?: string;
  readonly targets: readonly number[];
  readonly viewAs: ViewAsPickState | null;
  readonly pendingQuery?: PendingQuery;
  readonly targetResult?: TargetResult;
  /**
   * phase51：当前候选「空前缀」由服务端返回的合法目标全集（仅同一 optionId 有效，换牌/换请求/重查空前缀时更新）。
   * 只用于单目标牌已选 A 后直接换选 B 的服务端权威候选来源，不在客户端推演任何规则合法性。
   */
  readonly rootLegalSeats?: readonly number[];
}

export interface CardsDraft {
  readonly selectedOptionIds: readonly string[];
}

export interface GuanxingDraft {
  readonly top: readonly string[];
  readonly bottom: readonly string[];
}

/** 权威关闭帧的形状（与 store.game.lastPromptClosed 同构；只有 answered 允许保活已确认乐观）。 */
export interface PromptClosure {
  readonly requestId: string;
  readonly reason: 'answered' | 'timeout' | 'cancelled';
}

/**
 * phase49 F49-01：已确认的五谷乐观项（与活动草稿分离）。
 * confirm() 成功编码后写入；promptClosed(answered) 清活动草稿时保活，直到权威 grace.taken 接管或清场。
 */
export interface ConfirmedGracePick extends GraceOptimistic {
  readonly viewerSeat?: number;
}

export interface InteractionState {
  readonly requestId?: string;
  readonly promptKind?: PromptKind;
  /** 有效发送（answer/cancel/targets 查询除外）后置位；仅 INVALID_ANSWER / promptClosed / 断开 / 新 prompt 解除 */
  readonly submitting: boolean;
  readonly play: PlayDraft;
  readonly cards: CardsDraft;
  readonly selectedSeats: readonly number[];
  readonly guanxing?: GuanxingDraft;
  /**
   * phase49 M1：选将先选后确认的本机草稿（仅当前 requestId 有效）。
   * 点选/换选/再点取消只改它，不发协议；confirm() 才 encodeChoice 发一帧。
   * 新 prompt / promptClosed / reset / 断开 / 重开清空；INVALID_ANSWER 只解锁保留草稿可重试。
   */
  readonly generalSelection?: string;
  /** 五谷活动草稿的乐观提交（仅 UI 灰化；随活动草稿在 promptClosed / INVALID_ANSWER 清掉） */
  readonly graceOptimistic?: GraceOptimistic;
  /**
   * 已确认的五谷乐观项，独立于活动草稿保活：仅 promptClosed(reason='answered') 后保留，
   * 权威 grace.taken 接管/他人选走/牌池消失/reset/断开/终局/新局/INVALID_ANSWER/STALE 时清。
   */
  readonly confirmedGracePick?: ConfirmedGracePick;
  /**
   * phase49 M3：中央选牌本机草稿（非五谷 choose-card 与五谷共用；仅当前 requestId 有效）。
   * 点选/换选/再点取消/清高亮只改它，零协议帧；confirm() 才发唯一一帧 encodeChooseCard。
   * 新 prompt / promptClosed / reset / 断开 / 终局清空；INVALID_ANSWER 保留草稿可重试。
   */
  readonly pick?: PickDraft;
  readonly notice?: string;
}

export function createInteractionState(): InteractionState {
  return {
    submitting: false,
    play: { targets: [], viewAs: null },
    cards: { selectedOptionIds: [] },
    selectedSeats: [],
  };
}

function freshDraftFor(prompt: PromptBody): InteractionState {
  const base = createInteractionState();
  if (prompt.kind === 'guanxing') {
    return {
      ...base,
      guanxing: { top: prompt.cards.map((option) => option.optionId), bottom: [] },
    };
  }
  if (prompt.kind === 'choose-card') {
    return { ...base, pick: { kind: prompt.reason === 'amazing_grace' ? 'grace' : 'card' } };
  }
  return base;
}

export interface InteractionOptions {
  readonly send: (message: ClientMessage) => void;
  /** 测试可注入稳定 queryId 生成器；默认 q1, q2, … */
  readonly nextQueryId?: () => string;
}

function sameSeats(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((seat, index) => seat === b[index]);
}

export function isPlayLike(prompt: PromptBody | undefined): prompt is Extract<PromptBody, { kind: 'play' | 'use-card' }> {
  return prompt?.kind === 'play' || prompt?.kind === 'use-card';
}

export function playCandidates(prompt: PromptBody | undefined): Extract<PromptBody, { kind: 'play' | 'use-card' }>['candidates'] {
  return isPlayLike(prompt) ? prompt.candidates : [];
}

function selectedPlayOptionId(state: InteractionState, prompt: PromptBody | undefined): string | undefined {
  if (!isPlayLike(prompt)) return undefined;
  const optionId = state.play.optionId;
  if (!optionId) return undefined;
  return prompt.candidates.some((candidate) => candidate.optionId === optionId) ? optionId : undefined;
}

/** 当前前缀查询是否已完成且结果对应当前 optionId */
export function currentTargetResult(
  state: InteractionState,
  prompt: PromptBody | undefined,
): TargetResult | undefined {
  const optionId = selectedPlayOptionId(state, prompt);
  if (!optionId) return undefined;
  if (state.play.pendingQuery) return undefined;
  const result = state.play.targetResult;
  if (!result) return undefined;
  if (result.requestId !== state.requestId || result.optionId !== optionId) return undefined;
  if (!sameSeats(result.prefix, state.play.targets)) return undefined;
  return result;
}

/**
 * phase51：最终只需一个目标的候选已合法选中 A 时，可直接换选的其它合法座位（B）。
 * 判据完全来自服务端帧，不查牌表、不猜牌名：
 * - 候选 requiresTargets 且 minTargets<=1（一个目标即可成立）；
 * - 当前已选恰 1 个目标，且服务端对前缀 [A] 的查询已返回、合法下一目标为空（服务端明确「不能再加目标」→ 该牌最多只要这一个）；
 * - 换选来源只取同一候选在空前缀 [ ] 时服务端返回的 rootLegalSeats（从空选起也权威合法的座位）。
 * 多目标牌（选 A 后服务端仍返回可加的 B）永不进入此分支，保持既有累加/取消；choose-player(s) 等其它询问无关。
 * 返回不含当前已选目标的替代座位；不满足条件或没有替代者时 undefined。
 */
export function singleTargetAlternatives(state: InteractionState, prompt: PromptBody | undefined): readonly number[] | undefined {
  if (!isPlayLike(prompt)) return undefined;
  const optionId = selectedPlayOptionId(state, prompt);
  if (!optionId) return undefined;
  const candidate = prompt.candidates.find((each) => each.optionId === optionId);
  if (!candidate || !candidate.requiresTargets || candidate.minTargets > 1) return undefined;
  const play = state.play;
  if (play.targets.length !== 1) return undefined;
  const root = play.rootLegalSeats;
  if (!root) return undefined;
  const result = currentTargetResult(state, prompt);
  if (!result || result.legalSeats.length !== 0) return undefined;
  const alternatives = root.filter((seat) => !play.targets.includes(seat));
  return alternatives.length > 0 ? alternatives : undefined;
}

/** 该候选此刻可点/高亮的座位：已选目标（可点取消）∪ 当前前缀服务端返回的合法下一目标 ∪ 单目标牌的可直接换选目标 */
export function selectableTargetSeats(state: InteractionState, prompt: PromptBody | undefined): ReadonlySet<number> {
  const seats = new Set<number>();
  if (!isPlayLike(prompt)) return seats;
  const optionId = selectedPlayOptionId(state, prompt);
  if (!optionId) return seats;
  const candidate = prompt.candidates.find((each) => each.optionId === optionId);
  if (!candidate || !candidate.requiresTargets) return seats;
  for (const seat of state.play.targets) seats.add(seat);
  const result = currentTargetResult(state, prompt);
  if (result) for (const seat of result.legalSeats) if (!state.play.targets.includes(seat)) seats.add(seat);
  for (const seat of singleTargetAlternatives(state, prompt) ?? []) seats.add(seat);
  return seats;
}

/** 「确定」是否可用（纯函数；答案编码器再校验一次 ID 属于当前 prompt） */
export function canConfirmDraft(state: InteractionState, prompt: PromptBody | undefined): boolean {
  if (!prompt || state.submitting) return false;
  switch (prompt.kind) {
    case 'play':
    case 'use-card': {
      const optionId = selectedPlayOptionId(state, prompt);
      if (!optionId) return false;
      const candidate = prompt.candidates.find((each) => each.optionId === optionId);
      if (!candidate) return false;
      if (!candidate.requiresTargets) return true;
      if (state.play.targets.length < candidate.minTargets) return false;
      if (!currentTargetResult(state, prompt)) return false;
      return encodeUse(prompt, optionId, state.play.targets) !== undefined;
    }
    case 'respond-card':
      return state.cards.selectedOptionIds.length === 1 && state.cards.selectedOptionIds[0] !== undefined &&
        prompt.options.some((option) => option.optionId === state.cards.selectedOptionIds[0]);
    case 'select-cards':
      return encodeCards(prompt, state.cards.selectedOptionIds) !== undefined;
    case 'discard':
      return state.cards.selectedOptionIds.length === prompt.count && encodeCards(prompt, state.cards.selectedOptionIds) !== undefined;
    case 'choose-players':
      return encodeSeats(prompt, state.selectedSeats) !== undefined;
    case 'choice':
      // 仅 general-selection 走两段式；其它 choice 仍由 choose(value) 即时提交，不出现确认态。
      if (prompt.skill !== 'general-selection') return false;
      return state.generalSelection !== undefined && encodeChoice(prompt, state.generalSelection) !== undefined;
    case 'choose-card': {
      // 五谷需 grace 态才能校验可选亮牌，由 confirm(grace, viewerSeat) 分支判定。
      if (prompt.reason === 'amazing_grace') return false;
      const key = state.pick?.kind === 'card' ? state.pick.selected : undefined;
      const value = cardPickProtocolValue(prompt, key);
      return value !== undefined && encodeChooseCard(prompt, value) !== undefined;
    }
    case 'invoke-skill':
      return true;
    default:
      return false;
  }
}

/** 交互控制器：一个实例对应当前打开的局；每次 prompt 变化由 app 调 syncPrompt（旧草稿按 requestId 丢弃） */
export class InteractionController {
  private state: InteractionState = createInteractionState();
  private active: ActivePrompt | undefined;
  private querySeq = 0;

  private get prompt(): PromptBody | undefined {
    return this.active?.prompt;
  }

  constructor(private readonly options: InteractionOptions) {}

  getState(): InteractionState {
    return this.state;
  }

  getActivePrompt(): ActivePrompt | undefined {
    return this.active;
  }

  /**
   * 绑定新 prompt / 清除（promptClosed、gameOver、断开、重开）。同 requestId 不重置草稿。
   * 无 active 时：活动草稿一律清空；仅当 `closure.reason==='answered'` 且与已确认项 requestId 相同，
   * 才把 confirmedGracePick 保活到权威 Picked/Finished/清场（缺省/ timeout/cancelled 都清）。
   */
  syncPrompt(active: ActivePrompt | undefined, closure?: PromptClosure): void {
    if (!active) {
      this.active = undefined;
      const pending = this.state.confirmedGracePick;
      const retain = closure?.reason === 'answered' && pending !== undefined && closure.requestId === pending.requestId;
      if (
        retain ||
        this.state.requestId !== undefined ||
        this.state.submitting ||
        this.state.notice !== undefined ||
        this.state.graceOptimistic !== undefined ||
        this.state.pick !== undefined ||
        this.state.confirmedGracePick !== undefined
      ) {
        this.state = retain ? { ...createInteractionState(), confirmedGracePick: pending } : createInteractionState();
      }
      return;
    }
    if (this.active?.requestId === active.requestId && this.state.requestId === active.requestId) {
      this.active = active;
      return;
    }
    this.active = active;
    this.state = { ...freshDraftFor(active.prompt), requestId: active.requestId, promptKind: active.prompt.kind };
  }

  /**
   * 权威五谷态对账（app 每次渲染在 syncPrompt 前后调用）：
   * - 牌池消失（Finished/gameOver/新局）或该牌已不在亮牌池 → 清 pending；
   * - 权威 taken 已含该 cardId（同选者接管或他人先拿）→ 清 pending，不保留假标记；
   * - 同选者/无人选走时保留，交由 view-model 用 pending 叠「你·已选」。
   * 只动已确认 pending，不触碰活动草稿/协议/权威状态。
   */
  reconcileGraceAuthority(grace: GraceState | undefined, viewerSeat?: number): void {
    const pending = this.state.confirmedGracePick;
    if (!pending) return;
    const cardShown = grace?.cards.some((card) => card.id === pending.cardId) === true;
    const seatChanged = viewerSeat !== undefined && pending.viewerSeat !== undefined && viewerSeat !== pending.viewerSeat;
    const taken = grace?.taken.get(pending.cardId);
    if (!grace || !cardShown || seatChanged || taken !== undefined) {
      const { confirmedGracePick: _drop, ...rest } = this.state;
      this.state = rest;
    }
  }

  /** 终局/断线等硬清场用：只清已确认 pending（reset() 清全部）。 */
  clearConfirmedGracePick(): void {
    if (this.state.confirmedGracePick === undefined) return;
    const { confirmedGracePick: _drop, ...rest } = this.state;
    this.state = rest;
  }

  /** 断开 / 返回设置 / 重开前彻底清空草稿（app 在 store 生命周期变化时调用） */
  reset(): void {
    this.active = undefined;
    this.state = createInteractionState();
  }

  private usable(): boolean {
    return this.active !== undefined && this.state.requestId === this.active.requestId && !this.state.submitting;
  }

  private set(next: InteractionState): void {
    this.state = next;
  }

  private makeQueryId(): string {
    if (this.options.nextQueryId) return this.options.nextQueryId();
    this.querySeq += 1;
    return `q${this.querySeq}`;
  }

  private sendAnswer(answer: Parameters<typeof answerMessage>[1]): void {
    const active = this.active;
    if (!active || !this.usable()) return;
    this.state = {
      ...this.state,
      submitting: true,
      notice: undefined,
      play: { ...this.state.play, pendingQuery: undefined, targetResult: undefined },
    };
    this.options.send(answerMessage(active.requestId, answer));
  }

  private issueQuery(optionId: string, targets: readonly number[]): void {
    const active = this.active;
    if (!active || !this.prompt) return;
    const queryId = this.makeQueryId();
    const pendingQuery: PendingQuery = { queryId, requestId: active.requestId, optionId, prefix: [...targets] };
    // phase51：空前缀重查时旧 rootLegalSeats 作废（等新结果）；已有目标的后续前缀查询保留同一候选的 root 集合。
    const { rootLegalSeats: previousRoot, ...playRest } = this.state.play;
    const rootLegalSeats = targets.length > 0 ? previousRoot : undefined;
    this.state = {
      ...this.state,
      play: {
        ...playRest, optionId, targets: [...targets], pendingQuery, targetResult: undefined,
        ...(rootLegalSeats !== undefined ? { rootLegalSeats } : {}),
      },
    };
    this.options.send({
      v: 3,
      t: 'queryTargets',
      queryId,
      requestId: active.requestId,
      optionId,
      selectedSeats: [...targets],
    });
  }

  // ── 服务端控制帧反馈（targets / error）─────────────────────────────────────

  /** targets 仅接受当前待决 query；过期 queryId / 旧 requestId / 旧 optionId 一律丢弃 */
  handleTargets(message: TargetsFrame): void {
    const prompt = this.prompt;
    const pending = this.state.play.pendingQuery;
    if (!prompt || !pending || this.state.submitting) return;
    if (message.queryId !== pending.queryId || message.requestId !== pending.requestId || message.optionId !== pending.optionId) return;
    if (pending.requestId !== this.state.requestId) return;
    const candidate = isPlayLike(prompt) ? prompt.candidates.find((each) => each.optionId === pending.optionId) : undefined;
    if (!candidate) return;

    // ViewAs 匹配变化后的旧「唯一合法目标预选」：空前缀合法下一目标恰好 1 个且需目标 → 预选该座，再以其前缀查询
    if (
      isPlayLike(prompt) &&
      this.state.play.viewAs !== null &&
      this.state.play.targets.length === 0 &&
      pending.prefix.length === 0 &&
      candidate.requiresTargets &&
      message.legalSeats.length === 1
    ) {
      const matched = viewAsStatus(deriveViewAsPlans(prompt.candidates), this.state.play.viewAs).matched;
      if (matched?.candidate.optionId === pending.optionId) {
        const seat = message.legalSeats[0]!;
        // phase51：自动预选前先记下空前缀的权威合法集（ViewAs 单目标牌之后若要换选，仍以它为唯一来源）。
        this.set({ ...this.state, play: { ...this.state.play, rootLegalSeats: [...message.legalSeats] } });
        this.issueQuery(pending.optionId, [seat]);
        return;
      }
    }

    const rootLegalSeats = pending.prefix.length === 0 ? [...message.legalSeats] : this.state.play.rootLegalSeats;
    this.set({
      ...this.state,
      play: {
        ...this.state.play,
        ...(rootLegalSeats !== undefined ? { rootLegalSeats } : {}),
        pendingQuery: undefined,
        targetResult: {
          queryId: pending.queryId,
          requestId: pending.requestId,
          optionId: pending.optionId,
          prefix: [...pending.prefix],
          legalSeats: [...message.legalSeats],
        },
      },
    });
  }

  /**
   * 服务端 error：INVALID_ANSWER 只解除当前 request 的提交锁并提示重试（保留选择与服务端计时）；
   * INVALID_QUERY 只丢弃对应查询（不清 prompt）；STALE_REQUEST 等 promptClosed/断开；其余不在此处理。
   */
  handleError(code: ErrorCode, ref?: ErrorRef): void {
    if (code === 'INVALID_ANSWER') {
      if (ref?.requestId !== undefined && ref.requestId !== this.state.requestId) return;
      if (this.state.requestId === undefined) return;
      const { graceOptimistic: _dropOptimistic, confirmedGracePick: _dropConfirmed, ...rest } = this.state;
      this.set({
        ...rest,
        submitting: false,
        notice: '操作未被接受，请重试',
      });
      return;
    }
    if (code === 'STALE_REQUEST') {
      // 过期/已关闭的答案：活动乐观仍随 promptClosed/reset 清；已确认 pending 立即作废，不跨关闭保活。
      const pending = this.state.confirmedGracePick;
      if (pending && ref?.command === 'answer' && (ref.requestId === undefined || ref.requestId === pending.requestId)) {
        this.clearConfirmedGracePick();
      }
      return;
    }
    if (code === 'INVALID_QUERY') {
      const pending = this.state.play.pendingQuery;
      if (!pending) return;
      if (ref?.queryId !== undefined && ref.queryId !== pending.queryId) return;
      if (ref?.requestId !== undefined && ref.requestId !== pending.requestId) return;
      this.set({
        ...this.state,
        notice: '目标查询失败，请重试',
        play: { ...this.state.play, pendingQuery: undefined },
      });
    }
  }

  // ── 出牌 / 用牌 / ViewAs ──────────────────────────────────────────────────

  private plansOf(prompt: PromptBody): readonly ViewAsPlan[] {
    return isPlayLike(prompt) ? deriveViewAsPlans(prompt.candidates) : [];
  }

  private currentViewAsStatus(): ViewAsStatus | undefined {
    const prompt = this.prompt;
    if (!prompt || !isPlayLike(prompt) || this.state.play.viewAs === null) return undefined;
    return viewAsStatus(this.plansOf(prompt), this.state.play.viewAs);
  }

  private enterViewAsMode(skill: string): void {
    const prompt = this.prompt;
    if (!prompt || !isPlayLike(prompt)) return;
    const plans = this.plansOf(prompt);
    if (!plans.some((plan) => plan.skill === skill)) return;
    this.set({
      ...this.state,
      play: { optionId: undefined, targets: [], viewAs: enterViewAs(skill), pendingQuery: undefined, targetResult: undefined },
    });
  }

  /** 退出原位选牌模式：清已选/待出预览/目标/待决查询；不发送任何协议（旧取消退出语义） */
  private exitViewAsMode(): void {
    this.set({
      ...this.state,
      play: { optionId: undefined, targets: [], viewAs: null, pendingQuery: undefined, targetResult: undefined },
    });
  }

  private refreshViewAsSelection(plans: readonly ViewAsPlan[]): void {
    const prompt = this.prompt;
    const pick = this.state.play.viewAs;
    if (!prompt || !isPlayLike(prompt) || pick === null) return;
    const matched = viewAsStatus(plans, pick).matched;
    if (!matched) {
      this.set({
        ...this.state,
        play: { ...this.state.play, optionId: undefined, targets: [], pendingQuery: undefined, targetResult: undefined },
      });
      return;
    }
    const optionId = matched.candidate.optionId;
    if (this.state.play.optionId === optionId) return;
    this.set({
      ...this.state,
      play: { optionId, targets: [], viewAs: pick, pendingQuery: undefined, targetResult: undefined },
    });
    if (matched.candidate.requiresTargets) this.issueQuery(optionId, []);
  }

  private toggleViewAsCard(cardId: number): void {
    const prompt = this.prompt;
    const before = this.state.play.viewAs;
    if (!prompt || !isPlayLike(prompt) || before === null) return;
    const plans = this.plansOf(prompt);
    const next = toggleViewAsPick(plans, before, cardId);
    if (next === before) return;
    this.set({ ...this.state, play: { ...this.state.play, viewAs: next } });
    this.refreshViewAsSelection(plans);
  }

  /** 同源多意图（连环等）切换：重新匹配对应候选，旧意图下的预览/目标/查询失效 */
  setViewAsIntent(intent: ViewAsIntent): void {
    const prompt = this.prompt;
    const before = this.state.play.viewAs;
    if (!prompt || !isPlayLike(prompt) || before === null || !this.usable()) return;
    const plans = this.plansOf(prompt);
    const next = setViewAsIntent(plans, before, intent);
    if (next === before) return;
    this.set({ ...this.state, play: { ...this.state.play, viewAs: next } });
    this.refreshViewAsSelection(plans);
  }

  /** 普通出牌选牌：换牌清空目标并重新查询空前缀；同牌重复点击保持原选择 */
  private selectPlayCandidate(prompt: Extract<PromptBody, { kind: 'play' | 'use-card' }>, optionId: string): void {
    const candidate = prompt.candidates.find((each) => each.optionId === optionId);
    if (!candidate) return;
    if (this.state.play.optionId === optionId) return;
    this.set({
      ...this.state,
      play: { optionId, targets: [], viewAs: null, pendingQuery: undefined, targetResult: undefined },
    });
    if (candidate.requiresTargets) this.issueQuery(optionId, []);
  }

  private toggleCardOption(cap: number, optionId: string): void {
    const selected = this.state.cards.selectedOptionIds;
    let next: string[];
    if (selected.includes(optionId)) {
      next = selected.filter((id) => id !== optionId);
    } else {
      if (selected.length >= cap) return;
      next = [...selected, optionId];
    }
    this.set({ ...this.state, cards: { selectedOptionIds: next } });
  }

  /** 点真实牌（手牌节点或装备槽原件）：按当前 prompt 类型走对应原位 toggle / 单牌即选 / 选牌 */
  clickCard(cardId: number): void {
    const prompt = this.prompt;
    if (!prompt || !this.usable()) return;
    if (isPlayLike(prompt) && this.state.play.viewAs !== null) {
      this.toggleViewAsCard(cardId);
      return;
    }
    if (prompt.kind === 'select-cards' || prompt.kind === 'discard') {
      const option = prompt.options.find((each) => each.card.id === cardId);
      if (!option) return;
      if (prompt.view.singleClick) {
        const answer = encodeCards(prompt, [option.optionId]);
        if (answer) this.sendAnswer(answer);
        return;
      }
      this.toggleCardOption(prompt.kind === 'select-cards' ? prompt.max : prompt.count, option.optionId);
      return;
    }
    if (prompt.kind === 'respond-card') {
      const option = prompt.options.find((each) => each.card.id === cardId);
      if (!option) return;
      this.set({ ...this.state, cards: { selectedOptionIds: [option.optionId] } });
      return;
    }
    if (isPlayLike(prompt)) {
      const candidate = prompt.candidates.find((each) => each.card.id === cardId && !each.viewAs);
      if (!candidate) return;
      this.selectPlayCandidate(prompt, candidate.optionId);
    }
  }

  /** 点自己底栏装备槽原件：ViewAs 模式退出/toggle/切丈八；否则若为候选按 clickCard；丈八装备进入 Spear 模式 */
  clickEquip(cardId: number, objectName?: string): void {
    const prompt = this.prompt;
    if (!prompt || !this.usable()) return;
    if (isPlayLike(prompt) && this.state.play.viewAs !== null) {
      const mode = this.state.play.viewAs;
      if (mode.skill === 'Spear' && objectName === 'Spear') {
        this.exitViewAsMode();
        return;
      }
      const plans = this.plansOf(prompt);
      const next = toggleViewAsPick(plans, mode, cardId);
      if (next !== mode) {
        this.set({ ...this.state, play: { ...this.state.play, viewAs: next } });
        this.refreshViewAsSelection(plans);
        return;
      }
      // 属于当前技能计划但此刻不可加入（已选满 / 意图未定）→ 吞掉点击，不改走武器入口
      if (viewAsSourceUniverse(plans, mode.skill).has(cardId)) return;
      if (objectName === 'Spear' && this.weaponArmed(prompt)) this.enterViewAsMode('Spear');
      return;
    }
    if (this.isOfferedOrCandidate(prompt, cardId)) {
      this.clickCard(cardId);
      return;
    }
    if (objectName === 'Spear' && this.weaponArmed(prompt)) this.enterViewAsMode('Spear');
  }

  private weaponArmed(prompt: PromptBody): boolean {
    return isPlayLike(prompt) && prompt.candidates.some((each) => each.viewAs?.skill === 'Spear');
  }

  private isOfferedOrCandidate(prompt: PromptBody, cardId: number): boolean {
    if (isPlayLike(prompt)) return prompt.candidates.some((each) => each.card.id === cardId && !each.viewAs);
    if (prompt.kind === 'select-cards' || prompt.kind === 'discard' || prompt.kind === 'respond-card') {
      return prompt.options.some((each) => each.card.id === cardId);
    }
    return false;
  }

  /** 右键确认：ViewAs 已匹配且可确认，或普通出牌右键的正是当前选中牌且可确认 */
  rightClickCard(cardId: number): void {
    const prompt = this.prompt;
    if (!prompt || !this.usable() || !isPlayLike(prompt)) return;
    if (this.state.play.viewAs !== null) {
      const matched = this.currentViewAsStatus()?.matched;
      if (!matched || this.state.play.optionId !== matched.candidate.optionId) return;
      if (!canConfirmDraft(this.state, prompt)) return;
      this.confirm();
      return;
    }
    const optionId = selectedPlayOptionId(this.state, prompt);
    if (!optionId) return;
    const candidate = prompt.candidates.find((each) => each.optionId === optionId);
    if (!candidate || candidate.card.id !== cardId) return;
    if (!canConfirmDraft(this.state, prompt)) return;
    this.confirm();
  }

  /** 技能按钮 / Q：active（play activeSkills）→ invoke（invoke-skill 确认 true）→ ViewAs 进入/退出 */
  clickSkill(skill: string): void {
    const prompt = this.prompt;
    if (!prompt || !this.usable()) return;
    if (prompt.kind === 'play' && prompt.activeSkills.some((option) => option.skill === skill)) {
      const answer = encodeActiveSkill(prompt, skill);
      if (!answer) return;
      this.set({
        ...this.state,
        play: { optionId: undefined, targets: [], viewAs: null, pendingQuery: undefined, targetResult: undefined },
      });
      this.sendAnswer(answer);
      return;
    }
    if (prompt.kind === 'invoke-skill' && prompt.skill === skill) {
      this.sendAnswer(answerInvoke(true));
      return;
    }
    if (isPlayLike(prompt) && this.plansOf(prompt).some((plan) => plan.skill === skill)) {
      if (this.state.play.viewAs?.skill === skill) {
        this.exitViewAsMode();
        return;
      }
      this.enterViewAsMode(skill);
    }
  }

  // ── 座位 / 选人 ───────────────────────────────────────────────────────────

  clickSeat(seat: number): void {
    const prompt = this.prompt;
    if (!prompt || !this.usable()) return;
    if (prompt.kind === 'choose-player') {
      const answer = encodeSeat(prompt, seat);
      if (answer) this.sendAnswer(answer);
      return;
    }
    if (prompt.kind === 'choose-players') {
      if (!prompt.candidateSeats.includes(seat)) return;
      const chosen = this.state.selectedSeats;
      let next: number[];
      if (chosen.includes(seat)) next = chosen.filter((each) => each !== seat);
      else if (chosen.length < prompt.max) next = [...chosen, seat];
      else return;
      this.set({ ...this.state, selectedSeats: next });
      return;
    }
    if (isPlayLike(prompt)) this.clickPlayTarget(prompt, seat);
  }

  private clickPlayTarget(prompt: Extract<PromptBody, { kind: 'play' | 'use-card' }>, seat: number): void {
    const play = this.state.play;
    const optionId = selectedPlayOptionId(this.state, prompt);
    if (!optionId) return;
    const candidate = prompt.candidates.find((each) => each.optionId === optionId);
    if (!candidate || !candidate.requiresTargets) return;
    if (play.targets.includes(seat)) {
      // 取消已选永远允许（查询 pending 时也允许）：按其新前缀重新查询
      const targets = play.targets.filter((each) => each !== seat);
      this.issueQuery(optionId, targets);
      return;
    }
    // 加新目标必须等当前前缀查询返回；pending 时禁止再加另一座
    if (play.pendingQuery) return;
    const result = currentTargetResult(this.state, prompt);
    if (!result) return;
    // phase51：最终只需一个目标的牌已选 A 时，点另一个「从空选起也权威合法」的 B 直接替换为 [B]（不留 A、零提交）；
    // 多目标牌（服务端对 [A] 仍返回可加目标）不走这里，保持累加。确认/右键仍显式提交最终 [B]。
    if (singleTargetAlternatives(this.state, prompt)?.includes(seat)) {
      this.issueQuery(optionId, [seat]);
      return;
    }
    if (!result.legalSeats.includes(seat)) return;
    this.issueQuery(optionId, [...play.targets, seat]);
  }

  // ── 面板 / 五谷 / 观星 ────────────────────────────────────────────────────

  /** choice：value 必属 choices；choose-card（非五谷）：明牌 optionId 或 HIDDEN_HAND_OPTION */
  choose(value: string): void {
    const prompt = this.prompt;
    if (!prompt || !this.usable()) return;
    if (prompt.kind === 'choice') {
      if (prompt.skill === 'general-selection') {
        // 选将本机草稿：只接受当前 choices 里的真值，toggle/换选不发送，不改服务端计时。
        if (!encodeChoice(prompt, value)) return;
        this.set({ ...this.state, generalSelection: this.state.generalSelection === value ? undefined : value });
        return;
      }
      const answer = encodeChoice(prompt, value);
      if (answer) this.sendAnswer(answer);
      return;
    }
    if (prompt.kind === 'choose-card') {
      if (prompt.reason === 'amazing_grace') return;
      // phase49 M3：非五谷 choose-card 只改本机草稿，零协议帧；确认才提交。
      if (value === HIDDEN_HAND_OPTION) {
        if (prompt.handCount > 0) this.pick(hiddenHandKey(1));
        return;
      }
      this.pick(value);
    }
  }

  // ── 中央选牌本机草稿（phase49 M3）：点选/切换/清除零帧，确认才发唯一一帧 ────────────

  /**
   * 点选/切换/再点取消一张可选牌（只改本机草稿，零协议帧；submitting 时不改）。
   * 非五谷 key：明牌 optionId 或暗背视觉键 `hidden-hand:<k>`（1..handCount）。
   * 五谷 key：当前五谷亮牌对应 optionId（需传 grace 与 viewerSeat 校验是否轮到本人/已选走）。
   */
  pick(key: string, grace?: GraceState, viewerSeat?: number): void {
    const prompt = this.prompt;
    if (!prompt || !this.usable() || prompt.kind !== 'choose-card') return;
    if (prompt.reason === 'amazing_grace') {
      if (!grace) return;
      if (viewerSeat !== undefined && prompt.seat !== viewerSeat) return;
      const option = prompt.options.find((each) => each.optionId === key);
      if (!option) return;
      if (!grace.cards.some((card) => card.id === option.card.id)) return;
      if (grace.taken.has(option.card.id)) return;
      const answer = encodeChooseCard(prompt, key);
      if (!answer || answer.kind !== 'card') return;
      const current = this.state.pick?.kind === 'grace' ? this.state.pick.selected : undefined;
      const next = nextPickSelection(current, key);
      this.set({ ...this.state, notice: undefined, pick: { kind: 'grace', ...(next !== undefined ? { selected: next } : {}) } });
      return;
    }
    let canonical: string;
    if (isHiddenHandKey(key)) {
      const ordinal = hiddenHandOrdinal(key);
      if (ordinal === undefined || ordinal > prompt.handCount) return;
      canonical = hiddenHandKey(ordinal);
    } else if (prompt.options.some((option) => option.optionId === key)) {
      canonical = key;
    } else {
      return;
    }
    const current = this.state.pick?.kind === 'card' ? this.state.pick.selected : undefined;
    const next = nextPickSelection(current, canonical);
    this.set({ ...this.state, notice: undefined, pick: { kind: 'card', ...(next !== undefined ? { selected: next } : {}) } });
  }

  /** Esc / 右键 / 空白：只清本机高亮，零协议帧；submitting 时忽略。 */
  clearPick(): void {
    const prompt = this.prompt;
    if (!prompt || !this.usable() || prompt.kind !== 'choose-card') return;
    if (!this.state.pick?.selected) return;
    this.set({ ...this.state, pick: { kind: this.state.pick.kind } });
  }

  /**
   * 当前 choose-card 草稿的有效协议编码（纯派生，供 confirm 与测试核对）。
   * 五谷按权威 grace 态校验（座位/亮牌池/已选走），非五谷按 encodeChooseCard。
   */
  pickAnswer(grace?: GraceState, viewerSeat?: number): ReturnType<typeof encodeChooseCard> | undefined {
    const prompt = this.prompt;
    const draft = this.state.pick;
    if (!prompt || prompt.kind !== 'choose-card' || !draft || !this.usable() || draft.selected === undefined) return undefined;
    if (prompt.reason === 'amazing_grace') {
      if (draft.kind !== 'grace' || !grace) return undefined;
      if (viewerSeat !== undefined && prompt.seat !== viewerSeat) return undefined;
      const option = prompt.options.find((each) => each.optionId === draft.selected);
      if (!option || !grace.cards.some((card) => card.id === option.card.id) || grace.taken.has(option.card.id)) return undefined;
      return encodeChooseCard(prompt, draft.selected);
    }
    if (draft.kind !== 'card') return undefined;
    const value = cardPickProtocolValue(prompt, draft.selected);
    return value === undefined ? undefined : encodeChooseCard(prompt, value);
  }

  /** 确认分支：非五谷走 sendAnswer（上锁）；五谷先记乐观灰化+上锁再发同一帧。 */
  private confirmPick(prompt: ChooseCardPrompt, grace?: GraceState, viewerSeat?: number): void {
    const answer = this.pickAnswer(grace, viewerSeat);
    if (!answer) return;
    if (prompt.reason === 'amazing_grace') {
      if (!grace || answer.kind !== 'card') return;
      const option = prompt.options.find((each) => each.optionId === answer.optionId);
      if (!option) return;
      const requestId = this.state.requestId ?? '';
      const confirmed: ConfirmedGracePick = {
        requestId,
        optionId: answer.optionId,
        cardId: option.card.id,
        ...(viewerSeat !== undefined ? { viewerSeat } : {}),
      };
      this.set({ ...this.state, submitting: true, notice: undefined, graceOptimistic: { requestId, optionId: answer.optionId, cardId: option.card.id }, confirmedGracePick: confirmed });
      this.options.send(answerMessage(requestId, answer));
      return;
    }
    this.sendAnswer(answer);
  }

  gxMove(side: 'top' | 'bottom', index: number, dir: -1 | 1): void {
    const prompt = this.prompt;
    const draft = this.state.guanxing;
    if (!prompt || !this.usable() || prompt.kind !== 'guanxing' || !draft) return;
    const list = [...draft[side]];
    const target = index + dir;
    if (index < 0 || index >= list.length || target < 0 || target >= list.length) return;
    const swap = list[target]!;
    list[target] = list[index]!;
    list[index] = swap;
    this.set({ ...this.state, guanxing: { ...draft, [side]: list } });
  }

  gxSend(from: 'top' | 'bottom', index: number): void {
    const prompt = this.prompt;
    const draft = this.state.guanxing;
    if (!prompt || !this.usable() || prompt.kind !== 'guanxing' || !draft) return;
    if (index < 0 || index >= draft[from].length) return;
    const moved = [...draft[from]];
    const [optionId] = moved.splice(index, 1);
    if (optionId === undefined) return;
    this.set({
      ...this.state,
      guanxing: { top: from === 'top' ? moved : [...draft.top, optionId], bottom: from === 'bottom' ? moved : [...draft.bottom, optionId] },
    });
  }

  gxConfirm(): void {
    const prompt = this.prompt;
    const draft = this.state.guanxing;
    if (!prompt || !this.usable() || prompt.kind !== 'guanxing' || !draft) return;
    const answer = encodeGuanxing(prompt, draft.top, draft.bottom);
    if (answer) this.sendAnswer(answer);
  }

  gxCancel(): void {
    const prompt = this.prompt;
    if (!prompt || !this.usable() || prompt.kind !== 'guanxing') return;
    this.sendAnswer(answerPass());
  }

  // ── 确定 / 取消 / Esc / Invoke ─────────────────────────────────────────────

  confirm(grace?: GraceState, viewerSeat?: number): void {
    const prompt = this.prompt;
    if (!prompt || !this.usable()) return;
    if (prompt.kind === 'choose-card') {
      this.confirmPick(prompt, grace, viewerSeat);
      return;
    }
    if (!canConfirmDraft(this.state, prompt)) return;
    switch (prompt.kind) {
      case 'play':
      case 'use-card': {
        const optionId = this.state.play.optionId;
        if (!optionId) return;
        const answer = encodeUse(prompt, optionId, this.state.play.targets);
        if (answer) this.sendAnswer(answer);
        return;
      }
      case 'respond-card': {
        const optionId = this.state.cards.selectedOptionIds[0];
        if (!optionId) return;
        const answer = encodeRespondCard(prompt, optionId);
        if (answer) this.sendAnswer(answer);
        return;
      }
      case 'select-cards':
      case 'discard': {
        const answer = encodeCards(prompt, this.state.cards.selectedOptionIds);
        if (answer) this.sendAnswer(answer);
        return;
      }
      case 'choose-players': {
        const answer = encodeSeats(prompt, this.state.selectedSeats);
        if (answer) this.sendAnswer(answer);
        return;
      }
      case 'choice': {
        if (prompt.skill !== 'general-selection' || this.state.generalSelection === undefined) return;
        const answer = encodeChoice(prompt, this.state.generalSelection);
        if (answer) this.sendAnswer(answer);
        return;
      }
      case 'invoke-skill':
        this.sendAnswer(answerInvoke(true));
        return;
      default:
        return;
    }
  }

  /**
   * 取消按钮：按 answers.encodeCancelIntent 映射。
   * ViewAs 模式内只退出本地模式不发送；discard 发协议 cancel 帧；其余发显式 pass/invoke false；
   * view.cancelAllowed=false / forced 禁用。所有发送都会上锁防双击。
   */
  cancel(): void {
    const prompt = this.prompt;
    if (!prompt || !this.usable()) return;
    const intent = encodeCancelIntent(prompt, { viewAsActive: isPlayLike(prompt) && this.state.play.viewAs !== null });
    if (intent.via === 'disabled') return;
    if (intent.via === 'local-exit') {
      this.exitViewAsMode();
      return;
    }
    if (intent.via === 'client-cancel') {
      this.set({
        ...this.state,
        submitting: true,
        notice: undefined,
        play: { ...this.state.play, pendingQuery: undefined, targetResult: undefined },
      });
      this.options.send(cancelMessage(this.active?.requestId ?? this.state.requestId ?? ''));
      return;
    }
    this.sendAnswer(intent.answer);
  }

  /**
   * Esc：ViewAs 模式内退出（不提交、不扣牌）；中央选牌/五谷草稿只清本机高亮（零帧，不发送放弃）；
   * 其他询问无动作。submitting 期间不改变任何状态。
   */
  escape(): void {
    const prompt = this.prompt;
    if (!prompt || !this.usable()) return;
    if (isPlayLike(prompt) && this.state.play.viewAs !== null) {
      this.exitViewAsMode();
      return;
    }
    if (prompt.kind === 'choose-card') this.clearPick();
  }

  /** 当前 ViewAs 模式状态（供 view-model 派生手牌/装备/横幅；无模式返回 undefined） */
  viewAsPlanState(): ViewAsStatus | undefined {
    return this.currentViewAsStatus();
  }
}

export { HIDDEN_HAND_OPTION };
