# Tasks
- [x] 数据：skills.json +8（共42=5主公+37一般），generals 29将设一般skills（张辽/夏侯渊/刘禅/贾诩weimu+wansha/孟获/祝融/孙坚），其余22不设，5 lord
- [x] 引擎：askForPlayersChosen/Room校验/HumanAgent/AI多选/Web main多选UI；tuxi/zaiqi PhaseStart摸牌替换；shensu PhaseChanging跳过+虚拟杀 ignoreDistance/空子牌结算；xiangle SlashProceeding优先无效；wansha dying过滤；huoshou/juxiang南蛮免疫/来源/获得；yinghun两模式
- [x] AI/中文：AI选择与发动策略、names/request/log 中文行与脱敏
- [x] 测试：m2-batch3-skills 8大例（各技能正反边界交互+全AI收敛）、m2-batch3-ui 3例；general/standard-data/lord-skills 事实更新到42条/29将/22不设/5主公
- [x] 浏览器 tmp/m2-batch3/evidence：tuxi-seed24 confirm、tuxi-seed24-cancel、shensu-seed10（两选项+弃手牌装备+虚拟杀）；截图/DOM/剪贴板/导出/summary，console0错
- [x] 规范：phase29、主rules/skills general同步批3、active rules deltas同步；决策档/CLAUDE/里程碑
- [x] 最终 lint通过、pnpm test 连续2次54文件1003用例全过（test-report-1/2.json）、build通过；openspec phase24–29与主 specs strict valid；证据与README在tmp/m2-batch3

## 2026-12-29 文档收口状态注记
- 以上勾选保留为交付时自检记录，不代表复审结论。**最新状态（2026-12-29）：批3-r2 复验通过**（`tmp/review-phase31/g/report.md`：上轮 P1–P5、B-01/B-02/B-04/B-05/B-06/B-07 全部实测核销，重要/中等问题清零）；change 保持 active，待人工验收归档。残留低优先：B-03 再起批量取牌 vs Chibi 逐张洗回差异记为已知口径（见批次3决策档第6条），B-08 旧全AI冒烟标题表述/覆盖缺口属测试项；不改变 r2 通过结论。
- 规范已同步：本 change 的 `skills/general` delta 原同名 ADDED 与主 spec 冲突，已改为 `MODIFIED Requirements` 且正文（含批3 r2 口径）与主 spec 逐字一致；rules delta 同步为 42 将绑定/9 不设/5 主公（截至批5后）；Purpose 更新为 r2 通过。
