# Design

## Context

动机与范围见 `proposal.md`。需求见 `specs/engine/distance/spec.md` 与 `specs/engine/card-usage-history/spec.md`。

既有形状约束做法：

- `Player.distanceTo` / `Player.attackRange` 是 M0 骨架，**全仓零调用者**（已 grep 确认）。所以本 change 是纯改写 + 加新方法，回归面极小。
- `Player.equips` 是 `Map<EquipSlot, Card>`，槽位由 map 的键承载——装备的槽位不需要额外字段，但需要一张「牌型 → 槽位」的表来查。
- 本项目技能是 `TriggerSkill`（`triggerable` / `cost` / `effect`，全是 **async**），挂在玩家身上。距离修正不是事件、不询问玩家，用 async 会污染整条距离调用链。
- 参照仓库的距离修正走独立的 `DistanceSkill` 技能家族（`src/core/skill.h:260-266`），由引擎累加（`src/core/engine.cpp:914-922`）——**不是事件**。
- `cards.json` 的字段在 phase01 的 spec 里钉死为六个（`objectName`/`name`/`suit`/`number`/`type`/`desc`），不含攻击范围。

## Goals / Non-Goals

**Goals:**

- 距离与攻击范围用参照仓库的语义算准，尤其是**方向**与**修正顺序**这两处最容易写错的地方。
- 距离计算保持**同步**，任何调用方（含 UI 显示）都不需要 await。
- 「能否对某人使用【杀】」有唯一判定入口，供 phase05/09 复用。

**Non-Goals:**

- 不做 `removed`（阵亡/移除）状态与其 `-1` 哨兵——M1a 只有存活/死亡两态。
- 不做「不限距离」类技能家族（`TargetModSkill::DistanceLimit` 与 `SlashNoDistanceLimitSkill`）——那是 phase14 装备与 M2 技能的活。本 change 只留攻击范围与修正两个钩子。
- 不做 `isProhibited`（禁止指定目标）的实现——本 change 留一个恒返回「未禁止」的桩，真实现属 phase04/05。
- 不做装备的安装/卸载（`onInstall`/`onUninstall`）与装备槽位替换——属 phase14。

## Decisions

### D1：距离修正走「技能上的同步钩子」，不走事件总线

给 `TriggerSkill` 加**四个可选同步方法**：`distanceCorrect(from, to)`（返回「我到你」方向的修正）、`attackRangeExtra(self)`、`attackRangeFixed(self)`、`slashLimitExtra(self)`（每回合【杀】上限的额外值——spec 要求「上限可被技能提高」，没有钩子实现不了）。

- **被否**：走事件总线（发 `DistanceCalculating`，技能改 payload）。那样 `distanceTo` 必须变成 `async`，而它被 `inMyAttackRange` / `canSlash` / 目标过滤 / UI 显示同时使用——async 会传染整条链，且距离是纯计算，本质上没有可等待的东西。
- **被否**：新开一个 `DistanceModifier` 注册表。技能已经挂在玩家身上，多一套注册通道只是重复。
- 与参照仓库一致：那边也是独立的 `DistanceSkill` 家族 + 引擎累加，不是事件。

### D2：装备元数据独立成 `src/data/equips.json`

只装 `objectName → { slot, range? }`。

- **被否**：加进 `cards.json` 的第 7 个字段。那要回头改 phase01 已钉死的六字段口径与它的字段断言，跨 change 改规范的成本大于收益。
- **被否**：写在引擎代码里的常量表。phase14 还要用它查槽位，放 JSON 与 `cards.json` 同层，join 点只有一个。

### D3：坐骑的作用方向由**槽位**决定，不引入数值字段

槽位取值区分「使他人到你距离 +1」与「你到他人距离 −1」两种坐骑，方向从槽位唯一推出。

参照仓库是反过来推的：`Horse::location()` 由 `correct` 的**符号**决定槽位（`src/package/standard.cpp:482-487`），因此「进攻马 +1」这种写法会静默变成防御槽。我们固定槽位，把符号关系在数据录入时就钉死，省掉这个坑。

### D4：不引入 `removed` 状态与 `-1` 哨兵

参照仓库的 `distanceTo` 有第四个分支：任一方 `isRemoved()` 时返回 `-1`，被 `canSlash` 与 `inMyAttackRange` 依赖。M1a 没有阵亡/移除的概念，引入一个永不为真的分支是死代码。将来加 `removed` 时再补这个哨兵与它的两个消费点。

### D5：修正 M0 的 `EquipSlot` 取值错误

`src/engine/types.ts` 现在写的是 `OffensiveHorse: '+1'` / `DefensiveHorse: '-1'`，与参照仓库相反（`DefensiveHorse` 默认修正 **+1**，`OffensiveHorse` 默认 **-1**；`card-fields.md` 已记过「命名与直觉相反」）。该枚举全仓零调用者，改正零回归。

### D6：次数限制用 `history` 计数，不照搬参照的技能家族

参照仓库把「不限次数」做成 `TargetModSkill::Residue` 技能家族（返回 >500 即关闭限制）。M1a 只有默认上限 1，本 change 用「计数 + 一个可被技能提高的上限」表达，不做技能家族——那是 phase14【诸葛连弩】的活。

### D7：`canSlash` 的「禁止指定目标」留桩

判定链里保留这一步，但实现恒返回「未禁止」。留桩是为了让 phase04/05 接入时不必改 `canSlash` 的调用方。

### D8：`history` 的键用牌的 `objectName`

参照仓库用 Qt 的类名（`Slash`、`Peach`），因为那边的牌是 C++ 子类。本项目没有每牌一个类，`objectName` 就是稳定的类型标识（`slash` / `peach` / `Crossbow`）。【杀】的总计数取「多个【杀】类键之和」——**三个键现在全部登记**（`slash` / `thunder_slash` / `fire_slash`，`player.ts` 的 `SLASH_KEYS`），照参照的 `getSlashCount`（`player.cpp:905-909`）。即使 M1a 的牌堆里只有标准版【杀】也得三个都登记：spec 要求「总计数是多个键之和」，只登记一个键的话那条需求与它的场景都无从验证。军争篇（M1.5）加入雷杀/火杀时只需往牌表里加牌。

## Risks / Trade-offs

- **距离修正方向写反（最高）** → 参照仓库的语义是「影响他人到我的距离」加在**目标侧**、「影响我到他人的距离」加在**来源侧**，两者都作用于「来源→目标」这一个方向。缓解：表用例必须同时断言**两个方向**（`乙→甲` 变了而 `甲→乙` 没变），只断言一个方向测不出写反。
- **环形距离把死者算进去** → 这正是 M0 的 bug（周长误用 `players.length`）。缓解：用例必须让死者落在**逆时针更近**的那一侧，否则区分不出来——实测把 `aliveCount()` 换成 `players.length` 后，只让死者落在顺时针一侧的用例**照样全绿**（`min(1,3)` 与 `min(1,1)` 同值）。区分用例是 8 人局打死 5/6/7、取 `0 → 4`（正确 1，变异体 4）。
- **修正 `EquipSlot` 影响面** → 已 grep：该枚举只在 `player.ts` 的类型声明与 `equip()` 签名里出现，两者都无调用者。
- **`canSlash` 在非出牌阶段被调用** → 次数限制只在出牌阶段有意义。缓解：判定里读的是 `history` 计数，而计数本身只在出牌阶段累计（需求已限定），所以在别的阶段计数恒为 0，判定自然为真——不需要额外分支。
- **装备表与牌表的键漂移** → 缓解：加一条测试遍历装备表的所有键，断言都能在 `CARD_TABLE` 里找到同名的 `objectName`（`tests/equipment.test.ts` 已覆盖）。
- **`history` 在本 change 之后没有任何清除点** → 「进入出牌阶段清空」由 phase07 在阶段切换处调用（写在 spec 的 Purge 需求里，本 change 不触发）。代价：这个 change 单独落地后，一局内【杀】的计数永不归零，**接 `canSlash` 的那个 change 必须同时接上清除点**，否则会得到「用过一次后再也不能杀」。

**实施后补记的一条风险**：

- **phase14 的【诸葛连弩】要显式记一笔**：参照在调用点判「装备连弩时这次【杀】不计入历史」（`room.cpp:3148-3151`），而本项目的阶段门槛放在了 `addHistory` 内部，届时得挪进门槛或开旁路。

## Migration Plan

无部署、无数据迁移。落地顺序见 `tasks.md`，每步结束 `pnpm lint && pnpm test && pnpm build` 保持绿。

## Open Questions

- 「不限距离」类效果（`DistanceLimit`）的形状：M1a 用不到，phase14【诸葛连弩】与 M2 的【马术】类技能会给出真实需求，届时再定是走 `canSlash` 的参数还是技能钩子。
- 参照仓库的临时修正 `distance_fix` 与 `rangefix` 是两个名字同一用途；本项目合并为一个可选参数，若将来发现某技能需要区分，再拆。
