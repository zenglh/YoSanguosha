# Proposal

## Why

phase05 的用牌主流程走到「逐目标生效」那一步时**直接调 `onEffect`**——中间没有任何可以插手的点。但三国杀里最要命的一类机制恰恰在那个点上：锦囊在生效**之前**可以被抵消，而且抵消本身还能被再抵消（【无懈可击】）。M2 的一大批技能也挂在「目标生效前」这个位置。

本 change 把那一步换成**可中断的逐目标结算**。

## What Changes

- 新增 **`Room.cardEffect(effect)`**：**单目标**结算。顺序照参照 `Room::cardEffect`（`src/server/room.cpp:3373-3391`）：触发**生效事件** → （若未被取消）调该牌型的 `onEffect`。
- **目标循环仍在 `useCard` 里**（照 phase05 的 D1，也照参照：循环在 `card->use`，`cardEffect` 只结算一个目标）。本 change 把 phase05 那一步的直调 `onEffect` 换成 `cardEffect`。
- 新增 `CardDef.isCancelable(effect)`：这张牌的这个目标**能否被抵消**。默认 `false`；phase12 的锦囊会覆写为可真。
- 新增 `Room.isCanceled(effect)` **骨架**：恒返回「未取消」。真实现是「询问无懈可击」，属 phase12。
- 新增**预置无效**通道：技能在生效事件里把 `effect.nullified` 置真 → 跳过 `onEffect`。这是本 change 内**唯一可测的取消来源**。
- 取消的后果照参照：**只跳过 `onEffect`**，不影响后续目标、不影响牌进弃牌堆。
- `CardEffectStruct` 加 `nullified` 字段。

**BREAKING**：`CardDef` 接口新增一个可选方法（有默认实现，不破坏既有注册的 `CardDef`）。

## Capabilities

### New Capabilities

- `engine/settlement-interrupt`: 一次用牌里「每个目标各自结算」这一步的结构——单目标结算入口、可被取消的判定、以及取消之后跳过什么、不跳过什么。

### Modified Capabilities

- `engine/card-system`: phase05 的「目标生效各自一次」那条需求从「直接调生效」改成「经可中断的单目标结算」。需求正文随之更新。

## Impact

**新增文件**
- `src/engine/settlement.ts` —— `cardEffect` 与取消判定
- `tests/settlement.test.ts`

**改动既有文件**
- `src/engine/types.ts` —— `CardEffectStruct` 加 `nullified`
- `src/engine/event.ts` —— 加 `CardEffected` 事件与负载映射
- `src/engine/card-def.ts` —— 加 `isCancelable`（默认 false）
- `src/engine/card-use.ts` —— 逐目标那一步改走 `cardEffect`
- `src/engine/room.ts` —— `cardEffect` 薄方法与 `isCanceled` 骨架（`index.ts` 不必动：`Room` 已导出，`CardEffectStruct` 随 `export * from './types'` 出去）

**下游依赖**
- phase11 的锦囊把 `isCancelable` 覆写为可真
- phase12 把 `isCanceled` 的骨架换成真实的无懈可击询问
- M2 的技能在生效事件里改 `nullified` 或改目标

**与参照仓库的行为偏离（有意）**

1. **`cardEffect` 的返回值命名取正**。参照的实现里局部变量叫 `cancel` 但语义是反的（`room.cpp:3375-3391`），调用方也照反着用（`gamerule.cpp:199-201`：`if (!on_effect) onNullified(...)`）。本项目**明确定义为「true = 效果成立了」**，并在注释里点明参照是反的——否则接手的人一定会「修正」成错的。
2. **`CardEffect` 与 `PostCardEffected` 两个事件不做**。参照仓库里它们**没有任何处理器**（空钩子）。本 change 只做有处理器的那个（`CardEffected`）。
3. **不加 GameRule 这一层**。参照的取消判定与 `onEffect` 调用写在 GameRule 的 `CardEffected` 处理器里（`src/server/gamerule.cpp:638-655`）；本项目只有一个模式，直接写在 `Room.cardEffect` 里。由此带来的差别：我们的取消判定发生在**触发链返回之后**，参照则发生在**链内**（处理器 `return true` 截断传播）。参照的 GameRule 优先级是 0、普通技能默认 3（`skill.cpp:343`），所以两者对普通技能的可观测顺序一致；只有优先级 ≤ 0 的技能会先看到事件再被取消——M1/M2 没有这种技能。
4. **`isCanceled` 只留骨架**。参照的实现在 `room.cpp:1084-1119`（问无懈可击 + 国战连坐），本 change 不做询问，恒返回未取消。
5. **`CardEffected` 的「打断」返回值不作数**。参照里技能在链上 `return true` 同样会让 `Room::cardEffect` 报「未生效」（`room.cpp:3380-3381`）；本项目把**负载字段**定为取消的唯一通道，返回值只截断事件传播。代价：技能若照别的事件的惯例 `return true` 想取消，只会截断传播、不会取消结算——这是刻意的，`event.ts` 的注释与 spec 的「返回值不作数」都写明了。
6. **与【杀】有关的两条特殊化整体推迟到 phase09**（那时【杀】才有真实行为）：① 目标已死且这张牌不是【杀】时整段跳过（`room.cpp:3376`）；② 预置无效对【杀】不适用，杀的化解走【闪】（`gamerule.cpp:641`）。本 change 的取消通路对【杀】一样生效——M1 没有任何技能会置 `nullified`、也还没有伤害，两条都无可测路径。两条记在 `design.md` 的 Open Questions 与 `settlement.ts` 的注释里，phase09 必须一起补。
