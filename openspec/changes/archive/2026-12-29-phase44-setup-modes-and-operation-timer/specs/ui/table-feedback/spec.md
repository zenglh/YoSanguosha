# Spec Delta

## ADDED Requirements

### Requirement: 开局设置页与产品模式

普通无旧运行时参数的根 URL SHALL 先显示开局设置页而不是直接开局。设置页 MUST 只在 `#stage` 牌桌区内，不覆盖并列独立日志栏 `aside.log#logPanel`（仍可见，可为空）。产品只提供「1v1 人机」（默认）与「5 人身份局」两种模式、`30 秒`（默认）/`60 秒`/`120 秒`/`不限时` 四档时限与唯一主按钮「开始游戏」；点开始才进入既有选将/发牌。控件 SHALL 原生可访问（Tab、方向键、Enter/Space、焦点可见），选中态明显、切换不抖动；桌面与 1280×785、1024×640、800×600 可读可点、不越界/不重叠日志。文案 MUST 为中文且无 undefined/英文 key。

#### Scenario: 普通根 URL 进入设置且默认 1v1+30

- **WHEN** 真实 Chromium 打开无查询参数的 `/`
- **THEN** `#setupPanel` 在 `#stage` 内显示标题「开始游戏」，独立日志栏非零尺寸且不与表单重叠；`input[name=mode]:checked` 为 `1v1`、`input[name=timer]:checked` 为 `30`；设置面板只有一个主按钮 `#btnStartGame` 文案「开始游戏」；未点前无选将层、无座位、无手牌、无日志；焦点落在默认选中的模式 radio

#### Scenario: 键盘选择并开始

- **WHEN** 在普通根设置页用方向键在模式组选择/切回、Tab 进入时限组用方向键选 60 秒、Tab 到「开始游戏」并按 Enter（原生提交按钮 Space 同样提交）
- **THEN** 原生 radio 的选中态随方向键更新、焦点可见；提交后设置页消失并进入真实选将（1v1 为 5 候选 + 1 个电脑对手），选将面板与底部提示条显示所选 60 秒时限，页面零 console/page 错误

#### Scenario: 键盘 Space 提交

- **WHEN** 在设置页 Tab 到唯一主按钮「开始游戏」后按 Space
- **THEN** 原生 `button[type=submit]` 的键盘激活触发表单提交，离开设置进入真实选将且使用当前选中模式/时限，页面零错误

### Requirement: 5 人身份局沿用引擎既有配置

「5 人身份局」SHALL 用既有引擎 5 人配置真实开局：1 名真人 + 4 名电脑（主公、忠臣、2 名反贼、内奸），沿用引擎既有随机座位、主公先手、选将、AI、胜负与日志；不得只改 URL 文案或新造规则，不得声称已验证平衡。1v1 仍为 1 真人 + 1 电脑，随机先后手，双方 5 候选。

#### Scenario: 从设置开始 5 人身份局

- **WHEN** 在设置页真实点选「5 人身份局」与「60 秒」并点「开始游戏」
- **THEN** 进入真实 5 人局：4 个电脑对手座位（名称唯一）+ 自己看板共 5 角色、主公选将 5 候选、60 秒时限/进度条；选将后到达人类出牌阶段，日志含 `—— 开局 · 种子 N · 5 人身份局 ——` 与 1 名「你」+4 名电脑的开局角色行及主公/先手信息；人类可真实点牌/目标/确定出牌，电脑可真实响应（如打出【闪】），日志推进且不挂起

#### Scenario: 设置与旧 URL 的 5 人桌面一致

- **WHEN** 以 `?players=5&seed=45&pace=fast&timer=60` 旧调试 URL 直启 5 人
- **THEN** 不显示设置页，直接进入真实 5 人选将，4 个电脑座位 + 自己看板，时限 60 秒、进度条总时长 60000ms

### Requirement: 旧 URL 直启兼容与参数解析

带旧运行时参数 `players/seed/seat/pace/debug` 任一且无 `setup=1` 时 SHALL 按显式 URL 直启（`players` 合法 2/5/6/7/8 优先，否则回退 2；`seed/seat/pace/debug` 旧语义不变），默认时限 30 秒并可由 `timer` 指定。普通根或仅未知查询参数 MUST 进设置；`setup=1` 强制设置；`mode=1v1|identity5`、`timer=30|60|120|unlimited` 作为设置预选；非法值回退 1v1/30。

#### Scenario: 旧调试 URL 直启兼容

- **WHEN** 真实浏览器打开 `/?players=2&seed=42&pace=fast`，以及单测调用 `resolveLaunch` 覆盖 `players=5/6/7/8`、`seed`、`pace`、`seat`、`debug`、非法 `players`/`timer`/`mode`
- **THEN** 前者不显示设置页、直接进入 1v1 真实选将（5 候选）且默认时限 30 秒/进度条 30000ms；`players=5/6/7/8` 直启对应人数、非法值回退；`?setup=1&players=5&seed=42&pace=fast` 仍停在设置并预选 5 人；`players=2&mode=identity5` 以显式 players 为准

### Requirement: 人类每次操作思考时限

时限 SHALL 仅指每次人类应答操作的思考时间，预设 30（默认，保持现行 30000ms 行为一致）/60/120 秒与不限时；MUST NOT 作为整回合总时长、累计时钟或计入电脑行动/动画节拍。每条新询问 SHALL 从开始获得完整所选时长、不累计上一操作；有限档到期 MUST 沿用该询问既有 fallback/托管/forcedFallback 内容与优先级，下一次重新计满。所有原本经 `HumanAgent` 超时的操作 SHALL 统一读取所选配置；原本无独立超时的界面子步骤不另设时钟。仅人类受影响，AI 决策/延迟、pace、随机流与规则不变。

#### Scenario: 有限 30/60/120 秒到期分别走原有 fallback

- **WHEN** fake timers 下用 `new HumanAgent(ms)` 依次对 ms=30000/60000/120000 发起选择、技能发动、出牌询问
- **THEN** 在 `ms-1` 时仍 pending、`onSettled` 未调用、恰有一个计时器；到 `ms` 时分别走既有 fallback：选择询问返回原首选 `'a'`、技能询问返回 `false`、出牌询问返回 `null`；各结清一次后 `current=null` 且无残留计时器

#### Scenario: 手动先答与下一询问重新计满

- **WHEN** 30/60/120 秒询问在到期前手动 `submit('b')`，或一次 60 秒询问在 59 秒手动答后立刻发起第二问；以及 30 秒到期托管后再发起下一问
- **THEN** 手动答案优先（返回 `'b'`，fallback 不生效），`onSettled` 只一次，超过原时限不再触发；第二问仍有完整 60 秒（59.999 秒仍 pending，整 60 秒才 fallback），超时托管后的下一问同样重新计满 30 秒

#### Scenario: dispose/重开不串旧计时器

- **WHEN** fake timers 下旧局 `HumanAgent(30000)` pending 时 `dispose()`，随即新局 `new HumanAgent(60000)` 发起询问并推进到 30 秒、59999ms、60000ms
- **THEN** dispose 后旧计时器数归零、旧 promise 永不 resolve、旧 `onSettled` 不触发、旧 `submit` 抛「当前没有等待中的询问」；新局在 30 秒与 59999ms 仍 pending，整 60 秒才按新局 fallback 结清一次，旧局仍无任何回调

### Requirement: 不限时语义

选择「不限时」MUST NOT 启动任何人类超时定时器或 UI 倒计时 ticker，MUST NOT 自动提交/代选/托管；只显示稳定「不限时」文字且不显示会走的进度条或到期，一直等玩家手动确认或取消（原本允许取消的仍返回取消）。

#### Scenario: 真实浏览器 不限时挂机超过 30 秒不托管

- **WHEN** 从设置真实点选「不限时」开始 1v1，到达人类「轮到你出牌」后完全不操作，真实等待 33.6 秒（超过原 30 秒），随后手动点【杀】→目标→确定
- **THEN** 选将面板与底部提示条只显示「不限时」（`role=timer`、有限进度条隐藏、无 countdownMs/无 UI ticker）；15 秒与 33.6 秒时仍同一 banner/tone、日志条数 12 与手牌 id 完全未变、未自动出牌/弃牌/离场、确认/取消可用性不变；手动操作后真实用出【杀】，日志由 12→13，进入电脑响应流程

#### Scenario: 不限时单测无任何定时器、手动提交/取消正常

- **WHEN** `new HumanAgent(0)` 发起选择询问并推进 fake timers 31 秒/10 分钟/2 小时；之后再发起可取消的出牌询问推进 10 分钟
- **THEN** 两个阶段 `vi.getTimerCount()` 恒为 0，promise 保持 pending、`onSettled` 未调用；手动 `submit('b')` 返回 `'b'` 而非 fallback `'a'`，手动 `submit(null)` 返回 `null`，各结清一次且无残留

### Requirement: 倒计时呈现与清理

有限档界面 MUST 显示与所选秒数一致的完整倒计时读数与进度条，读数按单调时钟每秒递减、不因选牌/重渲染重播满格；进度条总时长 MUST 等于所选毫秒数。全屏选将/选项/观星面板也须显示时限而不被暗幕覆盖；等待电脑时无时限文案。选新局/重开/返回设置/终局 MUST 清除旧 UI ticker 与旧 HumanAgent 定时器，旧回调不得污染新局。

#### Scenario: 真实浏览器 60/120 秒读数递减且不在 30 秒误触发

- **WHEN** 从设置真实点选 60 秒或 120 秒启动，选将到达人类「轮到你出牌」后不操作，真实等待约 31.5 秒
- **THEN** 选将/出牌均显示所选秒数与 `60000ms`/`120000ms` 进度条；2.4 秒内读数真实递减；31.5 秒后仍停在同一人类出牌操作、tone=act、日志条数与手牌未变、未终局，读数约 29 秒（60 档）/89 秒（120 档）、进度条仍在、确认/取消可用；随后真实点【杀】→目标→确定能正常出牌并推进日志

#### Scenario: 全屏面板/等待态/文案边界

- **WHEN** 选将/技能选项面板或观星面板在人类操作中打开，或轮到电脑操作等待，或 `askText` 以 60000/120000/unlimited 调用
- **THEN** 全屏面板内时限胶囊显示与 banner 相同的「剩余 N 秒」或「不限时」并可每秒更新；等待电脑的 banner 无时限文案/无 countdownMs；`askText(req,me,60000)` 返回 `countdownMs=60000,countdownLabel='剩余 60 秒'`，120000 同理，`askText(req,me,0)` 只有 `countdownLabel='不限时'` 且 `countdownMs===undefined`；`formatCountdown(30000/60000/120000)` 为「剩余 30/60/120 秒」，29999ms→30、29000ms→29、0或负→0

### Requirement: 设置、重开与再次开局的会话生命周期

设置 SHALL 作为应用级会话配置随开局传入并保持：开始把模式映射为 2/5 人、时限映射为 HumanAgent 毫秒数；终局「重新开始」MUST 沿用当前模式与时限，保留显式种子后继+1与 URL `seed` 同步、默认新随机、`SessionGate` 隔离与 phase41 600ms 滑动短闩等既有语义。终局 MUST 保留「重新开始」为主按钮并提供明显可找的次级「更改设置」入口（只在终局显示、均在 `#stage` 内、不挤掉主按钮、不影响独立日志栏）。「更改设置」仅在本局已结束时受理，丢弃旧局并回到设置预选当前模式/时限；再改选并开始 MUST 应用新配置且种子顺延/新随机，无旧局残留或迟到回调。从设置「开始游戏」不启用终局重开短闩。

#### Scenario: 真实终局界面与入口

- **WHEN** 以设置 1v1+60 启动并真实打到终局揭晓
- **THEN** `.chooser.reveal.open` 显示胜负标题且日志含 `—— 结束：… ——`；`#btnRestart`「重新开始」可见并为主样式，`#btnChangeSetup`「更改设置」可见且为 secondary 样式，行内顺序主前次后；两按钮矩形均在 `#stage` 内，日志栏独立可读

#### Scenario: 重新开始沿用设置并保留 phase41 语义

- **WHEN** 在显式种子 43 的上述终局真实点 `#btnRestart`
- **THEN** 直接进入新一局选将（5 候选、1 电脑、日志为空、手牌 0、非终局、仍 1v1 桌面）；URL 为 `?setup=1&seed=44&pace=fast`（种子后继同步且保留其它参数）；选将时限仍为 60 秒、进度条 60000ms；`data-pointer-latch-until` 在未来，短闩内真实鼠标点击候选被吞仍停留选将，静默期后真实点击成功开局，日志首行 `—— 开局 · 种子 44 · 1v1 ——`（模式与时限均沿用）

#### Scenario: 更改设置清旧局并应用新配置

- **WHEN** 第二局（显式种子 44）再次真实打到终局后真实点 `#btnChangeSetup`
- **THEN** 回到 `#stage` 内「开始游戏」设置页，预选 `1v1` + `60`；`reveal/chooserOpen` 为 false，`#logBox` 无日志、无座位、无手牌、banner/倒计时为空，表单仍在 stage 内且独立日志栏为空并列，焦点在当前选中模式 radio；地址栏仍为刚结束的 `seed=44`；停留 1 秒无旧局迟到回调切回对局；再点选 `120 秒` 并点「开始游戏」→ 新局 1v1 真实选将、URL `seed=45`、选将倒计时/进度条为 120 秒（`120000ms`）、无上一局日志/手牌/终局残留

#### Scenario: 配置映射与预选纯逻辑

- **WHEN** 单测调用 `runtimeForSetup`、`presetForRuntime`、`timeoutMsFor`、`resolveLaunch`
- **THEN** 1v1→2 人、identity5→5 人，30/60/120/unlimited→30000/60000/120000/0；重启后 `runtimeForSetup(presetForRuntime(active))` 等于 active；返回设置预选当前配置；`?setup=1&mode=identity5&timer=60` 预选 5 人+60 且 `startInSetup=true`，非法 mode/timer 回退 1v1/30，旧参数直启与 `setup=1` 强制设置优先级符合 design 表
