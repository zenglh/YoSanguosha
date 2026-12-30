# server/product-host Specification

## Purpose

phase46 把 phase45 的 loopback 基础变成唯一产品宿主：一条命令构建 Web 与后端，`pnpm start` 同源托管构建产物并提供 `/ws`；浏览器以一次性启动凭据换内存连接 token，开发用一条命令起带 HMR 与代理的前后端。安全模型仍限本机单人 loopback。

## ADDED Requirements

### Requirement: 构建后同源产品入口

`pnpm build` SHALL 同时产出 `dist/` 与 ignored `dist-server/server.mjs`；`pnpm start` SHALL 运行已构建 bundle 并默认同源托管 `dist/` 与 `/ws`。未构建 MUST 明确失败而非服务源码；支持 `--port 0|指定端口`、`--no-open`、`--static` 测试覆盖，缺省只绑 `127.0.0.1:0`。

#### Scenario: 构建后直接可玩

- **WHEN** 干净工作树执行 `pnpm build` 后执行 `pnpm start -- --no-open --port 0`
- **THEN** 输出实际 loopback origin，`GET /healthz` 报 protocol 2，`/` 返回真实构建 index 且 JS/CSS/图片音频从同源 `/assets/**` 可取，`/ws` 可完成 v2 整局；源码未构建时 `start` 非零退出并说明先 build

#### Scenario: 端口冲突与多实例

- **WHEN** 两个默认实例启动，或第二个实例显式占用已监听端口
- **THEN** 两个默认动态实例有独立 origin/token/会话互不影响；固定端口冲突返回可读错误并非零退出，不静默改端口

### Requirement: 浏览器凭据不进入 URL 与日志

连接 token MUST 仅为进程内存秘密并只在 `POST /api/bootstrap` 响应与 `hello.token` 出现。CLI 启动链接只在 fragment 携带一次性短期 launch ticket；页面 MUST 在任何请求前移除片段并同源换取 token。会话 cookie MUST HttpOnly、SameSite=Strict、按端口命名；bootstrap MUST 校验 Host、精确 Origin 与 ticket/cookie，无 CORS 头。

#### Scenario: 正常换取与刷新

- **WHEN** Chromium 打开带 `#launch` 的产品 URL，随后刷新页面或另开同源标签
- **THEN** 地址栏、历史、Referer、日志、DOM 与 localStorage/sessionStorage 均无连接 token；首换后片段已去掉，HttpOnly cookie 让刷新再取 token；无票且无 cookie 的请求 401

#### Scenario: 跨源与过期拒绝

- **WHEN** 错误/过期/重复使用 ticket、错误 Origin、错误 Host、跨源页面 fetch 或旧进程 cookie 访问 bootstrap/WS
- **THEN** 均不返回 token 不建会话，无 `Access-Control-Allow-Origin`；合法同源 Origin 与 phase45 原生 WS token 客户端仍可用，token/ticket 不出 stderr

### Requirement: 开发一条命令与代理

`pnpm dev` SHALL 用一条命令启动可随源码重建重启的 Node 后端与 Vite HMR，并把 `/api/bootstrap` 与 `/ws`（含 upgrade）代理到该动态后端。Vite MUST 固定 loopback 宿主与显式端口，冲突直接失败；不得修改全局配置或新增依赖。

#### Scenario: 热更新与后端重启

- **WHEN** 开发者运行 `pnpm dev`，改 Web 样式与后端推演文件
- **THEN** Web 走真实同源代理完成 bootstrap、hello、开局并 HMR；后端重建后旧 WS 断开显示本局结束，新开一局连到新进程；退出脚本无遗留监听/子进程，端口已占时不抢端口

### Requirement: 产品静态与端点范围

同源宿主 SHALL 只提供构建后静态 GET/HEAD、`GET /healthz`、`POST /api/bootstrap` 与 `/ws` 升级；其余 `/api/*` 404，其他写方法 405。静态 MUST 保持 phase45 穿越、符号链接、隐藏文件、目录列举、MIME、nosniff 与缓存防护，错误不回显绝对路径。

#### Scenario: 产品静态不成为任意文件服务

- **WHEN** 真实产品宿主收到 `/`、哈希 JS/CSS、素材、`/../package.json`、编码穿越、junction 越界、目录、隐藏文件与未知 `/api/x`
- **THEN** 正常构建资源正确 MIME 可达，越界/目录/隐藏拒绝，未知 API 404，不暴露仓库源码、token 或文件系统路径
