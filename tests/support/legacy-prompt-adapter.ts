import { Notify } from '../../src/engine';
import type {
  Card,
  CardChoiceRequest,
  CardRequest,
  ChoiceRequest,
  DiscardRequest,
  GuanxingRequest,
  Player,
  SelectCardsRequest,
  UseCardRequest,
} from '../../src/engine';
import { UNLIMITED_LABEL, formatCountdown } from '../../src/web/client/setup';
import { cardLabel, choiceLabel, generalName, patternLabel, phaseLabel, skillLabel, suitName } from '../../src/shared/names';

/** tests 专用：旧引擎 UI 叙事测试的提示文案适配器（非生产模块；生产人类提示由 server presentation/prompt-view 负责）。 */
export interface BannerView {
  readonly text: string;
  readonly tone: 'act' | 'wait' | 'danger';
  readonly countdownMs?: number;
  readonly countdownLabel?: string;
}
/** 旧 instantSubmit 规则（仅引擎 UI 叙事测试使用；新客户端只信服务端 prompt.view.singleClick）。 */
function instantSubmit(request: UiRequest | undefined): boolean {
  if (!request) return false;
  if (request.kind === 'select-cards') {
    const { min, max, reason } = request.req;
    return min === 1 && max === 1 && reason !== 'pindian' && reason !== 'huoji-reveal';
  }
  if (request.kind === 'discard') return request.req.purpose === 'viewAs' && request.req.count === 1;
  return false;
}

/**
 * 把引擎发来的通知收窄成界面能直接用的请求。
 *
 * 引擎的通知负载是 `unknown`（`Presenter.onNotify` 的契约），而**界面是唯一的应答路径**——
 * 收窄错一类，那条询问就永远没有答复，整局卡死且**不报错**（表现为「点了没反应」）。
 * 所以这里：
 *
 * 1. **穷尽地列出每一类**（`UiRequest` 的联合类型会让漏掉的一类在编译期就报错）；
 * 2. **顺带核一遍负载形状**，而不是只信通知的种类——负载是 `unknown`，
 *    万一哪天有人往同一个种类上挂了别的形状，这里会返回 `undefined` 而不是让下游读崩。
 */

export type UiRequest =
  | { readonly kind: 'use-card'; readonly player: Player; readonly req: UseCardRequest }
  | { readonly kind: 'card'; readonly player: Player; readonly req: CardRequest }
  | { readonly kind: 'card-chosen'; readonly player: Player; readonly req: CardChoiceRequest }
  | { readonly kind: 'discard'; readonly player: Player; readonly req: DiscardRequest }
  | { readonly kind: 'select-cards'; readonly player: Player; readonly req: SelectCardsRequest }
  | { readonly kind: 'choice'; readonly player: Player; readonly req: ChoiceRequest }
  | {
      readonly kind: 'player-chosen';
      readonly player: Player;
      readonly candidates: readonly Player[];
      readonly reason: string;
    }
  | {
      readonly kind: 'players-chosen';
      readonly player: Player;
      readonly candidates: readonly Player[];
      readonly min: number;
      readonly max: number;
      readonly reason: string;
    }
  | {
      readonly kind: 'skill-invoke';
      readonly player: Player;
      readonly skill: string;
      readonly data?: unknown;
    }
  | { readonly kind: 'guanxing'; readonly player: Player; readonly req: GuanxingRequest };

/** 收窄一次通知；不是「要人应答」的通知返回 `undefined` */
export function narrowRequest(notify: Notify, payload: unknown): UiRequest | undefined {
  const envelope = asRecord(payload);
  if (!envelope) return undefined;
  const player = envelope.player as Player | undefined;
  if (!player) return undefined;

  switch (notify) {
    case Notify.UseCardAsked: {
      const req = envelope.req as UseCardRequest | undefined;
      return Array.isArray(req?.candidates) ? { kind: 'use-card', player, req } : undefined;
    }
    case Notify.CardAsked: {
      const req = envelope.req as CardRequest | undefined;
      return Array.isArray(req?.candidates) && typeof req.pattern === 'string'
        ? { kind: 'card', player, req }
        : undefined;
    }
    case Notify.CardChosenAsked: {
      const req = envelope.req as CardChoiceRequest | undefined;
      return Array.isArray(req?.visible) && typeof req.handCount === 'number'
        ? { kind: 'card-chosen', player, req }
        : undefined;
    }
    case Notify.DiscardAsked: {
      const req = envelope.req as DiscardRequest | undefined;
      return Array.isArray(req?.candidates) && typeof req.count === 'number'
        ? { kind: 'discard', player, req }
        : undefined;
    }
    case Notify.SelectCardsAsked: {
      const req = envelope.req as SelectCardsRequest | undefined;
      return Array.isArray(req?.candidates) && typeof req.min === 'number' && typeof req.max === 'number' && typeof req.reason === 'string'
        ? { kind: 'select-cards', player, req }
        : undefined;
    }
    case Notify.ChoiceAsked: {
      const req = envelope.req as ChoiceRequest | undefined;
      return Array.isArray(req?.choices) ? { kind: 'choice', player, req } : undefined;
    }
    case Notify.PlayerChosenAsked: {
      const candidates = envelope.candidates as Player[] | undefined;
      return Array.isArray(candidates)
        ? {
            kind: 'player-chosen',
            player,
            candidates,
            reason: typeof envelope.reason === 'string' ? envelope.reason : '',
          }
        : undefined;
    }
    case Notify.PlayersChosenAsked: {
      const candidates = envelope.candidates as Player[] | undefined;
      const min = envelope.min as number | undefined;
      const max = envelope.max as number | undefined;
      return Array.isArray(candidates) && typeof min === 'number' && typeof max === 'number'
        ? { kind: 'players-chosen', player, candidates, min, max, reason: typeof envelope.reason === 'string' ? envelope.reason : '' }
        : undefined;
    }
    case Notify.SkillInvokeAsked: {
      const skill = envelope.skill as string | undefined;
      return typeof skill === 'string'
        ? { kind: 'skill-invoke', player, skill, data: envelope.data }
        : undefined;
    }
    case Notify.GuanxingAsked: {
      const req = envelope.req as GuanxingRequest | undefined;
      return Array.isArray(req?.cards) ? { kind: 'guanxing', player, req } : undefined;
    }
    default:
      return undefined;
  }
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : undefined;
}

// ── 询问 → 提示文案 ────────────────────────────────────────────────────────
//
// 纯函数：输入是已经收窄的请求，输出是底部提示条要显示的内容。放在这里是为了能被
// `tests/web-logic.test.ts` 直接覆盖——它是「引擎在等谁、等什么」的唯一文案来源。
// 名字映射统一在 `names.ts`（与日志共用同一份中文表）。

export { skillLabel, patternLabel };

/** 人类答复的默认超时时间（30 秒）；实际时限可由开局设置配置为 30/60/120 秒或不限时 */
export const HUMAN_TIMEOUT_MS = 30_000;

/**
 * 当前询问的倒计时展示属性（phase44）：有限时限给 CSS 进度条时长与「剩余 N 秒」文案；
 * 不限时（timeoutMs <= 0）只给「不限时」文案，不给 countdownMs，因此没有会走的进度条。
 */
function timerProps(timeoutMs: number, remainingMs?: number): Pick<BannerView, 'countdownMs' | 'countdownLabel'> {
  if (timeoutMs > 0) {
    const remaining = remainingMs === undefined ? timeoutMs : Math.max(0, Math.min(timeoutMs, remainingMs));
    return { countdownMs: timeoutMs, countdownLabel: formatCountdown(remaining) };
  }
  return { countdownLabel: UNLIMITED_LABEL };
}

/**
 * 「谁对谁」的一句话：目标里的**自己**省掉（装备、无中生有这类是指向自己的）；
 * 只剩自己时就不写「对」。
 *
 * 字幕与中央展示区共用它——两处各写一遍已经分叉过一次（`A 对 A`）。
 */
export function describeUse(from: Player, targets: readonly Player[]): string {
  // 认**座位**不认对象：界面手上的 `Player` 未必与候选里那个是同一个实例
  const others = targets.filter((each) => each.seat !== from.seat);
  if (!others.length) return from.name;
  return `${from.name} 对 ${others.map((each) => each.name).join('、')}`;
}

/**
 * 一次询问该显示的提示。
 *
 * 轮到人类：`tone: 'act'`，带倒计时；否则 `tone: 'wait'`，写明在等谁。
 * 濒死求桃用 `tone: 'danger'`——那是最需要被看见的一类。
 * 被主公技（护驾/激将/黄天）询问时写明**哪位主公发动了哪个技能**。
 *
 * phase44：`timeoutMs` 为本次人类操作的思考时限（默认 30 秒）；`0` 表示不限时。
 * `remainingMs` 由界面按真实开始时间计算后传入，用于每秒递减的文案（进度条总时长仍是 `timeoutMs`）。
 */
export function askText(
  request: UiRequest,
  human: Player,
  timeoutMs: number = HUMAN_TIMEOUT_MS,
  remainingMs?: number,
): BannerView {
  const mine = request.player === human;
  const timer = timerProps(timeoutMs, remainingMs);
  const waiting = (text: string): BannerView => ({ text, tone: 'wait' });

  switch (request.kind) {
    case 'use-card': {
      if (!mine) {
        if (request.req.purpose === 'luanwu') return waiting(`等待 ${request.player.name} 响应【乱武】使用【杀】`);
        return waiting(`等待 ${request.player.name} 出牌`);
      }
      if (request.req.purpose === 'collateral') {
        const victim = request.req.subject?.name ?? '目标';
        return {
          text: `借刀杀人：请对 ${victim} 使用【杀】，或点取消（交出武器）`,
          tone: 'act',
          ...timer,
        };
      }
      if (request.req.purpose === 'blade') {
        const target = request.req.subject?.name ?? '目标';
        return {
          text: `青龙偃月刀：是否对 ${target} 再使用一张【杀】？`,
          tone: 'act',
          ...timer,
        };
      }
      if (request.req.purpose === 'luanwu') {
        const names = (request.req.allowedTargets ?? []).map((each) => each.name).join('、');
        return {
          text: `乱武：请对距离你最近的角色（${names || '无'}）使用一张【杀】，或点取消（放弃则失去 1 点体力）`,
          tone: 'act',
          ...timer,
        };
      }
      if ((request.req as { activeSkills?: unknown[] }).activeSkills?.length) {
        return { text: '轮到你出牌：选一张牌与目标，或点技能按钮发动技能', tone: 'act', ...timer };
      }
      return { text: '轮到你出牌：选一张牌，再点目标', tone: 'act', ...timer };
    }
    case 'card': {
      const label = patternLabel(request.req.pattern);
      const context = request.req.context;
      const from = request.req.from;
      if (context?.kind === 'retrial') {
        const skill = skillLabel(context.skill ?? 'guicai');
        const who = context.target?.name ?? '角色';
        return mine
          ? {
              text: `【${skill}】：请选择一张${context.skill === 'guidao' ? '黑色手牌或装备牌' : '手牌'}替换 ${who} 的判定牌（确定打出 / 取消不发动）`,
              tone: 'act',
              ...timer,
            }
          : waiting(`等待 ${request.player.name} 决定是否改判 ${who} 的判定`);
      }
      if (context?.kind === 'rescue') {
        const victim = context.target?.name ?? '濒死角色';
        const self =
          !!context.target &&
          (context.target === request.player || context.target.seat === request.player.seat);
        if (mine) {
          return {
            text: self ? `你 濒死求桃：请对自己使用${label}` : `${victim} 濒死求桃：请对其使用${label}`,
            tone: 'danger',
            ...timer,
          };
        }
        return waiting(
          self ? `等待 ${request.player.name} 出${label}自救` : `等待 ${request.player.name} 出${label}救 ${victim}`,
        );
      }
      if (context?.kind === 'liege') {
        const lord = context.target?.name ?? '主公';
        const skill = skillLabel(context.skill ?? '');
        return mine
          ? {
              text: `${lord}（主公）发动【${skill}】，请你打出${label}（视为 ${lord} 打出）`,
              tone: 'act',
              ...timer,
            }
          : waiting(`等待 ${request.player.name} 响应 ${lord} 的【${skill}】`);
      }
      if (context?.kind === 'tribute') {
        const beneficiary = context.target;
        const lord = beneficiary
          ? beneficiary.generalId
            ? `${beneficiary.name}（${generalName(beneficiary.generalId)}）`
            : beneficiary.name
          : '张角';
        const to = beneficiary?.name ?? '张角';
        const skill = skillLabel(context.skill ?? 'huangtian');
        const give = label.startsWith('【') ? `一张${label}` : label;
        if (mine) {
          // 是**人类自己**在决定是否发动黄天给持有者，不是持有者已经发动——受益者名字必须始终出现
          const asking = request.req.prompt === 'huangtian-give';
          return {
            text: asking
              ? `请选择要交给${to}的${label}（确定交出 / 取消拒绝）`
              : `${lord}的【${skill}】：是否由你发动，将${give}交给${to}？（确定交出 / 取消拒绝）`,
            tone: 'act',
            ...timer,
          };
        }
        return waiting(`等待 ${request.player.name} 决定是否向 ${to} 交出${label}`);
      }
      if (context?.kind === 'nullify' && context.card) {
        const againstCard = context.card;
        const againstFrom = context.from;
        const againstTo = context.target;
        let subject: string;
        if (againstFrom && againstTo) {
          const same = againstFrom === againstTo || againstFrom.seat === againstTo.seat;
          const targetName =
            againstTo === request.player || againstTo.seat === request.player.seat ? '你' : againstTo.name;
          subject = same
            ? `${againstFrom.name} 使用了${cardLabel(againstCard)}`
            : `${againstFrom.name} 对 ${targetName} 使用了${cardLabel(againstCard)}`;
        } else if (againstFrom) {
          subject = `${againstFrom.name} 使用了${cardLabel(againstCard)}`;
        } else {
          subject = `有人使用了${cardLabel(againstCard)}`;
        }
        return mine
          ? {
              text: `${subject}：是否使用${label}？`,
              tone: 'act',
              ...timer,
            }
          : waiting(`等待 ${request.player.name} 决定是否使用${label}抵消 ${subject}`);
      }
      if (mine) {
        return {
          text: `${from ? `${from.name} 要你` : '请'}打出${label}`,
          tone: 'act',
          ...timer,
        };
      }
      return waiting(`${from ? `${from.name} 要 ` : ''}${request.player.name} 打出${label}`);
    }
    case 'discard': {
      const skill = request.req.reason ? `（${skillLabel(request.req.reason)}）` : '';
      if (request.req.purpose === 'viewAs') {
        // 选的是转化源牌（将当作虚拟牌使用/打出），不是弃置；文案不得写「弃置」
        const as = request.req.asCard ? patternLabel(request.req.asCard) : '牌';
        const label = request.req.reason ? `【${skillLabel(request.req.reason)}】` : '';
        return mine
          ? request.req.count === 1
            ? {
                // phase43 单牌即选：响应/转化选源只选 1 张时点合法原位牌一次即提交；取消=放弃发动、不扣牌
                text: `${label}请从原位高亮的手牌/装备中选择 1 张牌当作${as}使用/打出（点击一张合法牌即提交，无需再点确定；点取消则放弃发动，不扣牌）`,
                tone: 'act',
                ...timer,
              }
            : {
                text: `${label}请选择 ${request.req.count} 张牌当作${as}使用/打出（已选张数见手牌区，选满后点确定；点取消则放弃发动）`,
                tone: 'act',
                ...timer,
              }
          : waiting(`等待 ${request.player.name} 选择牌当作${as}${label}`);
      }
      return mine
        ? {
            text: `请弃置 ${request.req.count} 张牌${skill}`,
            tone: 'act',
            ...timer,
          }
        : waiting(`等待 ${request.player.name} 弃置 ${request.req.count} 张牌${skill}`);
    }
    case 'guanxing': {
      const n = request.req.cards.length;
      return mine
        ? {
            text: `【观星】：请安排观看的 ${n} 张牌——逐张选择置于牌堆顶或牌堆底并调整顺序（顶部第一张最先摸到），点确定提交；点取消则保持原顺序全部置顶`,
            tone: 'act',
            ...timer,
          }
        : waiting(`等待 ${request.player.name} 发动【观星】观看牌堆顶 ${n} 张牌并调整顺序`);
    }
    case 'select-cards': {
      const { reason, min, max, purpose } = request.req;
      if (reason === 'huoji-reveal') {
        const from = (request.req.data as { from?: Player } | undefined)?.from;
        return mine
          ? {
              text: `【火攻】：${from?.name ?? '对方'} 对你使用了【火攻】——请选择一张手牌展示（确定展示）`,
              tone: 'act',
              ...timer,
            }
          : waiting(`等待 ${request.player.name} 选择并展示一张手牌（火攻）`);
      }
      if (reason === 'huoji') {
        const d = request.req.data as { target?: Player; revealed?: Card } | undefined;
        const shown = d?.revealed ? cardLabel(d.revealed) : '一张手牌';
        return mine
          ? {
              // phase43：火计弃同花色手牌是主动成本单牌（非展示手牌），点一张合法牌即提交
              text: `【火攻】：${d?.target?.name ?? '目标'} 展示了${shown}，是否弃置一张与之同花色的手牌？（点击一张同花色的合法手牌即弃置并对其造成 1 点火焰伤害，无需再点确定；取消则放弃，不弃牌）`,
              tone: 'act',
              ...timer,
            }
          : waiting(`等待 ${request.player.name} 决定是否为【火攻】弃置同花色手牌`);
      }
      // 拼点是共享交互模板（不是技能 key，不在 skills.json）：横幅固定写「拼点」
      const label = reason === 'pindian' ? '拼点' : skillLabel(reason);
      if (!mine) return waiting(`等待 ${request.player.name} 为【${label}】选择牌`);
      let what = `请选择 ${min}–${max} 张牌`;
      if (min === max) what = `请选择 ${min} 张牌`;
      if (reason === 'zhiheng') what = max > min ? '请选择要弃置的牌（至少 1 张，可选任意张，含装备区牌）' : '请选择要弃置的 1 张牌';
      else if (reason === 'rende') what = '请选择要交出的手牌（至少 1 张，可选任意张）';
      else if (reason === 'jieyin') what = '请选择 2 张手牌弃置';
      else if (reason === 'zhijian') what = '请选择一张手牌中的装备牌';
      else if (reason === 'qingnang') what = purpose === 'cost' ? '请选择 1 张手牌弃置' : '请选择 1 张手牌';
      else if (reason === 'qiangxi') what = '请选择要弃置的一张武器牌（手牌或装备区）';
      else if (reason === 'pindian') what = request.req.forced ? '请选择一张手牌亮出拼点（必须亮出一张）' : '请选择一张手牌亮出拼点（取消则放弃发动本次技能）';
      else if (reason === 'liuli') what = '请选择要弃置的一张牌（手牌或装备区），将此【杀】转移给已选目标';
      else if (reason === 'tianxiang') what = '请选择一张红桃手牌弃置，将伤害转移给已选目标';
      else if (reason === 'haoshi') what = `手牌超过 5 张，必须将一半（${min} 张）手牌交给手牌最少的角色（强制，不能取消）`;
      else if (reason === 'lijian') what = '请选择要弃置的一张牌（手牌或装备区）';
      else if (reason === 'beige') what = '请选择一张牌弃置（手牌或装备区），令受伤角色进行判定';
      else if (reason === 'fangquan') what = '请选择一张手牌弃置，令一名其他角色获得额外回合（取消则不放权）';
      else if (reason === 'qiaobian') {
        const phase = (request.req.data as { phase?: string } | undefined)?.phase;
        what = `请选择一张手牌弃置，跳过${phase ? phaseLabel(phase) : '当前'}阶段`;
      } else if (reason === 'huangtian') {
        const beneficiary = (request.req.data as { beneficiary?: Player } | undefined)?.beneficiary;
        what = `请选择要交给 ${beneficiary?.name ?? '张角'} 的一张手牌【闪】或【闪电】`;
      }
      // phase43 单牌即选：主动成本/选牌 min=max=1（拼点、火攻展示手牌除外）点一张合法原位牌即提交；
      // 多牌（结姻 2、好施 n、缔盟 x…）与拼点/展示仍 toggle + 确定。forced/超时托管/取消规则不变。
      const instant = instantSubmit(request);
      return {
        // forced（拼点目标方必须亮牌 / 好施强制给牌）：不可取消、取消按钮禁用；
        // 超时由系统按最优顺序自动选择（拼点出最大点、好施先给废牌），不是静默取前 N 张
        text: instant
          ? `【${label}】：${what}（点击一张合法的原位牌即提交，无需再点确定；取消则不发动且不扣成本）`
          : `【${label}】：${what}（选好后点确定${request.req.forced ? '；不可取消，超时将由系统按最优顺序自动选择' : '，取消则不发动且不扣成本'}）`,
        tone: 'act',
        ...timer,
      };
    }
    case 'choice': {
      if (request.req.skill === 'fanjian') {
        const from = (request.req.data as { from?: Player } | undefined)?.from;
        const who = from?.name ?? '周瑜';
        if (!mine) return waiting(`等待 ${request.player.name} 选择花色（反间${from ? `：${who}` : ''}）`);
        return {
          text: `【反间】${who} 指定了你：请选择一种花色（${request.req.choices.map((choice) => suitName(choice)).join('、')}）`,
          tone: 'act',
          ...timer,
        };
      }
      if (request.req.skill === 'buqu') {
        const hp = (request.req.data as { hp?: number } | undefined)?.hp;
        return mine
          ? {
              text: `【不屈】：你的体力为 ${hp ?? request.player.hp}，不屈牌点数均不同——请选择「存活」保留不屈牌继续存活，或「放弃」进入死亡结算`,
              tone: 'danger',
              ...timer,
            }
          : waiting(`等待 ${request.player.name} 决定是否发动【不屈】不死`);
      }
      if (request.req.skill === 'qiangxi') {
        if (!mine) return waiting(`等待 ${request.player.name} 选择【强袭】的成本`);
        const options = request.req.choices.map((choice) => choiceLabel('qiangxi', choice));
        return {
          text: `【强袭】：请选择发动成本「${options.join('」或「')}」`,
          tone: 'act',
          ...timer,
        };
      }
      if (mine) {
        let text = '请做出选择';
        if (request.req.skill === 'DoubleSword' || request.req.skill === 'KylinBow' || request.req.skill === 'ganglie' || request.req.skill === 'xiangle' || request.req.skill === 'yinghun') {
          // 与选择面板、日志共用 `choiceLabel`，三处措辞完全一致；英魂代入当前已损体力 X
          const x = (request.req.data as { x?: number } | undefined)?.x;
          const options = request.req.choices.map((choice) => choiceLabel(request.req.skill, choice, x));
          text = `${skillLabel(request.req.skill)}：请选择「${options.join('」或「')}」`;
        }
        return { text, tone: 'act', ...timer };
      }
      return waiting(`等待 ${request.player.name} 做出选择`);
    }
    case 'players-chosen': {
      if (!mine) return waiting(`等待 ${request.player.name} 选择角色`);
      return {
        text: request.reason === 'tuxi' ? `请选择 ${request.min}–${request.max} 名有手牌的其他角色（选好后点确定）` : `请选择 ${request.min}–${request.max} 名角色（选好后点确定）`,
        tone: 'act',
        ...timer,
      };
    }
    case 'player-chosen': {
      if (!mine) return waiting(`等待 ${request.player.name} 选择角色`);
      let text = '请选择一名角色';
      if (request.reason === 'yiji') text = '请选择【遗计】要交给谁';
      else if (request.reason === 'jieming') text = '请选择【节命】的目标';
      else if (request.reason === 'leiji') text = '请选择【雷击】的目标';
      else if (request.reason === 'shensu') text = '请选择【神速】的目标';
      else if (request.reason === 'yinghun') text = '请选择【英魂】的目标';
      else if (request.reason === 'fanjian') text = '请选择【反间】的目标（一名其他角色）';
      else if (request.reason === 'jieyin') text = '请选择【结姻】的目标（一名已受伤的其他男性角色）';
      else if (request.reason === 'zhijian') text = '请选择【直谏】的目标（该装备槽位为空的角色）';
      else if (request.reason === 'qingnang') text = '请选择【青囊】要令其回复体力的角色';
      else if (request.reason === 'qiangxi') text = '请选择【强袭】的目标（你攻击范围内的其他角色）';
      else if (request.reason === 'rende') text = '请选择【仁德】要交给牌的角色';
      else if (request.reason === 'quhu') text = '【驱虎】：请选择拼点目标（体力值大于你且有手牌的其他角色）';
      else if (request.reason === 'quhu-wolf') text = '【驱虎】：请指定目标攻击范围内承受伤害的角色（可为荀彧自己）';
      else if (request.reason === 'tianyi') text = '【天义】：请选择拼点对象（一名有手牌的其他角色）';
      else if (request.reason === 'liuli') text = '【流离】：请选择【杀】的转移目标（你攻击范围内、不是使用者与大乔自己；取消则不发动）';
      else if (request.reason === 'tianxiang') text = '【天香】：请选择承受此伤害的其他存活角色';
      else if (request.reason === 'haoshi') text = '【好施】：手牌最少者并列，请选择要将一半手牌交给哪一名角色';
      else if (request.reason === 'dimeng') text = '【缔盟】：请选择一名其他角色（第一名；随后在可承担差值的角色中选第二名）';
      else if (request.reason === 'lijian-target') text = '【离间】：请选择视为被【决斗】的男性角色（空手【空城】者不可选）';
      else if (request.reason === 'lijian-user') text = '【离间】：请选择视为使用【决斗】的男性角色（不能是被决斗者本人）';
      else if (request.reason === 'luanwu') text = '【乱武】：请选择距离最近的目标';
      else if (request.reason === 'jijiang') text = '【激将】：请选择【杀】的目标（其他蜀势力角色将依次选择是否为你提供【杀】）';
      else if (request.reason === 'fangzhu') text = '【放逐】：请选择一名其他角色（其摸 X 张牌后将武将牌翻面）';
      else if (request.reason === 'fangquan') text = '【放权】：请选择获得一个额外回合的其他角色';
      else if (request.reason === 'qiaobian-source') text = '【巧变】：请选择要移动其场上牌（装备区或判定区）的角色';
      else if (request.reason === 'qiaobian-target') text = '【巧变】：请选择牌要移入的角色（须为合法位置）';
      else if (request.reason) {
        text = /[一-鿿]/.test(request.reason)
          ? `请选择一名角色（${request.reason}）`
          : `请选择一名角色（${skillLabel(request.reason)}）`;
      }
      return { text, tone: 'act', ...timer };
    }
    case 'card-chosen': {
      if (request.req.reason === 'buqu') {
        return mine
          ? {
              text: '【不屈】：请选择一张要弃置的不屈牌（体力回复后只保留 1−当前体力 张不屈牌）',
              tone: 'act',
              ...timer,
            }
          : waiting(`等待 ${request.player.name} 选择弃置一张不屈牌`);
      }
      if (request.req.reason === 'amazing_grace') {
        return mine
          ? { text: '请在五谷区选择一张亮出的牌', tone: 'act', ...timer }
          : waiting(`等待 ${request.player.name} 从五谷丰登亮出的牌中选牌`);
      }
      if (request.req.reason === 'guzheng') {
        const who = request.req.target.name;
        return mine
          ? {
              text: `【固政】：请选择弃牌堆中的一张牌返还给 ${who}（其余此阶段弃置的手牌由你获得）`,
              tone: 'act',
              ...timer,
            }
          : waiting(`等待 ${request.player.name} 发动【固政】选择要返还的牌`);
      }
      if (request.req.reason === 'qiaobian') {
        const who = request.req.target.name;
        return mine
          ? {
              text: `【巧变】：请选择 ${who} 装备区或判定区要移走的一张牌`,
              tone: 'act',
              ...timer,
            }
          : waiting(`等待 ${request.player.name} 发动【巧变】选择要移动的牌`);
      }
      return mine
        ? {
            text: `请从 ${request.req.target.name} 的区域选一张牌`,
            tone: 'act',
            ...timer,
          }
        : waiting(`等待 ${request.player.name} 选牌`);
    }
    case 'skill-invoke': {
      const beneficiary = (request.data as { beneficiary?: Player } | undefined)?.beneficiary;
      if (!mine) {
        if (request.skill === 'tieqi') {
          const target = (request.data as { target?: Player } | undefined)?.target;
          return waiting(
            `等待 ${request.player.name} 决定是否发动【铁骑】${target ? `（目标：${target.name}）` : ''}`,
          );
        }
        if (request.skill === 'shensu') {
          const option = (request.data as { option?: number } | undefined)?.option;
          return waiting(
            option === 2
              ? `等待 ${request.player.name} 决定是否发动【神速】②（弃置一张装备牌并跳过出牌阶段）`
              : `等待 ${request.player.name} 决定是否发动【神速】①（跳过判定与摸牌阶段）`,
          );
        }
        if (request.skill === 'jijiu' && beneficiary) {
          return waiting(`等待 ${request.player.name} 决定是否发动【急救】救 ${beneficiary.name}`);
        }
        return waiting(
          request.skill === 'huangtian' && beneficiary
            ? `等待 ${request.player.name} 决定是否发动【黄天】向 ${beneficiary.name} 交牌`
            : `等待 ${request.player.name} 决定是否发动技能`,
        );
      }
      if (request.skill === 'huangtian' && beneficiary) {
        const lord = beneficiary.generalId
          ? `${beneficiary.name}（${generalName(beneficiary.generalId)}）`
          : beneficiary.name;
        return {
          text: `${lord}的【黄天】：是否由你发动，将一张【闪】或【闪电】交给${beneficiary.name}？（确定交出 / 取消拒绝）`,
          tone: 'act',
          ...timer,
        };
      }
      if (request.skill === 'shensu') {
        const d = request.data as { option?: number; equipCount?: number } | undefined;
        if (!mine) {
          return waiting(
            d?.option === 2
              ? `等待 ${request.player.name} 决定是否发动【神速】②（弃置一张装备牌并跳过出牌阶段）`
              : `等待 ${request.player.name} 决定是否发动【神速】①（跳过判定与摸牌阶段）`,
          );
        }
        if (d?.option === 2) {
          return {
            text: `是否发动【神速】②：弃置一张装备牌并跳过出牌阶段，视为使用一张无视距离的【杀】？（可弃装备 ${d.equipCount ?? 0} 张；确定发动 / 取消不发动）`,
            tone: 'act',
            ...timer,
          };
        }
        return {
          text: '是否发动【神速】①：跳过判定阶段和摸牌阶段，视为对一名角色使用一张无视距离的【杀】？（确定发动 / 取消不发动）',
          tone: 'act',
          ...timer,
        };
      }
      if (request.skill === 'jijiu' && beneficiary) {
        // 急救横幅写明救谁（data.beneficiary 来自求桃上下文）
        const who = beneficiary.name;
        return {
          text: beneficiary === request.player || beneficiary.seat === request.player.seat
            ? '你处于濒死：是否发动【急救】，将一张红色牌当作【桃】使用（自救）？（确定发动 / 取消不发动）'
            : `${who} 处于濒死：是否发动【急救】，将一张红色牌当作【桃】救 ${who}？（确定发动 / 取消不发动）`,
          tone: 'act',
          ...timer,
        };
      }
      if (request.skill === 'luanwu') {
        return {
          text: '是否发动限定技【乱武】？（确定发动 / 取消不发动；每局仅一次）',
          tone: 'act',
          ...timer,
        };
      }
      if (request.skill === 'guanxing') {
        return {
          text: '是否发动【观星】：观看牌堆顶 X 张牌（X 为存活角色数，至多 5 张），将任意数量以任意顺序置于牌堆顶，其余以任意顺序置于牌堆底？（确定发动 / 取消不发动）',
          tone: 'act',
          ...timer,
        };
      }
      if (request.skill === 'luoshen') {
        const cont = (request.data as { phase?: string } | undefined)?.phase === 'continue';
        return {
          text: `${cont ? '是否继续发动【洛神】？' : '是否发动技能：【洛神】？'}`,
          tone: 'act',
          ...timer,
        };
      }
      if (request.skill === 'tieqi') {
        // 铁骑（马超）：选完【杀】目标后、目标求【闪】前的主动发动入口。data 只带公开的
        // 目标与该【杀】，没有隐藏信息。
        const target = (request.data as { target?: Player } | undefined)?.target;
        return {
          text: target
            ? `【铁骑】：是否对 ${target.name} 发动判定？（确定发动 / 取消不发动；判定为红色则其不能使用【闪】响应此【杀】）`
            : '【铁骑】：是否发动判定？（确定发动 / 取消不发动）',
          tone: 'act',
          ...timer,
        };
      }
      // ── 批次 7：主公技补全 / 翻面 / 限定 / 悲歌 / 放权 / 巧变 ──
      if (request.skill === 'songwei' && beneficiary) {
        return {
          text: `【颂威】：是否令 ${beneficiary.name} 摸一张牌？（确定发动 / 取消不发动）`,
          tone: 'act',
          ...timer,
        };
      }
      if (request.skill === 'niepan') {
        return {
          text: '你处于濒死：是否发动限定技【涅槃】？（弃置你区域内所有牌并重置武将牌，摸三张牌，体力回复至 3 点；每局仅一次。确定发动 / 取消不发动）',
          tone: 'danger',
          ...timer,
        };
      }
      if (request.skill === 'jushou') {
        return {
          text: '是否发动【据守】：摸三张牌，然后将你的武将牌翻面？（确定发动 / 取消不发动）',
          tone: 'act',
          ...timer,
        };
      }
      if (request.skill === 'fangzhu') {
        return {
          text: '【放逐】：是否令一名其他角色摸 X 张牌（X 为你已损失的体力值），然后将其武将牌翻面？（确定发动 / 取消不发动）',
          tone: 'act',
          ...timer,
        };
      }
      if (request.skill === 'beige') {
        const target = (request.data as { target?: Player } | undefined)?.target;
        return {
          text: `【悲歌】：是否弃置一张牌（手牌或装备区），令 ${target?.name ?? '受伤角色'} 进行判定？（确定发动 / 取消不发动）`,
          tone: 'act',
          ...timer,
        };
      }
      if (request.skill === 'fangquan') {
        return {
          text: '【放权】：是否跳过你的出牌阶段？（若如此做，此回合结束时你可以弃一张手牌，令一名其他角色进行一个额外的回合。确定发动 / 取消不发动）',
          tone: 'act',
          ...timer,
        };
      }
      if (request.skill === 'qiaobian') {
        const phase = (request.data as { phase?: string } | undefined)?.phase;
        const extra =
          phase === 'draw'
            ? '并从至多两名有手牌的其他角色手里各随机抽取一张手牌'
            : phase === 'play'
              ? '并将场上一名角色判定区或装备区的一张牌移到另一名角色的合理位置'
              : '';
        return {
          text: `【巧变】：是否弃一张手牌跳过你的${phase ? phaseLabel(phase) : ''}阶段${extra ? `，${extra}` : ''}？（确定发动 / 取消不发动）`,
          tone: 'act',
          ...timer,
        };
      }
      return {
        text: `是否发动技能：【${skillLabel(request.skill)}】？`,
        tone: 'act',
        ...timer,
      };
    }
  }
}
