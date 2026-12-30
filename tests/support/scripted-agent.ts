import type {
  Agent,
  CardChoiceRequest,
  CardRequest,
  ChoiceRequest,
  DiscardRequest,
  GuanxingAnswer,
  GuanxingRequest,
  PlayAnswer,
  PlayRequest,
  SelectCardsRequest,
  UseCardAnswer,
  UseCardRequest,
} from '../../src/engine/agent';
import type { Player } from '../../src/engine/player';
import { Notify } from '../../src/engine/presenter';
import type { Card } from '../../src/engine/types';
import { fallbackFor } from '../../src/shared/timeout-policy';

// phase46 C2：tests 专用脚本 Agent（旧 HumanAgent 仅迁到测试夹具，生产已无内嵌引擎/浏览器托管）。
export { fallbackCardValue, forcedFallback } from '../../src/shared/timeout-policy';

export interface PendingRequest {
  kind: Notify;
  payload: unknown;
}

/**
 * 把人类玩家的输入变成 Promise：引擎 await 它，UI 在用户操作后调 `submit`。
 *
 * `fallbackAfterMs > 0` 时是**超时托管**：超时按「放弃」处理（不出牌、不发动、
 * 弃最前面的牌），保证引擎不会因为 UI 卡住而永久挂起。参照仓库用
 * `OperationTimeout` 做同一件事。每条询问都从开始起获得完整时长，下一次询问重新计满。
 *
 * phase44 起该参数来自开局设置（30/60/120 秒）；`0` 表示**不限时**：不启动任何
 * 定时器、绝不自动提交或托管，一直等玩家手动确认/取消（旧局清理仍走 `dispose`）。
 */
export class ScriptedAgent implements Agent {
  /** UI 订阅这个回调来显示「等你操作」的界面 */
  onRequest: ((req: PendingRequest) => void) | null = null;
  /**
   * 一条询问**结清**时调（用户提交或超时托管都走这里）。
   *
   * 界面必须靠它清「正在等人类」的状态——只靠 `submit` 的调用点清不掉**超时**那条路，
   * 结果是红条永远停在「轮到你」，之后的确定按钮还会抛「当前没有等待中的询问」。
   */
  onSettled: (() => void) | null = null;
  current: PendingRequest | null = null;

  private resolveFn: ((value: unknown) => void) | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly fallbackAfterMs = 0) {}

  askForCard(player: Player, req: CardRequest): Promise<Card | null> {
    return this.enqueue(Notify.CardAsked, { player, req }, fallbackFor('respond-card'));
  }

  /**
   * 出牌阶段的询问。**phase19 才会真正接上 UI**（要在牌桌上点牌、点目标）。
   *
   * 与其它询问一样：`fallbackAfterMs` 为 0（默认）且没人调 `submit` 时，这个 Promise
   * **永远不 settle**，出牌阶段会卡住——`HumanAgent` 本来就是给「有 UI 在应答」的会话用的，
   * 无 UI 的场景请用 `AiAgent`。
   */
  askForUseCard(player: Player, req: UseCardRequest): Promise<UseCardAnswer | null> {
    return this.enqueue(Notify.UseCardAsked, { player, req }, fallbackFor('use-card'));
  }

  /** 出牌阶段的完整决策（出牌或发动主动技能）；超时托管为放弃（null） */
  askForPlayAction(player: Player, req: PlayRequest): Promise<PlayAnswer | null> {
    return this.enqueue(Notify.UseCardAsked, { player, req }, fallbackFor('play'));
  }

  /**
   * 主动技能 / 拼点流程里的选牌；超时托管默认为取消（null）——不扣任何成本。
   * `forced`（拼点目标方必须亮牌、好施强制给牌）不能取消：超时由 `forcedFallback` 按留牌价值最优托管。
   */
  askForCards(player: Player, req: SelectCardsRequest): Promise<Card[] | null> {
    // forced（拼点目标必须亮牌 / 好施强制给牌）：不可取消，超时由系统按最优顺序自动选择
    return this.enqueue(Notify.SelectCardsAsked, { player, req }, fallbackFor('select-cards', req));
  }

  askForChoice(player: Player, req: ChoiceRequest): Promise<string> {
    // 英魂（Chibi default_choice=d1tx）：超时默认选「摸1弃X」而不是「摸X弃1」，避免给敌方补牌
    return this.enqueue(Notify.ChoiceAsked, { player, req }, fallbackFor('choice', req));
  }

  askForPlayerChosen(
    player: Player,
    candidates: Player[],
    reason: string,
  ): Promise<Player | null> {
    // `reason` 是引擎给的「为什么让你选」——界面拿它写提示，不能丢
    return this.enqueue(Notify.PlayerChosenAsked, { player, candidates, reason }, fallbackFor('choose-player'));
  }

  askForPlayersChosen(
    player: Player,
    candidates: Player[],
    opts: { min: number; max: number; reason: string },
  ): Promise<Player[] | null> {
    return this.enqueue(
      Notify.PlayersChosenAsked,
      { player, candidates, min: opts.min, max: opts.max, reason: opts.reason },
      fallbackFor('choose-players', { candidates, min: opts.min }),
    );
  }

  askForSkillInvoke(player: Player, skill: string, data?: unknown): Promise<boolean> {
    return this.enqueue(Notify.SkillInvokeAsked, { player, skill, data }, fallbackFor('invoke-skill'));
  }

  askForDiscard(player: Player, req: DiscardRequest): Promise<Card[]> {
    // 转化选源牌（allowCancel）：超时托管按「放弃本次转化」处理（空数组），不代选牌
    return this.enqueue(Notify.DiscardAsked, { player, req }, fallbackFor('discard', req));
  }

  /**
   * 选一张牌。**phase19 才会真正接上 UI**；无 UI 时按「取第一张看得见的牌」托管
   * （没有明牌就表示「要一张手牌」）。
   */
  askForCardChosen(player: Player, req: CardChoiceRequest): Promise<Card | null> {
    return this.enqueue(Notify.CardChosenAsked, { player, req }, fallbackFor('choose-card', req));
  }

  /**
   * 观星：界面弹出中文排序面板，玩家逐张选顶/底并上下移动后交回 `{top, bottom}`。
   * 超时托管 / 取消返回 null = 保持原顺序全部置顶（不扣任何牌）。
   */
  askForGuanxing(player: Player, req: GuanxingRequest): Promise<GuanxingAnswer | null> {
    return this.enqueue(Notify.GuanxingAsked, { player, req }, fallbackFor('guanxing'));
  }

  /** UI 调用：把用户的选择交回引擎 */
  submit(value: unknown): void {
    const resolve = this.resolveFn;
    if (!resolve) throw new Error('当前没有等待中的询问');
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.resolveFn = null;
    this.timer = undefined;
    this.current = null;
    resolve(value);
    this.onSettled?.();
  }

  /**
   * 重开新局时丢弃旧局的待答询问（phase41）：清掉兜底计时器、不再调用界面回调，
   * 也不 resolve 旧 Promise——旧引擎若还停在这次询问上就静静停住，不会继续跑出迟到通知。
   */
  dispose(): void {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
    this.resolveFn = null;
    this.current = null;
    this.onRequest = null;
    this.onSettled = null;
  }

  private enqueue<T>(kind: Notify, payload: unknown, fallback: T): Promise<T> {
    if (this.resolveFn) throw new Error('上一条询问还没结束');
    this.current = { kind, payload };
    return new Promise<T>((resolve) => {
      // **先存 resolve 再通知界面**：`onRequest` 的回调里可能**同步**调 `submit`
      // （程序化自检就是这么点的），那时 `resolveFn` 还是空的就会误报「没有等待中的询问」
      this.resolveFn = resolve as (value: unknown) => void;
      if (this.fallbackAfterMs > 0) {
        this.timer = setTimeout(() => this.submit(fallback), this.fallbackAfterMs);
      }
      try {
        this.onRequest?.(this.current!);
      } catch (error) {
        // 界面回调自己炸了：**把状态清干净再抛**。不清的话 `resolveFn` 会一直留着，
        // 下一条询问会撞上「上一条询问还没结束」——那个报错完全不指向真正的原因。
        this.resolveFn = null;
        if (this.timer !== undefined) clearTimeout(this.timer);
        this.timer = undefined;
        this.current = null;
        throw error;
      }
    });
  }
}
