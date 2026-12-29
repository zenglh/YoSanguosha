# Tasks
- [x] P4B-02 `Room.virtualDelayedReserve` 专属保留区：不参与洗牌/摸取，离区统一释放（判完/无懈/过河/顺手/行殇/阵亡）
- [x] P4B-01/P4A-R1 `PROTECTED_COST_NAMES` 共享、`activeCostValue`/`subcardCost`/`viewAsSourceRank`、响应 ViewAs 保护与 jijiu 例外
- [x] P4A-N2 借刀 `useCard` 入口原始两目标完整校验、非法即拒零副作用
- [x] UX-1/UX-2 `virtualSourceBadge` 可见 `.src-badge`、选中虚拟候选高亮真实子牌、手牌头区分转化候选与装备区牌
- [x] 测试：`p4b-review-fixes` 6、`p4a-review-fixes` 6、`phase32-ux` 3、`m2-batch4-fullai` 响应子牌统计；实施方自检 `pnpm lint`、`pnpm test` **80 文件 / 1234 用例**、`pnpm build` 通过（连跑 2 次，`tmp/m2-batch6/gate-*.log`，自检记录不替代复审）
- [x] 真实浏览器：`tmp/m2-batch6/evidence/README.md` 5 组自然种子（含 seed37 可见角标/子牌高亮），真实 Chromium 点击、DOM=剪贴板=导出一致、错误空；受控/未上浏览器项如实声明
- [x] 独立复验：**批次4-r4最后修复通过，正式过审（已过审）**；P4B-02/R1/P4B-01/N2/UX全部核销，无阻断/重要新问题；仅建议级残留见批4决策档。

## 规范同步
- 主 `skills/general`「批4通用ViewAs转化」与主 `ui/table-feedback`「批4最终UX…」已写入最终修复口径；本 change 两个 delta 为 `MODIFIED` 且与主 spec 逐字一致。
- 已知残留：红颜 N1 三处未统一（见批次4决策档）；双雄鬼才/鬼道改判专项仍无断言；V2-5 无懈抵消行空格未改。