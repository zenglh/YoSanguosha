import { AiAgent } from '../../../src/ai/ai-agent';
import { Player, Room } from '../../../src/engine';
import type { Agent, Card, CardCandidate, Player as PlayerType } from '../../../src/engine';
import type { DisplayPayload, PromptTimer } from '../../../src/protocol';
import type { OutboundPort } from '../../../src/server/session/channel';
import { ConnectionChannel } from '../../../src/server/session/channel';
import { RemoteHumanAgent } from '../../../src/server/session/remote-human-agent';
import { FakeClock } from './fake-clock';

export interface DirectRemoteOptions {
  readonly timer?: PromptTimer;
  readonly seats?: number;
  readonly humanSeat?: number;
  readonly seed?: number;
  readonly maxFrames?: number;
  readonly maxBytes?: number;
  /** true：每个带 seq 的展示帧入队即同步累计 ack（单元测试省去逐帧 ack；ack 门/计时测试保持 false） */
  readonly autoAck?: boolean;
}

export interface DirectFrame {
  readonly [key: string]: unknown;
  readonly t: string;
  readonly seq?: number;
}

/** 单元测试用：真实 Room/Player + 真实 RemoteHumanAgent + 真实 ConnectionChannel + fake clock。 */
export class DirectRemoteHarness {
  readonly clock = new FakeClock();
  readonly frames: DirectFrame[] = [];
  readonly raw: string[] = [];
  readonly channel: ConnectionChannel;
  readonly room: Room;
  readonly players: Player[] = [];
  readonly remote: RemoteHumanAgent;
  readonly human: Player;
  blocked = false;
  closed: { code: number; reason: string } | null = null;
  private readonly autoAck: boolean;

  constructor(options: DirectRemoteOptions = {}) {
    this.autoAck = options.autoAck === true;
    const port: OutboundPort = {
      trySend: (text: string): boolean => {
        if (this.blocked) return false;
        this.raw.push(text);
        const frame = JSON.parse(text) as DirectFrame;
        this.frames.push(frame);
        if (this.autoAck && typeof frame.seq === 'number') this.channel.acknowledge(frame.seq);
        return true;
      },
      close: (code: number, reason: string): void => {
        this.closed = { code, reason };
      },
    };
    this.channel = new ConnectionChannel(port, {
      ...(options.maxFrames !== undefined ? { maxFrames: options.maxFrames } : {}),
      ...(options.maxBytes !== undefined ? { maxBytes: options.maxBytes } : {}),
    });
    this.room = new Room({ seed: options.seed ?? 1, presenter: { onNotify() {} } });
    const timer: PromptTimer = options.timer ?? { mode: 'finite', timeoutMs: 30000 };
    this.remote = new RemoteHumanAgent({
      channel: this.channel,
      clock: this.clock,
      scheduler: this.clock,
      timer,
      room: this.room,
    });
    this.channel.onAck = () => this.remote.onAckAdvanced();
    this.channel.onOverflow = () => this.channel.closeTransport(1008, 'slow-consumer');
    const seats = options.seats ?? 3;
    const humanSeat = options.humanSeat ?? 0;
    for (let seat = 0; seat < seats; seat += 1) {
      const agent: Agent = seat === humanSeat ? this.remote : new AiAgent({ delayMs: 0 });
      this.players.push(this.room.addPlayer(new Player(seat, seat, seat === humanSeat ? '你' : `电脑${seat}`, 4, agent)));
    }
    this.human = this.players[humanSeat]!;
  }

  /** 推进展示 seq（模拟前序事件/日志），返回分配的 seq */
  emit(text = '前序展示'): number {
    const payload: DisplayPayload = { v: 2, t: 'log', entries: [{ kind: 'info', text }] };
    return this.channel.pushDisplay(payload);
  }

  ack(seq: number): 'ok' | 'invalid' {
    return this.channel.acknowledge(seq);
  }

  /** 把所有已分配 seq 确认掉（释放当前等待 ack 的 prompt） */
  ackAll(): void {
    this.channel.acknowledge(this.channel.lastAssignedSeq);
  }

  framesOfType(t: string): DirectFrame[] {
    return this.frames.filter((frame) => frame.t === t);
  }

  lastPrompt(): DirectFrame {
    const prompts = this.framesOfType('prompt');
    const prompt = prompts[prompts.length - 1];
    if (!prompt) throw new Error('no prompt frame emitted');
    return prompt;
  }

  card(objectName: string, type: Card['type'], number = 7, suit: Card['suit'] = 'spade'): Card {
    return this.room.createCard(objectName, suit, number, type);
  }

  candidate(card: Card, targets: PlayerType[] = [], minTargets?: number): CardCandidate {
    return { card, targets, ...(minTargets !== undefined ? { minTargets } : {}) };
  }
}
