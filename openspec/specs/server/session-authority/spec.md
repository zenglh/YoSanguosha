# server/session-authority Specification

## Purpose

Node 权威服务端如何持有并裁决一局：每连接一个 `SessionHost`/`GameSession`，建局复现权威种子与随机消费顺序，`OutboxPresenter` 同步冻结展示事实而不阻塞规则，prompt 在展示 `ack` 达到后才发出并由服务端时钟起算，超时、取消与答案经同一原子路径结清且 fallback 与旧行为同源。这里也规定断线/重开/终局的清理与不续玩、配额/TTL/出站背压边界，以及按观察者白名单裁剪的投影与日志。

## Requirements

### Requirement: 传输无关的 SessionHost 与每连接 GameSession

`src/server` SHALL 提供进程级 `SessionHost` 与局级 `GameSession`，核心 MUST 不依赖 `ws`、`node:http` 或 DOM，只经端口、注入时钟与协议 DTO 工作。每连接至多一个单人局且连接间完全隔离；每局 MUST 新建自己的 Room/Players/AI/agents 并直接复用现有引擎与 AI（delay 0），不得重写规则/技能/AI 决策，不做账号/DB/多人类/观战。

#### Scenario: 真引擎经服务端独立成局

- **WHEN** 内存 transport 对 `SessionHost` 握手并 `start` 一个固定种子 1v1，测试客户端只读协议 DTO 并回 optionId/seat/ack 打完整局；同法跑 5 人
- **THEN** 两局都由真实 engine/ai 从选将走到 `gameOver`，服务端无导入 `src/web`、无 DOM、无规则实现副本；每局新对象、结束后可释放

#### Scenario: 两连接并发隔离

- **WHEN** 两个连接同 seed 同时开局，其中一个换答案/超时/断线/重开，另一个继续操作
- **THEN** 两个 gameId、Room、选项句柄、seq、timer 互不影响；关闭或重启其一不会给另一连接发帧或改其状态

### Requirement: 权威种子、初始化和随机数消费顺序

服务端 MUST 权威决定种子、人类座位、AI 配置与开局顺序。显式 seed SHALL 按安全整数原值使用，缺省 MUST 由 `node:crypto` 生成非零 uint32；大于 2 人 MUST 先 `room.rng.pick` 再按 `debug.seat ?? 随机` 定人（指定也先消费），2 人不消费选座且先后手仍由 `startSession` 抽取。玩家、`started`、`startSession` 的固定顺序见 design §5.2，AI MUST delayMs 0；非法 setup 不得建局或消耗随机。

#### Scenario: 5+ 人指定座位仍先消费随机

- **WHEN** 生效座位 5/6/7/8、同 seed 分别 `debug.seat` 省略和指定 1，走服务端开局；另取同 seed/人数的既有旧建局顺序作对照
- **THEN** 两种都恰在创建玩家前消费一次选座 `pick(n)`，指定 seat 只覆盖结果不跳过消费；之后牌运/身份/选将/整局与同顺序的直驱引擎一致；2 人无选座 pick，先后手仍由 startSession 随机，seat=1 只改人机座位

#### Scenario: 显式种子后继与默认新随机

- **WHEN** 显式 seed 开局后终局 `restart`，包括 seed=4294967295；以及无 seed 开局后多次重开
- **THEN** 显式链下一局 seed 为 `((prev>>>0)+1)>>>0`（溢出得 0）且 `explicitSeed` 仍 true；无 seed 每局获取新的节点密码学随机非零 uint32，不从旧 Rng 或 Math.random 取；每局都是全新 Room/Player，`started` 回报实际 seed/viewerSeat/seatCount

#### Scenario: 非法建局不消耗资源状态

- **WHEN** `start` 传非法 mode/timer/players/seat 或非整数 seed，或连接已开局再 start
- **THEN** 回 `INVALID_SETUP`/`ALREADY_STARTED`，不创建/不重置 Room，不发 started，不占 timer

### Requirement: OutboxPresenter 非阻塞与展示序列

`OutboxPresenter.onNotify` MUST 同步冻结归一事件、观察者日志与完整新 `ViewerState` 后立即返回，不得 await 动画/ack/网络；AI 与规则不因展示变慢。ConnectionChannel SHALL 每连接跨重开单调分配 `seq`/`requestId` 并按 FIFO 发展示帧；日志非空紧随原事件。`ack` MUST 只推进展示水位、幂等不倒退，只有该连接自己的局消费；询问通知、`AiThinking` 与 GameStart 前状态 MUST 不下发。路由见 protocol-v1 §6。

#### Scenario: 慢客户端不阻塞规则但只阻塞自己的决策计时

- **WHEN** 测试 transport 暂停消费/不发送 ack，Outbox 收到一串 AI 或阶段通知；随后发足额 ack
- **THEN** `onNotify` 每次同步返回且引擎已推进到需要人类输入处；事件按 seq 排在队列；未 ack 前无 prompt 帧、无 prompt timer；ack 达到依赖后才释出，其他连接不受影响

#### Scenario: 跨重开的 seq 与 requestId 不落回旧局

- **WHEN** 显式种子局跑到 gameOver，restart 后新局第一 prompt 到达，而旧局迟到的 ack/answer 还到达
- **THEN** 新局 seq 大于旧局全部 seq，requestId 不复用；旧 ack 至多等于旧水位不能达到新 prompt 的依赖；旧 answer 判 STALE_REQUEST，新局状态不受影响

### Requirement: 权威时钟与 prompt 依赖前序展示 ack 释放

RemoteHumanAgent SHALL 在引擎调用 11 个 ask 方法任一时创建 pending，`dependsOnSeq` 为当刻 Channel 最后已分配 seq，向引擎返回尚未结清的 Promise，不立即发 prompt、不设 deadline。只有 `ackSeq >= dependsOnSeq` 时服务端才 SHALL release：为 prompt 分配 seq 入队，记录释放时刻，有限档注册 deadline；因此指令计时 MUST NOT 在电脑行动、前序事件尚未展示或 prompt 尚未释放时启动。服务端 MUST 用可注入单调 `Clock.now()` 与 `Scheduler.setTimeout/clearTimeout` 作为唯一截止权威，不在 RemoteHumanAgent 内直接调用全局 timer，不依赖客户端时间/超时声明；客户端倒计时只显示。每条已释出 prompt 从释放起获得完整所选时限，不累计上一操作；`unlimited` MUST 不注册 timer、任意推进不自动提交，只由明确操作/取消/离开/断线结束。

#### Scenario: ack 是计时起点的硬门

- **WHEN** fake Clock/Scheduler 下某 prompt 的 `dependsOnSeq=10`，客户端只 ack 到 9，再推进时间远超 120 秒，然后 ack 到 10；随后推进 29999/30000 ms
- **THEN** ack 到 10 前无 prompt 帧、无 timer、时钟推进不超时、猜 requestId 答案被拒；ack 10 当刻发 prompt 并注册恰一个 30000ms deadline；29999ms 仍活动，30000ms 按共享 fallback 结清 timeout，且 releasedAt 以 ack 处理时刻计

#### Scenario: 30、60、120 秒与不限时

- **WHEN** 同一局配置 timer 分别 30/60/120/unlimited，每个新 prompt 释放后推进 fake 时间，也把手动答案拖到上一操作之后
- **THEN** 30/60/120 分别在释放后 30000/60000/120000ms 走该询问原 fallback；前一条结清后下一条重新计满；unlimited 永不注册计时器、长时间挂机无 timeout/托管，仅手动 answer 或 cancel 才结算

### Requirement: 超时、取消、答案竞态原子裁决与共享策略等价

答案、取消与超时 MUST 汇入唯一同步原子结清路径：先清 timer、清 active、发 `promptClosed(seq,reason)`，再让引擎继续；仅第一个有效事件生效。服务端 MUST 以释放时记下的 `deadlineAt` 和注入时钟判定：处理 answer/cancel 时若 `now >= deadlineAt`，即使 Scheduler 回调尚未执行也 MUST 先按 timeout fallback 结清并回 `STALE_REQUEST`；仅 `now < deadlineAt` 的有效答案胜出并清后续超时。超时与显式取消 MUST 使用共享 `fallbackFor` 产生与原 `HumanAgent` 等价的 fallback；非法答案在期限内不结清且不重置 timer。强制选牌/普通弃牌取消必须交非空 fallback，不得交 null 致引擎抛错。

#### Scenario: 逐询问 fallback 与旧行为等价

- **WHEN** 新服务端测试与保留的旧 HumanAgent fake-timer 测试对 11 类询问、forced 拼点/好施、英魂 d1tx、普通/转化弃牌、五谷/暗手牌、观星分别到点或 cancel
- **THEN** 两边产生相同引擎值与原排序（拼点最大点同点低留牌值，其余 forced 最低留牌值稳定破平；暗手牌 null 由 Rng 取；观星原序置顶）；只有一份 fallback 实现在 shared，HumanAgent 与 RemoteHumanAgent 都委托它

#### Scenario: 答案与超时竞态

- **WHEN** fake Clock/Scheduler 在 deadline 前 1ms 投递合法 answer；另局先推进时钟到 deadline 但不运行排队的 timeout 回调就投递合法 answer 或 cancel；再一局让 timeout 回调先执行后投递原 requestId 答案；最后在期限前投递非法答案再推进到期限
- **THEN** 严格提前的 answer 只 closed(answered)，排队的 timeout 不再改结果且无重复 closed；`now >= deadlineAt` 时无论回调是否已跑都只由服务端先 closed(timeout) 执行 fallback，answer/cancel 回 STALE_REQUEST；非法答案不改到期时刻，期限到仍 timeout 一次；全程无残留 timer/悬挂 Promise

### Requirement: 断线、离开与终局清理；v1 不续玩

物理连接关闭、协议 `leave`、Host `shutdown` 或未恢复的内部错误 MUST 立即启动幂等 `dispose`：取消并 reject 当前 RemoteHumanAgent 待答 Promise，清全部 session timer/TTL/队列/引用，捕获 `startSession` 因取消产生的 rejection 并不当作规则错误；不等待引擎优雅收尾、不让 AI 在无连接后继续跑、不向旧连接发帧。已连接局不得在断线后保留以等待 resume；刷新/退出即丢局，下次必须新 hello+start 新局。`leave` SHALL 尽力先发 `bye{reason:'left'}` 后关；断线通常无法收 bye。`finished` 之局 SHALL 保留连接到 restart/leave/TTL，不进 running 逻辑。协议 `resume` 不实现续玩。

#### Scenario: 任意阶段关闭都释放

- **WHEN** 连接分别在选将 prompt、有限 timer 已释放等待答案、unlimited 等待、AI/事件队列未消费与 finished 状态关闭；另一个活连接同时存在
- **THEN** 该局 active 被取消且无未处理 rejection/残留 fake timer/队列；之后推进时钟、投递旧回调或旧答案均无输出/改状态；另一连接继续正常；无 resume 快照/令牌可恢复旧局

#### Scenario: 终局重开与离开

- **WHEN** 旧局收到 gameOver 后 `restart`，以及另一局在 gameOver 前 `restart` 或终局 `leave`
- **THEN** finished 的 restart 清旧保留 timer、发新 started/新局；未完成 restart 回 NOT_FINISHED 保持原局；leave 发 bye 后关闭并 dispose；终局后仅保留到 TTL，到期发 bye 并清理

### Requirement: SessionHost 配额、TTL 与出站背压

SessionHost MUST 对所有定时资源使用注入 Clock/Scheduler 并可配置小值测试。默认 SHALL：hello 首包 5000ms 超时；已 hello 未 start 空闲 30000ms 发 `bye{reason:'idle-expired'}` 并关闭；finished 保留 300000ms 到期发 `bye{reason:'finished-expired'}` 并释放；同时最多 8 个已 hello 连接/会话，超出回 `SESSION_LIMIT` 不建局；每连接出站 FIFO 超过 1024 帧或 8 MiB 时判 `SLOW_CONSUMER` 取消该局并关闭，不无限积压、不静默丢帧。运行中有限/不限时局 MUST NOT 被空闲或绝对 TTL 自动取消，`unlimited` 一直有效直到用户/连接结束；所有释放幂等并清 timer/引用。

#### Scenario: 配额与 TTL 用 fake 时钟验证

- **WHEN** 注入 maxSessions=1、小 TTL 与 fake Scheduler，分别连接第二个已 hello 客户端、hello 后不 start、达到 finished 后不操作、活动 unlimited 久等
- **THEN** 第二个回 SESSION_LIMIT 关闭；未 start 到 30000ms 收 idle-expired 并释放槽位，期间 start 会取消该 TTL；finished 到 300000ms 收 finished-expired；活动 unlimited 超过两者时间仍活动且无 timer，不误托管

#### Scenario: 慢消费者有界背压

- **WHEN** 用测试 transport 阻塞发送/不 ack，使队列入队超过注入的帧数或字节上限
- **THEN** Outbox 入队检测越界后该局 dispose/尝试 bye slow-consumer，队列和引用释放；不无限占内存、不阻塞其他连接、不产生半截乱序帧继续写新局

### Requirement: 服务端投影与日志是唯一裁剪点

GameSession/Outbox MUST 在 Node 内保存权威 Room/Players/RNG/AI；对每个 event 当刻调用白名单 `projectViewer(session, viewerSeat)` 新建 `ViewerState`，并只按协议路由发送归一字段；绝不序列化 Room/Player 或转发 raw Notify payload/`data/detail`。日志 MUST 由共享 `logEntries(type,payload,{human:观察者})` 生成，沿用原脱敏口径；服务端内部诊断不含 token/手牌/raw payload，只在 stderr 写最小会话/错误信息。客户端传来的任何状态/对象字段 MUST NOT 被采信，AI 的人类提示只来自对一个真实人类座位的 RemoteHumanAgent。

#### Scenario: 服务端输出逐观察者扫描

- **WHEN** 5 人固定种子局真实经过 AI 摸牌、暗身份、手牌获取、观星与终局，测试同时调用投影函数为每个座位生成状态并扫描实际发给人类连接的每条 wire 帧
- **THEN** 发给人类的每份 state/event/log/prompt 只含该观察者可见事实：对手手牌仅数量、未公开 role 为 null、无 drawPile/观星顶牌/保留区/AI 内部；日志文本与旧 logEntries 同输入同输出；gameOver 才全揭晓；项目通过不含任何 raw Player/Room 字段
