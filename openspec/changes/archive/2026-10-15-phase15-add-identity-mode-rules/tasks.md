# Tasks

> 每组自带测试。每组结束跑 `pnpm lint && pnpm test && pnpm build`。
> 技术决定见 `design.md`（D1–D6）；本计划由一轮独立对抗审查过（胜负判定链的顺序与两处刹车是审查抓出来的）。

## 1. 分配表与身份分配

- [x] 1.1 `src/engine/identity.ts`：四档分配表（5/6/7/8）+ 不在档内抛错。验证：单测五条（四档逐项对表 + 4 人/9 人抛错）
- [x] 1.2 `assignRoles(room, players, lordSeat?)`：主公固定在指定座次（默认第一人），其余身份用 `room.rng` 洗牌后依次分配；**只写身份、不动体力**。验证：单测三条（主公在指定座次 / 同种子两次分配一致 / 体力与上限不变）
- [x] 1.3 `applyLordBonus(player)`：主公 `maxHp += 1` 且 `setHp(hp + 1)`；非主公不动。验证：单测两条

## 2. 胜负判定

- [x] 2.1 `Event.GameOver` 的负载从「无」改成「谁赢了」，并加一条房间级规则订阅 `Event.GameOverJudge`（`Room` 构造时注册）。验证：类型检查通过；单测断言事件序列里出现 `GameOver` 且负载带胜方
- [x] 2.2 判定链**按固定顺序**：已结束早退 → 主公阵亡且内奸是唯一存活者 → 内奸胜；主公阵亡（其余）→ 反贼胜；反贼与内奸全灭 → 主公忠臣胜。验证：单测**对照**四条（内奸单挑 / 主公倒在别人手里 / 反贼全灭仍反贼胜 / 反贼内奸全灭主公方胜）——把第 2、3 条写反会当场红
- [x] 2.3 判完置 `Room.finished` 并**不再判第二次**（后续死亡不覆盖胜方）。验证：单测一条——胜负已定后再杀一人，`GameOver` 只发一次
- [x] 2.4 **出口**：`play-phase.ts` 的循环条件加 `!room.finished`。验证：单测一条——局面已结束时不再发出出牌询问
- [x] 2.5 **无身份时早退**：场上没有任何角色有身份 → 规则直接返回，不标记结束、不发通知。验证：**只有 `tests/identity.test.ts` 里那条专门用例抓得住**——`tests/dying.test.ts` 与 `tests/smoke.test.ts` 的既有场景虽然也是无身份，但它们的断言（手牌张数、通知次数、`start()` 正常返回）在去掉早退之后**不会红**（审查实测过）

## 3. 击杀奖惩

- [x] 3.1 一条房间级规则订阅 `Event.BuryVictim`：杀反贼 → 击杀者摸 3 张；主公杀忠臣 → 主公弃置所有手牌与装备（走 `room.discardCards(主公, 主公.discardableCards())`）。验证：单测两条
- [x] 3.2 两条守卫：**无来源的死亡**（闪电）与**击杀者已阵亡**都不奖惩。验证：单测两条
- [x] 3.3 其余情形无奖惩（杀内奸、杀主公）。验证：单测两条

## 4. 回归面与收口

- [x] 4.1 `tests/helpers.ts` 的 `makeRoom` 加一个可选的初始化钩子（现在硬编码体力 4、没有身份参数）。验证：既有 11 个用它的测试文件全绿
- [x] 4.2 **钉住「常驻规则不打扰无身份对局」**：`tests/smoke.test.ts` 的「全死光时 `start()` 正常返回」与 `tests/dying.test.ts` 的死亡用例在新规则注册之后仍绿。验证：两条用例原样绿（它们**不是**早退的守卫，守卫是上一条；这里只确认没被新增的常驻规则打扰）
- [x] 4.3 确认 `assignRoles` 消费随机源之后，**自对弈测试不受影响**（它们不调 `assignRoles`）。验证：`tests/smoke.test.ts` 的两条「同种子逐条一致」仍绿
- [x] 4.4 `src/engine/index.ts` 导出 `identity.ts` 的公开面。验证：从 `../src/engine` 能取到
- [x] 4.5 全量闸门：`pnpm lint && pnpm test && pnpm build` 全绿
- [x] 4.6 确认 `src/engine/**` 与 `src/ai/**` 仍零浏览器 API、无 `Math.random`
- [ ] 4.7 手工验收：`pnpm dev`，页面不报错、能跑完（引擎侧无界面变化——身份要到 phase19/20 才看得见）

## Workflow follow-up

- 按 `/gg-apply` 跑独立 agent 对抗式审查，默认 3 轮修复循环。
- 全部通过后 `/opsx:archive` 归档，产出 `rules/identity-mode` 主 spec。
