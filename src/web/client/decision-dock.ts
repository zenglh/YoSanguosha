import type { PromptBody } from '../../protocol';
import { skillLabel } from '../../shared/names';
import type { TimerDisplay } from './timers';

/**
 * phase52 · 技能发动提示右下决策签（纯模型）。
 *
 * 全部 `invoke-skill` 都由决策签接管，按 `kind` 分流，不靠穷举句/技能 key：
 * - short：权威横幅恰为 `是否发动技能：【X】？`（通用触发/装备/未知回退）或 `是否继续发动【X】？`（洛神续问），
 *   引导句/技能名从权威文本拆出，保留原紧凑签外观。
 * - long：其余全部带规则/成本/括号提示的技能发动说明（含未来新文案/未知技能），标题技能名由 skillLabel
 *   对权威 skill key 求解（未知稳健回退），正文 text 原样保留权威 banner 全文、不截断不改写。
 * 两种变体共用同一 TimerDisplay；无活动询问或非 invoke-skill 返回 undefined。
 */
export type DecisionDockVariant = 'short' | 'long';

export interface SkillDecisionDockView {
  readonly variant: DecisionDockVariant;
  readonly requestId: string;
  /** 协议里的技能 key（仅作 data 属性/排查，不用于短句分类） */
  readonly skill: string;
  /** 引导句（不含技能名）：是否发动技能 / 是否继续发动 */
  readonly lead: string;
  /** 含括号的技能名原文：短句取权威横幅捕获；长句取 skillLabel(skill) 回退；原样保留全部字符 */
  readonly skillName: string;
  /** 服务端权威横幅全文（短句=问句原文；长句=标题外全部规则/成本原文，同时供 aria-label 与正文） */
  readonly text: string;
  /** 时限小纸签文字：不限时 / 剩余 N 秒；无时限显示时为空串 */
  readonly timerLabel: string;
  readonly timerMode: 'none' | 'unlimited' | 'finite';
  readonly countdownMs?: number;
}

const SHORT_INVOKE_FORMS: readonly { readonly pattern: RegExp; readonly lead: string }[] = [
  { pattern: /^是否发动技能：(【[^【】]+】)？$/u, lead: '是否发动技能' },
  { pattern: /^是否继续发动(【[^【】]+】)？$/u, lead: '是否继续发动' },
];

/** 从权威横幅文本识别短技能发动询问（仅用于选紧凑变体，不再排除其它 invoke-skill）。 */
export function parseShortSkillInvoke(text: string): { readonly lead: string; readonly skillName: string } | undefined {
  for (const form of SHORT_INVOKE_FORMS) {
    const match = form.pattern.exec(text);
    if (match?.[1]) return { lead: form.lead, skillName: match[1] };
  }
  return undefined;
}

/** 长说明变体的标题技能名：由权威 skill key 查现有共享目录，未知 key 稳健回退且绝不产生 undefined。 */
export function longSkillName(skill: string, text: string): string {
  const label = typeof skill === 'string' ? skillLabel(skill).trim() : '';
  if (label) return `【${label}】`;
  const bracketed = /【([^【】]+)】/.exec(text);
  return bracketed?.[1] ? `【${bracketed[1]}】` : '技能';
}

export function buildSkillDecisionDock(
  request: PromptBody | undefined,
  display: TimerDisplay,
  requestId: string,
): SkillDecisionDockView | undefined {
  if (!request || request.kind !== 'invoke-skill') return undefined;
  const text = request.view.banner.text;
  const short = parseShortSkillInvoke(text);
  const timerLabel = display.mode === 'none' ? '' : (display.countdownLabel ?? '');
  const timer = {
    timerLabel,
    timerMode: display.mode,
    ...(display.countdownMs !== undefined ? { countdownMs: display.countdownMs } : {}),
  } as const;
  if (short) {
    return {
      variant: 'short',
      requestId,
      skill: request.skill,
      lead: short.lead,
      skillName: short.skillName,
      text,
      ...timer,
    };
  }
  return {
    variant: 'long',
    requestId,
    skill: request.skill,
    lead: '是否发动技能',
    skillName: longSkillName(request.skill, text),
    text,
    ...timer,
  };
}
