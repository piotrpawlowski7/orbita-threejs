// node golden.mjs [rev]: plays the same bot games on the reference rules (default 6a7099e, the last Basic-only release) and on the
// working copy, and compares the state after every wave. Basic mode must stay identical.
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const rev = process.argv[2] || '6a7099e', dir = mkdtempSync(join(tmpdir(), 'td-')), here = new URL('.', import.meta.url).pathname;
for (const [f, ...a] of [['ref.mjs', rev], ['new.mjs', process.env.NEW].filter(Boolean)]) execFileSync('node', [here + 'extract.mjs', join(dir, f), ...a]);
const A = await import(join(dir, 'ref.mjs')), B = await import(join(dir, 'new.mjs'));
function play(G, map, diff, seed0) {
  let seed = seed0;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const S = G.newGame(diff, map), log = []; S.lives = 1e6; S.gold += 150; // never loses, so every wave and boss gets compared
  const { COLS, ROWS, WAVES } = G.G_();
  const act = () => {
    for (let i = 0; i < 40; i++) {
      const t = S.towers[Math.floor(rnd() * S.towers.length)], x = rnd();
      if (t && x < 0.3) G.upgrade(S, t);
      else if (t && x < 0.32) G.sell(S, t);
      else { const keys = [...S.unlocked]; G.build(S, keys[Math.floor(rnd() * keys.length)], Math.floor(rnd() * COLS), Math.floor(rnd() * ROWS)); }
    }
  };
  let n = 0;
  while (!S.over && S.wave < WAVES.length) {
    act(); G.startWave(S);
    while (S.waveActive && !S.over) { G.step(S, 1 / 60); S.ev.length = 0; if (++n % 90 === 0) act(); }
    log.push([S.wave, S.gold, S.lives, S.kills, S.leaks, S.earned, S.time, S.towers.length, S.links.length, S.towers.reduce((a, t) => a + t.dmg, 0)].join(','));
  }
  return log.join('|') + S.over;
}
let bad = 0, games = 0, waves = 0;
for (let m = 0; m < 10; m++) for (const d of A.DIFF_KEYS) for (const s of [11, 222, 3333]) {
  const a = play(A, m, d, s), b = play(B, m, d, s);
  games++; waves += a.split('|').length;
  if (a !== b) { bad++; console.log('DIFF', m + 1, d, s); }
}
console.log(bad ? `BASIC CHANGED: ${bad}/${games} games differ` : `basic identical: ${games} games, ${waves} waves`);
process.exit(bad ? 1 : 0);
