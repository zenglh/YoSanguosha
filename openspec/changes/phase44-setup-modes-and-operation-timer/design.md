# Design

## 决策来源与范围

- Owner 原话：「1v1逐渐稳定，可以试试启动一局的时候，选择1v1 5人身份 两种模式，并把回合时间开放设置，支持目前的多少秒或者不限制回合时间，你觉得如何？」；拍板：「计时是每次操作，预设30 60 120 不限时，ok」。推荐方案（默认 1v1、5 人第二模式、重开沿用、终局可回设置）owner 已确认。
- 仅 Web/测试/文档。**零改动** `src/engine/**`、`src/ai/**`、`src/data/**`、随机流、`package.json`/锁文件；不改规则、技能、AI、动画 pace。
- 5 人身份局沿用引擎既有 `ROLE_TABLE[5] = [主公, 忠臣, 反贼, 反贼, 内奸]`、主公先手、人类随机座位（`room.rng.pick` 既有消费顺序不变）与 AI；不新增身份配置或平衡声明。

## 纯配置层 `src/web/setup.ts`

```ts
type GameMode = '1v1' | 'identity5';
type TimerPreset = 30 | 60 | 120 | 'unlimited';
interface GameSetup { mode: GameMode; timer: TimerPreset }
interface RuntimeSetup { seats: number; timer: TimerPreset }
interface LaunchPlan extends RuntimeSetup { startInSetup: boolean; preset: GameSetup }
```

- `DEFAULT_SETUP = { mode:'1v1', timer:30 }`（冻结）。
- `seatsForMode`: `1v1→2`、`identity5→5`；`timeoutMsFor`: 30/60/120→30000/60000/120000，`unlimited→0`（沿用 `HumanAgent` 既有「0=不启动定时器」语义）。
- `runtimeForSetup/presetForRuntime/modeForSeats`：开始把设置映射为会话人数/时限；重开沿用同一 runtime；返回设置用当前 runtime 生成预选（产品 2/5 人完全往返）。
- `formatCountdown(remainingMs)`: `剩余 ${max(0, ceil(remainingMs/1000))} 秒`；剩余 29999ms 仍显示 30，29000ms 显示 29，0/负显示 0。`timerBannerLabel(timer, remaining?)` 对 `unlimited` 固定「不限时」。
- `MODE_CHOICES/TIMER_CHOICES/SETUP_NOTE`：UI 中文文案（模式如实说明人数与沿用现有身份配置；时限说明默认/每次操作/超时按现有规则托管/不限时不自动操作；共同说明不含电脑行动与动画、每次新操作重新计满）。

## URL 启动约定（`resolveLaunch(location.search)`，纯函数）

| 条件 | 首屏 | 模式/预选 | 时限 | 说明 |
|---|---|---|---|---|
| `setup=1` | 设置页（强制，即使同时有旧参数） | `mode=1v1|identity5` 合法值优先；否则若带 `players` 且值为 2/5 则映射；否则 1v1 | `timer` 合法值；缺省/非法→30 | `players` 在这里只做预选提示，不直启、不传 6/7/8 |
| 无任一旧键 `players/seed/seat/pace/debug` | 设置页 | `mode` 合法值；否则若有 `players` 2/5 映射；否则 1v1 | `timer` 合法值；否则30 | 未知查询参数（如 utm）忽略；新参数 `mode/timer` 只预选不自动开局 |
| 有任一旧键且无 `setup=1` | 直接开局（旧行为） | `players` 存在优先：合法 2/5/6/7/8，否则回退2；无 `players` 时 `mode` 可选2/5，否则2 | `timer` 合法值；否则30 | `seed/seat/pace/debug` 解析与旧完全一致；`mode` 不覆盖显式 `players` |

- 合法 `timer` 字符串仅 `30|60|120|unlimited`；`0`/`45`/空/其它一律回退 30。合法 `mode` 仅 `1v1|identity5`；其它回退（见上）。
- **URL 写回**：从设置点开始不清洗/不改写地址栏（普通 `/` 保持 `/`，`?setup=1&seed=42` 保持原样，刷新会回到设置且显式种子不重新随机）。只有既有显式 `?seed=` 的新一局（重新开始或返回设置后再开始）按 `nextGameSeed` 后继 +1 并用 `withSeed` 同步地址栏，保留原有 `setup/mode/timer/players/pace` 等查询参数。
- 设置只保存在本次页面的应用级变量（`seatCount/activeTimer`，随 `beginGame`/restart/returnToSetup 使用），不写 localStorage、不跨标签页共享；刷新后回到设置预选值（来自 URL 或默认）。
- 旧调试 6/7/8 人直启保持；若其终局点「更改设置」，设置页只能表示两种产品模式，故预选为 1v1 + 当前时限。显式 `?players=2&seed=...&pace=fast` 等真实 E2E 仍直接进入选将，默认 30 秒；`?players=5&timer=60` 可直启 5 人并带 60 秒。

## 人类操作时限语义

- **范围**：每次需要人类通过 `HumanAgent` 应答的询问。原实现所有 engine `room.ask*` 都经 `HumanAgent.enqueue` 统一挂 30 秒 setTimeout，因此以下**原本就有 30 秒超时**且现在全部读取所选配置：选将 `general-selection`（`askForChoice`，原超时 fallback 为候选首选）、出牌阶段 `askForPlayAction`/`askForUseCard`（放弃 null）、响应求牌 `askForCard`（null）、弃牌 `askForDiscard`（既有允许取消/强制切片规则）、主动/响应选牌 `askForCards`（取消 null 或 `forcedFallback`）、技能发动 `askForSkillInvoke`（false）、二选一 `askForChoice`、选角色 `askForPlayerChosen/askForPlayersChosen`、从区域选牌/五谷点选 `askForCardChosen`（已有 visible[0]/null 等原回退）、观星 `askForGuanxing`（null=原序置顶）。
- **原本无独立超时的动作**：设置页选择/开始/返回设置、终局重新开始/更改设置、日志复制/导出、节奏切换、悬停信息等 UI 控件；以及同一次询问内部的界面子步骤（进入/退出 ViewAs 模式、切换意图、toggle 手牌/装备、点目标、观星面板内上下移动等）——它们不产生新询问、不重置也不另起时限，共享该次询问从开始起的倒计时；超时按该次询问原 fallback 处理。仓库原本没有暂停功能，本批不新增；牌桌 pace（慢/快）只影响 AI/动画节拍，不计入人类时限也不被时限影响。
- **`HumanAgent`（`src/web/human-agent.ts`）**：构造参数 `fallbackAfterMs`（默认0）现由 `main.beginGame` 传 `timeoutMsFor(activeTimer)`。`enqueue` 每条询问单独 `setTimeout(fallback, ms)`；`submit`（手动或超时触发）清 timer 并只结清一次；下一次询问重新从完整 ms 计时。`fallbackAfterMs===0` 不调用 setTimeout。`dispose` 清 timer、resolveFn、current 与回调；旧 Promise 不 resolve。fallback 值与优先级逻辑一行未改，仅注释更新。
- **不阻塞 AI**：只影响人类玩家的 `HumanAgent`；`AiAgent({delayMs:650})`、AI 决策、动画/pace 完全不变。人类询问挂机时引擎停在该 await（有意）；之前/之后 AI 回合照常跑。
- **30 秒默认兼容**：主入口默认 runtime `{seats:2,timer:30}` → `new HumanAgent(30000)`，与旧常量完全一致；`HUMAN_TIMEOUT_MS` 保留为默认值供 `askText` 旧调用/测试。

## UI 呈现与状态

- `Table.showSetup(preset, onStart)`：清旧 stage 节点/tooltip/选择回调/短闩，只在 `#stage` 建 `.setup-panel`（flex:1 可纵向滚动、表单 `margin-block:auto` 安全居中）并调用既有 `mountLogPanel()` 生成独立 `aside.log`（空日志）。两组 `fieldset+legend` + 原生 `<input type=radio name=mode|timer>`（视觉隐藏但可聚焦）包在 `<label>` 卡片内；`:checked + body` 金边/金底/勾选圆点，`:focus-visible + body` 高对比 outlin。唯一 `type=submit` 主按钮 `#btnStartGame`「开始游戏」。表单 `submit` 读 `FormData` 经 `parseModePreset/parseTimerPreset` 回退默认后回调 main。挂载后焦点给当前选中模式 radio；原生 radio 提供 Tab 进组、方向键切换、Enter/Space、表单提交。
- 响应式：`.setup-form width:min(100%, 760px*--ui)`，两组均 2 列 grid（模式 2 项、时限 2×2，不因切换重排）；800×600 实测表单 437×487 完全在 stage 内、无裁切/无日志重叠，1280×785/1024×640/1400×860 同样。
- **提示条时限**：`BannerView` 增 `countdownLabel?: string`。`request.ts` `askText(request,human,timeoutMs=30000,remainingMs?)` 用 `timerProps` 给所有人类可操作返回（含 danger 求救）附加：有限→`countdownMs=timeoutMs, countdownLabel=剩余N秒`；不限时→仅 `countdownLabel='不限时'`（无 countdownMs）。等待 AI/他人的返回不带任何时限文案。`Table.syncBanner` 独立更新 `.banner .timer`（`role=timer`，`data-timer=finite|unlimited|none`）与既有 `.bar`；进度条 key=`tone|text|countdownMs`，仅换询问/换档重播，数值 tick 不重播。CSS `.banner .timer[data-timer="unlimited"]` 只显示文字、bar display none。
- **全屏面板**：`Table.mount` 在 `.chooser-body` 增 `.overlay-timer.chooser-timer`；`syncTimerNodes` 同时刷新 banner 与 chooser 胶囊（选中面板如选将/反间/刚烈等原时限现可见）。观星 `gxPanel` 增 `.overlay-timer.gx-timer`，`syncGxTimer` 只在打开时按 `bannerFor` 更新；ticker 仅改其文本/属性，不重建面板按钮。五谷区/原位选牌/手牌响应在底部 banner 正常可见，沿用同一计时。
- **UI ticker**：`main` 记 `askStartedAt=performance.now()`（每次 `present` 新询问重置）。仅 `timeoutMsFor(activeTimer)>0` 时启动 200ms `setInterval`，每次仅调用 `table.syncTimer(bannerFor())` + `syncGxTimer()`，不整帧 `render()`（不重建候选/不打断焦点悬停）。`bannerFor` 以 `remaining=max(0, timeoutMs-(performance.now()-askStartedAt))` 算显示（向上取整），**权威超时仍是 HumanAgent 的 setTimeout**。`clearPendingUi`/`resetRoundState`/`beginGame`/`returnToSetup`/`dispose` 停 ticker/清起点；不限时起点也不启动 interval；无任何 timer 残留。
- **终局**：`restartRow` 仍以 `#btnRestart`「重新开始」为金色主按钮，新增 `#btnChangeSetup`「更改设置」次级样式（`restart-btn secondary`，更小、暗底描边），顺序主前次后、行 flex-wrap+gap。仅 `showReveal` 时行取消 hidden；两按钮为真实 `<button>` 且 `.restart-btn` pointer-events auto，仍只在 stage 内、日志栏独立可读。`returnToSetup` 仅 outcome 存在时受理，`resetRoundState()`（停 ticker、清 history/pending/outcome/selection/viewAs/grace/gx 等所有旧局 UI 状态）、`humanAgent.dispose()`、`sessionGate.startNext()` 使旧局 presenter/异步全部过期，然后 `table.showSetup(presetForRuntime({seats,timer}), startFromSetup)` + `setPace`。旧日志栏随 `mountLogPanel` 重建为空。设置页等待无旧回调污染。
- **种子/重开**：`advanceSeedForNextGame` 抽成 restart 与「返回设置后再开始」共用：显式 seed 后继+1 并 `syncSeedToUrl`，否则 Web Crypto 新随机。首次设置开始用页面加载时种子（显式原值/默认首随机）。`restartGame` 不改 seatCount/activeTimer；`startFromSetup` 更新 seats/timer；`beginGame` 用 `new HumanAgent(timeoutMsFor(activeTimer))`。`restartGame` 保留 `latchChooserPointer(600)`；`startFromSetup` 不启用短闩，鼠标点开始后可立即选将，与键盘一致。

## 测试与证据口径

- 单测 `tests/phase44-setup-timer.test.ts`（13 it）：默认/组合/非法/旧参数解析；2/5 配置映射、timeoutMs、重开沿用/返回设置预选；倒计时格式与 `askText` 30/60/120/unlimited 标签/等待态无标签；fake timers 下 30/60/120 整点到期才触发既有 fallback（选择首选/技能 false/出牌 null）、手动先答不触发、下一询问重新计满（手动后与超时后）、不限时无 timer 远超时仍 pending/手动提交/取消、dispose 旧局不触发且新局独立。
- 真实 Chromium 产品页证据/脚本在 `tmp/phase44-setup-mode-timer/`（独立端口 5188）：普通根默认设置+键盘、旧 URL 直启兼容、1v1+30 实际出牌、5 人身份真实对局与出牌/AI响应、60/120 秒实际等待约 31.5 秒不误触发+真实减秒+后手动作、不限时挂机 33.6 秒不托管+手动出牌、真实到终局两局验证重开沿用/显式种子44+短闩/第二终局更改设置清场并以120秒种子45开新局。
- 风险/未实机覆盖：不实际等满 60/120 秒到期（fake timers 覆盖精确到期，真实覆盖 31.5 秒不误触发与读数）；观星等稀有全屏面板的时限胶囊由共享 `syncGxTimer`/`askText` 单测与其他面板同路径支撑，未逐技能真实浏览器挂机；360px 手机等不在本期范围；5 人平衡与长局全 AI 对弈不在本批验证范围（仅实测一局真实 5 人开局/出牌/AI 响应/日志与桌面呈现）。
