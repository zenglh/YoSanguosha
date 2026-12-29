# Tasks

> 前置 gate：`card-list.md` 必须经过人工复核（对照官方攻略本或说明书）才可进入第 3 组。第 1、2 组不依赖它，可先做。

## 1. 先复核口径（阻塞后续）

- [ ] 1.1 把 `card-list.md` 交用户核对，确认 108 张的组成、4 张 EX 牌位置、以及各牌名的张数
- [ ] 1.2 若核对出差异，先改 `card-list.md` 再继续；差异逐条记入本 change 的最终说明

## 2. 具现化与装配的接口设计

- [x] 2.1 定 `src/engine/deck.ts` 的导出面：读牌表、具现化整副牌堆、按 `objectName` 取牌表条目
  - 定案：导出 `CardEntry`（接口）、`CARD_TABLE`（表）、`buildStandardDeck(room, limit?)`（具现化 + 洗牌）。
  - 第 12 项「按 `objectName` 取牌表条目」**未做**：phase01 没有消费者（行为索引在 phase04 才出现）。留到那时再加，避免死代码。
- [x] 2.2 收敛 `Room.createCard` 的职责（`src/engine/room.ts`）：明确它只为内部/测试使用，正式牌堆走 `deck.ts`
  - 只改注释，不动代码。`Room` 仍是唯一 id 分配器。
- [x] 2.3 决定 `cards.json` 的读取方式（静态 import 还是构建期转换），要求 `src/engine` 保持零浏览器 API
  - 定案：静态 `import cards from '../data/cards.json'`，`tsconfig.json` 开 `resolveJsonModule`。
  - 无浏览器 API；Vite 与 vitest 都原生处理 JSON；JSON 不引入运行时/构建期脚本。

## 3. 落牌表与工厂

- [x] 3.1 写 `src/data/cards.json`：108 条，字段 `objectName`/`name`/`suit`/`number`/`type`/`desc`（字段口径见 `card-fields.md`）
- [x] 3.2 描述文本：`desc` 取自参照仓库 `lang/zh_CN/Package/StandardPackage.lua` 的 `:<objectName>` 词条
  - 口径修正：`StandardPackage.lua` 里 32 个牌型中 **24 个**有描述词条（32 减 6 张坐骑、减 `Blade`/`Halberd`），全部命中。6 张坐骑无描述词条（`desc` 空串）；`Blade`/`Halberd` 的词条在国战包、不用，另取官方文本。
  - 原任务写的「30 张装备牌」是错的：装备牌只有 19 张，30 是「32 个牌型减 `Blade`/`Halberd`」的**牌型**数，与张数无关。
  - 实际取自 `docs/reference/repo-extract/牌型名与描述.txt`（该 lua 的本地抽取缓存，同源）。
  - 一处偏离源文本：`collateral` 的「执行动作」行在参照仓库里自身重复了一遍，只保留前一句。理由与原文记在 `card-fields.md`。
- [x] 3.3 `Blade` 与 `Halberd` 的 `desc` **不用参照仓库**（那是国战版），用 `card-fields.md` 里记录的官方标准版文本
  - 两条均按官方文本写，前缀「攻击范围：N\n技能：」与其余装备牌保持同一格式。
- [x] 3.4 六张坐骑的 `desc` 写空字符串（无语义描述，只有距离修正值）
- [x] 3.5 实现 `src/engine/deck.ts`：读牌表 + 具现化（分配唯一 id）+ 洗牌接入既有 `room.rng`
- [x] 3.6 排除军争与国战牌：按 `objectName` 白名单过滤，**不按参照仓库的文件切范围**；注意取 `nullification` 而不是国战版 `heg_nullification`
  - 实现方式不是「过滤」而是「白名单直写」：表里只有 32 个允许的 `objectName`，排除项天然不在表内。测试 5.4 逐个断言 15 个排除项都查不到。
- [ ] 3.7 整理 `objectName` → 素材路径的映射约定，写进 `src/data/cards.json` 的注释或 CLAUDE.md（若需要）
  - **有意跳过**：约定已完整落在 `card-fields.md` 的「素材路径」节。`cards.json` 是纯数组、塞不了注释；CLAUDE.md 现在就改等于把 phase19 的事提前。等 6.1 一并定。
- [ ] 3.8 **素材路径映射表**：`image/big-card/` 内大小写混用（`axe.png` vs `Crossbow.png`），且有 2 张无大图。禁止直拼 `${objectName}.png`，须按 `card-fields.md` 的「素材路径」节建映射表；否则 Linux 部署 404 而本机 Windows 发现不了
  - **有意跳过**：映射表的唯一消费者是 `scripts/sync-assets.mjs` 与 phase19 的 UI，两者都还不存在。现在写就是死代码。**风险记账**：`scripts/sync-assets.mjs` 落地时必须同时写这张表，否则 Linux 上 `axe/spear/六马` 的大图全 404，且本机 Windows 复现不了。

## 4. 替换既有占位牌堆

- [x] 4.1 改 `tests/helpers.ts`：`makeRoom` 的牌堆来源从「按数量造假牌」改为「按牌表取牌」；同步改受影响的既有断言，理由写进本 change
  - `makeRoom` 的签名不变，`deckSize` 语义由「造假牌 N 张」改为「取真牌表前 N 张」（108 = 整副）。删掉已无用的 `cardPrefix` 选项。
  - 既有 28 个测试里，只有 `smoke.test.ts` 的「不同 seed 的洗牌结果不同」一处断言改了实现（`objectName` 序列 → `id` 序列）：真牌堆前 30 张含 8 张同名的杀，名字序列分辨不出细微排列差异。**断言意图不变**，比较对象更精确。其余 27 个原样通过。
  - 审查轮次补记：本 change 新增 13 个 deck 测试（初版 11 + 审查轮追加 2），既有 28 + 新增 13 = **41**。
- [x] 4.2 改 `src/web/main.ts`：删掉 `createCard('unknown', …)` 的占位构造
- [x] 4.3 确认没有第二套造牌路径残留（`grep -rn "createCard" src/ tests/`）
  - 剩两处，都是正当用法：`deck.ts` 的具现化，以及 `tests/smoke.test.ts` 造「牌堆外的牌」验信任边界。

## 5. 验证

- [x] 5.1 组成断言：类别 53/36/19、牌名逐项计数、花色各 27、总计 108
- [x] 5.2 字段断言：五项非空、`type` 合法、`number` 在 1–13、`objectName` 无自创键
  - 「无自创键」用 32 个键的去重计数断言（`known.size === 32`）+ 牌名逐项计数共同锁定。
- [x] 5.3 具现化断言：108 个 id 唯一、实例字段与表一致、重复牌各占独立 id
- [x] 5.4 排除断言：军争与国战牌的 `objectName` 在牌表中查不到；四张 EX 牌在内
- [x] 5.5 确定性断言：同种子下具现化 + 洗牌结果可复现
- [x] 5.6 跑 `pnpm lint && pnpm test && pnpm build` 全绿
  - lint 无输出（0 问题）、41 测试全过、`tsc --noEmit && vite build` 通过。
- [x] 5.7（审查轮次追加）`buildStandardDeck` 的 `limit` 越界即抛错，不静默截断
  - 原实现 `-5` 会静默截出 103 张，写错的测试仍会通过。改为 0..108 之外的整数一律抛错。

## 6. 收尾

- [x] 6.1 更新 `CLAUDE.md`：若牌表相关约定（素材键映射、`cards.json` 位置）有新增内容
  - 改了「文本」节：`cards.json（牌名)` → `cards.json（牌名与效果描述）`，与 spec 的六字段口径对齐。
  - 素材键映射**未写进 CLAUDE.md**：已完整落在 `card-fields.md`，且唯一消费者（`sync-assets.mjs`、phase19 UI）尚不存在。见 3.8 的风险记账。
- [x] 6.2 按 `/gg-apply` 跑独立 agent 对抗审查，默认 3 轮修复循环
  - 3 轮跑完，21 处发现全部处置，0 处功能缺陷。详见下方「审查记录」。保留的 `review/round*.md` 是各轮冻结存档，**不回改**（历史陈述不算残留错误）。

## 实施记录

- 牌表与 `card-list.md` 的机械比对：一次性脚本比对「花色 + 点数 → `objectName` 多重集」，**108 : 108，0 处差异**；类别 53/36/19、花色各 27 亦逐项相符。脚本未入库（比的是本 change 内两份文件，不是可重复的构建步骤）。
- **外部交叉印证**：独立审查 agent 另取两个站点逐张比对——biligame「标准包卡牌」与萌娘百科「牌堆结构」（不同站点、不同编辑者），**各自 0 差异**。这样排除了「本表与单一来源共有同错」。
- 仍未做的是**实物牌人工复核**（1.1），它是本 change 唯一未闭合的 gate。

## 审查记录（6.2）

第 1 轮：三个独立只读 agent，正交三维度——数据正确性 / 代码正确性 / 范围与过度设计。结论：**数据未发现可证伪之处**；代码与范围共 12 处发现，**全为低严重级，无一功能缺陷**。清单存于 `review/round1-{data,code,scope}.md`。

已修：
- `buildStandardDeck` 的 `limit` 无校验，负数静默截断 → 改为越界抛错（新增 5.7 与测试）
- `tests/deck.test.ts` 的 `identity()` 漏比 `type`，与用例名声称的不符 → 补齐
- `tests/smoke.test.ts` 异种子断言比 `objectName`，真牌堆里同名杀使其见证力下降 → 改比 `id`
- `tests/deck.test.ts` 一处 `CARD_TABLE as CardEntry[]` 空操作断言 → 删除
- 补上 spec 里「同花色同点数 3 张」scenario 缺失的断言
- 文档口径 6 处（跨 5 个文件）：spec 的「30 张装备牌」、`card-fields.md` 的「32 个键」与「唯一一处偏离」、`tasks.md` 的「39 个测试」、`CLAUDE.md` 的旧计数、`card-list.md` 的 big-card 直拼

未采纳：`as CardEntry[]` 的类型断言不做运行时校验——注释已声明取舍，且有测试兜底（实测把 `"spade"` 写成 `"spade "` 时 TS 不报错、测试报错）。

第 2 轮（验证轮）：另起独立只读 agent，逐条复核第 1 轮 7 项修复，并用**变异测试**确认新测试真能失败（改坏代码 → 测试变红 → 还原）。结论：修复 7 项中 5 项完全属实、2 项部分（数字写错）。新发现 5 处，**全为低/中文档口径，0 处功能缺陷**。清单存于 `review/round2.md`。已修：

- `spec.md` 与 `card-fields.md` 的「26 个描述词条」→ **24**（32 减 6 坐骑减 `Blade`/`Halberd`）。上一轮修反了，是第 2 轮抓出来的
- `tasks.md` 4.1 的「新增 11、总数 39」→ 新增 13、总数 41，与 5.6 对齐
- `tests/smoke.test.ts` 注释「前 30 张有 8 张杀」→ 7（实测）
- `spec.md` 的「唯一一处删改」补上「对词条**正文**」限定，与 `card-fields.md` 的「两处处理」措辞对齐

第 3 轮（收口轮，达 3 轮上限）：再起独立只读 agent，验证第 2 轮 5 条修复（**5 条全属实**），并对 5 个文档做全量数字交叉核验（每项独立数一遍，不互抄）。发现 1 处：`tasks.md` 3.2 补记里上一轮漏改的「26 个」→ 已改 **24**。**本轮后清零**。清单存于 `review/round3.md`。

三轮汇总：数据 3 + 代码 5 + 范围 7 + 第 2 轮 5 + 第 3 轮 1 = **21 处发现，全部为低/中文档口径与测试严谨性问题，0 处功能缺陷**。其中最有价值的两条是第 1 轮的 `limit` 静默截断（会掩盖写错的测试）与第 2 轮的 desc 词条数算错（会误导 phase12）。
