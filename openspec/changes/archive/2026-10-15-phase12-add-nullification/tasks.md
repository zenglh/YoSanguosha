# Tasks

> 技术决定见 `design.md`（D1–D4）；本计划由一轮独立对抗审查过。

## 1. 无懈这张牌

- [x] 1.1 在 `src/engine/cards/tricks.ts` 注册 `nullification`：可使用性恒假、目标固定、处理方式「响应」、`isCancelable` 不声明（它自己不可被无懈——参照里它的 `target_fixed` 与可用性恒假已足够，**不需要额外声明**）。验证：单测两条（不在主动候选里 / 出现在响应候选里）

## 2. 询问与对拼

- [x] 2.1 `Room.askForNullification(card, from, to, positive)`：按行动顺序遍历存活角色，**只问候选非空的人**（D2）；每人一次**只问不动牌**的 `askForCard`；第一个应答者胜出。验证：单测三条（有人出 → 返回抵消 / 没人出 → 返回不抵消 / 手牌里没有无懈的人**不被询问**——用计数断言）
- [x] 2.2 有人出时：`useCard({from, card, to: [], reason: ResponseUse})`**先打出去**，再递归问下一层（D1/D4）。验证：单测两条（打出的无懈进弃牌堆且离开了手牌 / 同一张牌不会出现在下一层的候选里）
- [x] 2.3 对拼递归：`result = !askForNullification(card, responder, to, !positive)`，实现「奇数层生效、偶数层失效」；递归终止于「无人再打出」。验证：单测四条（一层抵消 / 两层恢复 / 三层再抵消 / 终止条件）
- [x] 2.4 `Room.isCanceled` 换成真实现：不可被抵消早退（骨架已有），否则调 `askForNullification(..., positive = true)`。验证：单测两条（不可被抵消的牌**不去问**、可被抵消的牌去问）
- [x] 2.5 参照的「技能阻止某人被询问」无 M1 消费者，留 `shortcut:` 注释。验证：注释在位、`grep` 到它

## 3. 与既有的三条语义咬合

- [x] 3.1 逐目标差异（phase11 的桃园结义）：同一次用牌里**一个目标被抵消、另一个照常生效**。验证：单测一条（断言第二次结算真的执行了）
- [x] 3.2 被抵消的**牌本身**照常进弃牌堆、用牌主流程照常走完（phase06 已定）。验证：单测一条
- [x] 3.3 `tests/settlement.test.ts` 那条「骨架仍返回未抵消」确认仍然成立（空手牌局面下没人能出无懈）——**若它红了，说明语义变了，先判断再改**。验证：该用例绿

## 4. 收口

- [x] 4.1 全量闸门：`pnpm lint && pnpm test && pnpm build` 全绿
- [x] 4.2 固定种子自对弈保持绿（本 change 引入「嵌套用牌」这条深链；两层/三层对拼也要能出现在自对弈里——牌堆里有 4 张无懈）
- [x] 4.3 确认 `design.md` 的 D1–D4 与实现一致；特别确认 D1（走主动使用而不是「打出」）没有被实现悄悄换成 `respondCard`
- [x] 4.4 确认 `src/engine/**` 与 `src/ai/**` 仍零浏览器 API、无 `Math.random`
- [x] 4.5 手工验收：`pnpm dev`，页面不报错、能跑完

## Workflow follow-up

- 按 `/gg-apply` 跑独立 agent 对抗式审查，默认 3 轮修复循环。
- 全部通过后 `/opsx:archive` 归档，把三条 ADDED requirement 并入 `engine/settlement-interrupt` 主 spec。
