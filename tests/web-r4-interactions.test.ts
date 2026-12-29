import { describe, expect, it } from 'vitest';
import { AiAgent } from '../src/ai/ai-agent';
import { CardType, EquipSlot, Phase, Place, Player, Room, Suit, buildStandardDeck } from '../src/engine';
import type { Card, CardCandidate, Player as PlayerType } from '../src/engine';
import { playAnswer } from '../src/web/answer';
import { equipmentTooltip } from '../src/web/info';
import {
  armWeapon,
  buildSkillButtons,
  canArmWeapon,
  firstViewAsCandidate,
  isSpearVirtualCard,
  idleWeaponMode,
  judgeTapAttrs,
  JUDGE_TAP_CLASS,
  JUDGE_TAP_ORIENTATION,
  spearCandidates,
  toggleWeaponPick,
  weaponBannerText,
  weaponCandidateForPick,
} from '../src/web/r4-interactions';
import { recorder } from './helpers';
import type { WeaponModeState } from '../src/web/r4-interactions';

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
    expect(enabled[0]).toMatchObject({ skill: 'longdan', action: 'viewAs', enabled: true });
    expect(enabled[0]?.reason).toContain('1 个');
    expect(firstViewAsCandidate('longdan', playable)).toBe(virtualSlash);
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

describe('R4 丈八蛇矛待选牌（真实引擎候选）', () => {
  const human = (): { equips: Map<string, Card> } => ({ equips: new Map([['weapon', { objectName: 'Spear' } as Card]]) });
  const spearSlash = (first: number, second: number, id = -10, subOrder: 'same' | 'reversed' = 'same'): Card =>
    virtual(id, 'Spear', subOrder === 'same' ? [first, second] : [second, first]);
  const playable = [cand(plain(1)), cand(plain(2)), cand(plain(3)), cand(spearSlash(1, 2)), cand(spearSlash(1, 3), [])];

  it('只有装备丈八蛇矛且引擎给出 Spear 候选的普通出牌询问才能进入待选', () => {
    expect(canArmWeapon(human() as never, useReq(), playable)).toBe(true);
    expect(canArmWeapon({ equips: new Map([['weapon', { objectName: 'Axe' } as Card]]) } as never, useReq(), playable)).toBe(false);
    expect(canArmWeapon(human() as never, undefined, playable)).toBe(false);
    const bladeReq = { kind: 'use-card', player: {} as PlayerType, req: { candidates: [], purpose: 'blade' } } as Parameters<typeof canArmWeapon>[1];
    expect(canArmWeapon(human() as never, bladeReq, playable)).toBe(false);
    expect(canArmWeapon(human() as never, useReq(), [cand(plain(1))])).toBe(false);
    expect(spearCandidates(playable).map((c) => c.id)).toEqual([-10, -10]);
    expect(idleWeaponMode).toBeNull();
  });

  it('点选手牌：最多 2 张，再点取消重选；1 张不匹配引擎候选、不能确认', () => {
    let state: WeaponModeState | null = armWeapon();
    expect(state).toEqual({ weapon: 'Spear', pickedIds: [] });
    state = toggleWeaponPick(state, [1, 2, 3], 1);
    expect(state?.pickedIds).toEqual([1]);
    expect(weaponCandidateForPick(playable, state)).toBeUndefined();
    expect(weaponBannerText(state, undefined, 0, false)).toContain('已选 1/2');
    expect(weaponBannerText(state, undefined, 0, false)).toContain('只选 1 张不能确认');
    state = toggleWeaponPick(state, [1, 2, 3], 1);
    expect(state?.pickedIds).toEqual([]);
    state = toggleWeaponPick(state, [1, 2, 3], 99);
    expect(state?.pickedIds).toEqual([]);
    state = toggleWeaponPick(toggleWeaponPick(state, [1, 2, 3], 1), [1, 2, 3], 2);
    expect(state?.pickedIds).toEqual([1, 2]);
    const full = toggleWeaponPick(state, [1, 2, 3], 3);
    expect(full?.pickedIds).toEqual([1, 2]);
    const matched = weaponCandidateForPick(playable, full);
    expect(matched?.card.viewAsSkill).toBe('Spear');
    expect([...(matched?.card.subcards ?? [])].sort()).toEqual([1, 2]);
    expect(matched?.card.id).toBe(-10);
    expect(playable).toContain(matched);
  });

  it('子牌顺序无关；取消重选到另一组匹配另一候选；提示区分需目标/可确认', () => {
    const reversed = weaponCandidateForPick(playable, { weapon: 'Spear', pickedIds: [2, 1] });
    expect(reversed?.card.id).toBe(-10);
    const other = weaponCandidateForPick(playable, { weapon: 'Spear', pickedIds: [1, 3] });
    expect(other?.card).toBe(playable[4]?.card);
    expect(weaponCandidateForPick(playable, { weapon: 'Spear', pickedIds: [2, 3] })).toBeUndefined();
    expect(weaponBannerText(armWeapon(), undefined, 0, false)).toContain('请选择 2 张手牌当【杀】使用');
    expect(weaponBannerText({ weapon: 'Spear', pickedIds: [1, 2] }, playable[3], 0, false)).toContain('请点击目标角色');
    expect(weaponBannerText({ weapon: 'Spear', pickedIds: [1, 2] }, playable[3], 1, true)).toContain('右键确认或点击确定');
  });

  it('真实引擎：装备丈八蛇矛 + 两张手牌 → usableCardsOf 给出 viewAsSkill=Spear 虚拟【杀】，待选匹配并可由 playAnswer 提交', () => {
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
    let state: WeaponModeState | null = armWeapon();
    state = toggleWeaponPick(state, a.hand.map((c) => c.id), hand[0]!.id);
    expect(weaponCandidateForPick(engineCandidates, state)).toBeUndefined();
    state = toggleWeaponPick(state, a.hand.map((c) => c.id), hand[1]!.id);
    const matched = weaponCandidateForPick(engineCandidates, state);
    expect(matched).toBe(realSpears[0]);
    expect(matched?.card.viewAsSkill).toBeUndefined();
    expect(matched?.card.objectName).toBe('slash');
    expect([...(matched?.card.subcards ?? [])].sort()).toEqual(hand.map((c) => c.id).sort());
    expect(matched?.targets.map((t) => t.seat)).toContain(b.seat);
    const selection = { card: matched!.card, targets: [b] };
    const answer = playAnswer(matched, selection);
    expect(answer?.card).toBe(matched?.card);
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
