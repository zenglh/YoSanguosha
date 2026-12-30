# Design

基线 `428f791`（2026-12-30，phase46 已归档，工作树干净）。本文件是实施合同与取舍记录；最终实测数字与证据在 `tmp/phase47-loopback-access/report.md`。

## 1. 根因

- `BootstrapGate.handle` 对无 `ticket` 的请求只接受有效 `sgs_boot_<port>` cookie，否则 401；没有免票路径。
- `startFromArgv` 普通模式把 `server.launchUrl = origin/#launch=<ticket>` 写到 stdout 并交给 opener；`scripts/dev.mjs` 同样打印 dev origin + ticket，且每次后端重启换 ticket。
- 前端 `bootstrapCredential` 先交 `#launch` 票；旧票/消费过的票/旧进程重启后的票 401 后只回退一次 `{}`。phase47 之前第二次也 401，于是 `handleStartupFailure → presentSetup(..., notice)` 把表单重建成一行 `<p class="setup-note" id="setupError">`，样式与普通说明相同；点击后到失败前也无任何连接中状态，观感就是按了没反应。

## 2. 授权模型

| 请求 | 条件 | 结果 |
|---|---|---|
| 任意 bootstrap | Host 不在传输层白名单 | 403 text，无 token |
| 任意 bootstrap | 缺 `Origin` / `null` / 非精确允许源 | 403 JSON `forbidden`，无 token/无 Set-Cookie |
| 带 `ticket` | JSON 形状合法但票错/过期/已消费/他实例票 | 401 `unauthorized`；**不**降级到免票，即使同源或带有效 cookie |
| 带 `ticket` | 有效一次性票 | 200 `{v:2,token}` + Set-Cookie 本实例 cookie secret；消费票 |
| 无 `ticket` | cookie 等于本实例 cookie secret | 200 `{v:2,token}`，不重复 Set-Cookie（刷新） |
| 无 `ticket`，无/错 cookie | 传输仅绑 `127.0.0.1` 且 `Origin` ∈ 允许集且是该集合中的 `http://127.0.0.1:<port>` | 200 `{v:2,token}` + Set-Cookie 本实例 cookie secret（免票首次自授权） |
| 无 `ticket`，无/错 cookie | `Origin` ∈ 允许集但不是本机 127 HTTP 源（显式非 loopback `--origin`） | 401 `unauthorized` |
| 请求体 | 非 JSON/非对象/数组/未知键/`ticket` 非 1..512 字符串 | 400，无 token |
| 请求体 | 超过 4096 bytes | 413，无 token |

- 连接 token 是进程启动时 32 字节随机 base64url；cookie secret 是独立 32 字节随机值，cookie 名为 `sgs_boot_<监听端口>`，属性 `HttpOnly; SameSite=Strict; Path=/`。token 只在成功 JSON 与 WS `hello.token`；cookie 值不是 token。
- `BootstrapGate` 构造参数新增必填 `trustedLoopback: boolean`；`startLoopbackServer` 在字面量 `127.0.0.1` 绑定成功后传 `true`。非 loopback 源判定用 `URL` 解析：`protocol === 'http:' && hostname === '127.0.0.1'`，且必须已在精确 `allowedOrigins` 里。`localhost`、其它端口、`https`、后缀/前缀伪装均不在白名单且不免票。
- 威胁模型：服务只绑 loopback，单机单人。浏览器跨站页面（含 sandbox `null` Origin、表单、fetch、WebSocket）无法带出精确允许的 Origin，Host 白名单挡 DNS rebinding，无任何 `Access-Control-Allow-*` 头所以跨源读不到响应体。单机恶意进程能伪造 Host/Origin 或读内存，本来就不在承诺内。服务永不通配 CORS、不绑 `0.0.0.0`。
- WebSocket 不变：升级仍校验 Host/精确 Origin，`hello.token` 仍必须是有效进程 token；bootstrap 的免票只影响取 token，不改变 WS 认证。`/healthz`、静态、未知 API 行为不变。

## 3. 为什么保留可选 ticket

移除 ticket 生成/校验会动 `LoopbackServer` 形状、ready 握手字段、dev 脚本解析、一批 phase46 测试与文档，还让已发出的 `#launch` 链接行为变成“忽略 fragment”。保留的增量只有一个分支：有效票照旧消费、无效票明确 401。它现在不是安全边界（同源免票已足够取 token），只作旧链接/机器握手向后兼容。默认产品与 dev 不再生成或输出 ticket URL；`--handshake` 字段不变，仅 dev/测试读取，不打印原始行。

## 4. 前端与失败反馈

- 普通根加载仍只显示设置、不 fetch bootstrap、不开应用 `/ws`。点「开始游戏」才 `WsTransport.start → bootstrapCredential`。
- 无 `#launch`：POST `{}`，后端按同源 loopback 免票返回 token + cookie。带旧 `#launch`：先 `history.replaceState` 去掉 fragment，再 POST `{ticket}`；401 时只再 POST 一次 `{}`。新后端下同源第二次必为 200（有效 cookie 刷新或免票新签），所以旧过期/已消费票自动恢复；若仍 401/403（如非本机页、错 Host）立即抛 `TransportError('ticket-rejected')`，不循环。`kind` 名称保留兼容，仅改中文文案为 `无法完成本机连接授权，请从本机启动页面重新打开并重试`。
- `table.showSetup`：`#setupError` 增 `setup-error` danger 样式（红边、深红底、亮字、字重），仍 `role=alert`。提交时移除旧错误、按钮禁用并改文案 `正在连接…`；任何失败由 `presentSetup` 重建全新表单与可点按钮，任何成功由牌桌挂载替换设置，重试无残留状态。超时/协议失败/断线原有路径不动。
- token 仍只存在 `WsTransport` 私有内存，`hello` 发出即清空；不写 URL/DOM/存储/日志/console。

## 5. 入口输出

- 产品普通模式 stdout 仅 `sanguosha: http://127.0.0.1:<port>/`；opener 与 opener 失败 stderr 用同一 plain URL。`--handshake` 输出形状不变（含 token/launchTicket/launchUrl），仅机器通道。
- `dev.mjs` 后端仍以 `--port 0 --origin http://127.0.0.1:<devPort> --no-open --handshake` 启动，读 stdout ready JSON 只在内存取 port 与校验；不向终端转发原始行。首启输出 `sanguosha dev: http://127.0.0.1:<devPort>/`；重启输出 `sanguosha dev: backend restarted; URL unchanged: http://127.0.0.1:<devPort>/`（旧局断开后刷新即新局，不需新票）。Vite 代理 `changeOrigin:false` 保持浏览器 Origin/Host，后端 `allowedOrigins` 含 dev 源且为 loopback，故可免票。
- `LoopbackServer.launchTicket/launchUrl` 与 `CliStartResult.launchTicket/launchUrl` 保留兼容；产品普通输出不再使用。

## 6. 验证口径

- 单测/真实 loopback：见 tasks。原安全断言（错 Origin/Host、无 CORS、no-store、Vary、nosniff、body 限、无效/过期/重放票 401、跨实例独立秘密、token 不入帧/日志）全部保留；只把“同源无票无 cookie 必须 401”“错值 cookie 401”等与新授权直接冲突的期望改为新语义，并补非 loopback 显式 `--origin` 无票仍 401。
- 真实浏览器：产品 `dist-server/server.mjs` 与隔离 `SGS_DEV_PORT=5198 node scripts/dev.mjs` 各用全新 context 打开 plain 根，真实点击开始并用 DOM 驱动打到出牌/终局；记录 URL、cookie、WS 帧、token 泄漏扫描、console/pageErrors。另验旧票 hash 回退、cookie 刷新、失败可见与重试。证据只写 `tmp/phase47-loopback-access/`，不杀 owner 5173 进程、不删旧证据。
