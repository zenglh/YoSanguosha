# phase21 对抗式审查（实现轮）

**审查对象**：`phase21-add-equipment-mechanics` 的刚落地实现（5 件装备 + 两处引擎钩子 + 一个负载字段 + 一个来源字段）
**方式**：只读审查；未改任何 `src/**`、`tests/**`、配置。探针脚本写在 `tmp/probe/`（可随时删）。
**基线复跑**：`pnpm lint` 干净；`pnpm test` = 30 files / **677 passed**；`pnpm build` 通过。与提交人说的一致。

**复现手段**：`tmp/probe/{phase21,probe2,probe3}.test.ts` + `tmp/probe/vitest.probe.config.ts`
（运行：`npx vitest run --config tmp/probe/vitest.probe.config.ts --reporter=verbose`）。未改根 `vite.config.ts`。

---

## critical

无。

对 `askForSkillInvoke` / `askForDiscard` / `judge` 的每一处调用点逐条核过，**没有发现新的必然崩溃或并发询问**：

- `八卦阵`/`丈八蛇矛` 的询问与判定都发生在 `Room.askForCard` 的 `trigger(CardAsked)` 阶段，**早于 `this.ask`**（`room.ts:445-461` 的并发保护此刻还没加锁，`pendingAsks` 为空）；
- `八卦阵` 的 `judge` 在 M1 无改判技能，四道判定事件全程不产生询问（`judge.ts:63-68`）；
- `丈八蛇矛` 用 `askForDiscard` 挑牌，`askForDiscard` 不发 `CardAsked`（`room.ts:608-622`），不会重入；
- CR-1 的那条崩溃路径已实测关掉（见下）。

---

## major

### MJ-A 仁王盾对**虚拟黑色【杀】**失效：丈八蛇矛合成的黑杀穿透仁王盾（已实测复现）

- **位置**：`src/engine/equipment-skills.ts:121`
  ```ts
  const black = payload.card.suit === 'spade' || payload.card.suit === 'club';
  ```
- **失败场景**：P0 装丈八蛇矛、手里两张**黑**牌（如♠3+♣4 桃），对装着仁王盾的 P1 使用合成【杀】。
  合成牌的花色由 `aggregateSuit` 聚合为 **`nosuitBlack`**（`card.ts:65-79`），既不是 `'spade'` 也不是 `'club'` → 仁王盾判不成黑色 → 不生效。
  **实测**：`b.hp` 从 4 掉到 3（应为 4，被仁王盾挡下）；同样两张红牌合成时正常掉血（对照组正确）。
- **为什么是本 change 引入**：phase21 之前项目里**不存在【杀】形状的虚拟牌**；这是第一次让「合成杀」进入普通【杀】流程。
  `青釭剑`/`八卦阵` 两条路径不受影响（它们看的是使用者/来源，不看花色）。
- **规则**：仁王盾「黑色【杀】对你无效」按**颜色**判，`colorOf(NoSuitBlack) === 'black'`（`types.ts:32-36`）。
- **修复方向**：改判颜色，与 `exp-pattern.ts:104` 的既有写法一致：
  `if (colorOf(payload.card.suit) !== Color.Black) return [];`（`Color`/`colorOf` 从 `./types` 引）。
  配一条用例：**装丈八蛇矛用两张黑牌合杀打仁王盾持有者 → 不询问【闪】、不掉血**。

### MJ-B 丈八蛇矛的**使用支**在浏览器里对人类不可达（UI 只渲染手牌，虚拟候选点不到）

- **位置**：`src/web/main.ts:183`（`const hand: HandView[] = human.hand.map(...)`）、
  `src/web/main.ts:215-224`（`playableCards()` 直接返回 `req.candidates`，含 `id < 0` 的虚拟牌）、
  `src/web/table.ts:327`（点击处理器只绑在 `view.hand` 的节点上）。
- **失败场景**：人类角色装丈八蛇矛，出牌阶段 `usableCardsOf` 产出合成【杀】候选（`id < 0`），
  但 `buildView` 只把**手牌**放进 `hand`；虚拟牌没有节点 → 人类无法选中它。
  `playCandidate()`（`main.ts:226-228`）永远拿不到它，`canConfirm` 因此恒假。
  人类仍能出别的牌，所以**不是死锁**，而是「这件装备的主动效果对唯一的人类玩家完全不可见」，与 proposal「标准 108 张每一张都有实现的效果」的验收口径不符。
- **为什么 review 要管**：`proposal.md:55-57` 的前提「`phase19`/`phase20` 都还没实施」在**实施时已不成立**
  （`phase19/tasks.md` 勾选 18 项、`phase20/tasks.md` 勾选 22 项，`src/web/main.ts` 已是完整会话 UI，`index.html` 标题已不是 M0 骨架）。
  这个前提错位让「验收全是自动化」的结论失效。
- **同类第二处**：贯石斧的弃置候选是**手牌 + 装备区**（`equipment-skills.ts:405`），
  但 UI 的弃牌选择同样只渲染手牌（`main.ts:183`、`table.ts:327`）——装备区的牌点不到，
  人类只能靠「取消」走 `main.ts:316-318` 的托管（取候选前 N 张）。功能不崩，但「弃哪两张」的选择权丢了。
- **修复方向**（二选一，不要留成隐性缺口）：
  1. `buildView` 把 `playableCards()` 里**不在手牌中**的候选也做成可点的条目（合成牌可显示两张子牌），
     弃牌询问同理把装备区做成可选项；
  2. 明确记为**偏离**（决策档里一句），并把 `proposal.md:55-57` 的验收前提改对，等 UI 专项 change 收。
  仅写代码注释不算处置（上一轮 MJ-1 已就此立过口径）。

### MJ-C 激将（主公技）的预筛把「丈八蛇矛合成杀」挡在门外

- **位置**：`src/engine/lord-skills.ts:48-49`
  ```ts
  const candidates = liege.matchingCards(pattern, HandlingMethod.Response);
  if (!candidates.length) continue;   // 手里没有真的【杀】就不问
  ```
- **失败场景**：主公（刘备）被【南蛮入侵】/【决斗】要求打出【杀】，某蜀势力角色装着丈八蛇矛、
  手里 2 张牌但**没有真的【杀】**。该角色被 `continue` 跳过 → 激将提供不了 → 主公照常掉血。
  **实测（带对照）**：同一局面下把蜀将的丈八蛇矛换成一张真【杀】→ **主公不掉血（hp 4）**；
  换成丈八蛇矛 + 2 张手牌 → **主公掉血（hp 3）**，而那 2 张牌随后被该蜀将用来自保（证实合成支本身可用，只是激将那条路没问他）。
  （探针：`tmp/probe/probe3.test.ts`、`probe4.test.ts`。）
- **规则**：激将是「令其他蜀势力角色选择是否**打出一张【杀】**」；持有丈八蛇矛的角色可以把两张手牌当【杀】打出，
  参照仓库里 `Spear` 是 `ViewAsSkill`，响应询问时同样可转化。
- **与本 change 的关系**：预筛在 phase17 写下时是成立的（「手里没这张牌」⇒「打不出」），
  phase21 引入转化候选后**这个蕴含关系失效**；而 `design.md` D4 又要求不把装备名写进公共代码，
  所以「在预筛里补 `wears('Spear')`」是错的修法。
- **修复方向**：把预筛放宽成「有真的牌 **或** 有技能能提供」（可加一个房间级的
  `canProvideCard(player, pattern)` 聚合，或先简单地**去掉预筛**——代价只是多一次注定为空的弹窗）。
  配一条用例：主公南蛮 + 蜀将丈八蛇矛 2 张牌 → 不掉血、两张牌进弃牌堆。
- **优先级说明**：频率低（要有刘备 + 丈八蛇矛 + 无真杀），但属于**规则错误**而非体验问题；
  若决定不做，必须在偏离档里写明，不能只靠「没人会这么打」。

---

## minor

1. **`tasks.md` 全部未勾选**（`openspec/changes/phase21-add-equipment-mechanics/tasks.md` 中 `- [x]` 为 0，
   对照 `phase19` 18 项、`phase20` 22 项）。实现已跑完，勾选状态与代码脱节，归档时会看不出「做到哪一步」。
2. **任务 6.3「变异测试」没做**：`tmp/` 里只有 `mutate-phase17.py`、`mutate-phase18.py`，没有 phase21 的。
   本 change 恰有多条「改坏后用例必须变红」的判据（手牌≥2、两半判据、青釭剑连判定都不做），是变异测试最该覆盖的一批。
3. **任务 6.2（文档口径更正）没做**：`phase14` 的 `proposal.md:42`/`tasks.md` 4.1/`design.md:98` 把「17 件↔注册项」守卫写在
   `tests/equipment.test.ts`（实际在 `tests/equipment-cards.test.ts:893-901`）。`docs/decisions/` 下也没有新的
   phase21 偏离档；按上一轮 minor 5 的口径应落到一份 `docs/decisions/2026xxxx-phase21实施中的偏离与口径更正.md`，
   目前贯石斧「可弃牌不含判定区」（`equipment-skills.ts:389`）与上面 MJ-C 都只写在代码注释里。
4. **任务 3.4「AI 行为说明写进用例注释」没做**：`tests/equipment-cards.test.ts:679-713` 的方天画戟三个用例里没有
   那段「AI 会一次打 3 个人」的注释（`design.md` 的 Risks 里有，任务要求的是用例里）。将来有人会把它当 bug 修。
5. **`EQUIPMENT_SKILLS` 的一致性守卫没加**（上一轮 minor 1 的建议）：`tests/equipment-cards.test.ts:893-901` 只查了
   `equipSkillOf`（`byObjectName` 表），没查「表项 ⊆ `EQUIPMENT_SKILLS`」。本 change 5 件都进了数组，**当前无缺陷**，
   但「只进表不进数组 → naming guard 绿、装备没效果」这个坑仍然敞着。
6. **贯石斧对「同一张牌弃两次」没有兜底**：`equipment-skills.ts:408-409` 直接 `discardCards(askWho, chosen)`；
   `room.askForDiscard`（`room.ts:608-622`）只校验「成员合法 + 张数」，同一张返回两次能过，
   第二次 `placeOf` 返回 `undefined` → `discardCards` 抛「要弃置的牌不在…区域里」→ 整局死。
   丈八蛇矛那条做了去重（`equipment-skills.ts:344-345`），贯石斧漏了。AI 与 HumanAgent 都不会重复提交，
   属**信任边界的纵深防御**；可照 Spear 的写法加 `new Set` 或断言。（雌雄双股剑有同样的既存形态，不是本 change 新起。）
7. **AI 装丈八蛇矛时「一律发动」会白烧两张牌**：`ai-agent.ts:125-128` 恒 true，而 `CardAsked` 在问牌**之前**触发
   （`room.ts:463-471`），于是 AI 手里**有真的【杀】**时也会先被问「是否发动丈八蛇矛」，答是 → 用两张牌换一张杀。
   规则允许，是 AI 取值问题（与 MJ-4 同类），但会让自对弈里的牌效变差；至少写进注释或记进 AI 口径档。
8. **`proposal.md` 未引 `docs/decisions/20261016-M1收尾的切分顺序与AI口径.md`**（上一轮 MJ-5）。
   实施顺序已自然收尾（18→19→20→21），风险已化解，但提案里那句上位依据仍然缺着，归档时补一句即可。
9. **注释与实际不符（两处，小）**：`src/engine/cards/basic.ts:51-53` 与 `src/engine/event.ts:111-114` 都写「挂 `SlashEffected`
   的防具是仁王盾/**八卦阵**」——八卦阵挂的是 `CardAsked`（`equipment-skills.ts:288`）。本 change 让八卦阵真正出现后，
   这句更容易误导后来人。顺手改掉即可。
10. **`askForDiscard` 被借用来「挑牌」时，UI 文案会说「弃置」**：丈八蛇矛的响应支让玩家选两张牌，
    `DiscardRequest` 只有 `count`/`candidates`，没有 `reason`，`main.ts:249` 的提示是「弃牌：请选 2 张」。
    功能正确、语义误导；M2 的转化技模板里再统一加提示字段更划算，先记账。

---

## 逐条核验表（上一轮 plan.md 的处置）

| # | 上一轮结论 | 本轮实况 | 证据 |
|---|---|---|---|
| **CR-1** | 丈八蛇矛缺「手牌 ≥2」判据 → `askForDiscard` 抛错整局死 | **已修**。`triggerable` 与 `effect` 各判一次；用例覆盖 0/1 张；**实测**南蛮 + 1 张牌不抛错、照常掉血 | `equipment-skills.ts:330`、`:338`；`tests/equipment-cards.test.ts:742-785`；探针 `phase21.test.ts`「南蛮入侵 with 1 card」 |
| **MJ-1** | 青釭剑标记只能靠 Set 非空、清理不干净 | **已解决（按首选）**：改为零状态 `armorIgnored(attacker)`，无写入点/清理点 | `equipment-skills.ts:52-63`、`:120`、`:294` |
| **MJ-2** | 「把【杀】透进询问上下文」更小且无泄漏 | **已采纳**：`CardRequest.from` → `CardAskedStruct.from`，仅【杀】问【闪】填 | `agent.ts:48-54`、`room.ts:466-471`、`basic.ts:71-72`、`types.ts:265-271` |
| **MJ-3** | 方天画戟钩子必须带 `card`；两半判据 | **已落地**：接口与工厂两处都加 `targetLimitExtra(self, card)`；判据 `hand.length===1 && hand[0].id===card.id`；三条用例齐 | `event.ts:313-319`、`:363`；`room.ts:248-255`；`cards/basic.ts:41-44`；`equipment-skills.ts:379-382`；`tests:679-713` |
| **MJ-4** | 方天画戟 × AI：一次打 3 人照打，只有含主公且自己是忠臣才否决 | **文档到位、用例注释缺**（见 minor 4） | `design.md` Risks；`tests:679-713` 无注释 |
| **MJ-5** | 提案要引 2026-10-16 切分决策档 | **未做**（见 minor 8）；但顺序已自然对 | `proposal.md` 全文无该档引用 |
| **MJ-6** | 贯石斧走负载字段，不抽函数、不重发事件；参照形状说对 | **已落地**：`CardEffectStruct.forced`，闪避分支落回命中；伤害仍只有一份；弃置不排除武器 | `types.ts:417-423`；`basic.ts:75-79`；`equipment-skills.ts:392-414` |
| **minor 1** | 5 件要同时进 `registerEquipSkill` 与 `EQUIPMENT_SKILLS`；建议加守卫 | **注册两处都齐**；守卫未加 | `equipment-skills.ts:427-432`、`:454-473`；`tests:893-901` |
| **minor 2** | 清标记粒度 | **不适用**（零状态） | — |
| **minor 3** | 合成前取 `new Set` / 断言两张不同 | **已做**（`first.id === second.id` → 返回 false） | `equipment-skills.ts:344-345` |
| **minor 4** | `createVirtualCard` 是 3 个参数 | **已做**（`'slash', CardType.Basic, [...]`） | `equipment-skills.ts:310`、`:347`、`:359` |
| **minor 5** | 文档不一致写进偏离档，不改归档快照 | **未做** | `docs/decisions/` 无 phase21 偏离档 |
| **minor 6** | 丈八蛇矛文案「使用或打出」，实现要两支都有 | **两支都有**，文案与行为一致 | `equipment-skills.ts:328-365`；`design.md` 决策档「两支都做」 |
| **minor 7** | 提供牌后 `return true`，写成一色约定 | **已做** | `equipment-skills.ts:311`、`:348` |
| **minor 8** | 19/20 未实施 ⇒ 验收可全自动 | **前提已失效**：19/20 已实施 ⇒ 变成 **MJ-B** | `phase19/tasks.md` 18 项、`phase20/tasks.md` 22 项；`src/web/main.ts` |

---

## 其余维度的结论

- **范围（多做了吗）**：没有。改动面与 proposal 的清单一致（5 件 + 两钩子 + 两字段 + 5 个 describe），没有顺手改别的牌/阶段。
- **回归**：【杀】的目标上限 `1 → 1 + hook` 在未装方天画戟时恒等于 1；闪避分支的 `forced` 默认假，普通【杀】/青龙偃月刀路径行为不变
  （既有 677 条用例全绿）。`room.askForCard` 的 `provided` 路径、`usableCardsOf` 的候选顺序未变（转化候选追加在末尾）。
  **实测**：方天画戟 3 目标真的用出去、三人各掉 1 血；万箭齐发问【闪】不带 `from`，八卦阵照常判定（未被青釭剑误伤）。
- **确定性**：合成候选按 `i<j` 手牌顺序产出，同种子两次候选序列一致（已有用例）；虚拟牌 id 只影响自身，不参与任何决策或 RNG。
  `createVirtualCard` 的登记表只增不清是既存行为，已留 `shortcut:`（`equipment-skills.ts:362-364`），本 change 的放大倍数（每轮 C(n,2)）在 200 局自对弈里未出问题。
- **过度设计**：两处新钩子都只有 1 个消费者且形状最小；`CardRequest.from` 与 `context.from` 语义重叠，但 `context` 带 `kind` 约束、不能裸用，分开写可接受。
  没有「将来可能用」的空壳。

## 未核

- 未在**浏览器里**真跑 MJ-B 的那一局（只读 `src/web/main.ts`/`table.ts` 的渲染与点击绑定；结论来自代码路径，不是实机截图）。
- 未核对 `src/data/equips.json`（本 change 未动，`tests/equipment.test.ts` 已钉住）。
- 未逐个复核 `Resume/` 或外部素材。

---

# 第 2 轮复核（2026-10-17）

**基线复跑**：`pnpm lint` 干净；`pnpm test` = 30 files / **680 passed**（第 1 轮 677，+3）；`pnpm build` 通过。
**只读**：未改任何 `src/**`、`tests/**`、配置。新探针写在 `tmp/probe/probe5.test.ts`、`probe6.test.ts`（可删）。
**未复跑**：`tmp/mutate-phase21.py`（它会临时改 `src/**`，本轮只读；改为逐条读脚本 + 用探针验证两个被质疑的探针语义，见 §三.1）。

## 一、修复逐条核验

| # | 修法 | 结论 | 证据 |
|---|---|---|---|
| MJ-A 仁王盾 | 改判颜色 | **已修，正确**。`colorOf(suit) === Color.Black`，虚拟黑杀（`nosuitBlack`）也能挡住；全局搜过，`src/` 里再无别处用 `suit === 'spade'/'club'` 判黑（`exp-pattern.ts` 本来就走 `colorOf`） | `equipment-skills.ts:122`；新用例 `tests/equipment-cards.test.ts:219-242`（断言「连【闪】都不问」+ hp 4）；探针复跑同场景 |
| MJ-B UI | `HandView.extra` + `buildView` append | **已修，逻辑正确**。`inHand` 过滤保证同一 id 不出现两个节点；手牌计数只数非 extra；`onCardClick`→`playCandidate`→`playAnswer` 全走 id/同一对象，合成牌与装备区弃牌都能点；`discard` 分支走 `toggleDiscardCard`（按 id 校验候选）不受影响；`card` 类询问候选恒在手牌，不会多出节点 | `main.ts:182-199`、`main.ts:215-231`、`main.ts:276-285`；`table.ts:26-31`、`table.ts:310-341`；`selection.ts:22-25`、`:72-84`；`answer.ts:15-43` |
| MJ-C 激将预筛 | `canProvide` 钩子 | **已修，方向正确**。钩子在 `TriggerSkill` 与 `defineSkill` 两处都加了；`Room.canProvide` 聚合；丈八蛇矛要求 `hand ≥ 2`、八卦阵要求装防具，二者都按 pattern 判；`askForCard` 的 `provided` 写入路径**未改**（钩子只做预筛，不参与作答） | `event.ts:330-337`、`:375`；`room.ts:256-263`；`equipment-skills.ts:313-316`、`:369-373`；`lord-skills.ts:50`；新用例 `tests/lord-skills.test.ts:507-531` |
| minor 1 | `EQUIPMENT_SKILLS` 守卫 | **已加**，覆盖「只进表不进数组」 | `tests/equipment-cards.test.ts:936-941` |
| minor 6 | 贯石斧重复弃牌 | **已加**（`new Set` 去重，重复则放弃发动） | `equipment-skills.ts:417-419` |
| minor 9 | 注释口径 | **已改**（`basic.ts:51-53`、`event.ts:111-115` 均注明八卦阵挂 `CardAsked`） | 同左 |
| minor 4 | 方天画戟 AI 注释 | **已补**（`design.md` Risks + 偏离档 §三.9） | `docs/decisions/20261017-…md` |
| MJ-5 | 引决策档 + 改失效前提 | **已改**（proposal 引 `20261016-M1收尾…`，并说明「验收全自动」前提失效、补 UI 要求） | `proposal.md:55-60` |
| 偏离档 | 新建 | **已建**，14 条口径；覆盖 MJ-A/判z区/AI/探针 | `docs/decisions/20261017-phase21实施中的偏离与口径更正.md` |

**护驾/激将既有语义为什么仍然绿**（逐条核过，不是碰巧）：既有的「队友手里没有这张牌就不问」用例给队友的是**另一张普通牌**
（`giveCard(room, mate, other)`），队友既没装丈八蛇矛也没装八卦阵 → `canProvide` 为假 → 预筛照旧跳过。
「已阵亡不问」「不同势力不问」两条走的是 `liegeSkill` 里更早的过滤，不经过 `canProvide`。语义变化只发生在
**队友恰好有转化技**时，这正是要修的那一格。

## 二、本轮新发现

### MJ-D 八卦阵会插手「黄天」的「交一张【闪】」——黄天变成空转，且白烧一次机会（已实测）

- **位置**：`src/engine/equipment-skills.ts:290-300`（`eightDiagram.triggerable` 只看 pattern + 是否装防具）
  × `src/engine/lord-skills.ts:132-165`（黄天用 `askForCard` 问队友「交一张【闪】/【闪电】」）。
- **失败场景**：张角（主公，群）有黄天；群势力队友在**自己的出牌阶段开始时**装着八卦阵、手里有一张【闪】。
  黄天的 `triggerable` 通过 → 对队友 `askForCard(pattern: 'jink,lightning')` → `CardAsked` 触发八卦阵 →
  AI 恒发动 → 判定为红 → `payload.provided` 被写成**无子牌的虚拟【闪】** → `askForCard` 原样返回它 →
  黄天拿它去 `obtainCard`（`moveCardTo` 对虚拟牌展开成 `[]` 子牌 → 空移动）→ **张角一张牌也没拿到**，
  而 `addHistory('huangtian')` 已记 → 队友本回合的黄天机会被白白烧掉，判定牌也从牌堆里消耗了一张。
- **实测**（`tmp/probe/probe5.test.ts`）：`lord hand: []`、`mate hand: ['jink#42']`（真【闪】还在自己手里）、
  `mate history huangtian: 1`。**不抛错**，所以 200 局自对弈与全套单测都绿着。
- **规则**：八卦阵是「当你需要**使用或打出**一张【闪】时」；黄天是「**交给**张角一张【闪】」——
  不是使用/打出，八卦阵本就不该应答。
- **为什么是本 change 引入**：phase21 之前没有任何「应答 `CardAsked` 的提供者」是这种无差别匹配 pattern 的
  房间级规则；八卦阵是第一个，于是第一次出现这种误应答。
- **修复方向**（最小）：`CardAskedStruct` 增一个「这次问牌是为了什么」的字段——最省的是把
  `CardRequest.method`（`'use' | 'response'`，`agent.ts:45`）透传进 `CardAskedStruct`，八卦阵与丈八蛇矛
  都加 `payload.method === 'response'` 的判据。核对过本轮所有 jink/slash 询问点：护驾/激将的嵌套询问是
  `'response'`、南蛮/决斗/万箭/【杀】问【闪】是 `'response'`，**只有黄天是 `'use'`**，所以这一刀不会误伤任何既有路径。
  `canProvide` 也建议同步收一个 `method`（它目前只被护驾/激将调用，都是 response，但签名上少了这层信息）。
- **配用例**：张角 + 装八卦阵的群队友 + 1 张【闪】，出牌阶段开始 → 张角拿到那张真【闪】、八卦阵不判定。

## 三、其余复核结论（按本轮重点）

1. **两个被修好的探针是否真有分辨力**：有。`triggerable: () => [undefined]` 会让 `Room.trigger` 直接走 `effect`，
   `() => []` 则永不触发——探针实测：`[undefined]` fired = **true**，`[]` fired = **false**（`tmp/probe/probe6.test.ts`）。
   因此把 `armorIgnored` 守卫从八卦阵删掉，`spy-qinggang-judge` 会在判定时置 `judged = true`，
   `expect(judged).toBe(false)` 必红；变异脚本报的「被抓」成立。
2. **`canProvide` 还有漏掉的同类调用点**：`room.askForNullification`（`room.ts:811-812`）仍是
   `if (!candidates.length) continue;`。M1 没有「变出无懈」的技能，**当前无缺陷**，但 `canProvide` 既然成为
   「预筛要认转化技」的统一答案，这里迟早会被漏掉（写 M2 转化技时）。`dying.askForPeaches` 没有预筛（人人被问），不受影响。
3. **`buildView` 的 append 逻辑**：不会重复（`inHand` 过滤 + `syncHand` 按 id 复用节点）；不影响 `canConfirm`
   （`playCandidate` 按 id 找，extra 在 `playable` 里）；不影响 `onCardClick`（discard 走另一支）；
   `debug.ts` 的交互自检会把 extra 也当可点手牌点，行为合法（它只会点到真的有目标的候选）。
4. **颜色改判的全局排查**：`src/` 里已经没有别处用花色枚举判黑/红；`exp-pattern.ts:104-105` 本来就调 `colorOf`。
5. **本轮新引入的问题**：除 MJ-D 之外没有。`canProvide`、UI append、去重、守卫都是**收紧**而非放宽；
   680 条用例与 200 局自对弈仍全绿。

## 四、第 2 轮 minor

1. **`spy-blade-ask` 仍是 `triggerable: () => []`**（`tests/equipment-cards.test.ts:515-523`）——
   青龙偃月刀那条「目标已阵亡则不触发」因此是**空断言**。偏离档 §四.14 写「断言没触发所以结论不变」，
   这个理由不成立：探针永不响，改坏了也不会红。建议改成 `[undefined]`（成本一行）。
2. **`room.askForNullification` 的预筛没接 `canProvide`**（`room.ts:811-812`）：当前无技能可转化出无懈，
   不构成缺陷；按新口径记一句或直接改。
3. **new prefilter 的副产物**：队友只有八卦阵、判定为黑时，`askForCard` 会带着 `candidates: []` 继续问本人
   （人类会看到一个没有可选项的「需要打出：jink」弹窗，只能取消）。可在 `askForCard` 里
   `if (!req.candidates.length) return null;`（`provided` 分支之后）顺手收掉——不改也不会错。
4. **UI 的 extra 节点没有视觉区分**：合成的【杀】在手牌条里长得和真手牌一样；贯石斧弃牌时装备区那张牌
   同时出现在「装备」栏与手牌条。功能可用，但人类分不清「这是两张手牌变的」。且 `buildView` 的 append
   逻辑在 `main.ts` 里，没有单测覆盖（`tests/web-logic.test.ts` 只测 `selection.ts`/`answer.ts` 的纯函数）。

## 五、第 2 轮总评

**需再修（一条）后交付。**

- **critical**：0
- **major**：1（MJ-D 八卦阵 × 黄天：黄天空转、白烧一次、白判定一次；不崩，测试全绿所以静默）
- **minor**：4

MJ-A / MJ-B / MJ-C 与上一轮的 minor 1/4/6/9、MJ-5、偏离档均已落实且方向正确；
其余四条新发现都不阻塞归档。MJ-D 的修法是一处字段透传 + 两条判据 + 一条用例，
与 MJ-C 改的是同一批文件，建议一并收掉再归档。

---

# 第 3 轮复核（2026-10-17，终轮）

**基线复跑**：`pnpm lint` 干净；`pnpm test` = 30 files / **681 passed**；`pnpm build` 通过（与提交人一致）。
**只读**：未改 `src/**`、`tests/**`、配置；本轮未新增探针（结论均可用已读代码 + 第 2 轮探针推出）。

## 一、MJ-D 的修复核验

| 项 | 结论 | 证据 |
|---|---|---|
| `CardAskedStruct.method` 必填 | **已加，且只有一处构造**。全仓 grep：`CardAskedStruct` 的构造点只有 `room.ts:474`；`tests/` 里只 import 类型、不构造字面量 | `types.ts:261-282`；`room.ts:474-479` |
| 两处 `triggerable` 守卫 | **已加且位置对**（在 pattern 判定之前，代价可忽略） | `equipment-skills.ts:290-292`、`:333-335` |
| 调用方 `method` 语义 | **逐个核过，只有黄天会因此改变行为**：`dying` 求桃 = `'use'`（pattern `peach`，两道守卫都匹配不上）、无懈 = `'response'`（pattern `nullification`）、【杀】问【闪】/决斗/万箭 = `'response'`、护驾/激将嵌套 = `'response'`、黄天 = `'use'`（pattern `jink,lightning` → 正是要挡的那条） | `dying.ts:84-91`；`room.ts:824-828`；`basic.ts:70`；`tricks.ts:127`、`:254`；`lord-skills.ts:59`、`:142` |
| 新用例 | **有分辨力**（论证见下 §二.1） | `tests/lord-skills.test.ts:673-688` |
| 偏离档 | §15 已补，§14 改成「三处探针已修」 | `docs/decisions/20261017-…md` §四.14、§四.15 |
| 变异脚本 | 新增条目删的是**八卦阵**那条 `method` 守卫、跑 `LORD`；13 条含 NOOP | `tmp/mutate-phase21.py:141-148` |

**实测效果**：第 2 轮 probe5 的场景（张角 + 装八卦阵的群队友 + 1 张真【闪】）现在不再被八卦阵截胡——
新用例断言「张角拿到的是**那张实体牌**、队友手里不再有它」；同时 `giver.hasUsed('huangtian')` 与既有的
「本回合不能再给」用例一起把黄天的正常语义钉住。

## 二、本轮请核的四点

### 1. 新用例真的有分辨力吗

- **八卦阵那条：有。** 去掉 `payload.method !== 'response'` 后，黄天会问队友 → 八卦阵 `cost` 被 AI 答「是」→
  `room.judge` → 测试房间（`makeTable` 不设牌堆）两堆皆空 → `judge.ts:44-47` 抛「牌堆与弃牌堆都空了」→ 用例必红。
  即便补上牌堆，`zhangjiao.hand` 也拿不到真【闪】→ 断言同样红。**两条路都指向红，判定力成立。**
- **丈八蛇矛那条：没有对应用例，而且当前也造不出可达路径。** 全仓 `askForCard(pattern 命中 slash, method: 'use')`
  的调用点为零（黄天是 `jink,lightning`、求桃是 `peach`、无懈是 `nullification`），所以这条守卫今天是一句
  **不可达的对称性防御**；删掉它不会让任何用例变红，变异脚本也只覆盖了八卦阵那一条（因此 13/13 里不含它）。
  不是缺陷，但「没有判据能证明它存在」——见 minor 1。

### 2. `method` 透传有没有漏掉的构造点

没有。`CardAskedStruct` 只有 `Room.askForCard` 一处构造；`CardRequest.method` 是必填，`tsc` 与全量用例一起保证
每个调用点都给了值。`Event.CardAsked` 的通知负载是 `{player, req}`，不经过这次改动。

### 3. 第 2 轮其余 minor 的状态

| 第 2 轮 minor | 现状 |
|---|---|
| `spy-blade-ask` 是 `[]`（空断言） | **已修**（改 `[undefined]`），青龙偃月刀那条「目标已阵亡」现在真的在测「不发 `SlashMissed`」 |
| 空候选仍会问本人 | 未变（黑判定后人类会遇到一个没有可选项的弹窗），非阻断 |
| UI extra 无视觉区分 / `buildView` 无自动测试 | 未变，非阻断 |
| `askForNullification` 预筛未接 `canProvide` | 未变（M1 无「变出无懈」的技能），非阻断 |

### 4. 本轮新引入的问题

**没有。** `method` 是加字段（唯一构造点已同步），两道守卫是**收紧**；681 条用例、200 局自对弈与构建全绿。
唯一值得写下来的是语义边界（见 minor 2）。

## 三、第 3 轮 minor（全部非阻断）

1. **丈八蛇矛的 `method` 守卫既无用例也不可达**：今天没有任何 `method: 'use'` 且 pattern 命中【杀】的 `askForCard`。
   建议补一行单测（`askForCard({pattern:'slash', method:'use', candidates: []})` → 断言 `Spear` 不发动），
   或直接删掉这行对称守卫（YAGNI）。留着也行，但变异脚本会一直漏这一格。
2. **`method` 把「主动使用」与「交出」合在一格**：接口注释写的是 `'use'` = 主动使用 / **交出**；而濒死求桃也是 `'use'`。
   未来写「转化【桃】」的提供者若照抄 `method === 'response'` 会把求桃那条挡住。建议在 `types.ts:265-271`
   点明「这条判据回答的是『是不是打出』，不是『能不能转化』」，或 M2 拆成 `purpose`。
3. **黄天回归用例靠抛错变红**（测试房间没有牌堆，判定抽不到牌）。判断力成立，但失败信息指向「牌堆空」而不是
   「八卦阵插手」。建议固定一张判定牌（`setDrawPile([红牌])`）或加一个 `StartJudge` 探针，让失败原因自解释。
4. **黑判定后仍以空候选问本人**（`room.askForCard` 在 `provided` 为空时照常 `this.ask`）：人类会看到一个没有
   可选项的「需要打出：jink」弹窗、只能取消。可在 `provided` 分支之后加 `if (!req.candidates.length) return null;`。
5. **两条既存的非阻断项**：① UI 的 `extra` 节点没有视觉区分（合成【杀】与真手牌同貌、装备区牌子同时出现在装备栏与手牌条），
   且 `buildView` 的 append 逻辑没有自动化测试；② `room.askForNullification` 的预筛仍是 `matchingCards` 形态，未接 `canProvide`。

## 四、第 3 轮总评

**可交付。**

- **critical**：0
- **major**：0
- **minor**：5（全部非阻断；1–3 是测试/注释质量，4–5 是既存体验与潜在一致性）

第 2 轮的 MJ-D 修法正确、边界清楚（只影响黄天一条路），回归用例有分辨力；全量闸门 681 绿。
上面 5 条可以在归档时顺手记进偏离档，不需要再开一轮修复。
