import { Notify } from '../engine';
import type { Player, Presenter, Room } from '../engine';
import { logEntries } from '../shared/log';
import type { LogEntry, ViewerState } from '../protocol';
import type { ConnectionChannel } from './session/channel';
import { buildOutcome, isAskNotify, normalizeGameEvent } from './projection/events';
import { projectViewer } from './projection/viewer';

export interface OutboxWorld {
  readonly room: Room;
  readonly viewerSeat: number;
  /** 真实人类观察者（日志脱敏与 state.hand 唯一来源） */
  readonly human: Player;
}

/**
 * 服务端 OutboxPresenter（phase45）：`onNotify` 同步冻结归一事件、观察者日志与完整新 `ViewerState`
 * 后立即返回 `void`——不 await 动画、ack 或网络。路由见 protocol-v1 §6：
 * - 询问通知（10 类）与 `AiThinking`：不广播、不写日志、不占 seq；
 * - `GameStart` 之前：丢弃 event/log（选将 prompts 由 RemoteHumanAgent 自己发）；
 * - `GameStart`：`game-started` + 日志；`GameOver`：`gameOver` + OutcomeView，再发终局日志；
 * - 其余：每个非询问通知恰好一个 `event`（内嵌当刻新构造的 ViewerState）；日志非空时紧随一个 `log`。
 */
export class OutboxPresenter implements Presenter {
  private world: OutboxWorld | null = null;
  private turnSeat: number | null = null;
  private started = false;
  private ended = false;
  private disposed = false;

  constructor(private readonly channel: ConnectionChannel) {}

  attach(world: OutboxWorld): void {
    if (this.disposed) return;
    this.world = world;
    this.turnSeat = null;
    this.started = false;
    this.ended = false;
  }

  detach(): void {
    this.world = null;
    this.turnSeat = null;
  }

  dispose(): void {
    this.disposed = true;
    this.world = null;
    this.turnSeat = null;
  }

  get isFinished(): boolean {
    return this.ended;
  }

  onNotify(type: Notify, payload: unknown): void {
    const world = this.world;
    if (this.disposed || !world || this.ended) return;
    if (type === Notify.AiThinking || isAskNotify(type)) return;

    if (!this.started) {
      if (type !== Notify.GameStart) return;
      this.started = true;
      this.turnSeat = null;
      const state = this.project(world);
      const event = normalizeGameEvent(type, payload, state, (id) => world.room.getCard(id));
      const entries = this.log(type, payload, world);
      if (event) this.channel.pushDisplay({ v: 2, t: 'event', event });
      if (entries.length > 0) this.channel.pushDisplay({ v: 2, t: 'log', entries });
      return;
    }

    if (type === Notify.GameOver) {
      this.ended = true;
      const outcome = buildOutcome(payload, world.room);
      const entries = this.log(type, payload, world);
      this.channel.pushDisplay({ v: 2, t: 'gameOver', outcome });
      if (entries.length > 0) this.channel.pushDisplay({ v: 2, t: 'log', entries });
      return;
    }

    if (type === Notify.TurnStart) {
      this.turnSeat = this.seatOfPlayer(payload);
    } else if (type === Notify.TurnEnd) {
      this.turnSeat = null;
    }
    const state = this.project(world);
    const event = normalizeGameEvent(type, payload, state, (id) => world.room.getCard(id));
    if (!event) return;
    const entries = this.log(type, payload, world);
    this.channel.pushDisplay({ v: 2, t: 'event', event });
    if (entries.length > 0) this.channel.pushDisplay({ v: 2, t: 'log', entries });
  }

  private project(world: OutboxWorld): ViewerState {
    return projectViewer({ room: world.room, humanSeat: world.viewerSeat, turnSeat: this.turnSeat }, world.viewerSeat);
  }

  private log(type: Notify, payload: unknown, world: OutboxWorld): LogEntry[] {
    return logEntries(type, payload, { human: world.human });
  }

  private seatOfPlayer(payload: unknown): number | null {
    if (typeof payload !== 'object' || payload === null) return null;
    const player = (payload as { player?: { seat?: unknown } }).player;
    return typeof player?.seat === 'number' && Number.isInteger(player.seat) ? player.seat : null;
  }
}

