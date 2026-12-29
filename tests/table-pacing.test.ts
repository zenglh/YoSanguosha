import { describe, expect, it } from 'vitest';
import { Notify } from '../src/engine';
import { AMAZING_GRACE_REVEAL_MS, DEFAULT_PACE, HOLD_MS, amazingGraceRevealHoldMs, holdMs, parsePace, resolvePace } from '../src/web/pace';

/** phase38：牌桌节拍档位解析与停留表（纯函数，node 环境） */

describe('档位解析与回落', () => {
  it('默认档是慢档', () => {
    expect(DEFAULT_PACE).toBe('slow');
  });

  it('parsePace 只接受 fast / slow', () => {
    expect(parsePace('fast')).toBe('fast');
    expect(parsePace('slow')).toBe('slow');
    expect(parsePace('FAST')).toBeUndefined();
    expect(parsePace('Fast')).toBeUndefined();
    expect(parsePace('medium')).toBeUndefined();
    expect(parsePace('')).toBeUndefined();
    expect(parsePace(null)).toBeUndefined();
    expect(parsePace(undefined)).toBeUndefined();
  });

  it('resolvePace：URL 合法值优先，其次存储值，否则默认', () => {
    expect(resolvePace('fast', 'slow')).toBe('fast');
    expect(resolvePace('slow', 'fast')).toBe('slow');
    // URL 非法时回落存储值
    expect(resolvePace('bogus', 'fast')).toBe('fast');
    expect(resolvePace(undefined, 'fast')).toBe('fast');
    // 两者都非法/缺省时回落默认慢档
    expect(resolvePace('bogus', 'bogus')).toBe('slow');
    expect(resolvePace(null, null)).toBe('slow');
    expect(resolvePace(undefined)).toBe('slow');
  });
});

describe('停留时长表', () => {
  it('HOLD_MS 只有快/慢两档', () => {
    expect(Object.keys(HOLD_MS).sort()).toEqual(['fast', 'slow']);
  });

  it('慢/快两档的关键值符合 D1 表', () => {
    expect(holdMs('slow', Notify.CardUsed)).toBe(1200);
    expect(holdMs('fast', Notify.CardUsed)).toBe(700);
    expect(holdMs('slow', Notify.CardResponded)).toBe(1000);
    expect(holdMs('fast', Notify.CardResponded)).toBe(700);
    expect(holdMs('slow', Notify.JudgeFinished)).toBe(1300);
    expect(holdMs('fast', Notify.JudgeFinished)).toBe(900);
    expect(holdMs('slow', Notify.Died)).toBe(800);
    expect(holdMs('fast', Notify.Died)).toBe(450);
    expect(holdMs('slow', Notify.HpLost)).toBe(700);
    expect(holdMs('fast', Notify.HpLost)).toBe(450);
    expect(holdMs('slow', Notify.TurnEnd)).toBe(450);
    expect(holdMs('fast', Notify.TurnEnd)).toBe(300);
    // 快档回血停留 ≥ 0.45s 飘字动画，避免 +N 被下一动作提前清掉
    expect(holdMs('slow', Notify.HpRecovered)).toBe(500);
    expect(holdMs('fast', Notify.HpRecovered)).toBe(450);
    // phase42：五谷公开已选/整批领取停留；亮出全部另用 reason 专属表
    expect(holdMs('slow', Notify.AmazingGracePicked)).toBe(420);
    expect(holdMs('fast', Notify.AmazingGracePicked)).toBe(200);
    expect(holdMs('slow', Notify.AmazingGraceFinished)).toBe(700);
    expect(holdMs('fast', Notify.AmazingGraceFinished)).toBe(360);
    expect(amazingGraceRevealHoldMs('slow')).toBe(600);
    expect(amazingGraceRevealHoldMs('fast')).toBe(260);
    expect(AMAZING_GRACE_REVEAL_MS).toEqual({ slow: 600, fast: 260 });
    // 亮出全部不混入 HOLD_MS：再起/反间/火攻等 CardsRevealed 仍不停留
    expect(holdMs('slow', Notify.CardsRevealed)).toBe(0);
  });

  it('所有收录类型：快档 >0 且 <= 慢档', () => {
    for (const [type, slow] of Object.entries(HOLD_MS.slow)) {
      const fast = HOLD_MS.fast[type as Notify];
      expect(fast, `fast ${type} 应已收录`).toBeDefined();
      expect(fast!, `fast ${type} 应为正数`).toBeGreaterThan(0);
      expect(fast!, `fast ${type} 不应超过慢档`).toBeLessThanOrEqual(slow);
    }
    // 两档收录的键一致
    expect(Object.keys(HOLD_MS.fast).sort()).toEqual(Object.keys(HOLD_MS.slow).sort());
  });

  it('未收录通知两档均为 0', () => {
    const unlisted = [
      Notify.PhaseChanged,
      Notify.CardAsked,
      Notify.UseCardAsked,
      Notify.GameStart,
      Notify.AiThinking,
      Notify.GameOver,
    ];
    for (const type of unlisted) {
      expect(holdMs('slow', type)).toBe(0);
      expect(holdMs('fast', type)).toBe(0);
    }
  });
});

describe('D1 逐值快照', () => {
  it('慢档与快档每个通知的停留毫秒与决策档逐项一致', () => {
    expect(HOLD_MS.slow).toEqual({
      [Notify.TurnStart]: 450,
      [Notify.CardsDrawn]: 400,
      [Notify.CardUsed]: 1200,
      [Notify.CardResponded]: 1000,
      [Notify.CardsDiscarded]: 600,
      [Notify.CardsObtained]: 500,
      [Notify.AmazingGracePicked]: 420,
      [Notify.AmazingGraceFinished]: 700,
      [Notify.EquipChanged]: 550,
      [Notify.DelayedTrickPlaced]: 500,
      [Notify.SkillUsed]: 650,
      [Notify.HpRecovered]: 500,
      [Notify.DyingEntered]: 600,
      [Notify.Nullified]: 650,
      [Notify.Died]: 800,
      [Notify.JudgeFinished]: 1300,
      [Notify.DamageTaken]: 700,
      [Notify.HpLost]: 700,
      [Notify.TurnEnd]: 450,
    });
    expect(HOLD_MS.fast).toEqual({
      [Notify.TurnStart]: 250,
      [Notify.CardsDrawn]: 200,
      [Notify.CardUsed]: 700,
      [Notify.CardResponded]: 700,
      [Notify.CardsDiscarded]: 300,
      [Notify.CardsObtained]: 250,
      [Notify.AmazingGracePicked]: 200,
      [Notify.AmazingGraceFinished]: 360,
      [Notify.EquipChanged]: 300,
      [Notify.DelayedTrickPlaced]: 250,
      [Notify.SkillUsed]: 350,
      [Notify.HpRecovered]: 450,
      [Notify.DyingEntered]: 350,
      [Notify.Nullified]: 350,
      [Notify.Died]: 450,
      [Notify.JudgeFinished]: 900,
      [Notify.DamageTaken]: 450,
      [Notify.HpLost]: 450,
      [Notify.TurnEnd]: 300,
    });
  });
});
