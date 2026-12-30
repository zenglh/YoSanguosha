# Tasks

实施交付记录（2026-12-30）：§1–§6 已实施/签收/归档并留存证据；独立对抗审查（6.2）于 2026-12-30 签收（`tmp/review-phase45/report.md`，可签收，无阻断/重要/一般）；本 change 已由官方 CLI 归档至 `openspec/changes/archive/2026-12-30-phase45-authoritative-backend-foundation/`，三个新 capability 已同步主 spec。详细命令输出见 `tmp/phase45-backend/report.md` 与 `tmp/docs-cleanup-phase45/report.md`。owner 人工验收未进行，旧 Web 产品入口未切换。

## 1. 协议 v1 与共享纯策略

- [x] 1.1 在安装依赖/改产品前记录基线：`pnpm lint`、`pnpm test`、`pnpm build` 的文件/用例数；确认 `tests/**/*.test.ts` 为 104 文件、1604 例的实测口径，旧文件留作零断言改动回归。。
  - 证据：`tmp/phase45-backend/baseline-lint.txt`（exit 0）、`baseline-test.txt`（104 files / 1604 tests passed）、`baseline-build.txt`（exit 0）
- [x] 1.2 新建 `src/protocol/`：按 `protocol-v1.md` 定义版本常量、GameMode/TimerPreset、CardView/OfferedCard/PlayCandidate/PromptHint/LogEntry、全部 ClientMessage/ServerMessage、11 类 PromptBody、Answer union、Timer、ViewerState/PlayerView/GameEvent/OutcomeView、ErrorCode/ByeReason。保持纯 DTO，不 import engine/ai/server/web/shared 或 Node/DOM。。
  - 证据：`src/protocol/{types,guard,index}.ts`；`tests/protocol/wire-v1.test.ts`
- [x] 1.3 在 `src/protocol/` 手写 `parseClientMessage(raw:unknown)`、`parseServerMessage(raw:unknown)` 与逐帧 guard/结果类型：第一层版本/类型/未知键/必填/类型/数组上限/ID 模式，第二层仅做枚举与结构（业务候选/目标合法性留 server）。不引 zod/valibot；出站/入站同一合同。。
  - 证据：`src/protocol/guard.ts`；`tests/protocol/wire-v1.test.ts`（合法往返 + 非法清单 + 超限/深层 hint）
- [x] 1.4 建 `protocol/fixtures/v1/*.json` 语言无关样例：hello/start/ack/cancel/queryTargets/restart/leave/resume/error/bye/started/targets/promptClosed/gameOver；11 类 prompt 各合法例与代表性 answer（含虚拟负 id、连环双意图、丈八多源、allowedTargets、五谷、暗手牌、观星私有牌、forced）；合法/非法成对，不带 TS/engine 引用。未来 Web（phase46）与 Godot 共用此目录。。
  - 证据：`protocol/fixtures/v1/` 43 个 JSON（合法帧 + 11 类 prompt + 11 类 answer + `invalid-client.json` 34 例 + `invalid-server.json` 35 例）
- [x] 1.5 新增协议测试（建议 `tests/protocol/wire-v1.test.ts`）：逐合法 fixture 往返、每个 kind 穷举；未知键/缺键/错 v/错 t/重复 optionId/越界 seat/非法数字/超上限/夹带 `card` 对象等逐项拒绝。测试只断言稳定错误码/guard 结果，不绑定框架实现细节。。
  - 证据：`tests/protocol/wire-v1.test.ts`（9 tests）
- [x] 1.6 把 `src/web/log.ts`、`src/web/names.ts` 实现移到 `src/shared/log.ts`、`src/shared/names.ts`，修正其相对数据/引擎 import；在原 `src/web` 路径留 `export *` 兼容出口。运行原 `pnpm test` 的日志/名称/叙事测试零改动全绿。。
  - 证据：`src/shared/log.ts`、`src/shared/names.ts`、`src/web/{log,names}.ts` 纯 re-export；`tests/shared/timeout-policy.test.ts` 断言同一函数实例；旧 8 个相关测试文件零改动通过
- [x] 1.7 新增 `src/shared/timeout-policy.ts`：原样迁 `fallbackCardValue`、`forcedFallback` 与 `fallbackFor(kind,req)` 11 行表；`src/web/human-agent.ts` 委托/再导出它，不保留第二份 fallback 常量。新增逐类单测直接锁 agent.ts 原 req/值（英魂 d1tx、forced 拼点最大点/同点低留牌值、好施最低值、转化弃牌 []、普通弃牌前 N、观星 null 等）。。
  - 证据：`src/shared/timeout-policy.ts`；`src/web/human-agent.ts` 委托/再导出；`tests/shared/timeout-policy.test.ts`（11 类 fallback 逐项）
- [x] 1.8 新增 `src/shared/game-setup.ts` 放 `GameMode/TimerPreset`、默认值、`seatsForMode/timeoutMsFor` 等纯映射；`src/web/setup.ts` 委托/re-export，保留 UI 文案/URL 解析；服务端与旧测试查同一映射。若显式种子后继不迁共享，则对服务端实现与 `successorSeed` 做 0、负/边界、`0xffffffff→0` 等价单测；`src/shared` 无 timer/crypto/Random/DOM/Node。。
  - 证据：`src/shared/game-setup.ts`（含 `successorSeed`）；`src/web/setup.ts`、`src/web/seed.ts` 委托/再导出；`tests/shared/timeout-policy.test.ts` 逐值等价（含 `0xffffffff→0`）

## 2. 服务端投影、日志与事件

- [x] 2.1 新建 `src/server/projection/viewer.ts` 实现白名单 `projectViewer(session, viewerSeat): ViewerState`：seat 升序 PlayerView（generalId/kingdom/hp/maxHp/alive/dying/faceDown/chained/phase/handCount/equips/judgeZone/buqu/role/isLord）与仅本人 hand；role 仅主公/自己/阵亡者可见，其余 null；CardView 只拷贝 8 键；不泄 drawPile/RNG/AI/对手手牌/虚拟延时保留区。输出全新普通对象，不保留引擎引用。。
  - 证据：`src/server/projection/viewer.ts`；`tests/server/projection-privacy.test.ts`（真实 5 人权威 Room 逐座位投影）
- [x] 2.2 新建 `src/server/projection/hints.ts`：按 prompt kind+skill/reason 显式投影 `hint`，Player→seat 标签、Card→CardView 标签、只允许有限标量与受限容器；未知 data/技能给 `{}`，禁止 JSON 化 raw `unknown`。为现有各技能 data 形状建立测试/默认丢弃；`SkillUsed.detail` 不投影。。
  - 证据：`src/server/projection/hints.ts`；`tests/server/remote-human-agent.test.ts`（拼点/英魂/八阵/未知技能丢弃 raw Player、函数、嵌套秘密）
- [x] 2.3 新建 `src/server/projection/events.ts`（或 Outbox 内聚实现）按 protocol-v1 §6 路由表把每个 raw Notify 映射成唯一归一 GameEvent 或 gameOver/丢弃；禁止转发 raw payload。`SkillUsed` 只发 seat/skill/state，Pindian 发两公开牌/winnerSeat，五谷三事件，turnSeat 由 TurnStart/TurnEnd 跟踪；完整 state 当刻构造。。
  - 证据：`src/server/projection/events.ts`；`tests/server/outbox.test.ts`（47 个 Notify 全覆盖路由 + raw 标记不泄漏）
- [x] 2.4 新建 `OutboxPresenter`：`onNotify` 同步执行过滤→归一 event/gameOver→`logEntries(type,payload,{human:真实观察者})`→经 Channel 入队（event/gameOver 后紧跟非空 log）→立即返回 `void`。GameStart 之前不发事件/日志；Ask 10 类与 AiThinking 丢弃；gameOver outcome 从权威 winners/roles 构造。用测试 presenter 调一次即返回并证明 payload 后续变化不改已入队对象。。
  - 证据：`src/server/outbox.ts`；`tests/server/outbox.test.ts`（同步 void、冻结、阻塞队列、GameStart 门控、gameOver/日志）

## 3. 权威时钟、会话与 RemoteHumanAgent

- [x] 3.1 新建 `src/server/session/clock.ts`：`Clock{now():number}`、`Scheduler{setTimeout(cb,ms):TimerHandle;clearTimeout(handle)}` 与真实 Node 实现（单调时钟）；测试 fake 可 `advance(ms)` 并统计活跃 timer。Server 核心不直接调用全局 timer。。
  - 证据：`src/server/session/clock.ts`；`tests/server/support/fake-clock.ts`
- [x] 3.2 新建 `ConnectionChannel`（传输端口 + 跨局 `seq`/`requestId` 计数、ack 水位、FIFO、由注入上限控队列）：只收已构帧，同步入队不 await 网络；`ack` 幂等推进后触发 pending release 检查；导出发送/关闭事件供内存与 WS adapter。`hello/targets/error/bye` 不占 seq。。
  - 证据：`src/server/session/channel.ts`；`tests/server/session-lifecycle.test.ts`（ack 水位/INVALID_ACK、seq/requestId 跨局单调）、`tests/server/outbox.test.ts`（队列上限/阻塞 flush）
- [x] 3.3 新建 `RemoteHumanAgent implements Agent` 11 个方法：为每个请求建 PromptBody + 请求内 `Map<optionId,原Card/原Card[]>`，`requestId` 不复用；Promise pending 记 `dependsOnSeq`、不预设计时。`ack>=dependsOnSeq` 才 release：分配 seq 发 prompt、有限档按注入 clock 起 deadline 注册 scheduler，unlimited 不注册。。
  - 证据：`src/server/session/remote-human-agent.ts`（11 个 Agent 方法）；`tests/server/remote-human-agent.test.ts`（27 tests）
- [x] 3.4 实现答案/取消/超时唯一原子 `settle`：活动且 released 检查；处理 answer/cancel 时有限档若 `clock.now() >= deadlineAt` 必须先按 timeout fallback 结清并回 STALE_REQUEST（不依赖 Scheduler 回调已跑），仅严格未到期可接受；然后清 timer/active→先发 `promptClosed{answered|timeout|cancelled}`→再 resolve 引擎（dispose 才 reject）。answer 按 kind 校验 optionIds/seat/choice/数量/forced/目标（`canSelectTarget` 累积 + allowedTargetSeats）并映射权威对象；观星按本次 req.cards 原实例重建；期限内非法不结清不重置 timer；重复/迟到/猜 id 回 STALE_REQUEST；cancel/timeout 调 shared `fallbackFor`。。
  - 证据：`src/server/session/remote-human-agent.ts` `settle`；`tests/server/remote-human-agent.test.ts`（逐类映射/非法/目标累积 canSelectTarget/cancel/STALE）
- [x] 3.5 写 fake clock 单测覆盖：未 ack 无 prompt 无 timer 且猜测答案被拒；跨 dependsOnSeq 才注册恰一 timer；30/60/120 在 ms-1 未结清、ms 走逐类 fallback 并发 timeout closed；unlimited 长时间/取消以外不自动；截止前 1ms answer→timeout no-op、时钟到 deadline 但排队回调未跑时 answer/cancel 也先 timeout 并 STALE、Scheduler timeout→迟到 answer STALE、cancel vs timeout、期限内非法答案不重启计时；promptClosed 先于后续 event；dispose 后无回调/残留 timer/未处理 rejection。。
  - 证据：`tests/server/remote-human-agent.test.ts`（ack 门、30/60/120/unlimited、ms-1/ms、deadline 未跑回调、非法不重置、dispose、无残留 timer）
- [x] 3.6 新建 `GameSession`：状态 `starting/running/finished/disposed`（或等价）；按 design §5.2 顺序新建 Room/RemoteHumanAgent、算 seed、5+ 人先无条件 `rng.pick`、Player/AiAgent({delayMs:0})、发 `started`、await `startSession`。正常完成进 finished；取消 catch 不报错；其他异常最小诊断。显式/默认种子、2 人/5+/指定 seat 的 RNG 消费逐项测，并以直驱引擎同顺序对照。。
  - 证据：`src/server/session/game-session.ts`；`tests/server/full-game.test.ts` Golden（1v1/5p/指定 seat 仍消费 pick/2 人无选座 pick/真实 node:crypto 默认种子，见 `session-lifecycle.test.ts`）
- [x] 3.7 实现 `restart`：仅 finished；清旧保留 timer，保留 channel 水位，按显式 successor（含溢出）或新 crypto seed 新建所有对象并发新 started；旧 requestId 答案不可用。实现 `leave` 与外部 close→幂等 dispose（取消 pending、reject 被 catch、清队列/TTL/引用），无后台 AI/无 resume；覆盖选将/有限等待/unlimited/AI 队列/finished 各阶段断开与两连接隔离。。
  - 证据：`tests/server/session-lifecycle.test.ts`（finished restart、显式后继含溢出、默认新随机、旧 requestId/ack 隔离、leave/断线/各阶段释放）
- [x] 3.8 新建 `SessionHost`：hello 前首包/令牌由握手层或 Host 协作，已 hello 会话配额默认 8、未 start 空闲 30s、finished 保留 300s、活动局无空闲 TTL；注入配置供 fake 小值测试；出站上限默认 1024 帧/8 MiB 超限 `SLOW_CONSUMER` dispose/关闭；`shutdown` 全释放幂等。测 `SESSION_LIMIT`、idle/finished TTL 到点 bye、start 取消 idle timer、unlimited 久等不被清理、慢消费者有界。。
  - 证据：`src/server/session/host.ts`；`tests/server/session-lifecycle.test.ts`（8 配额/可注入/hello 5s/idle 30s/finished 300s/unlimited 不清理/慢消费者帧与字节上限）

## 4. 真实引擎对局、隐私与黄金回归

- [x] 4.1 写只读 DTO 的协议测试客户端/transport 内存替身与确定性选牌 bot（只回 optionId/seat/ack，可脚本注入超时/取消/非法答案）；不 import engine 私有对象来决定输入。用 SessionHost+真实 GameSession 跑通固定 seed 1v1 与 5 人完整局，覆盖选将、出牌、响应、虚拟转化/多目标 queryTargets、五谷或观星路径、伤害/濒死/终局至少代表路径；11 类 prompt 真实或逐类真实形状覆盖。。
  - 证据：`tests/server/support/{memory-client,protocol-bot,direct-golden}.ts`；`tests/server/full-game.test.ts`（真实 1v1/5p 多 seed 完整局；11 类 prompt 在真实引擎固定种子局全部出现）
- [x] 4.2 golden：同 seed、同人数/座位与同显式答案序列，一边直驱真实 engine（AI delay0、相同操作）一边经服务端协议；比较最终胜方/全员身份/体力/最终公开状态与完整日志文本逐项一致；至少 1v1 与 1+ 个 5 人种子。若发现差异先找服务端 RNG/映射/日志原因，不改引擎或旧断言迁就。。
  - 证据：`tests/server/full-game.test.ts` Golden 8 例（1v1×3、5p×4、0xffffffff 种子；outcome/logs/最终 ViewerState 逐项 deep equal）
- [x] 4.3 隐私测试：真实 5 人局按每个座位调用 projectViewer，并在真实人类 wire JSON 上递归扫描——隐藏 role null、无对手手牌 id/具体牌名（只 handCount）、无 drawPile/未来牌/观星顶牌泄漏、观星牌只在本人 prompt、AI prompt/candidate 从不下线、无 internal 字段名；日志与服务端直接用 shared `logEntries` 同输入输出一致；特别测阵亡/终局揭晓与 guanxing/五谷/仁德类暗牌。。
  - 证据：`tests/server/projection-privacy.test.ts` + `full-game.test.ts` `scanWirePrivacy`（逐帧禁止键/角色可见性/只有本人 hand/prompt 只发本人/观星仅本人 prompt）
- [x] 4.4 用测试确认新测试覆盖文档列出的每个错误/竞态/生命周期分支且无 `.only/.skip`、无真实长 sleep；补足实现中发现的遗漏场景，不降低断言。。
  - 测试文件内无 `.only/.skip`；规则/计时/并发用 fake clock；真实时间只用于回环传输短等待（`loopback.test.ts`、`waitUntil`）

## 5. Node 宿主、构建与边界

- [x] 5.1 在 `package.json`/lock 安装并锁定必要依赖：运行时仅 `ws`；dev 仅 `esbuild`、`@types/node`、`@types/ws`。确认未引 tsx/zod/valibot/Express/Fastify/socket.io/前端框架/jsdom；不装全局依赖、不启产品 dev。。
  - 证据：`package.json` dependencies 仅新增 `ws`；devDependencies 仅新增 `esbuild`、`@types/node`、`@types/ws`；`pnpm-workspace.yaml` 仅 `allowBuilds: esbuild: true`（pnpm 11 项目级允许 esbuild 安装脚本）；`tmp/phase45-backend/install-*.txt`
- [x] 5.2 新增 `tsconfig.server.json`（ES2022 lib、无 DOM、types node、strict、覆盖 server/protocol/shared/engine/ai 与新 server/protocol 测试）；调整根 `tsconfig.json` 使旧 Web `tsc --noEmit` 不混入 Node-only server 且 server 专用检查完整；添加 esbuild 打包脚本与 `build:server`（类型检查后出 `dist-server/server.mjs`，node24 ESM，ws external，sourcemap 可留）、可选 `test:server`；`.gitignore` 加 `dist-server/`。现有 dev/build/test/preview/lint 脚本命令值不改成远程产品入口，phase45 不加 `start`。。
  - 证据：`tsconfig.server.json`（lib ES2022、types node、含 server/protocol/shared/engine/ai/新测试）、根 `tsconfig.json` exclude server 与 node 侧测试；`package.json` `build:server`/`test:server`；`.gitignore` `dist-server/`；`tmp/phase45-backend/build-server.txt`
- [x] 5.3 更新 `eslint.config.js` 落 design §7.3 边界：protocol 绝对纯、shared 纯领域只 engine/data、server 无 web/DOM、engine/ai 禁 server/protocol/shared/node 模块并保留旧禁则；`src/web` 暂保持旧本地 import 合法。跑 `pnpm lint` 并确认违例样例会被真实规则拒绝；只 phase46 才禁 Web→engine/ai。。
  - 证据：`eslint.config.js`；`tests/server/eslint-boundaries.test.ts`（真实 ESLint API 探针：protocol/shared/server/engine/ai 违例命中、合法依赖通过、web 旧路径仍合法）
- [x] 5.4 新建 `src/server/transport/ws-adapter.ts`：`node:http` 创建 server、`ws` noServer `/ws`、`maxPayload=65536`、只文本；绑定 `127.0.0.1` 默认端口 0；校验 Host 与存在 Origin 的精确 allowlist（默认本次规范 origin，可显式测试值，无 *）；握手 token 来自 crypto.randomBytes(32).base64url、常量时间比较，首帧 hello 5s 超时、未认证/畸形/超帧/二进制关闭；`startLoopbackServer` 返回实际 port/origin/token/close，CLI ready 只 stdout 一行握手，普通诊断 stderr 无敏感。核心 SessionHost/GameSession 用端口接口，不 import ws/http 类型。此阶段不指向真实 `dist/`、不开浏览器、不加产品 `pnpm start`。。
  - 证据：`src/server/transport/ws-adapter.ts`、`src/server/main.ts`；`tests/server/loopback.test.ts`（真实 ws/Node 24 全局 WebSocket 完整 1v1、token/Origin/Host、超帧 1009、二进制 1003、hello 超时、会话上限、断开回收、server.close）
- [x] 5.5 实现 `GET /healthz` 与只读静态（配置 staticRoot，phase45 测试临时夹具）：GET/HEAD only、`/`→index、`/assets/**`、MIME/cache headers、解码一次、拒绝 NUL/反斜杠/`.`/`..`/绝对路径/越 root/符号链接逃逸/隐藏文件/目录列表/POST；响应错误不回显绝对路径，无 CORS 星号。用真实临时根与 symlink 夹具测试可达与越界拒绝。。
  - 证据：`src/server/http/static.ts`；`tests/server/loopback.test.ts`（MIME/缓存/HEAD、穿越编码 NUL 反斜杠盘符隐藏目录、junction 越界 403、POST 等 405、错误不回显路径）
- [x] 5.6 真 loopback 黑盒：Node 24 全局 WebSocket 连接真实 port 0 服务以正确 Origin+token 完成至少一局 1v1（必要时用脚本 bot），验证 started/seq/prompt/ack/事件/终局顺序；分别测试错/缺 token、错/缺? Origin（缺 Origin 错 token 拒，合法 token 原生测试客户端可用）、错 Host/path、未 hello 超时、>64KiB 帧、二进制、坏 JSON、会话上限/慢消费者（小配额可注入）；关闭客户端/服务端后无残留 timer/Promise/监听，第二连接可正常开局。真实网络仅短 smoke，不测/不声称 Windows 防火墙或签名。。
  - 证据：`tests/server/loopback.test.ts`（15 tests：真实 loopback 黑盒；慢消费者以内存 transport 注入小配额在 `session-lifecycle.test.ts` 覆盖帧 6 与字节 600，真实慢读 socket 未端到端压测，见交付报告未测边界）

## 6. 交付验证与归档前审查

- [x] 6.1 运行根 `pnpm lint`（0 error）、`pnpm test`（原 104 文件 1604 例断言零改全过 + 新协议/shared/session/隐私/golden/WS/HTTP 测试全过；记录实际总数）、`pnpm build`（旧 Web 产物仍成功）、`pnpm build:server`（Node 类型检查+产物）、`node dist-server/server.mjs --port 0 --static <fixture>`/等价 programmatic smoke。结果与测试位置写交付记录，不能只声称。。
  - 证据：见 `tmp/phase45-backend/report.md`（pnpm lint/test/build/build:server/openspec validate 实测输出；`tmp/phase45-backend/cli-smoke.json` 为 `node dist-server/server.mjs --port 0 --static <fixture>` 真 1v1 黑盒）
- [x] 6.2 独立对抗审查：核对协议与 `Agent` 11 方法逐项一致、无 raw payload/`data/detail` 上线、每 viewer 隐私扫描、RNG 顺序/golden、ack 起点与时间竞态、断线无 dangling、loopback 令牌/Origin/静态越界、旧 Web 未误切换/未改规则技能 AI。对 finding 修复重跑 6.1，未核销项按项目 SOP 记录，不自行宣称已归档/owner 人工验收。
  - 证据：独立审查报告 `tmp/review-phase45/report.md`（2026-12-30）：结论**可签收**，未发现阻断、重要或一般功能/安全缺陷，无需退修；独立复跑 lint/test（113 files / 1713 tests）/build/build:server/test:server/openspec --strict 与真实 CLI loopback WS 整局 smoke 通过。非阻断边界与建议（真实慢 socket 未压测、phase46 hints 逐技能补齐、`trySend` 非 OPEN 语义、`handleRestart` 极端错误路径 TTL）记录在报告与决策档，**未修、不声称已修**；owner 人工验收仍未进行。
- [x] 6.3 实施验收后按 OpenSpec 归档流程同步主 spec（本 change 只给 delta，当前不改 `openspec/specs/**`）；再据实更新 CLAUDE 实施状态/目录约定与决策档状态。phase46 仍必须另立 change，以删除旧 Web 内嵌生产路径为完成条件，不以 phase45 测试通过代替切换。
  - 证据：2026-12-30 执行 `pnpm exec openspec archive phase45-authoritative-backend-foundation --yes` exit 0，归档至 `openspec/changes/archive/2026-12-30-phase45-authoritative-backend-foundation/`；官方工具新建主 spec `openspec/specs/protocol/wire-v1/spec.md`、`openspec/specs/server/session-authority/spec.md`、`openspec/specs/server/node-host/spec.md`（各 +8 Requirements；合计 +24 Requirements / 51 Scenarios，0 modified / 0 removed）；CLAUDE、决策档、docs/README 与里程碑清单已同步。`openspec list` active 为 0、`openspec list --archived` 为 43 个。owner 人工验收未进行；phase46 仍须另立 change，本批测试通过不等于产品切换。
