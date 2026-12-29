# Design

## Context

本 change 的技术前提，全部来自已落地的既有结构：

- **事件总线已就位**（phase04–07）：`Room.trigger(event, payload, target)` 一路 `await`，技能三段式 `triggerable → cost → effect`，返回值语义是「打断」而非「成功与否」。伤害链的每一道通知都只是这个总线的普通调用，**不需要新机制**。
- **`Room.damageStack` 已声明**（`room.ts`）：`readonly damageStack: DamageStruct[]`，注释写明「嵌套伤害要读当前伤害上下文」。本 change 是它的第一个写入者。
- **`DamageStruct` 已定义**（`types.ts`）：`from?` / `to` / `damage` / `nature` / `card?` / `chain` / `transferredFrom?`。缺的只有「是否被防止」。
- **`hp` 目前是公开可写字段**（`player.ts`），全仓只有构造期的 `this.hp = maxHp` 一处赋值、两处读取（`web/presenter.ts` 的体力显示、`gamerule.ts` 的弃牌数计算）。
- **`Room` 的薄方法模式已定**：`Room.useCard` / `Room.cardEffect` / `Room.usableCardsOf` 都是「Room 上留一个方法，实现放在独立模块里」（`card-use.ts` / `settlement.ts`）。伤害链照这个形状。
- **参照来源**：`D:\GitRepository\QSanguosha` 的 `Room::damage`（`room.cpp:3401-3488`）、`Room::loseHp`（`:3244-3276`）、`Room::recover`（`:3337-3361`）、`Room::applyDamage`（`:3319-3335`）。**只读**。

## Goals / Non-Goals

**Goals:**

- 让「伤害」成为一个**有序、可拦截、可改写、可防止**的单一路径，事件顺序与参照逐条对齐（顺序就是 M2 技能的契约）。
- 让体力只能经唯一入口改写，并在入口上钉死钳制口径（只钳上限）。
- 让「失去体力」与「造成伤害」在事件面上彻底分开（前者不发伤害事件），但共享扣减之后的后续（phase10 的濒死入口）。

**Non-Goals:**

- 濒死与死亡（phase10）。
- 伤害转移与铁索连环传导（M1.5 才有消费者）。
- 体力类事件（`HpChanged` 一族）。
- 减体力上限、更换体力上限。
- 任何牌型行为（phase09 起才有牌会被真的打出来）。

## Decisions

### D1：扣体力内联在伤害链里，不另建 GameRule 层

参照把实际扣血放在 `DamageDone` 的 **GameRule handler** 里（`gamerule.cpp:577-592` 调 `Room::applyDamage`），而不是 `Room::damage` 本体。原因是参照的 GameRule 是可插拔的规则层，身份局/国战各有一套。

本项目没有也不打算有这一层（`gamerule.ts` 目前只是「各阶段的通用工作」）。**决定**：在 `DamageDone` 与 `Damage` 之间直接扣血，位置与参照完全一致，只是不再绕一层回调。

- 否掉的方案 A：建一个规则层专为扣血。为一个动作造一层间接，且那个层在 M1 只有一个成员。
- 否掉的方案 B：让 `DamageDone` 的监听者扣血。那会让「谁负责扣血」变成隐式约定，且扣血时机取决于监听者注册顺序。

### D2：`Predamage` 返回真直接 return，不发 `DamageComplete`

这是参照 `room.cpp:3416` 的真实行为，也修正了本 change 规划期的一处误读（曾以为「`DamageComplete` 无条件发」适用于全部防止路径）。

两种防止的范围不同，必须照抄：`Predamage` 在 do-while **之外**，返回真即 `return`，`DamageComplete`（`:3470`）根本到不了；链中三道在循环内，返回真是 `break`，会走到循环外，于是 `prevented = true` 且 `DamageComplete` 照发。「无条件」只对后三种成立。

### D3：体力写入收敛到 `Player.setHp`，`hp` 收窄为私有

现在的 `hp` 是公开字段，任何模块都能 `player.hp -= 1` 绕过一切。伤害链一旦落地，这种旁路会让「事件发了但体力没变」「体力变了但没发事件」变成常态。

**决定**：`hp` 改私有 + getter，写入只经 `setHp(n)`。三处读点走 getter，不受影响。

- 否掉的方案：保留公开字段 + 约定「别直接写」。约定挡不住第三次改动。
- **这条不是 spec 级的 requirement**：它是类型系统强制的接口约束，没有可观察的行为、写不出能跑的验收用例（spec 里曾有一条「体力只有一个写入口」，审查时按「spec 不写实现细节」删掉了——约束本身留在本条决定里，由 `hp` 私有保证）。

### D4：不钳体力下限

`hp` 允许为负（照 `applyDamage`，参照无下钳）。理由不是「照抄」而是规则本身：**「这个角色还需要几张【桃】」就是 `1 - hp`**（`gamerule.cpp:276-281` 的提示数值、`room.cpp:1691` 的询问负载都是这么算的）。若在这里钳到 0，濒死的「还差几张」就丢了信息，只能另存一个字段，反而更复杂。

`recover` 反过来必须钳上限（`qMin(hp + recover, maxHp)`，`room.cpp:3349`），否则会出现体力超过上限的状态。

**口径更正**：`docs/里程碑清单.md` 把本 change 的验收写成「体力**上下限**钳制」。实际是**只钳上限**，spec 里已按此写明。照「上下限都钳」实现会与 phase10 的 `1 - hp` 冲突。

### D5：不引入体力类事件

参照有一整套 `PreHpLost` / `PostHpReduced` / `PreHpRecover` / `HpRecover` / `HpChanged` / `MaxHpChanged`。M1 的监听者数量是**零**——标准版 108 张牌与 M1 的技能集里，没有任何一个监听体力变化本身。它们的真正消费者是 M2（如「受到的伤害减 1」类技能的相邻机制）与 M1.5 的白银狮子（`HpRecover`）。

**决定**：现在不建。phase10 的濒死检查内联在 `damage()` / `loseHp()` 的收尾（两个调用点），不经过事件。

- 代价：M2 加技能时要回头补事件，改的是核心函数。
- 收益：M1 少六个「永远返回假」的事件枚举项与六次空遍历。

这是本 change 的**主动偏离之一**（另一处是下面 D6 的负数守卫），写在这里以免后续当成漏做。

### D6：`loseHp` 与 `damage` 共用扣血出口，但不共用过程

参照的 `loseHp` 完全不走伤害事件（`room.cpp:3244-3276`：只有 `PreHpLost` → 扣血 → `PostHpReduced`）。本项目同理：两条路径各自走到「体力已扣减」这个状态，之后的后续（phase10 的濒死判定）由同一处承接。

不把 `loseHp` 实现成「数量为 n、无来源的伤害」：那样会让「失去体力」触发一切伤害类技能（M2 的受伤触发技能会因此错误发动），这是规则上的实质差别，不是实现风格问题。

**第二处主动偏离**：`loseHp` 与 `recover` 对**负数**数量抛错。参照没有任何守卫——`loseHp` 只在 debug 构建下 `Q_ASSERT(lose > 0)`（release 下负数会让「失去体力」变成回血），`recover` 的 `qMin(hp + n, maxHp)` 对负数静默扣血。本项目把「方向反了」当作调用方的 bug 当场抛出，而不是让它变成方向相反的效果。`n === 0` 是空操作、不抛——「失去 0 点」是合法形态。

代价：将来若有人实现一个「把失去量削减到负数」的技能，参照静默不发生，这里会炸。届时应把守卫改成钳制，而不是删掉。

## Risks / Trade-offs

- **[事件的顺序是隐式契约，写错了在 M1 看不出来]** → 用 golden log 测试钉住十条通知的**名字序列**，而不是只断言「体力变了」。M2 加技能时这条测试是唯一能防回归的东西。
- **[`hp` 收窄可能碰到本 change 没覆盖的写入点]** → 实施第一步先 `grep -rn "\.hp *=" src tests` 确认零命中；若命中，先判断是「该走 `setHp`」还是「该保留」。
- **[`room.damageStack` 的复位路径]** → 用 `try/finally` 保证异常路径也出栈，否则后续所有伤害都会读到过期的「当前伤害」。
- **[事件负载可变（`ConfirmDamage` 能改数量与属性）与「负载是否该被复用」]** → 一次伤害结算内**用同一个负载对象**贯穿到底（照参照的 `QVariant qdata` 反复重读），不要每道通知新建对象，否则 `ConfirmDamage` 的改写会丢。
- **[`Nature` 已有 `Fire` / `Thunder` 但没有牌会产生它们]** → 本 change 不造火杀/雷杀（M1.5），测试里手工构造 `DamageStruct` 验证属性可改写即可。

## Open Questions

- **体力变化不通知表现层**：参照在扣血/回血时会广播一条「体力已变」给客户端（`room.cpp:3329-3333`），本 change 的三条路径都**不调 `room.notify`**（`Notify` 里也没有这一档）。M1a 的演示页只在回合结束与摸牌时重绘，所以伤害落地后 UI 要到回合末才更新体力。这条**有意留到 phase19**（`Notify.CardUsed` 那一条已由里程碑划给 phase19，本项与它同类），但要注意**里程碑并没有明写体力通知**——phase19 的 proposal 要自己把它加进去，别以为已经排期。（审查提出过这点，记为已知欠账而非漏做。）
- **`DamageStruct.chain` 与 `transferredFrom` 在 M1 始终保持默认值**（`false` / `undefined`），本 change 不读也不写它们之外的逻辑。M1.5 引入铁索时再补传导路径——届时要重新审视 `ConfirmDamage` 的前置条件（`!chain && !transfer`）是否仍然只挡这一道。
