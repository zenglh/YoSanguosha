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

const DOM_BANNED_GLOBALS = ENGINE_BANNED_GLOBALS;

/** protocol / shared：纯模块，禁止 Node 全局与定时器/随机源。 */
const PURE_BANNED_GLOBALS = [
  ...DOM_BANNED_GLOBALS,
  'process',
  'Buffer',
  'global',
  'globalThis',
  'setTimeout',
  'setInterval',
  'clearTimeout',
  'clearInterval',
  'setImmediate',
  'queueMicrotask',
  'performance',
];

/** shared 额外禁止 crypto（种子生成只在服务端 / 旧 Web）。 */
const SHARED_BANNED_GLOBALS = [...PURE_BANNED_GLOBALS, 'crypto'];

const NODE_BUILTINS = [
  'assert', 'async_hooks', 'buffer', 'child_process', 'cluster', 'console', 'constants', 'crypto',
  'dgram', 'diagnostics_channel', 'dns', 'domain', 'events', 'fs', 'http', 'http2', 'https',
  'inspector', 'module', 'net', 'os', 'path', 'perf_hooks', 'process', 'punycode', 'querystring',
  'readline', 'repl', 'stream', 'string_decoder', 'timers', 'tls', 'trace_events', 'tty', 'url',
  'util', 'v8', 'vm', 'wasi', 'worker_threads', 'zlib',
];

const WEB_NODE_PATHS = [...NODE_BUILTINS, 'ws'].map((name) => ({ name, message: 'Web 层不得依赖 Node 内置或 ws（phase46）' }));

const RANDOM_SYNTAX = [
  {
    selector: "MemberExpression[object.name='Math'][property.name='random']",
    message: '禁止 Math.random：引擎走 room.rng，服务端随机走 node:crypto / room.rng',
  },
];

export default tseslint.config(
  {
    ignores: [
      'dist/**',
      'dist-server/**',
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
            { group: ['**/server/**', '**/server'], message: 'engine/ai 不得依赖 server 层（phase45 边界）' },
            { group: ['**/protocol/**', '**/protocol'], message: 'engine/ai 不得依赖 protocol 层（phase45 边界）' },
            { group: ['**/shared/**', '**/shared'], message: 'engine/ai 不得依赖 shared 策略层（phase45 边界）' },
            { group: ['node:*', ...NODE_BUILTINS], message: 'engine/ai 不得依赖 Node 内置模块' },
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
  {
    // 协议层：只依赖自身与 ES 标准库；无 engine/ai/web/server/shared/Node/DOM/I/O/随机/定时器
    files: ['src/protocol/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '**/engine/**', '**/engine', '**/ai/**', '**/ai', '**/web/**', '**/web',
                '**/server/**', '**/server', '**/shared/**', '**/shared',
                'node:*', ...NODE_BUILTINS, 'ws', 'zod', 'valibot', 'react', 'vue',
              ],
              message: 'protocol 必须是纯 DTO/守卫：只允许自身与 ES 标准库',
            },
          ],
        },
      ],
      'no-restricted-globals': [
        'error',
        ...PURE_BANNED_GLOBALS.map((name) => ({ name, message: 'protocol 不得使用 Node/DOM 全局、定时器或随机源' })),
      ],
      'no-restricted-syntax': ['error', ...RANDOM_SYNTAX],
    },
  },
  {
    // 共享纯策略层：仅自身 / engine 只读 / data JSON；禁 web/server/protocol/node/timer/crypto
    files: ['src/shared/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '**/web/**', '**/web', '**/server/**', '**/server', '**/protocol/**', '**/protocol',
                '**/ai/**', '**/ai', 'node:*', ...NODE_BUILTINS, 'ws',
              ],
              message: 'shared 只允许依赖自身、engine 只读与 data JSON',
            },
          ],
        },
      ],
      'no-restricted-globals': [
        'error',
        ...SHARED_BANNED_GLOBALS.map((name) => ({ name, message: 'shared 必须是纯领域函数：无 DOM/Node/timer/crypto/Random' })),
      ],
      'no-restricted-syntax': ['error', ...RANDOM_SYNTAX],
    },
  },
  {
    // 服务端：Node 权威；可依赖 Node/ws/engine/ai/protocol/shared；禁 web、DOM、Math.random
    files: ['src/server/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['**/web/**', '**/web'], message: 'server 不得依赖 web 层' },
          ],
        },
      ],
      'no-restricted-globals': [
        'error',
        ...DOM_BANNED_GLOBALS.map((name) => ({ name, message: 'server 核心不得使用浏览器 DOM 全局' })),
      ],
      'no-restricted-syntax': ['error', ...RANDOM_SYNTAX],
    },
  },
  {
    // phase46 C2：纯远程 Web 层只依赖 protocol / shared/names / 静态 data JSON / 自身；
    // 禁 engine/ai/server、Node 内置、ws 与非白名单 shared 策略（旧内嵌生产路径已删除）。
    files: ['src/web/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: WEB_NODE_PATHS,
          patterns: [
            { group: ['**/engine/**', '**/engine', '**/ai/**', '**/ai', '**/server/**', '**/server'], message: 'Web 纯客户端不得依赖 engine/ai/server（phase46）' },
            { group: ['node:*'], message: 'Web 层不得依赖 Node 内置或 ws' },
            {
              group: ['**/shared/log', '**/shared/log.ts', '**/shared/log*', '**/shared/timeout-policy*', '**/shared/game-setup*', '**/shared/judge*'],
              message: 'Web 仅允许 shared/names 纯标签；日志/托管/游戏设置/判定叙事只在服务端',
            },
          ],
        },
      ],
    },
  },
  {
    // 纯客户端层（src/web/client/**）：无 DOM/window/document/网络/timer/storage/crypto/随机/Node，
    // 浏览器 API 只允许出现在 transport/、ui/、app.ts（由注入的 scheduler/clock/transport 提供）。
    files: ['src/web/client/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: WEB_NODE_PATHS,
          patterns: [
            { group: ['**/engine/**', '**/engine', '**/ai/**', '**/ai', '**/server/**', '**/server'], message: 'client 纯层不得依赖 engine/ai/server' },
            { group: ['node:*'], message: 'client 纯层不得依赖 Node 内置或 ws' },
            {
              group: ['**/shared/log', '**/shared/log.ts', '**/shared/log*', '**/shared/timeout-policy*', '**/shared/game-setup*', '**/shared/judge*'],
              message: 'client 纯层仅允许 shared/names 纯标签',
            },
            { group: ['**/web/transport/**', '**/web/transport', '**/web/ui/**', '**/web/ui', '**/web/app*', '**/web/remote-main*', '../transport/**', '../transport', '../ui/**', '../ui', '../app', '../app.ts', '../remote-main', '../remote-main.ts'], message: 'client 纯层不得依赖 transport/ui/app（方向只能 app → client）' },
          ],
        },
      ],
      'no-restricted-globals': [
        'error',
        ...[
          'window', 'document', 'navigator', 'location', 'localStorage', 'sessionStorage', 'Image', 'Audio',
          'fetch', 'XMLHttpRequest', 'Worker', 'WebSocket', 'requestAnimationFrame', 'cancelAnimationFrame',
          'performance', 'setTimeout', 'setInterval', 'clearTimeout', 'clearInterval', 'setImmediate',
          'queueMicrotask', 'crypto', 'process', 'Buffer', 'globalThis',
        ].map((name) => ({ name, message: 'client 纯层不得使用 DOM/浏览器/Node/定时器/随机全局（由注入依赖）' })),
      ],
      'no-restricted-syntax': ['error', ...RANDOM_SYNTAX],
    },
  },
);
