import { moveCardsAtomic } from './card-moves';
import { defineSkill, Event } from './event';
import type { TriggerSkill } from './event';
import type { Player } from './player';
import { Notify } from './presenter';
import type { Room } from './room';
import { CardType, Color, Frequency, MoveReason, Phase, Place, Suit } from './types';
import type { Card, DyingStruct, HpRecoverStruct } from './types';

/**
 * M2 批次 8（收官）：旧经典 Chibi 2011 口径的五条技能。
 *   - 周泰 `buqu` 不屈：Dying 时亮不屈牌、求桃后点数全不同可选不死、回复体力移除多余牌、死亡清牌
 *   - 诸葛亮 `guanxing` 观星：准备阶段开始观看牌堆顶 X 张（存活数，至多 5）并任意分配顶/底
 *   - 徐晃 `duanliang` 断粮：黑桃/梅花基本或装备牌（手牌或装备区）→ 虚拟【兵粮寸断】，使用距离 +1
 *   - 庞统 `lianhuan` 连环：梅花手牌 → 虚拟【铁索连环】使用或重铸
 *   - 卧龙诸葛亮 `huoji` 火计：红色手牌 → 虚拟【火攻】
 *
 * 三个转化技能只产出**虚拟牌**（牌型定义在 `cards/tricks.ts`），标准 108 牌堆不含军争实体牌。
 */

/** 通用「出牌阶段单卡转化」候选：只在拥有者自己的出牌阶段产出虚拟牌；目标与结算交给牌型。 */
function playableViewAs(
  owner: Player,
  name: string,
  targetName: string,
  includeEquip: boolean,
  filter: (card: Card, room: Room, owner: Player) => boolean,
): TriggerSkill {
  return defineSkill({
    name,
    events: [],
    frequency: Frequency.NotFrequent,
    triggerable: () => [],
    extraUsableCards: (room, player) => {
      if (player !== owner || !owner.alive || owner.phase !== Phase.Play) return [];
      const pool = includeEquip ? [...owner.hand, ...owner.equips.values()] : [...owner.hand];
      const out: Card[] = [];
      for (const card of pool) {
        if (!filter(card, room, owner)) continue;
        const virtual = room.createVirtualCard(targetName, CardType.Trick, [card]);
        virtual.viewAsSkill = name;
        out.push(virtual);
      }
      return out;
    },
  });
}

/** 断粮（徐晃）：黑桃/梅花的基本牌或装备牌（手牌或装备区）当【兵粮寸断】使用；对兵粮寸断距离上限 +1。 */
function duanliang(owner: Player): TriggerSkill {
  const base = playableViewAs(
    owner,
    'duanliang',
    'supply_shortage',
    true,
    (card, room, self) =>
      (card.type === CardType.Basic || card.type === CardType.Equip) &&
      room.effectiveColor(card, self) === Color.Black,
  );
  return {
    ...base,
    trickDistanceLimit: (self, card) =>
      self === owner && card.objectName === 'supply_shortage' ? 1 : 0,
  };
}

/** 火计（卧龙诸葛亮）：红色手牌当【火攻】使用（仅手牌）。 */
function huoji(owner: Player): TriggerSkill {
  return playableViewAs(
    owner,
    'huoji',
    'fire_attack',
    false,
    (card, room, self) => room.effectiveColor(card, self) === Color.Red,
  );
}

/**
 * 连环（庞统）：梅花手牌当【铁索连环】**使用**或**重铸**。
 * 重铸候选带 `recast: true`（同一张子牌、另一张虚拟牌），由 `playPhase` 交给 `Room.recast` 处理。
 */
function lianhuan(owner: Player): TriggerSkill {
  return defineSkill({
    name: 'lianhuan',
    events: [],
    frequency: Frequency.NotFrequent,
    triggerable: () => [],
    extraUsableCards: (room, player) => {
      if (player !== owner || !owner.alive || owner.phase !== Phase.Play) return [];
      const out: Card[] = [];
      for (const card of owner.hand) {
        if (room.effectiveSuit(card, owner) !== Suit.Club) continue;
        const use = room.createVirtualCard('iron_chain', CardType.Trick, [card]);
        use.viewAsSkill = 'lianhuan';
        out.push(use);
        const recast = room.createVirtualCard('iron_chain', CardType.Trick, [card]);
        recast.viewAsSkill = 'lianhuan';
        recast.recast = true;
        out.push(recast);
      }
      return out;
    },
  });
}

/**
 * 观星（诸葛亮）：准备阶段开始时可选观看牌堆顶 X 张（X = 存活角色数，至多 5），
 * 任意数量任意顺序置顶、其余任意顺序置底。公开日志只记张数，不泄牌名。
 */
function guanxing(owner: Player): TriggerSkill {
  return defineSkill({
    name: 'guanxing',
    events: [Event.PhaseStart],
    frequency: Frequency.NotFrequent,
    triggerable: (_ev, _payload, _room, target) =>
      target === owner && owner.alive && owner.phase === Phase.Start ? [owner] : [],
    cost: async (_ev, _payload, room, askWho) => room.askForSkillInvoke(askWho, 'guanxing'),
    effect: async (_ev, _payload, room) => {
      if (!owner.alive || owner.phase !== Phase.Start) return false;
      const aliveCount = room.players.filter((player) => player.alive).length;
      const x = Math.min(5, aliveCount);
      const cards = room.takeFromDrawPile(x);
      if (!cards.length) return false;
      const answer = await room.askForGuanxing(owner, { cards: [...cards], reason: 'guanxing' });
      room.arrangeDrawPile(answer.top, answer.bottom);
      await room.notify(Notify.SkillUsed, {
        player: owner,
        skill: 'guanxing',
        detail: {
          phase: 'arrange',
          x,
          viewed: cards.length,
          top: answer.top.length,
          bottom: answer.bottom.length,
        },
      });
      return false;
    },
  });
}

// ── 不屈（周泰，旧经典 Chibi wind.cpp Buqu / BuquRemove） ─────────────────────

/** 不屈牌里出现重复的点数（升序）；空数组 = 点数全不同 */
export function buquDuplicateNumbers(cards: readonly Card[]): number[] {
  const counts = new Map<number, number>();
  for (const card of cards) counts.set(card.number, (counts.get(card.number) ?? 0) + 1);
  return [...counts.entries()]
    .filter(([, count]) => count > 1)
    .map(([number]) => number)
    .sort((a, b) => a - b);
}

/** 从不屈区弃置若干张：先进弃牌堆，再从武将牌上的不屈区移除 */
async function discardBuquCards(
  room: Room,
  owner: Player,
  cards: readonly Card[],
  reason: MoveReason,
): Promise<Card[]> {
  const present: Card[] = [];
  for (const card of cards) {
    const at = owner.buquCards.findIndex((each) => each.id === card.id);
    if (at < 0) continue;
    present.push(card);
    owner.buquCards.splice(at, 1);
  }
  if (!present.length) return [];
  await moveCardsAtomic(room, {
    cardIds: present.map((card) => card.id),
    from: owner,
    fromPlace: Place.Special,
    toPlace: Place.DiscardPile,
    reason: { reason, playerId: owner.name, skillName: 'buqu' },
  });
  return present;
}

/**
 * 亮不屈牌：体力每被扣减 1 点需要 1 张（累计应有 `1 - hp` 张，已有的不重复亮）。
 * 亮出的时刻即濒死状态——由调用它的 Dying 事件之后照常进入求桃流程。
 */
async function revealBuquCards(room: Room, owner: Player): Promise<boolean> {
  const need = 1 - owner.hp;
  const n = need - owner.buquCards.length;
  if (n <= 0) return true;
  // takeFromDrawPile 内部逐张 drawOne，牌堆空会先洗回弃牌堆；只有两堆合计不足 n 张才会短少
  const drawn = room.takeFromDrawPile(n);
  const complete = drawn.length === n;
  if (drawn.length) {
    await moveCardsAtomic(room, {
      cardIds: drawn.map((card) => card.id),
      to: owner,
      toPlace: Place.Special,
      toPileName: 'buqu',
      reason: { reason: MoveReason.Put, playerId: owner.name, skillName: 'buqu' },
    });
    owner.buquCards.push(...drawn);
  }
  await room.notify(Notify.SkillUsed, {
    player: owner,
    skill: 'buqu',
    detail: {
      phase: 'reveal',
      hp: owner.hp,
      need,
      revealed: drawn,
      all: [...owner.buquCards],
      duplicates: buquDuplicateNumbers(owner.buquCards),
      ...(complete ? {} : { shortfall: true }),
    },
  });
  return complete;
}

/**
 * 移除多余的不屈牌（Chibi BuquRemove）：
 * 体力 > 0 → 全部弃置；体力 <= 0 → 保留 `1 - hp` 张，多出的由周泰自己逐张选择弃置。
 */
async function removeExcessBuquCards(room: Room, owner: Player): Promise<void> {
  if (!owner.alive || !owner.buquCards.length) return;
  const need = 1 - owner.hp;
  if (need <= 0) {
    const cards = [...owner.buquCards];
    const moved = await discardBuquCards(room, owner, cards, MoveReason.Discard);
    if (moved.length) {
      await room.notify(Notify.SkillUsed, {
        player: owner,
        skill: 'buqu',
        detail: { phase: 'clear', hp: owner.hp, cards: moved },
      });
    }
    return;
  }
  const toRemove = owner.buquCards.length - need;
  for (let i = 0; i < toRemove; i += 1) {
    if (!owner.buquCards.length) break;
    const chosen = await room.askForCardChosen(owner, {
      target: owner,
      visible: [...owner.buquCards],
      handCount: 0,
      reason: 'buqu',
    });
    if (!chosen) break;
    const moved = await discardBuquCards(room, owner, [chosen], MoveReason.Discard);
    if (!moved.length) break;
    await room.notify(Notify.SkillUsed, {
      player: owner,
      skill: 'buqu',
      detail: { phase: 'discard', hp: owner.hp, cards: moved, remain: [...owner.buquCards] },
    });
  }
}

/** G2-02 防御性清理：失去不屈技能后仍残留的不屈牌（如断肠后又被回复到正体力）进弃牌堆并记日志 */
export async function clearStaleBuquCards(room: Room, owner: Player): Promise<void> {
  if (!owner.alive || owner.hp <= 0 || owner.hasSkill('buqu') || !owner.buquCards.length) return;
  const moved = await discardBuquCards(room, owner, [...owner.buquCards], MoveReason.Discard);
  if (moved.length) {
    await room.notify(Notify.SkillUsed, {
      player: owner,
      skill: 'buqu',
      detail: { phase: 'clear', hp: owner.hp, cards: moved, stale: true },
    });
  }
}

/**
 * 不屈（周泰）：锁定/触发。事件分工照 Chibi wind.cpp：
 *  - `Dying`：亮出需要的不屈牌（n = 1 - hp - 已有不屈牌数）；
 *  - `AskForPeachesDone`：先移除多余牌；体力 > 0 则正常获救；体力 <= 0 时若点数全不同，
 *    由周泰选择「alive（不死）/ dead（放弃）」（AI 总选 alive）；有重复点数 → 进入正常死亡；
 *  - `HpRecover`（不在濒死求桃中）：回复后移除多余的不屈牌。
 */
function buqu(owner: Player): TriggerSkill {
  // G2-01：本次濒死亮牌时牌堆+弃牌堆不足所需张数 → 不能把「空/不足」当点数全不同而免死
  let shortfall = false;
  return defineSkill({
    name: 'buqu',
    events: [Event.Dying, Event.AskForPeachesDone, Event.HpRecover],
    frequency: Frequency.Compulsory,
    triggerable: (ev, payload, _room, target) => {
      if (ev === Event.Dying || ev === Event.AskForPeachesDone) {
        const dying = payload as DyingStruct;
        return target === owner && dying.who === owner && owner.alive ? [undefined] : [];
      }
      if (ev === Event.HpRecover) {
        const recover = payload as HpRecoverStruct;
        return recover.player === owner && owner.alive && !owner.dying ? [undefined] : [];
      }
      return [];
    },
    effect: async (ev, payload, room) => {
      if (ev === Event.Dying) {
        shortfall = false;
        if (owner.alive && owner.hp <= 0) {
          const complete = await revealBuquCards(room, owner);
          if (!complete) shortfall = true;
        }
        return false;
      }
      if (ev === Event.HpRecover) {
        await removeExcessBuquCards(room, owner);
        return false;
      }
      // AskForPeachesDone
      if (!owner.alive || (payload as DyingStruct).who !== owner) return false;
      await removeExcessBuquCards(room, owner);
      if (!owner.alive || owner.hp > 0) return false;
      // G2-01：未亮足 1 - hp 张（本次亮牌短少或任何原因持有不足）→ 不屈不能成立，正常死亡
      const need = 1 - owner.hp;
      if (shortfall || owner.buquCards.length < need) {
        shortfall = false;
        await room.notify(Notify.SkillUsed, {
          player: owner,
          skill: 'buqu',
          detail: { phase: 'shortfall', hp: owner.hp, need, have: owner.buquCards.length, cards: [...owner.buquCards] },
        });
        return false;
      }
      const duplicates = buquDuplicateNumbers(owner.buquCards);
      if (duplicates.length) {
        await room.notify(Notify.SkillUsed, {
          player: owner,
          skill: 'buqu',
          detail: { phase: 'duplicate', hp: owner.hp, numbers: duplicates, cards: [...owner.buquCards] },
        });
        return false;
      }
      const choice = await room.askForChoice(owner, {
        skill: 'buqu',
        choices: ['alive', 'dead'],
        data: { hp: owner.hp, cards: [...owner.buquCards] },
      });
      const alive = choice === 'alive';
      await room.notify(Notify.SkillUsed, {
        player: owner,
        skill: 'buqu',
        detail: { phase: alive ? 'alive' : 'dead', hp: owner.hp, cards: [...owner.buquCards] },
      });
      return alive;
    },
  });
}

export const BATCH8_SKILL_FACTORIES: Readonly<Record<string, (owner: Player) => TriggerSkill>> = {
  buqu,
  guanxing,
  duanliang,
  lianhuan,
  huoji,
};
