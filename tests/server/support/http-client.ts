import { connect as netConnect } from 'node:net';

export interface RawHttpResponse {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: Buffer;
}

export interface RawHttpOptions {
  readonly method?: string;
  readonly path?: string;
  /** 键存在但值为 undefined 表示省略该头；未提供 Host 时自动填 `127.0.0.1:<port>` */
  readonly headers?: Record<string, string | undefined>;
  readonly body?: string;
}

/** 最小真实 HTTP/1.1 客户端（node:net 手写）：可控制 Host/Origin/Cookie 与请求体，用于 bootstrap/宿主黑盒。 */
export function rawHttp(port: number, options: RawHttpOptions = {}): Promise<RawHttpResponse> {
  const method = options.method ?? 'GET';
  const path = options.path ?? '/';
  const headers = options.headers ?? {};
  const body = options.body;
  return new Promise((resolvePromise, reject) => {
    const socket = netConnect({ host: '127.0.0.1', port }, () => {
      const lines = [`${method} ${path} HTTP/1.1`, 'Connection: close'];
      const merged: [string, string | undefined][] = [];
      if (!('Host' in headers)) merged.push(['Host', `127.0.0.1:${port}`]);
      for (const [key, value] of Object.entries(headers)) merged.push([key, value]);
      const bodyBytes = body !== undefined ? Buffer.byteLength(body, 'utf8') : 0;
      if (body !== undefined || method === 'POST' || method === 'PUT') merged.push(['Content-Length', String(bodyBytes)]);
      for (const [key, value] of merged) if (value !== undefined) lines.push(`${key}: ${value}`);
      lines.push('', '');
      socket.write(lines.join('\r\n'));
      if (body !== undefined) socket.write(body);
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

/** 从 `Set-Cookie` 头取 `<name>=<value>` 的值（只取第一个分号前）。 */
export function cookieValueFromSetCookie(setCookie: string | undefined, name: string): string | undefined {
  if (!setCookie) return undefined;
  const first = setCookie.split(';')[0]?.trim() ?? '';
  if (!first.startsWith(`${name}=`)) return undefined;
  return first.slice(name.length + 1);
}
