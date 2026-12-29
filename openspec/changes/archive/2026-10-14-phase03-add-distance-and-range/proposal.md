# Proposal

## Why

距离与攻击范围在 M0 只是骨架：`Player.distanceTo` 用 `players.length` 算环形距离（**把死亡玩家也算进去**），`Player.attackRange` 恒返回 1，两者全仓零调用者。但 phase05 的用牌流程、phase09 的【杀】目标合法性、phase11 的【顺手牵羊】（距离 ≤1）与【借刀杀人】（攻击范围内）全部以它为输入。

同时，「本回合已使用过几次某牌」这类计数要靠一个出牌历史结构（phase07 的出牌阶段循环要清空它、phase09 的【杀】每回合限一次要读它），而它现在不存在。

## What Changes

- **重写座位环形距离**：只数存活者；自己到自己为 0；任一方死亡短路为 0；固定距离覆盖优先于一切；技能修正累加；最后加调用方给的临时修正；下限钳到 1。
- **技能加一个可选的同步距离修正钩子**（骑乘技能等），`distanceTo` 保持**同步**——距离在热路径与 UI 上都用得到，不能变 async。
- **重写 `attackRange`**：无武器为 1；有武器取 `max(1, 武器范围)`；技能额外值累加；技能的固定值整体覆盖一切。
- **新增 `inMyAttackRange`**：距离在攻击范围内。
- **新增 `canSlash`**：非自己、存活、未被禁止指定、在攻击范围内，**并含每回合次数限制**。
- **新增 `Player.history`** 出牌历史：本回合各牌型的使用次数，含增、清、查与【杀】计数。
- **新建 `src/data/equips.json`** 装备元数据表（`objectName → { slot, range? }`），供攻击范围与后续 phase14 的装备槽位使用。
- **修正 M0 的一个错误**：`src/engine/types.ts` 的 `EquipSlot` 两个值写反了——`OffensiveHorse` 现为 `'+1'`、`DefensiveHorse` 现为 `'-1'`，而参照仓库里 `DefensiveHorse` 的默认修正是 **+1**（命名与直觉相反，`card-fields.md` 已记过这一点）。该枚举全仓无调用者，改它零回归。
- **BREAKING**：`Player.distanceTo(target, distanceFix?)` 与 `Player.attackRange(includeWeapon?)` 的签名会扩展（原本各只有一个参数或无参）。

## Capabilities

### New Capabilities

- `engine/distance`: 座位之间的环形距离、攻击范围、距离修正的聚合方式，以及「能否对某角色使用【杀】」的判定。
- `engine/card-usage-history`: 玩家在本出牌阶段内已使用过的牌型与次数，供每回合次数限制与后续技能查询。

### Modified Capabilities

（无。`openspec/specs/` 当前为空——所有主 spec 由 change 归档产出，本 change 是这两个 capability 的首个来源，全部需求按 ADDED 写。）

## Impact

**新增文件**
- `src/data/equips.json` —— 装备元数据（入 git 的手写权威数据）
- `src/engine/equipment.ts` —— 读该表 + 按 `objectName` 查槽位与范围
- `tests/equipment.test.ts`、`tests/distance.test.ts`、`tests/history.test.ts`

**改动既有文件**
- `src/engine/player.ts` —— 重写 `distanceTo` / `attackRange`，新增 `inMyAttackRange` / `canSlash` / `history` 及其增删查
- `src/engine/room.ts` —— 新增同步修正的聚合入口（`correctDistance` / `correctAttackRange` / `correctSlashLimit`）与 `isProhibited` 桩
- `src/engine/types.ts` —— 修正 `EquipSlot` 的取值
- `src/engine/event.ts` —— 给 `TriggerSkill` 加四个可选的同步钩子 `distanceCorrect` / `attackRangeExtra` / `attackRangeFixed` / `slashLimitExtra`
- `src/engine/index.ts` —— 导出新模块

**下游依赖**
- phase05 的用牌流程读 `canSlash` 与 `attackRange`；phase09 的【杀】读次数限制；phase11 的【顺手牵羊】读 `distanceTo`
- `src/data/equips.json` 的键必须与 `cards.json` 的 `objectName` 完全一致，否则查不到槽位
- 本 change 把 phase04 原定的 `history` 数据结构**提前做掉**（理由：`canSlash` 的次数限制需要它，而 03 与 04 互不依赖，提前做才不必让 03 依赖 04）。phase04 的范围相应减去 `history`

**与参照仓库的行为偏离（有意）**

1. 不引入 `removed`（阵亡/移除）状态——M1a 只有存活/死亡两态，因此不做参照仓库那个 `-1` 哨兵值。将来引入 `removed` 时再补。
2. 每回合次数限制的实现沿用本项目的 `history` 计数，不照搬参照仓库的 `TargetModSkill::Residue` 技能家族（后者是给「不限次数」类技能用的，phase14 装备【诸葛连弩】时再引入）。本 change 用一个更简的同步钩子 `slashLimitExtra` 表达「上限提高」。
3. **`EquipSlot` 的取值改成描述性字符串**（`'offensiveHorse'` / `'defensiveHorse'`），不再用 M0 那两个写反的数字（`'+1'` / `'-1'`）。距离修正由槽位推出，值里不重复编码那个数字。
4. **`addHistory` 自带出牌阶段门槛**：参照把「只在出牌阶段计数」放在调用点（`Room::useCard`），本项目放进记录入口。
5. **`inMyAttackRange` 对已死亡的目标返回假**。参照经「死亡短路为 0」得 `0 <= range`，实际返回**真**；本 change 的 spec 明确要求排除死亡目标，故实现里加了一道 `!target.alive`。这是有意偏离。
6. **【杀】的计数键登记三个**（`slash` / `thunder_slash` / `fire_slash`），即使 M1a 的牌堆只有标准版【杀】——spec 要求总计数是多个键之和，只登记一个键则该需求无从验证。
