# Proposal

## Why

M1c 收官后，引擎已经能打完整一局，但**打不动**：`src/ai/ai-agent.ts` 是 M0 留下的「最小合法」桩——
`askForSkillInvoke` **恒 false**、`askForDiscard` **纯随机**、`askForUseCard` 取第一个候选并把它的
**全部**目标交出去。后果不只是「AI 打得差」：

- **技能在实战里永远不触发**。装备技能（麒麟弓、寒冰刃、八卦阵）与四个主公技全靠
  `askForSkillInvoke`，恒 false 意味着 phase14 与 phase17 做的效果**在真局里一次都不会发生**。
- **AI 敌我不分地救人**。濒死求桃的询问里不带「为谁求桃」，AI 有桃就出——包括救敌人。
- **弃牌纯随机**，会把【桃】【无懈可击】扔掉。

M1 的目标是「1 个人类 + 6 个 AI 打完一局」，`phase20` 的硬验收甚至是「200 局自对弈无异常终止」。
这一版是它成立的前提。

## What Changes

- **询问契约**（引擎侧）：`CardRequest` 增加**可选**的上下文，让应答方能知道「这次询问是为谁」——
  濒死求桃带上**被救的人**，无懈可击带上**被无懈的牌与来源**。现在这两处询问都不带上下文。
- **AI 的公开关系**：只认公开信息——**主公**（身份局里唯一公开的身份）。忠臣看主公是**友**、
  反贼与内奸看主公是**敌**、其余一律**未知**（未知不等于敌）。**自己看自己是友**。
- **对友方不出有害的牌**，并按（牌，目标）判方向：过河拆桥/顺手牵羊拿走友方判定区的延时锦囊是
  **帮他解围**；对所有人有害的 AOE 按牌名判。
- **三处策略**：
  - `askForUseCard`：在候选里按局势挑一个，不再是「取第一个候选」。
  - `askForSkillInvoke`：从**恒 false** 改成**一律发动**（这是「装备技能与主公技在实战里活过来」的前提）。
  - `askForDiscard`：按牌价值弃，不再是纯随机。
- **保证推进**：胜负只在「主公阵亡」或「反贼与内奸全灭」时收敛，而 `Room.start()` 到 `turnLimit`
  会抛错。所以友方保护只能**否决单个候选**，不能禁止一类行动。

## Capabilities

### New Capabilities

- `ai/agent`: AI 的**决策策略**——敌我口径、出牌与响应的目标选择、技能发动、弃牌的取舍，
  以及「同种子必须复现同一决策」这条确定性契约；另含它依赖的那条引擎侧改动
  （**询问携带上下文**，`CardRequest` 加一个可选字段）。

> 只列一个 capability 是照 `phase17` 的先例：那次也把引擎侧的原语（`Event.CardAsked`）
> 放进了 change 自己的 capability（`skills/lord`），没有为它单开一个引擎 capability。

### Modified Capabilities

（无。本 change 不改任何既有主 spec 的需求——`CardRequest` 目前不属于任何主 spec。）

## Impact

**新增文件**
- `tests/ai-agent.test.ts`

**改动既有文件**
- `src/engine/agent.ts` —— `CardRequest` 加可选上下文字段
- `src/engine/dying.ts` —— 濒死求桃填上「为谁求桃」
- `src/engine/room.ts` —— 无懈可击询问填上「无懈谁的哪张牌」；**并改掉那条写着「等 phase19 加字段」
  的 shortcut 注释**（字段提前到本 change，见 `docs/decisions/20261016-M1收尾的切分顺序与AI口径.md`）
- `src/ai/ai-agent.ts` —— 三处策略 + 敌我口径

**会打破的既有用例**（改默认 AI 行为的代价，须一并处理）
- `tests/basic-cards.test.ts:540-563` —— 断言 AI 的最小响应策略
- `tests/general.test.ts:290-300` —— 依赖 `askForChoice` 是 `rng.pick`
- `tests/smoke.test.ts:154-174` —— 断言自对弈里判定次数 > 0，靠的是现在 AI 优先出延时锦囊
- 其余走 `tests/helpers.ts` 默认 `new AiAgent()` 的 `runRounds` 断言：
  `card-moves.test.ts:997,1176`、`card-use.test.ts:171`、`dying.test.ts:572`

**Non-Goals（明确不做）**
- **身份推理与多档难度**（普通/困难 AI）—— M2 的 `add-ai-role-inference`；本 change 只做「只认主公」的简单档。
- **按阵营判敌我**（上帝视角）—— 与真实的隐藏身份不符，已否掉。
- **AI 的记牌 / 威胁评估 / 联合作战**—— M2。
- 界面（phase19）、会话装配（phase20）。
