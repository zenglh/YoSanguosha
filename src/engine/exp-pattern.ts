import { Color, colorOf } from './types';
import type { Suit } from './types';
import type { Card } from './types';

/**
 * 表达式匹配：判断一张牌是否符合一条描述它「是什么」的表达式。
 * 形状照参照仓库 `src/package/exppattern.cpp`，语法逐符号对齐。
 *
 * ## 语法
 *
 * 表达式由若干**子式**组成，子式之间用 `#` 分隔——**`#` 是「或」**，任一子式命中即整体命中。
 * 每个子式最多四段，段之间用 `|` 分隔——**`|` 是「且」**，任一段不命中则该子式不命中。
 * 段内用逗号表示「或」，牌名段内还可以用 `+` 表示「且」。
 *
 *   段序：0 = 牌名、1 = 花色、2 = 点数、3 = 位置（**尚未支持**，见下）
 *
 * 这些运算符与直觉相反（`#` 是或、`|` 是且），是本设计的最大坑点，测试专门盯它们。
 *
 * ## 各段写法
 *
 * - **牌名**：`%objectName`（如 `%slash`）、裸 `objectName`、牌型类别（`basic` / `trick` / `equip`）
 * - **花色**：`spade` / `club` / `heart` / `diamond`，或颜色 `black` / `red`
 * - **点数**：`1`–`13`、`A` / `J` / `Q` / `K`、区间 `x~y`（省略左端视为 1、右端视为 13）
 * - `.` 表示通配；`^` 前缀表示取反；缺省的段不参与限制
 *
 * ## 与参照仓库的偏离
 *
 * 1. **不做位置段**（`hand` / `equipped` / 自定义牌区）。它依赖自定义牌区容器（`Player.piles`），
 *    那是 M2 的活。解析器遇到位置段**明确报错**，不静默忽略——静默忽略会让写错的表达式
 *    看起来正常工作，而实际少了限制条件。
 * 2. **`match` 只收一张牌**，不收 `Player`。参照的签名是 `match(player, card)`，但那是为了位置段；
 *    本项目没有位置段，收 `player` 只是个用不上的参数。位置段落地时再加回去。
 * 3. **牌名段的取值口径不同**：参照可以写 Qt 类名（`Slash`）并维护一批别名，本项目没有「每牌一个类」，
 *    改用 `%objectName` / 裸 `objectName` / 牌型类别三种写法。
 */

type FactorKind = 'name' | 'suit' | 'number';

/** 段序 → 段类型。第 4 段（位置）不在这张表里，落到它就是报错。 */
const FACTOR_KINDS: readonly FactorKind[] = ['name', 'suit', 'number'];

/** 段内的一个词。`^` 前缀是**逐词**生效的（照 `exppattern.cpp:48-55`）。 */
interface ExpTerm {
  readonly negated: boolean;
  readonly value: string;
}

/** 一个逗号选项：其中的词之间是「且」。选项之间是「或」。 */
interface ExpOption {
  readonly terms: readonly ExpTerm[];
}

interface ExpFactor {
  readonly kind: FactorKind;
  readonly options: readonly ExpOption[];
}

interface ExpClause {
  readonly factors: readonly ExpFactor[];
  /** 空子式（`''` 或 `#` 两侧）不命中任何牌——不能因为「零因子」就恒真 */
  readonly never: boolean;
}

const NUMBER_ALIASES: Record<string, number> = { A: 1, J: 11, Q: 12, K: 13 };

function numberValue(term: string): number {
  const alias = NUMBER_ALIASES[term];
  if (alias !== undefined) return alias;
  // 只认纯十进制数字：`Number()` 会把 `0x5`、`5.`、`1e2` 都当成合法值，
  // 那样 `||0x5` 会静默地匹配点数 5
  if (!/^\d+$/.test(term)) throw new Error(`点数段不合法: ${term}`);
  const value = Number(term);
  if (value < 1 || value > 13) throw new Error(`点数段不合法: ${term}`);
  return value;
}

/** 校验一个点数项（单值或区间）的写法；不合法即抛错 */
function validateNumberTerm(term: string): void {
  if (term.includes('~')) {
    const [left, right] = term.split('~');
    if (left) numberValue(left);
    if (right) numberValue(right);
    return;
  }
  numberValue(term);
}

function numberMatches(term: string, number: number): boolean {
  if (term.includes('~')) {
    const [left, right] = term.split('~');
    const low = left === undefined || left === '' ? 1 : numberValue(left);
    const high = right === undefined || right === '' ? 13 : numberValue(right);
    return number >= low && number <= high;
  }
  return numberValue(term) === number;
}

function nameMatches(term: string, card: Card): boolean {
  if (term.startsWith('%')) return card.objectName === term.slice(1);
  if (term === 'basic' || term === 'trick' || term === 'equip') return card.type === term;
  return card.objectName === term;
}

function suitMatches(term: string, card: Card, suit: Suit): boolean {
  if (term === 'black') return colorOf(suit) === Color.Black;
  if (term === 'red') return colorOf(suit) === Color.Red;
  return suit === term;
}

function rawTermMatch(kind: FactorKind, value: string, card: Card, suit: Suit): boolean {
  if (value === '.') return true;
  if (kind === 'name') return nameMatches(value, card);
  if (kind === 'suit') return suitMatches(value, card, suit);
  return numberMatches(value, card.number);
}

/** 逐**词**应用它自己的取反（不是整段的取反） */
function termMatches(kind: FactorKind, term: ExpTerm, card: Card, suit: Suit): boolean {
  const hit = rawTermMatch(kind, term.value, card, suit);
  return term.negated ? !hit : hit;
}

/** 任**选项**整组成立即命中——所以 `^spade,heart` 是「不是黑桃，或者是红桃」 */
function factorMatches(factor: ExpFactor, card: Card, suit: Suit): boolean {
  return factor.options.some((option) =>
    option.terms.every((term) => termMatches(factor.kind, term, card, suit)),
  );
}

function parseTerm(text: string): ExpTerm {
  const trimmed = text.trim();
  if (trimmed.startsWith('^')) return { negated: true, value: trimmed.slice(1) };
  return { negated: false, value: trimmed };
}

/** 解析一段。空段与 `.` 都表示「不限制」，返回 undefined。段位越界（位置段）直接报错。 */
function parseFactorAt(text: string, index: number): ExpFactor | undefined {
  // 先判段位：这样 `a|b|c|` 这种**写了第四个空段**的写法也会报错，
  // 而不是因为「段是空的」被静默放行（同一个位置两种待遇是坑）
  if (index >= FACTOR_KINDS.length) {
    throw new Error(
      `表达式第 ${index + 1} 段是位置段，本项目尚未支持（属 M2：依赖自定义牌区容器）`,
    );
  }
  if (text === '' || text === '.') return undefined;

  const kind = FACTOR_KINDS[index] as FactorKind;
  const options = text.split(',').map((option) => ({ terms: option.split('+').map(parseTerm) }));
  if (kind !== 'name' && options.some((option) => option.terms.length > 1)) {
    throw new Error(`只有牌名段能用「+」连词，第 ${index + 1} 段是 ${kind} 段`);
  }
  // 点数段在**解析时**就把取值校验掉，不要等到匹配才炸——写错的表达式要在登记点被抓住
  if (kind === 'number') {
    for (const option of options) {
      for (const term of option.terms) validateNumberTerm(term.value);
    }
  }

  return { kind, options };
}

function parseClause(clauseText: string): ExpClause {
  const factors: ExpFactor[] = [];
  clauseText.split('|').forEach((part, index) => {
    const factor = parseFactorAt(part.trim(), index);
    if (factor) factors.push(factor);
  });
  // 「没有实质内容」= 去掉分隔符与空白后什么都不剩（`''` / `'|'` / `' '`）。
  // 注意 `.` 是**显式通配**，算实质内容——`'.|'` 是有意写通配，不该被判成空子式。
  const substantive = clauseText.replace(/\|/g, '').trim() !== '';
  return { factors, never: !substantive };
}

function parseClauses(source: string): readonly ExpClause[] {
  return source.split('#').map(parseClause);
}

/**
 * 已解析的表达式。解析结果按表达式字符串缓存——表达式会被反复求值（候选高亮这类热路径），
 * 每次都重新切分字符串纯属浪费。参照仓库是每次 `match` 重新解析。
 */
export class ExpPattern {
  /** 解析出来的结构。测试直接断言它，与匹配分开验。 */
  readonly clauses: readonly ExpClause[];

  constructor(source: string) {
    this.clauses = parseClauses(source);
  }

  /** 这张牌是否符合本表达式。**纯函数**，不改牌。 */
  match(card: Card, suitOverride?: Suit): boolean {
    // 有效花色：红颜等按持有者/判定者把黑桃视为红桃；不修改实体牌，调用方按上下文传入
    const suit = suitOverride ?? card.suit;
    return this.clauses.some(
      (clause) =>
        !clause.never && clause.factors.every((factor) => factorMatches(factor, card, suit)),
    );
  }
}

const patterns = new Map<string, ExpPattern>();

/** 取表达式对应的解析结果；同一字符串恒返回同一实例 */
export function expPatternOf(source: string): ExpPattern {
  const cached = patterns.get(source);
  if (cached) return cached;
  const created = new ExpPattern(source);
  patterns.set(source, created);
  return created;
}
