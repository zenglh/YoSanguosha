# phase20-add-identity-game-session 对抗式审查

**快照**：分支 `master`，**仓库无任何 commit**（`git status` 全为 untracked），审查时点 2026-10-16。
关键文件 `sha1sum`：
`src/engine/session.ts=45c54168…`、`tests/session.test.ts=bc98a30c…`、
`src/engine/cards/tricks.ts=38d4a560…`、`src/engine/identity.ts=8d836c27…`。

**用例数**：`pnpm test` → **30 files / 660 passed**（作者报 660，复现一致）；
`pnpm lint` 干净；`pnpm build` 通过。
`tests/session.test.ts` 单跑 5 passed。

**命令复现**：`pnpm lint`（净）、`pnpm build`（净）、`pnpm test`（660 绿，29.9s）、
`npx vitest run tests/session.test.ts --reporter=verbose`（拿到回合数分布）。

---

## critical

无。未发现会崩、会永久卡死、或静默丢数据的问题。

---

## major

### M1 —— 人类被永久钉死在「主公」，身份局的核心体验（隐藏身份）从头到尾没被验到

`src/engine/session.ts:44` `assignRoles(room, players)` 不传 `lordSeat` → 主公恒为 `players[0]`
（`src/engine/identity.ts:50-53`）；`src/web/main.ts:89` 把人类放在 `seat 0`（`new Player(0, 0, '你', …)`），
且 `players = [human, …]`（`main.ts:90-93`）。因此 **人类每一局都是主公、且恒为先手**。

实测（无头 Edge，5 个种子）：
```
seed=1/3/7/11/42 → 「你的身份：主公」×5，全部相同
```
**具体失败场景**：无论选哪个种子、哪个武将，人类永远是主公；无法以忠臣/反贼/内奸身份游戏，
反贼/内奸的胜负分支对**人类**永远不可见。更严重的是：spec 的
「身份的信息集 … 人类 SHALL NOT 看到别人的身份」这条验收，被 `M2`（别人身份一律不画）与
「人类就是主公」两件事**双重掩盖**——它从来没在人类不是主公的局里被验过。

**修复方向**：`main.ts` 不固定人类座次；先洗座次/随机定主公，再把 `Room.start()` 的起跑点对齐
到主公（`start()` 现在硬从 `players[0]` 起跑，见 `room.ts:882`），或允许人类坐非 0 座次并让
`startSession` 接受 `lordSeat`（同时保留「首回合是主公」的断言）。

### M2 —— 别人的「主公」身份在界面里不显示，与 spec / design / tasks 三处冲突

`src/web/table.ts:279-284` 对**每一个** tile 无条件写死 `ROLE_ICON('unknown')`，没有 `isLord` 分支：
```ts
const role = tile.querySelector<HTMLImageElement>('.role');
if (role) { role.src = ROLE_ICON('unknown'); role.alt = '身份未知'; }
```
对照：
- `openspec/changes/phase20-add-identity-game-session/specs/app/session/spec.md`
  Scenario「主公的身份公开」：**THEN 主公是公开的（大家都看得到他是主公）**；
- `design.md` D3：「主公是公开的 … 所以「主公」这一格照常显示」；
- `tasks.md` 4.2：「**主公例外——他本来就是公开的**。验证：人工——过程中看不到别人的身份，**但看得到谁是主公**」（已勾 [x]）。

**具体失败场景**：任何一局里主公不是人类时，人类**看不到**谁是主公 —— 而这是身份局里唯一的公开牌面。
目前它**只因为 M1（人类永远是主公）而看不出来**：seed 实测中「主公」出现次数 = 1（仅人类自己的 infobar），
4 个对手席位全为「身份未知」。**一旦按 M1 的修复方向让人类不再是主公，这条立刻暴露。**

**修复方向**：`syncTileStates` 对 `seat.player.isLord` 画 `ROLE_ICON('lord')`（`public/assets/image/role/` 下有 `unknown`/`lord` 等图），其余仍 `unknown`。

---

## minor

### m1 —— `design.md` D2 与 spec / 实现互相矛盾（GameStart 在发牌「之前」还是「之后」）

- `design.md` D2 伪序：`… → 发 4 张 → Notify.GameStart → start()`，并明写「**不能在发牌之前**」（design.md 正文）。
- `spec.md` Requirement「开局与终局的通知」：**「开局通知 SHALL 在发牌之前发布」**；
  `proposal.md`、「20261016-M1收尾…」决策档「追加：phase20 实施前的口径」原文亦然。
- 实现 `session.ts:49-51`：`notify(GameStart)` **先**、`drawCards(START_HAND)` **后** → **符合 spec、违背 design**。

`tasks.md` 6.5「核对 design D1–D6 与实现一致」已勾 [x]，但 D2 实际不一致。
（功能上无害：`main.ts` 的 GameStart 处理只 push 一行日志再 `render()`，不清手牌，两种顺序都不丢牌。
但文档层是矛盾，归档前必须把 design.md 的 D2 改成与 spec 一致。）

### m2 —— 「GameStart 在发牌之前」没有测试兜底，而 tasks 3.1 声称有

`tests/session.test.ts:53` 只断言 `starts` 的**条数**为 1（`capture()` 也只收 GameStart/GameOver，
不收 CardsDrawn，见 `session.test.ts:19-35`），**没有任何顺序断言**。
`tasks.md` 3.1 的验证原文：「单测——通知序列里「开局」出现在任何「有人摸牌」之后、且只有一次」——
后半句（次数）有，前半句（顺序）**根本不存在**；`tests/notify.test.ts` 也不覆盖 GameStart/GameOver
（只有「用牌通知」「询问种类」）。
决策档本身把它列为「两条没有测试兜底的静默陷阱」之一，属于**已知缺口**，但 tasks 3.1 的勾选与
措辞会让人以为它被测过。

### m3 —— 200 局那条「胜方与身份自洽」对当前实现近似恒真，`tasks.md` 6.2 的「必红」表述过强

`tests/session.test.ts:99-109` 的不变量：`winners` 由 `identity.ts:111-117` 用**单一 role 过滤**构造
（`player.role === Role.Rebel` / `=== Role.Renegade` / `=== Lord||Loyalist`）。于是
`new Set(winners.map(w => w.role))` 恒为单元素集合，断言 `toEqual([Role.Rebel])` **对当前实现恒真**。

**具体失败场景（它能抓住 / 抓不住什么）**：
- 抓得住：把过滤集合写宽（如主公方分支多带一个 `Rebel`）→ `roles={Lord,Loyalist,Rebel}` → 红。
- **抓不住**：把 `identity.ts:109-118` 的**分支 2 与分支 3 调换**（注释里警告的那个 bug：内奸永远赢不了）
  → `winners` 变成反贼 → `roles={Rebel}` → **200 局全绿**。
  任务 6.2 声称「故意把胜负判定改错一处，该断言必须红」——只在改动落在 role 集合上时成立。
三种胜负的**方向正确性**实际由 `tests/identity.test.ts:142/156/180/194`（内奸单挑·反贼胜·反贼全灭仍反贼胜·主公忠臣胜）
覆盖，200 局只是补充。结论：不构成缺陷，但 tasks 6.2 的验收描述应改为「抓过滤集合被写宽这一类回归」。

### m4 —— 重叠自检的选择器列表未覆盖新出现的选将/终局面板

`src/web/debug.ts:18-41` 的 `OVERLAP_SELECTORS` 里没有 `.chooser` / `.chooser .title` / `.chooser .row` / `.chooser .opt`
（`.tile .role`、`.hand .c` 等旧元素在列）。所以 `?debug=overlap` 的「重叠 0 处」**不覆盖**
`phase20` 新增的选择/揭晓面板。
实测：`?seed=3&debug=overlap` → `元素数 38 ｜ 重叠 0 处`（通过），但当次面板未打开、且其选择器不在列表。
注意 `.chooser` 是**全屏覆盖层**（`style.css:166` `position:absolute; inset:0; z-index:20`），
结构上无法直接并入「两两求交」（必然与底下的牌桌重叠）——所以要么为面板另开一个内部自检，
要么在文档里明确「自检不含盖 chooser」。现状是既不含盖、也没声明。

### m5 —— 交互自检的「选目标」一步在当前手牌下可能空转

`?seed=3&debug=interaction` 实测：
```
① 初始      可选牌 5 张 ｜ 确定 disabled=true
② 选一张牌  可点目标 0 个 ｜ 确定 disabled=false
③ 选目标    确定 disabled=false ｜ 取消 disabled=false
④ 画布适配  缩放=0.583 画布=746×458 视口=746×483 确定钮底=358 → 完整可见
⑤ 点确定    已选清空=true
```
②「可点目标 0 个」——`debug.ts:108` 点的是第一个 `.hand .c.selectable`，它恰是无需点目标的牌，
于是 ③ 的「选目标」一次都没真正点过（`.tile.selectable` 不存在则 `click()` 落空）。
自检自身的判据（「确定可用 + 不出视口」）仍通过，但**它没有证明选目标链路可用**。
建议：挑一张 `targets.length > 0` 的可选牌再点目标。

### m6 —— 文档陈旧：proposal 的 Impact 与 tasks 3.3 仍指 `src/web/presenter.ts`

`proposal.md` Impact 列「`src/web/presenter.ts` —— 两个新通知的渲染」，`tasks.md` 3.3「补这两个 case」（已勾 [x]），
但该文件**已被删除**（`src/web/presenter.ts` 不存在），两个通知的渲染实际在 `src/web/main.ts:69-79`。
Impact 也未列 `src/web/table.ts` / `src/web/answer.ts`（本次实际改动）。
（删除本身**正确**：全仓 `grep LogPresenter`/`web/presenter` 只剩 archive 与 tmp 下的历史文本，`src/` 零引用。）

### m7 —— `general.ts` 的 `shortcut` 注释与本 change 的 D4 决定矛盾且未更正

`src/engine/general.ts:55-56`：
```
* shortcut: 应答方只拿得到 key … phase19 要显示武将牌面时要靠 `ChoiceRequest.data` 传一份「key → 展示信息」的映射。
```
而本 change 的 D4 明确**否决**了给 `ChoiceRequest` 加字段、改用 `generalOf()`（`answer.ts:78-88`）。
这条注释是「本 change 的决策造成的陈旧」——按 CLAUDE.md「清理自己造成的」，本应在 D4 落地时一并改掉。

### m8 —— 头像路径：tasks 4.4 / CLAUDE.md 写的位置与实际 assets 不符（代码是对的）

`tasks.md` 4.4 写「头像（`/assets/image/generals/avatar/<objectName>.png`）」，
CLAUDE.md 命名约定写「武将头像 `…/image/generals/avatar/<pinyin>.png`」；
实际 `public/assets/image/` 下**没有** `generals/avatar/`，而是 `image/general/<objectName>.jpg`（60 个，
`scripts/sync-assets.mjs:81` 生成）。代码用的正是实际路径（`answer.ts:86`、`main.ts:127`、`table.ts:48`），
实测选将面板 `img src="/assets/image/general/sunshangxiang.jpg"` 正常。属文档待更正，非代码缺陷。

### m9 —— 选将/择牌面板打开时「取消」钮仍可用，`submitCurrent` 的 default 分支不清询问

`main.ts:177` `cancelEnabled: current !== undefined` → 对 `card-chosen` / `choice` 也为 true；
`main.ts:298-301` default 分支只 `break`，**不调 `humanAgent.submit`**，随后清空 `current` 并 `hideChooser()`。
即：在这两类询问上点「取消」= 面板消失、引擎那条 Promise 无人应答（只能等 `HumanAgent` 的 30s 兜底）。
**当前不可达**：`.chooser` 是全屏覆盖层（`style.css:166`），遮住了按钮，所以实际点不到；
但键盘焦点可达，且逻辑上是「不答复却清空界面」的隐患。修复：`card-chosen`/`choice` 时令 `cancelEnabled=false`。

---

## 逐条核验表

| # | 断言 | 判定 | 证据 |
|---|---|---|---|
| 1 | 崩溃守卫修在根上；`hasAnyCard` 判据够；无别的牌同形状 | **成立** | `tricks.ts:32-34` `hasAnyCard` 覆盖 `hand`+`equips`+`judgeZone`——`player.ts:31/34/35` 是全部容器，无遗漏。守卫在 `tricks.ts:73`（过河拆桥）/`tricks.ts:96`（顺手牵羊），**根因位**正确（`design` D5）。全部 `askForCardChosen` 调用点：`tricks.ts:74`（拆，已守卫）、`tricks.ts:97`（顺，已守卫）、`tricks.ts:307`（五谷，`tricks.ts:302` 已 `if (!pool?.length) return`）、`equipment-skills.ts:158`（寒冰剑，`equipment-skills.ts:152/157` 每轮前置检查 `hand+equips===0` 则 break）。借刀（`tricks.ts:187-235`）每次现取武器并复检。**无第三个同形状漏点**。 |
| 2 | `startSession` 顺序与理由 | **部分成立** | 代码序（`session.ts:40-53`）= 牌堆→分身份→断言→选将→**GameStart**→发 4 张→`start()`。三处硬约束成立：起手牌在 `start()` 之前（`start()` 是阻塞循环）、GameStart 在 `start()` 之前、身份在选将之前（`general.ts:60` 选将读 `isLord`）。`buildStandardDeck`（`deck.ts:43`）也消费 `rng`，故它必须与 `assignRoles`/`selectGenerals` 同处一条固定序——同种子用例（`session.test.ts:64-78`）兜底。**唯一不一致**：GameStart 的位置与 `design.md` D2 相反（见 m1），与 spec 一致。 |
| 3 | 「首回合是主公」断言能否被绕过 / 顺序口径 | **成立（且不可绕过）** | `assignRoles`（`identity.ts:48-53`）无 `lordSeat` 时取**传入数组**的 `[0]`；`Room.start()`（`room.ts:882`）从 `room.players[0]` 起跑；`assertLordGoesFirst`（`session.ts:60-63`）判 `room.players[0].isLord`。若调用方传的 `players` 与 `room.players` 次序不同 → lord 落在 `players[0]`、断言查 `room.players[0]` → 必然 throw。**结论：顺序错会被断言拦下**（`addPlayer` 按 seat 排序 `room.ts:140`，`main.ts` 与 `session.test.ts` 两处传参均同序）。**副作用**见 M1（人类恒为主公）。 |
| 4 | `Notify.GameOver` 负载与时机 | **成立** | 发在 `room.finished=true`（`identity.ts:121`）与 `trigger(Event.GameOver)`（`:122`）之后（`:125`）。`winners` 由 role 过滤构造（`:111-117`），**不可能含 `role===undefined`**。无身份局面 `hasAnyRole`（`:79-81`）早退 → **不发通知**（正确，`identity.ts:100`）。`winners` 不可能为空：5–8 人表（`:19-33`）恒有 ≥1 反贼、且过滤含**已阵亡**者（`:180` 单测钉住）。发不出仅两种良性的情形：①无身份局（早退）；②未收敛到 `turnLimit` → `room.ts:879-881` 抛错（测试中即红）。 |
| 5 | 200 局断言强度 | **部分成立** | 无**逻辑恒真**断言（`session.test.ts:49/54/55/56/57`、`96`、`6.4` 均有内容）。但「胜方与身份自洽」（`:99-109`）对当前实现近似恒真——见 m3（调换内奸分支该断言仍绿；方向正确性靠 `identity.test.ts`）。**`turnCount<500` 边界=安全**：实测**作者/我最大回合数：5 人 116、8 人 119**（中位 39/53，最小 11/9），距 500 有 **4 倍余量**。失败模式是**红**不是静默通过——一旦逼近，`room.start()` 在 `turnCount>=500` 时先 `throw`（`room.ts:879-881`），测试以引擎错挂掉。 |
| 6 | 浏览器实测是否看少 | **部分成立** | 复现了作者两条：`?seed=3` 4s → 面板「选择你的武将」+ `img=/assets/image/general/sunshangxiang.jpg` + 「吴 · 3 体力」；`?seed=3` 900000ms → `chooser open reveal`，标题「电脑1、电脑2 胜」，五人身份揭晓。新加的两个自检**仍通过**：`?debug=overlap`→`元素数 38 ｜ 重叠 0 处`；`?debug=interaction`→5 步全过（画布完整可见）。**但**选择器列表漏了新的面板（m4），且交互自检的选目标一步空转（m5）。另：加了身份/武将后，人类必须先点选将面板才走到第一处出牌询问——自检靠 30s 兜底自动应答才触发（预算须 ≥ 兜底时长）。 |
| 7 | 信息集是否泄漏别人的身份 | **成立（无泄漏）** | 过程中三条路径逐一核过：`table.ts:279-284` 一律 `unknown`（非主公也如此）；`table.ts:336/339` 与 `main.ts:69-79` 只写**人类自己**的 role；日志无 role；`syncHand`/`center` 无 role；`?debug=` 输出（`debug.ts`）无 role。实测 3 个种子：`忠臣=0 反贼=0 内奸=0`，仅 `主公=1`（自己的 infobar）。`showReveal`（`main.ts:119-131`）只在 `outcome`（GameOver 设置）后调用。**唯一次要问题**在 M2（该显示的「主公」没显示），不是泄漏方向。 |
| 8 | `main.ts` 分配是否完备 | **成立（有 1 处隐患）** | `narrowRequest`（`request.ts:49-95`）穷尽 7 类，`scheme` 与 `UiRequest` 联合一一对应。`present`（`main.ts:310`）+ `render`（`114`）+ `chooserOptions`（`answer.ts:62-91`）覆盖全部：use-card/card/discard/skill-invoke/player-chosen 走手牌与按钮；card-chosen/choice 走选择面板（`main.ts:134-148`）。**没有哪一类失去落点**。隐患：面板类询问的「取消」见 m9。 |
| 9 | 删 `LogPresenter` 对不对 | **成立** | `src/web/presenter.ts` 已不存在；全仓 `grep LogPresenter`/`web/presenter` 只剩 `openspec/changes/archive/**`、`openspec/changes/phase19/**`、`tmp/**` 的历史文本，**源码零引用**（`src/` 下 `presenter.ts` 是**引擎**层那个，与 web 无关）。`index.html` 只挂 `src/web/main.ts`。删除正确；余下的是文档陈旧（m6）。 |

---

## 总评：**需修复后交付**

代码层面**无 critical**，闸门全绿（660/660 + lint + build），那个既存崩溃的根因修复**成立且被两条有意义的单测钉住**
（`tests/tricks.test.ts:225-260`：目标在无懈子流程打光最后一张牌 → 不询问、不抛错、无效果），
200 局自对弈的**边界是安全的**（实测最大回合 119，上限 500，逼近时是红不是静默通过）。

但有两处 **major** 必须先处理再交付：
1. **M2**（`table.ts:279-284` 不画主公身份）与 spec Scenario、design D3、tasks 4.2 三处直接冲突，属**漏做**；
2. **M1**（人类恒为主公，`session.ts:44` + `main.ts:89`）把身份局最核心的「隐藏身份」体验与验收**整体消音**——
   它同时掩盖了 M2，也让「人类只看得到自己的身份」这条验收只在主公视角下成立。

另需在归档前一并订正三处文档矛盾（m1 `design.md` D2 与 spec 相反、m6 proposal/tasks 仍指已删的
`src/web/presenter.ts`、m3 tasks 6.2 的「必红」），并把 m4/m5/m9 作为已知缺口记入 spec 或注释。

**未查/放弃项**：没有逐张复算标准 108 张在真实对局中的触发率（超出本 change 范围）；
`?debug=` 只在无头 Edge 的一个视口（746×483）下验过，多视口的排版未覆盖。

---

# 第 2 轮复核（2026-10-16，本节的结论取代上面第 1 轮的「总评」）

**快照**：文件已更新（`main.ts`/`table.ts`/`debug.ts`/`session.test.ts`/`session.ts` 未动/多处文档）。
**闸门（我自跑）**：`pnpm lint` 净、`pnpm test` → **661 passed / 30 files**、`pnpm build` 通过。

## 逐条处置复核

| 项 | 处置 | 我的复现 |
|---|---|---|
| **M1** 人类恒为主公 | `main.ts:94-98` 用 `room.rng.pick` 随机座位、`?seat=N` 可指定 | **成立**。6 个种子实测人类身份 = 反贼/忠臣/反贼/内奸/忠臣/反贼（各不相同，与作者一致）；不再恒为主公 |
| **M2** 别人是主公不显示 | `table.ts:282-288` 改「主公 / 未知」两类 | **成立**。6 种子里每局恰好 `lord.png`×1 + `unknown.png`×3（4 个对手）；人类为主公的 seed=7 → `unknown`×4（自己在 infobar）。素材 `public/assets/image/role/{lord,unknown}.png` 齐、`sync-assets.mjs:111-112` 已加且 `need()` 断言 |
| **m9** 面板类询问的取消钮 | `main.ts:201` `cancelEnabled = current!==undefined && chooserOptions(current)===undefined` | **成立**：`card-chosen`/`choice` 时取消钮禁用（`submitCurrent` 的 default 分支因此不可达） |
| **m5** 交互自检选目标空转 | `debug.ts:104-122` 循环挑「有目标可选」的牌，无则明报「★…这一步没被验到」 | **成立**：重跑 `?debug=interaction` → ②「可点目标 **1** 个」、③ 真的点了目标、确定转 enabled |
| **m2** GameStart 顺序无测试 | `session.test.ts:64-86` 新增 | **成立**：`order[0]==='start'` + start 仅 1 次 + draw>0，有真断言 |
| **m1** design D2 与 spec 矛盾 | `design.md:42-54` 改成「选将之后、发牌之前」并注明写反过 | **成立** |
| **m6** 文档指已删 `web/presenter.ts` | `tasks.md:30`（3.3）改写、Impact 已清 | **成立**（`grep web/presenter` 变更档内只剩历史说明） |
| **m7** `general.ts` shortcut 注释 | `general.ts:55-56` 改成「界面自己查 `generalOf`，不扩协议字段」 | **成立** |
| **m8** 头像路径 | `tasks.md:37` 改成 `/assets/image/general/<key>.jpg` | **部分**：`CLAUDE.md:74` 仍写 `…/image/generals/avatar/<pinyin>.png`（未见改）——见 R4 |
| **m4** OVERLAP_SELECTORS 不含 chooser | 未加（认同结构上无法并入） | **同意不加**，但见 R5（缺注释） |

**信息集泄漏复扫（M2 之后的通道）**：中局 8 份 dump（`seed=1..6`、`?seat=2`、`seed=7`）逐一统计——
每份里 **恰好一个**「忠臣/反贼/内奸」出现（=人类自己的 infobar，`table.ts:342`）+ 一个「主公」
（=对手 seated lord 的 `role.alt`，`table.ts:288`）；`seed=7`（人类=主公）则只有 1 个「主公」、其余 0。
其余通道复核：`showReveal` 仅在 `outcome`（`main.ts:141-154`）后走；日志（`main.ts:66-79`）无 role；
`selfbar.title`/`infobar`（`table.ts:339/342`）只写人类自己；`?debug=` 输出（`debug.ts`）不读 role；
`table.ts:284` 只算 `isLord`。**终局前无任何角色泄漏别人的具体身份**。终局 dump（seed=3，900000ms）
→ `chooser open reveal`、标题「电脑0、电脑4 胜」、逐行「电脑0（反贼）… 4 体力」。**M2 修复完整。**

## 第 2 轮新增问题（均为 minor，无 critical、无 major）

### R1 —— `?seat=<非数字>` 把页面打成空白（新引入的崩溃）
`main.ts:97` `Math.max(0, Math.min(seatCount - 1, Number(wantedSeat)))`：`Number('abc')=NaN` → 夹取结果仍是 `NaN`
→ `humanSeat=NaN` → 循环里 `seat === NaN` 恒假 → **没有人类玩家**，`human = players[NaN] = undefined`
（`main.ts:115` 的非空断言 `!` 把类型错误藏了）→ `table.mount(room.players, undefined)`（`main.ts:133`）
→ `orderFrom` 解引用 `human.seat`（`table.ts:462`）**抛 TypeError**，且发生在 `startSession` 之外的模块顶层，无 catch。
**复现**：`msedge --headless … "http://localhost:5178/?seed=1&seat=abc"` → dump 里 `tiles=0`、无 infobar（空白页）。
**修复**：`const n = Number(wantedSeat); humanSeat = Number.isFinite(n) ? clamp(n) : <fallback>`；
或整段用 `Number.isInteger` 守卫。（`?players=<非数字>` 同理会崩，但那处是**既有**代码，非本 change 引入。）

### R2 —— `?seat=` 与随机座位**不是同一种子下的同一局**
`main.ts:98` 随机时才调 `room.rng.pick`；`?seat=N` 时**不消费**这个随机数，于是后续 `setDrawPile` 的洗牌、
`assignRoles`、`selectGenerals` 全部错位。**具体后果**：`?seed=1`（随机座位）与 `?seed=1&seat=<该种子本会选中的座次>`
**不是同一局**（牌堆/身份/武将全不同）——`?seat=` 因此**不能用来「把随机局固定成某个座次复现」**，
而它的名字（以及修复说明「同种子仍是同一局」）会让人以为可以。
**修复**：无论是否给了 `?seat=`，都先消费一次 `room.rng.pick`，再在结果上覆盖：
```ts
const picked = room.rng.pick([...Array(seatCount).keys()]) ?? 0;
const humanSeat = wantedSeat !== null ? clamp(...) : picked;
```
这样两条路径同种子同局。

### R3 —— `main.ts` 自己的模块头注释在 M1 修复后过时
`main.ts:25` 仍写「人类坐 0 号位，其余是电脑」；`main.ts:30` 的查询串说明没有 `?seat=`。
这属于「自己刚改出来的陈旧」，按 CLAUDE.md 该当场改掉。

### R4 —— `CLAUDE.md:74` 的武将头像路径仍与实际不符
仍写「放进 `public/` 后 … 武将头像 `…/image/generals/avatar/<pinyin>.png`」，实际是 `public/assets/image/general/<key>.jpg`
（`scripts/sync-assets.mjs:81`）。本条 `tasks.md:37` 已改，`CLAUDE.md` 未改（归档同步 CLAUDE.md 时一并改）。

### R5 —— `OVERLAP_SELECTORS` 排除 chooser 这件事没有任何落纸
`debug.ts:18-41` 没有一行注释说明「`.chooser` 是全屏覆盖层，故意不纳入两两求交」。
同意不纳入，但建议加一行 `// shortcut: .chooser 是全屏覆盖层，与底下所有元素相交，故不纳入；面板内部排版另有人工验收`，
否则下一个人会「顺手补上」并得到一份假的重叠报告。

### R6（观察，非缺陷）—— 交互自检「一张需选目标的牌都没有」时的退化路径
`debug.ts:108-117`：无牌需选目标时会**逐张点完所有可选牌**，随后 `confirm.click()` 用最后一张应答；
若 `playAnswer` 返回 `null`，`submitCurrent`（`main.ts:302`）早退，那条询问留待 30s 兜底。
只在自检的退化分支出现，不影响正常玩，记一笔即可。

## 第 1 轮遗留 minor 的判断

- **`turnCount < 500` 边界**：从来不是缺陷，**无需处理**（第 1 轮实测 5 人最大 116 / 8 人 119，上限 500；逼近时 `room.ts:879` 先抛错 = 红，不会静默通过）。
- **「胜方与身份自洽」近似恒真（第 1 轮 m3）**：**不值得补强断言**。三条胜负分支的**方向正确性**已由
  `tests/identity.test.ts:142/156/180/194` 逐条覆盖（含「内奸单挑获胜」与「反贼已全灭也算反贼胜」），
  200 局那条的职责只是「抓 filter 被写宽」这一类回归，它做得到。
  建议**只改 `tasks.md` 6.2 的措辞**——「故意把胜负判定改错一处必红」只在改动落在 role 集合上时成立，
  调换内奸分支仍绿。

## 第 2 轮总评：**可交付**（附 R1–R5 五条 minor 待办）

两个 major **均已修复且由我独立复现**（内容/席位随机化、主公公开、无泄漏）；m2/m5/m7/m9 等 minor 也已落地并复现；
信息集通道全扫无遗漏。闸门 `lint` / `test(661)` / `build` 三绿。
新增问题全部是 **minor**——最重的一条是 R1 的 `?seat=<非数字>` 空白页崩溃（仅畸形调试查询串可达，不影响正常对局）。
上述五条不阻断归档，建议随归档的同一次提交清掉（R1 的守卫 + R2 的 rng 对齐是两行以内）。
