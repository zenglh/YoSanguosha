# Proposal

## Why

owner 反馈身份局在选将前看不到任何身份，牌桌上也没有持续的身份显示区；本人身份只在手牌区上方有一行小字，其他对手不显示，公开主公也不够醒目。未公开的对手身份应保持暗牌，但玩家需要像上游单机体验那样能对座位做本地猜测标记。

根因是协议与投影的时间顺序：`started`（SeatRef 名单，不含角色）先于引擎 `assignRoles` 发出，而 `game-started` 的完整 `ViewerState` 要等所有人选完武将、`GameStart` 通知后才到；选将 `choice` prompt 却在此之前到达，客户端只有占位座位，没有权威角色可显示。需要让权威后端在选将前就把「观察者可见的角色」（本人、公开主公；其余隐藏为 `null`）投影到客户端，并把显示与本地标记做成纯客户端 UI，不碰规则、随机、AI 与牌表。

## What Changes

1. **协议升 v3（全量迁移，不双协议）。** v2 主 spec 明确封闭形状且项目版本纪律为「加字段/新增必读帧必须升版」；本轮新增服务端显示帧 `identity`，因此冻结 v2/v1（保留历史 fixtures 不读、不解析），产品服务端/Web/测试全部改为 `v:3`、`hello.protocol:3`、`/healthz` protocol 3、bootstrap `{v:3,token}`。`protocol/fixtures/v3/` 56 JSON = 54 合法（20 客户端 + 34 服务端，含新增 `identity.json`）+ 2 非法清单（36/102）；旧 v1/v2 帧回 `UNSUPPORTED_VERSION`。
2. **选将前权威身份投影。** 服务端在角色分配完成、首个选将询问挂起前推恰好一个 `{v:3,t:'identity',seq,state}`（复用 `projectViewer` 白名单）：本人真实角色与主公公开可见，其余存活对手 `role:null`、`isLord:false`；`started.players` 保持无角色。`RemoteHumanAgent` 首个 open 前回调使 `identity` 先入队，首个选将 prompt 的 `dependsOnSeq` 覆盖它（客户端渲染确认身份后才释放 prompt 并起计时）；identity 不写日志、不改引擎顺序/RNG/规则；restart 新局重新投影。
3. **客户端纯层。** `store` 处理 `identity` 帧替换观察者 `viewer`；本地猜测标记存 `game.identityMarks`，新增纯 reducer 动作 `local/cycleIdentityMark`（无/忠臣/反贼/内奸循环，仅隐藏对手可标，按座位独立），新 `started`/新连接/leave/断线/终局清空，阵亡/真实揭晓自动 prune；绝不发送协议、不改 wire/viewer/logs。`view-model` 产出每个座位身份徽章、本人身份大徽章与选将面板身份摘要。
4. **UI/无障碍。** 选将面板顶部显示「你的身份：X」+「主公：你/电脑N」；牌桌每个对手姓名行常驻身份徽章（主公实心金印、隐藏中性「身份未知」、本人大徽章在武将/手牌旁、阵亡/终局「已揭晓：X」）；隐藏对手徽章为原生 button，鼠标/Enter/Space 循环「标记：X」（问号 + 虚线 + 非官方色），`title`/`aria-label` 明示「本地标记，仅自己可见，不代表真实身份，不影响规则」；`stopPropagation` 且聚焦保持，不干扰选目标/原位选牌/悬停/确认取消；选将面板打开期间不启用在遮罩下的牌桌标记。
5. **测试与证据。** 协议 guard/fixtures v3、server identity 顺序/隐私/重开测试、纯客户端标记循环/重置/徽章测试；真实 Edge 三视口选将/牌桌布局与标记/键盘/目标选择/刷新/断线/整局揭示/重新开始/更改设置截图与 DOM/WS 证据；同步主 spec、架构决策档、`CLAUDE.md`、tasks 与 `tmp/phase48-identity/`。不归档、不 commit/push。

## Impact

- 协议/服务端：`src/protocol/{types,guard}.ts`、`protocol/fixtures/v3/`（新增；v2/v1 冻结不动）、`src/server/projection/viewer.ts`（仅注释/复用）、`src/server/outbox.ts`、`src/server/session/{game-session,remote-human-agent}.ts`、`src/server/**` 与 `src/web/**` 版本字面量 v2→v3；`src/engine/**`、`src/ai/**`、`src/data/**` 零改动。
- 客户端：`src/web/client/{identity,store,view-model}.ts`（新增 identity.ts）、`src/web/app.ts`、`src/web/ui/table.ts`、`src/web/style.css`、`src/web/transport/ws.ts`（版本/文案）。
- 测试：`tests/protocol/wire-v3.test.ts`（由 wire-v2 更名迁移）、`tests/server/identity-frame.test.ts`（新增）、`tests/web-client-identity.test.ts`（新增）、`tests/server/full-game.test.ts` 隐私扫描含 identity、`tests/server/session-lifecycle.test.ts`/`loopback.test.ts` 及全量 v3 字面量/fixture 数量迁移。
- 规范/文档：新增主 spec `protocol/wire-v3`、`web/identity-display`；冻结并更新 `protocol/wire-v2`、`server/product-host`、`server/node-host`、`web/remote-client`、`web/embedded-engine-removal`；更新 `docs/decisions/20261230-权威后端与多客户端架构.md`、`CLAUDE.md`。
- 非目标：不改规则/AI 决策/牌表/随机流；不新增依赖；不做联机/观战/持久化猜身份、不把本地标记发送或同步给任何服务端/对手；不做续玩/resume；不重设计整体 UI 风格；不抄上游 GPL 代码或素材。
