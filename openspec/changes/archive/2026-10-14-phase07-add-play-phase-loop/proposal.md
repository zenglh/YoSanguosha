# Proposal

## Why

phase05 造出了「用一张牌」的入口与「能出哪些牌」的候选，但**没有任何东西会去问玩家要出哪张牌**——`gamerule.ts` 的 Play 分支至今是空的（`default: break`）。人类与 AI 都还没有表达「我要出这张牌、打这几个人」的地方。整条关键路径卡在这里。

## What Changes

- 新增 **`Agent.askForUseCard(player, req)`**：出牌阶段的询问。一次问完「出哪张牌 + 打谁」，返回 `{card, targets}` 或 `null`（`null` = 放弃，结束出牌阶段）。请求里带着**引擎算好的候选与每张牌的合法目标**（phase05 的 `usableCardsOf`）。
- 新增**出牌阶段主循环**：反复问「出牌或结束」直到放弃。照参照 `GameRule::onPhaseProceed` 的 Play 档（`src/server/gamerule.cpp:222-232`）。
- 新增 **`Room.useCard` 的调用接线**：循环里出的牌走 phase05 的主流程。
- **`history` 的复位时机**：**进入出牌阶段**与**退出出牌阶段**各清一次（照 `gamerule.cpp:369` / `:334`）——不是回合开始。
- **删掉 `Player.usedSkillsThisTurn`**（M0 遗留）：参照仓库没有对应物，它的语义由 `history`（用牌计数）+ 禁限表 + 旗标三样分担。现在零消费者，删除无回归。「本回合限一次」类技能将来统一走 `history`（键 = 技能名）。
- 新增**回合结束的清理**：转「不在回合内」时清掉本回合有效的禁限规则（照 `gamerule.cpp:341` 的 `clearPlayerCardLimitation(player, true)`）。

**BREAKING**：`Agent` 接口新增一个方法。现有实现（`AiAgent` 与各测试里的匿名实现）必须同步补上。

## Capabilities

### New Capabilities

- `engine/turn-flow`: 出牌阶段的循环——怎么问、问到什么时候结束、以及回合内的计数与禁限在什么时机复位。

### Modified Capabilities

（无。`card-usage-history` 与 `card-system` 的行为不变，本 change 只是**在正确的时机调用**它们的清空与复位。）

## Impact

**新增文件**
- `src/engine/play-phase.ts` —— 出牌循环
- `tests/play-phase.test.ts`

**改动既有文件**
- `src/engine/agent.ts` —— `Agent` 加 `askForUseCard`，新增 `UseCardRequest` / `UseCardAnswer` 类型
- `src/ai/ai-agent.ts` —— 实现新方法（最小策略：能出就出第一张可行的，否则放弃）
- `src/engine/gamerule.ts` —— Play 档接上循环
- `src/engine/phase.ts` —— 进/退出牌阶段时清 `history`；中途离场时把阶段复位为 `NotActive`
- `src/engine/player.ts` —— 删 `usedSkillsThisTurn` 及其清零
- `src/engine/room.ts` —— `askForUseCard`（含应答校验）；`runTurn` 去掉 `usedSkillsThisTurn.clear()`、在 `finally` 里加回合末的禁限清理（见 `design.md` D5 的实施期修正）
- `src/engine/presenter.ts` —— 加 `Notify.UseCardAsked`（`ask` 层要求一个通知类型）
- `src/engine/index.ts` —— 导出 `playPhase`
- `src/web/human-agent.ts` —— 接口新增方法的占位实现（无 UI 时按「放弃」走，phase19 才真正接上牌桌交互）
- `tests/*` —— 所有实现 `Agent` 的地方补新方法；`tests/smoke.test.ts` 里「两轮后每人手牌 4 张」的断言随本 change 改成「出光手牌」（AI 现在真的出牌了，见 design 的 Risks）

**下游依赖**
- phase09/11 的真实牌型通过本循环被用出去
- phase18 的 AI 策略覆写 `AiAgent.askForUseCard`
- phase19 的 UI 由 `HumanAgent` 实现它

**与参照仓库的行为偏离（有意）**

1. **一个方法问完「选牌 + 选目标」**。参照是两次交互（`Room::activate` 问一次，客户端 UI 内部再选目标），本项目把它压成一次询问、一个应答——人机一致、UI 好接。
2. **「取消选择」不进引擎**。参照的 UI 有「确定 / 取消 / 放弃」三个按钮，其中「取消」只是取消当前选择（纯 UI 行为）。本项目的 `Agent` 只表达两类结果：**给出了牌** 或 **放弃**。
3. **循环体不看「是否还活着」之外的中断**。参照的循环还有 `Global_PlayPhaseTerminated`（国战「挟天子」强制结束出牌阶段）与 `TurnBroken` 异常。M1 无此类机制，等 M2 需要时再加。
4. **`usedSkillsThisTurn` 直接删掉**，不保留「回合开始清」的语义——参照的复位时机是**出牌阶段进出**，两者语义不同，并存会让人误以为是一回事。
