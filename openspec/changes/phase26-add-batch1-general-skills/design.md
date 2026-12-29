# Design

## Context

需求来自 owner「全部补齐」，统一旧经典 Chibi 2011 口径（`docs/decisions/20261229-M2技能批次1-锁定被动与同步钩子.md`）。本批只做 14 条 S 级锁定被动/最小同步钩子；张飞咆哮（phase25）不重复。

## D1 反馈 / 天妒 / 猛进（拿牌/弃牌）

- fankui：监听 `Damaged`（target===owner），来源存在且有手牌或装备才进询问；`askForCardChosen` 可见=[来源装备区] + handCount=来源手牌数（不含判定区）；暗抽由 `room.rng` 从来源手牌随机；`obtainCard` 进本人手牌。SkillUsed 只对装备/明牌带 `card`，暗手牌只写 place='hand'，日志只写一张手牌。
- tiandu：监听 `FinishJudge`（target===judging.who===owner 且 `judging.card` 仍在 `Place.Judge`），可选发动后 `obtainCard` 获得最终判定牌（改判后拿 replacement，原牌已进弃牌堆）；`judge.ts` 收尾只弃仍在 Place.Judge 的牌，故不会误弃。
- mengjin：监听 `SlashMissed`（payload.from===owner、to 存活且 hand+equips>0，忽略 judgeZone）；可选发动 → `askForCardChosen`（visible 装备、handCount 手牌，不含判定区）→ `discardCards(target,[chosen],{Discard, skillName:'mengjin'})`。真闪/八卦/护驾等虚拟闪抵消后都走同一 SlashMissed。

## D2 禁止判据（经典时点，不做目标确认后取消）

- kongcheng：`isProhibited` target===owner && owner.hand.length===0 && (card 缺省或 Slash 类或 duel)。card 缺省用于 `Player.canSlash(target)`（借刀靶子/一般查询）；对 AOE 不误伤（AOE targetFilter 不会匹配 self）。
- qianxun：target===owner && card.objectName in {snatch, indulgence}。
- weimu：照 Chibi `thicket.cpp Weimu`：card.type===Trick && colorOf(card.suit)===Black && objectName!=='collateral'（黑色借刀例外）。虚拟/延时按 colorOf(card.suit) 聚合；黑色闪电不可自用（参照无 self 例外），红色闪电可；`usableCardsOf` 对 targetFixed 且 targetFilter([],player,player,card) 为真的自目标牌同样查 `isProhibited`，所以贾诩候选里不会出现黑色闪电（AI 不空放）。AOE targetFixed 的 onUse 过滤 `isProhibited` 目标：黑色南蛮只排除贾诩，不整张抛错。

## D3 奇才（锦囊距离同步钩子）

- `TriggerSkill.trickDistanceLimit?(self,card)` 同步钩子；`Room.correctTrickDistanceLimit` 累加所有技能；`snatch.targetFilter` 用 `1 + correctTrickDistanceLimit(self, card)`；奇才 `self===owner && card.type===Trick ? 1000 : 0`，只看锦囊，不影响杀/非锦囊；为后续兵粮寸断共用（累加正负修正）。

## D4 烈弓（复用 noJink，归因扩展）

- TargetChosen 同铁骑入口：owner===from、`owner.phase===Phase.Play`、isSlashKey、有目标。逐目标算 `handCount>=owner.hp || handCount<=owner.attackRange()`（攻击范围含武器与已有修正，不含马）；满足才可选询问；同意写 `UseExtras.noJink` 并写 `noJinkBy[target.seat]='liegong'`；`cards/basic.ts` 读 noJinkBy 归因发 `SkillUsed {skill, detail:{target,card,skipped:true}}`（缺省仍 tieqi）。日志：发动行含条件/目标手牌/体力/攻击范围；跳过求闪行中文；拒绝不发技能行（log.ts SkillDeclined 对 tieqi/liegong 均不成行）。AI 对明确友方不发动，其余发动。

## D5 狂骨（伤害后锁定回复）

- 监听 Damaged：from===owner、owner 存活、damage>0、`owner.distanceTo(target)<=1`（此刻 target 仍 alive，距离与体力无关；伤害大于 1 回等量）；先算可回复量 `max(0,min(damage,maxHp-hp))` 发 SkillUsed（含 recovered/hpBefore/hpAfter），再 `recover(owner, damage, 'kuanggu')`；满血 recovered=0 不发 HpRecovered。锁定不问，防止的伤害不走 Damaged。

## D6 英姿 / 闭月（阶段区分）

- `DrawNCardsStruct.drawPhase?: boolean`；`Room.drawCards(player,n,drawPhase=false)` 仅在 `gamerule.proceedPhase` Draw 阶段传 true；英姿监听 DrawNCards，要求 player===owner && drawPhase===true；可选确认后 `payload.n += 1`，最终摸 3。无中/遗计/闭月等技能摸牌不带标记，即使周瑜人在 Draw 阶段也不触发。闭月监听 PhaseStart，target===owner && owner.phase===Finish && alive，可选确认后 `drawCards(owner,1)`。AI 纯收益默认发动。

## D7 克己（闭包记本回合出杀，事件跳过弃牌）

- 闭包 `usedSlash` / `pendingSkip`；PhaseChanging→Play 重置（乐不思蜀跳过 Play 时 PhaseChanging 仍发生，标记清零 → 未用杀可克己）；PreCardUsed/CardResponded 且 from===owner && isSlashKey && owner.phase===Play 时 usedSlash=true（虚拟杀 objectName 仍 slash；回应/被迫在自己 Play 内也算已使用/打出）；PhaseChanging→Discard 且 !usedSlash 可选询问；同意发 SkillUsed 并 `pendingSkip=true` 返回 true；PhaseSkipping 同目标时返回 true 确认跳过（phase.ts 现有事件跳过机制），PhaseSkipped 行照常写。AI `askForSkillInvoke('keji')` 仅 `hand.length > player.handLimit()` 时 true，不需要弃牌时不空喊。

## D8 血裔（主公技 + 手牌上限同步钩子）

- `yuanshao.lordSkill='xueyi'`，`lord-skills.ts` 新工厂闭包：`handLimitBonus(self)` 仅 self===owner 且 owner 存活且有势力时 = `2 × 其他存活且 kingdom===owner.kingdom 的角色数`。`TriggerSkill.handLimitBonus`、`Room.correctHandLimit`、`Player.handLimit() = max(hp,0)+correctHandLimit`；`discardExcess` 用 `player.handLimit()`。仅主公经 `grantLordSkill` 获得；非主公/其他主公无；不直接加手牌。

## D9 数据、日志、AI、测试与证据

- skills.json 追加 13 条（共 20），generals.json 绑定 12 将一般 skills + 袁绍 lordSkill；未知 key 抛错/已有同名跳过等通用机制不变。
- log.ts 新增 fankui/tiandu/liegong/fankui/kuanggu/mengjin/yingzi/biyue/keji 中文行；被动 qicai/qianxun/kongcheng/weimu/xueyi 无主动行由候选/摘要体现；SkillDeclined 铁骑/烈弓不成行。names.ts 注释同步。
- 测试：`tests/m2-batch1-skills.test.ts` 19 例 + `tests/m2-batch1-ui.test.ts` 5 例；更新 general/standard-data/lord-skills/play-log/machao 对照等。全量 46 文件 950。
- 浏览器（`tmp/m2-batch1/`，独立 5188）：种子21 周瑜英姿横幅真实点确定→摸3/取消→摸2；种子1 黄忠烈弓真实点确定→条件行+跳过求闪+伤害3→2；种子68 AI 陆逊谦逊→人类手牌乐不思蜀不可选/点后无目标确定禁用。均截图+DOM/剪贴板/导出（英姿/烈弓）；其余条目由受控引擎覆盖，未逐一录浏览器。
