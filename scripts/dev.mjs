import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import * as esbuild from 'esbuild';

/**
 * phase46 C2：一条命令起开发环境。
 * - esbuild watch 后端 `src/server/main.ts` → `tmp/dev-server/server.mjs`（external ws，node24 ESM）；
 *   重建成功先停旧后端子进程（同端口重启），失败保留旧进程并 stderr 报错；
 * - 后端首启 `--port 0 --origin http://127.0.0.1:<devPort> --no-open --handshake`（动态端口），
 *   dev 脚本读 stdout ready JSON（含 token，仅内存，不打印），仅把 Vite 页 URL+launch ticket 输出给开发者；
 * - Vite（已装依赖，同进程 createServer）严格 127.0.0.1:<devPort>（默认 5173），HMR；proxy
 *   `/api/bootstrap`、`/ws` 到后端动态端口并保留 Origin/Host。默认固定 5173；仅自动化测试可用
 *   `SGS_DEV_PORT` 注入其它端口（不占 owner 5173）。
 * - SIGINT/SIGTERM/异常退出清理 esbuild ctx、Vite、后端子进程，不留孤儿。
 */

const root = process.cwd();
const devPort = Number(process.env.SGS_DEV_PORT || 5173);
if (!Number.isInteger(devPort) || devPort < 1 || devPort > 65535) {
  console.error('sanguosha dev: invalid SGS_DEV_PORT');
  process.exit(2);
}
const devOrigin = `http://127.0.0.1:${devPort}`;
const outfile = resolve(root, 'tmp/dev-server/server.mjs');
mkdirSync(resolve(root, 'tmp/dev-server'), { recursive: true });

let backendChild = null;
let backendPort = 0;
let restarting = Promise.resolve();
let restartQueued = false;
let shuttingDown = false;
let viteServer = null;
let esbuildCtx = null;
let firstReadyResolve;
const firstReady = new Promise((resolveReady) => {
  firstReadyResolve = resolveReady;
});

function devUrl(ticket) {
  return `${devOrigin}/#launch=${encodeURIComponent(ticket)}`;
}

function log(line) {
  process.stdout.write(`${line}\n`);
}

function stopBackend() {
  return new Promise((resolveStop) => {
    const child = backendChild;
    backendChild = null;
    if (!child || child.exitCode !== null || child.signalCode !== null) {
      resolveStop();
      return;
    }
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolveStop();
    };
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {
        // ignore
      }
    }, 3000);
    child.once('exit', finish);
    try {
      child.kill('SIGTERM');
    } catch {
      finish();
    }
  });
}

function spawnBackend(port) {
  return new Promise((resolveSpawn, rejectSpawn) => {
    const args = [
      outfile,
      '--port', String(port),
      '--origin', devOrigin,
      '--no-open',
      '--handshake',
    ];
    const child = spawn(process.execPath, args, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    backendChild = child;
    let buffer = '';
    let settled = false;
    let stderrText = '';
    const readyTimer = setTimeout(() => {
      if (settled) return;
      settled = true;
      rejectSpawn(new Error('backend did not become ready in time'));
    }, 15000);
    const onLine = (line) => {
      const text = line.trim();
      if (!text) return;
      try {
        const info = JSON.parse(text);
        if (info && info.type === 'ready' && typeof info.port === 'number' && typeof info.launchTicket === 'string') {
          if (settled) return;
          settled = true;
          clearTimeout(readyTimer);
          backendPort = info.port;
          process.env.SGS_BACKEND_ORIGIN = `http://127.0.0.1:${info.port}`;
          resolveSpawn({ port: info.port, launchTicket: info.launchTicket });
        }
      } catch {
        // 非握手行不直接输出（可能含敏感信息）
      }
    };
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      buffer += chunk;
      let idx;
      while ((idx = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 1);
        onLine(line);
      }
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => {
      stderrText += chunk;
      if (stderrText.length > 8000) stderrText = stderrText.slice(-4000);
      process.stderr.write(`[backend] ${chunk}`);
    });
    child.once('error', (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(readyTimer);
      rejectSpawn(error);
    });
    child.once('exit', (code, signal) => {
      if (!settled) {
        settled = true;
        clearTimeout(readyTimer);
        rejectSpawn(new Error(`backend exited before ready (code=${code ?? 'null'}, signal=${signal ?? 'null'}) ${stderrText.slice(-500)}`));
        return;
      }
      if (!shuttingDown && backendChild === child) {
        process.stderr.write(`[backend] exited unexpectedly (code=${code ?? 'null'}, signal=${signal ?? 'null'})\n`);
        backendChild = null;
      }
    });
  });
}

async function restartBackend() {
  if (shuttingDown) return;
  try {
    await stopBackend();
    const first = backendPort === 0;
    const info = await spawnBackend(first ? 0 : backendPort);
    if (first) {
      firstReadyResolve?.();
      firstReadyResolve = undefined;
      log(`sanguosha dev: ${devUrl(info.launchTicket)}`);
    } else {
      log(`sanguosha dev: backend restarted (new ticket) — reopen ${devUrl(info.launchTicket)}`);
    }
  } catch (error) {
    process.stderr.write(`[backend] restart failed: ${error instanceof Error ? error.message : String(error)}; keeping previous process if alive\n`);
    if (backendPort === 0) firstReadyResolve?.();
  }
}

function queueRestart() {
  if (shuttingDown) return;
  if (restartQueued) return;
  restartQueued = true;
  restarting = restarting.then(async () => {
    restartQueued = false;
    await restartBackend();
  });
}

const backendPlugin = {
  name: 'sgs-dev-backend-watch',
  setup(build) {
    build.onEnd((result) => {
      if (result.errors.length > 0) {
        for (const error of result.errors) {
          const loc = error.location ? `${error.location.file}:${error.location.line}:${error.location.column}` : '';
          process.stderr.write(`[backend] build failed ${loc} ${error.text}\n`);
        }
        // 失败保留旧后端子进程，等下次成功重建再重启
        return;
      }
      queueRestart();
    });
  },
};

async function shutdown(exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  try {
    if (viteServer) await viteServer.close();
  } catch {
    // ignore
  }
  try {
    await esbuildCtx?.dispose();
  } catch {
    // ignore
  }
  await stopBackend();
  process.exit(exitCode);
}

process.once('SIGINT', () => void shutdown(0));
process.once('SIGTERM', () => void shutdown(0));
process.on('uncaughtException', (error) => {
  process.stderr.write(`sanguosha dev: ${error instanceof Error ? error.stack ?? error.message : String(error)}\n`);
  void shutdown(1);
});
process.on('unhandledRejection', (reason) => {
  process.stderr.write(`sanguosha dev: ${reason instanceof Error ? reason.stack ?? reason.message : String(reason)}\n`);
  void shutdown(1);
});

async function main() {
  esbuildCtx = await esbuild.context({
    entryPoints: [resolve(root, 'src/server/main.ts')],
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node24',
    external: ['ws'],
    outfile,
    sourcemap: 'inline',
    logLevel: 'silent',
    plugins: [backendPlugin],
  });
  await esbuildCtx.watch();
  // 等首次后端 ready（若首次构建失败 onEnd 未调用 queueRestart，watch 继续等修复）
  await firstReady;
  if (shuttingDown) return;

  const { createServer } = await import('vite');
  try {
    viteServer = await createServer({
      root,
      server: { host: '127.0.0.1', port: devPort, strictPort: true },
    });
    await viteServer.listen();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/EADDRINUSE|already in use/i.test(message)) {
      process.stderr.write(`sanguosha dev: port ${devPort} is already in use; stop the old dev server first\n`);
    } else {
      process.stderr.write(`sanguosha dev: Vite failed: ${message}\n`);
    }
    await shutdown(1);
    return;
  }
  log(`sanguosha dev: Vite ready on ${devOrigin} (HMR); backend ${process.env.SGS_BACKEND_ORIGIN}`);
}

main().catch((error) => {
  process.stderr.write(`sanguosha dev: ${error instanceof Error ? error.stack ?? error.message : String(error)}\n`);
  void shutdown(1);
});
