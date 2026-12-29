# round1-data — 108 张牌表数据对抗式审查（只读）

审查对象：`src/data/cards.json`、`openspec/changes/phase01-add-standard-108-deck/card-list.md`、`card-fields.md`、`specs/deck/standard-108/spec.md`

## 结论

**cards.json 的数据未发现可证伪之处。** 位置表、计数、中文名↔objectName、desc、排除清单、EX 牌、素材路径全部通过，且与**两个相互独立的外部来源**逐张一致。仅发现 3 处**低严重级**的文档口径问题（非数据错误）。

## 发现清单

openspec/changes/phase01-add-standard-108-deck/specs/deck/standard-108/spec.md:46: 低: 该行称描述取自已「基本牌、锦囊牌与 30 张装备牌」，但装备牌只有 19 张（其中 6 张坐骑 desc 为空、非仓库来源），「30」实为「32 个牌型 − Blade − Halberd」，与「装备牌」对不上。. 改为「基本牌、锦囊牌及其余 24 个有描述文本的牌型（32 个 objectName 去掉 6 张坐骑与 Blade/Halberd）」，与 card-fields.md 的口径统一。

openspec/changes/phase01-add-standard-108-deck/card-fields.md:17: 低: 「描述文本…取自…`:key` 词条…已实测抽取：32 个键全部命中、0 缺失」——`:key`（描述）词条实际只有 26 个命中（6 张坐骑在参照仓库无 `:key`），32 是 `["key"]`（牌名词条）的命中数；此处把「牌名词条 32」与「描述词条」混为一谈。. 拆开写：牌名词条 32/32 命中；`:key` 描述词条 26/32（6 张坐骑无），Blade/Halberd 的描述另取官方文本。

openspec/changes/phase01-add-standard-108-deck/specs/deck/standard-108/spec.md:46-47: 低: 「描述文本来源与口径」场景断言锦囊牌 desc 直接取自参照仓库 `:objectName` 词条，但 `collateral`（借刀杀人）的 desc 经过去重改写（card-fields.md:40 已记录该偏离），spec 未记录，导致 spec 与实现的字面不一致。. 在该场景补一句例外说明（与 card-fields.md:40 同口径），或把「取自仓库」改为「取自仓库（collateral 除外，见 card-fields.md）」。

## 我实际执行的核对与结果

### 1. 逐张位置（card-list.md ↔ cards.json）
脚本按「花色+点数 → objectName 多重集」解析双方（含 A→1/J→11/Q→12/K→13）后逐键比对：**52 个位置键全部一致，0 处差异**。

### 2. 计数
- 总数 108；类型 basic 53 / trick 36 / equip 19；花色 spade/heart/club/diamond 各 27。
- 牌名计数逐项相符：杀 30、闪 15、桃 8、过河拆桥 6、顺手牵羊 5、无中生有 4、无懈可击 4、南蛮入侵 3、决斗 3、乐不思蜀 3、借刀杀人 2、五谷丰登 2、闪电 2、桃园结义 1、万箭齐发 1、诸葛连弩 2、八卦阵 2、其余装备各 1、+1 马 3、-1 马 3。distinct objectName = 32。
- 每个「花色+点数」键恰好 2 张，4 个 EX 键 3 张（♠2/♥Q/♣2/♦Q），52×2+4=108。

### 3. 中文名 ↔ objectName
用参照仓库 `lang/zh_CN/Package/*.lua` 的 `["objectName"]` 词条逐一比对 32 个键：**0 处不一致**（`ZiXing`=紫骍、`DiLu`=的卢、`KylinBow`=麒麟弓、`ZhuaHuangFeiDian`=爪黄飞电 均正确）。另用独立构造的「wiki 中文名→objectName」映射反查，亦全通过。

### 4. objectName 存在于参照仓库
32 个 `image/card/<objectName>.png` 全部存在（PascalCase，与实际文件名完全一致）。
`image/big-card/` 核实：确实大小写混用——`axe/spear/chitu/dayuan/dilu/jueying/zhuahuangfeidian/zixing`（8 个）为全小写，直拼会取错；`Blade`、`Halberd` **确实无大图**（大小写都试过）。card-fields.md:94-101 结论属实（其表格仅列举 Crossbow/IceSword 为大写示例，DoubleSword/EightDiagram/KylinBow/QinggangSword/RenwangShield 亦为大写，属举例不全，非错误）。

### 5. desc
- 6 张坐骑 `desc === ""`（空串）；其余 102 张非空、格式为官方术语格式。
- 逐张与参照仓库 `:objectName` 词条（去类别前缀后）比对：仅 4 处不同，全部为已记录/应然的偏离：`Blade`、`Halberd`（仓库只有国战文本，cards.json 用官方文本）、`collateral`（去重改写，card-fields.md:40）。
- `Blade`/`Halberd` 的 desc 确认**不含**「明置武将牌」「势力各不相同」「未确定势力」任一机制词。

### 6. 排除清单
15 个 objectName（fire_slash、thunder_slash、analeptic、fire_attack、iron_chain、supply_shortage、Fan、Triblade、Vine、SilverLion、await_exhausted、known_both、befriend_attacking、heg_nullification、SixSwords）在表内**一个都查不到**；且这 15 个键在参照仓库真实存在（确认它们是被正确排除的真键，非臆造）。

### 7. EX 牌
♠2 `IceSword`、♣2 `RenwangShield`、♥Q `lightning`、♦Q `nullification` 各恰 1 处，均在 108 之内。

### 8. 参照仓库交叉印证（`standard-equips.cpp:725-737`、C++ 构造参数）
- 六马：`DefensiveHorse` ♠5=`JueYing`、♣5=`DiLu`、♥K=`ZhuaHuangFeiDian`（+1）；`OffensiveHorse` ♥5=`ChiTu`、♠K=`DaYuan`、♦K=`ZiXing`（-1）。**与 cards.json 六马位置完全一致**；且证实 `DefensiveHorse`=+1 马（命名与直觉相反）。
- 武器范围 `Weapon(suit,number,range)`：Crossbow 1、DoubleSword 2、QinggangSword 2、Spear 3、Axe 3、KylinBow 5、IceSword 2；Blade/Halberd 在 `strategic-advantage.cpp`。**与 cards.json desc 内的攻击范围一致**。

### 9. 两个独立外部来源逐张比对（关键）
- 来源 A：biligame「标准包卡牌」wikitext（`api.php?action=parse`，直连可取，HTTP 200）。解析 108 张，按「花色+点数→牌名」比对：**0 处差异**。
- 来源 B：萌娘百科「三国杀/牌堆结构」标准版+EX 表（`zh.moegirl.org.cn`，HTTP 200）。这是一个与 A 不同编辑者/不同站点的独立来源，能排除「cards.json 与 biligame 共有同一错误」的风险。解析出 108 张、各花色 27 张，剔除军争篇行后逐张比对：**0 处差异**。

## 排除可证伪性的手段小结
- 位置类错误（两张同花色点数互换）：用「多重集」比对而非计数比对，且被两个独立来源各证一次。
- 计数对但内容错：按 objectName / name 双维度分组计数 + 每位置基数校验。
- 键对名错：32 键逐一对照参照仓库牌名词条。
- 臆造键 / 素材断裂：32 个 `image/card/*.png` 存在性直接验文件系统。
- 国战文本污染：对 Blade/Halberd 做禁用词扫描。
- 来源共错：引入第三方站点（萌娘百科）二次独立比对。

## 未能覆盖的
- 未核官方纸质实物牌/攻略本；若两个网站与 wiki 源头一起错，本审查发现不了（但三方一致 + 计数自洽，风险很低）。
