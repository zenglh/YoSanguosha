# 官方标准版 108 张牌表草案

本文件是 `src/data/cards.json` 的草案，**供人工复核**。逐张列出：中文名 + 参照仓库 `objectName`（后者是代码与素材的键，不得自创）。

## 核对记录

- 类别计数：基本牌 **53**（杀 30 + 闪 15 + 桃 8）、锦囊牌 **36**、装备牌 **19**，合计 **108**。已逐张数过，与官方口径一致。
- 花色计数：黑桃 27、红桃 27、梅花 27、方块 27，合计 108。每个花色为 A–K 各 2 张（26 张）+ 1 张 EX 牌。
- 牌名计数（锦囊 36）：过河拆桥 6、顺手牵羊 5、无中生有 4、无懈可击 4、南蛮入侵 3、决斗 3、乐不思蜀 3、借刀杀人 2、五谷丰登 2、闪电 2、桃园结义 1、万箭齐发 1。
- 牌名计数（装备 19）：诸葛连弩 2、八卦阵 2；雌雄双股剑、寒冰剑、青釭剑、青龙偃月刀、丈八蛇矛、贯石斧、方天画戟、麒麟弓 各 1；仁王盾 1；+1 马 3（绝影、的卢、爪黄飞电）；-1 马 3（赤兔、大宛、紫骍）。
- **4 张 EX 牌含在 108 张之内**，不是额外的第 109–112 张：黑桃 2 寒冰剑、梅花 2 仁王盾、红桃 Q 闪电、方块 Q 无懈可击。
- **逐张机械比对已完成**：与 biligame 三国杀 Wiki「标准包卡牌」页（经 MediaWiki API 取原始 wikitext，非渲染 HTML）做了程序化比对。双方各解析出 108 张，花色分布各 27 张，**逐张 0 处差异**。比对口径是「花色 + 点数 → 牌名集合」，因此任何一张牌的位置错置都会被抓出。该页开头亦自述「共108张牌，每种花色各27张，每种花色中各有1张ex牌」。
- 仍未核对的是**官方实物牌**（攻略本 / 说明书）。wiki 若有错，比对结果会跟着错——但相比此前「单一网络转述」，现在是一个结构化牌表页 + 自洽计数双重印证。
- 比对脚本为一次性核对工具，未入库（比的是本文件与抓取的 wikitext，不是可重复的构建步骤）。

## 黑桃（27 张）

| 点数 | 牌 |
|---|---|
| A | 决斗 `duel`、闪电 `lightning` |
| 2 | 雌雄双股剑 `DoubleSword`、八卦阵 `EightDiagram`、**EX** 寒冰剑 `IceSword` |
| 3 | 过河拆桥 `dismantlement`、顺手牵羊 `snatch` |
| 4 | 过河拆桥 `dismantlement`、顺手牵羊 `snatch` |
| 5 | 青龙偃月刀 `Blade`、绝影 `JueYing`（+1 马） |
| 6 | 乐不思蜀 `indulgence`、青釭剑 `QinggangSword` |
| 7 | 杀 `slash`、南蛮入侵 `savage_assault` |
| 8 | 杀 `slash`、杀 `slash` |
| 9 | 杀 `slash`、杀 `slash` |
| 10 | 杀 `slash`、杀 `slash` |
| J | 顺手牵羊 `snatch`、无懈可击 `nullification` |
| Q | 过河拆桥 `dismantlement`、丈八蛇矛 `Spear` |
| K | 南蛮入侵 `savage_assault`、大宛 `DaYuan`（-1 马） |

## 红桃（27 张）

| 点数 | 牌 |
|---|---|
| A | 桃园结义 `god_salvation`、万箭齐发 `archery_attack` |
| 2 | 闪 `jink`、闪 `jink` |
| 3 | 桃 `peach`、五谷丰登 `amazing_grace` |
| 4 | 桃 `peach`、五谷丰登 `amazing_grace` |
| 5 | 麒麟弓 `KylinBow`、赤兔 `ChiTu`（-1 马） |
| 6 | 桃 `peach`、乐不思蜀 `indulgence` |
| 7 | 桃 `peach`、无中生有 `ex_nihilo` |
| 8 | 桃 `peach`、无中生有 `ex_nihilo` |
| 9 | 桃 `peach`、无中生有 `ex_nihilo` |
| 10 | 杀 `slash`、杀 `slash` |
| J | 杀 `slash`、无中生有 `ex_nihilo` |
| Q | 桃 `peach`、过河拆桥 `dismantlement`、**EX** 闪电 `lightning` |
| K | 闪 `jink`、爪黄飞电 `ZhuaHuangFeiDian`（+1 马） |

## 梅花（27 张）

| 点数 | 牌 |
|---|---|
| A | 决斗 `duel`、诸葛连弩 `Crossbow` |
| 2 | 杀 `slash`、八卦阵 `EightDiagram`、**EX** 仁王盾 `RenwangShield` |
| 3 | 杀 `slash`、过河拆桥 `dismantlement` |
| 4 | 杀 `slash`、过河拆桥 `dismantlement` |
| 5 | 杀 `slash`、的卢 `DiLu`（+1 马） |
| 6 | 杀 `slash`、乐不思蜀 `indulgence` |
| 7 | 杀 `slash`、南蛮入侵 `savage_assault` |
| 8 | 杀 `slash`、杀 `slash` |
| 9 | 杀 `slash`、杀 `slash` |
| 10 | 杀 `slash`、杀 `slash` |
| J | 杀 `slash`、杀 `slash` |
| Q | 借刀杀人 `collateral`、无懈可击 `nullification` |
| K | 借刀杀人 `collateral`、无懈可击 `nullification` |

## 方块（27 张）

| 点数 | 牌 |
|---|---|
| A | 诸葛连弩 `Crossbow`、决斗 `duel` |
| 2 | 闪 `jink`、闪 `jink` |
| 3 | 闪 `jink`、顺手牵羊 `snatch` |
| 4 | 闪 `jink`、顺手牵羊 `snatch` |
| 5 | 闪 `jink`、贯石斧 `Axe` |
| 6 | 杀 `slash`、闪 `jink` |
| 7 | 杀 `slash`、闪 `jink` |
| 8 | 杀 `slash`、闪 `jink` |
| 9 | 杀 `slash`、闪 `jink` |
| 10 | 杀 `slash`、闪 `jink` |
| J | 闪 `jink`、闪 `jink` |
| Q | 桃 `peach`、方天画戟 `Halberd`、**EX** 无懈可击 `nullification` |
| K | 杀 `slash`、紫骍 `ZiXing`（-1 马） |

## 明确排除（不属于官方标准版 108 张）

军争篇：火杀 `fire_slash`、雷杀 `thunder_slash`、酒 `analeptic`、火攻 `fire_attack`、铁索连环 `iron_chain`、兵粮寸断 `supply_shortage`、朱雀羽扇 `Fan`、三尖两刃刀 `Triblade`、藤甲 `Vine`、白银狮子 `SilverLion`。

国战专属：以逸待劳 `await_exhausted`、知己知彼 `known_both`、远交近攻 `befriend_attacking`、国战版无懈可击 `heg_nullification`、吴六剑 `SixSwords`。

## objectName 来源与素材位置

| 类别 | 参照仓库位置 |
|---|---|
| 基本牌 | `src/package/standard-basics.cpp:27`（`slash`）、`:401`（`jink`）、`:414`（`peach`） |
| 锦囊牌 | `src/package/standard-tricks.cpp`：`amazing_grace:33`、`god_salvation:84`、`savage_assault:105`、`archery_attack:129`、`collateral:152`、`nullification:253`、`ex_nihilo:280`、`duel:302`、`snatch:420`、`dismantlement:558`、`indulgence:1216`、`lightning:1343` |
| 武器/防具 | `src/package/standard-equips.cpp`：`Crossbow:31`、`DoubleSword:88`、`QinggangSword:129`、`Spear:166`、`Axe:218`、`KylinBow:262`、`EightDiagram:337`、`IceSword:372`、`RenwangShield:408` |
| 青龙偃月刀、方天画戟 | **不在** `standard-equips.cpp`，在 `src/package/strategic-advantage.cpp:28`（`Blade`）、`:92`（`Halberd`） |
| 六匹马 | `src/package/standard-equips.cpp:725-737`（`JueYing`/`DiLu`/`ZhuaHuangFeiDian` 为 +1；`ChiTu`/`DaYuan`/`ZiXing` 为 -1） |

素材：`image/card/<objectName>.png`、`audio/card/{male,female}/<objectName>.ogg`。

⚠ **`image/big-card/` 不能直拼 `<objectName>.png`**：目录内大小写混用（8 个全小写），且 `Blade`/`Halberd` 无大图。映射约定见 `card-fields.md` 的「素材路径」节——那里是权威。

## 来源链接

- [标准包卡牌 - 三国杀 WIKI（bilibili）](https://wiki.biligame.com/sgs/%E6%A0%87%E5%87%86%E5%8C%85%E5%8D%A1%E7%89%8C)
- [标准版游戏牌列表 - 三国杀 Wiki（Fandom）](https://sanguosha.fandom.com/zh/wiki/%E6%A0%87%E5%87%86%E7%89%88%E6%B8%B8%E6%88%8F%E7%89%8C%E5%88%97%E8%A1%A8?variant=zh-hans)
- [三国杀标准版 - 维基百科](https://zh.wikipedia.org/zh-cn/%E4%B8%89%E5%9C%8B%E6%AE%BA%E6%A8%99%E6%BA%96%E7%89%88)
- [三国杀/牌堆结构 - 萌娘百科](https://moegirl.uk/%E4%B8%89%E5%9B%BD%E6%9D%80/%E7%89%8C%E5%A0%86%E7%BB%93%E6%9E%84)
- [三国杀标准版牌明细（9game 转述）](https://www.9game.cn/yuanshen/6869311.html)
- 官方《三国杀（标准版）官方攻略本》，北京游卡桌游文化发展有限公司编，东方出版社
