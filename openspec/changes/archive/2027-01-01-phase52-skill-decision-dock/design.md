# Design

## 背景与复现口径

- owner 原图：`C:\Users\ADMINI~1\AppData\Local\Temp\claude\b8fcdba62e46c9ff\65840da9-faed-48c0-b89d-732deba388c1\images\8.png`，2880×1462 物理 ≈ CSS 1600×812 @ DPR 1.8。5 人局，主公夏侯惇受【杀】伤害 5→4 后，中央【杀】牌下方一行「是否发动技能：【刚烈】？ 不限时」。
- 本文 px 均为 CSS px。真实浏览器为 Windows Edge headless（`C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe`），产品为真实 `dist/` + `dist-server/server.mjs`，探针自起 `--port 0` 隔离服务并在结束时停止；未触碰 owner dev 5173。
- 复现自然状态（真实固定种子）：
  - 【刚烈】`identity5 seed30 pick1`，人类武将夏侯惇（反贼，起手 4 体力），passive Driver 通过真实 DOM 推进到第 9 回合电脑3 对 你 使用【杀】♦8、你没有【闪】，体力 4→3，服务端发 `prompt p7 invoke-skill ganglie {"text":"是否发动技能：【刚烈】？"}`（replay 中 action step 约 317，无画面加速）。证据 `tmp/phase52-decision-dock/evidence/before-ganglie-owner1600x812.png`、`after-ganglie-owner1600x812.png`、`out/before-ganglie.json`、`out/after-ganglie.json`。
  - 【洛神】`identity5 seed6 pick0`，人类武将甄姬，第 3 回合准备阶段自然收到 `p2 invoke-skill luoshen {"text":"是否发动技能：【洛神】？"}`；`timer=30` 用于倒计时/超时，`timer=60` 用于有限档宽时限多视口矩阵。证据 `after-luoshen-timer30-start.png`、`after-luoshen-timer30-mid.png`、`after-luoshen-timeout-hidden.png`、`out/timer-luoshen.json`、`out/after-matrix-finite.json`。

## 问题定位：提示来自哪里、为什么不适合原地放大

- `src/server/presentation/prompt-view.ts` 的 `buildPromptView` 是全部人类提示文字唯一来源；`RemoteHumanAgent.askForSkillInvoke` 把引擎 `askForSkillInvoke(player, skill, data)` 变成 `PromptBody.kind='invoke-skill'`，`view.banner` 由真实 `hint`/技能 key 生成。Web 端 `view-model.ts` 之前对所有非 play 询问统一 `banner = {text: request.view.banner.text, tone, ...timerProps}`，`Table.syncBanner` 写入中央 `.banner`。
- phase51 基线（改前真实 Edge owner 1600×812@1.8，同 seed30 状态）实测 `.banner`：rect x530.1..765.9、y531.5..554.5（235.8×23），`font-size:14px`、`line-height:21px`、`font-weight:400`、`letter-spacing:.63px`、`color:rgb(53,87,102)`、`background-color:rgba(0,0,0,0)`、`background-image:none`、无边框；`.timer` 12.5px/500、rgb(77,107,120)。字直接叠在纸面/牌纹上，正下方紧邻手牌，中央又被【杀】大牌占据；原地放大只会把细字变粗字，透明底仍与牌面纹理混色，且会顶到手牌/牌堆或迫使牌面缩小让位。
- 因此采用已批准的**右下决策签**：不挪中央牌、牌堆、手牌或座位，把问题放到右下确认区的留白里，用近乎不透明纸面承托大字，并与真正执行回答的确认/取消同一列/同一视觉组。

## 范围盘点：v3 协议 11 类 prompt 与中央提示来源

| PromptBody.kind | 真实来源（remote-human-agent / prompt-view） | 中央 `.banner` 原样式 | phase52 路由 |
|---|---|---|---|
| `invoke-skill` 短是否句 | `askForSkillInvoke` 未被特写：通用回退 `是否发动技能：【${skillLabel(skill)}】？`；洛神两态特写 `是否发动技能：【洛神】？` / `是否继续发动【洛神】？` | 中央裸字 act | **进入右下决策签；banner 缺省** |
| `invoke-skill` 长说明句 | prompt-view 特写：黄天(有受益者)/神速①/②/急救(有受益者)/乱武/观星/铁骑/颂威(有受益者)/涅槃/据守/放逐/悲歌/放权/巧变 | 旧中央透明 `.banner`（phase51 原样，14px/400 混色） | **进入决策签长说明变体（P52-01）；banner 缺省，不再落旧中央小字** |
| `play` / `use-card` | `askForPlayAction` / `askForUseCard`；普通出牌 `directPlayHint` 直选轻提示，特殊 purpose(collateral/blade/luanwu)/ViewAs 用权威 viewAsBannerText | 中央（variant direct 等） | 保留 |
| `respond-card` | `askForCard`（杀闪桃/无懈/改判/求桃/护驾激将/黄天等上下文） | 中央，danger 等 | 保留 |
| `select-cards` | `askForCards`（出牌成本、拼点、火攻、好施等） | 中央长说明 | 保留 |
| `discard` | `askForDiscard`（弃牌阶段/制衡成本/转化 viewAs 等） | 中央 | 保留 |
| `choice` | `askForChoice`（反间/不屈/强袭/二选一/选将等） | 中央 + chooser/牌阵 | 保留 |
| `choose-player` / `choose-players` | `askForPlayerChosen` / `askForPlayersChosen`（遗计/放逐/突袭等） | 中央 | 保留 |
| `choose-card` | `askForCardChosen`（五谷/固政/巧变/选牌） | 中央提示 + phase49 `#centralPick` | 保留 |
| `guanxing` | `askForGuanxing` | 中央 + `#gxPanel` | 保留 |

### 短句进入决策签的真实技能来源

分类**只看 `prompt.kind === 'invoke-skill'` 与权威 `view.banner.text` 的结构**，不写技能白名单、不读引擎、不硬编码「刚烈」或单一字符串：

- 形式 A `/^是否发动技能：(【[^【】]+】)？$/u` → lead `是否发动技能`、skillName 捕获整段含括号。
- 形式 B `/^是否继续发动(【[^【】]+】)？$/u` → lead `是否继续发动`、skillName 捕获。
- 规则引擎调用 `askForSkillInvoke` 且走 prompt-view 通用回退（当前）的有：伤害/判定/阶段触发类 `ganglie 刚烈`、`fankui 反馈`、`yiji 遗计`、`jianxiong 奸雄`、`tianxiang 天香`、`lieren 烈刃`、`haoshi 好施`、`guzheng 固政`、`tiandu 天妒`、`liegong 烈弓`、`mengjin 猛进`、`yingzi 英姿`、`biyue 闭月`、`keji 克己`、`luoyi 裸衣`、`jizhi 集智`、`jieming 节命`、`leiji 雷击`、`xingshang 行殇`、`xiaoji 枭姬`、`lianying 连营`、`tuxi 突袭`、`zaiqi 再起`、`yinghun 英魂`、`shuangxiong 双雄`；主公技 `hujia 护驾`、`jijiang 激将`、`songwei 颂威`（无受益者分支）及 `huangtian 黄天`（无受益者分支）、`jijiu 急救`（无受益者分支）；改判 `guicai 鬼才`、`guidao 鬼道`；响应转化 `wusheng 武圣`、`longdan 龙胆`、`qixi 奇袭`、`guose 国色`、`qingguo 倾国`、`kanpo 看破` 等经 `viewAsSkill` 回调；装备技 `KylinBow 麒麟弓`、`IceSword 寒冰剑`、`bazhen 八阵`、`EightDiagram 八卦阵`、`Spear 丈八蛇矛`、`Axe 贯石斧`；洛神 `luoshen` 两态；以及未来/未知技能 `是否发动技能：【mystery_skill】？`。上述清单来自 `src/engine/**` 的 `askForSkillInvoke(` 调用点与 `prompt-view.ts` 分支盘点，仅作说明；运行时按文本结构自动纳入，不依赖清单同步。
- **P52-01 修订**：上述长段 `invoke-skill` 不再留中央；全部由决策签按 `kind==='invoke-skill'` 接管，按文本能否匹配两短句结构选 short 或 long 变体。长句标题技能名由 `skillLabel(prompt.skill)` 求解（未知 key 稳健回退），正文 `text` 逐字保留权威 `view.banner.text` 全部规则/成本/括号提示/动态玩家名与数量，不改写不截断。详细见文末「P52-01 返修」节。
- 其它 10 类 prompt 的 `.banner` 逐字不变；`web-protocol-fixtures.test.ts` 对全部 11 类真实 fixture 逐一断言：两份 invoke fixture（八阵/未知短句）→ 决策签 `variant:'short'` 且 banner 缺省；其余 → 无决策签且 banner 原文存在。真实 `buildPromptView` 的 18 条长说明样本 → 全部 `variant:'long'` 且 banner 缺省（见 P52-01 节）。

## 决定与实现

### 1. 纯模型 `src/web/client/decision-dock.ts`

```ts
interface SkillDecisionDockView {
  variant: 'short' | 'long'; requestId: string; skill: string; lead: string; skillName: string; text: string;
  timerLabel: string; timerMode: 'none' | 'unlimited' | 'finite'; countdownMs?: number;
}
```

- `parseShortSkillInvoke(text)`：两种锚定正则；不 trim、不宽松匹配；嵌套/缺失括号、空名、缺 `？`、尾随空格/解释都不进。技能名原样保留全部字符与标点（含空格、未知英文 key）。
- `buildSkillDecisionDock(request, display, requestId)`：任何 `request.kind === 'invoke-skill'` 均产出模型（P52-01）；短句结构命中 → `variant:'short'`，其余 → `variant:'long'`，`lead='是否发动技能'`、`skillName='【'+skillLabel(skill)+'】'`（未知 key 原样/原文括号/「技能」兜底），`text` 始终是权威全文；非 invoke-skill 返回 `undefined`；时限直接读同一 `TimerDisplay`，无独立计时/状态。
- `view-model.ts`：`decisionDock = request && active ? buildSkillDecisionDock(request, display, active.requestId) : undefined`；任何 invoke-skill（长短）均令 `banner` 缺省、旧中央小字消失；非 invoke 分支原样保留 banner。

### 2. 薄 DOM 接线

- `Table.mount` 在 `.selfbar` 内建一次 `section#skillDecisionDock.decision-dock[role=group][hidden]`：`p#skillDecisionLead.dd-lead` + `.dd-row`（`span#skillDecisionName.dd-skill` + `span#skillDecisionTimer.dd-timer[role=timer][data-timer]`）+ `p#skillDecisionBody.dd-body[hidden]`（仅长变体显示，内容为权威全文）。默认 hidden、无内容、无占位。
- `sync(view,pick)` 调 `syncDecisionDock(view.decisionDock)`：有模型时按 `variant|requestId|lead|skillName|text` 改文字、`data-variant/data-skill/data-request-id/aria-label`（权威全文），长变体写 `.dd-body` 并显示、短变体清空隐藏 body；同时在 `.table` 写 `data-decision-variant` 供长变体让位 CSS 使用；无模型 `hideDecisionDock()` 清空文字/属性、移除 table 属性并 hidden，让位元素立即恢复。`showReveal/showFault/showSetup` 也显式收起。
- `app.ts` 的 `PromptTimerRunner.onTick` 调 `table.syncTimer(vm.table.banner, vm.pick, vm.table.decisionDock)`；`syncDockTimer` 只在已显示时更新 `.dd-timer` 文本、`hidden`、`data-timer`，不重建骨架、不重建手牌/按钮、不动焦点。
- `pointer-events:none` 继承到子节点；不注册任何监听、不含按钮，确认/取消仍是 `#btnConfirm/#btnCancel` 真按钮。真实 hit-test：坞中心 elementFromPoint 命中下层 `.selfbar`（不命中坞），confirm/cancel 中心命中各自 button，`document.activeElement` 为 BODY（未抢焦点）。

### 3. 位置与响应式（`layoutTableStage.dockBottomOffset` → `--p52-dock-bottom`）

- 位置不能写死「视口右下」：`.platter`（确认/取消）与 `.skilldock` 都在 `.selfbar` 内，窄屏自栏顶行、桌面自栏右下；手牌/座位/牌堆位置随 p50 tier 单源变化。故沿用同一纯布局：新增 `dockBottomOffset`（距舞台底 CSS px），`Table.applyStageLayout` 写 `--p52-dock-bottom`；`.decision-dock { bottom:var(--p52-dock-bottom) }`，桌面 `right:10px`（fluid）与 platter 同右缘。
- **fluid**：`dockBottomOffset = 7 + handH + 4`；`handBottom=7` 是 `.handcol` 底、`handH=18+suit+4` 是布局早已计算的 `.hand` 盒高，+4 为签底到手牌滚动盒上缘净距。右缘与 platter 同为 `right:10`。签底严格在 `.hand` 上缘上方 4px，任何张数/滚动/选中上浮(-6)/悬停(-4) 的牌都碰不到。
- **dense**：`dockBottomOffset = 6 + handH + 4`（`.handcol` 底 6）；右缘与 platter 同 `right:8`。同理签底在 `.hand` 上方 4px。
- **narrow 调研结论（重要取舍）**：narrow 的 `.platter` 是 `.selfbar` 内 `top:3px` 横排，而 `.selfbar` 位于舞台底部（800×600 时 selfbar 顶 y410、platter/技能钮在 y413..445、手牌盒 y464.8..595、外低席底 y377、牌堆实际底 y348.4）。实测两行竖签（高约 53）若放右下会直接盖住确认/取消（初版 matrix 抓到 `confirm`/`cancel` 各 2536px² 重叠）；外低席与 platter 间只有 36px、牌堆与信息条间只有 34.6px，任何位置放不下 53px 高的两行签而不遮座位/牌堆/信息条。最小可行适配：narrow 改为**单行横签**（`flex-direction:row; align-items:center; gap:7px; padding:1px 9px`，高恰 28px），保持引导句 14px、技能名 24px、时限 13px 不缩字；`dockBottomOffset = selfbarH + infoH + 2 = 190+28+2 = 220` → 签底 y380（信息条顶 y383 上方 3px），签顶 y352（牌堆实际底 348.4 下方 3.6px）；`right:130px` → 右缘 x450（右外低席左缘 x456 左侧 6px；紧凑 6–8 人外低席左缘 x452 也留 2px），`max-width:min(322px, calc(100% - 138px))`。正常两字技能名宽 268.3（不限时）/290.3（剩余 56 秒），长名【丈八蛇矛】预计约 316px 仍单行且左缘 >124 左外低席右缘；极端更长未知技能名在 max-width 内换行、绝不截断或缩字（届时高度增长为边界，非真实技能名所及）。narrow 不与 infobar/handhdr/手牌/座位/牌堆/确认取消任一实际元素相交。
- **fluid/dense 透明容器边界（如实披露）**：两行签高约 53–60px，底在手牌滚动盒上缘之上，但会经过 `.handhdr` flex 行右侧的空白段（owner 2028.4px²、dense 1650.4px² 与 `.handhdr` 元素盒相交）。`.handhdr` 是透明全宽块，invoke-skill 时机其唯一可见内容为左侧 `手牌 N` 标签（owner 标签 rect x260..302、y608.3..626.5；dock x1071.8..1286；交集 0），`viewAsIntents` 在非 play 询问为空、无意图按钮。真实截图确认无文字/按钮被遮。与 `.selfbar` 容器相交只是「签是自栏的子节点」的必然包含关系。与 `.hand` 滚动盒、任意 `.hand .c`、`.tile`/`.art`/`.nm`/`.idbadge`/`.handnum`/`.tile-meta`/`.judge`、每 `.pile` 整盒与牌背、`.playzone .pc` 与 `.face`/`.dir`、`.platter`、`#btnConfirm`、`#btnCancel`、`.gcard`、`#skillDock` 及各技能钮、`.infobar`、标题/判定、舞台与视口外溢出全部为 0（两轮真实 Edge matrix、两种计时宽度）。

### 4. 纸面与字体（`src/web/style.css` phase52 段）

- 栈：`.selfbar` 内 `position:absolute; z-index:14`（高于手牌列 z9、platter z12、技能列 z13；不改变这些元素的位置/层叠语义），`pointer-events:none`，`opacity:1`。
- 纸：边框 `1px solid rgba(31,58,74,.58)`，圆角 `9px 11px 8px 11px`，内描线 `::before inset:3px` 墨青 16% 一像素；底色为**全不透明**两层：顶层 `radial-gradient(... rgba(232,149,107,.11), transparent)` 淡暖洗 + 底层 `linear-gradient(165deg,#fefbf3 0%,#faf5e8 58%,#f6eedc 100%)`（三色 alpha 全 1，最终背景 alpha=1）；投影 `0 10px 18px -12px rgba(16,43,55,.52), 0 3px 6px -4px rgba(16,43,55,.22), inset 0 1px 0 rgba(255,253,244,.95)`。非暗黑/金属/弹窗/通知红点。
- 字体层级与实测（真实 Chromium computed style）：

| 档位 | 引导句 | 技能名 | 时限小签 | 容器实测 |
|---|---|---|---|---|
| fluid 大桌面（owner 1600×812、1600×1000、1920×1080） | Noto Sans SC 15px/17.25px、600、ls .08em、`#243f4f` rgb(36,63,79) | Noto Serif SC 30px/31.5px、900、ls .02em、`#8d3122` rgb(141,49,34) | Noto Sans SC 13px/16.25px、600、ls .02em；不限时 `#3d5b68` rgb(61,91,104) / 限时 `#8a3a28` rgb(138,58,40) | 【刚烈】不限时 214.2×59.8；【洛神】限时 236.2×59.8；单行；lead 高17.3、skill 高31.5、timer 高21.3 |
| fluid 较矮（1366×768、1280×720） | 同上 15px | 28px/29.4px、900、`#8d3122` | 同上 13px | 【刚烈】206×57.6；【洛神】限时228×57.6；单行 |
| dense（1024×640） | 14px/16.8px、600、ls .06em、`#243f4f` | 24px/25.2px、900、ls .015em、`#8d3122` | 13px/16.25px；限时/不限时同上 | 【刚烈】184.2×53；【洛神】限时206.2×53；单行 |
| narrow（800×600，单行横签） | 14px/16.1px、ls .03em、`#243f4f` | 24px/24px、900、ls 0、`#8d3122` | 13px/16.25px，padding 1px 5px 2px | 【刚烈】268.3×28；【洛神】限时290.3×28；单行居中，lead/skill/timer 同行不重叠 |

- 技能名 `.dd-skill` 仅 `overflow-wrap:anywhere; overflow:visible; text-overflow:clip; white-space:normal`（无 `overflow:hidden`、无省略号、无 `-webkit-line-clamp`）；正常真实技能名全部单行（实测 lines=1、scrollWidth==clientWidth；`overflow` 可见使字形墨迹不裁切）。`.dd-lead` 固定短句 nowrap；`.dd-timer[hidden]` 不显示。
- 色彩语义克制：引导句墨蓝、仅技能名一种深朱砂重色；时限小签中性墨青（不限时）或同朱砂深色系小字（限时），无金/无多发散光。静态合同测试从 CSS 读取实际色值、纸底三色渐变全采样、时限签叠自身 tint 合成后计算 WCAG 对比：引导句 ≥9.575、技能名 ≥7.007、不限时小签 ≥5.670、限时小签 ≥6.098（全部 >4.5，技能名远高于大字 3）。无障碍：根 `role=group` + `aria-label`=权威问句全文，时限 `role=timer` + `data-timer`，隐藏节点不受读屏访问；无动画（不受 reduced-motion 影响），不抢焦点，不加 aria-live 以免每次计时 tick 反复播报。
- 旧 `.banner`/skill tooltip/技能钮三态/牌堆内收/环座/手牌安全区规则一行未改；dock 段只追加在文件末。font subset 未改，注释避开子集未收的「坞/廊」二字。

### 5. 生命周期与交互（未改控制器）

- 出现：仅 `state.game.activePrompt` 为短 invoke 且正常 playing；无询问、长句询问、其它 prompt、终局、断线、协议错误、设置页、重开清场时 `decisionDock` 缺省且 DOM hidden/清空。回答提交后但服务端未关闭前沿用既有 banner 行为：签仍显示、确认/取消禁用；权威 `promptClosed` 一到即收起。
- 计时：`timerDisplay(startTimerAnchor(active.timer, active.shownAt ?? now), now)` 与 banner/chooser/guanxing 同一函数；`app` timerRunner 每 200ms tick 传最新 VM。真实洛神 timer=30：dt1.32s「剩余 30 秒」→2.91s 27→…→29.76s「剩余 1 秒」→30.27s 服务端 `promptClosed p2 timeout` 后 hidden，零客户端 answer（全 WS answer 仅开局选将 p1 choice zhenji），日志「你 放弃发动【洛神】」，随后出牌阶段 p3 回到中央 `.banner direct`。有限档本地到 0 只显示「剩余 0 秒」（单测 now=31000），不提交、不自行禁用；真正关闭由权威服务端 timeout 驱动。
- 确认/取消：真实 Edge 刚烈 unlimited（owner 视口）点 `#btnConfirm`，WS answer 由 5→6 帧，唯一新增 `{v:3,t:"answer",requestId:"p7",answer:{kind:"invoke",value:true}}`；`p7 promptClosed answered` 后签 hidden；随后日志「判定 · 你 · 刚烈 · 判定牌【无懈可击】♠J → 不为红桃，刚烈生效」「你 的【刚烈】生效：电脑3 无法弃置两张手牌，受到 你 对其造成的 1 点伤害」「你 → 电脑3 受到 1 点普通伤害（体力 3 → 2）」，进入下一 play 询问 p8 仍无决策签。点 `#btnCancel` 唯一新增 `{kind:"invoke",value:false}`，日志「你 放弃发动【刚烈】」。单测另证重复确认/取消零追加、取消不走协议 cancel/pass、超时零发送、切到另一短句原位更新、切到长句/弃牌回到 banner。
- 按钮、技能钮 invoke 高亮、Q 键、右键、Esc、中央选牌/五谷/观星/回放/计时托管均未改；新增代码只读 VM、不产生协议帧。

## 量化验收（真实 Edge headless，CSS px）

### 改前 vs 改后 owner 1600×812@DPR1.8（同 seed30 自然刚烈）

| 项 | 改前 phase51 | 改后 phase52 |
|---|---|---|
| 提示位置 | 中央 `.banner` x530.1..765.9、y531.5..554.5（235.8×23） | 右下决策签 x1071.8..1286、y568.7..628.4（214.2×59.8） |
| 底/承托 | 透明无边框，直接压牌桌纹理 | 全不透明暖纸三段渐变 + 1px 墨蓝边 + 内细线 + 淡影 |
| 引导句 | 14px/21px、400、rgb(53,87,102)（与全句混排） | 「是否发动技能」Noto Sans SC 15px/17.25px、600、rgb(36,63,79) 独立一行 |
| 技能名 | 与全句同 14px/400 墨灰 | 「【刚烈】」Noto Serif SC 30px/31.5px、900、rgb(141,49,34) 深朱砂，rect 122.4×31.5 |
| 时限 | 同句内 12.5px/500 rgb(77,107,120) | 独立小纸签「不限时」13px/600 rgb(61,91,104)，53.8×21.3，圆角胶囊淡青底细边 |
| 确认/取消 | x1175..1285 / y721..759 与 y764..802；platter x1174..1286 y721..802 | 逐值相同（未挪按钮） |
| 相对关系 | 提示在中央牌下、远离按钮 | 右缘与 platter 同为 1286（差值 0）；签底到确认顶 92.6px；签底高于 `.hand` 上缘 4px；签顶距最近座位底 56.7px、距右牌堆底 23.3px |
| 遮叠 | 文字与底纹混色 | 与任意手牌卡/`.hand`/座位及姓名身份手牌数/牌堆/中央牌面/确认取消/技能钮/自将交集 0；仅与 `.handhdr` 透明右段盒相交 2028.4px²（可见标签交集 0，详见 §3） |

### 多视口矩阵（自然刚烈 unlimited，同一会话实时 resize；有限档另用自然洛神 timer=60 全矩阵复测）

| 视口 | tier | stage | dock rect（不限时【刚烈】） | 引导/技能/时限 px | 技能行 | dock 右缘=platter右缘差 | 到确认顶 gap | 到 `.hand` 顶 gap | 与座位/牌堆/牌面/按钮/手牌卡交集 | 非零容器交集 |
|---|---|---|---|---|---|---|---|---|---|---|
| 1920×1080 | fluid | 1590×1080 | 1365.8..1580 × 804.5..864.2（214.2×59.8） | 15 / 30 / 13 | 1 | 0 | 124.8 | 4.1 | 0 | 仅 handhdr 透明右段 2019.2、selfbar 容器 |
| 1600×1000 | fluid | 1296×1000 | 1071.8..1286 × 755.3..815（214.2×59.8） | 15 / 30 / 13 | 1 | 0 | 94 | 4 | 0 | 仅 handhdr 透明右段 2028.4、selfbar |
| 1600×812 owner | fluid | 1296×812 | 1071.8..1286 × 568.7..628.4（214.2×59.8） | 15 / 30 / 13 | 1 | 0 | 92.6 | 4 | 0 | 仅 handhdr 透明右段 2028.4、selfbar |
| 1366×768 | fluid | 1106.5×768 | 890.4..1096.5 × 529.6..587.2（206×57.6） | 15 / 28 / 13 | 1 | 0 | 89.8 | 4 | 0 | 仅 handhdr 透明右段 1850.2、selfbar |
| 1280×720 | fluid | 1036.8×720 | 820.8..1026.8 × 481.6..539.2（206×57.6） | 15 / 28 / 13 | 1 | 0 | 89.8 | 4 | 0 | 仅 handhdr 透明右段 1848、selfbar |
| 1024×640 | dense | 798.7×640 | 606.5..790.7 × 441.9..494.9（184.2×53） | 14 / 24 / 13 | 1 | 0 | 65.1 | 4.1 | 0 | 仅 handhdr 透明右段 1650.4、selfbar |
| 800×600 | narrow | 580×600 | 181.7..450 × 352..380（268.3×28，单行横签） | 14 / 24 / 13 | 1 | -124（右缘 450，避免右侧外低席 x456..574） | 签底到 platter 顶 33 | 到 `.hand` 顶 84.8 | **全部 0（含 infobar、handhdr、platter、confirm、cancel）** | 无 |

- 有限档（真实洛神 timer=60，标签「剩余 60…56 秒」宽 75.8px 小签，全矩阵实时 resize）：dock 尺寸/位置为 1920：1343.8..1580×804.5..864.2（236.2×59.8）；1600×1000 与 owner：1049.8..1286（236.2×59.8）；1366×768：868.4..1096.5×529.6..587.2（228×57.6）；1280×720：798.8..1026.8×481.6..539.2（228×57.6）；1024×640：584.5..790.7×441.9..494.9（206.2×53）；800×600：159.7..450×352..380（290.3×28）。全部技能名单行、与手牌/座位/牌堆/牌面/infobar/确认取消交集 0；fluid/dense 仅 handhdr 透明右段与 selfbar 容器，narrow 非零交集为空。
- 视觉自看截图：`tmp/phase52-decision-dock/evidence/after-matrix-1600x812-owner.png`、`after-ganglie-owner1600x812.png`、`after-matrix-1920x1080.png`、`after-matrix-1600x1000.png`、`after-matrix-1366x768.png`、`after-matrix-1280x720.png`、`after-matrix-1024x640.png`、`after-matrix-800x600.png`、`after-matrix-finite-owner.png`、`after-matrix-finite-800x600.png`、`after-luoshen-timer30-start.png`、`after-luoshen-timer30-mid.png`、`after-luoshen-timeout-hidden.png`、`after-ganglie-confirmed.png`、`after-ganglie-cancelled.png`、`before-ganglie-owner1600x812.png`。owner/dense 截图确认纸签在右下留白、与确认取消同列成组，无木刻牌面或座位文字被压；narrow 截图确认单行横签位于牌堆与信息条之间净空带，确认/取消与手牌完整露出。
- 健康：每轮真实探针 `healthy()` 的 console error/warning、pageerror、requestfailed、HTTP≥400 均为空（`out/after-ganglie.json`、`out/confirm-ganglie.json`、`out/cancel-ganglie.json`、`out/timer-luoshen.json`、`out/after-matrix*.json`）。

## 测试与改动面

- 初版（P52-01 前）`tests/web-client-phase52.test.ts` 11 例；P52-01 返修扩为 **16 例**（新增真实 prompt-view 长说明组，详见文末 P52-01 节，最终以 16 例为准）：①两种短句结构、19 个技能名/标点/空白原样保留；②20 条非短文本拒绝（长段/缺标点/嵌套/空名/尾随）；③模型仅收 invoke 短句、fixture 11 类只有两份 invoke 进入、计时标签 30→18→0/不限时、未知技能；④view-model 刚烈不限时：banner 缺省 + dock 字段 + 按钮仍可用；⑤限时锚点 t0→24→20→0 递减且零发送；⑥长段涅槃保持 banner + 8 类其它询问无 dock；⑦确认单帧 true、重复确认/再取消零追加、promptClosed answered 隐藏；⑧取消单帧 false、超时零发送、promptClosed timeout 隐藏；⑨短→短原位更新 requestId/引导句/技能名/时限，短→长→弃牌依次回落；⑩`dockBottomOffset` fluid/dense/narrow 精确值与高人数不变性；⑪CSS 静态合同（不透明纸底、hidden、pointer-events、无省略裁剪、**anywhere 换行、30/28/24px 三档、14/15px 引导、13px 时限、三档 WCAG 对比度实测 >4.5 且技能>7、引导>9）。
- 更新 `tests/web-protocol-fixtures.test.ts`：两份 invoke fixture 断言由「banner.text 等于原文」升级为「banner undefined + decisionDock 完整字段（requestId/skill/lead/skillName/text/timer）」，其它 9 类断言 banner 原文且 decisionDock 缺省；非弱化。
- 字体覆盖：新注释最初出现子集未收的「坞/廊」导致 phase49 字体测试红，已只在 `src/web/**` 注释改写为既有字形，不改字体资产/脚本/断言。
- 零改：`src/engine/**`、`src/ai/**`、`src/data/**`、`src/protocol/**`、`src/server/**`、`src/shared/**`、`protocol/fixtures/**`、依赖/锁、构建边界、`src/web/art/**`、`public/assets/**`、`scripts/sync-assets.mjs`。

## 未覆盖与保留边界

- 真实浏览器仅 Windows Edge headless、真实产品 bundle+真实 Node 后端、探针 port=0 隔离并停止；未用真实读屏软件（NVDA/VoiceOver）验证角色/朗读顺序，仅语义属性+对比度核算；未测 Firefox/Safari/触屏/帧率/真人观感。owner 人工验收未记录，待独立复核与 owner 真机观感验收。
- 真机自然对局只触发【刚烈】（伤害后通用短句）与【洛神】（准备阶段短句，含续问同形单测）；反馈/遗计/奸雄/装备技/未知短句等由同一文本结构模型与 fixture/单测覆盖，未逐技能开自然局。长段技能询问（涅槃/据守/铁骑等）真机未逐一下发，只由 prompt-view 真实文本 fixture 变体断言仍走中央 banner；其原样式/位置未被改动。
- 多视口为同一自然刚烈/洛神状态实时 resize；未对每个视口各开一局；6–8 人 debug 高人数未另跑自然询问真机（dock 锚点只依赖自栏/手牌/信息条，紧凑档外低席/牌堆更靠上，纯布局与 phase50/51 既有高人数测试保证其不增重叠；`dockBottomOffset` 单测覆盖 count 5..7 不漂移）。
- fluid/dense 决策签与 `.handhdr` 透明右段盒相交已量化披露（可见标签/按钮交集 0，`.hand` 与所有卡片 0）；若未来 invoke-skill 时机 `handhdr` 增加右侧可见/可点内容，需重新评估。narrow 横向单行适配只在 800×600（实测 stage 580×600）验证；其他 narrow 宽度/高度由同一 CSS 变量与 max-width 覆盖但未逐一真机截图；极端未知技能名的多字换行保持完整不截断，但 dock 高度增长可能超出窄净空带（真实在池技能名最长 6 字形含括号，预计单行，未逐一真机覆盖长名装备询问）。
- 未改牌堆/弃牌计数/顶牌、未改任何规则/协议/服务端/依赖；不 commit/push/reset/归档/同步主 spec。

## P52-01 返修（2027-01-01 独立审查后）：全部 `invoke-skill` 接管与长说明变体

### 审查问题与修订口径

- 独立审查 `tmp/review-phase52/report.md` 结论需修，仅一项一般 **P52-01**：初版仅两句正则进决策签，真实 `src/server/presentation/prompt-view.ts:407-472` 的 18 个长说明 `invoke-skill` 分支仍落旧中央透明 14px 小字，与 owner 担心的混色/小字同型；短签/narrow/行为质量通过。owner 未把验收缩为仅短句，返修 brief `tmp/dev-fix-phase52-p52-01.md` 要求全部 `kind==='invoke-skill'` 接管，不靠穷举句/技能 key。
- **修订后路由**：`buildSkillDecisionDock` 对任何 `invoke-skill` 都返回模型；只有能匹配两种短句锚定结构的走 `variant:'short'`（初版紧凑签外观/位置/行为/证据保持），其余全部走 `variant:'long'`。`view-model` 对所有 invoke-skill 令 `table.banner` 缺省；任何真实或未来长说明都不再回旧中央 banner。非 invoke-skill 的 10 类 prompt 一行未改。

### 真实 prompt-view 文案盘点（`out/prompt-inventory.json`，直接 bundle 调用 `buildPromptView`，非手写第二套）

| 分支 | skill / hint | 字数 | 变体 |
|---|---|---|---|
| 通用短句/装备/未知 | ganglie、bazhen、mystery_skill、luoshen invoke/continue | 12/12/23/12/11 | short（保持原紧凑签） |
| 黄天有受益者 | huangtian beneficiary seat1（张角） | 50 | long |
| 神速①/② | shensu option1 / option2 equipCount2 | 56 / 63 | long |
| 急救自救/救他人 | jijiu beneficiary seat0 / seat3 | 47 / 49 | long |
| 乱武 | luanwu | 32 | long |
| 观星（最长） | guanxing | **80** | long |
| 铁骑有/无目标 | tieqi target seat2 / {} | 53 / 26 | long |
| 颂威有受益者 | songwei beneficiary seat1 | 32 | long |
| 涅槃 | niepan | 69 | long |
| 据守 | jushou | 39 | long |
| 放逐 | fangzhu | 58 | long |
| 悲歌 | beige target seat4 | 46 | long |
| 放权 | fangquan | 67 | long |
| 巧变 判定/摸牌/出牌 | qiaobian phase judge/draw/play | 35 / 61 / 67 | long |

最长真实句为观星 80 字；另有 `huangtian` 无受益者/`jijiu` 无受益者/`songwei` 无受益者等走通用短句回退仍 short；任何未来新文案/未知 skill key 只要 `kind==='invoke-skill'` 即 long，`skillLabel(skill)` 未知时回退 key，空 skill 再从原文【】或「技能」兜底，正文始终原文，不会 undefined/丢字。

### 模型与 DOM

- `SkillDecisionDockView` 增 `variant:'short'|'long'`；其余字段不变。short：`lead/skillName` 取权威文本捕获；long：`lead='是否发动技能'`、`skillName='【'+skillLabel(prompt.skill)+'】'`、`text`=权威 banner 全文（含技能名/玩家名/动态阶段/数量/括号提示，逐字不截断不改写）。`longSkillName(skill,text)` 为稳健标题解析纯函数。
- `Table` 决策签骨架新增 `p#skillDecisionBody.dd-body[hidden]`；`syncDecisionDock` key 含 `variant|requestId|lead|skillName|text`，长变体写 body 原文并显示、短变体清空隐藏；写 `data-variant`、`data-skill/data-request-id/aria-label`（全文）及 `.table[data-decision-variant]`；`hideDecisionDock` 清空 body/属性并移除 table 属性，`showReveal/showFault/showSetup` 同样收起；计时 ticker 仍只刷 `.dd-timer`，不重建/不抢焦点。`pointer-events:none` 继承到 body，无监听。

### 长变体视觉与字号（真实 Edge computed）

- 继承同一全不透明暖纸底 `linear-gradient(165deg,#fefbf3,#faf5e8,#f6eedc)` + 淡暖径向洗、1px rgba(31,58,74,.58) 墨边、内描线、克制投影。标题：引导句墨蓝 `#243f4f`（15px fluid /14px dense+narrow，600），技能名 Noto Serif SC 900 `#8d3122`（30px/31.5px 大桌面、28px/29.4px 较矮 fluid、24px/25.2px dense+narrow），时限独立 13px 小签（不限时 `#3d5b68` / 限时 `#8a3a28`）。正文 `.dd-body`：墨蓝 `#1b3645` rgb(27,54,69)、字重 500、左对齐、`white-space:normal; overflow-wrap:anywhere`，上方 1px 淡分隔线；fluid 16px/1.65=26.4px、dense 15px/1.6=24px、narrow 15px/1.55=23.25px；对比纸底三色最低 10.952:1（全部远 >4.5）。无 `text-overflow:ellipsis`、无 `overflow:hidden`/`max-height` 内滚、不缩字；实测 body scrollWidth==clientWidth、scrollHeight≤clientHeight、正文逐字=权威全文。

### 响应式位置与实测（自然 `seed38 pick2` 诸葛亮【观星】80 字，owner 1600×812@DPR1.8；真实 Edge headless）

- **为什么 fluid/dense 长变体不用右下**：owner 右下自签底 y628.4 向上，右外低席实际底 y512、右牌堆实际底 y545.4，且手牌滚动盒上缘 y632.4；在宽度>13px 时会碰右低席（top≥516）或右牌堆（top≥549）与手牌，可用高度不足（最长 guanxing 80 字在 owner 宽 318 内正文需 4 行 112.6px+标题≈185px）。1366/1280/1600×1000/1920 同核。故 fluid/dense 长说明用**同纸签体系居中不透明纸面板**：`left/right = var(--p50-pile-x)+var(--p50-pile-w)+12px`（dense +8px），底沿用 `--p52-dock-bottom`，正好落在左右牌堆之间的净空列、顶排座位之下、手牌滚动盒上缘上方 4px；随 ResizeObserver/内联 p50 变量实时定位。长变体激活时暂时 `display:none` 让出中央非交互 `.playzone/.stage-title/.subtitle/.judgebox`（不重建 DOM，隐藏即恢复），面板不透明无混色；两堆、环座、手牌、技能钮、信息条、确认/取消、日志原位可见可点。与短签相比位置由右下改中央下方是同纸签的专用长变体，不改变短签。
- **narrow 800×600**：右下/四角物理无足够净空；同体系居中纸面板 `left:124px; right:124px; bottom:calc(--p52-dock-bottom + 1px)` → x124..456、底 y379（信息条顶383上方4px）、宽332；顶行 flex 横排引导句+技能名+时限（14/24/13px），正文整段换行。激活时中央非交互 playzone/title/subtitle/judgebox 与 `.center .piles` 两堆装饰牌背暂时让出（display:none），环座、信息条、手牌、技能钮、确认/取消、日志原位可见可点；关闭立即恢复（取消截图确认两堆/题字/手牌全部恢复）。这是窄屏物理约束的明示回退，不静默截断/缩字/内滚。
- **before 对照口径**：用 `git archive HEAD`（0a52704 phase51，长 invoke 在初版/基线同样落旧 banner）在 `tmp/phase52-decision-dock/before-src` 独立 `vite build`（产物 hash 与 phase51 一致 `index-D6EXuXum.css`/`index-Df1s7Y61.js`），当前未改的 `dist-server/server.mjs --static before-src/dist` 起真实服务；before/after 均自然 seed38 pick2 到第4回合准备阶段 `invoke-skill guanxing p5`，无任何 DOM 注入。

| 视口 | tier | before 旧中央 `.banner` | after 长签 rect（w×h） | 技能名/引导/时限 | body 字号·行高·行数 | 左/右牌堆净距 | 到 `.hand` 上缘 | 与牌堆/座位/手牌卡/按钮/信息条/可见 handhdr 标签交集 | 其他 |
|---|---|---|---|---|---|---|---|---|---|
| 1600×812 owner | fluid | x466..830、y468.5..554.5（364×86，4行透明 14px/21px/400 rgb(53,87,102)，timer 12.5px） | **x472..824、y443.1..628.4（352×185.3）** | 30px serif 900 rgb(141,49,34) /15px /13px | 16px · 26.4px · **4行**（body 318×112.6） | 12 / 12 px | 4px | 全 0（`.hand` 0、cardsAny 0、piles 0、tiles全盒/art/name/badge/handnum/meta 0、confirm/cancel/platter 0、infobar 0、gcard/skillDock 0、手牌字标 handhdrLabel 0） | body clip X/Y=0；仅透明 `.handhdr` 右段 7744、祖先 `.selfbar`；中心 playzone/title 已让位=0 |
| 1920×1080 | fluid | — | x591..999、y678.9..864.2（408×185.3） | 30/15/13 | 16 · 26.4 · 4行（374×112.6） | 12 / 12 | 4.1 | 全 0；handhdrLabel 0 | body clip 0；仅透明 handhdr 8935.2、selfbar |
| 1600×1000 | fluid | — | x444..852、y629.7..815（408×185.3） | 30/15/13 | 16 · 26.4 · 4行（374×112.6） | 12 / 12 | 4 | 全 0 | body clip 0；仅透明 handhdr 8976、selfbar |
| 1366×768 | fluid | — | x390..716.5、y377.6..587.2（326.5×209.6） | 28/15/13 | 16 · 26.4 · **5行**（292.5×139） | 12 / 12 | 4 | 全 0 | body clip 0；仅透明 handhdr 7183、selfbar |
| 1280×720 | fluid | — | x358.5..678.3、y329.6..539.2（319.8×209.6） | 28/15/13 | 16 · 26.4 · 5行（285.8×139） | 12 / 12 | 4 | 全 0 | body clip 0；仅透明 handhdr 7035.6、selfbar |
| 1024×640 | dense | — | x285.5..513.2、y277.9..494.9（227.7×217） | 24/14/13 | 15 · 24 · **6行**（201.7×151） | 8 / 8 | 4.1 | 全 0 | body clip 0；仅透明 handhdr 4075.8、selfbar；piles 仍可见 |
| 800×600 | narrow | — | x124..456、y237.8..379（332×141.2） | 24/14/13 | 15 · 23.25 · **4行**（316×97） | 两堆让位 display:none | 到 `.hand` 85.8 | **全部 0（非零 numeric 空、list 空；含 infobar/handhdr/piles/platter/confirm/cancel/座位）** | body clip 0；顶行 lead/skill/timer 同行，正文 4 行 |

- 逐字/可读性：每个视口 `dock.text`/`aria-label`/body 文本与 prompt-view 原文 80 字逐字相同；body `scrollW==clientW`、`scrollH<=clientH`、`textClippedX/Y=0`；标题技能名单行 lines=1，无省略/裁剪。截图自看 owner/1366/dense/narrow 均大号深朱砂技能名+墨蓝高对比正文在实底暖纸上、无旧小字、无牌纹混色（`after-long-guanxing-owner1600x812.png`、`after-long-matrix-*.png`；before `before-long-guanxing-owner1600x812.png`）。owner 自然 before/after 截图同局同回合同 5 张手牌同日志，差异仅提示呈现（after 期间中央「准备阶段」题字/出牌区让位，纸面板取代旧裸字）。
- **有限档**：`timer=30` 自然观星长签起始 owner rect x472..824、y443.1..628.4（352×185.3），技能名 30px/31.5px，正文 16/26.4 四行；时限签「剩余 30 秒」13px rgb(138,58,40) 独立 75.8×21.3；samples dt0→剩余30、1.82s→28、…、29.72s→1、30.23s hidden；权威 `promptClosed p5 timeout`，`p5Answers=0`（全量 answers 仅开局/此前 p1-p4），日志「你 放弃发动【观星】」，随后 p6 play 回来、中央 banner direct「出牌阶段 · 请选一张牌」、无决策签；健康空。截图 `after-long-guanxing-timer30-start.png`、`-mid.png`、`after-long-guanxing-timeout-hidden.png`；数据 `out/timer-long-guanxing.json`。
- **确认/取消**：owner 自然观星 unlimited 点 `#btnConfirm` → `p5Answers` 0→1 唯一 `{v:3,t:'answer',requestId:'p5',answer:{kind:'invoke',value:true}}`，随即进入 `p6 kind='guanxing'`（#gxPanel.open=true，真实观星排序面板展示5张牌），决策签隐藏、中央让位恢复；截图 `after-long-guanxing-confirmed.png`。点 `#btnCancel` → 唯一 `{kind:'invoke',value:false}`，p5 无更多帧，日志「你 放弃发动【观星】」，p6 play 恢复中央出牌阶段题字/两堆/手牌；截图 `after-long-guanxing-cancelled.png`。健康 console/pageerror/failed/httpbad 均空。数据 `out/confirm-long-guanxing.json`、`out/cancel-long-guanxing.json`。
- 初版短签未回归：当前构建重跑自然刚烈 owner（seed30 pick1）`after-ganglie.json`：`data-variant=short` rect 仍 x1071.8..1286、y568.7..628.4（214.2×59.8），技能名 30px 单行，`.dd-body` hidden/不可见，`.banner` 无；仅与透明 handhdr 右段2028.4/selfbar相交；`after-ganglie-owner1600x812.png` 重拍外观一致。初版短签 7 视口矩阵、洛神 timer30、确认/取消原始证据继续保留（现构建 changelog 仅增长变体分支/属性，短签 CSS 未改）。

### P52-01 测试与门禁

- `tests/web-client-phase52.test.ts` 11→**16 例**：新增真实 `buildPromptView`（服务端权威函数）对 4 短 + 18 长分支逐一断言 short/long、`skillName`、`text` 逐字与长度（观星 80 最长、黄天受益者、神速②可弃装备2、急救自救、巧变出牌阶段等动态片段）；未知 `future_skill`/空 skill 回退不 undefined；18 条真实长句逐一经 fixture→store→InteractionController→view-model 断言只有 `decisionDock(variant:'long',text全文)`、`banner===undefined`、确认/取消可用；长句限时 t0/10.5s/30s 递减到0 全文保留零发送；长句确认/取消/超时各单帧与 `promptClosed` 隐藏；切换覆盖 短→短→长→短→普通弃牌。样式合同加长变体：body 16/1.65 fluid、15/1.6 dense、15/1.55 narrow、无 overflow hidden/max-height/ellipsis、anywhere、居中 left/right calc、中央让位规则、narrow piles 让位、body 对比度 >10。`tests/web-protocol-fixtures.test.ts` 两份短 fixture 对象加 `variant:'short'`，其余不弱化；全部旧 phase51 等测试未弱化。
- 最终门禁见 `tmp/phase52-decision-dock/report.md` §P52-01（最终数字以 `logs/*-final.log` 为准）；`openspec validate phase52-skill-decision-dock --strict` 必须 valid；`validate --all` 36 passed/0 failed。

### P52-01 保留边界

- 真实自然长句实机为【观星】80 字（最长、含动态 X/至多5张/括号提示），覆盖 owner before/after、7 视口矩阵、确认/取消/timer30 超时；其余 17 条真实长分支由真实 prompt-view bundle 文本+模型/路由/静态合同覆盖，未逐技能开自然局；因观星是最长真实句，其余更短文本行高不超过观星的分档行数上限（静态几何估算，非逐一真机截图）。
- 长变体 fluid/dense 位于中央两堆间净空列，会覆盖中央非交互出牌/题字/判定；实现为长变体激活期间暂时 `display:none` 让出（不重建，关闭恢复），不遮牌堆/座位/手牌/技能钮/信息条/确认取消/日志。narrow 进一步让出两堆装饰牌背（display:none）以换取 332×141 的净空纸面；这是 800×600 物理约束下明示回退，环座/手牌/按钮/信息条/日志保持可见可点。若 owner 认为长说明也必须在右下，需要更小舞台专门设计或滚动/分页（当前禁止内滚/截断，未做）。
- fluid/dense 长面板与透明 `.handhdr` 右段盒及祖先 `.selfbar` 盒有容器级相交（可见标签/意图按钮/手牌卡交集0）；narrow 全零。与短签相同透明容器边界。
- 未真实读屏/Firefox/Safari/触屏/帧率；6–8 人 debug 高人数未另跑自然长询问真机；未改规则/协议/服务端/依赖，未 commit/push/归档；owner 人工验收与独立复核待完成。
