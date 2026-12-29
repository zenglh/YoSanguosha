# Proposal

## Why

Owner 反馈 Web 版牌桌操作不够顺手：确认出牌只能点托盘按钮；对手装备区只显示名称条、判定区未渲染，自己的装备/判定也没有可读提示，牌面小字和技能文本在牌桌上不可见。

## What Changes

- 新增 `src/web/selection.ts` 纯函数 `canRightClickConfirm(requestKind, selection, candidate, clickedCardId)`：只认「出牌询问（`use-card`）+ 右键的正是当前选中牌 + `canConfirmPlay` 已满足」。
- `src/web/table.ts` 手牌节点增加 `contextmenu` 监听 → `onCardConfirm` 回调；`src/web/main.ts` 的 `onCardConfirm` 用纯函数守卫，通过后直接调用确认按钮同一条 `submitCurrent(true)`。右键不选牌、不翻牌、不触发弃牌/响应/技能询问；保留取消钮、取消选中与原有左键流程。
- 新增 `src/web/info.ts`：从 `src/data/cards.json`、`virtual-cards.json`、`equips.json`、`skills.json`、`generals.json` 派生 `generalTooltip` / `equipmentTooltip` / `judgmentTooltip` 模型，不在 DOM 层硬编码文案。
- 新增 `src/web/tooltip.ts` `InfoTooltip`：`position:fixed`、`pointer-events:none`、跟随鼠标并在视口边缘翻面；`table.ts` 用 `data-info` 委托把武将立绘、装备牌、判定牌绑定到同一信息卡。
- `table.ts`：对手 `.judge` 由空壳补渲染 `player.judgeZone`（实体延时锦囊用 delay 小图，虚拟兵粮寸断用其子牌卡面原样）；对手装备/判定、自己看板/装备/判定全部登记悬停模型。原生 title 从 `.tile`/`.selfbar` 挪到 `.nm`，避免与信息卡叠显。
- `style.css` 追加 `.ui-tooltip` 样式。
- 新增 `tests/web-ux-hover-confirm.test.ts` 覆盖右键确认条件与悬停信息映射。

## Impact

- 修改：`src/web/main.ts`、`src/web/table.ts`、`src/web/style.css`、`tests/web-ux-hover-confirm.test.ts`（新）、`src/web/selection.ts`。
- 新增：`src/web/info.ts`、`src/web/tooltip.ts`、本 change、决策档。
- 引擎规则、数据、AI、Agent 接口、素材：零改动；无新依赖。

## Non-Goals

- 右键不用于翻牌/取消/查看牌面；不把右键确认扩展到弃牌、响应、技能选牌等其他询问。
- 不重构 Web 布局，不改引擎协议，不改手机触屏既有按钮路径。
