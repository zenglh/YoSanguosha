# Proposal

## Why

人工试玩后对照官方单机版的 8 张截图（`docs/参考截图/`，不入 git）发现：牌桌**看不出谁打了谁**——
出牌只在中角落一张缩略图、没有方向、没有「正在等谁响应」的状态；伤害与判定**完全没有通知**，
界面只能靠日志文字猜。这三件事是读懂一局牌的最低要求，也是用户点名要先做的部分。

## What Changes

- **引擎补两条通知**（只加不改）：`DamageTaken`（谁受伤、几点、谁造成）与 `JudgeFinished`
  （判定者、最终判定牌、成败、原因）；`CardResponded` 负载补可选 `from`（这次响应针对谁）。
- **补齐三处询问的来源**：决斗、南蛮入侵、万箭齐发问【杀】/【闪】时填上 `from`。
- **中央出牌展示区**：打出的牌放大展示（大牌图，缺图回退卡面），牌下压「A 对 B」标签；
  「使用」与「响应」两类都进这块区域；同一时刻最多两张，按序号增量更新。
- **方向箭头**：一个 SVG 覆盖层，从出牌者座位画到每个目标座位，节拍与引擎 `await notify` 对齐。
- **等待 / 响应状态**：底部红条显示「轮到谁 / 请做什么」或「等待 某人 打出一张【闪】」，
  轮到人类时带 30 秒倒计时条。
- **动作字幕**：中央上方一行，显示最近一次用牌 / 响应 / 阵亡。
- **伤害与判定展示**：受伤座位飘 `-N`；判定牌与结论（如「♥K · 成功」）在中央显示一次。
- **座位序号与回合高亮**：对手座位标中文序号（与自己顺时针次序一致）；当前回合者高亮。
- **素材**：`scripts/sync-assets.mjs` 扩 `image/big-card/`（8 个小写文件名映射 + `Blade`/`Halberd` 缺图跳过）。
- **自检同步**：`?debug=overlap` 的选择器清单与高度取样补上新节点。

**Non-Goals（明确不做）**
- 版式重排、座位环绕拓扑、看板信息补全、手牌卡面信息、按钮/面板风格（`phase23`）。
- 动效时长、转场、`prefers-reduced-motion`（`phase24`）。
- 右上角金币/计时/加号、左下聊天、武将技能推荐文案。
- 「发动了技能」字幕：引擎没有「技能已发动」通知，不为此新增引擎事件。

## Capabilities

### New Capabilities

- `ui/table-feedback`: 牌桌把一次动作**说清楚**的契约——中央出牌区与方向、等待与响应状态、
  动作字幕、伤害与判定的可视化，以及为此需要引擎发布的通知。

### Modified Capabilities

（无。引擎既有需求不变：本 change 只**新增**通知与可选字段，不改任何既有负载字段的语义。）

## Impact

**引擎**
- `src/engine/presenter.ts`：`Notify` 加 `DamageTaken` / `JudgeFinished`
- `src/engine/damage.ts`：扣体力后发 `DamageTaken`
- `src/engine/judge.ts`：`FinishJudge` 之后发 `JudgeFinished`
- `src/engine/room.ts`：`CardResponded` 负载补 `from`
- `src/engine/cards/tricks.ts`：决斗、南蛮/万箭的询问补 `from`

**界面**
- `src/web/table.ts`：`PlayedView` / `EffectView` / 扩展 `TableView`；中央区、字幕、红条、SVG 箭头、序号
- `src/web/main.ts`：通知 → 视图状态的推导；`lastAsked`、`turnSeat`、`effect` 的节拍
- `src/web/request.ts`：纯函数 `askText`（询问 → 中文提示）
- `src/web/style.css`：新节点的样式（不含动效时长）
- `src/web/debug.ts`：重叠自检选择器与高度取样

**脚本与测试**
- `scripts/sync-assets.mjs`：big-card 映射
- `tests/notify.test.ts`（新增）、`tests/web-logic.test.ts`（补 `askText`）

**验收**：任何一方出牌都能看到大牌与方向箭头；被问响应时红条写明在等谁；伤害与判定有落点；
`?debug=overlap` 在 5/8 人局仍为 0 处。
