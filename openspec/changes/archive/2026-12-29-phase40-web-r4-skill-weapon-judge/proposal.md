# Proposal

## Why

Owner 要求先完善 Web 端，把 Godot R4 验证过的交互对齐到真实引擎路径：玩家武将技能在手牌左侧有可见按钮与悬停说明；丈八蛇矛可从装备区发起待选 2 张手牌的真实转化出牌；判定牌横置 90° 平铺。

## What Changes

- 新增纯模块 `src/web/r4-interactions.ts`：`buildSkillButtons`（active / skill-invoke / viewAs / disabled+原因）、`firstViewAsCandidate`、`canArmWeapon`/`armWeapon`/`toggleWeaponPick`/`weaponCandidateForPick`/`weaponBannerText`、判定牌 `judgeTapAttrs`。
- `table.ts`：玩家看板改为 `gcard | skilldock | handcol | platter`，把技能按钮渲染到手牌左侧，复用 `#uiTooltip` 悬停信息卡（名/描述/可用或不可用原因），删除旧手牌头 `.skills` 按钮避免两套；自己装备区丈八蛇矛槽可点击、可高亮待选；判定牌 DOM 加 `.judge-tapped[data-orientation=tapped-90]` 包裹。
- `main.ts`：技能按钮点击/Q：active → `humanAgent.submit({skill})`（`room.invokeActiveSkill`）；invoke → `submitCurrent(true)`；viewAs（龙胆）→ 选中引擎当前请求里已有虚拟候选；禁用不提交。丈八蛇矛：点武器 → 待选（只记两张实体手牌）→ 匹配引擎 `usableCardsOf` 已生成的 Spear 虚拟【杀】（真实特征 id<0、slash、恰好两张子牌；引擎不设 viewAsSkill）→ 自动写入 `play`，唯一合法目标预选、多目标仍点选 → 右键/确定走原 `submitCurrent(true)` → `playAnswer → humanAgent.submit → room.useCard`。Esc/再点武器取消。
- `info.ts`：丈八蛇矛 tooltip 追加主动使用段。`style.css`：技能栏、武器可点/待选高亮、判定牌横置90°样式。
- 测试 `tests/web-r4-interactions.test.ts`（9 例）：技能按钮状态、禁用原因、主公技、武器点选/取消/重选/1张不匹配/2张匹配/提示、真实 Room 引擎 Spear 候选匹配 + `playAnswer`，判定 class，tooltip 主动段。

## Impact

只改 Web：新增 `src/web/r4-interactions.ts`、`tests/web-r4-interactions.test.ts`、本 change、决策档；修改 `src/web/main.ts`、`table.ts`、`info.ts`、`style.css`。引擎/数据/AI/Agent 接口零改动（引擎已实现龙胆与丈八真实转化，无缺口）。

## Non-Goals

不在 UI 伪造虚拟牌/结算；不新增引擎技能；不实现手机触屏专用交互；不改 Godot 目录。
