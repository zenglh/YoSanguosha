# 三国杀网页版复刻 — 项目规范

本文件是本项目的最高约定。改规范先改本文件，再改代码。

## 项目定位

在浏览器里单机玩三国杀。首期目标：**身份局 5-8 人，1 个人类 + 6 个可调难度 AI**，能打完一整局并给出正确的胜负结算。

本期**不做**：联机/在线服务端、账号、匹配、排行榜、聊天、国战与双将、移动端适配。单机规则由本机 Node 权威后端承载（phase46 起 Web 为纯客户端），不做公网或多人服务。

扩展内容的纳入时机见 `docs/decisions/20261012-军争篇与风火林山的纳入时机.md`：**军争篇在 M1 之后作为 M1.5 单独做**（M1 保持官方标准版 108 张不变）；**风火林山 26 人已在当前将池内**；后续 M2 是否/如何再补将（于吉、董卓、邓艾、姜维、孙策、左慈等）待重排，不列为既定范围。

**将池口径**：`src/data/generals.json` 的 **51 将** = 身份局经典标准版 25 将 + 神话再临·风火林山 26 人（风 7，含张角；火 8；林 7；山 4），分布魏 14、蜀 14、吴 14、群 9。**不是官方身份局标准版名单**（其中仅 25 名属于经典标准版，26 名来自扩展包）。原《三国杀·国战》标准版名单里的 9 名国战新增将（乐进、甘夫人、丁奉、马腾、孔融、纪灵、田丰、潘凤、邹氏）已按 owner 2026-12-28 晚要求删除；于吉、董卓、邓艾、姜维、孙策、左慈本就不在池，不补。候选池是全部 51 将随机抽取，不设主公白名单、不缩池。数据核对、纠错项与不动引擎判据的决定见 `docs/decisions/20261228-标准版数据口径与纠错.md`；精简与马超技能见 `docs/decisions/20261228-武将池精简与马超技能.md`。

**已实装技能现状**：截至 2026-12-29 批次8交付后（旧经典 Chibi 2011）`src/data/skills.json` 共 **85 条 = 7 主公技（护驾 hujia、颂威 songwei、激将 jijiang、若愚 ruoyu、救援 jiuyuan、血裔 xueyi、黄天 huangtian，仅主公授予）+ 78 一般技能 key**；`generals.json` **51/51 将全部设一般 `skills`（引用 79 次，`mashu` 马超/庞德复用 → 去重 78）、0 白板**；**7 将设 `lordSkill`**（曹操 hujia、曹丕 songwei、刘备 jijiang、刘禅 ruoyu、孙权 jiuyuan、袁绍 xueyi、张角 huangtian）。批次8新增 5 一般 key：`buqu` 不屈(周泰)、`guanxing` 观星(诸葛亮)、`duanliang` 断粮(徐晃)、`lianhuan` 连环(庞统)、`huoji` 火计(卧龙诸葛亮)；补全周泰[buqu]、诸葛亮[kongcheng,guanxing]、徐晃[duanliang]、庞统[lianhuan,niepan]、卧龙[bazhen,kanpo,huoji]。标准 `cards.json` 仍 108 张未改；仅 `src/data/virtual-cards.json` 兵粮寸断/铁索连环/火攻三条元数据由技能生成虚拟牌，不入牌堆。审查状态：**张飞、批次1/2a/2b、批3-r2、批4-r4、批5-r2、批6-r2、批次7、批次8-r2 全部正式过审（审查口径合计 86 条 = 原 81 条 + 批次8新增 5 条）**。批次7复验退回项经R-final-b6b7最终复审核销正式通过（G1-03决策B留档）；批次8-r2经R-gx-guanxing GX定向复核正式通过：`tmp/review-gx-guanxing/gx/report.md` 关闭GX-01/GX-02/GX-03与GX-R1-01（无阻断/重要/一般残余，仅同分二级择优建议不阻断），观星AI `arrangeGuanxing` 位掩码DP全局最优一一分配，自然36局自有延时77次全部最优（严格regret0；严格次优0例、1例同分不同分配：seed4377同分19但两套算法分配不同、均最优且不改变判定/消耗；同分只保留先生成分配），自有闪电48次全安全0自伤。**DL-03断粮AI残余R1一般已记录并由owner接受为简单AI身份边界、非阻断保留，不称完全关闭/已修核销**。数据 `src/data//*.json` 与 `openspec/specs/` 主 spec 是单一事实源，路线与状态见 `docs/decisions/20261229-M2技能补齐总览.md`。

## 目录约定

```
├─ CLAUDE.md              本文件。项目规范
├─ NOTICE                 素材署名。素材许可见下
├─ index.html             唯一 HTML 入口，只挂 `/src/web/remote-main.ts`（无内嵌引擎；DOM 骨架与样式约定见 `src/web/ui/table.ts` 与 `src/web/style.css`）
├─ package.json           scripts：`dev`（node scripts/dev.mjs）、`build`（build:web && build:server）、`build:web`、`build:server`、`start`、`preview`、`test`、`test:watch`、`test:server`、`lint`；运行时依赖仅 `ws`，开发依赖见 lock
├─ .claude/               项目级配置与 SOP 技能：settings.json、skills/{gg-plan,gg-apply}
├─ openspec/              规范目录：changes/ 只放 active 提案（当前 0 个；phase47 已归档）、changes/archive/ 已归档 change（45 个，含 2026-12-30-phase45-authoritative-backend-foundation、2026-12-30-phase46-web-remote-client-cutover、2026-12-30-phase47-ticketless-loopback-bootstrap）、specs/ 主 spec（30 个 capability，含 protocol/wire-v1|wire-v2、server/{session-authority,node-host,product-host}、web/{remote-client,embedded-engine-removal}）
├─ docs/                  决策与依据。约定见 docs/README.md
│   ├─ 里程碑清单.md      人看的里程碑总表（M1 的 22 个 change + M1.5/M2/M3 草案）。**非权威，agent 不用它**
│   ├─ bug-log.md         缺陷记录（现象 → 根因 → 改法 → 状态），只追加不删
│   ├─ decisions/         决策存档，YYYYMMDD-<短名>.md（架构现状见 20261230-权威后端与多客户端架构.md）
│   ├─ prototype/         UI 原型（单文件 HTML + 重叠/交互自检）。素材副本不入 git
│   └─ reference/         外部资料的本地参考缓存（wiki 正文）。**不入 git**
├─ scripts/               Node 工具：`dev.mjs`（pnpm dev：esbuild watch 后端 → tmp/dev-server/server.mjs，重建成功同端口重启；Vite 127.0.0.1:5173 strictPort/HMR；proxy `/api/bootstrap`、`/ws` 保 Origin/Host；SGS_DEV_PORT 仅供测试注入）、`vite-client-boundary.ts`（构建期禁 Web 产物引入 engine/ai/server/node，供 vite.config.ts 与测试）、`sync-assets.mjs`（素材同步）。文本抽取脚本 `extract-lang.mjs` 尚未建，后续按重排决定
├─ vite.config.ts         产品边界插件（generateBundle 检查输出 chunk moduleIds）+ `optimizeDeps.noDiscovery` + dev proxy（`SGS_BACKEND_ORIGIN` 注入；不设 CORS）
├─ eslint.config.js       引擎/AI/protocol/shared/server/Web/client 边界规则（`no-restricted-imports/globals/syntax` 真实生效，探针测试验证）
├─ tsconfig.json          根类型检查（含 src/web/**、scripts/**、tests）；tsconfig.server.json 为 Node 无 DOM 检查（`exclude: []` 真覆盖 server/protocol/shared 与对应 tests）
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
│   │   └─ index.ts          公开入口。服务端/测试只从这里 import（Web 禁止 import engine）
│   ├─ ai/                AI 实现（读引擎状态，不碰 DOM；只在 Node 后端/测试中运行）
│   ├─ web/               **纯远程 Web 客户端**（phase46 起唯一生产 Web）。`remote-main.ts` 导入 style.css 并启动 `app.ts`（薄编排：WsTransport↔ClientStore↔ReplayRunner↔UI）；`client/**` 纯 DTO 状态/交互/ViewModel（无 DOM/engine/server/network/timer/storage/crypto）：store、replay、timers、plans、interaction、answers、playback、view-model、skills、info、grace、setup、pace、pointer-latch；`transport/ws.ts` 唯一网络/凭据层（同源 fetch `POST /api/bootstrap` + WS v2 `/ws`，token 仅闭包内存只发 hello）；`ui/**` 只读 ViewModel 的 DOM 渲染（table/guanxing/tooltip/stage/debug）；`style.css`。旧内嵌 20 个生产文件已删除（main/human-agent/log/names/request/answer/selection/card-plans/grace/r4-interactions/seed/session-gate/table/info/pace/setup/tooltip/stage/debug/pointer-latch）；Web 仅可 import protocol、`shared/names`、静态 data JSON 与自身（ESLint + Vite generateBundle 强制），`__sgsHandle.getState()` 仅返回 structuredClone 的客户端投影调试快照（无 token/ticket/隐藏信息）。旧引擎 UI 叙事测试仍直驱 engine，但只用 tests 专用 ScriptedAgent/legacy-prompt-adapter，不是生产路径；迁移台账 `tmp/phase46-web-cutover/test-migration.md`
│   ├─ protocol/          **协议 v2（产品只接受 v2）**纯 DTO/常量/错误码/手写守卫 `parseClientMessage`/`parseServerMessage`（`types.ts`、`guard.ts`、`index.ts`）。零 engine/ai/web/server/shared/Node/DOM 依赖；v1 合同冻结在 `protocol/fixtures/v1/` 与主 spec `protocol/wire-v1`，不协商不双解析（v1/未知版本 `UNSUPPORTED_VERSION`）
│   ├─ shared/            纯领域共享策略（唯一一份）：`log.ts`、`names.ts`（无 engine 依赖，Web/服务端共用纯标签）、`judge.ts`（describeJudge 无 engine runtime，日志与 verdict 同源）、`timeout-policy.ts`（11 类 fallback，只服务端 Remote/测试）、`game-setup.ts`（模式/人数/时限映射与 successorSeed，只服务端/测试）。可只读 engine 类型/data JSON，无 DOM/Node/timer/crypto/随机
│   ├─ server/            Node 权威后端与产品宿主：`session/{clock,channel,remote-human-agent,game-session,host}.ts`、`outbox.ts`、`projection/{viewer,events,hints}.ts`、`presentation/prompt-view.ts`（提示中文/交互政策，人类提示权威）、`http/{static,bootstrap}.ts`（bootstrap：phase47 起无票无有效 cookie 时仅对本机同源 127.0.0.1 允许源自授权发内存 token + 独立按端口 HttpOnly SameSite=Strict cookie；一次性 256-bit ticket 保留为可选兼容，显式无效票仍 401）、`transport/ws-adapter.ts`（只绑 127.0.0.1；`/ws`、`/api/bootstrap`、`/healthz` protocol 2；WS 仍须有效 token+Origin/Host）、`main.ts`（产品 CLI：默认 `dist/` realpath，`--port/--static/--origin/--no-open/--handshake`；普通 stdout/opener 只给 plain `http://127.0.0.1:<port>/`）。传输无关核心只认 OutboundPort/Clock/Scheduler；只有 ws-adapter/static 懂 ws/http；生产 `pnpm start`/`pnpm dev` 均经它运行规则
│   └─ data/
│       ├─ *.json         我们手写的权威数据（cards.json 108 张牌表、equips.json 装备元数据、
│       │                  generals.json 51 将、skills.json 技能名与描述、virtual-cards.json 3 条虚拟军争牌元数据不入牌堆）。入 git
│       └─ generated/     从参照仓库抽取的生成物。**不入 git**，可随时重建
├─ tests/                 单测 + 固定种子集成测 + 自对弈冒烟；`tests/protocol/`、`tests/shared/`、`tests/server/`（`tests/server/support/` 为 fake clock、内存 transport、协议 bot、直驱回放、WS 传输夹具）；根 `tests/web-client-*.test.ts`、`tests/web-protocol-fixtures.test.ts` 覆盖纯客户端层；`tests/support/{scripted-agent,legacy-prompt-adapter}.ts` 仅测试专用（引擎直驱叙事/脚本 Agent，非生产）
├─ protocol/fixtures/     语言无关 JSON 协议夹具：`v2/` 55 个（53 合法 = 20 客户端 + 33 服务端；2 非法清单 `invalid-client.json` 35 例、`invalid-server.json` 93 例）为现役契约；`v1/` 43 个（41 合法 + 2 非法清单）冻结仅历史，产品不读
├─ pnpm-workspace.yaml   仅 `allowBuilds: esbuild: true`（pnpm 11 项目级允许 esbuild 安装脚本；未改全局配置）
├─ dist/                  `pnpm build:web` 产物（Vite 纯远程 Web：index.html + assets/index-[hash].js/css；ignored，可重建）
├─ dist-server/           `pnpm build:server` 产物 `server.mjs`（Node ESM、external ws、带 sourcemap；ignored，可重建）
└─ tmp/                   临时产出（探针脚本、审查中间物、一次性核对工具）。**不入 git**，可随时删；phase46 交付证据 `tmp/phase46-web-cutover/`（H1/H2/C1 各有 `tmp/phase46-cutover-{h1,h2,c1}/`）、修复 `tmp/phase46-fix-h201/`、独立审查 `tmp/review-phase46/{report.md,r2.md}`、文档收尾 `tmp/docs-cleanup-phase46/`；phase47 实施证据 `tmp/phase47-loopback-access/`（报告、门禁日志、真实浏览器探针）、独立审查 `tmp/review-phase47/report.md`、文档收尾 `tmp/docs-cleanup-phase47/`
```

## 硬约束

1. **引擎零浏览器 API；Web 纯客户端边界由工具强制。** `src/engine/**` 与 `src/ai/**` 禁止 import `src/web/**`，禁止引用 `window`/`document`/`fetch`/`Image`/`Audio`/`localStorage`/`navigator`，禁止 `Math.random`。由 `eslint.config.js` 强制。同一配置另强制：`src/protocol/**` 只依赖自身与 ES 标准库（禁 engine/ai/web/server/shared/Node/DOM/定时器/随机）；`src/shared/**` 只允许自身、engine 只读、data JSON（禁 web/server/protocol/ai/Node/timer/crypto/随机）；`src/server/**` 禁 `src/web/**`、DOM globals、`Math.random`（随机走 `node:crypto` 或 `room.rng`）；`src/engine/**`+`src/ai/**` 另禁 server/protocol/shared 与 Node 内置模块。**phase46 起 Web 边界已激活并生效**：`src/web/**` 禁 engine/ai/server/Node 内置/`ws`/非白名单 shared（`shared/{log,timeout-policy,game-setup,judge}` 禁止；只允许 protocol、`shared/names` 与静态 data JSON；DOM 仅 transport/ui/app 可用）；`src/web/client/**` 纯层另禁 window/document/navigator/fetch/WebSocket/storage/performance/timers/crypto/globalThis/process/Buffer/`Math.random` 及反向依赖 transport/ui/app。`vite.config.ts` + `scripts/vite-client-boundary.ts` 在 `generateBundle` 检查所有输出 chunk moduleIds，出现 engine/ai/server/`node:*` 即构建失败；`tests/server/eslint-boundaries.test.ts` 与 `tests/server/vite-boundary.test.ts` 用真实正反探针证明规则触发。生产 Web 包无 engine/ai/server/node 模块；`__sgsHandle.getState()` 只返回 structuredClone 的客户端投影快照，不含 token/ticket/隐藏信息。
   - 原因：引擎将来可能原样搬到 Node 做联机服务端。任何一处 DOM 依赖都会让搬运变成重写。
2. **随机数只能走 `room.rng`。** 洗牌、判定、随机选将、AI 随机决策全走它。同一个种子必须复现同一局，否则 AI 自对弈测试与 bug 复现都失效。
3. **所有询问都是 `Promise`。** 引擎不阻塞、不轮询、不用回调。人类与 AI 都通过 `Agent` 接口应答，Room 不区分人机。
4. **引擎永不 import UI，UI 只订阅引擎。** 引擎通过 `Presenter.onNotify` 发布通知；服务端 `OutboxPresenter` 同步冻结观众投影与日志后立即返回，`await` 不再等客户端动画或网络 ack（客户端本地回放自己的节拍，ack 只释放下一 prompt）。人类输入经 `Agent` 接口注入：生产路径是服务端 `RemoteHumanAgent`（经协议收发），测试才用脚本 Agent 直驱。

## 命名约定

- OpenSpec change 一律命名为 **`phaseNN-<kebab-描述>`**，NN 为两位序号（`phase01`、`phase02`……`phase22`），序号即 `docs/decisions/20261012-M1变更切分与依赖顺序.md` 里的实施序号。例：`phase01-add-standard-108-deck`。这样 `openspec list` 一屏就能看出实施顺序。
  - **唯一破例形式**：某个 change 在规划期被判定过大时，可拆成 `phaseNN-<前半>` 与 `phaseNNb-<后半>`。**拆之前先改切分决策档**，并在那里写清拆分理由与新的依赖行。不允许出现 `phase14a`/`phase14c` 这类多于一个后缀的形式。
  - **`phaseNNb` 眼下没有在用的例子**：唯一用过的一次（`phase14b`）已于 2026-10-16 改回独立序号 **`21`**——因为它实际排在最后（`20` 之后），而「序号即实施序号」是这条约定存在的理由。改名经过见 `docs/decisions/20261012-M1变更切分与依赖顺序.md` 的「追加：`14b` 更名为 `21`」。**破例形式本身保留**，只是别把它当成默认做法。
- **真实编号固定、空号永不复用（2026-12-29 校正；2026-12-30 phase47 归档后补记）**：真实 change 编号 `phase01`–`phase35`、`phase38`–`phase47` 共 **45 个**（`phase01`–`phase47` 的 45 个全部已归档，active 0）保持稳定；**编号 36、37 是空号，从未分配，永不复用、也不得当作审查轮别名**。`phase45`（`openspec/changes/archive/2026-12-30-phase45-authoritative-backend-foundation/`）、`phase46`（`openspec/changes/archive/2026-12-30-phase46-web-remote-client-cutover/`）与 `phase47`（`openspec/changes/archive/2026-12-30-phase47-ticketless-loopback-bootstrap/`）均已独立审查签收并归档；下一新 change 从 **`phase48`** 起顺延。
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
pnpm dev         # 一条命令开发：scripts/dev.mjs 起 esbuild watch 后端（产物 tmp/dev-server/server.mjs，重建成功同端口重启、失败保留旧后端并报错）+ Vite 127.0.0.1:5173 strictPort HMR；proxy /api/bootstrap 与 /ws 到后端动态端口（保 Origin/Host、不设 CORS）；SGS_DEV_PORT 仅供测试注入其它端口；5173 被占清晰失败、不杀旧进程；phase47 起首启/后端重启只打印 plain http://127.0.0.1:<devPort>/（默认 http://127.0.0.1:5173/；无 #launch/ticket/token，--handshake 原始行不转发），浏览器直接打开该普通 URL 即玩，不需要 ticket；旧 #launch=<ticket> 仅可选兼容
pnpm build       # = pnpm build:web && pnpm build:server：双产物 dist/（Vite 纯远程 Web）与 dist-server/server.mjs
pnpm build:web   # tsc --noEmit && vite build → dist/；generateBundle 边界插件拒绝 Web 产物含 engine/ai/server/node
pnpm build:server # tsc --noEmit -p tsconfig.server.json（无 DOM Node 类型检查）+ esbuild 打包 src/server/main.ts → dist-server/server.mjs（ESM、node24、ws external、带 sourcemap）
pnpm start -- --no-open --port 0   # 产品入口（= node dist-server/server.mjs）：同源托管已构建 dist/ + /ws；默认动态端口并自动打开系统浏览器；--no-open 不开浏览器，--port 0 动态端口或显式端口；stdout/自动打开/失败提示只用普通 sanguosha: http://127.0.0.1:<port>/（phase47 起无 #launch/ticket；不含 token；浏览器直接打开该普通 URL 即玩，ticket 已非必需；旧 #launch 可选兼容）；未 build/缺 dist 或端口冲突非零退出且报错可读
pnpm preview     # = node dist-server/server.mjs --no-open（同源产品，不自动开浏览器）
pnpm test        # 全部 vitest run（含 protocol/shared/server/web-client 与旧引擎 UI 测试）
pnpm test:server # 只跑 tests/protocol tests/shared tests/server
pnpm lint        # ESLint 全量：engine/ai/protocol/shared/server + Web 禁 engine/ai/server/node/ws/非白名单 shared + client 纯层禁 DOM/network/timer/storage/crypto/random，含测试探针
```

改完代码必须跑 `pnpm lint && pnpm test`，不要只改不验。phase46 起 Web 或服务端改动还须跑 `pnpm build`（同时验证 Web 边界与 server 无 DOM tsc/esbuild）；只动服务端可跑 `pnpm build:server`。主 spec 校验用 `pnpm exec openspec validate <capability> --strict`：现役 `protocol/wire-v2`、`server/product-host`、`server/node-host`、`web/remote-client`、`web/embedded-engine-removal`（历史合同 `protocol/wire-v1`、`server/session-authority` 仍 valid）；或 `pnpm exec openspec validate --all`（2026-12-30 phase47 归档后 exit 0，30 passed / 0 failed = 30 主 spec；归档前含 active phase47 change 时为 31 passed / 0 failed）；`--all --strict` 仍会因既有 warning 非零（exit 1，27 passed / 3 failed），失败项为 `cards/tricks`、`engine/equipment`、`ui/table-feedback`（非 phase46/47 引入）；phase47 同步后的主 spec `server/product-host`、`web/remote-client` 单独 `--strict` 均 valid。已归档的 phase45、phase46、phase47 不再是 `openspec validate <change-name>` 的合法目标。`openspec list` active 0（`No active changes found.`）、`openspec list --archived` 45（phase47 归档时 22/23 tasks=20 项实施 + 2 项收尾已勾，owner 人工验收 1 项未勾）。

**当前架构与交付状态（2026-12-30 phase47 独立审查签收并归档后；以下 phase46 及更早为已归档基线/沿革）**：

- **phase47 免票 loopback 同源自授权（独立审查签收，已归档）**：owner 反馈 phase46 后 dev/产品都必须用一次性 `#launch=<ticket>` 链接，且旧链接（过期/已消费/dev 后端重建换票）点开始只在设置页出现弱样式提示像无响应。`src/server/http/bootstrap.ts` 增必填 `trustedLoopback`（仅 `ws-adapter` 实际只绑 `127.0.0.1` 后传 `true`）：无 `ticket` 且无有效 cookie 时，只有 Host 已过白名单、`Origin` 精确在允许集且为 `http://127.0.0.1:<port>` 本机 HTTP 源才 200 `{v:2,token}` + 新独立 HttpOnly/SameSite=Strict/Path=/ 按端口 cookie；显式非 loopback `--origin` 无票仍 401，仅有效 ticket/合法 cookie 可用；显式无效/过期/重放/他实例 ticket 仍 401 且不降级免票；坏 JSON/未知字段/超长 body 仍 400/413，缺/错/`null`/跨源 Origin 与错 Host 仍 403，全程无 CORS、no-store、Vary Origin、nosniff。合法 cookie 刷新同 token 不重签；旧/错值 cookie 在同源 loopback 按首次免票重签本实例 cookie。WS 认证/Origin/Host/帧形状与 engine/ai/data/protocol 零改动。ticket 保留为可选兼容且已非必需（默认入口不生成、不输出也不要求 ticket）；威胁模型仍只限单机单人 loopback，不防本机恶意进程/浏览器扩展；`main.ts` 普通 stdout/opener/失败提示与 `scripts/dev.mjs` 首启/重启只给 plain `http://127.0.0.1:<port>/`（dev 为 devPort），`--handshake` 机器通道形状不变且不转发。前端仍无票发 `{}`、旧 `#launch` 先清 fragment、401 最多回退一次 `{}`、403 不回退；失败文案改 `无法完成本机连接授权，请从本机启动的页面访问并重试`，设置页 `#setupError` 高对比 danger 样式 + `role=alert`，点开始先显示「正在连接…」禁用态、失败重建可重试按钮。门禁：`pnpm lint` exit 0；`pnpm test` 122 files / **1910 tests**；`pnpm test:server` 15 files / **293 tests**；`pnpm build` exit 0（35 modules，CSS 41.56kB / JS 185.28kB）；`openspec validate phase47-ticketless-loopback-bootstrap --strict` valid；`openspec validate --all` 31 passed / 0 failed。真实 Edge Chromium：产品 plain 根全新 context 从设置点开始打到 1v1 终局（150 日志，console/pageErrors/bad/failed 全空，token 只在 hello）；隔离 `SGS_DEV_PORT=5198 node scripts/dev.mjs` plain 根打到终局（151 日志，pageErrors 空，console 仅 Vite HMR 两条 debug，存在 4 条 phase 图片 `net::ERR_ABORTED` 非阻塞残余）；旧票 hash 均一次 401 后自动回退成功；拦截 bootstrap 网络失败/403 时错误可见且第三次重试成功。证据 `tmp/phase47-loopback-access/report.md`、`probes/out/{product,dev}-probe.json`。独立定向审查 `tmp/review-phase47/report.md`（2026-12-30）结论 **可签收**、未发现阻断/重要/一般缺陷、无必改项；独立复跑 `pnpm lint` exit 0、`pnpm build` exit 0、`pnpm test` 122 files / 1910 tests、`pnpm test:server` 15 files / 293 tests、strict valid，独立真实 Edge 产品 plain 局 244 日志（console/pageErrors/bad/failed 全空）、隔离 dev 5199 局 179 日志（pageErrors/bad 空，console 仅 Vite HMR 两条 debug，phase 图片 `net::ERR_ABORTED` 非阻断，驱动一次瞬态点击重试）。已独立签收并归档（见下条），未 commit/push；owner 人工验收未单独记录。
- **产品形态**：浏览器只运行协议 v2 纯远程客户端（`index.html` → `src/web/remote-main.ts` → `app.ts`）；规则、随机、日志裁剪、合法目标与超时托管全在 Node 权威后端（`src/server/**` + `src/engine/**` + `src/ai/**`）。`pnpm start` 同源托管 `dist/` 与 `/ws`；`pnpm dev` 一条命令起后端 watch + Vite HMR/代理。浏览器内嵌引擎的旧 20 个生产文件已删除；`tests/support/{scripted-agent,legacy-prompt-adapter}.ts` 仅测试直驱 engine，不是生产路径。协议 `PROTOCOL_VERSION=2` 独占，v1 只作冻结历史合同不协商、不双解析。**不含**续玩/resume、Godot/stdio、多人类/联机、自带 runtime 打包分发、UI 风格重设计；仍只支持本机 loopback 单机单人局。
- **phase46 交付与独立审查**：`phase46-web-remote-client-cutover` 已实现并经独立对抗审查最终签收——r1 `tmp/review-phase46/report.md`（2026-12-30）结论需修，仅一般 H2-01（火攻 `huoji` 弃同花色手牌丢失单牌即交），S1 缺图 404/S2 调试快照为建议；修复 `tmp/phase46-fix-h201/report.md`（`singleClick:min===1&&max===1` 并修错误预期、新增跨层回归 `tests/server/huoji-single-click.test.ts`；S1 `Blade/Halberd` 已知缺图直接回退普通卡面；S2 `getState()` 返回 `structuredClone` 快照）；r2 `tmp/review-phase46/r2.md` 结论 **H2-01 关闭、S1/S2 可接受、phase46 可签收**（独立审查口径，保留 r1 未覆盖边界）。r2 独立门禁：`pnpm lint` exit 0；`pnpm build` exit 0（35 modules，CSS 41.21kB / JS 185.15kB，server 构建含在同一命令）；`pnpm test` **122 files / 1909 tests passed**；`pnpm test:server` **15 files / 292 tests passed**；`openspec validate phase46-web-remote-client-cutover --strict` valid；真实 Edge Chromium 1v1 seed42 完整局 148 日志且 `pageErrors=[]、console=[]、bad=[]、failed=[]`。实现者 C2 最终门禁同名同结果（`tmp/phase46-web-cutover/report.md` §1、`final-gates.log`）；真实浏览器另覆盖 1v1 seed42 人胜 148 日志/人负 342 日志、5 人 seed45 timer60 418 日志、30 秒真实服务端 timeout 且客户端 p1 answer 0、unlimited 32.65s 挂机无自动代答、杀后端/强断 WS 断线遮罩与重连新 gameId、重开 seed42→43 + 600ms 短闩、更改设置后 seed44 新 WS、1280×785/1024×640/800×600 三视口截图/rect。核心落盘：协议 v2 独占 + `protocol/fixtures/v2/` 55 JSON（53 合法 + 2 非法清单）；`projection/{viewer,events,hints}` 白名单投影、`presentation/prompt-view.ts` 人类提示权威（`RemoteHumanAgent` 11 类 prompt 接入）；`http/bootstrap.ts` 一次性 256-bit ticket（默认 TTL 5 分钟）→ 内存 token + 按端口 `sgs_boot_<port>` HttpOnly SameSite=Strict cookie，token 不入 URL/DOM/storage/console/stderr；`app.ts` ack 帧、选将 prompt 早于 ViewerState 的 SeatRef 占位、hold 中 log 越序三处真机修复。证据 H1 `tmp/phase46-cutover-h1/report.md`、H2 `tmp/phase46-cutover-h2/report.md`、C1 `tmp/phase46-cutover-c1/report.md`、C2 `tmp/phase46-web-cutover/report.md`（探针 `probes/`、`out/`，迁移台账 `test-migration.md`）。
- **归档与主 spec（2026-12-30）**：`pnpm exec openspec archive phase46-web-remote-client-cutover --yes` exit 0 → `openspec/changes/archive/2026-12-30-phase46-web-remote-client-cutover/`（工具归档时 tasks 44/47；收尾按实际拆勾为 **47/49**，未勾残余仅 5.6a、8.4b）。主 spec：新增 `protocol/wire-v2`（5 Requirements / 8 Scenarios）、`server/product-host`（4/6）、`web/remote-client`（5/7）、`web/embedded-engine-removal`（4/4）；更新 `server/node-host`（5 条 MODIFIED，共 8 Requirements / 19 Scenarios）；工具合计 `+18 added, ~5 modified, -0 removed`。保留 `protocol/wire-v1` 与 `server/session-authority` 原样。归档后 `openspec list` active 0、`openspec list --archived` 44；`openspec validate --all` exit 0 **30 passed / 0 failed**；`--all --strict` exit 1 **27 passed / 3 failed**（仅既有 warning `cards/tricks`、`engine/equipment`、`ui/table-feedback`）；`protocol/wire-v2`、`server/product-host`、`server/node-host`、`web/remote-client`、`web/embedded-engine-removal` 单独 `--strict` 全 valid exit 0。主 spec 的 Requirement/Scenario 正文与归档 delta 逐字一致；收尾仅补 `server/node-host` Purpose 概述，并最小修正该主 spec 未被 delta 覆盖的旧 v1 措辞（v2 接受、v1 拒绝；bootstrap 为 token 合法换取响应），不改归档 delta。详见 `tmp/docs-cleanup-phase46/report.md`。
- **phase47 独立审查签收与归档（2026-12-30）**：实施交付后由独立定向审查 `tmp/review-phase47/report.md` 复核，结论 **可签收、无阻断/重要/一般缺陷、无必改项**。独立真实 HTTP 矩阵确认缺/错/`null`/跨源 Origin、错 Host、错端口、`localhost`、https、尾斜杠均 403 且无 token/Set-Cookie/CORS；同源精确 `http://127.0.0.1:<port>` Origin 无票 200 token + 独立 HttpOnly/SameSite=Strict cookie；显式坏票即使带合法 cookie 仍 401、不降级不重签；服务端作用域/跨实例 cookie 不串。真实 Edge 产品 plain 完整局与隔离 dev plain 完整局、旧票 hash 一次 401 后回退、失败可见可重试均通过；`git diff --name-only -- src/engine src/ai src/data src/protocol` 与依赖范围为空。归档前逐条比对归档 delta 与主 spec：`server/product-host` 4 条 MODIFIED 全部逐字一致（主 spec 仍 4 Requirements / 6 Scenarios）；`web/remote-client` 1 条 MODIFIED + 1 条 ADDED 逐字一致，另 4 条既有需求原样保留（主 spec 6 Requirements / 9 Scenarios）；两份 delta 的 Purpose 摘要未写入主 spec（`product-host` 主 spec 原有 Purpose 已含 phase47 概述，`remote-client` 保留原概述；正文无损）。2026-12-30 执行 `pnpm exec openspec archive phase47-ticketless-loopback-bootstrap --yes --skip-specs` exit 0 → `openspec/changes/archive/2026-12-30-phase47-ticketless-loopback-bootstrap/`（工具报 22/23 tasks，未勾仅 owner 人工验收；`--yes` 因 1 项未勾给 warning 仍归档，`--skip-specs` 因正文已同步避免重复应用）。归档后 `openspec list` active 0（`No active changes found.`）、`openspec list --archived` 45、`openspec validate --all` exit 0 **30 passed / 0 failed**（30 主 spec）；`--all --strict` exit 1 **27 passed / 3 failed**，仍仅既有 warning `cards/tricks`、`engine/equipment`、`ui/table-feedback`，非 phase47 引入；`server/product-host`、`web/remote-client` 单独 `--strict` valid；已归档 change 不再是 `validate <change-name>` 目标（实测 `Unknown item`）。非阻断保留：不防本机恶意进程/浏览器扩展（loopback 单机单人威胁模型边界）；Vite 默认 watch `tmp/` 产物的开发噪声与 dev 模式 phase 图片 `net::ERR_ABORTED` 未修；dev 后端重建重启日志仅代码审 + 既有回归，两方均未在 owner 运行中的 dev 上真实触发重建；未在 owner 进程上测自然退出；owner 人工验收未单独记录。收尾见 `tmp/docs-cleanup-phase47/report.md`。
- **保留边界（不假勾、不称已完成）**：真实浏览器未逐项实机：强袭装备槽、丈八武器槽两张确认/取消/右键、乱击、拼点确认、龙胆响应 ViewAs、观星草稿移动/提交、火攻弃牌走真实种子（r2 以跨层控制器回归关闭 H2-01，未走真实种子）、制衡装备槽混合（仅手牌实机）、五谷 5 人分支逐项、终局更改设置后再终局仅 C2 实现者实机（r1/r2 未独立重跑）、全部 11 类 prompt 的完整提交组合、`__ggDebug`/复制导出/`#btnPace` 的真实浏览器表现；这些只由 Node 纯层/组件测试或实现者局部探针覆盖（tasks 5.6a、8.4b）。慢 socket/长时多连接 RSS/真实 WAN 延迟/大并发/Firefox/Safari/触屏/读屏/Windows 防火墙签名/默认自动打开系统浏览器实际效果未测；Godot/stdio/resume/多人类/联机未做。phase45 非阻断建议（hints 未知技能上下文、真实慢 socket、`trySend` 非 OPEN 返回 true、`handleRestart` 极端 TTL）未声称已修；H1 已扩部分 hints 白名单但仍须按技能持续审查。**owner 人工验收未单独记录**（含默认开系统浏览器人工试玩），不宣称 owner 已验收。
- **历史阶段（仅沿革）**：phase45 权威后端基础（`tmp/review-phase45/report.md` 签收，归档 `2026-12-30-phase45-authoritative-backend-foundation/`）当时旧 Web 仍内嵌引擎；phase46 A/H1 协议 v2 + 服务端投影/宿主基础设施、B/H2 纯客户端层、C1 DOM/App、C2 原子切换/删旧/脚本/门禁/真浏览器均为已合并的中间交付（各段报告见上），不再有“待切换/待独立审查”状态。旧 Web 内嵌文件名单、旧断言迁移与替代覆盖见 `tmp/phase46-web-cutover/test-migration.md` 与决策档 `docs/decisions/20261230-权威后端与多客户端架构.md`。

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
- `public/assets/`、`src/data/generated/` 是生成物，可随时删掉重建（跑对应脚本）。`dist/` 是 `pnpm build:web` 产物、`dist-server/` 是 `pnpm build:server`/`pnpm build` 产物，均 ignored、可重建（产品 `pnpm start`/`preview` 需要先 build）；`tmp/dev-server/` 是 dev 后端 watch 产物，随 tmp 可删。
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

**架构现状（2026-12-30 phase47 独立审查签收并归档后）**：M0–M2 的 UI/实现条目是历史交付记录，其中旧 Web 内嵌实现已于 phase46 删除并迁移为纯远程客户端（行为回归见 `web/remote-client` 主 spec 与 `tmp/phase46-web-cutover/report.md`）。当前生产形态是 Node 权威后端 + 协议 v2 纯远程 Web 客户端，由 `pnpm start`/`pnpm dev` 同源运行；phase47 起两者默认给普通 `http://127.0.0.1:<port>/`（dev 默认 `http://127.0.0.1:5173/`）并凭可信 loopback + Host + 精确同源 Origin 免票自授权，普通 URL 直接打开可玩，ticket 已非必需、仅旧 `#launch` 可选兼容，不防本机恶意进程；详见上文「当前架构与交付状态」与 `docs/decisions/20261230-权威后端与多客户端架构.md` 的 phase47 节。

M1 已切成 **22 个 OpenSpec change**（每个可独立验收；原 20 个，`14` 拆出的那一半 2026-10-16 从 `14b` 改编号为 `21`；`22` 为 2026-10-18 追加的 UI 修订）。**序号↔change 名的路由索引与依赖链见 `docs/decisions/20261012-M1变更切分与依赖顺序.md`；每个 change 的范围与验收权威位置：active 为 `openspec/changes/<name>/`（当前无 active；45 个真实 change 全部已归档），归档后为 `openspec/changes/archive/YYYY-MM-DD-<name>/`**。仓库外另有一份阶段性草案 `C:\Users\Administrator\.claude\plans\cheerful-strolling-galaxy.md`——它非权威、随 change 建立逐步作废，不要拿它当清单来源。

**归档现状（2026-12-30 phase47 归档后）**：实际独立 change 共 **45 个**（编号 phase01–phase35、phase38–phase47；36、37 为空号），**45/45 全部位于 `openspec/changes/archive/`**，active 0。其中 42 个为 2026-12-29 前归档：18 个旧归档（phase01–phase17 于 2026-10-14/15、phase22 于 2026-10-21）+ 24 个于 2026-12-29 归档（phase18–phase21、phase23–phase35、phase38–phase44）；第 43 个 `2026-12-30-phase45-authoritative-backend-foundation` 于 2026-12-30 归档（独立审查 `tmp/review-phase45/report.md` 签收；主 spec 新增三个 capability `+24 Requirements / 51 Scenarios`，0 modified / 0 removed；主 spec 补三份 Purpose 概述；收尾 `tmp/docs-cleanup-phase45/report.md`）；**第 44 个 `2026-12-30-phase46-web-remote-client-cutover` 于 2026-12-30 由官方 CLI 归档**（r1 `tmp/review-phase46/report.md` 需修仅 H2-01 → 修复 `tmp/phase46-fix-h201/report.md` → r2 `tmp/review-phase46/r2.md` H2-01 关闭/S1、S2 可接受/可签收；主 spec 新增 4 capability `protocol/wire-v2`、`server/product-host`、`web/remote-client`、`web/embedded-engine-removal` 并修改 `server/node-host` 5 条需求，工具 `+18 added / ~5 modified / -0 removed`；收尾 `tmp/docs-cleanup-phase46/report.md`）。`openspec list` 在 phase46 归档后曾为 active 0、`--archived` 44；phase47 建立后 archived 仍 44、active 为 1（当时已实施待审查）。**第 45 个 `2026-12-30-phase47-ticketless-loopback-bootstrap` 于 2026-12-30 独立审查签收后由官方 CLI 归档**（审查 `tmp/review-phase47/report.md` 可签收无必改项；归档前核对归档 delta 的 4 条 MODIFIED product-host + 1 条 MODIFIED/1 条 ADDED remote-client 与主 spec 正文逐字一致、其余既有需求原样保留，使用 `pnpm exec openspec archive phase47-ticketless-loopback-bootstrap --yes --skip-specs` 避免重复应用；主 spec 仍 30 capability、需求正文无重复无丢失；归档 tasks 22/23，未勾仅 owner 人工验收；收尾 `tmp/docs-cleanup-phase47/report.md`）。主 spec `openspec/specs/` 共 **30 个 capability**：前 23 个旧 capability `ai/agent`、`app/one-vs-one`、`app/session`、`app/session-seed`、`cards/basic`、`cards/tricks`、`deck/standard-108`、`engine/{card-moves,card-system,card-usage-history,damage-and-death,distance,equipment,judge,settlement-interrupt,turn-flow}`、`rules/{general-selection,identity-mode}`、`skills/{general,lord}`、`ui/{play-log,table,table-feedback}` + phase45 的 `protocol/wire-v1`、`server/session-authority`、`server/node-host` + phase46 的 `protocol/wire-v2`、`server/product-host`、`web/remote-client`、`web/embedded-engine-removal`。`openspec validate --all` 于 phase46 归档后 exit 0（30 passed / 0 failed），phase47 实施后曾 exit 0（31 passed = 30 主 spec + active phase47 change，0 failed），phase47 归档后 exit 0（30 passed / 0 failed = 30 主 spec）；`--all --strict` 仍为 exit 1（27 passed / 3 failed），仅有既有 warning `cards/tricks`、`engine/equipment`、`ui/table-feedback`（非 phase46/47 引入）；phase46 的 5 个 capability 与 phase47 同步后的主 spec `server/product-host`、`web/remote-client` 单独 `--strict` 均 valid。phase18–20/23/24/38/39 的 ADDED 需求由官方工具补入；phase23 的 `rules/identity-mode` 与新 capability 最小同步，`skills/lord` 两条按批次7后现状合并；其余已同步 change 用 `--skip-specs` 归档；phase40 按 `skip_specs: true` 归档。**人工验收/浏览器补录等历史未勾项一律保留未勾；phase45、phase46、phase47 均未 owner 人工验收，不宣称 owner 已逐项人工验收；phase46 tasks 47/49，仅 5.6a（`__ggDebug`/复制导出/pace 实机表现）与 8.4b（旧高价值交互未逐项实机矩阵）保留未勾；phase47 tasks 22/23，仅 6.3 owner 人工验收/试玩（含默认自动打开系统浏览器观感）未勾，其余非阻断观察（Vite watch `tmp/` 噪声、dev 图片 `net::ERR_ABORTED`、本机恶意进程不在威胁模型）见 `tmp/review-phase47/report.md` 与 `tmp/docs-cleanup-phase47/report.md`。**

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
- `docs/decisions/20261230-权威后端与多客户端架构.md` 与 `openspec/changes/archive/2026-12-30-phase45-authoritative-backend-foundation/`（2026-12-30：owner 批准独立 Node 权威后端 + 多客户端方向；phase45 实现交付、**独立审查于 2026-12-30 签收** `tmp/review-phase45/report.md`（可签收，无阻断/重要/一般功能或安全缺陷，无需退修；非阻断边界与建议保留未修）、**已于 2026-12-30 由官方 CLI 归档**并同步主 spec 三 capability（`+24 Requirements / 51 Scenarios`）；旧 Web 仍内嵌引擎且仍是产品入口、产品未切换——此为 phase45 当时状态；phase46 后续已完成切换、经独立审查签收并归档，见下条、未 owner 人工验收。新增 `src/protocol`（v1 手写守卫+`protocol/fixtures/v1/` 43 个 JSON）、`src/shared`（`log/names` 由 web 移入并留 re-export；`timeout-policy`、`game-setup` 单一来源）、`src/server`（`SessionHost/GameSession/RemoteHumanAgent/OutboxPresenter/ConnectionChannel`、`projectViewer/events/hints`、loopback `ws-adapter` + `http/static`、`main.ts` CLI）；依赖仅 `ws`+dev `esbuild/@types/node/@types/ws`；`pnpm build:server` 出 ignored `dist-server/server.mjs`，`pnpm test:server`。旧 Web 入口/`pnpm dev/build/test/lint` 产品行为未切换（`src/web/main.ts` 仅 `countdownTicker` 类型标注因 `@types/node` 调整）；规则/技能/AI/牌表/随机流零改动。验证：113 files/1713 tests（旧 104/1604 零改 + 新 9/109）、lint/build/build:server/openspec --strict 全绿；真实 1v1/5p 完整局、11 类 prompt 真实出现、Golden 8 例、逐 viewer/逐 wire 隐私扫描、真实 loopback WS/HTTP 黑盒、CLI bundle 1v1 全通过；独立审查独立复跑全部门禁与真实 CLI WS 整局 smoke 通过；归档后收尾见 `tmp/docs-cleanup-phase45/report.md`）
- `docs/decisions/20261230-权威后端与多客户端架构.md` 与 `openspec/changes/archive/2026-12-30-phase46-web-remote-client-cutover/`（2026-12-30：phase46 完成 Web 纯远程客户端切换、删旧内嵌 20 生产文件、协议 v2 独占、同源 `pnpm start`/`pnpm dev`/`pnpm build` 双产物、Vite+ESLint 边界；独立审查 r1 `tmp/review-phase46/report.md` 需修仅一般 H2-01，修复 `tmp/phase46-fix-h201/report.md` 后 r2 `tmp/review-phase46/r2.md` H2-01 关闭、S1/S2 可接受、**最终可签收**；官方归档 exit 0，主 spec 新增 4 capability `protocol/wire-v2`/`server/product-host`/`web/remote-client`/`web/embedded-engine-removal` 并更新 `server/node-host`，`openspec validate --all` 30 passed exit 0；r2 独立门禁 lint/build/test 122 files/1909 tests/test:server 15/292/strict valid/真实 Edge 1v1 seed42 console 与 pageErrors 全空；残余未实机矩阵见 tasks 5.6a/8.4b，Godot/stdio/resume/多人类未做，owner 人工验收未单独记录；收尾 `tmp/docs-cleanup-phase46/report.md`）
- `docs/decisions/20261229-M2技能补齐总览.md`（批次路线、数据事实、审查状态与 D7 口径的稳定入口）
- `docs/decisions/20261229-牌桌节拍与过程反馈.md` 与 `openspec/changes/archive/2026-12-29-phase38-polish-play-table-pacing/`（1v1 UX：节拍只挂 6 类通知导致同帧并发、牌静态替换无过程反馈；集中 `src/web/pace.ts` HOLD_MS 慢/快档、`#btnPace` 与 `?pace=`/`localStorage`、入场/描线/判定/受击叠层/回血飘字/中央字幕两行截断；引擎零改动；默认慢档 82.2s、快档 60.45s vs 原 49.5s）
- `docs/decisions/20261229-Web端终局重开选将悬停牌桌分区与手牌花色.md` 与 `openspec/changes/archive/2026-12-29-phase41-web-restart-select-tooltip-hand-suit/`（phase41；含 r1 审查返修：`seed.ts` 显式后继/默认新随机、`session-gate.ts` 代号闸门、`HumanAgent.dispose`、`Table.mount` 重入安全与 `#btnRestart` 真实按钮、`info.ts generalCandidateTooltip` 51 将全技能+7 主公技、`tooltip.ts placeAnchored` 牌桌内夹取、`#app > #stage + aside.log#logPanel` 独立分区、`names.ts cardFaceMark` 实体手牌花色点数角标；引擎/数据/AI 零改动；真实浏览器证据 `tmp/ui-restart-tooltip/`、r1 `tmp/ui-restart-tooltip-fix/`、r3 `tmp/ui-restart-tooltip-fix-r3/`；r3 独立复核签收 `tmp/review-phase41-r3/report.md`；change 2026-12-29 已归档，owner 人工验收未单独记录）
- `docs/decisions/20261229-五谷丰登延迟统一发放与公共五谷区.md` 与 `openspec/changes/archive/2026-12-29-phase42-amazing-grace-delayed-distribution-showcase/`（phase42 五谷丰登：owner item 84 明选**有意偏离官方/上游逐人立即获得**，改为全员选完由 `onUsed` 统一真实发放、余牌弃置；新增 `Notify.AmazingGracePicked/AmazingGraceFinished`；`src/web/grace.ts` 纯状态 + `Table#graceZone` 公共五谷区显示全部 N 张、已选原位灰化标人、人类单击/Enter/Space 直接应答真实 Card 不再弹 chooser、终态一次 render 同帧各人入手；`pace.ts` Picked 420/200、Finished 700/360、五谷亮出专属 600/260；日志「选择了」公开先行、「获得了」仅统一发放后成批出现；AI/Agent/随机流/其它牌规则与 item83 选牌改造未动；新增 engine 11+web 5 例，全量 102 files/1572 tests 绿；真实产品页证据 `tmp/phase42-wugu/`；独立审查 `tmp/review-phase42/report.md` 结论可签收（人工试玩验收归 owner）；change 2026-12-29 已归档，owner 人工验收未单独记录）
- `docs/decisions/20261229-Web端技能武器原位选牌统一.md` 与 `openspec/changes/archive/2026-12-29-phase43-web-inplace-card-selection/`（phase43，owner item83 明选：技能钮进入原位选牌模式/按下态、丈八保留点底栏武器进入同一状态；纯 Web `src/web/card-plans.ts` 从引擎既有候选派生实体源计划，不造牌、不改引擎合法候选/结算/AI/数据/随机流；手牌/装备槽三态冷蓝 eligible/金框✓ selected/压暗 blocked+role/tabindex/Enter-Space/焦点保持；删除 `HandView.extra`/虚拟与装备克隆/`.src-badge`/`selectedVirtualSubcardIds`，`handHeaderText` 只写真实手牌数；出牌 ViewAs 覆盖奇袭/武圣/龙胆出牌/国色/乱击/双雄/断粮/连环/火计/丈八及追刀借刀乱武窗口；连环同源使用/重铸显式意图分支；`select-cards`/`discard`/`card` 装备区真实候选原位投到底栏原槽，单牌即交 `select-cards 1/1` 与 `discard viewAs count1`，拼点/火攻展示/普通弃牌 1 张/多牌保留确定；响应 ViewAs 原位单牌即交、丈八响应两张原位 toggle+确定；新增 `tests/web-card-plans.test.ts`、更新 phase32-ux/web-r4；真实产品页证据 `tmp/phase43-cardsel/evidence/final/` 与 `report.md`；独立审查 `tmp/review-phase43/report.md` 结论可签收；change 2026-12-29 已归档，owner 人工验收未单独记录）
- `docs/decisions/20261229-开局设置与人类操作时限.md` 与 `openspec/changes/archive/2026-12-29-phase44-setup-modes-and-operation-timer/`（phase44，owner 2026-12-29 确认：开局设置两种产品模式「1v1 人机」默认 /「5 人身份局」沿用引擎既有5人配置，人类每次操作思考时限 30默认/60/120/不限时；纯 Web `src/web/setup.ts` 解析默认/非法回退/`setup=1` 强制设置/旧 `players|seed|seat|pace|debug` 直启兼容/`mode`/`timer`，不改引擎/AI/数据/随机流；`HumanAgent` 每条询问独立计时，30 保持原行为、60/120 到期沿用原 fallback、不限时 0 不启动定时器且不自动托管；banner+选将/选项/观星面板显示剩余秒或「不限时」无进度条，UI ticker 只刷计时节点且随重开/返回设置清理；终局主按钮「重新开始」沿用所选模式时限+显式种子后继 URL 同步+phase41 600ms短闩，新增次级「更改设置」清旧局回设置预选当前配置；新增 `tests/phase44-setup-timer.test.ts` 13例，全量104 files/1604 tests；真实 Chromium 证据 `tmp/phase44-setup-mode-timer/evidence/summary.json` 9场景126 checks 全PASS（含5人seed45真实出牌/电脑闪响应、60与120真实等31.5秒不误触发、不限时真实挂机33.6秒后手动出牌、两局真实终局验证重开与更改设置）；独立审查 `tmp/review-phase44/report.md` 结论可签收；经 owner 授权已推 GitHub HEAD `1793c2a`；change 2026-12-29 已归档（tasks 的人工验收勾选仍保留未勾））

- `docs/decisions/20261230-权威后端与多客户端架构.md` 与 `openspec/changes/archive/2026-12-30-phase47-ticketless-loopback-bootstrap/`（2026-12-30 phase47，**独立审查签收、已归档；未 commit/push**：owner 反馈强制 `#launch=<ticket>` 不便且旧票点开始像无响应。bootstrap 对无票无有效 cookie 的请求仅在本机只绑 `127.0.0.1` 的传输 + Host 白名单 + 精确允许的 `http://127.0.0.1:<port>` 源自授权，200 发内存 token + 独立 HttpOnly/SameSite=Strict/Path=/ 按端口 cookie；显式无效/过期/重放/他实例 ticket 仍 401 不降级；合法 cookie 刷新同 token 不重签；显式非 loopback `--origin` 无票仍 401；缺/错/`null`/跨源 Origin、错 Host 仍 403；坏 body 400/413；无 CORS/no-store/Vary Origin/nosniff；WS 仍须有效 token+Origin/Host，协议 v2 帧/engine/ai/data 零改动。ticket 保留为可选兼容；`main.ts` 普通 stdout/opener/失败提示与 `scripts/dev.mjs` 首启/重启只输出 plain `http://127.0.0.1:<port>/`（dev 为 devPort），`--handshake` 机器通道形状不变。前端无票发 `{}`、旧 `#launch` 先清 fragment 并 401 后仅一次 `{}` 回退、403 不回退；失败文案与设置页 `#setupError` danger 高对比 + `role=alert`，点开始先「正在连接…」，失败重建可重试。门禁 `pnpm lint` exit 0、`pnpm test` 122 files/1910 tests、`pnpm test:server` 15/293、`pnpm build` exit 0（35 modules，CSS 41.56kB/JS 185.28kB）、`openspec validate phase47... --strict` valid、`validate --all` 31 passed/0 failed；真实 Edge Chromium 产品 plain 根与隔离 `SGS_DEV_PORT=5198` dev plain 根均从设置点击到 1v1 终局（产品 150 日志 console/pageErrors/bad/failed 全空；dev 151 日志 pageErrors 空、console 仅 Vite HMR debug 2 条、4 条 phase 图片 `net::ERR_ABORTED` 非阻塞），旧票 hash 一次 401 后自动回退成功，失败可见且重试成功；证据 `tmp/phase47-loopback-access/report.md`。独立定向审查 `tmp/review-phase47/report.md` 结论 **可签收、无阻断/重要/一般缺陷、无必改项**，独立复跑 lint/build/test/`test:server`/openspec strict 与真实 Edge 产品 plain 完整局（244 日志）、隔离 dev 5199 完整局（179 日志，1 次瞬态点击重试与 Vite HMR debug/phase 图片 `net::ERR_ABORTED` 非阻断）一致；归档前核对两份主 spec 与 delta 逐字一致后 `pnpm exec openspec archive phase47-ticketless-loopback-bootstrap --yes --skip-specs` exit 0 至 `openspec/changes/archive/2026-12-30-phase47-ticketless-loopback-bootstrap/`（tasks 22/23，未勾仅 owner 人工验收），归档后 active 0、archived 45、`validate --all` 30 passed/0 failed、`--all --strict` 仍仅既有三项 warning；收尾 `tmp/docs-cleanup-phase47/report.md`；owner 人工验收未单独记录）

**写新牌型或 M2 技能前先读这些。**

## 红线

- 不 push、不 rebase、不 `reset --hard`。需要时先问。
- 不修改 `D:\GitRepository\QSanguosha`。
- 密钥、token 不进代码、不进 commit、不进日志。
