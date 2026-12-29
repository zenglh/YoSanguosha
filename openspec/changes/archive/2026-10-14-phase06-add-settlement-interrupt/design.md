# Design

## Context

动机见 `proposal.md`。需求见 `specs/engine/settlement-interrupt/spec.md`。参照实现已核对到 `file:line`：`Room::cardEffect` `src/server/room.cpp:3373-3391`、GameRule 的 `CardEffected` 处理器 `src/server/gamerule.cpp:638-655`、`Room::isCanceled` `:1084-1119`、`Card::isCancelable` `src/core/card.h:144` + 默认实现 `card.cpp:779-781`。

既有形状约束做法：

- phase05 把 `Room.useCard` 的逐目标那一步写成「直接 `await cardDef.onEffect(...)`」。本 change **只替换那一步**，主流程其余部分不动。
- 事件总线用 phase02 确立的可变 payload 模式（`BeforeCardsMove` 同款）：监听者就地把 `effect.nullified` 置真，而不是靠事件返回值。
- `CardEffectStruct` 在 phase04 只定了 `{from, to, card}` 三个字段。

## Goals / Non-Goals

**Goals:**

- 逐目标结算有唯一入口，且这个入口**只结算一个目标**。
- 「能不能被抵消」的判定逐目标成立。
- 取消的后果精确到「只跳过牌的生效」。

**Non-Goals:**

- 不做无懈可击本体（phase12）——`isCanceled` 只留骨架。
- 不做「抵消的再抵消」（对拼递归）——phase12。
- 不做 `CardEffect` / `PostCardEffected` 两个事件（参照里它们没有处理器）。
- 不做改目标（phase05 已交付通道，真实用例属 phase11）。

## Decisions

### D1：`cardEffect` 只结算一个目标，循环留在 `useCard`

照参照：`Room::cardEffect` 单目标（`room.cpp:3373`），循环在 `Card::use`（`card.cpp:756`）。本项目的 `Card::use` 就是 `Room.useCard` 里的循环。

- **被否**：把循环塞进 `cardEffect`。那样「逐目标」这件事就没法在目标之间插入别的逻辑（参照里正是靠这个分层让 `nullified_list` 在循环外一次性算好）。

### D2：返回值的命名取正，并在注释里点明参照是反的

参照的实现里局部变量叫 `cancel`，但 `thread->trigger` 返回的是「是否被打断」，于是函数**返回 true = 效果成立**（`room.cpp:3375-3391`），调用方也照反着用（`gamerule.cpp:199-201`）。

本项目明确定义 `cardEffect` 返回 **true = 这个目标真的生效了**。注释里写清参照那一处是反的，避免后来的人「修正」成错的。

### D3：取消的来源在本 change 内只有「预置无效」

参照有两条取消来源：`effect.nullified`（技能预置）与 `Room::isCanceled`（问无懈可击，仅锦囊）。

本 change 实现第一条（可测），第二条留骨架 `Room.isCanceled(effect): Promise<boolean>` 恒返回假。**骨架留着是为了 phase12 接入时不必改 `cardEffect` 的调用方**——这与 phase03 给 `canSlash` 留 `isProhibited` 桩是同一种做法。

### D4：`isCancelable` 放在 `CardDef` 上，默认 false

参照：`Card::isCancelable` 默认 false（`card.cpp:779`），`TrickCard` 覆写为成员 `cancelable`（默认 true，`standard.cpp:53-56`）。本项目没有类层次，放在 `CardDef` 上、按 `objectName` 注册，默认 false。phase11 注册锦囊时覆写。

### D5：可变 payload 的契约复用 phase02 那套

监听者在生效事件里改 `effect.nullified`（以及将来的目标改向），**一律 `return false`**——返回 true 是「打断」语义，会让后续技能看不到这个事件。这条契约在 phase02 的 `BeforeCardsMove` 注释里已经写过，本 change 同样写进 `CardEffected` 的注释。

### D6：`CardEffected` 的负载就是 `CardEffectStruct`

不另设结构。监听者拿到的就是那次结算的上下文，改它即改结算。

## Risks / Trade-offs

- **返回值语义反着写（最高）** → 参照那一处是真的反的，照抄名字必错。缓解：本项目的定义取正并写进注释；测试里同时钉「未拦截 → 真」与「被拦截 → 假」两条，任何取反都会让其中一条红。
- **取消的后果写多了** → 容易顺手把「被取消的目标」也跳过后续处理（比如不进弃牌堆）。缓解：测试专门断言「全部目标被取消时牌照常进弃牌堆、主流程照常走完」。
- **`isCanceled` 骨架变成死代码** → 它恒返回假、无调用者意义。缓解：`cardEffect` 里**真的调它**（只是结果为假），这样它不是死代码，phase12 只需换实现。这与 phase03 的 `isProhibited` 桩同理。
- **事件粒度：`CardEffected` 是逐目标的** → 与 phase05 的四个目标事件混在一起容易被当成整批事件。缓解：注释点明 + 测试用多目标断言触发次数。

## Migration Plan

无部署、无数据迁移。落地顺序见 `tasks.md`。

## Open Questions

- `isCanceled` 的真实实现需要「询问谁」的规则（参照里是座位序问一圈、可递归）。phase12 做无懈可击时会给出真实需求，届时再定接口是否够用。
- 「已无效」标记要不要在结算后清理（参照用 `Global_NonSkillNullify` 旗标，`room.cpp:3382-3387`）——本项目 `nullified` 是结构上的局部字段、随对象消失，不需要旗标。若 phase12 发现需要跨结算的标记，再补。
- **与【杀】有关的两条特殊化，本 change 一起推迟到 phase09**（两者都是杀的专属行为，分开做会让同一件事在仓库里出现两个相反的决定）：
  1. 参照在整条结算外面套了一层「目标存活、或这张牌是【杀】」的判定（`room.cpp:3376`，原注释写着 `Be care!!!`）：死在循环中途的目标连 `CardEffected` 都不发，而【杀】是例外（要让濒死链还能跑）。
  2. 预置无效对【杀】不适用（`gamerule.cpp:641` 的 `!effect.card->isKindOf("Slash")`）——杀的化解走【闪】，不走「无效」这条路。

  M1 没有任何技能会置 `nullified`，也还没有伤害，两条都无可测路径；phase09 引入伤害与【杀】的行为时**必须一起补**（多目标循环里前面的牌可能把后面的目标打死）。写在 `settlement.ts` 的注释里，别漏。
