# 协议 v1 规范（phase45 规范附录，非已实现代码）

本文件是 phase45 `design.md` 的规范附件。代码块用 TypeScript 描述线形状，不表示仓库已有这些文件。所有实现与未来 Godot 客户端以本文件、`src/protocol` 守卫与 `protocol/fixtures/v1/*.json` 为准。中文只出现在服务端生成的日志文本；协议字段、枚举、错误码与键都是英文。

## 1. 传输、版本与封闭性

- v1 的唯一已实现物理传输是 WebSocket 文本帧，路径 `/ws`，每条文本帧是一个 UTF-8 JSON 对象。未来私有 stdio sidecar 可为 stdin/stdout NDJSON，复用完全相同的对象，不另造协议。
- 所有帧必须有整数 `v: 1` 与字符串 `t`。`hello` 是第一帧且只发一次；`hello` 前除接受握手外不处理 `start/answer/...`。连接关闭即结束本局，v1 无续玩。
- **v1 的所有对象都是封闭形状**：未知键、缺失必填键、错误类型、非有限数、`-0` 以外的负数使用错位、超长字符串/数组一律拒绝。可选键只能省略，不用 `undefined` 占位；`null` 只在本文明确写出的位置合法。实现用 `src/protocol` 手写 guard 做运行时校验，接收方不得把 JSON 断言成类型。
- **版本规则**：v1 冻结。对已有帧增加字段、改变字段含义、新增客户端必须理解的帧，都升 `v:2` 并在 `hello` 协商；v1 连接遇到 `v != 1` 回 `UNSUPPORTED_VERSION` 后关闭。只有双方更新后再换版本，不做降级兼容。新帧不能插入 v1 流。
- 所有 ID 为不透明 ASCII 字符串，匹配 `^[A-Za-z0-9_-]{1,64}$`；`optionId` 更短，匹配 `^[A-Za-z0-9_-]{1,32}$`。`requestId`、`optionId`、`gameId`、`connectionId` 均由服务端生成，`queryId` 由客户端生成。ID 只在下述作用域内有意义，不能跨会话猜测或复用。
- 数组上限按用途另列：手牌/候选/装备/座位/选择项各不超过游戏实际数量且 guard 硬上限 256；`targetSeats/selectedSeats/seats` 不超过 8 且不重复；字符串（除 token）不超过 1024 字符；token 1..128 字符；嵌套不超过 8 层。单个入站帧 UTF-8 字节数不超过 65536。

## 2. 共享只读 DTO

```ts
export type GameMode = '1v1' | 'identity5';
export type TimerPreset = 30 | 60 | 120 | 'unlimited';
export type SuitKey = 'spade' | 'club' | 'heart' | 'diamond' | 'nosuit' | 'nosuitRed' | 'nosuitBlack';
export type CardTypeKey = 'basic' | 'trick' | 'equip';
export type PhaseKey = 'roundStart' | 'start' | 'judge' | 'draw' | 'play' | 'discard' | 'finish' | 'notActive';
export type RoleKey = 'lord' | 'loyalist' | 'rebel' | 'renegade';
export type KingdomKey = 'wei' | 'shu' | 'wu' | 'qun';
export type EquipSlotKey = 'weapon' | 'armor' | 'offensiveHorse' | 'defensiveHorse';
export type LogKind = 'system' | 'turn' | 'phase' | 'draw' | 'use' | 'respond' | 'skill'
  | 'discard' | 'obtain' | 'equip' | 'damage' | 'heal' | 'judge' | 'dying' | 'death' | 'result' | 'info' | 'private';

export interface CardView {
  readonly id: number;             // 仅 Room 内展示；实体 >= 1，虚拟 < 0；不能作为回包句柄
  readonly objectName: string;     // 参照仓库 key，如 slash / jink / Crossbow
  readonly suit: SuitKey;
  readonly number: number;
  readonly type: CardTypeKey;
  readonly subcards?: readonly number[]; // 虚拟牌实体子牌 id，仅供展示/匹配已知牌
  readonly viewAsSkill?: string;   // 转化来源技能 key；铁索重铸/丈八等可为空
  readonly recast?: boolean;       // 连环重铸候选为 true
}

export interface LogEntry { readonly kind: LogKind; readonly text: string; }

type HintValue = string | number | boolean | null
  | { readonly kind: 'seat'; readonly seat: number }
  | { readonly kind: 'card'; readonly card: CardView }
  | readonly HintValue[]
  | { readonly [key: string]: HintValue };
export interface PromptHint { readonly [key: string]: HintValue; } // 空对象合法，不是 unknown 透传

export interface OfferedCard { readonly optionId: string; readonly card: CardView; }
export interface PlayCandidate {
  readonly optionId: string;
  readonly card: CardView;
  readonly requiresTargets: boolean; // 来自原候选 targets.length > 0；true 时原始目标是贪心提示，不是合法全集
  readonly minTargets: number;       // 原 minTargets ?? (requiresTargets ? 1 : 0)
}
export interface SeatRef { readonly seat: number; readonly name: string; readonly controller: 'human' | 'ai'; }
```

`CardView` 只允许白名单八键（`id/objectName/suit/number/type/subcards/viewAsSkill/recast`）。`ignoreDistance`、`nonCancelable`、`Room.cards` 包装面、`WrappedCard.flags`、对象引用不出现。`card.id` 是展示值；同一 Room 的负 id 有意义，跨会话/重开无意义，答案永远只交 `optionId`。

`PromptHint` 不是把引擎 `data?: unknown` 递归 JSON 化。`src/server/projection/hints.ts` 按 `(prompt kind, skill/reason)` 显式投影：只复制允许的原始键；`Player` 引用换 `{kind:'seat',seat}`，`Card` 引用换 `{kind:'card',card:CardView}`；数组/普通记录只由这些值和有限标量构成。`askForSkillInvoke.data`、`askForCards.data`、`askForChoice.data` 中未知技能、未知字段、函数、Map/Set、循环、引擎实例一律不进输出，缺省发 `{}`。允许的投影示例：拼点 `{skill,role,target:seatRef}`、火攻 `{target:seatRef,revealed:cardRef,suit,card:cardRef}`、英魂 `{target:seatRef,x}`、仁德/流离等受益者 `{beneficiary:seatRef}`；具体逐技能白名单由实现测试覆盖，但不改变原 AI 收到的 raw `data`（AI 不走网络）。隐藏牌面的 Card 只有本来就是该被问者决策输入/已公开的牌才可投影为 `cardRef`。

## 3. 客户端 → 服务端

```ts
export interface StartSetup {
  readonly mode: GameMode;
  readonly timer: TimerPreset;
  readonly seed?: number; // 可选，安全整数；引擎 Rng 按 >>> 0 归一。省略由服务端 node:crypto 生成
  readonly debug?: {
    readonly players?: 2 | 5 | 6 | 7 | 8; // 旧调试人数；生效人数 = debug.players ?? seatsForMode(mode)
    readonly seat?: number;                // 整数且 0 <= seat < 生效人数；保留旧调试座位能力
  };
}

export type ClientMessage =
  | { v: 1; t: 'hello'; client: { kind: 'web' | 'godot' | 'test'; version: string }; token: string }
  | { v: 1; t: 'start'; setup: StartSetup }
  | { v: 1; t: 'answer'; requestId: string; answer: Answer }
  | { v: 1; t: 'cancel'; requestId: string }
  | { v: 1; t: 'ack'; seq: number }
  | { v: 1; t: 'queryTargets'; queryId: string; requestId: string; optionId: string; selectedSeats: readonly number[] }
  | { v: 1; t: 'restart' }
  | { v: 1; t: 'leave' }
  | { v: 1; t: 'resume'; resumeToken: string }; // 仅为 v1 明确拒绝而列；从不发 resumeToken
```

- `hello.token` 是每服务进程启动生成的 256-bit 随机令牌。浏览器从同源启动 URL 的 `#token=` 片段读入并立即从地址栏移除，令牌不进查询串、日志、Referer 或静态资源；`Origin` 头在 WS 升级时校验，原生客户端可无 Origin 但仍必须提交正确令牌。失败为 `UNAUTHENTICATED` 并关闭。
- `start` 只在 `hello` 后且该连接无活动/已结束局时合法；有效人数：`debug.players ?? seatsForMode(mode)`。产品不展示 `debug`；旧调试 `players=2|5` 可由客户端规范化为 `mode`，6/7/8 用 `debug.players`。`timer` 只取四档；`seed` 必须 `Number.isSafeInteger`；`debug.seat` 必须整数在界内，非法回 `INVALID_SETUP` 且不改会话状态。
- `ack.seq` 是累计最高展示游标，1..当前已分配最大 seq。`seq <= 已确认值` 幂等无操作；超过已分配值回 `INVALID_ACK`。ack 不代表规则确认、不能提交答案、不能绕过超时。重启新局后游标不清零。
- `cancel` 仅对当前已释放、未结清且未到服务端 deadline 的 prompt 有效；立即以与该询问超时相同的权威 fallback 结清（`promptClosed.reason='cancelled'`）。未释放、已结清、过期或未知一律 `STALE_REQUEST`。有限档若处理 cancel 时 `clock.now() >= deadlineAt`，MUST 先按 `timeout` 结清再回 `STALE_REQUEST`，不得改记 cancelled。`failure` 不自动转成 cancel。
- `queryTargets` 仅对当前已释放的 `play/use-card` prompt 且其 `optionId` 为 `requiresTargets:true` 的候选有效。`selectedSeats` 按已选顺序必须是合法前缀；服务端从当前 Room 以 `canSelectTarget` 逐座校验并叠加 prompt 的 `allowedTargetSeats` 白名单，返回所有还能紧接着加入的座位，不回传或改写任何规则状态。它不消耗 seq、不设/重置计时、不改变已选。
- `restart` 仅在收到 `gameOver`、旧局 `finished` 且未被 TTL 清理后有效；保留相同 setup/时限/显式种子标志，服务端生成新局并回新 `started`。旧局进行中回 `NOT_FINISHED`。
- `leave` 立即取消并释放当前局，回 `bye{reason:'left'}` 后正常关闭；没有局也可礼貌回 `bye`。连接直接关闭不需要先发 `leave`。
- `resume` 在 v1 永远回 `RESUME_UNSUPPORTED`（非致命，但会话保持原规则；客户端应关闭/重开）。服务端从不发 `resumable:true` 或 resumeToken。该保留名不是续玩功能。

## 4. 服务端 → 客户端与顺序

```ts
export type PromptTimer =
  | { readonly mode: 'finite'; readonly timeoutMs: 30000 | 60000 | 120000 }
  | { readonly mode: 'unlimited' };

export type ServerMessage =
  | { v: 1; t: 'hello'; protocol: 1; serverVersion: string; connectionId: string; resumable: false }
  | { v: 1; t: 'started'; seq: number; gameId: string; viewerSeat: number;
      setup: { mode: GameMode; timer: TimerPreset; seatCount: number; seed: number; explicitSeed: boolean };
      players: readonly SeatRef[] }
  | { v: 1; t: 'event'; seq: number; event: GameEvent }
  | { v: 1; t: 'log'; seq: number; entries: readonly LogEntry[] } // 非空
  | { v: 1; t: 'prompt'; seq: number; requestId: string; prompt: PromptBody; timer: PromptTimer }
  | { v: 1; t: 'promptClosed'; seq: number; requestId: string; reason: 'answered' | 'timeout' | 'cancelled' }
  | { v: 1; t: 'targets'; queryId: string; requestId: string; optionId: string; legalSeats: readonly number[] }
  | { v: 1; t: 'gameOver'; seq: number; outcome: OutcomeView }
  | { v: 1; t: 'error'; code: ErrorCode; message: string; ref?: ErrorRef }
  | { v: 1; t: 'bye'; reason: ByeReason; message?: string };
```

- `hello`、`targets`、`error`、`bye` 是连接/请求相关帧，不占展示 seq。其余全部带该连接单调递增整数 `seq`，第一帧 `started` 开始，跨 `restart` 不清零。`seq` 分配在服务端入队当刻串行；出站按分配顺序发送。`requestId` 同样每连接递增不复用，跨重开不清零，例如 `p1,p2...`。
- `started` 是初始自举：实际 `viewerSeat`、生效 `seatCount`、`seed`、是否显式种子、座位名与人机归属。它在选将前发出，因此不含身份/武将/手牌；首个 prompt 可以是 `choice` 的 `general-selection`。真正的牌桌状态从 `game-started` 事件开始；客户端在此之前不得假设有手牌或已公开身份。
- 每个非询问、非 `AiThinking` 的可见引擎通知产生**一个** `event`（`GameOver` 用 `gameOver` 替代）。`event.event` 必含一份**当刻新构造的完整 `ViewerState`**；客户端整体替换权威视图，不拿事件增量重算规则。该通知经共享 `logEntries` 得到非空日志时，紧接分配下一个 seq 发一个 `log`。所以一次通知通常是 `seq=n event`、`seq=n+1 log`。`prompt` 与 `promptClosed` 也各占一个 seq。
- `started` 之后、`GameStart` 之前（选将阶段）只发 `prompt/promptClosed`，不发 `event/log`，防止提前投影尚未公开的身份。`GameStart` 发 `game-started`（带完整初始状态）与对应日志。`GameOver` 发 `gameOver`（带全员身份揭晓结果）及最后日志，不发普通 event。
- `answer` 被接受时先原子结清并分配 `promptClosed(seq, reason='answered')`，再让引擎继续产生后续 event/log/prompt；超时为 `reason='timeout'`；显式取消为 `cancelled`。断线时没有收件人，不发送 closed。客户端以 `promptClosed` 清除界面，不靠下一条通知猜。
- `prompt` 只在释放时分配 seq。内部 `dependsOnSeq = 询问产生时 Channel 最后已分配 seq`；当 `ack` 水位首次达到它时才发 `prompt` 并启动截止时间，`seq = 下一个`。释放前不计时、拒绝答案。有限档 timer 给显示总时长；客户端用本地单调时钟自收到时刻显示，服务端 deadline 才是权威。`unlimited` 无 timer handle、永不自动作答。
- `error.code` 为稳定契约，`message` 只供诊断且不保证本地化，不含令牌/隐藏牌面。`ref` 最多含 `command`（`start|answer|cancel|ack|queryTargets|restart|leave|resume`）、`requestId`、`queryId`。

```ts
export type ErrorCode =
  | 'UNSUPPORTED_VERSION' | 'UNAUTHENTICATED' | 'INVALID_MESSAGE'
  | 'INVALID_SETUP' | 'ALREADY_STARTED' | 'NOT_STARTED' | 'NOT_FINISHED'
  | 'INVALID_ANSWER' | 'STALE_REQUEST' | 'INVALID_QUERY' | 'INVALID_ACK'
  | 'RESUME_UNSUPPORTED' | 'SESSION_LIMIT' | 'PAYLOAD_TOO_LARGE'
  | 'SLOW_CONSUMER' | 'INTERNAL';
export type ByeReason = 'left' | 'finished-expired' | 'idle-expired' | 'slow-consumer' | 'server-shutdown' | 'protocol-error';
```

非法答案分两类：形状/枚举不合法、选项不属于当前 prompt、数量/重复/目标不合法、forced 选牌交 `pass` 等为 `INVALID_ANSWER`，**prompt 保持活动、计时不重置**；未知/未释放/已结清/已超时/已取消的 requestId（含重复答案、迟到答案）为 `STALE_REQUEST`。服务端只把通过校验并映射回权威对象的答案 resolve 给引擎；引擎内部校验仍保留为第二道断言，不得靠捕获引擎异常让非法答案变成托管。

## 5. 11 类 prompt 与答案

`Agent` 的 11 个方法每个有独立 prompt kind；`askForUseCard` 与 `askForPlayAction` 虽共用原 `UseCardAsked` 通知，协议必须分开，因为只有后者带主动技能。每个 prompt 只发给被问的人类座位（`seat === viewerSeat`），`optionId` 是服务端为该 prompt 当场分配、绑定 requestId 的句柄。

```ts
export interface PromptBodyBase { readonly kind: string; readonly seat: number; }

export interface PlayPrompt extends PromptBodyBase {
  readonly kind: 'play';
  readonly candidates: readonly PlayCandidate[];
  readonly activeSkills: readonly { readonly skill: string }[];
  readonly purpose?: 'collateral' | 'blade' | 'luanwu';
  readonly subjectSeat?: number;
  readonly allowedTargetSeats?: readonly number[];
}
export interface UseCardPrompt extends PromptBodyBase {
  readonly kind: 'use-card';
  readonly candidates: readonly PlayCandidate[];
  readonly purpose?: 'collateral' | 'blade' | 'luanwu';
  readonly subjectSeat?: number;
  readonly allowedTargetSeats?: readonly number[];
}
export interface RespondContextView {
  readonly kind: 'rescue' | 'nullify' | 'liege' | 'tribute' | 'retrial';
  readonly targetSeat?: number;
  readonly card?: CardView;
  readonly fromSeat?: number;
  readonly skill?: string;
  readonly judgePattern?: string;
  readonly judgeGood?: boolean;
  readonly judgeReason?: string;
  readonly judgeRelatedSeat?: number;
}
export interface RespondCardPrompt extends PromptBodyBase {
  readonly kind: 'respond-card';
  readonly options: readonly OfferedCard[];
  readonly method: 'use' | 'response';
  readonly pattern: string;
  readonly promptKey: string;
  readonly fromSeat?: number;
  readonly againstCard?: CardView;
  readonly context?: RespondContextView;
}
export interface SelectCardsPrompt extends PromptBodyBase {
  readonly kind: 'select-cards';
  readonly reason: string;
  readonly options: readonly OfferedCard[];
  readonly min: number;
  readonly max: number;
  readonly purpose?: 'cost' | 'pick' | 'give';
  readonly forced: boolean;
  readonly hint: PromptHint;
}
export interface DiscardPrompt extends PromptBodyBase {
  readonly kind: 'discard';
  readonly options: readonly OfferedCard[];
  readonly count: number;
  readonly reason?: string;
  readonly purpose?: 'viewAs';
  readonly asCard?: string;
  readonly allowCancel: boolean;
}
export interface ChoicePrompt extends PromptBodyBase {
  readonly kind: 'choice';
  readonly skill: string;
  readonly choices: readonly string[];
  readonly hint: PromptHint;
}
export interface ChoosePlayerPrompt extends PromptBodyBase {
  readonly kind: 'choose-player';
  readonly candidateSeats: readonly number[];
  readonly reason: string;
}
export interface ChoosePlayersPrompt extends PromptBodyBase {
  readonly kind: 'choose-players';
  readonly candidateSeats: readonly number[];
  readonly min: number;
  readonly max: number;
  readonly reason: string;
}
export interface InvokeSkillPrompt extends PromptBodyBase {
  readonly kind: 'invoke-skill';
  readonly skill: string;
  readonly hint: PromptHint;
}
export interface ChooseCardPrompt extends PromptBodyBase {
  readonly kind: 'choose-card';
  readonly targetSeat: number;
  readonly options: readonly OfferedCard[]; // 原 req.visible，仅公开可见牌
  readonly handCount: number;
  readonly reason: string;
}
export interface GuanxingPrompt extends PromptBodyBase {
  readonly kind: 'guanxing';
  readonly cards: readonly OfferedCard[]; // 原牌堆顶顺序，仅观星者本人可见
  readonly reason: 'guanxing';
}

export type PromptBody = PlayPrompt | UseCardPrompt | RespondCardPrompt | SelectCardsPrompt
  | DiscardPrompt | ChoicePrompt | ChoosePlayerPrompt | ChoosePlayersPrompt
  | InvokeSkillPrompt | ChooseCardPrompt | GuanxingPrompt;

export type Answer =
  | { readonly kind: 'pass' }
  | { readonly kind: 'skill'; readonly skill: string }
  | { readonly kind: 'use'; readonly optionId: string; readonly targetSeats: readonly number[] }
  | { readonly kind: 'card'; readonly optionId: string }
  | { readonly kind: 'cards'; readonly optionIds: readonly string[] }
  | { readonly kind: 'choice'; readonly value: string }
  | { readonly kind: 'seat'; readonly seat: number }
  | { readonly kind: 'seats'; readonly seats: readonly number[] }
  | { readonly kind: 'invoke'; readonly value: boolean }
  | { readonly kind: 'hidden-hand' }
  | { readonly kind: 'guanxing'; readonly top: readonly string[]; readonly bottom: readonly string[] };
```

| Agent 方法 | prompt kind | 请求字段投影 | 合法 `answer.answer` 与语义 |
|---|---|---|---|
| `askForPlayAction` | `play` | `req.candidates` 每项包 `optionId/CardView/requiresTargets/minTargets`；`activeSkills` 原样 key；`purpose/subjectSeat/allowedTargetSeats` 白名单投影 | `{kind:'pass'}`→`null`；`{kind:'skill',skill}` 必须在 `activeSkills`；`{kind:'use',optionId,targetSeats}`→原 `{card,targets}` |
| `askForUseCard` | `use-card` | 同上但没有 `activeSkills`；`purpose` 仅 `collateral|blade|luanwu`，`subjectSeat`、`allowedTargetSeats` 可选 | `pass`→`null`；`use` 同上，不能发 `skill` |
| `askForCard` | `respond-card` | `candidates→options`；`method/pattern/prompt` 为 `method/pattern/promptKey`；`from/against/context` 引用换 seat/CardView，`context.kind` 与 judge 字段白名单照 `RespondContextView` | `pass`→`null`；`{kind:'card',optionId}`→该候选原 `Card` 实例 |
| `askForCards` | `select-cards` | `reason/candidates→options/min/max/purpose?/forced:boolean/data→hint` | `pass`→`null`（仅 `forced:false` 合法）；`{kind:'cards',optionIds}` 唯一且在候选、数量 `min..max`（`min` 可为 0）；映射回原 `Card[]` |
| `askForDiscard` | `discard` | `count/candidates→options/reason?/purpose?/asCard?/allowCancel:boolean` | 只有 `{kind:'cards',optionIds}`：唯一且在候选；`allowCancel:true` 时允许 `[]`，否则恰好 `count` 张；映射回 `Card[]`，永不回 `null` |
| `askForChoice` | `choice` | `skill/choices/data→hint`；`choices` 保持原顺序/值 | `{kind:'choice',value}` 必须等于 `choices` 中一项 |
| `askForPlayerChosen` | `choose-player` | `candidates→candidateSeats/reason` | `pass`→`null`；`{kind:'seat',seat}` 必须在候选；映射回原 `Player` |
| `askForPlayersChosen` | `choose-players` | `candidates→candidateSeats/min/max/reason` | `pass`→`null`；`{kind:'seats',seats}` 唯一且在候选、长度 `min..max`（0 长度是否合法由 min 决定）；`[]` 与 `pass` 语义不同 |
| `askForSkillInvoke` | `invoke-skill` | `skill/data→hint` | `{kind:'invoke',value:boolean}`；`false`→`false`，不是 `null`；无 pass 形状 |
| `askForCardChosen` | `choose-card` | `target.seat→targetSeat`；`visible→options`；`handCount/reason` | `{kind:'card',optionId}`→该可见牌；`{kind:'hidden-hand'}`→`null`（仅 `handCount>0`；引擎自行 `room.rng.pick` 取暗手牌）；永不当成取消 |
| `askForGuanxing` | `guanxing` | `cards→cards`（保持顶到底顺序）；`reason` | `pass`→`null`（保持原顺序全置顶）；`{kind:'guanxing',top,bottom}` 的 id 合并必须是全部 `cards` 的 `optionId` 不重不漏排列，top/bottom 各自顺序有意义；服务端映射回本次 `req.cards` 的原 `Card` 实例 |

统一规则：

- `{kind:'use'}` 的目标校验：`targetSeats` 无重复、全部映射为权威 `Player`；候选须 `requiresTargets`；需要目标的候选至少 `minTargets` 个，不需要目标的必须为空；若 prompt 有 `allowedTargetSeats`，每个目标必须在其中；从空已选开始按序对每个目标调用 `canSelectTarget(room, asker, card, selectedSoFar, target)`，全部为真才接受。`queryTargets.selectedSeats` 同样按此前缀校验，返回未选且加入后仍合法的座位（有白名单时先过滤）。客户端只做按钮态预校验，不实现目标规则。
- `PlayCandidate.targets` 的贪心原值不直接暴露；`requiresTargets` 只说明要选目标。单目标牌全部合法目标由 `queryTargets` 用 `selectedSeats:[]` 得到，不能假设只有贪心第一人。
- 所有答案只含 `optionId`、技能 key、choice 字符串、seat 或布尔，不含引擎对象/牌面字段。服务端按当前 pending 的请求级 map 找回权威 `Card[]/Card/Player[]/Player`；观星必须用本次 `req.cards` 对象重建 `{top,bottom}`。旧 prompt 的 optionId 即使 id 数值仍留在 `room.cards` 也因 requestId 不匹配而 `STALE_REQUEST`。
- `askForUseCard` 的 `from` 或 `context.fromSeat` 等只是展示引用；`fromSeat` 与 `againstCard` 是公开使用来源。候选永远仅来自引擎已给该玩家的 `candidates/visible/cards`，服务端不得额外列出其未拥有的牌。
- `invoke-skill.hint` 对同一技能在原 `HumanAgent` 超时表无须数据；协议仍携带投影提示供客户端保持原提示文字/手感，但任何客户端忽略 `hint` 也必须能按 kind/options/skill 正确应答。

### 5.1 超时与显式取消的权威 fallback

`src/shared/timeout-policy.ts` 是唯一表；`RemoteHumanAgent` 的超时和 `cancel`、旧 Web `HumanAgent` 的定时器都调用它（返回引擎原类型，不是 DTO）。`forcedFallback`、`fallbackCardValue` 原实现原样迁入，不得另写近似排序。

| prompt kind（原方法） | fallback 引擎值 |
|---|---|
| `play`（`askForPlayAction`） | `null` |
| `use-card`（`askForUseCard`） | `null` |
| `respond-card`（`askForCard`） | `null` |
| `select-cards`（`askForCards`） | `req.forced ? forcedFallback(req) : null`；拼点取最大点数并同点取低留牌值，其他 forced 取留牌价值最低者，稳定破平 |
| `discard`（`askForDiscard`） | `req.allowCancel ? [] : req.candidates.slice(0, req.count)` |
| `choice`（`askForChoice`） | `req.skill==='yinghun' && req.choices.includes('d1tx') ? 'd1tx' : (req.choices[0] ?? '')` |
| `choose-player`（`askForPlayerChosen`） | `null` |
| `choose-players`（`askForPlayersChosen`） | `req.candidates.slice(0, Math.max(0, req.min))` |
| `invoke-skill`（`askForSkillInvoke`） | `false` |
| `choose-card`（`askForCardChosen`） | `req.visible[0] ?? null`；`null` 是有手牌时的暗手牌语义，不是放弃 |
| `guanxing`（`askForGuanxing`） | `null`（保持原顺序全置顶） |

显式 `answer {kind:'pass'}` 不等于超时：`pass` 只对表中允许 pass 的 kind 合法并按该 kind 映射 `null`；`forced` 选牌发 `pass` 是 `INVALID_ANSWER`，用户要放弃本步用 `cancel` 才得到表里的 `forcedFallback`。`cancel` 的 fallback 可以是非空牌组，此时 `promptClosed.reason` 仍是 `cancelled`。`unlimited` 不启动计时，唯一自动结清来源是用户 `answer/cancel`、leave、断线、进程退出。

**有限档的权威到期判定**：释放时服务端记 `deadlineAt = Clock.now() + timeoutMs`。处理 `answer/cancel` 时若 `Clock.now() >= deadlineAt`（含等号），服务端 MUST 先以该询问的 timeout fallback 结清并分配 `promptClosed{reason:'timeout'}`，随后对这条入站消息回 `STALE_REQUEST`；即使事件循环使 Scheduler 的到期回调尚未运行，也不能接受已到期答案。仅当 `now < deadlineAt` 时有效答案可先结清 answered，并清除不再生效的 timer；无效答案不结清也不延长期限。Scheduler 到点仍以只结清一次的方式兜底。客户端本地时钟/倒计时与自报「未超时」不参与此判定。

## 6. 权威视图、归一事件与终局

```ts
export interface PlayerView {
  readonly seat: number;
  readonly name: string;
  readonly controller: 'human' | 'ai';
  readonly generalId: string | null;
  readonly kingdom: KingdomKey | null;
  readonly hp: number;
  readonly maxHp: number;
  readonly alive: boolean;
  readonly dying: boolean;
  readonly faceDown: boolean;
  readonly chained: boolean;
  readonly phase: PhaseKey;
  readonly handCount: number;
  readonly equips: readonly { readonly slot: EquipSlotKey; readonly card: CardView }[]; // 固定槽位序
  readonly judgeZone: readonly CardView[]; // 只有判定区的虚拟/真实牌，无保留区实体牌
  readonly buqu: readonly CardView[];
  readonly role: RoleKey | null; // 见下方可见性；不可见时必须是 null，不是占位真值
  readonly isLord: boolean;
}
export interface ViewerState {
  readonly turnSeat: number | null; // Outbox 追踪 TurnStart/TurnEnd；开局首回合前 null
  readonly players: readonly PlayerView[]; // 按 seat 升序，每座一个
  readonly hand: readonly CardView[]; // 仅 viewer 自己的手牌，保持手牌顺序；其他座位不在这里出现
}

export interface OutcomeView {
  readonly winnerSeats: readonly number[];
  readonly revealedRoles: readonly { readonly seat: number; readonly role: RoleKey }[]; // 全员，按 seat
  readonly turn?: number;
}

export type GameEvent =
  | { readonly kind: 'game-started'; readonly state: ViewerState }
  | { readonly kind: 'turn-started'; readonly seat: number; readonly extra: boolean; readonly turn?: number; readonly state: ViewerState }
  | { readonly kind: 'turn-ended'; readonly seat: number; readonly extra: boolean; readonly state: ViewerState }
  | { readonly kind: 'phase-changed'; readonly seat: number; readonly phase: PhaseKey; readonly skipped: boolean; readonly state: ViewerState }
  | { readonly kind: 'cards-revealed'; readonly cards: readonly CardView[]; readonly bySeat?: number; readonly reason?: string; readonly state: ViewerState }
  | { readonly kind: 'grace-picked'; readonly seat: number; readonly card: CardView; readonly state: ViewerState }
  | { readonly kind: 'grace-finished'; readonly state: ViewerState }
  | { readonly kind: 'card-used'; readonly seat: number; readonly card: CardView; readonly targetSeats: readonly number[]; readonly state: ViewerState }
  | { readonly kind: 'card-responded'; readonly seat: number; readonly card: CardView; readonly fromSeat?: number; readonly state: ViewerState }
  | { readonly kind: 'damage'; readonly seat: number; readonly amount: number; readonly fromSeat?: number; readonly card?: CardView; readonly state: ViewerState }
  | { readonly kind: 'damage-prevented'; readonly seat: number; readonly state: ViewerState }
  | { readonly kind: 'hp-recovered'; readonly seat: number; readonly amount: number; readonly state: ViewerState }
  | { readonly kind: 'hp-lost'; readonly seat: number; readonly amount: number; readonly state: ViewerState }
  | { readonly kind: 'dying-entered'; readonly seat: number; readonly state: ViewerState }
  | { readonly kind: 'dying-resolved'; readonly seat: number; readonly state: ViewerState }
  | { readonly kind: 'judge-finished'; readonly seat: number; readonly card: CardView; readonly good: boolean; readonly reason?: string; readonly pattern?: string; readonly effectiveSuit?: SuitKey; readonly state: ViewerState }
  | { readonly kind: 'died'; readonly seat: number; readonly state: ViewerState }
  | { readonly kind: 'turned-over'; readonly seat: number; readonly faceDown: boolean; readonly state: ViewerState }
  | { readonly kind: 'chained'; readonly seat: number; readonly chained: boolean; readonly reason?: string; readonly state: ViewerState }
  | { readonly kind: 'skill-used'; readonly seat: number; readonly skill: string; readonly state: ViewerState }
  | { readonly kind: 'pindian'; readonly skill: string; readonly initiatorSeat: number; readonly targetSeat: number; readonly initiatorCard: CardView; readonly targetCard: CardView; readonly winnerSeat: number | null; readonly state: ViewerState }
  | { readonly kind: 'state-changed'; readonly state: ViewerState };
```

`ViewerState` 是从权威 `Room/Player` 当刻同步读出的新普通对象，不是 live view、不是 `Room` 子集、更不是 `JSON.stringify(room)`。它只有 3 个顶层字段；`PlayerView` 不含 `skills/history/cardLimitation/agent/room/skip` 等；`hand` 永远只有观察者自己的牌。`role` 可见性：主公身份公开；观察者自己的身份可见；已经阵亡者的身份公开；其余为 `null`。`gameOver.outcome.revealedRoles` 终局公开全部座位身份。`judgeZone` 可含虚拟延时锦囊 `CardView` 及其 `subcards` id，但绝不把 `virtualDelayedReserve` 单独当牌区发出；`drawPile`、`discardPileCards` 内部次序/尚未翻开的牌、`rng`、AI 字段、其他人类 prompt 不在任何 DTO 中。五谷展示状态不塞进 `ViewerState`：`cards-revealed(reason='amazing_grace')` 给出公开牌池，`grace-picked`/`grace-finished` 更新，客户端保留 phase42 的展示归约；提示与最终发放以 `choose-card`、`cardsObtained` 对应 state 和日志为准。

原始 47 个 `Notify` 的固定归一路由（`OutboxPresenter` 实现，测试逐类覆盖）：

| 原始通知 | 服务端输出 |
|---|---|
| `CardAsked/UseCardAsked/DiscardAsked/SelectCardsAsked/ChoiceAsked/PlayerChosenAsked/PlayersChosenAsked/SkillInvokeAsked/CardChosenAsked/GuanxingAsked` | 不广播、不写日志、不进 state；仅 `RemoteHumanAgent` 对被问人类生成对应 `prompt`，AI 的被问通知完全内部处理 |
| `AiThinking` | 丢弃；`AiAgent({delayMs:0})` 仍会发，但不占 seq、不下发、不产生日志或等待 |
| `GameStart` 之前的其他通知 | 丢弃 event/log，等待 `GameStart` 一次自举；选将 prompt 照常走 |
| `GameStart` | `game-started`（`state=projectViewer` 初始全表）+ 日志 |
| `GameOver` | `gameOver` + `OutcomeView`，再发终局日志；不发普通 event |
| `TurnStart/TurnEnd/PhaseChanged/PhaseSkipped` | `turn-started` / `turn-ended` / `phase-changed`（跳过时 `skipped:true`） |
| `CardsRevealed/AmazingGracePicked/AmazingGraceFinished` | `cards-revealed` / `grace-picked` / `grace-finished` |
| `CardUsed` / `CardResponded` | `card-used` / `card-responded`；公开牌面含虚拟子牌 id，不含原始 payload 的 Player/额外内部字段 |
| `DamageTaken/DamagePrevented/HpRecovered/HpLost` | `damage` / `damage-prevented` / `hp-recovered` / `hp-lost` |
| `DyingEntered/DyingResolved/JudgeFinished/Died` | `dying-entered` / `dying-resolved` / `judge-finished` / `died` |
| `TurnedOver/Chained/Pindian/SkillUsed` | `turned-over` / `chained` / `pindian` / `skill-used`；`SkillUsed.detail` 永不下发，只由日志/state 表达结果 |
| `CardsDrawn/CardsObtained/CardsDiscarded/PoolLeftover/EquipChanged/DelayedTrickPlaced/DelayedTrickMoved/DelayedTrickCleared/Nullified/CardDeclined/UseCardDeclined/ChoiceMade/SkillDeclined` | `state-changed`（完整新 `ViewerState`）+ 共享日志；不转发 raw payload。抽牌等是否写牌面由服务端日志脱敏和 state 可见性决定 |

`gameOver` 的 `winnerSeats` 来自 `Room` 的胜方 `Player[]` 换座位（可以是已阵亡胜方）；`revealedRoles` 每个座位一项；`turn` 有则带。终局结果不靠客户端从角色猜。

## 7. 日志

`log` 的 `entries` 是共享纯函数 `logEntries(type, payload, { human: 观察者权威 Player })` 的结果，保持现有 `LogEntry {kind,text}` 与 phase23 严格出牌日志口径。服务端只为真实人类观察者生成一次；客户端只做 `textContent` 渲染、拼接/复制/导出，不接收 raw `Notify` 去重新格式化或裁剪。日志可以写公开的牌名/花色点数/身份揭晓；对 AI 的摸牌/获得牌、对手暗手牌、观星顶/底只写张数或「一张手牌」，与原口径逐条一致，现有 `tests/web-logic.test.ts` 与所有叙事测试继续作为回归。日志帧是展示事实，通用规则/AI 不读它。服务端诊断输出走 stderr，只写会话 ID/错误码/阶段，不含 token、手牌、请求 raw payload。

## 8. 校验、fixtures 与验收锚点

- `protocol/fixtures/v1/` 至少提供：`hello/start/ack/error`；11 类 prompt 各一份合法样例（含虚拟转化负 id、连环同子牌两种意图、丈八多源候选、借刀/乱舞目标白名单、观星私有顶牌、五谷公共 `choose-card`），覆盖合法 answer 与典型非法 answer；`started/event(state)/log/promptClosed/gameOver/bye/targets`。fixture 是语言无关 JSON，Web（phase46）、Godot、协议守卫测试共用，不引用 TS/engine 类。
- 测试从 fixture 读入过 `parseServerMessage`/`parseClientMessage`，再断言 guard 对未知字段、错版本、缺字段、错 `v`、重复 optionId、超上限数组、非法 optionId/seat、额外 `card` 对象等拒绝；协议类型编译期穷举 union 的 kind，运行时仍由 guard 决定。
- 边界验收：11 个 prompt kind 在真实引擎全流程至少各出现一次，字段与 `Agent` 实际请求逐项对照；答案只能经 requestId 的候选表映射；`guanxing` 返回对象是原卡实例；超时/取消表逐行与旧 `HumanAgent` fake-timer 测试结果一致；`queryTargets` 对单目标贪心候选返回全部合法座位、对乱武只返回白名单；任何 wire JSON 不含禁止字段。
