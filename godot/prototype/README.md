# 三国杀 · Godot 4.8 2.5D 牌桌原型

隔离的视觉与交互原型。Godot 4.8（Forward+ / Vulkan）把现有 Web 版真实卡牌、装备、判定牌、武将素材放进有透视、光影、景深和厚度的 3D 牌桌；**R3 起右侧保留 Web 风格的日志面板**，左侧 1228px 为牌桌。**不是游戏实现**：无规则引擎、无联网，全部为 mock 展示；未改 `src/`、`package.json`、`openspec/`。

完整调研/接入建议/R2/R3 变更记录见 [`REPORT.md`](REPORT.md)。目录约定见 [`CLAUDE.md`](CLAUDE.md)。

## 运行

```bash
# 一次性：原样复制 24 个本地素材副本（约 3.6 MiB，CC BY-NC-ND，不入 git）
node godot/prototype/tools/sync-assets.mjs

# Git Bash
GODOT="/d/Program Files/Godot_v4.8/Godot_v4.8-stable_win64.exe"
"$GODOT" --path "$(cygpath -w "$PWD/godot/prototype")" --resolution 1600x900
```

PowerShell：`& 'D:\Program Files\Godot_v4.8\Godot_v4.8-stable_win64.exe' --path 'D:\workspaces\agentcode\202605-sanguosha\godot\prototype' --resolution 1600x900`。编辑器打开用同路径加 `--editor`，或项目管理器导入 `godot/prototype/project.godot`。

## 操作

| 输入 | 效果 |
|---|---|
| 悬停任意手牌 | 上浮、前移、轻微放大，暖白描边光与桌面暖光 |
| 左键手牌 | 选中；抬起、放大、金色描边，原选中牌取消 |
| **右键已选中且正面朝上的手牌** | **确认出牌**（mock）：牌飞入中央出牌区悬浮展示，手牌 6→5 平滑居中；右侧日志末尾追加 `你 使用了【无中生有】` 并滚到底；3 秒后自动复位，或点击任意处/`R`/`Esc`/空格立即复位。自动/点击复位保留日志；`重置牌桌`恢复初始日志 |
| 右键未选中/背面牌/翻面中/其他区域 | 不确认、不选中、不翻面；非 `use-card` 不触发 |
| 再左键已选中牌 | 翻面动画/翻回；翻回正面后才能右键确认 |
| `F` / 空格 | 翻悬停牌，无悬停则翻选中牌 |
| 左键空白 / `Esc` | 取消选中 |
| `L` / 右上「换个布局」 | 6 张宽扇 → 4 张舒展 → 3 张聚扇 → 6 张；三档均保留日志面板布局 |
| `R` / 右上「重置牌桌」 | 回到默认 6 张、全部正面、无选中、清空提示、恢复静态示例牌、**恢复初始 24 条日志** |
| 悬停自己/对手武将立牌 | 信息卡：名称、势力、体力、技能描述（曹操主公显示护驾） |
| 悬停自己/对手装备牌、自己空槽、判定牌 | 信息卡：牌名/槽位/所属/真实效果；兵粮寸断带「程序占位牌面」 |
| 悬停**对手扇形手牌背面** | 信息卡「手牌 N 张 · 对手 XX · 扇形牌背（mock）」，牌背金边描边光 |
| 滚轮悬停日志面板 | 滚动日志；新日志自动滚到底（`scroll_following`），标题「日志」+ MOCK 标记 |

## 画面布局（R3）

- **逻辑 1600×900**：左侧 `x=0..1228` 为牌桌与 HUD；右侧 `x=1240..1588` 固定宽 **348px** 日志面板，间隔 12px。`canvas_items` 拉伸，1280×720 等比缩放无重叠（见 `table_1280x720.png`）。
- **相机**：R3 将相机沿视线拉远约 1.33× 并右移 pan（`CAM_BASE_POS=(1.98,8.237,11.837)`，`CAM_TARGET=(1.98,.97,.25)`），DOF 重新调到手牌~11.2、托盘~12.2、立牌~15.6 全清晰。全部 3D 主体投影在 x≤~1180、y~150..740，不进日志面板。
- **自己的赵云立牌（#1）**：移到**左下角**，局部坐标 `pos=(-4.0,0,2.7)`、`scale=.62`；底部与手牌扇底沿基本齐平，右侧距最左「杀」明显留白；真实 `full/zhaoyun.png`、金框图版、底座光环保留，名牌字号放大可读，仍可射线悬停看武将信息。
- **对手叠牌（#2）**：不再有独立货架/托盘/空槽。每个对手的判定/装备/手牌都是 `Seat3D` 根节点下的迷你 Card3D，继承站位的缩放/yaw/光照，真实厚度、投影与悬停金色描边光：
  - **判定牌 → 头顶上边缘**：本地 `y≈2.67`（框顶 `2.50`）前层 `z≈.205+`，下半压在框顶/头顶上、上半探出；多张横向排开且略重叠、轻微扇形旋转、z 递增分层。曹操两张【闪电】【乐不思蜀】示范多张；诸葛亮头顶【乐不思蜀】；周瑜头顶程序占位【兵粮寸断】。
  - **装备牌 → 左下角前方**：本地 `x≈-.55,y≈.5,z≈.205+`，斜向轻扇形压在肖像左下角；曹操两张【麒麟弓】【仁王盾】略重叠；诸葛亮一张【雌雄双股剑】；周瑜一张【贯石斧】。无装备则无节点，无空槽模型。
  - **手背扇形 → 右下角前方**：本地围绕 `x≈.58,y≈.42,z≈.22+` 排列，真实 `system/card-back.png`（正反两面同牌背材质），10° 步进扇开、金边厚度、静态提亮；张数为 mock：诸葛亮 **4**、曹操 **3**、周瑜 **5**。扇形右侧有小号金色「4 张 / 3 张 / 5 张」角标，牌背本身也按金边可分张计数；悬停任一张显示「手牌 N 张」。不遮名牌/判定/装备。
  - 信息拾取：`_ray_hits_obb` 现在正确按目标 `center` 偏移；`_pick_info_target_from_ray` 让非 general 的叠牌优先于立牌包围盒，因此叠在肖像上的牌不会被立牌抢走 hover。
- **自己的装备区/判定区（保留 R2）**：右下暖金「装备区」托盘（青釭剑/八卦阵/+1 马空槽/赤兔）与紫色「判定区」（乐不思蜀 + 兵粮寸断程序占位）；牌堆左移 `DECK_POS.x=4.28` 避开紫色托盘；全部在日志面板左侧。
- **手牌扇**：底部居中 6/4/3 张真实牌面、悬停/选中/翻面/确认飞行同 R2，验证飞行、重排、复位无回归。
- **日志面板（R3 补充）**：`hud.gd` 构建 `LogPanel`（深褐黑底 + 细金边圆角 + 阴影），标题「日志」+ 右侧小标 `MOCK · 实时追加`，分隔线，下为 `RichTextLabel`（BBCode、20px、行距10、自动滚底、可滚动、自定义暗金滚动条）。颜色：回合/系统金 `#d6ad62/#c7a96d`、阶段灰 `#a99c88`、判定黄 `#e0ca82`、技能蓝 `#9cc8ff`、伤害珊瑚 `#ff9b8a`、己方动作象牙 `#e6dac6`、对手动作暖橙 `#f0c99b`。初始 **24 条** mock 日志（`MockData.MOCK_LOG_ENTRIES`），含回合分隔、判定阶段/结果、摸牌、出牌、技能【龙胆】【奸雄】【观星】、装备、弃牌、响应；不实现复制/导出/节奏按钮。
- **HUD**：`HudRoot` 固定为 1228×900，标题/状态/按钮/快捷键/底部提示/渐变与悬停卡只在牌桌区；信息卡宽度392、顶部约147，底边安全线500避让手牌；右侧自动左翻/下部上翻，不拦截鼠标。

## 命令行 / 截图 / 自检

```bash
GODOT="/d/Program Files/Godot_v4.8/Godot_v4.8-stable_win64_console.exe"
PROTO="$(cygpath -w "$PWD/godot/prototype")"

"$GODOT" --headless --path "$PROTO" -- --selftest          # 175 checks / 0 failed，约十几秒
"$GODOT" --headless --path "$PROTO" --quit-after 2
"$GODOT" --headless --editor --quit --path "$PROTO"
"$GODOT" --path "$PROTO" --resolution 1600x900 -- --shot=res://screenshots/table.png --demo=default
```

`--shot` 默认 1.9 秒后保存 viewport PNG 退出；`--shot-delay=` 可调。`--demo=`：`default`、`logpanel`、`hover`、`select`、`flip`、`play`（+`--shot-delay=0.30` 抓飞行中）、`layout2`、`layout3`、`tooltip:<key>`。信息 key：`general:<you|zhugeliang|caocao|zhouyu>`、`equipment:<player>:<slot>`、`slot:you:defensiveHorse`、`judgment:<player>:<card_id>`、`hand:<player>:<index>`；例：`tooltip:general:caocao`、`tooltip:hand:caocao:0`、`tooltip:judgment:caocao:lightning`、`tooltip:judgment:you:supply_shortage`。

### 自检覆盖（175 checks）

- 内容/素材：手牌 6、布局 6/4/3、牌背、7 手牌面、4 立绘、10 装备面、乐/闪电真实判定图、兵粮占位纹理。
- **#1 自己武将**：屏幕投影胸像在左下（约 x137,y627）、脚部 y~707 与手牌底对齐、胸像在心牌左侧>160px；底部坐标/缩放常量；从相机到胸像射线命中 `general:you`。
- **#2 对手叠牌**：无 `EquipRack_/JudgmentRack_` 旧节点；三对手 `JudgmentOverlay_/EquipOverlay_/HandFan_` 为对应 `Seat_*` 子节点；判定数匹配 mock 且本地 y>2.5/z>0.18；装备字典只含已装备真实卡且本地 x<-.2,y∈(0,1),z>.18，无空槽；曹操两判定/两装备 x 递增且间距<牌宽（略层叠）、z 递增；周瑜占位牌文字层5；拾取测试覆盖所有叠放装备/判定/手牌背面中心全部命中对应 key，并且 four general 胸像中心仍命中 general。
- **#3 手牌背面**：数量=4/3/5；每张 `_face_mat`/`_back_mat` 贴图均为 `system/card-back.png`；位置右下 z前；`HandCountTag` 文本「4 张/3 张/5 张」；tooltip 显示「手牌 N 张」并描边光抬起衰减。
- **日志面板**：`LogPanel` 存在可见、宽348∈[340,380]、高876、x1240 在 HUD 1228 右≥10px 且不出1600；初始24条∈[15,25]；BBCode 含回合/技能/判定/伤害四种色；含回合/判定/摸牌/出牌/使用/技能/弃牌/判定结果等关键词；`scroll_active=true`、`scroll_following=true`、真实滚动条 max≈1493>page≈796 且初始停底部；鼠标过滤为 STOP 可滚轮；全部注册3D目标投影 x最大~1133<1240；右键确认后行数24→25、纯文本末尾为 `你 使用了【无中生有】`、滚动仍停底部；自动复位保留日志25行，再确认→26行，点击复位仍26行；`reset_table()` 恢复24行初始文本（末尾「电脑1 的回合结束」）并滚到底。
- 回归：悬停/选中/翻面/防抖/切换选中/F翻键；右键未选中/背面不确认不追加日志；正面选中确认飞行展示、手牌6→5重排、HUD状态提示、约3秒自动复位、点击复位；三档布局与按钮、重置清脏状态、tooltip 尺寸/边界/隐藏。
- 真实 OS 鼠标未自动化（CUA 本轮未用）；`--demo` 直接调用同一右键/悬停函数出图。

## 最终截图（`godot/prototype/screenshots/`，1600×900 除注明外）

| 文件 | 内容 |
|---|---|
| `table.png` | **默认总览**：自己赵云左下角、三对手叠牌+扇形手背、右侧日志面板 24 条 |
| `demo_log_panel.png` | `--demo=logpanel` 同屏日志面板+牌桌（与默认同构图独立截图） |
| `table_1280x720.png` | 1280×720 拉伸验证，等比缩放无重叠、日志可读 |
| `demo_play_confirm.png` | 右键确认出牌后：手牌5居中、牌悬浮出牌区、日志底部新增「你 使用了【无中生有】」 |
| `demo_play_flight.png` | 确认出牌飞行途中 |
| `demo_tooltip_general_caocao.png` / `demo_tooltip_general_zhaoyun.png` | 对手/自己武将悬停 |
| `demo_tooltip_equip_caocao.png` / `demo_tooltip_equip_own.png` | 叠放对手装备/自己装备悬停 |
| `demo_tooltip_judgment_enemy.png` | 曹操头顶【闪电】悬停 |
| `demo_tooltip_judgment_own.png` | 自己判定区【兵粮寸断】占位悬停 |
| `demo_tooltip_hand_caocao.png` | 曹操右下扇形手背悬停「手牌 3 张」 |
| `demo_hover.png` `demo_select.png` `demo_flip.png` `demo_flip_mid.png` `demo_layout2.png` `demo_layout3.png` | R2 手牌交互截图全部在新布局/日志面板下重拍 |

`screenshots/` 已整目录忽略；其中 `iter*.png`、`r3_*.png` 是调参中间物，保留未删，不属于交付集。

## 文件结构（仅 R3 修改/职责）

```
godot/prototype/
├─ scripts/main.gd       相机/DOF、OWN_SEAT、对手叠牌与手背构建、拾取优先级/OBB center、日志 hook/重置、selftest
├─ scripts/mock_data.gd  MOCK_LOADOUTS(4/3/5 手牌、对手装备判定新分配)、24条 MOCK_LOG_ENTRIES、tooltip_for_hand
├─ scripts/card3d.gd     set_gilded_edge（手背金边）；原有双面/光晕/free_mode/文字层保留
├─ scripts/seat3d.gd     名牌 pixel_size .00162→.00192；悬停聚焦保留
├─ scripts/hud.gd        固定1228 HUD、348 日志面板/RichTextLabel/颜色/滚动/追加重置、tooltip 紧凑与安全线500
├─ shaders/*.gdshader    zone_plate 仅供自己装备/判定托盘；对手不再使用
├─ tools/sync-assets.mjs 仍 24 个原样副本（本轮无新增素材）
└─ assets/ screenshots/  【已忽略】本地生成物
```

## 已知局限

- 仍是静态 mock：装备/判定/手牌数/日志均手选展示，不参与规则结算；曹操两张判定/各对手手牌数与日志非同一局真实回放。日志初始行中已有「你 使用了【无中生有】」，追加验证用行数与末尾内容区分。
- 手背扇形为深色牌背缩小显示，靠金边/重复标志/张数角标计数；极小屏（<1280×720）未验，建议 ≥1280×720。
- 3D 场景为给日志面板让位整体缩小约 25%，手牌与立牌比 R2 小；自己立牌在左下更小但名牌已加大。日志面板固定宽，不支持折叠/复制导出/节奏控制（按需求不做）。
- 其他同 R2：Windows 系统字体、Intel Arc Vulkan 调光、兵粮寸断程序占位、真实指针未自动化、素材 CC BY-NC-ND 仅本地副本。


## R4 最终补充（现行，覆盖上文旧条数/旧判定摆放）

- **素材**：`tools/sync-assets.mjs` 新增 `big-card/Spear.png → cards/Spear.png`，清单 24→25，`Copied 25 files (3710 KiB)`，仍逐字节原样副本。自己的武器 mock 改为 **丈八蛇矛 Spear**；防具八卦阵、赤兔(-1马)、+1马空槽保留。
- **判定牌横置90°平铺**（Owner 澄清：牌本身横过来，不是竖着并排）：判定 Card3D `rotation_degrees.z=-90°`，长边水平。对手头顶 spacing 1.02（旋转占宽0.815，local gap≈0.205），曹操两张中心±0.51、同y/z、居中、投影约73×50/70×49px、屏幕间隔约14px；诸葛亮/周瑜单张居中。自己右下托盘加宽1.24→1.62、spacing0.80（旋转占宽0.618，gap≈0.182），两张中心±0.40，投影约68×43px、间隔约16px，仍在紫框内。OBB/拾取随节点旋转仍命中并显示 tooltip；装备/手牌方向不变。
- **玩家技能按钮【龙胆】在手牌左侧**：HUD 矩形 `(28,448)..(232,500)`，204×52；手牌最左投影约260.8，按钮右232留约29px；在左下赵云立牌上方、日志面板外，1280×720等比无重叠。idle「龙胆   Q」深色金边；悬停复用信息卡（技能名+描述+操作）。点击按钮或 `Q` → armed「龙胆 · 选牌」亮金：全部手牌暖橙描边光、赵云立牌/底座提亮、状态「龙胆 · 待选牌」、底部“请选择一张手牌”；左键任一手牌 → used「龙胆 · 已发动」绿色，选中牌保留暖光，日志追加蓝色 `你 发动了【龙胆】，将【杀】当【闪】使用（mock）`（闪反向/其他牌通用mock文案）。待选时右键/Esc 取消；已发动 Esc 清高亮、再点/Q重新待选；重置恢复 idle/清高亮/初始日志；换布局清技能状态但保留已追加日志。技能数据在 `mock_data.gd` 赵云 skills(id=longdan)，`tooltip_for_skill` 派生。
- **主动武器【丈八蛇矛】mock**：tooltip 显示牌面效果 +「主动使用（mock）」段。左键点自己装备区的丈八蛇矛 → 武器待选：武器牌金色高亮(glow target .84)、状态「丈八蛇矛 · 选牌 n/2」、底部“请选择 2 张手牌当【杀】使用…还需选 x 张”。左键点手牌切换选中（最多2张，再点取消重选）；只选1张右键不触发/不写日志；选满2张右键确认 → 两张牌脱离手牌、并排飞入出牌区悬浮（约3秒，点击可提前复位），手牌6→4自动居中重排，日志追加蓝色 `你 发动【丈八蛇矛】，将两张手牌当【杀】使用`，武器高亮/选牌/状态立即复位。Esc 或再点武器取消；未点武器时左键选牌/右键确认出牌原流程不受影响；自动/点击复位保留日志，重置恢复初始24条与武器 idle。
- **demo**：`skill_armed|skill_used|weapon_armed|weapon_one|weapon_used|tooltip:skill:longdan`。最终截图新增 `demo_skill_armed.png`、`demo_skill_used.png`、`demo_weapon_armed.png`、`demo_weapon_one.png`、`demo_weapon_used.png`、`demo_tooltip_skill_longdan.png`；`demo_tooltip_equip_own.png` 为丈八蛇矛含主动说明；`table.png`、`table_1280x720.png` 及所有旧 demo 均按横置判定+左侧技能按钮重拍。
- **自检现为 230 checks / 0 failed**（R4 新增横置角度/旋转占宽不重叠/投影宽高；技能按钮左侧、tooltip、armed/used/取消/重置/日志；武器进入待选、1张不触发、2张右键确认、双卡飞行、手牌6→4、日志追加滚动、取消/重置）。根 lint/build/test 仍全过。
- R4 中间调参截图 `r4_*.png` 保留未删，不属于交付集。
