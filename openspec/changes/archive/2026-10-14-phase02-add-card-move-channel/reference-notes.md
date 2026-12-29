# 参照仓库对照表（实现用）

配套 `design.md`。参照仓库 `D:\GitRepository\QSanguosha`（C++/Qt，**只读**）。本文件只记「哪个标识符长什么样、在哪」，不含范围与验收——那些的权威位置是 `proposal.md` / `design.md` / `specs/`。

所有引用已实测核对（两轮独立研究 + 一轮对抗审查）。**抄值时以本表为准，不要凭记忆。**

## Place 枚举

`src/core/player.h:84-88`（`Player` 内嵌 enum），顺序即下表：

```
PlaceHand, PlaceEquip, PlaceDelayedTrick, PlaceJudge, PlaceSpecial,
DiscardPile, DrawPile, PlaceTable, PlaceUnknown, PlaceWuGu, DrawPileBottom
```

语义与容器归属：

| 值 | 含义 | 有实体容器？ |
|---|---|---|
| `PlaceHand` | 手牌区 | 有（`Player.hand`） |
| `PlaceEquip` | 装备区 | 有（`Player.equips`，按槽位） |
| `PlaceDelayedTrick` | 判定区 | 有（`Player.judgeZone`，**追加到尾部**，`src/core/player.cpp:738-746`） |
| `PlaceJudge` | 判定牌暂存（判定过程中） | **无**，仅靠位置记录 |
| `PlaceSpecial` | 武将自定义牌区 `piles[name]` | 有（按 pile 名，M2 才要） |
| `DiscardPile` | 弃牌堆 | 有（`Room.discardPile`） |
| `DrawPile` | 牌堆顶 | 有（`Room.deck`） |
| `PlaceTable` | 桌面 / 移动中转区 | **无**，仅靠位置记录 |
| `PlaceUnknown` | 未知 | — |
| `PlaceWuGu` | 五谷明牌区 | 国战专属 |
| `DrawPileBottom` | 牌堆底 | 与牌堆顶**共用容器**；`setCardMapping` 存入时归一为 `DrawPile`（`room.cpp:5088`） |

## MoveReason

不是 enum，是 **class**（`src/core/structs.h:116-207`）。成员 `m_reason / m_playerId / m_targetId / m_skillName / m_eventName`。掩码 `S_MASK_BASIC_REASON = 0x0F`（`structs.h:168`）。

父类（`structs.h:156-166`）：`S_REASON_UNKNOWN=0x00`、`USE=0x01`、`RESPONSE=0x02`、`DISCARD=0x03`、`RECAST=0x04`、`PINDIAN=0x05`、`DRAW=0x06`、`GOTCARD=0x07`、`SHOW=0x08`、`TRANSFER=0x09`、`PUT=0x0A`。

子类（`structs.h:168-206`）：`LETUSE=0x11`、`RETRIAL=0x12`、`RULEDISCARD=0x13`、`GIVE=0x17`、`TURNOVER=0x18`、`SWAP=0x19`、`NATURAL_ENTER=0x1A`、`THROW=0x23`、`EXTRACTION=0x27`、`JUDGE=0x28`、`OVERRIDE=0x29`、`REMOVE_FROM_PILE=0x2A`、`DISMANTLE=0x33`、`GOTBACK=0x37`、`PREVIEW=0x38`、`EXCHANGE_FROM_PILE=0x39`、`JUDGEDONE=0x3A`、`RECYCLE=0x47`、`DEMONSTRATE=0x48`、`CHANGE_EQUIP=0x4A`、`ROB=0x57`、`PREVIEWGIVE=0x67`。

判类写法：`(reason.m_reason & S_MASK_BASIC_REASON) == CardMoveReason::S_REASON_DISCARD`（例见 `src/package/momentum.cpp:190`）。

## 两个移动结构

`src/core/structs.h:209-226`（`CardsMoveOneTimeStruct`）与 `:228-307`（`CardsMoveStruct`）。

- `CardsMoveStruct` = 一次原子移动请求：`card_ids`、单一 `from_place`/`to_place`、`from`/`to`、`from_pile_name`/`to_pile_name`、`reason`、`open`、`is_last_handcard`、`origin_*` 组。
- `CardsMoveOneTimeStruct` = 合并后：`card_ids`、**逐牌的** `from_places[]` / `from_pile_names[]` / `open[]`，单一 `to_place`，`reason`，`from`/`to`，`is_last_handcard`，`origin_*` 组。

## 三个分类器（合并/拆分键）

`src/server/room.h:418-500`。

| 分类器 | 行 | `operator==` 比较的字段 |
|---|---|---|
| `_MoveSourceClassifier`（拆来源用） | `:418-439`，`==` 在 `:427-430` | `from`、`from_place`、`from_pile_name`、`from_player_name` |
| `_MoveMergeClassifier`（合并键） | `:441-469`，`==` 在 `:452-455` | **只看 4 项**：`from`、`to`、`to_place`、`to_pile_name` |
| `_MoveSeparateClassifier`（拆分键） | `:471-500`，`==` 在 `:481-485` | **9 项**：`from`、`to`、`from_place`、`to_place`、`from_pile_name`、`to_pile_name`、`open`、`reason`、`is_last_handcard`（本项目去掉 `open`，用 8 项） |

⚠ 三处的 `operator<` 是 OR / AND 串联，**不是严格弱序**（bug）。`QMap` 的实际分组比 `operator==` 更细。本项目按 `operator==` 的字段拼规范字符串键，**不复刻**。

## 移动流程

| 函数 | 位置 | 要点 |
|---|---|---|
| `moveCardsAtomic` | `src/server/room.cpp:3992`（转发）/ `:3998-4105`（主实现） | 拆（`:3999`）→ 合并（`:4001`）→ 逐条 `BeforeCardsMove`（**`:4010`**，payload 写回 `:4011-4012`）→ 拆回（`:4016`）→ 移除（`:4021-4047`，`PlaceSpecial` 走 `table_cards` 在 `:4038-4040`）→ 登记（`:4055-4061`）→ 落点（`:4065-4094`）→ `CardsMoveOneTime`（**`:4097-4104`**） |
| `moveCards` / `_moveCards` | `:4133-4136` / `:4138-4342` | 两段式。第一次 `BeforeCardsMove` 在 **`:4158`**（此时 `to=NULL`/`toPlace=Table`，原目标存 `origin_*`）；第二次在 **`:4262`**。两步各自有 `CardsMoveOneTime`（`:4223-4230` / `:4334-4340`） |
| `_fillMoveInfo` | `:3839-3857` | 用 `getCardOwner` / `getCardPlace` 反查补出调用方没填的 `from` / `from_place` |
| `obtainCard` | `:1069-1082` | `obtainCard(target, card, reason, unhide)` → `moveCardTo(card, NULL, target, PlaceHand, reason, unhide)` |
| `throwCard` | `:3737-3789` | 先展开实体牌（虚拟牌取 `getSubcards()`，`:3741-3745`）；**用 `moveCardsAtomic` 连调两次**：`PlaceUnknown → Table`（`:3769-3770`）、`Table → DiscardPile`（`:3773-3774`）。弃置语义分支同样经 Table（`:3776-3784`）。**不是**两段式 `moveCards` |
| `moveCardTo` | `:3799-3831` | 虚拟牌展开：`room.cpp:3817-3822` |
| `swapPile`（洗牌） | `:2111-2132` | 弃牌堆空则 `gameOver(".")`（`:2112-2115`）；`qShuffle`（`:2124`）；逐牌登记为牌堆（`:2125-2126`）；并入牌堆后清弃牌堆 |
| `drawCard` | `:2261-2266` | 先触发 `FetchDrawPileCard`（`:2262`），堆空则 `swapPile`（`:2263-2264`），再 `takeFirst()`（`:2265`） |
| `Room::drawCards` | `:3702-3721` | 构造 `CardsMoveStruct{from=NULL, to=player, to_place=PlaceHand}`（`:3713-3718`）后调 **`moveCardsAtomic`**（`:3720`，不是 `moveCards`） |

## 位置映射

| 函数 | 位置 | 要点 |
|---|---|---|
| `setCardMapping` | `:5086-5089` | 唯一写入口；**`DrawPileBottom` 归一为 `DrawPile`**（`:5088`） |
| `getCardOwner` | `:5091-5093` | `owner_map.value(card_id)` |
| `getCardPlace` | `:5095-5098` | `card_id < 0` 返回 `PlaceUnknown`；**未登记落到 `QMap::value()` 默认值 `PlaceHand`**（陷阱，本项目改返回未知） |
| `getCardIdsOnTable` | `:5100-5120` | 按 `getCardPlace(id) == PlaceTable` 过滤——**查映射不查容器** |

## 虚拟牌

| 项 | 位置 | 要点 |
|---|---|---|
| `isVirtualCard()` | `src/core/card.cpp:440-442` | **`m_id < 0`** |
| `getEffectiveId()` | `card.cpp:82-91` | 虚拟牌 → `subcards.first()`，空则 `-1`；实体牌 → `m_id` |
| `addSubcard(int)` | `card.cpp:791-796` | **拒绝 `id<0`**（`:792`，参照是告警后忽略；本项目改抛错） |
| `addSubcard(const Card*)` | `card.cpp:798-804` | 虚拟牌**展开成其实体子牌**（`:800-803`） |
| `getSuit()` | `card.cpp:127-149` | 0 张 → `NoSuit`；1 张 → 其实体花色；多张**同色** → `NoSuitRed`/`NoSuitBlack`（`:144`）；多张**异色** → `NoSuit`（`:142`） |
| `getNumber()` | `card.cpp:93-108` | 子牌点数**求和** |
| `Card` 字段 | `src/core/card.h:173-189` | `subcards`、`m_suit`、`m_number`、`m_id`、`m_skillName`、`handling_method`、`flags`。**没有 `m_type`**——类型是虚函数 `getType()` |
| `DummyCard` | `card.h:232-242` / `card.cpp:920-945` | `setObjectName("dummy")`、`target_fixed=true`。用法例：`serverplayer.cpp:544`（包整手牌）、`room.cpp:4926`（收集弃牌）、`gamerule.cpp:687`（聚合多张闪） |

## WrappedCard

`src/core/wrappedcard.h:41`。契约在 `:26-39`：**每个 card id 每房间有且仅有一个 `WrappedCard`**；可变状态（suit / number / flags / skillName）存自身，`isModified`（`:232-234`）置位（`setFlags` 在 `:68-73`）；`addSubcard*` 全部断言失败（`:139-142`）；`isVirtualCard()` 恒 false（`:126`）；`getRealCard()` 返回内层牌面（`:91-94`）。丢弃时按 `isModified` 复位：`src/server/room.cpp:4344-4353`。

## 玩家区域存取

`src/server/serverplayer.cpp:423-493`

- `removeCard`：`PlaceHand`（`:425-428`）、`PlaceEquip`（`:429-453`，`onUninstall`）、`PlaceDelayedTrick`（`:454-457`）、`PlaceSpecial`（`:458-467`），**`default` 吞掉其余**（`:468-469`）
- `addCard`：`PlaceHand`（`:475-478`）、`PlaceEquip`（`:479-485`，`onInstall`）、`PlaceDelayedTrick`（`:486-489`）、`default` 吞掉
- 判定区追加到尾部：`src/core/player.cpp:738-746`

## 移植提醒

**不能照搬**：`QSemaphore` 阻塞式询问（本项目一律 `Promise`）；`QVariant` 原地改写 payload（改用普通对象的引用可变）；Qt 容器与 `Sanguosha` 全局单例；三处坏比较器。

**必须照搬的语义**：`id < 0` 即虚拟牌；移动只搬实体 id、虚拟牌从不入堆；合并键 4 项（本项目直接用）/ 拆分键参照 9 项、本项目 8 项；`PlaceTable` 无容器靠映射；弃置经桌面中转；`getCardOwner` / `getCardPlace` 的位置权威；洗牌发生在**抽牌且堆空时**，与移动流程解耦。

**国战专属、不要抄**：`PlaceWuGu`、`getWinner` / `rewardAndPunish` 的国战语义。牌的移动子系统本身与身份局无关，可整体参照。
