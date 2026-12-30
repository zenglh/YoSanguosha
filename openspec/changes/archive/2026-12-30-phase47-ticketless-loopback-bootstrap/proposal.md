# Proposal

## Why

phase46 让 `pnpm dev` 与 `pnpm start` 默认只给出 `http://127.0.0.1:<port>/#launch=<ticket>`。owner 反馈收藏、刷新、直接输入普通地址都不行，本机同源访问不该强制带 ticket。ticket 是一次性、短期、每进程随机；dev 后端重建重启就换 ticket 与 cookie secret，owner 用旧链接打开的设置页点「开始游戏」时，前端先交旧票得到 401，再以空 body 加旧 cookie 得到 401，只在设置表单里换成一行的弱样式提示，看起来像按钮无响应。

单机产品只绑 `127.0.0.1`，浏览器跨站页面发往 loopback 的请求带不了服务端白名单里的精确 Origin（同源 `http://127.0.0.1:<port>` 或 dev `--origin http://127.0.0.1:5173`），Host 白名单与无 CORS 又挡住 DNS rebinding 与读取响应。无票自授权不降低对跨站网页的门槛；它仍不防本机恶意进程，本机进程本来就能伪造 Origin/Host 或读内存。

## What Changes

1. **bootstrap 免票同源自授权。** `POST /api/bootstrap` 无 `ticket`、无有效 cookie 时，仅当请求落在只绑 `127.0.0.1` 的传输、Host 已过白名单、`Origin` 精确属于允许集且是 `http://127.0.0.1:<port>` 本机 HTTP 源，才下发 `{v:2,token}` 与新的按端口 HttpOnly/SameSite=Strict cookie。显式非 loopback `--origin` 仍可凭有效 ticket 或有效 cookie 换 token，但不能仅凭 Origin 免票。缺/错/`null`/跨源 Origin 仍 403；错 Host 仍 403；坏 JSON、多余字段、超长 body 仍 400/413；成功/失败都无 CORS、no-store、Vary Origin、nosniff。
2. **ticket 保留为可选向后兼容，不承担新授权。** 有效一次性 ticket 仍可换 token 并签 cookie；重放/过期/伪造票仍 401，且带显式无效 ticket 的请求不会被免票通道放行。合法 cookie 刷新仍返回同一 token、不再重复 Set-Cookie；旧/错值 cookie 在同源 loopback 下按首次免票请求处理并覆盖为本实例 cookie。旧 `#launch` 链接由前端一次有界 `{}` 回退自动恢复。
3. **默认入口改为普通 URL。** `pnpm start` 普通 stdout、自动打开的系统浏览器与 opener 失败提示只用 `http://127.0.0.1:<port>/`；`pnpm dev` 首启与后端重启都只打印 `http://127.0.0.1:<devPort>/`，不再输出或要求新 ticket。`--handshake` 仍是仅 dev/测试读取的机器通道，形状不变；连接 token 仍绝不出现在普通 stdout/stderr/URL。
4. **启动失败清楚可见且可重试。** 点「开始游戏」后按钮立即进入「正在连接…」禁用态；失败回到全新设置表单，错误用高对比 danger 样式 `#setupError`（`role=alert`）显示明确中文原因，按钮恢复可用可再点，不自动循环请求。传输失败文案改为不依赖「重新打开启动链接」的说法；旧票 401 仍只重试一次 `{}`，403 不回退，token 仍只存闭包内存。
5. **验证与文档。** 更新 bootstrap/product-host/真实 WS 回归与浏览器探针；实测 plain 产品 URL 与隔离端口 dev plain 页面、旧票 hash、失败重试、token 不出 URL/DOM/存储/控制台。同步主 spec、`CLAUDE.md`、架构决策档、tasks 与 `tmp/phase47-loopback-access/report.md`。不归档，待独立审查。

## Impact

- 代码面：`src/server/http/bootstrap.ts`、`src/server/transport/ws-adapter.ts`、`src/server/main.ts`、`scripts/dev.mjs`、`src/web/transport/ws.ts`（注释与失败文案）、`src/web/ui/table.ts` 与 `src/web/style.css`（启动状态与错误样式）。不改协议帧/fixtures、`src/engine/**`、`src/ai/**`、`src/data/**`、`src/web/client/**` 状态机、依赖或构建配置。
- 测试面：`tests/server/bootstrap.test.ts`、`tests/server/product-host.test.ts`、`tests/web-client-transport.test.ts`；其余安全断言保留，只改与新授权语义直接冲突的期望并补新边界。
- 非目标：联机/多用户/公网、绑 `0.0.0.0`、通配 CORS、防本机恶意进程、移除或重定义 v2 协议帧、改玩法/AI/牌表、引入新依赖。
