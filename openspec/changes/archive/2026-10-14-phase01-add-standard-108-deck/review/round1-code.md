# 第 1 轮审查：代码正确性、边界与回归

审查对象：`phase01-add-standard-108-deck`（新增 `src/engine/deck.ts`、`src/data/cards.json`；改 `index.ts` / `room.ts` 注释 / `web/main.ts` / `tests/helpers.ts` / `tsconfig.json`；新增 `tests/deck.test.ts`）。

方法：读源码 + spec/tasks 作权威依据；实测 `pnpm lint`（0 问题）、`pnpm test`（39 通过）、`pnpm build`（通过）；对确定性/id/边界做临时实验（临时文件已删，`cards.json` 改动已还原，md5 `31af7c564f80dcf4cad9a4eb90458a19` 比对一致）。

结论：**未发现功能性缺陷**。确定性与 id 分配无问题，引擎边界与循环依赖干净。发现 5 处问题，均为**测试覆盖/断言不精确**（3 处）与**文档与数据不符 / 未校验的类型断言**（2 处）。

---

## 先排除的（实测证明无问题）

- **确定性 / 牌表污染（应查项 1）**：`CARD_TABLE.slice(0, limit).map(...)` 产生两个新数组，`rng.shuffle` 只原地重排 **map 后的数组**，`CARD_TABLE` 未被触及。实验：调用 `buildStandardDeck` 两次前后对 `CARD_TABLE` 做快照，逐个 `suit/number/objectName` 串相等 → **无污染**。
- **id 分配（应查项 2）**：同一 `Room` 连调两次 → id 为 1–108 与 109–216，**108×2 个 id 全互异**。`nextCardId` 为 `number`，无溢出风险（2^53 上限）。
- **引擎边界（应查项 6）**：`npx eslint src/engine src/ai --max-warnings=0` 退出码 0；`deck.ts` 只 import `../data/cards.json` 与 `./room`(type)/`./types`，无浏览器 API、无 `Math.random`、无 `src/web` import。
- **循环依赖（应查项 7）**：`deck.ts:2` 是 `import type { Room }`，`verbatimModuleSyntax` 下运行时被擦除；`index.ts` 同时导出两者不构成运行时环。`pnpm build` 通过佐证。
- **回归（应查项 5）**：`trigger.test.ts`（`deckSize=0`，空牌堆语义未变）与 `rng.test.ts`（不碰 `makeRoom`）**未受影响**；`smoke.test.ts` 全部断言的真值不依赖牌的具体身份，换成真牌后语义不变，实测通过。仅一处见证力下降，见发现 5。

---

## 发现清单

- `src/engine/deck.ts:33-34`: 低: `limit` 无任何校验。实测 `limit=0`→0 张、`limit=-5`→**103 张**（从尾部截断，静默）、`limit=2.5`→2 张（静默截断）、`limit=NaN`→0 张、`limit=500`→108。负数/非整数不会报错而是「取前大部分牌」，测试里一个算错的负 `deckSize` 会静默拿到接近整副的牌堆却仍通过。修复：入口加 `if (!Number.isInteger(limit) || limit < 0) throw new Error(...)`，或改用 `Math.max(0, Math.trunc(limit))`。

- `tests/deck.test.ts:14`（`identity`）与 `tests/deck.test.ts:151`（用例名）: 低: 用例名是「实例的 objectName/suit/number/**type** 与牌表逐项一致」，但 `identity()` 只拼 `suit/number/objectName`，**没有比较 `type`**；spec「实例字段与表一致」明确要求含 `type` 四项。当前断言无法抓「`createCard` 传错 type」这类错误。修复：`identity` 把 `type` 拼进去，或删掉用例名里的 `type`。

- `tests/smoke.test.ts:20-26`: 低: 「不同 seed 的洗牌结果不同」改为比较 `objectName` 数组后，见证力下降。`makeRoom(…,30)` 取牌表前 30 张（全是黑桃），其中含 **8 张同名 `slash`**，比较对象从旧版的「30 个互异标签的排列」变成「含 8 个重复项的排列」。断言仍成立、仍能抓常见洗牌错误，但弱于旧版。修复：改比 `c.id`（id 唯一，不受同名影响）或 `${c.suit}/${c.number}`。

- `src/data/cards.json`（全部 `desc` 字段）+ `openspec/changes/.../card-fields.md:40` + `tasks.md:26`: 低: `desc` 不是所引参照仓库 `:objectName` 词条的逐字副本——32 个词条开头的类型行（`基本牌` / `锦囊牌` / `装备牌·武器` / `装备牌·防具`）在 `cards.json` 里被统一删掉了，而 `card-fields.md:40` 声称「这是本表**唯一**不逐字照抄参照仓库的地方」（指 collateral）。证据：`D:\GitRepository\QSanguosha\lang\zh_CN\Package\StandardPackage.lua:7` 的 `:slash` = `"基本牌\n\n使用时机：出牌阶段限一次。…"`，而 `cards.json:15` 的 `desc` = `"使用时机：出牌阶段限一次。…"`；本地抽取缓存 `docs/reference/repo-extract/牌型名与描述.txt:7-11` 同样含该类型行。spec 对 `desc` 的格式枚举（使用时机/使用目标/作用效果/攻击范围/技能）不含类型行，故**数据本身可接受**（类型已由 `type` 字段承载），问题在于「唯一偏离」的声明不实、与 spec「描述取自参照仓库对应词条」场景存在口径差。修复：在 `card-fields.md` 记明「统一去掉词首类型行」为另一处偏离，或把该行补回。

- `src/engine/deck.ts:26`: 低: `rawCards as CardEntry[]` 断言对 `suit`/`type` 不做任何校验（注释已声明由测试兜底）。实测把 `cards.json` 第一条 `"suit": "spade"` 改成 `"spade "` 后 `npx tsc --noEmit` **零报错**，只有运行时用例抓到（`tests/deck.test.ts:92` 花色白名单 + `:34` 花色计数，2 条失败）。即：TS 拦不住，生产构建无校验，`desc` 内容更是 TS 与测试都不验。当前有测试覆盖常见错值（花色/类型/点数/牌名计数），属已记录的取舍；若要提升，可在模块加载时做一次性白名单校验，或让 `cards.json` 走带类型的 `satisfies` 校验。

---

## 应查项 8（deck.test.ts 内部质量）核验

10 条用例逐条读：无恒真断言。`countBy` 组成/花色/牌名计数、字段白名单（`:92-93` 实际抓到上面那条花色错值）、坐骑 `?.desc === ''`（objectName 拼错会 `undefined` 而失败）、EX 存在性、id 唯一、实例与表一致，均有实际见证力。两处小问题：

- `:163-172`（「同种子…可复现」）在功能上与 `tests/rng.test.ts:41`（shuffle 可复现）重叠——它比的是 id 序列，而 id 是按牌表下标先分配、再被同一 shuffle 重排，因此实际只在复测 `rng.shuffle` 的确定性。非空洞，冗余度可接受。
- 用例名含 `type` 而实际未比 `type`，见发现 2。
