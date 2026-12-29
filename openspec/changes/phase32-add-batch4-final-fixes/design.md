# Design（批次4最后修复，批次4-r4复验正式通过/已过审）

状态：实现已落盘（`tmp/m2-batch6/worker-done.md`），最后 P4B-02/R1/P4B-01/N2/UX 修复经批次4-r4复验**正式通过（已过审）**。旧经典 Chibi 2011。

## P4B-02 虚拟延时子牌专属保留区

- `Room` 新增 `virtualDelayedReserve`（virtualId → subIds）与 `reserveVirtualDelayedSubcards` / `releaseVirtualDelayedSubcards`。
- `tricks.placeInJudgeZone` 将国色等虚拟延时锦囊的实体子牌移入 `Place.Special / virtualDelayedTrick` 保留区：不进弃牌堆、不参与 `drawOne` 洗回、不可被摸到或复用；虚拟乐仍照常生效。
- 离区统一释放：判定完毕或被无懈进弃牌堆；`Room.discardCards`（过河/弃置）释放；被顺手牵羊时虚拟本体原子离区映射 DiscardPile、实体子牌直接从保留区交顺手者并发 CardsObtained（place:delayedTrick, virtualCard）；行殇直接从保留区收取实体子牌且不重复；`dying.bury` 阵亡清算释放。日志写「获得了 X 的判定区里的【乐不思蜀】（实体牌：…，顺手牵羊/行殇）」，不再称内部弃牌堆。

## P4B-01 / P4A-R1 子牌成本保护统一

- `ai-agent.ts` 的 `PROTECTED_COST_NAMES` 共享：peach/ex_nihilo/god_salvation/nullification/amazing_grace/snatch/dismantlement/duel/savage_assault/archery_attack/indulgence/lightning/collateral。
- 主动 `activeCostValue` 与响应 `subcardCost` 均对全部 Trick 与 Equip 取 `Infinity`（受保护），低值仅基本杀=1、闪=3；修复此前只保护部分锦囊导致奇袭/国色/乱击/双雄烧借刀/顺手/过河/南蛮/万箭/五谷等正收益牌。
- 响应式 ViewAs 与丈八 `askForDiscard(purpose=viewAs 或 reason=Spear)` 用 `viewAsSourceRank`：有限成本优先，受保护牌 1000+cardValue，已装备再+100；AI askForSkillInvoke 对 Wusheng/Qingguo/Longdan/Kanpo 只在有低值源牌时发动；**jijiu 例外**允许受保护红牌作桃但排序仍最后。`m2-batch4-fullai` 新增响应子牌统计验证 wusheng/longdan/qingguo/kanpo 响应不烧桃/锦囊/装备，jijiu 单列豁免。

## P4A-N2 借刀原始目标入口校验

`card-use.useCard` 对调用方显式给目标的非 targetFixed 牌在 `onUse` 前调用 `assertTargetsSelectable` 完整校验原始 `to`（存活/禁止/targetFilter 顺序累积）；借刀靶子越界或已阵亡入口即拒且零副作用（杀手保留武器、借刀仍在手、无 CardUsed）。

## UX-1/UX-2 可见来源与子牌高亮

- `names.virtualSourceBadge` 生成简写角标（如「国色·♦J闪」「乱击·♠8杀+♠9闪」「武圣·♥K桃」「由 ♥K桃 转化」）；`table.HandView.sourceBadge` 与 `.hand .c .src-badge` 可见 DOM 子节点（不只 title/data 属性）。
- `selection.selectedVirtualSubcardIds` 只对虚拟牌取 `subcards`，`main.buildView` 使真实手牌子牌同步 `selected` 高亮，不改提交逻辑。
- `handHeaderText`：extra 且 id<0 计「另有转化候选 M」，extra 且 id>=0 计「另有装备区牌 K」，两类可并列，N 只数真实手牌。
- 真实浏览器证据 `tmp/m2-batch6/evidence/README.md`：5 组自然种子含 seed37 大乔国色可见角标「国色·♦J闪」等、手牌头「手牌 6（另有转化候选 3）」、选中虚拟牌 -1 后真实子牌 id102 selected=true；其余边界由 `phase32-ux.test.ts` 与 `p4a/p4b-review-fixes` 覆盖。未实录的项不伪造。