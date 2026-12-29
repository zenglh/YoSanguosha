# Spec Delta

## Purpose

本 change 交付 M2 批次8（旧经典 Chibi 2011）最后五条：周泰 buqu 不屈、诸葛亮 guanxing 观星、徐晃 duanliang 断粮、庞统 lianhuan 连环、卧龙 huoji 火计；并新增不屈特殊区/观星排序/虚拟军争牌（兵粮寸铁索火攻）与属性伤害连环传导模板。数据：`skills.json` 85=7主公技+78一般 key，51/51 将绑定一般skills（引用79次）、0白板、7 lordSkill；`cards.json` 仍108未改，仅 virtual-cards.json 元数据。状态：**批次8-r2经R-gx-guanxing GX定向复核通过，正式通过（已过审）**：GX-01/GX-02/GX-03与GX-R1-01关闭，无阻断/重要/一般残余（仅GX-R2-S1同分二级择优建议不阻断）。R-final-b6b7已核销不屈BUQU主干、G2-01/G2-02/G2-03/W2、W1/DL-01、DL-02、HJ、LH-F1/F2/F3与T3；DL-03断粮AI残余R1一般记录并由owner接受为简单AI身份边界、非阻断保留，不称完全关闭/已修核销。证据：实施方自检 lint/build 过、90文件1396例连跑两次过、真实浏览器5组自然种子见 `tmp/m2-batch8/evidence/README.md`；GX修复方 `tmp/m2-gx-fix/report.md`；R-gx-guanxing定向复验 `tmp/review-gx-guanxing/gx/report.md`（8文件42探针+独立DFS oracle）。规则文本与主 spec 逐字一致。

## MODIFIED Requirements

### Requirement: 武将技能数据绑定、注册与授予

GeneralEntry SHALL 有可选 `skills?: readonly string[]`（已实装一般技能 key，沿用参照仓库 key），只列已实现并绑定项，不写空数组或未实现 key；`lordSkill` 可选、仅 7 人（曹操/曹丕/刘备/刘禅/孙权/袁绍/张角），仅主公身份由 `grantLordSkill` 授予，可与一般 `skills` 并存。`skills.json` 每条 SHALL 有中文名与官方经典描述。一般技能由 `general-skills.ts` / `batch6-skills.ts` / `batch7-skills.ts` / `batch8-skills.ts` 的 FACTORIES / BATCH6 / BATCH7 / BATCH8 工厂增量注册，每个技能按持有者闭包创建、仅本人生效；`grantGeneralSkills` 不看身份、人类与 AI 相同、已有同名不重复、未知 key 抛错。新增技能 SHALL 同时提供实现/注册、`skills.json` 文案、`generals.json` 绑定与测试。

#### Scenario: 当前数据与授予
- **WHEN** 读取 `skills.json` / `generals.json` 或选中任一武将
- **THEN** 共85条skills（7主公技 hujia/songwei/jijiang/ruoyu/jiuyuan/xueyi/huangtian + 78一般key；generals一般技能引用79次含mashu复用）、51将全部绑定一般skills、0将不设（无白板）、7个lordSkill（魏曹操/曹丕，蜀刘备/刘禅，吴孙权，群张角/袁绍，仅主公授予）；各将按数组全列已装技能授予；未设 skills 且非主公技关系的武将无任何已实装技能，摘要如实标白板；未知 key 抛错不静默

### Requirement: 批8不屈（buqu）

周泰 `buqu` 不屈 SHALL 为锁定技特殊区机制：进入濒死（Dying）时按 `need=1-hp-已有不屈牌数` 从牌堆顶亮牌置入 `Player.buquCards`（公开特殊区，不参与手牌/装备/判定/顺手）；随后照常求桃，`AskForPeachesDone` 时若体力>0清全部、若 hp<=0保留 `1-hp` 张并由周泰 `askForCardChosen(reason:'buqu')` 自选弃多余；hp<=0 且所有不屈牌点数全不同时可 `askForChoice(['alive','dead'])` 选 alive 阻断死亡、体力0或负仍存活；重复点数或实际亮出不足 need（shortfall）则正常死亡并清不屈牌；被断肠移除 buqu 后 hp<=0 立即死亡清牌，`recover` 对失去 buqu 的残留不屈牌防御性清理；死亡 `bury` 清牌入弃牌堆并列入遗牌（标「不屈牌」）；伤害/失去体力均 `enterDying`，存活后卖血照常。

#### Scenario: 不屈亮牌、全异存活与重复死亡
- **WHEN** 周泰体力降至0或负、受到伤害或失去体力进入濒死，亮出1张或多张不屈牌；点数全不同或出现重复；被桃救回至体力>0/仍<=0；最终阵亡
- **THEN** 每扣1点按 `1-hp-已有不屈牌数` 从牌堆顶亮牌进 Special/buqu 区（公开、不可被顺手等）；照常求桃，`AskForPeachesDone` 后 hp>0 清空全部，hp<=0 保留 1-hp 张且周泰自选弃多余牌；点数全不同可自选 alive（AI总选存活）体力0/负仍存活并触发反馈等卖血；重复点数直接正常死亡；死亡清算把不屈牌送弃牌堆并列入遗牌；牌堆+弃牌堆耗尽/不足未亮够 need 时短路不进 alive 选择，正常死亡并清不屈牌；被断肠清除 buqu 后 hp≤0 立即死亡清算清牌，若先回正血则 recover 防御性清除残留不屈牌并记 stale 日志；死亡遗牌标「不屈牌」不标特殊区；无异常循环、日志中文。

### Requirement: 批8观星（guanxing）

诸葛亮 `guanxing` 观星 SHALL 在准备阶段开始（PhaseStart Start）可选发动：从牌堆顶取 X=存活角色数（最多5）张，观看后通过 `GuanxingAnswer(top,bottom)` 把任意数量、任意顺序的牌置于牌堆顶与牌堆底；`Agent.askForGuanxing?` 可选、`Room.askForGuanxing` 校验 top+bottom 与所取牌不重不漏，null/缺省/取消保持原顺序全部置顶；`Room.arrangeDrawPile` 完成重排。仅诸葛亮本人可见具体牌面/顺序，`Notify.GuanxingAsked` 只送本人，公开 `SkillUsed`/日志只写 viewed/top/bottom 数量不计具体牌名。

#### Scenario: 观星取X、任意排序与隐私
- **WHEN** 诸葛亮准备阶段发动观星观看牌堆顶X张（X=存活数≤5），或拒绝/取消；人类经Web中文面板或AI排序
- **THEN** 提示仅本人可见牌面；Web `#gxPanel` 提供上移/下移/置顶/置底/确定/取消原样置顶；按 top/bottom 顺序重排后摸牌先取top再正常牌堆序，bottom留底；应答不重不漏校验；取消/缺省原顺序全部置顶；公开日志只报观看/置顶/置底张数不泄牌名；AI（GX-R1-01修复后）：仅牌堆或弃牌堆有牌才发动（两堆空不询问不卡死）；`arrangeGuanxing` step1 不再逐张贪心，而是对自己判定区每个延时锦囊 × 本次观看牌用位掩码 DP 求全局最优一一分配：评分 `judgeScores[t][i]=(safe?weight:0)-guanxingCardValue(card)`（闪电权重30、乐/兵粮6；安全判据按 `Room.effectiveSuit` 有效花色：闪电避开♠且点数2–9、乐需红桃、兵粮需梅花），状态为已用牌位置集合取同 mask 最高总分，同分保留先生成分配；仅前 `min(m,n)` 个可被命中位参与，按 `judgeZone` 逆序（`resolveJudgeZone` 后进先出真实结算序）输出 top，牌不足安全降级不重复不伪造、不硬塞；被分配给判定的牌不再进入摸牌候选，`supplyFailed` 按兵粮实际分得牌有效花色判；余牌按 `GUANXING_DRAW_KEEP_MIN=5` 价值门槛至多2张置于 m 后供自己摸，低值牌（闪电0等）置底换未知牌；下家干扰放在 m+自己预期摸牌之后；1v1 示例看[闪电♠A,闪♥3]+未观看牌→top仅♥闪、bottom闪电、真实牌堆[闪,未观看牌,闪电]抽2不摸闪电。受控 R7 闪电+乐（旧贪心-7→全局17）、R8 两全（23→29）、兵粮+闪电共用唯一安全牌（-6→18，双向入区次序）、两延时多安全牌择优、三延时牌少降级及随机受控矩阵600场景（DP 600/600达到全局最大判定分；旧贪心34场景严格次优、50场景同分不同分配）已测。自然全AI 36局（5人24局/1v1 12局）全部终局，观星306次、自有延时77次全部为独立oracle最优（严格regret0），无严格次优；其中1次（seed4377多延时）DP与旧贪心同分19但分配不同、两者均最优，不改变判定结果或消耗集合（严格次优0例、1例同分不同分配）；自有闪电判定48次全安全0自伤。DP对同分全局最优只保留先生成分配，不做下游摸牌价值二级择优。R-gx-guanxing GX定向复验8文件42探针+独立DFS oracle通过，GX-R1-01关闭，无阻断/重要/一般残余（仅同分二级择优建议不阻断）。策略是确定性期望权重静态最优，不预测未知牌/后续无懈/改判，不保证其下完美；不死锁、无英文key。

### Requirement: 批8断粮（duanliang）

徐晃 `duanliang` 断粮 SHALL 允许出牌阶段将黑桃/梅花的基本牌或装备牌（手牌或装备区）当虚拟【兵粮寸断】`supply_shortage` 使用；`trickDistanceLimit` 仅持有者对 supply_shortage +1（距离上限由1视为2；与奇才+1000叠加）；虚拟兵粮为延时锦囊：目标须其他存活、同判区无同名、可被无懈，经 `placeInJudgeZone` 虚拟延时保留区放置；判定为 `.|club` good=true：**梅花不生效不跳过摸牌；非梅花（红桃/方块/黑桃）生效并 `skipPhase(Draw)`**；判定日志 SHALL 用中文写结论（梅花→不生效/不跳过摸牌；非梅花→生效/跳过摸牌），不显示内部表达式或英文花色 key；离区/无懈/拆顺/行殇/与乐不思蜀共存沿用既有通道；属黑色锦囊，受帷幕等既有禁限约束。

#### Scenario: 断粮转化、距离+1与梅花判定
- **WHEN** 徐晃以黑桃/梅花基本或装备牌转化兵粮寸断，攻击范围内距离2/3目标，目标判定区已有同名或有黑色锦囊禁限，判定梅花或非梅花，被无懈/拆顺/行殇等
- **THEN** 仅黑桃/梅花基本/装备牌可转化（含装备区源真实离区）；仅对 supply_shortage 距离上限+1（普通锦囊照旧，奇才叠加）；目标其他存活无同名合法且可被无懈；虚拟牌进虚拟延时保留区，真判梅花不生效不跳摸、非梅花（红桃/方块/黑桃）生效跳过目标摸牌阶段；判定日志中文无 `club`/表达式/英文色（包括红颜改判按最终有效花色显示结论）；被无懈/拆顺/行殇/死亡等离区统一释放、与乐共存正常；贾诩帷幕等黑色锦囊禁止目标不可选；行殇取得虚拟兵粮时先从死者判定区摘除虚拟本体映射DiscardPile再释放实体子牌，实体唯一在手、reserve0、Died遗牌不误报；AI 不对友方使用，枚举全部合法目标评分（敌+6优先，单合法友方但另有未知真反贼按全部目标选，只有友方不用）。

### Requirement: 批8连环（lianhuan）与铁索传导

庞统 `lianhuan` 连环 SHALL 把梅花手牌当【铁索连环】`iron_chain` 使用或重铸：使用目标为1–2名任意角色（含自己），各切换横置/重置 `chained`，可被无懈逐目标抵消；每张梅花手牌同时提供使用候选与 `recast:true` 重铸候选；重铸弃子牌后摸1张，不算使用/打出、不发 CardUsed/CardResponded、不记用牌历史。属性伤害 fire/thunder 的原始伤害 `DamageComplete` 后 SHALL 按 Chibi `propagateChain`：横置者受非普通、未防止、>0 属性伤害后重置自己并按行动顺序把同来源/同属性/同点数/同来源牌伤害传给其他存活横置者；接收者先重置再以 `chain:true` 结算且不再二次传播，`chain:true` 跳过重复确认；死亡仍续传；`room.finished` 时入口/每轮/递归立即停止；防止仅作用接收者自身；Notify.Chained/日志中文。

#### Scenario: 连环横置、重铸与属性连锁
- **WHEN** 庞统用梅花手牌当铁索连环选1–2名角色或重铸；铁索被无懈逐目标抵消；已横置角色受火焰/雷电属性伤害、普通伤害、0伤或被防止；横置角色死亡等
- **THEN** 使用逐目标切换横置/重置且可逐目标无懈；重铸弃梅花子牌摸1，无 CardUsed/Responded、不记用牌次数，仍可继续出牌；仅非普通、未防止、>0 的 fire/thunder 触发传导：原受伤者先重置，按行动顺序向其他存活横置者传同来源/同属性/同点数/同来源牌伤害；接收者先重置再结算 chain:true 且不再二次传播、不重复增伤/武器；死亡仍续传给其余横置者，但终局 `room.finished` 时入口/每轮/递归一律立即停止，后续横置者 HP/chained/伤害与 Chained 通知不变；普通伤害/防止/0伤不传；`iron_chain` targetFilter/targetsFeasible 排除已选重复目标，`useCard({to:[A,A]})` 拒绝且不 toggle 两次；AI `recastMemory` 按 `room.turnCount` 记忆本回合已重铸实体子牌，同 id 不再选、下一回合恢复；Notify.Chained、横置角标与日志中文；无无限递归。

### Requirement: 批8火计（huoji）

卧龙诸葛亮 `huoji` 火计 SHALL 将红色手牌当虚拟【火攻】`fire_attack` 使用：目标须为其他存活且有手牌的角色；结算时目标展示一张手牌（手牌>1时以 `askForCards(reason:'huoji-reveal',forced)` 选一张展示，1张直接展示），发 `Notify.CardsRevealed(reason:'huoji')` 公开；若使用者手中有与展示牌同花色的手牌（比较目标展示实体牌 `revealed.suit` 与使用者真实手牌 `card.suit`；红颜不改写火攻、不动全局 effectiveSuit），可 `askForCards(reason:'huoji',同花色手牌,可放弃null)`，弃一张同花色手牌（`cardsDiscarded skillName huoji`）并对目标造成1点火焰伤害（来源=使用者、伤害牌=虚拟火攻）；无同花色不询问，放弃或不弃牌不造成伤害；横置目标正常触发连环。

#### Scenario: 火计展示、弃同花色与火焰伤害
- **WHEN** 卧龙用红色手牌当火攻选有其他存活有手牌目标；目标手牌1张/多张；使用者无同花色/有同花色并弃置或放弃
- **THEN** 红色手牌（仅手牌，装备区红牌不可）生成虚拟火攻；目标展示手牌公开；使用者仅有同花色手牌才询问，可取消放弃；弃同花色手牌后目标受1点火焰伤害来源为使用者、触发横置连环；无同花色不问不弃不伤；目标须其他存活且有手牌；AI（HJ修复后）：`bestCardAnswer` 对火攻枚举全部合法目标分别评分（敌>未知，友方否决）；同花色成本只弃低值基本（杀/闪/其它基本），桃仅目标 hp≤1 收尾例外，只剩桃/无中/装备返回 null 引擎放弃；`scoreCandidate(fire_attack)` 按剩余可付同花牌估命中率/最低成本/敌方或未知价值；展示目标 `huoji-reveal` 用低暴露顺序（桃/无中/无懈/装备最后，如 [♥无中,♥杀,♥闪,♦桃] 展示♥杀）；日志提示实体花色；小乔红颜强制展示♠8时卧龙仅♥不询问无伤、有♠只匹配♠；日志中文无英文key。

### Requirement: 批8虚拟军争牌元数据与牌堆边界

批次8 SHALL 保持标准 `src/data/cards.json` 的 108 张实体牌堆不变；仅新增 `src/data/virtual-cards.json` 三条元数据（`supply_shortage` 兵粮寸断、`iron_chain` 铁索连环、`fire_attack` 火攻），实际仅供中文名/元数据查表（`web/names.ts` 导入 objectName/name）；三张虚拟牌的牌型规则由 `src/engine/cards/tricks.ts` 的 CardDef 硬编码实现并注册，JSON 不参与建牌堆、不驱动引擎规则；由断粮/连环/火计按旧经典生成虚拟牌，SHALL NOT 进入初始牌堆或计为实体牌；军争其余牌未纳入。

#### Scenario: 虚拟军争牌不入108实体牌堆
- **WHEN** 读取 `src/data/cards.json`、`virtual-cards.json` 或开始一局建牌堆
- **THEN** `cards.json` 仍严格108张、内容未改；`virtual-cards.json` 仅兵粮寸断/铁索连环/火攻三条元数据且只供中文名/元数据查表（不驱动引擎规则，规则在 `engine/cards/tricks.ts` CardDef）；初始牌堆无这三张实体牌，只能由断粮/连环/火计虚拟生成；UI 虚拟牌展示子牌卡图/虚拟延时图标/横置不屈角标；其余军争牌未做。
