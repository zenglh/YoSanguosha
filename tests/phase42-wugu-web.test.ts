import { describe, expect, it } from 'vitest';
import { CardType, Notify, Suit } from '../src/engine';
import type { Card, Player } from '../src/engine';
import {
  buildGraceView,
  createGraceState,
  graceChoiceCard,
  graceSelectableIds,
  isAmazingGraceRequest,
  isGraceBatchedDistribution,
  markGracePicked,
  nextGraceState,
} from '../src/web/grace';
import { chooserOptions } from '../src/web/answer';
import { askText } from '../src/web/request';
import type { UiRequest } from '../src/web/request';
import { logEntries } from '../src/web/log';

/** phase42 五谷丰登：Web 纯状态投影 / 直接应答 / chooser 路由 / 日志顺序（node 无 DOM）。 */

const card = (id: number, objectName: string, suit: Suit, number: number, type: Card['type'] = CardType.Basic): Card => ({
  id, objectName, suit, number, type,
});
const me = { seat: 0, name: '你' } as Player;
const p1 = { seat: 1, name: '电脑1' } as Player;
const p2 = { seat: 2, name: '电脑2' } as Player;

const pool: Card[] = [
  card(1, 'slash', Suit.Spade, 1),
  card(2, 'jink', Suit.Heart, 2),
  card(3, 'peach', Suit.Heart, 3),
  card(4, 'Crossbow', Suit.Club, 4, CardType.Equip),
  card(5, 'duel', Suit.Club, 5, CardType.Trick),
];

const graceReq = (visible: readonly Card[], player: Player = me): Extract<UiRequest, { kind: 'card-chosen' }> => ({
  kind: 'card-chosen',
  player,
  req: { target: player, visible: [...visible], handCount: 0, reason: 'amazing_grace' },
});

describe('phase42 五谷 Web · 纯状态投影', () => {
  it('亮出 → 全部 N 张展示未选；逐个已选原位标人；Finished/新局清场', () => {
    let state = nextGraceState(undefined, Notify.CardsRevealed, { cards: pool, by: me, reason: 'amazing_grace' });
    expect(state).toBeDefined();
    expect(state!.cards.map((c) => c.id)).toEqual([1, 2, 3, 4, 5]);
    expect(state!.taken.size).toBe(0);
    // 别的亮牌通知不进五谷态
    expect(nextGraceState(state, Notify.CardsRevealed, { cards: [pool[0]!], by: p1, reason: 'zaiqi' })).toBe(state);

    // 人类被问：剩余全部可点
    let view = buildGraceView(state, graceReq(pool), me)!;
    expect(view.cards.map((c) => [c.card.id, c.takenBy, c.selectable])).toEqual([
      [1, undefined, true], [2, undefined, true], [3, undefined, true], [4, undefined, true], [5, undefined, true],
    ]);

    // 点击的即时乐观标记与随后引擎 Picked 同一结果（不可变、幂等）
    const optimistic = markGracePicked(state, me, pool[2]!);
    expect(optimistic).not.toBe(state);
    expect(state!.taken.size).toBe(0);
    expect(optimistic!.taken.get(3)).toBe(me);
    expect(markGracePicked(optimistic, me, pool[2]!)).toBe(optimistic); // 同牌同人幂等
    expect(markGracePicked(optimistic, p1, pool[2]!)).toBe(optimistic); // 已选不能被第二人抢
    expect(markGracePicked(optimistic, p1, card(999, 'slash', Suit.Spade, 9))).toBe(optimistic); // 非本次亮牌无效
    state = nextGraceState(optimistic, Notify.AmazingGracePicked, { player: me, card: pool[2]! });
    expect(state).toBe(optimistic);

    // 下一人（AI）被问：已选桃留原位标「你」，其余等待态不可点；当前 visible 只剩 4 张
    const remain = pool.filter((c) => c.id !== 3);
    view = buildGraceView(state, graceReq(remain, p1), me)!;
    expect(view.cards).toHaveLength(5);
    expect(view.cards.find((c) => c.card.id === 3)).toMatchObject({ takenBy: me, selectable: false });
    expect(view.cards.filter((c) => c.takenBy === undefined).every((c) => c.selectable === false)).toBe(true);
    // AI 选走杀 → 原位标电脑1；仍保留全部 5 张
    state = nextGraceState(state, Notify.AmazingGracePicked, { player: p1, card: pool[0]! })!;
    expect([...state.taken.entries()].map(([id, who]) => [id, who.name])).toEqual([[3, '你'], [1, '电脑1']]);
    view = buildGraceView(state, undefined, me)!;
    expect(view.cards).toHaveLength(5);
    expect(view.cards.map((c) => c.takenBy?.name)).toEqual(['电脑1', undefined, '你', undefined, undefined]);

    // 最后剩1张自动选择同样发 Picked：显示归属但牌数仍 5
    state = nextGraceState(state, Notify.AmazingGracePicked, { player: p2, card: pool[4]! })!;
    expect(state.taken.get(5)).toBe(p2);
    expect(state.cards).toHaveLength(5);

    // 终态 Finished 清场；GameStart 兜底清理（重开 beginGame 也会直接置空）
    expect(nextGraceState(state, Notify.AmazingGraceFinished, { by: me })).toBeUndefined();
    expect(nextGraceState(state, Notify.GameStart, {})).toBeUndefined();
    expect(buildGraceView(undefined, graceReq(pool), me)).toBeUndefined();
  });

  it('只有轮到人类本人的 amazing_grace 询问可选；已选/超时后/他人均不可再点', () => {
    let state = createGraceState(pool);
    const humanReq = graceReq(pool, me);
    expect(isAmazingGraceRequest(humanReq)).toBe(true);
    expect(isAmazingGraceRequest({ ...humanReq, req: { ...humanReq.req, reason: 'dismantlement' } })).toBe(false);
    expect(isAmazingGraceRequest({ kind: 'card', player: me, req: {} } as UiRequest)).toBe(false);
    expect(isAmazingGraceRequest(undefined)).toBe(false);
    expect([...graceSelectableIds(state, humanReq, me)]).toEqual([1, 2, 3, 4, 5]);
    expect([...graceSelectableIds(state, graceReq(pool, p1), me)]).toEqual([]);
    // 只剩1张时引擎 visible 只有它
    expect([...graceSelectableIds(state, graceReq([pool[1]!]), me)]).toEqual([2]);
    // 直接应答返回引擎同一张真实 Card；验证 visible 与已选
    expect(graceChoiceCard(state, humanReq, me, 3)).toBe(pool[2]);
    state = markGracePicked(state, me, pool[2]!)!;
    expect(graceChoiceCard(state, humanReq, me, 3)).toBeUndefined();
    expect(graceChoiceCard(state, humanReq, p1, 1)).toBeUndefined();
    expect(graceChoiceCard(state, graceReq([pool[0]!]), me, 2)).toBeUndefined();
    expect(graceChoiceCard(undefined, humanReq, me, 1)).toBeUndefined();
    // 超时后 current 被清（undefined）：界面不再给出可点集合
    expect([...graceSelectableIds(state, undefined, me)]).toEqual([]);
    // AI 选过之后，人类即使拿到仍含旧牌的错形状询问也不能再点已选
    const staleReq = graceReq(pool, me);
    expect(graceChoiceCard(state, staleReq, me, 3)).toBeUndefined();
    expect(graceChoiceCard(state, staleReq, me, 1)).toBe(pool[0]);
  });

  it('统一发放批次：只有 amazing_grace 的 CardsObtained 与 PoolLeftover 静默入日志；其余通知照常', () => {
    const state = createGraceState(pool);
    expect(isGraceBatchedDistribution(state, Notify.CardsObtained, { skill: 'amazing_grace', player: p1, cards: [pool[0]] })).toBe(true);
    expect(isGraceBatchedDistribution(state, Notify.CardsObtained, { skill: 'rende', player: p1, cards: [pool[0]] })).toBe(false);
    expect(isGraceBatchedDistribution(state, Notify.CardsObtained, { player: p1, cards: [pool[0]] })).toBe(false);
    expect(isGraceBatchedDistribution(state, Notify.PoolLeftover, { cards: [pool[0]] })).toBe(true);
    expect(isGraceBatchedDistribution(state, Notify.AmazingGracePicked, { player: p1, card: pool[0] })).toBe(false);
    expect(isGraceBatchedDistribution(state, Notify.AmazingGraceFinished, {})).toBe(false);
    expect(isGraceBatchedDistribution(state, Notify.CardsRevealed, { reason: 'zaiqi', cards: [pool[0]] })).toBe(false);
    expect(isGraceBatchedDistribution(undefined, Notify.CardsObtained, { skill: 'amazing_grace' })).toBe(false);
    expect(isGraceBatchedDistribution(undefined, Notify.PoolLeftover, {})).toBe(false);
  });

  it('询问路由：五谷不再生成全屏 chooser；其它 card-chosen/choice 不受影响；提示指向五谷区', () => {
    const ag = graceReq([pool[0]!], me);
    expect(chooserOptions(ag)).toBeUndefined();
    expect(askText(ag, me).text).toBe('请在五谷区选择一张亮出的牌');
    expect(askText(ag, me).tone).toBe('act');
    expect(askText(graceReq([pool[0]!], p1), me).text).toBe('等待 电脑1 从五谷丰登亮出的牌中选牌');
    // 其他从区域选一张牌继续原全屏面板
    const dismantlement: UiRequest = {
      kind: 'card-chosen', player: me,
      req: { target: p1, visible: [card(9, 'Crossbow', Suit.Club, 1, CardType.Equip)], handCount: 2, reason: 'dismantlement' },
    };
    const dOpts = chooserOptions(dismantlement)!;
    expect(dOpts.map((o) => o.label)).toEqual(['【诸葛连弩】♣A', '一张手牌']);
    expect(dOpts[0]!.sub).toBe('区域里的明牌');
    expect(dOpts[1]!.sub).toContain('暗牌');
    // 固政继续原面板、副标题区分
    const guzheng: UiRequest = {
      kind: 'card-chosen', player: me,
      req: { target: p1, visible: [pool[0]!], handCount: 0, reason: 'guzheng' },
    };
    expect(chooserOptions(guzheng)![0]!.sub).toBe('弃牌堆里此阶段弃置的手牌（固政）');
  });

  it('日志顺序：亮出一次全牌名 → 每次「选择了」公开 → 全员选完后才「获得了」→ 余牌 → Finished 无行', () => {
    const flush = (type: Notify, payload: unknown, viewer: Player) => logEntries(type, payload, { human: viewer }).map((e) => e.text);
    const lines: string[] = [];
    lines.push(...flush(Notify.CardsRevealed, { cards: pool, by: me, reason: 'amazing_grace' }, me));
    lines.push(...flush(Notify.AmazingGracePicked, { player: me, card: pool[2]! }, me));
    lines.push(...flush(Notify.AmazingGracePicked, { player: p1, card: pool[0]! }, me));
    lines.push(...flush(Notify.AmazingGracePicked, { player: p2, card: pool[4]! }, me));
    // 选择阶段绝不出现「获得」
    expect(lines.filter((l) => l.includes('获得'))).toEqual([]);
    expect(lines).toEqual([
      '五谷丰登亮出 5 张牌：【杀】♠A、【闪】♥2、【桃】♥3、【诸葛连弩】♣4、【决斗】♣5',
      '你 从五谷丰登亮出的牌中选择了【桃】♥3',
      '电脑1 从五谷丰登亮出的牌中选择了【杀】♠A',
      '电脑2 从五谷丰登亮出的牌中选择了【决斗】♣5',
    ]);
    // 统一发放：真实入手才写「获得了」，与其它来源同形；观察者为任意人都公开（来源 drawPile）
    const ob1 = flush(Notify.CardsObtained, { player: p1, cards: [pool[0]!], place: 'drawPile', reason: 7, skill: 'amazing_grace' }, me);
    const ob2 = flush(Notify.CardsObtained, { player: p1, cards: [pool[0]!], place: 'drawPile', reason: 7, skill: 'amazing_grace' }, p2);
    expect(ob1).toEqual(['电脑1 从五谷丰登亮出的牌中获得了【杀】♠A']);
    expect(ob2).toEqual(ob1);
    lines.push(...ob1);
    lines.push(...flush(Notify.PoolLeftover, { cards: [pool[1]!], by: me }, me));
    expect(lines.at(-1)).toBe('五谷丰登剩余的 1 张牌进入弃牌堆：【闪】♥2');
    expect(flush(Notify.AmazingGraceFinished, { by: me }, me)).toEqual([]);
    // 选中的牌不会通过别的通知被提前写成「获得」
    for (const l of lines.slice(0, 4)) expect(l).not.toContain('获得了');
  });
});
