# Tasks

> 每组自带测试。每组结束跑 `pnpm lint && pnpm test && pnpm build`。
> 技术决定见 `design.md`（D1–D5）。

## 1. 数据

- [x] 1.1 从参照仓库抽出 60 条武将的 **对照清单**（`objectName` / 中文名 / 势力 / 体力 / 性别），脚本或手工查询都放 `tmp/`（`eslint` 与 `.gitignore` 都已忽略）。**脚本只输出清单，不写 `src/data/`**。验证：清单里四国各 15 条
- [x] 1.2 人工抄成 `src/data/generals.json`（6 个字段，`lordSkill` 只给曹操/刘备/孙权/张角填）。验证：JSON 可解析、60 条
- [x] 1.3 数据对照用例（照 `tests/equipment.test.ts` 的机器化对照思路）：四国各 15；体力分布（3 体力的 26 个、5 体力的 2 个=关羽/吕布）；女性 10 个；`objectName` 不重复；四国各恰好一个有 `lordSkill`。验证：该用例绿
- [x] 1.4 **（审查 M2）逐条对照**：内联 60 行期望表（`tests/general.test.ts` 的 `EXPECTED`）与 `GENERAL_TABLE` 逐条 `toEqual`。理由：1.3 的集群不变量挡不住「成对互换」——把 `zhangliao` 的 4 体力与 `guojia` 的 3 体力对调，四项聚合统计全不变、全部绿。验证：注入该互换后 1.4 红、其余仍绿（实测），还原后 md5 回到 `8abc5aec…`

## 2. 读表与选将

- [x] 2.1 `src/engine/general.ts`：读表 + `generalOf(objectName)`（查不到返回 undefined）。验证：单测两条
- [x] 2.2 `selectGenerals(room, ...)`：**主公先选**（候选 5 张）、其余按座位各 4 张；候选从**未被选走**的池子里用 `room.rng` 抽；用 `Room.askForChoice` 问（选项是 `objectName`）。验证：单测四条（主公先且候选 5 / 其余各 4 / 选走的不再出现 / 同种子两次结果一致）
- [x] 2.3 落地：写 `generalId`/`kingdom`/`gender`/`maxHp`（`setHp` 同步设当前体力），主公再调 `applyLordBonus`。验证：单测四条（属性落位 / 主公体力上限比同将非主公多 1 / 武将数据里查得到 `lordSkill` / 非主公不加）
- [x] 2.4 池子不足时按剩余量给（每人至少 1 张）；**池子彻底空了才抛错**。验证：单测一条（20 人局，每人 3 张且都选到）
- [x] 2.5 `AiAgent` 的 `askForChoice` 是 `rng.pick(req.choices)` ✓ 会返回合法选项——**加一条用例钉住「AI 也能完成选将」**。验证：该用例绿
- [x] 2.6 `index.ts` 导出 `generalOf` / `selectGenerals` / 数据表。验证：从 `../src/engine` 能取到
- [x] 2.7 **（审查 M1）钉住「主公先选」**：2.2 的主公用例把主公放在 0 号位，而 `room.players` 按座位排序 → `general.ts` 的重排**恒等于不重排**，删掉它全部用例仍绿。补一条主公在 **1 号位**的用例，断言落在「**谁**被问」上（`pickAgent` 的回调改传 `asker`，`setup` 记录 `askedBy`），并把 2.2 里那句恒真的 `expect(room.players[0]?.role).toBe(Role.Lord)` 删掉。验证：删掉 `general.ts:60-62` 的重排后该用例红、2.2 仍绿（实测）

## 3. 收口

- [x] 3.1 全量闸门：`pnpm lint && pnpm test && pnpm build` 全绿
- [x] 3.2 确认既有测试全绿（本 change 不碰引擎既有路径，唯一共享面是 `tests/helpers.ts`）
- [x] 3.3 确认 `src/engine/**` 与 `src/ai/**` 仍零浏览器 API、无 `Math.random`（选将的随机全走 `room.rng`）
- [ ] 3.4 手工验收：`pnpm dev`，**页面不报错、控制台无错**即达标——本 change 无 UI（选将界面归 `phase19`），跑不出「选将流程可见」的证据

## Workflow follow-up

- 按 `/gg-apply` 跑独立 agent 对抗式审查，默认 3 轮修复循环。**审查时重点核数据面**（60 条的体力/性别/势力逐条对参照）。
- 全部通过后 `/opsx:archive` 归档，产出 `rules/general-selection` 主 spec。

### 第 1 轮审查（2026-10-15）与修复

报告：`tmp/phase16-review.md`（快照 14:53）。结论「需修复后交付」——critical 0、major 2、minor 7。
数据面经审查者独立重抽，**60 条零差异**；两条 major 都是**回归网漏洞**，不是数据错误。

- **M1（已修，见 2.7）**：`general.ts:60-62` 的重排无测试覆盖。
- **M2（已修，见 1.4）**：`generals.json` 无逐条对照，1.3 原先「改错任一条会红」是过度承诺。
- **m2 / m3 / m6（已修）**：`spec.md` 三处与实现不一致——池子空了会抛错（不是「不抛错」）、「该角色的武将数据」（实现只有表查询、玩家身上没有该字段）、`lordSkill` 是可选字段（原写「有且只有这些字段」）。
- **m5（已修）**：`docs/decisions/20261012-M1变更切分与依赖顺序.md` 第 84 / 107 行仍写 `15 + 16` 合并，与同文件 M1c 表矛盾。已补文末「追加：`15` 与 `16` 拆回」并改掉两处。
- **m1（不修）**：`landGeneral` 导出零消费者，但 `src/engine/index.ts:20-21` 有明文约定「别因为暂时没人用就当死代码删掉」（公开面是给拿不到 `Room` 的调用方留的）。属已裁决口径，非缺陷。
- **m4（不修）**：`proposal.md` 的 Impact 把 `tests/helpers.ts` 归到本 change 名下，mtime 显示那是 phase15 加的；意思对、归位错，改它无收益。
- **m7**：见 3.4 的措辞。

修复后闸门：`pnpm lint` 干净、`pnpm test` **533 通过**（原 531 + 新增 2 条）、`pnpm build` 通过。
