# Design

## Context

动机与根因见 `proposal.md`；口径、来源引用、证据与风险见 `docs/decisions/20261229-张飞咆哮与通用技能扩展.md`。本 change 是后续分批发将的模板首批：只验收张飞【咆哮】与通用「数据绑定 → `grantGeneralSkills` → 技能钩子被引擎规则读取 → 摘要/日志中文显示」链路，不扩其他将。

## D1 数据与注册表（最小复用）

- `skills.json` 追加 `{ objectName: "paoxiao", name: "咆哮", desc: "锁定技，你使用【杀】无次数限制。" }`：参照仓库 worktree `lang/zh_CN/Package/StandardShuGeneral.lua:17-18` 无「锁定技」前缀，biligame 经典描述带「锁定技」前缀；按项目官方经典口径取带前缀版本（审查修订，规则实现仍是锁定静默技）。`generals.json` 张飞条目加 `"skills": ["paoxiao"]`，沿用 `GeneralEntry.skills?: readonly string[]`，不改类型。
- `src/engine/general-skills.ts`：新增 `PAOXIAO_SLASH_LIMIT_EXTRA = 1000`（照参照 `Paoxiao::getResidueNum` 返回 1000；单回合手牌/牌堆远用不尽，等价无限制）。
  ```ts
  function paoxiao(owner: Player): TriggerSkill {
    return defineSkill({
      name: 'paoxiao',
      events: [],
      frequency: Frequency.Compulsory,
      triggerable: () => [],
      slashLimitExtra: (self) => (self === owner ? PAOXIAO_SLASH_LIMIT_EXTRA : 0),
    });
  }
  ```
  `FACTORIES = { mashu, paoxiao, tieqi }`。通用 `createGeneralSkill`/`grantGeneralSkills` 一行未改：未知 key 仍抛错、已有同名跳过、不看身份、只给被选中的玩家实例。参照仓库 `PaoxiaoArmorNullificaion` 是 `shouyue` 君刘备君势力相关扩展（`#paoxiao-null`，场上君刘备令杀无视防具），不属于官方身份局经典张飞，且本服未实装君刘备/国战君主机制，故不纳入。经典张飞只有 `paoxiao` 一个技能（`zhangfei->addSkill(new Paoxiao)` + 上述相关扩展）。

## D2 无限出杀的规则通道（与连弩、马术并列）

- 已有通道：`Player.canSlash` → `this.slashCount() < 1 + this.room.correctSlashLimit(this)`；`Slash.isAvailable`（`cards/basic.ts`）同样判断 `slashCount() < 1 + room.correctSlashLimit(player)`；`Room.correctSlashLimit` 累加所有玩家技能 + 房间规则的 `slashLimitExtra`。`usableCardsOf` 用 `def.isAvailable` 过滤；`playPhase` 每轮重新调用 `room.usableCardsOf(player)`；`AiAgent.askForUseCard` 从候选里挑分最高；人类 UI 的 `playableCards` 用当前 `UseCardRequest.candidates`（每轮新请求）。
- 诸葛连弩 `crossbow`（房间级规则，按 `wears(self,'Crossbow',Weapon)`）返回 99；`paoxiao`（玩家技能，闭包 `self===owner`）返回 1000；两者同时存在相加 `1099`，互不覆盖，仍无限。`slashLimitExtra` 与马术的 `distanceCorrect` 是独立钩子，互不影响。
- 其他角色 `slashLimitExtra` 贡献 0 → 普通将仍 1 次；张飞不装备连弩也 1000；张飞阵亡后技能仍只在其本人实例上，`correctSlashLimit(其他角色)` 为 0，不会误授。所有身份/2–8 人/人机同一逻辑（`landGeneral` 不看身份授 `skills`）。
- 锁定技 `Frequency.Compulsory`、`events: []`、`triggerable: () => []`，无 cost/effect，不询问、不发 `SkillUsed`，不改变日志噪音。与 `mashu`/`Crossbow` 同形（无事件同步钩子）。

## D3 次数历史：主动使用 vs 响应/被迫 vs 回合外

- `card-use.ts` 的 `useCard` 在 `onUse` 校验后写历史处改为：
  ```ts
  const countsTowardPlayHistory =
    use.reason !== CardUseReason.ResponseUse && use.reason !== CardUseReason.Response;
  if (countsTowardPlayHistory && room.correctSlashRecordExempt(...)) { notify Crossbow; }
  else if (countsTowardPlayHistory) { use.from.addHistory(use.card.objectName); }
  ```
  `Player.addHistory` 仍只在 `phase === Phase.Play` 记录。普通主动出牌 `reason: Play`（以及历史测试省略 reason 的直接调用）照旧；无懈/借刀迫使/青龙追刀用的 `ResponseUse` 不再写历史；`respondCard`（决斗/南蛮对杀、借刀响应、丈八蛇矛响应虚拟杀）从不调用 `addHistory`。回合外 `phase !== Play` 本就不记；`playPhases` 进入与退出 `Play` 各 `clearHistory()` 一次。
- 这样普通将响应【杀】不占本回合那一次，张飞 `slashCount` 只反映主动使用的张数；连弩照既有口径第一张计入、后续 `correctSlashRecordExempt` 豁免（计数保持 1，但出杀张数不受限），张飞+连弩同样走既有豁免。没有引入 `slashUsed` 新 API，观测用 `Player.slashCount()` 与 `CardUsed`。

## D4 AI 与人类 UI（无需改动业务代码）

- AI：`playPhase` 每轮把最新可出候选交 `AiAgent.askForUseCard`；张飞用第一张【杀】后 `slashCount` 增加但 `correctSlashLimit=1000`，第二张仍在候选，AI 继续选（对敌方加权、对未知正分）；被【闪】后目标仍合法，继续出下一张；无【杀】/无合法目标时候选不含【杀】，AI 返回 `null`/无其他正分结束，手牌有限不会死循环。普通 AI 仍是限一次；没有 AI 代码分支特判张飞。
- 人类 UI：`main.ts` 每次询问重建 `current`，`playableCards()` 使用新一轮 `req.candidates`；引擎 `usableCardsOf` 已含第二张【杀】。真实浏览器种子 33：张飞用【杀】♦6 后手牌 3 张【杀】仍高亮可选，点击【杀】♠8 可选目标并确认成功，伤害 4→3、3→2；同种子改选诸葛亮，第一张后其余 3 张【杀】均不可选，真实点击不可选的【杀】不产生选中、确定保持禁用。无 UI 逻辑改动，不改 `main/table/human-agent/request/log`。

## D5 摘要与日志

- `names.ts` 的 `skillLabel('paoxiao')` 查 `skills.json` → `咆哮`；`GameStart` 已按 `player.skills.map(skillLabel)` 输出，张飞行自动成为「已实装技能：咆哮」，马超既有「马术、铁骑」不变，其余 45 将与非主公四主公将仍「无已实装武将技能（白板）」。`names.ts`/`general.ts` 更新注释。
- 不增加每次出【杀】的咆哮技能行（锁定技静默，与马术/连弩第一张相同；连弩后续豁免才发 Crossbow 日志的既有行为不动）。`log.ts` 不改；真实引擎通知经 `logEntries` 输出两张【杀】的中文使用/响应/伤害行，无 `paoxiao`/`zhangfei` 等英文键、无 `undefined`/`NaN`、无隐藏信息泄漏。复制/导出走同一 `history`。

## D6 测试与证据

- 先写红灯：`tests/paoxiao.test.ts` + `tests/paoxiao-ui.test.ts` 首跑 12 失败（张飞无技能、第二张不可再出、AI 只出一张、摘要白板/英文键等），实现后全绿；其中 Crossbow 既有豁免计数口径按现有规则校正断言（`slashCount` 保持 1，出杀 3 张照常）。
- 新增 `tests/paoxiao.test.ts`（16 例）：授予（2/5/8 人 × 四身份、其他将不获得、主公体力+1）；阵亡不误授；张飞同一出牌阶段 4 张【杀】全进 `CardUsed`、命中体力 10→6、`slashCount` 1→4 且后仍可杀；脚本 Agent `playPhase` 3 张后停止；吕布/诸葛亮两张【杀】只出第一张、第二张不在候选、余牌留手；连弩普通将无限且 `correctSlashLimit=99`、张飞+连弩=1099、拿掉连弩回 1000；`playPhases` 跨两回合普通将各 1 张、张飞各 2 张；`respondCard` 普通将与张飞响应不计次且普通将仍保有一次；丈八蛇矛响应虚拟【杀】不计次；`ResponseUse` 被迫【杀】不计历史；回合外不计；真实 AI 张飞 3 张、被闪后继续第二张、普通 AI 吕布/诸葛亮只出一张。
- 新增 `tests/paoxiao-ui.test.ts`（3 例）：`skillLabel`；真实 `landGeneral` 摘要（张飞/马超/白板同屏、无英文键）；真实引擎 `playPhase` 两刀日志两条使用+伤害、无技能行/英文键。
- 更新既有测试：`tests/general.test.ts` 技能绑定断言张飞+马超、其他 49 不设；`tests/standard-data.test.ts` skills.json 7 条与描述、张飞绑定、经典 25 属性；`tests/lord-skills.test.ts` skills.json 条数 7、一般 key 三条；`tests/machao-skills.test.ts`/`tests/machao-ui.test.ts` 把原来拿张飞当「无技能白板对照」的两处改为吕布（张飞已有咆哮），不删断言、不放宽。
- 全量 44 文件 **926 用例**全过（基线 42 文件 907 + 新增 19 例：paoxiao 16 + paoxiao-ui 3）。
- 浏览器证据 `tmp/paoxiao/`：探针种子 33（0..1200 中满足人类主公、候选含张飞、起手 ≥2【杀】、对手无【闪】的 8 个种子之一）。`evidence/zhangfei-seed33/`：真实点击张飞→出【杀】♦6（体力 4→3）→手牌余 3 张【杀】仍可选→再点【杀】♠8→体力 3→2；结果两张【杀】均被接受、两次结算、日志逐行、DOM/剪贴板/导出 txt 17 行逐行一致、无英文键、console 0 错。`evidence/normal-zhugeliang-seed33/`：同种子同起手六张牌改选诸葛亮（白板），真实出第一张【杀】♦6 后其余 3 张【杀】全部不可选、真实点击不可选牌无反应、确定禁用、日志仅 1 次使用/1 次伤害、无 3→2。AI 张飞浏览器自然命中未单独录制（本轮以真实 `AiAgent` 受控引擎用例证明，见风险）。

## D7 规范同步与历史记录

- 主 spec `rules/general-selection` 更新为张飞绑定 `paoxiao`；phase24 active delta 的 `rules/general-selection` 与 `skills/general` 同步当前事实（避免归档丢失/回退）。
- phase25 delta：`rules/general-selection` 用 MODIFIED 复制主 spec 当前三个要求；`skills/general` 用 ADDED 新要求（注册表扩展、咆哮主体、边界、AI、日志），要求名与 phase24 不重复；两 change 的 `skills/general` Purpose 写成同一段，归档顺序无关、不产生 Purpose 冲突或 ADDED 重名。
- 新决策档 `docs/decisions/20261229-张飞咆哮与通用技能扩展.md`；`docs/bug-log.md` 追加 B-17；`CLAUDE.md`、`docs/里程碑清单.md` 更新已实装范围（马超、张飞、四主公技；其余 45 将与四主公将非主公技能仍白板/待后续批次）；`20261228-武将池精简与马超技能.md` 文末追加而非改写旧结论。
