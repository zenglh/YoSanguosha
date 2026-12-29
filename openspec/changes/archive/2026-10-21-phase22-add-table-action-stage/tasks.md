# Tasks

> 每组自带测试。每组结束跑 `pnpm lint && pnpm test`。
> 技术决定见 `design.md`（D1–D8）。

## 1. 引擎通知（只加不改）

- [x] 1.1 `presenter.ts` 的 `Notify` 加 `DamageTaken` / `JudgeFinished` 两个键。
      验证：类型检查通过；既有 `narrowRequest` 的 `default` 分支照旧忽略未知类型
- [x] 1.2 `damage.ts` 在扣体力之后、`Event.Damage` 之前发 `DamageTaken`
      （负载 `{from?, to, amount, card?}`）；**被防止的伤害不发**。
      验证：单测——1 点伤害的通知带来源/目标/点数；被技能防止的伤害没有通知
- [x] 1.3 `judge.ts` 在 `FinishJudge` 之后、判定牌进弃牌堆之前发 `JudgeFinished`
      （负载 `{who, card, pattern, good, reason}`，`good` 用 `judgeGood()` 现算）。
      验证：单测——红/黑两种判定牌的成败各一例；改判后以最终牌为准一例
- [x] 1.4 `room.ts` 的 `CardResponded` 负载加可选 `from`（取 `req.from`）。
      验证：单测——【杀】问【闪】时通知带来源
- [x] 1.5 决斗、南蛮/万箭的询问补 `from`（`cards/tricks.ts`）。
      验证：单测——三类询问的 `CardAsked.req.from` 都是出牌者
- [x] 1.6 新增 `tests/notify.test.ts` 覆盖 1.2–1.5；全量 `pnpm test` 仍绿（基线 685）。

## 2. 中央出牌展示区

- [x] 2.1 `table.ts` 扩接口：`PlayedView`、`EffectView`；`TableView.played` 改为 `PlayedView[]`，
      加 `subtitle` / `banner` / `turnSeat` / `arrows` / `effect`；`SeatView` 加 `ordinal`。
      验证：类型检查通过；`main.ts:buildView` 同步产出
- [x] 2.2 `mount()` 加节点：`.center > .subtitle / .judgebox`、`.table > .banner`、`#stage > svg.arrow-layer`。
      验证：`pnpm dev` 骨架出现，`?debug=overlap` 仍 0
- [x] 2.3 `syncCenter()` 改为按 `seq` 增量更新（`seq` 不变只更新字幕/红条）。
      验证：人工——同一张牌不因无关通知重建节点
- [x] 2.4 大牌显示：`bigCardSrc()` + `onerror` 回退卡面；`scripts/sync-assets.mjs` 扩
      `image/big-card/`（8 个小写映射、`Blade`/`Halberd` 跳过），跑一次同步。
      验证：展示区出现 200×281 大牌；`Blade` 回退卡面不破图

## 3. 方向箭头

- [x] 3.1 `table.ts` 实现 `drawArrows()`：按 `view.arrows` 画贝塞尔，坐标按 `stage` 缩放比换算；
      `pointer-events:none`；chooser 打开时不画。
      验证：人工——出牌时出现「出牌者 → 目标」的箭头；5/8 人各看一次
- [x] 3.2 `main.ts` 在 `CardUsed` 时置 `arrows`（来源→每个目标）、`await sleep(700)` 后清；
      `CardResponded` 带 `from` 时画「响应者 → 来源」。
      验证：人工——【杀】与【闪】两个方向都能看到

## 4. 等待与响应状态

- [x] 4.1 `request.ts` 加纯函数 `askText(request, human)`：返回 `{ text, tone }`，
      牌名走 `CARD_TABLE`，`req.from` 给出来源；表达式兜底原文。
      验证：`tests/web-logic.test.ts` 补用例（人类/电脑、五类询问各一条）
- [x] 4.2 `main.ts` 维护 `lastAsked`（`*Asked` 记录；非 `*Asked` 非 `AiThinking` 或人类提交时清空），
      产出 `view.banner`；人类询问显示 30s 倒计时条（常量与 `HumanAgent` 共用）。
      验证：人工——被问【闪】时红条写明「请打出一张【闪】」；AI 响应时写明在等谁

## 5. 其余落点

- [x] 5.1 回合高亮：`TurnStart/TurnEnd` 维护 `turnSeat`，替换 `buildView` 里的 `player.phase === 'play'`。
      验证：人工——高亮随回合切换
- [x] 5.2 座位序号：按 `orderFrom` 的下标给中文数字，`buildTile` 加 `.ord`。
      验证：人工——自己下家是「一」
- [x] 5.3 动作字幕：`CardUsed` / `CardResponded` / `Died` 更新 `subtitle`。
      验证：人工——中央一行随动作更新
- [x] 5.4 伤害飘字：`DamageTaken` → `.float`（座位内），450ms 后清。
      验证：人工——被【杀】命中时目标座位出现 `-1`
- [x] 5.5 判定展示：`JudgeFinished` → `.judgebox`，牌面 + 「成功/失败」，900ms 后清。
      验证：人工——八卦阵判定能看到牌与结论

## 6. 自检与收口

- [x] 6.1 `debug.ts` 选择器清单补新节点（`.tile .ord`、`.playzone .pc`、`.judgebox`、`.subtitle`、
      `.banner`、`.selfbar .skills/.counts`），`:93` 高度取样补 `.subtitle`/`.banner`；
      在清单旁注明**不纳入** `.arrow-layer`/`.float`/`.banner .bar` 的理由。
      验证：`?debug=overlap` 无假阳性
- [x] 6.2 5 人与 8 人、多个 `?seed=` 各跑 `?debug=overlap|interaction`，记录结论。
      验证：重叠 0 处、交互五步通过
- [x] 6.3 全量闸门：`pnpm lint && pnpm test && pnpm build`；记录用例总数。
- [x] 6.4 人工验收：AI 用【杀】、AI 用锦囊、人类被问【闪】、判定、伤害、阵亡六种画面各看一次。
      验证：中央区/箭头/红条/字幕/飘字/判定都出现且方向正确

## Workflow follow-up

- 按 `/gg-apply` 跑独立 agent 对抗式审查（默认 3 轮）。
- 通过后 `/opsx:archive`，需求并入 `ui/table-feedback` 主 spec。
- 归档后同步 `CLAUDE.md` 里程碑表与 `docs/bug-log.md` 的 B-1 收尾说明。

### 实施记录（2026-10-18）

**闸门**：`lint` 干净、**705 通过**、`build` 通过。

**自检（最终代码，无头 Edge 实测）**
- 5 人：重叠 **0 处**、越界 **0 处**；段高 `row-top 160 / band 307 / subtitle 18 / banner 36 / infobar 71 / selfbar 120`。
- 8 人：重叠 **0 处**、越界 **0 处**；`row-top 160 / band 345 / …`，手牌完整可见（截图 `tmp/shots/p22-final-8.png`）。
- 逐座目标（B-3 的界面路径）：真实 DOM 逐张点手牌，四张【杀】各点亮 **2 个**目标座位，闪电/南蛮 0 个（截图 `tmp/shots/p22-scan.png`）。
- 方向箭头：截图 `tmp/shots/p22-final-arrow.png`（电脑0 → 电脑1）。

**审查发现与处置**（`review/code.md`，第 1 轮 1 critical / 1 major / 13 minor）
- C1 纵向预算装不下：`.ord` 压进立绘、`.nm` 行高收紧、`.judgebox` 改覆盖层；`reportOverlap` 增加**越界检查**（原先只做两两求交，C1 因此假绿）。
- M1 超时后 `current` 不清：`HumanAgent` 新增 `onSettled`，提交与超时托管都走它清状态。
- 其余：倒计时只在换询问时重播、人类伤害飘字样式、删除死代码 `promptText`/`.prompt`、删未消费字段、技能名与判定文案不再露键名、`describeUse` 统一「谁对谁」、响应条目写出「响应的是谁」、0 点伤害不发通知、大牌回退防重入、人类回合看板高亮。
- 规格口径：群体锦囊的目标由「使用时」回调填出 → **会**画每个目标的箭头；spec 该场景已改。

**审查轮次**：第 1 轮 1 critical / 1 major / 13 minor → 修复；第 2 轮 0 / 1 major / 5 minor
（面板超时后全屏面板残留）→ 修复；第 3 轮 **0 / 0 / 1 minor**，总评「可交付，可归档」。
