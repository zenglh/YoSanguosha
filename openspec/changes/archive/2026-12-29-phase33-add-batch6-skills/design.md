# Design（M2 批次6，旧经典 Chibi 2011，批次6-r2已正式通过）

实现：`src/engine/pindian.ts`、`src/engine/batch6-skills.ts`（`BATCH6_SKILL_FACTORIES`）、damage/card-use/room/player/AI/Web/log 等扩展；口径以 `tmp/m2-batch6/worker-done.md`、`docs/decisions/20261229-M2技能批次6-拼点伤害转移与进阶主动技.md` 与测试 `tests/m2-batch6-*.test.ts` 为准。状态（2026-12-29 批次7交付树）：批次6-r2已正式通过；**B1-F1/B2/B4-01/B4-02/D2/W 退回修复已落盘，等已核销并正式通过**（复验 `tmp/review-phase33/{b1,b2,b3,b4,web}/report.md`；修复实现 `tmp/m2-batch7/worker-report.md` 第4节、`tests/m2-batch7-batch6-fixes.test.ts`15例）。**B3三项一般AI与好施 `!room.finished` 守卫已修复，并由 R-final-b6b7 独立复验核销关闭**（`tmp/review-final-b6b7/b3/report.md`）；W forcedFallback 已按 R-final-b6b7 W 校准为 `fallbackCardValue` 具体牌值。仅无双求闪两张横幅标「第1/2张」等非阻断残留未做保留，见批6决策档。

## 1. 拼点模板 pindian

`pindian(room, from, to, reason)`：双方各选一张手牌亮出；`K=13`、`A=1` 按点数比大小，同点算发起者没赢；选牌走 `Room.askForCards(reason:'pindian', forced 目标)`，不经 CardAsked、不触发响应转化；两张拼点牌经桌面以 `MoveReason.Pindian` 进弃牌堆，不算使用/打出、不写用牌历史；公开 `Notify.Pindian`；发起者取消不算次数不弃牌。

## 2. 驱虎 / 烈刃 / 天义

- 荀彧 `quhu` 驱虎：出牌阶段限一次，目标须体力>荀彧且有手牌；赢后在目标攻击范围内选另一存活角色（不含目标自己、可含荀彧；1v1 只有荀彧则仍打自己，无合法则无事发生）受1点伤害；没赢（含平点）目标对荀彧造成1点伤害。
- 祝融 `lieren` 烈刃：`Event.Damage` 后目标存活且双方有手牌可拼点；赢后获得目标一张牌（手牌随机暗抽、装备区明选），没赢不得牌；致命伤害目标死亡不触发。
- 太史慈 `tianyi` 天义：出牌阶段限一次拼点；赢后本回合 `attackRangeFixed=1000`、`slashLimitExtra+1`、`targetLimitExtra(slash)+1`，与方天/连弩叠加；没赢以单回合 Use 禁限 `slash`（真实/虚拟杀不可用，响应打出仍可）；TurnEnd 清理；取消选牌不写次数。

## 3. 流离 / 天香

- 大乔 `liuli` 流离挂 `Event.TargetConfirming`；`card-use.ts` 新增 `redirectTarget` 就地替换 `use.to`，排除使用者/自己/已在 `use.to` 其他目标/空手且持【空城】的诸葛亮等对【杀】不合法的目标（普通空手男性仍可为【杀】目标）；新目标只需在大乔攻击范围；逐张模拟弃牌后重算范围再选成本，先弃后重定向，取消不扣牌；新目标完整重走 `cardEffect`（铁骑/烈弓/无双/防具按新目标）。
- 小乔 `tianxiang` 天香挂 `Event.DamageInflicted`；`DamageStruct` 增 `transferTo/transferReason`；`damage.ts` 检测后不扣小乔、不发 DamagePrevented/外层 DamageComplete，以原来源/牌/属性/点数递归新伤害，带 `transferredFrom=小乔` 与 `transferReason='tianxiang'`；重入跳过 ConfirmDamage/Predamage/DamageCaused 防重复增伤/武器二次触发；新目标存活且已损体力>0 时 DamageComplete 由天香摸 X，濒死救回按救回后体力、阵亡不摸；红桃成本按 `effectiveSuit`（红颜黑桃手牌可弃，装备不算）。 AI：有红桃且 `tianxiangPreferredTarget` 返回非 null 才发动——有敌方转敌方最低体力；无敌方时仅小乔 hp≤1 且存在非友方才转非友方最低体力，hp>1 不发动；绝不转已知友方。

## 4. 好施 / 缔盟 / 固政

- 鲁肃 `haoshi` 好施：`DrawNCards` 仅 `drawPhase=true` 时 n+2（共摸4）；`PhaseEnd(Draw)` 手牌>5 必须给其他存活中手牌最少者 floor(手牌数/2) 张，并列由鲁肃选；`askForCards(reason:'haoshi', forced=true, purpose:'give')`：W修复后 forced 不可取消（取消按钮禁用 `cancelEnabledFor`）；超时/界面提交经 `forcedFallback` 按留牌价值最优顺序自动选够（好施先给低值基本牌：低值基本10/20/30 → 低值可弃锦囊过河拆桥45/借刀46/决斗48/闪电·南蛮·万箭50/乐·兵粮55/普通锦囊60/顺手72 → 装备坐骑80/武器82/防具84 → 五谷84/桃园86/无中90/无懈95/桃100（R-final-b6b7 W校准后的 `fallbackCardValue` 当前实现为准）；拼点目标最大点数同点低价值先），不再取原手牌前n张（后续若校准 fallback 牌值仅影响具体排序，不改变本口径）；给牌暗牌隐私沿用 `CardsObtained`+`log.ts` 脱敏。AI 原手牌≤1必发动，≥2仅当最少者含友方才发动。
- 鲁肃 `dimeng` 缔盟：出牌阶段限一次，X=|二者手牌差|≤鲁肃手牌+装备区牌数；先选第一人，第二人按可行差值实时筛选；`askForDiscard` 恰好X张（手牌+装备区，X=0不弃），再一次 `moveCardsAtomic` 两条反向移动（`MoveReason.Swap`）原子交换二者全部手牌；日志只写张数与弃牌明细、不公开牌面；连营等按交换后状态判定（仅一方换后为0即对方原空手才触发）；取消任一步不扣。 AI `bestDimengPair`：只取正收益配对① rich=敌方且 poor=非敌方，或② rich=非友方且 poor=友方（rich 为未知非友方也计）；diff>0 且 diff≤鲁肃手牌+装备区可弃牌数；每条满足各贡献 diff×2（rich 为敌方且 poor 为友方时两条同时满足合计 diff×4），取收益最高、同收益差值更小者；无正收益不发动。
- 张昭＆张纮 `guzheng` 固政：`gamerule.discardExcess` 丢弃完成后把实际落弃牌堆的手牌登记 `Room.recordDiscardPhaseCards/peek/take`（仅弃牌阶段因上限弃置的手牌；装备区/其他阶段/其他原因不算）；`PhaseEnd(Discard)` 由其他角色二张触发，只处理此刻仍在弃牌堆的记录牌；`askForCardChosen` 选1张返还给弃牌者，其余自动获得；自己的弃牌阶段/拒绝/无存活可处理清记录不复活；`CardsObtained` 抑制重复由 `SkillUsed` invoke/return/gain 写日志；AI 友方返还最高价值；对敌方及未知非友方均按非友方只返还最低价值（DocsLive 建议同步实际代码 relation==='ally' 最高否则最低。**B3 固政 AI 已修并由 R-final-b6b7 独立核销关闭**：敌/未知仅1张不发动，友方N1可还最高价值，count>1正收益发动，专用 `guzhengCardValue` 使无中/无懈/桃/装备高于杀；敌/未知按非友方只还最低价值）。

## 5. 无双 / 离间 / 乱武

- 吕布 `wushuang` 无双锁定：结算在 `cards/basic.ts`（吕布的杀每目标连续两张闪；第一张后必问第二张；两张才 SlashMissed，只出一张消耗并命中；仁王盾/享乐先无效不问；铁骑/烈弓 noJink 整段跳过；八卦/倾国每次询问各自响应；青龙/贯石在两张抵消后的 SlashMissed 正常触发）与 `cards/tricks.ts`（吕布决斗对手每轮连续两张杀；吕布自己响应只需一张；真实与离间虚拟决斗共用）。`SkillUsed wushuang` mode slash/slash-result/duel；逐张 CardResponded/CardDeclined 日志。
- 貂蝉 `lijian` 离间：`Card` 新增 `nonCancelable`；虚拟【决斗】colorless(NoSuit)/无子牌/`viewAsSkill='lijian'`/`nonCancelable=true`；duel `isCancelable` 为假不经无懈；被决斗者可为其他男性：普通空手男性仍可被选（不能出杀会受伤）；仅无手牌且持【空城】的空手诸葛亮被 `isProhibited` 排除；使用者不限手牌（空手也可）；无色非黑不受帷幕；完整 `room.useCard(from=男性user,to=男性target,reason:Play)`，参与者含吕布触发无双；取消任一步不扣不写次数。
- 贾诩 `luanwu` 乱武：限定技每局一次：闭包 `used` 保证整局/跨回合不复位，并 `addHistory('luanwu')` 记使用；`canInvoke` 同时检查 `!used && !hasUsed('luanwu')`，两者共同参与判断；先 `askForSkillInvoke` 确认，取消/未确认前不置 used 不写 history 不消耗；按当前回合行动序从贾诩下家起；最近按 `distanceTo`（含马术/坐骑），合法=最近且 `actor.canSlash(target,undefined,false)`；候选含真实杀+`useCandidatesFor('slash')`；`UseCardRequest.allowedTargets` 白名单强校验；真实 `room.useCard(reason:ResponseUse, forcedBy:'luanwu')` 不计出牌历史；无最近合法/无可用杀/放弃直接 `loseHp(actor,1)`；已死跳过、杀人/被杀/贾诩阵亡继续、完杀照常限制求桃；`SkillUsed luanwu` invoke/nearest/no-target/no-card/decline 与 `CardUsed forcedBy=luanwu` 日志。

## 6. 数据/UI/证据

- 数据（批6交付时点快照，历史；现行批次7为80条/7主+73一般/49绑/仅徐晃周泰不设/7主，见主 spec 与总览）：`skills.json` 71 条（5 主公技+66 一般 key），`generals.json` 45 将绑定一般 skills（引用 67 次，mashu 复用），6 将不设（张郃/徐晃/曹仁/庞统/周泰/蔡文姬），5 将设 lordSkill 不变。
- UI：拼点/流离/天香/好施/离间/固政等中文选牌横幅与驱虎/天义/流离/天香/好施/缔盟/离间/乱武中文选人横幅；W修复后 forced 选牌不提示可取消且取消按钮禁用（`cancelEnabledFor` title 当前询问不可取消强制选择），HumanAgent 超时与 main 提交经 `forcedFallback` 按留牌价值最优顺序自动选够（好施先低值基本牌：低值基本10/20/30 → 低值可弃锦囊过河拆桥45/借刀46/决斗48/闪电·南蛮·万箭50/乐·兵粮55/普通锦囊60/顺手72 → 装备坐骑80/武器82/防具84 → 五谷84/桃园86/无中90/无懈95/桃100（R-final-b6b7 W校准后的 `fallbackCardValue` 当前实现为准）；拼点目标最大点数同点低价值先），不再取候选前 min 张；普通可选超时仍 null；详见主 `ui/table-feedback`「批6中文横幅、选牌选人提示与强制选牌托管」。
- 证据：真实 Chromium 5 组自然种子（`tmp/m2-batch6/evidence/README.md`）：seed1 荀彧驱虎拼点、seed12 鲁肃好施强制给半、seed8 小乔天香转移、seed24 贾诩乱武限定技、seed37 大乔国色可见角标与真实子牌高亮；均 ok=true、DOM=剪贴板=导出一致、console/page/http 空。**覆盖计数**：5 组中批6新技能人类主路径仅覆盖 4 条（驱虎、好施、天香、乱武）；seed37 只证批次4国色 UX。其余 **7 条**批6技能（祝融烈刃、太史慈天义、大乔流离、鲁肃缔盟、张昭＆张纮固政、吕布无双、貂蝉离间）未单独上真实浏览器，由 `tests/m2-batch6-{pindian(14),transfer(13),flow(16),wushuang(15),active(12),ui(6),fullai(1 含60局全AI)}.test.ts` 等受控测试与全AI覆盖；无双双闪场景未在浏览器跑，如实声明；其余未上浏览器项不伪造。

状态：**批次6-r2 已正式通过（已过审）**；上述原交付与自检记录仅作历史。B1-F1/B2/B4-01/B4-02/D2/W 修复均已核销；**B3三项一般AI与好施finished守卫已修复并由 R-final-b6b7 独立复验核销关闭**；仅无双求闪横幅第1/2张等非阻断残留未做保留，见批6决策档与 `tmp/review-final-b6b7/b3/report.md`。批4最后修复见 phase32 已正式通过；批7由 phase34 记录（批次7已正式通过，复验退回项经R-final-b6b7最终复审核销）；批8由 phase35 记录（批次8-r2经R-gx-guanxing GX定向复核正式通过；DL-03断粮AI残余R1一般由owner接受为简单AI身份边界、非阻断保留，不称完全关闭）。