# Round 1 — 正确性对抗审查（只读，证伪向）

对照物：`D:\GitRepository\QSanguosha` 的 `src/package/exppattern.cpp`、`src/core/card.cpp`、`src/core/card.h`、`src/core/player.cpp`、`src/core/player.h`、`src/core/engine.cpp:336`。
实测手段：`D:\Desktop\gg-probe\`（Node `--experimental-transform-types` + 自定义 ESM loader），直接 import 本仓 `src/engine/exp-pattern.ts`、`player.ts`、`card-def.ts` 跑真实表达式。仓库文件未改动。

## 发现清单

1. `src/engine/exp-pattern.ts:119-127`: **高**: `^` 只在**段首**被识别；段内（`+` 之后、`,` 之后）的 `^` 会被当成字面量，落进 `termMatches` 后恒不命中，整条选项静默失效。参照 `exppattern.cpp:48-55` 是在**每个 `+` 词**上剥 `^`（`or_name.split('+')` 之后、比较之前）。实测：`basic+^slash` 命中一张「基本牌且非【杀】」（jink）本应为 true（参照 true），本项目返回 false；`slash,^jink` 也在参照为 true 时返回 false。修复方向：把 `^` 下沉到词级——`ExpFactor` 改为按词存 `{negated, value}`，或在 `termMatches` 入口剥 `^` 并对该词取反；段首 `^` 保留为「整段取反」的糖。

2. `src/engine/exp-pattern.ts:103-108` + `:142-151`: **中**: 段首 `^` 取反作用在**整个 OR 组**上，参照是作用在**单个选项**上（`exppattern.cpp:45-69`、`:75-90` 的 `foreach` 内 `checkpoint = positive` / `!positive`）。实测：`.|^spade,heart` 对一张红桃牌，参照 `(not spade) OR heart` → true，本项目 `!(spade OR heart)` → false。二者只在单选项段（`^jink` / `^black`）重合——恰好也是现有测试唯一覆盖的形态，所以测试全绿测不出。修复方向：取反改为逐 option（与发现 1 一并处理最省）。

3. `src/engine/exp-pattern.ts:142-151` + `:166-170`: **中**: **空子式命中一切**。`source.split('#')` 遇到 `''`、`'a#'`、`'#a'` 会产生 `{factors: []}`，而 `clause.factors.every(...)` 在空数组上是**真值**，于是那条子式恒命中、整条 OR 恒真。参照对空段落到 `checkpoint = !positive = false`（`exppattern.cpp:41-70`），空模式**恒不命中**。实测：`player.setCardLimitation('use', '')` 登记成功，随后 `isCardLimited(slash, 'use') === true`——「登记一条空表达式」= 禁掉一切，无任何报错；`isCardLimited(jink,'use')` 对 `'slash#'` 同样为 true。对禁限表这是静默灾难。修复方向：解析时对空 source / 零因子子式直接抛错（与 D4「位置段报错」同一立场），或让 `match` 对 `factors.length === 0` 返回 false。

4. `src/engine/card-def.ts:51`: **中**: `defaultCardDef.isAvailable` 恒返回 `true`，与 spec 自身条文冲突——`specs/engine/card-system/spec.md` 的「默认行为」写的是「可在出牌阶段主动使用**（除非被禁限）**」，参照 `Card::isAvailable`（`card.cpp:814`）的默认实现也正是 `!player->isCardLimited(this, handling_method) || (can_recast && ...)`。实测：把 `use` 处理方式禁掉一切后，`defaultCardDef.isAvailable(player)` 仍是 `true`。且接口签名 `isAvailable(player)` **没有 card 参数**（参照有 `this`），任何 `CardDef` 实现都拿不到具体那张牌，无法查询点数/花色相关的禁限——这不是接线能补救的，是签名缺口。修复方向：`isAvailable(player, card)` 加回 card，默认实现改成 `!player.isCardLimited(card, this.getHandlingMethod())`；若确要留到 phase05，请在 proposal 偏离清单里显式记一条，不要只说「目标合法性属 phase05」。

5. `src/engine/exp-pattern.ts:125` + `:97-101`: **低**: `.` 只在**整段就是 `.`** 时算通配；作为词出现在逗号列表里时退化成字面牌名。参照里 `.` 是词级的（`exppattern.cpp:50-51`、`:77`、`:99`，命中即 `checkpoint = true` 并 `break`）。实测：`.,slash` 对一张【决斗】本应 true（`.` 通配任何牌名），本项目 false。同源的还有 `^.`：参照恒不命中（`'.'` 判断在剥 `^` 之前，见 `:50` 与 `:55`），本项目返回 `undefined` 因子 = 通配一切。修复方向：把 `.` 的词级判定移进 `termMatches`（返回 true 并短路），并把「整段为空/整段为 `.`」与「词为 `.`」分开处理。

6. `src/engine/player.ts:302`: **低**: `clearCardLimitation(singleTurnOnly = true)` 的**默认值与参照相反**。参照 `Player::clearCardLimitation(bool single_turn = false)`（`player.h:275`，实现 `player.cpp:1103`）默认清**全部**；本项目默认只清本回合、把永久规则留着。实测：登记「本回合禁【杀】+ 永久禁【闪】」后调 `clearCardLimitation()`，此时【闪】仍被禁（参照会两条都清）。参数语义本身没错（`single_turn=true` 与 `singleTurnOnly=true` 同义），只是默认反了。修复方向：默认改 `false`，或维持现状但在注释/偏离清单里写明与参照不同。

7. `src/engine/player.ts:289-299`: **低**: `removeCardLimitation(method, expr)` 按 `source` 相等**一次性删掉该表达式下所有规则**（本回合的与永久的都删），且 `setCardLimitation` 不去重（实测同名登记两次 → 数组两条）。参照 `Player::removeCardLimitation`（`player.cpp:1095-1102`）默认只删 `$0`（永久）那一条并走 `removeOne`。当前 API 没有「只删其中一档」的表达能力。修复方向：给 `removeCardLimitation` 加 `singleTurn` 参数（与登记侧对称），并按 (source, singleTurn) 匹配。

8. `src/engine/exp-pattern.ts:111-117`: **低**: **尾部空位置段被静默忽略**。`'slash|spade|5|'` 的第 4 段为空串 → 在位置段检查**之前**就 `return undefined`，于是整条表达式照常命中（实测 true）；而 `'slash|spade|5|.'` 与 `'slash|spade|5|hand'` 都抛错。这违反了 D4 立的理由（「静默忽略会让写错的表达式看起来能用」）——同一个 4 段位置，`.` 报错、空不报错。附带：`'a|b|c|d|e'` 抛的是「点数段不合法: c」，报错信息指向第 3 段而非「段数超限」。修复方向：先按 `split('|').length > 4` 判段数超限，再做空段/位置段判定。

## 已核对、**未**发现问题（结论来源）

- `HandlingMethod` 六值与参照 `card.h:59` 的 `MethodNone/MethodUse/MethodResponse/MethodDiscard/MethodRecast/MethodPindian` 一一对应，不多不漏；其字符串取值 `use/response/discard/recast/pindian` 与参照 `Engine::getCardHandlingMethod`（`engine.cpp:336-349`）接受的 `limit_list` 串**逐字一致**，将来接参照的禁限写法不会串味。
- `#` 是子式之间的或、`|` 是段之间的且、`,` 是段内或、`+` 是段内且：切分层级与参照一致（`exppattern.cpp:29`、`:42`、`:45`、`:48`、`:74`、`:95`）。实测 `.|spade|5#.|heart`、`.|spade,heart|5`、`spade|5` 三个方向都对。
- 点数段：单值 / `A`=`1`·`J`=`11`·`Q`=`12`·`K`=`13` / 闭区间 `x~y` / 省略左端视为 1 / 省略右端视为 13 / `.` 通配——与 `exppattern.cpp:95-126` 逐条一致（实测 `3~9`、`~5`、`11~`、`K`）。本项目还多了 `^` 取反（参照该段没有 `^`）与解析期校验，属净增。
- 牌名段三种写法：`%objectName` 与参照 `"%" + objectName == name`（`exppattern.cpp:60`）等价；裸 `objectName` 与牌型类别取代参照的 Qt 类名 + 整数 id，是 proposal 偏离 #1 明写的取舍，方向成立（本项目无「每牌一类」）。
- `CardDef` 默认值逐条比对 `card.cpp`：`targetFixed` = `target_fixed`（ctor 默认 false，`card.h:70`）✅；`targetFilter` = `targets.isEmpty() && to_select != Self`（`card.cpp:663`）✅；`targetsFeasible` = `target_fixed ? true : !targets.isEmpty()`（`card.cpp:656`）✅（用 `this.targetFixed()` 读覆写值是正确处理，实测 `{...defaultCardDef, targetFixed: () => true}` 得 true）；`onUse` / `onEffect` 核心语义为空（`card.cpp:676` / `:776`，参照多出的日志与【借刀杀人】特例不属于默认面）✅；`getHandlingMethod` 默认 Use，对应 ctor 的 `will_throw ? MethodDiscard : MethodUse`（`card.cpp:47`）✅。
- 禁限语义：`method === HandlingMethod.None → false` 与 `player.cpp:1117` 一致 ✅（实测登记 `None` 后仍为 false）；登记侧 `single_turn` 默认 `false`（永久）与 `player.h:273` 一致 ✅；「每种处理方式独立」「按表达式登记后即生效」「查询不改状态」实测通过 ✅；禁限表与 `history` 相互独立 ✅。
- `types.ts` 的 `CardEffectStruct` 取参照 `structs.h:61-72` 的最小三字段（`card/from/to`），省略的 `multiple`/`nullified` 属 phase06 追加，不构成错误。
- `src/engine/index.ts` 导出齐全；引擎边界（零 DOM、零 `Math.random`、不 import `src/web`）本次新增三个文件均不违反。
- `CLAUDE.md` 的 `src/engine/` 清单已与实际目录（19 个文件）逐一核对一致。
- `pnpm test`：13 文件 / 244 用例全绿（与 tasks.md 记录的 244 一致）。

## 结论

**发现 8 处**（1 高、3 中、4 低）。

最高优先级是发现 1 与 3：前者让 `+` 连词与取反的组合静默失效（写得出、永远不命中），后者让一条空/尾部多余的 `#` 把「禁限一类牌」变成「禁掉一切」。两者都不报错，现有 57 条新测试一条都覆盖不到——因为测试只写了单选项取反与良构表达式。
