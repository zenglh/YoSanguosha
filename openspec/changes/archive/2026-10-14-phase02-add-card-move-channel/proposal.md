# Proposal

## Why

M0 的引擎直接操作数组管牌——`room.deck`、`room.discardPile`、`player.hand`、`player.equips`、`player.judgeZone`（后者声明了但全仓没人用），移动就是 `push` / `shift` / `splice` / `delete`。这有三个硬伤：

1. **没有可拦截点。** 技能挂在 `Room.trigger` 的事件总线上，但牌的移动根本不经过总线。任何「牌离开某处时做点什么」的技能（青龙偃月刀补杀、贯石斧弃两张牌、仁王盾判黑杀、将来的落英/突袭）都无处落脚。
2. **没有「牌在哪」的权威。** 位置靠各容器反推。移动一旦分两步（先离源、后入目标），中间态可能同时出现在两处、或者哪一处都不在。
3. **子牌无法表达。** 「两张手牌当一张【杀】用」是参照仓库的根本模型（虚拟牌 + 子牌集合），M0 的 `Card` 只有单实体，越往后越难补。

phase05 起的用牌主流程、phase09 的基本牌、phase11 的锦囊、phase13 的判定、phase14 的装备全部要以移动通道为地基，所以必须先做。

## What Changes

- 新增 **`Place`** 枚举（11 值，照参照仓库顺序）、**`MoveReason`** 常量全集与父/子类掩码、**`CardMoveReason`** 值对象、**`CardsMoveStruct`** / **`CardsMoveOneTimeStruct`** 两个移动结构。
- 新增移动变换层：`breakDownCardMoves`（按来源拆）→ `mergeMoves`（按目标合并）→ `separateMoves`（按 8 项键拆回）。
- 新增 **`moveCardsAtomic`**：唯一的物理移动入口。移动**前**发 `BeforeCardsMove`（payload 可变，技能可原地改写这次移动包含哪些牌、落到哪里），移动**后**发 `CardsMoveOneTime`。
- 新增两段式 **`moveCards`**（经 `PlaceTable` 中转、两次 `BeforeCardsMove`、带 `origin_*`）与三个上层薄壳 **`obtainCard`** / **`throwCard`** / **`moveCardTo`**。
- 新增 **位置映射**：`Room.setCardMapping` 为唯一写入口，`getCardOwner` / `getCardPlace` 反查，「调用方没填来源」时由映射推断。
- 新增 **虚拟牌子牌模型**：`Card` 支持子牌集合，虚拟牌以 `id < 0` 判定，`getEffectiveId` / `collectSubcards`（登记与展开）/ 花色点数聚合。`Suit` 增加 `NoSuitRed` / `NoSuitBlack` 两值（虚拟牌多张同色时聚合出，仁王盾判黑杀要用）。
- 新增 **`WrappedCard`** 层：房间级「一 id 一实例」的可变牌面（改判、改花色、临时技名、旗标），丢弃时复位。
- **BREAKING**：`Room.deck` / `Room.discardPile` 由公开可写字段改为**私有 + getter**，写入走新的 `setDrawPile`。全仓 4 处写入点（`tests/helpers.ts`、`src/web/main.ts`、`tests/deck.test.ts` 两处）同步改。
- **BREAKING**：`Room.discardCards` 与 `Room.drawCards` 改为走移动通道；`drawOne` 的洗回块补写位置映射。
- **不在本 change 内**：任何牌的行为（`onUse` / `onEffect` / 目标合法性，属 phase04/05/07/09/12）；身份局规则；装备槽位（`cards.json` 只有 `type: 'equip'`、无槽位字段，移入装备区在本 change 抛错）。

## Capabilities

### New Capabilities

- `engine/card-moves`: 牌的位移通道——牌可以存在于哪些区域（`Place`）、一次移动的请求与合并结构、移动前后的两个可拦截事件与改写契约、位置映射作为「牌在哪」的查询权威、具现化与虚拟牌子牌语义、上层移动便利函数（摸牌、弃置、获得、移动）。

### Modified Capabilities

（无。`openspec/specs/` 当前为空——所有主 spec 由 change 归档产出，本 change 是该 capability 的首个来源，全部需求按 ADDED 写。）

## Impact

**新增文件**
- `src/engine/card.ts` —— 虚拟牌纯函数（`isVirtualCard` / `getSubcards` / `getEffectiveId` / `collectSubcards`（登记与展开）/ 花色点数聚合）
- `src/engine/card-moves.ts` —— 移动通道全部逻辑
- `src/engine/wrapped-card.ts` —— `WrappedCard` 类
- `tests/card.test.ts`、`tests/card-moves.test.ts`、`tests/wrapped-card.test.ts`

**改动既有文件**
- `src/engine/types.ts` —— `Place` / `MoveReason` / `MoveReasonMask` / `baseReason` / `CardMoveReason` / `moveReason` / 两个移动 Struct；`Card` 加可选 `subcards`；`Suit` 加 `NoSuitRed` / `NoSuitBlack`，`colorOf` 补齐
- `src/engine/event.ts` —— 加 `BeforeCardsMove` / `CardsMoveOneTime` 两个事件与 payload 映射，附 payload 改写契约的注释
- `src/engine/room.ts` —— 位置映射、`deck`/`discardPile` 改 getter、`setDrawPile`、虚拟牌工厂、`WrappedCard` 注册表、四个薄方法；`drawCards` / `discardCards` / `drawOne` 改走通道
- `src/engine/player.ts` —— 加 `placeOf` / `addCard` / `removeCard`
- `src/engine/index.ts` —— 导出新模块
- `tests/helpers.ts`、`src/web/main.ts`、`tests/deck.test.ts` —— 4 处牌堆装配写法（读侧断言不变）

**下游依赖**
- phase05（用牌主流程）、phase09/11/12/13/14 全部以本通道为地基；phase10 的死亡处置要经通道弃置三区
- 事件名、`Place` 值、`MoveReason` 值、`Card` 的 `subcards` 字段名一旦定下，后续 change 不得改名

**行为偏离（相对参照仓库，有意）**

1. 触发顺序与合并输出的**顺序**：参照是座位行动序，本项目是优先级降序 + 注册序（既有触发模型）
2. 弃牌堆用 `push`（旧牌在下），参照是 `prepend`
3. `collectSubcards` 遇到非实体标识**抛错**，参照的 `addSubcard` 是告警后静默忽略
4. `getCardPlace` 对未登记的 id 返回 `Place.Unknown`，参照返回 `PlaceHand`（陷阱）
5. 不引入 `ignoreChanges` / `enforceOrigin` 参数——其规则是「目标已死则改投弃牌堆」，M1a 无死亡判定（phase10 再加）
6. `Place.Equip` 作为落点抛错（缺槽位数据，随 phase12 引入）
7. `PlaceJudge` / `PlaceSpecial` 作为落点不写分支（无容器、无消费者）
8. **来源区域以位置记录为准**，调用方给的值只在记录查不到时兜底（照 `_fillMoveInfo` 的无条件覆盖，`room.cpp:3843`）。
9. **不提供 `addSubcard` / `addSubcards`**：本项目的 `Card` 是不可变记录，子牌集合在构造时定下，唯一构造入口是 `Room.createVirtualCard`；登记约束由 `collectSubcards` 承担。参照仓库那两个是就地可变 API，不可照搬。
10. **虚拟牌多张子牌全无花色时返回「无花色」**：参照仓库会返回 `NoSuitBlack`（`card.cpp:144` 的 `(color == Red) ? NoSuitRed : NoSuitBlack` 落到 else），本项目认为「定色」的前提是有色可定。
11. **拆分键不含 `open`**（可见性）：单机无隐藏信息面，它恒为同一个值、对分组零区分度。参照是九项，本项目八项。
12. **弃置多张时逐张走两段**，于是 N 张牌产生 N 组移动事件；参照 `askForDiscard` 用一张 `DummyCard` 把多张牌聚合成**一次** `throwCard`（`room.cpp:5018-5025`），只有一组。本项目的 `Room.discardCards` 是容器级便利入口、逐张处理，事件粒度更细。

**已知范围张力（记录在案）**：位置映射、两段式 `moveCards`、`WrappedCard` 三层在本 change 内**没有功能消费者**，只能自测自。这是有意的范围选择（一次把地基打厚，后续 change 不回头改通道），代价是本 change 成为 M1 体量最大的一个。每层仍配可跑通的测试路径——例如 `WrappedCard.reset` 挂在「牌移入弃牌堆」这一真实路径上。
