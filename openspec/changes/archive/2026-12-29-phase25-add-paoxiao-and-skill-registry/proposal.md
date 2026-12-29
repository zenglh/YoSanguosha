# Proposal

## Why

owner 实机反馈（2026-12-29）：

> 余下46将白板？不是说要都补齐所有技能吗？刚看到张飞的技能也不生效，只能出一次杀，张飞的技能是回合内可以出多张杀的才对。

核对结果：

1. `src/data/generals.json` 只有马超设了 `skills` 数组，张飞 `zhangfei` 没有绑定任何技能；`src/data/skills.json` 没有 `paoxiao`。
2. `src/engine/general-skills.ts` 的工厂表只有 `mashu`、`tieqi`，参照仓库 `Paoxiao`（`standard-shu-generals.cpp:133-147`，`TargetModSkill`，`getResidueNum` 对拥有 `paoxiao` 的来源返回 1000）从未接入。
3. 出杀次数上限只有 `Room.correctSlashLimit` 汇总 `slashLimitExtra`，其中唯一提供者是装备技能诸葛连弩（`equipment-skills.ts` 的 `crossbow` 返回 99）；张飞没有额外值，所以 `Player.canSlash` 与 `Slash.isAvailable` 均按「出牌阶段限一次」拒绝第二张【杀】。
4. 顺带核对「响应/打出【杀】不占出牌阶段使用次数」：`respondCard`（决斗/南蛮/借刀回应/丈八蛇矛响应）不写历史，但 `useCard` 里凡 `phase === Play` 且非连弩豁免就 `addHistory`，未区分 `CardUseReason.ResponseUse`（借刀迫使、青龙偃月刀追刀、无懈等）——普通将若在出牌阶段内被追刀会虚增计数；本轮一并收紧为「只有主动使用（非 Response/ResponseUse）才写历史」。

本次是「补齐全体武将技能」的**紧急首批**：只实装张飞【咆哮】并验证通用技能注册/加载/摘要链路；其余 45 将（以及四主公将的非主公技能）未动，等后续批次。

## What Changes

- **数据**：`src/data/skills.json` 追加 `paoxiao`（咆哮，描述 `锁定技，你使用【杀】无次数限制。`：参照 worktree Lua 无前缀、biligame 经典带「锁定技」前缀，按项目官方经典口径取带前缀版本）；`src/data/generals.json` 张飞条目加 `"skills": ["paoxiao"]`。沿用 phase24 已有的 `GeneralEntry.skills?: readonly string[]` 字段，无需扩类型。
- **引擎（通用武将技能注册/加载）**：`src/engine/general-skills.ts` 新增按持有者闭包的 `paoxiao(owner)` 并注册进 `FACTORIES`；`grantGeneralSkills` / `landGeneral` 的通用加载链路不变（选中即授、不看身份、已有同名不重复、未知 key 抛错）。不新增引擎分支、不改 `rng.ts`/`Player.canSlash`/`Room.correctSlashLimit`。
- **规则通道复用**：`paoxiao` 与诸葛连弩共用 `TriggerSkill.slashLimitExtra` 钩子：持有者是张飞本人时返回 `1000`（参照 `Paoxiao::getResidueNum`），否则 0；`Room.correctSlashLimit` 累加，张飞与连弩同时装备为 `1000 + 99 = 1099`。张飞在任何身份、人类/AI、2–8 人局都无限出杀；其他武将仍每出牌阶段一次（或连弩 99）；张飞阵亡不把技能转给他人。出牌阶段无限次是规则层判据（`Player.canSlash`、`Slash.isAvailable`、`Room.usableCardsOf`、`playPhase` 每轮重算候选），不是只改 UI。
- **次数历史边界**：`src/engine/card-use.ts` 仅当用牌原因不是 `CardUseReason.ResponseUse` / `CardUseReason.Response` 时才写历史（含连弩豁免日志）；`Player.addHistory` 仍只在 `Phase.Play` 生效。因此主动出【杀】计数、响应/打出/被迫的【杀】不计数、回合外不计数、回合结束清空新回合恢复。连弩既有「只记第一张、后续豁免」口径不变。
- **AI**：不改 `src/ai/ai-agent.ts`。`playPhase` 每轮用最新 `room.usableCardsOf(player)` 询问，AI 每次选当前得分最高的候选：张飞可连续出多张；被【闪】后仍继续；用完/无合法目标返回 `null` 停止；普通 AI 仍只会出一张。用真实 `AiAgent` 受控引擎测试证明。
- **人类 UI 与日志**：不改 `src/web/{main,table,human-agent,request,log}.ts`。`names.ts` 注释补咆哮；`skillLabel('paoxiao')` 经 `skills.json` 自动得「咆哮」，`GameStart` 摘要显示张飞「已实装技能：咆哮」，马超仍「马术、铁骑」，其余白板如实标注；锁定技静默，不每次出杀刷技能行/英文键；真实出牌日志两张【杀】各有使用行与伤害行。浏览器真实点击验证第二张【杀】仍可选可确认、普通将第二张变灰且点击无效。
- **规范与文档**：新增本 change；同步主 spec `rules/general-selection` 与 phase24 active delta（含 `skills/general` 绑定要求更新）、phase23 active delta 的实现技能措辞；新增决策档 `docs/decisions/20261229-张飞咆哮与通用技能扩展.md`；更新 `CLAUDE.md`、`docs/里程碑清单.md`；`docs/decisions/20261228-武将池精简与马超技能.md` 文末追加；`docs/bug-log.md` 追加 B-17。

## Capabilities

### Modified Capabilities

- `skills/general`：在 phase24 的通用绑定/授予与马超技能之外，追加张飞【咆哮】的行为、边界、AI 与日志要求（phase24 尚未归档，主 spec 由该 active delta 首次建立，故本 change 对 `skills/general` 的增量为 `ADDED Requirements`，要求名与 phase24 不冲突）。
- `rules/general-selection`：主 spec 与 active delta 同步为当前 51 将中张飞绑定 `paoxiao`、马超绑定 `mashu/tieqi`，其余 49 将不设 `skills`。

## Impact

- 数据：`src/data/generals.json`（张飞加 `skills`）、`src/data/skills.json`（追加 `paoxiao`）。
- 引擎：`src/engine/general-skills.ts`（新增 `paoxiao` 工厂 + 注册常量）、`src/engine/card-use.ts`（次数历史只记主动使用）；`src/engine/general.ts`、`src/web/names.ts` 仅注释。
- 测试：新增 `tests/paoxiao.test.ts`（16 例）、`tests/paoxiao-ui.test.ts`（3 例）；更新 `tests/general.test.ts`、`tests/standard-data.test.ts`、`tests/lord-skills.test.ts`、`tests/machao-skills.test.ts`、`tests/machao-ui.test.ts`（把原先把张飞当「白板对照」的两处改为吕布，并补咆哮新事实断言；不弱化原断言）。
- 证据：`tmp/paoxiao/`（种子搜索探针、真实浏览器脚本、截图、DOM/剪贴板/导出 txt、`test-report.json`）。
- 依赖：不新增。不 commit/push/reset，不碰参照仓库，不改 owner 的 5173。

## Non-Goals

- 不实现张飞以外的任何武将技能；不宣称 51 将或 46 将已补齐；不实现技能模板化（ViewAsSkill/Masochism 等）、不实现装备/军争/技能 AI 价值表。
- 不修改参照仓库；不改变马超、四主公技、装备技能既有行为（除上述响应/被迫用牌不计次的通用口径收紧）。
- 不改 `src/engine/rng.ts`、存档/回放/联机、不新增依赖。
