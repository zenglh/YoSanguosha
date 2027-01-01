import rawCards from '../../data/cards.json';
import rawEquips from '../../data/equips.json';
import rawGenerals from '../../data/generals.json';
import rawSkills from '../../data/skills.json';
import rawVirtualCards from '../../data/virtual-cards.json';
import { cardName, kingdomLabel, slotLabel } from '../../shared/names';

/**
 * 悬停信息卡的数据模型（纯函数，不碰 DOM / engine；phase46 B 直查静态 JSON 目录）。
 * 入参只用 protocol PlayerView / 普通结构值，不持任何活对象。
 */

export interface TooltipSection {
  readonly heading?: string;
  readonly text: string;
}

export interface TooltipModel {
  readonly kind: string;
  readonly title: string;
  readonly subtitle?: string;
  readonly sections: readonly TooltipSection[];
  /** phase51：紧凑武将技能纸签（仅技能按钮悬停/聚焦）；缺省为既有整卡/装备/选将纸签排版。 */
  readonly variant?: 'skill';
  /** phase51：技能纸签状态色调（可发动 / 选牌中 / 当前不可用）。 */
  readonly tone?: 'ready' | 'active' | 'blocked';
  /** phase51：技能纸签底部的简短操作提示或不可用原因（完整版仍在 aria-label / SkillButtonView.reason）。 */
  readonly hint?: string;
}

interface CardRow {
  readonly objectName: string;
  readonly name: string;
  readonly desc?: string;
}

interface SkillRow {
  readonly objectName: string;
  readonly name: string;
  readonly desc: string;
}

interface EquipRow {
  readonly objectName: string;
  readonly slot: string;
  readonly range?: number;
}

interface GeneralRow {
  readonly objectName: string;
  readonly name: string;
  readonly kingdom: string;
  readonly maxHp: number;
  readonly skills?: readonly string[];
  readonly lordSkill?: string;
}

const CARD_DESC = new Map<string, string>(
  [...(rawCards as readonly CardRow[]), ...(rawVirtualCards as readonly CardRow[])]
    .filter((row) => typeof row.desc === 'string')
    .map((row) => [row.objectName, row.desc as string]),
);
const SKILL_DESC = new Map<string, string>(
  (rawSkills as readonly SkillRow[]).map((row) => [row.objectName, row.desc]),
);
const SKILL_TITLE = new Map<string, string>(
  (rawSkills as readonly SkillRow[]).map((row) => [row.objectName, row.name]),
);
const EQUIP_META = new Map<string, EquipRow>(
  (rawEquips as readonly EquipRow[]).map((row) => [row.objectName, row]),
);
const GENERAL_ROW = new Map<string, GeneralRow>(
  (rawGenerals as readonly GeneralRow[]).map((row) => [row.objectName, row]),
);

/** 武将目录条目（只读纯值；静态 JSON） */
export function generalEntry(objectName: string): GeneralRow | undefined {
  return GENERAL_ROW.get(objectName);
}

/** 技能静态说明（技能按钮悬停用） */
export function skillDescription(skill: string): string {
  return SKILL_DESC.get(skill) ?? '';
}

/** 武将信息：名称/势力/体力/技能（技能来自 generals.json 的 skills + lordSkill，描述来自 skills.json） */
export function generalTooltip(
  player: Pick<{ generalId: string | null; name: string; hp: number; maxHp: number; isLord: boolean }, 'generalId' | 'name' | 'hp' | 'maxHp' | 'isLord'>,
): TooltipModel | undefined {
  const entry = player.generalId ? GENERAL_ROW.get(player.generalId) : undefined;
  if (!entry) return undefined;
  const skillKeys = [...(entry.skills ?? []), ...(player.isLord && entry.lordSkill ? [entry.lordSkill] : [])];
  const sections: TooltipSection[] = skillKeys.map((key) => ({
    heading: SKILL_TITLE.get(key) ?? key,
    text: SKILL_DESC.get(key) ?? '',
  }));
  const hp = Math.max(0, player.hp);
  return {
    kind: player.isLord ? '武将 · 主公' : '武将',
    title: entry.name,
    subtitle: `势力 ${kingdomLabel(entry.kingdom)} · 体力 ${hp} / ${player.maxHp}`,
    sections,
  };
}

/**
 * 选将候选的武将信息（phase41）：池内候选还没有身份/体力状态，展示权威表里的
 * 名称、势力、体力上限与全部技能——一般技能逐条列出，`lordSkill` 无论最终身份
 * 都展示并标注「主公技」；技能名与完整描述直接查 `skills.json`，不截断。
 */
export function generalCandidateTooltip(objectName: string): TooltipModel | undefined {
  const entry = GENERAL_ROW.get(objectName);
  if (!entry) return undefined;
  const sections: TooltipSection[] = [];
  for (const key of entry.skills ?? []) {
    sections.push({ heading: SKILL_TITLE.get(key) ?? key, text: SKILL_DESC.get(key) ?? '' });
  }
  if (entry.lordSkill) {
    const title = SKILL_TITLE.get(entry.lordSkill) ?? entry.lordSkill;
    sections.push({ heading: `${title}（主公技）`, text: SKILL_DESC.get(entry.lordSkill) ?? '' });
  }
  return {
    kind: '武将 · 候选',
    title: entry.name,
    subtitle: `势力 ${kingdomLabel(entry.kingdom)} · 体力上限 ${entry.maxHp}`,
    sections,
  };
}

/** 装备牌信息：名称/槽位/攻击范围/效果（cards.json + equips.json） */
export function equipmentTooltip(objectName: string): TooltipModel {
  const meta = EQUIP_META.get(objectName);
  const slot = meta ? slotLabel(meta.slot) : '';
  const range = meta?.range !== undefined ? ` · 攻击范围 ${meta.range}` : '';
  const desc = CARD_DESC.get(objectName) ?? '';
  const sections: TooltipSection[] = desc ? [{ heading: '牌面效果', text: desc }] : [];
  if (objectName === 'Spear') {
    sections.push({
      heading: '主动使用',
      text: '点击你装备区的丈八蛇矛进入待选牌：左键选择 2 张手牌当【杀】使用，再选择目标并右键确认/点确定。只选 1 张不能确认；Esc 或再次点击武器取消。',
    });
  }
  return {
    kind: '装备牌',
    title: cardName(objectName),
    ...(slot ? { subtitle: `${slot}${range}` } : {}),
    sections,
  };
}

/** 判定区牌信息：名称/延时锦囊类型/判定效果（实体牌查 cards.json，虚拟牌查 virtual-cards.json） */
export function judgmentTooltip(objectName: string): TooltipModel {
  const desc = CARD_DESC.get(objectName) ?? '';
  return {
    kind: '判定牌 · 延时锦囊',
    title: cardName(objectName),
    sections: desc ? [{ heading: '判定效果', text: desc }] : [],
  };
}
