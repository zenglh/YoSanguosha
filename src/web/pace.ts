import { Notify } from '../engine';

/**
 * 牌桌节拍（phase38）：集中定义每种通知在快/慢两档的停留时长。
 *
 * Web Presenter 的停留时长就是引擎 `await onNotify` 的全局节拍；引擎零改动。
 * `localStorage` 的读写只在 `main.ts` 里做并 try/catch，本文件不碰 DOM / 存储。
 */

/** 牌桌节拍档位：慢档（默认，过程反馈充分）/ 快档（接近原主干速度） */
export type Pace = 'fast' | 'slow';

export const DEFAULT_PACE: Pace = 'slow';

/** 档位在 `localStorage` 里的键（`?pace=fast|slow` 优先于它） */
export const PACE_STORAGE_KEY = 'sgs.table.pace';

/**
 * 各通知的停留时长（毫秒）。键用 `Notify` 的值，只收录需要停留的可见通知；
 * `PhaseChanged`、各类询问、`GameStart`、`AiThinking`、`GameOver` 等不收录，
 * `holdMs` 对它们返回 0。
 *
 * 数值严格照 `docs/decisions/20261229-牌桌节拍与过程反馈.md` 的 D1 表。
 */
export const HOLD_MS: Readonly<Record<Pace, Readonly<Partial<Record<Notify, number>>>>> = {
  slow: {
    [Notify.TurnStart]: 450,
    [Notify.CardsDrawn]: 400,
    [Notify.CardUsed]: 1200,
    [Notify.CardResponded]: 1000,
    [Notify.CardsDiscarded]: 600,
    [Notify.CardsObtained]: 500,
    // phase42 五谷：亮出全部停一下看全；每次公开「已选」停一下看清谁选哪张；整批入手后整体停留。
    // 发放批次内的逐张 CardsObtained 由 main 跳过 render/hold，由 Finished 统一刷新并停留。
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
  },
  fast: {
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
    // 绿色 +N 飘字动画 0.45s：快档也必须停满，否则数字没飘完就被清掉
    [Notify.HpRecovered]: 450,
    [Notify.DyingEntered]: 350,
    [Notify.Nullified]: 350,
    [Notify.Died]: 450,
    [Notify.JudgeFinished]: 900,
    [Notify.DamageTaken]: 450,
    [Notify.HpLost]: 450,
    [Notify.TurnEnd]: 300,
  },
};

/** 该通知在当前档位下的停留时长；未收录返回 0 */
export function holdMs(pace: Pace, type: Notify): number {
  return HOLD_MS[pace][type] ?? 0;
}

/**
 * phase42：五谷丰登「亮出全部」的停留。只对 `CardsRevealed(reason='amazing_grace')` 生效，
 * 不把再起/反间/火攻的亮牌拖慢；单独成表，不混入 HOLD_MS 的逐值快照。
 */
export const AMAZING_GRACE_REVEAL_MS: Readonly<Record<Pace, number>> = { slow: 600, fast: 260 };

export function amazingGraceRevealHoldMs(pace: Pace): number {
  return AMAZING_GRACE_REVEAL_MS[pace];
}

/** 只接受 'fast' / 'slow'，其余（含 null/undefined）返回 undefined */
export function parsePace(value: string | null | undefined): Pace | undefined {
  if (value === 'fast' || value === 'slow') return value;
  return undefined;
}

/** URL 合法值优先，其次存储值，否则默认慢档 */
export function resolvePace(urlValue: string | null | undefined, storedValue?: string | null): Pace {
  return parsePace(urlValue) ?? parsePace(storedValue) ?? DEFAULT_PACE;
}
