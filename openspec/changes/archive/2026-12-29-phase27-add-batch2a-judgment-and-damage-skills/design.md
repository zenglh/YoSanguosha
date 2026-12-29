# Design

## Context
旧经典 Chibi 2011 口径（决策档 `docs/decisions/20261229-M2技能批次2a-判定改判与受伤触发.md`）。10 条均以既有 Event/闭包工厂实现，不新增核心询问种类；AI 仅扩展简单档决策。

## D1 改判：鬼才/鬼道
- 共用 `retrialSkill(name, owner, blackOnly)`：监听 `AskForRetrial`；`triggerable` 仅 target===owner（judge 按行动序逐存活玩家触发）、judging.card 仍在 Place.Judge、候选非空。候选：鬼才 `owner.hand` 任意手牌；鬼道 `owner.hand + owner.equips.values()` 中 `colorOf(suit)===Black`（实体黑桃/梅花手牌或装备）。空手/无黑牌不询问。
- `cost` 调 `askForSkillInvoke(owner,name,{who,reason,pattern,good,currentCard,candidates})`；AI 只在当前结果对己方不利且存在能翻转为有利的候选时同意（`relation(owner, who)` enemy 希望失败、否则成功；用 `expPatternOf(pattern).match(card)===good` 计算）。
- `effect` 调 `askForCard`（candidates 预筛；context kind `retrial` + judgePattern/judgeGood）→ `room.retrial(chosen, owner, judging)` → notify SkillUsed `{previous, card, reason, who}`。AI askForCard retrial 分支按 desired 结果筛选、取最低 cardValue 的牌（鬼道装备区牌加机会成本，同能翻转优先手牌）；无候选返回 null。改判携带 reason/related，AI 用 desiredJudgeGood 按雷击/铁骑/默认语义判断 desired judgeGood，避免张角把命中改没、司马懿把雷击改命中自己或把友方杀目标改必中。人类 request.ts 给出「【鬼才/鬼道】：请选择一张手牌/黑色手牌或装备牌替换 X 的判定牌（确定打出 / 取消不发动）」；取消/超时不改判。改判牌可来自装备区（moveCardsAtomic 离装备区进判定区）；鬼才旧牌进弃牌堆；鬼道旧牌经 obtainCard 归张角入手牌（先于新牌进判定暂存，判自己的八卦阵红桃闪判定后该牌可立即作为手牌闪响应）；最终牌 `judgeGood` 现算供天妒/裸衣/洛神/雷击等；鬼才+鬼道同场按行动序各一次可连续改判。日志 SkillUsed 行写原牌→新牌/原因/判定者，JudgeFinished 行显示最终结论。

## D2 受伤触发：奸雄/刚烈/遗计/节命

- 时序A（旧经典 Chibi gamerule.cpp:311-317，2026-12-29 复验改；D7 来源侧口径经 phase30 x2 复验后于同日统一更正）：damage.ts 扣血后先检查 hp<=0 进入濒死/死亡；之后 `Event.Damage`（有来源）即使目标阵亡也发，`Event.Damaged` 仅对存活/被桃救回目标发；已死亡不触发受伤后技能。遗计/节命不能在致命伤害中先摸牌自救；被桃救回后才发动。狂骨在 `Event.DamageDone`（扣血前目标存活）按当时距离记标记，来源存活时在来源侧 `Event.Damage` 按实际点数回复（目标阵亡也回复）。原句「存活后才触发 Damage/Damaged」对 Damage 已过时，已废弃；原 D7「Damaged 先于濒死」已废弃。
- jianxiong：`Damaged` 后伤害牌仍在处理区（实体卡 Place.Table；无来源但有伤害牌仍可取得；虚拟牌取仍在 Place.Table 的全部子牌，部分离区则不可得；无牌/无来源如闪电不触发）；可选 `askForSkillInvoke` → notify SkillUsed `{cards}` → 逐张 `obtainCard` 进曹操手牌（发生在 useCard 送弃牌堆前）。
- ganglie：`Damaged` 有存活来源才触发；可选 → `judge({who:owner,pattern:'.|heart',good:false,reason:'ganglie'})`；`judgeGood` 真=不为红桃生效。来源手牌≥2 → `askForChoice(source,{skill:'ganglie',choices:['discard','damage']})`（文案 choiceLabel 中文；AI 简单档选 discard）；discard → `askForDiscard(count2)`+`discardCards(skillName ganglie)`；damage/手牌<2(forced-damage，不问二选一) → `damage({from:owner,to:source,damage:1,Normal})`。无来源不询问不伤害。日志 SkillUsed mode + CardsDiscarded/DamageTaken。
- yiji（旧经典）：`Damaged` 后按 `damage.damage` 逐点 `askForSkillInvoke(owner,'yiji',{point,total})`；每点同意 notify invoke → `drawCards(owner,2)` → 对两张牌分别 `askForPlayerChosen(owner, 存活角色, 'yiji')`（任意存活含自己；可同一人，null/放弃视为自留）→ 非自己则 notify give → `obtainCard(room,to,card,{Give,skillName:'yiji'})`。日志 invoke 行含第 i/N 点；give 行只写「将一张牌交给 X/留给自己」，牌名由既有 CardsObtained 脱敏规则决定（接收者/原主可见、第三方只见一张手牌）。AI 优先选自己（不资敌）。
- jieming：同上逐点可选；每点同意 `askForPlayerChosen(owner,存活角色,'jieming')`；X=min(target.maxHp,5)，补数=X-hand.length，≤0 不 notify 不摸（不产生无效行）；>0 notify SkillUsed `{target,count,handBefore,handAfter}` 后 `drawCards(target,count)`。AI 仅自己或明确友方有缺口才发动，目标优先缺口最大（自己优先）。多点可不同目标。

## D3 裸衣 / 洛神 / 集智 / 雷击
- luoyi：闭包 active；`DrawNCards` drawPhase=true && player===owner 时在 effect 内可选询问（不经 cost）→ notify SkillUsed phase draw → active=true、payload.n=max(0,n-1)；`DamageCaused` source===owner && active && alive && !chain && !transferredFrom && card 为 Slash 类或 duel → damage +=1 并 notify SkillUsed `{card,target,before,after}`（在扣血前，DamageTaken 显示2）；`TurnStart/TurnEnd` target===owner 重置 active。AI 仅手中有 Slash 类或 duel 时发动。
- luoshen：监听 PhaseStart(Start) 与 FinishJudge。PhaseStart：无牌（deck+discard 空）不询问；可选初始询问，同意 notify invoke，循环：judge({who:owner,pattern:'.|black',good:true,reason:'luoshen'})；FinishJudge 分支当 reason==='luoshen' && who===owner && card 仍在 Place.Judge 且黑色 → notify gain 并 `obtainCard` 立即获得（早于 judge 收尾弃牌）；judge 返回后 `judgeGood` 若黑继续（牌堆空则停；再问「是否继续发动【洛神】？」），红则停止。日志 describeJudge reason luoshen 黑/红；gain 行；拒绝继续走默认放弃行。AI 默认 true；有改判时拿最终牌。
- jizhi：监听 `CardUsed`（结算前；触发早于 Notify.CardUsed 与逐目标结算，多目标每张一次）from===owner && card.type===Trick && key 不在延时集合 {indulgence,lightning,supply_shortage 预备}；可选 askForSkillInvoke → notify + drawCards(owner,1)。虚拟非延时锦囊 objectName 仍 trick 类型即触发（旧经典口径含转化）；装备/延时/基本/他人使用不触发。AI 默认 true。
- leiji：监听 `CardResponded`（respondCard 内，牌已到桌面、弃置前、SlashMissed/结算前；真闪与八卦阵等虚拟闪 card.objectName==='jink' 均触发）target===owner && from===owner && jink；可选 askForSkillInvoke data.targets=存活角色；`askForPlayerChosen(owner,targets,'leiji')`（任意存活含自己；AI 优先敌方血最少，避开明确友方/无则放弃）→ notify SkillUsed target → judge({who:chosen,pattern:'.|spade',good:true,reason:'leiji'}) → judgeGood 真且 selected 存活 → `damage({from:owner,to:chosen,damage:2,Thunder})`（无伤害牌，不触发奸雄得牌；可濒死/死亡，原杀流程在 respondCard 返回后照常继续）。describeJudge leiji 命中/未命中；DamageTaken 2 雷伤中文行。

## D4 数据/UI/日志/测试/证据
- skills.json 共30条；20 将设 skills（+5 lordSkill）；仅实装项绑定，张角一般 skills [leiji,guidao] 与 lordSkill huangtian 并存，曹操非主公也有 jianxiong 无 hujia。names.ts choiceLabel ganglie；request.ts retrial 选牌横幅、ganglie 选项提示、洛神继续提示；log.ts describeJudge 三 reason + skillUsed 十技能 + 既有行保持。AI askForSkillInvoke/askForCard/askForChoice/askForPlayerChosen 扩展，随机只用 room.rng（yiji/leiji 等默认确定选择）。
- 测试：`tests/m2-batch2a-skills.test.ts` 10 组真实引擎（改判×2+双改判顺序、奸雄实体/拒绝/无牌、刚烈弃牌/红桃/手牌不足/无来源、裸衣少摸/杀决斗增伤/回合清/拒绝/AI、遗计单点分牌/2点多次/拒绝/AI、洛神黑黑红/中途停/空堆、集智非延时/延时/拒绝、节命上限5/多点不同目标/满手/AI、雷击真闪黑桃命中/非黑桃/八卦虚拟闪/拒绝/AI），`tests/m2-batch2a-ui.test.ts` 5 例（中文名、摘要多技能/主公技、改判/刚烈/洛神横幅、10技能日志纯函数、判定结论文案）。既有数据/lord/machao/m2-batch1 测试按新事实更新（20将绑定/30条/ summaries）。全量48文件965用例。
- 浏览器（`tmp/m2-batch2a/evidence/`）：种子49 许褚 裸衣 点确定→少摸1/技能行，取消→摸2；种子57 甄姬 洛神 点确定两次→判定浮层黑色洛神生效获得、立刻日志获得、【乐不思蜀】♠6黑→♥6红停，最终16行 DOM=剪贴板=导出。其余8条（含改判实际点选）由受控引擎+纯函数横幅/日志测试覆盖，未逐一录浏览器。
