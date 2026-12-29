import rawSkills from '../data/skills.json';
import { generalOf } from '../engine';
import type { Card, CardCandidate, Player } from '../engine';
import { skillLabel } from './names';
import type { UiRequest } from './request';

/**
 * R4 Web 交互的纯逻辑（不碰 DOM，可在 node 直接单测）：
 *  - 玩家武将技能按钮：按当前引擎询问与候选给出可用/禁用原因；只选择引擎已经给出的真实候选，不伪造虚拟牌。
 *  - 丈八蛇矛待选牌：UI 只记录点选的两张实体手牌，再匹配引擎 `use-card` 候选里真实生成的
 *    Spear 虚拟【杀】（虚拟牌 id<0、objectName=slash、subcards 恰为两张；引擎的 spearPairs 不设
 *    viewAsSkill）。确认仍走 `playAnswer → humanAgent.submit → room.useCard`。
 *  - 判定牌横置 class/属性常量。
 */

interface SkillRow {
  readonly objectName: string;
  readonly name: string;
  readonly desc?: string;
}

const SKILL_DESC = new Map<string, string>(
  (rawSkills as readonly SkillRow[]).map((row) => [row.objectName, row.desc ?? '']),
);

export type SkillAction = 'active' | 'viewAs' | 'invoke' | 'disabled';

export interface SkillButtonView {
  readonly skill: string;
  readonly label: string;
  readonly description: string;
  readonly action: SkillAction;
  /** 悬停 / 无障碍说明：可用原因或不可用原因 */
  readonly reason: string;
  readonly enabled: boolean;
}

/** 当前出牌询问里的 activeSkills */
export function activeSkillsOfRequest(request: UiRequest | undefined): readonly string[] {
  if (request?.kind !== 'use-card') return [];
  return ((request.req as { activeSkills?: readonly { skill: string }[] }).activeSkills ?? []).map((o) => o.skill);
}

/**
 * 玩家自己的武将技能按钮（手牌左侧展示）。
 * - activeSkills：点击走现有 onSkillClick → humanAgent.submit({skill}) → room.invokeActiveSkill；
 * - skill-invoke：引擎正问是否发动该技能，点击 = 现有确认发动 submitCurrent(true)；
 * - viewAs（如龙胆）：只在当前引擎候选里确有 `viewAsSkill===skill` 的虚拟牌时可用，点击选中该真实候选；
 * - 其余（被动/锁定/触发技能或当前没有可转化牌）置灰并给出原因。
 */
export function buildSkillButtons(
  human: Pick<Player, 'generalId' | 'isLord'>,
  request: UiRequest | undefined,
  playable: readonly CardCandidate[],
): SkillButtonView[] {
  const general = human.generalId ? generalOf(human.generalId) : undefined;
  if (!general) return [];
  const keys: string[] = [...(general.skills ?? [])];
  if (human.isLord && general.lordSkill) keys.push(general.lordSkill);
  const active = activeSkillsOfRequest(request);
  for (const key of active) if (!keys.includes(key)) keys.push(key);
  const out: SkillButtonView[] = [];
  for (const key of keys) {
    const label = skillLabel(key);
    const description = SKILL_DESC.get(key) ?? '';
    const viewAsCount = playable.filter((each) => each.card.viewAsSkill === key).length;
    if (active.includes(key)) {
      out.push({ skill: key, label, description, action: 'active', enabled: true, reason: `点击或按 Q 发动【${label}】` });
    } else if (request?.kind === 'skill-invoke' && request.skill === key) {
      out.push({ skill: key, label, description, action: 'invoke', enabled: true, reason: `点击或按 Q 确认发动【${label}】` });
    } else if (viewAsCount > 0) {
      out.push({
        skill: key,
        label,
        description,
        action: 'viewAs',
        enabled: true,
        reason: `点击或按 Q：选择引擎给出的 ${viewAsCount} 个【${label}】转化候选之一`,
      });
    } else {
      const reason =
        key === 'longdan'
          ? '当前没有可转化的牌：出牌阶段需有【闪】当【杀】，响应时需有【杀】当【闪】等合法候选'
          : active.length === 0 && key !== 'longdan'
            ? `当前不可发动【${label}】：被动/触发技能由引擎在时机到时询问，或尚未到可主动发起的时机`
            : `当前没有【${label}】的可转化候选`;
      out.push({ skill: key, label, description, action: 'disabled', enabled: false, reason });
    }
  }
  return out;
}

/** 点击 viewAs 技能按钮：取引擎给出的第一个该技能虚拟候选（未改写牌名/子牌/目标） */
export function firstViewAsCandidate(skill: string, playable: readonly CardCandidate[]): Card | undefined {
  return playable.find((each) => each.card.viewAsSkill === skill)?.card;
}

// ── 丈八蛇矛真实引擎候选交互 ────────────────────────────────────────────────

export interface WeaponModeState {
  readonly weapon: 'Spear';
  /** 已点选的实体手牌 id，按点击顺序；最多 2 张 */
  readonly pickedIds: readonly number[];
}

export const idleWeaponMode: WeaponModeState | null = null;

export function equippedActiveWeapon(human: Pick<Player, 'equips'>): Card | undefined {
  const weapon = human.equips.get('weapon');
  return weapon?.objectName === 'Spear' ? weapon : undefined;
}

/** 引擎 spearPairs 生成的虚拟【杀】特征：id<0、slash、恰好两张子牌（它不设置 viewAsSkill）。 */
export function isSpearVirtualCard(card: Pick<Card, 'id' | 'objectName' | 'subcards'>): boolean {
  return card.id < 0 && card.objectName === 'slash' && card.subcards?.length === 2;
}

export function spearCandidates(playable: readonly CardCandidate[]): Card[] {
  return playable.filter((each) => isSpearVirtualCard(each.card)).map((each) => each.card);
}

/**
 * 只有在自己的普通出牌询问里、装备了丈八蛇矛且引擎确实给出至少一个 Spear 虚拟【杀】候选时才能进入待选。
 * 借刀/青龙追刀（purpose 非空）或响应求杀等窗口仍走原有候选点选，不从此处伪造入口。
 */
export function canArmWeapon(
  human: Pick<Player, 'equips'>,
  request: UiRequest | undefined,
  playable: readonly CardCandidate[],
): boolean {
  if (!equippedActiveWeapon(human)) return false;
  if (request?.kind !== 'use-card' || request.req.purpose !== undefined) return false;
  return spearCandidates(playable).length > 0;
}

export function armWeapon(): WeaponModeState {
  return { weapon: 'Spear', pickedIds: [] };
}

/** 点手牌：已选则取消；未满 2 且属于真实手牌则加入；满 2 后点未选牌忽略（先取消再重选）。 */
export function toggleWeaponPick(
  state: WeaponModeState | null,
  handIds: readonly number[],
  cardId: number,
): WeaponModeState | null {
  if (!state) return null;
  if (state.pickedIds.includes(cardId)) {
    return { ...state, pickedIds: state.pickedIds.filter((id) => id !== cardId) };
  }
  if (state.pickedIds.length >= 2) return state;
  if (!handIds.includes(cardId)) return state;
  return { ...state, pickedIds: [...state.pickedIds, cardId] };
}

/**
 * 在引擎已经生成的候选里找与两张已选实体手牌对应的 Spear 虚拟【杀】。
 * 子牌集合比较不关心顺序；不会在 UI 侧新建/改写任何牌。
 */
export function weaponCandidateForPick(
  playable: readonly CardCandidate[],
  state: WeaponModeState | null,
): CardCandidate | undefined {
  if (!state || state.pickedIds.length !== 2) return undefined;
  const [a, b] = state.pickedIds;
  return playable.find((each) => {
    const subs = each.card.subcards;
    if (!isSpearVirtualCard(each.card) || !subs || subs.length !== 2) return false;
    return (subs[0] === a && subs[1] === b) || (subs[0] === b && subs[1] === a);
  });
}

/** 武器待选提示（主 UI 以 BannerView 展示） */
export function weaponBannerText(
  state: WeaponModeState | null,
  candidate: CardCandidate | undefined,
  selectedTargets: number,
  confirmable: boolean,
): string {
  if (!state) return '';
  const n = state.pickedIds.length;
  if (n === 0) return '丈八蛇矛：请选择 2 张手牌当【杀】使用（已选 0/2；Esc 或再次点击武器取消）';
  if (n === 1) return '丈八蛇矛：已选 1/2，还需选择 1 张手牌（只选 1 张不能确认；可点已选牌取消重选）';
  if (!candidate) return '丈八蛇矛：已选 2 张，但引擎当前没有对应的【杀】候选';
  if (!confirmable) {
    return selectedTargets === 0
      ? '丈八蛇矛：已选 2/2，转化【杀】已就绪——请点击目标角色，再右键确认或点确定'
      : '丈八蛇矛：已选 2/2，目标尚未满足【杀】的要求，请补全目标';
  }
  return '丈八蛇矛：已选 2/2，可右键确认或点击确定，将两张手牌当【杀】使用';
}

// ── 判定牌横置：DOM class/属性由纯函数给出，单测可断言 ─────────────────────

export const JUDGE_TAP_CLASS = 'judge-tapped';
export const JUDGE_TAP_ORIENTATION = 'tapped-90';

export function judgeTapAttrs(): { className: string; orientation: string } {
  return { className: JUDGE_TAP_CLASS, orientation: JUDGE_TAP_ORIENTATION };
}
