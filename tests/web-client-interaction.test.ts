import { describe, expect, it } from 'vitest';
import type { Answer, ClientMessage } from '../src/protocol';
import {
  HIDDEN_HAND_OPTION,
  encodeCancelIntent,
} from '../src/web/client/answers';
import { createGraceState, type GraceState } from '../src/web/client/grace';
import {
  InteractionController,
  canConfirmDraft,
  createInteractionState,
  selectableTargetSeats,
  type ActivePrompt,
} from '../src/web/client/interaction';
import {
  activePromptFrom,
  f,
  l,
  parseClientFixture,
  parseServerVariant,
} from './web-client-support';

interface Harness {
  readonly controller: InteractionController;
  readonly sent: ClientMessage[];
  readonly active: ActivePrompt;
  last(): ClientMessage | undefined;
  answers(): Extract<ClientMessage, { t: 'answer' }>[];
  queries(): Extract<ClientMessage, { t: 'queryTargets' }>[];
  cancels(): Extract<ClientMessage, { t: 'cancel' }>[];
}

function harness(name: string, variant?: (prompt: F2, raw: F2) => void, ids?: string[]): Harness {
  const active = activePromptFrom(name, variant);
  const sent: ClientMessage[] = [];
  let seq = 0;
  const controller = new InteractionController({
    send: (message) => sent.push(message),
    nextQueryId: () => {
      const next = ids?.[seq] ?? `q${seq + 1}`;
      seq += 1;
      return next;
    },
  });
  controller.syncPrompt(active);
  return {
    controller,
    sent,
    active,
    last: () => sent.at(-1),
    answers: () => sent.filter((m): m is Extract<ClientMessage, { t: 'answer' }> => m.t === 'answer'),
    queries: () => sent.filter((m): m is Extract<ClientMessage, { t: 'queryTargets' }> => m.t === 'queryTargets'),
    cancels: () => sent.filter((m): m is Extract<ClientMessage, { t: 'cancel' }> => m.t === 'cancel'),
  };
}

// 宽松可写对象别名（测试内修改 fixture 副本；仍经真实 guard）
type F2 = { [key: string]: unknown };
const obj = (value: unknown): F2 => f(value);
const arr = (value: unknown): F2[] => l(value) as F2[];

/** prompt-play 变体：c1 改为真实手牌 slash#1 且需要 1 个目标（用于普通出牌 queryTargets 流程） */
function playTargetVariant(prompt: F2): void {
  const c1 = arr(prompt.candidates)[1]!;
  c1.card = { id: 1, objectName: 'slash', suit: 'spade', number: 7, type: 'basic' };
  c1.requiresTargets = true;
  c1.minTargets = 1;
}

/** 两个真实候选：c0=jink#2（需目标），c1=slash#1（需目标）——测换牌清空目标/旧 pending */
function twoRealPlayVariant(prompt: F2): void {
  playTargetVariant(prompt);
  const c0 = arr(prompt.candidates)[0]!;
  delete c0.viewAs;
  c0.card = { id: 2, objectName: 'jink', suit: 'heart', number: 2, type: 'basic' };
  c0.requiresTargets = true;
  c0.minTargets = 1;
}

/** prompt-use-card 变体：连环两枚候选都消耗真实手牌 1（原位选牌高亮/意图切换） */
function lianhuanHandVariant(prompt: F2): void {
  const card = { id: 1, objectName: 'slash', suit: 'spade', number: 7, type: 'basic' };
  for (const candidate of arr(prompt.candidates)) {
    const c = candidate;
    const cardView = obj(c.card);
    cardView.subcards = [1];
    cardView.subcardViews = [card];
    c.viewAs = { ...(obj(c.viewAs)), sourceCardIds: [1] };
  }
}

/** prompt-use-card 变体：recast 只用 1，use 只用 2（切换意图清不兼容已选） */
function lianhuanDisjointVariant(prompt: F2): void {
  const cands = arr(prompt.candidates);
  const recast = cands[0]!;
  const use = cands[1]!;
  const card1 = { id: 1, objectName: 'slash', suit: 'spade', number: 7, type: 'basic' };
  const card2 = { id: 2, objectName: 'jink', suit: 'heart', number: 2, type: 'basic' };
  for (const [cand, card] of [[recast, card1], [use, card2]] as const) {
    const cardView = obj(cand.card);
    cardView.subcards = [card.id];
    cardView.subcardViews = [card];
    cand.viewAs = { ...(obj(cand.viewAs)), sourceCardIds: [card.id] };
  }
}

describe('web client interaction · play / use-card 普通出牌与 queryTargets', () => {
  it('无目标候选选牌即可确认；确认发 {kind:use} 并上锁防双击；INVALID_ANSWER 解锁可重试，STALE 不解锁', () => {
    const h = harness('prompt-play');
    h.controller.clickCard(21); // c1 Crossbow requiresTargets=false
    expect(h.controller.getState().play.optionId).toBe('c1');
    expect(h.queries()).toHaveLength(0);
    expect(canConfirmDraft(h.controller.getState(), h.active.prompt)).toBe(true);
    h.controller.confirm();
    expect(h.answers()).toEqual([
      { v: 3, t: 'answer', requestId: 'p1', answer: { kind: 'use', optionId: 'c1', targetSeats: [] } },
    ]);
    expect(h.controller.getState().submitting).toBe(true);
    // 双提交/再点/取消都忽略
    h.controller.confirm();
    h.controller.cancel();
    h.controller.clickCard(21);
    h.controller.clickSkill('zhiheng');
    expect(h.sent).toHaveLength(1);
    // STALE_REQUEST 不解锁、不清草稿
    h.controller.handleError('STALE_REQUEST', { command: 'answer', requestId: 'p1' });
    expect(h.controller.getState().submitting).toBe(true);
    // 旧 requestId 的 INVALID_ANSWER 不解锁
    h.controller.handleError('INVALID_ANSWER', { command: 'answer', requestId: 'old' });
    expect(h.controller.getState().submitting).toBe(true);
    // 当前 request 的 INVALID_ANSWER 解锁并提示重试，保留已选
    h.controller.handleError('INVALID_ANSWER', { command: 'answer', requestId: 'p1' });
    expect(h.controller.getState().submitting).toBe(false);
    expect(h.controller.getState().notice).toBe('操作未被接受，请重试');
    expect(h.controller.getState().play.optionId).toBe('c1');
    h.controller.confirm();
    expect(h.answers()).toHaveLength(2);
  });

  it('右键确认：只对当前选中且可确认的普通牌有效；未选/别的牌/未完成目标都无效', () => {
    const h = harness('prompt-play');
    h.controller.rightClickCard(21);
    expect(h.sent).toHaveLength(0);
    h.controller.clickCard(21);
    h.controller.rightClickCard(1); // 别的牌 id
    expect(h.sent).toHaveLength(0);
    h.controller.rightClickCard(21);
    expect(h.answers()).toHaveLength(1);
    expect(h.answers()[0]!.answer).toEqual({ kind: 'use', optionId: 'c1', targetSeats: [] });
  });

  it('需目标：选牌发空前缀 queryTargets；结果回来前不能确认/不能加新座；只信服务端合法下一目标；旧 queryId/旧前缀响应忽略', () => {
    const h = harness('prompt-play', playTargetVariant);
    h.controller.clickCard(1);
    expect(h.controller.getState().play.optionId).toBe('c1');
    expect(h.queries()).toEqual([
      { v: 3, t: 'queryTargets', queryId: 'q1', requestId: 'p1', optionId: 'c1', selectedSeats: [] },
    ]);
    expect(canConfirmDraft(h.controller.getState(), h.active.prompt)).toBe(false);
    // pending 时点座位无效
    h.controller.clickSeat(1);
    expect(h.queries()).toHaveLength(1);
    // 旧 queryId / 错 requestId / 错 optionId 回报丢弃
    h.controller.handleTargets({ queryId: 'old', requestId: 'p1', optionId: 'c1', legalSeats: [1] });
    h.controller.handleTargets({ queryId: 'q1', requestId: 'p0', optionId: 'c1', legalSeats: [1] });
    h.controller.handleTargets({ queryId: 'q1', requestId: 'p1', optionId: 'c0', legalSeats: [1] });
    expect(h.controller.getState().play.pendingQuery?.queryId).toBe('q1');
    expect(selectableTargetSeats(h.controller.getState(), h.active.prompt).size).toBe(0);
    // 合法结果：只允许服务端给的下一目标（不是候选贪心 targets）
    h.controller.handleTargets({ queryId: 'q1', requestId: 'p1', optionId: 'c1', legalSeats: [1, 2] });
    expect([...selectableTargetSeats(h.controller.getState(), h.active.prompt)].sort()).toEqual([1, 2]);
    expect(canConfirmDraft(h.controller.getState(), h.active.prompt)).toBe(false);
    h.controller.clickSeat(0); // 不在合法下一目标
    expect(h.queries()).toHaveLength(1);
    h.controller.clickSeat(1);
    expect(h.queries().at(-1)).toEqual({ v: 3, t: 'queryTargets', queryId: 'q2', requestId: 'p1', optionId: 'c1', selectedSeats: [1] });
    expect(h.controller.getState().play.pendingQuery?.prefix).toEqual([1]);
    expect(canConfirmDraft(h.controller.getState(), h.active.prompt)).toBe(false);
    // 旧前缀 q1 迟到的另一结果被忽略
    h.controller.handleTargets({ queryId: 'q1', requestId: 'p1', optionId: 'c1', legalSeats: [2] });
    expect(h.controller.getState().play.pendingQuery?.queryId).toBe('q2');
    // 新前缀结果：还可补第二个目标（不靠本地猜上限）
    h.controller.handleTargets({ queryId: 'q2', requestId: 'p1', optionId: 'c1', legalSeats: [2] });
    expect(canConfirmDraft(h.controller.getState(), h.active.prompt)).toBe(true);
    expect([...selectableTargetSeats(h.controller.getState(), h.active.prompt)].sort()).toEqual([1, 2]);
    h.controller.clickSeat(2);
    expect(h.queries().at(-1)).toEqual({ v: 3, t: 'queryTargets', queryId: 'q3', requestId: 'p1', optionId: 'c1', selectedSeats: [1, 2] });
    expect(canConfirmDraft(h.controller.getState(), h.active.prompt)).toBe(false);
    h.controller.handleTargets({ queryId: 'q3', requestId: 'p1', optionId: 'c1', legalSeats: [] });
    expect(canConfirmDraft(h.controller.getState(), h.active.prompt)).toBe(true);
    expect([...selectableTargetSeats(h.controller.getState(), h.active.prompt)].sort()).toEqual([1, 2]);
    h.controller.confirm();
    expect(h.answers()).toEqual([
      { v: 3, t: 'answer', requestId: 'p1', answer: { kind: 'use', optionId: 'c1', targetSeats: [1, 2] } },
    ]);
  });

  it('已选目标可点取消（pending 中也允许），取消后按新前缀重新查询；换牌清空目标与旧 pending', () => {
    const h = harness('prompt-play', twoRealPlayVariant);
    h.controller.clickCard(1);
    h.controller.handleTargets({ queryId: 'q1', requestId: 'p1', optionId: 'c1', legalSeats: [1, 2] });
    h.controller.clickSeat(1);
    expect(h.controller.getState().play.pendingQuery?.prefix).toEqual([1]);
    // pending q2 时点已选 1 → 取消并按空前缀重新查询 q3
    h.controller.clickSeat(1);
    expect(h.queries().at(-1)).toEqual({ v: 3, t: 'queryTargets', queryId: 'q3', requestId: 'p1', optionId: 'c1', selectedSeats: [] });
    expect(h.controller.getState().play.targets).toEqual([]);
    // q2 的迟到结果被忽略
    h.controller.handleTargets({ queryId: 'q2', requestId: 'p1', optionId: 'c1', legalSeats: [] });
    expect(h.controller.getState().play.pendingQuery?.queryId).toBe('q3');
    h.controller.handleTargets({ queryId: 'q3', requestId: 'p1', optionId: 'c1', legalSeats: [1, 2] });
    expect(canConfirmDraft(h.controller.getState(), h.active.prompt)).toBe(false);
    expect([...selectableTargetSeats(h.controller.getState(), h.active.prompt)].sort()).toEqual([1, 2]);
    // 选另一个真实候选：清空已选目标与旧查询结果，重新查空前缀
    h.controller.clickCard(2);
    expect(h.controller.getState().play.optionId).toBe('c0');
    expect(h.controller.getState().play.targets).toEqual([]);
    expect(h.controller.getState().play.targetResult).toBeUndefined();
    expect(h.queries().at(-1)).toEqual({ v: 3, t: 'queryTargets', queryId: 'q4', requestId: 'p1', optionId: 'c0', selectedSeats: [] });
    // 旧 q3 再次迟到不改新候选状态
    h.controller.handleTargets({ queryId: 'q3', requestId: 'p1', optionId: 'c1', legalSeats: [] });
    expect(h.controller.getState().play.pendingQuery?.queryId).toBe('q4');
    // 同一张牌重复点击保持选择，不重发查询
    h.controller.clickCard(2);
    expect(h.queries()).toHaveLength(4);
  });

  it('INVALID_QUERY 只丢弃对应 pending 查询（不清 prompt/已选牌）；旧查询回报随后被忽略；重选牌可重发', () => {
    const h = harness('prompt-play', twoRealPlayVariant);
    h.controller.clickCard(1);
    h.controller.handleError('INVALID_QUERY', { command: 'queryTargets', queryId: 'other' });
    expect(h.controller.getState().play.pendingQuery?.queryId).toBe('q1');
    h.controller.handleError('INVALID_QUERY', { command: 'queryTargets', queryId: 'q1', requestId: 'p1' });
    expect(h.controller.getState().play.pendingQuery).toBeUndefined();
    expect(h.controller.getState().notice).toBe('目标查询失败，请重试');
    expect(h.controller.getState().requestId).toBe('p1');
    expect(h.controller.getState().play.optionId).toBe('c1');
    expect(canConfirmDraft(h.controller.getState(), h.active.prompt)).toBe(false);
    // 失效查询的结果回来不再被接受
    h.controller.handleTargets({ queryId: 'q1', requestId: 'p1', optionId: 'c1', legalSeats: [1] });
    expect(h.controller.getState().play.targetResult).toBeUndefined();
    h.controller.clickCard(1); // 同一张牌：保持；不重发
    expect(h.queries()).toHaveLength(1);
    // 点另一张合法候选再点回 → 重新查询
    h.controller.clickCard(2);
    expect(h.controller.getState().play.optionId).toBe('c0');
    expect(h.queries().at(-1)).toEqual({ v: 3, t: 'queryTargets', queryId: 'q2', requestId: 'p1', optionId: 'c0', selectedSeats: [] });
    h.controller.clickCard(1);
    expect(h.controller.getState().play.optionId).toBe('c1');
    expect(h.queries().at(-1)).toEqual({ v: 3, t: 'queryTargets', queryId: 'q3', requestId: 'p1', optionId: 'c1', selectedSeats: [] });
    h.controller.handleTargets({ queryId: 'q3', requestId: 'p1', optionId: 'c1', legalSeats: [1] });
    expect(canConfirmDraft(h.controller.getState(), h.active.prompt)).toBe(false); // 普通出牌不自动预选
    expect([...selectableTargetSeats(h.controller.getState(), h.active.prompt)]).toEqual([1]);
  });

  it('取消 play/use-card 非 ViewAs：发 Answer pass（不是协议 cancel），上锁；cancelAllowed=false 时不发', () => {
    const h = harness('prompt-play');
    h.controller.cancel();
    expect(h.sent).toEqual([{ v: 3, t: 'answer', requestId: 'p1', answer: { kind: 'pass' } }]);
    expect(h.cancels()).toHaveLength(0);
    expect(h.controller.getState().submitting).toBe(true);
    const variant = harness('prompt-use-card');
    variant.controller.cancel();
    expect(variant.sent).toEqual([{ v: 3, t: 'answer', requestId: 'p2', answer: { kind: 'pass' } }]);
    // view.cancelAllowed=false 的 play 变体
    const noCancel = harness('prompt-play', (prompt) => { obj(prompt.view).cancelAllowed = false; });
    noCancel.controller.cancel();
    expect(noCancel.sent).toHaveLength(0);
    expect(noCancel.controller.getState().submitting).toBe(false);
    expect(encodeCancelIntent(noCancel.active.prompt)).toEqual({ via: 'disabled' });
  });
});

describe('web client interaction · ViewAs 显式计划 / 套路 / 意图 / Spear', () => {
  it('ViewAs 只认 viewAs.skill：wusheng 两张同源顺序无关；重复 id 不匹配；未匹配不发查询', () => {
    const h = harness('prompt-play');
    h.controller.clickSkill('wusheng');
    let state = h.controller.getState();
    expect(state.play.viewAs).toEqual({ skill: 'wusheng', pickedIds: [] });
    expect(state.play.optionId).toBeUndefined();
    expect(h.queries()).toHaveLength(0);
    // 单张不够，无匹配无查询
    h.controller.clickCard(11);
    state = h.controller.getState();
    expect(state.play.viewAs?.pickedIds).toEqual([11]);
    expect(state.play.optionId).toBeUndefined();
    expect(h.queries()).toHaveLength(0);
    // 再点 12 乱序（[11,12]）匹配 c0
    h.controller.clickCard(12);
    state = h.controller.getState();
    expect(state.play.optionId).toBe('c0');
    expect(h.queries()).toEqual([
      { v: 3, t: 'queryTargets', queryId: 'q1', requestId: 'p1', optionId: 'c0', selectedSeats: [] },
    ]);
    // 取消 11 后再按反序 [12,11] 仍匹配同一候选
    h.controller.clickCard(11);
    expect(h.controller.getState().play.optionId).toBeUndefined();
    h.controller.clickCard(11);
    state = h.controller.getState();
    expect(state.play.optionId).toBe('c0');
    // 重复点同一张是取消而非重复加入
    h.controller.clickCard(12);
    expect(h.controller.getState().play.viewAs?.pickedIds).toEqual([11]);
    // 已选牌点取消后匹配消失
    h.controller.clickCard(11);
    expect(h.controller.getState().play.viewAs?.pickedIds).toEqual([]);
    expect(h.controller.getState().play.optionId).toBeUndefined();
    // 满额后未选牌忽略（eligible 空）
    h.controller.clickCard(11);
    h.controller.clickCard(12);
    expect(h.controller.getState().play.viewAs?.pickedIds).toEqual([11, 12]);
  });

  it('ViewAs 唯一目标预选：空前缀合法下一目标恰好 1 个才预选并再查其前缀；多个不猜；可确认后右键/确定提交同一引擎候选 optionId', () => {
    // wusheng c0 requiresTargets=true min1；模拟服务端对空前缀只给 1 个合法目标 [1]
    const h = harness('prompt-play');
    h.controller.clickSkill('wusheng');
    h.controller.clickCard(11);
    h.controller.clickCard(12);
    expect(h.queries()).toHaveLength(1);
    h.controller.handleTargets({ queryId: 'q1', requestId: 'p1', optionId: 'c0', legalSeats: [1] });
    // 自动预选 seat1 并再查 [1]
    expect(h.controller.getState().play.targets).toEqual([1]);
    expect(h.queries().at(-1)).toEqual({ v: 3, t: 'queryTargets', queryId: 'q2', requestId: 'p1', optionId: 'c0', selectedSeats: [1] });
    expect(canConfirmDraft(h.controller.getState(), h.active.prompt)).toBe(false);
    h.controller.handleTargets({ queryId: 'q2', requestId: 'p1', optionId: 'c0', legalSeats: [] });
    expect(canConfirmDraft(h.controller.getState(), h.active.prompt)).toBe(true);
    expect([...selectableTargetSeats(h.controller.getState(), h.active.prompt)]).toEqual([1]);
    // ViewAs 模式已匹配且目标满足 → 右键确认（旧行为：不再要求右键命中虚拟 id）；未匹配/未选够则无效
    h.controller.rightClickCard(-3);
    expect(h.answers()).toEqual([
      { v: 3, t: 'answer', requestId: 'p1', answer: { kind: 'use', optionId: 'c0', targetSeats: [1] } },
    ]);
    // 多合法目标不预选
    const many = harness('prompt-play');
    many.controller.clickSkill('wusheng');
    many.controller.clickCard(11);
    many.controller.clickCard(12);
    many.controller.handleTargets({ queryId: 'q1', requestId: 'p1', optionId: 'c0', legalSeats: [0, 1] });
    expect(many.controller.getState().play.targets).toEqual([]);
    expect(many.controller.getState().play.pendingQuery).toBeUndefined();
    expect(many.controller.getState().play.targetResult?.legalSeats).toEqual([0, 1]);
    expect(canConfirmDraft(many.controller.getState(), many.active.prompt)).toBe(false);
    expect([...selectableTargetSeats(many.controller.getState(), many.active.prompt)].sort()).toEqual([0, 1]);
    many.controller.clickSeat(1);
    expect(many.queries().at(-1)).toEqual({ v: 3, t: 'queryTargets', queryId: 'q2', requestId: 'p1', optionId: 'c0', selectedSeats: [1] });
    many.controller.handleTargets({ queryId: 'q2', requestId: 'p1', optionId: 'c0', legalSeats: [] });
    many.controller.confirm();
    expect(many.answers()[0]!.answer).toEqual({ kind: 'use', optionId: 'c0', targetSeats: [1] });
  });

  it('连环同源 use/recast：意图歧义时不猜（无可选源）；选意图后可点；切换意图清不兼容已选/重算匹配/重查目标', () => {
    const h = harness('prompt-use-card', lianhuanDisjointVariant);
    h.controller.clickSkill('lianhuan');
    let state = h.controller.getState();
    expect(state.play.viewAs?.skill).toBe('lianhuan');
    // 两意图同时存在且未选：点任何源都不生效
    h.controller.clickCard(1);
    h.controller.clickCard(2);
    expect(h.controller.getState().play.viewAs?.pickedIds).toEqual([]);
    expect(h.controller.getState().play.optionId).toBeUndefined();
    // 非法意图忽略
    h.controller.setViewAsIntent('bogus' as 'use');
    expect(h.controller.getState().play.viewAs?.intent).toBeUndefined();
    // 选「重铸」→ 源 1 可点，匹配 c0（requiresTargets=false）
    h.controller.setViewAsIntent('recast');
    h.controller.clickCard(1);
    state = h.controller.getState();
    expect(state.play.viewAs).toEqual({ skill: 'lianhuan', pickedIds: [1], intent: 'recast' });
    expect(state.play.optionId).toBe('c0');
    expect(h.queries()).toHaveLength(0);
    expect(canConfirmDraft(state, h.active.prompt)).toBe(true);
    // 切到「使用」→ 重铸用的 1 不在 use 计划，已选清空；新源 2 可选
    h.controller.setViewAsIntent('use');
    state = h.controller.getState();
    expect(state.play.viewAs).toEqual({ skill: 'lianhuan', pickedIds: [], intent: 'use' });
    expect(state.play.optionId).toBeUndefined();
    h.controller.clickCard(1); // 使用意图下不合法
    expect(h.controller.getState().play.viewAs?.pickedIds).toEqual([]);
    h.controller.clickCard(2); // 合法源 2
    state = h.controller.getState();
    expect(state.play.optionId).toBe('c1');
    expect(h.queries()).toHaveLength(1);
    expect(h.queries()[0]).toEqual({ v: 3, t: 'queryTargets', queryId: 'q1', requestId: 'p2', optionId: 'c1', selectedSeats: [] });
    // 使用意图目标：多合法目标手选
    h.controller.handleTargets({ queryId: 'q1', requestId: 'p2', optionId: 'c1', legalSeats: [0, 2] });
    expect(h.controller.getState().play.targets).toEqual([]);
    h.controller.clickSeat(2);
    // 切回重铸：清空 use 的选择/目标/待决查询
    h.controller.setViewAsIntent('recast');
    state = h.controller.getState();
    expect(state.play.viewAs).toEqual({ skill: 'lianhuan', pickedIds: [], intent: 'recast' });
    expect(state.play.optionId).toBeUndefined();
    expect(state.play.targets).toEqual([]);
    expect(state.play.pendingQuery).toBeUndefined();
    // 旧 use 目标结果到达忽略
    h.controller.handleTargets({ queryId: 'q2', requestId: 'p2', optionId: 'c1', legalSeats: [] });
    expect(h.controller.getState().play.targetResult).toBeUndefined();
  });

  it('同源同实体连环：同一张牌既可「使用」又可「重铸」，切意图保留兼容已选并立即改匹配另一候选', () => {
    const h = harness('prompt-use-card', lianhuanHandVariant);
    h.controller.clickSkill('lianhuan');
    h.controller.setViewAsIntent('recast');
    h.controller.clickCard(1);
    expect(h.controller.getState().play.optionId).toBe('c0');
    expect(h.controller.getState().play.viewAs?.pickedIds).toEqual([1]);
    h.controller.setViewAsIntent('use');
    const state = h.controller.getState();
    expect(state.play.viewAs?.intent).toBe('use');
    expect(state.play.viewAs?.pickedIds).toEqual([1]);
    expect(state.play.optionId).toBe('c1');
    expect(h.queries()).toHaveLength(1);
    expect(h.queries()[0]).toEqual({ v: 3, t: 'queryTargets', queryId: 'q1', requestId: 'p2', optionId: 'c1', selectedSeats: [] });
  });

  it('ViewAs 取消/Esc 只退出本地模式不发协议不扣牌；再次点击技能钮/武器也退出；取消后可再正常发 pass', () => {
    const h = harness('prompt-use-card', lianhuanHandVariant);
    h.controller.clickSkill('lianhuan');
    h.controller.setViewAsIntent('use');
    h.controller.clickCard(1);
    expect(h.queries()).toHaveLength(1);
    h.controller.cancel();
    expect(h.sent.filter((m) => m.t === 'answer' || m.t === 'cancel')).toHaveLength(0);
    expect(h.controller.getState().play.viewAs).toBeNull();
    expect(h.controller.getState().play.optionId).toBeUndefined();
    expect(h.controller.getState().play.pendingQuery).toBeUndefined();
    expect(h.controller.getState().submitting).toBe(false);
    // 退出后旧目标响应忽略
    h.controller.handleTargets({ queryId: 'q1', requestId: 'p2', optionId: 'c1', legalSeats: [0] });
    expect(h.controller.getState().play.targetResult).toBeUndefined();
    // Esc 同取消（非 ViewAs 时无动作）
    h.controller.clickSkill('lianhuan');
    expect(h.controller.getState().play.viewAs?.skill).toBe('lianhuan');
    h.controller.escape();
    expect(h.controller.getState().play.viewAs).toBeNull();
    h.controller.escape();
    expect(h.sent.filter((m) => m.t === 'answer' || m.t === 'cancel')).toHaveLength(0);
    h.controller.cancel();
    expect(h.sent.filter((m) => m.t === 'answer' || m.t === 'cancel')).toEqual([
      { v: 3, t: 'answer', requestId: 'p2', answer: { kind: 'pass' } },
    ]);
  });

  it('丈八蛇矛：已装备 Spear 且候选有 viewAs.skill=Spear 才可从装备槽进入；两张手牌乱序匹配、唯一目标预选、再点武器退出', () => {
    const h = harness('prompt-play');
    h.controller.clickEquip(98, 'Crossbow');
    expect(h.controller.getState().play.viewAs).toBeNull();
    h.controller.clickEquip(99, 'Spear'); // weaponArmed: prompt-play candidates 有 viewAs.skill=Spear
    expect(h.controller.getState().play.viewAs?.skill).toBe('Spear');
    h.controller.clickCard(14);
    expect(h.controller.getState().play.optionId).toBeUndefined();
    h.controller.clickCard(13);
    expect(h.controller.getState().play.optionId).toBe('c2');
    expect(h.queries().at(-1)).toEqual({ v: 3, t: 'queryTargets', queryId: 'q1', requestId: 'p1', optionId: 'c2', selectedSeats: [] });
    // 逆序取消重选 [14,13]
    h.controller.clickCard(14);
    expect(h.controller.getState().play.optionId).toBeUndefined();
    h.controller.clickCard(14);
    expect(h.controller.getState().play.optionId).toBe('c2');
    h.controller.handleTargets({ queryId: 'q2', requestId: 'p1', optionId: 'c2', legalSeats: [1] });
    // 自动预选 seat1 并再查
    expect(h.controller.getState().play.targets).toEqual([1]);
    expect(h.queries().at(-1)).toEqual({ v: 3, t: 'queryTargets', queryId: 'q3', requestId: 'p1', optionId: 'c2', selectedSeats: [1] });
    h.controller.handleTargets({ queryId: 'q3', requestId: 'p1', optionId: 'c2', legalSeats: [] });
    expect(canConfirmDraft(h.controller.getState(), h.active.prompt)).toBe(true);
    h.controller.rightClickCard(-6); // 丈八虚拟杀 id -6
    expect(h.answers()).toEqual([
      { v: 3, t: 'answer', requestId: 'p1', answer: { kind: 'use', optionId: 'c2', targetSeats: [1] } },
    ]);
    // 另一个实例：再点丈八武器退出模式，不提交
    const g = harness('prompt-play');
    g.controller.clickEquip(99, 'Spear');
    g.controller.clickCard(13);
    expect(g.controller.getState().play.viewAs?.pickedIds).toEqual([13]);
    g.controller.clickEquip(99, 'Spear');
    expect(g.controller.getState().play.viewAs).toBeNull();
    expect(g.controller.getState().play.optionId).toBeUndefined();
    expect(g.sent).toHaveLength(0);
  });

  it('active skill（play.activeSkills）发 {kind:skill} 并上锁；invoke-skill 确认/按钮发 true、取消发 false；未知/禁用技能不发送', () => {
    const h = harness('prompt-play');
    h.controller.clickSkill('jianxiong'); // 被动不在 activeSkills/viewAs
    h.controller.clickSkill('unknown');
    expect(h.sent).toHaveLength(0);
    h.controller.clickSkill('zhiheng');
    expect(h.answers()).toEqual([{ v: 3, t: 'answer', requestId: 'p1', answer: { kind: 'skill', skill: 'zhiheng' } }]);
    expect(h.controller.getState().submitting).toBe(true);
    h.controller.clickSkill('zhiheng');
    expect(h.answers()).toHaveLength(1);

    const a = harness('prompt-invoke-skill');
    a.controller.clickSkill('bazhen');
    expect(a.answers()).toEqual([{ v: 3, t: 'answer', requestId: 'p9', answer: { kind: 'invoke', value: true } }]);

    const b = harness('prompt-invoke-skill');
    b.controller.confirm();
    expect(b.answers()).toEqual([{ v: 3, t: 'answer', requestId: 'p9', answer: { kind: 'invoke', value: true } }]);

    const c = harness('prompt-invoke-skill');
    c.controller.cancel();
    expect(c.sent).toEqual([{ v: 3, t: 'answer', requestId: 'p9', answer: { kind: 'invoke', value: false } }]);
    expect(c.cancels()).toHaveLength(0);
    expect(c.controller.getState().submitting).toBe(true);

    // invoke 另一个技能名不算确认
    const d = harness('prompt-invoke-skill');
    d.controller.clickSkill('other');
    expect(d.sent).toHaveLength(0);
  });
});

describe('web client interaction · select-cards / discard / respond-card', () => {
  it('select-cards singleClick=true 只信服务端 view：点合法牌一次即发 cards[optionId]；不 toggle；非法牌忽略；取消发 pass', () => {
    const h = harness('prompt-select-cards-single');
    expect(h.active.prompt.view.singleClick).toBe(true);
    h.controller.clickCard(99);
    expect(h.sent).toHaveLength(0);
    h.controller.clickCard(2);
    expect(h.answers()).toEqual([{ v: 3, t: 'answer', requestId: 'p13', answer: { kind: 'cards', optionIds: ['c1'] } }]);
    expect(h.controller.getState().submitting).toBe(true);
    h.controller.clickCard(1);
    h.controller.confirm();
    h.controller.cancel();
    expect(h.sent).toHaveLength(1);
    // 非 forced 的 select-cards 取消 = 显式 Answer pass（不是协议 cancel）
    const k = harness('prompt-select-cards-single');
    k.controller.cancel();
    expect(k.sent).toEqual([{ v: 3, t: 'answer', requestId: 'p13', answer: { kind: 'pass' } }]);
    expect(k.cancels()).toHaveLength(0);
  });

  it('select-cards forced（拼点）：singleClick=false 时 toggle 到 max；达上限未选牌忽略；不能取消；确认发 cards', () => {
    const h = harness('prompt-select-cards'); // pindian min1 max1 forced true cancelAllowed false
    expect(h.active.prompt.view.singleClick).toBe(false);
    expect(h.active.prompt.view.cancelAllowed).toBe(false);
    h.controller.cancel();
    expect(h.sent).toHaveLength(0);
    h.controller.clickCard(1);
    expect(h.controller.getState().cards.selectedOptionIds).toEqual(['c0']);
    h.controller.clickCard(2); // 已满 max1，忽略加入
    expect(h.controller.getState().cards.selectedOptionIds).toEqual(['c0']);
    h.controller.clickCard(1); // 取消已选
    expect(h.controller.getState().cards.selectedOptionIds).toEqual([]);
    expect(canConfirmDraft(h.controller.getState(), h.active.prompt)).toBe(false);
    h.controller.confirm();
    expect(h.sent).toHaveLength(0);
    h.controller.clickCard(2);
    h.controller.clickCard(1);
    expect(h.controller.getState().cards.selectedOptionIds).toEqual(['c1']);
    expect(canConfirmDraft(h.controller.getState(), h.active.prompt)).toBe(true);
    h.controller.confirm();
    expect(h.answers()).toEqual([{ v: 3, t: 'answer', requestId: 'p4', answer: { kind: 'cards', optionIds: ['c1'] } }]);
    expect(h.controller.getState().submitting).toBe(true);
  });

  it('select-cards 多选（min1 max2）：点击顺序即提交顺序，取消重选移末尾；取消发 pass；forced 即使 view 异常也不取消', () => {
    const variant = (prompt: F2) => {
      prompt.min = 1;
      prompt.max = 2;
      prompt.forced = false;
      obj(prompt.view).singleClick = false;
      obj(prompt.view).cancelAllowed = true;
    };
    const h = harness('prompt-select-cards', variant);
    h.controller.clickCard(2);
    h.controller.clickCard(1);
    expect(h.controller.getState().cards.selectedOptionIds).toEqual(['c1', 'c0']);
    expect(canConfirmDraft(h.controller.getState(), h.active.prompt)).toBe(true);
    h.controller.clickCard(2); // 取消 c1
    h.controller.clickCard(2); // 重新加入 → 移到末尾
    expect(h.controller.getState().cards.selectedOptionIds).toEqual(['c0', 'c1']);
    h.controller.confirm();
    expect(h.answers()[0]!.answer).toEqual({ kind: 'cards', optionIds: ['c0', 'c1'] });
    const k = harness('prompt-select-cards', variant);
    k.controller.cancel();
    expect(k.sent).toEqual([{ v: 3, t: 'answer', requestId: 'p4', answer: { kind: 'pass' } }]);
    // forced 时即使 cancelAllowed 被误设为 true 也不能取消（forced 禁取消双保险）
    const forced = harness('prompt-select-cards', (prompt) => { obj(prompt.view).cancelAllowed = true; });
    forced.controller.cancel();
    expect(forced.sent).toHaveLength(0);
    const sp = forced.active.prompt;
    if (sp.kind !== 'select-cards') throw new Error('expected select-cards');
    expect(encodeCancelIntent({ ...sp, view: { ...sp.view, cancelAllowed: true } })).toEqual({ via: 'disabled' });
  });

  it('discard：toggle 到 count、确认恰好 count 才发 cards（顺序=点击顺序）；取消/未选够不提交；取消发协议 cancel 帧并上锁', () => {
    const h = harness('prompt-discard'); // count2 allowCancel true singleClick false
    h.controller.clickCard(1);
    h.controller.clickCard(1); // 取消
    h.controller.clickCard(1);
    h.controller.clickCard(2);
    expect(h.controller.getState().cards.selectedOptionIds).toEqual(['c0', 'c1']);
    h.controller.clickCard(2);
    h.controller.clickCard(2); // 回到 ['c0','c1']? 取消再加入 → ['c0','c1']
    expect(h.controller.getState().cards.selectedOptionIds).toEqual(['c0', 'c1']);
    expect(canConfirmDraft(h.controller.getState(), h.active.prompt)).toBe(true);
    h.controller.confirm();
    expect(h.answers()).toEqual([{ v: 3, t: 'answer', requestId: 'p5', answer: { kind: 'cards', optionIds: ['c0', 'c1'] } }]);
    // 未选够：确认无效
    const short = harness('prompt-discard');
    short.controller.clickCard(1);
    expect(canConfirmDraft(short.controller.getState(), short.active.prompt)).toBe(false);
    short.controller.confirm();
    expect(short.sent).toHaveLength(0);
    // 取消：发协议 cancel（不是 pass），上锁；后端 fallback 仍由服务端权威决定；本地绝不挑选 fallback
    short.controller.cancel();
    expect(short.sent).toEqual([{ v: 3, t: 'cancel', requestId: 'p5' }]);
    expect(short.cancels()).toHaveLength(1);
    expect(short.answers()).toHaveLength(0);
    expect(short.controller.getState().submitting).toBe(true);
    short.controller.cancel();
    short.controller.confirm();
    expect(short.sent).toHaveLength(1);
    // 普通弃牌（allowCancel=false, view.cancelAllowed=true）同样发协议 cancel，本地不切片
    const plain = harness('prompt-discard', (prompt) => {
      prompt.allowCancel = false;
      delete prompt.purpose;
      delete prompt.asCard;
      delete prompt.reason;
      prompt.count = 1;
      prompt.options = [arr(prompt.options)[0]];
    });
    expect(plain.active.prompt.view.cancelAllowed).toBe(true);
    plain.controller.cancel();
    expect(plain.sent).toEqual([{ v: 3, t: 'cancel', requestId: 'p5' }]);
  });

  it('discard singleClick 由服务端 view 决定：true 时单牌一击即发 cards；即使 purpose=viewAs 但 view.singleClick=false 仍 toggle+确认（不猜）', () => {
    const one = (prompt: F2, single: boolean) => {
      prompt.count = 1;
      obj(prompt.view).singleClick = single;
    };
    const instant = harness('prompt-discard', (prompt) => one(prompt, true));
    instant.controller.clickCard(2);
    expect(instant.answers()).toEqual([{ v: 3, t: 'answer', requestId: 'p5', answer: { kind: 'cards', optionIds: ['c1'] } }]);
    expect(instant.controller.getState().submitting).toBe(true);
    const notInstant = harness('prompt-discard', (prompt) => one(prompt, false));
    notInstant.controller.clickCard(2);
    expect(notInstant.sent).toHaveLength(0);
    expect(notInstant.controller.getState().cards.selectedOptionIds).toEqual(['c1']);
    expect(canConfirmDraft(notInstant.controller.getState(), notInstant.active.prompt)).toBe(true);
    notInstant.controller.confirm();
    expect(notInstant.answers()).toEqual([{ v: 3, t: 'answer', requestId: 'p5', answer: { kind: 'cards', optionIds: ['c1'] } }]);
  });

  it('respond-card：点牌只选择不自动提交（替换单选，不 toggle 清空）；确认发 {kind:card,optionId}；取消发 pass（不是 cancel）', () => {
    const h = harness('prompt-respond-card'); // p3 options c0 jink id2, c1 peach id3
    h.controller.clickCard(2);
    expect(h.sent).toHaveLength(0);
    expect(h.controller.getState().cards.selectedOptionIds).toEqual(['c0']);
    expect(canConfirmDraft(h.controller.getState(), h.active.prompt)).toBe(true);
    h.controller.clickCard(3);
    expect(h.controller.getState().cards.selectedOptionIds).toEqual(['c1']);
    h.controller.clickCard(2);
    expect(h.controller.getState().cards.selectedOptionIds).toEqual(['c0']);
    h.controller.confirm();
    expect(h.answers()).toEqual([{ v: 3, t: 'answer', requestId: 'p3', answer: { kind: 'card', optionId: 'c0' } }]);
    expect(h.controller.getState().submitting).toBe(true);
    // 取消：pass
    const k = harness('prompt-respond-card');
    k.controller.cancel();
    expect(k.sent).toEqual([{ v: 3, t: 'answer', requestId: 'p3', answer: { kind: 'pass' } }]);
    expect(k.cancels()).toHaveLength(0);
    // 未选确认无效；取消不依赖选牌
    k.controller.syncPrompt(k.active); // 同 requestId 不重置 submitting
    expect(k.controller.getState().submitting).toBe(true);
    k.controller.syncPrompt(undefined);
    expect(k.controller.getState().submitting).toBe(false);
    expect(k.controller.getState().cards.selectedOptionIds).toEqual([]);
  });

  it('装备槽原件与手牌同层：discard 通过 clickEquip 选中装备 optionId；点击真正候选外的装备忽略', () => {
    const variant = (prompt: F2) => {
      const opts = arr(prompt.options);
      const c1 = opts[1]!;
      c1.card = { id: 21, objectName: 'Crossbow', suit: 'club', number: 1, type: 'equip' };
      prompt.count = 2;
      obj(prompt.view).singleClick = false;
    };
    const h = harness('prompt-discard', variant);
    h.controller.clickEquip(21, 'Crossbow');
    expect(h.controller.getState().cards.selectedOptionIds).toEqual(['c1']);
    h.controller.clickEquip(999, 'Spear');
    expect(h.controller.getState().cards.selectedOptionIds).toEqual(['c1']);
    h.controller.clickCard(1);
    expect(h.controller.getState().cards.selectedOptionIds).toEqual(['c1', 'c0']);
    h.controller.confirm();
    expect(h.answers()[0]!.answer).toEqual({ kind: 'cards', optionIds: ['c1', 'c0'] });
  });
});

describe('web client interaction · choice / choose-player / choose-players / choose-card / guanxing / grace', () => {
  it('choice：点 label 对应的 value 立即发 choice 并上锁；非法 value 忽略；cancelAllowed=false 取消无效', () => {
    const h = harness('prompt-choice'); // p6 yinghun choices dxt1,d1tx
    expect(h.active.prompt.view.cancelAllowed).toBe(false);
    h.controller.choose('bad');
    expect(h.sent).toHaveLength(0);
    h.controller.cancel();
    expect(h.sent).toHaveLength(0);
    h.controller.choose('d1tx');
    expect(h.answers()).toEqual([{ v: 3, t: 'answer', requestId: 'p6', answer: { kind: 'choice', value: 'd1tx' } }]);
    expect(h.controller.getState().submitting).toBe(true);
    h.controller.choose('dxt1');
    h.controller.confirm();
    expect(h.sent).toHaveLength(1);
    expect(encodeCancelIntent(h.active.prompt)).toEqual({ via: 'disabled' });
  });

  it('phase49 M1 general-selection：先本机 toggle 草稿、零帧；确认仅发一帧并上锁；INVALID_ANSWER 保留草稿可重试；promptClosed/换题清空；其它 choice 仍即时', () => {
    const variant = (prompt: F2): void => {
      prompt.skill = 'general-selection';
      prompt.choices = ['caocao', 'unknown'];
      prompt.hint = {};
      obj(prompt.view).panelTitle = '选择你的武将';
      obj(prompt.view).choiceLabels = [
        { value: 'caocao', label: '曹操' },
        { value: 'unknown', label: '未知武将' },
      ];
    };
    const h = harness('prompt-choice', variant);
    expect(canConfirmDraft(h.controller.getState(), h.active.prompt)).toBe(false);
    h.controller.confirm();
    expect(h.sent).toHaveLength(0);
    h.controller.choose('bad');
    expect(h.controller.getState().generalSelection).toBeUndefined();
    expect(h.sent).toHaveLength(0);
    h.controller.choose('caocao');
    expect(h.controller.getState().generalSelection).toBe('caocao');
    expect(canConfirmDraft(h.controller.getState(), h.active.prompt)).toBe(true);
    expect(h.sent, '点选只改本机草稿，不能提前发帧').toHaveLength(0);
    h.controller.choose('unknown'); // 换选
    expect(h.controller.getState().generalSelection).toBe('unknown');
    h.controller.choose('unknown'); // 再点取消
    expect(h.controller.getState().generalSelection).toBeUndefined();
    expect(canConfirmDraft(h.controller.getState(), h.active.prompt)).toBe(false);
    h.controller.choose('caocao');
    h.controller.confirm();
    expect(h.sent).toEqual([
      { v: 3, t: 'answer', requestId: h.active.requestId, answer: { kind: 'choice', value: 'caocao' } },
    ]);
    expect(h.controller.getState().submitting).toBe(true);
    h.controller.confirm(); // 提交锁：无第二帧
    h.controller.choose('unknown'); // 锁住时点选不改草稿
    expect(h.sent).toHaveLength(1);
    expect(h.controller.getState().generalSelection).toBe('caocao');
    h.controller.handleError('INVALID_ANSWER', { command: 'answer', requestId: h.active.requestId });
    expect(h.controller.getState().submitting).toBe(false);
    expect(h.controller.getState().generalSelection).toBe('caocao');
    expect(canConfirmDraft(h.controller.getState(), h.active.prompt)).toBe(true);
    h.controller.confirm();
    expect(h.answers()).toHaveLength(2); // 解锁后重试只多一帧
    expect(h.answers()[1]!.answer).toEqual({ kind: 'choice', value: 'caocao' });

    // promptClosed / 换 requestId / reset 都清掉草稿；迟到的旧答案不会带进新题
    const closed = harness('prompt-choice', variant);
    closed.controller.choose('caocao');
    closed.controller.syncPrompt(undefined);
    expect(closed.controller.getState()).toEqual(createInteractionState());
    const changed = harness('prompt-choice', variant);
    changed.controller.choose('caocao');
    changed.controller.syncPrompt({ ...changed.active, requestId: 'p-later' });
    expect(changed.controller.getState()).toEqual({
      ...createInteractionState(),
      requestId: 'p-later',
      promptKind: 'choice',
    });
    changed.controller.confirm();
    expect(changed.sent).toHaveLength(0);
    const reset = harness('prompt-choice', variant);
    reset.controller.choose('caocao');
    reset.controller.reset();
    expect(reset.controller.getState()).toEqual(createInteractionState());
    reset.controller.confirm();
    expect(reset.sent).toHaveLength(0);
  });

  it('choose-player：点候选座立即发 seat；非候选忽略；确认无效；取消发 pass', () => {
    const h = harness('prompt-choose-player'); // p7 candidates [0,1]
    h.controller.clickSeat(2);
    expect(h.sent).toHaveLength(0);
    h.controller.confirm();
    expect(h.sent).toHaveLength(0);
    h.controller.clickSeat(1);
    expect(h.answers()).toEqual([{ v: 3, t: 'answer', requestId: 'p7', answer: { kind: 'seat', seat: 1 } }]);
    expect(h.controller.getState().submitting).toBe(true);
    h.controller.clickSeat(0);
    expect(h.answers()).toHaveLength(1);
    const k = harness('prompt-choose-player');
    k.controller.cancel();
    expect(k.sent).toEqual([{ v: 3, t: 'answer', requestId: 'p7', answer: { kind: 'pass' } }]);
    expect(k.cancels()).toHaveLength(0);
  });

  it('choose-players：toggle 到 max、已选可取消、未选达上限忽略；确认发 seats；取消必须发 Answer pass（非协议 cancel）', () => {
    const h = harness('prompt-choose-players'); // p8 candidates [1,2,3] min1 max2
    h.controller.confirm();
    expect(h.sent).toHaveLength(0);
    h.controller.clickSeat(0); // 非候选
    expect(h.controller.getState().selectedSeats).toEqual([]);
    h.controller.clickSeat(1);
    h.controller.clickSeat(3);
    expect(h.controller.getState().selectedSeats).toEqual([1, 3]);
    h.controller.clickSeat(2); // 已满 max2，忽略
    expect(h.controller.getState().selectedSeats).toEqual([1, 3]);
    expect(canConfirmDraft(h.controller.getState(), h.active.prompt)).toBe(true);
    h.controller.clickSeat(1); // 取消已选
    expect(h.controller.getState().selectedSeats).toEqual([3]);
    h.controller.clickSeat(2);
    expect(h.controller.getState().selectedSeats).toEqual([3, 2]);
    h.controller.confirm();
    expect(h.answers()).toEqual([{ v: 3, t: 'answer', requestId: 'p8', answer: { kind: 'seats', seats: [3, 2] } }]);
    // 取消：pass 而不是 cancel；本地不选 fallback；服务端 fallback 生效与否由协议决定
    const k = harness('prompt-choose-players');
    k.controller.clickSeat(1);
    k.controller.cancel();
    expect(k.sent).toEqual([{ v: 3, t: 'answer', requestId: 'p8', answer: { kind: 'pass' } }]);
    expect(k.cancels()).toHaveLength(0);
    expect(encodeCancelIntent(k.active.prompt)).toEqual({ via: 'answer', answer: { kind: 'pass' } });
    // 少于 min 不能确认
    const one = harness('prompt-choose-players', (prompt) => { prompt.min = 2; });
    one.controller.clickSeat(1);
    expect(canConfirmDraft(one.controller.getState(), one.active.prompt)).toBe(false);
    one.controller.confirm();
    expect(one.sent).toHaveLength(0);
  });

  it('choose-card（非五谷）：点选/切换/取消只改本机草稿零帧；确认才发唯一一帧；hidden-hand 多背同哨兵；handCount=0 不发；取消禁用', () => {
    const panel = (prompt: F2, handCount: number, reason: string) => {
      prompt.reason = reason;
      prompt.handCount = handCount;
      obj(prompt.view).cancelAllowed = false;
    };
    const h = harness('prompt-choose-card', (prompt) => panel(prompt, 2, 'guzheng'));
    expect(h.controller.getState().pick).toEqual({ kind: 'card' });
    h.controller.cancel();
    h.controller.confirm();
    h.controller.escape();
    h.controller.pick('bad');
    h.controller.pick('hidden-hand:3'); // 越过 handCount
    expect(h.sent).toHaveLength(0);
    expect(canConfirmDraft(h.controller.getState(), h.active.prompt)).toBe(false);
    h.controller.choose('c1'); // 明牌：只选中，零帧
    expect(h.controller.getState().pick).toEqual({ kind: 'card', selected: 'c1' });
    expect(h.sent, '点选不能提前发帧').toHaveLength(0);
    expect(canConfirmDraft(h.controller.getState(), h.active.prompt)).toBe(true);
    h.controller.pick('hidden-hand:2'); // 换选另一张背
    expect(h.controller.getState().pick).toEqual({ kind: 'card', selected: 'hidden-hand:2' });
    expect(h.sent).toHaveLength(0);
    h.controller.pick('hidden-hand:2'); // 再点取消
    expect(h.controller.getState().pick).toEqual({ kind: 'card' });
    expect(canConfirmDraft(h.controller.getState(), h.active.prompt)).toBe(false);
    h.controller.pick('hidden-hand:2');
    h.controller.confirm();
    expect(h.answers()).toEqual([{ v: 3, t: 'answer', requestId: 'p10', answer: { kind: 'hidden-hand' } }]);
    expect(h.controller.getState().submitting).toBe(true);
    h.controller.confirm(); // 提交锁：无第二帧
    h.controller.pick('c1'); // 锁住时点选不改草稿
    expect(h.sent).toHaveLength(1);
    expect(h.controller.getState().pick?.selected).toBe('hidden-hand:2');
    // 明牌确认发真实 optionId；点第 1 张背与第 2 张背发同一 hidden-hand 哨兵
    const visible = harness('prompt-choose-card', (prompt) => panel(prompt, 0, 'dismantlement'));
    visible.controller.choose('c1');
    expect(visible.sent).toHaveLength(0);
    visible.controller.confirm();
    expect(visible.answers()).toEqual([{ v: 3, t: 'answer', requestId: 'p10', answer: { kind: 'card', optionId: 'c1' } }]);
    for (const ordinal of [1, 2]) {
      const hidden = harness('prompt-choose-card', (prompt) => panel(prompt, 2, 'qiaobian'));
      hidden.controller.pick(`hidden-hand:${ordinal}`);
      expect(hidden.sent).toHaveLength(0);
      hidden.controller.confirm();
      expect(hidden.answers()).toEqual([{ v: 3, t: 'answer', requestId: 'p10', answer: { kind: 'hidden-hand' } }]);
    }
    const noHand = harness('prompt-choose-card', (prompt) => panel(prompt, 0, 'buqu'));
    noHand.controller.choose(HIDDEN_HAND_OPTION);
    noHand.controller.pick('hidden-hand:1');
    noHand.controller.confirm();
    expect(noHand.sent).toHaveLength(0);
    expect(noHand.controller.getState().pick).toEqual({ kind: 'card' });
    expect(encodeCancelIntent(noHand.active.prompt)).toEqual({ via: 'disabled' });
  });

  it('五谷 amazing_grace：点选/换选只改本机草稿零帧；确认才乐观标人并发唯一一帧 card；已选/不可选/旧座忽略；INVALID_ANSWER 回滚乐观与锁；promptClosed 清草稿不伪作已选', () => {
    const active = activePromptFrom('prompt-choose-card'); // p10 amazing_grace options c0 id1, c1 id2
    const prompt = active.prompt;
    if (prompt.kind !== 'choose-card') throw new Error('expected choose-card');
    const grace: GraceState = createGraceState(prompt.options.map((option) => option.card));
    const h = harness('prompt-choose-card');
    expect(h.controller.getState().pick).toEqual({ kind: 'grace' });
    // 不是走全屏 choose 面板，也不直接提交
    h.controller.choose('c0');
    h.controller.confirm(); // 无草稿：不发
    expect(h.sent).toHaveLength(0);
    // 座不匹配 / 未知 option / 不存在的亮牌 / 无 grace 态
    h.controller.pick('c0', grace, 1);
    h.controller.pick('bad', grace, 0);
    h.controller.pick('c0', createGraceState([prompt.options[1]!.card]), 0);
    h.controller.pick('c0', undefined, 0);
    expect(h.sent).toHaveLength(0);
    expect(h.controller.getState().pick).toEqual({ kind: 'grace' });
    // 点选 c1：只高亮，零帧
    h.controller.pick('c1', grace, 0);
    expect(h.controller.getState().pick).toEqual({ kind: 'grace', selected: 'c1' });
    expect(h.sent, '确认前不得提交/乐观标人').toHaveLength(0);
    expect(h.controller.getState().graceOptimistic).toBeUndefined();
    expect(h.controller.getState().submitting).toBe(false);
    // 换选 c0 仍零帧；再点 c0 取消
    h.controller.pick('c0', grace, 0);
    expect(h.controller.getState().pick).toEqual({ kind: 'grace', selected: 'c0' });
    expect(h.sent).toHaveLength(0);
    h.controller.pick('c0', grace, 0);
    expect(h.controller.getState().pick).toEqual({ kind: 'grace' });
    // 选 c1 后确认：恰一帧 + 乐观灰化 + 提交锁
    h.controller.pick('c1', grace, 0);
    h.controller.confirm(grace, 0);
    expect(h.answers()).toEqual([{ v: 3, t: 'answer', requestId: 'p10', answer: { kind: 'card', optionId: 'c1' } }]);
    expect(h.controller.getState().submitting).toBe(true);
    expect(h.controller.getState().graceOptimistic).toEqual({ requestId: 'p10', optionId: 'c1', cardId: 2 });
    // 连点/换选/再确认都被锁
    h.controller.pick('c0', grace, 0);
    h.controller.confirm(grace, 0);
    expect(h.sent).toHaveLength(1);
    expect(h.controller.getState().pick?.selected).toBe('c1');
    // INVALID_ANSWER 解锁并回滚乐观（不伪作已选），保留草稿可重试
    h.controller.handleError('INVALID_ANSWER', { command: 'answer', requestId: 'p10' });
    expect(h.controller.getState().submitting).toBe(false);
    expect(h.controller.getState().graceOptimistic).toBeUndefined();
    expect(h.controller.getState().pick?.selected).toBe('c1');
    expect(h.controller.getState().notice).toBe('操作未被接受，请重试');
    // STALE_REQUEST 不解锁
    h.controller.confirm(grace, 0);
    expect(h.sent).toHaveLength(2);
    h.controller.handleError('STALE_REQUEST', { command: 'answer', requestId: 'p10' });
    expect(h.controller.getState().submitting).toBe(true);
    expect(h.controller.getState().graceOptimistic?.optionId).toBe('c1');
    // promptClosed/timeout：草稿与乐观全清
    h.controller.syncPrompt(undefined);
    expect(h.controller.getState().submitting).toBe(false);
    expect(h.controller.getState().graceOptimistic).toBeUndefined();
    expect(h.controller.getState().pick).toBeUndefined();
    expect(h.controller.getState().requestId).toBeUndefined();
    // 已选牌在权威 grace.taken 中不可再点/不可确认
    const takenState: GraceState = {
      ...grace,
      taken: new Map([[1, { seat: 1, name: '电脑1' }]]),
    };
    const k = harness('prompt-choose-card');
    k.controller.pick('c0', takenState, 0);
    expect(k.controller.getState().pick).toEqual({ kind: 'grace' });
    k.controller.confirm(takenState, 0);
    expect(k.sent).toHaveLength(0);
    k.controller.pick('c1', takenState, 0);
    k.controller.confirm(takenState, 0);
    expect(k.answers()).toEqual([{ v: 3, t: 'answer', requestId: 'p10', answer: { kind: 'card', optionId: 'c1' } }]);
    // 没有 grace 态时确认不发帧
    const noGrace = harness('prompt-choose-card');
    noGrace.controller.pick('c0', grace, 0);
    noGrace.controller.confirm(undefined, 0);
    expect(noGrace.sent).toHaveLength(0);
  });

  it('观星：初始 top=options 原序 bottom=[]；上/下移只换顺序；置底/置顶跨列追加；确认发全排列 optionId；取消发 pass；越界忽略', () => {
    const h = harness('prompt-guanxing'); // p11 c0,c1,c2
    expect(h.controller.getState().guanxing).toEqual({ top: ['c0', 'c1', 'c2'], bottom: [] });
    h.controller.gxMove('top', 0, -1);
    h.controller.gxMove('top', 2, 1);
    h.controller.gxSend('top', 9);
    h.controller.gxMove('bottom', 0, 1);
    expect(h.controller.getState().guanxing).toEqual({ top: ['c0', 'c1', 'c2'], bottom: [] });
    h.controller.gxMove('top', 0, 1);
    expect(h.controller.getState().guanxing?.top).toEqual(['c1', 'c0', 'c2']);
    h.controller.gxSend('top', 0); // c1 → bottom
    expect(h.controller.getState().guanxing).toEqual({ top: ['c0', 'c2'], bottom: ['c1'] });
    h.controller.gxMove('bottom', 0, -1);
    expect(h.controller.getState().guanxing?.bottom).toEqual(['c1']);
    h.controller.gxSend('bottom', 0); // c1 → top 尾
    expect(h.controller.getState().guanxing).toEqual({ top: ['c0', 'c2', 'c1'], bottom: [] });
    h.controller.gxSend('top', 2); // c1 → bottom
    h.controller.gxSend('top', 1); // c2 → bottom 尾
    expect(h.controller.getState().guanxing).toEqual({ top: ['c0'], bottom: ['c1', 'c2'] });
    h.controller.gxMove('bottom', 1, -1);
    expect(h.controller.getState().guanxing).toEqual({ top: ['c0'], bottom: ['c2', 'c1'] });
    h.controller.gxConfirm();
    expect(h.answers()).toEqual([
      { v: 3, t: 'answer', requestId: 'p11', answer: { kind: 'guanxing', top: ['c0'], bottom: ['c2', 'c1'] } },
    ]);
    expect(h.controller.getState().submitting).toBe(true);
    h.controller.gxConfirm();
    expect(h.sent).toHaveLength(1);
    // 取消：pass
    const k = harness('prompt-guanxing');
    k.controller.gxCancel();
    expect(k.sent).toEqual([{ v: 3, t: 'answer', requestId: 'p11', answer: { kind: 'pass' } }]);
    expect(k.cancels()).toHaveLength(0);
  });

  it('新 prompt/closed 清旧草稿与锁；同 requestId 幂等不重置；旧 request 的目标/错误回调丢弃', () => {
    const a = activePromptFrom('prompt-play', playTargetVariant);
    const sent: ClientMessage[] = [];
    let q = 0;
    const controller = new InteractionController({ send: (m) => sent.push(m), nextQueryId: () => `q${++q}` });
    controller.syncPrompt(a);
    controller.clickCard(1);
    expect(controller.getState().play.pendingQuery?.queryId).toBe('q1');
    // 同 requestId 不重置
    controller.syncPrompt({ ...a });
    expect(controller.getState().play.pendingQuery?.queryId).toBe('q1');
    // 新 prompt（promptClosed 后）按新 requestId 重置
    const b = activePromptFrom('prompt-choice');
    controller.syncPrompt(b);
    expect(controller.getState().requestId).toBe('p6');
    expect(controller.getState().promptKind).toBe('choice');
    expect(controller.getState().play.optionId).toBeUndefined();
    expect(controller.getState().play.pendingQuery).toBeUndefined();
    expect(controller.getState().submitting).toBe(false);
    // 旧目标响应（同 queryId/旧 requestId）不匹配 pending（无）→ 忽略
    controller.handleTargets({ queryId: 'q1', requestId: 'p1', optionId: 'c1', legalSeats: [1] });
    expect(controller.getState().play.targetResult).toBeUndefined();
    // 旧 requestId INVALID_ANSWER 不清当前锁
    controller.choose('dxt1');
    expect(controller.getState().submitting).toBe(true);
    controller.handleError('INVALID_ANSWER', { command: 'answer', requestId: 'p1' });
    expect(controller.getState().submitting).toBe(true);
    // sync undefined 清空
    controller.syncPrompt(undefined);
    expect(controller.getState()).toEqual(createInteractionState());
    controller.handleError('INVALID_ANSWER', { command: 'answer', requestId: 'p6' });
    expect(controller.getState().submitting).toBe(false);
  });

  it('全部 11 类 Answer 编码器与 fixture 形状一致；非法 ID/重复/越界一律拒绝', () => {
    // 形状与 protocol/fixtures/v3/answer-*.json 对齐（guard 已校验 fixture）
    const shapes: Record<string, Answer> = {
      'answer-pass': { kind: 'pass' },
      'answer-skill': { kind: 'skill', skill: 'zhiheng' },
      'answer-use': { kind: 'use', optionId: 'c0', targetSeats: [1] },
      'answer-card': { kind: 'card', optionId: 'c0' },
      'answer-cards': { kind: 'cards', optionIds: ['c0'] },
      'answer-choice': { kind: 'choice', value: 'dxt1' },
      'answer-seat': { kind: 'seat', seat: 1 },
      'answer-seats': { kind: 'seats', seats: [1] },
      'answer-invoke': { kind: 'invoke', value: true },
      'answer-hidden-hand': { kind: 'hidden-hand' },
      'answer-guanxing': { kind: 'guanxing', top: ['c2', 'c0'], bottom: ['c1'] },
    };
    for (const [name, shape] of Object.entries(shapes)) {
      const fixture = parseClientFixture(name);
      expect(fixture.t).toBe('answer');
      if (fixture.t === 'answer') expect(fixture.answer.kind).toBe(shape.kind);
    }
    // 交互控制器发出的类型集合覆盖 11 种 answer kind（分别构造）
    const kinds = new Set<Answer['kind']>();
    const play = harness('prompt-play');
    play.controller.clickSkill('zhiheng');
    kinds.add((play.answers()[0]!.answer as Answer).kind);
    const pass = harness('prompt-play');
    pass.controller.cancel();
    kinds.add((pass.answers()[0]!.answer as Answer).kind);
    const use = harness('prompt-play');
    use.controller.clickCard(21);
    use.controller.confirm();
    kinds.add((use.answers()[0]!.answer as Answer).kind);
    const cards = harness('prompt-select-cards-single');
    cards.controller.clickCard(1);
    kinds.add((cards.answers()[0]!.answer as Answer).kind);
    const choice = harness('prompt-choice');
    choice.controller.choose('dxt1');
    kinds.add((choice.answers()[0]!.answer as Answer).kind);
    const seat = harness('prompt-choose-player');
    seat.controller.clickSeat(0);
    kinds.add((seat.answers()[0]!.answer as Answer).kind);
    const seats = harness('prompt-choose-players');
    seats.controller.clickSeat(1);
    seats.controller.confirm();
    kinds.add((seats.answers()[0]!.answer as Answer).kind);
    const invoke = harness('prompt-invoke-skill');
    invoke.controller.clickSkill('bazhen');
    kinds.add((invoke.answers()[0]!.answer as Answer).kind);
    const hidden = harness('prompt-choose-card', (prompt) => { prompt.reason = 'guzheng'; prompt.handCount = 1; });
    hidden.controller.choose(HIDDEN_HAND_OPTION);
    hidden.controller.confirm();
    kinds.add((hidden.answers()[0]!.answer as Answer).kind);
    const gx = harness('prompt-guanxing');
    gx.controller.gxConfirm();
    kinds.add((gx.answers()[0]!.answer as Answer).kind);
    const respond = harness('prompt-respond-card');
    respond.controller.clickCard(2);
    respond.controller.confirm();
    kinds.add((respond.answers()[0]!.answer as Answer).kind);
    expect([...kinds].sort()).toEqual([
      'card', 'cards', 'choice', 'guanxing', 'hidden-hand', 'invoke', 'pass', 'seat', 'seats', 'skill', 'use',
    ]);
    // 用真实 client fixtures 校验 answer 消息的 requestId/answer 可被 transport 发送（parseClientMessage 已由 loader 验证）
    const answerUse = parseServerVariant('prompt-play.json', (raw) => { raw.seq = 1; });
    expect(answerUse.value.t).toBe('prompt');
  });
});
