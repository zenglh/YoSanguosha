# 独立审查 · round 3（收口轮）

范围：`openspec/changes/phase03-add-distance-and-range`。只读；**本轮不做变异测试**，工作区与其它结论隔离。未写任何实验脚本。

结论：**第 2 轮 4 条声明修复全部落实。发现 4 处残留不一致（0 高 / 0 中 / 4 低），均为文档层，无产品代码缺陷。**

---

## A 节：第 2 轮 4 条声明修复 · 逐条核实

| # | 声明 | 核实 | 证据 |
|---|---|---|---|
| 1 | `design.md` D8 改到「三个键全部登记」 | ✅ | `design.md:71` 现为「**三个键现在全部登记**（`slash` / `thunder_slash` / `fire_slash`，`player.ts` 的 `SLASH_KEYS`）」；旧句「为本 change 只登记一个键」与「相变键」在全文件 grep = 0 命中；与 `player.ts:285` 的 `SLASH_KEYS`（三键）一致。**第三次报同一条，这次真改了。** |
| 2 | `proposal.md` 偏离编号重排 1–6 | ✅ | `proposal.md:53-58` 逐行为 1、2、3、4、5、6，连续无缺号 |
| 3 | `tasks.md` 6.3「7 项」→「6 项」 | ✅ | `tasks.md:42` 现为「偏离清单（6 项）」；与 `proposal.md` 实际 6 项一致 |
| 4 | 重复插入的风险块已去重 | ✅ | `grep -c "没有任何清除点" design.md` = **1**（此前重复一份） |

---

## B 节：全局一致性扫描（实测数字）

### 我实际数过的每一组数字

| 项 | 文档声明 | 实测值 | 判定 |
|---|---|---|---|
| `proposal.md` 偏离条数/编号 | 6 项、1–6 | 6 行（53–58），编号 1–6 连续 | ✅ |
| `design.md` D 编号 | D1–D8 | 32/40/47/53/57/61/65/69 = D1–D8 连续 | ✅ |
| 测试总数 | tasks 实施记录「183」 | **187**（vitest 实测，见 C 节） | ❌ 见发现 2 |
| `SLASH_KEYS` 键数 | 3 | `player.ts:285` = `['slash','thunder_slash','fire_slash']` = 3 | ✅ |
| `equips.json` 条目数 | 17 个牌型 | 17 | ✅ |
| `equips.json` 槽位分布 | 9 武器 / 2 防具 / 6 坐骑 | weapon 9、armor 2、defensiveHorse 3、offensiveHorse 3（带 `range` 的 9 条） | ✅ |
| `EquipSlot` 取值 | 4 个描述性值 | `weapon` / `armor` / `offensiveHorse` / `defensiveHorse` | ✅ |
| 装备表键 ↔ `cards.json` | 一致 | `cards.json` 19 张装备牌 → 17 个 `objectName`；**两向差集均为空** | ✅ |
| 既有测试基线 | 136（7 个旧文件） | card-moves 61 + card 18 + deck 13 + rng 8 + smoke 11 + trigger 9 + wrapped-card 16 = 136 | ✅ |
| 本轮新增 | — | distance 32 + history 10 + equipment 9 = 51 | — |

### D1–D8 与代码逐条核对

D1 四个同步钩子 → `event.ts:160-169` 四者齐（+`defineSkill` 同步收）；D2 `equips.json` `objectName → {slot, range?}` → 一致；D3 槽位决定方向、无 `correct` 数值字段 → `equips.json` 无该字段；D4 无 `removed`/`-1` 哨兵 → `distanceTo` 无该分支；D5 `EquipSlot` 改描述性取值 → `types.ts:53-60` 一致；D6 用 `history` 计数 + `slashLimitExtra`、无 `Residue` 家族 → `correctSlashLimit` 一致；D7 `isProhibited` 桩恒 false → `room.ts:207-209`；D8 三键 → 见 A#1。**逐条一致，无残留。**

### 残留不一致（4 处，全低）

- `openspec/changes/phase03-add-distance-and-range/design.md:80`: 低: 标题「**实施后补记的两条风险**：」下实际有 **4 条** bullet（82–85）。第 1 轮补记块（82–83）被插在原有的两条风险（84–85「装备表键漂移」「history 与 phase07 的耦合」）**之前**，标题位置与实际条目不符。附：82 与 85 语义重叠（都讲 history 由 phase07 清空）。修法：把 84–85 移到该标题之前，或把标题改成实际条数。

- `openspec/changes/phase03-add-distance-and-range/tasks.md:60`: 低: 实施记录写「本 change 新增 **47** 个，总数 **183**」。两数均已过时——第 1 轮审查净补 4 条后，当前新增 51、总数 **187**（实测）。审查记录一节记了补测，但总数未回填。修法：改为 51 / 187（或注明 183 是实施时快照）。

- `openspec/changes/phase03-add-distance-and-range/specs/engine/distance/spec.md:89-92`: 低: Scenario 名「武器范围低于 1 时仍取 1」与自身 WHEN「装备了一把攻击范围为 **1** 的武器」自相矛盾（round1-scope 发现 11，未修）。注：`Math.max(1, weaponRange)` 的 `weaponRange<1` 分支其实被 `distance.test.ts:226-230`（不在表里的武器 → `?? 0` → `max(1,0)=1`）覆盖，只是该 Scenario 名/正文未对齐。修法：改名为「武器范围不高于 1 时仍取 1」或把 WHEN 改为「低于 1」。

- `openspec/changes/phase03-add-distance-and-range/proposal.md:43`: 低: Impact 的 `event.ts` 行只列**三个**钩子（`distanceCorrect` / `attackRangeExtra` / `attackRangeFixed`），漏 `slashLimitExtra`；而同段 `room.ts` 行已列 `correctSlashLimit`、`design.md` D1 亦为四个，proposal 内部自相矛盾。实施记录 #2 记了这第四个钩子，但 Impact 未回填。修法：补上第四个钩子。

### 未记录偏离 / 文件清理

- **「该记而没记」的偏离**：未发现。`inMyAttackRange` 对已死目标返回假 → 偏离 #5 已记；`SLASH_KEYS` 三键 → 偏离 #6；`EquipSlot` 取值改名 → 偏离 #3；`addHistory` 阶段门槛 → 偏离 #4。齐。
- **`review/` 文件**：`1.md`、`round1-reliability.md`、`round1-scope.md`、`round2.md` 四份俱在，无重复、无该清理项。`round1-scope` 提到的「正确性那份被写成 `review/1.md`」与 `tasks.md:66` 的记载一致（`round1-correctness.md` 不存在，属已知命名偏差）。
- **`slashUsed` 残留**：`src/`、`tests/` 全仓 0 命中（仅存在于 review 历史档），第 1 轮删除已确认彻底。

---

## C 节：闸门结果

| 命令 | 结果 |
|---|---|
| `pnpm lint` | 通过（`eslint .`，无输出，exit 0） |
| `pnpm test` | **187 passed / 10 files**（3.17s） |
| `pnpm build` | 通过（`tsc --noEmit && vite build`，✓ built in 159ms） |
| `npx openspec validate phase03-add-distance-and-range --strict` | `Change 'phase03-add-distance-and-range' is valid` |

测试数明细：card-moves 61 / card 18 / deck 13 / distance 32 / equipment 9 / history 10 / rng 8 / smoke 11 / trigger 9 / wrapped-card 16 = 187。

---

## D 节：工作区隔离核验（防未还原的变异）

| 文件 | md5 | 第 2 轮记录 | 判定 |
|---|---|---|---|
| `src/engine/player.ts` | `979331e1abc1025d2139b82c78e30090` | `979331e1abc1025d2139b82c78e30090` | ✅ 一致 |
| `src/engine/room.ts` | `cb389025f92e3cb9fc301940b69a3114` | （第 2 轮未记录 room.ts md5） | 无基线可比，但全量测试通过 |

**防「被改坏的代码带着测试一起过」**：全量 187 条一次跑通，且窗口内 `git status` 无源码改动痕迹、无 `.vitest/` 残留。第 2 轮的变异点（`player.ts:164` 的 `aliveCount()`）文本已复原为 `this.aliveCount()`，无未还原改动。**工作区与结论隔离成立。**

---

## 备注

- 本轮**未做变异测试**（按要求隔离工作区），仅做静态核对 + 全量测试 + md5 比对。
- 4 处发现全为文档层、无一条触及产品代码；本轮**发现清零（产品代码）**。

## 结论

**本轮发现 4 处问题（0 高 / 0 中 / 4 低），均属文档一致性，无产品代码缺陷。** 第 2 轮 4 条声明修复全部落实。
