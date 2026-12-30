# server/node-host Specification

## Purpose

Node 权威宿主的基础与最终边界。phase45 建立共享纯策略单一来源、协议守卫、权威会话与 loopback HTTP/WS 宿主；phase46 起产品只运行纯 Web 客户端与 Node 权威后端，旧浏览器内嵌引擎生产路径已删除，Web/client/Vite/ESLint 边界已启用；phase48 起产品只运行协议 v3。这里保留依赖与 Node 无 DOM 构建边界、loopback 令牌/Origin/Host 校验、帧上限、失败关闭与资源回收，以及静态托管和未测边界的如实记录；产品入口、bootstrap 与开发代理的最终合同见 `server/product-host`，协议契约见 `protocol/wire-v3`，纯客户端与旧路径删除见 `web/remote-client`、`web/embedded-engine-removal`。

## Requirements

### Requirement: 共享纯策略单一来源与旧 Web 过渡兼容

`src/shared` SHALL 继续作为日志、名称、超时 fallback 与模式/时限映射的唯一实现。phase46 删除 `src/web/{log,names}.ts` 再导出与旧 `HumanAgent` 委托；Web 只可 import 无 engine 依赖的 `shared/names` 做静态标签，服务端/测试直接 import 其余 shared。共享模块仍无 DOM/Node/timer/crypto/Random。

#### Scenario: 日志与名称搬家零分叉

- **WHEN** 直接调用 shared `log/names` 并运行原日志/名称测试，扫描 Web 包与旧 Web 目录
- **THEN** 旧 re-export 与第二份实现不存在，日志条目逐字逐 kind 与 phase45 相同，Web 只共用其中纯标签，不打包日志/超时/设置策略

#### Scenario: 超时策略与设置映射同源

- **WHEN** shared fallback/映射测试、服务端 Remote/golden 与建局校验分别运行
- **THEN** 11 类 fallback、forced 排序、模式/时限与种子后继仍只有 shared 一份；`RemoteHumanAgent` 与测试直驱一致，Web 不再引用或重算这些策略

#### Scenario: 删除过渡出口后仍单源

- **WHEN** 搜索旧 Web re-export/HumanAgent 并运行 shared、服务端日志与 Web 标签测试
- **THEN** 旧出口不存在；日志/名称只有 shared 一份实现，超时 fallback 只由服务端 Remote 与测试引用，Web 包不含 shared/log 或 fallback

### Requirement: 产品入口未切换的过渡边界

phase45 的「产品不切换」边界 SHALL 由 phase46 切换结果取代：唯一生产入口 `pnpm start` 经同源 Node 产物服务纯 Web 客户端，旧浏览器内嵌引擎生产路径 MUST 删除。历史 phase45 归档只证明后端基础，不再描述最终产品；`pnpm dev` 亦经后端代理，不保留可玩的直内嵌路径或运行期双轨开关。

#### Scenario: phase45 完成后旧产品入口照常

- **WHEN** 查阅归档 phase45 记录，并检查 phase46 最终树的 `pnpm start` 与 `pnpm dev`
- **THEN** 归档事实只作历史；最终两种命令都经 Node 权威与 v3，旧嵌入入口与旧 re-export/HumanAgent 已删，无运行时切回开关

#### Scenario: 过渡有可强制执行的撤除口径

- **WHEN** 独立审查 phase46 交付
- **THEN** 除真实 Web 经同源 WS 驱动外，还必须证明 Web 生产 bundle/ESLint 无 engine/ai/server、旧嵌入胶水已删除；缺任一项不归档

#### Scenario: 最终产品只有远程路径

- **WHEN** 实施完成运行 `pnpm start`、`pnpm dev` 并审查入口与 bundle
- **THEN** 两者都经 Node 权威与协议 v3；浏览器 bundle 无 engine/ai/server，旧装配/HumanAgent/re-export 已删；不存在切回内嵌的配置

### Requirement: 必要依赖与 Node 构建类型边界

运行时与开发依赖 SHALL 保持 phase45 集合（`ws`；`esbuild/@types/node/@types/ws`），不新增框架、jsdom 或状态库。`pnpm build` MUST 同时构建 Web `dist/` 与无 DOM Node 检查后的 `dist-server/server.mjs`；新增 `start/preview/build:web/dev` 只组合现有工具，不放松 server 专用类型检查。

#### Scenario: 从零构建启动服务端 bundle

- **WHEN** 执行 `pnpm build`、`pnpm build:server`，再由 Node 24 启动 `dist-server/server.mjs` 或导入 `startLoopbackServer({port:0})`
- **THEN** Web 由 Vite 输出到 `dist/` 且通过模块边界，server 无 DOM 类型检查并由 esbuild 输出 `dist-server/server.mjs` 且 external ws；启动可握手 v3，产物互不覆盖且 ignored

#### Scenario: 依赖与脚本不越权

- **WHEN** 审查 `package.json`/lock/tsconfig/构建入口
- **THEN** 运行时仍只有 ws，dev 未新增框架/jsdom/状态库；start/preview/build:web/dev 只组合既有工具，server-only 文件仍在无 DOM Node 配置内

#### Scenario: 一次构建两产物

- **WHEN** 执行 `pnpm build` 与 `pnpm build:server`
- **THEN** Web 产物由 Vite 输出且通过模块边界，server 由无 DOM tsc + esbuild 输出，二者互不覆盖；依赖清单与锁文件无新增包，脚本可独立复跑

### Requirement: ESLint 模块方向边界按阶段落地

phase46 SHALL 启用 `src/web/**` 禁止 engine/ai/server/Node 与非纯标签 shared 的规则，并对纯客户端层另禁 DOM、timer、crypto、存储与随机。其余 protocol/shared/server/engine/ai 禁令保持；规则 MUST 由探针证明真实触发，不能靠 ignore 或注释绕过。

#### Scenario: 非法依赖被 lint 拦下

- **WHEN** lint 配置审查或边界测试在内存样例尝试 protocol 导入 engine、shared 导入 node/timer、server 导入 web/DOM、engine/ai 导入 node/server/protocol/shared
- **THEN** 各自命中禁止规则；合法 protocol 自身、shared 导入 engine 只读、server 导入 engine/ai/protocol/shared/ws 通过

#### Scenario: Web 边界暂不误杀过渡路径

- **WHEN** phase46 全量 lint 与 ESLint API 探针检查最终 Web
- **THEN** phase45 的 Web 豁免已移除；Web 导入 engine/ai/server/Node/非纯标签 shared 或纯层引用 DOM/timer/crypto 均被拒，合法 protocol/shared names/静态 JSON 通过；该场景名保留用于对照旧过渡豁免不再存在

### Requirement: loopback HTTP/WS 主机、随机令牌与 Origin/Host 校验

`startLoopbackServer` SHALL 只绑 `127.0.0.1`、默认端口 0 并返回实际端口/origin/随机令牌/close；令牌 MUST 由 `node:crypto` 生成且不进日志/查询串，只在 `hello.token` 提交（产品 Web 经同源 `POST /api/bootstrap` 以一次性 launch ticket 或按端口 cookie 换取内存 token 的流程见 `server/product-host`）。HTTP MUST 校验 Host；`/ws` 升级 MUST 校验路径、Host 与存在的 `Origin` 精确白名单，错 Origin 在升级前 403。错令牌/首包超时 MUST `UNAUTHENTICATED` 后关闭；无 Origin 原生连接仍须令牌。单机无账号/DB/TLS/公网范围，Godot/stdio 不在本期。

#### Scenario: 真 loopback WS 正常局与错误令牌

- **WHEN** 启动实际 HTTP/WS 服务于 port 0，用 Node 24 全局 WebSocket 以规范 Origin 和正确 token 握手 hello，再发 start 并用协议驱动至少一局 1v1；另一连接分别用错误/缺 token、无 Origin 错 token
- **THEN** 正常连接收到 server hello 与正确顺序 frames 并到 gameOver，端口为实际分配且仅绑定 loopback；错误 token 连接收 UNAUTHENTICATED 关闭且无 session/started/规则推进；无 Origin 的正确 token 测试客户端可连，无 Origin 错 token 不可

#### Scenario: Origin 与 Host 防护

- **WHEN** 尝试带 `Origin: http://evil.example`、相似前缀伪造 origin、错误 Host 的 WS 升级，以及缺 Origin/伪造 Host 的 HTTP 请求
- **THEN** 任一非法 Origin/Host 在到达协议/会话前被 HTTP 拒绝，不升级 WS、不生成 Room、不回 CORS 星号；合法规范 origin 与显式测试 allowlist 通过，被拒请求的响应与服务端日志不含 token（合法 `POST /api/bootstrap` 换取仅按 `server/product-host` 返回 token）

### Requirement: 帧上限、失败关闭与资源回收

ws 适配 SHALL 设置 `maxPayload=65536`、只接受文本 JSON 帧与封闭 guard 允许的 v3 帧（v1/v2 与未知版本拒绝）；超限帧、二进制帧、畸形 JSON、未知版本/类型必须拒绝并按协议错误/close code 关闭，不崩溃进程、不静默继续；每个已 hello 会话受 SessionHost 最大 8 会话、首包/空闲/finished TTL 与 Channel 出站上限约束。`close()` SHALL 取消并释放全部会话/timer、关闭 WS 与 HTTP listener 并等待资源释放，之后不再接受连接；单个坏连接不影响其他连接。真实网络性能、Windows 防火墙弹窗、杀软/签名不在本 change 实测范围，不宣称已解决分发。

#### Scenario: 超帧、二进制、畸形输入与恢复

- **WHEN** 真 WS 连接分别发送大于 65536 字节文本、二进制帧、坏 JSON、`v:1`、`v:2`、未知字段/类型，合法连接同时在线
- **THEN** 违规连接被错误码/WebSocket close（超限典型 1009、非法数据/策略关闭）清理且无未捕获异常/残留 session；合法连接继续完成自己的局

#### Scenario: 服务端关闭回收

- **WHEN** 有活动有限 timer、unlimited 局、未 hello 连接时调用 `close()`，fake 时钟推进后再试连接
- **THEN** 所有连接被关闭、所有 session dispose 无残留 timer/待答 Promise/队列，监听端口释放后拒绝新连接；`close()` 幂等不挂起

### Requirement: 同源健康与只读静态托管（phase45 仅基础设施验收）

同一 loopback HTTP server SHALL 在产品入口以 `dist/` 为唯一默认静态根并继续提供只读 GET/HEAD、MIME/nosniff、缓存与路径逃逸防护；`/healthz` 报协议 v3，新增 `POST /api/bootstrap` 仅做启动凭据交换，其他 `/api/*` 404。源码树、任意目录与仓库外文件 MUST NOT 被默认托管；测试专用 `--static` 仍保留。

#### Scenario: 静态夹具可达

- **WHEN** 用真实 `dist/` 或 `--static` 临时夹具启动宿主，GET/HEAD `/`、哈希资产、素材、`/healthz`，并请求缺失与目录
- **THEN** 正常文件 200/HEAD 且 MIME/缓存/健康协议 3 正确，bootstrap 仅凭有效启动凭据响应；缺失或目录 404/403 不列目录，无 CORS 星号

#### Scenario: 路径穿越与越界全部拒绝

- **WHEN** 请求 `/../package.json`、编码 `..`/斜杠/反斜杠、NUL、绝对盘符、隐藏文件、目录、junction/符号链接出根及 POST/PUT
- **THEN** 无一返回根外/隐藏内容或符号链接目标，状态 400/403/404/405，不列目录不回显文件系统路径；真实产品只暴露构建产物

#### Scenario: 真实构建产物由产品宿主托管

- **WHEN** 在 `dist/` 已构建与缺失两种状态启动产品入口并请求 index、哈希资产、素材、越界路径与未知 API
- **THEN** 已构建时正常资源 200/HEAD 且协议 v3、bootstrap 可用；缺失时启动失败；越界/隐藏/目录/未知 API 拒绝且不回显路径

### Requirement: 测试、构建验证与未测边界如实记录

实施完成 MUST 保留现有 104 个测试文件与 1604 例的断言/行为并新增协议守卫、共享策略、fake clock/Scheduler 会话、真实引擎完整局、golden 对照、per-viewer 隐私扫描、真实 loopback WS/HTTP 黑盒测试；旧测试若因 import 迁移只允许 re-export 保持原样，不改期望掩盖回归。`pnpm lint && pnpm test`、`pnpm build`、`pnpm build:server` MUST 实际执行通过并记录文件/例数与 Node bundle 启动结果。计时/并发/规则测试 MUST 用注入 fake，不以真实长 sleep 撑时长；真实网络仅用短传输 smoke。不得声称已自动化覆盖 Windows 防火墙/签名分发、真实 WAN 延迟/大并发性能、Godot/stdio、真实浏览器远程客户端（phase46）或 owner 人工验收。

#### Scenario: phase45 交付门禁

- **WHEN** 实施者提交 phase45 代码与验证记录，审查者重跑
- **THEN** lint/test/build/build:server 全真实成功；原 104 文件断言未改且全过、新测覆盖协议 11 类 prompt/答案、时钟 30/60/120/unlimited、ack 起点、竞态、断线、重启、隔离、配额、golden、隐私、WS/HTTP 安全；真实 Node 24 bundle 启动打一局；未测边界明列，不把旧 Web 算作后端客户端
