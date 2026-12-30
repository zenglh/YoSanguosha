# Proposal

## Why

phase45 已交付并签收独立 Node 权威后端与协议 v1，但旧 Web 仍内嵌 `Room/AiAgent/HumanAgent`。它仍自己抽种子、裁隐藏信息、执行超时托管并等动画；`pnpm start` 不存在，`pnpm dev/build` 仍产出旧嵌入包。两套产品路径继续并存，就会有两份权威、两种计时与两套隐私边界。

phase46 把 Web 切成纯客户端并让同源 Node 成为产品入口，验收后删除浏览器内嵌引擎生产路径。用户刷新、关页或断线都结束本局并回设置；不续玩、不引入 Godot 或新界面风格。Web 现有的原位选牌、五谷公共区、终局重开、设置与倒计时都要保留。

## What Changes

1. **协议 v2，产品只跑 v2。** v1 规范明文冻结，加字段必须升版。实查 v1 缺四类 UI 事实：统一 `state-changed` 丢失逐动作节拍与五谷发放批次；`CardView.subcards` 只有 id，虚拟判定牌/出牌没有子牌牌面；`PlayerView` 没有距离/攻击范围；提示只有零散 `hint`，未知技能没有中文意图与选项标签。v2 保留 answer、请求级 `optionId`、ack 释放、服务端计时与完整 `ViewerState` 语义，补服务端生成的 `PromptView`、显式 ViewAs 计划和上述结构化字段。Web 不保留 v1 兼容分支。
2. **同源产品宿主与启动。** Node 同时托管构建后的 `dist/`（含 `public/assets` 到 `dist/assets`）和 `/ws`、`/healthz`、`POST /api/bootstrap`。`pnpm start` 只跑已构建产物，默认 `127.0.0.1:0`、自动开系统浏览器，也支持 `--port`、`--no-open`；`pnpm build` 一次产出 Web 与 server；`pnpm preview` 是同源无打开浏览器；`pnpm dev` 是一条命令起可重建重启的后端与带 HMR、代理 `/api/bootstrap` 与 `/ws` 的 Vite。过程不新增运行时或测试依赖。
3. **凭据与浏览器。** 进程生成的连接 token 只存在服务端与 `hello.token`，不进 URL、日志、存储或构建产物。CLI 打开的一次性启动链接只在 `#launch=` 携带短期一次性 launch ticket；页面在发任何请求前去掉片段，以同源 `POST /api/bootstrap` 换 token 并种 HttpOnly、SameSite=Strict 的按端口命名 cookie，供刷新重新取 token。保留 Host/Origin 精确白名单、无 CORS 通配、路径穿越防护；防跨源网页读取，不宣称防本机恶意进程或公网。
4. **Web 纯客户端分层。** 新建 `src/web/client/**` 纯状态层：DTO store、按 seq 回放与累计 ack、事件反馈、交互草稿、答案编码、ViewModel、显式 ViewAs 计划、五谷展示、技能/静态文案、设置与 URL；Node 直接单测。DOM 留在 `src/web/ui/**`，只读 ViewModel、只回调 id。`app.ts` 只做传输/回放/时钟绑定，`main.ts` 只做组装。删除 `HumanAgent/makePresenter/logEntries` 客户端调用、Web 的引擎候选与目标计算、Web Crypto 种子和 re-export。
5. **交互与计时不回退。** 出牌/目标、原位 ViewAs 与丈八、同源连环意图、装备槽、单牌即选、拼点确认、五谷延迟统一发放、观星草稿、选将/二选一、终局重开/更改设置、慢快节拍全部由 DTO 驱动。`queryTargets` 提供完整合法下一目标，不再信贪心首目标；页面只显示本地倒计时，不下发 fallback，不因本地到 0 改答案。断开即清队列、草稿、ticker，明示本局结束；重连只能开新局。
6. **切换、删除与验证。** 最终唯一产品入口是远程客户端；删除旧嵌入装配、`src/web/human-agent.ts`、`src/web/{log,names}.ts`、旧规则型请求/选牌模块与临时出口。ESLint 禁 `src/web/**` 导入 engine/ai/server/Node 及非纯标签 shared；纯层另禁 DOM/timer/crypto。Vite/Rollup 构建期拒绝 Web 模块图含 engine/ai/server。旧测试按价值迁移，不靠删断言；真实 `pnpm start` + Chromium 打完整 1v1/5 人并过 phase41–44 与断线回归。

## Impact

- 规范：新增本 change 的 `protocol-v2.md`、`design.md`、`tasks.md` 与协议 v2、同源产品宿主、Web 远程客户端、内嵌路径删除四个新 capability；MODIFY `server/node-host` 的 phase45 过渡条目。只在实现验收后同步主 spec、`CLAUDE.md` 与归档，当前不改。
- 预计实现面：`src/protocol/**`、`protocol/fixtures/v2/**`；`src/server/{presentation,http,transport,projection,session}/**` 与 `main.ts`；`src/shared/names.ts` 纯类型整理；`src/web/**` 重组；`package.json`、`vite.config.ts`、`eslint.config.js`、必要时 `tsconfig*.json`、新增 `scripts/dev.mjs`（及仅构建检查脚本）。不新增依赖。
- 测试：phase45 的 9 文件/109 例迁到 v2 且逐项保留；旧 Web 纯测与叙事测试迁到对应服务端/纯客户端新位置，真实引擎/AI/规则测试不动。新增 store/replay/交互/ViewModel/协议 fixture 消费与真实浏览器证据；基线以实施前实测的 `113 files / 1713 tests` 为准。
- **非目标**：Godot/stdio、自带 Node runtime、安装包/签名；resume/快照、多人类、观战、联机、账号、数据库、云、TLS/公网、反作弊；规则、技能、AI 决策、随机流、牌表/将池、玩法文案重写、新 UI 风格；`tmp` 探针不入产品依赖；真实 WAN/大并发性能与 Windows 防火墙不宣称已解。
