# Tasks
- [x] 主动技能通道（协议/引擎/HumanAgent/Web/AI/日志/超时取消）
- [x] 8 条基础主动技 + 数据绑定 + skills.json 60 条/42 将
- [x] 新增 tests/m2-batch5-{skills,active-a,active-b,channel,ui}.test.ts；数据旧期望更新到批5
- [x] pnpm lint && pnpm test && pnpm build
- [ ] 交付时真实浏览器主动技能全流程证据未完备（见下：后续仅补录 select-cards 上限探针与审查方孙权制衡实测，其余未实机，不伪造）
- [x] 文档/主 spec/strict 全量同步（2026-12-29 文档收口完成，见本文件末状态注记）


## 2026-12-29 批次5-r2 状态注记：复验发现项修复已实现并正式通过
- 当前状态：已交付，**复验发现项修复已实现并经复验正式通过（批次5-r2 已过审）**；change 保持 active，待人工验收归档。上面 [x] 为实施方交付自检记录，复验结论为通过；修复实现见 `tmp/m2-batch4-fix/worker-report.md`，旧 phase31 复验原始报告 `tmp/review-phase31/{h1,h2,g,web}/report.md`。
- 已实现已过审（批次5-r2）：① 仁德暗牌隐私 H1-01——给牌暗牌移动；公开 `SkillUsed.detail` 白名单只含 `target,count,givenBefore,givenAfter,thresholdReached,recovered`（累计语义同 cumulative，均无牌面，去掉 cards/healed）；**`Notify.CardsObtained` 原始 payload 仍带 cards 并原样传给 Presenter（通知层未脱敏，不是服务器级隔离）**，真实脱敏在 `log.ts logEntries(...,{human:viewer})` 日志渲染按 viewer：给方刘备/受赠者见牌面，第三方/无 viewer 只张数累计无牌名花色点数；当前单机日志隐私有效，未来分发须另投影；仅 thresholdReached 输出达阈值回复 K 点或满血未实际回复（H1-03），非阈值不重复成行；`tests/phase31-h1-fix.test.ts` 三视角，旧公开牌名断言改正。② 强袭——手牌武器+装备区武器均可作成本牌；`askForChoice` data 增 handWeapon/equipWeapon，选 discardWeapon 后 `askForCards(reason:'qiangxi',min1,max1,purpose:'cost')` 挑具体武器牌，取消不扣；手牌武器保留已装备范围 `attackRange(true)`，装备区武器按失去后 `attackRange(false)` 重算；detail.fromHand 与日志「弃置手牌/装备区的武器【X】」；AI 优先手牌武器等；`tests/phase31-qiangxi-hand-weapon.test.ts` 5 例，旧失血/装备武器/取消/濒死回归过。③ H1-02 制衡 AI `zhihengJunk` 只弃【闪电】不再误弃无中等；H2-1 直谏 `zhijianAllyTargets` 友方空槽过滤共用，无友方可给返回 null 不再空转；H2-2 `activeCostValue` 保护全部锦囊与手牌装备（Infinity），结姻/青囊只取最低可弃成本且青囊不烧桃；`tests/phase31-h2-ai-quality.test.ts`。④ `select-cards` 达上限未选置灰 blocked+`toggleDiscardCard` max 守卫、已选可取消；`tests/phase31-select-cards-guard.test.ts` 3 例，真实 Chromium 直谏 seed10 探针 `tmp/m2-batch4-fix/browser-probes/runs/zhijian-max1-fixed/summary.json` ok=true。
- 保留未做建议（不宣称已修）：结姻满血时日志未写实际回复量；反间人类目标超时默认黑桃仅记为决策档建议、引擎行为未动；无懈抵消行「卡片名 对」空格未改（V2-5 建议未采纳）。H1-04 畸形应答错误类型、h2 其余建议本轮未声明处理，以复验为准。
- 实施方自检（已过审（批次5-r2））：`pnpm lint`、`pnpm build` 通过；`pnpm test` **70 文件/1142 用例连跑 3 次通过**；新增 8 文件 69 例含 `phase31-h1-fix`、`phase31-qiangxi-hand-weapon`、`phase31-select-cards-guard`、`phase31-h2-ai-quality` 与批次4测试；旧用例仅按新事实更新（`m2-batch5-active-b` 仁德暗牌字段/日志三视角、`m2-batch5-ui` 仁德脱敏/强袭成本文案），无弱化。固定种子 162 局全AI：162/162 收敛，forbiddenCost={}、aidEnemy={}、直谏 SelectCardsAsked=SkillUsed=3、强袭 fromHand55/fromEquip3/loseHp97（`tmp/m2-batch4-fix/h2-summary.json`）。
- 证据边界：真实浏览器已录为孙权制衡按钮/取消/导出（审查方 `tmp/review-phase31/web/report.md`）与 `select-cards` 直谏 seed10 达上限置灰探针（`tmp/m2-batch4-fix/browser-probes/runs/zhijian-max1-fixed/`）；仁德暗牌、强袭手牌武器为真实引擎/AI/UI纯函数测试，未实机点击；其他主动技全流程浏览器证据未做。
- 规范：主 `skills/general` 批5 requirement/scenario 与 `ui/table-feedback` 批5按钮 requirement 保留并同步实现字段说明；本 change 两个 delta 仍为与主 spec 逐字一致的 MODIFIED，Purpose 更新为「修复已实现，已过审（批次5-r2）」；rules delta 与主 rules 同步；青囊差异注记保留为已记录边界（不阻断）；批次5-r2已正式过审，待人工验收后归档。
