import type {
  CardView,
  PlayPrompt,
  UseCardPrompt,
  PromptBody,
  PromptChoiceLabel,
  PromptHint,
  PromptView,
} from '../../protocol';
import { cardLabel, choiceLabel, generalName, patternLabel, phaseLabel, skillLabel, suitName } from '../../shared/names';

/**
 * 服务端提示展示（phase46 v2 `presentation/prompt-view.ts`）：把**已投影**的 prompt/hints 与
 * 公开玩家名/静态目录翻成客户端可直接显示的 `PromptView`。只输出字符串与有限枚举，
 * 不读 raw data / 隐藏手牌 / 牌堆 / AI 内部对象；旧 `src/web/request.ts askText` 的 mine=true
 * 人类文案逐条迁到这里（AI 等待 tone:'wait' 句不下发，已退役）。
 */

export interface PromptViewPlayer {
  readonly seat: number;
  readonly name: string;
  readonly hp: number;
  readonly generalId: string | null;
}

/** 去掉 view 的 prompt 核心形状（Remote 组装投影字段后交给 buildPromptView）。 */
export type WithoutView<T> = T extends { readonly view: PromptView } ? Omit<T, 'view'> : never;
export type PromptCore = WithoutView<PromptBody>;
export type WithPromptView<T> = T & { readonly view: PromptView };

/** play.activeSkills 的目录中文名；查不到回退 key（与旧 UI skillLabel 同一目录）。 */
export function activeSkillLabel(skill: string): string {
  return skillLabel(skill);
}

function hintSeat(hint: PromptHint | undefined, key: string): number | undefined {
  const value = hint?.[key];
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const tag = value as { readonly kind?: unknown; readonly seat?: unknown };
  if (tag.kind !== 'seat') return undefined;
  return typeof tag.seat === 'number' && Number.isInteger(tag.seat) ? tag.seat : undefined;
}

function hintCard(hint: PromptHint | undefined, key: string): CardView | undefined {
  const value = hint?.[key];
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const tag = value as { readonly kind?: unknown; readonly card?: unknown };
  if (tag.kind !== 'card') return undefined;
  const card = tag.card;
  if (typeof card !== 'object' || card === null) return undefined;
  const each = card as Partial<CardView>;
  if (typeof each.id !== 'number' || typeof each.objectName !== 'string') return undefined;
  if (typeof each.suit !== 'string' || typeof each.number !== 'number' || typeof each.type !== 'string') return undefined;
  return each as CardView;
}

function hintNumber(hint: PromptHint | undefined, key: string): number | undefined {
  const value = hint?.[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function hintString(hint: PromptHint | undefined, key: string): string | undefined {
  const value = hint?.[key];
  return typeof value === 'string' ? value : undefined;
}

function playerAt(players: readonly PromptViewPlayer[], seat: number | undefined): PromptViewPlayer | undefined {
  if (seat === undefined) return undefined;
  return players.find((player) => player.seat === seat);
}

function nameAt(players: readonly PromptViewPlayer[], seat: number | undefined): string | undefined {
  return playerAt(players, seat)?.name;
}

function seatNameOr(players: readonly PromptViewPlayer[], hint: PromptHint | undefined, key: string, fallback: string): string {
  return nameAt(players, hintSeat(hint, key)) ?? fallback;
}

const CHOOSE_PLAYER_TEXT: Readonly<Record<string, string>> = {
  yiji: '请选择【遗计】要交给谁',
  jieming: '请选择【节命】的目标',
  leiji: '请选择【雷击】的目标',
  shensu: '请选择【神速】的目标',
  yinghun: '请选择【英魂】的目标',
  fanjian: '请选择【反间】的目标（一名其他角色）',
  jieyin: '请选择【结姻】的目标（一名已受伤的其他男性角色）',
  zhijian: '请选择【直谏】的目标（该装备槽位为空的角色）',
  qingnang: '请选择【青囊】要令其回复体力的角色',
  qiangxi: '请选择【强袭】的目标（你攻击范围内的其他角色）',
  rende: '请选择【仁德】要交给牌的角色',
  quhu: '【驱虎】：请选择拼点目标（体力值大于你且有手牌的其他角色）',
  'quhu-wolf': '【驱虎】：请指定目标攻击范围内承受伤害的角色（可为荀彧自己）',
  tianyi: '【天义】：请选择拼点对象（一名有手牌的其他角色）',
  liuli: '【流离】：请选择【杀】的转移目标（你攻击范围内、不是使用者与大乔自己；取消则不发动）',
  tianxiang: '【天香】：请选择承受此伤害的其他存活角色',
  haoshi: '【好施】：手牌最少者并列，请选择要将一半手牌交给哪一名角色',
  dimeng: '【缔盟】：请选择一名其他角色（第一名；随后在可承担差值的角色中选第二名）',
  'lijian-target': '【离间】：请选择视为被【决斗】的男性角色（空手【空城】者不可选）',
  'lijian-user': '【离间】：请选择视为使用【决斗】的男性角色（不能是被决斗者本人）',
  luanwu: '【乱武】：请选择距离最近的目标',
  jijiang: '【激将】：请选择【杀】的目标（其他蜀势力角色将依次选择是否为你提供【杀】）',
  fangzhu: '【放逐】：请选择一名其他角色（其摸 X 张牌后将武将牌翻面）',
  fangquan: '【放权】：请选择获得一个额外回合的其他角色',
  'qiaobian-source': '【巧变】：请选择要移动其场上牌（装备区或判定区）的角色',
  'qiaobian-target': '【巧变】：请选择牌要移入的角色（须为合法位置）',
};

const SPECIAL_CHOICE_LABEL_SKILLS: ReadonlySet<string> = new Set([
  'DoubleSword', 'KylinBow', 'ganglie', 'xiangle', 'yinghun',
]);

function playOrUseBanner(
  prompt: Omit<PlayPrompt, 'view'> | Omit<UseCardPrompt, 'view'>,
  players: readonly PromptViewPlayer[],
): string {
  if (prompt.purpose === 'collateral') {
    const victim = nameAt(players, prompt.subjectSeat) ?? '目标';
    return `借刀杀人：请对 ${victim} 使用【杀】，或点取消（交出武器）`;
  }
  if (prompt.purpose === 'blade') {
    const target = nameAt(players, prompt.subjectSeat) ?? '目标';
    return `青龙偃月刀：是否对 ${target} 再使用一张【杀】？`;
  }
  if (prompt.purpose === 'luanwu') {
    const names = (prompt.allowedTargetSeats ?? []).map((seat) => nameAt(players, seat) ?? '').join('、');
    return `乱武：请对距离你最近的角色（${names || '无'}）使用一张【杀】，或点取消（放弃则失去 1 点体力）`;
  }
  if (prompt.kind === 'play' && prompt.activeSkills.length > 0) {
    return '轮到你出牌：选一张牌与目标，或点技能按钮发动技能';
  }
  return '轮到你出牌：选一张牌，再点目标';
}

/** 人类可见的提示视图；`players` 只含公开座位信息（seat/name/hp/generalId）。 */
export function buildPromptView(prompt: PromptCore, players: readonly PromptViewPlayer[]): PromptView {
  switch (prompt.kind) {
    case 'play':
    case 'use-card': {
      return {
        banner: { text: playOrUseBanner(prompt, players), tone: 'act' },
        cancelAllowed: true,
        singleClick: false,
      };
    }
    case 'respond-card': {
      const label = patternLabel(prompt.pattern);
      const ctx = prompt.context;
      const from = playerAt(players, prompt.fromSeat);
      if (ctx?.kind === 'retrial') {
        const skill = skillLabel(ctx.skill ?? 'guicai');
        const who = nameAt(players, ctx.targetSeat) ?? '角色';
        return {
          banner: {
            text: `【${skill}】：请选择一张${ctx.skill === 'guidao' ? '黑色手牌或装备牌' : '手牌'}替换 ${who} 的判定牌（确定打出 / 取消不发动）`,
            tone: 'act',
          },
          cancelAllowed: true,
          singleClick: false,
        };
      }
      if (ctx?.kind === 'rescue') {
        const victim = nameAt(players, ctx.targetSeat) ?? '濒死角色';
        const self = ctx.targetSeat !== undefined && ctx.targetSeat === prompt.seat;
        return {
          banner: {
            text: self ? `你 濒死求桃：请对自己使用${label}` : `${victim} 濒死求桃：请对其使用${label}`,
            tone: 'danger',
          },
          cancelAllowed: true,
          singleClick: false,
        };
      }
      if (ctx?.kind === 'liege') {
        const lord = nameAt(players, ctx.targetSeat) ?? '主公';
        const skill = skillLabel(ctx.skill ?? '');
        return {
          banner: { text: `${lord}（主公）发动【${skill}】，请你打出${label}（视为 ${lord} 打出）`, tone: 'act' },
          cancelAllowed: true,
          singleClick: false,
        };
      }
      if (ctx?.kind === 'tribute') {
        const beneficiary = playerAt(players, ctx.targetSeat);
        const lord = beneficiary
          ? beneficiary.generalId
            ? `${beneficiary.name}（${generalName(beneficiary.generalId)}）`
            : beneficiary.name
          : '张角';
        const to = beneficiary?.name ?? '张角';
        const skill = skillLabel(ctx.skill ?? 'huangtian');
        const give = label.startsWith('【') ? `一张${label}` : label;
        const asking = prompt.promptKey === 'huangtian-give';
        return {
          banner: {
            text: asking
              ? `请选择要交给${to}的${label}（确定交出 / 取消拒绝）`
              : `${lord}的【${skill}】：是否由你发动，将${give}交给${to}？（确定交出 / 取消拒绝）`,
            tone: 'act',
          },
          cancelAllowed: true,
          singleClick: false,
        };
      }
      if (ctx?.kind === 'nullify' && ctx.card) {
        const againstCard = ctx.card;
        const againstFrom = playerAt(players, ctx.fromSeat);
        const againstTo = playerAt(players, ctx.targetSeat);
        let subject: string;
        if (againstFrom && againstTo) {
          const same = againstFrom.seat === againstTo.seat;
          const targetName = againstTo.seat === prompt.seat ? '你' : againstTo.name;
          subject = same
            ? `${againstFrom.name} 使用了${cardLabel(againstCard)}`
            : `${againstFrom.name} 对 ${targetName} 使用了${cardLabel(againstCard)}`;
        } else if (againstFrom) {
          subject = `${againstFrom.name} 使用了${cardLabel(againstCard)}`;
        } else {
          subject = `有人使用了${cardLabel(againstCard)}`;
        }
        return {
          banner: { text: `${subject}：是否使用${label}？`, tone: 'act' },
          cancelAllowed: true,
          singleClick: false,
        };
      }
      return {
        banner: { text: `${from ? `${from.name} 要你` : '请'}打出${label}`, tone: 'act' },
        cancelAllowed: true,
        singleClick: false,
      };
    }
    case 'discard': {
      if (prompt.purpose === 'viewAs') {
        const as = prompt.asCard ? patternLabel(prompt.asCard) : '牌';
        const label = prompt.reason ? `【${skillLabel(prompt.reason)}】` : '';
        const text =
          prompt.count === 1
            ? `${label}请从原位高亮的手牌/装备中选择 1 张牌当作${as}使用/打出（点击一张合法牌即提交，无需再点确定；点取消则放弃发动，不扣牌）`
            : `${label}请选择 ${prompt.count} 张牌当作${as}使用/打出（已选张数见手牌区，选满后点确定；点取消则放弃发动）`;
        return {
          banner: { text, tone: 'act' },
          cancelAllowed: true,
          singleClick: prompt.count === 1,
        };
      }
      const suffix = prompt.reason ? `（${skillLabel(prompt.reason)}）` : '';
      return {
        banner: { text: `请弃置 ${prompt.count} 张牌${suffix}`, tone: 'act' },
        cancelAllowed: true,
        singleClick: false,
      };
    }
    case 'guanxing': {
      return {
        banner: {
          text: `【观星】：请安排观看的 ${prompt.cards.length} 张牌——逐张选择置于牌堆顶或牌堆底并调整顺序（顶部第一张最先摸到），点确定提交；点取消则保持原顺序全部置顶`,
          tone: 'act',
        },
        cancelAllowed: true,
        singleClick: false,
      };
    }
    case 'select-cards': {
      const { reason, min, max, purpose, hint } = prompt;
      if (reason === 'huoji-reveal') {
        const from = seatNameOr(players, hint, 'from', '对方');
        return {
          banner: { text: `【火攻】：${from} 对你使用了【火攻】——请选择一张手牌展示（确定展示）`, tone: 'act' },
          cancelAllowed: !prompt.forced,
          singleClick: false,
        };
      }
      if (reason === 'huoji') {
        const target = seatNameOr(players, hint, 'target', '目标');
        const revealed = hintCard(hint, 'revealed');
        const shown = revealed ? cardLabel(revealed) : '一张手牌';
        return {
          banner: {
            text: `【火攻】：${target} 展示了${shown}，是否弃置一张与之同花色的手牌？（点击一张同花色的合法手牌即弃置并对其造成 1 点火焰伤害，无需再点确定；取消则放弃，不弃牌）`,
            tone: 'act',
          },
          cancelAllowed: !prompt.forced,
          // 火攻展示后弃同花色合法手牌与普通单牌成本一致：min=max=1 即点即交（排除项只有拼点与火攻展示 huoji-reveal）
          singleClick: min === 1 && max === 1,
        };
      }
      // 拼点是共享交互模板（不是技能 key，不在 skills.json）：横幅固定写「拼点」
      const label = reason === 'pindian' ? '拼点' : skillLabel(reason);
      let what = `请选择 ${min}–${max} 张牌`;
      if (min === max) what = `请选择 ${min} 张牌`;
      if (reason === 'zhiheng') what = max > min ? '请选择要弃置的牌（至少 1 张，可选任意张，含装备区牌）' : '请选择要弃置的 1 张牌';
      else if (reason === 'rende') what = '请选择要交出的手牌（至少 1 张，可选任意张）';
      else if (reason === 'jieyin') what = '请选择 2 张手牌弃置';
      else if (reason === 'zhijian') what = '请选择一张手牌中的装备牌';
      else if (reason === 'qingnang') what = purpose === 'cost' ? '请选择 1 张手牌弃置' : '请选择 1 张手牌';
      else if (reason === 'qiangxi') what = '请选择要弃置的一张武器牌（手牌或装备区）';
      else if (reason === 'pindian') {
        what = prompt.forced ? '请选择一张手牌亮出拼点（必须亮出一张）' : '请选择一张手牌亮出拼点（取消则放弃发动本次技能）';
      } else if (reason === 'liuli') what = '请选择要弃置的一张牌（手牌或装备区），将此【杀】转移给已选目标';
      else if (reason === 'tianxiang') what = '请选择一张红桃手牌弃置，将伤害转移给已选目标';
      else if (reason === 'haoshi') what = `手牌超过 5 张，必须将一半（${min} 张）手牌交给手牌最少的角色（强制，不能取消）`;
      else if (reason === 'lijian') what = '请选择要弃置的一张牌（手牌或装备区）';
      else if (reason === 'beige') what = '请选择一张牌弃置（手牌或装备区），令受伤角色进行判定';
      else if (reason === 'fangquan') what = '请选择一张手牌弃置，令一名其他角色获得额外回合（取消则不放权）';
      else if (reason === 'qiaobian') {
        const phase = hintString(hint, 'phase');
        what = `请选择一张手牌弃置，跳过${phase ? phaseLabel(phase) : '当前'}阶段`;
      } else if (reason === 'huangtian') {
        const beneficiary = seatNameOr(players, hint, 'beneficiary', '张角');
        what = `请选择要交给 ${beneficiary} 的一张手牌【闪】或【闪电】`;
      }
      // phase43 单牌即选：主动成本/选牌 min=max=1（拼点、火攻展示手牌 huoji-reveal 除外；火攻弃同花色手牌 huoji 仍即交）点一张合法原位牌即提交；
      // 多牌（结姻 2、好施 n、缔盟 x…）与拼点/展示仍 toggle + 确定。forced/超时托管/取消规则不变。
      const singleClick = min === 1 && max === 1 && reason !== 'pindian' && reason !== 'huoji-reveal';
      return {
        banner: {
          text: singleClick
            ? `【${label}】：${what}（点击一张合法的原位牌即提交，无需再点确定；取消则不发动且不扣成本）`
            : `【${label}】：${what}（选好后点确定${prompt.forced ? '；不可取消，超时将由系统按最优顺序自动选择' : '，取消则不发动且不扣成本'}）`,
          tone: 'act',
        },
        cancelAllowed: !prompt.forced,
        singleClick,
      };
    }
    case 'choice': {
      const { skill, choices, hint } = prompt;
      const x = hintNumber(hint, 'x');
      let text: string;
      let tone: 'act' | 'danger' = 'act';
      if (skill === 'fanjian') {
        const who = seatNameOr(players, hint, 'from', '周瑜');
        text = `【反间】${who} 指定了你：请选择一种花色（${choices.map((choice) => suitName(choice)).join('、')}）`;
      } else if (skill === 'buqu') {
        const hp = hintNumber(hint, 'hp') ?? playerAt(players, prompt.seat)?.hp;
        text = `【不屈】：你的体力为 ${hp ?? '未知'}，不屈牌点数均不同——请选择「存活」保留不屈牌继续存活，或「放弃」进入死亡结算`;
        tone = 'danger';
      } else if (skill === 'qiangxi') {
        const options = choices.map((choice) => choiceLabel('qiangxi', choice));
        text = `【强袭】：请选择发动成本「${options.join('」或「')}」`;
      } else if (SPECIAL_CHOICE_LABEL_SKILLS.has(skill)) {
        // 与选择面板、日志共用 `choiceLabel`，三处措辞完全一致；英魂代入当前已损体力 X
        const options = choices.map((choice) => choiceLabel(skill, choice, x));
        text = `${skillLabel(skill)}：请选择「${options.join('」或「')}」`;
      } else {
        text = '请做出选择';
      }
      const choiceLabels: PromptChoiceLabel[] = choices.map((choice) => ({
        value: choice,
        label: skill === 'general-selection' ? generalName(choice) : choiceLabel(skill, choice, x),
      }));
      return {
        banner: { text, tone },
        cancelAllowed: false,
        singleClick: false,
        panelTitle: skill === 'general-selection' ? '选择你的武将' : '请选择',
        choiceLabels,
      };
    }
    case 'choose-player': {
      let text = '请选择一名角色';
      if (Object.prototype.hasOwnProperty.call(CHOOSE_PLAYER_TEXT, prompt.reason)) {
        text = CHOOSE_PLAYER_TEXT[prompt.reason]!;
      } else if (prompt.reason) {
        text = /[一-鿿]/.test(prompt.reason)
          ? `请选择一名角色（${prompt.reason}）`
          : `请选择一名角色（${skillLabel(prompt.reason)}）`;
      }
      return { banner: { text, tone: 'act' }, cancelAllowed: true, singleClick: false };
    }
    case 'choose-players': {
      const text =
        prompt.reason === 'tuxi'
          ? `请选择 ${prompt.min}–${prompt.max} 名有手牌的其他角色（选好后点确定）`
          : `请选择 ${prompt.min}–${prompt.max} 名角色（选好后点确定）`;
      return { banner: { text, tone: 'act' }, cancelAllowed: true, singleClick: false };
    }
    case 'choose-card': {
      const who = nameAt(players, prompt.targetSeat) ?? '目标';
      let text: string;
      if (prompt.reason === 'buqu') {
        text = '【不屈】：请选择一张要弃置的不屈牌（体力回复后只保留 1−当前体力 张不屈牌）';
      } else if (prompt.reason === 'amazing_grace') {
        text = '请在五谷区选择一张亮出的牌';
      } else if (prompt.reason === 'guzheng') {
        text = `【固政】：请选择弃牌堆中的一张牌返还给 ${who}（其余此阶段弃置的手牌由你获得）`;
      } else if (prompt.reason === 'qiaobian') {
        text = `【巧变】：请选择 ${who} 装备区或判定区要移走的一张牌`;
      } else {
        text = `请从 ${who} 的区域选一张牌`;
      }
      return { banner: { text, tone: 'act' }, cancelAllowed: false, singleClick: false, panelTitle: '选一张牌' };
    }
    case 'invoke-skill': {
      const { skill, hint } = prompt;
      const beneficiary = playerAt(players, hintSeat(hint, 'beneficiary'));
      const act = (text: string, tone: 'act' | 'danger' = 'act'): PromptView => ({
        banner: { text, tone },
        cancelAllowed: true,
        singleClick: false,
      });
      if (skill === 'huangtian' && beneficiary) {
        const lord = beneficiary.generalId
          ? `${beneficiary.name}（${generalName(beneficiary.generalId)}）`
          : beneficiary.name;
        return act(`${lord}的【黄天】：是否由你发动，将一张【闪】或【闪电】交给${beneficiary.name}？（确定交出 / 取消拒绝）`);
      }
      if (skill === 'shensu') {
        if (hintNumber(hint, 'option') === 2) {
          return act(
            `是否发动【神速】②：弃置一张装备牌并跳过出牌阶段，视为使用一张无视距离的【杀】？（可弃装备 ${hintNumber(hint, 'equipCount') ?? 0} 张；确定发动 / 取消不发动）`,
          );
        }
        return act('是否发动【神速】①：跳过判定阶段和摸牌阶段，视为对一名角色使用一张无视距离的【杀】？（确定发动 / 取消不发动）');
      }
      if (skill === 'jijiu' && beneficiary) {
        // 急救横幅写明救谁（hint.beneficiary 来自求桃上下文）
        const who = beneficiary.name;
        return act(
          beneficiary.seat === prompt.seat
            ? '你处于濒死：是否发动【急救】，将一张红色牌当作【桃】使用（自救）？（确定发动 / 取消不发动）'
            : `${who} 处于濒死：是否发动【急救】，将一张红色牌当作【桃】救 ${who}？（确定发动 / 取消不发动）`,
        );
      }
      if (skill === 'luanwu') return act('是否发动限定技【乱武】？（确定发动 / 取消不发动；每局仅一次）');
      if (skill === 'guanxing') {
        return act('是否发动【观星】：观看牌堆顶 X 张牌（X 为存活角色数，至多 5 张），将任意数量以任意顺序置于牌堆顶，其余以任意顺序置于牌堆底？（确定发动 / 取消不发动）');
      }
      if (skill === 'luoshen') {
        return act(hintString(hint, 'phase') === 'continue' ? '是否继续发动【洛神】？' : '是否发动技能：【洛神】？');
      }
      if (skill === 'tieqi') {
        const target = nameAt(players, hintSeat(hint, 'target'));
        return act(
          target
            ? `【铁骑】：是否对 ${target} 发动判定？（确定发动 / 取消不发动；判定为红色则其不能使用【闪】响应此【杀】）`
            : '【铁骑】：是否发动判定？（确定发动 / 取消不发动）',
        );
      }
      if (skill === 'songwei' && beneficiary) {
        return act(`【颂威】：是否令 ${beneficiary.name} 摸一张牌？（确定发动 / 取消不发动）`);
      }
      if (skill === 'niepan') {
        return act(
          '你处于濒死：是否发动限定技【涅槃】？（弃置你区域内所有牌并重置武将牌，摸三张牌，体力回复至 3 点；每局仅一次。确定发动 / 取消不发动）',
          'danger',
        );
      }
      if (skill === 'jushou') return act('是否发动【据守】：摸三张牌，然后将你的武将牌翻面？（确定发动 / 取消不发动）');
      if (skill === 'fangzhu') {
        return act('【放逐】：是否令一名其他角色摸 X 张牌（X 为你已损失的体力值），然后将其武将牌翻面？（确定发动 / 取消不发动）');
      }
      if (skill === 'beige') {
        const target = nameAt(players, hintSeat(hint, 'target')) ?? '受伤角色';
        return act(`【悲歌】：是否弃置一张牌（手牌或装备区），令 ${target} 进行判定？（确定发动 / 取消不发动）`);
      }
      if (skill === 'fangquan') {
        return act('【放权】：是否跳过你的出牌阶段？（若如此做，此回合结束时你可以弃一张手牌，令一名其他角色进行一个额外的回合。确定发动 / 取消不发动）');
      }
      if (skill === 'qiaobian') {
        const phase = hintString(hint, 'phase');
        const extra =
          phase === 'draw'
            ? '并从至多两名有手牌的其他角色手里各随机抽取一张手牌'
            : phase === 'play'
              ? '并将场上一名角色判定区或装备区的一张牌移到另一名角色的合理位置'
              : '';
        return act(`【巧变】：是否弃一张手牌跳过你的${phase ? phaseLabel(phase) : ''}阶段${extra ? `，${extra}` : ''}？（确定发动 / 取消不发动）`);
      }
      // 未知技能：目录名兜底，仍给完整可读中文，绝不输出 undefined 或 raw 对象
      return act(`是否发动技能：【${skillLabel(skill)}】？`);
    }
    default:
      return {
        banner: { text: '请操作', tone: 'act' },
        cancelAllowed: true,
        singleClick: false,
      };
  }
}
