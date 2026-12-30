# protocol/wire-v2 Specification

## Purpose

phase46–47 产品线协议 v2，在冻结的 v1 上补全真实 Web 界面所需的展示事实（子牌牌面、观察者距离、逐动作事件、服务端提示展示、ViewAs 计划）。phase48 起 v2 冻结为历史合同，由 `protocol/wire-v3` 独占取代：产品服务端/Web/测试不再解析或发送 v2，`protocol/fixtures/v2/` 原样保留作历史样例不读；本文件需求原文保留供追溯（v2 的展示/核心语义由 v3 继承）。

## Requirements

### Requirement: v2 独占与版本切换

phase46–47 产品服务端与客户端曾全部使用 `v:2` 与 `hello.protocol:2`，v2 帧保持封闭形状、11 类 prompt/answer、控制命令与错误码。phase48 起 v2 冻结为历史合同：产品 MUST NOT 解析或发送 v2，`protocol/wire-v3` 独占；收到 `v:1`/`v:2` 或非法版本 MUST 回 `UNSUPPORTED_VERSION` 后关闭，不降级、不双发、不双解析。v2 的历史语义由 `protocol/wire-v3` 继承。

#### Scenario: v2 历史合同不再被产品接受

- **WHEN** phase48 产品服务端/客户端运行，且另一连接向 v3 后端发送 v2 hello、v2 帧或 v1/v2 混合版本帧
- **THEN** v2 与 v1 连接均未创建 Room 即被 `UNSUPPORTED_VERSION` 拒绝；产品构建产物不含 v1/v2 兼容分支；`protocol/fixtures/v2/` 保留为冻结历史样例不再被产品测试读取，现役契约在 `protocol/fixtures/v3/`

#### Scenario: fixtures 成为客户端契约（历史）

- **WHEN** phase46 运行协议测试并把 `protocol/fixtures/v2/*.json` 直接交给当时 Web store、答案编码器与传输守卫
- **THEN** 53 个合法样例（20 客户端 + 33 服务端）与原非法清单（35/93）全部按 v2 封闭守卫通过/拒绝；该样例集自 phase48 起冻结保留，不再随现役改动变化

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

v2 MUST 保留请求级 `optionId`、11 种 answer、queryTargets 合法前缀、ack 水位、prompt 依赖释放、服务端 deadline/fallback、promptClosed 先于后续事件、restart 仅 finished 与断线取消。展示新增字段 MUST NOT 改变规则、随机流或超时结果。

#### Scenario: 相同种子与答案仍同局

- **WHEN** 固定种子 1v1 与 5 人局经 v2 服务端协议或直驱引擎执行相同显式答案序列
- **THEN** 胜方、身份、最终状态、完整日志及 fake-clock 下超时/cancel 结果与 phase45 golden 等价；视觉字段不进入引擎判据
