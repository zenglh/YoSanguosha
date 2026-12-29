# 第 2 轮审查：修复验证 + 新问题（只读）

审查对象：`phase01-add-standard-108-deck`。方法：逐条核对第 1 轮三份清单的「已修/未采纳」；对 `limit` 校验与 `identity` 的 `type` 项各做一次变异测试（改坏源码→确认红→还原，md5 比对一致）；实跑 `pnpm lint && pnpm test && pnpm build`；对文档做同文件内自洽检查。

结论：**本轮发现 5 处问题**（0 处功能性缺陷；2 处为第 1 轮修复未落实/引入的新不一致，3 处低严重级文档口径）。41 测试全绿、lint 0 问题、build 通过。

---

## 发现清单

- `openspec/changes/phase01-add-standard-108-deck/specs/deck/standard-108/spec.md:46`: 中: 修复未落实且自相矛盾。该行称「32 个牌型中，**26 个**的描述取自参照仓库 `StandardPackage.lua` 对应 `:<objectName>` 词条」。实际取自仓库的是 **24 个**（32 − 6 坐骑 − `Blade`/`Halberd`）；且与本场景 `:48`（`Blade`/`Halberd` 的描述**不取**参照仓库）直接打架——26 这个数把 `Blade`/`Halberd` 也算了进去。另实测 `Blade`/`Halberd` 的 `:<objectName>` 词条根本不在 `StandardPackage.lua`，而在 `lang/zh_CN/Package/StrategicAdvantagePackage.lua:9/12`。第 1 轮 `round1-data.md` 发现 1 已给出正确数字「24」，本次修复写成了 26。修复：改为 24，并把来源文件说清（基本 3 + 锦囊 12 + 装备 9 取自 `StandardPackage.lua`；`Blade`/`Halberd` 另取官方文本）。

- `openspec/changes/phase01-add-standard-108-deck/tasks.md:44`: 中: 同文件内计数矛盾。4.1 审查轮次补记写「本 change 新增 11 个 deck 测试，最终总数为 **39**」，但同文件 5.6（`:58`）写「**41** 测试全过」。5.7 追加 2 个测试后实际总数为 41（`tests/deck.test.ts` 现有 13 个 `it`：原 11 + 本轮新增 2）。修复：4.1 改为「新增 13 个 deck 测试（含 5.7 追加的 2 个），最终 41」。

- `openspec/changes/phase01-add-standard-108-deck/tasks.md:85`: 低: 计数不符。审查记录称「文档口径 **4 处**」，其后实际枚举 6 项、涉及 5 个文件（spec、card-fields×2、tasks、CLAUDE.md、card-list）。修复：改为「6 处」。

- `tests/smoke.test.ts:23`: 低: 注释事实错误。注释「前 30 张有 **8 张杀**」，实测 `CARD_TABLE.slice(0,30)` 只有 **7 张 `slash`**（前 30 = 27 黑桃 + 3 红桃，19 个不同牌型）。修复：改为 7，或删掉具体数字只留「含多张同名的杀」。

- `specs/deck/standard-108/spec.md:51`: 低: 措辞与 `card-fields.md` 口径不齐。spec 称 `collateral` 的删句「是**唯一**一处对词条正文的删改」，而 `card-fields.md:41` 把「去掉词首牌型行」与「`collateral` 删重复句」并列为「**两处**对源文本的处理」。spec 在 `:46` 已单列牌型行规则，故非硬冲突，但「唯一」二字与同 change 另一文件「两处」的表述易被 phase 实现者读成对立。修复：与 `card-fields.md` 统一措辞（如「唯一一处对**效果正文**的删改，牌型行统一去除见上」）。

---

## A. 修复验证表（逐条）

| # | 声称的修复 | 判定 | 证据 |
|---|---|---|---|
| 1 | `deck.ts` `limit` 越界校验 + 测试 | **属实** | `deck.ts:35-39` `if (!Number.isInteger(limit) || limit < 0 || limit > CARD_TABLE.length) throw`；测试 `deck.test.ts:185-192` 覆盖 -5/2.5/109/NaN + 0 + 108。变异测试：删掉 throw 后该用例红（`expected [Function] to throw`），还原后绿。所有调用点（`web/main.ts:25`、`helpers.ts:54`、deck.test.ts）传值均在 0..108，无调用方被新 throw 炸掉 |
| 2 | `identity()` 补 `type` | **属实** | `deck.test.ts:14-15` 现拼 `suit/number/objectName/type`；用例名 `:162` 含 type。变异测试：源码改传 `'equip'` 后 `实例的 …type…一致` 用例红，还原后绿 |
| 3 | 删 `CARD_TABLE as CardEntry[]` 空操作断言 | **属实** | `deck.test.ts:88` 现为 `for (const entry of CARD_TABLE)`；全仓 grep `as CardEntry[]` 仅剩 `deck.ts:26`（即应保留的类型收窄断言），测试文件内已无 |
| 4 | 补「同花色同点数 3 张不去重」断言 | **属实** | `deck.test.ts:142-152` 断言 ♠2/♣2/♥Q/♦Q 各 3 张（2 常规+1 EX）、对照 ♥2 为 2 张；与 spec `:64-67` scenario 对应，四条按 card-list 核对无误 |
| 5 | smoke 异种子改比 `id` | **属实** | `smoke.test.ts:25` 比 `c.id`；seed 1/2 必定产生不同排列（固定种子确定性结果），保住「洗牌受 seed 影响」的见证力，符合用例名 |
| 6a | spec 描述来源场景 | **部分** | `:46` 已补牌型行说明，但数字写成 26（应为 24）且与 `:48` 自相矛盾——见发现 1；`:51` 已补 `collateral` 例外——见发现 5 |
| 6b | `card-fields.md` 描述词条数 + 偏离说明 | **属实** | `:18` 已拆「32 牌名词条 / 26 描述词条」；`:41-44` 已记「两处对源文本的处理」。数字与 `docs/reference/repo-extract/牌型名与描述.txt`（32 条、6 条「(无描述)」）一致 |
| 6c | `tasks.md` 3.2 / 4.1 / 5.6 / 新增 5.7 | **部分** | 3.2（`:25`）口径已修正、5.7（`:59-60`）已追加且属实；5.6（`:58`）为 41；但 4.1（`:44`）仍写 39，与 5.6 矛盾——见发现 2 |
| 6d | `CLAUDE.md` 旧计数 | **属实** | `:60` 现为「32 个牌型：3 基本 + 12 锦囊 + 17 装备」，3+12+17=32，与牌表逐项相符；旧「4 张基本牌 + 9 张锦囊/装备名」已消失 |
| 6e | `card-list.md` big-image 直拼警告 | **属实** | `:106` 已加 ⚠ 指向 `card-fields.md`「素材路径」为权威；`:104` 的直拼串已限定为 `image/card/`（该目录确可直拼） |
| 7 | 未采纳：`as CardEntry[]` 不加运行时校验 | **属实** | `deck.ts:24-26` 注释声明取舍，无运行时白名单；测试覆盖花色/类型/点数/牌名计数（`:82-98`）兜底。取舍已记入 `tasks.md:87` |

## B. 新发现（修复引入/未闭合）

- **`limit` 校验无回归**：全部调用点传值合法（见 A#1），新 `throw` 不会误伤既有调用。
- **变异测试两处均能失败**：`limit` 校验、`identity` 的 `type` 项——见 A#1/A#2，测试非恒真。
- **新测试无恒真/重复/名不符实**：`:142` 与 `:185` 两条新用例的断言与被测行为一一对应，名字与内容相符。
- **smoke 改比 `id` 后仍测其宣称之物**：是。seed 1/2 对 30 张牌的洗牌结果确定性不同，比 `id` 序列等价于比排列，若 `rng` 忽略 seed 会立即红。
- 新引入的文档问题集中在 spec `:46`（数字 26 且自相矛盾）与 tasks `:44`（39 vs 41），见发现 1、2。

## C. 收尾 gate

- `pnpm lint`：退出码 0，无输出。
- `pnpm test`：**41 passed（4 文件）**，与 5.6 记录一致。
- `pnpm build`：`tsc --noEmit && vite build` 通过。`dist/` 已写入，但 `.gitignore` 首行即 `dist/`，未污染仓库。
- 变异测试临时改动已全部还原：`src/engine/deck.ts` md5 `1b3209198ff25aaad16c2c63756f3600`、`tests/deck.test.ts` md5 `b18d8e1c4e423cc86c5c9ef47c31eb27`，与实验前一致；`git status` 无新增改动文件。
