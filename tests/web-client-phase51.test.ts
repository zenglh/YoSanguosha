import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { ClientMessage, PlayerView, ViewerState } from '../src/protocol';
import { skillDescription } from '../src/web/client/info';
import {
  InteractionController,
  canConfirmDraft,
  selectableTargetSeats,
  singleTargetAlternatives,
  type ActivePrompt,
} from '../src/web/client/interaction';
import { PLAY_CONVERTIBLE_SKILLS, buildSkillButtons, isPlayConvertibleSkill, skillButtonTooltip } from '../src/web/client/skills';
import { buildViewModel } from '../src/web/client/view-model';
import { SKILL_TIP_GAP, placeSkillPanel } from '../src/web/ui/tooltip';
import { activePromptFrom, f, l, sessionWithPrompt } from './web-client-support';

/**
 * phase51 · owner 试玩反馈四项的纯逻辑/静态合同测试（tmp ignored 的真实 Edge 证据另存 tmp/phase51-live-ux/）。
 * A 牌堆内收：见 tests/web-client-seat-layout.test.ts phase51 describe。
 * B 紧凑技能纸签：skillButtonTooltip + placeSkillPanel + 样式合同。
 * C 技能按钮三态：skillButtonTooltip tone/状态 + 无固定红点/禁用不改可用样式合同。
 * D 单目标直接换选：InteractionController + view-model targeted 标记。
 */

type F2 = { [key: string]: unknown };
const obj = (value: unknown): F2 => f(value);

interface TargetsHarness {
  readonly controller: InteractionController;
  readonly sent: ClientMessage[];
  readonly active: ActivePrompt;
  answers(): Extract<ClientMessage, { t: 'answer' }>[];
  queries(): Extract<ClientMessage, { t: 'queryTargets' }>[];
}
function harness(name: string, variant?: (prompt: F2, raw: F2) => void): TargetsHarness {
  const active = activePromptFrom(name, variant);
  const sent: ClientMessage[] = [];
  let seq = 0;
  const controller = new InteractionController({ send: (message) => sent.push(message), nextQueryId: () => `q${++seq}` });
  controller.syncPrompt(active);
  return {
    controller,
    sent,
    active,
    answers: () => sent.filter((m): m is Extract<ClientMessage, { t: 'answer' }> => m.t === 'answer'),
    queries: () => sent.filter((m): m is Extract<ClientMessage, { t: 'queryTargets' }> => m.t === 'queryTargets'),
  };
}

/** prompt-play 副本：c1 为真实手牌 slash#1，需 1 个目标（普通杀/单体锦囊同形）。 */
function singleTargetPlay(prompt: F2): void {
  const c1 = l(prompt.candidates)[1] as F2;
  c1.card = { id: 1, objectName: 'slash', suit: 'spade', number: 7, type: 'basic' };
  c1.requiresTargets = true;
  c1.minTargets = 1;
}
/** 两张真实手牌候选都可出且需目标：c0=jink#2, c1=slash#1。 */
function twoRealCandidates(prompt: F2): void {
  singleTargetPlay(prompt);
  const c0 = l(prompt.candidates)[0] as F2;
  delete c0.viewAs;
  c0.card = { id: 2, objectName: 'jink', suit: 'heart', number: 2, type: 'basic' };
  c0.requiresTargets = true;
  c0.minTargets = 1;
}

const frame = (h: TargetsHarness, queryId: string, optionId: string, legalSeats: number[]) => {
  h.controller.handleTargets({ queryId, requestId: h.active.requestId, optionId, legalSeats });
};

describe('phase51 D · 单目标牌已选 A 后直接点另一合法 B → 替换为 B（不累加、不先取消）', () => {
  it('选 A → 服务端确认不能再加目标 → 点 B 直接发 [B] 查询并替换 targets；零 answer 提交，确认只发一帧 targets=[B]', () => {
    const h = harness('prompt-play', singleTargetPlay);
    h.controller.clickCard(1);
    expect(h.queries()).toEqual([{ v: 3, t: 'queryTargets', queryId: 'q1', requestId: 'p1', optionId: 'c1', selectedSeats: [] }]);
    frame(h, 'q1', 'c1', [1, 2, 3]);
    // 选 A=1
    h.controller.clickSeat(1);
    expect(h.queries().at(-1)).toEqual({ v: 3, t: 'queryTargets', queryId: 'q2', requestId: 'p1', optionId: 'c1', selectedSeats: [1] });
    expect(canConfirmDraft(h.controller.getState(), h.active.prompt)).toBe(false);
    // 单目标牌：服务端对前缀 [1] 返回合法下一目标为空 = 最终只要这一个目标
    frame(h, 'q2', 'c1', []);
    let state = h.controller.getState();
    expect(state.play.targets).toEqual([1]);
    expect(canConfirmDraft(state, h.active.prompt)).toBe(true);
    // 权威候选集 [1,2,3]：A=1 已选可点取消，B=2/3 仍可点（用于直接换选）
    expect([...selectableTargetSeats(state, h.active.prompt)].sort()).toEqual([1, 2, 3]);
    expect(singleTargetAlternatives(state, h.active.prompt)).toEqual([2, 3]);
    // 直接点 B=2：不需要先点 A 取消；发送的是 [2] 而不是累加 [1,2]
    h.controller.clickSeat(2);
    expect(h.queries().at(-1)).toEqual({ v: 3, t: 'queryTargets', queryId: 'q3', requestId: 'p1', optionId: 'c1', selectedSeats: [2] });
    expect(h.queries()).toHaveLength(3);
    expect(h.answers()).toHaveLength(0); // 零提交帧，仅查询预览
    state = h.controller.getState();
    expect(state.play.targets).toEqual([2]);
    expect(state.play.pendingQuery?.prefix).toEqual([2]);
    expect(canConfirmDraft(state, h.active.prompt)).toBe(false);
    // 旧 A 的迟到结果（若重复到达）不会改回
    frame(h, 'q2', 'c1', []);
    expect(h.controller.getState().play.targets).toEqual([2]);
    frame(h, 'q3', 'c1', []);
    state = h.controller.getState();
    expect(state.play.targets).toEqual([2]);
    expect(canConfirmDraft(state, h.active.prompt)).toBe(true);
    expect([...selectableTargetSeats(state, h.active.prompt)].sort()).toEqual([1, 2, 3]);
    expect(singleTargetAlternatives(state, h.active.prompt)).toEqual([1, 3]);
    // 显式确认：唯一一帧 answer，targetSeats=[B]=[2]
    h.controller.confirm();
    expect(h.answers()).toEqual([{ v: 3, t: 'answer', requestId: 'p1', answer: { kind: 'use', optionId: 'c1', targetSeats: [2] } }]);
    expect(h.controller.getState().submitting).toBe(true);
  });

  it('view-model：替换后只有 B 是 targeted，A 立即取消高亮；“目标”标记随 targets 单值派生', () => {
    const { state, active } = sessionWithPrompt('prompt-play', (prompt) => singleTargetPlay(prompt as F2));
    const viewer = state.game.viewer as ViewerState | undefined;
    expect(viewer).toBeDefined();
    const p = viewer!.players;
    const players: PlayerView[] = [p[0]!, p[1]!, { ...p[1]!, seat: 2, name: '电脑2' }, { ...p[1]!, seat: 3, name: '电脑3' }];
    const five = { ...state, game: { ...state.game, viewer: { ...viewer!, players } } };
    const sent: ClientMessage[] = [];
    let seq = 0;
    const ctl = new InteractionController({ send: (m) => sent.push(m), nextQueryId: () => `q${++seq}` });
    ctl.syncPrompt(active);
    const marks = () => buildViewModel(five, ctl.getState(), 0).table.seats.map((seat) => [seat.player.seat, seat.selectable, seat.targeted]);
    ctl.clickCard(1);
    frame({ controller: ctl, sent, active, answers: () => [], queries: () => [] }, 'q1', 'c1', [1, 2, 3]);
    ctl.clickSeat(1);
    frame({ controller: ctl, sent, active, answers: () => [], queries: () => [] }, 'q2', 'c1', []);
    expect(marks()).toEqual([[0, false, false], [1, true, true], [2, true, false], [3, true, false]]);
    ctl.clickSeat(2);
    // pending [2]：仅已选 2 可点（取消）；结果回来后才重新显示可换选集合
    frame({ controller: ctl, sent, active, answers: () => [], queries: () => [] }, 'q3', 'c1', []);
    expect(marks()).toEqual([[0, false, false], [1, true, false], [2, true, true], [3, true, false]]);
    expect(sent.filter((m) => m.t === 'answer')).toHaveLength(0);
    const vm = buildViewModel(five, ctl.getState(), 0);
    expect(vm.table.seats.filter((seat) => seat.targeted).map((seat) => seat.player.seat)).toEqual([2]);
    expect(vm.table.confirmEnabled).toBe(true);
  });

  it('点已选 A 仍可取消（回到空选重新查询并可确认禁用）；右键已选牌在换选到 B 后提交的是 [B]', () => {
    const h = harness('prompt-play', singleTargetPlay);
    h.controller.clickCard(1);
    frame(h, 'q1', 'c1', [1, 2, 3]);
    h.controller.clickSeat(1);
    frame(h, 'q2', 'c1', []);
    // 点已选 A=1 → 取消，重查空前缀
    h.controller.clickSeat(1);
    expect(h.queries().at(-1)).toEqual({ v: 3, t: 'queryTargets', queryId: 'q3', requestId: 'p1', optionId: 'c1', selectedSeats: [] });
    expect(h.controller.getState().play.targets).toEqual([]);
    expect(h.controller.getState().play.rootLegalSeats).toBeUndefined();
    frame(h, 'q3', 'c1', [1, 2, 3]);
    expect(canConfirmDraft(h.controller.getState(), h.active.prompt)).toBe(false);
    expect(singleTargetAlternatives(h.controller.getState(), h.active.prompt)).toBeUndefined();
    expect([...selectableTargetSeats(h.controller.getState(), h.active.prompt)].sort()).toEqual([1, 2, 3]);
    // 选 A=3 → [3] 饱和；右键当前真实牌 id=1 → 提交 [3]
    h.controller.clickSeat(3);
    frame(h, 'q4', 'c1', []);
    h.controller.rightClickCard(1);
    expect(h.answers()).toEqual([{ v: 3, t: 'answer', requestId: 'p1', answer: { kind: 'use', optionId: 'c1', targetSeats: [3] } }]);
    // 另一局：换选到 B 后右键提交 [B]
    const h2 = harness('prompt-play', singleTargetPlay);
    h2.controller.clickCard(1);
    frame(h2, 'q1', 'c1', [1, 2, 3]);
    h2.controller.clickSeat(1);
    frame(h2, 'q2', 'c1', []);
    h2.controller.clickSeat(3);
    frame(h2, 'q3', 'c1', []);
    h2.controller.rightClickCard(1);
    expect(h2.answers()).toEqual([{ v: 3, t: 'answer', requestId: 'p1', answer: { kind: 'use', optionId: 'c1', targetSeats: [3] } }]);
  });

  it('非法/被保护（如帷幕/距离不足）目标不在服务端合法集：不能选也不能换；A 仍可取消', () => {
    const h = harness('prompt-play', singleTargetPlay);
    h.controller.clickCard(1);
    frame(h, 'q1', 'c1', [2, 3]); // 1 不合法（被保护/帷幕等由服务端权威排除）
    h.controller.clickSeat(1);
    expect(h.queries()).toHaveLength(1);
    expect(h.controller.getState().play.targets).toEqual([]);
    h.controller.clickSeat(2);
    frame(h, 'q2', 'c1', []);
    let state = h.controller.getState();
    expect(state.play.targets).toEqual([2]);
    expect(singleTargetAlternatives(state, h.active.prompt)).toEqual([3]);
    expect([...selectableTargetSeats(state, h.active.prompt)].sort()).toEqual([2, 3]);
    // 非法座位 1 不在 rootLegalSeats，也不在当前合法集：直接点它无效
    h.controller.clickSeat(1);
    expect(h.queries()).toHaveLength(2);
    expect(h.controller.getState().play.targets).toEqual([2]);
    h.controller.clickSeat(0);
    expect(h.queries()).toHaveLength(2);
    // 合法的另一个 B=3 仍可换
    h.controller.clickSeat(3);
    expect(h.queries().at(-1)?.selectedSeats).toEqual([3]);
    state = h.controller.getState();
    expect(state.play.targets).toEqual([3]);
  });

  it('多目标牌不误改：选 A 后服务端仍返回可加 B → 点击 B 仍累加 [A,B]；第二目标后不再替换', () => {
    const h = harness('prompt-play', singleTargetPlay);
    h.controller.clickCard(1);
    frame(h, 'q1', 'c1', [1, 2, 3]);
    h.controller.clickSeat(1);
    frame(h, 'q2', 'c1', [2, 3]); // 还能继续加：不是单目标牌
    let state = h.controller.getState();
    expect(singleTargetAlternatives(state, h.active.prompt)).toBeUndefined();
    expect([...selectableTargetSeats(state, h.active.prompt)].sort()).toEqual([1, 2, 3]);
    h.controller.clickSeat(2);
    expect(h.queries().at(-1)).toEqual({ v: 3, t: 'queryTargets', queryId: 'q3', requestId: 'p1', optionId: 'c1', selectedSeats: [1, 2] });
    expect(h.controller.getState().play.targets).toEqual([1, 2]);
    frame(h, 'q3', 'c1', [3]); // 还能加第三目标
    expect(singleTargetAlternatives(h.controller.getState(), h.active.prompt)).toBeUndefined();
    h.controller.clickSeat(3);
    frame(h, 'q4', 'c1', []);
    state = h.controller.getState();
    expect(state.play.targets).toEqual([1, 2, 3]);
    expect(singleTargetAlternatives(state, h.active.prompt)).toBeUndefined();
    // 多目标已达上限后点未选座位（若 root 里还有）不会触发替换；此时合法下一目标本为空
    h.controller.confirm();
    expect(h.answers()).toEqual([{ v: 3, t: 'answer', requestId: 'p1', answer: { kind: 'use', optionId: 'c1', targetSeats: [1, 2, 3] } }]);
  });

  it('ViewAs 单目标：匹配后（多合法目标）选 A → 点 B 直接替换 [B] 并提交同一虚拟候选 optionId；唯一合法目标自动预选仍只认 root 集', () => {
    // 多合法目标：不自动预选，手动选 A 后再换 B
    const h = harness('prompt-play');
    h.controller.clickSkill('wusheng');
    h.controller.clickCard(11);
    h.controller.clickCard(12);
    expect(h.queries()).toEqual([{ v: 3, t: 'queryTargets', queryId: 'q1', requestId: 'p1', optionId: 'c0', selectedSeats: [] }]);
    frame(h, 'q1', 'c0', [0, 1, 2]);
    let state = h.controller.getState();
    expect(state.play.targets).toEqual([]);
    expect(state.play.viewAs?.skill).toBe('wusheng');
    h.controller.clickSeat(1);
    expect(h.queries().at(-1)).toEqual({ v: 3, t: 'queryTargets', queryId: 'q2', requestId: 'p1', optionId: 'c0', selectedSeats: [1] });
    frame(h, 'q2', 'c0', []);
    state = h.controller.getState();
    expect(singleTargetAlternatives(state, h.active.prompt)).toEqual([0, 2]);
    h.controller.clickSeat(2);
    expect(h.queries().at(-1)).toEqual({ v: 3, t: 'queryTargets', queryId: 'q3', requestId: 'p1', optionId: 'c0', selectedSeats: [2] });
    expect(h.controller.getState().play.targets).toEqual([2]);
    expect(h.answers()).toHaveLength(0);
    frame(h, 'q3', 'c0', []);
    expect(canConfirmDraft(h.controller.getState(), h.active.prompt)).toBe(true);
    h.controller.confirm();
    expect(h.answers()).toEqual([{ v: 3, t: 'answer', requestId: 'p1', answer: { kind: 'use', optionId: 'c0', targetSeats: [2] } }]);
    // 唯一合法目标 [1]：仍自动预选并再查 [1]；root 只含 [1]，无其它合法可换目标，点非法座位无效
    const auto = harness('prompt-play');
    auto.controller.clickSkill('wusheng');
    auto.controller.clickCard(11);
    auto.controller.clickCard(12);
    frame(auto, 'q1', 'c0', [1]);
    expect(auto.queries().at(-1)).toEqual({ v: 3, t: 'queryTargets', queryId: 'q2', requestId: 'p1', optionId: 'c0', selectedSeats: [1] });
    expect(auto.controller.getState().play.targets).toEqual([1]);
    frame(auto, 'q2', 'c0', []);
    state = auto.controller.getState();
    expect(state.play.rootLegalSeats).toEqual([1]);
    expect(singleTargetAlternatives(state, auto.active.prompt)).toBeUndefined();
    expect([...selectableTargetSeats(state, auto.active.prompt)]).toEqual([1]);
    auto.controller.clickSeat(2);
    expect(auto.queries()).toHaveLength(2);
    expect(auto.controller.getState().play.targets).toEqual([1]);
    expect(canConfirmDraft(state, auto.active.prompt)).toBe(true);
  });

  it('换牌/新 prompt/promptClosed/reset 清空 root 与换选状态；旧候选的 root 不会泄漏到新候选', () => {
    const h = harness('prompt-play', twoRealCandidates);
    h.controller.clickCard(1); // c1
    frame(h, 'q1', 'c1', [1, 2]);
    h.controller.clickSeat(1);
    frame(h, 'q2', 'c1', []);
    expect(singleTargetAlternatives(h.controller.getState(), h.active.prompt)).toEqual([2]);
    // 换到另一张真实牌 c0=jink#2
    h.controller.clickCard(2);
    let state = h.controller.getState();
    expect(state.play.optionId).toBe('c0');
    expect(state.play.targets).toEqual([]);
    expect(state.play.rootLegalSeats).toBeUndefined();
    expect(singleTargetAlternatives(state, h.active.prompt)).toBeUndefined();
    expect(h.queries().at(-1)).toEqual({ v: 3, t: 'queryTargets', queryId: 'q3', requestId: 'p1', optionId: 'c0', selectedSeats: [] });
    // 旧 c1 的迟到结果被丢弃
    frame(h, 'q2', 'c1', []);
    expect(h.controller.getState().play.targetResult).toBeUndefined();
    frame(h, 'q3', 'c0', [0, 3]);
    h.controller.clickSeat(3);
    frame(h, 'q4', 'c0', []);
    state = h.controller.getState();
    expect(state.play.targets).toEqual([3]);
    expect(singleTargetAlternatives(state, h.active.prompt)).toEqual([0]);
    // 关闭/超时：syncPrompt(undefined) 清空草稿
    h.controller.syncPrompt(undefined, { requestId: 'p1', reason: 'timeout' });
    state = h.controller.getState();
    expect(state.play).toEqual({ targets: [], viewAs: null });
    expect(singleTargetAlternatives(state, h.active.prompt)).toBeUndefined();
    expect(selectableTargetSeats(state, h.active.prompt).size).toBe(0);
    // reset 同样清空
    h.controller.reset();
    expect(h.controller.getState().play).toEqual({ targets: [], viewAs: null });
    // 新 prompt（新 requestId）从零开始
    const active2 = activePromptFrom('prompt-play', singleTargetPlay);
    const fresh: ActivePrompt = { ...active2, requestId: 'p9' };
    h.controller.syncPrompt(fresh);
    expect(h.controller.getState().play.rootLegalSeats).toBeUndefined();
    expect(singleTargetAlternatives(h.controller.getState(), fresh.prompt)).toBeUndefined();
  });

  it('其它询问隔离：choose-players 多选仍累加到 max / 点已选取消，不走单目标替换；非目标牌即时提交逻辑不变', () => {
    // choose-players：fixture 为多选座位（沿用既有交互规则）
    const active = activePromptFrom('prompt-choose-players');
    const sent: ClientMessage[] = [];
    const ctl = new InteractionController({ send: (m) => sent.push(m), nextQueryId: () => 'q' });
    ctl.syncPrompt(active);
    const prompt = active.prompt;
    if (prompt.kind !== 'choose-players') throw new Error('fixture kind');
    const candidates = prompt.candidateSeats.slice(0, Math.min(prompt.max, prompt.candidateSeats.length));
    expect(candidates.length).toBeGreaterThanOrEqual(2);
    ctl.clickSeat(candidates[0]!);
    expect(ctl.getState().selectedSeats).toEqual([candidates[0]]);
    expect(singleTargetAlternatives(ctl.getState(), prompt)).toBeUndefined();
    ctl.clickSeat(candidates[1]!);
    // 多选 prompt：第二座是累加而非替换第一座
    expect(ctl.getState().selectedSeats).toEqual([candidates[0], candidates[1]]);
    expect(sent).toHaveLength(0);
    // 点已选取消原行为
    ctl.clickSeat(candidates[0]!);
    expect(ctl.getState().selectedSeats).toEqual([candidates[1]]);
    expect(singleTargetAlternatives(ctl.getState(), prompt)).toBeUndefined();
    // 非目标牌（prompt-play c1 Crossbow requiresTargets=false）仍即时可确认，不产生任何目标查询
    const plain = harness('prompt-play');
    plain.controller.clickCard(21);
    expect(plain.queries()).toHaveLength(0);
    expect(canConfirmDraft(plain.controller.getState(), plain.active.prompt)).toBe(true);
    plain.controller.confirm();
    expect(plain.answers()).toEqual([{ v: 3, t: 'answer', requestId: 'p1', answer: { kind: 'use', optionId: 'c1', targetSeats: [] } }]);
  });
});

describe('phase51 B/C · 技能紧凑纸签模型与技能按钮三态（纯函数）', () => {
  const play = activePromptFrom('prompt-play');
  const playPrompt = play.prompt;
  const candidates = playPrompt.kind === 'play' ? [...playPrompt.candidates] : [];
  // 自然对局里 prompt-play 的 activeSkills 只含本人当前可发动的主动技；fixture 的通用样例带 zhiheng，这里清空以复现吕布/卧龙自身技能集。
  const ownPrompt = activePromptFrom('prompt-play', (prompt) => { obj(prompt).activeSkills = []; }).prompt;

  it('禁用被动（吕布·无双）：保留完整技能原文 55 字，不再输出冗长泛泛不可用原因；状态为 blocked/当前不可用', () => {
    const buttons = buildSkillButtons({ generalId: 'lvbu', isLord: false, equips: [] }, ownPrompt, candidates);
    expect(buttons.map((b) => [b.skill, b.action, b.enabled])).toEqual([['wushuang', 'disabled', false]]);
    const full = skillDescription('wushuang');
    expect(full).toBe('锁定技，你使用【杀】时，目标角色需连续使用两张【闪】才能抵消；与你进行【决斗】的角色每次需连续打出两张【杀】。');
    const b = buttons[0]!;
    expect(b.label).toBe('无双');
    expect(b.description).toBe(full);
    expect(b.shortReason).toBe('当前时机不可主动发动');
    // 完整 reason 仍保留给 aria-label/读屏，不因纸签紧凑而丢失
    expect(b.reason).toContain('当前不可发动');
    const tip = skillButtonTooltip(b);
    expect(tip.variant).toBe('skill');
    expect(tip.tone).toBe('blocked');
    expect(tip.kind).toBe('武将技能');
    expect(tip.title).toBe('无双');
    expect(tip.subtitle).toBe('当前不可用');
    expect(tip.sections).toEqual([{ text: full }]);
    expect(tip.hint).toBe('当前时机不可主动发动');
  });

  it('可用 active / viewAs / viewAs 按下 / invoke / longdan 无牌各有短提示与色调；技能说明原文不截断', () => {
    // 关羽：武圣 viewAs 可用 + 制衡 active 可用
    const guan = buildSkillButtons({ generalId: 'guanyu', isLord: false, equips: [] }, playPrompt, candidates);
    const wusheng = guan.find((b) => b.skill === 'wusheng')!;
    const zhiheng = guan.find((b) => b.skill === 'zhiheng')!;
    expect(wusheng).toMatchObject({ action: 'viewAs', enabled: true, pressed: false, shortReason: '点击或按 Q 在当前手牌中选牌' });
    expect(skillButtonTooltip(wusheng)).toMatchObject({ tone: 'ready', subtitle: '可转化', hint: '点击或按 Q 在当前手牌中选牌' });
    expect(skillButtonTooltip(wusheng).sections).toEqual([{ text: skillDescription('wusheng') }]);
    expect(zhiheng).toMatchObject({ action: 'active', enabled: true, shortReason: '点击或按 Q 发动' });
    expect(skillButtonTooltip(zhiheng)).toMatchObject({ tone: 'ready', subtitle: '可发动', hint: '点击或按 Q 发动' });
    // 按下态（如火计/武圣选牌中）
    const pressed = buildSkillButtons({ generalId: 'guanyu', isLord: false, equips: [] }, playPrompt, candidates, 'wusheng');
    const wPressed = pressed.find((b) => b.skill === 'wusheng')!;
    expect(wPressed).toMatchObject({ pressed: true, shortReason: '选牌中 · 再次点击、按 Q 或 Esc 退出' });
    expect(skillButtonTooltip(wPressed)).toMatchObject({ tone: 'active', subtitle: '选牌中', hint: '选牌中 · 再次点击、按 Q 或 Esc 退出' });
    // invoke
    const invoke = activePromptFrom('prompt-invoke-skill', (prompt) => { obj(prompt).skill = 'guanxing'; });
    const zhuge = buildSkillButtons({ generalId: 'zhugeliang', isLord: false, equips: [] }, invoke.prompt, []);
    const gx = zhuge.find((b) => b.skill === 'guanxing')!;
    expect(gx).toMatchObject({ action: 'invoke', enabled: true, shortReason: '点击或按 Q 确认发动' });
    expect(skillButtonTooltip(gx)).toMatchObject({ tone: 'ready', subtitle: '可发动' });
    expect(zhuge.find((b) => b.skill === 'kongcheng')).toMatchObject({ action: 'disabled', shortReason: '当前时机不可主动发动' });
    // longdan 无转化牌：短提示简短但仍保留完整 reason 的“当前没有可转化的牌”
    const zhao = buildSkillButtons({ generalId: 'zhaoyun', isLord: false, equips: [] }, playPrompt, candidates);
    expect(zhao[0]).toMatchObject({ action: 'disabled', shortReason: '当前没有可转化的牌' });
    expect(zhao[0]!.reason).toContain('当前没有可转化的牌');
    // 卧龙三技能：八阵/看破禁用、火计视手牌可为 viewAs；短提示均存在
    const wolong = buildSkillButtons({ generalId: 'wolong', isLord: false, equips: [] }, ownPrompt, candidates);
    expect(wolong.map((b) => b.skill)).toEqual(['bazhen', 'kanpo', 'huoji']);
    for (const b of wolong) expect(b.shortReason.length).toBeGreaterThan(0);
    expect(skillButtonTooltip(wolong[0]!).tone).toBe('blocked');
  });

  it('F51-01：无候选的出牌转化技（庞统连环/甘宁奇袭/赵云龙胆等）短提示为「当前没有可转化的牌」，被动/触发与仅响应转化仍为时机中性，原文不截断', () => {
    // 静态分类与规则引擎既有 viewAs 实现一致：只列 play 阶段可产出 viewAs 候选的转化技；仅响应时才可转化的看破/倾国/急救不入列。
    expect([...PLAY_CONVERTIBLE_SKILLS].sort()).toEqual(['duanliang', 'guose', 'huoji', 'lianhuan', 'longdan', 'luanji', 'qixi', 'shuangxiong', 'wusheng']);
    for (const key of ['qingguo', 'kanpo', 'jijiu', 'lijian', 'jijiang', 'biyue', 'haoshi', 'niepan', 'bazhen', 'kongcheng', 'wushuang']) {
      expect(isPlayConvertibleSkill(key), key).toBe(false);
    }
    // 真实出牌阶段语义：activeSkills 为空、没有任何 viewAs/active 候选。
    const missing = [
      ['pangtong', 'lianhuan'],
      ['ganning', 'qixi'],
      ['zhaoyun', 'longdan'],
      ['guanyu', 'wusheng'],
      ['daqiao', 'guose'],
      ['xuhuang', 'duanliang'],
      ['yuanshao', 'luanji'],
      ['yanliangwenchou', 'shuangxiong'],
      ['wolong', 'huoji'],
    ] as const;
    for (const [generalId, skill] of missing) {
      const buttons = buildSkillButtons({ generalId, isLord: false, equips: [] }, ownPrompt, []);
      const b = buttons.find((each) => each.skill === skill);
      expect(b, `${generalId}.${skill} exists`).toBeDefined();
      expect(b, `${generalId}.${skill} disabled`).toMatchObject({ skill, action: 'disabled', enabled: false });
      expect(b!.shortReason, `${generalId}.${skill} shortReason`).toBe('当前没有可转化的牌');
      // 完整技能说明原文保持不截断
      expect(b!.description, `${generalId}.${skill} description`).toBe(skillDescription(skill));
      expect(b!.description.length).toBeGreaterThan(0);
      // 完整 aria reason 同步准确：出牌询问里无候选时是“没有可转化候选”，不再称被动/触发时机未到
      if (skill === 'longdan') expect(b!.reason).toContain('当前没有可转化的牌');
      else expect(b!.reason).toBe(`当前没有【${b!.label}】的可转化候选`);
      // 纸签模型：blocked/当前不可用 + 短提示 + 原文
      const tip = skillButtonTooltip(b!);
      expect(tip).toMatchObject({ variant: 'skill', tone: 'blocked', subtitle: '当前不可用', title: b!.label, hint: '当前没有可转化的牌' });
      expect(tip.sections).toEqual([{ text: skillDescription(skill) }]);
    }
    // 点名三例的原文与既有可用态文案保留：庞统（连环+涅槃）、甘宁（奇袭）、赵云（龙胆）
    const pang = buildSkillButtons({ generalId: 'pangtong', isLord: false, equips: [] }, ownPrompt, []);
    expect(pang.map((b) => b.skill)).toEqual(['lianhuan', 'niepan']);
    expect(pang[0]).toMatchObject({ label: '连环', shortReason: '当前没有可转化的牌', description: skillDescription('lianhuan') });
    expect(pang[1]).toMatchObject({ skill: 'niepan', action: 'disabled', shortReason: '当前时机不可主动发动' });
    expect(pang[1]!.reason).toContain('当前不可发动【涅槃】');
    expect(pang[1]!.description).toBe(skillDescription('niepan'));
    const gan = buildSkillButtons({ generalId: 'ganning', isLord: false, equips: [] }, ownPrompt, []);
    expect(gan).toHaveLength(1);
    expect(gan[0]).toMatchObject({ skill: 'qixi', label: '奇袭', action: 'disabled', shortReason: '当前没有可转化的牌', description: skillDescription('qixi') });
    expect(skillButtonTooltip(gan[0]!).hint).toBe('当前没有可转化的牌');
    const zhao = buildSkillButtons({ generalId: 'zhaoyun', isLord: false, equips: [] }, ownPrompt, []);
    expect(zhao[0]).toMatchObject({ skill: 'longdan', label: '龙胆', action: 'disabled', shortReason: '当前没有可转化的牌', description: skillDescription('longdan') });
    expect(zhao[0]!.reason).toContain('当前没有可转化的牌');
    // 被动/触发与仅响应时机可转化的技能不误报：卧龙 八阵(锁定)/看破(仅响应无懈) → 时机中性；华佗 急救(仅响应桃) → 时机中性
    const wolong = buildSkillButtons({ generalId: 'wolong', isLord: false, equips: [] }, ownPrompt, []);
    expect(wolong.find((b) => b.skill === 'bazhen')).toMatchObject({ shortReason: '当前时机不可主动发动' });
    expect(wolong.find((b) => b.skill === 'kanpo')).toMatchObject({ shortReason: '当前时机不可主动发动' });
    expect(wolong.find((b) => b.skill === 'huoji')).toMatchObject({ shortReason: '当前没有可转化的牌' });
    expect(wolong.find((b) => b.skill === 'kanpo')!.reason).toContain('当前不可发动【看破】');
    const huatuo = buildSkillButtons({ generalId: 'huatuo', isLord: false, equips: [] }, ownPrompt, []);
    expect(huatuo.find((b) => b.skill === 'jijiu')).toMatchObject({ shortReason: '当前时机不可主动发动' });
    expect(huatuo.find((b) => b.skill === 'jijiu')!.reason).toContain('当前不可发动【急救】');
    // 非 play/use-card 询问（如 choose-player）不把“响应/时机”误判成没有可转化牌：庞统连环回到时机中性短语
    const choosePlayer = activePromptFrom('prompt-choose-player').prompt;
    const pangOther = buildSkillButtons({ generalId: 'pangtong', isLord: false, equips: [] }, choosePlayer, []);
    expect(pangOther.find((b) => b.skill === 'lianhuan')).toMatchObject({ action: 'disabled', shortReason: '当前时机不可主动发动' });
    expect(pangOther.find((b) => b.skill === 'lianhuan')!.reason).toContain('当前不可发动【连环】');
    // 既有可用态文案不变：有可转化候选时仍是 viewAs/可转化/点击选牌；有主动技时仍是 active/可发动
    const guan = buildSkillButtons({ generalId: 'guanyu', isLord: false, equips: [] }, playPrompt, candidates);
    expect(guan.find((b) => b.skill === 'wusheng')).toMatchObject({ action: 'viewAs', enabled: true, shortReason: '点击或按 Q 在当前手牌中选牌' });
    expect(guan.find((b) => b.skill === 'zhiheng')).toMatchObject({ action: 'active', enabled: true, shortReason: '点击或按 Q 发动' });
    // 有其它主动技在场也不能把被动触发技（鲁肃好施，已过摸牌时机）误写成没有可转化牌；真实对局里此时 activeSkills 含缔盟。
    const luPrompt = activePromptFrom('prompt-play', (prompt) => { obj(prompt).activeSkills = [{ skill: 'dimeng', label: '缔盟' }]; }).prompt;
    const lu = buildSkillButtons({ generalId: 'lusu', isLord: false, equips: [] }, luPrompt, candidates);
    expect(lu.find((b) => b.skill === 'haoshi')).toMatchObject({ action: 'disabled', shortReason: '当前时机不可主动发动' });
    expect(lu.find((b) => b.skill === 'haoshi')!.reason).toContain('当前不可发动【好施】');
    expect(lu.find((b) => b.skill === 'haoshi')!.reason).not.toContain('可转化候选');
    expect(lu.find((b) => b.skill === 'dimeng')).toMatchObject({ action: 'active', enabled: true, shortReason: '点击或按 Q 发动' });
  });

  it('view-model 临时不可用（已提交/中央选牌中）同步覆盖短提示，不误报为可发动', () => {
    const { state, active } = sessionWithPrompt('prompt-play');
    const sent: ClientMessage[] = [];
    let seq = 0;
    const ctl = new InteractionController({ send: (m) => sent.push(m), nextQueryId: () => `q${++seq}` });
    ctl.syncPrompt(active);
    ctl.clickCard(21); // Crossbow 无目标，可确认
    ctl.confirm();
    const vm = buildViewModel(state, ctl.getState(), 0);
    for (const b of vm.table.skillButtons.filter((x) => x.action === 'active' || x.action === 'viewAs')) {
      expect(b.enabled).toBe(false);
      expect(b.reason).toBe('操作已提交，等待服务端回复');
      expect(b.shortReason).toBe('已提交，等待服务端回复');
      expect(skillButtonTooltip(b)).toMatchObject({ tone: 'blocked', subtitle: '当前不可用', hint: '已提交，等待服务端回复' });
    }
  });

  it('placeSkillPanel：竖排技能列纸签右对齐 dock 并在正上方留 10px；横排窄屏左对齐 dock 并在上方；上下放不下时翻面/夹取', () => {
    // owner 1600×812：两技能 dock (180..246, 689..802)，纸签 256×132 → 左缘被舞台 8px 夹住，右缘 264；正上方 bottom = 689-10
    const ownerDock = { left: 180, top: 689, right: 246, bottom: 802 };
    const p1 = placeSkillPanel(ownerDock, { width: 256, height: 132 }, { width: 1296, height: 812 }, 'end');
    expect(p1).toEqual({ left: 8, top: 689 - SKILL_TIP_GAP - 132, placement: 'above' });
    expect(p1.top + 132).toBeLessThan(ownerDock.top); // 不压技能按钮组
    // dense 1024×640：纸签宽 190，右缘恰好贴 dock 右缘 198，左缘 8；不越舞台左边
    const dense = placeSkillPanel({ left: 142, top: 548, right: 198, bottom: 632 }, { width: 190, height: 150 }, { width: 798.7, height: 640 }, 'end');
    expect(dense).toEqual({ left: 8, top: 548 - SKILL_TIP_GAP - 150, placement: 'above' });
    // narrow 800×600：横排 dock 左缘 132；左对齐展开 288 宽 → 132..420 在舞台内，位于 dock 上方 10px
    const narrow = placeSkillPanel({ left: 132, top: 413, right: 243.3, bottom: 445 }, { width: 288, height: 128 }, { width: 580, height: 600 }, 'start');
    expect(narrow).toEqual({ left: 132, top: 413 - SKILL_TIP_GAP - 128, placement: 'above' });
    expect(narrow.left + 288).toBeLessThanOrEqual(580 - 8);
    // 上方放不下翻到正下方
    const below = placeSkillPanel({ left: 100, top: 12, right: 200, bottom: 44 }, { width: 260, height: 150 }, { width: 800, height: 600 }, 'start');
    expect(below).toEqual({ left: 100, top: 44 + SKILL_TIP_GAP, placement: 'below' });
    // 右侧溢出夹回舞台内；上下都放不下时保留 8px 边距
    const clampRight = placeSkillPanel({ left: 700, top: 300, right: 790, bottom: 350 }, { width: 256, height: 120 }, { width: 800, height: 600 }, 'start');
    expect(clampRight.left).toBe(800 - 256 - 8);
    expect(clampRight.placement).toBe('above');
    const tight = placeSkillPanel({ left: 20, top: 4, right: 120, bottom: 40 }, { width: 260, height: 580 }, { width: 800, height: 600 }, 'end');
    expect(tight.left).toBeGreaterThanOrEqual(8);
    expect(tight.top).toBeGreaterThanOrEqual(8);
    expect(tight.top).toBeLessThanOrEqual(600 - 580 - 8);
  });
});

describe('phase51 B/C · 样式合同（读真实 src/web/style.css）', () => {
  const css = readFileSync(fileURLToPath(new URL('../src/web/style.css', import.meta.url)), 'utf-8');

  it('技能按钮彻底没有常驻红点伪元素；可用态不再常驻深色实底，悬停/按下实底只作用于可用且未按下的按钮', () => {
    expect(css).not.toMatch(/\.skillbtn\.r4skill::(?:before|after)/);
    // 旧 :hover:enabled 会对 aria-disabled 按钮误亮（非原生 disabled）；已移除
    expect(css).not.toMatch(/\.skillbtn\.r4skill:hover:enabled/);
    expect(css).toMatch(/#app\.table-live \.skillbtn\.r4skill:hover:not\(\.is-disabled\):not\(\.pressed\)/);
    // 禁用态：虚线 + 去透明度的实墨灰（仍可读），不靠红点/大色块
    expect(css).toMatch(/\.skillbtn\.r4skill\.is-disabled[^{]*\{[^}]*border:\s*1px dashed/s);
    // 选中按下态仍存在（aria-pressed=true 的 pressed 类）且用朱砂实底反白
    expect(css).toMatch(/\.skillbtn\.r4skill\.pressed[^{]*\{[^}]*background-image:linear-gradient\(168deg,#b94a2e/s);
    // 圆角收敛（不再 13px/15px 大圆角灰块）
    expect(css).not.toMatch(/\.skillbtn\.r4skill[^{]*\{[^}]*border-radius:\s*13px 15px/s);
    // phase51 实机发现：narrow 顶部横排技能条与透明 handcol(z9) 重叠；技能列必须在其上才可悬停/点击（键盘此前可达掩盖了问题）。
    expect(css).toMatch(/#app\.table-live \.table\[data-p50-tier\] \.skilldock \{ z-index: 13; \}/);
  });

  it('紧凑技能纸签：限定在 256/190/288px 宽档，正文 13px/1.62，标题行一行化；不影响选将 general-lineup 与原版通用纸签', () => {
    expect(css).toMatch(/\.ui-tooltip\[data-variant="skill"\]\s*\{[^}]*width:\s*min\(256px/s);
    expect(css).toMatch(/\[data-variant="skill"\]\[data-tier="dense"\][^{]*\{[^}]*width:\s*min\(190px/s);
    expect(css).toMatch(/\[data-variant="skill"\]\[data-tier="narrow"\][^{]*\{[^}]*width:\s*min\(288px/s);
    expect(css).toMatch(/\[data-variant="skill"\] \.tt-body\s*\{[^}]*font-size:\s*13px;[^}]*line-height:\s*1\.62/s);
    expect(css).toMatch(/\[data-variant="skill"\] \.tt-head\s*\{[^}]*display:\s*flex/s);
    // 选将已批准纸签与原版整卡/装备悬停提示仍保留
    expect(css).toMatch(/\.ui-tooltip\[data-variant="general-lineup"\] \.tt-sub/);
    expect(css).toMatch(/\.ui-tooltip \.tt-title \{ margin-top:1px; font-family:var\(--font-serif\); font-size:31px/);
    // 牌堆位置改用 --p50-pile-x（CSS 三处：piles padding / playzone 左右 / 提示条 max-width），不再用 pile-inset 直接定位牌堆
    expect(css).toMatch(/\.center \.piles \{[^}]*padding:\s*0 var\(--p50-pile-x, var\(--p50-pile-inset\)\)/s);
    expect(css).not.toMatch(/\.center \.piles \{[^}]*padding:\s*0 var\(--p50-pile-inset\)/s);
  });
});
