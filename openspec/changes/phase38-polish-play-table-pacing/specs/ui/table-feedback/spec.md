# Spec Delta

## ADDED Requirements

### Requirement: 牌桌节拍与停留

Web Presenter SHALL 按集中节拍表决定每类可见通知的停留时长（引擎 `await onNotify` 的时长），在停留开始前已把新状态渲染到牌桌；`PhaseChanged`、询问、开局、AI 思考 SHALL NOT 额外停留。`CardUsed`/`CardResponded` 停留结束 SHALL 清除方向箭头与目标高亮；`DamageTaken`/`HpLost`/`HpRecovered`/`JudgeFinished` 停留结束 SHALL 清除短暂效果。停留只发生在 Web 层，引擎规则、随机流、日志内容 SHALL NOT 改变。

#### Scenario: 出牌停留与清理

- **WHEN** Web 收到 `CardUsed`（默认慢档）
- **THEN** 牌桌立即渲染该牌、方向箭头与目标高亮并停留 1200ms；随后清除箭头与高亮并重绘；快档为 700ms

#### Scenario: 静默事件获得停留

- **WHEN** Web 收到 `CardsDrawn`、`CardsDiscarded`、`CardsObtained`、`EquipChanged`、`SkillUsed`、`HpRecovered`、`Nullified`、`DyingEntered`、`Died` 等表中事件
- **THEN** 各自停留表中毫秒数后才继续引擎，不再与下一事件合并为同一帧

### Requirement: 过程反馈动效

界面 SHALL 给新打出的主牌/响应牌加入场动效，己方牌从下方手牌方向、对手牌从上方座位方向进入；同一主牌在被响应重绘时 SHALL NOT 重播入场。方向箭头 SHALL 描线出现，判定框 SHALL 入场出现；伤害/失去体力时受击座位 SHALL 闪红并轻微抖动且显示 `-N` 飘字，回复体力 SHALL 显示绿色 `+N` 飘字；摸牌、弃牌、获得牌、装备、延时锦囊、技能生效、回复、无懈、濒死等 SHALL 更新中央字幕且不得泄露既有日志口径之外的隐藏信息。

#### Scenario: 出牌入场与目标反馈

- **WHEN** 人类或电脑使用一张有目标的牌
- **THEN** 中央出牌节点带 `enter` 类与 `from-self`（人类）或 `from-other`（电脑）方向类；箭头路径带描线动画

#### Scenario: 受击与回复

- **WHEN** 收到 `DamageTaken` 或 `HpLost`
- **THEN** 对应座位显示 `-N` 飘字并加 `hit` 类；收到 `HpRecovered` 时显示绿色 `+N` 飘字（`.float.heal`）

### Requirement: 快慢档节奏设置

界面 SHALL 在日志栏标题行提供 `#btnPace` 节奏切换按钮，文案显示当前档位（`节奏：慢` / `节奏：快`），点击在慢/快之间切换并持久化到 `localStorage`（键 `sgs.table.pace`，不可用时本次仍生效）；URL 查询参数 `?pace=fast|slow` 的合法值 SHALL 优先于存储值；非法 URL 值 SHALL 被忽略并改用存储值，二者都无合法值才回落默认慢档；切换后下一次通知即按新档位停留；`stage.dataset.pace` 与按钮 `data-pace` SHALL 反映当前档位。快档各事件停留 SHALL 不超过慢档且保持正数，未收录事件两档均为 0。

#### Scenario: 默认慢档与切换

- **WHEN** 无 `pace` 参数且无存储值打开页面
- **THEN** `#btnPace` 文案为「节奏：慢」、`data-pace="slow"`；点击后变为「节奏：快」、`data-pace="fast"` 并写入存储；刷新后保持快档

#### Scenario: URL 优先与非法值回落

- **WHEN** 存储为快档但 URL 带 `?pace=slow`；或存储为快档且 URL 带 `?pace=xxx`；或无存储且 URL 带 `?pace=xxx`
- **THEN** 第一种以慢档启动；第二种忽略非法 URL、以存储的快档启动；第三种回落默认慢档
