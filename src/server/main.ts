import { spawn } from 'node:child_process';
import { realpathSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { startLoopbackServer } from './transport/ws-adapter';
import type { LoopbackServer } from './transport/ws-adapter';

export { startLoopbackServer };
export type { LoopbackServer, LoopbackServerOptions } from './transport/ws-adapter';
export { SessionHost, DEFAULT_MAX_SESSIONS } from './session/host';

export interface CliOptions {
  readonly port: number;
  readonly staticRoot?: string;
  readonly allowedOrigins: readonly string[];
  /** `--no-open`：不调用系统浏览器（`--handshake` 模式同样不打开） */
  readonly noOpen: boolean;
  /** `--handshake`：仅 dev/测试机器读取 stdout 单行 ready JSON（含 token）；普通产品输出绝不含 token */
  readonly handshake: boolean;
}

/** 解析 CLI：`--port <n>`（默认 0）、`--static <dir>`（测试夹具/工具）、可重复 `--origin <exact-origin>`、`--no-open`、`--handshake`。 */
export function parseCliArgs(argv: readonly string[]): CliOptions {
  let port = 0;
  let staticRoot: string | undefined;
  const allowedOrigins: string[] = [];
  let noOpen = false;
  let handshake = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    // pnpm 11 在 `pnpm start -- --no-open ...` 时会把分隔符 `--` 原样传给脚本；首项兼容忽略
    if (arg === '--' && i === 0) continue;
    if (arg === '--port') {
      const value = argv[i + 1];
      if (value === undefined || !/^\d+$/.test(value)) throw new Error('--port requires an integer 0..65535');
      const parsed = Number(value);
      if (!Number.isInteger(parsed) || parsed < 0 || parsed > 65535) throw new Error('--port out of range');
      port = parsed;
      i += 1;
    } else if (arg === '--static') {
      const value = argv[i + 1];
      if (value === undefined || value.length === 0) throw new Error('--static requires a directory');
      staticRoot = value;
      i += 1;
    } else if (arg === '--origin') {
      const value = argv[i + 1];
      if (value === undefined || value.length === 0 || value.includes('*')) throw new Error('--origin requires an exact origin');
      allowedOrigins.push(value);
      i += 1;
    } else if (arg === '--no-open') {
      noOpen = true;
    } else if (arg === '--handshake') {
      handshake = true;
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }
  return { port, ...(staticRoot !== undefined ? { staticRoot } : {}), allowedOrigins, noOpen, handshake };
}

export type OpenBrowser = (url: string) => void | Promise<void>;

/** 系统 opener：Windows `cmd /d /s /c start "" "<url>"`（参数隔离）、macOS `open`、其他 `xdg-open`。仅 ready 后调用。 */
export function defaultOpenBrowser(platform: NodeJS.Platform = process.platform): OpenBrowser {
  return (url: string) =>
    new Promise<void>((resolvePromise, reject) => {
      if (/["&|<>^%\s]/.test(url)) {
        reject(new Error('unsupported url for system opener'));
        return;
      }
      let child: ReturnType<typeof spawn>;
      if (platform === 'win32') {
        child = spawn('cmd.exe', ['/d', '/s', '/c', `start "" "${url}"`], {
          detached: true,
          stdio: 'ignore',
          windowsHide: true,
          windowsVerbatimArguments: true,
        });
      } else {
        child = spawn(platform === 'darwin' ? 'open' : 'xdg-open', [url], { detached: true, stdio: 'ignore' });
      }
      let settled = false;
      child.once('error', (error) => {
        if (settled) return;
        settled = true;
        reject(error);
      });
      child.once('spawn', () => {
        if (settled) return;
        settled = true;
        child.unref();
        resolvePromise();
      });
    });
}

export interface CliRuntime {
  /** 入口传入的构建产物目录（dist 绝对路径）；产品模式（无 `--origin` 且无 `--static`）必须存在 index.html */
  readonly defaultStaticRoot?: string;
  /** 测试注入：系统浏览器打开；缺省用 defaultOpenBrowser */
  readonly openBrowser?: OpenBrowser;
  readonly platform?: NodeJS.Platform;
}

export interface CliStartResult {
  readonly port: number;
  readonly origin: string;
  readonly token: string;
  readonly launchTicket: string;
  readonly launchUrl: string;
  readonly close: () => Promise<void>;
}

function describeStartError(error: unknown, port: number): string {
  const record = typeof error === 'object' && error !== null ? (error as { code?: unknown; message?: unknown }) : {};
  const code = typeof record.code === 'string' ? record.code : '';
  if (code === 'EADDRINUSE') return `port ${port} is already in use`;
  if (code === 'EACCES') return 'permission denied to bind loopback port';
  if (code === 'ENOENT') return 'static directory not found';
  if (code === 'ENOTDIR') return 'static path is not a directory';
  if (typeof record.message === 'string' && record.message.length > 0) return record.message;
  return error instanceof Error ? error.name : 'Error';
}

/** 校验默认产品静态根：realpath + 必须含 index.html；失败返回 undefined（stderr 已写可读原因）。 */
function resolveProductRoot(
  candidate: string | undefined,
  writeStderr: (line: string) => void,
): string | undefined {
  if (!candidate) {
    writeStderr('sanguosha-server: missing build output (no static directory configured); run "pnpm build" first');
    return undefined;
  }
  let real: string;
  try {
    real = realpathSync(candidate);
  } catch {
    writeStderr('sanguosha-server: missing build output (dist not found); run "pnpm build" first');
    return undefined;
  }
  try {
    if (!statSync(join(real, 'index.html')).isFile()) throw new Error('not a file');
  } catch {
    writeStderr('sanguosha-server: missing build output (dist/index.html not found); run "pnpm build" first');
    return undefined;
  }
  return real;
}

/**
 * CLI 启动入口：
 * - 产品默认（无 `--static`、无 `--origin`）：同源托管入口传入的 dist 构建产物 + `/ws`；缺产物启动前失败；
 * - `--handshake`：就绪后 stdout 只写一行 ready JSON（port/origin/token/launchTicket/launchUrl），仅 dev/测试读取；
 *   普通模式（phase47 起）stdout 只打印普通 `http://127.0.0.1:<port>/`，无 fragment/ticket，连接 token 绝不进 stdout/stderr/日志；
 * - 默认 ready 后调用系统 opener 打开同一普通 URL（本机同源免票自授权）；`--no-open` 或 `--handshake` 不打开；opener 失败只 stderr 提示手工打开。
 * - `launchTicket/launchUrl` 字段保留为旧 `#launch` 链接兼容与机器握手形状，普通输出不再使用。
 * 返回 null = 参数/启动失败（main 设非零退出码）。
 */
export async function startFromArgv(
  argv: readonly string[],
  writeStdout: (line: string) => void = (line) => process.stdout.write(`${line}\n`),
  writeStderr: (line: string) => void = (line) => process.stderr.write(`${line}\n`),
  runtime: CliRuntime = {},
): Promise<CliStartResult | null> {
  let options: CliOptions;
  try {
    options = parseCliArgs(argv);
  } catch (error) {
    writeStderr(`sanguosha-server: ${error instanceof Error ? error.message : 'invalid arguments'}`);
    return null;
  }
  let staticRoot = options.staticRoot;
  if (staticRoot === undefined && options.allowedOrigins.length === 0) {
    staticRoot = resolveProductRoot(runtime.defaultStaticRoot, writeStderr);
    if (staticRoot === undefined) return null;
  }
  if (staticRoot !== undefined) {
    // 显式 --static 也先 realpath：缺目录给出可读错误（不静默托管源码目录）
    try {
      staticRoot = realpathSync(staticRoot);
    } catch {
      writeStderr('sanguosha-server: static directory not found');
      return null;
    }
  }
  let server: LoopbackServer;
  try {
    server = await startLoopbackServer({
      port: options.port,
      ...(staticRoot !== undefined ? { staticRoot } : {}),
      ...(options.allowedOrigins.length > 0 ? { allowedOrigins: options.allowedOrigins } : {}),
      logError: (message) => writeStderr(`sanguosha-server: ${message}`),
    });
  } catch (error) {
    writeStderr(`sanguosha-server: failed to start: ${describeStartError(error, options.port)}`);
    return null;
  }
  const { port, origin, token, launchTicket, launchUrl } = server;
  const plainUrl = `${origin}/`;
  if (options.handshake) {
    // 机器可读握手：仅 dev/测试通道；不进普通日志，普通模式下列字段（尤其 token）不会写出
    writeStdout(
      JSON.stringify({
        type: 'ready',
        protocol: 2,
        port,
        origin,
        token,
        launchTicket,
        launchUrl,
      }),
    );
  } else {
    writeStdout(`sanguosha: ${plainUrl}`);
    if (!options.noOpen) {
      const opener = runtime.openBrowser ?? defaultOpenBrowser(runtime.platform ?? process.platform);
      try {
        await opener(plainUrl);
      } catch {
        writeStderr(`sanguosha: could not open system browser; open this URL manually: ${plainUrl}`);
      }
    }
  }
  return { port, origin, token, launchTicket, launchUrl, close: () => server.close() };
}

async function main(): Promise<void> {
  // 产物布局：<root>/dist-server/server.mjs 与 <root>/dist/；产品默认静态根由入口传 dist 绝对路径
  const defaultStaticRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
  const started = await startFromArgv(process.argv.slice(2), undefined, undefined, { defaultStaticRoot });
  if (!started) {
    process.exitCode = 2;
    return;
  }
  const shutdown = (): void => {
    void started.close().then(
      () => process.exit(0),
      () => process.exit(0),
    );
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(entry).href) {
  void main();
}
