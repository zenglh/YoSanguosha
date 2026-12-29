# Tasks
- [x] 通用 ViewAs 模板 + 倾国/武圣/龙胆/看破/奇袭/国色/急救/乱击/双雄、八阵泛化
- [x] 红颜×帷幕/丈八虚拟牌/AI改判修复；D7来源侧Damage与狂骨修复
- [x] 新增 tests/m2-batch4-skills 11例、m2-batch2b-review-fixes 3例；数据测试到52条/37将/14不设
- [x] lint/test/build 与 openspec strict（最终见汇报）
- [ ] 交付时真实浏览器批4与红颜新场景未录（引擎受控覆盖）；后续补录 3 组见下，其余技能与红颜新场景仍未实录，不伪造


## 2026-12-29 批次6交付时状态注记（已落盘；批次4-r4最终正式过审）
- 编码 worker 已把 V1/V2 退回修复落盘并交 phase32 冻结审查（`tmp/m2-batch4-fix/worker-report.md`）：A 统一求杀入口含真杀+ViewAs 武圣/龙胆/丈八（青龙×丈八武器槽互斥不可构造，由借刀×丈八与直接候选覆盖）；B 国色虚拟乐被顺手原子摘除虚拟本体映射 DiscardPile 再给子牌；C 武圣红连弩自身 `canSlashWithoutCrossbow`；D 青釭万箭不忽略八卦；E AI 看破 context/beneficiary；F 转化牌不资敌；G 子牌成本禁烧；人类 viewAs 取消不代选、额外候选 sourceLabel/手牌头不虚增；双雄日志与 TurnEnd 结束标记。**状态（最终）：V1/V2 早期修复已实现；最后追加 P4B-02/R1/P4B-01/N2/UX-1/UX-2 修复已落盘，并经批次4-r4复验正式通过（已过审）。** 最后修复细节见 `phase32-add-batch4-final-fixes/design.md` 与批4决策档：`Room.virtualDelayedReserve` 专属保留区不参与洗牌/摸取、离区统一释放；`PROTECTED_COST_NAMES` 主动/响应成本表统一含 jijiu 例外；借刀 useCard 入口原始两目标校验；`virtualSourceBadge` 可见角标 + 选中虚拟牌高亮真实子牌 + 手牌头区分转化候选/装备区牌。新增/更新测试 `p4a-review-fixes`(6)、`p4b-review-fixes`(6)、`phase32-ux`(3)、`m2-batch4-fullai` 响应子牌统计等；自检 80 文件 1234 用例连跑2次过、lint/build 过；真实浏览器 `tmp/m2-batch6/evidence/README.md` 5 组自然种子 ok（含 seed37 角标/高亮），未覆盖项如实声明。
- 已知残留（不宣称已修）：红颜 N1 三处未统一（`retrialCandidates` 判鬼道黑、`luoshen` 判黑、`matchesLimitation` 仍原始花色）；双雄鬼才/鬼道改判专项仍无断言；V2-5 无懈抵消行空格未改（建议未采纳）。
- 测试（实施方自检记录；批次4-r4复验正式通过）：`pnpm lint`、`pnpm build` 通过；`pnpm test` **70 文件 / 1142 用例连跑 3 次通过**；新增 8 个测试文件 69 例，其中本批 `m2-batch4-fix` 35、`m2-batch4-ui` 10、`m2-batch4-fullai` 1（162 局统计断言，60s timeout）、`m2-batch4-kuanggu-regression` 等；旧用例只按新事实更新无弱化。独立复审最终结论：批次4-r4正式通过（已过审，见 `tmp/review-phase33/r4/report.md` 与总览）。
- 浏览器证据：①先前补录 `tmp/m2-batch4/evidence/{wusheng-guanyu-seed24,qingguo-zhenji-seed57,guose-daqiao-seed37}` 的 README 自述最终跑在冻结快照 `tmp/review-phase30/snapshot`（仅历史佐证）；②最终代码重跑在 `tmp/m2-batch4-fix/evidence/` 同名三组，`summary.json` 均 `ok=true`（武圣 14 行/倾国 23 行/国色 13 行，DOM=剪贴板=导出，console/page/http 错误空），日志 `tmp/m2-batch4-fix/browser-run.log`。两组证据均只作记录，不替代 phase32 复审；龙胆/八阵/看破/奇袭/急救/乱击/双雄与红颜新场景仍未实录。
- 规范：主 `skills/general` 批4 requirement 保留；本 change `skills/general` delta 为与主 spec 逐字一致的 MODIFIED，Purpose 更新为「批次4-r4最终正式过审」；rules delta 与主 rules 同步；已过审，待人工验收后归档。
