# Spec Delta

## ADDED Requirements

### Requirement: 五谷丰登公共展示区

牌桌 SHALL 在 `#stage` 的 `.table > .band` 内建常驻公共五谷区 `section#graceZone.gracezone[role=region]`；无五谷时隐藏，不是 `body` 级 fixed 浮层，不得进入或遮住独立日志栏。收到 `Notify.CardsRevealed(reason='amazing_grace')` 后 SHALL 一次显示全部 N 张正面实体牌（牌图、中文牌名、花色符号与点数），N 可达8；在 1280×785、1024×640、800×600 及更窄窗 SHALL 一行/换行/区内横滚全部可指出，不压日志栏、手牌/技能/确定取消，中央出牌/牌堆/字幕与座位可临时让位。收到 `AmazingGracePicked {player,card}` 后 SHALL 把该牌留原位灰化降明并标真实可见选者（「你·已选」/「电脑N·已选」）；未选正常亮度，已选不可再点，最后剩1自动选的同样标人。`AmazingGraceFinished`、`GameStart` 或重开 SHALL 清空五谷区、按钮与旧局状态。

#### Scenario: 人类回合看到全部亮牌

- **WHEN** 真实产品页面人类使用五谷丰登亮出 N 张（如 1v1 N=2、5 人局 N=5），轮到人类应答
- **THEN** `#graceZone.open` 一次显示全部 N 张，标题写明「五谷丰登 · 亮出 N 张」；每张含牌图、中文牌名、花色符号+点数；剩余亮牌为 `button.grace-card.selectable`，已选牌为 `.taken`；面板矩形在牌桌舞台内

#### Scenario: AI 逐个选中可见，全部选完前不入任何人手牌

- **WHEN** 5 人局中人类先选一张，随后电脑3/电脑4/电脑0/电脑1依次选走其余牌
- **THEN** 五谷区始终保持全部 N 张原位显示；每收到一次 `AmazingGracePicked`，对应牌灰化并出现该电脑的「电脑N·已选」标签；最后一张剩 1 张自动选也显示选者；全部选完前任何人的手牌 DOM 标题/张数与各座位手牌计数均保持选牌前基线，日志无该五谷的「获得了」

#### Scenario: 终态清场

- **WHEN** `AmazingGraceFinished` 到达
- **THEN** `#graceZone.open` 消失、内部按钮清空、无残留已选牌；人类手牌区、各对手座位手牌数在各牌真实移动后一次性刷新，所有该五谷的「获得了」日志在该次刷新成批出现

#### Scenario: 布局与日志栏独立

- **WHEN** 在 1280×785、1024×640、800×600 真实 Chromium 打开五谷区
- **THEN** `#graceZone` 在牌桌舞台内；矩形 `right <= aside.log.left` 且 `bottom <= .hand.top`，不与日志栏/手牌相交；日志栏可见可滚动/复制导出照旧；800×600 下 5 张仍全部在区内可见（牌略收窄单行）；8 张不足时区内横滚；控制台无错误

### Requirement: 五谷丰登原位点选

轮到人类应答 `card-chosen(reason='amazing_grace')` 时 SHALL NOT 再弹全屏 `.chooser` 暗幕；五谷区中未选且属于本次 `req.visible` 的亮牌 SHALL 明显高亮为可操作真实 `<button type=button>`，鼠标单击或键盘 Enter/Space 一次即把该牌对应真实 `Card` 提交 `HumanAgent`，无需再点确定。已选、等待他人、AI 选牌或超时后未轮到人类时不可点但仍可见；点击后 SHALL 立即原位标「你·已选」灰化并禁用防双击，引擎 Picked 幂等确认。按钮 SHALL 有含牌名、花色点数与状态的中文可访问名。其它 `card-chosen`（过河/顺手/寒冰/巧变/固政/不屈）与 `choice` 面板 SHALL 继续原全屏面板。人类提示指向五谷区并保留倒计时/超时 default `visible[0]`；AI 选牌时不被模态遮挡，可看到每次谁选哪张。不得把已选牌提前显示进任何人手牌；无懈跳过目标不产生选中标记。

#### Scenario: 人类鼠标单击一次直接应答

- **WHEN** 1v1 真实页面人类回合五谷亮 2 张，轮到人类
- **THEN** 不存在 `.chooser.open`；Banner 为「请在五谷区选择一张亮出的牌」；两张均为可聚焦 `button.grace-card.selectable`、未 disabled；鼠标单击第 2 张【无懈可击】♠J 后该牌立刻灰化「你·已选」、按钮禁用，手牌数量/内容与对手手牌数此刻不变；无二次确认

#### Scenario: 键盘可达

- **WHEN** 人类回合五谷区可点亮牌被 Tab 聚焦后按 Enter 或 Space
- **THEN** 原生 button 触发同一点击路径，一次即提交该真实 Card；`:focus-visible` 有可见亮边；已选 disabled 不进入 Tab 顺序

#### Scenario: 等待态与超时

- **WHEN** 轮到 AI/他人选牌、或人类应答超时由 HumanAgent fallback 提交 `visible[0]`
- **THEN** 非人类回合所有未选牌 disabled 但仍正常亮度；超时后 current 清空不可再点；引擎 `AmazingGracePicked` 仍为实际选者标人，牌仍留原位直到 Finished

#### Scenario: 五谷以外的选牌面板不回归

- **WHEN** `chooserOptions` 收到 `card-chosen(reason='amazing_grace')` 与其它 reason
- **THEN** 五谷返回 undefined 不铺 `.chooser`；过河拆桥/顺手等仍返回「区域里的明牌」+暗牌入口、固政返回「弃牌堆里此阶段弃置的手牌（固政）」；`choice` 二选一/选将面板不变

#### Scenario: 重开与旧局清理

- **WHEN** 五谷期间/结束后发生 `AmazingGraceFinished`、`GameStart` 或终局重开 `beginGame`/`Table.mount`
- **THEN** `grace` 状态置空、新 `#graceZone` 隐藏且无旧牌按钮、旧局迟到通知被 SessionGate 丢弃、新局日志/导出不含旧五谷行，旧点击回调不残留；AI 暗手牌与身份信息不因五谷区泄露

### Requirement: 五谷丰登统一发放的批呈现

引擎统一发放时逐人发出的 `CardsObtained(skill='amazing_grace')` 与同批 `PoolLeftover` SHALL 只更新 `history/pendingLog/字幕`，Web Presenter SHALL NOT 为它们逐张 render 或播放停留；紧随其后的 `AmazingGraceFinished` SHALL 一次 render 全部手牌增量与日志行，不得出现「P1 先+1 并停顿、P2 才+1」的逐步拖拍，更不得在最后选完之前显示任何人手牌变化。

#### Scenario: 批次内不逐步拖拍

- **WHEN** 引擎在 onUsed 中依次对 P0..P4 `obtainCard` 并逐条 `CardsObtained`，随后 Finished
- **THEN** 每条 `CardsObtained` 到达 presenter 时不触发 render/sleep；Finished 到达时一次渲染，五人手牌计数相对选牌前全部 +1、人类手牌追加新牌、五条获得日志同时出现；纯 headless 测试不等待动画

#### Scenario: 真实 5 人终态同帧

- **WHEN** 5 人局人类先选后 4 名 AI 各选一张，最后一张自动
- **THEN** 全部选完时 DOM trace 记录人类手牌数仍为选牌前值、各对手座位手牌数不变；Finished 帧人类手牌 +1、各对手座位计数全部 +1、pendingLog 的 5 条获得行同时入 DOM、五谷区关闭

### Requirement: 五谷丰登节拍与日志

`HOLD_MS` SHALL 收录 `AmazingGracePicked`（慢420ms/快200ms，含剩1自动）与 `AmazingGraceFinished`（慢700ms/快360ms）；`CardsRevealed(reason='amazing_grace')` SHALL 另用 `AMAZING_GRACE_REVEAL_MS`（慢600ms/快260ms），不得拖慢再起/反间/火攻，也不得改变其它来源 `CardsObtained` 的既有500/250ms。日志 SHALL：亮出一次全牌名；Picked 写公开 `info`「X 从五谷丰登亮出的牌中选择了【牌】花色点数」；`CardsObtained` 仅真实入手时写既有「获得了…」；余牌行不变；Finished 无日志行。不得提前写获得或泄露 AI 暗手牌；所有观察者看到的公开牌名一致。

#### Scenario: 节拍值

- **WHEN** 以慢档或快档运行五谷
- **THEN** `holdMs(slow,AmazingGracePicked)=420`、`(fast)=200`；`holdMs(slow,AmazingGraceFinished)=700`、`(fast)=360`；`amazingGraceRevealHoldMs(slow)=600`、`(fast)=260`；`holdMs(slow/fast,CardsRevealed)` 仍为 0；`HOLD_MS` 快档各键为正且不超过慢档

#### Scenario: 公开日志顺序与不泄密

- **WHEN** 人类与第三方观察者对同一五谷的通知序列调用 `logEntries`
- **THEN** 亮出行含一次全部牌名；每条 Picked 行写选择者与公开牌名（不写「获得」）；此时无任何获得行；只有发放阶段 `CardsObtained(skill='amazing_grace',place='drawPile')` 才写「获得了…」且两名观察者文本相同；余牌行最后；Finished 返回空数组；真实日志总序：使用→亮出→各选择了→各获得了→（余牌）

#### Scenario: 旧日志方法不回归

- **WHEN** `CardsObtained` 来源为顺手/仁德/黄天/其它技能而非五谷，或 `CardsRevealed` reason 为再起/反间/火攻
- **THEN** 这些通知日志文本与逐条停留不变；五谷专属批抑制与亮出停留不作用于它们
