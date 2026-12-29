# Tasks

> 每组自带测试。每组结束跑 `pnpm lint && pnpm test && pnpm build`，不允许红着进入下一组。
> 偏离清单见 `proposal.md`；技术决定见 `design.md`（D1–D7）。

## 1. 事件与类型

- [x] 1.1 `src/engine/event.ts` 加 7 个事件（`PreCardUsed` / `CardUsed` / `CardFinished` / `TargetChoosing` / `TargetConfirming` / `TargetChosen` / `TargetConfirmed`）与 `EventPayloadMap` 映射。验证：写一个技能同时监听七个事件，断言都能收到且 payload 收窄正确
- [x] 1.2 `src/engine/types.ts` 的 `CardUseStruct` 加 `reason`（区分主动使用与响应式）。验证：类型检查通过；既有 `CardUseStruct` 用法不受影响
- [x] 1.3 `Room` 加 `currentPlayer`，在 `runTurn` 开头赋值、回合结束置回 `undefined`。验证：两轮之后断言它回到 `undefined`

## 2. 目标排序与校验

- [x] 2.1 目标排序：从 `currentPlayer` 起按座位顺时针。验证：5 人局、当前回合玩家是 2 号时，目标 `[0,3,4]` 排成 `[3,4,0]`
- [x] 2.2 `isProhibited` 接技能钩子：`TriggerSkill` 加 `isProhibited?(source, target, card?)`，`Room.isProhibited` 逐个问、任一为真即禁止。验证：无技能时为假；加一个判定「甲不能对乙」的技能后，该组合为真、别的组合仍为假
- [x] 2.3 引擎侧校验：`targetsFeasible` 不成立、任一目标 `targetFilter` 为假、目标经「禁止指定」判定为不可指定、目标已阵亡、或牌被禁限 → 抛错，且**牌不移动、不发任何用牌事件**。验证：`tests/card-use.test.ts` 六种情形各一条（非法单目标、整组不成立、目标固定允许空、被禁止指定、目标已阵亡、牌被禁限），并断言事件计数为 0

## 3. 主流程

- [x] 3.1 `Room.useCard(use)` 主流程：`PreCardUsed` → 牌移到桌面 → `CardUsed` → 四个目标事件（粒度照 D2）→ 逐目标 `onEffect` → 牌进弃牌堆 → `CardFinished`。牌的三段位置全部走 `moveCardsAtomic`。验证：`tests/card-use.test.ts` 断言事件顺序、以及牌在三处的实际位置
- [x] 3.2 四个目标事件的**粒度**逐个断言。验证：4 名角色、2 个目标 → `TargetChoosing` 1 次、`TargetConfirming` 2 次、`TargetChosen` 1 次、`TargetConfirmed` **4 次**
- [x] 3.3 逐目标生效的调用次数与顺序。验证：把 `onEffect` 替换成记录器，断言按排序后的顺序各调一次
- [x] 3.4 改目标的通道是通的（虽然 M1 不用）：技能在 `TargetConfirming` 里改 payload 的 `to`，断言结算的目标跟着变。验证：单测一条
- [x] 3.5 牌进弃牌堆用的是通道，因此可被拦截。验证：挂一个监听 `BeforeCardsMove` 的技能，断言「手→桌面」与「桌面→弃牌堆」两段都能看到

## 4. 候选生成

- [x] 4.1 `Room.usableCardsOf(player)`：给出能出的牌，每项带合法目标集合；无合法目标的牌不进候选；被禁限的牌不进候选。验证：`tests/card-use.test.ts` 三条单测
- [x] 4.2 候选里的每个目标都真的通过 `targetFilter`。验证：单测逐项复算一遍

## 5. 次数写入历史

- [x] 5.1 用牌时按条件写 `history`（仅出牌阶段 + 计入历史时），键取 `objectName`。验证：单测断言出牌阶段加一、非出牌阶段不变
- [x] 5.2 「连弩不记多余的杀」：本回合已用过【杀】且装备了使【杀】无视次数上限的武器时不再计数。验证：单测造这个局面，断言【杀】次数不增；不装武器的对照组次数照增

## 6. 收口验证

- [x] 6.1 全量闸门：`pnpm lint && pnpm test && pnpm build` 全绿
- [x] 6.2 固定种子自对弈冒烟（`tests/smoke.test.ts`）通过——本 change 动了 `runTurn`，必须确认零回归
- [x] 6.3 核对 `proposal.md` 的 5 项偏离清单与 `design.md` 的 7 项决定；实施中若有改动同步更新
- [x] 6.4 确认 `src/engine/**` 仍零浏览器 API、无 `Math.random`、不 import `src/web/**`

## Workflow follow-up

- 按 `/gg-apply` 跑独立 agent 对抗式审查，默认 3 轮修复循环。
- 实施完成后按需更新 `CLAUDE.md`。
- 全部通过后 `/opsx:archive` 归档，向 `engine/card-system` 主 spec 追加本 change 的 6 组需求。
