# Round 1 — 可靠性审查（边界 / 回归 / 耦合）

审查对象：`phase03-add-distance-and-range`。
手段：读码 + `pnpm lint` / `pnpm test` / `pnpm build` + 桌面一次性探针（`D:/Desktop/p03-probe/`，未入仓）+ 4 组变异测试（全部还原，md5 核对通过）。

结论：**发现 8 处**（1 中 7 低），其中 2 处是测试强度问题（有实证），无高严重级缺陷。距离的边界与终止性经实测无死循环、无抛错。

---

## 发现清单

### 测试强度（有实证）

`tests/distance.test.ts:60`: 中: 「死亡角色不占步数」这条回归用例不紧致——它抓不住它所针对的那一类 bug 的变体。把 `src/engine/player.ts:167` 的 `this.aliveCount() - right` 改成 `this.room.players.length - right`（左侧计数重新把死者算进去，即 M0 bug 的一半）后，**全套 183 条测试仍然全绿**（本轮实测：`pnpm test` → 10 files / 183 passed）。原因是该用例里 `right` 只走了 1 步、`min(1, 4-1)` 与 `min(1, 3-1)` 同值。. 修复方向：补一条「逆时针那一侧更短」的局面，让左右两侧计数不同——8 人局、5/6/7 号已死、取 0 到 4 号，正确值为 1，上述变异下为 4（本轮探针已验证该局面能抓到，见下「关键输出」）。

`tests/distance.test.ts:99`: 中: 「绕过技能修正与下限钳制」用例名与内容不符——注入的 `horseSkill` 在该方向上贡献恒为 0（它的判据是 `to === owner`，而这里 `owner` 是距离计算的**起点**，`to` 是 target），所以既不验证「绕过技能修正」，也完全没碰「下限钳制」。实测：该技能存在与移除，`owner.distanceTo(target)` 都是 4（反向 `target.distanceTo(owner)` 才是 4+3=7）。断言 `toBe(1)` 实际只复述了上一条用例「固定距离优先」。. 修复方向：要证「绕过技能修正」需让修正真的生效（把技能挂在 `to` 侧，或直接断言带修正时的基准距离不是 1）；要证「绕过下限钳制」需 `setFixedDistance(target, 0)`（或负值）并断言返回 0 而非 1。

`tests/distance.test.ts:79`: 低: `players[0]!.distanceTo(target);` 是孤立的无断言调用（写用例时留下的残句），删掉不影响该用例的语义。. 修复方向：删除该行。

`tests/history.test.ts:110`: 低: 「与单键查询区分」与上一条「多个【杀】类键求和」设置完全相同（`addHistory('slash')` + `history.set('thunder_slash', 1)`），断言是本条的严格子集。两条里有一条是冗余的。. 修复方向：合并为一条，或让「与单键查询区分」用不同局面（如三键各计不同值）。

`tests/history.test.ts:27`: 低: 「同牌型的不同花色点数记为同一个键」用例名提到了花色点数，但正文只调用了两次 `addHistory('jink')`，没有任何牌对象或花色参与，同名键必然只有一条——该断言在当前 API 形状下恒真。. 修复方向：要么改名成「同名键累加不产生新键」，要么等有了 `Card` 参与计数的调用方后再测真正的花色无关性。

### 实现与耦合

`src/engine/player.ts:32`（连同 `src/engine/room.ts:522`）: 低: `slashUsed` 成为**只写不读的死状态**——`slashCount()` 走的是 `history`，全仓再无读者，但 `runTurn` 仍在每回合清它。结果是同一件事（本回合【杀】数）有两个计数载体，其中一个恒为 0。违反 CLAUDE.md 的「不留将来可能用的死代码」。. 修复方向：删字段与那行清零。

`src/engine/player.ts:188` / `:196`: 低: `this` 不在 `room.players` 里时 `indexOf` 返回 -1，`nextAlive` 静默改从 `players[0]` 起算，`clockwiseStepsTo` 走满上界后返回 `aliveCount()`，于是「步数」变成全体存活数、`aliveCount() - right` 落到 0，最终被钳成 1——**不抛错、不死循环（已实测 B/C/D/J 四个局面），但结果是静默错误的 1**。目前没有任何调用方能构造该局面（玩家一旦 `addPlayer` 就永不移除）。. 修复方向：不必现在处理；若要防御，在 `clockwiseStepsTo` 里加一句守卫（`from < 0` 时抛错或注释说明），成本一行。**不要**为此引入「玩家离开」的机制——本项目没有这个概念。

`eslint.config.js:51`: 低: 引擎边界规则存在一个缺口——`no-restricted-imports` 只拦静态 import，**动态 `import('../web/ui')` 不被拦**（实测 `eslint --stdin --stdin-filename src/engine/__probe.ts` 对动态 import 零报错，对静态 import 正确报错）。这是既有配置的性质、非本 change 引入，但它削弱了 CLAUDE.md 硬约束 1 的强制力。. 修复方向：加一条 `no-restricted-syntax`，选择子覆盖 `ImportExpression[source.value=/\\/web(\\/|$)/]`；或接受该缺口并在配置里注明（当前无人使用动态 import）。

### 已核查、判定为非问题

- `src/engine/player.ts:167` 之前的 `clockwiseStepsTo`（`player.ts:196-203`）：终止性靠 `players.length` 上界足够——环上的存活者不超过 `players.length`，活目标必在 `k-1` 步内命中；`this` 不在表内的情况被上界兜住（不死循环，见上一条）。`aliveCount() - right` 在正常局面下最小为 1（活目标与活起点不同人时 `right ≤ aliveCount-1`），不会为 0 或负。
- `setFixedDistance` 的 `Map<Player, number>`（`player.ts:280`）：本项目玩家只增不删（`Room` 无移除入口），键的生命周期与 Room 等同，**不构成泄漏**；若将来引入「玩家离开」就需一并清理。
- `Room.allSkills()` 每次新建数组（`room.ts:155`）：8 人局 × 每人 3 技能，`distanceTo` 10 万次 = 98ms，`inMyAttackRange`（含一次距离 + 两次范围聚合，共 3 次分配）10 万次 = 292ms。UI 高亮 8 个目标的量级是几十微秒。**不是性能问题**，不值得为此加缓存或用索引循环。
- `addHistory` 的出牌阶段门槛（`player.ts:242`）：全仓无任何非测试调用方（grep 确认），**对既有行为零影响**；`playPhases` 在 PhaseStart/Proceeding/End 全程把 `player.phase` 置为 `change.to`，所以出牌阶段内的调用必然命中 `Play`。与参照仓库的差异（那边门槛在 `Room::useCard` 调用点，`src/server/room.cpp:3157` 的 `card_use.from->getPhase() == Player::Play && add_history`）**不影响 M1a**：重铸同样发生在出牌阶段，不会被这道门槛挡住；真正会被挡住的是「出牌阶段之外想计数」的将来需求，而参照仓库同样只在出牌阶段计数。作为耦合代价，本 change 少提供了「调用点自选是否计数」的自由度——`Room::useCard` 里还有一段 `slash_not_record`（装备诸葛连弩时不记【杀】历史）在调用点上做，phase14 接诸葛连弩时要么把该判断挪进门槛、要么给 `addHistory` 开个旁路。**建议在 phase14 的 change 里显式记一笔**，本 change 不动。
- `EquipSlot` 取值改动（`types.ts:53-60`）：全仓 grep 无任何地方按 `'+1'` / `'-1'` 比较、序列化或断言（仅注释与历史文档提及）；两个旧值零调用者，`equipment.test.ts:72-80` 已把新取值钉死。无持久化、无日志依赖。
- 既有 136 条测试：`git` 无任何 commit（全仓文件均 untracked），**无法用 diff 证明「一条断言未改」**。旁证：10 个测试文件的 mtime 中，除本 change 新增的 3 个（`distance`/`equipment`/`history`）外全部早于 16:38，且按文件计数 61+18+13+8+11+9+16 = 136，与 `tasks.md` 的自述一致；现有测试里唯一触及本次改写面的是 `EquipSlot.Weapon`（取值未变）。
- 引擎边界：`pnpm lint` 通过，且用 `--stdin` 注入 `Math.random` / `document` / `navigator` / `from '../web/ui'` 均正确报错（规则确实生效，不是空跑）。

---

## 实际跑过的命令与关键输出

```
pnpm lint                  -> exit 0（无输出）
pnpm test                  -> Test Files 10 passed / Tests 183 passed
pnpm build                 -> tsc --noEmit && vite build，built in 260ms
pnpm test --reporter=json  -> card-moves 61 / card 18 / deck 13 / distance 27 / equipment 9 /
                              history 11 / rng 8 / smoke 11 / trigger 9 / wrapped-card 16 = 183
                              （ph03 新增 47 = 27+9+11，既有 136）
npx vitest run --root D:/Desktop/p03-probe   -> 15 passed（边界探针 11 + 紧致性 1 + 质量 3）
eslint --stdin --stdin-filename src/engine/__probe.ts
    Math.random()      -> error 引擎内禁止 Math.random
    document / navigator -> error 引擎必须能在不带 DOM 的环境里运行
    import '../web/ui' -> error 引擎不得依赖 web 层
    import('../web/ui') -> 无报错（缺口，见发现）
```

边界探针原始输出（要点）：

```
A 除自己外全死: nextAlive 返回自己；distanceTo(死者)=0；无挂死
B players 清空(indexOf=-1): nextAlive=self，distanceTo=1，不抛不挂
C this 不在 players、目标存活: aliveCount=3，distanceTo=1
D aliveCount()-right=0 的退化: distanceTo=1
H 4 人局 1 号死，0->2: 新实现=1，旧公式(seatDiff 与 players.length)=2
I 未加入 Room 的 Player 自到自: 走短路，不抛
  未加入 Room 的 Player 跨玩家: THREW Cannot read properties of undefined (reading 'players')
J this 不在 players、他人全死: nextAlive=self，aliveCount=0，不挂死
性能: distanceTo x100k = 98.3ms; inMyAttackRange x100k = 291.6ms
「绕过技能修正」用例: owner->target 带技能 4 / 不带技能 4；反向 target->owner 带技能 7
```

变异测试（每次改后即还原，`md5sum src/engine/player.ts` = `7aba3717baaf0a1feb618fa8a65613e0`、`src/engine/room.ts` = `ee0da92fb939973c45a8ffc7df5bbe0e`，与动手前一致；CRLF 行尾亦已还原核对）：

| 变异 | 位置 | 结果 |
|---|---|---|
| M1 左侧计数用 `players.length` 取代 `aliveCount()` | `player.ts:167` | **183 条全过 → 未被抓住**（发现 1） |
| M2 删掉 `addHistory` 的阶段门槛 | `player.ts:242` | 被 `history.test.ts`「只在出牌阶段记录」抓住 |
| M4 删掉距离下限钳制 | `player.ts:170` | 被「下限钳到 1」抓住 |
| M6 把 `correctDistance(this, target)` 反成 `(target, this)` | `player.ts:168` | 被方向类 3 条用例抓住 |

紧致性探针（用于证伪 M1）：8 人局、5/6/7 号已死、取 0 到 4 号 →
在 M1 变异体上得 **4**（应为 1），在原始实现上得 **1**。即存在能抓住该缺陷的用例，而仓库现有用例抓不住。

---

## 不确定处

- 「136 条既有断言一条未改」只能旁证（无 git 基线），不能证明。若需要硬证据，得在动手前留 commit 或快照。
- `distanceCorrect` 的作用方向（`to` 侧表示「他人到我」）是本项目自定的约定，与参照仓库一致，但**约定本身只被 `distance.test.ts` 的测试技能与将来的坐骑技能消费**，M1a 没有任何生产实现者——方向写反的代价要到 phase14 才暴露。本 change 的用例已双向断言，够用。
- 发现 5/8 的严重级判断依赖「本项目永不移除玩家」与「无人写动态 import」两个前提；前提变了要重新评估。
