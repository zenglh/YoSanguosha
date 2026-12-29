# Tasks

## 1. 终局重新开始

- [x] 1.1 `src/web/seed.ts`：`explicitSeed` / `successorSeed` / `nextGameSeed`（显式后继无符号 +1 溢出归 0；默认每次新随机）
- [x] 1.2 `src/web/session-gate.ts`：`SessionGate` 对局代号闸门；`main.ts` presenter/flashButton/copyLog/exportLog/startSession 回调全部校验
- [x] 1.3 `src/web/human-agent.ts`：`dispose()` 取消旧局兜底计时器、断开回调、不再应答旧 Promise
- [x] 1.4 `src/web/main.ts`：`beginGame()` 整局重建（Room/Player/HumanAgent/AiAgent/UI 状态清零）；`restartGame()` 仅终局受理且清 `outcome` 防重复点击
- [x] 1.5 `src/web/table.ts`：`mount` 重入安全、监听/`#uiTooltip` 只一套；终局揭晓层内置真实 `<button id="btnRestart">`（仅 reveal 显示、focus-visible、Enter/Space）
- [x] 1.6 `src/web/style.css`：重开按钮与焦点样式；`chooser.reveal` 让位/暗幕规则适配独立日志栏

## 2. 选将候选悬停/聚焦武将信息

- [x] 2.1 `src/web/info.ts`：`generalCandidateTooltip(objectName)` 从 `generals.json`+`skills.json` 展示全部一般技能 + 标注「主公技」的 lordSkill 完整原文
- [x] 2.2 `src/web/tooltip.ts`：挂载牌桌舞台内的 `position:absolute` 信息卡；纯函数 `placeNearPointer`/`placeAnchored` 翻边夹取；锚定卡片稳定
- [x] 2.3 `src/web/table.ts`：普通选择项改真实 `<button>`；整卡 `data-info`+`data-anchor=card`；`focusin/focusout/Esc` 同一浮层；切换/隐藏清理
- [x] 2.4 `src/web/main.ts`：选将 `choice` 选项注入 `generalCandidateTooltip` 模型

## 3. 牌桌舞台与独立日志栏分区

- [x] 3.1 `index.html` + `style.css`：`#app` 两列 grid 壳，`#stage` 牌桌舞台（relative/overflow hidden），`aside.log#logPanel` 独立兄弟栏
- [x] 3.2 `src/web/table.ts`：`mountLogPanel()` 将日志栏挂 `#app`、每局重建；`.table`/arrow/chooser 留 `#stage`；tooltip 留 `#stage`
- [x] 3.3 选将/局中观星/终局层均限定在 `#stage`；日志栏可见、滚动、复制/导出不受遮挡
- [x] 3.4 真实浏览器多分辨率复核（`tmp/ui-restart-tooltip/layout_evidence.py`、`restart_evidence.py`）

## 4. 手牌实体牌花色点数标识

- [x] 4.1 `src/web/names.ts`：`cardFaceMark(card)` 四花色符号/中文名/标准点数/红黑 tone；实体牌才映射、虚拟/非法不编造
- [x] 4.2 `src/web/table.ts` `syncHand`：实体牌追加 `.suit-mark`（data-suit/rank/tone、aria-label），虚拟候选保留 `.src-badge`
- [x] 4.3 `src/web/style.css`：纸色高对比角标、字号下限、`pointer-events:none`、选中/悬停态
- [x] 4.4 真实浏览器证据（`tmp/ui-restart-tooltip/hand_suit_evidence.py`）：四花色种子17、默认随机、多分辨率/窄窗、真实点击角标、龙胆虚拟候选

## 5. 测试与验证

- [x] 5.1 `tests/phase41-ui-restart-tooltip.test.ts` 19 例（种子后继/默认随机/SessionGate/HumanAgent.dispose/51 将全部技能/定位几何；r1 增 2 例 `withSeed` 地址栏参数保真/连续后继幂等）
- [x] 5.2 `tests/phase41-hand-suit-mark.test.ts` 8 例（四花色/点数边界/108 张/虚拟不伪造/非法值）
- [x] 5.3 真实浏览器证据落盘 `tmp/ui-restart-tooltip/evidence/`（hover、layout、restart explicit/default、hand-suit；独立端口 5188）
- [x] 5.4 全量 `pnpm lint && pnpm test && pnpm build` 全绿（结果见报告与决策档）
- [x] 5.5 OpenSpec delta 与主 `openspec/specs/ui/table-feedback/spec.md` 同步、决策档、bug-log 追加、`CLAUDE.md` 事实状态
- [x] 5.6 编码 agent 与审查 agent 分离的对抗式审查：r3 定向复核由 `tmp/review-phase41-r3/report.md` 签收（结论「r3 通过，phase41 可签收（仅代码/文档独立审查口径；人工真机验收仍归 owner）」；r1/r2 报告 `tmp/review-phase41/report.md`、`tmp/review-phase41-r2/report.md`）
- [ ] 5.7 人工真机试玩验收（待 owner；截至归档未单独记录完成，保持未勾）
- [ ] 5.8 归档 change（已于 2026-12-29 归档；owner 人工验收未单独记录，不代勾）

## 6. 首轮独立审查退回项返修（r1，2026-12-29）

- [x] 6.1 重要：真实物理双击「重新开始」第二击误选新局候选并跳过选将 → r1 曾用 400ms 固定 `Date.now()` 短闩（只忽略 `click.detail > 0`，键盘 `detail === 0` 立即放行）；**r2 复审退回：400ms 固定墙钟被约 469ms 慢双击与 200ms 三连击第三击（≈434ms）击穿，已由 r3 单调滑动静默期替代（见第 7 节）**
- [x] 6.2 一般：窄/矮窗选将顶被居中溢出裁掉且滚不回 → `.chooser` 改 `justify-content:flex-start` + 内层 `.chooser-body{margin-block:auto}` 安全居中 + `scroll-padding-block`；桌面仍垂直居中，溢出从顶部 padding 起排可滚
- [x] 6.3 一般：显式种子重开地址栏仍旧值 → `seed.ts::withSeed` + main `syncSeedToUrl()` 在显式模式重开时 `history.replaceState` 更新 `seed` 并保留其它查询参数/hash；默认无 seed 不写参数
- [x] 6.4 建议：`?debug=overlap|interaction` 报告挂 body fixed 可压日志 → `debug.ts::show` 改为 prepend 到 `#stage`，CSS 改 `position:absolute; max-width:100%; max-height:45%; overflow:auto` 受舞台裁剪
- [x] 6.5 建议：手牌 ARIA 声明收准 → `.hand .c` 仍为既有非聚焦 `div`、不改键盘系统；决策档/报告只声明视觉与文本标识，不宣称读屏/键盘可操作
- [x] 6.6 新增/更新测试与真实浏览器证据：单测 17→19 例（+2 `withSeed`）；`tmp/ui-restart-tooltip-fix/` 下 chooser 几何（7 视口）、double-click（1024×640/1280×785/1920×1080 + 键盘 Enter/Space 短闩内立即选）、显式 URL/日志/导出/刷新一致、debug 报告、旧功能回归
- [x] 6.7 全量 `pnpm lint && pnpm test && pnpm build` 全绿（实际数字见 `tmp/ui-restart-tooltip-fix/report.md`）
- [x] 6.8 独立审查 agent 复审：r2 复审报告 `tmp/review-phase41-r2/report.md`（一般/建议项全关闭，仅重要 1「真实双击重开误选新将」未完全关闭）；该重要项已由 r3 返修关闭，最终复核见 `tmp/review-phase41-r3/report.md`
- [ ] 6.9 owner 人工真机验收、归档 change（change 已于 2026-12-29 归档；owner 人工验收未单独记录，保持未勾）

## 7. r2 复审退回项返修（r3，2026-12-29）：重开指针短闩改为单调时钟滑动静默期

- [x] 7.1 根因：r1 的 400ms 固定 `Date.now()` 闩只挡首击后 400ms 内的指针点击——r2 真实 Chromium 实测第二击 469.2ms（≤Windows 默认 500ms 双击阈值）与三连击第三击 434.2ms（200ms 间隔）仍命中覆盖旧按钮中心的「太史慈」候选自动开局；且 `Date.now()` 非单调，系统校时/回拨会使闩异常延长
- [x] 7.2 新增纯逻辑 `src/web/pointer-latch.ts::PointerLatch`：`arm(now, ms)`、`shouldSwallow(detail, now)`（仅 `detail>0` 且静默期内吞掉并把截止续到 `now+ms`；`detail===0` 立即 false 不续期）、`clear()`；时间由调用方注入，内部不读墙钟/不碰 DOM
- [x] 7.3 `src/web/table.ts`：字段改 `pointerLatch = new PointerLatch()`；`mount` 清除；`latchChooserPointer(ms)` 用 `performance.now()` arm 并写 `data-pointer-latch-until`；候选 click 用 `shouldSwallow(event.detail, performance.now())` 被吞时更新 dataset 并 return，接受的非 reveal 选中（含键盘 detail0）先 clear 再 `onPick`；`src/web/main.ts` `RESTART_POINTER_LATCH_MS = 600`
- [x] 7.4 单测 +7（`tests/phase41-ui-restart-tooltip.test.ts` 19→26 例，总 100 files / 1556 tests）：600ms 初始窗 120/350/469/500ms 各吞并续期、三连 200+200ms（detail2 同处理）、500+500 四连滚动续期、t1=300 后续期使 t2=600 仍挡、过期不复活与 clear、detail0 键盘/AT 不消耗不续期、re-arm/非正窗口
- [x] 7.5 真实 Chromium（独立 5188，1024×640 `?players=2&seed=43&pace=fast`，逐场景新上下文真打到终局，真实 `page.mouse.click`/`dblclick`/`page.keyboard`，capture 记录 `isTrusted/detail/performance.now/latchedBefore`）：10 场景全 PASS，证据 `tmp/ui-restart-tooltip-fix-r3/evidence/timing/{summary.json,timeline.txt,*.json,*.png}`、脚本 `tmp/ui-restart-tooltip-fix-r3/probe_timing_r3.py`
- [x] 7.6 全量 `pnpm lint && pnpm test && pnpm build` 退出码 0：**100 files / 1556 tests passed**（1549+7），`tsc --noEmit` 通过，`vite build` 65 modules、248ms、CSS 29.86 kB、JS `index-SSkeC3lG.js 336.81 kB (gzip 90.18 kB)`；日志 `tmp/ui-restart-tooltip-fix-r3/final-chain.log`
- [x] 7.7 r3 独立审查快速复核：`tmp/review-phase41-r3/report.md` 通过并签收（仅重点复核重要 1；人工真机验收仍归 owner）
- [ ] 7.8 owner 人工真机验收、归档 change（change 已于 2026-12-29 归档；owner 人工验收未单独记录，保持未勾）
