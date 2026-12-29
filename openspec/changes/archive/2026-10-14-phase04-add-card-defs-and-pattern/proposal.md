# Proposal

## Why

牌表现在只有**身份**（`objectName` / 花色 / 点数 / 类型 / 描述），没有**行为**。`src/engine/types.ts` 的 `Card` 是纯数据记录，「这张牌能在什么时机用、能指定谁、用了之后干什么」三件事在全仓没有任何落点。phase05 的用牌主流程、phase09 的基本牌、phase11 的锦囊全部要先有一份「牌型 → 行为」的定义面。

同时，判定「某张牌是不是【闪】/是不是红色 / 点数是否在 3~9 之间」这类问题，现在只能拿 `objectName` 字符串做全等比较。参照仓库用一套表达式语言（`ExpPattern`）覆盖牌名、花色、点数、位置四个维度，【乐不思蜀】的判定、`isCardLimited` 的禁限表、技能候选过滤都靠它。

## What Changes

- 新增 **`HandlingMethod`** 枚举：一张牌被如何处理（使用 / 打出 / 弃置 / 重铸 / 拼点 / 无）。
- 新增 **`CardDef`** 接口：牌型的行为定义面——是否可主动使用、是否目标固定、逐候选的目标过滤、整组目标是否可行、使用时做什么、对单个目标生效时做什么、如何处理。**按 `objectName` 索引**，不假定「一卡一实体」。
- 新增 **`ExpPattern`** 解析与匹配器：支持牌名段（含牌型类别与取反）、花色段（含颜色）、点数段（含单值、字母、区间）与六种运算符。
- 新增 **`isCardLimited`**：按「处理方式 → 禁限表达式列表」判断某张牌在某种处理方式下是否被禁止。
- 新增**默认行为**：给「不做任何特殊处理」的牌型一份可直接复用的默认 `CardDef`，让 phase09/11 只需写差异部分。
- **不在本 change 内**：任何具体牌的行为实现（【杀】/【闪】/【桃】属 phase09，锦囊属 phase11）；用牌主流程与事件序列（属 phase05）；逐目标结算与中断（属 phase06）；目标合法性由引擎强制校验的接线（属 phase05）。

## Capabilities

### New Capabilities

- `engine/card-system`: 牌型的行为定义面（怎么判断可否使用与可否瞄准、使用时与生效时做什么）、牌面属性的表达式匹配语言，以及「某种处理方式下某张牌是否被禁止」的判定。

### Modified Capabilities

（无。`openspec/specs/` 当前为空——所有主 spec 由 change 归档产出，本 change 是该 capability 的首个来源，全部需求按 ADDED 写。phase05 会向同一 capability 增量追加。）

## Impact

**新增文件**
- `src/engine/card-def.ts` —— `CardDef` 接口与默认行为工厂、按 `objectName` 的注册表
- `src/engine/exp-pattern.ts` —— 表达式解析与匹配
- `src/engine/card-limitation.ts` —— 处理方式与禁限判定
- `tests/exp-pattern.test.ts`、`tests/card-def.test.ts`、`tests/card-limitation.test.ts`

**改动既有文件**
- `src/engine/types.ts` —— 加 `HandlingMethod`
- `src/engine/player.ts` —— 加禁限表的登记/清除与 `isCardLimited`
- `src/engine/index.ts` —— 导出新模块
- `src/engine/agent.ts` —— `CardRequest.pattern` 由裸字符串改为可接受表达式（保持向后兼容：`slash` 这种裸牌名仍能用）

**下游依赖**
- phase05 的用牌主流程调 `CardDef.targetFilter` / `targetsFeasible` 做**引擎侧**强制校验（见 `docs/decisions/20261012-目标合法性放引擎校验.md`——这是本项目与参照仓库唯一一处有意不同的行为）
- phase09/11 按 `objectName` 注册具体 `CardDef`
- phase07 的出牌阶段循环要清空本 change 引入的禁限表（与 phase03 的 `history` 同源，但清空时机相同）

**与参照仓库的行为偏离（有意）**

1. **牌名段的匹配口径不同**。参照仓库的牌名可以写 Qt 类名（`Slash`）、`%objectName`、或整数牌 id；本项目没有「每牌一个类」，因此支持三种写法：`%objectName`、裸 `objectName`、以及牌型类别（`basic` / `trick` / `equip`）。参照仓库那批类名别名（`slash`=`Slash` 等）在本项目里没有必要——`objectName` 本身就是稳定的类型键。
2. **不做位置段**（`hand` / `equipped` / 自定义牌区）。位置段依赖自定义牌区容器（`Player.piles`），那是 M2 的活。解析器遇到位置段时**明确报错**，不静默忽略——静默忽略会让写错的表达式看起来能用。
3. **`targetFilter` 的签名沿用本项目自己的决定**（`(selected, candidate, self)` 逐候选返回布尔），不照搬参照仓库的 `(targets, to_select, Self)`。理由见 `docs/decisions/20261012-目标合法性放引擎校验.md`。
4. **不做 `Card` 的虚函数继承体系**。参照仓库是 `Card : QObject` + 108 个 C++ 子类；本项目是「一份 [`objectName` → `CardDef`] 的注册表 + 一份默认实现」，牌实例仍是 `Card` 记录。这与「不假定一卡一实体」的要求一致。
5. **表达式匹配只收一张牌，不收 `Player`**。参照的签名是 `match(player, card)`，但那个 `player` 只服务于位置段；本项目没有位置段，收它就是个用不上的参数。位置段落地（M2）时再加回去。
6. **点数段与表达式的合法性在解析时校验**，写错立刻抛错（登记禁限规则时就在登记点炸）。参照是匹配时按需取用。
7. **禁限规则的「本回合 / 永久」用显式布尔参数**，不往表达式尾部塞 `$1` / `$0` 后缀——后缀会与点数段的数字混在一起，难解析也难读。
8. **只有牌名段能用 `+` 连词**；花色段或点数段写了 `+` 直接报错（参照不校验，会静默按字面量比对而不命中）。
9. **空子式不命中任何牌**。参照的实现里零因子的子式会命中一切（`every([])` 恒真），本项目明确让它不命中——`setCardLimitation('use', '')` 不该禁掉所有牌。
10. **`CardDef.isAvailable` 收两个参数**（`player` + `card`）。参照的签名只有 `player`，因为那边「牌」是方法所属对象；本项目的定义是按牌型注册的数据对象，要判「被禁限」就得知道**具体哪张牌**（禁限规则是表达式，同牌型不同花色点数可能结论不同）。
11. **`^.` 永不命中**。参照在剥 `^` 之前就判了 `name == "."`，于是这个退化写法恒命中；本项目按「`.` 是通配、取反即「不是任意牌」」处理，逻辑上就是永不命中。
12. **区间的端点也接受字母**（`A~K` = 1~13）。参照的区间端点走整数解析，写字母会退化成 `0~0` 即恒不命中；本项目把它当合法超集处理。
13. **只有整串没有实质内容（去掉分隔符与空白后为空）的子式才不命中**；`.` 是显式通配、算实质内容，所以 `.|` 仍有命中。
14. **`clearCardLimitation` 默认清全部**（照参照 `player.h:275` 的默认参数），要只清本回合的得显式传 `true`。
