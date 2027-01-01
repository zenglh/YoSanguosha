# Proposal

## Why

phase51 交付后 owner 在真实对局（原图 2880×1462，等价 CSS 1600×812、DPR 1.8）遇到触发：主公夏侯惇受【杀】伤害 5→4 后需要决定是否发动【刚烈】。中央【杀】牌下方只有一行很小很淡的裸字「是否发动技能：【刚烈】？ 不限时」，紧邻下方两张【桃】与牌桌纹理；实测是 14px/21px、字重 400、rgb(53,87,102)、背景完全透明的 `.banner`，235.8×23，x530.1..765.9、y531.5..554.5。

owner 原话：「技能发动提示过于小，有什么办法吗？放大字体是一个，还有位置呢？放哪里好点，中间有卡牌占着，茫然了」。担心原地放大与下方牌面混色后，批准试做**右下决策签**（确认/取消正上方同一视觉组、近乎不透明暖纸、引导句 15–16px、技能名 28–30px 衬线重字、时限独立 13–14px 小纸签、窄屏/稠密技能名 ≥24px、不截断）。

初版 phase52 只接两种短句，独立审查结论「需修」P52-01：真实 `prompt-view.ts:407-472` 的长说明式 `invoke-skill`（黄天有受益者/神速①②/急救/乱武/观星/铁骑/颂威/涅槃/据守/放逐/悲歌/放权/巧变）仍落旧中央透明 14px 小字，与刚修掉的混色/小字同型；owner 未把口径缩为仅短句。本返修按 `PromptBody.kind==='invoke-skill'` 全覆盖，不靠穷举长句/技能 key：全部技能发动询问由决策签接管，中央旧 banner 不再显示任何 invoke-skill。短句保持已认可紧凑签外观/位置/行为；长说明用同体系实底暖纸响应式长变体逐字呈现权威全文。

## What Changes

1. **按 kind 全接管（P52-01）**：`buildSkillDecisionDock(request, display, requestId)` 对任何 `invoke-skill` 均产出模型（`variant:'short'|'long'`）；非 invoke-skill 返回 `undefined`。`short` 仍仅由两种短句结构（`是否发动技能：【X】？` / `是否继续发动【X】？`）选取，引导句/含括号技能名从权威文本原样拆出；其余全部 `long`：`lead='是否发动技能'`、`skillName='【'+skillLabel(skill)+'】'`（未知 skill key 稳健回退 key 或原文括号/「技能」，绝不 undefined）、`text` = 权威 `view.banner.text` 全文（含玩家名、动态数量/阶段、全部规则/成本/括号提示，逐字保留、不改写/不截断/不省略）。`view-model` 对所有 invoke-skill 令 `banner` 缺省，决策签只出现一次。
2. **短签不变**：短句 `#skillDecisionDock[data-variant="short"]` 保持原右下紧凑签（owner 1600×812：x1071.8..1286、y568.7..628.4、214.2×59.8；引导 15px、技能【刚烈】30px/31.5px 900 `#8d3122`、时限独立 13px；narrow 单行横签 268.3/290.3×28 位于 x181.7/159.7..450、y352..380）。新增 `.dd-body` 仅长变体显示，短签外观/位置/行为不变。
3. **长说明变体**：同款全不透明暖纸底 `#fefbf3→#faf5e8→#f6eedc`、细墨蓝边、内描线、淡暖洗克制投影；小引导句墨蓝 + 大号 Noto Serif SC 900 深朱砂技能名（fluid 大桌面 30px、较矮 fluid 28px、dense/narrow 24px）+ 独立 13px 时限小签（不限时中性墨青 / 限时深朱砂文字）+ 正文墨蓝 `#1b3645`（fluid 16px/1.65=26.4px；dense 15px/1.6=24px；narrow 15px/1.55=23.25px；字重 500；对比最低 10.952:1）。正文 `.dd-body` `white-space:normal; overflow-wrap:anywhere; overflow:visible`，无 `text-overflow:ellipsis`、无 `max-height`/`overflow:hidden` 内滚、无缩字。
4. **响应式位置**：fluid/dense 右下横排空间经核算容不下最长真实句（观星 80 字）完整正文；长变体改用**同纸签体系的居中不透明纸面板**，位于两牌堆之间、顶排座位之下、手牌滚动盒上缘之上：`left/right = --p50-pile-x + --p50-pile-w + 12px`（dense +8px），底沿用 `--p52-dock-bottom` 距 `.hand` 上缘 4px。布局变量单源，随 `ResizeObserver` 更新。长变体激活时中央非交互 `playzone/stage-title/subtitle/judgebox` 暂时 `display:none` 让出净空（不重建 DOM，属性移除即恢复）；牌堆、环座、手牌、技能钮、信息条、确认/取消、日志原位可见可点。narrow 800×600 四角/右下均无足够净空，使用同体系居中纸面板 `left:124px; right:124px; bottom: calc(--p52-dock-bottom + 1px)` = x124..456、底 y379，顶行横排引导句+技能名+时限，正文整段换行；激活时同时暂时让出 `.center .piles` 两堆装饰牌背（`display:none`），环座、信息条、手牌、技能钮、确认/取消、日志仍原位可见可点。所有档 `pointer-events:none`、无监听、不抢焦点、不拦按钮；关闭/切换清空并恢复让位元素。
5. **行为不变**：不改 `InteractionController`、答案编码、计时器、键盘/右键/Esc/Q、规则/引擎/AI/数据/协议/服务端/依赖。确认仍只发一帧 `answer {kind:'invoke', value:true}`、取消一帧 `false`、到 0 只显示不代答、超时由权威 `promptClosed(timeout)` 隐藏。
6. **测试/证据/文档**：`tests/web-client-phase52.test.ts` 11→16 例（新增 P52-01 真实 `buildPromptView` 输出 inventory/长变体模型/逐字保留/未知回退/长句路由/长变体限时/长变体确认取消超时，样式合同加长变体无截断内滚与正文对比度）；`tests/web-protocol-fixtures.test.ts` 同步 `variant:'short'`；真实 Edge 自然 seed38 pick2 诸葛亮【观星】80 字 owner before(HEAD baseline bundle)/after、7 视口长变体、确认入 gx 面板/取消/ timer=30 超时刷新证据追加 `tmp/phase52-decision-dock/`；更新本 change、决策档、CLAUDE、报告。初版真实刚烈短签/洛神短签证据保留并复测短签未回归。

## Impact

- 改动：`src/web/client/decision-dock.ts`、`src/web/client/view-model.ts`、`src/web/ui/table.ts`、`src/web/style.css`、`tests/web-client-phase52.test.ts`、`tests/web-protocol-fixtures.test.ts`、`openspec/changes/phase52-skill-decision-dock/**`、`docs/decisions/20261231-Web水墨UI设计基线.md`、`CLAUDE.md`、`tmp/phase52-decision-dock/**`；`src/web/client/table-layout.ts`、`src/web/app.ts` 初版接线不变（P52-01 未改）。
- 不改：`src/engine/**`、`src/ai/**`、`src/data/**`、`src/protocol/**`、`src/server/**`、`src/shared/**`、`protocol/fixtures/**`、依赖/锁、构建边界、`src/web/art/**`、`public/assets/**`、`scripts/sync-assets.mjs`；不运行 sync-assets，不删旧 tmp，不 commit/push/reset/归档，不杀 owner dev5173；`.claude/skills/gg-apply/SKILL.md` 外部脏改未触碰。
- 状态：P52-01 返修实现自检完成，待独立只读复核（定向+全量）与 owner 真机观感/人工验收。active 未归档，主 spec 未同步（仍 35 capability）；不宣称已签收。
