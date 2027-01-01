import type { PlayCandidate, PlayerView, PromptBody } from '../../protocol';
import { skillLabel } from '../../shared/names';
import { generalEntry, skillDescription } from './info';
import type { TooltipModel } from './info';

/**
 * 武将技能按钮 / 丈八蛇矛入口（R4 → phase46 B 纯层）。
 * 只读 PlayerView（generalId/isLord/equips）、当前 prompt 的 candidates/activeSkills/invoke skill
 * 与静态 generals/skills 目录；可用性只信服务端候选，不查 Room / engine。
 */

/**
 * phase51 F51-01：出牌阶段可产出 viewAs 候选的转化技（静态技能集，来源为规则引擎既有实现，不读 engine、不猜牌名）：
 * - `src/engine/general-skills.ts` viewAsSkill `play:true`：wusheng / longdan / qixi / guose；extraUsableCards：luanji / shuangxiong
 * - `src/engine/batch8-skills.ts` playableViewAs / extraUsableCards：huoji / duanliang / lianhuan
 * 仅响应时机才可转化的 qingguo / kanpo / jijiu 不在此列：出牌阶段无候选时说的是时机而非「没有可转化的牌」。
 * lijian / jijiang / Spear 不是本表技能按钮的 viewAs 候选来源，不改其文案。
 */
export const PLAY_CONVERTIBLE_SKILLS: readonly string[] = ['wusheng', 'longdan', 'qixi', 'guose', 'luanji', 'shuangxiong', 'huoji', 'duanliang', 'lianhuan'];

/** 该技能是否属于出牌阶段可因缺少合适源牌而没有候选的转化技（F51-01 文案分类唯一入口）。 */
export function isPlayConvertibleSkill(skill: string): boolean {
  return PLAY_CONVERTIBLE_SKILLS.includes(skill);
}

export type SkillAction = 'active' | 'viewAs' | 'invoke' | 'disabled';

export interface SkillButtonView {
  readonly skill: string;
  readonly label: string;
  readonly description: string;
  readonly action: SkillAction;
  /** 悬停 / 无障碍说明：可用原因或不可用原因（完整句，aria-label 与 title 语义沿用） */
  readonly reason: string;
  /** phase51：技能纸签底部一行短提示（操作方式或简短不可用原因，不改写/截断技能说明原文） */
  readonly shortReason: string;
  readonly enabled: boolean;
  /** viewAs 技能模式进行中：按钮按下态（aria-pressed）；其它动作恒不设 */
  readonly pressed?: boolean;
}

export function isPlayLikePrompt(prompt: PromptBody | undefined): prompt is Extract<PromptBody, { kind: 'play' | 'use-card' }> {
  return prompt?.kind === 'play' || prompt?.kind === 'use-card';
}

/** 当前 prompt 里的主动技能（v2 只有 play prompt 带 activeSkills；label 由服务端给） */
export function activeSkillsOfPrompt(prompt: PromptBody | undefined): readonly { readonly skill: string; readonly label: string }[] {
  if (prompt?.kind !== 'play') return [];
  return prompt.activeSkills;
}

/**
 * 玩家自己的武将技能按钮（手牌左侧）：
 * - active：当前 play prompt 的 activeSkills 里有它（label 用服务端的目录中文）；
 * - invoke：prompt.kind==='invoke-skill' 且 skill 相同；
 * - viewAs：当前候选确有 viewAs.skill===key 的转化候选；
 * - 其余置灰并给原因（被动/锁定/触发或当前没有可转化牌）。
 */
export function buildSkillButtons(
  player: Pick<PlayerView, 'generalId' | 'isLord' | 'equips'>,
  prompt: PromptBody | undefined,
  candidates: readonly PlayCandidate[],
  activeViewAsSkill?: string,
): SkillButtonView[] {
  const general = player.generalId ? generalEntry(player.generalId) : undefined;
  if (!general) return [];
  const keys: string[] = [...(general.skills ?? [])];
  if (player.isLord && general.lordSkill) keys.push(general.lordSkill);
  const activeOptions = activeSkillsOfPrompt(prompt);
  const activeKeys = activeOptions.map((option) => option.skill);
  for (const key of activeKeys) if (!keys.includes(key)) keys.push(key);
  const out: SkillButtonView[] = [];
  for (const key of keys) {
    const activeOption = activeOptions.find((option) => option.skill === key);
    const label = activeOption?.label ?? skillLabel(key);
    const description = skillDescription(key);
    const viewAsCount = candidates.filter((each) => each.viewAs?.skill === key).length;
    if (activeOption) {
      out.push({ skill: key, label, description, action: 'active', enabled: true, reason: `点击或按 Q 发动【${label}】`, shortReason: '点击或按 Q 发动' });
    } else if (prompt?.kind === 'invoke-skill' && prompt.skill === key) {
      out.push({ skill: key, label, description, action: 'invoke', enabled: true, reason: `点击或按 Q 确认发动【${label}】`, shortReason: '点击或按 Q 确认发动' });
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
        shortReason: pressed ? '选牌中 · 再次点击、按 Q 或 Esc 退出' : '点击或按 Q 在当前手牌中选牌',
      });
    } else {
      // phase51 F51-01：不可用原因按技能真实类型与当前询问区分，不再只看 activeKeys 是否为空。
      // - longdan：沿用既有专用说明与短提示（任何时机都提示没有可转化牌）；
      // - 其它出牌阶段转化技（庞统连环/甘宁奇袭/卧龙火计/关羽武圣/大乔国色/徐晃断粮/袁绍乱击/颜良文丑双雄）：
      //   只有在 play/use-card 询问里候选为 0 才确定是「没有可转化的牌」；非 play 询问仍说时机中性短语；
      // - 被动/触发/主动条件不足/仅响应时机可转化的看破·倾国·急救：保留时机中性短语，不误报没有可转化牌。
      const poolConvertibleMissing = key !== 'longdan' && isPlayLikePrompt(prompt) && isPlayConvertibleSkill(key);
      const reason =
        key === 'longdan'
          ? '当前没有可转化的牌：出牌阶段需有【闪】当【杀】，响应时需有【杀】当【闪】等合法候选'
          : poolConvertibleMissing
            ? `当前没有【${label}】的可转化候选`
            : activeKeys.length === 0
              ? `当前不可发动【${label}】：被动/触发技能由引擎在时机到时询问，或尚未到可主动发起的时机`
              : `当前不可发动【${label}】：当前不满足发动条件或尚未到可主动发起的时机`;
      const shortReason = key === 'longdan' || poolConvertibleMissing ? '当前没有可转化的牌' : '当前时机不可主动发动';
      out.push({ skill: key, label, description, action: 'disabled', enabled: false, reason, shortReason });
    }
  }
  return out;
}

/**
 * phase51：武将技能按钮悬停/聚焦的紧凑纸签模型（纯函数）。
 * 技能说明原文来自 skills.json 完整保留（不截断）；状态/操作只给一行短句；色调随可用/选牌中/不可用变化。
 */
export function skillButtonTooltip(button: SkillButtonView): TooltipModel {
  const tone: 'ready' | 'active' | 'blocked' = !button.enabled ? 'blocked' : button.pressed === true ? 'active' : 'ready';
  const subtitle = !button.enabled ? '当前不可用' : button.pressed === true ? '选牌中' : button.action === 'viewAs' ? '可转化' : '可发动';
  return {
    variant: 'skill',
    tone,
    kind: '武将技能',
    title: button.label,
    subtitle,
    sections: button.description ? [{ text: button.description }] : [],
    hint: button.shortReason,
  };
}

// ── 丈八蛇矛：入口判定（相位 43 统一原位计划；v2 只看 viewAs.skill==='Spear'） ──

/** 自己装备区的武器牌若是丈八蛇矛则返回它（CardView 纯值） */
export function equippedActiveWeapon(player: Pick<PlayerView, 'equips'>): PlayerView['equips'][number]['card'] | undefined {
  const weapon = player.equips.find((each) => each.slot === 'weapon')?.card;
  return weapon?.objectName === 'Spear' ? weapon : undefined;
}

/** 当前候选里由丈八蛇矛生成的虚拟【杀】（显式 viewAs.skill='Spear'，不猜负 id/牌名） */
export function spearCandidates(candidates: readonly PlayCandidate[]): readonly PlayCandidate[] {
  return candidates.filter((each) => each.viewAs?.skill === 'Spear');
}

/**
 * 只有自己装备丈八蛇矛且当前出牌/用牌询问的候选里确实给出 Spear 虚拟【杀】时，才能从武器槽进入同一原位模式。
 * 响应求杀（discard count=2 viewAs）不是 play/use-card 询问，仍走原位选两张+确定，不在此入口。
 */
export function canArmWeapon(
  player: Pick<PlayerView, 'equips'>,
  prompt: PromptBody | undefined,
  candidates: readonly PlayCandidate[],
): boolean {
  if (!equippedActiveWeapon(player)) return false;
  if (!isPlayLikePrompt(prompt)) return false;
  return spearCandidates(candidates).length > 0;
}

// ── 判定牌横置：DOM class/属性由纯函数给出，单测可断言 ─────────────────────
export const JUDGE_TAP_CLASS = 'judge-tapped';
export const JUDGE_TAP_ORIENTATION = 'tapped-90';

export function judgeTapAttrs(): { className: string; orientation: string } {
  return { className: JUDGE_TAP_CLASS, orientation: JUDGE_TAP_ORIENTATION };
}
