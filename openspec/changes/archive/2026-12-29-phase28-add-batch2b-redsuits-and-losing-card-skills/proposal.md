# Proposal

## Why
M2 批次2b（旧经典 Chibi 2011）：红颜、行殇、枭姬、连营 4 条。批次1复验退回的重要缺陷（烈弓时点、帷幕借刀第一目标、黑AOE空放、单目标贪心白名单）与规范冲突也在同一工作树修复。

## What Changes
- 数据：skills.json 追加 hongyan/xingshang/xiaoji/lianying（共34条=5主公技+29一般）；generals.json：小乔["hongyan"]、曹丕["xingshang"]、孙尚香["xiaoji"]、陆逊["qianxun","lianying"]（23将绑定一般skills，其余28不设，5将设lordSkill）。
- 引擎：general-skills 新4工厂；Room.effectiveSuit/effectiveColor 最小有效花色层（黑桃→红桃仅小乔持有/使用/判定上下文，不改实体牌/WrappedCard，离身恢复）；judgeGood(judging,room) 与 JudgeFinished.effectiveSuit，日志展示有效花色一致；xingshang 监听 Death 在 bury 前取得三区牌；xiaoji/lianying 监听 CardsMoveOneTime，逐张装备摸2/最后手牌摸1防重入；log.ts 4技能中文行与隐私。
- 复验修复：新增 Event.SlashProceeding，烈弓改在防具/无效后求闪前按当前手牌现算；Collateral 第一目标黑借刀排除贾诩；areaAttack isAvailable 需至少一未被禁其他目标；Room.askForUseCard 用 canSelectTarget 完整合法性不再拿贪心候选当白名单；帷幕对 GlobalEffect 桃园/五谷例外含贾诩；延时锦囊 onUse 前预检避免残留；反馈 AI 不对友方来源发动。
- 规范：rules/general-selection 主 spec 与 phase24–28 deltas 统一5主公技（魏蜀吴各一、群张角+袁绍）、23将一般skills；主 skills/general 建立当前真相，phase24/25/26旧冲突文字同步；lord spec 四→五。

## Capabilities
### Modified Capabilities
- skills/general：新增批2b红颜/失牌要求，现有主线单一事实源更新到34条。
- rules/general-selection：绑定/主公技口径同步批2b与5主公。

## Impact
engine general-skills/card-use/cards/basic/tricks/room/player/judge/event/equipment-skills、web log/main、ai-agent、数据/测试/文档。不新增依赖，不 commit/push/reset，不改5173。
