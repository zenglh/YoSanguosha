# Design

## Context

（动机见 `proposal.md`。）现状与约束：

- 牌桌是**固定逻辑画布 1280×785 + JS 等比缩放**（`src/web/stage.ts`、`style.css:26,36-37`，
  决策见 `docs/decisions/20261013-UI采用固定画布等比缩放.md`）。均匀缩放不改变元素间的重叠关系，
  所以布局回归靠**缩放比 1 下的包围盒自检**。
- `src/web/table.ts` 的骨架**只建一次**，之后 `sync()` 原地改（`design.md` 的 D5 是同一理由：
  全量重建会冲掉进行中的选择状态）。中央目前只有 `playzone`（最多一张缩略图）与 `prompt`。
- 布局没有 DOM 单测；唯一护栏是 `?debug=overlap`（22 个选择器两两求交）与
  `?debug=interaction`（程序化点击）。改动选择器清单必须同步 `src/web/debug.ts:24-47`。
- 引擎的 `Presenter.onNotify` 被 `await`——**`await` 的时长就是「等动画播完」的时长**，
  这是唯一的节拍机制（CLAUDE.md 硬约束 4）。
- 通知面（`src/engine/presenter.ts:10-34`）够用但有三处缺口：伤害与判定**零通知**，
  响应无法配对来源，AOE 的询问不带来源。
- 素材只有卡面（93×130）与立绘，**没有大牌图**；参照仓库有 `image/big-card/`（200×281），
  8 个文件是全小写、`Blade`/`Halberd` 缺图（映射约定见
  `openspec/changes/archive/2026-10-14-phase01-add-standard-108-deck/card-fields.md:95-111`）。

## Goals / Non-Goals

**Goals:**

- 一次动作在牌桌上「看得见、看得懂方向、知道在等谁」。
- 引擎新增的通知**只增不改**，既有 685 个用例与同种子复现不受影响。
- 展示与等待态的推导全部落在 UI 层，引擎不感知毫秒数与「当前询问是谁」。

**Non-Goals:**

- 版式重排、座位拓扑、看板信息、手牌卡面信息（`phase23`）。
- 动效参数、缓动、`prefers-reduced-motion`（`phase24`）。
- 「技能已发动」字幕——引擎没有该通知，不为 UI 造事件。

## Decisions

### D1 新增两条通知，而不是让 UI 从事件里猜

**做法**：

- `Notify.DamageTaken = 'damageTaken'`，负载 `{ from?: Player; to: Player; amount: number; card?: Card }`，
  发在 `src/engine/damage.ts:63`（`to.setHp(...)` 之后、`Event.Damage` 之前）。**被防止的伤害不发**。
- `Notify.JudgeFinished = 'judgeFinished'`，负载 `{ who, card?, pattern, good, reason }`，
  发在 `src/engine/judge.ts:68`（`FinishJudge` 之后、判定牌进弃牌堆之前），
  `good` 用现成的 `judgeGood(judging)` 现算——判定结果**不缓存**是 phase13 定下的口径。

**否掉**「UI 挂一个只转发事件的房间规则」：那会把展示逻辑塞进引擎侧、
要在 web 层 import `defineSkill`，且 `room.addRule` 的规则会被 200 局自对弈的
`allSkills()` 遍历拖慢；通知是既有的、正确的挂点。

**否掉**「给 `DamageStruct`/`JudgeStruct` 加 UI 字段」：负载形状是规则对象，不是展示对象。

### D2 响应配对只补一个可选字段，不扩询问上下文

**做法**：`CardResponded` 负载加 `from?: Player`（`src/engine/room.ts:522`，取 `req.from`）；
同时给三处询问补 `req.from`：决斗（`cards/tricks.ts:123`）、南蛮/万箭（`:250`）。

**否掉**「扩 `CardRequestContext.kind` 加 `'response'`」：`context` 的语义是
「这次询问对目标是好是坏」（`rescue`/`nullify`），回答「AI 该不该响应」；
展示只需要「谁在用那张牌」，`req.from` 已经是这个字段（phase21 为青釭剑加的）。
再加一个 kind 会让 AI 的 `switch` 多一条永不命中的分支。

**已知局限**：`CardUsed.targets` 发在目标确认事件之前（`card-use.ts:143`），技能改目标后不再补发。
M1 没有改目标的技能；界面以此为准，若 M2 出现改目标技能，另加一条「目标已变更」通知。

### D3 中央展示区按「序号」增量更新

`TableView.played` 从 `Card[]` 改为 `readonly PlayedView[]`：

```ts
interface PlayedView { seq: number; kind: 'use' | 'respond'; from: Player; card: Card; targets: readonly Player[] }
```

`syncCenter()` 现在每次 `textContent=''` 重建（`table.ts:396-409`）——`phase24` 的入场动画会因此重播。
本 change 先把重建改成**按 `seq` 缓存**：`seq` 不变只更新字幕与红条，变了才重建牌节点。
`seq` 是 UI 侧自增计数，**不进引擎**。

最多保留两张：后一张覆盖前一张（响应会顶掉它响应的那张的视觉位置，符合「当前动作」的语义）。

### D4 方向箭头用一张 SVG 覆盖层，坐标随缩放换算

- `mount()` 时在 `#stage` 下建 `<svg class="arrow-layer" viewBox="0 0 1280 785">`（`pointer-events:none`），
  含 `<defs><marker>` 箭头。
- `sync()` 末尾按 `view.arrows` 重画。锚点：对手 `.tile[data-seat="N"] .art`，自己 `.selfbar .gcard`；
  用 `getBoundingClientRect()` 求中心，再除以 `stageRect.width / 1280` 换回逻辑坐标。
- **否掉**「每个座位一个绝对定位的 div 画线」：角度与缩放要逐个算，且旋转 0/90/180 的边角会更难；
  SVG 与画布共用同一坐标系，缩放跟随 `transform`，resize 不需要重算。
- 端点内缩 56/64px，二次贝塞尔略弯，避免直线穿过牌面。
- chooser 打开时不画（面板是全屏覆盖层，线段会被压在下面，画了也看不见）。

### D5 等待态由 UI 从 `*Asked` 推导，引擎不加「当前询问」API

`Presenter.onNotify` 维护 `lastAsked: UiRequest | undefined`：

- 任一 `*Asked` → 记下并 `render()`（`payload.player` 就是**正在等答复的人**）。
- 收到非 `*Asked`、非 `AiThinking` 的通知 → 清空（`AiThinking` 在询问尚未答复时到达，
  不能当「已答复」）。
- 人类 `submit` 时清空。

`AiThinking` 由 AI 在每个 `askFor*` 内发，顺序是「先 `*Asked`、再 `AiThinking`」，因此它正好
是「等的是 AI」的补充信号，不是答复信号。

**shortcut**：引擎没有「询问已答复」通知，`lastAsked` 靠下一条通知清；
被拒绝的技能询问可能短暂停留。M2 有技能通知后再收口。

文案抽成纯函数 `askText(request, human)` 放 `src/web/request.ts`：
牌名走 `CARD_TABLE` 的 `objectName → name`（中文不进代码）；`req.from` 给出来源；
`pattern` 不是裸牌名时回退原文。纯函数可被 `tests/web-logic.test.ts` 直接覆盖。

### D6 节拍：用既有的 `await notify`，不引入动画库

`presenter.onNotify` 已经是 async（`main.ts:75-114`），引擎在 `room.notify` 里 `await` 它。
本 change 沿用它：

- `CardUsed` → 置 `played` / `arrows` / `aimed`，`render()`，`await sleep(700)`，清 `arrows`。
- `DamageTaken` / `JudgeFinished` → 置 `effect`，`render()`，`await sleep(450/900)`，清。
- `TurnEnd` 已停 300ms，保留。

时长先写成本 change 里可读的常量；`phase24` 再把常量集中并接 CSS 变量。

### D7 大牌图：扩展同步脚本 + 运行时回退

`scripts/sync-assets.mjs` 增加 `image/big-card/` 的显式清单：8 个小写文件名映射到
`objectName.png`，`Blade`/`Halberd` 跳过（源仓库缺图）。脚本只复制不加工（CC BY-NC-ND）。

运行时 `bigCardSrc(objectName)` 拼 `/assets/image/big-card/<objectName>.png`，
`<img onerror>` 回退到 `CARD_FACE`。**否掉**「CSS `image-set`/`background`」：无法回退，
且破图会显示占位图标。

### D8 自检选择器同步

`src/web/debug.ts:24-47` 增加新节点：`.tile .ord`、`.playzone .pc`、`.judgebox`、`.subtitle`、
`.banner`、`.selfbar .skills`、`.selfbar .counts`；`:93` 的固定高度取样补 `.subtitle`、`.banner`。

**不加入**：`.arrow-layer`（全画布覆盖层）、`.float`（挂在座位内部、祖先求交已跳过）、
`.banner .bar`（装饰层）。加入这些会得到必然相交的假报告。理由写进选择器清单旁的注释。

## Risks / Trade-offs

- **[布局没有自动化兜底]** → 每个改动跑 `?debug=overlap`/`interaction`（5 人与 8 人各一次）；
  回退按 change 整体。
- **[通知让 200 局自对弈变慢]** → 新增的两条都是 O(1) 的 presenter 调用（测试里是同步空实现）；
  若 `tests/session.test.ts` 明显变慢，先测量再决定是否合并，不预先做。
- **[`CardUsed.targets` 是快照，技能改目标后界面会与结算不一致]** → M1 无改目标技能；
  在 `card-use.ts` 的通知处留注释，M2 加技能时补「目标已变更」通知。
- **[等待条残留]** → 见 D5 的 `shortcut`；人工验收时专门看「技能询问被拒绝」这一格。
- **[箭头坐标依赖 DOM 尺寸]** → 只在 `#stage` 的 `transform` 之后测量，用缩放比换算；
  chooser 打开时不画。
- **[素材大小写/缺图在 Windows 上看不出来]** → 映射写在同步脚本里，脚本对账缺一项即退出；
  运行时仍有回退。

## Migration Plan

不涉及数据迁移。`public/assets/` 是生成物：改完 `scripts/sync-assets.mjs` 后重跑一次同步；
`src/data/generated/` 不受影响。
