# Tasks

## 1. 盘点与纯模型

- [x] 1.1 盘点 v3 协议 11 类 `PromptBody.kind`、`prompt-view.ts` 全部 `invoke-skill` 文案分支与引擎 `askForSkillInvoke` 调用点；按行为/文本结构划定短是/否技能询问边界（不硬编码刚烈/不建技能白名单）。
- [x] 1.2 新增 `src/web/client/decision-dock.ts`：`SkillDecisionDockView`、`parseShortSkillInvoke`（`是否发动技能：【X】？` / `是否继续发动【X】？` 锚定解析、原样保留技能名/标点）、`buildSkillDecisionDock`（只收 `invoke-skill` 短句，时限取同一 `TimerDisplay`）。
- [x] 1.3 `view-model.ts` 输出 `TableView.decisionDock`；短询问不生成 `banner`（中央旧小字移除），长段技能询问与其它 10 类 prompt 原样保留 banner。

## 2. 右下决策签呈现与布局

- [x] 2.1 `layoutTableStage` 增 `dockBottomOffset`（fluid `7+handH+4`、dense `6+handH+4`；narrow 单行横签放信息条上方 `selfbarH+infoH+2=220`）；`Table.applyStageLayout` 写 `--p52-dock-bottom`。
- [x] 2.2 `Table` 在 `.selfbar` 内建一次 `#skillDecisionDock[role=group][hidden]`（`.dd-lead`/`.dd-row`/`.dd-skill`/`.dd-timer[role=timer]`）；整帧同步文字/属性，`syncTimer` 仅刷时限小签；`showReveal/showFault/showSetup` 收起；默认 pointer-events:none、不建监听、不抢焦点、不拦按钮。
- [x] 2.3 `style.css` 追加 phase52 段：全不透明暖纸渐变 `#fefbf3→#faf5e8→#f6eedc`、细墨边、内描线、淡暖洗；引导句 15px/600 `#243f4f`（dense/narrow 14px）、技能名 Noto Serif SC 900 `#8d3122`（大桌面 30px / 较矮 fluid 28px / dense/narrow 24px）、时限独立 13px 小签（不限时中性墨青 / 限时深朱砂文字）；无省略裁剪、允许 anywhere 换行；narrow 单行横签右缘 450、底 y380。
- [x] 2.4 真实 Edge owner 1600×812@DPR1.8 同态 before/after：旧 `.banner` 14px/400 透明裸字 x530.1..765.9,y531.5..554.5 → 新签 x1071.8..1286,y568.7..628.4（214.2×59.8），技能名 30px/31.5px rgb(141,49,34)，确认/取消逐值不动；无手牌卡/座位/牌堆/牌面/按钮交集（仅 `.handhdr` 透明右段 2028.4px²、可见标签交集 0）。

## 3. 真实对局与多视口验证

- [x] 3.1 自然对局【刚烈】（identity5 seed30 pick1 夏侯惇，伤害后不限时）与【洛神】（seed6 pick0 甄姬，准备阶段；timer=30 倒计时/超时，timer=60 有限档宽小签矩阵）；截图自看。
- [x] 3.2 1920×1080、1600×1000、1600×812 owner、1366×768、1280×720、1024×640、800×600 实时 resize 矩阵（不限时 + 有限档两轮）：技能名 30/30/30/28/28/24/24px 单行、不溢出；fluid/dense 与 platter 同右缘且签底距 `.hand` 上缘约 4px；narrow 单行横签零交集；console/pageerror/network bad 全空。
- [x] 3.3 有限档 30 秒真实洛神：标签 30→1 秒持续刷新，dt≈30.27s 服务端 `promptClosed p2 timeout` 后签 hidden、零 p2 answer、日志「你 放弃发动【洛神】」、下一 play prompt 回中央 banner。
- [x] 3.4 真实点击 `#btnConfirm`：answer 5→6 唯一新增 invoke true（p7）；日志刚烈判定【无懈可击】♠J 不为红桃生效→电脑3 无法弃牌受 1 伤害（3→2）；后一步收起。真实点击 `#btnCancel`：唯一新增 invoke false，日志「你 放弃发动【刚烈】」。hit-test 确认坞不拦点击、焦点仍 BODY。
- [x] 3.5 记录保留边界：narrow 改单行横签（两行放不下且会盖确认/取消，初版 matrix 实测重叠后修正）；fluid/dense 仅与 `.handhdr` 透明右段容器盒及 `.selfbar` 祖先盒有交集；6–8 人 debug 高人数未另跑自然真机（布局单测 count 5..7 不漂移）；极端未知长名换行为边界。

## 4. 测试、文档与门禁

- [x] 4.1 新增 `tests/web-client-phase52.test.ts` 11 例（分类/解析/保留、边界长句与非 invoke、fixture 路由、view-model 不限时/限时递减到0、长段仍 banner、确认/取消单帧与 promptClosed 收起、超时零发送、切换更新/回落、dockBottomOffset 精确值与高人数、CSS 静态合同与 WCAG 对比度）。
- [x] 4.2 更新 `tests/web-protocol-fixtures.test.ts` 对两份短 invoke fixture 升级断言 decisionDock 完整字段且 banner 缺省；其它 prompt 断言 decisionDock 缺省、banner 原文；不弱化既有断言。
- [x] 4.3 决策档 `docs/decisions/20261231-Web水墨UI设计基线.md` 追加 phase52 批准来源/决定/量化/边界；`CLAUDE.md` 只记实施自检与待审事实（不伪造归档/签收/主 spec 同步）。
- [x] 4.4 最终门禁落盘 `tmp/phase52-decision-dock/logs/{lint-final,test-final,build-final,build-server-final,test-server-final,openspec-strict-final,openspec-all-final,openspec-all-strict-final}.log`：`pnpm lint` exit0；`pnpm test` **134 files / 2036 tests passed**；`pnpm build` exit0（42 modules，CSS `index-B02GysRv.css` 156.86 kB gzip28.57、JS `index-D7SjPIij.js` 234.27 kB gzip63.89）；`pnpm build:server` exit0；`pnpm test:server` **16 files / 297 tests passed**；`openspec validate phase52-skill-decision-dock --strict` exit0 valid；`validate --all` exit0 **36 passed / 0 failed**；`--all --strict` exit1 **33 passed / 3 failed** 仍仅既有 `cards/tricks`/`engine/equipment`/`ui/table-feedback`。
- [x] 4.5 独立只读复核由 coordinator 派发并完成：首轮 `tmp/review-phase52/report.md` 结论需修，仅一项一般 P52-01（18 条长说明 `invoke-skill` 仍落旧中央透明小字）；短签/narrow/行为质量与门禁通过 → 按 `tmp/dev-fix-phase52-p52-01.md` 返修（§5）→ 增量复核 `tmp/review-phase52/r2.md` **P52-01 关闭、无剩余必改项、phase52 可正式签收**（独立源码/全量测试/真实 Edge 自然观星与七视口口径）。实现 worker 未自签；复核结论由独立复核 worker 给出。
- [ ] 4.6 owner 真机观感与人工验收未记录，不代勾。

> 实施记录：最终门禁结果、截图/JSON 路径与残余边界写入 `tmp/phase52-decision-dock/report.md`。active change 未归档，主 spec 仍 35 capability；不宣称已签收。

## 5. P52-01 返修（独立审查后 · 全部 invoke-skill 接管）

- [x] 5.1 `decision-dock.ts` 改为任何 `invoke-skill` 均产出模型：两种短句结构 → `variant:'short'`（字段/外观/位置不变）；其余全部 → `variant:'long'`（`lead`、`skillLabel(skill)` 标题含未知稳健回退、`text`=权威全文）；`view-model` 对全部 invoke-skill 令 banner 缺省；非 invoke 10 类不变。
- [x] 5.2 `Table` 增 `.dd-body`（仅长变体显示原文）、`data-variant`、`.table[data-decision-variant]`；隐藏/切换清空 body/属性并恢复让位；`syncDockTimer` 仍只刷时限；无新监听/不抢焦点/`pointer-events:none`。
- [x] 5.3 `style.css` 增 P52-01 长变体段：同不透明暖纸/墨边/淡影；引导15/14px、技能名30/28/24px serif 900 `#8d3122`、独立13px时限；正文 `#1b3645` 500 fluid16/1.65、dense15/1.6、narrow15/1.55，无省略/裁剪/内滚/缩字，对比最低10.952。fluid/dense 居中纸面板于两牌堆之间、底距 `.hand` 上缘4px；narrow 居中纸面板 x124..456、y底379、顶行横排，必要时让位中央非交互展示（narrow 另让位两堆装饰牌背），关闭恢复；短签 CSS/位置/行为逐值不变。
- [x] 5.4 测试：`tests/web-client-phase52.test.ts` 11→**16 例**，新增真实 `buildPromptView` 4短+18长 inventory（含最长观星80字，huangtian有受益者、shensu①②、jijiu自救/他人、luanwu、tieqi有/无目标、songwei、niepan、jushou、fangzhu、beige、fangquan、qiaobian三阶段）、未知/空 skill 回退、18长句逐一路由无旧 banner、长变体限时递减、长变体确认/取消/超时、短长短切换；CSS 合同加长变体字号/不截断/不内滚/居中变量/让位/正文对比>10；`web-protocol-fixtures` 同步 `variant:'short'`（不弱化）。
- [x] 5.5 真实 Edge（Windows headless，真实产品 bundle+Node 后端，port=0 隔离并停止）：自然 `identity5 seed38 pick2` 诸葛亮【观星】80字（第4回合准备阶段 p5）owner 1600×812@DPR1.8 **before/after**：before 用 `git archive HEAD` 独立构建 phase51 bundle + 当前 server `--static`（同 hash `index-D6EXuXum.css`/`index-Df1s7Y61.js`）实测旧中央 `.banner` x466..830、y468.5..554.5（364×86，4行透明14px/21px/400 rgb(53,87,102)，timer12.5px）→ after 长签 x472..824、y443.1..628.4（352×185.3），引导15px、技能【观星】30px/31.5px 900 rgb(141,49,34) 单行、时限13px rgb(61,91,104) 独立、正文16px/26.4px 500 rgb(27,54,69) 4行完整80字无裁剪；左/右堆净距12/12px、到 `.hand` 上缘4px；与手牌卡/`.hand`/两堆/座位全盒及可见子项/确认取消/按钮/信息条/可见 handhdr标签交集0（仅透明 handhdr 右段7744、祖先 selfbar；中央让位 rect0）。截图 `before-long-guanxing-owner1600x812.png`、`after-long-guanxing-owner1600x812.png`，数据 `out/before-long-guanxing.json`、`out/after-long-guanxing.json`。
- [x] 5.6 真实 Edge 长签 7 视口实时 resize（1920×1080、1600×1000、1600×812、1366×768、1280×720、1024×640、800×600）：rect 尺寸/行数/字号见 design P52-01 表；技能名30/30/30/28/28/24/24px 全单行；正文4/4/4/5/5/6/4行，全部 scrollW==clientW、无 X/Y 裁剪；fluid/dense 左/右堆净距12或8px、底到 `.hand` 上缘约4px、可操作/可见元素交集0；narrow 全部检测项交集0；console/pageerror/failed/httpbad 全空；截图 `after-long-matrix-*.png` 自看 owner/1366/dense/narrow 清晰可读、无旧小字/混色。
- [x] 5.7 真实 Edge 长签行为：确认 p5Answers 0→1 唯一 `{answer:{kind:'invoke',value:true},requestId:'p5'}` → 进入 p6 `kind:'guanxing'` 真实观星排序面板 `#gxPanel.open=true`、签隐藏；取消唯一 invoke false、日志「你 放弃发动【观星】」、恢复出牌阶段题字/两堆/手牌；timer=30 长签「剩余30秒」13px rgb(138,58,40) 独立75.8×21.3，30→28→…→1 持续刷新、30.23s 权威 `promptClosed p5 timeout` 隐藏、p5Answers=0、日志「你 放弃发动【观星】」、p6 play 无签；health 全空。证据 `out/confirm-long-guanxing.json`、`out/cancel-long-guanxing.json`、`out/timer-long-guanxing.json`、`evidence/after-long-guanxing-{confirmed,cancelled,timer30-start,timer30-mid,timeout-hidden}.png`。
- [x] 5.8 短签无回归：当前构建重拍自然刚烈 owner（seed30 pick1 unlimited）`after-ganglie.json`：`data-variant=short` rect 仍 1071.8..1286×568.7..628.4（214.2×59.8），技能30px单行，body hidden/不可见，banner无，非零仅透明 handhdr2028.4/selfbar；初版短签7视口/洛神/确认取消证据保留。
- [x] 5.9 文档：proposal/design/spec 更新为按 kind 全接管+P52-01 长变体要求；决策档/CLAUDE 追加 P52-01 自检事实；报告 §P52-01；不伪造复核/验收/归档/主spec同步。
- [x] 5.10 P52-01 最终全量门禁落盘 `tmp/phase52-decision-dock/logs/*-final.log`：`pnpm lint` exit0；`pnpm test` **134 files / 2041 tests passed**（基线2025 + phase52 16例）；`pnpm build` exit0（42 modules，CSS `index-Bp0Z0tQZ.css` 159.47 kB gzip28.83、JS `index-DXuKG2EC.js` 235.14 kB gzip64.11）；`pnpm build:server` exit0；`pnpm test:server` **16 files / 297 tests passed**；`openspec validate phase52-skill-decision-dock --strict` exit0 valid；`validate --all` exit0 **36 passed / 0 failed**；`--all --strict` exit1 **33 passed / 3 failed** 仍仅既有 `cards/tricks`/`engine/equipment`/`ui/table-feedback`。
> 实施时记录（历史）：P52-01 返修交付时待独立复核；其后 4.5 已由独立复核签收并勾选（见上）。4.6 owner 真机观感与人工验收仍未记录，保持未勾、不代勾。文档收尾以官方 CLI 归档并同步主 spec，见 `tmp/docs-cleanup-phase52/report.md`。
