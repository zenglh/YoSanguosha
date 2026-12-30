import { realpathSync, createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import * as path from 'node:path';
import { pipeline } from 'node:stream/promises';

/**
 * phase45 只读静态托管（仅测试夹具/显式 CLI --static；不自动指向仓库 dist）。
 * 只允许 GET/HEAD、`/`→index.html、`/assets/**` 常规文件；拒绝穿越/符号链接逃逸/隐藏文件/目录列举。
 */

const MIME: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

export function mimeForExtension(file: string): string {
  return MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
}

export type StaticPathResult =
  | { readonly ok: true; readonly relative: readonly string[]; readonly isIndex: boolean }
  | { readonly ok: false; readonly status: 400 | 403 | 404 };

/** 纯路径校验（导出供单测）：只解码一次；拒绝 NUL/反斜杠/绝对盘符/./../编码斜杠/隐藏段。 */
export function parseStaticPath(rawUrl: string): StaticPathResult {
  if (typeof rawUrl !== 'string' || !rawUrl.startsWith('/')) return { ok: false, status: 400 };
  const query = rawUrl.indexOf('?');
  const rawPath = query >= 0 ? rawUrl.slice(0, query) : rawUrl;
  if (rawPath.includes('\0') || rawPath.includes('\\')) return { ok: false, status: 400 };
  const lower = rawPath.toLowerCase();
  if (lower.includes('%2f') || lower.includes('%5c') || lower.includes('%00')) return { ok: false, status: 400 };
  let decoded: string;
  try {
    decoded = decodeURIComponent(rawPath);
  } catch {
    return { ok: false, status: 400 };
  }
  if (!decoded.startsWith('/')) return { ok: false, status: 400 };
  if (decoded.includes('\0') || decoded.includes('\\') || decoded.includes(':')) return { ok: false, status: 400 };
  if (decoded.startsWith('//')) return { ok: false, status: 400 };
  const body = decoded.slice(1);
  if (body === '') return { ok: true, relative: ['index.html'], isIndex: true };
  const segments = body.split('/');
  for (const segment of segments) {
    if (segment === '' || segment === '.' || segment === '..') return { ok: false, status: 400 };
    if (segment.startsWith('.')) return { ok: false, status: 403 };
  }
  if (segments.length === 1 && segments[0] === 'index.html') return { ok: true, relative: ['index.html'], isIndex: true };
  if (segments.length >= 2 && segments[0] === 'assets') return { ok: true, relative: segments, isIndex: false };
  return { ok: false, status: 404 };
}

function sendText(res: ServerResponse, status: number, text: string, extra: Record<string, string> = {}): void {
  if (res.headersSent) {
    res.end();
    return;
  }
  const body = Buffer.from(text, 'utf8');
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': String(body.length),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extra,
  });
  res.end(body);
}

export interface StaticRoot {
  /** 真实根目录（realpath 已解析）；null = 未配置 staticRoot */
  readonly real: string | null;
}

export function resolveStaticRoot(staticRoot: string | undefined): StaticRoot {
  if (staticRoot === undefined) return { real: null };
  return { real: realpathSync(staticRoot) };
}

export async function handleStaticRequest(
  root: StaticRoot,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  const method = req.method ?? '';
  if (method !== 'GET' && method !== 'HEAD') {
    sendText(res, 405, 'Method Not Allowed', { Allow: 'GET, HEAD' });
    return;
  }
  if (root.real === null) {
    sendText(res, 404, 'Not Found');
    return;
  }
  const parsed = parseStaticPath(req.url ?? '/');
  if (!parsed.ok) {
    sendText(res, parsed.status, parsed.status === 400 ? 'Bad Request' : parsed.status === 403 ? 'Forbidden' : 'Not Found');
    return;
  }
  const rootReal = root.real;
  const resolved = path.resolve(rootReal, ...parsed.relative);
  if (resolved !== rootReal && !resolved.startsWith(rootReal + path.sep)) {
    sendText(res, 403, 'Forbidden');
    return;
  }
  let real: string;
  try {
    real = await realpath(resolved);
  } catch {
    sendText(res, 404, 'Not Found');
    return;
  }
  if (!real.startsWith(rootReal + path.sep)) {
    sendText(res, 403, 'Forbidden');
    return;
  }
  let info;
  try {
    info = await stat(real);
  } catch {
    sendText(res, 404, 'Not Found');
    return;
  }
  if (!info.isFile()) {
    sendText(res, 404, 'Not Found');
    return;
  }
  const isIndex = parsed.isIndex || path.basename(real).toLowerCase() === 'index.html';
  res.writeHead(200, {
    'Content-Type': mimeForExtension(real),
    'Content-Length': String(info.size),
    'Cache-Control': isIndex ? 'no-store' : 'public, max-age=31536000, immutable',
    'X-Content-Type-Options': 'nosniff',
  });
  if (method === 'HEAD') {
    res.end();
    return;
  }
  try {
    await pipeline(createReadStream(real), res);
  } catch {
    res.destroy();
  }
}
