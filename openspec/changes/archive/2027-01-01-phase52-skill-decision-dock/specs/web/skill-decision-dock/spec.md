# web/skill-decision-dock Specification

## Purpose

phase52 为《江天向晚》实时牌桌新增技能发动决策签，回应 owner 对 phase50/51 真机的反馈：伤害后【刚烈】等技能发动询问此前只是中央牌下方一行 14px、透明底、与牌面纹理混色的裸字。全部 `PromptBody.kind === 'invoke-skill'` 由同一决策签接管：短是否句保持右下紧凑签，其余带规则/成本/括号提示的长说明用同纸签体系的实底暖纸响应式长变体逐字呈现权威全文（P52-01 返修）。只约束 Web 客户端模型/DOM/CSS；规则、随机、数据、协议 v3、服务端、控制器、计时器、依赖与原版素材不变。

## ADDED Requirements

### Requirement: 全部invoke-skill按kind进入决策签且只在决策签显示一次

Web 客户端 SHALL 对任何 `PromptBody.kind === 'invoke-skill'` 产出 `TableView.decisionDock`，按权威 `view.banner.text` 能否匹配两种短句结构选 `variant:'short'` 或 `'long'`；不得用长句穷举或技能 key 白名单限制覆盖。所有 invoke-skill 的 `TableView.banner` MUST 缺省，同一询问不得在中央重复显示。非 invoke-skill 的 prompt MUST NOT 产出决策签且保持原 `.banner` 文案/样式/位置。

#### Scenario: 真实 prompt-view 短句与全部长说明均进入

- **WHEN** 直接调用真实 `buildPromptView` 生成 ganglie/bazhen/luoshen(invoke/continue) 短句与 huangtian有受益者、shensu①②、jijiu(自救/救他人)、luanwu、guanxing、tieqi(有/无目标)、songwei、niepan、jushou、fangzhu、beige、fangquan、qiaobian(判定/摸牌/出牌) 共 18 条长说明，再经真实 fixture→store→InteractionController→view-model
- **THEN** 四个短句为 `variant:'short'`，18 条长说明全部为 `variant:'long'`、`table.banner===undefined`、`table.decisionDock.text` 逐字等于权威横幅、确认/取消可用；v3 两份 invoke fixture 为 short 且 banner 缺省，其它 9 类 fixture（以及真实 play/use-card/respond-card/select-cards/discard/choice/choose-player(s)/choose-card/guanxing）`decisionDock===undefined` 且 banner 原文/既有直选轻提示不变

#### Scenario: 未知技能与未来新文案稳健回退

- **WHEN** `kind:'invoke-skill'` 的 skill 为未知 `future_skill`、空字符串或未来新文案（如「未来新技能【天工】：是否弃置一张装备牌并摸两张牌？（确定发动 / 取消不发动）」）
- **THEN** 仍产 `variant:'long'` 模型：`skillName` 依次为 `【future_skill】`、原文括号 `【星落】` 或通用「技能」，绝不 undefined/空丢；`text` 原样等于权威全文；`longSkillName('',text)` 不返回 undefined/空串

### Requirement: 决策签模型字段与长短变体技能名正文原样保留

`SkillDecisionDockView` MUST 含 `variant:'short'|'long'`、`requestId`、`skill`、`lead`、`skillName`、`text`、`timerLabel`、`timerMode`，有限档另含 `countdownMs`。短句 `lead` MUST 为 `是否发动技能` 或 `是否继续发动`，`skillName` MUST 为权威文本中【】原文；长句 `lead='是否发动技能'`、`skillName='【'+skillLabel(skill)+'】'`。两种变体 `skillName` 与 `text` MUST 原样保留全部括号、标点、空白、玩家名、动态数量/阶段、成本与提示，不得 trim、改写、截断、缩写或省略；`skill` 仅作 data 透传。

#### Scenario: 最长观星与动态片段逐字保留

- **WHEN** 解析真实观星 80 字、黄天受益者 50 字、神速② 63 字、急救自救 47 字、巧变出牌阶段 67 字、涅槃 69 字、放逐 58 字、铁骑有目标 53 字
- **THEN** `guanxing` 长度 80、全文逐字等于「是否发动【观星】：观看牌堆顶 X 张牌（X 为存活角色数，至多 5 张），将任意数量以任意顺序置于牌堆顶，其余以任意顺序置于牌堆底？（确定发动 / 取消不发动）」；黄天含「电脑1（张角）」与「（确定交出 / 取消拒绝）」；神速②含「（可弃装备 2 张；确定发动 / 取消不发动）」；急救含「使用（自救）？」；巧变含「跳过你的出牌阶段」；所有 `text` 与 `buildPromptView` 输出全等、无省略号/裁剪；short 技能名如 `【刚烈】`、`【  spaced  】`、`【mystery_skill】` 原样

### Requirement: 时限与提示同源且持续刷新到0不自作主张提交

`timerLabel`、`timerMode`、`countdownMs` MUST 对长短变体都由与提示相同的 `TimerDisplay`（同一 `PromptTimer` 与 `shownAt` 锚点）派生：不限时显示独立「不限时」且无 `countdownMs`；有限档显示「剩余 N 秒」随 200ms ticker 递减可为 0。到 0 MUST 只显示「剩余 0 秒」，不得发送 answer/cancel、自行托管或禁用；关闭只由权威 `promptClosed(timeout)` 驱动。计时刷新 MUST 只改时限小签文本与 `data-timer`，不重建整桌/整签、不抢焦点。

#### Scenario: 短签与长签有限档、无限档递减

- **WHEN** 短洛神/长观星 timer finite 30000、shownAt=1000，在 now=1000、11500、31000 构建模型；以及真实 Edge 自然洛神 timer=30、自然观星长句 timer=30 等待超时
- **THEN** 两变体 t0 标签「剩余 30 秒」、10.5s 后「剩余 20 秒」、到 0「剩余 0 秒」，长句全文仍在、零客户端发送；真实洛神 dt≈1.32s..29.76s 连续 30→1 秒、≈30.27s 权威 timeout 隐藏；真实观星长签 timer=30 起始「剩余 30 秒」独立小签 rgb(138,58,40) 75.8×21.3，samples 0→30、1.82→28…29.72→1、30.23s hidden，`promptClosed p5 timeout`、p5Answers=0、日志「你 放弃发动【观星】」，随后 p6 play 无决策签；不限时模型无 `countdownMs`

### Requirement: 短问句右下紧凑签位置与字号保持不变

短句决策签 MUST 保持已认可外观：fluid/dense 在 `.selfbar` 内右缘与 `.platter` 对齐、底由 `dockBottomOffset` 锚在手牌滚动盒上缘上方4px；不透明暖纸 `#fefbf3→#faf5e8→#f6eedc`、细墨边、淡暖洗；引导句 fluid 15px / dense+narrow 14px 墨蓝 `#243f4f`，技能名 Noto Serif SC 900 深朱砂 `#8d3122` 大桌面30px/较矮fluid28px/dense+narrow24px，时限独立13px小签；对比度全部≥4.5。`narrow` MUST 保持单行横签（高28px，右缘450、y352..380）且零交集；`.dd-body` MUST 对短签隐藏不可见。

#### Scenario: 短签无回归

- **WHEN** 当前构建真实 Edge 重测 owner 1600×812@DPR1.8 自然刚烈 seed30 pick1，以及沿用初版 7 视口/洛神/确认取消证据
- **THEN** `data-variant='short'`、rect 仍 x1071.8..1286、y568.7..628.4（214.2×59.8），技能名30px/31.5px单行、引导15px、时限13px「不限时」，`.dd-body` hidden 且不可见，`.banner` 无；确认/取消 rect 逐值不变，与手牌卡/座位/两堆/中央牌/按钮交集0（仅透明 `.handhdr` 右段2028.4、祖先 selfbar）；narrow 横签268.3/290.3×28 零交集；CSS 静态字号/对比合同通过

### Requirement: 长说明变体实底暖纸高对比正文逐字呈现且不截断不内滚

长变体 MUST 使用同体系全不透明暖纸底、细墨边、轻影与淡暖洗；标题区小引导句墨蓝 + 大号 Noto Serif SC 900 深朱砂技能名（fluid 大桌面30px、较矮fluid28px、dense/narrow24px）+ 独立13px时限小签；正文 `.dd-body` MUST 墨蓝 `#1b3645` 字重500，fluid 16px/1.65、dense 15px/1.6、narrow 15px/1.55，对比度≥4.5。正文 MUST `white-space:normal; overflow-wrap:anywhere; overflow:visible`，不得 `text-overflow:ellipsis`、`-webkit-line-clamp`、`max-height` 或 `overflow:hidden` 内部滚动藏规则；宽度不足 MUST 换行增高，不缩成旧小字、不截断任何字符/括号提示。

#### Scenario: owner 与各档 computed style/可读性

- **WHEN** 真实 Edge owner 1600×812@DPR1.8 渲染自然最长观星长签（80字，unlimited 与 timer=30）及 7 视口矩阵
- **THEN** owner 长签 x472..824、y443.1..628.4（352×185.3）；引导15px、技能【观星】30px/31.5px 900 rgb(141,49,34) 单行 rect122.4×31.5、时限13px 独立；正文 rect 318×112.6、computed 16px/26.4px 500 rgb(27,54,69)、4 行，scrollW==clientW 318、body 无裁剪 X/Y=0，全文80字与 aria-label/prompt-view 原文逐字相同；对比最低 10.952:1；1366/1280 为 16px/26.4px 5行；dense 15px/24px 6行；narrow 15px/23.25px 4行；全部技能名单行、无省略/裁剪/内滚/旧 banner

### Requirement: 长说明变体响应式落在净空纸面且不遮可操作内容

fluid/dense 长变体 MUST 位于左右牌堆之间的居中不透明纸面板（`left/right = pileX+pileW+12px`，dense +8px，底沿用 `dockBottomOffset` 在手牌盒上缘上方4px），不得与任何 `.hand .c`、`.hand`、`.pile`、`.tile` 全盒及立绘/姓名/徽章/手牌数、`.playzone` 可见牌面、`.infobar`、`#btnConfirm/#btnCancel`、`#skillDock`、自己武将卡、日志相交；激活期间 MAY 暂时 `display:none` 让出中央非交互 `.playzone/stage-title/subtitle/judgebox`，关闭 MUST 立即恢复不重建。`narrow` 800×600 MUST 用同体系居中纸面板 x124..456、底y379、顶行横排引导+技能+时限、正文换行；激活期间 MAY 让出中央非交互展示与 `.center .piles` 装饰牌背，环座/信息条/手牌/技能钮/确认取消/日志 MUST 原位可见可点，关闭恢复。

#### Scenario: 观星长签七视口矩阵与零交集

- **WHEN** 同一自然观星长签会话真实 Edge 实时 resize 1920×1080、1600×1000、1600×812、1366×768、1280×720、1024×640、800×600
- **THEN** rect 依次为 591..999×678.9..864.2（408×185.3）、444..852×629.7..815（408×185.3）、472..824×443.1..628.4（352×185.3）、390..716.5×377.6..587.2（326.5×209.6）、358.5..678.3×329.6..539.2（319.8×209.6）、285.5..513.2×277.9..494.9（227.7×217）、124..456×237.8..379（332×141.2）；fluid/dense 到左右牌堆净距 12/12 或 8/8px、签底到 `.hand` 上缘约4px；与手牌卡/`.hand`/牌堆整盒牌背/座位全盒与可见子项/确认取消/platter/技能钮/infobar/可见 handhdr 标签交集全 0（仅透明 handhdr 右段与祖先 selfbar 容器）；narrow 全部检测项交集为0（含 infobar/handhdr/piles/platter/confirm/cancel/座位）；中央让位元素 rect0，关闭恢复；console/pageerror/failed/httpbad 全空

### Requirement: 决策签生命周期完整且不残留不抢焦点

决策签 MUST 仅在活动 invoke-skill 询问期间显示；`promptClosed`（answered/timeout/cancelled）、新 prompt、终局、断线/协议错误、返回设置、重开清场后 MUST 隐藏并清空 lead/skill/body/timer、`data-variant/data-skill/data-request-id/aria-label` 并移除 `.table[data-decision-variant]`，让位元素恢复，不得残留空框/上一问。短↔长切换 MUST 同签原位更新 variant、requestId、引导句、技能名、正文与时限；切到非 invoke MUST 隐藏并恢复该询问 banner。DOM MUST 默认 hidden、`pointer-events:none`、无监听、不抢焦点不拦按钮；`role=group` 与 `role=timer` 保留，不因计时 tick 反复 live。

#### Scenario: 短长短切换、确认取消超时清理与焦点

- **WHEN** 纯测试依次驱动短刚烈→短洛神续问→长放逐→短反馈→普通弃牌；长涅槃确认/取消/超时；真实 Edge 自然观星长签点击 `#btnConfirm`/`#btnCancel`/等待 timeout；读取 activeElement 与元素命中
- **THEN** 模型依次 short→short→long(【放逐】全文)→short→undefined，旧正文不残留、弃牌恢复原 banner、发送数组零新增；长涅槃确认只发一帧 invoke true、取消只发一帧 invoke false、超时零发送，promptClosed 后 decisionDock/banner 均 undefined；真实观星确认 p5Answers 0→1 invoke true 后进入 p6 观星排序面板（#gxPanel.open=true）且签隐藏，取消唯一 invoke false 日志「你 放弃发动【观星】」恢复出牌阶段，超时隐藏且 p5Answers=0；真实页面 activeElement=BODY、签中心命中下层元素、confirm/cancel 命中各自按钮，`.decision-dock[hidden]` display:none

### Requirement: 原有确认取消键盘技能语义与权威结果不变

确认 `#btnConfirm` MUST 仍只发送一帧 `answer {kind:'invoke',value:true}`，取消 `#btnCancel` MUST 仍只发送一帧 `{kind:'invoke',value:false}`（不是协议 cancel/pass）；提交上锁后重复确认/取消 MUST NOT 追加帧；取消或超时 MUST NOT 由客户端发送 fallback。技能钮、Q、右键、Esc、键盘可达、服务端答案校验、计时托管、随机与结算日志 MUST 保持原语义不变；长短变体共用同一控制器。

#### Scenario: 短刚烈与长观星真实行为

- **WHEN** 真实 Edge owner 自然刚烈点击确认/取消；自然观星长签点击确认/取消/等待 timer=30 超时
- **THEN** 刚烈 answer 5→6 唯一新增 invoke true(p7)，日志判定【无懈可击】♠J 不为红桃生效、电脑3 无法弃牌受伤3→2，p8 play 恢复；取消唯一新增 invoke false 日志「你 放弃发动【刚烈】」；观星长签确认/取消各唯一帧并分别进入 guanxing 排序或放弃日志，超时零 p5 answer 日志「你 放弃发动【观星】」，所有 health 空
