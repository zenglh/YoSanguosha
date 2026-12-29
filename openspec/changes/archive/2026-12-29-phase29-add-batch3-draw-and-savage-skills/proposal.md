# Proposal

## Why
M2 批次3（旧经典 Chibi 2011）：阶段/摸牌、牌堆顶、南蛮规则、完杀 8 条：张辽 tuxi、夏侯渊 shensu、刘禅 xiangle、贾诩 wansha、孟获 huoshou、孟获 zaiqi、祝融 juxiang、孙坚 yinghun。

## What Changes
- skills.json +8 共42条；generals 绑定：zhangliao[tuxi]、xiahouyuan[shensu]、liushan[xiangle]、jiaxu[weimu,wansha]、menghuo[huoshou,zaiqi]、zhurong[juxiang]、sunjian[yinghun]；29将设一般skills，22不设，5 lordSkill。
- general-skills 新8工厂；agent/room/human-agent/request/main 新增 askForPlayersChosen 多选角色询问与中文多选 UI；PhaseStart(Draw) 替换摸牌（突袭/再起）；PhaseChanging 跳过+空子牌虚拟【杀】(ignoreDistance, ResponseUse, card-use 空子牌仍结算)；SlashProceeding 优先享乐无效并在求闪前重检 nullified；dying 完杀求桃资格过滤；savage_assault 对祸首/巨象免疫、伤害来源改孟获、CardFinished 巨象从弃牌堆获得；英魂准备阶段两模式摸弃。AI 与中文日志/选择文案扩展。

## Capabilities
### Modified Capabilities
- skills/general：新增批3 8条要求，主线单一事实源同步42条/29将。
- rules/general-selection：一般skills绑定29将/其余22/5主公。

## Impact
engine skills/tricks/dying/card-use/player/types/agent/presenter/room、ai、web、数据/测试/文档。不新增依赖，不 commit/push/reset，不改5173。
