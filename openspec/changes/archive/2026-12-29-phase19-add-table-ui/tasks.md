# Tasks

> 每组自带测试。每组结束跑 `pnpm lint && pnpm test && pnpm build`。
> 技术决定见 `design.md`（D1–D7）。

## 1. 素材通道（**独立验收：0 缺失**）

- [x] 1.1 `scripts/sync-assets.mjs`：维护「objectName → 实际文件名」映射表，从参照仓库拷到 `public/assets/`。
      **只复制，零图像处理**（CC BY-NC-ND 禁止演绎）。验证：脚本能跑通、`public/assets/` 生成
- [x] 1.2 **对账断言**（D1）：拷之前拿 `cards.json` 的 32 个牌型与 `generals.json` 的 60 个武将，
      逐个到参照仓库的**真实目录**里找，**缺一个就报错退出**。验证：故意把一个 key 改成不存在的名字，脚本必须**非零退出**并指出是哪一个（本机文件系统大小写不敏感，没有这条断言，拼错在本机永远暴露不出来）
- [x] 1.3 记录对账结果：`image/card/` 32/32、60 武将立绘 60/60 命中；`image/big-card/` **10 条例外**
      （8 条大小写 + `Blade`/`Halberd` 回退）。验证：脚本输出与这组数字逐条一致

## 2. 引擎补两条通知

- [x] 2.1 `Notify.CardUsed`（D2）：发在 `src/engine/card-use.ts` 里
      `await room.trigger(Event.CardUsed, use, use.from)` 那一行——**无条件执行**，在物理位移之后、目标事件之前。负载 `{from, card, to}`。
      验证：单测三条——**有人用牌**（拿到使用者/牌/目标）/ **被无懈抵消的也发** / **延时锦囊也发**（它没有结算目标，放在结算之后就会漏）
- [x] 2.2 `askForCardChosen` **单开一个 Notify 种类**（D3）：它现在与 `askForCard` 共用 `Notify.CardAsked`，负载形状不兼容。验证：单测一条——两种询问的种类不同；既有 `tests/tricks.test.ts` / `tests/nullification.test.ts` 全绿
- [x] 2.3 `src/engine/**` 仍零浏览器 API、无 `Math.random`。验证：ESLint 边界规则

## 3. 可单测的纯逻辑（**不碰 DOM**，D4）

- [x] 3.1 **请求收窄**：把 `unknown` 的负载收窄成具体请求类型。判据是「**通知种类 + 负载形状**」，不是只按种类（同一种类下有两类请求，见 2.2）。验证：单测——每个种类各一条，且**同一 Notify 种类下的两种请求分别收窄正确**
- [x] 3.2 **选择状态**：选中了哪些牌、哪些目标、此刻「确定」是否可用。**输入是候选与当前选择，不读 `Room`**。验证：单测——选牌/取消选牌/选目标/目标数上限/确定可用性的边界
- [x] 3.3 **应答组装**：把选择翻译成引擎要的形状。验证：单测——出牌（牌 + 目标）/ **弃牌恰好 N 张**（多一张少一张都不行）/ 放弃（不选牌）
- [x] 3.4 这三个模块 SHALL NOT import DOM。验证：新增的单测文件在 `environment: 'node'` 下全绿（引了 DOM 就红）

## 4. 渲染层与接线

- [x] 4.1 **渲染层**：移植 `docs/prototype/table.html` 的 DOM 骨架与 CSS 到 `src/web/`，按模块拆（不学原型的全局脚本）。
      **固定画布 1280×785 + 等比缩放居中**；⚠ `docs/prototype/README.md` 的 `885` 是笔误，以 **785** 为准。
      验证：`pnpm dev` 打开页面，牌桌正常显示、窗口缩放时等比缩放且不出视口
- [x] 4.2 **按通知增量更新**（D5）：不要 `innerHTML` 全量重刷——那会把进行中的选择状态冲掉。验证：人工——选了一张牌但还没点确定时，来一条无关通知（如别人摸牌），已选状态**不丢**
- [x] 4.3 **接 `HumanAgent`**：`onRequest` → 渲染 → 用户操作 → `submit()` 的闭环。
      **分发必须完备**（D7，漏一类就死锁）：穷尽式分支 + 给 `fallbackAfterMs` 一个**非零**兜底值。
      顺带修两个既存缺陷：负载丢了 `player`、`askForPlayerChosen` 漏收 `reason`。
      验证：人工走完四类操作（出牌 / 出闪 / 选目标 / 弃牌）；**引擎无未 settle 的询问**
- [x] 4.4 **`index.html` 重写**：牌桌容器 + 入口挂载；保留 `?seed=`（`main.ts` 已有）。验证：页面能起、能开一局
- [x] 4.5 **两个自检入口**：`?debug=overlap`（19 类选择器的可见元素两两求包围盒交集，**判定：重叠 0 处**）
      与 `?debug=interaction`（程序化走完选牌→选目标→确定，**判定：确定钮可用且画布不溢出**）。
      验证：两个入口各跑一次，输出结论**通过**
- [x] 4.6 **驱动方式**（D6）：本局**无身份、无武将**，胜负判定会整体早退、`finished` 永不为真——
      所以用 `runRounds(N)`，**不要用 `Room.start()`**（它会空转到回合上限抛错）。
      验证：页面能连续跑若干回合而不抛错；`tests/identity.test.ts` 的「无身份早退」用例仍绿（那是这条判断的依据）
- [x] 4.7 全量闸门：`pnpm lint && pnpm test && pnpm build` 全绿；记录用例总数（本条基线是 **623**）
- [x] 4.8 核对 `design.md` 的 D1–D7 与实现一致；特别确认 D2（`CardUsed` 发在**无条件**那一行）与 D6（页面用 `runRounds`）
- [ ] 4.9 手工验收：人类能完成四类操作（出牌 · 出闪 · 选目标 · 弃牌）+ 两个 `?debug=` 入口判定通过 + 引擎无异常

## Workflow follow-up

- 按 `/gg-apply` 跑独立 agent 对抗式审查，默认 3 轮修复循环。
- 全部通过后 `/opsx:archive` 归档，产出 `ui/table` 主 spec。

### 实施记录（2026-10-16）

**闸门**：`lint` 干净、**646 通过**（原 623 + `tests/notify.test.ts` 4 + `tests/web-logic.test.ts` 19）、`build` 通过。

**素材对账的实测**：把脚本指向 `tmp/` 里造的假树跑了一遍，验两件事——
① 缺文件时**非零退出并逐个列出路径**（实测列出 210 个），且**不产出任何文件**；
② 假树里放的是 `crossbow.png`（小写），脚本报的却是 `image/big-card/Crossbow.png` 缺失——
**这就是「本机不报错、Linux 上 404」的那个坑**，`existsSync` 拦不住，只有「列目录 + 字符串精确比」拦得住。
（这次探针还抓出脚本自己的一个缺陷：目录整个不存在时会抛裸堆栈而不是报「对账失败」。已修。）

**两个自检入口的实测**（无头 Edge，`--virtual-time-budget=8000 --dump-dom`）：

- `?debug=overlap` → 视口 746×483、26 个元素、**重叠 0 处**；各段高度 `.row-top=174 .band=251 .infobar=71 .selfbar=120`
- `?debug=interaction` → 五步全过：① 可选牌 5 张、确定不可用 ② 选牌后目标 1 个 ③ 选目标后确定可用
  ④ 缩放 0.583、画布 746×458、确定钮底 358 < 视口 483 → **完整可见** ⑤ 点确定后已选清空

**实现中一并修的既存缺陷**（`HumanAgent`，见 `proposal.md` 的 Impact）：
payload 丢了 `player`、`askForPlayerChosen` 漏收 `reason`，以及**一处时序 bug**——
它在 `onRequest` **之后**才存 `resolveFn`，所以回调里**同步**调 `submit` 会抛「当前没有等待中的询问」
（`?debug=interaction` 正是同步点击）。改成先存 resolve 再通知。

**一处文档更正**：`docs/prototype/README.md` 把延时锦囊图标的来源写成 `system/icon/`，
实际是 `image/icon/`（脚本按实际路径写）。

## 与 phase20 的边界

本 change **不做**：身份分配、选将界面、起手牌、`Notify.GameStart` / `GameOver`、
「打完一局」的验收。那些归 `phase20`——尤其**选将界面**还需要给 `ChoiceRequest` 加字段
（`choices` 现在是武将的裸 key，界面画不出中文名/势力/体力）。
