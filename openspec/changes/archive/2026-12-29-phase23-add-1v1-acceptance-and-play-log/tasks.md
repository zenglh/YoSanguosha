# Tasks

> 每组自带测试；技术决定见 `design.md`（D1–D7）。

## 1. 规范先行

- [x] 1.1 决策档 `docs/decisions/20261228-修订后M0的1v1人机验收口径.md`
- [x] 1.2 本 change 的 proposal / design / tasks / specs 增量
- [x] 1.3 同步 `CLAUDE.md` 里程碑表与 `docs/bug-log.md` 追加

## 2. 入口与规则（A）

- [x] 2.1 `identity.ts`：`rolesFor(2)` / 2 人档；错误文案更新
- [x] 2.2 `session.ts` + `room.ts`：2 人随机主公（`room.rng`）、`startOrder()` 主公起跑、`assertLordGoesFirst` 改判；`GameStart` 负载带 `seed` 与先手
- [x] 2.3 `general.ts`：1v1 双方 5 候选；5–8 人 5/4 不变
- [x] 2.4 `main.ts`：`seatCount` 允许 2（默认 2）；2 人局不随机座位、人类 0 号位；5–8 人原逻辑

## 3. 1v1 AI 与主公技（B）

- [x] 3.1 `ai-agent.ts`：1v1 唯一对手为敌方；不桃救敌、不无懈己牌；对敌加权
- [x] 3.2 `lord-skills.ts` + `agent.ts` + `ai-agent.ts`：护驾/激将/黄天带受益者上下文，AI 对敌拒绝；主公技可见日志
- [x] 3.3 `card-use.ts`：多轮贪心候选（借刀第二目标含使用者自己）；AI 不出 `targets<2` 或自伤的借刀；丈八保持人类专属

## 4. 终局时序（D）

- [x] 4.1 `identity.ts` + `room.ts`：`declareGameOver` + `runTurn` 收尾 `flushGameOver`
- [x] 4.2 1v1 终局后不发击杀奖励、不再摸牌；5–8 人既有行为保留

## 5. 严格出牌日志（C）

- [x] 5.1 `presenter.ts` 新通知与既有通知字段；删除死枚举 `Log`
- [x] 5.2 引擎发射点：`damage.ts`、`dying.ts`、`room.ts`、`phase.ts`、`card-use.ts`、`card-moves.ts`、`cards/{basic,tricks,equips}.ts`、`equipment-skills.ts`、`lord-skills.ts`
- [x] 5.3 `src/web/names.ts` + `src/web/log.ts` 纯函数格式化与脱敏
- [x] 5.4 `main.ts` 接入结构化日志、复制/导出 txt；`table.ts` 日志样式与中文 tooltip
- [x] 5.5 `request.ts` / `answer.ts` / `table.ts` 界面键名修成中文（技能名、二选一、明牌选项、表达式、tooltip）

## 6. 验证

- [x] 6.1 新增自动化：2 人开局、随机先手分布与复现、起手 4、首回合摸 2、1v1 5/5 与 5–8 人 5/4、2 人 200 种子收敛、AI 不资敌、终局顺序与不再摸牌、日志格式与脱敏
- [x] 6.2 `pnpm lint && pnpm test` 全过（既有 705 + 新增）；`pnpm build` 通过
- [x] 6.3 真实浏览器实测 `?players=2`：5 候选可选、人类先手/AI 先手两种开局、起手与摸 2 日志、若干回合交互、日志中文可读、复制与导出 txt；证据存 `tmp/`

## 验证记录（2026-12-28）

- `pnpm lint` 干净；`pnpm test` 35 个测试文件 / **798** 用例全过（既有 705 + 新增 93）；`pnpm build` 通过。
- 新增用例：`tests/one-vs-one.test.ts`（12）、`tests/ai-1v1.test.ts`（12）、`tests/play-log.test.ts`（49）、`tests/web-labels.test.ts`（14）、`tests/log-emissions.test.ts`（6）。
- 真实浏览器（Playwright headless Chromium，`tmp/browser-evidence/run_browser_test.py`）：`?players=2&seed=0` AI 先手与 `?players=2&seed=5` 人类先手两种开局；选将面板 5 个中文候选可点选；各完成 4 个回合且人类成功出牌；日志中文带花色点数、AI 摸牌只报张数；复制到剪贴板、导出 txt 下载均包含完整日志；无 console error。截图与文本证据在 `tmp/browser-evidence/`。
- 口径取舍与遗留见 `docs/decisions/20261228-修订后M0的1v1人机验收口径.md` 与本 change 的 proposal；AI 对丈八蛇矛仍不发动（留给人类验证）。

## 复验修订记录（2026-12-28 晚）

- 独立复验列表逐条修复：阻断 1（`CardResponded.against: Card`）、重要 2（方天画戟假日志）、重要 3（人类借刀第二目标可点 + `minTargets` 校验）、重要 4（5–8 开局暗身份脱敏）、一般 6（雌雄空手短路）、一般 7（`forcedBy`/`providedVia` 与追刀/代出日志）、一般 8（多目标无懈写目标）、一般 9（黄天文案）；建议项：濒死文案改「还差 N 点体力」、`DamagePrevented.skill` 写寒冰剑、无懈去重行、自救/被问无懈/五谷选牌/雌雄措辞、`Room.runRounds` 用 `startOrder`、测试更名与真实形状。原始审计建议中 retrial/洗回/loseHp 通知（M1 不可达）与八卦阵成功双行合并未做，理由见交付汇报。
- 终态闸门：`pnpm lint` 干净；`pnpm test` **36 个测试文件 / 821 用例全过**；`pnpm build` 通过；`openspec validate --strict` 通过。
- 浏览器（最终代码，Playwright headless Chromium，`http://127.0.0.1:5188`）：
  - UI 矩阵 `tmp/ui-feedback/after/`：7 档分辨率（1280×720、1366×768、1440×900、1920×1080、2560×1440、2880×1462、3840×2160）× seed0/5 共 14 局：每局 0 重叠、0 越界、0 文字裁切；日志滚动条固定 10px 槽位、自动到最新、标题固定；复制/导出断言通过；素材审计（`after/assets-aggregate.json`）全部 contain/fill 无裁切无拉伸。
  - 完整对局 `tmp/ui-feedback/full/after-full-2880-seed0-*`（433 行，人类反贼胜，181s）与 `after-full-2880-seed5-*`（496 行，AI 反贼胜，194s）：均真实到 `.chooser.open.reveal`；`.chooser.reveal` 的 `pointer-events:none`；终局后真实点击 `#btnCopyLog`/`#btnExportLog`，剪贴板与导出 txt 规范化后与 DOM 日志**逐行完全一致**；console error 0。seed5 中人类主动使用【借刀杀人】♣Q 选中 targets `['1','self(0)']`，日志三行齐全（使用→未出杀→交出武器【方天画戟】♦Q）。
  - 黄天人类被问 `tmp/ui-feedback/huangtian-evidence/`（seed88，人类选群势力孔融、AI 主公张角）：横幅实录「电脑1（张角）的【黄天】：是否由你发动，将一张【闪】或【闪电】交给电脑1？（确定交出 / 取消拒绝）」→「请选择要交给电脑1的【闪】或【闪电】（确定交出 / 取消拒绝）」→日志「你 发动【黄天】，将手牌【闪】♦4 交给了 电脑1（张角）」；截图 `ask-huangtian.png`、`choose-card-to-give.png`、`after-giving.png`。

## r3 复验修订记录（2026-12-28 深夜）

- 阻断项（r2 新发现重要事实错误）：延时锦囊无懈归属改为引擎记录最初使用者（`Room.delayedTrickUsers`、`placeInJudgeZone` 写 `use.from`、`CardEffectStruct.originalUser` 透传、`askForNullification` 取 `originalUser ?? from`），不改实际结算语义；`CardDef.minTargets` 下沉到 `useCard`（onUse 前）与 `Room.askForUseCard`；终局揭示层只压暗牌桌，日志栏 z-index 抬高保持原亮度。
- 新增测试：`tests/delayed-trick-origin.test.ts`（4 例：乐不思蜀 B 无懈；闪电传 B 后 C 无懈；闪电传 B 后 B 本人无懈；200 种子 AI 自动对局被无懈闪电/乐不思蜀归属 0 错，测试先写先红后绿）；`tests/review-p23-fixes.test.ts` 新增「脚本化 Agent 单目标借刀：Room.askForUseCard 与 useCard 都拒绝」并保留合法双目标通过；`tests/tricks.test.ts` 原「单目标什么都不做」改为断言引擎拒绝且牌留手。
- 闸门：`pnpm lint` 干净；`pnpm test` **37 个文件 / 826 用例全过**；`pnpm build` 通过；`openspec validate --strict` 通过。
- 浏览器证据（新目录 `tmp/ui-feedback/r3/`，不覆盖前轮）：`r3/full/r3-full-2880-seed0-*`（433 行，人类反贼胜，180.5s）与 `r3-full-2880-seed5-*`（501 行，人类主公胜，195.6s）真实打到 reveal；seed0 日志 L116 `电脑1 对 你 使用了【乐不思蜀】♠6` → L122 `你 使用【无懈可击】♠J，抵消了 电脑1 使用的【乐不思蜀】♠6 对 你 的效果`，横幅 `电脑1 对 你 使用了【乐不思蜀】♠6：是否使用【无懈可击】？`；seed5 L420 `你 使用了【闪电】♠A` → L445 `你 使用【无懈可击】♠J，抵消了 你 使用的【闪电】♠A 对 电脑1 的效果`，横幅 `你 对 电脑1 使用了【闪电】♠A：是否使用【无懈可击】？`；两局 reveal 后复制/导出与 DOM 逐行相等、console 0 错；seed0 reveal 后真实鼠标点击底层 self-gcard/hand-card/opponent-tile/confirm-button 均命中底层元素且日志 433→433、手牌/目标/reveal 状态无变化（`passthrough_all_unchanged=true`），截图 `r3-full-2880-seed0-99-final.png` 可见日志栏保持正常亮度；可重复断言脚本 `tmp/ui-feedback/r3/verify_r3.py` 输出 PASS。

## r4 复验修订记录（2026-12-28 更晚）

- 修复 r3 复验新发现的遗留重要缺陷「AI 无懈可击对【闪电】方向相反」：`src/ai/ai-agent.ts` 的 `HARMFUL` 补入 `lightning`；`askForCard` 无懈分支先算 `harmful/who`，把自己的牌守卫改为 `context.from === player && !(who === 'ally' && harmful)`，允许自己的牌在害自己/友方时被取消（自己放的闪电落回自己/盟友头上可自救/救友；自己放的闪电打到敌人时仍不取消、不资敌）。
- 新增 `tests/ai-lightning.test.ts`（6 例真实 Room.runTurn 受控）：1v1 AI 自放闪电自救；敌方人类自放闪电 AI 不替对方挡且闪电命中；闪电传到持无懈 AI 判定区自救（途中不替敌方原使用者挡）；AI 原闪电传到敌方后拿到无懈仍不取消自己的牌；5–8 忠臣 AI 保护主公；5–8 反贼 AI 不给主公挡。统计探针 `tmp/ai-lightning-fix/stats.probe.ts` → `tmp/ai-lightning-fix/stats.json`：2p 400 局 400 finished，闪电无懈 98 全为 selfProtect、enemyProtectsOther=0；5p 40 局 19 次（self1/allyProtectsLord2/enemy0/unknown16）；8p 30 局 29 次（self3/allyProtectsLord2/enemy0/unknown24）；`bad=[]`。未知关系保护沿用既有 5–8 AI 非主公身份未知的中立模型。
- 顺带完成 r3 可选建议：`card-use.ts` 的 `useCard` 对非空初始目标集合校验重复座位与 `targetsFeasible` 上限；`tests/review-p23-fixes.test.ts` 增借刀 `[k,k]`、`[k,v,extra]` 被拒绝用例；空集合保持先 `onUse` 后校验（`tests/basic-cards.test.ts` 顺序用例不变）。
- 闸门：`pnpm lint` 干净；`pnpm test` **38 个测试文件 / 833 用例全过**；`pnpm build` 通过；`openspec validate --strict` 通过。本轮未改 HTML/UI/CSS，未重跑浏览器（r3 浏览器证据对应引擎规则未变，仅 AI 决策表与 useCard 输入校验变更）。
