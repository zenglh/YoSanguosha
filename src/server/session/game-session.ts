import { randomInt } from 'node:crypto';
import { AiAgent } from '../../ai/ai-agent';
import { Player, Room, startSession } from '../../engine';
import { successorSeed, seatsForMode, timeoutMsFor } from '../../shared/game-setup';
import type { Answer, PromptTimer, StartSetup } from '../../protocol';
import { OutboxPresenter } from '../outbox';
import type { ConnectionChannel } from './channel';
import { CloseCode } from './channel';
import type { Clock, Scheduler } from './clock';
import { RemoteHumanAgent, SessionCancelledError } from './remote-human-agent';
import type { RemoteHandleResult, RemoteQueryResult } from './remote-human-agent';

export type GameSessionState = 'idle' | 'running' | 'finished' | 'disposed';

export interface GameSessionDeps {
  readonly channel: ConnectionChannel;
  readonly clock: Clock;
  readonly scheduler: Scheduler;
  /** 每局新 gameId（连接内/进程内唯一、不参与鉴权） */
  readonly nextGameId: () => string;
  /** 默认开局的非零 uint32 种子来源（测试可注入）；默认 node:crypto.randomInt */
  readonly randomSeed?: () => number;
  /** 正常终局后回调（SessionHost 用来启动 finished 保留 TTL） */
  readonly onFinished?: () => void;
  /** 服务端内部诊断（stderr；只写最小会话/错误码，不含 token/手牌/raw payload） */
  readonly logError?: (message: string) => void;
}

/** 生效座位数：`debug.players ?? seatsForMode(mode)`（产品只 2 或 5；调试可 6/7/8）。 */
export function effectiveSeatCount(setup: StartSetup): number {
  return setup.debug?.players ?? seatsForMode(setup.mode);
}

/** 协议层已校验形状；这里再做业务校验（人数/座位界内/时限）。非法不建局、不消耗随机。 */
export function validateSetup(setup: StartSetup): boolean {
  if (setup.mode !== '1v1' && setup.mode !== 'identity5') return false;
  if (setup.timer !== 30 && setup.timer !== 60 && setup.timer !== 120 && setup.timer !== 'unlimited') return false;
  if (setup.seed !== undefined && !Number.isSafeInteger(setup.seed)) return false;
  if (setup.debug !== undefined) {
    if (setup.debug.players !== undefined && ![2, 5, 6, 7, 8].includes(setup.debug.players)) return false;
    const seatCount = effectiveSeatCount(setup);
    if (setup.debug.seat !== undefined) {
      if (!Number.isInteger(setup.debug.seat)) return false;
      if (setup.debug.seat < 0 || setup.debug.seat >= seatCount) return false;
    }
  }
  return true;
}

function timerFor(timer: StartSetup['timer']): PromptTimer {
  if (timer === 'unlimited') return { mode: 'unlimited' };
  return { mode: 'finite', timeoutMs: timeoutMsFor(timer) as 30000 | 60000 | 120000 };
}

function defaultRandomSeed(): number {
  return randomInt(0, 0x1_0000_0000);
}

function normalizeRandomSeed(raw: number): number {
  const value = raw >>> 0;
  return value === 0 ? 1 : value;
}

/**
 * 一局权威会话（phase45）：直接调用现有 `Room/Player/startSession/AiAgent({delayMs:0})`，
 * 不改规则/技能/AI 决策。建局顺序与 RNG 消费严格按 design §5.2：
 * 5+ 人先无条件 `room.rng.pick` 选人类座位（即使 debug.seat 指定也先消费）；2 人不消费选座随机。
 */
export class GameSession {
  private stateValue: GameSessionState = 'idle';
  private setup: StartSetup | null = null;
  private actualSeed = 0;
  private explicitSeed = false;
  private room: Room | null = null;
  private players: Player[] = [];
  private human: Player | null = null;
  private remote: RemoteHumanAgent | null = null;
  private outbox: OutboxPresenter | null = null;
  private humanSeat = 0;
  private gameId = '';

  constructor(private readonly deps: GameSessionDeps) {}

  get state(): GameSessionState {
    return this.stateValue;
  }

  get currentGameId(): string {
    return this.gameId;
  }

  private freshSeed(): number {
    const source = this.deps.randomSeed ?? defaultRandomSeed;
    return normalizeRandomSeed(source());
  }

  /** 只在 idle 调用一次。返回 false = INVALID_SETUP，未改任何状态、未消耗随机。 */
  start(setup: StartSetup): boolean {
    if (this.stateValue !== 'idle') return false;
    if (!validateSetup(setup)) return false;
    this.setup = { ...setup, ...(setup.debug ? { debug: { ...setup.debug } } : {}) };
    if (setup.seed !== undefined) {
      this.actualSeed = setup.seed;
      this.explicitSeed = true;
    } else {
      this.actualSeed = this.freshSeed();
      this.explicitSeed = false;
    }
    this.beginGame();
    return true;
  }

  /** 仅 finished 且未被 TTL/断线清理时可重开。保留连接级 seq/requestId/ack 水位。 */
  canRestart(): boolean {
    return this.stateValue === 'finished';
  }

  restart(): boolean {
    if (this.stateValue !== 'finished' || !this.setup) return false;
    const nextSeed = this.explicitSeed ? successorSeed(this.actualSeed) : this.freshSeed();
    const nextExplicit = this.explicitSeed;
    this.releaseGameObjects();
    this.actualSeed = nextSeed;
    this.explicitSeed = nextExplicit;
    this.beginGame();
    return true;
  }

  /** 入站 answer：仅 running 且 RemoteHumanAgent 活动时有效；否则 STALE_REQUEST。 */
  handleAnswer(requestId: string, answer: Answer): RemoteHandleResult {
    if (this.stateValue !== 'running' || !this.remote) return { ok: false, code: 'STALE_REQUEST' };
    return this.remote.handleAnswer(requestId, answer);
  }

  handleCancel(requestId: string): RemoteHandleResult {
    if (this.stateValue !== 'running' || !this.remote) return { ok: false, code: 'STALE_REQUEST' };
    return this.remote.handleCancel(requestId);
  }

  handleQueryTargets(requestId: string, optionId: string, selectedSeats: readonly number[]): RemoteQueryResult {
    if (this.stateValue !== 'running' || !this.remote) return { ok: false };
    return this.remote.handleQueryTargets(requestId, optionId, selectedSeats);
  }

  /** 幂等释放：取消并 reject 当前 RemoteHumanAgent pending、清 timer/TTL 引用/队列引用。 */
  dispose(): void {
    if (this.stateValue === 'disposed') return;
    this.stateValue = 'disposed';
    this.releaseGameObjects();
    if (this.deps.channel.onAck) this.deps.channel.onAck = null;
  }

  private releaseGameObjects(): void {
    const remote = this.remote;
    this.remote = null;
    remote?.dispose();
    const outbox = this.outbox;
    this.outbox = null;
    outbox?.dispose();
    this.room = null;
    this.players = [];
    this.human = null;
  }

  private beginGame(): void {
    const setup = this.setup;
    if (!setup) return;
    const channel = this.deps.channel;
    this.stateValue = 'running';
    const outbox = new OutboxPresenter(channel);
    this.outbox = outbox;
    const room = new Room({ seed: this.actualSeed, presenter: outbox });
    this.room = room;

    const seatCount = effectiveSeatCount(setup);
    let humanSeat: number;
    if (seatCount > 2) {
      // 5+ 人：先无条件消费一次选座随机（即使 debug.seat 指定），防止随机流错位
      const randomSeat = room.rng.pick([...Array(seatCount).keys()]) ?? 0;
      humanSeat = setup.debug?.seat ?? randomSeat;
    } else {
      humanSeat = setup.debug?.seat ?? 0;
    }
    const timer = timerFor(setup.timer);
    const remote = new RemoteHumanAgent({
      channel,
      clock: this.deps.clock,
      scheduler: this.deps.scheduler,
      timer,
      room,
      onBeforeOpen: () => this.outbox?.emitInitialIdentity(),
    });
    this.remote = remote;
    const players: Player[] = [];
    for (let seat = 0; seat < seatCount; seat += 1) {
      const isHuman = seat === humanSeat;
      const player = new Player(seat, seat, isHuman ? '你' : `电脑${seat}`, 4, isHuman ? remote : new AiAgent({ delayMs: 0 }));
      players.push(room.addPlayer(player));
    }
    this.players = players;
    this.humanSeat = humanSeat;
    this.human = players.find((player) => player.seat === humanSeat) ?? null;
    this.gameId = this.deps.nextGameId();
    this.stateValue = 'running';
    if (this.human) outbox.attach({ room, viewerSeat: humanSeat, human: this.human });
    channel.onAck = () => {
      if (this.remote) this.remote.onAckAdvanced();
    };
    channel.pushDisplay({
      v: 3,
      t: 'started',
      gameId: this.gameId,
      viewerSeat: humanSeat,
      setup: {
        mode: setup.mode,
        timer: setup.timer,
        seatCount,
        seed: this.actualSeed,
        explicitSeed: this.explicitSeed,
      },
      players: players.map((player) => ({
        seat: player.seat,
        name: player.name,
        controller: player.seat === humanSeat ? 'human' : 'ai',
      })),
    });
    this.runStartSession(room, players);
  }

  private runStartSession(room: Room, players: Player[]): void {
    let running: Promise<void>;
    try {
      running = startSession(room, players);
    } catch (error) {
      this.onGameFailure(room, error);
      return;
    }
    // 首个选将 ask 的 onBeforeOpen 已在挂起前同步推入 identity 投影（dependsOnSeq 包含它）；
    // 此处再兜底一次（幂等）：即使首个选将不经人类询问，也保证选将前有权威身份投影。
    this.outbox?.emitInitialIdentity();
    running.then(
      () => {
        if (this.stateValue === 'disposed' || this.room !== room) return;
        this.stateValue = 'finished';
        // finished 只保留已序列化结果与 setup/seed 元数据：释放权威 Room/Players/AI/Remote/Outbox 引用
        this.releaseGameObjects();
        if (this.deps.channel.onAck) this.deps.channel.onAck = null;
        this.deps.onFinished?.();
      },
      (error: unknown) => {
        if (this.stateValue === 'disposed' || this.room !== room) return;
        if (error instanceof SessionCancelledError) return;
        this.onGameFailure(room, error);
      },
    );
  }

  private onGameFailure(room: Room, error: unknown): void {
    if (this.stateValue === 'disposed' || this.room !== room) return;
    if (error instanceof SessionCancelledError) return;
    const name = error instanceof Error ? error.name : 'Error';
    this.deps.logError?.(`game ${this.gameId} failed: ${name}`);
    const channel = this.deps.channel;
    channel.sendControl({ v: 3, t: 'error', code: 'INTERNAL', message: 'internal error' });
    channel.sendControlFinal({ v: 3, t: 'bye', reason: 'protocol-error', message: 'internal error' });
    this.dispose();
    channel.closeTransport(CloseCode.policy, 'protocol-error');
  }
}
