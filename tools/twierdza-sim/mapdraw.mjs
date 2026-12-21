// ascii preview of candidate layouts: # road, o rock, P pad, C castle, numbers = portals
const MAPS = JSON.parse(process.argv[2]);
for (const m of MAPS) {
  const C = 9, R = 12, g = Array.from({ length: R }, () => Array(C).fill('.'));
  const paths = m.paths || [m.path];
  let lens = [];
  paths.forEach((wp, pi) => {
    let L = 0;
    for (let i = 0; i < wp.length - 1; i++) {
      let [c, r] = wp[i]; const [c2, r2] = wp[i + 1], sc = Math.sign(c2 - c), sr = Math.sign(r2 - r);
      L += Math.abs(c2 - c) + Math.abs(r2 - r);
      for (;;) { if (c >= 0 && c < C && r >= 0 && r < R) g[r][c] = g[r][c] === '#' || g[r][c] === '.' ? '#' : g[r][c]; if (c === c2 && r === r2) break; c += sc; r += sr; }
    }
    lens.push(L);
    const [ec, er] = wp[wp.length - 1]; g[er][ec] = 'C';
    const [sc0, sr0] = wp[0]; const cc = Math.min(C - 1, Math.max(0, sc0)), rr = Math.min(R - 1, Math.max(0, sr0)); if (g[rr][cc] === '#') g[rr][cc] = String(pi + 1);
  });
  for (const [c, r] of m.rocks || []) g[r][c] = g[r][c] === '.' ? 'o' : 'X';
  for (const [c, r] of m.pads || []) g[r][c] = g[r][c] === '.' ? 'P' : 'X';
  const free = g.flat().filter((x) => x === '.' || x === 'P').length;
  console.log(`\n${m.id}  len ${lens.join('/')}  build ${m.pads ? m.pads.length : free}`);
  console.log(g.map((row) => row.join(' ')).join('\n'));
}
