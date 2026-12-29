# Tasks

- [x] 1.1 读 `tmp/skills-inventory/report.md` 总表/口径/14 条明细，锁定 Chibi 2011 旧经典
- [x] 1.2 数据：skills.json +13（共20），generals.json 绑定庞德/司马懿/郭嘉/黄月英/陆逊/诸葛亮/贾诩/黄忠/魏延/周瑜/貂蝉/吕蒙；袁绍 lordSkill xueyi
- [x] 2.1 引擎钩子：trickDistanceLimit/correctTrickDistanceLimit、handLimitBonus/correctHandLimit/Player.handLimit、DrawNCards.drawPhase、UseExtras.noJinkBy、targetFixed 禁止判据 + AOE 过滤
- [x] 2.2 general-skills 新增 fankui/tiandu/qicai/kongcheng/qianxun/weimu/liegong/kuanggu/mengjin/yingzi/biyue/keji；lord-skills 新增 xueyi；AiAgent liegong 友方不发动、keji 仅需弃牌才发动
- [x] 2.3 log.ts 中文技能行（含反馈暗牌脱敏、烈弓条件、狂骨回复/满血、英姿/闭月/克己等）；SkillDeclined 烈弓与铁骑同口径不成行
- [x] 3.1 新增 `tests/m2-batch1-skills.test.ts`（19 例真实引擎：14 条正/反/边界、AI 决策、虚拟杀/跨回合等），`tests/m2-batch1-ui.test.ts`（5 例：中文名、摘要、横幅、日志文案/脱敏）
- [x] 3.2 更新既有测试：general/standard-data/lord-skills 数据事实与 20 条 skills、play-log 白板对照改吕布、machao 白板对照改吕布;既有 926 不弱化
- [x] 3.3 全量 `pnpm test` 46 文件 **950 用例**全过；`pnpm lint`/`pnpm build` 通过
- [x] 4.1 浏览器证据：`tmp/m2-batch1/evidence/yingzi-seed21/`（确定摸3/取消摸2/导出17行? 实际记录见 summary）、`liegong-seed1/`（烈弓横幅→确定→条件行/跳过求闪/伤害）、`qianxun-seed68/`（陆逊谦逊使乐不思蜀不可选）；console 0 错
- [x] 5.1 新 decision 文档、openspec phase26、CLAUDE/里程碑更新、bug-log B-17 标题同步；协调者顺手修的 phase25 文案/play-log 测试/决策档已一并处理
- [ ] 5.2 未做：其余批次（批次2+）技能、浏览器逐条录制（仅 3 条代表）、历史文档注记
