import { defineConfig } from 'vitest/config';

export default defineConfig({
  // public/assets 由 scripts/sync-assets.mjs 生成，Vite 原样托管，不做哈希改名
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
