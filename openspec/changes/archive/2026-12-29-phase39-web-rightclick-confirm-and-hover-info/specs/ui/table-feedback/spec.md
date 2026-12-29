# ui/table-feedback delta（phase39）

## ADDED Requirements

### Requirement: 右键确认出牌
在出牌询问（`use-card`）中，当人类手牌已有选中牌且已满足确定条件（`canConfirmPlay` 为真）时，在**该选中手牌**上点右键 SHALL 直接确认出牌，且 MUST 走与确认按钮相同的 `submitCurrent(true)` 提交路径。右键在未选中、所选牌不满足确定条件、点击其他牌、非手牌区域或非出牌询问（弃牌/响应/技能选牌等）时 MUST NOT 触发确认；右键 MUST NOT 改变选中状态、翻牌或取消。原有左键选牌、选目标、确认钮、取消钮与触屏路径 MUST 保持不变。

#### Scenario: 选中且可确认
- **GIVEN** 当前为 `use-card` 询问，已左键选中手牌 A，且目标数满足确定条件
- **WHEN** 在 A 上触发 `contextmenu`（右键）
- **THEN** 与点击 `#btnConfirm` 相同：提交 `playAnswer(candidate, play)`，清空选择并渲染

#### Scenario: 未选中或不可确认
- **GIVEN** 未选中任何牌，或只选中尚未选够目标的牌，或右键点的是未选中牌
- **WHEN** 右键手牌
- **THEN** 不提交任何应答，选择状态不变

#### Scenario: 非出牌询问
- **GIVEN** 当前是弃牌、响应求牌、技能选牌等非 `use-card` 询问
- **WHEN** 右键手牌
- **THEN** 不触发确认提交

### Requirement: 武将/装备/判定牌悬停信息
牌桌 SHALL 在鼠标悬停于对手武将立绘区域、任意角色装备区的装备牌、任意角色判定区的判定牌时显示统一信息卡，鼠标移开即隐藏。信息卡文案 MUST 从 `src/data/*.json` 权威数据派生（武将名称/势力/体力/技能、装备名称/槽位/攻击范围/效果、判定牌名称/效果，虚拟兵粮寸断取 `virtual-cards.json`）。信息卡 MUST NOT 拦截鼠标点击/选牌事件。对手判定区 MUST 由 `Player.judgeZone` 渲染可见元素（此前为空壳）。

#### Scenario: 悬停对手武将
- **GIVEN** 对手有武将
- **WHEN** 指针移入其立绘区域
- **THEN** 显示名称、势力、体力与技能说明（仅主公显示主公技）

#### Scenario: 悬停装备/判定牌（自己或对手）
- **GIVEN** 任一角色的装备区有装备牌或判定区有延时锦囊
- **WHEN** 指针移入对应元素
- **THEN** 显示牌名与来自数据表的效果说明；移开后隐藏
