import { describe, expect, it } from 'vitest';
import type { PromptBody, PromptView } from '../../src/protocol';
import { parseServerMessage } from '../../src/protocol';
import { buildPromptView } from '../../src/server/presentation/prompt-view';
import type { PromptCore, PromptViewPlayer } from '../../src/server/presentation/prompt-view';
import { DirectRemoteHarness } from './support/direct-remote';

const PLAYERS: readonly PromptViewPlayer[] = [
  { seat: 0, name: '你', hp: 3, generalId: 'liubei' },
  { seat: 1, name: '电脑1', hp: 4, generalId: 'zhangjiao' },
  { seat: 2, name: '电脑2', hp: 2, generalId: null },
];

const viewOf = (prompt: unknown, players: readonly PromptViewPlayer[] = PLAYERS): PromptView =>
  buildPromptView(prompt as PromptCore, players);

interface Case {
  readonly name: string;
  readonly prompt: unknown;
  readonly text: string;
  readonly tone?: 'act' | 'danger';
  readonly cancelAllowed?: boolean;
  readonly singleClick?: boolean;
  readonly panelTitle?: string;
  readonly choiceLabels?: readonly { value: string; label: string }[];
}

const card = (id: number, objectName: string, suit: string, number: number, type = 'basic') => ({ id, objectName, suit, number, type });
const seat = (n: number) => ({ kind: 'seat', seat: n });

const play = (extra: Record<string, unknown> = {}) => ({ kind: 'play', seat: 0, candidates: [], activeSkills: [], ...extra });
const useCard = (extra: Record<string, unknown> = {}) => ({ kind: 'use-card', seat: 0, candidates: [], ...extra });
const respond = (extra: Record<string, unknown> = {}) => ({ kind: 'respond-card', seat: 0, options: [], method: 'response', pattern: 'jink', promptKey: 'slash', ...extra });
const discard = (extra: Record<string, unknown> = {}) => ({ kind: 'discard', seat: 0, options: [], count: 1, allowCancel: true, ...extra });
const select = (extra: Record<string, unknown> = {}) => ({ kind: 'select-cards', seat: 0, reason: 'zhiheng', options: [], min: 1, max: 1, forced: false, hint: {}, ...extra });
const choice = (extra: Record<string, unknown> = {}) => ({ kind: 'choice', seat: 0, skill: 'yinghun', choices: ['dxt1', 'd1tx'], hint: {}, ...extra });
const choosePlayer = (reason: string) => ({ kind: 'choose-player', seat: 0, candidateSeats: [1, 2], reason });
const choosePlayers = (extra: Record<string, unknown> = {}) => ({ kind: 'choose-players', seat: 0, candidateSeats: [1, 2], min: 1, max: 2, reason: 'tuxi', ...extra });
const chooseCard = (extra: Record<string, unknown> = {}) => ({ kind: 'choose-card', seat: 0, targetSeat: 1, options: [], handCount: 0, reason: 'dismantlement', ...extra });
const invoke = (skill: string, hint: Record<string, unknown> = {}) => ({ kind: 'invoke-skill', seat: 0, skill, hint });
const guanxing = (n: number) => ({ kind: 'guanxing', seat: 0, cards: Array.from({ length: n }, (_, i) => ({ optionId: `c${i}`, card: card(i + 1, 'slash', 'spade', 7) })), reason: 'guanxing' });

const PLAY_SKILL = '轮到你出牌：选一张牌与目标，或点技能按钮发动技能';
const PLAY_PLAIN = '轮到你出牌：选一张牌，再点目标';

const CASES: readonly Case[] = [
  // play / use-card（旧 askText case 'use-card' 的 mine=true 分支）
  { name: 'play 无技能', prompt: play(), text: PLAY_PLAIN },
  { name: 'play 有主动技能', prompt: play({ activeSkills: [{ skill: 'zhiheng', label: '制衡' }] }), text: PLAY_SKILL },
  { name: 'use-card 借刀（subjectSeat 公开名）', prompt: useCard({ purpose: 'collateral', subjectSeat: 1 }), text: '借刀杀人：请对 电脑1 使用【杀】，或点取消（交出武器）' },
  { name: 'use-card 借刀 subject 缺省', prompt: useCard({ purpose: 'collateral' }), text: '借刀杀人：请对 目标 使用【杀】，或点取消（交出武器）' },
  { name: 'use-card 青龙追刀', prompt: useCard({ purpose: 'blade', subjectSeat: 2 }), text: '青龙偃月刀：是否对 电脑2 再使用一张【杀】？' },
  { name: 'use-card 乱武白名单名字', prompt: useCard({ purpose: 'luanwu', allowedTargetSeats: [1, 2] }), text: '乱武：请对距离你最近的角色（电脑1、电脑2）使用一张【杀】，或点取消（放弃则失去 1 点体力）' },
  { name: 'use-card 乱武无目标', prompt: useCard({ purpose: 'luanwu', allowedTargetSeats: [] }), text: '乱武：请对距离你最近的角色（无）使用一张【杀】，或点取消（放弃则失去 1 点体力）' },
  { name: 'use-card 普通', prompt: useCard(), text: PLAY_PLAIN },
  // respond-card
  { name: 'respond 改判 guicai', prompt: respond({ context: { kind: 'retrial', skill: 'guicai', targetSeat: 1 } }), text: '【鬼才】：请选择一张手牌替换 电脑1 的判定牌（确定打出 / 取消不发动）' },
  { name: 'respond 改判 guidao', prompt: respond({ context: { kind: 'retrial', skill: 'guidao', targetSeat: 1 } }), text: '【鬼道】：请选择一张黑色手牌或装备牌替换 电脑1 的判定牌（确定打出 / 取消不发动）' },
  { name: 'respond 改判 skill 缺省', prompt: respond({ context: { kind: 'retrial', targetSeat: 1 } }), text: '【鬼才】：请选择一张手牌替换 电脑1 的判定牌（确定打出 / 取消不发动）' },
  { name: 'respond 改判 target 缺省', prompt: respond({ context: { kind: 'retrial', skill: 'guicai' } }), text: '【鬼才】：请选择一张手牌替换 角色 的判定牌（确定打出 / 取消不发动）' },
  { name: 'respond 求桃自己', prompt: respond({ pattern: 'peach', context: { kind: 'rescue', targetSeat: 0 } }), text: '你 濒死求桃：请对自己使用【桃】', tone: 'danger' },
  { name: 'respond 求桃他人', prompt: respond({ pattern: 'peach', context: { kind: 'rescue', targetSeat: 1 } }), text: '电脑1 濒死求桃：请对其使用【桃】', tone: 'danger' },
  { name: 'respond 求桃 target 缺省', prompt: respond({ pattern: 'peach', context: { kind: 'rescue' } }), text: '濒死角色 濒死求桃：请对其使用【桃】', tone: 'danger' },
  { name: 'respond 护驾/激将 liege', prompt: respond({ pattern: 'slash', context: { kind: 'liege', skill: 'jijiang', targetSeat: 0 } }), text: '你（主公）发动【激将】，请你打出【杀】（视为 你 打出）' },
  { name: 'respond 黄天交牌 huangtian-give', prompt: respond({ promptKey: 'huangtian-give', context: { kind: 'tribute', skill: 'huangtian', targetSeat: 1 } }), text: '请选择要交给电脑1的【闪】（确定交出 / 取消拒绝）' },
  { name: 'respond 黄天询问持有者', prompt: respond({ promptKey: 'huangtian', context: { kind: 'tribute', skill: 'huangtian', targetSeat: 1 } }), text: '电脑1（张角）的【黄天】：是否由你发动，将一张【闪】交给电脑1？（确定交出 / 取消拒绝）' },
  { name: 'respond 黄天目标无 generalId 回退', prompt: respond({ promptKey: 'huangtian', context: { kind: 'tribute', skill: 'huangtian', targetSeat: 2 } }), text: '电脑2的【黄天】：是否由你发动，将一张【闪】交给电脑2？（确定交出 / 取消拒绝）' },
  { name: 'respond 黄天无 target 回退张角', prompt: respond({ promptKey: 'huangtian', pattern: 'jink,lightning', context: { kind: 'tribute', skill: 'huangtian' } }), text: '张角的【黄天】：是否由你发动，将一张【闪】或【闪电】交给张角？（确定交出 / 取消拒绝）' },
  { name: 'respond 无懈对他人', prompt: respond({ context: { kind: 'nullify', card: card(1, 'slash', 'spade', 7), fromSeat: 1, targetSeat: 0 } }), text: '电脑1 对 你 使用了【杀】♠7：是否使用【闪】？' },
  { name: 'respond 无懈同座', prompt: respond({ context: { kind: 'nullify', card: card(1, 'slash', 'spade', 7), fromSeat: 1, targetSeat: 1 } }), text: '电脑1 使用了【杀】♠7：是否使用【闪】？' },
  { name: 'respond 无懈他人对他人', prompt: respond({ context: { kind: 'nullify', card: card(1, 'slash', 'spade', 7), fromSeat: 1, targetSeat: 2 } }), text: '电脑1 对 电脑2 使用了【杀】♠7：是否使用【闪】？' },
  { name: 'respond 无懈仅来源', prompt: respond({ context: { kind: 'nullify', card: card(1, 'slash', 'spade', 7), fromSeat: 1 } }), text: '电脑1 使用了【杀】♠7：是否使用【闪】？' },
  { name: 'respond 无懈无来源', prompt: respond({ context: { kind: 'nullify', card: card(1, 'slash', 'spade', 7) } }), text: '有人使用了【杀】♠7：是否使用【闪】？' },
  { name: 'respond nullify 无卡落到默认', prompt: respond({ context: { kind: 'nullify', fromSeat: 1 } }), text: '请打出【闪】' },
  { name: 'respond 默认有来源', prompt: respond({ fromSeat: 1 }), text: '电脑1 要你打出【闪】' },
  { name: 'respond 默认无来源', prompt: respond({}), text: '请打出【闪】' },
  // discard
  { name: 'discard viewAs 单牌（instant）', prompt: discard({ purpose: 'viewAs', asCard: 'slash', count: 1, reason: 'Spear' }), text: '【丈八蛇矛】请从原位高亮的手牌/装备中选择 1 张牌当作【杀】使用/打出（点击一张合法牌即提交，无需再点确定；点取消则放弃发动，不扣牌）', singleClick: true },
  { name: 'discard viewAs 多牌', prompt: discard({ purpose: 'viewAs', asCard: 'slash', count: 2, reason: 'Spear' }), text: '【丈八蛇矛】请选择 2 张牌当作【杀】使用/打出（已选张数见手牌区，选满后点确定；点取消则放弃发动）', singleClick: false },
  { name: 'discard viewAs 无 reason/asCard', prompt: discard({ purpose: 'viewAs', count: 1 }), text: '请从原位高亮的手牌/装备中选择 1 张牌当作牌使用/打出（点击一张合法牌即提交，无需再点确定；点取消则放弃发动，不扣牌）', singleClick: true },
  { name: 'discard 普通带 reason', prompt: discard({ count: 2, reason: 'Spear', allowCancel: false }), text: '请弃置 2 张牌（丈八蛇矛）', singleClick: false, cancelAllowed: true },
  { name: 'discard 普通无 reason', prompt: discard({ count: 1 }), text: '请弃置 1 张牌', singleClick: false },
  // guanxing
  { name: 'guanxing 3 张', prompt: guanxing(3), text: '【观星】：请安排观看的 3 张牌——逐张选择置于牌堆顶或牌堆底并调整顺序（顶部第一张最先摸到），点确定提交；点取消则保持原顺序全部置顶', cancelAllowed: true, singleClick: false },
  // select-cards
  { name: 'select huoji-reveal', prompt: select({ reason: 'huoji-reveal', min: 1, max: 1, forced: false, hint: { from: seat(1) } }), text: '【火攻】：电脑1 对你使用了【火攻】——请选择一张手牌展示（确定展示）', singleClick: false },
  { name: 'select huoji-reveal from 缺省', prompt: select({ reason: 'huoji-reveal', min: 1, max: 1, hint: {} }), text: '【火攻】：对方 对你使用了【火攻】——请选择一张手牌展示（确定展示）', singleClick: false },
  { name: 'select huoji 有 revealed', prompt: select({ reason: 'huoji', min: 1, max: 1, hint: { target: seat(1), revealed: { kind: 'card', card: card(2, 'jink', 'heart', 2) } } }), text: '【火攻】：电脑1 展示了【闪】♥2，是否弃置一张与之同花色的手牌？（点击一张同花色的合法手牌即弃置并对其造成 1 点火焰伤害，无需再点确定；取消则放弃，不弃牌）', singleClick: true },
  { name: 'select huoji 无 revealed', prompt: select({ reason: 'huoji', min: 1, max: 1, hint: { target: seat(1) } }), text: '【火攻】：电脑1 展示了一张手牌，是否弃置一张与之同花色的手牌？（点击一张同花色的合法手牌即弃置并对其造成 1 点火焰伤害，无需再点确定；取消则放弃，不弃牌）', singleClick: true },
  { name: 'select pindian forced', prompt: select({ reason: 'pindian', min: 1, max: 1, forced: true, hint: { skill: 'tianyi', role: 'target', target: seat(1) } }), text: '【拼点】：请选择一张手牌亮出拼点（必须亮出一张）（选好后点确定；不可取消，超时将由系统按最优顺序自动选择）', cancelAllowed: false, singleClick: false },
  { name: 'select pindian 非 forced', prompt: select({ reason: 'pindian', min: 1, max: 1, forced: false }), text: '【拼点】：请选择一张手牌亮出拼点（取消则放弃发动本次技能）（选好后点确定，取消则不发动且不扣成本）', cancelAllowed: true, singleClick: false },
  { name: 'select zhiheng 多张', prompt: select({ reason: 'zhiheng', min: 1, max: 3 }), text: '【制衡】：请选择要弃置的牌（至少 1 张，可选任意张，含装备区牌）（选好后点确定，取消则不发动且不扣成本）', singleClick: false },
  { name: 'select zhiheng 单张 instant', prompt: select({ reason: 'zhiheng', min: 1, max: 1 }), text: '【制衡】：请选择要弃置的 1 张牌（点击一张合法的原位牌即提交，无需再点确定；取消则不发动且不扣成本）', singleClick: true },
  { name: 'select rende', prompt: select({ reason: 'rende', min: 1, max: 4 }), text: '【仁德】：请选择要交出的手牌（至少 1 张，可选任意张）（选好后点确定，取消则不发动且不扣成本）', singleClick: false },
  { name: 'select jieyin 2', prompt: select({ reason: 'jieyin', min: 2, max: 2 }), text: '【结姻】：请选择 2 张手牌弃置（选好后点确定，取消则不发动且不扣成本）', singleClick: false },
  { name: 'select zhijian', prompt: select({ reason: 'zhijian', min: 1, max: 1 }), text: '【直谏】：请选择一张手牌中的装备牌（点击一张合法的原位牌即提交，无需再点确定；取消则不发动且不扣成本）', singleClick: true },
  { name: 'select qingnang cost', prompt: select({ reason: 'qingnang', min: 1, max: 1, purpose: 'cost' }), text: '【青囊】：请选择 1 张手牌弃置（点击一张合法的原位牌即提交，无需再点确定；取消则不发动且不扣成本）' , singleClick: true },
  { name: 'select qingnang pick', prompt: select({ reason: 'qingnang', min: 1, max: 1, purpose: 'pick' }), text: '【青囊】：请选择 1 张手牌（点击一张合法的原位牌即提交，无需再点确定；取消则不发动且不扣成本）' , singleClick: true },
  { name: 'select qiangxi', prompt: select({ reason: 'qiangxi', min: 1, max: 1 }), text: '【强袭】：请选择要弃置的一张武器牌（手牌或装备区）（点击一张合法的原位牌即提交，无需再点确定；取消则不发动且不扣成本）' , singleClick: true },
  { name: 'select liuli', prompt: select({ reason: 'liuli', min: 1, max: 1 }), text: '【流离】：请选择要弃置的一张牌（手牌或装备区），将此【杀】转移给已选目标（点击一张合法的原位牌即提交，无需再点确定；取消则不发动且不扣成本）' , singleClick: true },
  { name: 'select tianxiang', prompt: select({ reason: 'tianxiang', min: 1, max: 1 }), text: '【天香】：请选择一张红桃手牌弃置，将伤害转移给已选目标（点击一张合法的原位牌即提交，无需再点确定；取消则不发动且不扣成本）' , singleClick: true },
  { name: 'select haoshi forced', prompt: select({ reason: 'haoshi', min: 2, max: 2, forced: true, purpose: 'give' }), text: '【好施】：手牌超过 5 张，必须将一半（2 张）手牌交给手牌最少的角色（强制，不能取消）（选好后点确定；不可取消，超时将由系统按最优顺序自动选择）', cancelAllowed: false, singleClick: false },
  { name: 'select lijian', prompt: select({ reason: 'lijian', min: 1, max: 1 }), text: '【离间】：请选择要弃置的一张牌（手牌或装备区）（点击一张合法的原位牌即提交，无需再点确定；取消则不发动且不扣成本）' , singleClick: true },
  { name: 'select beige', prompt: select({ reason: 'beige', min: 1, max: 1 }), text: '【悲歌】：请选择一张牌弃置（手牌或装备区），令受伤角色进行判定（点击一张合法的原位牌即提交，无需再点确定；取消则不发动且不扣成本）' , singleClick: true },
  { name: 'select fangquan', prompt: select({ reason: 'fangquan', min: 1, max: 1 }), text: '【放权】：请选择一张手牌弃置，令一名其他角色获得额外回合（取消则不放权）（点击一张合法的原位牌即提交，无需再点确定；取消则不发动且不扣成本）' , singleClick: true },
  { name: 'select qiaobian phase', prompt: select({ reason: 'qiaobian', min: 1, max: 1, hint: { phase: 'draw' } }), text: '【巧变】：请选择一张手牌弃置，跳过摸牌阶段（点击一张合法的原位牌即提交，无需再点确定；取消则不发动且不扣成本）' , singleClick: true },
  { name: 'select qiaobian phase 缺省', prompt: select({ reason: 'qiaobian', min: 1, max: 1, hint: {} }), text: '【巧变】：请选择一张手牌弃置，跳过当前阶段（点击一张合法的原位牌即提交，无需再点确定；取消则不发动且不扣成本）' , singleClick: true },
  { name: 'select huangtian beneficiary', prompt: select({ reason: 'huangtian', min: 1, max: 1, purpose: 'give', hint: { beneficiary: seat(1) } }), text: '【黄天】：请选择要交给 电脑1 的一张手牌【闪】或【闪电】（点击一张合法的原位牌即提交，无需再点确定；取消则不发动且不扣成本）', singleClick: true },
  { name: 'select huangtian beneficiary 缺省', prompt: select({ reason: 'huangtian', min: 1, max: 1, hint: {} }), text: '【黄天】：请选择要交给 张角 的一张手牌【闪】或【闪电】（点击一张合法的原位牌即提交，无需再点确定；取消则不发动且不扣成本）' , singleClick: true },
  { name: 'select 未知 reason 通用中文', prompt: select({ reason: 'mystery', min: 1, max: 2 }), text: '【mystery】：请选择 1–2 张牌（选好后点确定，取消则不发动且不扣成本）', singleClick: false, cancelAllowed: true },
  { name: 'select forced 非拼点即禁取消', prompt: select({ reason: 'mystery', min: 2, max: 2, forced: true }), text: '【mystery】：请选择 2 张牌（选好后点确定；不可取消，超时将由系统按最优顺序自动选择）', cancelAllowed: false, singleClick: false },
  // choice
  { name: 'choice fanjian', prompt: choice({ skill: 'fanjian', choices: ['spade', 'heart'], hint: { from: seat(1) } }), text: '【反间】电脑1 指定了你：请选择一种花色（黑桃、红桃）', panelTitle: '请选择', cancelAllowed: false, singleClick: false, choiceLabels: [{ value: 'spade', label: '黑桃' }, { value: 'heart', label: '红桃' }] },
  { name: 'choice fanjian from 缺省', prompt: choice({ skill: 'fanjian', choices: ['club'], hint: {} }), text: '【反间】周瑜 指定了你：请选择一种花色（梅花）', panelTitle: '请选择', cancelAllowed: false, singleClick: false, choiceLabels: [{ value: 'club', label: '梅花' }] },
  { name: 'choice buqu hint hp', prompt: choice({ skill: 'buqu', choices: ['alive', 'dead'], hint: { hp: 0 } }), text: '【不屈】：你的体力为 0，不屈牌点数均不同——请选择「存活」保留不屈牌继续存活，或「放弃」进入死亡结算', tone: 'danger', panelTitle: '请选择', cancelAllowed: false, singleClick: false, choiceLabels: [{ value: 'alive', label: '不屈成功：保留不屈牌，不进入死亡（体力可为0或负数）' }, { value: 'dead', label: '放弃不屈：进入死亡结算' }] },
  { name: 'choice buqu 无 hint 用公开体力', prompt: choice({ skill: 'buqu', choices: ['alive'], hint: {} }), text: '【不屈】：你的体力为 3，不屈牌点数均不同——请选择「存活」保留不屈牌继续存活，或「放弃」进入死亡结算', tone: 'danger', panelTitle: '请选择', cancelAllowed: false, singleClick: false, choiceLabels: [{ value: 'alive', label: '不屈成功：保留不屈牌，不进入死亡（体力可为0或负数）' }] },
  { name: 'choice qiangxi', prompt: choice({ skill: 'qiangxi', choices: ['loseHp', 'discardWeapon', 'cancel'], hint: {} }), text: '【强袭】：请选择发动成本「失去1点体力」或「弃置一张武器牌（手牌或装备区）」或「取消（不发动）」', panelTitle: '请选择', cancelAllowed: false, singleClick: false, choiceLabels: [{ value: 'loseHp', label: '失去1点体力' }, { value: 'discardWeapon', label: '弃置一张武器牌（手牌或装备区）' }, { value: 'cancel', label: '取消（不发动）' }] },
  { name: 'choice yinghun x', prompt: choice({ skill: 'yinghun', choices: ['dxt1', 'd1tx'], hint: { target: seat(1), x: 2 } }), text: '英魂：请选择「令目标摸2张牌，然后弃置1张牌」或「令目标摸1张牌，然后弃置2张牌」', panelTitle: '请选择', cancelAllowed: false, singleClick: false, choiceLabels: [{ value: 'dxt1', label: '令目标摸2张牌，然后弃置1张牌' }, { value: 'd1tx', label: '令目标摸1张牌，然后弃置2张牌' }] },
  { name: 'choice DoubleSword', prompt: choice({ skill: 'DoubleSword', choices: ['draw', 'discard'], hint: {} }), text: '雌雄双股剑：请选择「令对方（雌雄双股剑使用者）摸一张牌」或「弃置自己一张手牌」', panelTitle: '请选择', cancelAllowed: false, singleClick: false, choiceLabels: [{ value: 'draw', label: '令对方（雌雄双股剑使用者）摸一张牌' }, { value: 'discard', label: '弃置自己一张手牌' }] },
  { name: 'choice KylinBow', prompt: choice({ skill: 'KylinBow', choices: ['offensiveHorse', 'defensiveHorse'], hint: {} }), text: '麒麟弓：请选择「弃置进攻马」或「弃置防御马」', panelTitle: '请选择', cancelAllowed: false, singleClick: false, choiceLabels: [{ value: 'offensiveHorse', label: '弃置进攻马' }, { value: 'defensiveHorse', label: '弃置防御马' }] },
  { name: 'choice ganglie', prompt: choice({ skill: 'ganglie', choices: ['discard', 'damage'], hint: {} }), text: '刚烈：请选择「弃置两张手牌」或「受到1点伤害」', panelTitle: '请选择', cancelAllowed: false, singleClick: false, choiceLabels: [{ value: 'discard', label: '弃置两张手牌' }, { value: 'damage', label: '受到1点伤害' }] },
  { name: 'choice xiangle', prompt: choice({ skill: 'xiangle', choices: ['discard', 'giveUp'], hint: {} }), text: '享乐：请选择「弃置一张基本牌」或「不弃置（此【杀】对刘禅无效）」', panelTitle: '请选择', cancelAllowed: false, singleClick: false, choiceLabels: [{ value: 'discard', label: '弃置一张基本牌' }, { value: 'giveUp', label: '不弃置（此【杀】对刘禅无效）' }] },
  { name: 'choice general-selection 武将名', prompt: choice({ skill: 'general-selection', choices: ['caocao', 'liubei'], hint: {} }), text: '请做出选择', panelTitle: '选择你的武将', cancelAllowed: false, singleClick: false, choiceLabels: [{ value: 'caocao', label: '曹操' }, { value: 'liubei', label: '刘备' }] },
  { name: 'choice 未知技能 原 key 兜底', prompt: choice({ skill: 'mystery', choices: ['a', 'b'], hint: {} }), text: '请做出选择', panelTitle: '请选择', cancelAllowed: false, singleClick: false, choiceLabels: [{ value: 'a', label: 'a' }, { value: 'b', label: 'b' }] },
  // choose-player
  { name: 'choose-player yiji', prompt: choosePlayer('yiji'), text: '请选择【遗计】要交给谁', cancelAllowed: true, singleClick: false },
  { name: 'choose-player jieming', prompt: choosePlayer('jieming'), text: '请选择【节命】的目标' },
  { name: 'choose-player leiji', prompt: choosePlayer('leiji'), text: '请选择【雷击】的目标' },
  { name: 'choose-player shensu', prompt: choosePlayer('shensu'), text: '请选择【神速】的目标' },
  { name: 'choose-player yinghun', prompt: choosePlayer('yinghun'), text: '请选择【英魂】的目标' },
  { name: 'choose-player fanjian', prompt: choosePlayer('fanjian'), text: '请选择【反间】的目标（一名其他角色）' },
  { name: 'choose-player jieyin', prompt: choosePlayer('jieyin'), text: '请选择【结姻】的目标（一名已受伤的其他男性角色）' },
  { name: 'choose-player zhijian', prompt: choosePlayer('zhijian'), text: '请选择【直谏】的目标（该装备槽位为空的角色）' },
  { name: 'choose-player qingnang', prompt: choosePlayer('qingnang'), text: '请选择【青囊】要令其回复体力的角色' },
  { name: 'choose-player qiangxi', prompt: choosePlayer('qiangxi'), text: '请选择【强袭】的目标（你攻击范围内的其他角色）' },
  { name: 'choose-player rende', prompt: choosePlayer('rende'), text: '请选择【仁德】要交给牌的角色' },
  { name: 'choose-player quhu', prompt: choosePlayer('quhu'), text: '【驱虎】：请选择拼点目标（体力值大于你且有手牌的其他角色）' },
  { name: 'choose-player quhu-wolf', prompt: choosePlayer('quhu-wolf'), text: '【驱虎】：请指定目标攻击范围内承受伤害的角色（可为荀彧自己）' },
  { name: 'choose-player tianyi', prompt: choosePlayer('tianyi'), text: '【天义】：请选择拼点对象（一名有手牌的其他角色）' },
  { name: 'choose-player liuli', prompt: choosePlayer('liuli'), text: '【流离】：请选择【杀】的转移目标（你攻击范围内、不是使用者与大乔自己；取消则不发动）' },
  { name: 'choose-player tianxiang', prompt: choosePlayer('tianxiang'), text: '【天香】：请选择承受此伤害的其他存活角色' },
  { name: 'choose-player haoshi', prompt: choosePlayer('haoshi'), text: '【好施】：手牌最少者并列，请选择要将一半手牌交给哪一名角色' },
  { name: 'choose-player dimeng', prompt: choosePlayer('dimeng'), text: '【缔盟】：请选择一名其他角色（第一名；随后在可承担差值的角色中选第二名）' },
  { name: 'choose-player lijian-target', prompt: choosePlayer('lijian-target'), text: '【离间】：请选择视为被【决斗】的男性角色（空手【空城】者不可选）' },
  { name: 'choose-player lijian-user', prompt: choosePlayer('lijian-user'), text: '【离间】：请选择视为使用【决斗】的男性角色（不能是被决斗者本人）' },
  { name: 'choose-player luanwu', prompt: choosePlayer('luanwu'), text: '【乱武】：请选择距离最近的目标' },
  { name: 'choose-player jijiang', prompt: choosePlayer('jijiang'), text: '【激将】：请选择【杀】的目标（其他蜀势力角色将依次选择是否为你提供【杀】）' },
  { name: 'choose-player fangzhu', prompt: choosePlayer('fangzhu'), text: '【放逐】：请选择一名其他角色（其摸 X 张牌后将武将牌翻面）' },
  { name: 'choose-player fangquan', prompt: choosePlayer('fangquan'), text: '【放权】：请选择获得一个额外回合的其他角色' },
  { name: 'choose-player qiaobian-source', prompt: choosePlayer('qiaobian-source'), text: '【巧变】：请选择要移动其场上牌（装备区或判定区）的角色' },
  { name: 'choose-player qiaobian-target', prompt: choosePlayer('qiaobian-target'), text: '【巧变】：请选择牌要移入的角色（须为合法位置）' },
  { name: 'choose-player 未知中文 reason', prompt: choosePlayer('自定义理由'), text: '请选择一名角色（自定义理由）' },
  { name: 'choose-player 未知英文 reason 查目录回退', prompt: choosePlayer('mystery'), text: '请选择一名角色（mystery）' },
  { name: 'choose-player 空 reason', prompt: choosePlayer(''), text: '请选择一名角色' },
  // choose-players
  { name: 'choose-players tuxi', prompt: choosePlayers(), text: '请选择 1–2 名有手牌的其他角色（选好后点确定）', cancelAllowed: true, singleClick: false },
  { name: 'choose-players 其他 reason', prompt: choosePlayers({ reason: 'other', min: 2, max: 3 }), text: '请选择 2–3 名角色（选好后点确定）' },
  // choose-card
  { name: 'choose-card buqu', prompt: chooseCard({ reason: 'buqu' }), text: '【不屈】：请选择一张要弃置的不屈牌（体力回复后只保留 1−当前体力 张不屈牌）', panelTitle: '选一张牌', cancelAllowed: false, singleClick: false },
  { name: 'choose-card amazing_grace', prompt: chooseCard({ reason: 'amazing_grace', targetSeat: 0 }), text: '请在五谷区选择一张亮出的牌', panelTitle: '选一张牌', cancelAllowed: false },
  { name: 'choose-card guzheng', prompt: chooseCard({ reason: 'guzheng' }), text: '【固政】：请选择弃牌堆中的一张牌返还给 电脑1（其余此阶段弃置的手牌由你获得）', panelTitle: '选一张牌' , cancelAllowed: false },
  { name: 'choose-card qiaobian', prompt: chooseCard({ reason: 'qiaobian' }), text: '【巧变】：请选择 电脑1 装备区或判定区要移走的一张牌', panelTitle: '选一张牌' , cancelAllowed: false },
  { name: 'choose-card 默认区域选牌', prompt: chooseCard({ reason: 'dismantlement' }), text: '请从 电脑1 的区域选一张牌', panelTitle: '选一张牌' , cancelAllowed: false },
  // invoke-skill
  { name: 'invoke huangtian 有 generalId', prompt: invoke('huangtian', { beneficiary: seat(1) }), text: '电脑1（张角）的【黄天】：是否由你发动，将一张【闪】或【闪电】交给电脑1？（确定交出 / 取消拒绝）', cancelAllowed: true, singleClick: false },
  { name: 'invoke huangtian 无 generalId', prompt: invoke('huangtian', { beneficiary: seat(2) }), text: '电脑2的【黄天】：是否由你发动，将一张【闪】或【闪电】交给电脑2？（确定交出 / 取消拒绝）' },
  { name: 'invoke shensu ② equipCount', prompt: invoke('shensu', { option: 2, targets: [seat(1)], equipCount: 2 }), text: '是否发动【神速】②：弃置一张装备牌并跳过出牌阶段，视为使用一张无视距离的【杀】？（可弃装备 2 张；确定发动 / 取消不发动）' },
  { name: 'invoke shensu ② 无 equipCount', prompt: invoke('shensu', { option: 2 }), text: '是否发动【神速】②：弃置一张装备牌并跳过出牌阶段，视为使用一张无视距离的【杀】？（可弃装备 0 张；确定发动 / 取消不发动）' },
  { name: 'invoke shensu ①', prompt: invoke('shensu', { option: 1, targets: [seat(1)] }), text: '是否发动【神速】①：跳过判定阶段和摸牌阶段，视为对一名角色使用一张无视距离的【杀】？（确定发动 / 取消不发动）' },
  { name: 'invoke jijiu 自救', prompt: invoke('jijiu', { beneficiary: seat(0) }), text: '你处于濒死：是否发动【急救】，将一张红色牌当作【桃】使用（自救）？（确定发动 / 取消不发动）' },
  { name: 'invoke jijiu 救他人', prompt: invoke('jijiu', { beneficiary: seat(1) }), text: '电脑1 处于濒死：是否发动【急救】，将一张红色牌当作【桃】救 电脑1？（确定发动 / 取消不发动）' },
  { name: 'invoke luanwu', prompt: invoke('luanwu', { limited: true }), text: '是否发动限定技【乱武】？（确定发动 / 取消不发动；每局仅一次）' },
  { name: 'invoke guanxing', prompt: invoke('guanxing', {}), text: '是否发动【观星】：观看牌堆顶 X 张牌（X 为存活角色数，至多 5 张），将任意数量以任意顺序置于牌堆顶，其余以任意顺序置于牌堆底？（确定发动 / 取消不发动）' },
  { name: 'invoke luoshen continue', prompt: invoke('luoshen', { phase: 'continue' }), text: '是否继续发动【洛神】？' },
  { name: 'invoke luoshen invoke', prompt: invoke('luoshen', { phase: 'invoke' }), text: '是否发动技能：【洛神】？' },
  { name: 'invoke luoshen 无 hint', prompt: invoke('luoshen', {}), text: '是否发动技能：【洛神】？' },
  { name: 'invoke tieqi 有目标', prompt: invoke('tieqi', { target: seat(1), card: { kind: 'card', card: card(1, 'slash', 'spade', 7) } }), text: '【铁骑】：是否对 电脑1 发动判定？（确定发动 / 取消不发动；判定为红色则其不能使用【闪】响应此【杀】）' },
  { name: 'invoke tieqi 无目标', prompt: invoke('tieqi', {}), text: '【铁骑】：是否发动判定？（确定发动 / 取消不发动）' },
  { name: 'invoke songwei', prompt: invoke('songwei', { beneficiary: seat(1) }), text: '【颂威】：是否令 电脑1 摸一张牌？（确定发动 / 取消不发动）' },
  { name: 'invoke niepan danger', prompt: invoke('niepan', { limited: true }), text: '你处于濒死：是否发动限定技【涅槃】？（弃置你区域内所有牌并重置武将牌，摸三张牌，体力回复至 3 点；每局仅一次。确定发动 / 取消不发动）', tone: 'danger' },
  { name: 'invoke jushou', prompt: invoke('jushou', {}), text: '是否发动【据守】：摸三张牌，然后将你的武将牌翻面？（确定发动 / 取消不发动）' },
  { name: 'invoke fangzhu', prompt: invoke('fangzhu', { lostHp: 1 }), text: '【放逐】：是否令一名其他角色摸 X 张牌（X 为你已损失的体力值），然后将其武将牌翻面？（确定发动 / 取消不发动）' },
  { name: 'invoke beige 有目标', prompt: invoke('beige', { target: seat(1) }), text: '【悲歌】：是否弃置一张牌（手牌或装备区），令 电脑1 进行判定？（确定发动 / 取消不发动）' },
  { name: 'invoke beige 无目标', prompt: invoke('beige', {}), text: '【悲歌】：是否弃置一张牌（手牌或装备区），令 受伤角色 进行判定？（确定发动 / 取消不发动）' },
  { name: 'invoke fangquan', prompt: invoke('fangquan', { phase: 'play' }), text: '【放权】：是否跳过你的出牌阶段？（若如此做，此回合结束时你可以弃一张手牌，令一名其他角色进行一个额外的回合。确定发动 / 取消不发动）' },
  { name: 'invoke qiaobian draw', prompt: invoke('qiaobian', { phase: 'draw' }), text: '【巧变】：是否弃一张手牌跳过你的摸牌阶段，并从至多两名有手牌的其他角色手里各随机抽取一张手牌？（确定发动 / 取消不发动）' },
  { name: 'invoke qiaobian play', prompt: invoke('qiaobian', { phase: 'play' }), text: '【巧变】：是否弃一张手牌跳过你的出牌阶段，并将场上一名角色判定区或装备区的一张牌移到另一名角色的合理位置？（确定发动 / 取消不发动）' },
  { name: 'invoke qiaobian 其他阶段', prompt: invoke('qiaobian', { phase: 'judge' }), text: '【巧变】：是否弃一张手牌跳过你的判定阶段？（确定发动 / 取消不发动）' },
  { name: 'invoke 目录内普通技能', prompt: invoke('jianxiong', {}), text: '是否发动技能：【奸雄】？' },
  { name: 'invoke 未知技能通用中文', prompt: invoke('mystery_skill', { beneficiary: seat(1), raw: { secret: 'x' } }), text: '是否发动技能：【mystery_skill】？', cancelAllowed: true, singleClick: false },
];

describe('buildPromptView：旧 askText mine=true 人类提示逐条迁移（表驱动）', () => {
  for (const c of CASES) {
    it(c.name, () => {
      const view = viewOf(c.prompt);
      expect(view.banner.text).toBe(c.text);
      expect(view.banner.tone).toBe(c.tone ?? 'act');
      expect(view.cancelAllowed).toBe(c.cancelAllowed ?? true);
      expect(view.singleClick).toBe(c.singleClick ?? false);
      if (c.panelTitle !== undefined) expect(view.panelTitle).toBe(c.panelTitle);
      else expect(view.panelTitle).toBeUndefined();
      if (c.choiceLabels !== undefined) expect(view.choiceLabels).toEqual(c.choiceLabels);
      else expect(view.choiceLabels).toBeUndefined();
      // 不外泄：未知字段/原 key 以外的对象不会进入 view
      expect(Object.keys(view).every((key) => ['banner', 'cancelAllowed', 'singleClick', 'panelTitle', 'choiceLabels'].includes(key))).toBe(true);
    });
  }

  it('选择面板标题政策：仅 choice/choose-card 给 panelTitle；general-selection 为武将名，其余「请选择」/「选一张牌」', () => {
    expect(viewOf(choice({ skill: 'general-selection', choices: ['caocao'], hint: {} })).panelTitle).toBe('选择你的武将');
    expect(viewOf(choice({ skill: 'yinghun', choices: ['dxt1', 'd1tx'], hint: {} })).panelTitle).toBe('请选择');
    expect(viewOf(chooseCard({ reason: 'guzheng' })).panelTitle).toBe('选一张牌');
    expect(viewOf(play()).panelTitle).toBeUndefined();
    expect(viewOf(select()).panelTitle).toBeUndefined();
    expect(viewOf(invoke('bazhen')).panelTitle).toBeUndefined();
  });

  it('singleClick 白名单：仅 select-cards min=max=1 且非 pindian/huoji-reveal，或 discard purpose=viewAs 且 count=1', () => {
    const variants: [unknown, boolean][] = [
      [select({ reason: 'zhiheng', min: 1, max: 1 }), true],
      [select({ reason: 'rende', min: 1, max: 1 }), true],
      [select({ reason: 'huangtian', min: 1, max: 1 }), true],
      [select({ reason: 'pindian', min: 1, max: 1 }), false],
      [select({ reason: 'huoji-reveal', min: 1, max: 1 }), false],
      [select({ reason: 'huoji', min: 1, max: 1 }), true],
      [select({ reason: 'huoji', min: 1, max: 2 }), false],
      [select({ reason: 'zhiheng', min: 1, max: 2 }), false],
      [select({ reason: 'zhiheng', min: 2, max: 2 }), false],
      [discard({ purpose: 'viewAs', count: 1 }), true],
      [discard({ purpose: 'viewAs', count: 2 }), false],
      [discard({ count: 1 }), false],
      [play(), false],
      [respond({}), false],
      [chooseCard({ reason: 'amazing_grace' }), false],
    ];
    for (const [prompt, expected] of variants) expect(viewOf(prompt).singleClick, JSON.stringify(prompt).slice(0, 120)).toBe(expected);
  });

  it('cancelAllowed 政策：仅 choice / choose-card / forced select-cards 禁用；其余（含 discard allowCancel=false）可用', () => {
    expect(viewOf(choice({ skill: 'yinghun', choices: ['dxt1', 'd1tx'], hint: {} })).cancelAllowed).toBe(false);
    expect(viewOf(chooseCard({ reason: 'guzheng' })).cancelAllowed).toBe(false);
    expect(viewOf(select({ forced: true, min: 1, max: 1, reason: 'haoshi' })).cancelAllowed).toBe(false);
    for (const prompt of [
      select({ forced: false }),
      discard({ allowCancel: false }),
      play(),
      useCard(),
      respond({}),
      choosePlayer('leiji'),
      choosePlayers(),
      invoke('bazhen'),
      guanxing(1),
    ]) {
      expect(viewOf(prompt).cancelAllowed, JSON.stringify(prompt).slice(0, 120)).toBe(true);
    }
  });
});

describe('RemoteHumanAgent × presentation：投影后提示集成/隐私（raw/对象不进 DTO 或文本）', () => {
  const SECRET = 'RAW_SECRET_MARKER_X';

  it('select-cards huangtian：hints 白名单带 beneficiary；raw Player/函数/秘密不进 prompt，横幅用公开名', () => {
    const h = new DirectRemoteHarness({ autoAck: true, timer: { mode: 'unlimited' } });
    h.players[1]!.generalId = 'zhangjiao';
    const card = h.card('jink', 'basic', 2, 'heart');
    const pending = h.remote.askForCards(h.human, {
      reason: 'huangtian', candidates: [card], min: 1, max: 1, purpose: 'give',
      data: { beneficiary: h.players[1], rawPlayer: h.players[1], secret: SECRET, fn: () => SECRET },
    });
    pending.catch(() => undefined);
    const frame = h.lastPrompt();
    expect(parseServerMessage(frame).ok).toBe(true);
    const prompt = frame.prompt as Extract<PromptBody, { kind: 'select-cards' }>;
    expect(prompt.hint).toEqual({ beneficiary: { kind: 'seat', seat: 1 } });
    expect(prompt.view.banner.text).toBe('【黄天】：请选择要交给 电脑1 的一张手牌【闪】或【闪电】（点击一张合法的原位牌即提交，无需再点确定；取消则不发动且不扣成本）');
    expect(prompt.view.singleClick).toBe(true);
    expect(prompt.view.cancelAllowed).toBe(true);
    const raw = JSON.stringify(frame);
    expect(raw).not.toContain(SECRET);
    expect(raw).not.toContain('rawPlayer');
    expect(raw).not.toContain('"hand":');
    expect(raw).not.toContain('function');
  });

  it.each([
    ['jijiu 自救', 'jijiu', (h: DirectRemoteHarness) => ({ beneficiary: h.human, secret: SECRET }), { beneficiary: { kind: 'seat', seat: 0 } }, '你处于濒死：是否发动【急救】，将一张红色牌当作【桃】使用（自救）？（确定发动 / 取消不发动）', 'act'],
    ['jijiu 救他人', 'jijiu', (h: DirectRemoteHarness) => ({ beneficiary: h.players[1], secret: SECRET }), { beneficiary: { kind: 'seat', seat: 1 } }, '电脑1 处于濒死：是否发动【急救】，将一张红色牌当作【桃】救 电脑1？（确定发动 / 取消不发动）', 'act'],
    ['huangtian', 'huangtian', (h: DirectRemoteHarness) => ({ beneficiary: h.players[1], secret: SECRET }), { beneficiary: { kind: 'seat', seat: 1 } }, '电脑1（张角）的【黄天】：是否由你发动，将一张【闪】或【闪电】交给电脑1？（确定交出 / 取消拒绝）', 'act'],
    ['songwei', 'songwei', (h: DirectRemoteHarness) => ({ beneficiary: h.players[1], card: h.card('slash', 'basic', 7), secret: SECRET }), { beneficiary: { kind: 'seat', seat: 1 }, card: { kind: 'card', card: { id: 1, objectName: 'slash', suit: 'spade', number: 7, type: 'basic' } } }, '【颂威】：是否令 电脑1 摸一张牌？（确定发动 / 取消不发动）', 'act'],
    ['luoshen continue', 'luoshen', () => ({ phase: 'continue', secret: SECRET }), { phase: 'continue' }, '是否继续发动【洛神】？', 'act'],
    ['luoshen invoke', 'luoshen', () => ({ phase: 'invoke', secret: SECRET }), { phase: 'invoke' }, '是否发动技能：【洛神】？', 'act'],
    ['niepan danger', 'niepan', () => ({ limited: true, hp: 0, secret: SECRET }), { limited: true, hp: 0 }, '你处于濒死：是否发动限定技【涅槃】？（弃置你区域内所有牌并重置武将牌，摸三张牌，体力回复至 3 点；每局仅一次。确定发动 / 取消不发动）', 'danger'],
    ['未知技能 generic', 'mystery_skill', (h: DirectRemoteHarness) => ({ beneficiary: h.players[1], phase: 'continue', secret: SECRET }), {}, '是否发动技能：【mystery_skill】？', 'act'],
  ])('%s：hints 只留白名单键、banner 可读且无秘密', (_label, skill, buildData, expectedHint, expectedText, tone) => {
    const h = new DirectRemoteHarness({ autoAck: true, timer: { mode: 'unlimited' } });
    h.players[1]!.generalId = 'zhangjiao';
    const pending = h.remote.askForSkillInvoke(h.human, skill, buildData(h));
    pending.catch(() => undefined);
    const frame = h.lastPrompt();
    expect(parseServerMessage(frame).ok).toBe(true);
    const prompt = frame.prompt as Extract<PromptBody, { kind: 'invoke-skill' }>;
    expect(prompt.hint).toEqual(expectedHint);
    expect(prompt.view.banner).toEqual({ text: expectedText, tone });
    expect(prompt.view.cancelAllowed).toBe(true);
    expect(prompt.view.singleClick).toBe(false);
    const raw = JSON.stringify(frame);
    expect(raw).not.toContain(SECRET);
    expect(raw).not.toContain('"secret"');
  });

  it('11 类真实投影 prompt 均含 view 且通过 v2 守卫；play activeSkills 带目录中文 label；choice 标签与值对齐', async () => {
    const h = new DirectRemoteHarness({ autoAck: true, timer: { mode: 'unlimited' }, seats: 3 });
    const other = h.players[1]!;
    const third = h.players[2]!;
    const slash = h.card('slash', 'basic', 7, 'spade');
    const crossbow = h.card('Crossbow', 'equip', 1, 'club');
    const jink = h.card('jink', 'basic', 2, 'heart');
    const checks: { kind: string; run: () => Promise<unknown>; assert: (p: PromptBody) => void }[] = [
      { kind: 'play', run: () => h.remote.askForPlayAction(h.human, { candidates: [{ card: slash, targets: [other] }, { card: crossbow, targets: [] }], activeSkills: [{ skill: 'zhiheng' }, { skill: 'rende' }] } as never), assert: (p) => { if (p.kind !== 'play') throw new Error('kind'); expect(p.activeSkills).toEqual([{ skill: 'zhiheng', label: '制衡' }, { skill: 'rende', label: '仁德' }]); expect(p.view.banner.text).toBe(PLAY_SKILL); } },
      { kind: 'use-card', run: () => h.remote.askForUseCard(h.human, { candidates: [{ card: slash, targets: [other], minTargets: 1 }], purpose: 'luanwu', allowedTargets: [other] } as never), assert: (p) => { expect(p.view.banner.text).toBe('乱武：请对距离你最近的角色（电脑1）使用一张【杀】，或点取消（放弃则失去 1 点体力）'); } },
      { kind: 'respond-card', run: () => h.remote.askForCard(h.human, { pattern: 'jink', prompt: 'slash', candidates: [jink], method: 'response', from: other } as never), assert: (p) => { expect(p.view.banner.text).toBe('电脑1 要你打出【闪】'); } },
      { kind: 'select-cards', run: () => h.remote.askForCards(h.human, { reason: 'zhiheng', candidates: [slash, jink], min: 1, max: 1, purpose: 'cost' } as never), assert: (p) => { expect(p.view.singleClick).toBe(true); } },
      { kind: 'discard', run: () => h.remote.askForDiscard(h.human, { count: 1, candidates: [slash, jink], allowCancel: false } as never), assert: (p) => { expect(p.view.banner.text).toBe('请弃置 1 张牌'); expect(p.view.cancelAllowed).toBe(true); } },
      { kind: 'choice', run: () => h.remote.askForChoice(h.human, { skill: 'yinghun', choices: ['dxt1', 'd1tx'], data: { target: other, x: 2 } } as never), assert: (p) => { if (p.kind !== 'choice') throw new Error('kind'); expect(p.view.panelTitle).toBe('请选择'); expect(p.view.choiceLabels).toEqual([{ value: 'dxt1', label: '令目标摸2张牌，然后弃置1张牌' }, { value: 'd1tx', label: '令目标摸1张牌，然后弃置2张牌' }]); expect(p.view.cancelAllowed).toBe(false); } },
      { kind: 'choose-player', run: () => h.remote.askForPlayerChosen(h.human, [other, third], 'leiji'), assert: (p) => { expect(p.view.banner.text).toBe('请选择【雷击】的目标'); } },
      { kind: 'choose-players', run: () => h.remote.askForPlayersChosen(h.human, [other, third], { min: 1, max: 2, reason: 'tuxi' }), assert: (p) => { expect(p.view.banner.text).toBe('请选择 1–2 名有手牌的其他角色（选好后点确定）'); } },
      { kind: 'invoke-skill', run: () => h.remote.askForSkillInvoke(h.human, 'jianxiong'), assert: (p) => { expect(p.view.banner.text).toBe('是否发动技能：【奸雄】？'); } },
      { kind: 'choose-card', run: () => h.remote.askForCardChosen(h.human, { target: other, visible: [crossbow], handCount: 2, reason: 'dismantlement' } as never), assert: (p) => { expect(p.view.panelTitle).toBe('选一张牌'); expect(p.view.banner.text).toBe('请从 电脑1 的区域选一张牌'); expect(p.view.cancelAllowed).toBe(false); } },
      { kind: 'guanxing', run: () => h.remote.askForGuanxing(h.human, { cards: [slash, jink], reason: 'guanxing' } as never), assert: (p) => { expect(p.view.banner.text).toContain('【观星】：请安排观看的 2 张牌'); } },
    ];
    const seen = new Set<string>();
    for (const check of checks) {
      const pending = check.run();
      pending.catch(() => undefined);
      const frame = h.lastPrompt();
      const parsed = parseServerMessage(frame);
      expect(parsed.ok, `${check.kind}: ${parsed.ok ? '' : parsed.message}`).toBe(true);
      const prompt = frame.prompt as PromptBody;
      expect(prompt.kind, check.kind).toBe(check.kind);
      expect(prompt.view.banner.text.length, check.kind).toBeGreaterThan(0);
      expect(['act', 'danger']).toContain(prompt.view.banner.tone);
      check.assert(prompt);
      seen.add(prompt.kind);
      // 逐类结清当前 prompt，继续下一类
      if (prompt.kind === 'play' || prompt.kind === 'use-card' || prompt.kind === 'respond-card' || prompt.kind === 'select-cards' || prompt.kind === 'choose-player' || prompt.kind === 'choose-players' || prompt.kind === 'guanxing') {
        expect(h.remote.handleAnswer(String(frame.requestId), { kind: 'pass' })).toEqual({ ok: true });
      } else if (prompt.kind === 'discard') {
        expect(h.remote.handleAnswer(String(frame.requestId), { kind: 'cards', optionIds: ['c0'] })).toEqual({ ok: true });
      } else if (prompt.kind === 'choice') {
        expect(h.remote.handleAnswer(String(frame.requestId), { kind: 'choice', value: prompt.choices[0]! })).toEqual({ ok: true });
      } else if (prompt.kind === 'invoke-skill') {
        expect(h.remote.handleAnswer(String(frame.requestId), { kind: 'invoke', value: false })).toEqual({ ok: true });
      } else if (prompt.kind === 'choose-card') {
        expect(h.remote.handleAnswer(String(frame.requestId), { kind: 'card', optionId: 'c0' })).toEqual({ ok: true });
      }
      await pending;
    }
    expect([...seen].sort()).toEqual(['choice', 'choose-card', 'choose-player', 'choose-players', 'discard', 'guanxing', 'invoke-skill', 'play', 'respond-card', 'select-cards', 'use-card']);
  });
});
