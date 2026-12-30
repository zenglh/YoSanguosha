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
  const base = resolve(process.cwd(), 'tmp', 'phase47-loopback-access');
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

function assertCookieShape(setCookie: string | undefined, port: number): string {
  const cookieName = bootstrapCookieName(port);
  expect(cookieName).toBe(`sgs_boot_${port}`);
  expect(setCookie).toBeDefined();
  expect(setCookie).toMatch(new RegExp(`^${cookieName}=[A-Za-z0-9_-]{43,}; HttpOnly; SameSite=Strict; Path=/$`));
  return cookieValueFromSetCookie(setCookie, cookieName)!;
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

describe('POST /api/bootstrap：本机同源免票授权 + 可选 ticket 兼容（真实 HTTP）', () => {
  it('/healthz 报 protocol 2；同源无票无 cookie 免票 200 {v:2,token}+独立 HttpOnly/SameSite=Strict 按端口 cookie；GET 405；其他 /api/* 404；no-store/Vary Origin/nosniff/无 CORS', async () => {
    const logs: string[] = [];
    const server = await startServer({ staticRoot: fixtureRoot, clock: new FakeClock(), logError: (message) => logs.push(message) });
    const health = await rawHttp(server.port, { path: '/healthz' });
    expect(health.status).toBe(200);
    expect(JSON.parse(health.body.toString('utf8'))).toMatchObject({ status: 'ok', protocol: 2 });
    expect(health.body.toString('utf8')).not.toContain(server.token);

    // phase47：普通同源 loopback URL 无票无 cookie 直接自授权，仍只回 token + 独立 cookie secret
    const plain = await postBootstrap(server);
    expect(plain.status).toBe(200);
    expect(plain.headers['content-type']).toContain('application/json');
    expect(plain.headers['cache-control']).toBe('no-store');
    expect(plain.headers.vary).toBe('Origin');
    expect(plain.headers['x-content-type-options']).toBe('nosniff');
    assertNoCors(plain.headers);
    const plainText = plain.body.toString('utf8');
    expect(JSON.parse(plainText)).toEqual({ v: 2, token: server.token });
    expect(plainText).not.toContain('ticket');
    expect(plainText).not.toContain(server.launchTicket);
    const cookie = assertCookieShape(plain.headers['set-cookie'], server.port);
    expect(cookie).not.toBe(server.token);
    expect(cookie).not.toBe(server.launchTicket);
    expect(plain.headers['set-cookie']).not.toContain(server.token);
    expect(server.launchTicket.length).toBeGreaterThanOrEqual(43);
    expect(server.launchTicket).not.toBe(cookie);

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
    expect(logs.join('\n')).not.toContain(server.launchTicket);
    expect(logs.join('\n')).not.toContain(cookie);
  });

  it('Origin 必须存在且精确匹配允许的本机源（缺失/跨源/后缀/异端口/null/localhost/https 均 403），错 Host 403；带票或无票失败都不消费 ticket、不泄 token/cookie', async () => {
    const server = await startServer({ staticRoot: fixtureRoot, clock: new FakeClock() });
    const ticket = server.launchTicket;
    const badCases: [string, string | undefined][] = [
      ['missing', undefined],
      ['cross-origin', 'http://evil.example'],
      ['suffix', `${server.origin}.evil.example`],
      ['prefix-different-port', `http://127.0.0.1:${server.port + 1}`],
      ['null-origin', 'null'],
      ['localhost-hostname', `http://localhost:${server.port}`],
      ['https-scheme', `https://127.0.0.1:${server.port}`],
      ['trailing-slash', `${server.origin}/`],
    ];
    for (const [label, origin] of badCases) {
      // 带正确票：仍在 Origin 校验处被拒，票不被消费
      const withTicket = await postBootstrap(server, { origin, body: JSON.stringify({ ticket }) });
      expect(withTicket.status, `${label} with ticket`).toBe(403);
      expect(withTicket.body.toString('utf8')).not.toContain(server.token);
      expect(withTicket.body.toString('utf8')).not.toContain(ticket);
      expect(withTicket.headers['set-cookie']).toBeUndefined();
      assertNoCors(withTicket.headers);
      // phase47：无票也不能借免票通道跨过 Origin 白名单
      const plain = await postBootstrap(server, { origin, body: '{}' });
      expect(plain.status, `${label} plain`).toBe(403);
      expect(plain.body.toString('utf8')).not.toContain(server.token);
      expect(plain.headers['set-cookie']).toBeUndefined();
      assertNoCors(plain.headers);
    }
    const badHostTicket = await postBootstrap(server, { headers: { Host: 'evil.example' }, body: JSON.stringify({ ticket }) });
    expect(badHostTicket.status).toBe(403);
    expect(badHostTicket.body.toString('utf8')).not.toContain(server.token);
    expect(badHostTicket.headers['set-cookie']).toBeUndefined();
    const badHostPlain = await postBootstrap(server, { headers: { Host: 'evil.example' }, body: '{}' });
    expect(badHostPlain.status).toBe(403);
    expect(badHostPlain.body.toString('utf8')).not.toContain(server.token);
    expect(badHostPlain.headers['set-cookie']).toBeUndefined();
    // 上面失败均未消费 ticket：正确同源仍可换 token
    const ok = await postBootstrap(server, { body: JSON.stringify({ ticket }) });
    expect(ok.status).toBe(200);
    expect(JSON.parse(ok.body.toString('utf8'))).toEqual({ v: 2, token: server.token });
  });

  it('错误/畸形 JSON 请求体 400，不消费 ticket、不签 cookie；超长请求体 413；token/ticket 不回显', async () => {
    const server = await startServer({ staticRoot: fixtureRoot, clock: new FakeClock() });
    for (const body of ['{oops', '[]', '"ticket"', 'null', JSON.stringify({ ticket: 123 }), JSON.stringify({ ticket: '' }), JSON.stringify({ ticket: 'x', extra: true }), JSON.stringify({ cookie: 'x' })]) {
      const res = await postBootstrap(server, { body });
      expect(res.status, body).toBe(400);
      expect(res.body.toString('utf8')).not.toContain(server.token);
      expect(res.headers['set-cookie']).toBeUndefined();
      assertNoCors(res.headers);
    }
    const huge = await postBootstrap(server, { body: JSON.stringify({ ticket: 'x'.repeat(5000) }) });
    expect(huge.status).toBe(413);
    expect(huge.body.toString('utf8')).not.toContain(server.token);
    expect(huge.headers['set-cookie']).toBeUndefined();
    // 400/413 均未走免票也未消费票
    const ok = await postBootstrap(server, { body: JSON.stringify({ ticket: server.launchTicket }) });
    expect(ok.status).toBe(200);
  });

  it('有效 ticket 仍一次性：成功回 {v:2,token}+按端口 HttpOnly/SameSite=Strict/Path=/ cookie；重放/错误/他实例票 401（即使同源或带有效 cookie）不降级；合法 cookie 刷新同 token 不重签；错/旧/他实例 cookie 按首次免票覆盖为本实例 cookie', async () => {
    const clock = new FakeClock();
    const server = await startServer({ staticRoot: fixtureRoot, clock, launchTicketTtlMs: 60_000 });
    const other = await startServer({ staticRoot: fixtureRoot, clock, launchTicketTtlMs: 60_000 });
    const cookieName = bootstrapCookieName(server.port);
    const otherCookieName = bootstrapCookieName(other.port);
    expect(cookieName).toBe(`sgs_boot_${server.port}`);
    expect(otherCookieName).not.toBe(cookieName);
    expect(other.launchTicket).not.toBe(server.launchTicket);
    expect(other.token).not.toBe(server.token);

    for (const [label, body] of [
      ['wrong', JSON.stringify({ ticket: 'W'.repeat(43) })],
      ['other-instance', JSON.stringify({ ticket: other.launchTicket })],
    ] as const) {
      const denied = await postBootstrap(server, { body });
      expect(denied.status, label).toBe(401);
      expect(JSON.parse(denied.body.toString('utf8'))).toEqual({ error: 'unauthorized' });
      expect(denied.body.toString('utf8')).not.toContain(server.token);
      expect(denied.body.toString('utf8')).not.toContain(other.launchTicket);
      expect(denied.headers['set-cookie']).toBeUndefined();
      assertNoCors(denied.headers);
    }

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
    const cookieValue = assertCookieShape(ok.headers['set-cookie'], server.port);
    expect(cookieValue).not.toBe(server.token);
    expect(cookieValue).not.toBe(server.launchTicket);
    expect(ok.headers['set-cookie']).not.toContain(server.token);

    // 重放同一 ticket：401（即便同源且携带刚种下的有效 cookie，显式无效票也不降级到免票/ cookie）
    for (const [label, extra] of [
      ['no-cookie', {}],
      ['with-valid-cookie', { cookie: `${cookieName}=${cookieValue}` }],
    ] as const) {
      const replay = await postBootstrap(server, { body: JSON.stringify({ ticket: server.launchTicket }), ...extra });
      expect(replay.status, label).toBe(401);
      expect(replay.body.toString('utf8')).not.toContain(server.token);
      expect(replay.headers['set-cookie']).toBeUndefined();
      assertNoCors(replay.headers);
    }

    // cookie 刷新（无 ticket）：成功且不再轮换 cookie；夹在其他 cookie 中也可精确取到
    const refreshed = await postBootstrap(server, { body: '{}', cookie: `other=1; ${cookieName}=${cookieValue}; tail=2` });
    expect(refreshed.status).toBe(200);
    expect(JSON.parse(refreshed.body.toString('utf8'))).toEqual({ v: 2, token: server.token });
    expect(refreshed.headers['set-cookie']).toBeUndefined();
    assertNoCors(refreshed.headers);

    // phase47：错值/按端口名不匹配/另一实例 cookie 在同源 loopback 下等同首次免票：发本实例 token + 覆盖为本实例 cookie
    for (const [label, cookie] of [
      ['wrong-value', `${cookieName}=${'x'.repeat(43)}`],
      ['bit-flipped', `${cookieName}=${(cookieValue[0] === 'A' ? 'B' : 'A') + cookieValue.slice(1)}`],
      ['other-port-name', `sgs_boot_${server.port + 1}=${cookieValue}`],
      ['other-cookie-name', `other=${cookieValue}`],
    ] as const) {
      const res = await postBootstrap(server, { body: '{}', cookie });
      expect(res.status, label).toBe(200);
      expect(JSON.parse(res.body.toString('utf8')), label).toEqual({ v: 2, token: server.token });
      expect(assertCookieShape(res.headers['set-cookie'], server.port), label).toBe(cookieValue);
      expect(res.headers['set-cookie'], label).not.toContain(server.token);
      assertNoCors(res.headers);
    }
    // 用另一实例 cookie 名/值访问另一实例：秘密不串；错值 cookie 被重签为 other 自己的独立 secret（≠ server 的 cookie）
    const otherWithServerCookie = await postBootstrap(other, { body: '{}', cookie: `${otherCookieName}=${cookieValue}` });
    expect(otherWithServerCookie.status).toBe(200);
    expect(JSON.parse(otherWithServerCookie.body.toString('utf8'))).toEqual({ v: 2, token: other.token });
    const otherCookie = assertCookieShape(otherWithServerCookie.headers['set-cookie'], other.port);
    expect(otherCookie).not.toBe(cookieValue);
    expect(otherCookie).not.toBe(server.token);
    expect(otherCookie).not.toBe(other.token);
    const otherWithForeignName = await postBootstrap(other, { body: '{}', cookie: `${cookieName}=${cookieValue}` });
    expect(otherWithForeignName.status).toBe(200);
    expect(JSON.parse(otherWithForeignName.body.toString('utf8'))).toEqual({ v: 2, token: other.token });
    expect(assertCookieShape(otherWithForeignName.headers['set-cookie'], other.port)).toBe(otherCookie);
    // 空请求体按 {} 处理：同源 loopback 无票也首次免票成功并签 cookie
    const emptyBody = await rawHttp(server.port, { method: 'POST', path: '/api/bootstrap', headers: { Origin: server.origin } });
    expect(emptyBody.status).toBe(200);
    expect(JSON.parse(emptyBody.body.toString('utf8'))).toEqual({ v: 2, token: server.token });
    expect(assertCookieShape(emptyBody.headers['set-cookie'], server.port)).toBe(cookieValue);
  });

  it('launch ticket TTL（fake clock）：到期前有效；now >= expiresAt 即 401 不泄 token 不签 cookie；过期后同源无票仍免票成功；不同进程/实例互不共享', async () => {
    const clock = new FakeClock();
    const short = await startServer({ staticRoot: fixtureRoot, clock, launchTicketTtlMs: 1000 });
    clock.advance(999);
    expect((await postBootstrap(short, { body: JSON.stringify({ ticket: short.launchTicket }) })).status).toBe(200);

    const expired = await startServer({ staticRoot: fixtureRoot, clock, launchTicketTtlMs: 1000 });
    clock.advance(1000);
    const late = await postBootstrap(expired, { body: JSON.stringify({ ticket: expired.launchTicket }) });
    expect(late.status).toBe(401);
    expect(late.body.toString('utf8')).not.toContain(expired.token);
    expect(late.headers['set-cookie']).toBeUndefined();
    // 旧过期票链接的前端有界回退：第二次无票 {} 在同源 loopback 上免票成功（新 cookie 独立于旧票）
    const fallback = await postBootstrap(expired, { body: '{}' });
    expect(fallback.status).toBe(200);
    expect(JSON.parse(fallback.body.toString('utf8'))).toEqual({ v: 2, token: expired.token });
    const freshCookie = assertCookieShape(fallback.headers['set-cookie'], expired.port);
    expect(freshCookie).not.toBe(expired.token);
    expect(freshCookie).not.toBe(expired.launchTicket);
    // 自然过期后再退回时间（不会发生；单调时钟语义）也不复活已过期票
    const drained = await startServer({ staticRoot: fixtureRoot, clock, launchTicketTtlMs: 0 });
    expect((await postBootstrap(drained, { body: JSON.stringify({ ticket: drained.launchTicket }) })).status).toBe(401);
  });

  it('显式允许的非 loopback --origin 不能仅凭 Origin 免票（无票无 cookie 401，无 token/cookie/CORS）；有效 ticket 与合法 cookie 仍可用；规范 loopback 源可免票', async () => {
    const clock = new FakeClock();
    const trustedOrigin = 'http://trusted.example:5173';
    const server = await startServer({ staticRoot: fixtureRoot, clock, allowedOrigins: [trustedOrigin] });
    const cookieName = bootstrapCookieName(server.port);

    const plain = await postBootstrap(server, { origin: trustedOrigin, body: '{}' });
    expect(plain.status).toBe(401);
    expect(JSON.parse(plain.body.toString('utf8'))).toEqual({ error: 'unauthorized' });
    expect(plain.body.toString('utf8')).not.toContain(server.token);
    expect(plain.headers['set-cookie']).toBeUndefined();
    expect(plain.headers.vary).toBe('Origin');
    assertNoCors(plain.headers);
    const badCookie = await postBootstrap(server, { origin: trustedOrigin, body: '{}', cookie: `${cookieName}=${'x'.repeat(43)}` });
    expect(badCookie.status).toBe(401);
    expect(badCookie.body.toString('utf8')).not.toContain(server.token);
    expect(badCookie.headers['set-cookie']).toBeUndefined();

    // 有效 ticket 仍可给显式非 loopback 源换 token + cookie（兼容旧信任配置）
    const withTicket = await postBootstrap(server, { origin: trustedOrigin, body: JSON.stringify({ ticket: server.launchTicket }) });
    expect(withTicket.status).toBe(200);
    expect(JSON.parse(withTicket.body.toString('utf8'))).toEqual({ v: 2, token: server.token });
    const cookie = assertCookieShape(withTicket.headers['set-cookie'], server.port);
    // 合法 cookie 刷新仍成功、同 token、不重签
    const refresh = await postBootstrap(server, { origin: trustedOrigin, body: '{}', cookie: `${cookieName}=${cookie}` });
    expect(refresh.status).toBe(200);
    expect(JSON.parse(refresh.body.toString('utf8'))).toEqual({ v: 2, token: server.token });
    expect(refresh.headers['set-cookie']).toBeUndefined();
    // 规范 loopback 源（服务实际只绑 127.0.0.1 的 origin）无票无 cookie 仍可免票
    const canonical = await postBootstrap(server, { origin: server.origin, body: '{}' });
    expect(canonical.status).toBe(200);
    expect(JSON.parse(canonical.body.toString('utf8'))).toEqual({ v: 2, token: server.token });
    expect(assertCookieShape(canonical.headers['set-cookie'], server.port)).toBe(cookie);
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

  it('可选旧 ticket bootstrap 换到的 token 走真实 WS v2 完整 1v1；Origin/Host 防护沿用；token 不出现在任何服务端出站帧', async () => {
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

  it('phase47：同源无票无 cookie POST {} 免票得 token 与独立 cookie；cookie 刷新同 token；该 token 走真实 /ws v2 完整 1v1，token/cookie secret 不出现在任何出站帧或日志', async () => {
    const clock = new FakeClock();
    const logs: string[] = [];
    const server = await startServer({ staticRoot: fixtureRoot, clock, scheduler: clock, logError: (message) => logs.push(message) });
    const cookieName = bootstrapCookieName(server.port);
    const plain = await postBootstrap(server, { body: '{}' });
    expect(plain.status).toBe(200);
    expect(JSON.parse(plain.body.toString('utf8'))).toEqual({ v: 2, token: server.token });
    const cookieValue = assertCookieShape(plain.headers['set-cookie'], server.port);
    expect(cookieValue).not.toBe(server.token);

    // 已有 cookie 刷新：同 token、不重签、无需任何 ticket
    const refreshed = await postBootstrap(server, { body: '{}', cookie: `${cookieName}=${cookieValue}` });
    expect(refreshed.status).toBe(200);
    expect(refreshed.headers['set-cookie']).toBeUndefined();
    const token = (JSON.parse(refreshed.body.toString('utf8')) as { token: string }).token;
    expect(token).toBe(server.token);

    // WebSocket 握手仍必须有效 token：无 token / 错 token 被拒（与 bootstrap 是否免票无关）
    for (const badToken of ['', 'wrong-token']) {
      const bad = await openWs(`ws://127.0.0.1:${server.port}/ws`, { headers: { Origin: server.origin } });
      bad.transport.send({ t: 'hello', client: { kind: 'web', version: '0.2.0' }, token: badToken });
      expect(await bad.transport.waitFor((f) => f.t === 'error')).toMatchObject({ code: 'UNAUTHENTICATED' });
      expect(await bad.transport.waitClosed()).toMatchObject({ code: 1008 });
      bad.ws.terminate();
      await waitUntil(() => server.host.connectionCount === 0);
    }
    // 错 Origin 升级仍 403（不得因免票而放宽 WS）
    await new Promise<void>((resolvePromise, reject) => {
      const ws = new NodeWs(`ws://127.0.0.1:${server.port}/ws`, { headers: { Origin: `http://127.0.0.1:${server.port + 1}` } });
      ws.on('open', () => {
        ws.terminate();
        reject(new Error('wrong-origin ws upgraded'));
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
    transport.send({ t: 'hello', client: { kind: 'web', version: '0.2.0' }, token });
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
      expect(raw).not.toContain(cookieValue);
      expect(parseServerMessage(JSON.parse(raw)).ok).toBe(true);
    }
    ws.close();
    await transport.waitClosed();
    await waitUntil(() => server.host.connectionCount === 0);
    expect(clock.activeTimerCount).toBe(0);
    expect(logs.join('\n')).not.toContain(server.token);
    expect(logs.join('\n')).not.toContain(server.launchTicket);
    expect(logs.join('\n')).not.toContain(cookieValue);
  }, 15000);
});
