# Tasks

> 每组自带测试；技术决定见 `design.md`（D1–D9），口径与取舍见 `docs/decisions/20261228-武将池精简与马超技能.md`。

## 1. 规范先行

- [x] 1.1 决策档 `docs/decisions/20261228-武将池精简与马超技能.md`（含三项根因、口径、证据与剩余风险）
- [x] 1.2 本 change 的 proposal / design / tasks / specs 增量（`app/session-seed`、`skills/general`、`rules/general-selection`）
- [x] 1.3 同步主 spec `rules/general-selection` 与 phase23 active delta（防止归档回退 60 将/只有主公技的旧文本）
- [x] 1.4 历史决策档文末追加、`docs/bug-log.md` 追加 B-14～B-16、`CLAUDE.md` 与 `docs/里程碑清单.md` 更新

## 2. 默认随机种子（app/session-seed）

- [x] 2.1 新增 `src/web/seed.ts`：`resolveSeed` / `newSeed`，Web Crypto uint32 正整数（0→1），极端时间回退；显式有限数值原样返回（含 0）
- [x] 2.2 `src/web/main.ts` 改用 `resolveSeed(window.location.search)`；`room.rng`/`src/engine/rng.ts` 不动；日志种子行、复制、导出、导出文件名沿用
- [x] 2.3 `tests/default-seed.test.ts`：显式 seed 确定且不碰随机源；缺省/空/非法随机；范围/唯一性；crypto 缺失回退；getRandomValues 抛错也回退不抛错（审查修复补 1 例）
- [x] 2.4 浏览器证据 `tmp/phase24/evidence/random-pool-summary.json`：无 seed 连续 reload 10 次种子两两不同、候选集合 10 种、先手两座位都出现；`?seed=0` 两次候选/开局逐条一致；console 0 错
- [x] 2.5 浏览器证据 `tmp/phase24/evidence/machao-seed148-invoke/`：`exportCheck` 显示 DOM/剪贴板/导出 txt 逐行一致且含种子行与铁骑行

## 3. 将池精简为 51（rules/general-selection）

- [x] 3.1 `src/data/generals.json` 删除 `yuejin` `ganfuren` `dingfeng` `mateng` `kongrong` `jiling` `tianfeng` `panfeng` `zoushi` 九条；核实魏 14/蜀 14/吴 14/群 9 共 51；体力 3×22、4×29；女性 8
- [x] 3.2 候选池继续全池 51 经 `room.rng` 随机，`selectGenerals` 不改、不缩池不加白名单
- [x] 3.3 更新 `tests/general.test.ts`（EXPECTED 51 条、四国 14/14/14/9、被删 9 人、体力/女性、技能绑定、全池 60 种子覆盖 51、人比将多时 51/20=2 张）
- [x] 3.4 更新 `tests/standard-data.test.ts`（CLASSIC_25 + FENGHUOLINSHAN_26 = 51、REMOVED_9 不存在、张角保留、于吉等不补、经典 25 属性、skills.json 6 条与马超绑定）；`tests/lord-skills.test.ts` 的 skills.json 断言同步
- [x] 3.5 文档/注释/spec 中现行 60/15×4/65 口径改为 51（历史决策只追加）

## 4. 马超：马术 + 铁骑（skills/general）

- [x] 4.1 数据：`GeneralEntry.skills?`；马超 `skills: ["mashu","tieqi"]`；`skills.json` 追加 mashu/tieqi 官方经典描述；`names.ts` 中文映射与注释
- [x] 4.2 引擎 `src/engine/general-skills.ts`：闭包工厂 `mashu`（distanceCorrect 仅 from 持有者 -1）、`tieqi`（TargetChosen、仅持有者使用的【杀】且有目标、逐目标 askForSkillInvoke + judge reason tieqi `.|red` good → 记入 `use.extras.noJink`）；`grantGeneralSkills` 在 `landGeneral` 授予；未知 key 抛错
- [x] 4.3 `UseExtras.noJink`；`cards/basic.ts` 【杀】结算命中铁骑的目标在引擎层跳过 `respondCard` 并如实通知跳过求闪；未命中/未发动原路径不变
- [x] 4.4 AI `askForSkillInvoke('tieqi', {target})`：明确友方不发动，敌方/未知发动；其余 AI 行为不动
- [x] 4.5 Web `askText`：人类马超横幅含【铁骑】/目标/确定发动/取消不发动与倒计时；AI 等待态；铁骑交互复用现有 `SkillInvokeAsked` 链路，未新增对 main 呈现逻辑与 table/human-agent 的改动（main.ts 本轮只改默认种子解析与终局揭晓副标题的实际 maxHp）
- [x] 4.6 严格日志 `log.ts`：`describeJudge` tieqi（红色命中/黑色未命中）；`skillUsed` 发动/命中/未命中/跳过求闪四态；`skillDeclined` 对 tieqi 不成行；开局摘要显示「马术、铁骑」
- [x] 4.7 `tests/machao-skills.test.ts`：马术方向/下限/坐骑/武器/AI 与脚本 Agent；铁骑 ♥♦ 红判封真实【闪】与八卦阵虚拟【闪】、♠♣ 黑判正常出【闪】、八卦阵黑判仍可判红、放弃不判定、AI 马超对敌红黑、AI 对友方不发动、他人杀马超不触发、非马超杀/决斗无懈不受影响、丈八虚杀触发、方天多目标只封红判与逐目标独立决定
- [x] 4.8 `tests/machao-ui.test.ts`：中文名、开局摘要、describeJudge 四花色、JudgeFinished、SkillUsed 四态、SkillDeclined 不成行、askText 人类/等待、真实引擎日志序列（红/黑/不发动）、终局揭晓副标题用实际 maxHp（审查修复补 1 例）
- [x] 4.9 浏览器证据（独立端口 5188，真实 Chromium 点击）：
  - 红判命中：`tmp/phase24/evidence/machao-seed148-invoke/`（种子 148 人类选马超→出【杀】♥10→横幅→点确定→浮层 `【杀】♥J → 红色，铁骑命中`→命中/跳过求闪/伤害 4→3；另 seed26 ♦4、seed34 ♥K、seed74 ♦A、seed131 ♥Q 也命中）
  - 黑判未命中：`tmp/phase24/evidence/machao-seed13-invoke/`（♣K 黑色未命中→电脑1 打出【闪】♥2 抵消）
  - 拒绝发动：`tmp/phase24/evidence/machao-seed13-decline/`（点取消→无判定浮层、无铁骑战斗行、电脑1 打出【闪】♥2）

## 5. 验收

- [x] 5.1 `pnpm lint` 干净
- [x] 5.2 `pnpm test` 全过（42 文件 907 用例；基线 39 文件 857：初版新增三文件 41 例（6+23+12）+ general +3 + standard-data +4 = 净增 48 到 905；审查修复追加 default-seed 抛错回退 1 例与 machao-ui 终局揭晓 1 例 → 907）
- [x] 5.3 `pnpm build` 通过
- [x] 5.4 `openspec validate --strict` 相关 change 通过（最终实跑记录见交付报告）
- [x] 5.5 浏览器证据汇总写入 `tmp/phase24/README.md`；未停 owner 的 5173 服务、未 commit/push/reset、不碰参照仓库、不新增依赖

## 6. 审查修复（文档事实与低风险加固）

- [x] 6.1 决策档 seed148 候选改为实际 `马超、典韦、周泰、吕蒙、曹仁`；决策档/design 的 `main/table/human-agent` 表述改为「铁骑交互未新增对 main 呈现逻辑与 table/human-agent 的改动；main.ts 本轮只改默认种子解析与终局揭晓副标题实际 maxHp」
- [x] 6.2 `seed.ts` 给 `getRandomValues` 加 try/catch 走既有时间回退，补抛错回退测试；`scripts/sync-assets.mjs` 注释按 `generals.json` 当前 51 将动态；`tests/machao-ui.test.ts` 未发动用例名去掉「伤害结算」；决策档影响清单补 `event.ts` 仅注释、用例数写清 41+3+4=48（初版 905）及审查追加 2 例到 907
- [x] 6.3 `main.ts` 终局揭晓副标题用 `revealGeneralSub(player)`（实际 `player.maxHp`），补主公马超 5 体力断言
- [x] 6.4 `tmp/phase24/README.md` 证据说明按实际修正（decline 无 02 图、openingLogs 与 finalLogs、剪贴板原始 CRLF 与按行比较、seed0Identical 范围）；`browser_machao.py` 回填 openingLogs 条件与 clipboard 按字节写修正，已保存的 `clipboard.txt` 改为原始 CRLF
