#!/usr/bin/env node
/**
 * 把**运行界面仍引用的**原版素材从参照仓库拷到 `public/assets/`（不入 git）。
 *
 * **只复制，零图像处理**——素材是 CC BY-NC-ND 4.0，禁止演绎（不得裁剪、重压缩、抠图、调色）。
 * 见 `NOTICE`。
 *
 * 用法：`node scripts/sync-assets.mjs`（重复跑安全；先清目标再拷）。
 *
 * 有两件事这个脚本必须做对，否则本机发现不了：
 *
 * 1. **对账**：拷之前把清单里每一个文件都到参照仓库的真实目录里核一遍，
 *    **缺一个就报错退出、什么都不拷**。Windows 的文件系统**不区分大小写**，
 *    `image/big-card/Spear.png` 这种写错的路径在本机照样能打开，到了 Linux 就是 404——
 *    只有「列目录 + 字符串精确比对」拦得住（`existsSync` 拦不住）。
 * 2. **只拷用得到的**：清单的每一项都要能在 `src/**` 的运行路径里找到引用它的地方。
 *    多拷的素材不会报错，只会让这个目录慢慢长出一个没人知道该不该删的垃圾堆。
 *
 * phase49 M2/M3b 对账（2026-12-31 / 2027-01-01）：旧暗色牌桌的界面临时件已退出运行路径，
 * 映射随 `src/web/style.css`、`src/web/ui/table.ts`、`src/web/client/*` 的实际引用收敛：
 *   - 已移除（无任何运行引用）：`fullskin/generals/full` 立绘、`system/frame` 座位框、
 *     `system/button/platter` 托盘位图、`kingdom/icon` 势力角标、`system/magatamas` 勾玉、
 *     `system/phase` 阶段条、`system/roles` 身份牌、`fullskin/system/handcard` 手牌底图。
 *   - 仍保留：`card/`（普通牌面/缺大图回退/观星与判定小图）、`big-card/`（手牌/出牌/中央选牌原牌面）、
 *     `equip/`（装备缺大图回退）、`general/`（点将/牌桌/终局整卡）、`system/card-back.png`（牌背/牌堆）、
 *     `delay/`（自己判定区延时锦囊小图）。
 *   - `public/assets/` 里旧映射留下的实际文件不由此脚本删除或改写；本清单只决定今后同步什么。
 *
 * 已知命名映射：`image/big-card/` 有 8 个文件在源仓库里是**全小写**，另有 2 张**根本没有大图**
 * （`Blade`、`Halberd`，运行时回退 `image/card/` 或 `image/equip/`）。
 * 完整对照见 `openspec/changes/archive/2026-10-14-phase01-add-standard-108-deck/card-fields.md`；
 * 运行时解析单源见 `src/web/ui/card-art.ts` 与 `src/web/client/pick.ts`。
 */

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = 'D:/GitRepository/QSanguosha/image';
const OUT = join(ROOT, 'public/assets/image');

const read = (relative) => JSON.parse(readFileSync(join(ROOT, relative), 'utf8'));
const cards = read('src/data/cards.json');
const cardTypes = [...new Set(cards.map((card) => card.objectName))];
const equipNames = [...new Set(cards.filter((c) => c.type === 'equip').map((c) => c.objectName))];
const generals = read('src/data/generals.json').map((entry) => entry.objectName);

/**
 * 按**精确大小写**在目录里找一个条目。
 *
 * `existsSync(join(dir, name))` 在 Windows 上不区分大小写，**拦不住拼错的路径**；
 * 列目录再逐字符串比才拦得住。
 */
const entryCache = new Map();
function findExact(dir, name) {
  let entries = entryCache.get(dir);
  if (!entries) {
    // 目录本身不存在也当成「空目录」——让调用方按「缺文件」统一报出来，
    // 而不是抛一个裸的 readdir 错误（那样对账信息就丢了）
    entries = existsSync(join(SRC, dir)) ? new Set(readdirSync(join(SRC, dir))) : new Set();
    entryCache.set(dir, entries);
  }
  return entries.has(name) ? name : undefined;
}

/** 要拷的每一对：`from` 相对 `SRC`，`to` 相对 `OUT` */
const pairs = [];
const problems = [];

/** 声明「我需要这个文件」，缺了记一笔 */
const need = (from, to = from) => {
  const slash = from.lastIndexOf('/');
  const ok = slash < 0 ? findExact('', from) : findExact(from.slice(0, slash), from.slice(slash + 1));
  if (ok) pairs.push({ from, to });
  else problems.push(`image/${from}`);
};

// ── 普通牌面：32 个牌型，全部精确命中。运行引用：card-art.ts CARD_FACE_SRC（缺大图回退/判定小图）、
//    view-model.ts 观星小图、pick.ts Blade/Halberd 回退。──
for (const name of cardTypes) need(`card/${name}.png`);

// ── 大牌图（手牌/出牌展示/中央选牌/装备槽）：目录里大小写混用，目标端统一改成 `objectName.png`。──
// `Blade`（青龙偃月刀）与 `Halberd`（方天画戟）**没有大图**——运行时回退 `card/`（手牌/选牌）或 `equip/`（装备槽）。
const BIG_CARD_ALIAS = {
  Axe: 'axe',
  Spear: 'spear',
  ChiTu: 'chitu',
  DaYuan: 'dayuan',
  DiLu: 'dilu',
  JueYing: 'jueying',
  ZhuaHuangFeiDian: 'zhuahuangfeidian',
  ZiXing: 'zixing',
};
const NO_BIG_CARD = new Set(['Blade', 'Halberd']);
for (const name of cardTypes) {
  if (NO_BIG_CARD.has(name)) continue;
  need(`big-card/${BIG_CARD_ALIAS[name] ?? name}.png`, `big-card/${name}.png`);
}

// ── 装备小图：17 件。运行引用：card-art.ts EQUIP_FALLBACK_SRC（Blade/Halberd 装备槽回退）。──
for (const name of equipNames) need(`equips/${name}.png`, `equip/${name}.png`);

// ── 武将整卡：按 `generals.json` 当前将池（51 人）。运行引用：card-art.ts GENERAL_ART_SRC、
//    view-model.ts 点将/终局揭晓、table.ts 牌桌整卡。原版 jpg 一律原样复制，不裁不压。──
for (const name of generals) {
  need(`generals/card/${name}.jpg`, `general/${name}.jpg`);
}

// ── 牌背：桌面牌堆/弃牌堆背景、对手手牌扇、中央选牌暗背。运行引用：card-art.ts CARD_BACK_SRC、pick.ts、style.css `.back`。──
need('system/card-back.png', 'system/card-back.png');

// ── 延时锦囊小图：自己判定区（table.ts `/assets/image/delay/${card.objectName}.png`）；虚拟延时锦囊走普通牌面。──
need('icon/indulgence.png', 'delay/indulgence.png');
need('icon/lightning.png', 'delay/lightning.png');

// ── 对账：缺一个就退出，不拷 ──
if (problems.length) {
  console.error(`对账失败：参照仓库里缺 ${problems.length} 个界面需要的文件。`);
  for (const problem of problems) console.error(`  - image/${problem}`);
  console.error('\n素材没拷。先确认 D:/GitRepository/QSanguosha 是完整的工作树。');
  process.exit(1);
}

// ── 拷贝（先清目标，免得留下已删素材的残骸）──
rmSync(OUT, { recursive: true, force: true });
for (const { from, to } of pairs) {
  const target = join(OUT, to);
  mkdirSync(dirname(target), { recursive: true });
  cpSync(join(SRC, from), target);
}

console.log('素材已同步到 public/assets/image/');
console.log(`  普通牌面 ${cardTypes.length} · 大牌 ${cardTypes.length - NO_BIG_CARD.size} · 装备小图 ${equipNames.length} · 武将整卡 ${generals.length} · 牌背 1 · 延时锦囊 2`);
console.log(`  共 ${pairs.length} 个文件（全部逐个对过账，且在 src/web 运行路径里找得到引用）`);
