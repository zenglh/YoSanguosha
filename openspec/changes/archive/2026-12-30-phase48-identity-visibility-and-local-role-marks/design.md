# Design — phase48 身份可见性与本地身份标记

## 1. 约束与目标

- 保留 phase46/47 的纯远程权威架构：规则、随机、日志裁剪、合法目标、超时托管只在 Node 后端；Web 只消费协议 DTO + 本地 UI 状态。不改 `src/engine/**`、`src/ai/**`、`src/data/**`、依赖与构建边界。
- 选将前本人真实身份、公开主公必须可见；隐藏角色不能让客户端从座位/随机推演，只能由服务端白名单投影决定。
- 本地猜测标记仅存本局客户端 UI，绝不发送服务器、不进协议答案、不影响规则/AI/日志导出/权威结算；新局/重开/改设置/刷新/断线清空，真实揭晓清除。
- 交互不侵入既有选目标/出牌/选牌/五谷/技能/悬停；三视口无新增重叠/裁切；键盘/读屏可读。

## 2. 版本决定：明确升 v3，不向 v2 偷塞

- 现役 `protocol/wire-v2` 是封闭形状合同（未知键拒绝），项目 v1→v2 既有纪律为「对已有帧增删改字段、改变含义或新增必须理解的帧必须升版」。本轮需要在选将前新增一个必读的服务端显示帧/状态，旧 v2 客户端无法理解也会按封闭守卫拒绝，因此**不**向 v2 加可选字段，直接升 v3。
- 产品、fixtures、测试与主 spec 全量迁移到 v3：`PROTOCOL_VERSION=3`；所有帧 `v:3`；hello `protocol:3`；`/healthz` protocol 3；bootstrap `{v:3,token}`；`src/server/**`、`src/web/**`、测试字面量与默认 `tests/web-client-support.ts` fixture glob 全部 v3。产品只接受 v3；v1/v2 返回 `UNSUPPORTED_VERSION`；`hello.protocol` 写 2 的 v3 帧回 `INVALID_MESSAGE`。
- `protocol/fixtures/v1/`、`protocol/fixtures/v2/` 原样保留为冻结历史（与 phase46 保留 v1 一致），不读、不双解析；现役 `protocol/fixtures/v3/` = v2 全量迁移 + 新 `identity.json` + 新非法例（identity 缺 state/未知键/seq 0/坏 role/缺 hand、v2 帧/hello 拒绝、v3 hello protocol 2 拒绝）。主 spec 新增 `protocol/wire-v3`；`protocol/wire-v2` 标注冻结历史并由 v3 继承其语义。
- 备选「在 `started` 加角色字段」不可行：`started` 在 `startSession()` 前发出，此时 `assignRoles` 尚未执行；为提前角色去改引擎顺序会碰 RNG/规则。备选「prompt 附身份字段」只能覆盖选将 prompt 且客户端需要额外合并逻辑，不如独立投影帧自然。

## 3. identity 帧的生成时机与顺序

- `GameSession.beginGame()` 仍先建 Room/玩家并推 `started`（seq 1，SeatRef 无角色），随后调用 `startSession`。引擎 `startSession` 同步执行牌堆与 `assignRoles`，在 `selectGenerals` 的首个 `room.askForChoice` 挂起时返回 Promise。
- `RemoteHumanAgent` 构造参数增可选 `onBeforeOpen?: () => void`；`open()` 在记录 `dependsOnSeq = channel.lastAssignedSeq` 之前调用它。`GameSession` 传入 `() => this.outbox?.emitInitialIdentity()`。`OutboxPresenter.emitInitialIdentity()` 幂等、只在未 started/未 ended 且房间已分配角色时推一次：`projectViewer({room, humanSeat, turnSeat:null}, viewerSeat)` → `channel.pushDisplay({v:3,t:'identity',state})`。`runStartSession` 在 `startSession` 返回后再兜底调用一次（幂等）。
- 因 `onBeforeOpen` 在首个选将询问建立前同步推 `identity`（seq 2），首个人类 prompt 的 `dependsOnSeq` 覆盖它：客户端必须先渲染并 ack identity 才释放选将 prompt 并由服务端起计时。`started` 仍 seq 1；首个 prompt 变成 seq 3；`identity` 占 display seq、走 FIFO/ack；不写日志、不发通知、不消耗随机、不改变引擎调用顺序。
- `projectViewer` 原逻辑 `roleVisible = player.isLord || player.seat === viewerSeat || !player.alive` 已符合隐私：选将时全员存活，故只有本人与主公非空；`isLord` 本身公开。`generalId:null/kingdom:null/hand:[]/handCount:0`、`turnSeat:null`，距离/攻击范围仍由引擎只读方法派生。`started.players` 形状不变。
- 同连接 restart：`GameSession.restart()` 重建新 Outbox/Remote 并重新 beginGame，新 `started` 后紧跟新 `identity`（新 gameId/种子），旧局对象已释放。真实揭晓仍由后续事件 `ViewerState`（阵亡 role 非空）与 `gameOver.outcome.revealedRoles` 提供，无新服务端状态。

## 4. 客户端状态与纯 reducer

- `src/web/client/identity.ts`（纯、无 DOM/网络/定时器/随机）：`LocalRoleMark`、`LOCAL_MARK_NOTE`、`nextLocalRoleMark`（无→忠臣→反贼→内奸→无）、`cycleIdentityMark`、`pruneIdentityMarks`、`seatRoleRevealed`。
- `ClientState.game.identityMarks?: Record<seat, LocalRoleMark>`（缺省不建空壳）。`store` 新增展示帧 `identity`：只 `viewer: message.state` 并推进 wire，不清局、不触发 playback/日志/grace。
- 新本地动作 `local/cycleIdentityMark {seat}`：仅 `connection.phase==='playing'`、无 outcome、非选将面板打开期间、seat 存在、非本人、`seatRoleRevealed` 为假（role null 且非主公且存活）时推进；否则返回原 state 引用。只改 `identityMarks`，不碰 `wire/viewer/logs/started`，不调用 transport/InteractionController。
- 清理：`started` 新局重建 game 对象（无 marks）；`local/newConnection`/`local/leave` fresh；断线/bye/致命错误经 `clearPromptScoped` 去 marks；`gameOver` 去 marks；`event` 按 `event.state.players` 中已公开/阵亡座位 prune 对应 mark，仍隐藏的保留。真实揭晓后 view-model 还以官方 role 覆盖，即使残留猜测也绝不显示成真相。

## 5. ViewModel 与显示语义

- `view-model.ts` 导出 `IdentityBadgeView`（`kind: 'self'|'lord'|'revealed'|'hidden'`、官方 `role`、`text`、本地 `mark`、`markable`、中文 `ariaLabel`/`title`）、`SelfIdentityView`、`ChooserIdentityModel`；`SeatView.identity`、`TableView.selfIdentity?`、`ChooserModel.identity?`。
- `buildSeatIdentity`：本人→self（role 真实；无角色同步中）；`visibleRole==='lord'||isLord`→lord「主公」；其余非空 role（阵亡/终局 outcome）→revealed「已揭晓：X」；否则 hidden「身份未知」或「标记：X」。只有 hidden 且 `phase==='playing' && !outcome && !selectionOpen` 时 markable=true。通用提示固定含 `LOCAL_MARK_NOTE`。
- 选将 `choice skill='general-selection'`：`chooser.identity = { self, lordSeat, lordName, lordIsSelf, lordLabel: '主公：你' | '主公：<name>' }`。所有面板中只有一个 `#chooserIdentity`，非选将/reveal/fault/hide 时清空隐藏。
- 终局 buildReveal 仍按原样显示全员揭晓行；牌桌座位徽章用 outcome.revealedRoles 覆盖成官方 revealed/lord。

## 6. DOM / CSS 与交互

- `src/web/ui/table.ts`：`buildTile` 的 `.nm` 拆成 `.nm-text` + 原生 `<button class="idbadge" type="button" data-seat>`；点击监听只挂一次，`event.stopPropagation()` 后调 `onIdentityMark(seat)`（app 只 dispatch `local/cycleIdentityMark` 并 `refreshUi`，不发送帧）。`syncTileStates` 原地更新同一 button 的 class/text/title/aria/dataset/disabled/tabIndex，因此键盘循环不会丢焦点。`markable=false` 用 `disabled` + `aria-disabled` + `tabIndex=-1`。旧 `.role` 装饰图标仅 lord 显示 lord 图，隐藏显示 unknown 图，revealed 非主公隐藏以免与真相矛盾。
- `syncSelf` 在 `.infobar` 生成 `#selfIdentity.self-identity.role-<role>`，内含 `你的身份：` + 放大的角色字 `.si-role`（clamp ≥16px），`title/aria-label` 明示仅自己可见；占位态缺失角色时保持旧 tag 兜底。
- `mount` 在 chooserBody 顶部建 `#chooserIdentity.chooser-identity`；`showChooser` 同步自定义 self/lord 徽章；`showReveal`/`showFault`/`hideChooser` 清空。
- CSS 追加 phase48：徽章位于姓名行，不覆盖 `.art`；官方=实心渐变/实心边框（主公金 `#ffe7a8→#c8a45c`，已揭晓按角色实色），猜测=暗底虚线 2px + `？` 前缀 + `标记：` 文本 + 角色色文字；未知=实线柔和中性。`.tile.dim` 改为仅压暗立绘/姓名/序号，已揭晓徽章保持全对比。本人/选将身份色：主公金、忠臣金橙、反贼红、内奸紫；`chooser-identity` flex-wrap，窄窗不溢出。
- 选将面板遮罩期间 `markable=false` 且 reducer 同步拒绝，避免 Tab 聚焦到遮罩后的按钮；选将结束立即启用。`stopPropagation` 让牌桌座位点击（选目标）不被徽章吞掉，徽章点击也不触发选目标。

## 7. 上游参考与取舍

- 只读查阅 `D:\GitRepository\QSanguosha`（HEAD `85baa7489`，未改/未编译）：`src/ui/rolecombobox.cpp/.h` 的 `RoleComboBox` 是国战/身份显示用的座位旁小控件，点击展开四势力（魏蜀吴群）排除框，用于国战势力猜测，并非身份局「忠臣/反贼/内奸」猜测；`image/system/roles/` 只有 `lord/unknown/各势力` 素材。
- 借鉴：座位旁常驻、可点击、本地玩家自用的标记控件概念；用「未知」中性态而非官方冒充。不照搬：四势力排除逻辑/图标切换（不适用于身份局）、不复制 GPL 代码或素材。改为身份局四角色循环（无→忠臣→反贼→内奸），以文字+图形+虚线区分猜测，不新增右键菜单/长按/持久化/多级设置等未要求复杂功能。

## 8. 测试与证据设计

- 协议：`tests/protocol/wire-v3.test.ts`（迁移自 wire-v2）校验 v3 目录 56 JSON、全部合法/非法清单、identity 帧封闭守卫、v1/v2/client hello 旧版本拒绝、v3 hello protocol 2 拒绝。
- 服务端：`tests/server/identity-frame.test.ts` 真实引擎/SessionHost 验证 started→identity→prompt 顺序与 ack 门槛、5 人本人/主公/隐藏、1v1 两种主公、重开新 identity；`tests/server/full-game.test.ts` 隐私扫描把 identity 与事件 `ViewerState` 一视同仁逐帧对最终 outcome 校验；`session-lifecycle.test.ts`/`loopback.test.ts` 更新 ack 门槛（started 仅 ack 不释放，ack identity 才释放）。
- 客户端：`tests/web-client-identity.test.ts` 覆盖纯逻辑循环/prune、store reducer 拒绝/独立/清理（started/newConnection/leave/断线/bye/gameOver/阵亡 prune）、view-model 选将/主公/本人/隐藏/猜测/揭晓徽章与 ARIA/title；`tests/web-protocol-fixtures.test.ts`、`tests/web-client-transport.test.ts` 等 v3 fixtures 全量消费。
- 真实浏览器：`tmp/phase48-identity/probes/{probe_layout,probe_interactions,probe_fullgame}.py` 经真实产品 bundle (`node dist-server/server.mjs --no-open --port 0`) + Edge Chromium headless，真实 DOM 点击/键盘/截图；布局覆盖 3 视口 × {5p 人类主公 seed7、5p 人类非主公 seed2、1v1 人类主公 seed42、1v1 电脑主公 seed0}；交互覆盖标记循环/键盘焦点/无 WS 帧变化/选目标/刷新/断线；整局覆盖 5p seed2 与 1v1 seed42 到终局揭晓、阵亡自动清标、重新开始与更改设置。

## 9. 边界与风险

- 本地标记完全信任本机客户端 UI；刷新/断线即清、不持久化、不防本机改内存；不含多人类/观战所以无同步语义。
- 选将面板覆盖牌桌时不允许标记（非必达），面板内明确显示本人/公开主公；关闭后立即可标。
- 证据为 Playwright 驱动的真实 Edge Chromium headless；未覆盖 Firefox/Safari/触屏/读屏软件实际朗读，仅 aria/title/焦点 DOM 校验；整局使用 `timer=unlimited&pace=fast` 的加速真实浏览器，不是 30 秒实时计时压测。
- 协议 v3 全量迁移触及字面量与 fixtures，但产品单仓同构同时构建 Web/后端，不承诺 v2 兼容；v1/v2 历史归档与证据均未改。
- 旧 phase45–47 归档/证据未改；主 spec 旧 `protocol/wire-v1` 保持历史原文，`protocol/wire-v2` 标注冻结。
