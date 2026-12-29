# Proposal

## Why

引擎已经能打完一整副牌、能有人被打死——**但「局」不存在**。`Player.role` 声明了从来没人写，`GameOverJudge` 事件从 phase10 就在发、**零订阅**，`Room.finished` 的注释自己写着「M1c 起由胜负判定置位」而生产侧一次都没写过。死人只是「不再行动」，不会结束游戏，也没有任何奖惩。

这一条把「谁赢」立起来：身份分配、主公的体力加成、胜负判定、击杀奖惩。它是 M1c 的地基——没有身份，「谁是主公」无从谈起，主公技（phase17）与选将的主公先选（phase16）都落不了地。

## What Changes

- **新增 `src/engine/identity.ts`**：身份局规则的全部纯逻辑与两条房间级规则。
  - **分配表**（照官方身份局）：5 人 `1主1忠2反1内`、6 人 `1主1忠3反1内`、7 人 `1主2忠3反1内`、8 人 `1主2忠4反1内`。
  - `assignRoles(room, players, lordSeat?)`：主公固定座次（默认第一人），其余身份用房间随机源洗牌后分配。**只写身份，不动体力**。
  - `applyLordBonus(player)`：身份是主公时体力上限 +1、体力同时 +1。**由 phase16 在选将定了体力上限之后调用**（那时才知道上限是多少）。
- **胜负判定**（房间级规则，订阅 `GameOverJudge`）：按固定顺序判——**主公阵亡且内奸是唯一存活者 → 内奸胜**；**主公阵亡 → 反贼胜**；**反贼与内奸全灭 → 主公与忠臣胜**。判完置 `Room.finished` 并发 `GameOver` 事件（负载改成「谁赢了」）。
- **击杀奖惩**（房间级规则，订阅 `BuryVictim`）：杀**反贼** → 击杀者摸 3 张；**主公**杀**忠臣** → 主公弃置所有手牌与装备；其余无奖惩。两条守卫：无来源的死亡没有击杀者、击杀者已阵亡也不奖惩。
- **游戏结束之后要刹车**：判定链自带一条「已经结束了就不再判」；出牌阶段的循环也要看 `finished`（它现在只看「人还活着」）。

> **本 change 不做任何界面**：胜负判完不发表现层通知（`Notify.GameOver` 早就存在却无人发，同样留到 phase20）。

## Capabilities

### New Capabilities

- `rules/identity-mode`: 身份怎么分配、主公的体力怎么算、什么局面算谁赢、击杀奖惩怎么结算。

### Modified Capabilities

（无。）

## Impact

**新增文件**
- `src/engine/identity.ts` —— 分配表 / `assignRoles` / `applyLordBonus` / 两条房间级规则
- `tests/identity.test.ts`

**改动既有文件**
- `src/engine/event.ts` —— `GameOver` 的负载从「无」改成「谁赢了」
- `src/engine/room.ts` —— 构造时把身份局规则推进基线规则（照 phase14 给装备技能定下的形状）
- `src/engine/play-phase.ts` —— 循环条件加 `!room.finished`
- `src/engine/index.ts` —— 导出
- `tests/helpers.ts` —— `makeRoom` 加一个可选的初始化钩子（造有身份/有武将的玩家；现在硬编码体力 4、没有身份参数）

**既有测试的回归点**：`tests/dying.test.ts` 与 `tests/smoke.test.ts` 里的玩家**没有身份**——常驻的胜负与奖惩规则必须早退，否则「玩家死光」会被判成「游戏结束」，`Room.start` 的收敛路径就变了。这两条要钉成专门的回归用例。
