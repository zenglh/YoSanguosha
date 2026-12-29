/** 引擎的公开入口。web 层与测试只从这里 import。 */

// 牌型行为的注册是**副作用**：注册表是模块级全局，没有自动发现。这个引入让所有
// 从 index 进入的使用者（web 层、测试）都拿到已注册的牌型——去掉它，牌会静默地
// 退回默认牌型（「能出但什么都不做」）。见 `cards/basic.ts` 顶部。
import './cards/basic';
import './cards/tricks';
import './cards/equips';

export * from './types';
export * from './event';
export * from './agent';
export * from './presenter';
export * from './rng';
export { Player } from './player';
export { Room } from './room';
export type { RoomConfig } from './room';
export { DEFAULT_PHASES, playPhases } from './phase';
// 下面这几个是**模块级**的引擎操作，与 `Room` 上的同名薄方法是一回事。今天的调用方一律
// 走 `room.xxx(...)`（牌型、测试、web 层都是），这里的导出是给「拿不到 Room 的调用方」
// 留的入口（M2 的技能模块、将来搬到 Node 的服务端）。别因为暂时没人用就当死代码删掉。
export { damage, loseHp, recover } from './damage';
export { killPlayer } from './dying';
export { judge, judgeGood, retrial } from './judge';
export { applyLordBonus, assignRoles, rolesFor } from './identity';
export { GENERAL_TABLE, generalOf, landGeneral, selectGenerals } from './general';
// 开局编排：把牌堆/身份/武将/发牌/开始按正确顺序串起来（web 层与测试从这里开一局）
export { START_HAND, startSession } from './session';
export type { GeneralEntry } from './general';
export { createLordSkill, grantLordSkill } from './lord-skills';
export { createGeneralSkill, grantGeneralSkills } from './general-skills';
export { playPhase } from './play-phase';
export { proceedPhase, discardExcess } from './gamerule';
export { CARD_TABLE, buildStandardDeck } from './deck';
export type { CardEntry } from './deck';
export {
  aggregateNumber,
  aggregateSuit,
  collectSubcards,
  getEffectiveId,
  getSubcards,
  isVirtualCard,
} from './card';
export { WrappedCard } from './wrapped-card';
export { cardDefOf, defaultCardDef, registerCardDef } from './card-def';
export type { CardDef } from './card-def';
export { canSelectTarget, redirectTarget, sortByActionOrder } from './card-use';
export type { CardCandidate } from './card-use';
export { ExpPattern, expPatternOf } from './exp-pattern';
export { compileLimitation, matchesLimitation } from './card-limitation';
export type { CardLimitationRule } from './card-limitation';
export { EQUIP_TABLE, equipOf, weaponRangeOf } from './equipment';
export { EQUIPMENT_SKILLS, equipSkillOf, registerEquipSkill } from './equipment-skills';
export type { EquipEntry } from './equipment';
export {
  breakDownCardMoves,
  forEachCard,
  fromPileAt,
  fromPlaceAt,
  mergeMoves,
  moveCardTo,
  moveCards,
  moveCardsAtomic,
  obtainCard,
  separateMoves,
  spliceCard,
  throwCard,
} from './card-moves';
