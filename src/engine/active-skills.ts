import { moveCardsAtomic, obtainCard } from './card-moves';
import { equipOf } from './equipment';
import { defineSkill } from './event';
import type { TriggerSkill } from './event';
import type { Player } from './player';
import { Notify } from './presenter';
import type { Room } from './room';
import { CardType, DamageNature, EquipSlot, Frequency, MoveReason, Phase, Place, Suit } from './types';
import type { Card } from './types';

/**
 * 出牌阶段非牌主动技能（M2 批次 5，旧经典 Chibi 2011 口径）。
 *
 * 统一走 `TriggerSkill.active`：`canInvoke` 答「此刻能不能点这个按钮」（每阶段次数、成本与
 * 合法目标），`invoke` 自己完成全部询问与结算。规则口径见
 * `docs/decisions/20261229-M2技能批次5-出牌阶段主动技.md`。
 *
 * **取消不扣成本**：所有选牌/选目标/成本选择都在结算之前完成；任一步返回 `null`（人类取消
 * 或超时）就直接返回，不写历史、不弃牌、不失去体力。只有全部选定后才一次性结算成本与效果。
 */

const othersAlive = (room: Room, owner: Player): Player[] =>
  room.players.filter((player) => player.alive && player !== owner);

/** 制衡：出牌阶段限一次，弃任意数量（至少 1）的手牌与装备区牌，然后摸等量牌（经典无上限）。 */
function zhiheng(owner: Player): TriggerSkill {
  return defineSkill({
    name: 'zhiheng',
    events: [],
    frequency: Frequency.NotFrequent,
    triggerable: () => [],
    active: {
      canInvoke: (_room, player) =>
        player === owner && owner.alive && owner.phase === Phase.Play &&
        !owner.hasUsed('zhiheng') && owner.hand.length + owner.equips.size >= 1,
      invoke: async (room) => {
        if (owner.hasUsed('zhiheng')) return;
        const candidates = [...owner.hand, ...owner.equips.values()];
        if (!candidates.length) return;
        const chosen = await room.askForCards(owner, {
          reason: 'zhiheng',
          candidates,
          min: 1,
          max: candidates.length,
          purpose: 'cost',
        });
        if (!chosen || chosen.length === 0) return;
        owner.addHistory('zhiheng');
        await room.notify(Notify.SkillUsed, { player: owner, skill: 'zhiheng', detail: { count: chosen.length } });
        await room.discardCards(owner, chosen, {
          reason: MoveReason.Discard,
          playerId: owner.name,
          skillName: 'zhiheng',
        });
        if (owner.alive) await room.drawCards(owner, chosen.length);
      },
    },
  });
}

/** 苦肉：出牌阶段可多次，每次失去 1 点体力（非伤害），完整结算濒死/死亡后仍存活才摸两张。 */
function kurou(owner: Player): TriggerSkill {
  return defineSkill({
    name: 'kurou',
    events: [],
    frequency: Frequency.NotFrequent,
    triggerable: () => [],
    active: {
      canInvoke: (_room, player) => player === owner && owner.alive && owner.phase === Phase.Play,
      invoke: async (room) => {
        if (!owner.alive) return;
        owner.addHistory('kurou');
        await room.notify(Notify.SkillUsed, { player: owner, skill: 'kurou', detail: {} });
        await room.loseHp(owner, 1);
        if (owner.alive) await room.drawCards(owner, 2);
      },
    },
  });
}

/** 反间：出牌阶段限一次，有手牌且有其他存活角色。目标选花色，周瑜随机给出一张手牌并公开亮出，花色不同则 1 点伤害。 */
function fanjian(owner: Player): TriggerSkill {
  return defineSkill({
    name: 'fanjian',
    events: [],
    frequency: Frequency.NotFrequent,
    triggerable: () => [],
    active: {
      canInvoke: (room, player) =>
        player === owner && owner.alive && owner.phase === Phase.Play &&
        !owner.hasUsed('fanjian') && owner.hand.length >= 1 && othersAlive(room, owner).length > 0,
      invoke: async (room) => {
        if (owner.hasUsed('fanjian') || owner.hand.length === 0) return;
        const candidates = othersAlive(room, owner);
        if (!candidates.length) return;
        const target = await room.askForPlayerChosen(owner, candidates, 'fanjian');
        if (!target || !target.alive) return;
        owner.addHistory('fanjian');
        await room.notify(Notify.SkillUsed, { player: owner, skill: 'fanjian', detail: { phase: 'invoke', target } });
        // 随机手牌走 room.rng（确定性）；取牌在目标选花色之前，与 Chibi FanjianCard 一致
        const card = room.rng.pick(owner.hand);
        if (!card) return;
        const suit = await room.askForChoice(target, {
          skill: 'fanjian',
          choices: [Suit.Spade, Suit.Heart, Suit.Club, Suit.Diamond],
          data: { from: owner },
        });
        await obtainCard(room, target, card, {
          reason: MoveReason.Give,
          playerId: owner.name,
          skillName: 'fanjian',
        });
        // 公开亮出（物理花色：Chibi 比较的是 card->getSuit()，不做红颜等有效花色滤镜）
        await room.notify(Notify.CardsRevealed, { cards: [card], player: target, from: owner, reason: 'fanjian' });
        const match = card.suit === suit;
        await room.notify(Notify.SkillUsed, {
          player: owner,
          skill: 'fanjian',
          detail: { phase: 'result', target, card, suit: card.suit, chosen: suit, match },
        });
        if (!match && target.alive) {
          await room.damage({ from: owner, to: target, damage: 1, nature: DamageNature.Normal, chain: false });
        }
      },
    },
  });
}

const jieyinTargets = (room: Room, owner: Player): Player[] =>
  othersAlive(room, owner).filter((player) => player.gender === 'male' && player.isWounded());

/** 结姻：出牌阶段限一次，弃两张手牌并选一名已受伤的其他男性角色，双方各回复 1 点体力（各自封顶）。 */
function jieyin(owner: Player): TriggerSkill {
  return defineSkill({
    name: 'jieyin',
    events: [],
    frequency: Frequency.NotFrequent,
    triggerable: () => [],
    active: {
      canInvoke: (room, player) =>
        player === owner && owner.alive && owner.phase === Phase.Play &&
        !owner.hasUsed('jieyin') && owner.hand.length >= 2 && jieyinTargets(room, owner).length > 0,
      invoke: async (room) => {
        if (owner.hasUsed('jieyin') || owner.hand.length < 2) return;
        const chosen = await room.askForCards(owner, {
          reason: 'jieyin',
          candidates: [...owner.hand],
          min: 2,
          max: 2,
          purpose: 'cost',
        });
        if (!chosen || chosen.length !== 2) return;
        const candidates = jieyinTargets(room, owner);
        if (!candidates.length) return;
        const target = await room.askForPlayerChosen(owner, candidates, 'jieyin');
        if (!target || !target.alive) return;
        owner.addHistory('jieyin');
        await room.notify(Notify.SkillUsed, {
          player: owner,
          skill: 'jieyin',
          detail: { target, cards: chosen, count: chosen.length },
        });
        await room.discardCards(owner, chosen, {
          reason: MoveReason.Discard,
          playerId: owner.name,
          skillName: 'jieyin',
        });
        await room.recover(owner, 1, 'jieyin');
        if (target.alive) await room.recover(target, 1, 'jieyin');
      },
    },
  });
}

const handEquips = (owner: Player): Card[] =>
  owner.hand.filter((card) => card.type === CardType.Equip && equipOf(card.objectName) !== undefined);

const zhijianTargets = (room: Room, owner: Player, card: Card): Player[] => {
  const entry = equipOf(card.objectName);
  if (!entry) return [];
  return othersAlive(room, owner).filter((player) => !player.equips.has(entry.slot));
};

/** 直谏：出牌阶段不限次，将一张手牌中的装备牌置入其他角色对应的空装备槽（不得替换），然后摸一张。 */
function zhijian(owner: Player): TriggerSkill {
  return defineSkill({
    name: 'zhijian',
    events: [],
    frequency: Frequency.NotFrequent,
    triggerable: () => [],
    active: {
      canInvoke: (room, player) =>
        player === owner && owner.alive && owner.phase === Phase.Play &&
        handEquips(owner).some((card) => zhijianTargets(room, owner, card).length > 0),
      invoke: async (room) => {
        // 只列出至少有一名合法目标的装备牌：槽位已满的装备牌不提供选择（避免选了之后无处可放）
        const candidates = handEquips(owner).filter((card) => zhijianTargets(room, owner, card).length > 0);
        if (!candidates.length) return;
        const chosen = await room.askForCards(owner, {
          reason: 'zhijian',
          candidates,
          min: 1,
          max: 1,
          purpose: 'pick',
        });
        const card = chosen?.[0];
        if (!card || chosen.length !== 1) return;
        const entry = equipOf(card.objectName);
        if (!entry) return;
        const targets = zhijianTargets(room, owner, card);
        if (!targets.length) return;
        const target = await room.askForPlayerChosen(owner, targets, 'zhijian');
        if (!target || !target.alive) return;
        owner.addHistory('zhijian');
        await room.notify(Notify.SkillUsed, {
          player: owner,
          skill: 'zhijian',
          detail: { target, card, slot: entry.slot },
        });
        await moveCardsAtomic(room, {
          cardIds: [card.id],
          from: owner,
          to: target,
          toPlace: Place.Equip,
          reason: { reason: MoveReason.Give, playerId: owner.name, skillName: 'zhijian' },
        });
        await room.notify(Notify.EquipChanged, { player: target, card });
        if (owner.alive) await room.drawCards(owner, 1);
      },
    },
  });
}

/** 青囊：出牌阶段限一次，弃一张手牌令任一存活角色（含自己/满血角色）回复 1 点体力；满血者实际回复 0。 */
function qingnang(owner: Player): TriggerSkill {
  return defineSkill({
    name: 'qingnang',
    events: [],
    frequency: Frequency.NotFrequent,
    triggerable: () => [],
    active: {
      canInvoke: (_room, player) =>
        player === owner && owner.alive && owner.phase === Phase.Play &&
        !owner.hasUsed('qingnang') && owner.hand.length >= 1 && owner.alive,
      invoke: async (room) => {
        if (owner.hasUsed('qingnang') || owner.hand.length === 0) return;
        const chosen = await room.askForCards(owner, {
          reason: 'qingnang',
          candidates: [...owner.hand],
          min: 1,
          max: 1,
          purpose: 'cost',
        });
        const card = chosen?.[0];
        if (!card || chosen.length !== 1) return;
        const targets = room.players.filter((player) => player.alive);
        if (!targets.length) return;
        const target = await room.askForPlayerChosen(owner, targets, 'qingnang');
        if (!target || !target.alive) return;
        owner.addHistory('qingnang');
        await room.notify(Notify.SkillUsed, { player: owner, skill: 'qingnang', detail: { target, card } });
        await room.discardCards(owner, [card], {
          reason: MoveReason.Discard,
          playerId: owner.name,
          skillName: 'qingnang',
        });
        const hpBefore = target.hp;
        if (target.alive) await room.recover(target, 1, 'qingnang');
        const recovered = target.hp - hpBefore;
        if (recovered === 0) {
          await room.notify(Notify.SkillUsed, {
            player: owner,
            skill: 'qingnang',
            detail: { phase: 'result', target, card, recovered },
          });
        }
      },
    },
  });
}

const qiangxiTargets = (room: Room, owner: Player, weaponKept: boolean): Player[] => {
  const range = owner.attackRange(weaponKept);
  return othersAlive(room, owner).filter((target) => owner.distanceTo(target) <= range);
};

/** 可作为强袭成本的武器牌：手牌里的武器牌 + 装备区的武器（Chibi Qiangxi::viewFilter 只要求 inherits("Weapon")） */
const qiangxiWeapons = (owner: Player): Card[] =>
  [...owner.hand, ...owner.equips.values()].filter(
    (card) => card.type === CardType.Equip && equipOf(card.objectName)?.slot === EquipSlot.Weapon,
  );

/**
 * 强袭：出牌阶段限一次。成本二选一——失去 1 点体力，或弃置一张武器牌（手牌或装备区）；
 * 然后对攻击范围内一名其他角色造成 1 点伤害。
 * 弃**手牌**武器时装备区武器仍在、范围不变；弃**装备区**武器时按失去后重算攻击范围，
 * 原范围外的目标对该成本不合法（每张可选武器各自算一份合法目标）。
 */
function qiangxi(owner: Player): TriggerSkill {
  return defineSkill({
    name: 'qiangxi',
    events: [],
    frequency: Frequency.NotFrequent,
    triggerable: () => [],
    active: {
      canInvoke: (room, player) => {
        if (player !== owner || !owner.alive || owner.phase !== Phase.Play || owner.hasUsed('qiangxi')) return false;
        if (qiangxiTargets(room, owner, true).length > 0) return true;
        return qiangxiWeapons(owner).some((card) =>
          qiangxiTargets(room, owner, room.getCardPlace(card.id) !== Place.Equip).length > 0,
        );
      },
      invoke: async (room) => {
        if (owner.hasUsed('qiangxi')) return;
        const weapons = qiangxiWeapons(owner);
        const loseHpTargets = qiangxiTargets(room, owner, true);
        // 每张武器牌是一份成本选项：手牌武器保留装备区武器（含范围）；装备区武器弃后失去其范围
        const weaponOptions = weapons
          .map((card) => ({
            card,
            fromHand: room.getCardPlace(card.id) !== Place.Equip,
            targets: qiangxiTargets(room, owner, room.getCardPlace(card.id) !== Place.Equip),
          }))
          .filter((option) => option.targets.length > 0);
        if (!loseHpTargets.length && !weaponOptions.length) return;

        let mode: 'loseHp' | 'discardWeapon' = 'loseHp';
        if (weaponOptions.length > 0 && loseHpTargets.length > 0) {
          // 有可用武器成本：让玩家二选一；cancel 放第一项，超时托管不会误扣成本
          const choice = await room.askForChoice(owner, {
            skill: 'qiangxi',
            choices: ['cancel', 'loseHp', 'discardWeapon'],
            data: {
              canLoseHp: true,
              canDiscardWeapon: true,
              handWeapon: weaponOptions.some((option) => option.fromHand),
              equipWeapon: weaponOptions.some((option) => !option.fromHand),
            },
          });
          if (choice === 'cancel') return;
          mode = choice === 'discardWeapon' ? 'discardWeapon' : 'loseHp';
        } else if (weaponOptions.length > 0) {
          mode = 'discardWeapon';
        }

        let chosenWeapon: Card | undefined;
        let fromHand = false;
        let targets: Player[] = loseHpTargets;
        if (mode === 'discardWeapon') {
          const chosen = await room.askForCards(owner, {
            reason: 'qiangxi',
            candidates: weaponOptions.map((option) => option.card),
            min: 1,
            max: 1,
            purpose: 'cost',
          });
          if (!chosen || chosen.length !== 1) return; // 取消：不扣成本
          const option = weaponOptions.find((each) => each.card.id === chosen[0]!.id);
          if (!option) return;
          chosenWeapon = option.card;
          fromHand = option.fromHand;
          targets = option.targets;
        }
        if (!targets.length) return;
        const target = await room.askForPlayerChosen(owner, targets, 'qiangxi');
        if (!target || !target.alive) return;

        owner.addHistory('qiangxi');
        if (mode === 'loseHp') {
          await room.notify(Notify.SkillUsed, { player: owner, skill: 'qiangxi', detail: { mode, target } });
          await room.loseHp(owner, 1);
          // 失去体力导致濒死/阵亡：先完整结算；阵亡则后续伤害不结算，被救回则继续
          if (!owner.alive) return;
        } else {
          if (!chosenWeapon) return;
          await room.notify(Notify.SkillUsed, { player: owner, skill: 'qiangxi', detail: { mode, target, card: chosenWeapon, fromHand } });
          await room.discardCards(owner, [chosenWeapon], {
            reason: MoveReason.Discard,
            playerId: owner.name,
            skillName: 'qiangxi',
          });
        }
        if (target.alive) {
          await room.damage({ from: owner, to: target, damage: 1, nature: DamageNature.Normal, chain: false });
        }
      },
    },
  });
}

/** 仁德（旧经典）：出牌阶段不限次。每次将任意数量手牌交给一名其他角色；本阶段累计给出首次达到 2 张时回复 1 点体力。 */
function rende(owner: Player): TriggerSkill {
  return defineSkill({
    name: 'rende',
    events: [],
    frequency: Frequency.NotFrequent,
    triggerable: () => [],
    active: {
      canInvoke: (room, player) =>
        player === owner && owner.alive && owner.phase === Phase.Play &&
        owner.hand.length >= 1 && othersAlive(room, owner).length > 0,
      invoke: async (room) => {
        if (owner.hand.length === 0) return;
        const chosen = await room.askForCards(owner, {
          reason: 'rende',
          candidates: [...owner.hand],
          min: 1,
          max: owner.hand.length,
          purpose: 'give',
        });
        if (!chosen || chosen.length === 0) return;
        const candidates = othersAlive(room, owner);
        if (!candidates.length) return;
        const target = await room.askForPlayerChosen(owner, candidates, 'rende');
        if (!target || !target.alive) return;

        const givenBefore = owner.usedTimes('rende');
        const givenAfter = givenBefore + chosen.length;
        owner.addHistory('rende', chosen.length);
        await moveCardsAtomic(room, {
          cardIds: chosen.map((card) => card.id),
          from: owner,
          to: target,
          toPlace: Place.Hand,
          reason: { reason: MoveReason.Give, playerId: owner.name, skillName: 'rende' },
        });
        // 仁德给牌是**暗牌**（Chibi `moveCardTo(this,target,Hand,false)`）：牌名只随 CardsObtained
        // 交给 logEntries，由它按观察者脱敏（仅给牌者与受赠者见牌名）。SkillUsed 是公开事实，
        // 只带非敏感的 target/count/累计/阈值与实际回复量，绝不放 cards 或牌名（H1-01）。
        await room.notify(Notify.CardsObtained, {
          player: target,
          cards: chosen,
          from: owner,
          place: Place.Hand,
          reason: MoveReason.Give,
          skill: 'rende',
          // 累计给出张数（公开计数）供日志写「本阶段累计给出 N 张」
          givenBefore,
          givenAfter,
        });
        const thresholdReached = givenBefore < 2 && givenAfter >= 2;
        const recovered = thresholdReached && owner.alive && owner.hp < owner.maxHp ? 1 : 0;
        await room.notify(Notify.SkillUsed, {
          player: owner,
          skill: 'rende',
          detail: { target, count: chosen.length, givenBefore, givenAfter, thresholdReached, recovered },
        });
        if (recovered > 0) await room.recover(owner, recovered, 'rende');
      },
    },
  });
}

export const ACTIVE_SKILL_FACTORIES: Readonly<Record<string, (owner: Player) => TriggerSkill>> = {
  zhiheng,
  kurou,
  fanjian,
  jieyin,
  zhijian,
  qingnang,
  qiangxi,
  rende,
};
