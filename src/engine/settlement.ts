import { cardDefOf } from './card-def';
import { Event } from './event';
import { isSlashKey } from './player';
import type { Room } from './room';
import type { CardEffectStruct } from './types';

/**
 * 单目标结算：一次调用只管一个目标。
 *
 * 形状照参照 `Room::cardEffect`（`room.cpp:3373-3391`）。参照把「判取消」与「调 `onEffect`」
 * 写在 GameRule 的 `CardEffected` 处理器里（`gamerule.cpp:638-655`），本项目只有一个模式，
 * 直接摊平在这里（见 change 的 design.md D3）。
 *
 * 多目标的循环**不在这里**——它留在 `useCard`（照参照的循环在 `Card::use`，`card.cpp:756`）。
 *
 * **与【杀】有关的两条特殊化本 change 不做**，都留给 phase09（那时【杀】才有真实行为）：
 * ① 目标已死且这张牌不是【杀】时整段跳过（`room.cpp:3376`）；
 * ② 预置无效对【杀】不适用，杀的化解走【闪】（`gamerule.cpp:641` 的 `!isKindOf("Slash")`）。
 * 详见 design 的 Open Questions。M1 没有任何技能会置 `nullified`，也还没有伤害，两条都无可测路径。
 */

/**
 * 结算一个目标，返回 **true = 这张牌对这个目标真的生效了**。
 *
 * 注意返回值的方向：参照那一处局部变量叫 `cancel`，但它的实际语义是**反的**
 * （`room.cpp:3375-3391`：`if (!thread->trigger(...)) cancel = true;` —— 没有任何技能
 * 取消时 `cancel` 才是真），调用方也照反着用（`gamerule.cpp:199-201`：
 * `if (!on_effect) onNullified(...)`）。本项目**取正定义**，别照名字「修正」成反的。
 *
 * 顺序：先发 `CardEffected`（可拦截、负载可变）→ 看负载有没有被置为无效 → 再看这次结算
 * 是否被抵消 → 都没事才让它生效。
 */
export async function cardEffect(room: Room, effect: CardEffectStruct): Promise<boolean> {
  // 目标已阵亡 → **整段跳过**：不发通知、不让牌生效、返回「未生效」（照 `room.cpp:3376`）。
  // 唯一例外是【杀】——它对已阵亡目标仍走完流程，其伤害由伤害链自己在入口处丢弃。
  if (!effect.to.alive && !isSlashKey(effect.card.objectName)) return false;

  await room.trigger(Event.CardEffected, effect, effect.to);

  // 取消只看负载字段，不看 trigger 的返回值——返回值是「打断」语义（截断事件传播），
  // 与「这次结算取不取消」是两件事。见 spec 的「返回值不作数」。
  if (effect.nullified) return false;
  if (await room.isCanceled(effect)) return false;

  await cardDefOf(effect.card.objectName).onEffect(room, effect);
  return true;
}
