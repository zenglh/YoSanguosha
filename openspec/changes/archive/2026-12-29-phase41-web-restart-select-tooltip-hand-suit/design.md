# Design

## Context

`main.ts` 原先是顶层模块脚本：`const room/players/humanAgent/table/history` 只建一次，`startSession` 跑完即止；`Table.mount` 清空 `#stage` 后在 `main` 里同时建牌桌与 `aside.log`，`.chooser/.gx-panel/.arrow-layer/#gxPanel` 都相对 `#stage`（当时 `inset:0` 全视口），`#uiTooltip` 挂在 `document.body` 且按 `window.innerWidth/Height` 夹取；`.hand .c` 仅以 `card/<objectName>.png` 为 `background-image`，这些 93×130 素材是牌型通用插画，不含实体牌花色点数（实机数据在 `cards.json` 的 `suit`/`number`，经 `deck.ts` 写入每张 `Card`，原只用于日志/title）。Godot 原型 `godot/prototype` 的 `HAND_ORDER`/`CARD_INFO` 同样只有 `slash/jink/peach/...` 牌型图、mock 数据无 suit/rank，原型并未显示实体牌花色点数；Web 需自行把真实 `Card.suit/number` 叠印出来。

## D1 重开：同一页面内真正重建，不用整页刷新

- `main.ts` 顶层 `room/humanAgent/players/human` 改 `let`，每局由 `beginGame()` 赋值；`history/pendingLog/outcome/aimed/feed/feedSeq/subtitle/arrows/turnSeat/effect/lastAsked/checked/current/play/weaponMode/discard/chosenPlayers/gx` 全部清零或换新。
- `beginGame()`：旧局 `humanAgent.dispose()`（清 timer、断 onRequest/onSettled、丢 resolve，不让旧引擎继续拿到应答）→ `sessionGate.startNext()` 新代号 → 新建 `Room({seed, presenter: makePresenter(gen)})` 与 `HumanAgent(HUMAN_TIMEOUT_MS)` → 重算人类座位（5–8 人仍先消费 `room.rng.pick`，1v1 仍由引擎抽主公决定先后手）→ 新建 `Player`（AI 仍 `delayMs:650`）→ `table.mount(room.players, human)` → `table.setPace(pace)` → `stage.append(gxPanel)` → `startSession` 收尾 `.then/.catch` 也校验代号。
- `Table.mount()` 重入安全：`tooltip?.hide()`、清 `infoModels/tiles/onPick/knownSeqs`、复位 `playedSeq/bannerKey`、移 `revealing`、`stage.textContent=''` 后整套重建；`#stage` 的 pointer 委托监听只挂一次（`infoBound`），窗口 `keydown`/`watchStage resize` 模块级只挂一次；旧 `aside.log` 由 `mountLogPanel()` 从 `#app` 移除后新建（日志行/滚动归零、复制/导出按钮文案复位）；`#uiTooltip` 每局随 `stage.textContent=''` 清掉后重建一次，始终只有一个。
- 防陈旧异步：`makePresenter(gen)` 在 `onNotify` 入口与 `await sleep(hold)` 之后都 `sessionGate.isCurrent(gen)`；`flashButton/copyLog/exportLog` 带调用时代号，迟到回调不写新局按钮；`humanAgent.onRequest/onSettled` 带代号且 dispose 后为 null；`startSession.then/catch` 带代号。`restartGame()` 只在 `outcome !== undefined` 时受理，`beginGame()` 同步清 `outcome`，同一按钮连续多次 `.click()` 只生效一次。终局后按钮是真实 `<button>`，原生 Enter/Space 可用，`:focus-visible` 高亮。

## D2 种子语义

- 首局：`explicitSeed(search)` 有有限数值（含 0/负数）时 `resolveSeed` 原样返回，首局与 phase24/39/40 完全一致；否则 Web Crypto 新种子（`newSeed` 正一化 0→1）。
- 重开：显式调试模式用 `nextGameSeed(prev, true) = successorSeed(prev) = ((prev >>> 0) + 1) >>> 0`；`0xffffffff → 0 → 1`，负数/小数按 `Rng` 同一 `>>> 0` 口径归一；同一起始 N 的整串对局确定可复现且不会永远同一局。默认页面 `nextGameSeed(prev, false)` 每次重新向 Web Crypto 取新种子，不沿用上一局 rng。
- 导出文件名/日志种子：随当前局 `seed` 更新（首局 `?seed=42` 仍 `sanguosha-log-seed-42.txt`；重开后 43/44…）。

## D3 选将悬停/聚焦信息

- `info.ts::generalCandidateTooltip` 纯函数，对池内 51 将逐条遍历 `entry.skills` 后再追加 `lordSkill`（标题 `${技能名}（主公技）`），heading/text 直接取 `skills.json` 的 `name`/`desc` 原文，不硬编码不截断；未知 key 返回 undefined。名称/势力/体力上限取 `generals.json` 与 `kingdomLabel`。局内既有 `generalTooltip` 不改（主公技仍仅主公显示），两处共用同一份 `SKILL_TITLE/SKILL_DESC` 查表。
- `table.buildChooser`：普通选择项（含选将）渲染为 `<button type="button" class="opt">`，带 `aria-label`；`option.info` 时整张卡挂 `data-info=chooser:i` + `data-anchor=card`，因此图片/名称/边框任一像素都命中同一模型；揭晓行仍为只读 `div`。`focusin`（Tab 到卡）用同一模型 `showAnchored`，`focusout`/Esc 隐藏；原生按钮 Enter/Space 选择（`chooserAnswer`→`humanAgent.submit` 原路径）。
- `InfoTooltip` 改为挂载在牌桌舞台 `#stage` 内、`position:absolute`；`placeNearPointer`（局内跟随鼠标）与 `placeAnchored`（选将锚定卡片，优先右侧、右缘放不下翻左、两侧都不行卡片正上方居中再夹取；纵向夹取）为纯函数；`showAnchored(model, clientRect)` 换算相对舞台坐标；同模型重复 `pointermove` 不重建内容、位置不变。`sync()`/`hideChooser()`/选将点击后清模型并隐藏浮层。

## D4 牌桌舞台与日志独立分区

- DOM：`#app.app`（全视口 grid：`minmax(0,1fr) var(--log-w)`，padding 沿用原 main）直接子节点 `#stage.stage`（牌桌舞台）与 `aside.log#logPanel`（独立日志栏，由 `mountLogPanel` 追加）。`#stage` 不再包含日志、不是全应用根；`position:relative; overflow:hidden` 成为所有游戏浮层的定位/裁剪边界。`.table` 直接作为 `#stage` 的 flex 子项（`flex:1 1 auto`）。
- 所有游戏本体 UI 留在 `#stage` 内：`.chooser`（选将、局中 `选一张牌/二选一`、终局揭晓）、`#gxPanel` 观星、`.arrow-layer`、`.ui-tooltip`；`chooser.reveal` 不再需要让出日志列的 `right/z-index` hack，`aside.log` 不再被 `stage.revealing` 提起遮罩（因为根本不在舞台内）。日志栏 `position:relative; z-index:30` 仅作独立兄弟层保险，不依赖遮挡顺序。
- tooltip 尺寸上限改相对舞台 `max-width:min(360px, calc(100% - 16px))`/`max-height:calc(100% - 16px)`，定位夹在舞台矩形内，绝不进入日志列。

## D5 手牌花色点数角标

- 数据：`names.ts::cardFaceMark(card)` 纯函数；仅 `id ≥ 0` 实体牌生成 `{symbol, suitName, rank, suit, tone}`，映射 `spade→♠/黑桃/dark`、`heart→♥/红桃/red`、`club→♣/梅花/dark`、`diamond→♦/方块/red`；`rank` 复用 `rankLabel`（A/2–10/J/Q/K）；非四花色、非 1..13 整数不生成。虚拟牌 `id < 0` 一律不生成：单子牌虚拟候选的引擎聚合值虽真实但源实体牌已单独显示完整角标，虚拟候选保留既有 `sourceBadge`（如「龙胆·♦3闪」）；多子牌虚拟牌的 `suit` 可能是 `nosuitRed/nosuitBlack/nosuit`、`number` 是子牌点数之和（可 >13），不是实体牌面，绝不拿来编造。
- 渲染：`table.syncHand` 新建实体牌节点时追加 `.suit-mark`（`aria-hidden=true`，子节点 `.sm-sym/.sm-name/.sm-rank`；`data-suit/data-rank/data-tone` 供核对；`title` 既有 `cardLabel` 不变，另加含中文花色名的 `aria-label`）。CSS：卡面底部纸色渐变条 `#f6ebd0→#e7d3a6`、深墨 `#171008`/朱红 `#b3201a`（对纸色中点对比分别约 14.08/5.0，颜色只作辅助，中文花色名始终显示）；`pointer-events:none`，随牌节点上浮/选中/滚动，不被相邻牌或 dock 遮挡；`z-index:3`。
- 未改共享卡图素材/其他区域：手牌用独立 `.hand .c` 渲染，装备/判定/出牌区走各自小图/大图组件，本轮按范围为手牌（含弃牌等询问里显示在手牌区的装备区实体牌）加角标，不重做其他布局。

## Risks / Limits

- 环境无 jsdom/happy-dom 依赖（项目测试为 node 环境）：DOM 行为（真实点击/悬停/键盘/布局边界/滚动）以 Playwright Chromium 真实浏览器证据覆盖，纯逻辑单测覆盖模型/种子/几何/dispose；未做 Firefox/Safari 跨浏览器验证。
- 窄窗口（800/900 宽）既有牌桌布局下多张手牌仍走横向滚动（不是缩放/叠牌），本改动保持该既有行为；每张牌滚入视野后角标完整可读。触屏长按/移动端不在本期范围。
- 未做独立审查/人工验收/归档：change 保持 active，待审。
