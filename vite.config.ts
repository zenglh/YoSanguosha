import { defineConfig } from 'vitest/config';
import { clientBoundaryPlugin } from './scripts/vite-client-boundary.js';

// phase46：产品只构建纯远程 Web（dist/）；dev 由 scripts/dev.mjs 注入 SGS_BACKEND_ORIGIN，
// Vite 仅把 /api/bootstrap 与 /ws 代理到本机动态端口的权威后端（保持浏览器 Origin/Host 原样）。
const backendOrigin = process.env.SGS_BACKEND_ORIGIN;
const proxyTarget = (): string => process.env.SGS_BACKEND_ORIGIN ?? backendOrigin ?? '';
const proxy = backendOrigin
  ? {
      '/api/bootstrap': { target: backendOrigin, changeOrigin: false, router: proxyTarget },
      '/ws': { target: backendOrigin, ws: true, changeOrigin: false, router: proxyTarget },
    }
  : undefined;

export default defineConfig({
  plugins: [clientBoundaryPlugin()],
  optimizeDeps: { noDiscovery: true },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    ...(proxy ? { proxy } : {}),
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
