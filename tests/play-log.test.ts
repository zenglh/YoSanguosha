import { describe, expect, it } from 'vitest';
import { AiAgent } from '../src/ai/ai-agent';
import { CardType, DamageNature, MoveReason, Notify, Player, Role, Room, Suit, startSession } from '../src/engine';
import type { Card, Presenter } from '../src/engine';
import { formatLog, logEntries } from '../src/shared/log';
import type { LogEntry } from '../src/shared/log';
import { cardLabel, choiceLabel, patternLabel, rankLabel, skillLabel } from '../src/shared/names';

/**
 * 严格出牌日志的格式单测（phase23）：纯函数、不碰 DOM。
 * 覆盖：花色点数、伤害来源与属性、判定各 reason、弃牌、回复、濒死、死亡、技能、
 * 摸牌/暗手牌脱敏、隐藏信息不泄露、终局顺序。
 */

const P = (
  seat: number,
  name: string,
  extra: Partial<{ role: Role; generalId: string; hp: number; maxHp: number; skills: { name: string }[] }> = {},
): Player =>
  ({
    seat,
    name,
    role: extra.role,
    generalId: extra.generalId ?? '',
    hp: extra.hp ?? 4,
    maxHp: extra.maxHp ?? 4,
    skills: extra.skills ?? [],
  }) as unknown as Player;

const C = (
  objectName: string,
  suit: Suit,
  number: number,
  id = 1,
  extra: Partial<Pick<Card, 'type' | 'subcards'>> = {},
): Card =>
  ({
    id,
    objectName,
    suit,
    number,
    type: extra.type ?? CardType.Basic,
    ...(extra.subcards ? { subcards: extra.subcards } : {}),
  }) as Card;

const V = (objectName: string, id = -1, subcards: number[] = []): Card =>
  C(objectName, Suit.NoSuit, 0, id, { subcards });

const text = (type: Notify, payload: unknown, viewer = {}): string =>
  formatLog(logEntries(type, payload, viewer));

const rawKeys =
  /\b(slash|jink|peach|nullification|Crossbow|EightDiagram|KylinBow|IceSword|Axe|Spear|DoubleSword|Halberd|QinggangSword|RenwangShield|Blade|huangtian|hujia|jijiang|jiuyuan|caocao|zhangfei|zhangjiao|lvbu)\b/;

describe('牌名与花色点数', () => {
  it('中文牌名 + 花色点数：♠7 / ♥Q / ♦A / ♣K', () => {
    expect(cardLabel(C('slash', Suit.Spade, 7))).toBe('【杀】♠7');
    expect(cardLabel(C('jink', Suit.Heart, 12))).toBe('【闪】♥Q');
    expect(cardLabel(C('peach', Suit.Diamond, 1))).toBe('【桃】♦A');
    expect(cardLabel(C('Crossbow', Suit.Club, 13, 1, { type: CardType.Equip }))).toBe('【诸葛连弩】♣K');
    expect(rankLabel(11)).toBe('J');
    expect(rankLabel(10)).toBe('10');
  });

  it('虚拟牌只写牌名（聚合花色点数没有牌面意义）', () => {
    expect(cardLabel(V('jink', -9))).toBe('【闪】');
    expect(cardLabel(V('slash', -3))).toBe('【杀】');
  });

  it('技能名与二选一选项是中文，不是拼音/英文键', () => {
    expect(skillLabel('hujia')).toBe('护驾');
    expect(skillLabel('KylinBow')).toBe('麒麟弓');
    expect(skillLabel('EightDiagram')).toBe('八卦阵');
    expect(skillLabel('Spear')).toBe('丈八蛇矛');
    expect(choiceLabel('DoubleSword', 'draw')).toBe('令对方（雌雄双股剑使用者）摸一张牌');
    expect(choiceLabel('DoubleSword', 'discard')).toBe('弃置自己一张手牌');
    expect(choiceLabel('KylinBow', 'offensiveHorse')).toBe('弃置进攻马');
    expect(choiceLabel('KylinBow', 'defensiveHorse')).toBe('弃置防御马');
    expect(choiceLabel('unknown', 'x')).toBe('x');
  });

  it('表达式：多个牌名写成【闪】或【闪电】，复杂表达式带原文兜底', () => {
    expect(patternLabel('jink')).toBe('【闪】');
    expect(patternLabel('jink,lightning')).toBe('【闪】或【闪电】');
    expect(patternLabel('.|red')).toContain('.|red');
  });
});

describe('开局信息', () => {
  it('种子、先手、身份、武将中文名、体力、已实装技能或白板；不出现拼音键', () => {
    const lord = P(0, '你', {
      role: Role.Lord,
      generalId: 'caocao',
      hp: 5,
      maxHp: 5,
      skills: [{ name: 'hujia' }],
    });
    const rebel = P(1, '电脑1', { role: Role.Rebel, generalId: 'lvbu', hp: 4, maxHp: 4 });
    const out = text(Notify.GameStart, { players: [lord, rebel], seed: 42, first: lord });
    expect(out).toContain('—— 开局 · 种子 42 · 1v1 ——');
    expect(out).toContain('先手：你（主公）');
    expect(out).toContain('你：主公 · 曹操（体力 5/5）· 已实装技能：护驾');
    expect(out).toContain('电脑1：反贼 · 吕布（体力 4/4）· 无已实装武将技能（白板）');
    expect(out).not.toMatch(rawKeys);
  });
});

describe('摸牌脱敏', () => {
  const cards = [C('slash', Suit.Spade, 7, 1), C('jink', Suit.Heart, 2, 2)];
  const human = P(0, '你');
  const ai = P(1, '电脑1');

  it('AI 摸牌只报张数，不泄露任何牌名或花色', () => {
    const out = text(Notify.CardsDrawn, { player: ai, cards }, { human });
    expect(out).toBe('电脑1 摸了 2 张牌');
    expect(out).not.toContain('杀');
    expect(out).not.toContain('闪');
    expect(out).not.toMatch(/[♠♣♥♦]/);
  });

  it('本人摸牌可报牌名与花色点数', () => {
    const entries = logEntries(Notify.CardsDrawn, { player: human, cards }, { human });
    expect(entries).toHaveLength(1);
    expect(entries[0]?.kind).toBe('private');
    expect(entries[0]?.text).toBe('你 摸了 2 张牌：【杀】♠7、【闪】♥2');
  });

  it('没有观察者时对任何人（包括 0 号位）都只报张数', () => {
    const out = text(Notify.CardsDrawn, { player: human, cards });
    expect(out).toBe('你 摸了 2 张牌');
    expect(out).not.toContain('杀');
  });
});

describe('使用 / 响应 / 无懈', () => {
  const p0 = P(0, 'P0');
  const p1 = P(1, 'P1');

  it('使用实体牌：中文牌名 + 花色点数 + 来源 + 目标', () => {
    const out = text(Notify.CardUsed, { player: p0, targets: [p1], card: C('slash', Suit.Spade, 7) });
    expect(out).toBe('P0 对 P1 使用了【杀】♠7');
  });

  it('只指向自己的牌不写「对」', () => {
    const out = text(Notify.CardUsed, { player: p0, targets: [p0], card: C('peach', Suit.Heart, 3) });
    expect(out).toBe('P0 使用了【桃】♥3');
  });

  it('无懈可击本身的使用（随后有专门的抵消行）', () => {
    const out = text(Notify.CardUsed, { player: p0, targets: [], card: C('nullification', Suit.Spade, 11) });
    expect(out).toBe('P0 使用了【无懈可击】♠J');
  });

  it('借刀杀人写出被借的刀与挨打的人', () => {
    const out = text(Notify.CardUsed, {
      player: p0,
      targets: [p1],
      card: C('collateral', Suit.Club, 12),
      collateralVictim: p0,
    });
    expect(out).toBe('P0 对 P1 使用了【借刀杀人】♣Q（借 P1 的刀，令其对 P0 使用【杀】）');
  });

  it('丈八蛇矛转化的虚拟【杀】写出子牌', () => {
    const sub1 = C('peach', Suit.Heart, 7, 21);
    const sub2 = C('slash', Suit.Club, 3, 22);
    const virtual = V('slash', -5, [21, 22]);
    const out = text(Notify.CardUsed, { player: p0, targets: [p1], card: virtual, subcards: [sub1, sub2] });
    expect(out).toContain('使用了【杀】（丈八蛇矛转化：由 【桃】♥7、【杀】♣3）');
  });

  it('打出【闪】：写花色点数与所响应的牌', () => {
    // 真实引擎负载：`against` 是被响应的那张牌本身（Card），使用者另在 `from`
    const out = text(Notify.CardResponded, {
      player: p1,
      card: C('jink', Suit.Heart, 12),
      from: p0,
      against: C('slash', Suit.Spade, 7, 3),
    });
    expect(out).toBe('P1 打出了【闪】♥Q（响应 P0 的【杀】♠7）');
  });

  it('护驾提供的【闪】写清提供者与技能', () => {
    const out = text(Notify.CardResponded, {
      player: p0,
      card: C('jink', Suit.Heart, 2),
      from: p1,
      against: C('slash', Suit.Spade, 8, 4),
      providedBy: p1,
      skill: 'hujia',
    });
    expect(out).toContain('P0 打出了【闪】♥2（由 P1 通过【护驾】提供，视为 P0 打出）');
    expect(out).toContain('（响应 P1 的【杀】♠8）');
    expect(out).not.toMatch(rawKeys);
  });

  it('八卦阵视为打出了【闪】，与真闪区分开', () => {
    const out = text(Notify.CardResponded, {
      player: p0,
      card: V('jink', -9),
      from: p1,
      against: C('slash', Suit.Club, 9, 6),
      skill: 'EightDiagram',
    });
    expect(out).toBe('P0 的【八卦阵】判定成功，视为打出了【闪】（响应 P1 的【杀】♣9）');
  });

  it('丈八蛇矛响应的虚拟【杀】写子牌', () => {
    const out = text(Notify.CardResponded, {
      player: p0,
      card: V('slash', -4, [1, 2]),
      from: p1,
      against: C('duel', Suit.Spade, 1, 5, { type: CardType.Trick }),
      skill: 'Spear',
      subcards: [C('slash', Suit.Spade, 7, 1), C('jink', Suit.Heart, 2, 2)],
    });
    expect(out).toContain('P0 发动【丈八蛇矛】，将 【杀】♠7、【闪】♥2 当作【杀】打出');
    expect(out).toContain('（响应 P1 的【决斗】♠A）');
  });

  it('无懈可击抵消了哪张牌对谁的效果', () => {
    const out = text(Notify.Nullified, {
      by: p0,
      card: C('nullification', Suit.Spade, 11),
      against: { from: p1, to: p0, card: C('collateral', Suit.Club, 12, 9, { type: CardType.Trick }) },
    });
    expect(out).toBe('P0 使用【无懈可击】♠J，抵消了 P1 使用的【借刀杀人】♣Q 对 P0 的效果');
  });

  it('反无懈：抵消对象是刚打出的那张【无懈可击】', () => {
    const out = text(Notify.Nullified, {
      by: p1,
      card: C('nullification', Suit.Heart, 12),
      against: { from: p0, to: p0, card: C('nullification', Suit.Spade, 11) },
    });
    expect(out).toBe('P1 使用【无懈可击】♥Q，抵消了 P0 的【无懈可击】♠J 的效果');
  });
});

describe('伤害 / 回复 / 濒死 / 死亡', () => {
  const p0 = P(0, 'P0');
  const p1 = P(1, 'P1');

  it('伤害写来源、来源牌、属性与体力变化', () => {
    const out = text(Notify.DamageTaken, {
      to: p1,
      from: p0,
      amount: 1,
      nature: DamageNature.Normal,
      card: C('slash', Suit.Diamond, 8),
      hpBefore: 4,
      hpAfter: 3,
    });
    expect(out).toBe('P0 的【杀】♦8 → P1 受到 1 点普通伤害（体力 4 → 3）');
  });

  it('火焰 / 雷电属性分别写出', () => {
    const fire = text(Notify.DamageTaken, {
      to: p1,
      from: p0,
      amount: 1,
      nature: DamageNature.Fire,
      card: C('fire_slash', Suit.Heart, 4),
      hpBefore: 4,
      hpAfter: 3,
    });
    expect(fire).toContain('1 点火焰伤害');
    const thunder = text(Notify.DamageTaken, {
      to: p1,
      amount: 3,
      nature: DamageNature.Thunder,
      card: C('lightning', Suit.Spade, 1, 9, { type: CardType.Trick }),
      hpBefore: 3,
      hpAfter: 0,
    });
    expect(thunder).toBe('【闪电】♠A → P1 受到 3 点雷电伤害（体力 3 → 0）');
  });

  it('被防止的伤害有单独一行', () => {
    const out = text(Notify.DamagePrevented, {
      to: p1,
      from: p0,
      amount: 1,
      nature: DamageNature.Normal,
      card: C('slash', Suit.Spade, 7),
    });
    expect(out).toBe('P0 的【杀】♠7 对 P1 的 1 点普通伤害被防止');
  });

  it('回复体力写回复量、前后体力与来源', () => {
    expect(
      text(Notify.HpRecovered, { player: p1, amount: 1, requested: 1, hpBefore: 2, hpAfter: 3, source: 'peach' }),
    ).toBe('P1 回复 1 点体力（体力 2 → 3），来源：【桃】');
    expect(
      text(Notify.HpRecovered, { player: p1, amount: 1, requested: 1, hpBefore: 3, hpAfter: 4, source: 'jiuyuan' }),
    ).toContain('来源：【救援】');
    expect(
      text(Notify.HpRecovered, { player: p1, amount: 1, requested: 1, hpBefore: 3, hpAfter: 4, source: 'god_salvation' }),
    ).toContain('来源：【桃园结义】');
    expect(
      text(Notify.HpRecovered, { player: p1, amount: 1, requested: 2, hpBefore: 4, hpAfter: 5 }),
    ).toContain('超出上限的部分无效');
  });

  it('濒死与脱离濒死', () => {
    expect(text(Notify.DyingEntered, { who: p1, hp: -1, needed: 2 })).toBe(
      '⚠ P1 进入濒死状态（体力 -1，还差 2 点体力）',
    );
    expect(text(Notify.DyingResolved, { who: p1, hp: 1 })).toBe('P1 脱离濒死状态（体力 1）');
  });

  it('死亡：阵亡与身份揭示、死因、遗牌清单（分区域）', () => {
    const entries = logEntries(Notify.Died, {
      player: p1,
      role: Role.Rebel,
      killer: p0,
      damage: {
        from: p0,
        to: p1,
        damage: 1,
        nature: DamageNature.Normal,
        card: C('slash', Suit.Spade, 10),
        chain: false,
      },
      thrownCards: [
        { card: C('slash', Suit.Club, 7), place: 'hand' },
        { card: C('Crossbow', Suit.Club, 1, 2, { type: CardType.Equip }), place: 'equip' },
        { card: C('indulgence', Suit.Heart, 6, 3, { type: CardType.Trick }), place: 'delayedTrick' },
      ],
    });
    expect(entries).toHaveLength(3);
    expect(entries.every((entry) => entry.kind === 'death')).toBe(true);
    expect(entries[0]?.text).toBe('☠ P1 阵亡 · 身份：反贼');
    expect(entries[1]?.text).toBe('死因：被 P0 的【杀】♠10 击杀（1 点普通伤害）');
    expect(entries[2]?.text).toBe('遗牌进入弃牌堆：手牌：【杀】♣7；装备区：【诸葛连弩】♣A；判定区：【乐不思蜀】♥6');
  });

  it('无来源的雷电死亡写清是闪电；无遗牌写「无」', () => {
    const entries = logEntries(Notify.Died, {
      player: p1,
      role: Role.Lord,
      damage: {
        to: p1,
        damage: 3,
        nature: DamageNature.Thunder,
        card: C('lightning', Suit.Spade, 1, 9, { type: CardType.Trick }),
        chain: false,
      },
      thrownCards: [],
    });
    expect(entries[0]?.text).toContain('身份：主公');
    expect(entries[1]?.text).toContain('因【闪电】♠A受到 3 点雷电伤害而阵亡');
    expect(entries[2]?.text).toBe('遗牌：无');
  });
});

describe('判定：原因、判定牌与按 reason 的结论', () => {
  const p1 = P(1, 'P1');
  const judge = (reason: string, card: Card, good: boolean, pattern: string) =>
    text(Notify.JudgeFinished, { who: p1, reason, card, good, pattern });

  it('闪电：黑桃 2~9 命中，否则未命中并传递', () => {
    const hit = judge('lightning', C('slash', Suit.Spade, 5), false, '.|spade|2~9');
    expect(hit).toContain('判定 · P1 · 闪电');
    expect(hit).toContain('判定牌 【杀】♠5');
    expect(hit).toContain('命中（黑桃 2~9），闪电落下造成 3 点雷电伤害');
    const miss = judge('lightning', C('peach', Suit.Heart, 5), true, '.|spade|2~9');
    expect(miss).toContain('未命中（不是黑桃 2~9），闪电传给下家');
  });

  it('乐不思蜀：红桃不生效，非红桃生效并跳过出牌阶段', () => {
    const safe = judge('indulgence', C('peach', Suit.Heart, 3), true, '.|heart');
    expect(safe).toContain('判定 · P1 · 乐不思蜀');
    expect(safe).toContain('判定牌为红桃，乐不思蜀不生效（不跳过出牌阶段）');
    const skip = judge('indulgence', C('slash', Suit.Spade, 3), false, '.|heart');
    expect(skip).toContain('判定牌不是红桃，乐不思蜀生效（跳过出牌阶段）');
  });

  it('八卦阵：红色成功视为【闪】，黑色失败', () => {
    const ok = judge('EightDiagram', C('jink', Suit.Diamond, 6), true, '.|red');
    expect(ok).toContain('判定 · P1 · 八卦阵');
    expect(ok).toContain('判定牌 【闪】♦6');
    expect(ok).toContain('红色，八卦阵判定成功，视为打出了【闪】');
    const fail = judge('EightDiagram', C('slash', Suit.Club, 6), false, '.|red');
    expect(fail).toContain('黑色，八卦阵判定失败，未能提供【闪】');
  });

  it('未知原因回退为成功/失败 + 表达式', () => {
    const out = judge('probe', C('slash', Suit.Club, 4), true, '.|club');
    expect(out).toContain('成功（表达式 .|club）');
  });
});

describe('弃牌：牌名、花色点数、原区域与令其弃牌者', () => {
  const p0 = P(0, 'P0');
  const p1 = P(1, 'P1');

  it('自己的弃牌阶段：逐张写牌名与区域', () => {
    const out = text(Notify.CardsDiscarded, {
      player: p0,
      cards: [C('slash', Suit.Spade, 7), C('jink', Suit.Heart, 2)],
      places: ['hand', 'hand'],
      reason: MoveReason.Discard,
    });
    expect(out).toBe('P0 弃置了 手牌【杀】♠7、手牌【闪】♥2');
  });

  it('过河拆桥：写清是谁弃置了谁的哪张牌', () => {
    const out = text(Notify.CardsDiscarded, {
      player: p1,
      cards: [C('EightDiagram', Suit.Spade, 2, 5, { type: CardType.Equip })],
      places: ['equip'],
      reason: MoveReason.Dismantle,
      by: p0,
    });
    expect(out).toBe('P0 弃置了 P1 的 装备区【八卦阵】♠2（过河拆桥）');
  });

  it('技能令其弃牌：写出技能名（雌雄双股剑 / 贯石斧）', () => {
    const out = text(Notify.CardsDiscarded, {
      player: p1,
      cards: [C('slash', Suit.Spade, 7)],
      places: ['hand'],
      reason: MoveReason.Discard,
      by: p0,
      skill: 'DoubleSword',
    });
    expect(out).toBe('P0 弃置了 P1 的 手牌【杀】♠7（雌雄双股剑）');
    const own = text(Notify.CardsDiscarded, {
      player: p0,
      cards: [C('Crossbow', Suit.Club, 1, 8, { type: CardType.Equip })],
      places: ['equip'],
      reason: MoveReason.Discard,
      by: p0,
      skill: 'Axe',
    });
    expect(own).toBe('P0 弃置了 装备区【诸葛连弩】♣A（贯石斧）');
  });
});

describe('牌的获得与去向', () => {
  const p0 = P(0, 'P0');
  const p1 = P(1, 'P1');
  const viewer = P(2, '你');

  it('顺手牵羊拿走暗手牌：非当事观察者只看到「一张手牌」', () => {
    const out = text(
      Notify.CardsObtained,
      { player: p0, cards: [C('slash', Suit.Spade, 7)], from: p1, place: 'hand', reason: MoveReason.Extraction },
      { human: viewer },
    );
    expect(out).toBe('P0 获得了 P1 的 一张手牌（顺手牵羊）');
    expect(out).not.toContain('杀');
    expect(out).not.toContain('♠');
  });

  it('获得者本人或原主（人类）看得到牌名', () => {
    const payload = { player: p0, cards: [C('slash', Suit.Spade, 7)], from: p1, place: 'hand', reason: MoveReason.Extraction };
    expect(text(Notify.CardsObtained, payload, { human: p0 })).toContain('手牌【杀】♠7');
    expect(text(Notify.CardsObtained, payload, { human: p1 })).toContain('手牌【杀】♠7');
  });

  it('装备区的牌是公开的：顺手拿走谁的什么装备都写清', () => {
    const out = text(
      Notify.CardsObtained,
      {
        player: p0,
        cards: [C('EightDiagram', Suit.Spade, 2, 5, { type: CardType.Equip })],
        from: p1,
        place: 'equip',
        reason: MoveReason.Extraction,
      },
      { human: viewer },
    );
    expect(out).toBe('P0 获得了 P1 的 装备区【八卦阵】♠2（顺手牵羊）');
  });

  it('五谷丰登：亮牌池、每人取得了哪张、剩余进弃牌堆', () => {
    const pool = [C('slash', Suit.Spade, 7, 1), C('jink', Suit.Heart, 2, 2)];
    expect(text(Notify.CardsRevealed, { cards: pool, by: p0, reason: 'amazing_grace' })).toBe(
      '五谷丰登亮出 2 张牌：【杀】♠7、【闪】♥2',
    );
    expect(
      text(Notify.CardsObtained, {
        player: p1,
        cards: [pool[1]],
        place: 'drawPile',
        reason: MoveReason.GetCard,
        skill: 'amazing_grace',
      }),
    ).toBe('P1 从五谷丰登亮出的牌中获得了【闪】♥2');
    expect(text(Notify.PoolLeftover, { cards: [pool[0]] })).toBe('五谷丰登剩余的 1 张牌进入弃牌堆：【杀】♠7');
  });

  it('黄天交牌：明牌公开（G3-01）——第三方/受益者/给牌者任何观察者都见牌名', () => {
    const payload = {
      player: p0,
      cards: [C('jink', Suit.Heart, 2)],
      from: p1,
      place: 'hand',
      reason: MoveReason.Give,
      skill: 'huangtian',
    };
    const third = text(Notify.CardsObtained, payload, { human: viewer });
    expect(third).toBe('P1 发动【黄天】，将手牌【闪】♥2 交给了 P0');
    expect(third).toContain('闪');
    expect(text(Notify.CardsObtained, payload, { human: p0 })).toBe('P1 发动【黄天】，将手牌【闪】♥2 交给了 P0');
    expect(text(Notify.CardsObtained, payload, { human: p1 })).toContain('【闪】♥2');
  });

  it('借刀杀人：交出武器', () => {
    const out = text(Notify.CardsObtained, {
      player: p0,
      cards: [C('Crossbow', Suit.Club, 1, 8, { type: CardType.Equip })],
      from: p1,
      place: 'equip',
      reason: MoveReason.Give,
      skill: 'collateral',
    });
    expect(out).toBe('因【借刀杀人】，P1 将武器【诸葛连弩】♣A 交给了 P0');
  });

  it('装备装上、替换与坐骑槽位', () => {
    expect(text(Notify.EquipChanged, { player: p0, card: C('EightDiagram', Suit.Spade, 2, 5, { type: CardType.Equip }) })).toBe(
      'P0 装备了【八卦阵】♠2（防具）',
    );
    expect(
      text(Notify.EquipChanged, {
        player: p0,
        card: C('EightDiagram', Suit.Spade, 2, 5, { type: CardType.Equip }),
        replaced: C('RenwangShield', Suit.Club, 2, 6, { type: CardType.Equip }),
      }),
    ).toBe('P0 装备了【八卦阵】♠2（防具），替换下【仁王盾】♣2（进入弃牌堆）');
    expect(text(Notify.EquipChanged, { player: p0, card: C('ChiTu', Suit.Heart, 5, 7, { type: CardType.Equip }) })).toContain(
      '（进攻马）',
    );
    expect(text(Notify.EquipChanged, { player: p0, card: C('JueYing', Suit.Spade, 5, 8, { type: CardType.Equip }) })).toContain(
      '（防御马）',
    );
  });

  it('延时锦囊：置入判定区、闪电传递、结算完毕进弃牌堆', () => {
    const lightning = C('lightning', Suit.Spade, 1, 9, { type: CardType.Trick });
    expect(text(Notify.DelayedTrickPlaced, { card: lightning, from: p0, to: p0 })).toBe('【闪电】♠A 置入 P0 的判定区');
    expect(text(Notify.DelayedTrickMoved, { card: lightning, from: p0, to: p1 })).toBe(
      '【闪电】♠A 从 P0 的判定区移到 P1 的判定区（闪电传递）',
    );
    expect(text(Notify.DelayedTrickCleared, { card: lightning, player: p1 })).toBe(
      '【闪电】♠A 结算完毕，进入弃牌堆（原判定者：P1）',
    );
  });
});

describe('阶段、选择、技能与放弃', () => {
  const p0 = P(0, 'P0');
  const p1 = P(1, 'P1');

  it('阶段：只记实质阶段；跳过的阶段单独一行', () => {
    expect(text(Notify.PhaseChanged, { player: p0, phase: 'play' })).toBe('· P0 进入出牌阶段');
    expect(text(Notify.PhaseChanged, { player: p0, phase: 'judge' })).toBe('· P0 进入判定阶段');
    expect(text(Notify.PhaseChanged, { player: p0, phase: 'draw' })).toBe('· P0 进入摸牌阶段');
    expect(text(Notify.PhaseChanged, { player: p0, phase: 'discard' })).toBe('· P0 进入弃牌阶段');
    expect(logEntries(Notify.PhaseChanged, { player: p0, phase: 'roundStart' })).toEqual([]);
    expect(logEntries(Notify.PhaseChanged, { player: p0, phase: 'finish' })).toEqual([]);
    expect(text(Notify.PhaseSkipped, { player: p0, phase: 'play' })).toBe('· P0 跳过出牌阶段');
  });

  it('二选一的结果；选将结果由开局行统一列出不重复', () => {
    expect(text(Notify.ChoiceMade, { player: p0, skill: 'DoubleSword', choice: 'discard' })).toBe(
      'P0 的选择：弃置自己一张手牌（雌雄双股剑）',
    );
    expect(text(Notify.ChoiceMade, { player: p0, skill: 'KylinBow', choice: 'offensiveHorse' })).toBe(
      'P0 的选择：弃置进攻马（麒麟弓）',
    );
    expect(logEntries(Notify.ChoiceMade, { player: p0, skill: 'general-selection', choice: 'caocao' })).toEqual([]);
  });

  it('技能发动（含锁定技与装备技能）：中文技能名、结果可见、不出现英文键', () => {
    const cases: Array<[string, Record<string, unknown>, string[]]> = [
      ['Crossbow', { used: 1 }, ['【诸葛连弩】生效', '本回合已出过 1 张【杀】', '不受次数限制']],
      ['RenwangShield', { from: p0, card: C('slash', Suit.Spade, 7) }, ['【仁王盾】生效', 'P0 的黑色【杀】♠7 无效']],
      ['QinggangSword', { target: p1, armor: C('EightDiagram', Suit.Spade, 2, 5, { type: CardType.Equip }) }, ['【青釭剑】生效', '无视 P1 的防具【八卦阵】♠2']],
      ['DoubleSword', { target: p1 }, ['【雌雄双股剑】发动（目标：P1）']],
      ['Halberd', { targets: [p0, p1] }, ['【方天画戟】生效', '指定了 2 个目标（P0、P1）']],
      ['Axe', { target: p1 }, ['发动【贯石斧】', '强制命中']],
      ['KylinBow', { target: p1 }, ['发动【麒麟弓】（目标：P1）']],
      ['IceSword', { target: p1 }, ['发动【寒冰剑】（目标：P1）', '防止伤害']],
      ['Blade', { target: p1 }, ['发动【青龙偃月刀】：对 P1 再使用一张【杀】']],
      ['huangtian', {}, ['P0 发动【黄天】']],
    ];
    for (const [skill, detail, expected] of cases) {
      const entries = logEntries(Notify.SkillUsed, { player: p0, skill, detail });
      expect(entries).toHaveLength(1);
      expect(entries[0]?.kind).toBe('skill');
      for (const part of expected) expect(entries[0]?.text, `${skill} 应包含 ${part}`).toContain(part);
      expect(entries[0]?.text).not.toMatch(rawKeys);
    }

    const rescue = text(Notify.SkillUsed, {
      player: p1,
      skill: 'jiuyuan',
      detail: { from: p0, card: C('peach', Suit.Heart, 3) },
    });
    expect(rescue).toBe('P1 的【救援】生效：P0 使用的【桃】♥3 使其额外回复 1 点体力');

    const hujia = text(Notify.SkillUsed, {
      player: p0,
      skill: 'hujia',
      detail: { providedBy: p1, card: C('jink', Suit.Heart, 2) },
    });
    expect(hujia).toBe('P0 发动【护驾】，P1 打出了【闪】♥2（视为 P0 打出）');
    expect(
      text(Notify.SkillUsed, { player: p0, skill: 'hujia', detail: { provided: false } }),
    ).toBe('P0 发动【护驾】，但无人提供响应牌');
    expect(
      text(Notify.SkillUsed, { player: p0, skill: 'jijiang', detail: { providedBy: p1, card: C('slash', Suit.Spade, 7) } }),
    ).toBe('P0 发动【激将】，P1 打出了【杀】♠7（视为 P0 打出）');
  });

  it('技能放弃：写出中文技能名；黄天拒绝写出未向谁交牌', () => {
    expect(text(Notify.SkillDeclined, { player: p0, skill: 'EightDiagram' })).toBe('P0 放弃发动【八卦阵】');
    expect(text(Notify.SkillDeclined, { player: p1, skill: 'Spear' })).toBe('P1 放弃发动【丈八蛇矛】');
    expect(
      text(Notify.SkillDeclined, { player: p1, skill: 'huangtian', data: { beneficiary: p0 } }),
    ).toBe('P1 未向 P0 交出牌（黄天）');
  });

  it('要牌放弃：闪、桃（他人/自救）、护驾、黄天、无懈', () => {
    expect(
      text(Notify.CardDeclined, {
        player: p1,
        pattern: 'jink',
        prompt: 'slash-jink',
        from: p0,
        against: C('slash', Suit.Spade, 7),
      }),
    ).toBe('P1 没有打出【闪】（响应 P0 的【杀】♠7）');
    expect(
      text(Notify.CardDeclined, { player: p0, pattern: 'peach', prompt: 'ask-for-peach', context: { kind: 'rescue', target: p1 } }),
    ).toBe('P0 未对 P1 出【桃】');
    expect(
      text(Notify.CardDeclined, { player: p1, pattern: 'peach', prompt: 'ask-for-peach', context: { kind: 'rescue', target: p1 } }),
    ).toBe('P1 没有对自己出【桃】');
    expect(
      text(Notify.CardDeclined, {
        player: p1,
        pattern: 'jink',
        prompt: 'hujia-jink',
        context: { kind: 'liege', target: p0, skill: 'hujia' },
      }),
    ).toBe('P1 未为 P0 打出【闪】（护驾）');
    expect(
      text(Notify.CardDeclined, {
        player: p1,
        pattern: 'jink,lightning',
        prompt: 'huangtian-give',
        context: { kind: 'tribute', target: p0, skill: 'huangtian' },
      }),
    ).toBe('P1 未向 P0 交出【闪】或【闪电】（黄天）');
    expect(
      text(Notify.CardDeclined, {
        player: p0,
        pattern: 'nullification',
        prompt: 'nullification',
        context: { kind: 'nullify', target: p0, card: C('indulgence', Suit.Spade, 6, 3, { type: CardType.Trick }) },
      }),
    ).toBe('P0 没有使用【无懈可击】（针对【乐不思蜀】♠6）');
  });

  it('借刀问杀与青龙偃月刀追刀的放弃', () => {
    expect(text(Notify.UseCardDeclined, { player: p1, purpose: 'collateral', subject: p0 })).toBe(
      'P1 未对 P0 使用【杀】（借刀杀人）',
    );
    expect(text(Notify.UseCardDeclined, { player: p0, purpose: 'blade', subject: p1 })).toBe(
      'P0 未再使用【杀】（青龙偃月刀）',
    );
  });
});

describe('隐藏信息不泄露', () => {
  const secret = C('peach', Suit.Heart, 3, 77);

  it('询问类通知的候选（AI 手牌切片 / 选将候选）一律不进日志', () => {
    const cases: Array<[Notify, unknown]> = [
      [Notify.CardAsked, { player: P(1, '电脑1'), req: { pattern: 'jink', prompt: 'x', candidates: [secret], method: 'response' } }],
      [Notify.UseCardAsked, { player: P(1, '电脑1'), req: { candidates: [{ card: secret, targets: [] }] } }],
      [Notify.DiscardAsked, { player: P(1, '电脑1'), req: { count: 1, candidates: [secret] } }],
      [Notify.ChoiceAsked, { player: P(1, '电脑1'), req: { skill: 'general-selection', choices: ['caocao', 'zhangfei'] } }],
      [Notify.CardChosenAsked, { player: P(0, '你'), req: { target: P(1, '电脑1'), visible: [], handCount: 1, reason: 'x' } }],
      [Notify.SkillInvokeAsked, { player: P(1, '电脑1'), skill: 'EightDiagram' }],
      [Notify.AiThinking, { player: P(1, '电脑1') }],
    ];
    for (const [type, payload] of cases) {
      const entries = logEntries(type, payload, { human: P(0, '你') });
      expect(entries, `${type} 不应产生日志`).toEqual([]);
    }
  });
});

describe('复验修订：响应形状 / 无懈目标 / reason / 代出虚拟牌 / 5–8 身份脱敏', () => {
  const p0 = P(0, 'P0');
  const p1 = P(1, 'P1');

  it('多目标牌只被无懈其中一个目标时，写明是对谁的效果', () => {
    const fiveGrains = C('amazing_grace', Suit.Heart, 3, 21, { type: CardType.Trick });
    const toP1 = text(Notify.Nullified, {
      by: p0,
      card: C('nullification', Suit.Club, 2, 22),
      against: { from: p1, to: p0, card: fiveGrains },
    });
    expect(toP1).toBe('P0 使用【无懈可击】♣2，抵消了 P1 使用的【五谷丰登】♥3 对 P0 的效果');
    const selfTarget = text(Notify.Nullified, {
      by: p0,
      card: C('nullification', Suit.Club, 2, 22),
      against: { from: p1, to: p1, card: C('god_salvation', Suit.Heart, 1, 23, { type: CardType.Trick }) },
    });
    expect(selfTarget).toBe('P0 使用【无懈可击】♣2，抵消了 P1 使用的【桃园结义】♥A 对 P1 的效果');
  });

  it('借刀迫使的【杀】与青龙偃月刀追刀带原因标注；主动出杀无标注', () => {
    const slash = C('slash', Suit.Spade, 9);
    expect(text(Notify.CardUsed, { player: p0, targets: [p1], card: slash, reason: 'responseUse', forcedBy: 'collateral' })).toBe(
      'P0 对 P1 使用了【杀】♠9（受【借刀杀人】迫使）',
    );
    expect(text(Notify.CardUsed, { player: p0, targets: [p1], card: slash, reason: 'responseUse', forcedBy: 'blade' })).toBe(
      'P0 对 P1 使用了【杀】♠9（青龙偃月刀追刀）',
    );
    expect(text(Notify.CardUsed, { player: p0, targets: [p1], card: slash, reason: 'play' })).toBe(
      'P0 对 P1 使用了【杀】♠9',
    );
  });

  it('无懈可击不单独记「使用了」行：由 Nullified 一行写全（反无懈链仍清楚）', () => {
    const entries = logEntries(Notify.CardUsed, {
      player: p0,
      targets: [],
      card: C('nullification', Suit.Spade, 11),
      reason: 'responseUse',
    });
    expect(entries).toEqual([]);
    const line = text(Notify.Nullified, {
      by: p0,
      card: C('nullification', Suit.Spade, 11),
      against: { from: p1, to: p1, card: C('duel', Suit.Spade, 1, 3, { type: CardType.Trick }) },
    });
    expect(line).toContain('P0 使用【无懈可击】♠J，抵消了 P1 使用的【决斗】♠A 对 P1 的效果');
  });

  it('护驾/激将代出虚拟牌：保留内层技能（丈八蛇矛写子牌、八卦阵注明判定成功）与外层提供方式', () => {
    const spearLine = text(Notify.CardResponded, {
      player: p0,
      card: V('slash', -5, [1, 2]),
      from: p1,
      against: C('duel', Suit.Spade, 1, 5, { type: CardType.Trick }),
      providedBy: p1,
      skill: 'jijiang',
      providedVia: 'Spear',
      subcards: [C('jink', Suit.Heart, 2, 1), C('peach', Suit.Heart, 3, 2)],
    });
    expect(spearLine).toContain('由 P1 发动【丈八蛇矛】，将 【闪】♥2、【桃】♥3 当作【杀】打出，通过【激将】视为 P0 打出');
    expect(spearLine).toContain('（响应 P1 的【决斗】♠A）');
    const eightLine = text(Notify.CardResponded, {
      player: p0,
      card: V('jink', -9),
      from: p1,
      against: C('slash', Suit.Club, 8),
      providedBy: p1,
      skill: 'hujia',
      providedVia: 'EightDiagram',
    });
    expect(eightLine).toContain('由 P1 的【八卦阵】判定成功、视为打出了【闪】，通过【护驾】视为 P0 打出');
    expect(eightLine).toContain('（响应 P1 的【杀】♣8）');
  });

  it('5–8 人开局：非主公观察者只看到自己与主公的身份，其余写「身份未公开」', () => {
    const lord = P(0, '电脑0', { role: Role.Lord, generalId: 'caocao', hp: 5, maxHp: 5 });
    const human = P(1, '你', { role: Role.Loyalist, generalId: 'liubei', hp: 4, maxHp: 4 });
    const rebel = P(2, '电脑2', { role: Role.Rebel, generalId: 'sunquan', hp: 4, maxHp: 4 });
    const spy = P(3, '电脑3', { role: Role.Renegade, generalId: 'lvbu', hp: 4, maxHp: 4 });
    const out = text(Notify.GameStart, { players: [lord, human, rebel, spy], seed: 3, first: lord }, { human });
    expect(out).toContain('电脑0：主公 · 曹操');
    expect(out).toContain('你：忠臣 · 刘备');
    expect(out).toContain('电脑2：身份未公开 · 孙权');
    expect(out).toContain('电脑3：身份未公开 · 吕布');
    expect(out).not.toContain('反贼');
    expect(out).not.toContain('内奸');
    // 人类自己是主公时：只有自己（主公）公开，其余仍暗置
    const asLord = text(Notify.GameStart, { players: [lord, human, rebel, spy], seed: 3, first: lord }, { human: lord });
    expect(asLord).toContain('电脑0：主公 · 曹操');
    expect(asLord).toContain('你：身份未公开 · 刘备');
    expect(asLord).not.toContain('忠臣');
    expect(asLord).not.toContain('反贼');
    // 没有观察者时保守：只公开主公
    const noViewer = text(Notify.GameStart, { players: [lord, human, rebel, spy], seed: 3, first: lord });
    expect(noViewer).toContain('电脑0：主公 · 曹操');
    expect(noViewer).not.toContain('忠臣');
    expect(noViewer).not.toContain('反贼');
  });

  it('伤害被防止时注明原因技能（寒冰剑）', () => {
    const out = text(Notify.DamagePrevented, {
      to: p1,
      from: p0,
      amount: 1,
      nature: DamageNature.Normal,
      card: C('slash', Suit.Spade, 7),
      skill: 'IceSword',
    });
    expect(out).toBe('P0 的【杀】♠7 对 P1 的 1 点普通伤害被防止（因【寒冰剑】）');
  });

  it('黄天交牌日志在受益者有武将时写出「名字（武将）」；拒绝同样带上', () => {
    const zhangjiao = P(0, '电脑1', { role: Role.Lord, generalId: 'zhangjiao', hp: 4, maxHp: 4 });
    const giver = P(1, '你', { role: Role.Loyalist, generalId: 'diaochan', hp: 3, maxHp: 3 });
    // 观察者是给牌的人类自己（原主）：自己的手牌可见牌名
    const obtained = text(
      Notify.CardsObtained,
      {
        player: zhangjiao,
        cards: [C('jink', Suit.Heart, 2)],
        from: giver,
        place: 'hand',
        reason: MoveReason.Give,
        skill: 'huangtian',
      },
      { human: giver },
    );
    expect(obtained).toBe('你 发动【黄天】，将手牌【闪】♥2 交给了 电脑1（张角）');
    // G3-01：无关观察者同样看到牌名（明牌公开），受益者名字（武将）保留
    const third = text(Notify.CardsObtained, {
      player: zhangjiao,
      cards: [C('jink', Suit.Heart, 2)],
      from: giver,
      place: 'hand',
      reason: MoveReason.Give,
      skill: 'huangtian',
    });
    expect(third).toBe('你 发动【黄天】，将手牌【闪】♥2 交给了 电脑1（张角）');
    expect(third).toContain('闪');
    expect(text(Notify.SkillDeclined, { player: giver, skill: 'huangtian', data: { beneficiary: zhangjiao } })).toBe(
      '你 未向 电脑1（张角） 交出牌（黄天）',
    );
  });
});

describe('真实 2 人局端到端日志', () => {
  it('日志逐条生成、最后一条是「结束」、无拼音键、AI 摸牌不泄密', async () => {
    const logs: LogEntry[] = [];
    const seen: { viewer?: Player } = {};
    const presenter: Presenter = {
      onNotify(type, payload) {
        logs.push(...logEntries(type, payload, { human: seen.viewer }));
      },
    };
    const room = new Room({ seed: 0, presenter, turnLimit: 500 });
    const players = [0, 1].map((seat) => room.addPlayer(new Player(seat, seat, seat === 0 ? '你' : '电脑1', 4, new AiAgent())));
    seen.viewer = players[0];
    await startSession(room, players);

    expect(room.finished).toBe(true);
    const last = logs.at(-1);
    expect(last?.kind).toBe('result');
    expect(last?.text.startsWith('—— 结束')).toBe(true);
    expect(logs.filter((entry) => entry.kind === 'result')).toHaveLength(1);

    const kinds = new Set(logs.map((entry) => entry.kind));
    for (const kind of ['system', 'turn', 'phase', 'draw', 'private', 'use', 'damage', 'death', 'result']) {
      expect(kinds.has(kind as LogEntry['kind']), `缺少 ${kind} 类日志`).toBe(true);
    }
    // 人类的摸牌（起手/摸牌阶段）带牌名；AI 的摸牌行从不出现牌名或花色符号
    expect(logs.some((entry) => entry.kind === 'private' && entry.text.startsWith('你 摸了'))).toBe(true);
    for (const entry of logs.filter((each) => each.kind === 'draw')) {
      expect(entry.text).toMatch(/^电脑1 摸了 \d+ 张牌$/);
    }
    // 全部日志不出现拼音/英文牌型与技能键，也没有 undefined
    const all = formatLog(logs);
    expect(all).not.toMatch(rawKeys);
    expect(all).not.toContain('undefined');
    expect(all.split('\n')).toHaveLength(logs.length);
    // 开局第一行是种子
    expect(logs[0]?.text).toContain('—— 开局 · 种子 0 · 1v1 ——');
  });
});
