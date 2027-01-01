import type { ClientMessage, DisplayMessage, PlayerView, ServerMessage, StartSetup, ViewerState } from '../protocol';
import { InteractionController } from './client/interaction';
import { PACE_STORAGE_KEY, resolvePace, type Pace } from './client/pace';
import { RESTART_POINTER_LATCH_MS } from './client/pointer-latch';
import { ReplayRunner, type RenderInfo, type ReplayScheduler } from './client/replay';
import {
  AUTO_STARTED_KEY,
  AUTO_STARTED_VALUE,
  explicitSuccessor,
  formStartSetup,
  presetFromStarted,
  resolveLaunch,
  withSeedInLocation,
  type GameSetup,
} from './client/setup';
import {
  canRequestRestart,
  createClientState,
  reduceClient,
  type ClientAction,
  type ClientState,
  type StartedInfo,
} from './client/store';
import { PromptTimerRunner, type IntervalScheduler } from './client/timers';
import { buildViewModel } from './client/view-model';
import { WsTransport, TransportError, type FetchLike, type HistoryLike, type LocationLike, type TransportCloseEvent, type TransportErrorEvent, type WebSocketFactory } from './transport/ws';
import { reportInteraction, reportOverlap, debugMode } from './ui/debug';
import { GuanxingPanel } from './ui/guanxing';
import { watchStage } from './ui/stage';
import { Table } from './ui/table';

/**
 * phase46 C1：远程客户端薄编排（不切旧入口；由 C2 的新 main/入口调用 `startRemoteApp`）。
 *
 * 职责只有接线：WsTransport ↔ reduceClient(store) ↔ ReplayRunner ↔ InteractionController ↔
 * buildViewModel ↔ Table/Guanxing DOM；规则/计时权威/随机种子/日志脱敏全部在服务端。
 * 不 import engine/ai/server/shared 规则；不发送本地 fallback；到 0 只是显示。
 */

export interface AppScheduler extends ReplayScheduler, IntervalScheduler {}

export interface RemoteAppOptions {
  readonly stage?: HTMLElement;
  /** 默认 window.location.search；便于切换/测试注入 */
  readonly search?: string;
  readonly now?: () => number;
  readonly scheduler?: AppScheduler;
  readonly fetchImpl?: FetchLike;
  readonly location?: LocationLike;
  readonly history?: HistoryLike;
  readonly createWebSocket?: WebSocketFactory;
  readonly clientVersion?: string;
}

export interface RemoteAppHandle {
  /** 停止所有定时器/关闭连接/移除键盘监听（不删除 DOM；供 C2 重建/测试清理） */
  destroy(): void;
  /** 不可变调试快照：每次返回 structuredClone 深拷贝，调用方不可改内部 store 引用 */
  getState(): ClientState;
}

function isDisplayMessage(message: ServerMessage): message is DisplayMessage {
  switch (message.t) {
    case 'identity':
    case 'started':
    case 'event':
    case 'log':
    case 'prompt':
    case 'promptClosed':
    case 'gameOver':
      return true;
    default:
      return false;
  }
}

function browserScheduler(): AppScheduler {
  return {
    scheduleTimeout: (fn, ms) => window.setTimeout(fn, ms),
    cancelScheduledTimeout: (handle) => window.clearTimeout(handle as number),
    afterPaint: (fn) =>
      typeof window.requestAnimationFrame === 'function' ? window.requestAnimationFrame(() => fn()) : window.setTimeout(fn, 0),
    cancelAfterPaint: (handle) => {
      if (typeof window.cancelAnimationFrame === 'function' && typeof handle === 'number') window.cancelAnimationFrame(handle);
      else window.clearTimeout(handle as number);
    },
    scheduleInterval: (fn, ms) => window.setInterval(fn, ms),
    cancelInterval: (handle) => window.clearInterval(handle as number),
  };
}

export function startRemoteApp(options: RemoteAppOptions = {}): RemoteAppHandle {
  const stage = options.stage ?? document.getElementById('stage');
  if (!stage) throw new Error('startRemoteApp: missing #stage');
  const loc: LocationLike = options.location ?? (window.location as unknown as LocationLike);
  const hist: HistoryLike = options.history ?? (window.history as unknown as HistoryLike);
  const search = options.search ?? (window.location.search || '');
  const now = options.now ?? (() => performance.now());
  const scheduler = options.scheduler ?? browserScheduler();
  const debug = debugMode();

  let destroyed = false;
  let state: ClientState = createClientState();
  let transport: WsTransport | null = null;
  let pendingStart: StartSetup | undefined;
  let lastRequestSetup: StartSetup | undefined;
  let lastStartedSetup: StartedInfo['setup'] | undefined;
  let startSentThisConnection = false;
  let armLatchOnNextStarted = false;
  let mountedKey: string | undefined;
  let mountedReal = false;
  let placeholderKey = '';
  let placeholderViewer: ViewerState | undefined;
  let chooserShown = false;
  let logCursor = 0;
  let debugChecked = false;
  let timerRequestToken: string | undefined;
  let lastAckedSent = 0;

  const readAutoStarted = (): boolean => {
    try {
      return window.sessionStorage.getItem(AUTO_STARTED_KEY) === AUTO_STARTED_VALUE;
    } catch {
      return false;
    }
  };
  const writeAutoStarted = (): void => {
    try {
      window.sessionStorage.setItem(AUTO_STARTED_KEY, AUTO_STARTED_VALUE);
    } catch {
      // 存储不可用：本页仍可玩，只是刷新不保留闸门（回普通根仍设置）
    }
  };
  const readStoredPace = (): string | null => {
    try {
      return window.localStorage.getItem(PACE_STORAGE_KEY);
    } catch {
      return null;
    }
  };
  const writeStoredPace = (next: Pace): void => {
    try {
      window.localStorage.setItem(PACE_STORAGE_KEY, next);
    } catch {
      // 禁存环境仅本次生效
    }
  };

  let pace: Pace = resolvePace(new URLSearchParams(search).get('pace'), readStoredPace());
  const launch = resolveLaunch(search, readAutoStarted());
  let currentPreset: GameSetup = launch.preset;
  let currentPrefillSeed: number | undefined = launch.prefillSeed;

  const dispatch = (action: ClientAction): void => {
    state = reduceClient(state, action);
    if (action.type === 'local/ack' && state.wire.ackedSeq > lastAckedSent) {
      lastAckedSent = state.wire.ackedSeq;
      transport?.send({ v: 3, t: 'ack', seq: lastAckedSent });
    }
  };

  let querySeq = 0;
  const controller = new InteractionController({
    send: sendClientMessage,
    nextQueryId: () => {
      querySeq += 1;
      return `q${querySeq}`;
    },
  });

  const table = new Table(
    stage,
    {
      onCard: (cardId) => {
        controller.clickCard(cardId);
        refreshUi();
      },
      onCardConfirm: (cardId) => {
        controller.rightClickCard(cardId);
        refreshUi();
      },
      onEquipClick: (cardId, objectName) => {
        controller.clickEquip(cardId, objectName);
        refreshUi();
      },
      onTile: (seat) => {
        controller.clickSeat(seat);
        refreshUi();
      },
      onConfirm: () => {
        controller.confirm();
        refreshUi();
      },
      onCancel: () => {
        controller.cancel();
        refreshUi();
      },
      onCopyLog: () => copyLog(),
      onExportLog: () => exportLog(),
      onSkill: (skill) => {
        controller.clickSkill(skill);
        refreshUi();
      },
      onPace: () => togglePace(),
      onRestart: () => handleRestart(),
      onChangeSetup: () => returnToSetup(),
      // phase49 M3：中央选牌/五谷全部先改本机草稿（零协议帧），唯一确认按钮才提交。
      onPick: (key) => {
        controller.pick(key, state.game.grace, viewerSeat());
        refreshUi();
      },
      onPickConfirm: () => {
        controller.confirm(state.game.grace, viewerSeat());
        refreshUi();
      },
      onPickClear: () => {
        controller.clearPick();
        refreshUi();
      },
      onViewAsIntent: (intent) => {
        controller.setViewAsIntent(intent);
        refreshUi();
      },
      onIdentityMark: (seat) => {
        // 仅本地 UI 标记：只派发纯 reducer 本地动作，不发任何协议帧、不改 rules/日志
        dispatch({ type: 'local/cycleIdentityMark', seat });
        refreshUi();
      },
    },
    { now },
  );
  const gx = new GuanxingPanel(stage);

  function sendClientMessage(message: ClientMessage): void {
    if (message.t === 'queryTargets') {
      dispatch({
        type: 'local/querySent',
        queryId: message.queryId,
        requestId: message.requestId,
        optionId: message.optionId,
        selectedSeats: message.selectedSeats,
      });
    }
    transport?.send(message);
  }

  const replay = new ReplayRunner({
    scheduler,
    clock: { now },
    getState: () => state,
    dispatch,
    render: (next, info) => {
      state = next;
      renderFromReplay(info);
    },
    pace: () => pace,
    onFault: (reason) => {
      handleReplayFault(reason);
    },
  });

  const timerRunner = new PromptTimerRunner(now, scheduler, () => {
    if (destroyed) return;
    // 只刷计时显示节点（banner / 全屏面板 / 观星 timer），不整套 sync、不重建候选、到 0 不发送
    const vm = buildViewModel(state, controller.getState(), now());
    table.syncTimer(vm.table.banner, vm.pick, vm.table.decisionDock);
    gx.updateTimer(vm.guanxing?.timer);
  });

  watchStage(stage);
  if (debug) {
    Object.assign(window, { __ggDebug: { overlap: reportOverlap, interaction: reportInteraction } });
  }

  // ── 键盘：Q 触发第一个可用技能钮；Esc 只退出原位 ViewAs 模式（旧 main 语义） ─────────────
  const onKeyDown = (event: KeyboardEvent): void => {
    if (destroyed || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === 'Escape') {
      // phase49 M3：中央选牌/五谷草稿只清本机高亮（零帧，不发放弃）；ViewAs 仍退出原位模式。
      const draft = controller.getState();
      if (draft.play.viewAs !== null || draft.pick?.selected !== undefined) {
        event.preventDefault();
        controller.escape();
        refreshUi();
      }
      return;
    }
    if (event.key === 'q' || event.key === 'Q') {
      if (!state.game.activePrompt) return;
      if (controller.getState().promptKind === 'choose-card') return;
      const vm = buildViewModel(state, controller.getState(), now());
      const first = vm.table.skillButtons.find((button) => button.enabled);
      if (!first) return;
      event.preventDefault();
      controller.clickSkill(first.skill);
      refreshUi();
    }
  };
  window.addEventListener('keydown', onKeyDown);

  // ── 小工具 ────────────────────────────────────────────────────────────────
  function viewerSeat(): number {
    return state.game.started?.viewerSeat ?? 0;
  }

  /**
   * 选将/决策 prompt 先于首个 ViewerState 到达时的展示占位：只由 started.players (SeatRef) 派生无武将空座位，
   * 供选择面板有牌桌骨架/计时节点可挂；真实 game-started 事件到达后立即用权威 ViewerState 重新 mount。
   */
  function placeholderForStarted(): ViewerState | undefined {
    const started = state.game.started;
    if (!started) return undefined;
    const key = `${state.connection.epoch}:${started.gameId}`;
    if (placeholderKey === key && placeholderViewer) return placeholderViewer;
    const players: PlayerView[] = started.players.map((seat) => ({
      seat: seat.seat,
      name: seat.name,
      controller: seat.controller,
      generalId: null,
      kingdom: null,
      hp: 4,
      maxHp: 4,
      alive: true,
      dying: false,
      faceDown: false,
      chained: false,
      phase: 'notActive',
      handCount: 0,
      equips: [],
      judgeZone: [],
      buqu: [],
      role: null,
      isLord: false,
    }));
    placeholderViewer = { turnSeat: null, players, hand: [] };
    placeholderKey = key;
    return placeholderViewer;
  }

  function mountTable(players: readonly PlayerView[], real: boolean): void {
    const key = `${state.connection.epoch}:${state.game.gameId ?? ''}`;
    table.mount(players, viewerSeat());
    gx.attach();
    mountedKey = key;
    mountedReal = real;
    logCursor = 0;
    chooserShown = false;
    debugChecked = false;
    table.setPace(pace);
    if (armLatchOnNextStarted) {
      armLatchOnNextStarted = false;
      table.latchChooserPointer(RESTART_POINTER_LATCH_MS);
    }
  }

  function stopTimer(): void {
    timerRunner.stop();
    timerRequestToken = undefined;
  }

  function manageTimer(): void {
    const active = state.game.activePrompt;
    if (!active) {
      if (timerRequestToken !== undefined) stopTimer();
      return;
    }
    const token = `${state.connection.epoch}:${active.requestId}`;
    if (timerRequestToken === token) return;
    timerRequestToken = token;
    timerRunner.start(active.timer);
  }

  function syncSeedUrl(started: StartedInfo): void {
    if (!started.setup.explicitSeed) return;
    try {
      const next = withSeedInLocation({ pathname: loc.pathname, search: loc.search, hash: loc.hash }, started.setup.seed);
      hist.replaceState((hist as { readonly state?: unknown }).state ?? null, '', next);
    } catch {
      // history API 受限：种子仍在内存/日志/导出名，不阻塞
    }
  }

  function appendLogs(): void {
    const logs = state.game.logs;
    if (logCursor > logs.length) logCursor = 0;
    for (; logCursor < logs.length; logCursor += 1) {
      const entry = logs[logCursor];
      if (entry) table.log(entry);
    }
  }

  function presentSetup(preset: GameSetup, prefillSeed: number | undefined, notice?: string): void {
    currentPreset = preset;
    currentPrefillSeed = prefillSeed;
    stopTimer();
    replay.abort();
    controller.reset();
    mountedKey = undefined;
    mountedReal = false;
    chooserShown = false;
    logCursor = 0;
    armLatchOnNextStarted = false;
    gx.reset();
    table.showSetup(
      preset,
      (setup, seed) => handleSetupStart(setup, seed),
      {
        ...(prefillSeed !== undefined ? { prefillSeed } : {}),
        ...(notice ? { notice } : {}),
      },
    );
    table.setPace(pace);
  }

  function handleSetupStart(setup: GameSetup, prefillSeed: number | undefined): void {
    currentPreset = setup;
    // phase49 M1：点开始即进入连接态并恢复独立日志列；setup-connecting 让设置画布按舞台容器等比收进左列，
    // 不再用整屏视口单位硬裁。失败由 presentSetup 重建并回整屏 setup-active；选将/牌局由 Table.mount 清连接态。
    const root = stage?.parentElement ?? document.body;
    root.classList.remove('setup-active');
    root.classList.add('setup-connecting');
    const startSetup = formStartSetup(setup.mode, setup.timer, prefillSeed);
    startNewConnection(startSetup);
  }

  function detachTransport(closeSocket: boolean): void {
    const current = transport;
    transport = null;
    pendingStart = undefined;
    if (current && closeSocket) {
      try {
        current.close();
      } catch {
        // 已关闭
      }
    }
  }

  function startNewConnection(setup: StartSetup): void {
    if (destroyed) return;
    const old = transport;
    transport = null;
    if (old) {
      try {
        old.close();
      } catch {
        // ignore
      }
    }
    replay.abort();
    stopTimer();
    controller.reset();
    pendingStart = setup;
    lastRequestSetup = setup;
    startSentThisConnection = false;
    lastAckedSent = 0;
    armLatchOnNextStarted = false;
    dispatch({ type: 'local/newConnection' });
    const epoch = state.connection.epoch;
    const created = new WsTransport({
      epoch,
      ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
      location: loc,
      history: hist,
      ...(options.createWebSocket ? { createWebSocket: options.createWebSocket } : {}),
      clientVersion: options.clientVersion ?? '0.1.0',
      onMessage: (message, messageEpoch) => handleTransportMessage(created, message, messageEpoch),
      onClose: (event) => handleTransportClose(created, event),
      onError: (event) => handleTransportError(created, event),
    });
    transport = created;
    created.start().catch((error: unknown) => {
      if (destroyed || transport !== created) return;
      const failure = error instanceof TransportError ? error : new TransportError('unreachable', '无法连接本机服务，请确认服务已启动后重试');
      handleStartupFailure(failure);
    });
  }

  function maybeSendPendingStart(conn: WsTransport): void {
    if (startSentThisConnection || !pendingStart) return;
    startSentThisConnection = true;
    writeAutoStarted();
    const setup = pendingStart;
    pendingStart = undefined;
    if (conn.send({ v: 3, t: 'start', setup })) {
      dispatch({ type: 'local/startSent' });
    }
  }

  function handleTransportMessage(conn: WsTransport, message: ServerMessage, epoch: number): void {
    if (destroyed || transport !== conn || epoch !== state.connection.epoch) return;
    if (isDisplayMessage(message)) {
      replay.enqueue(message);
      return;
    }
    dispatch({ type: 'server', epoch, message });
    if (message.t === 'hello') {
      maybeSendPendingStart(conn);
      return;
    }
    if (message.t === 'targets') {
      controller.handleTargets(message);
      refreshUi();
      return;
    }
    if (message.t === 'error') {
      controller.handleError(message.code, message.ref);
      if (state.connection.phase === 'disconnected' || state.connection.phase === 'protocol-error') {
        enterTerminalFault(true);
        return;
      }
      if (message.code === 'INVALID_SETUP' && state.connection.phase === 'lobby' && state.game.gameId === undefined) {
        failStartupToSetup(message.message);
        return;
      }
      if (message.ref?.command === 'restart') armLatchOnNextStarted = false;
      refreshUi();
      return;
    }
    if (message.t === 'bye') {
      enterTerminalFault(true);
    }
  }

  function handleTransportClose(conn: WsTransport, event: TransportCloseEvent): void {
    if (destroyed || transport !== conn) return;
    if (event.userInitiated || event.epoch !== state.connection.epoch) return;
    if (state.connection.phase === 'disconnected' || state.connection.phase === 'protocol-error' || state.connection.phase === 'idle') return;
    dispatch({ type: 'local/disconnect', reason: event.reason ? `连接已关闭（${event.reason}）` : '连接已关闭', epoch: event.epoch });
    enterTerminalFault(false);
  }

  function handleTransportError(conn: WsTransport, event: TransportErrorEvent): void {
    if (destroyed || transport !== conn || event.epoch !== state.connection.epoch) return;
    if (state.connection.phase === 'disconnected' || state.connection.phase === 'protocol-error' || state.connection.phase === 'idle') return;
    if (event.kind === 'protocol-error') dispatch({ type: 'local/protocolError', reason: event.message, epoch: event.epoch });
    else dispatch({ type: 'local/disconnect', reason: event.message, epoch: event.epoch });
    enterTerminalFault(true);
  }

  function handleReplayFault(_reason: string): void {
    if (destroyed) return;
    // ReplayRunner 已 dispatch local/protocolError；这里只收尾连接/定时器/界面
    enterTerminalFault(true);
  }

  function handleStartupFailure(failure: TransportError): void {
    if (destroyed) return;
    const current = transport;
    transport = null;
    pendingStart = undefined;
    if (current) {
      try {
        current.close();
      } catch {
        // ignore
      }
    }
    replay.abort();
    stopTimer();
    controller.reset();
    if (mountedKey !== undefined) {
      // 重连尝试失败：留在断开态（可重试），不自动重试、不回设置
      if (state.connection.phase !== 'disconnected' && state.connection.phase !== 'protocol-error' && state.connection.phase !== 'idle') {
        dispatch({ type: 'local/disconnect', reason: failure.message, epoch: state.connection.epoch });
      }
      showFaultOverlay();
      return;
    }
    if (state.connection.phase !== 'idle') dispatch({ type: 'local/leave' });
    presentSetup(currentPreset, currentPrefillSeed, failure.message);
  }

  function failStartupToSetup(message: string): void {
    detachTransport(true);
    replay.abort();
    stopTimer();
    controller.reset();
    if (state.connection.phase !== 'idle') dispatch({ type: 'local/leave' });
    presentSetup(currentPreset, currentPrefillSeed, message || '开局设置无效，请重试');
  }

  function showFaultOverlay(): void {
    const vm = buildViewModel(state, controller.getState(), now());
    const fault = vm.fault;
    const title = fault?.phase === 'protocol-error' ? '协议错误' : '连接已断开';
    const lines: string[] = [fault?.text ?? '连接已断开，本局已结束，不会自动恢复'];
    if (fault?.reason) lines.push(fault.reason);
    gx.close();
    table.showFault(title, lines);
    table.setRestartPending(false);
    chooserShown = true;
  }

  function enterTerminalFault(closeSocket: boolean): void {
    replay.abort();
    stopTimer();
    controller.reset();
    detachTransport(closeSocket);
    if (mountedKey !== undefined) {
      showFaultOverlay();
    } else {
      const reason = state.connection.reason;
      presentSetup(currentPreset, currentPrefillSeed, '连接已断开，本局已结束，不会自动恢复。请重新开始。' + (reason ? `（${reason}）` : ''));
    }
  }

  function handleRestart(): void {
    if (destroyed) return;
    if (state.connection.phase === 'disconnected' || state.connection.phase === 'protocol-error') {
      reconnectNewGame();
      return;
    }
    if (!canRequestRestart(state)) return;
    const conn = transport;
    if (!conn || !conn.isOpen) return;
    if (!conn.send({ v: 3, t: 'restart' })) return;
    dispatch({ type: 'local/restartRequested' });
    armLatchOnNextStarted = true;
    refreshUi();
  }

  function planReconnect(): StartSetup | undefined {
    const started = lastStartedSetup;
    const request = lastRequestSetup;
    if (!started) return request;
    let base: StartSetup;
    if (request) {
      base = request;
    } else {
      const debug: { players?: 2 | 5 | 6 | 7 | 8 } = {};
      if (started.mode === 'identity5' && started.seatCount >= 5 && started.seatCount <= 8) {
        debug.players = started.seatCount as 5 | 6 | 7 | 8;
      }
      base = { mode: started.mode, timer: started.timer, ...(Object.keys(debug).length > 0 ? { debug } : {}) };
    }
    if (started.explicitSeed) {
      return { ...base, mode: started.mode, timer: started.timer, seed: explicitSuccessor(started.seed) };
    }
    const { seed: _dropSeed, ...rest } = base;
    return { ...rest, mode: started.mode, timer: started.timer };
  }

  function reconnectNewGame(): void {
    const plan = planReconnect();
    if (!plan) {
      returnToSetup();
      return;
    }
    startNewConnection(plan);
  }

  function returnToSetup(): void {
    if (destroyed) return;
    const started = state.game.started;
    const preset = started ? presetFromStarted(started.setup) : currentPreset;
    const prefill = started ? (started.setup.explicitSeed ? explicitSuccessor(started.setup.seed) : undefined) : currentPrefillSeed;
    const current = transport;
    transport = null;
    pendingStart = undefined;
    if (current) {
      if (current.isOpen) current.send({ v: 3, t: 'leave' });
      try {
        current.close();
      } catch {
        // ignore
      }
    }
    replay.abort();
    stopTimer();
    controller.reset();
    dispatch({ type: 'local/leave' });
    presentSetup(preset, prefill);
  }

  function togglePace(): void {
    pace = pace === 'fast' ? 'slow' : 'fast';
    writeStoredPace(pace);
    table.setPace(pace);
  }

  function flashButton(id: string, text: string): void {
    const node = document.getElementById(id);
    if (!node) return;
    const original = node.dataset.label ?? node.textContent ?? '';
    node.dataset.label = original;
    node.textContent = text;
    const gameMark = `${state.connection.epoch}:${state.game.gameId ?? ''}`;
    window.setTimeout(() => {
      if (destroyed) return;
      if (`${state.connection.epoch}:${state.game.gameId ?? ''}` !== gameMark) return;
      node.textContent = original;
    }, 1200);
  }

  function logText(): string {
    return state.game.logs.map((entry) => entry.text).join('\n');
  }

  function copyLog(): void {
    const text = logText();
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
        () => flashButton('btnCopyLog', '已复制'),
        () => {
          fallback();
          flashButton('btnCopyLog', '已复制');
        },
      );
    } else {
      fallback();
      flashButton('btnCopyLog', '已复制');
    }
  }

  function exportLog(): void {
    const seed = state.game.started?.setup.seed ?? 'unknown';
    const text = `${logText()}\n`;
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `sanguosha-log-seed-${seed}.txt`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    flashButton('btnExportLog', '已导出');
  }

  function refreshUi(): void {
    if (destroyed) return;
    if (state.connection.phase === 'disconnected' || state.connection.phase === 'protocol-error') {
      if (mountedKey !== undefined) showFaultOverlay();
      return;
    }
    if (mountedKey === undefined) return;
    if (!state.game.viewer && !placeholderForStarted()) return;
    appendLogs();
    paintCurrent();
  }

  function maybeRunDebug(): void {
    if (!debug || debugChecked) return;
    const active = state.game.activePrompt;
    if (!active) return;
    if (active.prompt.kind !== 'play' && active.prompt.kind !== 'use-card') return;
    debugChecked = true;
    if (debug === 'overlap') reportOverlap();
    if (debug === 'interaction') void reportInteraction();
  }

  function paintCurrent(): void {
    if (destroyed) return;
    const active = state.game.activePrompt;
    const closed = state.game.lastPromptClosed;
    // phase49 F49-01：权威五谷态先对账（Picked 接管/他人选走/Finished/终局 → 清已确认 pending）；
    // promptClosed 只在 answered 时保活已确认乐观，timeout/cancelled/新局/无关闭信息一律清。
    controller.reconcileGraceAuthority(state.game.outcome !== undefined ? undefined : state.game.grace, viewerSeat());
    controller.syncPrompt(
      active
        ? { requestId: active.requestId, prompt: active.prompt, timer: active.timer }
        : undefined,
      active === undefined && state.game.outcome === undefined && closed !== undefined
        ? { requestId: closed.requestId, reason: closed.reason }
        : undefined,
    );
    const placeholder = state.game.viewer ? undefined : placeholderForStarted();
    const vmState: ClientState = placeholder ? { ...state, game: { ...state.game, viewer: placeholder } } : state;
    const vm = buildViewModel(vmState, controller.getState(), now());
    if (vm.fault) {
      stopTimer();
      gx.close();
      table.showNotice(undefined);
      table.showFault(vm.fault.phase === 'protocol-error' ? '协议错误' : '连接已断开', [
        vm.fault.text,
        ...(vm.fault.reason ? [vm.fault.reason] : []),
      ]);
      chooserShown = true;
      return;
    }
    table.sync(vm.table, vm.pick);
    table.showNotice(vm.notice);

    if (vm.reveal) {
      gx.close();
      table.showReveal(vm.reveal);
      chooserShown = true;
    } else if (vm.chooser) {
      gx.close();
      table.showChooser(vm.chooser, (value) => {
        // general-selection：choose 只改本机草稿；其它 choice/choose-card 仍即时提交（phase49 M1）。
        controller.choose(value);
        refreshUi();
      }, () => {
        controller.confirm();
        refreshUi();
      });
      chooserShown = true;
    } else if (chooserShown) {
      table.hideChooser();
      chooserShown = false;
    }
    table.setRestartPending(state.game.restartPending);

    if (vm.guanxing) {
      gx.render(vm.guanxing, {
        onMove: (side, index, dir) => {
          controller.gxMove(side, index, dir);
          refreshUi();
        },
        onSend: (from, index) => {
          controller.gxSend(from, index);
          refreshUi();
        },
        onConfirm: () => {
          controller.gxConfirm();
          refreshUi();
        },
        onCancel: () => {
          controller.gxCancel();
          refreshUi();
        },
      });
    } else {
      gx.close();
    }

    manageTimer();
    maybeRunDebug();
  }

  function renderFromReplay(info: RenderInfo): void {
    if (destroyed) return;
    if (info.frame === 'log' && info.duringHold) {
      // event hold 进行中到达的 log：只追加日志栏，不整套 sync（不重播动画、不打断焦点）
      appendLogs();
      return;
    }
    if (state.game.started && info.frame === 'started') {
      lastStartedSetup = state.game.started.setup;
      syncSeedUrl(state.game.started);
    }
    if (!state.game.viewer) {
      if (info.frame === 'started') {
        // 新局/重开首帧：旧表等首个 event 的完整 ViewerState 再整套重建；先停旧计时/清旧草稿
        pendingStart = undefined;
        controller.syncPrompt(undefined);
        stopTimer();
        logCursor = 0;
        chooserShown = false;
        gx.close();
      }
      if (state.game.outcome) {
        // 理论上 gameOver 前已有 ViewerState；保留最后画面即可
        return;
      }
      const placeholder = placeholderForStarted();
      if (!placeholder) return;
      if (state.game.activePrompt) {
        const key = `${state.connection.epoch}:${state.game.gameId ?? ''}`;
        if (mountedKey !== key || mountedReal) mountTable(placeholder.players, false);
        appendLogs();
        paintCurrent();
      }
      return;
    }
    const key = `${state.connection.epoch}:${state.game.gameId ?? ''}`;
    if (mountedKey !== key || !mountedReal) mountTable(state.game.viewer.players, true);
    appendLogs();
    paintCurrent();
  }

  // ── 启动 ──────────────────────────────────────────────────────────────────
  if (launch.startInSetup || !launch.start) {
    presentSetup(launch.preset, launch.prefillSeed);
  } else {
    currentPreset = launch.preset;
    currentPrefillSeed = launch.prefillSeed;
    startNewConnection(launch.start);
  }

  return {
    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      const root = stage?.parentElement ?? document.body;
      root.classList.remove('setup-active');
      root.classList.remove('setup-connecting');
      window.removeEventListener('keydown', onKeyDown);
      replay.abort();
      stopTimer();
      controller.reset();
      const current = transport;
      transport = null;
      pendingStart = undefined;
      if (current) {
        try {
          current.close();
        } catch {
          // ignore
        }
      }
    },
    getState(): ClientState {
      return structuredClone(state);
    },
  };
}
