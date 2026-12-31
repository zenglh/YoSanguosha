import { describe, expect, it } from 'vitest';
import rawGenerals from '../src/data/generals.json';
import rawSkills from '../src/data/skills.json';
import { Rng } from '../src/engine/rng';
import { generalCandidateTooltip } from '../src/web/client/info';
import { explicitSeed, explicitSuccessor as successorSeed, withSeed } from '../src/web/client/setup';
import { PointerLatch } from '../src/web/client/pointer-latch';
import { TOOLTIP_ABOVE_GAP, TOOLTIP_GAP, TOOLTIP_MARGIN, placeAboveAnchor, placeAnchored, placeNearPointer } from '../src/web/ui/tooltip';

/**
 * phase41：终局「重新开始」种子语义 + 选将候选悬停武将信息（纯逻辑测试）。
 * DOM 点击/悬停/截图由真实浏览器证据 `tmp/ui-restart-tooltip/` 覆盖。
 */

interface GeneralRow {
  readonly objectName: string;
  readonly name: string;
  readonly kingdom: string;
  readonly maxHp: number;
  readonly skills?: readonly string[];
  readonly lordSkill?: string;
}
interface SkillRow {
  readonly objectName: string;
  readonly name: string;
  readonly desc: string;
}

const GENERALS = rawGenerals as readonly GeneralRow[];
const SKILLS = new Map((rawSkills as readonly SkillRow[]).map((row) => [row.objectName, row]));

describe('重新开始的种子语义（phase41 → phase46 远程客户端）', () => {
  it('显式 ?seed=N：安全整数原样作为 StartSetup.seed；空串/非数值/非安全整数不算显式', () => {
    for (const raw of ['?seed=42', '?players=2&seed=42', '?seed=0', '?seed=-7', '?seed=4294967295']) {
      expect(explicitSeed(raw)).toBe(Number(new URLSearchParams(raw).get('seed')));
    }
    for (const raw of ['', '?players=2', '?seed=', '?seed=%20', '?seed=abc', '?seed=NaN', '?seed=Infinity']) {
      expect(explicitSeed(raw)).toBeUndefined();
    }
  });

  it('显式模式：后继种子是上一局种子的无符号 32 位值 +1，溢出回到 0（客户端仅纯 helper explicitSuccessor，与服务端 shared 同值）', () => {
    expect(successorSeed(42)).toBe(43);
    expect(successorSeed(0)).toBe(1);
    expect(successorSeed(4294967294)).toBe(4294967295);
    expect(successorSeed(4294967295)).toBe(0);
    expect(successorSeed(-1)).toBe(0);
    expect(successorSeed(3.9)).toBe(4);
  });

  it('显式模式连续重开：同一起始 N 得到确定且递增的后继串，重开不会永远同一局', () => {
    const chain = (initial: number, games: number): number[] => {
      const seeds = [initial];
      for (let i = 1; i < games; i += 1) seeds.push(successorSeed(seeds[i - 1]!));
      return seeds;
    };
    expect(chain(42, 4)).toEqual([42, 43, 44, 45]);
    expect(chain(42, 4)).toEqual(chain(42, 4));
    expect(new Set(chain(7, 20)).size).toBe(20);
    expect(chain(4294967295, 3)).toEqual([4294967295, 0, 1]);
  });

  it('默认页面重开不使用客户端随机源：种子只来自服务端 started.setup.seed（WebCrypto/time fallback/nextGameSeed 已删除，由 server crypto 与 store started 测试覆盖）', () => {
    // 该文件不再 import 任何 WebCrypto/种子生成器；显式 successor 仍不触碰随机（纯函数）
    const first = successorSeed(42);
    expect([42, first, successorSeed(first)]).toEqual([42, 43, 44]);
  });

  it('不同种子给出不同 rng 序列；同一种子仍完全确定（重开的新局真换了随机流）', () => {
    const draws = (seed: number): number[] => {
      const rng = new Rng(seed);
      return Array.from({ length: 6 }, () => rng.int(1_000_000));
    };
    expect(draws(42)).toEqual(draws(42));
    const next = successorSeed(42);
    expect(next).not.toBe(42);
    expect(draws(next)).not.toEqual(draws(42));
  });
});

describe('选将候选悬停模型：池内 51 将逐一核对权威数据（phase41）', () => {
  it('池仍是 51 将、7 名有主公技；每个候选都有模型且字段完整', () => {
    expect(GENERALS).toHaveLength(51);
    const lords = GENERALS.filter((entry) => entry.lordSkill !== undefined);
    expect(lords.map((entry) => entry.objectName).sort()).toEqual(
      ['caocao', 'caopi', 'liubei', 'liushan', 'sunquan', 'yuanshao', 'zhangjiao'].sort(),
    );
    for (const entry of GENERALS) {
      const model = generalCandidateTooltip(entry.objectName);
      expect(model, entry.objectName).toBeDefined();
      expect(model!.title).toBe(entry.name);
      expect(model!.kind).toContain('武将');
      expect(model!.subtitle).toContain(`体力上限 ${entry.maxHp}`);
      expect(model!.subtitle).toContain('势力 ');
      expect(model!.subtitle).not.toMatch(/undefined|NaN|\[object/);
    }
    expect(generalCandidateTooltip('not-a-general')).toBeUndefined();
  });

  it('每个武将的全部一般技能逐条展示：技能名与完整中文说明逐字等于 skills.json（不截断）', () => {
    let checkedSections = 0;
    for (const entry of GENERALS) {
      const model = generalCandidateTooltip(entry.objectName)!;
      const generalKeys = entry.skills ?? [];
      const expectedSectionCount = generalKeys.length + (entry.lordSkill ? 1 : 0);
      expect(model.sections, entry.objectName).toHaveLength(expectedSectionCount);
      generalKeys.forEach((key, index) => {
        const row = SKILLS.get(key);
        expect(row, `${entry.objectName}:${key} 必须在 skills.json 里`).toBeDefined();
        const section = model.sections[index]!;
        expect(section.heading).toBe(row!.name);
        expect(section.text).toBe(row!.desc);
        expect(section.heading).not.toBe(key);
        expect(section.heading).not.toMatch(/undefined|NaN/);
        expect(section.text.length).toBeGreaterThan(0);
        expect(section.text).not.toMatch(/undefined|NaN|\[object/);
        checkedSections += 1;
      });
    }
    expect(checkedSections).toBe(79); // generals.json 一般技能引用 79 次（mashu 马超/庞德复用）
  });

  it('7 名主公将：主公技也展示、标题清楚标注「主公技」、说明原文完整（含若愚觉醒/限定等字样）', () => {
    let lordSections = 0;
    for (const entry of GENERALS) {
      const model = generalCandidateTooltip(entry.objectName)!;
      const generalCount = (entry.skills ?? []).length;
      const lordSectionsInModel = model.sections.slice(generalCount);
      if (!entry.lordSkill) {
        expect(lordSectionsInModel, entry.objectName).toHaveLength(0);
        for (const section of model.sections) expect(section.heading).not.toContain('主公技');
        continue;
      }
      lordSections += 1;
      const row = SKILLS.get(entry.lordSkill)!;
      expect(lordSectionsInModel).toHaveLength(1);
      const lord = lordSectionsInModel[0]!;
      expect(lord.heading).toBe(`${row.name}（主公技）`);
      expect(lord.heading).toContain('主公技');
      expect(lord.heading).toContain(row.name);
      expect(lord.text).toBe(row.desc);
      expect(lord.heading).not.toBe(entry.lordSkill);
    }
    expect(lordSections).toBe(7);
    // 逐项点名：若愚原文含「主公技，觉醒技」「限定」等关键规则字样不得删改
    const liushan = generalCandidateTooltip('liushan')!;
    expect(liushan.sections.map((section) => section.heading)).toEqual(['享乐', '放权', '若愚（主公技）']);
    const ruoyu = liushan.sections[2]!;
    expect(ruoyu.text).toBe(SKILLS.get('ruoyu')!.desc);
    expect(ruoyu.text).toContain('主公技，觉醒技');
    expect(ruoyu.text).toContain('永久获得技能【激将】');
    const zhangjiao = generalCandidateTooltip('zhangjiao')!;
    expect(zhangjiao.sections.map((section) => section.heading)).toEqual(['雷击', '鬼道', '黄天（主公技）']);
  });

  it('多技能/长文本武将全部技能都在：曹操、诸葛亮、司马懿、庞统、卧龙诸葛亮、张角、刘禅', () => {
    const expected: Record<string, string[]> = {
      caocao: ['奸雄', '护驾（主公技）'],
      zhugeliang: ['空城', '观星'],
      simayi: ['反馈', '鬼才'],
      pangtong: ['连环', '涅槃'],
      wolong: ['八阵', '看破', '火计'],
      zhangjiao: ['雷击', '鬼道', '黄天（主公技）'],
      liushan: ['享乐', '放权', '若愚（主公技）'],
    };
    for (const [key, headings] of Object.entries(expected)) {
      expect(generalCandidateTooltip(key)!.sections.map((section) => section.heading)).toEqual(headings);
    }
    // 最长描述（93 字悲歌）与三技能卧龙：正文完整、无省略号截断
    const longest = [...SKILLS.values()].sort((a, b) => b.desc.length - a.desc.length)[0]!;
    expect(longest.desc.length).toBeGreaterThan(80);
    const owner = GENERALS.find((entry) => (entry.skills ?? []).includes(longest.objectName))!;
    const section = generalCandidateTooltip(owner.objectName)!.sections.find((each) => each.heading === longest.name)!;
    expect(section.text).toBe(longest.desc);
    expect(section.text.endsWith('…')).toBe(false);
    // 卧龙三技能：每一段都是对应技能的完整描述
    const wolong = generalCandidateTooltip('wolong')!;
    expect(wolong.sections.map((each) => each.text)).toEqual(
      ['bazhen', 'kanpo', 'huoji'].map((key) => SKILLS.get(key)!.desc),
    );
  });
});

describe('浮层定位几何（phase41）：边缘翻转并夹在视口内', () => {
  const size = { width: 360, height: 260 };
  const VIEWPORTS = [
    { width: 1280, height: 785 },
    { width: 1366, height: 768 },
    { width: 1920, height: 1080 },
    { width: 800, height: 1000 },
    { width: 1024, height: 640 },
  ];

  it('锚定在卡片旁：常规位置贴卡片右侧、顶对齐；不遮挡卡片本体', () => {
    const anchor = { left: 400, top: 300, right: 550, bottom: 505 };
    const placed = placeAnchored(anchor, size, { width: 1280, height: 785 });
    expect(placed.left).toBe(anchor.right + TOOLTIP_GAP);
    expect(placed.top).toBe(anchor.top);
  });

  it('靠右边缘自动翻到卡片左侧，靠下边缘上移，始终夹在视口内', () => {
    for (const viewport of VIEWPORTS) {
      const card = { width: 150, height: 205 };
      const anchors = [
        { left: 20, top: 200, right: 20 + card.width, bottom: 200 + card.height },
        { left: viewport.width - 20 - card.width, top: 200, right: viewport.width - 20, bottom: 200 + card.height },
        { left: (viewport.width - card.width) / 2, top: 0, right: (viewport.width + card.width) / 2, bottom: card.height },
        {
          left: (viewport.width - card.width) / 2,
          top: viewport.height - card.height,
          right: (viewport.width + card.width) / 2,
          bottom: viewport.height,
        },
      ];
      for (const anchor of anchors) {
        const placed = placeAnchored(anchor, size, viewport);
        expect(placed.left).toBeGreaterThanOrEqual(TOOLTIP_MARGIN);
        expect(placed.top).toBeGreaterThanOrEqual(TOOLTIP_MARGIN);
        expect(placed.left + size.width).toBeLessThanOrEqual(viewport.width - TOOLTIP_MARGIN);
        expect(placed.top + size.height).toBeLessThanOrEqual(viewport.height - TOOLTIP_MARGIN);
      }
    }
  });

  it('右缘卡翻左、左缘卡放右：不遮住被悬停的卡', () => {
    const viewport = { width: 1280, height: 785 };
    const rightAnchor = { left: 1110, top: 260, right: 1260, bottom: 465 };
    const rightPlaced = placeAnchored(rightAnchor, size, viewport);
    expect(rightPlaced.left).toBe(rightAnchor.left - size.width - TOOLTIP_GAP);
    expect(rightPlaced.left + size.width).toBeLessThanOrEqual(rightAnchor.left);
    const leftAnchor = { left: 16, top: 260, right: 166, bottom: 465 };
    const leftPlaced = placeAnchored(leftAnchor, size, viewport);
    expect(leftPlaced.left).toBe(leftAnchor.right + TOOLTIP_GAP);
    expect(leftPlaced.left).toBeGreaterThanOrEqual(leftAnchor.right);
  });

  it('窄视口两侧都放不下：退到卡片上方居中并水平夹在视口内', () => {
    const viewport = { width: 520, height: 900 };
    const anchor = { left: 185, top: 300, right: 335, bottom: 505 };
    const placed = placeAnchored(anchor, size, viewport);
    expect(placed.left).toBeGreaterThanOrEqual(TOOLTIP_MARGIN);
    expect(placed.left + size.width).toBeLessThanOrEqual(viewport.width - TOOLTIP_MARGIN);
    expect(placed.left).toBeLessThan(anchor.left); // 居中后比卡片左缘更靠左
    expect(placed.top).toBeGreaterThanOrEqual(TOOLTIP_MARGIN);
    expect(placed.top + size.height).toBeLessThanOrEqual(viewport.height - TOOLTIP_MARGIN);
  });

  it('浮层比视口还大时仍从视口左上边距开始，不出现负坐标', () => {
    const tiny = { width: 300, height: 240 };
    const placed = placeAnchored({ left: 100, top: 100, right: 240, bottom: 300 }, size, tiny);
    expect(placed).toEqual({ left: TOOLTIP_MARGIN, top: TOOLTIP_MARGIN });
  });

  it('跟随鼠标（局内既有行为）：右下默认，边缘翻左上并夹住', () => {
    const viewport = { width: 1280, height: 785 };
    expect(placeNearPointer(100, 100, size, viewport)).toEqual({ left: 116, top: 116 });
    const nearRightBottom = placeNearPointer(1270, 780, size, viewport);
    expect(nearRightBottom.left).toBe(1270 - size.width - TOOLTIP_GAP);
    expect(nearRightBottom.top).toBe(780 - size.height - TOOLTIP_GAP);
    const clamped = placeNearPointer(5000, 5000, size, viewport);
    expect(clamped.left).toBe(viewport.width - size.width - TOOLTIP_MARGIN);
    expect(clamped.top).toBe(viewport.height - size.height - TOOLTIP_MARGIN);
  });
});

describe('phase49 M1 · 选将纸签上方优先定位与夹取', () => {
  const size = { width: 434, height: 284 };
  it('默认浮在卡片正上方居中，与牌顶留 20px 间距；对应 1600×1000 定稿位置', () => {
    const viewport = { width: 1600, height: 1000 };
    const anchor = { left: 426, top: 341, right: 654, bottom: 672 };
    const placed = placeAboveAnchor(anchor, size, viewport);
    expect(placed).toEqual({ left: 323, top: 37, placement: 'above' });
    expect(placed.left + size.width / 2).toBe(540);
    expect(placed.top + size.height).toBe(anchor.top - TOOLTIP_ABOVE_GAP);
  });
  it('左右边缘居中后夹在视口边距内；不溢出', () => {
    const viewport = { width: 1600, height: 1000 };
    const leftMost = placeAboveAnchor({ left: 0, top: 341, right: 228, bottom: 672 }, size, viewport);
    expect(leftMost.left).toBe(TOOLTIP_MARGIN);
    expect(leftMost.top).toBe(37);
    const rightMost = placeAboveAnchor({ left: 1372, top: 341, right: 1600, bottom: 672 }, size, viewport);
    expect(rightMost.left).toBe(viewport.width - size.width - TOOLTIP_MARGIN);
  });
  it('上方放不下翻到卡片下方；下方也不够时改到右侧，再窄则夹回视口', () => {
    const below = placeAboveAnchor({ left: 240, top: 100, right: 468, bottom: 431 }, { width: 300, height: 280 }, { width: 1600, height: 1000 });
    expect(below.placement).toBe('below');
    expect(below.top).toBe(431 + TOOLTIP_ABOVE_GAP);
    const right = placeAboveAnchor({ left: 800, top: 100, right: 1028, bottom: 431 }, { width: 434, height: 500 }, { width: 2000, height: 600 });
    expect(right.placement).toBe('right');
    expect(right.left).toBe(1028 + TOOLTIP_ABOVE_GAP);
    expect(right.top).toBeGreaterThanOrEqual(TOOLTIP_MARGIN);
    expect(right.top + 500).toBeLessThanOrEqual(600 - TOOLTIP_MARGIN);
    for (const viewport of [{ width: 800, height: 600 }, { width: 520, height: 420 }, { width: 320, height: 260 }]) {
      const tinySize = { width: Math.min(434, viewport.width - 2 * TOOLTIP_MARGIN), height: Math.min(360, viewport.height - 2 * TOOLTIP_MARGIN) };
      const placed = placeAboveAnchor({ left: viewport.width / 2 - 110, top: 120, right: viewport.width / 2 + 110, bottom: 350 }, tinySize, viewport);
      expect(placed.left).toBeGreaterThanOrEqual(TOOLTIP_MARGIN);
      expect(placed.top).toBeGreaterThanOrEqual(TOOLTIP_MARGIN);
      expect(placed.left + tinySize.width).toBeLessThanOrEqual(Math.max(TOOLTIP_MARGIN, viewport.width - TOOLTIP_MARGIN));
      expect(placed.top + tinySize.height).toBeLessThanOrEqual(Math.max(TOOLTIP_MARGIN, viewport.height - TOOLTIP_MARGIN));
    }
  });
});

describe('重开后的地址栏 seed 同步（phase41 返修）', () => {
  it('withSeed 只替换 seed 值：players/pace/debug/seat 等其它查询参数原样保留', () => {
    expect(withSeed('?players=2&seed=42&pace=fast', 43)).toBe('?players=2&seed=43&pace=fast');
    expect(withSeed('?seed=42&players=5&pace=slow&debug=overlap&seat=2', 43)).toBe(
      '?seed=43&players=5&pace=slow&debug=overlap&seat=2',
    );
    expect(withSeed('?players=2&pace=fast&debug=interaction&seat=1', 44)).toBe(
      '?players=2&pace=fast&debug=interaction&seat=1&seed=44',
    );
  });

  it('连续重开 42→43→44 地址栏值跟着实际新局种子走；0/负数/溢出值按十进制写入', () => {
    let search = '?players=2&seed=42&pace=fast';
    search = withSeed(search, 43);
    expect(new URLSearchParams(search).get('seed')).toBe('43');
    search = withSeed(search, 44);
    expect(search).toBe('?players=2&seed=44&pace=fast');
    expect(new URLSearchParams(withSeed('?seed=0', 1)).get('seed')).toBe('1');
    expect(new URLSearchParams(withSeed('?seed=-7', 0)).get('seed')).toBe('0');
    // 同一当前种子重复调用幂等
    expect(withSeed(search, 44)).toBe(search);
  });
});


describe('重开指针短闩：单调时钟滑动静默期（r3，时钟由调用方注入便于纯函数单测）', () => {
  const W = 600;

  it('初始窗口 600ms：后续指针点击在 120/350/469/500ms 均被吞，且各把静默期续到 now+600ms', () => {
    for (const dt of [120, 350, 469, 500]) {
      const latch = new PointerLatch();
      const t0 = 1000;
      latch.arm(t0, W);
      expect(latch.until).toBe(t0 + W);
      expect(latch.shouldSwallow(1, t0 + dt), `dt=${dt}`).toBe(true);
      // 被吞后不是保留旧截止，而是从这一击重新计满一个静默窗口
      expect(latch.until).toBe(t0 + dt + W);
    }
  });

  it('标准三连击 200+200ms：第二击续期后第三击也被吞；停止满窗口后下一次指针点击才被接受', () => {
    const latch = new PointerLatch();
    latch.arm(1000, W);
    expect(latch.shouldSwallow(1, 1218)).toBe(true); // 距首击 218ms
    expect(latch.until).toBe(1818);
    expect(latch.shouldSwallow(2, 1434)).toBe(true); // 距首击 434ms，detail=2 的物理连击同样按 >0 处理
    expect(latch.until).toBe(2034);
    // 最后一击被吞起静默满 600ms 前仍吞、满/过之后放行（不再续期）
    expect(latch.shouldSwallow(1, 2033)).toBe(true);
    expect(latch.until).toBe(2633);
    expect(latch.shouldSwallow(1, 2633)).toBe(false);
    expect(latch.until).toBe(2633);
  });

  it('500+500ms 四连节奏：第二击晚于首窗边界仍被吞并续期，后续每击间隔 <600ms 都续期', () => {
    const latch = new PointerLatch();
    latch.arm(1000, W); // 首窗截止 1600
    expect(latch.shouldSwallow(1, 1500)).toBe(true); // 首窗内
    expect(latch.until).toBe(2100);
    // t0+1000ms：原始首窗 1600 早已过期，但距上一击仅 500ms <600 → 必须仍被吞并续期
    expect(latch.shouldSwallow(1, 2000)).toBe(true);
    expect(latch.until).toBe(2600);
    expect(latch.shouldSwallow(1, 2500)).toBe(true);
    expect(latch.until).toBe(3100);
    // 停止后满 600ms 才恢复
    expect(latch.shouldSwallow(1, 3099)).toBe(true); // 这仍是一次连击 → 再续
    expect(latch.until).toBe(3699);
    expect(latch.shouldSwallow(1, 3699)).toBe(false);
  });

  it('t1=300ms 被吞后续期：t2=600ms 虽已到/过首窗原始截止（t0+600），距 t1 仅 300ms 仍须被挡', () => {
    const latch = new PointerLatch();
    latch.arm(1000, W);
    const originalUntil = latch.until;
    expect(originalUntil).toBe(1600);
    expect(latch.shouldSwallow(1, 1300)).toBe(true);
    expect(latch.until).toBe(1900);
    expect(1600 >= originalUntil).toBe(true); // 已到首窗边界，无续期时 now>=until 会放行
    expect(latch.shouldSwallow(1, 1600)).toBe(true);
    expect(latch.until).toBe(2200);
    // 不再点击，等满最后一击后的静默期：正常单击恢复
    expect(latch.shouldSwallow(1, 2200)).toBe(false);
  });

  it('静默期过期后不复活；接受一次选中/新局 mount 的 clear 会把闩与窗口彻底归零', () => {
    const latch = new PointerLatch();
    latch.arm(1000, W);
    expect(latch.shouldSwallow(1, 1599)).toBe(true);
    expect(latch.until).toBe(2199);
    expect(latch.shouldSwallow(1, 2199)).toBe(false);
    expect(latch.shouldSwallow(1, 99999)).toBe(false);
    latch.arm(1000, W);
    expect(latch.shouldSwallow(1, 1100)).toBe(true);
    latch.clear();
    expect(latch.until).toBe(0);
    expect(latch.shouldSwallow(1, 1101)).toBe(false);
    expect(latch.shouldSwallow(1, 0)).toBe(false);
  });

  it('键盘/Tab+Enter/Space 与辅助技术的 click detail===0 立即放行且不续期、不消耗指针静默期', () => {
    const latch = new PointerLatch();
    latch.arm(1000, W);
    expect(latch.shouldSwallow(0, 1100)).toBe(false);
    expect(latch.until).toBe(1600);
    expect(latch.shouldSwallow(0, 1200)).toBe(false);
    expect(latch.until).toBe(1600);
    // 键盘没有改写闩：随后真实指针在首窗内仍按原截止被吞并续期
    expect(latch.shouldSwallow(1, 1200)).toBe(true);
    expect(latch.until).toBe(1800);
    // 负数 detail（非物理/异常合成）同样不进入
    expect(latch.shouldSwallow(-1, 1250)).toBe(false);
  });

  it('重新 arm 会重设窗口与截止；非正窗口视为关闭；静默期以传入单调 now 为准不受墙钟影响', () => {
    const latch = new PointerLatch();
    latch.arm(1000, W);
    expect(latch.shouldSwallow(1, 1100)).toBe(true);
    expect(latch.until).toBe(1700);
    latch.arm(2000, 300);
    expect(latch.until).toBe(2300);
    expect(latch.shouldSwallow(1, 2299)).toBe(true);
    expect(latch.until).toBe(2599);
    latch.arm(0, 0);
    expect(latch.until).toBe(0);
    expect(latch.shouldSwallow(1, 1)).toBe(false);
    latch.arm(5000, -50);
    expect(latch.until).toBe(0);
    expect(latch.shouldSwallow(1, 5001)).toBe(false);
  });
});
