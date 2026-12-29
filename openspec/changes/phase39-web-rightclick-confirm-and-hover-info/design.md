# Design

## Context

现状 `table.ts` 只有手牌 `click` → `onCardClick`；确认统一走 `.pb.confirm` → `submitCurrent(true)`。对手装备区 `renderEquips` 已有 name-strip 图，自己对内装备/判定在 `syncSelf` 重建；对手 `.judge` 只有空 div 从未填充。原生 title 只能显示牌名/距离，不能展示技能/效果。

## D1 右键确认出牌

- 纯函数 `canRightClickConfirm` 在 `selection.ts`：`requestKind === 'use-card' && selection.card?.id === clickedCardId && canConfirmPlay(candidate, selection)`。
- `TableCallbacks` 增 `onCardConfirm(card)`；`syncHand` 新建手牌节点时挂 `contextmenu`：`event.preventDefault()` 后回调。只挂在 `.hand .c` 上，非手牌区不触发。
- `main.ts::onCardConfirm` 再次用纯函数校验（current/kind/play/playCandidate），通过调用 `submitCurrent(true)`——与确认按钮同一函数、同一 `playAnswer`、同一 `humanAgent.submit`、同一清理/渲染。
- 语义：未选中/右键别的牌/目标数不足/非 use-card/翻面或弃牌/响应等均不触发；右键永远不改变选中状态。原生右键菜单仅在牌上被抑制。不会破坏取消：cancel 按钮、取消选中逻辑不变。

## D2 悬停信息卡

- `info.ts` 直接读权威 JSON，导出三纯函数；`generalTooltip` 对无 `generalId` 或表外 key 返回 undefined（隐藏，不编造）。技能列表取 `generals.json` 的 `skills`，仅当 `player.isLord` 时追加 `lordSkill`，名称/描述取自 `skills.json`；体力用实时 `hp/maxHp`。装备 title/desc 取 `cards.json`，slot/range 取 `equips.json` + `slotLabel`。判定 title/desc 合并 `cards.json` 与 `virtual-cards.json`（兵粮寸断来自后者）。
- `tooltip.ts` `InfoTooltip` 创建 `#uiTooltip` 到 `document.body`，纯 DOM API textContent；`pointer-events:none` 不拦截点击；`show(model,x,y)` 同一模型仅移动，不重建；`move` clamp 在视口 8px 内并右侧/底部不够时翻到左/上；`hide` 清 hidden。
- `table.ts`：`sync()` 开始清空 `infoModels` 并隐藏 tooltip，随后重建：每个对手立绘 `.art.dataset.info=general:<seat>`；`renderEquips` 给每张装备 img data-info=`equip:<seat>:<slot>`；新增 `renderJudges` 填 `.judge` 并 data-info=`judge:<seat>:<cardId>`；`syncSelf` 给自己 `.gcard` general:<seat>、每个有牌装备槽 `slotNode` equip:<seat>:<slot>、每张判定 img judge:<seat>:<cardId>`。`handleInfoMove` 在 stage 上委托 `pointermove/pointerover`，`closest([data-info])` 查模型 show；无目标隐藏。`pointerleave` 隐藏。
- 原生 title：`.tile.title` 改挂 `.nm.title`（距离提示仍可用但不与立绘信息卡叠显）；`.selfbar.title` 移除（身份已在 infobar 可见）。

## Risks / Limits

- 无 jsdom 测试环境：DOM 绑定由 `pnpm build` 类型检查 + 纯函数单测 + dev/build 运行验证；未做真实浏览器自动化点击（时间与环境限制），需人工验收。
- tooltip 在每次 `sync()` 重绘时隐藏，鼠标需再移动触发；避免悬停到已消失牌。
- 右键仅 use-card；若 owner 希望弃牌也能右键确认，只需扩展纯函数 kind 白名单并改测试。
