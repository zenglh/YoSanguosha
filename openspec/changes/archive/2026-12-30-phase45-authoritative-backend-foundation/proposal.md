# Proposal

## Why

2026-12-30 owner 批准把单机三国杀改为「独立 Node 权威后端 + 多客户端」：浏览器与未来 Godot 都只是客户端，规则、随机源、牌局状态、超时托管、隐藏信息裁剪与对局日志只在后端。随后两份只读审查（`tmp/architecture-review-20261230/backend/report.md`、`web/report.md`）确认当前没有后端或线协议：`Room` 在浏览器内运行，`Room.notify` 等待表现层动画（`src/engine/room.ts:574-575`、`src/web/main.ts:351-365`），截止时间由浏览器 `HumanAgent` 的 `setTimeout` 裁定（`src/web/human-agent.ts:233-254`），日志脱敏依赖原始通知已进入同页内存（`src/web/log.ts:1291-1510`）。只把现有 `Notify` 或 `Room` 序列化会同时泄漏隐藏信息、让慢客户端拖住规则并产生两套规则。

本 change 是先落权威后端与协议，不切换产品入口。现有浏览器内嵌引擎继续可玩，是明确的临时过渡，不宣称 Web 已改为客户端。

## What Changes

1. **协议 v1 先行（`src/protocol`）**：纯 TypeScript DTO、常量、错误码与手写 `parseClientMessage` / `parseServerMessage` 守卫；零 engine/ai/web/server/Node/DOM 运行时依赖。11 类 prompt 对应 `Agent` 的全部 11 个方法；`CardView`、请求内 `optionId`、`PromptHint`、归一 `GameEvent`、`ViewerState`、`LogEntry`、`gameOver` 与错误码封闭定义。JSON fixtures 放 `protocol/fixtures/v1/`，未来 Godot 直接共用。v1 不实现 `resume`，但识别并以 `RESUME_UNSUPPORTED` 拒绝。
2. **只搬一份共享策略（`src/shared`）**：把现有纯函数 `names.ts`、`log.ts` 移入共享层，`src/web` 同名文件只做 re-export；把 `fallbackCardValue`、`forcedFallback`、各询问超时/取消 fallback 与模式人数/时限映射抽成共享策略，旧 `HumanAgent` 改为委托同一份表。不是复制两份。
3. **Node 会话权威（`src/server`）**：新增传输无关的 `SessionHost`、每连接一个 `GameSession`、`RemoteHumanAgent`、`OutboxPresenter`、`projectViewer` 与可注入 `Clock`/`Scheduler`。直接调用现有 `Room`、`Player`、`startSession`、`AiAgent({delayMs:0})`，不改规则、技能、AI 决策内容。建局必须复现服务端 seed、5+ 人先 `room.rng.pick` 选人类座位（即使指定 `seat` 也先消费）、2 人先后手抽取及 `startSession` 原有随机消费顺序。
4. **权威时钟与展示解耦**：`OutboxPresenter.onNotify` 当刻冻结 viewer 投影、日志并立即返回，不等待动画或客户端。每连接 `seq` 递增并跨重开延续；客户端 `ack` 只表示「前序已展示到可显示下一决策」，不参与结算。prompt 只在 `ackSeq >= dependsOnSeq` 后发出，发出时起算 deadline；有限档 30/60/120 秒到期由服务端执行原 fallback，`unlimited` 不设 timer。答案、超时、取消、重复/迟到与断线竞态由一个原子 settlement 路径裁决。
5. **按观察者白名单投影**：`ViewerState` 只含公开座位事实与观察者自己的手牌；对手手牌只给张数，未公开身份、牌堆顺序、观星牌、AI 内部状态、其他玩家的 prompt 永不出服务器。每个归一 `event` 内嵌当刻新构造的 `ViewerState`，所以 v1 首连 `started` + 有顺位的 `event/log` 足够更新牌桌，不依赖客户端重放猜规则。服务端日志复用搬入共享层的 `logEntries`，按真实人类 Player 生成 `{kind,text}[]`，客户端只渲染文本。
6. **Node 同源承载边界**：`node:http` 提供 `GET /healthz` 与只读静态文件（路径逃逸/目录列举/符号链接越界拒绝），`ws` 在 `/ws` 升级；默认只绑 `127.0.0.1`、端口 `0` 动态分配、每进程随机令牌只在 `hello.token` 提交、浏览器 `Origin` 与 `Host` 白名单、首包超时、64 KiB 帧上限、会话/出站上限。静态托管在 phase45 用测试夹具验收，不对当前 `dist` 做产品切换。单机无账号、数据库、云、反作弊。
7. **只新增必要依赖与构建面**：运行时 `ws`；开发期 `esbuild`（唯一编译/打包工具，不用 tsx）、`@types/node`、`@types/ws`。新增 `tsconfig.server.json`（无 DOM lib、Node types）、esbuild 打包到 ignored `dist-server/server.mjs`、`pnpm build:server` 与 `pnpm test:server`；现有 `pnpm dev`、`pnpm build`、`pnpm test`、`pnpm lint` 的命令名与产品入口不变，`pnpm test` 自动纳入新测试。ESLint 本 change 落地 protocol/shared/server 边界与 engine/ai 禁止依赖 server/protocol/node 模块；`web` 去 engine/ai 的硬禁令留到 phase46 切换时落地。

## Impact

- 规格与决策：新增本 change（proposal、design、protocol-v1 附录、tasks、3 个新 capability 的 ADDED delta）与 `docs/decisions/20261230-权威后端与多客户端架构.md`，更新 `docs/README.md` 决策索引一行。
- 实现阶段将新增 `src/protocol/**`、`src/shared/**`、`src/server/**`、`protocol/fixtures/v1/**`、`tests/protocol/**`、`tests/server/**`、`tsconfig.server.json`；移动 `names/log` 实现到 `src/shared` 并留 `src/web` re-export；最小调整 `src/web/human-agent.ts` 与 `src/web/setup.ts` 委托共享策略；修改 `package.json`、`pnpm-lock.yaml`、`eslint.config.js`、`.gitignore`。
- 引擎、AI 决策、技能、数据、现有测试断言与 Web 页面行为目标零改动。若实施发现 `Room` 现有校验入口不足，只允许在服务端调用引擎已导出的 `canSelectTarget` 等纯判据，不把规则复制到服务端。
- 当前文档任务只写规范与决策，没有安装依赖、创建实现文件或运行产品命令。

## Non-Goals

- **不在 phase45 切换 Web**：`index.html`、`src/web/main.ts`、`table.ts` 等仍走浏览器内 `Room/AiAgent/HumanAgent`；不新增 `pnpm start`，不把 `dist/` 改造成已接后端的产物，不改 UI 样式或交互。浏览器纯客户端改造、真实同源切换、删内嵌生产路径、Web lint 禁令、`pnpm dev` 代理与最终删除旧 re-export 全是 phase46。
- 不实现 Godot 客户端、stdio adapter、sidecar 打包、自带 Node runtime、代码签名或防火墙规则；只保证 `SessionHost/GameSession` 不依赖 `ws`/`http` 类型且协议是 JSON 文本帧，未来可薄适配。首期只交付 WS。
- 不实现续玩、`resume`、快照重放、多人类共享对局、观战、联机、账号、数据库、持久化、排行榜、反作弊、TLS/公网暴露、云部署、回放文件格式或性能基准。
- 不改规则、技能、AI 选择策略、随机流、初始手牌、身份胜负或击杀奖惩；不新增 jsdom、前端框架、schema 重库（zod/valibot）或 WebSocket 框架（socket.io 等）。
