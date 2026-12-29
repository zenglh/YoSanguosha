# round2 审查（第 2 轮，只读；验证修复 + 抓修复引入的新问题）

方法：逐条对照源码与参照仓库 `D:\GitRepository\QSanguosha`；用 round1 留下的 `card-moves.ts.bak` / `room.ts.bak`（md5 与 round1 记录一致，只读引用）做真实 diff；探针 `D:\Desktop\ssprobe2\probe.test.ts`（vitest，root 指向仓库）实测；`pnpm lint / test / build`、`openspec validate --strict`。

## 发现

- `src/engine/card-moves.ts:222,229: 高: separateMoves 对 `from === undefined` 的组一律判 `isLastHandcard = true`（名册取 `group.from?.hand ?? []` → 空数组 → `length === 0` 为真）。参照 `_separateMoves` 的 `if (from && from_handcards.contains(from))`（`room.cpp:3974-3981`）对 `from == NULL` 直接跳过，`CardsMoveOneTimeStruct.is_last_handcard` 保持构造默认 false（`structs.h:234`）。**本轮重写引入的回归**：旧实现只在 `fromPlace === Place.Hand` 时计算，摸牌与「桌→弃牌堆」均为 false；现在摸牌（`drawCards` 不传来源，`room.ts:394`）的完成事件实测为 `true`，参照 `drawCards` 的 `move.from = NULL`（`room.cpp:3713-3718`）为 false。修复方向：第二遍开头加 `if (!group.from) { group.isLastHandcard = false; continue; }`。
- `src/engine/card-moves.ts:229: 中: 手牌名册已被前一组扣空时，本组仍被置 `true`；参照有 `if (!move_ids.isEmpty())` 门槛（`room.cpp:3976-3980`），名册空则保持默认 false。实测混合来源（手牌 + 装备区，同一 `from`）两组都拿到 `true`，参照为 `[true, false]`。修复方向：`if (roster.length === 0) group.isLastHandcard = false; else group.isLastHandcard = ...`（与上一条合起来才与参照逐字等价）。
- `src/engine/card-moves.ts:493: 中: `throwCard` 第二段没传 `who`，`from` 由位置记录推断成 `undefined`（第一段已把 owner 清空）。参照的对应调用 `CardsMoveStruct move2(new_list, who, NULL, Player::PlaceTable, Player::DiscardPile, reason)`（`room.cpp:3769-3771`）**保留 `from = who`**。实测弃置完成事件第二段 `from = null`（参照应为该玩家），同时这也是上一条 `isLastHandcard` 为真的触发源。修复方向：第二段 `moveCardsAtomic` 传 `from: who`。
- `src/engine/room.ts:439-445: 低: `discardCards` 逐张调 `throwCard` → 一次弃置多张产生 N 次两段移动；参照 `askForDiscard` 是**一次** `throwCard(&dummy_card, reason, player)`（`room.cpp:5018-5025`，DummyCard 聚合全部选中牌），即一次两段。事件粒度（N 组 `BeforeCardsMove`/`CardsMoveOneTime` vs 1 组）的偏离未记入 proposal 偏离清单。弃牌堆顺序不受影响（实测 `[one, two, three]`）。修复方向：记入偏离清单，或改用虚拟牌聚合成一次弃置。
- `src/engine/card-moves.ts:247 + src/engine/player.ts:86: 低: `removeFrom` 对 `fromPlace === undefined` 空操作，而 `Player.addCard` 不写位置记录（与已补映射的 `Player.equip` 口径不一致）。牌在容器里但映射缺失、调用方又没给 `fromPlace` 时，牌会**同时留在原容器与目标容器**（实测 `a.hand=[1]` 且 `b.hand=[1]`，映射指向 B），违反 spec「每张实体牌至多属于一个区域」。当前无引擎内路径触发（引擎内一律先 `setCardMapping` 再 `addTo`），属公开 API 的陷阱。修复方向：`addCard` 同样写映射，或 `removeFrom` 在 `fromPlace` 为 `undefined` 时抛错（不静默）。
- `src/engine/player.ts:137: 低: `equip()` 新增的 `this.room.setCardMapping(...)` 依赖 `room` 已回填；在 `addPlayer` 之前调用即 `TypeError: Cannot read properties of undefined`（实测），且映射未写入。本 change 内零调用方。修复方向：加一行守卫或把「必须先 addPlayer」写进方法注释。
- `tests/card-moves.test.ts:1029-1032: 低: 「牌堆摸空洗回之后仍然一致」的 id 列表在**断言时刻**从容器现取（deck + 手牌 + 弃牌堆），每张牌必然在容器内 → `expectConsistent` 的「映射 → 容器」反向分支在该用例恒不触发，形同装饰。修复方向：像另两条一样在 setup 时捕获 id 列表。
- `tests/card-moves.test.ts:1068: 低: `expect(a.judgeZone.map((c) => c.id)).toEqual([second.id, a.judgeZone[1]!.id])` 自指——第二个元素与自身比较，只等价于断言「长度 ≥ 2」，没验证第三张牌是不是 `addCard` 那一张。修复方向：显式断言第三张牌的 id。
- `tests/card-moves.test.ts:1143: 低: 用例名「来源区域以位置记录为准，调用方传错也**不会摘错容器**」，但只断言 `breakDownCardMoves` 的输出 `fromPlace`，没跑执行器、没验容器终态，名实不符。修复方向：补一次 `moveCardsAtomic` 并断言原装备区已空、目标容器恰有一张。
- `openspec/changes/phase02-add-card-move-channel/proposal.md:16: 低: What Changes 仍写 `separateMoves`（按 **9 项**键拆回），与实现及本文件 :68 的「本项目八项」自相矛盾。
- `openspec/changes/phase02-add-card-move-channel/proposal.md:60: 低: 偏离项 3 仍写「`addSubcard` 越界抛错」，但该 API 已明确不提供（本文件 :66 项 9），越界抛错实际由 `collectSubcards`（`src/engine/card.ts:46`）承担。措辞应与实现对齐。
- `openspec/changes/phase02-add-card-move-channel/design.md:98: 低: D8 标题仍写「拆分键 **9 项**」，正文（:101）已是八项。
- `openspec/changes/phase02-add-card-move-channel/tasks.md:5`（另 `:72`）: 低: 仍写「偏离清单（**7 项**）」，proposal 已是 11 项。
- `openspec/changes/phase02-add-card-move-channel/tasks.md`（实施记录末段）: 低: 仍写「本 change 新增 82 个，总数 **123**」，实际 133（本轮新增 10 条后未同步）；10.1 的自检口径「测试总数与 tasks.md 声称的一致」因此失效。

## 逐条验证（声明已修 13 条）

| # | 声明 | 结论 | 证据 |
|---|---|---|---|
| 1 | `breakDownCardMoves` 的 `index` 挪进 `for (const move of moves)` | 属实 | `card-moves.ts:110` 在循环体内（`.bak` 在 :106 循环外）；新增用例 `tests/card-moves.test.ts:1116` 覆盖「同源不同目标」 |
| 2 | `mergeMoves` 的 `isLastHandcard` 取或 | 属实 | `card-moves.ts:163`，与 `room.cpp:3915-3916` 同义 |
| 3 | `separateMoves` 重写：① 声明值做拆分键 ② 名册跨组共享 ③ 组装后整组计算 | **部分属实** | ① `:188/:202` 用 `one.isLastHandcard===true` ✓；② `:216-224` 每玩家一份快照 ✓（但缺参照的 `from != NULL` 与「名册已空」两道门槛，见发现 1、2）；③ `:229` 组装后计算 ✓ |
| 4 | 来源区域位置记录优先；`removeFrom` 对 `Place.Unknown` 空操作 | 属实 | `card-moves.ts:116-117`（`.bak` 为 `move.fromPlace ?? getCardPlace`）；`:263-267` 含 `Place.Unknown` 返回；探针 Q7 显式 `Place.Unknown` → 归一为 `hand` |
| 5 | `discardCards` 逐张 `throwCard`；`throwCard` 新增 `fromPlace` | 属实 | `room.ts:439-445`（`.bak` 为单次 `moveCardsAtomic` 批量）；`card-moves.ts:477,485` |
| 6 | `addToPile` 的 `DrawPileBottom` 由 `unshift` 改 `push` | 属实 | `room.ts:171-172`（`.bak` 两者共用 `unshift`） |
| 7 | `Player.equip` 补写位置记录 | 属实 | `player.ts:137`。副作用见发现 6 |
| 8 | `WrappedCard.clearFlags` 删除 | 属实 | `wrapped-card.ts` 全文无 `clearFlags`；`src/` 与 `tests/` 零引用（仅 round1 报告提及） |
| 9 | `moveCards` 的 `originFromPlace` 加 `shortcut:` 注释 | 属实 | `card-moves.ts:423-424` |
| 10 | 「两个技能都能改到同一次移动」改为断言 `toPileName === 'ab'` | 属实 | `tests/card-moves.test.ts:903` |
| 11 | 一致性心跳改双向并接收已知 id 列表 | 属实（一处用例内退化） | `tests/card-moves.test.ts:976-993` 双向 ✓、`:998/:1015` 传 setup 捕获的 id ✓；`:1029` 的第三处反向分支恒不触发（见发现 8） |
| 12 | 删 `expect(room).toBeDefined()` 与 `getCardPlace(-1)` | 属实 | 全文件 grep 为零；`getCardPlace(12345)` 那条是未登记 id 的边界用例，非恒真构造 |
| 13 | 新增 placeOf/addCard/removeCard、同源不同目标、名册跨组共享、牌身份确定性用例 | 属实 | `:1043-1105`、`:1116-1141`、`:326-357`、`:1164-1185`；断言有效性见发现 9、10 |

文档侧：`proposal.md` 偏离清单 11 项 ✓、`collectSubcards` 已出现 ✓；`design.md` D4 已补「来源区域以位置记录为准」整段 ✓；`tasks.md` 5.3「8 项」✓、2.1/3.1 的 `addSubcard`/`modified` 已改为偏离说明 ✓。残留陈旧见发现 11-14。

## 新增问题排查（B 节指定项）

- **拆分→合并往返**：成立。探针 Q6：`separateMoves(mergeMoves(x))` 与其再跑一次结果逐项相同（含 `isLastHandcard`）；`tests/card-moves.test.ts:282` 的往返用例仍绿。`isLastHandcard` 只进 `splitKey`/输出、不进 `mergeKey`，重写未破坏该性质。
- **`removeFrom` 对 Unknown 空操作**：能构造出「该摘的没摘」（探针 Q5，牌同时留在两容器），但触发条件不是 `Place.Unknown` 而是 `fromPlace === undefined`（`:247` 的早返回，`.bak` 已存在该行）；`Place.Unknown` 改为空操作本身安全——`breakDownCardMoves` 已用位置记录兜底，只有「容器里有牌但位置记录缺失且调用方也没填」才漏。详见发现 5。
- **`discardCards` 顺序与事件次数**：顺序与传入一致（探针 Q3 `[one, two, three]`）；事件数由 2/张 变为 4/张（两段各 2），3 张共 12 次（旧实现 6 次）。`tests/smoke.test.ts:49` 的「弃牌堆长度为 5」仍成立（只断长度）；`tests/smoke.test.ts` 11 条全绿。
- **循环依赖**：无。`room.ts:9` 的值导入 `moveCardsAtomic, throwCard` 与 `card-moves.ts:4` 的 `import type { Room }` 不构成运行时环（type-only 被擦除，`vite build` 22 模块正常打包含 `room.ts`）。`pnpm build` 通过。
- **`Player.equip` 在 `addPlayer` 之前**：抛 `TypeError`，映射不写（探针 Q8，`this.room === undefined`）。零调用方，但属公开方法的隐藏前置条件。
- **新测试质量**：无恒真断言；发现 9、10 两条名实不符 / 自指，发现 8 一条反向核对退化为装饰；`:326` 与 `:359` 两条 `isLastHandcard` 用例不重复（前者跨组共享、后者非手牌来源）。

## Gate（C 节）

- `pnpm lint` → 绿（0 问题）。
- `pnpm test` → **7 files / 133 tests passed**（round1 基线 123，本轮新增 10）。`tasks.md` 仍写 123，已计入发现 14。
- `pnpm build` → `tsc --noEmit` 通过 + `vite build` 成功（22 modules，`dist/` 已在 `.gitignore`）。
- `npx openspec validate phase02-add-card-move-channel --strict` → `Change 'phase02-add-card-move-channel' is valid`。
- 探针与备份比对：`D:\Desktop\ss-review\card-moves.ts.bak` md5 `0162238ace23ec2173ce8068cc85af13`、`room.ts.bak` md5 `1c9585b0dace647fe55adde1ee3ba237`，与 round1 记录一致（仅作为对照，未修改）。仓库源码未做任何变异改动。

## 结论

**本轮发现 14 处问题**（高 1、中 2、低 11）。第 1 轮 21 处中，作为清单声明的 13 条**全部落实**（第 3 条部分到位、第 11 条一处用例退化）；但为修第 3 条而重写的 `separateMoves` 引入了 1 处高危回归（摸牌与弃置第二段的 `isLastHandcard` 由 false 翻成 true，参照为 false），并使弃置第二段的 `from` 丢失——两者都在核心通道上，且无任何测试覆盖。
