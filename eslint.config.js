import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import globals from 'globals';

/** 引擎与 AI 必须能在 Node 里裸跑：禁止任何浏览器 API 与 Math.random。 */
const ENGINE_BANNED_GLOBALS = [
  'window',
  'document',
  'navigator',
  'location',
  'localStorage',
  'sessionStorage',
  'Image',
  'Audio',
  'fetch',
  'XMLHttpRequest',
  'Worker',
  'requestAnimationFrame',
];

export default tseslint.config(
  {
    ignores: [
      'dist/**',
      'coverage/**',
      'public/**',
      'src/data/generated/**',
      'node_modules/**',
      // 临时产出目录（见 CLAUDE.md 清理规则）：里面的探针脚本不参与常规检查
      'tmp/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.ts'],
    languageOptions: {
      globals: { ...globals.browser, ...globals.node },
    },
    rules: {
      // TS 自己管未定义标识符，no-undef 在 TS 上误报多
      'no-undef': 'off',
      // 接口要求的参数暂时用不上时用 _ 前缀标记
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  {
    // `scripts/` 是 Node 命令行脚本（见 CLAUDE.md 目录约定），只有 Node 全局，没有浏览器全局
    files: ['scripts/**/*.mjs'],
    languageOptions: {
      globals: { ...globals.node },
    },
  },
  {
    files: ['src/engine/**/*.ts', 'src/ai/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['**/web/**', '**/web'], message: '引擎不得依赖 web 层' },
          ],
        },
      ],
      'no-restricted-globals': [
        'error',
        ...ENGINE_BANNED_GLOBALS.map((name) => ({
          name,
          message: '引擎必须能在不带 DOM 的环境里运行',
        })),
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: "MemberExpression[object.name='Math'][property.name='random']",
          message: '引擎内禁止 Math.random，改用 room.rng（确定性随机）',
        },
      ],
    },
  },
);
