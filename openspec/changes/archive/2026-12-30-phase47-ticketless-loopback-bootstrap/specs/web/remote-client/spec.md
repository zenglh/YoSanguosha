# web/remote-client Specification

## Purpose

phase47 补充纯远程客户端在普通同源 loopback URL 下的启动、旧 ticket 链接回退与失败可见可重试；客户端仍无权威、不改协议帧。

## MODIFIED Requirements

### Requirement: 设置、终局与断线生命周期

普通根 SHALL 显示设置且不建连接、不请求 bootstrap；旧调试 URL 映射为 StartSetup 经同源 WS 直启。点「开始游戏」时才同源 `POST /api/bootstrap`（普通无 `#launch` 发 `{}`，由服务端本机同源免票授权）再建 `/ws` 发 `hello`。实际 mode/timer/seatCount/seed 只读 started；显式 seed 同步权限于返回值。断开/后端停止 MUST 立即取消本地展示状态并明示本局结束，不自动续局；重连只开新局，刷新回设置。

#### Scenario: 重开、改设置与断线

- **WHEN** 真实服务或假传输下依次终局重新开始、更改设置、活动 prompt 时断网、后端关闭及刷新旧 URL
- **THEN** restart 同连接沿用配置由服务端产生后继/新种子；更改设置丢弃旧 WS/日志/计时并预选当前值；断线停 ticker/清草稿、不能发送旧答案，重连生成新 gameId 新局；刷新停设置不恢复旧局；普通无 hash 根刷新后不保留连接凭据，再点开始重新同源免票进入新局

## ADDED Requirements

### Requirement: 启动旧票有界回退与失败可见可重试

启动请求带 `#launch` 时页面 MUST 在任何请求前去掉该 fragment，并只先发一次 `{ticket}`；票被 401 拒绝时 MAY 再发一次 `{}` 作旧票/刷新回退，MUST NOT 无限重试，403 不回退。启动失败 MUST 在设置页显示清晰可见的中文 `role=alert` 错误，并恢复可用的重试入口，不得表现为无响应。连接 token MUST 仍只经闭包内存交 `hello`，不入 URL/DOM/storage/console。

#### Scenario: 普通根直开与旧票清理

- **WHEN** 全新上下文打开无 hash/query 的普通 `http://127.0.0.1:<port>/` 点开始；或打开带过期/已消费 `#launch=<old>` 的 URL 点开始
- **THEN** 普通根首屏只显示设置且未开应用 `/ws`；点开始后按钮先显示「正在连接…」，发送 `{}` 并正常进入选将/出牌，token 只经内存交 `hello`；旧票 fragment 先被去掉，最多 `{ticket}` 一次加 `{}` 一次，在新后端的同源 loopback 下自动恢复进入对局，浏览器仅记录首个 401 网络日志

#### Scenario: 启动失败可见且可重试

- **WHEN** 点击「开始游戏」后 bootstrap 网络失败或返回 403/401
- **THEN** 不循环请求；设置页显示高对比 danger 样式的中文 `#setupError`（`role=alert`，如「无法连接本机服务，请确认服务已启动后重试」「无法完成本机连接授权，请从本机启动的页面访问并重试」），开始按钮恢复可用且文案回到「开始游戏」，再点可重试成功进入对局，token 不出现在页面/错误文案/console
