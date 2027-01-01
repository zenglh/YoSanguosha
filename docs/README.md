# docs 目录约定

只放**决策与依据**，不放代码、不放生成物。代码在 `src/`，规范在根目录 `CLAUDE.md`。`design/` 是唯一例外，只存 owner 批准的设计定稿与说明，仅作设计参考，不是已实现界面或运行资产。

```
docs/
├─ README.md                  本文件。目录约定
├─ 里程碑清单.md              人看的总表：有哪些里程碑、各做了什么、现在到哪了（**非权威**，见下）
├─ bug-log.md                 缺陷记录（现象 → 根因 → 改法 → 状态），**只追加不删**
├─ decisions/                 决策存档
│   └─ YYYYMMDD-<短名>.md      一次决策一个文件
├─ design/                    已批准的 UI 设计定稿（参考图与说明，不进构建）
│   └─ ui-water-ink/          《江天向晚》水墨淡彩最终基线：开局、牌桌、极简点将、中央选牌、动态气血四态（仅设计对照；phase49 已实现，运行资产在 `src/web/art/`）
├─ prototype/                 UI 原型（单文件 HTML，可双击打开）
│   └─ assets/                原型用的素材副本。**不入 git**（CC BY-NC-ND）
└─ reference/                 外部资料的本地参考缓存（wiki 等）。**不入 git**（CC BY-SA）
```

## 里程碑清单.md

**唯一的例外文件**，放宽放在本目录根下：它既不是决策、也不是依据，只是一张给人回顾浏览的总表（里程碑全景 + M1 的 22 个 change + M1.5/M2/M3 草案 + 已知的洞）。

**它不是权威，agent 不拿它当依据**：

| 要什么 | 去哪 |
|---|---|
| 某个 change 的范围与验收 | `openspec/changes/<change>/`（active）或 `openspec/changes/archive/YYYY-MM-DD-<change>/`（归档；2027-01-01 phase52 归档后全部 50 个实际 change 均已归档，active 为空；主 spec 36 个 capability） |
| 序号↔change 名、依赖顺序、里程碑怎么切的 | `docs/decisions/20261012-M1变更切分与依赖顺序.md` |
| 军争篇/风火林山何时纳入 | `docs/decisions/20261012-军争篇与风火林山的纳入时机.md` |
| 里程碑与命令速查 | 根目录 `CLAUDE.md` |

它是上述几份的**摘要**，随 change 逐个建立而逐步作废。冲突时以权威那份为准。

## decisions/

- [20261231-Web水墨UI设计基线](decisions/20261231-Web水墨UI设计基线.md) — owner 2026-12-31 选定方案 1：《江天向晚》水墨淡彩，v3 的开局、牌桌与动态气血 HUD 加 v4 的极简点将、直选目标与中央选牌。八张定稿与 rationale 入库 `docs/design/ui-water-ink/`（仅设计对照，不进构建）。**phase49 已实施交付：独立审查 r1 需修仅 F49-01（五谷确认后约 32ms 乐观标人空窗）→ 修复 → r2 F49-01 关闭、正式可签收；已官方归档 `openspec/changes/archive/2027-01-01-phase49-water-ink-ui-redesign/`**，主 spec 新增 `web/water-ink-ui`、合并 `ui/table-feedback` 5 条修改（33 capability）。决策档「交付状态」记录 M1/M2/M3 实际落地、规则/协议/引擎零改、最终门禁 132 files/2001 tests + server 16/297、`pnpm build` CSS 125.35 kB / JS 220.28 kB；保留边界：owner M3 指示保留显式确认、自动提交未实施；真实浏览器仅 Edge headless（1v1/5 人五视口），6–8 人/1366/读屏/其它浏览器未实机，部分面板受控 DOM，`sync-assets.mjs` 只改映射未运行、public 仍留旧目录，owner 人工验收未记录。收尾证据 `tmp/docs-cleanup-phase49/report.md`；未 commit/push。**phase50 牌桌环周、比例与手牌安全区已实施交付、独立审查 `tmp/review-phase50/report.md` 可签收无返修，并官方归档 `openspec/changes/archive/2027-01-01-phase50-table-ring-proportions-and-hand-safe-area/`**：纯 Web 呈现/布局改动（规则/协议/服务端/素材零改），主 spec 新建 `web/table-ring-layout`（7 Requirements / 9 Scenarios，+7 added），主 spec 34 capability；tasks 13/15（未勾仅 owner 人工验收与牌堆数字/顶牌边界），最终门禁 lint exit0、`pnpm test` 132 files/2005 tests、`pnpm test:server` 16 files/297 tests、`pnpm build` 41 modules CSS 149.08 kB / JS 227.34 kB；牌堆/弃牌只显示原版牌背与标签、无数字计数/真实顶牌（协议 v3 无权威字段，不伪造，需要另立协议投影）。收尾证据 `tmp/docs-cleanup-phase50/report.md`。**phase51 owner 真机反馈四项（牌堆/弃牌内收、技能悬停纸签紧凑化、技能钮去红点三态、单体目标直接换选）已实现、独立复核 `tmp/review-phase51/report.md` 可签收（无阻断/重要/一般缺陷，仅非阻断低优先建议 S51-1）→ F51-01 最小修正 → 增量复核 `tmp/review-phase51/r2.md` F51-01 关闭、维持可签收、无剩余必改项，并官方归档 `openspec/changes/archive/2027-01-01-phase51-live-ux-feedback-polish/`**：纯 Web 呈现/交互草稿改动（规则/协议 v3/服务端/依赖零改），主 spec 新建 `web/live-ux-feedback`（5 Requirements / 12 Scenarios，+5 added；实施报告/proposal 写「6 Requirements」为笔误，以主 spec 为准），主 spec 35 capability；tasks 21/22（未勾仅 5.6 owner 人工验收未记录），归档后 active 0、archived 49、`validate --all` exit 0 35 passed / 0 failed、`--all --strict` exit 1 32 passed / 3 failed 仍仅既有 `cards/tricks`/`engine/equipment`/`ui/table-feedback`；F51-01 后最终门禁 lint exit0、`pnpm test` 133 files / 2025 tests、`pnpm build` 41 modules CSS `index-D6EXuXum.css` 153.48 kB / JS `index-Df1s7Y61.js` 231.44 kB、`pnpm test:server` 16 files / 297 tests；量化：owner CSS1600×812@DPR1.8 两堆 x179→316 / 973→836、外低座位间隙 12→149px，闭月纸签 434×264.3→256×97.6、离间 434×342.3→256×181.8，去掉固定红点、纸签三态并修复 narrow `.skilldock` z-index，单体目标选 A 后直接点合法 B 发权威 `queryTargets [B]`、显式确认只提交 B 一帧；保留边界：dense/narrow 小舞台技能纸签瞬态覆盖、F51-01 真机仅抽查赵云龙胆其余 8 个转化技为纯函数断言、真实换选仅顺手牵羊与普通杀、牌堆/弃牌权威数字与顶牌非本批范围、真实浏览器仅 Edge headless。收尾证据 `tmp/docs-cleanup-phase51/report.md`、日志 `tmp/docs-cleanup-phase51/logs/`。**phase52 技能发动提示决策签（短句右下紧凑签 + 长说明居中实底暖纸长变体）已实现、独立复核 `tmp/review-phase52/report.md` 首轮需修仅一般 P52-01（18 条长说明 `invoke-skill` 仍落旧中央透明小字）→ 按 `tmp/dev-fix-phase52-p52-01.md` 返修为全部 `invoke-skill` 按 kind 接管 → 增量复核 `tmp/review-phase52/r2.md` P52-01 关闭、无剩余必改项、可正式签收，并官方归档 `openspec/changes/archive/2027-01-01-phase52-skill-decision-dock/`**：纯 Web 模型/DOM/CSS/测试/文档改动，主 spec 新建 `web/skill-decision-dock`（8 Requirements / 9 Scenarios，+8 added），主 spec 36 capability；tasks 27/28（未勾仅 4.6 owner 人工观感/验收未记录）；归档后 active 0、archived 50、`validate --all` exit 0 36 passed / 0 failed、`--all --strict` exit 1 33 passed / 3 failed 仍仅既有 `cards/tricks`/`engine/equipment`/`ui/table-feedback`；最终门禁（实现者与独立复核 r2 一致）lint exit0、`pnpm test` 134 files / 2041 tests、`pnpm build` 42 modules CSS `index-Bp0Z0tQZ.css` 159.47 kB gzip28.83 / JS `index-DXuKG2EC.js` 235.14 kB gzip64.11、`pnpm test:server` 16 files / 297 tests。保留边界：真实自然长句仅观星（最长80字），其余17长分支为真实 prompt-view 文本+模型/路由覆盖；fluid/dense 长签暂让位中央非交互展示、narrow 另暂让位两堆装饰牌背，关闭恢复；未真实读屏/Firefox/Safari/触屏，6–8人长询问为外推；owner 人工验收未记录。收尾证据 `tmp/docs-cleanup-phase52/report.md`、日志 `tmp/docs-cleanup-phase52/logs/`。

- [20261230-权威后端与多客户端架构](decisions/20261230-权威后端与多客户端架构.md) — owner 批准的独立 Node 权威后端、多客户端方向与 phase45/phase46 切分，后续 phase47 免票 loopback 同源自授权。**phase45、phase46 与 phase47 均已实现、经独立审查签收并归档**：phase45 建后端基础（协议 v1，`tmp/review-phase45/report.md`）；phase46 切 Web 纯远程客户端、协议 v2 独占、同源 `pnpm start`/`pnpm dev`、删旧内嵌生产路径（r1 `tmp/review-phase46/report.md` 需修仅 H2-01 → 修复 `tmp/phase46-fix-h201/report.md` → r2 `tmp/review-phase46/r2.md` 最终可签收；归档 `2026-12-30-phase46-web-remote-client-cutover`）；phase47 起普通 `http://127.0.0.1:<port>/`（dev 默认 `http://127.0.0.1:5173/`）直接打开可玩，ticket 已非必需、仅旧 `#launch` 可选兼容，启动失败可见可重试，安全模型仍限单机单人 loopback、不防本机恶意进程/浏览器扩展（`tmp/review-phase47/report.md` 可签收无必改；归档 `2026-12-30-phase47-ticketless-loopback-bootstrap`；收尾 `tmp/docs-cleanup-phase47/report.md`）。残余未实机矩阵、慢 socket/跨浏览器/触屏/读屏/WAN 未测、Godot/stdio/resume/多人类未做；owner 人工验收未单独记录。phase48 起协议 v3 独占，新增选将前 `identity` 投影帧、选将前/牌桌身份显示与仅本机内存的猜测标记；r1 `tmp/review-phase48/report.md` 需修两项一般无障碍（H48-01 对比度、H48-02 禁用 aria/title）+ 建议 S48-01 → 返修 `tmp/phase48-identity-fix/report.md` → r2 `tmp/review-phase48/r2.md` 全部关闭、正式可签收；归档 `2026-12-30-phase48-identity-visibility-and-local-role-marks`（tasks 31/34，未勾仅 owner 人工验收），收尾 `tmp/docs-cleanup-phase48/report.md`。终态见决策档文末。

- [20261230-身份可见性与本地标记](decisions/20261230-身份可见性与本地标记.md) — phase48 产品取舍：选将前本人真实身份与公开主公可见，牌桌身份徽章持续可见，阵亡/终局揭晓显示官方身份；未公开对手仅可本机内存猜测（无→忠臣→反贼→内奸→无），不发协议、不改规则/日志/结算、刷新/断线/新局清空。记录 owner 反馈、协议 v3 全量迁移、服务端 `identity` 白名单投影与 ack 顺序、客户端纯 reducer 与生命周期、上游 `RoleComboBox` 实为国战势力排除框而非身份猜测控件、r1 两项无障碍缺陷与 S48-01 的返修及 r2 签收、保留边界（选将遮罩期不可标、本地标记不持久化、headless Edge 非真人试玩、未用真实读屏软件、owner 人工验收未记录）。**独立审查签收并归档**。

## bug-log.md

人工试玩 / 自检发现的缺陷：一条一段，写**现象、根因、改法、状态**，按发现顺序编号，只追加不删。
它**不是规范**——某条处置若改变了行为口径，依据仍写进 `decisions/`。新缺陷直接往下追加，
改法被后来推翻时在原条下补一行说明，不要抹掉历史。

**什么算决策**：选了 A 不选 B 且后来的人会问「为什么不是 B」的事。例：

- 牌表口径（官方标准版 108 张 vs 参照仓库现成牌堆）
- 主公技文本来源与最终措辞
- 异步询问层的接口形状（为什么用 Agent 接口而不是照搬参照仓库的进程内分支）
- 里程碑范围切割（为什么 M1 只做基本牌）

**什么不算**：日常实现细节、代码结构说明（那些在代码注释与 `CLAUDE.md` 里）、进度记录（那些在 `CLAUDE.md` 里程碑表与 OpenSpec change 里）。

**命名**：`YYYYMMDD-<短名>.md`，日期为决策当天。例：`20261012-牌表口径定为官方标准版108张.md`。

**写法**：结论先行，再给理由与被否掉的替代方案；涉及参照仓库的引用要给 `文件:行号`；末尾写「什么情况下该重新审视这个决定」。

**谁写**：`/gg-plan` 流程第 9 步会在探索结束后主动写。用户说「先留存今天的分析，记录到 docs/decisions 下」时也写这里。

**入 git**：决策存档是项目资产，随代码一起提交（与 `public/assets/`、`src/data/generated/` 不同，后者是生成物，不入库）。
