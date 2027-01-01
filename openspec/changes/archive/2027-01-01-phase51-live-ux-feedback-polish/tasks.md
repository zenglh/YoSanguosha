# Tasks

## 1. 牌堆/弃牌内收（A）

- [x] 1.1 `layoutTableStage` 增 `pileX`（fluid/dense 中央保留区净距 28/14；narrow 外低席与单张出牌面间等距），`pileInset`/`ring[]`/武将与手牌安全区不变；`Table` 写 `--p50-pile-x`。
- [x] 1.2 CSS `.piles`、`.playzone` 左右界、fluid/dense 提示条 `max-width` 改用 `--p50-pile-x`（保留 pile-inset 回退）。
- [x] 1.3 真实 Edge owner 1600×812@1.8 修复前后同态 JSON/截图：左堆 179→316、右堆 973→836，外低席间隙 12→149；7 视口矩阵记录前后坐标/间隙/截图，1920×1080、1600×1000、1366×768、1280×720、1024×640、800×600 均内收且不与环座/自己/出牌牌面/堆叠阴影相交。
- [x] 1.4 记录自适应取舍：提示条 max-width 随内收变窄，owner respond 长提示与 dense idle 换两行并触发 phase50 既有牌面收缩；牌堆不压提示/纸签；phase50 图幅/环周/手牌关键值由纯测钉住。

## 2. 技能悬停纸签紧凑化（B）

- [x] 2.1 `TooltipModel` 增 skill variant/tone/hint；`SkillButtonView.shortReason`；`skillButtonTooltip` 完整保留技能说明原文、短操作/不可用原因；view-model 临时禁用同步覆盖。
- [x] 2.2 `InfoTooltip.showSkillAnchor` + `placeSkillPanel`：锚定 `#skillDock` 上方/侧方，舞台内夹取，fluid 256/dense 190/narrow 288，正文 13px/1.62、标题行一行化；选将 general-lineup/装备/判定原版式不变。
- [x] 2.3 鼠标悬停与键盘 Tab 聚焦可用技能钮均显示同一纸签；移除技能钮原生 title；禁用钮保持不可 Tab 仅悬停。
- [x] 2.4 真实 Edge 前/后尺寸对比与截图：owner 闭月/离间/无双 434×264.3/342.3 → 256×97.6/181.8/160.8；owner 好施/缔盟/火计 ready、火计 active 按下、dense/narrow 纸签宽档；console/pageErrors 全空。
- [x] 2.5 F51-01（独立复核低优先建议）：`skills.ts` 增静态出牌转化技集 `PLAY_CONVERTIBLE_SKILLS`（9 项，来源规则引擎既有 viewAs 实现，不读 engine、不猜牌名）；不可用短提示按「出牌询问内无候选的出牌转化技 vs 被动/触发·仅响应转化·其它时机」分类：庞统连环/甘宁奇袭/赵云龙胆/关羽武圣/大乔国色/徐晃断粮/袁绍乱击/颜良文丑双雄/卧龙火计无候选 →「当前没有可转化的牌」，完整 reason 同步为「当前没有【X】的可转化候选」；被动/触发与仅响应看破/倾国/急救保留「当前时机不可主动发动」，有其它主动技在场时的好施也不再误写没有可转化牌；完整技能原文与既有可用态文案不变。新增 F51-01 回归 1 例，真实 Edge 龙胆禁用态截图/文本复核。

## 3. 技能按钮三态重设计（C）

- [x] 3.1 删除 `.skillbtn.r4skill::before` 固定朱砂圆点及响应式覆盖；重写淡彩纸签小牌 base 与 active/viewAs/invoke/悬停/鼠标按下/pressed/disabled 三态；保留 aria/data-skill/id/tabIndex/Q/focus ring/reduced-motion。
- [x] 3.2 实机发现并修复 narrow `.handcol` 透明盒 z9 遮挡 `.skilldock` z8 导致鼠标不可悬停/点击：`[data-p50-tier] .skilldock { z-index:13 }`。
- [x] 3.3 真实 Edge 截图/DOM：owner 鲁肃 好施禁用虚线灰纸、缔盟可用纸签、悬停深墨青、Tab focus ring；owner 卧龙三技能竖排、火计 viewAs 按下朱砂实底 ivory 字（aria-pressed=true、点击帧差 0）；dense 1024×640 两/三技能；narrow 800×600 两/三技能横排鼠标悬停、键盘聚焦、真实点击进入按下态；对比度全部 ≥4.5。

## 4. 单体目标牌直接换选（D）

- [x] 4.1 `PlayDraft.rootLegalSeats` 记录/清理规则；`singleTargetAlternatives` 纯函数只信服务端空前缀合法集与 [A] 饱和判定；`selectableTargetSeats` 暴露替代座位。
- [x] 4.2 `clickPlayTarget` A 已选时点合法 B 直接 `queryTargets [B]` 替换；点已选 A 取消原行为；多目标仍累加；其它询问不变；确认/右键仍显式，服务端校验保留。
- [x] 4.3 新 `tests/web-client-phase51.test.ts` 覆盖换选/取消/非法与帷幕/多目标/ViewAs/清场/隔离/view-model targeted；真实 Edge owner 条件顺手牵羊与普通杀：选 A 电脑1 → 截图 → 直接点 B 电脑4 → targeted 仅电脑4、queryTargets [4]、确认才发一帧 targetSeats [4] → 真实日志/结算指向电脑4；取消路径与固定多目标南蛮入侵回归通过。

## 5. 测试、文档与门禁

- [x] 5.1 新增/更新纯测试与样式合同；基线 132 files/2005 tests 之上新增 1 文件 15 例（含 F51-01 回归 1 例）+ 座次布局 11→16 例；最终全量 133 files/2025 tests。
- [x] 5.2 `docs/decisions/20261231-Web水墨UI设计基线.md` 追加 phase51 owner 反馈、决定、量化前后、证据与边界；`CLAUDE.md` 只记实现自检事实与待独立审。
- [x] 5.3 最终全量 `pnpm lint`、`pnpm test`、`pnpm build`、`pnpm build:server`、`pnpm test:server` 通过并落盘 `tmp/phase51-live-ux/logs/`。
- [x] 5.4 `pnpm exec openspec validate phase51-live-ux-feedback-polish --strict` valid exit 0；未归档不同步主 spec。
- [x] 5.7 F51-01 修正后重跑 `pnpm lint`、`pnpm test`、`pnpm build`、`pnpm build:server`、`pnpm test:server`、`openspec validate --strict`，结果与 F51-01 证据追加 `tmp/phase51-live-ux/report.md`（日志 `*-final.log` 覆盖为最新）。
- [x] 5.5 独立只读复核由 coordinator 派发（本 worker 不自签、不归档、不 commit/push）。首轮 `tmp/review-phase51/report.md`（2027-01-01）：结论可签收，无阻断/重要/一般缺陷，真实 Edge 独立复验四项通过（牌堆内收、紧凑纸签、三态按钮、顺手牵羊/杀直接换选），仅非阻断低优先建议 S51-1；增量 `tmp/review-phase51/r2.md`：F51-01（S51-1）关闭，静态 9 项与引擎逐项一致、测试实质、全量门禁独立复跑一致，phase51 维持可签收、无剩余必改项。归档与主 spec 同步由文档收尾 worker 依 coordinator 派单执行（官方 CLI，另见 `tmp/docs-cleanup-phase51/report.md`）；未 commit/push。
- [ ] 5.6 owner 人工验收未记录。

> 收尾边界（不代勾 5.6）：真实浏览器仅 Windows Edge headless；F51-01 真机只抽查赵云【龙胆】禁用态，庞统/甘宁等其余 8 个出牌转化技为纯函数断言；未逐角色全量实机、未用真实读屏、未测 Firefox/Safari/触屏。dense/narrow 小舞台技能纸签仍有瞬态覆盖（dense 左下外席下缘与左堆左下角、narrow 中央题字与两堆下半），不遮手牌卡/座位命中区/自将，属已披露取舍。牌堆/弃牌权威数字与顶牌协议 v3 无字段，非本批范围（phase50 边界保留）。
