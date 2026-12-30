# web/remote-client Specification

## Purpose

phase48 起 Web 是协议 v3 的纯远程客户端；选将前 `identity` 显示帧按 seq 回放并计入 ack；本地身份标记仅 UI 状态，不进 wire/日志/权威。

## MODIFIED Requirements

### Requirement: 有序回放与真实展示确认

客户端 SHALL 按 seq 顺序处理展示帧，重复旧 seq 幂等忽略、缺口失败关闭；started/identity/event/log/prompt/promptClosed/gameOver 的 ack MUST 等对应渲染完成及所需停留结束，禁止收到即确认。事件按本地节拍呈现，五谷发放批次只在 finished 整批呈现；`identity` 帧与事件内嵌 `ViewerState` 一样整体替换观察者视图，是选将前权威身份投影；本地身份猜测标记只是本局客户端 UI 状态，不改 wire/日志/权威状态。旧连接/旧 gameId/旧 requestId 的异步结果 MUST NOT 污染新局。

#### Scenario: ack 是展示水位不是收包回执

- **WHEN** fake scheduler 下短时间内排入多个 AI 事件、日志与随后 prompt，客户端尚在慢档停留或标签未绘制
- **THEN** 未展示/未停完的 seq 不进 ack；完成拍后只发累计已展示水位；服务端据此释放 prompt 并起计时，客户端不能用提前 ack 抢跑；重复/gap/快速 restart 均按约定丢弃或失败关闭

#### Scenario: 五谷与日志同拍

- **WHEN** 五谷选择后收到 grace-distribution 的 state-changed 与多條获得日志，随后 grace-finished
- **THEN** 批次内不逐张改手牌，日志暂存，finished 到达一次渲染最终手牌并成批追加日志、按住再确认；中途临时断线清队列，旧 finished 不进新局
