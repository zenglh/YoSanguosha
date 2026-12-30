import { describe, expect, it } from 'vitest';
import type { ClientMessage, ServerMessage } from '../src/protocol';
import {
  TransportError,
  WsTransport,
  bootstrapCredential,
  takeLaunchTicket,
  type FetchLike,
  type FetchResponseLike,
  type HistoryLike,
  type LocationLike,
  type TransportCloseEvent,
  type TransportErrorEvent,
  type WebSocketLike,
} from '../src/web/transport/ws';
import { parseClientFixture, parseServerFixture, rawFixture } from './web-client-support';

class FakeHistory implements HistoryLike {
  state: unknown;
  calls: { data: unknown; unused: string; url: string | undefined }[] = [];
  constructor(state: unknown = { keep: true }) {
    this.state = state;
  }
  replaceState(data: unknown, unused: string, url?: string | null): void {
    this.calls.push({ data, unused, url: url ?? undefined });
    this.state = data;
  }
}

function location(overrides: Partial<LocationLike> = {}): LocationLike {
  return {
    pathname: '/',
    search: '?players=2',
    hash: '',
    protocol: 'http:',
    host: '127.0.0.1:4567',
    ...overrides,
  };
}

function response(status: number, body: unknown): FetchResponseLike {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

interface FetchCall {
  readonly url: string;
  readonly init: { readonly method: string; readonly headers: Readonly<Record<string, string>>; readonly body: string; readonly credentials: string; readonly cache: string };
}

function fakeFetch(responder: (call: FetchCall) => Promise<FetchResponseLike> | FetchResponseLike): { fetchImpl: FetchLike; calls: FetchCall[] } {
  const calls: FetchCall[] = [];
  const fetchImpl: FetchLike = async (url, init) => {
    const call: FetchCall = { url, init };
    calls.push(call);
    return responder(call);
  };
  return { fetchImpl, calls };
}

async function microtasks(rounds = 12): Promise<void> {
  for (let i = 0; i < rounds; i += 1) await Promise.resolve();
}

describe('web transport · bootstrap 凭据交换（同源 fetch / 去 #launch / token 仅内存）', () => {
  it('先读 #launch 并立即 history.replaceState 去掉 fragment，再 POST /api/bootstrap {ticket}；返回 token 不进 URL/历史', async () => {
    const history = new FakeHistory({ keep: 'state' });
    const loc = location({ hash: '#launch=ticket-abc_123' });
    const seen: { historyCallsAtFetch: number; url: string; pathAtFetch: string }[] = [];
    const { fetchImpl, calls } = fakeFetch((call) => {
      seen.push({ historyCallsAtFetch: history.calls.length, url: call.url, pathAtFetch: location({ hash: '#launch=ticket-abc_123' }).pathname });
      return response(200, { v: 3, token: 'tok-secret-XYZ' });
    });
    const token = await bootstrapCredential({ fetchImpl, location: loc, history });
    expect(token).toBe('tok-secret-XYZ');
    // 去 fragment 发生在 fetch 之前
    expect(seen[0]!.historyCallsAtFetch).toBe(1);
    expect(history.calls).toHaveLength(1);
    expect(history.calls[0]).toEqual({ data: { keep: 'state' }, unused: '', url: '/?players=2' });
    expect(history.calls[0]!.url).not.toContain('launch');
    expect(history.calls[0]!.url).not.toContain('tok-secret');
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('/api/bootstrap');
    expect(calls[0]!.init.method).toBe('POST');
    expect(calls[0]!.init.headers).toEqual({ 'Content-Type': 'application/json' });
    expect(calls[0]!.init.credentials).toBe('same-origin');
    expect(calls[0]!.init.cache).toBe('no-store');
    expect(JSON.parse(calls[0]!.init.body)).toEqual({ ticket: 'ticket-abc_123' });
    expect(calls[0]!.init.body).not.toContain('tok-secret');
    expect(calls[0]!.url).not.toContain('ticket');
  });

  it('已消费/过期 ticket（401）有界回退一次 {}（phase47 后端下同源免票/ cookie 刷新成功）；两次都 401 报授权失败；403 不回退', async () => {
    // 带旧 ticket：第一次 401，第二次（无票，由同源免票或 cookie 刷新）200 → 成功拿 token
    const history = new FakeHistory();
    const { fetchImpl, calls } = fakeFetch((call) => {
      const body = JSON.parse(call.init.body) as Record<string, unknown>;
      if ('ticket' in body) return response(401, {});
      return response(200, { v: 3, token: 'cookie-refreshed-token' });
    });
    const token = await bootstrapCredential({ fetchImpl, location: location({ hash: '#launch=stale-ticket' }), history });
    expect(token).toBe('cookie-refreshed-token');
    expect(calls.map((call) => JSON.parse(call.init.body))).toEqual([{ ticket: 'stale-ticket' }, {}]);
    expect(history.calls[0]!.url).toBe('/?players=2');
    // 非本机/未授权页即使回退也 401：两次即停 → ticket-rejected，只回退一次
    const history2 = new FakeHistory();
    const rejecting = fakeFetch(() => response(401, {}));
    const error = await bootstrapCredential({ fetchImpl: rejecting.fetchImpl, location: location({ hash: '#launch=old' }), history: history2 }).then(
      () => undefined,
      (reason: unknown) => reason as TransportError,
    );
    expect(error).toBeInstanceOf(TransportError);
    expect(error?.kind).toBe('ticket-rejected');
    expect(rejecting.calls.map((call) => JSON.parse(call.init.body))).toEqual([{ ticket: 'old' }, {}]);
    // 403 跨源/错 Host：不回退，只一次
    const forbidden = fakeFetch(() => response(403, {}));
    const error403 = await bootstrapCredential({ fetchImpl: forbidden.fetchImpl, location: location({ hash: '#launch=wrong-origin' }), history: new FakeHistory() }).then(
      () => undefined,
      (reason: unknown) => reason as TransportError,
    );
    expect(error403?.kind).toBe('ticket-rejected');
    expect(forbidden.calls).toHaveLength(1);
  });

  it('普通无 ticket（phase47 本机同源免票或刷新靠 HttpOnly cookie）发空对象 {}；空 #launch= 也去掉 fragment 但按无票处理', async () => {
    const history = new FakeHistory();
    const { fetchImpl, calls } = fakeFetch(() => response(200, { v: 3, token: 'tok' }));
    await bootstrapCredential({ fetchImpl, location: location(), history });
    expect(calls[0]!.init.body).toBe('{}');
    expect(history.calls).toHaveLength(0);
    const history2 = new FakeHistory();
    await bootstrapCredential({ fetchImpl, location: location({ hash: '#launch=' }), history: history2 });
    expect(calls[1]!.init.body).toBe('{}');
    expect(history2.calls).toHaveLength(1);
    expect(history2.calls[0]!.url).toBe('/?players=2');
  });

  it('takeLaunchTicket：只去 launch 参数、保留其它 hash/query/path；其它 hash 原样；history 抛错不崩仍不泄漏', () => {
    const h = new FakeHistory();
    expect(takeLaunchTicket({ pathname: '/p', search: '?a=1', hash: '#launch=t1&foo=bar' }, h)).toBe('t1');
    expect(h.calls[0]!.url).toBe('/p?a=1#foo=bar');
    const h2 = new FakeHistory(undefined);
    expect(takeLaunchTicket({ pathname: '/', search: '', hash: '#foo=bar' }, h2)).toBeUndefined();
    expect(h2.calls).toHaveLength(0);
    expect(takeLaunchTicket({ pathname: '/', search: '', hash: '' }, h2)).toBeUndefined();
    expect(takeLaunchTicket({ pathname: '/', search: '', hash: 'launch=t2' }, h2)).toBeUndefined();
    const throwing: HistoryLike = {
      replaceState() {
        throw new Error('blocked');
      },
    };
    expect(takeLaunchTicket({ pathname: '/', search: '', hash: '#launch=t3' }, throwing)).toBe('t3');
  });

  it('失败分类：401/403 凭据失效、网络错误不可达、其它 HTTP 错误、坏 JSON/错形状 响应异常；不重试、消息不含 token', async () => {
    const base = { location: location(), history: new FakeHistory(), };
    const cases: readonly [number | 'throw' | 'bad-json', unknown, string, number | undefined][] = [
      [401, { v: 3, token: 'leak?' }, 'ticket-rejected', 401],
      [403, { v: 3, token: 'leak?' }, 'ticket-rejected', 403],
      ['throw', null, 'unreachable', undefined],
      [500, { v: 3, token: 'leak?' }, 'http-error', 500],
      [404, {}, 'http-error', 404],
      ['bad-json', null, 'invalid-response', undefined],
      [200, null, 'invalid-response', undefined],
      [200, [], 'invalid-response', undefined],
      [200, { v: 1, token: 'tok' }, 'invalid-response', undefined],
      [200, { v: 3, token: '' }, 'invalid-response', undefined],
      [200, { v: 3 }, 'invalid-response', undefined],
      [200, { v: 3, token: 123 }, 'invalid-response', undefined],
    ];
    for (const [status, body, kind, httpStatus] of cases) {
      let attempts = 0;
      const fetchImpl: FetchLike = async () => {
        attempts += 1;
        if (status === 'throw') throw new Error('ECONNREFUSED');
        if (status === 'bad-json') return { ok: true, status: 200, json: async () => { throw new SyntaxError('bad'); } };
        return response(status, body);
      };
      const error = await bootstrapCredential({ ...base, fetchImpl }).then(
        () => undefined,
        (reason: unknown) => reason,
      );
      expect(error).toBeInstanceOf(TransportError);
      const err = error as TransportError;
      expect(err.kind).toBe(kind);
      expect(err.status).toBe(httpStatus);
      expect(err.message.length).toBeGreaterThan(0);
      expect(err.message).not.toContain('leak?');
      expect(attempts).toBe(1); // 不自动重试
    }
    // 凭据失效/不可达文案给 UI 直接显示
    const rejected = await bootstrapCredential({ ...base, fetchImpl: fakeFetch(() => response(401, {})).fetchImpl }).then(() => undefined, (e: unknown) => e as TransportError);
    expect(rejected).toBeInstanceOf(TransportError);
    expect(rejected?.message).toBe('无法完成本机连接授权，请从本机启动的页面访问并重试');
    const down = await bootstrapCredential({
      ...base,
      fetchImpl: fakeFetch(() => { throw new Error('down'); }).fetchImpl,
    }).then(() => undefined, (e: unknown) => e as TransportError);
    expect(down).toBeInstanceOf(TransportError);
    expect(down?.message).toBe('无法连接本机服务，请确认服务已启动后重试');
  });
});

class FakeSocket implements WebSocketLike {
  onopen: ((event: unknown) => void) | null = null;
  onmessage: ((event: { readonly data: unknown }) => void) | null = null;
  onclose: ((event: { readonly code?: number; readonly reason?: string; readonly wasClean?: boolean }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  sent: string[] = [];
  closeCalls: { code?: number; reason?: string }[] = [];
  throwOnSend = false;
  send(data: string): void {
    if (this.throwOnSend) throw new Error('send failed');
    this.sent.push(data);
  }
  close(code?: number, reason?: string): void {
    this.closeCalls.push({ code, reason });
  }
  open(): void {
    this.onopen?.({});
  }
  message(data: unknown): void {
    this.onmessage?.({ data });
  }
  error(): void {
    this.onerror?.({});
  }
  serverClose(event: { code?: number; reason?: string; wasClean?: boolean }): void {
    this.onclose?.(event);
  }
}

interface TransportHarness {
  readonly transport: WsTransport;
  readonly socket: FakeSocket;
  readonly urls: string[];
  readonly calls: FetchCall[];
  readonly messages: { message: ServerMessage; epoch: number }[];
  readonly closes: TransportCloseEvent[];
  readonly errors: TransportErrorEvent[];
}

async function openTransport(options?: {
  epoch?: number;
  hash?: string;
  protocol?: string;
  host?: string;
  token?: string;
  bootstrapStatus?: number;
  bootstrapBody?: unknown;
  fetchPending?: Promise<FetchResponseLike>;
  fetchRejects?: boolean;
}): Promise<TransportHarness> {
  const socket = new FakeSocket();
  const urls: string[] = [];
  const messages: { message: ServerMessage; epoch: number }[] = [];
  const closes: TransportCloseEvent[] = [];
  const errors: TransportErrorEvent[] = [];
  const { fetchImpl, calls } = fakeFetch(async () => {
    if (options?.fetchPending) return options.fetchPending;
    if (options?.fetchRejects) throw new Error('down');
    return response(options?.bootstrapStatus ?? 200, options?.bootstrapBody ?? { v: 3, token: options?.token ?? 'secret-token' });
  });
  const transport = new WsTransport({
    epoch: options?.epoch ?? 1,
    fetchImpl,
    location: location({
      hash: options?.hash ?? '',
      ...(options?.protocol ? { protocol: options.protocol } : {}),
      ...(options?.host ? { host: options.host } : {}),
    }),
    history: new FakeHistory(),
    createWebSocket: (url) => {
      urls.push(url);
      return socket;
    },
    clientVersion: '0.1.0',
    onMessage: (message, epoch) => messages.push({ message, epoch }),
    onClose: (event) => closes.push(event),
    onError: (event) => errors.push(event),
  });
  return { transport, socket, urls, calls, messages, closes, errors };
}

describe('web transport · WsTransport hello v2 / 入站守卫 / 发送 / 关闭（无重连/resume）', () => {
  it('bootstrap → 同源 /ws（无 token 查询）→ open 发 hello v2 web；token 只出现在首帧 hello', async () => {
    const h = await openTransport({ hash: '#launch=tkt-9', token: 'secret-token-123' });
    const pending = h.transport.start();
    await microtasks();
    expect(h.calls[0]!.init.body).toBe(JSON.stringify({ ticket: 'tkt-9' }));
    expect(h.urls).toEqual(['ws://127.0.0.1:4567/ws']);
    expect(h.urls[0]).not.toContain('secret-token');
    expect(h.urls[0]).not.toContain('tkt-9');
    expect(h.socket.sent).toEqual([]);
    expect(h.transport.isOpen).toBe(false);
    expect(h.transport.send(parseClientFixture('answer-pass.json'))).toBe(false);
    h.socket.open();
    await pending;
    expect(h.transport.isOpen).toBe(true);
    expect(h.socket.sent).toHaveLength(1);
    expect(JSON.parse(h.socket.sent[0]!)).toEqual({
      v: 3,
      t: 'hello',
      client: { kind: 'web', version: '0.1.0' },
      token: 'secret-token-123',
    });
    // 第一帧之后再发送：不再带 token（parseClientMessage 用真实 client fixture）
    const answer = parseClientFixture('answer-use.json');
    expect(h.transport.send(answer)).toBe(true);
    expect(h.socket.sent).toHaveLength(2);
    expect(h.socket.sent[1]).not.toContain('secret-token');
    expect(JSON.parse(h.socket.sent[1]!)).toEqual(answer);
    // 客户端 fixture 验收：全部合法 client 帧均能经 send 校验（除 hello 外）
    for (const name of ['ack', 'answer-cards', 'answer-guanxing', 'cancel', 'leave', 'queryTargets', 'restart', 'resume', 'start', 'start-debug']) {
      const msg = parseClientFixture(`${name}.json`);
      expect(h.transport.send(msg)).toBe(true);
    }
    for (const sent of h.socket.sent.slice(1)) expect(sent).not.toContain('secret-token');
  });

  it('入站每帧 parseServerMessage：合法 v2 帧回调带 epoch；坏 JSON / v1 / 非文本 → protocol-error onError(epoch) + close(1008)，不再派发', async () => {
    for (const bad of ['not-json', JSON.stringify({ ...rawFixture('hello-server'), v: 1 }), JSON.stringify({ v: 3, t: 'unknown' }), { blob: true }]) {
      const h = await openTransport({ epoch: 7 });
      const pending = h.transport.start();
      await microtasks();
      h.socket.open();
      await pending;
      // 合法 v2 帧
      h.socket.message(JSON.stringify(rawFixture('hello-server')));
      h.socket.message(JSON.stringify(rawFixture('event')));
      expect(h.messages).toHaveLength(2);
      expect(h.messages[0]!.epoch).toBe(7);
      expect(h.messages[0]!.message.t).toBe('hello');
      expect(h.messages[1]!.message.t).toBe('event');
      h.socket.message(bad);
      expect(h.errors).toHaveLength(1);
      expect(h.errors[0]).toMatchObject({ epoch: 7, kind: 'protocol-error' });
      expect(h.errors[0]!.message.length).toBeGreaterThan(0);
      expect(h.socket.closeCalls).toEqual([{ code: 1008, reason: 'protocol-error' }]);
      // 失败后不再派发任何帧
      h.socket.message(JSON.stringify(rawFixture('log')));
      expect(h.messages).toHaveLength(2);
      expect(h.transport.send(parseClientFixture('answer-pass.json'))).toBe(false);
    }
  });

  it('非文本/坏帧若在握手前到达：start Promise 也 reject protocol-error', async () => {
    const h = await openTransport();
    const pending = h.transport.start();
    await microtasks();
    const outcome = pending.catch((error: unknown) => error);
    h.socket.message(JSON.stringify({ ...rawFixture('hello-server'), v: 1 }));
    const error = await outcome;
    expect(error).toBeInstanceOf(TransportError);
    expect((error as TransportError).kind).toBe('protocol-error');
    expect(h.errors[0]).toMatchObject({ epoch: 1, kind: 'protocol-error' });
  });

  it('send 只接受合法 ClientMessage：v1/畸形被拒且不发；未 open/已 close 返回 false；发送抛错返回 false', async () => {
    const h = await openTransport();
    const pending = h.transport.start();
    await microtasks();
    h.socket.open();
    await pending;
    const before = h.socket.sent.length;
    expect(h.transport.send({ v: 1, t: 'leave' } as unknown as ClientMessage)).toBe(false);
    expect(h.transport.send({ v: 3, t: 'answer', requestId: 'p1', answer: { kind: 'bad' } } as unknown as ClientMessage)).toBe(false);
    expect(h.transport.send({ v: 3, t: 'leave', extra: true } as unknown as ClientMessage)).toBe(false);
    expect(h.socket.sent).toHaveLength(before);
    h.socket.throwOnSend = true;
    expect(h.transport.send(parseClientFixture('leave.json'))).toBe(false);
    h.socket.throwOnSend = false;
    h.transport.close();
    expect(h.transport.send(parseClientFixture('leave.json'))).toBe(false);
  });

  it('用户 close：close(1000) 一次、onClose userInitiated=true 带 epoch；无自动重连/resume；重复 close 幂等', async () => {
    const h = await openTransport({ epoch: 3 });
    const pending = h.transport.start();
    await microtasks();
    h.socket.open();
    await pending;
    h.transport.close();
    expect(h.socket.closeCalls).toEqual([{ code: 1000, reason: 'client-close' }]);
    expect(h.transport.isOpen).toBe(false);
    expect(h.urls).toHaveLength(1);
    h.transport.close();
    expect(h.socket.closeCalls).toHaveLength(1);
    h.socket.serverClose({ code: 1000, reason: 'client-close', wasClean: true });
    expect(h.closes).toEqual([{ epoch: 3, code: 1000, reason: 'client-close', wasClean: true, userInitiated: true }]);
    expect(h.urls).toHaveLength(1); // 无重连
    expect(h.transport.send(parseClientFixture('answer-pass.json'))).toBe(false);
    // 服务器主动关闭：userInitiated=false，带 epoch；不再收/发
    const g = await openTransport({ epoch: 4 });
    const p2 = g.transport.start();
    await microtasks();
    g.socket.open();
    await p2;
    g.socket.serverClose({ code: 1006, reason: 'abnormal', wasClean: false });
    expect(g.closes).toEqual([{ epoch: 4, code: 1006, reason: 'abnormal', wasClean: false, userInitiated: false }]);
    expect(g.transport.isOpen).toBe(false);
    expect(g.urls).toHaveLength(1);
    g.socket.message(JSON.stringify(rawFixture('hello-server')));
    expect(g.messages).toHaveLength(0);
    // 关闭后迟到 error 不回调
    g.socket.error();
    expect(g.errors).toHaveLength(0);
  });

  it('socket error 带 epoch：开连前 onError + start reject socket-error；开连后 onError 并停止收发', async () => {
    const h = await openTransport({ epoch: 5 });
    const pending = h.transport.start();
    await microtasks();
    const outcome = pending.catch((error: unknown) => error);
    h.socket.error();
    const error = await outcome;
    expect(error).toBeInstanceOf(TransportError);
    expect((error as TransportError).kind).toBe('socket-error');
    expect(h.errors).toEqual([{ epoch: 5, kind: 'socket-error', message: '连接发生错误' }]);
    expect(h.urls).toHaveLength(1);
    // 若随后真的 open 事件到达（异常时序）也不再发 hello
    h.socket.open();
    expect(h.socket.sent).toHaveLength(0);

    const g = await openTransport({ epoch: 6 });
    const p2 = g.transport.start();
    await microtasks();
    g.socket.open();
    await p2;
    g.socket.error();
    expect(g.errors).toEqual([{ epoch: 6, kind: 'socket-error', message: '连接发生错误' }]);
    expect(g.urls).toHaveLength(1); // 不自动重连
    g.socket.serverClose({ code: 1006, reason: '', wasClean: false });
    expect(g.closes).toHaveLength(1);
    expect(g.closes[0]).toMatchObject({ epoch: 6, userInitiated: false });
  });

  it('bootstrap 失败/开连前用户关闭：start reject（ticket-rejected/unreachable/closed-before-open），不建 socket、不重试', async () => {
    const rejected = await openTransport({ bootstrapStatus: 401, bootstrapBody: {} });
    const e1 = await rejected.transport.start().catch((error: unknown) => error);
    expect((e1 as TransportError).kind).toBe('ticket-rejected');
    expect(rejected.urls).toHaveLength(0);
    expect(rejected.calls).toHaveLength(1);

    const down = await openTransport({ fetchRejects: true });
    const e2 = await down.transport.start().catch((error: unknown) => error);
    expect((e2 as TransportError).kind).toBe('unreachable');
    expect(down.urls).toHaveLength(0);

    let release!: (value: FetchResponseLike) => void;
    const pendingFetch = new Promise<FetchResponseLike>((resolve) => { release = resolve; });
    const closing = await openTransport({ fetchPending: pendingFetch });
    const startPromise = closing.transport.start();
    const outcome = startPromise.catch((error: unknown) => error);
    closing.transport.close(); // bootstrap 未回来时用户离开
    release(response(200, { v: 3, token: 'late-token' }));
    const e3 = await outcome;
    expect(e3).toBeInstanceOf(TransportError);
    expect((e3 as TransportError).kind).toBe('closed-before-open');
    expect(closing.urls).toHaveLength(0);
    expect(closing.messages).toHaveLength(0);
  });

  it('start 只能调用一次；https 页面用 wss；hello 发送失败走 protocol-error/socket-error 不 resolve', async () => {
    const h = await openTransport({ protocol: 'https:', host: 'example.local:8443' });
    const first = h.transport.start();
    const second = h.transport.start().catch((error: unknown) => error);
    expect((await second as TransportError).kind).toBe('socket-error');
    await microtasks();
    expect(h.urls).toEqual(['wss://example.local:8443/ws']);
    h.socket.open();
    await first;
    expect(h.socket.sent).toHaveLength(1);

    const g = await openTransport();
    const p = g.transport.start();
    await microtasks();
    g.socket.throwOnSend = true;
    g.socket.open();
    const err = await p.catch((error: unknown) => error);
    expect((err as TransportError).kind).toBe('socket-error');
    expect(g.errors[0]).toMatchObject({ epoch: 1, kind: 'protocol-error' });
    expect(g.socket.sent).toHaveLength(0);
  });

  it('服务端 fixture 经 transport 入站后保持 v3 形状（identity/started/prompt/event/gameOver/targets/error/bye）', async () => {
    const h = await openTransport();
    const pending = h.transport.start();
    await microtasks();
    h.socket.open();
    await pending;
    for (const name of ['identity', 'started', 'prompt-play', 'event-judge-finished', 'gameOver', 'targets', 'error', 'bye', 'hello-server']) {
      h.socket.message(JSON.stringify(rawFixture(name)));
    }
    expect(h.messages.map((entry) => entry.message.t)).toEqual(['identity', 'started', 'prompt', 'event', 'gameOver', 'targets', 'error', 'bye', 'hello']);
    expect(h.messages.every((entry) => entry.message.v === 3 && entry.epoch === 1)).toBe(true);
    expect(parseServerFixture('started.json', 'started').gameId).toBe('g1');
  });
});
