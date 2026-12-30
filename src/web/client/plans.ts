import type { PlayCandidate } from '../../protocol';
import { cardLabel, skillLabel } from '../../shared/names';

/**
 * phase43 原位选牌纯状态机 → phase46 B：输入协议 v2 `PlayCandidate.viewAs` 显式计划。
 *
 * 不再猜负 id / subcards / viewAsSkill / recast 编码：哪些候选是转化、用哪个技能、哪种意图、
 * 消耗哪些实体牌，全部由服务端投影的 `viewAs{skill,intent,sourceCardIds}` 给出。
 * 单一真相是实体牌 id；虚拟牌只作为匹配到的候选结果（提交时引用该候选的 optionId）。
 */

export type ViewAsIntent = 'use' | 'recast';

/** 从候选的显式 viewAs 派生的一条可完成转化计划（不新建任何牌） */
export interface ViewAsPlan {
  readonly candidate: PlayCandidate;
  readonly skill: string;
  readonly intent: ViewAsIntent;
  /** 要消耗的实体手牌/装备牌 id（顺序按服务端 viewAs.sourceCardIds） */
  readonly sourceIds: readonly number[];
}

/** 当前技能模式：选了什么、已选哪些实体牌、是否已指定意图（同源多意图时） */
export interface ViewAsPickState {
  readonly skill: string;
  readonly pickedIds: readonly number[];
  readonly intent?: ViewAsIntent;
}

export interface ViewAsStatus {
  readonly skill: string;
  readonly intents: readonly ViewAsIntent[];
  /** 使用与重铸同时存在、且玩家还没选意图：此时没有可选源 */
  readonly intentRequired: boolean;
  readonly intent?: ViewAsIntent;
  readonly picked: ReadonlySet<number>;
  /** 此刻还能加入选择的实体牌 id（不含已选牌；已选牌永远可点取消） */
  readonly eligible: ReadonlySet<number>;
  readonly matched?: ViewAsPlan;
  /** 当前意图下任一计划所需的最大实体牌数（多牌组合的 m/n 计数） */
  readonly max: number;
}

/** 从当前出牌/用牌询问的候选派生转化计划：只用于带显式 viewAs 的候选。 */
export function deriveViewAsPlans(candidates: readonly PlayCandidate[]): ViewAsPlan[] {
  const plans: ViewAsPlan[] = [];
  for (const candidate of candidates) {
    const viewAs = candidate.viewAs;
    if (!viewAs) continue;
    const sourceIds = viewAs.sourceCardIds;
    // 守卫已强制非空/不重复；这里只做不信任输入的最小防线
    if (sourceIds.length === 0 || new Set(sourceIds).size !== sourceIds.length) continue;
    plans.push({ candidate, skill: viewAs.skill, intent: viewAs.intent, sourceIds: [...sourceIds] });
  }
  return plans;
}

function intentsOf(plans: readonly ViewAsPlan[]): ViewAsIntent[] {
  const seen = new Set<ViewAsIntent>();
  for (const plan of plans) seen.add(plan.intent);
  return (['use', 'recast'] as const).filter((intent) => seen.has(intent));
}

function activePlans(plans: readonly ViewAsPlan[], state: Pick<ViewAsPickState, 'skill'>, intent: ViewAsIntent | undefined): ViewAsPlan[] {
  const forSkill = plans.filter((plan) => plan.skill === state.skill);
  if (intent === undefined) return [];
  return forSkill.filter((plan) => plan.intent === intent);
}

/** 纯派生：已选集合 → 可选源 / 匹配候选 / 是否要先选意图。顺序无关；重复 id 不匹配任何计划。 */
export function viewAsStatus(plans: readonly ViewAsPlan[], state: ViewAsPickState): ViewAsStatus {
  const forSkill = plans.filter((plan) => plan.skill === state.skill);
  const intents = intentsOf(forSkill);
  const ambiguous = intents.length > 1;
  const declared = state.intent === 'use' || state.intent === 'recast' ? state.intent : undefined;
  const intent = ambiguous ? (declared !== undefined && intents.includes(declared) ? declared : undefined) : intents[0];
  const intentRequired = ambiguous && intent === undefined;
  const active = activePlans(plans, state, intent);

  const seen = new Set<number>();
  let duplicate = false;
  const picked: number[] = [];
  for (const id of state.pickedIds) {
    if (seen.has(id)) duplicate = true;
    else {
      seen.add(id);
      picked.push(id);
    }
  }

  const eligible = new Set<number>();
  if (!duplicate) {
    for (const plan of active) {
      if (picked.length >= plan.sourceIds.length) continue;
      if (!picked.every((id) => plan.sourceIds.includes(id))) continue;
      for (const id of plan.sourceIds) if (!seen.has(id)) eligible.add(id);
    }
  }
  const matched =
    duplicate || picked.length === 0
      ? undefined
      : active.find((plan) => plan.sourceIds.length === picked.length && picked.every((id) => plan.sourceIds.includes(id)));
  const max = active.reduce((longest, plan) => Math.max(longest, plan.sourceIds.length), 0);
  return {
    skill: state.skill,
    intents,
    intentRequired,
    ...(intent !== undefined ? { intent } : {}),
    picked: new Set(picked),
    eligible,
    ...(matched ? { matched } : {}),
    max,
  };
}

/** 点击一张实体牌：已选则取消；未选只有在能推进某个可完成计划时才加入；其余忽略（返回原状态）。 */
export function toggleViewAsPick(plans: readonly ViewAsPlan[], state: ViewAsPickState, cardId: number): ViewAsPickState {
  if (state.pickedIds.includes(cardId)) {
    return { ...state, pickedIds: state.pickedIds.filter((id) => id !== cardId) };
  }
  const status = viewAsStatus(plans, state);
  if (!status.eligible.has(cardId)) return state;
  return { ...state, pickedIds: [...state.pickedIds, cardId] };
}

/** 选择意图（使用/重铸）：只接受该技能真实存在的意图；清掉在新意图下不可能用到的已选牌。 */
export function setViewAsIntent(plans: readonly ViewAsPlan[], state: ViewAsPickState, intent: ViewAsIntent): ViewAsPickState {
  const forSkill = plans.filter((plan) => plan.skill === state.skill);
  if (!intentsOf(forSkill).includes(intent)) return state;
  if (state.intent === intent) return state;
  const allowed = new Set<number>();
  for (const plan of activePlans(plans, state, intent)) for (const id of plan.sourceIds) allowed.add(id);
  const cleared = new Set<number>();
  const pickedIds = state.pickedIds.filter((id) => {
    if (!allowed.has(id) || cleared.has(id)) return false;
    cleared.add(id);
    return true;
  });
  return { ...state, intent, pickedIds };
}

/** 进入技能模式（只记技能与空选择；目标/确认全由现有出牌流程接管）。 */
export function enterViewAs(skill: string): ViewAsPickState {
  return { skill, pickedIds: [] };
}

/** 该技能在当前候选里可能涉及的实体牌 id（含两种意图；用于装备槽「参与当前技能但暂不可点」的置灰） */
export function viewAsSourceUniverse(plans: readonly ViewAsPlan[], skill: string): ReadonlySet<number> {
  const ids = new Set<number>();
  for (const plan of plans) {
    if (plan.skill !== skill) continue;
    for (const id of plan.sourceIds) ids.add(id);
  }
  return ids;
}

export interface ViewAsBannerContext {
  readonly selectedTargets: number;
  readonly confirmable: boolean;
}

/**
 * 模式横幅：意图歧义 → 选牌计数 → 单枚结果预览「将作为【X】使用（技能）」/「将重铸…」→ 目标与确认指引。
 * 纯文案，虚拟牌只出现在文案里，不变成手牌节点。
 */
export function viewAsBannerText(plans: readonly ViewAsPlan[], state: ViewAsPickState, ctx: ViewAsBannerContext): string {
  const status = viewAsStatus(plans, state);
  if (status.intents.length === 0) return '';
  const name = skillLabel(state.skill);
  const exit = state.skill === 'Spear' ? 'Esc、取消或再次点击丈八蛇矛退出' : 'Esc、取消或再次点击技能按钮退出';
  if (status.intentRequired) {
    return `【${name}】：同一张牌既可以「使用」也可以「重铸」——请先选择意图（点下方的「使用」或「重铸」，再选牌；${exit}）`;
  }
  const isRecast = status.intent === 'recast';
  const active = activePlans(plans, state, status.intent);
  const target = active[0] ? cardLabel(active[0].candidate.card) : '牌';
  const picked = status.picked.size;
  const max = status.max;
  if (picked === 0) {
    return isRecast
      ? `【${name}】：请选择 ${max} 张牌重铸${target}（弃置已选的牌并摸一张牌；已选 0/${max}；${exit}）`
      : `【${name}】：请选择 ${max} 张牌当作${target}使用（已选 0/${max}；${exit}）`;
  }
  const matched = status.matched;
  if (!matched) {
    const remaining = Math.max(max - picked, 0);
    const why = max === 2 && picked === 1 ? '（只选 1 张不能确认；可点已选牌取消重选）' : '（可点已选牌取消重选）';
    return isRecast
      ? `【${name}】：已选 ${picked}/${max}，还需选择 ${remaining} 张牌重铸${target}${why}；${exit}`
      : `【${name}】：已选 ${picked}/${max}，还需选择 ${remaining} 张牌当作${target}使用${why}；${exit}`;
  }
  if (isRecast) {
    return `【${name}】：将重铸${target}——弃置已选 ${picked} 张牌并摸一张牌（可右键确认或点击确定；${exit}）`;
  }
  const preview = `将作为${target}使用（${name}）——已选 ${picked}/${max}`;
  if (ctx.confirmable) return `${preview}，可右键确认或点击确定；${exit}`;
  if (ctx.selectedTargets === 0) return `${preview}；请点击目标角色，再右键确认或确定；${exit}`;
  return `${preview}；目标尚未满足${target}的要求，请补全目标；${exit}`;
}

export interface ViewAsIntentOption {
  readonly intent: ViewAsIntent;
  readonly label: string;
  readonly pressed: boolean;
}

/**
 * 仅当当前技能同时存在使用与重铸两种可完成候选时给出意图按钮（否则自动确定唯一意图，不添控件）。
 * 未选意图时两枚都未按下；选定后按下的一枚为金色，可随时改选。
 */
export function viewAsIntentOptions(plans: readonly ViewAsPlan[], state: ViewAsPickState): ViewAsIntentOption[] {
  const status = viewAsStatus(plans, state);
  if (status.intents.length <= 1) return [];
  const forSkill = plans.filter((plan) => plan.skill === state.skill);
  const target = forSkill[0] ? cardLabel(forSkill[0].candidate.card) : '牌';
  return status.intents.map((intent) => ({
    intent,
    label: intent === 'recast' ? `重铸${target}（弃置并摸一张牌）` : `使用${target}`,
    pressed: status.intent === intent,
  }));
}
