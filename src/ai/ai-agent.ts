import type {
  Agent,
  CardChoiceRequest,
  CardRequest,
  ChoiceRequest,
  DiscardRequest,
  GuanxingAnswer,
  GuanxingRequest,
  PlayAnswer,
  PlayRequest,
  SelectCardsRequest,
  UseCardAnswer,
  UseCardRequest,
} from '../engine/agent';
import { canSelectTarget } from '../engine/card-use';
import type { CardCandidate } from '../engine/card-use';
import { equipOf } from '../engine/equipment';
import { expPatternOf } from '../engine/exp-pattern';
import { quhuWolves, tianxiangHearts } from '../engine/batch6-skills';
import { jijiangLegalTargets } from '../engine/lord-skills';
import { isSlashKey } from '../engine/player';
import type { Player } from '../engine/player';
import { Notify } from '../engine/presenter';
import { CardType, Color, EquipSlot, HandlingMethod, Role, Suit } from '../engine/types';
import type { Card } from '../engine/types';

export interface AiAgentOptions {
  /**
   * 每次决策的思考延时。0 = 立即（测试与自对弈用，保证确定性）；
   * 演示时给 300-600，让人类看得清 AI 在做什么。
   */
  delayMs?: number;
}

/**
 * 简单档 AI：**按公开信息做最朴素的取舍**。
 *
 * 它不推理身份、不记牌、不评估威胁——那些是 M2 的 `add-ai-role-inference`。
 * 它做的三件事：
 *   1. **认明牌关系**：只认公开的身份（主公），据此决定打谁、救谁、帮谁（见 `relation`）；
 *   2. **按牌的作用方向取舍**：对友方有害的牌不出（见 `harmsTarget`）；
 *   3. **发动技能**：一律发动（见 `askForSkillInvoke`），否则 phase14/phase17 做的
 *      装备技能与主公技在实战里一次都不会发生。
 *
 * 所有随机都走 `player.room.rng`，因此同一 seed 下 AI 的行为完全可复现。
 *
 * **M1 的边界**：引擎给每张牌的候选**只带一个目标**（`legalTargetsOf` 是贪心的），
 * 所以 AI 没有「在多个目标之间挑一个」的余地——它表达「不攻击友方」的方式是**不出那张牌**。
 * 枚举多个合法目标归 phase19（人类选目标才需要它）。
 */
export class AiAgent implements Agent {
  /** 巧变：本次发动前算好的净收益计划；紧随其后的选牌/选人/选落点共用同一份性质判断 */
  private qiaobianPlan: QiaobianPlan | undefined;
  /** 天香：本次伤害是否致命（askForSkillInvoke 决定发动后，随后的目标选择沿用同一判据） */
  private tianxiangLethal = false;

  constructor(private readonly options: AiAgentOptions = {}) {}

  /**
   * 响应式出牌。分两类看上下文（`context.kind` 说明这些字段该怎么读）：
   *
   * - **濒死求桃**（`rescue`）：出【桃】是**救**那个目标，所以敌方才不救。
   * - **护驾/激将**（`liege`）与**黄天**（`tribute`）：出的牌是**帮受益者**（`target`），
   *   受益者是敌方就拒绝——AI 不得资敌（phase23）。
   * - **无懈可击**（`nullify`）：出无懈是**取消**那张牌对它目标的结算，方向正好相反——
   *   对被无懈的牌**有害于友方**时该打出去，**有益于友方**时不该打（那等于拆友方的台）。
   *   自己的牌只有一种情形会取消：它正在害自己或友方（例如自己放的【闪电】落回自己/盟友
   *   判定区，此时 `context.from === player` 且 `harmful` 为真）——其余自己的牌一律不无懈。
   *   r4：`lightning` 归入有害（对判定区持有者必造成 3 点雷伤），AI 不再替敌人挡闪电，
   *   同时会为自己/盟友/主公取消闪电。
   *
   * 其余询问（【闪】【杀】）没有上下文，照旧「有候选就出第一张」。
   */
  async askForCard(player: Player, req: CardRequest): Promise<Card | null> {
    await this.think(player);
    const context = req.context;

    // 改判（鬼才/鬼道）：只在能翻转成对己方有利的结果时选牌；否则不打出
    if (context?.kind === 'retrial' && context.target && context.judgePattern !== undefined) {
      const pattern = expPatternOf(context.judgePattern);
      const expected = context.judgeGood === true;
      const want = desiredJudgeGood(player, { who: context.target, reason: context.judgeReason, related: context.judgeRelated });
      const judgeSuit = (c: Card) => context.target!.room.effectiveSuit(c, context.target!);
      const matching = req.candidates.filter((card) => (pattern.match(card, judgeSuit(card)) === expected) === want);
      if (!matching.length) return null;
      // 鬼道可用装备区黑牌：同能翻转时优先手牌，尽量保留关键装备（装备牌加高机会成本）
      const cost = (card: Card) => cardValue(card) + (player.room.getCardPlace(card.id) === 'equip' ? 1000 : 0);
      return matching.reduce((best, card) => (cost(card) < cost(best) ? card : best));
    }

    if (context?.kind === 'rescue' && context.target) {
      if (relation(player, context.target) === 'enemy') return null;
    }

    if ((context?.kind === 'liege' || context?.kind === 'tribute') && context.target) {
      if (relation(player, context.target) === 'enemy') return null;
    }

    if (context?.kind === 'nullify' && context.target && context.card) {
      // 与看破的 ViewAs 触发共用同一个方向判定（wantsNullify）
      if (!wantsNullify(player, { from: context.from, target: context.target, cardName: context.card.objectName })) {
        return null;
      }
    }

    return req.candidates[0] ?? null;
  }

  /**
   * 出牌阶段：在候选里挑**得分最高**的那个，并**原样交回它自带的合法目标**——
   * 目标由引擎算好、人机共用同一份，AI 不改它（也没有可改的余地，见类注释）。
   *
   * 全部候选都是负分时放弃：例如自己是忠臣、唯一能打到的【杀】目标却是主公。
   */
  async askForUseCard(player: Player, req: UseCardRequest): Promise<UseCardAnswer | null> {
    await this.think(player);
    // 借刀/青龙追刀（purpose 有值）：允许把丈八的两张手牌当杀——那是规则给的求杀窗口，
    // 不响应会白交武器/少一次追刀；出牌阶段主动用丈八仍留给人（见 bestCardAnswer）。
    return this.bestCardAnswer(player, req.candidates, req.purpose !== undefined).answer;
  }

  /**
   * 出牌阶段的完整决策：在可出的牌与可发动的非牌主动技能（批次 5 的 8 条）之间挑得分最高者。
   * 副作用（摸牌/回血/给牌）全在引擎里结算，AI 只回答「出哪张牌」或「发动哪个技能」。
   */
  async askForPlayAction(player: Player, req: PlayRequest): Promise<PlayAnswer | null> {
    await this.think(player);
    const card = this.bestCardAnswer(player, req.candidates);
    let bestSkill: string | undefined;
    let bestSkillScore = Number.NEGATIVE_INFINITY;
    for (const option of req.activeSkills ?? []) {
      const score = scoreActiveSkill(player, option.skill);
      if (score > bestSkillScore) {
        bestSkillScore = score;
        bestSkill = option.skill;
      }
    }
    // 牌得分与技能得分直接比较；同分优先出牌（保持既有行为）。负分技能一律不发
    if (bestSkill && bestSkillScore > 0 && bestSkillScore > card.score) {
      // 激将主动空点防重复（G3-02）：记下「本回合已尝试 + 当时提供者状态」；提供者状态不变就不再点
      if (bestSkill === 'jijiang') {
        jijiangActiveAttempt.set(player, { turn: player.room.turnCount, signature: jijiangProviderSignature(player) });
      }
      return { skill: bestSkill };
    }
    return card.answer;
  }

  /** 候选牌里得分最高的一张；负分 = 「出它不如不出」（仍返回最高分供与技能比较） */
  private bestCardAnswer(
    player: Player,
    candidates: readonly CardCandidate[],
    allowMultiSubcardSlash = false,
  ): { answer: UseCardAnswer | null; score: number } {
    let best: CardCandidate | undefined;
    let bestScore = Number.NEGATIVE_INFINITY;
    let bestCost = Number.POSITIVE_INFINITY;
    let bestKey = '';
    for (const rawCandidate of candidates) {
      // 出牌阶段主动用丈八蛇矛两张手牌换【杀】仍留给人（净亏）；借刀/追刀窗口（allowMultiSubcardSlash）
      // 则按性价比照常评分。其余 ViewAs 转化候选按「目标牌得分 − 子牌机会成本」评分（V2-2）。
      if (!allowMultiSubcardSlash && rawCandidate.card.id < 0 && rawCandidate.card.objectName === 'slash' && (rawCandidate.card.subcards?.length ?? 0) >= 2) continue;
      // 铁索连环（批次 8）：引擎候选的 targets 是贪心集合（行动序前两名，可能含自己/友方）。
      // AI 自行选目标：优先横置未横置的非友方；否则重置已横置的友方；没有正收益目标就不用这张牌。
      // LH-F3：同一出牌阶段已重铸过的实体子牌不再选（防止极小耗尽牌堆时无限重铸同一张牌）
      if (rawCandidate.card.recast === true && (rawCandidate.card.subcards ?? []).some((id) => recastUsedIds(player).has(id))) {
        continue;
      }
      let expanded: CardCandidate[] = [rawCandidate];
      if (rawCandidate.card.objectName === 'iron_chain' && rawCandidate.card.recast !== true) {
        const targets = chooseIronChainTargets(player, rawCandidate.card);
        if (!targets.length) continue;
        expanded = [{ ...rawCandidate, targets }];
      } else if (SINGLE_TARGET_EXPAND.has(rawCandidate.card.objectName)) {
        // HJ-AI1 / DL-03：这些单目标牌引擎候选只带行动序首个合法目标；AI 自行枚举全部合法目标分别评分，
        // 已知敌方优先、未知按收益成本谨慎、友方在 scoreCandidate 里否决。
        expanded = expandSingleTargetCandidates(player, rawCandidate);
      }
      for (const candidate of expanded) {
        const value = evaluateCandidate(player, candidate);
        // 平分取子牌代价最低者；得分与代价都相同用与手牌顺序无关的稳定键（子牌实体 id 排序）破平
        if (
          best === undefined ||
          value.score > bestScore ||
          (value.score === bestScore && (value.cost < bestCost || (value.cost === bestCost && value.key < bestKey)))
        ) {
          bestScore = value.score;
          bestCost = value.cost;
          bestKey = value.key;
          best = candidate;
        }
      }
    }
    // 负分 = 「出它不如不出」。这**不构成僵局**：否决只发生在「我是忠臣且目标涉及主公」这一种
    // 组合上，而且只否掉**那一个**候选——手里还有别的牌照样出。局面推进由 phase20 的
    // 「200 局自对弈不触 turnLimit」断言兜底（见 design.md 的 D2c）。
    if (!best || !Number.isFinite(bestScore) || bestScore < 0) return { answer: null, score: bestScore };
    if (best.card.recast === true) {
      // 记住本次出牌阶段已重铸的实体子牌（按 room.turnCount 分回合，回合更替自动失效）
      for (const id of best.card.subcards ?? []) recastUsedIds(player).add(id);
    }
    return { answer: { card: best.card, targets: [...best.targets] }, score: bestScore };
  }

  /**
   * 主动技能流程里的选牌。按技能取「AI 会主动付出的那部分」：
   * 制衡只弃低价值非装备手牌；仁德给够达阈值的张数（最低价值优先）；其余取最低价值的 min 张。
   * 洗牌用 `room.rng`，同种子可复现。
   */
  async askForCards(player: Player, req: SelectCardsRequest): Promise<Card[] | null> {
    await this.think(player);
    // 火计 · 展示（批次 8）：目标自行选择展示哪张手牌——亮出自己最不值钱的一张，不替使用者挑花色
    if (req.reason === 'huoji-reveal') {
      // 展示不丢牌但会公开信息：优先亮低值基本/低值牌，桃、无中、无懈、核心装备最后（HJ 建议）
      const ranked = [...req.candidates].sort((a, b) => beigeDiscardRank(a) - beigeDiscardRank(b) || a.id - b.id);
      return ranked[0] ? [ranked[0]] : null;
    }
    // 火计 · 弃同花色手牌造成火焰伤害（HJ-AI2）：只弃低值基本（杀/闪等）；桃只在可击杀收尾时例外；
    // 只剩正收益锦囊/手牌装备/桃则放弃（返回 null → 引擎 decline，不扣牌、不受伤）
    if (req.reason === 'huoji') {
      const target = (req.data as { target?: Player } | undefined)?.target;
      if (!target || relation(player, target) === 'ally') return null;
      const affordable = req.candidates.filter((card) => Number.isFinite(huojiCostValue(card, target)));
      if (!affordable.length) return null;
      const ranked = [...affordable].sort(
        (a, b) => (huojiCostValue(a, target) ?? 99) - (huojiCostValue(b, target) ?? 99) || a.id - b.id,
      );
      return ranked[0] ? [ranked[0]] : null;
    }
    if (req.reason === 'zhiheng') {
      const junk = new Set(zhihengJunk(player).map((card) => card.id));
      const picked = req.candidates.filter((card) => junk.has(card.id));
      return picked.length ? picked : null;
    }
    if (req.reason === 'qiangxi') {
      // 强袭弃武器成本：优先弃手牌里的武器（装备区武器继续生效），没有再弃装备区武器
      const handWeapons = req.candidates.filter((card) => player.room.getCardPlace(card.id) === 'hand');
      const pool = handWeapons.length ? handWeapons : req.candidates.filter((card) => player.room.getCardPlace(card.id) === 'equip');
      const pick = pool[0];
      return pick ? [pick] : null;
    }
    if (req.reason === 'zhijian') {
      // 直谏（H2-1）：只在「至少一名已知友方对应槽位为空」的候选里挑；与 scoreActiveSkill / 目标选择同一 ally 判据。
      // 没有可给友方的装备就返回 null（整次不发动、不进入必然 null 的选目标空转）。
      const options = req.candidates.filter((card) => zhijianAllyTargets(player, card).length > 0);
      if (!options.length) return null;
      const ranked = [...options].sort((a, b) => cardValue(a) - cardValue(b) || a.id - b.id);
      return [ranked[0]!];
    }
    if (req.reason === 'jieyin' || req.reason === 'qingnang') {
      // 结姻/青囊成本（H2-2）：只从非保留牌里挑最低成本；保留牌（正收益锦囊/手牌装备）不烧，桃也按高成本后置
      const count = req.reason === 'jieyin' ? 2 : 1;
      const allowed = req.candidates.filter((card) => {
        const value = activeCostValue(card);
        if (!Number.isFinite(value)) return false;
        // 青囊：单张成本必须低于回复 1 点的估值（桃 10 > 8.5 不烧；闪/杀可以）
        return req.reason !== 'qingnang' || value < QINGNANG_HEAL_VALUE;
      });
      if (allowed.length < count) return null;
      const shuffled = player.room.rng.shuffle([...allowed]);
      shuffled.sort((a, b) => activeCostValue(a) - activeCostValue(b));
      return shuffled.slice(0, count);
    }
    if (req.reason === 'pindian') {
      // 拼点：出手中点数最大的牌（K 大、A=1）；同点数优先弃留牌价值低的，确定性破平
      const ranked = [...req.candidates].sort(
        (a, b) => b.number - a.number || cardValue(a) - cardValue(b) || a.id - b.id,
      );
      return ranked[0] ? [ranked[0]] : null;
    }
    if (req.reason === 'lijian' || req.reason === 'liuli') {
      // 离间 / 流离的弃牌成本：只在候选里挑最不值钱的一张（手牌废牌优先，装备/关键锦囊后置）
      const ranked = [...req.candidates].sort(
        (a, b) => discardCostRank(a) - discardCostRank(b) || a.id - b.id,
      );
      return ranked[0] ? [ranked[0]] : null;
    }
    if (req.reason === 'beige') {
      // 悲歌成本：先弃低值基本（其它基本/杀/闪）；桃、无中、无懈等正收益牌最后（G4-03）
      const ranked = [...req.candidates].sort(
        (a, b) => beigeDiscardRank(a) - beigeDiscardRank(b) || a.id - b.id,
      );
      const pick = ranked[0];
      return pick && beigeDiscardRank(pick) <= BEIGE_CHEAP_LIMIT ? [pick] : null;
    }
    if (req.reason === 'qiaobian') {
      // 巧变成本：只付得起低值基本牌；没有就放弃（不烧桃/锦囊/装备），跳弃牌成本可从宽
      const phase = (req.data as { phase?: string } | undefined)?.phase;
      const ranked = [...req.candidates].sort(
        (a, b) => discardCostRank(a) - discardCostRank(b) || a.id - b.id,
      );
      const pick = ranked[0];
      if (!pick) return null;
      if (phase !== 'discard' && discardCostRank(pick) > QIAOBIAN_COST_LIMIT) return null;
      return [pick];
    }
    if (req.reason === 'fangquan') {
      // 批次 7：放权的成本——弃最不值钱的一张（手牌废牌优先，装备与关键锦囊后置）
      const ranked = [...req.candidates].sort(
        (a, b) => discardCostRank(a) - discardCostRank(b) || a.id - b.id,
      );
      return ranked[0] ? [ranked[0]] : null;
    }
    if (req.reason === 'tianxiang') {
      // 天香成本（B2）：只在红桃手牌里挑——优先多余的低值基本牌（杀/闪），
      // 正收益锦囊/手牌装备后置、桃最后；不再按旧 cardValue 把无中/装备排在闪/杀之前
      const ranked = [...req.candidates].sort(
        (a, b) => tianxiangCostRank(a) - tianxiangCostRank(b) || a.id - b.id,
      );
      return ranked[0] ? [ranked[0]] : null;
    }
    if (req.reason === 'huangtian') {
      // 黄天：交给张角一张手牌【闪】或【闪电】。对敌方张角（或明确不友好的受益者）不交；
      // 优先把【闪电】送出去；【闪】只在受益者是友方/主公或手里有多余【闪】时交。
      const beneficiary = (req.data as { beneficiary?: Player } | undefined)?.beneficiary;
      if (!beneficiary || relation(player, beneficiary) === 'enemy') return null;
      const lightning = req.candidates.find((card) => card.objectName === 'lightning');
      if (lightning) return [lightning];
      const jinks = req.candidates.filter((card) => card.objectName === 'jink');
      if (!jinks.length) return null;
      if (relation(player, beneficiary) === 'ally' || jinks.length >= 2) return [jinks[0]!];
      return null;
    }
    const shuffled = player.room.rng.shuffle([...req.candidates]);
    const sorted = [...shuffled].sort((a, b) => cardValue(a) - cardValue(b));
    let count = req.min;
    if (req.reason === 'rende') count = Math.max(1, 2 - player.usedTimes('rende'));
    count = Math.max(req.min, Math.min(req.max, count, req.candidates.length));
    return count > 0 ? sorted.slice(0, count) : null;
  }

  async askForPlayersChosen(
    player: Player,
    candidates: Player[],
    opts: { min: number; max: number; reason: string },
  ): Promise<Player[] | null> {
    await this.think(player);
    if (!candidates.length) return null;
    if (opts.reason === 'qiaobian') {
      // 巧变 · 跳摸牌：只抽非友方（计划排在前面），绝不把友方纳入收益
      const planned = this.qiaobianPlan?.kind === 'draw' ? (this.qiaobianPlan.targets ?? []) : [];
      const byPlan = planned.filter((t) => candidates.includes(t));
      const nonAllies = candidates
        .filter((p) => relation(player, p) !== 'ally')
        .sort((a, b) => b.hand.length - a.hand.length || a.seat - b.seat);
      const ordered = [...byPlan, ...nonAllies.filter((p) => !byPlan.includes(p))];
      const pick = ordered.slice(0, opts.max);
      return pick.length >= opts.min ? pick : null;
    }
    const ranked = [...candidates].sort((a, b) => b.hand.length - a.hand.length);
    const nonAllies = ranked.filter((p) => relation(player, p) !== 'ally');
    const pick = nonAllies.slice(0, opts.max);
    if (pick.length < opts.min) {
      for (const p of ranked) {
        if (pick.length >= opts.min) break;
        if (!pick.some((x) => x.seat === p.seat)) pick.push(p);
      }
    }
    return pick.length ? pick : null;
  }

  async askForChoice(player: Player, req: ChoiceRequest): Promise<string> {
    await this.think(player);
    // 刚烈来源：手牌够 2 张时简单档优先弃 2 张手牌，避免吃伤害
    // 不屈（批次 8）：点数全不同时报「存活/放弃」——AI 总选 alive（旧经典 Chibi default_choice=alive）
    if (req.skill === 'buqu' && req.choices.includes('alive')) return 'alive';
    if (req.skill === 'ganglie' && req.choices.includes('discard')) return 'discard';
    if (req.skill === 'xiangle' && req.choices.includes('discard')) {
      return player.hand.filter((c) => c.type === 'basic').length >= 2 ? 'discard' : 'giveUp';
    }
    if (req.skill === 'yinghun') {
      const target = (req.data as { target?: Player } | undefined)?.target;
      return target && relation(player, target) === 'ally' ? 'dxt1' : 'd1tx';
    }
    // 强袭的成本二选一（H1 后：武器牌可在手牌或装备区）：有手牌武器可弃时优先弃它（不损体力、
    // 装备区武器仍生效）；否则血够（>=2）失去体力，血残（<2）弃装备区武器保命；cancel 放第一项防超时误扣。
    if (req.skill === 'qiangxi') {
      const d = req.data as { handWeapon?: boolean; equipWeapon?: boolean } | undefined;
      if (d?.handWeapon && req.choices.includes('discardWeapon')) return 'discardWeapon';
      if (req.choices.includes('loseHp') && player.hp >= 2) return 'loseHp';
      if (req.choices.includes('discardWeapon')) return 'discardWeapon';
      if (req.choices.includes('loseHp')) return 'loseHp';
      return req.choices.includes('cancel') ? 'cancel' : (req.choices[0] ?? '');
    }
    // 反间：目标在不知道周瑜手牌的情况下随机猜一种花色（room.rng 确定性）
    if (req.skill === 'fanjian') {
      const guessed = player.room.rng.pick(req.choices);
      if (guessed !== undefined) return guessed;
    }
    const picked = player.room.rng.pick(req.choices);
    if (picked === undefined) throw new Error(`askForChoice(${req.skill}): 候选为空`);
    return picked;
  }

  async askForPlayerChosen(player: Player, candidates: Player[], reason = ''): Promise<Player | null> {
    await this.think(player);
    // 反间：只对敌方用；血最少的优先
    if (reason === 'fanjian') {
      const enemies = candidates.filter((p) => relation(player, p) === 'enemy');
      if (!enemies.length) return null;
      return enemies.reduce((best, p) => (p.hp < best.hp || (p.hp === best.hp && p.hand.length < best.hand.length) ? p : best));
    }
    // 结姻：不帮敌方回血；友方优先，其次非敌方，血最少者优先
    if (reason === 'jieyin') {
      const allowed = candidates.filter((p) => relation(player, p) !== 'enemy');
      if (!allowed.length) return null;
      const allies = allowed.filter((p) => relation(player, p) === 'ally');
      const pool = allies.length ? allies : allowed;
      return pool.reduce((best, p) => (p.hp < best.hp ? p : best));
    }
    // 直谏：只给已知友方（避免资敌）
    if (reason === 'zhijian') {
      const allies = candidates.filter((p) => relation(player, p) === 'ally');
      if (!allies.length) return null;
      return allies.reduce((best, p) => (p.hand.length < best.hand.length ? p : best));
    }
    // 青囊：先自己（已受伤）；否则受伤的友方；不救敌方、不空放满血
    if (reason === 'qingnang') {
      if (candidates.includes(player) && player.isWounded()) return player;
      const allies = candidates.filter((p) => p !== player && p.isWounded() && relation(player, p) === 'ally');
      if (allies.length) return allies.reduce((best, p) => (p.hp < best.hp ? p : best));
      return null;
    }
    // 强袭：敌方优先（血最少），其次非友方
    if (reason === 'qiangxi') {
      const enemies = candidates.filter((p) => relation(player, p) === 'enemy');
      const pool = enemies.length ? enemies : candidates.filter((p) => relation(player, p) !== 'ally');
      if (!pool.length) return null;
      return pool.reduce((best, p) => (p.hp < best.hp ? p : best));
    }
    // 仁德：友方优先，其次非敌方；绝不给敌方
    if (reason === 'rende') {
      const allies = candidates.filter((p) => relation(player, p) === 'ally');
      if (allies.length) return allies.reduce((best, p) => (p.hand.length < best.hand.length ? p : best));
      const neutral = candidates.filter((p) => relation(player, p) !== 'enemy');
      return neutral[0] ?? null;
    }
    // 遗计：先留给自己；次选已知友方或非敌方，绝不主动资敌
    if (reason === 'yiji') {
      if (candidates.includes(player)) return player;
      return candidates.find((p) => relation(player, p) === 'ally') ?? candidates.find((p) => relation(player, p) !== 'enemy') ?? null;
    }
    if (reason === 'jieming') {
      const eligible = candidates.filter(
        (p) => p.alive && p.hand.length < Math.min(p.maxHp, 5) && (p === player || relation(player, p) === 'ally'),
      );
      if (!eligible.length) return null;
      const deficit = (p: Player) => Math.min(p.maxHp, 5) - p.hand.length;
      return eligible.reduce((best, p) => (deficit(p) > deficit(best) || (deficit(p) === deficit(best) && p === player) ? p : best));
    }
    if (reason === 'leiji') {
      const enemies = candidates.filter((p) => relation(player, p) === 'enemy');
      const pool = enemies.length ? enemies : candidates.filter((p) => relation(player, p) !== 'ally');
      if (!pool.length) return null;
      return pool.reduce((best, p) => (p.hp < best.hp ? p : best));
    }
    if (reason === 'shensu') {
      const enemies = candidates.filter((p) => relation(player, p) === 'enemy');
      const pool = enemies.length ? enemies : candidates.filter((p) => relation(player, p) !== 'ally');
      if (!pool.length) return null;
      return pool.reduce((best, p) => (p.hp < best.hp ? p : best));
    }
    if (reason === 'yinghun') {
      const x = Math.max(0, player.maxHp - player.hp);
      const allies = candidates.filter((p) => relation(player, p) === 'ally');
      if (x <= 1) {
        // X=1 只对友方发动（两选项同效）；没有友方候选就放弃，不给敌方免费换牌
        return allies.length ? allies.reduce((best, p) => (p.hand.length > best.hand.length ? p : best)) : null;
      }
      const enemies = candidates.filter((p) => relation(player, p) === 'enemy');
      if (enemies.length) return enemies.reduce((best, p) => (p.hand.length > best.hand.length ? p : best));
      if (allies.length) return allies.reduce((best, p) => (p.hand.length > best.hand.length ? p : best));
      return candidates[0] ?? null;
    }
    if (reason === 'quhu') {
      // 驱虎目标：优先敌方且「赢后能令一个非友方（且不是自己）受伤」的体力更高者
      const good = candidates.filter((t) =>
        quhuWolves(player.room, t).some((w) => w !== player && relation(player, w) !== 'ally'),
      );
      const pool = good.length ? good : candidates;
      const enemies = pool.filter((t) => relation(player, t) === 'enemy');
      const from = enemies.length ? enemies : pool.filter((t) => relation(player, t) !== 'ally');
      if (!from.length) return null;
      return from.reduce((best, t) => (t.hp < best.hp ? t : best));
    }
    if (reason === 'quhu-wolf') {
      // 驱虎赢后指定承受目标伤害的角色：敌方优先（血最少），其次非友方；绝不选自己或已知友方
      const enemies = candidates.filter((w) => w !== player && relation(player, w) === 'enemy');
      const nonAlly = candidates.filter((w) => w !== player && relation(player, w) !== 'ally');
      const pool = enemies.length ? enemies : nonAlly;
      if (!pool.length) return null;
      return pool.reduce((best, w) => (w.hp < best.hp ? w : best));
    }
    if (reason === 'tianyi') {
      // 天义拼点对象：敌方有手牌者优先，其次非友方；手牌越少越可能凑不出大牌
      const enemies = candidates.filter((p) => relation(player, p) === 'enemy');
      const pool = enemies.length ? enemies : candidates.filter((p) => relation(player, p) !== 'ally');
      if (!pool.length) return null;
      return pool.reduce((best, p) => (p.hand.length < best.hand.length ? p : best));
    }
    if (reason === 'liuli') {
      // 流离转移目标：敌方（血最少）优先，其次非友方；只有友方候选则放弃发动
      const enemies = candidates.filter((p) => relation(player, p) === 'enemy');
      const pool = enemies.length ? enemies : candidates.filter((p) => relation(player, p) !== 'ally');
      if (!pool.length) return null;
      return pool.reduce((best, p) => (p.hp < best.hp ? p : best));
    }
    if (reason === 'tianxiang') {
      const lethal = this.tianxiangLethal;
      this.tianxiangLethal = false;
      return tianxiangPreferredTarget(player, candidates, lethal);
    }
    if (reason === 'haoshi') {
      // 强制给牌对象（并列最少者之间选）：友方优先，其次非敌方，最后随便（反正必须给）
      const allies = candidates.filter((p) => relation(player, p) === 'ally');
      const pool = allies.length
        ? allies
        : candidates.filter((p) => relation(player, p) !== 'enemy');
      const finalPool = pool.length ? pool : candidates;
      return finalPool.reduce((best, p) => (p.hand.length < best.hand.length ? p : best));
    }
    if (reason === 'dimeng') {
      const pair = bestDimengPair(player);
      if (!pair) return null;
      if (candidates.includes(pair[0])) return pair[0];
      if (candidates.includes(pair[1])) return pair[1];
      return null;
    }
    if (reason === 'lijian-target') {
      // 离间：被决斗者选敌方（手牌少者更可能拿不出杀），其次非友方
      const enemies = candidates.filter((p) => relation(player, p) === 'enemy');
      const pool = enemies.length ? enemies : candidates.filter((p) => relation(player, p) !== 'ally');
      if (!pool.length) return null;
      return pool.reduce((best, p) =>
        p.hand.length < best.hand.length || (p.hand.length === best.hand.length && p.hp < best.hp) ? p : best,
      );
    }
    if (reason === 'lijian-user') {
      // 离间：视为使用决斗的男性 —— 非友方优先、手牌多者更可能握有【杀】
      const nonAlly = candidates.filter((p) => relation(player, p) !== 'ally');
      const pool = nonAlly.length ? nonAlly : candidates;
      if (!pool.length) return null;
      return pool.reduce((best, p) => (p.hand.length > best.hand.length ? p : best));
    }
    if (reason === 'luanwu') {
      const enemies = candidates.filter((p) => relation(player, p) === 'enemy');
      const pool = enemies.length ? enemies : candidates.filter((p) => relation(player, p) !== 'ally');
      if (!pool.length) return null;
      return pool.reduce((best, p) => (p.hp < best.hp ? p : best));
    }
    if (reason === 'jijiang') {
      // 激将主动使用支的【杀】目标：敌方优先，其次非友方；只有友方候选则放弃
      const enemies = candidates.filter((p) => relation(player, p) === 'enemy');
      const pool = enemies.length ? enemies : candidates.filter((p) => relation(player, p) !== 'ally');
      if (!pool.length) return null;
      return pool.reduce((best, p) => (p.hp < best.hp ? p : best));
    }
    if (reason === 'fangzhu') {
      // 放逐：优先把「翻面跳过回合」压给正面朝上的敌方；其次把已翻面的友方翻回正面；
      // 其余敌方手牌越少越优先；不主动把友方翻到背面。
      const enemiesFaceUp = candidates.filter((p) => relation(player, p) === 'enemy' && p.faceDown !== true);
      if (enemiesFaceUp.length) return enemiesFaceUp.reduce((best, p) => (p.hp < best.hp ? p : best));
      const alliesDown = candidates.filter((p) => relation(player, p) === 'ally' && p.faceDown === true);
      if (alliesDown.length) return alliesDown[0]!;
      const enemies = candidates.filter((p) => relation(player, p) === 'enemy');
      if (enemies.length) return enemies.reduce((best, p) => (p.hand.length < best.hand.length ? p : best));
      return null;
    }
    if (reason === 'fangquan') {
      // 放权：只给友方（优先主公）额外回合；对敌方/未知不授权
      const allies = candidates.filter((p) => relation(player, p) === 'ally');
      if (!allies.length) return null;
      const lord = allies.find((p) => p.isLord);
      if (lord) return lord;
      return allies.reduce((best, p) => (p.hand.length < best.hand.length ? p : best));
    }
    if (reason === 'qiaobian-source') {
      // 巧变 · 跳出牌：按「移走这张牌对谁有利」的事前计划选牌源（G1-02），不再看来源敌我猜方向
      const plan = this.qiaobianPlan;
      if (plan?.kind !== 'play' || !plan.from) return null;
      return candidates.includes(plan.from) ? plan.from : null;
    }
    if (reason === 'qiaobian-target') {
      // 巧变 · 落点：与事前计划同一性质——敌装备只落到自己/友方，友方/自己的延时只送给敌方
      const plan = this.qiaobianPlan;
      if (plan?.kind !== 'play' || !plan.to) return null;
      return candidates.includes(plan.to) ? plan.to : null;
    }
    return player.room.rng.pick(candidates) ?? null;
  }

  /**
   * 技能发动：**一律发动**，只有几条明确的例外。
   *
   * M1 里能被问到的技能大多对发动者有利（麒麟弓弃对方的马、寒冰剑弃对方两张牌换伤害、
   * 护驾/激将让队友替你出牌、黄天把一张【闪】/【闪电】交给同势力的张角）。
   * 例外是**丈八蛇矛**：AI 会拿两张牌换一张【杀】，哪怕手里本来就有真【杀】——
   * 净亏，且没有价值模型能判断。默认**不发动**，留给人类玩家。
   * 这条随 M2 的技能价值表一起撤。
   *
   * **铁骑**（phase24）：询问带 `target`（这句【杀】正在结算的目标）。对敌方与关系未知的
   * 目标发动——判定为红色就能封住对方的【闪】，对发动者有利；对明确友方不发动（封友方的
   * 【闪】是帮倒忙）。1v1 里唯一对手是敌方，所以 AI 马超对目标总会发动。
   *
   * 关键仍是它**不再恒 `false`**：那等于 phase14 与 phase17 做的技能在实战里一次都不会发生。
   */
  async askForSkillInvoke(player: Player, skill: string, data?: unknown): Promise<boolean> {
    await this.think(player);
    if (skill === 'Spear') return false;
    // 观星（批次 8）：准备阶段观看牌堆顶并调整顺序，纯收益；牌堆与弃牌堆都空时没有牌可看，不发动（GX-03）
    if (skill === 'guanxing') return player.room.deck.length > 0 || player.room.discardPile.length > 0;
    if (skill === 'shensu') {
      const d = data as { option?: number; targets?: Player[] } | undefined;
      if (!d || (d.option !== 1 && d.option !== 2)) return false;
      const targets = d.targets ?? [];
      const hostile = targets.filter((p) => relation(player, p) !== 'ally');
      if (!hostile.length) return false;
      const killable = hostile.some((p) => p.hp <= 1);
      if (d.option === 1) return killable || player.hp <= 2;
      // 手牌里的装备牌也可弃（data.equipCount 是手牌+装备区的装备数），不能只看已穿装备
      const equipCount = typeof (d as { equipCount?: number }).equipCount === 'number'
        ? (d as { equipCount: number }).equipCount
        : player.equips.size;
      return killable || player.hp <= 2 || (player.hp <= 3 && equipCount > 0);
    }
    // 英魂：X=1 时两选项同效（摸1弃1），只有能指定已知友方受益才发动；纯敌方局面放弃
    if (skill === 'yinghun') {
      const d = data as { x?: number } | undefined;
      if ((d?.x ?? 0) <= 1) {
        return player.room.players.some((p) => p !== player && p.alive && relation(player, p) === 'ally');
      }
    }
    // ViewAs 响应/代出：任何带明确受益者（护驾/激将/救援的 target、急救的濒死者）的转化，
    // 受益者是敌方就拒绝——AI 不得资敌（与 askForCard 的 liege 检查同一口径，V1-4）。
    // 已有真实对应牌时简单档先用真实牌（交给 askForCard 用共享方向判定）；看破则与真无懈共用 wantsNullify。
    if (skill === 'qingguo' || skill === 'wusheng' || skill === 'longdan' || skill === 'kanpo' || skill === 'jijiu') {
      const d = data as {
        hasReal?: boolean;
        beneficiary?: Player;
        context?: { kind?: string; from?: Player; target?: Player; cardName?: string };
      } | undefined;
      if (d?.beneficiary && relation(player, d.beneficiary) === 'enemy') return false;
      if (d?.hasReal === true) return false;
      // P4A-R1：响应式 ViewAs 只拿低值基本牌（杀/闪）当源牌；手里只剩桃/正收益锦囊/装备
      // （含已装备的红色坐骑、黑锦囊等受保护牌）时宁可不发动，不为普通响应烧掉它们。
      // 急救（jijiu）例外：濒死救命优先，受保护的红色牌允许作为最后的源牌。
      const cheap = skill === 'jijiu' ? true : hasAffordableViewAsSource(player, skill);
      if (skill === 'kanpo') return (d?.context ? wantsNullify(player, d.context) : true) && cheap;
      return cheap;
    }
    if (skill === 'shuangxiong') return player.hand.length >= 2;
    // 裸衣：手里有【杀】或【决斗】才值得少摸一张换增伤
    if (skill === 'luoyi') {
      return player.hand.some((card) => isSlashKey(card.objectName) || card.objectName === 'duel');
    }
    // 鬼才/鬼道：只在当前判定对己方不利且手牌/黑牌能翻转时改判；对己方有利不改
    if (skill === 'guicai' || skill === 'guidao') {
      const d = data as
        | { who?: Player; reason?: string; related?: Player; pattern?: string; good?: boolean; currentCard?: Card; candidates?: Card[] }
        | undefined;
      if (!d?.who || d.pattern === undefined || typeof d.good !== 'boolean' || !d.candidates?.length) return false;
      const pattern = expPatternOf(d.pattern);
      const want = desiredJudgeGood(player, { who: d.who, reason: d.reason, related: d.related });
      const judgeSuit = (c: Card) => d.who!.room.effectiveSuit(c, d.who!);
      const current = d.currentCard ? pattern.match(d.currentCard, judgeSuit(d.currentCard)) === d.good : undefined;
      if (current === want) return false;
      return d.candidates.some((card) => (pattern.match(card, judgeSuit(card)) === d.good) === want);
    }
    // 反馈：不拿明确友方来源的牌（全 AI 身份局避免忠臣吸主公装备/手牌）
    if (skill === 'fankui') {
      const source = (data as { source?: Player } | undefined)?.source;
      if (source && relation(player, source) === 'ally') return false;
    }
    // 节命：只有自己或明确友方有手牌缺口才发动
    if (skill === 'jieming') {
      return player.room.players.some(
        (p) =>
          p.alive &&
          p.hand.length < Math.min(p.maxHp, 5) &&
          (p === player || relation(player, p) === 'ally'),
      );
    }
    // 雷击：至少有一个非明确友方目标才发动
    if (skill === 'leiji') {
      const targets = (data as { targets?: Player[] } | undefined)?.targets ?? [];
      return targets.some((p) => relation(player, p) !== 'ally');
    }
    if (skill === 'tieqi' || skill === 'liegong') {
      const target = (data as { target?: Player } | undefined)?.target;
      if (target && relation(player, target) === 'ally') return false;
      return true;
    }
    // 天香（B2）：有敌方（或自己濒死且存在非友方）可转移 + 成本/收益合适才发动；
    // 绝不把伤害转给友方。有低值红桃基本牌（杀/闪）可付就转；只有桃/正收益锦囊/装备时，
    // 非致命的 1 点小额伤害宁可自己吃下（不烧桃/无中/装备）；濒死或 2 点以上伤害才放宽。
    if (skill === 'tianxiang') {
      this.tianxiangLethal = false;
      const d = data as { amount?: number } | undefined;
      const amount = typeof d?.amount === 'number' && d.amount > 0 ? d.amount : 1;
      // F6-01：致命与否按 hp − amount 判（hp2 吃 2 点、hp3 吃闪电 3 点同样致命），并传给目标选择
      const lethal = player.hp - amount <= 0;
      if (
        tianxiangPreferredTarget(
          player,
          player.room.players.filter((p) => p.alive && p !== player),
          lethal,
        ) === null
      ) {
        return false;
      }
      const hearts = tianxiangHearts(player.room, player);
      if (!hearts.length) return false;
      const cheapest = Math.min(...hearts.map(tianxiangCostRank));
      if (lethal) {
        this.tianxiangLethal = true; // 濒死危机：任何红桃手牌（含桃）都可弃来自救
        return true;
      }
      if (cheapest <= 6) return true; // 有低值基本牌（杀/闪/其它）可付
      if (amount >= 2 && cheapest < 300) return true; // 高伤害：可弃正收益锦囊/装备，仍不烧桃
      return false;
    }
    // 烈刃：自己最大手牌点数 ≥ 10（J/Q/K）且双方都有手牌时拼点
    if (skill === 'lieren') {
      const target = (data as { target?: Player } | undefined)?.target;
      if (!target || !target.alive || player.hand.length === 0 || target.hand.length === 0) return false;
      return Math.max(...player.hand.map((card) => card.number)) >= 10;
    }
    // 好施：摸牌阶段正常摸 2，发动后共摸 4。原本手牌 ≤1 时摸完 ≤5 不会被强制给牌，纯赚；
    // 原本 ≥2 时摸完 >5，必须给出一半（floor(总手牌/2)）给手牌最少的其他角色——只有最少者
    // 里有已知友方才发动（避免把一半手牌交给敌方）。
    if (skill === 'haoshi') {
      if (player.hand.length <= 1) return true;
      const others = player.room.players.filter((p) => p.alive && p !== player);
      if (!others.length) return false;
      const least = Math.min(...others.map((p) => p.hand.length));
      return others.some((p) => p.hand.length === least && relation(player, p) === 'ally');
    }
    // 乱武：是否发动已由 scoreActiveSkill 决定，确认恒真
    if (skill === 'luanwu') return true;
    // 克己（吕蒙）：未出杀才被询问；只有确实需要弃牌（手牌 > 手牌上限）才跳过，纯收益
    if (skill === 'keji') return player.hand.length > player.handLimit();
    // 涅槃：濒死时未用必发动（救命的限定技）
    if (skill === 'niepan') return true;
    // 据守：已翻面（翻回正面无代价）或手牌少/血残需要补牌时发动；优势时不白送下一回合
    if (skill === 'jushou') return player.faceDown === true || player.hand.length <= 2 || player.hp <= 2;
    // 悲歌（G4-02）：同时看受伤者与伤害来源；只付低值基本，不烧桃/锦囊/装备
    if (skill === 'beige') {
      const d = data as { target?: Player; source?: Player } | undefined;
      const victim = d?.target;
      if (!victim) return false;
      const victimRel = relation(player, victim);
      if (victimRel === 'enemy') return false; // 明确敌方受伤不资敌
      const source = d?.source;
      const sourceRel: Relation = source ? relation(player, source) : 'unknown';
      // 来源是明确友方/自己：♣弃友方牌、♠翻友方，一半结果直接伤友方——不发动
      if (sourceRel === 'ally') return false;
      const cheapest = cheapestBeigeCostRank(player);
      if (cheapest === undefined) return false;
      if (victimRel === 'ally') {
        // 受伤者是自己/友方且来源明确为敌：四花色全部有利，任意可弃牌都值得
        if (sourceRel === 'enemy') return true;
        // 来源不明：只付低值基本（其它基本/杀/闪）
        return cheapest <= BEIGE_CHEAP_LIMIT;
      }
      // 受伤者未知：只付低值基本；桃/锦囊/装备不赌
      return cheapest <= BEIGE_CHEAP_LIMIT;
    }
    // 固政（B3）：敌方弃牌只 1 张时还回去自己得 0，不发动；友方 1 张可还其最高价值牌；
    // 能收走其余（count>1）时对非友方也有正收益
    if (skill === 'guzheng') {
      const d = data as { target?: Player; count?: number } | undefined;
      const target = d?.target;
      if (!target) return false;
      const count = typeof d?.count === 'number' ? d.count : 0;
      if (count <= 0) return false;
      if (relation(player, target) === 'ally') return true;
      return count > 1;
    }
    // 放逐：有正面朝上的敌方（翻面拖回合）或已翻面的友方（翻回正面）才发动
    if (skill === 'fangzhu') {
      const others = player.room.players.filter((p) => p.alive && p !== player);
      return (
        others.some((p) => p.faceDown !== true && relation(player, p) === 'enemy') ||
        others.some((p) => p.faceDown === true && relation(player, p) === 'ally')
      );
    }
    // 放权：只有存在友方（主公为明牌友方）且有手牌可弃时才跳过出牌阶段
    if (skill === 'fangquan') {
      const d = data as { phase?: string } | undefined;
      if (d?.phase === 'play') {
        if (player.hand.length === 0) return false;
        return player.room.players.some((p) => p.alive && p !== player && relation(player, p) === 'ally');
      }
      return true;
    }
    // 巧变（G1-01/G1-02）：净收益评估前置到发动前，成本只用低值基本；没有正收益就留着牌
    if (skill === 'qiaobian') {
      const phase = (data as { phase?: string } | undefined)?.phase;
      this.qiaobianPlan = undefined;
      // 跳弃牌：确实要弃牌（手牌超过上限）时，付的那张本来就留不住；从宽，任意手牌可付
      if (phase === 'discard') {
        if (!(player.hand.length > player.handLimit())) return false;
        this.qiaobianPlan = { kind: 'discard' };
        return true;
      }
      const cheapest = qiaobianCheapestCost(player);
      if (cheapest === undefined || cheapest > QIAOBIAN_COST_LIMIT) return false; // 只剩桃/锦囊/装备：不烧保护牌
      if (phase === 'judge') {
        // 只在自己判定区有值得规避的延时锦囊时跳；空判定区不白弃牌
        if (!player.judgeZone.some((card) => QIAOBIAN_AVOID_TRICKS.has(card.objectName))) return false;
        this.qiaobianPlan = { kind: 'judge' };
        return true;
      }
      if (phase === 'draw') {
        // 跳摸 2 换随机偷牌：至少 2 名非友方可抽才划算（1v1 默认不跳；友方不纳入收益）
        const targets = qiaobianDrawTargets(player);
        if (targets.length < 2) return false;
        this.qiaobianPlan = { kind: 'draw', targets: targets.slice(0, 2) };
        return true;
      }
      if (phase === 'play') {
        const plan = qiaobianPlayPlan(player);
        if (!plan) return false;
        this.qiaobianPlan = plan;
        return true;
      }
      return false;
    }
    // 激将响应支（G3-03）：至少一名同势力队友按 AI 自己的出牌规则真的愿意提供才发动；
    // 昂贵的武圣红牌（仅桃/装备）、纯丈八（AI 恒拒）都不算可提供者
    if (skill === 'jijiang') {
      return player.room.players.some((p) => willingJijiangProvider(player, p));
    }
    // 黄天这类「把牌交给别人」的询问带受益者：受益者是敌方就拒绝发动（AI 不得资敌）
    const beneficiary = (data as { beneficiary?: Player } | undefined)?.beneficiary;
    if (beneficiary && relation(player, beneficiary) === 'enemy') return false;
    return true;
  }

  /** 弃牌：弃**价值最低**的 N 张；同价值用房间随机源破平（不依赖排序的稳定性碰运气）。 */
  async askForDiscard(player: Player, req: DiscardRequest): Promise<Card[]> {
    await this.think(player);
    // P4A-R1：响应式 ViewAs（武圣/倾国/龙胆/看破/急救…）与丈八蛇矛选源牌，走与主动转化
    // 相同的 `subcardCost` 成本表（`viewAsSourceRank`）：基本【杀】最便宜、【闪】其次，
    // 正收益锦囊/桃/装备（含已装备的红坐骑）一律排最后——只在没有更便宜的源牌时才动用。
    // 响应不能放弃：候选全为受保护牌时仍按名次照常交出（急救濒死、只剩红装备/桃可救时
    // 会烧受保护牌，这是规则允许的「必须出牌」，口径记为「受保护牌最后、不为必死而放弃」）。
    if (req.purpose === 'viewAs' || req.reason === 'Spear') {
      return [...req.candidates]
        .map((card) => ({ card, rank: viewAsSourceRank(player, card) }))
        .sort((a, b) => a.rank - b.rank || a.card.id - b.card.id)
        .slice(0, req.count)
        .map((each) => each.card);
    }
    if (req.reason === 'beige') {
      // 悲歌 ♣ 伤害来源被迫弃牌（G4-03）：先弃多余基本/低值牌，桃、无中、无懈等保护牌最后
      return [...req.candidates]
        .map((card) => ({ card, rank: beigeDiscardRank(card) }))
        .sort((a, b) => a.rank - b.rank || a.card.id - b.card.id)
        .slice(0, req.count)
        .map((each) => each.card);
    }
    if (req.reason === 'dimeng') {
      // 缔盟成本（B3）：只付低值基本；桃/锦囊/装备受保护，不够付就整次放弃（返回空由引擎取消）
      const affordable = req.candidates
        .filter((card) => Number.isFinite(activeCostValue(card)))
        .sort((a, b) => activeCostValue(a) - activeCostValue(b) || a.id - b.id);
      if (affordable.length < req.count) return [];
      return affordable.slice(0, req.count);
    }
    // 先洗（随机源）再做**稳定**排序，于是同价值的牌按洗后的顺序取——同种子可复现
    const shuffled = player.room.rng.shuffle([...req.candidates]);
    shuffled.sort((a, b) => cardValue(a) - cardValue(b));
    return shuffled.slice(0, req.count);
  }

  /**
   * 从别人的区域里选一张牌（过河拆桥 / 顺手牵羊 / 五谷丰登）。
   *
   * **对友方要挑对他有害的那张**：判定区里的延时锦囊（【乐不思蜀】之类）是压在他身上的，
   * 拿走它是帮忙；他手牌与装备区里的东西对他是资产，拿走是害他。所以先看判定区。
   *
   * 对敌方与未知：明牌里挑**价值最高**的——把对方的东西拿走或丢掉，越值钱越该拿。
   * 没有明牌就返回「要一张手牌」，具体哪张由引擎从对方手牌里随机取。
   */
  async askForCardChosen(player: Player, req: CardChoiceRequest): Promise<Card | null> {
    await this.think(player);
    const { target, visible } = req;
    if (!visible.length) return null;

    if (req.reason === 'buqu') {
      // 不屈移除多余牌（批次 8）：优先弃置点数重复的牌（保留尽量多的不同点数），其次点数小的；同点按 id 稳定破平
      const counts = new Map<number, number>();
      for (const card of visible) counts.set(card.number, (counts.get(card.number) ?? 0) + 1);
      const ranked = [...visible].sort((a, b) => {
        const da = (counts.get(a.number) ?? 0) > 1 ? 0 : 1;
        const db = (counts.get(b.number) ?? 0) > 1 ? 0 : 1;
        return da - db || a.number - b.number || a.id - b.id;
      });
      return ranked[0] ?? null;
    }

    if (req.reason === 'guzheng') {
      // 固政（B3）：返还给友方→挑最有价值的一张；给敌方→只还最不值钱的一张，其余收走。
      // 用专用价值表：无中/无懈/桃/装备实打实高于杀，不再沿用通用 cardValue 把无中当 4
      const ally = relation(player, target) === 'ally';
      return visible.reduce((best, card) => {
        const better = ally
          ? guzhengCardValue(card) > guzhengCardValue(best)
          : guzhengCardValue(card) < guzhengCardValue(best);
        return better ? card : best;
      });
    }

    if (req.reason === 'qiaobian') {
      // 巧变 · 移场牌：只挪事前算好为净收益的那张（敌装备→己方空槽 / 己方或友方延时→敌方）
      const plan = this.qiaobianPlan;
      if (plan?.kind === 'play' && plan.movedCard && visible.some((card) => card.id === plan.movedCard!.id)) {
        return plan.movedCard;
      }
      return visible[0] ?? null;
    }

    if (relation(player, target) === 'ally') {
      const pressing = visible.find((card) => isInJudgeZone(target, card));
      if (pressing) return pressing;
    }

    return visible.reduce((best, card) => (cardValue(card) > cardValue(best) ? card : best));
  }

  /**
   * 观星（批次 8）：给本人安排最好的至多两张置顶（接下来两次摸牌）；若下家是敌方/未知且有
   * 判定区延时锦囊，再在第三张放一张对其不利的判定牌（干扰下家判定）；其余废牌以原顺序置底。
   */
  async askForGuanxing(player: Player, req: GuanxingRequest): Promise<GuanxingAnswer | null> {
    await this.think(player);
    return arrangeGuanxing(player, req.cards);
  }

  private async think(player: Player): Promise<void> {
    const ms = this.options.delayMs ?? 0;
    if (ms > 0) await sleep(ms);
    await player.room.notify(Notify.AiThinking, { player });
  }
}

/** 这张牌在不在某人的**判定区**里——判定区是压在身上的延时锦囊，拿走它是帮忙 */
function isInJudgeZone(player: Player, card: Card): boolean {
  return player.judgeZone.some((each) => each.id === card.id);
}

type Relation = 'ally' | 'enemy' | 'unknown';

/**
 * 我与某人是**公开可知**的什么关系。身份局里唯一公开的身份是主公，所以只有一种情形能判：
 *
 * - **忠臣看主公 = 友**（主公是明牌，忠臣知道自己在保他）
 * - **反贼 / 内奸看主公 = 敌**（主公是明牌，他们的目标就是除掉他）
 * - 其余一律**未知**——反贼互相并不知道身份，主公也不知道谁是忠臣，AI 不假装知道
 *   （那是 M2 的身份推理）。
 *
 * 「未知」不等于敌人：判据里只把 `enemy` 当敌，`unknown` 一律按中立处理。
 *
 * **这个模型不会让 AI 变哑**：只有「忠臣 + 目标是主公」才否决候选，而且否决的是**单个**候选
 * （还有别的牌照样出）。局面推进由 `phase20` 的 200 局自对弈断言兜底。
 */
/** 改判期望的 judgeGood 结果（true=判定成功）。按判定语义区分受益者，避免 AI 自伤或资敌。 */
function desiredJudgeGood(
  me: Player,
  info: { who?: Player; reason?: string; related?: Player },
): boolean {
  if (info.reason === 'leiji' && info.who) {
    // 雷击命中=judgeGood true：张角希望劈非友方；其他人希望敌人被劈、自己/友方不被劈
    return me.hasSkill('leiji') ? relation(me, info.who) !== 'ally' : relation(me, info.who) === 'enemy';
  }
  if (info.reason === 'tieqi') {
    // 铁骑红色命中=目标不能闪；只帮敌方被封锁，不为敌方改红、可为友方取消红色封锁
    const victim = info.related ?? info.who;
    return victim ? relation(me, victim) === 'enemy' : true;
  }
  // 默认：判定通常对判定者有利；对敌人希望不利（judgeGood false），其余保持成功
  return info.who ? relation(me, info.who) !== 'enemy' : true;
}

function relation(me: Player, target: Player): Relation {
  // 自己当然是自己的友方。这条不是修辞：**有些牌会把「我」放进目标里**
  // （借刀杀人的第二个目标可以是使用者自己），不判成友方就会答应「请人砍我」。
  if (target === me) return 'ally';
  // 修订后 M0：1v1（2 人且双方身份齐全）里除自己外唯一对手就是敌方。
  // 判据要求「双方都有身份」：无身份的自对弈测试局面与「只给一方写了身份」的造景不套用。
  // 判据只认 `[主公, 反贼]` 这一档：无身份的测试局面、或「主公 + 忠臣」这种造景不套用。
  if (
    me.room.players.length === 2 &&
    me.room.players.some((each) => each.role === Role.Lord) &&
    me.room.players.some((each) => each.role === Role.Rebel)
  ) {
    return 'enemy';
  }
  // 主公状态是公开的，其余身份不是。无身份局面里没人 isLord，这条顺带兜住那种局面
  if (!target.isLord) return 'unknown';
  switch (me.role) {
    case Role.Loyalist:
      return 'ally';
    case Role.Rebel:
    case Role.Renegade:
      return 'enemy';
    default:
      // 主公本人、或没有身份的局面（引擎自对弈测试）→ 不判关系。
      // 这个分支同时是类型要求的：`role` 可以是 undefined
      return 'unknown';
  }
}

/**
 * 会让**目标**吃亏的牌。M1 的牌型少、方向固定，一张小表够用；不在表里的一律当无害。
 * 【闪电】按「对判定区持有者」判：结算时必对持有者造成 3 点雷电伤害（未命中时只是传给下家，
 * 对当前目标无害但不该由敌方替其取消）；漏了它会让 AI 替敌人无懈闪电、却拒绝保护自己/盟友。
 */
const HARMFUL = new Set(['slash', 'duel', 'savage_assault', 'archery_attack', 'indulgence', 'lightning', 'supply_shortage', 'fire_attack']);

/** 这两张的**方向取决于拿走哪张牌**，所以不在这张表里定死——见 `harmsTarget` */
const STEALING = new Set(['dismantlement', 'snatch']);

/**
 * 对**在场所有人**都有害的牌（AOE）。
 *
 * 单独列出来是因为它们的候选里**没有 `targets`**——`targetFixed` 的牌由牌型自己在
 * 「使用时」填目标，引擎给的候选是空集合（`card-use.ts` 的 `usableCardsOf`）。
 * 于是「逐个目标判友方」那套对它们**根本不会执行**，必须按牌名单独看。
 */
const HARMFUL_TO_ALL = new Set(['savage_assault', 'archery_attack']);

/**
 * 出这张牌，**对第 `index` 个目标**是害他还是帮他。用来实现「对友方有害的牌不出」这条。
 *
 * 三张牌的方向不能只看牌名：
 *
 * - **过河拆桥 / 顺手牵羊**：拿掉他判定区里的延时锦囊是**帮他解围**，拿他的手牌与装备才是害他。
 *   判据是「他的判定区空不空」。
 * - **借刀杀人**：两个目标方向**不同**，按位置分——`targets[0]` 是被借的刀、`targets[1]` 是挨打的人
 *   （引擎的 `targetFilter` 就是这么按顺序收的，`onUse` 也照这个顺序取）。
 *   挨打的人确定吃亏；**被借的刀不按「害」算**——用友方当刀去打敌方是正当打法。
 *
 * shortcut: 被借的刀是否真吃亏，取决于**他手里有没有【杀】**——手牌是看不到的，判不了。
 * 他若没有【杀】就要把武器交出去，那一份损失本判据没有计入（宁可少判、不可误伤友方）。
 * M2 有了记牌与身份推理再细化。
 *
 * **只有一张「有害」表、没有「有益」表**：有益与中性在这里是同一个结论（不害），
 * 分两张表只会多一处要和 `HARMFUL` 同步维护的死代码。
 */
function harmsTarget(target: Player, objectName: string, index: number): boolean {
  if (STEALING.has(objectName)) return target.judgeZone.length === 0;
  if (objectName === 'collateral') return index === 1;
  return HARMFUL.has(objectName);
}

/**
 * 无懈可击的方向判定：真无懈（`askForCard` 的 `context.kind === 'nullify'`）与看破 ViewAs
 * （`viewAsSkill.cost` 透传的公开 context 摘要）共用（V1-3）。
 * 返回 true = 该打出无懈；缺目标或牌名时保守按「打」处理（保持旧行为）。
 */
function wantsNullify(
  player: Player,
  ctx: { from?: Player; target?: Player; cardName?: string },
): boolean {
  if (!ctx.target || !ctx.cardName) return true;
  // 无懈取消的是**那张牌对那个目标的结算**，所以两个方向都要判：
  //   - 对**友方**：他挨打的牌要取消，帮他的牌不能取消（那是拆自己人的台）
  //   - 对**敌方**：正好相反——不能替他挡刀，反而该取消对他有好处的牌
  // 未知关系照常打（取消一张牌通常不亏）。
  // shortcut: 这里的 `target` 是**被无懈那张牌的结算目标**。对【借刀杀人】它是
  // 「被借的刀」而不是「挨打的人」（`onUse` 把 `use.to` 收敛成 `[killer]`），
  // 所以那一格的 `index` 写死 0 = 「不害」——方向上只会**少保护一次**，不会误伤。
  const harmful = harmsTarget(ctx.target, ctx.cardName, 0);
  const who = relation(player, ctx.target);
  // 自己用的牌不自己抵消（1v1 里主公 AI 曾把自用的【借刀杀人】无懈掉）；唯一例外是
  // 这张牌正在害自己/友方——自己放的【闪电】落回自己或盟友判定区时应当无懈自救/救友。
  if (ctx.from === player && !(who === 'ally' && harmful)) return false;
  if (who === 'ally' && !harmful) return false;
  if (who === 'enemy' && harmful) return false;
  return true;
}

/** 一张候选值多少分。负分表示「出它不如不出」。目标是候选**自带**的那份，AI 不改它。 */
function scoreCandidate(me: Player, candidate: CardCandidate): number {
  const { card, targets } = candidate;

  // 【借刀杀人】必须有两个目标（被借的刀 + 挨打的人）才进得了 `onEffect`；候选缺第二目标
  // 就是空放。AI 不出注定无效的牌（phase23）。自伤组合由下面那道 ally 判据否决。
  if (card.objectName === 'collateral' && targets.length < 2) return -1;

  // 会对**明牌友方**出手的牌，直接否决——不管它是【杀】还是【决斗】。
  // 过河拆桥 / 顺手牵羊打友方只有一种正当理由：他判定区里有延时锦囊（见 `harmsTarget`）。
  for (const [index, target] of targets.entries()) {
    if (relation(me, target) === 'ally' && harmsTarget(target, card.objectName, index)) return -1;
  }

  // AOE 的候选里没有 `targets`（见 `HARMFUL_TO_ALL`），上面那一圈对它们不执行，
  // 所以按牌名单独看：场上有明牌友方就不放 —— 否则忠臣会拿【南蛮入侵】逼主公弃【杀】或掉血。
  if (HARMFUL_TO_ALL.has(card.objectName)) {
    const allyAtRisk = me.room.players.some(
      (other) => other.alive && other !== me && relation(me, other) === 'ally',
    );
    if (allyAtRisk) return -1;
  }

  if (card.objectName === 'peach') {
    // `isAvailable` 保证了只在受伤时进候选；越缺血越值得吃
    return 6 + (me.maxHp - me.hp) * 2;
  }

  // ── 批次 8：转化出的虚拟军争牌 ──
  if (card.recast === true) return 2; // 重铸：净得分由子牌机会成本扣减（低值基本牌正收益，保护牌为负）
  if (card.objectName === 'fire_attack') {
    // 火攻（HJ-AI2）：按剩余手牌里「付得起的同花色实体牌」估计命中率与最低成本，净收益 = 命中率 × (伤害价值 − 成本)。
    // 只剩桃（非击杀收尾）/正收益锦囊/装备时付不起 → -1，不白烧转化子牌。
    const subs = new Set(card.subcards ?? []);
    const remaining = me.hand.filter((each) => !subs.has(each.id));
    let best = Number.NEGATIVE_INFINITY;
    for (const target of targets) {
      const affordable = remaining.filter((each) => Number.isFinite(huojiCostValue(each, target)));
      if (!affordable.length) continue;
      const costs = affordable.map((each) => huojiCostValue(each, target)!);
      const cost = Math.min(...costs);
      const suits = new Set(affordable.map((each) => each.suit));
      // 目标手牌越多越可能持有某一可付花色；实体花色均匀近似
      const chance = Math.min(1, (suits.size / 4) * (1 + 0.25 * Math.max(0, target.hand.length - 1)));
      const rel = relation(me, target);
      // 评分单位是相对分值：敌方命中的价值高（含拆牌/火焰传导潜力），未知目标按较低价值谨慎估计
      const damageValue = rel === 'enemy' ? 72 + (target.hp <= 1 ? 12 : target.hp <= 2 ? 6 : 0) : 24;
      const net = (damageValue - cost) * chance;
      if (net > best) best = net;
    }
    return Number.isFinite(best) ? best : -1;
  }
  if (card.objectName === 'supply_shortage') {
    // 断粮/兵粮寸断（DL-03）：未知目标也有正收益但谨慎（基础 6，足够覆盖黑闪等低值基本子牌成本），
    // 明确敌方显著更高；明确友方由上面的 harmsTarget 否决。净分 <= 0 时 bestCardAnswer 不出。
    let score = 6;
    for (const target of targets) if (relation(me, target) === 'enemy') score += 6;
    return score;
  }
  if (card.objectName === 'iron_chain') {
    // targets 已由 bestCardAnswer 选成「未横置的非友方」或「已横置的友方」——有正收益目标才用
    let score = 0;
    for (const target of targets) {
      if (target.chained && relation(me, target) === 'ally') score += 3;
      else if (!target.chained && relation(me, target) !== 'ally') score += 4;
    }
    return score > 0 ? score : -1;
  }

  if (isSlashKey(card.objectName)) {
    let score = 4;
    for (const target of targets) {
      // 打敌方（主公）比打一个身份不明的人更值
      if (relation(me, target) === 'enemy') score += 10;
      // 目标越脆越值得打
      score += Math.max(0, 4 - target.hp);
    }
    return score;
  }

  // 装备与其他锦囊：出了比不出强。
  // （不必单独给无懈可击降权——它的 `isAvailable` 恒假，出牌阶段根本不进候选。）
  return 2;
}

/**
 * 主动转化候选的子牌机会成本（V2-2）：scoreCandidate 只按转化后的牌名评分，等于把子牌定价为 0。
 * 这里给每张子牌标价：桃/无懈可击/无中生有/桃园结义为白名单禁烧（Infinity）；闪、装备、其他牌按保留价值。
 * 仅用于**主动**转化候选（出牌阶段与借刀/追刀窗口）；响应时「有真牌先用真牌」的现有取舍不变。
 */
function subcardCost(me: Player, card: Card): number {
  // P4B-01：正收益锦囊与装备、桃一律不烧（与 activeCostValue 共用同一份保护口径）。
  // 能被主动转化当子牌的只有真正低值的牌：基本【杀】、其次【闪】；未知基本牌按低值 1。
  if (card.type === CardType.Equip || card.type === CardType.Trick) return Number.POSITIVE_INFINITY;
  if (PROTECTED_COST_NAMES.has(card.objectName)) return Number.POSITIVE_INFINITY;
  switch (card.objectName) {
    case 'jink':
      return 3;
    case 'slash':
      return 1;
    default:
      return 1;
  }
}

/** 候选的净得分 = 转化后牌名的基础分 − Σ 子牌机会成本；附代价与顺序无关的稳定破平键 */
function evaluateCandidate(me: Player, candidate: CardCandidate): { score: number; cost: number; key: string } {
  const { card } = candidate;
  const base = scoreCandidate(me, candidate);
  if (card.id >= 0) return { score: base, cost: 0, key: String(card.id).padStart(6, '0') };
  const subs = (card.subcards ?? []).map((id) => me.room.getCard(id)).filter((c): c is Card => c !== undefined);
  let cost = 0;
  for (const sub of subs) {
    const each = subcardCost(me, sub);
    if (!Number.isFinite(each)) return { score: Number.NEGATIVE_INFINITY, cost: each, key: '~' };
    cost += each;
  }
  const key = subs.map((c) => c.id).sort((a, b) => a - b).map((id) => String(id).padStart(6, '0')).join(',');
  return { score: base - cost, cost, key };
}

/**
 * 制衡时 AI 愿意弃掉换牌的手牌：**白名单**只列真正低价值的牌（H1-02）。
 * 曾经用 `cardValue(card) <= 4` 当垃圾判据，把无中生有/五谷/桃园/顺手等正收益锦囊与装备牌
 * （默认价值 4）一起当垃圾弃掉；现在除闪电外一律保留，宁可少制衡也不烧强牌。
 */
const ZHIHENG_JUNK = new Set(['lightning']);
function zhihengJunk(me: Player): Card[] {
  return me.hand.filter((card) => ZHIHENG_JUNK.has(card.objectName));
}

/**
 * 共享保护名单（P4B-01）：正收益锦囊与桃是「不可烧」的高价值牌。
 * 同时供 `subcardCost`（主动转化子牌机会成本）与 `activeCostValue`（结姻/青囊等回复技成本）使用，
 * 两处口径必须一致，避免一边视为 Infinity、另一边当成 1 费随手烧掉。
 * 其余锦囊按牌型（`CardType.Trick`）同样保护；装备也不作子牌/成本。
 */
const PROTECTED_COST_NAMES: ReadonlySet<string> = new Set([
  'peach', 'ex_nihilo', 'god_salvation', 'nullification', 'amazing_grace', 'snatch', 'dismantlement',
  'duel', 'savage_assault', 'archery_attack', 'indulgence', 'lightning', 'collateral',
]);
function activeCostValue(card: Card): number {
  if (card.type === CardType.Equip || card.type === CardType.Trick) return Number.POSITIVE_INFINITY;
  if (PROTECTED_COST_NAMES.has(card.objectName)) return Number.POSITIVE_INFINITY;
  switch (card.objectName) {
    case 'peach':
      return 10;
    case 'jink':
      return 6;
    case 'slash':
      return 5;
    default:
      return 4;
  }
}

/** 手牌里最便宜的前 count 张「可弃成本牌」的成本；不足 count 张返回 undefined */
function cheapestActiveCosts(me: Player, count: number): number[] | undefined {
  const costs = me.hand.map((card) => activeCostValue(card)).filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  return costs.length >= count ? costs.slice(0, count) : undefined;
}

/** 结姻每实际回复 1 点体力的估值；青囊单点回复估值 */
const JIEYIN_HEAL_VALUE = 13;
const QINGNANG_HEAL_VALUE = 8.5;

/** 直谏：这张手牌装备能送给哪些「已知友方且对应槽位为空」的角色（scoreActiveSkill 与 askForCards 共用） */
function zhijianAllyTargets(me: Player, card: Card): Player[] {
  if (card.type !== CardType.Equip) return [];
  const entry = equipOf(card.objectName);
  if (!entry) return [];
  return me.room.players.filter(
    (p) => p.alive && p !== me && relation(me, p) === 'ally' && !p.equips.has(entry.slot),
  );
}

/**
 * 主动技能的简单档收益评分（批次 5）。返回正数才会被 AI 选中；与牌的得分直接比较。
 * 原则：只做有正收益的事；对已知友方不伤害、不给敌方回血/送牌/送装备（不资敌）。
 */
function scoreActiveSkill(me: Player, skill: string): number {
  if (!me.alive) return 0;
  const others = me.room.players.filter((p) => p.alive && p !== me);
  switch (skill) {
    case 'zhiheng': {
      if (me.hasUsed('zhiheng')) return 0;
      const junk = zhihengJunk(me);
      return junk.length ? 3 + junk.length * 0.5 : 0;
    }
    case 'kurou': {
      // 血够（>=2）且手牌少时才卖血过牌；残血（hp=1）绝不发动
      if (me.hp < 2) return 0;
      if (me.hand.length === 0) return 2.5;
      if (me.hand.length <= 2) return 1.5;
      return 0;
    }
    case 'fanjian': {
      if (me.hasUsed('fanjian') || me.hand.length === 0) return 0;
      const enemies = others.filter((p) => relation(me, p) === 'enemy');
      if (!enemies.length) return 0;
      // 只有一张手牌时，除非能直接打中残血（<=1）的敌方，否则不出手
      if (me.hand.length === 1 && !enemies.some((e) => e.hp <= 1)) return 0;
      return 3 + (me.hand.length >= 2 ? 1 : 0);
    }
    case 'jieyin': {
      // 结姻净收益（H2-2）：双方各实际回复 1 点（自己满血则只回目标 1 点）的价值 − 两张可弃牌的保留价值
      if (me.hasUsed('jieyin') || me.hand.length < 2) return 0;
      const wounded = others.filter((p) => p.gender === 'male' && p.isWounded() && relation(me, p) !== 'enemy');
      if (!wounded.length) return 0;
      const selfHeal = me.isWounded() ? 1 : 0;
      // 自己满血：只在有明确友方受伤且手牌有余（≥3）时援助（保留旧口径）
      if (!selfHeal && !(wounded.some((p) => relation(me, p) === 'ally') && me.hand.length >= 3)) return 0;
      const pair = cheapestActiveCosts(me, 2);
      if (!pair) return 0; // 没有两张可弃的非保留牌：不烧关键锦囊/装备
      const benefit = JIEYIN_HEAL_VALUE * (selfHeal + 1);
      if (benefit <= pair[0]! + pair[1]!) return 0; // 满血三桃等亏本交换不发动
      return selfHeal ? 4 : 2.5;
    }
    case 'zhijian': {
      // 与 askForCards(zhijian) 共用「已知友方对应槽位为空」判据
      const usable = me.hand.some((card) => zhijianAllyTargets(me, card).length > 0);
      return usable ? 2.5 : 0;
    }
    case 'qingnang': {
      // 青囊净收益（H2-2）：回复目标 1 点的价值 − 一张可弃牌的保留价值
      if (me.hasUsed('qingnang') || me.hand.length === 0) return 0;
      const selfHeal = me.isWounded();
      const allyWounded = others.some((p) => p.isWounded() && relation(me, p) === 'ally');
      if (!selfHeal && !allyWounded) return 0;
      const cheapest = cheapestActiveCosts(me, 1);
      if (!cheapest || QINGNANG_HEAL_VALUE <= cheapest[0]!) return 0;
      return selfHeal ? 5 : 4;
    }
    case 'qiangxi': {
      if (me.hasUsed('qiangxi')) return 0;
      const withWeapon = others.filter((t) => relation(me, t) !== 'ally' && me.distanceTo(t) <= me.attackRange(true));
      const weapon = me.equips.get(EquipSlot.Weapon);
      const withoutWeapon = others.filter((t) => relation(me, t) !== 'ally' && me.distanceTo(t) <= me.attackRange(false));
      const handWeapons = me.hand.filter((card) => card.type === CardType.Equip && equipOf(card.objectName)?.slot === EquipSlot.Weapon);
      const canLoseHp = me.hp >= 2 && withWeapon.length > 0;
      const canDiscardHandWeapon = handWeapons.length > 0 && withWeapon.length > 0;
      const canDiscardEquipWeapon = weapon !== undefined && withoutWeapon.length > 0;
      if (!canLoseHp && !canDiscardHandWeapon && !canDiscardEquipWeapon) return 0;
      const reachable = [
        ...(canLoseHp || canDiscardHandWeapon ? withWeapon : []),
        ...(canDiscardEquipWeapon ? withoutWeapon : []),
      ];
      const killable = reachable.some((t) => t.hp <= 1);
      return 4 + (killable ? 2 : 0);
    }
    case 'rende': {
      // 旧经典阈值 2：简单档只在已受伤、尚未达阈值、手牌够补到 2 张且有非敌方目标时发动
      const given = me.usedTimes('rende');
      if (given >= 2 || !me.isWounded()) return 0;
      const needed = 2 - given;
      if (me.hand.length < needed) return 0;
      return others.some((p) => relation(me, p) !== 'enemy') ? 6 : 0;
    }
    case 'quhu': {
      // 驱虎：要弃一张手牌拼点且可能反被目标打；只有赢后能指定一个非友方（不是自己）受影响才发动
      if (me.hasUsed('quhu') || me.hand.length === 0) return 0;
      const ok = others
        .filter((t) => t.hp > me.hp && t.hand.length > 0 && relation(me, t) !== 'ally')
        .some((t) => quhuWolves(me.room, t).some((w) => w !== me && relation(me, w) !== 'ally'));
      return ok ? 5 : 0;
    }
    case 'tianyi': {
      if (me.hasUsed('tianyi') || me.hand.length === 0) return 0;
      const maxNumber = Math.max(...me.hand.map((card) => card.number));
      if (maxNumber < 10) return 0;
      const hasSlash =
        me.hand.some((card) => isSlashKey(card.objectName)) ||
        me.room.useCandidatesFor(me, 'slash').length > 0;
      if (!hasSlash) return 0;
      return others.some((p) => p.hand.length > 0 && relation(me, p) === 'enemy') ? 6 : 0;
    }
    case 'dimeng': {
      if (me.hasUsed('dimeng')) return 0;
      return bestDimengPair(me) ? 4 : 0;
    }
    case 'lijian': {
      if (me.hasUsed('lijian') || me.hand.length + me.equips.size === 0) return 0;
      const males = others.filter((p) => p.gender === 'male');
      if (males.length < 2) return 0;
      const eligible = males.filter(
        (p) => relation(me, p) !== 'ally' && !(p.hasSkill('kongcheng') && p.hand.length === 0),
      );
      if (!eligible.length) return 0;
      return eligible.some((p) => relation(me, p) === 'enemy') ? 4 : 2.5;
    }
    case 'luanwu': {
      // 限定技：至少两名其他存活角色才考虑；每局由引擎标记只能发动一次
      return others.length >= 2 ? 3.5 : 0;
    }
    case 'huangtian': {
      // 黄天（批次 7 主动行动）：手里有【闪】/【闪电】、张角是存活的同势力主公且不是敌方
      if (me.hasUsed('huangtian')) return 0;
      const candidates = me.matchingCards('jink,lightning', HandlingMethod.Use);
      if (!candidates.length) return 0;
      const lord = me.room.players.find(
        (p) => p.alive && p !== me && p.hasSkill('huangtian') && p.kingdom === me.kingdom,
      );
      if (!lord || relation(me, lord) === 'enemy') return 0;
      const lightning = candidates.some((card) => card.objectName === 'lightning');
      const jinks = candidates.filter((card) => card.objectName === 'jink').length;
      if (lightning) return 3;
      if (relation(me, lord) === 'ally' || jinks >= 2) return 2.5;
      return 0;
    }
    case 'jijiang': {
      // 激将主动使用支：有非友方合法目标，且至少一名同势力队友按 AI 自己的规则真的愿意提供；
      // 本回合已点过且提供者状态未变则不再点（G3-02/G3-03，防重复空点记在 AiAgent 侧）
      const targets = jijiangLegalTargets(me.room, me).filter((t) => relation(me, t) !== 'ally');
      if (!targets.length) return 0;
      if (jijiangAttemptBlocked(me)) return 0;
      const provider = me.room.players.some((p) => willingJijiangProvider(me, p));
      if (!provider) return 0;
      return 5.5;
    }
    default:
      return 0;
  }
}

/**
 * AI 响应式 ViewAs 是否至少有一张「便宜」的源牌（P4A-R1）：与 `subcardCost` 同表，
 * 只有基本【杀】【闪】成本有限；桃、正收益锦囊、装备一律受保护（Infinity）。
 */
function hasAffordableViewAsSource(player: Player, skill: string): boolean {
  let pool: Card[] = [];
  if (skill === 'wusheng') {
    pool = [...player.hand, ...player.equips.values()].filter((card) => player.room.effectiveColor(card, player) === Color.Red);
  } else if (skill === 'qingguo' || skill === 'kanpo') {
    pool = player.hand.filter((card) => player.room.effectiveColor(card, player) === Color.Black);
  } else if (skill === 'longdan') {
    pool = player.hand.filter((card) => isSlashKey(card.objectName) || card.objectName === 'jink');
  }
  return pool.some((card) => Number.isFinite(subcardCost(player, card)));
}

/** 离间/流离的弃牌成本排序：数值越小越先被弃（手牌废牌优先，装备与关键锦囊后置） */
function discardCostRank(card: Card): number {
  const value = activeCostValue(card);
  return Number.isFinite(value) ? value : 50 + cardValue(card);
}

/**
 * 天香 AI 成本排序（B2）：数值越小越先作为红桃手牌弃掉。
 * 低值基本牌（杀 5 / 闪 6 / 其它基本 4）最便宜；正收益锦囊与手牌装备（含红颜视作红桃的黑桃牌）
 * 排在 100+ 档；桃 300（只在濒死危机等已决定发动时才会轮到）。与 `activeCostValue` 的保护口径一致。
 */
function tianxiangCostRank(card: Card): number {
  if (card.objectName === 'peach') return 300;
  if (card.type === CardType.Equip || card.type === CardType.Trick) return 100 + cardValue(card);
  switch (card.objectName) {
    case 'jink':
      return 6;
    case 'slash':
      return 5;
    default:
      return 4;
  }
}

/**
 * 天香的 AI 承受者：敌方优先（血最少者）；没有敌方时仅在自己濒死（hp ≤ 1）才考虑转给非友方。
 * 绝不主动把伤害转给已知友方，也没有合适目标时返回 null（不发动）。
 */
function tianxiangPreferredTarget(me: Player, candidates: Player[], lethal = false): Player | null {
  if (!candidates.length) return null;
  const enemies = candidates.filter((p) => p.alive && relation(me, p) === 'enemy');
  if (enemies.length) return enemies.reduce((best, p) => (p.hp < best.hp ? p : best));
  // F6-01：没有已知敌方时，本次伤害致命（hp − amount <= 0，含 hp2 吃 2 点、闪电 3 点）
  // 或自己已濒死，才转给非友方；仍绝不转给已知友方
  if (lethal || me.hp <= 1) {
    const nonAlly = candidates.filter((p) => p.alive && relation(me, p) !== 'ally');
    if (nonAlly.length) return nonAlly.reduce((best, p) => (p.hp < best.hp ? p : best));
  }
  return null;
}

/**
 * 缔盟的 AI 目标对 [rich, poor]：敌方手多者 ↔ 非敌方手少者，或 非友方手多者 → 友方手少者。
 * 差值为 0 或超出鲁肃可弃牌数（手牌+装备）不成对；无正收益返回 undefined（不发动）。
 */
function bestDimengPair(me: Player): [Player, Player] | undefined {
  const others = me.room.players.filter((p) => p.alive && p !== me);
  // 预算只算愿意付的低值基本牌（activeCostValue 有限）；桃/锦囊/装备受保护，不为其烧牌（B3）
  const budget = dimengAffordableCards(me).length;
  let best: { pair: [Player, Player]; value: number; diff: number } | undefined;
  for (const rich of others) {
    for (const poor of others) {
      if (rich === poor) continue;
      const diff = rich.hand.length - poor.hand.length;
      if (diff <= 0 || diff > budget) continue;
      let value = 0;
      if (relation(me, rich) === 'enemy' && relation(me, poor) !== 'enemy') value += diff * 2;
      if (relation(me, poor) === 'ally' && relation(me, rich) !== 'ally') value += diff * 2;
      if (value <= 0) continue;
      if (!best || value > best.value || (value === best.value && diff < best.diff)) {
        best = { pair: [rich, poor], value, diff };
      }
    }
  }
  return best?.pair;
}

/**
 * 响应式 ViewAs / 丈八蛇矛的源牌名次（P4A-R1）：数值越小越先被交出去。
 * 低值基本牌（杀 1、闪 3）在前；受保护牌（桃、正收益锦囊、装备）与非基本牌统一排后面，
 * 其中已装备的牌再加 100（尽量不拆已装好的装备，如红色坐骑/连弩）。
 */
function viewAsSourceRank(me: Player, card: Card): number {
  const cost = subcardCost(me, card);
  if (Number.isFinite(cost)) return cost;
  const equipped = me.room.getCardPlace(card.id) === 'equip' ? 100 : 0;
  return 1000 + cardValue(card) + equipped;
}

/**
 * 铁索连环（批次 8）AI 选目标：未横置的非友方（横置他们，日后属性伤害可传导）优先，至多两名；
 * 没有这样的目标时改为重置已横置的友方（解开连环，免受传导）；绝不横置友方或替敌方解链。
 */
function chooseIronChainTargets(me: Player, card: Card): Player[] {
  // 禁止判据（如贾诩【帷幕】对黑色锦囊）同样过滤：虚拟铁索连环是梅花子牌聚合出的黑色锦囊
  const others = me.room.players.filter((p) => p.alive && p !== me && !me.room.isProhibited(me, p, card));
  const chainEnemies = others.filter((p) => !p.chained && relation(me, p) !== 'ally');
  if (chainEnemies.length) return chainEnemies.slice(0, 2);
  const freeAllies = others.filter((p) => p.chained && relation(me, p) === 'ally');
  return freeAllies.slice(0, 2);
}

/** 观星 AI：牌对诸葛亮本人的留用价值（越高越该置顶给自己摸） */
function guanxingCardValue(card: Card): number {
  switch (card.objectName) {
    case 'peach':
      return 10;
    case 'nullification':
      return 9;
    case 'ex_nihilo':
    case 'snatch':
    case 'dismantlement':
      return 8;
    case 'jink':
      return 7;
    case 'slash':
      return 6;
    case 'lightning':
      return 0;
    default:
      return card.type === 'equip' ? 5 : 4;
  }
}

/** 这张牌若成为 `who` 的判定牌，是否对其不利（用于干扰下家判定） */
function adverseJudgeCard(room: Player['room'], who: Player, card: Card): boolean {
  const suit = room.effectiveSuit(card, who);
  for (const trick of who.judgeZone) {
    if (trick.objectName === 'indulgence' && suit !== 'heart') return true;
    if (trick.objectName === 'lightning' && suit === 'spade' && card.number >= 2 && card.number <= 9) return true;
    if (trick.objectName === 'supply_shortage' && suit !== 'club') return true;
  }
  return false;
}

// ── phase34 复验修复：AI 决策辅助 ─────────────────────────────────────────────

/** 巧变一次发动的完整计划：发动的阶段 + 选牌/选人共用的性质判断（G1-01/G1-02） */
type QiaobianPhase = 'judge' | 'draw' | 'play' | 'discard';
interface QiaobianPlan {
  kind: QiaobianPhase;
  targets?: Player[];
  from?: Player;
  movedCard?: Card;
  to?: Player;
}

/** 巧变/悲歌成本只接受低值基本（其它基本 4 / 杀 5 / 闪 6）；桃、正收益锦囊、装备不烧 */
const QIAOBIAN_COST_LIMIT = 6;
const BEIGE_CHEAP_LIMIT = 6;
/** 判定区里值得付牌规避的延时锦囊 */
const QIAOBIAN_AVOID_TRICKS: ReadonlySet<string> = new Set(['indulgence', 'supply_shortage', 'lightning']);

/** 手牌里最便宜一张的 discardCostRank；空手返回 undefined */
function qiaobianCheapestCost(player: Player): number | undefined {
  let min = Number.POSITIVE_INFINITY;
  for (const card of player.hand) {
    const rank = discardCostRank(card);
    if (rank < min) min = rank;
  }
  return Number.isFinite(min) ? min : undefined;
}

/** 巧变跳摸牌可抽的非友方目标（有手牌）：敌方优先，其次未知；友方永不纳入收益 */
function qiaobianDrawTargets(me: Player): Player[] {
  const eligible = me.room.players.filter(
    (p) => p !== me && p.alive && p.hand.length > 0 && relation(me, p) !== 'ally',
  );
  const byHand = (a: Player, b: Player) => b.hand.length - a.hand.length || a.seat - b.seat;
  return [
    ...eligible.filter((p) => relation(me, p) === 'enemy').sort(byHand),
    ...eligible.filter((p) => relation(me, p) === 'unknown').sort(byHand),
  ];
}

/**
 * 巧变 · 跳出牌的事前净收益计划（G1-02）：按「移走这张牌对谁有利」而非来源敌我判断——
 * - 敌方装备 → 自己（优先）或友方的空槽：敌方失装备、我方得装备；
 * - 自己/友方判定区的延时锦囊 → 判定区空位且未被禁止的敌方：解己方围、困敌方；
 * - 敌方判定区的延时锦囊永远不是收益目标（不能搬给自己/友方）；未知/友方的装备也不拿。
 */
function qiaobianPlayPlan(me: Player): QiaobianPlan | undefined {
  const room = me.room;
  const alive = room.players.filter((p) => p.alive);
  let best: { plan: QiaobianPlan; score: number } | undefined;
  const consider = (plan: QiaobianPlan, score: number) => {
    if (!best || score > best.score) best = { plan, score };
  };
  const receivers = [me, ...alive.filter((p) => p !== me && relation(me, p) === 'ally')];
  for (const from of alive) {
    if (relation(me, from) !== 'enemy') continue;
    for (const card of from.equips.values()) {
      const slot = equipOf(card.objectName)?.slot;
      if (!slot) continue;
      const dest = receivers.find((d) => d.alive && !d.equips.has(slot));
      if (!dest) continue;
      consider({ kind: 'play', from, movedCard: card, to: dest }, 10 + (dest === me ? 2 : 0));
    }
  }
  const enemies = alive.filter((p) => relation(me, p) === 'enemy');
  for (const from of alive) {
    const isSelf = from === me;
    if (!isSelf && relation(me, from) !== 'ally') continue;
    for (const card of from.judgeZone) {
      const dest = enemies.find(
        (d) => d !== from && !d.containsTrick(card.objectName) && !room.isProhibited(me, d, card),
      );
      if (!dest) continue;
      consider({ kind: 'play', from, movedCard: card, to: dest }, isSelf ? 16 : 12);
    }
  }
  return best?.plan;
}

/**
 * 悲歌相关牌的弃置/成本名次（数值越小越先弃，G4-03）：低值基本最先；然后低值锦囊、装备；
 * 桃、无中生有、无懈可击、桃园结义、五谷丰登等高价值牌最后保护。
 */
function beigeDiscardRank(card: Card): number {
  switch (card.objectName) {
    case 'peach':
      return 400;
    case 'nullification':
      return 350;
    case 'ex_nihilo':
      return 300;
    case 'god_salvation':
    case 'amazing_grace':
      return 250;
    case 'jink':
      return 6;
    case 'slash':
      return 5;
    default:
      break;
  }
  if (card.type === CardType.Basic) return 4;
  if (card.type === CardType.Equip) return 150 + cardValue(card);
  return 100 + cardValue(card);
}

/** 蔡文姬手牌+装备里最便宜的悲歌成本名次；没有可弃牌返回 undefined */
function cheapestBeigeCostRank(me: Player): number | undefined {
  let min = Number.POSITIVE_INFINITY;
  for (const card of [...me.hand, ...me.equips.values()]) {
    const rank = beigeDiscardRank(card);
    if (rank < min) min = rank;
  }
  return Number.isFinite(min) ? min : undefined;
}

/** 缔盟愿意付的成本牌：activeCostValue 有限的基本牌（桃/锦囊/装备受保护为 Infinity） */
function dimengAffordableCards(me: Player): Card[] {
  return [...me.hand, ...me.equips.values()].filter((card) => Number.isFinite(activeCostValue(card)));
}

/** 固政的返还价值表（B3）：桃/无中/无懈/装备显著高于杀；友方还最高，敌方只还最低 */
function guzhengCardValue(card: Card): number {
  switch (card.objectName) {
    case 'peach':
      return 10;
    case 'nullification':
    case 'ex_nihilo':
      return 9;
    case 'snatch':
      return 7;
    case 'jink':
    case 'dismantlement':
      return 6;
    case 'slash':
      return 5;
    default:
      break;
  }
  if (card.type === CardType.Equip) return 8;
  if (card.type === CardType.Trick) return 6;
  return 4;
}

/**
 * 某同势力队友按 AiAgent 自己的出牌规则是否**真的愿意**为 `owner` 提供【杀】（G3-03）：
 * 与 askForCard / askForSkillInvoke(wusheng|longdan|Spear) 的口径一致——
 * - 明确敌方（relation(provider, owner)==='enemy'）不提供；
 * - 真实【杀】>0 → 提供；
 * - 武圣：有一张廉价红牌（hasAffordableViewAsSource；桃/正收益锦囊/装备不算）才提供；
 * - 龙胆：有廉价【杀】/【闪】才提供；
 * - 丈八蛇矛：AI 对 Spear 恒拒绝，不计入可提供。
 */
function willingJijiangProvider(owner: Player, provider: Player): boolean {
  if (provider === owner || !provider.alive || !owner.alive) return false;
  if (owner.kingdom === undefined || provider.kingdom !== owner.kingdom) return false;
  if (relation(provider, owner) === 'enemy') return false;
  if (provider.matchingCards('slash', HandlingMethod.Response).length > 0) return true;
  if (provider.hasSkill('wusheng') && hasAffordableViewAsSource(provider, 'wusheng')) return true;
  if (provider.hasSkill('longdan') && hasAffordableViewAsSource(provider, 'longdan')) return true;
  return false;
}

/** 同势力其他存活队友的可提供状态签名：手牌 id + 技能名（装备不改变本题意愿，丈八恒拒） */
function jijiangProviderSignature(me: Player): string {
  return me.room.players
    .filter((p) => p !== me && p.alive && me.kingdom !== undefined && p.kingdom === me.kingdom)
    .sort((a, b) => a.seat - b.seat)
    .map((p) => `${p.seat}:${p.hand.map((c) => c.id).sort((a, b) => a - b).join(',')}:${p.skills.map((sk) => sk.name).sort().join(',')}`)
    .join(';');
}

/** AiAgent 自身记忆的激将主动空点：同一回合且提供者状态签名未变 → 不再选（G3-02） */
const jijiangActiveAttempt = new WeakMap<Player, { turn: number; signature: string }>();
function jijiangAttemptBlocked(me: Player): boolean {
  const mem = jijiangActiveAttempt.get(me);
  if (!mem) return false;
  return mem.turn === me.room.turnCount && mem.signature === jijiangProviderSignature(me);
}

/** 需要 AI 自行枚举全部合法目标的单目标有害锦囊（HJ-AI1 / DL-03） */
// 只展开火攻与断粮（兵粮寸断）：其它牌沿用既有候选与旧测试锁定的行为
const SINGLE_TARGET_EXPAND: ReadonlySet<string> = new Set(['fire_attack', 'supply_shortage']);

/** 按牌型自己的 targetFilter 逐一枚举合法目标；每个目标构造一份单目标候选交给评分（含友方否决） */
function expandSingleTargetCandidates(me: Player, candidate: CardCandidate): CardCandidate[] {
  const card = candidate.card;
  return me.room.players
    .filter((p) => p.alive && canSelectTarget(me.room, me, card, [], p))
    .map((target) => ({ ...candidate, targets: [target] }));
}

/** 火技同花色成本价值（HJ-AI2）：只认低值基本（activeCostValue 有限）；桃仅在目标残血可击杀收尾时例外 */
function huojiCostValue(card: Card, target: Player): number {
  const base = activeCostValue(card);
  if (Number.isFinite(base)) return base;
  if (card.objectName === 'peach' && target.hp <= 1) return 10;
  return Number.POSITIVE_INFINITY;
}

/** 观星自摸留牌门槛：低于此值的牌（如闪电 0、普通低值锦囊 4）宁可置底换未知牌（GX-02） */
const GUANXING_DRAW_KEEP_MIN = 5;

/** 观星时某张牌作为自己延时锦囊判定牌的安全性与成本评估（GX-01） */
function guanxingJudgeChoice(room: Player['room'], me: Player, trickName: string, card: Card): { safe: boolean; value: number } {
  const suit = room.effectiveSuit(card, me); // 判定按有效花色（红颜等）
  let safe = true;
  if (trickName === 'lightning') safe = !(suit === Suit.Spade && card.number >= 2 && card.number <= 9);
  else if (trickName === 'indulgence') safe = suit === Suit.Heart;
  else if (trickName === 'supply_shortage') safe = suit === Suit.Club;
  return { safe, value: guanxingCardValue(card) };
}

/**
 * 观星排序策略（纯函数，确定性）。观星后牌堆顶的实际消耗顺序是：
 *   自己的判定区（后进先出，m 张）→ 自己的摸牌阶段（正常最多 2 张）→ 后续角色。
 * GX-01：先按这个顺序为自己判定区的每张延时锦囊挑一张「结果有利且代价低」的牌放顶；
 * GX-02：剩余牌只把价值达到门槛的至多 2 张（摸牌预期）放在判定牌之后，废牌置底换未知牌；
 * 下家干扰放在 m + 自己实际置顶的摸牌张数之后，条件不满足则不硬塞（否则会塞给自己摸到）。
 */
function arrangeGuanxing(me: Player, cards: readonly Card[]): GuanxingAnswer {
  const room = me.room;
  const available = [...cards];
  const top: Card[] = [];
  // 1) 自己判定区的延时锦囊（结算顺序：后进先出）
  const ownTricks = [...me.judgeZone].reverse();
  let supplyFailed = false;
  // GX-R1-01：先对自己的延时锦囊 × 观看牌求全局最优一一分配，再按结算顺序输出；
  // 逐张贪心会让先结算的乐/兵粮抢走与闪电共用的唯一安全牌（或两全的安全牌），把危险牌留给闪电。
  // 牌不足 m 时只有结算序前 k 张会被顶牌命中，故只对 ownTricks 前 k 个做分配（降级语义与旧版一致）。
  const judgeCount = Math.min(ownTricks.length, available.length);
  // 小规模精确匹配（观星最多看 5 张、自己有至多 3 种延时）：逐锦囊的位掩码 DP，状态为已用牌集合。
  // shortcut: 位掩码 O(m·n·2^n)，依赖牌数很小；若观看张数上限大幅上调，改用指派算法。
  const judgeScores = ownTricks.slice(0, judgeCount).map((trick) =>
    available.map((card) => {
      const { safe, value } = guanxingJudgeChoice(room, me, trick.objectName, card);
      // 有利结果权重 vs 牌面留牌价值：闪电避开命中以免 3 点雷伤权重最高；乐/兵粮优先低代价的有利花色
      const weight = trick.objectName === 'lightning' ? 30 : trick.objectName === 'supply_shortage' ? 6 : trick.objectName === 'indulgence' ? 6 : 0;
      return (safe ? weight : 0) - value;
    }),
  );
  let states = new Map<number, { score: number; picks: number[] }>([[0, { score: 0, picks: [] }]]);
  for (let t = 0; t < judgeCount; t += 1) {
    const nextStates = new Map<number, { score: number; picks: number[] }>();
    for (const [mask, state] of states) {
      for (let i = 0; i < available.length; i += 1) {
        if (mask & (1 << i)) continue; // 同一张牌（按位置计，含同 id 重复传入）只能分配一次
        const nextMask = mask | (1 << i);
        const score = state.score + judgeScores[t]![i]!;
        const prev = nextStates.get(nextMask);
        if (!prev || score > prev.score) nextStates.set(nextMask, { score, picks: [...state.picks, i] });
      }
    }
    states = nextStates;
  }
  let bestPicks: number[] = [];
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const state of states.values()) {
    // 同分保留先出现的分配：与旧版「严格大于才替换」的先后次序一致
    if (state.score > bestScore) {
      bestScore = state.score;
      bestPicks = state.picks;
    }
  }
  for (let t = 0; t < bestPicks.length; t += 1) {
    const chosen = available[bestPicks[t]!]!;
    top.push(chosen);
    if (ownTricks[t]!.objectName === 'supply_shortage' && room.effectiveSuit(chosen, me) !== Suit.Club) supplyFailed = true;
  }
  for (const idx of [...bestPicks].sort((a, b) => b - a)) available.splice(idx, 1);
  // 2) 自己摸牌预期：兵粮失败则跳过摸牌，不占顶牌位置
  const desiredDraws = supplyFailed ? 0 : Math.min(2, available.length);
  for (let k = 0; k < desiredDraws; k += 1) {
    let bestIdx = -1;
    let bestVal = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < available.length; i += 1) {
      const v = guanxingCardValue(available[i]!);
      if (v > bestVal) {
        bestVal = v;
        bestIdx = i;
      }
    }
    if (bestIdx < 0 || bestVal < GUANXING_DRAW_KEEP_MIN) break; // 废牌置底换未知牌
    top.push(available.splice(bestIdx, 1)[0]!);
  }
  // 3) 下家判定干扰：只有自己的判定牌与预期摸牌都已占满顶牌位才追加，避免把干扰牌留给自己摸
  const allJudgmentsPlaced = ownTricks.length <= top.length; // 牌数不足时不可靠，不干扰
  const ownDrawsPlaced = desiredDraws === 0 || top.length - Math.min(ownTricks.length, top.length) === desiredDraws;
  const order = room.players.filter((p) => p.alive).sort((a, b) => a.seat - b.seat);
  const at = order.findIndex((p) => p === me);
  const next = order.length > 1 && at >= 0 ? order[(at + 1) % order.length] : undefined;
  if (allJudgmentsPlaced && ownDrawsPlaced && next && next !== me && relation(me, next) !== 'ally' && next.judgeZone.length > 0) {
    const badIdx = available.findIndex((card) => adverseJudgeCard(room, next, card));
    if (badIdx >= 0) top.push(available.splice(badIdx, 1)[0]!);
  }
  return { top, bottom: available };
}

/** LH-F3：AI 本回合已重铸过的实体子牌 id（room.turnCount 变化即自动清空，等价 TurnStart/TurnEnd 清理） */
const recastMemory = new WeakMap<Player, { turn: number; ids: Set<number> }>();
function recastUsedIds(player: Player): Set<number> {
  const current = recastMemory.get(player);
  if (current && current.turn === player.room.turnCount) return current.ids;
  const ids = new Set<number>();
  recastMemory.set(player, { turn: player.room.turnCount, ids });
  return ids;
}

/** 留牌价值：数字越小越先被弃。M1 只有 32 个牌型，按档给分就够。 */
function cardValue(card: Card): number {
  switch (card.objectName) {
    case 'peach':
      return 10;
    case 'nullification':
      return 8;
    case 'jink':
      return 6;
    case 'slash':
      return 5;
    default:
      return 4;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
