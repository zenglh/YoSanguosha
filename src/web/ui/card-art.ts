/** phase49 M2 · 原版牌面解析单源。只返回项目 public/assets 下原始素材 URL，不处理字节、不叠加滤镜。 */
export const CARD_FACE_SRC = (objectName: string): string => `/assets/image/card/${objectName}.png`;
export const BIG_CARD_SRC = (objectName: string): string => `/assets/image/big-card/${objectName}.png`;
export const EQUIP_FALLBACK_SRC = (objectName: string): string => `/assets/image/equip/${objectName}.png`;
export const GENERAL_ART_SRC = (objectName: string): string => `/assets/image/general/${objectName}.jpg`;
export const CARD_BACK_SRC = '/assets/image/system/card-back.png';
/** 已实核 big-card 目录缺 Blade/Halberd 两张，直接走普通卡面（不先制造 404）。 */
export const NO_BIG_CARD: ReadonlySet<string> = new Set(['Blade', 'Halberd']);

/** 手牌 / 出牌区：真实大牌面优先；已知缺图回退真实普通牌面，其它运行期 error 由调用方兜底一次。 */
export function cardFaceSrc(objectName: string): string {
  return NO_BIG_CARD.has(objectName) ? CARD_FACE_SRC(objectName) : BIG_CARD_SRC(objectName);
}

/** 装备 / 延时锦囊：大牌面优先；缺失时回退项目原始 equip/delay 小图。 */
export function equipFaceSrc(objectName: string): string {
  return NO_BIG_CARD.has(objectName) ? EQUIP_FALLBACK_SRC(objectName) : BIG_CARD_SRC(objectName);
}
