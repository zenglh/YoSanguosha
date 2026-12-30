import { canSelectTarget } from '../../engine';
import type {
  ActiveSkillOption,
  Agent,
  Card,
  CardCandidate,
  CardChoiceRequest,
  CardRequest,
  CardRequestContext,
  ChoiceRequest,
  DiscardRequest,
  GuanxingAnswer,
  GuanxingRequest,
  PlayAnswer,
  PlayRequest,
  Player,
  Room,
  SelectCardsRequest,
  UseCardAnswer,
  UseCardRequest,
} from '../../engine';
import { fallbackFor } from '../../shared/timeout-policy';
import type {
  Answer,
  OfferedCard,
  PlayCandidate,
  PlayPrompt,
  PromptBody,
  PromptKind,
  PromptTimer,
  RespondCardPrompt,
  RespondContextView,
  SelectCardsPrompt,
  ChoicePrompt,
  ChoosePlayerPrompt,
  ChoosePlayersPrompt,
  InvokeSkillPrompt,
  ChooseCardPrompt,
  GuanxingPrompt,
  DiscardPrompt,
  UseCardPrompt,
  ViewAsPlanView,
} from '../../protocol';
import type { ConnectionChannel } from './channel';
import type { Clock, Scheduler, TimerHandle } from './clock';
import { projectChoiceHint, projectInvokeSkillHint, projectSelectCardsHint } from '../projection/hints';
import { projectCard } from '../projection/viewer';
import type { CardResolver } from '../projection/viewer';
import { activeSkillLabel, buildPromptView } from '../presentation/prompt-view';
import type { PromptViewPlayer } from '../presentation/prompt-view';

/** 会话被取消（断线/离开/离开/关停）时拒绝引擎待答 Promise 的内部错误。 */
export class SessionCancelledError extends Error {
  constructor() {
    super('session cancelled');
    this.name = 'SessionCancelledError';
  }
}

export interface RemoteHumanAgentDeps {
  readonly channel: ConnectionChannel;
  readonly clock: Clock;
  readonly scheduler: Scheduler;
  /** 已按开局时限算好的 prompt timer（finite 30000/60000/120000 或 unlimited） */
  readonly timer: PromptTimer;
  readonly room: Room;
  /**
   * 每个新询问创建前回调（phase48）：GameSession 用它把选将前权威 `identity` 投影先入队，
   * 使首个 prompt 的 dependsOnSeq 包含该帧（先渲染/确认身份，再释放选将询问）。
   */
  readonly onBeforeOpen?: () => void;
}

export type RemoteHandleResult = { ok: true } | { ok: false; code: 'STALE_REQUEST' | 'INVALID_ANSWER' };
export type RemoteQueryResult = { ok: true; legalSeats: number[] } | { ok: false };

type Validation = { ok: true; value: unknown } | { ok: false };

interface Pending {
  readonly requestId: string;
  readonly kind: PromptKind;
  readonly seat: number;
  readonly prompt: PromptBody;
  readonly dependsOnSeq: number;
  state: 'waiting-ack' | 'released' | 'settled';
  timer?: TimerHandle;
  deadlineAt?: number;
  readonly fallback: () => unknown;
  readonly validate: (answer: Answer) => Validation;
  readonly queryTargets?: (optionId: string, selectedSeats: readonly number[]) => number[] | null;
  readonly resolve: (value: unknown) => void;
  readonly reject: (error: unknown) => void;
}

function respondContextView(ctx: CardRequestContext, resolve: CardResolver): RespondContextView {
  return {
    kind: ctx.kind,
    ...(ctx.target ? { targetSeat: ctx.target.seat } : {}),
    ...(ctx.card ? { card: projectCard(ctx.card, resolve) } : {}),
    ...(ctx.from ? { fromSeat: ctx.from.seat } : {}),
    ...(ctx.skill !== undefined ? { skill: ctx.skill } : {}),
    ...(ctx.judgePattern !== undefined ? { judgePattern: ctx.judgePattern } : {}),
    ...(ctx.judgeGood !== undefined ? { judgeGood: ctx.judgeGood } : {}),
    ...(ctx.judgeReason !== undefined ? { judgeReason: ctx.judgeReason } : {}),
    ...(ctx.judgeRelated ? { judgeRelatedSeat: ctx.judgeRelated.seat } : {}),
  };
}

interface CardTable {
  readonly options: OfferedCard[];
  readonly map: ReadonlyMap<string, Card>;
}

function cardTable(cards: readonly Card[], resolve: CardResolver): CardTable {
  const options: OfferedCard[] = [];
  const map = new Map<string, Card>();
  cards.forEach((card, index) => {
    const optionId = `c${index}`;
    options.push({ optionId, card: projectCard(card, resolve) });
    map.set(optionId, card);
  });
  return { options, map };
}

/**
 * 显式 ViewAs 计划（protocol-v2 §4）：仅负 id 虚拟牌、子牌非空且不重复、能归因 viewAsSkill 或丈八时给出。
 * `sourceCardIds` 与 `card.subcards` 同序；它们是该人类自己的手牌/装备实体 id（安全公开给本人）。
 */
export function viewAsPlanOf(card: Card): ViewAsPlanView | undefined {
  if (card.id >= 0) return undefined;
  const subs = Array.isArray(card.subcards) ? card.subcards : [];
  if (subs.length === 0 || subs.length > 256) return undefined;
  for (const id of subs) {
    if (!Number.isInteger(id) || id === 0) return undefined;
  }
  if (new Set(subs).size !== subs.length) return undefined;
  const explicit = typeof card.viewAsSkill === 'string' && card.viewAsSkill.length > 0 ? card.viewAsSkill : undefined;
  const skill = explicit ?? (card.objectName === 'slash' && subs.length >= 2 ? 'Spear' : undefined);
  if (!skill) return undefined;
  return { skill, intent: card.recast === true ? 'recast' : 'use', sourceCardIds: [...subs] };
}

/** 只取公开座位信息（seat/name/hp/generalId）给提示展示；不包含手牌或任何隐藏对象。 */
function viewPlayersOf(room: Room): PromptViewPlayer[] {
  return room.players.map((player) => ({
    seat: player.seat,
    name: player.name,
    hp: player.hp,
    generalId: typeof player.generalId === 'string' && player.generalId.length > 0 ? player.generalId : null,
  }));
}

interface CandidateTable {
  readonly candidates: readonly PlayCandidate[];
  readonly list: ReadonlyMap<string, CardCandidate>;
}

function candidateTable(candidates: readonly CardCandidate[], resolve: CardResolver): CandidateTable {
  const out: PlayCandidate[] = [];
  const list = new Map<string, CardCandidate>();
  candidates.forEach((candidate, index) => {
    const optionId = `c${index}`;
    const requiresTargets = candidate.targets.length > 0;
    const viewAs = viewAsPlanOf(candidate.card);
    out.push({
      optionId,
      card: projectCard(candidate.card, resolve),
      requiresTargets,
      minTargets: candidate.minTargets ?? (requiresTargets ? 1 : 0),
      ...(viewAs ? { viewAs } : {}),
    });
    list.set(optionId, candidate);
  });
  return { candidates: out, list };
}

/**
 * 服务端人类代理（phase45）：实现 Agent 全部 11 个方法，把引擎询问变成协议 prompt。
 * - 创建 pending 时只记 `dependsOnSeq = channel.lastAssignedSeq`，不立即发 prompt、不设计时；
 * - `ack` 水位达到依赖后才 release：分配 seq 发 prompt，有限档以注入 clock 记 deadline 并注册 scheduler；unlimited 不注册；
 * - answer/cancel/timeout 汇入唯一同步 `settle`：清 timer → 清 active → 先发 promptClosed(seq) → 再 resolve 引擎；
 * - 期限判定 `now >= deadlineAt` 含等号：已到期时先行 timeout 结清并对入站回 STALE_REQUEST。
 */
export class RemoteHumanAgent implements Agent {
  private active: Pending | null = null;
  private disposed = false;

  constructor(private readonly deps: RemoteHumanAgentDeps) {}

  get activeRequestId(): string | null {
    return this.active?.requestId ?? null;
  }

  get isDisposed(): boolean {
    return this.disposed;
  }

  private resolveCard(): CardResolver {
    const room = this.deps.room;
    return (id: number) => room.getCard(id);
  }

  private viewPlayers(): PromptViewPlayer[] {
    return viewPlayersOf(this.deps.room);
  }

  // ── Agent 11 方法 ──────────────────────────────────────────────────────────

  askForCard(player: Player, req: CardRequest): Promise<Card | null> {
    const resolve = this.resolveCard();
    const table = cardTable(req.candidates, resolve);
    const core: Omit<RespondCardPrompt, 'view'> = {
      kind: 'respond-card',
      seat: player.seat,
      options: table.options,
      method: req.method,
      pattern: req.pattern,
      promptKey: req.prompt,
      ...(req.from ? { fromSeat: req.from.seat } : {}),
      ...(req.against ? { againstCard: projectCard(req.against, resolve) } : {}),
      ...(req.context ? { context: respondContextView(req.context, resolve) } : {}),
    };
    const prompt: RespondCardPrompt = { ...core, view: buildPromptView(core, this.viewPlayers()) };
    return this.open<Card | null>(
      'respond-card',
      player.seat,
      prompt,
      () => fallbackFor('respond-card'),
      (answer) => {
        if (answer.kind === 'pass') return { ok: true, value: null };
        if (answer.kind === 'card') {
          const card = table.map.get(answer.optionId);
          if (!card) return { ok: false };
          return { ok: true, value: card };
        }
        return { ok: false };
      },
    );
  }

  askForUseCard(player: Player, req: UseCardRequest): Promise<UseCardAnswer | null> {
    const table = candidateTable(req.candidates, this.resolveCard());
    const core: Omit<UseCardPrompt, 'view'> = {
      kind: 'use-card',
      seat: player.seat,
      candidates: table.candidates,
      ...(req.purpose ? { purpose: req.purpose } : {}),
      ...(req.subject ? { subjectSeat: req.subject.seat } : {}),
      ...(req.allowedTargets ? { allowedTargetSeats: req.allowedTargets.map((each) => each.seat) } : {}),
    };
    const prompt: UseCardPrompt = { ...core, view: buildPromptView(core, this.viewPlayers()) };
    return this.open<UseCardAnswer | null>(
      'use-card',
      player.seat,
      prompt,
      () => fallbackFor('use-card'),
      (answer) => this.validateUse(player, req, table, answer, false),
      (optionId, selectedSeats) => this.queryUseTargets(player, req, table, optionId, selectedSeats),
    );
  }

  askForPlayAction(player: Player, req: PlayRequest): Promise<PlayAnswer | null> {
    const table = candidateTable(req.candidates, this.resolveCard());
    const core: Omit<PlayPrompt, 'view'> = {
      kind: 'play',
      seat: player.seat,
      candidates: table.candidates,
      activeSkills: (req.activeSkills ?? []).map((option: ActiveSkillOption) => ({
        skill: option.skill,
        label: activeSkillLabel(option.skill),
      })),
      ...(req.purpose ? { purpose: req.purpose } : {}),
      ...(req.subject ? { subjectSeat: req.subject.seat } : {}),
      ...(req.allowedTargets ? { allowedTargetSeats: req.allowedTargets.map((each) => each.seat) } : {}),
    };
    const prompt: PlayPrompt = { ...core, view: buildPromptView(core, this.viewPlayers()) };
    return this.open<PlayAnswer | null>(
      'play',
      player.seat,
      prompt,
      () => fallbackFor('play'),
      (answer) => this.validateUse(player, req, table, answer, true),
      (optionId, selectedSeats) => this.queryUseTargets(player, req, table, optionId, selectedSeats),
    );
  }

  askForCards(player: Player, req: SelectCardsRequest): Promise<Card[] | null> {
    const table = cardTable(req.candidates, this.resolveCard());
    const core: Omit<SelectCardsPrompt, 'view'> = {
      kind: 'select-cards',
      seat: player.seat,
      reason: req.reason,
      options: table.options,
      min: req.min,
      max: req.max,
      ...(req.purpose ? { purpose: req.purpose } : {}),
      forced: req.forced === true,
      hint: projectSelectCardsHint(req),
    };
    const prompt: SelectCardsPrompt = { ...core, view: buildPromptView(core, this.viewPlayers()) };
    return this.open<Card[] | null>(
      'select-cards',
      player.seat,
      prompt,
      () => fallbackFor('select-cards', req),
      (answer) => {
        if (answer.kind === 'pass') {
          if (req.forced === true) return { ok: false };
          return { ok: true, value: null };
        }
        if (answer.kind !== 'cards') return { ok: false };
        const mapped: Card[] = [];
        const seen = new Set<string>();
        for (const optionId of answer.optionIds) {
          const card = table.map.get(optionId);
          if (!card || seen.has(optionId)) return { ok: false };
          seen.add(optionId);
          mapped.push(card);
        }
        if (mapped.length < req.min || mapped.length > req.max) return { ok: false };
        return { ok: true, value: mapped };
      },
    );
  }

  askForChoice(player: Player, req: ChoiceRequest): Promise<string> {
    const core: Omit<ChoicePrompt, 'view'> = {
      kind: 'choice',
      seat: player.seat,
      skill: req.skill,
      choices: [...req.choices],
      hint: projectChoiceHint(req),
    };
    const prompt: ChoicePrompt = { ...core, view: buildPromptView(core, this.viewPlayers()) };
    return this.open<string>(
      'choice',
      player.seat,
      prompt,
      () => fallbackFor('choice', req),
      (answer) => {
        if (answer.kind !== 'choice') return { ok: false };
        if (!req.choices.includes(answer.value)) return { ok: false };
        return { ok: true, value: answer.value };
      },
    );
  }

  askForPlayerChosen(player: Player, candidates: Player[], reason: string): Promise<Player | null> {
    const core: Omit<ChoosePlayerPrompt, 'view'> = {
      kind: 'choose-player',
      seat: player.seat,
      candidateSeats: candidates.map((each) => each.seat),
      reason,
    };
    const prompt: ChoosePlayerPrompt = { ...core, view: buildPromptView(core, this.viewPlayers()) };
    return this.open<Player | null>(
      'choose-player',
      player.seat,
      prompt,
      () => fallbackFor('choose-player'),
      (answer) => {
        if (answer.kind === 'pass') return { ok: true, value: null };
        if (answer.kind !== 'seat') return { ok: false };
        const chosen = candidates.find((each) => each.seat === answer.seat);
        if (!chosen) return { ok: false };
        return { ok: true, value: chosen };
      },
    );
  }

  askForPlayersChosen(
    player: Player,
    candidates: Player[],
    opts: { min: number; max: number; reason: string },
  ): Promise<Player[] | null> {
    const core: Omit<ChoosePlayersPrompt, 'view'> = {
      kind: 'choose-players',
      seat: player.seat,
      candidateSeats: candidates.map((each) => each.seat),
      min: opts.min,
      max: opts.max,
      reason: opts.reason,
    };
    const prompt: ChoosePlayersPrompt = { ...core, view: buildPromptView(core, this.viewPlayers()) };
    return this.open<Player[] | null>(
      'choose-players',
      player.seat,
      prompt,
      () => fallbackFor('choose-players', { candidates, min: opts.min }),
      (answer) => {
        if (answer.kind === 'pass') return { ok: true, value: null };
        if (answer.kind !== 'seats') return { ok: false };
        if (answer.seats.length < opts.min || answer.seats.length > opts.max) return { ok: false };
        const mapped: Player[] = [];
        const seen = new Set<number>();
        for (const seat of answer.seats) {
          if (seen.has(seat)) return { ok: false };
          const chosen = candidates.find((each) => each.seat === seat);
          if (!chosen) return { ok: false };
          seen.add(seat);
          mapped.push(chosen);
        }
        return { ok: true, value: mapped };
      },
    );
  }

  askForSkillInvoke(player: Player, skill: string, data?: unknown): Promise<boolean> {
    const core: Omit<InvokeSkillPrompt, 'view'> = {
      kind: 'invoke-skill',
      seat: player.seat,
      skill,
      hint: projectInvokeSkillHint(skill, data),
    };
    const prompt: InvokeSkillPrompt = { ...core, view: buildPromptView(core, this.viewPlayers()) };
    return this.open<boolean>(
      'invoke-skill',
      player.seat,
      prompt,
      () => fallbackFor('invoke-skill'),
      (answer) => {
        if (answer.kind !== 'invoke') return { ok: false };
        return { ok: true, value: answer.value };
      },
    );
  }

  askForDiscard(player: Player, req: DiscardRequest): Promise<Card[]> {
    const table = cardTable(req.candidates, this.resolveCard());
    const allowCancel = req.allowCancel === true;
    const core: Omit<DiscardPrompt, 'view'> = {
      kind: 'discard',
      seat: player.seat,
      options: table.options,
      count: req.count,
      ...(req.reason !== undefined ? { reason: req.reason } : {}),
      ...(req.purpose ? { purpose: req.purpose } : {}),
      ...(req.asCard !== undefined ? { asCard: req.asCard } : {}),
      allowCancel,
    };
    const prompt: DiscardPrompt = { ...core, view: buildPromptView(core, this.viewPlayers()) };
    return this.open<Card[]>(
      'discard',
      player.seat,
      prompt,
      () => fallbackFor('discard', req),
      (answer) => {
        if (answer.kind !== 'cards') return { ok: false };
        const mapped: Card[] = [];
        const seen = new Set<string>();
        for (const optionId of answer.optionIds) {
          const card = table.map.get(optionId);
          if (!card || seen.has(optionId)) return { ok: false };
          seen.add(optionId);
          mapped.push(card);
        }
        if (mapped.length === 0 && allowCancel) return { ok: true, value: [] };
        if (mapped.length !== req.count) return { ok: false };
        return { ok: true, value: mapped };
      },
    );
  }

  askForCardChosen(player: Player, req: CardChoiceRequest): Promise<Card | null> {
    const table = cardTable(req.visible, this.resolveCard());
    const core: Omit<ChooseCardPrompt, 'view'> = {
      kind: 'choose-card',
      seat: player.seat,
      targetSeat: req.target.seat,
      options: table.options,
      handCount: req.handCount,
      reason: req.reason,
    };
    const prompt: ChooseCardPrompt = { ...core, view: buildPromptView(core, this.viewPlayers()) };
    return this.open<Card | null>(
      'choose-card',
      player.seat,
      prompt,
      () => fallbackFor('choose-card', req),
      (answer) => {
        if (answer.kind === 'card') {
          const card = table.map.get(answer.optionId);
          if (!card) return { ok: false };
          return { ok: true, value: card };
        }
        if (answer.kind === 'hidden-hand') {
          if (req.handCount <= 0) return { ok: false };
          return { ok: true, value: null };
        }
        return { ok: false };
      },
    );
  }

  askForGuanxing(player: Player, req: GuanxingRequest): Promise<GuanxingAnswer | null> {
    const table = cardTable(req.cards, this.resolveCard());
    const core: Omit<GuanxingPrompt, 'view'> = {
      kind: 'guanxing',
      seat: player.seat,
      cards: table.options,
      reason: 'guanxing',
    };
    const prompt: GuanxingPrompt = { ...core, view: buildPromptView(core, this.viewPlayers()) };
    return this.open<GuanxingAnswer | null>(
      'guanxing',
      player.seat,
      prompt,
      () => fallbackFor('guanxing'),
      (answer) => {
        if (answer.kind === 'pass') return { ok: true, value: null };
        if (answer.kind !== 'guanxing') return { ok: false };
        const seen = new Set<string>();
        const pick = (optionIds: readonly string[]): Card[] | null => {
          const out: Card[] = [];
          for (const optionId of optionIds) {
            const card = table.map.get(optionId);
            if (!card || seen.has(optionId)) return null;
            seen.add(optionId);
            out.push(card);
          }
          return out;
        };
        const top = pick(answer.top);
        if (!top) return { ok: false };
        const bottom = pick(answer.bottom);
        if (!bottom) return { ok: false };
        if (seen.size !== req.cards.length) return { ok: false };
        // 原 req.cards 实例（arrangeDrawPile 直接拼进牌堆）
        return { ok: true, value: { top, bottom } };
      },
    );
  }

  // ── 会话侧入口 ──────────────────────────────────────────────────────────────

  /** ack 水位推进后由 channel 回调：达到依赖则释放 prompt 并启动权威计时。 */
  onAckAdvanced(): void {
    this.tryRelease();
  }

  handleAnswer(requestId: string, answer: Answer): RemoteHandleResult {
    const pending = this.active;
    if (!pending || pending.requestId !== requestId || pending.state !== 'released') {
      return { ok: false, code: 'STALE_REQUEST' };
    }
    if (this.expired(pending)) {
      this.settle(pending, 'timeout', pending.fallback());
      return { ok: false, code: 'STALE_REQUEST' };
    }
    const result = pending.validate(answer);
    if (!result.ok) return { ok: false, code: 'INVALID_ANSWER' };
    this.settle(pending, 'answered', result.value);
    return { ok: true };
  }

  handleCancel(requestId: string): RemoteHandleResult {
    const pending = this.active;
    if (!pending || pending.requestId !== requestId || pending.state !== 'released') {
      return { ok: false, code: 'STALE_REQUEST' };
    }
    if (this.expired(pending)) {
      this.settle(pending, 'timeout', pending.fallback());
      return { ok: false, code: 'STALE_REQUEST' };
    }
    this.settle(pending, 'cancelled', pending.fallback());
    return { ok: true };
  }

  handleQueryTargets(requestId: string, optionId: string, selectedSeats: readonly number[]): RemoteQueryResult {
    const pending = this.active;
    if (!pending || pending.requestId !== requestId || pending.state !== 'released' || !pending.queryTargets) {
      return { ok: false };
    }
    if (this.expired(pending)) {
      this.settle(pending, 'timeout', pending.fallback());
      return { ok: false };
    }
    const legalSeats = pending.queryTargets(optionId, selectedSeats);
    if (legalSeats === null) return { ok: false };
    return { ok: true, legalSeats };
  }

  /** 断线/离开/关停：取消当前 pending 并以内部取消错误拒绝引擎；不发 promptClosed。幂等。 */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const pending = this.active;
    this.active = null;
    if (pending && pending.state !== 'settled') {
      pending.state = 'settled';
      this.clearTimer(pending);
      pending.reject(new SessionCancelledError());
    }
  }

  // ── 内部 ────────────────────────────────────────────────────────────────────

  private open<T>(
    kind: PromptKind,
    seat: number,
    prompt: PromptBody,
    fallback: () => unknown,
    validate: (answer: Answer) => Validation,
    queryTargets?: (optionId: string, selectedSeats: readonly number[]) => number[] | null,
  ): Promise<T> {
    if (this.disposed) return Promise.reject(new SessionCancelledError());
    if (this.active) throw new Error(`RemoteHumanAgent: 已有未完成询问 ${this.active.requestId}，不能再发起 ${kind}`);
    this.deps.onBeforeOpen?.();
    const requestId = this.deps.channel.nextRequestId();
    const dependsOnSeq = this.deps.channel.lastAssignedSeq;
    return new Promise<T>((resolve, reject) => {
      const pending: Pending = {
        requestId,
        kind,
        seat,
        prompt,
        dependsOnSeq,
        state: 'waiting-ack',
        fallback,
        validate,
        ...(queryTargets ? { queryTargets } : {}),
        resolve: resolve as (value: unknown) => void,
        reject,
      };
      this.active = pending;
      this.tryRelease();
    });
  }

  private tryRelease(): void {
    const pending = this.active;
    if (!pending || pending.state !== 'waiting-ack' || this.disposed) return;
    const channel = this.deps.channel;
    if (channel.closed) return;
    if (channel.ackSeq < pending.dependsOnSeq) return;
    pending.state = 'released';
    const timer = this.deps.timer;
    if (timer.mode === 'finite') {
      pending.deadlineAt = this.deps.clock.now() + timer.timeoutMs;
      pending.timer = this.deps.scheduler.setTimeout(() => this.onTimeout(pending), timer.timeoutMs);
    }
    channel.pushDisplay({ v: 3, t: 'prompt', requestId: pending.requestId, prompt: pending.prompt, timer });
  }

  private expired(pending: Pending): boolean {
    return pending.deadlineAt !== undefined && this.deps.clock.now() >= pending.deadlineAt;
  }

  private onTimeout(pending: Pending): void {
    if (this.active !== pending || pending.state !== 'released') return;
    this.settle(pending, 'timeout', pending.fallback());
  }

  /** 唯一原子结清入口：清 timer → 清 active → 先发 promptClosed(seq) → 再 resolve 引擎。 */
  private settle(pending: Pending, reason: 'answered' | 'timeout' | 'cancelled', value: unknown): void {
    if (pending.state === 'settled') return;
    pending.state = 'settled';
    this.clearTimer(pending);
    if (this.active === pending) this.active = null;
    if (!this.disposed) {
      this.deps.channel.pushDisplay({ v: 3, t: 'promptClosed', requestId: pending.requestId, reason });
    }
    pending.resolve(value);
  }

  private clearTimer(pending: Pending): void {
    if (pending.timer !== undefined) {
      this.deps.scheduler.clearTimeout(pending.timer);
      pending.timer = undefined;
    }
    pending.deadlineAt = undefined;
  }

  private validateUse(
    player: Player,
    req: UseCardRequest,
    table: CandidateTable,
    answer: Answer,
    allowSkill: boolean,
  ): Validation {
    if (answer.kind === 'pass') return { ok: true, value: null };
    if (answer.kind === 'skill') {
      if (!allowSkill) return { ok: false };
      const play = req as PlayRequest;
      const options = (play.activeSkills ?? []).map((option) => option.skill);
      if (!options.includes(answer.skill)) return { ok: false };
      return { ok: true, value: { skill: answer.skill } };
    }
    if (answer.kind !== 'use') return { ok: false };
    const candidate = table.list.get(answer.optionId);
    if (!candidate) return { ok: false };
    const mapped = this.mapUseTargets(player, req, candidate, answer.targetSeats);
    if (!mapped) return { ok: false };
    return { ok: true, value: mapped };
  }

  private mapUseTargets(
    player: Player,
    req: UseCardRequest,
    candidate: CardCandidate,
    targetSeats: readonly number[],
  ): UseCardAnswer | null {
    const requiresTargets = candidate.targets.length > 0;
    const minTargets = candidate.minTargets ?? (requiresTargets ? 1 : 0);
    if (!requiresTargets) {
      if (targetSeats.length !== 0) return null;
      return { card: candidate.card, targets: [] };
    }
    if (targetSeats.length < minTargets) return null;
    const allowed = req.allowedTargets ? new Set(req.allowedTargets.map((each) => each.seat)) : null;
    const selected: Player[] = [];
    for (const seat of targetSeats) {
      if (allowed && !allowed.has(seat)) return null;
      if (selected.some((each) => each.seat === seat)) return null;
      const target = this.deps.room.players.find((each) => each.seat === seat);
      if (!target) return null;
      if (!canSelectTarget(this.deps.room, player, candidate.card, selected, target)) return null;
      selected.push(target);
    }
    return { card: candidate.card, targets: selected };
  }

  private queryUseTargets(
    player: Player,
    req: UseCardRequest,
    table: CandidateTable,
    optionId: string,
    selectedSeats: readonly number[],
  ): number[] | null {
    const candidate = table.list.get(optionId);
    if (!candidate || candidate.targets.length === 0) return null;
    const allowed = req.allowedTargets ? new Set(req.allowedTargets.map((each) => each.seat)) : null;
    const room = this.deps.room;
    const selected: Player[] = [];
    for (const seat of selectedSeats) {
      if (allowed && !allowed.has(seat)) return null;
      if (selected.some((each) => each.seat === seat)) return null;
      const target = room.players.find((each) => each.seat === seat);
      if (!target) return null;
      if (!canSelectTarget(room, player, candidate.card, selected, target)) return null;
      selected.push(target);
    }
    const legalSeats: number[] = [];
    for (const each of [...room.players].sort((a, b) => a.seat - b.seat)) {
      if (selected.some((target) => target.seat === each.seat)) continue;
      if (allowed && !allowed.has(each.seat)) continue;
      if (canSelectTarget(room, player, candidate.card, selected, each)) legalSeats.push(each.seat);
    }
    return legalSeats;
  }
}

