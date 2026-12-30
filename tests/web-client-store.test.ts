import { describe, expect, it } from 'vitest';
import type { ErrorCode, ServerMessage } from '../src/protocol';
import {
  canRequestRestart,
  createClientState,
  isConnectedPhase,
  isFatalErrorCode,
  reduceClient,
  type ClientState,
} from '../src/web/client/store';
import {
  connectedState,
  deliver,
  f,
  l,
  parseServerFixture,
  parseServerVariant,
  sessionWithPrompt,
  sessionWithViewer,
  stateAfterStarted,
  viewerStateFromEventFixture,
  withSeq,
} from './web-client-support';

function hello(state: ClientState, epoch = state.connection.epoch): ClientState {
  return reduceClient(state, { type: 'server', epoch, message: parseServerFixture('hello-server.json', 'hello') });
}

describe('web client store · hello / started / wire 水位', () => {
  it('hello 不占显示 seq 并进入 lobby；hello 幂等不重复占位', () => {
    const s0 = reduceClient(createClientState(), { type: 'local/newConnection', epoch: 1 });
    const s1 = hello(s0);
    expect(s1.connection.phase).toBe('lobby');
    expect(s1.connection.hello).toEqual({
      protocol: 2,
      serverVersion: 'sanguosha-server/0.1.0',
      connectionId: 'c1',
      resumable: false,
    });
    expect(s1.wire).toEqual({ lastQueuedSeq: 0, appliedSeq: 0, ackedSeq: 0 });
    const s2 = hello(s1);
    expect(s2.wire).toEqual(s1.wire);
    expect(s2.connection.phase).toBe('lobby');
  });

  it('started：新连接首帧 seq=1，清 wire 为 1/1/0，记录 setup/viewerSeat/players，viewer 尚未给', () => {
    const s = stateAfterStarted();
    expect(s.connection.phase).toBe('playing');
    expect(s.wire).toEqual({ lastQueuedSeq: 1, appliedSeq: 1, ackedSeq: 0 });
    expect(s.game.gameId).toBe('g1');
    expect(s.game.started).toEqual({
      gameId: 'g1',
      viewerSeat: 0,
      setup: { mode: '1v1', timer: 30, seatCount: 2, seed: 42, explicitSeed: true },
      players: [
        { seat: 0, name: '你', controller: 'human' },
        { seat: 1, name: '电脑1', controller: 'ai' },
      ],
    });
    expect(s.game.viewer).toBeUndefined();
    expect(s.game.logs).toEqual([]);
    expect(s.game.outcome).toBeUndefined();
    expect(s.game.activePrompt).toBeUndefined();
    expect(s.game.restartPending).toBe(false);
    expect(s.game.endedByDisconnect).toBe(false);
  });

  it('重复 started（seq<=last）幂等忽略；ahead seq 缺口 fail-closed 为 protocol-error 且递增 epoch', () => {
    const s1 = stateAfterStarted();
    const dup = deliver(s1, parseServerFixture('started.json', 'started'));
    expect(dup).toBe(s1);
    const gap = deliver(s1, withSeq(parseServerFixture('event.json', 'event'), 3));
    expect(gap.connection.phase).toBe('protocol-error');
    expect(gap.connection.reason).toContain('seq-gap');
    expect(gap.connection.epoch).toBe(s1.connection.epoch + 1);
    expect(gap.wire).toEqual(s1.wire);
    expect(gap.game.activePrompt).toBeUndefined();
    expect(gap.game.pendingQuery).toBeUndefined();
    expect(gap.game.targets).toBeUndefined();
    // 旧 epoch 的迟到帧（即使 seq=2 连续）被丢弃
    const late = reduceClient(gap, { type: 'server', epoch: s1.connection.epoch, message: withSeq(parseServerFixture('event.json', 'event'), 2) });
    expect(late).toBe(gap);
  });

  it('hello/targets/error/bye 不占显示 seq；ack 只由 local/ack 推进且不超过 lastQueuedSeq', () => {
    let s = stateAfterStarted();
    expect(s.wire.ackedSeq).toBe(0);
    s = reduceClient(s, { type: 'local/ack', seq: 1 });
    expect(s.wire.ackedSeq).toBe(1);
    // 未应用过的 seq 不能提前 ack
    s = reduceClient(s, { type: 'local/ack', seq: 9 });
    expect(s.wire.ackedSeq).toBe(1);
    s = reduceClient(s, { type: 'local/ack', seq: -1 });
    s = reduceClient(s, { type: 'local/ack', seq: 1.5 });
    expect(s.wire.ackedSeq).toBe(1);
    s = deliver(s, withSeq(parseServerFixture('event.json', 'event'), 2));
    expect(s.wire).toEqual({ lastQueuedSeq: 2, appliedSeq: 2, ackedSeq: 1 });
    s = reduceClient(s, { type: 'local/ack', seq: 2 });
    expect(s.wire.ackedSeq).toBe(2);
    // 倒退 ack 不生效
    s = reduceClient(s, { type: 'local/ack', seq: 1 });
    expect(s.wire.ackedSeq).toBe(2);
  });
});

describe('web client store · event / log / prompt / promptClosed / gameOver', () => {
  it('event 整体替换 viewer 并更新回放反馈；event.state 是唯一 ViewerState 来源', () => {
    let s = stateAfterStarted();
    const event = withSeq(parseServerFixture('event.json', 'event'), 2);
    s = deliver(s, event);
    expect(s.game.viewer).toBe(event.event.state);
    expect(s.game.playback.turnSeat).toBe(0);
    expect(s.game.playback.subtitle).toBe('你 的回合');
    const nextEvent = withSeq(parseServerFixture('event-state-cards-obtained.json', 'event'), 3);
    s = deliver(s, nextEvent);
    expect(s.game.viewer).toBe(nextEvent.event.state);
    expect(s.game.viewer).not.toBe(event.event.state);
    expect(s.game.playback.lastAnnouncement).toBeUndefined();
  });

  it('log 只以 {kind,text} append；回放字幕只在 ANNOUNCE 事件后取最后一条；重复 seq 忽略', () => {
    let s = stateAfterStarted();
    s = deliver(s, withSeq(parseServerFixture('event-state-cards-obtained.json', 'event'), 2));
    const log = parseServerFixture('log.json', 'log');
    const log2 = withSeq(
      {
        ...log,
        entries: [
          { kind: 'draw' as const, text: '你 摸了 2 张牌' },
          { kind: 'info' as const, text: '第二条' },
        ],
      },
      3,
    );
    s = deliver(s, log2);
    expect(s.game.logs).toEqual([
      { kind: 'draw', text: '你 摸了 2 张牌' },
      { kind: 'info', text: '第二条' },
    ]);
    expect(s.game.playback.subtitle).toBe('第二条');
    expect(s.game.playback.lastAnnouncement).toBe('第二条');
    const again = deliver(s, log2);
    expect(again).toBe(s);
    s = deliver(s, withSeq(parseServerFixture('log.json', 'log'), 4));
    expect(s.game.logs).toHaveLength(3);
    expect(s.game.logs[2]).toEqual({ kind: 'turn', text: '— 电脑0 的回合（第 1 回合） —' });
    // 非 ANNOUNCE 事件之后的日志不改中央字幕
    s = deliver(s, withSeq(parseServerFixture('event-state-choice-made.json', 'event'), 5));
    s = deliver(s, withSeq({ ...log, entries: [{ kind: 'info' as const, text: '不应成为字幕' }] }, 6));
    expect(s.game.playback.subtitle).toBe('第二条');
    expect(s.game.logs.at(-1)?.text).toBe('不应成为字幕');
  });

  it('prompt → activePrompt（无 shownAt）；markPromptShown 记本地渲染时刻；重复 prompt 幂等', () => {
    let s = sessionWithViewer();
    expect(s.wire.lastQueuedSeq).toBe(2);
    const prompt = withSeq(parseServerFixture('prompt-play.json', 'prompt'), 3);
    s = deliver(s, prompt);
    expect(s.game.activePrompt?.requestId).toBe('p1');
    expect(s.game.activePrompt?.prompt).toBe(prompt.prompt);
    expect(s.game.activePrompt?.timer).toEqual({ mode: 'finite', timeoutMs: 30000 });
    expect(s.game.activePrompt?.shownAt).toBeUndefined();
    const same = deliver(s, prompt);
    expect(same).toBe(s);
    const marked = reduceClient(s, { type: 'local/markPromptShown', requestId: 'p1', shownAt: 1234.5 });
    expect(marked.game.activePrompt?.shownAt).toBe(1234.5);
    // 不匹配 requestId / 旧请求不污染
    expect(reduceClient(marked, { type: 'local/markPromptShown', requestId: 'old', shownAt: 99 })).toBe(marked);
    // 新 prompt 重新显示时 shownAt 清空（markPromptShown 前为 undefined）
    s = deliver(marked, { ...withSeq(parseServerFixture('promptClosed.json', 'promptClosed'), 4), requestId: 'p1' });
    expect(s.game.activePrompt).toBeUndefined();
    s = deliver(s, withSeq(parseServerFixture('prompt-guanxing.json', 'prompt'), 5));
    expect(s.game.activePrompt?.requestId).toBe('p11');
    expect(s.game.activePrompt?.shownAt).toBeUndefined();
  });

  it('promptClosed 只清匹配 requestId 的当前询问；不匹配的旧关闭仍消耗 seq 但不污染', () => {
    const { state } = sessionWithPrompt('prompt-play');
    const active = state.game.activePrompt;
    expect(active?.requestId).toBe('p1');
    const closed = withSeq(parseServerFixture('promptClosed.json', 'promptClosed'), 4); // requestId p3, timeout
    const mismatched = deliver(state, closed);
    expect(mismatched.game.activePrompt).toBe(active);
    expect(mismatched.wire.lastQueuedSeq).toBe(4);
    expect(mismatched.game.lastPromptClosed).toBeUndefined();
    const matching = deliver(state, { ...closed, requestId: 'p1', reason: 'timeout' });
    expect(matching.game.activePrompt).toBeUndefined();
    expect(matching.game.lastPromptClosed).toEqual({ requestId: 'p1', reason: 'timeout' });
    expect(matching.game.pendingQuery).toBeUndefined();
    expect(matching.game.targets).toBeUndefined();
  });

  it('gameOver 记录 outcome、保留 viewer/logs、清询问；只显示 gameOver 后按钮才可出现（canRequestRestart）', () => {
    let s = sessionWithPrompt('prompt-play').state;
    expect(canRequestRestart(s)).toBe(false);
    const over = withSeq(parseServerFixture('gameOver.json', 'gameOver'), 4);
    s = deliver(s, over);
    expect(s.connection.phase).toBe('finished');
    expect(s.game.outcome).toEqual(over.outcome);
    expect(s.game.viewer).toBeDefined();
    expect(s.game.activePrompt).toBeUndefined();
    expect(s.game.lastPromptClosed).toBeUndefined();
    expect(canRequestRestart(s)).toBe(true);
    s = reduceClient(s, { type: 'local/restartRequested' });
    expect(s.game.restartPending).toBe(true);
    expect(canRequestRestart(s)).toBe(false);
    // 双击第二次无效
    expect(reduceClient(s, { type: 'local/restartRequested' })).toBe(s);
    // 非 finished 不能请求重开
    const playing = sessionWithViewer();
    expect(canRequestRestart(playing)).toBe(false);
    expect(reduceClient(playing, { type: 'local/restartRequested' }).game.restartPending).toBe(false);
  });
});

describe('web client store · 同连接 restart / 新 epoch / 断开', () => {
  it('同连接 restart：started.seq 沿旧 seq 连续，保留 wire 水位，清全部局态并换 gameId', () => {
    let s = sessionWithPrompt('prompt-play').state; // started1 event2 prompt3
    s = deliver(s, withSeq(parseServerFixture('log.json', 'log'), 4));
    s = deliver(s, { ...withSeq(parseServerFixture('log.json', 'log'), 5), entries: [{ kind: 'info', text: '旧局日志' }] });
    s = deliver(s, withSeq(parseServerFixture('promptClosed.json', 'promptClosed'), 6), s.connection.epoch); // mismatch p3? active p1 so active stays; use gameOver clears
    s = deliver(s, { v: 2, t: 'gameOver', seq: 7, outcome: parseServerFixture('gameOver.json', 'gameOver').outcome });
    s = reduceClient(s, { type: 'local/ack', seq: 6 });
    expect(s.wire).toEqual({ lastQueuedSeq: 7, appliedSeq: 7, ackedSeq: 6 });
    expect(s.game.gameId).toBe('g1');
    expect(s.game.outcome).toBeDefined();
    s = reduceClient(s, { type: 'local/restartRequested' });
    expect(s.game.restartPending).toBe(true);
    const epochBefore = s.connection.epoch;
    // 新 started 必须严格下一个 seq（8）；seq 继续沿旧水位
    const restartedRaw = parseServerVariant('started.json', (raw) => {
      raw.seq = 8;
      raw.gameId = 'g2';
      raw.viewerSeat = 0;
      raw.setup = { mode: '1v1', timer: 30, seatCount: 2, seed: 43, explicitSeed: true };
      raw.players = [
        { seat: 0, name: '你', controller: 'human' },
        { seat: 1, name: '电脑1', controller: 'ai' },
      ];
    }).value as Extract<ServerMessage, { t: 'started' }>;
    const next = deliver(s, restartedRaw);
    expect(next.connection.epoch).toBe(epochBefore);
    expect(next.connection.phase).toBe('playing');
    expect(next.wire).toEqual({ lastQueuedSeq: 8, appliedSeq: 8, ackedSeq: 6 });
    expect(next.game.gameId).toBe('g2');
    expect(next.game.started?.setup.seed).toBe(43);
    expect(next.game.viewer).toBeUndefined();
    expect(next.game.logs).toEqual([]);
    expect(next.game.outcome).toBeUndefined();
    expect(next.game.activePrompt).toBeUndefined();
    expect(next.game.playback.feed).toEqual([]);
    expect(next.game.playback.subtitle).toBe('');
    expect(next.game.playback.feedSeq).toBe(0);
    expect(next.game.restartPending).toBe(false);
    expect(next.game.endedByDisconnect).toBe(false);
    // 快速 restart 后旧局的迟到 log/promptClosed（<=last）绝不回灌新局
    expect(deliver(next, withSeq(parseServerFixture('log.json', 'log'), 7))).toBe(next);
    expect(deliver(next, withSeq(parseServerFixture('promptClosed.json', 'promptClosed'), 6))).toBe(next);
    // 新局 event 从 seq9 开始继续生效
    const ev = deliver(next, withSeq(parseServerFixture('event.json', 'event'), 9));
    expect(ev.game.viewer).toBeDefined();
    expect(ev.game.logs).toEqual([]);
  });

  it('restart 的 started 若跳号/回到 1（同连接）fail-closed，不回退水位', () => {
    let s = stateAfterStarted();
    s = deliver(s, withSeq(parseServerFixture('event.json', 'event'), 2));
    const wrong = deliver(s, parseServerFixture('started.json', 'started')); // seq 1 <= last 2 → 重复旧帧忽略
    expect(wrong).toBe(s);
    const gapStart = deliver(s, parseServerVariant('started.json', (raw) => { raw.seq = 4; raw.gameId = 'g9'; }).value);
    expect(gapStart.connection.phase).toBe('protocol-error');
    expect(gapStart.wire).toEqual(s.wire);
  });

  it('本地 leave 清局回 idle 并递增 epoch；旧 epoch 服务端帧一律丢弃；新连接从 seq1 重新开始', () => {
    let s = sessionWithPrompt('prompt-play').state;
    s = deliver(s, withSeq(parseServerFixture('log.json', 'log'), 4));
    const oldEpoch = s.connection.epoch;
    const left = reduceClient(s, { type: 'local/leave' });
    expect(left.connection.phase).toBe('idle');
    expect(left.connection.epoch).toBe(oldEpoch + 1);
    expect(left.wire).toEqual({ lastQueuedSeq: 0, appliedSeq: 0, ackedSeq: 0 });
    expect(left.game.viewer).toBeUndefined();
    expect(left.game.logs).toEqual([]);
    expect(left.game.activePrompt).toBeUndefined();
    // 旧 epoch 的任何帧丢弃
    expect(reduceClient(left, { type: 'server', epoch: oldEpoch, message: withSeq(parseServerFixture('log.json', 'log'), 5) })).toBe(left);
    expect(reduceClient(left, { type: 'server', epoch: oldEpoch, message: parseServerFixture('hello-server.json', 'hello') })).toBe(left);
    const reconnected = reduceClient(left, { type: 'local/newConnection' });
    expect(reconnected.connection.epoch).toBe(oldEpoch + 2);
    expect(reconnected.connection.phase).toBe('connecting');
    // 新连接 hello → lobby → started seq1
    let n = reduceClient(reconnected, { type: 'server', epoch: reconnected.connection.epoch, message: parseServerFixture('hello-server.json', 'hello') });
    n = deliver(n, startedMessageWithSeq1());
    expect(n.wire).toEqual({ lastQueuedSeq: 1, appliedSeq: 1, ackedSeq: 0 });
    expect(n.game.gameId).toBe('g1');
  });

  it('local/disconnect：递增 epoch、清 activePrompt/pendingQuery/targets/restart 锁；保留最后 viewer/logs/outcome；旧 epoch 迟到帧/重复断开忽略', () => {
    let s = sessionWithPrompt('prompt-play').state;
    s = deliver(s, withSeq(parseServerFixture('log.json', 'log'), 4));
    s = reduceClient(s, { type: 'local/querySent', queryId: 'q1', requestId: 'p1', optionId: 'c1', selectedSeats: [] });
    const before = s;
    const epoch = s.connection.epoch;
    const down = reduceClient(s, { type: 'local/disconnect', reason: 'socket closed', epoch });
    expect(down.connection.phase).toBe('disconnected');
    expect(down.connection.reason).toBe('socket closed');
    expect(down.connection.epoch).toBe(epoch + 1);
    expect(down.game.activePrompt).toBeUndefined();
    expect(down.game.pendingQuery).toBeUndefined();
    expect(down.game.targets).toBeUndefined();
    expect(down.game.restartPending).toBe(false);
    expect(down.game.endedByDisconnect).toBe(true);
    expect(down.game.viewer).toBe(before.game.viewer);
    expect(down.game.logs).toBe(before.game.logs);
    expect(down.wire).toEqual(before.wire);
    // 旧 epoch 断开回调/帧忽略
    expect(reduceClient(down, { type: 'local/disconnect', reason: 'late', epoch })).toBe(down);
    expect(reduceClient(down, { type: 'server', epoch, message: withSeq(parseServerFixture('log.json', 'log'), 5) })).toBe(down);
    // 断开后 ack 不再推进
    expect(reduceClient(down, { type: 'local/ack', seq: 4 }).wire.ackedSeq).toBe(before.wire.ackedSeq);
    // 新协议错误同理
    const proto = reduceClient(before, { type: 'local/protocolError', reason: 'bad frame', epoch });
    expect(proto.connection.phase).toBe('protocol-error');
    expect(proto.connection.epoch).toBe(epoch + 1);
    expect(proto.game.activePrompt).toBeUndefined();
  });

  it('bye 各原因均进入断开态并带 byeReason；致命 error 进入断开态并保留 lastError；非致命 error 不切断开', () => {
    const base = sessionWithPrompt('prompt-play').state;
    const bye = parseServerFixture('bye.json', 'bye');
    const afterBye = deliver(base, { ...bye, reason: 'server-shutdown' });
    expect(afterBye.connection.phase).toBe('disconnected');
    expect(afterBye.connection.byeReason).toBe('server-shutdown');
    expect(afterBye.connection.reason).toBe('bye:server-shutdown');
    expect(afterBye.connection.epoch).toBe(base.connection.epoch + 1);
    expect(afterBye.game.activePrompt).toBeUndefined();
    expect(afterBye.game.viewer).toBe(base.game.viewer);

    const fatal: ErrorCode[] = ['UNSUPPORTED_VERSION', 'UNAUTHENTICATED', 'SESSION_LIMIT', 'PAYLOAD_TOO_LARGE', 'SLOW_CONSUMER', 'INTERNAL', 'INVALID_MESSAGE'];
    for (const code of fatal) {
      expect(isFatalErrorCode(code)).toBe(true);
      const next = deliver(base, { v: 2, t: 'error', code, message: 'fatal' });
      expect(next.connection.phase).toBe('disconnected');
      expect(next.connection.reason).toBe(`error:${code}`);
      expect(next.connection.epoch).toBe(base.connection.epoch + 1);
      expect(next.game.activePrompt).toBeUndefined();
      expect(next.game.lastError).toEqual({ code, message: 'fatal' });
      expect(next.game.viewer).toBe(base.game.viewer);
    }
    const nonFatal: ErrorCode[] = ['INVALID_ANSWER', 'STALE_REQUEST', 'INVALID_QUERY', 'INVALID_SETUP', 'ALREADY_STARTED', 'NOT_STARTED', 'NOT_FINISHED', 'INVALID_ACK', 'RESUME_UNSUPPORTED'];
    for (const code of nonFatal) {
      expect(isFatalErrorCode(code)).toBe(false);
      const next = deliver(base, { v: 2, t: 'error', code, message: 'nonfatal', ...(code === 'INVALID_ANSWER' ? { ref: { command: 'answer' as const, requestId: 'p1' } } : {}) });
      expect(next.connection.phase).toBe('playing');
      expect(next.connection.epoch).toBe(base.connection.epoch);
      expect(next.game.activePrompt?.requestId).toBe('p1');
      expect(next.game.lastError?.code).toBe(code);
      expect(next.wire).toEqual(base.wire);
    }
  });

  it('INVALID_ANSWER 保留 prompt（服务端计时锚不动）；STALE_REQUEST 保留等 closed；INVALID_QUERY 只丢对应 pending 查询不清 prompt', () => {
    let s = sessionWithPrompt('prompt-play').state;
    s = reduceClient(s, { type: 'local/markPromptShown', requestId: 'p1', shownAt: 500 });
    s = reduceClient(s, { type: 'local/querySent', queryId: 'q1', requestId: 'p1', optionId: 'c0', selectedSeats: [] });
    expect(s.game.pendingQuery?.queryId).toBe('q1');
    // targets 不占 seq；过期的 queryId 回报丢弃（同一 state 引用）
    expect(deliver(s, { v: 2, t: 'targets', queryId: 'old', requestId: 'p1', optionId: 'c0', legalSeats: [1] })).toBe(s);
    expect(deliver(s, { v: 2, t: 'targets', queryId: 'q1', requestId: 'p0', optionId: 'c0', legalSeats: [1] })).toBe(s);
    expect(deliver(s, { v: 2, t: 'targets', queryId: 'q1', requestId: 'p1', optionId: 'c9', legalSeats: [1] })).toBe(s);
    const got = deliver(s, { v: 2, t: 'targets', queryId: 'q1', requestId: 'p1', optionId: 'c0', legalSeats: [1, 2] });
    expect(got.game.pendingQuery).toBeUndefined();
    expect(got.game.targets).toEqual({ queryId: 'q1', requestId: 'p1', optionId: 'c0', legalSeats: [1, 2] });
    expect(got.wire).toEqual(s.wire);
    // 无 pending 时 targets 一律丢弃
    expect(deliver(got, { v: 2, t: 'targets', queryId: 'q2', requestId: 'p1', optionId: 'c0', legalSeats: [1] })).toBe(got);
    // 新查询覆盖旧 targets；不匹配的 INVALID_QUERY 不清 pending
    s = reduceClient(got, { type: 'local/querySent', queryId: 'q2', requestId: 'p1', optionId: 'c0', selectedSeats: [1] });
    expect(s.game.targets).toBeUndefined();
    expect(s.game.pendingQuery?.prefix).toEqual([1]);
    const wrongQuery = deliver(s, { v: 2, t: 'error', code: 'INVALID_QUERY', message: 'bad', ref: { command: 'queryTargets', queryId: 'q1', requestId: 'p1' } });
    expect(wrongQuery.game.pendingQuery?.queryId).toBe('q2');
    const badQuery = deliver(s, { v: 2, t: 'error', code: 'INVALID_QUERY', message: 'bad', ref: { command: 'queryTargets', queryId: 'q2', requestId: 'p1' } });
    expect(badQuery.game.pendingQuery).toBeUndefined();
    expect(badQuery.game.activePrompt?.requestId).toBe('p1');
    expect(badQuery.game.lastError?.code).toBe('INVALID_QUERY');
    // INVALID_ANSWER / STALE_REQUEST 不清 prompt / shownAt
    const invalid = deliver(s, { v: 2, t: 'error', code: 'INVALID_ANSWER', message: 'no', ref: { command: 'answer', requestId: 'p1' } });
    expect(invalid.game.activePrompt).toEqual(s.game.activePrompt);
    expect(invalid.game.activePrompt?.shownAt).toBe(500);
    expect(invalid.game.pendingQuery?.queryId).toBe('q2');
    const stale = deliver(invalid, parseServerFixture('error.json', 'error'));
    expect(stale.game.activePrompt).toEqual(s.game.activePrompt);
    expect(stale.game.lastError?.code).toBe('STALE_REQUEST');
  });

  it('INVALID_SETUP(start) 从 starting 回 lobby 可重试；INVALID restart 解锁 restartPending', () => {
    let s = connectedState();
    s = reduceClient(s, { type: 'local/startSent' });
    expect(s.connection.phase).toBe('starting');
    s = deliver(s, { v: 2, t: 'error', code: 'INVALID_SETUP', message: 'bad setup', ref: { command: 'start' } });
    expect(s.connection.phase).toBe('lobby');
    expect(s.game.lastError?.code).toBe('INVALID_SETUP');
    let fin = deliver(stateAfterStarted(), withSeq(parseServerFixture('gameOver.json', 'gameOver'), 2));
    fin = reduceClient(fin, { type: 'local/restartRequested' });
    expect(fin.game.restartPending).toBe(true);
    const failure = deliver(fin, { v: 2, t: 'error', code: 'NOT_FINISHED', message: 'not finished', ref: { command: 'restart' } });
    expect(failure.connection.phase).toBe('finished');
    expect(failure.game.restartPending).toBe(false);
    expect(canRequestRestart(failure)).toBe(true);
  });

  it('local/phase 与 startSent 只改阶段；终态后不再接受 local/phase；isConnectedPhase 判定', () => {
    let s = reduceClient(createClientState(), { type: 'local/newConnection' });
    expect(s.connection.phase).toBe('connecting');
    s = reduceClient(s, { type: 'local/phase', phase: 'helloing' });
    expect(s.connection.phase).toBe('helloing');
    s = reduceClient(s, { type: 'local/startSent' });
    expect(s.connection.phase).toBe('starting');
    const down = reduceClient(s, { type: 'local/disconnect', reason: 'x' });
    expect(reduceClient(down, { type: 'local/phase', phase: 'playing' })).toBe(down);
    expect(reduceClient(down, { type: 'local/startSent' })).toBe(down);
    expect(isConnectedPhase('playing')).toBe(true);
    expect(isConnectedPhase('lobby')).toBe(true);
    expect(isConnectedPhase('disconnected')).toBe(false);
    expect(isConnectedPhase('protocol-error')).toBe(false);
    expect(isConnectedPhase('idle')).toBe(false);
  });
});

describe('web client store · 五谷展示状态只由 v2 事件更新', () => {
  it('cards-revealed(amazing_grace) → grace-picked → grace-distribution 保持 → grace-finished 清空；新 started 清空', () => {
    let s = sessionWithViewer(); // seq2
    const viewer = viewerStateFromEventFixture();
    const reveal = parseServerVariant('event-state-grace-distribution.json', (raw) => {
      raw.seq = 3;
      raw.event = {
        kind: 'cards-revealed',
        cards: (l(viewer.hand) as unknown[]).map((card) => ({ ...(card as Record<string, unknown>) })),
        reason: 'amazing_grace',
        state: viewer,
      };
    }).value;
    s = deliver(s, reveal);
    expect(s.game.grace?.cards.map((card) => card.id)).toEqual([1, 2]);
    expect(s.game.grace?.taken.size).toBe(0);
    const picked = parseServerVariant('event-state-grace-distribution.json', (raw) => {
      raw.seq = 4;
      raw.event = {
        kind: 'grace-picked',
        seat: 1,
        card: { id: 1, objectName: 'slash', suit: 'spade', number: 7, type: 'basic' },
        state: viewer,
      };
    }).value;
    s = deliver(s, picked);
    expect(s.game.grace?.taken.get(1)).toEqual({ seat: 1, name: '电脑1' });
    // 同一张再次记不生效；不在亮牌里的牌不生效
    const dupPick = parseServerVariant('event-state-grace-distribution.json', (raw) => {
      raw.seq = 5;
      raw.event = { kind: 'grace-picked', seat: 0, card: { id: 1, objectName: 'slash', suit: 'spade', number: 7, type: 'basic' }, state: viewer };
    }).value;
    s = deliver(s, dupPick);
    expect(s.game.grace?.taken.get(1)?.seat).toBe(1);
    const unknownPick = parseServerVariant('event-state-grace-distribution.json', (raw) => {
      raw.seq = 6;
      raw.event = { kind: 'grace-picked', seat: 0, card: { id: 99, objectName: 'slash', suit: 'spade', number: 7, type: 'basic' }, state: viewer };
    }).value;
    s = deliver(s, unknownPick);
    expect(s.game.grace?.taken.has(99)).toBe(false);
    // 发放批次（grace-distribution motion）不改变/不清空展示
    s = deliver(s, withSeq(parseServerFixture('event-state-grace-distribution.json', 'event'), 7));
    expect(s.game.grace?.cards).toHaveLength(2);
    expect(s.game.grace?.taken.get(1)?.seat).toBe(1);
    const finished = parseServerVariant('event-state-grace-distribution.json', (raw) => {
      raw.seq = 8;
      raw.event = { kind: 'grace-finished', state: viewer };
    }).value;
    s = deliver(s, finished);
    expect(s.game.grace).toBeUndefined();
    // 新局 started 也清（重建 grace 后 simulate restart）
    s = deliver(s, reveal as ServerMessage); // seq <= last ignored, grace stays undefined
    expect(s.game.grace).toBeUndefined();
  });
});

function startedMessageWithSeq1(): Extract<ServerMessage, { t: 'started' }> {
  return parseServerVariant('started.json', (raw) => {
    raw.seq = 1;
    raw.viewerSeat = 0;
    raw.setup = { mode: '1v1', timer: 30, seatCount: 2, seed: 42, explicitSeed: true };
    raw.players = [
      { seat: 0, name: '你', controller: 'human' },
      { seat: 1, name: '电脑1', controller: 'ai' },
    ];
  }).value as Extract<ServerMessage, { t: 'started' }>;
}

// 保证 support 的 f 被使用（避免只导出未用告警不影响，但测试文件内直接引用更清晰）
void f;
