# Design

## 1. 复现与根因（owner 截图）

- 原图 2880×1462。像素测量：暗色整卡内容宽 276px、四张中心间距 328px；日志边界物理 x≈2336（19vw）。在真实 Edge 产品构建以 CSS 1600×812、`deviceScaleFactor=1.8`（物理 2880×1462）复现：seats 内容宽 278px、pitch 338px、日志边界吻合，确认 owner 条件为 **1600×812 CSS / DPR 1.8**，而非 1920×975 / 1.5。phase49 在该视口命中 `--max-height:990` compact 档。
- 手牌裁切：旧 `.hand` padding-top 9px + `overflow-y:hidden`；`.c.selectable:hover` translateY(-8px)，`.c.selected` -11px。真实 seed1 五人对局等待「无懈可击」响应：`.hand` top=640.6，选中卡 border box top=641.6，选中外环外扩约3.6px → 可见顶≈638.0 < 640.6，被裁约2.6px；焦点环外扩6px 在静态/上浮各态都会越顶；左右 padding仅4px也裁焦点环。
- 比例：旧 compact 对手/自将 168×237.3、牌堆背仅38×53、出牌展示56×78；roomy 更到214×304。布局只有顶排/两排横列，无环周坐标。

## 2. 纯布局单源

`layoutTableStage(opponentCount,stageWidth,stageHeight)` 输出完整 `TableStageLayout`（tier/各图幅宽高/手牌安全区/中央带/牌堆带/`ring[]`）。`tier` 由舞台宽：≥900 fluid、620–899 dense、<620 narrow。`applyStageLayout` 把数值写到 `.table.style --p50-*` 与 `--m3-bb/--m3-bh` 参数（m3-bh 仍由 `--m3-lines` 动态增长），并给每个 `.tile` 写 `--p50-tile-x/y`、`data-ring-slot/index/compact`；`ResizeObserver(stage)` 只更新同一组数值，不重建节点、不动 ARIA/焦点/计时/协议。`orderFrom` 的对手顺序直接映射 `ring[index]`，所以标记/身份/技能对应关系与座次/行动顺序零改。

### 尺度表（CSS px，N=4 单张出牌）

| 视口 | tier | 对手/自将宽×高 | 牌堆宽×高 | 单张出牌宽×高 | 手牌宽 | 自栏高 |
|---|---|---|---|---|---|---|
| 2560×1440 | fluid ultra | 196×277.9 | 196×274.0 | 224×314.7 | 132 | 292 |
| 1920×1080 | fluid | 176×248.9 | 176×246.0 | 196×275.4 | 119 | 262.9 |
| 1920×975 | fluid | 176×248.9 | 176×246.0 | 196×275.4 | 115 | 262.9 |
| 1600×1000 | fluid | 144×202.5 | 144×201.3 | 178×250.1 | 97 | 216.5 |
| 1600×900 | fluid | 144×202.5 | 144×201.3 | 178×250.1 | 97 | 216.5 |
| 1600×812 owner | fluid | 144×202.5 | 144×201.3 | 178×250.1 | 96 | 216.5 |
| 1366×768 | fluid | 126×176.4 | 126×176.1 | 152×213.6 | 94 | 206.8 |
| 1280×785 | fluid | 126×176.4 | 126×176.1 | 146×205.1 | 94 | 206.8 |
| 1280×720 | fluid | 126×176.4 | 126×176.1 | 146×205.1 | 94 | 206.8 |
| 1024×640 | dense | 118×164.8 | 118×164.9 | 110×154.6 | 72 | 175.8 |
| 800×600 | narrow | 118×164.8 | 82×114.6 | 80×112.4 | 70 | 190 |

- 图幅宽度 `clamp(min(舞台宽×0.111, 高×0.22), 126, cap)`；常规 cap176，超宽（舞台≥2100）cap196 且更宽不再增长。出牌 `0.1375/0.285`，cap同样分196/224。出牌始终是桌面档最大；dense/narrow 受高度约束同量级且显著大于旧56px。
- 牌堆 fluid/dense 等于座位宽；narrow 82（约座位69%，但比旧38宽翻倍多）。narrow 82 让牌背底≤约349，提示条可单行横跨两翼下方而不被挤成竖排。
- 对手占位高度 fluid 预留原版整卡+姓名行+可选装备行（`tileMaxH`）防后期装备扩高撞环；实际无装备时更矮。装备改原版整牌26px宽叠左下，不扩占位。

## 3. 环周轨道

- fluid/dense 四对手（5人局）：`[side-low 左外, top 左上内列, top 右上内列, side-low 右外]`。外列 x=sideMargin；内列 x=pileInset=sideMargin+对手宽+gap（正好在两翼牌堆同列上方）。owner1600×812：`(23,283.5) (179,58) (973,58) (1129,283.5)`，牌堆 x179..323 / 973..1117 在顶排座位正下方，出牌主角 x约559..737 在环心；自己左下 x18,y604.5。
- N=1：上右内列；N=2：左右上内列；N=3：左下、顶中、右下；N=5/6/7：外低两张 + 顶排 3/4/5 张（在内外列之间等距；dense/fluid 顶中席标 `top-center`）。7 对手在 fluid 较窄舞台（900）逐像素收图幅保顶排最小间隙≥8，仍≥112。
- dense 5–7 对手（6–8人）与 narrow 同样改用 96 宽紧凑对手：顶排 count-2 席沿外括号等距（3/4/5），外低两席同列向下错层；低位席判定纸带移本卡名签下方（dense/narrow 的 `[data-ring-compact][data-ring-slot=side-low]`），不向上伸进顶排座位。dense/narrow 自将仍118，dense 牌堆118、narrow 牌堆82。
- 中央带：自由型（N=0,1,2,4）出牌主角尽量与牌堆同轴居中，受底边提示条上方约束；遮挡型（N=3,5,6,7）出牌/标题/判定在顶排下方区域居中，主角宽度按可用高度上限收小（owner N5-7 133×186.9；1920×975 170×238.9），仍同量级。标题在 narrow 下移到顶排下方避免压座位。
- 牌堆两翼容器 `top=pilesTop`、`bottom=pilesBottomOffset`，与环周座位/出牌面矩形的无交集由纯测试穷举 N=1..7×11视口断言。

## 4. 手牌安全区

- `.hand` padding-top ≥ |选中上浮|+6（焦点 outline 3+offset3）：fluid18、dense/narrow16；选中 translateY -6、hover -4；左右 padding 8（narrow 6）容纳焦点外环；底部4/2。自栏高 = max(自将整卡+14 / 手牌内容高+表头+底距) 或 narrow 固定190，保证内容从安全顶开始前不被上一层顶条/底边裁。
- 真实 owner 态：hand top632.4、bottom805（视口812）；未选卡 top650.4/bottom801；键盘 Tab 聚焦第一张手牌 outline solid 3px rgb(35,106,130)、offset3px，外扩6px后左右/top 均在 hand 内；Enter 选中后 rect top644.4（-6px）outline仍完整，截图 `after-owner-keyboard-selected.png`；鼠标选中同样 rect644.4..795，环外扩3.6px后 visual top≈640.8 ≥hand top632.4。hover前/后 rect 与截图 `after-owner-hover.png`；无半张牌只露下半。

## 5. 多牌展示

- `syncCenter` 按现有 `view.played`（feed）渲染并在 `>=2` 时给 `.playzone` 加 `.multi`，不新增历史。
- fluid/dense `.multi .pc` 列式：牌面宽 `--p50-play-multi-w`、高同比例；纸签在下居中 max-width180/110，垂直预留42/36px 已计入纯函数。owner：单张178，双张目标各145×203.7（宽+高均按环内可用空间算，进场动画中途实测首张145×203.7、次张136.5×191.7仍在缩放）；2560空间足可224；dense双张90×126.5；narrow保持单张80×112.4两列并排、纸签在侧 max-width78，处于外低席之间。截图瞬态牌面可能小于静态目标，静态实测已收敛的178×250.1见 owner-after.json 的 idle/selected（无懈可击）。
- 真实自然对局证据：owner视口三场景——`dyn-owner-multi-seed1.png`（电脑1 对电脑2 杀 + 响应闪 两张并列+纸签）、`dyn-owner-aoe-seed45.png`（南蛮入侵单张多目标标签「你对电脑1、电脑2、电脑3、电脑4」）、`dyn-owner-equip-seed1.png`（大宛出牌）+ `dyn-owner-single-seed1.png`；全部 issues=[]、健康空。

## 6. 边界与保留

- 牌堆数字「牌堆 N/弃牌 N」与真实弃牌顶牌：协议 `ViewerState` 仅 turnSeat/players/hand/viewerAttackRange，`GameEvent` 不携带 draw/discard 计数或弃牌堆内容，客户端无权威来源；守「不改协议/服务端」硬约束，只用原版牌背与「牌堆/弃牌」纸签，不显示伪造数字/顶牌，列为后续需协议扩展才能做的保留项。
- 6-8人窄屏紧凑档对手96宽/姓名身份字号收一号/序号隐藏；牌堆仍可见；只真机验证初始与待答布局、可点与猜标，不声称长局多装备/判定复杂状态全部实测。
- 其它 phase49 保留边界沿用：泛用choice/观星等真实种子未逐个重跑；HUD回复/濒死等不重拍；未知浏览器/读屏/触屏/真人验收未做。
