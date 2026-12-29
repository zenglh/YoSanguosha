# round1 正确性审查（对抗式，只读）

范围：`phase02-add-card-move-channel` 的新增/改动代码，逐条对照参照仓库 `D:\GitRepository\QSanguosha`。
证据：静态对照 + 实测探针（`D:\Desktop\ssprobe\probe.test.ts` / `probe2.test.ts`，用 vitest 跑在仓库源码上，输出 `out.json` / `out2.json`）。仓库文件未改动，`pnpm test` 基线 123 passed 未变。

## 发现

1. `src/engine/card-moves.ts:106: 高: breakDownCardMoves 的分组表 index 建在外层循环之外，导致「同一次调用里同源、不同目标」的多个请求被并成一条，后者的 to / toPlace / reason / toPileName 被静默丢弃；参照的 _breakDownCardMoves 是每个输入移动各自一张 QMap（`room.cpp:4109-4115`，`QMap<...> moveMap;` 在 `for (int i...)` 之内）。实测 `moveCardsAtomic(room, [{cardIds:[c1], from:a, to:b, toPlace:Hand}, {cardIds:[c2], from:a, toPlace:DiscardPile}])` 的结果是两张牌**都**进了 b.hand、弃牌堆为空（probe out.json P1/P2），spec 的「目标不同则分开 / 分别发出各自的移动事件」不成立。修复：把 `const index = new Map()` 挪进 `for (const move of moves)`（:108）内部，恢复「每个输入移动独立按来源分组」。

2. `src/engine/card-moves.ts:151: 中: mergeMoves 对 isLastHandcard 只取第一条（`isLastHandcard: move.isLastHandcard`），参照是 OR 聚合（`room.cpp:3916` `if (move.is_last_handcard) moveOneTime.is_last_handcard = true;`）。实测 `mergeMoves([{isLastHandcard:false},{isLastHandcard:true}])` → `[false]`（out.json P4）。修复：合并循环里改成 `if (move.isLastHandcard) one.isLastHandcard = true;`。

3. `src/engine/card-moves.ts:189-193: 中: separateMoves 把「逐卡重算」的 isLastHandcard 喂进了拆分键（:208），而参照的拆分键用的是合并后的声明值 `moveOneTime.is_last_handcard`（`room.h:481-485`），重算值只写进输出、不参与分组（`room.cpp:3948-3981`）。后果叠加发现 2：一次「手牌全弃」被拆成两条（false/true），`CardsMoveOneTime` 前又用 mergeMoves 合回，于是**完成事件的 isLastHandcard 是 false**，参照是 true——实测 out.json P3/P5（两张手牌全弃，事件 `isLast: false`），而 P3b 显示 separateMoves 输出 [false, true]。修复：分组用 `one.isLastHandcard`，重算结果只赋给输出的 `move.isLastHandcard`。附带：两段式 `moveCards` 完全不计算该字段（`card-moves.ts:393` 注释自陈），参照在 `_moveCards` 第一段是算的（`room.cpp:4169` / `:4268` 两处 `_separateMoves`）。

4. `src/engine/card-moves.ts:110-111: 中: 来源区域用 `move.fromPlace ?? room.getCardPlace(id)`，即「调用方填了就以调用方为准」，参照 `_fillMoveInfo` 是**无条件**用位置映射覆盖 `from_place`（`room.cpp:3843`，只有 `from` 才是 `if (!moves.from)`）。两个实测后果：(a) 调用方显式传 `Place.Unknown`——参照自己的 `throwCard` / `moveCardTo` 就是这种写法（`room.cpp:3769` 显式传 `Player::PlaceUnknown`、`room.cpp:3816` 的 `moveCardTo` 用 `CardsMoveStruct` 默认 ctor 也等于 `from_place = PlaceUnknown`（`structs.h:229`））——本实现直接抛「来源区域 unknown 没有容器，不能作为来源」（out.json P7）；(b) 传了与映射不符的 fromPlace（例如牌在装备区却声明 Hand）→ 源容器摘牌静默失败、目标容器照样写入，同一张牌**同时存在于两个容器**（out2.json Q1：`a.equips.size=1` 且 `b.hand=[c]`，映射指向 B），违反 spec「每张实体牌 SHALL 至多属于一个区域」。修复：`fromPlace` 一律取 `room.getCardPlace(id)`，或至少把显式 `Place.Unknown` 当作「未填」。

5. `src/engine/room.ts:432: 中: Room.discardCards 直接「玩家区域 → 弃牌堆」，不经 Place.Table，与 spec 的「Requirement: 弃置经桌面中转」「Scenario: 弃置手牌的两段（先是手牌到桌面中转区的移动事件，再是桌面中转区到弃牌堆）」冲突，也与参照的「discard must through place_table」冲突（`room.cpp:3768-3775`；弃牌阶段的 `room.cpp:5023-5025` 同样经 `throwCard`）。实测 out.json P5：`discardCards(player,[c1,c2])` 只发一次 BeforeCardsMove + 一次 CardsMoveOneTime，`toPlace=discardPile`。修复：让 discardCards 复用本 change 已实现的 throwCard 两段（弃牌阶段 `discardExcess` 是唯一调用者）。

6. `src/engine/room.ts:171: 低: addToPile 把 Place.DrawPileBottom 和 Place.DrawPile 一起 `unshift`（放**顶**），参照是 `m_drawPile->append`（放**底**，`room.cpp:4082-4085`）。实测 out2.json Q2：把一张牌移到 DrawPileBottom 后牌堆顺序变成 [新牌, slash, jink]，下次摸牌立刻摸到它。修复：DrawPileBottom 走 `push`。本 change 内无调用者。

7. `src/engine/player.ts:134: 低: Player.equip 只写 equips 容器、不写位置映射，与 design D4「只允许执行器 / setDrawPile / drawOne 写映射」相悖，会造成容器与映射漂移（placeOf 说 Equip、getCardPlace 说旧值）。当前全仓零调用者（M0 遗留的死方法）。修复：phase12 引入装备槽时并进移动通道，或先删掉。

8. `src/engine/card-moves.ts:313: 低: 执行器无重入保护——技能在 BeforeCardsMove 里另发起一次移动且未把那几张牌 `spliceCard` 掉时，外层仍按自己的 move 写入，同一张牌落进两个容器（实测 out2.json Q4：a.judgeZone=[c] 且 b.hand=[c]，映射指向 B）。design.md 的 Risks 已自陈此风险并规定技能自过滤，参照仓库同样如此，故列为已知接受风险，M1a 无需修，但 spec 的「至多属于一个区域」在技能侧是可破的。

## 逐项核对结论（对照参照仓库）

| 核对项 | 结论 |
|---|---|
| 1 合并键 = from/to/toPlace/toPileName 四项 | 一致（`room.h:452-455`） |
| 2 拆分键 8 项（去 open） | 与参照的其余 8 项逐项一致；`reason` 展开成 5 个子字段恰好等于 `CardMoveReason::operator==`（`structs.h:145-150`） |
| 3 moveCardsAtomic 步骤顺序（拆→合并→Before→拆回→移除→登记→落点→CardsMoveOneTime） | 一致；唯一差异是「复位可变牌面」被放在落点循环里（参照在 updateCardsOnLose，`room.cpp:4344-4353`），两者都在 CardsMoveOneTime 之前，实测不可观测（out2.json Q3） |
| 4 isLastHandcard 算法（移动前的手牌数起算） | 单条 OneTime 内正确；跨 OneTime 与完成事件的值错，见发现 2、3 |
| 5 虚拟牌展开 | `moveCardTo` / `throwCard` 展开成实体子牌，虚拟牌不入堆（`room.cpp:3741-3745`、`:3817-3822`）；`moveCardsAtomic` / `moveCards` 不展开，与参照一致 |
| 6 位置映射权威划分 | 通道内每条落点路径都双写/单写正确（`moveCardsAtomic` 循环 1、`applyOneTime`、`setDrawPile`、`drawOne` 洗回），无漏写；隐患只在调用方传错 fromPlace（发现 4） |
| 7 drawCards 来源推断 | 链条成立：`drawOne` 只 shift 不改登记 → 映射仍是 DrawPile → 推断出 from=undefined/fromPlace=drawPile（out.json P8），与 `room.cpp:3702-3721` 的 `from=NULL` 形状一致 |
| 8 弃牌堆顺序 | `push`（旧牌在下，有意偏离参照的 prepend）；多张牌进堆顺序与传入顺序一致（out.json P9） |
| 9 WrappedCard.reset 触发点 | `moveCardsAtomic` 与 `applyOneTime`（两段式第二段：桌面→弃牌堆）两处都按 `toPlace === DiscardPile` 复位，通道内没有别的进弃牌堆路径，无漏；无条件复位是有意偏离（design D6） |
| Place / MoveReason / 掩码取值 | 与 `player.h:84-88`、`structs.h:156-206` 逐一一致，抽查 `baseReason` 归类正确 |
| 引擎边界 | card-moves / card / wrapped-card 无浏览器 API、无 Math.random、不 import UI |

## 测试覆盖缺口（供修复时补测）

- `tests/card-moves.test.ts:267-280` 的「目标不同则分开」只测了 `mergeMoves`，绕过了 `breakDownCardMoves`/`moveCardsAtomic`，正好躲开发现 1。
- 全仓没有一条断言检查 `CardsMoveOneTime` 载荷上的 `isLastHandcard`；:306-322 那条断言的 [false, true] 恰恰把发现 3 的偏离固化成了期望值。
- 没有一条用 `Place.DrawPileBottom` 作为落点（:132 只测映射归一）。
- 没有一条测「调用方填的 fromPlace 与映射不符」或 `Place.Unknown` 来源。
