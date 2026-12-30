import { pathToFileURL } from 'node:url';
import { startLoopbackServer } from './transport/ws-adapter';
import type { LoopbackServer } from './transport/ws-adapter';

export { startLoopbackServer };
export type { LoopbackServer, LoopbackServerOptions } from './transport/ws-adapter';
export { SessionHost, DEFAULT_MAX_SESSIONS } from './session/host';

export interface CliOptions {
  readonly port: number;
  readonly staticRoot?: string;
  readonly allowedOrigins: readonly string[];
}

/** 解析 CLI：`--port <n>`（默认 0）、`--static <dir>`（仅显式测试夹具）、可重复 `--origin <exact-origin>`。 */
export function parseCliArgs(argv: readonly string[]): CliOptions {
  let port = 0;
  let staticRoot: string | undefined;
  const allowedOrigins: string[] = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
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
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }
  return { port, ...(staticRoot !== undefined ? { staticRoot } : {}), allowedOrigins };
}

export interface CliStartResult {
  readonly port: number;
  readonly origin: string;
  readonly token: string;
  readonly close: () => Promise<void>;
}

/**
 * CLI 启动：就绪时只向 stdout 写一行 JSON 握手（port/origin/token）；普通诊断走 stderr；
 * token 绝不写普通日志。返回 null = 参数错误（已写 stderr 用法）。
 */
export async function startFromArgv(
  argv: readonly string[],
  writeStdout: (line: string) => void = (line) => process.stdout.write(`${line}\n`),
  writeStderr: (line: string) => void = (line) => process.stderr.write(`${line}\n`),
): Promise<CliStartResult | null> {
  let options: CliOptions;
  try {
    options = parseCliArgs(argv);
  } catch (error) {
    writeStderr(`sanguosha-server: ${error instanceof Error ? error.message : 'invalid arguments'}`);
    return null;
  }
  let server: LoopbackServer;
  try {
    server = await startLoopbackServer({
      port: options.port,
      ...(options.staticRoot !== undefined ? { staticRoot: options.staticRoot } : {}),
      ...(options.allowedOrigins.length > 0 ? { allowedOrigins: options.allowedOrigins } : {}),
      logError: (message) => writeStderr(`sanguosha-server: ${message}`),
    });
  } catch (error) {
    writeStderr(`sanguosha-server: failed to start: ${error instanceof Error ? error.name : 'Error'}`);
    return null;
  }
  writeStdout(
    JSON.stringify({
      type: 'ready',
      protocol: 1,
      port: server.port,
      origin: server.origin,
      token: server.token,
    }),
  );
  return {
    port: server.port,
    origin: server.origin,
    token: server.token,
    close: () => server.close(),
  };
}

async function main(): Promise<void> {
  const started = await startFromArgv(process.argv.slice(2));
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
