# Tasks

## 1. 规范与设计

- [x] 1.1 决策档 `docs/decisions/20261229-牌桌节拍与过程反馈.md`
- [x] 1.2 OpenSpec change `phase38-polish-play-table-pacing`（proposal / design / tasks / specs delta）

## 2. 节拍与档位

- [x] 2.1 新增 `src/web/pace.ts`：`Pace`、`DEFAULT_PACE`、`HOLD_MS`、`holdMs`、`parsePace`、`resolvePace`
- [x] 2.2 `main.ts` 接入 `pace`：URL 参数优先、localStorage 持久化、`#btnPace` 切换
- [x] 2.3 `table.ts` 增加 `onPace` 回调、`#btnPace` 按钮与 `setPace`；`style.css` 复用 `.logbtn`
- [x] 2.4 `onNotify` 删除散落 sleep，统一按 `holdMs` 停留并在停留后清理 arrows/aimed/effect

## 3. 过程反馈

- [x] 3.1 出牌/响应新节点方向性入场动画（旧主牌不重播）
- [x] 3.2 箭头 `pathLength=1` 描线动画；判定框入场动画
- [x] 3.3 受击闪红抖动（`.hit`）、回复绿色 `+N` 飘字（`EffectView.kind='heal'`）
- [x] 3.4 `ANNOUNCE` 字幕与 `TurnStart` 回合字幕

## 4. 验证与审查

- [x] 4.1 新增 `tests/table-pacing.test.ts`（档位解析、停留表、快慢关系、未收录类型 0ms）
- [x] 4.2 `pnpm lint && pnpm test && pnpm build`
- [x] 4.3 独立审查 agent 对抗式审查，修复发现并复验（round 1 修复后 round 2 复审通过，无阻断/重要/一般残余）
- [x] 4.4 虚拟时钟 probe 复测快/慢总时长；浏览器验证按钮切换、data-pace、动效类名与字幕（截图/证据）
- [x] 4.5 更新 `CLAUDE.md` 里程碑与决策索引，启动应用交人工验收
