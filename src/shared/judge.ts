import { cardLabel } from './names';

/**
 * 判定结论文案（phase46 从 log.ts 拆出的纯函数子模块）：日志与协议 v2 `judge-finished.verdict` 共用同一份。
 * 不 import engine：只用结构类型的牌面字段；`who` 仅为调用方兼容保留，不参与文案。
 */
export interface JudgeInfo {
  readonly who?: unknown;
  readonly pattern: string;
  readonly good: boolean;
  readonly reason: string;
  readonly card?: { readonly id?: number; readonly objectName: string; readonly suit: string; readonly number: number };
  /** 有效花色（红颜等）：有值时判定牌按此花色展示，避免展示黑桃却按红桃结论 */
  readonly effectiveSuit?: string;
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
      const suit = shownCard?.suit;
      const red = suit === undefined ? true : suit === 'heart' || suit === 'diamond' || suit === 'nosuitRed';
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
