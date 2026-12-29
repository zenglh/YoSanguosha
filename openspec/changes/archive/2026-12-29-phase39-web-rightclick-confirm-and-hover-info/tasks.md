# Tasks

- [x] 1.1 `selection.ts` 新增 `canRightClickConfirm` 纯函数
- [x] 1.2 `table.ts` 手牌 `contextmenu` → `onCardConfirm`；`main.ts` 守卫后调用 `submitCurrent(true)`
- [x] 2.1 新增 `src/web/info.ts` 从 `src/data/*.json` 派生武将/装备/判定 TooltipModel
- [x] 2.2 新增 `src/web/tooltip.ts` 固定浮层跟随鼠标/视口边缘翻转/不拦截事件
- [x] 2.3 `table.ts` 绑定对手立绘、对手装备/判定、自己看板/装备/判定；补渲染对手 `.judge`；`style.css` 样式
- [x] 2.4 原生 title 挪到 `.nm`，移除 `.selfbar.title` 避免叠显
- [x] 3.1 新增 `tests/web-ux-hover-confirm.test.ts`（右键条件 6 例 + 信息映射 3 组）
- [x] 3.2 `pnpm lint` / `pnpm build` / `pnpm test`
- [ ] 3.3 人工真实浏览器试玩验收（本轮环境未做自动化浏览器点击）
- [ ] 3.4 归档 change（待人工验收）
