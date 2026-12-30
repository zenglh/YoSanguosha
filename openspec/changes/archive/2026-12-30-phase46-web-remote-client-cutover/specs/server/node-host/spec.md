# server/node-host Specification Delta

## MODIFIED Requirements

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
- **THEN** 归档事实只作历史；最终两种命令都经 Node 权威与 v2，旧嵌入入口与旧 re-export/HumanAgent 已删，无运行时切回开关

#### Scenario: 过渡有可强制执行的撤除口径

- **WHEN** 独立审查 phase46 交付
- **THEN** 除真实 Web 经同源 WS 驱动外，还必须证明 Web 生产 bundle/ESLint 无 engine/ai/server、旧嵌入胶水已删除；缺任一项不归档

#### Scenario: 最终产品只有远程路径

- **WHEN** 实施完成运行 `pnpm start`、`pnpm dev` 并审查入口与 bundle
- **THEN** 两者都经 Node 权威与协议 v2；浏览器 bundle 无 engine/ai/server，旧装配/HumanAgent/re-export 已删；不存在切回内嵌的配置

### Requirement: 必要依赖与 Node 构建类型边界

运行时与开发依赖 SHALL 保持 phase45 集合（`ws`；`esbuild/@types/node/@types/ws`），不新增框架、jsdom 或状态库。`pnpm build` MUST 同时构建 Web `dist/` 与无 DOM Node 检查后的 `dist-server/server.mjs`；新增 `start/preview/build:web/dev` 只组合现有工具，不放松 server 专用类型检查。

#### Scenario: 从零构建启动服务端 bundle

- **WHEN** 执行 `pnpm build`、`pnpm build:server`，再由 Node 24 启动 `dist-server/server.mjs` 或导入 `startLoopbackServer({port:0})`
- **THEN** Web 由 Vite 输出到 `dist/` 且通过模块边界，server 无 DOM 类型检查并由 esbuild 输出 `dist-server/server.mjs` 且 external ws；启动可握手 v2，产物互不覆盖且 ignored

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

### Requirement: 同源健康与只读静态托管（phase45 仅基础设施验收）

同一 loopback HTTP server SHALL 在产品入口以 `dist/` 为唯一默认静态根并继续提供只读 GET/HEAD、MIME/nosniff、缓存与路径逃逸防护；`/healthz` 报协议 v2，新增 `POST /api/bootstrap` 仅做启动凭据交换，其他 `/api/*` 404。源码树、任意目录与仓库外文件 MUST NOT 被默认托管；测试专用 `--static` 仍保留。

#### Scenario: 静态夹具可达

- **WHEN** 用真实 `dist/` 或 `--static` 临时夹具启动宿主，GET/HEAD `/`、哈希资产、素材、`/healthz`，并请求缺失与目录
- **THEN** 正常文件 200/HEAD 且 MIME/缓存/健康协议 2 正确，bootstrap 仅凭有效启动凭据响应；缺失或目录 404/403 不列目录，无 CORS 星号

#### Scenario: 路径穿越与越界全部拒绝

- **WHEN** 请求 `/../package.json`、编码 `..`/斜杠/反斜杠、NUL、绝对盘符、隐藏文件、目录、junction/符号链接出根及 POST/PUT
- **THEN** 无一返回根外/隐藏内容或符号链接目标，状态 400/403/404/405，不列目录不回显文件系统路径；真实产品只暴露构建产物

#### Scenario: 真实构建产物由产品宿主托管

- **WHEN** 在 `dist/` 已构建与缺失两种状态启动产品入口并请求 index、哈希资产、素材、越界路径与未知 API
- **THEN** 已构建时正常资源 200/HEAD 且协议 v2、bootstrap 可用；缺失时启动失败；越界/隐藏/目录/未知 API 拒绝且不回显路径
