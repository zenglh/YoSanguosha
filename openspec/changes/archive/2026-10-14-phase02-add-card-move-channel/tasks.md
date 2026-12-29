# Tasks

> 每个任务组自带它需要的测试与文档，不把测试攒到最后。每组结束跑 `pnpm lint && pnpm test && pnpm build`，**不允许红着进入下一组**。
> 参照仓库的 `file:line` 对照表见 `reference-notes.md`。
> 偏离清单（11 项）见 `proposal.md`；实施时若发现必须新增偏离，改 `proposal.md` 再改代码。

## 1. 类型与常量

- [x] 1.1 在 `src/engine/types.ts` 加 `Place`（11 值，顺序照参照仓库）与 `MoveReason`（全部父/子值 + `MoveReasonMask` + `baseReason`）。验证：新增 `tests/card-moves.test.ts`，断言 Place 的键集合与值互不重复、`baseReason(MoveReason.Throw) === MoveReason.Discard` 等父类归类
- [x] 1.2 加 `CardMoveReason` 值对象与 `moveReason` 工厂、`CardsMoveStruct` 与 `CardsMoveOneTimeStruct` 两个结构。验证：类型检查通过；结构字段与 `design.md` D8 的合并键/拆分键一致（写进注释）
- [x] 1.3 `Card` 加可选 `subcards`；`Suit` 加 `NoSuitRed` / `NoSuitBlack`；`colorOf` 补齐这两值。验证：断言 `colorOf(NoSuitRed) === Color.Red`、`colorOf(NoSuitBlack) === Color.Black`；既有 41 个测试全过（确认追加字段零破坏）
- [x] 1.4 在 `src/engine/event.ts` 加 `BeforeCardsMove` 与 `CardsMoveOneTime` 两个事件与 payload 映射，并写下 payload 改写契约的注释（原地改写、返回 false、用 `spliceCard`、技能自行发起移动时必须按 cardIds 自过滤）。验证：`defineSkill` 在技能里能取到收窄为 `CardsMoveOneTimeStruct` 的 payload（写一个编译期用例）；`pnpm lint && pnpm test && pnpm build` 全绿

## 2. 虚拟牌子牌模型

- [x] 2.1 新建 `src/engine/card.ts`：`isVirtualCard` / `getSubcards` / `getEffectiveId` / `collectSubcards` / `aggregateSuit` / `aggregateNumber`。验证：单测覆盖 `isVirtualCard` 的 id 正负两侧、`getEffectiveId` 的实体/虚拟/无子牌三态、`collectSubcards` 拒绝非实体标识、传入虚拟牌时展开为实体子牌。（**偏离**：不提供参照仓库那对就地可变的 `addSubcard`/`addSubcards`，见实施记录 #5）
- [x] 2.2 `aggregateSuit` 的四态与 `aggregateNumber` 求和。验证：单测覆盖无子牌→无花色、单张→其实体花色、多张同色→`NoSuitRed`/`NoSuitBlack`、多张异色→无花色；点数 5+7=12
- [x] 2.3 `Room.createVirtualCard(objectName, type, sub)`：Room 私有负计数分配 id，构造时算好花色点数并展开子牌。验证：同房间两次创建 id 不同且都为负；两个不同 Room 各自的负计数互不影响；由虚拟牌构成的子牌被展开成实体 id

## 3. 可变牌面层

- [x] 3.1 新建 `src/engine/wrapped-card.ts` 的 `WrappedCard`（可变花色/点数/牌名/技名、旗标集合、`reset`、`setFlags` 支持 `-` 前缀清除）。（**偏离**：不做参照仓库的 `modified` 标志，见实施记录 #2）。验证：单测覆盖同 id 两次取到同一实例、加旗标后查询存在、`-旗标`清除后不存在、改动后 `reset` 复原
- [x] 3.2 `Room` 加 `wrappedCard(card)` 惰性注册表；虚拟牌不建 `WrappedCard`。验证：单测断言对虚拟牌调用时**抛错**（不是静默返回空）；对同一实体牌反复调用返回同一引用

## 4. 位置映射与装配改造

- [x] 4.1 `Room` 加 `cardOwner` / `cardPlace` 两张私有表与 `setCardMapping` / `getCardOwner` / `getCardPlace`；`setCardMapping` 把牌堆底归一为牌堆；未登记与虚拟牌返回「未知」。验证：单测覆盖登记后正查、牌堆底归一、未登记返回未知、虚拟牌返回未知、重新登记覆盖旧值
- [x] 4.2 `Room.deck` / `Room.discardPile` 改私有 + getter；新增 `setDrawPile`（设堆 + 逐张登记为牌堆）。验证：`pnpm build` 的类型检查是主要手段；grep 确认全仓只剩 4 处写入点待改
- [x] 4.3 改 4 处装配写入点：`tests/helpers.ts`、`src/web/main.ts`、`tests/deck.test.ts` 两处，改为 `setDrawPile`。验证：**全量 41 个既有测试一条都不改地通过**——这是本 change 「既有断言零改动」承诺的第一个检验点
- [x] 4.4 `drawOne` 的洗回块补写位置映射（洗回后逐张登记为牌堆），随机数调用次数与次序不变。验证：`tests/smoke.test.ts` 的「牌堆摸空后把弃牌堆洗回来」与「两堆都空时不抛错」通过，且「不同 seed 洗牌不同」仍通过

## 5. 移动变换层

- [x] 5.1 `src/engine/card-moves.ts` 的 `breakDownCardMoves`：先按位置映射为每张牌补全来源与来源区域，再按 `(来源, 来源区域)` 分组；丢掉「来源与目标完全相同」的空移动。验证：单测覆盖「只声明目标时来源从映射推断出牌堆」「同一次调用里来自手牌与装备区的牌被拆成两组」
- [x] 5.2 `mergeMoves`：按 4 项合并键分组，产出 `cardIds` / `fromPlaces` / `fromPileNames` 三个等长并行数组。验证：单测断言同源不同来源区域**并成一条**且逐张来源正确；目标或落点不同则分成两条
- [x] 5.3 `separateMoves`：按 8 项拆分键拆回（去掉 `open`，见实施记录 #4），并算出 `isLastHandcard`（按来源玩家手牌快照扣减该组移出的手牌，快照**跨组共享**）。验证：单测覆盖往返恒等、手牌名册跨组共享、以及「移出后手牌恰好清空」时 `isLastHandcard` 为真
- [x] 5.4 导出 `spliceCard`（三个并行数组同步删）与 `forEachCard`。验证：单测断言 `spliceCard` 后三数组仍等长且对应项一致

## 6. 移动执行器

- [x] 6.1 `Player` 加 `placeOf(card)`（扫手牌 → 装备区 → 判定区）、`addCard(card, place)`、`removeCard(id, place)`，只处理三个玩家区域。验证：单测覆盖三区域各自的存取、以及不在任何区域时 `placeOf` 返回 undefined
- [x] 6.2 `moveCardsAtomic`：拆 → 合并 → 逐条发 `BeforeCardsMove`（忽略返回值）→ 拆分 → 物理移除 → 登记位置 → 物理落点 → 发 `CardsMoveOneTime`。落点分支只写手牌/装备区（落点抛错）/判定区/弃牌堆/牌堆，桌面与判定暂存只写映射；弃牌堆用 `push`。验证：三条验收链各一条单测——手牌→桌面（断言位置为桌面且**不落任何容器**）、装备区→弃牌堆（断言离开装备区、进入弃牌堆）、手牌→判定区（断言追加到判定区尾部）
- [x] 6.3 两个事件都携带移动原因与来源/去向。验证：单测监听两个事件，断言事件次数与顺序（先拦截后完成）、以及负载里 reason / from / to / 来源区域 / 目标区域 / 牌 id 列表齐全
- [x] 6.4 牌面被改过的牌移入弃牌堆时复位可变牌面（`WrappedCard.reset` 的真消费者）。验证：单测改动一张牌的花色 → 走一次移入弃牌堆 → 断言复位
- [x] 6.5 此步旧 `drawCards` / `discardCards` 仍在，确认两者未同时生效导致同一张牌被移动两次。验证：跑全量测试，`tests/smoke.test.ts` 全绿

## 7. 上层移动函数

- [x] 7.1 两段式 `moveCards`（经桌面中转、两次拦截、记录原始目标）。验证：单测断言两次拦截事件与两次完成事件；第一段后查询位置为桌面中转区；技能在第二段改落点后落点生效；原始目标仍可查
- [x] 7.2 `throwCard` 照参照仓库用 `moveCardsAtomic` 连调两次（原区域→桌面中转区→弃牌堆），弃置虚拟牌时先展开实体子牌。验证：单测断言弃置手牌的事件序列为两段、虚拟牌展开后牌堆里只有实体子牌
- [x] 7.3 `obtainCard`（→手牌）、`moveCardTo`（通用）+ `Room` 上的四个薄方法。验证：单测覆盖弃牌堆→手牌、以及 `moveCardTo` 传虚拟牌时实体子牌逐张到位

## 8. 迁移 M0 的两条主干

- [x] 8.1 `Room.discardCards` 改走通道：逐张用 `placeOf` 得来源区域，查不到来源即抛错；保持弃牌堆相对顺序。验证：`tests/smoke.test.ts` 的「手牌超过体力值时进入弃牌阶段并压到体力值」（弃牌堆长度 5）通过
- [x] 8.2 **`Room.drawCards` 改走通道**（不传来源，由位置映射推断为牌堆）。验证：**`tests/smoke.test.ts` 全部 11 条通过**，尤其「同一 seed 的两局必须逐条一致」「两轮之后每人摸到 4 张」——这是本 change 回归风险最高的一步，若变红说明实现错了，**不许改断言**
- [x] 8.3 确认 `gamerule.ts` 的两个调用点（摸牌阶段、弃牌阶段）未改且行为一致。验证：`pnpm lint && pnpm test && pnpm build` 全绿

## 9. 改动契约的集成测试

- [x] 9.1 技能在 `BeforeCardsMove` 里用 `spliceCard` 摘掉一张牌 → 该牌留在原处，其余正常移动。验证：集成测试断言终态容器
- [x] 9.2 技能在 `BeforeCardsMove` 里改 `toPlace` → 实体落到改后区域，且 `CardsMoveOneTime` 反映的是新落点。验证：集成测试断言事件负载与终态
- [x] 9.3 两个技能依次改写同一次移动 → 两次改写都生效。验证：集成测试
- [x] 9.4 技能在 `BeforeCardsMove` 里自行发起一次移动（按 `cardIds` 自过滤）→ 不死循环、终态正确。验证：集成测试带超时，断言嵌套移动完成后外层仍正常收尾
- [x] 9.5 一致性心跳：每次移动后扫一遍所有容器与位置映射比对。验证：集成测试在若干次移动后断言「有容器区域的牌其容器与映射一致」「无容器区域的牌不在任何容器里」

## 10. 收口验证

- [x] 10.1 全量闸门：`pnpm lint && pnpm test && pnpm build` 全绿，测试总数与 `tasks.md` 声称的一致
- [x] 10.2 固定种子自对弈冒烟（`tests/smoke.test.ts`）通过——抓异步死锁最有效的手段，本 change 动了摸牌与弃牌两条主干
- [x] 10.3 `pnpm dev` 起服务，`http://localhost:5173/` 看 M0 演示仍能跑完整回合，行为与改动前无差异
- [x] 10.4 核对 `proposal.md` 的偏离清单（已从 7 项扩到 11 项）：实施过程中若新增或修改了偏离，同步更新 `proposal.md` 与 `design.md`

## Workflow follow-up

- 按 `/gg-apply` 跑独立 agent 对抗式审查，默认 3 轮修复循环（编码 agent 与审查 agent 分离）。
- 审查后若发现 `WrappedCard` 层仍无处咬合（除了复位那条测试路径），评估把它拆成独立 change。
- 实施完成后更新 `CLAUDE.md`：若「引擎硬约束」「目录约定」或「命名约定」有新增内容（例如新事件名、`Place` / `MoveReason` 的取名口径）。
- 按 `/gg-plan` 第 9 步写 `docs/decisions/` 决策存档：记录三项范围决定（完整虚拟牌体系、连摸牌一起换、常量抄全集）与被否掉的替代方案，供后来者回答「为什么不做小一点」。
- 全部通过后 `/opsx:archive` 归档本 change，产出 `engine/card-moves` 主 spec。

## 实施记录（与计划的差异）

计划之外的改动，全部记在这里：

1. **新增牌对象注册表 `Room.getCard(id)`**（`createCard` / `createVirtualCard` 登记）。计划里没有它，但执行器需要：摸牌路径上 `drawOne` 已经把牌从牌堆取走，那一刻它不在任何容器里，只有按 id 的注册表能找回来。参照仓库有对应物（引擎级的 `Sanguosha->getCard`），我们缺。**因此执行器拿到的是 `Card` 对象而不是靠扫容器。**
2. **`WrappedCard` 去掉 `modified` 标志**。字段是公开可变的，任何直接赋值都不会置位，标志一旦漏置就会静默跳过复位（第一条测试就撞上了）。改成「有牌面记录就复位」——没改过的牌复位本就是空操作。
3. **嵌套移动的自过滤要两道**。计划只写了「按 `cardIds` 自过滤」，实测**挡不住递归**：嵌套移动自己的事件里同样含那张牌。第二道是用移动原因（`reason.skillName`）认出自己发起的移动并跳过。契约已写进 `event.ts` 的注释。
4. **拆分键是 8 项不是 9 项**：去掉了 `open`（可见性，单机恒为同一个值、对分组零区分度）。`design.md` D8 已同步。
5. **不提供 `addSubcard` / `addSubcards`**：`Card` 是不可变记录，子牌集合在构造时定下；就地追加会让 `suit`/`number` 的聚合结果与子牌集合脱节。登记约束由 `collectSubcards` 承担，唯一构造入口是 `Room.createVirtualCard`。
6. **`separateMoves` 去掉了 `room` 参数**：实现下来它用不到位置记录。
7. **`createVirtualCard` 的花色点数按传入的牌对象聚合**（不是展开后的实体 id）：嵌套虚拟牌在 M1a 没有构造者，按传入对象算对实体牌输入完全正确。

**回归结论**：既有 41 个测试（phase01 结束时）**一条断言都没有改**就全部通过（唯一动过的是 4 处牌堆装配**调用点**：`room.deck = …` → `room.setDrawPile(…)`，断言本身未动）；本 change 新增 95 个，总数 136。两处因实现改进而过时的断言（都是实施过程中自己加的、且当时就标注为「临时中间态」）已更新，理由写在测试里。

**未做**：`Notification.CardsMoved`（不加）、`FetchDrawPileCard`（不登记）、`ignoreChanges` 参数、`PlaceJudge`/`PlaceSpecial` 的落点分支。

## 审查记录（6.2 对应项）

三个独立只读 agent，正交三维度：正确性对参照仓库逐条核 / 异步与确定性与回归 / 范围与文档一致性。清单存于 `review/round1-{correctness,reliability,scope}.md` 与 `review/round2.md`。

**第 1 轮：21 处（去重后 6 条真 bug，全在核心通道里）**

| # | 问题 | 修法 |
|---|---|---|
| 1 | `breakDownCardMoves` 的分组表建在 `for (move)` 外层 → **跨 move 分组**，后一条请求的目标被静默丢弃 | 挪进循环（照 `room.cpp:4107-4125`）；补「同源不同目标」用例 |
| 2 | `mergeMoves` 的 `isLastHandcard` 只取第一条 | 改为取或（`room.cpp:3916`） |
| 3 | `separateMoves` 的拆分键用了逐卡重算值、手牌名册每组重置 | 重写：键用声明值；名册每玩家一份快照、跨组共享（`room.cpp:3948-3981`） |
| 4 | 来源区域「调用方优先」，与参照的**无条件映射覆盖**（`room.cpp:3843`）相反 → 传错来源会摘错容器 | 改为记录优先；`Place.Unknown` 由抛错改空操作 |
| 5 | `Room.discardCards` 单段直落弃牌堆，与 spec「弃置 SHALL 分两段」矛盾 | 改为逐张走 `throwCard`（`throwCard` 加可选 `fromPlace`） |
| 6 | `addToPile` 的牌堆底用了 `unshift`（顶） | 改 `push` |

测试侧：修 1 处空断言（改了两个技能却没断言结果）、一致性心跳由单向改**双向**（变异测试证明原来抓不到自己声称守的漂移）、删 2 处凑数断言、补 10 条（含牌身份层面的确定性核验——原 smoke 只比通知条数、不比牌 id）。文档侧：偏离清单 7 → 11 项。

**第 2 轮：14 处（高 1、中 2、低 11）。第 1 轮全部落实，但重写 `separateMoves` 引入了 1 处高危回归**

| # | 问题 | 修法 |
|---|---|---|
| 1 | **重写引入的回归**：`from === undefined` 时名册为空数组 → 摸牌与弃置第二段被误判为「最后一张手牌」（参照对无来源直接跳过） | 无来源的组保持 false |
| 2 | 名册被前一组扣空后本组仍置 true（参照有 `if (!move_ids.isEmpty())` 门槛） | 补门槛；补「手牌名册跨组共享」用例 |
| 3 | `throwCard` 第二段没传 `who` → 事件里来源玩家丢失（参照保留） | 传 `from: who` |
| 4 | `Player.equip` 补位置记录的改法有问题：`room` 未回填时 `TypeError`，且与 `addCard` 口径不一致 | 撤销该改写，改为在三个容器原语上写清「只动容器、位置记录归通道」的契约 |
| 5-9 | 测试见证力：反向核对恒不触发 / 自指断言 / 用例名与内容不符 | 逐处修 |

新增 3 条 `isLastHandcard` 边界用例（摸牌、弃置两段、混合来源）——**第 1 轮的高危回归原本无测试覆盖**。

**修复期间发现的额外事实**：`throwCard` 第二段现在会保留 `who`，因此它的完成事件里 `from` 不再是 undefined（与参照 `room.cpp:3769-3773` 一致）。

**第 3 轮（收口轮，达 3 轮上限）：3 处，全部低、全部是文档一致性。核心代码零新问题。**

1. `tasks.md` 开头的「偏离清单（7 项）」与同文件 10.4 的 11 项打架 → 统一为 11。
2. `tasks.md` 8.2 写「smoke 全部 8 条通过」，实际 11 条 → 改。
3. `proposal.md` 偏离清单缺「弃置多张时逐张走两段」一条（参照用一张 `DummyCard` 聚合成一次 `throwCard`，`room.cpp:5018-5025`）→ 补为第 12 项。

第 3 轮同时确认了第 2 轮那三处 `isLastHandcard` 修复与 `room.cpp:3927-3990` **逐字等价**（含「名册非空且扣完恰好为空 → true」这一情形），并确认 `throwCard` 第二段传 `who` 不会让来源区域推断出错（来源区域一律以位置记录为准，`from` 不进该推断）。

**三轮汇总：38 处发现**（1 轮 21 / 2 轮 14 / 3 轮 3），其中真 bug 6 条、我自己的修复引入的回归 1 条、测试见证力 6 条、文档一致性 8 条。**没有一处是功能缺失或过度设计。** 最有价值的两条（跨 move 分组、`isLastHandcard` 语义）都是对着 C++ 逐行比才发现的，只跑测试看不出来。
