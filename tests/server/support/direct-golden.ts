import { AiAgent } from '../../../src/ai/ai-agent';
import { Notify, Player, Room, startSession } from '../../../src/engine';
import type {
  Agent,
  Card,
  CardChoiceRequest,
  CardRequest,
  ChoiceRequest,
  DiscardRequest,
  GuanxingAnswer,
  GuanxingRequest,
  PlayAnswer,
  PlayRequest,
  SelectCardsRequest,
  UseCardAnswer,
  UseCardRequest,
} from '../../../src/engine';
import { isAskNotify } from '../../../src/server/projection/events';
import { projectViewer } from '../../../src/server/projection/viewer';
import { logEntries } from '../../../src/shared/log';
import type { LogEntry, OutcomeView, RoleKey } from '../../../src/protocol';
import type { RecordedDecision } from './protocol-bot';

/**
 * 进程内直驱引擎回放：把协议 bot 的 DTO 顺序决策（index/seat/skill/choice/boolean）
 * 在真实 Agent 接口上逐项映射回本次直驱 Room 的权威对象（req.candidates[index]、req.cards[index]…）。
 * 用于 golden：同一显式答案序列下，直驱引擎 vs 经 server 的最终状态/日志/终局一致。
 */
export class ReplayAgent implements Agent {
  private cursor = 0;

  constructor(private readonly decisions: readonly RecordedDecision[]) {}

  get remaining(): number {
    return this.decisions.length - this.cursor;
  }

  private take<K extends RecordedDecision['kind']>(kind: K): Extract<RecordedDecision, { kind: K }> {
    const decision = this.decisions[this.cursor];
    this.cursor += 1;
    if (!decision || decision.kind !== kind) {
      throw new Error(`golden replay desync: expected ${kind}, got ${decision?.kind ?? 'end'}`);
    }
    return decision as Extract<RecordedDecision, { kind: K }>;
  }

  private target(player: Player, seat: number): Player {
    const found = player.room.players.find((each) => each.seat === seat);
    if (!found) throw new Error(`golden replay: unknown target seat ${seat}`);
    return found;
  }

  private mapped(player: Player, choice: { index: number; targetSeats: readonly number[] }, card: Card): UseCardAnswer {
    return { card, targets: choice.targetSeats.map((seat) => this.target(player, seat)) };
  }

  askForPlayAction(player: Player, req: PlayRequest): Promise<PlayAnswer | null> {
    const decision = this.take('play');
    if (decision.choice === null) return Promise.resolve(null);
    if ('skill' in decision.choice) return Promise.resolve({ skill: decision.choice.skill });
    const candidate = req.candidates[decision.choice.index];
    if (!candidate) throw new Error('golden replay: play candidate index out of range');
    return Promise.resolve(this.mapped(player, decision.choice, candidate.card));
  }

  askForUseCard(player: Player, req: UseCardRequest): Promise<UseCardAnswer | null> {
    const decision = this.take('use-card');
    if (decision.choice === null) return Promise.resolve(null);
    const candidate = req.candidates[decision.choice.index];
    if (!candidate) throw new Error('golden replay: use-card candidate index out of range');
    return Promise.resolve(this.mapped(player, decision.choice, candidate.card));
  }

  askForCard(_player: Player, req: CardRequest): Promise<Card | null> {
    const decision = this.take('respond-card');
    if (decision.choice === null) return Promise.resolve(null);
    const card = req.candidates[decision.choice.index];
    if (!card) throw new Error('golden replay: respond-card candidate index out of range');
    return Promise.resolve(card);
  }

  askForCards(_player: Player, req: SelectCardsRequest): Promise<Card[] | null> {
    const decision = this.take('select-cards');
    if (decision.choice === null) return Promise.resolve(null);
    return Promise.resolve(decision.choice.indices.map((index) => {
      const card = req.candidates[index];
      if (!card) throw new Error('golden replay: select-cards index out of range');
      return card;
    }));
  }

  askForChoice(_player: Player, req: ChoiceRequest): Promise<string> {
    const decision = this.take('choice');
    if (!req.choices.includes(decision.value)) throw new Error('golden replay: choice not in request');
    return Promise.resolve(decision.value);
  }

  askForPlayerChosen(_player: Player, candidates: Player[], _reason: string): Promise<Player | null> {
    const decision = this.take('choose-player');
    if (decision.seat === null) return Promise.resolve(null);
    const chosen = candidates.find((each) => each.seat === decision.seat);
    if (!chosen) throw new Error('golden replay: chosen player not in candidates');
    return Promise.resolve(chosen);
  }

  askForPlayersChosen(
    _player: Player,
    candidates: Player[],
    opts: { min: number; max: number; reason: string },
  ): Promise<Player[] | null> {
    const decision = this.take('choose-players');
    if (decision.seats === null) return Promise.resolve(null);
    if (decision.seats.length < opts.min || decision.seats.length > opts.max) {
      throw new Error('golden replay: choose-players out of range');
    }
    const mapped = decision.seats.map((seat) => {
      const chosen = candidates.find((each) => each.seat === seat);
      if (!chosen) throw new Error('golden replay: chosen player not in candidates');
      return chosen;
    });
    return Promise.resolve(mapped);
  }

  askForSkillInvoke(_player: Player, _skill: string, _data?: unknown): Promise<boolean> {
    return Promise.resolve(this.take('invoke-skill').value);
  }

  askForDiscard(_player: Player, req: DiscardRequest): Promise<Card[]> {
    const decision = this.take('discard');
    return Promise.resolve(decision.indices.map((index) => {
      const card = req.candidates[index];
      if (!card) throw new Error('golden replay: discard index out of range');
      return card;
    }));
  }

  askForCardChosen(_player: Player, req: CardChoiceRequest): Promise<Card | null> {
    const decision = this.take('choose-card');
    if (decision.choice === null) return Promise.resolve(null);
    const card = req.visible[decision.choice.index];
    if (!card) throw new Error('golden replay: choose-card index out of range');
    return Promise.resolve(card);
  }

  askForGuanxing(_player: Player, req: GuanxingRequest): Promise<GuanxingAnswer | null> {
    const decision = this.take('guanxing');
    if (decision.choice === null) return Promise.resolve(null);
    const pick = (indices: readonly number[]): Card[] => indices.map((index) => {
      const card = req.cards[index];
      if (!card) throw new Error('golden replay: guanxing index out of range');
      return card;
    });
    return Promise.resolve({ top: pick(decision.choice.top), bottom: pick(decision.choice.bottom) });
  }
}

export interface DirectGoldenResult {
  readonly logs: LogEntry[];
  readonly outcome: OutcomeView;
  readonly finalState: ReturnType<typeof projectViewer>;
  readonly humanSeat: number;
  readonly remainingDecisions: number;
}

export interface DirectGoldenOptions {
  readonly seed: number;
  readonly seatCount: number;
  /** undefined = 由 room.rng.pick 随机（仅 >2 人）；指定则先消费选座随机再覆盖 */
  readonly debugSeat?: number;
  readonly decisions: readonly RecordedDecision[];
  /** 测试观察：每次 GameStart 之后的通知（以及终局后）回调权威 Room（仅测试进程内直驱；不经过网络） */
  readonly onRoom?: (room: Room, humanSeat: number) => void;
}

/**
 * 进程内直驱真实引擎：与 GameSession 相同的建局顺序（Room → >2 人先 rng.pick →
 * Player(人类=ReplayAgent，其余 AiAgent delay0) → startSession）。日志/终局由同一 shared
 * logEntries 与同一 Outbox 路由口径采集，用于对照服务端线上输出。
 */
export async function runDirectGolden(options: DirectGoldenOptions): Promise<DirectGoldenResult> {
  const logs: LogEntry[] = [];
  let human: Player | null = null;
  let started = false;
  let gameOver: { winners: Player[]; turn?: number } | null = null;
  let roomRef: Room | null = null;
  let humanSeatRef = 0;
  const presenter = {
    onNotify(type: Notify, payload: unknown): void {
      if (type === Notify.AiThinking || isAskNotify(type)) return;
      if (!started) {
        if (type !== Notify.GameStart) return;
        started = true;
      }
      if (type === Notify.GameOver) {
        const record = payload as { winners: Player[]; turn?: number };
        gameOver = record;
      }
      if (human) {
        const entries = logEntries(type, payload, { human });
        if (entries.length > 0) logs.push(...entries);
      }
      if (roomRef && options.onRoom) options.onRoom(roomRef, humanSeatRef);
    },
  };
  const room = new Room({ seed: options.seed, presenter });
  let humanSeat: number;
  if (options.seatCount > 2) {
    const randomSeat = room.rng.pick([...Array(options.seatCount).keys()]) ?? 0;
    humanSeat = options.debugSeat ?? randomSeat;
  } else {
    humanSeat = options.debugSeat ?? 0;
  }
  roomRef = room;
  humanSeatRef = humanSeat;
  const replay = new ReplayAgent(options.decisions);
  const players: Player[] = [];
  for (let seat = 0; seat < options.seatCount; seat += 1) {
    const isHuman = seat === humanSeat;
    const player = new Player(
      seat,
      seat,
      isHuman ? '你' : `电脑${seat}`,
      4,
      isHuman ? replay : new AiAgent({ delayMs: 0 }),
    );
    players.push(room.addPlayer(player));
    if (isHuman) human = player;
  }
  await startSession(room, players);
  if (!gameOver) throw new Error('direct golden: GameOver was not notified');
  const captured = gameOver as { winners: Player[]; turn?: number };
  const roles: { seat: number; role: RoleKey }[] = [...room.players]
    .sort((a, b) => a.seat - b.seat)
    .map((player) => ({ seat: player.seat, role: player.role as RoleKey }));
  const outcome: OutcomeView = {
    winnerSeats: captured.winners.map((player) => player.seat),
    revealedRoles: roles,
    ...(typeof captured.turn === 'number' ? { turn: captured.turn } : {}),
  };
  const finalState = projectViewer({ room, humanSeat, turnSeat: null }, humanSeat);
  if (options.onRoom) options.onRoom(room, humanSeat);
  return { logs, outcome, finalState, humanSeat, remainingDecisions: replay.remaining };
}
