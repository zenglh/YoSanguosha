# protocol/wire-v3 Specification

## Purpose

phase48 产品线协议 v3。v3 继承 v2 的展示/结构化字段与 v1 的答案、请求级句柄、ack 释放、权威计时、隐私边界；相对 v2 只新增选将前必读的 `identity` 显示帧（权威观察者投影，只含本人/主公等公开角色），让选将界面在首个 prompt 前即可显示身份。产品服务端、Web 与测试只跑 v3；v1、v2 为冻结历史合同，不协商、不双解析、不双发。

## ADDED Requirements

### Requirement: v3 独占与版本切换

产品服务端与客户端 SHALL 全部使用 `v:3` 与 `hello.protocol:3`，v3 帧保持封闭形状、11 类 prompt/answer、客户端控制命令与错误码；服务端帧类型为 `hello`/`identity`/`started`/`event`/`log`/`prompt`/`promptClosed`/`targets`/`gameOver`/`error`/`bye`。v1 与 v2 只作为已归档历史合同保留且不协商；收到 `v:1`、`v:2` 或任何非法版本 MUST 回 `UNSUPPORTED_VERSION` 后关闭；v3 帧内 `hello.protocol` 不是 3 MUST 拒绝为 `INVALID_MESSAGE`。不降级、不双发、不双解析。

#### Scenario: 产品只接受 v3

- **WHEN** v3 客户端完成握手、开局、回答并重开，另一连接发送 v1/v2 hello 或 v1/v2 混合版本帧
- **THEN** v3 全流程通过全部封闭守卫；v1/v2 连接未创建 Room 即被 `UNSUPPORTED_VERSION` 拒绝，构建产物不含 v1/v2 兼容分支；`hello.protocol` 写 2 的 v3 帧被 `INVALID_MESSAGE` 拒绝

#### Scenario: fixtures 成为客户端契约

- **WHEN** 运行协议测试并把 `protocol/fixtures/v3/*.json` 直接交给 Web store、答案编码器与传输守卫
- **THEN** 目录共 56 个 JSON = 54 个合法样例（20 客户端 + 34 服务端，含 `identity.json`）+ 2 个非法清单（`invalid-client.json` 36 例、`invalid-server.json` 102 例）；全部合法样例往返无损并穷举到类型联合，全部非法例按稳定错误码拒绝；`protocol/fixtures/v1/`、`protocol/fixtures/v2/` 原样冻结不读

### Requirement: 选将前身份投影帧（identity）

每个 `started` 后、首个选将询问可释放前，服务端 SHALL 推恰好一个 `{v:3,t:'identity',seq,state}`；`state` MUST 为 `projectViewer` 同一观察者白名单 `ViewerState`。`role` 只允许本人真实角色、公开主公 `lord`、已阵亡/已揭示者，其余未公开座位 MUST 为 `null` 且 `isLord:false`；`started.players` 不携带角色。`identity` MUST 占 display seq 并先于选将 prompt，首个 prompt 的 `dependsOnSeq` MUST 覆盖它（确认展示后才释放并起计时）。`identity` MUST NOT 写日志、改规则/随机或替代 `game-started`；每局一次，restart 新 `started` 后自动重发。

#### Scenario: 选将前显示本人真实身份与公开主公

- **WHEN** 5 人身份局分别以人类主公（seed 7）与人类非主公（seed 7 `debug.seat=2`）开局，以及 1v1 人类主公（seed 42）与电脑主公（seed 0）开局，尚未选择武将
- **THEN** `started`（seq 1）只有 SeatRef 且无 role 字段，随后 `identity`（seq 2）给 `hand:[]`、`turnSeat:null`、`generalId:null` 的完整投影：本人真实角色与主公 `lord`/`isLord:true` 可见，其余存活对手 `role:null`、`isLord:false`；只 ack started 不释放选将 prompt，ack 覆盖 identity 后选将 `choice skill='general-selection'` prompt（seq 3）才送达

#### Scenario: 隐藏角色不泄漏且重开重新投影

- **WHEN** 真实 5 人局与 1v1 整局逐帧扫描所有 `identity` 与事件 `ViewerState`，并在终局后 restart
- **THEN** 任一帧的 `role` 只可能是真实揭示中该观察者可见的本人/主公/已阵亡者，未公开座位始终 `null` 且与其最终真实角色无关；identity 帧不含 raw Room/Player/手牌/牌堆字段、不产生日志；新 started 后紧跟新局 identity 帧，旧局角色/标记不串入

### Requirement: 观察者视图与卡片展示细节

`CardView.subcardViews` SHALL 仅由服务端权威牌对象投影白名单五键，并按 `subcards` 同序提供虚拟牌公开子牌；`ViewerState.viewerAttackRange` 与存活非本人 `PlayerView.distanceFromViewer` SHALL 由服务端用引擎既有值派生。客户端 MUST NOT 用对手手牌、牌堆或 Room 回查补字段。

#### Scenario: 虚拟牌牌面不靠 Room

- **WHEN** 真实局出现虚拟延时锦囊在判定区、虚拟牌被使用或在本人候选中的子牌
- **THEN** 对应 `CardView.subcardViews` 给出可显示实体牌面；客户端仅用该 DTO 能画出子牌图，观星顶牌/对手手牌/未公开牌面不出现在其他视图

#### Scenario: 座位提示由服务端给值

- **WHEN** 5 人局投影任一存活对手及自己
- **THEN** 状态含服务端算出的攻击范围与存活对手距离，自己不出现自距离；客户端不读装备或技能目录重算

### Requirement: 逐动作事件类别与判定结论文本

`state-changed` MUST 携带穷举 `motion` 区分抽牌、弃牌、获得、五谷统一发放、装备、延时锦囊、无懈与拒绝类通知；`judge-finished` MUST 携带与共享 `describeJudge` 同源的 `verdict`。其余事件 kinds、每帧完整新 `ViewerState` 与日志紧随规则不变。

#### Scenario: 节拍和批次不再猜日志文本

- **WHEN** 注入固定牌局连续产生 AI 摸牌、弃牌、五谷 `CardsObtained(amazing_grace)`、`PoolLeftover`、装备与判定
- **THEN** 事件分别带准确 motion/verdict，Web 可按旧快慢表选停留并只在 `grace-finished` 整批呈现；日志条目与旧断言逐字相同

### Requirement: 服务端生成的提示展示与规范候选

每个 `PromptBody` SHALL 带 `PromptView`，含完整中文 `banner.text/tone`、`cancelAllowed`、`singleClick`、可选 `panelTitle/choiceLabels`；`play.activeSkills` SHALL 带目录中文名。`PlayCandidate.viewAs` SHALL 显式给 `skill/intent/sourceCardIds`，客户端不靠负 id 或牌名猜。

#### Scenario: 未知技能仍有中文说明

- **WHEN** 服务端投影已知与未列入专门模板的 `invoke-skill`、`choice`、`select-cards` 或 `choose-player` 提示
- **THEN** `view.banner` 是完整可读中文且选项有标签或原 key 兜底；原 raw `data`、引擎对象与隐藏牌面不出现在文本或 DTO

#### Scenario: 原位 ViewAs 与交互政策只读服务端

- **WHEN** 真实候选含武圣、连环两种意图、乱击多牌、丈八、强袭武器成本、拼点与火攻展示
- **THEN** viewAs 候选给显式 skill/intent/sourceCardIds 与同子系统；singleClick/cancelAllowed 按约定给出，服务端答案校验不因展示标志放宽

### Requirement: v1 核心语义原样保留

v3 MUST 保留请求级 `optionId`、11 种 answer、queryTargets 合法前缀、ack 水位、prompt 依赖释放、服务端 deadline/fallback、promptClosed 先于后续事件、restart 仅 finished 与断线取消。新增 identity 帧与其余展示字段 MUST NOT 改变规则、随机流或超时结果，也 MUST NOT 充当客户端答案/本地标记的上行通道（客户端只有既有控制/答案帧）。

#### Scenario: 相同种子与答案仍同局

- **WHEN** 固定种子 1v1 与 5 人局经 v3 服务端协议或直驱引擎执行相同显式答案序列
- **THEN** 胜方、身份、最终状态、完整日志及 fake-clock 下超时/cancel 结果与 phase45 golden 等价；视觉字段与 identity 帧不进入引擎判据
