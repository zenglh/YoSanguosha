import { describe, expect, it } from 'vitest';
import { AiAgent } from '../src/ai/ai-agent';
import { CardType, EquipSlot, Phase, Place, Player, Room, Suit, buildStandardDeck } from '../src/engine';
import type { Card, CardCandidate, Player as PlayerType } from '../src/engine';
import { playAnswer } from '../src/web/answer';
import { equipmentTooltip } from '../src/web/info';
import {
  buildSkillButtons,
  canArmWeapon,
  isSpearVirtualCard,
  judgeTapAttrs,
  JUDGE_TAP_CLASS,
  JUDGE_TAP_ORIENTATION,
  spearCandidates,
} from '../src/web/r4-interactions';
import {
  deriveViewAsPlans,
  enterViewAs,
  toggleViewAsPick,
  viewAsBannerText,
  viewAsStatus,
} from '../src/web/card-plans';
import { recorder } from './helpers';

/** R4 Web 交互纯逻辑 + 真实引擎 Spear 候选匹配（node 环境，无 DOM） */

const plain = (id: number, objectName = 'slash'): Card =>
  ({ id, objectName, suit: Suit.Spade, number: 7, type: CardType.Basic }) as Card;
const virtual = (id: number, viewAsSkill: string, subcards: number[], objectName = 'slash'): Card =>
  ({ id, objectName, suit: Suit.Spade, number: 7, type: CardType.Basic, viewAsSkill, subcards }) as Card;
const cand = (card: Card, targets: PlayerType[] = []): CardCandidate => ({ card, targets });
const useReq = (activeSkills: string[] = []): Parameters<typeof buildSkillButtons>[1] =>
  ({ kind: 'use-card', player: {} as PlayerType, req: { candidates: [], activeSkills: activeSkills.map((skill) => ({ skill })) } }) as Parameters<typeof buildSkillButtons>[1];

describe('R4 技能按钮（手牌左侧）', () => {
  it('赵云【龙胆】无候选时置灰并给出原因；存在引擎 viewAs 候选时可用且指向真实候选', () => {
    const zhaoyun = { generalId: 'zhaoyun', isLord: false };
    const disabled = buildSkillButtons(zhaoyun, useReq(), []);
    expect(disabled).toHaveLength(1);
    expect(disabled[0]).toMatchObject({ skill: 'longdan', label: '龙胆', action: 'disabled', enabled: false });
    expect(disabled[0]?.description).toContain('【杀】当【闪】');
    expect(disabled[0]?.reason).toContain('当前没有可转化的牌');

    const virtualSlash = virtual(-10, 'longdan', [3]);
    const playable = [cand(plain(1)), cand(virtualSlash)];
    const enabled = buildSkillButtons(zhaoyun, useReq(), playable);
    expect(enabled[0]).toMatchObject({ skill: 'longdan', action: 'viewAs', enabled: true, pressed: false });
    // phase43：不再描述「选择 N 个候选之一」或替玩家取第一张；入口只进入原位选牌模式
    expect(enabled[0]?.reason).toContain('进入【龙胆】模式');
    expect(enabled[0]?.reason).toContain('原位选择');
    const pressed = buildSkillButtons(zhaoyun, useReq(), playable, 'longdan');
    expect(pressed[0]).toMatchObject({ skill: 'longdan', action: 'viewAs', pressed: true });
    expect(pressed[0]?.reason).toContain('模式进行中');
    expect(pressed[0]?.reason).toContain('退出');
  });

  it('引擎 SkillInvoke 询问时可点击确认；被动/触发技能不在时机时置灰', () => {
    const caocao = { generalId: 'caocao', isLord: false };
    const passive = buildSkillButtons(caocao, useReq(), []);
    expect(passive).toEqual([expect.objectContaining({ skill: 'jianxiong', action: 'disabled', enabled: false })]);
    expect(passive[0]?.reason).toContain('被动/触发技能');
    const invokeReq = { kind: 'skill-invoke', player: {} as PlayerType, skill: 'jianxiong' } as Parameters<typeof buildSkillButtons>[1];
    const invoke = buildSkillButtons(caocao, invokeReq, []);
    expect(invoke[0]).toMatchObject({ skill: 'jianxiong', action: 'invoke', enabled: true });
  });

  it('主动技能沿用 request.activeSkills 通道；主公技仅主公显示', () => {
    const sunquan = { generalId: 'sunquan', isLord: false };
    const noTrigger = buildSkillButtons(sunquan, useReq(), []);
    expect(noTrigger.map((b) => b.skill)).toEqual(['zhiheng']);
    expect(noTrigger[0]).toMatchObject({ action: 'disabled', enabled: false });
    const active = buildSkillButtons(sunquan, useReq(['zhiheng']), []);
    expect(active[0]).toMatchObject({ skill: 'zhiheng', action: 'active', enabled: true });
    expect(buildSkillButtons({ generalId: 'sunquan', isLord: true }, useReq(), []).map((b) => b.skill)).toEqual(['zhiheng', 'jiuyuan']);
  });
});

describe('R4 丈八蛇矛 → phase43 统一原位计划（真实引擎候选）', () => {
  const human = (): { equips: Map<string, Card> } => ({ equips: new Map([['weapon', { objectName: 'Spear' } as Card]]) });
  // 引擎真实 spearPairs 不设 viewAsSkill：这里同样不设，由 id<0 + slash + 两张子牌归为 Spear
  const spearSlash = (first: number, second: number, id = -10, subOrder: 'same' | 'reversed' = 'same'): Card =>
    ({ ...virtual(id, '', subOrder === 'same' ? [first, second] : [second, first]), viewAsSkill: undefined });
  const playable = [cand(plain(1)), cand(plain(2)), cand(plain(3)), cand(spearSlash(1, 2)), cand(spearSlash(1, 3), [])];
  const plans = deriveViewAsPlans(playable);

  it('只有装备丈八蛇矛且引擎给出 Spear 候选的出牌询问才能点武器进入模式；追刀/借刀窗口有 Spear 候选也走同一模式', () => {
    expect(canArmWeapon(human() as never, useReq(), playable)).toBe(true);
    expect(canArmWeapon({ equips: new Map([['weapon', { objectName: 'Axe' } as Card]]) } as never, useReq(), playable)).toBe(false);
    expect(canArmWeapon(human() as never, undefined, playable)).toBe(false);
    const bladeReq = { kind: 'use-card', player: {} as PlayerType, req: { candidates: [], purpose: 'blade' } } as Parameters<typeof canArmWeapon>[1];
    // phase43：虚拟候选不再克隆进手牌，purpose 窗口若引擎给了 Spear 候选，必须能从武器进入同一原位模式
    expect(canArmWeapon(human() as never, bladeReq, playable)).toBe(true);
    expect(canArmWeapon(human() as never, bladeReq, [cand(plain(1))])).toBe(false);
    // 非 use-card（响应求杀 discard viewAs / 成本选牌）不从此入口进入
    const discardReq = { kind: 'discard', player: {} as PlayerType, req: { count: 2, candidates: [], reason: 'Spear', purpose: 'viewAs' } } as Parameters<typeof canArmWeapon>[1];
    expect(canArmWeapon(human() as never, discardReq, playable)).toBe(false);
    expect(spearCandidates(playable).map((c) => c.id)).toEqual([-10, -10]);
    expect(plans).toHaveLength(2);
    expect(plans.every((plan) => plan.skill === 'Spear' && plan.recast === false)).toBe(true);
  });

  it('点选手牌：最多 2 张，再点取消重选；1 张不匹配引擎候选、不能确认；未 armed 时无任何虚拟节点来源', () => {
    let state = enterViewAs('Spear');
    expect(state).toEqual({ skill: 'Spear', pickedIds: [] });
    let status = viewAsStatus(plans, state);
    expect([...status.eligible].sort()).toEqual([1, 2, 3]);
    expect(status.matched).toBeUndefined();
    state = toggleViewAsPick(plans, state, 1);
    expect(state.pickedIds).toEqual([1]);
    status = viewAsStatus(plans, state);
    expect(status.matched).toBeUndefined();
    // 首张之后只允许可与之配对完成计划的牌（1+2、1+3；不含 1 自己、不含不在任何计划里的 99）
    expect([...status.eligible].sort()).toEqual([2, 3]);
    expect(toggleViewAsPick(plans, state, 99)).toBe(state);
    expect(viewAsBannerText(plans, state, { selectedTargets: 0, confirmable: false })).toContain('已选 1/2');
    expect(viewAsBannerText(plans, state, { selectedTargets: 0, confirmable: false })).toContain('只选 1 张不能确认');
    state = toggleViewAsPick(plans, state, 1);
    expect(state.pickedIds).toEqual([]);
    state = toggleViewAsPick(plans, toggleViewAsPick(plans, state, 1), 2);
    expect(state.pickedIds).toEqual([1, 2]);
    const full = toggleViewAsPick(plans, state, 3);
    expect(full).toBe(state); // 满额后点未选牌忽略（先取消再重选）
    const matched = viewAsStatus(plans, full).matched;
    expect(matched?.candidate.card.viewAsSkill).toBeUndefined();
    expect(matched?.candidate.card.id).toBe(-10);
    expect(matched?.sourceIds).toEqual([1, 2]);
    expect(playable).toContain(matched?.candidate);
  });

  it('子牌顺序无关；取消重选到另一组匹配另一候选；横幅给出单枚结果预览与目标/确认指引', () => {
    const reversed = viewAsStatus(plans, { skill: 'Spear', pickedIds: [2, 1] }).matched;
    expect(reversed?.candidate.card.id).toBe(-10);
    const other = viewAsStatus(plans, { skill: 'Spear', pickedIds: [1, 3] }).matched;
    expect(other?.candidate).toBe(playable[4]);
    expect(viewAsStatus(plans, { skill: 'Spear', pickedIds: [2, 3] }).matched).toBeUndefined();
    const zero = viewAsBannerText(plans, enterViewAs('Spear'), { selectedTargets: 0, confirmable: false });
    expect(zero).toContain('请选择 2 张牌当作【杀】使用');
    expect(zero).toContain('已选 0/2');
    expect(zero).toContain('丈八蛇矛');
    const partial = viewAsBannerText(plans, { skill: 'Spear', pickedIds: [1] }, { selectedTargets: 0, confirmable: false });
    expect(partial).toContain('已选 1/2');
    expect(partial).toContain('只选 1 张不能确认');
    const readyNoTarget = viewAsBannerText(plans, { skill: 'Spear', pickedIds: [1, 2] }, { selectedTargets: 0, confirmable: false });
    expect(readyNoTarget).toContain('将作为【杀】使用（丈八蛇矛）');
    expect(readyNoTarget).toContain('请点击目标角色');
    const ready = viewAsBannerText(plans, { skill: 'Spear', pickedIds: [1, 2] }, { selectedTargets: 1, confirmable: true });
    expect(ready).toContain('右键确认或点击确定');
  });

  it('真实引擎：装备丈八蛇矛 + 两张手牌 → usableCardsOf 给出 Spear 虚拟【杀】，原位 toggle 匹配并由 playAnswer 提交', () => {
    const room = new Room({ seed: 1, presenter: recorder() });
    const a = room.addPlayer(new Player(0, 0, 'A', 4, new AiAgent()));
    const b = room.addPlayer(new Player(1, 1, 'B', 4, new AiAgent()));
    expect(Phase.Play).toBe('play');
    a.phase = Phase.Play;
    b.phase = Phase.Play;
    room.setDrawPile(buildStandardDeck(room, 40));
    const spear = room.createCard('Spear', Suit.Spade, 7, CardType.Equip);
    a.equip(spear, EquipSlot.Weapon);
    room.setCardMapping(spear.id, a, Place.Equip);
    const hand: Card[] = [];
    for (const name of ['peach', 'jink']) {
      const card = room.createCard(name, Suit.Heart, 5, CardType.Basic);
      a.addCard(card, Place.Hand);
      room.setCardMapping(card.id, a, Place.Hand);
      hand.push(card);
    }
    const engineCandidates = room.usableCardsOf(a);
    const realSpears = engineCandidates.filter((each) => isSpearVirtualCard(each.card));
    expect(realSpears).toHaveLength(1);
    expect(realSpears[0]?.card.viewAsSkill).toBeUndefined();
    expect(realSpears[0]?.card.id).toBeLessThan(0);
    expect(realSpears[0]?.card.subcards).toHaveLength(2);
    const realPlans = deriveViewAsPlans(engineCandidates);
    expect(realPlans).toHaveLength(1);
    expect(realPlans[0]?.skill).toBe('Spear');
    let state = enterViewAs('Spear');
    state = toggleViewAsPick(realPlans, state, hand[0]!.id);
    expect(viewAsStatus(realPlans, state).matched).toBeUndefined();
    expect(viewAsStatus(realPlans, state).eligible.has(hand[1]!.id)).toBe(true);
    state = toggleViewAsPick(realPlans, state, hand[1]!.id);
    const matched = viewAsStatus(realPlans, state).matched;
    expect(matched?.candidate).toBe(realSpears[0]);
    expect(matched?.candidate.card.viewAsSkill).toBeUndefined();
    expect(matched?.candidate.card.objectName).toBe('slash');
    expect([...(matched?.candidate.card.subcards ?? [])].sort()).toEqual(hand.map((c) => c.id).sort());
    expect(matched?.candidate.targets.map((t) => t.seat)).toContain(b.seat);
    const selection = { card: matched!.candidate.card, targets: [b] };
    const answer = playAnswer(matched!.candidate, selection);
    expect(answer?.card).toBe(realSpears[0]?.card);
    expect(answer?.card && isSpearVirtualCard(answer.card)).toBe(true);
    expect(answer?.card.subcards).toHaveLength(2);
    expect(answer?.targets.map((t) => t.seat)).toEqual([b.seat]);
  });
});

describe('R4 判定牌横置 class / 装备主动提示', () => {
  it('判定牌使用 judge-tapped / tapped-90 标记（CSS 负责旋转 90° 横向平铺）', () => {
    expect(judgeTapAttrs()).toEqual({ className: JUDGE_TAP_CLASS, orientation: JUDGE_TAP_ORIENTATION });
    expect(JUDGE_TAP_CLASS).toBe('judge-tapped');
    expect(JUDGE_TAP_ORIENTATION).toBe('tapped-90');
  });

  it('丈八蛇矛 tooltip 在真实牌面说明外增加主动使用说明', () => {
    const spear = equipmentTooltip('Spear');
    expect(spear.title).toBe('丈八蛇矛');
    expect(spear.subtitle).toContain('武器');
    expect(spear.sections.map((s) => s.heading)).toContain('主动使用');
    expect(spear.sections.find((s) => s.heading === '主动使用')?.text).toContain('2 张手牌当【杀】使用');
    expect(equipmentTooltip('Axe').sections.map((s) => s.heading)).not.toContain('主动使用');
  });
});
