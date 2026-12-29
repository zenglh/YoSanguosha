import { describe, expect, it } from 'vitest';
import { CardType, Suit } from '../src/engine';
import type { Card, CardCandidate } from '../src/engine';
import {
  deriveViewAsPlans,
  enterViewAs,
  instantSubmit,
  isSpearVirtualCard,
  setViewAsIntent,
  toggleViewAsPick,
  viewAsBannerText,
  viewAsIntentOptions,
  viewAsSourceUniverse,
  viewAsStatus,
} from '../src/web/card-plans';
import type { UiRequest } from '../src/web/request';

/** phase43 原位选牌纯函数层：所有断言只用引擎形状的候选/实体 id，不依赖 DOM。 */

const real = (id: number, objectName: string, suit: Suit = Suit.Spade, number = 7, type: CardType = CardType.Basic): Card => ({
  id,
  objectName,
  suit,
  number,
  type,
});
const virt = (
  id: number,
  objectName: string,
  viewAsSkill: string | undefined,
  subs: number[],
  extra: Partial<Card> = {},
): Card => ({
  id,
  objectName,
  suit: Suit.NoSuit,
  number: 0,
  type: CardType.Trick,
  ...(viewAsSkill ? { viewAsSkill } : {}),
  subcards: subs,
  ...extra,
});
const cand = (card: Card, targets: number[] = []): CardCandidate => ({
  card,
  targets: targets.map((seat) => ({ seat }) as CardCandidate['targets'][number]),
});

describe('phase43 card-plans · 派生计划只引用引擎既有候选', () => {
  it('实体牌、缺子牌/空子牌/重复子牌、无技能归因的虚拟牌都不进计划；不新建牌对象', () => {
    const realCard = real(1, 'slash');
    const plainVirtual = virt(-9, 'slash', undefined, [1]);
    const noSubs = { ...virt(-8, 'slash', 'wusheng', [1]) } as Card;
    delete (noSubs as { subcards?: readonly number[] }).subcards;
    const dupSubs = virt(-7, 'slash', 'luanji', [1, 1]);
    const emptySubs = virt(-6, 'slash', 'wusheng', []);
    const plans = deriveViewAsPlans([
      cand(realCard),
      cand(plainVirtual),
      cand(noSubs),
      cand(dupSubs),
      cand(emptySubs),
    ]);
    expect(plans).toEqual([]);
  });

  it('单卡转化：每张合法源一个计划，装备源与手牌源同层；匹配到的 candidate 就是原候选对象', () => {
    const handBlack = real(17, 'slash');
    const equipBlack = real(105, 'Crossbow', Suit.Club, 1, CardType.Equip);
    const virtualA = virt(-1, 'dismantlement', 'qixi', [17]);
    const virtualB = virt(-2, 'dismantlement', 'qixi', [105]);
    const candidates = [cand(handBlack), cand(equipBlack), cand(virtualA, [1]), cand(virtualB, [1])];
    const plans = deriveViewAsPlans(candidates);
    expect(plans).toHaveLength(2);
    expect(plans.map((plan) => [plan.skill, plan.sourceIds, plan.recast])).toEqual([
      ['qixi', [17], false],
      ['qixi', [105], false],
    ]);
    expect(plans[0]?.candidate).toBe(candidates[2]);

    let state = enterViewAs('qixi');
    let status = viewAsStatus(plans, state);
    expect([...status.eligible].sort((a, b) => a - b)).toEqual([17, 105]);
    expect(status.picked.size).toBe(0);
    expect(status.matched).toBeUndefined();
    expect(status.max).toBe(1);

    state = toggleViewAsPick(plans, state, 105);
    status = viewAsStatus(plans, state);
    expect([...status.picked]).toEqual([105]);
    expect([...status.eligible]).toEqual([]); // 单牌技能选一张即满
    expect(status.matched?.candidate.card).toBe(virtualB);
    expect(status.matched?.candidate).toBe(candidates[3]);
    // 已选牌永远可点取消（即使不在 eligible 里）
    state = toggleViewAsPick(plans, state, 105);
    expect(state.pickedIds).toEqual([]);
    expect(viewAsStatus(plans, state).matched).toBeUndefined();
    // 不在计划内的实体 id 点击被忽略（返回原状态，不产生新对象）
    expect(toggleViewAsPick(plans, state, 999)).toBe(state);
  });

  it('装备区源与手牌源同一状态层；不属于当前技能的虚拟候选不串台', () => {
    const wusheng = [cand(virt(-1, 'slash', 'wusheng', [4]), [1]), cand(virt(-2, 'slash', 'wusheng', [5]), [1])];
    const guose = [cand(virt(-3, 'indulgence', 'guose', [6]), [1])];
    const plans = deriveViewAsPlans([...wusheng, ...guose]);
    let state = enterViewAs('wusheng');
    expect([...viewAsStatus(plans, state).eligible].sort()).toEqual([4, 5]);
    state = toggleViewAsPick(plans, state, 6);
    expect(state.pickedIds).toEqual([]); // 国色的源不因武圣模式而可选
    state = toggleViewAsPick(plans, state, 4);
    expect(viewAsStatus(plans, state).matched?.candidate.card.viewAsSkill).toBe('wusheng');
    // 切到另一个可用技能：同一份计划表按新技能重新派生
    const switched = enterViewAs('guose');
    expect([...viewAsStatus(plans, switched).eligible]).toEqual([6]);
    expect(viewAsStatus(plans, switched).matched).toBeUndefined();
    expect([...viewAsSourceUniverse(plans, 'wusheng')].sort()).toEqual([4, 5]);
    expect([...viewAsSourceUniverse(plans, 'guose')]).toEqual([6]);
  });

  it('空候选/未知技能/丈八未装备时无任何计划与可选源；横幅为空串', () => {
    expect(deriveViewAsPlans([])).toEqual([]);
    for (const plans of [[], deriveViewAsPlans([cand(real(1, 'slash'))])]) {
      const state = enterViewAs('qixi');
      const status = viewAsStatus(plans, state);
      expect(status.intents).toEqual([]);
      expect(status.eligible.size).toBe(0);
      expect(status.matched).toBeUndefined();
      expect(status.max).toBe(0);
      expect(viewAsBannerText(plans, state, { selectedTargets: 0, confirmable: false })).toBe('');
      expect(viewAsIntentOptions(plans, state)).toEqual([]);
      expect(toggleViewAsPick(plans, state, 1)).toBe(state);
    }
  });
});

describe('phase43 card-plans · 多牌组合（乱击 / 丈八）：唯一匹配、顺序无关、满额与取消', () => {
  // 乱击：同花色对生成虚拟【万箭齐发】；这里 1/2/3 为同组三张，4 不在任何计划内
  const v12 = virt(-11, 'archery_attack', 'luanji', [1, 2]);
  const v13 = virt(-12, 'archery_attack', 'luanji', [1, 3]);
  const v23 = virt(-13, 'archery_attack', 'luanji', [2, 3]);
  const luanjiCandidates = [cand(real(1, 'slash')), cand(real(2, 'slash')), cand(real(3, 'slash')), cand(real(4, 'slash')), cand(v12), cand(v13), cand(v23)];
  const plans = deriveViewAsPlans(luanjiCandidates);

  it('C(3,2)=3 个引擎候选只派生 3 条计划；第一张只需属于某个可完成计划', () => {
    expect(plans).toHaveLength(3);
    const status = viewAsStatus(plans, enterViewAs('luanji'));
    expect([...status.eligible].sort()).toEqual([1, 2, 3]);
    expect(status.eligible.has(4)).toBe(false);
    expect(status.max).toBe(2);
    // 首张 2：后续只能补 1 或 3（不能补自己/4，也不能超出 2 张）
    const afterTwo = viewAsStatus(plans, { skill: 'luanji', pickedIds: [2] });
    expect([...afterTwo.eligible].sort()).toEqual([1, 3]);
    expect(afterTwo.matched).toBeUndefined();
    expect([...viewAsSourceUniverse(plans, 'luanji')].sort()).toEqual([1, 2, 3]);
  });

  it('选满两张才匹配唯一引擎候选；顺序无关；满额后未选忽略；取消已选立即失效并可改选', () => {
    let state = enterViewAs('luanji');
    state = toggleViewAsPick(plans, state, 2);
    state = toggleViewAsPick(plans, state, 1);
    const matched = viewAsStatus(plans, state).matched;
    expect(matched?.candidate.card).toBe(v12);
    expect(matched?.candidate.card).toBe(luanjiCandidates[4]?.card);
    expect([...matched!.sourceIds].sort()).toEqual([1, 2]);
    // 顺序无关
    expect(viewAsStatus(plans, { skill: 'luanji', pickedIds: [1, 2] }).matched?.candidate.card).toBe(v12);
    // 满额后点未选牌被忽略，不产生第三张/第三个 selected
    expect(toggleViewAsPick(plans, state, 3)).toBe(state);
    // 取消其中一张：预览立即失效，可补另一张
    state = toggleViewAsPick(plans, state, 2);
    expect(state.pickedIds).toEqual([1]);
    expect(viewAsStatus(plans, state).matched).toBeUndefined();
    expect([...viewAsStatus(plans, state).eligible].sort()).toEqual([2, 3]);
    state = toggleViewAsPick(plans, state, 3);
    expect(viewAsStatus(plans, state).matched?.candidate.card).toBe(v13);
    // 点掉第一张 → 空，全部合法源重新可选
    state = toggleViewAsPick(plans, state, 1);
    expect(state.pickedIds).toEqual([3]);
    expect([...viewAsStatus(plans, state).eligible].sort()).toEqual([1, 2]);
    state = toggleViewAsPick(plans, state, 3);
    expect(viewAsStatus(plans, state).matched).toBeUndefined();
    expect([...viewAsStatus(plans, state).eligible].sort()).toEqual([1, 2, 3]);
  });

  it('重复 id 不重复分配、不匹配任何计划；不存在的 id 不污染组合', () => {
    const dup = viewAsStatus(plans, { skill: 'luanji', pickedIds: [1, 1] });
    expect(dup.matched).toBeUndefined();
    expect(dup.eligible.size).toBe(0);
    expect(dup.picked.size).toBe(1);
    const stray = viewAsStatus(plans, { skill: 'luanji', pickedIds: [1, 4] });
    expect(stray.matched).toBeUndefined();
    expect(stray.eligible.size).toBe(0);
    const full = viewAsStatus(plans, { skill: 'luanji', pickedIds: [1, 2, 3] });
    expect(full.matched).toBeUndefined();
    expect(full.eligible.size).toBe(0);
    // 点已选重复态会一次清掉该 id 的所有出现，回到可继续选择的状态
    expect(toggleViewAsPick(plans, { skill: 'luanji', pickedIds: [1, 1, 2] }, 1).pickedIds).toEqual([2]);
  });

  it('丈八蛇矛（无 viewAsSkill 的两张手牌虚拟【杀】）归为 Spear；三张手牌三对全部可由首张推进', () => {
    const s12 = {...virt(-21, 'slash', undefined, [1, 2])} as Card;
    const s13 = {...virt(-22, 'slash', undefined, [1, 3])} as Card;
    const s23 = {...virt(-23, 'slash', undefined, [2, 3])} as Card;
    expect(isSpearVirtualCard(s12)).toBe(true);
    expect(isSpearVirtualCard(virt(-24, 'jink', undefined, [1, 2]))).toBe(false);
    expect(isSpearVirtualCard(virt(-25, 'slash', undefined, [1]))).toBe(false);
    // 真实引擎 Spear 虚拟牌不设 viewAsSkill；设置了的也仍归 Spear
    const plans = deriveViewAsPlans([cand(s12), cand(s13), cand(s23)]);
    expect(plans.map((plan) => plan.skill)).toEqual(['Spear', 'Spear', 'Spear']);
    let state = enterViewAs('Spear');
    expect([...viewAsStatus(plans, state).eligible].sort()).toEqual([1, 2, 3]);
    state = toggleViewAsPick(plans, state, 3);
    expect([...viewAsStatus(plans, state).eligible].sort()).toEqual([1, 2]);
    state = toggleViewAsPick(plans, state, 2);
    expect(viewAsStatus(plans, state).matched?.candidate.card).toBe(s23);
    // 满额点第三张忽略
    expect(toggleViewAsPick(plans, state, 1)).toBe(state);
    // 3 张里有重复 id 的畸形计划不参与匹配
    expect(deriveViewAsPlans([cand({...virt(-26, 'slash', undefined, [4, 4])} as Card)])).toEqual([]);
  });
});

describe('phase43 card-plans · 同源多意图：连环「使用【铁索连环】」vs「重铸」', () => {
  // 引擎为每张梅花手牌各生成 use 与 recast 两枚虚拟牌（同一子牌集合）
  const useA = virt(-31, 'iron_chain', 'lianhuan', [5]);
  const recastA = virt(-32, 'iron_chain', 'lianhuan', [5], { recast: true });
  const useB = virt(-33, 'iron_chain', 'lianhuan', [6]);
  const recastB = virt(-34, 'iron_chain', 'lianhuan', [6], { recast: true });
  const candidates = [cand(useA, [1]), cand(recastA), cand(useB, [1]), cand(recastB)];
  const plans = deriveViewAsPlans(candidates);

  it('两种意图同时存在时不猜：未选意图既无可选源也无匹配；意图按钮两枚都未按下', () => {
    expect(plans).toHaveLength(4);
    expect(plans.map((plan) => [plan.sourceIds[0], plan.recast])).toEqual([[5, false], [5, true], [6, false], [6, true]]);
    const state = enterViewAs('lianhuan');
    const status = viewAsStatus(plans, state);
    expect(status.intents).toEqual(['use', 'recast']);
    expect(status.intentRequired).toBe(true);
    expect(status.intent).toBeUndefined();
    expect(status.eligible.size).toBe(0);
    expect(status.matched).toBeUndefined();
    expect(toggleViewAsPick(plans, state, 5)).toBe(state); // 未选意图点牌无效
    const options = viewAsIntentOptions(plans, state);
    expect(options.map((option) => [option.intent, option.pressed])).toEqual([['use', false], ['recast', false]]);
    expect(options[0]?.label).toContain('使用【铁索连环】');
    expect(options[1]?.label).toContain('重铸【铁索连环】');
    expect(viewAsBannerText(plans, state, { selectedTargets: 0, confirmable: false })).toContain('请先选择意图');
  });

  it('选「使用」后匹配 use 候选（绑定实体子牌 [5]），按钮按下态可辨；点确定走原出牌引用', () => {
    let state = setViewAsIntent(plans, enterViewAs('lianhuan'), 'use');
    let status = viewAsStatus(plans, state);
    expect(status.intentRequired).toBe(false);
    expect(status.intent).toBe('use');
    expect([...status.eligible].sort()).toEqual([5, 6]);
    state = toggleViewAsPick(plans, state, 5);
    status = viewAsStatus(plans, state);
    expect(status.matched?.candidate).toBe(candidates[0]);
    expect(status.matched?.candidate.card).toBe(useA);
    expect(status.matched?.recast).toBe(false);
    expect(status.matched?.sourceIds).toEqual([5]);
    const options = viewAsIntentOptions(plans, state);
    expect(options.map((option) => [option.intent, option.pressed])).toEqual([['use', true], ['recast', false]]);
    const text = viewAsBannerText(plans, state, { selectedTargets: 0, confirmable: true });
    expect(text).toContain('将作为【铁索连环】使用（连环）');
    expect(text).not.toContain('将重铸');
  });

  it('选「重铸」后同一张梅花牌匹配 recast 候选；横幅改为重铸预览；实际提交的是带 recast 的引擎候选', () => {
    let state = setViewAsIntent(plans, enterViewAs('lianhuan'), 'recast');
    expect([...viewAsStatus(plans, state).eligible].sort()).toEqual([5, 6]);
    state = toggleViewAsPick(plans, state, 6);
    const status = viewAsStatus(plans, state);
    expect(status.matched?.candidate).toBe(candidates[3]);
    expect(status.matched?.candidate.card).toBe(recastB);
    expect(status.matched?.candidate.card.recast).toBe(true);
    expect(status.matched?.sourceIds).toEqual([6]);
    const options = viewAsIntentOptions(plans, state);
    expect(options.map((option) => [option.intent, option.pressed])).toEqual([['use', false], ['recast', true]]);
    const text = viewAsBannerText(plans, state, { selectedTargets: 0, confirmable: true });
    expect(text).toContain('将重铸【铁索连环】');
    expect(text).toContain('弃置已选 1 张牌并摸一张牌');
    // 重铸不带目标：confirmable 由 canConfirmPlay 对 targets=[] 给出 true；候选的 targets 为空
    expect(status.matched?.candidate.targets).toEqual([]);
  });

  it('已选一张后改换意图：同一实体仍合法则保留已选并改为匹配另一枚候选；非法意图被忽略', () => {
    let state = setViewAsIntent(plans, enterViewAs('lianhuan'), 'use');
    state = toggleViewAsPick(plans, state, 5);
    expect(viewAsStatus(plans, state).matched?.candidate.card).toBe(useA);
    state = setViewAsIntent(plans, state, 'recast');
    expect(state.pickedIds).toEqual([5]);
    expect(viewAsStatus(plans, state).matched?.candidate.card).toBe(recastA);
    expect(viewAsStatus(plans, state).matched?.recast).toBe(true);
    expect(setViewAsIntent(plans, state, 'recast')).toBe(state);
    // 单意图技能不接受意图按钮/非法值
    const single = deriveViewAsPlans([cand(virt(-41, 'slash', 'wusheng', [4]), [1])]);
    expect(viewAsIntentOptions(single, enterViewAs('wusheng'))).toEqual([]);
    expect(viewAsStatus(single, enterViewAs('wusheng')).intent).toBe('use');
    expect(viewAsStatus(single, { skill: 'wusheng', pickedIds: [], intent: 'recast' }).intent).toBe('use');
    expect(setViewAsIntent(single, enterViewAs('wusheng'), 'recast')).toEqual(enterViewAs('wusheng'));
  });

  it('切换意图时清掉在新意图下不可能用到的已选牌；重铸候选单独存在时自动确定唯一意图', () => {
    const onlyUse7 = virt(-51, 'iron_chain', 'lianhuan', [7]);
    const recast7 = virt(-52, 'iron_chain', 'lianhuan', [7], { recast: true });
    const recast8 = virt(-53, 'iron_chain', 'lianhuan', [8], { recast: true });
    // 构造非对称引擎形状（只为验证通用清理规则）：实体 8 只有重铸候选
    const mixed = deriveViewAsPlans([cand(onlyUse7), cand(recast7), cand(recast8)]);
    let state = setViewAsIntent(mixed, enterViewAs('lianhuan'), 'use');
    expect([...viewAsStatus(mixed, state).eligible]).toEqual([7]);
    state = toggleViewAsPick(mixed, state, 7);
    expect(state.pickedIds).toEqual([7]);
    state = setViewAsIntent(mixed, state, 'recast');
    expect(state.pickedIds).toEqual([7]); // 7 两种意图都有 → 保留
    // 重选到只属于 recast 的 8（先取消 7）
    state = toggleViewAsPick(mixed, state, 7);
    state = toggleViewAsPick(mixed, state, 8);
    expect(viewAsStatus(mixed, state).matched?.candidate.card).toBe(recast8);
    // 改回 use：8 在 use 下不存在 → 被清掉，不会带着无效 id 匹配
    state = setViewAsIntent(mixed, state, 'use');
    expect(state.pickedIds).toEqual([]);
    expect(viewAsStatus(mixed, state).matched).toBeUndefined();

    const onlyRecast = deriveViewAsPlans([cand(recast7)]);
    const auto = viewAsStatus(onlyRecast, enterViewAs('lianhuan'));
    expect(auto.intents).toEqual(['recast']);
    expect(auto.intentRequired).toBe(false);
    expect(auto.intent).toBe('recast');
    expect(viewAsIntentOptions(onlyRecast, enterViewAs('lianhuan'))).toEqual([]);
  });
});

describe('phase43 card-plans · 横幅预览与目标状态（纯文案）', () => {
  const plans = deriveViewAsPlans([cand(virt(-61, 'dismantlement', 'qixi', [17]), [1])]);
  it('0 张提示原位选牌；1 张给出单枚结果预览与技能名；不出现虚拟牌 id/额外节点概念', () => {
    const zero = viewAsBannerText(plans, enterViewAs('qixi'), { selectedTargets: 0, confirmable: false });
    expect(zero).toContain('【奇袭】');
    expect(zero).toContain('请选择 1 张牌当作【过河拆桥】使用');
    expect(zero).toContain('已选 0/1');
    expect(zero).toContain('Esc');
    const ready = viewAsBannerText(plans, { skill: 'qixi', pickedIds: [17] }, { selectedTargets: 0, confirmable: false });
    expect(ready).toContain('将作为【过河拆桥】使用（奇袭）');
    expect(ready).toContain('已选 1/1');
    expect(ready).toContain('请点击目标角色');
    const target = viewAsBannerText(plans, { skill: 'qixi', pickedIds: [17] }, { selectedTargets: 1, confirmable: true });
    expect(target).toContain('将作为【过河拆桥】使用（奇袭）');
    expect(target).toContain('右键确认或点击确定');
    expect(target).not.toContain('请点击目标角色');
    // 选了目标但还没满足（多目标牌）不能确认时提示补全，不误报就绪
    const more = viewAsBannerText(plans, { skill: 'qixi', pickedIds: [17] }, { selectedTargets: 1, confirmable: false });
    expect(more).toContain('请补全目标');
    expect(more).not.toContain('可右键确认');
    // 选中的实体被取消后回到 0 张提示
    const cleared = viewAsBannerText(plans, toggleViewAsPick(plans, { skill: 'qixi', pickedIds: [17] }, 17), {
      selectedTargets: 0,
      confirmable: false,
    });
    expect(cleared).toBe(zero);
  });
});

describe('phase43 card-plans · 单牌即选规则与例外（instantSubmit）', () => {
  const me = { seat: 0 } as UiRequest['player'];
  const card = real(1, 'slash');
  const sel = (reason: string, min: number, max: number, forced = false): UiRequest => ({
    kind: 'select-cards',
    player: me,
    req: { reason, candidates: [card], min, max, ...(forced ? { forced: true } : {}) },
  });
  const disc = (extra: Partial<Extract<UiRequest, { kind: 'discard' }>['req']>): UiRequest => ({
    kind: 'discard',
    player: me,
    req: { count: 1, candidates: [card], ...extra },
  });

  it('主动成本/选牌 select-cards min===1 && max===1 即点即交（强袭/青囊/直谏/悲歌/离间/流离/天香/奇变/放权/黄天/火计弃牌…）', () => {
    for (const reason of ['qiangxi', 'qingnang', 'zhijian', 'beige', 'lijian', 'liuli', 'tianxiang', 'qiaobian', 'fangquan', 'huangtian', 'huoji', 'shensu']) {
      expect(instantSubmit(sel(reason, 1, 1))).toBe(true);
    }
  });

  it('例外保留「已选→确定」：拼点（普通/forced）、火攻展示手牌（forced）', () => {
    expect(instantSubmit(sel('pindian', 1, 1, false))).toBe(false);
    expect(instantSubmit(sel('pindian', 1, 1, true))).toBe(false);
    expect(instantSubmit(sel('huoji-reveal', 1, 1, true))).toBe(false);
  });

  it('多牌/可变张数主动技继续 toggle+确认：制衡 1–n、仁德、结姻 2、好施 n（forced）、缔盟 x', () => {
    expect(instantSubmit(sel('zhiheng', 1, 5))).toBe(false);
    expect(instantSubmit(sel('rende', 1, 3))).toBe(false);
    expect(instantSubmit(sel('jieyin', 2, 2))).toBe(false);
    expect(instantSubmit(sel('haoshi', 3, 3, true))).toBe(false);
    expect(instantSubmit(sel('dimeng', 2, 2))).toBe(false);
    expect(instantSubmit(sel('zhiheng', 2, 2))).toBe(false);
  });

  it('响应/转化选源 discard purpose=viewAs count===1 即点即交（武圣/龙胆/倾国/急救/看破）；丈八响应 2 张、普弃 1 张、贯石斧/好施/拼点等仍要确定', () => {
    for (const reason of ['wusheng', 'longdan', 'qingguo', 'jijiu', 'kanpo']) {
      expect(instantSubmit(disc({ reason, purpose: 'viewAs', count: 1, allowCancel: true }))).toBe(true);
    }
    expect(instantSubmit(disc({ reason: 'Spear', purpose: 'viewAs', count: 2, allowCancel: true }))).toBe(false);
    expect(instantSubmit(disc({ reason: 'Axe', count: 2 }))).toBe(false);
    expect(instantSubmit(disc({ reason: 'shensu', count: 1 }))).toBe(false);
    expect(instantSubmit(disc({ count: 1 }))).toBe(false); // 普通弃牌 1 张不自动提交
  });

  it('非选牌/弃牌询问不触发单牌即选：出牌 ViewAs 仍走模式+确认，普通出牌/响应牌/选人/无询问为 false', () => {
    expect(instantSubmit(undefined)).toBe(false);
    expect(instantSubmit({ kind: 'use-card', player: me, req: { candidates: [cand(virt(-1, 'slash', 'wusheng', [1]))] } })).toBe(false);
    expect(instantSubmit({ kind: 'card', player: me, req: { pattern: 'jink', prompt: '', candidates: [card], method: 'response' } })).toBe(false);
    expect(instantSubmit({ kind: 'player-chosen', player: me, candidates: [], reason: 'tuxi' })).toBe(false);
    expect(instantSubmit({ kind: 'players-chosen', player: me, candidates: [], min: 1, max: 2, reason: 'tuxi' })).toBe(false);
  });
});
