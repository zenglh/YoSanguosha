import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Clock } from '../session/clock';
import { systemClock } from '../session/clock';

/**
 * phase46 同源启动凭据交换（A2 基础设施）：`POST /api/bootstrap` 只回内存连接 token。
 * - 进程启动生成一次性短期 launch ticket（256-bit，默认 TTL 5 分钟，常量时间比较，成功即消费）；
 * - 成功时种 HttpOnly; SameSite=Strict; Path=/ 的按端口命名 cookie（值不是 token），供刷新再取 token；
 * - 连接 token 永不进 URL / 日志 / cookie / 静态文件；本模块也不写任何日志。
 * 威胁模型限跨源网页/误连：Host/Origin 精确、无 CORS、no-store。本机恶意进程不在承诺内。
 */

export const DEFAULT_LAUNCH_TICKET_TTL_MS = 5 * 60 * 1000;
export const BOOTSTRAP_MAX_BODY_BYTES = 4096;

export function bootstrapCookieName(port: number): string {
  return `sgs_boot_${port}`;
}

function safeEqual(given: string, expected: string): boolean {
  const a = Buffer.from(given, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) {
    // 长度不同仍做一次等长比较，不让长度差成为提前返回的旁路
    timingSafeEqual(b, b);
    return false;
  }
  return timingSafeEqual(a, b);
}

type BodyResult =
  | { readonly ok: true; readonly value: Record<string, unknown> }
  | { readonly ok: false; readonly status: 400 | 413 };

function readJsonBody(req: IncomingMessage, maxBytes: number): Promise<BodyResult> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let settled = false;
    const finish = (result: BodyResult): void => {
      if (settled) return;
      settled = true;
      resolve(result);
    };
    req.on('data', (chunk: Buffer | string) => {
      if (settled) return;
      const buffer = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
      total += buffer.length;
      if (total > maxBytes) {
        finish({ ok: false, status: 413 });
        req.resume();
        return;
      }
      chunks.push(buffer);
    });
    req.on('end', () => {
      if (settled) return;
      const text = Buffer.concat(chunks).toString('utf8').trim();
      if (text === '') {
        finish({ ok: true, value: {} });
        return;
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        finish({ ok: false, status: 400 });
        return;
      }
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        finish({ ok: false, status: 400 });
        return;
      }
      const record = parsed as Record<string, unknown>;
      for (const key of Object.keys(record)) {
        if (key !== 'ticket') {
          finish({ ok: false, status: 400 });
          return;
        }
      }
      if ('ticket' in record && (typeof record.ticket !== 'string' || record.ticket.length === 0 || record.ticket.length > 512)) {
        finish({ ok: false, status: 400 });
        return;
      }
      finish({ ok: true, value: record });
    });
    req.on('error', () => finish({ ok: false, status: 400 }));
  });
}

export interface BootstrapGateOptions {
  /** 连接 token（只在成功响应 JSON 中返回） */
  readonly token: string;
  /** 实际监听端口；用于按端口命名 cookie */
  readonly port: number;
  readonly clock?: Clock;
  /** 已允许的精确页面 origin 集合（产品规范 origin / 显式 dev 页 origin） */
  readonly allowedOrigins: ReadonlySet<string>;
  readonly ticketTtlMs?: number;
  /** 测试可注入；缺省 node:crypto 256-bit */
  readonly launchTicket?: string;
  readonly cookieSecret?: string;
}

function baseHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    Vary: 'Origin',
    'X-Content-Type-Options': 'nosniff',
    ...extra,
  };
}

function sendJson(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  if (res.headersSent) {
    res.end();
    return;
  }
  const text = JSON.stringify(body);
  const buffer = Buffer.from(text, 'utf8');
  res.writeHead(status, baseHeaders({ 'Content-Length': String(buffer.length), ...headers }));
  res.end(buffer);
}

export class BootstrapGate {
  readonly launchTicket: string;
  readonly cookieName: string;
  private readonly cookieSecret: string;
  private readonly token: string;
  private readonly clock: Clock;
  private readonly allowedOrigins: ReadonlySet<string>;
  private readonly expiresAt: number;
  private consumed = false;

  constructor(options: BootstrapGateOptions) {
    this.token = options.token;
    this.clock = options.clock ?? systemClock;
    this.allowedOrigins = options.allowedOrigins;
    this.launchTicket = options.launchTicket ?? randomBytes(32).toString('base64url');
    this.cookieSecret = options.cookieSecret ?? randomBytes(32).toString('base64url');
    this.cookieName = bootstrapCookieName(options.port);
    const ttl = options.ticketTtlMs ?? DEFAULT_LAUNCH_TICKET_TTL_MS;
    this.expiresAt = this.clock.now() + ttl;
  }

  /** ticket 到期时刻（单调毫秒；供测试断言，不下发） */
  get ticketExpiresAt(): number {
    return this.expiresAt;
  }

  get ticketConsumed(): boolean {
    return this.consumed;
  }

  /** 读 `Cookie` 请求头里按端口命名的启动凭据；只认精确名。 */
  private cookieFromRequest(req: IncomingMessage): string | undefined {
    const header = req.headers.cookie;
    if (typeof header !== 'string') return undefined;
    for (const part of header.split(';')) {
      const index = part.indexOf('=');
      if (index <= 0) continue;
      const name = part.slice(0, index).trim();
      if (name !== this.cookieName) continue;
      return part.slice(index + 1).trim();
    }
    return undefined;
  }

  private cookieHeader(): string {
    // 值只含 base64url；会话 cookie（无 Max-Age/Domain/Secure），仅同源 HttpOnly 使用
    return `${this.cookieName}=${this.cookieSecret}; HttpOnly; SameSite=Strict; Path=/`;
  }

  private ticketValid(given: string): boolean {
    if (this.consumed) return false;
    if (this.clock.now() >= this.expiresAt) return false;
    // 先做常量时间比较再消费，避免时间差泄露
    const matches = safeEqual(given, this.launchTicket);
    if (!matches) return false;
    this.consumed = true;
    return true;
  }

  /**
   * 处理 `POST /api/bootstrap`。Host 已由传输层白名单校验；这里再校验精确 Origin。
   * 无论成功失败都不带任何 CORS 头、不回显 token/ticket 细节。
   */
  async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const origin = req.headers.origin;
    if (typeof origin !== 'string' || !this.allowedOrigins.has(origin)) {
      sendJson(res, 403, { error: 'forbidden' });
      return;
    }
    const body = await readJsonBody(req, BOOTSTRAP_MAX_BODY_BYTES);
    if (!body.ok) {
      sendJson(res, body.status, { error: body.status === 413 ? 'payload-too-large' : 'bad-request' });
      return;
    }
    if (Object.prototype.hasOwnProperty.call(body.value, 'ticket')) {
      const ticket = body.value.ticket as string;
      if (!this.ticketValid(ticket)) {
        sendJson(res, 401, { error: 'unauthorized' });
        return;
      }
      sendJson(res, 200, { v: 2, token: this.token }, { 'Set-Cookie': this.cookieHeader() });
      return;
    }
    const cookie = this.cookieFromRequest(req);
    if (cookie === undefined || !safeEqual(cookie, this.cookieSecret)) {
      sendJson(res, 401, { error: 'unauthorized' });
      return;
    }
    sendJson(res, 200, { v: 2, token: this.token });
  }
}
