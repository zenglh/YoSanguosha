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

  it('M2 浅纸牌桌：隐藏/未知/可标/悬停/猜测三色徽章仍 ≥4.5:1（读真实 #app.table-live 规则并合成纸底）', () => {
    const paper = parseColor(VARS['--paper']!);
    const hidden = declsFor('#app.table-live .tile .idbadge.kind-hidden');
    const baseBg = composite(parseColor(hidden.background!), parseAlpha(hidden.background!), paper);
    expect(contrast(parseColor(hidden.color!), baseBg), 'hidden').toBeGreaterThanOrEqual(4.5);
    const markable = declsFor('#app.table-live .tile .idbadge.kind-hidden.markable');
    expect(contrast(parseColor(markable.color!), baseBg), 'markable').toBeGreaterThanOrEqual(4.5);
    const hover = declsFor('#app.table-live .tile .idbadge.kind-hidden.markable:hover');
    const hoverBg = composite(parseColor(hover.background!), parseAlpha(hover.background!), paper);
    expect(contrast(parseColor(hover.color!), hoverBg), 'markable hover').toBeGreaterThanOrEqual(4.5);
    const markBase = declsFor('#app.table-live .tile .idbadge.kind-hidden.mark');
    const markBg = composite(parseColor(markBase.background!), parseAlpha(markBase.background!), paper);
    for (const mark of ['loyalist', 'rebel', 'renegade'] as const) {
      const fg = parseColor(decl(`#app.table-live .tile .idbadge.kind-hidden.mark-${mark}`, 'color'));
      const ratio = contrast(fg, markBg);
      expect(ratio, `guess mark ${mark} contrast ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('phase49 M1 · 新水墨浅底控件、纸签与 HUD 数字对比度（读真实 CSS）', () => {
  it('角色令牌已迁到水墨调色板：主公朱砂实印、忠臣赭金、反贼深青、内奸紫，四色可辨且三处表面一致', () => {
    expect(VARS['--role-lord-top']).toBe('#b84a2f');
    expect(VARS['--role-loyalist-top']).toBe('#f0d596');
    expect(VARS['--role-rebel-top']).toBe('#2b7480');
    expect(VARS['--role-renegade-top']).toBe('#76519a');
    // phase49 M3b 清理后旧暗色令牌整组退役：不再存在 --legacy-*，也不允许任何规则再引用（浅纸是唯一皮肤）。
    for (const legacy of ['--legacy-bg', '--legacy-panel', '--legacy-panel2', '--legacy-line', '--legacy-ink', '--legacy-dim', '--legacy-accent', '--legacy-warn', '--legacy-ok', '--legacy-self']) {
      expect(VARS[legacy], legacy).toBeUndefined();
    }
    expect(css).not.toMatch(/var\(--legacy-/);
    expect(VARS['--ink']).toBe('#182f41');
    expect(VARS['--paper']).toBe('#fbf5e5');
  });

  it('开局错误、模式说明、纸签正文与标题在新浅底上 ≥4.5:1', () => {
    const paper = parseColor(VARS['--paper']!);
    const warm = parseColor(VARS['--paper-warm']!);
    // 实际设置错误条：文字 vs rgba 底色合成在暖纸上
    const err = declsFor('.setup-error');
    const errBg = composite(parseColor(err.background!), parseAlpha(err.background!), warm);
    expect(contrast(parseColor(err.color!), errBg), 'setup-error').toBeGreaterThanOrEqual(4.5);
    expect(contrast(parseColor(decl('.setup-option-desc', 'color')), paper), 'setup mode desc').toBeGreaterThanOrEqual(4.5);
    expect(contrast(parseColor(decl('.setup-legend-hint', 'color')), paper), 'setup hint').toBeGreaterThanOrEqual(4.5);
    expect(contrast(parseColor(decl('.setup-footnote', 'color')), paper), 'setup footnote').toBeGreaterThanOrEqual(4.5);
    expect(contrast(parseColor(decl('.setup-option-title', 'color')), paper), 'setup option title').toBeGreaterThanOrEqual(4.5);
    // 选中时限米白字 vs 深靛渐变最浅端
    const activeTime = gradientMinContrast(parseColor(decl('.setup-timers .setup-option input:checked + .setup-option-body .setup-option-title', 'color')),
      declsFor('.setup-timers .setup-option input:checked + .setup-option-body').background!);
    expect(activeTime.min, 'selected timer').toBeGreaterThanOrEqual(4.5);
  });

  it('选将纸签标题/副题/正文与悬停查看标签在暖纸底上 ≥4.5:1', () => {
    const paper = parseColor(VARS['--paper']!);
    expect(contrast(parseColor(decl('.ui-tooltip .tt-title', 'color')), paper)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(parseColor(decl('.ui-tooltip .tt-sub', 'color')), paper)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(parseColor(decl('.ui-tooltip .tt-heading', 'color')), paper)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(parseColor(decl('.ui-tooltip .tt-body', 'color')), paper)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(parseColor(decl('.chooser.general-lineup .opt.general-card .hovertext', 'color')), paper), 'viewing label').toBeGreaterThanOrEqual(4.5);
    expect(contrast(parseColor(decl('.chooser.general-lineup .opt.general-card .seltext', 'color')), paper), 'selected label').toBeGreaterThanOrEqual(4.5);
  });

  it('反白朱砂主按钮的禁用态仍可读：暖灰纸渐变上墨灰字 ≥4.5:1（不再用白字压浅灰）', () => {
    const disabled = declsFor('.btn-cinnabar:disabled');
    const r = gradientMinContrast(parseColor(disabled.color!), disabled.background!);
    expect(r.min, `disabled confirm ${r.min.toFixed(2)} at ${r.at}`).toBeGreaterThanOrEqual(4.5);
  });

  it('HUD 数字：普通纸签、危血玫瑰纸、濒死玫瑰纸全渐变 ≥4.5:1（暗格靠空心形与数字，不靠浅亮珠对比）', () => {
    const normal = decl('.hp-hud .hp-count', 'color');
    for (const bg of [
      `linear-gradient(180deg, ${VARS['--hud-paper-top']}, ${VARS['--hud-paper-bottom']})`,
      `linear-gradient(180deg, ${VARS['--hud-rose-top']}, ${VARS['--hud-rose-bottom']})`,
    ]) {
      expect(gradientMinContrast(parseColor(normal), bg).min, `normal HUD count vs ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
    for (const selector of ['.hp-hud.is-danger .hp-count', '.hp-hud.is-dying .hp-count']) {
      const r = gradientMinContrast(parseColor(decl(selector, 'color')), `linear-gradient(180deg, ${VARS['--hud-rose-top']}, ${VARS['--hud-rose-bottom']})`);
      expect(r.min, `${selector} min ${r.min.toFixed(2)} at ${r.at}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('phase49 M3b · 浅纸面板/按钮/计时/提示对比度（读真实 CSS，小字均按普通文本 ≥4.5:1）', () => {
  const paper = parseColor(VARS['--paper']!);
  const hexOrRgb = (value: string): Rgb => parseColor(value.trim());

  it('朱砂主按钮（终局重新开始 / 观星确定排序）白字在各渐变停靠点 ≥4.5；禁用态暖灰纸深墨字 ≥4.5', () => {
    for (const sel of ['.restart-btn', '.gx-panel .gx-btn.confirm']) {
      const d = declsFor(sel);
      expect(d.background, sel).not.toContain('radial-gradient');
      const fg = hexOrRgb(d.color!);
      const r = gradientMinContrast(fg, d.background!);
      expect(r.min, `${sel} min ${r.min.toFixed(2)} at t=${r.at}`).toBeGreaterThanOrEqual(4.5);
    }
    for (const sel of ['.restart-btn:disabled', '.restart-btn.secondary:disabled']) {
      const d = declsFor(sel);
      const r = gradientMinContrast(hexOrRgb(d.color!), d.background!);
      expect(r.min, `${sel} disabled min ${r.min.toFixed(2)}`).toBeGreaterThanOrEqual(4.5);
    }
    const gxDisabled = declsFor('.gx-panel .gx-btn.confirm:disabled');
    expect(gradientMinContrast(hexOrRgb(gxDisabled.color!), gxDisabled.background!).min, 'gx confirm disabled').toBeGreaterThanOrEqual(4.5);
  });

  it('终局次按钮 / 纸签选项 / 泛用选择标题在暖纸上 ≥4.5', () => {
    const sec = declsFor('.restart-btn.secondary');
    expect(sec.background).toContain('linear-gradient');
    const secFg = hexOrRgb(sec.color!);
    const secStops = resolveVars(sec.background!).match(/rgba?\([^)]+\)/g)!.map((v) => v.trim());
    for (const stop of secStops) {
      const rgb = stop.startsWith('rgba') ? parseColor('rgba(' + stop.slice(5)) : parseColor(stop);
      const alpha = stop.startsWith('rgba') ? parseAlpha(stop) : 1;
      const bg = composite(rgb, alpha, paper);
      expect(contrast(secFg, bg), 'secondary on ' + stop).toBeGreaterThanOrEqual(4.5);
    }
    const secHover = declsFor('.restart-btn.secondary:hover:enabled');
    expect(contrast(hexOrRgb(secHover.color!), hexOrRgb('#fffaf0')), 'secondary hover light stop').toBeGreaterThanOrEqual(4.5);
    expect(contrast(hexOrRgb(secHover.color!), hexOrRgb('#f7efdc')), 'secondary hover dark stop').toBeGreaterThanOrEqual(4.5);
    expect(contrast(parseColor(decl('.chooser .title', 'color')), paper), 'chooser title').toBeGreaterThanOrEqual(4.5);
    expect(contrast(parseColor(decl('.chooser.reveal .title', 'color')), paper), 'reveal title').toBeGreaterThanOrEqual(4.5);
    const nFg = hexOrRgb(decl('.chooser .opt .n', 'color'));
    const mFg = hexOrRgb(decl('.chooser .opt .m', 'color'));
    for (const [name, fg] of [['n', nFg], ['m', mFg]] as const) {
      for (const t of [0, 0.5, 1]) {
        const top = composite(parseColor('rgba(254,250,239,0.98)'), 0.98, paper);
        const bottom = composite(parseColor('rgba(245,236,214,0.96)'), 0.96, paper);
        const bg = mix(top, bottom, t);
        expect(contrast(fg, bg), 'choice opt ' + name + ' t=' + t).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('断线/协议错误遮罩文字签、客户端 toast、计时胶囊均 ≥4.5:1', () => {
    const fault = declsFor('.chooser.reveal .opt:not(:has(img)) .n');
    const faultBg = composite(parseColor('rgba(253,242,232,0.97)'), 0.97, paper);
    expect(contrast(parseColor(fault.color!), faultBg), 'fault line').toBeGreaterThanOrEqual(4.5);
    const notice = declsFor('#app.table-live #clientNotice');
    const noticeBg = composite(parseColor(notice.background!), parseAlpha(notice.background!), paper);
    expect(contrast(parseColor(notice.color!), noticeBg), 'clientNotice').toBeGreaterThanOrEqual(4.5);
    const timer = declsFor('.overlay-timer');
    const timerBg = composite(parseColor(timer.background!), parseAlpha(timer.background!), paper);
    expect(contrast(parseColor(timer.color!), timerBg), 'overlay timer finite').toBeGreaterThanOrEqual(4.5);
    const unlimited = declsFor('.overlay-timer[data-timer="unlimited"]');
    expect(contrast(parseColor(unlimited.color!), timerBg), 'overlay timer unlimited').toBeGreaterThanOrEqual(4.5);
  });

  it('观星面板：纸面标题/列头/卡名/正常与禁用按钮在合成纸底上 ≥4.5:1', () => {
    const colBg = composite(parseColor('rgba(248,242,226,0.92)'), 0.92, paper);
    expect(contrast(parseColor(decl('.gx-panel .gx-title', 'color')), paper), 'gx title').toBeGreaterThanOrEqual(4.5);
    expect(contrast(parseColor(decl('.gx-panel .gx-head', 'color')), colBg), 'gx head').toBeGreaterThanOrEqual(4.5);
    expect(contrast(parseColor(decl('.gx-panel .gx-name', 'color')), colBg), 'gx name').toBeGreaterThanOrEqual(4.5);
    expect(contrast(parseColor(decl('.gx-panel .gx-empty', 'color')), colBg), 'gx empty').toBeGreaterThanOrEqual(4.5);
    const btn = declsFor('.gx-panel .gx-actions button');
    const btnBg = composite(parseColor(btn.background!), parseAlpha(btn.background!), colBg);
    expect(contrast(parseColor(btn.color!), btnBg), 'gx action button').toBeGreaterThanOrEqual(4.5);
    const hover = declsFor('.gx-panel .gx-actions button:hover:not(:disabled)');
    expect(contrast(parseColor(hover.color!), hexOrRgb('#fff8ea')), 'gx action hover').toBeGreaterThanOrEqual(4.5);
    const dis = declsFor('.gx-panel .gx-actions button:disabled');
    const disBg = composite(parseColor(dis.background!), parseAlpha(dis.background!), colBg);
    expect(contrast(parseColor(dis.color!), disBg), 'gx action disabled').toBeGreaterThanOrEqual(4.5);
  });

  it('原版行动按钮 .pb 禁用/常态/悬停均 ≥4.5:1，且不再用透明底（background-image 非 none）', () => {
    const dis = declsFor('#app.table-live .pb:disabled');
    expect(dis.background).toContain('linear-gradient');
    expect(dis['background-image']).toBeUndefined();
    expect(gradientMinContrast(parseColor(dis.color!), dis.background!).min, 'pb disabled').toBeGreaterThanOrEqual(4.5);
    const base = declsFor('#app.table-live .pb');
    expect(base['background-image']).toBeUndefined();
    const baseBg = composite(parseColor('rgba(252,247,234,0.96)'), 0.96, paper);
    expect(contrast(parseColor(base.color!), baseBg), 'pb base').toBeGreaterThanOrEqual(4.5);
    const hover = declsFor('#app.table-live .pb:hover:enabled');
    expect(hover['background-image']).toBeUndefined();
    expect(gradientMinContrast(parseColor(hover.color!), hover.background!).min, 'pb hover').toBeGreaterThanOrEqual(4.5);
  });

  it('已揭晓通用徽章改为墨青渐变后白字 ≥4.5:1（仍由单一规则驱动）', () => {
    const d = declsFor('.tile .idbadge.kind-revealed');
    const r = gradientMinContrast(parseColor(d.color!), d.background!);
    expect(r.min, `generic revealed min ${r.min.toFixed(2)}`).toBeGreaterThanOrEqual(4.5);
  });
});
