# Round 1 — 范围审查（change 要求 vs 实现 vs 文档）

审查对象：`phase02-add-card-move-channel`。手段：读 6 份 change 文档 + 全部改动文件（新增 3 + 改动 9 + 新增测试 3），逐个导出/新方法 grep 消费者，跑 `vitest`(123 通过) / `eslint`(0) / `tsc --noEmit`(0)，抽查参照仓库 `D:\GitRepository\QSanguosha` 的 `file:line`。仓库无 commit，无法做真正的 diff，历史断言核对靠 phase01 的 tasks/review 记录。

结论：**未发现「多做」到需要删功能的越界实现**（除 `clearFlags` 一条），**核心实现与 tasks/spec/design 基本一致**；发现 8 处问题，主要为文档陈旧与少数验证项名实不符。

## 发现清单

- `src/engine/wrapped-card.ts:57`: 中: `clearFlags()` 在 `src/` 与 `tests/` 均无任何调用者，且 tasks/spec/design 都没要求它；它是 `setFlags('.')` 的重复（`flags.clear()`）。删掉，或改由 `setFlags('.')` 覆盖。
- `openspec/changes/phase02-add-card-move-channel/proposal.md:20`（另 `:39`）: 中: What Changes 仍写 `Card` 支持 `addSubcard` 作为 `card.ts` 的导出，但实现（实施记录 #5）已不提供该 API，改由 `collectSubcards` 承担；`collectSubcards` 在 proposal 全文未出现。proposal 未随实施记录同步（正是未勾的 10.4）。把两处措辞改成 `collectSubcards`。
- `openspec/changes/phase02-add-card-move-channel/specs/engine/card-moves/spec.md:176`（Requirement「弃置经桌面中转」）: 中: spec 无条件声明「把牌弃置时 SHALL 分两段执行」，但 `src/engine/room.ts:432` 的 `discardCards`（弃牌阶段路径，`src/engine/gamerule.ts:31` 调用）是**单段**直接落弃牌堆，不经 `Place.Table`；参照仓库的对应路径 `askForDiscard`→`throwCard`（`room.cpp:4919` / `:3737`）是经 Table 的。要么把 spec 的适用面收窄到 `throwCard`，要么让 `discardCards` 也走两段。
- `tests/card-moves.test.ts`（缺）: 中: tasks 6.1 声称「单测覆盖三区域各自的存取、以及不在任何区域时 `placeOf` 返回 undefined」，实际没有任何测试直接调用 `Player.placeOf` / `addCard` / `removeCard`；`Player.ts:69/86/103` 只被 `room.discardCards` 与 `card-moves.ts` 间接走到，`placeOf` 的 `undefined` 分支与 `addCard(Place.Equip)` 抛错分支未被断言。补两条直接单测。
- `src/engine/card-moves.ts:110`: 低: 来源区域取 `move.fromPlace ?? room.getCardPlace(id)`（调用方优先），参照仓库 `_fillMoveInfo`（`room.cpp:3839-3841`）是**无条件** `from_place = getCardPlace(id)`（映射优先）。这与 D4「有容器处容器/映射为准」的权威口径不一致，且未记入偏离清单。对齐参照或补一句偏离说明。
- `src/engine/card.ts:61`: 低: 「多张子牌**全无色**时返回 `NoSuit`」相对参照仓库是行为偏离（`card.cpp:144` 的 `(color==Red)?NoSuitRed:NoSuitBlack` 在全无色时会落到 `else` 返回 `NoSuitBlack`，是其 bug）。该偏离只写在代码注释里，未进 proposal 的「行为偏离」7 项，也未进 design.md。补进偏离清单。
- `openspec/changes/phase02-add-card-move-channel/tasks.md:36`: 低: 5.3 文字仍写「按 9 项拆分键拆回」，实现与 design.md D8 是 8 项（去掉 `open`，见实施记录 #4）。同类陈旧：`:16` 2.1 写 `addSubcard`/`addSubcards`（未提供）、`:22` 3.1 写 `modified` 标志（已去）、`:23` 3.2 写「不产生实例」（实现改为抛错）。勾选文字应随实施记录更新。
- `tests/card-moves.test.ts:823`（9.3「两个技能都能改到同一次移动」）: 低: tasks 9.3 声称「两次改写都生效」，但该测试两个技能只往 `toPileName` 追加 `a`/`b`，最后只断言 `b.hand` 里是那张牌，**没有断言 `toPileName`**——改写根本没被验证，见证力为零。补 `expect(...toPileName)` 或改成一个可观测的落点差异。
- `src/engine/index.ts:15-37`: 低（记录，非缺陷）: 以下导出在 `src/`（除 `index.ts` 中转）无功能消费者——`getEffectiveId`（仅测试）、`spliceCard`（仅契约注释+测试）、`hasFlag`（仅测试）、`obtainCard`/`throwCard`（仅测试）、`clearFlags`（无任何消费者，见上）。除 `clearFlags` 外均在 tasks 2.1/5.4/7.2/7.3 明确要求、消费者在 phase05+，不算范围越界；`clearFlags` 属多余。

## 无问题项（已核实）

- `design.md` D8「拆分键只用八项」与代码一致：`card-moves.ts:39` 的 `splitKey` 里 `reason` 展开为 5 个子字段，合计 12 段字符串，但逻辑项仍是 8 项（`reason` 恰为 `CardMoveReason` 的 5 个字段，等价于参照对整对象的比较，无额外区分度）。`open` 确已去除。
- `design.md` D6「额外偏离：去掉 `modified`」与 `wrapped-card.ts` 一致：无 `modified` 字段，`reset()` 无条件复位。参照 `room.cpp:4344-4353` 按 `isModified()` 复位的做法确未照抄。
- `reference-notes.md` 行号抽查全部对得上（实测）：`player.h:84-88`、`structs.h:156-206` 常量与掩码、`structs.h:427-500` 三分类器（合并键 4 项 / 拆分键 9 项）、`card.cpp:82-91/127-149/440-442/791-804`、`player.cpp:738-746`（判定区尾部追加）、`serverplayer.cpp:423-493`（default 吞掉）、`wrappedcard.h:41` 契约、`room.cpp:5086-5098`（`setCardMapping` 归一 DrawPileBottom、`getCardPlace` 落 `PlaceHand` 陷阱）、`room.cpp:3737-3789`（`throwCard` 用 `moveCardsAtomic` 连调两次）、`room.cpp:3992-4016` / `3839-3857` / `4133-4158`、`getCardIdsOnTable` `:5100-5120`、`momentum.cpp:190`、`serverplayer.cpp:544`、`standard-wu-generals.cpp:1166`。
- 实施记录的 7 条偏离逐条落地：① `Room.getCard` 注册表（`room.ts:78/145/188/213`）✓；② 去 `modified`（`wrapped-card.ts`）✓；③ 嵌套自过滤两道（`event.ts:46-49` 注释 + `card-moves.test.ts:857`）✓；④ 拆分键 8 项（`card-moves.ts:39`）+ design D8 已同步 ✓；⑤ 不提供 `addSubcard`/`addSubcards`（`card.ts` 只有 `collectSubcards`）✓（但 proposal 未同步，见上）；⑥ `separateMoves` 无 `room` 参数 ✓；⑦ `createVirtualCard` 按传入对象聚合（`room.ts:209`）✓。
- 测试总数 123 属实（7 文件全绿）：既有 41（deck 13 + rng 8 + trigger 9 + smoke 11）+ 新增 82（card-moves 48 + card 18 + wrapped-card 16）。
- 「既有 41 个测试一条断言都没改」**基本属实**：`tests/deck.test.ts` 的两处改动（`:19`、`:181`）只是 `room.deck = …` 改成 `room.setDrawPile(…)`，是**改调用**，断言未动；`tests/smoke.test.ts:20` 的「不同 seed 洗牌不同」比较 `.id`，而据 phase01 `tasks.md:44` 该断言在 phase01 结束时**已经**是 id 序列（phase01 由 `objectName`→`id`），本 change 未再改声明（phase02 只动了注释文字：phase01 记「8 张同名杀」，此处注释写「7 张」）。
- `applyOneTime` 第二段保 `from` = 原玩家、`fromPlaces`=Table，与参照 `_moveCards` 第二段一致（`room.cpp:4250` 保 `from`、置 `from_place=PlaceTable`），非偏离。

## 不确定 / 未能核实

- 实施记录末段「两处因实现改进而过时的断言已更新」——在 `deck.test.ts` / `smoke.test.ts` 里**找不到**这两处（两文件的断言相对 phase01 记录没有本次改动）。它们应是本 change 新增测试内部的自改。无 commit 无法确证，留待编码方指认。
- 10.3（`pnpm dev` 手工验证）未做，未运行浏览器核对 M0 演示；仅静态可确认 `src/web/main.ts` 已改 `setDrawPile`、`tsc`/`eslint`/`vitest` 全绿。
- 7.3 提到的「`Room` 上的四个薄方法」未在 change 文档里列名，测试中也无法对应到「四个」，无法核验。
