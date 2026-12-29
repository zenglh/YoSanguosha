# Design

## Context

见 `proposal.md` 与 `docs/decisions/20261229-牌桌节拍与过程反馈.md`。引擎 `await presenter.onNotify`，因此 Web Presenter 的停留时长就是全局节拍；引擎自身零改动。

## D1 节拍表（`src/web/pace.ts`）

- `Pace = 'fast' | 'slow'`，`DEFAULT_PACE = 'slow'`。
- `HOLD_MS[pace][type]`，只收录需要停留的可见通知；`PhaseChanged`、询问、`GameStart`、`AiThinking` 等不收录，`holdMs` 返回 0。
- 慢档：TurnStart 450、CardsDrawn 400、CardUsed 1200、CardResponded 1000、CardsDiscarded 600、CardsObtained 500、EquipChanged 550、DelayedTrickPlaced 500、SkillUsed 650、HpRecovered 500、DyingEntered 600、Nullified 650、Died 800、JudgeFinished 1300、DamageTaken/HpLost 700、TurnEnd 450。
- 快档：TurnStart 250、CardsDrawn 200、CardUsed/CardResponded 700、CardsDiscarded 300、CardsObtained 250、EquipChanged 300、DelayedTrickPlaced 250、SkillUsed 350、HpRecovered 450（与 0.45s 飘字动画对齐）、DamageTaken/HpLost 450、TurnEnd 300、DyingEntered 350、Nullified 350、Died 450、JudgeFinished 900。
- `resolvePace(urlValue, storedValue)`：URL 合法值优先，其次存储值，否则默认慢档。`localStorage` 读写只在 `main.ts` 做并 try/catch（禁存环境本次点击仍生效）。

## D2 Presenter 统一停留与清理

`onNotify` 末尾：`const hold = holdMs(pace, type); if (hold > 0) { await sleep(hold); …清理；render(); }`。
- `CardUsed`/`CardResponded` 停留后清 `arrows`/`aimed`；`DamageTaken`/`HpLost`/`HpRecovered`/`JudgeFinished` 停留后清 `effect`。
- 渲染仍同步在停留前发生，所以停留的是「已画出新状态」的时长。
- 询问通知继续早退不进入节拍；人类倒计时从询问呈现时起算，不被新增停留侵犯。

## D3 字幕与短暂效果

- 新增 `ANNOUNCE` 集合（CardsDrawn、CardsDiscarded、CardsObtained、EquipChanged、DelayedTrickPlaced、DelayedTrickCleared、SkillUsed、HpRecovered、Nullified、DyingEntered、DyingResolved）：取本次已脱敏日志的最后一条作为中央字幕；无日志条目不覆盖旧字幕。
- `EffectView.kind` 增 `'heal'`，`HpRecovered` 生成绿色 `+N` 飘字；`table.syncEffect` 同时给受击锚点（对手 `.art` / 人类 `.gcard`）加 `hit` 类，下一次 sync 清除。
- `TurnStart` 普通回合字幕由空改为「X 的回合」。

## D4 入场与描线

- `Table.knownSeqs` 记录上一帧已出现过的出牌序号；`syncCenter` 重建时只给新序号节点加 `enter` 与 `from-self`/`from-other`（按 `entry.from.seat === humanSeat`）。CSS `cardInSelf`/`cardInOther` 约 0.3s。
- `drawArrows` 给每条 `path` 加 `pathLength="1"`，CSS 用 `stroke-dasharray:1; stroke-dashoffset:1 → 0` 的 `arrowDraw` 约 0.28s 描线。
- 判定框 `.judgebox` 自身 CSS `judgeIn` 入场；受击宿主只跑 `hitShake` transform 0.32s，闪红走宿主 `::before` 叠层 `hitFlash` opacity 0.45s（不覆写宿主 filter/box-shadow，避免盖掉翻面灰度、横置描边与目标高亮）；`.float.heal` 绿色。`.subtitle` 两行截断，完整明细留日志。
- 快档下所有动效时长仍 ≤ 对应停留时长，动画不会被下一动作截断（`HpRecovered` 快档取 450ms 对齐 0.45s 飘字）；快档回血与受击均已有真实浏览器证据。

## D5 设置入口

- `TableCallbacks.onPace()`，`Table.mount` 在 `.loghead` 的「日志」与复制/导出按钮之间加 `#btnPace`（复用 `.logbtn` 样式），`table.setPace(pace)` 写按钮文案、`title`、`data-pace` 与 `stage.dataset.pace`。
- `main.ts` 持有当前 `pace`，点击时 slow↔fast、写 `localStorage`、调用 `table.setPace`；下一次 `onNotify` 即用新档位。URL `?pace=` 便于自动化与无头验证。

## Risks

- 节拍只是拉长可见时间，整局变慢；快档保留接近原速。默认慢档，一键可切回快档。
- 新增停留只影响 Web；`HumanAgent` 30s 超时从询问呈现起算，不受事件停留影响。若在人类回合内停留期间点击不会触发询问（`current` 为空或未变化）。
