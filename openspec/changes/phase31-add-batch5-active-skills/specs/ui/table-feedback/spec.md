# Spec Delta

## Purpose

本 change 交付批5人类主动技能按钮与主动选牌/选目标/选成本界面；当前状态：已交付，复验发现项修复已实现并经复验正式通过（批次5-r2 已过审；change active 待人工验收归档）（`tmp/m2-batch4-fix/worker-report.md`：主动选牌 `select-cards` 达 max 后未选牌置灰 blocked、`toggleDiscardCard` max 守卫拒绝继续加入、已选可取消；`tests/phase31-select-cards-guard.test.ts` 3 例与真实 Chromium 直谏 seed10 探针 `tmp/m2-batch4-fix/browser-probes/runs/zhijian-max1-fixed/summary.json` ok=true；审查方 `tmp/review-phase31/web/report.md` 实测孙权制衡按钮/选牌/取消可用）。规则文本与主 spec 对齐，最终以复验结论为准。规则文本与主 spec `openspec/specs/ui/table-feedback/spec.md` 对齐，以主 spec、实现与测试为准。

## MODIFIED Requirements

### Requirement: 批5主动技能按钮与主动选牌界面

人类出牌阶段的出牌询问期间 SHALL 在手牌标题行右侧渲染此刻可发动的主动技能按钮（中文技能名、`data-skill`）；点击即提交发动，随后引擎的选牌（`select-cards`）/选目标/选成本询问沿用既有横幅、座位点选与选择面板，确定可点条件按 min..max 张数，取消返回 null 不扣成本；超时托管为取消。等待他人/AI 时显示等待态横幅。

#### Scenario: 人类真实按钮与取消
- **WHEN** 轮到人类出牌且拥有可发动主动技能，或主动技能流程中选牌/选目标/选成本
- **THEN** 技能按钮可见可点并与手牌/确定/取消并列不破坏布局；点选后按流程询问；取消或超时不产生成本与历史；限次技能用后按钮消失、下个出牌阶段恢复；不限次技能可反复发动直至放弃结束出牌
