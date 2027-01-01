# 缺陷记录

**用途**：人工试玩与自检中发现的缺陷，一条一段：**现象 → 根因 → 改法 → 状态**。
按发现顺序编号（`B-<序号>`），**只追加、不删**；改法后来被推翻的，在原条下补一行说明，不要抹掉历史。

**它不是规范**：某条缺陷的处置若要改变行为口径，写到 `docs/decisions/` 里，这里只留索引。

| 编号 | 日期 | 一句话 | 状态 |
|---|---|---|---|
| B-1 | 2026-10-18 | 回合之间没有任何停顿与结束标志，AI 动作糊成一片，看不出谁打谁 | 已修 |
| B-2 | 2026-10-18 | 右侧日志里的牌印的是拼音键（`slash`），不是中文牌名 | 已修 |
| B-3 | 2026-10-18 | 装备武器后仍只能对一名角色用【杀】——界面只有一个座位可点 | 已修 |
| B-4 | 2026-10-18 | 「过河拆桥没有距离限制」——**不是缺陷**，官方本来就无距离限制 | 已确认 |

---

## B-1 回合节奏与出牌指向

**现象**：一台电脑的回合结束没有任何标志；四台电脑连着出牌，看不出先后；动作太快；
没有任何动画，不知道这张牌打的是谁。

**根因**：
1. `web/main.ts` 的 presenter 只记了 `TurnStart`，没有记 `TurnEnd`；
2. AI 的思考延时是 `AiAgent({ delayMs: 240 })`，一局里几个动作几乎同帧完成；
3. `Notify.CardUsed` 的负载里**本来就有目标名单**，但日志只写了「谁用了什么」；
4. 牌桌没有任何「刚被这张牌选中」的高亮。

**改法**：
- `TurnEnd` 记一行「— 某人的回合结束 —」，并在通知回调里停 300ms（引擎 `await` 这个回调
  就是「等动画播完」的时机，见 CLAUDE.md 硬约束 4）；
- AI 延时 240 → 650ms；
- 用牌日志改成「某人 对 A、B 使用了【杀】」，并补 `CardResponded` / `CardsDiscarded` 两类；
- 新增 `SeatView.aimed`：收到用牌通知时把目标座位高亮 700ms 再撤（`style.css` 的 `.tile.aimed`）。

**仍然欠**：真正的转场动画、音效、结算飘字归 M3。

## B-2 日志里的牌名是拼音键

**现象**：右侧日志显示 `电脑1 使用了 slash`。

**根因**：`main.ts` 直接打印 `card.objectName`。引擎按约定「中文文本不进代码」，
所以牌名只能从 `src/data/cards.json` 查（`CARD_TABLE` 已带 `name`）。

**改法**：`main.ts` 建一张 `objectName → name` 的查表（数据来自引擎导出的 `CARD_TABLE`），
日志一律走 `cardName(card)`；查不到才退回键名（新牌型没进表时能看出来）。

## B-3 装备武器后仍只能打一名角色

**现象**：装上攻击范围 5 的武器，仍无法把【杀】指向隔一个座位的角色。

**根因**：不是距离算错。`usableCardsOf` 给每张牌的 `targets` 是**贪心**集合——
单目标牌只收第一个合法目标（`card-use.ts` 的 `legalTargetsOf` 明确这么写，因为 AI 会把
整组目标原样交回）。界面却**直接用这份集合**决定哪些座位可点，于是永远只有一个座位亮。
受影响的不止【杀】：过河拆桥、顺手牵羊等所有单目标牌同理。

**改法**：引擎新增 `canSelectTarget(room, self, card, selected, candidate)`——同一套
`targetFilter` 判据的**逐座**入口；`web/main.ts` 的 `legalTargetsFor` 按**当前已选**逐座现算，
已选中的也留在可点集里（再点一次是取消）。用例在 `tests/card-use.test.ts`
（「逐座目标判据（界面用）」）。

**顺带**：座位加了悬停提示「距离 N · 你的攻击范围 M」，以后「打不到」能一眼核对。

## B-4 过河拆桥的距离

**现象**：报告称「过河拆桥没有距离限制」是错的。

**结论：不是缺陷。** 官方规则：过河拆桥**没有距离限制**；有距离限制的是**顺手牵羊**（距离 1）。
引擎与牌表描述一致（`cards.json` 的 `desc` 写着「距离为 1」）。逐座判据已由 B-3 的用例钉住
（顺手牵羊到不了距离 2，过河拆桥可以）。

**如果你实际看到的是「顺手牵羊能牵到距离 2 的人」**，那是另一个缺陷，请补一条新的
B-编号并写清局面（几人局、谁装了什么马）。

## B-5 2 人局开不了 / Web `?players=2` 静默变 5 人局

**现象**：`startSession` 对 2 人抛「身份局不支持 2 人（只支持 5、6、7、8 人）」；浏览器 `?players=2` 被钳成 5 人（1 人类 + 4 AI）。

**根因**：`ROLE_TABLE` 只有 5–8 四档；`main.ts` 的 `seatCount` 用 `Math.max(5, …)` 钳下限。

**改法**：`ROLE_TABLE` 增 2 人档 `[主公, 反贼]`；2 人局在 `startSession` 用 `room.rng` 随机抽主公（主公先手），`Room.start()` 从主公起跑；Web 合法人数集合 `{2,5,6,7,8}`、默认 2。**状态**：已修（phase23）。

## B-6 1v1 主公 AI 资敌、借刀空放

**现象**：200 局 2 人自对弈里，主公 AI 桃救濒死反贼；主公对反贼用【借刀杀人】后自己出【无懈可击】抵消自己的牌；护驾/激将/黄天向同势力敌方 AI 要牌必得（敌方把【闪】/【杀】交出去）；AI 用【借刀杀人】恒为空放（候选缺第二目标）；终局后主公击杀反贼仍摸 3 张，且 `GameOver` 早于 `Died`/`TurnEnd`。

**根因**：`relation()` 只认「目标是主公」的公开关系，主公看反贼为 unknown；无懈询问未排除自己的牌；主公技要牌请求无受益者上下文；`legalTargetsOf` 单轮贪心漏掉借刀第二目标；`GameOver` 在胜负判定处立即通知，击杀奖惩未看 `finished`。

**改法**：2 人且角色齐全时唯一对手即敌方；无懈拒绝 `context.from === player`；要牌上下文带受益者与技能，AI 对敌拒绝、人类横幅写清；候选多轮贪心，AI 对 `targets<2` 或自伤的借刀评负分；`Notify.GameOver` 延后到 `TurnEnd` 之后，1v1 终局不再发击杀奖励。丈八蛇矛 AI 仍不发动（留言人类验证，不作为缺陷）。**状态**：已修（phase23）。

## B-7 出牌日志不足以逐张核对卡牌效果

**现象**：日志只有 10 类通知；无花色点数、伤害来源/属性、判定原因与结论、摸牌、回复、濒死、技能、牌的去向、阶段跳过；弃牌只报张数且记在被弃者名下；终局「结束」排在阵亡/回合结束之前。

**根因**：`main.ts` 只接了部分通知且字段不全；引擎多处事实没有通知载体（回复、濒死、技能、获得牌等）。

**改法**：扩展 `Notify` 与既有负载字段，在对应发射点补发；新增纯函数 `src/web/log.ts`（+ `names.ts`）产出结构化 `LogEntry[]` 并按玩家可见口径脱敏；界面日志区支持复制/导出 txt；界面残留键名改中文映射。**状态**：已修（phase23）。

## B-7 补记（2026-12-28 复验后修订；只追加）

复验指出 B-7 此前写「已修」过早：真实引擎 `CardResponded.against` 是 `Card`，首版 formatter 按 `{from,card}` 读，所有真实响应行的被响应牌名/花色点数缺失；方天画戟 `SkillUsed` 未判【杀】/最后手牌，把五谷丰登/桃园结义误记为方天生效；`GameStart` 在 5–8 人局把全部暗身份写进日志；雌雄双股剑空手仍发二选一；青龙追刀无 reason、代出虚拟牌丢内层技能来源；多目标被无懈未写目标；黄天横幅把人类的发动决定写成电脑已发动。以上已逐项修复并补真实引擎/浏览器用例（`tests/review-p23-fixes.test.ts`、`tests/play-log.test.ts`、`tests/web-labels.test.ts`、`tests/log-emissions.test.ts`、完整对局浏览器证据 `tmp/ui-feedback/full/`、`tmp/ui-feedback/huangtian-evidence/`），B-7 现闭环。

## B-8 1v1 高分辨率界面过大/黑边、判定浮层压牌、日志自动滚动失效

**现象**：2880×1462 下整页等比放大 1.862 倍、左右各 248px 黑边、顶排状态框/目标角标贴顶被裁；判定框与牌堆/出牌区相交 14 对；上一张响应牌与本次出牌并排残留；手牌选中上浮压「手牌 N」；日志最新行在视口外、复制/导出随内容滚走。复现证据 `tmp/ui-feedback/before/`、诊断 `tmp/ui-feedback/diagnosis.md`。

**根因**：固定 1280×785 画布 + JS `transform:scale`；中心区纵向堆叠且判定框绝对定位覆盖；`main.ts` 的 `feed` 取最近两条事件、回合切换不清；`.hand` 选中上浮超出盒顶；滚动容器是 `aside.log` 而 `scrollTop` 写在非滚动的 `#logBox`。

**改法**：全视口响应式布局（`--ui` + 字号 clamp + 日志列 `clamp(320px,25vw,760px)`）；中心区两列网格、判定与出牌互斥占同一动作区；`feed` 改为「当前主牌 + 最新响应」并在 `TurnStart` 清空；手牌盒预留上浮空间并增看板高度；`#logBox` 成为唯一滚动区、标题栏固定、自定义滚动条。**状态**：已修，`tmp/ui-feedback/after/` 七档桌面分辨率 × seed0/5 实测 0 重叠/越界/文字裁切。

## B-9 选将/看板武将/手牌牌面显示不全，装备条图标拉伸

**现象**：owner 补充截图里选将候选只显示上半截、底部技能文字被裁；手牌底部被看板边界平切；看板武将牌只显示上半身；装备条/身份角标被 `fill` 压扁或轻微拉伸。

**根因**：素材本身完整（`general/*.jpg` 200×290、`card/*.png` 93×130、`big-card/*.png` 200×281、`full/*.png` 250×292、`equip/*.png` 145×22，`sync-assets.mjs` 只原样复制）；展示层把 200×290 的武将牌塞进 131×108 用 `object-fit:cover`，纵向裁掉约 43%；手牌在看板 120 高内与标题合计超界被 `.hand` 的 overflow 裁切；看板武将 `cover`、立绘 `cover` 与装备图标 `fill` 各自裁切/变形。

**改法**：选将 `img` 改 `width:100%;height:auto;object-fit:contain`（框宽 150×`--ui`，按 200:290 全牌显示）；看板武将框改 94:136 基准 `contain`；手牌看板高度 152、顶部预留上浮区、完整显示；立绘与装备条/角标改 `contain`（装备条 `height:auto;aspect-ratio:145/22`、看板装备槽 86×13）；托盘底图/按钮改 `contain`；手牌数角标 `left:0` 不再被立绘盒裁掉。**状态**：已修，`tmp/ui-feedback/after/assets-aggregate.json` 实测 14 局素材审计：选将/手牌/出牌/看板/立绘/装备条 `contain` 且裁切 0、可见度 1、无拉伸。

## B-10 延时锦囊被无懈时归属错（r2 复验新发现）

**现象**：2026-12-28 r2 复验发现，无懈可击抵消【乐不思蜀】/【闪电】时，新文案把使用者写成当前判定区持有者。真实浏览器 seed0：电脑1 对你用【乐不思蜀】♠6，随后你使用【无懈可击】♠J 却被记成「抵消了 你 使用的【乐不思蜀】♠6 对 你 的效果」，横幅也问「你 使用了【乐不思蜀】♠6：是否使用【无懈可击】？」；seed5 你放的【闪电】♠A 传到电脑1 判定区后被无懈，写成「电脑1 使用的【闪电】♠A」；200 局 AI 日志 98 条闪电无懈中 30 条归属错。

**根因**：判定阶段重放延时锦囊 `gamerule.resolveJudgeZone` 用 `cardEffect({ from: player, to: player, card: trick })`，`player` 是当前判定区持有者而非最初使用者；`askForNullification` 把 `defeated.from` 原样放入询问 context 与 `Nullified.against.from`，新文案按它写「X 使用的」。引擎从未保存延时锦囊最初使用者。

**改法**：`Room` 增仅展示归属的 `delayedTrickUsers` 映射，`placeInJudgeZone` 记录 `use.from`（闪电传递不改，重新放入时覆盖）；`CardEffectStruct.originalUser` 由 `gamerule` 在判定重放时透传；`askForNullification` 的 context.from 与 `Nullified.against.from` 取 `originalUser ?? from`，target 仍为当前持有者；实际结算语义不变。同步 `log.ts`/`request.ts` 的展示（无需硬编码文案绕过）。顺带把 `CardDef.minTargets` 下沉到 `useCard`（onUse 前）与 `Room.askForUseCard`，脚本化 Agent 单目标【借刀杀人】被引擎拒绝；终局揭示层仅压暗牌桌，日志栏抬到暗幕之上保持亮度可读。**状态**：已修；回归 `tests/delayed-trick-origin.test.ts`（4 例，含 200 种子 AI 归属 0 错）、`tests/review-p23-fixes.test.ts` 脚本单目标借刀拒绝、浏览器完整对局证据 `tmp/ui-feedback/r3/full/`（seed0 行116/122 与 banner、seed5 行420/445 与 banner、reveal 后复制/导出逐行相等）。

## B-11 AI 无懈可击对【闪电】方向相反（r3 复验新发现的遗留重要缺陷）

**现象**：AI 花自己的【无懈可击】替敌方取消【闪电】（让闪电传到无懈者自己头上），却拒绝为自己、盟友或主公取消闪电。r3 真实 2 人 400 局闪电被无懈 102 次全部是敌方替对方挡（87/400 局受影响）；5 人 40 局 18 次、8 人 30 局 30 次含敌方保主公；受控反贼自放闪电时主公 AI 出无懈救反贼，闪电传到持无懈 AI 判定区时 AI 弃掉无懈不救自己（4→1）。

**根因**：`src/ai/ai-agent.ts` 的 `HARMFUL` 表（`slash/duel/savage_assault/archery_attack/indulgence`）漏了 `lightning`，`harmsTarget` 对闪电返回 false，无懈方向逻辑把闪电当成「对目标无害/有益」的牌：友方遇到「无害」不出、敌方遇到「有害」不出，敌方被闪电威胁便落到 `return candidates[0]` 打出。另 `context.from === player` 的早退守卫使最初使用者即使在自己闪电落回自己判定区时也无法自救。

**改法**：`HARMFUL` 加入 `'lightning'`；`askForCard` 无懈分支先算 `harmful`/`who`，把自己牌守卫改为 `context.from === player && !(who === 'ally' && harmful)`（只允许自己的牌在害自己/友方时被取消，例如自己放的闪电落回自己/盟友头上），其余 `ally && !harmful` / `enemy && harmful` 判据不变。新增 `tests/ai-lightning.test.ts`（6 例真实引擎受控：1v1 自放闪电自救、敌方人类自放闪电 AI 不替挡、闪电传到 AI 判定区自救、AI 原闪电传敌后拿到无懈仍不资敌、5–8 忠臣护主/反贼不救）；统计 `tmp/ai-lightning-fix/stats.json`：2 人 400 局闪电无懈 98 次全为自救、敌方替对方挡 0；5 人 40 局 19 次、8 人 30 局 29 次已知敌方保护 0（未知关系保护沿用既有中立模型）。顺带 `card-use.ts` 的 `useCard` 对非空初始目标集合补重复座位与 `targetsFeasible` 上限校验（借刀 `[k,k]`、`[k,v,extra]` 被拒绝，空集合仍先跑 `onUse`）。**状态**：已修；回归 `tests/ai-lightning.test.ts`、`tests/review-p23-fixes.test.ts`、`tests/ai-agent.test.ts`。

## B-12 武将体力上限错：关羽、吕布多 1 点（标准版数据审计）

**现象**：`src/data/generals.json` 中关羽 `guanyu`、吕布 `lvbu` 的 `maxHp` 都是 5。官方身份局经典标准版两人均为 4 体力；修正前非主公实际落地为体力 5/5（应为 4/4），主公为 6/6（应为 5/5），直接多承 1 点伤害，改变弃牌压力与胜负。

**根因**：60 将名单取自参照仓库的国战标准版数据，两人 5 体力与国战 2.5 阴阳鱼折算成身份局 5 血的口径吻合，推断为沿用该口径；`landGeneral` 直接采用 `entry.maxHp`，没有也不该有额外换算。其余 58 将的体力、势力、性别与官方核对一致。

**改法**：`generals.json` 只把 `guanyu`、`lvbu` 的 `maxHp` 由 5 改为 4，其余 58 条不动。更新 `tests/general.test.ts` 的旧体力快照与分布断言（现为 3 体力 26 人、4 体力 34 人、无 5 体力），新增 `tests/standard-data.test.ts` 钉住经典标准 25 将逐人属性，以及两人非主公落地 4/4、无主公技，主公身份只吃通用 +1（4→5）且仍无主公技。**状态**：已修（2026-12-28）；口径见 `docs/decisions/20261228-标准版数据口径与纠错.md`。

## B-13 标准版牌面/主公技文案错漏，60 将被误称官方标准版

**现象**：牌面文案中，【桃】出牌阶段写成可对「包括你在内的一名已受伤的角色」使用，【无中生有】写成可指定任意角色摸牌；【闪电】漏写延时置入判定区与未命中移交给下一位角色，【乐不思蜀】漏写延时机制；【闪】只写抵消【杀】、与【万箭齐发】要闪不自洽；【杀】漏「其他」；诸葛连弩漏「锁定技」；六匹坐骑 `desc` 为空串；【五谷丰登】是缺谓语的病句；【借刀杀人】残留 `An`/`Bn` 与模板说明。技能文案里【护驾】【激将】都漏了「需要使用」分支。文档、注释把 60 将称作「标准四国 60 将」「60 个标准武将」，读起来像官方身份局标准版。

**根因**：部分 `desc` 直接沿用参照仓库抽取文本（与【桃】【无中生有】等同形），那是生成文本不是官方规则；坐骑被有意留空；技能文案只照着当时已实现的响应支写。60 将实为《三国杀·国战》标准版名单（魏蜀吴群各 15：身份局经典标准 25 + 神话再临风火林山 26 + 国战标准版新增 9），文档把参照仓库的国战名单误当成了官方身份标准版。

**改法**：以官方经典标准与 biligame/中文维基核对结论改写或补正 `cards.json` 17 个牌型共 79 条 `desc`（桃、无中生有、闪电、乐不思蜀、闪、杀、诸葛连弩、方天画戟、六匹坐骑、五谷丰登、借刀杀人、无懈可击），同一 `objectName` 全副本同步；`skills.json` 的【护驾】【激将】补全官方经典「需要使用或打出」全量文案（引擎仍只实现响应支，未改技能逻辑；救援、黄天不动）；文档与注释统一改称国战标准版 60 将并记入新决策档，历史决策只追加更正不改旧结论。引擎对桃、无中生有、闪电、杀等判据本就正确，不反向迁就旧文案。新增 `tests/standard-data.test.ts`，更新 `tests/deck.test.ts` 的坐骑空串旧断言。**状态**：已修（2026-12-28）。

**复核补记（2026-12-28 晚）**：独立抽查指出【无懈可击】旧文漏官方明文且引擎已实现的「抵消另一张【无懈可击】的效果」（反无懈链），【方天画戟】漏「锁定技」标签；已补正。同时按复核建议把【闪电】判定时机改写为持有者口径、【借刀杀人】补明被杀目标可以是使用者自己、【五谷丰登】补写未被获得的亮出牌在结算结束时置入弃牌堆。最终修订 17 个牌型 79 条，数据回归新增对应用例。

## B-14 默认种子固定为 1，每次开局候选与先手相同（owner 实机反馈「没有真随机，每次都是马超和庞德」）

**现象**：不带 `seed` 参数打开/刷新 1v1，人机双方候选、随机先后手与整局轨迹每次相同；owner 反馈「每次都是马超和庞德」。带 `?seed=0` 的排查链接同样固定复现。

**根因**：`src/web/main.ts` 原先 `const seed = Number(params.get('seed') ?? 1)`——缺省把种子写死为 1。引擎 `room.rng` 同种子复现是正确的，错在入口把「没指定种子」当成固定值。

**改法**：新增 `src/web/seed.ts` 的 `resolveSeed(search, random?)`/`newSeed`：缺省、空串、非数值时用 Web Crypto `crypto.getRandomValues(new Uint32Array(1))` 取新 uint32 并归一到 `1..0xffffffff` 正整数（`0→1`；只有在 crypto 不可用的极端回退才用时间/计时器异或；不用 `Math.random`）；显式有限数值 `?seed=<n>`（含 `?seed=0`）原样采用、不碰随机源，完全确定可复现。`main.ts` 改用 `resolveSeed(window.location.search)`；日志首行、复制、导出 txt 与导出文件名继续带该种子；`src/engine/rng.ts` 与 `room.rng` 不改，所有牌局随机仍由种子经 `room.rng` 派生。新增 `tests/default-seed.test.ts`（6 例）。浏览器证据 `tmp/phase24/evidence/random-pool-summary.json`：无 seed 连续 reload 10 次得到 10 个互不相同的正整数种子、10 种不同候选集合、先手人类 6 次/电脑 4 次、候选全来自 51 将；`?players=2&seed=0` 两次全新打开候选/先手/开局日志逐条一致；console 0 错。**状态**：已修（2026-12-28 晚，待人工验收）；口径见 `docs/decisions/20261228-武将池精简与马超技能.md` 第一节。

## B-15 马超是白板：铁骑无主动发动入口、马术未实装（owner 实机反馈）

**现象**：人类选马超对目标使用【杀】后没有任何可点的技能发动按钮；AI 马超也不判定；开局摘要把马超标为「无已实装武将技能（白板）」；马超到其他人的距离没有 -1。

**根因**：`generals.json` 只有 `lordSkill` 字段、没有一般武将技能绑定，`skills.json` 只有 4 个主公技；引擎无 `mashu`/`tieqi` 实现，`landGeneral` 只授主公技；`cards/basic.ts` 的【杀】结算无条件 `respondCard` 向目标求【闪】，没有任何引擎层封【闪】机制；AI 与界面自然无从询问。

**改法**：数据层 `GeneralEntry` 增可选 `skills`，马超绑定 `["mashu","tieqi"]`（不伪造其他武将技能），`skills.json` 追加官方经典文本，「铁骑」key 为 `tieqi`。引擎新增 `src/engine/general-skills.ts`（闭包工厂 + `grantGeneralSkills`，未知 key 抛错），`landGeneral` 授予；`mashu` 走 `distanceCorrect` 仅 `from===马超` 返回 -1（下限 1、与坐骑叠加、武器范围不受影响）；`tieqi` 挂 `TargetChosen`，仅马超自己使用的【杀】（含丈八蛇矛虚拟杀）且有目标时逐目标 `askForSkillInvoke` → `room.judge({who:马超, pattern:'.|red', good:true, reason:'tieqi'})`，红判 ♥/♦ 把该目标写入 `use.extras.noJink`，`cards/basic.ts` 在引擎层跳过整个求【闪】`respondCard`（真实手牌【闪】、八卦阵虚拟【闪】、护驾代出、AI 一律出不了），黑判/放弃原路径不变；多目标【杀】逐目标独立只封红判命中者。AI `askForSkillInvoke('tieqi',{target})` 对明确友方不发动、对敌方（1v1 唯一对手）与未知发动。人类复用 `askForSkillInvoke` → `SkillInvokeAsked` → 现有横幅/确定/取消/倒计时，`request.ts` 增清晰铁骑文案。日志 `describeJudge`/`skillUsed` 增铁骑判定与发动/命中/未命中/跳过求闪行；`skillDeclined` 对铁骑不成行（未发动无技能行）；开局摘要经 `skillLabel` 显示「马术、铁骑」。新增 `tests/machao-skills.test.ts`（23 例真实引擎受控：马术方向/下限/坐骑/武器/人机；铁骑 ♥♦ 红判封手牌闪与八卦阵、♠♣ 黑判正常闪、八卦阵黑判仍可判红、放弃、AI 对敌红黑/对友不发动、他人杀马超不触发、非马超杀与决斗无懈不受影响、丈八虚杀、方天多目标只封红判与逐目标独立决定）与 `tests/machao-ui.test.ts`（12 例中文名/摘要/文案/横幅/真实引擎日志序列）。浏览器真实点击证据 `tmp/phase24/evidence/`：seed148 红判 ♥J 命中→浮层→命中/跳过求闪/伤害 4→3（DOM/剪贴板/导出 17 行一致，`exportCheck` 全 true）；seed13 黑判 ♣K→电脑1 打出【闪】♥2 抵消；seed13 点取消拒绝→无判定无铁骑行、正常出【闪】；另 seed26/34/74/131 也红判命中；console 0 错。**状态**：已修（2026-12-28 晚，待人工验收）；其余 46 将仍白板（详见决策档第四节）。

## B-16 将池混入 9 名非标准、非风火林山的国战新增将（owner 实机反馈）

**现象**：`generals.json` 将池 60 将含 9 名国战标准版新增（乐进、甘夫人、丁奉、马腾、孔融、纪灵、田丰、潘凤、邹氏），不属于身份局经典标准 25 将也不属于神话再临风火林山 26 人；它们会出现在候选里。

**根因**：将池沿用参照仓库《三国杀·国战》标准版名单 60 将（四国各 15），未按 owner 想要的标准 + 风火林山范围筛除国战新增 9 人。

**改法**：`src/data/generals.json` 按实际 `objectName` 删 `yuejin`、`ganfuren`、`dingfeng`、`mateng`、`kongrong`、`jiling`、`tianfeng`、`panfeng`、`zoushi` 九条；保留 51 = 经典标准 25 + 风火林山 26（张角风包保留；于吉、董卓、邓艾、姜维、孙策、左慈本就不补），分布魏 14/蜀 14/吴 14/群 9，体力 3×22、4×29，女性 8。`selectGenerals` 仍全池 51 经 `room.rng` 随机，不设主公白名单、不缩池；`skills.json` 四主公技条目未动。更新 `tests/general.test.ts`（EXPECTED 51、四国分布、被删 9 人不存在、体力/女性、技能绑定、全池 60 种子覆盖 51、人比将多 51/20=2）、`tests/standard-data.test.ts`（CLASSIC_25 + FENGHUOLINSHAN_26 = 51、REMOVED_9、张角保留、经典 25 属性、skills.json 6 条）与 `tests/lord-skills.test.ts`（skills.json 条目数）。文档/注释/主 spec/phase23 active delta 同步 51 口径；历史决策只追加更正。浏览器证据 10 次无 seed 加载候选全部来自 51 将、被删 9 人 0 出现（`tmp/phase24/evidence/random-pool-summary.json`）。**状态**：已修（2026-12-28 晚，待人工验收）；口径见 `docs/decisions/20261228-武将池精简与马超技能.md` 第二节。

**复核补记（2026-12-28 审查后修复，B-14～B-16 适用）**：`tests/default-seed.test.ts` 增 1 例到 7 例（`crypto.getRandomValues` 存在但抛错时 `src/web/seed.ts` 走既有时间回退不抛错、显式 seed 仍确定）；`tests/machao-ui.test.ts` 增 1 例到 13 例（终局揭晓副标题改用角色实际 `player.maxHp`，主公马超显示 5 体力而非数据表 4，`src/web/names.ts` 的 `revealGeneralSub` + `main.ts` 调用；不属于引擎规则改动）。B-14 中 `checks.seed0Identical` 的实际比较范围是候选列表、人类首选项与开局摘要（头行/种子、先手、两名角色行），措辞以「开局摘要逐条一致」为准，不是操作后的全部日志；`openingLogs` 字段在部分旧 summary 为空是捕获时机问题，权威日志是 `finalLogs`；`clipboard.txt` 已按浏览器原始回读字节（CRLF）保存。全量测试最终为 **42 文件 907 用例**（初版新增三文件 41 + `general.test.ts` +3 + `standard-data.test.ts` +4 = 净增 48 到 905，审查修复 +2 到 907）；`scripts/sync-assets.mjs` 注释改为按 `generals.json` 当前 51 将动态；`src/engine/event.ts` 仅注释更新（51 将池口径）。审查剩余建议（更多引擎回归用例、显式 seed 归一化等）未在本轮实施，见审查报告与交付汇报。

## B-17 张飞【咆哮】未实装：也被按普通将限每回合一次（owner 实机反馈首批补技能）

**现象**：owner 反馈「余下46将白板？不是说要都补齐所有技能吗？刚看到张飞的技能也不生效，只能出一次杀，张飞的技能是回合内可以出多张杀的才对」。人类或 AI 选张飞出牌阶段用掉第一张【杀】后，第二张在候选/UI 中被禁用；开局摘要把张飞标为「无已实装武将技能（白板）」；`skills.json` 无 `paoxiao`。

**根因**：phase24 只实装了马超（`mashu`/`tieqi`）与四主公技，其余 46 将仍白板是事实。张飞在 `generals.json` 没有 `skills` 绑定；`src/engine/general-skills.ts` 的工厂只有 mashu/tieqi，参照 `Paoxiao`（`standard-shu-generals.cpp:133-147`，`TargetModSkill::getResidueNum` 对拥有 paoxiao 的来源返回 1000）未接入；`Room.correctSlashLimit` 的唯一 `slashLimitExtra` 来源是诸葛连弩（99），故 `Player.canSlash`/`Slash.isAvailable` 对张飞也按默认 1 次拒绝第二张。另 `card-use.ts` 写历史只判 `phase === Play` 与连弩豁免，未区分 `CardUseReason.ResponseUse`（被迫的【杀】在出牌阶段内会被计入）。

**改法**：`skills.json` 追加 `paoxiao`（咆哮，描述最终按 biligame 经典口径带锁定技前缀「锁定技，你使用【杀】无次数限制。」；参照 worktree Lua 无前缀，见决策档来源说明）；`generals.json` 张飞加 `"skills":["paoxiao"]`。`general-skills.ts` 新增 `PAOXIAO_SLASH_LIMIT_EXTRA=1000`、`paoxiao(owner)` 锁定静默闭包（`slashLimitExtra: self===owner ? 1000 : 0`）并注册 `FACTORIES`，复用连弩同一 `slashLimitExtra` 通道（`Room.correctSlashLimit` 累加：普通将 0、连弩 99、张飞 1000、张飞+连弩 1099，并存无冲突；1 张普通杀上限计算改为 1+修正，张飞 1001 足够无限）；`createGeneralSkill`/`grantGeneralSkills`/`landGeneral` 通用加载未改（不看身份、未知 key 抛错、不重复授予、只给本人）。`card-use.ts` 仅 `reason` 非 `ResponseUse`/`Response` 才写历史与连弩豁免日志（`Player.addHistory` 仍仅 `Phase.Play`），响应/打出/被迫的【杀】不占出牌阶段次数。AI、UI、日志无业务代码改动：`playPhase` 每轮重算 `usableCardsOf` 使 AI 张飞自然连出、人类第二张仍可选；`skillLabel` 经 `skills.json` 自动显示张飞「已实装技能：咆哮」。新增 `tests/paoxiao.test.ts`（16 例真实引擎：任意身份/2/5/8 授予、他人不获得、阵亡不误授、同阶段 4 张杀全结算且计数递增仍可杀、脚本 `playPhase` 3 张后停、吕布/诸葛亮只一张、连弩 99 与张飞+连弩 1099、跨回合 `playPhases` 普通各 1/张飞各 2、`respondCard` 与丈八蛇矛响应不计次、`ResponseUse` 被迫杀不计次、回合外不计、真 `AiAgent` 张飞三连杀/被闪继续/普通 AI 只一张）与 `tests/paoxiao-ui.test.ts`（3 例：中文映射、真实摘要张飞+马超保持+白板、两刀真实日志）；更新 `tests/{general,standard-data,lord-skills,machao-skills,machao-ui}.test.ts`（原把张飞当白板对照的两处改吕布，不弱化）。实现前红灯 12 失败/6 通过，实现后全量 **44 文件 926 用例全过**（基线 42 文件 907 + 19），`pnpm lint`/`pnpm build` 通过。真实浏览器独立 5188 种子 33：`tmp/paoxiao/evidence/zhangfei-seed33/` 选张飞→真实点【杀】♦6 命中 4→3→余 3 张【杀】仍可选→真实点【杀】♠8 命中 3→2（两张都进日志并结算；DOM/剪贴板/导出 txt 17 行一致）；`evidence/normal-zhugeliang-seed33/` 同种子同手牌选白板诸葛亮→第一张后其余 3 张【杀】全不可选、真实点击无效、确定禁用、仅 1 次使用/1 次伤害。AI 张飞浏览器自然对局未单独录制，由真实 `AiAgent` 受控引擎测试覆盖。**状态**：已修（2026-12-29，待人工验收）；范围仅首批张飞，其余 45 将及四主公将非主公技能仍白板，后续批次继续；口径见 `docs/decisions/20261229-张飞咆哮与通用技能扩展.md`。

## B-18 phase29（批次3）复验退回修复：神速②绕乐/享乐晚于武器防具/英魂弃牌漏装备/多选上限

**现象**：被乐不思蜀标记跳过出牌阶段时神速②仍弃装备出虚拟杀且 pendingSkip 残留；享乐挂在 SlashProceeding 晚于雌雄双股剑/仁王盾，改变摸牌/弃基本牌/掉血（A 貂蝉雌雄打空手刘禅、B 黑杀仁王盾刘禅）；英魂弃牌只给手牌、d1tx 少算装备区张数；5 人突袭多选达 max2 后其余候选仍高亮；英魂选项显示字面 X、超时默认 dxt1；再起牌尽日志多报请求 X。

**根因/改法**：`shensu` PhaseChanging 对 `owner.skippedPhases.has(change.to)`（及 effect）早退，不动 `phase.ts`/克己；`xiangle` 迁回 `Event.CardEffected` priority10（无效时 return true 截断），`DoubleSword` 由 TargetChosen 迁到 CardEffected priority1（晚于享乐、先于防具），`tieqi` 由 TargetChosen 迁到 SlashProceeding 且 `!nullified` 才询问；`yinghun` 弃牌候选改 `target.discardableCards()`、张数按候选总数钳制；人类超时 `HumanAgent.askForChoice` 对英魂默认 d1tx；`choiceLabel/askText/chooserOptions/ChoiceMade/日志` 代入 `data.x` 动态数值；`zaiqi` detail 增 `revealed`，日志按实亮出数；`main.ts` 多选座位可选性抽为 `selection.multiChoiceSelectable`（达 max 后未选候选置灰、已选可取消）；神速 AI 用 `data.equipCount`、横幅区分①②；skill 确认横幅补神速等待态。测试见 `tests/m2-batch3-review-fixes.test.ts`（14 例）与更新的 `m2-batch3-{skills,ui}` 旧期望（仁王盾先于享乐为旧错期望，已按 Chibi 事实更新）。真实浏览器 5 人突袭上限复验与证据记入本轮汇报/`tmp/m2-batch3-fix/`（如未完成如实列出）。**状态**：引擎/界面修复与单测已完成（2026-12-29）；规范同名冲突与旧 ADDED 重名清理见汇报。

## B-19 批次5：出牌阶段无非牌主动技能通道（8 条主动技无处可点）

**现象**：playPhase 只循环 askForUseCard 出牌；孙权制衡/黄盖苦肉/周瑜反间/孙尚香结姻/张昭＆张纮直谏/华佗青囊/典韦强袭/刘备仁德均未实装且数据未绑定；loseHp 无可视通知/日志。

**改法**：新增 `TriggerSkill.active`（canInvoke/invoke）与 `Room.askForPlayAction/activeSkillsOf/invokeActiveSkill/askForCards`；Agent 增可选 `askForPlayAction`/`askForCards`（旧 Agent 回退只出牌）；HumanAgent/AiAgent/Web 技能按钮（手牌标题行 `.skills`/`.skillbtn`）与 `select-cards` 多选确定取消；`Notify.HpLost/SelectCardsAsked`；`Player.addHistory(name,count)` 供仁德累计；8 条主动技见 `src/engine/active-skills.ts`；skills.json 60 条、generals 42 将绑定；日志中文化、反间公开亮牌、给牌公开、摸牌隐私；AI `scoreActiveSkill` 正收益且不资敌。测试 `tests/m2-batch5-{skills,active-a,active-b,channel,ui}.test.ts` 共 42 例。**状态**：已实现并通过全量单测/lint/build（2026-12-29）；旧经典取舍（制衡无上限、仁德阈值2、青囊任一存活角色但 Chibi C++ 实限已受伤、反间物理花色等）见 `docs/decisions/20261229-M2技能批次5-出牌阶段主动技.md`；真实浏览器 5188 主动技能证据见汇报（如未完成如实列出）。

## B-20 文档/OpenSpec 口径漂移：批3同名 ADDED 归档冲突、旧计数、D7 旧口径与过期草案表述

**现象（文档/规范缺陷，非运行时 bug）**：`phase29` skills delta 以 ADDED 声明主 spec 已有同名的「批3阶段摸牌、南蛮与完杀」，`openspec validate --changes --strict` 提示归档会拒绝；`phase28` MODIFIED 正文与主 spec 不一致；`phase24–27` 旧 ADDED 详细条目名与主合并 requirement 不同、归档会重复追加且含过期示例；主 `skills/general` 只到批3而 Purpose 已到批5，主 `skills/lord` 只列五主公技名而血裔详细规则留在 `skills/general`；主 `rules/general-selection` 与七份 active rules delta 停在 37 将/14 不设；`CLAUDE.md` 目录/条数/M1d/M2 索引与 `docs/里程碑清单.md` 停在 phase25 或旧批次数；D7 在批次1/2a 决策档、phase27 design 与旧偏离档追加段仍写「仅存活才发 Damage / 狂骨 Damaged」；批次4决策档带未定稿问号，批次5青囊未写清与 Chibi C++ 的差异。

**根因**：各批增量维护文档时只更新顶部或本批文件，主 spec 与 active delta 双轨文本漂移，旧合并名与旧 delta 名未统一。

**改法（2026-12-29 文档收口，仅文档/规范）**：主 `skills/general` 更新到批5实际落盘事实并补批4/批5/批次1复验修复 requirement，批五青囊写明文案与 C++ 差异待审；`skills/lord` 增血裔条并明确一般/主公技归类；所有 active `skills/general`、`rules/general-selection`、批5 `ui/table-feedback` delta 统一为 `MODIFIED` 且正文与主 spec 逐字一致（归档替换无损、无重复 ADDED）；主 `rules/general-selection` 与 phase24–30 七份 rules delta 统一为 60 条/42 将绑定/9 不设/5 主公（曹操/刘备/孙权/张角/袁绍，群张角与袁绍）、候选池 51 全池随机/1v1 各 5；D7 统一为 `Event.Damage`（有来源）目标阵亡也发、`Damaged` 仅存活/被救回、狂骨 `DamageDone` 扣血前记距离+来源侧 `Damage` 按点数回复（旧偏离档只追加更正）；`CLAUDE.md`、`docs/里程碑清单.md` 同步并新增 `docs/decisions/20261229-M2技能补齐总览.md` 稳定记录路线与状态。

**状态**：文档/规范侧已修并验证（详见本轮汇报的 strict 与 spec-sync 输出）；批3/4代码修复与浏览器证据、批5审查是其它 worker 的工作，本条目不代表那些批次功能已通过。

## B-21 对局结束后没有重新开始入口；Web 入口只建一局、无法在页内重开（owner 2026-12-29 实机反馈）

**现象**：1v1 打完显示终局揭晓（胜负/全员身份）后画面停住，没有任何重新开始入口；只能手动刷新（且 `?seed=` 固定时刷新还是同一局）。

**根因**：属缺失功能，非回归。`main.ts` 顶层脚本直接 `const room/players/humanAgent/table/history` 只初始化一次、`startSession` 只调用一次；`table.showReveal` 只建只读揭晓行；`Table.mount` 把日志栏与牌桌同建在一个 `main` 里、stage 监听/`InfoTooltip` 每次 mount 会重复追加；`HumanAgent` 无丢弃旧询问的入口，也没有对局代号去拦旧局 presenter/剪贴板/超时回调。

**改法**：`src/web/seed.ts` 增 `explicitSeed`/`successorSeed`/`nextGameSeed`：显式 `?seed=N` 首局仍原样 N，重开按 `((prev>>>0)+1)>>>0` 后继（42→43→44，4294967295→0→1）；默认页面首局与每次重开都用 Web Crypto 新随机（不沿用上局）。`src/web/session-gate.ts` 新增 `SessionGate`；`main.ts` `makePresenter(gen)`/`flashButton/copyLog/exportLog`/`startSession.then/catch`/`humanAgent.onRequest/onSettled` 全部核对当前代号，`beginGame()` 重建 Room/Player/HumanAgent/AiAgent 并清零 history/pendingLog/outcome/aimed/feed/subtitle/arrows/turnSeat/effect/lastAsked/checked/current/play/weaponMode/discard/chosenPlayers/gx 与 gxPanel；`restartGame()` 仅 `outcome !== undefined` 受理，同步清 outcome 使同一按钮连续点击只生效一次。`HumanAgent.dispose()` 清计时器、断回调、丢旧 resolve。`table.ts` `mount` 重入安全（清 tiles/infoModels/onPick/knownSeqs/playedSeq/bannerKey、移除 revealing、stage 委托监听只挂一次、`#uiTooltip` 每局只重建一个），揭晓层新增真实 `<button id="btnRestart">`（「重新开始」，仅 reveal 显示、`:focus-visible`、原生 Enter/Space）。`style.css` 增按钮与焦点样式。单测 `tests/phase41-ui-restart-tooltip.test.ts` 17 例（种子后继/溢出/默认重取随机/SessionGate 25 连开/HumanAgent.dispose 取消旧计时器与回调/旧 Promise 不再 settle）。真实浏览器证据 `tmp/ui-restart-tooltip/evidence/restart/`：显式 seed42 真实对局至终局（电脑1胜，236 行日志）→ 键盘聚焦 Enter 重开 → 候选=fresh seed43、日志 0、旧手牌/装备背景/技能/观星/浮层/tooltip 全清；三连同元素点击仍只 +1 → seed44；键盘 Space 重开 → seed45；四局后关键监听各 1 个、`#uiTooltip/.chooser/#btnRestart/#gxPanel` 各 1 个；默认随机无 seed 连打三局种子 2366237978→1945073758→1850395341（互不相同正整数），候选集合三局互异、先手 电脑1/你/电脑1 有变化。**状态**：已实现并过本 worker 测试/真实浏览器自测（2026-12-29），待独立审查与 owner 人工验收，未声称已过审。

## B-22 选将时只有卡面看不出武将技能说明（owner 2026-12-29 实机反馈）

**现象**：选将界面 5 张候选卡只有卡图/名称/势力体力，悬停无任何技能说明；多技能/主公技武将无法在选将时判断。

**根因**：缺失功能。`info.ts` 只有局内 `generalTooltip(player)`，且主公技仅 `player.isLord` 时显示；选将 `choice` 选项由 `buildChooser` 渲染成无 `data-info` 的 `div`，`InfoTooltip` 无候选模型也无键盘路径。

**改法**：`info.ts` 新增 `generalCandidateTooltip(objectName)`，直接遍历 `generals.json` 的 `skills` 并追加 `lordSkill`（标题 `${技能名}（主公技）`），名称/完整描述逐字取 `skills.json`（51 将/79 次一般引用 + 7 主公技全展示，不截断）。`main.ts` 给选将选项注入模型；`table.ts` 普通选择项改真实 `<button type="button" class="opt">` 带 `aria-label`，整张卡挂 `data-info`+`data-anchor=card`，`focusin/focusout/Esc` 复用同浮层；`tooltip.ts` `InfoTooltip` 改成挂 `#stage` 内 `position:absolute`，新增 `placeNearPointer`/`placeAnchored` 纯函数（右/左/上方居中翻边夹取），同模型移动不重建。`tests/phase41-ui-restart-tooltip.test.ts` 覆盖 51 将全部技能原文、7 主公技标注（含若愚「主公技，觉醒技」）、多技能/最长描述、定位几何多视口边界。真实浏览器 `tmp/ui-restart-tooltip/evidence/hover/`：seed14 五候选整卡图片/名称/边框/边缘悬停内容与权威数据逐项一致且矩形在卡内移动不变、卡片布局无位移、切卡即换、移出隐藏、点击穿透选中张角并进入游戏后浮层消失；Tab 聚焦显示/Esc 隐藏/再 Tab 更新/Enter 与 Space 选中；1280×785/1366×768/1920×1080/800×1000/900×700 全部在牌桌舞台内、不越日志列、无内部裁切。**状态**：已实现并过本 worker 测试/真实浏览器自测（2026-12-29），待独立审查与人工验收。

## B-23 游戏弹窗/遮罩覆盖日志栏：日志区被当作牌桌应用的一部分（owner 2026-12-29 补充反馈）

**现象**：选将/局中/终局时遮罩铺满整个视口，把右侧日志栏一起压暗并拦截鼠标；日志栏在弹窗期间不可正常操作。

**根因**：布局归属错误。`index.html` 只有全视口 `#stage`，`Table.mount` 在其内建 `main`（牌桌 + `aside.log`），`.chooser`/`.gx-panel`/`.arrow-layer` 都是 `#stage` 的 `inset:0` 子层，日志是 `#stage` 的后代；揭晓层还靠 `right:calc(log-w…)` 与抬高日志 z-index 打补丁；`#uiTooltip` 挂 `document.body` 按视口夹取，可伸到日志列上。

**改法**：`index.html` 改为 `#app.app > #stage.stage`，`table.ts` 新增 `mountLogPanel()` 把 `aside.log#logPanel` 挂在 `#app` 下作为 `#stage` 的并列兄弟（每局重建、日志/滚动归零）；`.table` 直接放 `#stage`，所有 `.chooser`（选将/局中询问/终局）、`#gxPanel`、`.arrow-layer`、`#uiTooltip` 仍只在 `#stage`（`position:relative; overflow:hidden`）内定位裁剪；`style.css` 新增 `.app` 两列 grid（日志列 `--log-w`），去掉 reveal 的 `right/z-index` 补丁与 `stage.revealing aside.log` hack，`.ui-tooltip` 改 `absolute` 且宽高上限相对舞台、夹取在舞台矩形内。真实浏览器 `tmp/ui-restart-tooltip/evidence/layout/summary.json`：选将 5 视口 `.chooser.open` 父=`stage`、矩形=舞台（1280×785 舞台 923.9×757.5 @x13.8，日志 x946.2 w320 间距 8.6；1920×1080 舞台 1392×1043.4，日志 x1421.7 w480；800×1000 舞台 443.9、900×700 舞台 543.9），日志多点 `elementFromPoint` 命中日志自身、节奏/复制/导出按钮均可点；局中真实【观星】`#gxPanel`（seed3 诸葛亮，14.3s 内真实触发）父=`stage`、5 视口矩形=舞台、确认/取消按钮均在舞台与视口内可点、日志栏不被遮；终局层/重开按钮/日志滚动/复制/导出测量见 `evidence/restart/explicit-summary.json` 的 `layoutTerminal`/`terminalViewports`（`chooser.reveal` 矩形=舞台、与日志不相交、滚轮 `scrollTop` 变化、复制==DOM==导出）。**状态**：已实现并过本 worker 真实浏览器多分辨率自测（2026-12-29），待独立审查与人工验收。

## B-24 Web 手牌看不出实体牌花色点数（owner 2026-12-29 补充反馈；Godot 原型对照）

**现象**：手牌只显示通用牌型插画，玩家无法辨认每张实体牌是黑桃/红桃/梅花/方块及点数；影响出牌判断。

**根因**：渲染缺失，非素材缩放偶发。`public/assets/image/card/<objectName>.png` 是 93×130 的牌型通用图（如 `slash.png` 只有「殺」字与插画，无实体牌花色点数），`.hand .c` 只以它为 `background-image`；实体牌真实 `suit`/`number` 已由 `deck.ts` 从 `cards.json` 写进每张 `Card`（108 张四花色各 27、点数 1–13），但此前只用于日志/`cardLabel` title，手牌 DOM 从未渲染。Godot 原型 `godot/prototype` 只读对照：`scripts/main.gd` 的 `HAND_ORDER`/`CARD_INFO` 同样只有 `slash/jink/peach/…` 牌型与通用图，`mock_data.gd` 手牌只有数量、无 suit/rank 数据，原型实际也未显示实体花色点数；Web 需自行用真实牌数据补显示。

**改法**：`names.ts` 新增 `cardFaceMark(card)`（纯函数）：仅实体牌 `id ≥ 0` 且 `suit` 属四花色、`number` 为 1..13 整数时返回 `{symbol,suitName,rank,tone}`（♠黑桃/dark、♥红桃/red、♣梅花/dark、♦方块/red；`rankLabel` A/2–10/J/Q/K）；虚拟/转化候选 `id<0` 一律不生成（多子牌聚合可能是无色/定色且点数和>13，不编造；单子牌源实体牌已另显示），非法/无花色/越界不显示。`table.ts syncHand` 给实体牌节点追加 `.suit-mark`（`.sm-sym/.sm-name/.sm-rank`、`data-suit/rank/tone`、`aria-label` 含中文花色名），虚拟候选保留 `.src-badge`。`style.css` 纸色高对比底条 `#f6ebd0→#e7d3a6` + 墨字 `#171008`/朱红 `#b3201a`、字号下限 11/12/13px、`pointer-events:none`、`z-index:3`、随选中/悬停上浮。单测 `tests/phase41-hand-suit-mark.test.ts` 8 例（四花色映射、点数边界、108 张/52 种牌面全覆盖、真实 `room.createCard` 同源、装备区实体牌、虚拟单/多/无子牌/离间无色不伪造、无花色/越界/NaN 不标、aria/纯函数）；真实浏览器 `tmp/ui-restart-tooltip/evidence/hand-suit/`：受控 seed17 起手 ♦A/♠10/♥K/♣10 四花色同屏，1280×785/1366×768/1920×1080/800×1000/900×700 每张角标文字=符号+中文名+点数与 title 一致、完整在卡内无文字裁切、窄窗横向滚动后逐张完整可见；实测对比度红 5.0:1、墨 14.08:1；真实点击角标中心仍选中该牌且确定钮可用、技能 dock 不变；默认随机页种子 1236468329 起手亦为四花色且标注准确；seed2 赵云【龙胆】虚拟候选无 `.suit-mark`、保留 `龙胆·♦3闪` 来源角标，同屏 6 张实体牌均有完整角标；隐藏信息无新增。**状态**：已实现并过本 worker 测试/真实浏览器自测（2026-12-29），待独立审查与人工验收；对手/牌堆等隐藏区域未改，其他区域未重做。

## B-25 phase41 首轮审查退回（重要）：真实物理双击「重新开始」第二击命中新局候选卡，替玩家自动选将

**现象**：1024×640 `?players=2&seed=43&pace=fast` 真实打到终局，物理单击终局按钮中心重开回选将（新局候选 `[貂蝉,夏侯渊,甘宁,曹操,太史慈]`、日志空、手牌 0）；约 146ms 后在原坐标再发真实第二击（用户双击的第二击），同坐标此时是覆盖该点的候选按钮「太史慈」→ 新局被自动选中并直接开局（日志种子 44，手牌 4），跳过选将。1280×785/1920×1080 同坐标下方是 chooser 空白未触发，但缺陷真实；旧证据 `b.click();b.click();b.click()` 只对已摘除旧按钮 DOM 同步调用，漏测此路径。

**根因**：`restartGame→beginGame→table.mount` 同步把旧 `#btnRestart` 换成了新局选将 `<button class="opt">`；新局选将点击入口无重开后的短时指针防误触，浏览器把两次物理点击作为同一手势序列送入新 DOM。不是旧局异步/状态残留，新局本身正常。

**改法（r1）**：`src/web/main.ts` 增 `RESTART_POINTER_LATCH_MS = 400`，`restartGame()` 在 `beginGame()` 后调 `table.latchChooserPointer(400)`；`src/web/table.ts` 记录 `pointerLatchUntil = Date.now()+ms`（写入 `chooser.dataset.pointerLatchUntil`，新局 `mount` 归零），`buildChooser` 候选 click 处理入口改为：仅当 `!reveal && event.detail > 0 && Date.now() < pointerLatchUntil` 时忽略返回。来源区分：真实指针（鼠标/触控）click `detail ≥ 1` 被短闩拦截；键盘 Tab 后 Enter/Space 的原生 click `detail === 0`（辅助技术合成 click 同）立即放行；不禁用焦点/悬停/tooltip，不移动按钮位置。未用仅 `detail>=2`（较快连点仍可能漏）或整层 `pointer-events:none`（会挡闩内 hover 且与 hide 清理耦合）。

**证据**：`tmp/ui-restart-tooltip-fix/probe_restart_doubleclick_fix.py` + `evidence/restart/doubleclick-summary.json` + `doubleclick-*.png`。真实 `page.mouse.click(cx,cy)` 两次（间隔约 120ms，第二击在 ~145–146ms，页面内 `latchActive=true`）于 1024×640、1280×785、1920×1080：全部仍停在 `.chooser.open` 5 候选、`logs=[]`、`handCount=0`、`reveal=false`、`#btnRestart` 不可见；1024×640 重开后同坐标 `elementFromPoint` 为 IMG→「太史慈」且候选矩形几何覆盖旧按钮中心（同审查复现），第二击仍被忽略；闩过（~538ms，`latchActive=false`）后真实单击首候选「貂蝉」正常开局，URL seed44=日志种子44=导出 `sanguosha-log-seed-44.txt`。短闩内键盘：1024×640 Tab 聚焦 41.9ms/Enter 44.4ms、1280×785 Tab 42.1ms/Space 44.3ms，`duringLatch=true` 均立即选中「貂蝉」开局。旧同步 `b.click()×3` 只重开一次保留在 `restart_evidence_fix.py`。**状态**：r1 已修并过本 worker 真实浏览器回归（2026-12-29），待独立审查 agent 复审与 owner 人工验收，未自签通过。

## B-26 phase41 首轮审查退回（一般）：窄/矮窗选将面板顶部被居中溢出裁掉且滚不回

**现象**：800×600 标题 top=-63 整行不可见、首排 -29..196 上半约 44px 被裁；720×480 首排上半被裁；660×480/640×480 单列后首张候选完全在滚动容器负偏移区（640×480 首张 -323.77..-98.94）hover/focus/点击均不可达。

**根因**：`src/web/style.css` `.chooser` 用 column flex + `justify-content:center` + `overflow-y:auto`；内容高度超过滚动容器时 flex 居中同时向上/下溢出，向上溢出成无法通过 scrollTop 回到的负区；窄窗 5 候选换行/单列使内容远超可视高度。

**改法（r1）**：`table.ts` 在 `.chooser` 内加 `.chooser-body` 包裹 title/row/restartRow；CSS `.chooser` 改 `justify-content:flex-start; scroll-padding-block:calc(24px * var(--ui))`，新增 `.chooser-body { flex:0 0 auto; display:flex; flex-direction:column; align-items:center; gap:calc(14px * var(--ui)); margin-block:auto; max-width:100%; min-width:0; }`。装得下时上下 auto 边距均分＝桌面仍垂直居中；溢出时 auto 归零＝从顶部 24px padding 起排可向下滚。未改 tooltip/卡片样式。

**证据**：`tmp/ui-restart-tooltip-fix/probe_chooser_geom_fix.py` + `evidence/chooser/summary.json` + `chooser-*.png`（seed14 真实 Chromium）：800×600（chooser 高 572）、720×480/660×480/640×480（高 452）scrollTop=0 标题 top≈+20.6、首卡 top≈+55、bottom≈+279.9 均完整在 `.chooser` 可视区；首卡真实 hover 浮层正确且在 chooser 内、真实鼠标点击选中开局；Tab 依次聚焦 5 候选每张完整入可视区（末卡 scrollTop 197/318/788/788），Enter 选中末卡开局；1280×785/1366×768/1920×1080 不溢出且 `centeredWhenFits=true` 原居中原样；旧 hover/layout 脚本重跑 PASS。**状态**：r1 已修并过真实浏览器几何回归（2026-12-29），待复审/人工验收。

## B-27 phase41 首轮审查退回（一般）：显式 `?seed=` 重开后地址栏仍是旧种子

**现象**：`?players=2&seed=42&pace=fast` 终局重开实际新局种子 43、日志种子 43、导出名 `sanguosha-log-seed-43.txt`，但地址栏仍 `seed=42`；刷新或复制链接会回到旧起始局，地址栏/日志/导出不一致。

**根因**：`main.ts` 启动时解析一次 `seed`；`restartGame()` 只 `seed = nextGameSeed(...)` 更新内存，从未把新值写回 URL（默认无 seed 模式本无参数，不矛盾）。

**改法（r1）**：`src/web/seed.ts` 新增纯函数 `withSeed(search, seed)`（`URLSearchParams.set('seed', String(seed))`，保留 `players/pace/debug/seat` 等其它参数与顺序）；`main.ts` 新增 `syncSeedToUrl()` 仅在 `explicitSeedMode` 时用 `history.replaceState(history.state, '', pathname + withSeed(window.location.search, seed) + hash)`；默认无显式 seed 不写参数、继续 Web Crypto 新随机；replaceState 异常 catch 不阻塞重开。

**证据**：单测 `tests/phase41-ui-restart-tooltip.test.ts` 增 2 例（总 19 例）覆盖参数保真/42→43→44/0/负数/溢出/幂等；真实浏览器 `tmp/ui-restart-tooltip-fix/evidence/restart/doubleclick-summary.json`（seed43 三视口重开 URL→`?players=2&seed=44&pace=fast`，URL/日志/导出名均 44）；`restart/explicit-summary.json`（`restart_evidence_fix.py`）：首局 42 导出 seed42；restart1 Enter 后 URL `?players=2&seed=43&pace=fast`（players/pace 保留），按当前 URL 重新打开候选与当前选将一致；game2 地址栏/日志/导出首行与文件名均 43；restart2 三连 `.click()` 后 URL seed44，game3 三者均 44；restart3 Space 后 URL seed45、候选=fresh seed45。**状态**：r1 已修并过单测/真实浏览器（2026-12-29），待复审/人工验收；默认模式仍每次新随机未回退。

## B-28 phase41 首轮审查退回（建议收口）：debug 自检报告仍 body fixed 压日志；手牌 ARIA 声明过宽

**现象/根因**：(a) `?debug=overlap|interaction` 的 `#overlapReport/#interactionReport` 由 `debug.ts::show` `document.body.prepend(pre)` + CSS `position:fixed; z-index:99; max-height:45vh`，可横跨压到独立日志栏（仅 debug 模式出现）。(b) `.hand .c` 仍是普通 `div`（无 role/tabindex/键盘事件），新加 `aria-label` 在常见读屏不保证作为控件播报，花色子节点又 `aria-hidden=true`，初版文档易被读成完整无障碍支持。

**改法（r1）**：(a) `debug.ts::show` 改为 `(document.getElementById('stage') ?? document.body).prepend(box)`；CSS 改 `#overlapReport,#interactionReport { position:absolute; top:0; left:0; z-index:99; max-width:100%; max-height:45%; overflow:auto; white-space:pre-wrap; overflow-wrap:anywhere; }`，报告相对 `#stage` 裁剪、自身可滚，正常游玩无报告无 fixed 游戏 UI。(b) 不改手牌键盘系统（避免回归鼠标/右键/R4/丈八/多选）；保留辅助性 `aria-label`/`.suit-mark aria-hidden` 但不宣称读屏/键盘可达，决策档/新报告/OpenSpec 统一只声明「视觉与文本标识」边界。

**证据**：`tmp/ui-restart-tooltip-fix/evidence/debug/summary.json` + `debug-{overlap,interaction}-1024x640.png`：1024×640 seed43 两种 debug 首次出牌询问后 `#overlapReport`/`#interactionReport` 存在，`parentId=stage`、computed position=`absolute`、在舞台内、与日志矩形不相交、日志三点命中日志/不命中报告、节奏/复制/导出三按钮命中、`body` 直接子无报告、页面正尺寸 fixed 浮层=[]；正常模式无报告。手牌四花色/真实点击回归（`evidence/hand-suit/summary.json`）仍 PASS、虚拟候选不伪造未变。**状态**：r1 已收口并过真实浏览器/回归（2026-12-29），待复审/人工验收；手牌仍无键盘/读屏支持属如实保留的既有边界。

## B-29 phase41 r2 复审退回（重要，仅剩此项）：400ms 固定墙钟短闩被较慢双击（469ms）与标准三连击（200ms 间隔第三击 434ms）击穿，仍自动选将开局

**现象**：r1/r2 在 1024×640 `?players=2&seed=43&pace=fast` 终局按钮中心(347.70,457.36)重开后新局同坐标命中「太史慈」候选。真实 `page.mouse.click` 第二次约 120/350ms 被挡，但第二击 469.2ms（≤Windows 默认 500ms 双击阈值）未被挡，直接选中太史慈开局；三连击 200+200ms 时第二击 218ms 被吞但不续期，第三击 434.2ms（距首击+34ms 晚于 400ms 闩）未被挡也自动开局。快双击与闩内键盘已安全，但正常较慢双击/多击仍击穿。

**根因**：短闩是一次性固定截止 `pointerLatchUntil = Date.now() + 400`，候选 click `Date.now() < pointerLatchUntil` 才吞；窗口短于常见双击阈值（500ms）且被吞点击不续期；`Date.now()` 墙钟非单调，系统校时/回拨可致闩异常延长或缩短。

**改法（r3）**：仅改重开指针短闩。新增纯逻辑 `src/web/pointer-latch.ts::PointerLatch`：`arm(now, ms)`、`shouldSwallow(detail, now)`（`detail<=0` 立即 false 不续期；`detail>0` 且 `now<until` 时把 `until` 续到 `now+windowMs` 并返回 true）、`clear()`，时间由调用方注入单调 `performance.now()`，不读墙钟。`src/web/table.ts` 改持 `pointerLatch = new PointerLatch()`：`mount` 清除；`latchChooserPointer(ms)` 用 `performance.now()` arm 并写 `data-pointer-latch-until`；`buildChooser` 候选 click 用 `shouldSwallow(event.detail, performance.now())`，被吞时更新 dataset 后 return，接受的非 reveal 选中（含键盘 detail0）先 `clear()` 再 `onPick`。`src/web/main.ts` `RESTART_POINTER_LATCH_MS = 600`（覆盖 Windows 默认 500ms 双击阈值并留余量）；未改其它已关闭项。

**证据**：`tests/phase41-ui-restart-tooltip.test.ts` 增 7 例（19→26；时钟注入纯函数：600ms 窗 120/350/469/500ms 各吞并续期、三连 200+200、四连 500ms 滚动续期、t1=300 后 t2=600 仍挡、过期/clear、detail0 不消耗、re-arm/非正窗口），全量 **100 files / 1556 tests passed**，`pnpm lint && pnpm test && pnpm build` exit0（65 modules、248ms、JS `index-SSkeC3lG.js 336.81kB`），日志 `tmp/ui-restart-tooltip-fix-r3/final-chain.log`。真实 Chromium 独立 5188、1024×640 seed43 pace fast、逐场景新上下文真实打到终局，脚本 `tmp/ui-restart-tooltip-fix-r3/probe_timing_r3.py`，证据 `evidence/timing/{summary.json,timeline.txt,*.json,*.png}`：第二击实测 +152.2/383.8/481.3/529.3ms 全吞（detail1 isTrusted=true 命中太史慈，latchedBefore=true）均停选将 5 候选/logs=[]/hand=0；三连 200+200 实测 +230.9/+449.0ms 均吞并续；四连 500×3 实测 +527.8/+1039.6/+1552.8ms 全吞（首窗过期靠续期）；t1 +324.8ms 吞续至 26748.1，t2 perf 26468.8 = 首击+645.6ms（晚于首窗原始截止 26425.6、距 t1 324.8ms）仍吞并续至 27068.8，仍停选将，停止至最后被吞后 803.7ms 真实单击首候选「貂蝉」正常选中开局（首行种子 44、手牌 4、仅 1 条开局）；静默 700ms 后真实 `dblclick` 候选貂蝉只正常开一局 `gameStartLines=1`；键盘重启后 44.6–45.4ms Tab 聚焦、Enter 54.0ms / Space 51.8ms 原生 click `detail=0,isTrusted=true,latchedBefore=true` 均立即选中貂蝉开局。**状态**：r3 已修并过本 worker 单测+真实浏览器 10 场景（2026-12-29），待独立审查快速复核与 owner 人工验收；未自签通过、未归档。

## B-30 phase42（owner 明选口径变更）：五谷丰登旧实现选中即入手、无公共亮牌区，不符 owner「全员选完再一起进手牌」口径

**现象**：旧实现人类使用五谷时只弹全屏 chooser 暗幕且仅列剩余候选；选中一张后立刻离开候选并进入自己手牌，下一人才被问；AI 选牌期间人类看不到亮出的全部牌与谁选了哪张。按官方/上游规则层（上游 `AmazingGrace::onEffect → Room::takeAG` 当场 `addCard`）旧行为是合规的，但不符合 owner 在 item 84 明选的第一项体验口径。

**根因**：`src/engine/cards/tricks.ts` 旧 `amazingGrace.onEffect` 选中后立刻 `obtainCard` 并发 `CardsObtained`；引擎只有 `CardsRevealed/CardsObtained/PoolLeftover`，Web `TableView` 无公共五谷牌区字段，`answer.chooserOptions` 把五谷做成全屏 chooser；无「已选未入手」与「整批完成」通知。

**改法（phase42，仅五谷）**：owner 明选有意偏离官方/上游中间时点。引擎 `onEffect` 只 `pool.splice` + 记 `UseExtras.gracePicks` + 发 `AmazingGracePicked {player,card}`；`onUsed`（含异常 finally，`shift`+`graceClosed` 幂等）统一 `obtainCard(skillName='amazing_grace')` 发 `CardsObtained`，余牌 `PoolLeftover`/弃置后发 `AmazingGraceFinished`。Web 新增 `src/web/grace.ts` 纯状态、`Table#graceZone` 常驻五谷区（全部 N 张正面原位显示、已选灰化标「你/电脑N·已选」、原生 button 鼠标/Enter/Space 单击直接应答真实 Card、不再弹 chooser）、终态批次一次 render；`pace.ts` 新增加停留且不拖慢其它 CardsRevealed；日志新增公开「选择了」行，真实「获得了」仍在统一发放后成批出现。最终归属/余牌/洗回/随机流/AI 决策不变。

**证据**：`tmp/phase42-wugu/report.md`、`runs/1v1-seed30/main/`（真实 1v1，慢档，trace：人类点击后手牌仍5/AI标记后仍5/Finished同帧5→6、座位2→3、区清空）、`runs/5p-seed6/main|narrow1024|narrow800/`（真实5人：亮5全显、人类+4AI依次原位标人、选完前手牌3/座位[4,4,2,4]不变、Finished同帧手牌3→4/座位[5,5,3,5]/5条获得同批）；`tests/phase42-wugu-engine.test.ts` 11例、`tests/phase42-wugu-web.test.ts` 5例；全量 102 files/1572 tests。独立审查/owner验收未进行。

## B-31 phase43：Web 虚拟转化候选与装备候选被克隆进手牌行，一选多亮 / 同一装备两处且只亮克隆 / 技能钮偷选第一候选

**现象**：真实产品页旧探针（`tmp/phase43-cardsel/evidence/before-fix/`）复现：(a) seed4 甘宁出牌阶段旧 DOM 标题「手牌 5（另有转化候选 3）」、手牌行 8 节点（5 真实 + 3 虚拟【过河拆桥】克隆）；点【奇袭】技能钮自动取首候选后，真实【杀】♠8 与虚拟克隆 `-1` 两个节点同时 `selected`；未 armed 的丈八默认列出 C(n,2) 虚拟【杀】克隆且点克隆三处亮。(b) seed17 典韦装备诸葛连弩后【强袭】选弃武器旧 DOM 标题「手牌 4（另有装备区牌 1）」、手牌行 5 节点含装备克隆；点克隆仅克隆高亮，底栏原武器槽仍普通 `slot` 不参与选中/点击。引擎真实子牌从未多选、结算合法，纯 Web 投影/状态缺陷。

**根因**：`src/web/main.ts buildView` 把所有不在人类手牌的 `playable`（`id<0` 虚拟候选/装备区真实牌）追加为 `HandView.extra` 克隆；`selected` 同时按虚拟 `play.card.id` 与 `subcards` 标记；`onSkillClick viewAs` 用 `firstViewAsCandidate` 偷选首候选；`r4-interactions.ts` 的丈八 armed 只是点武器后的例外，未覆盖默认态/其它 ViewAs/真实成本；底栏装备槽只认丈八入口没有候选交互态。

**改法（phase43，纯 Web）**：新增 `src/web/card-plans.ts` 从引擎既有 `candidates` 派生 `{candidate,skill,sourceIds,recast}` 计划与 `viewAsStatus/toggleViewAsPick/setViewAsIntent/viewAsIntentOptions/viewAsBannerText/instantSubmit`；删除虚拟/装备克隆、`HandView.extra/src-badge/selectedVirtualSubcardIds`，`handHeaderText` 只写真实手牌数；单一 `viewAs` 状态取代 `weaponMode`，技能钮进入按下态原位模式、丈八保留点底栏武器进入同一状态；手牌/装备槽三态冷蓝可选/金框✓已选/压暗不可选 + role/tabindex/Enter-Space/焦点保持；真实成本改投底栏 `equipStates` 原槽；单牌即选（select-cards 1/1 与 discard viewAs count1，拼点/火攻展示例外）；连环同源使用/重铸显式意图分支。引擎/AI/数据/随机流零改。

**证据**：`tests/web-card-plans.test.ts` 纯状态边界；`tmp/phase43-cardsel/evidence/final/summary.json` 真实产品页 11 场景（奇袭、强袭装备/手牌武器、丈八、制衡、连环使用/重铸、乱击、拼点、龙胆响应、突袭、五谷回归）；`tmp/phase43-cardsel/report.md`；决策档 `docs/decisions/20261229-Web端技能武器原位选牌统一.md`。**状态**：已实现并过本 worker 自测（2026-12-29），待独立对抗式审查与 owner 人工验收；未自签过审/验收/归档。

## B-32 phase47：phase46 后普通 URL 不能直开；旧 `#launch` 票点「开始游戏」像无响应

**现象**：owner 反馈 dev/产品都必须用带 `#launch=<ticket>` 的链接；用先前链接打开设置页点开始无反应。票一次性、默认 5 分钟，dev 后端重建重启还会换票换 cookie secret。

**根因**：`BootstrapGate.handle` 对无票请求只认有效按端口 cookie，否则 401；`main.ts` 与 `scripts/dev.mjs` 默认只给 ticket URL。旧页面先交过期/已消费票 401，再 `{}` + 旧 cookie 仍 401；失败只把设置表单重建为与普通说明同样弱样式的单行 `.setup-note`，点击到失败之间又无状态变化。

**改法（phase47，待独立审查）**：只绑 `127.0.0.1` 的传输 + Host 白名单 + 精确允许的 `http://127.0.0.1:<port>` Origin 下，无票无有效 cookie 自授权发内存 token + 独立 HttpOnly/SameSite=Strict 按端口 cookie；显式无效票仍 401 不降级；CLI/dev 默认只给 plain URL；前端失败改为高对比 danger `#setupError`（`role=alert`）并恢复可重试按钮、点开始时显示「正在连接…」。证据 `tmp/phase47-loopback-access/report.md`；真实浏览器产品/dev plain 根均打到终局，旧票 hash 自动回退成功。

**状态（2026-12-30，追加）**：phase47 已实现、经独立定向审查签收（`tmp/review-phase47/report.md` 结论可签收、无阻断/重要/一般缺陷、无必改项）并由官方 CLI 归档至 `openspec/changes/archive/2026-12-30-phase47-ticketless-loopback-bootstrap/`。归档 tasks 22/23，仅 6.3 owner 人工验收/试玩（含默认自动打开系统浏览器实际观感）未单独记录、保留未勾；不宣称 owner 已验收。非阻断残余保留：本机恶意进程/浏览器扩展不在威胁模型、Vite 默认 watch `tmp/` 开发噪声、dev 模式 phase 图片 `net::ERR_ABORTED`、后端重建重启日志未在 owner 运行的 dev 上真实触发。收尾 `tmp/docs-cleanup-phase47/report.md`。

## B-33 phase48：已揭晓红/紫徽章对比度不足；禁用身份徽章 aria/title 仍承诺点击循环

**现象**：独立审查 r1 `tmp/review-phase48/report.md` 在 phase48 功能/隐私/协议/状态机通过的前提下发现两项一般无障碍缺陷。(a) 已揭晓反贼/内奸徽章白字渐变对比度不足：`.kind-revealed.role-rebel` 用 `#fff6f2` 于 `#e67868→#b23a2e`（旧最小 2.72），`renegade` 白字于 `#b79bf0→#6c4fb5`（旧最小 2.34）；牌桌徽章约 10–10.5px，低于 WCAG AA 4.5:1，同一渐变也复用于本人/选将大徽章。(b) 选将期间隐藏对手徽章 `disabled=true`、`aria-disabled=true`、`tabIndex=-1`、`data-markable=false`，但 `aria-label`/`title` 仍写「点击添加本地标记…／点击循环标记…」，读屏会听到一个被禁用按钮承诺不存在的点击操作。另有建议 S48-01：`started`→`identity` 后选将首 prompt 到达前，`phase` 已为 playing 且无 `activePrompt`，存在极短可标窗口。
**根因**：(a) 角色色在 tile revealed、`#selfIdentity`、chooser 摘要三处各自硬编码浅红/亮紫渐变，未按小文本 AA 核算全梯度。(b) `view-model buildSeatIdentity` 把身份说明与可操作说明混成同一字符串，未按 `markableEnabled` 分支。(c) `markableEnabled` 只看 `phase`/`activePrompt`，未要求权威 `ViewerState` 中本人武将已出现。
**改法**：`style.css` 增 `:root --role-{lord,loyalist,rebel,renegade}-{top,bottom,ink,edge}` 单源变量，tile revealed/self/chooser 共用；rebel 压深为 `#8f2b21→#5f1812`（字 `#fff6f2`）、renegade 为 `#5a3fa0→#3b2676`（字 `#fff`）。`buildSeatIdentity` 按 `markableEnabled` 分支：禁用未标写「当前阶段不可标记」、禁用已标写「当前不可切换」，保留「本地标记，仅自己可见，不代表真实身份，不影响规则」且不含「点击/循环」；只有可标才给动作提示。`identity.ts` 增 `selfGeneralSelected` 要求权威本人 `generalId` 为非空字符串，`store` 的 `local/cycleIdentityMark` 与 `view-model` 的 `markableEnabled` 共用该条件。新增 `tests/web-client-identity-contrast.test.ts` 3 例读真实 CSS 断言变量单源与全梯度对比度；`tests/web-client-identity.test.ts` 增禁用 aria/title 负断言、identity-only 拒绝与权威武将出现后可标用例。
**状态（2026-12-30）**：已修；r1 的两项一般缺陷与建议均关闭。返修报告 `tmp/phase48-identity-fix/report.md`（红测 `logs/red-regression.log` 失败 → `logs/green-regression.log` 通过）；r2 `tmp/review-phase48/r2.md` 结论 **H48-01/H48-02/S48-01 全部关闭、phase48 正式可签收、无剩余必改项**：独立重算渐变每通道 1001 点最小值 rebel 7.776、renegade 7.915、lord 7.867、loyalist 7.540、revealed 通用 5.532，隐藏/可标/hover/三档猜测均 ≥4.5；真实 Edge `probe_fix_a11y` 与 `probe_interactions` failures=[]，可标态正常恢复。phase48 已由官方 CLI 归档至 `openspec/changes/archive/2026-12-30-phase48-identity-visibility-and-local-role-marks/`；未 commit/push，owner 人工验收未记录。保留边界：对比度为 WCAG 数学核算 + Chromium computed style/截图，未用 NVDA/VoiceOver 实际读屏测试；未测 Firefox/Safari/触屏；真实 Edge 为 headless 自动驱动。
**证据**：`tmp/phase48-identity-fix/report.md`、`tmp/phase48-identity-fix/logs/`、`tmp/phase48-identity-fix/probes/out/`、`tmp/review-phase48/{report.md,r2.md}`、`tests/web-client-identity-contrast.test.ts`、`tests/web-client-identity.test.ts`、`docs/decisions/20261230-身份可见性与本地标记.md`。

## B-34 phase49：五谷确认后本机乐观「你·已选」在 promptClosed→Picked 之间闪烁空窗

**现象**：独立审查 r1 `tmp/review-phase49/report.md` 在 phase49 其余功能/素材/HUD/清理/门禁通过的前提下发现一项一般 UX 缺陷 F49-01。真实 5 人身份局 seed6 五谷丰登，人类点选并确认后，同步抓拍已见「你·已选」；随后 `t≈24ms`（M3b 最终复跑）`takenDom:[]`、题注退回无标等待，直到 `t≈56ms` 权威 `grace-picked` 到达才恢复原位「你·已选」，约 32ms 中间态丢失确认反馈。归属/手牌张数/顺序/延迟统一发放一直正确，不是错牌或提前入账。
**根因**：确认时乐观信息只记在活动草稿 `InteractionState.graceOptimistic`。服务端 `RemoteHumanAgent.settle` 先发 `promptClosed(answered)`，引擎随后才发 `grace-picked`。store 清 `activePrompt` 后 app 调 `controller.syncPrompt(undefined)` 把草稿连同 `graceOptimistic` 重置；同帧 `view-model` 只从活动草稿取乐观并以 `active?.requestId` 为键，而权威 `game.grace.taken` 仍为空，于是中央模型只能画无标等待。
**改法**：`interaction.ts` 新增独立 `confirmedGracePick`（requestId/optionId/cardId/viewerSeat），与活动草稿分离；`confirmPick` 成功编码为真牌后同时写活动乐观与已确认 pending 且只发同一帧。`syncPrompt(undefined, closure)` 仅 `closure.reason==='answered'` 且 requestId 精确匹配时保活 pending；`reconcileGraceAuthority` 在权威同选者/他人接管、牌池消失/Finished、观者变化时清 pending；`INVALID_ANSWER` 清两乐观并保留草稿重试，`STALE_REQUEST(answer)` 立即作废匹配 pending，timeout/cancelled/reset/新局/断线全清。`view-model` 无 active prompt 时以 pending 作乐观叠加，权威 `taken` 仍优先；`pick.ts` 等待态携带 pending requestId 保持中央签名稳定。不改事件顺序、协议、服务端、引擎、计时或规则。
**状态（2027-01-01）**：已修并关闭。新回归 `tests/web-client-grace-confirmation.test.ts` 6 例经真实 fixture/guard/store/controller/ViewModel 覆盖核心空窗、不保活负例、拒绝重试/STALE、硬清场、权威对账、纯投影；先红 3 failed/3 passed（临时模拟旧清除）→ 恢复后 6 passed。修复后真实 Edge 159.0.4402.78 5p seed6（`tmp/phase49-fix-f4901/evidence/`）4ms tick + rAF：409 raw / 383 post-click 样本，中央可见 327 样本全部含「你·已选」零缺失，`promptClosed(answered)` 已应用而权威 taken 尚空的 6.6/9.7/13.2ms 三帧持续 waiting 标你，16.4ms 权威同形接管，1076.9ms Finished 同拍五人各 +1、日志成批出现，确认仍恰一帧；13 checks / 0 fail，console/pageErrors/HTTP/failed 全空。r2 `tmp/review-phase49/r2.md` 独立重建并复跑真实 Edge **F49-01 关闭、phase49 正式可签收、无剩余必改项**；r2 独立门禁 `pnpm lint` exit0、`pnpm test` 132 files/2001 tests、`pnpm build` exit0 41 modules CSS 125.35 kB/JS 220.28 kB、`pnpm test:server` 16/297。phase49 已归档 `openspec/changes/archive/2027-01-01-phase49-water-ink-ui-redesign/`；未 commit/push，owner 人工验收未记录。其余非阻断边界（受控 choice/观星、6–8 人、真读屏/跨浏览器等）保持，不列为本缺陷。
**证据**：`tmp/review-phase49/report.md`（r1 F49-01 原始定位与旧时间线）、`tmp/phase49-fix-f4901/{report.md,red-f4901.log,green-f4901.log,evidence/probe-f4901.json,evidence/raw-frames.json}`、`tmp/review-phase49/r2.md`、`tests/web-client-grace-confirmation.test.ts`、`docs/decisions/20261231-Web水墨UI设计基线.md`。

## B-35 phase50：owner 实机截图手牌选中/焦点环被裁、武将过大、中央出牌太小、牌堆/弃牌像小图标挤侧

**现象**：owner 在 phase49 上线后给出 2880×1462 真实截图反馈：手牌选择时顶部/选中反馈被遮挡；武将牌占位过大；中央出牌展示区太小；牌堆和弃牌堆像小图标挤在左下方。owner 追加要求对手不应四张并列上方，应散列在牌桌中央四周并考虑 6–8 人。真实 Edge 同局复现确认条件为 **CSS 1600×812 @ DPR 1.8**（命中 phase49 compact 档），不是 1920×975@1.5。
**根因**：旧手牌上浮 8–11px 而 `.hand` `overflow-y:hidden` 顶部内边距只有 9px、左右 4px，选中环与焦点外环越过滚动盒被裁约 2.6px；旧紧凑档座位/自己 168 宽、牌堆背 38、出牌展示 56×78 比例失衡；座位分配只有顶排/两排横列模型，四名对手只能并列上方，无环周坐标模型。
**改法（phase50，纯 Web 呈现/布局）**：`src/web/client/table-layout.ts` 重写为 `layoutTableStage(opponentCount, stageWidth, stageHeight)` 纯布局单源（tier/尺度/环周 `ring[]`/中央带/多卡/手牌安全区）；`src/web/ui/table.ts`+`ResizeObserver` 只写 `.table[data-p50-tier]`/`--p50-*`/每席坐标，不重建节点、不改座次/顺序/协议；`src/web/style.css` phase50 段重写环周绝对定位、比例、手牌盒与紧凑档。手牌 padding fluid 18/8/4、dense/narrow 顶 16，选中上浮 -6、hover -4、焦点 outline 3px offset 3px 均留在盒内；常规座位宽上限 176（owner 168→144），超宽 196 封顶；牌堆/弃牌 fluid/dense 与座位等宽置环内两翼原版牌背（narrow 82）；单张出牌为桌面档最大图幅（owner 178×250.1）；同屏使用+响应按现有 `playback.feed` 加 `.multi` 叠纸签不造历史；6–8 人外低两席+顶排 3/4/5 席、dense/narrow 96px 紧凑错层。不改规则/引擎/AI/数据/协议/服务端/依赖/素材。
**状态（2027-01-01）**：已修；独立审查 `tmp/review-phase50/report.md` 结论 **可签收**、无阻断/重要/一般缺陷、无返修，独立真实 Edge 复验 owner 条件 idle/hover/selected（手牌盒 y632.4..805、选中 rect y644.4..795、外环/焦点完整；静态无懈可击 178×250.1；两牌堆 144×201.3 在环内两翼）与 8 人 800×600 窄屏（7 对手可辨、立绘与徽章 7/7 命中并可点猜标）；独立门禁 lint exit0、`pnpm test` 132 files/2005 tests、`pnpm test:server` 16/297、`pnpm build` 41 modules CSS 149.08 kB/JS 227.34 kB。官方归档 `openspec/changes/archive/2027-01-01-phase50-table-ring-proportions-and-hand-safe-area/`，主 spec 新增 `web/table-ring-layout`（7 Requirements / 9 Scenarios）→ 34 capability。保留：牌堆/弃牌无数字计数与真实顶牌（协议 v3 无权威字段，不伪造，另立协议投影 change）；6–8 人仅调试开局初期非整局；真读屏/Firefox/Safari/触屏/帧率未测；owner 人工验收未记录。
**证据**：`tmp/phase50-layout/report.md`、`tmp/phase50-layout/{probes,evidence,logs}/`、`tmp/review-phase50/report.md`、`tests/web-client-seat-layout.test.ts`、`docs/decisions/20261231-Web水墨UI设计基线.md`、`tmp/docs-cleanup-phase50/report.md`。
