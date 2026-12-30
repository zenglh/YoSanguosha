# server/product-host Specification

## Purpose

phase48 产品协议由 v2 升 v3：`/healthz` 报 protocol 3，bootstrap 响应 `{v:3,token}`，同源整局走 v3（含选将前 identity 帧）；phase47 免票、旧票兼容、安全与静态边界不变。

## MODIFIED Requirements

### Requirement: 构建后同源产品入口

`pnpm build` SHALL 同时产出 `dist/` 与 ignored `dist-server/server.mjs`；`pnpm start` SHALL 运行已构建 bundle 并默认同源托管 `dist/` 与 `/ws`。未构建 MUST 明确失败而非服务源码；支持 `--port 0|指定端口`、`--no-open`、`--static` 测试覆盖，缺省只绑 `127.0.0.1:0`。普通模式 stdout、自动打开的 URL 与 opener 失败提示 MUST 只使用不带 fragment/query 的普通 `http://127.0.0.1:<port>/`。

#### Scenario: 构建后直接可玩

- **WHEN** 干净工作树执行 `pnpm build` 后执行 `pnpm start -- --no-open --port 0`
- **THEN** stdout 只有 `sanguosha: http://127.0.0.1:<port>/`（无 `#launch`、无 ticket、无 token），`GET /healthz` 报 protocol 3，`/` 返回真实构建 index 且 JS/CSS/图片音频从同源 `/assets/**` 可取，全新浏览器上下文直接打开该普通 URL 点开始即可经无票同源 bootstrap 与 `/ws` 完成 v3 整局；stderr 不含 token/ticket；源码未构建时 `start` 非零退出并说明先 build

#### Scenario: 端口冲突与多实例

- **WHEN** 两个默认实例启动，或第二个实例显式占用已监听端口
- **THEN** 两个默认动态实例有独立 origin/token/cookie secret/会话互不影响，各自 stdout 只给普通 URL；固定端口冲突返回可读错误并非零退出，不静默改端口，错误不含任何实例 token 或 ticket

### Requirement: 浏览器凭据不进入 URL 与日志

连接 token MUST 仅为进程内存秘密，只在 `POST /api/bootstrap` 响应与 `hello.token` 出现。普通 CLI/dev 默认 MUST 输出/打开不带 fragment/query 的 loopback 普通 URL；`#launch` 仅为可选兼容旧票。页面有 `#launch` MUST 先移除片段；无票同源发 `POST {}`。cookie MUST HttpOnly、SameSite=Strict、按端口命名且值非 token。bootstrap MUST 精确校验 Host/Origin、无 CORS；显式无效 ticket MUST 401 且不得降级；无票自授权仅限只绑 `127.0.0.1` 的 loopback 传输上允许的本机源；WS 仍须有效 token 与 Origin/Host。

#### Scenario: 正常换取与刷新

- **WHEN** 全新浏览器上下文打开普通 `http://127.0.0.1:<port>/`（无 hash/query/ticket、无旧 cookie）后点「开始游戏」、刷新，或打开旧有效 `#launch` 链接
- **THEN** 首屏只显示设置不取凭据；点开始后同源 `POST {}` 返回 200 `{v:3,token}` 并签 HttpOnly/SameSite=Strict/Path=/ 的按端口 cookie（值与 token/ticket 独立），页面经 `/ws` `hello` 进入对局；地址栏、历史、Referer、日志、DOM 与 localStorage/sessionStorage 均无连接 token；刷新凭 HttpOnly cookie 或再次同源免票取得 token；旧 `#launch` 的 fragment 在 bootstrap 前被去掉；stdout/stderr 无 token/ticket

#### Scenario: 跨源与过期拒绝

- **WHEN** 缺/错/`null`/跨源 Origin、错 Host、坏 JSON/未知字段/超长 body；错误/过期/重复使用/他实例 ticket（即使同源且带有效 cookie）；显式非 loopback `--origin` 的无票无 cookie 请求；或错 Origin、错/缺 token 的 WS 握手
- **THEN** 分别 403/400/413/401，均不返回 token、不签发新 cookie、不建会话、无 `Access-Control-Allow-*`；失败不消费有效 ticket；合法同源有效票与合法 cookie 仍可用，phase45 原生 WS token 客户端仍可用；仅错/旧值 cookie 在同源 loopback 下按首次免票处理并覆盖为本实例 cookie；token/ticket 不出 stderr
