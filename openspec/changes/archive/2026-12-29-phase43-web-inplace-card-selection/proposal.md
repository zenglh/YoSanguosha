# Proposal

## Why

Owner 在 item 83 明确选择：「先点技能钮进入该技能模式：按钮按下态，原位高亮合法手牌/装备，点击选择或取消，再点/Esc退出；丈八保留点武器进入同一模式。歧义最少，贴近上游，推荐」。目标是对照只读上游 QSanguosha 的发起与选牌交互，解决「点一张却像同时选两张、装备克隆两处」。

只读调研 `tmp/research-wugu-cardsel/report.md` B 部分在真实产品页复现了旧 Web 的根因：

- 旧 `main.ts buildView` 把 `playable` 中所有不在人类手牌的候选（`id<0` 的虚拟转化牌、或装备区真实牌）追加为手牌行的 `extra` 克隆节点，`handHeaderText` 因此出现「另有转化候选 N / 另有装备区牌 K」。
- `selected` 同时看 `play.card.id` 与虚拟牌 `subcards`：甘宁【奇袭】点一个虚拟【过河拆桥】候选，手牌行虚拟克隆与真实黑牌子牌同时亮两张；未 armed 的丈八直接点虚拟【杀】克隆甚至三处亮。
- 典韦【强袭】等 `select-cards` / `discard` 的装备区真实候选被克隆进手牌行；底栏原装备槽仍显示原件却不参与高亮/点击，同一实体两处、只亮克隆。
- 可转化的蓝色 `.viewAs` 技能钮只取 `firstViewAsCandidate` 第一个候选，没有「模式进行中」按下态；候选一多（乱击、连环等）用户不知道实际选了哪张。

旧实现下引擎真实子牌从未多选、结算结果正确，缺陷集中在 Web 状态与呈现。phase42（五谷丰登延迟统一发放与公共五谷区）与 phase41 r3（重开短闩/牌桌日志分区/手牌花色角标）已落地并冻结；本 change 在其上做 core B1+B2。

## What Changes

1. **实体牌只在原容器出现一次**：手牌行 `.hand` 只渲染 `human.hand` 真实牌；自己装备只在底栏 `.infobar .slot` 原槽。删除 `HandView.extra/sourceLabel/sourceBadge/faceObject`、虚拟候选背景回退、`.src-badge` 样式与 `selectedVirtualSubcardIds`；`handHeaderText` 只写「手牌 N」。不向对手暗手牌/装备扩权。
2. **新增纯计划层 `src/web/card-plans.ts`**：从当前 `use-card` 真实 `candidates` 的虚拟牌派生 `{candidate, skill, sourceIds, recast}`，不新建/改写任何牌。`viewAsStatus` 由已选实体 id 集合派生 eligible/ matched/ max / 意图；`toggleViewAsPick`、`setViewAsIntent`、`viewAsIntentOptions`、`viewAsBannerText`、`viewAsSourceUniverse`、`instantSubmit` 均为无 DOM 纯函数。虚拟候选只作为横幅里的单枚结果预览与提交引用，不再成为手牌节点。
3. **技能模式入口**：手牌左侧 `.skillbtn.viewAs` 点击进入该技能原位选牌模式，按钮 `aria-pressed=true` 与 `.pressed` 金色按下态；再点同一技能钮 / Esc / 取消钮退出并清预览与选择、不提交不扣牌；Q 与按钮同路；切到另一技能以新模式重新开始。丈八蛇矛保留点自己底栏武器槽进入同一模式（武器槽 `aria-pressed` 与 `.weapon-armed`），再点武器/Esc/取消退出；未点武器时不再出现任何虚拟【杀】候选节点。
4. **三态语义**：`blocked` 压暗降饱和但仍可辨认牌名花色、不可聚焦/不可误触；`eligible` 合法未选静置冷蓝描边+柔光+可点手型、hover 轻上浮；`selected` 已选金色亮框+上浮+✓，仍可点击取消。手牌与底栏装备槽用同一语义（`.c.selectable/.selected/.blocked` 与 `.slot.equip-eligible/.equip-selected/.equip-blocked`）；未参与装备槽保持原样。金色不再兼作「合法未选」；丈八可点入口 `weapon-action` 改冷色。手牌节点可交互时 `role=button`、`tabIndex=0`、Enter/Space 切换、`:focus-visible` 可见；新交互装备槽同为 `role=button`/Tab/Enter/Space，`syncSelf` 重建后恢复焦点；技能钮、意图钮重建后也恢复焦点。
5. **ViewAs 出牌全量走统一状态机**：覆盖奇袭、武圣、龙胆出牌分支、国色、乱击、双雄、断粮、连环、火计、丈八蛇矛，以及借刀/青龙追刀/乱武等 `use-card` 窗口里引擎给出的 ViewAs 候选。单击合法源 toggle；多牌组合首张只需属于某个可完成计划，之后只允许可完成该计划的剩余源；满额未选忽略、已选随时可取消并立即清预览。选满且与引擎某候选子牌集合（顺序无关、不重复）一致时，`play.card` 引用该既有候选，横幅显示「将作为【X】使用（技能）」并沿用现有目标→确认/取消；合法目标唯一时预选（保留 R4 丈八体验），多目标仍手动。右键已选真实牌/确定提交；未选够/取消/意图未定清预览并禁用确定。
6. **同源多意图显式选择**：连环同一张梅花牌同时可「使用【铁索连环】」与「重铸」。进入模式先给出两枚专用分支按钮（未选时都未按下，源牌不可点、不猜意图）；选定后按下态金色，只匹配对应引擎候选；切换意图保留仍合法的已选实体、清掉新意图用不到的、重新匹配并更新预览/目标。重铸匹配带 `recast:true` 的既有候选，确认走 `playAnswer → playPhase → room.recast` 原路径；使用匹配普通候选走 `useCard`。两路径真实结算分别验证。
7. **真实牌成本/弃牌原位（B2）**：`select-cards`、`discard`、`card` 候选里的装备区真实牌改为投影到底栏原槽 `equipStates`，与手牌同一 `toggleDiscardCard`/`pickCard` 状态；手牌与装备可混合选择，张数上限/达上限未选置灰/已选可取消；取消不扣成本、超时托管/forcedFallback/引擎校验不变。强袭（装备区武器/手牌武器）、制衡混合成本真实浏览器回归；离间/悲歌/流离/缔盟/神速②/贯石斧/巧变等共用同一投影与提交路径。
8. **单牌即选规则**：`select-cards min===1 && max===1` 与 `discard purpose==='viewAs' && count===1` 点一张合法原位牌（手牌或自己装备槽）一次即交回候选里的真实 `Card`，无需再点确定；横幅同步写明「点击一张合法的原位牌即提交，无需再点确定；取消则不发动且不扣成本」。**例外保留「已选→确定」**：拼点（`reason==='pindian'` 含非 forced 的主动发起）、火攻展示手牌（`reason==='huoji-reveal'`）。普通弃牌求 1、丈八响应 2 张、贯石斧 2 张、好施 n、缔盟 x、结姻 2、制衡/仁德可变张数继续 toggle+确定。响应 ViewAs（武圣/龙胆/倾国/急救/看破等 `discard(viewAs)`）为原位高亮选源，单源单击即提交；丈八响应 `discard count2 viewAs` 两牌原位 toggle+确定。不新增/删除引擎询问次数。
9. **生命周期与回归**：`viewAs` 状态在 `present/clearPendingUi/submit/beginGame` 清空，`buildView` 只对 `use-card` 启用；旧局由 SessionGate 丢弃；phase42 `grace` 展示/批发放与 phase41 牌桌日志分区、手牌花色角标、重开短闩、选将悬停不动。目标座位选择、`player-chosen/players-chosen/choice/card-chosen` 面板与观星专用面板不重做：突袭仍只选座位。

## Impact

- 新增：`src/web/card-plans.ts`、`tests/web-card-plans.test.ts`、本 change 三个 OpenSpec 工件 + `specs/ui/table-feedback/spec.md`、决策档 `docs/decisions/20261229-Web端技能武器原位选牌统一.md`、真实产品页证据 `tmp/phase43-cardsel/`。
- 修改：`src/web/main.ts`（统一模式状态/投影/点击/提交/横幅/意图）、`src/web/table.ts`（HandView 三态、装备槽交互、焦点保持、技能钮按下态、意图按钮）、`src/web/r4-interactions.ts`（技能钮按下态/入口说明；删除旧单候选/独立丈八状态；丈八入口放宽到有 Spear 候选的 `use-card` 窗口）、`src/web/selection.ts`（删除虚拟子牌高亮 helper）、`src/web/request.ts`（单牌即选横幅与火攻成本口径）、`src/web/style.css`（三态/装备槽/意图钮/按下态/焦点）、主 spec `openspec/specs/ui/table-feedback/spec.md`、`CLAUDE.md`、`docs/bug-log.md`。
- 更新测试：`tests/phase32-ux.test.ts`（旧克隆计数/子牌同步高亮断言改为新正确行为）、`tests/web-r4-interactions.test.ts`（旧 `armWeapon/firstViewAsCandidate/weaponCandidateForPick/...` 断言迁到 `card-plans` 统一状态并保留真实引擎 Spear 回归）。
- 不改：引擎合法候选/结算规则、Agent 协议、AI 策略、卡牌数据、随机流、`public/assets`、参照仓库；无新依赖；不 commit/push/reset/删旧证据。

## Non-Goals / Backlog

- 不做调研 B3：33 条触发/装备技能发动句全面重写、观星/目标面板风格统一、被动武器（方天/青釭/仁王盾等）提示与音效、整套无障碍读屏认证。本批只为单牌即选/原位响应更新必要横幅措辞，并如实列出手牌键盘可达边界（仅可交互节点 role/tabindex；blocked 不聚焦；读屏完整语义未审查）。
- 不改上游版本差异处的规则：强袭按我方 phase31 手牌武器与装备区武器均为真实候选；贯石斧成本按我方 `discardableCards()` 含手牌与全部装备（含武器自身）；青龙偃月刀/方天画戟/雌雄双股剑/麒麟弓等按我方既有 spec 与测试，不照搬上游 Hegemony/旧版实现。
- 不新增/删除任何询问，不改变不资敌 AI、forcedFallback/超时托管、引擎校验；不宣称 86 条技能交互全部审查/验收完成。
