# Tasks

> 每组自带测试；技术决定见 `design.md` D1–D7，口径与来源见 `docs/decisions/20261229-张飞咆哮与通用技能扩展.md`。本轮只做张飞【咆哮】，其余武将等后续批次。

## 1. 规范先行与来源核对

- [x] 1.1 只读参照 `standard-shu-generals.cpp:133-147`（`Paoxiao : TargetModSkill`，`getResidueNum` 对来源有 `paoxiao` 返回 1000）与 `lang/zh_CN/Package/StandardShuGeneral.lua:17-18`（`咆哮` / `你使用【杀】无次数限制。`；biligame 经典描述带「锁定技」前缀，`skills.json` 按项目官方经典口径写 `锁定技，你使用【杀】无次数限制。`）；确认经典张飞只有 `paoxiao`（`PaoxiaoArmorNullificaion` 是君刘备 `shouyue` 相关扩展，不纳入）
- [x] 1.2 新增本 change proposal / design / tasks / specs；决策档 `docs/decisions/20261229-张飞咆哮与通用技能扩展.md`
- [x] 1.3 主 spec `rules/general-selection`、phase24 active delta（`rules/general-selection` 与 `skills/general` 绑定/文案/摘要同步）、phase23 active delta 同步为当前张飞已实装事实
- [x] 1.4 更新 `CLAUDE.md`、`docs/里程碑清单.md`、`docs/bug-log.md` 追加 B-17、`docs/decisions/20261228-武将池精简与马超技能.md` 文末追加

## 2. 数据与引擎

- [x] 2.1 `src/data/skills.json` 追加 `paoxiao`（咆哮，参照经典描述）；`src/data/generals.json` 张飞条目加 `"skills": ["paoxiao"]`
- [x] 2.2 `src/engine/general-skills.ts` 新增 `PAOXIAO_SLASH_LIMIT_EXTRA = 1000`、`paoxiao(owner)` 闭包（`frequency: Compulsory`、`slashLimitExtra: self===owner ? 1000 : 0`）并注册 `FACTORIES`；通用 `createGeneralSkill`/`grantGeneralSkills` 不变
- [x] 2.3 `src/engine/card-use.ts` 次数历史只记主动使用：`reason` 为 `ResponseUse`/`Response` 时不写 `addHistory`、不发连弩豁免日志；`Player.addHistory` 的 `Phase.Play` 闸门与 `playPhase` 每轮重算候选沿用
- [x] 2.4 AI 无需改代码：真实 `AiAgent` 经最新候选连续出杀/被闪继续/无候选停止（测试证明）
- [x] 2.5 人类 UI 无需改代码：候选/可确认状态由引擎 `usableCardsOf` 驱动；`src/web/names.ts`、`src/engine/general.ts` 仅注释；`skillLabel('paoxiao')` 自动中文，开局摘要自动显示「咆哮」，无英文键

## 3. 测试（先红灯后实现）

- [x] 3.1 先写 `tests/paoxiao.test.ts`、`tests/paoxiao-ui.test.ts` 并运行：实现前 12 失败 / 6 通过，确认真实复现「张飞第二张杀被拒、白板、无中文映射」
- [x] 3.2 `tests/paoxiao.test.ts` 16 例：任意身份/2/5/8 授予与其他将不获得、阵亡不误授；同出牌阶段连续 4 张【杀】全进 `CardUsed`/伤害 10→6/`slashCount`1→4/仍可杀；脚本 Agent `playPhase` 3 张后停；吕布/诸葛亮只一张；连弩 99、张飞+连弩 1099、拿掉连弩回 1000；跨回合 `playPhases` 普通将各 1、张飞各 2；`respondCard` 普通将与张飞响应不计次；丈八蛇矛虚拟【杀】响应不计次；`ResponseUse` 被迫杀不计次；回合外不计；真实 AI 张飞 3 连杀、被闪继续第二张、普通 AI 只一张
- [x] 3.3 `tests/paoxiao-ui.test.ts` 3 例：`skillLabel('paoxiao')`；真实 `landGeneral` 摘要张飞/马超/吕布白板同屏且无英文键；真实引擎 `playPhase` 两张【杀】日志两条使用+两条伤害、无技能行/英文键
- [x] 3.4 更新既有数据与对照测试：`tests/general.test.ts`（绑定张飞+马超，其他 49 不设）、`tests/standard-data.test.ts`（skills.json 7 条、马超+张飞绑定、其余 49、经典 25 属性）、`tests/lord-skills.test.ts`（skills.json 7 条，一般 key 三条）；`tests/machao-skills.test.ts`/`tests/machao-ui.test.ts` 原先把张飞当白板对照的 2 处改用吕布（张飞已有咆哮），不弱化断言
- [x] 3.5 全量 `pnpm test`：**44 文件 926 用例全过**（基线 42 文件 907 + 新增 19）；`tmp/paoxiao/test-report.json` 留档；既有 907 无删减/放宽

## 4. 真实浏览器证据（独立端口 5188）

- [x] 4.1 `tmp/paoxiao/find-zhangfei-seeds.probe.ts` 扫描 0..1200：8 个种子满足人类主公、候选含张飞、首回合 ≥2【杀】、对手无【闪】；选种子 33（4 张【杀】、对手张辽无【闪】）
- [x] 4.2 `tmp/paoxiao/browser_paoxiao.py`（真实 Chromium/Playwright，1440×900）`evidence/zhangfei-seed33/`：候选点张飞 → 开局摘要 `张飞（体力5/5）· 已实装技能：咆哮` → 真实点【杀】♦6、电脑1 座位、确定 → 体力 4→3、手牌余 3 张【杀】仍可选（`02-after-first-slash-second-still-selectable.png`）→ 真实点【杀】♠8、目标、确定 → 体力 3→2、两张都结算（`03-after-second-slash-two-hits.png`）；`01-initial-hand.png`；DOM/剪贴板/导出 txt 17 行逐行一致、含种子行与咆哮摘要、无英文键、console 0 错（`summary.json -> exportCheck`）
- [x] 4.3 `evidence/normal-zhugeliang-seed33/`：同种子同起手 6 张牌选白板诸葛亮 → 开局摘要标白板 → 真实出【杀】♦6 命中后其余 3 张【杀】全部 `.blocked` 不可选（`02-after-first-slash-second-blocked.png`），真实点击不可选【杀】无选中、确定禁用（`03-after-clicking-blocked-second-slash.png`），日志仅 1 次使用/1 次伤害、无 3→2（`summary.json -> normalCheck`），console 0 错
- [x] 4.4 AI 张飞浏览器自然对局未单独录制；用 `tests/paoxiao.test.ts` 的真实 `AiAgent` 受控引擎用例（三连杀、被闪继续、普通 AI 只一张）覆盖，并在汇报说明

## 5. 验收

- [x] 5.1 `pnpm lint` 干净
- [x] 5.2 `pnpm test` 44 文件 926 用例全过
- [x] 5.3 `pnpm build` 通过
- [x] 5.4 `openspec validate phase25-add-paoxiao-and-skill-registry --strict`、phase24、phase23、`rules/general-selection` 均 valid
- [x] 5.5 `tmp/paoxiao/README.md` 记录脚本、种子、截图与日志；未停 5173、未 commit/push/reset、未碰参照仓库、未新增依赖
