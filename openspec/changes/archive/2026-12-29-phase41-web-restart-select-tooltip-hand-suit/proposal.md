# Proposal

## Why

Owner 2026-12-29 实机反馈四个 Web 端问题：对局结束后没有重新开始入口；选将时只能看清武将卡面、看不到技能说明；游戏本体弹窗把日志栏也当应用的一部分一起盖住；手牌只看得到通用牌型插画，看不出实体牌的花色与点数。四项都属 Web 表现层缺陷/缺失，不改规则、数据或 AI。

## What Changes

1. **终局重新开始**：`table.ts` 在牌桌舞台内建唯一的真实 `<button id="btnRestart">`（终局揭晓时才显示，进行中/选将隐藏）；`main.ts` 点击后调用 `restartGame() → beginGame()` 真正重建整局：新 `Room`、新 `Player`/`HumanAgent`/`AiAgent`、新种子、清空日志/终局结算/选择/观星/丈八/tooltip/滚动；`SessionGate` 代号闸门丢弃旧局迟到的 presenter、剪贴板、超时回调；`HumanAgent.dispose()` 取消旧局兜底计时器并断开回调；`Table.mount()` 在同一 `#stage` 上整套重建且只保留一套舞台委托监听/一个 `#uiTooltip`；`seed.ts` 增 `explicitSeed`/`successorSeed`/`nextGameSeed`。
2. **选将候选悬停/聚焦武将信息**：`info.ts` 新增 `generalCandidateTooltip(objectName)`，直接从 `generals.json` + `skills.json` 展示名称/势力/体力上限与全部一般技能 + 标注「主公技」的 `lordSkill` 完整原文；`Table.showChooser` 普通选择项改为真实 `<button>`，整张候选卡挂 `data-info`；`InfoTooltip` 跟随鼠标模式之外新增锚定卡片模式（`placeAnchored` 纯函数翻边并夹在牌桌矩形内），选将 `focusin/focusout/keydown(Esc)` 复用同一浮层。
3. **牌桌舞台与日志栏分区**：`index.html` 改为 `#app` 应用根；`table.ts` 把 `aside.log#logPanel` 挂在 `#app` 下、与 `#stage` 并列（日志栏不属于牌桌舞台/遮罩）；`#stage` 成为 `position:relative; overflow:hidden` 的牌桌区域，表盘、箭头层、`.chooser`（选将/局中询问/终局）、`#gxPanel`、`#uiTooltip` 全部只相对/裁剪在 `#stage` 内；`.app` 两列 grid 留出日志列；`style.css` 同步 `.app/.stage/.table/chooser.reveal/.ui-tooltip/aside.log` 规则。日志栏在选将、局中观星浮层、终局揭晓时都保持可见、可滚动、复制/导出可点。
4. **手牌花色点数标识**：`names.ts` 新增纯函数 `cardFaceMark(card)`（四花色符号+中文花色名+标准点数 A/2–10/J/Q/K，红/黑约定色）；`table.ts syncHand` 只对实体牌（`id ≥ 0`）在卡面底部叠 `.suit-mark`，数据取牌对象自身 `suit`/`number`；虚拟/转化候选不生成牌面标识、保留既有 `.src-badge` 来源角标；CSS 纸色高对比角标，`pointer-events:none` 不拦截点击。

## Impact

- 修改：`index.html`、`src/web/main.ts`、`src/web/table.ts`、`src/web/info.ts`、`src/web/tooltip.ts`、`src/web/names.ts`、`src/web/human-agent.ts`、`src/web/seed.ts`、`src/web/style.css`。
- 新增：`src/web/session-gate.ts`、`tests/phase41-ui-restart-tooltip.test.ts`（17 例）、`tests/phase41-hand-suit-mark.test.ts`（8 例）、本 change、决策档、真实浏览器证据 `tmp/ui-restart-tooltip/`。
- 引擎规则/数据/AI 策略/`src/data/*.json`/依赖：零改动；不 commit/push。

## Non-Goals

- 不做整页刷新式重开；不持久化上一局状态；不新增联机/存档。
- 不重做局内布局、技能 dock、丈八蛇矛、判定牌横置等 R4 交付；悬停详情只新增选将场景，局内既有 `generalTooltip` 行为保持不变。
- 不给虚拟/转化候选编造花色点数，不改对手暗手牌/牌堆顶信息可见性，不扩展到装备/判定/出牌区的重新设计。
