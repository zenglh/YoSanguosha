# 独立审查 · round 2（验证修复 + 找修复引入的新问题）

范围：`openspec/changes/phase03-add-distance-and-range`。只读；变异测试后已还原并核对 md5。

结论：**第 1 轮 8 条声明修复中 7 条落实、1 条未落实（D8）。修复本身引入 2 处编号/计数不一致。本轮共发现 3 处问题（0 高、1 中、2 低）。**

---

## 发现清单

- `openspec/changes/phase03-add-distance-and-range/design.md:71`: 中: 第 1 轮声明「`design.md` D8 同步『三个键』」**未落实**。D8 正文仍写「为本 change 只登记一个键（`slash`），相变键（雷杀/火杀）在 M1.5 军争篇加入时扩这张表」，与代码 `src/engine/player.ts:285` 的 `SLASH_KEYS`（三键）及其它文档（`proposal.md:58`、`tasks.md:54`）矛盾。这正是 round1-scope 发现 #2，本轮复现。. 修复方向：把 D8 该句改为三键口径（`slash`/`thunder_slash`/`fire_slash`，M1a 先登记、军争篇加牌即可）。

- `openspec/changes/phase03-add-distance-and-range/proposal.md:53-58`: 低: 删掉不成立的偏离 #2 后**未重排编号**，清单现为 1、3、4、5、6、7（缺 2）。. 修复方向：重排为 1-6。

- `openspec/changes/phase03-add-distance-and-range/tasks.md:42`: 低: 6.3 写「核对 `proposal.md` 的偏离清单（**7 项**）」，但删掉 #2 后 `proposal.md:53-58` 实为 **6 项**。. 修复方向：改为 6 项（与上一条一并修）。

---

## 第 1 轮 8 条声明修复 · 逐条核实

| # | 声明 | 核实 | 证据 |
|---|---|---|---|
| 1 | 删 `slashUsed` + `runTurn` 清零行 | ✅ | `grep slashUsed` = 0 命中；`room.ts:518-529` 无该行，`usedSkillsThisTurn.clear()`（room.ts:521）仍在，无连带删错 |
| 2 | `aliveCount`/`nextAlive` 改 private | ✅ | `player.ts:177`、`:182` 均为 `private`；全仓仅 `player.ts` 内部（`distanceTo`/`clockwiseStepsTo`）调用，测试与其它文件零引用 |
| 3 | `addHistory` 去 `times` | ✅ | `player.ts:238` 单参；`grep addHistory` 全部单参调用；`history.test.ts:14-25` 累加断言仍成立并通过 |
| 4 | 补「死者落在逆时针一侧」用例 | ✅ | `distance.test.ts:73-82`（8 人打死 5/6/7，0→4 与 4→0 均为 1）；变异测试见下 |
| 5 | 拆「绕过技能修正」/「绕过下限钳制」 | ✅ | `distance.test.ts:115-136`（先断言技能 +3 生效 `base+3`，再被 `setFixedDistance=1` 盖住）；`:138-145`（`setFixedDistance(target,0)` 断言返回 0） |
| 6 | 删孤立调用 / 删冗余用例 / 改名 | ✅ | 孤立 `distanceTo` 调用 grep = 0；`history.test.ts` 11→10 条，冗余子集用例已删；`:27` 改名为「重复使用同一个牌型只占一个键」 |
| 7 | 补三条覆盖 | ✅ | `distance.test.ts:48-52` 三人局环形两方向；`:373-382` 被禁止指定分支（替换 `room.isProhibited`）；`:264-277` 范围压负钳 0 |
| 8 | 文档同步 | ❌ 部分 | `proposal.md:41` 补 `room.ts` ✅、`:37` 补 `tests/equipment.test.ts` ✅、删偏离 #2 ✅、`:57` 补 `inMyAttackRange` 死目标偏离 ✅、`design.md:84-85` 补两条 Risks ✅、`tasks.md:9` 11→9 ✅、`tasks.md:42` 3→7 ✅；**但 `design.md:71` D8 未同步（见发现 1）**，且编号/计数失配（发现 2、3） |

### 变异测试（第 4 条，实测）

变更：`src/engine/player.ts:164` 的 `this.aliveCount()` → `this.room.players.length`（即 M0 bug 的另一半）。

```
$ npx vitest run tests/distance.test.ts
 ❯ 座位环形距离 (8)
     × 死亡角色不占步数（死者落在逆时针一侧，能区分周长算错）
AssertionError: expected 4 to be 1 // Object.is equality
 ❯ tests/distance.test.ts:80:55
     80|     expect(at(players, 0).distanceTo(at(players, 4))).toBe(1);
 Tests  1 failed | 31 passed (32)
```

**新用例确实抓住该变异（期望 1、变异体 4）。** 已 `cp` 还原，`md5sum src/engine/player.ts` = `979331e1abc1025d2139b82c78e30090`，与动手前一致，line 164 已复原文本。

---

## B 节：修复引入的新问题专项核查

- **`aliveCount`/`nextAlive` 改 private 的连带**：无。`clockwiseStepsTo`（private）与其它 private 同属一个类，可正常调用；无跨文件消费者。
- **`addHistory` 去 `times` 的连带**：无。无调用方传第二参；累加断言仍成立。
- **新用例的恒真/名实不符/重复**：无。三条新用例各自非平凡（环形绕角、替换判据触达分支、负值钳 0），无互相重复。补充核对：`'绕过下限钳制'` 断言固定距离 0 返回 0，与参照 `player.cpp:281-282`（`fixed_distance.contains` 时直接 `return value`，绕过 `distance<1` 钳制）一致，语义正确，不是把 bug 钉进测试。
- **`room.isProhibited = () => true` 的污染**：无。`distance.test.ts` 每个 `it` 各自 `makeRoom(...)` 建新 `Room`，赋值只落在该实例的自有属性上，不触原型、不跨用例。
- **`slashUsed` 删除的连带**：无。`runTurn` 其余清零（`usedSkillsThisTurn.clear()`）保留完好。
- **偏离清单编号连续性**：**不连续**（见发现 2、3）。

---

## C 节：闸门结果

| 命令 | 结果 |
|---|---|
| `pnpm lint` | 通过（`eslint .`，无输出，exit 0） |
| `pnpm test` | **187 passed / 10 files**（`distance` 27→32、`history` 11→10，净 +4） |
| `pnpm build` | 通过（`tsc --noEmit && vite build`，built in 260ms） |
| `npx openspec validate phase03-add-distance-and-range --strict` | `Change 'phase03-add-distance-and-range' is valid` |

测试数明细：card-moves 61 / card 18 / deck 13 / distance 32 / equipment 9 / history 10 / rng 8 / smoke 11 / trigger 9 / wrapped-card 16 = 187。

---

## 备注

- 审查所用临时脚本/备份落在 `D:\Desktop\p03-r2\`，未入仓。跑 `--reporter=json` 时工具在仓库根生成了 `.vitest/`，已删（恢复原状，`git status` 无该目录）。
- 审查期间未见其它 agent 并发改写源码；变异前后 `player.ts` md5 一致。
