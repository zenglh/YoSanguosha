import { describe, expect, it } from 'vitest';
import type { GameEvent } from '../src/protocol';
import { AMAZING_GRACE_REVEAL_MS, DEFAULT_PACE, HOLD_MS, amazingGraceRevealHoldMs, eventHoldMs, holdMs, parsePace, resolvePace } from '../src/web/client/pace';

/** phase38 → phase46 C2：牌桌节拍改键为 v2 event.kind/motion，慢/快数值逐项保持 D1 表。 */

describe('档位解析与回落', () => {
  it('默认档是慢档；parsePace 只接受 fast / slow', () => {
    expect(DEFAULT_PACE).toBe('slow');
    expect(parsePace('fast')).toBe('fast');
    expect(parsePace('slow')).toBe('slow');
    for (const bad of ['FAST', 'Fast', 'medium', '', null, undefined]) expect(parsePace(bad)).toBeUndefined();
  });

  it('resolvePace：URL 合法值优先，其次存储值，否则默认', () => {
    expect(resolvePace('fast', 'slow')).toBe('fast');
    expect(resolvePace('slow', 'fast')).toBe('slow');
    expect(resolvePace('bogus', 'fast')).toBe('fast');
    expect(resolvePace(undefined, 'fast')).toBe('fast');
    expect(resolvePace('bogus', 'bogus')).toBe('slow');
    expect(resolvePace(null, null)).toBe('slow');
    expect(resolvePace(undefined)).toBe('slow');
  });
});

describe('停留时长表（v2 kind/motion 键）', () => {
  it('HOLD_MS 只有快/慢两档；所有收录键快档 >0 且 <= 慢档；两档键一致', () => {
    expect(Object.keys(HOLD_MS).sort()).toEqual(['fast', 'slow']);
    for (const [key, slow] of Object.entries(HOLD_MS.slow)) {
      const fast = HOLD_MS.fast[key as keyof typeof HOLD_MS.fast];
      expect(fast, `fast ${key}`).toBeDefined();
      expect(fast!).toBeGreaterThan(0);
      expect(fast!).toBeLessThanOrEqual(slow);
    }
    expect(Object.keys(HOLD_MS.fast).sort()).toEqual(Object.keys(HOLD_MS.slow).sort());
  });

  it('慢/快两档关键值与 D1 表一致（含五谷已选/整批与亮出专属表）', () => {
    expect(holdMs('slow', 'card-used')).toBe(1200);
    expect(holdMs('fast', 'card-used')).toBe(700);
    expect(holdMs('slow', 'card-responded')).toBe(1000);
    expect(holdMs('fast', 'card-responded')).toBe(700);
    expect(holdMs('slow', 'judge-finished')).toBe(1300);
    expect(holdMs('fast', 'judge-finished')).toBe(900);
    expect(holdMs('slow', 'died')).toBe(800);
    expect(holdMs('fast', 'died')).toBe(450);
    expect(holdMs('slow', 'hp-lost')).toBe(700);
    expect(holdMs('fast', 'hp-lost')).toBe(450);
    expect(holdMs('slow', 'turn-ended')).toBe(450);
    expect(holdMs('fast', 'turn-ended')).toBe(300);
    expect(holdMs('slow', 'hp-recovered')).toBe(500);
    expect(holdMs('fast', 'hp-recovered')).toBe(450);
    expect(holdMs('slow', 'grace-picked')).toBe(420);
    expect(holdMs('fast', 'grace-picked')).toBe(200);
    expect(holdMs('slow', 'grace-finished')).toBe(700);
    expect(holdMs('fast', 'grace-finished')).toBe(360);
    expect(amazingGraceRevealHoldMs('slow')).toBe(600);
    expect(amazingGraceRevealHoldMs('fast')).toBe(260);
    expect(AMAZING_GRACE_REVEAL_MS).toEqual({ slow: 600, fast: 260 });
    const reveal: GameEvent = { kind: 'cards-revealed', cards: [], reason: 'amazing_grace', state: { turnSeat: null, players: [], hand: [] } };
    expect(eventHoldMs('slow', reveal)).toBe(600);
    expect(eventHoldMs('fast', reveal)).toBe(260);
    expect(eventHoldMs('slow', { ...reveal, reason: 'fanjian' })).toBe(0);
  });

  it('D1 逐值快照：慢/快每个键逐项不变', () => {
    expect(HOLD_MS.slow).toEqual({
      'turn-started': 450,
      'cards-drawn': 400,
      'card-used': 1200,
      'card-responded': 1000,
      'cards-discarded': 600,
      'cards-obtained': 500,
      'grace-picked': 420,
      'grace-finished': 700,
      'equip-changed': 550,
      'delayed-trick-placed': 500,
      'skill-used': 650,
      'hp-recovered': 500,
      'dying-entered': 600,
      nullified: 650,
      died: 800,
      'judge-finished': 1300,
      damage: 700,
      'hp-lost': 700,
      'turn-ended': 450,
    });
    expect(HOLD_MS.fast).toEqual({
      'turn-started': 250,
      'cards-drawn': 200,
      'card-used': 700,
      'card-responded': 700,
      'cards-discarded': 300,
      'cards-obtained': 250,
      'grace-picked': 200,
      'grace-finished': 360,
      'equip-changed': 300,
      'delayed-trick-placed': 250,
      'skill-used': 350,
      'hp-recovered': 450,
      'dying-entered': 350,
      nullified: 350,
      died: 450,
      'judge-finished': 900,
      damage: 450,
      'hp-lost': 450,
      'turn-ended': 300,
    });
  });

  it('未收录事件两档均为 0；grace-distribution 等不单独停留', () => {
    const state = { turnSeat: null, players: [], hand: [] };
    const events: GameEvent[] = [
      { kind: 'phase-changed', seat: 0, phase: 'play', skipped: false, state },
      { kind: 'game-started', state },
      { kind: 'cards-revealed', cards: [], state },
      { kind: 'state-changed', motion: 'grace-distribution', state },
      { kind: 'state-changed', motion: 'choice-made', state },
      { kind: 'state-changed', motion: 'delayed-trick-moved', state },
      { kind: 'state-changed', motion: 'card-declined', state },
      { kind: 'state-changed', motion: 'skill-declined', state },
    ];
    for (const event of events) {
      expect(eventHoldMs('slow', event)).toBe(0);
      expect(eventHoldMs('fast', event)).toBe(0);
    }
    expect(holdMs('slow', 'delayed-trick-placed')).toBeGreaterThan(0);
  });
});
