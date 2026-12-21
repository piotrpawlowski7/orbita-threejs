// node compare.mjs [runs]: is any level-4 choice or new tower a must-have or a dud? Win rate on Trudny, averaged over a few maps
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeBot, ADV_PLAN, PLAN } from './bot.mjs';
const out = join(mkdtempSync(join(tmpdir(), 'td-')), 'c.mjs');
execFileSync('node', [new URL('extract.mjs', import.meta.url).pathname, out]);
const G = await import(out), run = makeBot(G), RUNS = +(process.argv[2] || 10), maps = [1, 3, 5, 6, 8], diff = process.env.DIFF || 'hard';
function score(o) { let w = 0, waves = 0, n = 0; for (const m of maps) for (let i = 0; i < RUNS; i++) { const S = run(m, diff, { random: 8, combo: 20, spells: true, ...o }, 900 + i * 53, { adv: true }); w += S.over === 'win'; waves += S.wave; n++; } return `${Math.round((w / n) * 100)}%`.padStart(4) + ` (fala ${(waves / n).toFixed(1)})`; }
{ // how often does a game reach level 4?
  let n = 0, g = 0; for (const m of maps) for (let i = 0; i < RUNS; i++) { const S = run(m, 'normal', { random: 8, combo: 20, spells: true }, 900 + i * 53, { adv: true }); g++; n += S.towers.filter((t) => t.level === 4).length; }
  console.log(`wież na poziomie 4 na partię (Średni): ${(n / g).toFixed(1)}`);
}
console.log('mieszane       ', score({}));
console.log('bez poziomu 4  ', score({ noSpec: true }));
console.log('bez nowych wież', score({ plan: PLAN }));
console.log('bez Alchemika  ', score({ plan: ADV_PLAN.filter((k) => k !== 'alchemist') }));
console.log('bez Sztandaru  ', score({ plan: ADV_PLAN.filter((k) => k !== 'banner') }));
console.log('\nKoszmar, +500 złota, bot rozwija najpierw badaną wieżę:');
for (const k of G.ADV_KEYS) {
  const o = { focus: k, bonus: 500, diff: 'hell' }, val = (i) => {
    let w = 0, waves = 0, n = 0, l4 = 0;
    for (const m of maps) for (let r = 0; r < RUNS; r++) { const S = run(m, 'hell', { random: 8, combo: 20, spells: true, ...o, noSpec: i < 0, spec: { [k]: i } }, 900 + r * 53, { adv: true }); w += S.over === 'win'; waves += S.wave; n++; l4 += S.towers.filter((t) => t.type === k && t.level === 4).length; }
    return `${Math.round((w / n) * 100)}% (fala ${(waves / n).toFixed(1)}, ×${(l4 / n).toFixed(1)})`.padEnd(26);
  };
  console.log(k.padEnd(10), `bez poz. 4: ${val(-1)}`, ...G.SPECS[k].of.map((sp, i) => `${sp.name}: ${val(i)}`));
}
