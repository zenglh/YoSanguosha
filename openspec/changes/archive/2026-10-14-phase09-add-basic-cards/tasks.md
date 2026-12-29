# Tasks

> 每组自带测试。每组结束跑 `pnpm lint && pnpm test && pnpm build`，不允许红着进入下一组。
> 有意不做的清单见 `proposal.md`；技术决定见 `design.md`（D1–D6）。

## 1. 引擎侧接线（先做，后面的牌依赖它）

- [x] 1.1 `card-use.ts` 的 `useCard` 接上 `def.onUse(room, use)`，位置在禁限早退之后、目标排序与校验之前（design D1）。验证：单测两条——① 回调早于「使用前」事件；② 回调早于目标校验（用「不固定目标 + 要求目标非空」的牌型，先校验会抛错，顺序可观测）
- [x] 1.2 `usableCardsOf` 对 `targetFixed()` 的牌给空目标集合，且不因空集合排除它。验证：单测一条——固定目标的牌出现在候选里、`targets` 为空
- [x] 1.3 `assertTargetsSelectable` 对 `targetFixed()` 的牌**照样跑** `targetFilter`（区别只在谁选目标）。验证：单测三条（固定目标的牌带一个不满足 `targetFilter` 的目标 → 抛错；带空目标集合 → 通过；带已阵亡角色 → 抛错）
- [x] 1.4 `Room.respondCard(player, req)`：**先校验后移动**，两段移动（手牌 → 桌面 → 弃牌堆，原因用「响应」），发「已响应」事件与通知；放弃路径不移牌、不发事件（design D2/D3）。验证：单测五条（正常打出 / 牌不在候选抛错且不移牌 / 放弃 / 响应不触发「使用」事件 / 响应不写使用次数）
- [x] 1.5 `settlement.ts` 补「目标已阵亡且这张牌不是【杀】」的整段跳过（通知之前早退）。验证：单测两条（非【杀】牌对已阵亡目标不发通知、不生效；【杀】照常走完）
- [x] 1.6 `Player.matchingCards(pattern, method)`：按表达式筛手牌 + 滤掉该处理方式下被禁限的。验证：单测三条（命中 / 未命中 / 被禁限的排除）
- [x] 1.7 `event.ts` 补 `SlashEffected` / `SlashHit` / `SlashMissed` 与负载类型（负载复用 `CardEffectStruct` 一类既有的即可，不为它们新造结构）。验证：类型检查通过

## 2. 【杀】【闪】【桃】

- [x] 2.1 `src/engine/cards/basic.ts` 建文件并注册三个牌型；`index.ts` 加副作用引入；文件顶部写明「注册依赖 index 入口」这条脆弱点（design 的 Migration Plan）。验证：从 `../src/engine` import 后 `cardDefOf('slash')` 不再是默认定义
- [x] 2.2 【杀】的 `isAvailable` 与 `targetFilter`（次数限制 + `canSlash`）、`targetsFeasible`（一个目标）。验证：单测四条（范围内可指定 / 超范围不可 / 不能指定自己 / 本回合已用过一次则不在候选里）
- [x] 2.3 【杀】的 `onEffect`：发「杀生效前」→ 问【闪】→ 命中/闪避两条分支，命中时造成 1 点伤害（来源、伤害牌、属性普通、`chain: false`）。验证：单测四条（无闪命中且体力 -1 / 有闪则闪避且体力不变 / 被技能失效两条通知都不发 / 被闪避的杀仍进弃牌堆）
- [x] 2.4 【闪】：处理方式为「响应」、可使用性恒假、无结算效果。验证：单测两条（不在主动候选里 / 出现在响应候选里）
- [x] 2.5 【桃】：目标固定、仅已受伤可用、目标判定「自己或濒死者」、结算回复 1 点。验证：单测四条（已受伤可用 / 满血不可用 / 未指定目标时目标是自己且回复 1 / 对未濒死的他人使用被拒）

## 3. AI 与表现层

- [x] 3.1 `AiAgent.askForCard` 改成返回候选里的第一张（无则放弃），并在注释里写明「这不是策略，是让流程能走完的最小实现」。验证：单测两条（有候选返回第一张 / 无候选返回空）
- [x] 3.2 `LogPresenter.describe` 补「已响应」与「已阵亡」两档。验证：`pnpm dev` 起服务，演示页能读到 AI 响应的行（人工验收）。**「已阵亡」那一档本 change 不可达**——`Notify.Died` 要等 phase10 才有发射点，这一档是提前写好的消费者，不算「已验证」

## 4. 回归面（必须一并改，不许改断言绕过）

- [x] 4.1 重写 `tests/smoke.test.ts` 里「两轮之后每人摸到 2 张又全出光」这条：前提（牌全走默认牌型、只要场上有别人就可出）已随【杀】的次数与范围限制、【闪】不可主动出、【桃】仅自用而失效。**先按新语义算出期望值**再改断言
- [x] 4.2 重写 `tests/smoke.test.ts` 里「手牌超过体力值时进入弃牌阶段」这条（原注释已预告 phase09 会打破其前提）
- [x] 4.3 修 `tests/play-phase.test.ts` 里「回合的 Play 档接上了循环」这条：其前提是「摸到什么都能出掉」，跑一次确认是否实际为红，为红则按新语义改
- [x] 4.4 确认两条信任边界用例（并发询问、候选外的牌）仍绿——它们的成立条件是「先校验后移动」，与 1.4 的硬约束一致
- [x] 4.5 固定种子自对弈的两条「同种子逐条一致」用例保持绿（AI 现在会真的出牌与响应，这是抓异步死锁与确定性回归的主力）

## 5. 收口验证

- [x] 5.1 全量闸门：`pnpm lint && pnpm test && pnpm build` 全绿
- [x] 5.2 核对 spec 的三处 MODIFIED（`engine/card-system` 两条、`engine/settlement-interrupt` 一条）与实现一致；确认 `CardDef.targetFilter` **仍是 3 个参数**（本 change 有意不加第 4 参）
- [x] 5.3 确认 `tests/settlement.test.ts` 的两条既有用例仍绿（固定目标的校验变化不该影响它们；若红了，先判断是本 change 的语义变化还是实现错）
- [x] 5.4 确认 `src/engine/**` 与 `src/ai/**` 仍零浏览器 API、无 `Math.random`（AI 的响应取第一张是确定的）
- [x] 5.5 手工验收：`pnpm dev`，看演示页能跑完一轮，且能看到 AI 出牌与响应

## Workflow follow-up

- 按 `/gg-apply` 跑独立 agent 对抗式审查，默认 3 轮修复循环。
- 全部通过后 `/opsx:archive` 归档，产出 `cards/basic` 主 spec，并把两条 MODIFIED 并入 `engine/card-system` 与 `engine/settlement-interrupt`。
