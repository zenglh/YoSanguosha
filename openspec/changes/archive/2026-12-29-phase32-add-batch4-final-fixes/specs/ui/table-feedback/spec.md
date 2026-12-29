# Spec Delta

## Purpose

本 change 记录批次4最终 UX（UX-1 选中虚拟牌高亮真实子牌、UX-2 可见来源角标与手牌头区分转化候选/装备区牌）。状态：**批次4-r4复验正式通过（已过审）**。规则文本与主 spec 逐字一致。

## MODIFIED Requirements

### Requirement: 批4最终UX：虚拟来源可见角标、选中高亮真实子牌与手牌头区分

转化候选 SHALL 在真实手牌节点上显示可见来源角标：`names.virtualSourceBadge` 生成简写（如「国色·♦J闪」「乱击·♠8杀+♠9闪」「武圣·♥K桃」「由 ♥K桃 转化」），`.hand .c .src-badge` 为实际可见 DOM 子节点，不只依赖 title 或数据属性；选中虚拟候选时 `selection.selectedVirtualSubcardIds` SHALL 使其真实手牌子牌同步高亮（只改展示、不改提交逻辑）；手牌头 `handHeaderText` SHALL 把额外虚拟候选计为「另有转化候选 M」（仅 id<0）、额外装备区真实牌计为「另有装备区牌 K」（id>=0），两类可并列，真实手牌数 N 只计实际手牌，不把候选或装备区牌虚增为手牌。

#### Scenario: 可见来源角标、高亮子牌与手牌头
- **WHEN** 出牌阶段手牌区出现国色/乱击/武圣转化候选，或额外节点含装备区真实牌，或玩家选中某个虚拟候选
- **THEN** 每个虚拟候选节点带可见 `.src-badge`（`display:block`、非零宽高）显示技能与实体子牌简写，同形虚拟乐可区分；选中虚拟牌后其真实手牌子牌 `selected=true` 且不被 blocked，取消后恢复，多子牌各高亮对应实体；手牌头示例「手牌 6（另有转化候选 3）」「手牌 N（另有装备区牌 K）」，两类并存分别计数，N 只数真实手牌；纯函数断言与真实浏览器种子37/武圣seed24一致。
