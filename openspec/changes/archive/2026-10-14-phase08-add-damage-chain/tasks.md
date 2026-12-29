# Tasks

> 每组自带测试。每组结束跑 `pnpm lint && pnpm test && pnpm build`，不允许红着进入下一组。
> 有意不做的清单见 `proposal.md`；技术决定见 `design.md`（D1–D6）。

## 1. 前置核查与类型

- [x] 1.1 `grep -rn "\.hp *=" src tests` 确认体力赋值只有构造期一处。命中其它写法先判断归类再动手。验证：命令输出只含 `player.ts` 的构造器
- [x] 1.2 `types.ts` 的 `DamageStruct` 加 `prevented?: boolean`（省略即假，与 `CardEffectStruct.nullified` 同约定）。验证：类型检查通过
- [x] 1.3 `event.ts` 补 6 个事件 `ConfirmDamage` / `Predamage` / `DamageForseen` / `PreDamageDone` / `DamageDone` / `Damage`，并在 `EventPayloadMap` 里登记为 `DamageStruct`。验证：类型检查通过；`event.ts` 里伤害段共 10 个事件
- [x] 1.4 `Player` 的 `hp` 改私有 + getter，新增 `setHp(n)` 与 `getLostHp()` / `isWounded()`。读写点（`web/presenter.ts`、`gamerule.ts`）改走 getter。验证：`pnpm test` 全绿（既有用例不因收窄而红）

## 2. 伤害链

- [x] 2.1 `src/engine/damage.ts` 的 `damage(room, damage)`：目标已阵亡早退 → `ConfirmDamage`（仅非 `chain` 且非转移）→ `Predamage`（真则**直接 return，不发 `DamageComplete`**，design D2）→ 链内四步。验证：单测断言「无来源的伤害不发 `DamageCaused` 与 `Damage`」
- [x] 2.2 链内的防止分支：`DamageForseen` / `DamageCaused` / `DamageInflicted` 返回真 → 跳过剩余通知、不扣体力，走到收尾时置 `prevented`。验证：单测三条，各断言体力不变且 `prevented` 为真
- [x] 2.3 扣体力落在 `DamageDone` 与 `Damage` 之间（design D1）。验证：单测断言体力在 `DamageDone` 之后、`Damage` 之前已减少（用监听者读 `player.hp` 的快照序列）
- [x] 2.4 `room.damageStack` 的压栈与出栈用 `try/finally`。验证：单测两条（伤害进行中读得到当前伤害、结算完毕后不再指向它）
- [x] 2.5 收尾的 `DamageComplete` 无条件发出（链中被防止也发）。验证：单测断言被防止路径下 `DamageComplete` 仍出现一次
- [x] 2.6 一次结算内**复用同一个负载对象**，`ConfirmDamage` 的改写（数量与属性）在后续通知里读得到。验证：单测两条（改数量后体力少减 2、改属性后后续读到火）

## 3. 失去体力与回复

- [x] 3.1 `loseHp(room, player, n)`：只扣体力，不发任何伤害通知（design D6）。验证：单测断言十道通知一道都没发，体力减少 n
- [x] 3.2 `recover(room, player, n)`：已满体力或已阵亡直接返回；否则回复并**钳到 `maxHp`**。验证：单测四条（普通回复 / 超上限 / 满体力 / 已阵亡）
- [x] 3.3 体力可为负：伤害扣到 0 以下不钳（design D4）。验证：单测「体力 1 受 3 点伤害 → -2」
- [x] 3.4 `getLostHp()` / `isWounded()`。验证：单测三条（已受伤 / 未受伤 / 体力为负时 `getLostHp` 取上限不被体力拉高）

## 4. 接线与收口

- [x] 4.1 `Room` 上留薄方法 `damage()` / `loseHp()` / `recover()`，实现在 `damage.ts`（照 `useCard` / `cardEffect` 的形状）。验证：`index.ts` 导出后从 `../src/engine` 能取到三个函数
- [x] 4.2 `tests/damage.test.ts` 补一条完整的 golden log：一次普通伤害的**十个通知名按序**相等（顺序即 M2 技能的契约，design 的 Risks 第一条）。验证：该用例通过
- [x] 4.3 全量闸门：`pnpm lint && pnpm test && pnpm build` 全绿
- [x] 4.4 核对 `proposal.md` 的四项「有意不做」与 `design.md` 的 D1–D6；实施中若有改动同步更新。特别确认 D5（不引体力类事件）与 D4（只钳上限）没有被实现悄悄推翻
- [x] 4.5 确认 `src/engine/**` 仍零浏览器 API、无 `Math.random`、不 import `src/web/**`

## Workflow follow-up

- 按 `/gg-apply` 跑独立 agent 对抗式审查，默认 3 轮修复循环。
- 全部通过后 `/opsx:archive` 归档，产出 `engine/damage-and-death` 主 spec。
