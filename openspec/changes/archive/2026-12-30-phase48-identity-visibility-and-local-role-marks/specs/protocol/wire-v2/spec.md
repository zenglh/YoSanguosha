# protocol/wire-v2 Specification

## Purpose

phase46–47 历史协议 v2 于 phase48 冻结，由 protocol/wire-v3 独占取代；仅保留历史合同与冻结 fixtures，不协商、不双解析。

## MODIFIED Requirements

### Requirement: v2 独占与版本切换

phase46–47 产品服务端与客户端曾全部使用 `v:2` 与 `hello.protocol:2`，v2 帧保持封闭形状、11 类 prompt/answer、控制命令与错误码。phase48 起 v2 冻结为历史合同：产品 MUST NOT 解析或发送 v2，`protocol/wire-v3` 独占；收到 `v:1`/`v:2` 或非法版本 MUST 回 `UNSUPPORTED_VERSION` 后关闭，不降级、不双发、不双解析。v2 的历史语义由 `protocol/wire-v3` 继承。

#### Scenario: v2 历史合同不再被产品接受

- **WHEN** phase48 产品服务端/客户端运行，且另一连接向 v3 后端发送 v2 hello、v2 帧或 v1/v2 混合版本帧
- **THEN** v2 与 v1 连接均未创建 Room 即被 `UNSUPPORTED_VERSION` 拒绝；产品构建产物不含 v1/v2 兼容分支；`protocol/fixtures/v2/` 保留为冻结历史样例不再被产品测试读取，现役契约在 `protocol/fixtures/v3/`

#### Scenario: fixtures 成为客户端契约（历史）

- **WHEN** phase46 运行协议测试并把 `protocol/fixtures/v2/*.json` 直接交给当时 Web store、答案编码器与传输守卫
- **THEN** 53 个合法样例（20 客户端 + 33 服务端）与原非法清单（35/93）全部按 v2 封闭守卫通过/拒绝；该样例集自 phase48 起冻结保留，不再随现役改动变化
