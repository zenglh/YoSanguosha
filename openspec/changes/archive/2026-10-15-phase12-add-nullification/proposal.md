# Proposal

## Why

`Room.isCanceled` 是 phase06 明确留下的**骨架**（恒返回「未抵消」），phase11 又把 9 张锦囊的「可被抵消」都声明好了——现在缺的是**真去问一圈谁打无懈**。没有它，牌堆里 4 张无懈可击是死牌，而且**锦囊的强度整体失衡**（南蛮、万箭、决斗、顺手牵羊全都无法被拦住）。

## What Changes

- **把 `Room.isCanceled` 换成真实现**：可被抵消时，按行动顺序问一圈**手牌里有能用的无懈**的存活角色；第一个应答的人打出【无懈可击】，这次对目标的生效即被抵消。
- **对拼递归**：新打出的无懈可击本身也是「对着上一张牌生效的锦囊」，所以它也可以被再一张无懈抵消——**奇数层生效、偶数层失效**。参照用调用栈递归实现，本项目同样直接递归。
- **无懈本身作为牌**：永不可主动使用（只在被问到时打出）、目标固定、处理方式是「响应」；它走**主动使用流程**（不是「打出」路径）——因为要真的产生「使用」语义并把牌照常送进弃牌堆。
- **不新增表现层通知**：无懈的询问复用既有的「问一张牌」通知。参照里那个「技能可以阻止某人被问」的挂点（`TrickCardCanceling`）M1 无消费者，留 `shortcut:` 注释。

## Capabilities

### New Capabilities

（无。）

### Modified Capabilities

- `engine/settlement-interrupt`: 追加「被抵消的判定怎么问、对拼怎么递归」——phase06 只定义了「取消之后跳过什么」与「怎么声明可被抵消」，没有定义**谁来取消**。

## Impact

**新增文件**
- `tests/nullification.test.ts`

**改动既有文件**
- `src/engine/room.ts` —— `isCanceled` 的真实现 + `askForNullification`（对拼递归）
- `src/engine/cards/tricks.ts` —— 注册 `nullification` 牌型（与 9 张锦囊同文件：都是锦囊）
- `tests/settlement.test.ts` —— 那条「骨架仍返回未抵消」的用例要确认仍然成立（空手牌局面下仍返回未抵消，**预期不用改**）

**不改**：`engine/settlement-interrupt` 已定的四条语义（单目标入口、负载可改写、可被抵消的声明、取消只跳过生效）一个字都不动。
