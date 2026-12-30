import type {
  ByeReason,
  DisplayMessage,
  ErrorCode,
  ErrorRef,
  LogEntry,
  OutcomeView,
  PromptBody,
  PromptTimer,
  ServerMessage,
  ViewerState,
} from '../../protocol';
import { nextGraceState, type GraceState } from './grace';
import { cycleIdentityMark, pruneIdentityMarks, seatRoleRevealed, selfGeneralSelected, type IdentityMarks } from './identity';
import { applyPlaybackLog, clearTransient, createPlaybackState, reducePlayback, type PlaybackState, type TransientKind } from './playback';

/**
 * phase46 B：DTO 唯一真相的纯客户端 store（不碰 DOM / transport / 时钟）。
 *
 * - 每个入站服务端帧先由 transport `parseServerMessage` 校验，再交给 reduceClient；
 * - 展示帧（started/event/log/prompt/promptClosed/gameOver）按 wire seq 严格 FIFO：
 *   `seq <= lastQueuedSeq` 幂等忽略；`seq > lastQueuedSeq + 1` 是不可恢复缺口 → fail-closed
 *   进入 protocol-error（不猜、不跳过续玩）；hello/targets/error/bye 不占 seq；
 * - 同连接 restart：started.seq 沿旧 seq 继续，保留 wire 水位，按新 gameId 清空全部局内状态；
 * - phase48：`identity` 帧在选将前设置权威 ViewerState（只含本人/主公可见角色）；本地身份标记只存
 *   `game.identityMarks`（纯 reducer 本地动作，不进协议），新局/断线/离局/真实揭晓即清；
 * - 新连接/断开/致命错误递增 epoch，旧 epoch 的服务端帧一律丢弃；
 * - `ack(n)` 是累计已真正呈现且需停留的帧已停完的最高连续 seq（由 replay 调 local/ack 推进）。
 */

export type ConnectionPhase =
  | 'idle'
  | 'connecting'
  | 'helloing'
  | 'lobby'
  | 'starting'
  | 'playing'
  | 'finished'
  | 'disconnected'
  | 'protocol-error';

export interface HelloState {
  readonly protocol: 3;
  readonly serverVersion: string;
  readonly connectionId: string;
  readonly resumable: false;
}

export interface ConnectionState {
  readonly epoch: number;
  readonly phase: ConnectionPhase;
  readonly reason?: string;
  readonly byeReason?: ByeReason;
  readonly hello?: HelloState;
}

export interface WireState {
  readonly lastQueuedSeq: number;
  readonly appliedSeq: number;
  readonly ackedSeq: number;
}

export type StartedInfo = Omit<Extract<DisplayMessage, { t: 'started' }>, 'v' | 't' | 'seq'>;

export interface ActivePromptState {
  readonly requestId: string;
  readonly prompt: PromptBody;
  readonly timer: PromptTimer;
  /** 本地渲染时刻（单调时钟）；由 replay 在 prompt 渲染到可决策时写入 */
  readonly shownAt?: number;
}

export interface PendingQueryState {
  readonly queryId: string;
  readonly requestId: string;
  readonly optionId: string;
  readonly prefix: readonly number[];
}

export interface TargetsResultState {
  readonly queryId: string;
  readonly requestId: string;
  readonly optionId: string;
  readonly legalSeats: readonly number[];
}

export interface PromptClosedState {
  readonly requestId: string;
  readonly reason: 'answered' | 'timeout' | 'cancelled';
}

export interface GameState {
  readonly gameId?: string;
  readonly started?: StartedInfo;
  readonly viewer?: ViewerState;
  readonly outcome?: OutcomeView;
  readonly logs: readonly LogEntry[];
  readonly activePrompt?: ActivePromptState;
  readonly lastPromptClosed?: PromptClosedState;
  readonly pendingQuery?: PendingQueryState;
  readonly targets?: TargetsResultState;
  readonly playback: PlaybackState;
  readonly grace?: GraceState;
  /** 本地玩家对未公开对手的身份猜测标记（仅 UI 状态；绝不发送/不入日志） */
  readonly identityMarks?: IdentityMarks;
  readonly restartPending: boolean;
  readonly endedByDisconnect: boolean;
  readonly lastError?: { readonly code: ErrorCode; readonly message: string; readonly ref?: ErrorRef };
}

export interface ClientState {
  readonly connection: ConnectionState;
  readonly wire: WireState;
  readonly game: GameState;
}

function freshGame(): GameState {
  return {
    logs: [],
    playback: createPlaybackState(),
    restartPending: false,
    endedByDisconnect: false,
  };
}

export function createClientState(): ClientState {
  return {
    connection: { epoch: 0, phase: 'idle' },
    wire: { lastQueuedSeq: 0, appliedSeq: 0, ackedSeq: 0 },
    game: freshGame(),
  };
}

/** 致命错误码：进入断开态（取消 hold/计时/草稿/查询，旧 socket 作废） */
const FATAL_ERROR_CODES: ReadonlySet<ErrorCode> = new Set<ErrorCode>([
  'UNSUPPORTED_VERSION',
  'UNAUTHENTICATED',
  'SESSION_LIMIT',
  'PAYLOAD_TOO_LARGE',
  'SLOW_CONSUMER',
  'INTERNAL',
  'INVALID_MESSAGE',
]);

export function isFatalErrorCode(code: ErrorCode): boolean {
  return FATAL_ERROR_CODES.has(code);
}

function freshTransportState(epoch: number, phase: ConnectionPhase): ClientState {
  return {
    connection: { epoch, phase },
    wire: { lastQueuedSeq: 0, appliedSeq: 0, ackedSeq: 0 },
    game: freshGame(),
  };
}

function isTerminalPhase(phase: ConnectionPhase): boolean {
  return phase === 'disconnected' || phase === 'protocol-error';
}

function clearPromptScoped(game: GameState): GameState {
  const hasMarks = game.identityMarks !== undefined;
  if (
    game.activePrompt === undefined &&
    game.pendingQuery === undefined &&
    game.targets === undefined &&
    !game.restartPending &&
    game.endedByDisconnect &&
    !hasMarks
  ) {
    return game;
  }
  const { identityMarks: _dropMarks, ...rest } = game;
  return {
    ...rest,
    activePrompt: undefined,
    pendingQuery: undefined,
    targets: undefined,
    restartPending: false,
    endedByDisconnect: true,
  };
}

/** 写回本地标记集；undefined 表示无标记且不保留空壳字段。 */
function withIdentityMarks(game: GameState, marks: IdentityMarks | undefined): GameState {
  if (marks === undefined) {
    if (game.identityMarks === undefined) return game;
    const { identityMarks: _dropMarks, ...rest } = game;
    return rest;
  }
  return { ...game, identityMarks: marks };
}

/** 进入断开态：递增 epoch，清 prompt/查询/乐观草稿相关，保留最后画面/日志/outcome 供遮罩下显示 */
function disconnectState(
  state: ClientState,
  reason: string,
  extra?: { readonly byeReason?: ByeReason; readonly phase?: 'disconnected' | 'protocol-error'; readonly lastError?: GameState['lastError'] },
): ClientState {
  const epoch = state.connection.epoch + 1;
  const game0 = clearPromptScoped(state.game);
  const game = extra?.lastError !== undefined ? { ...game0, lastError: extra.lastError } : game0;
  return {
    ...state,
    connection: {
      epoch,
      phase: extra?.phase ?? 'disconnected',
      reason,
      ...(extra?.byeReason !== undefined ? { byeReason: extra.byeReason } : {}),
    },
    game,
  };
}

function gapState(state: ClientState, seq: number): ClientState {
  const expected = state.wire.lastQueuedSeq + 1;
  return disconnectState(state, `seq-gap: expected ${expected}, got ${seq}`, { phase: 'protocol-error' });
}

function setGame(state: ClientState, game: GameState, wire: WireState = state.wire): ClientState {
  return { ...state, wire, game };
}

function applyServer(state: ClientState, message: ServerMessage): ClientState {
  // ── 不占显示 seq 的控制帧 ────────────────────────────────────────────────
  if (message.t === 'hello') {
    if (isTerminalPhase(state.connection.phase)) return state;
    const hello: HelloState = {
      protocol: message.protocol,
      serverVersion: message.serverVersion,
      connectionId: message.connectionId,
      resumable: message.resumable,
    };
    const phase: ConnectionPhase =
      state.connection.phase === 'connecting' || state.connection.phase === 'helloing' || state.connection.phase === 'idle'
        ? 'lobby'
        : state.connection.phase;
    return { ...state, connection: { ...state.connection, phase, hello } };
  }
  if (message.t === 'targets') {
    const pending = state.game.pendingQuery;
    const active = state.game.activePrompt;
    if (!pending || !active) return state;
    if (pending.requestId !== active.requestId) return state;
    if (message.queryId !== pending.queryId || message.requestId !== pending.requestId || message.optionId !== pending.optionId) {
      return state;
    }
    return setGame(state, {
      ...state.game,
      pendingQuery: undefined,
      targets: {
        queryId: message.queryId,
        requestId: message.requestId,
        optionId: message.optionId,
        legalSeats: [...message.legalSeats],
      },
    });
  }
  if (message.t === 'error') {
    const lastError: GameState['lastError'] = { code: message.code, message: message.message, ...(message.ref !== undefined ? { ref: message.ref } : {}) };
    if (isFatalErrorCode(message.code)) {
      return disconnectState(state, `error:${message.code}`, { lastError });
    }
    if (message.code === 'INVALID_QUERY') {
      const pending = state.game.pendingQuery;
      const match = pending !== undefined && (message.ref?.queryId === undefined || message.ref.queryId === pending.queryId);
      const base = { ...state, game: { ...state.game, lastError, ...(match ? { pendingQuery: undefined } : {}) } };
      return base;
    }
    let game: GameState = { ...state.game, lastError };
    let phase = state.connection.phase;
    if (message.ref?.command === 'restart' && game.restartPending) {
      game = { ...game, restartPending: false };
    }
    if (message.ref?.command === 'start' && phase === 'starting') phase = 'lobby';
    return { ...state, connection: { ...state.connection, phase }, game };
  }
  if (message.t === 'bye') {
    if (isTerminalPhase(state.connection.phase)) return state;
    return disconnectState(state, `bye:${message.reason}`, { byeReason: message.reason });
  }

  // ── 展示帧：严格 seq FIFO ────────────────────────────────────────────────
  const seq = message.seq;
  if (seq <= state.wire.lastQueuedSeq) return state; // dup ≤ last 幂等
  if (seq !== state.wire.lastQueuedSeq + 1) return gapState(state, seq);

  const wire: WireState = { lastQueuedSeq: seq, appliedSeq: seq, ackedSeq: state.wire.ackedSeq };

  switch (message.t) {
    case 'started': {
      const { v: _v, t: _t, seq: _seq, ...info } = message;
      const game: GameState = {
        gameId: message.gameId,
        started: info,
        logs: [],
        playback: createPlaybackState(),
        restartPending: false,
        endedByDisconnect: false,
      };
      return {
        ...state,
        connection: { ...state.connection, phase: 'playing', ...(state.connection.reason !== undefined ? {} : {}) },
        wire,
        game,
      };
    }
    case 'identity': {
      // 选将前权威投影：只设 viewer（本人/主公公开角色），不写日志/不重放事件/不触碰本地标记
      return setGame(state, { ...state.game, viewer: message.state }, wire);
    }
    case 'event': {
      const event = message.event;
      const fresh = event.kind === 'game-started';
      const playback = reducePlayback(fresh ? createPlaybackState() : state.game.playback, event);
      const grace = fresh ? undefined : nextGraceState(state.game.grace, event);
      // 真实揭晓（阵亡等使投影 role 非空）后自动清掉该座位的本地猜测；仍隐藏的保留
      const revealedSeats = new Set<number>();
      for (const player of event.state.players) if (seatRoleRevealed(player)) revealedSeats.add(player.seat);
      const base: GameState = {
        ...state.game,
        viewer: event.state,
        playback,
        ...(grace !== undefined ? { grace } : { grace: undefined }),
      };
      return setGame(state, withIdentityMarks(base, pruneIdentityMarks(state.game.identityMarks, revealedSeats)), wire);
    }
    case 'log': {
      const entries = message.entries;
      const logs = entries.length > 0 ? [...state.game.logs, ...entries] : state.game.logs;
      const playback = applyPlaybackLog(state.game.playback, entries);
      return setGame(state, { ...state.game, logs, playback }, wire);
    }
    case 'prompt': {
      return setGame(state, {
        ...state.game,
        activePrompt: { requestId: message.requestId, prompt: message.prompt, timer: message.timer },
        pendingQuery: undefined,
        targets: undefined,
      }, wire);
    }
    case 'promptClosed': {
      const active = state.game.activePrompt;
      if (!active || active.requestId !== message.requestId) {
        // 旧/不匹配的 promptClosed 不污染当前询问，但仍消耗该 seq
        return setGame(state, state.game, wire);
      }
      return setGame(state, {
        ...state.game,
        activePrompt: undefined,
        pendingQuery: undefined,
        targets: undefined,
        lastPromptClosed: { requestId: message.requestId, reason: message.reason },
      }, wire);
    }
    case 'gameOver': {
      const { identityMarks: _dropMarks, ...restGame } = state.game;
      return {
        ...state,
        connection: { ...state.connection, phase: 'finished' },
        wire,
        game: {
          ...restGame,
          outcome: message.outcome,
          activePrompt: undefined,
          pendingQuery: undefined,
          targets: undefined,
          restartPending: false,
        },
      };
    }
    default:
      return state;
  }
}

export type ClientAction =
  | { readonly type: 'server'; readonly epoch: number; readonly message: ServerMessage }
  | { readonly type: 'local/newConnection'; readonly epoch?: number }
  | { readonly type: 'local/phase'; readonly phase: ConnectionPhase }
  | { readonly type: 'local/startSent' }
  | { readonly type: 'local/restartRequested' }
  | { readonly type: 'local/markPromptShown'; readonly requestId: string; readonly shownAt: number }
  | { readonly type: 'local/settleTransient'; readonly kind: TransientKind }
  | { readonly type: 'local/querySent'; readonly queryId: string; readonly requestId: string; readonly optionId: string; readonly selectedSeats: readonly number[] }
  | { readonly type: 'local/ack'; readonly seq: number }
  | { readonly type: 'local/cycleIdentityMark'; readonly seat: number }
  | { readonly type: 'local/disconnect'; readonly reason: string; readonly epoch?: number }
  | { readonly type: 'local/protocolError'; readonly reason: string; readonly epoch?: number }
  | { readonly type: 'local/leave' };

/** 只有 outcome 已有、未发送过 restart、且处于已结束连接态才允许发 restart */
export function canRequestRestart(state: ClientState): boolean {
  return state.connection.phase === 'finished' && state.game.outcome !== undefined && !state.game.restartPending && !state.game.endedByDisconnect;
}

/** 是否允许发送 answer/cancel/queryTargets（连接未断开、非终局、有当前 prompt 且非重启锁） */
export function isConnectedPhase(phase: ConnectionPhase): boolean {
  return !isTerminalPhase(phase) && phase !== 'idle';
}

export function reduceClient(state: ClientState, action: ClientAction): ClientState {
  switch (action.type) {
    case 'server': {
      if (action.epoch !== state.connection.epoch) return state; // 旧 epoch 帧丢弃
      return applyServer(state, action.message);
    }
    case 'local/newConnection': {
      const epoch = action.epoch !== undefined ? action.epoch : state.connection.epoch + 1;
      if (epoch <= state.connection.epoch) return state;
      return freshTransportState(epoch, 'connecting');
    }
    case 'local/phase': {
      if (isTerminalPhase(state.connection.phase)) return state;
      return { ...state, connection: { ...state.connection, phase: action.phase } };
    }
    case 'local/startSent': {
      if (isTerminalPhase(state.connection.phase)) return state;
      return { ...state, connection: { ...state.connection, phase: 'starting' } };
    }
    case 'local/restartRequested': {
      if (!canRequestRestart(state)) return state;
      return { ...state, game: { ...state.game, restartPending: true } };
    }
    case 'local/settleTransient': {
      const playback = clearTransient(state.game.playback, action.kind);
      if (playback === state.game.playback) return state;
      return setGame(state, { ...state.game, playback });
    }
    case 'local/markPromptShown': {
      const active = state.game.activePrompt;
      if (!active || active.requestId !== action.requestId) return state;
      if (active.shownAt === action.shownAt) return state;
      return setGame(state, { ...state.game, activePrompt: { ...active, shownAt: action.shownAt } });
    }
    case 'local/querySent': {
      const active = state.game.activePrompt;
      if (!active || active.requestId !== action.requestId) return state;
      if (isTerminalPhase(state.connection.phase)) return state;
      return setGame(state, {
        ...state.game,
        pendingQuery: {
          queryId: action.queryId,
          requestId: action.requestId,
          optionId: action.optionId,
          prefix: [...action.selectedSeats],
        },
        targets: undefined,
      });
    }
    case 'local/cycleIdentityMark': {
      // 仅本地 UI 标记：不发送协议、不改权威状态；仅牌局进行中且该座位仍隐藏时可推进
      if (state.connection.phase !== 'playing' || isTerminalPhase(state.connection.phase)) return state;
      if (state.game.outcome !== undefined) return state;
      const active = state.game.activePrompt?.prompt;
      if (active?.kind === 'choice' && active.skill === 'general-selection') return state;
      if (!Number.isInteger(action.seat) || action.seat < 0) return state;
      const viewer = state.game.viewer;
      if (!viewer) return state;
      const player = viewer.players.find((each) => each.seat === action.seat);
      if (!player) return state;
      const viewerSeat = state.game.started?.viewerSeat ?? viewer.players.find((each) => each.controller === 'human')?.seat;
      if (action.seat === viewerSeat) return state;
      // S48-01：本人武将尚未选定（started→identity 后、game-started 前）不得标记；与 view-model 同条件
      const self = viewer.players.find((each) => each.seat === viewerSeat);
      if (!selfGeneralSelected(self)) return state;
      if (seatRoleRevealed(player)) return state;
      const marks = cycleIdentityMark(state.game.identityMarks, action.seat, true);
      if (marks === state.game.identityMarks) return state;
      return setGame(state, withIdentityMarks(state.game, marks));
    }
    case 'local/ack': {
      if (isTerminalPhase(state.connection.phase) || state.connection.phase === 'idle') return state;
      if (!Number.isInteger(action.seq) || action.seq < 0) return state;
      const clamped = Math.min(action.seq, state.wire.lastQueuedSeq);
      if (clamped <= state.wire.ackedSeq) return state;
      return { ...state, wire: { ...state.wire, ackedSeq: clamped } };
    }
    case 'local/disconnect': {
      if (action.epoch !== undefined && action.epoch !== state.connection.epoch) return state;
      if (isTerminalPhase(state.connection.phase) || state.connection.phase === 'idle') return state;
      return disconnectState(state, action.reason);
    }
    case 'local/protocolError': {
      if (action.epoch !== undefined && action.epoch !== state.connection.epoch) return state;
      if (isTerminalPhase(state.connection.phase) || state.connection.phase === 'idle') return state;
      return disconnectState(state, action.reason, { phase: 'protocol-error' });
    }
    case 'local/leave': {
      if (state.connection.phase === 'idle' && state.game.gameId === undefined) return state;
      return freshTransportState(state.connection.epoch + 1, 'idle');
    }
    default:
      return state;
  }
}
