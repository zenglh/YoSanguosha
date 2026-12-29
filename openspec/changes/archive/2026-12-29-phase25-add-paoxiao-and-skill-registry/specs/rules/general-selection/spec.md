# Spec Delta

## Purpose

定义武将元数据、选将流程、选将落地的规则增量。当前（2026-12-29 批次8交付后）与主 spec `openspec/specs/rules/general-selection/spec.md` 逐字对齐：`skills.json` 85 条 = 7 主公技 + 78 一般 key；`generals.json` 一般技能引用 79 次（mashu复用），51 将全部绑定一般 skills、0 白板（无「不设一般 skills」武将）；7 将设 lordSkill（曹操hujia、曹丕songwei、刘备jijiang、刘禅ruoyu、孙权jiuyuan、袁绍xueyi、张角huangtian）；候选池全部51将随机抽取、不设主公白名单，5–8人主公5其他4，1v1双方各5。批次7已正式通过（R-final-b6b7最终复审核销）；批次8-r2经R-gx-guanxing GX定向复核正式通过；张飞+批1/2a/2b+批3-r2+批4-r4+批5-r2+批6-r2+批次7+批次8-r2 正式过审审查口径86条，全部通过；DL-03断粮AI残余R1一般记录并由owner接受为简单AI身份边界、非阻断保留，不称完全关闭（见总览）。

## MODIFIED Requirements

### Requirement: 武将元数据

每个武将 SHALL 有字段：`objectName`（全局唯一拼音 key）、`name`、`kingdom`、`maxHp`、`gender`；可选 `lordSkill`（主公技 key，仅 7 人有，名单见「只有七个武将有主公技」场景）与 `skills`（已实装一般技能 key 数组；当前 51 将全部绑定，完整清单以数据与主 spec 为准）。`skills` SHALL 只列已实装并绑定技能，SHALL NOT 为白板武将写空数组或未实现技能名。

武将池 SHALL 为 **51 将** = 身份局经典标准 25 将 + 神话再临风火林山 26 人（风 7 含张角、火 8、林 7、山 4）；9 名国战标准版新增将 SHALL NOT 在池内（名单见场景），于吉、董卓、邓艾、姜维、孙策、左慈 SHALL NOT 补入。文档 SHALL NOT 称这 51 人为官方身份局标准版名单。经典标准 25 将 `maxHp` SHALL 取身份局经典体力：关羽、吕布均为 4。

#### Scenario: 四国 14/14/14/9，共 51

- **WHEN** 按势力统计武将表
- **THEN** 魏 14、蜀 14、吴 14、群 9，总数 51（经典标准 25 + 风火林山 26，不是官方身份局标准版名单）

#### Scenario: 被删的 9 名国战新增将不存在

- **WHEN** 遍历 `generals.json` 并按 `objectName` 查找 `yuejin`、`ganfuren`、`dingfeng`、`mateng`、`kongrong`、`jiling`、`tianfeng`、`panfeng`、`zoushi`
- **THEN** 九人都不在将池里；张角 `zhangjiao`（风包）仍保留

#### Scenario: key 不重复

- **WHEN** 遍历武将表
- **THEN** 每个 `objectName` 只出现一次

#### Scenario: 字段取值合法

- **WHEN** 遍历武将表
- **THEN** 势力是四个取值之一、性别是两个取值之一、体力上限是正整数

#### Scenario: 经典标准 25 将属性按官方身份局口径

- **WHEN** 读取 `generals.json` 中属于身份局经典标准版的 25 名武将
- **THEN** 25 人全部仍在池里且势力、性别、体力上限与官方经典标准版一致；关羽 `guanyu` 与吕布 `lvbu` 的 `maxHp` 为 4（不取国战 2.5 阴阳鱼折算的 5），且两人没有 `lordSkill`

#### Scenario: 只有七个武将有主公技

- **WHEN** 遍历武将表
- **THEN** 恰好 7 个武将的 `lordSkill` 非空：曹操 `hujia`、曹丕 `songwei`、刘备 `jijiang`、刘禅 `ruoyu`、孙权 `jiuyuan`、袁绍 `xueyi`、张角 `huangtian`（魏 2：曹操/曹丕；蜀 2：刘备/刘禅；吴 1：孙权；群 2：张角/袁绍）；其余 44 将无 `lordSkill`，且仅主公身份授予；曹丕、刘禅同时有一般技能绑定

#### Scenario: 只有已实装技能写进 skills

- **WHEN** 检查每个武将的 `skills` 字段
- **THEN** 已实装一般技能的 **51 将全部设 `skills`**（曹操[jianxiong]、司马懿[fankui,guicai]、夏侯惇[ganglie]、张辽[tuxi]、许褚[luoyi]、郭嘉[tiandu,yiji]、甄姬[luoshen,qingguo]、夏侯渊[shensu]、张郃[qiaobian]、徐晃[duanliang]、曹仁[jushou]、典韦[qiangxi]、荀彧[jieming,quhu]、曹丕[xingshang,fangzhu]、刘备[rende]、关羽[wusheng]、张飞[paoxiao]、诸葛亮[kongcheng,guanxing]、赵云[longdan]、马超[mashu,tieqi]、黄月英[qicai,jizhi]、黄忠[liegong]、魏延[kuanggu]、庞统[lianhuan,niepan]、卧龙诸葛亮[bazhen,kanpo,huoji]、刘禅[xiangle,fangquan]、孟获[huoshou,zaiqi]、祝融[juxiang,lieren]、孙权[zhiheng]、甘宁[qixi]、吕蒙[keji]、黄盖[kurou]、周瑜[yingzi,fanjian]、大乔[guose,liuli]、陆逊[qianxun,lianying]、孙尚香[xiaoji,jieyin]、孙坚[yinghun]、小乔[hongyan,tianxiang]、太史慈[tianyi]、周泰[buqu]、鲁肃[haoshi,dimeng]、张昭＆张纮[zhijian,guzheng]、华佗[jijiu,qingnang]、吕布[wushuang]、貂蝉[biyue,lijian]、袁绍[luanji]、颜良＆文丑[shuangxiong]、贾诩[weimu,wansha,luanwu]、庞德[mashu,mengjin]、张角[leiji,guidao]、蔡文姬[beige,duanchang]）；**不设一般 `skills` 的武将为 0（无白板）**；每个列出的 key 都在 `src/data/skills.json` 有中文名与官方经典描述。数据口径截至 2026-12-29 批次8交付后：`skills.json` 85 条 = 7 主公技 + 78 一般技能 key；`generals.json` 一般技能引用 79 次（`mashu` 被马超与庞德共用），去重 78 一般 key + 7 主公技 = 85 条。

### Requirement: 选将流程

选将 SHALL 主公先选，其余按座位顺序依次选。候选张数 SHALL 为：主公 5、其他角色 4；2 人局双方各 5。候选池 SHALL 为全部 51 将；SHALL NOT 设主公候选白名单或按势力、技能缩池。候选 SHALL 从尚未被选走的武将里取，取候选与洗牌 SHALL 走 `room.rng`，被选走的 SHALL NOT 再出现在后面候选里。无候选可发 SHALL 抛错，SHALL NOT 静默空候选（51 将 ≥ 8 人，实际走不到）。

> 候选档位是本项目口径（无权威来源可引；见 `docs/decisions/20261228-修订后M0的1v1人机验收口径.md`）；将池 2026-12-28 晚由 60 精简为 51（见 `docs/decisions/20261228-武将池精简与马超技能.md`）。

#### Scenario: 主公先选

- **WHEN** 开始选将
- **THEN** 第一个被问的是主公，他的候选有 5 张

#### Scenario: 其余角色各 4 张

- **WHEN** 5–8 人局主公选完之后轮到其他角色
- **THEN** 每人被问到时选有 4 张

#### Scenario: 2 人局双方各 5 张

- **WHEN** 2 人局开始选将
- **THEN** 主公与另一名角色的候选都是 5 张，且互不重复

#### Scenario: 候选只来自 51 将

- **WHEN** 用多个种子各开一局并收集全部候选
- **THEN** 每个候选都是 51 将之一、每名候选者 5 张互不重复；被删的 9 人从不出现

#### Scenario: 选走的不再出现

- **WHEN** 某个武将已被前面的角色选走
- **THEN** 它不出现在后面任何人的候选里

#### Scenario: 同种子选将结果一致

- **WHEN** 用同一个种子建两局、跑一遍选将
- **THEN** 两次每个角色拿到的候选与最终选中的武将都相同

#### Scenario: 人比武将多

- **WHEN** 场上角色数乘以候选数超过剩余武将数
- **THEN** 候选按剩余量给（每人至少 1 张），且最终每个人都能选到一个

### Requirement: 选将落地

选定之后 SHALL 把武将的属性写到角色身上：武将 key、**势力**、**性别**、**体力上限**（当前体力同时设为新的上限）。若该角色是**主公**，SHALL 在体力上限确定之后再加上主公的那 1 点加成。随后 SHALL 按下发规则授予技能：`lordSkill` 只在角色身份是主公时由 `grantLordSkill` 授予（phase17）；`skills` 数组里的已实装一般武将技能 SHALL 不看身份授予给选中该武将的角色（人类与 AI 相同），已有同名技能不重复授予，遇到未在引擎技能注册表实现的 key SHALL 抛错而不是静默给空技能。没有 `skills` 的武将 SHALL NOT 获得任何一般技能。

#### Scenario: 属性落位

- **WHEN** 一个角色选中了某个势力、性别与体力上限都明确的武将
- **THEN** 他的势力、性别、体力上限、当前体力都与该武将一致，且武将 key 被记下

#### Scenario: 主公多 1 点

- **WHEN** 主公选中一个体力上限 4 的武将
- **THEN** 他的体力上限是 5、当前体力也是 5

#### Scenario: 非主公不加

- **WHEN** 非主公选中同一个武将
- **THEN** 体力上限保持 4

#### Scenario: 武将的主公技被记下

- **WHEN** 选中一个带主公技的武将（如曹操）
- **THEN** 武将表里该条目带 `lordSkill` key；角色身上没有「已获得的主公技」这个字段（**是否授予由 phase17 决定**——不是主公就不发）

#### Scenario: 选中马超即获得马术与铁骑

- **WHEN** 人类或 AI 选中马超 `machao`（无论主公还是其他身份）
- **THEN** 角色身上有 `mashu` 与 `tieqi` 两个已实装技能；马超没有 `lordSkill` 字段也照样获得

#### Scenario: 选中张飞即获得咆哮

- **WHEN** 人类或 AI 选中张飞 `zhangfei`（无论主公还是其他身份）
- **THEN** 角色身上有 `paoxiao` 一个已实装一般技能；张飞没有 `lordSkill` 字段也照样获得；其他角色不会因此获得 `paoxiao`

#### Scenario: 各将按当前绑定获得全部已实装技能

- **WHEN** 选中任一设一般 `skills` 的武将（含批1旧将、批2a–8补全与新增绑定的将）
- **THEN** 按 `generals.json` 当前数组全列授予，不取历史时点的部分清单。例：庞德 mashu+mengjin；司马懿 fankui+guicai；郭嘉 tiandu+yiji；黄月英 qicai+jizhi；陆逊 qianxun+lianying；张郃 [qiaobian]；曹仁 [jushou]；曹丕 [xingshang,fangzhu]；刘备 [rende]；刘禅 [xiangle,fangquan]；庞统 [niepan]；蔡文姬 [beige,duanchang]；徐晃 [duanliang]；周泰 [buqu]；诸葛亮 [kongcheng,guanxing]；庞统 [lianhuan,niepan]；卧龙诸葛亮 [bazhen,kanpo,huoji]；小乔 [hongyan,tianxiang]；孙尚香 [xiaoji,jieyin]；祝融 [juxiang,lieren]；大乔 [guose,liuli]；鲁肃 [haoshi,dimeng]；张昭＆张纮 [zhijian,guzheng]；吕布 [wushuang]；貂蝉 [biyue,lijian]；贾诩 [weimu,wansha,luanwu]；荀彧 [jieming,quhu]；曹操任何身份有 jianxiong、仅主公另获 hujia；曹丕主公时另获 songwei、刘禅主公时另获 ruoyu；张角 leiji+guidao 且主公时另获 huangtian；袁绍仅主公身份另获 `xueyi`；其余同理。批1时点曾只列部分技能（如小乔仅红颜、孙尚香仅枭姬、祝融仅巨象）为历史，不是现行清单；其他关系不误授

#### Scenario: 白板武将不获得技能

- **WHEN** 遍历当前 51 将检查 `skills`：所有人都至少绑定一项一般技能，不存在「既无一般技能又无主公技」的白板武将（批8后徐晃 `[duanliang]`、周泰 `[buqu]` 也已实装；空手不占主公身份的主公技仍只影响主公身份授予）
- **THEN** 当前 51 将无此类角色（0 白板）；开局摘要对每个武将列出其已实装中文技能（主公非主公身份差异照旧）；原批1/2a/2b/3旧测试用白板对照均已改为实装后摘要，旧「张郃/徐晃/曹仁/庞统/周泰/蔡文姬白板」示例全部过期作废
