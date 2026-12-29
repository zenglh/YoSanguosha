# Design

## Context

动机见 `proposal.md`。需求见 `specs/engine/turn-flow/spec.md`。参照实现已核对到 `file:line`：出牌循环 `src/server/gamerule.cpp:222-232`、出牌阶段入口 `Room::activate` `src/server/room.cpp:4697-4755`、history 清空两处 `gamerule.cpp:369` / `:334`、回合末清理 `gamerule.cpp:337-367`。

既有形状约束做法：

- `phase.ts` 的 `playPhases` 已经实现了阶段推进与「跳过」判定（`PhaseChanging` 的返回值 → `PhaseSkipping` 可反悔 → 跳过）。**本 change 不动这套**，只在阶段切换处挂上清空。
- `gamerule.ts` 的 `proceedPhase` 是各阶段通用工作，Play 档现在是空的。
- `Agent` 接口现有 5 个方法（`askForCard` / `askForChoice` / `askForPlayerChosen` / `askForSkillInvoke` / `askForDiscard`），全部由 `AiAgent` 与各测试里的匿名实现实现。
- `Room.ask*` 系列都走 `Room.ask` 私有层（并发询问保护 + 通知 + 交给 Agent）。

## Goals / Non-Goals

**Goals:**

- 出牌阶段有循环，人类与 AI 都通过同一个接口应答。
- 计数与禁限在**正确的时机**复位（阶段切换处，不是回合开始）。
- 删掉 M0 遗留的、语义重复且无人使用的状态。

**Non-Goals:**

- 不做响应式询问（`askForCard` 已有，phase09 用）。
- 不做 AI 的像样策略（phase18）——本 change 的 AI 只要求「能出就出一张可行的」。
- 不做 UI（phase19）。
- 不做「强制结束出牌阶段」这类模式特有的中断（M2）。

## Decisions

### D1：一次询问同时决定「出哪张牌」与「打谁」

新增 `Agent.askForUseCard(player, req): Promise<UseCardAnswer | null>`，`null` = 放弃。

- **被否**：复用 `askForCard` 只选牌、再用 `askForPlayerChosen` 逐目标选。那是把一次决策拆成多次往返，且多目标牌要循环问，人类侧（UI）与 AI 侧都要自己维护「选到一半」的状态。
- **被否**：让 Agent 返回 `{card, targets}` 之外还区分「取消」。参照的 UI 有「取消」按钮，但那只是取消当前选择、根本不出引擎。压进接口只会让 AI 也要处理一个纯 UI 概念。

**候选由引擎算**（phase05 的 `usableCardsOf`），请求里直接带每张牌的合法目标。应答方不需要重算合法性——这也让「非法目标」在 AI 侧成为不可能，引擎的强制校验只是最后一道闸。

### D2：循环体放在 `gamerule.ts` 的 Play 档

照参照：循环在 `GameRule::onPhaseProceed` 的 Play 档（`gamerule.cpp:222-232`），**不在**「玩家跑完所有阶段」那个驱动器里。

- **被否**：放进 `phase.ts` 的 `playPhases`。那会让阶段驱动器知道某个具体阶段的内容，破坏「驱动器只推进、各阶段自己做事」的分工。

循环体本身很小（问 → 有牌就 `useCard` → 没牌就 break），单独放一个文件（`play-phase.ts`）是为了让它能被单独测。

### D3：`history` 在阶段切换处清，不动 `playPhases` 的结构

照参照两处（进 Play、退 Play）。挂点选在 `phase.ts` 里已经发出的两个事件旁边：

- 进入：`PhaseChanging` 且 `change.to === Phase.Play` —— 这个事件在**跳过判定之前**发出（`playPhases` 现有顺序：先 `PhaseChanging`，再判 `skipping`，再 `PhaseStart`）。因此在被跳过的出牌阶段上**也会清**，正是需求要的。
- 退出：`PhaseEnd` 且当前阶段是 Play。

**为什么不用 `proceedPhase` 的 Play 档前后包**：被跳过的出牌阶段**不会**走 `proceedPhase`（跳过时直接 `continue`），那样进入时的清空就漏了。

### D4：删 `usedSkillsThisTurn`，不保留它的清零

M0 在 `Room.runTurn` 里清它，语义是「本回合已发动过的技能」。参照仓库没有对应物——「限一次」靠 `history` 计数、「本回合不能用某牌」靠禁限表、「一次性标记」靠旗标，三者的复位时机各不相同。

两者并存会让人以为是一回事。**删除**，将来「本回合限一次」的技能统一写 `history`（键 = 技能名），并在需要时按阶段清。

### D5：回合末清理挂在 `runTurn` 的 `finally`

参照在 `EventPhaseChanging` 且 `change.to == NotActive` 时清（`gamerule.cpp:337-367`）。我们的 `DEFAULT_PHASES` 不含 `NotActive`，得自己找时机。

**实施期修正**：原定挂在 `playPhases` 的收尾，对抗审查指出两条漏网路径——① `playPhases` 在「本回合中途离场 / 局面中途结束」时提前 `return`；② `TurnStart` 被打断时 `playPhases` 压根不被调用。两条都会让本回合禁限残留。改挂 **`runTurn` 的 `finally`**，它是这些路径的公共汇合点（`currentPlayer` 的复位也在那里）。

副作用（记一笔，免得后人当 bug）：清理因此在 `TurnEnd` **之后**。参照仓库**根本没有 TurnEnd 这个事件**（全仓零命中），`Event.TurnEnd` 是本项目 M0 加的，所以参照的「时机」对它没有约束。若将来有技能挂在 `TurnEnd` 上读本回合禁限，读到的是清理前的状态——届时把清理挪到 `TurnEnd` 之前即可（`finally` 里保留一次作为异常路径的网，重复清理是幂等的）。

本 change 只做其中的**禁限清理**（`clearCardLimitation(true)`）；旗标清理（参照的 `setPlayerFlag(player, ".")`）等有旗标使用者时再说，现在清了也没人用得上。

### D6：`AiAgent` 的最小实现

「能出就出第一张可行的，否则放弃」——遍历候选，取第一个，取它的第一个合法目标。

- 不做任何策略（不判断该不该出、不选最优目标）。phase18 才做策略。
- 但**必须真的实现它**，否则 `AiAgent` 编译不过，且 M0 演示会立刻跑不动（出牌阶段会一直询问）。

## Risks / Trade-offs

- **循环不收敛（最高）** → 前提是「用牌确实把牌移出手牌」：每轮要么放弃、要么出一张牌，手牌有限。会被打破的路径只有一条——技能在 `BeforeCardsMove` 里把牌从移动中摘掉，牌留在手里、下一轮又被问出来。M1 没有这种技能。
  **实施期修正**：本轮原先写的缓解「`Room.start` 有回合上限兜底」是**错的**——那个上限在回合之间检查（`room.ts` 的 `while` 循环里），循环内部挂住它看不见。真正的兜底是 vitest 的单测超时（会红，不会静默卡死）。phase09+ 引入能在移动通道里摘牌的技能时，必须在通道层保证牌一定离手，或在 `playPhase` 里加进度断言。
  另一条已否决的路：参照的 AI 分支还带 `AIDelay` 等待，那是播放节奏，不是收敛保障。
- **循环不再检查「当前阶段还是不是出牌阶段」** → 参照的 `Room::activate` 开头有 `if (player->getPhase() != Player::Play) return;`（`room.cpp:4706`），我们没跟（spec 只要求「玩家已不在场上」时停）。差异只在「出牌阶段中途被技能改成别的阶段」时才可见——那属于 M2 的强制结束出牌阶段机制，届时连它一起加。
- **`Agent` 接口变更打断既有实现** → 共 3 处实现要补新方法：`AiAgent`、`HumanAgent`，以及 `tests/smoke.test.ts` 里那两个匿名实现（本 change 自己的测试 Agent 是新写的）。缓解：一次性机械修改；且这类「接口变了编译器立刻报」的情况比运行时才发现好得多。
- **阶段切换处清 `history` 与 `playPhases` 现有顺序耦合** → 若将来有人调整 `playPhases` 里 `PhaseChanging` 与跳过判定的顺序，清空的时机就变了。缓解：在 `phase.ts` 那一处写注释说明「必须在跳过判定之前清」，并加「出牌阶段被跳过时也清」的用例钉住。
- **AI 最小实现会让 M0 演示行为变化** → 演示现在只摸牌，接上出牌循环后 AI 会真的出牌。这是预期的（本 change 的目的），但意味着 `tests/smoke.test.ts` 的自举冒烟会走到用牌路径——那正是它该抓的。

## Migration Plan

无部署、无数据迁移。落地顺序见 `tasks.md`。

## Open Questions

- `UseCardRequest` 的形状（要不要带「为什么这些牌不可用」的诊断信息）——phase19 做 UI 时才知道。本 change 只带候选与目标，**不带 prompt 文本 key**（`CardRequest` 那种提示 key 在这里没必要：UI 拿到候选自己就能拼提示）。
