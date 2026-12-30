# Design

基线 `7ca564b`（2026-12-30，phase45 已归档，工作区干净）。现状口径：`pnpm lint/test/build/build:server/test:server` 绿，113 test files / 1713 tests；旧 `pnpm dev` 是 Vite 直跑 `index.html → src/web/main.ts`，仍有浏览器内嵌引擎、无 `start`。本文件是实施合同，不表示任何实现或验证已完成。

## 1. 一个 change，内部分段切换

**只立 `phase46-web-remote-client-cutover` 一个 change。** 不另立 phase47：切换、删旧路径、Web lint/bundle 门禁必须同一验收，半程停止就会留下双轨。工作可按三个可交接段推进，但只有最终全部完成才算 phase46：

| 段 | 产出 | 可独立验证 | 退出条件 |
|---|---|---|---|
| A 后端契约 | 协议 v2、服务端投影/叙事/事件字段、同源 bootstrap 与产品宿主、build/start/dev 基础 | 协议/服务端/真实 loopback 测；旧嵌入 Web 在 A 段仍可留作过渡回归 | v2 后端能独立跑完整局；不宣称产品已切 |
| B 纯客户端 | `src/web/client/**` store/replay/交互/ViewModel 及 Node 单测 | protocol v2 fixtures + 假 transport + fake clock 全绿 | 11 类 prompt/全部旧 UX 状态可纯函数覆盖 |
| C 切换删除 | DOM 改吃 ViewModel、新 `app/main`、删旧路径与 shim、lint/bundle 门禁、真实浏览器全回归 | `pnpm start` 真产品页 | 无旧内嵌生产路径；否则不归档 |

A/B 可并行，但 C 是原子 cutover：不保留长期 `LocalEngineConnection`、`?embed=1`、环境开关双后端。**准备期约定：A/B 只新增 `src/web/client/**`、`src/web/transport/**`、`src/web/ui/**` 新文件与新 Node 测试，旧 `src/web/{main,table,...}.ts` 原样保留；`package.json` 的 `build/dev/preview` 与 Vite 边界插件、全 Web ESLint 禁令不在 A/B 提前启用，旧嵌入产品继续可构建回归。** Table 新渲染器与新 `main` 在 C 同组接通删除；回滚靠版本历史，不靠保留运行时双轨。旧 `pnpm dev` 若在运行，切 `dev` 脚本前由实施者提示停旧进程；新 dev 用明确的 5173 严格端口，失败不抢端口。

## 2. 实查缺口：为什么必须 v2

逐项以当前代码为准：

| 旧 UX 所需事实 | phase45 实际 | 结论 |
|---|---|---|
| AI 快速产出时旧 `HOLD_MS` 逐动作节拍、五谷批次抑制 | `events.ts` 把 `CardsDrawn/Discarded/Obtained/EquipChanged/DelayedTrick*/Nullified/...` 全归 `state-changed`，原通知类别丢失；`grace` 的普通 `CardsObtained(amazing_grace)` 与余牌也无法和普通获得区分 | `state-changed` 增 `motion`；`grace-distribution` 标明不逐张呈现 |
| 虚拟延时锦囊判定区、中央虚拟牌回退子牌图 | `CardView.subcards` 只有 id；旧 Table 用 `player.room.getCard(id)`；Client 无 Room/牌堆 | 增展示用 `subcardViews`，服务端从权威 Room 投影 |
| 座位悬停「距离 X · 你的攻击范围 Y」 | `PlayerView` 无距离/范围 | 服务端投影 `distanceFromViewer/viewerAttackRange` |
| 判定中央浮层文案 | 事件只有结构字段；旧客户端调共享 `describeJudge`，该函数依赖 engine 运行时枚举 | `judge-finished.verdict` 服务端生成 |
| 543 行询问意图与提示 | `hints.ts` 是有限白名单，`huangtian/jijiu/luoshen` 等上下文缺；客户端 `request.ts askText` 依赖 engine 类型与规则理由字符串，Godot 无法共用 | 服务端产 `PromptView.banner/tone`；结构化 hint 补全，仅作数据 |
| 选项中文标签、active skill 名 | `choices` 是原始 key、`activeSkills` 仅 key | `view.choiceLabels`、`activeSkills[].label` 服务端给；目录详情仍静态 JSON |
| 单牌即选/不可取消等交互政策 | 客户端 `card-plans.instantSubmit` 与 `selection.cancelEnabledFor` 按 reason/kind 猜 | `PromptView.singleClick/cancelAllowed` 服务端给；answer 仍二次校验 |
| 原位 ViewAs/丈八/连环识别 | `card-plans` 猜 `id<0`、`subcards`、`viewAsSkill??'Spear'`、`recast` 编码 | `PlayCandidate.viewAs{skill,intent,sourceCardIds}` 规范化；不再反推引擎编码 |

不选「继续用 v1，把叙事留在 Web」：距离、节拍类别、子牌牌面和批次标记仍要靠回读 engine 或丢功能；提示措辞会和未来 Godot 分叉。不选「v1 增可选字段」：违反已签主 spec。v2 核心状态机/答案零重写，成本集中在 DTO/守卫/fixtures/投影与测试迁移，可控。

## 3. 目标依赖与职责

```
┌──────────────────────── 浏览器（唯一 Web 产品，无 Room/AI） ─────────────────────────┐
│ main.ts 组装 → app.ts（绑定传输/回放/计时；不含规则）                                   │
│   ├─ transport/ws.ts：同源 bootstrap、WebSocket、JSON 收发、epoch                       │
│   ├─ client/store.ts + replay.ts：服务端真相、seq 队列、展示水位/ack、prompt/outcome     │
│   ├─ client/playback.ts + interaction.ts + plans.ts + answers.ts + timers.ts            │
│   │    纯 reducer/selectors：动画反馈、草稿、ViewAs、optionId 编码、倒计时显示              │
│   ├─ client/view-model.ts：store+本地 UI态+静态目录 → Table/Chooser/Guanxing VM            │
│   └─ ui/{table,guanxing,tooltip,debug,stage}.ts：只写 DOM、发 intent(ids)                  │
└─────────────────────────────────── WS /ws + POST /api/bootstrap ─────────────────────┘
                                  Node 单进程（dist-server）
  transport/ws-adapter + http/{static,bootstrap} + main CLI（唯一懂 TCP/HTTP/ws/fs/opener）
      │ SessionHost/GameSession（不改规则；改用 v2 presenter）
      ▼
  OutboxPresenter → projectViewer/events + shared/log（唯一日志/裁剪）
  RemoteHumanAgent → prompt projection + presentation/prompt-view + request option map + deadline
      ▼
  src/engine + src/ai（零改动；仅后端/测试直驱）
```

| 层 | 允许 | 禁止 |
|---|---|---|
| `src/protocol/**` | 自身、ES 标准库 | 维持 phase45 全部纯度禁令 |
| `src/shared/**` | 自身、engine 只读类型、data JSON | 维持禁令；`names.ts` 改到不 import engine 任何类型/Runtime，供服务端日志与 Web 纯标签共用 |
| `src/server/**` | Node、ws、engine/ai/protocol/shared | 不 import web；不复制规则/AI/托管；新增 presentation 仅消费已投影 DTO |
| `src/web/client/**` | protocol 类型/纯值、`shared/names.ts`、自身、静态 JSON（经 info）；ES 标准库 | engine/ai/server/node/shared 其他文件、DOM/window/document、`fetch/WebSocket/localStorage/performance/setTimeout/setInterval/crypto/Math.random`（由 ESLint 与 Node 单测保证） |
| `src/web/transport/**`、`app.ts`、`ui/**` | 浏览器 API、protocol 类型/guard、client、shared/names、静态 JSON/CSS | engine/ai/server/node、`HumanAgent`、`logEntries`、`Room/Player/Card` 运行时、WebCrypto 种子、目标合法计算 |

`src/web/**` lint 禁 `**/engine/**`、`**/ai/**`、`**/server/**`、`node:*`/Node 内置、`ws`、`**/shared/log*`、`**/shared/timeout-policy*`、`**/shared/game-setup*`；仅放行 `src/shared/names.ts`。测试仍可 import engine/AI（Node 直驱只留测试/自弈/后端）。Vite build 插件在 `generateBundle` 查每个 chunk 的模块 id，发现 `src/engine|ai|server` 或 `node:` 即失败；`pnpm build` 不使用旧嵌入入口。

## 4. 协议 v2 与服务端补齐

规范形状见 [protocol-v2.md](protocol-v2.md)。实施落点：

- `src/protocol/types.ts`/`guard.ts`：版本升 2；加 `SubcardView/CardView.subcardViews`、`ViewerState.viewerAttackRange`、`PlayerView.distanceFromViewer`、`PlayCandidate.viewAs`、`activeSkills[].label`、`PromptView`、`state-changed.motion`、`judge-finished.verdict`。`v2` 仍封闭；`prompt.view` 校验 tone、非空长度上限、choiceLabels 与 choices 对齐、`viewAs.sourceCardIds` 非空/不重复/≤256；`subcardViews` 不得嵌套无限递归。`Answer`、`ClientMessage` 控制形状不变。旧 v1 解析器不保留双后端；phase45 非法/合法样例全部迁成 v2 断言并加新非法例。
- `src/server/projection/viewer.ts`：`projectCard(card, resolve?)` 仅在 cards 有子牌且解析到实体时填 `subcardViews`（五键）；`projectViewer` 对 `viewerAttackRange`、存活非本人 `distanceFromViewer` 调引擎读值。所有生成路径（viewer/events/hints/prompts）用同一函数；影子对象永不保留引用。新增隐私测试：对手手牌/牌堆/未公开子牌不进子牌牌面，距离非隐藏但只给派生值。
- `src/server/projection/events.ts`/`outbox.ts`：`state-changed` 路由显式分派 13 个 motion；`grace-distribution` 只给 `CardsObtained(skill==='amazing_grace')` 与 `PoolLeftover`；`judge-finished.verdict` 在服务端调共享 `describeJudge`（可把该纯函数抽到无 engine runtime 依赖的 shared 子模块，日志与事件同一函数）。日志仍原 `logEntries` 输出，不重写旧文案。
- `src/server/projection/hints.ts`：保留白名单，补齐旧 UI 所需公开 context（至少 select-cards `huangtian.beneficiary`；invoke-skill `jijiu/huangtian/songwei.beneficiary`、`luoshen.phase` 及现有调用点矩阵）；未知仍 `{}`，绝不 raw 透传。测试按 `(kind,reason/skill)` 对照 engine 实际请求字段，不靠报告宣称。
- 新增 `src/server/presentation/prompt-view.ts`：纯函数从**投影后的** prompt/公开玩家名/静态目录产 `PromptView` 与 `choiceLabels/activeSkills.label`。旧 `src/web/request.ts askText` 的 `mine=true` 文案分支迁此并改成读 DTO（如 `purpose/subjectSeat/context.kind/reason/skill/hint`），旧测试中人类可操作 45 条场景迁为服务端表驱动；等待 AI 的 `tone:'wait'` 分支不迁（AI prompt 从不下发，新客户端用本地事件回放呈现实际动作，不伪造 AI 在想什么）。未知技能/原因走通用中文句；`general-selection` 选项标签为武将名；`singleClick/cancelAllowed/panelTitle` 计算只依主 prompt 字段。该模块只输出字符串/有限枚举，不进任何 `Player/Card/Room/data` 原对象。
- `RemoteHumanAgent`：11 个方法建完 v1 语义的投影字段后调用 presentation；optionId→权威对象表不变。`GameSession`/`OutboxPresenter` 的计时、seq、restart、dispose 零语义改动。测试应断言提示呈现不含 `data/detail` 秘密标记、观星牌只在本人 prompt、active skill label 是目录中文。

## 5. 同源产品宿主、构建与开发

### 5.1 脚本

| 命令 | 目标语义 |
|---|---|
| `pnpm build` | `pnpm build:web && pnpm build:server`；Web 出 `dist/`（含 `public/assets` 复制），server 仍出 ignored `dist-server/server.mjs` |
| `pnpm build:web` | 新拆出的 `tsc --noEmit && vite build`（带客户端模块边界插件）；`build:server` 保持现有 Node tsc + esbuild |
| `pnpm start` | `node dist-server/server.mjs` 产品默认；同源托管 `dist/` + `/ws`；默认 `127.0.0.1:0`、有终端时自动开系统浏览器 |
| `pnpm preview` | 同源启动但不自动开浏览器（`--no-open`），不做 Vite 静态预览也不再是独立产品 |
| `pnpm dev` | `node scripts/dev.mjs`：一条命令起自动重建/重启的 Node 后端 + Vite HMR；不新增并发/重启依赖 |
| 既有 `lint/test/test:watch/test:server` | 保留；`test:server` 仍 protocol/shared/server，新增服务端呈现/宿主测试也归此 |

`start` 不隐式 build。缺 `dist/index.html` 或 `dist-server/server.mjs` 时启动前明确报错并 exit 非零；不服务源码目录、不默认 `--static` 到仓库外。`--static <dir>` 保留测试覆盖；产品默认根由入口传 `dist` 绝对 realpath。`--port 0` 动态；`--port 4173` 显式冲突 `EADDRINUSE` 报可读错误退出，不静默换端口。`--no-open` 禁止 opener；自动打开仅 ready 后调用系统 opener（Windows `cmd /c start` 参数隔离、macOS `open`、Linux `xdg-open`），失败只 stderr 提示手工打开，不把连接 token 写 stderr。多实例默认各随机端口独立；不共享会话/端口状态。

### 5.2 同源凭据

- 进程启动生成两类 256-bit 随机值，都由 `node:crypto.randomBytes(32).toString('base64url')`：`SessionHost` 连接 token（只进 `hello.token`）；`launchTicket`（短期、一次性，TTL 建议 5 分钟）。CLI 自动打开/`--no-open` 打印的 URL 为 `http://127.0.0.1:<port>/#launch=<ticket>`。**连接 token 不进 URL、终端日志、stderr、DOM、localStorage/sessionStorage、静态文件、Referer 或 WebSocket 查询串。** launch ticket 是启动凭据不是连接 token，只放不发 HTTP 的 fragment。
- 页面入口同步函数：读 `location.hash` 的 `#launch=` → 立即 `history.replaceState` 去掉 fragment → `POST /api/bootstrap`（JSON `{ticket?}`）→ 响应仅 `{v:2, token}`，只在闭包/内存；无 ticket 时凭已有 HttpOnly cookie 再取 token（刷新用）。页面不写 URL/storage。失败显示启动凭据失效/服务不可达的字面提示，不自动无限重试。
- `POST /api/bootstrap`：校验 Host 白名单；`Origin` 必须存在且精确等于当前产品/显式 dev 页 origin（不放 `*`、不做前缀）；写 `Cache-Control: no-store`、`Vary: Origin`；无任何 CORS 头。ticket 对比常量时间，成功即消费并种 cookie `sgs_boot_<serverPort>=<random32B>`（HttpOnly; SameSite=Strict; Path=/），cookie 只作重新 bootstrap 的浏览器会话凭据，不等于 token。只有有效 ticket 或有效 cookie 才回 token；否则 401 JSON 无细节。每次进程重启全部失效。按端口命名 cookie 避免 127.0.0.1 多实例互相覆盖。无 ticket/cookie 的本地 curl 不能拿 token；本机恶意进程读自己进程内存、浏览器调试端口或偷 HTTP 明文不在威胁模型。
- 保留 phase45 全部 WS/HTTP 防护：只绑 `127.0.0.1`、Host 精确、升级 `/ws` Origin 精确 allowlist、无 Origin 原生客户端仍须 token、首包 5s、64KiB、会话/TTL/出站上限不变。`/healthz` 返回 `{status:'ok',protocol:2,...}`；`/api/bootstrap` 是唯一新增应用 HTTP 端点，其他 `/api/*` 404。静态仍只 GET/HEAD、index no-store、路径/符号链接逃逸拒绝；真实 Web 资源都落 `dist/assets/**`（`public/assets` 经 Vite 复制；源码硬编码 `/assets/...` 不改基址）。

### 5.3 `pnpm dev`

- `scripts/dev.mjs` 只用 Node 24 内置 + 已装 `esbuild`/`vite`。用 esbuild `context({entryPoints:['src/server/main.ts'], bundle:true, platform:'node', format:'esm', target:'node24', external:['ws'], outfile:'tmp/dev-server/server.mjs'})` watch；每次 rebuild 成功重启后端子进程，失败保留旧进程并 stderr 报错；旧子进程退干净再起，Windows 用可用的子进程终止/等待，不遗留孤儿。
- 后端监听动态 `127.0.0.1:0`、显式只允许 dev 页 origin `http://127.0.0.1:5173`；通过内部 stdout/环境传回实际端口与 launch ticket，不写普通日志/token。Vite 由 dev 脚本同进程 API 或子进程以 `host=127.0.0.1, port=5173, strictPort:true` 启动；代理 `/api/bootstrap`、`/ws`（`ws:true`）到该动态后端，保持浏览器 `Origin`/`Host` 精确匹配（不设 `changeOrigin:true` 伪造）。`vite.config.ts` 从 dev 注入的进程内/环境 `SGS_BACKEND_ORIGIN` 读 target，仅 dev 使用。
- `pnpm dev` 输出 Vite 页 URL（fragment 可含一次性 ticket）与简短提示；不自动抢端口；5173 被占（例如旧 dev）直接失败说明先停旧进程。浏览器拿 Vite 页面的 HMR；后端 TS 改动触发重建重启，现有 WS 断开后页面显示「连接已断开，本局结束」，刷新/新局即可，不做热恢复。`pnpm dev` 不是生产入口；生产用 `pnpm build && pnpm start`。

## 6. Web 目标模块（文件级）

| 现文件/职责 | 目标归属与处理 |
|---|---|
| `src/web/main.ts` 1449 行装配/状态/presenter/DOM/计时 | 缩为 ~50 行 `main.ts`：读 DOM、设置初始 setup/ticket、实例化 `App`。新 `app.ts`（~250–350 行浏览器编排）管 transport↔store↔replay↔ticker↔ui 回调；不再持规则对象/30 个裸 let |
| `makePresenter`（main 175–368） | `client/playback.ts` 纯 reducer：`GameEvent + LogEntry + pace` → `feed/arrows/aimed/subtitle/effect/lastAnnouncement`；旧 `ANNOUNCE` 用事件/motion+日志文本；绝不 await/计时权威 |
| `buildView/legalTargetsFor/canConfirm/present/submitCurrent/on*`（main 695–1252） | 拆为 `client/view-model.ts`（纯派生 TableView/Chooser/Guanxing/Overlay）、`client/interaction.ts`（草稿状态迁移）、`client/answers.ts`（草稿→Answer/Cancel intent）、`client/plans.ts`（ViewAs 匹配）、`app.ts` 只把 UI intent 喂 reducer 并通过 transport 发 DTO 命令 |
| `renderGuanxingPanel/gxMove/gxSend`（main 581–693） | DOM 移 `ui/guanxing.ts`；草稿 `{top:optionId[],bottom:optionId[]}` 归 `client/interaction.ts`；`GuanxingModel` 由 view-model 给，按钮只回调 move/send/confirm/cancel |
| 复制/导出 `copyLog/exportLog/flashButton` | `ui`/`app` 浏览器小工具：只读 store 的 `LogEntry[]` 与 `started.setup.seed`，客户端 `map(text).join('\n')`；不再 import shared `logEntries/formatLog` |
| `table.ts` 1523 行（DOM + Player 读取） | 移到 `ui/table.ts` 或保留原名但改签名（推荐 `ui/`）。删除所有 engine import；ViewModel 只用 `CardView/PlayerView/EquipSlotKey/...` 与显示模型。`TableView.SeatView` 改 `seat: PlayerView` 或扁平只读值；`HandView.card: CardView`；`PlayedView` 用 seat id/name/CardView；`EffectView.judge.card: CardView`。回调传 `cardId|seat|skill|intent` 不传对象。DOM 节点、id、class、`data-*`、ARIA、keyed 复用、focus 恢复、内联动画、`showSetup/showChooser/showReveal/showReveal` 结构保持；`syncTimerNodes` 保持只改文本/属性。工具函数 `seatFrameFor/handHeaderText/orderFrom` 移纯 view-model/labels，测试改 import。虚拟判定/中央子牌图用 `subcardViews[0].objectName`，不调 Room |
| `request.ts` 725 行 | 删除。`narrowRequest` 由 protocol guard 取代；`askText` 人类分支→服务端 `presentation/prompt-view.ts`；`describeUse`→`client/playback.ts` 或 labels；`timerProps`→`client/timers.ts/view-model` |
| `answer.ts` 110 行 | 删除/替换为 `client/answers.ts`：只按当前 prompt 的 optionId/skill/choice/seat 编 Answer 与 UI cancel 意图，不返回 Card/Player |
| `selection.ts` 160 行 | 折入 `client/interaction.ts`（纯草稿：选 optionId、切目标、选牌上限、确认条件只读服务端给的可选/计数）。删 `canSelectTarget` 假设与 `clearCard` 死代码 |
| `card-plans.ts` 281 行 | 新 `client/plans.ts`：输入 `PlayCandidate.viewAs`，不再看 `id<0/subcards/viewAsSkill/recast` 编码；保留 `ViewAsIntent/PickState/Status/Plan` 纯状态机语义、多牌组合、意图切换、banner 反馈（文案用目录名）。`instantSubmit` 删除，由 `prompt.view.singleClick` 决定 |
| `grace.ts` 126 行 | 新 `client/grace.ts`：仅从 v2 `cards-revealed(reason)/grace-picked/grace-finished` 与 motion 维护公共展示；乐观标记键 `(requestId, optionId)` 仅 UI，不改权威；无 Notify/Player 对象。批次日志缓冲由 replay |
| `r4-interactions.ts` 137 行 | 新 `client/skills.ts`：用 static `generals.json/skills.json` 目录、`PlayerView` 的 generalId/isLord/equips、当前 prompt candidates/activeSkills/invoke skill 给按钮 VM；可用性只读服务端候选/service 字段，不查 Room。`isSpearVirtualCard` 删除；丈八入口看 `viewAs.skill==='Spear'`；judge tap DOM 常量可留 ui/labels |
| `info.ts` 131 行 | 移到 `client/info.ts`：直接查 JSON 建 generals 名称/技能/体力表，删除 `generalOf` engine 调用；入参 `Pick<PlayerView,...>` 或 `{generalId,maxHp,hp,isLord}`。悬停文案保持，包含 Spear 说明 |
| `names.ts` 1 行 re-export | 删除 `src/web/names.ts`。唯一实现留 `src/shared/names.ts`，去 engine import type 改结构类型/protocol CardView；Web 直接 import shared/names（唯一放行 shared 纯标签）。旧测试改 import |
| `log.ts` 1 行 re-export | 删除 `src/web/log.ts`。共享实现只服务端/测试；Web 只渲染 `LogEntry` |
| `human-agent.ts` 183 行 | 删除整个文件。旧超时/fallback 已由 shared+RemoteHumanAgent 唯一实现；本地 submit 的引擎桥不再存在。旧测试中有价值的答案驱动/超时场景迁 Remote/协议，脚本化测试用 tests 专用 Agent |
| `setup.ts` 152 行 | 留作 `client/setup.ts`（或同路径）：仅表单常量/文案、`resolveLaunch` URL 预填、`formatCountdown` 显示、旧 players/seat/seed 映射成 `StartSetup`、种子后继仅用于断线重开新局 URL 辅助。删除 `seatsForMode/timeoutMsFor` 客户端规则使用，实际模式/人数/timer 全读 `started.setup`；shared/game-setup 仍服务端唯一 |
| `seed.ts` 92 行 | 删除 Web Crypto/time fallback、`newSeed/nextGameSeed`；显式 seed 解析与 withSeed 保留查询串的纯 helper 并入 `client/setup.ts`，实际 `history`/去 fragment 写副作用只在新 app.ts。正常开局/restart 不计算种子，实际值只来自 `started.setup.seed`；仅断线后重连的显式 seed 新局请求保留一行的 `explicitSuccessor(prev)=((prev>>>0)+1)>>>0` 纯 helper（与 shared 逐值测试，非随机源、非权威） |
| `pace.ts` 97 行 | 改键为 v2 `event.kind/motion`，数值逐项不变；URL/localStorage 读写仍 app，纯解析保留 |
| `session-gate.ts` 26 行 | 删除。连接 `epoch` + 服务端 `gameId/started seq` + `requestId/queryId` 取代；纯层测试不再用泛化代号 |
| `pointer-latch.ts` 39 行 | 保留为 `client/pointer-latch.ts`，600ms 重开短闩原语义；只由 app/ui 在重启新局后 arm |
| `debug.ts`、`stage.ts`、`tooltip.ts`、`style.css` | 留 DOM 工具（可移 `ui/`）；debug 仅 DOM/只读 VM，stage/样式不改风格。`tooltip.ts` 几何纯函数与 DOM 同文件可接受，搬路径时测试同步 |
| 新增 `transport/ws.ts`、`client/store.ts/replay.ts/playback.ts/interaction.ts/answers.ts/view-model.ts/timers.ts/plans.ts/grace.ts/skills.ts/info.ts/setup.ts/pace.ts/pointer-latch.ts`、`ui/table.ts/guanxing.ts/debug.ts/stage.ts/tooltip.ts`、`app.ts/main.ts` | 不引入框架/状态库/jsdom；模块按内聚事分，不做到每函数一文件 |

不要为拆而拆：CSS 可一字不改，DOM 骨架原地迁移；`ui/table.ts` 仍可约 1500 行，只要它只读 ViewModel 且不判断规则就算达标。`client/view-model.ts` 可合并小 selector，但不得 import DOM 或 engine。

## 7. 状态、回放、计时与交互契约

### 7.1 Store 的真相与生命周期

纯 `ClientState` 至少分：`connection{epoch,phase,reason?}`、`wire{lastQueuedSeq,appliedSeq,ackedSeq}`、`game{gameId?,setup?,seats,viewer?,outcome?,logs[],activePrompt?,lastPromptClosed?}`、`playback`、`ui drafts`。对服务端帧只有 store reducer 写入。`started`：新连接首帧重置 seq 水位为从 1 开始；同连接 `restart` 的 `started.seq` 必大于旧局，保留 wire 连续计数但清空所有 game-scoped 状态（view/log/outcome/feedback/drafts），换 `gameId`。`event.state` 整体替换 `viewer`，不局部修补。`log.entries` append（公开/私人文本已裁好，只 textContent）。`gameOver.outcome` 存结果，保留最后 ViewerState 供名字/武将图；终局显示读 outcome 不自行推演。

每个入站 WS 文本先 `parseServerMessage`。`hello/targets/error/bye` 不入显示 seq；`targets` 以 `queryId` 针对待决请求，过期/旧 request/option 回报丢弃。控制 `error` 按 code/ref：`INVALID_ANSWER` 解除当前 request 的 submitting 锁并提示重试，保留 prompt/本地计时锚（服务端 deadline 不动）；`STALE_REQUEST` 等 promptClosed/bye；`INVALID_QUERY` 丢弃该查询，不清 prompt；`SESSION_LIMIT/UNAUTHENTICATED/UNSUPPORTED_VERSION/INTERNAL/SLOW_CONSUMER` 等进入断开态。服务端不回显秘密。

### 7.2 Replay：按 seq 呈现、ack 不等于收到

- 展示帧 `started/event/log/prompt/promptClosed/gameOver` 进单 FIFO。`seq <= lastQueuedSeq` 幂等忽略；`seq > lastQueuedSeq+1` 为不可恢复缺口（v1/v2 均无补发），停止 hold/ticker、关闭连接、显示协议错误与「重新开始/返回设置」，不猜、不跳过续玩。`targets` 不占 seq 不阻塞。
- 常态一次取队首：应用 reducer → 同步 render → 停留 → ack。`ack(n)` 是累计已**真正呈现且需要停留的帧已停完**的最高连续 seq，可在连续无 hold 帧后合并。收到即 ack 禁止。`started`/`gameOver`/`promptClosed`/单独 `log` 在渲染后（开始帧先一帧 `requestAnimationFrame`/兼容调度确保已提交）可 ack。`event` 按 `pace` 表得 `holdMs`，render 后等待完整 hold 再清瞬态/再 render（若影响视觉）并 ack；hold=0 的 event 渲染后可 ack。`prompt` 必须 render 到可决策、记录显示单调时刻 `shownAt`，过一帧后 ack；它不套动画 hold，本地倒计时从 `shownAt` 起。
- 旧行为日志与事件同拍：`event` 已渲染且 hold 进行中，后续 `log` 帧一到即可应用/追加到日志栏（不改 hold、不重播已播动画、不打断焦点），它可作为已展示帧计入该拍结束后的累计 ack；若 log 到达较晚，则 hold 结束先 ack event，log 到达再追加并 ack，服务端 `dependsOnSeq` 含 log，故 prompt 不会提前。测试用注入调度器明确两种到达顺序。`gameOver` 后终局日志同理；终局不因日志未到提前解除按钮锁，按钮出现以 `gameOver` render 为准。快速 `restart` 发出后锁住；新 `started` 到达按新 gameId 清旧局，旧 hold 定时器/旧 log 应用以 epoch+gameId 丢弃。
- 五谷批次：`state-changed.motion='grace-distribution'` 的 event 只更新 store.viewer/记录待呈现状态，不单独 render/hold；其随后 log 先入 `pendingDistributionLogs` 不立即写 DOM；到 `grace-finished` event 渲染最新完整 state，再同拍 flush 累积 log 并 hold 700/360。其他事件照常。`cards-revealed(reason='amazing_grace')` 渲染公共牌池 hold 600/260；`grace-picked` 420/200。`prompt` 五谷 `choose-card` 可在 `grace-picked` 之间。`grace` 状态只由 v2 事件更新，乐观点击只叠 UI 层灰化，`promptClosed/invalid answer` 不伪作已选。
- 回放队列只用于展示，规则/超时从不等待本地动画以外的事实；服务端仍只在 ack 到依赖后发 prompt/起 timer。后台标签被浏览器暂停时可能暂不 ack，这与「未展示到可决策处不计时」一致；prompt 已显示后的服务端超时独立进行，回来自会收到顺序帧。客户端不自行压缩/丢弃显示帧，backlog 大小在真实矩阵记录；若实测长局卡顿，按测量另立优化，不在本 change 自创丢帧。

### 7.3 计时显示

`prompt.timer` 为 `finite{timeoutMs}` 或 `unlimited`。有限档从 `shownAt` 用单调 `performance.now()` 算 `remaining=max(0, timeoutMs-(now-shownAt))`，沿用 `ceil` 显示「剩余 N 秒」，进度条总时长 timeoutMs；200ms ticker 只刷 banner/chooser/gx timer 节点，不整套 sync，不重建候选。不暴露/模拟服务端绝对 deadline；服务端从帧释放起算，本地从展示起算，网络延迟只会让本地读数比服务端剩余略晚，`promptClosed(timeout)` 可先于本地归零到达并以服务端为准。到 0 只显示 0/等待，不发送 answer/cancel/fallback；等 `promptClosed{reason:'timeout'}` 或后续事件。`unlimited` 只显示稳定「不限时」、`countdownMs` 无、无进度条、**不启动任何 ticker**；挂机不代答。新 prompt 重新 `shownAt=now`；`promptClosed`/gameover/断开/返回设置/切换请求立即停 ticker、清 shownAt。选将/choice/观星面板 timer 与底部同源，避免重复读屏可沿用既有结构，不借机改版。

### 7.4 DTO 驱动交互（保留旧路径）

- `interaction.ts` 草稿绑定 `requestId`；新 prompt/closed 清空旧。`submittingRequestId` 在有效发送后置位，禁用确认/取消/选择/键盘再次提交；仅 `INVALID_ANSWER` 解除，其他等关闭/断开。答案只 `{requestId, answer}`，用当前 prompt 的 optionId 查找；卡片标识仅用于 UI key/显示，不能用负 id/实体 id 直接造答案。旧 requestId 的迟到回调/hold/query 用 store 当前 id + epoch 丢弃。
- `play/use-card`：真实手牌按 `state.hand`；候选找 `optionId`。虚拟候选 `viewAs` 不进手牌节点，只进 `plans.ts`。选普通牌清空目标；`requiresTargets=false` 不需要 query，可选即确认；`true` 选牌后发 `queryTargets(requestId,optionId,[])`，待回填合法下一目标。点可选目标加入/取消；每次变化发新 `queryId` 查新前缀；pending 时禁止再加另一座（取消已选允许或等返回），旧 `queryId` 响应即使晚到忽略。确认只在当前前缀查询已完成且 `selected.length >= minTargets`；不拿 `allowedTargetSeats`/候选 targets 本地判合法。ViewAs 匹配出候选同走此状态；旧「唯一合法目标预选」保留：进入模式/匹配变化后以空前缀查询，若 `legalSeats.length===1` 且需目标则 preselected 该座，再以其前缀可确认。多目标不猜。无合法目标不能确认。
- ViewAs/丈八：技能按钮 `viewAs` 可用 iff 当前 prompt candidates 有 `viewAs.skill===key`；Spear 按钮 iff 自己装备的 `weapon` 对象 `objectName==='Spear'` 且候选有 `viewAs.skill==='Spear'`。点击进入 `{skill,picked:[],intent?}`；存在两种 intent 时先选、清不兼容已选，唯一 intent 自动。可点源为当前 intent 任意计划的 sourceIds 中尚未选且可补全者；选满匹配唯一/多候选同源时选哪个 optionId？按旧规则多个候选若同 sourceIds/intent 可能重复（同一转化牌不同目标? 引擎一般每组合一候选）；若多个同计划，选优先级稳定首个并显示预览；答案仍对应真实 optionId。丈八武器再点退出、Esc/取消退出不提交；取消不再继续协议 pass。右键确认语义保持旧行为：ViewAs 模式已匹配且可确认即可；普通出牌须右键当前选中牌。不借迁移改变交互政策。`viewAsBannerText` 用 prompt.view 起始指引+本地已选计数/预览反馈；服务端 `singleClick` 与此无关。
- `select-cards/discard/respond-card`：候选 `OfferedCard` 映射到自己的手牌/装备槽显示（手牌 card.id，equipStates keyed slot；只标选项涉及项）。`select-cards`：若 `view.singleClick`，点合法 optionId 一次直接 `{kind:'cards',optionIds:[id]}`；否则 toggle 到 max，确认 `min..max` 发 cards。forced 时取消禁用。`discard`：`view.singleClick` 即单张 viewAs 源一次提交；否则 toggle 到 count，确认恰好 count 发 cards；普通取消按钮发协议 `cancel`（服务端 fallback 与旧取消切片一致），`allowCancel` 取消可发 `cards:[]` 或 `cancel` 均按 shared 为 []，统一 `cancel` 即可；forced 不可能 discard。`respond-card`：选 `{optionId}` 单张后确认发 `{kind:'card'}`；取消发 `{kind:'pass'}`；不因点牌自动提交（旧行为）。`play/use-card` 取消 `{kind:'pass'}`；技能按钮 active 发 `{kind:'skill',skill}` 仅当在 activeSkills；invoke 确认发 `{kind:'invoke',true}`、取消发 `false`（不用 timeout fallback 表达用户拒绝）。
- `choice/choose-player/choose-players/invoke-skill/choose-card/guanxing`：`choice` 用 `view.choiceLabels` 开面板，点击发其 value；`general-selection` 仍用静态目录补头像/整卡 tooltip；无取消按钮。`choose-player` 点候选座位立即发 seat，取消发 pass；`choose-players` toggle 到 max、确认 min..max 发 seats，取消发 `{kind:'pass'}`（**不能发协议 cancel**，超时 fallback 是前 min 名，旧用户取消语义是放弃 null）。`invoke-skill` 确认/技能钮/Q 发 true，取消 false。`choose-card`：`amazing_grace` 不走全屏面板，点五谷区未选 opt（`options` 与 grace.cards id 交集）立即发 `{kind:'card',optionId}` 并本地乐观灰；其他（含 guzheng/qiaobian/buqu）用选项面板，明牌发对应 optionId，`handCount>0` 最后一格发 `{kind:'hidden-hand'}`；无取消。`guanxing` 草稿初始 top=options 原序，bottom=[]；上/下移、置顶/置底只改 optionId 列表，确认发全部 top/bottom（原 req 卡全排列），取消发 `{kind:'pass'}`。草稿与按钮焦点/样式保留。
- `scheduleQuery` 可用纯控制器注入 `sendQuery`/response 测试，避免 async 竞态；真实 app 用 transport。不要在新 Web 留任何 `canSelectTarget`、fallback 排序、日志脱敏/拼接、seed 生成或 `timeoutMsFor` 规则调用。

### 7.5 设置、URL 与断线

- `client/setup.ts resolveLaunch(search)` 保留 phase44 语义：`setup=1` 强制设置；无旧键（`players/seed/seat/pace/debug`）进设置；有旧键且无 setup=1 映射为直启计划。普通根只显示设置，不建 WS（避免 idle TTL）。`pace` 仍本地 URL>localStorage>slow，不进协议。`debug` 本地。表单选择只保存待发 `StartSetup`；`started.setup` 是实际 mode/timer/seatCount/seed/explicitSeed 来源。
- 旧参数映射：`players=2`→`{mode:'1v1'}`、`players=5/6/7/8`→`{mode:'identity5',debug:{players}}`；`players` 缺省时 `mode` 指定；`timer` 合法 30/60/120/unlimited 否则 30；`seat` 按旧规则有限数夹到 `[0,seatCount-1]`，非法忽略（服务端仍拒越界）；`seed` 仅在是 safe integer 时作为显式 `seed` 发（旧有限小数不再支持，记录边界），否则省略由服务端 crypto 生成。`setup=1&seed=N` 保留预填 seed，点击开始才发送。直启旧 URL 与普通开始都走同一 `WsTransport.bootstrap→hello→start`，不再页内开局。
- 显式 seed URL 同步：首次 `started` 后及每次 `restart` 新 `started` 后，用 `started.setup.seed` 调 `withSeed` 保留其他 query/hash；默认非显式不写 seed。导出文件名用实际 seed。设置普通开始不改 mode/timer 到 URL；刷新普通根回设置默认。旧 URL 直启与设置开始共用 `sessionStorage` 刷新闸：每次真正发送 `start` 时写 `sgs.autoStarted=1`；加载时若标记存在且不是 `setup=1`，即使 URL 因显式 seed 同步而带 `players/seed/seat/pace/debug` 也停在设置（从 URL 预选），不自动连接。这样刷新任何已开局标签回设置；把旧链接粘贴到新标签（无该 tab 标记）仍直启；storage 不可用时仅内存标记不跨刷新，普通根仍回设置。启动前失败或用户回设置不自动发 start，按可重试处理。
- 终局：`重新开始` 仅 `outcome` 已有且未发送过时发 `restart`，锁按钮；新 `started` 到后清局态、arm 600ms 短闩（键盘 detail0 不吞）。同 WS seq 连续，服务端保留 setup/显式 seed标志并生成 successor 或新 crypto seed；客户端不计算任何 seed。`更改设置`：停止 ticker、清本地局态/草稿，发 `leave` 并主动关闭旧 WS/使 epoch 过期；回设置预选当前 `started.setup`（5 人且 seatCount5→identity5，其余按旧调试回 1v1；timer原值）。下次开始开新 WS+hello+start（SessionHost 一连接只 start 一次）。
- 断开/后端停止：任何非用户主动关闭的 WS close/error、`bye{server-shutdown|slow-consumer|finished-expired|idle-expired|protocol-error}`、致命 error：递增 epoch、取消 hold/计时 ticker、清 active prompt/草稿/乐观选/待决 query、关闭旧 socket，不再发送 ack/answer；保留最后画面于遮罩下或清空，明确显示「连接已断开，本局已结束，不会自动恢复」。提供 `重新连接并开新局`：用上次实际设置重连（显式 seed 模式发上一局实际 seed 的 successor；默认省略 seed 让服务端新随机；从未 started 则重试原请求）和新 WS，绝不使用 resume/旧 gameId；以及 `更改设置`。后端未恢复时重连失败留在断开态可重试，不无限自动重试。正常完局不代表 WS 已关；TTL 到期 bye 走同断开态（若用户已点重开由新 started 覆盖）。刷新不保留旧局。

## 8. 测试与证据矩阵

### 8.1 常规自动门禁

- 基线先记录 git clean、`pnpm lint/test/build/build:server/test:server`；现基线来自 phase45 审查为 113 files /1713 tests，不把归档报告数字当未来结果。
- 协议：`tests/protocol/wire-v2.test.ts` 保留旧 43 合法/69 非法每项并加 v2 字段；`src/protocol` 纯度/包大小不引 engine。服务端：现 8 个 server 测试文件与 support/telemetry 全迁 v2（不降覆盖）；新增 prompt-view 表驱动（旧人类 askText/choice 标签/单牌即选/取消政策/未知技能）、hints 全矩阵、viewer 距离/子牌、events motion/verdict、bootstrap 真 HTTP（ticket 单次/TTL/无票无 cookie 401/cookie 刷新/错 Origin/无 CORS/token 不出现在日志 URL）。
- Web 纯层：store/replay 用 fake transport/scheduler/now 覆盖 started/event/log/prompt/closed/gameOver 入队顺序、event hold 完整后 ack、log during hold、prompt after paint anchor、duplicate<=last ignore、gap fail-closed、同 WS restart seq 连续清局态、新 epoch 旧帧丢弃、五谷批次缓冲、timeout 不本地 fallback、unlimited 不安排 ticker。交互覆盖 11 类 prompt + 11 种 answer、optionId 映射、pass vs cancel（choose-players 特例）、双提交锁/非法解锁/旧 request 延迟、queryTargets 乱序/前缀/贪心单目标全集/only allowed、ViewAs 全部旧例（单牌/乱序组合/重复/两意图/Spear/装备源）、单牌即选只信 view、五谷乐观回滚、观星草稿。ViewModel覆盖旧 main 的座位/手牌/装备/不屈/横置/翻面/反馈/箭头/effect/字幕/chooser/guanxing/reveal。fixture 消费测试直接 parse v2 JSON 喂 reducer/编码器。
- Web 边界：ESLint API 探针真实触发 Web→engine/ai/server/shared 非白名单/node 导入；纯层 DOM/timer/crypto 探针；Vite 构建模块检查负例（临时 fixture import engine 必须 build 失败）；`dist/assets/*.js` 无 Room/AI/server 模块/字符串，token 未内联。旧 `tests/server/eslint-boundaries.test.ts` 更新断言。
- 命令门禁：`pnpm lint && pnpm test && pnpm build && pnpm build:server && pnpm test:server`；product smoke `pnpm start -- --no-open --port 0` 读到 URL、真 HTTP `/healthz`/静态/`/api/bootstrap`、真 WS 用 v2 bot 打完整局。`openspec validate phase46-web-remote-client-cutover --strict` 0 warning。

### 8.2 真实浏览器（必须，不以纯函数/jsdom 代替）

环境沿用项目既有方式：本机 Chromium/Playwright 探针放 ignored `tmp/phase46-web-cutover/`，不新增项目依赖，不占 owner 5173。服务必须由真实 `pnpm build` 产物经 `pnpm start -- --no-open --port 0`（或显式空闲测试端口）启动，页面从真实同源 URL 打开，操作真实 DOM 鼠标/键盘。每个场景记录 console/pageerror、网络请求、关键 DOM 状态、截图、seed/mode/timer、最终日志/outcome；逐项判据写实施报告。

| 组 | 必测场景与观察 |
|---|---|
| 宿主/入口 | 缺产物时 `start` 明确失败；正常动态端口与显式端口；同端口第二实例报冲突；两个动态实例互不串；页面资源/素材从同源 200；浏览器地址在 bootstrap 后无 `launch`/`token`，cookie HttpOnly，页面存储无 token；错/过期 ticket 401 文案；跨源 Origin/伪造 Host 失败且无 CORS。默认自动打开用注入 opener 单测，真实人工打开可记未自动验收 |
| 设置/URL | 普通根显示 1v1+30、不连 WS；键盘/鼠标选 5 人+60 开始；`setup=1&seed=N` 预选并发送实际 seed；默认开始由服务端给随机 seed且 UI 用它；旧 `?players=2&seed=42&pace=fast`、`?players=5&seed=45&pace=fast&timer=60` 经 WS 直启；显式 seed 重开/URL 从服务端 started 同步；刷新活动局回设置；旧调试 6/7/8 至少协议 smoke，产品表单不露 |
| 完整对局 | 真实 1v1 至少一胜一负（固定种子，记录在证据 manifest；旧 phase44 seed43/44 可复现至终局）；真实 5 人至少一整局到 gameOver，含身份遮挡、主公/阵亡/终局揭晓、胜方正确。选将/出牌/响应/弃牌/伤害/濒死/死亡/技能至少覆盖真实路径；只用 UI 点击/键盘驱动，不用脚本直发 answer 绕过 UI |
| 交互旧 UX | 复用旧固定种子：seed4 甘宁奇袭原位单牌、seed17 典韦强袭底栏武器槽单击即交、seed21 周泰丈八两张确认/取消/右键、seed21 孙权制衡手牌+装备混合、seed1 庞统连环使用/重铸意图切换、seed8 袁绍乱击两张、seed15 太史慈拼点确认、seed2 赵云响应 ViewAs 单牌即交、seed29/其他真实观星草稿；至少覆盖 task 明确项与 11 类 prompt 的界面落点。检查旧 DOM class/id/aria、焦点、数字/装备/手牌不克隆、无负 id hand。单目标多合法目标在 5 人真实页可点全（queryTargets）而非只有贪心首座 |
| 五谷/节拍 | seed30 1v1 或 seed6 5p 五谷：亮出全牌、灰化标人、统一发放前手牌/座位数不变、日志「选择」先「获得」后成批、Finished 清区；慢/快节拍切换持久化和时长变化；真实检查 event/log/prompt 顺序下不提前计时/不重播 |
| 计时 | 真实 30 秒不操作到服务端 timeout fallback，界面经 `promptClosed(timeout)` 清并继续由事件驱动；60/120 显示对应总时长/递减/进度，验证至少短时推进不误触发且 UI 不自行 fallback；不限时真实挂机 >30s 无自动操作、无进度条/无 ticker；若测试耗时控制，精确 30/60/120/unlimited 边界仍由服务端 fake clock 测试证明，不假装等满 |
| 终局/重开 | 两终局按钮顺序/样式/可点；重新开始同 setup/timer，显式 seed successor 且 URL 更新，短闩吞指针不吞键盘；再终局点更改设置清日志/草稿/ticker，预选当前配置；改模式/时限开始新 WS 正常。快速连点/旧回答/旧 promptClosed 不污染新局 |
| 断开/刷新 | 活动有限 prompt 与 unlimited 两种情况：浏览器离线/服务端关闭 WS，UI 立即停 ticker/清草稿/明示本局结束，旧服务不继续；重连按钮开新连接新局（显式 seed successor，不复用旧 gameId/旧画面）；杀后端后显示不可连接并可重试；刷新普通根/显式旧 URL 标签回设置，旧 WS 取消 |
| 兼容/响应式 | 1280×785、1024×640、800×600 至少覆盖设置/选将/出牌手牌+目标/五谷/观星/终局；截图与 DOM rect 对照 phase41–44 旧证据，无新裁切/重叠/不可点；保留已知 800×600 debug 自检的既有紧凑重叠边界，不冒充新修复。`?debug=overlap/interaction` 仍可挂 `__ggDebug`；复制/导出含真实 seed 和完整服务端日志文本；控制台 0 未处理错误 |

真实慢 socket 背压、真实 WAN 延迟、大并发/RSS、Firefox/Safari、触屏/读屏认证、Windows 防火墙/签名、Godot/stdio、resume 不在本批自动化承诺；报告如实列未测，不拿内存/纯函数测试宣称覆盖。独立审查仍按项目 SOP 另派，不由编码 worker/本规划自签。

### 8.3 测试迁移清单（按价值，不按文件保尸体）

| 旧测试/范围 | 迁移 |
|---|---|
| 引擎/AI/技能/数据/自弈（约 80+ 文件，phase45 全量主体） | 原样保留；仅若测试为驱动人类而 import `HumanAgent`，换 tests 专用脚本 Agent/Remote 夹具，不改规则断言 |
| 旧 `logEntries/formatLog/describeJudge/names` 叙事（约 20 个 `*-ui`、play-log、log-emissions 等） | import `src/web/log|names` 改 `src/shared/log|names`；文本断言逐字保留。`describeJudge` 若拆模块保持函数输出旧测试全同；新增 v2 verdict 同函数 |
| `web-logic`、`web-labels`、`phase44-setup-timer` 的 askText/chooser/answer 段 | 人类提示迁 `tests/server/prompt-view.test.ts`；chooser 标签迁 `tests/web-client-view-model.test.ts`；answer/selection 迁 `tests/web-client-interaction.test.ts` 用 DTO/optionId。AI 等待文案随协议不下发退役，在报告记明非删断言偷绿 |
| `web-card-plans`/`web-r4-interactions`/`web-ux-hover-confirm`/`phase31-select-cards-guard`/`phase32-ux`/`phase41-hand-suit-mark`/`phase42-wugu-web` | 纯选择/状态例改 DTO 后保留：plans 输入改 viewAs、instant/cancel 改 PromptView、五谷改 v2 events、技能按钮改 PlayerView/candidate；手牌角标 names 用例保留，真实引擎牌堆部分仍可直驱；`handHeaderText/seatFrameFor` 改 import 纯 VM |
| `phase41-ui-restart-tooltip`/`default-seed`/`phase44` seed 与 HumanAgent 段 | 显式 seed 解析/URL 保留；`newSeed/resolveSeed` 浏览器随机、successor 客户端计算、SessionGate、HumanAgent.dispose 生产桥不迁；等值价值已由 shared successor/server crypto/timeout tests 与新增 store epoch/断开清 timer 测试覆盖。PointerLatch/Tooltip/Info/labels 纯测试保留 |
| `table-pacing` | 改 v2 kind/motion 键；快慢数值逐项不变；新增 motion 批次例 |
| `tests/shared/timeout-policy` | fallback/mapping 断言全留；只把「web 是 shared 同一 re-export」改为无 shim/边界断言 |
| `tests/server/eslint-boundaries` | engine/ai/protocol/shared/server 旧探针保留；原“web 仍允许 engine”改必拒并加纯层/DOM 探针 |
| 新增 | `tests/web-client-{store,replay,interaction,view-model,setup}.test.ts`、`tests/web-protocol-fixtures.test.ts`、`tests/server/prompt-view.test.ts`、`tests/server/bootstrap.test.ts`、bundle boundary 测；真实浏览器证据不计入 vitest 数字 |

任何旧断言因设计变化（如 AI wait 文案、客户端候选对象）须在交付报告逐类列「旧断言—新契约—新测试位置」，不得用删除掩盖回归。

## 9. 实施顺序、交接点与规模

1. **A1 契约与投影**：写 v2 types/guard/fixtures → viewer/subcard/range/events motion/verdict/hints → prompt-view + Remote 接入 → protocol/server 测试迁移与隐私。此段不碰 Web，旧嵌入仍绿（它不读协议）。
2. **A2 产品宿主**：bootstrap、static product、CLI flags/open、`build/start/preview` 调整、build v2 后 dist-server CLI 真 WS smoke。旧 `pnpm dev` 此时仍 Vite/embedded；在 B 完成后统一换。
3. **B 纯客户端**：先 client store/replay/timers/view-model（fixtures/fake）→ interaction/answers/plans/grace/skills/info/setup/pace；每模块 Node 测试，不 import Old Web。可与 A2 并行，但共享 `src/shared/names` 整理先落。
4. **C1 原子切换**：`ui/table` 改 VM、`ui/guanxing`、`transport/ws`、`app/main` 接真实服务；切 `vite.config` 入口/边界插件与 ESLint；同一步删除旧生产文件/re-export。旧 Web 测试同步迁移，禁止用 lint ignore 留过渡。
5. **C2 验证收口**：`pnpm lint/test/build/build:server/test:server`；真实 `pnpm start` 浏览器矩阵截图/证据；修复回归；更新实施记录与独立审查。之后才同步主 spec/CLAUDE/决策状态并归档；本规划不勾任务。

预计改动面：协议约 3 文件+43 fixtures；server 约 8–12 文件；Web 约 20–24 个源文件（净新增纯模块，删除同量旧混合代码），测试约改 15–25 个、增 5–8 个新文件；新增 `scripts/dev.mjs` 与少量构建检查，无新依赖。工作量是多个连续上下文，不是单次小改：**建议至少 3 个连续编码交接点**：H1=A（协议/服务端/宿主契约，须完成 A1+A2 或 A1 先交）、H2=B 纯客户端层（可独立审测）、H3=C 切换/删除/真实浏览器收口（必须同一 worker 连续完成到门禁绿，不能把半删状态交出去）。每段交接写实改文件、命令真实结果、未完成项/旧断言迁移表；H1 未完成 v2 不进入 H3。若 H1/B 由不同人，先冻结 `protocol-v2.md` 与 fixtures，任何 DTO 变更先改规范再同步两端。

## 10. 主要风险与控制

| 风险 | 控制 |
|---|---|
| v2 破坏 phase45 已有 bot/测试 | 只此一次、无外部 v1 部署；迁全部旧合法/非法例不降覆盖；核心答案/计时/fixtures 语义不变；golden 继续直驱对照 |
| 服务端叙事泄密/与日志分叉 | 只读投影后 prompt/公开名；不输出 raw data；未知通用；verdict 与日志同 `describeJudge`；扩展 wire 隐私扫描到 text/view/new fields |
| 回放/ack/prompt 竞态 | 单一 FIFO/reducer；fake scheduler 测所有到达顺序；ack 仅展示+hold；缺 seq fail closed；真浏览器查 0 秒计时未提前/五谷批次/重开旧回调 |
| 体验回归 | DOM/CSS 不重写；旧测试逐类迁；真实浏览器固定种子覆盖 phase41–44；慢快数值逐项不变；无 jsdom 自称 E2E |
| 凭据泄漏/跨源 | token 不进 URL/log/storage；一次性 ticket fragment 仅换 cookie/token；HttpOnly Strict 按端口 cookie；Host/Origin/无 CORS；不夸大本地恶意进程/TLS |
| dev/start 双轨或 script 难回滚 | 一个 change；B/C 前生产仍旧；C 原子删并 lint/bundle 强制；dev 仅开发 HMR，重启用断线语义；不新增依赖/全局安装 |
| 工作量过大/上下文交接 | A/B/C 检查点；纯层先测后接 DOM；最终验证清单不删项；失败/未测诚实记录，独立审查另派 |

### 需要 owner 再决定的事项

**0 项阻塞。** 已批准方向决定独立 Node 同源、Web 纯客户端、验收后删内嵌、断线回设置、Godot 推后、UX 不放宽。本规划只作执行默认：协议 v2（因 v1 明文冻结且实查缺口）、同源 ticket→HttpOnly cookie 换取内存 token、`pnpm build` 同时构建两包/`preview` 同源不自动开、一个 change 三段交接。若 owner 改要「无 Node 的离线静态可玩」「续玩」「公网/多人类」则超出并推翻本边界，须另立变更。
