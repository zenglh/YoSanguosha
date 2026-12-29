# Proposal

## Why

phase15 让「身份」活了，但角色还是匿名的：`Player.generalId` 声明了从来没人写，`Player.kingdom` 同样——而**势力是主公技的前提**（护驾要认魏、救援要认吴）。没有武将，一局身份局就是四个没有名字、没有势力、体力一律 4 的方块。

这一条把武将带进来：60 个武将的数据、选将流程、以及身份局字段的落位。

## What Changes

- **新增 `src/data/generals.json`（手写，入 git）**：60 个标准武将的元数据——`objectName`（拼音 key）/ `name`（中文名）/ `kingdom` / `maxHp` / `gender` / `lordSkill`（只有四个主公有）。
- **新增 `src/engine/general.ts`**：读表 + 选将流程。
  - **主公先选**：从池子里取 **5** 张候选，选 1；
  - **其余角色依次各 4 张**，选 1；
  - **落地**：设武将 key / 势力 / 性别 / 体力上限（当前体力同步设为上限），若是主公再调 phase15 的 `applyLordBonus`。
- **被选走的武将不再出现在别人的候选里**（池子是共享的，逐人递减）。

> **口径偏差（要记的）**：里程碑表把本 change 写成「名字/势力/体力/性别/**技能名**」。本 change **不收录那 56 个非主公将的技能名**——两个理由：① M1 对它们零消费者（武将技能是 M2 的事）；② **取不到可靠的 key**（技能 key 在技能类的构造函数里，而武将那边只写 `addSkill(new Foo)` 给类名；`lang` 文件里还混着 `["#caocao"] = "魏武帝"` 这类称号行）。硬填会填错，错了没人发现。4 个主公技的 key 由 `lordSkill` 字段承载 ✓ phase17 的唯一数据依赖不丢。

## Capabilities

### New Capabilities

- `rules/general-selection`: 武将数据长什么样、选将怎么进行（顺序与候选数）、选完之后哪些角色字段落位。

### Modified Capabilities

（无。）

## Impact

**新增文件**
- `src/data/generals.json` —— 60 条手写权威数据
- `src/engine/general.ts` —— 读表 + `generalOf` + `selectGenerals`
- `tests/general.test.ts`

**改动既有文件**
- `src/engine/index.ts` —— 导出
- `tests/helpers.ts` —— 初始化钩子（phase15 已加，本 change 会用它造有武将的玩家）

**数据来源**：参照仓库 `D:\GitRepository\QSanguosha` 的 `standard-{wei,shu,wu,qun}-generals.cpp`（四国各 15，**体力就是构造第 4 参**）+ `lang/zh_CN/Package/Standard*General.lua` 的中文名。**注意那 60 将是「标准版与风火林山混编」**（`docs/decisions/20261012-军争篇与风火林山的纳入时机.md` 已定口径），不是官方那个 25 将的标准包。
