# 三国杀网页版复刻 — 项目规范

本文件是本项目的最高约定。改规范先改本文件，再改代码。

## 项目定位

在浏览器里单机玩三国杀。首期目标：**身份局 5-8 人，1 个人类 + 6 个可调难度 AI**，能打完一整局并给出正确的胜负结算。

本期**不做**：联机、服务端、账号、匹配、排行榜、聊天、国战与双将、移动端适配。

扩展内容的纳入时机见 `docs/decisions/20261012-军争篇与风火林山的纳入时机.md`：**军争篇在 M1 之后作为 M1.5 单独做**（M1 保持官方标准版 108 张不变）；**风火林山 26 人已在当前将池内**；后续 M2 是否/如何再补将（于吉、董卓、邓艾、姜维、孙策、左慈等）待重排，不列为既定范围。

**将池口径**：`src/data/generals.json` 的 **51 将** = 身份局经典标准版 25 将 + 神话再临·风火林山 26 人（风 7，含张角；火 8；林 7；山 4），分布魏 14、蜀 14、吴 14、群 9。**不是官方身份局标准版名单**（其中仅 25 名属于经典标准版，26 名来自扩展包）。原《三国杀·国战》标准版名单里的 9 名国战新增将（乐进、甘夫人、丁奉、马腾、孔融、纪灵、田丰、潘凤、邹氏）已按 owner 2026-12-28 晚要求删除；于吉、董卓、邓艾、姜维、孙策、左慈本就不在池，不补。候选池是全部 51 将随机抽取，不设主公白名单、不缩池。数据核对、纠错项与不动引擎判据的决定见 `docs/decisions/20261228-标准版数据口径与纠错.md`；精简与马超技能见 `docs/decisions/20261228-武将池精简与马超技能.md`。

**已实装技能现状**：截至 2026-12-29 批次8交付后（旧经典 Chibi 2011）`src/data/skills.json` 共 **85 条 = 7 主公技（护驾 hujia、颂威 songwei、激将 jijiang、若愚 ruoyu、救援 jiuyuan、血裔 xueyi、黄天 huangtian，仅主公授予）+ 78 一般技能 key**；`generals.json` **51/51 将全部设一般 `skills`（引用 79 次，`mashu` 马超/庞德复用 → 去重 78）、0 白板**；**7 将设 `lordSkill`**（曹操 hujia、曹丕 songwei、刘备 jijiang、刘禅 ruoyu、孙权 jiuyuan、袁绍 xueyi、张角 huangtian）。批次8新增 5 一般 key：`buqu` 不屈(周泰)、`guanxing` 观星(诸葛亮)、`duanliang` 断粮(徐晃)、`lianhuan` 连环(庞统)、`huoji` 火计(卧龙诸葛亮)；补全周泰[buqu]、诸葛亮[kongcheng,guanxing]、徐晃[duanliang]、庞统[lianhuan,niepan]、卧龙[bazhen,kanpo,huoji]。标准 `cards.json` 仍 108 张未改；仅 `src/data/virtual-cards.json` 兵粮寸断/铁索连环/火攻三条元数据由技能生成虚拟牌，不入牌堆。审查状态：**张飞、批次1/2a/2b、批3-r2、批4-r4、批5-r2、批6-r2、批次7、批次8-r2 全部正式过审（审查口径合计 86 条 = 原 81 条 + 批次8新增 5 条）**。批次7复验退回项经R-final-b6b7最终复审核销正式通过（G1-03决策B留档）；批次8-r2经R-gx-guanxing GX定向复核正式通过：`tmp/review-gx-guanxing/gx/report.md` 关闭GX-01/GX-02/GX-03与GX-R1-01（无阻断/重要/一般残余，仅同分二级择优建议不阻断），观星AI `arrangeGuanxing` 位掩码DP全局最优一一分配，自然36局自有延时77次全部最优（严格regret0；严格次优0例、1例同分不同分配：seed4377同分19但两套算法分配不同、均最优且不改变判定/消耗；同分只保留先生成分配），自有闪电48次全安全0自伤。**DL-03断粮AI残余R1一般已记录并由owner接受为简单AI身份边界、非阻断保留，不称完全关闭/已修核销**。数据 `src/data//*.json` 与 `openspec/specs/` 主 spec 是单一事实源，路线与状态见 `docs/decisions/20261229-M2技能补齐总览.md`。

## 目录约定

```
├─ CLAUDE.md              本文件。项目规范
├─ NOTICE                 素材署名。素材许可见下
├─ index.html             唯一入口
├─ .claude/               项目级配置与 SOP 技能：settings.json、skills/{gg-plan,gg-apply}
├─ openspec/              规范目录：changes/ 仅放 active 提案（2026-12-30 phase45 归档后为空）、changes/archive/ 已归档 change（43 个，含 2026-12-30-phase45-authoritative-backend-foundation）、specs/ 主 spec（26 个 capability）
├─ docs/                  决策与依据。约定见 docs/README.md
│   ├─ 里程碑清单.md      人看的里程碑总表（M1 的 22 个 change + M1.5/M2/M3 草案）。**非权威，agent 不用它**
│   ├─ bug-log.md         缺陷记录（现象 → 根因 → 改法 → 状态），只追加不删
│   ├─ decisions/         决策存档，YYYYMMDD-<短名>.md
│   ├─ prototype/         UI 原型（单文件 HTML + 重叠/交互自检）。素材副本不入 git
│   └─ reference/         外部资料的本地参考缓存（wiki 正文）。**不入 git**
├─ scripts/               抽取/同步脚本（Node，.mjs）。目前只有 sync-assets.mjs（素材同步）；文本抽取脚本 `extract-lang.mjs` 归 M2，见下方「命名约定」的 M1/M2 文本口径
├─ public/assets/         图片与音频。**不入 git**，由脚本从参照仓库同步生成
├─ src/
│   ├─ engine/            引擎。**零浏览器 API**，见下方硬约束
│   │   ├─ types.ts          卡牌/花色/势力/身份/阶段/位置/移动原因/结算结构体等基础类型
│   │   ├─ event.ts          事件枚举 + 负载类型表 + 技能接口 + defineSkill
│   │   ├─ room.ts           Room：局面、牌堆、位置映射、ask 层、trigger 总线、伤害栈
│   │   ├─ player.ts         Player：体力、手牌、装备、判定区、技能、距离与攻击范围、出牌历史
│   │   ├─ phase.ts          回合驱动（阶段推进）
│   │   ├─ play-phase.ts     出牌阶段循环（反复问「出牌或结束」直到放弃）
│   │   ├─ gamerule.ts       各阶段的通用工作（摸牌、弃牌…）
│   │   ├─ damage.ts         伤害链（十道通知 + 防止 + 濒死入口）
│   │   ├─ dying.ts          濒死求桃与死亡结算
│   │   ├─ judge.ts          判定流程（抽牌 → 改判 → 收尾）与 judgeGood
│   │   ├─ identity.ts       身份局规则：分配、胜负判定、击杀奖惩
│   │   ├─ general.ts        武将元数据查询与选将
│   │   ├─ general-skills.ts 一般武将技能注册表与实现（马超马术 mashu/铁骑 tieqi、张飞咆哮 paoxiao、批1–4 触发/锁定/转化类等；完整清单以 data 与 skills/general 主 spec 为准）
│   │   ├─ batch6-skills.ts  批6驱虎/烈刃/天义/流离/天香/好施/缔盟/固政/无双/离间/乱武（BATCH6_SKILL_FACTORIES；批次6-r2已正式过审；B3三项一般AI与好施finished守卫已修并由R-final-b6b7核销关闭，无双求闪横幅第1/2张等未做项作为非阻断残留保留）
│   │   ├─ batch7-skills.ts  批7涅槃/放逐/据守/悲歌/断肠/放权/巧变（BATCH7_SKILL_FACTORIES；批次7已正式通过/已过审，G1-03成本时点为刻意偏离Chibi决策B留档）
│   │   ├─ batch8-skills.ts  批8不屈/观星/断粮/连环/火计（BATCH8_SKILL_FACTORIES，注册进 general-skills；批次8-r2经R-gx-guanxing GX定向复核正式通过/已过审，GX-R1-01关闭；DL-03残余R1一般由owner接受为简单AI边界非阻断保留，不称完全关闭）
│   │   ├─ pindian.ts        批6拼点模板（K13/A1、同点发起者没赢、公开亮牌与Pindian弃牌；批6-r2已正式过审）
│   │   ├─ active-skills.ts  批5出牌阶段非牌主动技能通道与八条基础主动技（制衡/苦肉/反间/结姻/直谏/青囊/强袭/仁德；批次5-r2已过审）
│   │   ├─ lord-skills.ts    七个主公技实现：护驾 hujia、颂威 songwei、激将 jijiang（响应+批7主动使用支）、若愚 ruoyu、救援 jiuyuan、黄天 huangtian（批7任意时点主动行动）；血裔 xueyi 经 general-skills 注册，规则归 skills/lord
│   │   ├─ session.ts        开局编排（建房、发牌、选将、跑到结束）
│   │   ├─ equipment-skills.ts 17 件装备的技能与注册表（防具/武器/坐骑）
│   │   ├─ agent.ts          Agent 接口：人类与 AI 的唯一汇合点
│   │   ├─ presenter.ts      Presenter 接口 + UI 通知枚举。引擎只认接口
│   │   ├─ rng.ts            确定性随机数
│   │   ├─ deck.ts           牌表读取与具现化（读 src/data/cards.json）
│   │   ├─ card.ts           虚拟牌与子牌的纯函数
│   │   ├─ card-moves.ts     牌的移动通道：moveCardsAtomic + 两个可拦截事件
│   │   ├─ wrapped-card.ts   房间级可变牌面（改判/改花色/旗标）
│   │   ├─ equipment.ts      装备元数据查询（读 src/data/equips.json）
│   │   ├─ card-def.ts       牌型行为定义面：CardDef 接口 + 默认实现 + 注册表
│   │   ├─ exp-pattern.ts    表达式解析与匹配（牌名/花色/点数三段）
│   │   ├─ card-limitation.ts 处理方式下的禁限规则
│   │   ├─ card-use.ts      用牌的唯一入口（useCard 主流程 + usableCardsOf 候选 + 目标校验与排序）
│   │   ├─ settlement.ts    单目标结算 cardEffect（可被抵消的判定入口）
│   │   └─ index.ts          公开入口。web 层与测试只从这里 import
│   ├─ ai/                AI 实现（读引擎状态，不碰 DOM）
│   ├─ web/               浏览器层（phase45 仍是产品入口、仍内嵌引擎，**未切换成远程客户端**）：渲染、输入、HumanAgent、种子解析（seed.ts）、节拍表（pace.ts，快/慢档）、样式、五谷公共展示状态（grace.ts，phase42）、原位选牌纯状态（card-plans.ts，phase43）、开局设置与操作时限纯状态（setup.ts，phase44）。phase45 起 `log.ts`/`names.ts` 只 re-export `src/shared`；`human-agent.ts` 的 fallback 委托 `shared/timeout-policy` 并再导出；`setup.ts`/`seed.ts` 委托 `shared/game-setup` 并再导出
│   ├─ protocol/          协议 v1 纯 DTO/常量/错误码/手写守卫 `parseClientMessage`/`parseServerMessage`（`types.ts`、`guard.ts`、`index.ts`；零 engine/ai/web/server/shared/Node/DOM 依赖）
│   ├─ shared/            纯领域共享策略（唯一一份）：`log.ts`、`names.ts`（原 web 实现移入，读 data JSON 与 engine 只读类型）、`timeout-policy.ts`（fallbackCardValue/forcedFallback/fallbackFor 11 类）、`game-setup.ts`（模式/人数/时限映射与 successorSeed）
│   ├─ server/            Node 权威后端（phase45 实现交付，2026-12-30 独立审查签收并归档；旧 Web 仍内嵌引擎，产品未切换）：`session/{clock,channel,remote-human-agent,game-session,host}.ts`、`outbox.ts`、`projection/{viewer,events,hints}.ts`、`http/static.ts`、`transport/ws-adapter.ts`、`main.ts`。传输无关核心只认 OutboundPort/Clock/Scheduler；只有 ws-adapter/static 懂 ws/http
│   └─ data/
│       ├─ *.json         我们手写的权威数据（cards.json 108 张牌表、equips.json 装备元数据、
│       │                  generals.json 51 将、skills.json 技能名与描述）。入 git
│       └─ generated/     从参照仓库抽取的生成物。**不入 git**，可随时重建
├─ tests/                 单测 + 固定种子集成测 + 自对弈冒烟；phase45 新增 `tests/protocol/`、`tests/shared/`、`tests/server/`（`tests/server/support/` 为 fake clock、内存 transport、协议 bot、直驱回放、WS 传输夹具）
├─ protocol/fixtures/v1/  协议 v1 语言无关 JSON 夹具（合法客户端/服务端帧、11 类 prompt、11 类 answer、非法清单 `invalid-client.json`/`invalid-server.json`）
├─ tsconfig.server.json   Node 专用类型检查（ES2022 lib、types node、无 DOM；含 server/protocol/shared/engine/ai 与 tests/protocol、tests/server）
├─ pnpm-workspace.yaml   仅 `allowBuilds: esbuild: true`（pnpm 11 项目级允许 esbuild 安装脚本；未改全局配置）
├─ dist-server/           `pnpm build:server` 产物 `server.mjs`（ignored，可重建）
└─ tmp/                   临时产出（探针脚本、审查中间物、一次性核对工具）。**不入 git**，可随时删；phase45 交付证据在 `tmp/phase45-backend/`、独立审查在 `tmp/review-phase45/`、文档收尾在 `tmp/docs-cleanup-phase45/`
```

## 硬约束

1. **引擎零浏览器 API。** `src/engine/**` 与 `src/ai/**` 禁止 import `src/web/**`，禁止引用 `window`/`document`/`fetch`/`Image`/`Audio`/`localStorage`/`navigator`，禁止 `Math.random`。由 `eslint.config.js` 强制。phase45 起同一配置另强制：`src/protocol/**` 只依赖自身与 ES 标准库（禁 engine/ai/web/server/shared/Node/DOM/定时器/随机）；`src/shared/**` 只允许自身、engine 只读、data JSON（禁 web/server/protocol/ai/Node/timer/crypto/随机）；`src/server/**` 禁 `src/web/**`、DOM globals、`Math.random`（随机走 `node:crypto` 或 `room.rng`）；`src/engine/**`+`src/ai/**` 另禁 server/protocol/shared 与 Node 内置模块。`src/web` 对 engine/ai 的禁令与 Web bundle 纯度检查留到 phase46。
   - 原因：引擎将来可能原样搬到 Node 做联机服务端。任何一处 DOM 依赖都会让搬运变成重写。
2. **随机数只能走 `room.rng`。** 洗牌、判定、随机选将、AI 随机决策全走它。同一个种子必须复现同一局，否则 AI 自对弈测试与 bug 复现都失效。
3. **所有询问都是 `Promise`。** 引擎不阻塞、不轮询、不用回调。人类与 AI 都通过 `Agent` 接口应答，Room 不区分人机。
4. **引擎永不 import UI，UI 只订阅引擎。** 引擎通过 `Presenter.onNotify` 发布通知；引擎 `await` 该回调的时机就是「等动画播完」的时机。人类输入通过 `HumanAgent` 注入。

## 命名约定

- OpenSpec change 一律命名为 **`phaseNN-<kebab-描述>`**，NN 为两位序号（`phase01`、`phase02`……`phase22`），序号即 `docs/decisions/20261012-M1变更切分与依赖顺序.md` 里的实施序号。例：`phase01-add-standard-108-deck`。这样 `openspec list` 一屏就能看出实施顺序。
  - **唯一破例形式**：某个 change 在规划期被判定过大时，可拆成 `phaseNN-<前半>` 与 `phaseNNb-<后半>`。**拆之前先改切分决策档**，并在那里写清拆分理由与新的依赖行。不允许出现 `phase14a`/`phase14c` 这类多于一个后缀的形式。
  - **`phaseNNb` 眼下没有在用的例子**：唯一用过的一次（`phase14b`）已于 2026-10-16 改回独立序号 **`21`**——因为它实际排在最后（`20` 之后），而「序号即实施序号」是这条约定存在的理由。改名经过见 `docs/decisions/20261012-M1变更切分与依赖顺序.md` 的「追加：`14b` 更名为 `21`」。**破例形式本身保留**，只是别把它当成默认做法。
- **真实编号固定、空号永不复用（2026-12-29 校正；2026-12-30 phase45 归档后补记）**：真实 change 编号 `phase01`–`phase35`、`phase38`–`phase45` 共 **43 个**（全部已归档）保持稳定；**编号 36、37 是空号，从未分配，永不复用、也不得当作审查轮别名**。`phase45`（`openspec/changes/archive/2026-12-30-phase45-authoritative-backend-foundation/`）是真实 change，已独立审查签收并归档；下一新 change 从 **`phase46`** 起顺延。
- **只有真 change 才能用 phaseNN**：仅 `openspec/changes/<phaseNN-name>/`（active）或 `openspec/changes/archive/YYYY-MM-DD-<phaseNN-name>/`（归档）算 phaseNN。审查轮、定向复核轮、修复轮、finding/建议编号一律用不含 `phase` 的稳定标识。现行两组：终审轮 **`R-final-b6b7`**（批次6/7/8 最终复验/核销，证据 `tmp/review-final-b6b7/`）；观星GX定向复核轮 **`R-gx-guanxing`**（证据 `tmp/review-gx-guanxing/`）。finding `GX-R1-01`、建议 `GX-R2-S1`；观星分配测试 `tests/batch8-guanxing-allocation.test.ts`。ignored 历史审查报告正文旧自称不改；tracked 文档/规范/注释已统一新名。
- 卡牌 `objectName`、技能名、武将名一律沿用参照仓库的 key（拼音小写，如 `slash`/`jianxiong`/`caocao`）。**不要自创**，否则素材与文本映射断裂。
- 素材路径用参照仓库的命名。放进 `public/` 后：文件是 `public/assets/image/card/<objectName>.png`，URL 是 `/assets/image/card/<objectName>.png`；武将卡面 `…/image/general/<pinyin>.jpg`（由 `image/generals/card/<pinyin>.jpg` 拷来）；技能语音 `…/audio/skill/<skill><n>.ogg`。拷贝脚本只复制，不做任何图像处理（见下「素材许可」）。
- 中文文本不进代码，代码里只用 key。卡牌名、技能名、技能描述、询问提示、台词全部走 key。
  - **M1 期（历史）**：文本集中在手写的 `src/data/cards.json`（牌名与效果描述）与 `src/data/skills.json`（技能名与描述）。这两个文件是手写的权威数据，**入 git**。M1 文本量小（32 个牌型：3 基本 + 12 锦囊 + 17 装备，另有 4 个主公技；2026-12-28 晚 `skills.json` 增马超的 `mashu`、`tieqi` 共 6 条；2026-12-29 增张飞的 `paoxiao` 共 7 条），手写比写脚本更快也更准。
  - **现行（截至 2026-12-29 批次8交付后）**：文本仍手写于 `src/data/*.json` 并作为单一事实源：`cards.json` 108 张牌表（未改）、`equips.json` 17 件装备、`generals.json` 51 将、`skills.json` **85 条（7 主公技 + 78 一般技能 key；generals 一般技能引用 79 次含 mashu 复用）**、`virtual-cards.json` 3 条虚拟军争牌元数据（不入牌堆）。`scripts/extract-lang.mjs` 与 `src/data/generated/` 文本尚未启用；后续是否切换抽取按 M2 重排再定。具体条数与绑定以数据、实现、测试及 `openspec/specs/skills/general|skills/lord` 为准，不要在本文件维护逐技能清单。

## 参照仓库

`D:\GitRepository\QSanguosha`（QSanguosha-Hegemony 分支，2022 年后停更）。

- **只读。** 不修改、不在其中执行构建、不提交。它是规则与素材的参照系。
- 它是 C++/Qt 桌面程序，**本体只有国战规则**。身份局的身份分配、主公技、选将、胜负判定与击杀奖惩**不能拿它当来源**（`src/server/gamerule.cpp:920 getWinner` 与 `:901 rewardAndPunish` 是国战语义），必须照官方身份局规则自写。但**调用位置**可以参照（例如死亡后 `BuryVictim` 的处理在 `gamerule.cpp:731-756`）。
- 它的事件总线与技能接口形状是本项目的骨架来源：`src/core/structs.h`（事件枚举）、`src/core/skill.h`（技能基类族）、`src/server/roomthread.cpp`（触发排序）、`src/server/room.cpp`（伤害/濒死/死亡链）、`src/server/gamerule.cpp`（阶段工作）。
- 它用 `QSemaphore` 把异步询问伪装成同步阻塞（`room.cpp` 的 `getResult`）。**这个做法不能照搬**，本项目一律 `Promise`。

### 取外部资料（规则/牌表/技能文本）

- **参照仓库提供不了牌堆组成**（它是国战牌堆），也**没有主公技、没有身份局规则、没有左慈**。这几块要去 biligame 三国杀 Wiki 取。
- **访问方式**：直连 `wiki.biligame.com` 返回 `567`（WAF 按出口 IP 拦）；走本机代理可过：`curl -x http://127.0.0.1:7890 …`。请求间隔 **≥3 秒**，连发会被限流。
- **取数据接口**：`api.php?action=parse&page=<页面名>&prop=wikitext&format=json`（原始 wikitext，比 HTML 干净）。找页面名用 `action=query&list=search&srsearch=<关键词>`。SemanticMediaWiki 动态渲染的页面（如 `激将` 这类消歧页）wikitext 里没有正文，改用 `prop=text` 取渲染后 HTML 再剥标签。
- **口径陷阱**：wiki 分 `sgs`（桌游）与 `sgsol`（OL/线上）两套。技能普遍有「经典」与「界」两版，**一律锁「经典」**（取 `|经典技能描述=` 字段）；「界」是 OL 强化版，规则与线下不同。
- **版权**：wiki 正文按 CC BY-SA 系授权，**不要搬进仓库**。抓下来的原文本地放在 `docs/reference/`（已在 `.gitignore`），仓库里只落我们自己写的规则表述与事实性数据，并标注来源。
- 已验证可取的页面：`标准包卡牌`、`军争篇卡牌`（sgsol）、`主公技`、`护驾`/`激将`/`救援`/`黄天`、`左慈`/`化身`/`新生`、`青龙偃月刀`/`方天画戟`/`寒冰剑`/`仁王盾`。

## 素材许可（重要，别踩）

- **代码**：GPLv3。本项目若分发，整体须 GPLv3 兼容。
- **素材**（`image/`、`audio/`、`font/`、`skins/`、`hero-skin/`、`resource/`）：**CC BY-NC-ND 4.0**。含义：
  - **署名**必须：见 `NOTICE`。
  - **非商业**：不得用于任何商业用途。
  - **禁止演绎**：不得改图、裁剪、重新压缩、抠图、做精灵图、调色。只能原样引用。
- 因此：`scripts/sync-assets.mjs` 只做复制，不做任何图像处理；`public/assets/` 不入 git（体积 109M+，且避免随仓库再分发）。

## 命令

```bash
pnpm dev        # 开发服务器
pnpm build      # 类型检查 + 生产构建
pnpm test       # 单测与集成测（vitest run）
pnpm lint       # ESLint，含引擎边界规则 + phase45 protocol/shared/server/engine/ai 边界（`no-restricted-imports/globals/syntax` 真实生效）
pnpm build:server # phase45：`tsc --noEmit -p tsconfig.server.json`（无 DOM Node 类型检查）+ esbuild 打包 `src/server/main.ts` → `dist-server/server.mjs`（ESM、node24、ws external、带 sourcemap）
pnpm test:server  # phase45：只跑新增 `tests/protocol tests/shared tests/server`（`pnpm test` 仍自动包含全部 tests/**/*.test.ts）
node dist-server/server.mjs --port 0 [--static <fixture>]  # phase45 手工黑盒：stdout 只写一行 ready JSON 握手（port/origin/token），诊断走 stderr；**不是产品入口**，不默认指向 `dist/`，无 `pnpm start`
```

改完代码必须跑 `pnpm lint && pnpm test`，不要只改不验。phase45 起服务端改动还须跑 `pnpm build:server`（含 server 专用 tsc）；主 spec 校验用 `pnpm exec openspec validate protocol/wire-v1 --strict`、`server/session-authority`、`server/node-host`（或 `openspec validate --all`）。已归档的 phase45 不再是 `openspec validate <change-name>` 的合法目标。

**phase45 交付事实（2026-12-30：实现交付，独立审查签收，已归档）**：权威后端基础已落盘并可独立运行——`pnpm install`/`lint`/`test`（113 files / 1713 tests，含旧 104 文件 1604 例零断言改动全过）/`build`（旧 Web 产物仍出 `dist/`、仍内嵌引擎）/`build:server`/归档前 `openspec validate --strict` 均 exit 0；`node dist-server/server.mjs --port 0 --static <fixture>` 用真实 Node 24 WebSocket 客户端打完 1v1 seed=42。固定种子真实 1v1/5 人局经协议完整终局并与进程内直驱真实引擎的胜方/全员身份/最终 ViewerState/完整日志逐项一致；11 类 prompt 均在真实引擎固定种子局出现。**独立对抗审查报告 `tmp/review-phase45/report.md`（2026-12-30）结论可签收，未发现阻断/重要/一般功能或安全缺陷，无需退修；非阻断建议保留未修**（hints 未知技能上下文、真实慢 socket 未压测、`trySend` 非 OPEN 返回 true 语义、`handleRestart` 极端 TTL，详见决策档「后续phase46注意」）。官方 CLI 已于 2026-12-30 归档至 `openspec/changes/archive/2026-12-30-phase45-authoritative-backend-foundation/`，主 spec 新增 `protocol/wire-v1`、`server/session-authority`、`server/node-host`（合计 24 Requirements / 51 Scenarios）；归档后 `openspec list` active 0、`openspec list --archived` 43 个、`openspec validate --all` 26 specs passed（旧 `--all --strict` 的 3 个失败项为既有 warning，非本批引入）；收尾记录 `tmp/docs-cleanup-phase45/report.md`。**旧 Web 仍内嵌引擎且仍是产品入口，未切换成远程客户端；未实现 Web→远程客户端/删除内嵌路径/lint Web 禁令/`pnpm start`/dev 代理（phase46 待另立 change）；未续玩/Godot/stdio；未 owner 人工验收。** 依赖仅新增运行时 `ws` 与开发 `esbuild`/`@types/node`/`@types/ws`；命令输出与偏差记录见 `tmp/phase45-backend/report.md` 与 `docs/decisions/20261230-权威后端与多客户端架构.md`。

## 工作流

- **OpenSpec**：本项目已接入（`@fission-ai/openspec` 项目级 devDependency，`openspec/` 为规范目录）。新功能、行为变更、跨文件改动先走提案：`/opsx:propose`，实现完成后 `/opsx:apply` 与 `/opsx:archive`。改本文件或改架构这类「规范先行」的动作，先提 OpenSpec change 再动手。
- **计划 SOP**：`/gg-plan`（`.claude/skills/gg-plan/`）。需求澄清只问阻塞点 → 进 plan mode → 调研与影响分析 → 最小范围 → 大工程先做方案对抗审查 → 呈现 plan 等你确认 → **确认后才** `/opsx:propose`。
- **实施 SOP**：`/gg-apply`（`.claude/skills/gg-apply/`）。实施 → **编码 agent 与审查 agent 分离的对抗式审查** → 审查-修复循环（默认 3 轮）→ 类型检查/构建 → 启动应用交你人工测试。编码三原则：最小范围、无过度功能、不破坏既有功能。
- **Ponytail**（项目级已启用，见 `.claude/settings.json`）：反过度工程。最小完整改动，不留「将来可能用」的代码。
- **Caveman**（用户级已生效）：输出压缩，不压缩技术事实。

## 质量要求

- 新技能、新卡牌必须有针对性单测（给定状态 + 事件，断言触发/成本/效果）。
- 引擎改动必须过固定种子的自对弈冒烟测，它是抓异步死锁最有效的手段。
- 不用 `Math.random`（走 `room.rng`）、不写绕过标记、不为让测试通过而改断言。找根本原因。
- 技能实现以参照仓库 C++ 实现 + 官方规则为来源，不凭记忆写。

## 清理规则

- `tmp/` 是临时产出，可随时整个删掉。探针脚本、审查中间物、一次性核对工具都放这里，**不要写到项目外**（桌面等）。
- `public/assets/`、`src/data/generated/` 是生成物，可随时删掉重建（跑对应脚本）。`dist-server/` 是 `pnpm build:server` 产物（ignored，可重建）。
- `src/data/*.json` 是手写的权威数据，**不可删**。
- `docs/prototype/assets/` 是原型用的素材副本，可随时删；重建方式见 `docs/prototype/README.md`（无脚本，按文档里的源目录再拷一次）。
- 技能模板化后若某技能只剩骨架代码，删掉骨架，不要留「将来可能用」的死代码。

## 里程碑

| 里程碑 | 内容 | 状态 |
|---|---|---|
| M0 | 骨架：工程、引擎空壳、假牌局跑通；**修订后 M0：1v1 人机验收**（1 人类 + 1 AI，随机先后手，双方 5 候选，起手 4 张、先手首回合摸 2，严格玩家可见出牌日志） | 口径与实现完成；修订后验收口径由 `phase23`（`openspec/changes/archive/2026-12-29-phase23-add-1v1-acceptance-and-play-log/`）落地，change 已于 2026-12-29 归档；owner 人工验收项未单独记录，保持未勾 |
| M1a | 事件总线 + 回合驱动 + 基本牌（杀/闪/桃）+ 距离 | 完成（change 01–10 已归档） |
| M1b | 锦囊 + 装备（含无懈可击、判定牌、延时锦囊） | 完成（change 11–14 已归档；`21` 的 5 件装备已在 `phase21` 补齐） |
| M1c | 身份分配 + 选将 + 主公技 + 胜负判定 + 击杀奖惩 | 完成（change 15–17 已归档；三个 change 的人工验收项留空归档） |
| M1d | 一局完整身份局：简单 AI + DOM UI | 实现与交付完成；相关 change 全部归档（见下方归档段）。phase18–21：AI 基础策略、牌桌 UI、身份局会话、5 件装备，均有实现与测试；phase23：修订后 M0 的 1v1 验收与严格出牌日志；phase24：默认随机种子、51 将池、马超马术/铁骑；phase38：牌桌节拍与过程反馈（`pace.ts` 快/慢档）；phase41：终局「重新开始」整局重建、选将悬停信息、`#stage`+独立日志栏、手牌花色点数（r3 独立复核 `tmp/review-phase41-r3/report.md` 签收）；phase42：五谷延迟统一发放+公共五谷区（`tmp/review-phase42/report.md` 签收）；phase43：技能/武器原位选牌（`tmp/review-phase43/report.md` 签收）；phase44：开局设置（1v1/5人）+ 每次操作时限（`tmp/review-phase44/report.md` 签收；经 owner 授权已推 GitHub HEAD `1793c2a`）。**owner 人工验收/试玩项未单独记录者保留未勾，不宣称已人工验收；当前 AI 仍为简单档，不代表三档平衡 AI 完成。** |
| M1.5 | 军争篇 52 张（连环与属性伤害传导、酒、火攻、五件装备） | 未开始 |
| M2 | 当前将池 **51 将**（身份经典标准 25 + 风火林山 26）的剩余技能实装 + 三档 AI | 进行中（技能实装已到批次8）；截至 2026-12-29 批次8交付后 `skills.json` **85 条（7 主公技 + 78 一般 key）**、generals 一般技能引用 79 次（`mashu` 复用）、**51/51 将全部绑定一般 skills、0 白板**、7 将设 lordSkill（曹操/曹丕/刘备/刘禅/孙权/袁绍/张角；规则归 `skills/lord`）。批8新增周泰不屈、诸葛亮观星、徐晃断粮、庞统连环、卧龙火计并补全绑定；标准 `cards.json` 仍108张，虚拟军争牌仅三条元数据不入牌堆。审查状态：**张飞、批1/2a/2b、批3-r2、批4-r4、批5-r2、批6-r2、批次7、批次8-r2 正式过审共86条（审查口径，原81+批次8新增5）**；批次7经R-final-b6b7最终复审核销正式通过；批次8-r2经R-gx-guanxing GX定向复核正式通过，GX-01/GX-02/GX-03与GX-R1-01关闭；DL-03断粮AI残余R1一般已记录并由owner接受为简单AI身份边界、非阻断保留，不称完全关闭。全部实际 change 已于 2026-12-29 归档（phase25–phase35 等，含张飞与批次1–8）；人工验收项未单独记录者保留未勾，不宣称已人工验收。三档 AI 待后续；路线与状态见 `docs/decisions/20261229-M2技能补齐总览.md`；数据/主 spec 为事实源。 |
| M3 | 音效、台词、动画、回放、脚本固化 | 未开始 |

M1 已切成 **22 个 OpenSpec change**（每个可独立验收；原 20 个，`14` 拆出的那一半 2026-10-16 从 `14b` 改编号为 `21`；`22` 为 2026-10-18 追加的 UI 修订）。**序号↔change 名的路由索引与依赖链见 `docs/decisions/20261012-M1变更切分与依赖顺序.md`；每个 change 的范围与验收权威位置：active 为 `openspec/changes/<name>/`（当前为空），归档后为 `openspec/changes/archive/YYYY-MM-DD-<name>/`**。仓库外另有一份阶段性草案 `C:\Users\Administrator\.claude\plans\cheerful-strolling-galaxy.md`——它非权威、随 change 建立逐步作废，不要拿它当清单来源。

**归档现状（2026-12-30 phase45 归档后）**：实际独立 change 共 **43 个**（编号 phase01–phase35、phase38–phase45；36、37 为空号），**43/43 全部位于 `openspec/changes/archive/`**。其中 42 个为 2026-12-29 前归档：18 个旧归档（phase01–phase17 于 2026-10-14/15、phase22 于 2026-10-21）+ **24 个于 2026-12-29 归档**（phase18–phase21、phase23–phase35、phase38–phase44）；**第 43 个 `2026-12-30-phase45-authoritative-backend-foundation` 于 2026-12-30 由官方 CLI 归档**（独立审查 `tmp/review-phase45/report.md` 签收；主 spec 由 delta 新增三个 capability，`+24 Requirements / 51 Scenarios`，`0 modified / 0 removed`；归档后主 spec 仅补三份 Purpose 概述，Requirement/Scenario 正文与 delta 逐字一致；收尾记录 `tmp/docs-cleanup-phase45/report.md`）。`openspec list` active 为 0。主 spec `openspec/specs/` 共 **26 个 capability**：原 23 个 `ai/agent`、`app/one-vs-one`、`app/session`、`app/session-seed`、`cards/basic`、`cards/tricks`、`deck/standard-108`、`engine/{card-moves,card-system,card-usage-history,damage-and-death,distance,equipment,judge,settlement-interrupt,turn-flow}`、`rules/{general-selection,identity-mode}`、`skills/{general,lord}`、`ui/{play-log,table,table-feedback}` + 新增 `protocol/wire-v1`、`server/session-authority`、`server/node-host`（phase45 三份均无 validation warning，单独 `--strict` 均 valid）。归档时 phase18–20/23/24/38/39 的 ADDED 需求由官方工具补入主 spec；phase23 的 `rules/identity-mode` 与新 capability 最小同步，`skills/lord` 两条按批次7后现状合并（保留 1v1 敌方 AI 拒绝与界面提示，不倒退批次7边界与公开日志口径）；其余已同步的 change 用 `--skip-specs` 归档；phase40 为纯 Web 无 delta，按其 `.openspec.yaml` 的 `skip_specs: true` 归档。**人工验收/浏览器补录等历史未勾项一律保留未勾，phase45 亦未 owner 人工验收，不宣称 owner 已逐项人工验收。**

**收官与数据纠错时定下的偏离与口径更正**（与参照仓库不一致、或与本文档其它处不一致的地方）：
- `docs/decisions/20261014-phase08-10实施中的偏离与口径更正.md`（伤害/濒死/基本牌那批）
- `docs/decisions/20261015-phase11-14实施中的偏离与口径更正.md`（锦囊/无懈/判定/装备那批）
- `docs/decisions/20261017-phase21实施中的偏离与口径更正.md`（5 件装备、转化技与防具判据那批）
- `docs/decisions/20261228-修订后M0的1v1人机验收口径.md`（修订后 M0：2 人身份与随机先手、双方 5 候选、1v1 终局不发击杀奖励、AI 不资敌、玩家可见严格日志；`phase23`）
- `docs/decisions/20261228-标准版数据口径与纠错.md`（标准版数据官方核对：当时 60 将实为国战标准版名单、关羽/吕布体力上限 4、牌面与主公技文案纠错；只改数据文案，不动引擎判据与候选池。文末已追加：现行将池精简为 51）
- `docs/decisions/20261228-武将池精简与马超技能.md`（owner 实机反馈三项：默认随机种子用 Web Crypto、将池删 9 国战新增将留 51、马超实装马术/铁骑引擎层封【闪】与人机交互/日志；其余 46 将仍白板——phase24 时点，phase25 起张飞已实装）
- `docs/decisions/20261229-张飞咆哮与通用技能扩展.md`（owner 实机反馈首批补技能：张飞实装锁定技咆哮，复用 `slashLimitExtra` 与连弩同通道；响应/被迫用牌不计出牌阶段次数；其余 45 将与四主公将非主公技能仍待后续批次）
- `openspec/changes/archive/2026-12-29-phase24-add-machao-skills-random-seed-and-pool-51/`（phase24 的 proposal / design / tasks / specs 增量）
- `openspec/changes/archive/2026-12-29-phase25-add-paoxiao-and-skill-registry/`（phase25 的 proposal / design / tasks / specs 增量）
- `docs/decisions/20261229-M2技能批次1-锁定被动与同步钩子.md`（M2 批次1：13 新 key + 庞德复用 mashu；锁定被动/禁止判据/同步钩子/可选触发；部分将仅实装部分技能）
- `openspec/changes/archive/2026-12-29-phase26-add-batch1-general-skills/`（phase26 的 proposal / design / tasks / specs 增量）
- `docs/decisions/20261229-M2技能批次2a-判定改判与受伤触发.md`（批2a 10 技能、复验修复、D7 最终口径）与 `openspec/changes/archive/2026-12-29-phase27-add-batch2a-judgment-and-damage-skills/`
- `docs/decisions/20261229-M2技能批次2b-红颜与失牌技能.md`（红颜有效花色层、行殇/枭姬/连营、批次1复验修复）与 `openspec/changes/archive/2026-12-29-phase28-add-batch2b-redsuits-and-losing-card-skills/`
- `docs/decisions/20261229-M2技能批次3-阶段摸牌南蛮与完杀.md` 与 `openspec/changes/archive/2026-12-29-phase29-add-batch3-draw-and-savage-skills/`（批3，r2复验通过；change 2026-12-29 已归档，owner 人工验收未单独记录）
- `docs/decisions/20261229-M2技能批次4-转化牌模板.md` 与 `openspec/changes/archive/2026-12-29-phase30-add-batch4-view-as-skills/`、`openspec/changes/archive/2026-12-29-phase32-add-batch4-final-fixes/`（批4 ViewAs：V1/V2与最后P4B-02/R1/P4B-01/N2/UX修复；**批次4-r4最后修复通过，正式过审**；红颜 N1 已知未统一残留与建议见决策档）
- `docs/decisions/20261229-M2技能批次5-出牌阶段主动技.md` 与 `openspec/changes/archive/2026-12-29-phase31-add-batch5-active-skills/`（批5 主动技通道与八技，**批次5-r2 已正式过审**；仁德暗牌隐私实际字段与单机日志脱敏边界、强袭手牌/装备区武器与范围口径、青囊文案与 Chibi C++ isWounded 差异、保留未做建议见决策档）
- `docs/decisions/20261229-M2技能批次6-拼点伤害转移与进阶主动技.md` 与 `openspec/changes/archive/2026-12-29-phase33-add-batch6-skills/`（批6 11条，**批次6-r2 正式通过**；B1/B2/B4/W修复与B3三项一般AI、好施finished均由R-final-b6b7核销关闭；仅无双求闪第1/2张横幅等未做非阻断残留见决策档）
- `docs/decisions/20261229-M2技能批次7-主公技翻面额外回合与觉醒限定.md` 与 `openspec/changes/archive/2026-12-29-phase34-add-batch7-lord-flip-extraturn-skills/`（批7 11条：**批次7已正式通过/已过审**；G1-03成本时点保留原子取消为刻意偏离Chibi项目决策B留档）
- `docs/decisions/20261229-M2技能批次8-不屈观星断粮连环火计.md` 与 `openspec/changes/archive/2026-12-29-phase35-add-batch8-final-five-skills/`（批8 5条：周泰不屈/诸葛亮观星/徐晃断粮/庞统连环/卧龙火计；数据85/7主+78一般/79引用/51全绑定0白板；批次8-r2经R-gx-guanxing GX定向复核正式通过/已过审，GX-01/GX-02/GX-03与GX-R1-01关闭；DL-03断粮AI残余R1一般记录并由owner接受为简单AI身份边界、非阻断保留，不称完全关闭）
- `docs/decisions/20261230-权威后端与多客户端架构.md` 与 `openspec/changes/archive/2026-12-30-phase45-authoritative-backend-foundation/`（2026-12-30：owner 批准独立 Node 权威后端 + 多客户端方向；phase45 实现交付、**独立审查于 2026-12-30 签收** `tmp/review-phase45/report.md`（可签收，无阻断/重要/一般功能或安全缺陷，无需退修；非阻断边界与建议保留未修）、**已于 2026-12-30 由官方 CLI 归档**并同步主 spec 三 capability（`+24 Requirements / 51 Scenarios`）；旧 Web 仍内嵌引擎且仍是产品入口、产品未切换、phase46 待另立 change、未 owner 人工验收。新增 `src/protocol`（v1 手写守卫+`protocol/fixtures/v1/` 43 个 JSON）、`src/shared`（`log/names` 由 web 移入并留 re-export；`timeout-policy`、`game-setup` 单一来源）、`src/server`（`SessionHost/GameSession/RemoteHumanAgent/OutboxPresenter/ConnectionChannel`、`projectViewer/events/hints`、loopback `ws-adapter` + `http/static`、`main.ts` CLI）；依赖仅 `ws`+dev `esbuild/@types/node/@types/ws`；`pnpm build:server` 出 ignored `dist-server/server.mjs`，`pnpm test:server`。旧 Web 入口/`pnpm dev/build/test/lint` 产品行为未切换（`src/web/main.ts` 仅 `countdownTicker` 类型标注因 `@types/node` 调整）；规则/技能/AI/牌表/随机流零改动。验证：113 files/1713 tests（旧 104/1604 零改 + 新 9/109）、lint/build/build:server/openspec --strict 全绿；真实 1v1/5p 完整局、11 类 prompt 真实出现、Golden 8 例、逐 viewer/逐 wire 隐私扫描、真实 loopback WS/HTTP 黑盒、CLI bundle 1v1 全通过；独立审查独立复跑全部门禁与真实 CLI WS 整局 smoke 通过；归档后收尾见 `tmp/docs-cleanup-phase45/report.md`）
- `docs/decisions/20261229-M2技能补齐总览.md`（批次路线、数据事实、审查状态与 D7 口径的稳定入口）
- `docs/decisions/20261229-牌桌节拍与过程反馈.md` 与 `openspec/changes/archive/2026-12-29-phase38-polish-play-table-pacing/`（1v1 UX：节拍只挂 6 类通知导致同帧并发、牌静态替换无过程反馈；集中 `src/web/pace.ts` HOLD_MS 慢/快档、`#btnPace` 与 `?pace=`/`localStorage`、入场/描线/判定/受击叠层/回血飘字/中央字幕两行截断；引擎零改动；默认慢档 82.2s、快档 60.45s vs 原 49.5s）
- `docs/decisions/20261229-Web端终局重开选将悬停牌桌分区与手牌花色.md` 与 `openspec/changes/archive/2026-12-29-phase41-web-restart-select-tooltip-hand-suit/`（phase41；含 r1 审查返修：`seed.ts` 显式后继/默认新随机、`session-gate.ts` 代号闸门、`HumanAgent.dispose`、`Table.mount` 重入安全与 `#btnRestart` 真实按钮、`info.ts generalCandidateTooltip` 51 将全技能+7 主公技、`tooltip.ts placeAnchored` 牌桌内夹取、`#app > #stage + aside.log#logPanel` 独立分区、`names.ts cardFaceMark` 实体手牌花色点数角标；引擎/数据/AI 零改动；真实浏览器证据 `tmp/ui-restart-tooltip/`、r1 `tmp/ui-restart-tooltip-fix/`、r3 `tmp/ui-restart-tooltip-fix-r3/`；r3 独立复核签收 `tmp/review-phase41-r3/report.md`；change 2026-12-29 已归档，owner 人工验收未单独记录）
- `docs/decisions/20261229-五谷丰登延迟统一发放与公共五谷区.md` 与 `openspec/changes/archive/2026-12-29-phase42-amazing-grace-delayed-distribution-showcase/`（phase42 五谷丰登：owner item 84 明选**有意偏离官方/上游逐人立即获得**，改为全员选完由 `onUsed` 统一真实发放、余牌弃置；新增 `Notify.AmazingGracePicked/AmazingGraceFinished`；`src/web/grace.ts` 纯状态 + `Table#graceZone` 公共五谷区显示全部 N 张、已选原位灰化标人、人类单击/Enter/Space 直接应答真实 Card 不再弹 chooser、终态一次 render 同帧各人入手；`pace.ts` Picked 420/200、Finished 700/360、五谷亮出专属 600/260；日志「选择了」公开先行、「获得了」仅统一发放后成批出现；AI/Agent/随机流/其它牌规则与 item83 选牌改造未动；新增 engine 11+web 5 例，全量 102 files/1572 tests 绿；真实产品页证据 `tmp/phase42-wugu/`；独立审查 `tmp/review-phase42/report.md` 结论可签收（人工试玩验收归 owner）；change 2026-12-29 已归档，owner 人工验收未单独记录）
- `docs/decisions/20261229-Web端技能武器原位选牌统一.md` 与 `openspec/changes/archive/2026-12-29-phase43-web-inplace-card-selection/`（phase43，owner item83 明选：技能钮进入原位选牌模式/按下态、丈八保留点底栏武器进入同一状态；纯 Web `src/web/card-plans.ts` 从引擎既有候选派生实体源计划，不造牌、不改引擎合法候选/结算/AI/数据/随机流；手牌/装备槽三态冷蓝 eligible/金框✓ selected/压暗 blocked+role/tabindex/Enter-Space/焦点保持；删除 `HandView.extra`/虚拟与装备克隆/`.src-badge`/`selectedVirtualSubcardIds`，`handHeaderText` 只写真实手牌数；出牌 ViewAs 覆盖奇袭/武圣/龙胆出牌/国色/乱击/双雄/断粮/连环/火计/丈八及追刀借刀乱武窗口；连环同源使用/重铸显式意图分支；`select-cards`/`discard`/`card` 装备区真实候选原位投到底栏原槽，单牌即交 `select-cards 1/1` 与 `discard viewAs count1`，拼点/火攻展示/普通弃牌 1 张/多牌保留确定；响应 ViewAs 原位单牌即交、丈八响应两张原位 toggle+确定；新增 `tests/web-card-plans.test.ts`、更新 phase32-ux/web-r4；真实产品页证据 `tmp/phase43-cardsel/evidence/final/` 与 `report.md`；独立审查 `tmp/review-phase43/report.md` 结论可签收；change 2026-12-29 已归档，owner 人工验收未单独记录）
- `docs/decisions/20261229-开局设置与人类操作时限.md` 与 `openspec/changes/archive/2026-12-29-phase44-setup-modes-and-operation-timer/`（phase44，owner 2026-12-29 确认：开局设置两种产品模式「1v1 人机」默认 /「5 人身份局」沿用引擎既有5人配置，人类每次操作思考时限 30默认/60/120/不限时；纯 Web `src/web/setup.ts` 解析默认/非法回退/`setup=1` 强制设置/旧 `players|seed|seat|pace|debug` 直启兼容/`mode`/`timer`，不改引擎/AI/数据/随机流；`HumanAgent` 每条询问独立计时，30 保持原行为、60/120 到期沿用原 fallback、不限时 0 不启动定时器且不自动托管；banner+选将/选项/观星面板显示剩余秒或「不限时」无进度条，UI ticker 只刷计时节点且随重开/返回设置清理；终局主按钮「重新开始」沿用所选模式时限+显式种子后继 URL 同步+phase41 600ms短闩，新增次级「更改设置」清旧局回设置预选当前配置；新增 `tests/phase44-setup-timer.test.ts` 13例，全量104 files/1604 tests；真实 Chromium 证据 `tmp/phase44-setup-mode-timer/evidence/summary.json` 9场景126 checks 全PASS（含5人seed45真实出牌/电脑闪响应、60与120真实等31.5秒不误触发、不限时真实挂机33.6秒后手动出牌、两局真实终局验证重开与更改设置）；独立审查 `tmp/review-phase44/report.md` 结论可签收；经 owner 授权已推 GitHub HEAD `1793c2a`；change 2026-12-29 已归档（tasks 的人工验收勾选仍保留未勾））

**写新牌型或 M2 技能前先读这些。**

## 红线

- 不 push、不 rebase、不 `reset --hard`。需要时先问。
- 不修改 `D:\GitRepository\QSanguosha`。
- 密钥、token 不进代码、不进 commit、不进日志。
