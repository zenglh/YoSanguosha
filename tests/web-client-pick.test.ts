import { describe, expect, it } from 'vitest';
import { HIDDEN_HAND_OPTION } from '../src/web/client/answers';
import { buildGraceView, createGraceState, markGracePicked, type GraceState } from '../src/web/client/grace';
import {
  buildCentralPick,
  cardPickProtocolValue,
  hiddenHandKey,
  nextPickSelection,
  pickCopy,
  pickProtocolValue,
} from '../src/web/client/pick';
import type { CardView, ChooseCardPrompt, PromptTimer } from '../src/protocol';

const card = (n: number, objectName = 'slash', suit = 'spade') => ({ id: n, objectName, suit, number: n, type: objectName === 'EightDiagram' ? 'equip' : 'basic' }) as unknown as CardView;
const timer = (mode: 'finite' | 'unlimited', timeoutMs?: 30000 | 60000 | 120000): PromptTimer => (mode === 'finite' ? { mode: 'finite', timeoutMs: timeoutMs ?? 30000 } : { mode: 'unlimited' });
const prompt = (reason: string, options: { optionId: string; card: CardView }[], handCount = 0, extra?: Partial<{ banner: string; targetSeat: number; seat: number; timer: PromptTimer }>): ChooseCardPrompt => ({
  kind: 'choose-card',
  seat: extra?.seat ?? 0,
  targetSeat: extra?.targetSeat ?? 1,
  options,
  handCount,
  reason,
  view: { cancelAllowed: false, singleClick: false, panelTitle: '选一张牌', banner: { text: extra?.banner ?? '请从目标区域选一张牌', tone: 'act' } },
}) as unknown as ChooseCardPrompt;

describe('phase49 M3 · central pick pure model（非五谷 choose-card）', () => {
  it('引擎真实 reason 的语义标题/确认/题注；未知 reason 用权威 banner 回退且不显示英文 key', () => {
    expect(pickCopy('dismantlement')).toEqual({ title: '过河拆桥', confirm: '确认弃置' });
    expect(pickCopy('snatch')).toEqual({ title: '顺手牵羊', confirm: '确认获得' });
    expect(pickCopy('IceSword')).toEqual({ title: '寒冰剑', confirm: '确认弃置' });
    expect(pickCopy('mengjin')).toEqual({ title: '猛进', confirm: '确认弃置' });
    expect(pickCopy('fankui')).toEqual({ title: '反馈', confirm: '确认获得' });
    expect(pickCopy('lieren')).toEqual({ title: '烈刃', confirm: '确认获得' });
    expect(pickCopy('guzheng')).toEqual({ title: '固政', confirm: '确认返还' });
    expect(pickCopy('qiaobian')).toEqual({ title: '巧变', confirm: '确认移走' });
    expect(pickCopy('buqu')).toEqual({ title: '不屈', confirm: '确认弃置' });
    expect(pickCopy('amazing_grace')).toEqual({ title: '五谷丰登', confirm: '确认获得' });
    expect(pickCopy('mystery-reason')).toEqual({ title: '选择一张牌', confirm: '确认' });
    const table: Array<[string, string, string, string]> = [
      ['dismantlement', '过河拆桥', '确认弃置', '选电脑1一张牌'],
      ['snatch', '顺手牵羊', '确认获得', '选电脑1一张牌'],
      ['IceSword', '寒冰剑', '确认弃置', '选电脑1一张牌'],
      ['mengjin', '猛进', '确认弃置', '选电脑1一张牌'],
      ['fankui', '反馈', '确认获得', '选电脑1一张牌'],
      ['lieren', '烈刃', '确认获得', '选电脑1一张牌'],
      ['guzheng', '固政', '确认返还', '选电脑1弃牌堆一张牌'],
      ['qiaobian', '巧变', '确认移走', '选电脑1区域里的一张牌'],
      ['buqu', '不屈', '确认弃置', '选一张不屈牌'],
    ];
    for (const [reason, title, confirm, caption] of table) {
      const model = buildCentralPick({ prompt: prompt(reason, [{ optionId: 'c0', card: card(1) }]), targetName: '电脑1' })!;
      expect(model.scene).toBe('card');
      expect(model.reason).toBe(reason);
      expect(model.title).toBe(title);
      expect(model.confirmLabel).toBe(confirm);
      expect(model.caption).toBe(caption);
      expect(model.confirmEnabled).toBe(false);
      expect(JSON.stringify(model)).not.toContain('mystery');
    }
    const unknown = buildCentralPick({ prompt: prompt('mystery-reason', [{ optionId: 'c0', card: card(1) }], 0, { banner: '请从 电脑1 的区域选一张牌' }) })!;
    expect(unknown.title).toBe('请从 电脑1 的区域选一张牌');
    expect(unknown.confirmLabel).toBe('确认');
    expect(unknown.caption).toBe('请选择一张牌');
  });

  it('可见原版大牌保留真实 optionId/原图；N 张暗背各有焦点键但全部映射同一 hidden-hand 哨兵', () => {
    const p = prompt('dismantlement', [{ optionId: 'c0', card: card(1, 'EightDiagram', 'heart') }, { optionId: 'c1', card: card(2, 'Spear', 'spade') }], 3);
    const m = buildCentralPick({ prompt: p, targetName: '电脑1' })!;
    expect(m.presentation).toBe('central-pick');
    expect(m.options).toHaveLength(5);
    expect(m.options[0]).toMatchObject({ selected: false, disabled: false, selectable: true, face: { kind: 'card', key: 'c0', optionId: 'c0', cardId: 1, objectName: 'EightDiagram', image: '/assets/image/big-card/EightDiagram.png' } });
    expect(m.options[1]!.face).toMatchObject({ kind: 'card', optionId: 'c1', image: '/assets/image/big-card/Spear.png' });
    const backs = m.options.slice(2).map((o) => o.face);
    expect(backs.map((f) => (f.kind === 'hidden-hand' ? f.key : ''))).toEqual(['hidden-hand:1', 'hidden-hand:2', 'hidden-hand:3']);
    expect(backs.map((f) => (f.kind === 'hidden-hand' ? f.optionId : ''))).toEqual([HIDDEN_HAND_OPTION, HIDDEN_HAND_OPTION, HIDDEN_HAND_OPTION]);
    expect(backs.map((f) => (f.kind === 'hidden-hand' ? f.backing : ''))).toEqual(Array(3).fill('/assets/image/system/card-back.png'));
    expect(m.options[2]!.ariaLabel).toContain('确认后由规则随机确定其中一张');
    expect(m.hiddenHandCount).toBe(3);
    expect(m.confirmEnabled).toBe(false);
    // N 个背的视觉键各不相同，但协议值全部是唯一 hidden-hand 哨兵
    for (let i = 1; i <= 3; i += 1) expect(pickProtocolValue(hiddenHandKey(i))).toBe(HIDDEN_HAND_OPTION);
    expect(cardPickProtocolValue(p, 'hidden-hand:1')).toBe(HIDDEN_HAND_OPTION);
    expect(cardPickProtocolValue(p, 'hidden-hand:3')).toBe(HIDDEN_HAND_OPTION);
    expect(cardPickProtocolValue(p, 'hidden-hand:4')).toBeUndefined();
    expect(cardPickProtocolValue(p, 'hidden-hand:0')).toBeUndefined();
    expect(cardPickProtocolValue(p, 'c0')).toBe('c0');
    expect(cardPickProtocolValue(p, 'bogus')).toBeUndefined();
    // Blade/Halberd 原版 big-card 缺图回退普通卡面
    const fallback = buildCentralPick({ prompt: prompt('snatch', [{ optionId: 'c0', card: card(1, 'Blade') }]) })!;
    expect(fallback.options[0]!.face).toMatchObject({ image: '/assets/image/card/Blade.png' });
  });

  it('点选单选：默认无选中；点一张选中并启用确认；换选切换；再点取消并禁用；不可用/提交锁/非法键不能确认', () => {
    const p = prompt('snatch', [{ optionId: 'c0', card: card(1, 'EightDiagram') }], 2);
    let sel = nextPickSelection(undefined, 'c0');
    expect(sel).toBe('c0');
    let m = buildCentralPick({ prompt: p, selected: sel, targetName: '电脑1', timerLabel: '剩余 28 秒', timerMode: 'finite' })!;
    expect(m.confirmEnabled).toBe(true);
    expect(m.options.map((o) => o.selected)).toEqual([true, false, false]);
    expect(m.timerLabel).toBe('剩余 28 秒');
    expect(m.timerMode).toBe('finite');
    sel = nextPickSelection(sel, 'hidden-hand:2');
    expect(sel).toBe('hidden-hand:2');
    m = buildCentralPick({ prompt: p, selected: sel })!;
    expect(m.options.map((o) => o.selected)).toEqual([false, false, true]);
    expect(m.confirmEnabled).toBe(true);
    expect(nextPickSelection(sel, 'hidden-hand:2')).toBeUndefined();
    m = buildCentralPick({ prompt: p, selected: undefined })!;
    expect(m.confirmEnabled).toBe(false);
    // 提交中：全部禁用、确认禁用
    m = buildCentralPick({ prompt: p, selected: 'c0', submitting: true, timerLabel: '不限时', timerMode: 'unlimited' })!;
    expect(m.submitting).toBe(true);
    expect(m.phase).toBe('submitting');
    expect(m.confirmEnabled).toBe(false);
    expect(m.options.every((o) => o.disabled && !o.selectable)).toBe(true);
    expect(m.timerLabel).toBe('不限时');
    expect(m.timerMode).toBe('unlimited');
    // 非法键 / 越界暗背序号 / handCount=0 不得确认
    expect(buildCentralPick({ prompt: p, selected: 'bogus' })!.confirmEnabled).toBe(false);
    expect(buildCentralPick({ prompt: p, selected: 'hidden-hand:9' })!.confirmEnabled).toBe(false);
    expect(buildCentralPick({ prompt: p, selected: 'hidden-hand:1' })!.confirmEnabled).toBe(true);
    const none = buildCentralPick({ prompt: prompt('qiaobian', [{ optionId: 'c0', card: card(1) }], 0), selected: 'hidden-hand:1' })!;
    expect(none.options).toHaveLength(1);
    expect(none.confirmEnabled).toBe(false);
    expect(none.hiddenHandCount).toBe(0);
  });

  it('非 choose-card prompt / 无 prompt 且无五谷时不出模型；多背 12 张仍一一有键', () => {
    expect(buildCentralPick({})).toBeUndefined();
    expect(buildCentralPick({ prompt: { ...prompt('x', []), kind: 'choice' } as never })).toBeUndefined();
    const m = buildCentralPick({ prompt: prompt('IceSword', [], 12) })!;
    expect(m.options).toHaveLength(12);
    expect(new Set(m.options.map((o) => (o.face.kind === 'hidden-hand' ? o.face.key : ''))).size).toBe(12);
    expect(m.title).toBe('寒冰剑');
  });
});

describe('phase49 M3 · central pick pure model（五谷丰登明牌）', () => {
  const cards = [card(1, 'slash', 'spade'), card(2, 'jink', 'heart'), card(3, 'peach', 'heart'), card(4, 'Crossbow', 'club'), card(5, 'duel', 'club')];
  const gracePrompt = (seat = 0, options = cards.map((c, i) => ({ optionId: `c${i}`, card: c }))) => prompt('amazing_grace', options, 0, { seat, banner: '请在五谷区选择一张亮出的牌' });

  it('亮出全部原版明牌；未轮到人类时等待态不可点且无可确认；轮到时逐张映射 optionId 与原图', () => {
    const state = createGraceState(cards);
    const waitingView = buildGraceView(state, undefined, 0)!;
    const waiting = buildCentralPick({ grace: waitingView, viewerSeat: 0 })!;
    expect(waiting.scene).toBe('grace');
    expect(waiting.phase).toBe('waiting');
    expect(waiting.title).toBe('五谷丰登');
    expect(waiting.confirmLabel).toBe('确认获得');
    expect(waiting.caption).toBe('亮出 5 张 · 等待其他角色选择');
    expect(waiting.options).toHaveLength(5);
    expect(waiting.options.every((o) => o.disabled && !o.selectable && !o.selected && o.face.kind === 'card')).toBe(true);
    expect(waiting.options.map((o) => (o.face.kind === 'card' ? o.face.image : ''))).toEqual([
      '/assets/image/big-card/slash.png',
      '/assets/image/big-card/jink.png',
      '/assets/image/big-card/peach.png',
      '/assets/image/big-card/Crossbow.png',
      '/assets/image/big-card/duel.png',
    ]);
    expect(waiting.confirmEnabled).toBe(false);

    const p = gracePrompt();
    const view = buildGraceView(state, p, 0, 'p10')!;
    const choosing = buildCentralPick({ prompt: p, grace: view, viewerSeat: 0, requestId: 'p10', timerLabel: '剩余 28 秒', timerMode: 'finite', targetName: '你' })!;
    expect(choosing.phase).toBe('choosing');
    expect(choosing.caption).toBe('5 张明牌，选一张获得');
    expect(choosing.requestId).toBe('p10');
    expect(choosing.options.map((o) => (o.face.kind === 'card' ? [o.face.key, o.face.optionId, o.selectable] : []))).toEqual([
      ['c0', 'c0', true], ['c1', 'c1', true], ['c2', 'c2', true], ['c3', 'c3', true], ['c4', 'c4', true],
    ]);
    expect(choosing.timerLabel).toBe('剩余 28 秒');
    expect(choosing.confirmEnabled).toBe(false);
    const picked = buildCentralPick({ prompt: p, grace: view, selected: 'c2', viewerSeat: 0 })!;
    expect(picked.options.map((o) => o.selected)).toEqual([false, false, true, false, false]);
    expect(picked.confirmEnabled).toBe(true);
    // 不是本轮询问座位 / 非五谷面（grace 但 prompt.seat 不同）→ 等待不可确认
    const other = buildCentralPick({ prompt: gracePrompt(1), grace: view, selected: 'c2', viewerSeat: 0 })!;
    expect(other.confirmEnabled).toBe(false);
    expect(other.options.every((o) => !o.selectable && !o.selected)).toBe(true);
  });

  it('已选者原位标人禁用；乐观提交显示「你·已选」并锁确认；已选走/不在亮牌池的 optionId 不能当有效选择', () => {
    const p = gracePrompt();
    let state: GraceState = createGraceState(cards);
    state = markGracePicked(state, 1, 3, '电脑1')!;
    const view = buildGraceView(state, p, 0, 'p10')!;
    const m = buildCentralPick({ prompt: p, grace: view, selected: 'c2', viewerSeat: 0 })!;
    expect(m.options[2]).toMatchObject({ selected: false, disabled: true, selectable: false, face: { kind: 'taken', cardId: 3, takenByName: '电脑1' } });
    expect(m.options[2]!.ariaLabel).toContain('电脑1已选');
    expect(m.confirmEnabled).toBe(false);
    // 提交中：乐观态把己选牌标成「你」，阶段 submitting，确认锁死；其它牌仍显示可选样式但不可点
    const optimistic = buildGraceView(state, p, 0, 'p10', { requestId: 'p10', optionId: 'c1', cardId: 2 })!;
    const sub = buildCentralPick({ prompt: p, grace: optimistic, selected: 'c1', submitting: true, viewerSeat: 0 })!;
    expect(sub.phase).toBe('submitting');
    expect(sub.caption).toBe('已选，等待其他角色选择');
    expect(sub.confirmEnabled).toBe(false);
    expect(sub.options[1]).toMatchObject({ selected: false, disabled: true, face: { kind: 'taken', cardId: 2, takenByName: '你' } });
    expect(sub.options[0]!.disabled).toBe(true);
    // 乐观/权威已选走、以及不在亮牌池的 optionId 不得让草稿成为有效确认
    const stale = buildCentralPick({ prompt: p, grace: optimistic, selected: 'c1', viewerSeat: 0 })!;
    expect(stale.confirmEnabled).toBe(false);
    expect(stale.options.some((o) => o.selected)).toBe(false);
    const subset = gracePrompt(0, [{ optionId: 'c0', card: cards[0]! }]);
    const subsetView = buildGraceView(createGraceState(cards), subset, 0, 'p10')!;
    const notOffered = buildCentralPick({ prompt: subset, grace: subsetView, selected: 'c4', viewerSeat: 0 })!;
    expect(notOffered.confirmEnabled).toBe(false);
    expect(notOffered.options.filter((o) => o.face.kind === 'card' && o.face.optionId === '')).toHaveLength(4);
  });

  it('无 grace 事件时按 prompt.options 诚实回退呈现；无限时无 countdownMs 只显示「不限时」', () => {
    const p = gracePrompt();
    const t: PromptTimer = timer('unlimited');
    const fallback = buildCentralPick({ prompt: { ...p, view: { ...p.view } }, viewerSeat: 0, timerLabel: '不限时', timerMode: 'unlimited' })!;
    expect(fallback.options).toHaveLength(5);
    expect(fallback.options.every((o) => o.selectable)).toBe(true);
    expect(fallback.timerLabel).toBe('不限时');
    expect(fallback.timerMode).toBe('unlimited');
    expect('countdownMs' in fallback).toBe(false);
    expect(t.mode).toBe('unlimited');
    // 非五谷场景下缺省计时不显示
    const cardOnly = buildCentralPick({ prompt: prompt('dismantlement', [{ optionId: 'c0', card: card(1) }]) })!;
    expect(cardOnly.timerLabel).toBeUndefined();
    expect(cardOnly.timerMode).toBe('none');
  });
});
