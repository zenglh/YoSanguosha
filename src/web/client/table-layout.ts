/**
 * phase50 · 牌桌比例与环周坐席纯布局。Table.mount / ResizeObserver 只读结果写 CSS 变量与每席坐标；
 * 无 DOM/窗口/计时/随机，Node 可直接穷举 1..7 对手与验收视口。
 *
 * 设计合同：
 * - owner 2027-01-01 追加：对手不再排成一排/两排横列在顶部；以中央出牌舞台为中心，座位沿牌桌四周环周散列。
 *   自己保持左下。座次映射沿用 orderFrom 的行动顺序，只改呈现坐标，不改 seat/action 顺序。
 * - 座位武将退居配角；牌堆/弃牌与同档武将等尺度，位于环内中央舞台两侧；中央出牌展示是最大图幅。
 * - 手牌安全区与自栏高度同源，保证选中/悬停/焦点环完整在滚动盒可见区内。
 */
export type SeatDensity = 'roomy' | 'compact' | 'dense';
export type TableTier = 'fluid' | 'dense' | 'narrow';
export type RingSlotKind = 'top' | 'top-center' | 'side-low';

/** 一个对手座位的环周落点（.tile 外框左上角，CSS px；judge 纸带由 CSS 相对 tile 向上延伸）。 */
export interface RingSlot {
  readonly index: number;
  readonly x: number;
  readonly y: number;
  readonly slot: RingSlotKind;
}

export interface TableStageLayout {
  readonly tier: TableTier;
  readonly density: SeatDensity;
  readonly opponentCount: number;
  readonly stageWidth: number;
  readonly stageHeight: number;
  /** 对手整卡外框宽/高（narrow 的 6–8 人紧凑档对手略缩到 96，自将仍 118）。 */
  readonly foeCardW: number;
  readonly artH: number;
  /** 座位最大占位高（fluid 预留可选装备小牌行，dense/narrow 只到名签行）；环周防重叠按它核算。 */
  readonly foeTileH: number;
  readonly metaW: number;
  readonly nameFs: number;
  /** 自己整卡外框宽/高。 */
  readonly selfW: number;
  readonly selfH: number;
  readonly playW: number;
  readonly playH: number;
  readonly playShrinkW: number;
  readonly playShrinkH: number;
  /** 同一时刻两张出牌（使用 + 响应）：fluid/dense 收小并上下叠标签；narrow 保持列式纸签。 */
  readonly playMultiW: number;
  readonly playMultiH: number;
  readonly playMultiStacked: boolean;
  /** 多牌/出牌展示与标题各自的垂直带顶（窄屏空闲档标题下移到顶排座位之下，避免压座位）。 */
  readonly playMultiTop: number;
  readonly playMultiInset: number;
  readonly titleTop: number;
  readonly pileW: number;
  readonly pileH: number;
  /** 顶排内列座位的左起 x（=侧席外列 + 对手卡宽 + 间隙）；环周座位仍按它排布，phase51 起不再等于牌堆位置。 */
  readonly pileInset: number;
  /**
   * phase51：牌堆/弃牌左堆距舞台左边 x（右堆镜像 = stageWidth - pileX - pileW）。
   * 在 phase50 的 pileInset 基础上向环心内收：fluid/dense 以中央出牌展示（单张含纸签/双张最宽）的净距为约束取最靠舞台中心的安全位置，
   * narrow 在两侧外低席与中央出牌面之间等距居中。外低两席与环周落点不变。
   */
  readonly pileX: number;
  readonly handW: number;
  readonly selfbarH: number;
  readonly infoH: number;
  /** 出牌展示/标题/判定签所在垂直区域：top 为绝对 top，底边用动态提示条栈（--m3-bb/--m3-bh）。 */
  readonly bandTop: number;
  readonly bandBottomOffset: number;
  readonly bannerBottomOffset: number;
  readonly bannerSingleH: number;
  readonly bannerExtraLineH: number;
  /** 两侧牌堆容器 top / bottom 距舞台底。 */
  readonly pilesTop: number;
  readonly pilesBottomOffset: number;
  readonly handSafeTop: number;
  readonly handSafeX: number;
  readonly handSafeBottom: number;
  readonly handLiftHover: number;
  readonly handLiftSelected: number;
  /**
   * phase52：右下技能决策签底边距舞台底 CSS px（写入 --p52-dock-bottom）。
   * fluid/dense 锚在手牌滚动盒上缘之上 4px（不压任何手牌/选中上浮）。
   * narrow 的确认/取消横排在自栏顶行（无竖向空间放两行签），改为单行横签放在牌堆底与信息条顶之间的净空带：
   * 签底 = 信息条顶上方 3px（距舞台底 selfbarH + infoH + 2）。
   */
  readonly dockBottomOffset: number;
  /** 环周座位（按 orderFrom 对手顺序 index 0..N-1，顺时针从自己左下起绕行）。 */
  readonly ring: readonly RingSlot[];
}

const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(value, max));
const round1 = (value: number): number => Math.round(value * 10) / 10;
const safeDim = (value: number, fallback: number): number => (Number.isFinite(value) && value > 0 ? value : fallback);

/** 原版整卡外框高：width 含 border1+padding6 两侧，内部 200:290。 */
function artOuterHeight(width: number): number {
  return round1(((width - 14) * 1.45) + 14);
}
/** 手牌外层高：padding2+2、原版 93:130 牌面、底部花色点数条 suitH。 */
function handCardOuterHeight(width: number, suitH: number): number {
  return round1(((width - 4) * (130 / 93)) + 2 + suitH);
}

interface TopRail {
  readonly left: number;
  readonly right: number;
}
/** n 个顶排座位在 [left,right] 区间内等距；返回每个座位外框左上 x。 */
function spreadTopRail(n: number, rail: TopRail): number[] {
  if (n <= 0) return [];
  if (n === 1) return [round1((rail.left + rail.right) / 2)];
  const step = (rail.right - rail.left) / (n - 1);
  return Array.from({ length: n }, (_, i) => round1(rail.left + step * i));
}

export function layoutTableStage(opponentCount: number, stageWidth: number, stageHeight: number): TableStageLayout {
  const count = Math.max(0, Math.min(7, Number.isFinite(opponentCount) ? Math.trunc(opponentCount) : 0));
  const width = safeDim(stageWidth, 1296);
  const height = safeDim(stageHeight, 900);
  const tier: TableTier = width >= 900 ? 'fluid' : width >= 620 ? 'dense' : 'narrow';
  const density: SeatDensity = width >= 1240 ? 'roomy' : width >= 720 ? 'compact' : 'dense';
  const base = { tier, density, opponentCount: count, stageWidth: width, stageHeight: height };

  if (tier === 'fluid') {
    const ultra = width >= 2100;
    const figCap = ultra ? 196 : 176;
    const playCap = ultra ? 224 : 196;
    const handCap = ultra ? 132 : 122;
    const foeTop = Math.round(clamp(height * 0.072, 52, 96));
    const sideMargin = Math.round(clamp(width * 0.018, 18, 24));
    const sideGap = Math.round(clamp(width * 0.009, 10, 14));
    let figW = Math.round(clamp(Math.min(width * 0.111, height * 0.22), 126, figCap));
    // 7 对手五席顶排：空间不足时逐像素收图幅，保证顶排座位不互压（不改自将/牌堆尺度预算）。
    if (count === 7) {
      while (figW > 112) {
        const inset = sideMargin + figW + sideGap;
        const span = width - 2 * inset - figW;
        if (span / 4 - figW >= 8) break;
        figW -= 1;
      }
    }
    const artH = artOuterHeight(figW);
    const handW = Math.round(clamp(Math.min(width * 0.075, height * 0.118), 94, handCap));
    const handH = 18 + handCardOuterHeight(handW, 20) + 4;
    const selfbarH = round1(Math.max(artH + 14, handH + 26 + 7 + 4));
    const infoH = 34;
    const bannerBottomOffset = round1(selfbarH - 1 + infoH + 8);
    const bannerSingleH = 24;
    const bannerExtraLineH = 22;
    const bandBottomOffset = round1(bannerBottomOffset + bannerSingleH + 4);
    const pileW = figW;
    const pileH = round1(figW * (130 / 93));
    const pileInset = sideMargin + figW + sideGap;
    const nameFs = Math.round(clamp(figW * 0.135, 18, 24));
    const nameRowH = Math.max(23, Math.round(nameFs * 1.2 * 10) / 10);
    const tileMaxH = round1(artH + 3 + nameRowH + 4 + 36.5); // 原版整卡 + 姓名/身份行 + 可选的 4 张 26px 宽原版装备小牌
    const arenaGap = Math.round(clamp((height - 716) * 0.08, 2, 8));
    const infoTop = height - selfbarH + 1 - infoH;
    const topBottom = foeTop + tileMaxH;
    const pilesTop = round1(topBottom + arenaGap);
    const pilesBottomOffset = round1(height - (infoTop - arenaGap));
    const playBottomY = height - bandBottomOffset;
    const blocked = !(count === 0 || count === 1 || count === 2 || count === 4);
    const basePlayW = Math.round(clamp(Math.min(width * 0.1375, height * 0.285), 146, playCap));
    let playW = basePlayW;
    let bandTop: number;
    if (blocked) {
      bandTop = pilesTop;
      const availH = playBottomY - bandTop;
      const maxW = Math.floor((availH - 4) / 1.405);
      playW = Math.max(60, Math.min(basePlayW, maxW));
    } else {
      const baseH = round1(basePlayW * 1.405);
      // 中央无顶排座位遮挡（1/2/4 对手）：出牌主角尽量与两侧牌堆同轴居中；空间不足时底边锚在提示条上方。
      const maxTop = round1(playBottomY - baseH);
      const pilesCenter = (pilesTop + (height - pilesBottomOffset)) / 2;
      bandTop = round1(Math.max(foeTop, Math.min(maxTop, pilesCenter - baseH / 2)));
    }
    const playH = round1(playW * 1.405);
    const shrinkW = 15;
    const regionH = playBottomY - bandTop;
    const innerL = pileInset;
    const innerR = width - pileInset - figW;
    const centerX = round1((width - figW) / 2);
    const outerL = sideMargin;
    const outerR = round1(width - sideMargin - figW);
    const lowerY = round1(infoTop - 10 - tileMaxH);
    const rail: TopRail = { left: innerL, right: innerR };
    const ring: RingSlot[] = [];
    const push = (x: number, y: number, slot: RingSlotKind): void => { ring.push({ index: ring.length, x: round1(clamp(x, 0, Math.max(0, width - figW))), y: round1(clamp(y, 0, Math.max(0, height - tileMaxH))), slot }); };
    if (count === 1) push(innerR, foeTop, 'top');
    else if (count === 2) { push(innerL, foeTop, 'top'); push(innerR, foeTop, 'top'); }
    else if (count === 3) { push(outerL, lowerY, 'side-low'); push(centerX, foeTop, 'top-center'); push(outerR, lowerY, 'side-low'); }
    else if (count >= 4) {
      push(outerL, lowerY, 'side-low');
      const nTop = count === 4 ? 2 : count - 2; // 5 人：3 顶排；6 人：4；7 人：5
      for (const x of spreadTopRail(nTop, rail)) push(x, foeTop, count >= 5 && x === centerX ? 'top-center' : 'top');
      push(outerR, lowerY, 'side-low');
    }
    // phase51 牌堆内收：先按 phase50 原两侧位置算多卡最大图幅（保持既有图幅合同不变），
    // 再以「最宽中央展示体裁（单张含最长方向纸签 / 两张收小叠签）」为中央保留区，把两堆推到紧邻该区的位置。
    const availW0 = width - 2 * (pileInset + pileW + 12);
    const multiMaxByH = Math.floor((regionH - 4 - 42) / 1.405);
    const multiW0 = Math.max(54, Math.min(playW, multiMaxByH, Math.floor((availW0 - 24) / 2)));
    const playGap = 24;
    const labelGap = 10;
    const dirLabelMax = 132; // style.css fluid：.playzone .pc .dir max-width:132px
    const singleNeed = playW + labelGap + dirLabelMax;
    const centralNeed = Math.max(singleNeed, 2 * multiW0 + playGap);
    const zoneLeft = width / 2 - centralNeed / 2;
    const fluidInnerGap = 28; // 牌堆内缘到最宽中央体裁外缘的最小净距
    const maxPileX = zoneLeft - fluidInnerGap - pileW;
    const pileX = round1(Math.max(pileInset, Math.min(maxPileX, width / 2 - pileW)));
    const availW = width - 2 * (pileX + pileW + 12);
    const multiMaxByW = Math.floor((availW - 24) / 2);
    const playMultiW = Math.max(54, Math.min(playW, multiMaxByH, multiMaxByW));
    return {
      ...base,
      foeCardW: figW, artH, foeTileH: tileMaxH, metaW: Math.round(clamp(figW * 0.68, 94, 116)), nameFs,
      selfW: figW, selfH: artH, playW, playH, playShrinkW: shrinkW, playShrinkH: round1(shrinkW * 1.405),
      playMultiW, playMultiH: round1(playMultiW * 1.405), playMultiStacked: true,
      playMultiTop: bandTop, playMultiInset: round1(pileX + pileW + 12), titleTop: bandTop,
      pileW, pileH, pileInset, pileX, handW, selfbarH, infoH, bandTop, bandBottomOffset,
      bannerBottomOffset, bannerSingleH, bannerExtraLineH, pilesTop, pilesBottomOffset,
      handSafeTop: 18, handSafeX: 8, handSafeBottom: 4, handLiftHover: -4, handLiftSelected: -6, ring,
      dockBottomOffset: round1(7 + handH + 4),
    };
  }

  if (tier === 'dense') {
    // 5–7 对手（6–8 人调试局）在 1024 档改用 96 宽紧凑对手，两排错层围合；1–4 对手保持 118。
    const compactFoes = count >= 5;
    const figW = compactFoes ? 96 : 118;
    const railW = 118; // 自将/牌堆尺度仍按常规档
    const artH = artOuterHeight(figW);
    const handW = 72;
    const handH = 16 + handCardOuterHeight(handW, 20) + 2;
    const selfbarH = round1(Math.max(handH + 20 + 2 + 7 + 6, artOuterHeight(railW) + 11));
    const infoH = 28;
    const bannerBottomOffset = round1(selfbarH - 1 + infoH + 8);
    const bannerSingleH = 21;
    const bannerExtraLineH = 17;
    const bandBottomOffset = round1(bannerBottomOffset + bannerSingleH + 4);
    const foeTop = Math.round(clamp(height * 0.072, 44, 64));
    const tileH = artH + 23;
    const arenaGap = 4;
    const pilesTop = round1(foeTop + tileH + arenaGap);
    const infoTop = height - selfbarH + 1 - infoH;
    const pilesBottomOffset = round1(height - (infoTop - arenaGap));
    const bandTop = pilesTop;
    const playBottomY = height - bandBottomOffset;
    const regionH = playBottomY - bandTop;
    const playW = Math.round(clamp(Math.min(width * 0.1375, height * 0.285), 84, 132));
    const playH = round1(playW * 1.405);
    const sideMargin = 12;
    const sideGap = Math.round(clamp(width * 0.012, 8, 12));
    const inset = compactFoes ? 132 : sideMargin + figW + sideGap; // 紧凑对手外列 32..128/671..767，118 宽牌堆嵌在其间 132..250/549..667
    const outerL = sideMargin;
    const outerR = round1(width - sideMargin - figW);
    const centerX = round1((width - figW) / 2);
    const lowerY = round1(infoTop - 6 - tileH);
    const ring: RingSlot[] = [];
    const push = (x: number, y: number, slot: RingSlotKind): void => { ring.push({ index: ring.length, x: round1(clamp(x, 0, Math.max(0, width - figW))), y: round1(clamp(y, 0, Math.max(0, height - tileH))), slot }); };
    if (compactFoes) {
      // 96 宽紧凑对手：顶排 count-2（3/4/5）席沿 [32, W-32-96] 等距，外侧低位两席与首尾同列向下错层；
      // 低位两席的判定纸带由 CSS 移到本卡名签之下，不向上伸进顶排。
      const cMargin = 32;
      const cL = cMargin;
      const cR = round1(width - cMargin - figW);
      const cCenter = round1((width - figW) / 2);
      const cLowerY = Math.min(round1(foeTop + tileH + 4), round1(infoTop - 6 - tileH));
      push(cL, cLowerY, 'side-low');
      for (const x of spreadTopRail(count - 2, { left: cL, right: cR })) push(x, foeTop, x === cCenter ? 'top-center' : 'top');
      push(cR, cLowerY, 'side-low');
    } else if (count === 1) push(outerR, foeTop, 'top');
    else if (count === 2) { push(outerL, foeTop, 'top'); push(outerR, foeTop, 'top'); }
    else if (count === 3) { push(outerL, lowerY, 'side-low'); push(centerX, foeTop, 'top-center'); push(outerR, lowerY, 'side-low'); }
    else if (count === 4) {
      push(outerL, lowerY, 'side-low');
      const span = outerR - outerL;
      push(outerL + span / 3, foeTop, 'top');
      push(outerL + (span * 2) / 3, foeTop, 'top');
      push(outerR, lowerY, 'side-low');
    }
    const pileW = railW;
    const pileH = round1(pileW * (130 / 93));
    // phase51 牌堆内收（dense）：dense 档横向最紧。先按原两侧位置求多卡图幅，再为最宽中央展示体裁留净距，
    // 把两堆向中心推到紧邻中央带两侧；外低两席（含紧凑档）位置不变。
    const availW0 = width - 2 * (inset + pileW + 12);
    const multiMaxByH = Math.floor((regionH - 3 - 36) / 1.405);
    const multiW0 = Math.max(54, Math.min(playW, multiMaxByH, Math.floor((availW0 - 18) / 2)));
    const playGap = 18;
    const labelGap = 8;
    const dirLabelMax = 98; // style.css dense：.playzone .pc .dir max-width:98px
    const centralNeed = Math.max(playW + labelGap + dirLabelMax, 2 * multiW0 + playGap);
    const zoneLeft = width / 2 - centralNeed / 2;
    const denseInnerGap = 14; // 紧凑档仍留出可见留白间隙，同时给中央体裁净距
    const maxPileX = zoneLeft - denseInnerGap - pileW;
    const pileX = round1(Math.max(inset, Math.min(maxPileX, width / 2 - pileW)));
    const availW = width - 2 * (pileX + pileW + 12);
    const multiMaxByW = Math.floor((availW - 18) / 2);
    const playMultiW = Math.max(54, Math.min(playW, multiMaxByH, multiMaxByW));
    return {
      ...base,
      foeCardW: figW, artH, foeTileH: tileH, metaW: figW, nameFs: 16,
      selfW: railW, selfH: artOuterHeight(railW), playW, playH, playShrinkW: 16, playShrinkH: round1(16 * 1.405),
      playMultiW, playMultiH: round1(playMultiW * 1.405), playMultiStacked: true,
      playMultiTop: bandTop, playMultiInset: round1(pileX + pileW + 12), titleTop: bandTop,
      pileW, pileH, pileInset: inset, pileX, handW, selfbarH, infoH, bandTop, bandBottomOffset,
      bannerBottomOffset, bannerSingleH, bannerExtraLineH, pilesTop, pilesBottomOffset,
      handSafeTop: 16, handSafeX: 8, handSafeBottom: 2, handLiftHover: -4, handLiftSelected: -6, ring,
      dockBottomOffset: round1(6 + handH + 4),
    };
  }

  // ── narrow：800×600。1–4 对手保持 118 卡；6–8 人（5–7 对手）对手收为 96，顶排最多五席 + 外侧低位两席围合。 ──
  const selfW = 118;
  const selfH = artOuterHeight(selfW);
  const compactFoes = count >= 5;
  const foeW = compactFoes ? 96 : 118;
  const artH = artOuterHeight(foeW);
  const handW = 70;
  const handH = 16 + handCardOuterHeight(handW, 18) + 2;
  const selfbarH = Math.ceil(Math.max(handH + 16 + 1 + 5 + 37, selfH + 11));
  const infoH = 28;
  const bannerBottomOffset = round1(selfbarH - 1 + infoH + 8);
  const bannerSingleH = 20;
  const bannerExtraLineH = 17;
  const bandBottomOffset = round1(bannerBottomOffset + bannerSingleH + 4);
  const foeTop = 42;
  const tileH = artH + 23;
  const infoTop = height - selfbarH + 1 - infoH;
  // narrow 两侧牌堆 82×114.7：比 118 座位略小一档，但仍远大于 phase49 的 38px 小图；
  // 腾出的纵向空间让单行提示条可横跨两侧下方，不被牌堆挤成竖排换行。
  const pileW = 82;
  const pileH = round1(pileW * (130 / 93));
  const outerMargin = compactFoes ? 32 : 6;
  const sideGap = compactFoes ? 10 : 8;
  const pileInset = outerMargin + foeW + sideGap;
  const arenaGap = 4;
  const pilesTop = round1(foeTop + tileH + arenaGap);
  const pilesBottomOffset = round1(height - (infoTop - arenaGap));
  const playBottomY = height - bandBottomOffset;
  const blocked = count === 3 || count >= 5;
  const basePlayW = Math.round(clamp(Math.min(width * 0.1375, height * 0.285), 70, 104));
  let playW = basePlayW;
  let bandTop: number;
  if (blocked) {
    bandTop = pilesTop;
    if (count === 3) playW = Math.max(56, Math.min(basePlayW, Math.floor((playBottomY - bandTop - 4 - 32) / 1.405)));
  } else {
    bandTop = foeTop;
  }
  const playH = round1(playW * 1.405);
  const shrinkW = 11;
  const ring: RingSlot[] = [];
  const push = (x: number, y: number, slot: RingSlotKind): void => { ring.push({ index: ring.length, x: round1(clamp(x, 0, Math.max(0, width - foeW))), y: round1(clamp(y, 0, Math.max(0, height - tileH))), slot }); };
  if (compactFoes) {
    // 对手 96 宽：顶排 n_top=count-2（3/4/5 席）沿 [32, W-32-96] 等距；外侧低位两席与顶排首尾同列、纵向错层。
    const outerL = outerMargin;
    const outerR = round1(width - outerMargin - foeW);
    const topBottom = foeTop + tileH;
    const lowerY = Math.min(round1(topBottom + 4), round1(infoTop - 6 - tileH));
    const xs = spreadTopRail(count - 2, { left: outerL, right: outerR });
    push(outerL, lowerY, 'side-low');
    for (const x of xs) push(x, foeTop, x === round1((width - foeW) / 2) ? 'top-center' : 'top');
    push(outerR, lowerY, 'side-low');
  } else {
    const outerL = outerMargin;
    const outerR = round1(width - outerMargin - foeW);
    const innerL = pileInset;
    const innerR = width - pileInset - foeW;
    const centerX = round1((width - foeW) / 2);
    const lowerY = round1(infoTop - 6 - tileH);
    if (count === 1) push(innerR, foeTop, 'top');
    else if (count === 2) { push(innerL, foeTop, 'top'); push(innerR, foeTop, 'top'); }
    else if (count === 3) { push(outerL, lowerY, 'side-low'); push(centerX, foeTop, 'top-center'); push(outerR, lowerY, 'side-low'); }
    else if (count >= 4) { push(outerL, lowerY, 'side-low'); push(innerL, foeTop, 'top'); push(innerR, foeTop, 'top'); push(outerR, lowerY, 'side-low'); }
  }
  // phase51 牌堆内收（narrow）：800×600 横向很紧，两堆在「左外低席右缘」与「中央出牌面左缘」之间等距居中；
  // 紧凑 6–8 人档同样按外低席内缘计算。外低席/顶排/自栏尺寸均不变。
  const outerLowRightEdge = outerMargin + foeW;
  const faceLeft = width / 2 - playW / 2;
  const balancedPileX = (faceLeft + outerLowRightEdge - pileW) / 2;
  const pileX = round1(Math.max(pileInset, Math.min(balancedPileX, width / 2 - pileW)));
  return {
    ...base,
    foeCardW: foeW, artH, foeTileH: tileH, metaW: foeW, nameFs: compactFoes ? 13 : 16,
    selfW, selfH, playW, playH, playShrinkW: shrinkW, playShrinkH: round1(shrinkW * 1.405),
    playMultiW: playW, playMultiH: playH, playMultiStacked: false,
    playMultiTop: round1(foeTop + tileH), playMultiInset: round1(outerMargin + foeW), titleTop: blocked ? pilesTop : round1(foeTop + tileH),
    pileW, pileH, pileInset, pileX, handW, selfbarH, infoH, bandTop, bandBottomOffset,
    bannerBottomOffset, bannerSingleH, bannerExtraLineH, pilesTop, pilesBottomOffset,
    handSafeTop: 16, handSafeX: 6, handSafeBottom: 2, handLiftHover: -4, handLiftSelected: -6, ring,
    dockBottomOffset: round1(selfbarH + infoH + 2),
  };
}

/** 兼容旧调试/工具的座位子集；生产统一走 layoutTableStage（环周坐标见 ring）。 */
export function layoutSeatColumns(opponentCount: number, stageWidth: number, stageHeight = 900): { rows: number[]; columns: number; density: SeatDensity; cardWidth: number } {
  const m = layoutTableStage(opponentCount, stageWidth, stageHeight);
  return { rows: m.ring.length ? [m.ring.length] : [], columns: m.ring.length, density: m.density, cardWidth: m.foeCardW };
}

/**
 * phase49 M3b · 提示条换行数（纯函数）：.text 内联包围盒高度 / 行高，四舍五入至少 1 行。
 * 非浏览器布局环境（高度或行高非正/NaN）回退 1；只作 CSS 栈位（--m3-lines）排版标记，不参与业务逻辑。
 */
export function bannerLineCount(textHeight: number, lineHeight: number): number {
  if (!Number.isFinite(textHeight) || !Number.isFinite(lineHeight) || textHeight <= 0 || lineHeight <= 0) return 1;
  return Math.max(1, Math.round(textHeight / lineHeight));
}

export type FigRole = 'foe' | 'self' | 'pile' | 'play';
export function figWidthOf(layout: TableStageLayout, role: FigRole): number {
  switch (role) {
    case 'foe': return layout.foeCardW;
    case 'self': return layout.selfW;
    case 'pile': return layout.pileW;
    case 'play': return layout.playW;
  }
}
