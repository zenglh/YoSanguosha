# Tasks

## 1. 复现与测量

- [x] 1.1 用 owner 截图像素测量与真实 Edge 复现确认条件：CSS 1600×812 @ DPR 1.8，phase49 compact 档
- [x] 1.2 取真实五人待答选中态 before-owner/idle/hover 证据，记录旧手牌盒/上浮/外环/尺度数值

## 2. 纯布局与呈现

- [x] 2.1 重写 `layoutTableStage`：尺度、环周坐标、中央带、多牌、手牌安全区；兼容 `layoutSeatColumns`
- [x] 2.2 `Table` 应用 CSS 变量/每席坐标，ResizeObserver 原位更新；多牌按现有 feed 切 `.multi`；装备原版小整卡、手牌数叠层
- [x] 2.3 重写牌桌样式：环周 absolute 座位、放大牌堆/出牌、安全手牌盒、dense/narrow 紧凑 6–8 人错层与可读注脚
- [x] 2.4 移除两排旧布局，不触碰规则/AI/数据/协议/服务端/依赖/素材

## 3. 验证

- [x] 3.1 更新并扩充 `tests/web-client-seat-layout.test.ts`（11 例：尺度/中央/环周/6–8人/多卡/手牌安全/非法输入）
- [x] 3.2 真实 Edge owner 条件 before/after 同态、悬停、选中、键盘焦点与减少动效
- [x] 3.3 真实 Edge 11 视口五人局 idle/selected 几何与健康检查
- [x] 3.4 真实自然对局动态证据：单张、装备、AOE、使用+响应双卡
- [x] 3.5 真实 Edge `?players=6|7|8` 五人视口共 15 例：无重叠、立绘与徽章可命中、本地猜标循环
- [x] 3.6 最终全量 lint/test/build/build:server/test:server 与 openspec 校验（数字见报告）

## 4. 留待后续

- [x] 4.1 coordinator 派独立只读复核（本轮不审查、不归档、不 commit/push）
  - 已完成（2027-01-01）：独立对抗审查 `tmp/review-phase50/report.md` 结论 **可签收**，未发现阻断/重要/一般功能或布局缺陷。审查独立重建 `dist-server`/`dist` 并在真实 Edge 复验 owner 1600×812@DPR1.8（idle/hover/selected 截图与实测）及 8 人 800×600 窄屏（7/7 立绘与徽章 `elementFromPoint` 命中、可点猜标）；独立门禁 `pnpm lint` exit 0、`pnpm test` **132 files / 2005 tests passed**、`pnpm build` exit 0（41 modules，CSS `index-Bc39u8ya.css` 149.08 kB gzip 26.97，JS `index-CamJffrp.js` 227.34 kB gzip 62.21，server 同命令成功）、`pnpm test:server` **16 files / 297 tests passed**、`openspec validate phase50-table-ring-proportions-and-hand-safe-area --strict` exit 0、`openspec validate --all` exit 0 34 passed / 0 failed。审查未独立重跑全部 11 视口/6–7 人各视口/动态四类/真实键盘焦点截图/读屏等，归实现者原始证据与 owner 人工验收边界；审查确认牌堆无数字/顶牌为需另开协议投影的非阻断边界。
- [ ] 4.2 owner 人工试玩观感与验收（未记录前不宣称已验收）
- [ ] 4.3 牌堆数量计数与真实弃牌顶牌展示：需先扩展协议/服务端权威投影，本轮守边界仅原版牌背与标签
  - 保留未做：协议 v3 `ViewerState`/`GameEvent` 无牌堆、弃牌堆计数或弃牌顶牌字段，客户端无权威来源；phase50 不改协议/服务端，只显示原版牌背与「牌堆」「弃牌」标签，不伪造数字/顶牌。如 owner 需「牌堆 N/弃牌 N」或真实顶牌，另立协议/服务端投影 change。

## 5. 归档收尾（2027-01-01 文档收尾）

- 官方 CLI `pnpm exec openspec archive phase50-table-ring-proportions-and-hand-safe-area --yes` 归档并同步主 spec（见 `tmp/docs-cleanup-phase50/report.md`）；tasks 13/15，未勾仅 4.2 owner 人工验收与 4.3 牌堆数字/顶牌（协议边界）。未 commit/push；`.claude/skills/gg-apply/SKILL.md` 外部脏改未触碰、不属本 change。
