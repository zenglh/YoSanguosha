# UI 原型

`table.html` 是 8 人身份局牌桌的单文件原型，用来确认 UI 设计，**不是实现**。正式 UI 是 `phase19 add-table-ui` 的活。

## 怎么看

```
pnpm dev
# 开 http://localhost:5173/docs/prototype/table.html
```

顶栏五个按钮切换等待态；也可以直接用 URL 参数：

| URL | 看什么 |
|---|---|
| `table.html` | 出牌阶段：选牌 → 点座位选目标 → 托盘「确定」 |
| `table.html?state=jink` | 求闪：只有【闪】可选；司马懿方块上盖 `playing` 框 |
| `table.html?state=peach` | 濒死求桃：看板变红框，阶段条变准备阶段 |
| `table.html?state=nullify` | 无懈可击询问 |
| `table.html?state=discard` | 弃牌阶段：按张数判断「确定」可用 |

## 逐项对齐官方（核对记录）

**尺寸来源统一**：全部取自参照仓库 QSanguosha，再 **×0.8** 作为设计画布（保证 1:1 下字号可读，比例与官方完全一致）。查了两次，第一次漏了手牌卡、勾玉、判定区、阶段条位置这几项。

| 项 | 官方值 | 来源 | 原型（×0.8） |
|---|---|---|---|
| 座位分配（8 人） | `{5,5,1,1,1,6,6}` = 左 2 / 上 3 / 右 2 | `src/ui/roomscene.cpp:901` `regularSeatIndex` | 同 |
| 侧边两列位置 | `AlignVCenter`（竖直居中） | `roomscene.cpp:932` `aligns[5]/[6]` | 同 |
| 对手牌尺寸 | 157×181 | `defaultSkin.layout.json` `photo.normalWidth/Height` | 126×145 |
| 座位间距 | 32 / 32 | `room.photoHDistance` / `photoVDistance` | 26 |
| **手牌卡** | **93×130** | `common.cardNormalWidth/Height` | 74×104 |
| **手牌位置** | **看板横条内、武将卡的右侧**：x = `leftWidth`(164)，y = `normalHeight − cardHeight − 3`（=17） | `src/ui/dashboard.cpp:958-959` | 同（武将卡 131 \| 手牌 1fr \| 托盘 85 并排） |
| 看板高 | 150 | `dashboard.normalHeight` | 120 |
| **体力勾玉** | **23×23** | `dashboard.magatamaSize` | 18×18 |
| **判定区图标** | **28×28**，横排步进 28 | `dashboard.delayedTrickFirstRegion/Step` | 22×22 |
| **装备区** | 名称条 **145×22** | `dashboard.equipImageArea` | 116×18 |
| **阶段条** | 209×20，**锚看板右下** offset `[-100,0]` | `dashboard.phaseArea` | 167×16，托盘左侧 |
| **技能按钮** | 高 26，宽 `[120,58,45]`（1/2/3 个技能三档） | `skillButton.height/width` | 47×21（两技能档） |
| 托盘按钮 | 组 106×150；确定 70×70、取消 70×69、放弃 35×75 | `dashboard.buttonSetSize`；素材实测 | 85×120；56×56 / 56×55 / 28×60 |
| 日志列宽 | **场景宽 × 0.2** | `room.infoPlaneWidthPercentage` | 256px |
| 立绘裁切 | `[65,0,250,289]` → 155×179 | `defaultSkin.image.json:83` | 同比例 |

**按钮语义**也照官方（`roomscene.cpp:657-665`）：确定 → `useSelectedCard()`（出牌）；取消 → 取消选择；放弃 → `onPlayerResponseCard(NULL)`（不响应/结束出牌阶段）。三态素材 `normal/hover/down/disabled` 全部用官方的。

技能按钮素材分四类（与 `skillButton` 的四种字体颜色配置一一对应）：`array` 普通 / `compulsory` 锁定 / `oneoff` 限定 / `proactive` 主动，各 3 档尺寸。

## 与官方仍有差距的地方（有意或未做）

1. **对手方块上没有阶段条**。官方 `defaultSkin.image.json:30-36` 有 `photoPhase0-6`，会把阶段条画在**正在出牌的那个人的方块**上。原型只在自己的看板上显示了阶段条。
2. **没有聊天框**。官方右侧竖列是日志 60% + 聊天 40%（`logBoxHeightPercentage` / `chatBoxHeightPercentage`）。本项目单机，聊天无意义，日志占满整列。
3. **技能按钮放的位置不同**。官方在看板/手牌区一侧，原型临时放在「判定」行右侧——只占位说明有这个东西，位置待定。
4. **身份牌缺图**。`system/roles/` 只有 `lord.png` 与 `unknown.png`（参照仓库是国战版，身份是势力制），**忠臣/反贼/内奸三张图没有**，其他玩家一律显示 `unknown`。
5. **手牌单行横滚**，不换行。官方手牌多到一行放不下时折成两行（`dashboard.cpp:971` 第二行 `y + 1.5 × S_PENDING_OFFSET_Y`），原型只做单行横滚。
6. **信息条的位置是我加的**。官方把体力勾玉锚在看板右下、装备区叠在看板左下并向下溢出（`equipAreas` 的 y 到 183 > 看板高 150）、判定区放在看板之上（`delayedTrickFirstRegion` 的 y = −11）。原型把这几样收进看板上方一条 40px 的信息条里，是为了可读性做的简化。
7. **未做**：椭圆环绕（官方的「上排+左右列」本身就是这个形状）、选将框、暗将、翻面/横置的完整标记、移动端。

## 布局方式：固定逻辑画布 + 整体缩放

**不做流式自适应。** 画布固定 `1280×885`，JS 按视口等比缩放居中：

```js
const s = Math.min(innerWidth / 1280, innerHeight / 885);
```

与参照仓库同思路——`room.minimumSceneSize = [1130, 650]`，`roomscene` 按固定 scene 尺寸绘制再整体缩放。

**为什么不用 clamp 公式**（试过三版，全行不通）：700px 高时方块被 flex 压缩、溢出压住看板（`div.art ∩ div.gcard = 70×69px`）；改固定底栏后底栏压住手牌（`div.c ∩ button#确定 = 58×29px`）；公式算准后 1366×768 笔记本上操作行又滚出屏。根因是**用流体公式硬撑一个装不下的布局，必然在某处产生重叠或裁切**。

等比缩放有个关键性质：**均匀缩放不改变元素间重叠关系**——缩放比 1 下验证 0 重叠，任何视口都成立。流式方案没有这个性质，每个尺寸都得单独验。

代价：视口宽高比与 1280:885 差得远时左右留黑边。

## 两个自检入口

```
table.html?debug=overlap      重叠自检：所有可见元素包围盒两两求交，结果写成 <pre id="overlapReport">
table.html?debug=interaction  交互自检：程序化走「选牌 → 选目标 → 确定」，每步报告状态
```

无头模式下配合 `--dump-dom` 取结果（`docs/prototype/` 无脚本，命令示例）：

```bash
chrome --headless=new --window-size=1440,900 --virtual-time-budget=4000 \
  --dump-dom "http://localhost:5173/docs/prototype/table.html?debug=overlap"
```

`sameTile` 内的 `.frame` 与方块自身的交汇是**刻意**的（状态框本来就套在方块上），自检里已排除。

⚠ 无头模式的坑：`--window-size=1280,800` 的实际视口只有 **1254×700**（headless 扣掉窗口装饰）。按窗口尺寸判断"在 800px 高下没问题"会误判——必须看报告里 `视口` 那一行。

## 已核实 / 未核实

- **已核实（重叠自检 0 处 + 按钮可达）**：7 种视口 —— 1894×980 / 1574×800 / 1414×800 / **1340×668（1366×768 笔记本）** / 1254×700 / 1254×620 / 1126×600。每种都是「重叠 0 处」且「确定钮完整可见」。缩放比 0.678–1.107。
- **已核实（交互链路）**：`?debug=interaction` 程序化走通「选牌 → 6 个可点目标 → 选目标 → 确定可用（disabled=false）→ 点确定 → 出牌区出现 1 张、已选清空」。这是**程序化点击**，不是目测。
- **已核实（截图）**：8 人座位分配、五个状态的渲染（阶段条切换、状态框、可选牌置灰、看板边框变色、倒计时）。
- **未核实**：真实鼠标/触控路径（hover、拖拽选牌、连点）—— 程序化 `.click()` 覆盖不到。Tabbit Browser 的 CLI 注册失效（`CLI_REGISTRATION_UNAVAILABLE`），真机自动化暂时用不了。
- **未验证宽度**：视口宽 < 900px 未测（本期不做移动端）。

## 素材

### 怎么重建 `assets/`

无脚本，按下面的源目录从 `D:\GitRepository\QSanguosha\image` 再拷一次（只复制、不改图——CC BY-NC-ND 禁止演绎）：

| 目标 | 源 |
|---|---|
| `card/` | `card/<objectName>.png` |
| `equip/` | `equips/<objectName>.png`（装备名称条 145×22） |
| `general/` | `generals/card/<pinyin>.jpg` |
| `full/` | `fullskin/generals/full/<pinyin>.png` |
| `kingdom/` `role/` `hp/` `phase/` `suit/` | `kingdom/icon/`、`system/roles/`、`system/magatamas/`、`system/phase/`、`system/cardsuit/` |
| `delay/` | `icon/{indulgence,lightning}.png` |
| `handcard/` | `fullskin/system/handcard/` |
| `frame/` | `system/frame/{playing,responding,sos}.png` |
| `platter/` | `system/button/platter/`（含 bg.png 与三钮四态） |
| `skill/` | `system/button/skill/`（四类 × 三档尺寸） |
| `system/` | `system/card-back.png`、`system/chain.png`、`fullskin/system/photo-back.png` |

`assets/` 是从参照仓库拷来的素材副本，**不入 git**（CC BY-NC-ND，见 `NOTICE`）。含：卡牌 26 种、装备名称条 11、武将立绘/卡 8、势力 5、身份 2、勾玉、阶段条 7、花色 4、延时锦囊图标、牌背、托盘（含三钮四态）、技能按钮（四类各三档）。
