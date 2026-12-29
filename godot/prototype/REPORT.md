# Godot 4.8 2.5D 牌桌实践报告

日期：2026-12-29。范围：只读调研现有 Web 项目 + 在 `godot/prototype/` 新增隔离原型。现有 `src/`、`package.json`、`openspec/`、根 `CLAUDE.md` 未改；未 commit、未 push、未装任何依赖。

> **R2 说明（2026-12-29 同日追加）**：第一、二节是 R1 基线调研与交付记录；Owner 反馈后已完成 R2 迭代，现行文件清单、素材数、交互、截图与验证以第三节为准。R2：素材副本 11→24、手写源文件 13→15（新增 `scripts/mock_data.gd`、`shaders/zone_plate.gdshader`）、selftest 41→147 checks、交付截图 7→15 张。


## 一、只读调研结论

### 1. 技术栈

- 纯前端单机。`package.json` 无任何运行时依赖，devDependencies 只有构建/检查工具：`vite ^8.3.4`、`typescript ^6.0.3`、`vitest ^5.0.3`、`eslint ^10.12.0`、`typescript-eslint ^8.71.1`、`@eslint/js ^10.0.1`、`globals ^17.13.0`、`@fission-ai/openspec ^2.2.0`。
- 没有 React/Vue 等框架，没有 Pixi/Phaser/Three.js/WebGL/Canvas 渲染。界面是原生 DOM + CSS + 一小块 SVG 箭头层。
- 命令：`pnpm dev`（Vite）、`pnpm build`（`tsc --noEmit && vite build`）、`pnpm test`（`vitest run`，node 环境）、`pnpm lint`（`eslint .`，flat config 强制引擎边界）。
- 根目录没有 `README.md`；文档约定读的是 `docs/README.md` 与 `docs/prototype/README.md`，最高规则是根 `CLAUDE.md`。

### 2. 目录与职责

| 目录 | 事实 |
|---|---|
| `index.html` → `src/web/main.ts` | 唯一入口；`#stage` 挂载点 |
| `src/engine/` | 纯 TS 核心：`room.ts`（`Room` 在 :87，构造函数 :160，`addPlayer` :170，`notify` :574）、`agent.ts`、`presenter.ts`、`player.ts`、`phase.ts`、`play-phase.ts`、`card-use.ts`、`settlement.ts`、`damage.ts`、`dying.ts`、`judge.ts`、`identity.ts`、`session.ts`，以及按批次拆的 `general-skills.ts`、`batch6/7/8-skills.ts`、`active-skills.ts`、`lord-skills.ts`、`equipment-skills.ts` 等。零浏览器 API、禁 `Math.random`，随机只走 `room.rng`，由 `eslint.config.js` 强制 |
| `src/ai/` | `ai-agent.ts`（约 1876 行）。与人类共用 `Agent` 接口，只读引擎状态 |
| `src/web/` | `main.ts`（开局装配、通知→视图、日志）、`table.ts`（DOM 渲染骨架 + 增量 `sync`）、`human-agent.ts`、`request.ts`、`answer.ts`、`selection.ts`、`log.ts`、`names.ts`、`pace.ts`、`stage.ts`、`seed.ts`、`style.css` |
| `src/data/*.json` | 手写权威数据：`cards.json` 108、`generals.json` 51、`skills.json` 85、`equips.json` 17、`virtual-cards.json` 3 条虚拟军争牌元数据。入 git |
| `public/assets/` | 生成物，不入 git，由 `scripts/sync-assets.mjs` 从 `D:\GitRepository\QSanguosha\image` 只复制不处理 |
| `openspec/`、`docs/`、`tests/`、`tmp/` | 规范与决策、单测/集成/自对弈、临时产出（`tmp/*` 忽略） |

### 3. 规则引擎与“房间协议”的位置

- 开局：`src/web/main.ts:312` `new Room({ seed, presenter })`；`:314` `new HumanAgent(...)`；`:348` `new AiAgent({ delayMs: 650 })`；`:442` `table.mount(room.players, human)`；`:931` `startSession(room, players)`。`src/engine/session.ts` 负责装牌堆、分身份、选将、发牌、起跑。
- **不存在网络协议**。没有 WebSocket、HTTP API、服务端、序列化 DTO 或回放消息格式。`grep` `WebSocket|fetch(|XMLHttpRequest` 在 `src/web/*.ts`、`src/engine/*.ts` 无业务命中。这是浏览器内同一进程、同一事件循环里的 TypeScript 对象调用。
- 两套进程内接口就是事实上的“协议面”：
  - **引擎 → 玩家（拉取决策）**：`src/engine/agent.ts:211` `interface Agent`。全是 `Promise`：`askForCard`、`askForUseCard`、可选 `askForPlayAction` / `askForCards` / `askForPlayersChosen` / `askForGuanxing`、`askForChoice`、`askForPlayerChosen`、`askForSkillInvoke`、`askForDiscard`、`askForCardChosen`。请求里直接带 `Player`、`Card` 实例、候选集 `CardCandidate[]`、`pattern` 等。人类由 `HumanAgent` 把询问变成 DOM 交互；AI 直接算答案；Room 不区分人机。
  - **引擎 → 表现层（推送通知）**：`src/engine/presenter.ts:99` `interface Presenter { onNotify(type, payload) }`，`Notify` 枚举约 50 种（`GameStart`、`TurnStart`、`PhaseChanged`、`CardsDrawn`、`CardUsed`、`CardAsked`、`CardResponded`、`DiscardAsked`、`SkillUsed`、`DamageTaken`、`HpRecovered`、`DyingEntered`、`JudgeFinished`、`Died`、`GameOver` 等）。引擎 `await presenter.onNotify`，Web 端故意在回调里按 `src/web/pace.ts` 的 `HOLD_MS` 慢/快档停 0.2–1.3 s 来等动画；`payload` 同样是带 `Player`/`Card` 引用的对象，部分含隐藏信息，日志由 `src/web/log.ts` 脱敏。
- AI 与随机：`room.rng` 确定性，同种子同结果；这些对局逻辑全部是 TypeScript。

### 4. 前端渲染方式

- `src/web/table.ts:166` `class Table` 在 `mount()`（:206）一次建 DOM 骨架，`sync(human, view)`（:329）原地改节点/类名/属性，不整树重建。手牌、座位、看板、按钮、牌堆都是定位的 `div`，图片用 `<img>` 或 CSS `background-image`；箭头是动态 SVG（`table.ts:281` 附近）。`table.ts:148-151` 映射素材路径：手牌小面 `card/<objectName>.png`，看板立绘 `full/<name>.png`，武将牌 `general/<name>.jpg`，中央大牌 `big-card/<objectName>.png`。
- 响应式：`src/web/stage.ts` 按视口算 `--ui`（约 0.86–1.6），`style.css` 尺寸用 `calc(Npx * var(--ui))`；不是 WebGL 画布。`docs/decisions/20261013-UI采用固定画布等比缩放.md:65` 还专门写「若 phase19 决定改用 Canvas/WebGL 渲染…」——实际没有走那条路。
- 观感基线：暖褐/深色面板、平面卡片等比显示、选中上浮约 14px、CSS 过渡与入场动画、受击/回血/判定提示、`phase38` 的通知节拍。所有牌都贴在同一屏幕平面，没有透视、相机、景深、真实遮挡、投影或受光差异。

### 5. 现有素材：路径、格式、实测尺寸

素材根 `public/assets/image/`（约 25 MiB，整目录不入 git）。用 Pillow 逐类实测：

| 子目录 | 数量 | 格式/尺寸 | Web 用途 / 备注 |
|---|---|---|---|
| `card/` | 32 | PNG RGBA 93×130 | 32 个牌型的基础牌面，手牌/选牌小图 |
| `big-card/` | 30 | PNG RGBA 200×281 | 中央出牌展示大图，牌名/说明已烘焙在图里。`Blade`、`Halberd` 无大图，回退 `card/` |
| `full/` | 磁盘 60（权威将池 `generals.json` 为 51） | PNG RGBA 250×292，alpha 恒 255（不透明插画） | 选将/牌桌立绘；本项目原型用作将牌式立牌插画 |
| `general/` | 同上 60 vs 51 | JPG RGB 200×290 | 带边框/势力/体力/技能文字的完整武将牌面 |
| `system/card-back.png` | 1 | PNG RGB 93×130 | 牌背（QSanguosha 标志），无 alpha、分辨率最低 |
| `equip/` | 17 | PNG 145×22 | 装备名称条 |
| `frame/` | 3 | PNG RGBA 187×211 | 座位状态框 playing/responding/sos |
| `kingdom/` `handcard/` `hp/` `role/` `phase/` `platter/` `delay/` | 4/4/2/2/7/若干/2 | 小图标、阶段条、托盘按钮多态 | 纯界面装饰；原型未用 |

- 素材许可 CC BY-NC-ND 4.0（根 `NOTICE`）：只可原样引用，禁止改图/裁剪/重压缩/调色。`scripts/sync-assets.mjs` 因此只做字节级复制；`public/assets` 不入 git。
- 原型只复制 **11 个文件 ≈1.6 MiB** 到 `godot/prototype/assets/`：`big-card` 的 `slash`、`jink`、`peach`、`ex_nihilo`、`snatch`、`archery_attack`、`duel`；`system/card-back.png`；`full` 的 `zhugeliang`、`caocao`、`zhouyu`。没有做任何磁盘上的图像处理，`Image.generate_mipmaps()` 只是运行时生成 GPU 采样用的 mip 链，不回写素材。
- 字体：素材许可也覆盖 `font/`，参照仓库有 `simkai.ttf`、`simhei.ttf` 等；原型没复制字体（体积大且本机已有），HUD 走 Godot `SystemFont` 解析 Windows 的 KaiTi / Microsoft YaHei UI 等。

### 6. Godot 客户端可复用面评估

| 资产 | 可复用度 | 说明 |
|---|---|---|
| 卡面/牌背 PNG | 高 | 直接贴 QuadMesh。`big-card` 200×281 在约 160px 宽手牌上够用；全屏大图或高 DPI 会软，`card-back` 只有 93×130 最明显；真产品需高分辨率源或仅用素材做底、文字用引擎文本叠加 |
| 武将 `full/` 插画 | 高 | 桌面立牌/图版天然合适；不透明矩形，所以原型做成金框图版而非透明抠图；想要异形立牌需带 alpha 的新素材，且 ND 条款下不能自行抠图 |
| `general/*.jpg` 整卡 | 中高 | 适合选将弹窗/图鉴/结算揭晓，不适合做 2.5D 桌中立牌主体（文字太细会糊） |
| `src/data/*.json` | 高（只读解析） | Godot `JSON` 可直接读；正式接入时可生成只含公开字段的客户端表。原型只硬编码 7 张牌与 3 将的展示信息，没读 `src/data` |
| TS 引擎/AI | **不能直接用** | Godot GDScript 不能 import TS；引擎的异步 `Promise`、`Player`/`Card` 对象图、`Presenter` 副作用节拍都不是线协议。要么旁路 Node 进程做协议桥，要么重写（不推荐） |
| 网络/房间协议 | **无现成可复用** | 现状是进程内函数调用，需要新定义 WebSocket/stdio 消息与序列化层 |
| 声音/语音 | 原型未用 | `public/assets/` 当前只有 `image/`，音效语音属 M3 未开始；本次没有复制或播放任何音频 |

### 7. 同仓库共存建议

- 放 `godot/prototype/` 子目录，`project.godot` 独立。Vite/TS 构建不会碰它；根 `eslint .` 会扫到 `.mjs`，所以 `tools/sync-assets.mjs` 顶部声明了 Node 全局，保证根 `pnpm lint` 仍绿（已实测）。
- `.gitignore` 分两层：根忽略 `public/assets/`、`tmp/*`；原型自己的 `.gitignore` 忽略 `.godot/`、`assets/`、`screenshots/`，避免把 CC BY-NC-ND 图片副本和缓存带进 git。
- 不要在 `src/web` 里引入 Three.js 双轨重写来做实验；若目标是评估 2.5D，Godot 隔离目录最干净。若最终决定正式采用 Godot，需要新的 OpenSpec change、更新根 `CLAUDE.md` 的目录/硬约束，并解决下节协议问题；当前原型不等于该决策。

## 二、原型交付

### 1. 新增文件清单（手写/源码，均在 `godot/prototype/`）

| 文件 | 作用 |
|---|---|
| `project.godot` | Godot 4.8 工程配置，Forward+，1600×900 视口，`canvas_items`/`expand`，MSAA 3D 2x，方向/位置阴影图 4096 |
| `.gitignore` | 忽略 `.godot/`、`assets/`、`screenshots/` |
| `CLAUDE.md` | 本目录结构、命名、素材红线、验证命令 |
| `README.md` | 打开/运行/操作/截图/自检/局限 |
| `REPORT.md` | 本报告 |
| `scenes/main.tscn` | 唯一场景，根 `Node3D` 挂 `scripts/main.gd`；其余运行时构建 |
| `scripts/main.gd` | 参数解析、字体、纹理加载、Environment/相机/灯光、桌体、立牌、出牌区/示例牌/牌堆、尘埃、手牌扇列、HUD、输入、射线拾取、demo 姿态、自检、截图 |
| `scripts/card3d.gd` | 单卡 3D：薄盒厚度、正/反 quad、牌背旋转、加法圆角光晕、点光、悬停/选中平滑插值、0.46 s 翻面动画（含 0.08 抛物抬升、角度归一、翻面防抖） |
| `scripts/seat3d.gd` | 武将立牌：双台阶圆柱底座、金环、发光阵营环与宝石、背光圆角 aura、金框图版、立绘材质、浮动/呼吸/脉动、朝向相机、世界名牌 |
| `scripts/hud.gd` | `CanvasLayer` HUD：楷体标题、状态行、两按钮（真实 `Button` + 样式盒 + hover/pressed）、快捷键、底部提示胶囊、上下渐变、`layout_pressed`/`reset_pressed` 信号 |
| `shaders/card_halo.gdshader` | 圆角矩形 SDF 加法光晕，卡牌与立牌共用 |
| `shaders/felt_mat.gdshader` | 绒面桌垫：中心冷光池到暗边、cloud/细颗粒/nap 噪声 |
| `tools/sync-assets.mjs` | 清单化复制 11 个素材；缺源文件明确报错退出；顶部 ESLint Node 全局声明 |

本地生成、不入 git：`assets/`（11 个素材副本约 1.6 MiB）、`screenshots/`（7 张 PNG，约 8 MiB）、`.godot/` 缓存（约 7 MiB）、`scripts/*.gd.uid` 与 `shaders/*.gdshader.uid`（Godot 4.8 元数据）、`screenshots/*.import`（编辑器导入副产物）。

### 2. 怎么打开/运行

见 `README.md`。最短路径：

```bash
node godot/prototype/tools/sync-assets.mjs
"/d/Program Files/Godot_v4.8/Godot_v4.8-stable_win64.exe" --path "$(cygpath -w "$PWD/godot/prototype")" --resolution 1600x900
```

或在 Godot 4.8 项目管理器导入 `godot/prototype/project.godot`。操作：悬停抬起发光、左键选中、再点选中牌翻面、右键快翻、空白/Esc 取消、右上按钮或 `L`/`R` 换布局/重置。

### 3. 原型截图路径

本机 Intel Arc Graphics，Vulkan 1.4.356，Forward+，真实窗口渲染，`--shot` 从 viewport 直接取图，1600×900：

- `D:\workspaces\agentcode\202605-sanguosha\godot\prototype\screenshots\table.png`（默认）
- 同目录 `demo_hover.png`、`demo_select.png`、`demo_flip.png`、`demo_flip_mid.png`、`demo_layout2.png`、`demo_layout3.png`

### 4. 验证结果（均为本次实际运行）

| 检查 | 命令 | 结果 |
|---|---|---|
| 素材同步 | `node godot/prototype/tools/sync-assets.mjs` | exit 0，`Copied 11 files (1584 KiB)` |
| 无头自检 | `Godot_v4.8-stable_win64_console.exe --headless --path <原型> -- --selftest` | **exit 0，41 checks / 0 failed**。悬停实际上浮 Δy=0.317；选中 Δy=0.553、glow=0.73；翻面到 π、翻回归一到 0；射线拾取屏幕投影命中同一张牌；右键、切换选中、清空、三档布局、重置、HUD 按钮信号全过 |
| 无头短跑 | `--headless --path <原型> --quit-after 2` | exit 0，打印 `Godot prototype ready: forward_plus=forward_plus cards=6 seats=3 layout=六张 · 宽扇`，无 ERROR/WARNING/SCRIPT |
| 无头编辑器导入 | `--headless --editor --quit --path <原型>` | exit 0，完成资源导入与全局类注册，无 error/warning（日志里 `update_scripts_classes` 是正常步骤名） |
| 真机渲染启动 | `Godot_v4.8-stable_win64.exe --path <原型> --resolution 1600x900 --position 120,60` | 实际开窗成功，日志 `Vulkan 1.4.356 - Forward+ - Using Device #0: Intel - Intel(R) Arc(TM) Graphics` + `Godot prototype ready...`，无脚本报错；测试后已结束该进程 |
| 真机截图 | `--path <原型> --resolution 1600x900 -- --shot=res://screenshots/<name>.png --demo=<…>` | 7 张全部 `SHOT_SAVED … 1600x900`，exit 0，逐张 Read 确认画面、文字、光晕、牌面、牌背、布局变化 |
| 回归：根 lint | `pnpm lint` | exit 0。首次曾因新 `.mjs` 的 `console`/`process` 未定义报 5 个 `no-undef`，已在工具内声明 Node 全局修复，未改根配置 |
| 回归：根测试 | `pnpm test` | exit 0，96 个测试文件 / 1505 个用例全过 |

没有用桌面自动化做真人鼠标点击（CUA 授权卡住后按协调者指示跳过，未再调用）。上表自检调用的是原型内真实的交互处理函数与按钮信号；物理鼠标到窗口这一层的 OS 事件未自动验证。窗口真实启动与全部视觉结果已实机证实。

### 5. 局限与下一步建议

1. **原型定位守住**：静态 mock，无规则/回合/AI/日志/选将，牌不会真打出，牌堆只是 16 层牌的占位，示例【决斗】是死的。不要在此目录继续长成第二套游戏实现。
2. **要接真实对局，先做协议桥，不重写引擎**：推荐 Node 侧车进程 import TS `Room`/`AiAgent`，对 Godot 开本机 loopback WebSocket（或 stdio JSON-RPC）。定义两套消息：`notify {type, payload(脱敏、ID 化)}` 与 `ask -> answer`。把 `Player`→seat、`Card`→稳定 id/objectName、`Player[]`→seat 数组、可选技能/主动技能保持结构；隐藏信息（他人摸牌牌面、暗手牌）在 Node 端按观察者过滤后再发，不要把整个 Room 序列化。人类座位由 Godot 发回答，AI 座位在 Node 端照旧。`Presenter.onNotify` 的 await 节拍可保留在 Godot 动画完成后回 ack，或改为纯事件驱动。
3. **不建议 GDScript 重写规则引擎**：85 条技能审查口径 + 大量边界测试是主资产；重写造成双事实源。也不建议 Godot 内嵌 WebView 跑现有前端来冒充 2.5D。
4. **决策门槛**：真做 Godot 客户端属于新架构方向，需要 OpenSpec change、根 `CLAUDE.md` 更新、性能/打包/许可审查。更轻的替代方案是保留现有 DOM 牌桌，仅用 CSS 3D/WebGL 做局部增强，但真 2.5D 的灯光、阴影、景深收益不如本次 Godot 实机明显，两种路线可拿本原型及截图做对比决策。
5. **美术资产需求**：若要产品级 2.5D，需要更高分辨率卡面（当前 200×281 大牌图仅够手牌尺度）、高分辨率牌背（现 93×130）、透明底或分层武将立绘（当前 `full` 不透明 250×292 只能做画框式立牌）、可选法线/粗糙度贴图；都要先确认许可（现为 CC BY-NC-ND，不可自行抠图/重绘素材）。HUD 字体若要跨平台，可考虑复制许可内的原始字体文件并配回退，或换 OFL 中文字体。
6. **产品化前还要补**：其他宽高比/DPI 与低端 GPU 的 Glow/SSAO/DOF 档位、真实输入的人工验收、可选音效/语音（M3）、以及把 mock 换成协议事件的加载/断线/回放测试。


## 三、R2 迭代记录（Owner 反馈后追加，2026-12-29 同日）

本节覆盖第一节调研之外的 R2 交付现状；第二节是 R1 基线记录，凡与本节冲突的条数/文件数以本节为准（R1：13 个手写文件、11 个素材副本、41 checks；R2：15 个手写文件、24 个素材副本、147 checks、15 张交付截图）。

### 1. 改动文件

修改：

- `godot/prototype/scripts/main.gd`：新增配置 `OWN_SEAT`、`OWN_*_TRAY_*`、`OPPONENT_EQUIP_RACKS`、`OPPONENT_JUDGMENT_RACKS`、`PLAY_*`；`_load_textures` 扩展；`_make_placeholder_supply_art`、`_decorate_placeholder_card`；`_build_seats` 加自己赵云；`_build_player_zones` 及 own/opponent builders、`_create_zone_card`、`_create_empty_slot`、`_make_zone_plate`；`_register_info_target`/`_pick_info_target`/`_ray_hits_obb`/`_info_payload`/`_set_hovered_info`；手牌 `_build_hand` 重构出 `_layout_cards` 支持余牌重排；右键语义改为只确认；`_confirm_play`/`_advance_play_demo`/`_abort_play_demo`/`_finish_play_demo`；`_handle_flip_key`；`_apply_demo` 加 `play`/`tooltip:*`；selftest 重写。
- `godot/prototype/scripts/card3d.gd`：`free_mode`/`manual_glow_target`/`manual_glow_color`/`begin_free_flight`；`add_face_label`（占位牌文字层）；`set_static_brightness`；glow 逻辑抽出 `_apply_glow`。
- `godot/prototype/scripts/seat3d.gd`：`hover_focus`/`set_hover_focus`，悬停时轻微提亮立绘、光环、底座环、点光。
- `godot/prototype/scripts/hud.gd`：`IDLE_HINT` 改为新操作；新增完整悬停信息卡构建/隐藏/定位（`TOOLTIP_WIDTH=392`、`TOOLTIP_SAFE_BOTTOM=542`、右侧左翻、下部上翻、不可拦截鼠标）；`set_status` 加可选 `note`；提示音色加 `play`；hotkey 行改「F 翻面 · L 换布局 · R 重置 · Esc 取消」。
- `godot/prototype/tools/sync-assets.mjs`：清单 11→24（新增 12 个 `big-card` 真实牌面 + 1 个 `full/zhaoyun.png`）。
- `godot/prototype/README.md`、`CLAUDE.md`、`REPORT.md`：操作、结构、数据、素材、验证、局限同步到 R2。

新增源码：

- `godot/prototype/scripts/mock_data.gd`：tooltip 数据、槽位说明、`MOCK_LOADOUTS`、`tooltip_for_general/slot/judgment` 纯函数。
- `godot/prototype/shaders/zone_plate.gdshader`：圆角半透明托盘 + 细亮边。

新增本地素材副本（由 `node godot/prototype/tools/sync-assets.mjs` 原样复制，全部已逐字节 `cmp` 核对；不入 git）：

- `assets/cards/QinggangSword.png`、`EightDiagram.png`、`ChiTu.png`、`DoubleSword.png`、`DaYuan.png`、`KylinBow.png`、`RenwangShield.png`、`DiLu.png`、`Axe.png`、`JueYing.png`、`indulgence.png`、`lightning.png`（均来自 `public/assets/image/big-card/`，200×281 RGBA）。
- `assets/generals/zhaoyun.png`（来自 `public/assets/image/full/zhaoyun.png`，250×292 RGBA）。
- 原 R1 的 11 个仍保留；总副本 24 个，约 3.6 MiB。
- `兵粮寸断`：`public/assets/image` 无对应图，**不新增外部素材**；运行时由 `_make_placeholder_supply_art()` 生成内存纹理，`Card3D.add_face_label` 叠加 5 层文字。未改图/未裁剪/未重压缩。

### 2. Owner 需求落点

| 需求 | 实现 |
|---|---|
| 自己武将立牌放左手牌左侧 | `Seat_zhaoyun`，`pos=(-4.38,0,1.45)`、`scale=.78`；真实 `full/zhaoyun.png`，底座光环保留，yaw-billboard 面向玩家；实测屏幕在自己立牌在左手牌中心左侧 >100 px，左下留白与手牌扇无重叠 |
| 自己装备区 | `OwnEquipTray` 右下暖金托盘；四槽 = 青釭剑 / 八卦阵 / +1 马空槽 / 赤兔（-1 马）；真牌为 Card3D 有厚度有光照投影，空槽为带槽名+空槽字样的实体边框牌形模型；hover 有金色描边反馈 |
| 自己判定区 | `OwnJudgmentTray` 右侧紫色托盘；乐不思蜀（真实 big-card）+ 兵粮寸断（程序占位）；两卡均为 Card3D |
| 对手装备/判定 | 每名对手 2×2 小型装备架 + 单张判定牌盘：诸葛亮（雌雄双股剑/大宛/2 空槽 + 闪电）、曹操（麒麟弓/仁王盾/的卢/1 空槽 + 乐不思蜀）、周瑜（贯石斧/绝影/2 空槽 + 兵粮寸断占位）；全部位于立牌两侧/旁边，不遮立绘与名牌；小尺寸卡面以 tooltip 读取细节 |
| 左键选牌、右键确认出牌 | 左键仍选中；右键仅当点在**已选中且正面朝上、未在翻面**的手牌上才 `_confirm_play`。未选中/背面/翻面中/非手牌区右键均不触发。飞行 0.58 s、展示 1.42×、余牌 6→5 平滑重排；3 s 自动复位；任意鼠标键、R、Esc、空格、Enter 立即复位；L/按钮换布局也先中止演示。空手牌/其他布局下复用同一逻辑 |
| 保留翻面 | 再左键点已选中牌翻面/翻回；另加 `F`/`空格` 翻悬停牌（无悬停则翻选中牌）。右键不再翻牌，避免与确认冲突 |
| 自己与对手武将悬停 | 4 个立牌注册 `general:*` OBB；HUD 信息卡显示名称、你的/对手/主公、势力、体力、技能标题+真实描述 |
| 任意装备牌/槽悬停 | 16 个槽全部注册（10 件已装备+6 空槽）；显示牌名/类型/所属/真实效果；空槽显示槽位说明；对手装备所属明确写「对手装备区 · 曹操」等 |
| 任意判定牌悬停 | 5 张（自己 2、对手各 1）全部注册；显示牌名/延时锦囊/所属/判定效果；占位显示「程序占位牌面」 |
| 信息不遮挡操作 | 2D CanvasLayer；面板及子节点 `mouse_filter=IGNORE` 不拦截点击；跟随鼠标（demo 固定锚点）；下部目标优先向上打开，底边限制 y≤542 避开手牌扇与底部提示；右侧自动左翻；移开/进入其他卡/press play 时隐藏 |
| 数据源 | `mock_data.gd` 只读转录 `src/data/generals.json`、`skills.json`、`cards.json`、`virtual-cards.json`；未改权威 JSON，未引入重复规则事实到引擎；mock 选牌状态明确是展示数据 |

### 3. 最终操作说明

- 手牌悬停：抬起 + 描边；左键：选中；再左键选中牌：翻面/翻回；`F`/空格：翻悬停牌或选中牌；右键已选中正面牌：确认出牌；右键其他情况无效。
- 出牌演示中：手牌锁定；3 秒自动复位；点击任意处或 R/Esc/空格/Enter 立即复位；L/换布局按钮切到新布局并取消演示。
- 悬停任意立牌/装备牌/空槽/判定牌：信息卡；移开或移入手牌/按钮区域隐藏。底部提示同步显示「正在查看【名称】」或「正在查看…收起提示」及手牌操作提示。

### 4. 最终截图（1600×900，真实 GPU `--shot`；目录 `godot/prototype/screenshots/`）

- `table.png`：默认总览（自己赵云立牌 + 自己装备区/判定区 + 三对手装备/判定元素 + 手牌 6）。
- `demo_tooltip_general_caocao.png`、`demo_tooltip_general_zhaoyun.png`：自己/对手武将悬停信息。
- `demo_tooltip_equip_caocao.png`、`demo_tooltip_equip_own.png`：对手/自己装备悬停（含金色描边光）。
- `demo_tooltip_judgment_own.png`（兵粮寸断 + 程序占位 badge）、`demo_tooltip_judgment_enemy.png`（诸葛亮闪电）。
- `demo_play_confirm.png`（右键确认后悬浮展示，手牌 5）、`demo_play_flight.png`（飞行途中）。
- 回归保留并重拍：`demo_hover.png`、`demo_select.png`、`demo_flip.png`、`demo_flip_mid.png`、`demo_layout2.png`、`demo_layout3.png`。
- 逐张 Read 检查：默认图中自己立牌与手牌、两托盘与牌堆、对手立牌与装备/判定元素无重叠；信息卡字迹清晰且不盖手牌；确认出牌图手牌 5 张居中、卡片悬浮清晰。`iter*.png` 是调参中间图，保留未删，不属于交付集。

### 5. R2 验证（最终实际运行）

| 检查 | 命令 | 结果 |
|---|---|---|
| 素材同步 | `node godot/prototype/tools/sync-assets.mjs` | exit 0，`Copied 24 files (3556 KiB)`；新副本与原图逐字节一致 |
| 无头自检 | `Godot_v4.8-stable_win64_console.exe --headless --path <原型> -- --selftest` | **exit 0，147 checks / 0 failed**（覆盖见 README 与日志 `tmp/godot-selftest.log`） |
| 无头短跑 | `--headless --path <原型> --quit-after 2` | exit 0；`Godot prototype ready: forward_plus=forward_plus cards=6 seats=4 info_targets=25 layout=六张 · 宽扇`，无错误 |
| 无头编辑器导入 | `--headless --editor --quit --path <原型>` | exit 0；error/failed/parse error 计数 0 |
| 真机 Vulkan Forward+ | `Godot_v4.8-stable_win64_console.exe --path <原型> --resolution 1600x900 -- --shot=…` | 15 张全部 `SHOT_SAVED … 1600x900`，exit 0，无 SCRIPT ERROR；实际 GPU 日志 Intel Arc / Vulkan 1.4.356 / Forward+ |
| 根 lint | `pnpm lint` | exit 0 |
| 根测试 | `pnpm test` | exit 0，96 files / 1505 tests 全过 |
| 根 build | `pnpm build` | exit 0，built in ~334ms（未改 Web 源码，仅确认隔离） |

未验证项：真实 OS 鼠标/键盘桌面点击（CUA 授权受限后按协调者指示跳过，本轮未调用 cua）；实际鼠标跟随下的信息卡边缘行为只由 `place_tooltip` 单测和 headless 数学断言覆盖，真机画面由 `--demo` 直接调用同一路径生成。Godot 窗口进程均已退出，无残留。

### 6. R2 局限与风险

- 原型仍是 mock：装备/判定/技能/体力均手选展示，手牌确认出牌不校验规则合法性、无目标选择、无伤害结算；不能当规则验证。
- 对手装备/判定是迷你卡与空槽模型，默认视角可辨认但卡面小字有限；详细信息靠悬停卡。无小标题是有意避免远距小字发糊。
- 兵粮寸断采用程序生成占位面，与 QSanguosha 风格接近但不是官方图；字体依赖 Windows 系统 KaiTi/YaHei。若要换成真实图，需先取得授权且该图不在当前 `public/assets/image`。
- 为腾出右下区域，牌堆位置较 R1 略左移 0.17 世界单位；旧截图均被新图覆盖，README 已同步。
- 信息卡可能临时覆盖非目标区域（尤其曹操长技能卡和右下居民区的相邻座位/牌堆），但不覆盖手牌扇安全区、不拦截点击、移开即消失；真人若觉得位置仍碍眼可后续加可拖拽或固定侧栏设置。
- 新素材/新脚本仍只在 `godot/prototype/` 内，不改正式 Web 路线；若正式产品化，接入建议仍以第一节第 6/7 条为准，并需重新评估 2.5D 素材分辨率。


## 四、R3 迭代记录 + 补充：右侧日志面板（2026-12-29 同日追加）

Owner 在截图红框上提出 3 点布局调整，并追加要求保留 Web 右侧日志面板。R3 只改 `godot/prototype/`；不改 Web/package/openspec；24 个素材副本仍原样同步、无新增。

### 1. 三点反馈如何落地

| 反馈 | 实现 |
|---|---|
| #1 自己武将牌直接放左下角 | `OWN_SEAT` 改为 `pos=(-4.0,0,2.7)`、`scale=.62`；真实赵云立绘/金框图版/底座光环保留，名牌字号 `.00162→.00192`。模型投影胸像约 `(137,627)`、脚部约 `(165,707)` 与手牌底沿对齐；在最左「杀」牌左侧留白 >160px；仍可射线悬停看「赵云·蜀·4/4·龙胆」。 |
| #2 对手判定/装备叠在武将牌上、不预占框 | 删除对手 `EquipRack_*`/`JudgmentRack_*` 托盘、标题、空槽模型与常量。三对手的判定/装备/手背改为对应 `Seat_*` 根节点的子 Card3D，继承立牌缩放、yaw、光照；真实厚度、阴影、悬停金边光。判定本地 `y≈2.67`（框顶2.50）、`z≈.205+` 压顶探出；装备本地 `x=-.55,y=.5,z≈.205+` 斜扇压在左下角；多张 x 递增、间距小于牌宽形成略层叠、z 递增分层。无对应牌时根本没有节点/空框。`_ray_hits_obb` 补了 `center` 偏移；拾取先取非 general 叠牌再退回立牌包围盒，叠牌不被立牌遮挡或抢走 hover。 |
| #3 对手手牌数量用扇形牌背显示 | 每名对手右下角前方 `HandFan_*`：真实 `system/card-back.png` 作为卡牌正反材质（`Card3D` 双面），金边厚度 `set_gilded_edge`、静态提亮；10° 步进扇开，z 递增；mock 手牌数诸葛亮 **4**、曹操 **3**、周瑜 **5**。扇形右侧小号金色角标「4 张/3 张/5 张」，且悬停任一牌背显示「手牌 N 张 · 对手 XX · 扇形牌背（mock）」并拉金边光。 |
| 补充 右侧日志面板 | 逻辑视口仍 1600×900：HUD 根固定宽 **1228px**，右侧 `LogPanel` 位置 x=1240、宽 **348px**（∈340–380）、高876、圆角深色面板阴影。标题「日志」+ `MOCK · 实时追加`，分隔线下 `RichTextLabel`（BBCode、20px、行距10、自动滚底、可手动滚轮、暗金滚动条）。`MockData.MOCK_LOG_ENTRIES` 24 条 mock 日志覆盖回合分隔/阶段/判定/摸牌/出牌/技能/装备/弃牌/响应；按 kind 与「电脑」前缀着色（金/灰/黄/蓝/珊瑚/象牙/暖橙）。右键确认出牌追加 `你 使用了【无中生有】`（kind use）并自动滚底；自动/点击复位保留历史；`重置牌桌`恢复24条初始日志。 |

### 2. 相机 / 光照 / HUD 适配日志面板

- 相机 `CAM_BASE_POS=(1.98,8.237,11.837)`、`CAM_TARGET=(1.98,.97,.25)`（沿原视线拉远约1.33×并平移），FOV38；所有3D主体投影在左侧约 x40..1180、y~150..740，右侧348px归日志面板。表体/轨条缩小但完整在左区。
- DOF 重调：`far_distance=16.2,far_transition=4.0,near_distance=9.2,near_transition=2.2,amount=.05`。首次直接沿用旧距离导致全场景失焦，已按新深度（手牌~11.2/托盘~12.2/立牌~15.6）修正后重拍；此调试截图 `r3_iter1.png` 等保留未删仅为中间物。
- HUD 根改为固定1228×900，顶部/底部渐变挂到 HUD 根，标题/状态/按钮/快捷键/提示胶囊/悬停卡重新按左侧牌桌对齐；tooltip 字体/内边距略收紧（Cao Cao 392×353），安全底边改500。右侧日志面板独立放在 CanvasLayer。
- 牌堆 `DECK_POS.x 4.45→4.28`，与新缩放后的自己判定区托盘留缝；自己装备区/判定区保留，R2 所有操作与 tooltip 仍工作。

### 3. R3 改动文件

- 修改：`scripts/main.gd`（相机/DOF/OWN_SEAT/叠牌/手背/拾取/日志hook/selftest/demo logpanel+hand tooltip）、`scripts/mock_data.gd`（对手 loadout、hand_count、24条日志、tooltip_for_hand）、`scripts/card3d.gd`（set_gilded_edge）、`scripts/seat3d.gd`（名牌像素）、`scripts/hud.gd`（固定宽根、日志面板、tooltip紧凑）、`README.md`、`CLAUDE.md`、`REPORT.md`。
- 未新增源文件/素材/依赖；`tools/sync-assets.mjs` 未改（仍复制24个与源逐字节一致的素材）。
- 新截图（1600×900，除注明）：`table.png`、`demo_log_panel.png`、`table_1280x720.png`(1280×720)、`demo_play_confirm.png`、`demo_play_flight.png`、`demo_tooltip_general_caocao.png`、`demo_tooltip_general_zhaoyun.png`、`demo_tooltip_equip_caocao.png`、`demo_tooltip_equip_own.png`、`demo_tooltip_judgment_enemy.png`（改悬停曹操头顶闪电）、`demo_tooltip_judgment_own.png`、`demo_tooltip_hand_caocao.png`、重拍 `demo_hover/select/flip/flip_mid/layout2/layout3.png`。`r3_iter*.png`、`r3_tip*.png` 为中间物未删。

### 4. R3 验证（最终实际运行）

| 检查 | 结果 |
|---|---|
| `node godot/prototype/tools/sync-assets.mjs` | 24 files 原样副本，之前已逐字节 cmp 一致（R3 未新增） |
| headless selftest | **exit0，175 checks / 0 failed**（含 #1 左下投影、#2 叠牌位置/无空槽/数量/层叠/拾取、#3 手背材质/数量/角标/tooltip/描边光、日志面板尺寸/颜色/滚动/追加/复位、原有手牌/右键/飞行/布局回归） |
| `--headless --quit-after 2` | exit0，ready 日志 `cards=6 seats=4 info_targets=30`，无 ERROR/SCRIPT |
| `--headless --editor --quit` | exit0，error/failed/parse error 计数0 |
| 真机 Vulkan Forward+ 截图 | `table.png`、`demo_log_panel.png`、`demo_play_confirm.png`、tooltip/手牌等全部 `SHOT_SAVED … 1600x900`，`table_1280x720.png` `1280x720`；逐张 Read 复核：日志底部新增行可见、1280×720无重叠、左下立牌不压手牌、叠牌不遮名牌、手背扇形带张数角标清晰 |
| 根 `pnpm lint` / `pnpm build` / `pnpm test` | 全部 exit0（见下节最终数字） |

### 5. R3 局限/风险

- mock 日志不是一局真实回放；初始日志已有「你 使用了【无中生有】」，追加验证以行数+末尾行+滚动值为准。日志颜色按 kind/「电脑」前缀近似 Web 风格，不实现复制/导出/节奏按钮。
- 3D 为让出日志面板整体缩小约25%（手牌/立牌较 R2 小）；自己立牌 scale .62 靠左下，名牌已加大。日志只显示当前滚动窗口（底部最新），手动可滚轮看更早；每次 `sync`/追加文本重建会让滚动 follow 自动到底。悬停日志面板本身会作为 GUI control 隐藏 3D tooltip。
- 手背牌面本身较暗，计数辅助依靠金色厚度/重复标志/右侧张数角标；`scroll_following` 在追加后保持底部已由 selftest 实测。
- 其余同 R2：系统字体、Intel Arc 调光、兵粮寸断占位、无真实 OS 鼠标自动化点击（CUA 未用）。1280×720 已截图验证；更小窗口未验。


## 六、R4 最终补充：判定横置90° + 技能按钮（手牌左侧） + 主动武器丈八蛇矛（2026-12-29 同日）

本节为本轮最终状态，覆盖前文 R4 初版“竖向并排”的描述。

- **判定牌横置平铺**：判定 Card3D 绕本地 Z 法线旋转 `-90°`（`JUDGMENT_TAP_ROLL_DEG`），长边水平。对手头顶 `OPP_JUDGE_SPACING=1.02`，旋转后占宽 `1.405*0.58=0.8149`，局部间隙0.2051；曹操两张中心 x=±0.51、y=2.68、z=0.205相同、居中；投影73.1×49.5 / 70.4×49.2px，屏幕间隔13.9px，均在左1228内。诸葛亮/周瑜单张居中。自己判定托盘板宽1.24→1.62、`OWN_JUDGMENT_SPACING=0.80`，旋转占宽0.6182、间隙0.1818；两张中心±0.40、投影67.9×42.6/68.9×42.6px、屏幕间隔15.6px仍在紫框。OBB 用 `global_transform` 自动跟随旋转，picking/tooltip 仍命中；装备叠牌与手牌方向不变。
- **技能按钮【龙胆】**：`hud.gd SKILL_BAR_POS=(28,448)`、204×52；手牌最左约260.8，按钮右232留29px，在左下立牌上方、日志外，1280×720等比验证。`MockData.GENERAL_INFO.zhaoyun.skills[0].id=longdan`、`player_skills/player_skill/tooltip_for_skill`。idle「龙胆   Q」→ 点击/Q armed「龙胆 · 选牌」亮金 + 手牌 `skill_hint` 暖光 + `Seat3D.hover_focus` + HUD待选提示 → 左键任一牌 used「龙胆 · 已发动」绿 + 选中牌/立牌保留高亮 + 日志 kind=skill `你 发动了【龙胆】，将【杀】当【闪】使用（mock）`；待选右键/Esc取消；已发动Esc清高亮；重置恢复idle/清提示/初始日志；换布局清技能状态保留日志。悬停按钮用HUD信号显示统一信息卡；--shot demo忽略真实指针hover。
- **主动武器丈八蛇矛**：sync清单新增 `big-card/Spear.png→cards/Spear.png`，共25文件3710KiB；`EQUIP_INFO.Spear.active_mock=true`、own loadout weapon=Spear。tooltip多「主动使用（mock）」段。左键点自己武器目标→`_weapon_state="armed"`、武器 manual glow .84、HUD「丈八蛇矛 · 选牌 n/2」；左键手牌 selected 切换最多2；1张右键不触发不写日志；2张右键→`_confirm_weapon_use`：`_playing_card/_playing_card_b` 双卡飞行到 x±0.64,y1.06,scale1.12,roll±3°，手牌6→4居中，日志 kind=skill `你 发动【丈八蛇矛】，将两张手牌当【杀】使用`，武器/选择立即复位；约3秒恢复手牌并保留日志；Esc/再点武器取消；重置恢复初始日志与idle。单卡确认出牌原路径不变（`_playing_card_b=null,_play_is_weapon=false`）。
- **R4 最终改动文件**：`godot/prototype/scripts/main.gd`、`mock_data.gd`、`card3d.gd`、`hud.gd`、`tools/sync-assets.mjs`、`README.md`、`CLAUDE.md`、`REPORT.md`；新增本地副本 `assets/cards/Spear.png`。`seat3d.gd` R4未再改。
- **最终验证**：headless selftest **230 checks / 0 failed**；`--headless --quit-after 2` exit0；`--headless --editor --quit` exit0 error count0；真机 Vulkan Forward+ 1600×900 & 1280×720 全部交付截图 `SHOT_SAVED` 并逐张 Read：table.png 可见曹操头顶两张横置判定完整并排、自己的两张判定横置在加宽托盘内、技能按钮在手牌左侧；demo_skill_armed/used、demo_weapon_armed/one/used、demo_tooltip_equip_own（丈八蛇矛+主动说明）、demo_tooltip_skill_longdan 正常。根 `pnpm lint`/`pnpm build`/`pnpm test` exit0（97 files /1513 tests）。
- **R4 最终截图清单**：`table.png`、`table_1280x720.png`、`demo_log_panel.png`、`demo_skill_armed.png`、`demo_skill_used.png`、`demo_weapon_armed.png`、`demo_weapon_one.png`、`demo_weapon_used.png`、`demo_tooltip_skill_longdan.png`、`demo_tooltip_equip_own.png`、`demo_tooltip_equip_caocao.png`、`demo_tooltip_judgment_own.png`、`demo_tooltip_judgment_enemy.png`、`demo_tooltip_general_caocao.png`、`demo_tooltip_general_zhaoyun.png`、`demo_tooltip_hand_caocao.png`、`demo_play_confirm.png`、`demo_play_flight.png`、`demo_hover.png`、`demo_select.png`、`demo_flip.png`、`demo_flip_mid.png`、`demo_layout2.png`、`demo_layout3.png`。`r4_*.png`为中间调参图保留未删。
- **R4 最终局限/风险**：全部 mock，不接规则；龙胆/丈八蛇矛不校验牌型花色点数、无目标结算；丈八蛇矛任意两张手牌可确认当杀；初始日志仍含旧武器青釭剑历史文本，非同一局真实回放；技能按钮只列赵云当前1条龙胆；横置采用顺时针-90°，读牌需侧看属于桌游横置习惯；更小屏未验；真实OS鼠标点击未自动化（CUA未用），由同一套处理函数直接断言+真机截图验证。
