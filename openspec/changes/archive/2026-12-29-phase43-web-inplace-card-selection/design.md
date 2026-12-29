# Design

## 决策来源与边界

- Owner item 83 明选入口：「先点技能钮进入该技能模式：按钮按下态，原位高亮合法手牌/装备，点击选择或取消，再点/Esc退出；丈八保留点武器进入同一模式。歧义最少，贴近上游，推荐」。
- 只改 Web 状态/呈现与必要文案。**引擎（`src/engine/**`）、Agent 协议（`src/engine/agent.ts`）、AI（`src/ai/**`）、牌表/将表/技能数据、随机流零改动**。所有提交引用当前请求 `candidates` 里的真实对象：虚拟转化候选只作为 `play.card` 派生值与横幅预览；成本/弃牌交回真实 `Card`。
- phase41：独立日志栏 `aside.log#logPanel`、`.chooser` 指针短闩 `PointerLatch`、`SessionGate`、手牌花色角标 `cardFaceMark`、选将悬停不碰。phase42：`grace.ts`、`#graceZone`、延迟统一发放批呈现不碰；`present/clearPendingUi` 仍保留 `grace`，只清本 change 的 `viewAs/discard/play`。

## 上游只读参考与不照搬处

只读参照 `D:/GitRepository/QSanguosha`（未改/未构建）：
- `src/core/skill.h:83-105` `ViewAsSkill::viewFilter(selected,to_select)` / `viewAs(cards)`；`src/core/skill.cpp:223-322` `OneCardViewAsSkill` 单选/`FilterSkill`。
- `src/client/dashboard.cpp:1202-1425` `Dashboard::startPending/onCardItemClicked/updatePending`：技能钮进入/退出模式、按钮按下态；不合法手牌 `setFrozen(true)` 灰化；装备区 `mark(true)/setMarkable` 原位标记而不是克隆；点击已选取消；`viewAs(cards)` 只产出一枚待定虚拟牌预览。
- `src/client/roomscene.cpp:2222-2237` `callViewAsSkill/cancelViewAsSkill`、`:2490-2515` 响应窗口高亮技能钮并进入 pending。
- 不照搬：
  1. 上游 Qt QGraphics 皮肤/边框动画/像素布局 → 本项用 CSS 三态/焦点。
  2. 上游默认 `EnableIntellectualSelection` 自动预选唯一合法牌 → 本项不自动替玩家选第一张/不自动提交；只在玩家点满匹配计划后把引擎候选作为预览，仍需确认（右键/确定）。唯一合法**目标**预选是 R4 丈八已有体验，保留且仅预选目标，不自动出牌。
  3. 上游丈八是普通 ViewAsSkill 由技能钮发起 → owner 明选保留「点自己底栏丈八武器进入同一模式」，同时纳入统一 `viewAs` 状态与 `card-plans` 计划层，不再有独立 `weaponMode` 克隆路径。
  4. 上游响应 `@@skill` 自动进入 pending / 智能预选 → 本项保留引擎现有 `askForSkillInvoke → discard(viewAs)` 询问次数与「确认发动→选源」顺序，仅将选源改为原位高亮+单牌即交；不改询问次数。
  5. 规则版本差异：上游强袭只允许武器牌作成本且 Chibi 手牌武器口径另核；我方 phase31 明确手牌武器与装备区武器均为候选 → 保留。上游贯石斧 ViewAs 排除武器自身且要求额外牌；我方 `discardableCards()` 为手牌+全部装备且含武器自身 → 保留。上游 Blade（势备篇）/Halberd（旧分支）效果不同 → 我方按官方身份局自写并已有测试，交互只借「原位用牌」。
  6. 上游 `askForChoice/askForDiscard` 文案 key 全量数据化（B3 触发句重写）不在本批。

## 纯状态层 `src/web/card-plans.ts`

```
ViewAsPlan { candidate: CardCandidate; skill: string; sourceIds: readonly number[]; recast: boolean }
ViewAsPickState { skill; pickedIds: readonly number[]; intent?: 'use'|'recast' }
ViewAsStatus { intents; intentRequired; intent?; picked:Set; eligible:Set; matched?:ViewAsPlan; max:number }
```

- `deriveViewAsPlans(candidates)`：只接受 `card.id<0`、`subcards` 非空且不重复、能归因技能（`viewAsSkill`，或 `isSpearVirtualCard` → `'Spear'`）的虚拟牌；逐项引用原 `CardCandidate`。实体牌不产生计划。畸形/空候选返回空表。
- 技能归因：武圣/龙胆出牌/奇袭/国色/乱击/双雄/断粮/连环/火计由引擎设 `viewAsSkill`；丈八蛇矛 `spearPairs` 不设 `viewAsSkill`，按 `id<0 && objectName==='slash' && subcards.length===2` 归为 `Spear`；`useCandidatesFor` 在借刀/青龙追刀/乱武等 `use-card` 窗口产出的虚拟牌同表识别。
- 意图：某技能候选同时有 `recast:false` 与 `recast:true` 时 `intentRequired=true`、active=[]、eligible 空、无匹配（不猜）。只存在一种意图时自动确定（普通转化恒 `'use'`；仅重铸候选则 `'recast'`）。`setViewAsIntent` 只接受实际存在的意图；保留仍属于新意图计划的已选 id，清掉其余与重复，返回同一对象若未变化。
- `viewAsStatus`：`picked` 按出现去重并记重复标志；重复 id 不匹配任何计划且不产生 eligible。`eligible` = 对每个 active 计划，若已选集合为其 `sourceIds` 子集且未满额，其 `sourceIds \ picked` 的并集；空选时为所有计划源并集。`matched` = 无重复、非空，且恰有一个 active 计划 `sourceIds.length===picked.length` 且 picked 全在其中；顺序无关。`max` = active 最大子牌数（横幅 m/n 分母）。
- `toggleViewAsPick`：已选（含重复态）→过滤掉该 id 全部出现；未选仅当在 eligible 中才追加；否则返回原对象。已选牌永远可点取消，取消后 matched/预览即时失效。
- `viewAsSourceUniverse(plans,skill)`：该技能全部意图涉及实体 id；装备槽在模式内据此区分「参与但当前不可点 → equip-blocked」与「完全未参与 → 原样」。
- `viewAsIntentOptions`：仅当 `intents.length>1` 返回两枚 `{intent,label,pressed}`（`使用【铁索连环】` / `重铸【铁索连环】（弃置并摸一张牌）`），未定意图都未按下，选定后对应枚按下；单意图/普通技能返回空，不添控件。
- `viewAsBannerText`：意图未定 → 要求先选意图；0 张 → 请选择 max 张当作目标牌/重铸 + 退出提示；部分 → `已选 m/max`、还需几张、两牌组合选 1 张时注明「只选 1 张不能确认」；匹配 → 使用「将作为【X】使用（技能）——已选 m/max」或重铸「将重铸【X】——弃置已选 m 张牌并摸一张牌」，目标状态按 `canConfirmPlay`/已选目标数给「可右键确认或点击确定 / 请点击目标角色 / 请补全目标」。退出提示按 Spear/技能钮区分。
- `instantSubmit(request)`：见下。

## Web 投影与交互（`main.ts` / `table.ts` / `r4-interactions.ts`）

- 状态：删除 `weaponMode: WeaponModeState|null` 及 `armWeapon/toggleWeaponPick/weaponCandidateForPick/weaponBannerText/firstViewAsCandidate`；单一 `viewAs: ViewAsPickState|null`。`buildView` 中 `mode = viewAs && request.kind==='use-card' ? viewAs : null`。
- 手牌投影：`mode` 时 `selected=picked.has(id)`、`selectable=selected||eligible.has(id)`；其余 blocked。普通 `use-card/card` 用 `play.card.id` 或 `discard.cards`；`discard/select-cards` 用 `cardChoiceSelectable(candidates, discard.cards, max, id)`（`discard` 的 max 为 `req.count`，达到上限未选灰，已选仍可取消）。**不再追加任何 `extra` 节点**。
- 装备投影：`TableView.equipStates: Partial<Record<EquipSlot,{selectable,selected}>>`。模式内只投影当前技能计划涉及（`viewAsSourceUniverse`）或已选的自己装备；普通仅投影当前 `discard/select-cards/card` 的真实候选。未出现槽不变且不可点。`table.syncSelf` 给涉及槽 `equip-eligible/equip-selected/equip-blocked`、`data-slot`、`role=button/tabIndex=0/aria-pressed/aria-label`、click 与 Enter/Space keydown；重建 `.infobar` 前记录 `activeElement.dataset.slotKey`，重建后 `.focus({preventScroll:true})` 还原焦点，监听只绑新节点一次。丈八入口仍 `weapon-action`（冷色）+ 模式中 `weapon-armed`（按下态）。
- 技能钮：`buildSkillButtons(human, request, playable, activeViewAsSkill?)`；`SkillButtonView.pressed?`，`viewAs` 按钮 `aria-pressed`、`.pressed` 金色按下态，文案改「进入【X】模式：原位选择…不再克隆虚拟候选」/「模式进行中…再次点击、按 Q 或 Esc 退出」。`syncSkillDock` 重建后按 `data-skill` 还原焦点。`onSkillClick viewAs`：同技能→`exitViewAsMode()`；否则 `enterViewAsMode(skill)`；都不取候选。
- 模式入口：`enterViewAsMode` 清 `play`、置 `enterViewAs(skill)`；`exitViewAsMode` 清 `viewAs` 与 `play`（无提交）。`refreshViewAsSelection(plans)`：无 matched→`emptyPlay`；匹配卡 id 未变→保留目标；变化→`pickCard(emptyPlay, matched.card)`，需目标且 `legalTargetsFor` 恰 1 → 预选该目标。模式横幅覆盖普通 `bannerFor`。
- 点击路由：`handleCardPick(card)` 手牌/底栏真实装备共用。模式中只 `toggleViewAsCard`；否则若 `instantSubmit` 且请求为 `select-cards/discard`，在当前请求 `req.candidates` 找同 id 真实 `Card`→`submitInstant`；否则 `discard/select-cards` toggle（`discard` 传 `req.count` 为上限）；其余 `play = pickCard`。`onEquipClick`：模式内先判 Spear 模式点 Spear 退出，否则按统一计划 toggle；计划涉及但暂不可点则吞掉；不涉及且是带 Spear 候选的武器→切 Spear 模式；非模式若有真实候选则 `handleCardPick`，否则 `card.objectName==='Spear' && canArmWeapon` → 进入丈八模式。`canArmWeapon` 放宽到任意 `use-card`（含追刀/借刀/乱武 purpose）；响应求杀是 `discard viewAs` 不走此入口。
- 确认/提交：`onCardConfirm` 模式内仅当 matched 且 `play.card.id===matched.candidate.card.id` 且 `canConfirmPlay` → `submitCurrent(true)`；普通沿用 `canRightClickConfirm`。`submitCurrent(!ok)` 在模式下只退出不提交；否则原逻辑。`use-card` 提交仍 `playAnswer(playCandidate(), play)`，`playCandidate` 从当前 `playableCards()` 按 id 找到引擎候选对象；重铸候选 `recast:true` 被 `playPhase` 交 `room.recast`。`present/clearPendingUi/beginGame/resetInteractionState` 清 `viewAs`。

## 单牌即选

- `instantSubmit`：`select-cards min===1 && max===1 && reason!=='pindian' && reason!=='huoji-reveal'`；`discard purpose==='viewAs' && count===1`；其余 false。
- 适用：强袭弃武器、青囊、直谏、流离、天香、悲歌、离间、巧变、放权、黄天、神速等 `select-cards(1,1)`；火计弃同花色手牌成本 `select-cards huoji 1/1`（非展示）；响应 ViewAs `discard viewAs count1`（武圣/龙胆/倾国/急救/看破等）。不适用并保留确定：拼点（普通/forced）、火攻展示手牌 `huoji-reveal`、所有多牌/可变张数、普通弃牌 1 张（神速②/享乐/雌雄/弃牌阶段等）、贯石斧 2、丈八响应 2、好施 n、缔盟 x、结姻 2、制衡/仁德。
- `request.askText` 同步：`discard viewAs count1` 写「点击一张合法牌即提交，无需再点确定；点取消则放弃发动，不扣牌」；其他 viewAs 多牌写选满后确定；`select-cards` 重写火计成本文案；非例外单牌横幅追加「点击一张合法的原位牌即提交，无需再点确定；取消则不发动且不扣成本」。拼点/展示/forced 原尾句保留。取消钮/超时 fallback/forced 托管/引擎校验零改动。

## 覆盖清单（本批实际范围）

- 出牌 ViewAs（统一 `card-plans` 派生，无技能专属分支）：奇袭、武圣、龙胆（出牌分支）、国色、乱击、双雄（判定后异色牌）、断粮、连环（使用/重铸）、火计、丈八蛇矛（`Spear` fallback）；借刀/青龙追刀/乱武等 `use-card` 窗口中的上述 ViewAs 与 Spear 候选。引擎候选来源保持原实现（本次未改任何引擎文件）。
- `select-cards` 真实牌成本/选择：强袭、制衡、仁德、结姻、直谏、青囊、流离、天香、悲歌、好施、缔盟、离间、芳魂/放权/巧变、神速②（discard）、黄天、火计弃牌/展示、拼点（保留确认）、觉醒 etc 凡走 `SelectCardsRequest` 的真实候选统一受益。
- `discard`：响应 ViewAs 单牌（武圣/龙胆/倾国/急救/看破等）、丈八响应 2 张（原位 toggle+确定）、贯石斧 2 张（手牌+装备混选 toggle+确定）、神速②/享乐/雌雄/英魂/悲歌来源/缔盟/弃牌阶段等普通弃牌原位手牌/装备候选；`card`（如鬼道改判含装备候选）通过同一装备槽投影可选。
- 页面外纯函数/引擎测试仍覆盖全部候选形状与结算；真实浏览器证据见 `tmp/phase43-cardsel/evidence/final/summary.json` 与 `tmp/phase43-cardsel/report.md`。不宣称 86 条绑定全部做过交互审查/人工验收。

## 风险与缓解

- `table.syncSelf` 每帧重建 infobar/dock：焦点还原以 data 键定位，真实浏览器验证点击装备槽后 activeElement 仍为原槽、Space/Enter 连续切换。鼠标点击/事件监听每次绑到新节点，不叠旧监听。
- 多牌计划匹配全部用集合比较；乱击 C(n,2) 不生成节点只按所选两张匹配；重复 id/畸形计划被丢弃。
- 状态残留：`present` 清模式；提交/超时 `onSettled → clearPendingUi` 清；`beginGame` 清；`buildView` 仅 `use-card` 时启用 `viewAs`，其它询问/五谷/选将/终局不显示旧模式。
- 未覆盖边界：完整读屏语义、窄屏/触屏专项截图、贯石斧/寒冰剑/雌雄/神速②/双雄/断粮/国色等逐技能真实浏览器录像（由共享纯层+真实引擎测试与代表场景回归覆盖）；B3 文案/被动反馈后续。
