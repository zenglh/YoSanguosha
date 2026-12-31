# ui/table-feedback Specification

## MODIFIED Requirements

### Requirement: 开局设置页与产品模式

普通无旧运行时参数的根 URL SHALL 先显示开局设置页而不是直接开局。设置页 MUST 显示在 `#stage` 内并以《江天向晚》水墨淡彩整屏插画、纸签式原生单选与唯一朱砂主按钮呈现；为让整屏插画成立，设置期间 MAY 隐藏并列的 `aside.log#logPanel`（不占栅格、不进入 Tab 顺序），进入连接、选将或牌局后 MUST 恢复独立可见可读。产品只提供「1v1 人机」（默认）与「5 人身份局」两种模式和 `30 秒`（默认）/`60 秒`/`120 秒`/`不限时` 四档时限，真值、默认值、映射与旧 URL 解析不变。控件 MUST 原生可访问（Tab、方向键、Enter/Space、焦点可见），选中态以颜色加文字或印记明显表达、切换不抖动；1280×785、1024×640、800×600 与更宽桌面可读可点、不越界、不重叠舞台内元素。启动失败 MUST 在浅底上高对比显示 `#setupError[role=alert]` 与既有中文原因并恢复可重试按钮。长说明 MAY 收敛为简短副句或读屏替代，但不得编造模式或时限、英文 key 或假状态。

#### Scenario: 普通根 URL 进入设置且默认 1v1+30

- **WHEN** 真实 Edge 打开无查询参数的 `/`
- **THEN** `#setupPanel` 在 `#stage` 内以淡彩江天背景与纸签控件显示，存在唯一主按钮 `#btnStartGame` 文案「开始游戏」；`input[name=mode]:checked` 为 `1v1`、`input[name=timer]:checked` 为 `30`；设置态 `aside.log` 隐藏且表单不保留暗色日志栏空隙；未点前无选将层、座位、手牌或日志；焦点落在默认选中的模式 radio

#### Scenario: 键盘选择并开始

- **WHEN** 在设置页用方向键在模式组选择或切回、Tab 进入时限组用方向键选 60 秒、Tab 到「开始游戏」按 Enter
- **THEN** 原生 radio 与焦点可见样式随键盘更新，选中以朱砂印或深靛纸签加文字双重表达；提交时按钮先禁用显示「正在连接…」；设置态结束进入真实选将后 `aside.log` 恢复非零尺寸独立可见，所选 60 秒时限显示；1v1 为 5 候选加 1 名电脑对手；页面零 console/page 错误

#### Scenario: 键盘 Space 提交

- **WHEN** 在设置页 Tab 到唯一主按钮「开始游戏」后按 Space；另模拟 bootstrap 失败后恢复再点开始
- **THEN** 原生 `button[type=submit]` 的键盘激活触发表单提交，离开设置进入真实选将且使用当前选中模式与时限；失败时新浅底高对比 `#setupError[role=alert]` 显示既有中文原因，按钮恢复可用文案「开始游戏」，再试成功，不循环请求不泄露 token

### Requirement: 选将候选悬停与聚焦武将信息

选将界面（`general-selection` 的 `choice`）SHALL 只以五张等大完整原版武将整卡为陈列主体，不设常驻标题大横幅、右侧技能详情、名字栏或说明段；底部唯一「确认选择」，顶部至多极轻身份、主公与倒计时。原生 button 候选点选只改本机草稿并显示朱砂环「已选」，再点取消并禁用确认，确认才提交；悬停或聚焦只查看，不得改选中。此时 SHALL 只显示一张淡纸 `#uiTooltip[role=tooltip]`，含姓名、势力、体力上限与 `generalCandidateTooltip` 的完整一般技能及标注主公技原文，不截断、无英文 key；默认定位于卡上方并翻边夹取，卡内移动稳定，移出/失焦/Esc 隐藏，不挡点击并经 `aria-describedby` 关联当前按钮。旧浮层在确认或新局后清除，选将不显示动态气血。

#### Scenario: 悬停多技能/主公将看到全部技能说明

- **WHEN** 悬停或聚焦池内任意候选（属性化覆盖 51 将，含多技能与设主公技者）
- **THEN** 只有一张 `#uiTooltip[role=tooltip]` 纸签，标题为武将名，副标题含势力与体力上限，sections 逐项等于一般技能加主公技（标题带「主公技」）的 `skills.json` 名称与完整 `desc`；51 将全部通过、78 个一般技能引用加 7 个主公技无缺漏无截断、无英文 key/undefined/NaN；内容与 `generalCandidateTooltip` 一致

#### Scenario: 整卡命中、锚定稳定、切换与隐藏

- **WHEN** 鼠标进入候选图片任一位置、在卡内移动、切到另一张卡、移到遮罩空白处
- **THEN** 整卡任一点显示同一内容；卡内移动浮层矩形不变且卡片布局与选中草稿无位移；浮层默认在卡片正上方居中并与牌顶留间隙，靠上缘时翻到可容纳的一侧，完整夹在舞台内；切卡后内容立即变新将，移出/失焦/Esc 后 `#uiTooltip` 隐藏且 `aria-describedby` 清理

#### Scenario: 不挡点击且选择后消失

- **WHEN** 已选孙权后悬停诸葛亮，真实点击被悬停的同一张卡；再点已选卡取消，之后重新选一张并点「确认选择」
- **THEN** 浮层 `pointer-events:none` 不挡命中；点击候选只把本机草稿切到该将并显示朱砂环轻抬与「已选」，查看态标签消失、浮层隐藏，WS 此时零 answer 帧；点已选卡取消且确认禁用；重新选中确认后恰发一帧正确 `{kind:'choice',value}` 进入游戏，新局无旧浮层、旧选中或动态 HUD

#### Scenario: 键盘可达

- **WHEN** 用 Tab 聚焦候选卡、Tab 切换、按 Esc、再 Tab，按 Enter 或 Space 切换选择，再 Tab 到唯一确认按 Enter
- **THEN** 聚焦显示与悬停相同的上方纸签并关联 `aria-describedby`；Esc 或失焦隐藏；Tab 到下一张更新为新将且焦点环清晰；Enter/Space 只切换本机选中或取消，不直接提交；确认按钮可被 Tab 到达，激活后才提交当前聚焦选中的真实 value 进入游戏

#### Scenario: 窄矮窗口选将顶部可达且可滚到其余候选

- **WHEN** 在 1280×785、1024×640、800×600 与 720×480、660×480、640×480 打开选将（如 seed14）
- **THEN** 无大标题、引导段或常驻详情占位；`scrollTop=0` 时顶部轻身份、主公、计时与首张候选完整落在 `.chooser` 可视区，可真实悬停查看、点击选中；Tab 依次聚焦 5 张候选与确认时浏览器自动滚动使每张完整进入视野，Enter/Space 与确认可操作；舞台无文档溢出、按钮不叠压候选

#### Scenario: 多分辨率与边界

- **WHEN** 在 1280×785、1366×768、1920×1080、1600×1000、800×1000、900×700 悬停左右边缘与任意候选
- **THEN** 五张原牌等大等比不裁切不滤镜，纸签在舞台与视口内四周留 ≥8px 边距且无内部裁切或文字出框；靠上缘翻到下方或侧边仍不挡触发卡，靠近左右缘夹取不溢出；卡片矩形与悬停前一致，只有查看环、轻抬与标签变化；`console/pageErrors/bad/failed` 为空

### Requirement: 倒计时呈现与清理

有限档界面 MUST 显示与所选秒数一致的完整倒计时读数与进度指示，读数按单调时钟每秒递减、不因选牌或重渲染重播满格；进度指示总时长 MUST 等于所选毫秒数，可为纸面细线或环形进度，不限旧暗色胶囊或进度条外观。全屏选将、选牌、五谷题注、其它选项与观星面板也须显示时限且不被纸洗或面板覆盖；等待电脑时无时限文案。不限时 MUST 只显示「不限时」、无进度动画、无 ticker，不自动提交。选新局、重开、返回设置、终局、断线 MUST 清除旧 UI ticker 与旧草稿、旧计时节点，旧回调不得污染新局；ticker 只更新显示，不重建候选、不打断焦点或悬停。

#### Scenario: 真实浏览器 60/120 秒读数递减且不在 30 秒误触发

- **WHEN** 从新设置页真实点选 60 秒或 120 秒启动，选将到达后不操作，真实等待约 31.5 秒
- **THEN** 选将顶部轻字、出牌区环形或线形进度与读数按所选显示，进度总时长 `60000ms` 或 `120000ms`；2.4 秒内读数真实递减；31.5 秒后仍停在同一人类操作、tone=act、日志条数与手牌未变、未终局，读数约 29 秒（60 档）或 89 秒（120 档），随后真实操作能正常出牌推进日志；零自动提交帧

#### Scenario: 全屏面板/等待态/文案边界

- **WHEN** 选将、中央选牌、五谷题注或观星面板在人类操作中打开，或等待电脑，或设置不限时长时间挂机，或以 60000/120000/unlimited 调用旧纯文本计时函数
- **THEN** 人类面板显示与询问同一真实「剩余 N 秒」或「不限时」并每秒更新，焦点不被 ticker 重建；等待电脑无时限文案与进度；不限时无 countdownMs、无进度、无 ticker、超过 30 秒不代答；`askText(req,me,60000)` 返回 `countdownMs=60000,countdownLabel='剩余 60 秒'`，120000 同理，0 只有「不限时」；`formatCountdown(30000/60000/120000)` 与既有边界值保持

### Requirement: 五谷丰登公共展示区

牌桌 SHALL 在 `#stage` 内挂载常驻中央组件 `section#centralPick.central-pick[role=region]`；五谷时该根加 `.open.grace-mode`，内部 `#graceZone` / `#graceTitle` / `#graceRow` 保留为 phase42 稳定 hook；无五谷时整组件隐藏，不是 body 级浮层，不影响独立日志栏。收到亮牌后 SHALL 一次显示全部 N 张真实原版明牌，保留可读的实体花色点数小行（原牌自带牌名，无需另叠名签），N 可达 8。呈现 MUST 为《江天向晚》无框中央明牌：轻暖纸洗、一行题注、牌行与唯一确认，不压日志。收到已选事件后 SHALL 原位以独立降权覆盖与真实选者标签标人，不对原图加灰度滤镜；未选等待态保持原色，最后自动选亦标人。Finished 或新局清空全部按钮、草稿与旧状态。

#### Scenario: 人类回合看到全部亮牌

- **WHEN** 真实产品页面人类使用五谷丰登亮出 N 张（如 1v1 N=2、5 人局 N=5），轮到人类应答
- **THEN** `#centralPick.open.grace-mode` 内 `#graceZone` 一次显示全部 N 张真实原版明牌，覆盖基本、锦囊、装备实例；题注含「五谷丰登」、N、选一张获得与真实计时；每张下方显示正确实体花色符号与点数；原图 complete、filter none、等比完整无裁切；未选可操作牌为原生 `button.cp-card.cp-grace-card.is-selectable`，初始无选中且唯一确认 `#btnPickConfirm`「确认获得」禁用；区域在牌桌舞台内，右侧日志栏原亮度可操作

#### Scenario: AI 逐个选中可见，全部选完前不入任何人手牌

- **WHEN** 5 人局中人类先确认选一张，随后电脑3/电脑4/电脑0/电脑1依次选走其余牌
- **THEN** 五谷区始终保持全部 N 张原位显示；每收到一次 `AmazingGracePicked`，对应牌原位加独立降权覆盖并出现该电脑的「电脑N·已选」标签；最后一张剩 1 张自动选也显示选者；全部选完前任何人的手牌 DOM 标题、张数与各座位手牌计数均保持选牌前基线，日志无该五谷的「获得了」，原图节点始终无灰度滤镜

#### Scenario: 终态清场

- **WHEN** `AmazingGraceFinished` 到达
- **THEN** `#centralPick.open` 消失（整组件隐藏，`#graceZone` 不再可见）、内部按钮与本机草稿清空、无残留已选牌或暖纸覆盖；人类手牌区、各对手座位手牌数在各牌真实移动后一次性刷新，所有该五谷的「获得了」日志在该次刷新成批出现，无逐步拖拍

#### Scenario: 布局与日志栏独立

- **WHEN** 在 1280×785、1024×640、800×600 真实 Chromium 打开五谷区并含 8 张合成候选
- **THEN** `#centralPick` 与 `#graceZone` 在牌桌舞台内；矩形 `right <= aside.log.left` 且不与日志内容相交，日志栏可见可滚动、复制导出照旧；5 张在设计稿定尺寸一行可读，800×600 与 8 张自动缩宽或换行仍全部可见可点，唯一确认始终可达，无文档溢出，控制台无新皮肤错误

### Requirement: 五谷丰登原位点选

轮到人类应答 `card-chosen(reason='amazing_grace')` 时 SHALL NOT 弹 `.chooser`，也不得单击即提交。五谷可选亮牌 SHALL 为原生 `button.cp-card.cp-grace-card`（根 `#centralPick`，`#graceZone` 为内部 hook，唯一确认 `#btnPickConfirm`）：点击或 Enter/Space 只选中并显示轻抬朱砂环，启用「确认获得」，再点取消或换选；确认才经 `confirmPick` 提交一次并置乐观降权与防双击。确认前零乐观；已确认「你·已选」独立于活动草稿保活至权威同形接管，Finished/错误/断线/新局清场。Esc 或点暖纸空白只清本机草稿。等待与他人回合不可点但保持原色可读。其它 `choose-card` SHALL 由 `web/water-ink-ui` 中央组件承接；其它 `choice` 仅换肤。

#### Scenario: 人类鼠标单击一次直接应答

- **WHEN** 真实 1v1 人类回合五谷亮 2 张，轮到人类，单击第 2 张再单击第 1 张，最后点唯一「确认获得」
- **THEN** 不存在 `.chooser.open`；题注指向中央明牌选择并含真实倒计时；两张均为可聚焦 `button.cp-card.cp-grace-card.is-selectable`、未 disabled；按新批准基线，单击第 2 张只产生本机选中态、轻抬朱砂环，WS 无 answer、手牌、对手手牌数与日志不变，确认变为可用；单击第 1 张选中环移到第 1 张；点「确认获得」恰发一帧该牌 optionId，随后第 1 张原位乐观降权标「你·已选」按钮禁用，重复点击无第二帧；`promptClosed(answered)` 后权威 `grace-picked` 尚未到达期间该「你·已选」原位标签 MUST 连续可见，权威接管后同形，Finished 前不提前入手或写获得日志。旧的单击即交行为已被本需求取代

#### Scenario: 键盘可达

- **WHEN** 人类回合用 Tab 聚焦可点明牌，按 Enter 或 Space 选中，按 Esc，再重新选中并 Tab 到确认按 Enter；或在选中状态点暖纸空白
- **THEN** 原生 button 激活同一点击路径只改草稿，`:focus-visible` 有可见高亮、焦点保持；Esc 或空白只清高亮并禁用确认，WS 无 answer/cancel 帧；冻结确认后按 Enter 才提交真实 Card；已选 disabled 不进入 Tab 顺序，确认按钮可键盘到达

#### Scenario: 等待态与超时

- **WHEN** 轮到 AI/他人选牌、人类不限时等待、或有限应答超时由服务端 fallback
- **THEN** 非人类回合所有未选牌不可点但仍正常亮度，不提供可用确认；客户端到 0 不发送任何代选，超时后由服务端按既有策略选择并以真实 `AmazingGracePicked` 事件标人，迟到确认因 submitting/promptClosed 无效；五谷不铺 `.chooser`，人类提示指向中央明牌区

#### Scenario: 五谷以外的选牌面板不回归

- **WHEN** 收到其它 reason 的 `choose-card`（过河拆桥、顺手牵羊、寒冰剑、反馈、烈刃、猛进、固政、巧变、不屈）及普通 `choice`
- **THEN** 非五谷 choose-card 不再显示旧 `.chooser.open` 或底部工具条，而由 `#centralPick` 等新中央组件按 `web/water-ink-ui` 显示权威原牌、暗背哨兵与唯一确认；五谷永不进入该 chooser；普通 `choice` 的原即时应答与非选将面板行为保持，仅更换浅色纸墨皮肤

#### Scenario: 重开与旧局清理

- **WHEN** 五谷期间或结束后发生 `AmazingGraceFinished`、`GameStart`、终局重开、返回设置或断线
- **THEN** `grace` 状态与本机选中草稿置空，`#centralPick` 与 `#graceZone` 隐藏且无旧牌按钮、标记或暖纸覆盖，旧局迟到答案与通知被 requestId/epoch 丢弃，新局日志与导出不含旧五谷行，旧点击回调不残留；AI 暗手牌与身份信息不因亮牌区泄露
