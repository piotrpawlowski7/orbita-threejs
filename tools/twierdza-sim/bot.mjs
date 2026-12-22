// A bot that plays like a decent human: random-ish good spots, combos, upgrades, and (in Advanced) spells.
export const PLAN = ['archer', 'archer', 'cannon', 'frost', 'tesla', 'archer', 'laser', 'cannon', 'rocket', 'laser', 'frost', 'rocket', 'tesla', 'laser', 'archer', 'rocket'];
export const ADV_PLAN = ['archer', 'archer', 'cannon', 'frost', 'alchemist', 'tesla', 'archer', 'banner', 'laser', 'cannon', 'rocket', 'laser', 'alchemist', 'rocket', 'tesla', 'laser', 'archer', 'rocket'];
export function makeBot(G) {
  let seed = 1;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647), cache = {};
  function spotsFor(map, adv, wave = 1, only = null) {
    const open = G.openGates ? G.openGates(wave) : 99, id = map + (adv ? 'a' : 'b') + open + '/' + only; // only roads that are in use
    if (cache[id]) return cache[id];
    const { COLS, ROWS, PATHS } = G.G_(), samples = [], spots = {}, wet = (c, r) => (G.G_().MAP.flood || []).some(([a, b]) => a === c && b === r); // a flooded tile sits out every third wave
    for (const P of only == null ? PATHS.slice(0, open) : [PATHS[only]]) for (let d = 0.6; d < P.len; d += 0.1) samples.push(G.pathPos(d, P));
    for (const type of Object.keys(G.TOWERS)) {
      const R = Math.max(1.5, G.stats({ type, level: 1 }).range), list = [];
      for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (!G.isPath(c, r) && !G.isRock(c, r) && G.isPad(c, r))
        list.push({ c, r, cov: samples.filter((p) => (p.x - c - 0.5) ** 2 + (p.y - r - 0.5) ** 2 <= R * R).length * (wet(c, r) ? 0.6 : 1) });
      spots[type] = list.sort((a, b) => b.cov - a.cov);
    }
    return (cache[id] = spots);
  }
  function pickSpot(S, type, o, spots) {
    let free = spots[type].filter((s) => G.canBuild(S, s.c, s.r));
    if (type === 'banner') return free.map((s) => ({ ...s, sc: S.towers.filter((t) => t.type !== 'banner' && !t.aura && Math.abs(t.c - s.c) < 2 && Math.abs(t.r - s.r) < 2).length })).sort((a, b) => b.sc - a.sc)[0];
    if (o.combo) free = free.map((s) => ({ ...s, sc: s.cov + o.combo * G.combosAt(S, type, s.c, s.r).length })).sort((a, b) => b.sc - a.sc);
    if (o.random) free = free.slice(0, o.random);
    return o.random ? free[Math.floor(rnd() * free.length)] : free[0];
  }
  function spend(S, o) {
    const w = S.waveActive ? S.wave : S.wave + 1;
    let weak = null;
    if (G.G_().MAP.gates && G.openGates(w) > 1) { // shore up the road with the least cover
      const roads = G.G_().PATHS.slice(0, G.openGates(w)), cover = roads.map((P) => { let n = 0; for (let d = 1; d < P.len; d += 0.5) { const p = G.pathPos(d, P); n += S.towers.filter((t) => Math.hypot(t.x - p.x, t.y - p.y) < 2.4).length; } return n; });
      weak = cover.indexOf(Math.min(...cover));
    }
    const spots = spotsFor(S.map, S.adv, w, weak);
    const plan = o.plan || (S.adv ? ADV_PLAN : PLAN), maxL = G.maxLevel ? G.maxLevel() : 3;
    for (let guard = 0; guard < 60; guard++) {
      const n = S.towers.length, want = n < Math.min(o.cap || 99, 2 + Math.ceil(S.wave * (o.density || (S.adv ? 0.75 : 1))));
      const cand = S.towers.filter((t) => t.level < Math.min(3, maxL) && (t.type !== 'frost' || t.level < 2)).sort((a, b) => a.level - b.level)[0];
      const room = pickSpot(S, 'archer', {}, spots);
      if (maxL > 3) { // Advanced: half the time feed the best tower (this is how level 4 happens), otherwise even things out
        const ups = S.towers.filter((t) => G.upCost(t) != null && (t.level < 3 || !o.noSpec) && (n >= 6 || t.level < 3));
        if ((!want || !room) && ups.length) {
          const fav = o.focus && ups.filter((t) => t.type === o.focus).sort((a, b) => b.level - a.level)[0];
          const t = fav ? fav : rnd() < 0.5 ? ups.sort((a, b) => b.dmg - a.dmg)[0] : ups.sort((a, b) => a.level - b.level)[0];
          const pick = o.spec && o.spec[t.type] != null ? o.spec[t.type] : rnd() < 0.5 ? 0 : 1;
          if (G.upgrade(S, t, t.level === 3 ? pick : undefined) !== t) break;
          continue;
        }
      } else if ((!want || !room) && cand) { if (G.upgrade(S, cand) !== cand) break; continue; }
      let type;
      for (let i = 0; i < plan.length && !type; i++) { const t = plan[(n + i) % plan.length]; if (S.unlocked.has(t)) type = t; }
      const s = type && pickSpot(S, type, o, spots);
      if (!s || typeof G.build(S, type, s.c, s.r) === 'string') break;
    }
  }
  function lever(S) { // Zegarowe Miasto: throw the switch when a boss or a thick crowd is about to reach the fork
    if (!G.G_().MAP.swi || S.swCd > 0) return;
    const f = G.forkAt(), soon = S.enemies.filter((e) => !e.dead && !e.air && e.d < f && e.d > f - 5);
    if (soon.some((e) => e.boss && e.d > f - 2.5) || soon.length >= 5) G.flipSwitch(S);
  }
  function magic(S) {
    const seen = S.enemies.filter((e) => !e.dead && e.d > 0.8 && !(e.diveT > 0));
    if (!seen.length) return;
    if (!(S.spell.meteor > 0)) {
      let best = null, bs = 0;
      for (const e of seen) { let sc = 0; for (const x of seen) if (Math.hypot(x.x - e.x, x.y - e.y) < 1.3) sc += Math.min(x.hp, G.meteorDmg(S)); if (sc > bs) { bs = sc; best = e; } }
      if (bs > G.meteorDmg(S) * 1.8) G.castSpell(S, 'meteor', best.x + (rnd() - 0.5) * 0.5, best.y + (rnd() - 0.5) * 0.5);
    }
    const near = seen.filter((e) => e.left < 5).length, boss = seen.find((e) => e.boss);
    if (!(S.spell.frost > 0) && (near >= 4 || (boss && boss.left < 7))) G.castSpell(S, 'frost');
    if (!(S.spell.rage > 0) && (boss || seen.length > 12)) {
      let best = null, bs = 0;
      for (const t of S.towers) { const near2 = S.towers.filter((u) => Math.hypot(u.x - t.x, u.y - t.y) <= 1.7 && seen.some((e) => Math.hypot(e.x - u.x, e.y - u.y) < 2.8)).length; if (near2 > bs) { bs = near2; best = t; } }
      if (bs >= 2) G.castSpell(S, 'rage', best.x, best.y);
    }
  }
  // o: { combo, random, density, spells, plan, spec, noSpec, cap }
  return function run(map, diff, o = {}, sd = 1, opts = {}) {
    seed = sd;
    const S = G.newGame(diff, map, opts); S.gold += o.bonus || 0;
    const spots = spotsFor(map, S.adv), last = o.waves || (S.endless ? 60 : G.G_().WAVES.length);
    let acc = 0;
    while (S.wave < last && !S.over) {
      if (S.cards && S.cards.offer) { // a fair player likes rare cards, and the card under test if there is one
        const f = S.cards.offer, rank = (id) => (id === o.card ? 99 : id === o.never ? -9 : { common: 1, rare: 2, epic: 3 }[G.CARDS[id].r]) + rnd();
        G.takeCard(S, f.indexOf([...f].sort((a, b) => rank(b) - rank(a))[0]));
      }
      spend(S, o);
      if (!G.startWave(S)) break;
      let guard = 0;
      while (S.waveActive && !S.over && guard++ < 60 * 400) {
        G.step(S, 1 / 60); S.ev.length = 0;
        if ((acc += 1 / 60) > 1) { acc = 0; spend(S, o); if (S.adv && !o.noLever) lever(S); if (S.adv && o.spells) magic(S); }
      }
      if (guard >= 60 * 400) throw new Error(`wave never ended: map ${map + 1} wave ${S.wave}`);
    }
    return S;
  };
}
