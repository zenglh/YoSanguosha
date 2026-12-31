# Design — phase49 水墨淡彩 Web UI 改版

> 状态 2026-12-31：正式实施蓝图，**未实施**。基线为 HEAD `2cf3078`，已实核 `pnpm test` 125 files / 1931 tests、`pnpm test:server` 16 files / 297 tests、`pnpm lint` exit 0。设计定稿 `docs/design/ui-water-ink/`，决策 `docs/decisions/20261231-Web水墨UI设计基线.md`。

## 1. 目标、边界与完成定义

把已批准的三张场景稿（开局、牌桌、点将）与三张交互稿（直接选目标、过河拆桥/顺手牵羊中央选牌、五谷中央明牌）及动态气血四态验证板落成真实产品。视觉目标是淡彩纸墨外壳、原版牌面当主角、动作克制。工程目标是不破坏纯远程架构与既有玩法。

完成必须同时满足：

- 真实产品构建在 1v1 与 5 人身份局中从设置、选将、整局到终局重开/更改设置全流程为新皮肤；无旧暗色面板穿帮（隐藏测试钩子与不可达旧样式除外）。
- 原版图字节与渲染后计算样式保持原样：`filter: none`、无裁切、无圆角、无重压缩；原版图仍是完整卡图，气血只来自独立 DOM 叠加层。
- HUD、选将先选后确认、中央选牌、五谷先选后确认、直接目标自动提交均有纯函数或控制器测试与真实浏览器证据；既有 11 类 prompt 全部可达可答。
- 真实浏览器在 1280×785、1024×640、800×600 及更宽桌面无文档溢出、无关键内容裁切、日志始终独立可读、键盘可达。
- 独立审查签收前不更新主 spec、不归档；owner 人工验收不代勾。

非目标：不改规则、AI、牌表、技能文案、种子、协议版本；不新增依赖；不做移动端/触屏适配承诺、联机、观战、主题切换器、第二套暗色主题、运行时绘图或运行时字体子集化；不重新设计随机数值与节奏 HOLD_MS；不重画上游素材；不把设计中示意数值写进产品状态。

## 2. 已实核现状

### 2.1 生产入口与数据流

`index.html` 只有 `#app > #stage` 与 `/src/web/remote-main.ts`。`remote-main.ts` 导入 `style.css` 并启动 `app.ts`。`startRemoteApp` 用 `WsTransport`、`reduceClient`、`ReplayRunner`、`InteractionController`、`buildViewModel`、`Table`、`GuanxingPanel`、`InfoTooltip` 接线。`app.ts` 负责 ack、选将 identity 帧、恢复、重开、计时 runner、日志复制导出与回复现。规则与合法目标只来自协议 DTO，客户端不能新增规则推断。

权威 DTO 足够，不需要新字段：`PlayerView` 已有 `seat/name/controller/generalId/kingdom/hp/maxHp/alive/dying/faceDown/chained/phase/handCount/equips/judgeZone/buqu/role/isLord/distanceFromViewer`；`ViewerState` 有 `turnSeat/players/hand/viewerAttackRange`；`CardView` 有 `id/objectName/suit/number/type/subcardViews?`。`PlayCandidate` 有 `optionId/card/requiresTargets/minTargets/viewAs?`。`choose-card` prompt 有 `targetSeat/options/handCount/reason/view`。计时 `TimerDisplay` 已有 `mode/countdownMs/countdownLabel/remainingMs/progress/expired`。因此 `src/protocol/**` 与 `src/server/**` 零改动。

### 2.2 现有渲染层

- `src/web/client/view-model.ts`（669 行）：纯派生 `ViewModel = {table, chooser?, reveal?, guanxing?, timer, phase, epoch, fault?, submitting, notice?}`。`TableView` 含 `hand/seats/selfIdentity/confirmEnabled/cancelEnabled/played/subtitle/banner/turnSeat/arrows/effect/skillButtons/weaponMode/weaponCanArm/equipStates/viewAsIntents/grace?/submitting`。`buildSeatIdentity`、`buildSelfIdentity`、`buildReveal`、`buildGraceView`、`buildSkillButtons` 已成熟，继续复用。`buildChooser` 目前把 `choice` 全部映射成 `ChooserModel`，并把非五谷的 `choose-card` 映射成明牌卡加「一张手牌」哨兵项。
- `src/web/client/interaction.ts`（802 行）：`InteractionController` 持 `InteractionState {requestId?, promptKind?, submitting, play, cards, selectedSeats, guanxing?, graceOptimistic?, notice?}`。`choose(value)` 对 `choice` 与 `choose-card` 立即 `sendAnswer`；`clickGrace`/`clickGraceCard` 点一次即发 `{kind:'card',optionId}` 并置 `graceOptimistic`；`clickSeat`+`handleTargets` 后仍需 `confirm()` 或右键。`rightClickCard` 是 phase43 右键确认，必须保留。`cancel/escape` 只按既有 `encodeCancelIntent` 工作，Esc 非 ViewAs 无动作。
- `src/web/ui/table.ts`（1596 行）：`mount(players,humanSeat)` 建 `.table > (.row-top + .band + .banner) + .infobar + .selfbar`，并挂独立 `aside.log#logPanel`。`.selfbar` 含 `.gcard`、`#skillDock`、`.handcol(.handhdr + .hand)`、`.platter(#btnConfirm/#btnCancel)`、`.phase`。`.band` 含左右 `.side`、中心 `.center`、五谷区 `#graceZone`。`buildTile` 的 `.tile` 用 `.art` 背景 `full/<key>.png`，内置 `.hp` 勾玉、`.judge`、`.equips` 小条、`.handnum`、`.ord`、`.frame`、`.facebadge`、`.chainbadge`、`.buqu`、身份按钮 `.idbadge`。`syncSelf` 每帧重建 `.infobar`（`#selfIdentity` + `.info` 中牌外血点、可交互装备 `.slot[data-slot-key]`、判定图）。`syncHand` 按牌 id 复用 `.c` 节点，`CARD_FACE = card/<objectName>.png` 并叠 `.suit-mark`；`syncSkillDock` 重建技能钮并保留焦点；`syncGrace` 复用 `button.grace-card`；`syncCenter` 用 `bigCardSrc` 输出 `playzone` 与 `judgebox`；`syncTimer` 仅刷 banner/chooserTimer；`arrowLayer` SVG 用屏幕坐标。
- `src/web/ui/tooltip.ts`（161 行）：`InfoTooltip` 单实例 `#uiTooltip[role=tooltip]` 挂在 `#stage`，`paint(model)` 按 `TooltipModel` 生成 `.tt-kind/.tt-title/.tt-sub/.tt-heading/.tt-body`。`placeNearPointer` 跟随鼠标，`placeAnchored` 目前优先卡片右侧。`showAnchored` 用舞台坐标夹取。尚无 `aria-describedby` 绑定。
- `src/web/ui/guanxing.ts`（148 行）：`#gxPanel.gx-panel` 独立面板，`render(model,callbacks)` 每次重建，按钮 id `gx-<side>-<cardId>-up|down|to-bottom|to-top`、`btnGxConfirm`、`btnGxCancel`，`updateTimer` 独立刷计时。
- `src/web/style.css`（791 行）：暗色 `--bg:#14100d` 等旧令牌，旧托盘 `platter/*.png`、角色/势力/阶段图标、`frame/*.png`、`hp/*.png`；phase48 末尾 `:root --role-{lord,loyalist,rebel,renegade}-{top,bottom,ink,edge}` 与 `.tile .idbadge.*`、`.infobar .self-identity.role-*`、`.chooser-id-self.role-*`、`.chooser-id-lord` 单源规则。
- `src/web/ui/stage.ts`：`--ui = clamp(0.86, min(100vw/1680, 100vh/945), 1.6)` 写根元素；无 transform。`src/web/app.ts` 处理 `focusSkill` 保存、`onIdentityMark` 本地动作、`timerRunner` 200ms tick、两个键盘快捷键（Esc 退出 ViewAs、Q 首个可用技能）。
- 素材：`scripts/sync-assets.mjs` 只从参照仓库原样复制到不入 git 的 `public/assets/image/`，当前复制 `card`（32 型 93×130 RGBA）、`big-card`（30 型 200×281 RGBA，`Blade`/`Halberd` 缺大图回退 `card/`）、`general`（51 将 200×290 RGB JPEG）与 `full`、`equip`、`delay`、`system/card-back.png`、`frame`、`platter`、`kingdom`、`hp`、`phase`、`role`、`handcard` 等界面固定件。`NOTICE` 声明 CC BY-NC-ND 4.0。不得改其字节或复制入 git。
- 测试结构：现有 125 文件以 Node 纯函数/控制器/服务端为主，DOM 交互与布局靠 `tmp/` Python CDP 探针跑真实 Edge 与真实构建。读真实 CSS 的正式测试只有 `tests/web-client-identity-contrast.test.ts`，强依赖 `src/web/style.css` 中 `:root --role-*` 十六进制值与 `.tile .idbadge.kind-*`/`.self-identity.role-*`/`.chooser-id-self.role-*`/`.chooser-id-lord` 选择器的 `color/background/border-color`。交互/ViewModel 强断言在 `tests/web-client-interaction.test.ts`、`tests/web-client-view-model.test.ts`、`tests/web-client-identity.test.ts`、`tests/web-client-identity-contrast.test.ts`、`tests/phase41-ui-restart-tooltip.test.ts`、`tests/phase42-wugu-web.test.ts`、`tests/phase44-setup-timer.test.ts` 等。`tests/server/vite-boundary.test.ts` 与 ESLint 强制 Web 边界。

### 2.3 设计证据与原型可复用范围

`tmp/` 原型仅是浏览器内自包含演示，不是产品代码：它用固定 1600×1000、静态手写状态、不同类名、内嵌 base64 真图；点选与确认只改演示文案。可复用的是设计 token、字体、背景画稿输出、HUD 几何与状态外观、中央选牌/纸签的 CSS 视觉规则与交互原则。不能直接搬：整段 HTML/CSS、演示状态、示意数值、自包含 28 MiB `proof.html`、`_work/*.html`。产品重写成 DTO 驱动的 DOM/CSS/TS，并适配真实响应式与键盘/ARIA。

## 3. 交付切分决定：一个 phase49，内部三个交接段

采用**单一真实 change** `phase49-water-ink-ui-redesign`，内部 M1、M2、M3。理由：视觉是同一张皮，拆成 phase49/50/51 会产生多份互相覆盖的 spec delta、三次归档与重复回归；同时三块工作都集中改 `table.ts/style.css/view-model.ts`，拆仓并行冲突大。一个 change 内按段实施、审查、提交，每段保持可构建可测试，但不把中间态称为最终交付。

- M1 之后：设置与点将已是淡彩极简；选将确认后进入的仍是旧暗色牌桌。可单独让 owner 看前两屏与键盘。
- M2 之后：牌桌、HUD、选将均新皮；中央选牌与五谷仍是旧深色面板或旧即时行为，其他面板仍是旧暗色。
- M3 之后：统一完成。删除旧暗色死样式与无用素材清单，跑最终全部门禁与独立审查。

不建 phase50/51 空目录。若实施中 owner 明确要求单独交付某段，再按规范先改切分决策档并另立真实 change，不能预留占位。

## 4. 设计系统与运行资产（M1）

### 4.1 令牌

以 v4 牌桌 `:root` 为主，合并 v3 开局稿的近似色，取一套单一来源写入 `src/web/style.css` 顶部。设计稿值如下，最终 CSS 可以微调但必须保留语义并通过对比度测试：

| 语义 | 设计稿值 | 用途 |
|---|---|---|
| `--ink-deep` | `#112635` | 宋体大标题、最强墨字 |
| `--ink` | `#182f41` | 正文主字 |
| `--ink-soft` | `#2e4b5c` | 次字、小注 |
| `--slate` | `#486572` | 辅助字、线 |
| `--faint` | `#72868d` | 极轻说明、仅限大字或非文本 |
| `--paper` | `#fbf5e5` | 卡托、纸签亮面 |
| `--paper-warm` | `#f7efdd` | 纸签暗面、日志底 |
| `--cinnabar` | `#b9472d` | 主按钮、选中环、行动强调 |
| `--cinnabar-deep` | `#9f3a25` | 主按钮下缘、悬停深色 |
| `--cinnabar-bright` | `#cc5a36` | 高光、上缘 |
| `--teal` / `--jade` | `#2f6c72` / `#3d8076` | 冷墨青查看环、次要提示、回复反馈；小字用需压深 |
| `--ochre` | `#96714d` | 暖纸描金/赭色细节，不用于小字正文除非对比达标 |
| `--plum` | `#6f4c88` | 内奸/猜测色系来源，小字用深值 |
| `--line` / `--line-soft` | `rgba(31,58,74,.34)` / `.18` | 墨线、分隔 |
| 开局补充 | `--mist:#f4eddb`、`--apricot:#e8956b`、`--cinnabar-dark:#8d3122` | 纸雾、暮色暖光、深印 |

旧 `--bg/--panel/--panel2/--ink(dark)/--dim/--accent/--warn/--ok/--self` 等暗色语义不得直接换值继续混用。重写规则时改用新语义名；`--ui`、尺寸变量与字体变量继续由 `stage.ts` 驱动。危险/不可用/成功状态在新浅底上必须有足够对比，不能只靠旧暗底数值照搬。

**身份令牌是硬合同。** 保留 `--role-{lord,loyalist,rebel,renegade}-{top,bottom,ink,edge}` 四件套与现有三个表面选择器（`.tile .idbadge.kind-lord`/`.kind-revealed.role-*`、`.self-identity.role-*`、`.chooser-id-self.role-*`、`.chooser-id-lord`）。值按新水墨调性重调，例如主公走朱砂实印、反贼走深青印、其他角色走各自可辨的矿物色。每个值必须仍是测试可解析的十六进制；测试继续读真实 CSS 重新计算 0%..100% 每点对比度，小字 ≥4.5:1。若新表面需要额外渐变层，保证测试解析到的 stop 即真实主要底色，不靠透明叠层虚增比值。隐藏未知、可标、悬停、猜测忠臣/反贼/内奸及新增 HUD 数字/暗标签或浅底纸签文字一并纳入对比测试。H48-01 的结论是达标，不是保留旧暗色像素。`tests/web-client-identity-contrast.test.ts` 只可随新真实 CSS 结构调整，不能删测试或降阈值。

### 4.2 排版与字体

- 宋体标题/角色大字/印章/按钮：`"Noto Serif SC", "Source Han Serif SC", "Songti SC", "SimSun", serif`，重字重 600/800/900。
- 正文/界面标签/日志：`"Noto Sans SC", "Source Han Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif`，400/500/600/700。
- 数字：`Georgia, "Times New Roman", "Noto Serif SC", serif`。Georgia 是系统字体，不随项目分发，也不打包进 `src/web/art`。
- `body` 默认改墨色正文、纸底、抗锯齿可加 `-webkit-font-smoothing: antialiased`（仅观感）。
- 设计稿本机装有 `NotoSansSC-VF.ttf` 17.7 MB、`NotoSerifSC-VF.ttf` 25.1 MB。生产不能依赖访客已装。M1 将两族按实际用字做成自托管可变权重子集 WOFF2，放 `src/web/art/fonts/`，附 SIL OFL 1.1 许可证原文与来源版本；CSS `@font-face { font-family: ...; src: url(...woff2) format("woff2"); font-display: swap; font-weight: <range>; }`。子集字符集来自 `src/data/*.json` 全部名称/描述、界面常量、角色/阶段/结算日志可能出现的固定中文、标点符号与花色符号；提供字形覆盖测试，新增文案缺字时测试提示重建子集。字体是资源不是 npm 依赖，不改 `package.json`。加载失败或候选字体缺字逐字回落系统字体，布局按回退字体验收不溢出。

### 4.3 原创背景与源脚本

画笔脚本在 `tmp/ui-redesign-ink-20261231/proof/_src/`：`artlib.py`（绘画基类、纹理、输出）、`paint_setup.py`（最终 `stage-figure3.png` 1600×1000，另出 JPG quality 92 约 279 KB）、`paint_table_bg.py`（最终 `table-bg.png` 1600×1000 约 1.59 MB，JPG 约 243 KB）、`boat_scene.py`、`reeds_scene.py`、`figure_scene.py`。依赖 Python 科学栈（numpy、scipy、cv2、PIL），只用于离线生成，不进构建或运行时。

M1 把这些脚本原样留档到 `src/web/art/painters/` 并加 `README.md` 说明归属本项目原创、许可随项目、如何离线重绘、依赖版本范围、输出不是上游素材。运行时只提交优化后的最终成图：建议 `src/web/art/setup-jiangtian.webp`（或 JPEG，按实测体积与清晰度选）与 `src/web/art/table-wash.webp`，合计目标 ≤ 600 KB；不提交 PNG 中间稿、`out/`、`_work/`、`__pycache__`、`halberd_new.txt` 之类草稿。转换只针对本项目原创画稿；生成的图在任何情况下都不含裁剪/重编码原版牌图，原版牌仍运行时从 `public/assets` 读取。若字体/画笔归属写进 `NOTICE`，须区分上游素材 CC BY-NC-ND 与项目原创绘制。CSS 通过相对 URL 引入，Vite 输出带哈希 asset；`vite-client-boundary.ts` 只查 JS moduleIds，不受静态资源影响。`docs/design/ui-water-ink/*.png` 不进构建、不作为 CSS 背景。

### 4.4 开局设置重皮肤

接入点 `Table.showSetup(preset,onStart,options)` 与 app `presentSetup/handleStartupFailure/failStartupToSetup`。

- 保留 `section#setupPanel`、`form#setupForm`、`#setupTitle`、`#setupModeGroup`、`#setupTimerGroup`、`#setupTimerNote`、`#btnStartGame`、`#setupError[role=alert]` 与所有 `input[name=mode|timer]` 原生 radio、id `setup-mode-*`、`setup-timer-*`。保留提交时禁用按钮、文案「正在连接…」、`aria-busy`、失败重建可重试、旧 `#launch` 清除与回退逻辑（app/transport 不改语义）。
- 新 DOM 视觉：整屏 `.setup-screen` 背景为原创 `setup-jiangtian` 插画，文字与表单占左下，右侧留江天/孤舟；品牌细字「一卷山河 · 单机身份对战」、主标题「三国杀」（三/国深靛、杀朱橙，Noto Serif SC 900）、副题「大江东去 浪花淘尽英雄」「卷壹 · 向晚」。装饰文案属于展示层中文常量，集中放在客户端展示模块或 `setup.ts` 展示映射，不进协议/数据表。
- 两组纸签单选：模式「1v1 人机」「5 人身份局」带短副句，时限「30 秒」「60 秒」「120 秒」「不限时」。保留 `MODE_CHOICES/TIMER_CHOICES` 的值与语义；展示副句可从独立短文案映射或现有常量整理，但要有纯测试锁定值顺序与默认 `1v1 + 30`。原生 radio 可保留视觉隐藏但必须键盘可操作、`:focus-visible` 可见、selected 用朱砂印/深靛纸签与文字双重表达。唯一主按钮 `#btnStartGame` 为朱砂长纸签，禁用态降对比但文字仍可读。长说明 `SETUP_NOTE` 不再作为大段可见正文，保留在 `#setupTimerNote`，可用视觉隐藏或小字 tooltip 供读屏；`setup-error` 在浅底上高对比可见。
- **设置页日志栏**：批准稿为整屏插画无右栏。`presentSetup` 或 `Table.showSetup` 在 `#app` 加 `setup-active` 状态类，CSS 把 grid 收为单列并隐藏 `aside.log`（不删除节点，不用 `visibility` 保留占位）。点击开始进入连接后或返回选将时移除类，日志栏恢复非零宽度。此点直接修改旧 `ui/table-feedback` 开局设置需求。旧 URL 直启不经设置页则始终显示日志栏。
- 响应式：1600×1000 按稿；1920×1080 等比留白；1280×785、1024×640、800×600 背景 `cover` 可裁切原创画稿，文字表单不裁切、不重叠、不溢出，按钮可点。保留原有 tab 顺序：初始焦点选中模式 radio，方向键切组，Tab 到时限，Tab 到提交。

### 4.5 极简点将

数据流：`buildViewModel` 对 `choice && skill==='general-selection'` 产出选将模型。保留 `ChooserModel.title/options/timer/identity` 字段供身份测试，新增展示判别与选中字段，例如 `presentation:'general-lineup'`、每项 `selected:boolean`/`hoverKey`；或拆独立 `GeneralLineupModel` 并仍让 `vm.chooser.identity` 可读。推荐扩展 `ChooserModel` 最小字段，避免重写 `tests/web-client-identity.test.ts` 的断言路径。

- 容器沿用 `.chooser.open` 作为 `#stage` 内层，但仅对 `general-lineup` 使用透明/极轻纸雾，不铺深色遮罩。`#chooserIdentity` 固定在顶部右侧一行轻字（`#chooserSelfIdentity` + `#chooserLordIdentity`），`#chooserTimer` 紧随其后显示「选将 · 剩余 N 秒」或「不限时」。`#chooserTitle` 可作为视觉隐藏的可访问标题（文案仍「选择你的武将」），不在画面显示大标题。`.chooser-body` 垂直布局：顶部轻信息行、中间牌行、底部按钮。
- 五张候选均为原生 `<button type="button" class="opt general-card">`，内部仅 `<img src=general/<key>.jpg>`（对象名来自 `view.options[].value` 经现有静态目录映射，已有 `image` 字段可直接用）。不加名字栏、外框、技能摘要、身份大框、题跋。等大，设计基准显示宽约 228×331；产品用 `--ui` 或 `clamp` 缩放，小屏等比缩小不裁切。原图 `object-fit: contain` 或纯等比 width；`border-radius:0;filter:none;opacity:1`。按钮本身默认无外观；选中环只画在按钮外 box-shadow/outline，不盖原图。
- 选中态：暖朱砂细环 + 轻微抬起 + 下方朱砂点与「已选」。查看态（悬停或键盘聚焦未选卡）：冷墨青细环 + 轻抬 + 下方「查看中」。未悬停未选静止无描边。选中与查看同时发生时选中样式优先，标签仍显示「已选」。不以颜色单独区分，环色、抬起方向/幅度与文字均不同。
- **先选后确认**：点未选卡只改本机草稿并选中，不发送答案；点另一张换选中；再点已选卡清除选择并禁用确认。底部唯一 `#btnConfirm` 或新稳定 id `#btnPickGeneralConfirm` 文本「确认选择」，仅本机草稿非空且未 `submitting` 时可用。点击确认才调用控制器提交 `{kind:'choice', value:<optionId/objectName>}`。服务端超时 fallback、`promptClosed`、`INVALID_ANSWER` 解锁或关闭与旧流程一致。提交中全部按钮禁用/不可重复提交。重开短闩 `pointerLatch` 仍作用在原生 click（detail>0 吞，键盘 detail 0 放行），新局清空。
- **纯 controller 草稿**：`InteractionState` 增本机选将/选牌草稿字段（可由统一 `pick` 或分字段承载），仅在当前 `requestId` 下有效。`choose(value)` 对 `general-selection` 改为 toggle 并记录 selected，新增/扩展 `confirm()` 分支在草稿有效时发 `encodeChoice`。其他 `choice`（拼点二选等）仍即时提交，不被牵连。`canConfirmDraft` 将覆盖 general-selection/新的 choose-card。测试需覆盖坏值、重复点、取消、提交锁、换 prompt 清空、超时关闭、旧答案迟到不改新局。
- **悬停纸签**：继续 `generalCandidateTooltip(objectName)`，内容 100% 来自 `generals.json/skills.json`，含姓名、势力、体力上限、全部一般技能与主公技原文，不截断不改写。`InfoTooltip` 纸面暖象牙到浅赭、细墨边、轻水色晕、一个指向卡片的三角；同一时刻只有一个 `#uiTooltip`，`role=tooltip`。新增定位纯函数如 `placeAboveAnchor(anchor,size,viewport)`：默认浮在悬停卡正上方居中，与牌顶留约 20px 间隙；上方放不下翻到下方/侧边，再在舞台内夹取；宽 `< ~?` 时可设最大宽 min(434, 舞台宽-边距) 自动换行。键盘聚焦与鼠标悬停共用同一模型与位置；在卡内移动指针位置不抖；切卡立即换内容；移出/失焦/Esc 隐藏。悬停不改选中态。用 `aria-describedby` 把当前悬停或聚焦的候选按钮指向 `uiTooltip`（显示时设置，隐藏时清理），tooltip 不拦截点击。旧 `placeAnchored` 若仅测例使用可保留给其它面板，选将改走新函数；对应旧测更新。
- 顶部身份沿用 role 令牌与对比测试，字号角色字仍 ≥16px，清晰可读；公开主公名来自权威 `ChooserIdentityModel`。不显示动态血量 HUD（选将尚无权威体力状态，原牌保持静态印刷；顶部动态 HUD 到 `game-started` 后才出现）。

## 5. 牌局主体（M2）

### 5.1 原版整卡组件

所有 `generalId` 非空的位置用真实 `<img>` 原卡，而不是 CSS 背景。建议新呈现模块 `src/web/ui/general-card.ts` 或 table.ts 内部纯构建 `buildGeneralCard(player)`：外层 `.general-mount`/`.general-frame`（可复用 `.art` 语义但重写规则），内含 `img.real-general` 与 `div.hp-hud`（HUD 见 5.2）。对手 `.tile`、自己 `.selfCard`、终局/选将已有各自原图不动构建。自身原图路径沿用 `GENERAL_CARD = /assets/image/general/<id>.jpg`。原图必需 `display:block; width:100%; height:100%; object-fit:contain/fill` 等比，`border-radius:0; filter:none; opacity:1; clip-path:none; mask:none; mix-blend-mode:normal`。纸托、边、投影、抬起、选中/受击叠层只落外层或兄弟覆盖层。`draggable=false`、`alt=""` 或由外层 aria 提供名称避免重复。未选将占位 `generalId:null` 显示空白纸托，不编造武将。卡被翻面 `faceDown` 时用项目原创纸背覆盖图案盖住画面并在外层标「背面」，HUD 仍保持公开体力可见；横置 `.chained` 用自己 CSS 印章/边框标识，不复用旧 frame/full 图像。

### 5.2 动态气血 HUD

**纯模型。** 新 `src/web/client/hp-hud.ts`（无 DOM/无计时）导出类似 `describeHp(player: Pick<PlayerView,'hp'|'maxHp'|'alive'|'dying'|'buqu'>): HpMeterModel`。字段：`slots: readonly ('on'|'off')[]` 长度 N=`max(0, Math.trunc(maxHp))`；`lit = clamp(hp, 0, N)`（`hp` 非有限或小数时按安全规则归一）；`state: 'normal'|'danger'|'dying'|'buqu'|'dead'`；`text: string` 真实数字显示；`ariaValueNow`、`ariaValueMax`、`ariaValueText`、`stateClass`。优先级：

| 条件（按顺序） | state | 槽位/数字 | ARIA 文字 |
|---|---|---|---|
| `alive===false` | `dead` | N 槽，按 `clamp(hp,0,N)`；通常全暗；显示真实有符号 hp/N | 「已阵亡，体力 {hp}，上限 {N}」 |
| `alive && dying===true`（含 hp 0 或负） | `dying` | 全暗，lit=0；数字显示真实 `hp/N`，负值保留负号如 `-1/3` | 「当前体力 {hp}，上限 {N}，濒死」 |
| `alive && !dying && buqu.length>0 && hp<=0` | `buqu` | 全暗，lit=0；数字 `hp/N` 或 `0/N`；暗环中性墨灰，不加普通濒死暖红警示 | 「当前体力 {hp}，上限 {N}，不屈中，不屈牌 {n} 张」 |
| `alive && !dying && hp<=0`（后备） | `dying` | 全暗 | 同濒死 |
| `alive && hp===hmax && hp===1 && maxHp>=3` 不适用；`hp===1 && maxHp>=3` | `danger` | 第一槽亮且转暖珊瑚红微光；其余空；数字深朱红 `1/N` | 「当前体力 1，上限 {N}，体力告急」 |
| 其余存活 | `normal`（若 hp>0 且带 buqu 可另加 `hasBuqu` 修饰但不改变亮暗） | 前 lit 亮、其余暗；数字 `hp/N` | 「当前体力 {hp}，上限 {N}」；hp>N 时注明上限截断 |

- `is-danger` 仅当 `alive && !dying && hp===1 && maxHp>=3`；`is-dying` 仅当 `dying`（或存活 hp≤0 后备）；`is-buqu` 用于活且不屈中且非 dying，不套濒死红光。`hp<=0` 永不生成负槽数或亮格。阵亡不套 `is-danger`。满血 3/3、2/2 等全亮。
- maxHp 变化：以每帧权威 `PlayerView.maxHp` 为准重建槽数。主公实际上限可为 5；若愚等技能改变上限，下一步投影到达即重建，例如 4→5 增加一个槽并按当前 hp 点亮。hp 超过新上限时 lit 夹到 N。属性/装备不改变 HUD 逻辑，全部读投影。
- 数值与形状双编码：亮槽为朱砂金琥珀实心珠带高光，暗槽为墨灰空心环微凹纸底；危血亮珠转暖珊瑚红且局部微光，纸签边线略暖，数字深朱；暗环/亮珠轮廓黑白打印也可分。过渡 120–180 ms 仅颜色/亮度，`prefers-reduced-motion: reduce` 去除过渡。不闪烁不常驻动画。颜色对比按 WCAG 核算目标数字文字 ≥4.5、非文本暗环对纸底 ≥3；设计 rationale 的旧估算只针对旧配色，新配色重新实算并纳入测试。

**DOM。** `general-frame` 相对定位且 `font-size: var(--card-scale)`（基准 1px 时原卡 200×290）。`img.real-general` 是平面完整图。`div.hp-hud` 是兄弟节点：`position:absolute; z-index:4; left:15.3%; top:1.379%（即原卡坐标 30.6em/4em 相对卡尺寸）；height:24em`，`font-size: max(1em, .86em)` 或独立 `--hud-scale = max(cardScale, .86)`。注意定位锚点必须跟随**原卡缩放**而不是 HUD 自身放大后的 em，否则小卡时纸签左缘相对原印刷右移露底。建议外层以卡宽百分比/容器查询单位定位 HUD 的 left/top，内部槽径 13.6em、槽距 1.7em、数字 11.4em 等以 HUD 自身 `font-size` 缩放；自然 200×290 时与 v3 几何一致。纸签底不透明暖象牙到浅赭渐变、细墨边、内高光、略不对称圆角、柔和投影；只覆盖原卡顶部印刷区，槽数 3 宽约 80em、4 约96em、5约112em，右端不越卡。原印刷五样本约 x35.5–82、y8–23（原卡像素）。HUD 背景实时宽度需保证 N=3/4/5 整排完全覆盖并含柔光。纸签 opaque 到柔光不会透底；不得在 HUD 下留原珠重影。`role="meter" aria-label="<角色名> 体力" aria-valuemin="0" aria-valuemax="<N>" aria-valuenow="<clamp>" aria-valuetext="<中文>"`；内部槽、分隔、数字 `aria-hidden="true"` 避免重复朗读。数字文本为 `${hpText}/${maxHp}`，负数带 `-`。仅有视觉节点，不需要键盘操作；全局不设 `aria-live` 暴刷，可在用户聚焦角色卡片时读 meter 值。
- 渲染：`Table.buildTile` 建一次 img + hud；`syncTileStates` 只在 `generalId` 变时更新 img.src，按 HUD 模型签名的变化更新槽类/数字/aria，不重播原图。自己 `syncSelf` 同样调用。`renderPips` 与牌外 `.hp` 从主牌桌移除，不留隐藏的重复 DOM。`hit`/`float` 锚点改到 general-frame 外层；动画不碰 img 属性。旧 `full/<key>.png` 背景不再使用。
- **全将池审计**：M2 第一个任务用本地 51 张 `general/*.jpg` 做离线放大/圆检测或截图测量，核对每张顶部实际印刷圆珠/装饰位置，保存 `tmp/phase49-ui/.../general-pip-audit.{json,md}`。五样本测量只作为起点。若存在例外，优先调整整排覆盖几何；无法统一时用按 `objectName` 的纯布局覆盖表并单测，仍不修改原图。

### 5.3 牌桌布局与身份

- 根 `.app` 保持 `#stage + aside.log`，游戏态日志宽可收窄为约 19–21% 视口（设计 1600 宽时 302px），上下限按三视口调。`#stage` 新纸面水色背景来自 `table-wash` 资产，上面可叠轻径向纸雾渐变。`.table` 仍是 flex 列。旧的固定暗色背景、托盘、钩玉样式改写。
- **对手坐席**：`orderFrom(players,humanSeat)` 顺序保留。5 人局与 1v1 的全部对手排顶部一行（5 人四名、1v1 一名），如设计稿；不再把第五人单独放左侧中部。6–8 人扩展为顶部单行最多 7 名，按可用宽等比缩小或设定档位；若实现证明窄屏不可读，可对 6–8 保留分区/换行策略，但必须在 ≥1280×785 确保不重叠且可操作，800×600 记录实际边界。建议把座位分配抽成纯函数 `layoutSeatColumns(opponentCount, metrics)` 以便 Node 测 1/4/5/6/7 对手各档，不再依赖仅旧值。每个 `.tile` 内含 general-frame + HP HUD；身份徽章 `.idbadge` 放在卡外右注栏/名字行附近，不压原画核心。右注栏在宽屏是对手牌右侧窄列（名字、身份、手牌背+张数、装备明牌、序号/距离 title），紧凑档可移到牌下。不得让徽章遮挡原图或 HUD。
- **自己**：左下原版整卡 + HP HUD；`#selfIdentity.self-identity.role-*` 仍在 `.infobar` 内角色字号 ≥16px，CSS 把 `.infobar` 放在自卡上方左侧，作为「你的身份」小字 + 角色印。旧 `.infobar .info` 的牌外 `.hp` 移除；装备槽、判定仍以可交互 DOM 放在自卡周围/下方（可保留在 `.infobar` 内用定位，或另建容器但稳定 class/data 属性不变）。`.selfbar.acting` 表示自己回合，用外沿暖光/抬起而非暗金。技能 Dock 放自卡右侧，多个技能可排成纵列或换行；保留 `#skillDock`、`button.skillbtn.r4skill[data-skill][data-skill-action]`、`aria-disabled`、`aria-pressed`、`.pressed`、`.is-disabled`、焦点保持与 Q 快捷键。旧托盘 `.platter` 的位图背景去掉，`#btnConfirm`/`#btnCancel` 改 CSS 纸签/朱砂按钮；玩家回合的结束动作显示清楚（如「结束出牌」语境标签）并继续走既有 `onCancel → controller.cancel()` 映射。其他询问按 `confirmEnabled/cancelEnabled` 与标题文案展示，不改变答案语义。`phaseIcon` 旧 PNG 可退出，阶段信息在中央标题/提示中已可见。
- **手牌**：`syncHand` 继续复用按 card.id 的节点、用 `bigCardSrc` 优先真实大卡面、`NO_BIG_CARD` 回退 `card/`。新增导出共享 helper 或新 `src/web/ui/card-art.ts`，出牌区、手牌、装备、判定共用同一原图解析。保留 `.c[data-card]`、`.selected/.selectable/.blocked`、`.suit-mark`（花色符号、颜色、点数、aria-hidden）。实体花色点数必须仍可见，可放在牌下方一行如「♥ 红桃 Q」；`cardFaceMark` 数据不改。选中用牌外朱砂环 + 抬起，合法未选用冷墨青描边/轻抬，不可用压暗纸托（不对原图灰度滤镜）。焦点环可见、Enter/Space 走 onCard、右键 onCardConfirm。牌多时允许纸托重叠/横向滚动/紧凑，不裁切原牌图本身，不丢花色点数。
- **装备与判定**：对手装备改显示原版牌面小图（`bigCardSrc`/回退），排在其右注栏或牌下；自己装备槽仍 `.slot[data-slot][data-slot-key]`，原图用 `big-card` 较小尺寸，保留 phase43 三态 `.equip-eligible/.equip-selected/.equip-blocked`、`aria-pressed`、Spear `data-weapon=Spear`、`.weapon-action/.weapon-armed`、Enter/Space/焦点保持。判定区显示在原卡上方或肩部纸签，不侵入原卡；实体用原版大牌面小图，虚拟延时锦囊用既有 `subcardViews[0]` 回退；保留 `.judge-tapped[data-orientation="tapped-90"]` 横置语义、`data-info` judgmentTooltip。原版图内不叠判定图标。
- **手牌背、牌堆、弃牌**：对手手牌用真实 `system/card-back.png` 小图 + 数量（`handnum img` 不再用势力色角标）；牌堆/弃牌堆继续真实牌背，可保留 `bigCard` 顶牌在弃牌堆的装饰，但不新造牌堆数量 DTO；稿中「牌堆 68 弃牌 9」是示意，实际只显示可得信息。原 `handcard/<kingdom>.png`、`kingdom/*.png`、`role/*.png` 等装饰素材若退役，随 M3 从 `sync-assets.mjs` 清单移除。

### 5.4 日志、计时、节拍、反馈与三视口

- 日志旁栏 `aside.log#logPanel` 独立纸面底（暖纸渐变、左边细墨线），标题可改「对局记录」并配 CSS 朱砂小印，但 `#logBox`、`#btnPace`、`#btnCopyLog`、`#btnExportLog` 与复制/导出/节奏逻辑不变。`.logrow.kind-*` 重新配色：正文墨色、回合/系统/结果强调朱砂或深靛、可辨但克制；允许长文换行不裁切，滚动到最新保留。日志永不被中央暖纸洗覆盖或虚化。稿中「第贰轮」「你的出牌阶段」等摘要排版属示意，生产只渲染真实日志条目。
- 计时：有限档继续显示真实「剩余 N 秒」读数、总时长与进度，数据来自 `TimerDisplay`；视觉改为自卡右侧/操作区的朱砂线圆环数字（如「28 秒」）或纸面细线进度，不再使用旧深色胶囊。`BannerView` 可增纯 `countdownProgress`（`progress` 已有）供 ring conic-gradient 或细线宽度更新；`Table.syncTimer` 同时更新 banner/chooserTimer/中央选牌题注与 ring，不重建按钮不打断焦点。`unlimited` 只显示「不限时」，无 ticker、无进度动画、不自动代答。到 0 只显示，结清仍由服务端 `promptClosed`。旧全屏面板计时可见要求保留。
- 中央标题：idle 回合沿用 `TableView.subtitle`（来自 playback）用大号深靛 Noto Serif SC 呈现「出牌阶段」等，下可有一行轻指令副字。等待 AI/响应/危险提示的 `.banner` 仍显示服务端/模型文案，新皮肤为居中极轻一行或纸签警示，不抢主体；Esc 仍只退 ViewAs，Q 仍触发首个可用技能。
- 出牌区 `playzone` 继续 `bigCardSrc` 原版大牌，纸面投影；判定框 `judgebox` 原牌+墨色结论；牌桌箭头 SVG 改墨青/朱砂并保持描线动画；`.float` 伤害朱红/回复墨绿在浅底带纸色 halo 可读；`.hit` 受击闪红只叠外层不滤镜原图；`.aimed/.selectable/.targeted` 以暖纸外衬 + 细朱砂边/冷墨边区分，不遮身份徽章与 HUD。`HOLD_MS` 与 `pace.ts` 数值不动，动效时长只改 CSS；`prefers-reduced-motion` 关闭位移/脉冲保留状态变化。
- 响应式验收：1600×1000 对照设计稿；另至少 1920×1080、1366×768、1280×785、1024×640、800×600。定义 `--card-scale`、`--seat-card-w`、紧凑断点（宽或高不足时缩卡、缩间距、缩手牌、降字号下限）。HUD 以最小 0.86 槽位缩放保持数字可读，定位锚点仍跟卡缩放。800×600 五人与 1v1 必须无文档滚动溢出、无元素出舞台、无关键钮/手牌被遮。6–8 人窄屏是最需要实测的剩余风险；不能以隐藏日志或禁用按钮换取不重叠。

## 6. 交互收敛（M3）

### 6.1 本机选择草稿总则

新增草稿只存在 `InteractionController` 的内存 `InteractionState` 与纯 ViewModel；不进 `store.game`，不进协议，不跨页面持久化。只对当前 `requestId` 有效；`syncPrompt` 换询问、`promptClosed`、断开、重开、终局、`local/leave` 清空。`submitting` 期间禁止改选/重复确认。`INVALID_ANSWER` 只解除锁并保留/恢复草稿与服务端计时；`INVALID_QUERY` 只影响目标查询。服务端超时 fallback 仍由服务端在到时时定答案，客户端未确认的草稿不发送，迟到事件因 requestId 不匹配被忽略。所有答案最终仍走 `answers.ts` 的 `encodeChoice/encodeChooseCard/encodeUse/encodeRespondCard/encodeCards/encodeSeats` 等现有守卫。

### 6.2 中央选牌 `choose-card`（五谷除外）

**适用范围。** 引擎 `askForCardChosen` 的全部 reason 由同一 `choose-card` DTO 到达：`dismantlement`（过河拆桥）、`snatch`（顺手牵羊）、`IceSword`（寒冰剑）、`fankui`（反馈）、`lieren`（烈刃）、`mengjin`（猛进）、`guzheng`（固政）、`qiaobian`（巧变）、`buqu`（不屈）。`amazing_grace` 由五谷状态单独驱动但复用呈现子组件。不要为两个锦囊复制两套外观或按 reason 写死数量。

**纯模型。** 新 `src/web/client/pick.ts` 或 view-model 小节导出 `CentralPickModel`：`reason`、`title`（中文牌名/技能名，由 `cardName`/`skillLabel` 等静态标签函数取）、`targetSeat?`、`targetName?`、`captionParts`、`confirmLabel`、`cards: PickCardModel[]`、`selectedKey?`、`confirmEnabled`、`canClear`、`timer`、`phase:'choosing'|'waiting'|'submitting'`。`PickCardModel { key: string; kind:'visible'|'hidden-back'|'grace'; image: string; name?: string; ariaLabel: string; selected: boolean; selectable: boolean; takenBy? }`。`TableView` 或 `ViewModel` 新增 `pick?`；`buildChooser` 不再为任何 `choose-card` 产 `ChooserModel`。

- 可见候选 `prompt.options`：`optionId` 作 key；图像用 `cardArt(option.card.objectName)` 原版大牌面；保留 CardView 供 tooltip（装备/判定悬停）；ARIA 中文牌名+花色点数或暗牌说明。顺序沿用服务端 options（装备区、判定区等）或为视觉把暗牌背排在前，只影响呈现不改答案映射。
- 暗手牌：`prompt.handCount` 为 N 时渲染 N 个同图真实 `system/card-back.png` 按钮，每个都是独立可聚焦选项，但**它们全部映射同一个协议哨兵 `HIDDEN_HAND_OPTION`（`hidden-hand`）**。DTO 不提供单张暗手牌 optionId，引擎收到 hidden-hand 后由权威 `room.rng` 从目标手牌随机取牌。生产不声称选中第 k 张背就弃/拿第 k 张实体牌；aria 写「暗手牌第 k 张，共 N 张；确认后由规则随机确定其中一张」，标题/说明可轻提示「暗手牌」，绝不预看牌面、不预测结果。选中哪个背仅是本地视觉焦点。推荐初始 `selectedKey=undefined`，确认禁用；稿中默认选中八卦阵/第三张背只是展示选中态。
- 可见候选只来自服务端 `visible`；绝不把 `handCount` 映射为真实牌图。`guzheng/qiaobian/buqu` 等 `handCount=0` 时只有明牌；`options` 为空且无手牌时模型不产可确认项并保持诚实错误/空态，不发非法答案。
- 动作文案映射（仅展示，不参与规则）：`dismantlement` 标题「过河拆桥」、确认「确认弃置」；`snatch`「顺手牵羊」「确认获得」；`IceSword`「寒冰剑」「确认弃置」；`mengjin`「猛进」「确认弃置」；`buqu`「不屈」「确认弃置」；`fankui`「反馈」「确认获得」；`lieren`「烈刃」「确认获得」；`guzheng`「固政」「确认返还」；`qiaobian`「巧变」「确认移走」。标题优先静态中文标签，未知 reason 用 `prompt.view.banner.text` 或「选一张牌」，确认回退通用「确认」，不显示英文 key。若实施核对发现某技能文案动词与真实效果不符，只改展示映射并加表驱动测试，不改规则。题注格式如「过河拆桥 · 选<目标名>一张牌 · 剩余 28 秒」；固政/巧变等目标语义不同用各自贴切短句；有限时限显示读数，不限时显示「不限时」，无询问时隐藏。
- 交互：点一张可选的牌只调 Controller 本机 pick 方法并 `refreshUi`；选中轻抬（约 9 基准 px）、暖纸间隙外一圈朱砂细环、柔和投影稍深；原牌不调色不叠徽章。点另一张单选切换；再点已选可保持或取消，统一规则须测试，推荐再点取消并禁确认。点暖纸洗空白处或按 Esc 只清本机高亮，不发送 cancel/pass；这些 `choose-card` 的 `view.cancelAllowed=false`，不存在合法取消整条询问的协议答案。唯一确认按钮 `#btnPickConfirm`（或等价稳定 id）文案按上表，只有草稿有效且非提交中可用；点击调用扩展后的 `confirm()`，由 `encodeChooseCard` 生成 `{kind:'card',optionId}` 或 `{kind:'hidden-hand'}`，立刻上锁防双击。`INVALID_ANSWER` 解锁并给高对比 `#clientNotice[role=alert]` 重试提示；`promptClosed` 关闭整个组件。
- 键盘/ARIA：所有候选是原生 `<button type=button>`，Tab 可依次聚焦，Enter/Space 原生激活选中；方向键可选做 roving 但非必需；确认是独立原生按钮；Esc 清高亮；`:focus-visible` 清晰冷墨青描边；选中同时有抬起、环、`aria-pressed=true` 或 radio 语义与视觉标识，不只颜色。暗牌和明牌按钮的可访问名区分，明牌可带牌名与花色点数。区域 `role=region`/`aria-label` 描述当前选牌；题注可 `aria-live=polite` 仅在询问变换时更新，避免倒计时刷屏。
- 覆盖呈现：组件挂在 `#stage` 内（不进入 `aside.log`），选牌时给舞台加 `.central-active` 状态，渲染半透明暖纸色径向洗与轻淡化覆盖**左侧牌桌**；建议生产不用 `backdrop-filter` 模糊。右侧日志栏兄弟不受覆盖、保持清晰可读。中央无边框无底板，只有一行题注、牌行、确认。正文手牌/技能/结束按钮在选牌期间不可交互且被洗层淡化/隐藏，退出即移除覆盖并恢复。组件只在存在该询问时挂载/显示，普通出牌无额外覆盖与模糊。
- 响应式：单张基准显示宽约 140（明装备/牌背同高约196），可随可用宽缩放；一行放不下按行换行且保持所有牌完整可见，参考上游 `CardContainer::fillCards` 一行超出改两行、上行多一张并居中，不裁切不叠掉牌面。若数量极多导致超过安全高度，优先继续缩至最小可读宽再在中央牌行区域纵向滚动，确认按钮始终可见或可及；测试 4/5 张原稿实例与至少 8、12、16 张合成候选项。窄屏 800×600 下牌行和确认不出舞台、不与日志相交。

### 6.3 五谷丰登中央明牌

保留 `src/web/client/grace.ts` 的权威状态 `GraceState`、`nextGraceState`、`buildGraceView`、`graceChoiceOptionForCard` 与 phase42/46 的批量呈现：`cards-revealed(reason='amazing_grace')` 一次亮全部；`grace-picked` 只标选者不移动真实手牌；`grace-finished` 一次清场，`ReplayRunner` 批次内不逐张改手牌，所有「获得了」成批出现。服务端 `HOLD_MS` 与日志不变。

- 呈现复用中央选牌子组件：`#graceZone` 仍常驻 `.band`、role=region、无五谷隐藏；open 时改为无框中央纸洗布局，不再有深色底、边框、阴影面板。标题 `#graceTitle` 文案改为类似「五谷丰登 · 五张明牌，选一张获得 · 剩余 28 秒」（N 来自真实亮牌数；无人类询问时省略选/计时部分）。每张显示原版大牌面，不叠独立中文牌名标签，原牌本身印有牌名；下方保留真实实体花色符号与点数小行（通用牌图不印实体信息，技能判断必需）。基本/锦囊/装备统一尺寸原图，不裁切不调色。
- 明牌候选全部来自权威亮牌 `grace.cards` 且属于当前 `amazing_grace` prompt options 才可操作。人类轮到时：初始无选中、确认禁用；点未选明牌只记草稿并轻抬朱砂环；点另一张切换；同张可取消；唯一「确认获得」可用后点击才走 `clickGrace(optionId)`，立即发 `{kind:'card',optionId}` 并置 `graceOptimistic`，`submitting` 阻止双击。确认后牌被乐观标为「你·已选」并降权，直到权威 `grace-picked`/`promptClosed` 接管或回滚。**阶段内不发送任何手牌获得/DTO 变更**；真实入账只由服务端统一发放事件驱动。
- 非人类回合或已提交等待：所有未选牌不可点但保持原色可读，不出现可用的确认；可显示轻「等待其他角色选择」或不显示按钮。AI 每选一张，权威 `grace-picked` 原位加选者标记「电脑N·已选」。已选牌不移动、保留原位；用独立半透明暖纸 veil/降明覆盖与选者标签表达已选，**不要对原图 `<img>` 施加 grayscale 等 filter**。最后剩 1 张自动选的也标真实选者。`grace-finished` 关闭 `#graceZone`、清草稿与按钮，所有真实手牌/座位计数/日志同拍更新。超时由服务端按既有 policy 选 `visible[0]` 并推事件；客户端到 0 不代选，迟到的确认因 `submitting`/`promptClosed` 无效。
- 计时题注纳入 `syncTimer` 轻更新，不重建按钮不打断焦点/悬停。五谷的 `buildGraceView` 可扩展 `selected` 或由 ViewModel 叠草稿；现有测试对 `buildGraceView` 的根形状保持兼容。日志栏始终清晰独立；选牌期间出牌区/牌堆/大标题让位隐藏，避免与中央明牌叠影；不与底部手牌重叠（洗层下淡化/不可交互，结束后恢复）。

### 6.4 直接选目标、轻提示与自动提交

- 直选目标态判定：当前为 `play|use-card`、已选候选 `requiresTargets=true`（含 ViewAs 匹配后的目标阶段），且不在中央选牌/观星/终局等覆盖层。此时隐藏大号回合标题，中央只显示一行轻提示，例如「过河拆桥 · 请直接点选一名其他角色」；文案可由已选 `CardView` 静态牌名 + 通用短句得出，专门 `purpose`（借刀、青龙、乱武）及 ViewAs 指令继续使用服务端 `prompt.view.banner`/`viewAsBannerText` 原文，避免覆盖关键说明。提示放原 `.banner`/新 `hint` 节点，墨色正文 + 朱砂点，无胶囊底框；保留文本供读屏。可点击的合法对手由权威 `targets` 决定，视觉只在原卡纸托外加极浅暖光与朱砂细边、可选时手型/悬停增强；已选目标加强环+「目标」小签（在外层，不压原画）。自己的 `.selfbar.selectable/targeted` 同样支持 1v1 借刀第二目标。
- 自动提交策略纯函数，建议名 `shouldAutoConfirmTargets(state,prompt,result)`：仅当 `isPlayLike`、当前 pending 查询对应最新 targets、`canConfirmDraft(state,prompt)` 为真、`result.legalSeats.filter(s => !state.play.targets.includes(s)).length===0`、且已选目标数 ≥ `candidate.minTargets`、`encodeUse(prompt,optionId,targets)` 有效、非 `submitting` 时返回 true。由 `InteractionController` 新选项 `autoConfirmWhenTargetsSettled?: boolean` 控制，生产 app 传 true；默认 false 便于既有纯测继续验证分离的 click/confirm 路径并做红绿对照。`handleTargets` 在 set 状态后若条件满足调用 `confirm()` 发送唯一答案；不重复发 query，不绕过 `encodeUse`。原 ViewAs 唯一合法目标预选分支在补发前缀查询后同样可触发结算。若服务端仍返回未选合法后继（多目标、可选额外目标、方天等多目标情形），不自动提交，显示唯一确认钮与已选数量；用户可继续点选或 `#btnConfirm` 提交。无目标牌（装备/无中生有等）仍由明确的确认/右键/双击等既有动作提交，不在本策略内擅自直接出牌。
- 牌桌本身就是选择器。左键点合法角色是增加/取消目标；右键在原选中手牌上的确认行为（phase43）原样保留，不改成取消。Esc 在普通目标选择中只清本机已选牌/目标并回到出牌闲态，不发送 pass；在 ViewAs 中仍退出模式；在中央选牌中清高亮；其他询问仍按 `encodeCancelIntent`。玩家要放弃出牌用可见的结束/取消入口走既有 `onCancel`，不能把 Esc 本地清选误当结束回合。取消/结束按钮文案可语境化，但每个动作的协议映射不变。
- 成功提交后 `submitting` 锁住全部选择，状态由回放事件驱动出牌区与日志；不本地预测结果。

### 6.5 其它询问、终局、断线与无障碍统一皮肤

不改语义，只换外观并保持稳定 id/class：非选将 `choice` 泛用面板（如拼点亮牌/二选等仍可保留即时点击，不加确认除非原有）、`invoke-skill`、`choose-player(s)`（座位点选与确认规则不变）、`discard/select-cards/respond-card`（phase43 原位三态、单牌即交、拼点保留确认、响应 ViewAs 单牌即交、丈八、制衡/强袭等全部原行为）、`guanxing`（`#gxPanel`、`.gx-card`、按钮 id/`btnGxConfirm`/`btnGxCancel`、草稿与 timer 保持；CSS 改浅纸底、墨字、朱砂确认；卡片可用原版 `card/` 或大牌面小图，不裁切）。观星每次 `render` 重建按钮的现有行为不改；`updateTimer` 仍独立刷。

- 泛用 `.chooser`（非选将）从全屏黑幕改轻纸雾/暖纸底与墨字，选项仍原生按钮、图片完整原版、`:focus-visible` 可见；`showReveal` 终局揭晓用纸面卷轴式列表，全员身份与武将原图/文字完整；`#btnRestart`、`#btnChangeSetup` 主次关系、文案还原、fault 重连标签与 pending 禁用全部保留。`reveal` 仍只盖 `#stage`，日志栏保持亮可读。
- `#clientNotice`、`#setupError`、连接断开遮罩在浅底上必须高对比，危险用深朱红文字加浅纸底并保留 `role=alert`；不得浅字浅底。断线时清理本机新草稿（general/choose-card/grace）与计时显示，不允许重连旧答案。
- 本地身份猜测 `button.idbadge`：官方实色印、隐藏中性墨线纸签、猜测虚线 2px + 问号 + 「标记：X」；`markable/disabled/aria-disabled/tabIndex`、禁用态非动作文案（H48-02）与 `stopPropagation` 不改。重绘新浅底后猜测三色、hover、未知均纳入对比测试。role tokens 单源、自徽章 ≥16px、选将轻字仍含身份角色色可读。
- `#uiTooltip` 纸签样式通用于选将、牌桌武将、装备、判定、技能按钮等所有 `TooltipModel`；动画只用 opacity/轻微位移，不挡点击。所有新按钮/可点牌 `:focus-visible` ≥3px 清晰轮廓且与背景对比；原生语义优先，不造 div button。

## 7. 清理与兼容

- 保留稳定选择器/属性：`#setupPanel/#setupForm/#setupTitle/#setupError/#btnStartGame`、`input[name=mode|timer]`、`#chooserIdentity/#chooserSelfIdentity/#chooserLordIdentity/#chooserTimer`、`#selfIdentity/#uiTooltip/#skillDock/#logPanel/#logBox/#btnPace/#btnCopyLog/#btnExportLog`、`.tile/.idbadge/.mark-*/.nm/.nm-text/.ord/.selectable/.targeted/.aimed/.dim/.facedown/.chained/.buqu/.hit/.float`、`.c[data-card]/.suit-mark/.selected/.selectable/.blocked`、`.slot[data-slot][data-slot-key]/.equip-*`、`#graceZone/#graceTitle/.grace-card/.grace-row/.taken/.grace-taken`、`#gxPanel/#btnGxConfirm/#btnGxCancel`、`#btnConfirm/#btnCancel/#btnRestart/#btnChangeSetup/#clientNotice`、`.banner/.pb/.platter`（可改内部样式但先保留节点语义）。新增 `#centralPick`、`.hp-hud`、`#generalLineup`（命名可定案时同步测试）。确需删除某个旧 class 时先更新读取它的正式测试与规格，不保留双份隐藏节点。
- 旧暗色规则在 M1/M2 渐进替换时可能暂时与新规则共存，用新皮肤作用域（如 `.theme-ink` 或直接替换块）避免优先级混乱；M3 最终删除旧 `--bg/--panel/--accent` 暗色块、旧托盘/暗面板/旧血点/旧牌背样式、未再引用的 CSS。禁止无脑全局搜索替换颜色导致状态丢失。
- `scripts/sync-assets.mjs` 在 M3 对账：仍需要 `card/*`、`big-card/*`、`general/*`、`system/card-back.png`（以及实际仍引用的任何固定件）。若 `full/`、`equip/`、`frame/`、`platter/`、`kingdom/`、`hp/`、`phase/`、`role/`、`handcard/`、`delay/` 已无运行时引用，就从复制清单移除并更新脚本注释、CLAUDE 素材说明与受影响测试。不要删除或改写参照仓库及本地 `public/assets`（`tmp` 可清，public 是生成物）；这是清单收缩，不是原材料删除。`NOTICE` 上游署名保留。
- `tmp/phase49-*` 仅存实施新证据，不改 phase41–48 历史证据与归档。

## 8. 验证设计

### 8.1 自动化分层

- 纯函数：`tests/web-client-hp-hud.test.ts` 覆盖 3/4/5 槽满血/受伤/危血边界 `hp=1,maxHp>=3` 与 `maxHp=2` 不危血、hp0 dying、hp-1/-2、dying=false+buqu、buqu+hp>0、dead、faceDown 不参与数值、maxHp 3→4/5/2、hp>max (截断亮格但真实数字)、未知/非法防御不抛；`aria-valuetext` 与数字。`tests/web-client-pick.test.ts` 覆盖 choose-card 各 reason 模型：明牌顺序/图像映射、N 背按钮唯一哨兵映射、N=0、默认无选中、确认禁用/启用、提交锁、Esc清选不发帧、换 prompt/关闭清理、无预看字段。`tests/web-client-interaction.test.ts` 扩展 general-selection staged、choose-card staged、grace staged、直接目标 auto-confirm 正反例（单一合法目标空后继自动发一次 encodeUse；多目标/额外合法后继不自动；未达 min 不自动；旧 targets 忽略；默认 option 关闭保持旧测）。`tests/web-client-view-model.test.ts` 更新 chooser/pick/grace selected/timer progress；`tests/web-client-grace` 现有纯测试保持。`tests/web-client-identity-contrast.test.ts` 重算新角色/隐藏/猜测/HUD 文字及非文本对比；新增 CSS 合同测试读取真实 `style.css` 检查关键原牌规则无 `filter`（谨慎解析，不替代真实 computed style）。
- 现有测试预期因规格改变而改：general-selection 立即提交改两段、choose-card `.chooser` 改中央 pick、grace 单击即交改确认、旧选将 tooltip 右侧锚定改上方。每项先写/改失败断言证明旧实现不满足，再实现变绿；不得删除覆盖或 mark skip。其它既有测试必须零行为回归。无 DOM 单测库不新增 jsdom；DOM/计算样式/布局以真实 Edge 为准，必要时把逻辑抽纯函数让 Node 可测。
- 服务端/协议/引擎全量测试应零改动通过（除非仅更新文档注释）；`pnpm test:server` 数量应保持 ≥297 不减。

### 8.2 真实浏览器证据（沿用 Python CDP + Edge Chromium headless）

必须在真实产品构建（`pnpm build` 后 `node dist-server/server.mjs --no-open --port 0` 动态端口，同源 bootstrap 与 WS v3）与真实对局上跑，不用静态 HTML 原型代替。脚本与输出放 `tmp/phase49-m1-evidence/`、`tmp/phase49-m2-evidence/`、`tmp/phase49-m3-evidence/` 或统一目录，报告记录每次 seed/模式/视口/步骤/console/pageErrors/失败请求/截图名。

- M1 设置：1920×1080、1600×1000、1280×785、1024×640、800×600 截图；默认 radio、Tab/方向键/Enter/Space、loading 禁用态、模拟 bootstrap 失败显示 `#setupError` 且重试成功；旧 `?players=5&seed=45&...` 直启不经设置；比对 `#setupPanel`/表单 rect 在舞台内，日志 hidden 于设置且开始后可见。
- M1 选将：5p 与 1v1 真实 identity prompt；初始无选中确认禁用；点击换选/取消/确认；鼠标悬停不改选中、tooltip 内容等于 `generalCandidateTooltip` 对全部 51 候选的数据校验（Node 纯测可遍历 51；浏览器抽样多技能、主公技）；Tab 聚焦出 tooltip 与 aria-describedby，移出/Esc 隐藏；倒计时读数真实递减，不限时不 tick；确认后只发一次 WS answer，INVALID/超时/重开短闩旧行为不回归；三视口截图 03-select 对照。
- M2 牌桌：真实 1v1 与 5p 对局到达选将后与出牌阶段，三视口及 1600/1920 截图对照 02-table；每个原卡 `<img>` naturalWidth/naturalHeight=200/290、complete、computed `filter:none`、`opacity:1`、`borderRadius:0px`、`objectFit` 等比且外框比误差记录；HUD 槽亮/暗数量、数字、class、aria 与 state 投影逐人核对。覆盖真实可稳定到达的 hp变化（受伤、回复、濒死救回/阵亡、主公上限5、翻面/横置/不屈可达种子）；稀有上限技能（若愚/觉醒等）纯模型+DOM 渲染单元覆盖，不伪造完整对局结论。检查 HUD 背景 opaque 且覆盖原印刷，放大截图逐张；全 51 原图离线审计另存。身份标记键盘/点立绘不回归、timer 30/60/120/unlimited 继续真实等待验证、pacing 快慢档。手牌花色点数/右键确认/原位 ViewAs/制强等此阶段截图抽验，M3 全矩阵。
- M3 中央选牌：用真实对局到达过河拆桥（弃牌到装备与暗手牌）、顺手牵羊、反馈/烈刃等可达 choose-card；五谷丰登 1v1/5p；截图对照 04-dialog、04-snatch、05-wugu、04-target 与极端多牌。每步记录 prompt requestId、WS 帧：点选阶段无 answer；确认恰一帧且答案 optionId/哨兵正确；暗背点不同张都发 hidden-hand；服务器揭示后回归公开日志；双击不重复；INVALID_ANSWER 模拟回滚；超时无客户端答案；Esc/空白清高亮无协议帧；键盘 Tab/Enter/Space/Esc 与焦点可见、ARIA pressed。五谷验证亮牌→人类选→AI 依次选原位标人→期间手牌不变→Finished 同拍发放入手与日志，原图 computed filter:none（已选覆盖层不改原图），确认前后手牌零变化。中央选牌/五谷期间日志 rect 不相交、清晰可点复制导出；三视口无溢出。
- M3 回归矩阵：真实浏览器至少跑通设置→选将→出牌→终局→重开→更改设置新局（5p 与 1v1）；身份标记四档/禁用 aria/对比、旧票 loopback、断线遮罩、30 秒真实超时、不限时挂机、原位 ViewAs/丈八/制衡混合/拼点/观星等仍按 phase41–48 已签证据范围抽验或重跑可自动化脚本；每个新皮肤面板的 console/pageErrors/bad/failed 为空记录（开发模式 Vite HMR debug/图片 ERR_ABORTED 历史非阻塞项若仍出现如实注明）。

### 8.3 最终门禁与审查

实施完成必须实跑并记录真实数字：`pnpm lint` exit 0；`pnpm build`（Web tsc+vite 边界与 server）exit 0；`pnpm test` 全绿且新增文件/用例数如实；`pnpm test:server` 全绿；`pnpm exec openspec validate phase49-water-ink-ui-redesign --strict` valid；归档前 `pnpm exec openspec validate --all` 仅 32 主 spec + active phase49 预期，strict 既有三项 warning 不冒充新引入。独立审查（编码与审查分离）核对代码、spec 与真实证据，所有阻断/重要 findings 关闭才签收；随后再同步主 spec、CLAUDE、决策档、归档。owner 人工验收（真实试玩观感、真实字体渲染与无障碍人工体验）保留未勾。

## 9. 主要风险与需 owner 决定项

方向、视觉基线与三幕范围 owner 已批准，实施无需再等方向决定。以下是执行风险与已采用的默认推荐，若 owner 不另提即按此办：

1. **响应式最紧处在 800×600。** 原版整卡比旧 108–120px 座位块大，五人与 1v1 必须靠紧凑布局与 HUD 最小缩放保可读；6–8 人窄屏可能低于理想阅读尺寸。M2 先做 1v1/5p 三视口硬门禁，再记录 6–8 实测边界，不通过隐藏日志或删信息硬塞。
2. **51 将印刷差异未知。** 已量五张，不等于全部。全将池审计可能发现例外，预留覆盖表与重测成本。
3. **字体子集与回退。** 自托管确保主路径，缺字回落会改变字宽与观感；字形覆盖测试与回退截图都必须做。若不接受二进制字体入库，可退回纯系统字体栈，但 800/非 Noto 机器上的观感会偏离定稿，不推荐。
4. **中间态混搭。** M1/M2 阶段旧牌桌/旧面板仍在是计划内，不算缺陷；M3 结束必须零旧暗色穿帮。每段提交可单独回滚，不把一个 phase 拆成三个真实 change。
5. **契约面大。** 这是外观与交互大改，不是换几张颜色。`table.ts`、`style.css`、`view-model.ts`、`interaction.ts` 与真实探针都需同步，工作量估计为大型 change：约 20–30 个源码/测试文件，新增运行资产小于 1 MB 目标，3 个交接段与独立审查。任何阶段不得先删旧能力再补。
6. **HUD 是界面叠层。** 原图字节不变，但视觉上不透明纸签覆盖了原印刷圆珠。这是 owner 批准并记录于决策的呈现；不再另外修改或分发改过的 JPG。若未来法务或分发政策更严，只可把 HUD 移出原卡区域或换素材来源，不能把气血烧进位图。
