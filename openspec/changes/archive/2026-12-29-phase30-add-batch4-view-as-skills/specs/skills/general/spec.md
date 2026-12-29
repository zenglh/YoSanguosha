# Spec Delta

## Purpose

本 change 交付 M2 批次4 通用 ViewAs 转化 10 条（倾国/武圣/龙胆/八阵/看破/奇袭/国色/急救/乱击/双雄）及红颜×帷幕/丈八/AI改判修正、D7 来源侧回复修正。最终状态：V1/V2 早期退回修复已实现；最后一批 P4B-02/R1/P4B-01/N2/UX-1/UX-2 修复已落盘（`tmp/m2-batch6/worker-done.md`、`tmp/m2-batch6/evidence/README.md`），**批次4-r4复验正式通过（已过审）**。实现口径：统一求杀入口真杀+ViewAs 武圣/龙胆/丈八（青龙×丈八武器槽互斥不可构造）；虚拟延时子牌 Room.virtualDelayedReserve 专属保留区不参与洗牌/摸取，离区统一释放，被顺手时虚拟本体原子摘除映射 DiscardPile 后实体子牌直接交顺手者；武圣红连弩自身 canSlashWithoutCrossbow；青釭万箭不忽略八卦；AI 看破 context/beneficiary、转化不资敌、PROTECTED_COST_NAMES 共享于主动与响应成本（全部锦囊/装备受保护，急救例外允许受保护红牌但排序最后）；借刀 useCard 入口完整校验原始两目标；人类 viewAs 取消不代选、额外候选 sourceLabel/可见角标/高亮真实子牌/手牌头区分；双雄日志与 TurnEnd unmark；红颜 N1 三处未统一为已知残留不宣称全链路统一；双雄鬼道/鬼才改判专项仍无断言。规则文本与主 spec 逐字一致，复验结论为批次4-r4正式通过。

## MODIFIED Requirements

### Requirement: 批4通用ViewAs转化

倾国/武圣/龙胆/看破/奇袭/国色/急救/乱击/双雄 SHALL 经统一 ViewAs 模板声明源牌与目标虚拟牌：响应 CardAsked/主动 extraUsableCards/canProvide 全部由模板驱动；虚拟牌带 viewAsSkill 归因，子牌真实消耗，装备区源离区，日志写技能名与子牌。八阵锁定视为八卦阵泛化 EightDiagram，实际防具/青釭剑照旧。国色虚拟乐置入判定区并完整重放/无懈/离区；被顺手牵羊时原子摘除虚拟本体映射 DiscardPile 再逐张给实体子牌。求杀窗口（借刀杀人/青龙追刀）候选为真【杀】+`useCandidatesFor(slash)`（含武圣/龙胆/丈八）；青釭仅忽略【杀】类防具，不忽略万箭八卦；武圣以装备区红连弩当杀计自身次数；人类转化选源牌取消不代选；转化候选标注来源且不计入手牌数。虚拟延时子牌 SHALL 存入专属保留区不参与洗牌、离区统一释放；借刀入口校验原始两目标；响应 ViewAs 沿用受保护成本表（急救例外允许受保护红牌、排序靠后）。

#### Scenario: 转化正反边界
- **WHEN** 响应求闪/求杀/求无懈/求桃、出牌阶段红黑方块同花色对、判定改判
- **THEN** 按旧经典 Chibi 转化成功/拒绝/无候选/装备/手牌边界正确；红颜有效花色仅在已覆盖路径统一（如 Weimu 有效色、Room.effectiveSuit 虚拟子牌聚合、ViewAs 模板有效色过滤、双雄颜色判定、AI 改判与判定展示等）；已知残留 N1 三处仍未统一：`src/engine/general-skills.ts:474-477` `retrialCandidates` 筛鬼道黑色牌用 `colorOf(card.suit)` 原始花色、`src/engine/general-skills.ts:730-777` `luoshen` 的 FinishJudge/effect 判黑用 `colorOf(card.suit)` 原始花色、`src/engine/card-limitation.ts:26-28` `matchesLimitation`（由 `src/engine/player.ts:407-412` `Player.isCardLimited` 调用）直接 `rule.pattern.match(card)` 无有效花色 override。影响：当前 51 将池红颜仅小乔持有，张角/甄姬不持红颜且池内无共存花色禁限，正常实局不可达；合成/受控构造（临时授予他将红颜或构造共存花色禁限）或未来技能扩展时可能按实体花色错判。三处保持原状、本轮未修，不宣称红颜全链路统一；D7来源侧Damage始终发、狂骨击杀回复。AI 看破按 nullify 上下文与真无懈共用方向判断；转化 AI 先拒敌方 beneficiary，主动子牌成本禁烧桃/无懈/无中生有/桃园结义/装备（手牌或装备区）；人类 viewAs 取消/超时不扣牌不耗子牌；双雄判定颜色日志、CardsObtained 不重复、TurnEnd 清标记发 unmark。**批4最终修复（P4B-02/P4B-01/R1/N2/UX-1/UX-2 已落盘；批次4-r4复验正式过审）**：`Room.virtualDelayedReserve` 专属保留区保存虚拟延时锦囊实体子牌，不进弃牌堆、不参与 drawOne 洗回/摸取/复用，虚拟乐照常生效；离区统一释放（判完/被无懈/过河弃置进弃牌堆；被顺手时原子摘除虚拟本体映射 DiscardPile 后实体子牌直接交顺手者；行殇从保留区收取实体子牌；阵亡清算释放），日志用实体子牌不再称内部弃牌堆。AI `PROTECTED_COST_NAMES` 共享于主动 `activeCostValue` 与响应 `subcardCost`/`viewAsSourceRank`：全部锦囊与装备为受保护成本，低值仅基本杀1/闪3；响应式 ViewAs 与丈八优先低值源牌，武圣/倾国/龙胆/看破仅低值源牌才发动，急救为例外允许受保护红牌但排序仍最后；主动转化不再烧借刀/顺手/过河/南蛮/万箭/五谷等正收益锦囊。借刀杀人 `useCard` 入口对调用方显式原始两目标做完整校验（存活/禁止/范围/顺序），越界或已阵亡直接拒绝且零副作用。可见 UX 归 `ui/table-feedback`。（V1/V2 早期修复已实现；此处为同批最终追加修复）
