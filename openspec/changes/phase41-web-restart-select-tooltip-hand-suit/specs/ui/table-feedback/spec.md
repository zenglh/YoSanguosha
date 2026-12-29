# ui/table-feedback delta（phase41）

## ADDED Requirements

### Requirement: 终局重新开始与全新一局重建

对局结束（`Notify.GameOver` 到达、终局揭晓层显示）时，牌桌舞台的终局揭晓层 SHALL 显示唯一、真实可点的 `<button id="btnRestart">`（中文文案「重新开始」，`type="button"`，可访问名称说明将开始一局全新的游戏）。选将、进行中、等待响应等本局未结束的任何时刻该按钮 MUST NOT 可见；按钮 MUST NOT 被终局遮罩、日志栏或其它层挡住，MUST 在牌桌舞台区域内、键盘 Enter/Space 可触发且有可见 `:focus-visible` 焦点样式。点击后 MUST 在同一页面内真正重建一局（不得用整页刷新冒充）：新建 `Room`/`Player`/`HumanAgent`/`AiAgent`、重新随机/后继新种子、回到选将界面并走现行 `startSession` 选将→先后手→起手→首回合流程；旧局的手牌、装备、判定区、额外回合队列、技能状态、AI/人类待答 Promise 与计时器、日志与导出内容、终局结算、选将/悬停浮层、选择状态、观星/丈八状态、滚动位置 MUST 全部清空且不得写入新局。终局时日志栏的复制/导出 MUST 仍可用。连续快速多次点击同一按钮或连续重开多局 MUST 稳定且只生效一次重开；旧局迟到的通知、停留定时器、剪贴板回调、超时托管与 `startSession` 收尾 MUST 被对局代号闸门/`HumanAgent.dispose()` 丢弃；窗口/舞台委托监听与 `#uiTooltip`、选择层、观星层不得随重开叠加或泄漏。终局真实指针双击/多击 MUST NOT 让新局替玩家自动选将：重开后 MUST 以单调时钟 `performance.now()` 启用 600ms 滑动静默期，忽略落在新局选将候选上的真实指针点击（`click.detail > 0`），且每吞一次这样的指针候选点击 MUST 把静默期续至 `now + 600ms`（任意间隔小于窗口的连击不得击穿；MUST NOT 用 `Date.now()` 等墙钟计时）；键盘 Tab/Enter/Space/辅助技术的原生 click（`detail === 0`）MUST 立即放行并清除闩，新局 `mount` 归零；最后一次被吞起的静默满 600ms 后，普通指针单击或双击候选 MUST 恢复正常（双击候选只正常选一局一次）。显式 `?seed=N` 模式每次重开 MUST 用 `history.replaceState` 将地址栏 `seed` 更新为当前实际种子并保留 `players`/`pace`/`debug`/`seat` 等其它查询参数与 hash，使地址栏 seed、新局日志种子与导出文件名三者一致且刷新当前 URL 重现当前局；默认无显式 seed 模式 MUST NOT 强制写入 seed 参数，继续每次 Web Crypto 新随机。

#### Scenario: 终局出现且进行中隐藏

- **WHEN** 一局 1v1 走到任意胜负/平局终局（`outcome` 已到）
- **THEN** `#btnRestart` 可见、可用、文案为「重新开始」，位于牌桌舞台内的终局层之上且不被日志栏遮挡；终局前（选将/进行中）同一按钮不可见

#### Scenario: 点击重新开始后整局干净重建

- **WHEN** 在终局画面真实点击 `#btnRestart`（或用键盘聚焦后按 Enter/Space）
- **THEN** 终局遮罩与 `stage.revealing` 消失，回到「选择你的武将」5 张候选（全池 51 将随机规则不变），日志 DOM 行数 0、滚动归零、手牌/技能 dock/出牌展示/观星面板/选择/箭头/飘字/tooltip 全清，旧武将头像与技能不残留，进行中不显示重开按钮，新局选中后日志首行是新种子且只有一条「开局」

#### Scenario: 显式调试种子的后继语义

- **WHEN** 页面以 `?seed=N`（N 为有限数值，含 0/负数）打开并重开
- **THEN** 首局种子与重开前行为等于 N（同种子可复现不变）；每次重开种子按无符号 32 位后继 `((prev >>> 0) + 1) >>> 0` 递增（42→43→44；0xffffffff→0→1），候选/对局序列确定可复现且不永远同一局

#### Scenario: 默认页面每次重开都换新随机种子

- **WHEN** 页面不带 `?seed`（或 seed 为空/非数值）打开并多次重开
- **THEN** 首局与每次重开都由 Web Crypto 重新取新种子（不沿用上一局 rng），各局种子/候选集合/先手可出现变化；`0` 仍归一到 1 的正整数规则不变；不新增 `Math.random`

#### Scenario: 真实物理双击/多击重开不替玩家选将（单调滑动静默期）

- **WHEN** 1024×640 `?players=2&seed=43&pace=fast` 终局后以真实 `page.mouse.click` 点 `#btnRestart` 中心(347.70,457.36)重开，新局同坐标覆盖「太史慈」候选；逐场景新上下文测试第二击实际间隔约 152/384/481/529ms、三连击（约 231+218ms，第三击距首击 449ms）、四连击间隔约 500ms（实际约 528/1040/1553ms），以及 t1≈325ms 被吞后 t2≈645ms（晚于首击 600ms 原始截止、距 t1 约 321ms）的滑动续期
- **THEN** 所有被吞点击均为 `isTrusted=true, detail>0` 且命中候选「太史慈」（被吞前 `performance.now()` 早于续期后的截止），结果全部仍停在选将：5 候选在、`logs=[]`、`handCount=0`、`reveal=false`、`#btnRestart` 不可见；t2 晚于首窗原始截止仍因 t1 续期被吞并再续至 t2+600ms；停止点击后距最后一击 >600ms（实测约 803.7ms）真实单击首候选「貂蝉」正常选中并只开一局（首行种子 44、手牌 4）；静默期结束后真实双击候选只正常开一局（`gameStartLines=1`）；重启后约 45–54ms、闩仍激活时 Tab 聚焦 + Enter（`detail=0,isTrusted=true`）或 Space（`detail=0,isTrusted=true`）均立即选将开局；同一 `#btnRestart` 同步多击仍只重开一次；闩时钟只用 `performance.now()` 单调时基

#### Scenario: 显式种子重开同步地址栏且刷新可重现

- **WHEN** 以 `?players=2&seed=42&pace=fast` 打开并连续重开（42→43→44）
- **THEN** 每次重开 `location.search` 的 seed 变为当前新局值 43/44 且 `players=2`、`pace=fast`（以及存在的 debug/seat）保留；地址栏 seed === 新局首行日志「种子 N」=== 导出文件名 `sanguosha-log-seed-N.txt`；按当前 URL 重新打开得到与当前选将相同的候选；首局地址栏仍为初始 42；默认无 seed 模式重开不新增 seed 参数

#### Scenario: 连续多次点击与迟到异步不污染新局

- **WHEN** 终局时对同一 `#btnRestart` 同步连续触发多次点击，或重开后等待超过旧局停留/剪贴板闪烁/超时托管时长
- **THEN** 只重开一次（种子只 +1）；新局选将候选稳定不变、日志仍为空、tooltip 不显示、旧复制/导出按钮文案不串入新局；旧局 presenter 的 `await sleep(hold)` 后、旧 `HumanAgent` 超时/提交、旧 `startSession` `.then/.catch` 均因 `SessionGate.isCurrent(gen)` 为假被忽略；连续 3 次重开后 `window:keydown`、`window:resize`、`#stage:pointermove/pointerover/pointerleave` 各只注册 1 次，`#uiTooltip/.chooser/#btnRestart/#gxPanel` 各 1 个

### Requirement: 选将候选悬停与聚焦武将信息

选将界面（`general-selection` 的 `choice` 询问）的 5 张候选武将卡 SHALL 在鼠标悬停整张可视卡面（图片、名称、边框任一位置）时显示统一武将信息浮层；浮层 MUST 含武将名、势力、体力上限、该武将**全部**技能名与来自 `skills.json` 的完整中文说明，逐条不截断、不硬编码、不出现英文 key/undefined/NaN；`generals.json` 中设 `lordSkill` 的武将 MUST 无论最终身份都展示该主公技并清楚标注「主公技」（标题形如「护驾（主公技）」）；数据原文含「主公技」「觉醒技」「限定」等关键规则字样 MUST 原样保留。鼠标在卡内移动 MUST NOT 闪变/跳动或移动卡牌布局；移到另一张卡 MUST 立即切换为另一将的准确内容；移出卡片区域 MUST 隐藏。浮层 MUST `pointer-events:none` 不拦截点击选将，点击被悬停的同一张卡 MUST 正常选中并进入游戏；选将结束/点击选中/提交/失去焦点/重开/进入新局必须隐藏旧浮层。普通候选卡 SHALL 为真实 `<button type="button">`，Tab 聚焦整张卡显示同一浮层、移动到下一张切换、Esc/失焦隐藏，Enter/Space 仍能选中当前聚焦武将。浮层 MUST 位于牌桌舞台内、在遮罩之上且不被卡片/滚动容器裁剪，在 1280×785、1366×768、1920×1080 及窄/高窗口下 MUST 完整可读、自动翻边或夹取在视口与牌桌边界内。选将层 SHALL 采用安全滚动居中：内容装得下时垂直居中，矮/窄窗口内容溢出时从顶部 padding 起排并可向下滚动；`scrollTop=0` 时标题与首排候选 MUST 完整在选将面板可视区，其余候选 MUST 可滚到/Tab 聚焦自动滚入视野后 hover、点击、Enter/Space 可达。

#### Scenario: 悬停多技能/主公将看到全部技能说明

- **WHEN** 悬停选将界面任一候选（属性化覆盖池内全部 51 将，含曹操/诸葛亮/司马懿/庞统/卧龙诸葛亮/张角/刘禅等）
- **THEN** 浮层标题为武将名，副标题含势力与体力上限，sections 逐项等于一般技能 + 主公技（主公技标题带「主公技」）的 `skills.json` 名称与完整 `desc`；51 将全部通过、78 个一般技能引用 + 7 个主公技无缺漏无截断

#### Scenario: 整卡命中、锚定稳定、切换与隐藏

- **WHEN** 鼠标进入卡片图片/名称/边框、在卡内移动、切到另一张卡、移到遮罩空白处
- **THEN** 整卡任一点显示同一内容；卡内移动浮层矩形完全不变且卡片布局无位移；切卡后标题/技能立即变为新将；移出后 `#uiTooltip` 隐藏

#### Scenario: 不挡点击且选择后消失

- **WHEN** 浮层显示时在卡片中心/角标区域真实点击同一张卡
- **THEN** 命中测试返回候选项而非浮层（`pointer-events:none`）；选中成功进入游戏，进入新局后浮层隐藏且不再出现旧将信息

#### Scenario: 键盘可达

- **WHEN** 用 Tab 聚焦候选卡、Tab 切换、按 Esc、再 Tab、按 Enter 或 Space
- **THEN** 聚焦显示与悬停相同的浮层（锚定在卡片旁）；Esc/失焦隐藏；Tab 到下一张更新为新将；Enter/Space 选中当前聚焦候选并正常开局

#### Scenario: 窄矮窗口选将顶部可达且可滚到其余候选

- **WHEN** 在 800×600、720×480、660×480、640×480 以及 1280×785、1366×768、1920×1080 打开选将界面（seed14）
- **THEN** 在 800×600/720×480/660×480/640×480 且 `scrollTop=0` 时标题与首张候选完整落在 `.chooser` 可视区（top 约在 chooser 顶部 +20px/+55px，首张底边可见），可真实 hover 显示浮层并真实点击选中；Tab 依次聚焦 5 张候选时浏览器自动滚动使每张聚焦卡完整进入可视区（640×480 滚到 `scrollTop=788`），Enter 选中最后一张；大屏 1280×785/1366×768/1920×1080 内容不溢出且保持垂直居中

#### Scenario: 多分辨率与边界

- **WHEN** 在 1280×785、1366×768、1920×1080、800×1000、900×700 窗口悬停左右边缘/任意候选
- **THEN** 浮层矩形在牌桌舞台矩形与视口内（四周 ≥8px 边距），无内部裁切（`scrollWidth<=clientWidth`、`scrollHeight<=clientHeight`），所有文字子节点在浮层框内；靠近右缘翻到卡片左侧、两侧放不下退到卡片上方居中并夹取；卡片矩形与悬停前逐像素一致

### Requirement: 牌桌舞台与日志栏独立分区

应用根 `#app` SHALL 由两个并列兄弟区域组成：牌桌舞台 `#stage`（游戏本体）与独立日志栏 `aside.log#logPanel`。日志栏 MUST NOT 是 `#stage` 或任何游戏遮罩/弹窗容器的后代入。所有游戏本体 UI——选将界面（标题/候选卡/悬停武将信息浮层）、进行中全部询问/选择浮层（`.chooser` 的选牌/二选一、`#gxPanel` 观星排序、技能/响应提示等现有 overlay）、终局揭晓与「重新开始」按钮——MUST 以 `#stage` 为定位与裁剪边界（`position:absolute` 相对舞台、舞台 `position:relative; overflow:hidden`），MUST NOT 覆盖日志栏、给日志栏加暗幕、拦截日志栏滚动/选择/复制/导出按钮。日志栏在选将、局中浮层、终局画面时 MUST 保持可见、可读、可滚动（内容溢出时）且复制/导出按钮可真实命中；牌桌与日志矩形 MUST 不相交并留有间距；1280×785、1366×768、1920×1080 及窄/高窗口下核心按钮/文字 MUST 在舞台与视口内可操作。显式 `?debug=overlap|interaction` 的自检报告 `#overlapReport/#interactionReport` SHALL 同样挂在 `#stage` 内 `position:absolute`、受舞台裁剪并自身可滚动，MUST NOT 作为 `body` 下 `position:fixed` 浮层压住日志栏；正常游玩任何模式均无横跨日志栏的 fixed 游戏 UI。

#### Scenario: 选将在牌桌区内、日志栏独立可见

- **WHEN** 任一种子进入选将界面
- **THEN** `.chooser.open` 父节点是 `#stage`、矩形与 `#stage` 对齐；`aside.log#logPanel` 父节点是 `#app`、矩形在 `#stage` 右侧且 `stage.right <= log.left`；日志栏及其进度/复制/导出按钮在 `elementFromPoint` 命中日志栏自身而非选将遮罩；悬停武将信息浮层（`#uiTooltip` 父节点 `#stage`）只夹在舞台内、不进入日志列

#### Scenario: 局中真实询问浮层只在牌桌区

- **WHEN** 局中真实触发诸葛亮【观星】（seed=3）打开 `#gxPanel.open` 或其它 `.chooser.open` 询问
- **THEN** 浮层父节点为 `#stage`、矩形包含于 `#stage`；舞台内浮层覆盖，日志栏在右侧保持原亮度可见、其按钮/滚动区域命中日志栏自身；多分辨率下浮层及确认/取消按钮均在舞台与视口内可点

#### Scenario: 调试自检报告只占牌桌舞台

- **WHEN** 以 `?players=2&seed=43&pace=fast&debug=overlap` 或 `debug=interaction` 打开并进入首次出牌询问
- **THEN** `#overlapReport`/`#interactionReport` 的父节点为 `#stage`、computed position 为 `absolute`（不是 `body` 直接子节点的 fixed）、矩形在舞台内且与日志栏矩形不相交；日志栏三点与节奏/复制/导出按钮仍命中日志栏自身；页面无正尺寸 fixed 浮层

#### Scenario: 终局层与重新开始不盖日志

- **WHEN** 对局终局揭晓层显示，浏览器窗口处于 1280×785/1366×768/1920×1080/800×1000/1024×640 等尺寸
- **THEN** `.chooser.reveal` 矩形只等于 `#stage` 且与 `aside.log` 矩形不相交；`#btnRestart` 矩形在舞台与视口内、中心 `elementFromPoint` 命中按钮；日志栏仍可见，鼠标滚轮可滚动日志（`scrollTop` 真实变化），复制/导出按钮真实可点且内容与 DOM 日志一致、导出文件名带当前种子

### Requirement: 手牌实体牌花色点数标识

玩家手牌区中每张实体牌（`Card.id ≥ 0`，含询问中显示在手牌区的装备区实体牌）SHALL 在卡面底部带清晰可见的牌面标识 `.suit-mark`，同时包含花色符号（♠/♥/♣/♦）、中文花色名（黑桃/红桃/梅花/方块）与标准点数（A、2–10、J、Q、K，复用 `rankLabel`）；数据 MUST 取该牌自身权威 `suit`/`number`（`cards.json` 经 `deck.ts` 写入），不得硬编码或猜测。红桃/方块用红色、黑桃/梅花用深墨色，颜色仅作辅助（中文花色名始终显示），标识文字对纸色底对比度 MUST ≥4.5:1 且最低字号 ≥11px。标识 MUST 是手牌节点一部分、不被相邻牌/技能 dock/tooltip/选中上浮/牌桌边界裁剪或遮住、不覆盖牌名主体卡图，并 `pointer-events:none` 不拦截左键选牌/右键确认/多选/丈八蛇矛选牌；选中上浮后仍完整在卡内。虚拟牌/转化候选（`id < 0`）MUST NOT 生成牌面标识（不把多子牌聚合的无花色/定色/点数和当作实体牌面），MUST 保留既有 `.src-badge` 来源角标（如「龙胆·♦3闪」）。本改动 MUST NOT 向对手暗手牌或牌堆顶新增任何花色点数信息。全 108 张标准牌（四花色各 27，点数 1–13）MUST 全部合法映射；非四花色/无花色/定色/点数越界/非整数实体牌不显示标识。本要求只承诺玩家可见的视觉与文本标识（`.suit-mark` 符号/中文名/点数/对比度/位置与点击不回归）；`.hand .c` 仍沿用既有非聚焦 `div` + 左键/右键交互，不要求读屏可操作或手牌键盘选牌，辅助性 `aria-label` 不得被宣称为完整无障碍支持。

#### Scenario: 四花色与点数边界完整映射

- **WHEN** 对 `cards.json` 全 108 张实体牌与 1–13 点数调用 `cardFaceMark`
- **THEN** 全部返回定义；symbol/中文名/tone 与 suit 对应（spade→♠/黑桃/dark、heart→♥/红桃/red、club→♣/梅花/dark、diamond→♦/方块/red）；rank 为 A/2–10/J/Q/K；52 种牌面组合全被覆盖；无 undefined/NaN；`cardLabel` 的符号点数与角标一致

#### Scenario: 虚拟/转化与隐藏牌不编造

- **WHEN** 手牌区出现龙胆/武圣/乱击/丈八蛇矛等虚拟候选，或 helper 收到 `id<0`、`nosuit/nosuitRed/nosuitBlack`、点数 0/14/1.5/NaN 的牌
- **THEN** 虚拟候选没有 `.suit-mark`、保留 `.src-badge`；真实实体手牌仍各自有完整角标；非法/无花色实体牌不生成标识；对手暗手牌不出现任何 `.suit-mark` 或新文本

#### Scenario: 真实浏览器可读与交互不回归

- **WHEN** 受控种子 17（起手 ♦A/♠10/♥K/♣10 四花色同屏）与默认随机页面在 1280×785/1366×768/1920×1080/800×1000/900×700 渲染，并真实点击角标区域
- **THEN** 每张实体手牌角标文字=符号+中文名+点数、与 title 一致、字号/颜色达标、角标矩形完整在卡内且无文字裁切；窄窗横向滚动后每张牌角标完整可见；点击角标中心仍选中该手牌（角标 `pointer-events:none`）、技能 dock 与确定按钮行为不变；真人回合高亮态与 AI 回合受限暗态均清楚可读
