import { Color, MoveReason, Notify, colorOf } from '../engine';
import type { Card, Player, Suit } from '../engine';
import {
  cardLabel,
  cardName,
  choiceLabel,
  generalName,
  natureLabel,
  patternLabel,
  phaseLabel,
  placeLabel,
  roleLabel,
  skillLabel,
  slotLabel,
  slotOfEquip,
  suitName,
} from './names';

/**
 * 严格出牌日志的**纯函数格式化层**：`logEntries(通知, 负载, 观察者) -> LogEntry[]`。
 * 不碰 DOM、不读 `Room`——输入只有通知负载与「谁是观察者（人类）」。
 *
 * 两条硬口径（`docs/decisions/20261228-修订后M0的1v1人机验收口径.md`）：
 *
 * 1. **公开信息写全**：牌名 + 花色点数、来源、目标、结果；伤害写来源牌与属性与体力变化；
 *    判定写原因、判定牌与按原因的结论；弃牌写牌名与区域与令其弃牌者；技能写发动与结果。
 * 2. **不泄密**：`CardsDrawn.cards` / `CardsObtained.cards` 是实际牌面，但只有观察者本人
 *    （或本来就是公开区域的牌）才写牌名；AI 摸到的牌只写张数，AI 手里的暗牌写成「一张手牌」。
 *    询问的 `req.candidates` 从不被读——它们根本不会出现在这里。
 *
 * 日志里所有牌名都是中文（`names.ts` 查表），不出现拼音/英文键。
 */

export type LogKind =
  | 'system'
  | 'turn'
  | 'phase'
  | 'draw'
  | 'use'
  | 'respond'
  | 'skill'
  | 'discard'
  | 'obtain'
  | 'equip'
  | 'damage'
  | 'heal'
  | 'judge'
  | 'dying'
  | 'death'
  | 'result'
  | 'info'
  | 'private';

export interface LogEntry {
  readonly kind: LogKind;
  readonly text: string;
}

export interface LogViewer {
  /** 观察者（人类玩家）。省略即「没有观察者」——任何人的摸牌/暗牌都不写牌名 */
  readonly human?: Player;
}

/** 结构化条目拼成纯文本（复制 / 导出 txt 用） */
export function formatLog(entries: readonly LogEntry[]): string {
  return entries.map((entry) => entry.text).join('\n');
}

// ── 小工具 ──────────────────────────────────────────────────────────────────

type Fields = Record<string, unknown>;

const entry = (kind: LogKind, text: string): LogEntry => ({ kind, text });

function nameOf(player: unknown): string {
  const each = player as { name?: unknown } | undefined;
  return typeof each?.name === 'string' ? each.name : '？';
}

function isHuman(viewer: LogViewer, player: unknown): boolean {
  const human = viewer.human;
  if (!human || !player || typeof player !== 'object') return false;
  if (human === player) return true;
  const seat = (player as { seat?: unknown }).seat;
  return typeof seat === 'number' && human.seat === seat;
}

/** 玩家名（武将中文名）：只在需要点明身份/技能来源的句子用，如「电脑1（张角）」 */
function withGeneral(player: unknown): string {
  const each = player as { name?: unknown; generalId?: unknown } | undefined;
  const name = typeof each?.name === 'string' ? each.name : '？';
  const general = typeof each?.generalId === 'string' && each.generalId ? generalName(each.generalId) : '';
  return general ? `${name}（${general}）` : name;
}

/** 「谁对谁」：目标里的自己省掉；只剩自己时只写名字 */
function actText(from: unknown, targets: readonly unknown[] | undefined): string {
  const fromPlayer = from as { name?: string; seat?: number };
  const list = targets ?? [];
  const others = list.filter((each) => {
    const target = each as { seat?: number };
    if (fromPlayer.seat !== undefined && target.seat !== undefined) {
      return target.seat !== fromPlayer.seat;
    }
    return each !== from;
  });
  if (!others.length) return nameOf(from);
  return `${nameOf(from)} 对 ${others.map((each) => nameOf(each)).join('、')}`;
}

const cardList = (cards: readonly unknown[] | undefined): Card[] =>
  Array.isArray(cards) ? (cards as Card[]) : [];

function cardsText(cards: readonly Card[]): string {
  return cards.length ? cards.map((card) => cardLabel(card)).join('、') : '（无）';
}

/** 一次使用的牌：实体牌写花色点数；虚拟牌注明来源（丈八蛇矛的子牌 / 八卦阵） */
function usedCardText(card: Card, subcards: readonly Card[] | undefined): string {
  if (card.id >= 0) return cardLabel(card);
  const name = `【${cardName(card.objectName)}】`;
  if (card.viewAsSkill && subcards && subcards.length) {
    return `${name}（${skillLabel(card.viewAsSkill)}转化：由 ${subcards.map((each) => cardLabel(each)).join('、')}）`;
  }
  if (subcards && subcards.length) {
    return `${name}（丈八蛇矛转化：由 ${subcards.map((each) => cardLabel(each)).join('、')}）`;
  }
  if (card.viewAsSkill === 'lijian') {
    return `${name}（【${skillLabel('lijian')}】视为使用：无色虚拟牌，不能被【无懈可击】响应）`;
  }
  return `${name}（虚拟牌）`;
}

/** 拼点（驱虎/烈刃/天义）：双方亮出的牌与点数、赢家都是公开事实 */
function pindianResult(p: Fields): LogEntry[] {
  const from = p.from as Player | undefined;
  const to = p.to as Player | undefined;
  const fromCard = p.fromCard as Card | undefined;
  const toCard = p.toCard as Card | undefined;
  const skill = typeof p.skill === 'string' ? p.skill : '';
  if (!from || !to || !fromCard || !toCard) return [];
  // 非平点落败只写「没赢」；平点（点数相等）才补注「平点算没赢」（phase33 D O2）
  const result = p.success === true
    ? `${from.name} 赢`
    : fromCard.number === toCard.number
      ? `${from.name} 没赢（平点算没赢）`
      : `${from.name} 没赢`;
  return [
    entry(
      'info',
      `${from.name} 对 ${to.name} 发动【${skillLabel(skill)}】拼点：${from.name} 亮出${cardLabel(fromCard)}（${fromCard.number} 点），${to.name} 亮出${cardLabel(toCard)}（${toCard.number} 点）→ ${result}`,
    ),
  ];
}

const NATURE_TEXT = (nature: unknown): string => natureLabel(typeof nature === 'string' ? nature : undefined);

// ── 判定结论（日志与中央浮层共用） ─────────────────────────────────────────

export interface JudgeInfo {
  readonly who: Player;
  readonly pattern: string;
  readonly good: boolean;
  readonly reason: string;
  readonly card?: Card;
  /** 有效花色（红颜等）：有值时判定牌按此花色展示，避免展示黑桃却按红桃结论 */
  readonly effectiveSuit?: Suit;
}

/**
 * 一次判定的完整描述：`判定牌 【八卦阵】♠2 → 红色，八卦阵判定成功，视为打出【闪】`。
 * 结论按 `reason` 解释——「成功/失败」对乐不思蜀、闪电、八卦阵的含义各不相同。
 */
export function describeJudge(judge: JudgeInfo): string {
  const shownCard = judge.card && judge.effectiveSuit ? { ...judge.card, suit: judge.effectiveSuit } : judge.card;
  const cardText = shownCard ? `判定牌 ${cardLabel(shownCard)}` : '没有判定牌';
  let conclusion: string;
  switch (judge.reason) {
    case 'lightning':
      conclusion = judge.good
        ? '未命中（不是黑桃 2~9），闪电传给下家'
        : '命中（黑桃 2~9），闪电落下造成 3 点雷电伤害';
      break;
    case 'indulgence':
      conclusion = judge.good
        ? '判定牌为红桃，乐不思蜀不生效（不跳过出牌阶段）'
        : '判定牌不是红桃，乐不思蜀生效（跳过出牌阶段）';
      break;
    case 'EightDiagram':
      conclusion = judge.good
        ? '红色，八卦阵判定成功，视为打出了【闪】'
        : '黑色，八卦阵判定失败，未能提供【闪】';
      break;
    case 'tieqi':
      // 铁骑（马超）：判定牌为红色（红桃/方块）即命中；黑色未命中、目标仍可正常出【闪】
      conclusion = judge.good ? '红色，铁骑命中' : '黑色，铁骑未命中';
      break;
    case 'ganglie':
      conclusion = judge.good ? '不为红桃，刚烈生效' : '红桃，刚烈不生效';
      break;
    case 'luoshen':
      conclusion = judge.good ? '黑色，洛神生效，立即获得此判定牌' : '红色，洛神结束';
      break;
    case 'leiji':
      conclusion = judge.good ? '黑桃，雷击命中' : '不是黑桃，雷击未命中';
      break;
    case 'supply_shortage':
      // 兵粮寸断（断粮转化的虚拟延时锦囊）：good=true 的判定条件是梅花 → 梅花不生效、正常摸牌；
      // 非梅花 → 生效，跳过摸牌阶段。红颜/鬼道/鬼才只看最终有效花色（shownCard 已按 effectiveSuit 显示）。
      conclusion = judge.good
        ? '判定牌为梅花，兵粮寸断不生效（不跳过摸牌阶段）'
        : '判定牌不为梅花，兵粮寸断生效（跳过摸牌阶段）';
      break;
    case 'shuangxiong': {
      // 双雄：按最终判定牌的有效颜色说明本回合哪种颜色的手牌可当【决斗】（不再露内部表达式「.」）
      const red = shownCard ? colorOf(shownCard.suit) === Color.Red : true;
      conclusion = red
        ? '判定牌为红色，本回合黑色手牌可当【决斗】'
        : '判定牌为黑色，本回合红色手牌可当【决斗】';
      break;
    }
    default:
      conclusion = `${judge.good ? '成功' : '失败'}（表达式 ${judge.pattern}）`;
  }
  return `${cardText} → ${conclusion}`;
}

// ── 各项通知的格式化 ────────────────────────────────────────────────────────

function gameStart(p: Fields, viewer: LogViewer): LogEntry[] {
  const players = (Array.isArray(p.players) ? p.players : []) as Player[];
  const out: LogEntry[] = [];
  const seed = typeof p.seed === 'number' ? p.seed : '—';
  const mode = players.length === 2 ? '1v1' : `${players.length} 人身份局`;
  out.push(entry('system', `—— 开局 · 种子 ${seed} · ${mode} ——`));
  const first = p.first as Player | undefined;
  if (first) out.push(entry('system', `先手：${first.name}（${roleLabel(first.role)}）`));
  const oneVsOne = players.length === 2;
  for (const player of players) {
    const general = player.generalId ? generalName(player.generalId) : '未选将';
    const skills = player.skills.map((skill) => skillLabel(skill.name));
    const skillText = skills.length ? `已实装技能：${skills.join('、')}` : '无已实装武将技能（白板）';
    // 身份信息集：主公公开；其余只有本人知道。1v1 是一主一反，可由自己的身份推得对方，维持明示。
    // 5–8 人时人类观察者只看到自己与主公的身份，其余写「身份未公开」（阵亡由 Died 揭晓、终局揭晓面板全开）。
    const roleKnown = oneVsOne || isHuman(viewer, player) || player.isLord || player.role === 'lord';
    const roleText = roleKnown ? roleLabel(player.role) : '身份未公开';
    out.push(
      entry(
        'system',
        `${player.name}：${roleText} · ${general}（体力 ${player.hp}/${player.maxHp}）· ${skillText}`,
      ),
    );
  }
  return out;
}

function cardUsed(p: Fields): LogEntry[] {
  const player = p.player as Player;
  const card = p.card as Card;
  if (!player || !card) return [];
  // 无懈可击不再单独记一行「使用了」：紧随其后的 `Nullified` 行会写全「谁使用【无懈可击】抵消了什么」，
  // 反无懈链每一层同样由对应 Nullified 行表达，避免同事件双记。没有 reason 的合成负载仍按普通牌处理。
  if (card.objectName === 'nullification' && p.reason === 'responseUse') return [];
  const targets = (Array.isArray(p.targets) ? p.targets : []) as Player[];
  const subcards = cardList(p.subcards as unknown[] | undefined);
  const cardText = usedCardText(card, subcards);
  const victim = p.collateralVictim as Player | undefined;
  if (victim) {
    const killer = targets[0];
    return [
      entry(
        'use',
        `${actText(player, targets)} 使用了${cardText}（借 ${killer ? killer.name : '其'} 的刀，令其对 ${victim.name} 使用【杀】）`,
      ),
    ];
  }
  // 出牌原因/是否被技能迫使：借刀/青龙偃月刀迫使的【杀】与主动出杀区分开；濒死求桃的【桃】注明救助
  let note = '';
  if (p.forcedBy === 'blade') note = '（青龙偃月刀追刀）';
  else if (p.forcedBy === 'collateral') note = '（受【借刀杀人】迫使）';
  else if (p.forcedBy === 'luanwu') note = '（响应【乱武】对最近角色使用）';
  else if (p.reason === 'responseUse' && card.objectName === 'peach') note = '（濒死救助）';
  return [entry('use', `${actText(player, targets)} 使用了${cardText}${note}`)];
}

function cardResponded(p: Fields): LogEntry[] {
  const player = p.player as Player;
  const card = p.card as Card;
  if (!player || !card) return [];
  // 引擎的 `CardResponded.against` 是**被响应的那张牌本身**（`Card`，与 `CardDeclined.against` 同形）；
  // 使用者另在 `p.from`。之前误按 `{from,card}` 读导致所有真实响应都只剩「响应 某人」。
  const againstCard = p.against as Card | undefined;
  const from = p.from as Player | undefined;
  const responder = againstCard
    ? `（响应 ${from ? `${nameOf(from)} 的` : ''}${cardLabel(againstCard)}）`
    : from
      ? `（响应 ${from.name}）`
      : '';
  if (p.skill === 'EightDiagram') {
    return [entry('respond', `${player.name} 的【八卦阵】判定成功，视为打出了【闪】${responder}`)];
  }
  if (typeof p.skill === 'string' && ['qingguo', 'wusheng', 'longdan', 'kanpo', 'jijiu'].includes(p.skill)) {
    const subcards = cardList(p.subcards as unknown[] | undefined);
    return [entry('respond', `${player.name} 发动【${skillLabel(p.skill)}】，将 ${cardsText(subcards)} 当作${cardLabel(card)}打出${responder}`)];
  }
  if (p.skill === 'bazhen') {
    return [entry('respond', `${player.name} 的【八阵】视为装备【八卦阵】判定成功，视为打出了【闪】${responder}`)];
  }
  if (p.skill === 'Spear') {
    const subcards = cardList(p.subcards as unknown[] | undefined);
    return [
      entry(
        'respond',
        `${player.name} 发动【丈八蛇矛】，将 ${cardsText(subcards)} 当作【杀】打出${responder}`,
      ),
    ];
  }
  const providedBy = p.providedBy as Player | undefined;
  if (providedBy) {
    const via = typeof p.skill === 'string' ? skillLabel(p.skill) : '主公技';
    // 代出虚拟牌：`providedVia` 保留提供者那边真正生成这张牌的内层技能（丈八蛇矛 / 八卦阵）
    const inner = typeof p.providedVia === 'string' ? p.providedVia : undefined;
    if (inner === 'Spear') {
      const subcards = cardList(p.subcards as unknown[] | undefined);
      return [
        entry(
          'respond',
          `${player.name} 打出了${cardLabel(card)}（由 ${providedBy.name} 发动【${skillLabel(inner)}】，将 ${cardsText(subcards)} 当作【杀】打出，通过【${via}】视为 ${player.name} 打出）${responder}`,
        ),
      ];
    }
    if (inner === 'EightDiagram' || inner === 'bazhen') {
      return [
        entry(
          'respond',
          `${player.name} 打出了${cardLabel(card)}（由 ${providedBy.name} 的【${skillLabel(inner)}】判定成功、视为打出了【闪】，通过【${via}】视为 ${player.name} 打出）${responder}`,
        ),
      ];
    }
    if (inner) {
      // 泛化的内层转化归因（倾国/武圣/龙胆/看破/急救…）：写出内层技能中文名与实体子牌
      const subcards = cardList(p.subcards as unknown[] | undefined);
      return [
        entry(
          'respond',
          `${player.name} 打出了${cardLabel(card)}（由 ${providedBy.name} 发动【${skillLabel(inner)}】，将 ${cardsText(subcards)} 当作${cardLabel(card)}打出，通过【${via}】视为 ${player.name} 打出）${responder}`,
        ),
      ];
    }
    return [
      entry(
        'respond',
        `${player.name} 打出了${cardLabel(card)}（由 ${providedBy.name} 通过【${via}】提供，视为 ${player.name} 打出）${responder}`,
      ),
    ];
  }
  return [entry('respond', `${player.name} 打出了${cardLabel(card)}${responder}`)];
}

function cardDeclined(p: Fields): LogEntry[] {
  const player = p.player as Player;
  const pattern = typeof p.pattern === 'string' ? p.pattern : '';
  const label = patternLabel(pattern);
  const context = p.context as
    | { kind?: string; target?: Player; card?: Card; from?: Player; skill?: string }
    | undefined;
  const from = p.from as Player | undefined;
  const prompt = typeof p.prompt === 'string' ? p.prompt : '';
  if (prompt.startsWith('wushuang-')) {
    const isJink = prompt.startsWith('wushuang-jink');
    const nth = prompt.endsWith('-2') ? 2 : 1;
    const needLabel = isJink ? '【闪】' : '【杀】';
    const againstCard = p.against as Card | undefined;
    const what = againstCard ? cardLabel(againstCard) : isJink ? '【杀】' : '【决斗】';
    return [
      entry(
        'respond',
        `${nameOf(player)} 未连续打出第 ${nth} 张${needLabel}（${from ? `${from.name} 的` : ''}${what}；【无双】需连续两张${needLabel}）`,
      ),
    ];
  }
  if (context?.kind === 'rescue') {
    if (context.target && context.target.name === player?.name) {
      return [entry('respond', `${nameOf(player)} 没有对自己出【桃】`)];
    }
    return [entry('respond', `${nameOf(player)} 未对 ${nameOf(context.target)} 出【桃】`)];
  }
  if (context?.kind === 'liege') {
    return [
      entry(
        'respond',
        `${nameOf(player)} 未为 ${nameOf(context.target)} 打出${label}（${skillLabel(context.skill ?? '')}）`,
      ),
    ];
  }
  if (context?.kind === 'tribute') {
    return [
      entry(
        'respond',
        `${nameOf(player)} 未向 ${withGeneral(context.target)} 交出${label}（${skillLabel(context.skill ?? 'huangtian')}）`,
      ),
    ];
  }
  if (context?.kind === 'retrial') {
    return [entry('respond', `${nameOf(player)} 放弃发动【${skillLabel(context.skill ?? 'guicai')}】改判 ${nameOf(context.target)} 的判定（未打出替换牌）`)];
  }
  if (context?.kind === 'nullify') {
    const against = context.card ? `（针对${cardLabel(context.card)}）` : '';
    return [entry('respond', `${nameOf(player)} 没有使用${label}${against}`)];
  }
  if (pattern === 'peach') return [entry('respond', `${nameOf(player)} 没有出【桃】`)];
  const againstCard = p.against as Card | undefined;
  const target = from
    ? againstCard
      ? `（响应 ${from.name} 的${cardLabel(againstCard)}）`
      : `（响应 ${from.name}）`
    : '';
  return [entry('respond', `${nameOf(player)} 没有打出${label}${target}`)];
}

function cardsDiscarded(p: Fields): LogEntry[] {
  const player = p.player as Player;
  const cards = cardList(p.cards as unknown[] | undefined);
  if (!player || !cards.length) return [];
  const places = Array.isArray(p.places) ? (p.places as string[]) : [];
  const by = p.by as Player | undefined;
  const skill = typeof p.skill === 'string' ? skillLabel(p.skill) : undefined;
  const reason = typeof p.reason === 'number' ? p.reason : undefined;
  const each = cards
    .map((card, index) => `${placeLabel(places[index])}${cardLabel(card)}`)
    .join('、');
  if (reason === MoveReason.Recast) {
    return [entry('discard', `${player.name} 重铸：弃置${each}并摸一张牌${skill ? `（${skill}）` : ''}`)];
  }
  const cause = reason === MoveReason.Dismantle ? '（过河拆桥）' : skill ? `（${skill}）` : '';
  if (by && by.name !== player.name) {
    return [entry('discard', `${by.name} 弃置了 ${player.name} 的 ${each}${cause}`)];
  }
  return [entry('discard', `${player.name} 弃置了 ${each}${cause}`)];
}

function cardsObtained(p: Fields, viewer: LogViewer): LogEntry[] {
  const player = p.player as Player;
  const cards = cardList(p.cards as unknown[] | undefined);
  if (!player || !cards.length) return [];
  const from = p.from as Player | undefined;
  const place = typeof p.place === 'string' ? p.place : undefined;
  const skill = typeof p.skill === 'string' ? p.skill : undefined;
  // 反间的给牌与亮牌由 `CardsRevealed` 的专门行写全。
  if (skill === 'fanjian') return [];
  // 固政的返还/获得由 SkillUsed 分步写明（弃牌堆明牌），这里不重复出通用获得行
  if (skill === 'guzheng') return [];
  // 虚拟延时锦囊（国色）的实体子牌被顺手牵羊/行殇取走：来源写原判定区与虚拟牌，不写内部保留区
  if (p.virtualCard) {
    const virt = p.virtualCard as Card;
    const where = place === 'delayedTrick' ? '判定区' : placeLabel(place);
    const via = skill ? `，${skillLabel(skill)}` : '';
    return [
      entry(
        'obtain',
        `${player.name} 获得了 ${from ? `${from.name} 的` : ''}${where}里的${cardLabel(virt)}（实体牌：${cards.map((card) => cardLabel(card)).join('、')}${via}）`,
      ),
    ];
  }
  // 好施强制给一半手牌：暗牌，只有给牌者与受赠者见牌名，第三方只写张数
  if (skill === 'haoshi') {
    if (!from) return [];
    const reveal = place !== 'hand' || isHuman(viewer, player) || isHuman(viewer, from);
    if (!reveal) return [entry('obtain', `${from.name} 将 ${cards.length} 张手牌交给 ${player.name}（好施）`)];
    return [
      entry(
        'obtain',
        `${from.name} 发动【好施】，将手牌${cards.map((card) => cardLabel(card)).join('、')}交给 ${player.name}`,
      ),
    ];
  }
  // 仁德给牌是暗牌（H1-01）：只有观察者本人是给牌者或受赠者才列牌名；
  // 第三方只写「X 将 N 张手牌交给 Y（本阶段累计给出 M 张）」。
  if (skill === 'rende') {
    if (!from) return [];
    const total = typeof p.givenAfter === 'number' ? `（本阶段累计给出 ${p.givenAfter} 张）` : '';
    const reveal = place !== 'hand' || isHuman(viewer, player) || isHuman(viewer, from);
    if (!reveal) return [entry('obtain', `${from.name} 将 ${cards.length} 张手牌交给 ${player.name}${total}`)];
    return [entry('obtain', `${from.name} 发动【仁德】，将手牌${cards.map((card) => cardLabel(card)).join('、')}交给 ${player.name}${total}`)];
  }
  // 双雄的获得判定牌已由 SkillUsed（phase=gain）写全，这里不重复出第二条「获得了 判定牌区」
  if (skill === 'shuangxiong') return [];
  // 暗手牌：只有观察者本人是获得者或原主时才写牌名；装备区/判定区是公开的
  const revealHand = place !== 'hand' || isHuman(viewer, player) || isHuman(viewer, from);
  const described = cards
    .map((card) => (revealHand ? cardLabel(card) : '一张手牌'))
    .join('、');
  if (skill === 'amazing_grace') {
    return [entry('obtain', `${player.name} 从五谷丰登亮出的牌中获得了${described}`)];
  }
  if (skill === 'huangtian') {
    // 黄天是明牌公开移动（Chibi `obtainCard` 默认公开）：任何观察者都看到牌名（G3-01）
    const publicCards = cards.map((card) => cardLabel(card)).join('、');
    return [
      entry('obtain', `${nameOf(from)} 发动【黄天】，将手牌${publicCards} 交给了 ${withGeneral(player)}`),
    ];
  }
  if (skill === 'collateral') {
    const where = place === 'equip' ? '武器' : placeLabel(place);
    return [
      entry('obtain', `因【借刀杀人】，${nameOf(from)} 将${where}${described} 交给了 ${player.name}`),
    ];
  }
  const source = from ? `${from.name} 的 ` : '';
  const suffix = typeof p.reason === 'number' && p.reason === MoveReason.Extraction ? '（顺手牵羊）' : '';
  if (place === 'hand') {
    const hand = revealHand ? `手牌${cards.map((card) => cardLabel(card)).join('、')}` : '一张手牌';
    return [entry('obtain', `${player.name} 获得了 ${source}${hand}${suffix}`)];
  }
  const where = place ? `${placeLabel(place)}` : '';
  return [entry('obtain', `${player.name} 获得了 ${source}${where}${described}${suffix}`)];
}

function damageTaken(p: Fields): LogEntry[] {
  const to = p.to as Player;
  if (!to) return [];
  const amount = typeof p.amount === 'number' ? p.amount : 1;
  const nature = NATURE_TEXT(p.nature);
  const from = p.from as Player | undefined;
  const card = p.card as Card | undefined;
  const source = from && card
    ? `${from.name} 的${cardLabel(card)}`
    : from
      ? from.name
      : card
        ? cardLabel(card)
        : '无来源伤害';
  const hp = typeof p.hpBefore === 'number' && typeof p.hpAfter === 'number'
    ? `（体力 ${p.hpBefore} → ${p.hpAfter}）`
    : '';
  return [entry('damage', `${source} → ${to.name} 受到 ${amount} 点${nature}伤害${hp}`)];
}

function damagePrevented(p: Fields): LogEntry[] {
  const to = p.to as Player;
  if (!to) return [];
  const amount = typeof p.amount === 'number' ? p.amount : 1;
  const from = p.from as Player | undefined;
  const card = p.card as Card | undefined;
  const source = from && card
    ? `${from.name} 的${cardLabel(card)}`
    : from
      ? from.name
      : card
        ? cardLabel(card)
        : '无来源';
  const skill = typeof p.skill === 'string' && p.skill ? skillLabel(p.skill) : '';
  return [
    entry(
      'damage',
      `${source} 对 ${to.name} 的 ${amount} 点${NATURE_TEXT(p.nature)}伤害被防止${skill ? `（因【${skill}】）` : ''}`,
    ),
  ];
}

function hpRecovered(p: Fields): LogEntry[] {
  const player = p.player as Player;
  if (!player) return [];
  const amount = typeof p.amount === 'number' ? p.amount : 0;
  const requested = typeof p.requested === 'number' ? p.requested : amount;
  const hp = typeof p.hpBefore === 'number' && typeof p.hpAfter === 'number'
    ? `（体力 ${p.hpBefore} → ${p.hpAfter}）`
    : '';
  const source = typeof p.source === 'string'
    ? { peach: '【桃】', god_salvation: '【桃园结义】', jiuyuan: '【救援】', jieyin: '【结姻】', qingnang: '【青囊】', rende: '【仁德】' }[p.source] ?? skillLabel(p.source)
    : undefined;
  const capped = requested > amount ? '，超出上限的部分无效' : '';
  return [
    entry('heal', `${player.name} 回复 ${amount} 点体力${hp}${source ? `，来源：${source}` : ''}${capped}`),
  ];
}

function skillUsed(p: Fields): LogEntry[] {
  const player = p.player as Player;
  const skill = typeof p.skill === 'string' ? p.skill : '';
  if (!player || !skill) return [];
  const detail = (p.detail ?? {}) as Fields;
  const target = detail.target as Player | undefined;
  let text: string;
  switch (skill) {
    case 'Crossbow':
      text = `${player.name} 的【诸葛连弩】生效：本回合已出过 ${String(detail.used ?? '')} 张【杀】，此【杀】不受次数限制`;
      break;
    case 'RenwangShield':
      text = `${player.name} 的【仁王盾】生效：${nameOf(detail.from)} 的黑色${detail.card ? cardLabel(detail.card as Card) : '【杀】'} 无效`;
      break;
    case 'QinggangSword':
      text = `${player.name} 的【青釭剑】生效：无视 ${nameOf(target)} 的防具${detail.armor ? cardLabel(detail.armor as Card) : ''}`;
      break;
    case 'DoubleSword':
      text = `${player.name} 的【雌雄双股剑】发动（目标：${nameOf(target)}）`;
      break;
    case 'Halberd': {
      const targets = (Array.isArray(detail.targets) ? detail.targets : []) as Player[];
      text = `${player.name} 的【方天画戟】生效：最后一张手牌当【杀】指定了 ${targets.length} 个目标（${targets.map((each) => each.name).join('、')}）`;
      break;
    }
    case 'Axe':
      text = `${player.name} 发动【贯石斧】：弃置 2 张牌，令 ${nameOf(target)} 的【闪】无效，${player.name} 的【杀】强制命中`;
      break;
    case 'KylinBow':
      text = `${player.name} 发动【麒麟弓】（目标：${nameOf(target)}）`;
      break;
    case 'IceSword':
      text = `${player.name} 发动【寒冰剑】（目标：${nameOf(target)}）：防止伤害，改为弃置其牌`;
      break;
    case 'Blade':
      text = `${player.name} 发动【青龙偃月刀】：对 ${nameOf(target)} 再使用一张【杀】`;
      break;
    case 'jiuyuan':
      text = `${player.name} 的【救援】生效：${nameOf(detail.from)} 使用的${detail.card ? cardLabel(detail.card as Card) : '【桃】'} 使其额外回复 1 点体力`;
      break;
    case 'hujia':
    case 'jijiang': {
      const label = skillLabel(skill);
      const provider = detail.providedBy as Player | undefined;
      const providedCard = detail.card as Card | undefined;
      const inner = typeof detail.providedVia === 'string' ? detail.providedVia : undefined;
      const subcards = cardList(detail.subcards as unknown[] | undefined);
      const activeUse = detail.mode === 'use';
      const verb = activeUse ? '使用' : '打出';
      if (provider && inner && providedCard) {
        // 代出的转化牌：写清提供者经由哪个内层技能、用哪些子牌转化
        const innerText = inner === 'EightDiagram' || inner === 'bazhen'
          ? `${provider.name} 的【${skillLabel(inner)}】判定成功、视为${verb}了${cardLabel(providedCard)}`
          : `${provider.name} 发动【${skillLabel(inner)}】，将 ${cardsText(subcards)} 当作${cardLabel(providedCard)}${verb}`;
        text = `${player.name} 发动【${label}】，${innerText}（视为 ${player.name} ${verb}）`;
      } else {
        text = provider
          ? `${player.name} 发动【${label}】，${provider.name} 打出了${providedCard ? cardLabel(providedCard) : '一张牌'}（视为 ${player.name} ${verb}）`
          : activeUse
            ? `${player.name} 发动【${label}】，但无人提供【${skill === 'jijiang' ? '杀' : '闪'}】`
            : `${player.name} 发动【${label}】，但无人提供响应牌`;
      }
      break;
    }
    case 'huangtian':
      text = `${player.name} 发动【黄天】`;
      break;
    case 'tieqi': {
      // 铁骑（马超）三种事实行：发动 → 判定（JudgeFinished 另出一行）→ 结果；
      // 以及【杀】结算处因命中而跳过求【闪】时如实说明。全部只用公开信息。
      const label = skillLabel('tieqi');
      const who = nameOf(target);
      const cardText = detail.card ? cardLabel(detail.card as Card) : '【杀】';
      if (detail.skipped === true) {
        text = `${who} 因【${label}】不能使用【闪】响应 ${player.name} 的${cardText}，跳过求闪`;
      } else if (detail.hit === true) {
        text = `${player.name} 的【${label}】命中：${who} 不能使用【闪】响应此${cardText}`;
      } else if (detail.hit === false) {
        text = `${player.name} 的【${label}】未命中：${who} 仍可正常使用【闪】响应此${cardText}`;
      } else {
        text = `${player.name} 发动【${label}】（目标：${who}）`;
      }
      break;
    }
    case 'liegong': {
      const label = skillLabel('liegong');
      const who = nameOf(target);
      const cardText = detail.card ? cardLabel(detail.card as Card) : '【杀】';
      if (detail.skipped === true) {
        text = `${who} 因【${label}】不能使用【闪】响应 ${player.name} 的${cardText}，跳过求闪`;
      } else {
        const conds: string[] = [];
        if (detail.byHandGteHp === true) conds.push('目标手牌数≥黄忠体力值');
        if (detail.byHandLteRange === true) conds.push('目标手牌数≤黄忠攻击范围');
        text = `${player.name} 发动【${label}】（目标：${who}；条件：${conds.join('或') || '满足烈弓条件'}；目标手牌 ${String(detail.handCount ?? '')}，黄忠体力 ${String(detail.hp ?? '')}，攻击范围 ${String(detail.attackRange ?? '')}）`;
      }
      break;
    }
    case 'fankui': {
      const from = detail.target as Player | undefined;
      const place = typeof detail.place === 'string' ? detail.place : 'hand';
      const card = detail.card as Card | undefined;
      const got = card ? `${placeLabel(place)}${cardLabel(card)}` : '一张手牌';
      text = `${player.name} 发动【反馈】，获得 ${nameOf(from)} 的${got}`;
      break;
    }
    case 'tiandu':
      text = `${player.name} 发动【天妒】，获得判定牌${detail.card ? ` ${cardLabel(detail.card as Card)}` : ''}`;
      break;
    case 'kuanggu': {
      const recovered = typeof detail.recovered === 'number' ? detail.recovered : 0;
      text =
        recovered > 0
          ? `${player.name} 的【狂骨】生效：对 ${nameOf(target)} 造成伤害后回复 ${recovered} 点体力（体力 ${String(detail.hpBefore ?? '')} → ${String(detail.hpAfter ?? '')}）`
          : `${player.name} 的【狂骨】生效：对 ${nameOf(target)} 造成伤害，但体力已满，未回复体力`;
      break;
    }
    case 'mengjin':
      text = `${player.name} 发动【猛进】：弃置 ${nameOf(target)} 的一张牌`;
      break;
    case 'yingzi':
      text = `${player.name} 发动【英姿】：本阶段额外摸一张牌`;
      break;
    case 'biyue':
      text = `${player.name} 发动【闭月】摸一张牌`;
      break;
    case 'keji':
      text = `${player.name} 发动【克己】跳过弃牌阶段`;
      break;
    case 'guicai':
    case 'guidao': {
      const label = skillLabel(skill);
      const card = detail.card as Card | undefined;
      const previous = detail.previous as Card | undefined;
      const src = detail.fromPlace === 'equip' ? '以装备区的' : '以';
      text = `${player.name} 发动【${label}】，${src} ${card ? cardLabel(card) : '一张牌'} 替换判定牌 ${previous ? cardLabel(previous) : '（无）'}（${skillLabel(String(detail.reason ?? ''))}，判定者：${nameOf(detail.who)}）`;
      break;
    }
    case 'jianxiong': {
      const cards = (Array.isArray(detail.cards) ? detail.cards : []) as Card[];
      text = `${player.name} 发动【奸雄】，获得造成伤害的牌 ${cards.map((card) => cardLabel(card)).join('、')}`;
      break;
    }
    case 'ganglie': {
      const who = nameOf(target);
      if (detail.mode === 'discard') {
        text = `${player.name} 的【刚烈】生效：${who} 选择弃置两张手牌`;
      } else if (detail.mode === 'forced-damage') {
        text = `${player.name} 的【刚烈】生效：${who} 无法弃置两张手牌，受到 ${player.name} 对其造成的 1 点伤害`;
      } else {
        text = `${player.name} 的【刚烈】生效：${who} 受到 ${player.name} 对其造成的 1 点伤害`;
      }
      break;
    }
    case 'luoyi': {
      if (detail.phase === 'draw') {
        text = `${player.name} 发动【裸衣】：本回合少摸一张牌，本回合【杀】与【决斗】造成的伤害 +1`;
      } else {
        const card = detail.card as Card | undefined;
        text = `${player.name} 的【裸衣】生效：${card ? cardLabel(card) : '伤害牌'} 伤害 +1（${String(detail.before ?? 1)} → ${String(detail.after ?? 2)}）`;
      }
      break;
    }
    case 'yiji': {
      if (detail.phase === 'give') {
        const to = detail.to as Player | undefined;
        text = detail.kept === true ? `${player.name} 将一张牌留给自己（遗计）` : `${player.name} 将一张牌交给 ${nameOf(to)}（遗计）`;
      } else {
        text = `${player.name} 发动【遗计】：摸两张牌并分配（第 ${String(detail.point ?? 1)}/${String(detail.total ?? 1)} 点伤害）`;
      }
      break;
    }
    case 'luoshen': {
      const card = detail.card as Card | undefined;
      text = detail.phase === 'gain'
        ? `${player.name} 的【洛神】立即获得判定牌 ${card ? cardLabel(card) : ''}`
        : `${player.name} 发动【洛神】`;
      break;
    }
    case 'jizhi':
      text = `${player.name} 发动【集智】摸一张牌`;
      break;
    case 'jieming': {
      const who = nameOf(target);
      text = `${player.name} 发动【节命】（目标：${who}）令其摸 ${String(detail.count ?? 0)} 张牌（手牌 ${String(detail.handBefore ?? '')} → ${String(detail.handAfter ?? '')}）`;
      break;
    }
    case 'leiji':
      text = `${player.name} 发动【雷击】（目标：${nameOf(target)}）`;
      break;
    case 'xingshang': {
      const equips = ((Array.isArray(detail.equips) ? detail.equips : []) as Card[]).map((card) => cardLabel(card)).join('、') || '（无）';
      const judgeZone = ((Array.isArray(detail.judgeZone) ? detail.judgeZone : []) as Card[]).map((card) => cardLabel(card)).join('、') || '（无）';
      text = `${player.name} 发动【行殇】，获得 ${nameOf(target)} 的所有牌：手牌 ${String(detail.handCount ?? 0)} 张、装备区 ${equips}、判定区 ${judgeZone}`;
      break;
    }
    case 'xiaoji':
      text = `${player.name} 发动【枭姬】摸两张牌`;
      break;
    case 'lianying':
      text = `${player.name} 发动【连营】摸一张牌`;
      break;
    case 'bazhen':
      text = `${player.name} 的【八阵】生效：视为装备【八卦阵】`;
      break;
    case 'shuangxiong': {
      const card = detail.card as Card | undefined;
      if (detail.phase === 'gain') {
        text = `${player.name} 发动【双雄】获得判定牌${card ? cardLabel(card) : ''}`;
      } else if (detail.phase === 'unmark') {
        text = `${player.name} 的【双雄】效果结束：本回合手牌当【决斗】的标记清除`;
      } else if (detail.phase === 'mark') {
        const color = detail.judgeColor === 'red' ? '红色' : '黑色';
        text = `${player.name} 的【双雄】：判定牌为${color}，本回合可将${detail.judgeColor === 'red' ? '黑色' : '红色'}手牌当【决斗】使用`;
      } else {
        text = `${player.name} 发动【双雄】放弃摸牌并进行判定`;
      }
      break;
    }
    case 'tuxi': {
      const ts = (Array.isArray(detail.targets) ? detail.targets : []) as Array<{ target?: Player; handBefore?: number; handAfter?: number }>;
      if (detail.phase === 'result') {
        text = `${player.name} 的【突袭】结算完毕：${ts.map((t) => `${nameOf(t.target)} 手牌 ${String(t.handBefore)} → ${String(t.handAfter)}`).join('、')}`;
      } else {
        const names = ts.map((t) => nameOf(t.target)).join('、');
        text = `${player.name} 发动【突袭】放弃摸牌，从 ${names} ${ts.length > 1 ? '各' : ''}随机获得一张手牌`;
      }
      break;
    }
    case 'shensu': {
      const card = detail.card as Card | undefined;
      const discarded = detail.discarded as Card | undefined;
      const who = nameOf(target);
      if (detail.option === 1) {
        text = `${player.name} 发动【神速】：跳过判定阶段和摸牌阶段，视为对 ${who} 使用${card ? cardLabel(card) : '【杀】'}（虚拟）`;
      } else {
        text = `${player.name} 发动【神速】：弃置装备${discarded ? cardLabel(discarded) : '一张'}，跳过出牌阶段，视为对 ${who} 使用${card ? cardLabel(card) : '【杀】'}（虚拟）`;
      }
      break;
    }
    case 'xiangle': {
      const attacker = nameOf(target);
      if (detail.mode === 'discard') {
        const c = detail.card as Card | undefined;
        text = `${player.name} 的【享乐】生效：${attacker} 弃置基本牌${c ? cardLabel(c) : '一张'}，此【杀】继续生效`;
      } else if (detail.mode === 'no-basic') {
        text = `${player.name} 的【享乐】生效：${attacker} 没有基本牌，【杀】对 ${player.name} 无效`;
      } else {
        text = `${player.name} 的【享乐】生效：${attacker} 未弃置基本牌，【杀】对 ${player.name} 无效`;
      }
      break;
    }
    case 'wansha':
      text = `${player.name} 的【完杀】生效：本回合除 ${player.name} 外，只有处于濒死状态的角色才能使用【桃】`;
      break;
    case 'huoshou': {
      if (detail.mode === 'immune') {
        text = `${player.name} 的【祸首】生效：【南蛮入侵】对 ${player.name} 无效`;
      } else {
        text = `${player.name} 的【祸首】生效：${nameOf(target)} 受到的【南蛮入侵】伤害来源视为 ${player.name}`;
      }
      break;
    }
    case 'zaiqi': {
      // 牌堆不足 X 时按实际亮出张数写日志（detail.revealed；旧负载回退 x）
      const shown = String(typeof detail.revealed === 'number' ? detail.revealed : (detail.x ?? 0));
      if (detail.phase === 'result') {
        text = `${player.name} 的【再起】：亮出 ${shown} 张，其中红桃 ${String(detail.hearts ?? 0)} 张回复 ${String(detail.recovered ?? 0)} 点体力并弃置，其余 ${String(detail.gained ?? 0)} 张收入手牌`;
      } else {
        text = `${player.name} 发动【再起】放弃摸牌（亮出牌堆顶 ${shown} 张）`;
      }
      break;
    }
    case 'juxiang': {
      if (detail.mode === 'immune') {
        text = `${player.name} 的【巨象】生效：【南蛮入侵】对 ${player.name} 无效`;
      } else {
        const c = detail.card as Card | undefined;
        text = `${player.name} 发动【巨象】获得${c ? cardLabel(c) : '【南蛮入侵】'}`;
      }
      break;
    }
    case 'yinghun': {
      const who = nameOf(target);
      if (detail.phase === 'result') {
        text = `${player.name} 的【英魂】结算：${who} 实际摸 ${String(detail.drawCount ?? 0)} 张、弃置 ${String(detail.discardCount ?? 0)} 张（X=${String(detail.x ?? 0)}）`;
      } else {
        const mode = detail.mode === 'd1tx' ? '摸1张牌然后弃X张牌' : '摸X张牌然后弃1张牌';
        text = `${player.name} 发动【英魂】令 ${who} 执行：${mode}（X=${String(detail.x ?? 0)}）`;
      }
      break;
    }
    case 'zhiheng': {
      const n = typeof detail.count === 'number' ? detail.count : 0;
      text = `${player.name} 发动【制衡】：弃置 ${n} 张牌，然后摸 ${n} 张牌`;
      break;
    }
    case 'kurou':
      text = `${player.name} 发动【苦肉】，失去 1 点体力`;
      break;
    case 'fanjian': {
      const who = nameOf(target);
      if (detail.phase === 'result') {
        const shown = typeof detail.suit === 'string' ? detail.suit : '';
        const chosen = typeof detail.chosen === 'string' ? detail.chosen : '';
        text = detail.match === true
          ? `${who} 展示的牌为${suitName(shown)}，与所选花色${suitName(chosen)}相同，不造成伤害`
          : `${who} 展示的牌为${suitName(shown)}，与所选花色${suitName(chosen)}不同，${player.name} 对其造成 1 点伤害`;
      } else {
        text = `${player.name} 对 ${who} 发动【反间】`;
      }
      break;
    }
    case 'jieyin': {
      text = `${player.name} 发动【结姻】（目标：${nameOf(target)}），弃置两张手牌，令双方各回复 1 点体力`;
      break;
    }
    case 'zhijian': {
      const card = detail.card as Card | undefined;
      const slot = typeof detail.slot === 'string' ? slotLabel(detail.slot) : '';
      text = `${player.name} 发动【直谏】，将手牌${card ? cardLabel(card) : '一张装备牌'}置入 ${nameOf(target)} 的装备区${slot ? `（${slot}）` : ''}，然后摸一张牌`;
      break;
    }
    case 'qingnang': {
      const card = detail.card as Card | undefined;
      if (detail.phase === 'result') {
        text = `${player.name} 的【青囊】：${nameOf(target)} 体力已满，未实际回复体力`;
      } else {
        text = `${player.name} 发动【青囊】，弃置手牌${card ? cardLabel(card) : '一张牌'}，令 ${nameOf(target)} 回复 1 点体力`;
      }
      break;
    }
    case 'qiangxi': {
      const card = detail.card as Card | undefined;
      const source = detail.fromHand === true ? '手牌的武器' : '装备区的武器';
      text = detail.mode === 'discardWeapon'
        ? `${player.name} 发动【强袭】（目标：${nameOf(target)}），弃置${source}${card ? cardLabel(card) : '一张'}`
        : `${player.name} 发动【强袭】（目标：${nameOf(target)}），失去 1 点体力`;
      break;
    }
    case 'rende': {
      // 公开 SkillUsed 行不含牌名；给牌明细由 CardsObtained 按观察者脱敏输出（H1-01）。
      // 这里只在累计首次达到 2 张时补一行阈值结算说明（H1-03：满血未回复也要写清）。
      if (detail.thresholdReached !== true) return [];
      const recovered = typeof detail.recovered === 'number' ? detail.recovered : 0;
      text = recovered > 0
        ? `${player.name} 的【仁德】累计首次达到 2 张，回复 ${recovered} 点体力`
        : `${player.name} 的【仁德】累计首次达到 2 张，但体力已满，未实际回复体力`;
      break;
    }
    case 'quhu': {
      const tiger = detail.target as Player | undefined;
      if (detail.phase === 'win') {
        if (detail.noWolf === true) {
          text = `${player.name}【驱虎】拼点获胜，但 ${nameOf(tiger)} 攻击范围内没有可指定的另一名角色，无事发生`;
        } else {
          text = `${player.name} 发动【驱虎】令 ${nameOf(tiger)} 对其攻击范围内的 ${nameOf(detail.wolf)} 造成 1 点伤害`;
        }
      } else {
        text = `${player.name}【驱虎】拼点没赢：${nameOf(tiger)} 对 ${player.name} 造成 1 点伤害`;
      }
      break;
    }
    case 'tianyi': {
      text =
        detail.phase === 'success'
          ? `${player.name}【天义】拼点获胜：本回合攻击范围无限、可额外使用一张【杀】、使用【杀】时可额外指定一个目标`
          : `${player.name}【天义】拼点没赢：本回合不能使用【杀】`;
      break;
    }
    case 'liuli': {
      const discarded = detail.discarded as Card | undefined;
      const from = detail.from as Player | undefined;
      const redirected = detail.card as Card | undefined;
      text = `${player.name} 发动【流离】，弃置${discarded ? cardLabel(discarded) : '一张牌'}，将 ${nameOf(from)} 的${redirected ? cardLabel(redirected) : '【杀】'}的目标由 ${player.name} 转移给 ${nameOf(target)}`;
      break;
    }
    case 'tianxiang': {
      if (detail.phase === 'draw') {
        const x = typeof detail.x === 'number' ? detail.x : 0;
        text = `${nameOf(target)} 因【天香】已损失 ${x} 点体力，摸 ${x} 张牌`;
      } else {
        const heart = detail.card as Card | undefined;
        const source = detail.source as Player | undefined;
        const sourceCard = detail.sourceCard as Card | undefined;
        // 无牌来源（刚烈/强袭/驱虎等）只写来源名，不写多余的「的」；无来源有牌（闪电）写牌名
        const fromText = source
          ? sourceCard
            ? `${source.name} 的${cardLabel(sourceCard)}`
            : source.name
          : sourceCard
            ? cardLabel(sourceCard)
            : '无来源';
        text = `${player.name} 发动【天香】，弃置手牌${heart ? cardLabel(heart) : '一张红桃牌'}，将${fromText}造成的 ${String(detail.amount ?? 1)} 点伤害转移给 ${nameOf(target)}`;
      }
      break;
    }
    case 'haoshi': {
      if (detail.phase === 'draw') {
        text = `${player.name} 发动【好施】，额外摸两张牌`;
      } else {
        text = `${player.name} 因【好施】须将一半（${String(detail.count ?? 0)} 张）手牌交给手牌最少的 ${nameOf(target)}`;
      }
      break;
    }
    case 'dimeng': {
      const a = detail.a as Player | undefined;
      const b = detail.b as Player | undefined;
      const na = String(detail.handA ?? 0);
      const nb = String(detail.handB ?? 0);
      if (detail.phase === 'swap') {
        text = `${nameOf(a)} 与 ${nameOf(b)} 交换手牌（${nameOf(a)}：${na} 张 → ${nb} 张；${nameOf(b)}：${nb} 张 → ${na} 张）`;
      } else {
        text = `${player.name} 发动【缔盟】，选择 ${nameOf(a)}（手牌 ${na} 张）与 ${nameOf(b)}（手牌 ${nb} 张），须弃置 ${String(detail.x ?? 0)} 张牌`;
      }
      break;
    }
    case 'guzheng': {
      if (detail.phase === 'invoke') {
        text = `${player.name} 对 ${nameOf(target)} 的弃牌阶段发动【固政】（弃牌堆中有 ${String(detail.count ?? 0)} 张此阶段弃置的手牌）`;
      } else if (detail.phase === 'return') {
        const card = detail.card as Card | undefined;
        text = `${player.name} 将弃牌堆中的${card ? cardLabel(card) : '一张牌'}返还给 ${nameOf(target)}（固政）`;
      } else {
        const cards = cardList(detail.cards as unknown[] | undefined);
        text = `${player.name} 发动【固政】获得其余弃牌：${cardsText(cards)}`;
      }
      break;
    }
    case 'wushuang': {
      const cardText = detail.card ? cardLabel(detail.card as Card) : '【杀】';
      if (detail.mode === 'slash') {
        text = `${player.name} 的【无双】生效：${nameOf(target)} 需连续使用两张【闪】才能抵消${cardText}`;
      } else if (detail.mode === 'slash-result') {
        text =
          detail.hit === true
            ? `${nameOf(target)} 只使用了 ${String(detail.jinks ?? 0)} 张【闪】，不足以抵消 ${player.name} 的【无双】${cardText}，此【杀】仍命中`
            : `${nameOf(target)} 连续使用两张【闪】，抵消了 ${player.name} 的【无双】${cardText}`;
      } else {
        text = `${player.name} 的【无双】生效：${nameOf(target)} 每次需连续打出两张【杀】响应【决斗】`;
      }
      break;
    }
    case 'lijian': {
      const card = detail.card as Card | undefined;
      const user = detail.user as Player | undefined;
      text = `${player.name} 发动【离间】，弃置${card ? cardLabel(card) : '一张牌'}，视为 ${nameOf(user)} 对 ${nameOf(target)} 使用一张无色【决斗】（不能被【无懈可击】响应）`;
      break;
    }
    case 'luanwu': {
      const actor = detail.actor as Player | undefined;
      if (detail.phase === 'invoke') {
        text = `${player.name} 发动限定技【乱武】：其余所有存活角色依次对与其距离最近的角色使用【杀】，否则失去 1 点体力`;
      } else {
        const nearest = (Array.isArray(detail.nearest) ? detail.nearest : []) as Player[];
        const names = nearest.map((each) => each.name).join('、') || '无';
        if (detail.phase === 'nearest') {
          text = `【乱武】：轮到 ${nameOf(actor)}，距离最近的其他角色为 ${names}（距离 ${String(detail.distance ?? '')}）`;
        } else if (detail.phase === 'no-target') {
          text = `${nameOf(actor)} 无法对最近角色（${names}）使用【杀】（乱武）`;
        } else if (detail.phase === 'no-card') {
          text = `${nameOf(actor)} 没有可用的【杀】对最近角色（${names}）使用（乱武）`;
        } else {
          text = `${nameOf(actor)} 放弃对最近角色使用【杀】（乱武）`;
        }
      }
      break;
    }
    case 'songwei':
      text = `${player.name} 发动【颂威】：黑色判定生效，令 ${nameOf(target)} 摸一张牌`;
      break;
    case 'ruoyu': {
      const maxBefore = typeof detail.maxHpBefore === 'number' ? detail.maxHpBefore : player.maxHp;
      const maxAfter = typeof detail.maxHpAfter === 'number' ? detail.maxHpAfter : player.maxHp;
      const hpBefore = typeof detail.hpBefore === 'number' ? detail.hpBefore : player.hp;
      const hpAfter = typeof detail.hpAfter === 'number' ? detail.hpAfter : player.hp;
      const gained = typeof detail.gainedSkill === 'string' ? detail.gainedSkill : 'jijiang';
      text = `${player.name} 的【若愚】觉醒：体力为全场最少（或之一），体力上限 ${maxBefore} → ${maxAfter}，回复 1 点体力（体力 ${hpBefore} → ${hpAfter}），永久获得技能【${skillLabel(gained)}】`;
      break;
    }
    case 'niepan': {
      const count = typeof detail.cardCount === 'number' ? detail.cardCount : 0;
      const hpBefore = typeof detail.hpBefore === 'number' ? detail.hpBefore : player.hp;
      const hpAfter = typeof detail.hpAfter === 'number' ? detail.hpAfter : player.hp;
      text = `${player.name} 发动限定技【涅槃】：弃置区域内所有牌（${count} 张）${detail.wasFaceDown === true ? '并重置武将牌为正面' : ''}，摸三张牌，体力回复至 3 点（体力 ${hpBefore} → ${hpAfter}）`;
      break;
    }
    case 'fangzhu': {
      const x = typeof detail.x === 'number' ? detail.x : 0;
      text = `${player.name} 发动【放逐】，令 ${nameOf(target)} 摸 ${x} 张牌（${player.name} 已损失 ${x} 点体力），然后将其武将牌翻面`;
      break;
    }
    case 'jushou':
      text = `${player.name} 发动【据守】：摸三张牌，然后将武将牌翻面`;
      break;
    case 'beige': {
      const card = detail.card as Card | undefined;
      const who = nameOf(target);
      const source = detail.source as Player | undefined;
      const suit = typeof detail.suit === 'string' ? detail.suit : '';
      const sourceAlive = detail.sourceAlive === true;
      let effect: string;
      if (suit === 'heart') effect = `${who} 回复 1 点体力`;
      else if (suit === 'diamond') effect = `${who} 摸两张牌`;
      else if (suit === 'club') {
        effect = sourceAlive && source
          ? `${source.name} 弃置 ${Math.min(2, typeof detail.sourceCardCount === 'number' ? detail.sourceCardCount : 2)} 张牌`
          : '伤害来源已不在场，无效果';
      } else if (suit === 'spade') {
        effect = sourceAlive && source ? `${source.name} 将武将牌翻面` : '伤害来源已不在场，无效果';
      } else effect = '无效果';
      text = `${player.name} 发动【悲歌】，弃置${card ? cardLabel(card) : '一张牌'}，令 ${who} 进行判定（${suit ? suitName(suit) : '无花色'}）：${effect}`;
      break;
    }
    case 'duanchang': {
      const lost = Array.isArray(detail.lostSkills) ? (detail.lostSkills as string[]) : [];
      const names = lost.map((key) => skillLabel(key)).join('、');
      text = `${player.name} 的【断肠】生效：${nameOf(target)} 失去当前所有技能${names ? `（${names}）` : ''}，直到游戏结束`;
      break;
    }
    case 'fangquan': {
      const card = detail.card as Card | undefined;
      text = detail.phase === 'skip'
        ? `${player.name} 发动【放权】，跳过出牌阶段`
        : `${player.name} 发动【放权】，弃置手牌${card ? cardLabel(card) : '一张'}，令 ${nameOf(target)} 进行一个额外回合`;
      break;
    }
    case 'buqu': {
      const revealed = cardList(detail.revealed as unknown[] | undefined);
      const cards = cardList(detail.cards as unknown[] | undefined);
      const hp = typeof detail.hp === 'number' ? detail.hp : player.hp;
      if (detail.phase === 'reveal') {
        const dups = (Array.isArray(detail.duplicates) ? detail.duplicates : []) as number[];
        const now = cardsText(cardList(detail.all as unknown[] | undefined));
        const lack = detail.shortfall === true ? `；牌堆与弃牌堆不足，未能凑齐所需张数（需 ${typeof detail.need === 'number' ? detail.need : '?'} 张）` : '';
        text = `${player.name} 的【不屈】亮出 ${revealed.length} 张牌置于武将牌上：${cardsText(revealed)}（体力 ${hp}，不屈牌共 ${(detail.all as unknown[] | undefined)?.length ?? revealed.length} 张：${now}${dups.length ? `；点数重复：${dups.join('、')}` : '；点数均不同'}${lack}）`;
      } else if (detail.phase === 'shortfall') {
        const need = typeof detail.need === 'number' ? detail.need : 0;
        const have = typeof detail.have === 'number' ? detail.have : cards.length;
        text = `${player.name} 的【不屈】牌堆与弃牌堆均无足够牌可亮（体力 ${hp}，需要 ${need} 张，实有 ${have} 张），不能免死，进入死亡结算`;
      } else if (detail.phase === 'duplicate') {
        const dups = (Array.isArray(detail.numbers) ? detail.numbers : []) as number[];
        text = `${player.name} 的【不屈】牌点数重复（${dups.join('、')}），不能免死，进入濒死结算`;
      } else if (detail.phase === 'alive') {
        text = `${player.name} 的【不屈】生效：不屈牌点数均不同，选择不死（体力 ${hp}，继续存活于场上，不屈牌：${cardsText(cards)}）`;
      } else if (detail.phase === 'dead') {
        text = `${player.name} 放弃【不屈】免死，进入死亡结算（体力 ${hp}）`;
      } else if (detail.phase === 'discard') {
        const remain = cardList(detail.remain as unknown[] | undefined);
        text = `${player.name} 的【不屈】移除并弃置不屈牌${cardsText(cards)}（体力 ${hp}，剩余 ${remain.length} 张）`;
      } else if (detail.phase === 'clear') {
        text = `${player.name} 的【不屈】弃置全部不屈牌：${cardsText(cards)}（体力 ${hp}）`;
      } else {
        text = `${player.name} 发动【不屈】`;
      }
      break;
    }
    case 'guanxing': {
      const viewed = typeof detail.viewed === 'number' ? detail.viewed : 0;
      const top = typeof detail.top === 'number' ? detail.top : 0;
      const bottom = typeof detail.bottom === 'number' ? detail.bottom : 0;
      // 隐私：公开日志只写观看张数与置顶/置底数量，绝不写牌名与点数
      text = `${player.name} 发动【观星】，观看牌堆顶 ${viewed} 张牌：置顶 ${top} 张，置底 ${bottom} 张`;
      break;
    }
    case 'huoji': {
      const target = detail.target as Player | undefined;
      const revealed = detail.revealed as Card | undefined;
      if (detail.phase === 'no-discard') {
        text = `${player.name} 的【火计】：${nameOf(target)} 展示了${revealed ? cardLabel(revealed) : '一张手牌'}，${player.name} 没有同花色的手牌，未造成伤害`;
      } else {
        text = `${player.name} 的【火计】：${nameOf(target)} 展示了${revealed ? cardLabel(revealed) : '一张手牌'}，${player.name} 放弃弃置同花色手牌，未造成伤害`;
      }
      break;
    }
    case 'qiaobian': {
      const card = detail.card as Card | undefined;
      const skipped = typeof detail.skipped === 'string' ? detail.skipped : '';
      if (detail.phase === 'skip') {
        text = `${player.name} 发动【巧变】，弃置手牌${card ? cardLabel(card) : '一张'}，跳过${phaseLabel(skipped)}阶段`;
      } else if (detail.phase === 'result') {
        const ts = (Array.isArray(detail.targets) ? detail.targets : []) as Array<{ target?: Player; handBefore?: number; handAfter?: number }>;
        const each = ts.length > 1 ? '各' : '';
        text = `${player.name} 的【巧变】跳过摸牌阶段：从 ${ts.map((t) => nameOf(t.target)).join('、')} 手里${each}随机抽取一张手牌（${ts.map((t) => `${nameOf(t.target)} 手牌 ${String(t.handBefore)} → ${String(t.handAfter)}`).join('、')}）`;
      } else {
        const from = detail.from as Player | undefined;
        const to = detail.to as Player | undefined;
        const movedCard = detail.movedCard as Card | undefined;
        const place = typeof detail.place === 'string' ? placeLabel(detail.place) : '场上';
        text = `${player.name} 发动【巧变】，弃置手牌${card ? cardLabel(card) : '一张'}，跳过出牌阶段：将 ${nameOf(from)} ${place}的${movedCard ? cardLabel(movedCard) : '一张牌'}移到 ${nameOf(to)} 的${place}`;
      }
      break;
    }
    default:
      text = `${player.name} 发动技能【${skillLabel(skill)}】`;
  }
  return [entry('skill', text)];
}

function skillDeclined(p: Fields): LogEntry[] {
  const player = p.player as Player;
  const skill = typeof p.skill === 'string' ? p.skill : '';
  if (!player || !skill) return [];
  // 铁骑（马超）/烈弓（黄忠）：owner 口径「未发动则无技能行」。拒绝发动只在界面上完成选择，
  // 日志不写发动行、判定行或结果行（引擎照常发 SkillDeclined 通知，其他订阅者仍可见）。
  if (skill === 'tieqi' || skill === 'liegong') return [];
  const data = (p.data ?? {}) as Fields;
  const beneficiary = data.beneficiary as Player | undefined;
  if (skill === 'huangtian' && beneficiary) {
    return [entry('skill', `${player.name} 未向 ${withGeneral(beneficiary)} 交出牌（黄天）`)];
  }
  return [entry('skill', `${player.name} 放弃发动【${skillLabel(skill)}】`)];
}

function nullified(p: Fields): LogEntry[] {
  const by = p.by as Player;
  const card = p.card as Card;
  const against = p.against as { from?: Player; to?: Player; card?: Card } | undefined;
  if (!by || !card || !against?.card) return [];
  const from = against.from;
  const to = against.to;
  const againstCard = against.card;
  // 反无懈：抵消对象是另一张无懈可击；其余牌写清「谁使用的哪张牌 对 谁的效果」——
  // 多目标牌（五谷丰登/桃园结义/南蛮/万箭）只被抵消其中一个目标时，不能读成整张牌被取消。
  const what = againstCard.objectName === 'nullification'
    ? `${nameOf(from ?? to)} 的${cardLabel(againstCard)} 的效果`
    : to
      ? `${nameOf(from)} 使用的${cardLabel(againstCard)} 对 ${to.name} 的效果`
      : `${nameOf(from)} 使用的${cardLabel(againstCard)}的效果`;
  if (card.viewAsSkill) {
    const subcards = cardList(p.subcards as unknown[] | undefined);
    return [entry('respond', `${by.name} 发动【${skillLabel(card.viewAsSkill)}】，将 ${cardsText(subcards)} 当作${cardLabel(card)}使用，抵消了 ${what}`)];
  }
  return [entry('respond', `${by.name} 使用${cardLabel(card)}，抵消了 ${what}`)];
}

function equipChanged(p: Fields): LogEntry[] {
  const player = p.player as Player;
  const card = p.card as Card;
  const replaced = p.replaced as Card | undefined;
  if (!player || !card) return [];
  const slot = slotLabel(slotOfEquip(card.objectName));
  const slotText = slot ? `（${slot}）` : '';
  const replacedText = replaced ? `，替换下${cardLabel(replaced)}（进入弃牌堆）` : '';
  return [entry('equip', `${player.name} 装备了${cardLabel(card)}${slotText}${replacedText}`)];
}

function died(p: Fields): LogEntry[] {
  const player = p.player as Player;
  if (!player) return [];
  const out: LogEntry[] = [];
  out.push(entry('death', `☠ ${player.name} 阵亡 · 身份：${roleLabel(p.role as string | undefined)}`));
  const damage = p.damage as
    | { from?: Player; damage?: number; nature?: string; card?: Card }
    | undefined;
  const killer = p.killer as Player | undefined;
  let cause: string;
  if (damage) {
    const amount = typeof damage.damage === 'number' ? damage.damage : 1;
    const nature = NATURE_TEXT(damage.nature);
    const card = damage.card ? cardLabel(damage.card) : '';
    if (killer) {
      cause = `被 ${killer.name} 的${card || '伤害'} 击杀（${amount} 点${nature}伤害）`;
    } else if (damage.card) {
      cause = `因${card}受到 ${amount} 点${nature}伤害而阵亡`;
    } else {
      cause = `因 ${amount} 点${nature}伤害而阵亡`;
    }
  } else if (killer) {
    cause = `被 ${killer.name} 击杀`;
  } else {
    cause = '阵亡（无伤害来源）';
  }
  out.push(entry('death', `死因：${cause}`));
  const thrown = (Array.isArray(p.thrownCards) ? p.thrownCards : []) as Array<{
    card: Card;
    place: string;
  }>;
  if (!thrown.length) {
    out.push(entry('death', '遗牌：无'));
  } else {
    const groups = new Map<string, string[]>();
    for (const each of thrown) {
      // 不屈牌在死亡遗牌里标「不屈牌」而不是泛泛的「特殊区」（S4）
      const key = each.place === 'special' ? '不屈牌' : placeLabel(each.place);
      const list = groups.get(key) ?? [];
      list.push(cardLabel(each.card));
      groups.set(key, list);
    }
    const text = [...groups.entries()].map(([where, list]) => `${where}：${list.join('、')}`).join('；');
    out.push(entry('death', `遗牌进入弃牌堆：${text}`));
  }
  return out;
}

function gameOver(p: Fields): LogEntry[] {
  const winners = (Array.isArray(p.winners) ? p.winners : []) as Player[];
  const names = winners.map((each) => each.name).join('、');
  const roles = new Set(winners.map((each) => each.role));
  let text: string;
  if (roles.has('rebel')) text = `—— 结束：反贼阵营胜（${names}）——`;
  else if (roles.has('renegade')) text = `—— 结束：内奸胜（${names}）——`;
  else if (roles.has('lord') || roles.has('loyalist')) text = `—— 结束：主公方胜（${names}）——`;
  else text = `—— 结束：${names} 胜 ——`;
  return [entry('result', text)];
}

const LOGGED_PHASES = new Set(['judge', 'draw', 'play', 'discard']);

/**
 * 一次通知 → 若干条日志。不是「记进日志的事实」的通知（询问、AI 思考等）返回空数组。
 * `viewer.human` 是观察者；为 undefined 时任何人的摸牌/暗牌都不写牌名（保守默认）。
 */
export function logEntries(type: Notify, payload: unknown, viewer: LogViewer = {}): LogEntry[] {
  const p = (payload ?? {}) as Fields;
  switch (type) {
    case Notify.GameStart:
      return gameStart(p, viewer);
    case Notify.TurnStart: {
      const player = p.player as Player | undefined;
      if (!player) return [];
      if (p.extra === true) {
        return [entry('turn', `— ${player.name} 的额外回合${typeof p.turn === 'number' ? `（第 ${p.turn} 回合）` : ''} —`)];
      }
      return [entry('turn', `— ${player.name} 的回合${typeof p.turn === 'number' ? `（第 ${p.turn} 回合）` : ''} —`)];
    }
    case Notify.TurnEnd: {
      const player = p.player as Player | undefined;
      if (!player) return [];
      return [entry('turn', p.extra === true ? `— ${player.name} 的额外回合结束 —` : `— ${player.name} 的回合结束 —`)];
    }
    case Notify.TurnedOver: {
      const player = p.player as Player | undefined;
      if (!player) return [];
      if (p.reason === 'turn-skip') {
        return [entry('info', `${player.name} 的武将牌翻回正面，跳过整个回合`)];
      }
      return p.faceDown === true
        ? [entry('info', `${player.name} 将武将牌翻至背面（下回合翻回正面并跳过该回合）`)]
        : [entry('info', `${player.name} 将武将牌翻回正面`)];
    }
    case Notify.Chained: {
      const player = p.player as Player | undefined;
      if (!player) return [];
      const from = p.from as Player | undefined;
      const by = from ? `，来源：${from.name}` : '';
      if (p.chained === true) {
        const cause = p.card ? cardLabel(p.card as Card) : '铁索连环';
        return [entry('info', `${player.name} 被横置（${cause}${by}）`)];
      }
      if (p.reason === 'chain') {
        return [entry('info', `${player.name} 受到铁索连环传导伤害后被重置${from ? `，来源：${from.name}` : ''}`)];
      }
      if (p.reason === 'niepan') {
        return [entry('info', `${player.name} 的武将牌重置：解除横置状态（涅槃）`)];
      }
      return [entry('info', `${player.name} 被重置（铁索连环${by}）`)];
    }
    case Notify.PhaseChanged: {
      const player = p.player as Player | undefined;
      const phase = typeof p.phase === 'string' ? p.phase : '';
      if (!player || !LOGGED_PHASES.has(phase)) return [];
      return [entry('phase', `· ${player.name} 进入${phaseLabel(phase)}阶段`)];
    }
    case Notify.PhaseSkipped: {
      const player = p.player as Player | undefined;
      const phase = typeof p.phase === 'string' ? p.phase : '';
      if (!player) return [];
      return [entry('phase', `· ${player.name} 跳过${phaseLabel(phase)}阶段`)];
    }
    case Notify.CardsDrawn: {
      const player = p.player as Player | undefined;
      const cards = cardList(p.cards as unknown[] | undefined);
      if (!player) return [];
      if (isHuman(viewer, player)) {
        return [entry('private', `${player.name} 摸了 ${cards.length} 张牌：${cardsText(cards)}`)];
      }
      // 他人（AI）摸牌：只报张数，不写牌名
      return [entry('draw', `${player.name} 摸了 ${cards.length} 张牌`)];
    }
    case Notify.CardUsed:
      return cardUsed(p);
    case Notify.CardResponded:
      return cardResponded(p);
    case Notify.CardDeclined:
      return cardDeclined(p);
    case Notify.UseCardDeclined: {
      const player = p.player as Player | undefined;
      const subject = p.subject as Player | undefined;
      if (!player) return [];
      if (p.purpose === 'collateral') {
        return [entry('respond', `${player.name} 未对 ${nameOf(subject)} 使用【杀】（借刀杀人）`)];
      }
      // 只有青龙偃月刀追刀才写「未再使用【杀】（青龙偃月刀）」（B4-02 / D2）：
      // 乱武放弃由紧随其后的 SkillUsed luanwu phase=decline 专属行负责；其它 purpose 不发日志。
      if (p.purpose !== 'blade') return [];
      return [entry('respond', `${player.name} 未再使用【杀】（青龙偃月刀）`)];
    }
    case Notify.CardsDiscarded:
      return cardsDiscarded(p);
    case Notify.CardsObtained:
      return cardsObtained(p, viewer);
    case Notify.CardsRevealed: {
      const cards = cardList(p.cards as unknown[] | undefined);
      if (p.reason === 'zaiqi') {
        const by = p.by as Player | undefined;
        return [entry('info', `${by ? by.name : '孟获'} 的【再起】亮出牌堆顶 ${cards.length} 张：${cardsText(cards)}`)];
      }
      if (p.reason === 'fanjian') {
        const to = p.player as Player | undefined;
        const from = p.from as Player | undefined;
        if (!to || !from || !cards.length) return [];
        return [entry('info', `${to.name} 获得并展示了 ${from.name} 的一张手牌：${cardsText(cards)}（反间）`)];
      }
      if (p.reason === 'huoji') {
        const by = p.by as Player | undefined;
        const from = p.from as Player | undefined;
        if (!by || !cards.length) return [];
        return [entry('info', `${by.name} 展示了手牌${cardsText(cards)}（火攻${from ? `，使用者：${from.name}` : ''}）`)];
      }
      return [entry('info', `五谷丰登亮出 ${cards.length} 张牌：${cardsText(cards)}`)];
    }
    case Notify.AmazingGracePicked: {
      const player = p.player as Player | undefined;
      const card = p.card as Card | undefined;
      if (!player || !card) return [];
      // 「选择了」是公开记录，不等于入手：真实「获得」只在全员选完统一发放的 CardsObtained 才写。
      return [entry('info', `${player.name} 从五谷丰登亮出的牌中选择了${cardLabel(card)}`)];
    }
    case Notify.AmazingGraceFinished:
      // 终态清场通知没有新的牌务事实；五谷入弃由后续 CardsDiscarded/使用移动日志照旧记录。
      return [];
    case Notify.PoolLeftover: {
      const cards = cardList(p.cards as unknown[] | undefined);
      if (!cards.length) return [];
      return [entry('info', `五谷丰登剩余的 ${cards.length} 张牌进入弃牌堆：${cardsText(cards)}`)];
    }
    case Notify.EquipChanged:
      return equipChanged(p);
    case Notify.DelayedTrickPlaced: {
      const card = p.card as Card | undefined;
      const to = p.to as Player | undefined;
      if (!card || !to) return [];
      return [entry('info', `${cardLabel(card)} 置入 ${to.name} 的判定区`)];
    }
    case Notify.DelayedTrickMoved: {
      const card = p.card as Card | undefined;
      const from = p.from as Player | undefined;
      const to = p.to as Player | undefined;
      if (!card || !from || !to) return [];
      // 按移动原因渲染尾注，而不是按牌名：巧变移动实体【闪电】不是「闪电传递」（G1-04）
      const cause = typeof p.reason === 'string' ? p.reason : undefined;
      const tail = cause === 'qiaobian' ? '（巧变）' : cause === 'lightning' ? '（闪电传递）' : card.objectName === 'lightning' ? '（闪电传递）' : '（巧变）';
      return [entry('info', `${cardLabel(card)} 从 ${from.name} 的判定区移到 ${to.name} 的判定区${tail}`)];
    }
    case Notify.DelayedTrickCleared: {
      const card = p.card as Card | undefined;
      const player = p.player as Player | undefined;
      if (!card) return [];
      const tail = player ? `（原判定者：${player.name}）` : '';
      if (p.reason === 'nullified') {
        return [entry('info', `${cardLabel(card)} 因被【无懈可击】抵消，进入弃牌堆${tail}`)];
      }
      return [entry('info', `${cardLabel(card)} 结算完毕，进入弃牌堆${tail}`)];
    }
    case Notify.DamageTaken:
      return damageTaken(p);
    case Notify.DamagePrevented:
      return damagePrevented(p);
    case Notify.HpRecovered:
      return hpRecovered(p);
    case Notify.HpLost: {
      const player = p.player as Player | undefined;
      if (!player) return [];
      const amount = typeof p.amount === 'number' ? p.amount : 1;
      const hp = typeof p.hpBefore === 'number' && typeof p.hpAfter === 'number'
        ? `（体力 ${p.hpBefore} → ${p.hpAfter}）`
        : '';
      return [entry('damage', `${player.name} 失去 ${amount} 点体力${hp}`)];
    }
    case Notify.DyingEntered: {
      const who = p.who as Player | undefined;
      if (!who) return [];
      const hp = typeof p.hp === 'number' ? p.hp : who.hp;
      const needed = typeof p.needed === 'number' ? p.needed : 1;
      // 写「还差 N 点体力」而不是「N 张桃」：救援等加回复量的技能会让一张桃不止回 1 点
      return [entry('dying', `⚠ ${who.name} 进入濒死状态（体力 ${hp}，还差 ${needed} 点体力）`)];
    }
    case Notify.DyingResolved: {
      const who = p.who as Player | undefined;
      if (!who) return [];
      const hp = typeof p.hp === 'number' ? p.hp : who.hp;
      return [entry('heal', `${who.name} 脱离濒死状态（体力 ${hp}）`)];
    }
    case Notify.JudgeFinished: {
      const who = p.who as Player | undefined;
      if (!who) return [];
      const reason = typeof p.reason === 'string' ? p.reason : '';
      const described = describeJudge({
        who,
        pattern: typeof p.pattern === 'string' ? p.pattern : '',
        good: p.good === true,
        reason,
        ...(p.card ? { card: p.card as Card } : {}),
        ...(typeof p.effectiveSuit === 'string' ? { effectiveSuit: p.effectiveSuit as Suit } : {}),
      });
      return [entry('judge', `判定 · ${who.name} · ${skillLabel(reason)} · ${described}`)];
    }
    case Notify.Nullified:
      return nullified(p);
    case Notify.Pindian:
      return pindianResult(p);
    case Notify.ChoiceMade: {
      const player = p.player as Player | undefined;
      const skill = typeof p.skill === 'string' ? p.skill : '';
      const choice = typeof p.choice === 'string' ? p.choice : '';
      // 选将结果由开局行统一列出（武将牌明置）；这里不重复刷屏
      if (!player || skill === 'general-selection') return [];
      const x = typeof p.x === 'number' ? p.x : undefined;
      return [entry('info', `${player.name} 的选择：${choiceLabel(skill, choice, x)}（${skillLabel(skill)}）`)];
    }
    case Notify.SkillUsed:
      return skillUsed(p);
    case Notify.SkillDeclined:
      return skillDeclined(p);
    case Notify.Died:
      return died(p);
    case Notify.GameOver:
      return gameOver(p);
    default:
      return [];
  }
}
