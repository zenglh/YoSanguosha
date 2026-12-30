import { describe, expect, it } from 'vitest';
import type { DisplayMessage, ServerMessage } from '../src/protocol';
import { eventHoldMs, type Pace } from '../src/web/client/pace';
import { ReplayRunner, type RenderInfo, type ReplayScheduler } from '../src/web/client/replay';
import { createClientState, reduceClient, type ClientAction, type ClientState } from '../src/web/client/store';
import {
  l,
  parseServerVariant,
  startedMessage,
  viewerStateFromEventFixture,
} from './web-client-support';

class FakeScheduler implements ReplayScheduler {
  now = 0;
  private seq = 0;
  private timers: { id: number; at: number; fn: () => void }[] = [];
  private paints = new Map<number, () => void>();

  scheduleTimeout(fn: () => void, ms: number): unknown {
    this.seq += 1;
    const id = this.seq;
    this.timers.push({ id, at: this.now + ms, fn });
    return id;
  }

  cancelScheduledTimeout(handle: unknown): void {
    this.timers = this.timers.filter((timer) => timer.id !== handle);
  }

  afterPaint(fn: () => void): unknown {
    this.seq += 1;
    const id = this.seq;
    this.paints.set(id, fn);
    return id;
  }

  cancelAfterPaint(handle: unknown): void {
    this.paints.delete(handle as number);
  }

  get pendingTimers(): number {
    return this.timers.length;
  }

  get pendingPaints(): number {
    return this.paints.size;
  }

  /** 推进时间并按到期顺序触发 setTimeout（不触发 afterPaint） */
  advance(ms: number): void {
    const target = this.now + ms;
    for (;;) {
      const due = this.timers.filter((timer) => timer.at <= target).sort((a, b) => a.at - b.at || a.id - b.id);
      const next = due[0];
      if (!next) break;
      this.timers = this.timers.filter((timer) => timer.id !== next.id);
      this.now = next.at;
      next.fn();
    }
    this.now = target;
  }

  /** 触发并清空所有已排队的 afterPaint（一帧） */
  paint(): void {
    const entries = [...this.paints.values()];
    this.paints.clear();
    for (const fn of entries) fn();
  }
}

interface RenderCall {
  readonly info: RenderInfo;
  readonly state: ClientState;
}

function makeHarness(pace: Pace = 'slow') {
  let state: ClientState = reduceClient(createClientState(), { type: 'local/newConnection', epoch: 1 });
  const renders: RenderCall[] = [];
  const faults: string[] = [];
  const scheduler = new FakeScheduler();
  const dispatch = (action: ClientAction): void => {
    state = reduceClient(state, action);
  };
  const runner = new ReplayRunner({
    scheduler,
    clock: { now: () => scheduler.now },
    getState: () => state,
    dispatch,
    render: (s, info) => {
      renders.push({ info, state: s });
    },
    pace: () => pace,
    onFault: (reason) => faults.push(reason),
  });
  return {
    runner,
    scheduler,
    renders,
    faults,
    dispatch: (action: ClientAction) => dispatch(action),
    get state(): ClientState {
      return state;
    },
    enqueue(message: DisplayMessage) {
      runner.enqueue(message);
    },
  };
}

function display(value: ServerMessage): DisplayMessage {
  if (value.t === 'hello' || value.t === 'targets' || value.t === 'error' || value.t === 'bye') throw new Error('not display');
  return value;
}

function started(seq = 1, gameId = 'g1'): DisplayMessage {
  return display(startedMessage((raw) => {
    raw.seq = seq;
    raw.gameId = gameId;
  }));
}

function promptPlay(seq: number): DisplayMessage {
  return display(parseServerVariant('prompt-play.json', (raw) => {
    raw.seq = seq;
  }).value);
}

describe('web client replay · ack 水位与渲染后确认', () => {
  it('started：enqueue 只应用并 render，不收到即 ack；afterPaint 后才 ack', () => {
    const h = makeHarness();
    h.enqueue(started());
    expect(h.state.wire.appliedSeq).toBe(1);
    expect(h.state.wire.ackedSeq).toBe(0);
    expect(h.runner.ackedWatermark).toBe(0);
    expect(h.renders).toHaveLength(1);
    expect(h.renders[0]!.info.frame).toBe('started');
    expect(h.scheduler.pendingPaints).toBe(1);
    h.scheduler.paint();
    expect(h.state.wire.ackedSeq).toBe(1);
    expect(h.runner.ackedWatermark).toBe(1);
    expect(h.runner.isBusy).toBe(false);
  });

  it('event 完整 hold 后才 ack（慢 450 / 快 250），hold 结束清瞬态并再 render', () => {
    for (const [pace, hold] of [['slow', 450], ['fast', 250]] as const) {
      const h = makeHarness(pace);
      h.enqueue(started());
      h.scheduler.paint();
      const ev = display(parseServerVariant('event.json', (raw) => { raw.seq = 2; }).value);
      h.enqueue(ev);
      expect(h.state.wire.appliedSeq).toBe(2);
      expect(h.state.wire.ackedSeq).toBe(1);
      expect(h.renders.at(-1)?.info.frame).toBe('event');
      expect(h.renders.at(-1)?.info.settled).toBeUndefined();
      h.scheduler.advance(hold - 1);
      expect(h.state.wire.ackedSeq).toBe(1);
      expect(h.runner.isBusy).toBe(true);
      h.scheduler.advance(1);
      expect(h.state.wire.ackedSeq).toBe(2);
      expect(h.renders.at(-1)?.info.settled).toBe(true);
      expect(h.runner.isBusy).toBe(false);
    }
  });

  it('card-used / damage / judge-finished 的瞬态在 hold 末清除；hold 中不提前清', () => {
    // card-used 虚拟牌：arrows/aimed
    let h = makeHarness('slow');
    h.enqueue(started());
    h.scheduler.paint();
    h.enqueue(display(parseServerVariant('event-card-used-virtual.json', (raw) => { raw.seq = 2; }).value));
    expect(h.state.game.playback.arrows).toEqual([{ from: 0, to: 1 }]);
    expect([...h.state.game.playback.aimed]).toEqual([1]);
    expect(h.state.game.playback.feed[0]?.card.subcardViews?.length).toBe(2);
    h.scheduler.advance(1199);
    expect(h.state.game.playback.arrows).toHaveLength(1);
    h.scheduler.advance(1);
    expect(h.state.game.playback.arrows).toEqual([]);
    expect([...h.state.game.playback.aimed]).toEqual([]);
    expect(h.state.game.playback.feed[0]?.card.id).toBe(-3);

    // judge-finished：effect 在 1300ms 后清除
    h = makeHarness('slow');
    h.enqueue(started());
    h.scheduler.paint();
    h.enqueue(display(parseServerVariant('event-judge-finished.json', (raw) => { raw.seq = 2; }).value));
    expect(h.state.game.playback.effect?.kind).toBe('judge');
    h.scheduler.advance(1299);
    expect(h.state.game.playback.effect?.kind).toBe('judge');
    h.scheduler.advance(1);
    expect(h.state.game.playback.effect).toBeUndefined();
    expect(h.state.wire.ackedSeq).toBe(2);
  });

  it('hold=0 的 event（choice-made 等）render 后只等 afterPaint 即 ack，不留计时器', () => {
    const h = makeHarness('slow');
    h.enqueue(started());
    h.scheduler.paint();
    h.enqueue(display(parseServerVariant('event-state-choice-made.json', (raw) => { raw.seq = 2; }).value));
    expect(h.state.wire.appliedSeq).toBe(2);
    expect(h.state.wire.ackedSeq).toBe(1);
    expect(h.renders.at(-1)?.info.frame).toBe('event');
    expect(h.scheduler.pendingTimers).toBe(0);
    expect(h.scheduler.pendingPaints).toBe(1);
    h.scheduler.paint();
    expect(h.state.wire.ackedSeq).toBe(2);
  });

  it('连续无 hold 帧严格 FIFO：前一帧未 paint 完不处理下一帧，ack 逐帧累计', () => {
    const h = makeHarness();
    h.enqueue(started());
    h.enqueue(promptPlay(2));
    h.enqueue(display(parseServerVariant('promptClosed.json', (raw) => { raw.seq = 3; raw.requestId = 'p1'; raw.reason = 'answered'; }).value));
    expect(h.state.wire.appliedSeq).toBe(1);
    expect(h.state.wire.ackedSeq).toBe(0);
    expect(h.renders.map((r) => r.info.frame)).toEqual(['started']);
    h.scheduler.paint();
    expect(h.state.wire.appliedSeq).toBe(2);
    expect(h.state.wire.ackedSeq).toBe(1);
    expect(h.renders.map((r) => r.info.frame)).toEqual(['started', 'prompt']);
    h.scheduler.paint();
    expect(h.state.wire.appliedSeq).toBe(3);
    expect(h.state.wire.ackedSeq).toBe(2);
    expect(h.renders.map((r) => r.info.frame)).toEqual(['started', 'prompt', 'promptClosed']);
    h.scheduler.paint();
    expect(h.state.wire.ackedSeq).toBe(3);
    expect(h.state.game.lastPromptClosed).toEqual({ requestId: 'p1', reason: 'answered' });
  });
});

describe('web client replay · prompt 展示锚点 / hold 中日志 / gameOver', () => {
  it('prompt：在渲染展示时记 shownAt=单调 now（不是收到时）；render 后可决策，过一帧才 ack；不套动画 hold', () => {
    const h = makeHarness();
    h.enqueue(started());
    h.scheduler.paint();
    h.scheduler.now = 500;
    h.enqueue(promptPlay(2));
    expect(h.state.game.activePrompt?.shownAt).toBe(500);
    const render = h.renders.at(-1)!;
    expect(render.info.frame).toBe('prompt');
    expect(render.state.game.activePrompt?.shownAt).toBe(500);
    expect(h.renders.some((r) => r.info.seq === 2 && r.info.frame === 'prompt')).toBe(true);
    expect(h.state.wire.appliedSeq).toBe(2);
    expect(h.state.wire.ackedSeq).toBe(1);
    expect(h.scheduler.pendingTimers).toBe(0);
    expect(h.scheduler.pendingPaints).toBe(1);
    h.scheduler.advance(1000);
    expect(h.state.wire.ackedSeq).toBe(1); // hold 不会代替 afterPaint
    h.scheduler.paint();
    expect(h.state.wire.ackedSeq).toBe(2);
  });

  it('prompt 在 hold 进行中到达只排队：等事件 hold 结束后 ack 再展示（shownAt 是展示时刻）', () => {
    const h = makeHarness('slow');
    h.enqueue(started());
    h.scheduler.paint();
    h.scheduler.now = 100;
    h.enqueue(display(parseServerVariant('event.json', (raw) => { raw.seq = 2; }).value));
    h.scheduler.now = 150;
    h.enqueue(promptPlay(3));
    expect(h.state.wire.appliedSeq).toBe(2);
    expect(h.state.game.activePrompt).toBeUndefined();
    h.scheduler.advance(450);
    expect(h.state.wire.ackedSeq).toBe(2);
    expect(h.state.wire.appliedSeq).toBe(3);
    expect(h.state.game.activePrompt?.shownAt).toBe(550); // 100+450 展示时刻
    expect(h.renders.at(-1)?.info.frame).toBe('prompt');
    h.scheduler.paint();
    expect(h.state.wire.ackedSeq).toBe(3);
  });

  it('event 已渲染且 hold 中，后续 log 立即应用/追加渲染且不改 hold；hold 结束累计 ack 含 log', () => {
    const h = makeHarness('slow');
    h.enqueue(started());
    h.scheduler.paint();
    h.scheduler.now = 1000;
    h.enqueue(display(parseServerVariant('event.json', (raw) => { raw.seq = 2; }).value));
    expect(h.state.game.playback.turnSeat).toBe(0);
    const logFrame = display(parseServerVariant('log.json', (raw) => {
      raw.seq = 3;
      raw.entries = [{ kind: 'turn', text: '— 你 的回合（第 1 回合） —' }];
    }).value);
    h.scheduler.now = 1100;
    h.enqueue(logFrame);
    // 立即应用并追加渲染，不改 event hold
    expect(h.state.wire.appliedSeq).toBe(3);
    expect(h.state.game.logs).toEqual([{ kind: 'turn', text: '— 你 的回合（第 1 回合） —' }]);
    expect(h.renders.at(-1)?.info).toMatchObject({ frame: 'log', seq: 3, duringHold: true });
    expect(h.state.wire.ackedSeq).toBe(1);
    expect(h.scheduler.pendingTimers).toBe(1);
    h.scheduler.advance(349); // 1000+349=1349 < 1450
    expect(h.state.wire.ackedSeq).toBe(1);
    expect(h.runner.isBusy).toBe(true);
    // 第二条 log（seq4）不是本事件的紧随 log（一个通知最多一个 log 帧）：排队，不在 event2 hold 中越序应用
    h.enqueue(display(parseServerVariant('log.json', (raw) => {
      raw.seq = 4;
      raw.entries = [{ kind: 'info', text: '排队第二条' }];
    }).value));
    expect(h.state.wire.appliedSeq).toBe(3);
    expect(h.state.game.logs).toHaveLength(1);
    expect(h.state.wire.ackedSeq).toBe(1);
    // 距 hold 起点 1000 → 1450 还差 1ms
    h.scheduler.advance(1);
    // event2 hold 结束 ack 累计 event2+log3=3，随后 pump 排队的 log4（render 后需 afterPaint）
    expect(h.state.wire.ackedSeq).toBe(3);
    expect(h.renders.at(-1)?.info).toMatchObject({ frame: 'log', seq: 4 });
    expect(h.state.game.logs).toHaveLength(2);
    h.scheduler.paint();
    expect(h.state.wire.ackedSeq).toBe(4);
    expect(h.runner.isBusy).toBe(false);
  });

  it('log 到达较晚：hold 结束先 ack event，log 到达再追加并 ack', () => {
    const h = makeHarness('slow');
    h.enqueue(started());
    h.scheduler.paint();
    h.enqueue(display(parseServerVariant('event.json', (raw) => { raw.seq = 2; }).value));
    h.scheduler.advance(450);
    expect(h.state.wire.ackedSeq).toBe(2);
    expect(h.state.game.logs).toEqual([]);
    h.enqueue(display(parseServerVariant('log.json', (raw) => {
      raw.seq = 3;
      raw.entries = [{ kind: 'turn', text: '迟到的日志' }];
    }).value));
    expect(h.state.wire.appliedSeq).toBe(3);
    expect(h.state.game.logs).toEqual([{ kind: 'turn', text: '迟到的日志' }]);
    expect(h.state.wire.ackedSeq).toBe(2);
    expect(h.renders.at(-1)?.info).toMatchObject({ frame: 'log', seq: 3 });
    h.scheduler.paint();
    expect(h.state.wire.ackedSeq).toBe(3);
  });

  it('promptClosed(timeout) 只呈现服务端结果：清 activePrompt、显示 timeout、不产生 fallback；终局 gameOver 保留画面与后到日志', () => {
    const h = makeHarness();
    h.enqueue(started());
    h.enqueue(promptPlay(2));
    h.scheduler.paint();
    h.scheduler.paint();
    expect(h.state.wire.ackedSeq).toBe(2);
    h.enqueue(display(parseServerVariant('promptClosed.json', (raw) => {
      raw.seq = 3;
      raw.requestId = 'p1';
      raw.reason = 'timeout';
    }).value));
    expect(h.state.game.activePrompt).toBeUndefined();
    expect(h.state.game.lastPromptClosed).toEqual({ requestId: 'p1', reason: 'timeout' });
    const render = h.renders.at(-1)!;
    expect(render.info.frame).toBe('promptClosed');
    expect(render.state.game.lastPromptClosed?.reason).toBe('timeout');
    expect(h.state.wire.ackedSeq).toBe(2);
    h.scheduler.paint();
    expect(h.state.wire.ackedSeq).toBe(3);
    // gameOver：render 后 ack；之后日志仍可 append 并 ack
    h.enqueue(display(parseServerVariant('gameOver.json', (raw) => { raw.seq = 4; }).value));
    expect(h.state.game.outcome).toBeDefined();
    expect(h.state.wire.ackedSeq).toBe(3);
    expect(h.renders.at(-1)?.info.frame).toBe('gameOver');
    h.scheduler.paint();
    expect(h.state.wire.ackedSeq).toBe(4);
    h.enqueue(display(parseServerVariant('log.json', (raw) => {
      raw.seq = 5;
      raw.entries = [{ kind: 'result', text: '游戏结束，胜者：你' }];
    }).value));
    expect(h.state.game.outcome).toBeDefined();
    expect(h.state.game.logs.at(-1)).toEqual({ kind: 'result', text: '游戏结束，胜者：你' });
    expect(h.state.wire.ackedSeq).toBe(4);
    h.scheduler.paint();
    expect(h.state.wire.ackedSeq).toBe(5);
  });
});

describe('web client replay · 五谷批次 / 重复 / 缺口 / restart / 旧 epoch', () => {
  it('grace-distribution 与批次内 log 不单独 render/hold/ack；grace-finished 一次呈现最新状态与累积日志，再停 700/360 后累计 ack', () => {
    for (const [pace, hold] of [['slow', 700], ['fast', 360]] as const) {
      const h = makeHarness(pace);
      h.enqueue(started());
      h.scheduler.paint();
      const viewer = viewerStateFromEventFixture();
      // 1) 亮出全部：专属 600/260
      const reveal = parseServerVariant('event-state-grace-distribution.json', (raw) => {
        raw.seq = 2;
        raw.event = {
          kind: 'cards-revealed',
          cards: (l(viewer.hand) as Record<string, unknown>[]).map((card) => ({ ...card })),
          reason: 'amazing_grace',
          state: viewer,
        };
      }).value;
      h.enqueue(display(reveal));
      const revealHold = pace === 'slow' ? 600 : 260;
      h.scheduler.advance(revealHold);
      expect(h.state.wire.ackedSeq).toBe(2);
      h.scheduler.advance(0);
      // settled render 已发生；清空 render 记录便于断言批次内无单独 render
      h.renders.length = 0;

      // 2) 发放批次：distribution event + 多条 log 交错，全部缓冲
      let seq = 3;
      for (let i = 0; i < 2; i += 1) {
        const dist = display(parseServerVariant('event-state-grace-distribution.json', (raw) => {
          raw.seq = seq;
          seq += 1;
        }).value);
        h.enqueue(dist);
        expect(h.renders).toHaveLength(0);
        expect(h.state.wire.ackedSeq).toBe(2);
        const log = display(parseServerVariant('log.json', (raw) => {
          raw.seq = seq;
          seq += 1;
          raw.entries = [{ kind: 'obtain', text: `获得五谷牌 ${i + 1}` }];
        }).value);
        h.enqueue(log);
        expect(h.renders).toHaveLength(0);
        expect(h.state.wire.ackedSeq).toBe(2);
      }
      expect(h.state.game.logs).toHaveLength(2);
      expect(h.scheduler.pendingTimers).toBe(0);
      // 3) grace-finished：一次 render 最新完整状态 + 累积日志，hold 700/360
      const finishedSeq = seq;
      const finished = display(parseServerVariant('event-state-grace-distribution.json', (raw) => {
        raw.seq = finishedSeq;
        raw.event = { kind: 'grace-finished', state: viewer };
      }).value);
      h.enqueue(finished);
      expect(h.renders).toHaveLength(1);
      const rendered = h.renders[0]!;
      expect(rendered.info).toMatchObject({ frame: 'event', seq: finishedSeq, batch: true });
      expect(rendered.state.game.logs).toHaveLength(2);
      expect(rendered.state.game.grace).toBeUndefined();
      expect(h.state.wire.ackedSeq).toBe(2);
      h.scheduler.advance(hold - 1);
      expect(h.state.wire.ackedSeq).toBe(2);
      expect(h.renders).toHaveLength(1);
      h.scheduler.advance(1);
      // 累计 ack 一次覆盖 distribution events + logs + finished
      expect(h.state.wire.ackedSeq).toBe(finishedSeq);
      expect(h.renders).toHaveLength(2);
      expect(h.renders[1]?.info.settled).toBe(true);
    }
  });

  it('grace-finished 若未收到 finished 而来了其他帧：先整批 flush 已缓冲状态（含日志）再处理新帧，不丢日志、不提前 ack', () => {
    const h = makeHarness('slow');
    h.enqueue(started());
    h.scheduler.paint();
    h.enqueue(display(parseServerVariant('event-state-grace-distribution.json', (raw) => { raw.seq = 2; }).value));
    h.enqueue(display(parseServerVariant('log.json', (raw) => { raw.seq = 3; raw.entries = [{ kind: 'info', text: '缓冲日志' }]; }).value));
    expect(h.renders).toHaveLength(1);
    expect(h.state.wire.ackedSeq).toBe(1);
    // 异常地直接来 prompt（正常服务器会先 finished）：先 flush 缓冲，再展示 prompt
    h.enqueue(promptPlay(4));
    expect(h.state.game.logs.at(-1)).toEqual({ kind: 'info', text: '缓冲日志' });
    expect(h.renders[1]?.info).toMatchObject({ frame: 'state-changed', batch: true });
    expect(h.renders[1]?.state.game.activePrompt).toBeUndefined();
    expect(h.renders[2]?.info).toMatchObject({ frame: 'prompt', seq: 4 });
    expect(h.state.wire.ackedSeq).toBe(1);
    h.scheduler.paint();
    // prompt ack 累计覆盖缓冲的 seq2/3 与 seq4
    expect(h.state.wire.ackedSeq).toBe(4);
  });

  it('重复 seq<=last 幂等忽略；缺口 fail-closed：停 hold/清队列/递增 epoch/store protocol-error/onFault，不再 render 或 ack', () => {
    const h = makeHarness('slow');
    h.enqueue(started());
    h.scheduler.paint();
    expect(h.state.wire.ackedSeq).toBe(1);
    const rendersBefore = h.renders.length;
    h.enqueue(started()); // dup
    expect(h.renders).toHaveLength(rendersBefore);
    expect(h.state.wire.ackedSeq).toBe(1);
    expect(h.runner.queueLength).toBe(0);

    // 缺口发生在 hold 进行中（用带 arrows/aimed 瞬态的 card-used）
    h.enqueue(display(parseServerVariant('event-card-used-virtual.json', (raw) => { raw.seq = 2; }).value));
    expect(h.runner.isBusy).toBe(true);
    expect(h.state.game.playback.arrows).toHaveLength(1);
    expect(h.scheduler.pendingTimers).toBe(1);
    const epochBefore = h.state.connection.epoch;
    const rendersAtHold = h.renders.length;
    h.enqueue(promptPlay(4)); // gap: expected 3, got 4
    expect(h.state.connection.phase).toBe('protocol-error');
    expect(h.state.connection.epoch).toBe(epochBefore + 1);
    expect(h.state.connection.reason).toContain('expected 3, got 4');
    expect(h.faults).toHaveLength(1);
    expect(h.faults[0]).toContain('seq-gap');
    expect(h.scheduler.pendingTimers).toBe(0);
    expect(h.runner.queueLength).toBe(0);
    expect(h.state.wire.ackedSeq).toBe(1);
    // 旧 hold 定时器已取消：时间推进不会清瞬态/再 render/ack
    h.scheduler.advance(5000);
    expect(h.renders.length).toBe(rendersAtHold);
    expect(h.state.wire.ackedSeq).toBe(1);
    expect(h.state.game.playback.arrows.length).toBeGreaterThan(0);
    // fail-closed 后新帧被忽略
    h.enqueue(display(parseServerVariant('event.json', (raw) => { raw.seq = 3; }).value));
    expect(h.state.connection.phase).toBe('protocol-error');
  });

  it('abort 取消 hold/清队列；新连接(新 epoch)重置水位从 seq1 开始，旧回调不写新局', () => {
    const h = makeHarness('slow');
    h.enqueue(started());
    h.scheduler.paint();
    h.enqueue(display(parseServerVariant('event.json', (raw) => { raw.seq = 2; }).value));
    const rendersBeforeAbort = h.renders.length;
    h.runner.abort();
    h.scheduler.advance(1000);
    expect(h.renders).toHaveLength(rendersBeforeAbort);
    expect(h.state.wire.ackedSeq).toBe(1);
    expect(h.scheduler.pendingTimers).toBe(0);
    // 新连接 epoch+1，seq 从 1 重新起算
    h.dispatch({ type: 'local/newConnection' });
    expect(h.state.connection.epoch).toBe(2);
    h.enqueue(started(1, 'g-new'));
    expect(h.state.game.gameId).toBe('g-new');
    h.scheduler.paint();
    expect(h.state.wire.ackedSeq).toBe(1);
    h.enqueue(display(parseServerVariant('promptClosed.json', (raw) => { raw.seq = 2; raw.requestId = 'p1'; }).value));
    h.scheduler.paint();
    expect(h.state.wire.ackedSeq).toBe(2);
    // 旧 epoch 的 server action 被 store 丢弃
    const before = h.state;
    h.dispatch({ type: 'server', epoch: 1, message: display(parseServerVariant('log.json', (raw) => { raw.seq = 3; }).value) });
    expect(h.state).toBe(before);
  });

  it('同连接 restart：started 沿旧 seq 连续、新 gameId 清旧局；旧局 held 事件不污染新局', () => {
    const h = makeHarness('slow');
    h.enqueue(started(1, 'g1'));
    h.scheduler.paint();
    h.enqueue(display(parseServerVariant('event-card-used-virtual.json', (raw) => { raw.seq = 2; }).value));
    // 在 hold 中（未 settle）收到 prompt? 先等 hold 完成再终局
    h.scheduler.advance(1200);
    expect(h.state.wire.ackedSeq).toBe(2);
    h.enqueue(display(parseServerVariant('gameOver.json', (raw) => { raw.seq = 3; }).value));
    h.scheduler.paint();
    expect(h.state.wire.ackedSeq).toBe(3);
    h.dispatch({ type: 'local/restartRequested' });
    const restarted = display(startedMessage((raw) => {
      raw.seq = 4;
      raw.gameId = 'g2';
      raw.setup = { mode: '1v1', timer: 30, seatCount: 2, seed: 43, explicitSeed: true };
    }));
    h.enqueue(restarted);
    expect(h.state.game.gameId).toBe('g2');
    expect(h.state.game.playback.feed).toEqual([]);
    expect(h.state.game.outcome).toBeUndefined();
    expect(h.state.wire).toEqual({ lastQueuedSeq: 4, appliedSeq: 4, ackedSeq: 3 });
    expect(h.renders.at(-1)?.info).toMatchObject({ frame: 'started', seq: 4 });
    h.scheduler.paint();
    expect(h.state.wire.ackedSeq).toBe(4);
    // 新局事件 seq5 正常
    h.enqueue(display(parseServerVariant('event.json', (raw) => { raw.seq = 5; }).value));
    h.scheduler.advance(450);
    expect(h.state.wire.ackedSeq).toBe(5);
    expect(h.state.game.playback.turnSeat).toBe(0);
    expect(h.state.game.playback.subtitle).toBe('你 的回合');
  });

  it('回归：当前 hold 中已排队下一事件及其 log 时，只有本事件的 seq+1 log 可即时追加；后一事件 log 排队不跳 seq', () => {
    const h = makeHarness('slow');
    h.enqueue(started());
    h.scheduler.paint();
    // event2 turn-started：hold 450ms
    h.enqueue(display(parseServerVariant('event.json', (raw) => { raw.seq = 2; }).value));
    // 紧随其后的 event3 + log4 在 event2 hold 尚未结束时到达
    h.enqueue(display(parseServerVariant('event-state-changed.json', (raw) => { raw.seq = 3; }).value));
    h.enqueue(display(parseServerVariant('log.json', (raw) => {
      raw.seq = 4;
      raw.entries = [{ kind: 'draw', text: '下一事件的日志' }];
    }).value));
    // log4 属于 event3 而非正在 hold 的 event2：不得在 event2 渲染期间直接应用
    expect(h.state.game.logs).toEqual([]);
    expect(h.renders.map((r) => r.info.frame)).toEqual(['started', 'event']);
    h.scheduler.advance(450);
    // event2 hold 结束 ack2，pump event3（hold 400ms，慢档 cards-drawn）
    expect(h.state.wire.ackedSeq).toBe(2);
    expect(h.state.game.logs).toEqual([]);
    expect(h.state.connection.phase).toBe('playing');
    expect(h.renders.at(-1)?.info).toMatchObject({ frame: 'event', seq: 3 });
    h.scheduler.advance(400);
    // event3 hold 结束 ack3，pump log4 → 渲染并等 afterPaint
    expect(h.state.wire.ackedSeq).toBe(3);
    expect(h.state.game.logs).toEqual([{ kind: 'draw', text: '下一事件的日志' }]);
    expect(h.state.connection.phase).toBe('playing');
    expect(h.renders.at(-1)?.info).toMatchObject({ frame: 'log', seq: 4 });
    h.scheduler.paint();
    expect(h.state.wire.ackedSeq).toBe(4);
    expect(h.state.connection.phase).toBe('playing');
  });

  it('pace 切换只影响后续事件停留值', () => {
    let pace: Pace = 'slow';
    let state: ClientState = reduceClient(createClientState(), { type: 'local/newConnection', epoch: 1 });
    const scheduler = new FakeScheduler();
    const runner = new ReplayRunner({
      scheduler,
      clock: { now: () => scheduler.now },
      getState: () => state,
      dispatch: (action) => { state = reduceClient(state, action); },
      render: () => undefined,
      pace: () => pace,
    });
    runner.enqueue(started());
    scheduler.paint();
    pace = 'fast';
    const ev = display(parseServerVariant('event.json', (raw) => { raw.seq = 2; }).value);
    if (ev.t !== 'event') throw new Error('expected event');
    expect(eventHoldMs('fast', ev.event)).toBe(250);
    runner.enqueue(ev);
    scheduler.advance(250);
    expect(state.wire.ackedSeq).toBe(2);
  });
});

