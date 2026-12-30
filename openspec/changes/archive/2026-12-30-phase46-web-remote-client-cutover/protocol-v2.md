# 协议 v2 规范附录（phase46）

基线是 phase45 已归档协议 v1。本附录只定义 v2 相对 v1 的变化；未写的帧、字段、答案、错误码、`ack`/deadline、投影白名单与日志口径沿用 v1。实现完成后 `src/protocol`、`protocol/fixtures/v2/*.json` 与主 spec 是事实源；现在尚未实现。

## 1. 版本决定

- v1 主 spec 明文规定「对已有帧增加字段、改变含义或新增必须理解的帧必须升 v2」。本阶段需要新增必读的展示与结构化字段，因此不向 v1 偷加字段，也不让同一服务端长期协商两版。
- 产品服务端、Web、测试 bot 与 fixtures 全部使用 `v:2`；`hello.protocol` 与 `PROTOCOL_VERSION` 为 `2`。v1 解析器、fixtures 与 phase45 测试证据作为冻结历史保留在归档，不是产品可连接协议。v1 帧收到 `UNSUPPORTED_VERSION`，不做降级、双发或字段忽略。
- 所有客户端帧仍为 `hello/start/answer/cancel/ack/queryTargets/restart/leave/resume`；answer 的 11 种形状不变。所有服务端帧类型不变，仍封闭形状。没有 `resume` 实现，没有新传输。

## 2. 卡片与观察者视图

```ts
interface SubcardView {
  readonly id: number;
  readonly objectName: string;
  readonly suit: SuitKey;
  readonly number: number;
  readonly type: CardTypeKey;
}

interface CardView {
  // v1 八键不变；虚拟牌有子牌时，subcardViews 与 subcards 同长同序
  readonly subcardViews?: readonly SubcardView[];
}

interface PlayerView {
  // v1 全部字段不变
  readonly distanceFromViewer?: number; // 仅观察者以外且存活的座位给；本人的距离不出现
}

interface ViewerState {
  readonly turnSeat: number | null;
  readonly players: readonly PlayerView[];
  readonly hand: readonly CardView[];
  readonly viewerAttackRange?: number; // 有观察者 Players 的已开局状态给
}
```

- `subcardViews` 是展示用实体牌面，不是可回包对象。服务端从权威 `Room.getCard(subcardId)` 或公开 `CardUsed.subcards` 投影白名单五键；观星/对手手牌/牌堆等未公开子牌绝不出现在这里。它解决虚拟延时锦囊判定区图标与中央出牌区回退子牌卡图；旧 Web 的 `room.getCard(...)` 直接删除。
- `distanceFromViewer` 与 `viewerAttackRange` 由服务端调用引擎已有的 `distanceTo/attackRange` 计算，客户端不读装备重算。前者只在座位存活且非本人时出现，后者只在可开局后的 GameStart 状态出现；两者都是非秘密派生值，缺失时客户端不显示距离 tooltip。

## 3. 驱动回放与五谷批次的事件

v2 的 `state-changed` 必须带 `motion`；其余事件 kind 与字段不变，仅 `judge-finished` 增必填 `verdict`。

```ts
type StateChangeMotion =
  | 'cards-drawn' | 'cards-discarded' | 'cards-obtained' | 'grace-distribution'
  | 'equip-changed' | 'delayed-trick-placed' | 'delayed-trick-moved' | 'delayed-trick-cleared'
  | 'nullified' | 'choice-made' | 'card-declined' | 'use-card-declined' | 'skill-declined';

// 仅列变化后的成员
| { readonly kind: 'state-changed'; readonly motion: StateChangeMotion; readonly state: ViewerState }
| { readonly kind: 'judge-finished'; /* v1 字段 */ readonly verdict: string; readonly state: ViewerState }
```

- 映射按原 `Notify` 一一固定：`CardsDrawn→cards-drawn`、`CardsDiscarded→cards-discarded`、`CardsObtained(skill!=='amazing_grace')→cards-obtained`、`CardsObtained(skill==='amazing_grace')` 与 `PoolLeftover→grace-distribution`、`EquipChanged→equip-changed`、`DelayedTrickPlaced→delayed-trick-placed`、`DelayedTrickMoved→delayed-trick-moved`、`DelayedTrickCleared→delayed-trick-cleared`、`Nullified→nullified`、`ChoiceMade→choice-made`、`CardDeclined→card-declined`、`UseCardDeclined→use-card-declined`、`SkillDeclined→skill-declined`。路由表必须穷举 47 个已知通知；未知或未来新增通知不得伪装成某个既有 motion，应使服务端投影测试失败并显式增枚举/升版。
- `verdict` 复用共享 `describeJudge` 的完整结论文本（不含「谁 判定：」前缀）。客户端显示 `${seatName} 判定：${verdict}`；日志仍独立由 `logEntries` 生成，不改旧断言。
- Web 节拍只读 `event.kind/motion`：原属性表逐值保留，`grace-distribution` 无独立停留且批次内不逐张重绘，等 `grace-finished` 一次呈现；`cards-revealed(reason='amazing_grace')` 仍用专属 600/260ms。`log` 文本可更新旧 `ANNOUNCE` 字幕，但动画种类不再靠猜文本。

## 4. 服务端生成的提示展示

所有 11 种 `PromptBody` 共有必填 `view`；服务端在 `src/server/presentation/prompt-view.ts` 产生，客户端不运行规则措辞分支。

```ts
interface PromptBanner { readonly text: string; readonly tone: 'act' | 'danger'; }
interface PromptChoiceLabel { readonly value: string; readonly label: string; }
interface PromptView {
  readonly banner: PromptBanner;       // 完整中文条幅正文，不含会动态变化的剩余秒数
  readonly cancelAllowed: boolean;     // false: choice/choose-card/forced select-cards；UI 禁用取消
  readonly singleClick: boolean;       // 仅 select-cards min=max=1 且非 pindian/huoji-reveal，或 discard purpose=viewAs 且 count=1
  readonly panelTitle?: string;        // 选择面板标题：general-selection「选择你的武将」/其他 choice「请选择」/choose-card「选一张牌」
  readonly choiceLabels?: readonly PromptChoiceLabel[]; // 仅 choice，按 choices 原序同长，value 对齐
}

interface PromptBodyBase { readonly kind: PromptKind; readonly seat: number; readonly view: PromptView; }

interface ViewAsPlanView {
  readonly skill: string;                  // card.viewAsSkill；丈八显式 'Spear'，不再靠负 id/牌名猜
  readonly intent: 'use' | 'recast';
  readonly sourceCardIds: readonly number[]; // 实际要消耗的实体手牌/装备牌 id，与 card.subcards 同序
}
interface PlayCandidate {
  readonly optionId: string;
  readonly card: CardView;
  readonly requiresTargets: boolean;
  readonly minTargets: number;
  readonly viewAs?: ViewAsPlanView;        // 仅引擎真实给出的虚拟转化候选有
}
interface PlayPrompt extends PromptBodyBase {
  readonly kind: 'play';
  readonly candidates: readonly PlayCandidate[];
  readonly activeSkills: readonly { readonly skill: string; readonly label: string }[]; // label 服务端查静态目录
  // 其余 v1 字段不变
}
```

- `view.banner` 是发给人类那一条询问的中文意图/操作说明，替代旧 `src/web/request.ts askText` 的 `mine=true` 分支。规则事实仍来自 prompt 字段：服务端只把已经投影给该人类的请求翻译成文本，不读隐藏手牌、牌堆或 AI 内部数据，不把 raw `data` 放入 DTO。未知技能/未知 reason 用已有目录名或原 key 的通用中文句，绝不 `undefined` 或泄露对象。
- `panelTitle/choiceLabels/singleClick/cancelAllowed` 是跨客户端一致的交互政策，不是规则判据。服务端仍独立校验所有 answer；`singleClick` 只说明点一张即可提交，不使非法牌合法。`cancelAllowed=false` 时 UI 不发取消；协议 `cancel` 的权威 fallback 规则仍按 v1，不因为按钮禁用而改变。
- `viewAs` 从引擎候选投影，不新造候选：仅当引擎候选是负 id 虚拟牌、子牌非空不重复、能归因 `viewAsSkill` 或丈八时出现。`sourceCardIds` 是仅属于该观察者自己的手牌/装备，安全。`activeSkills.label` 来自静态技能目录，找不到回退 key。
- `hints` 继续是结构化白名单，服务端叙事只读投影后的 prompt/hints/玩家公开名。补齐旧 `askText` 与选项标签实际依赖的字段：`select-cards.hint.beneficiary`（huangtian）、`invoke-skill.hint.beneficiary`（jijiu/huangtian/songwei）与 `phase`（luoshen）、`choice.hint.x` 等；有专项测试锁 `(kind,skill/reason)` 矩阵。未知技能即使 `{}` 也能得到通用中文 `banner`。

## 5. 固定语义与验收

- v1 的 11 类 prompt/answer 映射、请求级 `optionId`、`queryTargets` 前缀、`prompt` 在 `ackSeq >= dependsOnSeq` 后释放、有限档 30000/60000/120000ms 释放起算、unlimited 无 timer、`now >= deadlineAt` 超时优先、`promptClosed` 先于后续事件、`restart` 仅 finished、断线 dispose、跨重开 seq/requestId 单调全部不变。
- `queryTargets` 仍只返回合法下一目标；客户端每次选目标后用实际前缀查询，不能把 `allowedTargetSeats` 或候选贪心 `targets` 当全集。
- fixtures 放 `protocol/fixtures/v2/`：43 个旧合法样例逐项迁移并补 `view`、新卡片字段、`motion`、`verdict`，11 类 prompt 各至少一个含 `view`/ViewAs/子牌的样例；非法清单保留全部旧例并加 v2 新字段错型、motion 枚举、缺 `view`、重复 choiceLabels、非法 subcardViews 等。Web 纯客户端测试直接读同一 fixtures，不手写第二套 DTO。
