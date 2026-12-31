import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * phase49 M3b 收口合同（只读真实文件）：
 * 1) style.css 不再保留旧暗色令牌/暗底皮肤/位图托盘/旧五谷暗面板；浅纸是唯一可见皮肤。
 * 2) 不再有实时 backdrop-filter；原版图规则保持 filter:none。
 * 3) scripts/sync-assets.mjs 的拷贝清单只映射 src/** 仍引用的原版素材；退役界面临时件退出清单。
 * 4) 800×600 手牌可读下限与布局关键变量存在。
 */

const ROOT = process.cwd();
const style = readFileSync(resolve(ROOT, 'src/web/style.css'), 'utf8');
const styleNoComments = style.replace(/\/\*[\s\S]*?\*\//g, '');
const syncScript = readFileSync(resolve(ROOT, 'scripts/sync-assets.mjs'), 'utf8');
const syncCode = syncScript.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

function walk(dir: string, exts: readonly string[]): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full, exts));
    else if (exts.some((ext) => name.endsWith(ext))) out.push(full);
  }
  return out;
}

describe('phase49 M3b · 旧暗色样式清理与素材对账', () => {
  it('旧暗色令牌与退役组件路径在有效 CSS 中清零（--legacy-*、旧托盘/框/勾玉/暗五谷/暗日志）', () => {
    expect(styleNoComments).not.toMatch(/--legacy-/);
    expect(styleNoComments).not.toMatch(/\.grace-card\b|\.gracezone\b|\.grace-row\b|\.grace-title\b/);
    expect(styleNoComments).not.toMatch(/\.tile\s+\.(frame|hp|role|k)\s*\{/);
    expect(styleNoComments).not.toMatch(/\/assets\/image\/(platter|frame|phase|role|hp|handcard|kingdom|full)\//);
    // 旧暗底/暗面板代表色不再出现在任何有效声明里
    for (const dark of ['#14100d', '#1e1913', '#272019', '#0d0a07', 'rgba(10,8,6', 'rgba(16,13,10', 'rgba(22,44,72', 'rgba(60,44,20', '#c8a45c', '#ffe7b0', '#ffd36b', '#6fc3ff']) {
      expect(styleNoComments.toLowerCase(), dark).not.toContain(dark.toLowerCase());
    }
  });

  it('旧五谷暗 class 已删除、新中央选牌浅纸规则仍在；无实时 backdrop-filter', () => {
    expect(styleNoComments).toContain('#app.table-live #centralPick');
    expect(styleNoComments).toContain('#app.table-live #centralPick .cp-veil');
    expect(styleNoComments).not.toMatch(/backdrop-filter\s*:\s*(?!none\b)/);
    expect(styleNoComments).not.toMatch(/backdrop-filter\s*:\s*blur/);
  });

  it('原版整卡/手牌/中央选牌面保持原图：相关规则 filter:none / opacity:1，不改色不裁切', () => {
    for (const sel of ['#app.table-live .general-frame > img.real-general', '#app.table-live .hand .c .real-face', '#app.table-live #centralPick .cp-card img.cp-face']) {
      const start = styleNoComments.indexOf(sel + ' {');
      expect(start, sel).toBeGreaterThan(-1);
      const body = styleNoComments.slice(start, styleNoComments.indexOf('}', start));
      expect(body, sel).toMatch(/filter:\s*none/);
      expect(body, sel).toMatch(/opacity:\s*1/);
    }
  });

  it('响应式布局合同：800×600 手牌 ≥70px、密集档顶部横条、banner 行数变量驱动栈位、缺省禁用钮有实底', () => {
    expect(styleNoComments).toMatch(/@media \(max-width:860px\) \{[\s\S]*?--hand-card-w:70px;/);
    expect(styleNoComments).toContain('--m3-bh:calc(28px + (var(--m3-lines, 1) - 1) * 24px)');
    expect(styleNoComments).toContain('.table:has(.banner[data-lines]) .center .subtitle');
    expect(styleNoComments).toContain('#app.table-live .tile .hand-count-label { position:static');
    // 禁用/常态/悬停的纸按钮有真实渐变底，不是透明底
    const pbDisabled = styleNoComments.slice(styleNoComments.indexOf('#app.table-live .pb:disabled {'));
    expect(pbDisabled.slice(0, pbDisabled.indexOf('}'))).toContain('background:linear-gradient(165deg,#efe8d9,#ded7c8)');
    expect(pbDisabled.slice(0, pbDisabled.indexOf('}'))).not.toContain('background-image:none');
  });

  it('scripts/sync-assets.mjs 清单只保留运行引用的上游映射；退役临时件不再拷', () => {
    expect(syncCode).toContain("need('system/card-back.png', 'system/card-back.png')");
    expect(syncCode).toContain("need('icon/indulgence.png', 'delay/indulgence.png')");
    expect(syncCode).toContain("need('icon/lightning.png', 'delay/lightning.png')");
    expect(syncCode).toContain('for (const name of cardTypes) need(`card/${name}.png`)');
    expect(syncCode).toContain('need(`big-card/${BIG_CARD_ALIAS[name] ?? name}.png`, `big-card/${name}.png`)');
    expect(syncCode).toContain('for (const name of equipNames) need(`equips/${name}.png`, `equip/${name}.png`)');
    expect(syncCode).toContain('need(`generals/card/${name}.jpg`, `general/${name}.jpg`)');
    for (const retired of ['fullskin/generals/full', 'fullskin/system/handcard', 'system/button/platter', 'system/frame', 'system/magatamas', 'system/phase', 'system/roles', 'kingdom/icon']) {
      expect(syncCode, retired).not.toContain(retired);
    }
    // 只复制不改图：脚本仍只用 cpSync，不引入图像处理库。
    expect(syncScript).not.toMatch(/sharp|jimp|canvas|imagemagick/i);
  });

  it('src/** 运行代码只引用仍被同步的原版素材目录；不再引用已退役映射', () => {
    const files = [...walk(resolve(ROOT, 'src'), ['.ts', '.css', '.html'])];
    const joined = files.map((f) => readFileSync(f, 'utf8')).join('\n');
    for (const retired of ['/assets/image/platter/', '/assets/image/frame/', '/assets/image/full/', '/assets/image/hp/', '/assets/image/phase/', '/assets/image/role/', '/assets/image/handcard/', '/assets/image/kingdom/']) {
      expect(joined.includes(retired), retired).toBe(false);
    }
    for (const kept of ['/assets/image/card/', '/assets/image/big-card/', '/assets/image/equip/', '/assets/image/general/', '/assets/image/system/card-back.png', '/assets/image/delay/']) {
      expect(joined.includes(kept), kept).toBe(true);
    }
  });
});
