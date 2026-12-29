# phase19-add-table-ui 对抗式审查

**快照**：分支 `master`，仓库**无任何 commit**（`git status` 全部 `??`），故本次审查按工作区文件本体进行，无法用 diff 交叉。
审查时间 2026-10-16。审查者只读源码，未改 `src/`、`tests/`、`openspec/`、`docs/`。

**独立复跑的闸门（全部我自己跑的）**

| 闸门 | 结果 |
|---|---|
| `pnpm lint` | 通过，无输出（`$ eslint .`） |
| `pnpm test` | **646 passed (646)**，29 files，19.73s |
| `pnpm build` | 通过，47 modules，`dist/assets/index-D1PjCM4_.js 95.47 kB` |
| `?debug=overlap`（headless Edge，1246×703） | `元素数 26 ｜ **重叠 0 处**`；各段逻辑高 `.row-top=174 .band=251 .infobar=71 .selfbar=120` |
| `?debug=interaction`（headless Edge，1246×703） | 五步齐：①可选牌 5 张 ②选牌后目标 1 个 ③确定 disabled=false ④缩放 0.896 画布 1146×703 完整可见 ⑤已选清空=true |

作者的 646 / 26 元素 / 重叠 0 / 五步通过——**数字与结论均复现**。

---

## critical

### C1. `card-chosen`（从目标区域里选一张牌）在界面上**没有任何落点**——确定永久禁用、没有可点的牌
- 证据
  - `src/web/main.ts:91-95`：手牌视图只由 `human.hand` 生成；`src/web/main.ts:128-130` 却把 `req.visible`（**目标**的装备/判定区牌）当成「可选的牌」放进 `playableCards()`。两者的集合不相交。
  - `src/web/main.ts:147-148`：`case 'card'/'card-chosen': return play.card !== null`——而 `play.card` 只能由「点手牌」设置（`src/web/main.ts:190-192`，`onCardClick` 只挂在手牌节点上，见 `src/web/table.ts:254`）。所以 card-chosen 期间确定**永远 disabled**。
  - `src/web/table.ts` 全文没有渲染 `req.visible` 的地方（`grep -rn "visible" src/web/*.ts` 只有 `human-agent.ts:77`、`main.ts:129`、`request.ts:62`）。
- 实测复现（我跑的，不是转述）：`?seed=1&players=4&rounds=2&debug=interaction`，60s 虚拟时间后 DOM 停在
  `prompt = 从 电脑1 的区域里选一张牌`，`id="btnConfirm" disabled=""`，手牌 2 个节点、0 个 selected。
  15s 预算时游戏**第三次出牌后即停住**（日志仅 `你的回合 / indulgence / dismantlement` 三行），把预算加到 60s 才靠 **30 秒兜底超时**又走两步——即这条询问的唯一应答者是人类代理的定时器。
- 具体失败场景（真实人类，非 debug 模式）：
  1. 人类打出【过河拆桥】/【顺手牵羊】（`src/engine/cards/tricks.ts:70`、`:91`，asker 是使用者=人类），或佩【寒冰剑】造成伤害（`src/engine/equipment-skills.ts:158`）；
  2. 界面提示「从 X 的区域里选一张牌」，确定禁用，目标区域里的装备**画不出来也点不到**；
  3. 盯着屏幕干等 **30 秒**（`main.ts:59` 的 `30_000`），期间界面完全无响应；
  4. 若此时点了唯一可点的【取消】：`main.ts:235-236` 交 `null`。当目标**没有手牌**（`choiceOf` 的 `handCount = target.hand.length`，`tricks.ts:41`）时，`src/engine/room.ts:544-548` 直接抛
     `选了「一张暗牌」，但这次询问没有暗牌可选` → `runRounds` 抛出 → `main.ts:285-287` 打一行 `★ 引擎抛错` → **整局结束**。
- 这正是 design D7 自认的「本 change 唯一会让整局不可用的故障模式」，且它**已经发生**：分发对 Notify 是穷尽的，但**渲染与点击路径不是**。
- 修复方向：手牌区之外要有一条「目标区域牌」的渲染通道——把 `req.visible` 画进一个候选条（复用 `.hand .c` 节点的同一套 id 复用与 `onCard` 回调），或在 `canConfirm` 里对 card-chosen 放行「确定=要一张暗牌」，两者选其一即可让这条询问可达；无论如何**不能让确定永久 disabled**。

---

## major

### M1. 渲染不订阅通知：AI 回合期间牌桌与日志**完全静止**，直到下一次询问
- 证据：`src/web/main.ts:45-55` 的 `Presenter.onNotify` **只往 `logLines` 里 push 字符串**，不调 `render()`；`render()` 只被 `onCardClick/submitCurrent/present/start` 调用（`main.ts:193,208,253,265,279,288`）。`room.notify` 是 `await this.config.presenter.onNotify(...)`（`src/engine/room.ts:371-373`），即**引擎刻意留出的「刷新界面」钩子被空置**（CLAUDE.md 硬约束 4：「引擎 await 该回调的时机就是等动画播完的时机」）。
- 具体失败场景：人类放弃出牌后点确定 → `submitCurrent` 立刻 `render()`（此刻引擎**还没**处理应答，`resolve` 的续体在微任务里、`render()` 在同步段里先跑）→ 人类的手牌/装备/体力/座位状态在 **整个 AI 回合轮**内保持旧值，日志一次不刷；等下一次人类询问才突然整批跳变。玩家看到的是「点了没反应、然后一夜之间天翻地覆」。
- 附带同源问题：出【闪】走 `room.respondCard`（`src/engine/cards/basic.ts:65`）→ 只发 `Notify.CardResponded`（`room.ts:490`），而 `main.ts:49` 只认 `CardUsed`，于是**人类打出的【闪】在手牌里消失、日志零行、出牌区零反馈**。
- 修复方向：`onNotify` 里对非询问类通知做一次（可节流的）`render()`；`CardResponded` 也进日志/出牌区。

### M2. `choice`（二选一）也没有落点：确定禁用，只能靠【取消】静默提交**第一项**
- 证据：`src/web/main.ts:155` `default: return false` 把 `choice` 判为不可确定（注释 `main.ts:149-150` 写「二选一的选项由面板上的按钮给」，但 `table.ts:187-197` 的 `buildPlatter()` 只建了确定/取消两个按钮，**没有选项面板**）；`main.ts:241-243` 的 `case 'choice'` **不看 `ok`** 就 `submit(request.req.choices[0] ?? '')`。
- 可达：`src/engine/equipment-skills.ts:190` 雌雄双股剑问人类目标 `['draw','discard']`；`:124` 麒麟弓问 `['OffensiveHorse','DefensiveHorse']`。
- 具体失败场景：人类被雌雄双股剑指定为目标 → 界面写「选择：DoubleSword」、确定禁用 → 人类只能点【取消】，于是**永远拿到 `choices[0]`（draw）**，无法选择「自己弃一张」；麒麟弓永远拆进攻马。
- 修复方向：把 `choices` 渲染成按钮（`present()` 的渲染路径 + `onRequest` 里透传），或至少在确定可用的前提下把当前选项显示出来；不许「取消=选第一项」。

### M3. 弃牌阶段点【取消】= 提交 0 张 → 引擎抛错、整局终止
- 证据：`src/web/main.ts:230-232` `humanAgent.submit([])`；`src/engine/room.ts:595-597` `if (chosen.length !== req.count) throw new Error('弃置张数错误')`。取消按钮此时是**可用**的（`main.ts:114` `cancelEnabled: current !== undefined`，`table.ts:304`）。
- 具体失败场景：人类回合结束、手牌数超体力（`src/engine/gamerule.ts:67-71` 的 `discardExcess`）→ 界面「弃牌：请选 N 张」→ 人类不想弃（或误点）【取消】→ 引擎抛错 → `main.ts:285-287` 捕获后打「★ 引擎抛错」，**整局结束**。
- 注：spec「弃牌询问的答复 SHALL 恰好包含引擎要求的张数」被这条路径直接违反。
- 修复方向：`cancelEnabled` 对 `discard` 置 false（`buildView` 里判 kind），或取消时按引擎兜底语义交 `seq.candidates.slice(0, count)`。

### M4. `HumanAgent.enqueue`：`onRequest` 同步抛错会**永久毒化**该代理，且异常被吞成 rejection
- 证据：`src/web/human-agent.ts:91-103`。`this.resolveFn` 在 `:97` 赋值、`:101` 调 `onRequest`；若 `onRequest`（= `main.ts:270` 的 `present` → `render()` → `table.sync`）同步抛错：
  - Promise 构造器把异常转成 **rejection**（调用方 `askForCard` 等不会同步抛，只会拿到一个 rejected promise）；
  - `this.resolveFn` **没被清回 `null`**、`this.current` 没清、`:99` 的 timer（若 `fallbackAfterMs>0`）**没被 clear**；
  - 于是下一条询问在 `:92` 撞上 `throw new Error('上一条询问还没结束')` → 每一次后续人类询问都失败 → 整局终止。渲染层任何一次异常都不可恢复。
- 具体失败场景：`table.sync` 里任何一个取值抛错（例如将来某个 `player.equips` 里混进非卡对象）→ 第一局即死，且报错信息是「上一条询问还没结束」，把根因埋掉。
- 修复方向：把 `this.onRequest?.(this.current!)` 包进 try/catch，在 catch 里清 `resolveFn/timer/current` 再 rethrow（或先 rethrow 后清）。

---

## minor

| # | 位置 | 问题 | 失败场景 / 修复 |
|---|---|---|---|
| m1 | `src/web/main.ts:270` + `human-agent.ts:99` | 兜底超时由**代理内部** `submit`，不走 `submitCurrent`，`main.current` 与按钮状态**不被清**（`present(undefined)` 在 `main.ts:261` 直接 return）。时间窗内（人类被跳过的整轮）确定/取消仍可点 | 点确定 → `human-agent.ts:83` `throw new Error('当前没有等待中的询问')`，控制台未捕获异常。修复：代理暴露「已结束」回调，或在 `submit` 后由 `main` 清 current |
| m2 | `src/web/main.ts:260-268` | `present(undefined)`（`narrowRequest` 形状不收窄）**静默丢弃**：不报错、不清理旧 `current` | 一旦哪个 Notify 的负载变形状，界面会拿**旧询问**的应答形状去答**新询问**，且新询问只能靠 30s 兜底。修复：`request === undefined` 时清空 `current` 并打一行日志 |
| m3 | `src/web/main.ts:274-289` | `try` 只包住 `runRounds`；`drawCards` 循环、`render()`、`reportOverlap()` 在 try 外，`void start()` 无 `.catch` | 这几处抛错 = **未捕获的 promise rejection**，页面无任何提示。修复：整体入 try 或 `void start().catch(...)` |
| m4 | `src/web/debug.ts:98-133` | 交互自检**没有判定行**：④ 只判「画布适配」，「确定按钮可用」只是打印；①②③ 全 0（可选牌 0 张）时 `confirm.click()` 点的是 disabled 按钮，⑤ 的「已选清空」恒为 true | 一副没有可出牌的手牌 → 自检**空过**并看起来"通过"。修复：加一行显式判定 `选牌数>0 && 选中目标数>0 && 确定可用` |
| m5 | `src/web/main.ts:267` | `reportInteraction()` 只在 `kind==='use-card'` 时触发，且**每次**出牌询问都重新触发（替换 report 元素） | 整局没有一次出牌询问（AI 打完 / 手上没有可用牌）→ `?debug=interaction` **什么都不输出**，也不会失败。另外 debug 模式会替人类一直自动出牌 |
| m6 | `src/web/main.ts:280` | `reportOverlap()` 只在开局前跑一次（此时无人在 `phase==='play'`，`.tile .frame` 全是 `display:none`，被 `debug.ts:56-58` 过滤） | 决策档里「方块溢出父盒」那类事故（`.frame` 比 tile 大 24px，`style.css:78-81`）**从未被这个自检覆盖**。修复：跑完 `rounds` 后再跑一次并汇总 |
| m7 | `src/web/debug.ts:18-41` vs `openspec/.../tasks.md` 4.5 | 选择器实际 **22 类**，任务书写「19 类选择器」 | 文档/实现数字不符（口径漂移） |
| m8 | `scripts/sync-assets.mjs:120-134` | `WHOLE_DIRS` **绕过 findExact**，只做 `existsSync + isDirectory`；目录名大小写拼错在 Windows 照样过 | 与 D1「列目录精确比」的承诺不一致。本机不暴露；到 Linux 脚本自身失败（好在输出名取自源目录实际文件名，页面不会 404）。修复：`findExact(dirname(dir), basename(dir))` 逐个核目录名 |
| m9 | `scripts/sync-assets.mjs:137-148` | `delay/indulgence.png`、`delay/lightning.png` 与 `table.ts:53-61` 的 `PHASE_FILE` 名字是**硬编码**的，脚本**没有对着 `cards.json`/`Phase` 断言** | 现在恰好命中（我逐条核过：cards.json 里 delay 牌只有 `indulgence`/`lightning`；`Phase` 七个值与其图标文件名逐一对上）。但将来改牌名 → 页面静默 404，脚本不报错——这正是 D1 想拦的那类错，只是换了个入口。修复：从 `cards.json` 里取 `judgeZone` 用到的牌名（或维护一张被断言的表） |
| m10 | `scripts/sync-assets.mjs:89-98,120-130` | 拷了**从没被引用**的素材：整个 `big-card/`（32 个）、`suit/`、`handcard/`、`skill/`、`platter/discard/*`、`system/chain.png`、`system/photo-back.png` | 不是 404，是 100MB+ 里的死重量（本项目「可随时重建」尚可接受）。我核过：`src/` + `index.html` 里没有任何 `big-card`/`suit`/`handcard`/`skill/`/`chain`/`photo-back` 引用 |
| m11 | `src/web/presenter.ts:10` | `LogPresenter` 在本 change 重写 `main.ts` 后**成为死代码**（全仓 `grep LogPresenter` 只有它自己），且它不认 `CardChosenAsked`/`CardUsed` | 违反 CLAUDE.md 清理规则（不留「将来可能用」的骨架）。修复：删掉，或明确留着并在日志里补两个新种类 |
| m12 | `src/web/main.ts:36-38` | `Number('abc')` → NaN：`?seed=abc` 得到 `seatCount=NaN`（`for (let seat=1; seat<NaN)` 不执行 → 只有人类一人）、`rounds=NaN`；`Room({seed:NaN})` 的随机源未验证 | 打错一个查询串就得到一个诡异的空局。修复：`Number.isFinite` 兜底 |
| m13 | `src/web/table.ts:247-260` | `syncHand` 只**追加**新节点，不按 `view.hand` 重排 | 摸牌后手牌顺序与引擎的 `hand` 顺序漂移（纯观感） |
| m14 | `design.md` D2 / `tasks.md` 2.1 | 方案写负载 `{from, card, to}`，实现是 `{player, card, targets}`（`card-use.ts:143-147`） | 文档与代码不符；`main.ts:49` 与 `notify.test.ts:74` 用的是实现的键。修复：改文档 |

---

## 逐条核验表

| # | 断言 | 结论 | 证据 |
|---|---|---|---|
| 1 | 素材脚本对账拦得住；拷贝清单不漏 | **部分成立** | 拦得住大小写：`findExact` 走 `readdirSync` + `Set.has` 精确比（`sync-assets.mjs:63-73`），`existsSync` 那条路确实被绕开了。但我把 `style.css`/`table.ts`/`index.html` 里**全部** `url()`/模板路径抠出来逐条核过（CSS 17 条：`platter/{bg,confirm/*4,cancel/*4,discard/*4}`、`frame/{playing,responding,sos}`、`system/card-back.png`；table.ts 9 类：`card`/`big-card`(未用)/`full`/`general`/`phase`/`role`/`kingdom`/`equip`/`delay`/`hp`）——**没有 404 漏项**；`kingdom` 的取值 `wei/shu/wu/qun`（`types.ts:80-86`）与 `Phase` 七值均与源目录文件名对得上。但脚本有两条**绕过**：`WHOLE_DIRS` 免检（m8）、`delay/` 与 `phase` 名硬编码且无断言（m9）；另有大量**多余**拷贝（m10） |
| 2 | `Notify.CardUsed` 发在结算之前且无条件 | **成立** | `src/engine/card-use.ts:138-147`：在 `trigger(Event.CardUsed)` 之后、四个目标事件（`:150`）与逐目标 `cardEffect`（`:179-186`）之前，**不在任何条件分支内**；`use.to` 会被原样拷进负载（空数组也发）。被无懈抵消：抵消发生在 `cardEffect` 内 → 必定先发（测试 `notify.test.ts:77-89`）。延时锦囊：`stillMine` 为空只是跳过搬牌（`:128-136`），通知照发（`notify.test.ts:91-101`）。唯一跳过它的是 `:129`/`:138` 抛异常，属异常路径，可接受 |
| 3 | HumanAgent 四处修改无新 bug | **部分成立** | ①`player`：七个 `enqueue` 负载全带（`human-agent.ts:37,48,52,61,65,69,77`）✓ ②`reason` 收下并透传（`:55-62`）✓ ③`main.ts:59` 传 30000 非零 ✓ ④先存 `resolve` 再通知（`:97,101`）✓ 且**同步 submit 场景我验过是对的**（`present`→`reportInteraction`→`confirm.click()` 真的走通了，"⑤已选清空=true" 是铁证）。副作用见 **M4**（同步抛错毒化）与 **m1**（兜底超时不清界面态） |
| 4 | 完备分发；**漏掉的是哪一类** | **不成立——漏的是 `card-chosen`** | 七个 kind（`request.ts:23-40`）逐类对 `main.ts`：`use-card` 视图✓点牌✓点人✓确定✓取消✓；`card` 视图✓点牌✓确定✓取消✓；`discard` 视图✓点牌✓确定✓取消✓（但**取消=交 0 张，见 M3**）；`skill-invoke` 确定✓取消✓；`player-chosen` 点人✓取消✓（确定禁用是有意的）；**`card-chosen` 视图✗（`main.ts:91-95` 只画 `human.hand`，`req.visible` 无处渲染）点牌✗（无节点）确定✗（`main.ts:147-148` 恒 false）取消△（交 null，`handCount=0` 时引擎抛错）**；`choice` 确定✗、只能靠取消交 `choices[0]`（**M2**）。**结论：漏掉的是 `card-chosen`**，实测证据见 C1（prompt=`从 电脑1 的区域里选一张牌`、`btnConfirm disabled`、0 selected、只能靠 30s 兜底前进） |
| 5 | 渲染是真增量，无全量重刷 | **成立** | `grep 'innerHTML'` 全仓无命中；残留的 `textContent=''` 六处：`table.ts:85`（`mount` 一次性）、`:233`（`handHeader`—只放一个「手牌 N」label）、`:268`（`infobar`—身份/体力/装备/判定的**纯展示**区，无选择态）、`:311`（`played`—出牌区纯展示）、`:358`/`:367`（`renderPips`/`renderEquips` 各自的纯展示容器）。**判定：`:233` 与 `:311` 是有意的**（这两个容器里不存在任何交互节点，重建不会冲掉选择）；而**所有承载选择态的节点（`.hand .c` 按 id 复用、`.tile` mount 时建一次、platter 按钮建一次、日志只 append）从不被重建** → D5 的目的达成。`:268` 的 infobar 全量重建属多余但无害（不丢状态） |
| 6 | 纯逻辑层正确性（边界） | **成立** | 候选为空：`pickCard` 只在 `onCardClick` 里被 `playableCards().some(...)` 守卫，`canConfirmPlay(undefined,…)`→false（`selection.ts:61`）✓；目标数为 0 的牌：`candidate.targets.length===0` 即可确定（`selection.ts:62`，测试 `web-logic.test.ts:127-132`）✓；弃牌 `count>候选数`：`canConfirmDiscard` 要求**严格相等**（`selection.ts:87-89`）→ 确定禁用，且 M1 里不可能发生（`gamerule.ts:68` 的 excess ≤ hand.length）✓；`toggleTarget` 传不在候选里的人：按**座位**比对并原样返回（`selection.ts:43`，测试 `:101-105`）✓；`narrowRequest` 形状对但字段类型错：`typeof`/`Array.isArray` 逐字段核，不符返回 `undefined`（`request.ts:56,62,68,83`，测试 `:69-75`）✓。另：`envelope.player` 用真值判断（`request.ts:46`），传 `player:0` 会被判 undefined——引擎永远传对象，当前无害 |
| 7 | 两个自检入口的判定标准与决策档一致 | **部分成立（偏弱）** | 重叠：判定「0 处」与决策档一致；`w>2&&h>2` 的 2px 容差是亚像素取整保护（决策档列举的真实事故是 58×29、70×69px 量级），不算弱；祖先/后代与**同座位 frame** 的豁免是刻意且写明的（`debug.ts:66-68`）。但**开局前就跑**（`main.ts:280`）→ `.frame` 全 hidden、从被验集合里消失（m6）；交互：决策档/ spec 的判定是「确定按钮可用且画布不出视口」，代码只对「画布适配」给出结论行，「确定可用」仅打印、且 0 候选时**空过**（m4），report 也只在有出牌询问时才出现（m5） |
| 8 | 回归：Notify 消费者、eslint、引擎边界 | **成立** | `askForCardChosen` 换种类后，全仓消费者只有 `LogPresenter`（未处理新种类）与 `HumanAgent`（已改）——而 `LogPresenter` 已是死代码（m11）；AI 走 `Agent` 接口不经 Notify，测试 `tricks/nullification` 全绿（646 全过）。`eslint.config.js` 新增的只有 `files:['scripts/**/*.mjs'] + globals.node`，**没有覆盖/关闭任何既有规则**（`no-undef` 只在 `**/*.ts` 关，脚本仍受 `js.configs.recommended` 管且补了 node 全局）。引擎边界：`no-restricted-globals`/`no-restricted-imports`/`Math.random` 三条规则原样，`pnpm lint` 全绿 → `src/engine/**` 仍零浏览器 API |
| 9 | `main.ts` 的局 | **部分成立** | `drawCards`：是公开的摸牌通道，只发 `DrawNCards`/`CardsDrawn`、**不碰 `turnLimit`**（`room.ts:603-626`），4 人×4 张对 108 张牌堆安全；用 `runRounds(8)` 而非 `start()` 与 D6 一致，`runRounds` 有界（`room.ts:863-871`）。`?rounds=8` 跑完后：打一行「—— 8 轮结束 ——」、`current=undefined` → 确定/取消禁用、prompt 清空（无终局提示，属 phase20）。问题：`catch` **只包住 `runRounds`**，`drawCards`/`render`/`reportOverlap` 抛错会变成未捕获 rejection（m3） |

---

## 总评

**需修复后交付。**

- 改动里**做对的部分是扎实的**：`CardUsed` 的发射点（D2）经三场景核对无漏；纯逻辑三层（request/selection/answer）边界齐全且有 19 条针对性单测；渲染层确实做到了「只更新变的那块」、选择态不被冲掉；`runRounds` 驱动与 canvas 等比缩放都与决策档一致；646 用例、lint、build 全绿，两个自检入口我独立复现通过。
- 但它**没通过自己定的最大风险防线**：design D7 说「分发完备、漏一类就死锁」——Notify→`UiRequest` 的分发确实穷尽了，**但 UI 侧的渲染/点击路径不穷尽**，`card-chosen` 整类没有落点（C1，已实测复现）。`choice` 同类（M2）。加上弃牌取消会导致整局抛错（M3）与「渲染不订阅通知」（M1），`?debug=interaction` 之所以能通过，只因 debug 模式下人类恰好每次都出得了牌、且**永远不会遇到 card-chosen 的那一步**（自检在出牌询问时就收工了）。
- 建议的修复优先级：C1 → M1/M2/M3 → M4（一行 try/catch）→ m1/m4/m5。C1/M2/M3 修完必须补一条能跑到 card-chosen 的自检或单测，否则同一类"渲染漏一类"以后还会再犯。

**（自查边界）**：我没跑 jsdom/真实鼠标交互，`card-chosen` 的结论来自「读取路径 + 无头浏览器停在 disabled 的 card-chosen 询问」两端夹逼，未在真实浏览器里手动点过 30 秒的兜底；`?debug` 之外的人工验收项（4.9 未勾）我无法替代。另：仓库无 commit，我无法核对改动前后 diff，只能按当前工作区判断。
