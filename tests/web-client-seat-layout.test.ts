import { describe, expect, it } from 'vitest';
import { bannerLineCount, layoutSeatColumns } from '../src/web/client/table-layout';

/** phase49 M2：对手坐席响应式纯布局。opponentCount=1/4/5/6/7（2/5/6/7/8人局去掉自己）。 */
describe('phase49 M2 · layoutSeatColumns 对手坐席', () => {
  it('1 对手（1v1）：任意验收宽度都单行居中，卡宽足够；1600舞台接近批准稿214', () => {
    for (const w of [530, 760, 1000, 1296, 1580]) {
      const l = layoutSeatColumns(1, w);
      expect(l.rows).toEqual([1]);
      expect(l.columns).toBe(1);
      expect(l.cardWidth).toBeGreaterThanOrEqual(140);
      expect(l.cardWidth).toBeLessThanOrEqual(214);
    }
    const wide = layoutSeatColumns(1, 1296);
    expect(wide).toMatchObject({ rows: [1], density: 'roomy', gap: 20 });
    expect(wide.cardWidth).toBe(214);
  });

  it('4 对手（5人身份局）：1920/1600/1280/1024/800 全单行四张，不换行不重叠，卡宽随舞台缩', () => {
    const widths = { 1920: 1580, 1600: 1296, 1280: 1000, 1024: 760, 800: 532 };
    const widthsOut: Record<number, number> = {};
    for (const [vw, stage] of Object.entries(widths)) {
      const l = layoutSeatColumns(4, Number(stage));
      expect(l.rows, `${vw}`).toEqual([4]);
      expect(l.columns).toBe(4);
      widthsOut[Number(vw)] = l.cardWidth;
      // 四张卡 + 三缝 + 两侧留白不超舞台，不小于可辨认下限。
      expect(l.cardWidth * 4 + l.gap * 3 + l.paddingX * 2).toBeLessThanOrEqual(Number(stage));
      expect(l.cardWidth).toBeGreaterThanOrEqual(110);
      expect(l.cardWidth).toBeLessThanOrEqual(214);
    }
    expect(widthsOut[1600]).toBe(214);
    expect(widthsOut[1280]).toBe(214);
    expect(widthsOut[1024]).toBeGreaterThan(160);
    expect(widthsOut[800]).toBeGreaterThanOrEqual(110);
  });

  it('5 对手（6人调试局）：超宽单行五张，常规/窄屏退回3+2两行', () => {
    expect(layoutSeatColumns(5, 1590)).toMatchObject({ rows: [5], columns: 5, density: 'roomy' });
    expect(layoutSeatColumns(5, 1296)).toMatchObject({ rows: [3, 2], columns: 3 });
    expect(layoutSeatColumns(5, 1000)).toMatchObject({ rows: [3, 2], columns: 3 });
    expect(layoutSeatColumns(5, 760)).toMatchObject({ rows: [3, 2], columns: 3 });
    expect(layoutSeatColumns(5, 532)).toMatchObject({ rows: [3, 2], columns: 3 });
    for (const w of [1580, 1296, 1000, 760, 532]) {
      const l = layoutSeatColumns(5, w);
      expect(l.rows.reduce((a, b) => a + b, 0)).toBe(5);
      expect(l.rows.every((n) => n <= l.columns)).toBe(true);
      expect(l.cardWidth * l.columns + l.gap * (l.columns - 1) + l.paddingX * 2).toBeLessThanOrEqual(w + 1);
    }
  });

  it('6/7 对手（7/8人调试局）：超宽才单行；1600及以下分行，任何档不重叠且每行数量守恒', () => {
    expect(layoutSeatColumns(6, 1580).rows).toEqual([6]);
    expect(layoutSeatColumns(6, 1296).rows).toEqual([3, 3]);
    expect(layoutSeatColumns(6, 1000).rows).toEqual([3, 3]);
    expect(layoutSeatColumns(6, 532).rows).toEqual([3, 3]);
    expect(layoutSeatColumns(7, 1900).rows).toEqual([7]);
    expect(layoutSeatColumns(7, 1580).rows).toEqual([4, 3]);
    expect(layoutSeatColumns(7, 1296).rows).toEqual([4, 3]);
    expect(layoutSeatColumns(7, 760).rows).toEqual([4, 3]);
    expect(layoutSeatColumns(7, 532).rows).toEqual([4, 3]);
    for (const count of [6, 7]) {
      for (const w of [1900, 1580, 1296, 1000, 760, 532]) {
        const l = layoutSeatColumns(count, w);
        expect(l.rows.reduce((a, b) => a + b, 0)).toBe(count);
        expect(l.rows.every((n) => n >= 1 && n <= l.columns)).toBe(true);
        expect(l.cardWidth).toBeGreaterThanOrEqual(96);
        expect(l.cardWidth * l.columns + l.gap * (l.columns - 1) + l.paddingX * 2).toBeLessThanOrEqual(w + 1);
        expect(l.rows.length === 1 || l.cardWidth <= 214).toBe(true);
      }
    }
  });

  it('非法/边界人数安全：0 空行；负数夹0；>7 夹7不造无限行；极窄宽度仍有正卡宽', () => {
    expect(layoutSeatColumns(0, 1296)).toMatchObject({ rows: [], columns: 0, cardWidth: 0 });
    expect(layoutSeatColumns(-3, 1296).rows).toEqual([]);
    expect(layoutSeatColumns(99, 1296).rows.reduce((a, b) => a + b, 0)).toBe(7);
    const tiny = layoutSeatColumns(4, 120);
    expect(tiny.cardWidth).toBeGreaterThan(0);
    expect(tiny.rows).toEqual([4]);
    for (const l of [tiny, layoutSeatColumns(4, NaN), layoutSeatColumns(5, 0)]) {
      expect(Number.isFinite(l.cardWidth)).toBe(true);
      expect(l.gap).toBeGreaterThanOrEqual(0);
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
