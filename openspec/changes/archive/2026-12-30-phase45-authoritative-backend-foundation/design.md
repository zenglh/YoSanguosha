# Design

基线：`f3f9adc`（2026-12-30，clean）。线格式、全部 prompt/answer、事件/状态与错误码的规范正文在 [protocol-v1.md](protocol-v1.md)，本文件给职责、状态机、时序、工程与验收；两者合起来是 phase45 的实施合同。本文全部是待实施设计，不声称任何代码已存在或测试已跑。

## 1. 范围决定与可观察结果

**phase45 = 权威后端基础与服务端会话可独立运行，产品不切换。**

完成后应能观察：

1. 一个 Node 进程导入现有真实引擎/AI，经内存 transport 或真实 loopback WebSocket、使用协议 v1 作为唯一输入输出，驱动真实 1v1 与 5 人局从 `start` 到 `gameOver`，并支持 `restart`、`leave`、超时托管与断线取消。
2. 固定种子下，经过服务端的规则结果、最终状态与日志，同进程内直驱同一引擎的结果一致；唯一刻意差别是 AI 的 `delayMs` 为 0、展示不阻塞引擎、日志由服务端按观察者一次生成。
3. `pnpm lint`、`pnpm test`、`pnpm build` 全绿；`pnpm build:server` 产出的 ESM 可由 Node 24 启动，真实 WS 黑盒通过。原有引擎/技能/Web/自对弈测试文件与断言不改仍全过（目标基线 104 文件 1604 例，实施第一步实测记录实际数）。
4. `pnpm dev` 产出的页面仍是**旧浏览器内嵌引擎**，不是后端客户端；它继续可玩是过渡保护，不是本 change 验收已切换。phase45 不新增 `pnpm start`、不把同源服务指到 `dist/`、不写「已由后端运行」的界面/文档。若手工用静态服务指向旧 `dist/`，页面仍自己跑引擎、不会连 WS，不算后端 E2E。

不把 phase45 再拆成「纯协议」和「WS」两个 change。协议、提示释放/计时、投影、会话生命周期互相定义，分开会导致第一段无法独立验收真实对局；WS/HTTP 适配本身薄。Web 改造与删除内嵌路径工作量与风险独立且大，放 phase46。Godot 不在本期。最终切分见决策档。

**验收后的必删清单（phase46 出口，不在本 change 做）**：`src/web/main.ts` 的 `Room/Player/AiAgent/startSession` 运行时装配与 `makePresenter`、`HumanAgent` 生产路径、Web 原生 `seed` 生成与人类座位 RNG、`logEntries`/超时 fallback 的客户端执行、旧 `dist` 内嵌引擎构建入口；`src/web/{log,names}.ts` 的 re-export 与 `human-agent.ts` 的旧类在 phase46 迁完测试后删除。留下会形成双轨，因此 phase46 定义 验收 = 真实 WS 驱动 Web + 生产 bundle/ESLint 无 engine/AI + 删除旧路径。

## 2. 现有事实与不可破坏的接口

- `Agent` 共 11 个方法（7 必选 + 4 可选）：`askForCard`、`askForUseCard`、`askForPlayAction`、`askForCards`、`askForChoice`、`askForPlayerChosen`、`askForPlayersChosen`、`askForSkillInvoke`、`askForDiscard`、`askForCardChosen`、`askForGuanxing`（`src/engine/agent.ts:211-254`）。`RemoteHumanAgent` 必须 **11 个都实现**，这样引擎不会走缺省回退/顺序单选（`Room.askForPlayersChosen` 缺省会循环单选）。全部仍走 `Room.ask()`：先 `await notify`，再调 Agent（`src/engine/room.ts:633-648`）。
- `Room.notify` await `Presenter.onNotify`（`room.ts:574-575`）；`OutboxPresenter.onNotify` 返回 `void`（同步入队，不返回悬挂 Promise），即可解除规则对展示的等待，无需改引擎。
- `startSession` 固定顺序：装牌堆洗牌 → 2 人 `room.rng.pick` 选主公 → 分身份 → 选将（`ChoiceAsked`，在 `GameStart` 前）→ `GameStart` → 每人摸 4 → `room.start()` 跑到终局（`src/engine/session.ts:39-64`）。不改这个函数。
- 两种“null”不同：Agent 的 `null` 是放弃/暗手牌语义；`DiscardRequest.allowCancel` 用 `[]`。`GuanxingAnswer` 的牌对象会被 `arrangeDrawPile` 直接拼进牌堆（`room.ts:904,1173-1178`），Remote 必须由 id 映射回本次 `req.cards` 原实例。
- 虚拟候选 id<0 每 Room 从 -1 开始、写入 `room.cards` 后随 Room 回收（`room.ts:122,528-542`）；同一实体可产生不同虚拟候选（连环使用/重铸）。负 id 绝非全局键，所以协议用请求级 `optionId`。
- 原 Web 展示层节拍 `HOLD_MS`/`sleep` 留客户端；AI `delayMs:650` 只是旧展示停顿。服务端 `AiAgent({delayMs:0})` 不启动 timer；AI 的询问/思考通知不进协议。
- 模块级规则/数据注册表在生产只读，运行期 RPC 不得调用 `registerCardDef/registerEquipSkill`；每次开局新建全部 `Room/Player/AiAgent/RemoteHumanAgent`，不复用跨局 Player（AI 的 WeakMap 以 Player 为键，复用会串状态）。

## 3. 目标组件与依赖边界

```
┌──────────────────────── Node 单进程（未来可 stdio sidecar） ───────────────────────┐
│ src/server/transport/ws + static/http（唯一懂 ws、http、Socket 的地方）              │
│        │ 文本帧/已解析 ClientMessage                    ▲ ServerMessage 文本帧       │
│        ▼                                                │                              │
│ SessionHost（连接准入、令牌、配额、TTL、dispose、关停）     ConnectionChannel（seq/ack/队列）│
│        │                                                ▲                              │
│        ▼                                                │                              │
│ GameSession（一局；持有 Room、Player、AiAgent(0)、RemoteHumanAgent、OutboxPresenter）│
│    │ 调用现有 startSession/Room ──► src/engine + src/ai（规则/AI 零改动）              │
│    ├─ RemoteHumanAgent（已释放 prompt 的答案/超时/取消原子竞赛）──► shared/timeout-policy │
│    └─ OutboxPresenter.onNotify（同步冻结）──► projection/viewer + shared/log ──► channel   │
│ src/protocol（纯 DTO/守卫） ◄── 仅类型/值转换 ── server；未来 Web/Godot 共用 fixtures       │
└──────────────────────────────────────────────────────────────────────────────────────┘
旧 src/web/main.ts（phase45 不动产品路径，仍内嵌）──► engine/ai；只经 re-export 使用 shared
```

| 目录 | 职责 | 允许依赖 | 禁止 |
|---|---|---|---|
| `src/engine/**` | 规则 | 自身、数据；现状 | 不改；继续无 DOM/Node 模块/web/ai/protocol/server |
| `src/ai/**` | AI 决策 | engine | 不改决策；不依赖 web/server/protocol/Node 模块 |
| `src/protocol/**` | v1 常量、DTO types、错误码、`parseClientMessage/parseServerMessage`、纯构造 helpers（如 card view guard） | 只自身与 ES 标准库 | engine/ai/web/server/shared/node:*；DOM/Node globals；I/O、Random、定时器 |
| `src/shared/**` | 纯、可两边调用的领域策略：`names.ts`、`log.ts`、`timeout-policy.ts`、`game-setup.ts` | engine 只读类型/枚举/纯 helper、自身、data JSON | web/server/protocol/node:*；DOM/timers/crypto；可变全局状态；`Math.random` |
| `src/server/**` | Node 权威：host/session/prompt/projection/hints/transport/static | Node 内置、`ws`、engine/ai/protocol/shared | `src/web/**`；DOM globals/`document`/`window`；规则复制或 AI 决策改写 |
| `src/web/**` | phase45 仍旧浏览器应用；只把被搬走的纯函数 re-export | 现状允许 engine/ai/data/shared | 本 change 不加新的 server/protocol 运行时依赖；phase46 才收紧为只 protocol+自身 |

`src/server` 内再分 `session/`（host/game-session/remote-human-agent/channel/clock）、`projection/`（viewer/events/hints/outcome）、`transport/`（ws-adapter）、`http/`（static/health）、`main.ts`。`SessionHost/GameSession/RemoteHumanAgent/OutboxPresenter` **不得 import `ws` 或 `node:http` 类型**，只认 `ConnectionPort/Clock/Scheduler`，为未来 stdio 保留可插入点；只有 `transport/ws-adapter.ts` 与 `http/` 懂套接字。

## 4. 共享纯策略只搬一份

### 4.1 日志与名称

- 把 `src/web/log.ts` 实现移到 `src/shared/log.ts`，把 `src/web/names.ts` 移到 `src/shared/names.ts`，修正其相对 import（数据 JSON 用 `../data/...`）。`logEntries`、`formatLog`、`LogEntry/LogViewer`、`names` 所有导出签名与文案保持；`logEntries` 仍只读 `Notify` 原始负载 + `viewer.human` 的公开字段，不读 Room。
- `src/web/log.ts` 与 `src/web/names.ts` 变薄兼容出口：`export * from '../shared/log'` / `'../shared/names'`。旧 `main.ts/table.ts/request.ts/grace.ts/...` 与现有测试的 import 不改也全过。服务器只 import `shared/log`，不 import `web/**`。
- 这是移动实现不是复制文案。phase46 删除 Web 对 `logEntries` 的调用与 re-export；测试 import 迁到 `shared`，只留一份。

### 4.2 超时/取消策略

- `src/shared/timeout-policy.ts` 持 `fallbackCardValue(card)`、`forcedFallback(req)` 原样与 `fallbackFor(kind, req)`（表见 protocol-v1 §5.1）。返回引擎期望的原始类型（`Card|null`、`Card[]|null`、`boolean`、`string`、`Player[]|null` 等）。
- `src/web/human-agent.ts` 保留 `HumanAgent` 类供旧 Web；删除重复的逐方法 fallback 表达式，改委托共享表；仍 re-export `fallbackCardValue/forcedFallback` 保持旧 import。计时/回调/异常清理的现有行为与 `tests/phase44-setup-timer.test.ts` 等不改断言全过。
- `RemoteHumanAgent` 用同一 `fallbackFor` 在服务端 timer 到期或显式 `cancel` 时生成值。它不实现 fallback 常量；新增/调整托管策略只改共享一处，两个宿主同时受影响并跑两边测试。

### 4.3 模式与时限映射

- 新增 `src/shared/game-setup.ts`：`GameMode/TimerPreset`、`seatsForMode`、`timeoutMsFor`、默认值、超时毫秒表等纯规则；`src/web/setup.ts` 改为从这里 re-export/内部使用，保留 UI 文案/URL 解析/`formatCountdown` 与现有导出。服务端 `GameSession` 与协议校验只认这一份映射（协议 type literal 只是线枚举，不重复算法）。`seed` 后继纯函数仍留 `web/seed.ts` 至 phase46；服务端显式种子自实现 `successorSeed` 时须与现有 `((prev>>>0)+1)>>>0` 逐值单测对齐，或把该纯函数一并放共享避免两份。

## 5. 会话权威与生命周期

### 5.1 进程/连接/局

- `SessionHost`：进程级、内存态。`accept(port, meta)` 建 `ConnectionChannel`；每连接最多一个活动 `GameSession`，没有跨连接 `sessionId` 寻址、观战、多人类或房间大厅。不同连接即不同单人局，各自 Room/Players/AI/clock/timers/oc；关闭一个不影响另一个。
- 默认上限：**8 个已 hello 的连接/会话**（测试可注入更小值）、首包 hello 超时 **5000 ms**、已 hello 未 start 的空闲 **30000 ms**、`finished` 终局保留 **300000 ms**。活动中的有限/不限时局没有额外空闲/绝对 TTL：`unlimited` 玩家可以一直想。TTL 到只释放自己的连接/局：未 start 回 `bye idle-expired`；finished 回 `bye finished-expired` 并关闭；不操作规则、不自动结束对局。上限由 hello 准入检查，超限回 `SESSION_LIMIT` 并关，不分配会话。
- 出站背压：ConnectionChannel 队列默认最多 **1024 帧或 8 MiB 字节**（先到为准；测试注入小值）。`OutboxPresenter` 不会 await 网络；入队超限视为慢消费者，丢弃该局、回/尝试 `bye slow-consumer`、关连接。正常本地客户端不得触发。入站守卫先于业务，单帧 64 KiB 上限由 ws `maxPayload` 与 guard 双重把关；超限为 `PAYLOAD_TOO_LARGE`/1009 关闭。没有隐式节流规则/AI，也没有真实 wall-clock 单测 sleep。
- `dispose` 幂等：清所有 timer/TTL/outbox queue，标记 channel 关闭，拒绝当前 pending Agent Promise（内部取消错误），`startSession` 的拒绝必须被 GameSession catch 且视为正常取消；清空对 Room/Players/AI/log/投影元数据引用；之后任何迟到回调/定时器/输出都 no-op。正常完成 `startSession` 后进入 `finished`，仅保留已序列化结果到重开/离开/TTL。

### 5.2 新建一局：种子、座位与 RNG 顺序

`GameSession.start(setup)` 只在 idle 连接调用一次，顺序固定：

1. 校验 setup（协议 guard 已做形状/枚举，业务再查 `seatCount`、seat 范围）。`seatCount = debug.players ?? seatsForMode(mode)`，产品即 2 或 5，调试可 6/7/8。有效时限 30/60/120/unlimited。
2. 决定种子：`setup.seed !== undefined` 用该安全整数原值并记 `explicitSeed=true`；否则 `node:crypto.randomInt(0, 2^32)` 风格取 uint32，0 归一为 1（同现 `newSeed` 口径），记 `explicitSeed=false`。种子不使用 `Math.random`。`started.setup.seed` 回实际值。
3. 新建 `Room({seed, presenter: outboxPresenter})` 与仅属于该局的 `RemoteHumanAgent`。**在 `startSession` 前**确定人类座位：若 `seatCount > 2`，无条件先执行一次 `room.rng.pick([0..seatCount-1])`；即使 `debug.seat` 指定也先消费这次随机以防随机流错位；最终 `humanSeat = debug.seat ?? randomSeat`。若 `seatCount === 2` 不消费选座随机：`humanSeat = debug.seat ?? 0`（`debug.seat=1` 保留）。越界在协议层已拒绝，不再静默夹取。
4. 按 seat 0..n-1 新建 `Player(seat, seat, isHuman?'你':`电脑${seat}`, 4, agent)`；人类座位 agent 为 `RemoteHumanAgent`，其余 `new AiAgent({delayMs:0})`。`room.addPlayer` 逐个加入。玩家名/初始体力与旧 Web 一致，只有 AI 延迟不同。`started` 在玩家已建后发出（seq=通道下一个），包含 viewerSeat/生效 seatCount/seed/名单；此时尚未 `startSession`。
5. 调用并 await `startSession(room, players)`。其内部洗牌、2 人选主公、身份、选将、发牌、开始全部保持原样。Outbox 在 `GameStart` 前只允许选将 prompts；到 `GameStart` 才发整表 state。
6. 正常 resolve 时 Outbox 已同步入队 `gameOver` 与终局日志，GameSession 进 `finished` 并启动保留 TTL；若被取消 reject 已 dispose 则忽略；其他异常仅服务端 stderr 记诊断、尽力 `error INTERNAL`/`bye protocol-error`，不泄漏 raw 牌局。

**RNG 消费核算**：`Room` 构造不消费随机；多于 2 人的随机人类座位是 `startSession` 之前的一次 `pick(n)`；`startSession` 首先 `buildStandardDeck(room)`（用注入 `Rng` 的 `shuffle`），2 人再 `pick` 主公座位；随后身份/选将等原有消费不变。`AiAgent` 的 `WeakMap`/策略缓存不参与 RNG 选牌；所有随机都只来自该 Room 的 `Rng`。同 seed 的对照测试必须按相同人数/座位/显式或随机种子走这个顺序，不能给服务端“优化”少消费一次。

**重开**：`restart` 仅 `finished`。撤销旧局 TTL，旧局已无 pending/session timer；保留连接级 seq/requestId/ack 水位与 setup/时限。下一 seed：初始显式种子局（及后续链）用 `successorSeed(上一局实际 seed)`，即 uint32 加一溢出回 0；默认随机局每局重新 `node:crypto` 取非零 uint32。新局全新 Room/Players/AI/agents，不复用任何对象。新 `gameId`、`started.seq` 取连接下一个，`gameId` 不参与鉴权。若首局显式 `seed=4294967295`，下一局为 0 的确定性链要测。旧局未携带/迟到 answer 因 requestId 不匹配且不活动被拒。`leave` 或连接关闭后同连接没有再开局的语义（leave 后关闭）；新局重新 hello/start。

### 5.3 `RemoteHumanAgent`、提示释放与时钟

接口：`RemoteHumanAgent implements Agent`，持有会话只读 `Room`? 它不需要 Room 读取，只要被问 `player/req` 和发送前所需投影表；目标查询才读 Room。核心字段：`active: Pending | null`、`channel`、`scheduler`、`timeoutMs`、`createPrompt(kind, req)`、取消回调。引擎一次只问一个玩家/一条当前人类请求；若已有 active 再入是编程错误。

`Pending` 内部形状（示例，不是线上 DTO）：`{requestId, kind, seat, engineReq, options: Map<optionId, Card|Card[]> , promptBody, dependsOnSeq, state:'waiting-ack'|'released'|'settled', timer?: TimerHandle, deadlineAt?: number, resolve, reject}`。收到 Agent 方法时：

1. 为本次 `req` 建 `PromptBody` 与 option 表，`optionId` 请求内唯一；不冻结到线上之外还保留原 `Card/Player` 引用。`dependsOnSeq = channel.lastAssignedSeq`；`active` 置 `waiting-ack`。
2. 返回一个 Promise 交引擎 await。此刻不发送 `prompt`、不设 deadline。
3. `channel` 在 `ack` 增加后询问 active：若 `waiting-ack` 且 `ackSeq >= dependsOnSeq`，调用 `release()`。若创建时已满足（例如之前所有 seq 已 ack），可同步 release。`release()`：分配新 seq，发 `prompt {timer}`，状态 `released`；有限档以注入 `Clock.now()` 记 `deadlineAt = releaseTime + timeoutMs` 并向 `Scheduler.setTimeout` 注册；`unlimited` 不注册。计时从释放这一刻起，不计入此前电脑/动画/尚未确认展示的时间。
4. 释出后收到 `answer/cancel`：先检查 `active` 仍同 requestId、`state === 'released'`，否则错误。有限档若处理入站时 `Clock.now() >= deadlineAt`，先执行 `settle('timeout', fallback)`，再把该入站回 `STALE_REQUEST`，不校验答案；即使 Scheduler 的 timeout 回调因事件循环延迟尚未执行，也不能由迟到消息抢先。仅当 `now < deadlineAt` 时 `answer` 经校验/映射进入 `settle('answered', engineValue)`，或 `cancel` 进入 `settle('cancelled', fallback)`。Scheduler 回调只在仍活动时调用 `settle('timeout', fallbackFor(kind, engineReq))`。
5. `settle` 是**唯一**结清入口，JS 单线程内同步完成：若已 settled 则 no-op；清 timer/`deadlineAt`；`active=null`；分配下一个 seq 发 `promptClosed{requestId,reason}`；随后才调用原 Promise 的 `resolve`（或仅 dispose 时 reject）让引擎继续。因 closed 先入队，后续 event/log/prompt 的 seq 必在其后。正常 answered/cancelled/timeout 都计入规则事实，不是错误。
6. **期限判定含等号，超时优先于同刻/迟到入站**：`now < deadlineAt` 的有效答案先到则 settle 清 timer，之后排队的 timeout 回调看到不活动→no-op；`now >= deadlineAt` 时无论是 Scheduler 先回调还是 answer/cancel 先被读到，都只按 `timeout` 结清，入站（如有）为 `STALE_REQUEST`。循环延迟只可能让超时回调晚执行，不能把已过期答案变合法；入站处理时主动补结算消除顺序歧义。严格期限内到达的非法答案仍不调用 settle、不清/不重置 timer；若已到期则按上述超时结清后回 `STALE_REQUEST`。

`clock.ts`：`Clock { now(): number }` 以单调毫秒为准（真实实现 `performance.now()`，不要用可回拨墙钟算 deadline）；`Scheduler { setTimeout(cb, ms): TimerHandle; clearTimeout(handle) }` 真实实现包 Node timers，测试用可手动推进的 fake `{advance(ms)}`，所有定时注册可观察。每次 GameSession/Host 注入同一对或可替换实现，不直接 `import` 全局 timer。TimeoutPolicy 不设独立“稍晚再催”的二次 timer；`settle` 入站按 `deadlineAt` 裁决，Scheduler 回调到点兜底。服务器不发绝对墙钟 deadline，客户端显示的本地倒计时无权威；协议 timer 只给模式与时长。

Prompt 只等 `ack` 不按时间释放：客户端不 ack 等于它自己还没展示到可决策处，服务端保持等待，不扣思考时间也不自动托管。这不会阻塞其他连接；单连接只有自己的局受影响。`unlimited` 即使已释放也不自动操作，只有主动答案/取消/离开/断线/进程退出。显式 `cancel` 与 timeout 共用 fallback，因此 forced 拼点仍自动出牌，普通弃牌仍取前 N，转化选源返回 `[]`，观星返回原序置顶。

### 5.4 ConnectionChannel / seq / ack

每物理连接建一个 Channel，含 `seq=0`、`requestId` 计数、`ackSeq=0`、有界 FIFO。`nextSeq()` 同步递增产生整数，`nextRequestId()` 不复用；GameSession 重开只换绑定对象，不重置 Channel。每条 `started/event/log/prompt/promptClosed/gameOver` 入队即分配 seq，WebSocket adapter 按 FIFO `send`。`ack` 只做水位 `max`，幂等、不倒退，更新后检查当前等待 ack 的 pending。`targets/error/bye/hello` 不入展示序列。客户端应只在已处理/渲染完该 seq 及之前所有展示帧后发累计 ack；可以批量只发最高值；ack 不表示答案被接受，也不确认引擎状态。新局续用旧水位不会释放任何新 prompt，因为新 prompt 的 `dependsOnSeq` 至少是 `started` 的更大 seq。

Outbox 与 Remote 都只经 Channel 的同步 `enqueue(frame)`；它不等待 socket drain。已有测试可用内存 transport 同步抓帧/阻塞发送以证明 `onNotify` 仍立即返回。

## 6. 投影、事件与隐藏信息

- `projectViewer(session, viewerSeat)`（服务器内部，返回新 plain `ViewerState`）只按 protocol-v1 §6 白名单构造。输入来自权威 Room/Players 与 Outbox 追踪的 `turnSeat`；输出是同步深拷贝的 primitive/array/object，冻结前完成，不保留 `Card/Player` 引用或 raw payload。Outbox 不在稍后 async 再读可能已变的 Room。
- **时机**：`started` 不调全表投影；`GameStart` 前不投影任何 state（以防带出已分配但尚未公开的身份）；`GameStart` 及以后每个非询问通知当刻投影。`OutboxPresenter.onNotify(type,payload)` 同步：过滤规则→若 `GameStart`/普通通知计算 event（`projectViewer` + 归一字段）→执行 `logEntries(type,payload,{human})`→入队 event/gameOver、再非空日志→立即返回 `void`。不 mutate engine payload；`CardsDrawn` 等共享对象只读。`turnSeat` 在 TurnStart 更新、TurnEnd 清空，事件 payload 用当时值。`SkillUsed.detail` 不读进出站 DTO（日志函数可读公开字段生成文本）。
- **裁剪口径唯一**：日志脱敏继续由共享 `logEntries` 真实权威 `human` 产生；state 只按白名单给字段；prompt 只发被问人类且候选是引擎已经给该玩家的决策输入；AI 的候选永不进 Outbox。观星顶牌仅出现在该人类自己的 `guanxing.cards`（及既有日志只写张数），不进 `ViewerState`/其他事件/日志。对手手牌只在服务端 `Player.hand` 与 handCount；`ViewerState.hand` 只本人。身份可见性如协议 §6，终局才全员揭晓。虚拟延时保留区实体不单列。绝不发 `JSON.stringify(room)`、`structuredClone(player)`、spread raw payload 或把 `data` 直接输出；禁止黑名单删字段。
- **事件归一**不是重写规则：每个 raw 通知只映射成协议表中的一个展示事实，状态完整性由内嵌 `ViewerState` 保证，规则/AI 不消费这些 DTO。五谷由公开事件 `cards-revealed(reason='amazing_grace')`、`grace-picked`、`grace-finished` 驱动展示；最终真实入手仍看后续 `CardsObtained` 产生的 state/日志。`gameOver` 的 outcome 直接从权威 winners 与全部真实 role 构造，不依赖客户端猜。
- **v1 自举/增量边界**：首连靠 `started` 元数据 + `game-started.state` + 后续每个 event 的完整新 state；不实现按需 `snapshot` 消息、事件重放游标、resume。`hello.resumable:false`；`resume` 保留但 `RESUME_UNSUPPORTED`。因为断线即取消，不需要在无连接时保存权威状态或在重连时重建 pending timer。若未来续玩，另立 change 设计带生命周期绑定的 snapshot/恢复剩余 deadline/客户端重同步，不能拿当前 `ViewerState` 偷渡。

## 7. Node 承载、构建与依赖

### 7.1 依赖（实施阶段才安装）

| 依赖 | 类型 | 必要性 |
|---|---|---|
| `ws` | dependencies（运行时唯一新增） | Node 24 无内置 WebSocket **server**；在 `/ws` 做标准 WS 升级/帧/关闭。无 socket.io/express/fastify |
| `esbuild` | devDependencies | 打包 `src/server`+engine/ai/protocol/shared/data 为单个 Node ESM；Node 24 `strip` 不支持现有参数属性、bundler import、JSON 等；esbuild 同时满足构建，不装 tsx |
| `@types/node` | devDependencies | Node tsconfig 对 `node:http/crypto/process` 类型检查 |
| `@types/ws` | devDependencies | `ws` 的 TypeScript 声明 |

不引 zod/valibot（手写 guard 已定）、React/状态库、测试框架、jsdom、进程管理器或打包器全家桶。Vitest 已能直接跑 TS 测试，无需新测试依赖。`ws`/esbuild 版本实施时按当前 registry 锁进 pnpm lock，不在本规格写死。

### 7.2 编译/脚本分工

- 新增 `tsconfig.server.json`（extends base 或独立 options）：`lib: ["ES2022"]`（**无 DOM**）、`types: ["node"]`、`moduleResolution` 沿用 bundler、strict/noEmit；include `src/server`、`src/protocol`、`src/shared`、其依赖的 engine/ai、以及 `tests/protocol`、`tests/server`。验证 Node 侧编译期看不到 DOM globals。根 `tsconfig.json` 的 `tsc --noEmit` 仍是 Web 检查，必须排除 Node-only server 与其测试（或纳入 `src/server/**` 时只给纯类型且不误用 DOM）；推荐 base exclude `src/server/**`、`tests/server/**` 并保持旧 Web 检查零变化，server 由专用 config 完整检查。`src/protocol` 同时被两端检查。
- `esbuild` 入口 `src/server/main.ts`（导出 `startLoopbackServer` 与 CLI 分发），bundle、platform=node、format=esm、target=node24、`--external:ws`、outfile `dist-server/server.mjs`、sourcemap 可留。引擎/数据都在 bundle 内；`@types` 不运行。`dist-server/` 新增 `.gitignore`，不提交产物。输出与 Vite `dist/` 分开，不覆盖 Web。
- `package.json` 现有 `dev/build/preview/test/test:watch/lint` 命令与语义不改。新增 `build:server`（先 `tsc --noEmit -p tsconfig.server.json` 再 esbuild）、可选 `test:server`（定向 `vitest run tests/protocol tests/server` 便捷命令）。现有 `pnpm test` 因 vitest include `tests/**/*.test.ts` 自动包括新测试；`pnpm lint` 自动扫新 TS。**phase45 不新增/不执行 `pnpm start` 产品入口**；CLI 可通过 `node dist-server/server.mjs --port 0 --static <测试目录>` 手工运行做黑盒验收。
- **phase46** 才改产品 scripts：`start` = 构建后的 Node 同源服务（Web dist + WS）；`dev` = Vite HMR 与后端并行并代理 `/ws` 到明确 dev 端口；`build` = Web 与 server 都构建；`test/lint` 加入 Web 边界断言。静态服务 phase45 已实现但仅以 fixture 验收，phase46 才把它指向真实 Web 产物并作为唯一产品源。

### 7.3 ESLint 边界落地时点

- 本 change 落地：engine/ai `no-restricted-imports` 增禁 `**/server/**`、`**/protocol/**`、`node:*` 与 Node 内置模块；保留零 DOM/`Math.random`；AI 使用 timer 的既有代码不动，但 delayMs0 路径不注册。`src/protocol/**` 禁任何跨层 import、DOM/Node globals/React 等、定时器、`Math.random`。`src/shared/**` 仅允许自身/engine 只读/JSON，禁 web/server/protocol/node:*、DOM、timer/crypto/`Math.random`。`src/server/**` 禁 `**/web/**`、DOM globals；允许 Node/`ws` 与允许层，禁 `Math.random`（随机只走 node:crypto 或 room.rng）。测试文件不套生产 globals 限制但不得改断言绕过。
- phase46 落地：`src/web/**` 禁 engine/ai/server/shared 运行时与 Node imports，只协议+自身；删除 re-export shim 后删除 shared 给旧 Web 的兼容；构建后检查 Web bundle 不含 engine/AI/数据权威副本。phase45 的 `src/web` 仍允许旧本地路径，不能用 lint 提前禁了它导致 `pnpm build` 红。

## 8. loopback HTTP/WS 安全

- `startLoopbackServer({ port?: number, staticRoot?: string, allowedOrigins?, maxSessions?, ...测试时钟注入 })` 只 `server.listen(port ?? 0, '127.0.0.1')`；返回实际 `port`、规范 `origin`（`http://127.0.0.1:<实际端口>`）、随机 `token`（`crypto.randomBytes(32).toString('base64url')`，≥43 字符）、`close()`。不监听 `0.0.0.0`/`::`；不自动开浏览器/不默认指向仓库 `dist`。CLI 就绪时只在 stdout 写一行给父进程的 JSON 握手（端口/token），普通日志走 stderr，绝不把 token 写入日志文件。
- HTTP：只接受本机 Host 白名单（`127.0.0.1:<port>`；若显式用 localhost 则仅对应项），防 DNS rebinding；`GET /healthz` 返回 200 JSON 健康；`GET /ws` 是升级入口非 200；静态仅 GET/HEAD，从配置 `staticRoot` 服务 `/`→`index.html`、`/assets/**` 常规文件。URL 先解码一次、拒绝 NUL/反斜杠/绝对盘符/`.`/`..` 段；`path.resolve` 后仍在 root 内，真实路径 `realpath` 再确认防符号链接逃逸；目录不列举（404/403），不服务隐藏文件；明确 MIME 白名单（html、js/mjs、css、json、png、jpg/jpeg、gif、webp、svg、ico、ogg、mp3、wav、woff、woff2、ttf 由固定扩展名表映射，未知类型不按脚本执行）；`index.html` no-store，带 hash 静态资源可 immutable。错误不回显绝对路径/栈。无 CORS 通配、无上传、无任意 API、无 cookie/auth 账号。
- WS：同一 HTTP server `upgrade` 仅 `/ws`；`ws` `noServer:true`、`maxPayload=65536`。升级前校验合法 Host、路径；存在 `Origin` 时必须是精确 allowlist（默认仅本次规范 origin；dev/test 显式传值，无 `*`、无前缀模糊）；浏览器跨站 Origin 直接被 403 拒绝，不建立 WS。无 Origin（非浏览器原生/测试）允许进入令牌校验，不因此绕过 token。握手 `hello` 5 秒超时、首帧必须文本 JSON v1 hello；对照常量 token 做长度/常量时间比较；错误 Origin→HTTP 403，错/缺 token→`error UNAUTHENTICATED` 后 policy close，超时→`error UNAUTHENTICATED`/bye 后关（不泄露是否接近正确）。`resume` 不支持。
- **威胁模型**：防恶意网页通过浏览器跨源连本机、防别的本地进程误连/顺手驱动（随机令牌）、防路径逃逸、防畸形帧/慢消费者拖垮进程/跨局串数据。**不防**本机主人改自己的客户端、读自己进程内存或作弊；单机不需要账号/DB/云/反作弊。未来若绑非 loopback/LAN/公网，必须另立安全设计（TLS、强认证授权、限流、审计等），不得只改 host。

## 9. 验收矩阵（实施完成后必须真实执行）

| 层 | 新增测试（建议 `tests/protocol/`、`tests/server/`） | 断言 |
|---|---|---|
| 协议 | 守卫/fixtures 表驱动 | 所有 client/server 帧合法样例通过；未知键/缺键/错版本/错类型/重复 id/超上限/未知错误枚举拒绝；11 类 prompt 的合法 answer 与每类典型非法 answer；JSON fixtures 不含 engine/TS 依赖 |
| 共享策略回归 | 迁后旧测试 + 新直接测试 | `fallbackFor` 11 行逐项与旧 `HumanAgent` 一致；`forcedFallback` 拼点最大点/留牌价值排序逐项；log/names 旧测试零改动通过；不存第二份实现（re-export 不是复制） |
| 权威时钟 | fake Clock/Scheduler 单测 | `ack < dependsOnSeq`：无 prompt 帧、无 timer、答案拒绝；达到才发 prompt 并刚好注册一个 timer；30/60/120 的 `ms-1` 未结清、`ms` fallback 与 closed(timeout)；unlimited 无 timer、长推进不自动；answer-before-timeout、timeout-before-answer、取消与超时同 tick、非法答案不重置、重复/迟到 STALE、无残留 timer |
| 会话生命周期 | 内存 transport + host fake clock | 首连 started 顺序；5+ 人指定/不指定 seat 都消费 seat RNG 且同 seed 与旧规则对照；2 人先手随机；explicit successor 含边界 0xffffffff；默认新随机不复用；restart 仅 finished、旧局迟到被拒；leave/close 立刻取消无悬挂 Promise/unhandled rejection；多连接并发隔离；配额、首包/空闲/finished TTL、慢队列上限 fake 验证 |
| 完整对局 | 真实引擎、协议测试 bot（只读 DTO/只回 optionId/seat），固定 seed | 1v1 与 5 人各至少一局真实打到 `gameOver`，含选将、出牌、响应、虚拟转化、目标查询、至少一次超时托管/取消与重开；全程无未处理异常/无卡死；11 种 prompt 真实出现覆盖或逐类单元+至少真实关键类 |
| Golden | 同 seed 直接进程内引擎 vs 经 server | 同一操作序列最终胜方/全员身份/体力/手牌数量及公开最终状态、完整日志文本逐项一致；无超时路径用答案立即提交；AI delay0 两边相同；证明投影/时钟未漂移规则 |
| 隐私 | per-viewer 投影单测 + 拦截真实 wire JSON 文本/对象 | 隐藏身份为 null（仅主公/自己/阵亡/终局可见）；对手手牌 id/牌名/具体牌不在给该观察者任何 event/log/prompt 中，仅 handCount；drawPile/未来牌/guanxing 顶牌只在该人类自己的 guanxing prompt、不出现在日志/state/其他座位投影；AI candidate/prompt 从不下发；日志裁剪与旧 `logEntries` 一致；禁止键扫描 `room/agent/drawPile/rng/wrappedCards/...` |
| WS/HTTP 真 loopback | 启动真实 `startLoopbackServer({port:0, staticRoot: tempFixture})` + Node 24 全局 WebSocket 客户端 | 实际端口/Origin 正常连接并用协议打完至少一局 1v1；错误/缺 token、错/缺 Origin（浏览器头）、错 Host/路径、缺 hello 超时、64KiB 超帧/二进制、慢消费者均拒绝并按码关闭；关闭客户端后服务端会话/timer 清理且第二连接仍可开局；两并发独立；服务器 `close()` 回收监听/连接。静态 fixture 的 GET/HEAD、MIME、index/资产可达，`../`、编码穿越、反斜杠、绝对路径、NUL、symlink 出 root、目录列举、POST 全部拒绝。仅用真实 timer 等传输超时这一小节，不用真实 sleep 跑规则/长计时 |

命令验收（实施后）：`pnpm lint`、`pnpm test`（保留的旧文件/例数加新测试全绿，无 `.only/.skip` 掩盖）、`pnpm build`（旧 Web 构建仍成功）、`pnpm build:server`（Node 类型检查 + 产出）、用真实 Node 启动 `dist-server/server.mjs` 的黑盒 smoke。验证记录写实施交付物，不改旧测试期望来适配新后端。未在本机自动化覆盖的边界明确写：真实 Windows 防火墙弹窗/安装包签名、真实网络延迟/大并发性能、真实浏览器 Web 新客户端（phase46）、Godot/stdio（以后）。不新增 jsdom 模拟 DOM，不把未测说成测过。

## 10. 风险、迁移与完成条件

| 风险 | 控制 |
|---|---|
| 规则被后端重写一份 | 后端只调用 engine/ai 原函数；不复制 `canSelectTarget`/技能/身份/胜负；golden 与旧测试双保险。服务端仅做 DTO→权威对象映射与调用已有校验判据 |
| 投影漏字段或泄密 | 白名单构造、无 raw spread、所有 event 带新构造 state、逐座位/逐 wire 扫描；raw `Notify.data/detail` 永不出连接；日志只由共享脱敏函数产出 |
| 计时起点/托管变化 | prompt 释放后才注册 timer；fake clock 精确 ms 断言；fallback 共享表原值搬迁并由旧测试+新测试同时锁 |
| 同种子漂移 | 建局步骤固定并逐项测 RNG 消费，特别是指定 seat 仍先 pick、2 人先手、显式 successor；golden 对照直接引擎 |
| 断线/重开异步污染 | 每局新对象；dispose 幂等并 reject pending、catch 引擎展开；Channel seq/requestId 跨局单调；旧答案无法匹配 |
| 范围膨胀成长期双轨/UI 重构 | phase45 明确不切产品入口；phase46 才切换并删除旧 Web 生产路径，验收条件写死；Godot/续玩不进 |
| 构建/依赖过度 | 唯一 runtime ws、唯一打包 esbuild；Node 专用 tsconfig 无 DOM；现有脚本不改名不改产品行为。Windows 防火墙/分发签名属未来 sidecar 交付，不在本期假装已解 |

完成 = protocol-v1/design 的 MUST 在代码、fixtures 与上述自动测试可核验；旧套件仍绿；后端可独立真实跑完整单机局；没有改规则/技能/AI 决策/产品 Web 入口；没有实现 resume/Godot/DB。之后另开 phase46（建议名 `phase46-web-remote-client-cutover`，序号按届时规则由 owner/规划确认，不在本 change 预分配规范），再以后是 Godot/协议续玩独立变更。
