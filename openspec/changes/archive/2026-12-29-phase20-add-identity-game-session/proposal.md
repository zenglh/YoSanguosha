# Proposal

## Why

M1 的零件基本都在，但**没有任何东西把它们串起来**：`assignRoles`、`selectGenerals`、`Room.start()`
全部存在且已单测，而**生产代码里零调用**——引擎能自对弈，人却开不了局。

`phase20` 是 M1 序号上的最后一个，做的是「把零件按正确顺序装起来」。

但它**不是「只缺装配」**——规划期的对抗审查（跑真局）查明两件必须一并处理的事：

1. **有一个既存 bug 会崩**：【过河拆桥】/【顺手牵羊】在目标区域全空时仍发起「选一张牌」的询问。
   约 0.2–1% 的局会中，而本 change 的 200 局验收**必会撞上**。
2. **人类身份这条链路整个是缺的**：`assignRoles` 把身份写在 `Player` 上，之后没有任何通知携带它。
   不补，人类不知道自己是哪一方，「打完一局」实际不可玩。

## What Changes

- **起始手牌**：每人 4 张，放在 `start()` 之前。**现在全仓没有任何代码发起始手牌。**
- **开局编排器** `src/engine/session.ts`：按序串起建局 → 加玩家 → 牌堆 → 分身份 → 选将 → 发牌 → 开局。
- **三条通知**：`Notify.GameStart`（**必须在发牌之前**）、`Notify.GameOver`，以及 presenter 的两个 case。
- **身份的信息集**：过程中人类**只看到自己的身份**，别人的身份**不得渲染**，只在终局揭晓。
  这是身份局的规则，不是界面偏好。
- **选将界面**：`choices` 是武将的拼音裸 key，界面用 `generalOf()` 翻成牌面（名字 / 势力 / 体力 / 头像）。
- **终局界面**：显示胜方与全场身份揭晓。
- **`main.ts` 切成会话入口**：现在它跑的是无身份、无武将的演示局。
- **修那个既存 bug**：两张牌在目标区域全空时不再发出「选一张牌」的询问（**根因修复，不是给 AI 打补丁**）。
- **200 局自对弈**：5 人与 8 人各 200 局，进 `pnpm test`。

## Capabilities

### New Capabilities

- `app/session`: 一局身份局怎么开起来、怎么走完、以及**身份的信息集**（谁知道谁的身份）。

### Modified Capabilities

（无。本 change 不改任何既有主 spec 的需求。）

## Impact

**新增文件**
- `src/engine/session.ts` —— 开局编排器
- `tests/session.test.ts` —— 200 局自对弈

**改动既有文件**
- `src/engine/cards/tricks.ts` —— 【过河拆桥】/【顺手牵羊】的目标空区域守卫
- `src/engine/identity.ts` —— 发 `Notify.GameOver`
- `src/engine/presenter.ts` —— `Notify` 的注释（`GameStart`/`GameOver` 从死值变成有 emit）
- `src/engine/index.ts` —— 导出编排器
- `src/web/main.ts` —— 从演示切成会话入口
- `src/web/main.ts` —— 两个新通知的渲染（`presenter.ts` 的 `LogPresenter` 在本 change 里删掉了：它已无引用）

**验收**：人工打 5 人局（1 人类 + 4 AI）——正常结束 · 胜负与身份揭晓正确 · 过程中只看到自己的身份 · 选将可用。
自动化：5 人与 8 人各 200 局（预算约 9s）。

**Non-Goals（明确不做）**
- **`phase21`**（标准 108 张里那 5 件装备的效果）。它是依赖图的叶子、不挡本 change，
  但它是 M1 的内容——「M1 编码完成」= 本 change **+ `21`**。
- 身份推理与多档 AI（M2 的 `add-ai-role-inference`）、军争篇（M1.5）、音效动画回放（M3）。
- 移动端、联机。
