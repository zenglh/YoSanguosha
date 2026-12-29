# godot/prototype — 目录约定

本目录是隔离的 Godot 4.8 视觉原型，**不是** Web 版的替代实现，也不参与 `pnpm dev/build/test` 的产物。
根目录 `CLAUDE.md` 仍是最高约定；本文件只补本目录的结构与边界。

## 边界

- 只动 `godot/prototype/`。不改 `src/`、`package.json`、`openspec/`、根 `eslint.config.js`、根 `CLAUDE.md`。
- 真要把 Godot 客户端或 2.5D 渲染纳入正式路线：先改根 `CLAUDE.md`、提 OpenSpec change、定协议与验收，再实施。现在没有做，也不预设已批准。
- 原型只做表现与交互手势：不写规则判定、不复制技能实现、不联网、不读写引擎状态。右键确认出牌只是把牌飞入出牌区展示并自动复位，不结算目标/伤害/距离。
- 目录内工具脚本 `tools/sync-assets.mjs` 会被根 `eslint .` 扫到（根配置的 Node 全局只覆盖 `scripts/**/*.mjs`）。新增 Node 脚本时在顶部写 `/* global … */` 或用根配置已识别的写法，保持 `pnpm lint` 绿。

## 结构约定

| 位置 | 放什么 |
|---|---|
| `project.godot`、`scenes/main.tscn` | 工程入口。场景只有根 Node3D + `scripts/main.gd`；节点由代码建，便于全部参数集中审阅 |
| `scripts/main.gd` | 装配与交互：环境、相机（R3 拉远适配日志面板）、灯光/DOF、桌体、立牌（自己左下）、道具、尘埃、自己装备/判定托盘、对手叠牌（判定头顶/装备左下/手背扇形右下，全部 Seat 子节点）、信息目标/OBB center/拾取优先级、日志 hook、手牌布局、右键确认出牌与飞行/复位、自检、截图 |
| `scripts/mock_data.gd` | **数据只读镜像（mock 展示用）**：tooltip 武将/装备/判定/手牌张数文案、槽位名与说明、`MOCK_LOADOUTS`（R3：对手仅真实已装备牌 + 判定列表，手牌数 4/3/5）、24 条 `MOCK_LOG_ENTRIES`、`tooltip_for_*` 纯函数。事实来自 `src/data/*.json`；只改这里不会改游戏规则 |
| `scripts/card3d.gd` | 单张牌的 3D 表现与动画（手牌、出牌区示例、装备/判定区静态牌共用）。`free_mode` 供主脚本驱动出牌飞行/展示；`add_face_label` 给程序占位牌加文字层；`set_static_brightness` 给区域牌补偿自发光 |
| `scripts/seat3d.gd` | 武将立牌（底座 + 金框图版 + 发光 + 呼吸浮动 + yaw-billboard + 悬停聚焦）。对手与玩家自己的赵云都用它，只靠配置区分 |
| `scripts/hud.gd` | 2D HUD（R3 根固定 1228×900，左侧牌桌区）与悬停信息卡、右侧固定宽 348px 日志面板（`LogPanel` + `RichTextLabel` BBCode 颜色/滚动/自动滚底、`set_log_entries/append_log_entry/reset_log/log_line_count/log_plain_text/log_scroll_bar`）。按钮只通过信号 `layout_pressed` / `reset_pressed` 与 main 通信；`TOOLTIP_SAFE_BOTTOM=500` 避让手牌 |
| `shaders/card_halo.gdshader` | 加法圆角矩形光晕：手牌悬停/选中、装备/判定悬停、立牌氛围光共用 |
| `shaders/felt_mat.gdshader` | 程序化绒面桌垫 |
| `shaders/zone_plate.gdshader` | 半透明圆角托盘 + 细亮边，装备/判定区域底板 |
| `tools/sync-assets.mjs` | 仅复制素材的工具；清单写死 24 项，缺一个就报错退出 |
| `assets/` | **生成物，不入 git**。由上面的工具从 `public/assets/image` 原样复制。`placeholder:supply_shortage` 是运行时生成的内存纹理，不在 `assets/` |
| `screenshots/` | **本地产物，不入 git**。`--shot` 的 viewport 截图；交付集是 `table.png` + `demo_*.png`，`iter*.png` 是调参中间物 |
| `.godot/`、`*.uid`、`*.import` | Godot 缓存/元数据，`.godot/` 与产物目录内的 `.import` 不入 git；`.uid` 可随脚本保留 |

## 命名与文本

- 文件与标识符英文 `snake_case`；GDScript 内部变量 `_` 前缀表示私有。
- 原型里的中文只出现在展示层：`hud.gd`、`mock_data.gd`、`main.gd` 的 `CARD_INFO` / `LAYOUTS` / `SEATS` / `OWN_SEAT` / 占位牌文字、`seat3d.gd` 的名牌文本。**这些是 mock 展示字符串，不是权威数据**；权威牌表/武将/技能在 `src/data/*.json`，原型不读也不改它们。`mock_data.gd` 新增/改文案时对照 `src/data`，不要编造技能效果。
- 信息目标 key：`general:<player>`、`equipment:<player>:<slot>`、`slot:you:<slot>`（仅自己装备区的空槽；对手不预占空槽）、`judgment:<player>:<card_id>`、`hand:<player>:<index>`（对手扇形手背）；player 为自己用 `"you"`，对手用 objectName。slot：`weapon / armor / defensiveHorse / offensiveHorse`。
- 新增节点带英文 `name`（如 `HandAnchor`、`PlayZone`、`DrawPile`、`OwnEquipTray`、`OwnJudgmentTray`、`Seat_zhaoyun`、对手叠牌 `JudgmentOverlay_*`/`EquipOverlay_*`/`HandFan_*`/`HandCountTag`、`LogPanel`/`LogText`），方便 Godot 远端场景树排查和 selftest。R2 的 `EquipRack_*`/`JudgmentRack_*` 已随 R3 取消。

## 素材红线（CC BY-NC-ND 4.0）

- `assets/` 里的图必须与 `public/assets/image/` 中的源文件逐字节一致；只经 `tools/sync-assets.mjs` 复制。
- 禁止裁剪、缩放、重压缩、调色、抠图、做精灵图或另存衍生图。光影、材质、发光、mipmap、界面叠字都只在运行时渲染层发生，不回写素材。真实卡牌（含装备、乐不思蜀、闪电）不加合成文字层；只有程序生成的兵粮寸断占位牌才用 `add_face_label`。
- 需要新素材：改 `sync-assets.mjs` 的 `FILES` 清单并说明用途，不直接手工拷进仓库又不入清单。没有对应素材（如兵粮寸断）就用代码生成独立占位牌，并在 tooltip/README 明确标注，不能拿别的官方图改。
- 根 `NOTICE` 的署名/非商业/禁止演绎继续适用；不要把这些图提交进 git。

## 运行与验证

改任何脚本/着色器后至少跑：

```bash
GODOT="/d/Program Files/Godot_v4.8/Godot_v4.8-stable_win64_console.exe"
PROTO="$(cygpath -w "$PWD/godot/prototype")"
"$GODOT" --headless --path "$PROTO" -- --selftest        # 175 checks / 0 failed
"$GODOT" --headless --path "$PROTO" --quit-after 2
"$GODOT" --headless --editor --quit --path "$PROTO"
"$GODOT" --path "$PROTO" --resolution 1600x900 -- --shot=res://screenshots/table.png --demo=default
```

完整命令、`--demo=` 选项、截图清单、自检覆盖见 `README.md`；调研、接入建议与 R2 迭代记录见 `REPORT.md`。改动交互时同步更新 selftest 与 README 操作表。

## 清理

- `.godot/`、`assets/`、`screenshots/` 都可重建：前两者由 Godot 或同步脚本重造，截图由 `--shot` 重拍。
- 截图与素材副本已被本目录 `.gitignore` 排除，不要为了「提交完整」把它们加回版本库。
- 本目录不建 `tmp/`；一次性探针与补丁脚本放仓库根 `tmp/`（已忽略）。


## R4 补充约定

- 判定牌必须横置：`JUDGMENT_TAP_ROLL_DEG=-90°`；对手头顶 spacing 1.02，自己托盘板宽1.62/spacing .80；不要立着并排。
- 技能按钮 `hud.gd SKILL_BAR_POS=(28,448)` 手牌左侧；状态 `_skill_state idle/armed/used`；日志 kind=skill；数据在 mock_data.gd 赵云 skills(id=longdan)。
- 主动武器 `WEAPON_ACTIVE_ID="Spear"`；own loadout weapon=Spear；同步清单含 big-card/Spear.png，共25项；`_weapon_state idle/armed`、`_weapon_selected`最多2张，`_confirm_weapon_use`双卡飞行；单卡确认用 `_playing_card_b=null`。
- selftest 现 230 checks。
