// node modes.mjs [runs]: how long card mode and the boss marathon last, and what each card is worth when taken every time it comes up
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeBot } from './bot.mjs';
const out = join(mkdtempSync(join(tmpdir(), 'td-')), 'c.mjs');
execFileSync('node', [new URL('extract.mjs', import.meta.url).pathname, out]);
const G = await import(out), run = makeBot(G), RUNS = +(process.argv[2] || 6), O = { random: 8, combo: 20, spells: true };
const q = (a) => { a.sort((x, y) => x - y); return `min ${a[0]}, mediana ${a[a.length >> 1]}, max ${a[a.length - 1]}`; };
const AR = G.MAPS.findIndex((m) => m.hidden), maps = [1, 3, 6, 9, 11, 14];
if (!process.env.CARDS) for (const d of G.DIFF_KEYS) {
  const m = [], t = []; for (let i = 0; i < RUNS * 3; i++) { const S = run(AR, d, O, 11 + i * 31, { adv: true, arena: 100 + i }); m.push(S.wave - 1); t.push(Math.round(S.time / 60)); }
  const c = []; for (const mp of maps) for (let i = 0; i < Math.ceil(RUNS / 2); i++) c.push(run(mp, d, O, 11 + i * 31, { adv: true, cards: 100 + i }).wave - 1);
  console.log(d.padEnd(7), 'maraton:', q(m), `(${q(t)} min przy 1×)`, '| karty:', q(c));
}
if (process.env.CARDS) { // CARDS=all, or CARDS=2/8 for the second of eight parallel shares
  const avg = (card) => { let s = 0, n = 0; for (const mp of maps) for (let i = 0; i < RUNS; i++) { s += run(mp, 'normal', { ...O, card }, 11 + i * 31, { adv: true, cards: 100 + i }).wave - 1; n++; } return s / n; };
  const [k, of] = process.env.CARDS === 'all' ? [1, 1] : process.env.CARDS.split('/').map(Number);
  for (const id of ['(bez preferencji)', ...Object.keys(G.CARDS)].filter((_, i) => i % of === k - 1)) console.log(avg(id).toFixed(1).padStart(5), id);
}
