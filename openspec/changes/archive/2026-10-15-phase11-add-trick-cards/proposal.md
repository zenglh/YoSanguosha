# Proposal

## Why

牌堆里 36 张锦囊至今**出掉也没有任何效果**——`cardDefOf` 对所有锦囊都回退到默认牌型。phase09 把「用牌 → 结算 → 响应」这条链铺好了，phase10 让体力归零有了后果，现在轮到把锦囊真正实现：它们是 M1 里数量最多、行为最杂的一类牌（单目标、AOE、全局、两目标链），也是 phase12（无懈）与 phase13（延时锦囊）共同的落点。

## What Changes

- **新增 `src/engine/cards/tricks.ts`**：注册 9 张普通锦囊的牌型行为。
  - 单目标：无中生有、过河拆桥、顺手牵羊、决斗、借刀杀人（两目标）。
  - AOE：南蛮入侵、万箭齐发（各目标独立，一个失败不影响下一个）。
  - 全局：桃园结义、五谷丰登（目标含使用者自己）。
- **9 张锦囊全部显式声明「可被抵消」**：参照的锦囊默认 `cancelable = true`，而本项目 `CardDef.isCancelable` 省略即假——这是**故意与默认值相反的声明**，phase12 才有真消费者。
- **AOE / 全局锦囊各自声明 `targetFilter`**：phase09 定的收紧（目标固定的牌照样跑 `targetFilter`）意味着它们不能白蹭默认实现（默认只允许「一个目标且非自己」）。
- **新增 `Agent.askForCardChosen`——「从某角色的区域里选一张牌」**：过河拆桥、顺手牵羊、五谷丰登共用。**手牌是暗的**，选到「一张手牌」时具体哪张由 `room.rng` 随机（唯一的随机源，确定性必须保住）。
- **新增 `Room` 的「从牌堆顶取 n 张但不移动」**（照参照 `getNCards`）：五谷丰登要把若干张牌摆出来给全场取。**不碰 `Place.WuGu`**——调研确认那个区域在参照的引擎与服务端侧零读写，五谷的牌是「悬在牌堆上」。
- **`CardUseStruct` 加一个可选字段携带借刀杀人的靶子**，并由 `useCard` 透传进 `CardEffectStruct`（`onEffect` 收到的是后者，字段只加在前者到不了那里）。

## Capabilities

### New Capabilities

- `cards/tricks`: 9 张普通锦囊的目标合法性、可用性与结算；以及「从他人区域里选一张牌」这条询问的形状（含暗手牌的随机规则）。

### Modified Capabilities

（无。锦囊只是**使用**既有的用牌/结算/响应设施，不改它们的行为契约；借刀的靶子字段是新增的可选字段，不改既有语义。）

## Impact

**新增文件**
- `src/engine/cards/tricks.ts`
- `tests/tricks.test.ts`

**改动既有文件**
- `src/engine/agent.ts` —— `Agent` 加 `askForCardChosen`，新增 `CardChoiceRequest` 类型
- `src/engine/room.ts` —— `askForCardChosen`（含暗手牌的随机）+ 取牌堆顶的方法
- `src/engine/types.ts` —— `CardUseStruct` 加借刀靶子字段；`CardEffectStruct` 同步
- `src/engine/card-use.ts` —— 构造单目标结算负载时透传那个字段
- `src/engine/index.ts` —— 副作用引入 `./cards/tricks`（**漏了就是「牌能出但什么都不做」且静默**）
- `src/ai/ai-agent.ts`、`src/web/human-agent.ts`、以及 5 处测试里的 `Agent` 实现 —— 补新方法

**BREAKING**：`Agent` 接口新增方法，7 处实现要同步补。

**已知会受影响的既有测试**（见 `docs/decisions` 与 plan）：`tests/smoke.test.ts` 的两条（牌堆里有锦囊，AI 会用；单人局里无中生有会进候选）。
