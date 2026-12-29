import rawSkills from '../data/skills.json';
import { generalOf } from '../engine';
import type { Card, CardCandidate, Player } from '../engine';
import { isSpearVirtualCard } from './card-plans';
import { skillLabel } from './names';
import type { UiRequest } from './request';

/**
 * R4 Web 交互的纯逻辑（不碰 DOM，可在 node 直接单测）：
 *  - 玩家武将技能按钮：按当前引擎询问与候选给出可用/禁用原因。转化技能（viewAs）点击后进入
 *    原位选牌模式（phase43，`card-plans.ts`），按钮只给按下态，不再替玩家选第一张候选。
 *  - 丈八蛇矛：候选识别与入口可用性（真实引擎候选里带 Spear 虚拟【杀】才可点武器进入同一模式）。
 *    phase43 起选牌状态统一归 `card-plans.ts`；此处只保留入口判定与判定牌常量。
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
  /** viewAs 技能模式进行中：按钮按下态（aria-pressed）；其它动作恒不设 */
  readonly pressed?: boolean;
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
 * - viewAs（如奇袭/龙胆）：当前引擎候选里确有 `viewAsSkill===skill` 的虚拟牌时可用；
 *   点击进入/退出该技能的原位选牌模式（`activeViewAsSkill` 给出按下态），不自动选牌；
 * - 其余（被动/锁定/触发技能或当前没有可转化牌）置灰并给出原因。
 */
export function buildSkillButtons(
  human: Pick<Player, 'generalId' | 'isLord'>,
  request: UiRequest | undefined,
  playable: readonly CardCandidate[],
  activeViewAsSkill?: string,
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
      const pressed = activeViewAsSkill === key;
      out.push({
        skill: key,
        label,
        description,
        action: 'viewAs',
        enabled: true,
        pressed,
        reason: pressed
          ? `【${label}】模式进行中：在原位高亮的手牌/装备中选择；再次点击、按 Q 或 Esc 退出`
          : `点击或按 Q 进入【${label}】模式：原位选择可转化的手牌/装备，不再克隆虚拟候选`,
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

// ── 丈八蛇矛：入口判定（选牌状态与匹配统一在 card-plans.ts） ─────────────────

export { isSpearVirtualCard };

export function equippedActiveWeapon(human: Pick<Player, 'equips'>): Card | undefined {
  const weapon = human.equips.get('weapon');
  return weapon?.objectName === 'Spear' ? weapon : undefined;
}

export function spearCandidates(playable: readonly CardCandidate[]): Card[] {
  return playable.filter((each) => isSpearVirtualCard(each.card)).map((each) => each.card);
}

/**
 * 只有自己的出牌询问里、装备了丈八蛇矛且引擎确实给出至少一个 Spear 虚拟【杀】候选时才能点武器
 * 进入模式。phase43 起不再克隆虚拟候选：借刀/青龙追刀/乱武等 `use-card` 窗口（`purpose` 非空）
 * 若引擎给了 Spear 候选，同样从武器进入同一模式选取两张实体手牌；目标与限制仍由候选自带。
 * 响应求杀（`discard count=2 viewAs`）不是 `use-card` 询问，仍走原位选两张+确定，不在此入口。
 */
export function canArmWeapon(
  human: Pick<Player, 'equips'>,
  request: UiRequest | undefined,
  playable: readonly CardCandidate[],
): boolean {
  if (!equippedActiveWeapon(human)) return false;
  if (request?.kind !== 'use-card') return false;
  return spearCandidates(playable).length > 0;
}

// ── 判定牌横置：DOM class/属性由纯函数给出，单测可断言 ─────────────────────

export const JUDGE_TAP_CLASS = 'judge-tapped';
export const JUDGE_TAP_ORIENTATION = 'tapped-90';

export function judgeTapAttrs(): { className: string; orientation: string } {
  return { className: JUDGE_TAP_CLASS, orientation: JUDGE_TAP_ORIENTATION };
}
