# Proposal

## Why

phase08 让引擎会扣体力了，但**没有任何一张牌会造成伤害**。108 张牌至今全部回退到 `defaultCardDef`（`card-def.ts`）：能出、能进弃牌堆，然后什么都不做。引擎里唯一「有行为」的东西是**响应路径**，而它零调用方——`Room.askForCard` 从 phase05 建好那天起，一次都没有被真正问过。

三张基本牌是这一层的最小完整集：【杀】产生后果，【闪】构成响应，【桃】改写体力。它们同时定下**响应式出牌**这条与主动使用并列的第二条路径——M1b 的锦囊（决斗要人出【杀】、南蛮要人出【杀】、万箭要人出【闪】）全部建在它上面。

## What Changes

- **新增 `src/engine/cards/basic.ts`**：注册三个牌型行为定义。
  - **【杀】**：可用性受每回合次数限制；目标须在自己攻击范围内（复用 `Player.canSlash`）；结算时先经「杀生效前」通知，再问目标要【闪】——有【闪】则发「杀被闪避」、无则发「杀命中」并造成 1 点伤害。
  - **【闪】**：只能作为响应打出，**永不出现在主动候选里**（照参照 `Jink::isAvailable` 恒假）；自身无结算效果。
  - **【桃】**：目标固定（出牌阶段只能对自己）；仅在**已受伤**时可用；结算为回复 1 点体力。濒死时的求桃走 phase10 的显式目标路径，不在这里。
- **新增 `Room.respondCard(player, req)`**：「问一张响应牌并把它打出去」——询问、校验、两段移动（手牌 → 桌面 → 弃牌堆）、发「已响应」事件与通知。`Room.askForCard` **保持纯粹**（只问 + 校验，无副作用），因为后面有两条路（濒死求桃、无懈）必须先问再走主动使用流程，不能在这里被提前弃掉。
- **用牌主流程接线牌型的「使用时」回调**：`Room.useCard` 至今**从不调用** `def.onUse`（`card-use.ts`）。接上之后，目标固定的牌（【桃】、以及 M1b 的无中生有/南蛮/万箭/桃园/五谷）才可能把目标填出来。回调的调用点在校验**之前**——与本项目「引擎强制校验」的口径相配（参照是先校验再回调，且对固定目标的牌直接放行）。
- **目标固定的牌不参与目标选择**：候选生成时给它空目标集合，用牌校验时跳过逐目标的 `targetFilter` 判定。参照里固定目标的牌根本不跑 `targetFilter`，本项目照此对齐。
- **单目标结算补相位差**：目标已阵亡且这张牌不是【杀】时整段跳过（phase06 明确留给本 change 的两条特殊化之一）。
- **新增三个事件**：`SlashEffected` / `SlashHit` / `SlashMissed`——【杀】的三段挂点（仁王盾用第一个，麒麟弓/贯石斧用后两个）。
- **新增 `Player.matchingCards(pattern, method)`**：按表达式筛自己的手牌并滤掉被禁限的。响应路径的每个调用点都要算这一份，收在一处。
- **AI 给最小响应策略**：`AiAgent.askForCard` 从恒返回 `null` 改成「有候选就返回第一张」，与现有 `askForUseCard` 的「能出就出第一张」同风格。不改的话自对弈里 AI 永不出【闪】【桃】，「杀必中、桃不救」，冒烟测试在 phase10 之后退化成轮流送死。

## Capabilities

### New Capabilities

- `cards/basic`: 【杀】【闪】【桃】三张基本牌的行为（可用性、合法目标、结算）+ 「打出」这条响应路径的语义（怎么问、牌去哪、发什么事件、与主动使用的差别）。

### Modified Capabilities

- `engine/card-system`: 用牌主流程接上牌型的「使用时」回调（固定目标的牌在其中填目标）；目标固定的牌不参与目标选择与逐目标合法性判定。
- `engine/settlement-interrupt`: 单目标结算入口补「目标已阵亡且牌不是【杀】」的整段跳过。

## Impact

**新增文件**
- `src/engine/cards/basic.ts` —— 三个牌型行为定义
- `tests/basic-cards.test.ts`

**改动既有文件**
- `src/engine/room.ts` —— 新增 `respondCard`；`askForCard` 不动
- `src/engine/card-use.ts` —— 接线 `def.onUse`；`usableCardsOf` 与 `assertTargetsSelectable` 对固定目标的牌放行
- `src/engine/settlement.ts` —— 补「目标已阵亡且不是【杀】」的跳过
- `src/engine/player.ts` —— `matchingCards(pattern, method)`
- `src/engine/event.ts` —— 补 `SlashEffected` / `SlashHit` / `SlashMissed` 与负载类型
- `src/engine/index.ts` —— 副作用引入 `./cards/basic` + 导出
- `src/ai/ai-agent.ts` —— `askForCard` 的最小响应策略
- `src/web/presenter.ts` —— `LogPresenter.describe` 补「已响应」「已阵亡」两档（否则演示页看不到 AI 在响应）
- `tests/smoke.test.ts` —— 两条用例的前提随【杀】的次数与范围限制、【闪】不可主动出、【桃】仅自用而失效，按新语义重写
- `tests/play-phase.test.ts` —— 一条用例的前提同上

**BREAKING（行为面）**
- `AiAgent.askForCard` 不再恒返回「放弃」。
- `Room.useCard` 会调用牌型的「使用时」回调（此前从不调用）。所有已注册牌型的默认实现是空操作，因此对既有牌无影响。
