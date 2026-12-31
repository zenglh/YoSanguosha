import { describe, expect, it } from 'vitest';
import type { ClientMessage, PlayPrompt, PromptBody } from '../src/protocol';
import { HIDDEN_HAND_OPTION } from '../src/web/client/answers';
import { createGraceState, type GraceState } from '../src/web/client/grace';
import {
  InteractionController,
  canConfirmDraft,
  createInteractionState,
  type ActivePrompt,
  type InteractionState,
} from '../src/web/client/interaction';
import { directPlayHint } from '../src/web/client/view-model';
import { activePromptFrom, f } from './web-client-support';

interface Harness {
  readonly controller: InteractionController;
  readonly sent: ClientMessage[];
  readonly active: ActivePrompt;
  answers(): Extract<ClientMessage, { t: 'answer' }>[];
}

function harness(name: string, variant?: (prompt: F2) => void): Harness {
  const active = activePromptFrom(name, variant);
  const sent: ClientMessage[] = [];
  const controller = new InteractionController({ send: (message) => sent.push(message) });
  controller.syncPrompt(active);
  return { controller, sent, active, answers: () => sent.filter((m): m is Extract<ClientMessage, { t: 'answer' }> => m.t === 'answer') };
}

type F2 = { [key: string]: unknown };

/** 全部非五谷 choose-card reason（引擎真实取值，含大小写）。 */
const CARD_REASONS = ['dismantlement', 'snatch', 'IceSword', 'mengjin', 'fankui', 'lieren', 'guzheng', 'qiaobian', 'buqu'] as const;

describe('phase49 M3 · InteractionController 中央选牌本机草稿（非五谷 choose-card）', () => {
  it.each(CARD_REASONS)('%s：全部非五谷 reason 都先本机选牌零帧、确认才发唯一一帧 encodeChooseCard', (reason) => {
    const h = harness('prompt-choose-card', (prompt) => {
      prompt.reason = reason;
      prompt.handCount = 2;
      f(f(prompt.view)).cancelAllowed = false;
    });
    expect(h.controller.getState().pick).toEqual({ kind: 'card' });
    expect(h.sent).toHaveLength(0);
    // 明牌 c0：选中→换到暗背→再点取消，全部零帧
    h.controller.pick('c0');
    expect(h.controller.getState().pick).toEqual({ kind: 'card', selected: 'c0' });
    h.controller.pick('hidden-hand:2');
    expect(h.controller.getState().pick).toEqual({ kind: 'card', selected: 'hidden-hand:2' });
    h.controller.pick('hidden-hand:2');
    expect(h.controller.getState().pick).toEqual({ kind: 'card' });
    expect(h.sent).toHaveLength(0);
    expect(canConfirmDraft(h.controller.getState(), h.active.prompt)).toBe(false);
    h.controller.confirm();
    expect(h.sent, '空草稿不能确认').toHaveLength(0);
    // 明牌确认：恰一帧真实 optionId；第二击被提交锁吞掉
    h.controller.pick('c1');
    h.controller.confirm();
    expect(h.answers()).toEqual([{ v: 3, t: 'answer', requestId: h.active.requestId, answer: { kind: 'card', optionId: 'c1' } }]);
    expect(h.controller.getState().submitting).toBe(true);
    h.controller.confirm();
    expect(h.sent).toHaveLength(1);
  });

  it('N 张暗背各有本机焦点键，但任一张确认都只发同一 hidden-hand 哨兵；越界/非法键被忽略', () => {
    for (const ordinal of [1, 2, 3, 4]) {
      const h = harness('prompt-choose-card', (prompt) => {
        prompt.reason = 'IceSword';
        prompt.handCount = 4;
      });
      expect(h.controller.getState().pick).toEqual({ kind: 'card' });
      h.controller.pick(`hidden-hand:${ordinal}`);
      expect(h.controller.getState().pick).toEqual({ kind: 'card', selected: `hidden-hand:${ordinal}` });
      expect(h.sent).toHaveLength(0);
      h.controller.confirm();
      expect(h.answers()).toEqual([{ v: 3, t: 'answer', requestId: 'p10', answer: { kind: 'hidden-hand' } }]);
      expect(h.sent).toHaveLength(1);
    }
    const bad = harness('prompt-choose-card', (prompt) => {
      prompt.reason = 'dismantlement';
      prompt.handCount = 3;
    });
    for (const key of ['hidden-hand:0', 'hidden-hand:4', 'hidden-hand:x', 'hidden-hand:', 'bogus']) bad.controller.pick(key);
    expect(bad.controller.getState().pick).toEqual({ kind: 'card' });
    // 旧 choose(value) 入口同样仅改草稿（哨兵映射第一张暗背的视觉键），不提前发帧
    bad.controller.choose(HIDDEN_HAND_OPTION);
    expect(bad.controller.getState().pick).toEqual({ kind: 'card', selected: 'hidden-hand:1' });
    expect(bad.sent).toHaveLength(0);
    bad.controller.confirm();
    expect(bad.answers()).toHaveLength(1);
    expect(bad.answers()[0]!.answer).toEqual({ kind: 'hidden-hand' });
  });

  it('提交锁：submitting 期间 pick/clearPick/escape/confirm 不改草稿不产生第二帧；STALE_REQUEST 不解锁', () => {
    const h = harness('prompt-choose-card', (prompt) => {
      prompt.reason = 'snatch';
      prompt.handCount = 2;
    });
    h.controller.pick('c0');
    h.controller.confirm();
    expect(h.sent).toHaveLength(1);
    const locked = h.controller.getState();
    h.controller.pick('hidden-hand:1');
    h.controller.clearPick();
    h.controller.escape();
    h.controller.confirm();
    expect(h.controller.getState().pick).toEqual(locked.pick);
    expect(h.controller.getState().submitting).toBe(true);
    expect(h.sent).toHaveLength(1);
    h.controller.handleError('STALE_REQUEST', { command: 'answer', requestId: h.active.requestId });
    expect(h.controller.getState().submitting).toBe(true);
    expect(h.sent).toHaveLength(1);
  });

  it('Esc / 清高亮只清本机零帧（不发送 cancel/pass）；再选可确认；取消编码对 choose-card 禁用', () => {
    const h = harness('prompt-choose-card', (prompt) => {
      prompt.reason = 'dismantlement';
      prompt.handCount = 2;
    });
    h.controller.cancel();
    expect(h.sent).toHaveLength(0);
    h.controller.pick('hidden-hand:1');
    expect(h.controller.getState().pick?.selected).toBe('hidden-hand:1');
    h.controller.escape();
    expect(h.controller.getState().pick).toEqual({ kind: 'card' });
    expect(h.sent).toHaveLength(0);
    expect(canConfirmDraft(h.controller.getState(), h.active.prompt)).toBe(false);
    h.controller.confirm();
    expect(h.sent).toHaveLength(0);
    h.controller.pick('hidden-hand:2');
    h.controller.clearPick();
    expect(h.controller.getState().pick).toEqual({ kind: 'card' });
    expect(h.sent).toHaveLength(0);
    h.controller.pick('c0');
    h.controller.confirm();
    expect(h.answers()).toEqual([{ v: 3, t: 'answer', requestId: 'p10', answer: { kind: 'card', optionId: 'c0' } }]);
  });

  it('INVALID_ANSWER：只解除提交锁并提示重试，保留本机高亮草稿；旧 requestId 不解锁；重试只多一帧', () => {
    const h = harness('prompt-choose-card', (prompt) => {
      prompt.reason = 'qiaobian';
      prompt.handCount = 0;
    });
    h.controller.pick('c0');
    h.controller.confirm();
    expect(h.sent).toHaveLength(1);
    h.controller.handleError('INVALID_ANSWER', { command: 'answer', requestId: 'old-request' });
    expect(h.controller.getState().submitting).toBe(true);
    h.controller.handleError('INVALID_ANSWER', { command: 'answer', requestId: 'p10' });
    expect(h.controller.getState().submitting).toBe(false);
    expect(h.controller.getState().notice).toBe('操作未被接受，请重试');
    expect(h.controller.getState().pick).toEqual({ kind: 'card', selected: 'c0' });
    expect(canConfirmDraft(h.controller.getState(), h.active.prompt)).toBe(true);
    h.controller.pick('c1'); // 解锁后可换选（清掉旧提示）
    expect(h.controller.getState().notice).toBeUndefined();
    h.controller.confirm();
    expect(h.answers()).toEqual([
      { v: 3, t: 'answer', requestId: 'p10', answer: { kind: 'card', optionId: 'c0' } },
      { v: 3, t: 'answer', requestId: 'p10', answer: { kind: 'card', optionId: 'c1' } },
    ]);
  });

  it('promptClosed / 超时 / 断线 reset / 新局新 requestId / 换题都清空草稿与提交锁', () => {
    // promptClosed/timeout：syncPrompt(undefined)
    const closed = harness('prompt-choose-card', (prompt) => {
      prompt.reason = 'dismantlement';
      prompt.handCount = 2;
    });
    closed.controller.pick('hidden-hand:2');
    closed.controller.syncPrompt(undefined);
    expect(closed.controller.getState()).toEqual(createInteractionState());
    closed.controller.pick('hidden-hand:1');
    closed.controller.confirm();
    expect(closed.sent).toHaveLength(0);

    // 断线 / 返回设置 / 重开：reset() 彻底清空（含已提交锁）
    const reset = harness('prompt-choose-card', (prompt) => {
      prompt.reason = 'snatch';
      prompt.handCount = 1;
    });
    reset.controller.pick('hidden-hand:1');
    reset.controller.reset();
    expect(reset.controller.getState()).toEqual(createInteractionState());
    reset.controller.confirm();
    expect(reset.sent).toHaveLength(0);

    // 新局/新询问（新 requestId）：旧草稿与旧锁不带入
    const changed = harness('prompt-choose-card', (prompt) => {
      prompt.reason = 'guzheng';
      prompt.handCount = 1;
    });
    changed.controller.pick('c0');
    changed.controller.confirm();
    expect(changed.sent).toHaveLength(1);
    changed.controller.syncPrompt({ ...changed.active, requestId: 'p-later' });
    expect(changed.controller.getState()).toMatchObject({ requestId: 'p-later', promptKind: 'choose-card', submitting: false, pick: { kind: 'card' } });
    expect(changed.controller.getState().pick?.selected).toBeUndefined();
    changed.controller.confirm();
    changed.controller.pick('c1');
    expect(changed.sent).toHaveLength(1);

    // 询问类型更换（新 prompt 为 play）：旧 pick 草稿消失
    const switched = harness('prompt-choose-card');
    switched.controller.pick('c0');
    switched.controller.syncPrompt(activePromptFrom('prompt-play'));
    expect(switched.controller.getState().pick).toBeUndefined();
    expect(switched.controller.getState().requestId).toBe('p1');
  });
});

describe('phase49 M3 · InteractionController 五谷草稿与确认提交', () => {
  const setup = () => {
    const active = activePromptFrom('prompt-choose-card'); // p10 amazing_grace options c0/c1
    const prompt = active.prompt;
    if (prompt.kind !== 'choose-card') throw new Error('expected choose-card');
    const grace: GraceState = createGraceState(prompt.options.map((option) => option.card));
    return { active, prompt, grace };
  };

  it('点选/换选/再点/清高亮只改本机草稿零帧，不写 graceOptimistic、不提交；确认后才乐观标人并恰发一帧', () => {
    const { grace } = setup();
    const h = harness('prompt-choose-card');
    expect(h.controller.getState().pick).toEqual({ kind: 'grace' });
    h.controller.pick('c0', grace, 0);
    expect(h.controller.getState().pick).toEqual({ kind: 'grace', selected: 'c0' });
    expect(h.sent).toHaveLength(0);
    expect(h.controller.getState().graceOptimistic).toBeUndefined();
    expect(h.controller.getState().submitting).toBe(false);
    h.controller.pick('c1', grace, 0);
    expect(h.controller.getState().pick).toEqual({ kind: 'grace', selected: 'c1' });
    expect(h.sent).toHaveLength(0);
    h.controller.pick('c1', grace, 0);
    expect(h.controller.getState().pick).toEqual({ kind: 'grace' });
    h.controller.escape();
    expect(h.controller.getState().pick).toEqual({ kind: 'grace' });
    expect(h.sent).toHaveLength(0);
    // 空草稿确认：不发
    h.controller.confirm(grace, 0);
    expect(h.sent).toHaveLength(0);
    // 重新点选 c1 → 确认：一帧 card c1 + 乐观灰化 + 提交锁
    h.controller.pick('c1', grace, 0);
    expect(h.sent).toHaveLength(0);
    h.controller.confirm(grace, 0);
    expect(h.answers()).toEqual([{ v: 3, t: 'answer', requestId: 'p10', answer: { kind: 'card', optionId: 'c1' } }]);
    expect(h.controller.getState().graceOptimistic).toEqual({ requestId: 'p10', optionId: 'c1', cardId: 2 });
    expect(h.controller.getState().submitting).toBe(true);
    // 双击/换选/清高亮/Esc 都锁死
    h.controller.confirm(grace, 0);
    h.controller.pick('c0', grace, 0);
    h.controller.clearPick();
    h.controller.escape();
    expect(h.sent).toHaveLength(1);
    expect(h.controller.getState().pick?.selected).toBe('c1');
  });

  it('非法输入忽略：非本人座位 / 未知 option / 不在亮牌池 / 已被选走 / 无 grace 态；无草稿不能确认', () => {
    const { active, prompt, grace } = setup();
    const h = harness('prompt-choose-card');
    h.controller.pick('c0', grace, 1); // prompt.seat=0，不是本人轮次
    h.controller.pick('bad', grace, 0);
    h.controller.pick('c0', createGraceState([prompt.options[1]!.card]), 0); // 亮牌池不含该牌
    h.controller.pick('c0', undefined, 0);
    expect(h.controller.getState().pick).toEqual({ kind: 'grace' });
    // 已被其他角色选走的牌不可点
    const taken: GraceState = { ...grace, taken: new Map([[1, { seat: 1, name: '电脑1' }]]) };
    h.controller.pick('c0', taken, 0);
    expect(h.controller.getState().pick).toEqual({ kind: 'grace' });
    h.controller.confirm(taken, 0);
    expect(h.sent).toHaveLength(0);
    // 草稿选 c0 后，权威状态在确认前被别人拿走 → 确认不发帧
    h.controller.pick('c0', grace, 0);
    expect(h.controller.getState().pick?.selected).toBe('c0');
    h.controller.confirm(taken, 0);
    expect(h.sent).toHaveLength(0);
    expect(h.controller.getState().submitting).toBe(false);
    // 换成仍可选的 c1 后可确认
    h.controller.pick('c1', taken, 0);
    h.controller.pick('c1', taken, 0); // 取消
    expect(h.controller.getState().pick).toEqual({ kind: 'grace' });
    h.controller.pick('c1', taken, 0);
    h.controller.confirm(taken, 0);
    expect(h.answers()).toEqual([{ v: 3, t: 'answer', requestId: 'p10', answer: { kind: 'card', optionId: 'c1' } }]);
    expect(active.requestId).toBe('p10');
  });

  it('INVALID_ANSWER 回滚乐观与锁并保留草稿；STALE 不误解锁；promptClosed/timeout/断线/新局清草稿与乐观', () => {
    const { grace } = setup();
    const h = harness('prompt-choose-card');
    h.controller.pick('c1', grace, 0);
    h.controller.confirm(grace, 0);
    expect(h.sent).toHaveLength(1);
    expect(h.controller.getState().graceOptimistic).toEqual({ requestId: 'p10', optionId: 'c1', cardId: 2 });
    h.controller.handleError('STALE_REQUEST', { command: 'answer', requestId: 'p10' });
    expect(h.controller.getState().submitting).toBe(true);
    expect(h.controller.getState().graceOptimistic?.optionId).toBe('c1');
    h.controller.handleError('INVALID_ANSWER', { command: 'answer', requestId: 'old' });
    expect(h.controller.getState().submitting).toBe(true);
    h.controller.handleError('INVALID_ANSWER', { command: 'answer', requestId: 'p10' });
    expect(h.controller.getState().submitting).toBe(false);
    expect(h.controller.getState().graceOptimistic).toBeUndefined();
    expect(h.controller.getState().notice).toBe('操作未被接受，请重试');
    expect(h.controller.getState().pick).toEqual({ kind: 'grace', selected: 'c1' });
    // 重试：保留草稿直接确认，只多一帧
    h.controller.confirm(grace, 0);
    expect(h.answers()).toHaveLength(2);
    expect(h.controller.getState().graceOptimistic?.optionId).toBe('c1');
    // promptClosed（超时/已答）清草稿、乐观、锁
    h.controller.syncPrompt(undefined);
    expect(h.controller.getState()).toEqual(createInteractionState());
    h.controller.confirm(grace, 0);
    h.controller.pick('c1', grace, 0);
    expect(h.sent).toHaveLength(2);
    // 断线 reset / 新局新 requestId 同样清空
    const reset = harness('prompt-choose-card');
    reset.controller.pick('c0', grace, 0);
    reset.controller.reset();
    expect(reset.controller.getState()).toEqual(createInteractionState());
    const changed = harness('prompt-choose-card');
    changed.controller.pick('c0', grace, 0);
    changed.controller.confirm(grace, 0);
    changed.controller.syncPrompt({ ...changed.active, requestId: 'p-later' });
    expect(changed.controller.getState()).toMatchObject({ requestId: 'p-later', submitting: false, pick: { kind: 'grace' } });
    expect(changed.controller.getState().graceOptimistic).toBeUndefined();
    changed.controller.confirm(grace, 0);
    expect(changed.sent).toHaveLength(1);
  });
});

describe('phase49 M3 §3.3.1 · 直选目标轻提示纯函数', () => {
  const basePlay = (): PlayPrompt =>
    ({
      kind: 'play',
      seat: 0,
      candidates: [{ optionId: 'c0', card: { id: 1, objectName: 'dismantlement', suit: 'spade', number: 3, type: 'trick' }, requiresTargets: true, minTargets: 1 }],
      activeSkills: [],
      view: { banner: { text: '轮到你出牌：选一张牌与目标，或点技能按钮发动技能', tone: 'act' }, cancelAllowed: true, singleClick: false },
    }) as unknown as PlayPrompt;
  const draft = (patch: Partial<InteractionState['play']>): InteractionState => ({ ...createInteractionState(), requestId: 'p1', promptKind: 'play', play: { targets: [], viewAs: null, ...patch } });

  it('未选牌/已选需目标/已选无目标/目标已足分别给出单行短句；过河拆桥示例「过河拆桥 · 请点选一名其他角色」', () => {
    expect(directPlayHint(basePlay(), draft({}))).toBe('出牌阶段 · 请选一张牌');
    const withSkill = { ...basePlay(), activeSkills: [{ skill: 'zhiheng', label: '制衡' }] } as PlayPrompt;
    expect(directPlayHint(withSkill, draft({}))).toBe('出牌阶段 · 请选一张牌或发动技能');
    expect(directPlayHint(basePlay(), draft({ optionId: 'c0' }))).toBe('过河拆桥 · 请点选一名其他角色');
    // 已选无目标牌（诸葛连弩）
    const crossbow = { ...basePlay(), candidates: [{ optionId: 'c1', card: { id: 21, objectName: 'Crossbow', suit: 'club', number: 1, type: 'equip' }, requiresTargets: false, minTargets: 0 }] } as unknown as PlayPrompt;
    expect(directPlayHint(crossbow, draft({ optionId: 'c1' }))).toContain('点确认或右键已选牌使用');
    // 目标已足且权威 targetResult 匹配 → 提示显式确认/右键（仍不自动提交；本函数无发送副作用）
    const ready = draft({
      optionId: 'c0',
      targets: [1],
      targetResult: { queryId: 'q1', requestId: 'p1', optionId: 'c0', prefix: [1], legalSeats: [] },
    });
    expect(directPlayHint(basePlay(), ready)).toBe('过河拆桥 · 已选 1 个目标，点确认或右键已选牌');
    expect(canConfirmDraft(ready, basePlay())).toBe(true);
    // 只有前缀结果但尚未选目标 → 仍是请点选
    expect(directPlayHint(basePlay(), draft({ optionId: 'c0', targetResult: { queryId: 'q1', requestId: 'p1', optionId: 'c0', prefix: [], legalSeats: [1] } }))).toBe('过河拆桥 · 请点选一名其他角色');
    // 已提交等待服务端
    const submitted: InteractionState = { ...draft({ optionId: 'c0', targets: [1] }), submitting: true };
    expect(directPlayHint(basePlay(), submitted)).toBe('过河拆桥 · 已提交，等待服务端处理');
  });

  it('特殊 purpose（借刀/青龙/乱武等）与 ViewAs 模式返回 undefined，保留权威 askText；use-card 普通态短句', () => {
    const real = activePromptFrom('prompt-use-card');
    if (real.prompt.kind !== 'use-card') throw new Error('fixture');
    expect(real.prompt.purpose).toBe('luanwu');
    expect(directPlayHint(real.prompt, createInteractionState())).toBeUndefined();
    expect(directPlayHint(real.prompt, draft({ viewAs: { skill: 'lianhuan', pickedIds: [] } }))).toBeUndefined();
    const collateral = { ...basePlay(), purpose: 'collateral' } as PlayPrompt;
    expect(directPlayHint(collateral, draft({ optionId: 'c0' }))).toBeUndefined();
    const ordinaryUse = { ...basePlay(), kind: 'use-card' } as unknown as Extract<PromptBody, { kind: 'use-card' }>;
    expect(directPlayHint(ordinaryUse, draft({}))).toBe('请选择要使用的牌');
    expect(directPlayHint(ordinaryUse, draft({ optionId: 'c0' }))).toBe('过河拆桥 · 请点选一名其他角色');
  });
});
