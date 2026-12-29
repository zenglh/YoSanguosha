# Tasks

> 每组自带测试。每组结束跑 `pnpm lint && pnpm test && pnpm build`，不允许红着进入下一组。
> 偏离清单见 `proposal.md`；技术决定见 `design.md`（D1–D6）。

## 1. 询问接口

- [x] 1.1 `agent.ts` 加 `UseCardRequest`（带候选与每张牌的合法目标）与 `UseCardAnswer`（牌 + 目标），`Agent` 加 `askForUseCard(player, req): Promise<UseCardAnswer | null>`。验证：类型检查通过
- [x] 1.2 `Room.askForUseCard`：走既有 `ask` 层（并发保护 + 通知），并**校验应答**——牌必须在候选里、目标必须在合法目标里，否则抛错。验证：单测三条（正常应答、牌不在候选抛错、目标不合法抛错）
- [x] 1.3 `AiAgent` 实现最小策略：取第一张候选、取它的第一个合法目标；无候选则放弃。验证：单测断言有候选时出牌、无候选时返回 `null`

## 2. 出牌循环

- [x] 2.1 `src/engine/play-phase.ts` 的 `playPhase(room, player)`：反复问直到放弃、玩家已不在场上时停止。验证：`tests/play-phase.test.ts` 三条（连续两次再放弃、一上来就放弃、问之间玩家离场）
- [x] 2.2 循环里出的牌走 `Room.useCard`（phase05 的主流程）。验证：单测断言用牌事件确实发出过
- [x] 2.3 `gamerule.ts` 的 Play 档接上循环。验证：跑一个回合，断言出牌阶段真的询问过

## 3. 计数与禁限的复位

- [x] 3.1 进入出牌阶段时清 `history`；退出时清。挂点在 `phase.ts` 的 `PhaseChanging`（to === Play）与 `PhaseEnd`（当前是 Play）。验证：单测两条
- [x] 3.2 **出牌阶段被跳过时，进入时的清空仍发生**。验证：造一个监听 `PhaseChanging` 把 `to` 改成别的阶段（或返回跳过）的技能，断言计数仍被清空
- [x] 3.3 回合结束时清本回合禁限、保留永久禁限。验证：单测一条
- [x] 3.4 删 `Player.usedSkillsThisTurn` 与其在 `Room.runTurn` 的清零。验证：全仓 grep 零引用；`pnpm test` 全绿

## 4. 收口验证

- [x] 4.1 全量闸门：`pnpm lint && pnpm test && pnpm build` 全绿
- [x] 4.2 **固定种子自对弈冒烟（`tests/smoke.test.ts`）通过**——本 change 让 AI 真的开始出牌，这是它第一次走到用牌路径，必须全绿
- [x] 4.3 核对 `proposal.md` 的 4 项偏离清单与 `design.md` 的 6 项决定；实施中若有改动同步更新
- [x] 4.4 确认 `src/engine/**` 仍零浏览器 API、无 `Math.random`、不 import `src/web/**`
- [x] 4.5 `pnpm dev` 起服务，看 M0 演示仍能跑完（AI 现在会出牌）

## Workflow follow-up

- 按 `/gg-apply` 跑独立 agent 对抗式审查，默认 3 轮修复循环。
- 实施完成后按需更新 `CLAUDE.md`。
- 全部通过后 `/opsx:archive` 归档，产出 `engine/turn-flow` 主 spec。
