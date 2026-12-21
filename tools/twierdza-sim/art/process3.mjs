import { createRequire } from 'node:module';
import { statSync } from 'node:fs';
const require = createRequire('/Users/macdev1/Code/awwards-level-website/package.json');
const sharp = require('sharp');
const SRC = 'assets-src/twierdza-hd/', OUT = '/Users/macdev1/Code/codetestremote/twierdza-hd/assets/';
const T = { r: 0, g: 0, b: 0, alpha: 0 }, q = { quality: 82, alphaQuality: 90, effort: 6 };
const report = [];
const done = async (n) => { const m = await sharp(OUT + n).metadata(); report.push(`${n} ${m.width}x${m.height} ${(statSync(OUT + n).size / 1024).toFixed(0)}KB`); };
async function bbox(buf) {
  const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let x0 = info.width, y0 = info.height, x1 = 0, y1 = 0;
  for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) if (data[(y * info.width + x) * 4 + 3] > 24) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return { x0, y0, x1, y1 };
}
async function square(f, size, rot) {
  const src = await sharp(SRC + f + '.png').png().toBuffer(), b = await bbox(src), hs = Math.max(b.x1 - b.x0, b.y1 - b.y0) / 2 + 6, pad = 600;
  const big = await sharp(src).ensureAlpha().extend({ top: pad, bottom: pad, left: pad, right: pad, background: T }).png().toBuffer();
  const sq = await sharp(big).extract({ left: Math.round((b.x0 + b.x1) / 2 - hs + pad), top: Math.round((b.y0 + b.y1) / 2 - hs + pad), width: Math.round(hs * 2), height: Math.round(hs * 2) }).png().toBuffer();
  await sharp(sq).rotate(rot).resize(size, size).webp(q).toFile(OUT + f + '.webp'); await done(f + '.webp');
}
const BOSS = ['yeti','golem-lod','smok-lod','troll','hydra','wiedzma','salamandra','golem-magma','wladca-ognia','krab','kapitan','kraken','upior','nekromanta','smok-kosci','pajak','bazyliszek','tytan','harpia','gryf','olbrzym','rycerz-mroku','demon','cesarz'];
for (const f of BOSS) await square('boss-' + f, 320, 90);
const N = [3,4,5,6,7,8,9,10];
for (const n of N) for (const f of [n === 5 ? 'pad-5' : `rock-${n}a`, `rock-${n}b`]) await square(f, 224, 0);
for (const n of N) { await sharp(SRC + `ground-${n}.jpg`).resize({ width: 1200 }).webp({ quality: 76, effort: 6 }).toFile(OUT + `ground-${n}.webp`); await done(`ground-${n}.webp`); }
for (const n of N) { await sharp(SRC + `road-${n}.jpg`).resize(512, 512).webp({ quality: 80, effort: 6 }).toFile(OUT + `road-${n}.webp`); await done(`road-${n}.webp`); }
for (const n of N) { await sharp(SRC + `key${n}-tall.jpg`).resize(900, 1600).webp({ quality: 72, effort: 6 }).toFile(OUT + `key${n}-tall.webp`); await done(`key${n}-tall.webp`); }
for (const n of N) { await sharp(SRC + `key${n}-wide.jpg`).resize(1600, 900).webp({ quality: 72, effort: 6 }).toFile(OUT + `key${n}-wide.webp`); await done(`key${n}-wide.webp`); }
console.log(report.join('\n'));
