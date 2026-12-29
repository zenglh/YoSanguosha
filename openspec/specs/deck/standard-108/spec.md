# deck/standard-108 Specification

## Purpose
官方标准版三国杀的 108 张游戏牌构成，以及把这些数据具现化为引擎牌实例的规则。它是全部卡牌行为的输入：每张牌的行为（`onUse`/`onEffect`/目标合法性）按 `objectName` 索引，素材与语音也按 `objectName` 取路径。

## Requirements

### Requirement: 牌表组成

牌表 SHALL 由 108 张牌构成：基本牌 53 张、锦囊牌 36 张、装备牌 19 张。每一类内部的牌名张数 SHALL 固定如下——

- 基本牌：杀 30、闪 15、桃 8
- 锦囊牌：过河拆桥 6、顺手牵羊 5、无中生有 4、无懈可击 4、南蛮入侵 3、决斗 3、乐不思蜀 3、借刀杀人 2、五谷丰登 2、闪电 2、桃园结义 1、万箭齐发 1
- 装备牌：诸葛连弩 2、八卦阵 2；雌雄双股剑、寒冰剑、青釭剑、青龙偃月刀、丈八蛇矛、贯石斧、方天画戟、麒麟弓、仁王盾 各 1；+1 马 3（绝影、的卢、爪黄飞电）；-1 马 3（赤兔、大宛、紫骍）

#### Scenario: 按类别计数

- **WHEN** 读取牌表并按类型分组计数
- **THEN** 基本牌 53 张、锦囊牌 36 张、装备牌 19 张，合计 108 张

#### Scenario: 按牌名计数

- **WHEN** 按 `objectName` 分组计数
- **THEN** 每类牌名的张数与上述固定值逐一相符（杀 30、闪 15、桃 8、过河拆桥 6……）

#### Scenario: 按花色计数

- **WHEN** 按花色分组计数
- **THEN** 黑桃、红桃、梅花、方块各 27 张

### Requirement: 每张牌的字段与取值

牌表的每一项 SHALL 含 `objectName`、`name`（中文名）、`suit`、`number`、`type`、`desc`（效果描述）六个字段。`objectName` SHALL 沿用参照仓库 `D:\GitRepository\QSanguosha` 的既有键，不得自创——素材路径与行为索引都依赖它。`suit` 取值 SHALL 为 spade/heart/club/diamond，`number` SHALL 为 1–13（A=1，J=11，Q=12，K=13）。`type` SHALL 属于 basic/trick/equip。

`desc` SHALL 是界面可直接显示的完整效果描述，以官方经典标准版牌面与规则为准，沿用现有术语格式（使用时机 / 使用类型 / 使用目标 / 执行动作 / 作用效果 / 攻击范围 / 技能）。六匹坐骑 SHALL 写明距离修正方向；所有牌型的 `desc` SHALL 为非空字符串（不是 `null`）。

#### Scenario: 字段完整性

- **WHEN** 遍历牌表的每一项
- **THEN** 六个字段均存在；`objectName`/`name`/`suit`/`number`/`type` 非空，`type` 属于 basic/trick/equip，`desc` 为非空字符串（含坐骑）

#### Scenario: 描述文本来源与口径

- **WHEN** 取任意一张牌的 `desc`
- **THEN** 规则事实以官方经典标准版为准（2026-12-28 核对来源、逐项结论与例外见 `docs/decisions/20261228-标准版数据口径与纠错.md`）。参照仓库 `lang/zh_CN/Package/StandardPackage.lua` 的抽取文本只作线索，与官方冲突时不采用；旧文本中【桃】【无中生有】等词条错误、`collateral` 混有生成模板占位、【无懈可击】漏反无懈效果、【方天画戟】漏「锁定技」，均已按官方重写或补正
- **AND** 经 2026-12-28 纠错与复核后，按官方重写或补正的 17 个牌型为：桃 `peach`、无中生有 `ex_nihilo`、闪电 `lightning`、乐不思蜀 `indulgence`、闪 `jink`、杀 `slash`、诸葛连弩 `Crossbow`、方天画戟 `Halberd`、六匹坐骑 `JueYing`/`DiLu`/`ZhuaHuangFeiDian`/`ChiTu`/`DaYuan`/`ZiXing`、五谷丰登 `amazing_grace`、借刀杀人 `collateral`、无懈可击 `nullification`；其余牌型的既有描述经核对与官方一致或措辞可接受，不改
- **AND** 同一 `objectName` 的所有实体 SHALL 共用完全一致的 `desc`；全牌表 SHALL NOT 残留 `An`/`Bn` 或「（n为目标角色的序号）」等模板占位
- **AND** 六匹坐骑 SHALL 非空并写清方向：+1 防御马（绝影 `JueYing`、的卢 `DiLu`、爪黄飞电 `ZhuaHuangFeiDian`）写「其他角色计算与你的距离时，始终+1」；-1 进攻马（赤兔 `ChiTu`、大宛 `DaYuan`、紫骍 `ZiXing`）写「你计算与其他角色的距离时，始终-1」
- **AND** 青龙偃月刀 `Blade` 与方天画戟 `Halberd` 的描述**不取参照仓库**——仓库里这两张只有国战版文本（含「明置武将牌」「势力各不相同」等机制），须用官方标准版文本：
  - `Blade`：当你使用的【杀】被目标角色使用的【闪】抵消时，你可以再对其使用一张【杀】。
  - `Halberd`：锁定技，当你使用【杀】时，若你使用的【杀】是你最后的手牌，此【杀】额定目标数上限+2。

#### Scenario: objectName 取自参照仓库

- **WHEN** 取任意一张牌，用它的 `objectName` 去拼素材路径 `image/card/<objectName>.png`
- **THEN** 该文件在参照仓库中存在（例外：见下方「青龙偃月刀与方天画戟」场景）

#### Scenario: 青龙偃月刀与方天画戟

- **WHEN** 取青龙偃月刀或方天画戟这两项
- **THEN** `objectName` 分别为 `Blade` 与 `Halberd`，且素材存在于参照仓库的 `image/card/Blade.png` 与 `image/card/Halberd.png`
- **AND** 已知它们的代码行为不在 `standard-equips.cpp` 而在 `strategic-advantage.cpp`，后续实现按此定位

#### Scenario: 同花色同点数可有多张

- **WHEN** 取红桃 Q 或方块 Q 或黑桃 2 或梅花 2
- **THEN** 该位置有 3 张牌（2 张常规 + 1 张 EX 牌），牌表如实包含，不去重

### Requirement: 具现化并分配唯一 id

把牌表具现化为牌实例时，每张实例 SHALL 获得全牌堆唯一的 `id`，且实例的 `suit`/`number`/`type`/`objectName` SHALL 与牌表条目一致。同一张牌（同 `objectName` 同花色同点数）的多份实例 SHALL 拥有各自独立的 `id`。

#### Scenario: id 全局唯一

- **WHEN** 具现化整副 108 张牌
- **THEN** 108 个 `id` 互不相同

#### Scenario: 实例字段与表一致

- **WHEN** 取具现化后的任一实例，与它来源的牌表条目比较
- **THEN** `objectName`、`suit`、`number`、`type` 四项完全一致

#### Scenario: 重复牌各占一个 id

- **WHEN** 取两张「杀」实例（牌表中有 30 张杀）
- **THEN** 它们的 `objectName` 相同而 `id` 不同，且两张都存在于牌堆中

### Requirement: 排除军争篇与国战专属牌

牌表 SHALL 不含军争篇与国战专属的牌，即使参照仓库把它们与标准牌注册在同一批文件里。排除清单：火杀 `fire_slash`、雷杀 `thunder_slash`、酒 `analeptic`、火攻 `fire_attack`、铁索连环 `iron_chain`、兵粮寸断 `supply_shortage`、朱雀羽扇 `Fan`、三尖两刃刀 `Triblade`、藤甲 `Vine`、白银狮子 `SilverLion`、以逸待劳 `await_exhausted`、知己知彼 `known_both`、远交近攻 `befriend_attacking`、国战版无懈可击 `heg_nullification`、吴六剑 `SixSwords`。同时，寒冰剑 `IceSword` 与仁王盾 `RenwangShield` 属于标准版内含的 EX 牌，SHALL 保留在牌表内。

#### Scenario: 无军争与国战牌

- **WHEN** 在牌表中查找上述任一排除项的 `objectName`
- **THEN** 查找结果为空

#### Scenario: EX 牌必须在内

- **WHEN** 在牌表中查找 `IceSword`、`RenwangShield`、以及红桃 Q 的 `lightning`、方块 Q 的 `nullification`
- **THEN** 四项均存在，且这四张是标准版 108 张之内的牌，不是额外追加
