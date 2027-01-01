# Proposal

## Why

owner 在 phase49 上线后给出 2880×1462 真实截图反馈：手牌选择时顶部/选中反馈被遮挡；武将牌占位过大；中间出牌展示区域太小；牌堆和弃牌堆像小图标挤在左下方。随后 owner 追加核心要求：对手不应四张并列上方，应散列在牌桌中央四周，并需考虑 6–8 人。

复现确认：该截图对应 CSS 视口约 1600×812、DPR 1.8（2880×1462 物理像素），命中 phase49 的 compact 档。根因是旧 M2 的尺寸/位置预算：手牌上浮 8–11px 但 `.hand` `overflow-y:hidden` 顶部内边距只有 9px，选中环与焦点环越过滚动盒被裁；座位/自牌布局以顶部横列中心为目标，出牌展示只有 56px 宽；牌堆只有 38px 宽；对手位置只有行/列，没有环周模型。属于纯呈现/比例问题，不改规则。

## What Changes

1. **新增纯布局 `layoutTableStage(opponentCount, stageWidth, stageHeight)`**（`src/web/client/table-layout.ts`）：按舞台尺寸与对手数 N=1..7 产出 tier、座位/自将/牌堆/出牌/手牌尺度、中央带、牌堆带、手牌安全区与环周 `ring[]` 坐标；`Table.mount` 与 `ResizeObserver` 写入 `.table[data-p50-tier]` 的 CSS 变量与每席 `--p50-tile-x/y`，不改 seat/action 顺序。
2. **环周坐席**：fluid/dense 的 N=4 为左外低、左上内、右上内、右外低；N=1/2/5/6/7 有各自对称槽位（顶排 1/2/3/4/5 席 + 外侧低位两张）；自己保持左下。narrow 800×600 的 N≤4 用四角错层，N=5..7 对手收为 96 宽两排错层环列（自将仍 118）。高位座位压两翼牌堆同列、低位外席在两侧；出牌主面与座位/牌堆按矩形防重叠。
3. **比例重排**：武将宽缩放为常规上限 176（1920×1080 从 214 缩到 176；owner 1600×812 从 168 缩到 144）；超宽 2560 舞台放宽一档到 196 后封顶。牌堆/弃牌与同档座位等宽（fluid/dense 同值，narrow 82 略小一档），原版牌背，纸签贴在牌背下缘。出牌单张主角为最大图幅（owner 178px、1920×1080 196px、2560 224px；dense 110、narrow 80），列式纸签展示玩家/目标/回应关系。
4. **多牌展示**：同一时刻两张（使用+响应）时 fluid/dense 收到按环内可用宽高计算的 `--p50-play-multi-w/h`（owner 145px、dense 90px；空间充足时 2560 可达单张宽度），牌面在上、纸签在下；narrow 保持单张图幅、两张横排并列、纸签在侧。AOE 单张多目标由现有 `describeUse` 标签完整呈现；只布局现有 `playback.feed`，不造历史。
5. **手牌安全区**：`.hand` 统一 `padding: safe-top safe-x safe-bottom`（fluid 18/8/4、dense 16/8/2、narrow 16/6/2），选中上浮收到 -6px、hover -4px；自栏高度、手牌卡宽与目录其余控件位置由同一纯函数产出，确保选中/焦点/悬停的边框与阴影都在滚动盒可见区内、卡底不出视口。
6. **对手注脚与装备**：全档统一卡下一行姓名+身份徽章+序号；手牌数纸签移入 `.art` 右下角叠放，不占位；fluid 桌面档对手明置装备改原版整牌 26px 小图叠在卡左下（Blade/Halberd 用 card/ 回退），不扩环周占位；dense/narrow 沿用隐藏对手装备的既有紧凑边界。
7. **其余调整**：idle 直选轻提示也显示居中的大号阶段题字作为中央留白锚点（出牌/判定登场即让位）；提示条按两翼/外席间可用宽自适应，多行时主角同步收窄；test 更新与新增；决策档/CLAUDE 记录实现自检事实。

## Impact

- 改动：`src/web/client/table-layout.ts`、`src/web/ui/table.ts`、`src/web/style.css`、`tests/web-client-seat-layout.test.ts`、`docs/decisions/20261231-Web水墨UI设计基线.md`、`CLAUDE.md`、本 change。
- 不改：规则/引擎/AI/数据/协议/服务端/依赖/锁/原版素材字节；未运行 `sync-assets`，未改删 `public/assets`。
- 已知边界：牌堆数字计数与真实弃牌顶牌在协议 v3 `ViewerState`/`GameEvent` 中不存在（无牌堆数、弃牌堆内容字段），本轮守协议边界只显示原版牌背与「牌堆/弃牌」纸签，不伪造数字或牌面；`#clientNotice`/观星等仍沿用 phase49 结论；真机性能帧率/读屏软件/Firefox/Safari 未测。
