import type { GameEvent, StateChangeMotion } from '../../protocol';

/**
 * 牌桌节拍（phase38；phase46 改键为协议 v2 event.kind / motion，数值逐项不变）。
 * 只收录需要停留的可见事件；其余返回 0。本模块不碰 DOM / 存储 / 时钟。
 */

export type Pace = 'fast' | 'slow';

export const DEFAULT_PACE: Pace = 'slow';

/** 档位在 localStorage 里的键（`?pace=fast|slow` 优先于它；读写由 app 注入完成） */
export const PACE_STORAGE_KEY = 'sgs.table.pace';

/**
 * 每个可见事件键的停留毫秒。键：
 * - 普通事件用 v2 `event.kind`（turn-started / card-used / …）；
 * - `state-changed` 用 v2 `motion`（cards-drawn / cards-discarded / …）。
 * 数值与旧 Notify 表逐项一致（docs/decisions/20261229-牌桌节拍与过程反馈.md D1）。
 */
export type HoldKey =
  | 'turn-started'
  | 'turn-ended'
  | 'card-used'
  | 'card-responded'
  | 'grace-picked'
  | 'grace-finished'
  | 'skill-used'
  | 'hp-recovered'
  | 'dying-entered'
  | 'died'
  | 'judge-finished'
  | 'damage'
  | 'hp-lost'
  | 'cards-drawn'
  | 'cards-discarded'
  | 'cards-obtained'
  | 'equip-changed'
  | 'delayed-trick-placed'
  | 'nullified';

export const HOLD_MS: Readonly<Record<Pace, Readonly<Partial<Record<HoldKey, number>>>>> = {
  slow: {
    'turn-started': 450,
    'cards-drawn': 400,
    'card-used': 1200,
    'card-responded': 1000,
    'cards-discarded': 600,
    'cards-obtained': 500,
    // phase42 五谷：亮出全部停一下看全；每次公开「已选」停一下看清谁选哪张；整批入手后整体停留。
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
  },
  fast: {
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
    // 绿色 +N 飘字动画 0.45s：快档也必须停满，否则数字没飘完就被清掉
    'hp-recovered': 450,
    'dying-entered': 350,
    nullified: 350,
    died: 450,
    'judge-finished': 900,
    damage: 450,
    'hp-lost': 450,
    'turn-ended': 300,
  },
};

/** 五谷丰登「亮出全部」的停留（仅 cards-revealed(reason=amazing_grace)，快慢专属）。 */
export const AMAZING_GRACE_REVEAL_MS: Readonly<Record<Pace, number>> = { slow: 600, fast: 260 };

export function amazingGraceRevealHoldMs(pace: Pace): number {
  return AMAZING_GRACE_REVEAL_MS[pace];
}

/** 事件 → 节拍键；无停留的事件返回 undefined。`grace-distribution` 自身不单独停留（等 grace-finished 整批）。 */
export function holdKeyFor(event: Pick<GameEvent, 'kind'> & { readonly motion?: StateChangeMotion; readonly reason?: string }): HoldKey | undefined {
  if (event.kind === 'state-changed') {
    if (event.motion === 'grace-distribution' || event.motion === undefined) return undefined;
    switch (event.motion) {
      case 'cards-drawn':
      case 'cards-discarded':
      case 'cards-obtained':
      case 'equip-changed':
      case 'delayed-trick-placed':
      case 'nullified':
        return event.motion;
      default:
        return undefined;
    }
  }
  if (event.kind === 'cards-revealed') return undefined;
  switch (event.kind) {
    case 'turn-started':
    case 'turn-ended':
    case 'card-used':
    case 'card-responded':
    case 'grace-picked':
    case 'grace-finished':
    case 'skill-used':
    case 'hp-recovered':
    case 'dying-entered':
    case 'died':
    case 'judge-finished':
    case 'damage':
    case 'hp-lost':
      return event.kind;
    default:
      return undefined;
  }
}

/** 该事件在当前档位下的停留毫秒；未收录返回 0。 */
export function eventHoldMs(pace: Pace, event: GameEvent): number {
  if (event.kind === 'cards-revealed' && event.reason === 'amazing_grace') return amazingGraceRevealHoldMs(pace);
  const key = holdKeyFor(event);
  if (key === undefined) return 0;
  return HOLD_MS[pace][key] ?? 0;
}

/** 该节拍键在当前档位下的停留时长；未收录返回 0 */
export function holdMs(pace: Pace, key: HoldKey): number {
  return HOLD_MS[pace][key] ?? 0;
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
