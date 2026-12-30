# web/embedded-engine-removal Specification

## Purpose

phase46 的完成判据不是「远程客户端可玩」而是「唯一生产客户端已经是远程客户端」。浏览器内嵌引擎的装配、托管、日志/文案重导出和规则型 Web 模块必须在同一次切换中删除，测试、引擎与 AI 直驱只留 Node。

## ADDED Requirements

### Requirement: 唯一生产入口与旧路径删除

最终 `index.html → src/web/main.ts` SHALL 只创建同源 v2 传输与纯客户端；浏览器 MUST NOT 再运行 `startSession/Room/Player/AiAgent/HumanAgent`、浏览器随机种子、本地日志裁剪或规则目标计算。旧嵌入装配、`src/web/human-agent.ts`、`src/web/{log,names}.ts` 再导出及被替代的规则型请求/选牌模块 MUST 在同一 change 删除，不留开关或生产适配器。

#### Scenario: 旧路径不再存在

- **WHEN** 审查最终树、构建后的 dist JS 与实际运行页面
- **THEN** 旧模块及 import 为零，dist 只含纯客户端、协议/静态目录与样式；引擎/AI 只被后端 bundle、测试、自弈或明确 Node 工具导入；无 `?embed`、`LocalEngineConnection`、Vite dev 直内嵌可玩路径

### Requirement: 边界由工具强制

ESLint SHALL 对 `src/web/**` 禁 engine/ai/server/Node/非允许 shared 并在纯 `client/**` 禁 DOM、timer、random、crypto、storage；Vite/Rollup 构建 MUST 检查模块图，发现禁止模块即失败。规则探针 MUST 证明违例真实报错。

#### Scenario: 违例不能靠注释绕过

- **WHEN** 边界测试用虚拟探针导入 engine/AI/server、在纯层引用 window/setTimeout/crypto，或临时让 Web 依赖 engine 后构建
- **THEN** ESLint 命中 `no-restricted-imports/globals`，构建插件失败；正常纯层/decode/静态 JSON 导入通过，门禁不靠人工说明

### Requirement: 旧测试价值迁移不删弱

phase45 基线测试与旧 Web 纯层/叙事断言 SHALL 按归属迁移：规则/AI/日志文本保持不变；HumanAgent 超时/fallback、协议/服务端、Web 纯状态、真实引擎 UI 叙事均保留等价或更强断言。仅因协议明确退役的浏览器随机与 AI 等待文案可退出，并 MUST 在交付记录逐类说明替代测试。

#### Scenario: 迁移前后覆盖可审计

- **WHEN** 对照实施前基线 113 文件/1713 例与新测试树及迁移表
- **THEN** 未修改的规则/AI/黄金/隐私/loopback 测试仍通过；每类删除或改写的旧 Web 断言都有新位置和理由；无 `.only/.skip` 掩盖，无 jsdom 冒充真实浏览器

### Requirement: 真实产品浏览器验收

验收 MUST 从 `pnpm build` 产物启动真实 `pnpm start`，用真实浏览器经同源 WS 完成至少 1v1 与 5 人整局、胜与负终局、旧 phase41–44 交互、服务端真实 30 秒超时、不限时挂机、断线/后端停止/刷新/重连新局及三种视口回归，并保留可复核证据。纯函数、jsdom 或只测服务端不能代替。

#### Scenario: 端到端证据与门禁

- **WHEN** 实施者提交 phase46，独立审查复跑 `pnpm lint/test/build/build:server/test:server`、`pnpm start` 黑盒与浏览器矩阵
- **THEN** 命令全绿且证据含种子/视口/截图/DOM 状态/网络与控制台零未处理错误；完整局规则结果与服务端一致，断线后无后台续局或旧 UI 污染，未测 WAN/慢 socket/签名等如实列边界
