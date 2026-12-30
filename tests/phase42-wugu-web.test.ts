import { describe, expect, it } from 'vitest';
import { CardType, Notify, Suit } from '../src/engine';
import type { Card, Player } from '../src/engine';
import type { CardView, GameEvent, ViewerState } from '../src/protocol';
import {
  buildGraceView,
  createGraceState,
  graceChoiceOptionForCard,
  graceSelectableOptionIds,
  markGracePicked,
  nextGraceState,
} from '../src/web/client/grace';
import { logEntries } from '../src/shared/log';

/** phase42 五谷丰登 → phase46 C2 迁移：公共展示纯状态改用 v2 events/grace 模块；服务端日志顺序保持原断言。 */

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
const viewCard = (c: Card): CardView => ({
  id: c.id,
  objectName: c.objectName,
  suit: c.suit as unknown as CardView['suit'],
  number: c.number,
  type: c.type as unknown as CardView['type'],
});
const views = pool.map(viewCard);
const state: ViewerState = {
  turnSeat: 0,
  players: [
    { seat: 0, name: '你', controller: 'human', generalId: null, kingdom: null, hp: 4, maxHp: 4, alive: true, dying: false, faceDown: false, chained: false, phase: 'play', handCount: 0, equips: [], judgeZone: [], buqu: [], role: null, isLord: false },
    { seat: 1, name: '电脑1', controller: 'ai', generalId: null, kingdom: null, hp: 4, maxHp: 4, alive: true, dying: false, faceDown: false, chained: false, phase: 'notActive', handCount: 0, equips: [], judgeZone: [], buqu: [], role: null, isLord: false },
    { seat: 2, name: '电脑2', controller: 'ai', generalId: null, kingdom: null, hp: 4, maxHp: 4, alive: true, dying: false, faceDown: false, chained: false, phase: 'notActive', handCount: 0, equips: [], judgeZone: [], buqu: [], role: null, isLord: false },
  ],
  hand: [],
};
const prompt = (visible: readonly CardView[], seat = 0) => ({
  kind: 'choose-card' as const,
  seat,
  targetSeat: 0,
  options: visible.map((cardView, index) => ({ optionId: `c${index}`, card: cardView })),
  handCount: 0,
  reason: 'amazing_grace',
  view: { banner: { text: '请在五谷区选择一张亮出的牌', tone: 'act' as const }, cancelAllowed: false, singleClick: false, panelTitle: '选一张牌' },
});

describe('phase42 五谷 Web · 纯状态投影（v2 events）', () => {
  it('亮出 → 全部 N 张展示未选；逐个已选原位标座位/名字；Finished/GameStart 清场', () => {
    let s = nextGraceState(undefined, { kind: 'cards-revealed', cards: views, reason: 'amazing_grace', state } as GameEvent);
    expect(s?.cards.map((c) => c.id)).toEqual([1, 2, 3, 4, 5]);
    expect(s?.taken.size).toBe(0);
    // 别的亮牌原因不进五谷态
    expect(nextGraceState(s, { kind: 'cards-revealed', cards: [views[0]!], reason: 'zaiqi', state } as GameEvent)).toBe(s);
    // 人类被问：剩余全部可点（optionId）
    let view = buildGraceView(s, prompt(views), 0, 'p1')!;
    expect(view.cards.map((c) => [c.card.id, c.takenBy, c.selectable, c.optionId])).toEqual([
      [1, undefined, true, 'c0'], [2, undefined, true, 'c1'], [3, undefined, true, 'c2'], [4, undefined, true, 'c3'], [5, undefined, true, 'c4'],
    ]);
    // 权威 picked：幂等；已选不能被第二人抢；非本次亮牌无效
    const picked = nextGraceState(s, { kind: 'grace-picked', seat: 0, card: viewCard(pool[2]!), state } as GameEvent);
    expect(picked).not.toBe(s);
    expect(s!.taken.size).toBe(0);
    expect(picked!.taken.get(3)).toEqual({ seat: 0, name: '你' });
    expect(markGracePicked(picked, 0, 3, '你')).toBe(picked);
    expect(markGracePicked(picked, 1, 3, '电脑1')).toBe(picked);
    expect(markGracePicked(picked, 1, 999)).toBe(picked);
    s = picked;
    // 另一人被问：已选桃原位标「你」，其余等待不可点；选项交集仍核对 grace.cards
    view = buildGraceView(s, prompt(views.filter((c) => c.id !== 3).concat(), 1), 0, 'a1')!;
    expect(view.cards).toHaveLength(5);
    expect(view.cards.find((c) => c.card.id === 3)).toMatchObject({ takenBy: { seat: 0, name: '你' }, selectable: false });
    expect(view.cards.filter((c) => c.takenBy === undefined).every((c) => c.selectable === false)).toBe(true);
    // AI 选走杀 → 原位标电脑1；仍保留全部 5 张
    s = nextGraceState(s, { kind: 'grace-picked', seat: 1, card: views[0]!, state } as GameEvent)!;
    expect([...s.taken.entries()].map(([id, who]) => [id, who.name])).toEqual([[3, '你'], [1, '电脑1']]);
    view = buildGraceView(s, undefined, 0)!;
    expect(view.cards.map((c) => c.takenBy?.name)).toEqual(['电脑1', undefined, '你', undefined, undefined]);
    s = nextGraceState(s, { kind: 'grace-picked', seat: 2, card: views[4]!, state } as GameEvent)!;
    expect(s.taken.get(5)).toEqual({ seat: 2, name: '电脑2' });
    // Finished / GameStart 清场
    expect(nextGraceState(s, { kind: 'grace-finished', state } as GameEvent)).toBeUndefined();
    expect(nextGraceState(s, { kind: 'game-started', state } as GameEvent)).toBeUndefined();
    expect(buildGraceView(undefined, prompt(views), 0)).toBeUndefined();
  });

  it('只有轮到人类本人的 amazing_grace 询问可选；已选/关闭后/他人/未知 option 均不可点；按牌 id 解析 optionId 只认交集', () => {
    let s = createGraceState(views);
    const promptMe = prompt(views, 0);
    expect([...graceSelectableOptionIds(s, promptMe, 0)]).toEqual(['c0', 'c1', 'c2', 'c3', 'c4']);
    expect([...graceSelectableOptionIds(s, prompt(views, 1), 0)]).toEqual([]);
    expect([...graceSelectableOptionIds(s, prompt([views[1]!], 0), 0)]).toEqual(['c0']);
    expect([...graceSelectableOptionIds(s, prompt(views, 0), 0, { requestId: 'p', optionId: 'c1', cardId: 2 })]).toEqual(['c0', 'c2', 'c3', 'c4']);
    expect(graceChoiceOptionForCard(s, promptMe, 0, 3)).toBe('c2');
    expect(graceChoiceOptionForCard(s, prompt([views[0]!], 0), 0, 2)).toBeUndefined();
    s = markGracePicked(s, 0, 3, '你')!;
    expect(graceChoiceOptionForCard(s, promptMe, 0, 3)).toBeUndefined();
    expect(graceChoiceOptionForCard(s, promptMe, 1, 1)).toBeUndefined();
    expect(graceChoiceOptionForCard(undefined, promptMe, 0, 1)).toBeUndefined();
    expect([...graceSelectableOptionIds(s, undefined, 0)]).toEqual([]);
    // 即使错形状询问仍含旧牌，已选不能再选；其余未选仍可选
    expect(graceChoiceOptionForCard(s, promptMe, 0, 3)).toBeUndefined();
    expect(graceChoiceOptionForCard(s, promptMe, 0, 1)).toBe('c0');
    // 非 amazing_grace 的 choose-card 不进五谷区
    expect(graceChoiceOptionForCard(s, { ...promptMe, reason: 'dismantlement' }, 0, 1)).toBeUndefined();
    expect([...graceSelectableOptionIds(s, { ...promptMe, reason: 'dismantlement' }, 0)]).toEqual([]);
  });

  it('日志顺序（服务端 shared/log 不变）：亮出一次全牌名 → 每次「选择了」公开 → 全员选完后才「获得了」→ 余牌 → Finished 无行', () => {
    const flush = (type: Notify, payload: unknown, viewer: Player) => logEntries(type, payload, { human: viewer }).map((e) => e.text);
    const lines: string[] = [];
    lines.push(...flush(Notify.CardsRevealed, { cards: pool, by: me, reason: 'amazing_grace' }, me));
    lines.push(...flush(Notify.AmazingGracePicked, { player: me, card: pool[2]! }, me));
    lines.push(...flush(Notify.AmazingGracePicked, { player: p1, card: pool[0]! }, me));
    lines.push(...flush(Notify.AmazingGracePicked, { player: p2, card: pool[4]! }, me));
    expect(lines.filter((l) => l.includes('获得'))).toEqual([]);
    expect(lines).toEqual([
      '五谷丰登亮出 5 张牌：【杀】♠A、【闪】♥2、【桃】♥3、【诸葛连弩】♣4、【决斗】♣5',
      '你 从五谷丰登亮出的牌中选择了【桃】♥3',
      '电脑1 从五谷丰登亮出的牌中选择了【杀】♠A',
      '电脑2 从五谷丰登亮出的牌中选择了【决斗】♣5',
    ]);
    const ob1 = flush(Notify.CardsObtained, { player: p1, cards: [pool[0]!], place: 'drawPile', reason: 7, skill: 'amazing_grace' }, me);
    const ob2 = flush(Notify.CardsObtained, { player: p1, cards: [pool[0]!], place: 'drawPile', reason: 7, skill: 'amazing_grace' }, p2);
    expect(ob1).toEqual(['电脑1 从五谷丰登亮出的牌中获得了【杀】♠A']);
    expect(ob2).toEqual(ob1);
    lines.push(...ob1);
    lines.push(...flush(Notify.PoolLeftover, { cards: [pool[1]!], by: me }, me));
    expect(lines.at(-1)).toBe('五谷丰登剩余的 1 张牌进入弃牌堆：【闪】♥2');
    expect(flush(Notify.AmazingGraceFinished, { by: me }, me)).toEqual([]);
    for (const l of lines.slice(0, 4)) expect(l).not.toContain('获得了');
  });
});
