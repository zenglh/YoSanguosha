import { describe, expect, it } from 'vitest';
import { bannerLineCount, figWidthOf, layoutTableStage } from '../src/web/client/table-layout';
import type { TableStageLayout } from '../src/web/client/table-layout';

/**
 * phase50 · 牌桌比例 + 环周坐席纯布局（owner 2027-01-01 截图与追加反馈）：
 * 座位武将退居配角（宽上限 176，超宽高分屏放宽一档到 196 后仍硬封顶）；牌堆/弃牌与同档武将等尺度位于环内两翼；
 * 中央出牌展示为最大图幅；对手沿环周散列（1–7 对手），自己保持左下；手牌安全区与自栏高度同源。
 * 真实浏览器 rect/截图证据见 tmp/phase50-layout/evidence/。
 */
const VIEWS = [
  { name: '2560x1440', sw: 2230, sh: 1440, tier: 'fluid', fig: 196, play: 224, hand: 132, pile: 196 },
  { name: '1920x1080', sw: 1590, sh: 1080, tier: 'fluid', fig: 176, play: 196, hand: 119, pile: 176 },
  { name: '1920x975', sw: 1590, sh: 975, tier: 'fluid', fig: 176, play: 196, hand: 115, pile: 176 },
  { name: '1600x1000', sw: 1296, sh: 1000, tier: 'fluid', fig: 144, play: 178, hand: 97, pile: 144 },
  { name: '1600x900', sw: 1296, sh: 900, tier: 'fluid', fig: 144, play: 178, hand: 97, pile: 144 },
  { name: 'owner1600x812', sw: 1296, sh: 812, tier: 'fluid', fig: 144, play: 178, hand: 96, pile: 144 },
  { name: '1366x768', sw: 1106.5, sh: 768, tier: 'fluid', fig: 126, play: 152, hand: 94, pile: 126 },
  { name: '1280x785', sw: 1036.8, sh: 785, tier: 'fluid', fig: 126, play: 146, hand: 94, pile: 126 },
  { name: '1280x720', sw: 1036.8, sh: 720, tier: 'fluid', fig: 126, play: 146, hand: 94, pile: 126 },
  { name: '1024x640', sw: 798.7, sh: 640, tier: 'dense', fig: 118, play: 110, hand: 72, pile: 118 },
  { name: '800x600', sw: 580, sh: 600, tier: 'narrow', fig: 118, play: 80, hand: 70, pile: 82 },
] as const;

interface Rect { readonly l: number; readonly t: number; readonly r: number; readonly b: number }
const rect = (x: number, y: number, w: number, h: number): Rect => ({ l: x, t: y, r: x + w, b: y + h });
const overlapArea = (a: Rect, b: Rect): number => Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l)) * Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t));

/** 该布局下真实 CSS 的对手整卡外框、自己、牌堆、中央出牌面矩形（与 style.css phase50 段同源）。 */
function geometry(m: TableStageLayout) {
  const seats = m.ring.map((s) => ({ ...s, rect: rect(s.x, s.y, m.foeCardW, m.foeTileH) }));
  const infoTop = m.stageHeight - m.selfbarH + 1 - m.infoH;
  const selfLeft = m.tier === 'fluid' ? 18 : m.tier === 'dense' ? 12 : 8;
  const selfRect = rect(selfLeft, m.stageHeight - (m.tier === 'fluid' ? 5 : 4) - m.selfH, m.selfW, m.selfH);
  const piles = [
    rect(m.pileInset, m.pilesTop + ((m.stageHeight - m.pilesBottomOffset) - m.pilesTop - m.pileH) / 2, m.pileW, m.pileH),
    rect(m.stageWidth - m.pileInset - m.pileW, m.pilesTop + ((m.stageHeight - m.pilesBottomOffset) - m.pilesTop - m.pileH) / 2, m.pileW, m.pileH),
  ];
  const bottomY = m.stageHeight - m.bandBottomOffset;
  const faceRect = rect((m.stageWidth - m.playW) / 2, m.bandTop + (bottomY - m.bandTop - m.playH) / 2, m.playW, m.playH);
  return { seats, infoTop, selfRect, piles, bottomY, faceRect };
}

describe('phase50 · layoutTableStage 牌桌比例合同', () => {
  it('座位/自将退居配角：各验收视口图幅恰为设计值；常规封顶 176，超宽 2560/2880 放宽一档到 196 后硬封顶', () => {
    for (const v of VIEWS) {
      const m = layoutTableStage(4, v.sw, v.sh);
      expect(m.tier, v.name).toBe(v.tier);
      expect(m.foeCardW, v.name + ' foe').toBe(v.fig);
      expect(m.selfW, v.name + ' self').toBe(v.fig);
      expect(m.handW, v.name + ' hand').toBe(v.hand);
      expect(m.foeCardW).toBeLessThanOrEqual(v.name.startsWith('2560') ? 196 : 176);
      expect(m.artH).toBeCloseTo((m.foeCardW - 14) * 1.45 + 14, 1);
    }
    expect(layoutTableStage(4, 2550, 1620).foeCardW).toBe(196); // 2880×1620 实际舞台宽
    expect(layoutTableStage(4, 2550, 1620).playW).toBe(224);
    expect(layoutTableStage(4, 3200, 1600).foeCardW).toBe(196);
    expect(layoutTableStage(4, 3200, 1600).playW).toBe(224);
    // owner 实测条件：1600×812 由 phase49 的 168 降到 144（-14.3%）；1920×1080 由 214 降到 176（-17.8%）。
    expect(layoutTableStage(4, 1296, 812).foeCardW).toBeLessThan(168);
    expect(layoutTableStage(4, 1590, 1080).foeCardW).toBeLessThan(214);
  });

  it('牌堆与同档座位武将等尺度；出牌展示是桌面档最大图幅，窄屏仍显著大于 phase49 的 56px', () => {
    for (const v of VIEWS) {
      const m = layoutTableStage(4, v.sw, v.sh);
      expect(m.pileW, v.name + ' pile').toBe(v.pile);
      expect(m.playW, v.name + ' play').toBe(v.play);
      expect(m.playH).toBeCloseTo(m.playW * 1.405, 1);
      if (m.tier === 'fluid') {
        expect(m.playW, v.name).toBeGreaterThan(m.foeCardW);
        expect(m.pileW).toBe(m.foeCardW);
      } else {
        expect(m.playW).toBeGreaterThanOrEqual(m.foeCardW * 0.67);
        expect(m.pileW).toBeGreaterThanOrEqual(m.foeCardW * (m.tier === 'narrow' ? 0.69 : 0.86));
        expect(m.playW).toBeGreaterThanOrEqual(m.tier === 'dense' ? 100 : 78);
      }
      expect(m.pileH).toBeCloseTo(m.pileW * (130 / 93), 1);
      expect(figWidthOf(m, 'foe')).toBe(m.foeCardW);
      expect(figWidthOf(m, 'self')).toBe(m.selfW);
      expect(figWidthOf(m, 'pile')).toBe(m.pileW);
      expect(figWidthOf(m, 'play')).toBe(m.playW);
      if (m.tier === 'narrow') {
        expect(m.playW, v.name + ' narrow center gap').toBeLessThanOrEqual(m.ring[2]!.x - (m.ring[1]!.x + m.foeCardW));
      } else {
        const cradle = m.stageWidth - 2 * (m.pileInset + m.pileW) - 24;
        expect(cradle, v.name + ' cradle').toBeGreaterThanOrEqual(m.playW + 2 * 30);
      }
    }
  });

  it('中央带与牌堆：单张/双张出牌与放大牌堆均落在环内，不越提示条/信息条/舞台', () => {
    for (const v of VIEWS) {
      const m = layoutTableStage(4, v.sw, v.sh);
      const g = geometry(m);
      const avail = g.bottomY - m.bandTop;
      expect(g.bottomY, v.name).toBeCloseTo(m.stageHeight - m.bannerBottomOffset - m.bannerSingleH - 4, 1);
      expect(avail, v.name + ' hero face region').toBeGreaterThanOrEqual(m.playH - 0.05);
      expect(g.faceRect.t).toBeGreaterThanOrEqual(0);
      expect(g.faceRect.b).toBeLessThanOrEqual(g.bottomY + 0.05);
      // 提示多一行/两行：底边动态上移，牌面同步收窄收矮；按居中溢出半量核算，仍须让出提示条保留高度。
      for (const extra of [1, 2]) {
        const bottomExtra = g.bottomY - extra * m.bannerExtraLineH; // CSS bottom 随 --m3-bh 动态上移
        const region = bottomExtra - m.bandTop;
        const shrunkH = m.playH - extra * m.playShrinkH;
        const bottomOverflow = Math.max(0, (shrunkH - region) / 2);
        const bannerTopBound = m.stageHeight - m.bannerBottomOffset - (m.bannerSingleH + extra * m.bannerExtraLineH);
        expect(bottomExtra + bottomOverflow, `${v.name} +${extra} line`).toBeLessThanOrEqual(bannerTopBound - 2);
        expect(m.playW - extra * m.playShrinkW).toBeGreaterThanOrEqual(56);
      }
      // 两翼牌堆整叠背与标签都在环内窗口内。
      const pilesRegionH = m.stageHeight - m.pilesBottomOffset - m.pilesTop;
      expect(pilesRegionH, v.name + ' pile region').toBeGreaterThanOrEqual(m.pileH);
      for (const p of g.piles) {
        expect(p.l).toBeGreaterThanOrEqual(0); expect(p.r).toBeLessThanOrEqual(m.stageWidth);
        expect(p.t).toBeGreaterThan(m.pilesTop - 0.1); expect(p.b).toBeLessThan(m.stageHeight - m.pilesBottomOffset + 0.1);
      }
    }
  });

  it('环周座位 N=4：左右外席低位 + 顶排内列，四席四方位不并列单行；1/2/4 对手中央留白、标题位于顶排座位下方', () => {
    for (const v of VIEWS) {
      const m = layoutTableStage(4, v.sw, v.sh);
      expect(m.ring).toHaveLength(4);
      expect(m.ring.map((s) => s.slot)).toEqual(['side-low', 'top', 'top', 'side-low']);
      expect(m.ring[0]!.x).toBeLessThan(m.ring[1]!.x);
      expect(m.ring[1]!.x).toBeLessThan(m.ring[2]!.x);
      expect(m.ring[2]!.x).toBeLessThan(m.ring[3]!.x);
      expect(m.ring[0]!.y).toBeGreaterThan(m.ring[1]!.y + 40); // 左右外席明显低于顶排两位
      expect(m.ring[0]!.y).toBeCloseTo(m.ring[3]!.y, 1);
      expect(m.ring[1]!.y).toBeCloseTo(m.ring[2]!.y, 1);
      expect(m.ring[0]!.x).toBeLessThan(m.pileInset);
      expect(m.ring[3]!.x).toBeGreaterThan(m.stageWidth - m.pileInset - m.foeCardW);
      expect(m.ring[0]!.x + m.stageWidth - (m.ring[3]!.x + m.foeCardW)).toBeCloseTo(2 * m.ring[0]!.x, 1);
      if (m.tier !== 'dense') {
        expect(m.ring[1]!.x).toBeCloseTo(m.pileInset, 1);
        expect(m.ring[2]!.x).toBeCloseTo(m.stageWidth - m.pileInset - m.foeCardW, 1);
      } else {
        // dense 1024 档顶排两席向中心内收为对角环，不再正压在牌堆正上方；仍左右对称、位于外席之间。
        expect(m.ring[1]!.x).toBeGreaterThan(m.pileInset);
        expect(m.ring[1]!.x).toBeLessThan(m.ring[2]!.x);
        expect(m.ring[1]!.x + m.ring[2]!.x + m.foeCardW).toBeCloseTo(m.stageWidth, 0);
      }
      if (m.tier !== 'fluid') expect(m.titleTop).toBeGreaterThanOrEqual(m.ring[1]!.y + m.foeTileH - 1);
      const g = geometry(m);
      expect(overlapArea(g.faceRect, rect(m.ring[1]!.x, m.ring[1]!.y, m.foeCardW, m.foeTileH))).toBe(0);
    }
    // owner 1600×812 的实际四方位（CSS px）：左(23,283.5) 左上(179,58) 右上(973,58) 右(1129,283.5)，自己左下。
    const owner = layoutTableStage(4, 1296, 812);
    expect(owner.ring.map((s) => [s.x, s.y])).toEqual([[23, 283.5], [179, 58], [973, 58], [1129, 283.5]]);
    expect(owner.pileInset).toBe(179);
    expect(owner.titleTop).toBe(276.4);
    expect(owner.playW).toBe(178);
    expect(owner.playMultiW).toBeLessThan(owner.playW);
  });

  it('环周 N=1..7 × 全部验收视口：坐标有限、全在舞台内、任意两席外框不相交、不压牌堆/自己/中央出牌面/信息条', () => {
    for (const v of VIEWS) {
      for (let n = 1; n <= 7; n += 1) {
        const m = layoutTableStage(n, v.sw, v.sh);
        const g = geometry(m);
        const label = `${n} foes @ ${v.name}`;
        expect(m.ring, label).toHaveLength(n);
        expect(m.ring.map((s) => s.index)).toEqual(Array.from({ length: n }, (_, i) => i));
        for (const seat of g.seats) {
          expect(Number.isFinite(seat.x) && Number.isFinite(seat.y), label).toBe(true);
          expect(seat.rect.l, label).toBeGreaterThanOrEqual(0);
          expect(seat.rect.t, label).toBeGreaterThanOrEqual(m.tier === 'fluid' ? 48 : 0); // 顶排上方仍留判定纸带空间
          expect(seat.rect.r, label).toBeLessThanOrEqual(m.stageWidth + 0.05);
          expect(seat.rect.b, label).toBeLessThanOrEqual(m.stageHeight + 0.05);
          expect(seat.rect.b, label + ' self zone').toBeLessThanOrEqual(g.infoTop + 0.05);
          expect(overlapArea(seat.rect, g.selfRect), label + ' self').toBe(0);
        }
        for (let i = 0; i < g.seats.length; i += 1) {
          for (let j = i + 1; j < g.seats.length; j += 1) {
            expect(overlapArea(g.seats[i]!.rect, g.seats[j]!.rect), `${label} seat${i}×seat${j}`).toBe(0);
          }
          for (const p of g.piles) expect(overlapArea(g.seats[i]!.rect, p), `${label} seat${i}×pile`).toBe(0);
          expect(overlapArea(g.seats[i]!.rect, g.faceRect), `${label} seat${i}×hero face`).toBe(0);
        }
        expect(new Set(m.ring.map((s) => `${s.x},${s.y}`)).size).toBe(n);
        expect(g.piles[0]!.r).toBeLessThan(g.piles[1]!.l);
      }
    }
  });

  it('6–8 人（5/6/7 对手）环周：fluid/dense 外席两张 + 顶排 3/4/5 张；窄屏 800×600 紧凑对手 96 宽两排错层；自己仍 118', () => {
    const f5 = layoutTableStage(5, 1590, 975);
    expect(f5.ring.map((s) => s.slot)).toEqual(['side-low', 'top', 'top-center', 'top', 'side-low']);
    expect(f5.playW).toBeLessThan(196); // 顶排占中时出牌主角按环内可用高度略收，仍大于座位/牌堆
    expect(f5.playW).toBeGreaterThanOrEqual(170);
    const f6 = layoutTableStage(6, 1590, 975);
    expect(f6.ring.filter((s) => s.slot === 'side-low')).toHaveLength(2);
    expect(f6.ring).toHaveLength(6);
    const f7 = layoutTableStage(7, 1590, 975);
    expect(f7.ring).toHaveLength(7);
    expect(new Set(f7.ring.filter((s) => s.slot !== 'side-low').map((s) => s.x)).size).toBe(5);
    for (const w of [900, 950, 1000, 1036.8, 1106.5, 1296, 1590, 2230]) {
      const m = layoutTableStage(7, w, 900);
      const top = m.ring.filter((s) => s.slot !== 'side-low').sort((a, b) => a.x - b.x);
      expect(top.length).toBe(5);
      for (let i = 1; i < top.length; i += 1) expect(top[i]!.x - (top[i - 1]!.x + m.foeCardW), `7@${w}`).toBeGreaterThanOrEqual(7.5);
      expect(m.foeCardW).toBeGreaterThanOrEqual(112);
    }
    for (const [sw, sh] of [[798.7, 640], [580, 600]] as const) {
      for (const n of [5, 6, 7] as const) {
        const m = layoutTableStage(n, sw, sh);
        expect(m.ring).toHaveLength(n);
        const lows = m.ring.filter((s) => s.slot === 'side-low');
        expect(lows).toHaveLength(2);
        expect(m.ring.length - lows.length).toBe(n - 2);
        expect(m.foeCardW, `${n}@${sw} compact foes`).toBe(96); // 6–8 人 dense/narrow 对手紧凑档 96
        if (m.tier === 'narrow') {
          expect(m.selfW).toBe(118); // 自己仍保持原可读图幅
          expect(m.handW).toBe(70);
        } else {
          expect(m.selfW).toBe(118);
          expect(m.pileW).toBe(118); // 牌堆保持常规档尺度
          expect(m.playW).toBe(110);
        }
      }
    }
    const f7big = layoutTableStage(7, 1590, 1080);
    expect(f7big.ring[0]!.x).toBe(24);
    expect(f7big.ring[6]!.x + f7big.foeCardW).toBeCloseTo(1590 - 24, 1);
    expect(f7big.ring[3]!.x + f7big.foeCardW / 2).toBeCloseTo(1590 / 2, 0);
  });

  it('两张出牌同屏排布：fluid/dense 收小叠签仍各自可辨；narrow 两列保持单张图幅并在外席之间', () => {
    for (const v of VIEWS) {
      const m = layoutTableStage(4, v.sw, v.sh);
      if (m.playMultiStacked) {
        expect(m.playMultiW).toBeLessThanOrEqual(m.playW);
        expect(m.playMultiW).toBeGreaterThanOrEqual(90);
        expect(m.playMultiH).toBeCloseTo(m.playMultiW * 1.405, 1);
        const gap = m.tier === 'fluid' ? 24 : 18;
        const availW = m.stageWidth - 2 * (m.pileInset + m.pileW + 12);
        expect(2 * m.playMultiW + gap, v.name + ' width').toBeLessThanOrEqual(availW + 0.05);
        const regionH = (m.stageHeight - m.bandBottomOffset) - m.bandTop;
        const labelReserve = m.tier === 'fluid' ? 42 : 36;
        const labelGap = m.tier === 'fluid' ? 4 : 3;
        expect(m.playMultiH + labelGap + labelReserve, v.name + ' height').toBeLessThanOrEqual(regionH + 0.05);
      } else {
        expect(m.playMultiW).toBe(m.playW);
        const free = m.stageWidth - 2 * m.playMultiInset;
        expect(2 * m.playW + 10 + 2 * (6 + 70), 'narrow multi width incl labels').toBeLessThanOrEqual(free + 0.05);
        const regionH = (m.stageHeight - m.bandBottomOffset) - m.playMultiTop;
        expect(m.playH, 'narrow multi row height (label beside)').toBeLessThanOrEqual(regionH + 0.05);
      }
    }
  });

  it('手牌安全区：自栏高度覆盖卡面+安全内边距+表头+底距；上浮/焦点环留在滚动盒顶部内边距里', () => {
    for (const v of VIEWS) {
      const m = layoutTableStage(4, v.sw, v.sh);
      const suitH = m.tier === 'narrow' ? 18 : 20;
      const cardOuterH = (m.handW - 4) * (130 / 93) + 2 + suitH;
      const handBoxH = m.handSafeTop + cardOuterH + m.handSafeBottom;
      expect(m.handSafeTop).toBeGreaterThanOrEqual(Math.abs(m.handLiftSelected) + 6);
      expect(m.handSafeTop).toBeGreaterThanOrEqual(Math.abs(m.handLiftHover) + 4);
      expect(Math.abs(m.handLiftSelected)).toBeLessThanOrEqual(6);
      expect(m.handSafeX).toBeGreaterThanOrEqual(6);
      expect(m.handSafeBottom).toBeGreaterThanOrEqual(2);
      const hdr = m.tier === 'narrow' ? 17 : m.tier === 'dense' ? 22 : 26;
      const bottomGap = m.tier === 'narrow' ? 5 : m.tier === 'dense' ? 6 : 7;
      expect(m.selfbarH, v.name + ' selfbarH').toBeGreaterThanOrEqual(handBoxH + hdr + bottomGap - 0.05);
      expect(m.stageHeight - bottomGap - m.handSafeBottom).toBeLessThanOrEqual(m.stageHeight);
      expect(m.selfbarH - 5 - m.selfH).toBeGreaterThanOrEqual(4);
    }
    const narrow = layoutTableStage(4, 580, 600);
    expect(narrow.selfbarH).toBe(190);
    expect(narrow.handSafeTop).toBe(16);
    expect(narrow.bandTop).toBe(42);
    expect(narrow.ring[0]!).toMatchObject({ x: 6, y: 189.2 });
  });

  it('非法/边界输入安全：0 对手无环席；负数夹 0；>7 夹 7；过小/NaN/负尺寸回退为有限正数', () => {
    expect(layoutTableStage(0, 1296, 1000).ring).toEqual([]);
    expect(layoutTableStage(-3, 1296, 1000).ring).toEqual([]);
    expect(layoutTableStage(99, 1296, 1000).ring).toHaveLength(7);
    for (const m of [layoutTableStage(4, 120, 120), layoutTableStage(4, NaN, NaN), layoutTableStage(5, 0, 0), layoutTableStage(4, -50, Infinity), layoutTableStage(7, 900, 900)]) {
      for (const value of [m.foeCardW, m.foeTileH, m.selfW, m.selfH, m.playW, m.playH, m.playMultiW, m.pileW, m.pileH, m.handW, m.selfbarH, m.bandTop, m.titleTop, m.bannerBottomOffset, m.pileInset]) {
        expect(Number.isFinite(value)).toBe(true);
        expect(value).toBeGreaterThan(0);
      }
      for (const s of m.ring) {
        expect(Number.isFinite(s.x) && Number.isFinite(s.y)).toBe(true);
        expect(s.x).toBeGreaterThanOrEqual(0);
        expect(s.y).toBeGreaterThanOrEqual(0);
      }
      expect(m.bandBottomOffset).toBeGreaterThan(m.bannerBottomOffset);
    }
  });
});

/** phase49 M3b：提示条行数只用于 CSS 栈位（--m3-lines），让大字/出牌叠层/判定框在长提示换行时自动上移。 */
describe('phase49 M3b · bannerLineCount 提示条换行数纯函数', () => {
  it('单行/两行/三行按 包围盒高度÷行高 四舍五入；常见行高 24/19/17 与浏览器实测高度吻合', () => {
    expect(bannerLineCount(24, 24)).toBe(1);
    expect(bannerLineCount(48, 24)).toBe(2);
    expect(bannerLineCount(72, 24)).toBe(3);
    expect(bannerLineCount(37.25, 18.75)).toBe(2);
    expect(bannerLineCount(33, 16.5)).toBe(2);
    expect(bannerLineCount(30.8, 15.6)).toBe(2);
  });
  it('非法/非布局环境（0、负数、NaN、Infinity、行高 0）安全回退 1 行，永不返回 0 或负数', () => {
    for (const [h, lh] of [[0, 24], [24, 0], [-5, 24], [24, -1], [NaN, 24], [24, NaN], [Infinity, 24], [24, Infinity]] as const) {
      expect(bannerLineCount(h, lh)).toBe(1);
    }
    expect(bannerLineCount(20, 24)).toBe(1);
    expect(bannerLineCount(1e6, 24)).toBeGreaterThanOrEqual(1);
  });
});
