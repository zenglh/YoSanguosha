# Review round1 — phase04 范围一致性审查

审查方式：只读。对照 `proposal.md` / `design.md` / `specs/engine/card-system/spec.md` / `tasks.md` 与实现。
闸门实测：`pnpm lint` 通过、`pnpm test` 244/244 通过、`pnpm build` 通过。

## 发现（8 处）

- `openspec/changes/phase04-add-card-defs-and-pattern/specs/engine/card-system/spec.md:154,159`: medium: 两个 Scenario 的示例表达式 `spade|5#heart` 与 `spade|5` 把花色名写进了**段0（牌名段）**，按 D3 与实现永远不会命中花色——示例与实现/测试矛盾。测试已悄悄改成 `.|spade|5#.|heart`。修：把 spec 示例改为 `.|spade|5#.|heart` / `.|spade|5`，或补一句「花色需留空牌名段」。
- `src/engine/player.ts:289`: medium: `removeCardLimitation` 不在 spec / `tasks.md` 要求内（5.1 只要「登记 / 清本回合 / 清全部」三项），当前唯一消费者是测试。修：确认 phase07 真需要「按表达式/按处理方式删除」，否则删掉，只留 `clearCardLimitation`。
- `src/engine/exp-pattern.ts:161`: low: `constructor(readonly source: string)` 的 `source` 字段全仓无读取点（`player.ts:296` 读的是 `CardLimitationRule.source`，另一个字段）。修：去掉 `readonly source` 参数属性，只保留缓存键在 `expPatternOf` 的 Map 里。
- `src/engine/index.ts:27`: low: `ExpClause` / `ExpFactor` 从公开入口导出，但无任何消费者 import（测试靠类型推断取 `f.kind`）。修：从 `index.ts` 移除这两条 type 导出（类型本身仍被内部使用，不是死代码）。
- `src/engine/index.ts:26` / `src/engine/exp-pattern.ts:185`: low: `matchExpPattern` 便利入口无生产消费者（仅测试）。`design.md` D2 未提它，`tasks.md` 4.1 只要求 `match`。修：删掉，phase05 直接 `expPatternOf(x).match(card)`。
- `src/engine/exp-pattern.ts:129`: low: 「只有牌名段能用 `+` 连词，否则抛错」是一条新增校验，`spec.md`/`design.md`/`proposal.md` 均未记载。属未记录的偏离。修：补进 proposal 偏离清单，或在 spec 里写明该限制。
- `CLAUDE.md:29-45`: low: 引擎文件清单**漏 `index.ts`**（唯一入口）。实际 18 个文件 vs 清单 17 条。修：补一行 `index.ts`。
- 测试覆盖缺口（`tests/card-def.test.ts`、`tests/exp-pattern.test.ts`）: low: 三条 spec 场景无对应断言：(a)「按牌型注册」的「不同花色点数共用同一份定义」——无两个实例共用的用例；(b)「逐候选判断」的「判定为纯函数（不修改任何状态）」——`targetFilter` 无纯度断言；(c)「缺省段视为通配」的「任意花色点数的【杀】都命中」——只有结构断言 `factors.length===1`，无「杀/红桃/13 仍命中」的匹配断言。修：各补一条。

## 未发现

- 无 `tasks.md` 之外的功能性多做（`CardEffectStruct` 三字段、`defaultCardDef`、注册表、`ExpPattern` 类均被实现或测试消费）。
- 闸门、引擎边界（零浏览器 API / 无 `Math.random`）、测试总数均属实。

## 不确定

- `tasks.md` 实施记录「phase03 的 187 个测试一条断言都没改」——仓库无 git，无法独立比对历史断言；仅能确认 187+57=244 的算术自洽（新三文件实测 57 条：card-def 11 + exp-pattern 31 + card-limitation 15）。
- `CLAUDE.md` 的「中文文本」段（`skills.json` / 32 牌型计数）似也被改动，但 `tasks.md` 的实施记录只提了「引擎文件清单 + `src/data` 那行」。计数本身核对属实（cards.json 实测 32 个 objectName：basic 3 / trick 12 / equip 17）。
