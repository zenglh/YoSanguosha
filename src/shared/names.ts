import rawCards from '../data/cards.json';
import rawEquips from '../data/equips.json';
import rawGenerals from '../data/generals.json';
import rawSkills from '../data/skills.json';
import rawVirtualCards from '../data/virtual-cards.json';

/**
 * 给人看的名字。**纯查表 + 纯函数，不碰 DOM**——日志（`log.ts`）、提示条（`request.ts`）、
 * 选择面板（`answer.ts`）与牌桌（`table.ts`）共用同一份映射，界面上不再出现拼音/英文键。
 *
 * 数据来自 `src/data/*.json`（手写的权威数据）：卡牌 108 张含 17 件装备；`skills.json` 含
 * 4 个主公技与已实装的一般武将技能（马超：马术 `mashu`、铁骑 `tieqi`；张飞：咆哮 `paoxiao`）。
 * 装备技能（`EightDiagram`、`KylinBow`…）的 key 与装备 `objectName` 相同，用卡牌表翻中文。
 */

interface CardRow {
  readonly objectName: string;
  readonly name: string;
}

// 标准 108 实体牌 + 批次 8 技能生成的虚拟牌（兵粮寸断/铁索连环/火攻；不进牌堆，只供中文名查表）
const CARD_NAME = new Map<string, string>(
  [...(rawCards as readonly CardRow[]), ...(rawVirtualCards as readonly CardRow[])].map((entry) => [
    entry.objectName,
    entry.name,
  ]),
);
const GENERAL_NAME = new Map<string, string>(
  (rawGenerals as readonly CardRow[]).map((entry) => [entry.objectName, entry.name]),
);
const SKILL_NAME = new Map<string, string>(
  (rawSkills as readonly CardRow[]).map((entry) => [entry.objectName, entry.name]),
);
const EQUIP_SLOT = new Map<string, string>(
  (rawEquips as readonly { objectName: string; slot: string }[]).map((entry) => [
    entry.objectName,
    entry.slot,
  ]),
);

/** 牌型 key → 中文名；查不到退回 key（新牌型没进表时能看出来） */
export function cardName(objectName: string): string {
  return CARD_NAME.get(objectName) ?? objectName;
}

/** 武将 key → 中文名 */
export function generalName(objectName: string): string {
  return GENERAL_NAME.get(objectName) ?? objectName;
}

/**
 * 终局揭晓一行的副标题：武将中文名 + 该角色**本局实际的体力上限**。
 * 不用 `generalOf(...).maxHp`——主公身份有 +1（例如主公马超 5 体力），数据表里的只是基础值。
 */
export function revealGeneralSub(player: { readonly generalId: string | null | undefined; readonly maxHp: number }): string {
  const name = player.generalId ? GENERAL_NAME.get(player.generalId) : undefined;
  return name ? `${name} · ${player.maxHp} 体力` : '—';
}

/** 技能 key → 中文名：先查 `skills.json`（主公技与已实装武将技能），再查卡牌表（装备技能与装备同名） */
export function skillLabel(skill: string): string {
  return SKILL_NAME.get(skill) ?? CARD_NAME.get(skill) ?? skill;
}

/** 某张装备牌进哪个槽（`weapon`/`armor`/`offensiveHorse`/`defensiveHorse`）；不是装备返回 undefined */
export function slotOfEquip(objectName: string): string | undefined {
  return EQUIP_SLOT.get(objectName);
}

const SUIT_SYMBOL: Readonly<Record<string, string>> = {
  spade: '♠',
  club: '♣',
  heart: '♥',
  diamond: '♦',
};

/** 点数 1–13 → A / 2–10 / J / Q / K */
export function rankLabel(number: number): string {
  if (number === 1) return 'A';
  if (number === 11) return 'J';
  if (number === 12) return 'Q';
  if (number === 13) return 'K';
  return String(number);
}

/** 四花色展示信息（符号 + 中文名 + 红/黑约定色；phase41 手牌角标用） */
const SUIT_MARK_INFO: Readonly<Record<string, { symbol: string; suitName: string; tone: 'red' | 'dark' }>> = {
  spade: { symbol: '♠', suitName: '黑桃', tone: 'dark' },
  heart: { symbol: '♥', suitName: '红桃', tone: 'red' },
  club: { symbol: '♣', suitName: '梅花', tone: 'dark' },
  diamond: { symbol: '♦', suitName: '方块', tone: 'red' },
};

/** 手牌上可读的牌面标识：标准花色符号 + 中文花色名 + 标准点数（A/2–10/J/Q/K） */
export interface CardFaceMark {
  readonly symbol: string;
  readonly suitName: string;
  readonly rank: string;
  readonly suit: 'spade' | 'heart' | 'club' | 'diamond';
  readonly tone: 'red' | 'dark';
}

/**
 * 实体牌（id ≥ 0）的真实花色点数标识；取牌对象自身的 suit/number（`buildStandardDeck`
 * 从 `cards.json` 写入的权威牌面），不猜不补。
 *
 * 虚拟牌/转化候选（id < 0）一律不生成牌面标识：phase43 起它们不再作为手牌节点渲染，
 * 只在模式横幅显示单枚结果预览；多子牌虚拟牌的 suit 可能是「无花色/定色」、number 是子牌
 * 点数之和（可能 >13），不是一张实体牌的牌面，不能拿来编造花色点数。0 点子牌/无花色/
 * 越界点数同样不标。
 */
export function cardFaceMark(
  card: { readonly id: number; readonly suit: string; readonly number: number },
): CardFaceMark | undefined {
  if (card.id < 0) return undefined;
  const info = SUIT_MARK_INFO[card.suit];
  if (!info) return undefined;
  if (!Number.isInteger(card.number) || card.number < 1 || card.number > 13) return undefined;
  return {
    symbol: info.symbol,
    suitName: info.suitName,
    rank: rankLabel(card.number),
    suit: card.suit as CardFaceMark['suit'],
    tone: info.tone,
  };
}

/** 花色 + 点数，如 `♠7`、`♥Q`；无花色的（虚拟牌/无花色牌）返回空串 */
export function suitRank(card: { readonly suit: string; readonly number: number }): string {
  const symbol = SUIT_SYMBOL[card.suit];
  return symbol ? `${symbol}${rankLabel(card.number)}` : '';
}

/**
 * 一张牌的中文写法：`【杀】♠7`。虚拟牌（`id < 0`）的聚合花色点数没有牌面意义，只写牌名。
 */
export function cardLabel(card: { readonly objectName: string; readonly suit: string; readonly number: number; readonly id?: number }): string {
  const name = `【${cardName(card.objectName)}】`;
  if (card.id !== undefined && card.id < 0) return name;
  return `${name}${suitRank(card)}`;
}

/**
 * 转化候选来源标签的完整文本（V2-3 / W2 纯文案辅助）。phase43 起虚拟候选不再克隆成手牌
 * 节点，本函数保留为可单测的名称/日志标签工具，不再渲染 `.src-badge` 角标。
 * `resolve` 传入按 id 取牌的函数；解析不到子牌返回 undefined。
 * 例：`【乱击】由 【杀】♠8 + 【闪】♠9 转化`；丈八（无 viewAsSkill）写「丈八蛇矛」。
 */
export function virtualSourceLabel(
  card: { readonly id: number; readonly objectName: string; readonly viewAsSkill?: string; readonly subcards?: readonly number[]; readonly recast?: boolean },
  resolve: (id: number) => { readonly objectName: string; readonly suit: string; readonly number: number; readonly id: number } | undefined,
): string | undefined {
  if (card.id >= 0) return undefined;
  const subs = (card.subcards ?? []).map((id) => resolve(id)).filter((each): each is NonNullable<typeof each> => each !== undefined);
  if (!subs.length) return undefined;
  const skill = card.viewAsSkill ? skillLabel(card.viewAsSkill) : card.objectName === 'slash' && subs.length >= 2 ? '丈八蛇矛' : undefined;
  if (card.recast === true) {
    const body = `由 ${subs.map((sub) => cardLabel(sub)).join(' + ')} 转化`;
    return `${skill ? `【${skill}】` : ''}${body}（重铸：弃置并摸一张牌）`;
  }
  const body = `由 ${subs.map((sub) => cardLabel(sub)).join(' + ')} 转化`;
  return skill ? `【${skill}】${body}` : body;
}

/**
 * 虚拟转化候选的简写来源文案（W 复验 UX-2）：如「武圣·♥K」「乱击·♠8杀+♠9闪」「由 ♦J闪 转化」。
 * 与 `virtualSourceLabel` 同一份子牌解析；phase43 起不再贴到手牌行克隆节点上，保留为纯文案辅助。
 */
export function virtualSourceBadge(
  card: { readonly id: number; readonly objectName: string; readonly viewAsSkill?: string; readonly subcards?: readonly number[]; readonly recast?: boolean },
  resolve: (id: number) => { readonly objectName: string; readonly suit: string; readonly number: number; readonly id: number } | undefined,
): string | undefined {
  if (card.id >= 0) return undefined;
  const subs = (card.subcards ?? []).map((id) => resolve(id)).filter((each): each is NonNullable<typeof each> => each !== undefined);
  if (!subs.length) return undefined;
  const parts = subs.map((sub) => `${suitRank(sub)}${cardName(sub.objectName)}`);
  const skill = card.viewAsSkill
    ? skillLabel(card.viewAsSkill)
    : card.objectName === 'slash' && subs.length >= 2
      ? '丈八蛇矛'
      : undefined;
  if (card.recast === true) return `${skill ? `${skill}·` : ''}重铸·${parts.join('+')}`;
  return skill ? `${skill}·${parts.join('+')}` : `由 ${parts.join('+')} 转化`;
}

const ROLE_LABEL: Readonly<Record<string, string>> = {
  lord: '主公',
  loyalist: '忠臣',
  rebel: '反贼',
  renegade: '内奸',
};

export function roleLabel(role: string | undefined): string {
  return role ? (ROLE_LABEL[role] ?? role) : '未知';
}

const KINGDOM_LABEL: Readonly<Record<string, string>> = {
  wei: '魏',
  shu: '蜀',
  wu: '吴',
  qun: '群',
};

export function kingdomLabel(kingdom: string | undefined): string {
  return kingdom ? (KINGDOM_LABEL[kingdom] ?? kingdom) : '';
}

const PHASE_LABEL: Readonly<Record<string, string>> = {
  roundStart: '回合开始',
  start: '准备',
  judge: '判定',
  draw: '摸牌',
  play: '出牌',
  discard: '弃牌',
  finish: '结束',
  notActive: '回合外',
};

export function phaseLabel(phase: string): string {
  return PHASE_LABEL[phase] ?? phase;
}

const PLACE_LABEL: Readonly<Record<string, string>> = {
  hand: '手牌',
  equip: '装备区',
  delayedTrick: '判定区',
  judge: '判定牌区',
  special: '特殊区',
  discardPile: '弃牌堆',
  drawPile: '牌堆',
  table: '桌面',
  unknown: '未知区域',
  wuGu: '五谷区',
  drawPileBottom: '牌堆底',
};

export function placeLabel(place: string | undefined): string {
  return place ? (PLACE_LABEL[place] ?? place) : '未知区域';
}

const SLOT_LABEL: Readonly<Record<string, string>> = {
  weapon: '武器',
  armor: '防具',
  offensiveHorse: '进攻马',
  defensiveHorse: '防御马',
};

export function slotLabel(slot: string | undefined): string {
  return slot ? (SLOT_LABEL[slot] ?? slot) : '';
}

const NATURE_LABEL: Readonly<Record<string, string>> = {
  normal: '普通',
  fire: '火焰',
  thunder: '雷电',
};

export function natureLabel(nature: string | undefined): string {
  return nature ? (NATURE_LABEL[nature] ?? '普通') : '普通';
}

const SUIT_FULL: Readonly<Record<string, string>> = {
  spade: '黑桃',
  heart: '红桃',
  club: '梅花',
  diamond: '方块',
};

/** 花色的中文全名（反间目标选花色、日志用） */
export function suitName(suit: string): string {
  return SUIT_FULL[suit] ?? suit;
}

/** 二选一/多选项 → 中文。未知技能/选项原样返回。`x` 给英魂等把字面 X 换成当前数值（省略时仍写 X） */
export function choiceLabel(skill: string, choice: string, x?: number): string {
  if (skill === 'fanjian') return suitName(choice);
  if (skill === 'qiangxi') {
    if (choice === 'loseHp') return '失去1点体力';
    if (choice === 'discardWeapon') return '弃置一张武器牌（手牌或装备区）';
    if (choice === 'cancel') return '取消（不发动）';
  }
  if (skill === 'DoubleSword') {
    // 从被问的目标视角措辞：选「摸牌」是让对方（即雌雄双股剑使用者）摸，不是自己摸
    if (choice === 'draw') return '令对方（雌雄双股剑使用者）摸一张牌';
    if (choice === 'discard') return '弃置自己一张手牌';
  }
  if (skill === 'KylinBow') {
    if (choice === 'offensiveHorse') return '弃置进攻马';
    if (choice === 'defensiveHorse') return '弃置防御马';
  }
  if (skill === 'ganglie') {
    if (choice === 'discard') return '弃置两张手牌';
    if (choice === 'damage') return '受到1点伤害';
  }
  if (skill === 'xiangle') {
    if (choice === 'discard') return '弃置一张基本牌';
    if (choice === 'giveUp') return '不弃置（此【杀】对刘禅无效）';
  }
  if (skill === 'yinghun') {
    const v = typeof x === 'number' && Number.isFinite(x) ? String(x) : 'X';
    if (choice === 'dxt1') return `令目标摸${v}张牌，然后弃置1张牌`;
    if (choice === 'd1tx') return `令目标摸1张牌，然后弃置${v}张牌`;
  }
  if (skill === 'buqu') {
    if (choice === 'alive') return '不屈成功：保留不屈牌，不进入死亡（体力可为0或负数）';
    if (choice === 'dead') return '放弃不屈：进入死亡结算';
  }
  return choice;
}

/**
 * 询问表达式 → 人话：裸牌名逐个翻成【杀】；逗号分隔的多个牌名写成「【闪】或【闪电】」；
 * 其它表达式（如 `.|red`）带原文兜底——人看不懂时至少能核对表达式。
 */
export function patternLabel(pattern: string): string {
  const tokens = pattern.split(',').map((token) => token.trim());
  const names = tokens.map((token) => CARD_NAME.get(token));
  if (names.length > 0 && names.every((name): name is string => name !== undefined)) {
    return names.map((name) => `【${name}】`).join('或');
  }
  return `一张符合条件的牌（${pattern}）`;
}
