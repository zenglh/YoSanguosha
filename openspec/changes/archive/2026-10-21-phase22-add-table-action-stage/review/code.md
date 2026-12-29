# phase22 对抗式审查

审查对象：`phase22-add-table-action-stage` 刚落地的实现（引擎通知 + 牌桌反馈层）。
只读审查，未改任何源码/测试/配置。探针均只读。

## 复跑基线

| 项 | 结果 |
|---|---|
| `pnpm lint` | 干净（退出 0） |
| `pnpm test` | 30 files / **697 passed**，20.85s |
| `pnpm build` | 通过（JS 112.59 kB / gzip 29.64 kB） |
| `?debug=overlap` 截图 | `tmp/shots/p22-overlap5.png`、`p22-overlap8.png` 均报「重叠 0 处」 |
| 截图与代码时序 | 截图 22:39–22:43；`src/web/main.ts` 最后修改 **22:44:19** —— 截图**不是**最终代码的画面（见 m10） |

---

## critical

### C1 固定画布装不下新增节点：8 人局手牌几乎整片掉出视口；判定框一出现 5 人局也掉

**位置**：`src/web/table.ts:165`（`.judgebox` 塞进 `.center`）、`src/web/table.ts:172`（`.banner` 塞进 `.table`）、`src/web/table.ts:333`（每张对手牌新增 `.ord`）、`src/web/style.css:105`（`.playzone` min-height 130）

**失败场景**：8 人局一开局，底部看板顶到画布之外，`手牌` 只露出卡片顶边约 20px（见 `p22-overlap8.png`）；5 人局在判定 900ms 内（`.judgebox` 出现）同样把手牌顶出去。玩家看不到自己的手牌，这局不能正常玩。

**证据（自检自己打出来的数）**：

- 画布 785，`main` 上下 padding 10/14 → `.table` 可用 **761**。
- 5 人（`p22-overlap5.png`）：`row-top=191 + band=345 + banner=36 + infobar=71 + selfbar=120 + 4×gap6 = 787`，超 26。
- 8 人（`p22-overlap8.png`）：`191 + 408 + 47 + 71 + 120 + 24 = 861`，超 100；`overlap8` 截图中 `.selfbar` 起点已在视口底附近。
- 追加 `.judgebox`（78 面 + `.center` gap 14）再 +92：5 人也会超 118。

本 change 自己贡献的增量可算清：`.ord` 每张牌 +17（8 人两列座位共 +51），`.banner` +53（47+gap），`.subtitle` 在 5 人由中心撑高 +18 —— 改前 8 人约 781（勉强装下），改后 881。

**为什么自检没抓到**：`src/web/debug.ts:70-106` 只对选择器清单做**两两求交**，不检查「子节点是否越出 `.stage` / `.table` 的盒子」；`src/web/debug.ts:145-156` 只检查画布本身与「确定」按钮，不检查 `.selfbar`/`.hand`。所以「重叠 0 处」是假绿。

**修复方向**：给纵向高度立预算，而不是继续加固定高：
1. `.band` 改为可收缩（`flex:1 1 auto; min-height:0`），`.center` 允许压缩；或把 `.banner` 移出 `.table` 的纵向流（叠在看板下沿 / 日志列顶部），不再占固定高。
2. `.playzone` 与 `.judgebox` 出现时的高度要能在 band 内消化（判定框可做成覆盖层，不参与文档流）。
3. `reportOverlap` 增加一条**包含性**断言：`.selfbar` 与 `.hand` 的 `getBoundingClientRect().bottom <= stage.bottom`，否则这项回归下次还会漏。

---

## major

### M1 人类超时后 `current` 不清：红条永远停在「轮到你」，确定按钮会抛异常

**位置**：`src/web/main.ts:262`（`let current`）、`src/web/main.ts:390-394`（`bannerFor` 用 `current ?? lastAsked`）、`src/web/main.ts:528-536`（submit 后清）、`src/web/human-agent.ts:81-89`（`submit` 内部清自己的 state）、`src/web/human-agent.ts:98-100`（超时内部调 `submit`）

**失败场景**：人类 30s 不操作 → `HumanAgent` 用兜底值 `submit`，**main.ts 的 `current` 无人清**。此后：
- 引擎问 AI 时 `lastAsked` 更新，但 `bannerFor()` 优先返回旧的 `current` → 红条继续显示「轮到你出牌」+ 倒计时，**spec 的「等待电脑响应」永不出现**；
- `playableCards()`/`canConfirm()` 仍按旧询问算，`确定` 可点；
- 再点确定 → `humanAgent.submit` 抛 `当前没有等待中的询问`（未捕获），界面卡死到下一次人类询问。

**修复方向**：把 `current` 与 `HumanAgent` 的生命周期绑死——`HumanAgent` 增加 `onSettled` 回调（`submit` 内同步调用，超时走的也是它），`main.ts` 在该回调里清 `current`/`lastAsked` 并 `render()`；或干脆用 `humanAgent.current` 作为唯一状态源。这是既有缺陷，但本 change 的红条与倒计时把它的可见后果放大了。

---

## minor

| # | 位置 | 问题 | 修复方向 |
|---|---|---|---|
| m1 | `src/web/table.ts:549-557` | 每次 `sync()` 都无条件重置 `bannerBar` 的 `animation`（强制回流）。人类在 30s 内每点一张牌/一个目标，倒计时条都**从满格重播**，与 `HumanAgent` 的真实计时脱节；旁边注释「文本不变就不重建（倒计时条因此不会重播）」与代码相反。 | 只在 `countdownMs` 或 request 身份发生变化时重播；或在 `main.ts` 记录开始时间、渲染剩余量。 |
| m2 | `src/web/style.css:228` vs `:93-95`、`src/web/table.ts:573-578` | 伤害飘字只给 `.tile .float` 写了绝对定位/字号；人类的 float 挂在 `.selfbar .gcard`（`anchorOf`），只命中 `.selfbar .float { animation }`，因此在武将卡左上角按 13px 普通文本显示，不是「飘 -N」。 | `.selfbar .gcard { position:relative }`，并把 `.float` 的定位/字号规则提到公共选择器。 |
| m3 | `src/web/main.ts:370,448-469`、`src/web/table.ts:164` | `prompt: bannerFor() ? '' : promptText()`：`bannerFor()` 只要有 `current`/`lastAsked` 就必返回对象，两者都空时 `promptText()` 又因 `current` 为空返回 `''`。于是 **`promptText()` 是死代码，`.prompt` 永远为空**；旧的详细提示（如「已选 N 张」）静默丢失。 | 删 `promptText` 与 `.prompt` 节点，或把「已选张数」并入 `askText`。 |
| m4 | `src/web/table.ts:40,45,80`、`src/web/main.ts:64,164,175,179,374` | 未被消费的字段：`EffectView.seq`、`EffectView.judge.good`、`TableView.turnSeat`（table 从不读）、judge 的 `EffectView.seat`（判定画在中央，不按座位）；对应 `effectSeq` 只自增。 | 删字段，或真正用起来（如按 seq 重播动画）。 |
| m5 | `src/web/request.ts:177`、`src/web/main.ts:181` | 原始 key 直接给玩家看：技能询问显示 `是否发动技能：hujia？`（拼音）；判定日志显示 `判定 · X · eight_diagram · 成功`。 | 技能名走 `skills.json`/名称表；判定原因给中文映射或干脆不写进日志。 |
| m6 | `src/web/main.ts:74,136-139`、`src/web/table.ts:507-512`、`src/web/request.ts:111` | 三处重复：牌名表 `CARD_NAME` 与 `NAME_OF` 各建一份；`selfTarget` 判定与「A 对 B」拼法在 `main.ts` 与 `table.ts` 各写一遍（已出现过分叉：截图里的 `电脑1 对 电脑1` 是 22:44 修改前的版本）。多目标牌含自己时（桃园结义/五谷丰登）仍会拼成 `A 对 A、B、C`。 | 抽一个 `describeUse(from, targets)` 供字幕与展示区共用；多目标时从名单里剔除自己，全只剩自己时省略「对」。 |
| m7 | `src/web/main.ts:145-157`（respond 的 `targets: []`） | spec 的「出牌展示区」总则要求「标明谁对谁」；响应条目只显示 `响应 · 电脑1`，持久文案里没有它响应的是谁（方向只靠 700ms 的箭头，随后消失）。spec 的响应场景只要求「标明它是响应」，两条要求口径不一致。 | `targets: record.from ? [record.from] : []`，或文案改成 `响应 电脑0 的【杀】`。 |
| m8 | `src/engine/cards/tricks.ts:248` + `src/engine/card-use.ts:95,143` | spec 场景写「人类使用【南蛮入侵】（无指定目标）→ 没有目标时不画方向指示」；实际 `onUse` 在 `CardUsed` 通知**之前**就把 `use.to` 填成所有其他角色，所以 AOE 一定会朝每个其他座位画 4 条箭头。「无目标」分支在现有牌表里不可达。 | 二选一：承认 AOE 箭头是对的、改 spec 该场景的措辞；或给 `CardUsed` 加「目标是否由玩家指定」区分。先定口径再动代码。 |
| m9 | `tests/web-logic.test.ts:278-350`、`tests/notify.test.ts:76-228` | 测试缺口：`askText` 只覆盖 use-card / card / discard / 未知表达式，task 4.1 写的是「五类询问各一条」，`choice`/`player-chosen`/`card-chosen`/`skill-invoke` 没有用例；spec 的「无来源的伤害（闪电）」没有对应用例；`notify.test.ts` 最后一条「既有询问不受影响」只测了 `matchingCards`，与本次改动无关，属凑数。 | 按 spec 场景补齐三条（无来源伤害、`askText` 其余四类）；删掉凑数用例。 |
| m10 | `openspec/changes/phase22-add-table-action-stage/tasks.md`、`tmp/shots/*` | 38 个 task 复选框**全部未勾**；6.2/6.4 的「记录结论」没有任何落盘文本；现有截图均早于 `main.ts` 最后修改，且 `?debug=interaction` 的③明确是「没有一张候选是『需要选目标』的，这一步没被验到」——B-3 的界面路径没被自检跑到。 | 勾任务、把 6.2/6.4 结论写进 change；用最终代码重跑 5/8 人并补一张「有目标的出牌」截图。 |
| m11 | `src/engine/damage.ts:67-72` | 只要进了 `else` 分支就发 `DamageTaken`，`amount` 可以是 0（M2 的减伤技能会把 `data.damage` 改成 0）。届时界面会飘 `-0`，与 spec「体力被扣除之后」不符。 | `if (data.damage > 0)` 再发；M1 目前伤害恒为 1，属预防性修复。 |
| m12 | `src/web/table.ts:500-504` | 先设 `face.src` 再挂 `error` 监听（实践上安全），但回退后若 `CARD_FACE` 也缺失没有二次守卫。 | 先挂监听再设 `src`；回退时加一次标记防重入。 |
| m13 | `src/web/main.ts:355-359` | 回合高亮只给对手（`player.seat !== human.seat`），人类自己的回合没有任何座位/看板高亮；CSS 里的 `.selfbar.acting` 从未被加过类。spec「标出当前回合的角色」在人类回合只剩红条文字。 | `syncSelf` 里按 `view.turnSeat === human.seat` 加 `.selfbar.acting`（CSS 已存在）。 |

---

## 逐条核验表（spec: `ui/table-feedback`）

| # | Requirement | 实现 | 验证 | 结论 |
|---|---|---|---|---|
| 1 | 伤害的通知（伤者/点数/来源/牌；防止的不发） | `src/engine/damage.ts:64-72`，负载条件展开；`presenter.ts:31-35` | `tests/notify.test.ts:76-112`（有来源、被防止）；**无来源场景无用例** | 实现 ✔ / 验证 △（m9） |
| 2 | 判定的通知（判定者/最终牌/成败/原因） | `src/engine/judge.ts:73-79`，`judgeGood()` 现算（`:25-31`） | `notify.test.ts:114-172`（红/黑/改判） | ✔ |
| 3 | 响应的来源（CardResponded 带 from） | `src/engine/room.ts:521-527`；`tricks.ts:129`、`:258`；`basic.ts:72` 既有 | `notify.test.ts:174-228`（闪、南蛮、万箭、决斗） | ✔ |
| 4 | 出牌展示区与方向（谁对谁、箭头） | `table.ts:29-36,486-516,586-633`；`main.ts:125-157` | 截图 `p22-arrow.png` 可见箭头；无自动化 | 部分 ⚠：响应条目丢「对谁」（m7）；AOE 场景口径冲突（m8） |
| 5 | 等待与响应状态（等谁/等什么/倒计时） | `request.ts:125-179`；`main.ts:71,105-114,390-394`；`table.ts:537-558` | `web-logic.test.ts:278-350`（6 条） | 实现 ✔ / 缺陷 M1、m1；测试只覆盖 3 类（m9） |
| 6 | 动作字幕（最近一次动作） | `main.ts:57,139,154,184`；`table.ts:488` | 截图（出牌/响应/阵亡文案） | ✔ |
| 7 | 回合与座位标识（中文序号、回合高亮） | `main.ts:341,380-387`；`table.ts:333,364-365`；`style.css:90-91` | 截图 8 人局序号一~七正确 | 序号 ✔；人类自己的回合无高亮（m13） |
| 8 | 素材缺失时的回退 | `table.ts:96-97,498-504`；`scripts/sync-assets.mjs:76-94` | 只读核对：`cards.json` 32 个牌型除 `Blade`/`Halberd` 外全部在源仓库 `big-card/` 精确命中（含 8 个小写别名），不会触发对账失败 | ✔ |

## 其他只读核对（通过项）

- **确定性**：新增两条通知不发、不取随机数；`judgeGood` 纯函数；`feed`/`seq`/`effectSeq` 全在 UI 侧。`tests/smoke.test.ts:9-20` 同种子两局一致仍绿。
- **`__ggDebug`**：仅 `debugMode()` 非空时挂到 `window`（`main.ts:276-278`）。
- **引擎边界**：`presenter.ts`/`damage.ts`/`judge.ts` 只多了 `Notify` 常量，lint 边界规则通过。
- **素材对账**：`sync-assets.mjs` 对 big-card 用 `findExact` 精确大小写，缺图会整体退出；本次清单无缺项（`Blade`/`Halberd` 已显式跳过）。CC BY-NC-ND：仅复制、未加工。
- **`CardUsed` 时机**：`card-use.ts:143` 在结算前、无条件发，被抵消/进判定区的牌也能进展示区，符合 proposal 的动机。
- **`DamageTaken` 时机**：`setHp` 之后、`Event.Damage` 之前；被防止的走不到该分支。

## 总评：**需修复后交付**

引擎侧（通知、来源字段、素材、确定性）质量达标，697 用例与构建全绿；UI 层的「看得懂」目标基本达到。但 C1（8 人局手牌掉出画布、判定时 5 人也掉）是本次新增节点直接造成的可玩性回归，且被现有自检假绿；M1 的超时残留状态会让红条与按钮失去真实性。两处修完后建议用最终代码重跑 5/8 人与「有目标出牌」的截图再归档。

---

# 第 2 轮复核（只读）

复核时间点：源码最新修改 22:57:54（`tests/notify.test.ts`），截图 `p22-final-8.png` 22:58:59、`p22-final-arrow.png` 22:59:23 —— **截图晚于全部源码**，可以认为画面与最终代码一致。

## 复跑闸门

| 项 | 结果 |
|---|---|
| `pnpm lint` | 干净 |
| `pnpm test` | **701 passed** / 30 files，17.58s |
| `pnpm build` | 通过（JS 113.15 kB / gzip 29.88 kB） |
| `npx openspec validate phase22-add-table-action-stage` | valid |

## 第 1 轮条目的落地核验

| 第 1 轮条目 | 落地 | 证据 |
|---|---|---|
| C1 纵向预算 | ✔ | `.ord` 绝对定位进 `.art`（`style.css:91-92`、`table.ts:334-336`）；`.nm` `margin-top:2 / font-size:11 / line-height:1.15`（`style.css:74`）；`.judgebox` 绝对覆盖（`style.css:49,121-126`）；`reportOverlap` 越界检查（`debug.ts:99-113,116`）。截图 8 人报「重叠 0 ｜ 越界 0」，段高 `160/345/18/36/71/120`，手牌完整可见 |
| M1 超时残留 | ✔（有残留，见 R1/R2） | `human-agent.ts:29-35,96`；`main.ts:526-533`。`submit` 内 `resolve` 之后同步调 `onSettled`，超时走同一条 |
| m1 倒计时重播 | ✔ | `bannerKey = tone|text`（`table.ts:551-561`）；正常路径每次结算都会先渲染一帧无 banner，key 被清（见 R2 的例外） |
| m2 人类伤害飘字 | ✔ | `.float` 改为公共规则（`style.css:94-96`），`.gcard` 加 `position:relative`（`:149`） |
| m3 死代码 prompt | ✔ | `promptText`/`.prompt` 已删；残留注释见 R5 |
| m4 未消费字段 | ✔ | `EffectView.seq`、`judge.good` 已删；`seat` 保留给伤害用（判定不用，已注明） |
| m5 露键名 | ✔ | `skillLabel` 走 `src/data/skills.json`（`request.ts:112-123`）；判定日志不再印 `reason`（`main.ts:173`） |
| m6 重复文案/`A 对 A` | ✔（测试缺失，见 R4） | `describeUse`（`request.ts:131-135`）由字幕与展示区共用；截图里自目标显示「电脑1」而不是「电脑1 对 电脑1」 |
| m7 响应写出对谁 | ✔ | `main.ts:145` `targets:[record.from]`；`p22-final-arrow.png` 显示「响应 · 电脑1 对 电脑0」 |
| m8 AOE 口径 | ✔ | spec 改为「目标由牌型在『使用时』填成所有其他角色 → 朝每个目标画」并新增「没有目标的牌」场景；validate 通过 |
| m9 测试缺口 | ✔ | 新增无来源伤害、`askText` 其余四类；凑数用例已删（`notify.test.ts` 末尾只剩四类来源用例） |
| m10 tasks/截图 | ✔ | `tasks.md` 已勾选，并追加「实施记录」与 5/8 人实测数；新增 `p22-scan.png` 记录逐座目标（B-3 界面路径） |
| m11 0 点伤害 | ✔ | `damage.ts:68` `if (data.damage > 0)` |
| m12 大牌回退 | ✔ | 先挂 `error` 再设 `src`，`fallback` 只回退一次（`table.ts:502-508`） |
| m13 人类回合高亮 | ✔ | `table.ts:435` 按 `view.turnSeat` 加 `.acting`；`p22-final-arrow2.png` 的看板绿框可见 |

**C1 的其他漏点**：`.judgebox` 从 `OVERLAP_SELECTORS` 移除的理由**成立**（它是 `.center` 里的绝对定位覆盖层，参与两两求交必然与 `.pile`/`.playzone` 相交，属设计内的叠放）；8 人 `.selfbar` 底约在 766 逻辑 px，画布 785，余量约 19px，判定覆盖层不再吃文档流，目前没有别的越界来源。唯一可被忽略的余量风险：若 `.infobar` 的「判定」行多出 22px 图标（+3px）或 banner 折成两行（+~20px），8 人会逼近/擦到 785 —— 属观察项，不是本轮缺陷。

## 第 2 轮 findings

### R1（major，M1 的残留）选择面板询问超时后，全屏 `.chooser` 不会关闭

**位置**：`src/web/main.ts:526-533`（`onSettled` 只清状态 + `render()`，从不 `hideChooser`）、`src/web/main.ts:293-306`（面板的关闭只发生在 `present` / `chooser` 的 onPick / `submitCurrent`）

**失败场景**：人类在「从目标区域选一张牌」（过河拆桥/顺手牵羊）或「二选一」面板上停 30s → `HumanAgent` 超时用兜底值结算，`onSettled` 把 `current` 清掉、`render()` 一次；但 `render()` 里 `current` 已空，`chooserOptions` 不调用，**`.chooser.open` 保持原样**。全屏覆盖层继续盖住牌桌，引擎其实已经继续走了。此时点面板里任一选项 → `chooserAnswer()` → `current = undefined` → `hideChooser()` → `humanAgent.submit(answer)` **抛「当前没有等待中的询问」**（未捕获），`render()` 被跳过。

**修复方向**：`onSettled` 里补 `table.hideChooser()`（一行）。这样超时与普通提交两条路都收口；面板的 onPick 里也不必再单独 hide。

### R2（minor）面板路径先清 `current` 再 `submit`，`onSettled` 的守卫会跳过 `lastAsked` 清理

**位置**：`src/web/main.ts:297-305`（onPick 里 `current = undefined` 在 `submit` 之前）、`src/web/main.ts:527`（`if (!current) return;`）

**失败场景**：正常点选面板后，`onSettled` 因 `current` 已空而早退，`lastAsked` 与 `play/discard` 的清理被跳过（后两者已在 `present` 清过）。于是答完面板后红条仍挂着刚才的询问（含倒计时），直到下一条引擎通知到达；若引擎接着又派一条**同文案**的询问，`bannerKey` 不变，倒计时也不会重播。实际影响很短（下一次通知即消失），但正是本轮「倒计时只在换询问时重播」想修的语义。

**修复方向**：onPick 里不要提前置 `current = undefined`，让 `onSettled` 统一清理并关闭面板（与 R1 的修法合并）；或给 `onSettled` 去掉 `!current` 守卫，改为无条件清 `lastAsked`。

### R3（minor）`.judgebox` 从选择器清单移除，但排除理由没写进注释

`src/web/debug.ts:17-27` 的注释逐条解释了 `.chooser` / `.arrow-layer` / `.float` / `.banner .bar` 为什么不纳入，**唯独没有 `.judgebox`**（本轮刚移除）。理由成立，但下一个人读清单会以为漏了、顺手补回去得到一片假阳性。补一行即可。

### R4（minor）「`describeUse` 的间接覆盖」不成立，这条回归没有测试

`grep -rn describeUse tests` **零命中**；`main.ts`/`table.ts` 不做 DOM 单测，`askText` 的用例也不经过它。所以「自目标不写『A 对 A』」「多目标剔除自己」这次修的正是第 1 轮发现的实际分叉，却没有回归护栏。建议在 `tests/web-logic.test.ts` 直接补三条：单目标、自目标、多目标含自己。

### R5（minor）残留注释指向已删除的节点

`src/web/table.ts:166`：「比角落的 `prompt` 显眼」——`.prompt` 已在 `mount()` 与 CSS 中删除。纯注释问题。

### R6（minor，健壮性）`describeUse` 用对象同一性筛「自己」

`src/web/request.ts:132` `targets.filter((each) => each !== from)`。当前所有调用点（`CardUsed` 的 `player/targets`、`CardResponded` 的 `player/from`）都来自引擎同一批 `Player` 实例，**安全**；但 `selection.ts` 早就踩过「界面拿到的可能是同座位的另一个实例」（`tests/web-logic.test.ts:114-122` 的 B-3 用例）。改成 `each.seat !== from.seat` 与既有口径一致，零成本。

## 新引入问题排查（结论）

- `onSettled` 在 `submit` 内 `resolve` 之后同步执行：引擎的续体是微任务，不会插到它前面；不会清到「下一条新询问」。✔
- `onSettled` + `submitCurrent` 造成**两次 render**（onSettled 一次、`submitCurrent` 末尾一次），但 `syncCenter` 按 `seq` 缓存、`bannerKey` 不变，没有动画重播或状态错乱。✔
- `onSettled` 在 `humanAgent.submit` 抛错时（无等待询问）不会触发；R1 的抛错点在 onPick，已单独记录。
- `describeUse` 给响应条目的文案（「响应 · 电脑1 对 电脑0」）与箭头方向一致，不构成误导；spec 的响应场景只要求「标明它是响应」。✔
- `bannerKey`：正常路径无漏播；例外只有 R2 的面板路径（同一文案的连续询问）。✔
- 引擎侧本轮只动了 `damage.ts` 的 0 点守卫，不影响随机流与既有 701 用例。✔
- 截图与源码时序一致；8 人/5 人越界检查为 0，手牌完整。✔

## 第 2 轮总评：**可交付（建议顺手修 R1）**

第 1 轮的 critical（C1）与 major（M1）主路径都已修实：最终代码的 5/8 人自检重叠 0、越界 0，超时不再把红条与按钮留在假状态；闸门 701 通过、lint/build 干净、`openspec validate` 通过。剩下的唯一实质缺陷是 **M1 在新开的面板路径上少收了一步 `hideChooser`**（30s 超时后全屏面板残留、点选项抛错），一行可修；其余是注释、测试与健壮性 nit。修掉 R1 即可归档。

---

# 第 3 轮复核（只读，最后一轮）

复核对象：23:03 的 `main.ts` / `request.ts` / `debug.ts` / `table.ts` 与 23:03:52 的 `tests/web-logic.test.ts`。

## 复跑闸门

| 项 | 结果 |
|---|---|
| `pnpm lint` | 干净 |
| `pnpm test` | **705 passed** / 30 files（23.6s） |
| `pnpm build` | 通过（JS 113.17 kB / gzip 29.88 kB） |

## R1–R6 落地核验

| 项 | 落地 | 证据 |
|---|---|---|
| R1/R2 面板与超时收口 | ✔ | `main.ts:526-535` 去掉 `if (!current) return`，无条件清 `current/lastAsked/play/discard` → `table.hideChooser()` → `render()` |
| R3 `.judgebox` 排除理由 | ✔ | `debug.ts:24-28` 写明「覆盖在出牌区上的浮层」+「越界由 `reportOverlap` 的越界检查负责」 |
| R4 `describeUse` 用例 | ✔ | `web-logic.test.ts:386-404` 四条：自目标/空目标、多目标剔除自己、他人、换实例认座位 |
| R5 残留注释 | ✔ | `table.ts:166` 已改为「靠近玩家视线落点」，不再提 `prompt` |
| R6 座位号判断 | ✔ | `request.ts:132` `each.seat !== from.seat`，注释与 `selection.ts` 的口径一致 |

## 1. 三条路径的状态机（推演）

- **人类正常提交**（`submitCurrent`）：先按旧 `current/play` 算好应答 → `humanAgent.submit` 内 `resolve` → `onSettled` 同步清状态 + 关面板 + `render()` → 回到 `submitCurrent` 再清一次 + `render()`。两次 render 都发生在引擎续体（微任务）之前，`syncCenter` 按 `seq` 缓存、`bannerKey` 不变，无动画重播、无状态错乱。
- **面板应答**（chooser onPick）：`current = undefined` 提前清也不再有影响——`onSettled` 现在无条件清 `lastAsked`（R2 的残留已消），并重复 `hideChooser()`（幂等）。面板的 onPick 回调已被 `hideChooser` 置空，超时后即使点到残留节点也是 `?.` 空操作。
- **30s 超时托管**：timer → `submit(fallback)` → `resolve` + `onSettled` → 红条、选择状态、全屏面板一并收掉，引擎继续。此前 R1 的「面板残留 + 点选项抛错」两个症状都消失（`hideChooser` 同时清 `onPick`）。

## 2. `onSettled` 会不会误关下一次询问的面板

不会。`onSettled` 在 `submit` 内**同步**执行，`resolve` 只把引擎续体排进微任务队列；下一条 `*Asked` → `onRequest` → `present()` → `showChooser()` 一定晚于本次 `onSettled` 的当前调用栈。且 `present()` 自己开头还会 `hideChooser()`，即使换一种调度顺序也不会出现「先开后被关」。

## 3. 本轮新引入的问题 / 第 2 轮其余 minor

- **未发现新缺陷。** 引擎侧本轮无改动；UI 侧只改了收口与文案判断。
- 唯一可清理项（**minor**）：`main.ts:297-302` 的 onPick 里 `current = undefined; table.hideChooser();` 已成为 `onSettled` 的重复动作，可删（当前无害，`hideChooser` 幂等、`render` 多一次也无副作用）。
- 观察（非缺陷）：人类每次提交会 render 两次（`onSettled` 一次、`submitCurrent`/onPick 末尾一次）。两帧在同一任务内，用户不可见；若将来 `sync` 里加动画最好记住这一点。
- 第 2 轮的 R2–R6 全部已清；第 1 轮的 C1/M1 与 13 条 minor 均已闭环。

## 第 3 轮总评：**可交付**

critical 0 / major 0 / minor 1（onPick 的重复清理，可留可删）。第 1、2 轮的全部 finding 已修实且落在测试或自检里；705 用例、lint、build 全绿，面板/超时/正常提交三条路径的状态收口一致。可以归档。
