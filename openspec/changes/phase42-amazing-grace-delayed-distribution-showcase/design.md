# Design

## D0 决策与规则口径（先写清，避免被误读成修官方 bug）

- owner 在 item 84 明选：「全员选完再一起入各人手牌：亮出全部并在五谷区展示，已选灰化标人，最后统一发放，余牌弃置。」
- **官方/上游事实**：上游 `D:/GitRepository/QSanguosha` `src/package/standard-tricks.cpp:65-79` 的 `AmazingGrace::onEffect` 每目标 `askForAG → room->takeAG`；`src/server/room.cpp:5690-5725` 的 `takeAG` 当场 `player->addCard(card, PlaceHand)` 并广播；即规则层逐人立即获得。上游 UI 的 `CardContainer::removeCardItems`/`CardItem::paint` 把已选牌留在中央原位灰化并盖选者头像（`src/ui/cardcontainer.cpp:192-215`、`src/ui/carditem.cpp:369-401`），但客户端同时也已把一份放进赢家手牌（`roomscene.cpp:3424-3460`）。本项目旧实现同样逐人 `obtainCard`，无公共五谷区。
- **本 change 是 owner 有意选择的产品偏离**：延迟的是「实际入手/`CardsObtained` 通知」的中间时点；亮牌张数/顺序/选牌顺序/无懈跳过/剩1自动/洗弃牌/最终归属/余牌归属/随机流全部与旧实现一致。不得在代码注释、spec、验收或对 owner 汇报中写成「修正为官方/上游」。
- 影响面：仅五谷丰登。其它 `obtainCard` 调用、AI 选牌偏好、Agent 请求形状不变。

## D1 引擎状态与通知时序

`UseExtras` 仅新增两个五谷专用字段（仍属「同一可变小袋子」，无通用框架）：

```ts
pool?: Card[];                                  // 既有：剩余亮牌，随选随少
gracePicks?: { chooser: Player; card: Card }[]; // phase42：已选未入手，按选择顺序
graceClosed?: boolean;                          // phase42：收尾完成幂等标记
```

`amazingGrace.onUse`：`pool = room.takeFromDrawPile(alive.length)` 原样；初始化 `gracePicks: []`, `graceClosed: false`。`card-use.ts` 仍在 `CardUsed` 通知后一次发 `Notify.CardsRevealed {cards:[...pool], by, reason:'amazing_grace'}`（若 pool 非空），在任何目标询问之前。

`onEffect`（每个未被无懈的目标，按 `sortByActionOrder` 后顺序）：

1. `pool` 空返回；`pool.length===1` 直接选它，否则 `askForCardChosen(effect.to,{visible:[...pool],handCount:0,reason:'amazing_grace'})`。适配层校验应答属于 visible；`handCount:0` 回 null 仍抛错（既有约定）。
2. `index=pool.findIndex(id)`；`index<0` 返回；`pool.splice(index,1)`。
3. `extras.gracePicks.push({chooser: effect.to, card: chosen})`；`await room.notify(Notify.AmazingGracePicked,{player:effect.to,card:chosen})`。**此处不调用 `obtainCard`、不改任何玩家手牌、不发 `CardsObtained`**。

`onUsed`（`card-use.ts:312` 正常路径；`:326-331` finally 异常路径都调用；`useCard` 自身 `finished` 守卫保证正常只一次）：

1. `extras` 不存在或 `graceClosed` 真则返回。
2. `while (picks.length) { const pick = picks.shift()!; await obtainCard(room, pick.chooser, pick.card, {reason: MoveReason.GetCard, skillName:'amazing_grace'}) }`。逐条 shift：若移动途中抛错，重入只续发未发的，不重复成功项。`obtainCard` 走原 `moveCardTo/moveCardsAtomic`：真实更新容器与映射、触发 `BeforeCardsMove/CardsMoveOneTime`，再发 `CardsObtained {player,cards:[card],place:'drawPile',reason,skill:'amazing_grace'}`。`place` 仍为 drawPile → 日志对任何观察者公开牌名（亮牌池公开信息）。
3. `rest=extras.pool` 非空：`Notify.PoolLeftover {cards:[...rest],by:use.from}` → `moveCardsAtomic(...Place.DiscardPile, NaturalEnter)` → `rest.length=0`。余牌只在这里弃，故 `CardsRevealed` 的 N 与 `PoolLeftover` 永远不重叠、不遗漏。
4. `extras.graceClosed=true`；`await room.notify(Notify.AmazingGraceFinished,{by:use.from})`。终态通知即使无牌/无人选也到（允许 UI 清残留），不写日志。

时序（5 人正常全取）：

```
CardUsed → CardsRevealed(N=5) →
  CardChosenAsked(P0) → AmazingGracePicked(P0)
  CardChosenAsked(P1) → AmazingGracePicked(P1)
  CardChosenAsked(P2) → AmazingGracePicked(P2)
  CardChosenAsked(P3) → AmazingGracePicked(P3)
  AmazingGracePicked(P4，剩1自动，无 Ask)
→ CardsObtained(P0..P4 各1，真实移动) → AmazingGraceFinished
```

无懈跳过的目标：亮牌数仍按 alive 含使用者；被抵消者不调用 `onEffect` → 无 Picked/无牌；其余目标照常；多出的牌进 PoolLeftover。双无懈恢复：奇偶语义既有，恢复后照常参与。牌堆不足：`takeFromDrawPile/drawOne` 内部洗回/随机消费不变；两堆皆空只亮能给的，后续 `pool.length===0` 的 `onEffect` 直接返回，不崩不问。目标预校验在 `CardUsed/Revealed` 前抛错时，finally 仍走 `onUsed` 的余牌弃置并 Finished；用牌本身仍在原手牌（旧行为）。中途非法应答抛错时，已记录 picks 在 finally 真实发放给已选者，余牌弃置，不丢不复制。

### 为什么延迟当前不改变技能结果
当前引擎 `src/engine/**` 中监听 `CardsMoveOneTime` 的只有 `general-skills.ts` 的 `xiaoji`（失去装备）与 `lianying`（失去最后手牌），`BeforeCardsMove` 无技能监听。五谷的移动是抽牌堆 → 选者手牌，不属于「失去牌」或「受到伤害」，故不会误触卖血/失去牌技能；选中阶段「延迟」也不会让任何技能看见半成品手牌。最终统一发放仍触发同样的真实移动事件（与旧实现同点前后顺序差异仅相对后续目标的询问；期间没有其它技能挂钩）。若未来新增监听「获得牌/牌移动」的技能，应重新评估延迟期间的时点，这属于 guard 注释里的已知边界。

### 可选替代（未采用）
纯 UI「幽灵」：引擎保持即时 obtain，只把已选牌视觉留在五谷区。工作量更小但实际手牌/`CardsObtained` 已提前变，无法满足 owner「全部选完才进手牌」，甚至会让「手牌数不提前变」成为假象，故不采用。

## D2 Web 状态（纯函数 `src/web/grace.ts`）

```ts
interface GraceState { cards: readonly Card[]; taken: ReadonlyMap<number, Player>; }
interface GraceCardView { card: Card; takenBy?: Player; selectable: boolean; }
interface GraceView { cards: readonly GraceCardView[]; }
```

- `nextGraceState(state,type,payload)`：`CardsRevealed(reason=amazing_grace, cards[])` → 新态全部亮牌；`AmazingGracePicked` → `markGracePicked`（同牌同人幂等；已选他人/非本次亮牌不变）；`AmazingGraceFinished` 或 `GameStart` → undefined；其它通知原样。`main.ts` 的 `grace` 只在 `beginGame`/Finished/GameStart 清；`present/clearPendingUi` 不清（选完到统一发放之间、超时后都要继续显示到 Finished）。
- `isAmazingGraceRequest` 仅 `kind='card-chosen' && req.reason='amazing_grace'`。`buildGraceView(state,current,human)`：全部 cards 保持原序；`selectable` 仅当 state 存在、请求为五谷、`request.player.seat===human.seat`、牌在 `request.req.visible` 且未 taken。AI 询问、揭晓倒计时前、已选后、超时 current 清空后都不可点。已选牌保留原位 `takenBy` 不消失。
- `graceChoiceCard(state,request,human,cardId)` 校验同上并返回 `request.req.visible` 里的真实 Card（引擎同一对象）；`main.onGracePick` 先 `grace=markGracePicked(grace,human,card)` 乐观灰化标「你·已选」、`current=undefined; humanAgent.submit(card); render()`，防双击（后续点击 current 已空/牌已 taken/按钮 disabled）。引擎随后 `AmazingGracePicked` 幂等确认。人类超时 fallback `visible[0]` 仍由 HumanAgent 提交，onSettled 清 current，引擎 Picked 标人；无 UI 特殊分支。
- `isGraceBatchedDistribution(state,type,payload)`：state 在 + `PoolLeftover`，或 state 在 + `CardsObtained.skill==='amazing_grace'`。presenter 在 `logs/history/subtitle` 更新后提前 return，不 render/hold。Finished 到达前已清 state，故 Finished 本身不抑制：一次 render 时全部真实手牌/座位手牌数已更新、pendingLog 整批刷出。

## D3 Table 五谷区 DOM/CSS

- `Table.mount` 在 `.band`（`position:relative`）末尾创建 `section#graceZone.gracezone[role=region][aria-label=五谷丰登亮牌区]`，内含 `.grace-title` + `.grace-row`。常驻隐藏（`display:none`），重开由 mount 重建；`sync` 调 `syncGrace(view)`。
- `syncGrace`：无 `view.grace` → 移除 `.open`、aria-hidden=true、清 row/title、移除 `.center.grace-open`。有则 `.open`；按 `data-card=id` 复用真实 `<button type=button class=grace-card data-card>`，类 `selectable|taken|waiting`，`disabled = !selectable`。按钮内：`img.grace-face`（`/assets/image/card/<objectName>.png`，原图不处理）、`.grace-name`（`cardName` 中文名）、`.grace-suit`（`cardFaceMark` 符号+点数，data-tone red/dark 着色，title 中文花色+点数）、`.grace-taken`（已选时显示 `${player.name}·已选`，hidden 否则）。aria-label：已选 `【牌】花色点数，X已选`；可点 `选择【牌】花色点数`；等待 `【牌】花色点数，等待其他角色选择`。原生 button Enter/Space 触发 click（`click.detail=0`），无自定义键盘重复实现。
- 位置：`.gracezone.open` 绝对定位于 `.band` 中央，`z-index:7`，`width:max-content; max-width:96%; max-height:100%`，深色面板圆角边框。`.center.grace-open` 时隐藏其 `.piles/.playzone/.judgebox/.subtitle` 避免旧出牌/牌堆与亮牌叠影；`.band` 两侧座位可被面板临时遮住（规则询问期间无选目标需求）。因 `.band` 在 `.table` 内、`.table` 在 `#stage` 内，不进入 `aside.log`；banner/selfbar/hand/infobar 在 band 之外，不被遮。
- 尺寸：牌宽 `calc(72px * var(--ui))`（大屏可读），`--ui=clamp(0.86,…)` 下约62px；`gap 7px*ui`。5张面板约351px宽、138px高：实测1280×785 rect(300,296)-(651,434) 日志左946、手牌顶663；1024×640 rect(172,224)-(523,362) 日志左690、手牌顶518；800×600 `@media(max-width:900px)` 牌宽降 `60px*ui`、gap 4px*ui、`flex-wrap:nowrap; overflow-x:auto` 单行内滚：rect(91,185)-(380,310) 日志左466、手牌顶478，5张全见；8张窄窗不足时区内横滚，不撑高页面、不压日志。粗亮 = 金色边+外发光+hover上浮；已选牌面/名/花色灰化降明，金底标签不灰；等待态正常亮度但 disabled。`:focus-visible` 3px 亮边。

## D4 日志文本与公开性

- `CardsRevealed(amazing_grace)`：既有「五谷丰登亮出 N 张牌：…」一次全牌名。
- `AmazingGracePicked`：新增 `logEntries` case → `info` 行「`${player.name} 从五谷丰登亮出的牌中选择了${cardLabel(card)}`」。公开信息（牌从公开池选走，选者公开），所有观察者一致，不读 `CardChosenAsked.req` 当结果。
- `CardsObtained(skill='amazing_grace')`：既有 `cardsObtained` → `obtain` 行「X 从五谷丰登亮出的牌中获得了…」；只在 onUsed 真实移动时产生，且 Web 批次抑制只在 Finished 成批进日志。`place='drawPile'` 使牌名对任意观察者公开（旧行为）。
- `PoolLeftover`：既有 info 行；Finished 不产生日志；五谷入弃沿既有 CardsDiscarded。导出/复制 `history` 始终按真实通知顺序累积：亮出 → picked×N（按选择顺序）→ obtained×N → leftover。不写 AI 暗手牌、不把 picked 写成获得。

## D5 节拍（`src/web/pace.ts`）

| 通知 | slow | fast | 说明 |
|---|---:|---:|---|
| `CardsRevealed(reason='amazing_grace')` | 600ms | 260ms | 新表 `AMAZING_GRACE_REVEAL_MS`/`amazingGraceRevealHoldMs`；只有五谷该 reason 用；不加入 HOLD_MS，不拖慢再起/反间/火攻 |
| `AmazingGracePicked` | 420ms | 200ms | 每次公开选中后停，包括最后剩1自动 |
| `CardsObtained(skill=amazing_grace)` 批次内 | 0（不 render） | 0 | 由 Web 抑制；`HOLD_MS[CardsObtained]` 原 500/250 保留给其它来源 |
| `PoolLeftover` 批次内 | 0（不 render） | 0 | 日志随 Finished 同批 |
| `AmazingGraceFinished` | 700ms | 360ms | 一次 render 全部新状态后停一下看清，再进下一询问 |

无头引擎测试 Presenter 同步返回，不等待任何毫秒；节奏仅在 Web presenter `await sleep`。总时长（5人）：慢 600+5×420+700=3.40s（旧实现仅5×500=2.50s 获得停留）；快 260+5×200+360=1.62s（旧5×250=1.25s）。8人慢4.66s/快2.26s，仍线性可接受。

## D6 风险与边界

- 并发/重入：presenter 每个 await sleep 后仍 `sessionGate.isCurrent(gen)`；重开 `beginGame` 清 grace 并 `table.mount` 重建 zone，旧 completion 被 gate 丢弃；`Table` 按钮监听随节点重建不累积。引擎 `graceClosed` 防 onUsed 双发；picks shift 防中途异常重发。
- AI 同种子分配：延迟不改任何 rng 调用，AI `askForCardChosen` 不读自己手牌；`phase42-wugu-engine` 短牌堆/正常场景锁定最终结果；全量既有固定种子测试通过。
- 规则偏离：仅中间时点；若未来要求严格官方，可移除延迟回到即时 obtain，同时保留 D2/D3 五谷区（用 `CardsObtained` 标记已选、Finished 改为 UI 清场）——本次按 owner 决策不这么做。
- 布局：绝对定位在 `.band` 内而非 body fixed；窄窗区内横滚；极矮窗可能横滚条/面板贴近，但实测 800×600 仍不压日志/手牌。未做移动端适配（项目非目标）。
- 未自签：独立对抗审查/owner 人工验收待后续；本 change tasks 留该项未勾。
