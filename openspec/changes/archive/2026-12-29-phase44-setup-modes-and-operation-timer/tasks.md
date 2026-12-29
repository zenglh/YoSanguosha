# Tasks

## 1. 纯配置层与单测

- [x] 1.1 新增 `src/web/setup.ts`：`GameMode/TimerPreset/GameSetup/RuntimeSetup/LaunchPlan`、`DEFAULT_SETUP`、`MODE_CHOICES/TIMER_CHOICES/SETUP_NOTE`、`seatsForMode/modeForSeats/timeoutMsFor/runtimeForSetup/presetForRuntime/parseModePreset/parseTimerPreset/formatCountdown/timerBannerLabel/resolveLaunch`
- [x] 1.2 新增 `tests/phase44-setup-timer.test.ts`：URL 默认/组合/非法回退/旧参数直启；2/5 配置与毫秒映射；重启沿用/返回设置预选；倒计时 30/60/120/不限时；`askText` 默认为 30、60/120、剩余递减与不限时无 countdownMs/等待态无标签
- [x] 1.3 fake timers 单测：30/60/120 到期整点才走各自原 fallback；手动先答清除定时器；下一次询问重新计满（手动后/超时后）；不限时无定时器、远超时仍 pending、手动提交/取消正常；dispose 旧局不触发、新局 60 秒不受旧局 30 秒影响

## 2. Web 实现（引擎/AI/数据/随机流零改）

- [x] 2.1 `src/web/human-agent.ts`：更新注释明确 30/60/120 可配置与 0=不限时不启动定时器；fallback 内容/优先级/清理逻辑保持
- [x] 2.2 `src/web/request.ts`：`askText(request,human,timeoutMs=HUMAN_TIMEOUT_MS,remainingMs?)` + `timerProps`；45 个人类可操作返回全部由 `...timer` 附加配置时限/文案；等待态无时限；`BannerView.countdownLabel` 新增
- [x] 2.3 `src/web/main.ts`：`resolveLaunch` 首屏分支；`seatCount/activeTimer` 会话级状态；`new HumanAgent(timeoutMsFor(activeTimer))`；`bannerFor` 剩余时间、200ms UI ticker 仅 `table.syncTimer` + `syncGxTimer`、present/clearPendingUi/resetRoundState 清理；观星 `gxTimer`；`onChangeSetup→returnToSetup`；`resetRoundState` 共用；`advanceSeedForNextGame`；`startFromSetup` / `returnToSetup`；重开沿用且保留 600ms 短闩（设置开始不启用短闩）
- [x] 2.4 `src/web/table.ts`：`TableCallbacks.onChangeSetup`、`showSetup(preset,onStart)` 仅 #stage 内建原生 radio 表单并挂空独立日志栏；终局 `#btnChangeSetup` 次级按钮；`BannerView.countdownLabel`、`bannerTimer`/`chooserTimer` 与 `syncTimerNodes`、公开 `syncTimer(banner)` 仅刷新计时节点；选将/选项覆盖面板 `.overlay-timer`
- [x] 2.5 `src/web/style.css`：设置页/选项卡片选中态/勾选圆点/focus-visible/主按钮响应式；`.banner .timer` 有限/不限时；`.overlay-timer`；终局 `.restart-btn.secondary` 与 `restart-row` gap/wrap；不回归 phase41/42/43 样式

## 3. 真实 Chromium 产品页（独立端口 5188；脚本 `tmp/phase44-setup-mode-timer/scripts/run_phase44_e2e.py`）

- [x] 3.1 普通根 `/` 无参数：设置页在 #stage、日志栏独立可见、默认 1v1+30、空开/唯一主按钮/无 undefined；键盘方向键选模式再切回、Tab 到时限方向键选 60、Tab 到开始 Enter 启动真实选将并按60显示
- [x] 3.2 旧调试 `?players=2&seed=42&pace=fast` 直启回归；`?players=5&seed=45&pace=fast&timer=60` 直启5人并显示60秒
- [x] 3.3 从设置鼠标点开始 1v1+30 → 真实选将（5候选/1电脑/30秒）→ 选将 → 发牌 → 到达人类出牌（手牌/日志/30秒进度条）→ 倒计时2.4秒递减 → 真实点【杀】→目标→确定，日志推进
- [x] 3.4 从设置真实点选 5 人身份局+60 → 真实5人桌面（4电脑+自己/5角色/5候选主公）→ 选将 → 发牌 → 人类出牌阶段（60秒）→ 真实出【杀】→ 电脑打出【闪】→ 日志含完整5人开局与AI响应、无错误
- [x] 3.5 设置选 60 秒：真实等待约31.5秒同一出牌操作仍停留、日志/手牌未变、读数约29秒、随后手动出【杀】推进；设置选120秒：同样31.5秒不误触发、读数约89秒、随后手动出【杀】推进
- [x] 3.6 设置选不限时：选将/出牌仅显示「不限时」、无进度条；真实挂机33.6秒同一人类出牌操作仍停留、日志/手牌完全未变、按钮可用性不变；手动点【杀】→目标→确定正常出牌
- [x] 3.7 真实打到终局两局：终局同时显示重新开始(主)/更改设置(次)；重新开始沿用1v1+60、种子43→44+URL同步、phase41短闩仍吞真实指针点击且静默后正常选将；第二局(种子44)再真实到终局→更改设置回设置预选1v1+60、旧日志/座位/手牌/提示/倒计时/覆盖层全清、停留1秒无污染；改120秒开始→种子45 URL同步、120秒倒计时/进度条、无旧局残留

## 4. 文档与规范

- [x] 4.1 本 change：`proposal.md`、`design.md`、`tasks.md`、`specs/ui/table-feedback/spec.md`
- [x] 4.2 同步主 spec `openspec/specs/ui/table-feedback/spec.md`（同步 phase44 ADDED Requirements）
- [x] 4.3 决策档 `docs/decisions/20261229-开局设置与人类操作时限.md`：owner 口径、默认、URL 优先级/回退/写回、计时语义、原本是否计时、5 人沿用、生命周期、证据与未覆盖
- [x] 4.4 `CLAUDE.md` 更新目录 `src/web/setup.ts`、M1d 状态加 phase44 已实施待独立审查/人工验收、决策索引；不称已审/已人工验收
- [x] 4.5 证据报告 `tmp/phase44-setup-mode-timer/report.md`：实现文件、交互入口/URL、计时语义、5 人实测、测试数字/退出码、Chromium 证据索引、未覆盖/风险

## 5. 验证（精确数字/退出码见报告与 tmp 日志）

- [x] 5.1 `pnpm lint` 退出 0
- [x] 5.2 `pnpm test` 全量通过（含新增 13 例）
- [x] 5.3 `pnpm build` 退出 0
- [x] 5.4 `openspec validate phase44-setup-modes-and-operation-timer` 与 `--strict` 真实结果记录（不掩盖 warning/exit）
- [x] 5.5 最终再跑一轮 `pnpm lint && pnpm test && pnpm build`；停止自起 5188 服务，未动 owner 5173/其它端口
- [x] 5.6 独立对抗式审查：独立审查报告 `tmp/review-phase44/report.md`，结论「可签收（独立代码 + 真实 Chromium 关键路径；附非阻断建议）」
- [ ] 5.7 owner 人工验收（独立审查已签收、经 owner 授权已推 GitHub HEAD `1793c2a`；本条按本次梳理口径保留未勾，不由文档 worker 代签）
