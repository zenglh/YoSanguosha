import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * phase48 H48-01 回归：身份色（已揭晓徽章 / 自看板大徽章 / 选将面板身份摘要）必须同源于 CSS 变量，
 * 且所有受影响的「文字 × 渐变/底色」组合在 WCAG sRGB 相对亮度公式下 ≥ 4.5:1（普通文本 AA）。
 * 只读真实 `src/web/style.css`，不复制颜色常量；CSS 改漂移或压深不足时测试失败。
 */

interface CssRule {
  readonly selectors: readonly string[];
  readonly body: string;
}

interface CssDecls {
  readonly [property: string]: string;
}

function parseRules(css: string): CssRule[] {
  const src = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules: CssRule[] = [];
  let index = 0;
  while (index < src.length) {
    const open = src.indexOf('{', index);
    if (open < 0) break;
    const rawSelector = src.slice(index, open).trim();
    let depth = 1;
    let cursor = open + 1;
    while (cursor < src.length && depth > 0) {
      const ch = src[cursor];
      if (ch === '{') depth += 1;
      else if (ch === '}') depth -= 1;
      cursor += 1;
    }
    const body = src.slice(open + 1, depth === 0 ? cursor - 1 : src.length);
    if (rawSelector.startsWith('@')) {
      // 不解析 @media/@keyframes 内部；受影响的身份规则均在顶层。
      index = cursor;
      continue;
    }
    rules.push({
      selectors: rawSelector.split(',').map((piece) => piece.trim().replace(/\s+/g, ' ')).filter(Boolean),
      body,
    });
    index = cursor;
  }
  return rules;
}

function parseDecls(body: string): CssDecls {
  const out: Record<string, string> = {};
  for (const piece of body.split(';')) {
    const colon = piece.indexOf(':');
    if (colon < 0) continue;
    const prop = piece.slice(0, colon).trim().toLowerCase();
    const value = piece.slice(colon + 1).trim();
    if (prop && value) out[prop] = value;
  }
  return out;
}

const css = readFileSync(resolve(process.cwd(), 'src/web/style.css'), 'utf8');
const rules = parseRules(css);

function declsFor(selector: string): CssDecls {
  const normalized = selector.trim().replace(/\s+/g, ' ');
  for (let i = rules.length - 1; i >= 0; i -= 1) {
    if (rules[i]!.selectors.includes(normalized)) return parseDecls(rules[i]!.body);
  }
  throw new Error(`CSS rule not found: ${selector}`);
}

function rawVariables(): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const rule of rules) {
    if (!rule.selectors.includes(':root')) continue;
    for (const [prop, value] of Object.entries(parseDecls(rule.body))) {
      if (prop.startsWith('--')) vars[prop] = value;
    }
  }
  return vars;
}

const VARS = rawVariables();

function resolveVars(value: string, depth = 0): string {
  if (depth > 8) throw new Error(`var() nesting too deep: ${value}`);
  return value.replace(/var\((--[a-z0-9-]+)\)/gi, (_match, name: string) => {
    const raw = VARS[name];
    if (raw === undefined) throw new Error(`undefined CSS variable ${name} in: ${value}`);
    return resolveVars(raw, depth + 1);
  });
}

function decl(selector: string, property: string): string {
  const value = declsFor(selector)[property];
  if (value === undefined) throw new Error(`missing ${property} on ${selector}`);
  return resolveVars(value);
}

type Rgb = readonly [number, number, number];

function parseHex(hex: string): Rgb {
  const s = hex.replace('#', '');
  const full = s.length === 3 ? s.split('').map((ch) => ch + ch).join('') : s;
  if (!/^[0-9a-f]{6}$/i.test(full)) throw new Error(`bad hex color: ${hex}`);
  return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16)];
}

function parseColor(value: string): Rgb {
  const v = value.trim();
  if (v.startsWith('#')) return parseHex(v);
  const rgba = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i.exec(v);
  if (!rgba) throw new Error(`unsupported color: ${value}`);
  return [Number(rgba[1]), Number(rgba[2]), Number(rgba[3])];
}

function parseAlpha(value: string): number {
  const v = value.trim();
  if (v.startsWith('#')) return 1;
  const rgba = /^rgba\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*,\s*([\d.]+)\s*\)$/i.exec(v);
  return rgba ? Number(rgba[1]) : 1;
}

function composite(fg: Rgb, alpha: number, bg: Rgb): Rgb {
  return [
    Math.round(fg[0] * alpha + bg[0] * (1 - alpha)),
    Math.round(fg[1] * alpha + bg[1] * (1 - alpha)),
    Math.round(fg[2] * alpha + bg[2] * (1 - alpha)),
  ];
}

function channelToLinear(channel: number): number {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function luminance(rgb: Rgb): number {
  return 0.2126 * channelToLinear(rgb[0]) + 0.7152 * channelToLinear(rgb[1]) + 0.0722 * channelToLinear(rgb[2]);
}

function contrast(a: Rgb, b: Rgb): number {
  const la = luminance(a);
  const lb = luminance(b);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function gradientColors(backgroundValue: string): readonly [Rgb, Rgb] {
  const resolved = resolveVars(backgroundValue);
  if (!resolved.includes('linear-gradient(')) throw new Error(`not a linear-gradient: ${backgroundValue}`);
  const hexes = resolved.match(/#[0-9a-f]{3,8}/gi) ?? [];
  const rgbaTones = resolved.match(/rgba?\([^)]+\)/gi) ?? [];
  const tokens = [...hexes, ...rgbaTones];
  if (tokens.length < 2) throw new Error(`need two gradient stops: ${resolved}`);
  return [parseColor(tokens[0]!), parseColor(tokens[1]!)];
}

/** 0%..100% 每 1% 采样（含两端点）；浏览器渐变默认 sRGB 通道插值。 */
function gradientMinContrast(foreground: Rgb, background: string): { readonly min: number; readonly at: number } {
  const [top, bottom] = gradientColors(background);
  let min = Number.POSITIVE_INFINITY;
  let at = 0;
  for (let step = 0; step <= 100; step += 1) {
    const t = step / 100;
    const ratio = contrast(foreground, mix(top, bottom, t));
    if (ratio < min) {
      min = ratio;
      at = t;
    }
  }
  return { min, at };
}

const ROLES = ['lord', 'loyalist', 'rebel', 'renegade'] as const;

const ROLE_SURFACES: Readonly<Record<(typeof ROLES)[number], readonly string[]>> = {
  lord: ['.tile .idbadge.kind-lord', '.self-identity.role-lord', '.chooser-id-lord'],
  loyalist: [
    '.tile .idbadge.kind-revealed.role-loyalist',
    '.self-identity.role-loyalist',
    '.chooser-id-self.role-loyalist',
  ],
  rebel: [
    '.tile .idbadge.kind-revealed.role-rebel',
    '.self-identity.role-rebel',
    '.chooser-id-self.role-rebel',
  ],
  renegade: [
    '.tile .idbadge.kind-revealed.role-renegade',
    '.self-identity.role-renegade',
    '.chooser-id-self.role-renegade',
  ],
};

describe('phase48 H48-01 身份色 CSS 单源与 WCAG AA 对比度', () => {
  it('角色渐变/字色/边框由 :root --role-* 变量单源驱动；revealed/self/chooser 三处均引用同一组变量', () => {
    for (const role of ROLES) {
      for (const part of ['top', 'bottom', 'ink', 'edge']) {
        expect(VARS[`--role-${role}-${part}`], `--role-${role}-${part}`).toMatch(/^#[0-9a-f]{3,6}$/i);
      }
      for (const selector of ROLE_SURFACES[role]) {
        const decls = declsFor(selector);
        expect(decls.color, `${selector} color`).toContain(`var(--role-${role}-ink)`);
        expect(decls.background, `${selector} background`).toContain(`var(--role-${role}-top)`);
        expect(decls.background, `${selector} background`).toContain(`var(--role-${role}-bottom)`);
        expect(decls['border-color'], `${selector} border-color`).toContain(`var(--role-${role}-edge)`);
        expect(decls['border-color'], `${selector} border-color`).not.toContain(`var(--role-${role}-ink)`);
      }
    }
  });

  it('所有角色徽章/自看板/选将身份文字在渐变每个采样点均 ≥4.5:1（不达标即失败并报最小比值）', () => {
    for (const role of ROLES) {
      for (const selector of ROLE_SURFACES[role]) {
        const fg = parseColor(decl(selector, 'color'));
        const background = declsFor(selector).background!;
        const { min, at } = gradientMinContrast(fg, background);
        expect(min, `${role} ${selector} min contrast ${min.toFixed(2)} at t=${at}`).toBeGreaterThanOrEqual(4.5);
      }
    }
    // 已揭晓通用灰实底（非角色色）也保持 AA；小徽章 10px weight800 不是大文本，门槛 4.5。
    const genericFg = parseColor(decl('.tile .idbadge.kind-revealed', 'color'));
    const generic = gradientMinContrast(genericFg, declsFor('.tile .idbadge.kind-revealed').background!);
    expect(generic.min, `revealed generic min ${generic.min.toFixed(2)}`).toBeGreaterThanOrEqual(4.5);
  });

  it('隐藏/猜测/未知/悬停徽章与主公金印等其余身份配色同样 ≥4.5:1（合成实际底色）', () => {
    const pageBg = parseColor(resolveVars(VARS['--bg']!));
    const base = declsFor('.tile .idbadge');
    const baseBgRaw = base.background!;
    const baseBg = composite(parseColor(baseBgRaw), parseAlpha(baseBgRaw), pageBg);
    expect(contrast(parseColor(decl('.tile .idbadge.kind-hidden', 'color')), baseBg)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(parseColor(decl('.tile .idbadge.kind-hidden.markable', 'color')), baseBg)).toBeGreaterThanOrEqual(4.5);
    const hover = declsFor('.tile .idbadge.kind-hidden.markable:hover');
    const hoverBg = composite(parseColor(hover.background!), parseAlpha(hover.background!), pageBg);
    expect(contrast(parseColor(resolveVars(hover.color!)), hoverBg)).toBeGreaterThanOrEqual(4.5);
    const markBase = declsFor('.tile .idbadge.kind-hidden.mark');
    const markBg = composite(parseColor(markBase.background!), parseAlpha(markBase.background!), pageBg);
    for (const mark of ['loyalist', 'rebel', 'renegade'] as const) {
      const fg = parseColor(decl(`.tile .idbadge.kind-hidden.mark-${mark}`, 'color'));
      const ratio = contrast(fg, markBg);
      expect(ratio, `guess mark ${mark} contrast ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(4.5);
    }
    // 隐藏中性/猜测徽章与自/选将身份均有显式字色，不依赖继承默认色。
    expect(contrast(parseColor(base.color!), baseBg)).toBeGreaterThanOrEqual(4.5);
  });
});
