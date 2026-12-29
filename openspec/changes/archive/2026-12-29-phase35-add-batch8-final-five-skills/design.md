# Design（M2 批次8-r2，旧经典 Chibi 2011，R-gx-guanxing GX定向复核通过，正式通过/已过审）

实现：`src/engine/batch8-skills.ts`（`BATCH8_SKILL_FACTORIES`，注册进 general-skills）、`dying.ts`/`damage.ts`/`cards/tricks.ts`/`playPhase`/`room.ts`/`agent.ts`/AI/Web/log 等；口径见 `tmp/m2-batch8/worker-report.md`、`docs/decisions/20261229-M2技能批次8-不屈观星断粮连环火计.md` 与 `tests/m2-batch8-*.test.ts`。状态：**批次8-r2 经R-gx-guanxing GX定向复核通过，正式通过（已过审）**。R-final-b6b7复验已核销：不屈BUQU主干通过，G2-01/G2-02关闭，G2-03/W2 SOS主体关闭（仅建议级渲染时序）；W1/DL-01断粮判定日志关闭、DL-02行殇虚拟延时关闭；HJ全部关闭；LH-F1/F2/F3与T3全部关闭通过。R-gx-guanxing GX定向复验（`tmp/review-gx-guanxing/gx/report.md`）关闭GX-01/GX-02/GX-03与GX-R1-01，无阻断/重要/一般残余（仅GX-R2-S1同分二级择优建议不阻断）。**DL-03断粮AI残余R1一般保留**：独立88局全AI命中真实同阵营20/158，已记录并由owner接受为简单AI身份边界、非阻断，不称完全关闭/已修核销。

## 数据与牌堆边界

`skills.json` 85 条 = 7 主公技 + 78 一般 key；`generals.json` 51/51 绑定一般 skills（引用79次，mashu复用）、0 白板、7 将 lordSkill。`cards.json` 仍108张未改；新增 `src/data/virtual-cards.json` 三条元数据：supply_shortage 兵粮寸断 / iron_chain 铁索连环 / fire_attack 火攻，仅供中文名/元数据查表（`web/names.ts` 取 objectName/name），不驱动引擎规则；三张虚拟牌型规则由 `src/engine/cards/tricks.ts` CardDef 实现并注册，不入牌堆；军争其余牌未纳入。

## 共享模板/基础设施

- 新事件 `AskForPeachesDone`、`HpRecover`（HpRecoverStruct）；新通知 `Chained`、`GuanxingAsked`；`Card.recast?:boolean`；`usableCardsOf` 重铸候选免目标直通；`playPhase` recast 分支；`Room.recast` 弃子牌摸1（不发 CardUsed/CardResponded、不记用牌历史）。
- 观星：`Room.takeFromDrawPile`+`Room.askForGuanxing`（Agent 可选 `askForGuanxing(player,req):Promise<GuanxingAnswer|null>`）+`Room.arrangeDrawPile(top,bottom)`；`Notify.GuanxingAsked` 仅本人；HumanAgent/Web `#gxPanel` 中文排序（上移/下移/置顶/置底/确定/取消原样置顶）。AI（GX-R1-01已关闭；R-gx-guanxing定向复核通过）：`arrangeGuanxing` step1 对自有延时锦囊 × 本次观看牌用位掩码 DP 全局最优一一分配（评分 `(safe?weight:0)-guanxingCardValue`，闪电30/乐6/兵粮6，安全判据按 `Room.effectiveSuit`：闪电避♠2–9、乐红桃、兵粮梅花），按 `judgeZone` 逆序真实结算序输出 top，仅前 `min(m,n)` 位参与、牌少安全降级不重复不伪造；被分配牌不参与摸牌候选，`supplyFailed` 按兵粮实际分得牌有效花色判；余牌按 `GUANXING_DRAW_KEEP_MIN=5` 价值门槛至多2张置 m 后自摸，低值牌置底换未知牌，下家明敌干扰置 m+自摸期望后；受控 R7 闪电+乐（旧贪心-7→全局17）/ R8 两全（23→29）/ 兵粮+闪电共用唯一安全牌（-6→18，双向入区次序）/ 两延时多安全牌择优 / 三延时牌少降级已测；随机受控矩阵600场景DP 600/600达到全局最大判定分（旧贪心34场景严格次优、50场景同分平手不同分配）。自然全AI 36局（5人24局/1v1 12局）全部终局，观星306次、自有延时77次全部为独立oracle最优（严格regret0），无严格次优；其中1次（seed4377多延时）DP与旧贪心同分19但分配不同、两者均最优，不改变判定结果或消耗集合（严格次优0例、1例同分不同分配）；自有闪电判定48次全安全0自伤。DP对同分全局最优只保留先生成分配，不做下游摸牌价值二级择优；不预测未知牌/后续无懈/改判不阻断。证据：修复方 `tmp/m2-gx-fix/report.md`（自检95文件1497用例两轮/lint/build过）与R-gx-guanxing定向复验 `tmp/review-gx-guanxing/gx/report.md`（8文件42探针+独立DFS oracle通过，GX-R1-01关闭）。
- 连环传导：`damage.ts` 原始伤害 `DamageComplete` 后 `propagateChain`（Chibi gamerule）：横置者受非普通、未防止、>0 属性伤害后重置自己并按行动顺序把同来源/同属性/同点数/同来源牌伤害传给其他存活横置者；接收者先重置再 `damage(chain:true)` 不二次传播；`chain:true` 跳过 ConfirmDamage/Predamage/DamageCaused；死亡仍续传；防止仅作用该接收者自身，原始循环继续传其他横置者。
- UI：`table.ts` 横置/不屈角标、不屈牌看板、虚拟牌用子牌卡图/虚拟延时小图标；`names.ts` 虚拟牌名与重铸角标；`log.ts` 新日志；`style.css` 新样式。

## 五条口径

- **不屈 buqu**（周泰）：Dying 时按 need=1-hp-已有不屈牌数 从牌堆顶亮牌置入 `Player.buquCards`（Special/buqu 公开，不进手牌/装备/判定/顺手）；正常求桃后 `AskForPeachesDone`：hp>0 清全部；hp<=0 保留1-hp张并由周泰 `askForCardChosen(reason:'buqu')` 自选弃多余；hp<=0 且点数全不同 `askForChoice(['alive','dead'])` 选 alive 阻断死亡体力0/负仍存活（AI总alive）；重复点数直接正常死亡；死亡 bury 清不屈牌进弃牌堆并列入遗牌；伤害/失去体力都 enterDying；存活后卖血技能照常。
- **观星 guanxing**（诸葛亮）：PhaseStart(Start)可选；X=存活数≤5；任意数量任意顺序置顶/置底；应答校验不重不漏，null/缺省原顺序全部置顶；仅本人见牌面公开只数量。
- **断粮 duanliang**（徐晃）：出牌阶段黑桃/梅花基本或装备（手牌+装备区）→虚拟 supply_shortage；trickDistanceLimit 仅持有者对 supply_shortage +1（1→2，与奇才+1000叠加）；延时锦囊目标其他存活无同名可无懈；判定 `.|club` good=true，非梅花 skipPhase(Draw)；虚拟延时保留区/离区/无懈/拆顺/行殇/乐共存/帷幕黑锦囊禁限沿既有通道。
- **连环 lianhuan**（庞统）：梅花手牌→每张产出 iron_chain 使用候选与 recast:true 重铸候选；使用1–2名任意角色（含自己）各切换 chained，可被无懈逐目标抵消；重铸 `Room.recast` → CardsDiscarded(reason Recast,skill lianhuan)→drawCards(1)；属性伤害连锁见共享模板。
- **火计 huoji**（卧龙）：红色手牌→虚拟 fire_attack；目标须其他存活且有手牌；目标展示手牌（>1张 askForCards(reason:'huoji-reveal',forced)；1张直接）→Notify.CardsRevealed(reason:'huoji')公开→使用者 askForCards(reason:'huoji',同花色手牌,可null放弃)→弃牌成本→damage(1,Fire,from=用户,card=虚拟火攻)；无同花色不问不扣不伤；横置目标正常触发连环。

## 测试与证据（实施方自检与复验记录）

- `tmp/m2-batch8/gate-1.log`/`gate-2.log`：lint 0、build ✓、`pnpm test` **90 文件 / 1396 用例连跑两次通过**（旧1325+新71）。新增 `tests/m2-batch8-engine.test.ts`33、`m2-batch8-chain-huoji.test.ts`23、`m2-batch8-ui.test.ts`14、`m2-batch8-fullai.test.ts`1（内部50局全AI：50完成 errors[] maxTurns94；guanxing301、buquReveal87/buquAlive66、duanliang33、lianhuanUse55/recast16、huoji87/伤害33、chainReset54）。旧测试计数80→85、49→51、无白板期望更新。
- 真实 Chromium 5 组自然种子 `tmp/m2-batch8/evidence/README.md`：seed3 诸葛亮观星排序面板上移/下移/置顶/置底确认后摸到置顶牌；seed14 卧龙火计虚拟候选→目标展示♣Q→中文同花色提示弃♣2→火焰伤害4→3；seed1 庞统连环使用/重铸候选→横置对手座位角标；seed12 徐晃虚拟兵粮置入判定区→判♦Q非梅花跳过电脑摸牌；seed16 周泰0血亮♦2点「不屈成功」体力0存活看板显示不屈牌；五组全 ok=true、DOM=剪贴板=导出一致、console/page/http 空。
- 已接受边界：观星公开日志仅数量，仅本人面板可见；不屈按 Chibi wind.cpp 旧经典非 Hegemony PostHpReduced/分组；连环传导照 Chibi gamerule；其余军争牌未纳入；观星AI为确定性期望权重静态DP最优，同分只保留先生成分配、不做下游摸牌价值二级择优，不预测未知牌/后续无懈/改判，不阻断。DL-03断粮AI残余R1一般记录并由owner接受为简单AI身份边界、非阻断保留，不称完全关闭。独立审查最终结论：R-gx-guanxing GX定向复核通过，GX-01/GX-02/GX-03与GX-R1-01关闭，批次8-r2正式通过。

状态：**批次8-r2 经R-gx-guanxing GX定向复核通过，正式通过（已过审）**。R-final-b6b7复验已核销不屈BUQU主干、G2-01/G2-02/G2-03/W2、W1/DL-01、DL-02、HJ、LH-F1/F2/F3与T3；R-gx-guanxing GX定向复验（`tmp/review-gx-guanxing/gx/report.md`）关闭GX-01/GX-02/GX-03与GX-R1-01且无阻断/重要/一般残余，仅GX-R2-S1同分二级择优建议不阻断。**DL-03断粮AI残余R1一般记录并由owner接受为简单AI身份边界、非阻断保留，不称完全关闭/已修核销**。fixer `ctx_85ef1b40c843` 交付94文件1488用例两轮；GX-R1-01后续修复 `tmp/m2-gx-fix/report.md`（95文件1497用例两轮）；语义修复见主 spec 与批次8决策档。