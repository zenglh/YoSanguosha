# Design

## Context

（动机见 `proposal.md`。）落点都是现成的：

- `Event.GameOverJudge` 从 phase10 起就在 `killPlayer` 里发（`dying.ts`），**零订阅**；`Event.BuryVictim` 同样已发。胜负与奖惩就是这两个事件的第一批订阅者。
- `Room.rules` 的常驻注册形状 phase14 已经用过（装备技能），`Room.trigger` 与 `Room.allSkills()` 都遍历它。
- `Room.finished` 的读点有四处（`runRounds` / `start` / `playPhases`），写点零处。
- `Player.hp` 是只读 getter、`setHp` 是唯一写入口；`maxHp` 是公开字段，读点全是实时读。

**规则来源**：**官方身份局规则**（分配表、胜负条件、奖惩）。`CLAUDE.md` 已注明参照仓库的 `getWinner` / `rewardAndPunish` 是**国战语义**、不可当来源——只有**调用位置**（`GameOverJudge`、`BuryVictim`）可参照。biligame wiki 上也没有身份局规则页（`docs/reference/wiki/modes/身份局规则-未找到.md` 记录了检索过程），所以这一批的规则是**照官方规则自写**，没有可引用的仓库内来源。

## Goals / Non-Goals

**Goals:**

- 身份、体力加成、胜负、奖惩四件事各自可单独验收。
- 让「没身份的对局」完全不受影响——引擎现有的自对弈测试都是无身份的。

**Non-Goals:**

- 选将（phase16）与主公技（phase17）。
- 任何界面：胜负判完**不发**表现层通知（`Notify.GameOver` 留着不发，与 `Notify.CardUsed` 一起归 phase20 的收口）。
- 身份分配的**触发时机**（谁在什么时候调 `assignRoles`）——那是房间组装（phase20）的事；本 change 只提供规则。

## Decisions

### D1：胜负判定按「固定顺序」写，不写成无序的条件集合

官方规则是「主公死亡时判」：内奸是唯一存活者则内奸胜，否则反贼胜。而「反贼与内奸全灭 → 主公方胜」是另一条**互斥**的路径。

**决定**：写成一个有顺序的判定链（见 spec），并在实现与测试里都点明**顺序是规则的一部分**——把「主公阵亡 → 反贼胜」放在「内奸是唯一存活者」之前，会让内奸永远赢不了。测试里有一条**对照用例**专门钉这个（同样都是「主公阵亡」，只差存活者构成，结论相反）。

### D2：判定挂在 `GameOverJudge` 上，不挂在 `Death` 上

`Death` 是**逐存活者各发一次**的（phase10 的实现如此），挂在那里会判 N 次。`GameOverJudge` 是死者身上一次、且在 `alive = false` **之后**（`killPlayer` 第一行就置假）→ 判据「除死者以外的存活者」读得到正确状态。

### D3：奖惩挂在 `BuryVictim` 上

同 phase10 定的调用位置（参照 `gamerule.cpp` 的 `BuryVictim` handler 里做 `rewardAndPunish`）。负载是 `DeathStruct`，`killer` 在里面（由伤害的来源填，无来源的伤害没有它）。

两条守卫（照参照的 `killer->isDead()` 早退）：**无来源**与**击杀者已阵亡**都不奖惩。后者在 M1 难构造，但它是参照明写的语义，且测试可以用「同一次伤害里两人都死」这类局面造出来。

### D4：房间级规则常驻注册，靠「有没有身份」早退

两条规则在 `Room` 构造时就进 `rules`（同 phase14 的装备技能）。**没有身份时它们必须直接返回**——否则现有的自对弈测试里「玩家死光」会被判成「游戏结束」，`Room.start` 的收敛路径就变了。

判据取「**场上没有任何角色有身份**」：这比「当前玩家没身份」稳（混编局面下不会半途失灵），也比「人数在 4–8 之内」明确。

### D5：游戏结束要刹车，两处

`phase.ts` 只在**阶段之间**查 `finished`，而出牌阶段的循环条件是「人还活着」——**它不看 `finished`**。

**决定**：判定链自带一条「已经结束就不再判」（防止后续死亡覆盖胜负结果），并给 `play-phase.ts` 的循环条件加 `!room.finished`。两处缺一不可：前者防重复判定，后者防「判完了还在问牌」。

### D6：体力加成的时机与写入通道

`applyLordBonus` **不**放在 `assignRoles` 里——那时还不知道武将的体力上限（phase16 才选将）。它由**选将落地之后**调用。

写入：`maxHp += 1` 与 `setHp(hp + 1)`。`hp` 是只读 getter，`setHp` 是唯一写入口；`maxHp` 是公开字段、读点全是实时读，运行期改它安全。

## Risks / Trade-offs

- **[常驻规则打破了「没身份」的既有假设]** → `tests/dying.test.ts` 与 `tests/smoke.test.ts` 的场景都没有身份。**要把「无身份时规则早退」钉成专门的回归用例**，而不是指望既有用例顺带覆盖。
- **[确定性]** → `assignRoles` 会**消费房间随机源**（洗身份）。这会改变同种子下后续的随机序列——所有硬编码了洗牌结果的用例都要重扫。缓解：分配只在**开局一次性**消费，不掺进回合内的随机流（自对弈测试不调 `assignRoles`，所以不受影响）。
- **[`GameOver` 负载变更]** → 现在**连发射点都没有**，改它不破任何东西；但改了之后仍然没人消费（`Notify.GameOver` 同样无人发）——这是**有意的**：胜负的播报归 phase20。
- **[奖惩里的「弃光手牌与装备」]** → 走 `room.discardCards(主公, 主公.discardableCards())`（`discardableCards` 就是「手牌 + 装备」）✓ 与参照的 `throwAllHandCardsAndEquips` 对齐，也走既有的移动通道（事件可见、位置记录一致）。

## Open Questions

- **身份的可见性**：单机局里所有人的身份对玩家都是公开的（没有隐藏信息面）。这不是本 change 的问题（UI 在 phase19），但 spec 里不写「身份保密」这类要求，免得被当成漏做。
