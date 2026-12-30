# server/node-host Specification

## Purpose

phase45 的 Node 宿主与过渡边界：共享纯策略只有一份实现，旧 Web 入口照旧内嵌引擎、产品入口不在本批切换；依赖只新增 `ws` 与开发期 `esbuild`/Node 类型，server 用无 DOM 的独立类型检查构建，ESLint 按阶段落模块方向禁令。这里也钉住 loopback HTTP/WS 宿主的令牌、Origin/Host 校验、帧上限、失败关闭与资源回收，以及只对测试夹具验收的只读静态托管和未测边界的如实记录。

## Requirements

### Requirement: 共享纯策略单一来源与旧 Web 过渡兼容

`src/shared` SHALL 只承载从 `src/web` 原样搬出的 `log/names`、共享超时策略与模式/时限映射；旧 Web 入口 MUST 只 re-export 或委托同一实现，不得复制文案、fallback 或映射。共享模块 MUST 为无 DOM/Node/timer/crypto/Random/web/server 的纯领域函数，现有测试 MUST 不改断言继续通过；phase46 切换后才删除兼容出口。

#### Scenario: 日志与名称搬家零分叉

- **WHEN** 对 `shared/log` 与旧 `web/log` re-export、`shared/names` 与旧 `web/names` 分别调用同输入，运行原 `tests/web-logic.test.ts` 等叙事/标签测试
- **THEN** 导出的函数/类型保持可用，条目逐字逐 kind 一致，旧测试不做任何修改全过；源码搜索只有 shared 一份实现，web 文件只导出

#### Scenario: 超时策略与设置映射同源

- **WHEN** 旧 HumanAgent fake-timer 测试与新 RemoteHumanAgent 表驱动测试分别请求 11 类询问的 timeout/cancel fallback；旧 setup 测试与新 server 建局分别查 timer 毫秒/人数
- **THEN** 结果相同且两边实现均引用共享模块；`forcedFallback` 拼点/留牌值稳定排序与原测试逐例一致，不存第二份规则

### Requirement: 产品入口未切换的过渡边界

phase45 MUST NOT 把浏览器内嵌引擎的生产路径称为已替换或删除。`index.html`、`src/web/main.ts`、`table.ts` 等产品行为、样式、DOM、URL 设置、计时器、日志仍走现有本地 `Room/HumanAgent/AiAgent`；`pnpm dev` 仍只起 Vite，不配置强制远程代理；`pnpm build` 仍构建现有 Web，不把 `dist/` 产物接上 WS；phase45 MUST NOT 新增/执行产品 `pnpm start`，不得用临时开关长期保留双产品轨。同源静态服务本 change 仅由测试夹具或显式 CLI `--static <dir>` 验证，不自动指向仓库 `dist/`、不自动打开浏览器、不宣称当前页已由后端驱动。阶段完成后的切换、删除内嵌生产路径与 Web lint 禁令由 phase46 单独验收。

#### Scenario: phase45 完成后旧产品入口照常

- **WHEN** 实施完成运行现有 `pnpm dev`/`pnpm build`/`pnpm test` 并打开旧页面
- **THEN** Web 构建/测试照旧通过，页面仍可在浏览器内开完整局且不要求 Node WS；浏览器 bundle 仍含旧内嵌引擎是已知过渡事实；没有 `pnpm start` 或「已切换」说明，新增服务仅经 build:server/CLI/测试独立运行

#### Scenario: 过渡有可强制执行的撤除口径

- **WHEN** 独立审查 phase45 交付与之后 phase46 验收
- **THEN** phase45 只接受旧 Web 作为兼容回归、不算已切换；phase46 的完成条件必须包括真实 Web 经同源 WS 驱动、`src/web` 生产 import 不含 engine/ai、旧 embedded glue/HumanAgent 生产路径/re-export 不再使用，否则不归档 phase46

### Requirement: 必要依赖与 Node 构建类型边界

实现 SHALL 仅新增运行时 `ws` 与开发期 `esbuild`、`@types/node`、`@types/ws`，不得引 schema 框架、Web 框架/状态库或 jsdom。`tsconfig.server.json` MUST 为仅 ES2022、无 DOM 的 Node 检查；esbuild SHALL 产出 ignored `dist-server/server.mjs`。`pnpm build:server` MUST 先类型检查再产出可启动 Node 24 bundle；现有脚本命令与产品含义不变，`pnpm test` 自动纳入新测试。

#### Scenario: 从零构建启动服务端 bundle

- **WHEN** 安装锁定依赖后执行 `pnpm build:server`，再用 Node 24 启动 `dist-server/server.mjs` 或导入其 `startLoopbackServer({port:0})`
- **THEN** server 类型检查无 DOM 环境通过，bundle 自含 engine/ai/protocol/shared/data 且解析 external ws 成功；实际监听 loopback 并完成协议握手；`git status` 不含 dist-server 产物；旧 `pnpm build` 仍出旧 Web，两产物路径互不覆盖

#### Scenario: 依赖与脚本不越权

- **WHEN** 审查 `package.json`/lock/tsconfig/构建入口
- **THEN** 新运行时依赖只有 ws，dev 新依赖只有 esbuild 与所需类型；无 tsx/zod/前端框架/jsdom；phase45 未新增 start、未把 dev 改成远程产品入口；所有 server-only 文件在 Node tsconfig 内、无 DOM lib

### Requirement: ESLint 模块方向边界按阶段落地

本 change SHALL 用 ESLint 强制：protocol 纯且不依赖任何其他层；shared 仅自身/engine 只读/data；server 不依赖 web/DOM 且禁 `Math.random`；engine/ai 除原禁则外不得依赖 server/protocol/shared/Node 模块。`src/web` 对 engine/ai 的禁令与 bundle 纯净检查 MUST 留到 phase46，phase45 不破坏旧本地路径；规则须真实可被违例触发。

#### Scenario: 非法依赖被 lint 拦下

- **WHEN** lint 配置审查或在临时内存样例尝试 protocol 导入 engine、shared 导入 node:fs/timer、server 导入 web/DOM、engine/ai 导入 node:process/server/protocol
- **THEN** 各自命中禁止规则；合法的 protocol 自身、shared 导入 engine 枚举、server 导入 engine/ai/protocol/shared/ws 通过；现有代码全量 `pnpm lint` 绿

#### Scenario: Web 边界暂不误杀过渡路径

- **WHEN** phase45 全量 lint Web 现有 main/table/human-agent
- **THEN** 仍允许其对 engine/ai 的现有 import；phase46 才启用 `src/web` 禁 engine/ai/server 与 bundle 无 engine/AI 的验收，不在本 change 宣称已完成客户端隔离

### Requirement: loopback HTTP/WS 主机、随机令牌与 Origin/Host 校验

`startLoopbackServer` SHALL 只绑 `127.0.0.1`、默认端口 0 并返回实际端口/origin/随机令牌/close；令牌 MUST 由 `node:crypto` 生成且不进日志/查询串，只在 `hello.token` 提交。HTTP MUST 校验 Host；`/ws` 升级 MUST 校验路径、Host 与存在的 `Origin` 精确白名单，错 Origin 在升级前 403。错令牌/首包超时 MUST `UNAUTHENTICATED` 后关闭；无 Origin 原生连接仍须令牌。单机无账号/DB/TLS/公网范围，Godot/stdio 不在本期。

#### Scenario: 真 loopback WS 正常局与错误令牌

- **WHEN** 启动实际 HTTP/WS 服务于 port 0，用 Node 24 全局 WebSocket 以规范 Origin 和正确 token 握手 hello，再发 start 并用协议驱动至少一局 1v1；另一连接分别用错误/缺 token、无 Origin 错 token
- **THEN** 正常连接收到 server hello 与正确顺序 frames 并到 gameOver，端口为实际分配且仅绑定 loopback；错误 token 连接收 UNAUTHENTICATED 关闭且无 session/started/规则推进；无 Origin 的正确 token 测试客户端可连，无 Origin 错 token 不可

#### Scenario: Origin 与 Host 防护

- **WHEN** 尝试带 `Origin: http://evil.example`、相似前缀伪造 origin、错误 Host 的 WS 升级，以及缺 Origin/伪造 Host 的 HTTP 请求
- **THEN** 任一非法 Origin/Host 在到达协议/会话前被 HTTP 拒绝，不升级 WS、不生成 Room、不回 CORS 星号；合法规范 origin 与显式测试 allowlist 通过，服务端不把 token 写入任何响应/日志

### Requirement: 帧上限、失败关闭与资源回收

ws 适配 SHALL 设置 `maxPayload=65536`、只接受文本 JSON 帧与封闭 guard 允许的 v1 帧；超限帧、二进制帧、畸形 JSON、未知版本/类型必须拒绝并按协议错误/close code 关闭，不崩溃进程、不静默继续；每个已 hello 会话受 SessionHost 最大 8 会话、首包/空闲/finished TTL 与 Channel 出站上限约束。`close()` SHALL 取消并释放全部会话/timer、关闭 WS 与 HTTP listener 并等待资源释放，之后不再接受连接；单个坏连接不影响其他连接。真实网络性能、Windows 防火墙弹窗、杀软/签名不在本 change 实测范围，不宣称已解决分发。

#### Scenario: 超帧、二进制、畸形输入与恢复

- **WHEN** 真 WS 连接分别发送大于 65536 字节文本、二进制帧、坏 JSON、`v:2`、未知字段/类型，合法连接同时在线
- **THEN** 违规连接被错误码/WebSocket close（超限典型 1009、非法数据/策略关闭）清理且无未捕获异常/残留 session；合法连接继续完成自己的局

#### Scenario: 服务端关闭回收

- **WHEN** 有活动有限 timer、unlimited 局、未 hello 连接时调用 `close()`，fake 时钟推进后再试连接
- **THEN** 所有连接被关闭、所有 session dispose 无残留 timer/待答 Promise/队列，监听端口释放后拒绝新连接；`close()` 幂等不挂起

### Requirement: 同源健康与只读静态托管（phase45 仅基础设施验收）

同一 loopback HTTP server SHALL 提供 `GET /healthz` 与配置 `staticRoot` 下的只读静态服务（本 change 测试夹具，phase46 才指向真实 Web dist）。静态服务 MUST 只允许 GET/HEAD，`/` 映射 `index.html`、`/assets/**` 映射常规文件，正确 MIME；拒绝目录列举、隐藏文件、NUL、反斜杠、绝对盘符、`.`/`..` 段（含编码形式）、`path.resolve` 后越 root 与符号链接真实路径越 root；只解码一次，错误不回显绝对路径/栈；`index.html` 不缓存、哈希资产可长缓存。无上传、无任意文件 API、无 CORS `*`、无默认目录浏览器、不默认服务仓库任意目录。phase45 不提供应用 API，业务只在 `/ws`。

#### Scenario: 静态夹具可达

- **WHEN** 用临时 staticRoot（含 index.html、assets/app.js、图片/样式等）启动服务，GET/HEAD `/`、`/assets/app.js`、`/healthz`，GET 不存在文件与目录
- **THEN** 正常文件 200/HEAD 头正确、MIME/缓存头符合约定、healthz 返回健康；不存在或目录请求 404/403 不列举，无 token 需求也无 CORS 星号，旧产品未指向此夹具即非切换

#### Scenario: 路径穿越与越界全部拒绝

- **WHEN** 请求 `/../package.json`、`/%2e%2e/%2e%2e/package.json`、编码斜杠/反斜杠、`..\\`、带 NUL、绝对盘符路径，以及 staticRoot 内指向外部的符号链接文件；并尝试 POST/PUT
- **THEN** 无一返回根外内容或符号链接目标内容，分别 400/403/404/405；不列目录、不回显文件系统路径；测试只用本机回环真实 HTTP，不新增 jsdom

### Requirement: 测试、构建验证与未测边界如实记录

实施完成 MUST 保留现有 104 个测试文件与 1604 例的断言/行为并新增协议守卫、共享策略、fake clock/Scheduler 会话、真实引擎完整局、golden 对照、per-viewer 隐私扫描、真实 loopback WS/HTTP 黑盒测试；旧测试若因 import 迁移只允许 re-export 保持原样，不改期望掩盖回归。`pnpm lint && pnpm test`、`pnpm build`、`pnpm build:server` MUST 实际执行通过并记录文件/例数与 Node bundle 启动结果。计时/并发/规则测试 MUST 用注入 fake，不以真实长 sleep 撑时长；真实网络仅用短传输 smoke。不得声称已自动化覆盖 Windows 防火墙/签名分发、真实 WAN 延迟/大并发性能、Godot/stdio、真实浏览器远程客户端（phase46）或 owner 人工验收。

#### Scenario: phase45 交付门禁

- **WHEN** 实施者提交 phase45 代码与验证记录，审查者重跑
- **THEN** lint/test/build/build:server 全真实成功；原 104 文件断言未改且全过、新测覆盖协议 11 类 prompt/答案、时钟 30/60/120/unlimited、ack 起点、竞态、断线、重启、隔离、配额、golden、隐私、WS/HTTP 安全；真实 Node 24 bundle 启动打一局；未测边界明列，不把旧 Web 算作后端客户端
