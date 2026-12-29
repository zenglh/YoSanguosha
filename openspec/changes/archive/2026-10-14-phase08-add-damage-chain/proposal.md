# Proposal

## Why

引擎至今**不会扣体力**。`DamageStruct` 类型在 `types.ts` 里已定义、`Room.damageStack` 已留好，但没有任何代码把「受到 1 点伤害」变成「体力 -1」——`hp` 是构造期设好就再没人改过的数字。这让 phase09 起的一切牌行为都无处落脚：【杀】打中了也没有后果，【桃】没有可回的血，濒死无从谈起。

伤害链同时是技能体系的地基：M2 的受伤触发类技能（奸雄、遗计、反馈…）全部挂在伤害链的事件上，十个事件的**顺序**就是它们的契约。晚做会让后续每一个 change 都要绕开这块空缺。

## What Changes

- 新增 **`src/engine/damage.ts`**：伤害链与体力变化的全部实现。
  - `damage(room, damage)`：按参照 `Room::damage`（`room.cpp:3401-3488`）的顺序发出**十条事件**——`ConfirmDamage`（仅非连环非转移时）→ `Predamage` → `DamageForseen` → `DamageCaused` → `DamageInflicted` → `PreDamageDone` → `DamageDone` → `Damage` → `Damaged` → `DamageComplete`。**`DamageComplete` 无条件发出的说法只对链中被防止的三道成立**：`Predamage`（第 2 道）返回真是**整个伤害作废直接返回**（`room.cpp:3416`），连 `DamageComplete` 都不发；链中三道（3/4/5）返回真只跳掉剩余通知，`DamageComplete` 照发并带「已被防止」标记（`room.cpp:3466-3470`）。
  - `loseHp(room, player, n)`：**不走任何伤害事件**、不构造 `DamageStruct`（照 `room.cpp:3244-3276`）。
  - `recover(room, player, n)`：已满血或已阵亡直接返回；回复量**上钳到 `maxHp`**（照 `room.cpp:3337-3361`）。
- **`DamageStruct` 补 `prevented?: boolean`**：伤害被防止时置真，供 `DamageComplete` 的监听者分辨「没打成」与「打成了但被免掉」。
- **`Player` 补三个成员**：`setHp(n)`（体力写入的唯一入口）、`getLostHp()`、`isWounded()`。`hp` 字段收窄为私有 + getter，杜绝绕过伤害链直接改体力。
- **`Event` 补 6 个**：`ConfirmDamage` / `Predamage` / `DamageForseen` / `PreDamageDone` / `DamageDone` / `Damage`（与已有的 `DamageCaused` / `DamageInflicted` / `Damaged` / `DamageComplete` 合成十条链），并在 `EventPayloadMap` 里登记为 `DamageStruct`。

**BREAKING**：`Player.hp` 由公开可写字段变为私有 + getter。全仓目前只有构造期赋值（`player.ts`），读点两处（`web/presenter.ts`、`gamerule.ts`）走 getter 不受影响。

## Capabilities

### New Capabilities

- `engine/damage-and-death`: 伤害与体力变化的规则面——一次伤害要经过哪十道事件、防生与防止的表达、体力增减的钳制口径与唯一写入口。濒死与死亡**不在本 change**（phase10 增量追加到同一个 capability）。

### Modified Capabilities

（无。`engine/settlement-interrupt` 的「取消只跳过牌的生效」不变——「取消」是无懈那条路，与本 change 的「防止」是两回事。）

## Impact

**新增文件**
- `src/engine/damage.ts` —— `damage()` / `loseHp()` / `recover()`
- `tests/damage.test.ts` —— 十条事件的 golden log 与体力钳制

**改动既有文件**
- `src/engine/types.ts` —— `DamageStruct` 加 `prevented?`
- `src/engine/player.ts` —— `setHp()` / `getLostHp()` / `isWounded()`；`hp` 收窄
- `src/engine/event.ts` —— 补 6 个事件与负载类型
- `src/engine/room.ts` —— 薄方法 `Room.damage()` / `Room.loseHp()` / `Room.recover()`（照既有 `useCard` / `cardEffect` 的「Room 提供入口、实现在模块里」的形状）
- `src/engine/index.ts` —— 导出

**有意不做**（详见 design 的 Open Questions）
- **不引入体力类事件**（`PreHpLost` / `PostHpReduced` / `PreHpRecover` / `HpRecover` / `HpChanged` / `MaxHpChanged`）：M1 零监听者。phase10 的濒死检查内联在 `damage()` / `loseHp()` 收尾。
- **体力只钳上限、不钳下限**：`hp` 可以为负，照参照 `applyDamage`（无下钳）。「此角色需要几张桃」正是用 `1 - hp` 表达的。`docs/里程碑清单.md` 把本 change 的验收写成「体力**上下限**钳制」，本 change 在 spec 里更正为「上限钳到 `maxHp`、下限不钳」，避免被后续当成漏做。
- **不实现 `setMaxHp` / 减体力上限**：M1 没有减上限的机制，`maxHp` 仍是构造参数。
- **不实现伤害转移与铁索传导**：两者都要读「当前伤害」的副作用载体（参照用 `tag`），M1 无消费者，铁索在 M1.5。
