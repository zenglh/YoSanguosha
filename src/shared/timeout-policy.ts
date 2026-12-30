import type {
  Card,
  CardChoiceRequest,
  ChoiceRequest,
  DiscardRequest,
  Player,
  SelectCardsRequest,
} from '../engine';

/**
 * 超时 / 显式取消的权威托管策略（phase45）。**全项目唯一一份**：
 * 旧 Web 的 `HumanAgent` 与服务端 `RemoteHumanAgent` 都委托这里；
 * `src/web/human-agent.ts` 只再导出 `fallbackCardValue/forcedFallback` 兼容旧 import。
 *
 * 返回值是引擎期望的原始类型（`Card|null`、`Card[]|null`、`boolean`、`string`、
 * `Player[]|null` 等），不是协议 DTO。
 */

/**
 * 托管选牌用的稳定留牌价值：越小越先交出去（W 校准：按具体牌定价，不再「装备一律低于锦囊」）。
 * - 低值基本牌：其它基本 10 < 杀 20 < 闪 30；
 * - 可弃的低值锦囊：过河拆桥 45、借刀杀人 46、决斗 48、南蛮/万箭 50、乐/兵粮 55、闪电 50 左右；
 * - 装备：武器/防具/坐骑 80–84（麒麟弓、青釭剑、诸葛连弩、八卦阵等保护牌不再被当成 60 垫底送走）；
 * - 高价值牌最后：顺手 72、五谷 84、桃园 86、无中 90、无懈 95、桃 100。
 * 好施 seed12 手牌：两张杀 + 过河 + 决斗 是最低的四张；青釭剑/麒麟弓/无中/无懈全部保留。
 */
export function fallbackCardValue(card: Card): number {
  switch (card.objectName) {
    case 'peach':
      return 100;
    case 'nullification':
      return 95;
    case 'ex_nihilo':
      return 90;
    case 'god_salvation':
      return 86;
    case 'amazing_grace':
      return 84;
    case 'snatch':
      return 72;
    case 'dismantlement':
      return 45;
    case 'collateral':
      return 46;
    case 'duel':
      return 48;
    case 'savage_assault':
    case 'archery_attack':
    case 'lightning':
      return 50;
    case 'indulgence':
    case 'supply_shortage':
      return 55;
    case 'jink':
      return 30;
    case 'slash':
      return 20;
    default:
      break;
  }
  if (card.type === 'equip') {
    // 装备按槽位/关键度：武器（麒麟弓/青釭剑/连弩等）82、防具 84、坐骑 80；均低于无中(90)等保护牌
    if (/Bow|Sword|Crossbow|Spear|Axe|Halberd|Blade|DoubleSword|IceSword|Qinggang/i.test(card.objectName)) return 82;
    if (/EightDiagram|Renwang|Vine/i.test(card.objectName)) return 84;
    return 80;
  }
  if (card.type === 'trick') return 60;
  if (card.type === 'basic') return 10;
  return 60;
}

/**
 * `forced` 选牌（不可取消）在超时/未选足时的**托管自动选择**（phase33 W 一般 UX）：
 * 不再机械地取候选前 N 张，而是按用途选最有利的牌——
 * - 拼点（目标方必须亮一张）：出点数最大的手牌（同点先出留牌价值低的），最大化拼点胜算；
 * - 其余强制选牌（好施强制给出一半手牌等）：先交出留牌价值最低的牌（废牌/装备/锦囊在前，桃最后），
 *   同值按候选顺序稳定破平。
 * 纯函数，供 `HumanAgent` 超时托管与界面「取消」路径共用，可直接单测。
 */
export function forcedFallback(req: SelectCardsRequest): Card[] {
  const count = Math.max(0, Math.min(req.max, req.candidates.length, Math.max(req.min, 0)));
  if (count === 0) return [];
  if (req.reason === 'pindian') {
    const ranked = [...req.candidates].sort(
      (a, b) => b.number - a.number || fallbackCardValue(a) - fallbackCardValue(b) || a.id - b.id,
    );
    return ranked.slice(0, count);
  }
  const ranked = [...req.candidates].sort(
    (a, b) => fallbackCardValue(a) - fallbackCardValue(b) || a.id - b.id,
  );
  return ranked.slice(0, count);
}

/** 服务端与旧 Web 共用的 11 类询问标识（线上协议 prompt kind 同名）。 */
export type FallbackKind =
  | 'play'
  | 'use-card'
  | 'respond-card'
  | 'select-cards'
  | 'discard'
  | 'choice'
  | 'choose-player'
  | 'choose-players'
  | 'invoke-skill'
  | 'choose-card'
  | 'guanxing';

/** 每类询问到期/取消时交给引擎的原生值类型。 */
export interface FallbackResult {
  'play': null;
  'use-card': null;
  'respond-card': null;
  'select-cards': Card[] | null;
  'discard': Card[];
  'choice': string;
  'choose-player': null;
  'choose-players': Player[];
  'invoke-skill': boolean;
  'choose-card': Card | null;
  'guanxing': null;
}

/** 各 kind 的托管策略（protocol-v1 §5.1 唯一表）。 */
export function fallbackFor<K extends FallbackKind>(
  kind: K,
  req?: K extends 'select-cards' ? SelectCardsRequest
    : K extends 'discard' ? DiscardRequest
    : K extends 'choice' ? ChoiceRequest
    : K extends 'choose-players' ? { readonly candidates: readonly Player[]; readonly min: number }
    : K extends 'choose-card' ? CardChoiceRequest
    : unknown,
): FallbackResult[K] {
  switch (kind as FallbackKind) {
    case 'select-cards': {
      const select = req as SelectCardsRequest;
      return (select.forced ? forcedFallback(select) : null) as FallbackResult[K];
    }
    case 'discard': {
      const discard = req as DiscardRequest;
      return (discard.allowCancel ? [] : discard.candidates.slice(0, discard.count)) as FallbackResult[K];
    }
    case 'choice': {
      const choice = req as ChoiceRequest;
      // 英魂（Chibi default_choice=d1tx）：超时默认选「摸1弃X」而不是「摸X弃1」，避免给敌方补牌
      const picked = choice.skill === 'yinghun' && choice.choices.includes('d1tx') ? 'd1tx' : (choice.choices[0] ?? '');
      return picked as FallbackResult[K];
    }
    case 'choose-players': {
      const multi = req as { readonly candidates: readonly Player[]; readonly min: number };
      return multi.candidates.slice(0, Math.max(0, multi.min)) as FallbackResult[K];
    }
    case 'invoke-skill':
      return false as FallbackResult[K];
    case 'choose-card': {
      const choose = req as CardChoiceRequest;
      return (choose.visible[0] ?? null) as FallbackResult[K];
    }
    // play / use-card / respond-card / choose-player / guanxing：放弃（null），与旧 HumanAgent 逐项一致
    default:
      return null as FallbackResult[K];
  }
}
