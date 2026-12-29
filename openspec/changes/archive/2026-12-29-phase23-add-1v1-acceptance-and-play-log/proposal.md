# Proposal

## Why

owner 修订了 M0 验收：先收缩到 **1v1 人机对抗**，从 5 个武将里选一个，系统随机先后手，双方起手 4 张、先手首回合摸 2 张，并用**严格出牌日志逐张核对卡牌效果**。

只读审计（`tmp/review-1v1-audit.md`）给出差距：2 人入口直接抛错、Web `?players=2` 被钳成 5 人；先手固定 0 号位；2 人候选是 5/4；主公出牌阶段 AI 会把反贼当「未知」从而桃救敌人、无懈自己的牌；护驾/激将/黄天向敌方 AI 要牌必得；AI 的【借刀杀人】在 1v1 恒为空放；日志只覆盖 10 类通知且缺花色点数、来源、属性、判定原因与结论、摸牌、回复、濒死、技能、牌的去向；`GameOver` 通知早于阵亡与回合结束，且终局后还会摸 3 张。

口径与取舍见 `docs/decisions/20261228-修订后M0的1v1人机验收口径.md`。

## What Changes

- **入口与规则**：`rolesFor(2)` 产出 `[主公, 反贼]`；`startSession` 在 2 人局用 `room.rng` 随机抽主公（主公先手），`Room.start()` 从主公起跑；5–8 人行为不变。Web `?players=2` 真正开 2 人局（默认人数改为 2）。
- **选将**：1v1 双方各 5 个候选；5–8 人仍为主公 5、其他 4。
- **1v1 AI 与主公技**：2 人且身份齐全时，AI 视唯一对手为敌方（不桃救、不无懈己牌、对敌加权）；护驾/激将/黄天/黄天要牌询问带受益者，AI 对敌方受益者拒绝，人类被问时横幅写清来源与受益者；【借刀杀人】多目标候选生成可补出使用者自己当挨打者，AI 不出无效或自伤的借刀；丈八蛇矛仍只留人类验证。
- **终局时序**：胜负判定只记胜方，`Notify.GameOver` 延后到本回合 `TurnEnd` 之后；1v1 终局后不再发击杀奖励、不再摸牌。
- **严格出牌日志**：扩展 `Notify`（回复体力、濒死/脱离、无懈抵消对象、选牌/二选一结果、技能发动/放弃、牌的获得与交出、五谷亮牌、装备变更、延时锦囊置入/传递/结算、阶段跳过、伤害防止、出牌/要牌放弃）；新增纯函数模块 `src/web/log.ts` 产出结构化 `LogEntry[]`，按玩家可见口径脱敏；`main.ts` 接入并在现有日志区显示，支持复制与导出 txt；界面残留英文/拼音键改为中文映射。
- **规范同步**：决策档、OpenSpec change、`CLAUDE.md` 里程碑表、`docs/bug-log.md` 追加。

## Capabilities

### New Capabilities

- `app/one-vs-one`：1v1 人机局的身份、随机先手、候选数与起手规则。
- `ui/play-log`：玩家可见的结构化出牌日志（内容、脱敏、复制/导出、终局顺序）。

### Modified Capabilities

- `rules/identity-mode`：身份分配表（增 2 人档）、击杀奖惩（1v1 终局不摸牌）、胜负通知时机。
- `rules/general-selection`：1v1 双方候选各 5。
- `skills/lord`：护驾/激将/黄天要牌询问带受益者，AI 对敌方受益者拒绝，人类横幅写清来源与受益者。

## Impact

- 引擎：`src/engine/{presenter,types,agent,identity,session,room,general,damage,dying,phase,card-use,card-moves,judge,equipment-skills,lord-skills}.ts`、`src/engine/cards/{basic,tricks,equips}.ts`
- AI：`src/ai/ai-agent.ts`
- Web：新增 `src/web/{names,log}.ts`；改 `src/web/{main,request,answer,table,human-agent,style.css}`
- 测试：新增 `tests/one-vs-one.test.ts`、`tests/play-log.test.ts`、`tests/helpers-1v1.test.ts`（或并入前者）
- 依赖：不新增。不 commit/push。

## Non-Goals

- M2 其余武将技能（除已实装的马超马术/铁骑、张飞咆哮与四个主公技外，本轮不大扩 M2）、AI 身份推理
- 军争篇、官方 1v1（KOF/新 1v1）专用规则
- 上帝视角调试日志、持久化存档、回放
