# Design

## 通用 ViewAs 模板
`general-skills.ts` 的 viewAsSkill(owner,name,variants)：声明目标虚拟牌名/类型/源牌范围(手牌或含装备区)/filter/play/response/methods/condition；统一驱动(a) CardAsked 响应：按 pattern 匹配、可选技能、askForDiscard 从真实源牌选1子牌、createVirtualCard 并设 viewAsSkill/providedBySkill；(b) extraUsableCards 出牌阶段候选；(c) canProvide 预筛（askForNullification 已在无真实无懈时询问 canProvide）。卡牌带 viewAsSkill 标签仅用于日志归因，不冒充实体牌；虚拟杀按 slash 计次，装备源离区经移动通道触发事件；日志 usedCardText/cardResponded/nullified 显示技能与子牌。单卡模板驱动倾国(黑手牌→闪)/武圣(红手牌或装备→杀)/龙胆(手牌杀↔闪双向)/看破(黑手牌→无懈)/奇袭(黑手牌或装备→过河拆桥)/国色(方块手牌或装备→乐不思蜀)/急救(回合外红手牌或装备→桃，methods use，求桃CardAsked提供虚拟桃并沿用rescue AI关系/完杀过滤)。乱击独立 extraUsableCards 生成同花色两张手牌组合虚拟万箭；双雄 PhaseStart(Draw)判定、FinishJudge获得最终牌并记录判定颜色，extraUsableCards 生成异色手牌虚拟决斗，TurnEnd清除。八阵在 equipment-skills 让无防具的卧龙视为装备八卦阵：EightDiagram triggerable/cost/canProvide 泛化，青釭剑armorIgnored照旧，实际防具使八阵失效；虚拟防具不落装备区不可拆顺；CardResponded/log标注八阵。国色虚拟延时锦囊：placeInJudgeZone 将子牌送入弃牌堆、虚拟牌挂入判定区/映射，Room.getCardPlace虚拟判定区/弃牌映射支持，toDiscardPile/discardCards/bury处理虚拟离区不重复移动子牌。

## 批2b红颜复验修复
1 Weimu isProhibited 改用 source.room.effectiveColor(card,source)===Black，小乔黑桃六类锦囊对贾诩有效红不触帷幕，梅花/他人黑桃仍禁。
2 Room.effectiveSuit 对虚拟牌按每张实体子牌各自有效花色聚合：小乔丈八两黑桃→心/红，黑桃+梅花→混合无色非黑，两梅花→黑；仁王盾按 effectiveColor 不再挡有效红/混合；普通将两黑仍挡；不污染实体牌。
3 AI改判 guicai/guidao 及 askForCard retrial 匹配用 who.room.effectiveSuit(card,who)，正确识别小乔判定牌黑桃有效红，避免敌人拒改/友方浪费。

## D7 回归修复
旧经典 Chibi：伤害扣血→若致死先濒死/死亡→来源侧 Event.Damage 始终发（有来源即使目标已死）→仅存活/救回目标发 Damaged→DamageComplete。狂骨改监听 DamageDone（扣血前目标存活时按 owner.distanceTo(to) 记录本次伤害到 WeakSet）与 Damage（来源侧，owner存活，按 damage.damage 回复并受 maxHp 封顶），击杀仍回复且不被死后距离0误判。

## V1/V2 退回修复实现（2026-12-29 编码 worker 已落盘；批次4-r4复验正式通过）

以下为 phase32 冻结前的实现口径，详见 `docs/decisions/20261229-M2技能批次4-转化牌模板.md`「V1/V2 复验退回修复实现」与 `tmp/m2-batch4-fix/worker-report.md`；实现不等于复审通过。

- A 统一求杀入口：`TriggerSkill.useCandidatesFor(room,player,pattern)` 让 viewAsSkill 按 pattern 在不限 phase Play 下产虚拟候选，Spear 共用 `spearPairs`；借刀（collateral）与青龙追刀（blade）候选=真【杀】+`useCandidatesFor(slash)`，仍按各窗口 canSlash/ignoreSlashLimit 筛目标；AI askForUseCard 在 `req.purpose` 存在时接受丈八双子杀候选；cost 照扣子牌。青龙偃月刀×丈八同占武器槽不可构造，由借刀×丈八与直接候选覆盖，不写伪共存。
- B 国色虚拟乐被真实顺手：snatch.onEffect 对 id<0 且在目标 judgeZone 的虚拟乐先 `effect.to.removeCard(id, DelayedTrick)`+`setCardMapping(id, undefined, DiscardPile)` 原子摘除，再对实体子牌逐张 `obtainCard(from, sub, Extraction)`，日志用实体子牌；覆盖顺手/过河/行殇/反顺手/距离2/无懈虚拟乐/AI。
- C 武圣×红连弩自身：`Room.correctSlashLimitExcept(self,skillName)`、`Player.canSlashWithoutCrossbow()`；viewAs eligible 对源牌=装备区 Crossbow 且目标虚拟杀使用不含 Crossbow 的额度（咆哮等其余加成照计）。
- D 青釭万箭不忽略八卦：`CardAskedStruct.against?` 经 askForCardDetailed 透传；eightDiagram 仅当 armorIgnored(from) 且 against 为杀类才早退，故青釭杀仍忽略防具、青釭万箭仍问八卦，真实八卦阵照旧。
- E AI 看破：viewAsSkill.cost 对 nullify 透传公开 `data.context={kind:'nullify',from,target,cardName}`；ai-agent `wantsNullify` 与真无懈共用判断，含 beneficiary 敌向拒绝。
- F AI 转化不资敌：viewAsSkill.cost 对 rescue/liege/tribute 带 beneficiary=context.target，eightDiagram.cost 带 data.beneficiary；AI askForSkillInvoke ViewAs 分支先拒 enemy beneficiary 再查真实牌。
- G AI 子牌成本禁烧：`evaluateCandidate=scoreCandidate−Σ subcardCost`；禁烧白名单桃/无懈/无中生有/桃园结义/任何装备（手牌或装备区），闪=3、杀/其他非装备=1；响应类 hasReal 不变；平分先低成本再排序后的子牌实体 id（与手牌顺序无关）。
- 人类 viewAs 交互：DiscardRequest 增 purpose:'viewAs'/asCard/allowCancel；取消/超时返回 [] 不代选首张、不扣牌；无真实候选不弹空 CardAsked；askText 改写为“当作…使用/打出…取消放弃”。
- 候选来源：names.virtualSourceLabel/HandView.sourceLabel/main extra sourceLabel/table title 与 dataset；手牌头「手牌 N（另有转化候选 M）」N 只计真实手牌。
- 日志与双雄：护驾/激将 providedVia 泛化子牌；双雄判定颜色日志、CardsObtained 不重复、TurnEnd 清标记并发 SkillUsed(phase:'unmark') 日志；无懈虚拟延时 DelayedTrickCleared reason:'nullified' 日志。V2-5 无懈抵消行空格建议未采纳。
- 已知未统一：红颜 N1——`retrialCandidates` 判鬼道黑、`luoshen` 判黑、`matchesLimitation` 仍原始花色三处未统一，本轮未做，不宣称红颜全链路统一；双雄鬼才/鬼道改判专项仍无断言。

## 最后 P4B-02/R1/P4B-01/N2/UX 修复（批次6交付时落盘；批次4-r4复验正式通过）

以下由后续 change `phase32-add-batch4-final-fixes` 记录，详细设计与证据见该 change 与 `docs/decisions/20261229-M2技能批次4-转化牌模板.md`「最后复验修复」；**已落盘并经批次4-r4复验正式通过（已过审）。**

- P4B-02：`Room.virtualDelayedReserve` 专属保留区保存虚拟延时锦囊实体子牌（`Place.Special/virtualDelayedTrick`），不进弃牌堆、不参与洗牌/摸取/复用；判定完毕/无懈/过河/被顺手（虚拟本体原子摘除映射 DiscardPile、实体子牌直接交顺手者）/行殇/阵亡清算统一释放。
- P4B-01/P4A-R1：`PROTECTED_COST_NAMES` 共享于主动 `activeCostValue` 与响应 `subcardCost`，全部 Trick/Equip 为 Infinity，低值仅杀1/闪3；响应 ViewAs/丈八用 `viewAsSourceRank`，受保护牌靠后，jijiu 例外允许受保护红牌。
- P4A-N2：借刀 `useCard` 入口对调用方原始 `to` 做 `assertTargetsSelectable` 完整校验，越界/阵亡即拒且零副作用。
- UX：`virtualSourceBadge` 可见 `.src-badge` 角标；`selectedVirtualSubcardIds` 选中虚拟牌时高亮真实手牌子牌；`handHeaderText` 区分「另有转化候选 M」「另有装备区牌 K」且只数真实手牌。
- 证据：`tmp/m2-batch6/evidence/README.md` 5 组自然种子（含 seed37 角标/子牌高亮）、测试 `p4a-review-fixes`(6)/`p4b-review-fixes`(6)/`phase32-ux`(3) 等，80 文件 1234 例实施方自检；待独立复验。
