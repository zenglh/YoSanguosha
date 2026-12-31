import { describe, expect, it } from 'vitest';
import type { ClientMessage, ServerMessage } from '../src/protocol';
import { buildGraceView, type GraceState } from '../src/web/client/grace';
import {
  InteractionController,
  createInteractionState,
  type ActivePrompt,
} from '../src/web/client/interaction';
import { buildCentralPick } from '../src/web/client/pick';
import { buildViewModel } from '../src/web/client/view-model';
import type { ClientState } from '../src/web/client/store';
import {
  deliver,
  f,
  l,
  parseServerVariant,
  sessionWithViewer,
  viewerStateFromEventFixture,
} from './web-client-support';

/**
 * phase49 F49-01 回归：五谷确认后的已确认乐观项必须跨过 promptClosed(answered) → 权威 grace-picked 的窗口，
 * 期间中央舞台持续显示「你·已选」，不出现 takenDom 空窗/假标记；权威到达/否定/清场后精确清除。
 */

const VIEWER = viewerStateFromEventFixture();
const HAND = l(VIEWER.hand) as Record<string, unknown>[];
const CARD_BY_ID = new Map<number, Record<string, unknown>>(HAND.map((card) => [Number(card.id), { ...card }]));
const CARD1 = CARD_BY_ID.get(1)!; // slash spade 7
const CARD2 = CARD_BY_ID.get(2)!; // jink heart 2

interface Harness {
  readonly controller: InteractionController;
  readonly sent: ClientMessage[];
}
function harness(active: ActivePrompt): Harness {
  const sent: ClientMessage[] = [];
  const controller = new InteractionController({ send: (message) => sent.push(message) });
  controller.syncPrompt(active);
  return { controller, sent };
}

/** started1 + event2 + cards-revealed3 + prompt-choose-card(amazing_grace,p10)4 → 真实 store 状态与 active。 */
function wuguSession(): { state: ClientState; active: ActivePrompt; grace: GraceState } {
  let state = sessionWithViewer();
  const reveal = parseServerVariant('event-state-grace-distribution', (raw) => {
    raw.seq = 3;
    raw.event = {
      kind: 'cards-revealed',
      cards: [CARD1, CARD2].map((card) => ({ ...card })),
      reason: 'amazing_grace',
      state: VIEWER,
    };
  }).value;
  state = deliver(state, reveal);
  const prompt = parseServerVariant('prompt-choose-card', (raw) => { raw.seq = 4; }).value;
  if (prompt.t !== 'prompt') throw new Error('expected prompt fixture');
  state = deliver(state, prompt);
  const active: ActivePrompt = { requestId: prompt.requestId, prompt: prompt.prompt, timer: prompt.timer };
  const grace = state.game.grace;
  if (!grace) throw new Error('expected grace state');
  return { state, active, grace };
}

function closedMessage(seq: number, reason: 'answered' | 'timeout' | 'cancelled', requestId = 'p10'): ServerMessage {
  return parseServerVariant('promptClosed', (raw) => {
    raw.seq = seq;
    raw.requestId = requestId;
    raw.reason = reason;
  }).value;
}

function pickedMessage(seq: number, seat: number, card: Record<string, unknown>): ServerMessage {
  return parseServerVariant('event-state-grace-distribution', (raw) => {
    raw.seq = seq;
    raw.event = { kind: 'grace-picked', seat, card: { ...card }, state: VIEWER };
  }).value;
}

function finishedMessage(seq: number): ServerMessage {
  return parseServerVariant('event-state-grace-distribution', (raw) => {
    raw.seq = seq;
    raw.event = { kind: 'grace-finished', state: VIEWER };
  }).value;
}

/** 确认五谷第 2 张（c1 / cardId2），返回 controller/sent/grace；尚未送 promptClosed。 */
function confirmed(): Harness & { grace: GraceState; state: ClientState; active: ActivePrompt } {
  const { state, active, grace } = wuguSession();
  const h = harness(active);
  h.controller.pick('c1', grace, 0);
  h.controller.confirm(grace, 0);
  return { ...h, grace, state, active };
}

function pickOptionAt(vm: ReturnType<typeof buildViewModel>, index: number) {
  const option = vm.pick?.options[index];
  if (!option) throw new Error('missing pick option');
  return option;
}

describe('phase49 F49-01 · 已确认五谷乐观项跨 promptClosed(answered) 保活', () => {
  it('confirm→仅 promptClosed(answered)、尚无 Picked：中央模型/DOM 输入仍为 taken 你·已选（不空窗），phase=waiting、confirm 禁用；随后权威 Picked 无缝接管并清 pending，重复 Picked 幂等', () => {
    const { controller, sent, grace, state: s0, active } = confirmed();
    const pending = { requestId: 'p10', optionId: 'c1', cardId: 2, viewerSeat: 0 };
    expect(controller.getState().confirmedGracePick).toEqual(pending);
    expect(controller.getState().graceOptimistic).toEqual({ requestId: 'p10', optionId: 'c1', cardId: 2 });
    expect(sent).toHaveLength(1);
    // 确认瞬间（活动询问仍在）：模型已乐观标你·已选（submitting）
    const vmActive = buildViewModel(s0, controller.getState(), 0);
    expect(vmActive.pick).toMatchObject({ scene: 'grace', phase: 'submitting', submitting: true, confirmEnabled: false });
    expect(vmActive.table.grace!.cards[1]!.takenBy).toEqual({ seat: 0, name: '你' });
    expect(pickOptionAt(vmActive, 1).face).toMatchObject({ kind: 'taken', cardId: 2, takenByName: '你' });
    expect(pickOptionAt(vmActive, 1).disabled).toBe(true);

    // 权威关闭帧：answered；此时 store 里尚无 grace-picked / taken 为空
    let state = deliver(s0, closedMessage(5, 'answered'));
    expect(state.game.activePrompt).toBeUndefined();
    expect(state.game.lastPromptClosed).toEqual({ requestId: 'p10', reason: 'answered' });
    expect(state.game.grace).toEqual(grace);
    expect(state.game.grace!.taken.size).toBe(0);
    // 控制器清活动草稿，但仅因 answered+requestId 匹配而保活 confirmedGracePick
    controller.syncPrompt(undefined, { requestId: 'p10', reason: 'answered' });
    expect(controller.getState()).toEqual({ ...createInteractionState(), confirmedGracePick: pending });
    expect(controller.getState().graceOptimistic).toBeUndefined();
    expect(controller.getState().pick).toBeUndefined();
    expect(controller.getState().submitting).toBe(false);
    // 重复同步（app 每次 paint 都会调用）幂等保活，不丢 pending
    controller.syncPrompt(undefined, { requestId: 'p10', reason: 'answered' });
    expect(controller.getState().confirmedGracePick).toEqual(pending);

    // 核心断言：promptClosed→Picked 窗口的模型必须仍是 taken 你·已选（旧实现此处会显示未选等待 → 空窗）
    const vmWait = buildViewModel(state, controller.getState(), 5);
    expect(vmWait.pick).toMatchObject({ scene: 'grace', reason: 'amazing_grace', title: '五谷丰登', confirmLabel: '确认获得', requestId: 'p10', phase: 'waiting', submitting: false, confirmEnabled: false, hiddenHandCount: 0 });
    expect(vmWait.pick!.caption).toBe('亮出 2 张 · 等待其他角色选择');
    expect(vmWait.pick!.options.map((o) => o.face)).toEqual([
      expect.objectContaining({ kind: 'card', cardId: 1 }),
      expect.objectContaining({ kind: 'taken', cardId: 2, takenByName: '你' }),
    ]);
    expect(vmWait.pick!.options.map((o) => o.disabled)).toEqual([true, true]);
    expect(vmWait.pick!.options.map((o) => o.selected)).toEqual([false, false]);
    expect(pickOptionAt(vmWait, 1).ariaLabel).toContain('你已选');
    expect(vmWait.table.grace!.cards.map((c) => [c.card.id, c.takenBy, c.selectable])).toEqual([
      [1, undefined, false],
      [2, { seat: 0, name: '你' }, false],
    ]);
    expect(vmWait.table.grace!.cards.every((c) => c.selectable === false)).toBe(true);
    expect(controller.getState().confirmedGracePick).toEqual(pending); // 视图模型纯读不改 pending
    // 确认帧仍恰一帧；窗口内零额外发送
    expect(sent).toEqual([{ v: 3, t: 'answer', requestId: 'p10', answer: { kind: 'card', optionId: 'c1' } }]);

    // 权威 Picked 到达（同选者你）：store.taken 接管
    state = deliver(state, pickedMessage(6, 0, CARD2));
    expect(state.game.grace!.taken.get(2)).toEqual({ seat: 0, name: '你' });
    // app 对账：权威已含该 cardId → 清 pending（不触碰草稿/协议）
    controller.reconcileGraceAuthority(state.game.grace, 0);
    expect(controller.getState().confirmedGracePick).toBeUndefined();
    expect(controller.getState()).toEqual(createInteractionState());
    const vmTaken = buildViewModel(state, controller.getState(), 6);
    expect(vmTaken.table.grace!.cards[1]!.takenBy).toEqual({ seat: 0, name: '你' });
    expect(pickOptionAt(vmTaken, 1).face).toEqual(expect.objectContaining({ kind: 'taken', cardId: 2, takenByName: '你' }));
    // 交接前后视觉输入同为 taken 你（无空档、无假标记）：仅来源从乐观变为权威
    expect(vmTaken.pick).toMatchObject({ scene: 'grace', phase: 'waiting', confirmEnabled: false });
    expect(vmTaken.pick!.options.every((o) => o.disabled)).toBe(true);
    // 重复 Picked（新 seq 同事件）+ 重复对账幂等：仍只有一条 taken，不重复标/不改变结果
    state = deliver(state, pickedMessage(7, 0, CARD2));
    controller.reconcileGraceAuthority(state.game.grace, 0);
    const vmDup = buildViewModel(state, controller.getState(), 7);
    expect(state.game.grace!.taken.size).toBe(1);
    expect(state.game.grace!.taken.get(2)).toEqual({ seat: 0, name: '你' });
    expect(controller.getState()).toEqual(createInteractionState());
    expect(pickOptionAt(vmDup, 1).face).toEqual(expect.objectContaining({ kind: 'taken', cardId: 2, takenByName: '你' }));
    expect(vmDup.pick!.options.filter((o) => o.face.kind === 'taken')).toHaveLength(1);
    expect(sent).toHaveLength(1);
    expect(f(active).requestId).toBe('p10');
  });

  it('timeout / cancelled / 从未确认 / 不匹配 requestId：不保活 pending，不显示假「你·已选」', () => {
    for (const reason of ['timeout', 'cancelled'] as const) {
      const { controller, sent, state: s0 } = confirmed();
      const state = deliver(s0, closedMessage(5, reason));
      expect(state.game.grace!.taken.size).toBe(0);
      controller.syncPrompt(undefined, { requestId: 'p10', reason });
      expect(controller.getState()).toEqual(createInteractionState());
      expect(controller.getState().confirmedGracePick).toBeUndefined();
      expect(controller.getState().graceOptimistic).toBeUndefined();
      const vm = buildViewModel(state, controller.getState(), 5);
      expect(vm.pick).toMatchObject({ scene: 'grace', phase: 'waiting', confirmEnabled: false });
      expect(vm.table.grace!.cards.map((c) => c.card.id)).toEqual([1, 2]);
      expect(vm.table.grace!.cards[1]!.takenBy).toBeUndefined();
      expect(vm.pick!.options[1]!.face).toMatchObject({ kind: 'card', cardId: 2 });
      expect(vm.pick!.options[1]!.face.kind).not.toBe('taken');
      expect(vm.pick!.options.every((o) => o.disabled && !o.selected)).toBe(true);
      expect(vm.pick!.options.some((o) => o.ariaLabel.includes('已选'))).toBe(false);
      expect(sent).toHaveLength(1); // 超时/取消是服务端关闭，客户端没有额外提交/代答
    }
    // 从未确认：即使关闭帧是 answered 也不保活
    const never = wuguSession();
    const h = harness(never.active);
    h.controller.pick('c1', never.grace, 0);
    expect(h.controller.getState().confirmedGracePick).toBeUndefined();
    const stateNever = deliver(never.state, closedMessage(5, 'answered'));
    h.controller.syncPrompt(undefined, { requestId: 'p10', reason: 'answered' });
    expect(h.controller.getState()).toEqual(createInteractionState());
    const vmNever = buildViewModel(stateNever, h.controller.getState(), 5);
    expect(vmNever.table.grace!.cards[1]!.takenBy).toBeUndefined();
    expect(pickOptionAt(vmNever, 1).face).toMatchObject({ kind: 'card', cardId: 2 });
    // 不匹配的 answered requestId：清 pending（不会跨询问保活）
    const mismatch = confirmed();
    mismatch.controller.syncPrompt(undefined, { requestId: 'p-other', reason: 'answered' });
    expect(mismatch.controller.getState()).toEqual(createInteractionState());
    // 无 closure 信息的清除（新局 started / 默认）同样不保留
    const plain = confirmed();
    plain.controller.syncPrompt(undefined);
    expect(plain.controller.getState()).toEqual(createInteractionState());
  });

  it('INVALID_ANSWER 立即回滚并清 pending（保草稿可重试）；STALE 拒绝只作废已确认 pending，旧活动锁语义不变；重试后仅新确认保活', () => {
    const { controller, sent, grace } = confirmed();
    controller.handleError('INVALID_ANSWER', { command: 'answer', requestId: 'p10' });
    expect(controller.getState()).toMatchObject({ submitting: false, notice: '操作未被接受，请重试', pick: { kind: 'grace', selected: 'c1' } });
    expect(controller.getState().graceOptimistic).toBeUndefined();
    expect(controller.getState().confirmedGracePick).toBeUndefined();
    expect(sent).toHaveLength(1);
    // 重试：重新设置同一 pending 并发第二帧；不重复第一帧
    controller.confirm(grace, 0);
    expect(sent).toHaveLength(2);
    expect(controller.getState().confirmedGracePick).toEqual({ requestId: 'p10', optionId: 'c1', cardId: 2, viewerSeat: 0 });
    expect(controller.getState().graceOptimistic).toEqual({ requestId: 'p10', optionId: 'c1', cardId: 2 });
    // 旧 requestId 的 STALE 不影响当前 pending
    controller.handleError('STALE_REQUEST', { command: 'answer', requestId: 'old' });
    expect(controller.getState().confirmedGracePick).toBeDefined();
    // 当前 request 的 STALE：pending 立即作废（不跨关闭保活）；活动草稿锁按既有语义留待 promptClosed/reset 清
    controller.handleError('STALE_REQUEST', { command: 'answer', requestId: 'p10' });
    expect(controller.getState().confirmedGracePick).toBeUndefined();
    expect(controller.getState().submitting).toBe(true);
    expect(controller.getState().graceOptimistic).toEqual({ requestId: 'p10', optionId: 'c1', cardId: 2 });
    controller.syncPrompt(undefined, { requestId: 'p10', reason: 'timeout' });
    expect(controller.getState()).toEqual(createInteractionState());
    expect(sent).toHaveLength(2);
  });

  it('断线/reset/返回设置/新局新 prompt：清 pending；reset 后旧询问迟到帧不能复活', () => {
    const { controller, active, state } = confirmed();
    controller.syncPrompt(undefined, { requestId: 'p10', reason: 'answered' });
    expect(controller.getState().confirmedGracePick).toBeDefined();
    controller.reset(); // app 在断线/bye/protocolError/返回设置/presentSetup/startNewConnection 调用的同一入口
    expect(controller.getState()).toEqual(createInteractionState());
    controller.reconcileGraceAuthority(state.game.grace, 0);
    controller.syncPrompt(undefined, { requestId: 'p10', reason: 'answered' });
    expect(controller.getState()).toEqual(createInteractionState());
    // 新局/新 prompt：新 active 重置草稿与 pending，不会带进下一局
    const again = confirmed();
    again.controller.syncPrompt(undefined, { requestId: 'p10', reason: 'answered' });
    expect(again.controller.getState().confirmedGracePick).toBeDefined();
    const nextActive: ActivePrompt = { ...active, requestId: 'p-next' };
    again.controller.syncPrompt(nextActive);
    expect(again.controller.getState()).toMatchObject({ requestId: 'p-next', promptKind: 'choose-card', pick: { kind: 'grace' } });
    expect(again.controller.getState().confirmedGracePick).toBeUndefined();
    expect(again.controller.getState().graceOptimistic).toBeUndefined();
    // 显式只清 pending 的入口
    const direct = confirmed();
    direct.controller.clearConfirmedGracePick();
    expect(direct.controller.getState().confirmedGracePick).toBeUndefined();
    expect(direct.controller.getState().graceOptimistic).toBeDefined();
  });

  it('reconcileGraceAuthority：保留同牌未选；权威同选者/他人选走、牌池消失/Finished、观者变更均清 pending 且不显示假标记', () => {
    const { controller, grace } = confirmed();
    controller.syncPrompt(undefined, { requestId: 'p10', reason: 'answered' });
    const pending = { requestId: 'p10', optionId: 'c1', cardId: 2, viewerSeat: 0 };
    expect(controller.getState().confirmedGracePick).toEqual(pending);
    // 仍是同一亮牌池且无人选走 → 保留
    controller.reconcileGraceAuthority(grace, 0);
    expect(controller.getState().confirmedGracePick).toEqual(pending);
    // 权威他人先拿：清 pending；即使对账前构造模型也显示权威他人，不显示你
    const takenByOther: GraceState = { ...grace, taken: new Map([[2, { seat: 1, name: '电脑1' }]]) };
    const otherBase = wuguSession().state;
    const beforeReconcile = buildViewModel({ ...otherBase, game: { ...otherBase.game, activePrompt: undefined, grace: takenByOther } }, controller.getState(), 6);
    expect(beforeReconcile.table.grace!.cards[1]!.takenBy).toEqual({ seat: 1, name: '电脑1' });
    expect(pickOptionAt(beforeReconcile, 1).face).toEqual(expect.objectContaining({ kind: 'taken', cardId: 2, takenByName: '电脑1' }));
    expect(beforeReconcile.pick!.options.some((o) => o.ariaLabel.includes('你已选'))).toBe(false);
    controller.reconcileGraceAuthority(takenByOther, 0);
    expect(controller.getState().confirmedGracePick).toBeUndefined();
    // 牌池消失（Finished 事件清 store.grace）→ 清；视图不再显示中央舞台/假标记
    const f1 = confirmed();
    f1.controller.syncPrompt(undefined, { requestId: 'p10', reason: 'answered' });
    expect(f1.controller.getState().confirmedGracePick).toBeDefined();
    const finishedState = deliver(deliver(f1.state, closedMessage(5, 'answered')), finishedMessage(6));
    expect(finishedState.game.grace).toBeUndefined();
    f1.controller.reconcileGraceAuthority(finishedState.game.grace, 0);
    expect(f1.controller.getState()).toEqual(createInteractionState());
    const vmFinished = buildViewModel(finishedState, f1.controller.getState(), 6);
    expect(vmFinished.table.grace).toBeUndefined();
    expect(vmFinished.pick).toBeUndefined();
    // 亮牌池里没有该牌（新池/新局）→ 清；不显示理想化旧牌
    const f2 = confirmed();
    f2.controller.syncPrompt(undefined, { requestId: 'p10', reason: 'answered' });
    const otherPool: GraceState = { cards: grace.cards.filter((card) => card.id !== 2), taken: new Map() };
    const poolBase = wuguSession().state;
    const vmOtherPool = buildViewModel({ ...poolBase, game: { ...poolBase.game, activePrompt: undefined, grace: otherPool } }, f2.controller.getState(), 6);
    expect(vmOtherPool.table.grace!.cards.map((c) => c.card.id)).toEqual([1]);
    expect(vmOtherPool.table.grace!.cards[0]!.takenBy).toBeUndefined();
    expect(vmOtherPool.pick!.options.some((o) => o.face.kind === 'taken')).toBe(false);
    f2.controller.reconcileGraceAuthority(otherPool, 0);
    expect(f2.controller.getState().confirmedGracePick).toBeUndefined();
    // 观者座位变化（防复用旧观察者状态）→ 清
    const f3 = confirmed();
    f3.controller.syncPrompt(undefined, { requestId: 'p10', reason: 'answered' });
    f3.controller.reconcileGraceAuthority(grace, 1);
    expect(f3.controller.getState().confirmedGracePick).toBeUndefined();
    // 幂等：已清后重复对账不抛不改
    const clean = f3.controller.getState();
    f3.controller.reconcileGraceAuthority(undefined, 1);
    expect(f3.controller.getState()).toEqual(clean);
  });

  it('纯投影：buildGraceView 无 prompt 时仍叠 pending 你·已选；buildCentralPick 输出 taken/等待/确认禁用；权威同选者接管同形', () => {
    const { grace } = wuguSession();
    const optimistic = { requestId: 'p10', optionId: 'c1', cardId: 2 };
    const view = buildGraceView(grace, undefined, 0, 'p10', optimistic)!;
    expect(view.cards.map((c) => [c.card.id, c.takenBy, c.selectable, c.optionId])).toEqual([
      [1, undefined, false, undefined],
      [2, { seat: 0, name: '你' }, false, undefined],
    ]);
    const model = buildCentralPick({ grace: view, viewerSeat: 0, requestId: 'p10' })!;
    expect(model).toMatchObject({ scene: 'grace', title: '五谷丰登', confirmLabel: '确认获得', phase: 'waiting', submitting: false, confirmEnabled: false, hiddenHandCount: 0, requestId: 'p10' });
    expect(model.options.map((o) => [o.face.kind, o.disabled, o.selectable, o.selected])).toEqual([
      ['card', true, false, false],
      ['taken', true, false, false],
    ]);
    expect(model.options[1]!.face).toMatchObject({ kind: 'taken', cardId: 2, takenByName: '你' });
    // 权威接管后同形（takenByName 你），确认仍禁用
    const authority: GraceState = { ...grace, taken: new Map([[2, { seat: 0, name: '你' }]]) };
    const authoritative = buildGraceView(authority, undefined, 0, undefined, undefined)!;
    const modelAuth = buildCentralPick({ grace: authoritative, viewerSeat: 0 })!;
    expect(modelAuth.options[1]!.face).toEqual(expect.objectContaining({ kind: 'taken', cardId: 2, takenByName: '你' }));
    expect(modelAuth).toMatchObject({ phase: 'waiting', confirmEnabled: false });
    expect(modelAuth.options.every((o) => o.disabled)).toBe(true);
    expect(JSON.stringify(model)).not.toContain('hidden-hand');
  });
});

