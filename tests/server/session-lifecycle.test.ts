import { describe, expect, it } from 'vitest';
import { parseServerMessage } from '../../src/protocol';
import type { PromptBody, ServerMessage } from '../../src/protocol';
import { DEFAULT_FINISHED_TIMEOUT_MS, DEFAULT_HELLO_TIMEOUT_MS, DEFAULT_IDLE_TIMEOUT_MS, DEFAULT_MAX_SESSIONS } from '../../src/server/session/host';
import { createMemoryHost, MemoryClient, TEST_TOKEN } from './support/memory-client';
import type { ReceivedFrame } from './support/memory-client';
import { ProtocolBot } from './support/protocol-bot';

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

async function helloClient(connect: ReturnType<typeof createMemoryHost>['connect']): Promise<MemoryClient> {
  const client = connect();
  client.hello();
  const hello = await client.waitForType('hello');
  const parsed = parseServerMessage(hello);
  expect(parsed.ok).toBe(true);
  if (parsed.ok && parsed.value.t === 'hello') {
    expect(parsed.value.protocol).toBe(3);
    expect(parsed.value.resumable).toBe(false);
    expect(parsed.value.serverVersion.length).toBeGreaterThan(0);
    expect(parsed.value.connectionId).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
  }
  return client;
}

describe('SessionHost 握手、鉴权与入站守卫', () => {
  it('默认配置常量：8 会话 / 5000ms hello / 30000ms idle / 300000ms finished', () => {
    expect(DEFAULT_MAX_SESSIONS).toBe(8);
    expect(DEFAULT_HELLO_TIMEOUT_MS).toBe(5000);
    expect(DEFAULT_IDLE_TIMEOUT_MS).toBe(30000);
    expect(DEFAULT_FINISHED_TIMEOUT_MS).toBe(300000);
  });

  it('hello 前只接受 hello：其他控制帧 UNAUTHENTICATED；错 token 拒绝且不回显 token；正确 token 回 hello', async () => {
    const { host, connect, clock } = createMemoryHost();
    const before = connect();
    before.send({ t: 'start', setup: { mode: '1v1', timer: 30, seed: 1 } });
    const err = await before.waitForType('error');
    expect(err).toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(before.closed).toEqual({ code: 1008, reason: 'unauthenticated' });
    expect(before.frames.some((f) => f.t === 'started')).toBe(false);
    expect(host.connectionCount).toBe(0);
    expect(clock.activeTimerCount).toBe(0);

    const wrong = connect();
    wrong.hello('W'.repeat(43));
    const wrongErr = await wrong.waitForType('error');
    expect(wrongErr).toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(String(wrongErr.message)).not.toContain(TEST_TOKEN);
    expect(wrong.rawFrames.join('\n')).not.toContain(TEST_TOKEN);
    expect(wrong.closed).toEqual({ code: 1008, reason: 'unauthenticated' });

    const good = await helloClient(connect);
    expect(good.rawFrames.join('\n')).not.toContain(TEST_TOKEN);
    good.send({ t: 'resume', resumeToken: 'whatever' });
    const resumeErr = await good.waitForType('error');
    expect(resumeErr).toMatchObject({ code: 'RESUME_UNSUPPORTED', ref: { command: 'resume' } });
    expect(good.closed).toBeNull();
    good.disconnect();
    await flush();
    expect(host.connectionCount).toBe(0);
  });

  it('首包超时 5000ms：4999ms 未关、5000ms UNAUTHENTICATED 后关闭；4999ms 到达的 hello 能取消超时', async () => {
    const { host, connect, clock } = createMemoryHost();
    const silent = connect();
    clock.advance(4999);
    expect(silent.closed).toBeNull();
    clock.advance(1);
    const err = await silent.waitForType('error');
    expect(err).toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(silent.closed).toEqual({ code: 1008, reason: 'hello-timeout' });
    expect(host.connectionCount).toBe(0);
    expect(clock.activeTimerCount).toBe(0);

    const late = connect();
    clock.advance(4999);
    late.hello();
    const hello = await late.waitForType('hello');
    expect(hello.t).toBe('hello');
    clock.advance(2000);
    expect(late.closed).toBeNull();
    // 超时后的重复 hello 是协议违规：INVALID_MESSAGE 并关闭
    late.hello();
    const dup = await late.waitForType('error');
    expect(dup).toMatchObject({ code: 'INVALID_MESSAGE' });
    expect(late.closed).toEqual({ code: 1008, reason: 'invalid_message' });
    expect(host.connectionCount).toBe(0);
    expect(clock.activeTimerCount).toBe(0);
  });

  it('畸形 JSON / 未知类型 / 超 64KiB 入站帧：错误码 + 关闭码，不崩溃且不影响其他连接', async () => {
    const { host, connect, clock } = createMemoryHost();
    const good = await helloClient(connect);
    good.send({ t: 'ack', seq: 0 });
    expect(await good.waitForType('error')).toMatchObject({ code: 'INVALID_ACK' });
    // INVALID_ACK 非致命：连接仍活着
    expect(good.closed).toBeNull();

    const badJson = connect();
    badJson.sendRaw('{not json');
    // 首帧不是合法 v2 hello → 未认证
    expect(await badJson.waitForType('error')).toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(badJson.closed).toEqual({ code: 1008, reason: 'unauthenticated' });

    const malformedAfterHello = await helloClient(connect);
    malformedAfterHello.sendRaw('{not json');
    expect(await malformedAfterHello.waitForType('error')).toMatchObject({ code: 'INVALID_MESSAGE' });
    expect(malformedAfterHello.closed).toEqual({ code: 1008, reason: 'invalid_message' });

    const unknown = await helloClient(connect);
    unknown.send({ t: 'snapshot' });
    expect(await unknown.waitForType('error')).toMatchObject({ code: 'INVALID_MESSAGE' });
    expect(unknown.closed).toEqual({ code: 1008, reason: 'invalid_message' });

    const huge = connect();
    huge.sendRaw('x'.repeat(70000));
    expect(await huge.waitForType('error')).toMatchObject({ code: 'PAYLOAD_TOO_LARGE' });
    expect(huge.closed).toEqual({ code: 1009, reason: 'payload-too-large' });

    const v1 = connect();
    v1.sendMessage({ v: 1, t: 'hello', client: { kind: 'test', version: '1' }, token: TEST_TOKEN });
    expect(await v1.waitForType('error')).toMatchObject({ code: 'UNSUPPORTED_VERSION' });
    expect(v1.closed).toEqual({ code: 1008, reason: 'unsupported_version' });

    await flush();
    expect(host.connectionCount).toBe(1); // 只有 good 存活
    expect(good.closed).toBeNull();
    good.disconnect();
    await flush();
    expect(host.connectionCount).toBe(0);
    expect(clock.activeTimerCount).toBe(0);
  });
});

describe('SessionHost 配额与 TTL（fake clock）', () => {
  it('默认最多 8 个已 hello 连接；第 9 个 SESSION_LIMIT 关闭且不分配会话', async () => {
    const { host, connect } = createMemoryHost();
    const clients: MemoryClient[] = [];
    for (let i = 0; i < 8; i += 1) clients.push(await helloClient(connect));
    expect(host.authenticatedCount).toBe(8);
    const ninth = connect();
    ninth.hello();
    const err = await ninth.waitForType('error');
    expect(err).toMatchObject({ code: 'SESSION_LIMIT' });
    expect(ninth.closed).toEqual({ code: 1008, reason: 'session_limit' });
    expect(ninth.frames.some((f) => f.t === 'hello')).toBe(false);
    expect(host.authenticatedCount).toBe(8);
    for (const client of clients) client.disconnect();
    await flush();
    expect(host.connectionCount).toBe(0);
  });

  it('maxSessions 可注入：超限后释放一个槽位，新连接可正常 hello 与 start', async () => {
    const { host, connect } = createMemoryHost({ maxSessions: 1 });
    const first = await helloClient(connect);
    const second = connect();
    second.hello();
    expect(await second.waitForType('error')).toMatchObject({ code: 'SESSION_LIMIT' });
    expect(second.closed).toEqual({ code: 1008, reason: 'session_limit' });
    first.send({ t: 'start', setup: { mode: '1v1', timer: 30, seed: 42 } });
    const started = await first.waitForType('started');
    expect(started.viewerSeat).toBe(0);
    first.disconnect();
    await flush();
    expect(host.connectionCount).toBe(0);
    const third = await helloClient(connect);
    third.send({ t: 'start', setup: { mode: '1v1', timer: 30, seed: 42 } });
    expect((await third.waitForType('started')).t).toBe('started');
    third.disconnect();
    await flush();
  });

  it('已 hello 未 start 的空闲 30s：到点 bye idle-expired 并释放槽位；start 取消该 TTL；非法 setup 不取消', async () => {
    const { host, connect, clock } = createMemoryHost();
    const idle = await helloClient(connect);
    clock.advance(29999);
    expect(idle.closed).toBeNull();
    clock.advance(1);
    const bye = await idle.waitForType('bye');
    expect(bye).toMatchObject({ reason: 'idle-expired' });
    expect(idle.closed).toEqual({ code: 1000, reason: 'idle-expired' });
    expect(host.connectionCount).toBe(0);
    expect(clock.activeTimerCount).toBe(0);

    const c = await helloClient(connect);
    clock.advance(10000);
    c.send({ t: 'start', setup: { mode: '1v1', timer: 30, seed: 42, debug: { seat: 5 } } });
    expect(await c.waitForType('error')).toMatchObject({ code: 'INVALID_SETUP' });
    expect(c.frames.some((f) => f.t === 'started')).toBe(false);
    // 非法 setup 没有取消空闲 TTL：仍在 hello 后 30000ms 到期
    clock.advance(20000);
    expect(await c.waitForType('bye')).toMatchObject({ reason: 'idle-expired' });
    expect(c.closed).toEqual({ code: 1000, reason: 'idle-expired' });

    // start 取消 idle TTL：长时间运行不会收到 idle-expired
    const running = await helloClient(connect);
    clock.advance(10000);
    running.send({ t: 'start', setup: { mode: '1v1', timer: 30, seed: 42 } });
    const started = await running.waitForType('started');
    expect(started.seq).toBe(1);
    expect(clock.activeTimerCount).toBe(0);
    clock.advance(100000);
    expect(running.frames.some((f) => f.t === 'bye')).toBe(false);
    expect(running.closed).toBeNull();
    expect(host.connectionCount).toBe(1);
    running.disconnect();
    await flush();
    expect(host.connectionCount).toBe(0);
  });

  it('finished 保留 300s：期间可 restart；不操作到点 bye finished-expired；leave 立即释放', async () => {
    const { host, connect, clock } = createMemoryHost();
    const client = await helloClient(connect);
    const bot = new ProtocolBot(client, {});
    const game = bot.run();
    client.send({ t: 'start', setup: { mode: '1v1', timer: 30, seed: 42 } });
    const result = await game;
    expect(result.outcome.revealedRoles).toHaveLength(2);
    expect(clock.pendingDelays()).toEqual([300000]);
    clock.advance(299999);
    expect(client.closed).toBeNull();
    clock.advance(1);
    const bye = await client.waitForType('bye');
    expect(bye).toMatchObject({ reason: 'finished-expired' });
    expect(client.closed).toEqual({ code: 1000, reason: 'finished-expired' });
    expect(host.connectionCount).toBe(0);
    expect(clock.activeTimerCount).toBe(0);

    // restart 清旧保留 timer，第二局照常；旧的 finished 到期点不会误杀新局
    const second = await helloClient(connect);
    const botA = new ProtocolBot(second, {});
    const gameA = botA.run();
    second.send({ t: 'start', setup: { mode: '1v1', timer: 30, seed: 41 } });
    await gameA;
    expect(clock.pendingDelays()).toEqual([300000]);
    clock.advance(100000);
    second.send({ t: 'restart' });
    const started2 = await second.waitFor((f) => f.t === 'started' && Number(f.seq) > 1);
    expect(started2.setup).toMatchObject({ seed: 42, explicitSeed: true });
    expect(clock.activeTimerCount).toBe(0);
    clock.advance(250000); // 已超过旧局的 finish+300000
    expect(second.closed).toBeNull();
    expect(second.frames.filter((f) => f.t === 'bye')).toHaveLength(0);
    second.send({ t: 'leave' });
    expect(await second.waitForType('bye')).toMatchObject({ reason: 'left' });
    expect(second.closed).toEqual({ code: 1000, reason: 'left' });
    expect(host.connectionCount).toBe(0);
    expect(clock.activeTimerCount).toBe(0);
  });

  it('活动中的不限时局不受 idle/finished TTL 影响：久等不自动托管；断线后立即清理', async () => {
    const { host, connect, clock } = createMemoryHost();
    const client = await helloClient(connect);
    client.send({ t: 'start', setup: { mode: '1v1', timer: 'unlimited', seed: 42 } });
    const started = await client.waitForType('started');
    const identity = await client.waitForType('identity');
    expect(identity.seq).toBe(Number(started.seq) + 1);
    expect(client.frames.filter((f) => f.t === 'prompt')).toHaveLength(0);
    client.ack(Number(identity.seq));
    const prompt = await client.waitForType('prompt');
    expect(prompt.seq).toBe(Number(identity.seq) + 1);
    expect(prompt.timer).toEqual({ mode: 'unlimited' });
    expect(clock.activeTimerCount).toBe(0);
    for (let i = 0; i < 20; i += 1) clock.advance(1_000_000);
    expect(client.closed).toBeNull();
    expect(client.frames.filter((f) => f.t === 'promptClosed')).toHaveLength(0);
    expect(client.frames.filter((f) => f.t === 'bye')).toHaveLength(0);
    expect(host.connectionCount).toBe(1);
    client.disconnect();
    await flush();
    expect(host.connectionCount).toBe(0);
    expect(clock.activeTimerCount).toBe(0);
  });
});

describe('SessionHost 入站控制语义：start 校验/ack/resume/not-started', () => {
  it('未开局：answer/cancel/queryTargets/restart 回 NOT_STARTED；非法 setup 回 INVALID_SETUP 且不改状态', async () => {
    const { host, connect, clock } = createMemoryHost();
    const client = await helloClient(connect);
    client.send({ t: 'answer', requestId: 'p1', answer: { kind: 'pass' } });
    expect(await client.waitForType('error')).toMatchObject({ code: 'NOT_STARTED', ref: { command: 'answer', requestId: 'p1' } });
    client.send({ t: 'cancel', requestId: 'p1' });
    expect(await client.waitForType('error')).toMatchObject({ code: 'NOT_STARTED', ref: { command: 'cancel', requestId: 'p1' } });
    client.send({ t: 'queryTargets', queryId: 'q1', requestId: 'p1', optionId: 'c0', selectedSeats: [] });
    expect(await client.waitForType('error')).toMatchObject({ code: 'NOT_STARTED', ref: { command: 'queryTargets', queryId: 'q1', requestId: 'p1' } });
    client.send({ t: 'restart' });
    expect(await client.waitForType('error')).toMatchObject({ code: 'NOT_STARTED', ref: { command: 'restart' } });

    const invalidSetups: Record<string, unknown>[] = [
      { mode: '1v1', timer: 30, debug: { seat: 2 } },
      { mode: '1v1', timer: 30, debug: { seat: -1 } },
      { mode: 'identity5', timer: 60, debug: { players: 2, seat: 2 } },
      { mode: '1v1', timer: 30, seed: 1.5 },
      { mode: '1v1', timer: 45 },
      { mode: 'identity8', timer: 30 },
      { mode: '1v1', timer: 30, extraKey: true },
    ];
    for (const setup of invalidSetups) {
      client.send({ t: 'start', setup });
      const error = await client.waitForType('error');
      expect(error, JSON.stringify(setup)).toMatchObject({ code: 'INVALID_SETUP', ref: { command: 'start' } });
    }
    expect(client.frames.some((f) => f.t === 'started')).toBe(false);
    expect(clock.activeTimerCount).toBe(1); // 只有最初的 idle TTL，没有建局/游戏 timer
    expect(client.closed).toBeNull();
    // 状态未被改变：同一连接仍可正常 start
    client.send({ t: 'start', setup: { mode: '1v1', timer: 30, seed: 42 } });
    const started = await client.waitForType('started');
    expect(started).toMatchObject({ seq: 1, viewerSeat: 0, setup: { mode: '1v1', timer: 30, seatCount: 2, seed: 42, explicitSeed: true } });
    client.send({ t: 'start', setup: { mode: '1v1', timer: 30, seed: 42 } });
    expect(await client.waitForType('error')).toMatchObject({ code: 'ALREADY_STARTED', ref: { command: 'start' } });
    expect(client.frames.filter((f) => f.t === 'started')).toHaveLength(1);
    expect(client.frames.filter((f) => f.t === 'error')).toHaveLength(4 + invalidSetups.length + 1); // 4 条 NOT_STARTED + 各非法 setup + ALREADY_STARTED
    client.disconnect();
    await flush();
    expect(host.connectionCount).toBe(0);
  });

  it('debug.players 6 与 identity5 debug.seat 指定：生效人数/座位/名单正确', async () => {
    const { connect } = createMemoryHost({ randomSeed: () => 5 });
    const six = await helloClient(connect);
    six.send({ t: 'start', setup: { mode: '1v1', timer: 'unlimited', seed: 3, debug: { players: 6 } } });
    const startedSix = await six.waitForType('started');
    expect(startedSix.setup).toMatchObject({ mode: '1v1', timer: 'unlimited', seatCount: 6, seed: 3, explicitSeed: true });
    expect((startedSix.players as { seat: number; controller: string; name: string }[]).map((p) => p.seat)).toEqual([0, 1, 2, 3, 4, 5]);
    const viewer = Number(startedSix.viewerSeat);
    expect(viewer).toBeGreaterThanOrEqual(0);
    expect(viewer).toBeLessThan(6);
    const sixPlayers = startedSix.players as { seat: number; controller: string; name: string }[];
    expect(sixPlayers.filter((p) => p.controller === 'human').map((p) => p.seat)).toEqual([viewer]);
    expect(sixPlayers[viewer]!.name).toBe('你');
    six.disconnect();

    const five = await helloClient(connect);
    five.send({ t: 'start', setup: { mode: 'identity5', timer: 60, seed: 7, debug: { seat: 4 } } });
    const startedFive = await five.waitForType('started');
    expect(startedFive.viewerSeat).toBe(4);
    expect(startedFive.setup).toMatchObject({ seatCount: 5, mode: 'identity5', timer: 60, seed: 7, explicitSeed: true });
    const players = startedFive.players as { seat: number; controller: string }[];
    expect(players[4]).toMatchObject({ seat: 4, controller: 'human' });
    expect(players[0]!.controller).toBe('ai');
    five.disconnect();
    await flush();
  });

  it('ack：0/超未来回 INVALID_ACK 不改水位；有效累计 ack 才释放 prompt，重复幂等', async () => {
    const { host, connect, clock } = createMemoryHost();
    const client = await helloClient(connect);
    client.send({ t: 'start', setup: { mode: '1v1', timer: 30, seed: 42 } });
    const started = await client.waitForType('started');
    expect(started.seq).toBe(1);
    // phase48：选将前权威身份投影 seq2（先于选将 prompt）；未 ack：无 prompt、无 timer
    const identity = await client.waitForType('identity');
    expect(identity.seq).toBe(2);
    expect(client.frames.filter((f) => f.t === 'prompt')).toHaveLength(0);
    expect(clock.activeTimerCount).toBe(0);
    client.ack(0);
    expect(await client.waitForType('error')).toMatchObject({ code: 'INVALID_ACK', ref: { command: 'ack' } });
    client.ack(6);
    expect(await client.waitForType('error')).toMatchObject({ code: 'INVALID_ACK', ref: { command: 'ack' } });
    client.send({ t: 'ack', seq: -1 });
    expect(await client.waitForType('error')).toMatchObject({ code: 'INVALID_ACK', ref: { command: 'ack' } });
    expect(client.frames.filter((f) => f.t === 'prompt')).toHaveLength(0);
    expect(clock.activeTimerCount).toBe(0);
    expect(client.closed).toBeNull();
    // ack 到 started 尚未覆盖 identity：仍不释放 prompt、不启动 timer
    client.ack(1);
    await flush();
    expect(client.frames.filter((f) => f.t === 'prompt')).toHaveLength(0);
    expect(clock.activeTimerCount).toBe(0);
    // ack 覆盖 identity(seq2) 才释放选将 prompt(seq3) 并启动权威计时
    client.ack(2);
    const prompt = await client.waitForType('prompt');
    expect(prompt).toMatchObject({ seq: 3, requestId: 'p1', timer: { mode: 'finite', timeoutMs: 30000 } });
    expect((prompt.prompt as PromptBody).kind).toBe('choice');
    expect((prompt.prompt as PromptBody).seat).toBe(0);
    expect(prompt.prompt).toMatchObject({ skill: 'general-selection' });
    expect(clock.pendingDelays()).toEqual([30000]);
    // 重复/更小/相同 ack 幂等无错误
    client.ack(1);
    client.ack(2);
    client.ack(3);
    await flush();
    expect(client.frames.filter((f) => f.t === 'error')).toHaveLength(3);
    expect(client.frames.filter((f) => f.t === 'prompt')).toHaveLength(1);
    expect(client.closed).toBeNull();
    client.disconnect();
    await flush();
    expect(host.connectionCount).toBe(0);
    expect(clock.activeTimerCount).toBe(0);
  });
});

describe('SessionHost 终局重开：种子后继、默认新随机、旧请求隔离', () => {
  it('显式 seed=4294967295 溢出后 restart → seed=0 且 explicitSeed 仍 true；旧 ack 不释放新 prompt、旧 answer STALE', async () => {
    const { host, connect, clock } = createMemoryHost();
    const client = await helloClient(connect);
    const bot1 = new ProtocolBot(client, {});
    const game1 = bot1.run();
    client.send({ t: 'start', setup: { mode: '1v1', timer: 30, seed: 0xffffffff } });
    const result1 = await game1;
    expect(result1.outcome.revealedRoles).toHaveLength(2);
    const started1 = bot1.messages.find((m): m is Extract<ServerMessage, { t: 'started' }> => m.t === 'started')!;
    expect(started1.setup).toMatchObject({ seed: 4294967295, explicitSeed: true });
    const oldSeq = bot1.messages.filter((m): m is Extract<ServerMessage, { seq: number }> => 'seq' in m).reduce((max, m) => Math.max(max, m.seq), 0);
    const oldRequestIds = bot1.messages.flatMap((m) => (m.t === 'prompt' ? [m.requestId] : []));
    expect(oldRequestIds.length).toBeGreaterThan(0);
    const oldGameId = String(started1.gameId);
    // 旧局结束保留 timer 生效中
    expect(clock.pendingDelays()).toEqual([300000]);

    client.send({ t: 'restart' });
    const started2 = await client.waitFor((f) => f.t === 'started' && Number(f.seq) > oldSeq);
    expect(started2.seq).toBe(oldSeq + 1);
    expect(started2.viewerSeat).toBe(0);
    expect(started2.gameId).not.toBe(oldGameId);
    expect(started2.setup).toMatchObject({ seed: 0, explicitSeed: true, seatCount: 2, mode: '1v1', timer: 30 });
    // 新 prompt dependsOnSeq = started2.seq > 旧 ack 水位（oldSeq）：不 ack 不释放
    expect(client.frames.filter((f) => f.t === 'prompt' && Number(f.seq) > oldSeq)).toHaveLength(0);
    expect(clock.activeTimerCount).toBe(0);
    const oldReq = oldRequestIds[0]!;
    client.send({ t: 'answer', requestId: oldReq, answer: { kind: 'choice', value: 'caocao' } });
    client.ack(oldSeq); // 旧水位：幂等，不释放新 prompt
    await flush();
    expect(client.frames.filter((f) => f.t === 'prompt' && Number(f.seq) > oldSeq)).toHaveLength(0);
    const stale = await client.waitFor((f) => f.t === 'error' && f.code === 'STALE_REQUEST');
    expect(stale.ref).toEqual({ command: 'answer', requestId: oldReq });
    // ack 到新 started.seq 才释放新 prompt；requestId 不复用
    const bot2 = new ProtocolBot(client, {});
    const game2 = bot2.run();
    client.ack(Number(started2.seq));
    const result2 = await game2;
    expect(result2.outcome.revealedRoles).toHaveLength(2);
    const newRequestIds = bot2.messages.flatMap((m) => (m.t === 'prompt' ? [m.requestId] : []));
    expect(newRequestIds.length).toBeGreaterThan(0);
    for (const id of newRequestIds) expect(oldRequestIds).not.toContain(id);
    const startedNew = bot2.messages.length >= 0 ? started2 : started2;
    expect(startedNew.t).toBe('started');
    client.send({ t: 'leave' });
    expect(await client.waitForType('bye')).toMatchObject({ reason: 'left' });
    await flush();
    expect(host.connectionCount).toBe(0);
    expect(clock.activeTimerCount).toBe(0);
  }, 30000);

  it('真实 node:crypto 默认种子：未传 seed 的 start 得到非零 uint32、explicitSeed=false；restart 换新种子与新局', async () => {
    const { connect, clock } = createMemoryHost();
    const client = await helloClient(connect);
    client.send({ t: 'start', setup: { mode: '1v1', timer: 30 } });
    const bot1 = new ProtocolBot(client, {});
    const r1 = await bot1.run();
    expect(r1.outcome.revealedRoles).toHaveLength(2);
    const s1 = bot1.messages.find((m): m is Extract<ServerMessage, { t: 'started' }> => m.t === 'started')!;
    expect(Number.isInteger(s1.setup.seed)).toBe(true);
    expect(s1.setup.seed).toBeGreaterThanOrEqual(1);
    expect(s1.setup.seed).toBeLessThanOrEqual(0xffffffff);
    expect(s1.setup.explicitSeed).toBe(false);
    client.send({ t: 'restart' });
    const bot2 = new ProtocolBot(client, {});
    const r2 = await bot2.run();
    expect(r2.outcome.revealedRoles).toHaveLength(2);
    const s2 = bot2.messages.find((m): m is Extract<ServerMessage, { t: 'started' }> => m.t === 'started')!;
    expect(s2.setup.explicitSeed).toBe(false);
    expect(s2.setup.seed).toBeGreaterThanOrEqual(1);
    expect(s2.setup.seed).toBeLessThanOrEqual(0xffffffff);
    expect(s2.setup.seed).not.toBe(s1.setup.seed);
    expect(s2.gameId).not.toBe(s1.gameId);
    client.send({ t: 'leave' });
    await client.waitForType('bye');
    await flush();
    expect(clock.activeTimerCount).toBe(0);
  }, 30000);

  it('默认随机种子：首局取 crypto 源非零 uint32（0 归一为 1），每局重开重新随机不复用旧 Rng/后继', async () => {
    const sequence = [0, 123456789, 0xffffffff, 777];
    let calls = 0;
    const { connect, clock } = createMemoryHost({
      randomSeed: () => {
        const value = sequence[calls] ?? 999;
        calls += 1;
        return value;
      },
    });
    const client = await helloClient(connect);
    client.send({ t: 'start', setup: { mode: '1v1', timer: 30 } });
    const bot1 = new ProtocolBot(client, {});
    const g1 = bot1.run();
    // bot 需从已入队 backlog 读取；start 已发送，backlog 已有 started
    const r1 = await g1;
    expect(r1.outcome.revealedRoles).toHaveLength(2);
    const s1 = bot1.messages.find((m): m is Extract<ServerMessage, { t: 'started' }> => m.t === 'started')!;
    expect(s1.setup.seed).toBe(1);
    expect(s1.setup.explicitSeed).toBe(false);
    expect(calls).toBe(1);

    const ids = new Set<string>([s1.gameId]);
    const seeds = [s1.setup.seed];
    for (const expected of [123456789, 0xffffffff]) {
      client.send({ t: 'restart' });
      const bot = new ProtocolBot(client, {});
      const run = bot.run();
      const result = await run;
      expect(result.outcome.revealedRoles).toHaveLength(2);
      const started = bot.messages.find((m): m is Extract<ServerMessage, { t: 'started' }> => m.t === 'started')!;
      expect(started.setup.seed).toBe(expected);
      expect(started.setup.explicitSeed).toBe(false);
      expect(ids.has(started.gameId)).toBe(false);
      ids.add(started.gameId);
      seeds.push(started.setup.seed);
    }
    expect(seeds).toEqual([1, 123456789, 0xffffffff]);
    expect(seeds[1]).not.toBe(seeds[0]! + 1);
    expect(calls).toBe(3);
    client.send({ t: 'leave' });
    await client.waitForType('bye');
    await flush();
    expect(clock.activeTimerCount).toBe(0);
  }, 30000);
});

describe('SessionHost 断线/离开清理与并发隔离', () => {
  it('选将 prompt 已释放（有限 timer）：断线立即取消、清 timer、无输出、无悬挂', async () => {
    const { host, connect, clock } = createMemoryHost();
    const client = await helloClient(connect);
    client.send({ t: 'start', setup: { mode: '1v1', timer: 30, seed: 42 } });
    const started = await client.waitForType('started');
    const identity = await client.waitForType('identity');
    expect(identity.seq).toBe(Number(started.seq) + 1);
    client.ack(Number(identity.seq));
    const prompt = await client.waitForType('prompt');
    expect(prompt.seq).toBe(Number(identity.seq) + 1);
    expect(prompt.timer).toEqual({ mode: 'finite', timeoutMs: 30000 });
    expect(clock.pendingDelays()).toEqual([30000]);
    const framesBefore = client.frames.length;
    client.disconnect();
    await flush();
    expect(host.connectionCount).toBe(0);
    expect(clock.activeTimerCount).toBe(0);
    clock.advance(100000);
    await flush();
    expect(client.frames.length).toBe(framesBefore);
    // 第二个连接仍可正常开局到选将 prompt
    const next = await helloClient(connect);
    next.send({ t: 'start', setup: { mode: '1v1', timer: 30, seed: 42 } });
    const s2 = await next.waitForType('started');
    expect(s2.gameId).not.toBe(started.gameId);
    const identity2 = await next.waitForType('identity');
    expect(identity2.seq).toBe(Number(s2.seq) + 1);
    next.ack(Number(identity2.seq));
    expect((await next.waitForType('prompt')).requestId).toBe('p1'); // 每连接自己的 requestId 计数
    next.disconnect();
    await flush();
    expect(clock.activeTimerCount).toBe(0);
  });

  it('未 ack 的等待中询问断线、以及显式 leave：无 timer/输出残留；无局 leave 也礼貌回 bye', async () => {
    const { host, connect, clock } = createMemoryHost();
    const waiting = await helloClient(connect);
    waiting.send({ t: 'start', setup: { mode: 'identity5', timer: 60, seed: 7 } });
    await waiting.waitForType('started');
    expect(clock.activeTimerCount).toBe(0);
    const before = waiting.frames.length;
    waiting.disconnect();
    await flush();
    expect(host.connectionCount).toBe(0);
    clock.advance(100000);
    expect(waiting.frames.length).toBe(before);
    expect(clock.activeTimerCount).toBe(0);

    const noGame = await helloClient(connect);
    noGame.send({ t: 'leave' });
    expect(await noGame.waitForType('bye')).toMatchObject({ reason: 'left' });
    expect(noGame.closed).toEqual({ code: 1000, reason: 'left' });
    await flush();
    expect(host.connectionCount).toBe(0);
    expect(clock.activeTimerCount).toBe(0);

    const active = await helloClient(connect);
    active.send({ t: 'start', setup: { mode: '1v1', timer: 30, seed: 42 } });
    await active.waitForType('started');
    const identity = await active.waitForType('identity');
    active.ack(Number(identity.seq));
    const prompt = await active.waitForType('prompt');
    expect(prompt.seq).toBe(Number(identity.seq) + 1);
    expect(clock.activeTimerCount).toBe(1);
    active.send({ t: 'leave' });
    expect(await active.waitForType('bye')).toMatchObject({ reason: 'left' });
    expect(active.closed).toEqual({ code: 1000, reason: 'left' });
    await flush();
    expect(host.connectionCount).toBe(0);
    expect(clock.activeTimerCount).toBe(0);
    expect(active.frames.filter((f) => f.t === 'promptClosed')).toHaveLength(0);
    expect(active.frames.filter((f) => f.t === 'error')).toHaveLength(0);
  });

  it('终局后物理断开：finished 保留 timer 清理，推进时钟无输出', async () => {
    const { host, connect, clock } = createMemoryHost();
    const client = await helloClient(connect);
    const bot = new ProtocolBot(client, {});
    const game = bot.run();
    client.send({ t: 'start', setup: { mode: '1v1', timer: 30, seed: 42 } });
    await game;
    expect(clock.pendingDelays()).toEqual([300000]);
    const frames = client.frames.length;
    client.disconnect();
    await flush();
    expect(host.connectionCount).toBe(0);
    expect(clock.activeTimerCount).toBe(0);
    clock.advance(400000);
    expect(client.frames.length).toBe(frames);
  });

  it('两连接并发同 seed 完全隔离：gameId/seq/requestId 独立、同种子结果一致；其一断线不影响另一局', async () => {
    const { host, connect, clock } = createMemoryHost();
    const a = await helloClient(connect);
    const b = await helloClient(connect);
    const botA = new ProtocolBot(a, {});
    const botB = new ProtocolBot(b, {});
    const gameA = botA.run();
    const gameB = botB.run();
    a.send({ t: 'start', setup: { mode: '1v1', timer: 30, seed: 7 } });
    b.send({ t: 'start', setup: { mode: '1v1', timer: 30, seed: 7 } });
    const [ra, rb] = await Promise.all([gameA, gameB]);
    expect(ra.outcome).toEqual(rb.outcome);
    expect(ra.logs).toEqual(rb.logs);
    const startedA = botA.messages.find((m): m is Extract<ServerMessage, { t: 'started' }> => m.t === 'started')!;
    const startedB = botB.messages.find((m): m is Extract<ServerMessage, { t: 'started' }> => m.t === 'started')!;
    expect(startedA.gameId).not.toBe(startedB.gameId);
    expect(startedA.seq).toBe(1);
    expect(startedB.seq).toBe(1);
    // 两边 requestId 都从 p1 起各自独立（内容可相同但互不干扰）
    expect(botA.messages.filter((m) => m.t === 'prompt')[0]!.requestId).toBe('p1');
    expect(botB.messages.filter((m) => m.t === 'prompt')[0]!.requestId).toBe('p1');
    expect(host.connectionCount).toBe(2);
    expect(clock.activeTimerCount).toBe(2); // 两局各自的 finished 保留 timer
    a.send({ t: 'leave' });
    await a.waitForType('bye');
    await flush();
    expect(host.connectionCount).toBe(1);
    expect(clock.pendingDelays()).toEqual([300000]);
    // b 的终局结果与已关闭的 a 无关
    expect(b.frames.filter((f) => f.t === 'gameOver')).toHaveLength(1);
    b.send({ t: 'restart' });
    const botB2 = new ProtocolBot(b, {});
    const g2 = botB2.run();
    const rb2 = await g2;
    expect(rb2.outcome.revealedRoles).toHaveLength(2);
    b.send({ t: 'leave' });
    await b.waitForType('bye');
    await flush();
    expect(host.connectionCount).toBe(0);
    expect(clock.activeTimerCount).toBe(0);
  }, 30000);

  it('连接 A 在询问计时中物理断线时，连接 B 继续独立跑完同一 seed 的局', async () => {
    const { host, connect, clock } = createMemoryHost();
    const a = await helloClient(connect);
    const b = await helloClient(connect);
    const botB = new ProtocolBot(b, {});
    const gameB = botB.run();
    b.send({ t: 'start', setup: { mode: '1v1', timer: 30, seed: 42 } });
    a.send({ t: 'start', setup: { mode: '1v1', timer: 30, seed: 42 } });
    const startedA = await a.waitForType('started');
    const identityA = await a.waitForType('identity');
    expect(identityA.seq).toBe(Number(startedA.seq) + 1);
    a.ack(Number(identityA.seq));
    await a.waitForType('prompt');
    expect(clock.pendingDelays()).toContain(30000);
    const aFrames = a.frames.length;
    a.disconnect();
    const rb = await gameB;
    expect(rb.outcome.revealedRoles).toHaveLength(2);
    expect(a.frames.length).toBe(aFrames);
    expect(host.connectionCount).toBe(1);
    expect(a.closed).toBeNull(); // 物理断开方由 transport 负责；服务端仅清理
    b.send({ t: 'leave' });
    await b.waitForType('bye');
    await flush();
    expect(host.connectionCount).toBe(0);
    expect(clock.activeTimerCount).toBe(0);
  }, 30000);
});

describe('SessionHost 慢消费者有界背压（可注入小配额）', () => {
  async function overflowCase(hostOptions: { maxOutboxFrames?: number; maxOutboxBytes?: number }): Promise<void> {
    const { host, connect, clock } = createMemoryHost(hostOptions);
    // 帧序：server hello(1) → started(2) → identity(3) → prompt p1(4) 可送达；之后传输层阻塞
    const client = connect({ acceptFirst: 4 });
    client.hello();
    await client.waitForType('hello');
    const bot = new ProtocolBot(client, {});
    const game = bot.run();
    client.send({ t: 'start', setup: { mode: '1v1', timer: 30, seed: 42 } });
    await expect(game).rejects.toThrow(/closed/);
    expect(client.closed).toEqual({ code: 1008, reason: 'slow-consumer' });
    expect(client.frames).toHaveLength(4); // 阻塞后不再收到任何帧
    expect(host.connectionCount).toBe(0);
    await flush();
    expect(clock.activeTimerCount).toBe(0);
    // 其他连接不受影响
    const other = await helloClient(connect);
    other.disconnect();
    await flush();
    expect(host.connectionCount).toBe(0);
  }

  it('队列超过帧上限（maxOutboxFrames=6）→ 丢局、bye slow-consumer 尝试、关连接、释放 timer', async () => {
    await overflowCase({ maxOutboxFrames: 6 });
  }, 15000);

  it('队列超过字节上限（maxOutboxBytes=600）→ 同样判慢消费者并释放', async () => {
    await overflowCase({ maxOutboxBytes: 600 });
  }, 15000);
});

describe('真实引擎超时托管与显式取消（SessionHost + fake clock，无真实等待）', () => {
  it('选将 timeout 走共享 fallback 继续；下一 prompt cancel 走共享 fallback 继续；无残留 timer', async () => {
    const { host, connect, clock } = createMemoryHost();
    const client = await helloClient(connect);
    client.send({ t: 'start', setup: { mode: '1v1', timer: 30, seed: 42 } });
    const acks: number[] = [];
    const untilPrompt = async (notRequestId?: string): Promise<ReceivedFrame> => {
      for (;;) {
        const frame = await client.next();
        if (typeof frame.seq === 'number') {
          client.ack(frame.seq);
          acks.push(frame.seq);
        }
        if (frame.t === 'prompt' && frame.requestId !== notRequestId) return frame;
      }
    };
    const p1 = await untilPrompt();
    const body1 = p1.prompt as PromptBody;
    expect(body1.kind).toBe('choice');
    expect(p1.timer).toEqual({ mode: 'finite', timeoutMs: 30000 });
    expect(clock.pendingDelays()).toEqual([30000]);
    // 到期前 1ms 仍活动；到期由服务端按共享 fallback（choices[0]）结清并推进真实引擎
    clock.advance(29999);
    await flush();
    expect(client.frames.filter((f) => f.t === 'promptClosed')).toHaveLength(0);
    clock.advance(1);
    const closed1 = await client.waitForType('promptClosed');
    expect(closed1).toMatchObject({ requestId: p1.requestId, reason: 'timeout' });
    expect(clock.activeTimerCount).toBe(0);

    // 引擎继续：GameStart/摸牌/... → 下一个 prompt，新一轮重新计满 30s
    const p2 = await untilPrompt(String(p1.requestId));
    expect(p2.requestId).not.toBe(p1.requestId);
    expect(p2.timer).toEqual({ mode: 'finite', timeoutMs: 30000 });
    expect(clock.pendingDelays()).toEqual([30000]);
    clock.advance(1000);
    // 显式 cancel：以同一共享 fallback 立即结清，记 cancelled；引擎继续
    client.send({ t: 'cancel', requestId: String(p2.requestId) });
    const closed2 = await client.waitFor((f) => f.t === 'promptClosed' && f.requestId === p2.requestId);
    expect(closed2).toMatchObject({ reason: 'cancelled' });
    expect(clock.activeTimerCount).toBe(0);
    // 迟到答案 → STALE_REQUEST
    client.send({ t: 'answer', requestId: String(p2.requestId), answer: { kind: 'pass' } });
    const stale = await client.waitFor((f) => f.t === 'error' && f.code === 'STALE_REQUEST');
    expect(stale.ref).toEqual({ command: 'answer', requestId: p2.requestId });

    const p3 = await untilPrompt(String(p2.requestId));
    expect(p3.requestId).not.toBe(p1.requestId);
    expect(p3.requestId).not.toBe(p2.requestId);
    expect(clock.pendingDelays()).toEqual([30000]);
    const reasons = client.frames.filter((f) => f.t === 'promptClosed').map((f) => f.reason);
    expect(reasons).toEqual(['timeout', 'cancelled']);
    // 会话确实在推进：能看到 game-started 事件与真实日志
    expect(client.frames.some((f) => f.t === 'event' && (f.event as { kind: string }).kind === 'game-started')).toBe(true);
    expect(client.frames.some((f) => f.t === 'log')).toBe(true);

    client.disconnect();
    await flush();
    expect(host.connectionCount).toBe(0);
    expect(clock.activeTimerCount).toBe(0);
    expect(acks.length).toBeGreaterThan(0);
  }, 20000);
});
