# Spec Delta

## Purpose

本 change 的历史范围：一般武将技能的通用注册、绑定与授予，马超马术/铁骑、张飞咆哮与相关人机交互及严格日志（细节见 proposal/design）。归档同步时本 delta 的规则文本以主规则 `openspec/specs/skills/general/spec.md` 为准：当前（2026-12-29 批5后）`skills.json` 60 条 = 5 主公技 + 55 一般 key，`generals.json` 42 将设一般 `skills`、9 将不设、5 将设 `lordSkill`；数据与实现以 `src/data/*.json`、代码与测试为准。

## MODIFIED Requirements

### Requirement: 武将技能数据绑定、注册与授予

GeneralEntry SHALL 有可选 `skills?: readonly string[]`（已实装一般技能 key，沿用参照仓库 key），只列已实现并绑定项，不写空数组或未实现 key；`lordSkill` 可选、仅 7 人（曹操/曹丕/刘备/刘禅/孙权/袁绍/张角），仅主公身份由 `grantLordSkill` 授予，可与一般 `skills` 并存。`skills.json` 每条 SHALL 有中文名与官方经典描述。一般技能由 `general-skills.ts` / `batch6-skills.ts` / `batch7-skills.ts` / `batch8-skills.ts` 的 FACTORIES / BATCH6 / BATCH7 / BATCH8 工厂增量注册，每个技能按持有者闭包创建、仅本人生效；`grantGeneralSkills` 不看身份、人类与 AI 相同、已有同名不重复、未知 key 抛错。新增技能 SHALL 同时提供实现/注册、`skills.json` 文案、`generals.json` 绑定与测试。

#### Scenario: 当前数据与授予
- **WHEN** 读取 `skills.json` / `generals.json` 或选中任一武将
- **THEN** 共85条skills（7主公技 hujia/songwei/jijiang/ruoyu/jiuyuan/xueyi/huangtian + 78一般key；generals一般技能引用79次含mashu复用）、51将全部绑定一般skills、0将不设（无白板）、7个lordSkill（魏曹操/曹丕，蜀刘备/刘禅，吴孙权，群张角/袁绍，仅主公授予）；各将按数组全列已装技能授予；未设 skills 且非主公技关系的武将无任何已实装技能，摘要如实标白板；未知 key 抛错不静默

### Requirement: 批1锁定被动、禁止判据与可选触发

各技能 SHALL 按旧经典 Chibi 2011 生效：庞德 mashu+mengjin（马术距离-1，被闪后弃目标一牌）；张飞 paoxiao（锁定，出牌阶段使用【杀】无次数限制）；司马懿 fankui（受伤后取来源牌）；郭嘉 tiandu（得自己判定牌）；黄月英 qicai（锦囊无距离）；陆逊 qianxun（禁顺手/乐目标）；诸葛亮 kongcheng（无手牌禁杀/决斗目标）；贾诩 weimu（禁黑色锦囊目标）；黄忠 liegong（求闪前按当前手牌封闪）；魏延 kuanggu（锁定，对距离≤1角色伤害后回复）；袁绍 xueyi（主公技，规则见 `skills/lord`）；周瑜 yingzi（摸牌阶段可多摸1）；貂蝉 biyue（结束阶段可摸1）；吕蒙 keji（未主动用杀可跳过弃牌）。

#### Scenario: 批1各技能边界
- **WHEN** 触发批1条件或拒绝/无目标边界
- **THEN** 按上条规则生效；咆哮走 `slashLimitExtra` 与诸葛连弩同一通道，响应/被迫用牌不计次数、新回合重置；帷幕黑色借刀第一目标排除贾诩而第二目标允许，桃园/五谷按 Chibi GlobalEffect 含贾诩；烈弓在防具/无效后求闪前按目标当前手牌现算（手牌≥体力或≤攻程可封闪），在雌雄弃牌后现算、被仁王盾无效不询问；狂骨在 `Event.DamageDone` 扣血前按当时距离≤1记标记、来源存活时在来源侧 `Event.Damage` 按实际点数回复，受上限、满血实回0；反馈 AI 不对友方发动；禁限/可选/锁定/回复/手牌上限与出牌历史边界正确；纯收益 AI 发动且不资敌，中文横幅/摘要/日志无英文键、无隐藏信息泄露
