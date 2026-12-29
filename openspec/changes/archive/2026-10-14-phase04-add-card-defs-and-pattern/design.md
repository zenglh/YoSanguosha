# Design

## Context

动机与范围见 `proposal.md`。需求见 `specs/engine/card-system/spec.md`。

既有形状约束做法：

- 本项目的牌是**数据记录**（`Card`：`objectName` / 花色 / 点数 / 类型），不是 C++ 子类。`src/data/cards.json` 是 108 行的手写表，`deck.ts` 按 `objectName` 具现化。
- 技能体系是 `TriggerSkill`（事件驱动、全 async）。**牌的行为不是事件**——它是「这张牌能用吗、能瞄谁、用了干什么」，是一组被主动调用的纯判定与副作用函数。
- `Room.trigger` 是 async，`CardDef` 的方法签名是否 async 需要逐个决定（见 D1）。
- `docs/decisions/20261012-目标合法性放引擎校验.md` 已经定了 `targetFilter` 的签名形状与「引擎侧强制校验」这条与参照仓库不同的路线。
- `src/engine/agent.ts` 的 `CardRequest.pattern` 现在是裸字符串（`'jink'`），只被测试当标签用。

## Goals / Non-Goals

**Goals:**

- 给「牌型 → 行为」一个**可注册、可回退到默认**的定义面，让 phase09/11 只写差异部分。
- 表达式匹配器按参照仓库语义逐符号做对，尤其那几个与直觉相反的运算符。
- 禁限判定能表达「本回合不能使用某类牌」与「永久不能打出某类牌」。

**Non-Goals:**

- 不实现任何具体牌的行为（phase09/11）。
- 不做用牌主流程、事件序列、目标合法性校验的**接线**（phase05）——本 change 只交付定义面与被调用的方法。
- 不做逐目标结算与可中断（phase06）。
- 不做位置段（依赖 M2 的自定义牌区容器）。
- 不做参照仓库那套 `Card` 虚函数继承体系与 108 个子类。

## Decisions

### D1：`CardDef` 是「接口 + 注册表 + 默认实现工厂」，不是类继承体系

```ts
interface CardDef {
  isAvailable(player): boolean;
  targetFixed(): boolean;
  targetFilter(selected, candidate, self): boolean;
  targetsFeasible(targets, self): boolean;
  onUse(room, use): Promise<void>;
  onEffect(room, effect): Promise<void>;
  getHandlingMethod(): HandlingMethod;
}
```
注册表是 `Map<objectName, CardDef>`；未注册的 `objectName` 回退到 `defaultCardDef`。

- **被否**：C++ 那样的 `Card` 抽象基类 + 每牌一个子类。我们的牌实例是 JSON 表具现化出来的记录，引入类继承要把 108 张牌的数据变成 108 个类，且与「不假定一卡一实体」的要求相悖。
- **同步/异步分层**：前三项判定是**纯同步**（会被 UI 的候选高亮频繁调用）；`onUse` / `onEffect` 是**异步**（要走事件总线、可能询问玩家、可能 await 动画）。

### D2：表达式先解析成结构，再匹配；解析结果按表达式字符串缓存

参照仓库在每次 `match` 里重新切分字符串。本项目改为：解析一次得到结构化表达式（子式数组 → 段数组 → 值数组），缓存键就是表达式字符串，`match` 只走结构。

- **被否**：照搬「每次 match 重新解析」。表达式在候选高亮这类热路径上会被反复求值，重复解析纯属浪费，且解析与匹配混在一起难以单测。

### D3：牌名段支持三种写法，取代参照仓库的类名 + 别名表

`%objectName` / 裸 `objectName` / 牌型类别（`basic` / `trick` / `equip`）。参照仓库用 Qt 类名并维护一批别名（`slash` = 类 `Slash`），本项目没有类，`objectName` 本身就是稳定类型键，别名表是纯负担。

### D4：位置段**报错**而不是静默忽略

参照仓库的第四段（`hand` / `equipped` / 自定义牌区）依赖 `Player.piles`，本项目没有。解析器遇到位置段抛错。

- **被否**：静默忽略该段。那会让一个写错（或来自参照仓库文档照抄）的表达式看起来正常工作，而实际少了限制条件——这类静默错误在结算里极难排查。

### D5：`targetFilter` 沿用项目自己的签名

`targetFilter(selected, candidate, self)` 逐候选返回布尔；`targetsFeasible(targets, self)` 判断整组。理由见 `docs/decisions/20261012-目标合法性放引擎校验.md`（引擎侧强制校验，人类与 AI 共用一套规则）。参照仓库的 `(targets, to_select, Self)` 形状是给客户端 UI 用的，不适用。

### D6：禁限表放玩家身上，按处理方式分组

```ts
readonly cardLimitation: Map<HandlingMethod, CardLimitationRule[]>
// CardLimitationRule = { pattern: ExpPattern, singleTurn: boolean }
```
值存的是**已解析的规则对象**，不是裸表达式串——规则在**登记时**就解析（复用 D2 的缓存），写错的表达式在登记点抛错而不是拖到查询。

「本回合 / 永久」用显式布尔字段 `singleTurn` 表达，**不**沿用参照在表达式尾部加 `$1` / `$0` 的写法：那个后缀会和点数段的数字混在一起，难解析也难读。

**与 phase03 的 `history` 分开**：`history` 是**计数**（本回合用过几次），禁限表是**禁限**（本回合/永久不能用什么）。两者机制独立，清空时机相同（都由 phase07 在出牌阶段进出时清）。

### D7：`CardRequest.pattern` 升级为表达式，但保持向后兼容

裸牌名（`slash`）在 D3 的写法里本来就合法，所以现有调用点（含 `tests/smoke.test.ts` 里的 `'jink'`）不需要改。

## Risks / Trade-offs

- **运算符语义与直觉相反（最高）** → `#` 是子式之间的**或**、`|` 是段之间的**且**、`,` 是段内的**或**、`+` 是牌名段内的**且**。任何人（包括实现者）都会凭直觉写反。缓解：测试表逐符号各一条，且用例的措辞要能把写反暴露出来——例如 `spade|5#heart` 必须同时断言「黑桃 5 命中」与「红桃 K 命中」，只测一个看不出 `#`/`|` 是否互换。
- **位置段报错会让某些表达式不可用** → 缓解：报错信息写明「位置段尚未支持，属 M2」，并记入 proposal 的偏离清单。
- **`onEffect` 的参数结构可能与 phase06 冲突** → 本 change 定义最小的效果上下文（来源、目标、牌），phase06 加字段是纯追加。记为 Open Question。
- **禁限规则串的解析失败** → 登记时解析一次并抛错，而不是等到查询时才炸。这样错误的表达式在登记点就被抓住。
- **`CardDef` 的默认行为可能不符合某张牌的预期** → 缓解：默认行为的每一条都写测试（需求里已有六条场景），phase09/11 覆写时以这些为基准。

## Migration Plan

无部署、无数据迁移。落地顺序见 `tasks.md`，每步结束 `pnpm lint && pnpm test && pnpm build` 保持绿。`agent.ts` 的 `pattern` 类型放宽不改变现有行为。

## Open Questions

- `onEffect` 的效果上下文结构（来源、目标、牌之外还要什么字段）——phase06 做逐目标结算时会给出真实需求，届时追加字段。
- 禁限规则的「本回合 / 永久」标记，是照搬参照仓库在表达式尾部加后缀，还是用一对平行数组。实施时按「哪个更好测」定，两种都在 spec 的语义范围内。
- `onUse` 的 `CardUseStruct` 现在已存在（`types.ts`），但它是否够用要等 phase05 接线时才知道；不够则追加字段。
