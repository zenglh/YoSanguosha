import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { bootstrapCookieName } from '../../src/server/http/bootstrap';
import { defaultOpenBrowser, parseCliArgs, startFromArgv } from '../../src/server/main';
import { cookieValueFromSetCookie, rawHttp } from './support/http-client';

let fixtureRoot = '';
let emptyRoot = '';
let missingRoot = '';
beforeAll(() => {
  const base = resolve(process.cwd(), 'tmp', 'phase47-loopback-access');
  mkdirSync(base, { recursive: true });
  fixtureRoot = mkdtempSync(join(base, 'product-static-'));
  emptyRoot = mkdtempSync(join(base, 'product-empty-'));
  missingRoot = join(base, `product-missing-${Date.now()}`);
  mkdirSync(join(fixtureRoot, 'assets'));
  writeFileSync(join(fixtureRoot, 'index.html'), '<!doctype html><html><body>product-fixture-index</body></html>');
  writeFileSync(join(fixtureRoot, 'assets', 'app.js'), 'console.log("product-asset");\n');
});

interface CliOutput {
  stdout: string[];
  stderr: string[];
  writeStdout: (line: string) => void;
  writeStderr: (line: string) => void;
}

function output(): CliOutput {
  const state: CliOutput = {
    stdout: [],
    stderr: [],
    writeStdout: (line) => state.stdout.push(line),
    writeStderr: (line) => state.stderr.push(line),
  };
  return state;
}

const closers: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of closers.splice(0)) await close();
});

describe('parseCliArgs：产品/测试/开发标志', () => {
  it('默认：port 0、无 static/origin、自动打开（noOpen=false）、非 handshake', () => {
    expect(parseCliArgs([])).toEqual({ port: 0, allowedOrigins: [], noOpen: false, handshake: false });
  });
  it('解析 --port/--static/--origin（可重复）/--no-open/--handshake', () => {
    expect(parseCliArgs(['--port', '4173', '--static', 'tmp/x', '--origin', 'http://127.0.0.1:5173', '--origin', 'http://trusted.example:5173', '--no-open', '--handshake'])).toEqual({
      port: 4173,
      staticRoot: 'tmp/x',
      allowedOrigins: ['http://127.0.0.1:5173', 'http://trusted.example:5173'],
      noOpen: true,
      handshake: true,
    });
  });
  it('pnpm 11 的 `pnpm start -- --no-open --port 0` 会把首项 -- 原样传入：忽略首个分隔符', () => {
    expect(parseCliArgs(['--', '--no-open', '--port', '0'])).toEqual({ port: 0, allowedOrigins: [], noOpen: true, handshake: false });
    expect(() => parseCliArgs(['--no-open', '--'])).toThrow();
  });
  it('非法参数抛可读错误：端口范围/非整数/通配符 origin/未知参数', () => {
    for (const argv of [['--port', '-1'], ['--port', '65536'], ['--port', 'abc'], ['--port'], ['--static'], ['--origin'], ['--origin', '*'], ['--origin', 'http://127.0.0.1:5173*'], ['--bogus']]) {
      expect(() => parseCliArgs(argv), JSON.stringify(argv)).toThrow();
    }
  });
});

describe('startFromArgv：产品静态根、handshake、plain URL 与 opener', () => {
  it('--handshake（仅 dev/测试机器）：stdout 单行 ready JSON（protocol 2/port/origin/token/launchTicket/launchUrl 兼容形状），/healthz 真实可达，stderr 无秘密', async () => {
    const out = output();
    const started = await startFromArgv(['--port', '0', '--no-open', '--handshake', '--static', fixtureRoot], out.writeStdout, out.writeStderr);
    expect(started).not.toBeNull();
    closers.push(started!.close);
    expect(out.stdout).toHaveLength(1);
    expect(out.stderr).toEqual([]);
    const ready = JSON.parse(out.stdout[0]!) as Record<string, unknown>;
    expect(ready).toMatchObject({ type: 'ready', protocol: 2, port: started!.port, origin: started!.origin, token: started!.token, launchTicket: started!.launchTicket, launchUrl: started!.launchUrl });
    expect(ready.launchUrl).toBe(`${started!.origin}/#launch=${started!.launchTicket}`);
    expect(String(ready.launchUrl)).not.toContain(started!.token);
    const health = await rawHttp(started!.port, { path: '/healthz' });
    expect(health.status).toBe(200);
    expect(JSON.parse(health.body.toString('utf8'))).toMatchObject({ status: 'ok', protocol: 2 });
    const index = await rawHttp(started!.port, { path: '/' });
    expect(index.status).toBe(200);
    expect(index.body.toString('utf8')).toContain('product-fixture-index');
    // ready 的 launchUrl 可直接完成同源 bootstrap
    const boot = await rawHttp(started!.port, {
      method: 'POST', path: '/api/bootstrap', headers: { Origin: started!.origin }, body: JSON.stringify({ ticket: ready.launchTicket }),
    });
    expect(boot.status).toBe(200);
    expect(JSON.parse(boot.body.toString('utf8'))).toEqual({ v: 2, token: started!.token });
  });

  it('产品默认模式（defaultStaticRoot + --no-open）：stdout 只有 plain http://127.0.0.1:<port>/（无 #launch/ticket/token）；该 URL 无票 bootstrap 得 token+独立 cookie；旧有效 ticket 仍兼容', async () => {
    const out = output();
    const opened: string[] = [];
    const started = await startFromArgv(['--port', '0', '--no-open'], out.writeStdout, out.writeStderr, {
      defaultStaticRoot: fixtureRoot,
      openBrowser: (url) => { opened.push(url); },
    });
    expect(started).not.toBeNull();
    closers.push(started!.close);
    expect(opened).toEqual([]); // --no-open 不调 opener
    expect(out.stdout).toHaveLength(1);
    expect(out.stderr).toEqual([]);
    const line = out.stdout[0]!;
    expect(line).toBe(`sanguosha: ${started!.origin}/`);
    expect(line).not.toContain('#');
    expect(line).not.toContain('launch');
    expect(line).not.toContain('ticket');
    expect(line).not.toContain(started!.launchTicket);
    expect(line).not.toContain(started!.token);
    expect(out.stderr.join('\n')).not.toContain(started!.token);
    expect(out.stderr.join('\n')).not.toContain(started!.launchTicket);
    // 根静态来自传入的 dist 绝对 realpath
    const index = await rawHttp(started!.port, { path: '/' });
    expect(index.status).toBe(200);
    expect(index.body.toString('utf8')).toContain('product-fixture-index');
    // phase47：普通 URL 的无票同源请求（无 cookie）直接得 token + HttpOnly cookie，不需要任何 fragment
    const boot = await rawHttp(started!.port, { method: 'POST', path: '/api/bootstrap', headers: { Origin: started!.origin }, body: '{}' });
    expect(boot.status).toBe(200);
    expect(boot.headers['cache-control']).toBe('no-store');
    expect(boot.headers.vary).toBe('Origin');
    expect(boot.headers['x-content-type-options']).toBe('nosniff');
    expect(JSON.parse(boot.body.toString('utf8'))).toEqual({ v: 2, token: started!.token });
    const cookie = cookieValueFromSetCookie(boot.headers['set-cookie'], bootstrapCookieName(started!.port))!;
    expect(cookie.length).toBeGreaterThanOrEqual(43);
    expect(cookie).not.toBe(started!.token);
    expect(cookie).not.toBe(started!.launchTicket);
    // 免票请求不消费可选 ticket：旧 #launch 有效票仍可一次性换 token + 签 cookie
    const legacy = await rawHttp(started!.port, { method: 'POST', path: '/api/bootstrap', headers: { Origin: started!.origin }, body: JSON.stringify({ ticket: started!.launchTicket }) });
    expect(legacy.status).toBe(200);
    expect(JSON.parse(legacy.body.toString('utf8'))).toEqual({ v: 2, token: started!.token });
    expect(cookieValueFromSetCookie(legacy.headers['set-cookie'], bootstrapCookieName(started!.port))).toBe(cookie);
    // 重放已消费票仍 401，不因同源免票而放行
    expect((await rawHttp(started!.port, { method: 'POST', path: '/api/bootstrap', headers: { Origin: started!.origin }, body: JSON.stringify({ ticket: started!.launchTicket }) })).status).toBe(401);
  });

  it('默认 ready 后自动调用 opener（注入）：收到 plain URL 且无 token/ticket；失败只 stderr 提示手工打开 plain URL，不输出 token', async () => {
    const okOut = output();
    const opened: string[] = [];
    const started = await startFromArgv(['--port', '0'], okOut.writeStdout, okOut.writeStderr, {
      defaultStaticRoot: fixtureRoot,
      openBrowser: (url) => { opened.push(url); return Promise.resolve(); },
    });
    expect(started).not.toBeNull();
    closers.push(started!.close);
    expect(opened).toEqual([`${started!.origin}/`]);
    expect(opened[0]).not.toContain('#');
    expect(opened[0]).not.toContain(started!.token);
    expect(opened[0]).not.toContain(started!.launchTicket);
    expect(okOut.stdout).toEqual([`sanguosha: ${started!.origin}/`]);
    expect(okOut.stdout.join('\n')).not.toContain(started!.token);
    expect(okOut.stdout.join('\n')).not.toContain(started!.launchTicket);
    expect(okOut.stderr).toEqual([]);

    const failOut = output();
    const failed = await startFromArgv(['--port', '0'], failOut.writeStdout, failOut.writeStderr, {
      defaultStaticRoot: fixtureRoot,
      openBrowser: () => Promise.reject(new Error('no opener')),
    });
    expect(failed).not.toBeNull(); // opener 失败不影响服务运行
    closers.push(failed!.close);
    const stderr = failOut.stderr.join('\n');
    expect(stderr).toContain('could not open system browser');
    expect(stderr).toContain(`open this URL manually: ${failed!.origin}/`);
    expect(stderr).not.toContain(failed!.token);
    expect(stderr).not.toContain(failed!.launchTicket);
    expect(stderr).not.toContain('#launch');
    expect(failOut.stdout).toEqual([`sanguosha: ${failed!.origin}/`]);
    expect(failOut.stdout.join('\n')).not.toContain(failed!.token);
    expect(failOut.stdout.join('\n')).not.toContain(failed!.launchTicket);
    const health = await rawHttp(failed!.port, { path: '/healthz' });
    expect(health.status).toBe(200);
  });

  it('--handshake 即使未给 --no-open 也不调用 opener；defaultOpenBrowser 拒绝含 shell 元字符的 URL', async () => {
    const out = output();
    const opened: string[] = [];
    const started = await startFromArgv(['--port', '0', '--handshake', '--static', fixtureRoot], out.writeStdout, out.writeStderr, {
      openBrowser: (url) => { opened.push(url); },
    });
    expect(started).not.toBeNull();
    closers.push(started!.close);
    expect(opened).toEqual([]);
    await expect(defaultOpenBrowser('linux')('http://127.0.0.1:1/#launch=x" & calc')).rejects.toThrow(/unsupported url/);
  });
});

describe('startFromArgv：缺产物/端口冲突/多实例/显式 dev origin', () => {
  it('缺 dist（不存在、无 index.html、未配置）启动前失败：返回 null、stderr 指明先 pnpm build、不建监听、无 token', async () => {
    for (const runtime of [{ defaultStaticRoot: missingRoot }, { defaultStaticRoot: emptyRoot }, {}]) {
      const out = output();
      const started = await startFromArgv(['--port', '0', '--no-open'], out.writeStdout, out.writeStderr, runtime);
      expect(started).toBeNull();
      expect(out.stdout).toEqual([]);
      expect(out.stderr.join('\n')).toContain('pnpm build');
      expect(out.stderr.join('\n')).not.toMatch(/token/i);
    }
    const badStatic = output();
    expect(await startFromArgv(['--port', '0', '--no-open', '--static', missingRoot], badStatic.writeStdout, badStatic.writeStderr)).toBeNull();
    expect(badStatic.stderr.join('\n')).toContain('static directory not found');
  });

  it('显式端口被占用：可读 EADDRINUSE 错误并返回 null（不静默换端口）；原实例不受影响', async () => {
    const first = output();
    const a = await startFromArgv(['--port', '0', '--no-open', '--handshake', '--static', fixtureRoot], first.writeStdout, first.writeStderr);
    expect(a).not.toBeNull();
    closers.push(a!.close);
    const second = output();
    const b = await startFromArgv(['--port', String(a!.port), '--no-open', '--static', fixtureRoot], second.writeStdout, second.writeStderr);
    expect(b).toBeNull();
    expect(second.stdout).toEqual([]);
    const stderr = second.stderr.join('\n');
    expect(stderr).toContain(`port ${a!.port} is already in use`);
    expect(stderr).not.toContain(a!.token);
    expect(stderr).not.toContain(a!.launchTicket);
    expect((await rawHttp(a!.port, { path: '/healthz' })).status).toBe(200);
  });

  it('两个动态端口实例互不串：origin/token/launchTicket/cookie 名与秘密独立', async () => {
    const outA = output();
    const outB = output();
    const a = await startFromArgv(['--port', '0', '--no-open', '--handshake', '--static', fixtureRoot], outA.writeStdout, outA.writeStderr);
    const b = await startFromArgv(['--port', '0', '--no-open', '--handshake', '--static', fixtureRoot], outB.writeStdout, outB.writeStderr);
    expect(a).not.toBeNull();
    expect(b).not.toBeNull();
    closers.push(a!.close, b!.close);
    expect(a!.port).not.toBe(b!.port);
    expect(a!.origin).not.toBe(b!.origin);
    expect(a!.token).not.toBe(b!.token);
    expect(a!.launchTicket).not.toBe(b!.launchTicket);
    const aCookieName = bootstrapCookieName(a!.port);
    const bCookieName = bootstrapCookieName(b!.port);
    expect(aCookieName).not.toBe(bCookieName);
    // A 的 ticket 不能用于 B
    const cross = await rawHttp(b!.port, { method: 'POST', path: '/api/bootstrap', headers: { Origin: b!.origin }, body: JSON.stringify({ ticket: a!.launchTicket }) });
    expect(cross.status).toBe(401);
    expect(cross.body.toString('utf8')).not.toContain(b!.token);
    expect(cross.headers['set-cookie']).toBeUndefined();
    // 各自用自己 ticket 换 token
    const bootA = await rawHttp(a!.port, { method: 'POST', path: '/api/bootstrap', headers: { Origin: a!.origin }, body: JSON.stringify({ ticket: a!.launchTicket }) });
    const bootB = await rawHttp(b!.port, { method: 'POST', path: '/api/bootstrap', headers: { Origin: b!.origin }, body: JSON.stringify({ ticket: b!.launchTicket }) });
    expect(JSON.parse(bootA.body.toString('utf8'))).toEqual({ v: 2, token: a!.token });
    expect(JSON.parse(bootB.body.toString('utf8'))).toEqual({ v: 2, token: b!.token });
    const cookieA = cookieValueFromSetCookie(bootA.headers['set-cookie'], aCookieName)!;
    const cookieB = cookieValueFromSetCookie(bootB.headers['set-cookie'], bCookieName)!;
    expect(cookieA).not.toBe(cookieB);
    // phase47：B 收到 A 的 cookie 值（名字是 B 的）不算有效 cookie，但同源 loopback 按首次免票重签 B 自己的 cookie，绝不回 A 的 secret
    const crossCookie = await rawHttp(b!.port, { method: 'POST', path: '/api/bootstrap', headers: { Origin: b!.origin, Cookie: `${bCookieName}=${cookieA}` }, body: '{}' });
    expect(crossCookie.status).toBe(200);
    expect(JSON.parse(crossCookie.body.toString('utf8'))).toEqual({ v: 2, token: b!.token });
    expect(cookieValueFromSetCookie(crossCookie.headers['set-cookie'], bCookieName)).toBe(cookieB);
    expect(cookieValueFromSetCookie(crossCookie.headers['set-cookie'], bCookieName)).not.toBe(cookieA);
    // A 的 cookie 名与值访问 B：名字不匹配，B 只发自己的 token/cookie
    const foreignName = await rawHttp(b!.port, { method: 'POST', path: '/api/bootstrap', headers: { Origin: b!.origin, Cookie: `${aCookieName}=${cookieA}` }, body: '{}' });
    expect(foreignName.status).toBe(200);
    expect(JSON.parse(foreignName.body.toString('utf8'))).toEqual({ v: 2, token: b!.token });
    expect(cookieValueFromSetCookie(foreignName.headers['set-cookie'], bCookieName)).toBe(cookieB);
  });

  it('--origin（dev/测试显式页 origin）+ --handshake 无需 dist：精确放行显式 origin，规范 origin 亦可；不托管源码目录', async () => {
    const out = output();
    const devOrigin = 'http://127.0.0.1:5173';
    const started = await startFromArgv(['--port', '0', '--origin', devOrigin, '--handshake'], out.writeStdout, out.writeStderr);
    expect(started).not.toBeNull();
    closers.push(started!.close);
    // 无静态根：'/' 404（不自动托管源码/仓库）
    expect((await rawHttp(started!.port, { path: '/' })).status).toBe(404);
    // phase47：dev 页是精确允许的 loopback http 源，无票无 cookie 也免票得本后端 token + cookie
    const viaDevPlain = await rawHttp(started!.port, { method: 'POST', path: '/api/bootstrap', headers: { Origin: devOrigin }, body: '{}' });
    expect(viaDevPlain.status).toBe(200);
    expect(JSON.parse(viaDevPlain.body.toString('utf8'))).toEqual({ v: 2, token: started!.token });
    expect(cookieValueFromSetCookie(viaDevPlain.headers['set-cookie'], bootstrapCookieName(started!.port))).toBeTruthy();
    const viaDev = await rawHttp(started!.port, { method: 'POST', path: '/api/bootstrap', headers: { Origin: devOrigin }, body: JSON.stringify({ ticket: started!.launchTicket }) });
    expect(viaDev.status).toBe(200);
    expect(JSON.parse(viaDev.body.toString('utf8'))).toEqual({ v: 2, token: started!.token });
    // 一次性已消费；换一个实例验证规范 origin 也允许
    const out2 = output();
    const second = await startFromArgv(['--port', '0', '--origin', devOrigin, '--handshake'], out2.writeStdout, out2.writeStderr);
    expect(second).not.toBeNull();
    closers.push(second!.close);
    const canonical = await rawHttp(second!.port, { method: 'POST', path: '/api/bootstrap', headers: { Origin: second!.origin }, body: JSON.stringify({ ticket: second!.launchTicket }) });
    expect(canonical.status).toBe(200);
    // 未列出的 origin 被拒
    const out3 = output();
    const third = await startFromArgv(['--port', '0', '--origin', devOrigin, '--handshake'], out3.writeStdout, out3.writeStderr);
    expect(third).not.toBeNull();
    closers.push(third!.close);
    const other = await rawHttp(third!.port, { method: 'POST', path: '/api/bootstrap', headers: { Origin: 'http://127.0.0.1:9999' }, body: JSON.stringify({ ticket: third!.launchTicket }) });
    expect(other.status).toBe(403);
    // 未列出的 loopback 源即使无票也不免票被拒（403，不泄 token、不签 cookie、不消费票）
    const otherPlain = await rawHttp(third!.port, { method: 'POST', path: '/api/bootstrap', headers: { Origin: 'http://127.0.0.1:9999' }, body: '{}' });
    expect(otherPlain.status).toBe(403);
    expect(otherPlain.body.toString('utf8')).not.toContain(third!.token);
    expect(otherPlain.headers['set-cookie']).toBeUndefined();
    // 票未被上面的失败消费，合法 dev 源仍可用它一次性换 token
    const stillValid = await rawHttp(third!.port, { method: 'POST', path: '/api/bootstrap', headers: { Origin: devOrigin }, body: JSON.stringify({ ticket: third!.launchTicket }) });
    expect(stillValid.status).toBe(200);
  });
});
