# Tasks

> 状态（2026-12-30）：§0–§5 实施任务 20/20 已勾；独立定向审查 `tmp/review-phase47/report.md` 结论可签收、未发现阻断/重要/一般缺陷、无必改项；§6 收尾中审查与归档已办，owner 人工验收未单独记录，保留未勾。各节证据见节末与 `tmp/docs-cleanup-phase47/report.md`。

## 0. 基线与范围

- [x] 0.1 记录 HEAD `428f791`、工作树干净、Node v24.14.0 / pnpm 11.22.0；基线取自 phase46 归档实测 122 test files / 1909 tests、server 15 files / 292 tests，改动前定向复跑 bootstrap/product-host/web-client-transport 为 3 files / 33 tests 通过（`baseline-targeted.log`，未另跑全量改动前基线；最终全量实测见 5.1）；确认不改 `src/engine/**`、`src/ai/**`、`src/data/**`、`src/protocol/**`、`protocol/fixtures/**`、依赖与构建边界配置。
- [x] 0.2 新建真实 change `phase47-ticketless-loopback-bootstrap` 的 `proposal.md`、`design.md`、`tasks.md` 与两份 MODIFIED delta；证据目录 `tmp/phase47-loopback-access/`；不动 phase45/46 归档与旧证据。

- 证据：`tmp/phase47-loopback-access/report.md` §1/§4、`baseline-targeted.log`；独立审查 `tmp/review-phase47/report.md` §三确认 `git diff --name-only -- src/engine src/ai src/data src/protocol package.json pnpm-lock.yaml` 为空、范围未越界。

## 1. 服务端最小授权

- [x] 1.1 `src/server/http/bootstrap.ts`：`BootstrapGateOptions` 增必填 `trustedLoopback`；计算仅 `http://127.0.0.1:<port>` 且在精确 `allowedOrigins` 内的免票源。显式 `ticket` 仍只凭有效一次性票（无效即 401，不降级）；合法 cookie 刷新仍 200 不重签；无票无有效 cookie 仅可信 loopback 签名白名单内的本机源自授权发独立 token + 独立 cookie secret；其余 401/403；保留 body 校验/上限、no-store、Vary Origin、nosniff、无 CORS。
- [x] 1.2 `src/server/transport/ws-adapter.ts`：`127.0.0.1` 绑定成功后传 `trustedLoopback: true`；保留 Host/Origin 精确校验、WS token/Origin/Host 不变与可选 ticket 字段；更新注释。
- [x] 1.3 `src/server/main.ts`：普通 stdout、opener、opener 失败 stderr 改 plain `origin/`，无 ticket/token；`--handshake` 机器通道形状不变且不自动打开。
- [x] 1.4 `scripts/dev.mjs`：ready JSON 只在内存读 port；首启与重启只打印 plain `http://127.0.0.1:<devPort>/`，无 ticket/原始握手行；代理/重启/清理逻辑不扩大。

- 证据：实现报告 §2–§3 授权矩阵与代码改动；独立审查 §一源码核验（`bootstrap.ts:150-162,221-241`、`ws-adapter.ts:289-296` 唯一 `new BootstrapGate` 传 `trustedLoopback:true`；真实 HTTP 安全矩阵 `tmp/review-phase47/probes/http_ind.out`）与 §四全量门禁通过。

## 2. 前端启动反馈

- [x] 2.1 `src/web/transport/ws.ts`：仅更新注释/失败中文文案；无票发 `{}`、旧票 401 仅一次有界 `{}` 回退、403 不回退、token 只闭包内存不变。
- [x] 2.2 `src/web/ui/table.ts` + `src/web/style.css`：`#setupError` 高对比 danger 样式（仍 `role=alert`）；提交时清旧错误、按钮禁用并显示「正在连接…」；失败重建表单可重试。
- [x] 2.3 确认 `src/web/client/**` 状态机、`src/web/app.ts` 引导与普通根“仅设置不建连”不变；token 不进 URL/DOM/storage/console。

- 证据：实现报告 §3/§5.1 场景 D 与独立审查 §二.A 失败重试：注入网络 abort、403、再放行，前两次 `#setupError` 可见、`role=alert`、danger 计算样式、按钮恢复「开始游戏」，第三次点击成功进入选将，每击一请求无循环；`pageErrors=[]`。

## 3. 测试（更新与新边界）

- [x] 3.1 `tests/server/bootstrap.test.ts`：真 HTTP 无票无 cookie + 合法 Origin/Host → 200 token + 独立 HttpOnly/SameSite=Strict 按端口 cookie；坏 JSON/未知字段/超长 body 仍 400/403/413 且无 token；缺/错/`null`/跨源 Origin 与错 Host 仍 403 且不消费 ticket 不泄 token/cookie；无效/重放/过期/他实例票即使同源或带有效 cookie 仍 401；有效票一次性与 cookie 刷新/错旧 cookie 覆盖/跨实例独立；显式非 loopback `--origin` 无票仍 401、有效票/合法 cookie 可用。
- [x] 3.2 真实 loopback `/ws`：免票 bootstrap 所得 token 打完整 v2 1v1（帧合法、token/ticket 不出站/日志）；有效票与 cookie 刷新所得 token 仍可连；错 Origin/缺或错 token 的 WS 仍拒绝。
- [x] 3.3 `tests/server/product-host.test.ts`：普通产品 stdout/opener/失败提示只 plain URL 无 ticket/token，该 URL 无票 bootstrap 得 token+cookie；handshake 机器字段不变；缺产物/端口冲突/多实例/显式 dev origin 断言保留并补无票 dev 源。
- [x] 3.4 `tests/web-client-transport.test.ts`：更新文案期望；保留普通无票 `{}`、旧票 401 单次回退、403 不回退、失败不重试与 token 隔离断言。

- 证据：实现报告 §4 测试覆盖要点；独立审查 §三确认断言未弱化、§四定向 3 文件 34 tests passed（含于全量 1910）。

## 4. 真实浏览器证据（Edge Chromium）

- [x] 4.1 产品构建：`pnpm build` 后起真实 `dist-server/server.mjs --no-open --port 0`，全新浏览器上下文直开 stdout 普通 URL（无 hash/query）→ 设置可见且未连应用 `/ws` → 真实点击开始 → 选将/出牌直到终局；URL 无 `launch`/token，cookie HttpOnly SameSite=Strict 且值非 token，token 只在 WS `hello`，不入 DOM/localStorage/sessionStorage/console/stdout/stderr；console/pageErrors/bad/failed 空。
- [x] 4.2 隔离 `SGS_DEV_PORT=5198 node scripts/dev.mjs`（不碰 owner 5173）：首启 stdout 实测 plain URL 无 ticket/token/原始握手（后端重启日志同为 plain 由代码审阅，未真实触发重建以免干扰 owner 同时 watch 的源码）；全新上下文直开 `http://127.0.0.1:5198/` → 设置 → 开始 → 选将/出牌/终局；经 Vite 代理无票 bootstrap 与 `/ws`，pageErrors 空、console 0 error/warning（仅 Vite HMR 自身两条 debug `[vite] connecting.../connected.`），另记录 4 条 phase 图片 `net::ERR_ABORTED` 非阻塞残余；token 不在 URL/storage/console/dev stdout/stderr。
- [x] 4.3 旧票 hash：真实浏览器打开 `.../#launch=<过期/无效票>` 点开始，fragment 被清除，一次 401 后回退 `{}` 成功进对局；记录浏览器对首个 401 的预期网络 console 行。
- [x] 4.4 失败可见与可重试：真实浏览器拦截 bootstrap 首请求模拟网络失败与 403，断言 `#setupError` 可见、`role=alert`、danger 样式、中文原因、开始按钮恢复可用；放行后再点成功进入对局。

- 证据：实现报告 §5.1/§5.2（产品 plain 局 150 日志；隔离 dev 5198 局 151 日志）；独立审查 §二.A/§二.B 独立复跑产品 plain 局 244 日志（console/pageErrors/bad/failed 全空）与隔离 dev 5199 局 179 日志（pageErrors/bad 空；console 仅 Vite HMR 两条 debug；phase 图片 `net::ERR_ABORTED` 非阻断；驱动一次瞬态点击重试，不称零 driver_errors）。4.2 后端重建后的重启日志两方均只由代码审+既有回归覆盖，未在 owner 运行中的 dev 上真实触发重建。

## 5. 门禁与文档

- [x] 5.1 `pnpm lint`、`pnpm test`、`pnpm test:server`、`pnpm build`、`pnpm exec openspec validate --all`、`pnpm exec openspec validate phase47-ticketless-loopback-bootstrap --strict` 实际结果入报告；数字与基线对照。
- [x] 5.2 同步主 spec `openspec/specs/server/product-host/spec.md`、`openspec/specs/web/remote-client/spec.md`（与 delta 正文一致）；更新 `CLAUDE.md` 当前事实（phase47 active/下一 phase48、plain URL、可选 ticket、测试现状）与 `docs/decisions/20261230-权威后端与多客户端架构.md` 追加 phase47 节；不改历史归档。
- [x] 5.3 写 `tmp/phase47-loopback-access/report.md`：根因、授权模型/威胁边界、代码改动、命令与真实数字、浏览器证据、旧票/失败反馈、残余与未做项；不 commit/push/归档，待独立审查。

- 证据：独立审查 §四独立复跑 `pnpm lint` exit 0、`pnpm build` exit 0（35 modules，CSS 41.56kB/JS 185.28kB）、`pnpm test` 122 Test Files / 1910 Tests passed、`pnpm test:server` 15 files / 293 tests passed、`openspec validate phase47-ticketless-loopback-bootstrap --strict` valid、`openspec validate --all` exit 0 31 passed/0 failed（归档前口径）；日志 `tmp/review-phase47/probes/`。5.2 当时留下的 active/待审状态由 §6 收尾更新。

## 6. 独立审查与归档收尾

- [x] 6.1 独立定向审查：`tmp/review-phase47/report.md`（2026-12-30）结论 **可签收**，未发现阻断、重要或一般缺陷，无必改项；独立核验授权边界、真实 HTTP 安全矩阵、真实 Edge 产品 plain 完整局与隔离 dev 完整局、旧票有界回退与失败重试。非阻断保留：不防本机恶意进程（威胁模型边界）、开发模式 Vite 默认 watch `tmp/` 产物噪声及 phase 图片 `net::ERR_ABORTED`、未在 owner 运行中的 dev 上触发后端重建重启。审查方仅写 `tmp/review-phase47/`，未改源码/测试/文档/证据。
- [x] 6.2 官方归档与文档收尾：先核对 `server/product-host` 4 条 MODIFIED、`web/remote-client` 1 条 MODIFIED + 1 条 ADDED 与主 spec Requirement/Scenario 正文逐字一致且其余 4 条既有需求原样保留，再以 `pnpm exec openspec archive phase47-ticketless-loopback-bootstrap --yes --skip-specs` 归档；据实更新 `CLAUDE.md`、架构决策档、`docs/README.md`、`docs/里程碑清单.md` 与 `docs/bug-log.md` 状态。证据 `tmp/docs-cleanup-phase47/report.md`。
- [ ] 6.3 owner 人工验收/试玩（含默认自动打开系统浏览器实际观感、人工试玩与可访问性）：未单独记录，保留未勾；测试、实现者与独立审查的真实 headless Edge 证据不等于 owner 人工验收。
