# Proposal

## Why

M1 的第一件事是给引擎一份**权威的官方标准版 108 张牌表**。现在 `src/engine` 只有占位牌堆——`src/web/main.ts` 与 `tests/helpers.ts` 用 `room.createCard('unknown', Suit.NoSuit, 0, CardType.Basic)` 批量造同名假牌。后续每一个 change（牌的行为、距离、目标合法性、锦囊、装备）都以这张表为输入，口径错了整条链返工。

## What Changes

- 新增 `src/data/cards.json`：官方标准版 108 张牌逐张定义。每张含 `objectName`（沿用参照仓库 key）、`name`（中文名）、`suit`、`number`、`type`。
- 新增具现化工厂：把 `cards.json` 的条目变成 `Card` 实例并分配全牌堆唯一 `id`，接入既有 `Room.deck` 装配。
- **替换** `src/web/main.ts` 与 `tests/helpers.ts` 里的占位牌堆构造（不是并存）。
- **不在本 change 内**实现任何牌的行为（`onUse`/`onEffect`/`targetFilter`），那属于 phase04/05/07/09/12。本 change 只交付数据与具现化。

**BREAKING**：`tests/helpers.ts` 的 `makeRoom(seed, names, deckSize)` 签名会变——它现在按数量造假牌，之后要按牌表取牌。受影响的既有断言同步改，理由写进本 change。

## Capabilities

### New Capabilities

- `deck/standard-108`: 官方标准版 108 张牌表的组成（53 基本 + 36 锦囊 + 19 装备）、每张牌的字段与取值约束、具现化为牌实例的规则。

### Modified Capabilities

（无。`openspec/specs/` 当前为空，本 change 是该 capability 的首个来源，全部需求按 ADDED 写。）

## Impact

**新增文件**
- `src/data/cards.json`（手写的权威数据，入 git；按 `CLAUDE.md` 的清理规则，它不属于可删可重建的生成物）
- `src/engine/deck.ts` 或等价模块：牌表读取 + 具现化工厂

**改动既有文件**
- `src/web/main.ts`、`tests/helpers.ts`：占位牌堆 → 真实牌表
- `src/engine/room.ts`：`createCard` 的职责边界（由「任意造牌」收窄为内部使用，公开入口改走牌表）

**下游依赖**
- phase04（CardDef 定义面）按 `objectName` 索引行为；phase07/09/12 按 `objectName` 找素材与行为
- 素材路径的键由本表钉死：`public/assets/image/card/<objectName>.png`、`audio/card/{male,female}/<objectName>.ogg`

**关键调研结论（本 change 的口径来源）**

参照仓库 `D:\GitRepository\QSanguosha` **提供不了这张表**。它是国战牌堆：实测基本牌只有 杀 22、闪 14、桃 8（官方是 30/15/8），且混着酒 4、火杀、雷杀；`rule/rule1-card.html` 记录的也是国战基础牌 109 张。它能提供的是**每张牌的代码行为与美术素材**，不是牌堆组成。

因此 108 张的组成与逐张花色点数取自官方口径的网络牌表，并做了自洽核对（见 `card-list.md` 的核对记录）。**开工前需要你按官方攻略本或说明书复核一遍**——这是本 change 唯一的前置 gate。

另外两处调研修正：
- 寒冰剑（`IceSword`）与仁王盾（`RenwangShield`）是官方标准版**内含的 4 张 EX 牌**之二，**不是军争牌**，必须在 108 张内。
- 青龙偃月刀（`Blade`）与方天画戟（`Halberd`）不在 `standard-equips.cpp`，而在 `src/package/strategic-advantage.cpp:28/92`（国战势包），素材 `image/card/Blade.png`、`image/card/Halberd.png` 存在。按文件切范围会漏掉这两张。
- **且这两张在参照仓库里只有国战版实现与文本**（描述含「明置武将牌」「势力各不相同」等机制），其 C++ 行为与 `lang` 文本**都不可照搬**。官方标准版文本已取得并写入 `card-fields.md`，phase12（装备）实现这两张时没有参照实现，须按官方文本自写。
