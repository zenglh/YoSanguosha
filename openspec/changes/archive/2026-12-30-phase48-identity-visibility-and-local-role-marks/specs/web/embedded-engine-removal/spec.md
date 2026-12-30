# web/embedded-engine-removal Specification

## Purpose

phase48 产品传输升 v3；唯一生产入口仍是同源 Node 权威 + 纯远程 Web 客户端，旧内嵌引擎路径继续不存在，边界不变。

## MODIFIED Requirements

### Requirement: 唯一生产入口与旧路径删除

最终 `index.html → src/web/main.ts` SHALL 只创建同源 v3 传输与纯客户端；浏览器 MUST NOT 再运行 `startSession/Room/Player/AiAgent/HumanAgent`、浏览器随机种子、本地日志裁剪或规则目标计算。旧嵌入装配、`src/web/human-agent.ts`、`src/web/{log,names}.ts` 再导出及被替代的规则型请求/选牌模块 MUST 在同一 change 删除，不留开关或生产适配器。

#### Scenario: 旧路径不再存在

- **WHEN** 审查最终树、构建后的 dist JS 与实际运行页面
- **THEN** 旧模块及 import 为零，dist 只含纯客户端、协议/静态目录与样式；引擎/AI 只被后端 bundle、测试、自弈或明确 Node 工具导入；无 `?embed`、`LocalEngineConnection`、Vite dev 直内嵌可玩路径
