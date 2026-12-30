import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { WebSocket as NodeWs } from 'ws';
import type { ClientOptions } from 'ws';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { parseServerMessage } from '../../src/protocol';
import { bootstrapCookieName } from '../../src/server/http/bootstrap';
import { startLoopbackServer } from '../../src/server/transport/ws-adapter';
import type { LoopbackServer, LoopbackServerOptions } from '../../src/server/transport/ws-adapter';
import { FakeClock } from './support/fake-clock';
import { cookieValueFromSetCookie, rawHttp } from './support/http-client';
import { ProtocolBot } from './support/protocol-bot';
import { attachNodeWs } from './support/ws-transport';
import type { SocketTransport } from './support/ws-transport';

let fixtureRoot = '';
beforeAll(() => {
  const base = resolve(process.cwd(), 'tmp', 'phase46-cutover-h1');
  mkdirSync(base, { recursive: true });
  fixtureRoot = mkdtempSync(join(base, 'bootstrap-static-'));
  mkdirSync(join(fixtureRoot, 'assets'));
  writeFileSync(join(fixtureRoot, 'index.html'), '<!doctype html><html><body>bootstrap-fixture</body></html>');
  writeFileSync(join(fixtureRoot, 'assets', 'app.js'), 'console.log("bootstrap-asset");\n');
});

const activeServers: LoopbackServer[] = [];
async function startServer(options: LoopbackServerOptions = {}): Promise<LoopbackServer> {
  const server = await startLoopbackServer(options);
  activeServers.push(server);
  return server;
}
afterEach(async () => {
  for (const server of activeServers.splice(0)) await server.close();
});

function assertNoCors(headers: Readonly<Record<string, string>>): void {
  for (const key of Object.keys(headers)) expect(key.startsWith('access-control-'), key).toBe(false);
}

async function postBootstrap(
  server: LoopbackServer,
  options: { readonly origin?: string | undefined; readonly cookie?: string; readonly body?: string; readonly headers?: Record<string, string | undefined> } = {},
) {
  const headers: Record<string, string | undefined> = { ...(options.headers ?? {}) };
  if ('origin' in options) headers.Origin = options.origin;
  else headers.Origin = server.origin;
  if (options.cookie !== undefined) headers.Cookie = options.cookie;
  return rawHttp(server.port, { method: 'POST', path: '/api/bootstrap', headers, ...(options.body !== undefined ? { body: options.body } : { body: '{}' }) });
}

describe('POST /api/bootstrap：同源启动凭据交换（真实 HTTP）', () => {
  it('/healthz 报 protocol 2；无票无 cookie 401；GET 405 Allow POST；其他 /api/* 404；无 CORS 头、no-store、Vary Origin', async () => {
    const logs: string[] = [];
    const server = await startServer({ staticRoot: fixtureRoot, clock: new FakeClock(), logError: (message) => logs.push(message) });
    const health = await rawHttp(server.port, { path: '/healthz' });
    expect(health.status).toBe(200);
    expect(JSON.parse(health.body.toString('utf8'))).toMatchObject({ status: 'ok', protocol: 2 });
    expect(health.body.toString('utf8')).not.toContain(server.token);

    const anonymous = await postBootstrap(server);
    expect(anonymous.status).toBe(401);
    expect(anonymous.headers['content-type']).toContain('application/json');
    expect(anonymous.headers['cache-control']).toBe('no-store');
    expect(anonymous.headers.vary).toBe('Origin');
    expect(anonymous.headers['set-cookie']).toBeUndefined();
    assertNoCors(anonymous.headers);
    const anonText = anonymous.body.toString('utf8');
    expect(anonText).not.toContain(server.token);
    expect(anonText).not.toContain(server.launchTicket);
    expect(JSON.parse(anonText)).toEqual({ error: 'unauthorized' });

    const getBootstrap = await rawHttp(server.port, { method: 'GET', path: '/api/bootstrap', headers: { Origin: server.origin } });
    expect(getBootstrap.status).toBe(405);
    expect(getBootstrap.headers.allow).toBe('POST');
    expect(getBootstrap.headers['cache-control']).toBe('no-store');
    expect(getBootstrap.body.toString('utf8')).not.toContain(server.token);
    assertNoCors(getBootstrap.headers);

    for (const method of ['GET', 'POST']) {
      const unknown = await rawHttp(server.port, { method, path: '/api/other', headers: { Origin: server.origin }, ...(method === 'POST' ? { body: '{}' } : {}) });
      expect(unknown.status, `${method} /api/other`).toBe(404);
      expect(unknown.body.toString('utf8')).not.toContain(server.token);
      assertNoCors(unknown.headers);
    }
    // 静态仍可达且无 CORS
    const index = await rawHttp(server.port, { path: '/' });
    expect(index.status).toBe(200);
    expect(index.body.toString('utf8')).toContain('bootstrap-fixture');
    assertNoCors(index.headers);
    expect(logs.join('\n')).not.toContain(server.token);
  });

  it('Origin 必须存在且精确匹配（前缀/相似域名/缺失均 403），错误 Host 403；失败不消费 ticket，不返回 token', async () => {
    const server = await startServer({ staticRoot: fixtureRoot, clock: new FakeClock() });
    const ticket = server.launchTicket;
    const badCases: [string, string | undefined][] = [
      ['missing', undefined],
      ['cross-origin', 'http://evil.example'],
      ['suffix', `${server.origin}.evil.example`],
      ['prefix-different-port', `http://127.0.0.1:${server.port + 1}`],
      ['null-origin', 'null'],
    ];
    for (const [label, origin] of badCases) {
      const res = await postBootstrap(server, { origin, body: JSON.stringify({ ticket }) });
      expect(res.status, label).toBe(403);
      expect(res.body.toString('utf8')).not.toContain(server.token);
      expect(res.body.toString('utf8')).not.toContain(ticket);
      expect(res.headers['set-cookie']).toBeUndefined();
      assertNoCors(res.headers);
    }
    const badHost = await postBootstrap(server, { headers: { Host: 'evil.example' }, body: JSON.stringify({ ticket }) });
    expect(badHost.status).toBe(403);
    expect(badHost.body.toString('utf8')).not.toContain(server.token);
    // 上面失败均未消费 ticket：正确同源仍可换 token
    const ok = await postBootstrap(server, { body: JSON.stringify({ ticket }) });
    expect(ok.status).toBe(200);
    expect(JSON.parse(ok.body.toString('utf8'))).toEqual({ v: 2, token: server.token });
  });

  it('错误/畸形 JSON 请求体 400，不消费 ticket；超长请求体 413；token/ticket 不回显', async () => {
    const server = await startServer({ staticRoot: fixtureRoot, clock: new FakeClock() });
    for (const body of ['{oops', '[]', '"ticket"', 'null', JSON.stringify({ ticket: 123 }), JSON.stringify({ ticket: '' }), JSON.stringify({ ticket: 'x', extra: true }), JSON.stringify({ cookie: 'x' })]) {
      const res = await postBootstrap(server, { body });
      expect(res.status, body).toBe(400);
      expect(res.body.toString('utf8')).not.toContain(server.token);
      assertNoCors(res.headers);
    }
    const huge = await postBootstrap(server, { body: JSON.stringify({ ticket: 'x'.repeat(5000) }) });
    expect(huge.status).toBe(413);
    expect(huge.body.toString('utf8')).not.toContain(server.token);
    const ok = await postBootstrap(server, { body: JSON.stringify({ ticket: server.launchTicket }) });
    expect(ok.status).toBe(200);
  });

  it('有效 ticket 一次性：成功回 {v:2,token} + 按端口 HttpOnly/SameSite=Strict/Path=/ cookie；重复使用 401（即使带有效 cookie）；cookie 可刷新；错名/错值/他实例 cookie 401', async () => {
    const clock = new FakeClock();
    const server = await startServer({ staticRoot: fixtureRoot, clock, launchTicketTtlMs: 60_000 });
    const other = await startServer({ staticRoot: fixtureRoot, clock, launchTicketTtlMs: 60_000 });
    const cookieName = bootstrapCookieName(server.port);
    expect(cookieName).toBe(`sgs_boot_${server.port}`);
    expect(other.launchTicket).not.toBe(server.launchTicket);
    expect(other.token).not.toBe(server.token);

    const wrong = await postBootstrap(server, { body: JSON.stringify({ ticket: 'W'.repeat(43) }) });
    expect(wrong.status).toBe(401);
    // 另一实例的合法 ticket 不能用于本实例
    const crossTicket = await postBootstrap(server, { body: JSON.stringify({ ticket: other.launchTicket }) });
    expect(crossTicket.status).toBe(401);

    const ok = await postBootstrap(server, { body: JSON.stringify({ ticket: server.launchTicket }) });
    expect(ok.status).toBe(200);
    expect(ok.headers['content-type']).toContain('application/json');
    expect(ok.headers['cache-control']).toBe('no-store');
    expect(ok.headers.vary).toBe('Origin');
    expect(ok.headers['x-content-type-options']).toBe('nosniff');
    assertNoCors(ok.headers);
    expect(JSON.parse(ok.body.toString('utf8'))).toEqual({ v: 2, token: server.token });
    const text = ok.body.toString('utf8');
    expect(text).not.toContain(server.launchTicket);
    expect(text).not.toContain('ticket');
    const setCookie = ok.headers['set-cookie'];
    expect(setCookie).toBeDefined();
    expect(setCookie).toMatch(new RegExp(`^${cookieName}=[A-Za-z0-9_-]{43,}; HttpOnly; SameSite=Strict; Path=/$`));
    const cookieValue = cookieValueFromSetCookie(setCookie, cookieName)!;
    expect(cookieValue.length).toBeGreaterThanOrEqual(43);
    expect(cookieValue).not.toBe(server.token);
    expect(cookieValue).not.toBe(server.launchTicket);
    expect(setCookie).not.toContain(server.token);

    // 重复使用同一 ticket：401（即便携带刚种下的有效 cookie，ticket 路径仍拒绝）
    expect((await postBootstrap(server, { body: JSON.stringify({ ticket: server.launchTicket }) })).status).toBe(401);
    expect((await postBootstrap(server, { body: JSON.stringify({ ticket: server.launchTicket }), cookie: `${cookieName}=${cookieValue}` })).status).toBe(401);

    // cookie 刷新（无 ticket）：成功且不再轮换 cookie；夹在其他 cookie 中也可精确取到
    const refreshed = await postBootstrap(server, { body: '{}', cookie: `other=1; ${cookieName}=${cookieValue}; tail=2` });
    expect(refreshed.status).toBe(200);
    expect(JSON.parse(refreshed.body.toString('utf8'))).toEqual({ v: 2, token: server.token });
    expect(refreshed.headers['set-cookie']).toBeUndefined();
    assertNoCors(refreshed.headers);
    // 错值/按端口名不匹配/另一实例 cookie：401
    expect((await postBootstrap(server, { body: '{}', cookie: `${cookieName}=${'x'.repeat(43)}` })).status).toBe(401);
    expect((await postBootstrap(server, { body: '{}', cookie: `${cookieName}=${(cookieValue[0] === 'A' ? 'B' : 'A') + cookieValue.slice(1)}` })).status).toBe(401);
    expect((await postBootstrap(server, { body: '{}', cookie: `sgs_boot_${server.port + 1}=${cookieValue}` })).status).toBe(401);
    expect((await postBootstrap(server, { body: '{}', cookie: `other=${cookieValue}` })).status).toBe(401);
    // 用另一实例 cookie 名/值访问另一实例也失败（秘密不同）
    expect((await postBootstrap(other, { body: '{}', cookie: `${bootstrapCookieName(other.port)}=${cookieValue}` })).status).toBe(401);
    expect((await postBootstrap(other, { body: '{}', cookie: `${cookieName}=${cookieValue}` })).status).toBe(401);
    // 空请求体按 {} 处理：无凭据 → 401
    expect((await rawHttp(server.port, { method: 'POST', path: '/api/bootstrap', headers: { Origin: server.origin } })).status).toBe(401);
  });

  it('launch ticket TTL（fake clock）：到期前有效，now >= expiresAt 即 401；不同进程/实例互不共享', async () => {
    const clock = new FakeClock();
    const short = await startServer({ staticRoot: fixtureRoot, clock, launchTicketTtlMs: 1000 });
    clock.advance(999);
    expect((await postBootstrap(short, { body: JSON.stringify({ ticket: short.launchTicket }) })).status).toBe(200);

    const expired = await startServer({ staticRoot: fixtureRoot, clock, launchTicketTtlMs: 1000 });
    clock.advance(1000);
    const late = await postBootstrap(expired, { body: JSON.stringify({ ticket: expired.launchTicket }) });
    expect(late.status).toBe(401);
    expect(late.body.toString('utf8')).not.toContain(expired.token);
    // 自然过期后再退回时间（不会发生；单调时钟语义）也不复活已过期票
    const drained = await startServer({ staticRoot: fixtureRoot, clock, launchTicketTtlMs: 0 });
    expect((await postBootstrap(drained, { body: JSON.stringify({ ticket: drained.launchTicket }) })).status).toBe(401);
  });
});

describe('bootstrap 与真实 /ws v2 会话衔接（Node 24 ws / node 24 WebSocket 客户端）', () => {
  async function openWs(url: string, options: ClientOptions = {}): Promise<{ ws: NodeWs; transport: SocketTransport }> {
    const ws = new NodeWs(url, options);
    const transport = attachNodeWs(ws);
    await new Promise<void>((resolvePromise, reject) => {
      ws.once('open', () => resolvePromise());
      ws.once('error', reject);
    });
    return { ws, transport };
  }
  async function waitUntil(condition: () => boolean, timeoutMs = 3000): Promise<void> {
    const started = Date.now();
    while (!condition()) {
      if (Date.now() - started > timeoutMs) throw new Error('waitUntil timed out');
      await new Promise<void>((r) => setTimeout(r, 5));
    }
  }

  it('HTTP bootstrap 换到的 token 走真实 WS v2 完整 1v1；Origin/Host 防护沿用；token 不出现在任何服务端出站帧', async () => {
    const clock = new FakeClock();
    const logs: string[] = [];
    const server = await startServer({ staticRoot: fixtureRoot, clock, scheduler: clock, logError: (message) => logs.push(message) });
    const boot = await postBootstrap(server, { body: JSON.stringify({ ticket: server.launchTicket }) });
    expect(boot.status).toBe(200);
    const token = (JSON.parse(boot.body.toString('utf8')) as { token: string }).token;
    expect(token).toBe(server.token);

    // 错 Origin 的升级被拒（即便 token 正确且不受 bootstrap 影响）
    await new Promise<void>((resolvePromise, reject) => {
      const ws = new NodeWs(`ws://127.0.0.1:${server.port}/ws`, { headers: { Origin: 'http://evil.example' } });
      ws.on('open', () => {
        ws.terminate();
        reject(new Error('cross-origin ws upgraded'));
      });
      ws.on('unexpected-response', (_req, res) => {
        res.resume();
        expect(res.statusCode).toBe(403);
        resolvePromise();
      });
      ws.on('error', () => undefined);
    });

    const { ws, transport } = await openWs(`ws://127.0.0.1:${server.port}/ws`, { headers: { Origin: server.origin } });
    const bot = new ProtocolBot(transport, {});
    const game = bot.run();
    transport.send({ t: 'hello', client: { kind: 'test', version: '0.2.0' }, token });
    transport.send({ t: 'start', setup: { mode: '1v1', timer: 30, seed: 42 } });
    const result = await game;
    expect(result.outcome.revealedRoles).toHaveLength(2);
    expect(result.outcome.revealedRoles.map((r) => r.role).sort()).toEqual(['lord', 'rebel']);
    expect(bot.errors).toEqual([]);
    expect(bot.mistakes).toEqual([]);
    expect(transport.frames.filter((f) => f.t === 'hello')[0]).toMatchObject({ protocol: 2, resumable: false });
    for (const raw of transport.raw) {
      expect(raw).not.toContain(server.token);
      expect(raw).not.toContain(server.launchTicket);
      expect(parseServerMessage(JSON.parse(raw)).ok).toBe(true);
    }
    ws.close();
    await transport.waitClosed();
    await waitUntil(() => server.host.connectionCount === 0);
    expect(clock.activeTimerCount).toBe(0);
    expect(logs.join('\n')).not.toContain(server.token);
    expect(logs.join('\n')).not.toContain(server.launchTicket);
  }, 15000);

  it('bootstrap 后 cookie 刷新得到的 token 同样可开新 WS 会话；无 cookie 无 ticket 的匿名请求仍 401', async () => {
    const clock = new FakeClock();
    const server = await startServer({ staticRoot: fixtureRoot, clock, scheduler: clock });
    const cookieName = bootstrapCookieName(server.port);
    const first = await postBootstrap(server, { body: JSON.stringify({ ticket: server.launchTicket }) });
    const cookieValue = cookieValueFromSetCookie(first.headers['set-cookie'], cookieName)!;
    expect((await postBootstrap(server)).status).toBe(401);
    const refreshed = await postBootstrap(server, { body: '{}', cookie: `${cookieName}=${cookieValue}` });
    expect(refreshed.status).toBe(200);
    const token = (JSON.parse(refreshed.body.toString('utf8')) as { token: string }).token;
    const { ws, transport } = await openWs(`ws://127.0.0.1:${server.port}/ws`, { headers: { Origin: server.origin } });
    transport.send({ t: 'hello', client: { kind: 'web', version: '0.2.0' }, token });
    const hello = await transport.waitFor((f) => f.t === 'hello');
    expect(hello).toMatchObject({ v: 2, protocol: 2 });
    ws.close();
    await transport.waitClosed();
    await waitUntil(() => server.host.connectionCount === 0);
    expect(clock.activeTimerCount).toBe(0);
  }, 15000);
});
