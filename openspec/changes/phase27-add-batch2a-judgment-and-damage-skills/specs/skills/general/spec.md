# Spec Delta

## Purpose

本 change 交付 M2 批次2a（旧经典 Chibi 2011）判定改判与受伤触发 10 技能及其数据、AI、日志。当前（2026-12-29 批5后）规则文本与主 spec 对齐，D7 口径：`Event.Damage`（有来源）即使目标阵亡也发、`Event.Damaged` 仅存活/被救回目标；狂骨 `Event.DamageDone` 扣血前记距离、来源侧 `Event.Damage` 按点数回复。以主 spec 与数据为单一事实源。

## MODIFIED Requirements

### Requirement: 批2a改判、判定与受伤触发

各技能 SHALL 按旧经典生效：司马懿 guicai 鬼才（任意手牌改判，旧牌进弃牌堆）；张角 guidao 鬼道（黑桃/梅花手牌或装备改判，旧牌由张角获得）；郭嘉 yiji 遗计逐点可选摸2分牌；甄姬 luoshen 黑色判定获得并可继续；黄月英 jizhi 非延时锦囊摸1；张角 leiji 闪后黑桃判定2雷伤；曹操 jianxiong 得处理区伤害牌；夏侯惇 ganglie 非红桃来源二选一；许褚 luoyi 少摸1换杀/决斗+1；荀彧 jieming 缺口角色逐点补至min(maxHp,5)。致命伤害 SHALL 扣血→濒死/死亡；`Event.Damage`（有来源）即使目标阵亡也发，`Event.Damaged` 仅存活/被救回目标；狂骨按 `DamageDone` 记距离、来源侧 `Damage` 回复。

#### Scenario: 批2a各技能边界
- **WHEN** 改判/判定/受伤/摸牌阶段/使用锦囊或闪
- **THEN** 按上条与 phase27 复验修复；死亡不触发遗计/节命/反馈/奸雄/刚烈，被桃救回后 `DyingResolved` 先于触发；目标阵亡时来源侧 `Event.Damage` 仍发、狂骨按 `DamageDone` 快照距离与实际点数回复；鬼道旧牌由张角获得；AI 改判按雷击/铁骑/默认语义判断受益，不自伤不资敌且鬼道优先手牌；人类选目标提示中文，AI 洛神询问对非操作者显示等待态；拒绝/空手/无来源/无牌/牌堆空/满手边界安全；日志中文且判定结论文案一致
