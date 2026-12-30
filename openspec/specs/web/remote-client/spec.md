# web/remote-client Specification

## Purpose

Web 产品是协议 v3 的纯远程客户端。纯状态、回放、交互和 ViewModel 可在 Node 用假传输与假时钟测试；DOM 只显示 ViewModel 并发意图。规则、随机、日志裁剪、合法目标与超时托管只在 Node 后端。

## Requirements

### Requirement: 客户端无权威

`src/web/**` 生产运行时代码 MUST NOT 创建 `Room/Player/AiAgent/HumanAgent` 或导入 engine/ai/server/Node/非纯标签 shared，不得调用 `logEntries`、`canSelectTarget`、fallback 策略、Web Crypto 种子或规则人数时限映射。服务端 `ViewerState/Prompt/LogEntry` 是唯一牌局真相；本地仅保存草稿、短暂呈现和倒计时显示。

#### Scenario: 运行包与源码无旧权威

- **WHEN** lint、Vite 构建检查与扫描 `dist/assets/*.js`，并检查页面全局对象
- **THEN** 任何 Web 到 engine/ai/server/node 的导入被 ESLint 拒绝；构建模块图与产物无这些模块；页面没有 Room/Player/Agent 实例、没有引擎随机或本地超时提交

### Requirement: 有序回放与真实展示确认

客户端 SHALL 按 seq 顺序处理展示帧，重复旧 seq 幂等忽略、缺口失败关闭；started/identity/event/log/prompt/promptClosed/gameOver 的 ack MUST 等对应渲染完成及所需停留结束，禁止收到即确认。事件按本地节拍呈现，五谷发放批次只在 finished 整批呈现；`identity` 帧与事件内嵌 `ViewerState` 一样整体替换观察者视图，是选将前权威身份投影；本地身份猜测标记只是本局客户端 UI 状态，不改 wire/日志/权威状态。旧连接/旧 gameId/旧 requestId 的异步结果 MUST NOT 污染新局。

#### Scenario: ack 是展示水位不是收包回执

- **WHEN** fake scheduler 下短时间内排入多个 AI 事件、日志与随后 prompt，客户端尚在慢档停留或标签未绘制
- **THEN** 未展示/未停完的 seq 不进 ack；完成拍后只发累计已展示水位；服务端据此释放 prompt 并起计时，客户端不能用提前 ack 抢跑；重复/gap/快速 restart 均按约定丢弃或失败关闭

#### Scenario: 五谷与日志同拍

- **WHEN** 五谷选择后收到 grace-distribution 的 state-changed 与多條获得日志，随后 grace-finished
- **THEN** 批次内不逐张改手牌，日志暂存，finished 到达一次渲染最终手牌并成批追加日志、按住再确认；中途临时断线清队列，旧 finished 不进新局

### Requirement: 全部询问由 DTO optionId 与 View 驱动

11 类 prompt SHALL 各有 UI 落点。交互草稿只引用当前 requestId 的 optionId、skill、choice value、seat 或实体牌 id；答案 MUST 只发协议 Answer/Cancel，禁止客户端计算合法性或 fallback。queryTargets SHALL 按实际前缀异步驱动可点目标并防旧响应，双击/旧请求 MUST NOT 重复提交。

#### Scenario: 出牌目标与旧交互

- **WHEN** 真实 DTO 覆盖单目标多合法座位、多目标前缀、乱武白名单、原位 ViewAs/丈八/连环两意图、强袭装备槽、制衡混合、拼点确认、火攻展示与响应
- **THEN** 客户端仅显示 prompt.view、candidates.viewAs、options 与服务端查询结果；只提交当前选项；server 拒绝非法/迟到后 UI 按错误解锁或等关闭，无本地选牌规则、无负 id 幽灵节点、无重复扣牌

#### Scenario: 非出牌答案语义不回退

- **WHEN** 用户操作 choice、choose-player、choose-players、invoke-skill、choose-card（含五谷与暗手牌）、观星、弃牌取消、forced 选牌
- **THEN** 分别发送正确 Answer 形状；choose-players 取消发 pass 而非超时取向的前 min 名；forced 无取消；五谷乐观灰化可回滚；观星星顶底仅排列本次 optionId；超时只由 promptClosed 权威清除

### Requirement: 计时只显示不裁决

有限 prompt SHALL 以展示到可决策的单调时刻为本地锚显示剩余秒与进度，到零 MUST NOT 生成答案、取消或托管；`unlimited` MUST 无进度条且不启动 ticker。promptClosed、终局、断开、返回设置 MUST 停 ticker 并清草稿，新请求重新计满显示。

#### Scenario: 30/60/120 与不限时

- **WHEN** 假时钟分别推进各有限档边界，另测 unlimited 长时间挂机与后台标签节流
- **THEN** 有限档只更新显示文本/进度，不触发服务端动作，真正结清只来自收到的 promptClosed/事件；unlimited 从不安排客户端计时器、不自动代答

### Requirement: 设置、终局与断线生命周期

普通根 SHALL 显示设置且不建连接、不请求 bootstrap；旧调试 URL 映射为 StartSetup 经同源 WS 直启。点「开始游戏」时才同源 `POST /api/bootstrap`（普通无 `#launch` 发 `{}`，由服务端本机同源免票授权）再建 `/ws` 发 `hello`。实际 mode/timer/seatCount/seed 只读 started；显式 seed 同步权限于返回值。断开/后端停止 MUST 立即取消本地展示状态并明示本局结束，不自动续局；重连只开新局，刷新回设置。

#### Scenario: 重开、改设置与断线

- **WHEN** 真实服务或假传输下依次终局重新开始、更改设置、活动 prompt 时断网、后端关闭及刷新旧 URL
- **THEN** restart 同连接沿用配置由服务端产生后继/新种子；更改设置丢弃旧 WS/日志/计时并预选当前值；断线停 ticker/清草稿、不能发送旧答案，重连生成新 gameId 新局；刷新停设置不恢复旧局；普通无 hash 根刷新后不保留连接凭据，再点开始重新同源免票进入新局

### Requirement: 启动旧票有界回退与失败可见可重试

启动请求带 `#launch` 时页面 MUST 在任何请求前去掉该 fragment，并只先发一次 `{ticket}`；票被 401 拒绝时 MAY 再发一次 `{}` 作旧票/刷新回退，MUST NOT 无限重试，403 不回退。启动失败 MUST 在设置页显示清晰可见的中文 `role=alert` 错误，并恢复可用的重试入口，不得表现为无响应。连接 token MUST 仍只经闭包内存交 `hello`，不入 URL/DOM/storage/console。

#### Scenario: 普通根直开与旧票清理

- **WHEN** 全新上下文打开无 hash/query 的普通 `http://127.0.0.1:<port>/` 点开始；或打开带过期/已消费 `#launch=<old>` 的 URL 点开始
- **THEN** 普通根首屏只显示设置且未开应用 `/ws`；点开始后按钮先显示「正在连接…」，发送 `{}` 并正常进入选将/出牌，token 只经内存交 `hello`；旧票 fragment 先被去掉，最多 `{ticket}` 一次加 `{}` 一次，在新后端的同源 loopback 下自动恢复进入对局，浏览器仅记录首个 401 网络日志

#### Scenario: 启动失败可见且可重试

- **WHEN** 点击「开始游戏」后 bootstrap 网络失败或返回 403/401
- **THEN** 不循环请求；设置页显示高对比 danger 样式的中文 `#setupError`（`role=alert`，如「无法连接本机服务，请确认服务已启动后重试」「无法完成本机连接授权，请从本机启动的页面访问并重试」），开始按钮恢复可用且文案回到「开始游戏」，再点可重试成功进入对局，token 不出现在页面/错误文案/console
