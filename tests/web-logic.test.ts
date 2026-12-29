import { describe, expect, it } from 'vitest';
import { CardType, Notify, Suit } from '../src/engine';
import type { Card, CardCandidate, Player } from '../src/engine';
import { HUMAN_TIMEOUT_MS, askText, describeUse, narrowRequest } from '../src/web/request';
import type { UiRequest } from '../src/web/request';
import {
  canConfirmDiscard,
  canConfirmPlay,
  emptyDiscard,
  emptyPlay,
  pickCard,
  toggleDiscardCard,
  toggleTarget,
} from '../src/web/selection';
import {
  cardAnswer,
  chooserAnswer,
  chooserOptions,
  discardAnswer,
  playAnswer,
} from '../src/web/answer';

/**
 * `phase19` 的**纯逻辑**层：请求收窄、选择状态、应答组装。
 * 这三块刻意不碰 DOM，因此可以在 node 环境里直接单测——这是本 change 唯一的自动化验证。
 * 绘制与点击靠人工 + 两个 `?debug=` 入口。
 */

const card = (id: number, objectName = 'slash', type: CardType = CardType.Basic): Card =>
  ({ id, objectName, suit: Suit.Spade, number: 7, type }) as Card;

const player = (seat: number, name = `P${seat}`): Player => ({ seat, name }) as Player;

const candidate = (card: Card, targets: Player[] = [], minTargets?: number): CardCandidate => ({
  card,
  targets,
  ...(minTargets !== undefined ? { minTargets } : {}),
});

describe('请求收窄', () => {
  it('出牌询问', () => {
    const req = { candidates: [candidate(card(1), [player(1)])] };
    const narrowed = narrowRequest(Notify.UseCardAsked, { player: player(0), req });
    expect(narrowed?.kind).toBe('use-card');
  });

  it('要一张牌', () => {
    const req = { pattern: 'jink', prompt: 'x', candidates: [], method: 'response' };
    expect(narrowRequest(Notify.CardAsked, { player: player(0), req })?.kind).toBe('card');
  });

  it('从区域里选一张牌——与「要一张牌」是两个种类', () => {
    const req = { target: player(1), visible: [], handCount: 2, reason: 'x' };
    expect(narrowRequest(Notify.CardChosenAsked, { player: player(0), req })?.kind).toBe(
      'card-chosen',
    );
  });

  it('弃牌 / 二选一 / 选角色 / 技能发动', () => {
    expect(
      narrowRequest(Notify.DiscardAsked, { player: player(0), req: { count: 1, candidates: [] } })
        ?.kind,
    ).toBe('discard');
    expect(
      narrowRequest(Notify.ChoiceAsked, { player: player(0), req: { skill: 's', choices: ['a'] } })
        ?.kind,
    ).toBe('choice');
    expect(
      narrowRequest(Notify.PlayerChosenAsked, {
        player: player(0),
        candidates: [player(1)],
        reason: 'x',
      })?.kind,
    ).toBe('player-chosen');
    expect(
      narrowRequest(Notify.SkillInvokeAsked, { player: player(0), skill: 'hujia' })?.kind,
    ).toBe('skill-invoke');
  });

  it('负载形状对不上时不猜——返回 undefined', () => {
    // 种类对、但负载不是那个形状（比如有人换了负载）：宁可什么都不返回，也不要读崩
    expect(narrowRequest(Notify.UseCardAsked, { player: player(0), req: { nope: true } })).toBe(
      undefined,
    );
    expect(narrowRequest(Notify.SkillInvokeAsked, { player: player(0) })).toBe(undefined);
  });

  it('不是「要人应答」的通知一律 undefined', () => {
    expect(narrowRequest(Notify.CardUsed, { player: player(0), card: card(1) })).toBe(undefined);
    expect(narrowRequest(Notify.TurnStart, { player: player(0) })).toBe(undefined);
  });
});

describe('出牌的选择状态', () => {
  it('换一张牌会清空已选目标', () => {
    const target = player(1);
    const selected = toggleTarget(candidate(card(1), [target]), pickCard(emptyPlay, card(1)), target);
    expect(selected.targets).toHaveLength(1);

    const switched = pickCard(selected, card(2));
    expect(switched.card?.id).toBe(2);
    expect(switched.targets).toHaveLength(0);
  });

  it('点同一个目标两下是取消', () => {
    const target = player(1);
    const once = toggleTarget(candidate(card(1), [target]), pickCard(emptyPlay, card(1)), target);
    const twice = toggleTarget(candidate(card(1), [target]), once, target);
    expect(twice.targets).toHaveLength(0);
  });

  it('不在候选目标里的点不动（界面不自己算规则）', () => {
    const candidateCard = candidate(card(1), [player(1)]);
    const selection = pickCard(emptyPlay, card(1));
    expect(toggleTarget(candidateCard, selection, player(2)).targets).toHaveLength(0);
  });

  it('认座位不认对象：同一个座位的另一个 Player 实例也算同一个目标', () => {
    // 界面手上的 `Player` 未必与候选里那个是**同一个对象**；拿对象同一性比会静默失效
    // ——点上去没反应，而且不报错
    const candidateCard = candidate(card(1), [player(1, '甲')]);
    const selection = pickCard(emptyPlay, card(1));
    const other = player(1, '甲');

    expect(toggleTarget(candidateCard, selection, other).targets).toHaveLength(1);
  });

  it('没选牌时不能确定；选了牌、但那张牌需要目标而没选，也不能确定', () => {
    const candidateCard = candidate(card(1), [player(1)]);
    expect(canConfirmPlay(candidateCard, emptyPlay)).toBe(false);

    const picked = pickCard(emptyPlay, card(1));
    expect(canConfirmPlay(candidateCard, picked)).toBe(false);

    expect(canConfirmPlay(candidateCard, toggleTarget(candidateCard, picked, player(1)))).toBe(true);
  });

  it('多目标牌按最少目标数校验：借刀只选一个目标不得确定，选满两个才行', () => {
    const me = player(0, '你');
    const opponent = player(1, '电脑1');
    const collateral = candidate(card(30, 'collateral', CardType.Trick), [opponent, me], 2);
    const picked = pickCard(emptyPlay, collateral.card);
    // 只选了对手（一个目标）：不能确定——否则引擎 onUse 见不足两目标会空放
    const one = toggleTarget(collateral, picked, opponent);
    expect(one.targets).toHaveLength(1);
    expect(canConfirmPlay(collateral, one)).toBe(false);
    // 再选自己（看板作为第二目标）后可以确定
    const two = toggleTarget(collateral, one, me);
    expect(two.targets).toHaveLength(2);
    expect(canConfirmPlay(collateral, two)).toBe(true);
    // 单目标牌与未声明 minTargets 的候选保持原行为
    const slash = candidate(card(31, 'slash'), [opponent]);
    expect(canConfirmPlay(slash, toggleTarget(slash, pickCard(emptyPlay, slash.card), opponent))).toBe(true);
  });

  it('目标固定的牌选了就能确定（它的目标由牌型自己填）', () => {
    const fixed = candidate(card(1, 'Crossbow', CardType.Equip));
    expect(canConfirmPlay(fixed, pickCard(emptyPlay, card(1, 'Crossbow', CardType.Equip)))).toBe(
      true,
    );
  });
});

describe('弃牌的选择状态', () => {
  const candidates = [card(1), card(2), card(3)];

  it('点两下是取消', () => {
    const once = toggleDiscardCard(candidates, emptyDiscard, candidates[0]!);
    expect(once.cards).toHaveLength(1);
    expect(toggleDiscardCard(candidates, once, candidates[0]!).cards).toHaveLength(0);
  });

  it('不在候选里的点不动', () => {
    expect(toggleDiscardCard(candidates, emptyDiscard, card(99)).cards).toHaveLength(0);
  });

  it('张数必须恰好', () => {
    const one = toggleDiscardCard(candidates, emptyDiscard, candidates[0]!);
    expect(canConfirmDiscard(one, 1)).toBe(true);
    expect(canConfirmDiscard(one, 2)).toBe(false);

    const two = toggleDiscardCard(candidates, one, candidates[1]!);
    expect(canConfirmDiscard(two, 2)).toBe(true);
  });
});

describe('应答组装', () => {
  it('出牌：没选够就返回 null（不要拿它去应答）', () => {
    const candidateCard = candidate(card(1), [player(1)]);
    expect(playAnswer(candidateCard, emptyPlay)).toBeNull();
    expect(playAnswer(undefined, emptyPlay)).toBeNull();
  });

  it('出牌：交回的是**候选自己的目标**，不是界面另算的', () => {
    const target = player(1);
    const candidateCard = candidate(card(1), [target]);
    const selection = toggleTarget(candidateCard, pickCard(emptyPlay, card(1)), target);

    const answer = playAnswer(candidateCard, selection);

    expect(answer?.card.id).toBe(1);
    expect(answer?.targets).toEqual([target]);
    expect(answer?.targets).not.toBe(candidateCard.targets); // 副本
  });

  it('要一张牌：没选就是放弃（放弃是合法应答）', () => {
    expect(cardAnswer(emptyPlay)).toBeNull();
    expect(cardAnswer(pickCard(emptyPlay, card(1)))?.id).toBe(1);
  });

  it('弃牌：张数不对就不算成', () => {
    const candidates = [card(1), card(2)];
    const one = toggleDiscardCard(candidates, emptyDiscard, candidates[0]!);

    expect(discardAnswer(one, 2)).toBeNull();
    expect(discardAnswer(one, 1)?.map((each) => each.id)).toEqual([1]);
  });
});

describe('选择面板（候选不在手牌里的两类）', () => {
  const chosen = (visible: Card[], handCount: number): UiRequest => ({
    kind: 'card-chosen',
    player: player(0),
    req: { target: player(1), visible, handCount, reason: 'x' },
  });

  it('「从区域里选一张牌」：明牌逐张列出，每一项点下去就是那张牌', () => {
    const visible = [card(7, 'Crossbow', CardType.Equip), card(8, 'indulgence', CardType.Trick)];
    const request = chosen(visible, 0);

    const options = chooserOptions(request);

    expect(options).toHaveLength(2);
    expect(chooserAnswer(request, 0)).toBe(visible[0]);
    expect(chooserAnswer(request, 1)).toBe(visible[1]);
  });

  it('目标还有暗牌时多给一格「要一张手牌」，它对应 null', () => {
    const request = chosen([card(7, 'Crossbow', CardType.Equip)], 3);

    const options = chooserOptions(request);

    expect(options).toHaveLength(2);
    expect(options?.[1]?.label).toBe('一张手牌');
    // `null` = 「要一张手牌」，由引擎从目标手牌里随机取——**不能传 undefined**
    expect(chooserAnswer(request, 1)).toBeNull();
  });

  it('目标区域全空且没有暗牌时只有零个选项（引擎不会这么问，但别崩）', () => {
    expect(chooserOptions(chosen([], 0))).toEqual([]);
  });

  it('选将：候选是拼音 key，面板上要显示**中文名与势力体力**', () => {
    const request: UiRequest = {
      kind: 'choice',
      player: player(0),
      req: { skill: 'general-selection', choices: ['caocao', 'liubei'] },
    };

    const options = chooserOptions(request);

    // 光给 `caocao` 这种 key 人看不懂——翻成牌面
    expect(options?.[0]?.label).toBe('曹操');
    expect(options?.[0]?.sub).toContain('魏');
    expect(options?.[0]?.image).toContain('caocao');
    // 应答仍然是**引擎要的 key**，不是中文名
    expect(chooserAnswer(request, 1)).toBe('liubei');
  });

  it('别的二选一照原样显示，不查武将表', () => {
    const request: UiRequest = {
      kind: 'choice',
      player: player(0),
      req: { skill: 'something-else', choices: ['甲', '乙'] },
    };

    expect(chooserOptions(request)?.map((each) => each.label)).toEqual(['甲', '乙']);
  });

  it('选将候选里有查不到的 key 时退回原样，不崩', () => {
    const request: UiRequest = {
      kind: 'choice',
      player: player(0),
      req: { skill: 'general-selection', choices: ['caocao', 'not_a_general'] },
    };

    expect(chooserOptions(request)?.map((each) => each.label)).toEqual(['曹操', 'not_a_general']);
  });

  it('不是这两类就不开面板', () => {
    const request: UiRequest = {
      kind: 'discard',
      player: player(0),
      req: { count: 1, candidates: [] },
    };
    expect(chooserOptions(request)).toBeUndefined();
  });
});

describe('提示文案（askText）', () => {
  const me = player(0, '你');
  const ai = player(1, '电脑1');

  it('轮到人类出牌：act + 倒计时', () => {
    const banner = askText({ kind: 'use-card', player: me, req: { candidates: [] } as never }, me);
    expect(banner.tone).toBe('act');
    expect(banner.countdownMs).toBe(HUMAN_TIMEOUT_MS);
    expect(banner.text).toContain('轮到你出牌');
  });

  it('等待电脑出牌：wait、无倒计时', () => {
    const banner = askText({ kind: 'use-card', player: ai, req: { candidates: [] } as never }, me);
    expect(banner.tone).toBe('wait');
    expect(banner.countdownMs).toBeUndefined();
    expect(banner.text).toContain('电脑1');
  });

  it('要一张【闪】：牌名翻成中文，并写出谁要的', () => {
    const banner = askText(
      {
        kind: 'card',
        player: me,
        req: {
          pattern: 'jink',
          prompt: 'slash-jink',
          candidates: [],
          method: 'response',
          from: ai,
        } as never,
      },
      me,
    );
    expect(banner.text).toContain('电脑1');
    expect(banner.text).toContain('【闪】');
  });

  it('濒死求桃是 danger', () => {
    const banner = askText(
      {
        kind: 'card',
        player: me,
        req: {
          pattern: 'peach',
          prompt: 'dying-peach',
          candidates: [],
          method: 'use',
          context: { kind: 'rescue', target: ai },
        } as never,
      },
      me,
    );
    expect(banner.tone).toBe('danger');
    expect(banner.text).toContain('【桃】');
  });

  it('弃牌询问写明张数', () => {
    const banner = askText({ kind: 'discard', player: me, req: { count: 2, candidates: [] } }, me);
    expect(banner.text).toContain('2');
  });

  it('未知表达式回退原文', () => {
    const banner = askText(
      {
        kind: 'card',
        player: me,
        req: { pattern: '.|red', prompt: 'x', candidates: [], method: 'response' } as never,
      },
      me,
    );
    expect(banner.text).toContain('.|red');
  });
});

describe('提示文案：其余四类询问', () => {
  const me = player(0, '你');
  const ai = player(1, '电脑1');

  it('二选一：人类 act / 电脑 wait', () => {
    const mine = askText({ kind: 'choice', player: me, req: { skill: 'x', choices: ['a'] } }, me);
    const theirs = askText({ kind: 'choice', player: ai, req: { skill: 'x', choices: ['a'] } }, me);
    expect(mine.tone).toBe('act');
    expect(theirs.tone).toBe('wait');
    expect(theirs.text).toContain('电脑1');
  });

  it('选角色：写出原因', () => {
    const banner = askText(
      { kind: 'player-chosen', player: me, candidates: [], reason: '麒麟弓' },
      me,
    );
    expect(banner.text).toContain('麒麟弓');
  });

  it('从区域选牌：写出目标', () => {
    const banner = askText(
      { kind: 'card-chosen', player: me, req: { target: ai, visible: [], handCount: 2 } as never },
      me,
    );
    expect(banner.text).toContain('电脑1');
  });

  it('技能询问：技能名翻成中文', () => {
    const banner = askText({ kind: 'skill-invoke', player: me, skill: 'hujia' }, me);
    expect(banner.text).toContain('护驾');
  });
});

describe('「谁对谁」文案（describeUse）', () => {
  const a = player(0, 'A');
  const b = player(1, 'B');
  const c = player(2, 'C');

  it('目标是自己时不写「对」', () => {
    expect(describeUse(a, [a])).toBe('A');
    expect(describeUse(a, [])).toBe('A');
  });

  it('多目标里剔除自己', () => {
    expect(describeUse(a, [a, b, c])).toBe('A 对 B、C');
  });

  it('别人的目标照常写', () => {
    expect(describeUse(a, [b])).toBe('A 对 B');
  });

  it('认座位不认对象：换了实例也能认出自己', () => {
    expect(describeUse(a, [player(0, 'A')])).toBe('A');
  });
});
