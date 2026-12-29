# Proposal

## Why

Owner 在 item 84 对五谷丰登明确提出（并选定第一项）：「全员选完再一起入各人手牌：亮出全部并在五谷区展示，已选灰化标人，最后统一发放，余牌弃置。符合您的原话，但有意偏离官方/上游的中间时点」。

2026-12-29 只读调研（`tmp/research-wugu-cardsel/report.md` A 部分）实测：本项目旧实现与官方/上游规则层一致——亮出存活人数张后逐人询问，选中即在 `onEffect` 里 `obtainCard`，下一位被问前前一位已进手牌；上游 `AmazingGrace::onEffect → Room::takeAG` 也是逐个立即 `addCard`。但旧 Web 没有公共牌区：人类只在全屏 `.chooser` 暗幕里看到剩余可选牌，AI 选牌期间人类看不到亮牌/谁选了哪张，已选牌立刻离开候选并进入私手牌。owner 要的是不同的、更有过程感的产品口径。本 change 只做五谷丰登及其必要的通知/公共展示/日志/测试/文档；**不开始 item 83 技能/武器选牌改造**。

## What Changes

1. **引擎（A-ENG，最小专用延迟，不改成通用框架）**
   - `onUse` 照旧按使用牌时存活人数（含使用者；无懈/禁止/阵亡不改亮牌数）从牌堆顶取牌、一次性发 `CardsRevealed`；`takeFromDrawPile/drawOne` 的洗回与随机流原样不动。
   - `onEffect`：仍按原行动顺序、从当前剩余亮牌中询问/剩 1 张自动选；选后只从 `pool` 移出并把 `{chooser, card}` 记入本次用牌的 `UseExtras.gracePicks`，随后发新通知 `AmazingGracePicked {player, card}`；**不 obtain、不改任何手牌、不发 `CardsObtained`**。
   - `onUsed`（正常结算尾与异常 `finally` 同一入口）：按选择顺序逐条 `shift` 并 `obtainCard(chooser, card, {reason:GetCard, skillName:'amazing_grace'})` 真实移动；随后余牌 `PoolLeftover` + 自然进弃牌；最后发新终态通知 `AmazingGraceFinished {by}`。`extras.graceClosed` 幂等防重入；中途异常时已选仍发、余牌仍弃，不丢不复制。
   - AI/HumanAgent 协议零改动：仍答同一 `CardChosenAsked.visible=remaining`；AI 仍从当前剩余按原价值选择，不读自己手牌，不因延迟改变同种子分配；人类超时 default `visible[0]`、forcedFallback/取消规则不动。
2. **Presenter 最小新通知**：`Notify.AmazingGracePicked='amazingGracePicked'`（公开选中记录，牌尚未入手）与 `Notify.AmazingGraceFinished='amazingGraceFinished'`（整批发放与余牌处理完成，可清场）。保留 `CardsRevealed`/`CardsObtained`/`PoolLeftover` 原语义；`CardsObtained` 仍只在实际进手牌时发。
3. **Web 公共五谷区**：`table.ts` 在 `#stage` 的 `.table > .band` 内建常驻 `<section id="graceZone" class="gracezone">`，`syncGrace` 原地增量渲染 `<button class="grace-card">`（牌图、中文牌名、花色点数、已选标签）。`CardsRevealed(amazing_grace)` 显示全部 N 张；`AmazingGracePicked` 把该牌留在原位灰化并标「你·已选 / 电脑N·已选」；`AmazingGraceFinished`/新局清空。五谷期间中央出牌/牌堆/字幕让位、座位可暂让；面板只覆中央带，不压独立日志栏与底部手牌/按钮；窄窗牌略收窄单行/区内横滚。
4. **原位直接点选**：`src/web/grace.ts` 纯状态投影给出 `GraceView` 与可点集合；`card-chosen(amazing_grace)` 不再生成全屏 chooser 选项（`answer.ts` 返回 undefined；其它区域/弃牌堆选牌继续原面板）。轮到人类时未选亮牌为可聚焦的真实 `<button>`，鼠标左键/Enter/Space 一次即用该牌真实 `Card` 应答 `HumanAgent`（先乐观标已选防双击，引擎 `AmazingGracePicked` 确认）；已选 disabled、不可再点；Banner 文案改「请在五谷区选择一张亮出的牌」，倒计时/超时不变。
5. **统一发放的可见批次与节拍**：引擎逐人真实移动时 Web 对 `CardsObtained(skill='amazing_grace')` 与 `PoolLeftover` 只入 `history/pendingLog` 和字幕，不逐张 render/hold；`AmazingGraceFinished` 到达时清场并一次 render：所有座位手牌数/内容、人类新手牌、全部「获得了」日志同一帧出现。`pace.ts` 增加 `AmazingGracePicked` 慢 420/快 200、`AmazingGraceFinished` 慢 700/快 360；`AMAZING_GRACE_REVEAL_MS` 慢 600/快 260 仅用于 `CardsRevealed(reason='amazing_grace')`，不拖慢再起/反间/火攻。无音频/皮肤/复杂动画。
6. **日志/隐私**：亮出一次全牌名；每次选中新增公开 `info` 行「X 从五谷丰登亮出的牌中选择了【牌】花色点数」；真实入手只在统一发放时沿用原 `obtain` 行「X 从五谷丰登亮出的牌中获得了…」；余牌行不变；Finished 不写日志。所有观察者看到的均为亮牌池公开信息，不读 AI 暗手牌、不提前写「获得」。
7. **清理**：`beginGame` 清 `grace`；`Table.mount` 重建 `#graceZone` 并清旧按钮；`SessionGate` 继续丢弃旧 generation 通知/停留后写入；终态/引擎异常 finally 都到 Finished 清场。`clearPendingUi/present` 不清公共展示（选完到发放之间要继续显示），只由 Finished/GameStart/重开清。

## Impact

- 修改：`src/engine/types.ts`（UseExtras 两个五谷专用字段）、`src/engine/presenter.ts`（2 通知）、`src/engine/cards/tricks.ts`（amazingGrace 三钩子）、`src/web/main.ts`、`src/web/table.ts`、`src/web/style.css`、`src/web/answer.ts`、`src/web/request.ts`、`src/web/log.ts`、`src/web/pace.ts`。
- 新增：`src/web/grace.ts`、`tests/phase42-wugu-engine.test.ts`（11 例）、`tests/phase42-wugu-web.test.ts`（5 例）、本 change、决策档 `docs/decisions/20261229-五谷丰登延迟统一发放与公共五谷区.md`、真实产品浏览器证据 `tmp/phase42-wugu/`。
- 测试更新：`tests/table-pacing.test.ts`（新增两通知逐值/亮出专属表）、`tests/web-labels.test.ts`（五谷提示与 chooser 路由）；既有 tricks/play-log 等断言最终结果未改、继续通过。
- 不改：将池/牌表/标准108/其它牌规则/AI 决策偏好/随机流/引擎与 AI 的其余文件；无新增依赖；不 commit/push。

## Non-Goals

- 不做 item 83 技能/武器选牌入口/高亮/装备槽改造；R4 丈八、phase41 重开/选将/日志分区/手牌花色全部保留不回归。
- 不把五谷延迟抽成通用「延迟获得框架」，不改顺手/五谷以外任何 `obtainCard` 调用，不改 `CardsObtained` 对其它来源的逐条语义。
- 不改官方/上游本身，不把本 change 描述成「上游规则如此」；这是 owner 明选的产品口径偏离，最终归属/余牌/洗回与旧规则完全一致。
- 不新增音效/语音/动画系统；CSS 只做描边/灰化/选者标签/轻微过渡。
