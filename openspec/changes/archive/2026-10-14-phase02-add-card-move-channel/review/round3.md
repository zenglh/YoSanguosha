# round3 审查（第 3 轮，收口轮，只读；验证第 2 轮修复 + 最终文档/门禁核验）

方法：逐条去代码里核实第 2 轮声明的 6 条；`separateMoves` 与 `room.cpp:3927-3990` 逐行对照；独立探针 `D:\Desktop\ssprobe3\probe.test.ts`（vitest，root 指向探针目录、alias 指向仓库 `src`）实测摸牌 / 弃置 / 混合来源三条路径；`pnpm lint / test / build`、`openspec validate --strict`；文档一致性人工核对。仓库源码未做任何改动。

## 发现

- `openspec/changes/phase02-add-card-move-channel/tasks.md:5: 低: 仍写「偏离清单（7 项）见 proposal.md」，而 proposal 已是 11 项；同一文件 `:72` 已改为「已从 7 项扩到 11 项」，两处口径打架。. 把 `:5` 改成「11 项」。`
- `openspec/changes/phase02-add-card-move-channel/tasks.md:56: 低: 8.2 验证写「tests/smoke.test.ts 全部 8 条通过」，实际该文件为 11 条用例（2 个 describe，含「询问层的信任边界」3 条）。. 改为 11 条（或删数字）。`
- `openspec/changes/phase02-add-card-move-channel/proposal.md:56: 低: 偏离清单缺「弃置逐张 vs 聚合」一条。参照 `askForDiscard` 把全部选中牌塞进一张 `DummyCard`、调**一次** `throwCard`（`room.cpp:5021-5024`），本项目 `Room.discardCards` **逐张** `throwCard`（`room.ts:439-445`），事件粒度 N 组 vs 1 组。第 2 轮发现 4 未落实。. 补一条偏离，或改实现为一次聚合（虚拟牌）。`

## 逐条验证（声明已修 6 条）

| # | 声明 | 结论 | 证据 |
|---|---|---|---|
| 1 | `separateMoves` 第二遍：`from` 为空的组 `isLastHandcard=false` | 属实 | `card-moves.ts:221-224`。探针 P1 摸牌完成事件 `from=null / last=false`；与 `room.cpp:3975` 的 `if (from && from_handcards.contains(from))` 一致 |
| 2 | 第二遍：名册被前一组扣空 → 本组保持 false 且不再扣 | 属实 | `card-moves.ts:233-239`（`if (roster.length === 0) { false; continue; }`）。探针 P4/P7 混合来源 → `[true,false]`；P8（装备组在前）→ `[false,true]`，逐条对上 `room.cpp:3977-3981` 的 `if (!move_ids.isEmpty())` 门槛 |
| 3 | `throwCard` 第二段传 `from: who` | 属实 | `card-moves.ts:511-516`。探针 P2/P5：第二段完成事件 `from=a`（原为 null） |
| 4 | `Player.equip` 撤销写位置记录，改为契约注释 | 属实 | `player.ts:142-146` 只 `equips.set`、无 `setCardMapping`；契约写在 `equip` 注释里并交叉引用 `addCard`/`removeCard`（`player.ts:82`、`:135-140`），三原语均覆盖 |
| 5 | 心跳用例改固定 id 列表 / judgeZone 自指改具体对象 / 「不摘错容器」真跑执行器 | 属实 | `tests/card-moves.test.ts:1024`（洗回用例 setup 捕获 id）、`:1068`（`toEqual([second, third])`）、`:1159-1163`（`moveCardsAtomic` 后断言 `equips.size===0`、`b.hand`） |
| 6 | 新增 3 条 `isLastHandcard` 边界用例 | 属实 | `tests/card-moves.test.ts:1212 / :1224 / :1241`（摸牌 / 弃置两段 / 混合来源），断言均有效、互不重复 |

## B 节：修复可能引入的新问题

- **门槛加上后「扣完恰好为空」还算 true 吗**：能。roster 非空即进入扣减分支，扣完 `length===0` → true。探针 P3（`[手牌A,手牌B]` 一次全弃）→ `[true]`；既有用例 `tests/card-moves.test.ts:305` 同结论。
- **`throwCard` 第二段传 `who` 后来源区域会不会推断错**：不会。`breakDownCardMoves`（`card-moves.ts:112-117`）的来源区域一律以位置记录为准，`from` 只进分组键与「源==目标」丢弃判定，不参与区域推断。探针 P5：第二段 `fromPlaces=[table]`、`removeFrom` 对 `Place.Table` 空操作、牌正确落弃牌堆；P6：`from` 故意传错玩家，`fromPlace` 仍由映射得 `hand`。该摘的照摘，无误摘。
- **三条新增用例质量**：无恒真断言。摸牌用例有 `isLastHandcard toBe(false)` 兜底（空则失败）；弃置用例先 `toHaveLength(2)`；混合来源用例断言 `[true,false]` 的完整数组。三条与既有 `:305` / `:326` / `:359` 用例场景不同、不重复。
- **用例总数 / 恒真用例**：`tests/card-moves.test.ts` = **13 个 describe、61 条用例**；全仓 = 7 文件、**136 条**（与 `pnpm test` 一致）。逐条排查 `not.toThrow` / `toBeUndefined` 等弱断言，均为有效边界用例（如 `:1097` 的 `removeCard(9999)` 与上方容器断言配对），**未发现永远不会失败的用例**。

## C 节：最终核验

- `pnpm lint` → 绿（0 问题）。
- `pnpm test` → **7 files / 136 tests passed**（61+18+13+8+11+9+16 = 136）。`tasks.md:94` 的「新增 95，总数 136」与事实相符（136 − 41 基线 = 95）。
- `pnpm build` → `tsc --noEmit` + `vite build` 成功（22 modules）。
- `pnpm exec openspec validate phase02-add-card-move-channel --strict` → `Change 'phase02-add-card-move-channel' is valid`。
- **proposal.md 偏离清单**：编号 1–11 连续、无重号漏号；`:16` 已改为「8 项键」、`:68` 项 11「参照九项、本项目八项」自洽；项 3 措辞已与实现（`collectSubcards` 抛错）对齐。**唯缺**发现 3 的那条。
- **design.md D1–D10**：与代码一致。D8 标题「合并键 4 项、拆分键 8 项（参照 9 项）」与 `card-moves.ts:29-31`（4 项）/ `:39-55`（6 基础项 + reason 5 子字段 + isLastHandcard = 逻辑 8 项）一致；`reason` 在代码里展开为 `reason/playerId/targetId/skillName/eventName` 5 段，恰等于 `CardMoveReason` 的 5 字段，逐字等价参照的 `CardMoveReason::operator==`，D8「8 项」成立。
- **tasks.md**：勾选全 `[x]`；实施记录末段「41 基线 / 新增 95 / 总数 136」与事实相符；审查记录第 2 轮「14 处、新增 3 条」与 round2.md 一致。残留 `:5`、`:56` 两处陈旧数字（见发现 1、2）。
- **reference-notes.md `file:line` 抽查**（全部命中）：`player.h:84-88` Place 枚举；`structs.h:228-238` `CardsMoveStruct` 默认 `is_last_handcard=false`；`structs.h:209-226` `CardsMoveOneTimeStruct`；`room.h:441-469`/`:471-500`/`:418-439` 三分类器的 `operator==`；`room.cpp:3737-3789` `throwCard`（两段、`move2(..., who, NULL, Table, DiscardPile, ...)`）；`room.cpp:5021-5024` `askForDiscard` 聚合 DummyCard；`room.cpp:3927-3990` `_separateMoves`；`room.cpp:3839-3857` `_fillMoveInfo`（`:3843` 无条件覆盖）；`room.cpp:5086-5098` 位置映射（含 `DrawPileBottom` 归一、未登记落 `PlaceHand` 陷阱）；`room.cpp:4133-4136`/`:4158`/`:4262` 两段式；`room.cpp:4344-4353` 弃置复位；`card.cpp:440-442` 虚拟牌、`:144` `NoSuitRed/NoSuitBlack`；`serverplayer.cpp:423-493` 三区存取。
- 探针与源码：三路径实测 `isLastHandcard` 与参照逐条同（P1..P8）。仓库源码 md5（核对未改）：`card-moves.ts=ce8e9b2a3a8fb0daa891d89635a937b9`、`player.ts=5882247f54a86ccff25dcf7160ada3cb`、`tests/card-moves.test.ts=48f570c3cbb943c5e390fd0cd62537f9`。

## 该记而没记的偏离

- 仅发现 3 那条（`discardCards` 逐张 vs 参照聚合）。其余代码—参照差异（顺序、坏比较器、`open`、`PlaceSpecial` 容器、`WrappedCard` 复位口径、`getCardPlace` 陷阱）均已记入 proposal/design。

## 结论

**本轮发现 3 处问题**（全部低、全部文档一致性）。第 2 轮声明的 6 条修复**全部落实且经实测对参照语义**；核心通道（`separateMoves` / `throwCard` / `equip`）本轮无新问题，三条新增用例无恒真、无重复。收口只差 3 处文档数字/条目同步。
