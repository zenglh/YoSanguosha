# Spec Delta

## Purpose

本 change 交付 M2 批次7（旧经典 Chibi 2011）：共享翻面/额外回合、失去技能与主动行动扩展模板，及庞统 niepan 涅槃、曹丕 fangzhu 放逐、曹仁 jushou 据守、蔡文姬 beige 悲歌/duanchang 断肠、刘禅 fangquan 放权、张郃 qiaobian 巧变 7 条一般技能（主公技激将主动支/黄天主动/颂威/若愚见 `skills/lord`）。数据：`skills.json` 80 条=7主公技+73一般 key，49将绑定一般skills（引用74次）、仅徐晃/周泰不设、7将lordSkill。状态：**批次7已正式通过（已过审）**：复验退回项（3项重要+G1-01/G1-02/G1-04/G1-05等一般项）经R-final-b6b7最终复审核销关闭，G1-03成本时点保留项目决策B（刻意偏离Chibi，不称全逐字对齐）。实施方自检 lint/build 过、86文件1325例连跑2次过、真实浏览器4组自然种子见 `tmp/m2-batch7/evidence/README.md`；复验见 `tmp/review-phase34/`、`tmp/review-final-b6b7/`。同时同步批次6复验插入修复后的主 spec 文本（天义禁杀候选过滤、天香0伤/AI成本/日志、乱武finished即停/日志、固政AI未知非友方按非友方低值）；批次6-r2已正式通过，B3三项一般AI与好施finished后续经R-final-b6b7独立核销关闭，仅无双横幅1/2等非阻断残留保留。规则文本与主 spec 逐字一致。

## MODIFIED Requirements

### Requirement: 武将技能数据绑定、注册与授予

GeneralEntry SHALL 有可选 `skills?: readonly string[]`（已实装一般技能 key，沿用参照仓库 key），只列已实现并绑定项，不写空数组或未实现 key；`lordSkill` 可选、仅 7 人（曹操/曹丕/刘备/刘禅/孙权/袁绍/张角），仅主公身份由 `grantLordSkill` 授予，可与一般 `skills` 并存。`skills.json` 每条 SHALL 有中文名与官方经典描述。一般技能由 `general-skills.ts` / `batch6-skills.ts` / `batch7-skills.ts` / `batch8-skills.ts` 的 FACTORIES / BATCH6 / BATCH7 / BATCH8 工厂增量注册，每个技能按持有者闭包创建、仅本人生效；`grantGeneralSkills` 不看身份、人类与 AI 相同、已有同名不重复、未知 key 抛错。新增技能 SHALL 同时提供实现/注册、`skills.json` 文案、`generals.json` 绑定与测试。

#### Scenario: 当前数据与授予
- **WHEN** 读取 `skills.json` / `generals.json` 或选中任一武将
- **THEN** 共85条skills（7主公技 hujia/songwei/jijiang/ruoyu/jiuyuan/xueyi/huangtian + 78一般key；generals一般技能引用79次含mashu复用）、51将全部绑定一般skills、0将不设（无白板）、7个lordSkill（魏曹操/曹丕，蜀刘备/刘禅，吴孙权，群张角/袁绍，仅主公授予）；各将按数组全列已装技能授予；未设 skills 且非主公技关系的武将无任何已实装技能，摘要如实标白板；未知 key 抛错不静默

### Requirement: 批7翻面与额外回合模板

批次7 SHALL 提供翻面与额外回合共享机制：`Player.faceDown` 与 `Room.turnOver(player, reason?)` 切换正/背面并发 `Notify.TurnedOver{player,faceDown,reason?}`；`runTurn` 回合开始若为背面，先翻回正面并跳过整个回合（仍发 TurnStart/TurnEnd 供回合级清理），回合外技能/事件照常；`Room.queueExtraTurn(player)` 入 `extraTurns` 队列，当前回合完成 TurnEnd 与 flushGameOver 收尾后由 `runExtraTurns()` 依次执行，支持额外回合内再次入队嵌套、死者跳过、`room.finished` 时清空不执行，额外回合的 TurnStart/TurnEnd 带 `extra:true` 与「额外回合」日志/字幕标识。

#### Scenario: 翻面跳过整回合与额外回合收尾
- **WHEN** 角色被翻至背面、以其为当前角色推进回合；或放权/技能令其他角色获得额外回合
- **THEN** 背面角色回合开始先 `turnOver` 翻回正面并跳过整个回合（仍发 TurnStart/TurnEnd，回合外响应/技能不受影响）；TurnedOver 通知含 faceDown/reason 供看板显示背面；额外回合在当前回合完全收尾后依次执行，可嵌套，已死目标跳过，GameOver finished 时不执行；日志/字幕标「额外回合（第N回合）」有开始与结束行。

### Requirement: 批7失去技能与主动行动扩展模板

批次7 SHALL 提供：`Player.removeAllSkills()` 清空角色当前全部技能（一般/主公/觉醒所得等）并返回被移除项；`Room.trigger` 在派发每个监听前复查 `entry.owner.skills.includes(skill)`，被断肠清空后同一事件的后续监听不再触发；失去技能不回补直到游戏结束，装备牌技能与房间规则不属角色技能保留。`TriggerSkill.grantedActive?(room,actor)` 允许他人技能的主动行动聚合：`Room.activeSkillsOf(actor)` 除本人 active 外收集其他玩家技能的 grantedActive，`invokeActiveSkill` 经 `activeSpecOf` 定位并二次校验（黄天用）。限定/觉醒每局标记用闭包 limited/used（并与 history 并用处见乱武），取消确认前不置位。

#### Scenario: 断肠清技能与黄天主动入口
- **WHEN** 杀死蔡文姬者被断肠；或群势力角色出牌阶段持有张角主公授予的主动黄天入口
- **THEN** 击杀者所有角色技能立即清空（含主公技/觉醒技/一般技），其触发监听在后续同一事件被复查跳过，转化/主动/AI 不再可用，装备区技能保留；无杀手不触发；黄天入口由 `grantedActive` 出现在群角色出牌阶段，不写进其永久 skills 列表，取消不扣牌不记次。

### Requirement: 批7涅槃（niepan）

庞统 `niepan` 涅槃 SHALL 为限定技每局一次：处于濒死状态求桃前（Dying）可选发动，弃置手牌、装备区、判定区所有牌，将武将牌翻回正面并解除横置（`chained=false`，发 `Notify.Chained` reason=`niepan` 日志「涅槃重置武将牌，解除横置」）；摸三张牌并回复体力至 3 点（主公体力上限>3 也只回到 3）；拒绝则照常进入求桃；发动后本局标记已用不再询问。**仅普通伤害或无来源失去体力（damage undefined 或 nature Normal）致濒死时清链**；火/雷属性伤害濒死（含连环 chain:true 重入）保留横置到原始 `DamageComplete` 后按连环规则正常传导与重置，不提前清链。

#### Scenario: 涅槃限定一次与三区清算
- **WHEN** 庞统（含主公庞统）进入濒死且涅槃未用，选择发动或拒绝；发动时带翻面/多牌/判定区牌
- **THEN** 发动弃置手牌+装备区+判定区全部牌，武将牌翻回正面并解除横置 chained=false（发 Chained reason=niepan 中文日志）；普通伤害/无来源失去体力致濒死会清链，火/雷属性伤害濒死保留横置到 DamageComplete 后正常传导重置（庞统火伤涅槃对照：涅槃后3血、其他横置同伴受1火并重置，无 niepan 清链通知）；摸3张，体力回复至3（主公不回到体力上限）；每局仅一次、已用不再询问；拒绝后正常求桃；已死/无牌等边界不崩溃，日志中文。

### Requirement: 批7放逐（fangzhu）与据守（jushou）

曹丕 `fangzhu` 放逐 SHALL 在每次受到伤害后可选令一名除自己外的存活角色摸 X 张牌（X=受伤后现算的已损体力）然后将该角色武将牌翻面；每次伤害事件一次，不按点数拆分。曹仁 `jushou` 据守 SHALL 在结束阶段开始时可选摸三张牌，然后将自己的武将牌翻面（实现于到 Finish 的 PhaseChanging，先于结束阶段内容，不跳过 Finish）。

#### Scenario: 放逐摸翻与据守摸三翻面
- **WHEN** 曹丕受到1点/多点伤害选择放逐目标；曹仁到达结束阶段选择据守或拒绝
- **THEN** 放逐每次受伤只询问一次，目标摸 X=曹丕当前已损体力（封顶/0按摸牌规则）后翻面（正→背或背→正由 turnOver 切换）；已死来源等边界不误；据守确认后先摸3张再将曹仁翻面（正→背），下回合开始翻回正面并跳过整回合；拒绝不摸不翻；TurnedOver/日志中文标识。

### Requirement: 批7悲歌（beige）

蔡文姬 `beige` 悲歌 SHALL 在一名角色受到【杀】造成的伤害后（`Event.Damaged`，伤害牌为杀类、受伤者仍存活）可选弃一张牌（手牌或装备区，可取消）令该受伤角色判定，按最终有效花色（`effectiveSuit`，含红颜与改判后结果）：♥该角色回复1点体力；♦该角色摸两张牌；♣伤害来源弃置 min(2, 其手牌+装备区牌数) 张牌；♠伤害来源将其武将牌翻面。伤害来源无/已死亡则来源相关分支跳过；`Event.Damaged` 仅在伤害点数>0时触发。

#### Scenario: 悲歌四花色与来源缺失
- **WHEN** 角色受到【杀】伤害后蔡文姬发动悲歌弃手牌/装备并判定出红桃/方块/梅花/黑桃；或伤害来源为空/已死/伤害牌非杀
- **THEN** 红桃受伤者回复1；方块受伤者摸2；梅花来源弃2张（不足全弃，手牌与装备区均可）；黑桃来源翻面；按最终有效花色判断（红颜/改判生效）；来源无/已死不报错且跳过来源分支；非杀伤害、受伤者已死不触发；成本可取消，不耗则不判。

### Requirement: 批7断肠（duanchang）

蔡文姬 `duanchang` 断肠 SHALL 为锁定技（经典单将口径，非双将改版）：蔡文姬死亡时若存在击杀者，令该击杀者失去当前所有技能直到游戏结束（`killer.removeAllSkills()`，清空其一般/主公/觉醒所得等全部角色技能；装备牌技能与房间规则保留）；无击杀者不触发，不因击杀者已死而不处理清空；失去不可恢复。**G4 修复：断肠在 victim 的 Death 第一轮即生效，priority 10 高于杀手行殇默认 priority 3，不再依赖外层 target/座位顺序；WeakSet 保证同一 Death 只清一次**。

#### Scenario: 断肠清空击杀者技能
- **WHEN** 蔡文姬被具有一般技能/主公技/已觉醒技能的击杀者杀死，或被无来源失去体力方式死亡
- **THEN** 有击杀者则其 skills 在 victim Death 第一轮立即清空（priority10 高于杀手行殇默认3），不再受外层 target/座位顺序影响；曹丕行殇等旁观者正常，同一 Death 只清一次（WeakSet）；之后不能触发/主动发动/转化/AI 不再选用任何被移除角色技能（装备技能保留）；清空持续整局不回补；无击杀者/被桃救回不触发；同事件后续监听由 trigger 复查跳过；经典单将口径不取 OL/双将改版。

### Requirement: 批7放权（fangquan）

刘禅 `fangquan` 放权 SHALL 在其出牌阶段开始前（到 Play 的 PhaseChanging）可选跳过自己的出牌阶段；若如此，本回合结束阶段若其手牌≥1，可再弃一张手牌并选择一名其他存活角色，令其在此回合完全结束后进行一个额外回合（`queueExtraTurn`）；若放弃跳过或结束时不弃牌/无手牌则不产生额外回合；每回合一次，额外回合可嵌套排队，局面已结束不执行。

#### Scenario: 放权跳Play与结束弃牌给额外回合
- **WHEN** 刘禅出牌阶段前选择/拒绝放权；确认跳过后回合结束时有/无手牌，选择/取消弃牌与目标
- **THEN** 确认后跳过整个出牌阶段（日志「发动【放权】，跳过出牌阶段」，无人类进入出牌阶段行）；拒绝则正常出牌；结束阶段若曾跳过且手牌≥1，可选弃恰好1张手牌令其他存活角色在当回合收尾后获得额外回合，日志「弃置手牌…令 X 进行一个额外回合」与额外回合开始/结束字幕；取消弃牌不产生额外回合；无手牌不可放；被放权者死亡跳过；无法/CardUsed 等中文无英文 key。

### Requirement: 批7巧变（qiaobian）

张郃 `qiaobian` 巧变 SHALL 允许其在自身判定/摸牌/出牌/弃牌阶段（不含开始/结束）各弃一张手牌跳过该阶段：跳过摸牌阶段时可从至多两名有手牌的其他角色各随机暗抽一张手牌；跳过出牌阶段时可将场上一名角色判定区或装备区的一张牌移动到另一名合法角色处（装备仅对应空槽；延时锦囊目标不得已有同名且 `isProhibited(owner,target,moved)` 须为假，排除谦逊/帷幕等禁止指定该牌的角色）；跳判定/弃牌无额外效果。真实移动发 EquipChanged/DelayedTrickMoved。**成本时点采用项目原子取消口径（G1-03，刻意偏离 Chibi 的先用后判）**：先完成阶段确认、成本牌与来源/目标牌/落点全部选择，之后才支付弃置成本并进入跳过；任一提前取消/超时或无合法落点均不扣手牌、不写历史、不跳过阶段。此成本时序不照搬 Chibi，巧变不宣称与 Chibi 全逐字对齐。

#### Scenario: 巧变逐阶段跳过与移牌
- **WHEN** 张郃在各阶段选择巧变并弃手牌；跳摸牌选1–2名有手牌其他角色；跳出牌选判定区/装备区牌与落点；或取消/无合法落点
- **THEN** 仅判定/摸牌/出牌/弃牌四阶段可各发动并各弃1手牌真实离区，跳过日志中文；跳摸牌随机暗抽至多2名其他角色各1张且不泄暗牌；跳出牌真实移动牌到另一合法角色：装备只进对应空槽（不替换已有装备），延时锦囊目标判定区不含同名且 `isProhibited(owner,target,moved)` 为假（排除谦逊/帷幕等被禁止指定的目标）；无合法落点不扣牌不跳过；取消不耗；每阶段独立机会，开始/结束阶段不可用。**项目决策（G1-03，B 方案）**：Chibi 2011 `QiaobianCard::use` 首行 `throwCard(this)` 先支付成本，再询问来源/牌/落点，后续失败不退款不恢复阶段；本项目有意采用更宽容的玩家体验与 UI 原子性：全部选择完成后才 `pay(card)`，提前取消来源/牌/落点/成本或超时、无合法落点一律不扣成本不跳过阶段（C1–C3 断言锁定此口径）。这是对 Chibi 逐字实现的明确刻意偏离，仅在规则本体沿用旧经典，不声称成本时序逐字对齐。
