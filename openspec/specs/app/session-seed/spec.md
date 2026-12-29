# app/session-seed Specification

## Purpose

定义 Web 入口的开局种子口径：不带 `seed` 时每次用 Web Crypto 生成新的随机正整数种子，显式 `?seed=<n>` 时完全确定可复现；种子经引擎既有 `room.rng` 派生全部随机决策，并在开局日志与导出中可见。

## Requirements

### Requirement: 默认随机种子

Web 入口在不带 `seed` 查询参数打开或刷新时 SHALL 每次生成一个新的、不可预测的开局种子，而不是固定值。新种子 SHALL 是 uint32 范围内的正整数（`1..0xffffffff`），主导来源 SHALL 是浏览器 Web Crypto 的 `crypto.getRandomValues`（不得用 `Math.random`，不得把电脑时间当作唯一来源；只有 `crypto.getRandomValues` 不可用的极端回退才可用时间/计时器异或）。页面当前没有其它重开/新开一局的入口；若将来新增，无显式 seed 时 SHALL 同样换新种子。

人机双方候选、随机先手（2 人局随机主公）、牌堆洗牌与之后一切随机决策 SHALL 由该种子经引擎既有的确定性 `room.rng` 派生；`src/engine/rng.ts` 与 `Room` 的确定性语义 SHALL NOT 改变（引擎不得收到非确定性随机源）。

#### Scenario: 无 seed 连续加载种子不重复

- **WHEN** 真实浏览器在同一页面不带 `seed` 参数连续加载/刷新 10 次
- **THEN** 10 次开局日志第一行的种子都是 `1..0xffffffff` 的正整数且两两不同

#### Scenario: 无 seed 时候选与先后手有变化

- **WHEN** 多次不带 `seed` 打开 1v1
- **THEN** 人类候选武将集合随每次种子变化，不再每次都是马超与庞德；先手（主公）既可能是人类也可能是电脑；所有候选都来自当前 51 将池

#### Scenario: 随机只经 room.rng

- **WHEN** 不带 `seed` 开局后，把日志第一行记下的种子作为显式 `?seed=<n>` 再开
- **THEN** 选将候选、先后手与后续随机决策来自同一个确定性随机流；复现某一局只需显式给出该种子并重复相同的人类操作

### Requirement: 显式种子完全确定可复现

带 `?seed=<n>`（`n` 为有限数值，含 `seed=0`）时 SHALL 按该数值原样构造 `Room` 的随机源，完全不消费 Web Crypto；同一种子、同样的人类操作 SHALL 在自动化、排查、回放中复现同一局。`?seed=0` SHALL 被当作显式种子 0，不得被当成缺省而改随机。无 `seed` 参数、空值或非数值才走默认随机。

#### Scenario: seed=0 两次一致

- **WHEN** 两次各自全新打开 `?players=2&seed=0` 并按相同操作点选同一候选
- **THEN** 两次日志种子行都是 `种子 0`，候选列表、先后手、双方武将与开局日志逐条一致

#### Scenario: 显式种子不使用随机源

- **WHEN** 以 `?seed=0`、`?seed=42`、`?players=2&seed=123` 调用种子解析
- **THEN** 分别返回 `0`、`42`、`123`，注入的随机函数一次都不被调用

#### Scenario: 缺省或非法值才随机

- **WHEN** 查询串没有 `seed`、`seed=` 为空、或 `seed=abc`/`NaN`
- **THEN** 每次调用都生成新的正整数种子

### Requirement: 种子在日志与导出中可见

开局日志第一行 SHALL 保留 `—— 开局 · 种子 <seed> · 1v1 ——`（或对应人数模式），便于用户从界面抄下种子复现该局。复制到剪贴板的日志与导出 txt SHALL 含同一行；导出文件名 SHALL 带该种子。种子 SHALL 是公开信息，不涉及手牌/牌堆隐藏内容。

#### Scenario: 复制与导出含种子

- **WHEN** 真实浏览器跑一局并点「复制」与「导出 txt」
- **THEN** DOM 日志、剪贴板文本、导出文件三者逐行一致且第一行含当前种子

#### Scenario: 导出文件名带种子

- **WHEN** 以种子 148 开局后点「导出 txt」
- **THEN** 下载文件名是 `sanguosha-log-seed-148.txt`，内容含 `—— 开局 · 种子 148 · 1v1 ——`
