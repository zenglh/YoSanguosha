# Review round2 — 边界 / 回归 / 测试质量（只读）

补做第 1 轮超时失败的第 3 个维度，并复核第 1 轮已修项。

对照物：`D:\GitRepository\QSanguosha\src\package\exppattern.cpp`。实测手段：`D:\Desktop\gg-probe2\`（复用本仓 vitest，`--root` 指到 Desktop，junction 到本仓 `node_modules`），直接 import 本仓 `src/engine/*.ts` 跑真实表达式与真实测试。仓库文件未改动；两次变异测试后 `md5 = 79b36829626e77f2f0f86d9e09b4386d` 复原核对一致。

## 发现清单

1. `src/engine/exp-pattern.ts:166`: **medium**: 空子式的判定只看**整串是否为空**（`never = clauseText.trim() === ''`），没有看**因子是否为零**。于是「因子为 0 但串非空」的子式走 `factors.every([])` 恒真 → 命中一切。实测（任意牌均 `match === true`）：`'|'`、`'||'`、`'.|'`、`'| '`；而 `''`、`' '` 走 `never` → 恒不命中。同为「无有效因子」，`''` 与 `'|'`、`' '` 与 `' |'` 结论相反——与 round1 #3 同类、与 proposal 偏离 #9 的意图冲突：`setCardLimitation('use', '|')` 静默禁掉一切。参照对 `''` 与 `'|'` 都给 false。修：`never` 改由「除 `|` 与空白外是否存在实质内容」判定（即显式 `.` 才算通配），使 `''`/`'|'`/`' '` 一致为 never。同步补 spec 一条 Scenario（见发现 9）。

2. `src/engine/exp-pattern.ts:108`+`:116`: **low**: `^.` 恒不命中——`.` 作为词先被 `rawTermMatch` 判为 true，再被该词的取反翻成 false。参照 `exppattern.cpp:50-64` 因「先判 `name === "."` 再剥 `^`」，对 `^.` **恒命中**（双重否定落在 `checkpoint = !positive` 上）。两者都是退化写法、实际少用，但属静默不一致。修：对齐参照则在 `termMatches` 对 `value === '.'` 直接返回 true（忽略该词取反标记）；保留现语义则在 proposal 偏离清单记一条。

3. `src/engine/exp-pattern.ts:65-73`: **low**: `numberValue` 直接用 `Number()`，其宽松被静默接受。实测 `||0x5` 命中点数 5、`||5.` 命中点数 5（`Number('0x5')===5`、`Number('5.')===5`）；参照 `exppattern.cpp:115` 的 `toInt` 对这两者都不命中。写错的表达式给出**错误结果而非报错**，与「解析期校验」的立意相悖。修：点数项用 `/^\d+$/` 严格校验，或显式拒绝 `0x`/`e`/`.`/前导 `+`。

4. `src/engine/exp-pattern.ts:86-94`: **low**: 区间端点接受字母别名——`||A~K` 实测命中 1..13；参照 `exppattern.cpp:105-111` 用 `toInt()`，"A"/"K" → 0，区间退化成 `0~0` → 恒不命中。属**净增能力**（超集），但 `specs/engine/card-system/spec.md:139-141` 的「点数段」条文只写了数字、字母单值、数字区间，未提字母端点。修：proposal/spec 记一条「区间端点也支持字母别名」，或端点只收数字。

5. `src/engine/card-limitation.ts:14`: **low**: round1 删掉 `removeCardLimitation` 后，`CardLimitationRule.source` 成了**死字段**——全仓 grep `.source` 无读取点，`compileLimitation`（`:24`）只写不读。修：删掉该字段与写入（当前无消费者，按 ponytail 立场应删）。

6. `src/engine/card-def.ts:56`+`:62`: **low**: `isAvailable` / `targetsFeasible` 是方法简写、依赖 `this`，而 `targetFilter` / `targetFixed` 是箭头函数、无 `this`——同一对象两种形态。实测解构单独调用会抛 `TypeError: Cannot read properties of undefined (reading ...)`：`const { isAvailable } = defaultCardDef; isAvailable(p, c)` 抛错，`targetsFeasible` 同。以方法形式 `cardDefOf(x).isAvailable(...)` 与 `{ ...defaultCardDef }` 展开都正常（测试正是这么用的）。修：注释点明「必须作为方法调用、不可解构」（或统一成箭头函数并接受「不能覆写 getHandlingMethod」的代价）。

7. `tests/exp-pattern.test.ts:180`: **low**: `expect(room).toBeDefined();` 是恒真断言——`room` 在文件顶（`:7`）`new Room(...)` 必已定义，该断言**永远不会失败**，纯粹为消 `room` 的 unused。修：删掉该行，若 `room` 无他处引用则连顶部声明一起删（顶部 `room` 全文件仅此一处读）。

8. `tests/card-limitation.test.ts:77-99`: **low**: `'清全部时两类都清'`（:77-87）与 `'默认清全部（照参照 player.h:275 的默认参数）'`（:89-99）**近乎重复**——同前置（登记 slash=本回合、jink=永久）、同动作（`clearCardLimitation()`）、同断言（两者都解禁）。修：合并为一条，把「默认参数」的意图并入该条测试名/注释。

9. `specs/engine/card-system/spec.md:110-113`: **low**: 「空子式不命中任何牌」Scenario 只写「空串，或 `#` 的某一侧为空」，未覆盖「全是空段的子式」（`'|'`、纯空白）——发现 1 的口径无 spec 背书。修：补一条 Scenario 明确 `'|'`/纯空白的行为（选 never），与 `''` 对齐。

## 未发现（结论与证据）

- **模块级全局状态**：注册表 `registry` 与缓存 `patterns` 都是模块级，但 **vitest 默认按测试文件隔离**——实测 `stateA.test.ts` 注册的 `probe.fromA` 在 `stateB.test.ts` 里查不到（`cardDefOf('probe.fromA') === defaultCardDef`，两文件合跑全绿）。**同一文件内**的多个 `it` **共享**模块实例：stateA 第 1 个 `it` 注册后，第 2 个 `it` 仍查得到（实测通过）。即：跨测试**用例**会互相污染，跨测试**文件**不会。`card-def.ts:74-76` 的注释已如实写明这一点。
- **缓存无上界 / 串味**：`patterns` 以表达式字符串为唯一键，**与 Room 无关**，`match` 只依赖传入的牌 → 不存在「同串不同 Room 语义不同」的串味（设计上安全）。表达式串来自牌型定义与禁限常量，是**有限的手写集合**，实际不构成无界增长；`setCardLimitation` 虽收任意串，但调用方也是引擎/技能作者。如实评估：不夸大，非问题。
- **回归**：phase03 的 10 个测试文件（card-moves/card/deck/distance/equipment/history/rng/smoke/trigger/wrapped-card）`it(` 计数 = 61+18+13+32+9+10+8+11+9+16 = **187**，与 tasks.md 记录一致；13 文件合计 **253**。三个 phase04 新文件（card-def 13 + card-limitation 14 + exp-pattern 39）近期新增，其余文件 mtime 全部 ≤ 10-13T16:56，phase04 实现/修复在 22:41-22:43——无 phase03 测试文件被本轮改动。
- **变异测试**（2 次，均立即复原并核对 md5）：
  - 变异 1：`termMatches` 去掉逐词取反（`return term.negated ? !hit : hit` → `return hit`）→ **5 条失败**（`exp-pattern.test.ts` 取反组）。测试能抓住「逐词取反」这条 round1 #1 的修复。
  - 变异 2：`match` 去掉 `!clause.never &&` → **2 条失败**（exp-pattern 空子式 + card-limitation「空表达式不会禁掉一切」）。测试能抓住 round1 #3 的修复。
  两次复原后 `md5sum src/engine/exp-pattern.ts` = `79b36829626e77f2f0f86d9e09b4386d`（与备份一致）。
- **引擎边界**：`eslint.config.js:48-74` 对 `src/engine/**` 与 `src/ai/**` 强制 `no-restricted-imports`（禁 `**/web/**`）、`no-restricted-globals`（12 个浏览器全局）、`no-restricted-syntax`（禁 `Math.random`）；`pnpm lint` exit 0，三个新文件均不违反。
- **round1 已修项复核**（逐条去代码核实，非采信清单）：逐词取反 ✅（`exp-pattern.ts:116-119`）、逐选项取反 ✅（`:122-126` `options.some(every(termMatches))`，实测 `.|^spade,heart` 对红桃 true / 黑桃 false）、`never` 空子式 ✅（`:166`+`:189`，见发现 1 的残余）、`.` 词级通配 ✅（`:109`，实测 `.,slash` 对【决斗】true）、段位越界前置 ✅（`:138-142` 在空段判断前，实测 `a|b|c|` 抛「位置段」）、`isAvailable(player, card)` ✅（`card-def.ts:56-58`）、`clearCardLimitation` 默认 false 且 `removeCardLimitation` 已删 ✅（`player.ts:292`，残留见发现 5）、spec 示例改 `.|spade|5#.|heart` + 补三条 Scenario ✅（spec `:107-113`、`:169-171`）、`CLAUDE.md` 引擎清单含 `index.ts` ✅。

## 结论

**本轮发现 9 处**（1 中、8 低）。无高危；无「静默禁掉一切」等高影响项（发现 1 与 round1 #3 同源，但触发串 `'|'`/`.|'` 比 `''` 更不常见，且需作者手误）。round1 的两个核心修复（逐词取反、空子式）**已被变异测试证伪性覆盖**。
