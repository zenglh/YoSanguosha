# 第 1 轮审查：范围（是否多做 / 漏做 / 过度设计 / 死代码）

审查对象：`phase01-add-standard-108-deck`。仓库无 commit，以工作区当前内容为 diff。

方法：读 tasks.md / proposal.md / spec.md 作权威依据；逐条核验 `[x]` 的产物；grep 消费者；
实测 `pnpm lint`（0 问题）、`pnpm test`（39 通过）、`pnpm exec tsc --noEmit`（通过）。

结论：**未发现「多做」或「死代码」**（导出面 / 参数 / 字段每个都有当前消费者，见下方核验）。
发现 6 处问题，全部为**文档准确性**（5 处）与**冗余断言**（1 处），无功能性缺陷。

---

## 发现清单

- `openspec/changes/phase01-add-standard-108-deck/spec.md:46`: 低: 计数错误——「基本牌、锦囊牌与
  **30 张装备牌**的描述取自参照仓库」。标准版装备牌只有 **19** 张；取自参照仓库的是**牌型键 30 个**
  （32 个 `objectName` 减去 `Blade`/`Halberd` 两张官方文本），不是「30 张装备牌」。此措辞会让
  phase12（装备）实现者误以为有 30 张装备描述可照抄。修复：改为「基本牌、锦囊牌与装备牌的描述
  共 30 个牌型键取自参照仓库（32 键中剔除 Blade/Halberd）」。

- `openspec/changes/phase01-add-standard-108-deck/tasks.md:24`: 低: 3.2 写「**30 张装备牌** + 基本牌 +
  锦囊牌的 desc 取自参照仓库」，与同段自述「已实测 **32 个键**全部命中」自相矛盾（30+3+12=45≠32）。
  修复：改为「32 个牌型键中的 30 个取自参照仓库」。

- `openspec/changes/phase01-add-standard-108-deck/tasks.md:42`: 低: 4.1 实施记录「全部 **39 个测试**
  原样通过」不精确。39 是**改动后含新增 11 个 deck 测试**的总数；「既有」为 28 个（39−11）。
  修复：改为「既有 28 个测试原样通过，新增 11 个」。

- `CLAUDE.md:60`: 低: 本次改动编辑了该行（`（牌名）` → `（牌名与效果描述）`），却未修正同一括号内
  的旧计数「4 张基本牌 + 9 张锦囊/装备名」，与本 change 刚确立的 108 张表冲突（基本牌型 3、锦囊名
  12、装备名 17）。属被本次改动波及的行。修复：一并更正，或明确标注为旧口径/指卡牌张数而非牌型数。

- `openspec/changes/phase01-add-standard-108-deck/card-list.md:104`: 低: 该行以直拼形式给出
  `image/big-card/<objectName>.png`，与 `card-fields.md`「`image/big-card/` — **不能直拼**」直接
  冲突（大小写混用 + 2 张缺图）。同一 change 内两份文档口径相反，phase19 实现者可能照此直拼。
  修复：card-list.md 该行加指向 card-fields.md「素材路径」节的说明，或删掉 big-card 直拼串。

- `tests/deck.test.ts:88`: 低: `const entries: CardEntry[] = CARD_TABLE as CardEntry[];` 是空操作
  断言（`CARD_TABLE` 已是 `readonly CardEntry[]`），且 `as` 把 `readonly` 丢掉。修复：删掉
  `as CardEntry[]`，或标为 `readonly CardEntry[]`。

- `spec.md:62-65`（scenario「同花色同点数可有多张」）: 低: 该 spec 场景要求「红桃 Q / 方块 Q /
  黑桃 2 / 梅花 2 各 3 张」无对应测试（deck.test.ts 只逐项断言 4 张 EX 在内，未断言这些位置恰好
  3 张）。修复：补一条分组计数断言，或该场景降级为说明。

---

## 「多做 / 过度设计 / 死代码」核验（均未发现）

- `src/engine/deck.ts` 导出面 = `CardEntry` + `CARD_TABLE` + `buildStandardDeck`，与 tasks 2.1 定案
  一致，无多余导出。刻意**未**做「按 `objectName` 取条目」（2.1 已声明），无死 API。
- `CardEntry` 六字段：`name` 当前无消费者（测试只读 `objectName`/`suit`/`number`/`type`/`desc`），
  但 **spec 强制六字段**，属需求而非「为将来准备」，保留合理。
- `buildStandardDeck(room, limit?)`：`limit` 有真实消费者（`tests/helpers.ts:54` 传 `deckSize`），
  非摆样子。
- `CARD_TABLE` / `CardEntry` 从 `index.ts` 导出：`tests/deck.test.ts` 是消费者，非死导出。
- `MakeRoomOptions`：`cardPrefix` 已删；仅剩 `turnLimit`，被 `tests/smoke.test.ts:100` 使用，非死字段。
- `room.ts` 改动为纯注释（2.2 声明属实），无顺带重构。
- `tsconfig.json` 仅加 `resolveJsonModule`（JSON import 必需）；`web/main.ts` 仅换牌堆来源 + import，
  无顺手改动；`tests/helpers.ts` 仅改牌堆来源与删 `cardPrefix`。
- 无第二套造牌路径：`grep createCard` 仅剩 `deck.ts`（具现化）与 `tests/smoke.test.ts:127`（信任边界），
  与 4.3 记录一致。

## 跳过项的正当性

- 3.7（素材路径约定入 CLAUDE.md）：约定已在 `card-fields.md`「素材路径」节，理由成立。
- 3.8（素材路径映射表）：唯一消费者 `scripts/sync-assets.mjs` 与 phase19 UI 均不存在——
  实测仓库无 `scripts/` 目录。当前写即死代码，**跳过成立**；风险已记账（须在 sync-assets 落地时同写）。
  但注意 `card-list.md:104` 仍留直拼串，见上方发现（口径应统一）。
