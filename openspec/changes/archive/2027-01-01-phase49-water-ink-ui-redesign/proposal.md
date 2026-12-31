# Proposal

## Why

Web 产品当前仍是 phase38 至 phase48 沿用并局部叠加的暗色金饰界面。功能已齐，但视觉把浓墨重金与旧托盘控件放在主角位置，原版牌面反被边框、牌外血点与大面板压住。更具体地说：

- 牌桌把对手画成 `full/<key>.png` 无框立绘 126×145 小块，又用牌外勾玉重复显示体力；原版武将整卡顶部的静态圆珠与真实 `hp/maxHp` 无关，形成两套冲突的体力信息。
- 选将把五张原牌塞进带标题、副标题、右侧常驻说明与大按钮的深色面板，玩家先读界面再找牌。
- 过河拆桥、顺手牵羊等 `choose-card` 走全屏深色 `.chooser` 卡片列表；五谷虽已改成公共亮牌区，却点了立即提交，外观仍是深色面板。
- owner 已看过四轮原型并于 2026-12-31 选定方案 1。设计定稿已归档 `docs/design/ui-water-ink/`，决策见 `docs/decisions/20261231-Web水墨UI设计基线.md`。需要把它变成可执行、可审查、可逐段交付的正式蓝图。

本 change 只建立实施规范；产品仍运行 HEAD `2cf3078` 的已交付界面。

## What Changes

1. **设计系统与开局、点将（M1）。** 以《江天向晚》淡彩纸墨令牌重做基底；原创江天插画与纸面水色底进入 `src/web/art/` 作为可跟踪运行资产，Noto 两族以自托管子集加系统回退呈现。开局设置改为整屏淡彩插画与纸签单选，不改变模式、时限、旧 URL、连接失败重试。选将改为五张等大原版整卡加唯一确认，先本机选、可取消、确认才提交；技能只在悬停或键盘聚焦时出淡纸 tooltip，悬停不改选中。
2. **牌局主体（M2）。** 自己与对手都渲染原版 `general/<key>.jpg` 整卡，外托薄纸衬。原卡顶部叠加独立 `hp-hud`：按权威 `maxHp` 生成槽位，`hp` 亮暗并写数字，整排不透明纸签覆盖原印刷静态圆珠。状态纯函数处理危血、濒死、负血、不屈、阵亡、翻面、横置与上限变化。手牌、装备、判定、牌背、牌堆继续用原版 `big-card/`、`card/`、`system/card-back.png`，统一纸托与朱砂选中环；重排自己、技能、手牌、计时与对手区域，日志保持独立旁栏并换纸面皮肤。
3. **交互收敛（M3）。** 新增中央选牌模型与组件，承接全部 `choose-card`（过河拆桥、顺手牵羊、寒冰剑、反馈、烈刃、猛进、固政、巧变、不屈）以及五谷丰登：中央展示真实原牌或牌背，点选只改本机草稿，点「背景」或 Esc 清高亮，唯一确认才提交。五谷保持亮出全部、依次选、原位标选者、全选完统一发放。直接选目标改为中央一行轻提示；仅当权威 `targets` 已无未选合法后继且可提交时自动提交，多目标仍用确认，右键确认出牌保留。其它 `choice`、`respond-card`、`select-cards`、`discard`、`choose-player(s)`、`invoke-skill`、观星、终局、断线与设置错误只统一克制皮肤与可读性，不重做规则。清理旧暗色死样式与不再使用的原版控件素材清单。
4. **不变量。** 纯远程协议 v3 与服务端权威不变；`src/engine/**`、`src/ai/**`、`src/data/**`、`src/protocol/**`、`src/server/**` 目标零改动，不新增协议 DTO。没有新增运行时依赖。原版素材字节不改、不滤镜、不重压缩、不裁剪，选中与降权只用牌外包装或独立覆盖层。phase41 至 phase48 的计时、原位选牌、观星、身份对比度、禁用 aria、本地标记、重开短闩与免票启动全部回归。
5. **验证。** 新增 HUD、选将草稿、中央选牌草稿、直接目标提交策略等纯函数测试；更新因批准交互变化而失效的旧断言，不绕过。真实 Edge Chromium 跑真实产品构建动态端口，按 M1、M2、M3 留三视口截图、DOM 矩形、计算样式、键盘/焦点、WS 帧计数与完整对局证据。最终执行 lint、build、全量 test、test:server、`openspec validate phase49-water-ink-ui-redesign --strict` 与独立审查。owner 人工试玩不代勾。

## Impact

- 新增运行资源：`src/web/art/`（原创最终背景、自托管字体子集与许可、可选画笔源留档）、`src/web/ui/` 新中央选牌与 HUD 呈现模块、`src/web/client/` 新纯呈现/草稿模块、对应 `tests/`。
- 主要改动：`src/web/ui/table.ts`、`src/web/ui/tooltip.ts`、`src/web/ui/guanxing.ts`、`src/web/app.ts`、`src/web/client/{view-model,interaction,setup}.ts`、`src/web/style.css`、`scripts/sync-assets.mjs`（仅 M3 清理不再用的控件素材复制清单）、`index.html` 仅必要注释。
- 不改：`src/engine/**`、`src/ai/**`、`src/data/**`、`src/protocol/**`、`src/server/**`、`package.json` 依赖、构建边界规则、协议夹具、`public/assets/**` 源文件。
- 规范：新增主能力 `web/water-ink-ui`；修改 `ui/table-feedback` 中被批准基线直接取代的既有需求（开局设置、选将悬停、五谷展示与点选、倒计时呈现）。`web/identity-display`、`web/remote-client` 语义全部保留并作为回归约束。
- 分阶段：单一真实 change `phase49-water-ink-ui-redesign`，内部 M1、M2、M3 三个交接段。中间态允许新旧皮肤短暂混搭且不宣称完工；M3 结束才算基线交付。
