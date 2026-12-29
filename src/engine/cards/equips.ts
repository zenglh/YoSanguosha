import { defaultCardDef, registerCardDef } from '../card-def';
import type { CardDef } from '../card-def';
import { moveCardsAtomic } from '../card-moves';
import { EQUIP_TABLE, equipOf } from '../equipment';
import { Notify } from '../presenter';
import type { Room } from '../room';
import { MoveReason, Place } from '../types';
import type { CardEffectStruct, CardUseStruct, CardsMoveStruct } from '../types';

/**
 * 17 件装备的牌型行为。**只有一个定义**——装备之间的差别全在「装进哪个槽位」，
 * 而那是从 `src/data/equips.json` 查出来的（`equipOf(objectName).slot`），不必一件一份。
 *
 * **这个文件的注册只在 `src/engine/index.ts` 被引入时生效**（同 `cards/basic.ts`）。
 */

/**
 * 装备牌：目标固定为自己，结算时**安装**。
 *
 * 安装的形状照参照 `EquipCard::use`（`standard.cpp:84-119`）：**一次原子移动带两条 move**
 * ——新牌进装备区、被替换下来的旧牌先去桌面；随后旧牌从桌面进弃牌堆。
 * 移动通道「先做完全部 remove、再做全部 add」的性质保证**先卸旧、再装新**
 * （`card-moves.ts` 的两个独立循环）。
 */
const equipCard: CardDef = {
  ...defaultCardDef,
  targetFixed: () => true,
  targetFilter: (selected, candidate, self) => selected.length === 0 && candidate === self,
  async onUse(_room: Room, use: CardUseStruct) {
    if (!use.to.length) use.to.push(use.from);
  },
  async onEffect(room: Room, effect: CardEffectStruct) {
    const entry = equipOf(effect.card.objectName);
    if (!entry) return;

    const target = effect.to;
    const previous = target.equips.get(entry.slot);
    const moves: CardsMoveStruct[] = [
      {
        cardIds: [effect.card.id],
        to: target,
        toPlace: Place.Equip,
        reason: { reason: MoveReason.Use, playerId: target.name },
      },
    ];
    if (previous) {
      moves.push({
        cardIds: [previous.id],
        from: target,
        fromPlace: Place.Equip,
        toPlace: Place.Table,
        reason: { reason: MoveReason.ChangeEquip, playerId: target.name },
      });
    }

    await moveCardsAtomic(room, moves);

    // 旧牌经桌面进弃牌堆（技能可能已经把它挪去别处了，所以先看它还在不在桌面）
    if (previous && room.getCardPlace(previous.id) === Place.Table) {
      await moveCardsAtomic(room, {
        cardIds: [previous.id],
        toPlace: Place.DiscardPile,
        reason: { reason: MoveReason.ChangeEquip, playerId: target.name },
      });
    }
    // 装备区变更：装上哪件、进了哪个槽、替换下哪张（日志据此写「替换下装备区的…」）
    await room.notify(Notify.EquipChanged, {
      player: target,
      card: effect.card,
      replaced: previous,
    });
  },
};

for (const entry of EQUIP_TABLE) {
  registerCardDef(entry.objectName, equipCard);
}
