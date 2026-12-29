# Tasks

## 1. 引擎：五谷丰登延迟记录、统一发放、终态通知

- [x] 1.1 先写失败回归 `tests/phase42-wugu-engine.test.ts`（新通知/时点断言；改造前 10 失败 1 通过复现旧行为）
- [x] 1.2 `src/engine/types.ts` `UseExtras` 增五谷专用 `gracePicks?: {chooser,card}[]`、`graceClosed?: boolean`；不建通用延迟框架
- [x] 1.3 `src/engine/presenter.ts` 新增 `Notify.AmazingGracePicked='amazingGracePicked'`、`AmazingGraceFinished='amazingGraceFinished'`（公开选中/整批完成清场）
- [x] 1.4 `src/engine/cards/tricks.ts`：`onUse` 照旧亮 `alive.length` 张并初始化 extras；`onEffect` 只选/`pool.splice`/记 `gracePicks`/发 Picked，不 obtain；`onUsed` 按序 shift→`obtainCard(skillName:'amazing_grace')`→余牌 PoolLeftover/进弃→`graceClosed`→Finished；正常/异常 finally 幂等
- [x] 1.5 AI/HumanAgent/随机流未改；`askForCardChosen.visible=remaining`、剩1自动、超时 default/forcedFallback 规则保留
- [x] 1.6 引擎测试 11 例：5人通知顺序与手牌时点、8人、1v1剩1自动 Picked、短牌堆洗回顺序/次数、两堆空、无懈跳过+余牌、双无懈恢复、中途非法应答异常统一发/余弃/不重发/Finished、目标预校验全弃、连续两次五谷隔离、陆逊/孙尚香不误触

## 2. Web：公共五谷区、原位点选、批呈现、节拍、日志

- [x] 2.1 新增纯状态 `src/web/grace.ts`（`GraceState/GraceCardView/GraceView`、`nextGraceState`、`markGracePicked`、`buildGraceView`、`graceChoiceCard`、`isAmazingGraceRequest`、`isGraceBatchedDistribution`）
- [x] 2.2 `src/web/table.ts`：`TableView.grace`、`TableCallbacks.onGracePick`；`.band` 内建常驻 `section#graceZone`；`syncGrace` 以 `data-card` 复用真实 `button.grace-card`，可点/等待/已选灰化标人；aria-label 含牌名花色点数与状态；`mount`/sync(undefined) 清场
- [x] 2.3 `src/web/style.css`：`.band{position:relative}`；`#graceZone` 深色面板绝对居中只在牌桌中央带；`.center.grace-open` 隐藏字幕后让位；牌宽/间距/描边外发光/hover/`:focus-visible`/已选灰化+金底选者标签/轻微过渡；≤900px 牌略收窄单行或区内横滚；不动 phase41 手牌角标/日志分区/重开样式
- [x] 2.4 `src/web/main.ts`：presenter `grace=nextGraceState(...)`；buildView 注入 `grace: buildGraceView(grace,current,human)`；`onGracePick` 乐观标已选→`humanAgent.submit(真实Card)`；`beginGame` 清 grace；`present/clearPendingUi` 保留展示至 Finished
- [x] 2.5 `src/web/main.ts` 批呈现：`CardsObtained(skill='amazing_grace')`/`PoolLeftover` 期间只更新日志/字幕不 render/hold；Finished 清 state 后一次 render；其余 CardsObtained 不变
- [x] 2.6 `src/web/answer.ts`：`chooserOptions` 对五谷返回 undefined；其它区域/固政等仍原面板。`src/web/request.ts` 人类提示「请在五谷区选择一张亮出的牌」（倒计时/等待/超时不变）
- [x] 2.7 `src/web/log.ts`：新增 Picked `info` 行「X 从五谷丰登亮出的牌中选择了…」；Finished 返回 []；CardsObtained 仅在真实发放时沿用「获得了…」；余牌不变
- [x] 2.8 `src/web/pace.ts`：HOLD_MS 增 Picked 420/200、Finished 700/360；`AMAZING_GRACE_REVEAL_MS` 600/260 仅五谷 reason；`main.ts` 按 reason 选用
- [x] 2.9 Web 纯函数测试 `tests/phase42-wugu-web.test.ts` 5 例：状态投影/不可变幂等/已选不可抢、可点集合/直接应答校验、批次判定、chooser 路由与提示、日志顺序/公开/不提前获得；更新 `tests/table-pacing.test.ts` 逐值与 `tests/web-labels.test.ts` 五谷文案/无 chooser

## 3. 真实产品页浏览器端到端证据（`tmp/phase42-wugu/`）

- [x] 3.1 独立端口 `127.0.0.1:5188` 真实 Vite 产品入口（非组件 harness/非注入 ViewModel），脚本 `e2e_lib.py`/`run_1v1.py`/`run_game.py`；真实鼠标/键盘路径，仅观察 DOM Mutation trace
- [x] 3.2 1v1 自然种子30 慢档 1280×785：人类第2回合真实点手牌五谷→确认→五谷区亮2张全部可点→鼠标点第2张无懈可击♠J→原位灰化「你·已选」、手牌仍5、电脑1仍2→电脑1自动剩1标记「电脑1·已选」、手牌仍未变→Finished同帧手牌5→6（新增无懈可击♠J）、电脑1 2→3、五谷区清空、日志两条选择先于两条获得；无 console/pageerror
- [x] 3.3 多人 5 人自然种子6 fast 1280×785：人类回合使用五谷亮5张全部可点→点第2张赤兔♥5→电脑3/4/0/1依次各取一张（最后电脑1剩1自动）全部原位标人→选完前人类手牌3/座位计数[4,4,2,4]不变、日志仅亮出+选择→Finished同帧人类手牌3→4（新增赤兔♥5）、座位数[5,5,3,5]、5条获得日志同批、五谷区清空
- [x] 3.4 较窄/较矮视口真实 5p 种子6 fast：1024×640、800×600 截图与 DOM rect（`right<=log.left`、`bottom<=hand.top`；800 下5张全部可见单行）；控制台零错误
- [x] 3.5 真实页面键盘 Enter 点选（`run_1v1_kb.py 30 kb`，原生 button 一次选中）、30s 超时 fallback `visible[0]`（`run_1v1_timeout.py 30 timeout`）实机复核；Space 未单独实机（同原生 button 语义/纯函数覆盖），1v1 真机亦观察 AI 剩1自动标记；报告如实列未单独覆盖项

## 4. 文档与规范

- [x] 4.1 本 change `proposal.md`/`design.md`/`specs/cards/tricks/spec.md`（MODIFIED 五谷丰登）/`specs/ui/table-feedback/spec.md`（ADDED 公共五谷区与原位点选、统一发放批呈现与节拍）/`tasks.md`
- [x] 4.2 主 spec 同步：`openspec/specs/cards/tricks/spec.md` 五谷 Requirement 改延迟口径；`openspec/specs/ui/table-feedback/spec.md` 追加两项 phase42 Requirement
- [x] 4.3 决策档 `docs/decisions/20261229-五谷丰登延迟统一发放与公共五谷区.md`：owner 明选、官方/上游逐人立即获得事实、故意偏离、通知时序/风险/测试/证据/未自签
- [x] 4.4 `docs/bug-log.md` 追加真实问题/口径变更（B-30：五谷无公共展示且选中即入手不符 owner 口径）；`CLAUDE.md` 仅更新事实状态（phase42 已实施待审/验收，不称过审/已验收）
- [x] 4.5 证据报告 `tmp/phase42-wugu/report.md`：根因、设计、测试名/结果、实机覆盖/未覆盖、风险、原始 trace/截图索引

## 5. 验证

- [x] 5.1 `pnpm lint` 退出 0（`tmp/phase42-wugu/lint.log`）
- [x] 5.2 `pnpm test` 退出 0：102 files / 1572 tests passed（含新 engine 11 + web 5；既有全部通过；`tmp/phase42-wugu/test.log`）
- [x] 5.3 `pnpm build` 退出 0：`tsc --noEmit && vite build` 成功（`tmp/phase42-wugu/build.log`）
- [x] 5.4 `openspec validate phase42-amazing-grace-delayed-distribution-showcase` 真实结果与 warning 记入报告（见报告 §验证）
- [x] 5.5 最终再跑一次 `pnpm lint && pnpm test && pnpm build`（结果见报告；两次均绿或如实记差异）
- [x] 5.6 编码 agent 与审查 agent 分离的独立对抗式审查：独立审查报告 `tmp/review-phase42/report.md`，结论「可签收（独立代码/文档审查口径）；人工试玩验收归 owner」
- [ ] 5.7 owner 人工试玩验收（独立审查报告明确归 owner；未单独记录完成，保持未勾）
