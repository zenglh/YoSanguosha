# Round 1 — 范围一致性审查（phase03-add-distance-and-range）

独立审查 agent，只读。基线：仓库无 commit，全部 untracked，「diff」= 列出的新增/改动文件当前内容。
外部事实核对源：`D:\GitRepository\QSanguosha`（standard.cpp / standard-equips.cpp / strategic-advantage.cpp / engine.cpp / player.cpp / card.cpp）。

结论：**发现 14 处**（0 阻断）。实现与 spec 的行为契约一致，测试 183 全绿；问题集中在**文档与代码不一致**（3 处）与**死代码/未记录偏离**（若干）。

---

## 发现清单

### 文档 ↔ 代码不一致

1. `openspec/changes/phase03-add-distance-and-range/proposal.md:39-43`: 中: 「改动既有文件」清单只列 player.ts / types.ts / event.ts / index.ts，漏了 `src/engine/room.ts`——本 change 在 room.ts 新增了 `allSkills` / `correctDistance` / `correctAttackRange` / `correctSlashLimit` / `isProhibited` 共 5 个成员（`src/engine/room.ts:155-209`），是实质改动面。修复：Impact 补 `src/engine/room.ts`（并说明新增了同步修正聚合入口 + 桩）。

2. `openspec/changes/phase03-add-distance-and-range/design.md:69-71`: 中: D8 正文写「为本 change 只登记一个键（`slash`），相变键（雷杀/火杀）在 M1.5 加入时扩表」，与代码矛盾——`src/engine/player.ts:288` 的 `SLASH_KEYS` 已登记三个键（`slash`/`thunder_slash`/`fire_slash`）。实施记录 #3 与 proposal 偏离 6 已改成三个键，但 design D8 未同步（tasks.md:42 的 6.3 明确要求「实施中若有改动同步更新」）。修复：更新 D8 为三键口径。

3. `openspec/changes/phase03-add-distance-and-range/proposal.md:53`: 中: 偏离 #2 写「`isFixedDistance` 用玩家 id 作键（参照用 `const Player*` 指针）」，与代码矛盾——`src/engine/player.ts:280` 是 `Map<Player, number>`，以 **Player 对象**为键，与参照仓库的指针键**同义**，并非「id」。这条偏离作为陈述不成立。修复：删掉该条，或改为「沿用对象引用作键（等价参照的指针语义），非刻意偏离」。

4. `openspec/changes/phase03-add-distance-and-range/tasks.md:42`: 低: 6.3 说「核对 proposal.md 的 **3 项**偏离清单」，proposal.md 实际有 **6 项**（第 50-57 行）。修复：改数字。

5. `openspec/changes/phase03-add-distance-and-range/proposal.md:34-37`: 低: 「新增文件」清单列了 `tests/distance.test.ts`、`tests/history.test.ts`，漏了 `tests/equipment.test.ts`（tasks.md 1.1 明确要求新增该文件，实测存在且 9 条用例）。修复：补。

### 死代码 / 无消费者

6. `src/engine/player.ts:32` + `src/engine/room.ts:522`: 中: `slashUsed` 字段现在**只写不读**（全仓 grep 仅此两处：声明与 `runTurn` 里的 `= 0`，无任何读取点）。本 change 用 `history` / `slashCount()` 取代了它。修复：删除 `slashUsed` 及 `room.ts:522` 的 `player.slashUsed = 0`；若刻意为 phase07 留位，则补一行注释说明归属。

7. `src/engine/player.ts:180,185`: 低: `aliveCount()` / `nextAlive()` 是 **public**，但全仓只有 player.ts 内部（`clockwiseStepsTo` / `distanceTo`）调用，无外部消费者，测试也不直接调。修复：可降为 private（参照仓库二者是跨模块 public，本项目当前无此需要）。

8. `src/engine/equipment.ts:25` + `src/engine/index.ts:24-25`: 低: `EQUIP_TABLE` 裸导出、`EquipEntry` 类型导出当前只有测试消费者；`equipOf` 亦无 src 运行时消费者（只有 `weaponRangeOf` 被 `player.ts:217` 用到）。spec 要求「按 objectName 查槽位」，故 accessor 的存在合理，但 `EQUIP_TABLE` 的导出属测试便利。修复方向：可保留（phase14 装备安装会用到），或不出裸表、测试改走 `equipOf` 遍历。

9. `src/engine/player.ts:241`: 低: `addHistory(name, times = 1)` 的 `times` 参数**无 spec 需求**（card-usage-history 的四条 Requirement 无「一次记多张」场景），仅测试与参照 `addHistory(name, times)` 对齐使用。修复：可保留（对齐参照），或收成单参。

### 未覆盖的 spec 场景 / 测试缺口

10. `openspec/changes/phase03-add-distance-and-range/specs/engine/distance/spec.md:152-155`（Requirement 能否使用【杀】/ Scenario 被禁止指定）: 低: 无测试覆盖。`Room.isProhibited` 是恒返回 false 的桩（`src/engine/room.ts:207`），无法构造「被禁止」情形；`tests/distance.test.ts:317` 只断言桩本身返回 false，**未覆盖 `canSlash` 走这条分支**（`player.ts:275`）。修复：本 change 内注明该 Scenario 由 phase04/05 补测；或在 design/tasks 记一条「本 change 不可验证」。

11. `openspec/changes/phase03-add-distance-and-range/specs/engine/distance/spec.md:88-92`（Scenario 武器范围低于 1 时仍取 1）: 低: Scenario 名与 WHEN 自相矛盾——名说「低于 1」，WHEN 说「攻击范围为 1 的武器」。实现 `Math.max(1, weaponRange)` 的「低于 1」分支（range=0）无覆盖：equips.json 无 range<1 的武器，测试（`tests/distance.test.ts:176-180`）用 Crossbow=1，等价于恒等。修复：改 Scenario 名，或补一个 range=0 用例。

12. `openspec/changes/phase03-add-distance-and-range/specs/engine/distance/spec.md:75-78`（Scenario 同步取值）: 低: 无专门用例；仅靠类型（钩子与 `distanceTo` 返回 `number` 非 `Promise`）隐含保证。风险低，可接受。

13. `openspec/changes/phase03-add-distance-and-range/specs/engine/distance/spec.md:13-16`（Scenario 两方向取短，3 人首尾）: 低: 无专门断言；同性质由 2/5/8 人用例（`tests/distance.test.ts:34-46`）覆盖。修复：可补一条 3 人 0↔2 断言。

### 未记录的偏离（代码与参照不一致、文档未提）

14. `src/engine/player.ts:224-227`: 低: `inMyAttackRange` 多一条 `!target.alive` 早退。参照 `player.cpp:253-257` 对已死目标因 `distanceTo==0 ≤ range` 会返回**真**（只对 removed 返回假）。本项目行为符合自己的 spec（「SHALL 排除已死亡的目标」），但这是对参照的行为偏离，proposal 的偏离清单未记录。修复：偏离清单补一条。

### 信息级（非缺陷）

15. `src/engine/types.ts:53-61`: 信息: `EquipSlot` 取值用 camelCase（`offensiveHorse` / `defensiveHorse`），参照仓库对应 subtype 是 snake_case（`offensive_horse` / `defensive_horse`，`standard.cpp:470-480`）。CLAUDE.md「沿用参照仓库 key」针对卡牌/技能/武将，槽位是新概念、不违规；proposal 偏离 4 已记「取值改成描述性字符串」，但未点出与参照 subtype 大小写不一致。可不处理。

16. `src/data/equips.json`: 信息: 落点合规——`src/data/*.json`（CLAUDE.md 目录约定的 glob）已覆盖，tasks.md 实施记录「无需改 CLAUDE.md」的结论**成立**。若要更显式，可在「命名约定」的数据文件枚举里补一句，非必需。

---

## 指定项核验（任务书点名）

- **D3「槽位决定方向，不引入数值字段」**：成立。`src/data/equips.json` 17 条只有 `objectName`/`slot`/`range?`，**无 `correct` 字段**；方向由 `slot` 唯一推出。参照 `standard.cpp:478-487` 的 `Horse::location()` 确由 `correct` 符号决定槽位，D3 的理由描述正确。
- **D7 桩**：一致。`isProhibited` 返回 `false`（未禁止），注释写明「桩/真实现属 phase04/05」；`canSlash` 的调用点 `player.ts:275` 与之吻合。
- **D8 键用 objectName**：代码用字符串键，`SLASH_KEYS` 取 objectName 形态。基本成立，但 D8 正文的「只登记一个键」与代码矛盾（见发现 2）。
- **「该记而没记」三例**：`addHistory` 阶段门槛位置（proposal 偏离 5 + 实施记录 5）、`SLASH_KEYS` 三键（偏离 6 + 实施记录 3）、`EquipSlot` 取值改名（偏离 4 + 实施记录 1）——**三例都已记录**。真正漏记的是发现 14（`inMyAttackRange` 的 alive 早退）与发现 3（偏离 2 表述错误）。
- **`isProhibited` 三参数**：非过度设计。D7 明确留桩，三参数由 `canSlash` 调用点传入，仅为对齐 phase04/05 签名。
- **`attackRange` 的 `includeWeapon` 默认值**：非过度设计。tasks 3.1 明确要求该参数，`tests/distance.test.ts:226-230` 有消费者。
- **`EQUIP_TABLE` 导出**：见发现 8。

---

## 外部事实核对（全部通过）

- 9 把武器范围与参照构造参数逐条一致：Crossbow 1 / DoubleSword 2 / QinggangSword 2 / IceSword 2 / Spear 3 / Axe 3 / Blade 3 / Halberd 4 / KylinBow 5。
- 坐骑槽位方向：`DefensiveHorse` 默认 `correct=+1`、`OffensiveHorse` 默认 `-1`（`standard.h:186/194`），与 D5/偏离 4 一致；`equips.json` 的防御槽 = 绝影/的卢/爪黄飞电、进攻槽 = 赤兔/大宛/紫骍，与 108 牌表一致。
- `SLASH_KEYS` 三键与参照 `card.cpp:217` 的 basic 列表（`slash`/`thunder_slash`/`fire_slash`）一致。
- `distanceTo` 逐档顺序与参照 `player.cpp:277-299` 一致（去掉 removed 哨兵）；`attackRange` 与 `player.cpp:228-252` 一致（去掉 InfinityAttackRange/removed）。
- 「死亡不占步数」手推：4 人局 seat1 死，存活 {0,2,3}。新实现 `clockwiseStepsTo(0→2)=1`，`aliveCount=3`，`min(1, 3-1)=1`。旧实现（`players.length=4` + `Math.abs(seat差)` 取短）`min(2, 4-2)=2`。**实施记录的说法正确**，该用例在旧实现下必为 2、新实现下为 1，确能抓该 bug。注：旧实现代码无 git 可查，仅能核对「按 proposal 所描述的旧实现」推导。
- 测试数 183：`distance` 27 + `equipment` 9 + `history` 11 = 47 新增；其余 7 个文件合计 136 = 声称的 phase02 基线。三个新增文件之外**无任何旧测试文件**引用新 API（grep 确认），与「旧断言未改」的说法相容。`npx vitest run` 实测 183 passed。
