# Review round3 — 收口轮（只读）

验证第 2 轮的 8 条修复声明，做全局文档一致性核验与最终闸门。

手段：真实运行本仓、真实表达式实测（`D:\Desktop\gg-round3\`，junction 到本仓 `node_modules`，直接 import 本仓 `src/engine/*.ts`）。仓库文件零改动。**本轮未做变异测试**（按要求隔离）。

## A. 第 2 轮 8 条修复声明 —— 逐条核实

| # | 声明 | 核实方式 | 结论 |
|---|---|---|---|
| 1 | `never` 判据改为「去掉 `|` 与空白后有无实质内容」 | 实测 `\|`/`\|\|`/`\| `/`\|  \|` → 全 false；`.\|`/`.\|.` → 全 true；`. \|` → true | **属实**（`exp-pattern.ts:169` `clauseText.replace(/\|/g,'').trim() !== ''`；`player.ts` 无改） |
| 2 | 点数项只认 `/^\d+$/` | 实测 `\|\|0x5`/`\|\|5.`/`\|\|1e2`/`\|\|-3`/`\|\|99` 全抛「点数段不合法」；`\|\|5` 命中 5 | **属实**（`exp-pattern.ts:70`） |
| 3 | 删死字段 `CardLimitationRule.source` | 全仓 grep `.source` 无读取点；`CardLimitationRule` 仅 `pattern`+`singleTurn` | **属实**（`card-limitation.ts:11-15`） |
| 4 | `isAvailable`/`targetsFeasible` 加「必须 `def.xxx(...)` 调用」注释 | `card-def.ts:53-58` 有该注释 | **属实** |
| 5 | 删 `expect(room).toBeDefined()`；合并两条「清全部」用例 | `grep toBeDefined tests/exp-pattern.test.ts` → 无；`card-limitation.test.ts` 由 14→13 条，仅剩一条「不传参数时清全部」 | **属实** |
| 6 | proposal 偏离清单 14 项 | `grep` 得编号 1..14 连续无缺 | **属实** |
| 7 | spec「空子式」Scenario 补「只有分隔符」与「`.` 算实质内容」 | `grep -nE "分隔符\|实质\|\|\|" spec.md` → **只命中 `:110`/`:112`**；`:112` 仍是「表达式为空串，或 `#` 的某一侧为空」 | **声称未落地**（见发现 1） |
| 8 | tasks 补第 2 轮记录、测试数改 255 | tasks.md 有「### 第 2 轮」段与「总数 255」 | **属实**（闸门实测 255） |

**实测原始输出**（3 张牌：s5=黑桃5【杀】、h13=红桃13【闪】、c11=梅花11【决斗】）：

```
"|"      -> s5=false h13=false c11=false never=[true]
"||"     -> s5=false h13=false c11=false never=[true]
"| "     -> s5=false h13=false c11=false never=[true]
"|  |"   -> s5=false h13=false c11=false never=[true]
" # "    -> s5=false h13=false c11=false never=[true,true]
".|"     -> s5=true  h13=true  c11=true  never=[false]
"."      -> s5=true  h13=true  c11=true  never=[false]
".|."    -> s5=true  h13=true  c11=true  never=[false]
"||0x5"  -> THROW: 点数段不合法: 0x5
"||5."   -> THROW: 点数段不合法: 5.
"||1e2"  -> THROW: 点数段不合法: 1e2
"||-3"   -> THROW: 点数段不合法: -3
"||+5"   -> THROW: 只有牌名段能用「+」连词，第 3 段是 number 段
"||5"    -> s5=true  h13=false c11=false never=[false]
"||99"   -> THROW: 点数段不合法: 99
"slash"  -> s5=true  h13=false c11=false never=[false]
""       -> s5=false h13=false c11=false never=[true]
" "      -> s5=false h13=false c11=false never=[true]
"slash#" -> s5=true  h13=false c11=false never=[false,true]
"#slash" -> s5=true  h13=false c11=false never=[true,false]
"slash#|"-> s5=true  h13=false c11=false never=[false,true]
". |"    -> s5=true  h13=true  c11=true  never=[false]
```

与预期逐条一致：`|`/`||`/`| `/` # ` 不命中任何牌；`.`/`.|`/`. |` 命中一切（`.` 是显式通配、算实质内容）；`0x5`/`5.`/`1e2`/`-3`/`99` 解析期抛错；`||5` 命中点数 5。

## B. 全局一致性扫描（逐组数字实据）

**偏离清单（`proposal.md`）**：标题下编号 **1–14 连续**（`:49-62`），无跳号无重复。逐项对代码：
1 三种牌名写法 → `nameMatches`；2 无位置段、报错 → `parseFactorAt:139`；3 `targetFilter(selected,candidate,self)` → `card-def.ts:30`；4 注册表无类继承 → `registry`；5 `match(card)` 单参 → `exp-pattern.ts:190`；6 解析期校验 → `parseFactorAt:152`；7 显式布尔 → `singleTurn`；8 `+` 限牌名段 → `parseFactorAt:148`；9 空子式不命中 → `never`；10 `isAvailable(player,card)` → `card-def.ts:21`；11 `^.` 永不命中 → `termMatches:117-120`；12 区间端点收字母 → `numberMatches:90-91`；13 `.` 算实质内容 → `parseClause:169`；14 `clearCardLimitation` 默认清全部 → `player.ts:292`。**14/14 有代码对应。**

**design D 编号**：`D1`–`D7` 连续（`:33/51/57/61/67/71/80`），7 项。D1 七方法 ✓、D2 缓存 ✓、D3 三种写法 ✓、D4 报错 ✓、D5 签名 ✓、D7 `pattern` 升级且保留裸牌名 ✓（`agent.ts:9-22`）。**D6 的类型示意与实现不符**（见发现 3）。

**测试总数**：jest 无关 —— `vitest --reporter=json` 实测按文件：card-def 13 / card-limitation 13 / card-moves 61 / card 18 / deck 13 / distance 32 / equipment 9 / exp-pattern 42 / history 10 / rng 8 / smoke 11 / trigger 9 / wrapped-card 16 = **255**。phase03 基线 = 187（去掉三个 phase04 新文件：255 − 13 − 13 − 42）。tasks.md「187 / 新增 68 / 总数 255」**三数均属实**。

**`src/engine/` 文件数**：文件系统 **18** 个；`CLAUDE.md`「目录约定」引擎树 **18** 条（含 `index.ts`、`card-def.ts`、`exp-pattern.ts`、`card-limitation.ts`、`equipment.ts`）——**逐一对得上，无遗漏**（round1 漏的 `index.ts` 已补）。`src/data/*.json` 行也已补 `equips.json`。

**spec Requirement/Scenario 对实现**：9 条 Requirement / 35 条 Scenario 抽核：

- 处理方式 6 值 ✓（`types.ts:59`，card-def.test「六个取值互不重复」）。
- 默认行为「除非被禁限」✓（`card-def.ts:62-64`），测试 `isAvailable` 覆写禁限后 false ✓。
- `.|^spade,heart` Scenario ✓：实测红桃 true / 黑桃 false。
- **第 1 轮改过的示例 `.|spade|5#.|heart` 现自洽** ✓：spec `:169-171` 的文案「黑桃 5 与红桃 K 命中、黑桃 3 与梅花 5 不命中」+ NOTE 段序说明，与 `exp-pattern.test.ts:234-245` 断言逐字对应；`.|spade|5`（`:175`）亦自洽。
- 空子式 Scenario —— **未覆盖 `|`/`||`/`.`**（见发现 1）。
- 位置段报错 ✓（实测抛错含「位置段」）。

**`review/` 目录**：`round1-correctness.md`、`round1-scope.md`、`round2.md` 齐全，无重复；本轮新增 `round3.md`。第 1 轮第三个维度（边界/回归）当时超时失败，已由 round2 补做，无需另建空文件。

**该记而没记的偏离**：未发现。round2 补记的 `^.`（#11）、`A~K` 端点（#12）、空子式判据（#13）已在清单；`||+5` 抛「只有牌名段」由 #8 覆盖；`||`（单波浪号=1~13）与参照一致，非偏离。

## C. 最终闸门

- `pnpm lint` → exit 0（引擎边界规则随 lint 一并过）。
- `pnpm test` → **255 passed / 13 files**。
- `pnpm build`（`tsc --noEmit && vite build`）→ 通过，27 modules。
- `pnpm exec openspec validate --all --strict` → **4 passed, 0 failed**（含 phase04）。
- **md5 稳定性**（两次取样一致，无未还原的变异改动）：
  - `exp-pattern.ts` = `bff4a4a9aa27ffd982bef39a344d603c`
  - `card-def.ts` = `26eda909fd3971fcdbe3c70584f069c9`
  - `card-limitation.ts` = `9efe1c9b3f99c98a0328b9dd3038edf6`
  - `player.ts` = `8be3ca030914755e8c8b98685799ca9c`
  （round2 记录的 `79b3682…` 是第 2 轮修复**之前**的值；第 2 轮 6 处修复改动了 `exp-pattern.ts`，故当前值不同属预期，非未还原。）

## 发现清单

1. **medium** — `specs/engine/card-system/spec.md:110-113`：「空子式不命中任何牌」Scenario **未按第 2 轮声明更新**。第 2 轮修复清单第 7 条与 round2 发现 9 都要求补「只有分隔符（`|`、`||`）不命中」与「`.` 算实质内容」，但该 Scenario 至今只有「表达式为空串，或 `#` 的某一侧为空」。行为本身已在 `tests/exp-pattern.test.ts`（`'「只有分隔符与空白」的子式同样不命中'`、`'「.」是显式通配，不算空子式'`）覆盖且有 proposal #13 背书，故只是 spec 缺一条背书 Scenario。修：在 `:112` 的 WHEN 里加「或子式去掉 `|` 与空白后为空（如 `|`、`||`）」，并补一句「`.` 是显式通配、算实质内容」。
2. **low** — `tasks.md:44`（6.3）：「核对 `proposal.md` 的 **4 项**偏离清单」——proposal 现为 **14 项**。陈旧数字。修：改 14。
3. **low** — `design.md:74`（D6）的类型示意 `cardLimitation: Map<HandlingMethod, string[]>` 与实现不符：实际是 `Map<HandlingMethod, CardLimitationRule[]>`（值是可复用的已编译规则对象，非表达式串），且与紧随其后的「每条规则带一个显式布尔字段 `singleTurn`」自相矛盾（`string[]` 放不下该字段）。修：把示意改成 `CardLimitationRule[]`。
4. **low** — `tasks.md:71`（第 1 轮结论）：「共 16 处发现，**1 高 4 中**」。按 `round1-correctness.md`（高1 + 中3 + 低4）与 `round1-scope.md`（中2 + 低6）实际合计 **1 高 5 中 10 低**，总数 16 对，中数少记 1。修：改「1 高 5 中」，或注明表格按 3 中归并。

## 结论

**本轮发现 4 处**（1 中、3 低），**零高危、零代码缺陷**。前 3 类均为**文档未跟上修复/与实现不符**，不动一行代码：

- 第 2 轮 8 条声明中 **7 条落实、1 条（第 7 条 spec Scenario）未落地**；
- 4 处全部集中在 `spec.md` / `tasks.md` / `design.md` 的文字与编号，不影响闸门与运行时行为（lint/test/build/openspec 全绿，255 测试全过）。

发现 1 属「已声明的修复未落地」，与第 3 轮收口轮的性质冲突，**建议归档前补掉**；发现 2–4 为陈旧数字/失真类型示意，顺手改即可。
