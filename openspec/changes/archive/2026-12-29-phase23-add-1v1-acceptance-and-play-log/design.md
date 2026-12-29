# Design

## Context

动机见 `proposal.md`，口径见 `docs/decisions/20261228-修订后M0的1v1人机验收口径.md`。

## D1 随机先手

- `ROLE_TABLE` 增 `2: [Lord, Rebel]`。
- `startSession`：`players.length === 2` 时 `lordSeat = room.rng.pick(players.map(p => p.seat))`，再 `assignRoles(room, players, lordSeat)`。5–8 人仍不传 `lordSeat`。
- `Room.startOrder()`：有主公时从主公座位起轮转，否则座位序；`Room.start()` 按它迭代。`assertLordGoesFirst` 改判 `room.startOrder()[0]` 是主公。
- Web：`seatCount` 合法集合 `{2,5,6,7,8}`，缺省 2。2 人局人类固定 0 号位、不消费选座随机数，先后手完全由引擎的随机主公决定；5–8 人维持原「随机座位 + `?seat=` 覆盖」逻辑与原随机流。

## D2 1v1 AI 敌我

- `relation(me, target)`：`room.players.length === 2` 且双方都有 `role` 时，除自己外唯一对手返回 `enemy`。保留既有「看主公」推理用于 5–8 人与无身份测试局面。
- `askForCard`：无懈上下文中 `context.from === player` 直接拒绝——绝不无效自己的牌。
- `askForSkillInvoke(player, skill, data)`：`data.beneficiary` 是敌方时拒绝（黄天给牌）。
- 主公技询问：`CardRequest.context.kind` 增 `liege`（护驾/激将，为 target 打牌）与 `tribute`（黄天，把牌交给 target），带 `skill`；AI 对敌方受益者返回 `null`。

## D3 借刀与丈八

- `legalTargetsOf` 改为多轮贪心：每轮在已选基础上继续收，直到整轮无新增。单目标牌第一轮即满；【借刀杀人】第一轮收杀手、第二轮收其攻击范围内的挨打者（可含使用者自己），与 UI 逐次点击同语义。
- AI `scoreCandidate`：`collateral` 且 `targets.length < 2` 直接负分；自伤（`targets[1] === me`）已被既有 ally 判据否决。5–8 人里对敌方组合仍可用。
- 丈八蛇矛：保持 AI 不发动、不选虚拟候选（既有用例即契约），留给人类验证。

## D4 终局时序

- 胜负判定命中：`room.finished = true`，`room.declareGameOver(winners)` 只记胜方；`Event.GameOver` 内部事件照常在判定处触发。
- `Room.runTurn` 在 `TurnEnd` 通知之后（嵌套 finally）`flushGameOver()` 发 `Notify.GameOver`，每局只发一次。`Room.start` 循环因 `finished` 退出，之后没有任何通知。
- `rewardAndPunish`：2 人局 `room.finished` 时早退；5–8 人保留既有行为（既有用例要求主公方胜的同时杀反贼者摸牌）。

## D5 通知协议扩展

新增 `Notify`：`HpRecovered`、`DyingEntered`、`DyingResolved`、`Nullified`、`CardDeclined`、`UseCardDeclined`、`ChoiceMade`、`SkillUsed`、`SkillDeclined`、`CardsObtained`、`CardsRevealed`、`PoolLeftover`、`EquipChanged`、`PhaseSkipped`、`DelayedTrickPlaced`、`DelayedTrickMoved`、`DelayedTrickCleared`、`DamagePrevented`。删除从未发射的 `Log`。

既有通知补字段（只增不改）：`GameStart` 增 `seed/first`；`CardsDiscarded` 增 `places/reason/by/skill`；`DamageTaken` 增 `nature/hpBefore/hpAfter`；`CardResponded` 增 `against/providedBy/skill/providedVia/subcards`；`CardUsed` 增 `reason/collateralVictim/subcards`；`Died` 增 `killer/damage/role/thrownCards`。

发射点：`damage.ts`、`dying.ts`、`room.ts`（拒绝、选择、技能放弃、弃牌、无懈抵消、终局）、`phase.ts`（跳过）、`card-use.ts`（连弩/方天、借刀靶子、五谷亮牌、延时锦囊置入）、`card-moves.ts`（`obtainCard`）、`cards/basic.ts`（响应对象、青釭剑）、`cards/tricks.ts`、`cards/equips.ts`、`equipment-skills.ts`、`lord-skills.ts`。

## D6 日志模块与脱敏

- `src/web/names.ts`：卡牌/技能/武将/身份/阶段/区域/槽位/伤害属性/二选一选项的中文映射；花色点数 `♠7`、`♥Q` 格式；`skillLabel` 先查 `skills.json` 再查装备牌名。
- `src/web/log.ts`：纯函数 `logEntries(type, payload, viewer) -> LogEntry[]`，不碰 DOM。`formatLog(entries)` 供复制/导出。`describeJudge` 供中央浮层复用。
- 脱敏：`CardsDrawn` 仅当摸牌者是观察者（人类）时列牌名；`CardsObtained` 涉及手牌时仅当观察者是人类本人或原主时列牌名，否则「一张手牌」；`CardDeclined`/`SkillUsed` 等只用 pattern/技能/受益者等公开字段，绝不把 `req.candidates`、AI 手牌、牌堆顶写进日志或界面。选将结果只在 `GameStart` 以已公开的武将牌面列出。
- 界面：`main.ts` 的 presenter 收集 `LogEntry[]` 并交给 `Table.log(entry)`；日志区标题旁加「复制」「导出 txt」按钮（纯前端 `navigator.clipboard` + `Blob` 下载，不引依赖）。不再在 `startSession` 结束后追加尾行，保证「结束」是最后一条。

## D7 文案

- 判定按 `reason` 给结论：`lightning` 命中/未命中；`indulgence` 红桃不跳过/非红桃跳过；`EightDiagram` 红色成功/黑色失败；其余回退成功/失败 + 表达式。
- 伤害写来源、来源牌、属性、体力变化；无来源（闪电）写「【闪电】♠A → …」。
- 技能日志：连弩、仁王盾、青釭剑、雌雄、方天、贯石斧、麒麟弓、寒冰剑、青龙偃月刀、八卦阵、救援、护驾、激将、黄天；六匹马在装备变更行标注「进攻马/防御马」。

## D8 复验修订（2026-12-28 晚）

独立复验（`tmp/review-p23-engine/report.md`、`tmp/review-p23-web/report.md`）后的修订口径：

- **`CardResponded.against` 的形状是 `Card`**（被响应的那张牌本身；使用者另在 `from`），与 `CardDeclined.against` 一致。`log.ts` 两处都按 `Card` 读；真实引擎用例覆盖 杀→闪、决斗→杀、南蛮→杀。
- **`CardUsed` 增 `forcedBy?: 'collateral' | 'blade'`**：借刀迫使的【杀】与青龙偃月刀追刀都带 `reason: ResponseUse` 与对应 `forcedBy`，日志后缀「（受【借刀杀人】迫使）」「（青龙偃月刀追刀）」；濒死求桃的【桃】注「（濒死救助）」。**无懈可击的 `CardUsed` 不再单独出行**，由 `Nullified` 一行写全（反无懈链每层各一条 `Nullified`）。
- **`CardAskedStruct.providedVia`**：护驾/激将代出时 `providedBySkill` 保留外层（`hujia`/`jijiang`），内层真正生成虚拟牌的装备技能记在 `providedVia`（`Spear`/`EightDiagram`）；`CardResponded` 负载带 `providedBy/skill/providedVia/subcards`，日志在代出分支优先写转化子牌或八卦阵判定。`lord-skills.ts` 改用公开的 `Room.askForCardDetailed` 读取内层来源。
- **`DamageStruct.preventedBy` / `DamagePrevented.skill`**：防止方（寒冰剑）在返回真之前把技能 key 写进共享伤害负载；日志写「…伤害被防止（因【寒冰剑】）」。
- **方天画戟日志发射条件**：`use.to.length >= 2 && isSlashKey(use.card) && 武器 === Halberd && use.from.hand.length === 1 && hand[0].id === card.id`（与 `targetLimitExtra` 同判据）；五谷/桃园的多目标不再误报。
- **雌雄双股剑**：目标空手在 `askForChoice` 之前短路为使用者摸 1 张，不发 `ChoiceAsked/ChoiceMade`，日志不会出现「选择弃置」。
- **5–8 人开局日志身份脱敏**：`GameStart` 仅对观察者本人与主公写身份，其余写「身份未公开」；1v1（一主一反可互推）维持明示；阵亡由 `Died`、终局由揭晓面板公开。
- **`Nullified` 文案**：反无懈写「抵消了 X 的【无懈可击】的效果」；其余牌一律写「抵消了 {from} 使用的【牌】对 {to} 的效果」，多目标只取消一个目标不再误读为整张牌被取消。
- **`DyingEntered` 文案**改「体力 X，还差 N 点体力」（不写「N 张桃」，因救援等会使一张桃回复不止 1 点）。
- **黄天文案**：人类被 AI 主公张角询问时横幅写「电脑1（张角）的【黄天】：是否由你发动，将一张【闪】或【闪电】交给电脑1？」；给牌阶段写「请选择要交给电脑1的【闪】或【闪电】」；日志受益者写「名字（武将）」。
- **人类借刀杀人 UI**：`CardCandidate.minTargets`（来源 `CardDef.minTargets()`，借刀为 2）；`canConfirmPlay` 要求选满最少目标数；人类自己的看板 `.selfbar .gcard` 在 `view.seats` 标为 `selectable/targeted` 时可点并回调 `onTile(human)`，作为借刀第二目标。
- **终局揭示层** `.chooser.reveal { pointer-events:none }`：视觉覆盖牌桌但不拦截右侧日志的复制/导出按钮。
- **`Room.runRounds()`** 与 `start()` 同用 `startOrder()`（有主公从主公起；无身份测试局面仍是座位序）。
- **界面适配修订**见 `docs/decisions/20261013-UI采用固定画布等比缩放.md` 的修订说明与 `tmp/ui-feedback/diagnosis.md`（全视口响应式 `--ui`、日志独立滚动、判定/出牌互斥、素材按原始比例完整显示）。

## D9 r3 复验修订：延时锦囊最初使用者（origin）与引擎 minTargets

- **问题**：延时锦囊在判定阶段重放时 `gamerule.ts` 调 `cardEffect({ from: player, to: player, card: trick })`，`player` 是当前判定区持有者而非最初使用者；`askForNullification` 把 `defeated.from` 原样放进询问 context 与 `Nullified.against.from`，导致新文案/提示把「无懈对手的乐不思蜀/闪电」说成持有者使用的牌（200 局 AI 闪电无懈 30 条归属错；浏览器 seed0 乐不思蜀、seed5 闪电均复现）。
- **根治**：`Room` 增加仅用于展示归属的映射 `delayedTrickUsers: Map<cardId, Player>`（`rememberDelayedTrickUser` / `delayedTrickUserOf`）。`cards/tricks.ts` 的 `placeInJudgeZone(room, use)` 在把延时锦囊放进判定区时记录 `use.from` 为最初使用者；闪电在判定区之间传递只移动同一张牌（id 不变），映射不修改，所以 origin 始终是最初使用者 A。牌被弃置后映射保留，下次被新使用者放入判定区时覆盖。测试直接把牌塞进判定区（未经过 `placeInJudgeZone`）时 `delayedTrickUserOf` 返回 `undefined`，`gamerule` 回退 `player`，保持旧行为。
- **透传**：`CardEffectStruct` 增 `originalUser?: Player`（仅展示用；即时牌与反无懈递归不设）。`gamerule.resolveJudgeZone` 取 `delayedTrickUserOf(trick.id) ?? player` 填 `originalUser`。`Room.askForNullification` 定义 `displayFrom = defeated.originalUser ?? defeated.from`，写进 `CardRequest.context.from` 与 `Notify.Nullified.against.from`；`against.to` 仍是当前判定区持有者。实际结算语义不变：`CardEffectStruct.from/to` 仍为当前判定者（伤害来源/归属/无懈合法性与传递照旧；闪电伤害仍无来源）。`log.ts` 的 `nullified` 与 `request.ts` 的 `nullify` 提示读取的 `from` 因此自动归最初使用者。
- **引擎 minTargets 兜底**：`CardDef.minTargets()` 不再只在候选/界面生效——`card-use.ts` 的 `useCard` 在 `onUse` 之前对非目标固定牌校验 `input.to.length >= minTargets`（借刀=2），`Room.askForUseCard` 对带目标候选校验应答 `targets.length >= candidate.minTargets ?? 1`；脚本化 Agent 单目标借刀被拒绝，合法双目标借刀与其他牌型不变。原 `tests/tricks.test.ts` 断言「单目标什么都不做」的旧宽松行为改为断言引擎拒绝。
- **终局揭示亮度**：`Table.showReveal/hideChooser` 在 `#stage` 上切 `revealing` 类；`.stage.revealing aside.log { position:relative; z-index:21; box-shadow:… }` 把日志栏抬到 `.chooser.reveal` 暗幕之上，暗底只压暗牌桌，日志与复制/导出按钮保持原亮度可读；`.chooser.reveal { pointer-events:none }` 保留。
- **回归**：`tests/delayed-trick-origin.test.ts`（4 例：乐不思蜀 B 无懈、闪电传 B 后 C 无懈、闪电传 B 后 B 自己无懈、200 种子 AI 闪电/乐不思蜀无懈归属 0 错）；`tests/review-p23-fixes.test.ts` 新增脚本 Agent 单目标借刀在 `askForUseCard` 与 `useCard` 均被拒绝且合法双目标仍通过；浏览器 r3 完整对局 seed0/seed5 证据见 `tmp/ui-feedback/r3/`。

## D10 r4 复验修订：AI 无懈可击对【闪电】的方向

- **缺陷**：`src/ai/ai-agent.ts` 的 `HARMFUL` 集合列为 `slash/duel/savage_assault/archery_attack/indulgence`，漏了 `lightning`。`harmsTarget` 对闪电返回 false，无懈方向逻辑（友方遇到无害→不出；敌方遇到有害→不出；其余落到 `return candidates[0]`）因此把闪电判反：AI 替敌方取消闪电（资敌），却拒绝为自己/盟友/主公取消闪电。r3 真实 2 人 400 局出现 102 次（87 局受影响），5 人 40 局 18 次、8 人 30 局 30 次。
- **改法**：`HARMFUL` 加入 `'lightning'`（对判定区持有者必然 3 点雷伤）。`askForCard` 的无懈分支先算 `harmful` 与 `who = relation(player, target)`，再判「自己的牌」：`if (context.from === player && !(who === 'ally' && harmful)) return null;` 随后保持 `if (who === 'ally' && !harmful) return null; if (who === 'enemy' && harmful) return null;`。语义：
  - 自己/友方（含主公）被闪电威胁 → `who=ally && harmful` → 出无懈保护；即使闪电是自己放的后落回自己/盟友判定区（`context.from === player`）也允许自救/救友。
  - 敌方被闪电威胁 → `who=enemy && harmful` → 拒绝；自己放的闪电传到敌方头上时 `context.from===player && !(ally&&harmful)` 同样拒绝（不取消自己的牌去资敌）。
  - 自己打出的无害牌/对敌有益牌（如自用借刀、无中生有、桃园结义）仍 `context.from===player` 拒绝；反无懈递归的 `card='nullification'` 不在 HARMFUL 中，方向逻辑不变。
- **回归**：`tests/ai-lightning.test.ts` 6 例（真实 `Room.runTurn` 判定阶段）：1v1 AI 自己放闪电在自己判定区且有无懈→自救；敌方人类自放闪电在敌判定区→敌方 AI 不替对方挡且闪电命中；闪电传到持无懈 AI 判定区→途中不替敌方原使用者挡、落到自己头上自救；AI 最初放闪电传到敌方后拿到无懈也不取消自己的牌；5–8 主公判定区闪电仅忠臣有无懈→忠良 AI 保护主公；仅反贼有无懈→反贼 AI 不救、主公被命中。统计探针 `tmp/ai-lightning-fix/stats.probe.ts`（输出 `tmp/ai-lightning-fix/stats.json`）：2 人 400 局闪电被无懈 98 次全部为持有者自救、敌方替对方挡 0；5 人 40 局 19 次（自救1、忠臣护主2、敌方0、关系未知16）；8 人 30 局 29 次（自救3、忠臣护主2、敌方0、未知24）。未知关系保护沿用既有 5–8 AI「身份未公开的非主公按中立对待」模型（M2 身份推理范围），已知敌方保护 0。
- **可选建议一并做**：`card-use.ts` 的 `useCard` 对调用方给出的非空初始目标集合加整组校验：重复座位抛「指定了重复目标」、不满足 `targetsFeasible`（如借刀 3 个目标）抛「目标集合不成立」；空集合仍保持既有「先跑 `onUse` 由牌型自己填目标」契约（`tests/basic-cards.test.ts` 的顺序用例不变）；`tests/review-p23-fixes.test.ts` 新增重复/超限用例。
