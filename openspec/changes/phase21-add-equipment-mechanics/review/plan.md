# phase21 方案对抗式审查

> **落点说明**：我的任务要求把报告写到 `D:\workspaces\agentcode\202605-sanguosha\tmp\phase21-plan-review.md`，
> 但本会话处在 **plan mode**（只允许写本文件），故报告落在
> `C:\Users\Administrator\.claude\plans\scalable-moseying-karp-agent-a165e10200685f039.md`。
> 全程只读，未改任何源码/文档。请人工把它拷到 `tmp/phase21-plan-review.md`（内容即为最终稿）。

**审查对象**：`C:\Users\Administrator\.claude\plans\scalable-moseying-karp.md`（phase21 `add-equipment-mechanics`，5 件装备）
**快照时间**：2026-10-16。工作区 `D:\workspaces\agentcode\202605-sanguosha`（git 无任何提交，全部未跟踪）。
**基线实测**：`pnpm test` = 27 文件 / **623 用例全绿**（与方案写的 623 一致）；`pnpm lint` 干净。
**参照仓库**：`D:\GitRepository\QSanguosha`（只读，未做任何修改）。

---

## critical

### CR-1 丈八蛇矛缺「手牌 ≥ 2」判据 → `askForDiscard` 必然抛错，整局崩（100% 可复现，非边缘）

**失败场景**（一步步可复现）：`P1` 装着丈八蛇矛、手里剩 1 张牌（或 0 张）。`P0` 使用【南蛮入侵】→
`cards/tricks.ts:240-247` 的 `areaAttack` **无条件**对每名其他角色 `respondCard(pattern='slash')`，
**不看他手上有没有【杀】**；`room.askForCard`（`room.ts:444-461`）先把 `CardAsked` 发给技能总线 →
丈八蛇矛的技能（方案要求：只判 `pattern === 'slash'` + 装没装）触发 → `askForSkillInvoke`
（`AiAgent` **恒 true**，`ai-agent.ts:125-128`）→ `askForDiscard(count: 2, candidates: 手牌)`
→ AI 返回 `shuffled.slice(0, req.count)`（`ai-agent.ts:131-137`）**只有 1 张**
→ `room.ts:595-597` 抛 `弃置张数错误: 期望 2，实得 1`。

引擎里**没有任何 catch**（`grep catch src/engine` 零命中）→ 异常一路穿到 `Room.start()`，整局死。
决斗（`tricks.ts:117-121`）同样无条件问杀。phase20 的「200 局不抛错」验收会直接红。

**根因**：方案第 5 条只写了「挂 `CardAsked` 的 `slash` 模式」，**没写不足两张时的判据**，而且
把「AI 会返回恰好 2 张」当成前提（见逐条表第 5 条）。

**修复方向**：
- `triggerable` 里加 `payload.player.hand.length >= 2`（**这是真正的判据**：候选就是手牌本身），
  `effect` 开头再复检一次（技能运行期间手牌可能变），不足则 `return false`。
- `askForDiscard` 的语义是「弃置」而这里两张牌随后由 `respondCard` 搬走 —— 语义借用在方案里说明了，
  可接受；但**张数兜底不能靠调用方**（`room.askForDiscard` 设计上就会抛）。
- 必备用例：**手牌 1 张 + 装丈八蛇矛 + 被南蛮问杀 → 不触发、不抛错、照常吃伤害**；再补一张 0 张的。

---

## major

### MJ-1 青釭剑的防具判据只能是「Set 非空」这一粗粒度；而方案把它唯一的兜底（异常路径）写成「记一笔注释」，与项目规则冲突

- **判据实际长什么样**：`CardAsked` 的负载 `CardAskedStruct` 只有 `{player, pattern, provided}`
  （`types.ts:261-267`）——八卦阵**拿不到那张【杀】**，也就**无法**用「Set 里有这张杀的 id」来判；
  只能判 `player 的 Set 非空`。参照同一粗粒度（`player.cpp:640` 的
  `!tag["Qinggang"].toStringList().isEmpty()`），所以**语义上可接受**，但代价是：
  **任何一次清不掉的标记，会让那名玩家的防具永久失效**（Set 永不为空）。
- **参照用了 6 处清标记兜底**：`room.cpp:573`（SlashEffected 被防具无效那条）、`:592`（被闪避那条）、
  `:3216`（**`Room::useCard` 的 catch 里对全场 `p->tag.remove("Qinggang")`**）、`:6095`（目标被摘掉那条）、
  `:3411+` 的 `REMOVE_QINGGANG_TAG` 宏（伤害链各早退点）、以及 catch 路径本身。
  本项目的设计**只有 1 处**（`CardFinished`），清标记的覆盖面明显更窄。
- 好消息（我逐条核过）：今天这类异常**没有 catch**，整局直接死，所以「装上青釭剑后全场防具永久失效」
  暂时表现为「游戏已经崩了」；坏消息：**测试里 `expect(...).rejects.toThrow()` 之后继续用同一个 room**
  会看到泄漏，而 M2 只要有人照参照加一个 `catch (TriggerEvent)` 式的中断处理，静默错规则立刻上线。
- **同一根因还有一处既存缺口（方案没提）**：`useCard` 的异常路径上，
  **那张牌永远留在 `Place.Table`**——`finally` 只补 `def.onUsed`（`card-use.ts:196-199`），
  不做「桌面牌进弃牌堆」（参照 `room.cpp:3202-3210` 做了）。这不是 phase21 引入的，但 phase21 的
  「标记泄漏」是它的同一个症状。

**修复方向（二选一，都要落到可测的用例上，不能只写注释）**：
1. **首选：换零状态设计**（见 MJ-2 的 (b)）——没有标记就没有泄漏。
2. 保留标记路：补 `useCard` 的**异常收尾**（照参照 catch 块：把桌面上的牌送弃牌堆 + 清青釭标记；
   `finished` 已经是现成的「正常路径已收尾」闸门），并加一条「技能在结算里抛出 → 标记已清 / 牌已进弃牌堆」
   的用例。这条同时把既存的「桌子上的牌卡住」缺口一起收掉。

### MJ-2 方案否掉「把【杀】透进询问上下文」的理由不成立：那条路更小、且无泄漏（八卦阵那一臂）

方案写：「**否掉**扩 `CardAskedStruct` 把呼叫方的【杀】透进来：要改四处公共文件，比加一个字段大。」
我逐处数了一遍，**不成立**：

| | 方案选的路（Player 上的 `Set<number>`） | 备选路 (b) |
|---|---|---|
| 改动点 | `Player` 新字段 + `equipment-skills.ts` 写/清 + 2 处 triggerable + 泄漏的验收与注释 | `CardRequestContext` 加一个可选字段（`agent.ts:22-36`）+ `askForCard` 一行 `...(req.context ? {context:req.context} : {})`（`room.ts:447`）+ **2 个 jink 询问点**填上「这张【杀】的使用者」= `basic.ts:65-70`、`tricks.ts:244`（`isSlashKey(effect.card.objectName)` 时才算） |
| 泄漏 | 有（唯一清理点） | **无**（无状态） |
| 依赖顺序 | 必须卡在八卦阵之后 | 与八卦阵的解耦程度更高 |

- **仁王盾那一臂本来就不需要新状态**：`SlashEffected` 的负载就是 `slashEffect = {from,to,card}`
  （`basic.ts:45-53`），`payload.from` 就是使用者 → `triggerable` 里直接
  `wears(payload.from,'QinggangSword',EquipSlot.Weapon)`。
  **方案自己也承认这一点**（「仁王盾行（它的负载里有来源）」），但没意识到：**承认之后，
  新状态就只为八卦阵一处服务**——那么它就该跟 (b) 比，而不是跟「什么都不做」比。
- 结论：**(b) 优于方案选的路**；若仍要照参照的标记路（它对 M2 的非【杀】类防具更通用、
  且 `hasArmorEffect` 语义一一对应），那 **MJ-1 的修复方向 2 变成必须项**。

### MJ-3 方天画戟的钩子签名方案里没定，而且它会是**第一个带 `card` 的同步钩子**（照抄 `correctSlashLimit` 不成立）

- 现有 4 个数值钩子全部只接 `self`：`room.ts:210-257`（`correctDistance`/`correctAttackRange`/
  `correctSlashLimit`）+ `event.ts:302-318`（`TriggerSkill`）与 `event.ts:343-347`（`defineSkill`）两处都要加。
- 但「这张【杀】是不是最后一张手牌」必须拿到**正在使用的那张牌**。好消息：
  `targetFilter` **有** `card` 参数（`card-def.ts:32-37`、`basic.ts:42`），所以钩子签名只能是
  `xxx(self: Player, card: Card)`——**与现有 4 个都不一样**，`defineSkill` 的 spec 也要跟着加。
  方案写「照 `correctSlashLimit` 的聚合写法」，聚合写法可抄，**签名不能照抄**，必须在提案里写清。
- 「最后一张手牌」的判据要写全：`self.hand.length === 1 && self.hand[0].id === card.id`。
  只用 `hand.length === 1` 在「用别人的牌」的路径上会误判。判据在
  `legalTargetsOf`（`card-use.ts:236-244`）与 `assertTargetsSelectable`（`:258-279`）两处都会跑，
  **两处的时点都在牌离开手牌之前**（搬去桌面在 `:127-135`）→ 结论一致 ✓。

### MJ-4 方天画戟对 AI 的副作用，方案的描述与实际反向

- `AiAgent.askForUseCard` **原样交回引擎给的整组目标**（`ai-agent.ts:101`），引擎给的是
  `legalTargetsOf` 贪心攒出来的组（`card-use.ts:236-244`，现在会攒到 3 个）。
- 整组否决只发生在「targets 里出现**主公**且我是忠臣」这一种组合（`ai-agent.ts:252-253` + `:99`）。
- 所以装上方天画戟的 AI 的主要后果是「**一次打 3 个人**（其中可能是真队友，但 AI 只认主公）**照打**」，
  而不是方案写的「可能因此拒出这张【杀】」。两个方向都要写进验收，否则将来有人把它当 bug 改。

### MJ-5 顺序与治理：方案提前做 `21`，与已定稿的决策档冲突，且没引那份档

- `docs/decisions/20261016-M1收尾的切分顺序与AI口径.md:9-13` 明确记：「实施顺序 **`18 → 19 → 20 → 21`**，
  `21` 是依赖图的叶子」。该档同时记了：
  - 「**被否掉的方案：把 `21` 再拆一次**」（`:163-169`），并把旧理由（命名约定）作废；
  - 「M1 编码完成 = phase20 + phase21」（`:176-182`）。
- 现状：`phase18` 已实现未归档（`tasks.md` 勾选 18/1），`phase19` 勾选 0，`phase20` 未实施。
  **先做 21 是偏离已定顺序**——按 CLAUDE.md「需要调整规范时先改文档、再改实践」，
  提案里要显式引这份决策档并写清「为什么先摘叶子」，或先改决策档。
- 方案的 Context/风险两节**完全没提这份 2026-10-16 的决策档**（它是本 change 最直接的上位依据）。

### MJ-6 贯石斧：诊断对、修法不是最小；「抽函数」会在 `SlashMissed` 链路内部就把伤害打出去

- 诊断 ✓ 成立：伤害**内联**在命中分支（`basic.ts:77-85`），`Event.SlashHit` 在项目里**没有处理器**
  （全仓只有 `basic.ts:77` 的发射点与 `event.ts` 的文档）→ 重发 `SlashHit` 确实无效果。
- 但更小的改法**项目里已有先例**：照仁王盾的负载字段约定
  ——`equipment-skills.ts:89-93` 写 `payload.nullified`、`basic.ts:53-57` 读它。
  贯石斧只需在 `SlashMissed` 里把 `slashEffect.forced = true`（`CardEffectStruct` 加一个可选字段，
  `types.ts:402-415`），`basic.ts:72-75` 改成：
  `if (jink) { await room.trigger(Event.SlashMissed, slashEffect, effect.from); if (!slashEffect.forced) return; }`
  然后**落回原有的命中两行**。改动约 4 行，SlashHit/伤害仍然只有一份。
- 抽函数的额外代价（方案没记）：伤害会在 `SlashMissed` **触发链内部**执行，其他 `SlashMissed`
  监听者（M2 会有）在「已经结算完了」之后才轮到——而参照自己正是
  「用 `room->slashResult(effect, NULL)` 重入命中」（`standard-equips.cpp:203-209` + `room.cpp:581-590`），
  也就是「走同一条命中入口」，不是「重抄伤害参数」。所以方案对参照的描述要改，
  取参照的**形状**（同一入口）而不是它的**位置**。
- 顺带核过的两条：候选「去掉武器本身」✓ 方案对（参照 `standard-equips.cpp:176`
  的 `to_select != Self->getWeapon()` 确实排除了武器，官方没有这条）；
  「不足两张则弃权」✓（参照的 `getCardCount(true) >= 3` 是同一件事）。
  一处小偏离：参照的可弃牌**含判定区**，本项目 `Player.discardableCards()` 只有手牌+装备区
  （`player.ts:123-125`）——写进偏离记录即可。

---

## minor

1. **`EQUIPMENT_SKILLS` 数组没被提到**（`equipment-skills.ts:267-281`）。5 件必须**既**
   `registerEquipSkill`（`byObjectName` 表；naming 用例查的是它，`equipment-cards.test.ts:559-567`）
   **又**进 `EQUIPMENT_SKILLS`（`room.ts:129` 构造时并入规则，才是运行时生效的那份）。
   只进表不进数组时：naming guard 绿、装备没效果。建议把现有 guard 顺手加一行
   （`EQUIPMENT_SKILLS` 的名字集合 ⊇ 非 PENDING 的表项）。
2. **清标记的粒度**：若实现成「遍历 `use.to` 清」，被 `TargetConfirmed` 摘掉的目标会漏清
   （M1 无此路径，M2 有）。要求：按 **card id 遍历全体玩家**清。
3. **虚拟牌去重**：`askForDiscard` 的校验只查「成员合法 + 张数正确」（`room.ts:589-597`），
   同一张牌返回两次也能过 → 子牌 `[id,id]`，`aggregateNumber` 重复计（`card.ts:82-86`）。
   合成前取 `new Set`（或断言两张不同）。
4. **`createVirtualCard` 是 3 个参数**（`room.ts:325-340`：`objectName, type, subs`）。
   方案写的 `createVirtualCard('jink', ...)` / `createVirtualCard`「两张手牌合成一张虚拟【杀】」
   都省略了中间的 `type`（`CardType.Basic`）。
5. **文本不一致的修法**：phase14 的 `proposal.md:42` / `tasks.md` 4.1 / `design.md:98` 确实把
   「17 件 ↔ 注册项」守卫写在 `tests/equipment.test.ts`（实际在 `equipment-cards.test.ts:555-574`）✓
   方案这一条成立；但**不要改归档快照**——照项目先例写进一份新的
   `docs/decisions/2026xxxx-phase21实施中的偏离与口径更正.md`（前两份偏离档就是这么做的）。
6. **丈八蛇矛的文案**：`cards.json:26` 的 desc 是「使用**或打出**」，实现只有打出支。
   方案同一段里先说「只做打出支」、后说「desc 已是身份局表述、不用新写」——两句必须一起读，
   否则实施者会以为「文案已核对 = 行为完整」。
7. **八卦阵提供牌后建议 `return true`**：M1 里护驾/激将排在房间规则**之前**（`room.ts:388-399`
   先收集玩家技能再加规则）且提供后 `return true`（`lord-skills.ts:62`）会截断后续技能
   （`room.ts:409-411`），所以不会出现「两个提供者抢写 `provided`」。但这层安全性是**隐式**的，
   写成「谁提供谁 return true」的清一色约定更稳。
8. **`base` 与「验收全是自动化」**：phase19/20 的 `tasks.md` 勾选 0、`src/web` 仍是 M0 骨架
   （`index.html` 标题即「M0 骨架」）→ 5 件在浏览器里确实看不见 ✓ 成立。
   唯一交互点：phase19 的 UI 会第一次见到**虚拟牌**（id<0、`subcards: []`）出现在
   `Notify.CardResponded` 里——那是 19 自己要处理的请求分发，不是 phase21 破坏它。

---

## 逐条核验表

| # | 断言 | 结论 | 证据（文件:行） |
|---|---|---|---|
| 1 | 青釭剑：`Player` + `Set<number>`，`[TargetChosen, CardFinished]` 写/清；「都不发」的路径会永久留下标记 | **部分成立** | 见下「总结论 1」的逐路径清单。负载 `to` 形状 ✓ `Player[]`（`types.ts:200-213`）；方天画戟 3 目标时「每个目标各写一份」粒度 ✓；但清标记「只在 `CardFinished`」这个前提**不成立**，且判据只能是 Set 非空（MJ-1） |
| 2 | 贯石斧抽函数；「不能靠重发 `SlashHit`，因为伤害内联在命中分支」 | **部分成立** | 诊断成立（`basic.ts:77-85`，`SlashHit` 无处理器）；修法不是最小（MJ-6）。抽函数要接 `(room, from/to/card)`——`slashEffect` 里三者都有（`basic.ts:45-49`），局部上下文不会丢，`nullified` 的前置检查不能重复带（`:57` 已判） |
| 3 | 方天画戟新增「目标数上限」钩子；`targetFilter` 有 `card`；`targetsFeasible` 要不要改；官方行为 | **部分成立** | 钩子抄聚合写法成本小 ✓（`room.ts:210-257`），但签名必须带 `card`（MJ-3）；`targetFilter` **有** `card` ✓（`card-def.ts:32-37`、`basic.ts:42`）；`targetsFeasible` **不用改** ✓（slash 未覆写，默认 `targetFixed()?true:length>0`，`card-def.ts:98-100`；上界由 `targetFilter` 兜，第 4 个目标在 `card-use.ts:272-276` 被拒）；官方 = 「上限 +2」、使用时判定 ✓（wiki `方天画戟` 原文与 `cards.json:109` 一致；参照那件是势备篇 `Triblade`，`standard-equips.cpp:492-521`，机制不同） |
| 4 | 八卦阵作房间级规则；`CardAsked` 里能 `askForSkillInvoke` 并写 `provided`；判据用 `wears`；`effect` 里 `room.judge` 会不会撞并发询问 | **成立** | 房间级规则 `askWho=undefined` → `cost` 被跳过（`room.ts:405-408`）、`CardAsked` 发在 `this.ask` 之前（`room.ts:446-452`）→ 在 effect 里向 `payload.player` 发问合法 ✓；`wears` 同文件可用（`equipment-skills.ts:39-41`）；judge 只发 4 道事件、**M1 无改判技能 → 全程无询问**（`judge.ts:63-68`）→ 不撞 `pendingAsks` ✓；无子牌虚拟【闪】两段移动是空操作（`card-moves.ts:200-210`、`:320-350`）、`getSubcards` 对 `subcards: []` 返回 `[]`（`card.ts:20-22`）✓ 不炸。方案漏写：`createVirtualCard` 的第 2 个参数（minor 4） |
| 5 | 丈八蛇矛用 `askForDiscard` 选两张；`candidates` 用手牌；AI 是否恰好返回 2 张；会不会重入；子牌顺序/去重；只有 1 张牌时怎么办 | **部分成立** | 不重入 ✓（`askForDiscard` 只走 `this.ask`，`room.ts:585-599`，不发 `CardAsked`）；「AI 会返回恰好 2 张」**不成立** → **CR-1**；`createVirtualCard` 签名与去重见 minor 3/4；「1 张牌时怎么办」方案无判据 → CR-1 |
| 6 | 顺序「八卦阵 → 丈八 → 贯石斧 → 方天 → 青釭」，理由是青釭剑依赖八卦阵才测得全 | **成立（弱）** | M1 防具 2 件（`tests/equipment.test.ts:17-28` 断言 `armor: 2`）；仁王盾走 `SlashEffected`（`basic.ts:53`）、八卦阵走 `CardAsked`（`room.ts:448`）= **两条不同路径**，所以「青釭剑要在八卦阵落地后才测得到 CardAsked 那一臂」✓ 真依赖（只是测试依赖，不是实现依赖）。另外一条更强理由方案没写：青釭剑要回头改 八卦阵/仁王盾 的 `triggerable`，放最后避免返工 |
| 7 | 承重项：`EQUIPMENT_SKILLS` 注册、PENDING 删法、5 件 desc、验收自动化、是否会破坏未写的 19/20 | **部分成立** | `EQUIPMENT_SKILLS` **方案没提**（minor 1）；PENDING 删法 ✓（`equipment-cards.test.ts:557-573`）；desc 4/5 精确、丈八蛇矛半覆盖（minor 6）；「验收全是自动化」✓（`src/web` 仍 M0 骨架，`phase19/tasks.md` 勾选 0）；**不会破坏** 19/20：4 处改动全是加字段（`Player` 加字段、`TriggerSkill`/`defineSkill` 加钩子、`CardEffectStruct` 加可选字段、数组加项），`Agent`/`CardAskedStruct`/`Notify` 的现有签名都不动 |
| 8 | 5 件放一个 change 合不合适、要不要再拆 | **成立（不拆）** | 见「总结论 2」；另：切分档已记录同一结论并把旧理由作废（`docs/decisions/20261016-M1收尾的切分顺序与AI口径.md:163-169`） |

---

## 总结论 1：青釭剑的标记在**所有**退出路径上都能清掉吗？

**不能。** 标记写在 `Event.TargetChosen`（`card-use.ts:153`），清理只在
`Event.CardFinished`（`card-use.ts:195`）——而 `CardFinished` 在 `useCard` 里**只有一个发射点，
且不在任何 `finally` / `catch` 里**（`:196-199` 的 `finally` 只补 `def.onUsed`）。

逐条核过的路径（发射点之前的每一步都是「标记还没写」，不必列）：

| # | 路径 | `CardFinished` 发不发 | 结论 |
|---|---|---|---|
| 0 | **`TargetChosen` 之前的任何一步抛出**（禁限 `:71`、`onUse` `:94`、目标校验 `:97`、`PreCardUsed` `:106`、桌面前移动 `:128`、`CardUsed` `:137`、`TargetChoosing` `:140`、`TargetConfirming` `:146`） | 不发 | **无泄漏**（标记还没写） |
| 1 | 正常路径 | 发（`:195`） | 清 ✓ |
| 2 | 这张牌被无懈取消（`settlement.ts:42-43`） | 发 | 清 ✓（【杀】本身不可被无懈，`cardDefOf('slash').isCancelable` 未覆写 → 恒假，`card-def.ts:103`） |
| 3 | 目标在结算前阵亡（`basic.ts:63` 早退） | 发 | 清 ✓ |
| 4 | `use.to` 被技能改空（`card-use.ts:152` 跳过 `TargetChosen`） | 发 | 清 ✓（标记根本没写） |
| 5 | **目标被 `TargetConfirmed` 后又被摘掉**（`useCard` 照常走完） | 发 | 清 ✓ —— **前提是清理按 card id 遍历全体玩家**；若按 `use.to` 清则会漏（minor 2） |
| 6 | **使用者/目标在结算中阵亡**（伤害链、濒死、`BuryVictim`） | 发 | 清 ✓（`useCard` 里没有任何 `from.alive` / `to.alive` 早退分支） |
| 7 | **`TargetChosen` 之后任一步抛出**：`TargetConfirmed` 循环 `:156-158`、`cardEffect`（→ `CardEffected` 技能、无懈询问、`damage`、濒死、`judge`）`:170`、`def.onUsed` `:180`、桌面→弃牌的 `moveCardsAtomic` `:187-193`、以及 `CardFinished` 自身某个技能先抛出 | **不发** | **泄漏** ✗ |
| 8 | `useCard` 抛异常 | 不发 | **泄漏** ✗（方案已诚实记录这一条） |

路径 7/8 的现实触发例子（不是「局面已经坏了」那么远）：
- `judge.ts:44-47`「牌堆与弃牌堆都空了」——**八卦阵的判定**正好跑在 `TargetChosen` 之后（jink 询问期），
  两堆都空时抛错 → 泄漏；
- 将来任何被捕获的中断（参照 `room.cpp:3200-3220` 的 `catch (TriggerEvent)`，M2 的「回合中断」就要它）；
- 测试里 `expect(...).rejects.toThrow()` 之后继续断言这个 room。

而且**同一根因还欠一笔**：异常路径上那张牌**永远留在 `Place.Table`**（`useCard` 的 `finally`
不搬它，参照 `room.cpp:3202-3210` 搬）。

**结论与要求**：今天的爆炸半径被「引擎无 catch，异常即整局死」限制住了，所以不是 critical；
但「装上青釭剑后防具永久失效」这个静默错规则的**开关在别人手里**（任何一处 catch），
不能只记注释。**二选一**：换零状态设计（MJ-2 的 (b)），或补 `useCard` 的异常收尾 + 一条
「技能抛出 → 标记已清 / 桌面牌已进弃牌堆」的用例。

---

## 总结论 2：这 5 件要不要再拆？

**不拆，一个 change（`phase21`）做完 5 件。** 理由：

1. **项目判据的原文**是「这个 change 做完，能不能用一条可观察的验收标准证明它对」。5 件各有一条
   独立可写的验收（触发/成本/效果/不触发），而且**共享同一份收尾验收**——`PENDING` 集合逐个删空
   （`equipment-cards.test.ts:557-573`），这是「一个 change 一个终态」的教科书形状。
   先例：`phase11` 一次做 12 个锦囊牌型、`phase14` 一次做 12 件装备，验收面同样多。
2. **拆分反而制造耦合**：青釭剑要改八卦阵的 `triggerable`，八卦阵的用例也要加「被青釭剑无视」
   一条。拆开后**两个 change 互改对方的代码与测试**，而它们本来在同一个文件里。
   5 件中有 3 件落在 `equipment-skills.ts`，1 件同时落 `player.ts`。
3. **同一条切分线已经审过一次并否掉了**：`docs/decisions/20261016-M1收尾的切分顺序与AI口径.md:163-169`
   「被否掉的方案：把 `21` 再拆一次……不必再拆」，并且已经把旧理由（命名约定）作废。
4. 若一定要拆，唯一站得住的切法是 **`phase21` = 八卦阵 + 丈八蛇矛（`CardAsked` 家族，共用
   `provided` 地基）**、**`phase22` = 贯石斧 + 方天画戟 + 青釭剑**——但按第 2 条，青釭剑会在 `phase22`
   回头改 `phase21` 的八卦阵与用例，收益被抵消。**不推荐。**

（`phase19`/`phase20` 尚未实施这一点**不构成**拆分理由；它与「5 件一个 change」正交。）

---

## 总评

**需改后执行。**

必须先落（否则实施即带一个必崩点）：
1. **CR-1** 丈八蛇矛补「手牌 ≥2」判据 + 对应用例。
2. **MJ-3** 定死方天画戟钩子签名（`(self, card)`）、`defineSkill` 同步加该字段、判据写全
   （`hand.length === 1 && hand[0].id === card.id`）。
3. **MJ-1 / MJ-2** 青釭剑二选一：零状态（首选）或补 `useCard` 异常收尾 + 用例。**不接受「记一笔注释」。**
4. **MJ-6** 贯石斧改走 `CardEffectStruct` 的负载字段（照仁王盾先例），不抽函数；同时把对参照的
   描述改对（参照是 `slashResult(effect, NULL)` 重入同一命中入口）。
5. **MJ-5** 提案里引 `20261016-M1收尾的切分顺序与AI口径.md`，写清提前做 `21` 的理由（或先改决策档）。

注意项（写进 spec / 验收 / 偏离记录即可）：MJ-4、minor 1–8。

**未核/未做的**：`pnpm build` 未跑（改动前基线无意义）；`docs/prototype/` 与素材通道未看；
未逐个复核 `src/data/equips.json` 的槽位与范围（`tests/equipment.test.ts` 已钉住，方案没改这部分）。
