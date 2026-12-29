import { describe, expect, it } from 'vitest';
import { CardType, Suit, expPatternOf } from '../src/engine';
import type { Card } from '../src/engine';
import { Room } from '../src/engine/room';
import { recorder } from './helpers';

/** 按表达式串匹配一张牌（生产代码用 expPatternOf(expr).match(card)） */
const match = (expr: string, c: Card) => expPatternOf(expr).match(c);

const card = (objectName: string, suit: Suit, number: number, type: CardType = CardType.Basic): Card => ({
  id: 1,
  objectName,
  suit,
  number,
  type,
});

const slashSpade5 = card('slash', Suit.Spade, 5);
const jinkHeart13 = card('jink', Suit.Heart, 13);
const peachDiamond3 = card('peach', Suit.Diamond, 3);
const duelClub11 = card('duel', Suit.Club, 11, CardType.Trick);
const crossbowDiamond1 = card('Crossbow', Suit.Diamond, 1, CardType.Equip);

describe('表达式的解析结构', () => {
  it('子式与段的切分', () => {
    const pattern = expPatternOf('slash|spade|5');
    expect(pattern.clauses).toHaveLength(1);
    expect(pattern.clauses[0]?.factors.map((f) => f.kind)).toEqual(['name', 'suit', 'number']);
  });

  it('「#」切出多个子式', () => {
    expect(expPatternOf('slash#jink#peach').clauses).toHaveLength(3);
  });

  it('缺省段不产生因子', () => {
    expect(expPatternOf('slash').clauses[0]?.factors).toHaveLength(1);
    expect(expPatternOf('slash||5').clauses[0]?.factors.map((f) => f.kind)).toEqual([
      'name',
      'number',
    ]);
  });

  it('「.」是通配，不产生因子', () => {
    expect(expPatternOf('.|.|.').clauses[0]?.factors).toHaveLength(0);
  });

  it('逗号切「或」、加号切「且」', () => {
    const factor = expPatternOf('slash,jink+spade').clauses[0]?.factors[0];
    expect(factor?.options.map((o) => o.terms.map((t) => t.value))).toEqual([
      ['slash'],
      ['jink', 'spade'],
    ]);
  });

  it('「^」是逐词标记取反', () => {
    const negated = expPatternOf('^jink').clauses[0]?.factors[0]?.options[0]?.terms[0];
    expect(negated?.negated).toBe(true);
    expect(negated?.value).toBe('jink');
    const plain = expPatternOf('jink').clauses[0]?.factors[0]?.options[0]?.terms[0];
    expect(plain?.negated).toBe(false);
    // 加号后的那个词也带自己的取反标记
    const second = expPatternOf('basic+^slash').clauses[0]?.factors[0]?.options[0]?.terms[1];
    expect(second?.negated).toBe(true);
    expect(second?.value).toBe('slash');
  });

  it('位置段明确报错', () => {
    expect(() => expPatternOf('slash|spade|5|hand')).toThrow(/位置段/);
    expect(() => expPatternOf('slash|spade|5|hand')).toThrow(/M2/);
  });

  it('写了第四个空段同样报错', () => {
    expect(() => expPatternOf('slash|spade|5|')).toThrow(/位置段/);
  });

  it('空子式不命中任何牌', () => {
    expect(expPatternOf('').clauses[0]?.never).toBe(true);
    expect(match('', slashSpade5)).toBe(false);
    expect(match('slash#', jinkHeart13)).toBe(false);
    expect(match('#slash', jinkHeart13)).toBe(false);
    expect(match('slash#', slashSpade5)).toBe(true);
  });

  it('「只有分隔符与空白」的子式同样不命中', () => {
    for (const expr of ['|', '||', '| ', ' # ']) {
      expect(match(expr, slashSpade5)).toBe(false);
    }
    expect(match('slash#|', slashSpade5)).toBe(true);
    expect(match('slash#|', jinkHeart13)).toBe(false);
  });

  it('「.」是显式通配，不算空子式', () => {
    expect(expPatternOf('.|').clauses[0]?.never).toBe(false);
    expect(match('.|', duelClub11)).toBe(true);
    expect(match('.|.|.', peachDiamond3)).toBe(true);
  });

  it('点数段只认纯十进制数字', () => {
    for (const expr of ['||0x5', '||5.', '||1e2', '||-3']) {
      expect(() => expPatternOf(expr)).toThrow(/点数段不合法/);
    }
  });

  it('非牌名段用「+」报错', () => {
    expect(() => expPatternOf('slash|spade+heart')).toThrow(/只有牌名段/);
  });

  it('点数段取值不合法时报错', () => {
    expect(() => expPatternOf('slash||99')).toThrow(/点数段不合法/);
  });
});

describe('解析结果缓存', () => {
  it('同一字符串返回同一实例', () => {
    expect(expPatternOf('slash|spade')).toBe(expPatternOf('slash|spade'));
  });

  it('不同字符串返回不同实例', () => {
    expect(expPatternOf('slash')).not.toBe(expPatternOf('jink'));
  });
});

describe('牌名段', () => {
  it('%objectName', () => {
    expect(match('%slash', slashSpade5)).toBe(true);
    expect(match('%slash', jinkHeart13)).toBe(false);
  });

  it('裸 objectName 等价', () => {
    expect(match('slash', slashSpade5)).toBe(true);
    expect(match('slash', jinkHeart13)).toBe(false);
  });

  it('牌型类别', () => {
    expect(match('basic', slashSpade5)).toBe(true);
    expect(match('trick', duelClub11)).toBe(true);
    expect(match('equip', crossbowDiamond1)).toBe(true);
    expect(match('basic', duelClub11)).toBe(false);
  });

  it('通配', () => {
    expect(match('.', duelClub11)).toBe(true);
  });

  it('取反', () => {
    expect(match('^jink', slashSpade5)).toBe(true);
    expect(match('^jink', jinkHeart13)).toBe(false);
  });

  it('逗号列举「或」', () => {
    expect(match('slash,jink', jinkHeart13)).toBe(true);
    expect(match('slash,jink', peachDiamond3)).toBe(false);
  });

  it('加号「且」在单张牌上恒不成立', () => {
    // 一张牌不可能同时是两个牌型——这正是「+」语义与「,」不同的地方
    expect(match('slash+jink', slashSpade5)).toBe(false);
  });
});

describe('花色段', () => {
  it('四种花色', () => {
    expect(match('|spade', slashSpade5)).toBe(true);
    expect(match('|club', duelClub11)).toBe(true);
    expect(match('|heart', jinkHeart13)).toBe(true);
    expect(match('|diamond', peachDiamond3)).toBe(true);
    expect(match('|spade', jinkHeart13)).toBe(false);
  });

  it('红黑两色', () => {
    expect(match('|red', jinkHeart13)).toBe(true);
    expect(match('|red', peachDiamond3)).toBe(true);
    expect(match('|black', slashSpade5)).toBe(true);
    expect(match('|black', jinkHeart13)).toBe(false);
  });

  it('取反', () => {
    expect(match('|^black', jinkHeart13)).toBe(true);
    expect(match('|^black', slashSpade5)).toBe(false);
  });

  it('虚拟牌按聚合后的花色判色', () => {
    const room2 = new Room({ seed: 2, presenter: recorder() });
    const red = room2.createCard('slash', Suit.Heart, 5, CardType.Basic);
    const red2 = room2.createCard('slash', Suit.Diamond, 6, CardType.Basic);
    const black = room2.createCard('slash', Suit.Spade, 7, CardType.Basic);
    const black2 = room2.createCard('slash', Suit.Club, 8, CardType.Basic);

    const virtualRed = room2.createVirtualCard('dummy', CardType.Trick, [red, red2]);
    const virtualBlack = room2.createVirtualCard('dummy', CardType.Trick, [black, black2]);
    const virtualMixed = room2.createVirtualCard('dummy', CardType.Trick, [red, black]);

    expect(match('|red', virtualRed)).toBe(true);
    expect(match('|black', virtualBlack)).toBe(true);
    // 异色聚合为「无花色」→ 红黑都不命中
    expect(match('|red', virtualMixed)).toBe(false);
    expect(match('|black', virtualMixed)).toBe(false);
  });
});

describe('点数段', () => {
  it('单值', () => {
    expect(match('||5', slashSpade5)).toBe(true);
    expect(match('||6', slashSpade5)).toBe(false);
  });

  it('字母写法', () => {
    expect(match('||K', jinkHeart13)).toBe(true);
    expect(match('||J', duelClub11)).toBe(true);
  });

  it('闭区间两端都命中', () => {
    expect(match('||3~9', peachDiamond3)).toBe(true);
    expect(match('||3~9', card('slash', Suit.Spade, 9))).toBe(true);
    expect(match('||3~9', card('slash', Suit.Spade, 2))).toBe(false);
    expect(match('||3~9', card('slash', Suit.Spade, 10))).toBe(false);
  });

  it('省略一端的区间', () => {
    expect(match('||~5', card('slash', Suit.Spade, 1))).toBe(true);
    expect(match('||~5', card('slash', Suit.Spade, 6))).toBe(false);
    expect(match('||11~', card('slash', Suit.Spade, 13))).toBe(true);
    expect(match('||11~', card('slash', Suit.Spade, 10))).toBe(false);
  });

  it('逗号列举多个点数', () => {
    expect(match('||2,5,8', slashSpade5)).toBe(true);
    expect(match('||2,5,8', peachDiamond3)).toBe(false);
  });
});

describe('运算符：`#` 是子式之间的或、`|` 是段之间的且', () => {
  // 这一条必须同时断言两边，只测一个看不出两个运算符是否被写反
  it('.|spade|5#.|heart 同时命中「黑桃 5」与「红桃任意」', () => {
    // 段序是「牌名|花色|点数」，要写花色段就得先把牌名段留空
    const pattern = '.|spade|5#.|heart';
    // 前半段：黑桃 且 点数为 5
    expect(match(pattern, slashSpade5)).toBe(true);
    // 后半段：任意花色为红桃 —— 点数完全不参与
    expect(match(pattern, jinkHeart13)).toBe(true);
    // 黑桃但点数不是 5：前半段不成立；也不是红桃 → 整体不命中
    expect(match(pattern, card('slash', Suit.Spade, 3))).toBe(false);
    // 点数 5 但不是黑桃、也不是红桃 → 不命中
    expect(match(pattern, card('slash', Suit.Club, 5))).toBe(false);
  });

  it('逗号是段内的或（与 `#` 不同层级）', () => {
    // .|spade,heart|5 —— 「黑桃或红桃」且「点数为 5」
    const pattern = '.|spade,heart|5';
    expect(match(pattern, slashSpade5)).toBe(true);
    expect(match(pattern, card('jink', Suit.Heart, 5))).toBe(true);
    expect(match(pattern, card('jink', Suit.Heart, 6))).toBe(false);
    expect(match(pattern, card('slash', Suit.Club, 5))).toBe(false);
  });

  it('段序：把花色名写在牌名槽里不会命中任何牌', () => {
    // 防呆用例：`spade|5` 的 spade 被当成牌名，不是花色
    expect(match('spade|5', slashSpade5)).toBe(false);
    expect(match('.|spade|5', slashSpade5)).toBe(true);
  });
});

describe('匹配是纯函数', () => {
  it('连续两次结果一致，牌未被改动', () => {
    const target = card('slash', Suit.Spade, 5);
    const snapshot = { ...target };
    const first = match('slash|black|3~9', target);
    const second = match('slash|black|3~9', target);
    expect(first).toBe(true);
    expect(second).toBe(first);
    expect({ ...target }).toEqual(snapshot);
  });
});

describe('取反的作用范围（照参照 exppattern.cpp 逐词、逐选项）', () => {
  const peach = card('peach', Suit.Heart, 3);
  const slash = card('slash', Suit.Spade, 7);

  it('加号后的词各自取反：basic+^slash 是「基本牌且不是杀」', () => {
    expect(match('basic+^slash', peach)).toBe(true);
    expect(match('basic+^slash', slash)).toBe(false);
    expect(match('basic+^slash', duelClub11)).toBe(false);
  });

  it('逗号后的词各自取反：slash,^jink 是「杀，或者不是闪」', () => {
    expect(match('slash,^jink', slash)).toBe(true);
    expect(match('slash,^jink', peach)).toBe(true);
    expect(match('slash,^jink', jinkHeart13)).toBe(false);
  });

  it('取反按选项算，不是按整段：.|^spade,heart 对红桃命中', () => {
    const pattern = '.|^spade,heart';
    expect(match(pattern, jinkHeart13)).toBe(true);
    expect(match(pattern, card('slash', Suit.Spade, 7))).toBe(false);
    expect(match(pattern, peachDiamond3)).toBe(true);
  });

  it('「.」落在逗号列表里仍是通配', () => {
    expect(match('.,slash', duelClub11)).toBe(true);
  });
});

describe('缺省段视为通配（匹配层，不只看结构）', () => {
  it('只写牌名段时，任意花色点数都命中', () => {
    expect(match('slash', slashSpade5)).toBe(true);
    expect(match('slash', card('slash', Suit.Heart, 1))).toBe(true);
    expect(match('slash', card('slash', Suit.Club, 13))).toBe(true);
  });

  it('缺中间段时其余段照常生效', () => {
    expect(match('slash||7', slashSpade5)).toBe(false);
    expect(match('slash||7', card('slash', Suit.Club, 7))).toBe(true);
  });
});
