# Design

## Context

动机见 `proposal.md`，口径与证据见 `docs/decisions/20261228-武将池精简与马超技能.md`。三项改动互相独立但同属 owner 2026-12-28 晚实机反馈，合为一个 change：共用一份决策档、一次验收与一组浏览器证据。

## D1 默认随机种子在 Web 入口解析

- 新增 `src/web/seed.ts`（纯逻辑、不碰 DOM）：
  - `newSeed(random = cryptoUint32)`：`random()` 取一个数，`>>> 0` 归一到 uint32；`0` 映射成 `1`，保证新种子是 `1..0xffffffff` 的正整数。
  - `cryptoUint32()`：`globalThis.crypto.getRandomValues(new Uint32Array(1))`——主导来源是浏览器 Web Crypto，不用 `Math.random`、不以时间为主。只有在 `crypto.getRandomValues` 不可用**或调用抛错**（try/catch，审查修复）时才退到 `timeFallbackUint32()`＝`Date.now() ^ Math.floor(performance.now() * 1000)` 的极端回退（注释写明低熵，模块加载不因异常崩页）。
  - `resolveSeed(search, random = cryptoUint32)`：`new URLSearchParams(search).get('seed')`；原始值非空且 `Number(raw)` 有限 → 返回该数值（`?seed=0` 返回 `0`，负数/小数也原样交给 `Rng`，其内部 `>>> 0`，确定性）；缺省、空串、非数值 → `newSeed(random)`。注入 `random` 只给单测。
- `src/web/main.ts`：`const seed = resolveSeed(window.location.search)`（`params` 仍给 `players`/`seat`/`debug` 用）。此外审查修复把终局揭晓副标题改为 `revealGeneralSub(player)`，用角色实际 `player.maxHp`（主公 +1）而非数据表 `general.maxHp`；铁骑交互不涉及此处。`new Room({seed, presenter})` 之后的洗牌、随机主公/先手、选将候选、AI 随机决策全由该 `room.rng` 派生。页面没有其它重开/新开入口（grep `src/web`、`index.html` 只有模块加载一处建 Room）；刷新无 `seed` 的 URL 即新种子。
- 日志与导出：`GameStart.seed = room.seed` → 日志第一行 `—— 开局 · 种子 N · 1v1 ——`；`copyLog`/`exportLog` 用同一 `history` 与 `seed`，导出文件名 `sanguosha-log-seed-<seed>.txt`。不给界面新加组件。
- 不改 `src/engine/rng.ts`；引擎拿到的始终是确定数值，非确定性只发生在浏览器入口选种子那一步。

## D2 将池精简为 51 将

- `src/data/generals.json` 删除 9 条（按实际 `objectName`）：`yuejin` 乐进、`ganfuren` 甘夫人、`dingfeng` 丁奉、`mateng` 马腾、`kongrong` 孔融、`jiling` 纪灵、`tianfeng` 田丰、`panfeng` 潘凤、`zoushi` 邹氏。
- 保留 51 = 经典标准 25 + 风火林山 26（风：`xiahouyuan` `caoren` `huangzhong` `weiyan` `xiaoqiao` `zhoutai` `zhangjiao`；火：`dianwei` `xunyu` `pangtong` `wolong` `taishici` `yuanshao` `yanliangwenchou` `pangde`；林：`xuhuang` `caopi` `menghuo` `zhurong` `sunjian` `lusu` `jiaxu`；山：`zhanghe` `liushan` `erzhang` `caiwenji`）。分布魏 14、蜀 14、吴 14、群 9；体力分布 3 体力 22、4 体力 29；女性 8。
- `selectGenerals` 一行不改：仍 `room.rng.shuffle(GENERAL_TABLE.map(...))` 全池洗牌，1v1 双方各 5、5–8 人主公 5 其他 4、AI `rng.pick` 随机选；不设白名单、不按势力/技能缩池。
- 测试：`tests/general.test.ts` 的逐条 EXPECTED 快照删 9 行、断言 51 与 14/14/14/9、体力 22/29、女性 8；新增「被删 9 人不在池里」「只有马超有 skills」「60 个种子全池候选覆盖 51 将」。`tests/standard-data.test.ts` 拆出 `CLASSIC_25`、`FENGHUOLINSHAN_26`、`REMOVED_9` 三份名单，断言 25 + 26 恰好组成 51、9 人不存在、张角保留、于吉等不补、体力分布与技能绑定。`tests/lord-skills.test.ts` 的 `skills.json` 条目数 4 → 6（四主公技 + 两马超技能）。

## D3 一般武将技能的绑定与授予

- `GeneralEntry` 增可选 `skills?: readonly string[]`（不写空数组、不写未实现技能）。`generals.json` 只有 `machao` 设 `"skills": ["mashu", "tieqi"]`。
- 新增 `src/engine/general-skills.ts`（与 `lord-skills.ts` 同构）：工厂表 `FACTORIES = { mashu, tieqi }`，`createGeneralSkill(key, owner)` 按持有者闭包造实例，未知 key 抛错（不静默给空技能）；`grantGeneralSkills(player, keys)` 逐个授予、已有同名跳过。`index.ts` 导出这两个函数。`landGeneral` 在 `grantLordSkill(player, entry.lordSkill)` 之后调用 `grantGeneralSkills(player, entry.skills)`——一般技能不看身份；主公技仍只由 `lordSkill` + 主公身份决定，两条路径互不混用。
- 实例按持有者闭包捕获 `owner`：`Room.trigger` 会把所有玩家技能都过一遍，`triggerable` 必须自己判「这一下是不是我的持有者」。

## D4 马术（mashu）

- `defineSkill({ name:'mashu', events: [], frequency: Compulsory, triggerable: () => [], distanceCorrect: (from) => from === owner ? -1 : 0 })`。
- 照参照 `Mashu::getCorrect`：只看来源是不是持有者；`hasShownSkill` 在身份局无暗将，不引入。
- `Room.correctDistance(from,to)` 已累加全部玩家技能与房间规则；`Player.distanceTo` 已做 `Math.min(right, aliveCount-right) + correctDistance + distanceFix` 再钳 `max(1)`。因此：马超→他人 -1；他人→马超 0（不减免）；下限 1；与进攻马（再 -1）/目标防御马（+1）叠加；武器攻击范围走 `attackRange` 另一钩子不受影响。锁定技不问不日志（开局摘要可见）。
- 人类与 AI 马超都是同一玩家技能实例，自动生效；测试分别用脚本 Agent 与真 `AiAgent` 验证。

## D5 铁骑（tieqi）

- **触发**：`events: [Event.TargetChosen]`，`frequency: Frequent`（与参照一致；本项目 `Room.trigger` 对非 Compulsory 都走 cost/effect，不区分 Frequent/NotFrequent 次数）。`triggerable(ev, use, room, target)`：`target === owner && use.from === owner`（只有持有者自己使用）、`isSlashKey(use.card.objectName)`（覆盖标准【杀】与丈八蛇矛等合法转化的虚拟【杀】，因为虚拟牌 `objectName` 仍是 `slash`）、`use.to.length > 0` 才返回 `[owner]`。不设 `cost`——cost 只能对整批目标问一次，而铁骑要逐目标独立决定。
- **逐目标询问与判定**（effect）：对 `[...use.to]` 逐个目标：`await room.askForSkillInvoke(owner, 'tieqi', { target, card: use.card })`；拒绝 → 继续下一个目标；同意 → `Notify.SkillUsed` 发动行 → `room.judge({ who: owner, pattern: '.|red', good: true, reason: 'tieqi' })` → `judgeGood` → 若命中把该目标加入 `use.extras.noJink` → `Notify.SkillUsed {hit}` 结果行。判定牌由 `judge` 从牌堆顶取（`room.rng` 决定洗牌与牌堆顺序），红色为 ♥/♦（`expPatternOf('.|red')`）；判定牌按引擎既有收尾进弃牌堆。effect 返回 false（不打断）。
- **引擎层封【闪】**：`UseExtras` 增 `noJink?: Player[]`（只属于这一次用牌的共享袋子，由 `cardEffect` 透传给每个目标）。`cards/basic.ts` 的 `slash.onEffect` 在目标存活守卫之后：
  - `blockedByTieqi = effect.extras?.noJink?.includes(effect.to) === true`；
  - 命中：不调用 `room.respondCard(...)`，改发 `Notify.SkillUsed {player: effect.from, skill:'tieqi', detail:{target, card, skipped:true}}`，`jink` 保持 `null` → 照常 `SlashHit`/`damage`。
  - 未命中/未发动：原路径完全不变。
  - 因为绕开的是整个 `respondCard`，真实手牌【闪】、`EightDiagram` 的 `CardAsked` 虚拟【闪】、丈八蛇矛响应、`hujia` 同势力代出、AI 的 `askForCard` 全部没有机会出牌。`extras.noJink` 只属于这一张【杀】的这次用牌：同一次用牌的其它未命中目标照常求闪；其它【杀】、其它牌、其它角色各有自己的上下文，不需要清理点。
- **多目标**（方天画戟）：`use.to` 逐个独立问、判、封；只封红判命中的目标。测试用 3 人方天画戟验证「红命中 + 黑未命中」与「对 b 放弃、对 c 发动红命中」两种。
- **AI**：`AiAgent.askForSkillInvoke` 增 `skill === 'tieqi'` 分支：询问 `data.target` 与 `relation(player,target)`；`ally` → false（不为封友方的【闪】而发动），`enemy`（1v1 唯一对手）与 `unknown` → true。其余技能规则不动；AI 作为被【杀】目标时由引擎 `noJink` 直接不问，红判时即使手里有【闪】也打不出，黑判照常出。

## D6 人类主动发动入口（复用现有 askForSkillInvoke 链路）

- 引擎 `room.askForSkillInvoke` 走 `this.ask(player, Notify.SkillInvokeAsked, {player, skill, data}, agent.askForSkillInvoke)`；人类由 `HumanAgent.onRequest` 收到 `SkillInvokeAsked` → `main.ts present()` 设 `current` → `bannerFor()` 调 `askText`。`canConfirm` 对 `skill-invoke` 返回 true、`cancelEnabled` 为真；点「确定」`submitCurrent(true)` → `humanAgent.submit(true)`，点「取消」提交 false。整条链路 phase23 已用于八卦阵/贯石斧等，铁骑交互未新增对 main 呈现逻辑与 table/human-agent 的改动；main.ts 本轮只改两处：默认种子解析（D1）与终局揭晓副标题改用玩家实际 maxHp（审查修复，不属铁骑链路）。
- `src/web/request.ts` 的 `askText` 增 `tieqi` 分支：人类被问时 `tone:'act'`、`countdownMs: HUMAN_TIMEOUT_MS`，文案 `【铁骑】：是否对 电脑1 发动判定？（确定发动 / 取消不发动；判定为红色则其不能使用【闪】响应此【杀】）`；缺 `data.target` 时仍有可读兜底；别人（AI 马超）被问时 `waiting` 显示 `等待 电脑1 决定是否发动【铁骑】（目标：…）`。`narrowRequest` 已把 `SkillInvokeAsked` 收窄为 `skill-invoke`，无需改协议。
- 时序保证横幅出现在「选完【杀】目标后、目标求【闪】前」：`useCard` 在 `TargetChosen` 触发之后才进入逐目标 `cardEffect`。

## D7 严格日志（`src/web/log.ts` / `names.ts`）

- `skills.json` 增 `mashu`（马术）、`tieqi`（铁骑）后，`skillLabel` 直接翻中文；`GameStart` 摘要对马超输出「已实装技能：马术、铁骑」，其余武将仍「无已实装武将技能（白板）」（四主公技仍只在主公身份授予）。
- `describeJudge` 增 `reason === 'tieqi'`：`judge.good` 为真（`.|red` 匹配）→ `红色，铁骑命中`；否则 `黑色，铁骑未命中`。`JudgeFinished` 行成为 `判定 · 马超 · 铁骑 · 判定牌 【杀】♥J → 红色，铁骑命中`；中央浮层复用同一 `describeJudge`。
- `skillUsed` 增 `tieqi` 分支，按 `detail` 分四态：
  - `{target, card}`（无 hit/skipped）：`马超 发动【铁骑】（目标：电脑1）`；
  - `hit:true`：`马超 的【铁骑】命中：电脑1 不能使用【闪】响应此【杀】♠7`；
  - `hit:false`：`马超 的【铁骑】未命中：电脑1 仍可正常使用【闪】响应此【杀】♠7`；
  - `skipped:true`：`电脑1 因【铁骑】不能使用【闪】响应 马超 的【杀】♠7，跳过求闪`。
- **未发动无技能行**：`skillDeclined` 对 `tieqi` 返回空数组——引擎照常发 `SkillDeclined` 供其它订阅者，但日志不写「发动/判定/结果/跳过」任何铁骑行；拒绝后目标照常被问【闪】。其它技能（八卦阵等）的放弃行不变。
- 全部只用公开事实（目标名、使用者、判定牌与花色点数、结果），不读 `req.candidates`/手牌；虚拟【杀】用既有 `cardLabel` 只写牌名。复制/导出仍走同一 `history`，无新增内容缺口。

## D8 测试与固定种子

- 新增：
  - `tests/default-seed.test.ts`：显式 seed（含 0）确定且不碰随机源；缺省/空/非数值每次调用随机源；`0→1` 归一、范围；真实 Web Crypto 64 次正整数几乎不重复；crypto 不可用时时间回退不抛错。
  - `tests/machao-skills.test.ts`（真实引擎、牌堆顶固定判定牌，无生产后门）：马术方向/下限/坐骑/武器/AI 与脚本 Agent；铁骑 ♥/♦ 红判封真实手牌【闪】、八卦阵虚拟【闪】不触发判定、♠/♣ 黑判正常出【闪】且八卦阵仍可判红、放弃不判定不耗牌堆顶正常出【闪】、AI 马超对敌发动红黑两结算、AI 对明确友方不发动、他人杀马超不触发、非马超杀不受影响、马超【决斗】被无懈不受影响、丈八蛇矛虚拟【杀】触发、方天画戟多目标只封红判目标与逐目标独立决定。
  - `tests/machao-ui.test.ts`：中文名映射、开局摘要（真实 `landGeneral`）、`describeJudge` 四花色、`JudgeFinished` 判定行、`SkillUsed` 四态、`SkillDeclined` 对铁骑不成行、`askText` 人类/等待两态、真实引擎通知 → 日志顺序（发动/红判/命中/跳过/伤害；黑判/未命中/响应；不发动无任何铁骑行）。
- 更新：`tests/general.test.ts`、`tests/standard-data.test.ts`、`tests/lord-skills.test.ts`（见 D2/D3）。
- 既有固定种子集成/冒烟测试（`tests/one-vs-one.test.ts` 200 种子收敛、`tests/ai-1v1.test.ts`、`tests/session.test.ts`、`tests/play-log.test.ts` seed0 等）全量复跑通过；它们断言的是「同种子两局一致」「收敛」「顺序/脱敏」等不变量，没有钉死具体武将、胜方或逐条轨迹，因此本轮无需修改期望，也未弱化任何断言。新增测试同样使用固定种子建 Room 与固定牌堆顶，验证可复现。
- 保留的固定种子入口：`?seed=<n>`（浏览器/排查/回放）与引擎 `new Room({seed})`（测试/自对弈）原样保留；只有「没给 seed」的 Web 默认入口改为随机。

## D9 文档与规范同步

- 主 spec：`openspec/specs/rules/general-selection/spec.md` 的「武将元数据」「选将流程」「选将落地」三个 Requirement 改写（51 将 + `skills` + 授予一般技能）。
- phase23 active delta 同步：`openspec/changes/phase23-add-1v1-acceptance-and-play-log/specs/rules/general-selection/spec.md` 的「选将流程」改 51 将；`.../specs/app/one-vs-one/spec.md` 的「1v1 选将双方各 5 候选」改全池 51 且说明已实装技能包括马超马术铁骑、其余如实标白板；`.../proposal.md` Non-Goals 的「56 个白板将」改为不写具体数字的「其余未实装武将技能（M2）」。防止 phase23 归档时用旧文本整块替换。
- 历史决策档只追加：`20261228-标准版数据口径与纠错.md`、`20261228-修订后M0的1v1人机验收口径.md`、`20261012-军争篇与风火林山的纳入时机.md` 文末追加口径更正/现状；新决策档 `20261228-武将池精简与马超技能.md`；`docs/bug-log.md` 追加 B-14～B-16；`CLAUDE.md` 与 `docs/里程碑清单.md` 更新现状与 M2 待重排。
