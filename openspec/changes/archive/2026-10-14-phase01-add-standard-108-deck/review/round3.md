# 第 3 轮审查：收口轮（只读）

审查对象：`phase01-add-standard-108-deck`。方法：逐条核实第 2 轮声明的 5 处修复；对 5 个文档 + `cards.json` + `tests/deck.test.ts` 做全局数字交叉核验，所有计数均用脚本从 `src/data/cards.json` 与参照仓库 `lang/zh_CN/Package/*.lua` 实测（不互抄）；实跑 `pnpm lint && pnpm test && pnpm build`。

结论：**本轮发现 1 处问题**（文档口径，0 处功能性缺陷）。第 2 轮声明的 5 条修复全部属实。

---

## 发现清单

- `openspec/changes/phase01-add-standard-108-deck/tasks.md:25`: 中: 描述词条数残留 26，与同 change 另两个文件已修正的 24 冲突。4.1 上游的 3.2 补记写「32 个**牌型**中 26 个有**描述**词条」，而该 bullet 头部写明「`desc` 取自 `StandardPackage.lua` 的 `:<objectName>` 词条」——实测 `StandardPackage.lua` 中本牌表 32 个牌型只有 **24** 个命中（见下 B 节），另 2 个（`Blade`/`Halberd`）词条在 `StrategicAdvantagePackage.lua`。第 2 轮把 spec.md:46、card-fields.md:18/119 的 26 改成 24，漏改了本处。. 修复：tasks.md:25 的「26 个」→「24 个」，并补一句「`Blade`/`Halberd` 另取官方文本」，与 spec/card-fields 口径一致。

（备注，低，不单独计为发现：`review/round1-code.md:27` 仍写「前 30 张含 8 张同名 slash」，实测为 7。该文件是第 1 轮冻结存档，按惯例不回改，故不计入本轮问题数；仅在 B 节提示读者不要引用该行数字。）

---

## A. 第 2 轮 5 条修复验证表

| # | 声称的修复 | 判定 | 证据（实测） |
|---|---|---|---|
| 1 | spec.md 描述来源场景 26→24，加算式 | **属实** | `specs/deck/standard-108/spec.md:46` 现为「32 个牌型中，**24 个**的描述取自 ... `StandardPackage.lua`」，并带「24 = 32 减 6 张坐骑（无描述词条）减 `Blade`/`Halberd`（词条在 `StrategicAdvantagePackage.lua`）」。方向正确（改小，非改反） |
| 2 | card-fields.md 两处 26→24 | **属实** | `card-fields.md:18`「`StandardPackage.lua` 里 **24 个**牌型有描述词条」；`:119`「32 个牌型中 **24 个**有描述词条……`Blade`/`Halberd` 的词条在国战包、不用」。均含 24 的算式 |
| 3 | tasks.md 4.1「新增 11、总数 39」→「新增 13、总数 41」 | **属实** | `tasks.md:44` 现为「新增 13 个 deck 测试（初版 11 + 审查轮追加 2），既有 28 + 新增 13 = **41**」。实测 `tests/deck.test.ts` 有 **13** 个 `it`；`pnpm test` 实测 **41 passed**。与 5.6（`:58`）的 41 一致 |
| 4 | tasks.md 审查记录「4 处」→「6 处（跨 5 个文件）」 | **属实** | `tasks.md:85` 现为「文档口径 **6 处**（跨 **5 个文件**）」，其后枚举：spec(1)、card-fields「32 个键」(2)+「唯一一处偏离」(3)、tasks「39 个测试」(4)、CLAUDE.md 旧计数(5)、card-list big-card 直拼(6) → 6 项，文件 {spec, card-fields, tasks, CLAUDE.md, card-list} = 5 个。计数与枚举自洽 |
| 5 | smoke.test.ts 注释「前 30 张有 8 张杀」→「7 张」 | **属实** | `tests/smoke.test.ts:23` 现为「前 30 张有 **7** 张杀」。脚本实测 `CARD_TABLE.slice(0,30)` 中 `objectName==='slash'` 为 **7**（前 30 = 27 黑桃 + 前 3 红桃，红桃前 3 无杀） |

（第 2 轮的附项 `spec.md:51`「唯一一处对词条**正文**的删改」措辞亦已落实，与 `card-fields.md:42`「两处对源文本的处理」不再对立。）

---

## B. 全局一致性扫描（每个数字均实测）

实测手段：`node` 直接解析 `src/data/cards.json`；另有脚本正则抽取参照仓库 `lang/zh_CN/Package/StandardPackage.lua` 的 `[":<key>"]` 描述词条与 `StrategicAdvantagePackage.lua` 的对应条目。

| 事实 | 文件中的声明 | 文件 | 实测值 | 判定 |
|---|---|---|---|---|
| 总张数 | 108 | 全部文件 | 108 | 一致 |
| 类别计数 | 基本 53 / 锦囊 36 / 装备 19 | spec:11,13-15,20；card-list:7；tasks:51；deck.test.ts:26 | 53 / 36 / 19 | 一致 |
| 花色计数 | 各 27，合计 108 | spec:30；card-list:8；deck.test.ts:34 | spade 27 / heart 27 / club 27 / diamond 27 | 一致 |
| 牌型（distinct objectName） | 32 | spec:46,56；card-fields:18,93,119；tasks:25,33,53；CLAUDE.md:60；deck.test.ts:86 | 32 | 一致 |
| 描述词条数（32 牌型中） | **24**（StandardPackage.lua） | spec:46；card-fields:18,19,119 | 24 | 一致 |
| 描述词条数（32 牌型中） | **26** | **tasks:25** | 24（StandardPackage.lua）/ 26（含 SA 包） | **不一致（本轮发现 1）** |
| 坐骑无描述词条 | 6 | spec:46,47；card-fields:18,119；deck.test.ts:100-104 | 6（JueYing/DiLu/ZhuaHuangFeiDian/ChiTu/DaYuan/ZiXing） | 一致 |
| 基本牌名计数 | 杀 30 / 闪 15 / 桃 8 | spec:13；card-list:7；deck.test.ts:45-47 | 30 / 15 / 8 | 一致 |
| 锦囊牌名计数 | 12 名，合 36 | spec:14；card-list:9；deck.test.ts:49-60 | 6/5/4/4/3/3/3/2/2/2/1/1 = 36 | 一致 |
| 装备牌名计数 | 19 | spec:15；card-list:10；deck.test.ts:62-78 | 2+2+9×1+3+3 = 19 | 一致 |
| 4 张 EX 牌 | ♠2 寒冰剑 / ♣2 仁王盾 / ♥Q 闪电 / ♦Q 无懈可击 | spec:99；card-list:11；deck.test.ts:129-140 | 四处均对，且各该花色点数恰 3 张 | 一致 |
| 排除项 | 15 个 objectName 不在表内 | spec:90；card-list:90-92；tasks:33；deck.test.ts:108-126 | 15 个均不在表内 | 一致 |
| deck 测试数 | 13 | tasks:44；deck.test.ts | 13 个 `it` | 一致 |
| 测试总数 | 41 | tasks:44,58 | 41 passed（4 文件） | 一致 |
| CLAUDE.md 牌型拆分 | 32 = 3 基本 + 12 锦囊 + 17 装备 | CLAUDE.md:60 | 3 / 12 / 17 = 32 | 一致 |

参照仓库实测口径（供复核）：`StandardPackage.lua` 共 39 个 `[":xxx"]` 描述词条（含火杀/雷杀/酒/铁索/国战牌等本表不取者）；其中命中本表 32 个牌型的为 **24**（基本 3 + 锦囊 12 + 装备 9）。`Blade`/`Halberd` 的描述词条在 `StrategicAdvantagePackage.lua`（该国战包共 13 个 `[":xxx"]` 词条，含 `Blade`、`Halberd`）。6 张坐骑在 `StandardPackage.lua` 无描述词条——与 spec:46 的算式 `24 = 32 − 6 − Blade/Halberd` 完全吻合。

勾选状态核对：tasks.md 1.1/1.2/3.7/3.8/6.2 未勾选，其余已勾。未勾项与 `tasks.md:3`（1.1 是本 change 唯一未闭合的 gate）、`:34-37`（3.7/3.8 有意跳过并记账）、`:67`（6.2 即本审查循环）说明一致，无「声明完成却未勾」或反之。`scripts/sync-assets.mjs` 尚不存在、`src/data/generated/` 未生成，与 tasks 3.7/3.8「有意跳过」一致。

---

## C. 收尾 gate（实跑）

- `pnpm lint`：退出码 0，无输出（0 问题）。
- `pnpm test`：**41 passed（4 文件）**。
- `pnpm build`：`tsc --noEmit && vite build` 通过（19 modules，`built in 70ms`）。
- 本审查全程只读：未修改 `src/`、`tests/`、`cards.json` 或任何被审文档；临时脚本在 `D:\Desktop\`，未入库。
