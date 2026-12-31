# ui/table-feedback Specification

## Purpose

定义牌桌把一次动作**说清楚**的契约：谁出了什么牌、打给谁、现在在等谁、伤害与判定落在谁身上。
它约束的是「界面必须发布/消费哪些通知」以及「人在不点开日志的情况下能读到什么」。

## Requirements

### Requirement: 伤害的通知

引擎 SHALL 在一次伤害**实际造成**（体力被扣除）之后发布一次通知，负载 SHALL 包含
**受伤者**、**点数**、**造成伤害的角色**（无来源时可省略）与**造成伤害的牌**（无牌时可省略）。

被防止的伤害 SHALL NOT 发布这条通知——它没有扣体力，界面不该显示伤害数字。

#### Scenario: 有来源的伤害

- **WHEN** 角色 A 用【杀】对角色 B 造成 1 点伤害
- **THEN** 界面收到一次通知，含受伤者 B、点数 1、来源 A、牌【杀】

#### Scenario: 无来源的伤害

- **WHEN** 【闪电】劈中角色 B（没有来源角色）
- **THEN** 界面收到通知，受伤者为 B、没有来源

#### Scenario: 被防止的伤害不发

- **WHEN** 一次伤害被技能防止（体力未扣）
- **THEN** 界面不收到伤害通知

### Requirement: 判定的通知

引擎 SHALL 在一次判定**结束**后发布一次通知，负载 SHALL 包含**判定者**、**最终判定牌**
（改判后的那张）、**判定成败**与**判定原因**。

#### Scenario: 判定成功

- **WHEN** 八卦阵的判定翻出红色牌
- **THEN** 界面收到通知，含判定牌与「成功」

#### Scenario: 判定失败

- **WHEN** 乐不思蜀的判定翻出非红桃牌
- **THEN** 界面收到通知，含判定牌与「失败」

#### Scenario: 改判之后以最终牌为准

- **WHEN** 判定牌被技能改判
- **THEN** 通知里的判定牌 SHALL 是改判后的那张，成败按它现算

### Requirement: 响应的来源

引擎 SHALL 在发布「某人打出了一张牌」的通知时，能带上这次响应**针对哪张牌的使用者**
（该询问填了来源时）。

#### Scenario: 【闪】响应【杀】

- **WHEN** 角色 B 对角色 A 使用的【杀】打出【闪】
- **THEN** 「B 打出【闪】」的通知里带上来源 A

#### Scenario: 南蛮入侵的响应也带来源

- **WHEN** 角色 B 被【南蛮入侵】要求打出【杀】，并打出【杀】
- **THEN** 这次询问与响应的来源 SHALL 是使用【南蛮入侵】的角色

### Requirement: 出牌展示区与方向

界面的牌桌中央 SHALL 有一块出牌展示区，**任何一方**（人类或 AI）使用或打出牌时，
SHALL 在该区显示那张牌，并 SHALL 标明**谁对谁**。

当一张牌有目标时，界面 SHALL 在出牌者与每个目标之间给出**方向指示**（从出牌者指向目标）。

#### Scenario: AI 使用【杀】

- **WHEN** 电脑 2 对电脑 5 使用【杀】
- **THEN** 中央出现这张【杀】与「电脑2 对 电脑5」的说明，并出现一条从电脑 2 指向电脑 5 的方向指示

#### Scenario: 群体锦囊

- **WHEN** 有人使用【南蛮入侵】（目标由牌型在「使用时」填成所有其他角色）
- **THEN** 中央出现这张牌，并朝**每个**目标画方向指示

#### Scenario: 没有目标的牌

- **WHEN** 一张牌最终没有任何目标
- **THEN** 中央出现这张牌，但不画方向指示

#### Scenario: 响应也进展示区

- **WHEN** 角色打出【闪】响应一张【杀】
- **THEN** 展示区显示这张【闪】并标明它是响应

### Requirement: 等待与响应状态

界面 SHALL 在引擎等待某个角色答复时，显示**在等谁**与**等什么**：
轮到人类时 SHALL 提示它要做的动作并给出倒计时；轮到其他角色时 SHALL 显示等待中的角色名。

#### Scenario: 等待人类出闪

- **WHEN** 引擎问人类是否打出一张【闪】
- **THEN** 底部提示说明「请打出一张【闪】」，并显示倒计时

#### Scenario: 等待电脑响应

- **WHEN** 引擎问电脑是否打出一张【闪】
- **THEN** 底部提示说明正在等待该电脑响应

#### Scenario: 轮到人类出牌

- **WHEN** 出牌阶段轮到人类
- **THEN** 底部提示说明轮到它出牌

### Requirement: 动作字幕

界面 SHALL 在牌桌中央显示**最近一次**动作的一句话摘要（谁做了什么），
随每次出牌、响应、阵亡更新，SHALL NOT 被普通日志淹没。

#### Scenario: 一次出牌后

- **WHEN** 某个角色对目标使用了一张牌
- **THEN** 中央字幕显示这次动作的一句话摘要

### Requirement: 回合与座位标识

界面 SHALL 标出**当前回合的角色**，并 SHALL 给每个对手座位标上**中文序号**
（从人类下家起顺时针一、二、三……），序号与座次顺序一致。

#### Scenario: 回合切换

- **WHEN** 回合从电脑 1 转到电脑 2
- **THEN** 高亮随当前回合角色切换

#### Scenario: 序号

- **WHEN** 一局开始、人类坐定
- **THEN** 人类下家显示「一」，再下一家「二」，依此类推

### Requirement: 素材缺失时的回退

出牌展示区 SHALL 优先使用大牌图；大牌图不存在时 SHALL 回退到普通卡面，
SHALL NOT 显示空白或破图。

#### Scenario: 没有大图的武器

- **WHEN** 展示区要显示一件没有大牌图的装备
- **THEN** 显示普通卡面，不出现破图占位

### Requirement: 批5主动技能按钮与主动选牌界面

人类出牌阶段的出牌询问期间 SHALL 在手牌标题行右侧渲染此刻可发动的主动技能按钮（中文技能名、`data-skill`）；点击即提交发动，随后引擎的选牌（`select-cards`）/选目标/选成本询问沿用既有横幅、座位点选与选择面板，确定可点条件按 min..max 张数，取消返回 null 不扣成本；超时托管为取消。等待他人/AI 时显示等待态横幅。

#### Scenario: 人类真实按钮与取消
- **WHEN** 轮到人类出牌且拥有可发动主动技能，或主动技能流程中选牌/选目标/选成本
- **THEN** 技能按钮可见可点并与手牌/确定/取消并列不破坏布局；点选后按流程询问；取消或超时不产生成本与历史；限次技能用后按钮消失、下个出牌阶段恢复；不限次技能可反复发动直至放弃结束出牌

### Requirement: 批4最终UX：虚拟来源可见角标、选中高亮真实子牌与手牌头区分

转化候选 SHALL 在真实手牌节点上显示可见来源角标：`names.virtualSourceBadge` 生成简写（如「国色·♦J闪」「乱击·♠8杀+♠9闪」「武圣·♥K桃」「由 ♥K桃 转化」），`.hand .c .src-badge` 为实际可见 DOM 子节点，不只依赖 title 或数据属性；选中虚拟候选时 `selection.selectedVirtualSubcardIds` SHALL 使其真实手牌子牌同步高亮（只改展示、不改提交逻辑）；手牌头 `handHeaderText` SHALL 把额外虚拟候选计为「另有转化候选 M」（仅 id<0）、额外装备区真实牌计为「另有装备区牌 K」（id>=0），两类可并列，真实手牌数 N 只计实际手牌，不把候选或装备区牌虚增为手牌。

#### Scenario: 可见来源角标、高亮子牌与手牌头
- **WHEN** 出牌阶段手牌区出现国色/乱击/武圣转化候选，或额外节点含装备区真实牌，或玩家选中某个虚拟候选
- **THEN** 每个虚拟候选节点带可见 `.src-badge`（`display:block`、非零宽高）显示技能与实体子牌简写，同形虚拟乐可区分；选中虚拟牌后其真实手牌子牌 `selected=true` 且不被 blocked，取消后恢复，多子牌各高亮对应实体；手牌头示例「手牌 6（另有转化候选 3）」「手牌 N（另有装备区牌 K）」，两类并存分别计数，N 只数真实手牌；纯函数断言与真实浏览器种子37/武圣seed24一致。

### Requirement: 批6中文横幅、选牌选人提示与强制选牌托管

批次6 11个新技能 SHALL 全部经中文技能名、横幅、选项与日志呈现，不回落英文 key/undefined/NaN；拼点/流离/天香/好施/离间/固政的选牌横幅与驱虎/天义/流离/天香/好施/缔盟/离间/乱武的选人横幅 SHALL 为中文并说明来源/目的；`forced=true` 的选牌 SHALL NOT 提示可取消，取消按钮 SHALL 禁用（`cancelEnabledFor`，title「当前询问不可取消（强制选择）」），提示说明超时将由系统按最优顺序自动选择；超时/界面提交兜底 SHALL 经 `forcedFallback`/`fallbackCardValue` 按留牌价值最优顺序自动选够（好施先给低值基本牌，拼点目标最大点数同点低价值先），不再取前N，具体牌值/相对档位见场景，以 `fallbackCardValue` 当前实现为准；普通可选选牌超时仍返回 null/可取消不扣成本；乱武限定确认、固政从弃牌堆选牌、暗牌第三方脱敏日志中文可读。

#### Scenario: 批6中文提示与强制托管
- **WHEN** 人类或 AI 触发批次6任一技能，或 forced 选牌超时/取消、普通选牌超时，或第三方查看好施/拼点日志
- **THEN** 11 个 key 映射中文名，所有技能询问/选牌/选人/选项/日志无英文 key；forced 选牌不提示可取消且取消按钮禁用，超时/提交由 `forcedFallback` 按留牌价值最优顺序自动选够张数（好施先给低值基本牌顺序按 `fallbackCardValue` 当前实现由低到高：其它基本10、杀20、闪30；低值可弃锦囊过河拆桥45、借刀46、决斗48、闪电/南蛮/万箭50、乐不思蜀/兵粮寸断55、普通锦囊60、顺手牵羊72；装备坐骑默认80、武器82（青釭剑/麒麟弓/诸葛连弩等）、防具84；高值五谷丰登84、桃园结义86、无中生有90、无懈可击95、桃100；拼点目标选点数最大、同点低价值先（装备不再统一60，无中/无懈为90/95，顺序以当前实现为准）），不再机械取前N；普通可选选牌超时返回 null；乱武限定确认说明每局仅一次；固政从弃牌堆选牌、明牌公开；好施给牌第三方只见张数与累计、不泄牌名。

### Requirement: 批7翻面、额外回合与主动行动界面

批次7 UI SHALL：`Notify.TurnedOver`/`faceDown` 在看板 infobar 显示背面状态「武将牌：背面（下次回合翻回正面并跳过该回合）」，翻回/跳过整回合有中文日志与字幕；`TurnStart/TurnEnd` 的 `extra:true` 显示「— X 的额外回合（第 N 回合） —」与「— X 的额外回合结束 —」；黄天等 `grantedActive` 主动入口在合法其他群势力角色出牌阶段显示中文技能按钮（`.skillbtn[data-skill=huangtian]`）；激将主动/颂威/若愚/涅槃/放逐/据守/悲歌/断肠/放权/巧变等新询问、选项、日志均中文、不泄英文 key/undefined/NaN，限定/觉醒/失去技能/翻面均有清晰中文行；forced 选牌取消禁用与最优托管见批6 UI条。

#### Scenario: 批7翻面/额外回合/主动按钮可见
- **WHEN** 曹仁据守等翻面、放权产生额外回合、黄天主动交牌、或触发批7其他技能询问
- **THEN** 真实浏览器 seed5 据守确认后日志摸三翻面、看板 infobar「武将牌：背面…」、下回合「翻回正面，跳过整个回合」；seed12 放权显示跳过出牌/弃牌/选目标与「— 电脑1 的额外回合（第 2 回合） —」「— 额外回合结束 —」；seed199 贾诩（群）出牌阶段出现中文【黄天】按钮，选实体【闪】♦10 交给张角后按钮消失、手牌减一；seed9 巧变跳判定/摸牌按钮选牌选人中文且随机抽牌日志正确；其余批7技能横幅/日志由 `m2-batch7-ui` 等受控测试覆盖，无英文 key。

### Requirement: 批8观星排序面板、横置/不屈角标与虚拟牌展示

批次8 UI SHALL：牌桌显示横置状态角标（`chained`「横置」）、不屈牌看板（`buquCards` 公开牌，`Died` 遗牌标不屈牌）；座位 SOS 框仅 `alive && dying && hp<=0` 才显示（`seatFrameFor` 纯函数），周泰不屈0/负血存活且 dying=false 不显示 SOS，DyingEntered 当下 dying=true 显示；及虚拟牌使用子牌卡图/虚拟延时小图标/中文名；观星 `Notify.GuanxingAsked` 仅送本人，Web 以 `#gxPanel` 中文排序面板提供上移/下移/置顶/置底/确定/取消原样置顶，HumanAgent/AI 同一协议，公开日志只报观看/置顶/置底张数不泄牌面；断粮/连环/火计虚拟候选带中文牌名/技能来源/重铸角标；不屈亮牌、火攻展示与弃同花色、连环横置/传导、断粮判定/无懈等日志中文，无英文 key/undefined/NaN。

#### Scenario: 批8排序面板、横置/不屈角标与虚拟牌展示
- **WHEN** 诸葛亮观星、周泰不屈、庞统连环使用/重铸、卧龙火计、徐晃断粮在人类或 AI 对局触发
- **THEN** 真实 Chromium 自然种子：seed3 诸葛亮 `#gxPanel` 排序上移/下移/置顶/置底/确定后摸到置顶牌、置底不在摸牌中且他人不可见牌面；seed14 卧龙火计选虚拟候选→目标展示♣Q→中文同花色提示→弃♣2→火焰伤害4→3；seed1 庞统连环使用/重铸候选→铁索横置对手→座位「横置」角标；seed12 徐晃虚拟兵粮置入判定区→自然判♦Q非梅花→跳过电脑摸牌；seed16 周泰0血→亮♦2→点「不屈成功」→体力0存活且看板显示不屈牌；五组DOM=剪贴板=导出一致、console/page/http空；其余边界由受控测试覆盖，中文无英文key。

### Requirement: 终局重新开始与全新一局重建

对局结束（`Notify.GameOver` 到达、终局揭晓层显示）时，牌桌舞台的终局揭晓层 SHALL 显示唯一、真实可点的 `<button id="btnRestart">`（中文文案「重新开始」，`type="button"`，可访问名称说明将开始一局全新的游戏）。选将、进行中、等待响应等本局未结束的任何时刻该按钮 MUST NOT 可见；按钮 MUST NOT 被终局遮罩、日志栏或其它层挡住，MUST 在牌桌舞台区域内、键盘 Enter/Space 可触发且有可见 `:focus-visible` 焦点样式。点击后 MUST 在同一页面内真正重建一局（不得用整页刷新冒充）：新建 `Room`/`Player`/`HumanAgent`/`AiAgent`、重新随机/后继新种子、回到选将界面并走现行 `startSession` 选将→先后手→起手→首回合流程；旧局的手牌、装备、判定区、额外回合队列、技能状态、AI/人类待答 Promise 与计时器、日志与导出内容、终局结算、选将/悬停浮层、选择状态、观星/丈八状态、滚动位置 MUST 全部清空且不得写入新局。终局时日志栏的复制/导出 MUST 仍可用。连续快速多次点击同一按钮或连续重开多局 MUST 稳定且只生效一次重开；旧局迟到的通知、停留定时器、剪贴板回调、超时托管与 `startSession` 收尾 MUST 被对局代号闸门/`HumanAgent.dispose()` 丢弃；窗口/舞台委托监听与 `#uiTooltip`、选择层、观星层不得随重开叠加或泄漏。终局真实指针双击/多击 MUST NOT 让新局替玩家自动选将：重开后 MUST 以单调时钟 `performance.now()` 启用 600ms 滑动静默期，忽略落在新局选将候选上的真实指针点击（`click.detail > 0`），且每吞一次这样的指针候选点击 MUST 把静默期续至 `now + 600ms`（任意间隔小于窗口的连击不得击穿；MUST NOT 用 `Date.now()` 等墙钟计时）；键盘 Tab/Enter/Space/辅助技术的原生 click（`detail === 0`）MUST 立即放行并清除闩，新局 `mount` 归零；最后一次被吞起的静默满 600ms 后，普通指针单击或双击候选 MUST 恢复正常（双击候选只正常选一局一次）。显式 `?seed=N` 模式每次重开 MUST 用 `history.replaceState` 将地址栏 `seed` 更新为当前实际种子并保留 `players`/`pace`/`debug`/`seat` 等其它查询参数与 hash，使地址栏 seed、新局日志种子与导出文件名三者一致且刷新当前 URL 重现当前局；默认无显式 seed 模式 MUST NOT 强制写入 seed 参数，继续每次 Web Crypto 新随机。

#### Scenario: 终局出现且进行中隐藏

- **WHEN** 一局 1v1 走到任意胜负/平局终局（`outcome` 已到）
- **THEN** `#btnRestart` 可见、可用、文案为「重新开始」，位于牌桌舞台内的终局层之上且不被日志栏遮挡；终局前（选将/进行中）同一按钮不可见

#### Scenario: 点击重新开始后整局干净重建

- **WHEN** 在终局画面真实点击 `#btnRestart`（或用键盘聚焦后按 Enter/Space）
- **THEN** 终局遮罩与 `stage.revealing` 消失，回到「选择你的武将」5 张候选（全池 51 将随机规则不变），日志 DOM 行数 0、滚动归零、手牌/技能 dock/出牌展示/观星面板/选择/箭头/飘字/tooltip 全清，旧武将头像与技能不残留，进行中不显示重开按钮，新局选中后日志首行是新种子且只有一条「开局」

#### Scenario: 显式调试种子的后继语义

- **WHEN** 页面以 `?seed=N`（N 为有限数值，含 0/负数）打开并重开
- **THEN** 首局种子与重开前行为等于 N（同种子可复现不变）；每次重开种子按无符号 32 位后继 `((prev >>> 0) + 1) >>> 0` 递增（42→43→44；0xffffffff→0→1），候选/对局序列确定可复现且不永远同一局

#### Scenario: 默认页面每次重开都换新随机种子

- **WHEN** 页面不带 `?seed`（或 seed 为空/非数值）打开并多次重开
- **THEN** 首局与每次重开都由 Web Crypto 重新取新种子（不沿用上一局 rng），各局种子/候选集合/先手可出现变化；`0` 仍归一到 1 的正整数规则不变；不新增 `Math.random`

#### Scenario: 真实物理双击/多击重开不替玩家选将（单调滑动静默期）

- **WHEN** 1024×640 `?players=2&seed=43&pace=fast` 终局后以真实 `page.mouse.click` 点 `#btnRestart` 中心(347.70,457.36)重开，新局同坐标覆盖「太史慈」候选；逐场景新上下文测试第二击实际间隔约 152/384/481/529ms、三连击（约 231+218ms，第三击距首击 449ms）、四连击间隔约 500ms（实际约 528/1040/1553ms），以及 t1≈325ms 被吞后 t2≈645ms（晚于首击 600ms 原始截止、距 t1 约 321ms）的滑动续期
- **THEN** 所有被吞点击均为 `isTrusted=true, detail>0` 且命中候选「太史慈」（被吞前 `performance.now()` 早于续期后的截止），结果全部仍停在选将：5 候选在、`logs=[]`、`handCount=0`、`reveal=false`、`#btnRestart` 不可见；t2 晚于首窗原始截止仍因 t1 续期被吞并再续至 t2+600ms；停止点击后距最后一击 >600ms（实测约 803.7ms）真实单击首候选「貂蝉」正常选中并只开一局（首行种子 44、手牌 4）；静默期结束后真实双击候选只正常开一局（`gameStartLines=1`）；重启后约 45–54ms、闩仍激活时 Tab 聚焦 + Enter（`detail=0,isTrusted=true`）或 Space（`detail=0,isTrusted=true`）均立即选将开局；同一 `#btnRestart` 同步多击仍只重开一次；闩时钟只用 `performance.now()` 单调时基

#### Scenario: 显式种子重开同步地址栏且刷新可重现

- **WHEN** 以 `?players=2&seed=42&pace=fast` 打开并连续重开（42→43→44）
- **THEN** 每次重开 `location.search` 的 seed 变为当前新局值 43/44 且 `players=2`、`pace=fast`（以及存在的 debug/seat）保留；地址栏 seed === 新局首行日志「种子 N」=== 导出文件名 `sanguosha-log-seed-N.txt`；按当前 URL 重新打开得到与当前选将相同的候选；首局地址栏仍为初始 42；默认无 seed 模式重开不新增 seed 参数

#### Scenario: 连续多次点击与迟到异步不污染新局

- **WHEN** 终局时对同一 `#btnRestart` 同步连续触发多次点击，或重开后等待超过旧局停留/剪贴板闪烁/超时托管时长
- **THEN** 只重开一次（种子只 +1）；新局选将候选稳定不变、日志仍为空、tooltip 不显示、旧复制/导出按钮文案不串入新局；旧局 presenter 的 `await sleep(hold)` 后、旧 `HumanAgent` 超时/提交、旧 `startSession` `.then/.catch` 均因 `SessionGate.isCurrent(gen)` 为假被忽略；连续 3 次重开后 `window:keydown`、`window:resize`、`#stage:pointermove/pointerover/pointerleave` 各只注册 1 次，`#uiTooltip/.chooser/#btnRestart/#gxPanel` 各 1 个

### Requirement: 选将候选悬停与聚焦武将信息

选将界面（`general-selection` 的 `choice`）SHALL 只以五张等大完整原版武将整卡为陈列主体，不设常驻标题大横幅、右侧技能详情、名字栏或说明段；底部唯一「确认选择」，顶部至多极轻身份、主公与倒计时。原生 button 候选点选只改本机草稿并显示朱砂环「已选」，再点取消并禁用确认，确认才提交；悬停或聚焦只查看，不得改选中。此时 SHALL 只显示一张淡纸 `#uiTooltip[role=tooltip]`，含姓名、势力、体力上限与 `generalCandidateTooltip` 的完整一般技能及标注主公技原文，不截断、无英文 key；默认定位于卡上方并翻边夹取，卡内移动稳定，移出/失焦/Esc 隐藏，不挡点击并经 `aria-describedby` 关联当前按钮。旧浮层在确认或新局后清除，选将不显示动态气血。

#### Scenario: 悬停多技能/主公将看到全部技能说明

- **WHEN** 悬停或聚焦池内任意候选（属性化覆盖 51 将，含多技能与设主公技者）
- **THEN** 只有一张 `#uiTooltip[role=tooltip]` 纸签，标题为武将名，副标题含势力与体力上限，sections 逐项等于一般技能加主公技（标题带「主公技」）的 `skills.json` 名称与完整 `desc`；51 将全部通过、78 个一般技能引用加 7 个主公技无缺漏无截断、无英文 key/undefined/NaN；内容与 `generalCandidateTooltip` 一致

#### Scenario: 整卡命中、锚定稳定、切换与隐藏

- **WHEN** 鼠标进入候选图片任一位置、在卡内移动、切到另一张卡、移到遮罩空白处
- **THEN** 整卡任一点显示同一内容；卡内移动浮层矩形不变且卡片布局与选中草稿无位移；浮层默认在卡片正上方居中并与牌顶留间隙，靠上缘时翻到可容纳的一侧，完整夹在舞台内；切卡后内容立即变新将，移出/失焦/Esc 后 `#uiTooltip` 隐藏且 `aria-describedby` 清理

#### Scenario: 不挡点击且选择后消失

- **WHEN** 已选孙权后悬停诸葛亮，真实点击被悬停的同一张卡；再点已选卡取消，之后重新选一张并点「确认选择」
- **THEN** 浮层 `pointer-events:none` 不挡命中；点击候选只把本机草稿切到该将并显示朱砂环轻抬与「已选」，查看态标签消失、浮层隐藏，WS 此时零 answer 帧；点已选卡取消且确认禁用；重新选中确认后恰发一帧正确 `{kind:'choice',value}` 进入游戏，新局无旧浮层、旧选中或动态 HUD

#### Scenario: 键盘可达

- **WHEN** 用 Tab 聚焦候选卡、Tab 切换、按 Esc、再 Tab，按 Enter 或 Space 切换选择，再 Tab 到唯一确认按 Enter
- **THEN** 聚焦显示与悬停相同的上方纸签并关联 `aria-describedby`；Esc 或失焦隐藏；Tab 到下一张更新为新将且焦点环清晰；Enter/Space 只切换本机选中或取消，不直接提交；确认按钮可被 Tab 到达，激活后才提交当前聚焦选中的真实 value 进入游戏

#### Scenario: 窄矮窗口选将顶部可达且可滚到其余候选

- **WHEN** 在 1280×785、1024×640、800×600 与 720×480、660×480、640×480 打开选将（如 seed14）
- **THEN** 无大标题、引导段或常驻详情占位；`scrollTop=0` 时顶部轻身份、主公、计时与首张候选完整落在 `.chooser` 可视区，可真实悬停查看、点击选中；Tab 依次聚焦 5 张候选与确认时浏览器自动滚动使每张完整进入视野，Enter/Space 与确认可操作；舞台无文档溢出、按钮不叠压候选

#### Scenario: 多分辨率与边界

- **WHEN** 在 1280×785、1366×768、1920×1080、1600×1000、800×1000、900×700 悬停左右边缘与任意候选
- **THEN** 五张原牌等大等比不裁切不滤镜，纸签在舞台与视口内四周留 ≥8px 边距且无内部裁切或文字出框；靠上缘翻到下方或侧边仍不挡触发卡，靠近左右缘夹取不溢出；卡片矩形与悬停前一致，只有查看环、轻抬与标签变化；`console/pageErrors/bad/failed` 为空

### Requirement: 牌桌舞台与日志栏独立分区

应用根 `#app` SHALL 由两个并列兄弟区域组成：牌桌舞台 `#stage`（游戏本体）与独立日志栏 `aside.log#logPanel`。日志栏 MUST NOT 是 `#stage` 或任何游戏遮罩/弹窗容器的后代入。所有游戏本体 UI——选将界面（标题/候选卡/悬停武将信息浮层）、进行中全部询问/选择浮层（`.chooser` 的选牌/二选一、`#gxPanel` 观星排序、技能/响应提示等现有 overlay）、终局揭晓与「重新开始」按钮——MUST 以 `#stage` 为定位与裁剪边界（`position:absolute` 相对舞台、舞台 `position:relative; overflow:hidden`），MUST NOT 覆盖日志栏、给日志栏加暗幕、拦截日志栏滚动/选择/复制/导出按钮。日志栏在选将、局中浮层、终局画面时 MUST 保持可见、可读、可滚动（内容溢出时）且复制/导出按钮可真实命中；牌桌与日志矩形 MUST 不相交并留有间距；1280×785、1366×768、1920×1080 及窄/高窗口下核心按钮/文字 MUST 在舞台与视口内可操作。显式 `?debug=overlap|interaction` 的自检报告 `#overlapReport/#interactionReport` SHALL 同样挂在 `#stage` 内 `position:absolute`、受舞台裁剪并自身可滚动，MUST NOT 作为 `body` 下 `position:fixed` 浮层压住日志栏；正常游玩任何模式均无横跨日志栏的 fixed 游戏 UI。

#### Scenario: 选将在牌桌区内、日志栏独立可见

- **WHEN** 任一种子进入选将界面
- **THEN** `.chooser.open` 父节点是 `#stage`、矩形与 `#stage` 对齐；`aside.log#logPanel` 父节点是 `#app`、矩形在 `#stage` 右侧且 `stage.right <= log.left`；日志栏及其进度/复制/导出按钮在 `elementFromPoint` 命中日志栏自身而非选将遮罩；悬停武将信息浮层（`#uiTooltip` 父节点 `#stage`）只夹在舞台内、不进入日志列

#### Scenario: 局中真实询问浮层只在牌桌区

- **WHEN** 局中真实触发诸葛亮【观星】（seed=3）打开 `#gxPanel.open` 或其它 `.chooser.open` 询问
- **THEN** 浮层父节点为 `#stage`、矩形包含于 `#stage`；舞台内浮层覆盖，日志栏在右侧保持原亮度可见、其按钮/滚动区域命中日志栏自身；多分辨率下浮层及确认/取消按钮均在舞台与视口内可点

#### Scenario: 调试自检报告只占牌桌舞台

- **WHEN** 以 `?players=2&seed=43&pace=fast&debug=overlap` 或 `debug=interaction` 打开并进入首次出牌询问
- **THEN** `#overlapReport`/`#interactionReport` 的父节点为 `#stage`、computed position 为 `absolute`（不是 `body` 直接子节点的 fixed）、矩形在舞台内且与日志栏矩形不相交；日志栏三点与节奏/复制/导出按钮仍命中日志栏自身；页面无正尺寸 fixed 浮层

#### Scenario: 终局层与重新开始不盖日志

- **WHEN** 对局终局揭晓层显示，浏览器窗口处于 1280×785/1366×768/1920×1080/800×1000/1024×640 等尺寸
- **THEN** `.chooser.reveal` 矩形只等于 `#stage` 且与 `aside.log` 矩形不相交；`#btnRestart` 矩形在舞台与视口内、中心 `elementFromPoint` 命中按钮；日志栏仍可见，鼠标滚轮可滚动日志（`scrollTop` 真实变化），复制/导出按钮真实可点且内容与 DOM 日志一致、导出文件名带当前种子

### Requirement: 手牌实体牌花色点数标识

玩家手牌区中每张实体牌（`Card.id ≥ 0`，含询问中显示在手牌区的装备区实体牌）SHALL 在卡面底部带清晰可见的牌面标识 `.suit-mark`，同时包含花色符号（♠/♥/♣/♦）、中文花色名（黑桃/红桃/梅花/方块）与标准点数（A、2–10、J、Q、K，复用 `rankLabel`）；数据 MUST 取该牌自身权威 `suit`/`number`（`cards.json` 经 `deck.ts` 写入），不得硬编码或猜测。红桃/方块用红色、黑桃/梅花用深墨色，颜色仅作辅助（中文花色名始终显示），标识文字对纸色底对比度 MUST ≥4.5:1 且最低字号 ≥11px。标识 MUST 是手牌节点一部分、不被相邻牌/技能 dock/tooltip/选中上浮/牌桌边界裁剪或遮住、不覆盖牌名主体卡图，并 `pointer-events:none` 不拦截左键选牌/右键确认/多选/丈八蛇矛选牌；选中上浮后仍完整在卡内。虚拟牌/转化候选（`id < 0`）MUST NOT 生成牌面标识（不把多子牌聚合的无花色/定色/点数和当作实体牌面），MUST 保留既有 `.src-badge` 来源角标（如「龙胆·♦3闪」）。本改动 MUST NOT 向对手暗手牌或牌堆顶新增任何花色点数信息。全 108 张标准牌（四花色各 27，点数 1–13）MUST 全部合法映射；非四花色/无花色/定色/点数越界/非整数实体牌不显示标识。本要求只承诺玩家可见的视觉与文本标识（`.suit-mark` 符号/中文名/点数/对比度/位置与点击不回归）；`.hand .c` 仍沿用既有非聚焦 `div` + 左键/右键交互，不要求读屏可操作或手牌键盘选牌，辅助性 `aria-label` 不得被宣称为完整无障碍支持。

#### Scenario: 四花色与点数边界完整映射

- **WHEN** 对 `cards.json` 全 108 张实体牌与 1–13 点数调用 `cardFaceMark`
- **THEN** 全部返回定义；symbol/中文名/tone 与 suit 对应（spade→♠/黑桃/dark、heart→♥/红桃/red、club→♣/梅花/dark、diamond→♦/方块/red）；rank 为 A/2–10/J/Q/K；52 种牌面组合全被覆盖；无 undefined/NaN；`cardLabel` 的符号点数与角标一致

#### Scenario: 虚拟/转化与隐藏牌不编造

- **WHEN** 手牌区出现龙胆/武圣/乱击/丈八蛇矛等虚拟候选，或 helper 收到 `id<0`、`nosuit/nosuitRed/nosuitBlack`、点数 0/14/1.5/NaN 的牌
- **THEN** 虚拟候选没有 `.suit-mark`、保留 `.src-badge`；真实实体手牌仍各自有完整角标；非法/无花色实体牌不生成标识；对手暗手牌不出现任何 `.suit-mark` 或新文本

#### Scenario: 真实浏览器可读与交互不回归

- **WHEN** 受控种子 17（起手 ♦A/♠10/♥K/♣10 四花色同屏）与默认随机页面在 1280×785/1366×768/1920×1080/800×1000/900×700 渲染，并真实点击角标区域
- **THEN** 每张实体手牌角标文字=符号+中文名+点数、与 title 一致、字号/颜色达标、角标矩形完整在卡内且无文字裁切；窄窗横向滚动后每张牌角标完整可见；点击角标中心仍选中该手牌（角标 `pointer-events:none`）、技能 dock 与确定按钮行为不变；真人回合高亮态与 AI 回合受限暗态均清楚可读

### Requirement: 五谷丰登公共展示区

牌桌 SHALL 在 `#stage` 内挂载常驻中央组件 `section#centralPick.central-pick[role=region]`；五谷时该根加 `.open.grace-mode`，内部 `#graceZone` / `#graceTitle` / `#graceRow` 保留为 phase42 稳定 hook；无五谷时整组件隐藏，不是 body 级浮层，不影响独立日志栏。收到亮牌后 SHALL 一次显示全部 N 张真实原版明牌，保留可读的实体花色点数小行（原牌自带牌名，无需另叠名签），N 可达 8。呈现 MUST 为《江天向晚》无框中央明牌：轻暖纸洗、一行题注、牌行与唯一确认，不压日志。收到已选事件后 SHALL 原位以独立降权覆盖与真实选者标签标人，不对原图加灰度滤镜；未选等待态保持原色，最后自动选亦标人。Finished 或新局清空全部按钮、草稿与旧状态。

#### Scenario: 人类回合看到全部亮牌

- **WHEN** 真实产品页面人类使用五谷丰登亮出 N 张（如 1v1 N=2、5 人局 N=5），轮到人类应答
- **THEN** `#centralPick.open.grace-mode` 内 `#graceZone` 一次显示全部 N 张真实原版明牌，覆盖基本、锦囊、装备实例；题注含「五谷丰登」、N、选一张获得与真实计时；每张下方显示正确实体花色符号与点数；原图 complete、filter none、等比完整无裁切；未选可操作牌为原生 `button.cp-card.cp-grace-card.is-selectable`，初始无选中且唯一确认 `#btnPickConfirm`「确认获得」禁用；区域在牌桌舞台内，右侧日志栏原亮度可操作

#### Scenario: AI 逐个选中可见，全部选完前不入任何人手牌

- **WHEN** 5 人局中人类先确认选一张，随后电脑3/电脑4/电脑0/电脑1依次选走其余牌
- **THEN** 五谷区始终保持全部 N 张原位显示；每收到一次 `AmazingGracePicked`，对应牌原位加独立降权覆盖并出现该电脑的「电脑N·已选」标签；最后一张剩 1 张自动选也显示选者；全部选完前任何人的手牌 DOM 标题、张数与各座位手牌计数均保持选牌前基线，日志无该五谷的「获得了」，原图节点始终无灰度滤镜

#### Scenario: 终态清场

- **WHEN** `AmazingGraceFinished` 到达
- **THEN** `#centralPick.open` 消失（整组件隐藏，`#graceZone` 不再可见）、内部按钮与本机草稿清空、无残留已选牌或暖纸覆盖；人类手牌区、各对手座位手牌数在各牌真实移动后一次性刷新，所有该五谷的「获得了」日志在该次刷新成批出现，无逐步拖拍

#### Scenario: 布局与日志栏独立

- **WHEN** 在 1280×785、1024×640、800×600 真实 Chromium 打开五谷区并含 8 张合成候选
- **THEN** `#centralPick` 与 `#graceZone` 在牌桌舞台内；矩形 `right <= aside.log.left` 且不与日志内容相交，日志栏可见可滚动、复制导出照旧；5 张在设计稿定尺寸一行可读，800×600 与 8 张自动缩宽或换行仍全部可见可点，唯一确认始终可达，无文档溢出，控制台无新皮肤错误

### Requirement: 五谷丰登原位点选

轮到人类应答 `card-chosen(reason='amazing_grace')` 时 SHALL NOT 弹 `.chooser`，也不得单击即提交。五谷可选亮牌 SHALL 为原生 `button.cp-card.cp-grace-card`（根 `#centralPick`，`#graceZone` 为内部 hook，唯一确认 `#btnPickConfirm`）：点击或 Enter/Space 只选中并显示轻抬朱砂环，启用「确认获得」，再点取消或换选；确认才经 `confirmPick` 提交一次并置乐观降权与防双击。确认前零乐观；已确认「你·已选」独立于活动草稿保活至权威同形接管，Finished/错误/断线/新局清场。Esc 或点暖纸空白只清本机草稿。等待与他人回合不可点但保持原色可读。其它 `choose-card` SHALL 由 `web/water-ink-ui` 中央组件承接；其它 `choice` 仅换肤。

#### Scenario: 人类鼠标单击一次直接应答

- **WHEN** 真实 1v1 人类回合五谷亮 2 张，轮到人类，单击第 2 张再单击第 1 张，最后点唯一「确认获得」
- **THEN** 不存在 `.chooser.open`；题注指向中央明牌选择并含真实倒计时；两张均为可聚焦 `button.cp-card.cp-grace-card.is-selectable`、未 disabled；按新批准基线，单击第 2 张只产生本机选中态、轻抬朱砂环，WS 无 answer、手牌、对手手牌数与日志不变，确认变为可用；单击第 1 张选中环移到第 1 张；点「确认获得」恰发一帧该牌 optionId，随后第 1 张原位乐观降权标「你·已选」按钮禁用，重复点击无第二帧；`promptClosed(answered)` 后权威 `grace-picked` 尚未到达期间该「你·已选」原位标签 MUST 连续可见，权威接管后同形，Finished 前不提前入手或写获得日志。旧的单击即交行为已被本需求取代

#### Scenario: 键盘可达

- **WHEN** 人类回合用 Tab 聚焦可点明牌，按 Enter 或 Space 选中，按 Esc，再重新选中并 Tab 到确认按 Enter；或在选中状态点暖纸空白
- **THEN** 原生 button 激活同一点击路径只改草稿，`:focus-visible` 有可见高亮、焦点保持；Esc 或空白只清高亮并禁用确认，WS 无 answer/cancel 帧；冻结确认后按 Enter 才提交真实 Card；已选 disabled 不进入 Tab 顺序，确认按钮可键盘到达

#### Scenario: 等待态与超时

- **WHEN** 轮到 AI/他人选牌、人类不限时等待、或有限应答超时由服务端 fallback
- **THEN** 非人类回合所有未选牌不可点但仍正常亮度，不提供可用确认；客户端到 0 不发送任何代选，超时后由服务端按既有策略选择并以真实 `AmazingGracePicked` 事件标人，迟到确认因 submitting/promptClosed 无效；五谷不铺 `.chooser`，人类提示指向中央明牌区

#### Scenario: 五谷以外的选牌面板不回归

- **WHEN** 收到其它 reason 的 `choose-card`（过河拆桥、顺手牵羊、寒冰剑、反馈、烈刃、猛进、固政、巧变、不屈）及普通 `choice`
- **THEN** 非五谷 choose-card 不再显示旧 `.chooser.open` 或底部工具条，而由 `#centralPick` 等新中央组件按 `web/water-ink-ui` 显示权威原牌、暗背哨兵与唯一确认；五谷永不进入该 chooser；普通 `choice` 的原即时应答与非选将面板行为保持，仅更换浅色纸墨皮肤

#### Scenario: 重开与旧局清理

- **WHEN** 五谷期间或结束后发生 `AmazingGraceFinished`、`GameStart`、终局重开、返回设置或断线
- **THEN** `grace` 状态与本机选中草稿置空，`#centralPick` 与 `#graceZone` 隐藏且无旧牌按钮、标记或暖纸覆盖，旧局迟到答案与通知被 requestId/epoch 丢弃，新局日志与导出不含旧五谷行，旧点击回调不残留；AI 暗手牌与身份信息不因亮牌区泄露

### Requirement: 五谷丰登统一发放的批呈现

引擎统一发放时逐人发出的 `CardsObtained(skill='amazing_grace')` 与同批 `PoolLeftover` SHALL 只更新 `history/pendingLog/字幕`，Web Presenter SHALL NOT 为它们逐张 render 或播放停留；紧随其后的 `AmazingGraceFinished` SHALL 一次 render 全部手牌增量与日志行，不得出现「P1 先+1 并停顿、P2 才+1」的逐步拖拍，更不得在最后选完之前显示任何人手牌变化。

#### Scenario: 批次内不逐步拖拍

- **WHEN** 引擎在 onUsed 中依次对 P0..P4 `obtainCard` 并逐条 `CardsObtained`，随后 Finished
- **THEN** 每条 `CardsObtained` 到达 presenter 时不触发 render/sleep；Finished 到达时一次渲染，五人手牌计数相对选牌前全部 +1、人类手牌追加新牌、五条获得日志同时出现；纯 headless 测试不等待动画

#### Scenario: 真实 5 人终态同帧

- **WHEN** 5 人局人类先选后 4 名 AI 各选一张，最后一张自动
- **THEN** 全部选完时 DOM trace 记录人类手牌数仍为选牌前值、各对手座位手牌数不变；Finished 帧人类手牌 +1、各对手座位计数全部 +1、pendingLog 的 5 条获得行同时入 DOM、五谷区关闭

### Requirement: 五谷丰登节拍与日志

`HOLD_MS` SHALL 收录 `AmazingGracePicked`（慢420ms/快200ms，含剩1自动）与 `AmazingGraceFinished`（慢700ms/快360ms）；`CardsRevealed(reason='amazing_grace')` SHALL 另用 `AMAZING_GRACE_REVEAL_MS`（慢600ms/快260ms），不得拖慢再起/反间/火攻，也不得改变其它来源 `CardsObtained` 的既有500/250ms。日志 SHALL：亮出一次全牌名；Picked 写公开 `info`「X 从五谷丰登亮出的牌中选择了【牌】花色点数」；`CardsObtained` 仅真实入手时写既有「获得了…」；余牌行不变；Finished 无日志行。不得提前写获得或泄露 AI 暗手牌；所有观察者看到的公开牌名一致。

#### Scenario: 节拍值

- **WHEN** 以慢档或快档运行五谷
- **THEN** `holdMs(slow,AmazingGracePicked)=420`、`(fast)=200`；`holdMs(slow,AmazingGraceFinished)=700`、`(fast)=360`；`amazingGraceRevealHoldMs(slow)=600`、`(fast)=260`；`holdMs(slow/fast,CardsRevealed)` 仍为 0；`HOLD_MS` 快档各键为正且不超过慢档

#### Scenario: 公开日志顺序与不泄密

- **WHEN** 人类与第三方观察者对同一五谷的通知序列调用 `logEntries`
- **THEN** 亮出行含一次全部牌名；每条 Picked 行写选择者与公开牌名（不写「获得」）；此时无任何获得行；只有发放阶段 `CardsObtained(skill='amazing_grace',place='drawPile')` 才写「获得了…」且两名观察者文本相同；余牌行最后；Finished 返回空数组；真实日志总序：使用→亮出→各选择了→各获得了→（余牌）

#### Scenario: 旧日志方法不回归

- **WHEN** `CardsObtained` 来源为顺手/仁德/黄天/其它技能而非五谷，或 `CardsRevealed` reason 为再起/反间/火攻
- **THEN** 这些通知日志文本与逐条停留不变；五谷专属批抑制与亮出停留不作用于它们

### Requirement: 原位选牌投影与三态

Web 牌桌 SHALL 只在原容器渲染实体牌：真实手牌只在 `.hand`，自己装备只在底栏 `.infobar .slot`；虚拟转化候选与装备区真实候选 SHALL NOT 克隆进手牌行或建负 id 节点。手牌与参与询问的装备槽 SHALL 区分 blocked（压暗仍可辨、不可聚焦）、eligible（静置冷色描边+可点手型）与 selected（金色亮框+✓、可点取消）三态；同一金色不得兼表可选与已选。未参与槽保持原样。可交互手牌与装备槽 SHALL `role=button`、Tab 聚焦、Enter/Space 切换、焦点可见；重建后保留焦点、不叠监听。

#### Scenario: 奇袭进入模式后原位三态、无克隆

- **WHEN** 真实产品页甘宁出牌阶段点击【奇袭】技能钮
- **THEN** `.skillbtn.viewAs` 呈按下态（`aria-pressed=true`、`.pressed`）；手牌节点数等于真实手牌数且无负 id/额外标题；合法黑色手牌为冷色 `selectable`，其余为 `blocked`；横幅为「【奇袭】：请选择 1 张牌当作【过河拆桥】使用（已选 0/1；…退出）」；未选时确定禁用、取消可用

#### Scenario: 三态不混淆、键盘可达

- **WHEN** 制衡或丈八模式下鼠标点选、键盘聚焦并按 Enter/Space
- **THEN** 合法未选牌/装备槽是冷色描边；选中的真实手牌上浮金框+✓，装备槽 `equip-selected`+`aria-pressed=true`；再触发即取消回冷色；焦点留在原技能钮/意图钮/装备槽/手牌节点；blocked 节点无 `role=button` 且 `tabIndex=-1`

### Requirement: ViewAs 出牌统一原位状态机

所有出牌 ViewAs SHALL 由 `card-plans.ts` 从当前 `use-card` 引擎既有 `candidates` 派生实体源计划，不造牌；技能钮只进入/退出该技能原位模式（按下态、再点/Esc/取消退出不扣牌），丈八保留点底栏武器进入同一模式，未点武器不出现虚拟【杀】节点。模式中合法实体源原位 toggle；多牌计划首张属于某可完成计划、后续按完整计划约束、满额忽略、取消即失效；已选恰匹配某引擎候选（顺序无关）才以它为唯一预览/提交引用，未匹配确定禁用。同源多意图（连环使用/重铸）SHALL 先显式选意图再匹配对应候选。

#### Scenario: 单牌与多牌组合不猜不重

- **WHEN** 乱击模式选两张同花色手牌；或连环先点意图再选牌
- **THEN** 乱击只高亮可组成同花色对的实体牌，首张后只允许可补全计划的牌，选满两张恰两个真实节点 `selected`，横幅「将作为【万箭齐发】使用（乱击）——已选 2/2」，确认后日志记录由实际两张牌转化；连环未选意图点牌不产生 `selected`，选「使用」预览使用候选并需目标，选「重铸」预览重铸候选且无目标可确定，真实日志分别走 `使用了【铁索连环】（连环转化…）` 与 `重铸：弃置手牌…并摸一张牌（连环）`

#### Scenario: 丈八蛇矛 R4 体验保留

- **WHEN** 装备丈八蛇矛后不点武器；点武器进入模式选两张；Esc/再点武器；之后重新进入并确认
- **THEN** 未点时手牌行只有真实手牌、无负 id；点武器（鼠标或聚焦按 Enter）后武器槽 `weapon-armed`/`aria-pressed=true`，手牌原位高亮，0/2、1/2（只选 1 张不能确认）、2/2 预览「将作为【杀】使用（丈八蛇矛）」，1v1 唯一合法目标预选；Esc/再点武器回普通出牌且手牌仍为真实牌；确认日志为 `使用了【杀】（丈八蛇矛转化：由 …）` 且两张子牌离手、模式清空

### Requirement: 真实牌成本原位选择与单牌即选

`select-cards`/`discard`/`card` 的真实候选 SHALL 原位投影：手牌候选高亮/选中原手牌节点，装备区候选高亮/选中底栏原装备槽，可混合 toggle、不克隆；上限内可选、达上限未选置灰、已选可取消。单牌即选：`select-cards min===1 && max===1` 与 `discard purpose==='viewAs' && count===1` 点一张合法原位牌（含装备槽）一次即向 `HumanAgent.submit` 交回请求候选中的真实 `Card`，无需再点确定；取消前不扣、超时托管/forced/引擎校验不改。拼点与火攻展示手牌 SHALL 保留已选→确定，其余多牌/普通弃牌求 1 张继续 toggle+确定。响应 ViewAs 同样原位，单源即交、丈八响应两张 toggle+确认。

#### Scenario: 强袭装备区/手牌武器与取消

- **WHEN** 真实产品页典韦装备诸葛连弩后发动【强袭】选弃武器；另局保留手牌诸葛连弩直接发动
- **THEN** `select-cards(qiangxi)` 期间手牌行仅真实手牌且非法牌 blocked、无装备克隆/负 id；底栏原武器槽 `equip-eligible`、`role=button`、`tabIndex=0`、`aria-pressed=false`、聚焦可见 outline、横幅写「点击一张合法的原位牌即提交」；手牌武器时原手牌节点直接 `selectable` 其余 blocked；点合法牌一次即进入「请选择【强袭】的目标」；取消返回普通出牌且日志/手牌/装备原样不扣；选目标后引擎结算日志记录弃置的手牌/装备区真实武器并使目标体力 4→3

#### Scenario: 制衡混合成本原位选中、键盘切换、取消与结算

- **WHEN** 真实产品页孙权装备丈八蛇矛后发动【制衡】，点击底栏武器槽并点一张手牌，再取消；重新选择并确定
- **THEN** 手牌行 5 个真实节点无克隆，装备槽先 `equip-eligible`、点击后 `equip-selected` 且焦点仍在原槽；聚焦按 Space 取消回 eligible、Enter 再选中；手牌候选与装备槽同时各自 `selected`；取消不扣、手牌 5/装备仍在原位；确定后日志「发动【制衡】：弃置 2 张牌，然后摸 2 张牌」「弃置了 装备区【丈八蛇矛】…、手牌…（制衡）」，原槽清空、手牌先减后摸共 6 真实节点

#### Scenario: 拼点保留确认

- **WHEN** 真实产品页太史慈发动【天义】点选拼点对象后收到 `select-cards(pindian,min=max=1)`
- **THEN** 横幅含「选好后点确定」；点一张手牌只使该真实节点 `selected`、其余 blocked、确定由禁转可用，此时日志不变仍未提交；点确定后才真实亮牌拼点并记录结果，所选牌离手

#### Scenario: 响应 ViewAs 单牌即交

- **WHEN** 真实产品页赵云被【南蛮入侵】询问打出【杀】，在引擎原有「是否发动技能：【龙胆】？」确认后收到 `discard(viewAs,count=1)`
- **THEN** 手牌行 4 张真实牌无虚拟【杀】克隆，仅合法源【闪】♦3 冷色 `selectable`、其余 blocked，横幅写「点击一张合法牌即提交，无需再点确定」；点该牌一次即提交，日志「你 发动【龙胆】，将 【闪】♦3 当作【杀】打出（响应 电脑1 的【南蛮入侵】♠K）」，手牌 4→3；不新增/减少引擎询问

### Requirement: 原位选牌状态生命周期与不回归

`viewAs` 与相关选择态 SHALL 在每次新询问 `present`、询问结清/超时 `clearPendingUi`、提交/取消、`beginGame` 重开时清空；旧局迟到回调由 `SessionGate` 丢弃；`buildView` 只在当前为本人 `use-card` 时启用模式，不把普通不可用装备误标可点。目标/座位控件与 `player-chosen/players-chosen/choice/card-chosen` 面板、观星专用面板 SHALL 保持原样：突袭仍只选座位（可多选取消/确定），不重做目标控件；不把被动/锁定/普通不可用牌标为可点。

#### Scenario: 突袭仅选座位不回归

- **WHEN** 真实产品页张辽摸牌阶段在原有技能询问确认发动【突袭】
- **THEN** 手牌行 3 个真实节点全部 blocked、无 `role=button`/负 id；只有其他角色座位 `selectable`，点选 `targeted` 且确定启用、再点取消选择、确定后真实随机获得一张手牌并记录日志；不出现任何牌面候选克隆

#### Scenario: 五谷与 phase41 代表不回归

- **WHEN** 真实产品页 seed30 1v1 自然使用五谷丰登；以及任意上述场景查看手牌/底栏/日志
- **THEN** `#graceZone` 仍亮出 2 张原位可选、点击标「你·已选」且统一发放前手牌数不变、Finished 后手牌 +1 并清空；手牌节点仍带 `.has-suit-mark`/`.suit-mark` 真实花色角标；独立 `aside.log#logPanel`、`.chooser` 指针短闩、SessionGate 重开隔离逻辑未改且相关全量测试通过

#### Scenario: 重开/新询问清模式（自动化与浏览器边界）

- **WHEN** 模式中按 Esc/取消/再点技能钮或武器；提交后进入下一询问（选目标/他人响应/AI 回合）；或终局「重新开始」整局重建
- **THEN** 技能钮/武器槽按下态清除，虚拟预览与目标清空，不残留旧 `selected`；重开由 `beginGame` 清 `viewAs`、`Table.mount` 重建全部节点与监听；本批真实浏览器逐项验证前两类，整局重开由 phase41 既有测试与本批状态清零代码路径覆盖（未单独做本批重开录像，如实列边界）

### Requirement: 开局设置页与产品模式

普通无旧运行时参数的根 URL SHALL 先显示开局设置页而不是直接开局。设置页 MUST 显示在 `#stage` 内并以《江天向晚》水墨淡彩整屏插画、纸签式原生单选与唯一朱砂主按钮呈现；为让整屏插画成立，设置期间 MAY 隐藏并列的 `aside.log#logPanel`（不占栅格、不进入 Tab 顺序），进入连接、选将或牌局后 MUST 恢复独立可见可读。产品只提供「1v1 人机」（默认）与「5 人身份局」两种模式和 `30 秒`（默认）/`60 秒`/`120 秒`/`不限时` 四档时限，真值、默认值、映射与旧 URL 解析不变。控件 MUST 原生可访问（Tab、方向键、Enter/Space、焦点可见），选中态以颜色加文字或印记明显表达、切换不抖动；1280×785、1024×640、800×600 与更宽桌面可读可点、不越界、不重叠舞台内元素。启动失败 MUST 在浅底上高对比显示 `#setupError[role=alert]` 与既有中文原因并恢复可重试按钮。长说明 MAY 收敛为简短副句或读屏替代，但不得编造模式或时限、英文 key 或假状态。

#### Scenario: 普通根 URL 进入设置且默认 1v1+30

- **WHEN** 真实 Edge 打开无查询参数的 `/`
- **THEN** `#setupPanel` 在 `#stage` 内以淡彩江天背景与纸签控件显示，存在唯一主按钮 `#btnStartGame` 文案「开始游戏」；`input[name=mode]:checked` 为 `1v1`、`input[name=timer]:checked` 为 `30`；设置态 `aside.log` 隐藏且表单不保留暗色日志栏空隙；未点前无选将层、座位、手牌或日志；焦点落在默认选中的模式 radio

#### Scenario: 键盘选择并开始

- **WHEN** 在设置页用方向键在模式组选择或切回、Tab 进入时限组用方向键选 60 秒、Tab 到「开始游戏」按 Enter
- **THEN** 原生 radio 与焦点可见样式随键盘更新，选中以朱砂印或深靛纸签加文字双重表达；提交时按钮先禁用显示「正在连接…」；设置态结束进入真实选将后 `aside.log` 恢复非零尺寸独立可见，所选 60 秒时限显示；1v1 为 5 候选加 1 名电脑对手；页面零 console/page 错误

#### Scenario: 键盘 Space 提交

- **WHEN** 在设置页 Tab 到唯一主按钮「开始游戏」后按 Space；另模拟 bootstrap 失败后恢复再点开始
- **THEN** 原生 `button[type=submit]` 的键盘激活触发表单提交，离开设置进入真实选将且使用当前选中模式与时限；失败时新浅底高对比 `#setupError[role=alert]` 显示既有中文原因，按钮恢复可用文案「开始游戏」，再试成功，不循环请求不泄露 token

### Requirement: 5 人身份局沿用引擎既有配置

「5 人身份局」SHALL 用既有引擎 5 人配置真实开局：1 名真人 + 4 名电脑（主公、忠臣、2 名反贼、内奸），沿用引擎既有随机座位、主公先手、选将、AI、胜负与日志；不得只改 URL 文案或新造规则，不得声称已验证平衡。1v1 仍为 1 真人 + 1 电脑，随机先后手，双方 5 候选。

#### Scenario: 从设置开始 5 人身份局

- **WHEN** 在设置页真实点选「5 人身份局」与「60 秒」并点「开始游戏」
- **THEN** 进入真实 5 人局：4 个电脑对手座位（名称唯一）+ 自己看板共 5 角色、主公选将 5 候选、60 秒时限/进度条；选将后到达人类出牌阶段，日志含 `—— 开局 · 种子 N · 5 人身份局 ——` 与 1 名「你」+4 名电脑的开局角色行及主公/先手信息；人类可真实点牌/目标/确定出牌，电脑可真实响应（如打出【闪】），日志推进且不挂起

#### Scenario: 设置与旧 URL 的 5 人桌面一致

- **WHEN** 以 `?players=5&seed=45&pace=fast&timer=60` 旧调试 URL 直启 5 人
- **THEN** 不显示设置页，直接进入真实 5 人选将，4 个电脑座位 + 自己看板，时限 60 秒、进度条总时长 60000ms

### Requirement: 旧 URL 直启兼容与参数解析

带旧运行时参数 `players/seed/seat/pace/debug` 任一且无 `setup=1` 时 SHALL 按显式 URL 直启（`players` 合法 2/5/6/7/8 优先，否则回退 2；`seed/seat/pace/debug` 旧语义不变），默认时限 30 秒并可由 `timer` 指定。普通根或仅未知查询参数 MUST 进设置；`setup=1` 强制设置；`mode=1v1|identity5`、`timer=30|60|120|unlimited` 作为设置预选；非法值回退 1v1/30。

#### Scenario: 旧调试 URL 直启兼容

- **WHEN** 真实浏览器打开 `/?players=2&seed=42&pace=fast`，以及单测调用 `resolveLaunch` 覆盖 `players=5/6/7/8`、`seed`、`pace`、`seat`、`debug`、非法 `players`/`timer`/`mode`
- **THEN** 前者不显示设置页、直接进入 1v1 真实选将（5 候选）且默认时限 30 秒/进度条 30000ms；`players=5/6/7/8` 直启对应人数、非法值回退；`?setup=1&players=5&seed=42&pace=fast` 仍停在设置并预选 5 人；`players=2&mode=identity5` 以显式 players 为准

### Requirement: 人类每次操作思考时限

时限 SHALL 仅指每次人类应答操作的思考时间，预设 30（默认，保持现行 30000ms 行为一致）/60/120 秒与不限时；MUST NOT 作为整回合总时长、累计时钟或计入电脑行动/动画节拍。每条新询问 SHALL 从开始获得完整所选时长、不累计上一操作；有限档到期 MUST 沿用该询问既有 fallback/托管/forcedFallback 内容与优先级，下一次重新计满。所有原本经 `HumanAgent` 超时的操作 SHALL 统一读取所选配置；原本无独立超时的界面子步骤不另设时钟。仅人类受影响，AI 决策/延迟、pace、随机流与规则不变。

#### Scenario: 有限 30/60/120 秒到期分别走原有 fallback

- **WHEN** fake timers 下用 `new HumanAgent(ms)` 依次对 ms=30000/60000/120000 发起选择、技能发动、出牌询问
- **THEN** 在 `ms-1` 时仍 pending、`onSettled` 未调用、恰有一个计时器；到 `ms` 时分别走既有 fallback：选择询问返回原首选 `'a'`、技能询问返回 `false`、出牌询问返回 `null`；各结清一次后 `current=null` 且无残留计时器

#### Scenario: 手动先答与下一询问重新计满

- **WHEN** 30/60/120 秒询问在到期前手动 `submit('b')`，或一次 60 秒询问在 59 秒手动答后立刻发起第二问；以及 30 秒到期托管后再发起下一问
- **THEN** 手动答案优先（返回 `'b'`，fallback 不生效），`onSettled` 只一次，超过原时限不再触发；第二问仍有完整 60 秒（59.999 秒仍 pending，整 60 秒才 fallback），超时托管后的下一问同样重新计满 30 秒

#### Scenario: dispose/重开不串旧计时器

- **WHEN** fake timers 下旧局 `HumanAgent(30000)` pending 时 `dispose()`，随即新局 `new HumanAgent(60000)` 发起询问并推进到 30 秒、59999ms、60000ms
- **THEN** dispose 后旧计时器数归零、旧 promise 永不 resolve、旧 `onSettled` 不触发、旧 `submit` 抛「当前没有等待中的询问」；新局在 30 秒与 59999ms 仍 pending，整 60 秒才按新局 fallback 结清一次，旧局仍无任何回调

### Requirement: 不限时语义

选择「不限时」MUST NOT 启动任何人类超时定时器或 UI 倒计时 ticker，MUST NOT 自动提交/代选/托管；只显示稳定「不限时」文字且不显示会走的进度条或到期，一直等玩家手动确认或取消（原本允许取消的仍返回取消）。

#### Scenario: 真实浏览器 不限时挂机超过 30 秒不托管

- **WHEN** 从设置真实点选「不限时」开始 1v1，到达人类「轮到你出牌」后完全不操作，真实等待 33.6 秒（超过原 30 秒），随后手动点【杀】→目标→确定
- **THEN** 选将面板与底部提示条只显示「不限时」（`role=timer`、有限进度条隐藏、无 countdownMs/无 UI ticker）；15 秒与 33.6 秒时仍同一 banner/tone、日志条数 12 与手牌 id 完全未变、未自动出牌/弃牌/离场、确认/取消可用性不变；手动操作后真实用出【杀】，日志由 12→13，进入电脑响应流程

#### Scenario: 不限时单测无任何定时器、手动提交/取消正常

- **WHEN** `new HumanAgent(0)` 发起选择询问并推进 fake timers 31 秒/10 分钟/2 小时；之后再发起可取消的出牌询问推进 10 分钟
- **THEN** 两个阶段 `vi.getTimerCount()` 恒为 0，promise 保持 pending、`onSettled` 未调用；手动 `submit('b')` 返回 `'b'` 而非 fallback `'a'`，手动 `submit(null)` 返回 `null`，各结清一次且无残留

### Requirement: 倒计时呈现与清理

有限档界面 MUST 显示与所选秒数一致的完整倒计时读数与进度指示，读数按单调时钟每秒递减、不因选牌或重渲染重播满格；进度指示总时长 MUST 等于所选毫秒数，可为纸面细线或环形进度，不限旧暗色胶囊或进度条外观。全屏选将、选牌、五谷题注、其它选项与观星面板也须显示时限且不被纸洗或面板覆盖；等待电脑时无时限文案。不限时 MUST 只显示「不限时」、无进度动画、无 ticker，不自动提交。选新局、重开、返回设置、终局、断线 MUST 清除旧 UI ticker 与旧草稿、旧计时节点，旧回调不得污染新局；ticker 只更新显示，不重建候选、不打断焦点或悬停。

#### Scenario: 真实浏览器 60/120 秒读数递减且不在 30 秒误触发

- **WHEN** 从新设置页真实点选 60 秒或 120 秒启动，选将到达后不操作，真实等待约 31.5 秒
- **THEN** 选将顶部轻字、出牌区环形或线形进度与读数按所选显示，进度总时长 `60000ms` 或 `120000ms`；2.4 秒内读数真实递减；31.5 秒后仍停在同一人类操作、tone=act、日志条数与手牌未变、未终局，读数约 29 秒（60 档）或 89 秒（120 档），随后真实操作能正常出牌推进日志；零自动提交帧

#### Scenario: 全屏面板/等待态/文案边界

- **WHEN** 选将、中央选牌、五谷题注或观星面板在人类操作中打开，或等待电脑，或设置不限时长时间挂机，或以 60000/120000/unlimited 调用旧纯文本计时函数
- **THEN** 人类面板显示与询问同一真实「剩余 N 秒」或「不限时」并每秒更新，焦点不被 ticker 重建；等待电脑无时限文案与进度；不限时无 countdownMs、无进度、无 ticker、超过 30 秒不代答；`askText(req,me,60000)` 返回 `countdownMs=60000,countdownLabel='剩余 60 秒'`，120000 同理，0 只有「不限时」；`formatCountdown(30000/60000/120000)` 与既有边界值保持

### Requirement: 设置、重开与再次开局的会话生命周期

设置 SHALL 作为应用级会话配置随开局传入并保持：开始把模式映射为 2/5 人、时限映射为 HumanAgent 毫秒数；终局「重新开始」MUST 沿用当前模式与时限，保留显式种子后继+1与 URL `seed` 同步、默认新随机、`SessionGate` 隔离与 phase41 600ms 滑动短闩等既有语义。终局 MUST 保留「重新开始」为主按钮并提供明显可找的次级「更改设置」入口（只在终局显示、均在 `#stage` 内、不挤掉主按钮、不影响独立日志栏）。「更改设置」仅在本局已结束时受理，丢弃旧局并回到设置预选当前模式/时限；再改选并开始 MUST 应用新配置且种子顺延/新随机，无旧局残留或迟到回调。从设置「开始游戏」不启用终局重开短闩。

#### Scenario: 真实终局界面与入口

- **WHEN** 以设置 1v1+60 启动并真实打到终局揭晓
- **THEN** `.chooser.reveal.open` 显示胜负标题且日志含 `—— 结束：… ——`；`#btnRestart`「重新开始」可见并为主样式，`#btnChangeSetup`「更改设置」可见且为 secondary 样式，行内顺序主前次后；两按钮矩形均在 `#stage` 内，日志栏独立可读

#### Scenario: 重新开始沿用设置并保留 phase41 语义

- **WHEN** 在显式种子 43 的上述终局真实点 `#btnRestart`
- **THEN** 直接进入新一局选将（5 候选、1 电脑、日志为空、手牌 0、非终局、仍 1v1 桌面）；URL 为 `?setup=1&seed=44&pace=fast`（种子后继同步且保留其它参数）；选将时限仍为 60 秒、进度条 60000ms；`data-pointer-latch-until` 在未来，短闩内真实鼠标点击候选被吞仍停留选将，静默期后真实点击成功开局，日志首行 `—— 开局 · 种子 44 · 1v1 ——`（模式与时限均沿用）

#### Scenario: 更改设置清旧局并应用新配置

- **WHEN** 第二局（显式种子 44）再次真实打到终局后真实点 `#btnChangeSetup`
- **THEN** 回到 `#stage` 内「开始游戏」设置页，预选 `1v1` + `60`；`reveal/chooserOpen` 为 false，`#logBox` 无日志、无座位、无手牌、banner/倒计时为空，表单仍在 stage 内且独立日志栏为空并列，焦点在当前选中模式 radio；地址栏仍为刚结束的 `seed=44`；停留 1 秒无旧局迟到回调切回对局；再点选 `120 秒` 并点「开始游戏」→ 新局 1v1 真实选将、URL `seed=45`、选将倒计时/进度条为 120 秒（`120000ms`）、无上一局日志/手牌/终局残留

#### Scenario: 配置映射与预选纯逻辑

- **WHEN** 单测调用 `runtimeForSetup`、`presetForRuntime`、`timeoutMsFor`、`resolveLaunch`
- **THEN** 1v1→2 人、identity5→5 人，30/60/120/unlimited→30000/60000/120000/0；重启后 `runtimeForSetup(presetForRuntime(active))` 等于 active；返回设置预选当前配置；`?setup=1&mode=identity5&timer=60` 预选 5 人+60 且 `startInSetup=true`，非法 mode/timer 回退 1v1/30，旧参数直启与 `setup=1` 强制设置优先级符合 design 表

### Requirement: 牌桌节拍与停留

Web Presenter SHALL 按集中节拍表决定每类可见通知的停留时长（引擎 `await onNotify` 的时长），在停留开始前已把新状态渲染到牌桌；`PhaseChanged`、询问、开局、AI 思考 SHALL NOT 额外停留。`CardUsed`/`CardResponded` 停留结束 SHALL 清除方向箭头与目标高亮；`DamageTaken`/`HpLost`/`HpRecovered`/`JudgeFinished` 停留结束 SHALL 清除短暂效果。停留只发生在 Web 层，引擎规则、随机流、日志内容 SHALL NOT 改变。

#### Scenario: 出牌停留与清理

- **WHEN** Web 收到 `CardUsed`（默认慢档）
- **THEN** 牌桌立即渲染该牌、方向箭头与目标高亮并停留 1200ms；随后清除箭头与高亮并重绘；快档为 700ms

#### Scenario: 静默事件获得停留

- **WHEN** Web 收到 `CardsDrawn`、`CardsDiscarded`、`CardsObtained`、`EquipChanged`、`SkillUsed`、`HpRecovered`、`Nullified`、`DyingEntered`、`Died` 等表中事件
- **THEN** 各自停留表中毫秒数后才继续引擎，不再与下一事件合并为同一帧

### Requirement: 过程反馈动效

界面 SHALL 给新打出的主牌/响应牌加入场动效，己方牌从下方手牌方向、对手牌从上方座位方向进入；同一主牌在被响应重绘时 SHALL NOT 重播入场。方向箭头 SHALL 描线出现，判定框 SHALL 入场出现；伤害/失去体力时受击座位 SHALL 闪红并轻微抖动且显示 `-N` 飘字，回复体力 SHALL 显示绿色 `+N` 飘字；摸牌、弃牌、获得牌、装备、延时锦囊、技能生效、回复、无懈、濒死等 SHALL 更新中央字幕且不得泄露既有日志口径之外的隐藏信息。

#### Scenario: 出牌入场与目标反馈

- **WHEN** 人类或电脑使用一张有目标的牌
- **THEN** 中央出牌节点带 `enter` 类与 `from-self`（人类）或 `from-other`（电脑）方向类；箭头路径带描线动画

#### Scenario: 受击与回复

- **WHEN** 收到 `DamageTaken` 或 `HpLost`
- **THEN** 对应座位显示 `-N` 飘字并加 `hit` 类；收到 `HpRecovered` 时显示绿色 `+N` 飘字（`.float.heal`）

### Requirement: 快慢档节奏设置

界面 SHALL 在日志栏标题行提供 `#btnPace` 节奏切换按钮，文案显示当前档位（`节奏：慢` / `节奏：快`），点击在慢/快之间切换并持久化到 `localStorage`（键 `sgs.table.pace`，不可用时本次仍生效）；URL 查询参数 `?pace=fast|slow` 的合法值 SHALL 优先于存储值；非法 URL 值 SHALL 被忽略并改用存储值，二者都无合法值才回落默认慢档；切换后下一次通知即按新档位停留；`stage.dataset.pace` 与按钮 `data-pace` SHALL 反映当前档位。快档各事件停留 SHALL 不超过慢档且保持正数，未收录事件两档均为 0。

#### Scenario: 默认慢档与切换

- **WHEN** 无 `pace` 参数且无存储值打开页面
- **THEN** `#btnPace` 文案为「节奏：慢」、`data-pace="slow"`；点击后变为「节奏：快」、`data-pace="fast"` 并写入存储；刷新后保持快档

#### Scenario: URL 优先与非法值回落

- **WHEN** 存储为快档但 URL 带 `?pace=slow`；或存储为快档且 URL 带 `?pace=xxx`；或无存储且 URL 带 `?pace=xxx`
- **THEN** 第一种以慢档启动；第二种忽略非法 URL、以存储的快档启动；第三种回落默认慢档

### Requirement: 右键确认出牌
在出牌询问（`use-card`）中，当人类手牌已有选中牌且已满足确定条件（`canConfirmPlay` 为真）时，在**该选中手牌**上点右键 SHALL 直接确认出牌，且 MUST 走与确认按钮相同的 `submitCurrent(true)` 提交路径。右键在未选中、所选牌不满足确定条件、点击其他牌、非手牌区域或非出牌询问（弃牌/响应/技能选牌等）时 MUST NOT 触发确认；右键 MUST NOT 改变选中状态、翻牌或取消。原有左键选牌、选目标、确认钮、取消钮与触屏路径 MUST 保持不变。

#### Scenario: 选中且可确认
- **GIVEN** 当前为 `use-card` 询问，已左键选中手牌 A，且目标数满足确定条件
- **WHEN** 在 A 上触发 `contextmenu`（右键）
- **THEN** 与点击 `#btnConfirm` 相同：提交 `playAnswer(candidate, play)`，清空选择并渲染

#### Scenario: 未选中或不可确认
- **GIVEN** 未选中任何牌，或只选中尚未选够目标的牌，或右键点的是未选中牌
- **WHEN** 右键手牌
- **THEN** 不提交任何应答，选择状态不变

#### Scenario: 非出牌询问
- **GIVEN** 当前是弃牌、响应求牌、技能选牌等非 `use-card` 询问
- **WHEN** 右键手牌
- **THEN** 不触发确认提交

### Requirement: 武将/装备/判定牌悬停信息
牌桌 SHALL 在鼠标悬停于对手武将立绘区域、任意角色装备区的装备牌、任意角色判定区的判定牌时显示统一信息卡，鼠标移开即隐藏。信息卡文案 MUST 从 `src/data/*.json` 权威数据派生（武将名称/势力/体力/技能、装备名称/槽位/攻击范围/效果、判定牌名称/效果，虚拟兵粮寸断取 `virtual-cards.json`）。信息卡 MUST NOT 拦截鼠标点击/选牌事件。对手判定区 MUST 由 `Player.judgeZone` 渲染可见元素（此前为空壳）。

#### Scenario: 悬停对手武将
- **GIVEN** 对手有武将
- **WHEN** 指针移入其立绘区域
- **THEN** 显示名称、势力、体力与技能说明（仅主公显示主公技）

#### Scenario: 悬停装备/判定牌（自己或对手）
- **GIVEN** 任一角色的装备区有装备牌或判定区有延时锦囊
- **WHEN** 指针移入对应元素
- **THEN** 显示牌名与来自数据表的效果说明；移开后隐藏
