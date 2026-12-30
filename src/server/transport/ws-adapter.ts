import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { handleStaticRequest, resolveStaticRoot } from '../http/static';
import type { StaticRoot } from '../http/static';
import { BootstrapGate } from '../http/bootstrap';
import type { OutboundPort } from '../session/channel';
import { CloseCode } from '../session/channel';
import type { Clock, Scheduler } from '../session/clock';
import { systemClock } from '../session/clock';
import { SessionHost } from '../session/host';

/**
 * 极薄 loopback HTTP/WS 承载：唯一懂 `ws` / `node:http` 的文件。
 * 只绑 `127.0.0.1`、默认端口 0；随机令牌只在 `hello.token` 与同源 `POST /api/bootstrap` 成功响应出现；
 * Host/Origin 精确白名单；`maxPayload=65536`、只文本帧。
 * phase46 A 段起：`/healthz` 报协议 2，新增一次性 launch ticket + 按端口 HttpOnly cookie 的 bootstrap；
 * phase47 起本机同源普通 URL 免票：仅本函数实际只绑 `127.0.0.1` 才把 `trustedLoopback` 交给 BootstrapGate，
 * 非 loopback `--origin` 仍只凭有效 ticket/合法 cookie；ticket 保留为可选兼容。WS 握手仍必须有效 token + Origin/Host。
 * 静态根仍只由调用方显式给出（产品 CLI main 传 realpath(dist)，测试传 `--static` 夹具）。
 */

export interface LoopbackServerOptions {
  readonly port?: number;
  readonly staticRoot?: string;
  /** 额外允许的精确 Origin（不含通配符）；规范 origin `http://127.0.0.1:<port>` 始终允许 */
  readonly allowedOrigins?: readonly string[];
  readonly serverVersion?: string;
  readonly maxSessions?: number;
  readonly helloTimeoutMs?: number;
  readonly idleTimeoutMs?: number;
  readonly finishedTimeoutMs?: number;
  readonly maxOutboxFrames?: number;
  readonly maxOutboxBytes?: number;
  readonly maxInboundBytes?: number;
  readonly randomSeed?: () => number;
  readonly clock?: Clock;
  readonly scheduler?: Scheduler;
  readonly logError?: (message: string) => void;
  /** ws 传输层未写回字节高水位（超出后让 channel 排队，默认 1 MiB） */
  readonly maxTransportBufferedBytes?: number;
  /** 可选兼容：一次性 launch ticket 有效期（默认 5 分钟；测试可注入短 TTL，不写普通日志） */
  readonly launchTicketTtlMs?: number;
}

export interface LoopbackServer {
  readonly port: number;
  readonly origin: string;
  readonly token: string;
  readonly host: SessionHost;
  readonly staticRoot: string | null;
  /** 可选兼容：一次性短期启动凭据（旧 `#launch` 链接用；不是连接 token；成功 bootstrap 即失效；默认入口不再输出） */
  readonly launchTicket: string;
  /** 可选兼容：`origin/#launch=<ticket>`（仅旧链接/机器握手/测试；普通 CLI/dev 打开 plain `origin/`） */
  readonly launchUrl: string;
  close(): Promise<void>;
}

function rejectUpgrade(socket: import('node:stream').Duplex, status: number, text: string): void {
  try {
    socket.write(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  } catch {
    // 已断开
  }
  socket.destroy();
}

function headerString(value: string | string[] | undefined): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

export async function startLoopbackServer(options: LoopbackServerOptions = {}): Promise<LoopbackServer> {
  for (const origin of options.allowedOrigins ?? []) {
    if (origin.includes('*')) throw new Error('allowedOrigins must be exact origins (no wildcard)');
  }
  const token = randomBytes(32).toString('base64url');
  const host = new SessionHost({
    token,
    ...(options.serverVersion !== undefined ? { serverVersion: options.serverVersion } : {}),
    ...(options.maxSessions !== undefined ? { maxSessions: options.maxSessions } : {}),
    ...(options.helloTimeoutMs !== undefined ? { helloTimeoutMs: options.helloTimeoutMs } : {}),
    ...(options.idleTimeoutMs !== undefined ? { idleTimeoutMs: options.idleTimeoutMs } : {}),
    ...(options.finishedTimeoutMs !== undefined ? { finishedTimeoutMs: options.finishedTimeoutMs } : {}),
    ...(options.maxOutboxFrames !== undefined ? { maxOutboxFrames: options.maxOutboxFrames } : {}),
    ...(options.maxOutboxBytes !== undefined ? { maxOutboxBytes: options.maxOutboxBytes } : {}),
    ...(options.maxInboundBytes !== undefined ? { maxInboundBytes: options.maxInboundBytes } : {}),
    ...(options.randomSeed !== undefined ? { randomSeed: options.randomSeed } : {}),
    ...(options.clock !== undefined ? { clock: options.clock } : {}),
    ...(options.scheduler !== undefined ? { scheduler: options.scheduler } : {}),
    ...(options.logError !== undefined ? { logError: options.logError } : {}),
  });
  const staticRoot: StaticRoot = resolveStaticRoot(options.staticRoot);
  const highWater = options.maxTransportBufferedBytes ?? 1024 * 1024;

  let allowedOrigins = new Set<string>();
  let allowedHosts = new Set<string>();
  let gate: BootstrapGate | null = null;

  const wss = new WebSocketServer({ noServer: true, maxPayload: 65536, perMessageDeflate: false });
  wss.on('error', () => {
    // 单个坏连接/选项错误不拖垮进程；连接级错误在 ws.on('error') 吞掉
  });

  const server: Server = createServer((req: IncomingMessage, res: ServerResponse) => {
    void handleHttp(req, res);
  });

  async function handleHttp(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const hostHeader = headerString(req.headers.host);
    if (!hostHeader || !allowedHosts.has(hostHeader)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end('Forbidden');
      return;
    }
    const rawUrl = req.url ?? '/';
    const q = rawUrl.indexOf('?');
    const pathname = q >= 0 ? rawUrl.slice(0, q) : rawUrl;
    const method = req.method ?? '';
    if (pathname === '/healthz') {
      if (method !== 'GET' && method !== 'HEAD') {
        res.writeHead(405, { Allow: 'GET, HEAD', 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end('Method Not Allowed');
        return;
      }
      const body = Buffer.from(JSON.stringify({ status: 'ok', protocol: 2, version: options.serverVersion ?? '0.1.0' }), 'utf8');
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': String(body.length),
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(method === 'HEAD' ? undefined : body);
      return;
    }
    if (pathname === '/api/bootstrap') {
      if (method !== 'POST') {
        res.writeHead(405, {
          Allow: 'POST',
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
          Vary: 'Origin',
          'X-Content-Type-Options': 'nosniff',
        });
        res.end(JSON.stringify({ error: 'method-not-allowed' }));
        return;
      }
      if (!gate) {
        res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', Vary: 'Origin' });
        res.end(JSON.stringify({ error: 'not-ready' }));
        return;
      }
      await gate.handle(req, res);
      return;
    }
    if (pathname === '/api' || pathname.startsWith('/api/')) {
      res.writeHead(404, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        Vary: 'Origin',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(JSON.stringify({ error: 'not-found' }));
      return;
    }
    if (pathname === '/ws') {
      res.writeHead(426, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end('Upgrade Required');
      return;
    }
    if (method === 'GET' || method === 'HEAD') {
      await handleStaticRequest(staticRoot, req, res);
      return;
    }
    res.writeHead(405, { Allow: 'GET, HEAD', 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end('Method Not Allowed');
  }

  server.on('upgrade', (req: IncomingMessage, socket: import('node:stream').Duplex, head: Buffer) => {
    const hostHeader = headerString(req.headers.host);
    if (!hostHeader || !allowedHosts.has(hostHeader)) {
      rejectUpgrade(socket, 403, 'Forbidden');
      return;
    }
    const rawUrl = req.url ?? '';
    if (rawUrl !== '/ws') {
      rejectUpgrade(socket, 404, 'Not Found');
      return;
    }
    const originHeader = req.headers.origin;
    if (originHeader !== undefined) {
      if (typeof originHeader !== 'string' || !allowedOrigins.has(originHeader)) {
        rejectUpgrade(socket, 403, 'Forbidden');
        return;
      }
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', (ws: WebSocket) => {
    let channelRef: import('../session/channel').ConnectionChannel | null = null;
    let outstanding = 0;
    const port: OutboundPort = {
      trySend(text: string): boolean {
        if (ws.readyState !== WebSocket.OPEN) return true;
        const bytes = Buffer.byteLength(text, 'utf8');
        if (outstanding > 0 && outstanding + bytes > highWater) return false;
        outstanding += bytes;
        let doneCalled = false;
        const done = (): void => {
          if (doneCalled) return;
          doneCalled = true;
          outstanding -= bytes;
          channelRef?.flush();
        };
        try {
          ws.send(text, () => done());
        } catch {
          done();
          return true;
        }
        return true;
      },
      close(code: number, reason: string): void {
        try {
          if (ws.readyState === WebSocket.OPEN) ws.close(code, reason);
          else ws.terminate();
        } catch {
          try {
            ws.terminate();
          } catch {
            // 已断开
          }
        }
      },
    };
    const handle = host.accept(port);
    channelRef = handle.channel;
    ws.on('message', (data: WebSocket.RawData, isBinary: boolean) => {
      if (isBinary) {
        handle.channel.sendControlFinal({ v: 2, t: 'error', code: 'INVALID_MESSAGE', message: 'binary frames are not supported' });
        handle.channel.closeTransport(CloseCode.unsupportedData, 'binary-frame');
        return;
      }
      const text =
        typeof data === 'string'
          ? data
          : Buffer.isBuffer(data)
            ? data.toString('utf8')
            : Buffer.from(data as ArrayBuffer).toString('utf8');
      handle.receive(text);
    });
    ws.on('close', () => {
      handle.close();
    });
    ws.on('error', () => {
      handle.close();
    });
  });

  await new Promise<void>((resolve, reject) => {
    const onError = (error: Error): void => reject(error);
    server.once('error', onError);
    server.listen(options.port ?? 0, '127.0.0.1', () => {
      server.off('error', onError);
      resolve();
    });
  });
  const address = server.address();
  if (typeof address !== 'object' || address === null) {
    server.close();
    throw new Error('loopback server did not report an address');
  }
  const port = address.port;
  const canonicalOrigin = `http://127.0.0.1:${port}`;
  allowedOrigins = new Set<string>([canonicalOrigin, ...(options.allowedOrigins ?? [])]);
  allowedHosts = new Set<string>([`127.0.0.1:${port}`]);
  for (const origin of allowedOrigins) {
    try {
      const parsed = new URL(origin);
      if (parsed.host) allowedHosts.add(parsed.host);
    } catch {
      // 非法 origin 字符串：保留在允许集里也不会匹配任何合法 Origin 头之外的值
    }
  }

  gate = new BootstrapGate({
    token,
    port,
    clock: options.clock ?? systemClock,
    allowedOrigins,
    // 本服务器只 bind 127.0.0.1（见上方 listen）；免票自授权仅在此可信 loopback 传输上开启
    trustedLoopback: true,
    ...(options.launchTicketTtlMs !== undefined ? { ticketTtlMs: options.launchTicketTtlMs } : {}),
  });

  let closing: Promise<void> | null = null;
  const close = (): Promise<void> => {
    if (closing) return closing;
    closing = new Promise<void>((resolve) => {
      host.shutdown();
      for (const client of wss.clients) {
        try {
          if (client.readyState === WebSocket.OPEN) client.close(CloseCode.normal, 'server-shutdown');
          else client.terminate();
        } catch {
          // 已断开
        }
      }
      let settled = false;
      const finish = (): void => {
        if (settled) return;
        settled = true;
        resolve();
      };
      try {
        wss.close();
      } catch {
        // 忽略
      }
      server.close(() => finish());
      const force = setTimeout(() => {
        for (const client of wss.clients) {
          try {
            client.terminate();
          } catch {
            // 已断开
          }
        }
        const maybe = server as Server & { closeAllConnections?: () => void };
        maybe.closeAllConnections?.();
      }, 40);
      force.unref?.();
    });
    return closing;
  };

  return {
    port,
    origin: canonicalOrigin,
    token,
    host,
    staticRoot: staticRoot.real,
    launchTicket: gate.launchTicket,
    launchUrl: `${canonicalOrigin}/#launch=${gate.launchTicket}`,
    close,
  };
}
