import { AiAgent } from '../ai/ai-agent';
import { EquipSlot, Notify, Player, Room, canSelectTarget, generalOf, startSession } from '../engine';
import type { Card, CardCandidate, GameOverStruct, Presenter, Suit } from '../engine';
import { cardAnswer, chooserAnswer, chooserOptions, discardAnswer, playAnswer } from './answer';
import { HumanAgent, forcedFallback } from './human-agent';
import { debugMode, reportInteraction, reportOverlap } from './debug';
import { describeJudge, formatLog, logEntries } from './log';
import type { LogEntry } from './log';
import { cardLabel, revealGeneralSub, roleLabel } from './names';
import { PACE_STORAGE_KEY, amazingGraceRevealHoldMs, holdMs, resolvePace } from './pace';
import type { Pace } from './pace';
import { askText, describeUse, narrowRequest } from './request';
import type { UiRequest } from './request';
import { explicitSeed, nextGameSeed, resolveSeed, withSeed } from './seed';
import {
  presetForRuntime,
  resolveLaunch,
  seatsForMode,
  timeoutMsFor,
} from './setup';
import type { GameSetup, TimerPreset } from './setup';
import { SessionGate } from './session-gate';
import { generalCandidateTooltip } from './info';
import { buildGraceView, graceChoiceCard, isGraceBatchedDistribution, markGracePicked, nextGraceState } from './grace';
import type { GraceState } from './grace';
import {
  deriveViewAsPlans,
  enterViewAs,
  instantSubmit,
  setViewAsIntent,
  toggleViewAsPick,
  viewAsBannerText,
  viewAsIntentOptions,
  viewAsSourceUniverse,
  viewAsStatus,
} from './card-plans';
import type { ViewAsIntent, ViewAsPickState, ViewAsPlan } from './card-plans';
import { buildSkillButtons, canArmWeapon } from './r4-interactions';
import {
  cancelEnabledFor,
  canConfirmCards,
  canConfirmDiscard,
  canConfirmPlay,
  canRightClickConfirm,
  cardChoiceSelectable,
  emptyDiscard,
  emptyPlay,
  multiChoiceSelectable,
  pickCard,
  toggleDiscardCard,
  toggleTarget,
} from './selection';
import type { DiscardSelection, PlaySelection } from './selection';
import { watchStage } from './stage';
import { Table, seatFrameFor } from './table';
import type { BannerView, EffectView, EquipSlotState, HandView, PlayedView, SeatView, TableView } from './table';
import './style.css';

/**
 * 入口：开一局。
 *
 * **修订后 M0（phase23）**：默认 `?players=2` 是 1v1 人机验收局——人类固定坐 0 号位，
 * 先后手由引擎在 `startSession` 里用 `room.rng` 随机抽主公决定（主公先手），所以人类既可能
 * 先手也可能后手。`?players=5|6|7|8` 仍是身份局：人类坐**一个随机座位**（`?seat=` 可指定），
 * 其余是电脑。
 *
 * 开局的编排（牌堆、身份、选将、起手牌、跑到结束）全在 `startSession` 里——
 * 这一层只负责**人机怎么配**与**把引擎的通知画出来**。
 *
 * 查询串：`?seed=<n>` 固定随机源（不给则每次开页面用 Web Crypto 取新种子，见 `seed.ts`）·
 * `?players=2|5|6|7|8` 人数（默认 2）· `?seat=0` 人类坐哪（1v1 默认 0；5–8 人默认随机）·
 * `?debug=overlap|interaction` 自检。
 *
 * phase44 开局设置：普通根 URL（没有旧运行时参数）先停在 #stage 内的「开始游戏」设置页，
 * 可选 `1v1 人机` / `5 人身份局` 与每次人类操作时限 `30/60/120 秒/不限时`；`?setup=1` 强制
 * 设置（`mode=1v1|identity5`、`timer=30|60|120|unlimited` 预选），旧参数 `players/seed/...`
 * 仍在无 `setup=1` 时按显式 URL 直启。解析规则全部在 `setup.ts resolveLaunch`。
 */

const params = new URLSearchParams(window.location.search);
/** 显式 `?seed=<n>` 调试模式：重开按确定性后继走；默认页面每次重开都重新向 Web Crypto 取新种子 */
const explicitSeedMode = explicitSeed(window.location.search) !== undefined;
/** 当前这一局的种子；重开时更新（显式模式下后继 +1，默认模式重新随机） */
let seed = resolveSeed(window.location.search);
/** phase44：本次启动的计划（是否先显示设置、设置预选、实际人数/时限） */
const launch = resolveLaunch(window.location.search);
/** 当前生效/最近一局使用的人数与每次操作时限；重新开始沿用，返回设置时作为预选 */
let seatCount = launch.seats;
let activeTimer: TimerPreset = launch.timer;

// ── 局面（每局在 beginGame 里整体重建；旧局异步一律按 generation 丢弃） ──────────

/** 对局代号闸门：每开一局代号 +1；旧局的 presenter/render 回调凭它认出自己已过期 */
const sessionGate = new SessionGate();
/** 本局全部结构化日志（复制/导出用）与尚未画到界面上的条目 */
let history: LogEntry[] = [];
let pendingLog: LogEntry[] = [];
let outcome: GameOverStruct | undefined;
/** 刚被打中的座位——牌桌上短暂高亮一次，让「这一张打的是谁」看得见 */
let aimed = new Set<number>();
/** 中央出牌区（最多两张：新的顶掉旧的） */
let feed: PlayedView[] = [];
let feedSeq = 0;
/** 中央字幕：最近一次动作的一句话 */
let subtitle = '';
/** 方向箭头：座位号 → 座位号 */
let arrows: { from: number; to: number }[] = [];
/** 当前回合的座位 */
let turnSeat: number | undefined;
/** 短暂效果：伤害/失血与回复数字 / 判定结论 */
let effect: EffectView | undefined;
/**
 * 最近一次**引擎正在等答复**的询问。界面据此显示「在等谁、等什么」。
 *
 * shortcut: 引擎没有「询问已答复」通知，所以只能靠「下一条非询问通知」清掉——
 * 被拒绝的技能询问可能短暂停留。M2 有技能通知后再收口。
 */
let lastAsked: UiRequest | undefined;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** 读档位：localStorage 禁用时返回 null（本次仍可点击切换，只是不持久化） */
function loadStoredPace(): string | null {
  try {
    return window.localStorage.getItem(PACE_STORAGE_KEY);
  } catch {
    return null;
  }
}

/** 写档位：禁存环境不抛错，点击仍本次生效 */
function storePace(next: Pace): void {
  try {
    window.localStorage.setItem(PACE_STORAGE_KEY, next);
  } catch {
    // 忽略：本次切换已反映到当前 `pace`，只是不落盘
  }
}

/** 当前牌桌节拍档位：URL `?pace=` 合法值优先，其次 localStorage，二者都无合法值才回落默认慢档 */
let pace: Pace = resolvePace(params.get('pace'), loadStoredPace());

/** 七类「引擎停在这里等人答复」的通知 */
const ASK_NOTIFIES = new Set<string>([
  Notify.CardAsked,
  Notify.UseCardAsked,
  Notify.DiscardAsked,
  Notify.ChoiceAsked,
  Notify.PlayerChosenAsked,
  Notify.CardChosenAsked,
  Notify.SkillInvokeAsked,
  Notify.SelectCardsAsked,
  Notify.GuanxingAsked,
]);

/** 原本静默、但有已脱敏日志条目的通知：把最后一条用作中央字幕（过程反馈，phase38） */
const ANNOUNCE = new Set<string>([
  Notify.CardsDrawn,
  Notify.CardsDiscarded,
  Notify.CardsObtained,
  Notify.EquipChanged,
  Notify.DelayedTrickPlaced,
  Notify.DelayedTrickCleared,
  Notify.SkillUsed,
  Notify.HpRecovered,
  Notify.Nullified,
  Notify.DyingEntered,
  Notify.DyingResolved,
]);

/**
 * 给某一局造 presenter：所有通知先核对 `gen === generation`，过期局的迟到通知直接忽略；
 * `await sleep(hold)` 之后也再核对一次——旧局的节拍/询问回调不能写进新局状态。
 */
function makePresenter(gen: number): Presenter {
  return {
  async onNotify(type, payload) {
    if (!sessionGate.isCurrent(gen)) return;
    const record = payload as {
      player?: Player;
      card?: Card;
      cards?: Card[];
      skill?: string;
      by?: Player;
      targets?: Player[];
      from?: Player;
      to?: Player;
      amount?: number;
      who?: Player;
      good?: boolean;
      reason?: string;
      pattern?: string;
      effectiveSuit?: Suit;
      faceDown?: boolean;
      extra?: boolean;
      chained?: boolean;
      subcards?: Card[];
    };

    // phase42 五谷丰登：先更新公共展示状态（亮出全部 → 逐个已选 → Finished 清场）。
    // 纯投影在 grace.ts；这里只存当前局的展示快照，重开由 beginGame 清空。
    grace = nextGraceState(grace, type, payload);

    // 询问：记下「正在等谁」，供底部提示条使用。`payload.player` 就是被问的人。
    // 询问负载里的 `candidates` 只留在内存里给人类应答；提示条只显示「等谁、等什么」。
    if (ASK_NOTIFIES.has(type)) {
      const request = narrowRequest(type, payload);
      if (request) {
        lastAsked = request;
        render();
      }
      return;
    }
    // 正在被问的 AI 会先发询问、再发思考——思考不是「已答复」，不清等待态
    if (type !== Notify.AiThinking) lastAsked = undefined;

    // 严格出牌日志：每次通知都过一遍纯函数格式化；只有「事实类」通知才有条目。
    // 含隐藏信息的负载（摸牌的实际牌面、询问候选）由 logEntries 按观察者脱敏。
    const entries = logEntries(type, payload, { human });
    if (entries.length) {
      history.push(...entries);
      pendingLog.push(...entries);
    }

    if (type === Notify.TurnStart && record.player) {
      turnSeat = record.player.seat;
      // 新回合不保留上一回合的出牌/响应展示（旧牌残留会和新动作并排遮住中央区）
      feed = [];
      subtitle = record.extra === true ? `${record.player.name} 的额外回合` : `${record.player.name} 的回合`;
      arrows = [];
      aimed = new Set();
    }
    if (type === Notify.TurnEnd && record.player) {
      turnSeat = undefined;
    }
    if (type === Notify.Chained && record.player) {
      subtitle =
        record.chained === true
          ? `${record.player.name} 被横置（铁索连环）`
          : record.reason === 'niepan'
            ? `${record.player.name} 涅槃重置武将牌，解除横置`
            : `${record.player.name} 被重置（铁索连环）`;
    }
    if (type === Notify.TurnedOver && record.player) {
      // 翻面（批次 7）：中央字幕提示武将牌朝向变化；座位角标与日志由 table/log 各自刷新
      subtitle =
        record.faceDown === true
          ? `${record.player.name} 的武将牌翻至背面`
          : `${record.player.name} 的武将牌翻回正面`;
    }
    if (type === Notify.CardUsed && record.card && record.player) {
      const entry: PlayedView = {
        seq: (feedSeq += 1),
        kind: 'use',
        from: record.player,
        card: record.card,
        targets: record.targets ?? [],
        ...(Array.isArray(record.subcards) ? { subcards: record.subcards } : {}),
      };
      // 一次新的用牌开始新的展示：只显示当前这张主牌，不再拼接上一次的旧牌
      feed = [entry];
      arrows = entry.targets.map((each) => ({ from: entry.from.seat, to: each.seat }));
      subtitle = `${describeUse(entry.from, entry.targets)} 使用了${cardLabel(record.card)}`;
      aimed = new Set(entry.targets.map((each) => each.seat));
    }
    if (type === Notify.CardResponded && record.card && record.player) {
      const entry: PlayedView = {
        seq: (feedSeq += 1),
        kind: 'respond',
        from: record.player,
        card: record.card,
        // 响应针对的是「用那张牌的人」，方向与文案都靠它
        targets: record.from ? [record.from] : [],
        ...(Array.isArray(record.subcards) ? { subcards: record.subcards } : {}),
      };
      // 响应挂到当前正在结算的主牌后面；同一主牌的多次响应只保留最近一次（如 AOE 逐个响应）。
      // 出牌区最多两张：当前主牌 + 最新一次响应，不再保留更早的历史牌。
      const main = feed[0]?.kind === 'use' ? feed[0] : undefined;
      feed = main ? [main, entry] : [entry];
      subtitle = `${record.player.name} 打出了${cardLabel(record.card)}`;
      arrows = record.from ? [{ from: record.player.seat, to: record.from.seat }] : [];
    }
    if (type === Notify.DamageTaken && record.to) {
      effect = {
        kind: 'damage',
        seat: record.to.seat,
        text: `-${record.amount ?? 1}`,
      };
    }
    if (type === Notify.HpLost && record.player) {
      effect = {
        kind: 'damage',
        seat: record.player.seat,
        text: `-${record.amount ?? 1}`,
      };
    }
    if (type === Notify.HpRecovered && record.player) {
      effect = {
        kind: 'heal',
        seat: record.player.seat,
        text: `+${record.amount ?? 1}`,
      };
    }
    if (type === Notify.JudgeFinished && record.who) {
      const card = record.card;
      const info = {
        who: record.who,
        pattern: record.pattern ?? '',
        good: record.good === true,
        reason: record.reason ?? '',
        ...(card ? { card } : {}),
        ...(record.effectiveSuit ? { effectiveSuit: record.effectiveSuit } : {}),
      };
      effect = {
        kind: 'judge',
        seat: record.who.seat,
        text: `${record.who.name} 判定：${describeJudge(info)}`,
        judge: { card },
      };
    }
    if (type === Notify.Died && record.player) {
      subtitle = `${record.player.name} 阵亡`;
    }
    if (type === Notify.GameOver) {
      outcome = payload as GameOverStruct;
    }

    // 过程反馈：原本静默的通知若有日志条目，取最后一条（已脱敏）作中央字幕。
    // 放在各 type 专属字幕之后——无条目的通知不覆盖旧字幕。
    if (ANNOUNCE.has(type) && entries.length > 0) {
      subtitle = entries[entries.length - 1]!.text;
    }

    // phase42 统一发放批次：引擎逐人真实移动并逐条发 CardsObtained，余牌 PoolLeftover 也只入日志；
    // 这里**不逐张 render/hold**，等紧随其后的 AmazingGraceFinished 一次性刷新：
    // 所有手牌数量/内容同一帧变化，日志里的「获得」也只在真实入手后成批出现。
    if (isGraceBatchedDistribution(grace, type, payload)) return;

    // **牌桌跟着引擎的通知刷新**：不订阅的话，电脑的回合里画面与日志完全静止
    //（引擎 `await` 这个回调的时机本来就有语义——它就是「等动画播完」的时机）
    render();

    // 集中节拍（phase38）：停留时长见 `src/web/pace.ts`。**引擎 await 这里**，所以这就是动画节拍。
    // 先渲染出新状态再停留；停留结束后清掉短暂的箭头/瞄准/效果。
    // 五谷「亮出全部」只在 reason=amazing_grace 时加停留，不拖慢再起/反间/火攻。
    const hold =
      type === Notify.CardsRevealed && record.reason === 'amazing_grace'
        ? amazingGraceRevealHoldMs(pace)
        : holdMs(pace, type);
    if (hold > 0) {
      await sleep(hold);
      if (!sessionGate.isCurrent(gen)) return;
      if (type === Notify.CardUsed || type === Notify.CardResponded) {
        arrows = [];
        aimed = new Set();
      } else if (
        type === Notify.DamageTaken ||
        type === Notify.HpLost ||
        type === Notify.HpRecovered ||
        type === Notify.JudgeFinished
      ) {
        effect = undefined;
      }
      render();
    }
  },
  };
}

// 以下三项每局重建（beginGame 赋值）；声明提前供各渲染/交互函数引用
let room!: Room;
// 有界兜底：界面漏接任何一类询问时，这一局也不会永久挂起（`design.md` D7）
let humanAgent!: HumanAgent;
let players: Player[] = [];
let human!: Player;

// ── 日志复制 / 导出（纯前端，不引依赖） ───────────────────────────────────

/** `gen` 是调用时那一局的代号：剪贴板/定时器迟到时不往新局的按钮上写字 */
function flashButton(id: string, text: string, gen: number): void {
  if (!sessionGate.isCurrent(gen)) return;
  const node = document.getElementById(id);
  if (!node) return;
  const original = node.dataset.label ?? node.textContent ?? '';
  node.dataset.label = original;
  node.textContent = text;
  window.setTimeout(() => {
    if (!sessionGate.isCurrent(gen)) return;
    node.textContent = original;
  }, 1200);
}

function copyLog(): void {
  const gen = sessionGate.current;
  const text = formatLog(history);
  const fallback = (): void => {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.left = '-9999px';
    document.body.append(area);
    area.select();
    try {
      document.execCommand('copy');
    } finally {
      area.remove();
    }
  };
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(text).then(
      () => flashButton('btnCopyLog', '已复制', gen),
      () => {
        if (!sessionGate.isCurrent(gen)) return;
        fallback();
        flashButton('btnCopyLog', '已复制', gen);
      },
    );
  } else {
    fallback();
    flashButton('btnCopyLog', '已复制', gen);
  }
}

function exportLog(): void {
  const gen = sessionGate.current;
  const text = `${formatLog(history)}\n`;
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `sanguosha-log-seed-${seed}.txt`;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  flashButton('btnExportLog', '已导出', gen);
}

// ── 渲染 ────────────────────────────────────────────────────────────────────

/** 自检只跑一次 */
let checked = false;
let current: UiRequest | undefined;
/**
 * phase44：当前人类询问的 UI 倒计时。真正的超时/托管仍由 `HumanAgent` 的 setTimeout 负责；
 * 这里只按单调时钟刷新「剩余 N 秒」显示，有限时限才启动；不限时 / 无询问 / 清理后不跑任何定时器。
 */
let askStartedAt: number | undefined;
// phase45：项目新增 @types/node 后全局 setInterval 返回类型变成 NodeJS.Timeout；这里存的是 window.setInterval 的 DOM 数值句柄
let countdownTicker: number | undefined;
const COUNTDOWN_TICK_MS = 200;
let play: PlaySelection = emptyPlay;
/**
 * phase43：原位选牌模式（所有出牌 ViewAs + 丈八蛇矛统一状态）。只记技能 key、已选实体牌 id 与意图；
 * 匹配到的虚拟牌只作为派生结果写进 `play.card` 供目标/确认/提交，不再成为手牌行节点。
 */
let viewAs: ViewAsPickState | null = null;
let discard: DiscardSelection = emptyDiscard;
let chosenPlayers: Player[] = [];
/** phase42 五谷丰登展示态：亮出全部牌 + 已选者；Finished/重开清空（不是询问态，超时/结清不清） */
let grace: GraceState | undefined;
/** 观星排序草稿（批次 8）：顶部列表顺序即摸牌顺序，底部列表顺序即置于牌堆底的先后 */
let gx: { top: Card[]; bottom: Card[] } | null = null;

const gxPanel = document.createElement('div');
gxPanel.className = 'gx-panel';
gxPanel.id = 'gxPanel';
/** phase44：观星面板内的操作时限文案（有限时每秒递减；不限时只写「不限时」） */
const gxTimer = document.createElement('div');
gxTimer.className = 'overlay-timer gx-timer';
gxTimer.hidden = true;
gxTimer.dataset.timer = 'none';
gxTimer.setAttribute('role', 'timer');

/** 把当前询问的时限文案同步到观星面板（仅改文本/属性，不重建面板按钮） */
function syncGxTimer(): void {
  const banner = bannerFor();
  const label = banner?.countdownLabel ?? '';
  if (gxTimer.textContent !== label) gxTimer.textContent = label;
  gxTimer.hidden = label === '';
  gxTimer.dataset.timer = banner?.countdownMs ? 'finite' : label ? 'unlimited' : 'none';
}

const stage = document.getElementById('stage') as HTMLElement;
const table = new Table(stage, {
  onCard: (card) => onCardClick(card),
  onCardConfirm: (card) => onCardConfirm(card),
  onEquipClick: (card) => onEquipClick(card),
  onTile: (player) => onTileClick(player),
  onConfirm: () => submitCurrent(true),
  onCancel: () => submitCurrent(false),
  onCopyLog: () => copyLog(),
  onExportLog: () => exportLog(),
  onSkill: (skill) => onSkillClick(skill),
  onPace: () => {
    pace = pace === 'fast' ? 'slow' : 'fast';
    storePace(pace);
    table.setPace(pace);
  },
  onRestart: () => restartGame(),
  onChangeSetup: () => returnToSetup(),
  onGracePick: (card) => onGracePick(card),
  onViewAsIntent: (intent) => onViewAsIntent(intent),
});

watchStage(stage);

// R4：Q 触发第一个可用武将技能按钮；Esc 取消丈八蛇矛待选牌（不改变引擎规则）
window.addEventListener('keydown', (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.key === 'Escape' && viewAs) {
    event.preventDefault();
    exitViewAsMode();
    return;
  }
  if (event.key === 'q' || event.key === 'Q') {
    const request = current;
    if (!request) return;
    const first = buildSkillButtons(human, request, playableCards(), viewAs?.skill).find((each) => each.enabled);
    if (!first) return;
    event.preventDefault();
    onSkillClick(first.skill);
  }
});

// 自检也能手动触发：`?debug=…` 下把两个入口挂到 window，无头脚本与人工控制台都能跑
if (debugMode()) {
  Object.assign(window, { __ggDebug: { overlap: reportOverlap, interaction: reportInteraction } });
}

function render(): void {
  table.sync(human, buildView());
  for (const entry of pendingLog.splice(0)) table.log(entry);
  renderGuanxingPanel();

  // 终局揭晓：胜负一定，**全场身份这才打开**（过程中只看得到自己的）
  if (outcome) {
    table.showReveal(
      `${outcome.winners.map((winner) => winner.name).join('、')} 胜`,
      room.players.map((player) => {
        const general = player.generalId ? generalOf(player.generalId) : undefined;
        return {
          label: `${player.name}（${roleLabel(player.role)}）`,
          sub: revealGeneralSub(player),
          image: general ? `/assets/image/general/${general.objectName}.jpg` : undefined,
        };
      }),
    );
    return;
  }

  const options = current ? chooserOptions(current) : undefined;
  if (options) {
    const request = current!;
    // 选将：每个候选选项带该武将的完整信息模型（整张卡可悬停/聚焦，含全部技能与主公技）
    const enriched =
      request.kind === 'choice' && request.req.skill === 'general-selection'
        ? options.map((option, index) => {
            const info = generalCandidateTooltip(request.req.choices[index] ?? '');
            return info ? { ...option, info } : option;
          })
        : options;
    table.showChooser(
      enriched,
      (index) => {
        const answer = chooserAnswer(request, index);
        current = undefined;
        table.hideChooser();
        humanAgent.submit(answer);
        render();
      },
      request.kind === 'choice'
        ? request.req.skill === 'general-selection'
          ? '选择你的武将'
          : '请选择'
        : '选一张牌',
    );
  }
}

// ── 观星面板（批次 8）：观看的牌只给诸葛亮本人看；逐张置顶/置底并上下移动 ────────────
function renderGuanxingPanel(): void {
  const request = current;
  if (!request || request.kind !== 'guanxing' || request.player !== human || !gx) {
    gxPanel.classList.remove('open');
    return;
  }
  if (!gx) return;
  const draft = gx;
  gxPanel.classList.add('open');
  gxPanel.textContent = '';
  const title = document.createElement('div');
  title.className = 'gx-title';
  title.textContent = `【观星】牌堆顶 ${request.req.cards.length} 张牌：置顶的牌按下列顺序依次摸到（第一张最先摸到），其余置底`;
  const body = document.createElement('div');
  body.className = 'gx-cols';
  const column = (side: 'top' | 'bottom', heading: string): HTMLElement => {
    const col = document.createElement('div');
    col.className = 'gx-col';
    col.dataset.side = side;
    const head = document.createElement('div');
    head.className = 'gx-head';
    head.textContent = `${heading}（${draft[side].length} 张）`;
    col.append(head);
    draft[side].forEach((card, index) => {
      const row = document.createElement('div');
      row.className = 'gx-card';
      row.dataset.card = String(card.id);
      row.dataset.side = side;
      const img = document.createElement('img');
      img.src = `/assets/image/card/${card.objectName}.png`;
      img.alt = cardLabel(card);
      const label = document.createElement('span');
      label.className = 'gx-name';
      label.textContent = cardLabel(card);
      const actions = document.createElement('span');
      actions.className = 'gx-actions';
      const mk = (id: string, text: string, disabled: boolean, fn: () => void): HTMLButtonElement => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.id = id;
        btn.textContent = text;
        btn.disabled = disabled;
        btn.addEventListener('click', fn);
        return btn;
      };
      actions.append(
        mk(`gx-${side}-${card.id}-up`, '上移', index === 0, () => gxMove(side, index, -1)),
        mk(`gx-${side}-${card.id}-down`, '下移', index === draft[side].length - 1, () => gxMove(side, index, 1)),
        side === 'top'
          ? mk(`gx-${side}-${card.id}-to-bottom`, '置底', false, () => gxSend('top', index))
          : mk(`gx-${side}-${card.id}-to-top`, '置顶', false, () => gxSend('bottom', index)),
      );
      row.append(img, label, actions);
      col.append(row);
    });
    if (!draft[side].length) {
      const empty = document.createElement('div');
      empty.className = 'gx-empty';
      empty.textContent = '（无）';
      col.append(empty);
    }
    return col;
  };
  body.append(column('top', '牌堆顶'), column('bottom', '牌堆底'));
  const footer = document.createElement('div');
  footer.className = 'gx-footer';
  const ok = document.createElement('button');
  ok.type = 'button';
  ok.id = 'btnGxConfirm';
  ok.className = 'gx-btn confirm';
  ok.textContent = '确定排序';
  ok.addEventListener('click', () => {
    if (!gx) return;
    const answer = { top: [...gx.top], bottom: [...gx.bottom] };
    gx = null;
    current = undefined;
    humanAgent.submit(answer);
    render();
  });
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.id = 'btnGxCancel';
  cancel.className = 'gx-btn';
  cancel.textContent = '取消（原样全部置顶）';
  cancel.addEventListener('click', () => {
    gx = null;
    current = undefined;
    humanAgent.submit(null);
    render();
  });
  footer.append(ok, cancel);
  syncGxTimer();
  gxPanel.append(title, gxTimer, body, footer);
}

function gxMove(side: 'top' | 'bottom', index: number, dir: -1 | 1): void {
  if (!gx) return;
  const list = gx[side];
  const target = index + dir;
  if (target < 0 || target >= list.length) return;
  [list[index], list[target]] = [list[target]!, list[index]!];
  render();
}

function gxSend(from: 'top' | 'bottom', index: number): void {
  if (!gx) return;
  const to = from === 'top' ? 'bottom' : 'top';
  const [card] = gx[from].splice(index, 1);
  if (!card) return;
  gx[to].push(card);
  render();
}

function buildView(): TableView {
  const request = current;
  const playable = playableCards();
  const graceView = buildGraceView(grace, request, human);
  // ViewAs 模式只在出牌询问里有意义（present/clearPendingUi/提交都会清状态，这里再按询问种类兜底）
  const mode = viewAs && request?.kind === 'use-card' ? viewAs : null;
  const plans: readonly ViewAsPlan[] = mode ? deriveViewAsPlans(playable) : [];
  const status = mode ? viewAsStatus(plans, mode) : undefined;
  // select-cards / discard（成本、弃牌、响应选源）：候选牌仅「已选 || 已选数 < 上限」时可点；达上限后未选牌置灰，已选牌保留可点取消
  const selectableNow = (cardId: number): boolean => {
    if (request?.kind === 'select-cards') {
      return cardChoiceSelectable(request.req.candidates, discard.cards, request.req.max, cardId);
    }
    if (request?.kind === 'discard') {
      return cardChoiceSelectable(request.req.candidates, discard.cards, request.req.count, cardId);
    }
    return playable.some((each) => each.card.id === cardId);
  };
  // phase43：手牌行只渲染真实手牌。ViewAs 模式中 selected = 已选实体 id；eligible = 还能加入的源牌；
  // 其余（含普通可出的牌）在模式内一律 blocked，直到退出模式。普通询问维持原 selected 来源。
  const hand: HandView[] = human.hand.map((card) => {
    if (mode && status) {
      const selected = status.picked.has(card.id);
      return { card, selectable: selected || status.eligible.has(card.id), selected };
    }
    return {
      card,
      selectable: selectableNow(card.id),
      selected: play.card?.id === card.id || discard.cards.some((each) => each.id === card.id),
    };
  });
  // phase43：装备区真实牌只在底栏原槽标记；只投影自己装备里确实属于当前候选/技能计划的牌。
  // 未参与的槽不出现在 equipStates 里 → 渲染保持原样且不可点。
  const equipStates: Partial<Record<EquipSlot, EquipSlotState>> = {};
  for (const [slot, card] of human.equips) {
    if (mode && status) {
      const universe = viewAsSourceUniverse(plans, mode.skill);
      const selected = status.picked.has(card.id);
      if (!universe.has(card.id) && !selected) continue;
      equipStates[slot] = { selectable: selected || status.eligible.has(card.id), selected };
    } else if (request && (request.kind === 'discard' || request.kind === 'select-cards' || request.kind === 'card')) {
      if (!playable.some((each) => each.card.id === card.id)) continue;
      const selected = discard.cards.some((each) => each.id === card.id) || play.card?.id === card.id;
      equipStates[slot] = { selectable: selected || selectableNow(card.id), selected };
    }
  }

  const candidate = playCandidate();
  const targetSeats = new Set(legalTargetsFor(candidate).map((each) => each.seat));
  const chosenSeats = new Set(play.targets.map((each) => each.seat));
  const ordinals = ordinalsFrom(human);
  const seats: SeatView[] = room.players.map((player) => ({
    player,
    selectable:
      request?.kind === 'player-chosen'
        ? request.candidates.some((each) => each.seat === player.seat)
        : request?.kind === 'players-chosen'
          ? multiChoiceSelectable(request.candidates, chosenPlayers, request.max, player.seat)
          : targetSeats.has(player.seat),
    targeted: request?.kind === 'players-chosen' ? chosenPlayers.some((each) => each.seat === player.seat) : chosenSeats.has(player.seat),
    aimed: aimed.has(player.seat),
    title:
      player === human || !player.alive
        ? ''
        : `距离 ${human.distanceTo(player)} · 你的攻击范围 ${human.attackRange()}`,
    ...(ordinals.has(player.seat) ? { ordinal: ordinals.get(player.seat) } : {}),
    ...(seatFrameFor(player) !== undefined
      ? { frame: 'sos' as const }
      : player.seat === turnSeat && player.seat !== human.seat
        ? { frame: 'playing' as const }
        : {}),
  }));

  const skillButtons = buildSkillButtons(human, request, playable, mode?.skill ?? undefined);
  const matched = status?.matched;
  const viewText =
    mode && status
      ? viewAsBannerText(plans, mode, {
          selectedTargets: play.targets.length,
          confirmable: matched ? canConfirmPlay(matched.candidate, play) : false,
        })
      : '';
  const viewAsIntents =
    mode && status
      ? viewAsIntentOptions(plans, mode).map((option) => ({
          intent: option.intent,
          label: option.label,
          pressed: option.pressed,
        }))
      : [];

  return {
    hand,
    seats,
    skillButtons,
    equipStates,
    weaponMode: mode?.skill === 'Spear',
    weaponCanArm: canArmWeapon(human, request, playable),
    viewAsIntents,
    confirmEnabled: canConfirm(),
    // 面板类询问由面板上的选项应答，别让「取消」看起来可用——点了也是没反应，
    // 而那条询问最后只能等兜底超时。forced 选牌（好施强制给一半 / 拼点目标必须亮牌）
    // 同样不可取消：取消钮置灰，横幅写明超时由系统按最优顺序自动选择（phase33 W 一般 UX）。
    cancelEnabled:
      current !== undefined &&
      cancelEnabledFor(current.kind, current.kind === 'select-cards' && current.req.forced === true),
    played: feed,
    ...(subtitle ? { subtitle } : {}),
    ...(mode && viewText
      ? { banner: { text: viewText, tone: 'act' as const } }
      : bannerFor()
        ? { banner: bannerFor() }
        : {}),
    ...(turnSeat !== undefined ? { turnSeat } : {}),
    arrows,
    ...(effect ? { effect } : {}),
    ...(graceView ? { grace: graceView } : {}),
  };
}

/** 对手的中文序号：从人类下家起顺时针一、二、三……（自己不在里面） */
const ORDINAL = ['一', '二', '三', '四', '五', '六', '七'] as const;
function ordinalsFrom(self: Player): Map<number, string> {
  const total = room.players.length;
  const step = (seat: number) => (seat - self.seat + total) % total;
  const others = room.players.filter((player) => player !== self).sort((a, b) => step(a.seat) - step(b.seat));
  return new Map(others.map((player, index) => [player.seat, ORDINAL[index] ?? String(index + 1)]));
}

/** 底部提示条：等谁、等什么。`current` 优先——它只会在轮到人类时被设上 */
function bannerFor(): BannerView | undefined {
  const asked = current ?? lastAsked;
  if (!asked) return undefined;
  const timeoutMs = timeoutMsFor(activeTimer);
  // 仅当前活的人类询问按真实开始时刻递减；不限时（timeoutMs=0）不计算剩余、不启动 UI 计时
  const remaining =
    asked === current && timeoutMs > 0 && askStartedAt !== undefined
      ? Math.max(0, timeoutMs - (performance.now() - askStartedAt))
      : undefined;
  return askText(asked, human, timeoutMs, remaining);
}

function stopCountdownTicker(): void {
  if (countdownTicker !== undefined) {
    clearInterval(countdownTicker);
    countdownTicker = undefined;
  }
}

/** 每次人类询问开始：重置计时起点；只有有限时限才启动 UI 刷新（不限时无任何定时器） */
function startCountdownTicker(): void {
  stopCountdownTicker();
  askStartedAt = performance.now();
  if (timeoutMsFor(activeTimer) <= 0) return;
  countdownTicker = window.setInterval(() => {
    if (current === undefined) return;
    // 只刷新计时显示（含全屏选择/观星面板内的时限文案），不整帧重建 DOM，不打断焦点与悬停
    table.syncTimer(bannerFor());
    syncGxTimer();
  }, COUNTDOWN_TICK_MS);
}

/** 这一次询问里，人类**能点**的那些牌 */
function playableCards(): CardCandidate[] {
  const request = current;
  if (!request) return [];
  if (request.kind === 'use-card') return [...request.req.candidates];
  // 「从区域里选一张牌」与「二选一」的候选**不在手牌里**，走选择面板（见 `render`）
  if (request.kind === 'card' || request.kind === 'discard' || request.kind === 'select-cards') {
    return request.req.candidates.map((card) => ({ card, targets: [] }));
  }
  return [];
}

function playCandidate(): CardCandidate | undefined {
  return playableCards().find((each) => each.card.id === play.card?.id);
}

/**
 * 「这张牌此刻能点哪些人」。
 *
 * 引擎给候选的 `targets` 是**贪心**的（单目标牌只含第一个合法目标——那是 AI 原样交回的
 * 形态），照它画座位就只剩一个能点的人。界面要按**当前已选**逐座现算，已选的也留在
 * 里面（再点一次是取消）。目标固定的牌（候选目标集为空）不让人选目标。
 */
function legalTargetsFor(candidate: CardCandidate | undefined): Player[] {
  if (!candidate || candidate.targets.length === 0) return [];
  // 乱武等带 allowedTargets 白名单的询问：只能点白名单内的目标
  const request_use_allowed =
    current?.kind === 'use-card' ? current.req.allowedTargets : undefined;
  const allowed = (request_use_allowed ?? []).length ? request_use_allowed! : undefined;
  const rest = room.players.filter(
    (player) =>
      canSelectTarget(room, human, candidate.card, play.targets, player) &&
      (allowed === undefined || allowed.some((each) => each.seat === player.seat)),
  );
  return [...play.targets, ...rest.filter((each) => !play.targets.includes(each))];
}

function canConfirm(): boolean {
  const request = current;
  if (!request) return false;
  switch (request.kind) {
    case 'use-card':
      return canConfirmPlay(playCandidate(), play);
    case 'discard':
      return canConfirmDiscard(discard, request.req.count);
    case 'select-cards':
      return canConfirmCards(discard, request.req.min, request.req.max);
    case 'card':
      return play.card !== null;
    // 技能发动用「确定 = 发动 / 取消 = 不发动」
    case 'skill-invoke':
      return true;
    // 选角色靠点座位；「从区域里选一张牌」与「二选一」靠选择面板——都不走确定钮
    case 'player-chosen':
      return false;
    case 'players-chosen':
      return chosenPlayers.length >= request.min && chosenPlayers.length <= request.max;
    default:
      return false;
  }
}


// ── 交互 ────────────────────────────────────────────────────────────────────

/**
 * phase42：五谷区单击未选亮牌 → 直接应答当前 card-chosen(amazing_grace) 询问（不再确认）。
 * 先乐观把该牌记为「你·已选」（原位灰化、按钮立刻禁用防双击），引擎随后发的
 * AmazingGracePicked 确认同一状态；真正入手仍等全员选完统一发放。
 */
function onGracePick(card: Card): void {
  const request = current;
  const picked = graceChoiceCard(grace, request, human, card.id);
  if (!picked) return;
  grace = markGracePicked(grace, human, picked);
  current = undefined;
  humanAgent.submit(picked);
  render();
}

function onCardClick(card: Card): void {
  handleCardPick(card);
}

/**
 * 一张实体牌被点（手牌节点，或底栏装备槽上的真实装备）。
 * - ViewAs 模式：只操作统一模式的 pickedIds，再从引擎既有虚拟候选中派生匹配；
 * - 单牌即选（active select-cards 1/1、discard viewAs 1 张）：点合法牌一次立即提交该真实 Card；
 * - 其余真实选牌/弃牌：原位 toggle（多牌 m/n，达上限未选不再可点）；普通出牌：选真实牌/走已有目标流程。
 */
function handleCardPick(card: Card): void {
  const request = current;
  if (!request) return;
  if (viewAs) {
    toggleViewAsCard(card.id);
    return;
  }
  if (instantSubmit(request) && (request.kind === 'select-cards' || request.kind === 'discard')) {
    const chosen = request.req.candidates.find((each) => each.id === card.id);
    if (chosen) {
      submitInstant(chosen);
      return;
    }
  }
  if (request.kind === 'discard') {
    discard = toggleDiscardCard(request.req.candidates, discard, card, request.req.count);
  } else if (request.kind === 'select-cards') {
    discard = toggleDiscardCard(request.req.candidates, discard, card, request.req.max);
  } else if (playableCards().some((each) => each.card.id === card.id)) {
    play = pickCard(play, card);
  }
  render();
}

/** 单牌即选：直接交回当前询问候选里的那张真实 Card，然后按既有提交路径清理界面状态。 */
function submitInstant(card: Card): void {
  const request = current;
  if (!request || (request.kind !== 'select-cards' && request.kind !== 'discard')) return;
  if (!request.req.candidates.some((each) => each.id === card.id)) return;
  humanAgent.submit([card]);
  resetInteractionState();
  table.hideChooser();
  render();
}

/** 一次应答交回后清掉的临时选择态（确定/取消、单牌即选共用）；不动引擎与日志。 */
function resetInteractionState(): void {
  play = emptyPlay;
  viewAs = null;
  discard = emptyDiscard;
  chosenPlayers = [];
  current = undefined;
  lastAsked = undefined;
}

// ── phase43：原位选牌模式（出牌 ViewAs + 丈八蛇矛统一状态机） ────────────────────

function enterViewAsMode(skill: string): void {
  if (current?.kind !== 'use-card') return;
  const plans = deriveViewAsPlans(playableCards());
  if (!plans.some((plan) => plan.skill === skill)) return;
  viewAs = enterViewAs(skill);
  // 进入模式先清掉普通选牌（真实牌或上一模式的派生预览），不扣任何牌
  play = emptyPlay;
  render();
}

/** 退出模式（Esc / 取消 / 再点技能钮或武器）：清空已选与待出虚拟预览/目标，不提交、不扣牌。 */
function exitViewAsMode(): void {
  viewAs = null;
  play = emptyPlay;
  render();
}

/**
 * 由已选实体 id 重新派生：匹配到引擎既有虚拟候选时写进 `play.card` 作为唯一结果预览/提交引用；
 * 未选够/取消/意图未定则清预览。目标沿用现有出牌流程：需目标的候选只在合法目标唯一时预选（R4 既有体验），
 * 多个目标仍由玩家点选；匹配的虚拟候选变化时旧目标失效。
 */
function refreshViewAsSelection(plans: readonly ViewAsPlan[]): void {
  if (!viewAs || current?.kind !== 'use-card') return;
  const matched = viewAsStatus(plans, viewAs).matched;
  if (!matched) {
    play = emptyPlay;
    return;
  }
  if (play.card?.id === matched.candidate.card.id) return;
  play = pickCard(emptyPlay, matched.candidate.card);
  if (matched.candidate.targets.length === 0) return;
  const legal = legalTargetsFor(matched.candidate);
  if (legal.length === 1) play = { card: matched.candidate.card, targets: [legal[0]!] };
}

/** 模式内点选一张实体牌（手牌或装备槽的原件）：合法 → 加入/取消；不合法 → 忽略。 */
function toggleViewAsCard(cardId: number): void {
  if (!viewAs || current?.kind !== 'use-card') return;
  const plans = deriveViewAsPlans(playableCards());
  const before = viewAs;
  const next = toggleViewAsPick(plans, before, cardId);
  viewAs = next;
  if (next !== before) refreshViewAsSelection(plans);
  render();
}

/** 同源多意图（连环：使用【铁索连环】/重铸）切换：重新匹配对应引擎候选，旧意图下的预览/目标失效。 */
function onViewAsIntent(intent: ViewAsIntent): void {
  if (!viewAs || current?.kind !== 'use-card') return;
  const plans = deriveViewAsPlans(playableCards());
  const next = setViewAsIntent(plans, viewAs, intent);
  if (next === viewAs) return;
  viewAs = next;
  refreshViewAsSelection(plans);
  render();
}

/**
 * 右键确认出牌：ViewAs 模式下只有已匹配到引擎候选、且满足确定条件（目标选够）才提交；
 * 其余沿用原规则（出牌询问 + 右键的正是已选中牌 + 已满足确定条件）。始终走 submitCurrent(true)。
 */
function onCardConfirm(card: Card): void {
  const request = current;
  if (!request) return;
  if (viewAs && request.kind === 'use-card') {
    const plans = deriveViewAsPlans(playableCards());
    const matched = viewAsStatus(plans, viewAs).matched;
    if (!matched || play.card?.id !== matched.candidate.card.id || !canConfirmPlay(matched.candidate, play)) {
      render();
      return;
    }
    submitCurrent(true);
    return;
  }
  if (!canRightClickConfirm(request.kind, play, playCandidate(), card.id)) return;
  submitCurrent(true);
}

/**
 * 点击自己底栏装备槽（原件）：
 * 1. ViewAs 模式：再点丈八蛇矛退出；其余装备若属于当前技能计划则原位 toggle（可选/已选/不可点）；
 *    不属于当前技能但装备着丈八蛇矛且引擎给出 Spear 候选 → 干净切到丈八模式；
 * 2. 当前询问（成本弃牌 / 响应选源 / 改判选牌）确实把这张装备列为候选 → 与手牌同一 toggle/单牌即选路径；
 * 3. 普通出牌询问里装备丈八蛇矛且有 Spear 候选 → 进入丈八原位选牌模式。
 */
function onEquipClick(card: Card): void {
  const request = current;
  if (!request) return;
  if (viewAs) {
    if (viewAs.skill === 'Spear' && card.objectName === 'Spear') {
      exitViewAsMode();
      return;
    }
    const plans = deriveViewAsPlans(playableCards());
    const before = viewAs;
    const next = toggleViewAsPick(plans, before, card.id);
    if (next !== before) {
      viewAs = next;
      refreshViewAsSelection(plans);
      render();
      return;
    }
    // 属于当前技能计划但此刻不可加入（如已选满 / 意图未定）→ 吞掉点击；不改走武器入口
    if (viewAsSourceUniverse(plans, before.skill).has(card.id)) return;
    if (card.objectName === 'Spear' && canArmWeapon(human, request, playableCards())) {
      enterViewAsMode('Spear');
    }
    return;
  }
  const playable = playableCards();
  if (playable.some((each) => each.card.id === card.id)) {
    handleCardPick(card);
    return;
  }
  if (card.objectName === 'Spear' && canArmWeapon(human, request, playable)) {
    enterViewAsMode('Spear');
  }
}

function onTileClick(player: Player): void {
  const request = current;
  if (request?.kind === 'player-chosen') {
    if (!request.candidates.some((each) => each.seat === player.seat)) return;
    humanAgent.submit(player);
    current = undefined;
    render();
    return;
  }
  if (request?.kind === 'players-chosen') {
    if (!request.candidates.some((each) => each.seat === player.seat)) return;
    const already = chosenPlayers.some((each) => each.seat === player.seat);
    if (already) chosenPlayers = chosenPlayers.filter((each) => each.seat !== player.seat);
    else if (chosenPlayers.length < request.max) chosenPlayers = [...chosenPlayers, player];
    render();
    return;
  }
  const candidate = playCandidate();
  if (!candidate) return;
  // 用**按当前选择重算**的目标集判定，而不是引擎那份贪心候选
  play = toggleTarget({ card: candidate.card, targets: legalTargetsFor(candidate) }, play, player);
  render();
}

/** 确定 / 取消。`ok=false` 在普通询问按「放弃」交给引擎；ViewAs 模式内取消只退出模式、不提交也不扣牌。 */
function submitCurrent(ok: boolean): void {
  const request = current;
  if (!request) return;
  if (!ok && viewAs && request.kind === 'use-card') {
    exitViewAsMode();
    return;
  }
  switch (request.kind) {
    case 'use-card': {
      const answer = ok ? playAnswer(playCandidate(), play) : null;
      if (ok && !answer) return;
      humanAgent.submit(answer);
      break;
    }
    case 'card':
      humanAgent.submit(ok ? cardAnswer(play) : null);
      break;
    case 'discard': {
      const answer = ok ? discardAnswer(discard, request.req.count) : null;
      if (request.req.allowCancel) {
        // 转化选源牌：取消 = 放弃本次转化（交空数组，引擎不扣牌）；确定但未选够不提交
        if (ok && !answer) return;
        humanAgent.submit(answer ?? []);
      } else {
        // 普通弃牌**没有「放弃」这一说**——引擎要求恰好 N 张，交空数组会抛「弃置张数错误」
        // 把整局打掉。所以「取消」按「弃最前面的 N 张」托管。
        humanAgent.submit(answer ?? request.req.candidates.slice(0, request.req.count));
      }
      break;
    }
    case 'skill-invoke':
      humanAgent.submit(ok);
      break;
    case 'select-cards': {
      if (ok && !canConfirmCards(discard, request.req.min, request.req.max)) return;
      // forced（拼点目标方亮牌 / 好施强制给牌）：不可取消；未选足/超时按最优顺序自动托管
      // （拼点出最大点、好施先给废牌），不再机械取候选前 min 张
      if (!ok && request.req.forced) {
        humanAgent.submit(forcedFallback(request.req));
      } else {
        humanAgent.submit(ok ? [...discard.cards] : null);
      }
      break;
    }
    case 'player-chosen':
      humanAgent.submit(null);
      break;
    case 'players-chosen':
      humanAgent.submit(ok ? [...chosenPlayers] : null);
      break;
    // `card-chosen` 与 `choice` 由选择面板直接应答，不走这里
    default:
      break;
  }
  resetInteractionState();
  table.hideChooser();
  render();
}

/**
 * 技能按钮统一入口（手牌左侧）：
 * - active：交回现有 humanAgent.submit({skill}) → engine room.invokeActiveSkill；
 * - invoke：引擎正询问 SkillInvoke，确认走 submitCurrent(true)；
 * - viewAs（奇袭/武圣/龙胆/国色/乱击/双雄/断粮/连环/火计…）：点击进入该技能原位选牌模式（按下态），
 *   再点同一技能钮退出；不再替玩家选第一张虚拟候选。切换另一可用技能 = 以新模式重新开始。
 */
function onSkillClick(skill: string): void {
  const request = current;
  if (!request) return;
  const playable = playableCards();
  const button = buildSkillButtons(human, request, playable, viewAs?.skill).find((each) => each.skill === skill);
  if (!button || !button.enabled) return;
  if (button.action === 'active') {
    const options =
      request.kind === 'use-card'
        ? ((request.req as { activeSkills?: readonly { skill: string }[] }).activeSkills ?? [])
        : [];
    if (!options.some((option) => option.skill === skill)) return;
    viewAs = null;
    humanAgent.submit({ skill });
    return;
  }
  if (button.action === 'invoke') {
    submitCurrent(true);
    return;
  }
  if (button.action === 'viewAs') {
    if (viewAs?.skill === skill) {
      exitViewAsMode();
      return;
    }
    enterViewAsMode(skill);
  }
}

/** 把一次询问摆到界面上。**每一类都要有落点**——漏掉一类，那条询问就永远收不到答复 */
function present(request: UiRequest | undefined): void {
  if (!request) return;
  current = request;
  play = emptyPlay;
  viewAs = null;
  discard = emptyDiscard;
  chosenPlayers = [];
  gx = request.kind === 'guanxing' ? { top: [...request.req.cards], bottom: [] } : null;
  table.hideChooser();
  startCountdownTicker();
  render();
  // 两个自检都要等**牌桌真的有内容**才有意义（开局那一帧手牌还是空的）
  if (request.kind === 'use-card' && !checked && debugMode()) {
    checked = true;
    if (debugMode() === 'overlap') reportOverlap();
    if (debugMode() === 'interaction') reportInteraction();
  }
}

/** 询问结清（含 30s 超时托管）：把「等你操作」的状态一起清掉，否则红条会一直停在
 * 「轮到你」，之后点确定还会抛「当前没有等待中的询问」 */
function clearPendingUi(): void {
  stopCountdownTicker();
  askStartedAt = undefined;
  // **不能因为 `current` 已空就早退**：面板类询问（二选一/选牌）在应答时先清 `current`
  // 再 submit，早退会漏清 `lastAsked`；超时那条路上 `current` 还在，必须连面板一起收掉
  current = undefined;
  lastAsked = undefined;
  play = emptyPlay;
  viewAs = null;
  discard = emptyDiscard;
  chosenPlayers = [];
  gx = null;
  table.hideChooser();
  render();
}

// ── 开一局 / 重开新局（phase41） ─────────────────────────────────────────────
//
// 不用整页刷新：每次 beginGame 都新建 Room、Player（含新 HumanAgent/AiAgent）、重算人类座位、
// 清零日志/终局结算/选择/hover 等全部 UI 状态，并让 Table 在同一 #stage 上整套重建骨架。
// generation 是“这一局”的代号：旧局的 presenter 停留、剪贴板回调、超时托管、startSession 收尾
// 都先核对它，过期一律忽略；旧 HumanAgent 被 dispose 后不再应答旧引擎。

/** 清掉一局的全部界面/日志/选择/终局状态（beginGame 与返回设置共用，避免旧局残留） */
function resetRoundState(): void {
  stopCountdownTicker();
  askStartedAt = undefined;
  history = [];
  pendingLog = [];
  outcome = undefined;
  aimed = new Set();
  feed = [];
  feedSeq = 0;
  subtitle = '';
  arrows = [];
  turnSeat = undefined;
  effect = undefined;
  lastAsked = undefined;
  checked = false;
  current = undefined;
  play = emptyPlay;
  viewAs = null;
  discard = emptyDiscard;
  chosenPlayers = [];
  grace = undefined;
  gx = null;
  gxPanel.classList.remove('open');
  gxPanel.textContent = '';
}

function beginGame(): void {
  // 丢弃上一局：先停掉旧询问的兜底计时器/界面回调与 UI 倒计时刷新，再换代号
  resetRoundState();
  if (sessionGate.current > 0) humanAgent.dispose();
  const gen = sessionGate.startNext();

  room = new Room({ seed, presenter: makePresenter(gen) });
  // phase44：每次人类操作的思考时限来自开局设置（30/60/120 秒 → 30000/60000/120000；不限时 → 0 不设定时器）
  humanAgent = new HumanAgent(timeoutMsFor(activeTimer));
  humanAgent.onRequest = (pending) => {
    if (!sessionGate.isCurrent(gen)) return;
    present(narrowRequest(pending.kind, pending.payload));
  };
  humanAgent.onSettled = () => {
    if (!sessionGate.isCurrent(gen)) return;
    clearPendingUi();
  };

  // **人类坐哪**：
  // - 5–8 人：主公固定在 0 号位（`Room.start()` 从主公起跑），人类若永远坐 0 号位就**永远是主公**
  //   ——玩不到忠臣/反贼/内奸。用房间的随机源挑座位，所以同一个种子仍然是同一局。
  //   **无论指不指定座位，都先消费一次随机**：不消费的话，`?seat=` 会让随机流整体错位。
  // - 1v1（2 人）：先手由引擎随机抽主公决定，人类固定 0 号位即可同时玩到先手（主公）与后手
  //   （反贼）。这里**不消费**随机数，选座的随机与先后手无关。
  let humanSeat = 0;
  if (seatCount > 2) {
    const randomSeat = room.rng.pick([...Array(seatCount).keys()]) ?? 0;
    const wantedSeat = Number(params.get('seat'));
    // `Number('abc')` 是 NaN，而 NaN 过不了 `Math.min/max` —— 会算出「没有人类玩家」这种局面，
    // 界面在解引用人类时直接抛错、页面空白。非有限数一律当作「没指定」。
    humanSeat =
      params.get('seat') !== null && Number.isFinite(wantedSeat)
        ? Math.max(0, Math.min(seatCount - 1, wantedSeat))
        : randomSeat;
  } else if (params.get('seat') !== null && Number.isFinite(Number(params.get('seat')))) {
    // 2 人局允许 `?seat=1` 把人类放到 1 号位（调试用）；默认 0
    humanSeat = Math.max(0, Math.min(seatCount - 1, Number(params.get('seat'))));
  }

  players = [];
  for (let seat = 0; seat < seatCount; seat += 1) {
    const isHuman = seat === humanSeat;
    players.push(
      room.addPlayer(
        new Player(
          seat,
          seat,
          isHuman ? '你' : `电脑${seat}`,
          4,
          // 每次决策停一下：太快的话几台电脑的动作会糊成一片，人看不出是谁在做什么
          isHuman ? humanAgent : new AiAgent({ delayMs: 650 }),
        ),
      ),
    );
  }
  human = players[humanSeat]!;

  // 新局整套重建牌桌骨架（清旧日志/选将/终局覆盖层/tooltip/座位映射）；悬停信息卡只建一次
  table.mount(room.players, human);
  table.setPace(pace);
  stage.append(gxPanel);

  startSession(room, players)
    .then(() => {
      if (!sessionGate.isCurrent(gen)) return;
      // 「结束」一行由 `Notify.GameOver` 经 logEntries 写入，是最后一条——这里不再追加尾行
      render();
    })
    .catch((error: unknown) => {
      if (!sessionGate.isCurrent(gen)) return;
      const text = `★ 引擎抛错：${String(error)}`;
      const line: LogEntry = { kind: 'system', text };
      history.push(line);
      pendingLog.push(line);
      render();
    });
}

/**
 * 显式调试种子重开后把地址栏 `seed` 同步为当前实际种子（保留其它查询参数与 hash）。
 * 不这么做的话刷新/复制链接会回到旧起始局，地址栏与日志/导出名不一致。
 * 默认页面（无显式 seed）不加参数，继续每次 Web Crypto 新随机。
 */
function syncSeedToUrl(): void {
  try {
    const next = `${window.location.pathname}${withSeed(window.location.search, seed)}${window.location.hash}`;
    window.history.replaceState(window.history.state, '', next);
  } catch {
    // history API 不可用（受限沙箱/不透明源）：不阻塞重开，种子仍在内存、日志与导出名中
  }
}

/** 重开后新局选将层的指针短闩（phase41 r3）：单调时钟 600ms 滑动静默期，每次被吞的指针点击续期；键盘 Tab/Enter/Space（detail===0）不受影响 */
const RESTART_POINTER_LATCH_MS = 600;

/** 新一局种子：显式 `?seed=` 走后继 +1（并同步地址栏）；默认页面重新向 Web Crypto 取新种子 */
function advanceSeedForNextGame(): void {
  seed = nextGameSeed(seed, explicitSeedMode);
  if (explicitSeedMode) syncSeedToUrl();
}

/** 终局「重新开始」：只有本局已结束（outcome 已到）才受理；沿用当前模式与时限，不重置配置 */
function restartGame(): void {
  if (outcome === undefined) return;
  advanceSeedForNextGame();
  beginGame();
  table.latchChooserPointer(RESTART_POINTER_LATCH_MS);
}

/**
 * phase44：从设置页点「开始游戏」。首次进入直接用页面加载时的种子；此前已开过局
 * （重新开始或返回设置后再开）按同一新局种子规则前进，避免显式种子重放同一局。
 */
function startFromSetup(setup: GameSetup): void {
  const hasPreviousGame = sessionGate.current > 0;
  seatCount = seatsForMode(setup.mode);
  activeTimer = setup.timer;
  if (hasPreviousGame) advanceSeedForNextGame();
  // 只有终局「重新开始」需要 phase41 指针短闩（按钮坐标与新候选重叠）；设置页「开始游戏」不启用短闩，
  // 鼠标点开始后可立即点选武将，不与键盘路径产生 600ms 的差异。
  beginGame();
}

/**
 * 终局「更改设置」：只有本局已结束才受理；清掉旧局计时器/迟到回调/日志/结算/选择状态，
 * 回到 #stage 内的设置页并预选当前模式与时限（用户可直接改并重新开始）。
 */
function returnToSetup(): void {
  if (outcome === undefined) return;
  resetRoundState();
  if (sessionGate.current > 0) humanAgent.dispose();
  // 换代号：旧局的 presenter 异步收尾与定时器回调全部过期，不能写进设置页或下一局
  sessionGate.startNext();
  const preset: GameSetup = presetForRuntime({ seats: seatCount, timer: activeTimer });
  table.showSetup(preset, startFromSetup);
  table.setPace(pace);
}

// phase44：普通根 URL 先显示设置；显式旧调试 URL（players/seed/... 且无 setup=1）仍直接开局
if (launch.startInSetup) {
  table.showSetup(launch.preset, startFromSetup);
  table.setPace(pace);
} else {
  beginGame();
}
