# Proposal

## Why
owner 要求补齐全部武将技能；批次1已交付，本 change 为 M2 批次2a（旧经典 Chibi 2011）：判定改判与受伤触发 10 条：司马懿 guicai、张角 guidao、曹操 jianxiong、夏侯惇 ganglie、许褚 luoyi、郭嘉 yiji、甄姬 luoshen、黄月英 jizhi、荀彧 jieming、张角 leiji。批次2b（红颜/行殇/枭姬/连营）不在本批。

## What Changes
- 数据：skills.json 追加 10 条经典名/描述（共 30 条）；generals.json 绑定：司马懿 ["fankui","guicai"]、郭嘉 ["tiandu","yiji"]、黄月英 ["qicai","jizhi"]、张角 ["leiji","guidao"]（lordSkill huangtian 不变）、曹操 ["jianxiong"]（lordSkill 仍 hujia；非主公也有奸雄）、夏侯惇 ["ganglie"]、许褚 ["luoyi"]、甄姬 ["luoshen"]、荀彧 ["jieming"]。
- 引擎：`general-skills.ts` 新增 10 工厂；`AskForRetrial` 改判选牌（手牌/装备黑牌、room.retrial、SkillUsed 原牌→新牌归因）；`Damaged` 逐点（遗计/节命）；`FinishJudge` 立即获得（洛神黑牌）；`CardUsed` 集智；`CardResponded` 雷击；`DrawNCards.drawPhase` 裸衣；刚烈判定+来源二选一。`agent.ts` CardRequestContext 增 `retrial` 及 judgePattern/judgeGood；AI 改判翻转/弃牌/目标策略；`log.ts`/`request.ts`/`names.ts` 中文行与横幅。judgeGood/retrial 现算不变，天妒/铁骑/八卦/乐/闪电等既有判定回归通过。

## Capabilities
### Modified Capabilities
- skills/general：追加批次2a 10 条与改判/逐点受伤/阶段触发要求（ADDED 新要求名不与 phase24/25/26 冲突）。
- rules/general-selection：当前绑定清单同步批2a后 20 将一般 skills + 5 个 lordSkill。

## Impact
`src/engine/{general-skills,agent}.ts`、`src/ai/ai-agent.ts`、`src/web/{log,request,names}.ts`、数据/测试/文档/规范、`tmp/m2-batch2a/`。不新增依赖，不 commit/push/reset，不改5173。
