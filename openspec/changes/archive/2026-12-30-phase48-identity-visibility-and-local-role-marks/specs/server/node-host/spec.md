# server/node-host Specification

## Purpose

phase48 产品协议由 v2 升 v3：Node 宿主只接受封闭 guard 允许的 v3 帧（v1/v2 与未知版本拒绝），握手/健康报告 protocol 3，产品入口、依赖/构建与 ESLint 边界保持。

## MODIFIED Requirements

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
