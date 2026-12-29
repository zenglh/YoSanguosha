# Design

## 红颜有效花色层
`Room.effectiveSuit(card, controller?)`: 原花色非黑桃直接返回；黑桃时若 controller（判定者/使用者）或 cardOwner（小乔手牌/装备/判定区）有 `hongyan` → Heart，否则 Spade。`effectiveColor`=colorOf(effectiveSuit)。不改 Card/WrappedCard；牌给他人后 cardOwner 改变恢复黑桃。`ExpPattern.match(card, suitOverride?)` 供 `Player.matchingCards`（传本人有效花色）、`judgeGood(judging, room?)`（传 judging.who）与判定通知；`Player.isRed` 用有效色；仁王盾按 `effectiveColor(payload.card, payload.from)`（小乔黑桃杀视为红）。`judgeGood` 纯函数无 room 保持原行为；所有 engine judgeGood 调用已传 room。JudgeFinished 仅有效花色与原不同时附 `effectiveSuit`，log.ts describeJudge 用有效花色展示（如 ♠5→♥5、黑色闪电♠5→未命中），main.ts 浮层同。天妒/鬼才/鬼道/铁骑/乐/闪电/八卦读取终牌/判定者有效花色，互不破坏；小乔拥有黑桃装备/判定区同为有效红。限制：仅引擎规则/判定日志层有效花色，不逐个改写所有手牌牌面渲染（手牌仍显示实体牌原花色）。

## 行殇
Death 事件在 `alive=false`、GameOverJudge 后、BuryVictim 前，逐存活玩家含死者触发；曹丕存活且 death.who≠owner 且死者三区有牌 → 可选 ask。effect 快照手牌/装备/判定区，notify SkillUsed `{target,handCount,equips,judgeZone}`（不写手牌牌名），逐张 `obtainCard(room,caopi,card,{GetCard, skillName:'xingshang'})`；既有 CardsObtained 对第三方隐藏来源手牌，获得者/原主可见。无牌不询问；拒绝不取得；曹丕自己死不触发。日志行含死者、手牌张数、公开装备/判定牌；随后 bury 时死者已空，Died.thrownCards 为空。

## 枭姬
CardsMoveOneTime 在容器已更新后触发：`move.from===owner && owner.alive`，`move.fromPlaces` 中 Place.Equip 的个数=失去装备张数（拆/顺/替换/弃置/被其他技能移走）。逐张询问 `xiaoji {index,total}`，同意 notify+drawCards(2)；一次合并事件失去2件则2次独立询问/2n。失去手牌/判定区不触发；死亡清算时 alive=false 不触发；摸牌来自牌堆不自触发。替换装备一次原子移动旧装备离区+新手牌进区只计1。

## 连营（旧经典 Chibi，不做度势）
CardsMoveOneTime：owner 存活、move.from===owner、容器更新后 owner.hand.length===0 且 fromPlaces 含 Place.Hand → 可询问一次（即使一次移出多张最后手牌）。同意 notify SkillUsed + drawCards(1)；摸牌事件来源牌堆不触发，防重入；失去最后装备（无 Hand 来源）不触发；获得牌不触发；使用/打出/弃置/给/被拆暗抽最后手牌均走同一路径。同时持有 qianxun：锁定谦逊禁止成为顺手/乐目标，因此实战被顺不可能，被过河拆桥暗抽/给牌/使用/打出覆盖并在测试记录真实交互边界。

## 复验修复（批次1）
1. `Event.SlashProceeding` payload CardEffectStruct{from,to,card,extras}，basic.ts 在 SlashEffected（仁王盾等）/nullified/to死亡判定后、求闪前触发，target=使用者；slashEffect 与 effect 共享 extras（`effect.extras ??= {}`）。liegong 改监听 SlashProceeding，逐目标现算 target.hand.length/owner.hp/attackRange，同意写同一 extras.noJink/noJinkBy；铁骑仍 TargetChosen 不动。
2. collateral.targetFilter 第一目标分支（selected 空）黑借刀（room.effectiveColor(card,self)===Black）且 candidate.hasSkill('weimu') → false；第二目标分支不排；Weimu.isProhibited 仍对 collateral 例外供第二目标。
3. areaAttack isAvailable：存在存活其他角色且非 isProhibited → 才可用；1v1 对贾诩黑南蛮/黑万箭不入候选，AiAgent 不选；贾诩自用黑 AOE 其他目标未被禁仍可用；红 AOE 正常；三人局只结算第三人。
4. Room.askForUseCard：候选仅查存在；目标固定不得带额外目标；非固定按 answer.targets 顺序用 canSelectTarget(room,player,card,selected,target) 完整校验收敛（与 useCard 同谓词），不再用候选贪心 targets 白名单。Web 既有 legalTargetsFor 已用 canSelectTarget 提供全部合法座位，toggleTarget 收 full target 列表。
5. 一般项：fankui cost 带公开 `{source}`，AI source relation ally → false；Weimu 对 god_salvation/amazing_grace 例外按 Chibi GlobalEffect 全场含贾诩（onUse/assert 一致）；card-use 仅对延时锦囊（indulgence/lightning/supply_shortage）在 onUse 前校验目标/自目标禁止，避免移入判定区后抛错残留，其他牌保持 onUse 后校验与牌池收尾语义。
