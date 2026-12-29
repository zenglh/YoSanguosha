# Tasks

> 每组自带测试。每组结束跑 `pnpm lint && pnpm test && pnpm build`，不允许红着进入下一组。
> 技术决定见 `design.md`（D1–D6）；本计划由一轮独立对抗审查过。

## 1. 引擎侧接线（先把询问与载体补上）

- [x] 1.1 `agent.ts` 加 `CardChoiceRequest`（`target` / `visible` / `handCount` / `reason`）与 `Agent.askForCardChosen(player, req): Promise<Card | null>`（返回 `null` = 选一张手牌）。验证：类型检查通过
- [x] 1.2 `Room.askForCardChosen`：走既有 `ask` 层（并发保护 + 通知），并**校验应答**——给出的牌必须在 `visible` 里、且「选一张手牌」只在 `handCount > 0` 时合法，否则抛错；校验通过后由**引擎**用 `room.rng` 从目标手牌里取一张（D1）。验证：单测四条（选可见牌 / 选手牌时取到的是目标手里的牌 / 手牌为空却选手牌 → 抛错 / 选不在 visible 里的牌 → 抛错）
- [x] 1.3 **补 7 处 `Agent` 实现**：`src/ai/ai-agent.ts`（最小策略：优先可见牌，否则一张手牌）、`src/web/human-agent.ts`、`tests/play-phase.test.ts`、`tests/basic-cards.test.ts`、`tests/dying.test.ts`、`tests/smoke.test.ts` 两处。验证：`pnpm test` 全绿
- [x] 1.4 `Room` 加「从牌堆顶取 n 张但不移动」的方法（D2）：内部复用既有的摸一张（**洗回时机与随机数消费点一个字都不改**），返回牌对象数组、不写位置记录、不发通知。验证：单测三条（取 n 张后牌堆少 n 张且位置记录仍指牌堆 / 牌堆不足时触发洗回且 `reshuffleCount` 增加 / 两堆都空时返回不足的数组而不抛错）
- [x] 1.5 `CardUseStruct` 加借刀靶子的可选字段，`useCard` 构造单目标结算负载时透传（D3）。验证：单测一条——用一个自定义牌型在 `onUse` 里塞字段、在 `onEffect` 里读出来
- [x] 1.6 顺序回归：**先写一条测试钉住「目标固定的牌照样跑 `targetFilter`」**（phase09 的收紧），再动任何 AOE 相关代码。验证：该用例绿

## 2. 单目标锦囊

- [x] 2.1 `src/engine/cards/tricks.ts` 建文件 + `index.ts` 副作用引入；`cards/basic.ts` 那条「漏了 index 就是静默失效」的警告同步复制到新文件顶部。验证：从 `../src/engine` import 后 `cardDefOf('duel')` 不是默认定义
- [x] 2.2 无中生有（`ex_nihilo`）：目标固定 + `targetFilter` 只认自己 + `onUse` 填自己 + 摸两张。验证：单测两条（使用后摸两张、指别人被拒）
- [x] 2.3 过河拆桥（`dismantlement`）：目标须「三区里有牌」且非自己；`onEffect` 走 `askForCardChosen` → 弃置（**判定区的牌无主**，D 见 spec）。验证：单测四条（三区为空不可指定 / 不能对自己 / 拆判定区的牌 / 拆装备区的牌）
- [x] 2.4 顺手牵羊（`snatch`）：距离 ≤ 1 + 三区有牌；拿到的牌**进手牌**。验证：单测三条（距离 > 1 不可指定 / 拿到装备区的牌后它在使用者手牌里 / 原持有者不再拥有）
- [x] 2.5 决斗（`duel`）：两变量轮转（D4）；伤害方向逐条断言。验证：单测四条（目标先出杀 / 一方先拿不出则他受伤 / 使用者拿不出则他受伤且来源是目标 / 对方已死则无来源）

## 3. AOE 与全局锦囊

- [x] 3.1 南蛮入侵（`savage_assault`）与万箭齐发（`archery_attack`）：`targetFixed` + `targetFilter`（非自己）+ `onUse` 填「其他存活角色」；逐目标要一张【杀】/【闪】（走 `respondCard`），拿不出则造成使用者 1 点伤害。验证：单测六条（各：目标出牌免伤 / 没出受伤 / 逐目标独立 / 使用者不在目标里）
- [x] 3.2 桃园结义（`god_salvation`）：全体含自己 + `isCancelable` 只对已受伤目标为真。验证：单测两条（已受伤回 1、未受伤不变；可被抵消判据逐目标不同）
- [x] 3.3 五谷丰登（`amazing_grace`）：取 n = 存活角色数 → 每个目标用 `askForCardChosen` 取一张进手牌 → 剩牌进弃牌堆（**清理放 `finally`**）。验证：单测四条（取牌数等于在场人数 / 每个目标各一张 / 剩牌进弃牌堆 / 只剩一张时不询问直接给）

## 4. 借刀杀人（两目标链）

- [x] 4.1 目标判据：第一目标须有武器且不是自己、第二目标须在第一目标的攻击范围内。验证：单测三条（无武器不可选 / 靶子不在杀手攻击范围内不可选 / 合法组合可指定）
- [x] 4.2 `onUse` 把 `to` 裁成 `[杀手]` 并把靶子塞进那个字段（D3）。验证：单测一条——`onEffect` 里读得到靶子
- [x] 4.3 `onEffect` 三分支：靶子已死 / 杀手出【杀】（`askForUseCard` + `useCard`，走完整【杀】流程）/ 杀手不出（武器进使用者手牌）。验证：单测四条（出杀且武器留下 / 不出则武器进使用者手牌 / 靶子已死也有武器转移 / 杀手已死则不做任何事）

## 5. 回归面与收口

- [x] 5.1 修 `tests/smoke.test.ts`「两轮跑完」：牌堆里现在有 36 张锦囊，AI 会用掉它们，手牌/弃牌堆的期望值要重算。**不许改断言绕过**
- [x] 5.2 修 `tests/smoke.test.ts`「手牌超过体力值」：单人局里无中生有会进候选、可能摸牌，改用受控短牌堆或「放弃出牌」的 agent
- [x] 5.3 全量闸门：`pnpm lint && pnpm test && pnpm build` 全绿
- [x] 5.4 核对 `design.md` 的 D1–D6 与实现一致；特别确认 D2（不接 `Place.WuGu`）与 D5（三类锦囊各自声明 `targetFilter`）没有被悄悄推翻。**实施期另定 D7/D8/D9 三处**（靶子字段泛化成 `UseExtras`、新增 `CardDef.onUsed`、借刀候选按靶子直接构造），已写进 design
- [x] 5.5 确认 `src/engine/**` 与 `src/ai/**` 仍零浏览器 API、无 `Math.random`（五谷的取牌与选牌的随机都走 `room.rng`）
- [x] 5.6 手工验收：`pnpm dev`，页面不报错、能跑完，`useCardAsked` 仍能看到 AI 在出牌

## Workflow follow-up

- 按 `/gg-apply` 跑独立 agent 对抗式审查，默认 3 轮修复循环。
- 全部通过后 `/opsx:archive` 归档，产出 `cards/tricks` 主 spec。
