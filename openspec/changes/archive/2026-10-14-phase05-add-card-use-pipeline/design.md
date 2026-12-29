# Design

## Context

动机见 `proposal.md`。需求见 `specs/engine/card-system/spec.md`。参照仓库的对应实现已逐条核对到 `file:line`（`Card::onUse` `src/core/card.cpp:676`、`GameRule` 的 `CardUsed` 处理器 `src/server/gamerule.cpp:393-461`）。

既有形状约束做法：

- 本项目的牌是**数据记录**（`Card`），行为按 `objectName` 注册在 `CardDef` 上（phase04）。参照仓库是 `Card : QObject` + 108 个子类，`card->use()` 是类方法。**因此参照的 `use` 这一层在本项目没有对应物**，逐目标循环只能放在 `Room` 里。
- 移动走 phase02 的通道（`moveCardsAtomic`），牌的位置记录由 `Room.setCardMapping` 唯一权威。
- 事件总线是 `Room.trigger`（优先级降序 + 注册序），与参照的座位序不同——这是本项目早已确立的模型。
- `CardDef.targetFilter` / `targetsFeasible` 在 phase04 只定义了签名，**本 change 是它们的首次真实调用**。
- `Room.isProhibited` 在 phase03 留了恒假桩。

## Goals / Non-Goals

**Goals:**

- 用一张牌有唯一入口，事件序列与参照逐项对齐（尤其四个目标事件的**粒度**）。
- 目标合法性**引擎侧强制**，人类与 AI 共用一份候选。
- 用完的牌按「手 → 桌面 → 弃牌堆」三段走**移动通道**，因此每一步都可被技能拦截。
- 与 `history` 打通，让 phase03 的【杀】次数限制真的能生效。

**Non-Goals:**

- 不做可中断的结算与取消（phase06）——本 change 的逐目标那一步直接调 `onEffect`。
- 不做出牌阶段的询问与循环（phase07）。
- 不做任何具体牌的行为（phase09/11）。
- 不做 `CardResponded` 的发布（响应路径属 phase09）。
- **不做 `CardEffect` / `PostCardEffected` 两个空钩子**：参照仓库里它们没有任何处理器，等真有技能要挂时再加。

## Decisions

### D1：逐目标循环放在 `Room.useCard` 里，没有「use」这一层

参照是 `Room::useCard → card->onUse → GameRule 的 CardUsed 处理器 → card->use → 逐目标 cardEffect`。本项目没有「牌对象带方法」这回事，链条压平成 `Room.useCard` 一个函数里的顺序步骤。

- **被否**：给 `CardDef` 加一个 `use(room, use)` 方法专门做逐目标循环。那只是把参照的类方法换成一个字段，多一层间接、零收益。

### D2：四个目标事件的粒度逐个照抄（最容易写错的一处）

| 事件 | 次数 | 当事角色 |
|---|---|---|
| `TargetChoosing` | **整批 1 次** | 使用者 |
| `TargetConfirming` | **逐目标**各 1 次 | 那个目标 |
| `TargetChosen` | **整批 1 次** | 使用者 |
| `TargetConfirmed` | **遍历在场全员**各 1 次 | 遍历到的那个角色 |

`TargetConfirmed` 不是「逐目标」这一点尤其反直觉（`gamerule.cpp:445`），测试里专门钉它。

**改目标的通道**：照参照靠**改 `TargetChoosing` / `TargetConfirming` 的 payload（`CardUseStruct.to`）**，不靠事件返回值。`TargetConfirming` 的返回值在参照里被忽略（`gamerule.cpp:413`），本项目同样忽略。M1 不做改目标，所以这两个事件目前只是**挂点**——但 payload 可变这件事从现在起就是契约。

### D3：引擎侧强制校验 + 引擎算候选（本项目唯一一处有意偏离参照）

参照的服务端**零目标校验**（`CardUseStruct::isValid` 的校验体被整段注释掉，`structs.cpp:245-288`），候选也由客户端 UI 自己筛（`Room::activate` 把 pattern 留空）。

本项目照 `docs/decisions/20261012-目标合法性放引擎校验.md` 反其道：
- `Room.useCard` 强制调 `targetsFeasible` + 逐目标 `targetFilter`，非法**抛错**；
- `Room.usableCardsOf(player)` 由引擎算出「能出的牌 + 每张牌的合法目标」，人类与 AI 共用。

**实施期补的两道**（同一决策的延伸，写进代码也写在这里）：
1. **已阵亡的角色不能被指定**。参照把存活判定散在各牌的 `targetFilter` 实现里（`Player::canSlash` 等），本项目在引擎层统一收一道——否则默认牌型的 `targetFilter` 不查存活，候选与校验会不对称。
2. **候选要过 `targetsFeasible`**，不只是「目标集合非空」。否则会出现「候选说能出、`useCard` 却说整组不成立」的自相矛盾。
3. **牌被禁限时 `useCard` 直接抛错**（照 `room.cpp:3138-3140` 的早退，判据是 `isCardLimited(card, getHandlingMethod())`）。少了这道，调用方能绕过禁限把禁牌用出去。注意**不用 `CardDef.isAvailable`** 当门槛——那是候选生成的口径（参照里 `ExNihilo::isAvailable` 连 `isProhibited` 都并了进去），拿它当门槛会让 phase09 加了血量/阶段判定的牌型被误拒。

校验的**时机**也定在这里：只校验调用方传进来的那份目标，在 `PreCardUsed` 与两个目标事件**之前**。技能在这两个事件里改目标是技能自己的责任——参照仓库在整条链上零校验，我们补的这一道是「防调用方 bug」，不是「防技能」。

**候选算法的代价**：对每张手牌 × 每个在场角色调一次 `targetFilter`，量级 `O(手牌 × 人数)`（8 人局约 4×8=32 次纯函数调用）。可接受，不做缓存——缓存要处理失效，成本远高于收益。

### D4：`isProhibited` 接到技能钩子

给 `TriggerSkill` 加第五个同步钩子（同 phase03 的四个）：

```ts
isProhibited?(source: Player, target: Player, card?: Card): boolean;
```

`Room.isProhibited` 遍历全部技能，任一为真即禁止（照 `Engine::isProhibited`，`src/core/engine.cpp:905-912`）。没有钩子时为假。

### D5：历史键用 `objectName`，「连弩不记杀」照抄条件

参照的键是 `card->getClassName()`（`Slash` / `Peach`），本项目用 `objectName`（`slash` / `peach`）——phase03 已经这么定了。

「不记」的条件照 `room.cpp:3147-3151` 的语义，但**不看武器名，看技能钩子**：
`本次是【杀】类 且 本回合已用过【杀】 且（装备了使【杀】无视次数上限的武器 或 某技能的次数上限修正极大）` → 不记。
本 change 只实现「已用过 且 装备了该武器」这一支；「技能修正极大」那支等 phase14 引入连弩技能时再补（届时按钩子判，而不是硬编码武器名）。

### D6：`Room.currentPlayer` 与目标排序

目标顺序 = **从当前回合玩家起、按座位顺时针**（照 `sortByActionOrder`，`room.cpp:6062` → `ServerPlayer::CompareByActionOrder` → `Room::getFront` `:3513`）。注意 `getFront` 取的是 `getAllPlayers(true)`，而 `getAllPlayers` 会把列表**从 `current`（当前回合玩家）起轮转**（`room.cpp:196-215`）——所以参照的顺序起点确实是当前回合玩家，不是 `m_players` 的下标序。

为此 `Room` 新增 `currentPlayer: Player | undefined`，在 `runTurn` 开头设置。这是 phase11 的 AOE 与 phase19 的 UI 都要用的东西，不是为本 change 单个步骤加的状态。

### D7：`CardUseStruct` 只加用得上的字段

参照的字段有 `reason` / `m_isOwnerUse` / `m_addHistory` / `m_isHandcard` / `nullified_list`。本项目已有的 `CardUseStruct` 是 `{from, card, targets}`。本 change 把 `targets` 改名为 `to`（照参照字段名，且「改 payload 的 `to` 即改结算目标」是契约，字段名就是契约载体），并加 `reason`（区分主动使用与响应式）。`nullifiedList` 属 phase06，届时再加；`m_addHistory` 不收（见 D5 与 `card-use.ts` 的注释：M1 没有传「不计历史」的调用方）。加字段是纯追加。

## Risks / Trade-offs

- **四个目标事件的粒度写错（最高）** → `TargetConfirmed` 遍历全员这一条最反直觉。缓解：测试里用「4 名角色、2 个目标」的局面钉死「触发 4 次而不是 2 次」。
- **强制校验会拒绝参照仓库能过的用法** → 参照的服务端不校验，所以某些「客户端算得出来、引擎算不出来」的组合会被我们拒。缓解：这正是有意的偏离（决策文档已论证）；错误信息里带上「哪个目标、哪张牌、为什么」。
- **候选计算是热路径** → 每次询问都算一遍。`O(手牌 × 人数)` 的纯函数调用，实测前不优化（写了缓存反而要处理失效）。
- **改目标的 payload 契约现在没人用** → 两个目标事件目前只是挂点。缓解：契约写进注释与测试（用一个「改 `to` 之后结算的目标变了」的用例证明通道是通的），别等到 phase11 才发现通道不通。
- **`Room.currentPlayer` 是新增的可变状态** → 忘记在 `runTurn` 之外复位会导致排序错。缓解：只在 `runTurn` 开头赋值，回合结束置回 undefined。

## Migration Plan

无部署、无数据迁移。落地顺序见 `tasks.md`，每步结束 `pnpm lint && pnpm test && pnpm build` 保持绿。

## Open Questions

- 目标次序的「当前回合玩家」在**回合外**（例如响应式用牌、phase06 的延时锦囊结算）该怎么定？本 change 只用得到回合内。等 phase11/13 给出真实需求再定。
- **`CardDef.onUse` 目前没有调用点**（phase04 定的签名，参照里对应 `Card::onUse` 那一层，有 6 个真实实现者，如 `ExNihilo::onUse` 在 `to` 为空时补上自己）。本 change 的 Impact 声明 card-def.ts「签名不变」，且 M1 没有任何一张需要它的牌，故**不接**——phase09 注册第一张「用的时候要改目标」的牌时，要么把它接进 `useCard`（在排序与校验之前），要么连同 phase04 的测试断言一起删掉。别让它悬着进 phase09。
- `usableCardsOf` 的返回形状（是否需要带「为什么不可用」的诊断信息给 UI）——phase19 做 UI 时才知道。
