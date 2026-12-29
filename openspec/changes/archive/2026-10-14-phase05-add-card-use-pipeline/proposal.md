# Proposal

## Why

phase01–04 把地基铺好了：牌表、移动通道、距离与攻击范围、牌型行为定义面。但**「用一张牌」这件事还没有入口**——`Event` 里的 `CardUsed` / `CardResponded` 只是占位常量，没有任何发布点；`CardDef` 的六个方法是「有定义、无人调用」。phase09 的基本牌、phase11 的锦囊全都要先有这条主流程。

## What Changes

- 新增 **`Room.useCard(use)`**：一次用牌的完整流程。事件顺序照参照仓库 `Card::onUse` + `GameRule` 的 `CardUsed` 处理器：
  `PreCardUsed` → 牌移到桌面 → `CardUsed` →（`TargetChoosing` → `TargetConfirming` → `TargetChosen` → `TargetConfirmed`）→ 逐目标 `onEffect` → 牌进弃牌堆 → `CardFinished`。
- **四个目标事件的粒度各不相同**（照参照，写错会让技能触发次数错）：`TargetChoosing` / `TargetChosen` **整批一次**，`TargetConfirming` **逐目标**，`TargetConfirmed` **遍历全员各一次**。
- **引擎侧目标合法性校验**：`Room.useCard` 强制调 `CardDef.targetFilter` / `targetsFeasible`，非法目标**直接抛错**。这是本项目与参照仓库唯一一处有意不同的行为（见 `docs/decisions/20261012-目标合法性放引擎校验.md`）——参照仓库的服务端零校验（`CardUseStruct::isValid` 的校验体被整段注释掉了）。
- 新增**候选计算**：`Room.usableCardsOf(player)` 给出「这名玩家现在能出的牌」，每项带**已算好的合法目标集合**；算下来一个合法目标都没有的牌**不进候选**。
- 新增 **`isProhibited` 的真实判定**：phase03 留的恒假桩换成遍历技能钩子（照参照 `Engine::isProhibited`）。
- 新增**次数写入 `history`**：只在自己出牌阶段且本次用牌计入历史时写，键取牌的 `objectName`；并实现参照仓库那条「**装备诸葛连弩时不记【杀】**」的条件。
- **不在本 change 内**：可中断的逐目标结算与取消机制（phase06）；出牌阶段的询问接口与循环（phase07）；任何具体牌的行为（phase09/11）。

## Capabilities

### New Capabilities

（无。）

### Modified Capabilities

- `engine/card-system`: 新增「一次用牌的完整流程与事件序列」「引擎侧目标合法性校验」「可出牌候选的生成」三组需求。phase04 建立该 capability 时只定义了牌型行为的**定义面**，本 change 交付**调用面**。

## Impact

**新增文件**
- `src/engine/card-use.ts` —— `useCard` 主流程与候选计算
- `tests/card-use.test.ts`

**改动既有文件**
- `src/engine/event.ts` —— 加 7 个事件（`PreCardUsed` / `CardUsed` / `CardFinished` / `TargetChoosing` / `TargetConfirming` / `TargetChosen` / `TargetConfirmed`）与负载映射；`CardResponded` 保持现状（phase09 才用）
- `src/engine/room.ts` —— `useCard` 薄方法、`usableCardsOf`、`isProhibited` 接真实判定、`correctSlashRecordExempt`（连弩不记杀）
- `src/engine/types.ts` —— `CardUseStruct` 扩展（加 `reason` / `nullifiedList` 等，按需）
- `src/engine/card-def.ts` —— `targetFilter` / `targetsFeasible` 在此被首次真实调用（签名不变）
- `src/engine/player.ts` —— 若有需要（例如读 `equips` 判连弩）
- `src/engine/index.ts` —— 导出

**下游依赖**
- phase06 会把「逐目标 `onEffect`」那一步换成 `Room.cardEffect`（加取消机制）
- phase07 用 `usableCardsOf` 构造询问请求
- phase09/11 按 `objectName` 注册真实 `CardDef`

**与参照仓库的行为偏离（有意）**

1. **引擎侧强制校验目标合法性**（见上）。参照的服务端零校验。
2. **引擎构造候选集合**。参照的服务端不构造——`Room::activate` 把 pattern 留空，由客户端 UI 自己筛。本项目的人类与 AI 共用引擎算的那一份。
3. **不按类名写历史键**。参照用 `card->getClassName()`（如 `Slash`），本项目用 `objectName`（`slash`）——没有「每牌一个类」。
4. **`Card::use` 这一层没有独立入口**。参照是 `Room::useCard → card->onUse → GameRule 的 CardUsed 处理器 → card->use → 逐目标 cardEffect`；本项目的牌是数据记录不是类，逐目标循环直接放在 `Room.useCard` 里。
5. **移动原因不带 `targetId`**。参照在单目标时会塞一个（`card.cpp:715-716`），但那个字段只给 UI 看、且 M1 没有消费者，等 phase19 的 UI 真需要时再加。
