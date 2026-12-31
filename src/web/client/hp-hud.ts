/**
 * phase49 M2 · 动态气血 HUD 纯模型。
 *
 * 只读服务端每帧投影的 hp/maxHp/alive/dying/buqu；不推断规则、不读引擎、不碰 DOM/计时/随机。
 * 亮格数与颜色是视觉 derived state；数字始终保留权威真实 hp（含负值/超上限），ARIA 同步文字说明。
 */
import type { PlayerView } from '../../protocol';

export type HpSlotState = 'on' | 'off';
export type HpMeterState = 'normal' | 'danger' | 'dying' | 'buqu' | 'dead';

export type HpMeterPlayerView = Pick<PlayerView, 'hp' | 'maxHp' | 'alive' | 'dying' | 'buqu'>;

export interface HpMeterInput {
  readonly hp: number;
  readonly maxHp: number;
  readonly alive: boolean;
  readonly dying: boolean;
  readonly buqu: readonly unknown[];
}

export interface HpMeterModel {
  /** 长度恰为规范上限 N；前 lit 个为 on、其余 off（濒死/不屈/阵亡全 off）。 */
  readonly slots: readonly HpSlotState[];
  readonly lit: number;
  readonly max: number;
  /** 权威显示数字（规范化整数）如 `3/4`、`-1/3`、`4/3`。 */
  readonly text: string;
  readonly displayHp: number;
  readonly state: HpMeterState;
  /** 可直接挂到 .hp-hud 的类：'' | is-danger | is-dying | is-buqu | is-dead。 */
  readonly stateClass: '' | 'is-danger' | 'is-dying' | 'is-buqu' | 'is-dead';
  readonly hasBuqu: boolean;
  readonly ariaValueNow: number;
  readonly ariaValueMax: number;
  readonly ariaValueMin: 0;
  readonly ariaValueText: string;
}

function safeInt(value: number): number {
  return Number.isFinite(value) ? Math.trunc(value) : 0;
}

export function describeHp(player: HpMeterInput): HpMeterModel {
  const max = Math.max(0, safeInt(player.maxHp));
  const hp = safeInt(player.hp);
  const living = player.alive !== false;
  const buquCount = player.buqu.length;
  const hasBuquCards = buquCount > 0;
  const clampValue = Math.min(max, Math.max(0, hp));

  let state: HpMeterState;
  let lit: number;
  let stateClass: HpMeterModel['stateClass'];
  if (!living) {
    state = 'dead'; lit = 0; stateClass = 'is-dead';
  } else if (player.dying === true) {
    state = 'dying'; lit = 0; stateClass = 'is-dying';
  } else if (hasBuquCards && hp <= 0) {
    state = 'buqu'; lit = 0; stateClass = 'is-buqu';
  } else if (hp <= 0) {
    // 权威投影异常/过渡帧的后备：活着但无体力且没有不屈牌，不显示负亮格，按濒死警示。
    state = 'dying'; lit = 0; stateClass = 'is-dying';
  } else if (hp === 1 && max >= 3) {
    state = 'danger'; lit = Math.min(1, max); stateClass = 'is-danger';
  } else {
    state = 'normal'; lit = clampValue; stateClass = '';
  }

  const slots: HpSlotState[] = Array.from({ length: max }, (_, index) => (index < lit ? 'on' : 'off'));
  const hasBuqu = living && hasBuquCards;
  const alertOrDead = state === 'dead' || state === 'dying' || state === 'buqu';
  let ariaValueText: string;
  if (state === 'dead') ariaValueText = `已阵亡，体力 ${hp}，上限 ${max}`;
  else if (state === 'dying') ariaValueText = `当前体力 ${hp}，上限 ${max}，濒死`;
  else if (state === 'buqu') ariaValueText = `当前体力 ${hp}，上限 ${max}，不屈中，不屈牌 ${buquCount} 张`;
  else if (state === 'danger') ariaValueText = `当前体力 ${hp}，上限 ${max}，体力告急`;
  else ariaValueText = `当前体力 ${hp}，上限 ${max}${hp > max ? '，超过上限仅亮至上限' : ''}`;

  return {
    slots,
    lit,
    max,
    text: `${hp}/${max}`,
    displayHp: hp,
    state,
    stateClass,
    hasBuqu,
    ariaValueNow: alertOrDead ? 0 : lit,
    ariaValueMax: max,
    ariaValueMin: 0,
    ariaValueText,
  };
}
