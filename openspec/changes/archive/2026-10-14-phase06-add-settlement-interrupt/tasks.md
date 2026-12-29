# Tasks

> 每组自带测试。每组结束跑 `pnpm lint && pnpm test && pnpm build`，不允许红着进入下一组。
> 偏离清单见 `proposal.md`；技术决定见 `design.md`（D1–D6）。

## 1. 类型与事件

- [x] 1.1 `CardEffectStruct` 加 `nullified` 字段（默认假）。验证：类型检查通过
- [x] 1.2 `event.ts` 加 `CardEffected` 事件与负载映射，并在注释里写清 payload 可变的三条契约（就地改、一律 `return false`、改的是这一次结算）。验证：写一个技能监听它并改 `nullified`，断言改动生效

## 2. 单目标结算

- [x] 2.1 `src/engine/settlement.ts` 的 `cardEffect(room, effect)`：触发 `CardEffected` → 若 `effect.nullified` 为真则跳过 `onEffect` → 否则调该牌型的 `onEffect`。返回 **true = 生效了**。验证：`tests/settlement.test.ts` 覆盖「未拦截 → 真」「被拦截 → 假」两条
- [x] 2.2 返回值的定义写进注释，并点明参照仓库那一处的局部变量 `cancel` 是**反的**（`room.cpp:3375-3391`）。验证：注释存在且与实现一致（人读）
- [x] 2.3 `CardDef.isCancelable(effect)`：可选方法，默认 false；`Room.isCanceled(effect)` 骨架恒返回假，且 `cardEffect` **真的调它**（不是死代码）。验证：单测断言默认不可抵消；给一个覆写为真的牌型，断言 `isCancelable` 返回真

## 3. 接进主流程

- [x] 3.1 `card-use.ts` 的逐目标那一步由「直接调 `onEffect`」改为「调 `cardEffect`」。验证：`tests/card-use.test.ts` 全绿（主流程其余部分行为不变）
- [x] 3.2 取消只跳过牌的生效：第一个目标被取消时第二个照常结算。验证：单测一条
- [x] 3.3 全部目标被取消时牌照常进弃牌堆、主流程照常走完（含 `CardFinished`）。验证：单测一条，断言弃牌堆里有这张牌且结束事件发过
- [x] 3.4 `CardEffected` 是**逐目标**事件。验证：两个目标的牌 → 该事件触发 2 次

## 4. 收口验证

- [x] 4.1 全量闸门：`pnpm lint && pnpm test && pnpm build` 全绿
- [x] 4.2 固定种子自对弈冒烟（`tests/smoke.test.ts`）通过
- [x] 4.3 核对 `proposal.md` 的 6 项偏离清单与 `design.md` 的 6 项决定；实施中若有改动同步更新
- [x] 4.4 确认 `src/engine/**` 仍零浏览器 API、无 `Math.random`、不 import `src/web/**`

## Workflow follow-up

- 按 `/gg-apply` 跑独立 agent 对抗式审查，默认 3 轮修复循环。
- 全部通过后 `/opsx:archive` 归档，产出 `engine/settlement-interrupt` 主 spec，并向 `engine/card-system` 追加一条改动。
