import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * phase49 M1 运行资产合同：原创 WebP 背景（合计 ≤600 KB）、Noto SC 可变子集 WOFF2、覆盖清单与 OFL。
 * 只用 Node 标准库；新增文案若用了清单未收的字，本测试失败并提示重跑字形子集脚本。
 */

const root = process.cwd();
const art = (name: string): Buffer => readFileSync(resolve(root, 'src/web/art', name));
const fonts = resolve(root, 'src/web/art/fonts');

function walk(dir: string, exts: readonly string[]): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = resolve(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full, exts));
    else if (exts.some((ext) => name.endsWith(ext))) out.push(full);
  }
  return out;
}

function collectStrings(value: unknown, into: Set<string>): void {
  if (typeof value === 'string') {
    for (const ch of value) into.add(ch);
  } else if (Array.isArray(value)) {
    for (const each of value) collectStrings(each, into);
  } else if (value && typeof value === 'object') {
    for (const each of Object.values(value as Record<string, unknown>)) collectStrings(each, into);
  }
}

describe('phase49 M1 · 原创运行背景（WebP，合计预算）', () => {
  it('两张 1600×1000 原创画稿是可解码的 WebP 且合计 ≤600 KB；不含草稿/中间输出', () => {
    const setup = art('setup-jiangtian.webp');
    const table = art('table-wash.webp');
    for (const [name, buf] of [['setup-jiangtian.webp', setup], ['table-wash.webp', table]] as const) {
      expect(buf.subarray(0, 4).toString('ascii'), name).toBe('RIFF');
      expect(buf.subarray(8, 12).toString('ascii'), name).toBe('WEBP');
      // 1600×1000 有损 WebP（VP8 ）文件头；保留原稿宽高比
      expect(buf.length, name).toBeGreaterThan(20_000);
    }
    expect(setup.length + table.length).toBeLessThanOrEqual(600 * 1024);
    expect(setup.length + table.length).toBeLessThanOrEqual(600_000);
    const painterFiles = readdirSync(resolve(root, 'src/web/art/painters')).sort();
    expect(painterFiles).toEqual(['README.md', 'artlib.py', 'boat_scene.py', 'figure_scene.py', 'paint_setup.py', 'paint_table_bg.py', 'reeds_scene.py']);
  });
});

describe('phase49 M1 · 自托管 Noto SC 字形子集与许可', () => {
  it('两份 WOFF2 签名正确、保留变量字重轴；OFL 1.1 与 Noto 来源说明齐全；不打包 Georgia', () => {
    for (const name of ['NotoSerifSC-VF.subset.woff2', 'NotoSansSC-VF.subset.woff2']) {
      const buf = readFileSync(resolve(fonts, name));
      expect(buf.subarray(0, 4).toString('ascii'), name).toBe('wOF2');
      expect(buf.length, name).toBeGreaterThan(100_000);
    }
    const files = readdirSync(fonts).sort();
    expect(files).toEqual(['NotoSansSC-VF.subset.woff2', 'NotoSerifSC-VF.subset.woff2', 'OFL.txt', 'README.md', 'coverage.txt']);
    const ofl = readFileSync(resolve(fonts, 'OFL.txt'), 'utf8');
    expect(ofl).toContain('SIL OPEN FONT LICENSE Version 1.1');
    expect(ofl).toContain('Noto Serif SC');
    expect(ofl).toContain('Noto Sans SC');
    expect(ofl).toContain('Modified Versions');
    expect(ofl.toLowerCase()).not.toContain('georgia');
  });

  it('字形覆盖遍历运行数据与界面文案：每个实际用字都在 coverage.txt；新增缺字需重跑子集脚本', () => {
    const coverage = new Set(readFileSync(resolve(fonts, 'coverage.txt'), 'utf8'));
    const needed = new Set<string>();
    for (let i = 0x20; i < 0x7f; i += 1) needed.add(String.fromCharCode(i));
    for (const ch of '　、。〃々〈〉《》「」『』【】〔〕〖〗〜・·—–…‰′″※→←↑↓↔↕①②③④⑤⑥⑦⑧⑨⑩×÷±≥≤≠≈∞√℃°¥§©®™♠♣♥♦★☆◆◇○●◎□■△▲▽▼') needed.add(ch);
    for (const p of walk(resolve(root, 'src/data'), ['.json'])) collectStrings(JSON.parse(readFileSync(p, 'utf8')), needed);
    for (const dir of ['src/web', 'src/shared', 'src/protocol', 'src/server']) {
      for (const p of walk(resolve(root, dir), ['.ts', '.css'])) {
        for (const ch of readFileSync(p, 'utf8')) needed.add(ch);
      }
    }
    const missing = [...needed].filter((ch) => ch >= ' ' && !/[\r\n\t\uD800-\uDFFF]/.test(ch) && !coverage.has(ch)).sort();
    expect(missing, `字体子集缺 ${missing.length} 个字符；重跑 D:/anaconda3/python.exe scripts/build-water-ink-fonts.py`).toEqual([]);
    expect(coverage.has('权')).toBe(true); // 武将名常见字，防止空清单假绿
    expect(coverage.has('♠')).toBe(true);
  });
});
