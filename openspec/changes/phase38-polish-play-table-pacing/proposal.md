# Proposal

## Why

第一版 1v1 实机反馈：出牌间隔太短、牌「一下子就出去了」、缺少过程反馈。根因在 `src/web/main.ts` 的 `onNotify`：节拍只挂在 6 类通知上（用牌/响应 700ms、伤害 450ms、判定 900ms、回合结束 300ms），其余可见通知 0ms，多个事件落在同一帧被浏览器合并成一帧；出牌区是静态替换，没有入场与描线过程。虚拟时钟实测 seed 7 的 1v1：整局 49.5s，200 条通知里 40+ 簇在 20ms 内连发，开局回合开始/阶段切换/摸牌/询问全部落在同一毫秒。

owner 确认按「集中节拍表 + 过程反馈动效」方案实施，并要求增加快/慢档设置。

## What Changes

- 新增 `src/web/pace.ts`：集中定义每种通知在快/慢两档的停留时长 `HOLD_MS`、默认档 `slow`、`holdMs` / `parsePace` / `resolvePace` 纯函数。
- `main.ts` 的 `Presenter.onNotify` 删除散落的 `if … await sleep`，统一在末尾按当前档位 `await holdMs(pace, type)` 并在停留结束后清理箭头/瞄准/短暂效果。
- 慢档（默认）采用提案数值；快档沿用原主干数值并给新增停留事件较短时长。`?pace=fast|slow` 合法值优先于 `localStorage`（键 `sgs.table.pace`）；非法 URL 值忽略，按存储值，二者都无合法值则默认 `slow`。
- 牌桌日志栏标题行增加节奏切换按钮 `#btnPace`（`节奏：慢` / `节奏：快`），点击即切换并持久化，局中即可生效。
- 过程反馈（仅 `src/web/table.ts` 与 `src/web/style.css`）：
  - 新出的主牌/响应牌带方向性入场动画（己方从下方手牌方向，对手从上方座位方向），旧主牌不重播；
  - 目标方向箭头描线入场；判定框入场动画；
  - 伤害/失去体力：受击座位武将卡闪红并轻微抖动，保留 `-N` 飘字；回复体力：绿色 `+N` 飘字；
  - 摸牌、弃牌、获得牌、装备、延时锦囊、技能生效、回复、无懈、濒死等原本静默的通知复用已脱敏的日志文案作为中央字幕；回合开始显示「X 的回合」。
- 同步测试（`tests/table-pacing.test.ts`）、决策档、`CLAUDE.md` 里程碑记录。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `ui/table-feedback`：新增牌桌节拍、过程反馈动效、快/慢档设置三条要求。

## Impact

- Web：新增 `src/web/pace.ts`；修改 `src/web/main.ts`、`src/web/table.ts`、`src/web/style.css`。
- 引擎、AI、数据、日志格式与规则：不改。所有停留只发生在 Web Presenter，测试用 `nullPresenter`/记录型 Presenter 不受影响。
- 依赖：不新增。

## Non-Goals

- 不做手牌飞行轨迹克隆、粒子、音效、语音。
- 不做逐通知自定义时长设置面板；只有快/慢两档与集中表。
- 不改 AI 思考时长、不改变任何引擎时序语义、不删除日志或改变脱敏口径。
