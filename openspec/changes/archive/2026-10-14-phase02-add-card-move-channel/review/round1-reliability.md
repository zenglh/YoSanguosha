# Round 1 可靠性审查（异步 / 确定性 / 回归）

审查范围：`src/engine/{card,card-moves,wrapped-card,types,event,room,player,index}.ts` 与 `tests/*`。
方法：读码 + `pnpm lint/test/build` + 变异测试（改动后已还原并核对 md5）+ 独立探针（写在 `D:\Desktop\ss-review\`）。

## 发现

- src/engine/card-moves.ts:106: 中: `breakDownCardMoves` 的 `index` 分组表声明在 `for (const move of moves)` **外层**，导致跨 move 分组：两条来源相同 `(from, fromPlace, fromPileName)` 但目标不同的请求被并成一组，后一条的 `to/toPlace/reason` 被静默丢弃。参照仓库 `_breakDownCardMoves`（`room.cpp:4107-4125`）的 `moveMap` 声明在外层循环**内部**，是本项目移植时的偏差。已用探针复现：两条请求（同一来源、一条 →B 手牌、一条 → 弃牌堆）合并成 1 组，两张牌都被送进 B 手牌，第二张的 `toPlace: discardPile` 丢失。修复方向：把 `const index = new Map(...)` 移进 `for (const move of moves)` 循环体内，恢复「每条 move 各自分组」。当前无调用方传入混合目标列表（`discardCards`/`drawCards`/`throwCard` 传入的列表目标一致），故未触发，属潜在静默错路由。

- tests/card-moves.test.ts:823: 中: 「两个技能都能改到同一次移动」为空断言。两个技能把 `toPileName` 追加 `'a'`/`'b'`，但断言只有 `expect(b.hand.map(id)).toEqual([card.id])`——这是普通移动的必然结果，两个技能都不执行也照样通过；注释里自称的「可观测痕迹 `pileName`」从未被断言。修复方向：捕获 `CardsMoveOneTime` 负载或返回值，断言 `toPileName === 'ab'`；或让两技能改出不同的可观测落点。

- tests/card-moves.test.ts:962: 中: 「一致性心跳」抓不到它声称要守的漂移。变异测试：删掉 src/engine/room.ts:417（`drawOne` 洗回后逐张 `setCardMapping`）后，三个心跳用例**全绿**，唯一变红的是 tests/card-moves.test.ts:170 的专测。原因：该用例把牌堆整体摸空，洗回后没有牌残留堆中，断言时容器与映射恰好又一致。另有覆盖缺口：`expectConsistent`(:924-936) 只做「容器 → 映射」单向比对，映射指向一个牌并不在其中的容器（幽灵记录）除 `Place.Table` 外不可见。修复方向：洗回后只摸走一部分、留牌在堆中；并补「映射 → 容器」反向校验。

- tests/card-moves.test.ts:303: 低: `expect(room).toBeDefined();` 凑数断言（`room` 是 `setup()` 解构出来但其余未用的变量）。修复方向：删掉，或改用 `room` 做真实断言。

- tests/card-moves.test.ts:935: 低: `expect(room.getCardPlace(-1)).toBe(Place.Unknown)` 恒真——`getCardPlace`(room.ts:139-142) 对任何 `id < 0` 无条件返回 `Place.Unknown`，与状态无关。修复方向：删掉或换成有状态的负例。

- tests/smoke.test.ts:9: 低: 「同一 seed 的两局必须逐条一致」比的是 `Presenter.onNotify` 日志（helpers.ts:24-27 只记 `type|名字|阶段|cards.length|turn`）。本 change 新增的 `BeforeCardsMove`/`CardsMoveOneTime` 是 `Event` 不是 `Notify`，日志里看不到；且日志只记张数、从不记牌 id——「哪张牌到了谁手里」的漂移不可见（探针已证实 deck/hand 的 id 序列确实确定，但那靠代码保证，不靠此测试）。design.md 风险表把它称作确定性的「守门人」，名不副实。修复方向：在 recorder 里补记牌 id（或对移动事件做一条 trace 比对）。

- src/engine/card-moves.ts:179: 低: `separateMoves` 的 `handLeft` 建在外层 `for (const one of oneTimes)` 内，每组 `one` 重置一次。当同一玩家的手牌被拆进多个 `one`（目标区域不同）时，`isLastHandcard` 会从完整手牌数重新起算，结果可能为假。参照仓库 `_separateMoves`（`room.cpp:3951-3971`）用一份 `from_handcards` 快照贯穿所有分组。M1a 无消费者，暂不影响。修复方向：把快照提到循环外，按来源玩家跨组共享。

- src/engine/card-moves.ts:408: 低: 两段式 `moveCards` 只记 `one.originFromPlace = one.fromPlaces[0]`，来源区域混合时丢失其余牌的原区域。无消费者，仅记录。

## 已验证无问题

- 确定性：`drawOne`（room.ts:412-422）随机数消费未变——仍是单次 `rng.shuffle([...discardPileCards])`，新增的只是纯映射循环，不碰 rng。grep 全仓无新增 `rng.` 消费者（仅 `ai-agent.ts`、`deck.ts`、`room.ts:415` 三处旧点）。同种子两局的日志、牌堆 id、手牌 id 全等（探针）。
- 虚拟牌 id：`nextVirtualCardId` 在 Room 实例上（room.ts:65），两个 Room 各自产出 `-1,-2…`（探针 P4 证实 id 相同），但注册表/映射/`wrappedCards` 全部实例私有，无串号；同房间反复创建单调递减，不冲突。
- 异步：技能在 `BeforeCardsMove` 里 `await room.askForChoice` 不会撞 `pendingAsks`——抽牌路径（`drawCards`）与弃牌路径（`askForDiscard` 之后调 `discardCards`）两处探针均通过。ask 严格串行、`finally` 释放（room.ts:301-317），引擎内没有「在未决询问内发起移动」的调用链。
- 循环依赖：`card-moves.ts` 只以 `import type` 引 Room/Player，运行时反向依赖不存在；`index.ts` 的 `export *` 无重名遮蔽。
- 引擎边界：`pnpm lint` 绿（`no-restricted-globals`/`no-restricted-imports`/`Math.random` 规则生效）。

## 命令与关键输出

- `pnpm lint` → 绿。
- `pnpm test` → `Test Files 7 passed | Tests 123 passed`。
- `pnpm build` → `tsc --noEmit` + `vite build` 成功。
- 变异 1（room.ts:417 删 `setCardMapping`）→ `1 failed | 122 passed`，仅 `洗回弃牌堆时把牌重新登记为牌堆` 变红。已还原，md5 与基线一致（`1c9585b0dace647fe55adde1ee3ba237`）。
- 变异 2（card-moves.ts:314 删执行器 `setCardMapping`）→ `12 failed | 111 passed`，三个心跳用例全部变红。已还原，md5 一致（`0162238ace23ec2173ce8068cc85af13`）。
- 探针（`D:\Desktop\ss-review\`，配置 root 指向仓库、`include` 指向桌面文件）：
  - 复现发现 1：`GROUPS= 1 [{"ids":[1,2],"toPlace":"hand","toName":"B"}]`。
  - `P1 asked=1 drawn=2 hand=2`；`P2 hand=3 discard=2`（无并发询问异常）。
  - `P3 logEqual=true deckEqual=true`；`P4 v1=-1 v2=-1 collide=true`。

## 结论

发现 8 处（中 3、低 5），其中 1 处（发现 1）是参照仓库移植偏差造成的静默错路由，当前不可达但埋在核心通道里；其余为测试质量问题（空断言 / 恒真 / 覆盖缺口）与两处无消费者的潜在低危。异步与确定性两个方向未发现可证伪之处。
