# Design

## 背景与复现口径

- owner 反馈来自 phase50 后真实对局截图（2880×1462 物理 ≈ CSS 1600×812 @ DPR 1.8）。本文所有 px 除注明外为 CSS px；真实浏览器为 Windows Edge headless，真实产品构建（`dist/` + `dist-server/server.mjs`），探针自起 `--port 0` 隔离服务并停止。
- 基线（修复前同构建）：owner 条件自然五人局（`identity5 seed1 pick1` 到 `respond-card` 待响应；`seed45 pick1` 到人类出牌阶段）与 1920×1080、1600×1000、1366×768、1280×720、1024×640、800×600 矩阵。证据 `tmp/phase51-live-ux/evidence/before-*`、日志 `tmp/phase51-live-ux/logs/before-*`。

## A · 牌堆/弃牌内收

### 根因

phase50 把两堆放大到同档武将尺度并设 `pileInset = sideMargin + figW + sideGap`，该值同时是顶排内列座位的 x。`.piles` 直接 `padding: 0 var(--p50-pile-inset)`，于是左堆 x 恰为左上内列座位 x，紧挨外低两席右缘（owner 间距 12、dense 10、1280 10、narrow 8）。

### 决定

- `TableStageLayout` 新增 `pileX`；`pileInset` 语义收窄为「顶排内列座位 x」，环周 `ring[]` 计算公式一行不改。`Table.applyStageLayout` 写 `--p50-pile-x`；CSS `.center .piles` 左右 padding、`.center .playzone` 左右界、fluid/dense 提示条 `max-width` 改用 `--p50-pile-x`（保留 `--p50-pile-inset` 作回退）。`.piles` 仍 `justify-content: space-between`，右堆自动落在 `stageWidth - pileX - pileW`，几何严格镜像。
- **fluid**：先按旧两堆位置算 `multiW0 = max(54, min(playW, multiMaxByH, floor((availW0-24)/2)))`（保持 phase50 多卡图幅不变）。中央保留宽 `centralNeed = max(playW + 10 + 132, 2*multiW0 + 24)`，其中 `132` 是 `.playzone .pc .dir` 的 fluid 最大纸签宽、10 是 face-label gap、24 是双卡 gap。中央区左缘 `zoneLeft = W/2 - centralNeed/2`。取 `pileX = round1(max(pileInset, min(zoneLeft - 28 - pileW, W/2 - pileW)))`，28 为牌堆内缘到「最坏中央体裁外缘」的最小净距。之后按新 `availW = W - 2*(pileX+pileW+12)` 再算 `playMultiW`；因 28>12 且净距证明足够，11 个验收视口的 `playMultiW` 与 phase50 逐值相同。
- **dense**：同构，标签最大宽 98、label gap 8、多卡 gap 18、内侧净距 14。先以原 `inset`（非紧凑 140 / 紧凑 132）求 `multiW0`，得 `centralNeed = max(playW+8+98, 2*multiW0+18)`，再取 `pileX`。dense 最紧，内移量小于 fluid 是物理约束，不强行压中央体裁。
- **narrow**：舞台宽 580 已很紧，两堆在「外低席内缘 `outerMargin+foeW`」与「单张出牌面左缘 `W/2 - playW/2`」之间等距居中：`pileX = round1(max(pileInset, min((faceLeft + outerLowRightEdge - pileW)/2, W/2 - pileW)))`。密集 6–8 人紧凑档用 `outerMargin=32, foeW=96` 同式。
- 不做：不改牌堆尺寸/牌背/标签、不改 `pilesTop`/`pilesBottomOffset` 垂直带、不改环座坐标、不改手牌安全区。提示条不绕开两堆重叠显示：其 `max-width` 由新两堆内缘决定，较长文案按既有 `--m3-lines` 自适应换行，牌面按既有 `:has(.banner[data-lines])` 收缩；这是安全不重叠的代价，已实测记录。

### 数值（N=4 五人局，纯布局与真实 DOM 一致）

| 视口 | tier | pileInset/旧 pileX | 新 pileX | 内移 | 旧外低席间隙 | 新外低席间隙 | 旧两堆内缘间距 | 新两堆内缘间距 | 单张实际牌面到堆净距 |
|---|---|---|---|---|---|---|---|---|---|
| owner 1600×812@1.8 | fluid | 179 | 316 | +137 | 12 | 149 | 650 | 376 | 99（实测牌面左 559，堆内缘 460） |
| 1920×1080 | fluid | 214 | 403 | +189 | 14 | 203 | 810 | 432 | 118 |
| 1600×1000 | fluid | 179 | 288 | +109 | 12 | 121 | 650 | 432 | 127 |
| 1366×768 | fluid | 156 | 252.3 | +96.3 | 10 | 106.3 | 542.5 | 349.9 | 98.9 |
| 1280×720 | fluid | 155 | 220.4 | +65.4 | 10 | 75.4 | 474.8 | 344 | 99 |
| 1024×640 | dense | 140 | 159.4 | +19.4 | 10 | 29.4 | 282.7 | 243.9 | 67 |
| 800×600 | narrow | 132 | 146 | +14 | 8 | 22 | 152 | 124 | 22（等距居中） |

- 其他验收视口（纯布局，计入矩阵回归）：1920×975 pileX 416、1600×900 316、1280×785 220.4、2560×1440 655。
- 6–8 人紧凑：dense N=5..7 pileX 148.4（旧 132，+16.4，外低席 96 宽右缘 128 → 间隙 20.4）；narrow N=5..7 pileX 148（旧 138，+10，外低席右缘 128 → 间隙 20）；N=3 narrow playW 57 时 pileX 151.8。
- 真实 owner respond：左堆 316..460、右堆 836..980，y344.1..545.4；外低席 art (23..167)/(1129..1273)，间隙 149；上方内列座位 y58..260.5 与牌堆顶 y344.1 垂直分离。真实 owner idle 出牌阶段两堆同坐标 flanking 「出牌阶段」大字，提示条仍单行宽 308.2。
- 自适应观察：owner respond 长提示自然宽 441.6 > 新 max-width 396，换行 2 行（高 23→44），无懈可击牌面 178×250.1→163×229（仍 > 座位/牌堆 144×202.5/201.3）；1920×1080 idle 308.2 单行保持；1024×640 dense idle 提示 267.7 自然宽 > 231.9 max-width，换行 2 行（高 21.3→39.3），牌堆与提示/标题不相交；800×600 narrow 提示规则不依赖 pileX，单行保持。

## B · 技能悬停纸签紧凑化

### 修复前实测（真实 Edge owner 1600×812@1.8）

| 悬停对象 | 宽×高 | 标题 | 小节标题 | 正文 | 覆盖（像素面积） |
|---|---|---|---|---|---|
| 闭月（禁用） | 434×264.3 | 31px/1.22 | 20px×2 | 14.8px/1.76 | 手牌盒 27499.5、手牌卡 4790.4、中央出牌 12507.1、左牌堆 10283.6 |
| 离间（禁用） | 434×342.3 | 31px/1.22 | 20px×2 | 14.8px/1.76 | 手牌盒 51394.5、手牌卡 10454.4、中央出牌 15132.9、左牌堆 12069.6 |

纸签跟随鼠标 `placeNearPointer`，在底部技能按钮上浮到指针上方后横跨手牌与中央舞台；且对禁用被动技能输出「当前不可发动【X】：被动/触发技能由引擎在时机到时询问，或尚未到可主动发起的时机」等冗长泛泛原因。

### 决定

- `TooltipModel` 增可选 `variant:'skill' | undefined`、`tone:'ready'|'active'|'blocked'`、`hint`；旧调用不传，版式不变。`SkillButtonView` 增 `shortReason`（完整 `reason` 保留给 aria-label/读屏/测试）。
- `skillButtonTooltip(button)`（纯）：
  - tone：禁用 `blocked`；可用且 `pressed` 为 `active`；其余 `ready`。
  - 状态胶囊 subtitle：`当前不可用` / `选牌中` / `可转化`（viewAs 可用未按下）/ `可发动`（active 或 invoke）。
  - 正文 `sections:[{text: button.description}]` 原样来自 `skills.json`，不截断（最长天义 106 字、无双 55 字在 256 宽内约 5 行，实测无双 256×160.8 完整显示无滚动）。
  - `hint = shortReason`：active「点击或按 Q 发动」；invoke「点击或按 Q 确认发动」；viewAs 可用「点击或按 Q 在当前手牌中选牌」；viewAs 按下「选牌中 · 再次点击、按 Q 或 Esc 退出」；无主动时机「当前时机不可主动发动」；出牌询问内无候选的出牌阶段转化技（含 longdan）「当前没有可转化的牌」。view-model 在 submitting/pickActive 覆盖为「已提交，等待服务端回复」/「请先完成当前选牌」并降为 blocked。
  - **F51-01 修正（独立复核低优先建议）**：原实现只看 `key==='longdan' || activeKeys.length>0` 决定短提示，导致庞统无连环牌/甘宁无黑牌等 viewAs 转化技在 activeSkills 为空时被写成「当前时机不可主动发动」，而有其它主动技在场时的被动触发技（如好施）反被写成「当前没有可转化的牌」。现由静态 `PLAY_CONVERTIBLE_SKILLS = ['wusheng','longdan','qixi','guose','luanji','shuangxiong','huoji','duanliang','lianhuan']`（与规则引擎既有实现一一对应：general-skills viewAsSkill `play:true` 的武圣/龙胆/奇袭/国色、extraUsableCards 的乱击/双雄；batch8 playableViewAs/extraUsableCards 的火计/断粮/连环；不读 engine、不猜牌名）与 `isPlayConvertibleSkill(key)` 唯一分类。不可用分支：longdan 始终沿用专用完整说明与「当前没有可转化的牌」；其它出牌转化技仅在 `isPlayLikePrompt(prompt)`（play/use-card）且候选为 0 时 `shortReason='当前没有可转化的牌'`、`reason='当前没有【X】的可转化候选'`；其余（被动/触发、仅响应时机才可转化的倾国/看破/急救、主动技条件不足、非 play 询问下的转化技）短提示保留时机中性「当前时机不可主动发动」，`activeKeys.length===0` 时完整 reason 沿用「当前不可发动【X】：被动/触发技能由引擎在时机到时询问，或尚未到可主动发起的时机」，`activeKeys.length>0` 时为「当前不可发动【X】：当前不满足发动条件或尚未到可主动发起的时机」。完整技能说明原文 `description`/`sections` 与既有可用态（active/viewAs/viewAs pressed/invoke）文案不变。
- `InfoTooltip.paint` 对 `variant==='skill'` 输出 `.tt-head`（`.tt-kind` 类别 + `.tt-title` 技能名 + `.tt-sub` 状态胶囊）→ `.tt-body` 技能说明 → `.tt-note` 短提示。`showSkillAnchor(model, anchor, {describedBy, tier})` 写入 `data-variant="skill"`、`data-tone`、`data-tier`、`data-placement`，设 `aria-describedby="uiTooltip"`。
- 锚点固定为整组 `#skillDock` 矩形（不是指针、也不是单个按钮）：竖排多技能时纸签始终在所有技能钮之上，不会盖住相邻技能钮；同一技能列悬停任一按钮位置稳定。`placeSkillPanel(anchor,size,viewport,align)` 纯函数：优先 `top = anchor.top - 10 - height`；上方不足 8px 边距则翻 `top = anchor.bottom + 10`；上下都放不下夹在舞台内保留 8px。fluid/dense `align='end'`（右缘贴 dock 右缘，向左展开避开手牌），narrow `align='start'`（左缘贴 dock 左缘，向右展开避开左侧座位）。
- 样式：`[data-variant="skill"]` 宽 `min(256px, 100%-16px)`；`data-tier="dense"` 190；`narrow` 288；内边距 fluid/narrow 8/12/9、dense 8/10/9；圆角 8–10px；字体 sans；标题 17px serif 900；类别 10.5px；状态 10.5px 粗体胶囊；正文 13px/1.62；note 12px/1.45 虚线上分隔。`tone` 控制状态胶囊与 note 色（ready 青绿 `#1c5a63`、active 朱砂 `#8d3122`、blocked 墨灰 `#4f5f66/#4f6268`）。
- 触发：鼠标悬停/移动仍走 `stage` 委托 `pointerover/pointermove`；技能钮新增 `focus` → 显示同一纸签，`blur` → 隐藏；键盘 Tab 聚焦可用按钮显示青蓝 focus ring（3px offset3）与纸签。移除按钮原生 `title`（避免浏览器再弹第二层系统提示），完整技能+可用性仍在 `aria-label`。禁用技能钮保持 `tabIndex=-1` 不可 Tab 聚焦，仅悬停显示。
- 非技能 tooltip（选将 `general-lineup`、装备、判定、整卡）继续原版式与原定位函数，未被紧凑规则覆盖。

### 修复后实测（真实 Edge，最终同态）

| 场景 | 纸签宽×高 | tier/tone | 位置 | 与手牌卡/中央出牌/牌堆/座位重叠 |
|---|---|---|---|---|
| owner respond 闭月（禁用）悬停 | 256×97.6 | fluid/blocked | x8..264,y597..694.6，底距 dock 顶 705 为 10.4 | 手牌卡 0、中央出牌 0、两堆 0、座位 0；仅自将立绘 12974.4、手牌盒边缘留白 373.2 |
| owner respond 离间（禁用）悬停 | 256×181.8 | fluid/blocked | x8..264,y513..694.8 | 手牌卡 0、中央出牌 0、两堆 0、座位 0；自将 13003.2、手牌盒边缘 374.4 |
| owner play 好施（禁用）悬停 | 256×160.8 | fluid/blocked | x8..264,y534..694.8 | 手牌卡 0、中央 0、两堆 0、座位 0；手牌盒边缘 374.4、自将 13003.2 |
| owner play 缔盟（可用 active）悬停 & Tab 聚焦 | 256×160.8 | fluid/ready | 同上；focus ring solid 3px rgb(35,106,130) offset3 | 手牌卡 0、中央/两堆/座位 0；手牌盒边缘 374.4 |
| owner play 卧龙 火计（viewAs）悬停/聚焦 | 256×118.7 | fluid/ready | x8..264,y525..643.7，底距 dock 顶 654 为 10.3 | 手牌卡 0、中央/两堆/座位 0；手牌盒边缘 67.8、自将 5644.8 |
| owner 火计 真实点击按下（aria-pressed=true） | 256×118.7 | fluid/active | 同上；文字含「武将技能 火计 选牌中 出牌阶段，你可以将你的任意一张红色手牌当【火攻】使用。 选牌中 · 再次点击、按 Q 或 Esc 退出」 | 点击前后 WS sent 帧差 0 |
| 吕布 无双（禁用）悬停 | 256×160.8 | fluid/blocked | x8..264,y585..745.8，底距单钮 dock 顶 756 为 10.2 | 手牌卡 0、中央/两堆/座位 0；手牌盒边缘 680.4、自将 20347.2 |
| dense 1024×640 卧龙 三技能悬停/聚焦（ready） | 190×139.7（火计/八阵；看破说明较短 118.7） | dense/ready | x8..198,y354..493.7（3 技能 dock top504，底距10.3） | 手牌卡 0、中央出牌 0；两堆 [2460.1,0]、左下外席 [6395.6,0,0,0]（小舞台物理约束，见边界） |
| dense 1024×640 卧龙 火计真实点击按下（active） | 190×157.1（短提示在190宽下折两行，较ready多17.4） | dense/active | x8..198,y337..494.1（底距 dock 顶504 为9.9） | 手牌卡 0、中央出牌 0；两堆 [3114.6,0]、左下外席 [8401.6,0,0,0]、自将 2702.2；帧差 0 |
| narrow 800×600 鲁肃 缔盟悬停/聚焦 | 288×139.7 | narrow/ready | x132..420,y263..402.7（dock top413） | 手牌卡 0、座位 0、自将 0；两堆 [7002.8,5807.2]（小舞台物理约束） |
| narrow 800×600 卧龙 火计悬停/聚焦/按下 | 288×118.7 | narrow/ready→active | x132..420,y284..402.7 | 手牌卡 0、座位 0；两堆 [5280.8,4379.2] |

F51-01 真实 Edge 抽查（最终构建 `index-Df1s7Y61.js`）：自然五人局 seed14 pick1 人类赵云出牌阶段（第3回合），手牌无【闪】（[杀♣4, 赤兔♥5, 的卢♣5, 杀♣3, 借刀杀人♣Q, 顺手牵羊♠4]），悬停【龙胆】：纸签 256×118.7 at x8..264,y627..745.7，tone blocked，文本「武将技能 / 龙胆 / 当前不可用 / 你可以将一张手牌【杀】当【闪】、【闪】当【杀】使用或打出。/ 当前没有可转化的牌」，完整原文不变；健康项全空。证据 `evidence/after-f51.json`、`after-f51-zhaoyun-longdan.png`、`logs/after-f51.log`。庞统/甘宁无候选态由纯测试对 `buildSkillButtons` 输出、完整 reason、纸签模型逐项断言（自然种子到出牌阶段时均持有可转化牌，未找到无候选自然局，不伪称真机截图）。

说明：overlap 来自真实 `getBoundingClientRect` 交集面积 px²。owner fluid 纸签只压在自将立绘上（非手牌/中央/牌堆/座位），手牌盒边缘 374.4 px² 为 hand 容器 padding，实际手牌卡（`.hand .c`）交集为 0。dense/narrow 已逐像素核对截图：dense 纸签位于三技能列上方，盖到左下外席立绘下缘与左牌堆左下角小块；narrow 位于顶部横排技能条上方，盖到中央题字与两堆下半；两者都不盖手牌卡、不盖任何座位命中区（dense 的左下外席部分被盖为已知残余）、不盖正在出的牌面。在 800×600 该紧凑舞台没有足够空间放 288px 宽完整规则纸签且同时避开所有装饰，优先保住手牌与交互按钮；未用截断技能规则或缩小字号到不可读来换空间。

## C · 技能按钮三态重设计

### 根因与旧态

- `.skillbtn.r4skill::before { right:7px; top:7px; width:5px;height:5px;border-radius:50%; background:var(--cinnabar) }` 无条件常驻，禁用态也显示，像未读红点；`@media max-width:1100` 还有 4px 覆盖。旧按钮 `border-radius:13px 15px 12px 14px`（fluid 11–13px）、min-height 54px、`padding-bottom:17px`、奶油渐变厚阴影。
- 旧规则 `:hover:enabled, .active, .viewAs, .invoke` 共用深色实底；按钮未用原生 disabled，`:hover:enabled` 对 aria-disabled 的 `.is-disabled` 同样命中，基线实测悬停禁用离间变深蓝；`.active/.viewAs` 还常驻深色，可用与悬停/选中难分；禁用只 opacity .62。

### 新态

- base `.skillbtn.r4skill`：`display:inline-flex` 居中、高 46、padding 0 4 1；字体 `var(--font-serif)` 800、18px、字距/字缩进 .16em；小圆角不规则纸签 `5px 7px 5px 8px / 6px 5px 7px 6px`；墨青细边 `#2b5c70`；暖纸渐变 `#fffcf4→#fbf6e8 46%→#f1e8d2`；墨蓝字 `#14384b`；轻微内高光/内压边/两层小阴影。无 `::before/::after`。
- enabled 种类：`.active` 墨青边 `#255a70`、字 `#12384c`；`.viewAs:not(.pressed)` 淡青纸洗 `#fbfdf8→#f1f6ee→#e4ece1`、字 `#174b55`、边 `#2f6c72`；`.invoke` 朱砂细边/朱砂字 `#8d3122`。
- hover/鼠标 active（仅 `:hover:not(.is-disabled):not(.pressed)` / `:active:not(...)`）：深墨青渐变 `#225268→#183f53 56%→#12303f`、象牙白字 `#fff6e2`、边 `#0f2b3a`、上浮 1px（鼠标按下回落 translateY(1px)）；`.invoke` 深朱砂 `#b2472d→#99351f→#852b19` 象牙白 `#fff6e3`。
- `.pressed`（viewAs 选中、aria-pressed=true）：朱砂实底 `#b94a2e→#a23b24 54%→#8a2e1c`、象牙白 `#fff6e3`、深朱砂边 `#742617`、内描边。与 disabled 的灰纸虚线完全区分；悬停/按下不放宽到 disabled。
- disabled `.is-disabled, :disabled`：opacity 1、cursor not-allowed、字 `#4f6268`、`1px dashed rgba(74,98,106,.55)`、淡墨灰纸 `rgba(241,238,228,.78)→rgba(231,228,217,.64)`、仅轻微内高光；无 hover 变色。名称仍清晰可读。
- tier：fluid 66×46、18px；dense 56×40、16px 字距 .12em；narrow 横向自宽×32、padding 0 12 1、15px 字距 .12em。1–4 个按钮竖排 gap5（fluid）/4（dense）或横排 gap5（narrow）。实测 owner：鲁肃2钮 dock 180..246,y705..802；卧龙3钮 dock 180..246,y654..802（高148）；dense2钮 142..198,y548..632、3钮 top504；narrow 2钮宽61.4×32 dock 132..259.8、3钮 top413..445。
- focus-visible 保持 `outline:3px solid var(--focus); outline-offset:3px`；reduced-motion 下 transition none、hover 不位移。
- **实机发现并修复的 phase50 遗留**：narrow `.handcol`（透明盒、z-index9、top0）与 `.skilldock`（旧 z8、top3）在自栏顶部重叠，鼠标命中 handcol 空区，导致 800×600 技能钮 hover 无高亮/纸签且 Playwright 点击超时；键盘 Tab 仍能聚焦所以旧证据未暴露。修法：`#app.table-live .table[data-p50-tier] .skilldock { z-index:13; }`，复测 narrow 鼠标悬停、键盘聚焦、真实点击进入火计按下态均通过且帧差 0。按钮 ID `#skillDock`、`data-skill`、`data-skill-action`、`aria-disabled`、`aria-pressed`、`aria-label`、`tabIndex`、Q 快捷键与点击回调语义均未变。

### 对比度（WCAG 相对亮度计算，全部 ≥4.5:1）

可读纸面：enabled 墨字/纸顶 12.07、纸底 10.14；viewAs `#174b55`/淡青底 `#e4ece1` 8.00；invoke 朱砂字/纸 7.50；hover 象牙白/深墨青最浅端 7.89（最深 12.85）；invoke hover 5.10；pressed 象牙白/朱砂最浅端 `#b94a2e` 4.79（中段6.13、深端7.85）；disabled `#4f6268`/淡灰纸约 5.52（较深底 5.03）。纸签：kind 5.00、title 15.01、body 10.19、ready tone 6.81、active 6.95、blocked 5.35、note 6.06–7.38。

## D · 单体目标牌直接换选

### 状态机

- `PlayDraft.rootLegalSeats?: readonly number[]`：只由 `handleTargets` 在 `pending.prefix.length===0` 时写入该帧 `legalSeats` 的副本；`issueQuery` 在 `targets.length===0` 时清空旧 root，等空前缀新结果；已有目标的后续前缀查询保留 root；换牌 `selectPlayCandidate`、进入/退出 ViewAs、`refreshViewAsSelection`、`sendAnswer` 不保留（新草稿字面量/重置）。`syncPrompt(undefined|new requestId)`、`reset()` 清空整份草稿。
- ViewAs 唯一合法目标自动预选：`handleTargets` 收到空前缀 `legalSeats.length===1` 且匹配当前 viewAs 候选时，先把该空前缀合法集写入 `rootLegalSeats`，再 `issueQuery(optionId,[seat])`；第二帧 [seat] 通常返回 `legalSeats:[]`，此时若 root 恰只有一个座位则没有替代者（`singleTargetAlternatives` 返回 undefined），行为与 phase50 相同。
- `singleTargetAlternatives(state,prompt)`（导出的纯函数，供 view-model 与测试）：
  1. 当前必须是 play/use-card 且选中候选存在，`requiresTargets===true`、`minTargets<=1`（协议 `PlayCandidate` 没有 maxTargets 字段，不靠牌名/牌表猜）；
  2. `play.targets.length===1` 且 `rootLegalSeats` 存在；
  3. `currentTargetResult` 有效（无 pending、同 requestId/optionId、prefix 等于 targets）且其 `legalSeats.length===0` —— 服务端对该前缀明确回答「没有可继续添加的合法目标」，即此牌最多只要这一个；
  4. 返回 `rootLegalSeats` 中不等于已选 A 的座位；为空则 undefined。
- `selectableTargetSeats = 已选 targets ∪ 当前前缀服务端合法下一目标 ∪ singleTargetAlternatives`。因此 [A] 饱和后，A 仍可点（取消），B/C… 从空选起也合法的座位重新成为可点（真实 UI `.tile.selectable` 青框）。
- `clickPlayTarget`：
  - 点已选 A：先命中「取消已选」分支，`targets.filter` 后 `issueQuery(optionId,[])`，root 清空重查，回到未选可确认 false。
  - 点未选且 `play.pendingQuery` 存在：直接 return（与既有加目标一致，pending 期间不换）。
  - 无 pending 且 `currentTargetResult` 有效：若 `singleTargetAlternatives(state,prompt)?.includes(seat)` → `issueQuery(optionId,[seat])` 替换（不携带 A）；否则仅当 `result.legalSeats.includes(seat)` → 原有累加 `issueQuery(optionId,[...targets,seat])`。
  - 其它座位（非法、距离不足、帷幕等被服务端排除、或不在 root）无动作。
- 确认：`canConfirmDraft`/`encodeUse` 不变，只在显式 `confirm()` 或右键当前实体牌时发送一帧 `answer {kind:'use', optionId, targetSeats:[B]}`；所有点击阶段只发送 `queryTargets` 预览帧，无 answer/cancel。最终 `targetSeats` 由服务端 `validateUse`→`mapUseTargets` 按 `canSelectTarget(room,player,virtualCard,[],B)` 再校验；ViewAs 提交的是同一虚拟候选 `optionId`（真实探针为 c0/c2 等由服务端给定）。
- 多目标牌：服务端对 [A] 返回非空 `legalSeats` → `singleTargetAlternatives` 恒 undefined；继续走累加；达到多个目标后 `targets.length!==1` 永不进入替换。`choose-player(s)`/respond/discard/guanxing 等完全不经 `clickPlayTarget`。

### 真实 Edge 验证（owner 1600×812@1.8，identity5 seed45 pick1 人类出牌阶段）

自然手牌含【杀】♣3、【无中生有】♥8、【桃】♥6、【闪】♦8、【顺手牵羊】♠3、【南蛮入侵】♣7。

| 牌 | 服务端空前缀合法集 | 点 A | 点 B 前 answer 帧 | 直接点 B 后 | 显式确认帧（新增恰 1） | 真实日志 |
|---|---|---|---|---|---|---|
| 顺手牵羊♠3（optionId c2, request p3） | queryTargets q1 [] → targets legalSeats [1,4] | 电脑1(seat1)：q2 [1] → targets legalSeats []；DOM targeted=[1]、selectable=[1,4] | 2（均为之前 Driver 推进时的 invoke false 等，A/B 点击期间未增） | 电脑4(seat4)：新增 queryTargets q3 selectedSeats=[4]（不是 [1,4]）；targets q3 legalSeats []；DOM targeted=[4]、selectable=[1,4]；banner「顺手牵羊 · 已选 1 个目标，点确认或右键已选牌」 | answer requestId p3 `{kind:'use', optionId:'c2', targetSeats:[4]}` | `你 对 电脑4 使用了【顺手牵羊】♠3` → `电脑1 使用【无懈可击】♣K，抵消了 你 使用的【顺手牵羊】♠3 对 电脑4 的效果`（B=电脑4 为结算目标；被无懈抵消亦为真实规则结果） |
| 杀♣3（optionId c0, request p3） | q1 [] → targets [1,4] | 电脑1：q2 [1] → []；targeted=[1] | 2（同上，无新增） | 电脑4：q3 selectedSeats=[4]；targeted=[4]、selectable=[1,4] | answer `{kind:'use', optionId:'c0', targetSeats:[4]}` | `你 对 电脑4 使用了【杀】♣3` → `电脑4 打出了【闪】♦7（响应 你 的【杀】♣3）`（B=电脑4 响应结算） |

- 取消回归真实 Edge：顺手牵羊选 A=电脑1 → targeted=[1]；再点电脑1 → 新增 queryTargets []、targeted=[]、确认按钮 disabled、banner 回到「顺手牵羊 · 请点选一名其他角色」；随后正常点 B=电脑4 → targeted=[4]、selectable=[1,4]，确认 answer targetSeats=[4]，日志同指向电脑4。查询序列 [[], [1], []]。
- 固定多目标回归真实 Edge：南蛮入侵♣7 点击后 `.tile.selectable`/`.tile.targeted` 均空、确认立即可用、banner「南蛮入侵 · 点确认或右键已选牌使用」；确认 answer `{kind:'use', optionId:'c3', targetSeats:[]}`；日志 `你 对 电脑1、电脑2、电脑3、电脑4 使用了【南蛮入侵】♣7`，随后电脑1无懈/电脑2打出杀响应——目标固定 AOE 多目标行为未受换选改动影响。
- 以上探针 console/pageErrors/requestfailed/httpbad 全空。

## 测试策略

- `tests/web-client-phase51.test.ts` 14 例：D：单目标选A→点B直接发[B]替换且确认一帧 targets=[B]；view-model targeted 仅 B（A 取消高亮，pentding 时仅 B 可点）；点已选A取消/右键换选后提交[B]；非法/被保护座位不可点不可换；多目标累加 [A,B,C] 不替换；ViewAs 多合法手动选A→换B同一虚拟 optionId、唯一合法自动预选 root 只含该座无替代；换牌/新请求/promptClosed timeout/reset 清 root、旧候选迟到结果不泄漏；choose-players 累加/取消与无目标牌即时确认隔离。B/C：吕布无双禁用完整原文/短原因/tone；关羽武圣 viewAs 可用/按下、制衡 active、观星 invoke、龙胆无牌、卧龙三技能；view-model 提交后临时 blocked 短提示；`placeSkillPanel` 竖排右对齐/横排左对齐/上方不足翻下方/左右夹取/上下都不足回退；样式合同（无技能伪元素点、无旧 hover:enabled、悬停限定可用未按下、disabled dashed、pressed 朱砂实底、圆角不再 13/15、三种纸签宽档/13px 1.62/标题行/旧 general-lineup 保留、pile-x 取代 piles 旧 padding、skilldock z-index13）。
- `tests/web-client-seat-layout.test.ts` 16 例：phase50 原 11 例全部保留并把牌堆几何/cradle/多卡宽度改用 pileX；新增 5 例覆盖 A：N=4 七视口精确 pileX/镜像/新外低席间隙；N=1..7×11视口中央最坏体裁净距 ≥28 fluid / ≥14 dense 与实际单张/双张间隙；环内/不相交/外席间隙大于 phase50 旧值且 ≥20；6–8 人紧凑档内收且尺度/双卡净距保持；phase50 关键数值与环周数不变。
- 真实 Edge 探针位于 `tmp/phase51-live-ux/probes/`（`baseline_owner.py`、`baseline_matrix.py`、`skill_states.py`、`swap_probe.py`、`regress_probe.py`、`measure51.py`），全部自起 port=0 服务并停止；证据 `tmp/phase51-live-ux/evidence/`，日志 `tmp/phase51-live-ux/logs/`。
