# protocol/wire-v1 Specification

## Purpose

权威后端与浏览器、未来 Godot 及测试客户端之间的封闭 JSON 线协议 v1。这里规定线上合同：版本与帧形状、握手与控制帧、11 类 prompt 及其答案的请求级 `optionId` 映射、稳定错误码与拒绝语义、归一事件与每帧完整 `ViewerState`、白名单提示投影与日志裁剪。规则本身不在这里，仍归引擎。

## Requirements

### Requirement: 协议 v1 的文本帧、封闭形状与版本

所有连接帧 SHALL 是 UTF-8 JSON 对象，带整数 `v:1` 与字符串 `t`；WebSocket 文本帧与未来 stdio NDJSON SHALL 复用同一对象。`src/protocol` MUST 提供纯 DTO、常量、错误码与不依赖 engine/ai/web/server/Node/DOM 的手写 `parseClientMessage` / `parseServerMessage`。v1 MUST 拒绝未知字段、缺失必填、错误类型、非有限数字与超限数组；对已有帧增删改字段、改变含义或新增必须理解的帧 MUST 升 `v:2` 并在握手协商，不做降级兼容。`protocol/fixtures/v1/` MUST 保存语言无关合法/非法 JSON 样例供守卫测试、未来 Web 与 Godot 共用。

#### Scenario: 合法帧往返与版本拒绝

- **WHEN** 用每个合法 fixture 调用对应 guard 并 `JSON.stringify/parse` 一次，且用 `v:2`、缺 `t`、未知 `t` 的帧调用
- **THEN** 合法帧无损通过并穷举到判别联合；非法版本回 `UNSUPPORTED_VERSION` 类错误且不进入业务，缺/未知类型被拒绝为 `INVALID_MESSAGE`

#### Scenario: 未知字段和超限输入不偷渡

- **WHEN** 在 `answer` 顶层或 `answer.answer` 加入额外 `card` 对象、在 `start.setup` 加未知键、传重复/越界座位、超 256 项的数组、非安全整数或超 64 KiB 文本帧
- **THEN** guard 或传输层在调用引擎前拒绝，非法答案不改活动 prompt、不消耗随机数、不写日志、不产生 seq

### Requirement: 握手与客户端控制帧

客户端首帧 MUST 为带令牌的 `hello`；版本、令牌与升级 Origin 校验通过后服务端回 `hello`。控制帧 SHALL 为 `start`、`ack`、`answer`、`cancel`、`queryTargets`、`restart`、`leave` 与保留的 `resume`。每条控制帧的字段、合法阶段、错误与幂等语义 MUST 按 protocol-v1 §3-§4；`resume` 在 v1 恒被拒绝且不实现续玩。

#### Scenario: 控制帧合法路径

- **WHEN** 正确握手后依次发 `start`、`ack`、合法出牌类 prompt 的 `queryTargets`、`answer`、终局后的 `restart` 与 `leave`
- **THEN** 分别收到服务端 `hello`、`started`、`targets`（queryId/requestId/optionId 原样回带且无 seq）、结清后的新局 `started`、`bye`；`ack` 仅推进水位

#### Scenario: 取消、越界 ack 与保留 resume 的边界

- **WHEN** 对 forced 选牌发 `cancel`、对未释放/过期 requestId 发 `cancel`、ack 一个未来 seq、发 `resume`
- **THEN** forced 选牌按共享 fallback 自动选择并 `promptClosed.reason='cancelled'`；非活动请求回 `STALE_REQUEST`；未来 ack 回 `INVALID_ACK` 不改水位；`resume` 回 `RESUME_UNSUPPORTED` 且不恢复或延长任何断线局

### Requirement: 出牌类 prompt 对应 askForPlayAction、askForUseCard 与 askForCard

`askForPlayAction`、`askForUseCard`、`askForCard` SHALL 分别发 `play`、`use-card`、`respond-card`，不得合并。候选 MUST 只读白名单 DTO，答案 MUST 只传 `optionId/targetSeats/skill` 等协议句柄；精确字段与合法答案形状见 protocol-v1 §5，三者的规则含义 MUST 与原 Agent 返回类型一一对应。

#### Scenario: 出牌区分主动技能与原版用牌

- **WHEN** 真实出牌阶段出现带主动技能的询问，以及青龙偃月刀/借刀询问
- **THEN** 前者是 `play` 且可交 `{kind:'skill',skill}` 或 `{kind:'use',optionId,targetSeats}`，后者是 `use-card` 且交 `skill` 被 `INVALID_ANSWER` 拒绝；pass 都映射引擎 `null`

#### Scenario: 多目标与贪心候选

- **WHEN** 单目标牌原候选 `targets` 只含首个合法目标，客户端以空 `selectedSeats` 查询，乱武带白名单查询并回包
- **THEN** 查询返回全部可加入目标或严格白名单子集；`use.targetSeats` 不重不漏且逐目标经 `canSelectTarget` 累积合法才被接受，越权/重复/不足 minTargets/给无目标牌加目标均拒绝且 prompt 仍活动

#### Scenario: 响应牌的候选与上下文

- **WHEN** 引擎询问求闪、求桃、改判或无懈可击
- **THEN** 发出的 `respond-card` 只含该被问者的候选 `options`，`context.kind` 为实际五类之一，目标/来源/判定信息只以 seat 与公开 CardView 字段出现；`card` 答案映射回权威候选，pass 映射 null

### Requirement: 选牌类 prompt 对应 askForCards、askForDiscard、askForCardChosen 与 askForGuanxing

`askForCards`、`askForDiscard`、`askForCardChosen`、`askForGuanxing` SHALL 分别发 `select-cards`、`discard`、`choose-card`、`guanxing`。每类 MUST 只接受 protocol-v1 §5 列出的答案变体并按原候选表映射；`forced`/`allowCancel`/暗手牌 `null`/观星原 Card 实例的语义 MUST 保持，不得把不同 null 语义混用。

#### Scenario: 主动选牌与 forced

- **WHEN** 出现拼点目标方 forced 1/1 选牌、普通可选成本与好施强制选牌
- **THEN** forced prompt 的 `pass` 回 `INVALID_ANSWER` 且不结清；合法 `cards` 按其张数/成员映射原 Card[]；`cancel` 或超时才通过共享表返回 `forcedFallback`，非 forced 返回 null

#### Scenario: 弃牌与转化源牌

- **WHEN** 普通弃牌询问 `count=2,allowCancel=false` 与丈八/转化选源 `purpose='viewAs',allowCancel=true`
- **THEN** 前者只接受恰好两张唯一候选，空组被拒；后者空组合法映射 []，非空仍须恰好 count；两者都不把取消当 null

#### Scenario: 五谷公共选牌与暗手牌

- **WHEN** 五谷丰登询问 `targetSeat` 为选牌者、options 为剩余公共牌且 handCount=0；以及过河拆桥询问 handCount>0
- **THEN** 前者只接受可见牌 optionId，`hidden-hand` 被拒；后者可见牌或 `hidden-hand` 均合法且后者映射 null 由引擎随机取暗手牌；查询/提示不暴露其他手牌对象

#### Scenario: 观星私有牌与原实例

- **WHEN** 真实观星技能发出 prompt，客户端以倒序/任意分组的 optionId 应答，另一例重复或漏一张
- **THEN** prompt 只有该人类收到且完整列出其牌堆顶牌；合法排列映射为原 req.cards 实例交给 `arrangeDrawPile`，重复/遗漏/未知 optionId 回 `INVALID_ANSWER` 且不结清；服务端日志与发给他人的 DTO 无这些牌面

### Requirement: 选择、角色、技能类 prompt 对应余下四个 Agent 方法

`askForChoice`、`askForPlayerChosen`、`askForPlayersChosen`、`askForSkillInvoke` SHALL 分别发 `choice`、`choose-player`、`choose-players`、`invoke-skill`，字段与答案变体 MUST 按 protocol-v1 §5。`RemoteHumanAgent` MUST 实现全部 11 个 Agent 方法，避免引擎走可选方法缺省回退。

#### Scenario: 选将与二选一

- **WHEN** 开局 `general-selection` 询问与英魂/雌雄等 choice 出现
- **THEN** choice 保持原 choices 顺序与键，只接受其中值；`hint` 仅显式投影如 `{target:seatRef,x}`，无 raw Player/未知 data；选将时 `started` 已先给出座位名单

#### Scenario: 单选、多选与技能邀请

- **WHEN** 引擎分别发 askForPlayerChosen、askForPlayersChosen（min..max）、askForSkillInvoke
- **THEN** 分别只接受对应答案变体并映射原对象/boolean；多选越数、重复、非候选拒绝，空组与 pass 按引擎语义区分；invoke false 被当作明确拒绝并由引擎产生原拒绝流程

### Requirement: requestId 请求级选项表与拒绝语义

每个 `prompt` 的 `optionId` SHALL 仅在该 `requestId` 内由服务端生成的请求级表解释；答案 MUST 只传 optionId、skill、choice 值、seat 或 boolean，不得传 Card/Player 对象或牌面字段。服务端 MUST 校验形状后按当前活动且已释放的 requestId 映射回原 `Card[]/Card/Player[]/Player`；过期/重复/未释放/已超时/已取消答案 SHALL 回 `STALE_REQUEST`，非法类型/成员/数量/目标 SHALL 回 `INVALID_ANSWER` 并保持 prompt 与 deadline 不变。引擎内部断言保留为第二道校验，非法答案 MUST NOT 以引擎抛错杀死会话或被解释为 pass。

#### Scenario: 旧选项与新请求隔离

- **WHEN** 用上一 prompt 的 requestId+optionId 回答当前 prompt，或在 prompt 仅等待 ack 尚释放前猜 requestId 回答，或同一答案提交两次
- **THEN** 均回 `STALE_REQUEST`，当前活动 prompt 不结清、不改计时、不产生新事件；新请求即使数值 cardId 与旧的相同也不能匹配

#### Scenario: 非法答案不改变状态

- **WHEN** 活动 prompt 收到不存在的 optionId、重复 optionIds、错误答案 kind、额外字段、越界座位
- **THEN** 回 `INVALID_ANSWER`，没有 `promptClosed`、无 seq 变化、timer 原到期时刻不变；随后合法答案仍可成功结清

### Requirement: DTO 白名单、提示投影与日志只输出已裁剪数据

`CardView` SHALL 仅含 `id/objectName/suit/number/type` 与可选 `subcards/viewAsSkill/recast`；虚拟牌保留负 id、子牌 id、转化来源与重铸意图供展示，但 `id` MUST NOT 当答案句柄。`PromptHint` MUST 由显式逐 kind/skill 投影生成，只含有限标量、seat 标签、CardView 标签及受限数组/对象；原始 `data?:unknown`、`Player/Room/Card` 实例、`SkillUsed.detail`、Map/Set/函数 MUST NOT 上线。服务端每个 `log` 帧 SHALL 仅为 `{kind,text}[]`，由搬入共享层的原 `logEntries` 以权威人类 Player 生成，保留严格出牌日志与暗牌口径；客户端只渲染文本，不接收 raw Notify 做脱敏。AI 的询问/候选/内部状态 MUST NOT 出现在任何帧。

#### Scenario: 负 id 虚拟转化与重铸候选

- **WHEN** 真实出牌候选含武圣/龙胆/连环/丈八等由手牌或装备生成的负 id 虚拟牌，其中连环同一子牌同时有使用与重铸两张候选
- **THEN** prompt 中每张候选有独立 optionId、CardView 的 id/suit/number/subcards/viewAsSkill/recast 正确；回包只带 optionId，服务端映射原虚拟对象并区分使用/重铸；客户端改写牌面/子牌字段因封闭 guard 被拒

#### Scenario: 日志与提示不泄漏原始对象

- **WHEN** 扫描真实对局的每条服务端日志、每个 prompt/hint 与每份 event JSON，包含 AI 摸牌、观星、五谷、仁德好施等暗牌场景
- **THEN** 日志只保留共享 `logEntries` 原口径的公开文本/「一张手牌」/张数；hint 无未知 raw 对象键；任何帧不含 `room/agent/skills/drawPile/rng/wrappedCards/hiddenHand` 等内部字段或 AI prompt

### Requirement: 归一事件与每帧完整 ViewerState

`GameStart` 之后，每个非询问、非 `AiThinking`、非 `GameOver` 的可见通知 SHALL 产生恰好一个 `event`，内嵌当刻同步新构造的完整 `ViewerState`；`GameOver` SHALL 用独立 `gameOver`+`OutcomeView`。事件种类与字段 MUST 按 protocol-v1 §6 路由；日志非空时 SHALL 紧随发 `log`。v1 以 `started`+这些事件自举，不实现按需 snapshot 或断线重放。

#### Scenario: 归一与状态时点

- **WHEN** 真实固定局依次经过选将、GameStart、摸牌、用牌/响应、伤害、判定、死亡、五谷、翻面横置与终局
- **THEN** 选将只有 prompts；`game-started` 给出全员可见初始状态；通知与 kind 按路由表对应；每个 event 的 state 为回调当刻权威快照且不含旧引用；连发两个事件后旧 state 对象不被后续变化改写；日志帧紧跟对应 event

#### Scenario: 角色与手牌可见性

- **WHEN** 5 人身份局中分别以每个座位调用 `projectViewer`，并在游戏开始、其他角色阵亡、终局检查
- **THEN** 任何时刻只有主公、观察者自己、已阵亡者可见真实 role，其余为 null；终局 outcome 揭晓全员；每个观察者 state.hand 只含自己的牌，对手只给 handCount，牌堆顺序/暗牌/未公开 info 不在 DTO

#### Scenario: 终局揭晓与保留消息

- **WHEN** 引擎 `declareGameOver` 延后通知到达 Outbox
- **THEN** 服务端发 `gameOver` 含所有 winner 座位（含已阵亡胜方）与全座位真实身份及可选 turn，然后发终局日志；不发普通 event，不提前在 Died 以外揭晓隐藏身份
