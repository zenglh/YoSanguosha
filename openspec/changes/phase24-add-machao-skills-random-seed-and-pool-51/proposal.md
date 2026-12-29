# Proposal

## Why

owner 实机反馈三项（2026-12-28 晚）：

> 目前还行，就是武将没有真随机？每次都是马超和庞德。然后马超杀对方后，没有主动发动技能的地方，马超是可以发动技能进行判定的。另外武将池可以精简掉，那些非标准，非风火林山的武将可以不要。

只读核对后的根因：

1. **默认种子固定**：`src/web/main.ts` 原先写 `const seed = Number(params.get('seed') ?? 1)`——不带 `seed` 参数时恒为 1，候选、先手每次相同；带 `?seed=0` 的链接更会固定复现。引擎 `room.rng` 的确定性没有错，错在入口把「没指定种子」当成 1。
2. **将池混入 9 名国战新增将**：`generals.json` 原 60 将 = 身份局经典标准 25 + 风火林山 26 + 国战标准版新增 9（乐进、甘夫人、丁奉、马腾、孔融、纪灵、田丰、潘凤、邹氏）。owner 只要标准与风火林山。
3. **马超是白板**：`generals.json` 只有 `lordSkill` 字段，没有一般武将技能绑定；引擎没有 `mashu` / `tieqi`；`cards/basic.ts` 的【杀】结算无条件向目标求【闪】；因此人类选到马超出【杀】后没有任何可点的发动入口，AI 也不会判定。

口径与取舍见 `docs/decisions/20261228-武将池精简与马超技能.md`。

## What Changes

- **默认随机种子**：新增 `src/web/seed.ts` 的 `resolveSeed(search)`：不带 `seed`（或空/非数值）时每次用 Web Crypto `crypto.getRandomValues` 取一个新的 uint32 正整数（极端无 crypto 或 getRandomValues 抛错时才退到时间异或，try/catch 兜底；审查修复）；显式 `?seed=<n>` 仍按数值原样使用、完全确定可复现（含 `?seed=0`）。`main.ts` 改用 `resolveSeed(window.location.search)`；日志开头种子行、导出 txt、导出文件名沿用 `seed`。`src/engine/rng.ts` 与 `room.rng` 的确定性语义不动；页面唯一开局入口就是模块加载，刷新无 seed 即新种子。
- **将池精简为 51 将**：`src/data/generals.json` 删除 9 条国战新增将，保留经典标准 25 + 风火林山 26（魏 14、蜀 14、吴 14、群 9）。候选池继续全部 51 将经 `room.rng` 随机，人机双方 1v1 各 5 候选、AI 随机选，不设主公白名单、不按势力或技能缩池。
- **马超：马术 + 铁骑**：
  - 数据：`generals.json` 马超条目加 `skills: ["mashu", "tieqi"]`；`skills.json` 追加 `mashu`（马术）与 `tieqi`（铁骑）的中文名与官方经典描述；`GeneralEntry` 加可选 `skills`。
  - 引擎：新增 `src/engine/general-skills.ts`（按持有者闭包造技能实例）与 `grantGeneralSkills`；`landGeneral` 在授予主公技之后按 `skills` 授予一般技能。`mashu` 走 `distanceCorrect` 钩子：仅 `from === 持有者` 返回 -1；`tieqi` 挂 `Event.TargetChosen`：仅持有者使用的【杀】（含丈八蛇矛虚拟【杀】）且有目标时触发，逐目标 `askForSkillInvoke`、发动则 `room.judge({who: owner, pattern: '.|red', good: true, reason: 'tieqi'})`，红判（♥/♦）把该目标记进这次用牌的 `use.extras.noJink`。`cards/basic.ts` 的【杀】结算读到 `noJink` 就在引擎层跳过 `respondCard` 求【闪】——真实手牌【闪】、八卦阵/丈八蛇矛等虚拟或装备【闪】、护驾代出与 AI 应答一起被封住。
  - AI：`askForSkillInvoke('tieqi', {target})` 对明确友方目标不发动，对敌方（1v1 唯一对手）与未知关系发动；红黑结果由引擎照常结算。
  - 人类交互：沿用 `askForSkillInvoke` → `Notify.SkillInvokeAsked` → `HumanAgent` → 现有横幅/确定/取消/倒计时；`src/web/request.ts` 的 `askText` 为铁骑给出清晰文案（目标、确定发动 / 取消不发动、红色则其不能使用【闪】）。
  - 日志：`src/web/log.ts` 的 `describeJudge` 认 `tieqi`（红色命中 / 黑色未命中）；开局摘要经 `skillLabel` 显示马超「已实装技能：马术、铁骑」；铁骑日志有发动技能行、判定行、命中/未命中结果行、因铁骑跳过求闪行；未发动不产生任何铁骑技能/判定/结果行。中文映射来自 `skills.json`，不出现 `tieqi`/`mashu` 英文键，不写隐藏信息。
- **规范与文档同步**：新增本 change、决策档、`bug-log` B-14～B-16；更新 `CLAUDE.md`、`docs/里程碑清单.md`、`openspec/specs/rules/general-selection/spec.md` 与 phase23 active delta 中的将池/技能实现边界表述；历史决策档只追加不改旧文。

## Capabilities

### New Capabilities

- `app/session-seed`：Web 开局默认随机种子（Web Crypto uint32 正整数）、显式 `?seed=<n>` 的可复现入口，以及日志/导出中的种子可见性。
- `skills/general`：已实装的一般武将技能的绑定与授予，以及马超的【马术】【铁骑】规则、人机交互与严格日志。

### Modified Capabilities

- `rules/general-selection`：武将元数据（51 将、可选 `skills` 字段）、选将流程（全池 51 随机不缩池）、选将落地（按 `skills` 授予一般技能并保持白板如实标注）。

## Impact

- 引擎：新增 `src/engine/general-skills.ts`；改 `src/engine/general.ts`、`src/engine/index.ts`、`src/engine/types.ts`（`UseExtras.noJink`）、`src/engine/cards/basic.ts`。`src/engine/rng.ts` 不改。
- AI：`src/ai/ai-agent.ts`（铁骑对友方不发动，其余行为不变）。
- Web：新增 `src/web/seed.ts`；改 `src/web/main.ts`、`src/web/request.ts`、`src/web/log.ts`、`src/web/names.ts`。
- 数据：`src/data/generals.json`（删 9 将、马超加 `skills`）、`src/data/skills.json`（追加 mashu、tieqi）。
- 测试：新增 `tests/default-seed.test.ts`、`tests/machao-skills.test.ts`、`tests/machao-ui.test.ts`；更新 `tests/general.test.ts`、`tests/standard-data.test.ts`、`tests/lord-skills.test.ts`。既有固定种子集成测未出现断言失败（它们断言的是收敛/顺序/复现等不变量，不钉具体武将与轨迹），未放宽任何断言。
- 文档：`CLAUDE.md`、`docs/里程碑清单.md`、`docs/bug-log.md`、`docs/decisions/20261228-武将池精简与马超技能.md`、两份 20261228 历史决策档与 `20261012-军争篇与风火林山的纳入时机.md` 文末追加、openspec 主 spec 与 phase23 delta 同步。
- 依赖：不新增。不 commit/push。真浏览器证据在 `tmp/phase24/evidence/`。

## Non-Goals

- **不扩 M2**：除马超（马术、铁骑）与既有四个主公技（护驾、激将、救援、黄天，仅主公身份）外，其余武将本轮仍为白板；不实现任何其他武将技能、不做技能模板化、不改 AI 身份推理。
- 不改 `src/engine/rng.ts` 的确定性语义、不给 `room.rng` 注入非确定性、不取消 `?seed=<n>` 固定种子入口。
- 不改牌堆 108 张、军争篇、装备/锦囊/基本牌其他结算。
- 不引入新依赖、不做联机/存档/回放界面。
