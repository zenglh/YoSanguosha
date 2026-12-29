# Design（M2 批次7，旧经典 Chibi 2011，正式通过/已过审）

实现：`src/engine/batch7-skills.ts`（`BATCH7_SKILL_FACTORIES`，注册进 general-skills FACTORIES）、`lord-skills.ts`、`player.ts`、`room.ts`、`phase.ts`、`trigger`、AI/Web/log 等；口径见 `tmp/m2-batch7/worker-report.md`、`docs/decisions/20261229-M2技能批次7-主公技翻面额外回合与觉醒限定.md` 与 `tests/m2-batch7-*.test.ts`。状态：**批次7已正式通过（已过审）**；复验退回项（3项重要+G1-01/G1-02/G1-04/G1-05等一般项）由fixer `ctx_85ef1b40c843` 交付修复，并经R-final-b6b7最终复审核销关闭；G1-03成本时点保留为项目决策B（刻意偏离Chibi，不称全逐字对齐），见下。复验证据 `tmp/review-phase34/`、`tmp/review-final-b6b7/`。

## 数据（批次7交付时点；现行批次8-r2为85条/51将全绑定/0白板/7主，见总览）

`skills.json` 80 条 = 7 主公技（hujia/songwei/jijiang/ruoyu/jiuyuan/xueyi/huangtian）+ 73 一般 key；`generals.json` 49 将设一般 skills（引用74次，mashu复用）、2 将不设（徐晃、周泰）、7 将设 lordSkill。部分实装仍在：庞统仅涅槃缺连环、诸葛亮仅空城缺观星、卧龙仅八阵+看破缺火计（批8范围，后续已交付，见phase35与总览）。

## 共享模板

- **翻面**：`Player.faceDown=false`；`Room.turnOver(player,reason?)` 切换并发 `Notify.TurnedOver{player,faceDown,reason?}`；`runTurn` 回合开始若背面 → `turnOver(player,'turn-skip')` 翻回正面并跳过整个回合（仍发 TurnStart/TurnEnd 供回合级清理），回合外技能/事件照常。
- **额外回合**：`Room.queueExtraTurn(player)` + `extraTurns` 队列；`runTurn` 收尾（含 TurnEnd 与 flushGameOver）后 `runExtraTurns()` 依次执行，支持额外回合内再次入队嵌套、死者跳过、`finished` 时清空不跑；TurnStart/TurnEnd 带 `extra:true` 日志「额外回合」标识/字幕。
- **失去技能**：`Player.removeAllSkills()` 清空 skills 返回被移除项；`Room.trigger` 派发前复查 `entry.owner.skills.includes(skill)`，断肠后同一事件后续监听不再触发；装备牌技能/房间规则保留。
- **主动行动扩展**：`TriggerSkill.grantedActive?(room,actor)`，`Room.activeSkillsOf` 除本人 active 外聚合其他玩家 grantedActive，`invokeActiveSkill` 经 `activeSpecOf` 定位（黄天）。

## 主公技（lord-skills.ts）

- **激将**：响应支保留并按提供者行动顺序；新增 `active` 零张牌虚拟【杀】（`viewAsSkill='jijiang'`），合法性 `jijiangLegalTargets` 按次数/禁限/距离/禁止；`askLiegeProvide` 按行动顺序问真实杀/武圣/龙胆/丈八，有人提供则其实体子牌组成外层虚拟杀以持有者为使用者 `useCard`；无人提供记 `jijiang-failed`、不扣牌不计次，本出牌阶段不再显示按钮。导出 `jijiangCanProvide/jijiangLegalTargets` 供 AI 评分。
- **黄天**：删除 PhaseStart 自动询问；`grantedActive` 给其他存活群势力角色出牌阶段任意时点限一次交实体手牌【闪】/【闪电】给张角，`addHistory('huangtian')`，取消不扣牌不记次。
- **颂威 songwei**：FinishJudge 最终 `effectiveSuit` 黑桃/梅花，由其他魏势力判定者选择令曹丕摸1；红颜/改判按最终牌；曹丕须主公存活；AI 对友方主公发动敌方不实行。
- **若愚 ruoyu**：Start 强制觉醒：hp≤所有其他存活（并列也算）→ maxHp+1、recover1、永久 `createLordSkill('jijiang', owner)`，闭包每局一次。

## 一般技能（batch7-skills.ts）

- **涅槃 niepan**（庞统限定）：Dying 求桃前可选；弃手牌+装备+判定区、背翻正、摸3、回复至3（主公也只到3）；闭包 limited 每局一次；拒绝照常求桃。
- **放逐 fangzhu**：Damaged 后每次受伤一次可选令其他存活摸 X=受伤后现算已损体力，然后翻面。
- **据守 jushou**：PhaseChanging→Finish 可选摸3后 turnOver，不跳过 Finish。
- **悲歌 beige**：Damaged 且伤害牌为杀类、目标存活；弃手牌/装备一张（可取消）令受伤者判定；最终 effectiveSuit：♥回复1、♦摸2、♣来源弃 min(2,手牌+装备)、♠来源翻面；来源无/死跳过。
- **断肠 duanchang**（锁定，经典单将）：Death 且 who=蔡文姬且 killer 存在 → `killer.removeAllSkills()`（不判 killer 存活）；无来源死不触发。
- **放权 fangquan**：PhaseChanging→Play 可选跳过；Finish 若曾跳过且手牌≥1：选一张手牌→选其他存活→弃牌（skillName fangquan）→`queueExtraTurn`。
- **巧变 qiaobian**：PhaseChanging Judge/Draw/Play/Discard 逐阶段；跳判定/弃牌无额外效果；跳摸牌 askForPlayersChosen 1–2 名有手牌其他角色各 rng.pick 一张；跳出牌选来源→判定/装备一张→目标（装备仅对应空槽；延时目标判定区无同名且 `isProhibited(owner,target,moved)` 为假）；真实 moveCardsAtomic+EquipChanged/DelayedTrickMoved。**成本时点 G1-03 项目明确决策 B（刻意偏离 Chibi 逐字实现）**：`batch7-skills.ts` 的 `pickCost` 只选牌、`pay(card)` 才真正弃置；Draw 直到选完来源；Play 直到来源、牌、落点全部选完才 `pay(card)`；任一提前取消/超时或无合法落点 `return false` 不扣成本、不写历史、不触发 `SkillUsed`/`PhaseSkipped`，正常继续本阶段（跳判定取消成本则正常判定；跳摸取消则不抽牌正常摸2；跳出牌取消/无落点正常进入出牌）。Chibi 2011 `QiaobianCard::use` 先 `throwCard(this)` 支付，再检查来源/选牌/落点，后续失败不退款且已进入跳过；本项目有意不照搬该时序，以更宽容的玩家体验与 UI 原子性（取消即完全不发动、不扣任何成本）为准，属明确决策的项目偏离，巧变仅在规则本体沿用旧经典，**不宣称与 Chibi 全逐字对齐**；C1–C3 测试按本口径锁定，已由R-final-b6b7最终复审核销确认。

## 批次6复验插入修复（同一交付树）

B1-F1 tianyi 失败禁杀后 `useCandidatesFor` 对虚拟杀检查 Use 禁限过滤，借刀/青龙候选不抛错；B2 天香 damage>0 守卫、AI `tianxiangCostRank` 成本分级、无牌来源日志措辞；B4-01 乱武每步 `if(room.finished) break`、允许有杀者放弃失1体力既定；B4-02/D2 `UseCardDeclined` 仅 purpose blade 发青龙行、乱武专属 decline 行且 CardUsed 去「被迫」；W `cancelEnabledFor(forced)` 取消禁用、`forcedFallback` 按留牌价值最优顺序自动选。批7交付时未做残留中的B3三项一般AI（固政敌 N1/价值表/缔盟成本复用 activeCostValue）与好施 `!room.finished` 守卫，后续已修复并由R-final-b6b7独立核销关闭；仅无双求闪横幅第1/2张等非阻断残留仍未做保留，详见批6决策档。

## G1 复验口径（`tmp/review-phase34/g1/report.md`；复验退回项已经R-final-b6b7最终复审核销关闭）

- 状态：**批次7已正式通过（已过审）**：3项重要与G1-01/G1-02/G1-04/G1-05等一般项由fixer `ctx_85ef1b40c843` 交付修复并经R-final-b6b7最终复审核销关闭；G1-03成本时点保留项目决策B（刻意偏离Chibi，不称全逐字对齐）。
- **G1-03（一般，已定口径 B）**：保留当前「全部来源/牌/落点选完才 `pay`，提前取消不扣成本不跳过阶段、无合法落点不扣不跳」的原子取消为项目明确决策，不照 Chibi 先 throwCard 不退款。该时序是对 Chibi 逐字实现的刻意偏离（玩家宽容/UI 原子性），规则本体仍旧经典；不得再声称巧变全逐字对齐。
- **G1-01（重要，已修复并经R-final-b6b7核销关闭）**：历史复验发现旧快照 AI `askForSkillInvoke(qiaobian)` 门槛过宽——空判定区仍跳白弃牌、1v1跳摸牌净负收益、友方目标可被抽、无低成本牌仍烧高价值牌。已按净收益评估前置修复：判定仅己方判定区存在值得规避的真实延时锦囊；摸牌需至少2名非友方可抽的正收益目标、友方不计正收益，1v1默认不跳；成本仅接受可承受的低价值基本牌（不烧受保护高价值牌），无合适低成本牌则放弃；跳过弃牌阶段仍须弃后仍超手牌上限。
- **G1-02（重要，已修复并经R-final-b6b7核销关闭）**：历史复验发现旧快照 AI 可能把敌方判定区延时锦囊移给自己/友方（自伤资敌）。已按「移走此牌对谁有利」决定发动与落点：敌方装备可移给自己/友方空槽；友方判定区延时锦囊可移敌方；自己判定区延时锦囊可移敌方；敌方判定区延时锦囊不得作为正收益落给自己/友方；source/target/cardChosen 共享已选牌性质。
- **G1-04（一般，已修复并经R-final-b6b7核销关闭）**：历史复验发现旧快照巧变移动实体【闪电】第二条 `DelayedTrickMoved` 日志误标「闪电传递」。已让负载带明确原因/施动技能（如 `cause:'qiaobian'`；自然传递另标），`log.ts` 按原因而非牌名选尾注；单目标摸牌改「随机抽取」，多目标才用「各」；并经R-final-b6b7核销。
- G1-05（建议，已落实并核销）：空判定区 AI 白弃、1v1 摸牌负收益、友方目标、敌方判定区自伤、虚拟国色延时移位、闪电日志、成本时序口径已收敛为回归测试，并经R-final-b6b7最终复审核销关闭。

## 测试与证据（实施方自检与复验记录）

- `tmp/m2-batch7/gate-1.log`/`gate-2.log`：`pnpm lint`、`pnpm test` **86 文件 / 1325 用例**连跑2次全过、`pnpm build` 两次 exit0；新增 90 例：`m2-batch7-lord`21、`m2-batch7-flip`25、`m2-batch7-flow`18、`m2-batch7-ui`10、`m2-batch7-fullai`1（136 局全AI：全 finished、errors=[]、无英文 key，11 技能真实触发：jijiang总67/主动成功34、huangtian交牌6、songwei75、ruoyu6、niepan16、fangzhu23、jushou170、beige135、duanchang19、fangquan20、qiaobian303、额外回合10、TurnedOver443）、`m2-batch7-batch6-fixes`15。
- 真实 Chromium 4 组自然种子 `tmp/m2-batch7/evidence/README.md`：seed199 黄天主动交【闪】♦10给张角、seed5 曹仁据守摸三翻面+下回合翻回跳过整回合、seed12 刘禅放权跳Play+结束弃1手牌+电脑额外回合开始/结束、seed9 张郃巧变跳判定+跳摸牌随机抽牌；均 ok=true、DOM=剪贴板=导出一致、console/page/http 空。
- 未单独上真实浏览器 7 条：激将主动支、颂威、若愚、涅槃、放逐、悲歌、断肠，由 `m2-batch7-*` 受控真实引擎/AI 测试与136局全AI覆盖；forced取消钮真实DOM点击未截图（纯函数/接线测试）；其余未上浏览器项不伪造。

状态：**批次7已正式通过（已过审；复验退回项经R-final-b6b7最终复审核销关闭）**。以上为实施方自检/交付记录；独立审查结论见 `tmp/review-phase34/` 与 `tmp/review-final-b6b7/`。批8五条已由后续phase35交付（徐晃断粮、庞统连环、卧龙火计依赖虚拟军争牌，周泰不屈、诸葛亮观星均已实装），批次8-r2经R-gx-guanxing GX定向复核正式通过，见phase35与总览。