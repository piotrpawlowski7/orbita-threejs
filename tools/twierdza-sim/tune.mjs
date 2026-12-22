// node tune.mjs [maps, e.g. 1,4,7 | all] [runs]: finds each map's Advanced enemy HP so that on Średni a combo + spell player wins 90%+ and one who ignores spells 40%+
// FIX=1 only reports the current values
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeBot } from './bot.mjs';
const dir = mkdtempSync(join(tmpdir(), 'td-')), here = new URL('.', import.meta.url).pathname;
execFileSync('node', [here + 'extract.mjs', join(dir, 'c.mjs')]);
const G = await import(join(dir, 'c.mjs')), run = makeBot(G);
const maps = !process.argv[2] || process.argv[2] === 'all' ? G.MAPS.map((_, i) => i).filter((i) => !G.MAPS[i].hidden) : process.argv[2].split(',').map((x) => x - 1), RUNS = +(process.argv[3] || 20);
const rate = (m, diff, o, n = RUNS) => { let w = 0; for (let i = 0; i < n; i++) if (run(m, diff, { random: 8, combo: 20, ...o }, 5000 + i * 37, { adv: true }).over === 'win') w++; return w / n; };
const pc = (x) => `${Math.round(x * 100)}%`.padStart(4);
for (const m of maps) {
  const A = G.ADV_MAPS[G.MAPS[m].id];
  if (!process.env.FIX) {
    let lo = 0.2, hi = 2;
    for (let i = 0; i < 7; i++) { A.hp = (lo + hi) / 2; if (rate(m, 'normal', { spells: true }) >= 0.9 && rate(m, 'normal', {}) >= 0.4) lo = A.hp; else hi = A.hp; }
    A.hp = Math.floor(lo * 20) / 20;
  }
  console.log(`${String(m + 1).padStart(2)} ${G.MAPS[m].id.padEnd(11)} hp ${A.hp.toFixed(2)} | spells: easy ${pc(rate(m, 'easy', { spells: true }))} normal ${pc(rate(m, 'normal', { spells: true }))} hard ${pc(rate(m, 'hard', { spells: true }))} hell ${pc(rate(m, 'hell', { spells: true }))} | no spells: normal ${pc(rate(m, 'normal', {}))} | no combos: ${pc(rate(m, 'normal', { spells: true, combo: 0, random: 12 }))}`);
}
