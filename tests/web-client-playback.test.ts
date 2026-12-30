import { describe, expect, it } from 'vitest';
import type { GameEvent } from '../src/protocol';
import type { F } from './web-client-support';
import {
  applyPlaybackLog,
  clearTransient,
  createPlaybackState,
  describeUse,
  playerNameOf,
  reducePlayback,
  transientKindFor,
} from '../src/web/client/playback';
import {
  deriveViewAsPlans,
  enterViewAs,
  setViewAsIntent,
  toggleViewAsPick,
  viewAsBannerText,
  viewAsIntentOptions,
  viewAsSourceUniverse,
  viewAsStatus,
} from '../src/web/client/plans';
import {
  activePromptFrom,
  eventMessage,
  f,
  l,
  parseServerFixture,
  viewerStateFromEventFixture,
} from './web-client-support';

const eventFixture = (name: string): GameEvent => parseServerFixture(name, 'event').event;

function synthetic(_name: string, mutate: (event: F) => void): GameEvent {
  return eventMessage('event-state-changed', (event) => mutate(event)).event;
}

describe('web client playback · 旧 makePresenter 反馈态（v2 GameEvent + LogEntry）', () => {
  it('turn-started / turn-ended：设置/清除当前回合与字幕，新回合清空中央出牌/箭头/瞄准', () => {
    let s = createPlaybackState();
    s = reducePlayback(s, eventFixture('event.json')); // turn-started seat0
    expect(s.turnSeat).toBe(0);
    expect(s.subtitle).toBe('你 的回合');
    expect(s.feed).toEqual([]);
    const extra = synthetic('turn-started extra', (event) => {
      for (const key of Object.keys(event)) delete event[key];
      Object.assign(event, { kind: 'turn-started', seat: 1, extra: true, state: viewerStateFromEventFixture() });
    });
    // event.state 的 players[1] 是 电脑1
    s = { ...s, arrows: [{ from: 0, to: 1 }], aimed: new Set([1]) };
    s = reducePlayback(s, extra);
    expect(s.turnSeat).toBe(1);
    expect(s.subtitle).toBe('电脑1 的额外回合');
    expect(s.feed).toEqual([]);
    expect(s.arrows).toEqual([]);
    expect(s.aimed.size).toBe(0);
    const ended = synthetic('turn-ended', (event) => {
      for (const key of Object.keys(event)) delete event[key];
      Object.assign(event, { kind: 'turn-ended', seat: 1, extra: false, state: viewerStateFromEventFixture() });
    });
    s = reducePlayback(s, ended);
    expect(s.turnSeat).toBeUndefined();
  });

  it('card-used（虚拟牌 fixture）：feed 用 CardView 与 subcardViews、targets/from 名字、箭头、瞄准、字幕与自增 seq', () => {
    let s = createPlaybackState();
    const ev = eventFixture('event-card-used-virtual.json');
    s = reducePlayback(s, ev);
    expect(s.feedSeq).toBe(1);
    expect(s.feed).toHaveLength(1);
    const entry = s.feed[0]!;
    expect(entry).toMatchObject({
      seq: 1,
      kind: 'use',
      fromSeat: 0,
      fromName: '你',
      targets: [{ seat: 1, name: '电脑1' }],
    });
    if (ev.kind !== 'card-used') throw new Error('fixture');
    expect(entry.card).toBe(ev.card);
    expect(entry.subcards?.map((sub) => sub.id)).toEqual([11, 12]);
    expect(entry.subcards?.[0]).toMatchObject({ objectName: 'slash', suit: 'heart', number: 7, type: 'basic' });
    expect(s.arrows).toEqual([{ from: 0, to: 1 }]);
    expect([...s.aimed]).toEqual([1]);
    expect(s.subtitle).toBe('你 对 电脑1 使用了【杀】');
    // 再用一张真实牌：feed 只保留当前这张新主牌
    const real = eventMessage('event-card-used-virtual', (event) => {
      const card = event.card as F;
      card.id = 7;
      delete card.subcardViews;
      delete card.subcards;
      delete card.viewAsSkill;
      card.objectName = 'duel';
      card.suit = 'spade';
      card.number = 1;
      card.type = 'trick';
      event.targetSeats = [];
    }).event;
    s = reducePlayback(s, real);
    expect(s.feedSeq).toBe(2);
    expect(s.feed).toHaveLength(1);
    expect(s.feed[0]).toMatchObject({ seq: 2, fromSeat: 0, fromName: '你', targets: [] });
    expect(s.feed[0]?.card.id).toBe(7);
    expect(s.feed[0]?.subcards).toBeUndefined();
    expect(s.arrows).toEqual([]);
    expect(s.aimed.size).toBe(0);
    expect(s.subtitle).toBe('你 使用了【决斗】♠A');
  });

  it('card-responded：挂到当前主牌后（最多两张），替换更早响应；无主牌时单独成条；fromSeat → 目标/箭头/字幕', () => {
    const state = viewerStateFromEventFixture();
    const jink = (state.hand as Record<string, unknown>[])[1]!;
    const responded = (fromSeat?: number): GameEvent =>
      synthetic('_)', (event) => {
        for (const key of Object.keys(event)) delete event[key];
        Object.assign(event, { kind: 'card-responded', seat: 1, card: jink, ...(fromSeat !== undefined ? { fromSeat } : {}), state });
      });
    let s = createPlaybackState();
    s = reducePlayback(s, responded(0));
    expect(s.feed).toHaveLength(1);
    expect(s.feed[0]).toMatchObject({ kind: 'respond', fromSeat: 1, fromName: '电脑1', targets: [{ seat: 0, name: '你' }] });
    expect(s.arrows).toEqual([{ from: 1, to: 0 }]);
    expect(s.subtitle).toBe('电脑1 打出了【闪】♥2');
    // 有当前主牌：主牌 + 最新响应
    s = reducePlayback(createPlaybackState(), eventFixture('event-card-used-virtual.json'));
    const main = s.feed[0]!;
    s = reducePlayback(s, responded(0));
    expect(s.feed).toHaveLength(2);
    expect(s.feed[0]).toBe(main);
    expect(s.feed[1]?.kind).toBe('respond');
    expect(s.feed[1]?.seq).toBe(2);
    expect(s.arrows).toEqual([{ from: 1, to: 0 }]);
    // 同一主牌再响应：只保留最新一次响应
    const jink2 = { ...jink, id: 99, objectName: 'slash', suit: 'club', number: 9, type: 'basic' };
    const responded2 = synthetic('_)', (event) => {
      for (const key of Object.keys(event)) delete event[key];
      Object.assign(event, { kind: 'card-responded', seat: 1, card: jink2, state });
    });
    s = reducePlayback(s, responded2);
    expect(s.feed).toHaveLength(2);
    expect(s.feed[0]).toBe(main);
    expect(s.feed[1]?.card.id).toBe(99);
    expect(s.arrows).toEqual([]); // 无 fromSeat
    expect(s.subtitle).toBe('电脑1 打出了【杀】♣9');
  });

  it('damage / hp-lost / hp-recovered / judge-finished（verdict 直接用）→ effect；died / chained / turned-over → 字幕', () => {
    const base = createPlaybackState();
    const dmg = synthetic('damage', (event) => {
      for (const key of Object.keys(event)) delete event[key];
      Object.assign(event, { kind: 'damage', seat: 0, amount: 2, fromSeat: 1, state: viewerStateFromEventFixture() });
    });
    expect(reducePlayback(base, dmg).effect).toEqual({ kind: 'damage', seat: 0, text: '-2' });
    const lost = synthetic('hp-lost', (event) => {
      for (const key of Object.keys(event)) delete event[key];
      Object.assign(event, { kind: 'hp-lost', seat: 1, amount: 3, state: viewerStateFromEventFixture() });
    });
    expect(reducePlayback(base, lost).effect).toEqual({ kind: 'damage', seat: 1, text: '-3' });
    const healed = synthetic('hp-recovered', (event) => {
      for (const key of Object.keys(event)) delete event[key];
      Object.assign(event, { kind: 'hp-recovered', seat: 1, amount: 1, state: viewerStateFromEventFixture() });
    });
    const healedState = reducePlayback(base, healed);
    expect(healedState.effect).toEqual({ kind: 'heal', seat: 1, text: '+1' });
    expect(healedState.announceEligible).toBe(true);
    const judge = eventFixture('event-judge-finished.json');
    if (judge.kind !== 'judge-finished') throw new Error('fixture');
    const judged = reducePlayback(base, judge).effect;
    expect(judged).toMatchObject({ kind: 'judge', seat: 0, text: `你 判定：${judge.verdict}` });
    expect(judged?.judge?.card).toBe(judge.card);
    expect(judge.verdict).toContain('八卦阵判定成功');
    const died = synthetic('died', (event) => {
      for (const key of Object.keys(event)) delete event[key];
      Object.assign(event, { kind: 'died', seat: 1, state: viewerStateFromEventFixture() });
    });
    expect(reducePlayback(base, died).subtitle).toBe('电脑1 阵亡');
    const chained = (chainedFlag: boolean, reason?: string): GameEvent =>
      synthetic('_)', (event) => {
        for (const key of Object.keys(event)) delete event[key];
        Object.assign(event, { kind: 'chained', seat: 0, chained: chainedFlag, ...(reason ? { reason } : {}), state: viewerStateFromEventFixture() });
      });
    expect(reducePlayback(base, chained(true)).subtitle).toBe('你 被横置（铁索连环）');
    expect(reducePlayback(base, chained(false)).subtitle).toBe('你 被重置（铁索连环）');
    expect(reducePlayback(base, chained(false, 'niepan')).subtitle).toBe('你 涅槃重置武将牌，解除横置');
    const turned = (faceDown: boolean): GameEvent =>
      synthetic('_)', (event) => {
        for (const key of Object.keys(event)) delete event[key];
        Object.assign(event, { kind: 'turned-over', seat: 1, faceDown, state: viewerStateFromEventFixture() });
      });
    expect(reducePlayback(base, turned(true)).subtitle).toBe('电脑1 的武将牌翻至背面');
    expect(reducePlayback(base, turned(false)).subtitle).toBe('电脑1 的武将牌翻回正面');
  });

  it('ANNOUNCE：仅旧白名单事件后的首个 log 帧取最后一条更新字幕/lastAnnouncement；独立/后续/非白名单日志不改字幕', () => {
    let s = createPlaybackState();
    s = reducePlayback(s, eventFixture('event.json')); // turn-started 不在 ANNOUNCE
    expect(s.announceEligible).toBe(false);
    s = applyPlaybackLog(s, [{ kind: 'turn', text: '不应成为字幕' }]);
    expect(s.subtitle).toBe('你 的回合');
    expect(s.lastAnnouncement).toBeUndefined();
    // cards-drawn（白名单）
    s = reducePlayback(s, eventFixture('event-state-changed.json'));
    expect(s.announceEligible).toBe(true);
    s = applyPlaybackLog(s, [
      { kind: 'draw', text: '你 摸了两张牌' },
      { kind: 'info', text: '最后一条' },
    ]);
    expect(s.subtitle).toBe('最后一条');
    expect(s.lastAnnouncement).toBe('最后一条');
    expect(s.announceEligible).toBe(false);
    // 第二个独立 log 不再改字幕
    s = applyPlaybackLog(s, [{ kind: 'info', text: '独立日志' }]);
    expect(s.subtitle).toBe('最后一条');
    // 白名单 motion：nullified / cards-discarded / cards-obtained / equip-changed / delayed-trick-placed / grace-distribution → true
    for (const name of [
      'event-state-nullified.json',
      'event-state-cards-discarded.json',
      'event-state-cards-obtained.json',
      'event-state-equip-changed.json',
      'event-state-delayed-trick-placed.json',
      'event-state-grace-distribution.json',
    ]) {
      expect(reducePlayback(createPlaybackState(), eventFixture(name)).announceEligible).toBe(true);
    }
    // 非白名单：choice-made / skill-declined / judge-finished / cards-revealed...
    for (const name of ['event-state-choice-made.json', 'event-state-skill-declined.json', 'event-judge-finished.json', 'event-card-used-virtual.json', 'event.json']) {
      expect(reducePlayback(createPlaybackState(), eventFixture(name)).announceEligible).toBe(false);
    }
    for (const kind of ['skill-used', 'hp-recovered', 'dying-entered', 'dying-resolved'] as const) {
      const ev = synthetic('_)', (event) => {
        for (const key of Object.keys(event)) delete event[key];
        Object.assign(event, { kind, seat: 0, state: viewerStateFromEventFixture(), ...(kind === 'skill-used' ? { skill: 'zhiheng' } : {}), ...(kind === 'hp-recovered' ? { amount: 1 } : {}) });
      });
      expect(reducePlayback(createPlaybackState(), ev).announceEligible).toBe(true);
    }
    // 空 entries 也消费本事件 announce，不改字幕
    let empty = reducePlayback(createPlaybackState(), eventFixture('event-state-nullified.json'));
    empty = applyPlaybackLog(empty, []);
    expect(empty.announceEligible).toBe(false);
    expect(empty.subtitle).toBe('');
  });

  it('瞬态清理：card-used/card-responded→aim；damage/hp-lost/hp-recovered/judge-finished→effect；其余 undefined；clearTransient 幂等', () => {
    expect(transientKindFor({ kind: 'card-used' })).toBe('aim');
    expect(transientKindFor({ kind: 'card-responded' })).toBe('aim');
    for (const kind of ['damage', 'hp-lost', 'hp-recovered', 'judge-finished'] as const) expect(transientKindFor({ kind })).toBe('effect');
    for (const kind of ['turn-started', 'turn-ended', 'died', 'state-changed', 'chained'] as const) expect(transientKindFor({ kind })).toBeUndefined();
    let s = reducePlayback(createPlaybackState(), eventFixture('event-card-used-virtual.json'));
    expect(s.arrows).toHaveLength(1);
    expect(s.aimed.size).toBe(1);
    s = clearTransient(s, 'aim');
    expect(s.arrows).toEqual([]);
    expect(s.aimed.size).toBe(0);
    expect(clearTransient(s, 'aim')).toBe(s);
    let e = reducePlayback(createPlaybackState(), eventFixture('event-judge-finished.json'));
    expect(e.effect).toBeDefined();
    e = clearTransient(e, 'effect');
    expect(e.effect).toBeUndefined();
    expect(clearTransient(e, 'effect')).toBe(e);
    expect(clearTransient(e, undefined)).toBe(e);
    // 清瞬态不动 transcript 字幕/feed
    expect(e.subtitle).toBe('');
  });

  it('describeUse 省掉自己、只对自己不写「对」；playerNameOf 缺失座位回退', () => {
    expect(describeUse({ seat: 0, name: '你' }, [{ seat: 0, name: '你' }])).toBe('你');
    expect(describeUse({ seat: 0, name: '你' }, [])).toBe('你');
    expect(describeUse({ seat: 0, name: '你' }, [{ seat: 0, name: '你' }, { seat: 1, name: '电脑1' }, { seat: 2, name: '电脑2' }])).toBe('你 对 电脑1、电脑2');
    expect(describeUse({ seat: 1, name: '电脑1' }, [{ seat: 2, name: '电脑2' }])).toBe('电脑1 对 电脑2');
    const state = viewerStateFromEventFixture();
    const typedState = eventFixture('event.json').state;
    expect(playerNameOf(typedState, 1)).toBe('电脑1');
    expect(playerNameOf(typedState, 9)).toBe('座位9');
    expect(state).toBeDefined();
  });
});

describe('web client plans · 只从 PlayCandidate.viewAs 显式计划派生', () => {
  it('真实 fixture：prompt-play 的 wusheng/Spear、prompt-use-card 的 lianhuan 两意图；不猜负 id/subcards/viewAsSkill/recast', () => {
    const play = activePromptFrom('prompt-play').prompt;
    if (play.kind !== 'play') throw new Error('fixture');
    const plans = deriveViewAsPlans(play.candidates);
    expect(plans.map((plan) => [plan.candidate.optionId, plan.skill, plan.intent, [...plan.sourceIds]])).toEqual([
      ['c0', 'wusheng', 'use', [11, 12]],
      ['c2', 'Spear', 'use', [13, 14]],
    ]);
    // c1 是无 viewAs 的真实牌：不派生
    expect(plans.some((plan) => plan.candidate.optionId === 'c1')).toBe(false);
    // 去掉 viewAs（即使仍有负 id/subcards/viewAsSkill/recast）→ 不再派生（不猜引擎编码）
    const stripped = activePromptFrom('prompt-use-card', (prompt) => {
      for (const candidate of l(prompt.candidates) as F[]) {
        const view = f(candidate.viewAs);
        if (view) delete candidate.viewAs;
      }
    }).prompt;
    if (stripped.kind !== 'use-card') throw new Error('fixture');
    expect(stripped.candidates[0]!.card.id).toBeLessThan(0);
    expect(stripped.candidates[0]!.card.subcards).toEqual([31]);
    expect(stripped.candidates[0]!.card.viewAsSkill).toBe('lianhuan');
    expect(stripped.candidates[0]!.card.recast).toBe(true);
    expect(deriveViewAsPlans(stripped.candidates)).toEqual([]);
    // 相反：viewAs 显式存在即按显式 intent/skill/顺序（recast 候选 intent='recast'）
    const use = activePromptFrom('prompt-use-card').prompt;
    if (use.kind !== 'use-card') throw new Error('fixture');
    expect(deriveViewAsPlans(use.candidates).map((plan) => [plan.candidate.optionId, plan.skill, plan.intent, [...plan.sourceIds]])).toEqual([
      ['c0', 'lianhuan', 'recast', [31]],
      ['c1', 'lianhuan', 'use', [31]],
    ]);
  });

  it('同源两台机器：两意图未选时不猜、无可选源/无匹配；选意图后按 sourceIds 集合匹配；顺序无关；重复 id 不匹配', () => {
    const use = activePromptFrom('prompt-use-card').prompt;
    if (use.kind !== 'use-card') throw new Error('fixture');
    const plans = deriveViewAsPlans(use.candidates);
    let state = enterViewAs('lianhuan');
    let status = viewAsStatus(plans, state);
    expect(status.intents).toEqual(['use', 'recast']);
    expect(status.intentRequired).toBe(true);
    expect(status.intent).toBeUndefined();
    expect(status.eligible.size).toBe(0);
    expect(status.matched).toBeUndefined();
    expect(status.max).toBe(0);
    expect(viewAsIntentOptions(plans, state)).toEqual([
      { intent: 'use', label: '使用【铁索连环】', pressed: false },
      { intent: 'recast', label: '重铸【铁索连环】（弃置并摸一张牌）', pressed: false },
    ]);
    // toggle 在意图未定时不生效
    expect(toggleViewAsPick(plans, state, 31)).toBe(state);
    state = setViewAsIntent(plans, state, 'recast');
    status = viewAsStatus(plans, state);
    expect(status.intent).toBe('recast');
    expect([...status.eligible]).toEqual([31]);
    expect(status.max).toBe(1);
    expect(viewAsIntentOptions(plans, state).map((option) => option.pressed)).toEqual([false, true]);
    state = toggleViewAsPick(plans, state, 31);
    status = viewAsStatus(plans, state);
    expect(status.matched?.candidate.optionId).toBe('c0');
    expect(status.matched?.intent).toBe('recast');
    expect(status.eligible.size).toBe(0);
    expect(viewAsBannerText(plans, state, { selectedTargets: 0, confirmable: true })).toBe(
      '【连环】：将重铸【铁索连环】——弃置已选 1 张牌并摸一张牌（可右键确认或点击确定；Esc、取消或再次点击技能按钮退出）',
    );
    // 切到 use：同源实体仍兼容，保留已选并改匹配 c1
    state = setViewAsIntent(plans, state, 'use');
    status = viewAsStatus(plans, state);
    expect(status.matched?.candidate.optionId).toBe('c1');
    expect(state.pickedIds).toEqual([31]);
    // 非法意图忽略
    expect(setViewAsIntent(plans, state, 'bogus' as 'use')).toBe(state);

    // 多牌 wusheng：来源 [11,12]；乱序匹配；重复 id 不匹配任何计划/无可选源
    const play = activePromptFrom('prompt-play').prompt;
    if (play.kind !== 'play') throw new Error('fixture');
    const wPlans = deriveViewAsPlans(play.candidates);
    let w = enterViewAs('wusheng');
    let ws = viewAsStatus(wPlans, w);
    expect(ws.intents).toEqual(['use']);
    expect(ws.intent).toBe('use');
    expect(ws.intentRequired).toBe(false);
    expect([...ws.eligible].sort((a, b) => a - b)).toEqual([11, 12]);
    expect(ws.max).toBe(2);
    expect(viewAsIntentOptions(wPlans, w)).toEqual([]); // 唯一意图不添按钮
    w = toggleViewAsPick(wPlans, w, 12);
    expect(viewAsStatus(wPlans, w).matched).toBeUndefined();
    expect([...viewAsStatus(wPlans, w).eligible]).toEqual([11]); // 只差 11 即可完成两张组合
    // 未满时仍可取消
    expect(toggleViewAsPick(wPlans, w, 12)).toEqual(enterViewAs('wusheng'));
    w = { ...enterViewAs('wusheng'), pickedIds: [12] };
    // picked [12] 只有 1 张：不匹配；eligible 计算发现 picked.length(1) >= plan.sourceIds.length? no 1<2 且所有 picked included -> eligible 含 11
    // 但上面 choose via toggle: picked [12] matched undefined; eligible: plan len2, picked len1, [12] included -> add 11.
    const partial = viewAsStatus(wPlans, w);
    expect(partial.matched).toBeUndefined();
    expect([...partial.eligible]).toEqual([11]);
    w = toggleViewAsPick(wPlans, w, 11);
    ws = viewAsStatus(wPlans, w);
    expect(ws.matched?.candidate.optionId).toBe('c0');
    expect(ws.matched?.sourceIds).toEqual([11, 12]);
    // 重复 id：不匹配、无可选源
    const dup = viewAsStatus(wPlans, { skill: 'wusheng', pickedIds: [11, 11] });
    expect(dup.matched).toBeUndefined();
    expect(dup.eligible.size).toBe(0);
    // 未知技能/空计划：无意图、横幅空
    expect(viewAsStatus(wPlans, enterViewAs('unknown')).intents).toEqual([]);
    expect(viewAsBannerText(wPlans, enterViewAs('unknown'), { selectedTargets: 0, confirmable: false })).toBe('');
    expect(viewAsSourceUniverse(wPlans, 'wusheng')).toEqual(new Set([11, 12]));
    expect(viewAsSourceUniverse(wPlans, 'unknown').size).toBe(0);
  });

  it('横幅：意图歧义、0 张、缺牌/计数、已匹配未选目标/目标未满足/可确认 逐句；Spear 退出文案', () => {
    const play = activePromptFrom('prompt-play').prompt;
    if (play.kind !== 'play') throw new Error('fixture');
    const wPlans = deriveViewAsPlans(play.candidates);
    let w = enterViewAs('wusheng');
    expect(viewAsBannerText(wPlans, w, { selectedTargets: 0, confirmable: false })).toBe(
      '【武圣】：请选择 2 张牌当作【杀】使用（已选 0/2；Esc、取消或再次点击技能按钮退出）',
    );
    w = { ...w, pickedIds: [11] };
    expect(viewAsBannerText(wPlans, w, { selectedTargets: 0, confirmable: false })).toBe(
      '【武圣】：已选 1/2，还需选择 1 张牌当作【杀】使用（只选 1 张不能确认；可点已选牌取消重选）；Esc、取消或再次点击技能按钮退出',
    );
    w = { ...w, pickedIds: [11, 12] };
    expect(viewAsBannerText(wPlans, w, { selectedTargets: 0, confirmable: false })).toBe(
      '将作为【杀】使用（武圣）——已选 2/2；请点击目标角色，再右键确认或确定；Esc、取消或再次点击技能按钮退出',
    );
    expect(viewAsBannerText(wPlans, w, { selectedTargets: 1, confirmable: false })).toBe(
      '将作为【杀】使用（武圣）——已选 2/2；目标尚未满足【杀】的要求，请补全目标；Esc、取消或再次点击技能按钮退出',
    );
    expect(viewAsBannerText(wPlans, w, { selectedTargets: 1, confirmable: true })).toBe(
      '将作为【杀】使用（武圣）——已选 2/2，可右键确认或点击确定；Esc、取消或再次点击技能按钮退出',
    );
    // Spear（id<0 虚拟牌 cardLabel 只写牌名，不加花色点数）
    let spear = enterViewAs('Spear');
    expect(viewAsBannerText(wPlans, spear, { selectedTargets: 0, confirmable: false })).toBe(
      '【丈八蛇矛】：请选择 2 张牌当作【杀】使用（已选 0/2；Esc、取消或再次点击丈八蛇矛退出）',
    );
    spear = { ...spear, pickedIds: [13, 14] };
    expect(viewAsStatus(wPlans, spear).matched?.candidate.optionId).toBe('c2');
    expect(viewAsStatus(wPlans, spear).matched?.skill).toBe('Spear');
    // 多意图横幅歧义（lianhuan）
    const use = activePromptFrom('prompt-use-card').prompt;
    if (use.kind !== 'use-card') throw new Error('fixture');
    const lPlans = deriveViewAsPlans(use.candidates);
    expect(viewAsBannerText(lPlans, enterViewAs('lianhuan'), { selectedTargets: 0, confirmable: false })).toBe(
      '【连环】：同一张牌既可以「使用」也可以「重铸」——请先选择意图（点下方的「使用」或「重铸」，再选牌；Esc、取消或再次点击技能按钮退出）',
    );
    const recast = setViewAsIntent(lPlans, enterViewAs('lianhuan'), 'recast');
    expect(viewAsBannerText(lPlans, recast, { selectedTargets: 0, confirmable: false })).toBe(
      '【连环】：请选择 1 张牌重铸【铁索连环】（弃置已选的牌并摸一张牌；已选 0/1；Esc、取消或再次点击技能按钮退出）',
    );
    const one = toggleViewAsPick(lPlans, recast, 31);
    expect(viewAsBannerText(lPlans, one, { selectedTargets: 0, confirmable: true })).toContain('将重铸【铁索连环】');
  });
});
