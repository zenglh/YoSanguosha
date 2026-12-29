# Proposal

## Why

引擎已经能打完整一局（M1a–M1c），但**人在浏览器里没法玩**：`src/web/` 到现在只有一个「日志演示层」——
`LogPresenter` 把通知打成一行行文字、`main.ts` 开 4 个 AI 自己跑两轮。没有牌桌、没有手牌、
没有目标选择，`HumanAgent` 写好了却**零调用方**。

这是 M1 里唯一能从零做起、也最大的一块：前面 18 个 change 都是「引擎里对、人看不见」。

## What Changes

- **素材通道**：新建 `scripts/sync-assets.mjs`，按「objectName → 实际文件名」映射表从参照仓库拷素材到
  `public/assets/`（不入 git）。**只复制，零图像处理**（CC BY-NC-ND 禁止演绎）。
  脚本**对着参照仓库的真实目录断言** 32 个牌型 + 60 个武将全部命中，缺一个就报错退出。
- **引擎补两条通知**（UI 现在只能从「手牌莫名变少」去猜有人出了牌）：
  - 新增 `Notify.CardUsed`：「谁对谁用了什么牌」，**在结算之前无条件发**——被无懈取消的与延时锦囊也要发得到。
  - 给 `askForCardChosen` **单开一个 Notify 种类**：它现在与 `askForCard` 共用 `Notify.CardAsked`，
    两者 payload 形状不兼容，按 Notify 收窄会读错形状。
- **可单测的纯逻辑**（本 change 唯一的自动化验证）：请求收窄、选择状态、应答组装。
  不碰 DOM，因此不需要 jsdom。
- **牌桌渲染层**：移植 `docs/prototype/table.html` 的 DOM 骨架与 CSS（1280×785 固定画布 + 等比缩放），
  JS 重写为**按通知增量更新**。
- **接 `HumanAgent`**：`onRequest` → 渲染 → 用户操作 → `submit()` 的闭环。
- **两个自检入口**：`?debug=overlap`（元素两两求交，判定「重叠 0 处」）与
  `?debug=interaction`（程序化点击走完选牌→选目标→确定）。

## Capabilities

### New Capabilities

- `ui/table`: 浏览器牌桌——引擎要发布的**通知契约**、人类交互的往返、固定画布的排版约束、
  以及两个自检入口。

> 只列一个 capability 是照 `phase17`/`phase18` 的先例：那两次都把引擎侧的原语/契约改动放进了
> change 自己的 capability，没有为它单开一个引擎 capability。

### Modified Capabilities

（无。本 change 不改任何既有主 spec 的需求。）

## Impact

**新增文件**
- `scripts/sync-assets.mjs` —— 素材同步（Node，`.mjs`）
- `src/web/` 下若干模块 —— 渲染层、请求分发、选择状态、应答组装
- `tests/web-*.test.ts` —— 纯逻辑单测

**改动既有文件**
- `src/engine/presenter.ts` —— 加 `Notify.CardUsed` 与一个新的 Notify 种类
- `src/engine/card-use.ts` —— 在 `Event.CardUsed` 那一行发通知
- `src/engine/room.ts` —— `askForCardChosen` 改用新的 Notify 种类
- `src/web/human-agent.ts` —— payload 补上 `player`、`askForPlayerChosen` 补收 `reason`、给兜底超时
- `src/web/main.ts` / `index.html` —— 入口重写

**验收方式改变（有意的）**：本局是**无身份、无武将**的，所以**不能用 `Room.start()` 驱动**——
无身份局面的胜负判定会整体早退，`finished` 永不为真，`start()` 会空转到回合上限**抛错**。
改用 `runRounds(N)`，验收只到「人类能完成四类操作 + 引擎无异常且无未 settle 的询问 + 两个 debug 入口通过」。

**Non-Goals（明确不做）**
- **「打完一局」与选将界面** —— 归 `phase20`（那时才有身份与武将；选将界面还要给 `ChoiceRequest` 加字段）。
- **jsdom / DOM 自动化测试** —— 按项目口径走人工验收 + 两个 `?debug=` 入口。
- 动画细节、音效与台词（M3）、移动端、身份推理（M2）。
- 引擎补「被无懈/被取消」的通知 —— 本 change 显示不了无懈的完整过程，记 `shortcut:`。
