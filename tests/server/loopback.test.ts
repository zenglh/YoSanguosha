import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { connect as netConnect } from 'node:net';
import { join, resolve } from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket as NodeWs } from 'ws';
import type { ClientOptions } from 'ws';
import { parseServerMessage } from '../../src/protocol';
import { startLoopbackServer } from '../../src/server/transport/ws-adapter';
import type { LoopbackServer, LoopbackServerOptions } from '../../src/server/transport/ws-adapter';
import { FakeClock } from './support/fake-clock';
import { ProtocolBot } from './support/protocol-bot';
import { attachGlobalWs, attachNodeWs } from './support/ws-transport';
import type { SocketTransport } from './support/ws-transport';

interface RawResponse {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: Buffer;
}

function rawHttp(port: number, method: string, path: string, headers: Record<string, string | undefined> = {}): Promise<RawResponse> {
  return new Promise((resolvePromise, reject) => {
    const socket = netConnect({ host: '127.0.0.1', port }, () => {
      const lines = [`${method} ${path} HTTP/1.1`, 'Connection: close'];
      const merged: [string, string | undefined][] = [];
      if (!('Host' in headers)) merged.push(['Host', `127.0.0.1:${port}`]);
      for (const [key, value] of Object.entries(headers)) merged.push([key, value]);
      if (method === 'POST' || method === 'PUT') merged.push(['Content-Length', '0']);
      for (const [key, value] of merged) if (value !== undefined) lines.push(`${key}: ${value}`);
      lines.push('', '');
      socket.write(lines.join('\r\n'));
    });
    const chunks: Buffer[] = [];
    socket.on('data', (chunk: Buffer) => chunks.push(chunk));
    socket.on('end', () => {
      const all = Buffer.concat(chunks);
      const sep = all.indexOf(Buffer.from('\r\n\r\n'));
      if (sep < 0) {
        reject(new Error('bad http response'));
        return;
      }
      const head = all.subarray(0, sep).toString('latin1').split('\r\n');
      const match = /^HTTP\/1\.1 (\d{3})/.exec(head[0] ?? '');
      if (!match) {
        reject(new Error(`bad status line: ${head[0]}`));
        return;
      }
      const parsed: Record<string, string> = {};
      for (const line of head.slice(1)) {
        const idx = line.indexOf(':');
        if (idx > 0) parsed[line.slice(0, idx).trim().toLowerCase()] = line.slice(idx + 1).trim();
      }
      resolvePromise({ status: Number(match[1]), headers: parsed, body: all.subarray(sep + 4) });
    });
    socket.on('error', reject);
    socket.setTimeout(5000, () => {
      socket.destroy();
      reject(new Error('raw http timeout'));
    });
  });
}

async function openNodeWs(url: string, options: ClientOptions = {}): Promise<{ ws: NodeWs; transport: SocketTransport }> {
  const ws = new NodeWs(url, options);
  const transport = attachNodeWs(ws);
  await new Promise<void>((resolvePromise, reject) => {
    ws.once('open', () => resolvePromise());
    ws.once('error', (error) => reject(error));
  });
  return { ws, transport };
}

function wsRejectMessage(url: string, options: ClientOptions = {}): Promise<string> {
  return new Promise((resolvePromise, reject) => {
    const ws = new NodeWs(url, options);
    ws.on('open', () => {
      ws.terminate();
      reject(new Error('expected ws upgrade rejection but connection opened'));
    });
    ws.on('error', (error) => resolvePromise(error instanceof Error ? error.message : String(error)));
    ws.on('unexpected-response', (req, res) => {
      res.resume();
      req.destroy();
      ws.terminate();
      resolvePromise(String(res.statusCode));
    });
  });
}

async function waitUntil(condition: () => boolean, timeoutMs = 3000): Promise<void> {
  const started = Date.now();
  while (!condition()) {
    if (Date.now() - started > timeoutMs) throw new Error('waitUntil timed out');
    await new Promise<void>((resolvePromise) => setTimeout(resolvePromise, 5));
  }
}

let fixtureRoot = '';
let outsideDir = '';
const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01, 0x02, 0xff]);

beforeAll(() => {
  const base = resolve(process.cwd(), 'tmp', 'phase45-backend');
  mkdirSync(base, { recursive: true });
  fixtureRoot = mkdtempSync(join(base, 'static-'));
  outsideDir = mkdtempSync(join(base, 'outside-'));
  mkdirSync(join(fixtureRoot, 'assets'));
  writeFileSync(join(fixtureRoot, 'index.html'), '<!doctype html><html><body><div id="fixture">static-fixture-index</div></body></html>');
  writeFileSync(join(fixtureRoot, 'assets', 'app.js'), 'console.log("fixture-asset-js");\n');
  writeFileSync(join(fixtureRoot, 'assets', 'style.css'), 'body { color: #123456; }\n');
  writeFileSync(join(fixtureRoot, 'assets', 'data.json'), '{"fixture":true}\n');
  writeFileSync(join(fixtureRoot, 'assets', 'unknown.xyz'), 'RAWXYZBYTES');
  writeFileSync(join(fixtureRoot, 'assets', 'logo.png'), pngBytes);
  writeFileSync(join(fixtureRoot, '.secret'), 'TOP_SECRET_ROOT');
  writeFileSync(join(fixtureRoot, 'assets', '.hidden'), 'HIDDEN_ASSET');
  writeFileSync(join(outsideDir, 'outside.txt'), 'OUTSIDE_SECRET_CONTENT');
  // Windows 下目录 junction（重解析点，不需管理员权限）：assets/escape → root 之外
  symlinkSync(outsideDir, join(fixtureRoot, 'assets', 'escape'), 'junction');
});

const activeServers: LoopbackServer[] = [];
async function startServer(options: LoopbackServerOptions = {}): Promise<LoopbackServer> {
  const server = await startLoopbackServer(options);
  activeServers.push(server);
  return server;
}

afterEach(async () => {
  for (const server of activeServers.splice(0)) {
    await server.close();
  }
});

function wsUrl(server: LoopbackServer, path = '/ws'): string {
  return `ws://127.0.0.1:${server.port}${path}`;
}

function helloFrame(token: string): Record<string, unknown> {
  return { t: 'hello', client: { kind: 'test', version: '0.1.0' }, token };
}

interface GlobalSocketLike {
  addEventListener(type: string, listener: (event: { data?: unknown; code?: number; reason?: string }) => void): void;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  readyState: number;
}

describe('startLoopbackServer：loopback 绑定、令牌与健康检查', () => {
  it('只绑 127.0.0.1、默认端口 0 动态分配、返回规范 origin 与 256-bit 随机令牌（≥43 base64url）', async () => {
    const a = await startServer({ staticRoot: fixtureRoot, clock: new FakeClock() });
    const b = await startServer({ staticRoot: fixtureRoot, clock: new FakeClock() });
    expect(a.port).toBeGreaterThan(0);
    expect(b.port).toBeGreaterThan(0);
    expect(a.port).not.toBe(b.port);
    expect(a.origin).toBe(`http://127.0.0.1:${a.port}`);
    expect(a.token).toMatch(/^[A-Za-z0-9_-]{43,}$/);
    expect(a.token.length).toBeGreaterThanOrEqual(43);
    expect(a.token).not.toBe(b.token);
    expect(a.staticRoot).toBe(fixtureRoot);
    const health = await rawHttp(a.port, 'GET', '/healthz');
    expect(health.status).toBe(200);
    expect(health.headers['content-type']).toContain('application/json');
    expect(health.headers['cache-control']).toBe('no-store');
    expect(health.headers['access-control-allow-origin']).toBeUndefined();
    expect(JSON.parse(health.body.toString('utf8'))).toMatchObject({ status: 'ok', protocol: 3 });
    expect(health.body.toString('utf8')).not.toContain(a.token);
  });

  it('HTTP：伪造/缺失 Host 被拒（DNS rebinding 防护）；健康只读 GET/HEAD；/ws 非升级请求非 200', async () => {
    const server = await startServer({ staticRoot: fixtureRoot, clock: new FakeClock() });
    for (const headers of [{ Host: 'evil.example' }, { Host: `127.0.0.1:${server.port}.evil.example` }, { Host: `localhost:${server.port}` }]) {
      const res = await rawHttp(server.port, 'GET', '/healthz', headers);
      expect(res.status, JSON.stringify(headers)).toBe(403);
      expect(res.headers['access-control-allow-origin']).toBeUndefined();
    }
    // 完全缺失 Host：Node HTTP 解析器在进入处理器前即回 400（同样拒绝）
    const noHost = await rawHttp(server.port, 'GET', '/healthz', { Host: undefined });
    expect([400, 403]).toContain(noHost.status);
    expect(noHost.body.toString('utf8')).not.toContain('ok');
    const head = await rawHttp(server.port, 'HEAD', '/healthz');
    expect(head.status).toBe(200);
    expect(head.body.length).toBe(0);
    expect((await rawHttp(server.port, 'POST', '/healthz')).status).toBe(405);
    const wsPlain = await rawHttp(server.port, 'GET', '/ws');
    expect(wsPlain.status).not.toBe(200);
    expect(wsPlain.status).toBe(426);
    expect(wsPlain.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('allowedOrigins 只接受精确项且禁止通配符；规范 origin 始终允许', async () => {
    await expect(startLoopbackServer({ allowedOrigins: ['*'] })).rejects.toThrow(/wildcard/);
    const server = await startServer({ allowedOrigins: ['http://trusted.example:5173'], clock: new FakeClock() });
    const ok = await openNodeWs(wsUrl(server), { headers: { Origin: 'http://trusted.example:5173' } });
    ok.transport.send(helloFrame(server.token));
    expect((await ok.transport.waitFor((f) => f.t === 'hello')).t).toBe('hello');
    ok.ws.close();
    const canonical = await openNodeWs(wsUrl(server), { headers: { Origin: server.origin } });
    canonical.transport.send(helloFrame(server.token));
    expect((await canonical.transport.waitFor((f) => f.t === 'hello')).t).toBe('hello');
    canonical.ws.close();
    expect(await wsRejectMessage(wsUrl(server), { headers: { Origin: 'http://trusted.example:5173.evil.example' } })).toContain('403');
  });
});

describe('HTTP 只读静态托管（测试夹具）：MIME/缓存/可达与路径穿越/符号链接越界拒绝', () => {
  it('GET/HEAD /、/assets/**：MIME 白名单、index no-store、资产 immutable、未知类型不按脚本执行、无 CORS 星号', async () => {
    const server = await startServer({ staticRoot: fixtureRoot, clock: new FakeClock() });
    const index = await rawHttp(server.port, 'GET', '/');
    expect(index.status).toBe(200);
    expect(index.headers['content-type']).toBe('text/html; charset=utf-8');
    expect(index.headers['cache-control']).toBe('no-store');
    expect(index.headers['x-content-type-options']).toBe('nosniff');
    expect(index.headers['access-control-allow-origin']).toBeUndefined();
    expect(index.body.toString('utf8')).toContain('static-fixture-index');
    expect(index.body.toString('utf8')).not.toContain(server.token);

    const headIndex = await rawHttp(server.port, 'HEAD', '/');
    expect(headIndex.status).toBe(200);
    expect(headIndex.body.length).toBe(0);
    expect(Number(headIndex.headers['content-length'])).toBe(index.body.length);
    expect(headIndex.headers['content-type']).toBe('text/html; charset=utf-8');

    const explicitIndex = await rawHttp(server.port, 'GET', '/index.html');
    expect(explicitIndex.status).toBe(200);
    expect(explicitIndex.headers['cache-control']).toBe('no-store');

    const js = await rawHttp(server.port, 'GET', '/assets/app.js');
    expect(js.status).toBe(200);
    expect(js.headers['content-type']).toBe('text/javascript; charset=utf-8');
    expect(js.headers['cache-control']).toContain('immutable');
    expect(js.body.toString('utf8')).toContain('fixture-asset-js');
    const headJs = await rawHttp(server.port, 'HEAD', '/assets/app.js');
    expect(headJs.status).toBe(200);
    expect(headJs.body.length).toBe(0);
    expect(Number(headJs.headers['content-length'])).toBe(js.body.length);

    const css = await rawHttp(server.port, 'GET', '/assets/style.css');
    expect(css.headers['content-type']).toBe('text/css; charset=utf-8');
    const json = await rawHttp(server.port, 'GET', '/assets/data.json');
    expect(json.headers['content-type']).toBe('application/json; charset=utf-8');
    expect(JSON.parse(json.body.toString('utf8'))).toEqual({ fixture: true });
    const png = await rawHttp(server.port, 'GET', '/assets/logo.png');
    expect(png.headers['content-type']).toBe('image/png');
    expect(png.body.equals(pngBytes)).toBe(true);
    const unknown = await rawHttp(server.port, 'GET', '/assets/unknown.xyz');
    expect(unknown.status).toBe(200);
    expect(unknown.headers['content-type']).toBe('application/octet-stream');
    expect(unknown.headers['x-content-type-options']).toBe('nosniff');
    expect(unknown.body.toString('utf8')).toBe('RAWXYZBYTES');
    expect(unknown.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('路径穿越/编码/反斜杠/NUL/绝对盘符/隐藏文件/目录/符号链接越界全部拒绝，不回显绝对路径', async () => {
    const server = await startServer({ staticRoot: fixtureRoot, clock: new FakeClock() });
    const cases: [string, number[]][] = [
      ['/../package.json', [400]],
      ['/%2e%2e/%2e%2e/package.json', [400]],
      ['/assets/%2e%2e/%2e%2e/package.json', [400]],
      ['/assets/..%2f..%2fpackage.json', [400]],
      ['/assets/..%5c..%5cpackage.json', [400]],
      ['/assets/..\\..\\package.json', [400]],
      ['/assets/%00.txt', [400]],
      ['/assets/app.js%00.png', [400]],
      ['/C:/Windows/win.ini', [400]],
      ['/assets/C:%5cWindows%5cwin.ini', [400]],
      ['//etc/passwd', [400]],
      ['/assets/./app.js', [400]],
      ['/%2fetc%2fpasswd', [400]],
      ['/%252e%252e/%252e%252e/package.json', [400, 403, 404]],
      ['/assets/escape/outside.txt', [403]],
      ['/assets', [404]],
      ['/assets/', [400, 404]],
      ['/.secret', [403]],
      ['/assets/.hidden', [403]],
      ['/secret.txt', [404]],
      ['/package.json', [404]],
      ['/assets/missing.js', [404]],
    ];
    for (const [path, allowed] of cases) {
      const res = await rawHttp(server.port, 'GET', path);
      expect(allowed, `${path} → ${res.status}`).toContain(res.status);
      const text = res.body.toString('utf8');
      expect(text, path).not.toContain('OUTSIDE_SECRET');
      expect(text, path).not.toContain('sanguosha-web');
      expect(text, path).not.toContain(fixtureRoot);
      expect(text, path).not.toContain('TOP_SECRET_ROOT');
      expect(text, path).not.toContain('HIDDEN_ASSET');
      expect(res.headers['access-control-allow-origin']).toBeUndefined();
    }
    for (const method of ['POST', 'PUT', 'DELETE']) {
      for (const path of ['/', '/assets/app.js', '/healthz']) {
        const res = await rawHttp(server.port, method, path);
        expect(res.status, `${method} ${path}`).toBe(405);
        expect(res.headers['allow']).toBe('GET, HEAD');
        expect(res.headers['access-control-allow-origin']).toBeUndefined();
      }
    }
    expect((await rawHttp(server.port, 'GET', '/assets/app.js', { Host: 'evil.example' })).status).toBe(403);
  });
});

describe('真实 loopback WebSocket：令牌/Origin/Host/帧限制/完整对局/回收', () => {
  async function wsGame(transport: SocketTransport, server: LoopbackServer, setup: Record<string, unknown>, preferGeneral?: string) {
    const bot = new ProtocolBot(transport, preferGeneral ? { preferGeneral } : {});
    const game = bot.run();
    transport.send(helloFrame(server.token));
    transport.send({ t: 'start', setup });
    const result = await game;
    return { result, bot };
  }

  it('ws 客户端带规范 Origin + token：真实 /ws 打完完整 1v1（协议帧合法、错误为空、token 不外发）', async () => {
    const clock = new FakeClock();
    const server = await startServer({ staticRoot: fixtureRoot, clock, scheduler: clock });
    const { ws, transport } = await openNodeWs(wsUrl(server), { headers: { Origin: server.origin } });
    const { result, bot } = await wsGame(transport, server, { mode: '1v1', timer: 30, seed: 42 });
    expect(result.outcome.revealedRoles).toHaveLength(2);
    expect(result.outcome.revealedRoles.map((r) => r.role).sort()).toEqual(['lord', 'rebel']);
    expect(bot.errors).toEqual([]);
    expect(bot.mistakes).toEqual([]);
    expect(bot.promptKinds.length).toBeGreaterThan(0);
    expect(bot.logs.length).toBeGreaterThan(10);
    for (const raw of transport.raw) {
      expect(raw).not.toContain(server.token);
      expect(parseServerMessage(JSON.parse(raw)).ok).toBe(true);
    }
    expect(transport.frames.filter((f) => f.t === 'hello')[0]).toMatchObject({ protocol: 3, resumable: false });
    ws.close();
    await transport.waitClosed();
    await waitUntil(() => server.host.connectionCount === 0);
    expect(clock.activeTimerCount).toBe(0);
  }, 15000);

  it('Node 24 全局 WebSocket（无 Origin 原生客户端）仍需正确令牌，并完整打完同一 1v1', async () => {
    const clock = new FakeClock();
    const server = await startServer({ clock, scheduler: clock });
    const GlobalWS = (globalThis as unknown as { WebSocket?: new (url: string) => GlobalSocketLike }).WebSocket;
    expect(typeof GlobalWS).toBe('function');
    const socket = new GlobalWS!(wsUrl(server));
    await new Promise<void>((resolvePromise, reject) => {
      socket.addEventListener('open', () => resolvePromise());
      socket.addEventListener('error', () => reject(new Error('global WebSocket failed to open')));
    });
    const transport = attachGlobalWs(socket);
    const { result } = await wsGame(transport, server, { mode: '1v1', timer: 30, seed: 42 });
    expect(result.outcome.revealedRoles).toHaveLength(2);
    expect(result.outcome.revealedRoles.map((r) => r.role).sort()).toEqual(['lord', 'rebel']);
    expect(transport.raw.length).toBeGreaterThan(5);
    for (const raw of transport.raw) expect(raw).not.toContain(server.token);
    socket.close();
    await transport.waitClosed();
    await waitUntil(() => server.host.connectionCount === 0);
  }, 15000);

  it('错/缺 token、hello 前控制帧：error UNAUTHENTICATED 后 1008 关闭；无 Origin 错 token 同样拒绝', async () => {
    const server = await startServer({ clock: new FakeClock() });
    const wrong = await openNodeWs(wsUrl(server), { headers: { Origin: server.origin } });
    wrong.transport.send({ ...helloFrame('WRONG'.repeat(8)), client: { kind: 'test', version: '1' } });
    expect(await wrong.transport.waitFor((f) => f.t === 'error')).toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(await wrong.transport.waitClosed()).toEqual({ code: 1008, reason: 'unauthenticated' });
    expect(wrong.transport.frames.some((f) => f.t === 'hello' || f.t === 'started')).toBe(false);
    expect(wrong.transport.raw.join('')).not.toContain(server.token);

    const missing = await openNodeWs(wsUrl(server), { headers: { Origin: server.origin } });
    missing.transport.send({ t: 'hello', client: { kind: 'test', version: '1' } });
    expect(await missing.transport.waitFor((f) => f.t === 'error')).toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(await missing.transport.waitClosed()).toEqual({ code: 1008, reason: 'unauthenticated' });

    const noOriginWrong = await openNodeWs(wsUrl(server));
    noOriginWrong.transport.send(helloFrame('bad'));
    expect(await noOriginWrong.transport.waitFor((f) => f.t === 'error')).toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(await noOriginWrong.transport.waitClosed()).toEqual({ code: 1008, reason: 'unauthenticated' });

    const early = await openNodeWs(wsUrl(server), { headers: { Origin: server.origin } });
    early.transport.send({ t: 'start', setup: { mode: '1v1', timer: 30, seed: 1 } });
    expect(await early.transport.waitFor((f) => f.t === 'error')).toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(await early.transport.waitClosed()).toEqual({ code: 1008, reason: 'unauthenticated' });

    const native = await openNodeWs(wsUrl(server));
    native.transport.send(helloFrame(server.token));
    expect((await native.transport.waitFor((f) => f.t === 'hello')).t).toBe('hello');
    native.ws.close();
    await native.transport.waitClosed();
    await waitUntil(() => server.host.connectionCount === 0);
  }, 15000);

  it('错误 Origin（含相似前缀伪造）错 Host、错路径：升级前 HTTP 403/404，不建立 WS、不生成会话', async () => {
    const server = await startServer({ clock: new FakeClock() });
    expect(await wsRejectMessage(wsUrl(server), { headers: { Origin: 'http://evil.example' } })).toContain('403');
    expect(await wsRejectMessage(wsUrl(server), { headers: { Origin: `${server.origin}.evil.example` } })).toContain('403');
    expect(await wsRejectMessage(wsUrl(server), { headers: { Origin: `http://127.0.0.1:${server.port + 1}` } })).toContain('403');
    expect(await wsRejectMessage(wsUrl(server), { headers: { Host: 'evil.example', Origin: server.origin } })).toContain('403');
    expect(await wsRejectMessage(wsUrl(server, '/not-ws'), { headers: { Origin: server.origin } })).toContain('404');
    expect(await wsRejectMessage(wsUrl(server, '/ws?x=1'), { headers: { Origin: server.origin } })).toContain('404');
    expect(server.host.connectionCount).toBe(0);
    expect(server.host.authenticatedCount).toBe(0);
  }, 15000);

  it('首包 hello 超时（fake clock 推进 5000ms）：error UNAUTHENTICATED + 1008 关闭、连接槽释放', async () => {
    const clock = new FakeClock();
    const server = await startServer({ clock, scheduler: clock, helloTimeoutMs: 5000 });
    const opened = await openNodeWs(wsUrl(server), { headers: { Origin: server.origin } });
    expect(server.host.connectionCount).toBe(1);
    clock.advance(4999);
    await new Promise<void>((resolvePromise) => setTimeout(resolvePromise, 20));
    expect(opened.transport.closed).toBeNull();
    clock.advance(1);
    expect(await opened.transport.waitFor((f) => f.t === 'error')).toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(await opened.transport.waitClosed()).toEqual({ code: 1008, reason: 'hello-timeout' });
    await waitUntil(() => server.host.connectionCount === 0);
    expect(clock.activeTimerCount).toBe(0);
  }, 15000);

  it('超过 64KiB 文本帧 → 1009 关闭；二进制帧 → error INVALID_MESSAGE + 1003 关闭；进程与合法连接不受影响', async () => {
    const clock = new FakeClock();
    const server = await startServer({ clock, scheduler: clock });
    const huge = await openNodeWs(wsUrl(server), { headers: { Origin: server.origin } });
    huge.transport.send(helloFrame(server.token));
    await huge.transport.waitFor((f) => f.t === 'hello');
    huge.ws.send('x'.repeat(70000));
    const hugeClosed = await huge.transport.waitClosed();
    expect(hugeClosed.code).toBe(1009);
    await waitUntil(() => server.host.authenticatedCount === 0);

    const binary = await openNodeWs(wsUrl(server), { headers: { Origin: server.origin } });
    binary.transport.send(helloFrame(server.token));
    await binary.transport.waitFor((f) => f.t === 'hello');
    binary.ws.send(Buffer.from([1, 2, 3]) as unknown as string);
    expect(await binary.transport.waitFor((f) => f.t === 'error')).toMatchObject({ code: 'INVALID_MESSAGE' });
    expect(await binary.transport.waitClosed()).toEqual({ code: 1003, reason: 'binary-frame' });

    const good = await openNodeWs(wsUrl(server), { headers: { Origin: server.origin } });
    const { result } = await wsGame(good.transport, server, { mode: '1v1', timer: 30, seed: 42 });
    expect(result.outcome.revealedRoles).toHaveLength(2);
    good.ws.close();
    await good.transport.waitClosed();
    await waitUntil(() => server.host.connectionCount === 0);
    expect(clock.activeTimerCount).toBe(0);
  }, 20000);

  it('坏 JSON / 错版本 / 未知类型 / 非法 setup 与非法答案帧：按码拒绝；合法连接同时在线的局继续打完', async () => {
    const clock = new FakeClock();
    const server = await startServer({ clock, scheduler: clock });
    const valid = await openNodeWs(wsUrl(server), { headers: { Origin: server.origin } });
    const game = wsGame(valid.transport, server, { mode: '1v1', timer: 30, seed: 42 });

    const badJson = await openNodeWs(wsUrl(server), { headers: { Origin: server.origin } });
    badJson.transport.send(helloFrame(server.token));
    await badJson.transport.waitFor((f) => f.t === 'hello');
    badJson.ws.send('{oops');
    expect(await badJson.transport.waitFor((f) => f.t === 'error')).toMatchObject({ code: 'INVALID_MESSAGE' });
    expect(await badJson.transport.waitClosed()).toEqual({ code: 1008, reason: 'invalid_message' });

    const v1 = await openNodeWs(wsUrl(server), { headers: { Origin: server.origin } });
    v1.ws.send(JSON.stringify({ v: 1, t: 'hello', client: { kind: 'test', version: '1' }, token: server.token }));
    expect(await v1.transport.waitFor((f) => f.t === 'error')).toMatchObject({ code: 'UNSUPPORTED_VERSION' });
    expect(await v1.transport.waitClosed()).toEqual({ code: 1008, reason: 'unsupported_version' });

    const unknown = await openNodeWs(wsUrl(server), { headers: { Origin: server.origin } });
    unknown.transport.send(helloFrame(server.token));
    await unknown.transport.waitFor((f) => f.t === 'hello');
    unknown.transport.send({ t: 'snapshot' });
    expect(await unknown.transport.waitFor((f) => f.t === 'error')).toMatchObject({ code: 'INVALID_MESSAGE' });
    expect(await unknown.transport.waitClosed()).toEqual({ code: 1008, reason: 'invalid_message' });

    const extra = await openNodeWs(wsUrl(server), { headers: { Origin: server.origin } });
    extra.transport.send(helloFrame(server.token));
    await extra.transport.waitFor((f) => f.t === 'hello');
    extra.transport.send({ t: 'start', setup: { mode: '1v1', timer: 30, seed: 42, extra: 1 } });
    expect(await extra.transport.waitFor((f) => f.t === 'error')).toMatchObject({ code: 'INVALID_SETUP', ref: { command: 'start' } });
    expect(extra.transport.closed).toBeNull();
    extra.transport.send({ t: 'answer', requestId: 'p1', answer: { kind: 'card', optionId: 'c0', card: { id: 1 } } });
    expect(await extra.transport.waitFor((f) => f.t === 'error' && f.code === 'INVALID_ANSWER')).toMatchObject({ ref: { command: 'answer', requestId: 'p1' } });
    expect(extra.transport.closed).toBeNull();
    extra.ws.close();

    const { result, bot } = await game;
    expect(result.outcome.revealedRoles).toHaveLength(2);
    expect(bot.errors).toEqual([]);
    valid.ws.close();
    await valid.transport.waitClosed();
    await waitUntil(() => server.host.connectionCount === 0);
    expect(clock.activeTimerCount).toBe(0);
  }, 20000);

  it('真实 WS 会话上限（注入 maxSessions=1）：第二个 hello → SESSION_LIMIT 关闭；第一个仍可开局', async () => {
    const clock = new FakeClock();
    const server = await startServer({ clock, scheduler: clock, maxSessions: 1 });
    const first = await openNodeWs(wsUrl(server), { headers: { Origin: server.origin } });
    first.transport.send(helloFrame(server.token));
    await first.transport.waitFor((f) => f.t === 'hello');
    const second = await openNodeWs(wsUrl(server), { headers: { Origin: server.origin } });
    second.transport.send(helloFrame(server.token));
    expect(await second.transport.waitFor((f) => f.t === 'error')).toMatchObject({ code: 'SESSION_LIMIT' });
    expect(await second.transport.waitClosed()).toEqual({ code: 1008, reason: 'session_limit' });
    expect(second.transport.frames.some((f) => f.t === 'hello')).toBe(false);
    first.transport.send({ t: 'start', setup: { mode: '1v1', timer: 'unlimited', seed: 42 } });
    expect((await first.transport.waitFor((f) => f.t === 'started')).t).toBe('started');
    first.ws.close();
    await first.transport.waitClosed();
    await waitUntil(() => server.host.connectionCount === 0);
  }, 15000);

  it('客户端物理断开（terminate）清理会话/timer；第二个连接随后可正常开局', async () => {
    const clock = new FakeClock();
    const server = await startServer({ clock, scheduler: clock });
    const { ws, transport } = await openNodeWs(wsUrl(server), { headers: { Origin: server.origin } });
    transport.send(helloFrame(server.token));
    expect((await transport.waitFor((f) => f.t === 'hello')).t).toBe('hello');
    transport.send({ t: 'start', setup: { mode: '1v1', timer: 30, seed: 42 } });
    const started = await transport.waitFor((f) => f.t === 'started');
    const identity = await transport.waitFor((f) => f.t === 'identity');
    expect(identity.seq).toBe(Number(started.seq) + 1);
    transport.ack(Number(identity.seq));
    const prompt = await transport.waitFor((f) => f.t === 'prompt');
    expect(prompt.seq).toBe(Number(identity.seq) + 1);
    expect(prompt.timer).toEqual({ mode: 'finite', timeoutMs: 30000 });
    expect(clock.activeTimerCount).toBe(1);
    ws.terminate();
    await waitUntil(() => server.host.connectionCount === 0);
    expect(clock.activeTimerCount).toBe(0);
    clock.advance(100000);
    expect(transport.frames.filter((f) => f.t === 'promptClosed')).toHaveLength(0);

    const second = await openNodeWs(wsUrl(server), { headers: { Origin: server.origin } });
    second.transport.send(helloFrame(server.token));
    await second.transport.waitFor((f) => f.t === 'hello');
    second.transport.send({ t: 'start', setup: { mode: '1v1', timer: 30, seed: 42 } });
    expect(await second.transport.waitFor((f) => f.t === 'started')).toMatchObject({ seq: 1, viewerSeat: 0 });
    second.ws.close();
    await second.transport.waitClosed();
    await waitUntil(() => server.host.connectionCount === 0);
    expect(clock.activeTimerCount).toBe(0);
  }, 15000);

  it('server.close()：活动有限 timer / unlimited 局 / 未 hello 连接全部关闭回收；幂等且端口释放', async () => {
    const clock = new FakeClock();
    const server = await startServer({ staticRoot: fixtureRoot, clock, scheduler: clock });
    const finite = await openNodeWs(wsUrl(server), { headers: { Origin: server.origin } });
    finite.transport.send(helloFrame(server.token));
    await finite.transport.waitFor((f) => f.t === 'hello');
    finite.transport.send({ t: 'start', setup: { mode: '1v1', timer: 30, seed: 42 } });
    await finite.transport.waitFor((f) => f.t === 'started');
    const id1 = await finite.transport.waitFor((f) => f.t === 'identity');
    finite.transport.ack(Number(id1.seq));
    await finite.transport.waitFor((f) => f.t === 'prompt');

    const unlimited = await openNodeWs(wsUrl(server), { headers: { Origin: server.origin } });
    unlimited.transport.send(helloFrame(server.token));
    await unlimited.transport.waitFor((f) => f.t === 'hello');
    unlimited.transport.send({ t: 'start', setup: { mode: '1v1', timer: 'unlimited', seed: 43 } });
    await unlimited.transport.waitFor((f) => f.t === 'started');
    const id2 = await unlimited.transport.waitFor((f) => f.t === 'identity');
    unlimited.transport.ack(Number(id2.seq));
    await unlimited.transport.waitFor((f) => f.t === 'prompt');

    const silent = await openNodeWs(wsUrl(server), { headers: { Origin: server.origin } });
    expect(server.host.connectionCount).toBe(3);
    await server.close();
    await expect(finite.transport.waitClosed(2000)).resolves.toBeTruthy();
    await expect(unlimited.transport.waitClosed(2000)).resolves.toBeTruthy();
    await expect(silent.transport.waitClosed(2000)).resolves.toBeTruthy();
    expect(server.host.connectionCount).toBe(0);
    expect(clock.activeTimerCount).toBe(0);
    await expect(rawHttp(server.port, 'GET', '/healthz')).rejects.toThrow();
    await expect(server.close()).resolves.toBeUndefined();
    clock.advance(1_000_000);
    expect(clock.activeTimerCount).toBe(0);
    expect(server.host.connectionCount).toBe(0);
  }, 20000);
});
