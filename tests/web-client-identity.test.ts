import { describe, expect, it } from 'vitest';
import {
  parseServerMessage,
  type PlayerView,
  type PromptBody,
  type RoleKey,
  type ServerMessage,
} from '../src/protocol';
import {
  LOCAL_MARK_NOTE,
  cycleIdentityMark,
  nextLocalRoleMark,
  pruneIdentityMarks,
  type IdentityMarks,
} from '../src/web/client/identity';
import { createInteractionState } from '../src/web/client/interaction';
import { reduceClient, type ClientState } from '../src/web/client/store';
import { buildSeatIdentity, buildViewModel } from '../src/web/client/view-model';
import { connectedState, deliver, f, rawFixture } from './web-client-support';

/**
 * phase48 纯客户端身份与本地标记测试：
 * - 本地标记循环/独立/重置完全在 ClientState 纯 reducer（绝不发协议，不改 viewer/logs/wire）；
 * - v3 identity 帧在选将前提供权威 ViewerState；选将面板/牌桌徽章模型区分官方公开与本地猜测；
 * - 真实揭晓（阵亡/终局）清标记并显示真相；主公/本人/已揭晓不可标记。
 */

function pv(
  seat: number,
  name: string,
  controller: 'human' | 'ai',
  role: RoleKey | null,
  isLord: boolean,
  overrides: Partial<PlayerView> = {},
): PlayerView {
  return {
    seat,
    name,
    controller,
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
    role,
    isLord,
    ...overrides,
  };
}

function fivePlayers(viewerRole: RoleKey | null): PlayerView[] {
  return [
    pv(0, '电脑0', 'ai', 'lord', true, { distanceFromViewer: 1 }),
    pv(1, '电脑1', 'ai', null, false, { distanceFromViewer: 1 }),
    pv(2, '你', 'human', viewerRole, false),
    pv(3, '电脑3', 'ai', null, false, { distanceFromViewer: 1 }),
    pv(4, '电脑4', 'ai', null, false, { distanceFromViewer: 1 }),
  ];
}

/** 模拟选将完成后的权威 ViewerState：所有玩家已有武将（S48-01 可标前置条件）。 */
function withGenerals(players: readonly PlayerView[]): PlayerView[] {
  const ids = ['caocao', 'sunquan', 'liubei', 'guanyu', 'zhangfei'];
  return players.map((player) => ({ ...player, generalId: player.generalId ?? ids[player.seat % ids.length]! }));
}

function startedFrame(
  seq: number,
  gameId: string,
  viewerSeat: number,
  players: readonly PlayerView[],
  mode: '1v1' | 'identity5' = players.length === 2 ? '1v1' : 'identity5',
): Extract<ServerMessage, { t: 'started' }> {
  const raw = {
    v: 3,
    t: 'started',
    seq,
    gameId,
    viewerSeat,
    setup: { mode, timer: 'unlimited', seatCount: players.length, seed: 42, explicitSeed: true },
    players: players.map((p) => ({ seat: p.seat, name: p.name, controller: p.controller })),
  };
  const parsed = parseServerMessage(raw);
  if (!parsed.ok || parsed.value.t !== 'started') throw new Error(`started rejected: ${parsed.ok ? '' : parsed.message}`);
  return parsed.value;
}

function identityFrame(
  seq: number,
  players: readonly PlayerView[],
): Extract<ServerMessage, { t: 'identity' }> {
  const parsed = parseServerMessage({
    v: 3,
    t: 'identity',
    seq,
    state: { turnSeat: null, players, hand: [], viewerAttackRange: 1 },
  });
  if (!parsed.ok || parsed.value.t !== 'identity') throw new Error(`identity rejected: ${parsed.ok ? '' : parsed.message}`);
  return parsed.value;
}

function eventFrame(
  seq: number,
  players: readonly PlayerView[],
  turnSeat: number | null = 0,
): Extract<ServerMessage, { t: 'event' }> {
  const parsed = parseServerMessage({
    v: 3,
    t: 'event',
    seq,
    event: {
      kind: 'turn-started',
      seat: turnSeat ?? 0,
      extra: false,
      turn: 1,
      state: { turnSeat, players, hand: [], viewerAttackRange: 1 },
    },
  });
  if (!parsed.ok || parsed.value.t !== 'event') throw new Error(`event rejected: ${parsed.ok ? '' : parsed.message}`);
  return parsed.value;
}

function generalSelectionPrompt(seq: number, seat: number): Extract<ServerMessage, { t: 'prompt' }> {
  const choices = ['caocao', 'liubei', 'sunquan', 'guanyu', 'zhangfei'];
  const raw = rawFixture('prompt-choice');
  raw.seq = seq;
  raw.requestId = 'p1';
  raw.timer = { mode: 'unlimited' };
  const prompt = f(raw.prompt);
  prompt.seat = seat;
  prompt.skill = 'general-selection';
  prompt.choices = choices;
  prompt.hint = {};
  const view = f(prompt.view);
  view.banner = { text: '请选择你的武将', tone: 'act' };
  view.panelTitle = '选择你的武将';
  view.choiceLabels = choices.map((value) => ({ value, label: value }));
  const parsed = parseServerMessage(raw);
  if (!parsed.ok || parsed.value.t !== 'prompt') throw new Error(`prompt rejected: ${parsed.ok ? '' : parsed.message}`);
  return parsed.value;
}

function promptClosedFrame(seq: number, requestId = 'p1'): Extract<ServerMessage, { t: 'promptClosed' }> {
  const parsed = parseServerMessage({ v: 3, t: 'promptClosed', seq, requestId, reason: 'answered' });
  if (!parsed.ok || parsed.value.t !== 'promptClosed') throw new Error('promptClosed rejected');
  return parsed.value;
}

function gameOverFrame(seq: number, roles: readonly RoleKey[]): Extract<ServerMessage, { t: 'gameOver' }> {
  const parsed = parseServerMessage({
    v: 3,
    t: 'gameOver',
    seq,
    outcome: {
      winnerSeats: [0, 2],
      revealedRoles: roles.map((role, seat) => ({ seat, role })),
      turn: 9,
    },
  });
  if (!parsed.ok || parsed.value.t !== 'gameOver') throw new Error(`gameOver rejected: ${parsed.ok ? '' : parsed.message}`);
  return parsed.value;
}

function stateAtSelection(players: readonly PlayerView[], viewerSeat = 2): ClientState {
  let state = connectedState();
  state = reduceClient(state, { type: 'local/startSent' });
  state = deliver(state, startedFrame(1, 'g1', viewerSeat, players));
  state = deliver(state, identityFrame(2, players));
  const prompt = generalSelectionPrompt(3, viewerSeat);
  state = deliver(state, prompt);
  return state;
}

function statePlaying(players: readonly PlayerView[], viewerSeat = 2): ClientState {
  let state = connectedState();
  state = reduceClient(state, { type: 'local/startSent' });
  state = deliver(state, startedFrame(1, 'g1', viewerSeat, players));
  state = deliver(state, identityFrame(2, players));
  state = deliver(state, eventFrame(3, withGenerals(players)));
  return state;
}

function cycle(state: ClientState, seat: number): ClientState {
  return reduceClient(state, { type: 'local/cycleIdentityMark', seat });
}

const prompt = (state: ClientState): PromptBody | undefined => state.game.activePrompt?.prompt;

describe('phase48 本地身份标记纯逻辑', () => {
  it('循环 无标记 → 忠臣 → 反贼 → 内奸 → 无标记；不同座位独立；空结果不保留空壳', () => {
    expect(nextLocalRoleMark(undefined)).toBe('loyalist');
    expect(nextLocalRoleMark('loyalist')).toBe('rebel');
    expect(nextLocalRoleMark('rebel')).toBe('renegade');
    expect(nextLocalRoleMark('renegade')).toBeNull();

    let marks: IdentityMarks | undefined;
    marks = cycleIdentityMark(marks, 1, true);
    expect(marks).toEqual({ 1: 'loyalist' });
    marks = cycleIdentityMark(marks, 3, true);
    expect(marks).toEqual({ 1: 'loyalist', 3: 'loyalist' });
    marks = cycleIdentityMark(marks, 1, true);
    expect(marks).toEqual({ 1: 'rebel', 3: 'loyalist' });
    marks = cycleIdentityMark(marks, 1, true);
    expect(marks).toEqual({ 1: 'renegade', 3: 'loyalist' });
    marks = cycleIdentityMark(marks, 1, true);
    expect(marks).toEqual({ 3: 'loyalist' });
    marks = cycleIdentityMark(marks, 3, true);
    expect(marks).toEqual({ 3: 'rebel' });
    marks = cycleIdentityMark(marks, 3, true);
    expect(marks).toEqual({ 3: 'renegade' });
    marks = cycleIdentityMark(marks, 3, true);
    expect(marks).toBeUndefined();
    // 不允许/非法座位不改引用
    const held: IdentityMarks = { 1: 'rebel' };
    expect(cycleIdentityMark(held, 1, false)).toBe(held);
    expect(cycleIdentityMark(held, -1, true)).toBe(held);
    expect(cycleIdentityMark(held, 1.5, true)).toBe(held);
  });

  it('pruneIdentityMarks 只删已公开座位，保留仍隐藏的标记', () => {
    const marks: IdentityMarks = { 1: 'loyalist', 3: 'renegade' };
    expect(pruneIdentityMarks(marks, new Set([1]))).toEqual({ 3: 'renegade' });
    expect(pruneIdentityMarks(marks, new Set([3]))).toEqual({ 1: 'loyalist' });
    expect(pruneIdentityMarks(marks, new Set([1, 3]))).toBeUndefined();
    expect(pruneIdentityMarks(marks, new Set([0, 2]))).toBe(marks);
    expect(pruneIdentityMarks(undefined, new Set([1]))).toBeUndefined();
  });
});

describe('phase48 store：identity 帧 + 本地标记 reducer（绝不发送协议）', () => {
  it('identity 帧只设 viewer（不写日志/不占事件），选将前即可得到权威角色投影', () => {
    const players = fivePlayers('rebel');
    let state = connectedState();
    state = reduceClient(state, { type: 'local/startSent' });
    state = deliver(state, startedFrame(1, 'g1', 2, players));
    expect(state.game.viewer).toBeUndefined();
    expect(state.connection.phase).toBe('playing');
    state = deliver(state, identityFrame(2, players));
    expect(state.game.viewer?.players.map((p) => p.role)).toEqual(['lord', null, 'rebel', null, null]);
    expect(state.game.started?.viewerSeat).toBe(2);
    expect(state.game.logs).toEqual([]);
    expect(state.game.activePrompt).toBeUndefined();
    expect(state.wire.lastQueuedSeq).toBe(2);
  });

  it('S48-01 identity-only 阶段（started→identity、尚无选将 prompt 且本人武将未定）拒绝本地标记；权威武将出现后才可标', () => {
    const players = fivePlayers('rebel');
    let state = connectedState();
    state = reduceClient(state, { type: 'local/startSent' });
    state = deliver(state, startedFrame(1, 'g1', 2, players));
    state = deliver(state, identityFrame(2, players));
    expect(state.connection.phase).toBe('playing');
    expect(state.game.viewer?.players[2]?.generalId).toBeNull();
    expect(state.game.activePrompt).toBeUndefined();
    // identity-only：viewer 已存在、无 activePrompt，但本人武将未选定 → reducer 拒绝
    expect(cycle(state, 1)).toBe(state);
    expect(state.game.identityMarks).toBeUndefined();
    // 即使有后续事件仍无 self.generalId 也不可标
    state = deliver(state, eventFrame(3, withGenerals(players).map((p) => (p.seat === 2 ? { ...p, generalId: null } : p))));
    expect(state.game.viewer?.players[2]?.generalId).toBeNull();
    expect(cycle(state, 1)).toBe(state);
    expect(state.game.identityMarks).toBeUndefined();
    // 真实 game-started 类事件带来已选武将的权威 ViewerState 后才可标
    state = deliver(state, eventFrame(4, withGenerals(players)));
    expect(state.game.viewer?.players[2]?.generalId).toBeTruthy();
    const marked = cycle(state, 1);
    expect(marked.game.identityMarks).toEqual({ 1: 'loyalist' });
  });

  it('仅隐藏对手座位可循环本地标记；主公/本人/未知座位拒绝；不同座位独立；wire/viewer/logs 完全不变', () => {
    const base = statePlaying(fivePlayers('rebel'));
    const before = JSON.stringify({ wire: base.wire, viewer: base.game.viewer, logs: base.game.logs, started: base.game.started });
    // 主公/本人/不存在座位不可标记
    for (const seat of [0, 2, 9, -1, 1.5]) {
      const next = cycle(base, seat);
      expect(next, `seat ${seat}`).toBe(base);
    }
    let state = cycle(base, 1);
    expect(state.game.identityMarks).toEqual({ 1: 'loyalist' });
    expect(state.wire).toBe(base.wire);
    expect(state.game.viewer).toBe(base.game.viewer);
    expect(state.game.logs).toBe(base.game.logs);
    expect(JSON.stringify({ wire: state.wire, viewer: state.game.viewer, logs: state.game.logs, started: state.game.started })).toBe(before);

    state = cycle(state, 4);
    expect(state.game.identityMarks).toEqual({ 1: 'loyalist', 4: 'loyalist' });
    state = cycle(state, 1);
    expect(state.game.identityMarks).toEqual({ 1: 'rebel', 4: 'loyalist' });
    state = cycle(state, 1);
    expect(state.game.identityMarks).toEqual({ 1: 'renegade', 4: 'loyalist' });
    state = cycle(state, 1);
    expect(state.game.identityMarks).toEqual({ 4: 'loyalist' });
    state = cycle(state, 4);
    expect(state.game.identityMarks).toEqual({ 4: 'rebel' });
    state = cycle(state, 4);
    expect(state.game.identityMarks).toEqual({ 4: 'renegade' });
    state = cycle(state, 4);
    expect(state.game.identityMarks).toBeUndefined();
    expect('identityMarks' in state.game).toBe(false);
  });

  it('选将询问打开期间禁止本地标记；询问关闭后恢复；牌局跨事件保留仍隐藏座位的标记', () => {
    const players = fivePlayers('rebel');
    const selection = stateAtSelection(players);
    expect(prompt(selection)?.kind).toBe('choice');
    expect(cycle(selection, 1)).toBe(selection); // 选将面板期间不允许（牌桌被遮罩）
    let state = deliver(selection, promptClosedFrame(4));
    expect(state.game.activePrompt).toBeUndefined();
    // promptClosed 只关面板；本人武将尚未进入权威 ViewerState（generalId 仍 null）→ 仍不可标
    expect(cycle(state, 1)).toBe(state);
    const playingPlayers = withGenerals(players);
    state = deliver(state, eventFrame(5, playingPlayers));
    state = cycle(state, 1);
    state = cycle(state, 3);
    expect(state.game.identityMarks).toEqual({ 1: 'loyalist', 3: 'loyalist' });
    // 普通回合/摸牌事件不动仍隐藏的标记
    const nextPlayers = playingPlayers.map((p) => (p.seat === 0 ? { ...p, hp: 3 } : p));
    state = deliver(state, eventFrame(6, nextPlayers));
    expect(state.game.identityMarks).toEqual({ 1: 'loyalist', 3: 'loyalist' });
  });

  it('真实揭晓（阵亡角色非空）自动清该座位标记，仅保留仍隐藏座位；已公开不可再标', () => {
    const players = withGenerals(fivePlayers('rebel'));
    let state = deliver(stateAtSelection(players), promptClosedFrame(4));
    state = deliver(state, eventFrame(5, players));
    state = cycle(state, 1);
    state = cycle(state, 3);
    expect(state.game.identityMarks).toEqual({ 1: 'loyalist', 3: 'loyalist' });
    const revealed = players.map((p) =>
      p.seat === 1 ? { ...p, alive: false, role: 'rebel' as RoleKey, hp: 0 } : p,
    );
    state = deliver(state, eventFrame(6, revealed));
    // 阵亡的 seat1 身份公开 → 只清 seat1 标记；seat3 仍隐藏保留
    expect(state.game.identityMarks).toEqual({ 3: 'loyalist' });
    expect(state.game.viewer?.players[1]?.role).toBe('rebel');
    expect(cycle(state, 1)).toBe(state);
    state = cycle(state, 3);
    expect(state.game.identityMarks).toEqual({ 3: 'rebel' });
    state = cycle(state, 3);
    state = cycle(state, 3);
    expect(state.game.identityMarks).toBeUndefined();
  });

  it('终局 gameOver 清空全部标记并揭晓；新 started / 新连接 / leave / 断线同样清空，不串旧局', () => {
    const players = withGenerals(fivePlayers('rebel'));
    let state = deliver(stateAtSelection(players), promptClosedFrame(4));
    state = deliver(state, eventFrame(5, players));
    state = cycle(state, 1);
    state = cycle(state, 3);
    const marked = state;

    const over = deliver(marked, gameOverFrame(6, ['lord', 'loyalist', 'rebel', 'rebel', 'renegade']));
    expect(over.game.identityMarks).toBeUndefined();
    expect(over.game.outcome?.revealedRoles).toHaveLength(5);
    expect(cycle(over, 1)).toBe(over);

    // 同连接重新开始：新 started（seq 沿旧水位）清空全部局态与标记
    const restarted = deliver(marked, startedFrame(6, 'g2', 2, players));
    expect(restarted.game.identityMarks).toBeUndefined();
    expect(restarted.game.viewer).toBeUndefined();
    expect(restarted.game.started?.gameId).toBe('g2');

    // 断线（本地 disconnect / 服务端 bye）清空
    const disconnected = reduceClient(marked, { type: 'local/disconnect', reason: 'socket closed', epoch: marked.connection.epoch });
    expect(disconnected.game.identityMarks).toBeUndefined();
    expect(disconnected.connection.phase).toBe('disconnected');
    const bye = deliver(marked, { v: 3, t: 'bye', reason: 'server-shutdown' });
    expect(bye.game.identityMarks).toBeUndefined();
    const protocolError = reduceClient(marked, { type: 'local/protocolError', reason: 'bad', epoch: marked.connection.epoch });
    expect(protocolError.game.identityMarks).toBeUndefined();

    // 返回设置 / 新连接：整份局态重建
    expect(reduceClient(marked, { type: 'local/leave' }).game.identityMarks).toBeUndefined();
    expect(reduceClient(marked, { type: 'local/newConnection' }).game.identityMarks).toBeUndefined();
    expect(marked.game.identityMarks).toEqual({ 1: 'loyalist', 3: 'loyalist' }); // reducer 不可变
  });
});

describe('phase48 view-model：选将前/牌桌身份徽章与本地猜测区分', () => {
  it('5 人局人类非主公：选将面板显示「你的身份：反贼」与「主公：电脑0」；选将期间座位徽章本人/主公/未知正确，未知暂不可标', () => {
    const state = stateAtSelection(fivePlayers('rebel'));
    const vm = buildViewModel(state, createInteractionState(), 0);
    expect(vm.table.selfIdentity).toMatchObject({ role: 'rebel', text: '反贼', label: '你的身份：反贼' });
    expect(vm.chooser?.identity).toMatchObject({
      lordSeat: 0,
      lordName: '电脑0',
      lordIsSelf: false,
      lordLabel: '主公：电脑0',
      self: { role: 'rebel', label: '你的身份：反贼' },
    });
    const bySeat = new Map(vm.table.seats.map((s) => [s.player.seat, s.identity]));
    expect(bySeat.get(0)).toMatchObject({ kind: 'lord', role: 'lord', text: '主公', mark: null, markable: false });
    expect(bySeat.get(0)!.ariaLabel).toContain('主公：电脑0');
    expect(bySeat.get(2)).toMatchObject({ kind: 'self', role: 'rebel', text: '反贼', mark: null, markable: false });
    for (const seat of [1, 3, 4]) {
      expect(bySeat.get(seat)).toMatchObject({ kind: 'hidden', role: null, text: '身份未知', mark: null, markable: false });
      const ident = bySeat.get(seat)!;
      for (const text of [ident.ariaLabel, ident.title]) {
        expect(text).toContain(LOCAL_MARK_NOTE);
        expect(text).toContain('当前阶段不可标记');
        expect(text).not.toContain('点击');
        expect(text).not.toContain('循环');
      }
    }
  });

  it('人类主公：选将与看板都明确本人主公；其余对手未知；开始后所有未知对手可标且显示「标记：X」', () => {
    const players = [
      pv(0, '你', 'human', 'lord', true),
      pv(1, '电脑1', 'ai', null, false, { distanceFromViewer: 1, generalId: 'caocao', kingdom: 'wei' }),
      pv(2, '电脑2', 'ai', null, false, { distanceFromViewer: 1 }),
      pv(3, '电脑3', 'ai', null, false, { distanceFromViewer: 1 }),
      pv(4, '电脑4', 'ai', null, false, { distanceFromViewer: 1 }),
    ];
    const selection = stateAtSelection(players, 0);
    let vm = buildViewModel(selection, createInteractionState(), 0);
    expect(vm.table.selfIdentity).toMatchObject({ role: 'lord', label: '你的身份：主公' });
    expect(vm.chooser?.identity).toMatchObject({ lordLabel: '主公：你', lordIsSelf: true, self: { role: 'lord' } });
    for (const seat of [1, 2, 3, 4]) {
      expect(vm.table.seats.find((s) => s.player.seat === seat)!.identity).toMatchObject({ kind: 'hidden', text: '身份未知', markable: false });
    }
    // 选将完成 → 牌桌可标（需权威 ViewerState 已带本人武将）
    let state = deliver(selection, promptClosedFrame(4));
    vm = buildViewModel(state, createInteractionState(), 0);
    expect(vm.chooser).toBeUndefined();
    expect(vm.table.seats.find((s) => s.player.seat === 1)!.identity.markable).toBe(false);
    state = deliver(state, eventFrame(5, withGenerals(players)));
    vm = buildViewModel(state, createInteractionState(), 0);
    for (const seat of [1, 2, 3, 4]) {
      expect(vm.table.seats.find((s) => s.player.seat === seat)!.identity.markable).toBe(true);
    }
    const expectedTexts = ['标记：忠臣', '标记：反贼', '标记：内奸', '身份未知'];
    const expectedMarks = ['loyalist', 'rebel', 'renegade', null];
    for (let i = 0; i < 4; i += 1) {
      state = cycle(state, 1);
      vm = buildViewModel(state, createInteractionState(), 0);
      const ident = vm.table.seats.find((s) => s.player.seat === 1)!.identity;
      expect(ident.kind).toBe('hidden');
      expect(ident.role).toBeNull();
      expect(ident.text).toBe(expectedTexts[i]);
      expect(ident.mark).toBe(expectedMarks[i]);
      expect(ident.markable).toBe(true);
      expect(ident.ariaLabel).toContain(LOCAL_MARK_NOTE);
      expect(ident.title).toContain(LOCAL_MARK_NOTE);
      // 其他座位独立保持未知
      expect(vm.table.seats.find((s) => s.player.seat === 2)!.identity.text).toBe('身份未知');
    }
  });

  it('1v1：电脑主公时本人反贼+主公公开（无隐藏可标）；人类主公时电脑反贼未知且可标', () => {
    const aiLordPlayers = [pv(0, '你', 'human', 'rebel', false), pv(1, '电脑1', 'ai', 'lord', true, { distanceFromViewer: 1 })];
    const selectionB = stateAtSelection(aiLordPlayers, 0);
    let vm = buildViewModel(selectionB, createInteractionState(), 0);
    expect(vm.table.selfIdentity).toMatchObject({ role: 'rebel', label: '你的身份：反贼' });
    expect(vm.chooser?.identity).toMatchObject({ lordLabel: '主公：电脑1', lordIsSelf: false, self: { role: 'rebel' } });
    expect(vm.table.seats.find((s) => s.player.seat === 1)!.identity).toMatchObject({ kind: 'lord', text: '主公', markable: false });
    const b = deliver(selectionB, promptClosedFrame(4));
    expect(cycle(b, 1)).toBe(b); // 主公不可标记

    const humanLordPlayers = [pv(0, '你', 'human', 'lord', true), pv(1, '电脑1', 'ai', null, false, { distanceFromViewer: 1 })];
    const selectionA = stateAtSelection(humanLordPlayers, 0);
    vm = buildViewModel(selectionA, createInteractionState(), 0);
    expect(vm.chooser?.identity).toMatchObject({ lordLabel: '主公：你', lordIsSelf: true, self: { role: 'lord' } });
    let a = deliver(selectionA, promptClosedFrame(4));
    expect(cycle(a, 1)).toBe(a);
    a = deliver(a, eventFrame(5, withGenerals(humanLordPlayers)));
    vm = buildViewModel(a, createInteractionState(), 0);
    expect(vm.chooser).toBeUndefined();
    expect(vm.table.seats.find((s) => s.player.seat === 1)!.identity).toMatchObject({ kind: 'hidden', text: '身份未知', markable: true });
    a = cycle(a, 1);
    a = cycle(a, 1);
    vm = buildViewModel(a, createInteractionState(), 0);
    expect(vm.table.seats.find((s) => s.player.seat === 1)!.identity).toMatchObject({ kind: 'hidden', text: '标记：反贼', mark: 'rebel', markable: true });
  });

  it('阵亡/终局真实揭晓：官方实心「已揭晓：X」覆盖猜测且不可标；buildSeatIdentity 对残留猜测绝不伪装成真相', () => {
    const players = withGenerals(fivePlayers('rebel'));
    let state = deliver(stateAtSelection(players), promptClosedFrame(4));
    state = deliver(state, eventFrame(5, players));
    state = cycle(state, 1);
    state = cycle(state, 3);
    // 直接函数守卫：即使传入残留 marks，已公开 role 的主公/揭晓座位也不显示猜测
    const revealedDirect = buildSeatIdentity(
      { seat: 1, name: '电脑1', role: 'loyalist', isLord: false },
      2,
      { 1: 'renegade' },
      undefined,
      true,
    );
    expect(revealedDirect).toMatchObject({ kind: 'revealed', role: 'loyalist', text: '已揭晓：忠臣', mark: null, markable: false });
    const lordDirect = buildSeatIdentity({ seat: 0, name: '电脑0', role: 'lord', isLord: true }, 2, { 0: 'rebel' }, undefined, true);
    expect(lordDirect).toMatchObject({ kind: 'lord', text: '主公', mark: null, markable: false });

    // 终局：全部座位真相公开，标记已清，不能标
    const over = deliver(state, gameOverFrame(6, ['lord', 'loyalist', 'rebel', 'rebel', 'renegade']));
    const vm = buildViewModel(over, createInteractionState(), 0);
    expect(over.game.identityMarks).toBeUndefined();
    const bySeat = new Map(vm.table.seats.map((s) => [s.player.seat, s.identity]));
    expect(bySeat.get(0)).toMatchObject({ kind: 'lord', text: '主公', markable: false });
    expect(bySeat.get(1)).toMatchObject({ kind: 'revealed', role: 'loyalist', text: '已揭晓：忠臣', mark: null, markable: false });
    expect(bySeat.get(2)).toMatchObject({ kind: 'self', role: 'rebel', text: '反贼', markable: false });
    expect(bySeat.get(3)).toMatchObject({ kind: 'revealed', role: 'rebel', text: '已揭晓：反贼', mark: null, markable: false });
    expect(bySeat.get(4)).toMatchObject({ kind: 'revealed', role: 'renegade', text: '已揭晓：内奸', mark: null, markable: false });
    expect(vm.chooser).toBeUndefined();
  });
});

describe('phase48 H48-02/S48-01 禁用态与选将前窗口', () => {
  it('H48-02 buildSeatIdentity(markableEnabled=false) 的 aria/title 无点击/循环承诺；已标写当前不可切换；可标时才含动作', () => {
    const unmarked = buildSeatIdentity({ seat: 1, name: '电脑1', role: null, isLord: false }, 2, undefined, undefined, false);
    expect(unmarked).toMatchObject({ kind: 'hidden', role: null, text: '身份未知', mark: null, markable: false });
    for (const text of [unmarked.ariaLabel, unmarked.title]) {
      expect(text).toContain('电脑1');
      expect(text).toContain(LOCAL_MARK_NOTE);
      expect(text).toContain('当前阶段不可标记');
      expect(text).not.toContain('点击');
      expect(text).not.toContain('循环');
    }
    const marked = buildSeatIdentity({ seat: 1, name: '电脑1', role: null, isLord: false }, 2, { 1: 'loyalist' }, undefined, false);
    expect(marked).toMatchObject({ kind: 'hidden', text: '标记：忠臣', mark: 'loyalist', markable: false });
    for (const text of [marked.ariaLabel, marked.title]) {
      expect(text).toContain('电脑1');
      expect(text).toContain('忠臣');
      expect(text).toContain(LOCAL_MARK_NOTE);
      expect(text).toContain('当前不可切换');
      expect(text).not.toContain('点击');
      expect(text).not.toContain('循环');
    }
    const enabled = buildSeatIdentity({ seat: 1, name: '电脑1', role: null, isLord: false }, 2, undefined, undefined, true);
    expect(enabled.markable).toBe(true);
    expect(enabled.ariaLabel).toContain('点击');
    expect(enabled.title).toContain('点击');
    // 官方公开/已揭晓仍保持准确非动作语义
    const lord = buildSeatIdentity({ seat: 0, name: '电脑0', role: 'lord', isLord: true }, 2, undefined, undefined, false);
    expect(lord).toMatchObject({ kind: 'lord', text: '主公', markable: false });
    expect(lord.ariaLabel).toContain('主公：电脑0');
    expect(lord.ariaLabel).not.toContain('点击');
    const revealed = buildSeatIdentity({ seat: 1, name: '电脑1', role: 'rebel', isLord: false }, 2, undefined, undefined, false);
    expect(revealed).toMatchObject({ kind: 'revealed', text: '已揭晓：反贼', markable: false });
    expect(revealed.ariaLabel).toContain('已揭晓真实身份：电脑1 是反贼');
    expect(revealed.ariaLabel).not.toContain('点击');
  });

  it('S48-01 identity-only 状态 view 不可标且 aria 非动作；权威 self.generalId 出现后才可标', () => {
    const players = fivePlayers('rebel');
    let state = connectedState();
    state = reduceClient(state, { type: 'local/startSent' });
    state = deliver(state, startedFrame(1, 'g1', 2, players));
    state = deliver(state, identityFrame(2, players));
    let vm = buildViewModel(state, createInteractionState(), 0);
    const before = vm.table.seats.find((s) => s.player.seat === 1)!.identity;
    expect(before).toMatchObject({ kind: 'hidden', text: '身份未知', markable: false });
    expect(before.ariaLabel).not.toContain('点击');
    expect(before.title).not.toContain('点击');
    expect(before.ariaLabel).toContain('当前阶段不可标记');
    expect(cycle(state, 1)).toBe(state);
    expect(state.game.identityMarks).toBeUndefined();
    // 选将完成后（真实 game-started 事件带来武将）才可标
    state = deliver(state, eventFrame(3, withGenerals(players)));
    vm = buildViewModel(state, createInteractionState(), 0);
    expect(vm.table.seats.find((s) => s.player.seat === 1)!.identity.markable).toBe(true);
    state = cycle(state, 1);
    expect(state.game.identityMarks).toEqual({ 1: 'loyalist' });
    vm = buildViewModel(state, createInteractionState(), 0);
    expect(vm.table.seats.find((s) => s.player.seat === 1)!.identity).toMatchObject({ text: '标记：忠臣', markable: true });
    expect(vm.table.seats.find((s) => s.player.seat === 1)!.identity.ariaLabel).toContain('点击');
  });
});
