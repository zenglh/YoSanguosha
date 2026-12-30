# Tasks

> 状态（2026-12-30 收尾）：phase48 实施完成；独立对抗审查 r1 `tmp/review-phase48/report.md` 需修（H48-01 对比度、H48-02 禁用 aria/title 两项一般无障碍，S48-01 建议）→ 返修 `tmp/phase48-identity-fix/report.md` → r2 `tmp/review-phase48/r2.md` 定向复核 **H48-01/H48-02/S48-01 全部关闭、phase48 正式可签收、无剩余必改项**（独立代码/测试/真实 Edge 口径）。§0–§8 实施、返修与独立审查已办；官方归档与文档收尾见 §9；owner 人工验收/试玩未记录，保留未勾（7.4、8.5、9.4）。证据目录 `tmp/phase48-identity/`、`tmp/phase48-identity-fix/`、`tmp/review-phase48/`、`tmp/docs-cleanup-phase48/`。

## 0. 基线与范围

- [x] 0.1 记录 HEAD `ed094fe`、工作树干净；任务给定基线 122 files / 1910 tests、server 15 files / 293 tests。确认不改 `src/engine/**`、`src/ai/**`、`src/data/**`、依赖、构建边界配置；`git diff --name-only -- src/engine src/ai src/data package.json pnpm-lock.yaml` 为空。
- [x] 0.2 新建真实 change `phase48-identity-visibility-and-local-role-marks`（proposal/design/tasks/7 份 specs delta）；证据 `tmp/phase48-identity/`；不动 phase45–47 归档与旧证据。

## 1. 协议 v3 全量迁移 + identity 帧

- [x] 1.1 `src/protocol/types.ts`：`PROTOCOL_VERSION=3`；所有客户端/服务端帧 `v:3`，server hello `protocol:3`；`DisplayMessage`/`DisplayPayload` 新增 `{v:3,t:'identity',seq,state:ViewerState}`。
- [x] 1.2 `src/protocol/guard.ts`：只接受 v3，v1/v2/非法版本 `UNSUPPORTED_VERSION`；`hello.protocol must be 3`；`identity` 帧封闭 `{v,t,seq,state}` 且 `state` 复用 `viewerState` 同一守卫。
- [x] 1.3 `protocol/fixtures/v3/`：由 v2 全量迁移 55 JSON + 新 `identity.json` = 56 文件（54 合法 = 20 客户端 + 34 服务端；`invalid-client` 36、`invalid-server` 102，含 identity 缺 state/多键/seq 0/坏 role/缺 hand、v2 帧/hello 拒绝、v3 hello protocol 2）；`protocol/fixtures/v1/`、`v2/` 原样冻结不读。
- [x] 1.4 server/Web/test 全量字面量迁移 v3：`src/server/**`、`src/web/**`（`PROTOCOL_VERSION` 驱动 bootstrap 响应、hello、ack/answer/queryTargets/start/restart/leave）、`/healthz` protocol 3、`--handshake` protocol 3、错误文案；测试由 v2 fixtures 改为 v3。`tests/protocol/wire-v2.test.ts` 更名迁移为 `wire-v3.test.ts`（含 v3 identity 正反/版本拒绝断言）。

## 2. 服务端选将前身份投影

- [x] 2.1 `src/server/outbox.ts`：`emitInitialIdentity()` 幂等、只在未 started/ended 且已分配角色时推一次 `identity`，复用 `projectViewer` 白名单；不写日志/不碰引擎。
- [x] 2.2 `src/server/session/remote-human-agent.ts` 增可选 `onBeforeOpen`，在 `open()` 取 `dependsOnSeq` 前调用；`game-session.ts` 注入 `() => outbox?.emitInitialIdentity()` 并在 `startSession` 返回后幂等兜底。首个选将 prompt 的 `dependsOnSeq` 覆盖 identity（ack 覆盖后才释放并起计时）；restart 新局重新发。
- [x] 2.3 `projectViewer` 角色白名单保持（本人/主公/已阵亡）；`started.players` 无角色；引擎/随机/AI/数据零改动。

## 3. 客户端纯层：identity 帧、标记 reducer、ViewModel

- [x] 3.1 新增 `src/web/client/identity.ts`：`LocalRoleMark`、循环无→忠臣→反贼→内奸→无、`cycleIdentityMark`、`pruneIdentityMarks`、`seatRoleRevealed`、`LOCAL_MARK_NOTE`。
- [x] 3.2 `src/web/client/store.ts`：`identity` 帧只设 viewer 并推进 wire；`game.identityMarks?` + 本地动作 `local/cycleIdentityMark {seat}`（仅 playing、无 outcome、非选将面板打开、非本人、隐藏且存活）；仅改本地 marks，不碰 wire/viewer/logs；started/newConnection/leave/断线/bye/protocolError/gameOver 清空；event 按已公开/阵亡座位 prune。
- [x] 3.3 `src/web/client/view-model.ts`：`buildSeatIdentity`/`buildSelfIdentity`；`SeatView.identity`、`TableView.selfIdentity?`、`ChooserModel.identity?`（仅 general-selection，含本人真实身份 + 主公：你/名字）；hidden 可标判定；终局 outcome.revealedRoles 覆盖显示官方真相。

## 4. UI / 无障碍 / CSS

- [x] 4.1 `src/web/ui/table.ts`：选将面板 `#chooserIdentity`（self/lord），非选将/reveal/fault/hide 清空；对手 tile 姓名行 `.nm-text` + 原生 button `.idbadge`（点击 stopPropagation → `onIdentityMark`；原地更新保持焦点；不可标 disabled/tabIndex -1）；看板 `.infobar` 生成 `#selfIdentity` 大徽章（≥16px 角色字，aria/title 仅自己可见）；旧 `.role` 图标对 revealed 隐藏避免矛盾。
- [x] 4.2 `src/web/app.ts`：`isDisplayMessage` 纳入 `identity`；`onIdentityMark` 只 dispatch 本地 reducer + `refreshUi`，不发送任何协议帧。
- [x] 4.3 `src/web/style.css`：官方实心主公金印/已揭晓按角色实色、隐藏中性实线「身份未知」、猜测暗底虚线 2px + 问号前缀 + 「标记：」文字 + 角色色、本人/选将大徽章角色色、窄窗 flex-wrap；`.tile.dim` 仅压暗立绘/姓名/序号保持已揭晓徽章可读。

## 5. 自动化测试

- [x] 5.1 协议：`tests/protocol/wire-v3.test.ts`（v3 fixtures 全部合法/非法清单、identity 正反、v1/v2 旧版本与 hello.protocol 2 拒绝）、`tests/web-protocol-fixtures.test.ts`、`tests/web-client-transport.test.ts` 等 v3 全量迁移。
- [x] 5.2 服务端：`tests/server/identity-frame.test.ts`（5p 非主公 debug.seat=2、1v1 seed42/seed0、真实整局重开新 identity/gameId/seq、ack 门槛、隐私白名单）；`tests/server/full-game.test.ts` 隐私扫描覆盖 identity 帧；`session-lifecycle.test.ts`/`loopback.test.ts` 更新 ack identity 门槛后全绿。
- [x] 5.3 客户端：`tests/web-client-identity.test.ts` 11 例（纯循环/prune、store identity 帧/reducer/拒绝/独立/清理/阵亡 prune/终局/断线、view-model 选将/主公/本人/1v1/揭晓/ARIA/title）。

## 6. 真实浏览器证据（Edge Chromium，真实产品 bundle）

- [x] 6.1 布局：`probes/probe_layout.py` → `out/layout-report.json` + 24 张 `select-*`/`play-*` 截图；3 视口 1280×785/1024×640/800×600 × {5p 人类主公 seed7、5p 人类非主公 seed2（忠臣）、1v1 人类主公 seed42、1v1 电脑主公 seed0}；选将前 `#chooserSelfIdentity`/`#chooserLordIdentity` 与 `#selfIdentity` 文案/角色正确；每座位徽章文本/kind/markable/disabled/aria/title；无文档溢出/出界/压立绘/互相重叠；console/pageErrors/bad/failed 全空；12/12 cases failures 0。
- [x] 6.2 交互：`probes/probe_interactions.py` → `out/interactions-report.json` + 截图；5p seed2 真实 prompt 待答时鼠标 4 档循环（含虚线 2px/实线 1px、每步 WS sent/recv 58/56 不变、日志/角色/requestId 不变）、双座位独立、键盘 Enter/Space/Enter 焦点保持；出牌 prompt 选 `indulgence`（cardId 39）后点合法目标座位徽章只循环标记且 `.targeted` 为空/confirmed 禁用态不变，点该座位立绘正常 `targeted=[1]` 且确认可用，确认后标记保留；1v1 seed42 隐藏 AI 对手 4 档循环每步 WS 22/20 不变；刷新回设置（idle、marks null、badges 0）再开始新 gameId g2 选将无旧标记；杀自起后端进入 disconnected、`identityMarks` 清空、断线遮罩「连接已断开」。
- [x] 6.3 整局：`probes/probe_fullgame.py` → `out/fullgame-report.json` + 截图；5p seed2 aggressive 真打到终局（11 回合、winnerSeats [2,4]、91.49s、driver_errors []、console/pageErrors/bad/failed 全空）：标记 seats1/2/4 → 阵亡 seat2 时自动清其标记保留 {1,4} → gameOver 清空全部，牌桌「已揭晓：内奸/反贼/反贼」+「主公」，揭晓层全员真实身份；点「重新开始」新 gameId g2/seed3，新选将无旧标记、self/lord 更新为「你的身份：反贼」「主公：电脑0」，再选将后可重新标记。1v1 seed42 真打到终局（9 回合、winner [0]、44.87s、mark 于 AI 对手 → 阵亡即清、牌桌「已揭晓：反贼」、揭晓「你（主公）/电脑1（反贼）」）；点「更改设置」回 setup idle、marks null、badges 0，再开始新 gameId g4/seed43 选将无旧标记。

## 7. 门禁与文档

- [x] 7.1 初版最终门禁真实数字入报告与 tasks：`pnpm lint` exit 0；`pnpm test` 124 files / 1925 tests；`pnpm test:server` 16 files / 297 tests；`pnpm build` exit 0（36 modules，CSS 45.72kB / JS 191.73kB gzip 51.71；server tsc+esbuild 成功）；`openspec validate phase48-identity-visibility-and-local-role-marks --strict` valid exit 0；`openspec validate --all` exit 0 33 passed / 0 failed（32 主 spec + active phase48）；`--all --strict` exit 1 30 passed / 3 failed 仅既有三个 warning。日志 `tmp/phase48-identity/logs/final-*.log`。（独立审查后返修最终门禁见 §8.3，以其为准。）
- [x] 7.2 同步主 spec（`protocol/wire-v3`、`web/identity-display` 新增 2 个 capability；`protocol/wire-v2` 冻结、`server/product-host`、`server/node-host`、`web/remote-client`、`web/embedded-engine-removal` 更新为 v3 措辞）、架构决策档 phase48 节、`CLAUDE.md` 当前事实；不改历史归档。已写入 `tmp/phase48-identity/report.md`。`git diff --name-only -- src/engine src/ai src/data package.json pnpm-lock.yaml` 为空。
- [x] 7.3 独立对抗审查/修复循环与签收（由 coordinator 另派；实施者不自签）。r1 `tmp/review-phase48/report.md`（2026-12-30）：**需修**——H48-01 白字红/紫渐变角色徽章对比度低于 WCAG AA（旧 rebel 最小 2.72、renegade 2.34）、H48-02 禁用隐藏徽章 aria/title 仍承诺点击/循环（两项一般无障碍），S48-01 选将首 prompt 前短暂可标窗口（建议）；协议 v3 隐私/顺序、标记功能/生命周期/键盘/目标独立、三视口布局、真实完整局与全部门禁通过。返修见 §8 与 `tmp/phase48-identity-fix/report.md`。r2 `tmp/review-phase48/r2.md`：H48-01/H48-02/S48-01 全部关闭，**phase48 正式可签收**，无剩余必改项（保留边界见 8.4）。
- [ ] 7.4 owner 人工验收/试玩（含默认自动开系统浏览器观感、真实键盘/读屏人工体验）；实施者不代勾。

## 8. 独立审查返修（H48-01 / H48-02 / S48-01，2026-12-30）

- [x] 8.1 **H48-01 对比度**：`src/web/style.css` 增 `:root --role-{lord,loyalist,rebel,renegade}-{top,bottom,ink,edge}` 单源变量，tile revealed / `#selfIdentity` / chooser 身份摘要全部引用同一组变量；红/紫渐变压深为 rebel `#8f2b21→#5f1812`（字 `#fff6f2`）、renegade `#5a3fa0→#3b2676`（字 `#fff`）；新增 `tests/web-client-identity-contrast.test.ts` 3 例读真实 CSS 计算 sRGB 对比：rebel 最小 2.72→7.78、renegade 2.34→7.91（全渐变 0..100% 每 1% 采样 ≥4.5），lord 7.87 / loyalist 7.54 / revealed 通用 5.53 / 隐藏未知 14.02 / 可标 15.19 / hover 12.44 / 猜测忠臣 14.81 / 反贼 9.39 / 内奸 10.98 全部 ≥4.5；先写红测 `tmp/phase48-identity-fix/logs/red-regression.log` 失败（min 2.72）后绿 `green-regression.log`。真实 Edge 重截 `fix-self-rebel-{select,play}.png`、`fix-self-renegade-{select,play}.png`、`live-revealed-rebel-seat4.png`、`live-revealed-renegade-seat1.png`、`full-5p-terminal.png` 并记录 computed color/gradient/fontSize（revealed rebel `rgb(255,246,242)` on `rgb(143,43,33)→rgb(95,24,18)` 10px/800；renegade `rgb(255,255,255)` on `rgb(90,63,160)→rgb(59,38,118)`；self `.si-role` 16.34px/900；chooser `.ci-role` 18.06px/900）。
- [x] 8.2 **H48-02 禁用 aria/title + S48-01 identity-only 窗口**：`view-model.ts buildSeatIdentity` 按 `markableEnabled` 分支：禁用未标 aria `电脑N：身份未知。本地标记，仅自己可见，不代表真实身份，不影响规则。当前阶段不可标记。`/title `电脑N：本地标记，仅自己可见，不代表真实身份，不影响规则。当前阶段不可标记`；禁用已标写「当前不可切换」；均不含「点击/循环」，仅可标才给动作提示。`table.ts` 既有 disabled/aria-disabled/tabIndex 不变，真实 DOM 选将 3 场景（5p seed7/seed2、1v1 seed42）全部 `disabled=true aria-disabled=true tabIndex=-1 data-markable=false` 且 aria/title 无点击循环（`probes/probe_fix_a11y.py` → `out/fix-a11y-report.json` failures 0）。S48-01：`identity.ts selfGeneralSelected` 要求权威 `viewer` 中本人 `generalId` 非空字符串；`store local/cycleIdentityMark` 与 `view-model markableEnabled` 同条件（并保留非 general-selection 面板守卫）；新增 store/view 测试：started→identity（无 prompt、self.generalId null）拒绝标记、marks undefined、view markable false + aria 非动作；带 self.generalId null 的事件仍拒绝；真实 game-started 类事件带已选武将后 view markable true / reducer 接受；`promptClosed` 但尚未有权威武将仍拒绝。正常真实局标记不回归（layout/interactions/fullgame/reveal-live 全过）。
- [x] 8.3 返修后最终门禁（日志 `tmp/phase48-identity-fix/logs/final-*.log`）：`pnpm lint` exit 0；`pnpm test` **125 files / 1931 tests passed**（初版 124/1925 + 新增 contrast 1 文件 3 例 + identity 文件 +3 例）；`pnpm build` exit 0（36 modules，CSS `index-nFxRWe8G.css` 46.82kB gzip 9.15，JS `index-CMnNCqDN.js` 192.14kB gzip 51.79）；`pnpm build:server` exit 0；`pnpm test:server` **16 files / 297 tests passed**；`openspec validate phase48-identity-visibility-and-local-role-marks --strict` valid exit 0；`openspec validate --all` exit 0 **33 passed / 0 failed**。真实 Edge 抽验四探针全过：`probe_fix_a11y`、`probe_layout`（12 cases failures 0）、`probe_interactions`（3 场景 failures 0）、`probe_fullgame`（5p seed2 91.54s 628steps、1v1 seed42 44.58s 307steps，failures 0）；`probe_reveal_live` 5p seed37 在 208.34s/210.93s 截到终局暗幕前的已揭晓反贼 seat4 与已揭晓内奸 seat1（marks 同步 prune，console/pageErrors/bad/failed 空；240s 探针上限未到 outcome，不称该探针终局）。全部新证据在 `tmp/phase48-identity-fix/`，旧 `tmp/phase48-identity/` 未覆盖。报告 `tmp/phase48-identity-fix/report.md`。
- [x] 8.4 独立审查定向复核 H48-01/H48-02/S48-01 关闭与最终签收（由 coordinator 另派；实施者不自签）。r2 `tmp/review-phase48/r2.md`（2026-12-30）结论：**H48-01 关闭、H48-02 关闭、S48-01 关闭；phase48 正式可签收，无剩余必改项**。独立核对：新对比度全梯度 ≥5.53:1（r2 按 WCAG sRGB 公式独立重算渐变每通道 1001 点：rebel 7.776、renegade 7.915、lord 7.867、loyalist 7.540、revealed 通用 5.532；隐藏 14.025/可标 15.189/hover 12.439/猜测忠臣 14.810/反贼 9.387/内奸 10.979）；真实 Edge 复跑 `probe_fix_a11y` failures=[]，5p seed7/seed2、1v1 seed42 禁用徽章 `disabled=true aria-disabled=true tabIndex=-1 data-markable=false` 且 aria/title 无点击/循环、可标态恢复动作提示；S48-01 双侧共用 `selfGeneralSelected` 权威 `generalId` 条件、identity-only 拒绝且真实正常局标记无回归。r2 独立门禁（日志 `tmp/review-phase48/probes/r2/`）：`pnpm lint` exit 0；`pnpm build` exit 0（36 modules，CSS `index-nFxRWe8G.css` 46.82kB gzip 9.15、JS `index-CMnNCqDN.js` 192.14kB gzip 51.79；server exit 0）；`pnpm test -- --reporter=dot` exit 0 **125 files / 1931 tests passed**；`pnpm test:server` exit 0 **16 files / 297 tests passed**；定向 identity-contrast + identity exit 0 **2 files / 17 tests passed**；`openspec validate phase48… --strict` valid exit 0；`validate --all` exit 0 **33 passed / 0 failed**。保留边界：对比度为 WCAG 数学核算 + Chromium computed style/截图，未用 NVDA/VoiceOver 实际语音或视障测试，未测 Firefox/Safari/触屏；r2 未重跑完整两局（实现者返修后 fullgame 失败 0：5p seed2 91.54s/628steps、1v1 seed42 44.58s/307steps；r2 复跑交互/布局/a11y 三探针与全量测试，返修未触及 prune/gameOver/重开逻辑）；`probe_reveal_live` 为 5p seed37 中盘 208.34s/210.93s 截取（240s 上限未到 outcome，不称终局），r2 未另跑该长局。
- [ ] 8.5 owner 人工验收/试玩；实施者不代勾。

## 9. 归档与文档收尾（2026-12-30，独立审查签收后）

- [x] 9.1 归档前主 spec 核对：phase48 的 7 份 delta 与主 spec 逐 Requirement/Scenario 同文（`tmp/docs-cleanup-phase48/compare-specs.py` → `compare-specs.out`：ALL DELTA ITEMS MATCH MAIN）。修改的 5 个主 spec 需求/scenario 数与 HEAD 相同、无旧需求丢失：`protocol/wire-v2` 5 reqs/8 scenarios（delta 只替换「v2 独占与版本切换」并更名 2 个 scenario 为历史口径）、`server/node-host` 8/19、`server/product-host` 4/6、`web/embedded-engine-removal` 4/4、`web/remote-client` 6/9；新增 `protocol/wire-v3` 6 reqs/10 scenarios、`web/identity-display` 4/5。`protocol/wire-v3`、`web/identity-display` 单独 `--strict` valid exit 0；`protocol/wire-v2` 主 spec 标注冻结历史合理（Purpose + 版本需求 + 历史 scenario，其余原文保留）。核对脚本 `check_reqs.py`/`check-reqs.out`。
- [x] 9.2 官方归档：正文已同文无缺口，`pnpm exec openspec archive phase48-identity-visibility-and-local-role-marks --yes --skip-specs` exit 0 → `openspec/changes/archive/2026-12-30-phase48-identity-visibility-and-local-role-marks/`（`--skip-specs` 避免重复应用；工具 tasks 统计见日志）。归档后 `openspec list` active 0、`openspec list --archived` 46、`openspec validate --all` exit 0 **32 passed / 0 failed**（32 主 spec；归档前为 33 = 32 主 spec + active phase48）；`validate --all --strict` 仍 exit 1，仅既有三项 warning `cards/tricks`、`engine/equipment`、`ui/table-feedback`（非 phase48 引入）。日志 `tmp/docs-cleanup-phase48/`。
- [x] 9.3 文档同步：`CLAUDE.md` 协议/健康/握手 v3、phase48 状态签收+归档、目录与归档统计、下一 change `phase49`；架构决策档 phase48 节与 `docs/README.md`、`docs/里程碑清单.md` 状态同步；新增 `docs/decisions/20261230-身份可见性与本地标记.md` 记录 owner 反馈、规则（本人/公开主公/阵亡与终局揭晓可见）、上游 RoleComboBox 核查、无障碍对比/aria 修复、边界。不改源码/测试/配置/证据，不 commit/push。详见 `tmp/docs-cleanup-phase48/report.md`。
- [ ] 9.4 owner 人工验收/试玩（含默认自动打开系统浏览器观感、真实键盘/读屏人工体验）；与 7.4、8.5 同一事项，保留未勾。
