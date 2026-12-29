#!/usr/bin/env node
/**
 * 把**界面真正用到的**素材从参照仓库拷到 `public/assets/`（不入 git）。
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
 * 2. **只拷用得到的**：清单的每一项都要能在 `src/web/` 里找到引用它的地方。
 *    多拷的素材不会报错，只会让这个目录慢慢长出一个没人知道该不该删的垃圾堆。
 *
 * 已知的命名陷阱（**不拷大图，但记在这里**，将来做「牌面详情」时直接用）：
 * `image/big-card/` 有 8 个文件在源仓库里是**全小写**（`axe/spear/chitu/dayuan/dilu/jueying/
 * zhuahuangfeidian/zixing`），另有 2 张**根本没有大图**（`Blade`、`Halberd`，回退 `image/card/`）。
 * 完整对照见 `openspec/changes/archive/2026-10-14-phase01-add-standard-108-deck/card-fields.md`。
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
const kingdoms = ['wei', 'shu', 'wu', 'qun'];
const phases = ['round_start', 'start', 'judge', 'draw', 'play', 'discard', 'finish'];
const platterButtons = ['confirm', 'cancel', 'discard'];
const platterStates = ['normal', 'hover', 'down', 'disabled'];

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

// ── 牌面：32 个牌型，全部精确命中（这个目录里没有大小写陷阱）──
for (const name of cardTypes) need(`card/${name}.png`);

// ── 大牌图（出牌展示区用）：**不能直拼**，目录里大小写混用 ──
// 约定见 `openspec/changes/archive/2026-10-14-phase01-add-standard-108-deck/card-fields.md`。
// `Blade`（青龙偃月刀）与 `Halberd`（方天画戟）**没有大图**——运行时回退 `card/`。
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
  // 目标端统一改名为 `objectName.png`，运行时才能直拼
  need(`big-card/${BIG_CARD_ALIAS[name] ?? name}.png`, `big-card/${name}.png`);
}

// ── 装备名称条：17 件 ──
for (const name of equipNames) need(`equips/${name}.png`, `equip/${name}.png`);

// ── 武将：按 `generals.json` 当前将池动态读取（phase24 后 51 人）拷卡面与立绘（phase20 的选将界面与牌桌立绘用）──
for (const name of generals) {
  need(`generals/card/${name}.jpg`, `general/${name}.jpg`);
  need(`fullskin/generals/full/${name}.png`, `full/${name}.png`);
}

// ── 界面固定件：**逐个列出**，每个都要能在 src/web/ 里找到引用 ──
// 座位状态框：style.css 的 `.tile[data-frame=…]`
for (const state of ['playing', 'responding', 'sos']) need(`system/frame/${state}.png`, `frame/${state}.png`);

// 托盘与三钮四态：style.css 的 `.platter` / `.pb.confirm|cancel|discard`
need('system/button/platter/bg.png', 'platter/bg.png');
for (const button of platterButtons) {
  for (const state of platterStates) {
    need(`system/button/platter/${button}/${state}.png`, `platter/${button}/${state}.png`);
  }
}

// 牌背：style.css 的 `.pile .back`
need('system/card-back.png', 'system/card-back.png');

// 势力角标：table.ts 的 `kingdom/${…}.png`
for (const kingdom of kingdoms) need(`kingdom/icon/${kingdom}.png`, `kingdom/${kingdom}.png`);

// 体力勾玉：table.ts 的 `renderPips` 只用「满」与「空」两张
need('system/magatamas/1.png', 'hp/1.png');
need('system/magatamas/0.png', 'hp/0.png');

// 阶段条：table.ts 的 `PHASE_FILE`
for (const phase of phases) need(`system/phase/${phase}.png`, `phase/${phase}.png`);

// 身份牌：只画「主公」与「未知」两种——主公是公开的，其余身份只有本人知道
need('system/roles/lord.png', 'role/lord.png');
need('system/roles/unknown.png', 'role/unknown.png');

// 延时锦囊图标：table.ts 的 `delay/${card.objectName}.png`
need('icon/indulgence.png', 'delay/indulgence.png');
need('icon/lightning.png', 'delay/lightning.png');

// 手牌数角标底图：table.ts 的 `.handnum img`
for (const kingdom of kingdoms) need(`fullskin/system/handcard/${kingdom}.png`, `handcard/${kingdom}.png`);

// ── 对账：缺一个就退出，不拷 ──
if (problems.length) {
  console.error(`对账失败：参照仓库里缺 ${problems.length} 个界面需要的文件。`);
  for (const problem of problems) console.error(`  - ${problem}`);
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
console.log(`  牌面 ${cardTypes.length} · 装备条 ${equipNames.length} · 武将卡与立绘各 ${generals.length}`);
console.log(`  加上界面固定件，共 ${pairs.length} 个文件（全部逐个对过账，且在 src/web/ 里找得到引用）`);
