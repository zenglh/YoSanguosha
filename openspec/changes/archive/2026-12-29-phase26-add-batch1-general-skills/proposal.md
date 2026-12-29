# Proposal

## Why

owner 要求补齐全部武将技能；phase25 已完成首批张飞咆哮。本 change 是 M2 批次1（锁定被动与最小同步钩子）14 条：庞德 mashu+mengjin、司马懿 fankui、郭嘉 tiandu、黄月英 qicai、陆逊 qianxun、诸葛亮 kongcheng、贾诩 weimu、黄忠 liegong、魏延 kuanggu、袁绍 xueyi（主公技+锁定）、周瑜 yingzi、貂蝉 biyue、吕蒙 keji（共 13 新 key + 复用 mashu）。统一旧经典 Chibi 2011 口径，不做 OL/现行改版/君刘备/双将/批次2。

## What Changes

- 数据：`skills.json` 追加 13 条经典中文名/描述（共 20 条）；`generals.json` 给 12 名普通将加 `skills`（庞德 `["mashu","mengjin"]`，其余各 1 个，仅已实装者）；袁绍加 `lordSkill:"xueyi"`（不走一般 skills）。
- 引擎新同步钩子：`trickDistanceLimit(self, card)`（`Room.correctTrickDistanceLimit`，奇才 +1000，`snatch` 距离上限改为 `1+修正`）；`handLimitBonus(self)`（`Room.correctHandLimit`，`Player.handLimit()`，弃牌阶段按实际手牌上限）；`DrawNCards.drawPhase`（`Room.drawCards(player,n,drawPhase=false)`，`proceedRule` Draw 传 true，英姿只认该标记）；`UseExtras.noJinkBy` 归因铁骑/烈弓封闪；`isProhibited` 禁选对 targetFixed 自目标与 AOE 目标填充生效（黑色南蛮排除贾诩，黑色闪电不被贾诩自选）。
- 引擎一般技能：`general-skills.ts` 新增 fankui、tiandu、qicai、kongcheng、qianxun、weimu、liegong、kuanggu、mengjin、yingzi、biyue、keji 工厂；`lord-skills.ts` 新增 xueyi 工厂；`Player.handLimit()`；`AiAgent.askForSkillInvoke` 增 liegong 友方不发动、keji 仅手牌>上限发动。`card-use.ts` 目标固定牌过禁止判据；`tricks.ts` AOE 过滤禁止目标。`log.ts` 新增中文技能日志。
- 测试：新增 `tests/m2-batch1-skills.test.ts`、`tests/m2-batch1-ui.test.ts`；更新既有数据/摘要测试。全量 46 文件 950 用例全过。
- 浏览器证据：`tmp/m2-batch1/evidence/`（英姿候选种子21 点确定/取消；烈弓种子1 点确定；谦逊种子68 乐不思蜀不可选）。详见决策档。

## Capabilities

### Modified Capabilities
- `skills/general`：追加批次1 14 条规则/钩子/日志要求（phase24 活跃 delta 建立主 spec，本 change 用 ADDED 新要求，名称不冲突）。
- `rules/general-selection`：当前绑定清单同步到批1后（14 将一般 skills + 5 个 lordSkill）。

## Impact

- 引擎：`general-skills.ts`、`lord-skills.ts`、`event.ts`、`room.ts`、`player.ts`、`gamerule.ts`、`card-use.ts`、`cards/basic.ts`、`cards/tricks.ts`、`types.ts`；AI：`ai-agent.ts`；Web：`log.ts`、`names.ts`（注释）。
- 数据/测试/文档/证据见上；不新增依赖，不 commit/push/reset，不改 5173 服务。
