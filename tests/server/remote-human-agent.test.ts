import { describe, expect, it } from 'vitest';
import type {
  Card,
  CardChoiceRequest,
  CardRequest,
  ChoiceRequest,
  DiscardRequest,
  PlayRequest,
  SelectCardsRequest,
  UseCardAnswer,
  UseCardRequest,
} from '../../src/engine';
import type { PromptBody, PromptTimer } from '../../src/protocol';
import { parseServerMessage } from '../../src/protocol';
import { SessionCancelledError } from '../../src/server/session/remote-human-agent';
import { forcedFallback } from '../../src/shared/timeout-policy';
import { DirectRemoteHarness } from './support/direct-remote';

interface Tracked<T> {
  readonly promise: Promise<T>;
  settled: boolean;
  value?: T;
  error?: unknown;
  /** 结清那一刻已入队的最后一帧类型（证明 promptClosed 先于 resolve） */
  lastFrameAtResolve?: string;
}
function track<T>(promise: Promise<T>, harness?: DirectRemoteHarness): Tracked<T> {
  const state: Tracked<T> = { promise, settled: false };
  promise.then(
    (value) => {
      state.settled = true;
      state.value = value;
      if (harness) state.lastFrameAtResolve = harness.frames[harness.frames.length - 1]?.t;
    },
    (error: unknown) => {
      state.settled = true;
      state.error = error;
    },
  );
  return state;
}

const finite = (timeoutMs: 30000 | 60000 | 120000): PromptTimer => ({ mode: 'finite', timeoutMs });

function emptyPlayReq(h = new DirectRemoteHarness()): PlayRequest {
  void h;
  return { candidates: [], targets: [], activeSkills: [] } as unknown as PlayRequest;
}

function makePlayRequest(h: DirectRemoteHarness, extra: Partial<PlayRequest> = {}): PlayRequest {
  const other = h.players[1]!;
  const slash = h.card('slash', 'basic', 7, 'spade');
  const crossbow = h.card('Crossbow', 'equip', 1, 'club');
  const subA = h.card('diamond_card', 'basic', 2, 'diamond');
  const subB = h.card('club_card', 'basic', 9, 'club');
  const virtual = h.room.createVirtualCard('slash', 'basic', [subA, subB]);
  virtual.viewAsSkill = 'wusheng';
  const candidates = [
    h.candidate(slash, [other!], 1),
    h.candidate(crossbow, []),
    h.candidate(virtual, [other!], 1),
  ];
  return {
    candidates,
    activeSkills: [{ skill: 'zhiheng' }],
    ...extra,
  } as PlayRequest;
}

describe('RemoteHumanAgent：ack 硬门、权威时钟与 deadline', () => {
  it('未 ack 到 dependsOnSeq：无 prompt 帧、无 timer、超时推进不触发、猜测答案 STALE；ack 当刻才释放并起算', async () => {
    const h = new DirectRemoteHarness({ timer: finite(30000) });
    for (let i = 0; i < 10; i += 1) h.emit(`前序 ${i}`);
    expect(h.channel.lastAssignedSeq).toBe(10);
    h.clock.advance(7000); // 前序展示耗时不计入思考时间
    const handled = track(h.remote.askForPlayAction(h.human, emptyPlayReq(h)), h);
    expect(h.remote.activeRequestId).toBe('p1');
    expect(h.framesOfType('prompt')).toHaveLength(0);
    expect(h.clock.activeTimerCount).toBe(0);
    h.clock.advance(500000);
    expect(handled.settled).toBe(false);
    expect(h.framesOfType('prompt')).toHaveLength(0);
    // 猜测 requestId 作答：未释放 → STALE_REQUEST，不结清
    expect(h.remote.handleAnswer('p1', { kind: 'pass' })).toEqual({ ok: false, code: 'STALE_REQUEST' });
    expect(h.remote.handleCancel('p1')).toEqual({ ok: false, code: 'STALE_REQUEST' });
    expect(h.remote.activeRequestId).toBe('p1');
    expect(h.clock.activeTimerCount).toBe(0);
    // ack 只到 9：仍不释放
    expect(h.ack(9)).toBe('ok');
    expect(h.framesOfType('prompt')).toHaveLength(0);
    expect(h.clock.activeTimerCount).toBe(0);
    h.clock.advance(1000);
    // ack 到 10：同步发 prompt、分配下一个 seq、注册恰一个 30000ms timer；以 ack 处理时刻起算
    const releasedAt = h.clock.now();
    expect(h.ack(10)).toBe('ok');
    const prompt = h.lastPrompt();
    expect(prompt.seq).toBe(11);
    expect(prompt.requestId).toBe('p1');
    expect(prompt.timer).toEqual({ mode: 'finite', timeoutMs: 30000 });
    expect(parseServerMessage(prompt).ok).toBe(true);
    expect(h.clock.activeTimerCount).toBe(1);
    expect(h.clock.pendingDelays()).toEqual([30000]);
    h.clock.advance(29999);
    expect(handled.settled).toBe(false);
    expect(h.framesOfType('promptClosed')).toHaveLength(0);
    h.clock.advance(1);
    await Promise.resolve();
    expect(h.clock.now()).toBe(releasedAt + 30000);
    expect(handled.settled).toBe(true);
    expect(handled.value).toBeNull();
    const closed = h.framesOfType('promptClosed');
    expect(closed).toHaveLength(1);
    expect(closed[0]).toMatchObject({ requestId: 'p1', reason: 'timeout', seq: 12 });
    expect(h.clock.activeTimerCount).toBe(0);
    expect(h.remote.activeRequestId).toBeNull();
  });

  it.each([30, 60, 120] as const)('有限档 %i 秒：ms-1 未结清，ms 走 fallback + timeout closed；下一条重新计满', async (seconds) => {
    const ms = (seconds * 1000) as 30000 | 60000 | 120000;
    const h = new DirectRemoteHarness({ timer: finite(ms) });
    const req: CardRequest = { pattern: 'jink', prompt: 'slash', candidates: [], method: 'response' };
    const first = track(h.remote.askForCard(h.human, req), h);
    expect(h.lastPrompt().timer).toEqual({ mode: 'finite', timeoutMs: ms });
    expect(h.clock.pendingDelays()).toEqual([ms]);
    h.clock.advance(1000);
    h.clock.advance(ms - 1001);
    expect(first.settled).toBe(false);
    expect(h.clock.activeTimerCount).toBe(1);
    h.clock.advance(1);
    await Promise.resolve();
    expect(first.settled).toBe(true);
    expect(first.value).toBeNull();
    expect(h.framesOfType('promptClosed').map((f) => f.reason)).toEqual(['timeout']);
    expect(h.clock.activeTimerCount).toBe(0);
    // 第二条：新 prompt 需等前序 ack（promptClosed seq），释放后重新计满完整 ms
    const second = track(h.remote.askForSkillInvoke(h.human, 'bazhen'), h);
    expect(h.framesOfType('prompt')).toHaveLength(1);
    h.ackAll();
    expect(h.framesOfType('prompt')).toHaveLength(2);
    expect(h.clock.pendingDelays()).toEqual([ms]);
    h.clock.advance(ms - 1);
    expect(second.settled).toBe(false);
    h.clock.advance(1);
    await Promise.resolve();
    expect(second.settled).toBe(true);
    expect(second.value).toBe(false);
    expect(h.framesOfType('promptClosed').map((f) => f.reason)).toEqual(['timeout', 'timeout']);
    expect(h.clock.activeTimerCount).toBe(0);
  });

  it('unlimited：不注册任何 timer，超长时间推进不自动托管；只能手动 answer/cancel', async () => {
    const h = new DirectRemoteHarness({ timer: { mode: 'unlimited' } });
    const first = track(h.remote.askForSkillInvoke(h.human, 'bazhen'), h);
    const prompt = h.lastPrompt();
    expect(prompt.timer).toEqual({ mode: 'unlimited' });
    expect(h.clock.activeTimerCount).toBe(0);
    for (let i = 0; i < 10; i += 1) h.clock.advance(10_000_000);
    expect(first.settled).toBe(false);
    expect(h.framesOfType('promptClosed')).toHaveLength(0);
    expect(h.remote.handleAnswer(String(prompt.requestId), { kind: 'invoke', value: true })).toEqual({ ok: true });
    await Promise.resolve();
    expect(first.settled).toBe(true);
    expect(first.value).toBe(true);
    expect(h.framesOfType('promptClosed').map((f) => f.reason)).toEqual(['answered']);
    expect(h.clock.activeTimerCount).toBe(0);
  });
});

describe('RemoteHumanAgent：答案/取消/超时原子竞态', () => {
  it('截止前 1ms 合法 answer 胜出：只 closed(answered)，清 timer，排队/后续 timeout 回调 no-op', async () => {
    const h = new DirectRemoteHarness({ timer: finite(30000) });
    const req: CardRequest = { pattern: 'jink', prompt: 'slash', candidates: [], method: 'response' };
    // 无候选 → 用 pass 作为合法答案
    const handled = track(h.remote.askForCard(h.human, req), h);
    const requestId = String(h.lastPrompt().requestId);
    h.clock.advance(29999);
    expect(h.remote.handleAnswer(requestId, { kind: 'pass' })).toEqual({ ok: true });
    await Promise.resolve();
    expect(handled.settled).toBe(true);
    expect(handled.value).toBeNull();
    // promptClosed 先入队，再 resolve
    expect(handled.lastFrameAtResolve).toBe('promptClosed');
    expect(h.framesOfType('promptClosed').map((f) => f.reason)).toEqual(['answered']);
    expect(h.clock.activeTimerCount).toBe(0);
    h.clock.advance(100000);
    expect(h.framesOfType('promptClosed')).toHaveLength(1);
    // 重复/迟到
    expect(h.remote.handleAnswer(requestId, { kind: 'pass' })).toEqual({ ok: false, code: 'STALE_REQUEST' });
    expect(h.remote.handleCancel(requestId)).toEqual({ ok: false, code: 'STALE_REQUEST' });
    expect(h.framesOfType('promptClosed')).toHaveLength(1);
  });

  it('时钟到 deadline 但 Scheduler 回调尚未执行：answer 与 cancel 都先按 timeout 结清并回 STALE_REQUEST', async () => {
    for (const action of ['answer', 'cancel'] as const) {
      const h = new DirectRemoteHarness({ timer: finite(30000) });
      const handled = track(h.remote.askForSkillInvoke(h.human, 'bazhen'), h);
      const requestId = String(h.lastPrompt().requestId);
      h.clock.setNow(30000); // 到点但 timeout 回调仍在队列里没跑
      expect(h.clock.activeTimerCount).toBe(1);
      const result = action === 'answer'
        ? h.remote.handleAnswer(requestId, { kind: 'invoke', value: true })
        : h.remote.handleCancel(requestId);
      expect(result).toEqual({ ok: false, code: 'STALE_REQUEST' });
      await Promise.resolve();
      expect(handled.settled).toBe(true);
      expect(handled.value).toBe(false); // timeout fallback，不是 answered true / cancelled 的区分看 reason
      expect(h.framesOfType('promptClosed')).toHaveLength(1);
      expect(h.framesOfType('promptClosed')[0]).toMatchObject({ reason: 'timeout', requestId });
      expect(h.clock.activeTimerCount).toBe(0);
      h.clock.advance(5000);
      expect(h.framesOfType('promptClosed')).toHaveLength(1);
    }
  });

  it('Scheduler timeout 先执行，随后迟到 answer STALE；显式 cancel 在期限内记 cancelled 并用共享 fallback', async () => {
    const h = new DirectRemoteHarness({ timer: finite(30000) });
    const handled = track(h.remote.askForSkillInvoke(h.human, 'bazhen'), h);
    const requestId = String(h.lastPrompt().requestId);
    h.clock.advance(30000);
    await Promise.resolve();
    expect(h.framesOfType('promptClosed').map((f) => f.reason)).toEqual(['timeout']);
    expect(handled.value).toBe(false);
    expect(h.remote.handleAnswer(requestId, { kind: 'invoke', value: true })).toEqual({ ok: false, code: 'STALE_REQUEST' });
    expect(handled.value).toBe(false);

    h.ackAll();
    const second = track(h.remote.askForDiscard(h.human, {
      count: 2,
      candidates: [h.card('slash', 'basic', 1), h.card('jink', 'basic', 2), h.card('peach', 'basic', 3)],
      allowCancel: true,
    }), h);
    const secondId = String(h.lastPrompt().requestId);
    expect(secondId).not.toBe(requestId);
    h.clock.advance(5000);
    expect(h.remote.handleCancel(secondId)).toEqual({ ok: true });
    await Promise.resolve();
    expect(second.settled).toBe(true);
    expect(second.value).toEqual([]); // allowCancel 的共享 fallback 是空数组
    expect(h.framesOfType('promptClosed').map((f) => f.reason)).toEqual(['timeout', 'cancelled']);
    expect(h.clock.activeTimerCount).toBe(0);
  });

  it('forced 选牌 cancel/timeout 走 forcedFallback（非空 Card[]），pass 是 INVALID_ANSWER 且不结清', async () => {
    const h = new DirectRemoteHarness({ timer: finite(30000) });
    const peach = h.card('peach', 'basic', 3, 'heart');
    const slashBig = h.card('slash', 'basic', 13, 'spade');
    const jink = h.card('jink', 'basic', 2, 'heart');
    const req: SelectCardsRequest = {
      reason: 'pindian', candidates: [peach, jink, slashBig], min: 1, max: 1, purpose: 'cost', forced: true,
      data: { skill: 'tianyi', role: 'target', from: h.players[1] },
    };
    const handled = track(h.remote.askForCards(h.human, req), h);
    const prompt = h.lastPrompt();
    expect(prompt.prompt).toMatchObject({ kind: 'select-cards', forced: true, min: 1, max: 1, purpose: 'cost' });
    expect((prompt.prompt as { hint: unknown }).hint).toEqual({ skill: 'tianyi', role: 'target', from: { kind: 'seat', seat: 1 } });
    const requestId = String(prompt.requestId);
    expect(h.remote.handleAnswer(requestId, { kind: 'pass' })).toEqual({ ok: false, code: 'INVALID_ANSWER' });
    expect(handled.settled).toBe(false);
    h.clock.advance(10000);
    expect(h.clock.pendingDelays()).toEqual([20000]); // 非法答案不重置 deadline
    expect(h.remote.handleCancel(requestId)).toEqual({ ok: true });
    await Promise.resolve();
    expect(handled.settled).toBe(true);
    expect(handled.value).toEqual(forcedFallback(req));
    expect((handled.value as Card[])[0]).toBe(slashBig);
    expect(h.framesOfType('promptClosed')[0]).toMatchObject({ reason: 'cancelled' });
  });

  it('期限内非法答案不结清不重置计时；随后合法答案仍按原 deadline 成功', async () => {
    const h = new DirectRemoteHarness({ timer: finite(30000) });
    const slash = h.card('slash', 'basic', 7);
    const other = h.card('jink', 'basic', 2);
    const req: UseCardRequest = { candidates: [{ card: slash, targets: [] }] };
    const handled = track(h.remote.askForUseCard(h.human, req), h);
    const requestId = String(h.lastPrompt().requestId);
    h.clock.advance(10000);
    expect(h.remote.handleAnswer(requestId, { kind: 'use', optionId: 'c9', targetSeats: [] })).toEqual({ ok: false, code: 'INVALID_ANSWER' });
    expect(h.remote.handleAnswer(requestId, { kind: 'card', optionId: 'c0' })).toEqual({ ok: false, code: 'INVALID_ANSWER' });
    expect(handled.settled).toBe(false);
    expect(h.clock.activeTimerCount).toBe(1);
    expect(h.clock.pendingDelays()).toEqual([20000]);
    expect(h.framesOfType('promptClosed')).toHaveLength(0);
    h.clock.advance(19999);
    expect(h.remote.handleAnswer(requestId, { kind: 'use', optionId: 'c0', targetSeats: [] })).toEqual({ ok: true });
    await Promise.resolve();
    expect(handled.settled).toBe(true);
    expect((handled.value as UseCardAnswer).card).toBe(slash);
    expect(h.framesOfType('promptClosed').map((f) => f.reason)).toEqual(['answered']);
    expect(h.clock.activeTimerCount).toBe(0);
    void other;
  });

  it('dispose：取消 pending 以 SessionCancelledError 拒绝、清 timer、之后任何迟到答案/推进/输出都 no-op', async () => {
    const h = new DirectRemoteHarness({ timer: finite(30000) });
    const handled = track(h.remote.askForSkillInvoke(h.human, 'bazhen'), h);
    const requestId = String(h.lastPrompt().requestId);
    const before = h.frames.length;
    h.clock.advance(5000);
    h.remote.dispose();
    await Promise.resolve();
    expect(handled.settled).toBe(true);
    expect(handled.error).toBeInstanceOf(SessionCancelledError);
    expect(h.clock.activeTimerCount).toBe(0);
    expect(h.frames.length).toBe(before); // 断线不发 promptClosed
    h.clock.advance(60000);
    expect(h.frames.length).toBe(before);
    expect(h.remote.handleAnswer(requestId, { kind: 'invoke', value: true })).toEqual({ ok: false, code: 'STALE_REQUEST' });
    expect(h.remote.handleQueryTargets(requestId, 'c0', [])).toEqual({ ok: false });
    expect(h.frames.length).toBe(before);
    h.remote.dispose(); // 幂等
    // dispose 后的新询问立即拒绝
    const later = track(h.remote.askForChoice(h.human, { skill: 'x', choices: ['a'] }));
    await Promise.resolve();
    expect(later.error).toBeInstanceOf(SessionCancelledError);
    expect(h.clock.activeTimerCount).toBe(0);
  });

  it('dispose 在 waiting-ack（未释放）：无 timer，拒绝 Promise，ack 后也不再发 prompt', async () => {
    const h = new DirectRemoteHarness({ timer: finite(30000) });
    h.emit();
    h.emit();
    const handled = track(h.remote.askForSkillInvoke(h.human, 'bazhen'), h);
    expect(h.remote.activeRequestId).toBe('p1');
    expect(h.framesOfType('prompt')).toHaveLength(0);
    h.remote.dispose();
    await Promise.resolve();
    expect(handled.error).toBeInstanceOf(SessionCancelledError);
    expect(h.clock.activeTimerCount).toBe(0);
    h.ackAll();
    expect(h.framesOfType('prompt')).toHaveLength(0);
    expect(h.framesOfType('promptClosed')).toHaveLength(0);
  });

  it('答案被接受后 promptClosed 先入队再 resolve；后续 emit 的 seq 严格更大', async () => {
    const h = new DirectRemoteHarness({ timer: finite(30000) });
    const handled = track(h.remote.askForChoice(h.human, { skill: 'ganglie', choices: ['discard', 'damage'] }), h);
    const requestId = String(h.lastPrompt().requestId);
    h.clock.advance(1000);
    expect(h.remote.handleAnswer(requestId, { kind: 'choice', value: 'damage' })).toEqual({ ok: true });
    await Promise.resolve();
    expect(handled.value).toBe('damage');
    expect(handled.lastFrameAtResolve).toBe('promptClosed');
    const closedSeq = Number(h.framesOfType('promptClosed')[0]!.seq);
    const nextSeq = h.emit('后续事件');
    expect(nextSeq).toBe(closedSeq + 1);
  });
});

describe('RemoteHumanAgent：11 类 prompt 的字段投影与答案映射', () => {
  it('play：候选 optionId/CardView（负 id 虚拟牌、子牌、转化来源）、主动技能、pass/skill/use 映射原对象', async () => {
    const h = new DirectRemoteHarness({ autoAck: true, timer: { mode: 'unlimited' }, seats: 3 });
    const req = makePlayRequest(h);
    const handled = track(h.remote.askForPlayAction(h.human, req), h);
    const frame = h.lastPrompt();
    expect(parseServerMessage(frame).ok).toBe(true);
    const prompt = frame.prompt as Extract<PromptBody, { kind: 'play' }>;
    expect(prompt.kind).toBe('play');
    expect(prompt.seat).toBe(0);
    expect(prompt.activeSkills).toEqual([{ skill: 'zhiheng', label: '制衡' }]); // v2：服务端附目录中文名
    // v2 PromptView：完整中文横幅与交互政策，客户端不跑规则措辞
    expect(prompt.view).toEqual({
      banner: { text: '轮到你出牌：选一张牌与目标，或点技能按钮发动技能', tone: 'act' },
      cancelAllowed: true,
      singleClick: false,
    });
    expect(prompt.candidates.map((c) => c.optionId)).toEqual(['c0', 'c1', 'c2']);
    expect(prompt.candidates[0]).toMatchObject({ requiresTargets: true, minTargets: 1 });
    expect(prompt.candidates[0]!.card).toMatchObject({ id: req.candidates[0]!.card.id, objectName: 'slash', suit: 'spade', number: 7, type: 'basic' });
    expect(prompt.candidates[1]).toMatchObject({ requiresTargets: false, minTargets: 0 });
    const virtualView = prompt.candidates[2]!.card;
    expect(virtualView.id).toBeLessThan(0);
    expect(virtualView.subcards).toHaveLength(2);
    expect(virtualView.viewAsSkill).toBe('wusheng');
    // v2 显式 ViewAs 计划：只给虚拟候选；实体牌候选不带 viewAs；sourceCardIds 与 subcards 同序
    expect(prompt.candidates[0]!.viewAs).toBeUndefined();
    expect(prompt.candidates[2]!.viewAs).toEqual({
      skill: 'wusheng', intent: 'use', sourceCardIds: [...req.candidates[2]!.card.subcards!],
    });
    // v2 虚拟候选的子牌牌面五键由权威 Room 实体投影，客户端无需 Room
    expect(virtualView.subcardViews).toEqual([
      { id: req.candidates[2]!.card.subcards![0], objectName: 'diamond_card', suit: 'diamond', number: 2, type: 'basic' },
      { id: req.candidates[2]!.card.subcards![1], objectName: 'club_card', suit: 'club', number: 9, type: 'basic' },
    ]);
    expect(Object.keys(prompt.candidates[0]!.card).sort()).toEqual(['id', 'number', 'objectName', 'suit', 'type']);
    const requestId = String(frame.requestId);

    // pass → null
    expect(h.remote.handleAnswer(requestId, { kind: 'pass' })).toEqual({ ok: true });
    await Promise.resolve();
    expect(handled.value).toBeNull();

    // skill answer → {skill}
    const second = track(h.remote.askForPlayAction(h.human, req), h);
    const id2 = String(h.lastPrompt().requestId);
    expect(id2).not.toBe(requestId);
    expect(h.remote.handleAnswer(id2, { kind: 'skill', skill: 'bogus' })).toEqual({ ok: false, code: 'INVALID_ANSWER' });
    expect(h.remote.handleAnswer(id2, { kind: 'skill', skill: 'zhiheng' })).toEqual({ ok: true });
    await Promise.resolve();
    expect(second.value).toEqual({ skill: 'zhiheng' });

    // use：映射回原虚拟 Card 实例与原 Player 实例
    const third = track(h.remote.askForPlayAction(h.human, req), h);
    const id3 = String(h.lastPrompt().requestId);
    expect(h.remote.handleAnswer(id3, { kind: 'use', optionId: 'c2', targetSeats: [] })).toEqual({ ok: false, code: 'INVALID_ANSWER' }); // 不足 minTargets
    expect(h.remote.handleAnswer(id3, { kind: 'use', optionId: 'c1', targetSeats: [1] })).toEqual({ ok: false, code: 'INVALID_ANSWER' }); // 无目标牌不能加目标
    expect(h.remote.handleAnswer(id3, { kind: 'use', optionId: 'c0', targetSeats: [1, 1] })).toEqual({ ok: false, code: 'INVALID_ANSWER' }); // 重复
    expect(h.remote.handleAnswer(id3, { kind: 'use', optionId: 'c0', targetSeats: [9] })).toEqual({ ok: false, code: 'INVALID_ANSWER' }); // 越界
    expect(h.remote.handleAnswer(id3, { kind: 'use', optionId: 'c2', targetSeats: [1] })).toEqual({ ok: true });
    await Promise.resolve();
    const answer = third.value as UseCardAnswer;
    expect(answer.card).toBe(req.candidates[2]!.card);
    expect(answer.targets).toHaveLength(1);
    expect(answer.targets[0]).toBe(h.players[1]);

    // 无目标候选 + 空目标
    const fourth = track(h.remote.askForPlayAction(h.human, req), h);
    const id4 = String(h.lastPrompt().requestId);
    expect(h.remote.handleAnswer(id4, { kind: 'use', optionId: 'c1', targetSeats: [] })).toEqual({ ok: true });
    await Promise.resolve();
    expect((fourth.value as UseCardAnswer).card).toBe(req.candidates[1]!.card);
    expect((fourth.value as UseCardAnswer).targets).toEqual([]);
  });

  it('use-card：无 activeSkills 字段、skill 答案非法；purpose/subjectSeat/allowedTargetSeats 白名单投影并校验目标', async () => {
    const h = new DirectRemoteHarness({ autoAck: true, timer: { mode: 'unlimited' }, seats: 3 });
    const [self, other, third] = h.players;
    const slash = h.card('slash', 'basic', 7);
    const req: UseCardRequest = {
      candidates: [{ card: slash, targets: [other!], minTargets: 1 }],
      purpose: 'luanwu',
      subject: third!,
      allowedTargets: [other!],
    };
    const handled = track(h.remote.askForUseCard(h.human, req), h);
    const prompt = h.lastPrompt().prompt as Extract<PromptBody, { kind: 'use-card' }>;
    expect(prompt.kind).toBe('use-card');
    expect('activeSkills' in prompt).toBe(false);
    expect(prompt.purpose).toBe('luanwu');
    expect(prompt.subjectSeat).toBe(2);
    expect(prompt.allowedTargetSeats).toEqual([1]);
    expect(prompt.candidates[0]).toMatchObject({ requiresTargets: true, minTargets: 1 });
    const requestId = String(h.lastPrompt().requestId);
    expect(h.remote.handleAnswer(requestId, { kind: 'skill', skill: 'zhiheng' })).toEqual({ ok: false, code: 'INVALID_ANSWER' });
    // 目标不在白名单（即使距离合法）→ 非法
    expect(h.remote.handleAnswer(requestId, { kind: 'use', optionId: 'c0', targetSeats: [2] })).toEqual({ ok: false, code: 'INVALID_ANSWER' });
    expect(h.remote.handleAnswer(requestId, { kind: 'use', optionId: 'c0', targetSeats: [1] })).toEqual({ ok: true });
    await Promise.resolve();
    expect((handled.value as UseCardAnswer).targets[0]).toBe(other);
    expect(self).toBe(h.human);
  });

  it('respond-card：候选上下文/公开引用投影；pass→null，card→原 Card 实例', async () => {
    const h = new DirectRemoteHarness({ autoAck: true, timer: { mode: 'unlimited' }, seats: 2 });
    const jink = h.card('jink', 'basic', 2, 'heart');
    const peach = h.card('peach', 'basic', 3, 'heart');
    const slash = h.card('slash', 'basic', 7, 'spade');
    const req: CardRequest = {
      pattern: 'jink', prompt: 'slash', candidates: [jink, peach], method: 'response',
      from: h.players[1], against: slash,
      context: {
        kind: 'nullify', target: h.human, card: slash, from: h.players[1],
        skill: 'kanpo', judgePattern: 'heart', judgeGood: true, judgeReason: 'leiji', judgeRelated: h.players[1],
      },
    };
    const handled = track(h.remote.askForCard(h.human, req), h);
    const frame = h.lastPrompt();
    const prompt = frame.prompt as Extract<PromptBody, { kind: 'respond-card' }>;
    expect(prompt.kind).toBe('respond-card');
    expect(prompt.method).toBe('response');
    expect(prompt.pattern).toBe('jink');
    expect(prompt.promptKey).toBe('slash');
    expect(prompt.fromSeat).toBe(1);
    expect(prompt.againstCard).toMatchObject({ id: slash.id, objectName: 'slash' });
    expect(prompt.options.map((o) => o.optionId)).toEqual(['c0', 'c1']);
    expect(prompt.options[0]!.card).toMatchObject({ id: jink.id, objectName: 'jink' });
    expect(prompt.context).toEqual({
      kind: 'nullify', targetSeat: 0, card: expect.objectContaining({ id: slash.id }),
      fromSeat: 1, skill: 'kanpo', judgePattern: 'heart', judgeGood: true, judgeReason: 'leiji', judgeRelatedSeat: 1,
    });
    expect(parseServerMessage(frame).ok).toBe(true);
    const requestId = String(frame.requestId);
    expect(h.remote.handleAnswer(requestId, { kind: 'pass' })).toEqual({ ok: true });
    await Promise.resolve();
    expect(handled.value).toBeNull();

    const second = track(h.remote.askForCard(h.human, req), h);
    const id2 = String(h.lastPrompt().requestId);
    expect(h.remote.handleAnswer(id2, { kind: 'card', optionId: 'c9' })).toEqual({ ok: false, code: 'INVALID_ANSWER' });
    expect(h.remote.handleAnswer(id2, { kind: 'card', optionId: 'c1' })).toEqual({ ok: true });
    await Promise.resolve();
    expect(second.value).toBe(peach);
  });

  it('select-cards（非 forced）：pass→null、唯一候选/数量映射；越数/重复/未知 INVALID_ANSWER', async () => {
    const h = new DirectRemoteHarness({ autoAck: true, timer: { mode: 'unlimited' } });
    const a = h.card('slash', 'basic', 1);
    const b = h.card('jink', 'basic', 2);
    const c = h.card('peach', 'basic', 3);
    const req: SelectCardsRequest = { reason: 'zhiheng', candidates: [a, b, c], min: 1, max: 2, purpose: 'cost', data: { unknown: { nested: 1 } } };
    const handled = track(h.remote.askForCards(h.human, req), h);
    const prompt = h.lastPrompt().prompt as Extract<PromptBody, { kind: 'select-cards' }>;
    expect(prompt).toMatchObject({ kind: 'select-cards', reason: 'zhiheng', min: 1, max: 2, purpose: 'cost', forced: false, hint: {} });
    expect(prompt.options.map((o) => o.optionId)).toEqual(['c0', 'c1', 'c2']);
    const requestId = String(h.lastPrompt().requestId);
    expect(h.remote.handleAnswer(requestId, { kind: 'pass' })).toEqual({ ok: true });
    await Promise.resolve();
    expect(handled.value).toBeNull();

    const second = track(h.remote.askForCards(h.human, req), h);
    const id2 = String(h.lastPrompt().requestId);
    expect(h.remote.handleAnswer(id2, { kind: 'cards', optionIds: [] })).toEqual({ ok: false, code: 'INVALID_ANSWER' });
    expect(h.remote.handleAnswer(id2, { kind: 'cards', optionIds: ['c0', 'c1', 'c2'] })).toEqual({ ok: false, code: 'INVALID_ANSWER' });
    expect(h.remote.handleAnswer(id2, { kind: 'cards', optionIds: ['c0', 'c0'] })).toEqual({ ok: false, code: 'INVALID_ANSWER' });
    expect(h.remote.handleAnswer(id2, { kind: 'cards', optionIds: ['c0', 'c9'] })).toEqual({ ok: false, code: 'INVALID_ANSWER' });
    expect(h.remote.handleAnswer(id2, { kind: 'card', optionId: 'c0' })).toEqual({ ok: false, code: 'INVALID_ANSWER' });
    expect(h.remote.handleAnswer(id2, { kind: 'cards', optionIds: ['c2', 'c0'] })).toEqual({ ok: true });
    await Promise.resolve();
    expect(second.value).toEqual([c, a]);
    expect((second.value as Card[])[0]).toBe(c);
    expect((second.value as Card[])[1]).toBe(a);
  });

  it('select-cards：未知技能 data 不投影 raw Player（hint {}），已知提示只保留白名单键', async () => {
    const h = new DirectRemoteHarness({ autoAck: true, timer: { mode: 'unlimited' } });
    const a = h.card('slash', 'basic', 1);
    track(h.remote.askForCards(h.human, {
      reason: 'mystery', candidates: [a], min: 1, max: 1, forced: true,
      data: { target: h.players[1], raw: { evil: true }, fn: () => 1 },
    }), h);
    const prompt = h.lastPrompt().prompt as Extract<PromptBody, { kind: 'select-cards' }>;
    expect(prompt.hint).toEqual({});
    expect(JSON.stringify(prompt)).not.toContain('evil');
    expect(JSON.stringify(prompt)).not.toContain('电脑1');
  });

  it('discard：allowCancel=false 必须恰 count；allowCancel=true 允许 [] 但非空仍恰 count；永不 null', async () => {
    const h = new DirectRemoteHarness({ autoAck: true, timer: { mode: 'unlimited' } });
    const a = h.card('slash', 'basic', 1);
    const b = h.card('jink', 'basic', 2);
    const c = h.card('peach', 'basic', 3);
    const req: DiscardRequest = { count: 2, candidates: [a, b, c], reason: 'Spear', purpose: 'viewAs', asCard: 'slash' };
    const handled = track(h.remote.askForDiscard(h.human, req), h);
    const prompt = h.lastPrompt().prompt as Extract<PromptBody, { kind: 'discard' }>;
    expect(prompt).toMatchObject({ kind: 'discard', count: 2, reason: 'Spear', purpose: 'viewAs', asCard: 'slash', allowCancel: false });
    expect(prompt.options.map((o) => o.optionId)).toEqual(['c0', 'c1', 'c2']);
    const requestId = String(h.lastPrompt().requestId);
    expect(h.remote.handleAnswer(requestId, { kind: 'cards', optionIds: [] })).toEqual({ ok: false, code: 'INVALID_ANSWER' });
    expect(h.remote.handleAnswer(requestId, { kind: 'cards', optionIds: ['c0'] })).toEqual({ ok: false, code: 'INVALID_ANSWER' });
    expect(h.remote.handleAnswer(requestId, { kind: 'cards', optionIds: ['c0', 'c0'] })).toEqual({ ok: false, code: 'INVALID_ANSWER' });
    expect(h.remote.handleAnswer(requestId, { kind: 'pass' })).toEqual({ ok: false, code: 'INVALID_ANSWER' });
    expect(h.remote.handleAnswer(requestId, { kind: 'cards', optionIds: ['c1', 'c0'] })).toEqual({ ok: true });
    await Promise.resolve();
    expect(handled.value).toEqual([b, a]);
    expect((handled.value as Card[])[0]).toBe(b);

    const cancelReq: DiscardRequest = { count: 2, candidates: [a, b, c], allowCancel: true };
    const second = track(h.remote.askForDiscard(h.human, cancelReq), h);
    const id2 = String(h.lastPrompt().requestId);
    expect(h.remote.handleAnswer(id2, { kind: 'cards', optionIds: ['c0'] })).toEqual({ ok: false, code: 'INVALID_ANSWER' });
    expect(h.remote.handleAnswer(id2, { kind: 'cards', optionIds: [] })).toEqual({ ok: true });
    await Promise.resolve();
    expect(second.value).toEqual([]);

    const third = track(h.remote.askForDiscard(h.human, cancelReq), h);
    const id3 = String(h.lastPrompt().requestId);
    expect(h.remote.handleAnswer(id3, { kind: 'cards', optionIds: ['c0', 'c2'] })).toEqual({ ok: true });
    await Promise.resolve();
    expect(third.value).toEqual([a, c]);
  });

  it('choice：保持 choices 顺序/值，只接受其中一项；hint 白名单（英魂 target+x；未知技能 {}）', async () => {
    const h = new DirectRemoteHarness({ autoAck: true, timer: { mode: 'unlimited' } });
    const req: ChoiceRequest = { skill: 'yinghun', choices: ['dxt1', 'd1tx'], data: { target: h.players[0], x: 2, secret: 'drop' } };
    const handled = track(h.remote.askForChoice(h.human, req), h);
    const frame = h.lastPrompt();
    const prompt = frame.prompt as Extract<PromptBody, { kind: 'choice' }>;
    expect(prompt.kind).toBe('choice');
    expect(prompt.skill).toBe('yinghun');
    expect(prompt.choices).toEqual(['dxt1', 'd1tx']);
    expect(prompt.hint).toEqual({ target: { kind: 'seat', seat: 0 }, x: 2 });
    expect(JSON.stringify(prompt)).not.toContain('drop');
    expect(parseServerMessage(frame).ok).toBe(true);
    const requestId = String(frame.requestId);
    expect(h.remote.handleAnswer(requestId, { kind: 'choice', value: 'other' })).toEqual({ ok: false, code: 'INVALID_ANSWER' });
    expect(h.remote.handleAnswer(requestId, { kind: 'choice', value: 'd1tx' })).toEqual({ ok: true });
    await Promise.resolve();
    expect(handled.value).toBe('d1tx');

    track(h.remote.askForChoice(h.human, { skill: 'mystery', choices: ['a'], data: { target: h.players[1] } }), h);
    expect((h.lastPrompt().prompt as Extract<PromptBody, { kind: 'choice' }>).hint).toEqual({});
  });

  it('choose-player / choose-players：seat(s) 映射原 Player、pass→null、[] 与 pass 语义区分', async () => {
    const h = new DirectRemoteHarness({ autoAck: true, timer: { mode: 'unlimited' }, seats: 4 });
    const [, p1, p2, p3] = h.players;
    const single = track(h.remote.askForPlayerChosen(h.human, [p1!, p2!], 'leiji'), h);
    const frame = h.lastPrompt();
    expect(frame.prompt).toMatchObject({ kind: 'choose-player', seat: 0, candidateSeats: [1, 2], reason: 'leiji' });
    expect(parseServerMessage(frame).ok).toBe(true);
    const id = String(frame.requestId);
    expect(h.remote.handleAnswer(id, { kind: 'seat', seat: 0 })).toEqual({ ok: false, code: 'INVALID_ANSWER' });
    expect(h.remote.handleAnswer(id, { kind: 'seats', seats: [1] })).toEqual({ ok: false, code: 'INVALID_ANSWER' });
    expect(h.remote.handleAnswer(id, { kind: 'seat', seat: 2 })).toEqual({ ok: true });
    await Promise.resolve();
    expect(single.value).toBe(p2);
    const singlePass = track(h.remote.askForPlayerChosen(h.human, [p1!, p2!], 'leiji'), h);
    expect(h.remote.handleAnswer(String(h.lastPrompt().requestId), { kind: 'pass' })).toEqual({ ok: true });
    await Promise.resolve();
    expect(singlePass.value).toBeNull();

    const opts = { min: 1, max: 2, reason: 'tuxi' };
    const multi = track(h.remote.askForPlayersChosen(h.human, [p1!, p2!, p3!], opts), h);
    const multiFrame = h.lastPrompt();
    expect(multiFrame.prompt).toMatchObject({ kind: 'choose-players', candidateSeats: [1, 2, 3], min: 1, max: 2, reason: 'tuxi' });
    expect(parseServerMessage(multiFrame).ok).toBe(true);
    const mid = String(multiFrame.requestId);
    expect(h.remote.handleAnswer(mid, { kind: 'seats', seats: [] })).toEqual({ ok: false, code: 'INVALID_ANSWER' });
    expect(h.remote.handleAnswer(mid, { kind: 'seats', seats: [2, 2] })).toEqual({ ok: false, code: 'INVALID_ANSWER' });
    expect(h.remote.handleAnswer(mid, { kind: 'seats', seats: [1, 2, 3] })).toEqual({ ok: false, code: 'INVALID_ANSWER' });
    expect(h.remote.handleAnswer(mid, { kind: 'seats', seats: [0] })).toEqual({ ok: false, code: 'INVALID_ANSWER' });
    expect(h.remote.handleAnswer(mid, { kind: 'seats', seats: [3, 1] })).toEqual({ ok: true });
    await Promise.resolve();
    expect(multi.value).toEqual([p3, p1]);
    expect((multi.value as unknown[])[0]).toBe(p3);
    const multiPass = track(h.remote.askForPlayersChosen(h.human, [p1!, p2!], opts), h);
    expect(h.remote.handleAnswer(String(h.lastPrompt().requestId), { kind: 'pass' })).toEqual({ ok: true });
    await Promise.resolve();
    expect(multiPass.value).toBeNull();
    const zeroMin = track(h.remote.askForPlayersChosen(h.human, [p1!, p2!], { min: 0, max: 2, reason: 'x' }), h);
    expect(h.remote.handleAnswer(String(h.lastPrompt().requestId), { kind: 'seats', seats: [] })).toEqual({ ok: true });
    await Promise.resolve();
    expect(zeroMin.value).toEqual([]);
  });

  it('invoke-skill：invoke true/false 原样 boolean（false 不是 null），无 pass；hint 白名单投影 beneficiary', async () => {
    const h = new DirectRemoteHarness({ autoAck: true, timer: { mode: 'unlimited' } });
    const reqData = { beneficiary: h.human, rawPlayer: h.players[1]!, nested: { evil: 1 } };
    const handled = track(h.remote.askForSkillInvoke(h.human, 'bazhen', reqData), h);
    const frame = h.lastPrompt();
    const prompt = frame.prompt as Extract<PromptBody, { kind: 'invoke-skill' }>;
    expect(prompt).toMatchObject({ kind: 'invoke-skill', seat: 0, skill: 'bazhen' });
    expect(prompt.hint).toEqual({ beneficiary: { kind: 'seat', seat: 0 } });
    expect(parseServerMessage(frame).ok).toBe(true);
    const requestId = String(frame.requestId);
    expect(h.remote.handleAnswer(requestId, { kind: 'pass' })).toEqual({ ok: false, code: 'INVALID_ANSWER' });
    expect(h.remote.handleAnswer(requestId, { kind: 'invoke', value: false })).toEqual({ ok: true });
    await Promise.resolve();
    expect(handled.value).toBe(false);
    expect(handled.value).not.toBeNull();
    const second = track(h.remote.askForSkillInvoke(h.human, 'mystery', { target: h.players[1], fn: () => 1 }), h);
    expect((h.lastPrompt().prompt as Extract<PromptBody, { kind: 'invoke-skill' }>).hint).toEqual({});
    expect(h.remote.handleAnswer(String(h.lastPrompt().requestId), { kind: 'invoke', value: true })).toEqual({ ok: true });
    await Promise.resolve();
    expect(second.value).toBe(true);
  });

  it('choose-card：可见牌 optionId→原 Card；hidden-hand→null 仅 handCount>0；五谷 handCount=0 拒绝 hidden-hand', async () => {
    const h = new DirectRemoteHarness({ autoAck: true, timer: { mode: 'unlimited' }, seats: 2 });
    const equipA = h.card('Crossbow', 'equip', 1, 'club');
    const equipB = h.card('EightDiagram', 'equip', 2, 'spade');
    const req: CardChoiceRequest = { target: h.players[1]!, visible: [equipA, equipB], handCount: 2, reason: 'dismantlement' };
    const handled = track(h.remote.askForCardChosen(h.human, req), h);
    const frame = h.lastPrompt();
    expect(frame.prompt).toMatchObject({ kind: 'choose-card', seat: 0, targetSeat: 1, handCount: 2, reason: 'dismantlement' });
    expect((frame.prompt as Extract<PromptBody, { kind: 'choose-card' }>).options.map((o) => o.optionId)).toEqual(['c0', 'c1']);
    expect(JSON.stringify(frame)).not.toContain('"hand":');
    // v2：PromptView.banner 可使用公开玩家名（targetSeat 对应的'电脑1'）；隐藏手牌/raw visible 仍绝不出现
    expect((frame.prompt as Extract<PromptBody, { kind: 'choose-card' }>).view.banner.text).toBe('请从 电脑1 的区域选一张牌');
    expect(JSON.stringify(frame)).not.toContain('"visible"');
    expect(parseServerMessage(frame).ok).toBe(true);
    const requestId = String(frame.requestId);
    expect(h.remote.handleAnswer(requestId, { kind: 'pass' })).toEqual({ ok: false, code: 'INVALID_ANSWER' });
    expect(h.remote.handleAnswer(requestId, { kind: 'card', optionId: 'c1' })).toEqual({ ok: true });
    await Promise.resolve();
    expect(handled.value).toBe(equipB);

    const hidden = track(h.remote.askForCardChosen(h.human, req), h);
    expect(h.remote.handleAnswer(String(h.lastPrompt().requestId), { kind: 'hidden-hand' })).toEqual({ ok: true });
    await Promise.resolve();
    expect(hidden.value).toBeNull();

    const graceReq: CardChoiceRequest = { target: h.human, visible: [equipA, equipB], handCount: 0, reason: 'amazing_grace' };
    const grace = track(h.remote.askForCardChosen(h.human, graceReq), h);
    expect(h.lastPrompt().prompt).toMatchObject({ kind: 'choose-card', targetSeat: 0, handCount: 0, reason: 'amazing_grace' });
    const graceId = String(h.lastPrompt().requestId);
    expect(h.remote.handleAnswer(graceId, { kind: 'hidden-hand' })).toEqual({ ok: false, code: 'INVALID_ANSWER' });
    expect(h.remote.handleAnswer(graceId, { kind: 'card', optionId: 'c0' })).toEqual({ ok: true });
    await Promise.resolve();
    expect(grace.value).toBe(equipA);
  });

  it('guanxing：私有顶牌只在本 prompt，按 optionId 映射回本次 req.cards 原实例；重复/遗漏/未知拒绝；pass→null', async () => {
    const h = new DirectRemoteHarness({ autoAck: true, timer: { mode: 'unlimited' }, seats: 2 });
    const top0 = h.card('slash', 'basic', 7, 'spade');
    const top1 = h.card('jink', 'basic', 2, 'heart');
    const top2 = h.card('peach', 'basic', 3, 'heart');
    const cards = [top0, top1, top2];
    const handled = track(h.remote.askForGuanxing(h.human, { cards, reason: 'guanxing' }), h);
    const frame = h.lastPrompt();
    const prompt = frame.prompt as Extract<PromptBody, { kind: 'guanxing' }>;
    expect(prompt.kind).toBe('guanxing');
    expect(prompt.reason).toBe('guanxing');
    expect(prompt.cards.map((o) => o.optionId)).toEqual(['c0', 'c1', 'c2']);
    expect(prompt.cards.map((o) => o.card.id)).toEqual([top0.id, top1.id, top2.id]);
    expect(parseServerMessage(frame).ok).toBe(true);
    const requestId = String(frame.requestId);
    expect(h.remote.handleAnswer(requestId, { kind: 'guanxing', top: ['c2', 'c0'], bottom: ['c2'] })).toEqual({ ok: false, code: 'INVALID_ANSWER' });
    expect(h.remote.handleAnswer(requestId, { kind: 'guanxing', top: ['c2', 'c0'], bottom: [] })).toEqual({ ok: false, code: 'INVALID_ANSWER' });
    expect(h.remote.handleAnswer(requestId, { kind: 'guanxing', top: ['c9'], bottom: ['c0', 'c1'] })).toEqual({ ok: false, code: 'INVALID_ANSWER' });
    expect(h.remote.handleAnswer(requestId, { kind: 'cards', optionIds: ['c0'] })).toEqual({ ok: false, code: 'INVALID_ANSWER' });
    expect(h.remote.handleAnswer(requestId, { kind: 'guanxing', top: ['c2', 'c0'], bottom: ['c1'] })).toEqual({ ok: true });
    await Promise.resolve();
    const arranged = handled.value as { top: Card[]; bottom: Card[] };
    expect(arranged.top).toHaveLength(2);
    expect(arranged.bottom).toHaveLength(1);
    expect(arranged.top[0]).toBe(top2); // 原实例，不是副本
    expect(arranged.top[1]).toBe(top0);
    expect(arranged.bottom[0]).toBe(top1);

    const pass = track(h.remote.askForGuanxing(h.human, { cards, reason: 'guanxing' }), h);
    expect(h.remote.handleAnswer(String(h.lastPrompt().requestId), { kind: 'pass' })).toEqual({ ok: true });
    await Promise.resolve();
    expect(pass.value).toBeNull();
  });
});

describe('RemoteHumanAgent：queryTargets 用引擎 canSelectTarget', () => {
  function queryHarness(): { h: DirectRemoteHarness; req: UseCardRequest; requestId: string; handled: Tracked<UseCardAnswer | null> } {
    const h = new DirectRemoteHarness({ autoAck: true, timer: finite(30000), seats: 4 });
    const [, other, , fourth] = h.players;
    const slash = h.card('slash', 'basic', 7);
    // 原候选 targets 是贪心提示：只含第一个合法目标 players[1]
    const req: UseCardRequest = { candidates: [{ card: slash, targets: [other!], minTargets: 1 }] };
    const handled = track(h.remote.askForUseCard(h.human, req), h);
    const requestId = String(h.lastPrompt().requestId);
    void fourth;
    return { h, req, requestId, handled };
  }

  it('单目标贪心候选：以 selectedSeats=[] 查询返回全部可加入座位（不假设只有贪心第一人）', () => {
    const { h, requestId } = queryHarness();
    const seqBefore = h.channel.lastAssignedSeq;
    const delaysBefore = h.clock.pendingDelays();
    const result = h.remote.handleQueryTargets(requestId, 'c0', []);
    // 4 人环：0 的距离为 1 的座位是 1 与 3
    expect(result).toEqual({ ok: true, legalSeats: [1, 3] });
    expect(h.channel.lastAssignedSeq).toBe(seqBefore); // 不占 seq
    expect(h.clock.pendingDelays()).toEqual(delaysBefore); // 不重置计时
    expect(h.frames.filter((f) => f.t === 'targets')).toHaveLength(0); // 由 host 回 targets 帧；remote 只返回座位
  });

  it('乱舞 allowedTargets 白名单：查询结果严格是白名单子集；答案也受白名单约束', async () => {
    const h = new DirectRemoteHarness({ autoAck: true, timer: finite(30000), seats: 4 });
    const [, other] = h.players;
    const slash = h.card('slash', 'basic', 7);
    const req: UseCardRequest = {
      candidates: [{ card: slash, targets: [other!], minTargets: 1 }],
      purpose: 'luanwu',
      allowedTargets: [other!],
    };
    const handled = track(h.remote.askForUseCard(h.human, req), h);
    const frame = h.lastPrompt();
    const requestId = String(frame.requestId);
    expect(h.remote.handleQueryTargets(requestId, 'c0', [])).toEqual({ ok: true, legalSeats: [1] });
    // 已选合法前缀 1 后再查：普通杀只能一个目标 → 无更多可加
    expect(h.remote.handleQueryTargets(requestId, 'c0', [1])).toEqual({ ok: true, legalSeats: [] });
    // 非法前缀：3 在白名单外（即使距离合法）
    expect(h.remote.handleQueryTargets(requestId, 'c0', [3])).toEqual({ ok: false });
    expect(h.remote.handleAnswer(requestId, { kind: 'use', optionId: 'c0', targetSeats: [3] })).toEqual({ ok: false, code: 'INVALID_ANSWER' });
    expect(h.remote.handleAnswer(requestId, { kind: 'use', optionId: 'c0', targetSeats: [1] })).toEqual({ ok: true });
    await Promise.resolve();
    expect((handled.value as UseCardAnswer).targets[0]).toBe(other);
  });

  it('非 requiresTargets 候选 / 未知 optionId / 错 requestId / 无活动询问 / 非出牌类 prompt → INVALID_QUERY（ok:false）', async () => {
    const h = new DirectRemoteHarness({ autoAck: true, timer: finite(30000), seats: 4 });
    const crossbow = h.card('Crossbow', 'equip', 1, 'club');
    const slash = h.card('slash', 'basic', 7);
    const req: PlayRequest = {
      candidates: [{ card: crossbow, targets: [] }, { card: slash, targets: [h.players[1]!], minTargets: 1 }],
      activeSkills: [],
    };
    track(h.remote.askForPlayAction(h.human, req), h);
    const frame = h.lastPrompt();
    expect((frame.prompt as { kind: string }).kind).toBe('play');
    const requestId = String(frame.requestId);
    expect(h.remote.handleQueryTargets(requestId, 'c0', [])).toEqual({ ok: false });
    expect(h.remote.handleQueryTargets(requestId, 'c9', [])).toEqual({ ok: false });
    expect(h.remote.handleQueryTargets('p999', 'c1', [])).toEqual({ ok: false });
    expect(h.remote.handleQueryTargets(requestId, 'c1', [0])).toEqual({ ok: false }); // 自己不是合法前缀
    expect(h.remote.handleQueryTargets(requestId, 'c1', [2])).toEqual({ ok: false }); // 距离不合法
    expect(h.remote.handleQueryTargets(requestId, 'c1', [])).toEqual({ ok: true, legalSeats: [1, 3] });
    // 已到期但回调未跑：query 也先 timeout 结清
    h.clock.setNow(30000);
    expect(h.remote.handleQueryTargets(requestId, 'c1', [])).toEqual({ ok: false });
    expect(h.framesOfType('promptClosed')[0]).toMatchObject({ reason: 'timeout' });

    const h2 = new DirectRemoteHarness({ autoAck: true, timer: { mode: 'unlimited' }, seats: 2 });
    track(h2.remote.askForSkillInvoke(h2.human, 'bazhen'), h2);
    expect(h2.remote.handleQueryTargets(String(h2.lastPrompt().requestId), 'c0', [])).toEqual({ ok: false });
  });
});
