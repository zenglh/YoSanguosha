# Spec Delta

## MODIFIED Requirements

### Requirement: 五谷丰登

五谷丰登 SHALL 以**全体存活角色**（含使用者自己）为目标。使用这张牌时 SHALL 先从牌堆顶取出**等于在场存活角色数**的牌一次性公开（`CardsRevealed`，reason=`amazing_grace`）；亮牌数在此时按存活数固定，之后的无懈、禁止或目标失效 SHALL NOT 改变已亮出的张数。牌堆顶不足时 SHALL 沿用 `takeFromDrawPile/drawOne` 的既有洗回弃牌堆与确定性随机流补足，两堆皆空时只亮出实际能取到的张数且不得崩溃。

结算 SHALL 按行动顺序对每个**实际生效**的目标逐个询问「从当前剩余亮牌中选一张」：被无懈抵消的目标 SHALL 跳过；轮到某目标时只剩一张则 SHALL 不询问直接选它；其余每次必须选一张且候选为当前剩余全部亮牌；选中后只从剩余候选移出并记录 `{chooser, card}`，同时发 `AmazingGracePicked {player, card}`。**全部目标选完之前 SHALL NOT 将任何被选牌放入任何角色手牌、SHALL NOT 改变任何角色手牌、SHALL NOT 发出该牌的 `CardsObtained`。**

全部目标结算完（正常尾或中途异常的统一收尾）SHALL 按选牌顺序把已记录的牌真实移交给各选牌者（`obtainCard`，`GetCard`，`skillName='amazing_grace'`），并在实际移动时逐人发 `CardsObtained`；随后尚未被选走的亮牌 SHALL 发 `PoolLeftover` 并进入弃牌堆；最后发 `AmazingGraceFinished` 表示整批完成。收尾 SHALL 幂等：正常路径与异常 `finally` 重入不得重复发放或重复 Finished。中途异常时已成功记录的选牌 SHALL 仍发给已选者，未选牌 SHALL 全部弃置，不丢牌不复制；目标预校验在亮牌/选牌前抛错时无已选记录，finally SHALL 将已取出的亮牌全部弃置并 Finished。

本口径是 owner 2026-12-29 在 item 84 明选的产品决定：**有意偏离官方与上游 QSanguosha 的「逐人选中立即获得」中间时点**（上游 `AmazingGrace::onEffect → Room::takeAG` 当场 `addCard`）。最终归属、余牌归属、洗回/随机消费与旧规则完全一致；AI/HumanAgent 协议与 AI 选牌偏好不变。依据见 `docs/decisions/20261229-五谷丰登延迟统一发放与公共五谷区.md`。

#### Scenario: 取牌张数与一次公开

- **WHEN** 场上有 4 名存活角色（含使用者、无论是否有人日后被无懈）时使用五谷丰登
- **THEN** `onUse` 从牌堆顶取出 4 张，`CardUsed` 之后、任何选牌询问之前发一次 `CardsRevealed` 带全部 4 张，此刻所有角色手牌未变

#### Scenario: 逐人选牌只是记录，手牌不提前变化

- **WHEN** 5 名存活角色依次结算且均未被无懈
- **THEN** 依次询问 P0..P3（可见张数 5/4/3/2），P4 剩 1 张不问直接选；每选一张发一条 `AmazingGracePicked`（含自动的 P4），每次 `AmazingGracePicked` 时五人手牌均保持初始未增加；全部 Picked 之后才出现该五谷的 `CardsObtained`（5 条，各选牌者得自己选的那张）

#### Scenario: 每张只会被选一次

- **WHEN** 某目标选走剩余候选中的一张
- **THEN** 下一目标的 `CardChosenAsked.visible` 不再包含它，之后任何人不能再选它；最终每张至多归属一人

#### Scenario: 无懈跳过与余牌

- **WHEN** 4 人局中 P1 的无懈抵消了五谷对 P0 的效果
- **THEN** 亮牌数仍为 4；不询问 P0、不为其发 Picked；P1/P2/P3 各选一张并 Picked；统一发放 3 条 `CardsObtained` 给 P1/P2/P3，剩 1 张 `PoolLeftover` 后进弃牌堆，再 `AmazingGraceFinished`；双无懈互抵恢复时被恢复目标照常参与

#### Scenario: 只有一张且不可拒绝时直接给

- **WHEN** 轮到某目标取牌时只剩一张（含 1v1 的第二人、8 人局最后一人）
- **THEN** 不询问该目标、不产生其 `CardChosenAsked`，但直接记录并发出其 `AmazingGracePicked`，牌仍在统一发放时才入其手牌

#### Scenario: 牌堆不足和两堆皆空

- **WHEN** 5 人局牌堆顶只有 2 张、弃牌堆有 3 张；或 4 人局两堆合计只有 1 张
- **THEN** 前者沿用原 `drawOne` 洗回 1 次并一次亮出 5 张（顺序与旧随机流一致），最终统一发 5 张；后者只亮 1 张，首位自动记录/获得，其余无牌者不询问不崩溃，仍 Finished

#### Scenario: 余牌与五谷自身

- **WHEN** 全部目标结算完仍有未选亮牌或全部取完
- **THEN** 未被选的牌在已选牌统一发放之后发 `PoolLeftover` 并进弃牌堆，五谷自身照旧进弃牌堆；全部取完则无 PoolLeftover

#### Scenario: 异常路径仍统一发放且不重发

- **WHEN** 3 人局中 P0 已合法选牌记录后 P1 返回不在候选里的牌使询问抛错
- **THEN** `useCard` 拒绝该 Promise 的收尾中，P0 的记录仍真实发给 P0（1 条 CardsObtained、手牌 1 张），其余 2 张亮牌 PoolLeftover 后进弃牌，Finished 恰一条；P0 不会得到两张；目标预校验在亮牌前抛错时无 Picked/Obtained，已取出亮牌全弃并 Finished

#### Scenario: 同种子最终归属不漂移

- **WHEN** 同一初始牌堆/应答次序分别按新旧中间时点结算
- **THEN** 亮牌顺序、询问顺序、每次可见集合、每人最终手牌、余牌弃置、洗回次数与消费的随机流相同；变化仅在真实入手/`CardsObtained` 相对后续选牌的时点

#### Scenario: 不误触失去牌/卖血技能

- **WHEN** 场上有陆逊（连营）或孙尚香（枭姬）参与五谷并最终获得牌
- **THEN** 延迟记录及统一发放抽牌堆→手牌的移动不触发「失去最后手牌/失去装备」类技能，不出现额外摸牌或技能询问
