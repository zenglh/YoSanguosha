import { defaultCardDef, registerCardDef } from '../card-def';
import type { CardDef } from '../card-def';
import { getSubcards, isVirtualCard } from '../card';
import { moveCardsAtomic, obtainCard } from '../card-moves';
import { sortByActionOrder } from '../card-use';
import { judgeGood } from '../judge';
import type { Player } from '../player';
import { Notify } from '../presenter';
import type { Room } from '../room';
import {
  CardUseReason,
  Color,
  DamageNature,
  EquipSlot,
  HandlingMethod,
  MoveReason,
  Phase,
  Place,
} from '../types';
import type { Card, CardEffectStruct, CardUseStruct, JudgeStruct } from '../types';
import type { CardChoiceRequest } from '../agent';

/**
 * 9 张普通锦囊的行为。延时锦囊（乐不思蜀、闪电）在 phase13，无懈可击在 phase12。
 *
 * **这个文件的注册只在 `src/engine/index.ts` 被引入时生效**——注册表是模块级全局，
 * 没有自动发现机制。漏了那句副作用引入，这些牌会**静默地**退回默认牌型
 * （「能出但什么都不做」）。
 *
 * 行为来源：参照仓库 `standard-tricks.cpp` 逐张实现；决斗的伤害方向、五谷的牌池、
 * 顺手的落点都按那里的写法（见各条注释）。
 */

/** 三个区域里有没有牌（过河拆桥、顺手牵羊的目标判据） */
function hasAnyCard(player: Player): boolean {
  return player.hand.length > 0 || player.equips.size > 0 || player.judgeZone.length > 0;
}

/** 组一次「从某角色的区域里选一张牌」的请求：看得见的是装备区与判定区，手牌只给张数 */
function choiceOf(target: Player, reason: string): CardChoiceRequest {
  return {
    target,
    visible: [...target.equips.values(), ...target.judgeZone],
    handCount: target.hand.length,
    reason,
  };
}

/** 无中生有：目标固定为自己，摸两张 */
const exNihilo: CardDef = {
  ...defaultCardDef,
  targetFixed: () => true,
  // 锦囊默认可被抵消（参照的 TrickCard 默认 cancelable = true）。本项目 `isCancelable`
  // 省略即假，所以每一张锦囊都要**显式声明**——这是故意与默认值相反，不是漏写
  isCancelable: () => true,
  targetFilter: (selected, candidate, self) => selected.length === 0 && candidate === self,
  async onUse(_room: Room, use: CardUseStruct) {
    if (!use.to.length) use.to.push(use.from);
  },
  async onEffect(room: Room, effect: CardEffectStruct) {
    await room.drawCards(effect.to, 2);
  },
};

/** 过河拆桥：目标区域里有牌即可，由使用者选一张弃置（判定区的牌在弃置后无主） */
const dismantlement: CardDef = {
  ...defaultCardDef,
  isCancelable: () => true,
  targetFilter: (selected, candidate, self) =>
    selected.length === 0 && candidate !== self && hasAnyCard(candidate),
  async onEffect(room: Room, effect: CardEffectStruct) {
    if (!effect.from.alive) return;
    // **目标区域可能已经空了**：从「使用」到「结算」之间隔着无懈可击那一圈，
    // 目标在那里面打出**最后一张手牌**是完全合法的。那时这张牌本就没有可选的应答，
    // 再问一次只会得到一个无法回答的询问（引擎会抛「没有暗牌可选」）。
    if (!hasAnyCard(effect.to)) return;
    const chosen = await room.askForCardChosen(effect.from, choiceOf(effect.to, 'dismantlement'));
    if (!chosen) return;
    // 走既有的弃置路径：它按位置记录决定从哪个区域摘牌，判定区的牌也取得到
    await room.discardCards(effect.to, [chosen], {
      reason: MoveReason.Dismantle,
      playerId: effect.from.name,
    });
  },
};

/** 顺手牵羊：距离 ≤ 1、区域里有牌；拿到的牌进自己的**手牌**（含装备） */
const snatch: CardDef = {
  ...defaultCardDef,
  isCancelable: () => true,
  targetFilter: (selected, candidate, self, card) =>
    selected.length === 0 &&
    candidate !== self &&
    self.distanceTo(candidate) <= 1 + self.room.correctTrickDistanceLimit(self, card) &&
    hasAnyCard(candidate),
  async onEffect(room: Room, effect: CardEffectStruct) {
    if (!effect.from.alive) return;
    // 同过河拆桥：目标可能在无懈可击那一圈里把最后一张牌打光（见上）
    if (!hasAnyCard(effect.to)) return;
    const chosen = await room.askForCardChosen(effect.from, choiceOf(effect.to, 'snatch'));
    if (!chosen) return;
    if (isVirtualCard(chosen) && effect.to.judgeZone.some((card) => card.id === chosen.id)) {
      // 国色等虚拟延时锦囊（V2-1 / P4B-02）：原子离区——先从原主判定区摘掉虚拟本体并登记弃牌堆，
      // 再从 Room 的虚拟延时保留区把实体子牌直接交到获得者手里（保留区不参与弃牌堆洗回）。
      // 只搬子牌会留下幽灵乐不思蜀；从通用弃牌堆/当前位置取则可能拿到已被别人摸走的同一张牌。
      effect.to.removeCard(chosen.id, Place.DelayedTrick);
      room.setCardMapping(chosen.id, undefined, Place.DiscardPile);
      const released = await room.releaseVirtualDelayedSubcards(
        chosen,
        { to: effect.from, toPlace: Place.Hand },
        { reason: MoveReason.Extraction, playerId: effect.from.name },
      );
      // 通知与日志用实体子牌（获得者拿到的就是这张方块牌）；来源按原判定区展示
      if (released.length) {
        await room.notify(Notify.CardsObtained, {
          player: effect.from,
          cards: released,
          from: effect.to,
          place: Place.DelayedTrick,
          reason: MoveReason.Extraction,
          skill: 'snatch',
          virtualCard: chosen,
        });
      }
      return;
    }
    // 参照的 obtainCard 恒落手牌——从装备区拿来的武器也是进手牌，不是装到自己身上
    await obtainCard(room, effect.from, chosen, {
      reason: MoveReason.Extraction,
      playerId: effect.from.name,
    });
  },
};

/**
 * 决斗：目标先出【杀】，双方交替；**拿不出的那一方**吃对方 1 点伤害。
 *
 * 两个变量轮转的写法照参照（`standard-tricks.cpp:315-365`）：循环退出时 `first` 就是那个
 * 没出【杀】的人、`second` 是对方——伤害方向别按直觉写。
 */
const duel: CardDef = {
  ...defaultCardDef,
  // 离间视为使用的无色虚拟【决斗】带 nonCancelable 标记：不能被【无懈可击】响应（经典口径）
  isCancelable: (effect) => effect.card.nonCancelable !== true,
  targetFilter: (selected, candidate, self) => selected.length === 0 && candidate !== self,
  async onEffect(room: Room, effect: CardEffectStruct) {
    let first = effect.to;
    let second = effect.from;

    for (;;) {
      if (!first.alive) break;
      // 无双（吕布，锁定技）：与吕布进行【决斗】的角色每次需连续打出两张【杀】。
      // 判据是「当前要响应的这一方(first)的对手(second)是否拥有无双」——吕布自己响应时只需一张。
      // 真实【决斗】与离间视为使用的虚拟【决斗】走同一段结算，二者都生效。
      const slashNeeded = second.hasSkill('wushuang') ? 2 : 1;
      if (slashNeeded > 1) {
        await room.notify(Notify.SkillUsed, {
          player: second,
          skill: 'wushuang',
          detail: { mode: 'duel', target: first, card: effect.card, needed: slashNeeded },
        });
      }
      let responded = 0;
      for (let round = 0; round < slashNeeded; round += 1) {
        const slash = await room.respondCard(first, {
          pattern: 'slash',
          prompt: slashNeeded > 1 ? `wushuang-slash-${round + 1}` : 'duel-slash',
          candidates: first.matchingCards('slash', HandlingMethod.Response),
          method: 'response',
          // 界面要知道这次问牌是「谁在用那张牌」——决斗的双方轮流，来源是对方
          from: second,
          against: effect.card,
        });
        if (!slash) break;
        responded += 1;
      }
      // 所需张数不足（一张也没出，或无双只出了第一张【杀】）：响应失败，已打出的牌不退
      if (responded < slashNeeded) break;
      [first, second] = [second, first];
    }

    await room.damage({
      // 对方已阵亡时这次伤害没有来源（照参照 `second->isAlive() ? second : NULL`）
      ...(second.alive ? { from: second } : {}),
      to: first,
      damage: 1,
      nature: DamageNature.Normal,
      card: effect.card,
      chain: false,
    });
  },
};

/** 这个人还杀得到别人吗（借刀的第一个目标判据用：杀手得能打到至少一个人） */
function canSlashSomeone(killer: Player): boolean {
  return killer.room.players.some(
    (other) => other !== killer && other.alive && killer.canSlash(other),
  );
}

/**
 * 借刀杀人：选「有武器的杀手」与「他攻击范围内的靶子」两个目标。
 *
 * `onUse` 之后结算目标收敛成只有杀手，靶子挂在附加信息上（见 `UseExtras`）——因此
 * **校验发生在收敛之后**，`targetsFeasible` 要接受「一个」也接受「两个」。
 */
const collateral: CardDef = {
  ...defaultCardDef,
  isCancelable: () => true,
  isAvailable: (player, card) =>
    !player.isCardLimited(card, HandlingMethod.Use) &&
    player.room.players.some(
      (other) => other.alive && other !== player && other.equips.get(EquipSlot.Weapon) !== undefined,
    ),
  targetFilter(selected, candidate, self, card) {
    if (selected.length === 0) {
      if (candidate === self || !candidate.alive) return false;
      // 帷幕：黑色借刀第一目标（被借刀者/杀手）不能是贾诩；第二目标（被杀者）仍允许（Chibi 例外）
      if (self.room.effectiveColor(card, self) === Color.Black && candidate.hasSkill('weimu')) return false;
      if (!candidate.equips.get(EquipSlot.Weapon)) return false;
      return canSlashSomeone(candidate);
    }
    if (selected.length === 1) {
      const killer = selected[0];
      if (!killer) return false;
      return candidate !== killer && killer.canSlash(candidate);
    }
    return false;
  },
  targetsFeasible: (targets) => targets.length > 0 && targets.length <= 2,
  // 必须凑齐两个目标（被借的刀 + 挨打的人）才有结算；只选一个就确定会空放
  minTargets: () => 2,
  async onUse(_room: Room, use: CardUseStruct) {
    if (use.to.length < 2) return;
    const [killer, victim] = use.to;
    if (!killer || !victim) return;
    use.extras = { ...use.extras, collateralVictim: victim };
    use.to = [killer];
  },
  async onEffect(room: Room, effect: CardEffectStruct) {
    const victim = effect.extras?.collateralVictim;
    // 没带靶子（调用方只给了一个目标）就什么都不做——照参照 `if (!victim) return;`
    if (!victim) return;

    const killer = effect.to;
    const source = effect.from;
    if (!killer.alive) return;

    // 武器**每次现取**：杀手可能在结算前把它弄丢了
    const giveWeapon = async (): Promise<void> => {
      // 使用者已阵亡则不给——照参照「`obtainCard(source, ...)` 之前不再检查」，但把武器
      // 塞进一个死人的手里显然不是本意
      if (!source.alive) return;
      const card = killer.equips.get(EquipSlot.Weapon);
      if (!card) return;
      await obtainCard(room, source, card, {
        reason: MoveReason.Give,
        playerId: killer.name,
        skillName: 'collateral',
      });
    };

    if (!victim.alive) {
      // 靶子已死：不再要求出杀，武器照交（参照的分支 1）
      await giveWeapon();
      return;
    }

    // 候选**按靶子直接构造**，不走 `usableCardsOf`：那边的候选是贪心的，单目标牌只列出
    // 行动顺序上的**第一个**合法目标（phase09 记过的口径）。杀手能打到别人时，指定的
    // 靶子就不会出现在候选里，这张牌会永远白出。
    // 实体【杀】之外，武圣/龙胆/丈八等 ViewAs 转化出的【杀】同样可被借刀（非出牌阶段窗口）
    const candidates = [
      ...killer.matchingCards('slash', HandlingMethod.Use),
      ...room.useCandidatesFor(killer, 'slash'),
    ]
      .filter((card) => killer.canSlash(victim, card))
      .map((card) => ({ card, targets: [victim] }));

    // `purpose/subject` 只供界面提示与日志：这是借刀杀人问杀手出【杀】，不是出牌阶段
    const answer = await room.askForUseCard(killer, { candidates, purpose: 'collateral', subject: victim });
    if (!answer) {
      await giveWeapon();
      return;
    }
    // 走**完整的【杀】流程**（不是「打出」）：可能被闪避、可能造成伤害
    await room.useCard({
      from: killer,
      card: answer.card,
      to: [victim],
      reason: CardUseReason.ResponseUse,
      forcedBy: 'collateral',
    });
  },
};

/** 南蛮入侵 / 万箭齐发：其他角色各需一张【杀】或【闪】，拿不出就吃 1 点伤害 */
const areaAttack = (pattern: string, prompt: string): CardDef => ({
  ...defaultCardDef,
  targetFixed: () => true,
  isAvailable: (player, card) =>
    player.room.players.some(
      (other) => other !== player && other.alive && !player.room.isProhibited(player, other, card),
    ),
  isCancelable: () => true,
  targetFilter: (selected, candidate, self) => candidate !== self,
  async onUse(room: Room, use: CardUseStruct) {
    if (!use.to.length) {
      // 目标固定为全场其他角色：禁止判据（如贾诩帷幕/祸首巨象对南蛮）把不允许成为目标的人排除，而不是整张牌抛错
      use.to.push(
        ...room.players.filter(
          (player) => player.alive && player !== use.from && !room.isProhibited(use.from, player, use.card),
        ),
      );
    }
    if (use.card.objectName === 'savage_assault') {
      for (const player of room.players) {
        if (!player.alive || player === use.from) continue;
        if (player.hasSkill('huoshou')) {
          await room.notify(Notify.SkillUsed, { player, skill: 'huoshou', detail: { mode: 'immune', card: use.card } });
        }
        if (player.hasSkill('juxiang')) {
          await room.notify(Notify.SkillUsed, { player, skill: 'juxiang', detail: { mode: 'immune', card: use.card } });
        }
      }
    }
  },
  async onEffect(room: Room, effect: CardEffectStruct) {
    const card = await room.respondCard(effect.to, {
      pattern,
      prompt,
      candidates: effect.to.matchingCards(pattern, HandlingMethod.Response),
      method: 'response',
      // 界面要知道「谁让你出这张」——AOE 的发起者
      from: effect.from,
      against: effect.card,
    });
    if (card) return;
    let source: Player | undefined = effect.from.alive ? effect.from : undefined;
    if (effect.card.objectName === 'savage_assault') {
      const huoshou = room.players.find((p) => p.alive && p.hasSkill('huoshou'));
      if (huoshou) {
        source = huoshou;
        if (effect.from !== huoshou) {
          await room.notify(Notify.SkillUsed, {
            player: huoshou,
            skill: 'huoshou',
            detail: { mode: 'source', target: effect.to, card: effect.card, from: effect.from },
          });
        }
      }
    }
    await room.damage({
      ...(source ? { from: source } : {}),
      to: effect.to,
      damage: 1,
      nature: DamageNature.Normal,
      card: effect.card,
      chain: false,
    });
  },
});

/** 桃园结义：全体各回 1 点；只对已受伤的目标可被抵消 */
const godSalvation: CardDef = {
  ...defaultCardDef,
  targetFixed: () => true,
  isCancelable: (effect) => effect.to.isWounded(),
  targetFilter: () => true,
  async onUse(room: Room, use: CardUseStruct) {
    if (!use.to.length) {
      use.to.push(
        ...room.players.filter((player) => player.alive && !room.isProhibited(use.from, player, use.card)),
      );
    }
  },
  async onEffect(room: Room, effect: CardEffectStruct) {
    await room.recover(effect.to, 1, 'god_salvation');
  },
};

/**
 * 五谷丰登：先摆出「在场人数」张公开牌，每个目标各取一张，剩牌进弃牌堆。
 *
 * 牌池挂在用牌的附加信息上（`UseExtras.pool`）——**同一个数组**，谁取走一张就少一张，
 * 后面的目标看得到。剩牌在 `onUsed`（全部目标结算完之后）清掉；不空的情形只有
 * 「某个目标被无懈抵消」或「中途有人离场」。
 */
const amazingGrace: CardDef = {
  ...defaultCardDef,
  targetFixed: () => true,
  isCancelable: () => true,
  targetFilter: () => true,
  async onUse(room: Room, use: CardUseStruct) {
    const alive = room.players.filter((player) => player.alive);
    if (!use.to.length) {
      use.to.push(...alive.filter((player) => !room.isProhibited(use.from, player, use.card)));
    }
    // 照参照 getNCards：从牌堆顶取走 n 张（此刻它们不在任何容器里，位置记录仍写着牌堆）
    use.extras = {
      ...use.extras,
      pool: room.takeFromDrawPile(alive.length),
      gracePicks: [],
      graceClosed: false,
    };
  },
  async onEffect(room: Room, effect: CardEffectStruct) {
    const extras = effect.extras;
    const pool = extras?.pool;
    if (!extras || !pool?.length) return;
    // 只剩一张就不用问了（照参照 askForAG 的短路）
    const chosen =
      pool.length === 1
        ? pool[0]
        : await room.askForCardChosen(effect.to, {
            target: effect.to,
            visible: [...pool],
            handCount: 0,
            reason: 'amazing_grace',
          });
    if (!chosen) return;
    const index = pool.findIndex((card) => card.id === chosen.id);
    if (index < 0) return;
    pool.splice(index, 1);
    // phase42（owner 口径，有意偏离官方/上游逐人立即获得）：选走只记账并公开「已选」，
    // 此刻不进手牌、不发 CardsObtained；全部目标选完由 onUsed 统一真实移动。
    (extras.gracePicks ??= []).push({ chooser: effect.to, card: chosen });
    await room.notify(Notify.AmazingGracePicked, { player: effect.to, card: chosen });
  },
  async onUsed(room: Room, use: CardUseStruct) {
    const extras = use.extras;
    if (!extras || extras.graceClosed) return;
    // 正常结算与异常 finally 都汇到这里：按选择顺序把已选记录统一发给各选牌者。
    // 逐条 shift：若移动中途抛错，重入只续发未发完的，不重复已成功的。
    const picks = extras.gracePicks ?? [];
    while (picks.length > 0) {
      const pick = picks.shift()!;
      // `skillName` 让日志认得出这是从五谷丰登的亮出牌里拿的（否则与普通获得混在一起）
      await obtainCard(room, pick.chooser, pick.card, {
        reason: MoveReason.GetCard,
        skillName: 'amazing_grace',
      });
    }
    const rest = extras.pool;
    if (rest?.length) {
      // 亮出却没被取走的牌进弃牌堆——公众信息，日志写明是哪几张
      await room.notify(Notify.PoolLeftover, { cards: [...rest], by: use.from });
      await moveCardsAtomic(room, {
        cardIds: rest.map((card) => card.id),
        toPlace: Place.DiscardPile,
        reason: { reason: MoveReason.NaturalEnter },
      });
      rest.length = 0;
    }
    extras.graceClosed = true;
    // 终态清场通知：最后一步之后引擎可能停很久（等下一个询问/动画），UI 不靠猜下一动作清五谷区。
    await room.notify(Notify.AmazingGraceFinished, { by: use.from });
  },
};

/**
 * 无懈可击：**永不可主动使用**，只在被问到「要不要抵消」时打出。
 *
 * 它走的是**主动使用流程**（`useCard`）而不是「打出」那条路——要产生「使用」语义、
 * 照常进弃牌堆；目标为空，所以逐目标循环不跑、不对任何角色产生效果。
 *
 * `isCancelable` 声明为真：**无懈自己也能被再一张无懈抵消**（对拼递归的前提，
 * 照参照 `TrickCard` 的默认值 `cancelable = true`）。它不会被 `isCanceled` 用到
 * （那张牌永远没有结算目标），是 `askForNullification` 自己读它决定要不要递归。
 */
const nullification: CardDef = {
  ...defaultCardDef,
  isAvailable: () => false,
  targetFixed: () => true,
  isCancelable: () => true,
  getHandlingMethod: () => HandlingMethod.Response,
};

registerCardDef('ex_nihilo', exNihilo);
registerCardDef('dismantlement', dismantlement);
registerCardDef('snatch', snatch);
registerCardDef('duel', duel);
registerCardDef('collateral', collateral);
registerCardDef('savage_assault', areaAttack('slash', 'savage-assault-slash'));
registerCardDef('archery_attack', areaAttack('jink', 'archery-attack-jink'));
registerCardDef('god_salvation', godSalvation);
registerCardDef('amazing_grace', amazingGrace);
registerCardDef('nullification', nullification);

/**
 * 这名角色的判定区里有没有**别的**同名延时锦囊。
 *
 * 为什么要排除 `card` 自己：牌型的「使用时」回调会把牌放进判定区，而目标校验**紧随其后**
 * 跑（见 `card-use.ts` 的注释）。不排除的话，判据会被**自己刚放进去的那张**触发，
 * 合法的使用会被引擎拒掉。
 */
function hasOtherTrick(target: Player, objectName: string, card: Card): boolean {
  return target.judgeZone.some((other) => other.objectName === objectName && other.id !== card.id);
}

/** 判定区的落点：延时锦囊用牌时把牌放进目标的判定区（用牌期不结算、不问无懈） */
async function placeInJudgeZone(room: Room, use: CardUseStruct): Promise<void> {
  const target = use.to[0];
  if (!target) return;
  // 记下最初使用者：判定阶段重放时 `from` 是当前判定区持有者，但无懈提示/日志要归最初使用的人。
  // 闪电传到别人判定区时牌 id 不变、映射不改，origin 始终是最初使用者。
  room.rememberDelayedTrickUser(use.card.id, use.from);
  if (isVirtualCard(use.card)) {
    // 国色等虚拟延时锦囊：实体子牌作为代价进入 Room 的**虚拟延时保留区**（Place.Special），
    // 不放进弃牌堆——生效期间既不会被牌堆洗回后摸到，也不能被当成真实牌复用（P4B-02）。
    // 判定区持有虚拟牌（objectName=转化后牌名），后续判定/无懈/弃置/顺手/行殇按虚拟牌走，
    // 离区时由 room.releaseVirtualDelayedSubcards 统一把保留子牌送到弃牌堆或获得者手里。
    const subIds = [...getSubcards(use.card)];
    if (subIds.length) {
      await moveCardsAtomic(room, {
        cardIds: subIds,
        toPlace: Place.Special,
        toPileName: 'virtualDelayedTrick',
        reason: { reason: MoveReason.Use, playerId: use.from.name, targetId: target.name },
      });
      room.reserveVirtualDelayedSubcards(use.card.id, subIds);
    }
    room.setCardMapping(use.card.id, target, Place.DelayedTrick);
    target.addCard(use.card, Place.DelayedTrick);
    return;
  }
  await moveCardsAtomic(room, {
    cardIds: [use.card.id],
    to: target,
    toPlace: Place.DelayedTrick,
    reason: {
      reason: MoveReason.Use,
      playerId: use.from.name,
      targetId: target.name,
    },
  });
}

/** 把一张延时锦囊送进弃牌堆（判定走完之后、或被无懈取消之后）。已经在别处就不动它。 */
async function toDiscardPile(
  room: Room,
  card: Card,
  from: Player,
  cause: 'resolved' | 'nullified' = 'resolved',
): Promise<void> {
  if (room.getCardPlace(card.id) !== Place.DelayedTrick) return;
  const reason = cause === 'nullified' ? { reason: 'nullified' } : {};
  if (isVirtualCard(card)) {
    from.removeCard(card.id, Place.DelayedTrick);
    room.setCardMapping(card.id, undefined, Place.DiscardPile);
    // 结算完毕 / 被无懈抵消：保留区的实体子牌此刻才进入弃牌堆（只此一次）
    await room.releaseVirtualDelayedSubcards(
      card,
      { toPlace: Place.DiscardPile },
      { reason: MoveReason.NaturalEnter, playerId: from.name },
    );
    await room.notify(Notify.DelayedTrickCleared, { card, player: from, ...reason });
    return;
  }
  await moveCardsAtomic(room, {
    cardIds: [card.id],
    toPlace: Place.DiscardPile,
    reason: { reason: MoveReason.NaturalEnter, playerId: from.name },
  });
  await room.notify(Notify.DelayedTrickCleared, { card, player: from, ...reason });
}

/**
 * 把一张延时锦囊传给下一名角色（闪电判定没劈中时）。
 *
 * 从「当前持有者」起沿行动顺序找**第一个**判定区里没有同名、且未被禁止指定的人；
 * 绕回自己就停（牌留在自己判定区里）。
 *
 * shortcut: 参照的传递链里夹着一层「目标确认」（可被打断、清空后继续往后传，
 * `standard.cpp:345-408`）；M1 没有能干预它的技能，省掉那一层。M2 有拦截类技能时再补。
 */
async function transferToNext(room: Room, card: Card, from: Player): Promise<void> {
  const order = sortByActionOrder(room, room.players.filter((each) => each.alive));
  const start = order.indexOf(from);

  for (let step = 1; step <= order.length; step++) {
    const target = order[(start + step) % order.length];
    if (!target || target === from) break;
    if (target.containsTrick(card.objectName)) continue;
    if (room.isProhibited(from, target, card)) continue;
    await moveCardsAtomic(room, {
      cardIds: [card.id],
      to: target,
      toPlace: Place.DelayedTrick,
      reason: { reason: MoveReason.Transfer, playerId: from.name },
    });
    // 闪电传递：从谁的判定区到了谁的判定区
    await room.notify(Notify.DelayedTrickMoved, { card, from, to: target, reason: 'lightning' });
    return;
  }
}

/**
 * 乐不思蜀：判定不是红桃就跳过目标的出牌阶段。
 *
 * 判定条件照参照 `standard-tricks.cpp:1213-1233`：`pattern = ".|heart"`、`good = true`
 * ——翻出红桃算「成功」（乐不生效）。
 */
const indulgence: CardDef = {
  ...defaultCardDef,
  isCancelable: () => true,
  targetFilter: (selected, candidate, self, card) =>
    selected.length === 0 && candidate !== self && !hasOtherTrick(candidate, 'indulgence', card),
  async onUse(room: Room, use: CardUseStruct) {
    await placeInJudgeZone(room, use);
  },
  async onEffect(room: Room, effect: CardEffectStruct) {
    const judging: JudgeStruct = {
      who: effect.to,
      pattern: '.|heart',
      good: true,
      reason: 'indulgence',
    };
    await room.judge(judging);

    if (!judgeGood(judging, room)) {
      // 判定失败：本回合跳过出牌阶段（连同已记的出牌历史一起清掉，照参照 takeEffect）
      effect.to.clearHistory();
      effect.to.skipPhase(Phase.Play);
    }
    await toDiscardPile(room, effect.card, effect.to);
  },
  async onCanceled(room: Room, card: Card, to: Player) {
    // 被无懈抵消而离区：日志要写「因被无懈抵消」而不是「结算完毕」
    await toDiscardPile(room, card, to, 'nullified');
  },
};

/**
 * 闪电：判定黑桃 2~9 就劈 3 点雷伤（**无来源**），否则传给下家。
 *
 * 判定条件照参照 `standard-tricks.cpp:1342-1356`：`pattern = ".|spade|2~9"`、`good = false`
 * ——翻出黑桃 2~9 时表达式命中、而期望是假，所以判定**失败**。
 */
const lightning: CardDef = {
  ...defaultCardDef,
  targetFixed: () => true,
  isCancelable: () => true,
  isAvailable: (player, card) =>
    !player.isCardLimited(card, HandlingMethod.Use) && !player.containsTrick('lightning'),
  targetFilter: (selected, candidate, self, card) =>
    selected.length === 0 && candidate === self && !hasOtherTrick(candidate, 'lightning', card),
  async onUse(room: Room, use: CardUseStruct) {
    if (!use.to.length) use.to.push(use.from);
    await placeInJudgeZone(room, use);
  },
  async onEffect(room: Room, effect: CardEffectStruct) {
    const judging: JudgeStruct = {
      who: effect.to,
      pattern: '.|spade|2~9',
      good: false,
      reason: 'lightning',
    };
    await room.judge(judging);

    if (judgeGood(judging, room)) {
      // 没劈中 → 传给下家（没人可传就留在原地）
      await transferToNext(room, effect.card, effect.to);
      return;
    }
    // 劈中：3 点雷伤、**没有来源**（照参照 `DamageStruct(this, NULL, target, 3, Thunder)`）
    await room.damage({
      to: effect.to,
      damage: 3,
      nature: DamageNature.Thunder,
      card: effect.card,
      chain: false,
    });
    await toDiscardPile(room, effect.card, effect.to);
  },
  async onCanceled(room: Room, card: Card, to: Player) {
    await transferToNext(room, card, to);
  },
};

registerCardDef('indulgence', indulgence);
registerCardDef('lightning', lightning);

// ── 批次 8：由技能生成的虚拟军争牌型（标准 108 牌堆不含这三张实体牌） ──────────────

/**
 * 兵粮寸断（断粮转化）：延时锦囊，判定不为梅花则跳过摸牌阶段。
 * 基础使用距离 1；断粮技能用 `trickDistanceLimit +1` 让徐晃可对距离 2 以内使用。
 * 同「乐不思蜀」：虚拟牌进判定区沿用 `placeInJudgeZone` 的保留区；被无懈抵消进弃牌堆。
 */
const supplyShortage: CardDef = {
  ...defaultCardDef,
  isCancelable: () => true,
  targetFilter: (selected, candidate, self, card) =>
    selected.length === 0 &&
    candidate !== self &&
    candidate.alive &&
    !hasOtherTrick(candidate, 'supply_shortage', card) &&
    self.distanceTo(candidate) <= 1 + self.room.correctTrickDistanceLimit(self, card),
  async onUse(room: Room, use: CardUseStruct) {
    await placeInJudgeZone(room, use);
  },
  async onEffect(room: Room, effect: CardEffectStruct) {
    const judging: JudgeStruct = {
      who: effect.to,
      pattern: '.|club',
      good: true,
      reason: 'supply_shortage',
    };
    await room.judge(judging);
    if (!judgeGood(judging, room)) {
      // 判定不为梅花：跳过摸牌阶段（出牌阶段等其余阶段照常）
      effect.to.skipPhase(Phase.Draw);
    }
    await toDiscardPile(room, effect.card, effect.to);
  },
  async onCanceled(room: Room, card: Card, to: Player) {
    await toDiscardPile(room, card, to, 'nullified');
  },
};

/**
 * 铁索连环（连环转化）：对一至两名角色使用，各横置或重置；可被无懈逐目标抵消。
 * 属性伤害的连环传导在 `damage.ts`（DamageComplete 后按行动顺序传给其他横置角色）。
 */
const ironChain: CardDef = {
  ...defaultCardDef,
  isCancelable: () => true,
  targetFilter: (selected, candidate) => selected.length < 2 && candidate.alive && !selected.includes(candidate),
  targetsFeasible: (targets) =>
    targets.length >= 1 && targets.length <= 2 && new Set(targets.map((target) => target.seat)).size === targets.length,
  getHandlingMethod: () => HandlingMethod.Use,
  async onEffect(room: Room, effect: CardEffectStruct) {
    const target = effect.to;
    if (!target.alive) return;
    target.chained = !target.chained;
    await room.notify(Notify.Chained, {
      player: target,
      chained: target.chained,
      reason: 'iron_chain',
      from: effect.from,
      card: effect.card,
    });
  },
};

/**
 * 火攻（火计转化）：目标展示一张手牌，然后使用者可弃一张与之同花色的手牌，对其造成 1 点火焰伤害。
 * 目标由自己选要展示哪张；使用者弃牌是可选的，不弃/没有同花色则无伤害、不扣成本。
 */
const fireAttack: CardDef = {
  ...defaultCardDef,
  isCancelable: () => true,
  targetFilter: (selected, candidate, self) =>
    selected.length === 0 && candidate !== self && candidate.alive && candidate.hand.length > 0,
  async onEffect(room: Room, effect: CardEffectStruct) {
    const user = effect.from;
    const target = effect.to;
    if (!target.alive || target.hand.length === 0) return;
    // 目标自行选择展示哪一张手牌（只有一张时不必问）
    let revealed: Card | undefined;
    if (target.hand.length === 1) {
      revealed = target.hand[0];
    } else {
      const picked = await room.askForCards(target, {
        reason: 'huoji-reveal',
        candidates: [...target.hand],
        min: 1,
        max: 1,
        purpose: 'pick',
        forced: true,
        data: { from: user, card: effect.card },
      });
      revealed = picked?.[0] ?? target.hand[0];
    }
    if (!revealed) return;
    await room.notify(Notify.CardsRevealed, {
      cards: [revealed],
      by: target,
      reason: 'huoji',
      from: user,
      card: effect.card,
    });
    // HJ-01：火攻同花色按展示牌的**实体花色**（Chibi getSuitString），并匹配使用者真实手牌实体花色。
    // 红颜只作用于判定牌，不转换火攻展示牌/手牌；不改全局 effectiveSuit。
    const suit = revealed.suit;
    const candidates = user.alive
      ? user.hand.filter((card) => card.suit === suit)
      : [];
    if (!candidates.length) {
      await room.notify(Notify.SkillUsed, {
        player: user,
        skill: 'huoji',
        detail: { phase: 'no-discard', target, card: effect.card, revealed, suit },
      });
      return;
    }
    const chosen = await room.askForCards(user, {
      reason: 'huoji',
      candidates,
      min: 1,
      max: 1,
      purpose: 'cost',
      data: { target, revealed, suit, card: effect.card },
    });
    const discard = chosen?.[0];
    if (!discard || !candidates.some((card) => card.id === discard.id)) {
      await room.notify(Notify.SkillUsed, {
        player: user,
        skill: 'huoji',
        detail: { phase: 'decline', target, card: effect.card, revealed, suit },
      });
      return;
    }
    // 弃同花色手牌是成本（不是使用）：进弃牌堆后再结算火焰伤害
    await room.discardCards(user, [discard], {
      reason: MoveReason.Discard,
      playerId: user.name,
      skillName: 'huoji',
    });
    await room.damage({
      from: user,
      to: target,
      damage: 1,
      nature: DamageNature.Fire,
      card: effect.card,
      chain: false,
    });
  },
};

registerCardDef('supply_shortage', supplyShortage);
registerCardDef('iron_chain', ironChain);
registerCardDef('fire_attack', fireAttack);

