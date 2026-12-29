import { describe, expect, it } from 'vitest';
import { CARD_TABLE, buildStandardDeck } from '../src/engine';
import type { Card } from '../src/engine';
import { Room } from '../src/engine/room';
import { recorder } from './helpers';

const countBy = <T>(items: readonly T[], key: (item: T) => string): Map<string, number> => {
  const counts = new Map<string, number>();
  for (const item of items) counts.set(key(item), (counts.get(key(item)) ?? 0) + 1);
  return counts;
};

const objectNames = (cards: readonly Card[]) => cards.map((c) => c.objectName).sort();
const identity = (c: { suit: string; number: number; objectName: string; type: string }) =>
  `${c.suit}/${c.number}/${c.objectName}/${c.type}`;

const fullDeckRoom = () => {
  const room = new Room({ seed: 1, presenter: recorder() });
  room.setDrawPile(buildStandardDeck(room));
  return room;
};

describe('官方标准版 108 张牌表', () => {
  it('总计 108 张，基本 53 / 锦囊 36 / 装备 19', () => {
    expect(CARD_TABLE).toHaveLength(108);
    expect(Object.fromEntries(countBy(CARD_TABLE, (c) => c.type))).toEqual({
      basic: 53,
      trick: 36,
      equip: 19,
    });
  });

  it('每种花色各 27 张', () => {
    expect(Object.fromEntries(countBy(CARD_TABLE, (c) => c.suit))).toEqual({
      spade: 27,
      heart: 27,
      club: 27,
      diamond: 27,
    });
  });

  it('按牌名逐项计数与官方口径一致', () => {
    expect(Object.fromEntries(countBy(CARD_TABLE, (c) => c.objectName))).toEqual({
      // 基本牌
      slash: 30,
      jink: 15,
      peach: 8,
      // 锦囊牌
      dismantlement: 6,
      snatch: 5,
      ex_nihilo: 4,
      nullification: 4,
      savage_assault: 3,
      duel: 3,
      indulgence: 3,
      collateral: 2,
      amazing_grace: 2,
      lightning: 2,
      god_salvation: 1,
      archery_attack: 1,
      // 装备牌
      Crossbow: 2,
      EightDiagram: 2,
      DoubleSword: 1,
      IceSword: 1,
      QinggangSword: 1,
      Blade: 1,
      Spear: 1,
      Axe: 1,
      Halberd: 1,
      KylinBow: 1,
      RenwangShield: 1,
      JueYing: 1,
      DiLu: 1,
      ZhuaHuangFeiDian: 1,
      ChiTu: 1,
      DaYuan: 1,
      ZiXing: 1,
    });
  });

  it('字段完整且取值合法，objectName 无自创键', () => {
    const known = new Set(
      CARD_TABLE.map((c) => c.objectName).filter((n, i, all) => all.indexOf(n) === i),
    );
    expect(known.size).toBe(32);

    for (const entry of CARD_TABLE) {
      expect(entry.objectName).toBeTruthy();
      expect(entry.name).toBeTruthy();
      expect(['spade', 'heart', 'club', 'diamond']).toContain(entry.suit);
      expect(['basic', 'trick', 'equip']).toContain(entry.type);
      expect(Number.isInteger(entry.number)).toBe(true);
      expect(entry.number).toBeGreaterThanOrEqual(1);
      expect(entry.number).toBeLessThanOrEqual(13);
      expect(typeof entry.desc).toBe('string');
    }
  });

  it('六匹坐骑有描述，desc 是非空字符串而不是空串或 null', () => {
    const horses = ['JueYing', 'DiLu', 'ZhuaHuangFeiDian', 'ChiTu', 'DaYuan', 'ZiXing'];
    for (const horse of horses) {
      const desc = CARD_TABLE.find((c) => c.objectName === horse)?.desc;
      expect(typeof desc, horse).toBe('string');
      expect(desc?.trim().length, horse).toBeGreaterThan(0);
    }
  });

  it('牌表不含军争与国战专属牌', () => {
    const excluded = [
      'fire_slash',
      'thunder_slash',
      'analeptic',
      'fire_attack',
      'iron_chain',
      'supply_shortage',
      'Fan',
      'Triblade',
      'Vine',
      'SilverLion',
      'await_exhausted',
      'known_both',
      'befriend_attacking',
      'heg_nullification',
      'SixSwords',
    ];
    const present = new Set(CARD_TABLE.map((c) => c.objectName));
    expect(excluded.filter((name) => present.has(name))).toEqual([]);
  });

  it('4 张 EX 牌在 108 张之内', () => {
    const ex = [
      { objectName: 'IceSword', suit: 'spade', number: 2 },
      { objectName: 'RenwangShield', suit: 'club', number: 2 },
      { objectName: 'lightning', suit: 'heart', number: 12 },
      { objectName: 'nullification', suit: 'diamond', number: 12 },
    ];
    for (const { objectName: name, suit, number } of ex) {
      expect(CARD_TABLE.some((c) => c.objectName === name && c.suit === suit && c.number === number))
        .toBe(true);
    }
  });

  it('同一花色点数的 3 张牌如实包含，不去重', () => {
    const at = (suit: string, number: number) =>
      CARD_TABLE.filter((c) => c.suit === suit && c.number === number);
    // 4 个 EX 位置：2 张常规 + 1 张 EX
    expect(at('spade', 2)).toHaveLength(3);
    expect(at('club', 2)).toHaveLength(3);
    expect(at('heart', 12)).toHaveLength(3);
    expect(at('diamond', 12)).toHaveLength(3);
    // 对照：无 EX 的位置只有 2 张
    expect(at('heart', 2)).toHaveLength(2);
  });
});

describe('具现化为牌实例', () => {
  it('整副 108 张的 id 互不相同', () => {
    const room = fullDeckRoom();
    expect(room.deck).toHaveLength(108);
    expect(new Set(room.deck.map((c) => c.id)).size).toBe(108);
  });

  it('实例的 objectName/suit/number/type 与牌表逐项一致', () => {
    const room = fullDeckRoom();
    expect(room.deck.map(identity).sort()).toEqual(CARD_TABLE.map(identity).sort());
  });

  it('30 张杀各占一个独立 id', () => {
    const room = fullDeckRoom();
    const slashes = room.deck.filter((c) => c.objectName === 'slash');
    expect(slashes).toHaveLength(30);
    expect(new Set(slashes.map((c) => c.id)).size).toBe(30);
  });

  it('同种子下具现化与洗牌结果可复现', () => {
    const a = fullDeckRoom();
    const b = fullDeckRoom();
    expect(a.deck.map((c) => c.id)).toEqual(b.deck.map((c) => c.id));
    expect(objectNames(a.deck)).toEqual(objectNames(b.deck));

    const c = new Room({ seed: 2, presenter: recorder() });
    c.setDrawPile(buildStandardDeck(c));
    expect(c.deck.map((card) => card.id)).not.toEqual(a.deck.map((card) => card.id));
  });

  it('limit 越界即抛错，不静默截断', () => {
    const room = new Room({ seed: 1, presenter: recorder() });
    for (const bad of [-5, 2.5, 109, Number.NaN]) {
      expect(() => buildStandardDeck(room, bad)).toThrow('limit 须为');
    }
    expect(buildStandardDeck(room, 0)).toHaveLength(0);
    expect(buildStandardDeck(room)).toHaveLength(108);
  });
});
