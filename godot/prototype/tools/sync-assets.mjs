#!/usr/bin/env node
/* global console, process -- Node globals; this file lives outside scripts/ so the root ESLint override does not reach it. */
/**
 * Copy the few real assets the Godot prototype uses from the web build's
 * public/assets/image/ into godot/prototype/assets/.
 *
 * The art is CC BY-NC-ND 4.0 (see the repository NOTICE): this script only copies
 * files byte-for-byte. It never resizes, crops, re-compresses or recolors anything.
 * The copied files stay local (godot/prototype/.gitignore excludes assets/).
 *
 * Usage (from the repository root, after public/assets/ exists):
 *   node godot/prototype/tools/sync-assets.mjs
 */

import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PROTOTYPE = join(dirname(fileURLToPath(import.meta.url)), '..');
const REPO = join(PROTOTYPE, '..', '..');
const SRC = join(REPO, 'public', 'assets', 'image');
const OUT = join(PROTOTYPE, 'assets');

/** [source relative to public/assets/image, destination relative to godot/prototype/assets] */
const FILES = [
  // Hand cards + the sample face-up card in the play area. big-card/ is 200x281 RGBA.
  ['big-card/slash.png', 'cards/slash.png'],
  ['big-card/jink.png', 'cards/jink.png'],
  ['big-card/peach.png', 'cards/peach.png'],
  ['big-card/ex_nihilo.png', 'cards/ex_nihilo.png'],
  ['big-card/snatch.png', 'cards/snatch.png'],
  ['big-card/archery_attack.png', 'cards/archery_attack.png'],
  ['big-card/duel.png', 'cards/duel.png'],
  // Equipment faces for the equipment zones (weapon / armor / horses). 200x281 RGBA.
  ['big-card/QinggangSword.png', 'cards/QinggangSword.png'],
  ['big-card/Spear.png', 'cards/Spear.png'],
  ['big-card/EightDiagram.png', 'cards/EightDiagram.png'],
  ['big-card/ChiTu.png', 'cards/ChiTu.png'],
  ['big-card/DoubleSword.png', 'cards/DoubleSword.png'],
  ['big-card/DaYuan.png', 'cards/DaYuan.png'],
  ['big-card/KylinBow.png', 'cards/KylinBow.png'],
  ['big-card/RenwangShield.png', 'cards/RenwangShield.png'],
  ['big-card/DiLu.png', 'cards/DiLu.png'],
  ['big-card/Axe.png', 'cards/Axe.png'],
  ['big-card/JueYing.png', 'cards/JueYing.png'],
  // Delayed-trick faces for the judgment zones. 兵粮寸断 has no art in public/assets/image:
  // its face is drawn procedurally at runtime and is never copied or derived from QSanguosha art.
  ['big-card/indulgence.png', 'cards/indulgence.png'],
  ['big-card/lightning.png', 'cards/lightning.png'],
  // Card back for flipped hand cards and the draw-pile placeholder. 93x130 RGB.
  ['system/card-back.png', 'system/card-back.png'],
  // Standee portraits. full/ is 250x292 RGBA (opaque painting). 赵云 is the player's own standee.
  ['full/zhaoyun.png', 'generals/zhaoyun.png'],
  ['full/zhugeliang.png', 'generals/zhugeliang.png'],
  ['full/caocao.png', 'generals/caocao.png'],
  ['full/zhouyu.png', 'generals/zhouyu.png'],
];

const missing = FILES.filter(([from]) => !existsSync(join(SRC, from)));
if (missing.length > 0) {
  console.error('Missing source assets under public/assets/image:');
  for (const [from] of missing) console.error(`  - ${from}`);
  console.error('Run `node scripts/sync-assets.mjs` at the repository root first, then retry.');
  process.exit(1);
}

let bytes = 0;
for (const [from, to] of FILES) {
  const src = join(SRC, from);
  const dst = join(OUT, to);
  mkdirSync(dirname(dst), { recursive: true });
  copyFileSync(src, dst);
  bytes += statSync(dst).size;
}
console.log(`Copied ${FILES.length} files (${(bytes / 1024).toFixed(0)} KiB) to ${OUT}`);
