import { parseServerMessage } from '../../../src/protocol';
import type {
  Answer,
  LogEntry,
  OutcomeView,
  PromptBody,
  ServerMessage,
  ViewerState,
} from '../../../src/protocol';
import type { ReceivedFrame } from './memory-client';

/** bot 只需要的最小传输面：内存客户端与真实 WebSocket 适配器都满足。 */
export interface BotTransport {
  next(timeoutMs?: number): Promise<ReceivedFrame>;
  send(message: Record<string, unknown>): void;
  ack(seq: number): void;
}

/** 协议层测试 bot 的决策记录（按 prompt DTO 的顺序索引表达，用于直驱引擎回放）。 */
export type RecordedDecision =
  | { readonly kind: 'play'; readonly choice: null | { readonly skill: string } | { readonly index: number; readonly targetSeats: readonly number[] } }
  | { readonly kind: 'use-card'; readonly choice: null | { readonly index: number; readonly targetSeats: readonly number[] } }
  | { readonly kind: 'respond-card'; readonly choice: null | { readonly index: number } }
  | { readonly kind: 'select-cards'; readonly choice: null | { readonly indices: readonly number[] } }
  | { readonly kind: 'discard'; readonly indices: readonly number[] }
  | { readonly kind: 'choice'; readonly value: string }
  | { readonly kind: 'choose-player'; readonly seat: number | null }
  | { readonly kind: 'choose-players'; readonly seats: null | readonly number[] }
  | { readonly kind: 'invoke-skill'; readonly value: boolean }
  | { readonly kind: 'choose-card'; readonly choice: null | { readonly index: number } }
  | { readonly kind: 'guanxing'; readonly choice: null | { readonly top: readonly number[]; readonly bottom: readonly number[] } };

export interface ProtocolBotOptions {
  /** 选将时优先选的武将 key（如 zhugeliang），不在候选则选第一项 */
  readonly preferGeneral?: string;
  /** 每个 prompt 决定前可选钩子（测试注入暂停/断言；抛错会终止 bot） */
  readonly beforeAnswer?: (prompt: PromptBody, requestId: string) => Promise<void> | void;
  /** 收到每帧后的观察钩子 */
  readonly onMessage?: (message: ServerMessage) => void;
  /** 是否自动累计 ack（默认 true） */
  readonly autoAck?: boolean;
}

export interface BotResult {
  readonly outcome: OutcomeView;
  readonly state: ViewerState | null;
  readonly viewerSeat: number;
  readonly logs: readonly LogEntry[];
  readonly messages: readonly ServerMessage[];
  readonly mistakes: readonly string[];
}

/**
 * 只读协议 DTO 的确定性测试客户端：只回 optionId / seat / skill / choice / boolean / ack，
 * 不 import 任何 engine 私有对象。用真实 SessionHost + GameSession 打完整局。
 */
export class ProtocolBot {
  readonly messages: ServerMessage[] = [];
  readonly logs: LogEntry[] = [];
  readonly decisions: RecordedDecision[] = [];
  readonly promptKinds: string[] = [];
  readonly eventKinds: string[] = [];
  readonly errors: { code: string; message: string }[] = [];
  readonly queries: { queryId: string; requestId: string; optionId: string; selectedSeats: readonly number[]; legal: readonly number[] }[] = [];
  readonly mistakes: string[] = [];
  state: ViewerState | null = null;
  viewerSeat = -1;
  outcome: OutcomeView | null = null;
  byes: string[] = [];
  private done = false;
  private sawGameOver = false;
  private resolveResult: ((result: BotResult) => void) | null = null;
  private rejectResult: ((error: unknown) => void) | null = null;
  private queryCounter = 0;
  private pendingQueries = new Map<string, { resolve: (seats: readonly number[]) => void; record: { legal: number[] } }>();

  constructor(
    private readonly client: BotTransport,
    private readonly options: ProtocolBotOptions = {},
  ) {}

  /** 启动泵并等到 gameOver（或 bye/错误）。 */
  run(): Promise<BotResult> {
    const promise = new Promise<BotResult>((resolve, reject) => {
      this.resolveResult = resolve;
      this.rejectResult = reject;
    });
    void this.pump();
    return promise;
  }

  private fail(error: unknown): void {
    if (this.done) return;
    this.done = true;
    this.rejectResult?.(error);
  }

  private async pump(): Promise<void> {
    try {
      while (!this.done) {
        const raw = await this.client.next(30000);
        await this.handleFrame(raw);
      }
    } catch (error) {
      this.fail(error);
    }
  }

  private async handleFrame(raw: ReceivedFrame): Promise<void> {
    const parsed = parseServerMessage(raw);
    if (!parsed.ok) throw new Error(`server emitted invalid frame: ${parsed.code} ${parsed.message}: ${JSON.stringify(raw).slice(0, 300)}`);
    const msg = parsed.value;
    this.messages.push(msg);
    this.options.onMessage?.(msg);
    if ('seq' in msg) {
      this.viewerSeat = this.viewerSeat >= 0 ? this.viewerSeat : -1;
      if (this.options.autoAck !== false) this.client.ack(msg.seq);
    }
    switch (msg.t) {
      case 'hello':
        return;
      case 'started':
        this.viewerSeat = msg.viewerSeat;
        return;
      case 'event':
        this.state = msg.event.state;
        this.eventKinds.push(msg.event.kind);
        return;
      case 'log':
        this.logs.push(...msg.entries);
        if (this.sawGameOver) this.finish();
        return;
      case 'gameOver':
        // gameOver 之后紧接终局日志（同一次同步入队）；等它处理完再 resolve，保证 logs 完整
        this.outcome = msg.outcome;
        this.sawGameOver = true;
        return;
      case 'prompt': {
        const task = this.decide(msg.prompt, msg.requestId);
        task.catch((error: unknown) => this.fail(error));
        return;
      }
      case 'targets': {
        const pending = this.pendingQueries.get(msg.queryId);
        if (pending) {
          this.pendingQueries.delete(msg.queryId);
          pending.record.legal = [...msg.legalSeats];
          pending.resolve(msg.legalSeats);
        }
        return;
      }
      case 'error': {
        this.errors.push({ code: msg.code, message: msg.message });
        const queryId = msg.ref?.queryId;
        if (queryId !== undefined) {
          const pending = this.pendingQueries.get(queryId);
          if (pending) {
            this.pendingQueries.delete(queryId);
            pending.resolve([]);
          }
        }
        return;
      }
      case 'bye':
        this.byes.push(msg.reason);
        this.fail(new Error(`server said bye: ${msg.reason}`));
        return;
      case 'promptClosed':
      default:
        if (this.sawGameOver) this.finish();
        return;
    }
  }

  private finish(): void {
    if (this.done || !this.outcome) return;
    this.done = true;
    this.resolveResult?.({
      outcome: this.outcome,
      state: this.state,
      viewerSeat: this.viewerSeat,
      logs: this.logs,
      messages: this.messages,
      mistakes: this.mistakes,
    });
  }

  private sendAnswer(requestId: string, answer: Answer): void {
    this.client.send({ t: 'answer', requestId, answer });
  }

  private queryTargets(requestId: string, optionId: string, selectedSeats: readonly number[]): Promise<readonly number[]> {
    const queryId = `q${++this.queryCounter}`;
    return new Promise<readonly number[]>((resolve) => {
      const record = { queryId, requestId, optionId, selectedSeats: [...selectedSeats], legal: [] as number[] };
      this.queries.push(record);
      this.pendingQueries.set(queryId, { resolve, record });
      this.client.send({ t: 'queryTargets', queryId, requestId, optionId, selectedSeats: [...selectedSeats] });
    });
  }

  private async chooseUseCandidate(
    prompt: Extract<PromptBody, { kind: 'play' | 'use-card' }>,
    requestId: string,
  ): Promise<{ index: number; targetSeats: number[] } | null> {
    for (let index = 0; index < prompt.candidates.length; index += 1) {
      const candidate = prompt.candidates[index]!;
      if (!candidate.requiresTargets) return { index, targetSeats: [] };
      const selected: number[] = [];
      while (selected.length < candidate.minTargets) {
        const legal = await this.queryTargets(requestId, candidate.optionId, selected);
        const next = legal.find((seat) => !selected.includes(seat));
        if (next === undefined) break;
        selected.push(next);
      }
      if (selected.length >= candidate.minTargets) return { index, targetSeats: selected };
    }
    return null;
  }

  private async decide(prompt: PromptBody, requestId: string): Promise<void> {
    this.promptKinds.push(prompt.kind);
    if (prompt.kind !== 'choice' && prompt.kind !== 'respond-card' && this.viewerSeat >= 0 && prompt.seat !== this.viewerSeat) {
      this.mistakes.push(`prompt for seat ${prompt.seat} delivered to viewer ${this.viewerSeat}`);
    }
    await this.options.beforeAnswer?.(prompt, requestId);
    switch (prompt.kind) {
      case 'play': {
        const picked = await this.chooseUseCandidate(prompt, requestId);
        if (!picked) {
          this.decisions.push({ kind: 'play', choice: null });
          this.sendAnswer(requestId, { kind: 'pass' });
          return;
        }
        this.decisions.push({ kind: 'play', choice: picked });
        this.sendAnswer(requestId, { kind: 'use', optionId: prompt.candidates[picked.index]!.optionId, targetSeats: picked.targetSeats });
        return;
      }
      case 'use-card': {
        const picked = await this.chooseUseCandidate(prompt, requestId);
        if (!picked) {
          this.decisions.push({ kind: 'use-card', choice: null });
          this.sendAnswer(requestId, { kind: 'pass' });
          return;
        }
        this.decisions.push({ kind: 'use-card', choice: picked });
        this.sendAnswer(requestId, { kind: 'use', optionId: prompt.candidates[picked.index]!.optionId, targetSeats: picked.targetSeats });
        return;
      }
      case 'respond-card': {
        const first = prompt.options[0];
        if (!first) {
          this.decisions.push({ kind: 'respond-card', choice: null });
          this.sendAnswer(requestId, { kind: 'pass' });
          return;
        }
        this.decisions.push({ kind: 'respond-card', choice: { index: 0 } });
        this.sendAnswer(requestId, { kind: 'card', optionId: first.optionId });
        return;
      }
      case 'select-cards': {
        if (!prompt.forced && prompt.min === 0) {
          this.decisions.push({ kind: 'select-cards', choice: null });
          this.sendAnswer(requestId, { kind: 'pass' });
          return;
        }
        const indices = prompt.options.slice(0, Math.max(prompt.min, prompt.forced ? prompt.min : 0)).map((_, index) => index);
        this.decisions.push({ kind: 'select-cards', choice: { indices } });
        this.sendAnswer(requestId, { kind: 'cards', optionIds: indices.map((index) => prompt.options[index]!.optionId) });
        return;
      }
      case 'discard': {
        if (prompt.options.length < prompt.count) {
          if (prompt.allowCancel) {
            this.decisions.push({ kind: 'discard', indices: [] });
            this.sendAnswer(requestId, { kind: 'cards', optionIds: [] });
            return;
          }
          throw new Error(`discard prompt has fewer candidates (${prompt.options.length}) than count ${prompt.count}`);
        }
        const indices = prompt.options.slice(0, prompt.count).map((_, index) => index);
        this.decisions.push({ kind: 'discard', indices });
        this.sendAnswer(requestId, { kind: 'cards', optionIds: indices.map((index) => prompt.options[index]!.optionId) });
        return;
      }
      case 'choice': {
        const preferred =
          prompt.skill === 'general-selection' && this.options.preferGeneral && prompt.choices.includes(this.options.preferGeneral)
            ? this.options.preferGeneral
            : prompt.choices[0];
        if (preferred === undefined) throw new Error('choice prompt with no choices');
        this.decisions.push({ kind: 'choice', value: preferred });
        this.sendAnswer(requestId, { kind: 'choice', value: preferred });
        return;
      }
      case 'choose-player': {
        const seat = prompt.candidateSeats[0];
        if (seat === undefined) {
          this.decisions.push({ kind: 'choose-player', seat: null });
          this.sendAnswer(requestId, { kind: 'pass' });
          return;
        }
        this.decisions.push({ kind: 'choose-player', seat });
        this.sendAnswer(requestId, { kind: 'seat', seat });
        return;
      }
      case 'choose-players': {
        const seats = prompt.candidateSeats.slice(0, Math.max(0, prompt.min));
        this.decisions.push({ kind: 'choose-players', seats });
        this.sendAnswer(requestId, { kind: 'seats', seats });
        return;
      }
      case 'invoke-skill': {
        this.decisions.push({ kind: 'invoke-skill', value: true });
        this.sendAnswer(requestId, { kind: 'invoke', value: true });
        return;
      }
      case 'choose-card': {
        const first = prompt.options[0];
        if (first) {
          this.decisions.push({ kind: 'choose-card', choice: { index: 0 } });
          this.sendAnswer(requestId, { kind: 'card', optionId: first.optionId });
          return;
        }
        if (prompt.handCount > 0) {
          this.decisions.push({ kind: 'choose-card', choice: null });
          this.sendAnswer(requestId, { kind: 'hidden-hand' });
          return;
        }
        throw new Error('choose-card prompt with no visible cards and no hidden hand');
      }
      case 'guanxing': {
        const top = prompt.cards.map((_, index) => index).reverse();
        this.decisions.push({ kind: 'guanxing', choice: { top, bottom: [] } });
        this.sendAnswer(requestId, { kind: 'guanxing', top: top.map((index) => prompt.cards[index]!.optionId), bottom: [] });
        return;
      }
      default:
        throw new Error(`unexpected prompt kind: ${(prompt as { kind: string }).kind}`);
    }
  }
}
