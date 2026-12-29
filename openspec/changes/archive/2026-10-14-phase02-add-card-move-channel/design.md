# Design

## Context

动机见 `proposal.md` 的 Why。需求见 `specs/engine/card-moves/spec.md`。

本项目的既有形状约束了做法：

- **引擎与 UI 分离**：`src/engine/**` 零浏览器 API、禁 `Math.random`（`eslint.config.js` 强制），引擎通过 `Presenter` 单向通知 UI。
- **所有询问都是 `Promise`**：参照仓库用 `QSemaphore` 把异步询问伪装成同步阻塞，本项目的 `Room` 不阻塞、不轮询。
- **触发模型的形状**：`Room.trigger` 一次性收集所有玩家的技能 + 房间规则，按 `priority` 降序稳定排序，逐个 `triggerable` → `cost` → `effect`，`effect` 返回 `true` 即打断。参照仓库是外层遍历玩家、内层遍历技能（座位序）。
- **既有可变 payload 的先例**：`src/engine/phase.ts` 的 `PhaseChangeStruct` 就是「技能就地改字段、外层读回」。本设计直接复用这个模式，不新造 API。
- **M0 的牌区是裸数组**：`room.deck` / `room.discardPile` / `player.hand` / `player.equips` / `player.judgeZone`（最后这个声明了但全仓无读写）。全仓 `.deck` 写入点只有 4 处。
- **参照仓库 `D:\GitRepository\QSanguosha`**（只读）是本设计的规则来源。它是 C++/Qt 桌面程序，牌的移动子系统与身份局无关，可整体参照；异步机制不能照搬。

## Goals / Non-Goals

**Goals:**

- 所有牌的位移收敛到一个入口，位移前后各有一次可拦截、可改写的事件。
- 「牌在哪、属于谁」有唯一可查询的答案，且能由位置推断来源（调用方不必填全）。
- 虚拟牌（一张牌由若干实体牌构成）在位移时正确展开为实体牌。
- M0 的裸数组写法被替换掉，且**既有测试断言一条都不用改**。

**Non-Goals:**

- 不实现任何牌的行为（`onUse` / `onEffect` / 目标合法性）——属 phase04/05/07/09/12。
- 不做身份局规则、不做装备槽位（`src/data/cards.json` 只有 `type: 'equip'`，无槽位字段）。
- 不做隐藏信息（单机无「谁能看到哪张牌」的面），因此不引入参照仓库的 `open[]` 可见性数组。
- 不做死亡处置（`ignoreChanges` 参数与「目标已死改投弃牌堆」属 phase10）。
- 不做 `PlaceSpecial` 的自定义牌区容器（属 M2）。

## Decisions

### D1：常量全量照抄，结构体字段与执行分支按首个消费者增量加

`Place`（11 值）、`MoveReason`（全部父/子值 + 掩码 `0x0f`）**一次给全**——它们是零运行时成本的声明，且是「不回头改通道」的核心诉求。但**结构体字段、执行分支、API** 只写有消费者的部分。

- **被否**：字段也一次给全（照抄 `open[]` / `is_last_handcard` / `origin_*` 的完整集合）。这些字段在本 change 内没有读取方，写进去就是永远不被验证的死数据。加字段是纯追加，不影响后续 change。
- **例外**：`isLastHandcard` 与 `origin_*` 保留——前者进了拆分键（决定事件粒度），后者是两段式移动的必要组成（D5）。

### D2：`Card` 加一个可选字段，而不是引入判别联合

虚拟牌以 `id < 0` 判定，子牌存 `Card.subcards?: readonly number[]`。

- **被否**：`RealCard | VirtualCard` 判别联合。本项目 `Card` 的 `.suit` / `.number` / `.type` 被 `deck.ts`、`tests/`、`web/` 大量直读，改成联合会波及所有这些点，而当前收益为零。
- **被否**：`WrappedCard` 那种「包裹层持有内层牌面」的做法用于此处——见 D6。

`Room.createVirtualCard` 用 **Room 私有**的负计数分配 id（不能在模块级，否则测试里两个 Room 互相串号，破坏固定种子的可复现性）。

### D3：`MoveReason` 用数值常量 + 位掩码，不用字符串枚举

参照仓库是「父类 nibble + 子类」的位掩码，判类写 `(reason & 0x0F) === S_REASON_DISCARD`。本项目 `types.ts` 一律用 `as const`，但这里**刻意用数值**：

- 原因值有父子包含关系（`Throw` 是 `Discard` 的子类），字符串枚举表达不了 `& 0x0F` 的归类语义。
- `baseReason(r)` 一个函数收口归类判断，避免技能里散落。

`CardMoveReason` 本身仍是值对象（`{ reason, playerId?, targetId?, skillName?, eventName? }`），字段名沿用参照仓库语义。

### D4：位置权威 = 「有容器处容器为准，无容器处映射为准」

- 有实体容器的区域（手牌 / 装备区 / 判定区 / 牌堆 / 弃牌堆）：容器与映射**双写**，容器是权威。
- 无容器的区域（桌面中转区 / 判定牌暂存区 / 自定义牌区）：**只写映射**。

这不是折中，是照搬参照仓库的结构：`ServerPlayer::addCard/removeCard`（`src/server/serverplayer.cpp:423-493`）只处理三个玩家区域，`default` 分支把其余落点吞掉；桌面中转区的牌仅靠 `setCardMapping(card_id, NULL, PlaceTable)`（`src/server/room.cpp:4209`）记录，而「桌上有哪些牌」的查询 `getCardIdsOnTable`（`src/server/room.cpp:5113-5120`）查的是位置映射、不是任何容器。

**因此本 change 不新增「桌面容器」**。参照仓库里那个 `table_cards` 容器（`room.cpp:4039` / `4203`）对应的其实是 `PlaceSpecial`（自定义牌区），不是 `PlaceTable`。

**偏离**：参照仓库对未登记 id 的 `getCardPlace` 会落到 `QMap::value()` 的默认值 `PlaceHand`（`room.cpp:5095-5098`，是个陷阱）；本项目返回「未知」。

**来源区域以位置记录为准**：参照的 `_fillMoveInfo`（`room.cpp:3839-3857`）在 `:3843` 是 `moves.from_place = getCardPlace(card_id)`，**无条件覆盖**调用方给的值；只有 `from` 是「调用方没填才补」。本项目照此——记录查得到就用记录，查不到（`Unknown`）才用调用方给的值。这条重要：调用方传错来源区域时，若信了调用方，会去错的容器里摘牌（静默失败），结果是同一张牌同时留在原容器里又出现在目标容器里。

### D5：`moveCards` 两段式与 `moveCardsAtomic` 并存，`throwCard` 走后者

参照仓库有两个入口：`moveCardsAtomic`（直通，一次 `BeforeCardsMove`）与 `moveCards`（经桌面中转，两次 `BeforeCardsMove`，带 `origin_*`）。两者都做。

但**核对后修正了一处认知**：`throwCard`（`room.cpp:3737-3789`）用的是 **`moveCardsAtomic` 连调两次**（`:3769-3775`：先 `PlaceUnknown → PlaceTable`，再 `PlaceTable → DiscardPile`），**不是**两段式 `moveCards`。两段式 `moveCards` 在全参照仓库的唯一调用者是吴将的换手牌技能（`src/package/standard-wu-generals.cpp:1166`），M1a 内零调用。

后果：两段式 `moveCards` 在本 change 里**没有功能消费者**，它的验收只能靠直接单测。这是有意的范围选择（一次把地基打厚），已记入 `proposal.md` 的范围张力一节。

**不引入** `ignoreChanges` / `enforceOrigin` 参数（`room.h:339-340`）：其规则是「目标已死则改投弃牌堆」，M1a 无死亡判定。

### D6：`WrappedCard` 在 TS 里是「房间级可变牌面注册表」，不是包裹层

参照仓库的 `WrappedCard`（`src/core/wrappedcard.h:41`）存在的前提是 Qt 的全局共享 `Card*` + 需要就地改牌面。TS 里实体牌是各自持有的值记录，但 `Card` 的字段是 `readonly`——**改判、改花色、临时技名**仍需要一个可变载体。做法：`Room` 持 `Map<number, WrappedCard>`，惰性创建、同 id 同实例，移动仍只搬 id。

- **被否**：让 `Card` 字段可变。那会把「牌面」和「牌的身份」混在一起，且 `deck.ts` 的 `CARD_TABLE` 是全局只读表，改一张牌会污染牌表。
- **给 `reset()` 一个真消费者**：照 `room.cpp:4344-4353`，执行器在牌**移入弃牌堆**时复位。否则 `reset()` 是本 change 内的死方法。
- **额外偏离（实施时发现）**：参照仓库用 `m_isModified` 标志决定要不要复位。本项目**不做这个标志**——`WrappedCard` 的牌面字段是公开可变的，任何直接赋值都不会置位，标志一旦漏置就会**静默跳过复位**（实施第一条测试就撞上了这个坑）。改为「有牌面记录就复位」：没改过的牌复位本就是空操作，代价为零。

### D7：payload 可变靠「同一对象原地改写」，不新增触发 API

`Room.trigger` 返回的 `boolean` 是「打断」语义；`BeforeCardsMove` 的可变性走 **payload 对象引用**——技能就地改 `cardIds` / `fromPlaces` / `toPlace`，执行器**忽略**返回的 `boolean`。这与 `phase.ts` 的 `PhaseChangeStruct` 是同一个模式。

- **被否**：新增 `triggerMutable` 或让 `trigger` 返回改写后的 payload。多一个入口换不来正确性。
- **代价**：`cardIds` / `fromPlaces` / `fromPileNames` 是三个并行数组，技能手写三处 `splice` 极易漏。因此导出 `spliceCard(move, index)` 把一致性收在一处，并在事件契约注释里要求技能用它。

### D8：合并键 4 项、拆分键 8 项（参照是 9 项），但不复刻参照仓库的比较器 bug

- **合并键**（决定「哪些移动并成一次事件」）：`from` / `to` / `toPlace` / `toPileName` 四项（`src/server/room.h:452-455`）。`fromPlace` **不入键**——同源不同区域的牌并成一次，逐牌来源记在 `fromPlaces[]`。
- **拆分键**：参照仓库是九项 `from` / `to` / `fromPlace` / `toPlace` / `fromPileName` / `toPileName` / `open` / `reason` / `isLastHandcard`（`room.h:482-485`）。本项目**只用八项**——`open` 是可见性，单机无隐藏信息面、它恒为同一个值，对分组没有任何区分度（见 proposal 的 Non-Goals）。
- ⚠ 参照仓库这三处分类器的 `operator<` 是 OR/AND 串联的坏比较器（不是严格弱序），`QMap` 的实际分组因此比 `operator==` 更细。本项目**按 `operator==` 的字段拼规范字符串键**，不复刻这个 bug。
- **偏离**：参照的 `_mergeMoves`（`room.cpp:3885-3924`）用排序 `QMap` 组织并 `qSort` 成座位行动序；本项目按首次出现序输出。事件次数相同，顺序可能不同。

`isLastHandcard` 的算法照 `room.cpp:3975-3981`：拆分时按该来源玩家的手牌快照扣减已移出的手牌，减到 0 即为真。

### D9：摸牌走通道，但洗回留在原处

`drawCards` 循环结束后调 `moveCardsAtomic`，**不传来源**，由 D4 的位置映射推断为牌堆。`drawOne` 保持同步、**洗回逻辑不挪**——它是引擎侧唯一的随机数消费点，挪动会让「牌堆空」的判定时机从「抽之前」漂到「移动之后」，破坏同种子复现。

`drawOne` 唯一要改的是：洗回后逐张写位置映射，否则容器与映射漂移。

- **被否**：把洗回搬进执行器的「来源为牌堆」分支。那样执行器就要依赖随机数，违反「通道不含随机数」这条更容易守住的不变量。

### D10：已有装配写法的最小改动

`room.deck` / `room.discardPile` 改为**私有字段 + getter**，写入只走 `setDrawPile`（设堆 + 逐张登记位置）。因为 D4 要求牌堆里的牌有位置记录，装配必须经这个入口。

收益：**读侧完全不动**。全仓 `.deck` 写入点恰 4 处（`tests/helpers.ts` / `src/web/main.ts` / `tests/deck.test.ts` 两处），读点（`tests/deck.test.ts`、`tests/smoke.test.ts`、`src/web/presenter.ts`）全部只读、getter 返回 `readonly Card[]` 兼容。**既有断言 0 条需要改。**

## Risks / Trade-offs

- **异步重入（最高）** → 技能可在拦截事件里 `await` 询问、也可再发起一次移动。执行器无重入锁，外层在事件之后才做物理位移，会读到被嵌套调用改过的容器。缓解：不加锁（无消费者，加了是过度设计），但**契约要求技能按 `cardIds` 自过滤**，且必须有嵌套移动的集成测试。这是本 change 唯一「未测且难推理」的角落。
- **容器与映射漂移** → 双写引入第二个真相源。缓解：明确权威划分（D4），只允许执行器、`setDrawPile`、`drawOne` 写映射，并加一条「每次移动后扫全部容器与映射比对」的心跳测试。
- **确定性被破坏** → 缓解：通道不含随机数（D9）；虚拟牌负 id 计数放 Room 私有；`tests/smoke.test.ts` 的同种子逐条对比是守门人。**红线**：不得把洗回搬进执行器。
- **并行数组不一致** → 缓解：`spliceCard` 收口；`forEachCard` 以 `cardIds.length` 为上界，长度不齐时多余项被忽略（保守退化，不崩）。
- **无消费者的层** → 位置映射、两段式 `moveCards`、`WrappedCard` 在本 change 内无功能消费者，只能自测自。缓解：每层配可跑通的测试路径（如 `WrappedCard.reset` 挂在「移入弃牌堆」这一真实路径上）。若实施中发现某层确实无处咬合，可把 `WrappedCard` 拆成独立 change。
- **规模** → 本 change 是 M1 体量最大的一个（8 个文件、3 个新增）。关键路径 `02 → 05 → ...` 的起点随之后移。这是用户在知情时选定的范围。

## Migration Plan

无生产部署，无数据迁移。落地顺序即回滚顺序：11 步，每步结束 `pnpm lint && pnpm test && pnpm build` 必须绿，不允许出现「红着进入下一步」。第 8、9 步（弃牌路径、摸牌路径切换）是回归风险最高的两步，必须全量跑 `tests/smoke.test.ts`。

## Open Questions

- 虚拟牌「无花色但定色」的两个新取值（`Suit.NoSuitRed` / `NoSuitBlack`）是否够用——真正的消费者是 phase14 仁王盾判「黑色【杀】」。届时若发现还需要「定色但非红非黑」之外的其它组合，再评估。
- `PlaceSpecial` 的自定义牌区容器形状（M2 的落英/遗计类技能要用）——本 change 只保留枚举值，容器形态留到有消费者的 change。
