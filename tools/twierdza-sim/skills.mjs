// node skills.mjs: every boss skill, newcomer and spell does what the guide says (Advanced rules, no browser)
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const out = join(mkdtempSync(join(tmpdir(), 'td-')), 'c.mjs');
execFileSync('node', [new URL('extract.mjs', import.meta.url).pathname, out]);
const G = await import(out);
let fails = 0;
const ok = (name, c) => { if (!c) fails++; console.log(c ? 'ok  ' : 'FAIL', name); };
const fresh = (map = 0, wave = 4) => { const S = G.newGame('normal', map, { adv: true }); S.wave = wave; S.waveActive = true; S.lives = 1e4; S.gold = 1e5; S.queue = [{ t: 1e9, type: 'grunt', p: 0 }]; for (const k of G.ADV_KEYS) S.unlocked.add(k); return S; };
const go = (S, sec) => { for (let i = 0; i < sec * 60; i++) G.step(S, 1 / 60); };
const boss = (S, sk, d = 8) => { const e = G.spawn(S, 'boss', 0); e.d = d; e.sk = sk; e.skT = 0.01; return e; };
const names = G.MAPS.flatMap((m) => Object.entries(m.bosses).map(([w, b]) => [w, b.name]));
ok('every boss has a skill, wave 12 bosses have two', names.every(([w, n]) => G.BOSS_SKILLS[n]?.length === (w === '12' ? 2 : 1)));
ok('every map has Advanced values', G.MAPS.every((m) => G.ADV_MAPS[m.id]));
let S = fresh(), e = boss(S, ['summon']); go(S, 0.5); ok('skills are announced first', e.cast && S.enemies.length === 1); go(S, 0.8); ok('summon brings servants', S.enemies.length === 6);
S = fresh(); e = boss(S, ['shield']); go(S, 1.2); let hp = e.hp; G.hurt(S, e, 10, true, null); ok('shield absorbs', e.hp === hp && e.shield > 0); G.hurt(S, e, 1e4, true, null); ok('broken shield stuns the boss', e.stunT > 1.5 && e.hp === hp); let d = e.d; go(S, 1); ok('stunned boss stands still', e.d === d);
S = fresh(); e = boss(S, ['charge']); go(S, 1.2); ok('charge speeds up', G.vel(e) > e.speed * 2); G.chill(e, 0.35, 1); ok('frost stops a charge', G.vel(e) < e.speed);
S = fresh(); e = boss(S, ['dive']); go(S, 1.2); hp = e.hp; G.hurt(S, e, 50, true, null); ok('diving boss cannot be hit', e.hp === hp && !G.visible(e)); go(S, 2.2); ok('and comes back up', G.visible(e));
S = fresh(); e = boss(S, ['heal']); const g = G.spawn(S, 'brute', 0); g.d = 8; g.hp = 10; go(S, 1.2); ok('heal helps neighbours', g.hp > 20);
S = fresh(); e = boss(S, ['stun'], 8); const p = G.pathPos(8), near = [];
for (let r = 0; r < 12; r++) for (let c = 0; c < 9; c++) if (Math.hypot(c + 0.5 - p.x, r + 0.5 - p.y) < 2 && G.canBuild(S, c, r)) near.push(G.build(S, 'frost', c, r));
go(S, 1.3); ok('stun hits exactly three towers', S.towers.filter((t) => t.stun > 0).length === 3); const st = S.towers.find((t) => t.stun > 0); G.castSpell(S, 'rage', st.x, st.y); ok('Szał wakes towers', st.stun === 0 && st.rage > 0);
S = fresh(); e = boss(S, ['split']); G.hurt(S, e, 1e6, true, null); go(S, 0.1); ok('split leaves three pieces', S.enemies.length === 3 && S.enemies.every((x) => x.look === e.name));
S = fresh(); e = boss(S, ['fury']); e.hp = e.maxHp * 0.3; go(S, 0.1); ok('fury below 40%', e.fury && e.armor === 0);
S = fresh(); e = G.spawn(S, 'shield', 0); e.d = 5; hp = e.hp; for (let i = 0; i < 6; i++) G.hurt(S, e, 999, false, null); ok('shield bearer takes six hits', e.hp === hp); G.hurt(S, e, 5, true, null); ok('then bleeds', e.hp < hp);
S = fresh(); e = G.spawn(S, 'gargoyle', 0); e.d = 4; go(S, 0.02); const cn = { type: 'cannon', x: e.x, y: e.y }, ar = { type: 'archer', x: e.x, y: e.y }; ok('cannon ignores flyers, archer does not', !G.pickTarget(S, cn, { range: 3 }) && G.pickTarget(S, ar, { range: 3 }) === e); hp = e.hp; G.explode(S, e.x, e.y, 50, 1, cn, 1); ok('shells do not hurt flyers', e.hp === hp);
S = fresh(); e = G.spawn(S, 'slime', 0); e.d = 6; G.hurt(S, e, 1e5, true, null); go(S, 0.1); ok('slime splits in three', S.enemies.filter((x) => x.type === 'blob').length === 3);
S = fresh(); e = G.spawn(S, 'shaman', 0); e.d = 6; const w = G.spawn(S, 'brute', 0); w.d = 6.3; w.hp = 5; go(S, 2); ok('shaman heals', w.hp > 15);
S = fresh(); e = G.spawn(S, 'grunt', 0); e.d = 6; go(S, 0.1); ok('blizzard freezes', G.castSpell(S, 'frost') === true && G.vel(e) === 0); ok('cooldown blocks a second cast', G.castSpell(S, 'frost') === 'cooldown'); go(S, 2.7); ok('ice melts', G.vel(e) > 0);
S = fresh(); e = G.spawn(S, 'grunt', 0); e.d = 6; go(S, 0.1); G.castSpell(S, 'meteor', e.x, e.y); go(S, 0.7); ok('meteor kills a grunt', !S.enemies.includes(e));
S = fresh(); S.waveActive = false; ok('no spells between waves', G.castSpell(S, 'frost') === 'idle');
S = G.newGame('normal', 0); S.waveActive = true; ok('no spells in Basic', G.castSpell(S, 'frost') === 'idle' && !G.WAVES_1.flat().some((q) => G.ENEMIES[q[0]].air));
S = fresh(); S.queue = []; e = G.spawn(S, 'slime', 0); e.d = 6; G.hurt(S, e, 1e5, true, null); go(S, 0.02); ok('wave is not over while slime halves live', S.waveActive);
// ---- level 4, new towers, targeting
const spot = (S, type, d = 8) => { const p = G.pathPos(d); let b = null, bd = 9; for (let r = 0; r < 12; r++) for (let c = 0; c < 9; c++) { const q = Math.hypot(c + 0.5 - p.x, r + 0.5 - p.y); if (G.canBuild(S, c, r) && q < bd) { bd = q; b = [c, r]; } } return G.build(S, type, ...b); };
const elite = (S, type, i, d) => { const t = spot(S, type, d); G.upgrade(S, t); G.upgrade(S, t); G.upgrade(S, t, i); return t; };
const foe = (S, type, d, hp = 1e6) => { const e = G.spawn(S, type, 0); e.d = d; e.hp = e.maxHp = hp; e.speed = 0.001; return e; };
S = fresh(); let t = spot(S, 'archer'); G.upgrade(S, t); G.upgrade(S, t); let gold = S.gold; ok('level 4 needs a choice', G.upgrade(S, t) === 'spec' && S.gold === gold); G.upgrade(S, t, 1); ok('choice is stored and paid for', t.level === 4 && t.spec === 1 && S.gold === gold - G.SPECS.archer.up && G.upgrade(S, t, 0) === 'max');
for (const k of G.ADV_KEYS) for (const i of [0, 1]) { S = fresh(); t = elite(S, k, i); for (let n = 0; n < 5; n++) foe(S, 'brute', 7.6 + n * 0.25); go(S, 6); const dealt = S.towers.reduce((a, x) => a + x.dmg, 0); ok(`${k}: ${G.SPECS[k].of[i].name}`, k === 'banner' ? dealt === 0 : dealt > 100); }
S = fresh(); t = elite(S, 'cannon', 1); e = foe(S, 'brute', 8); const a0 = e.armor; go(S, 8); ok('Burząca strips armour', a0 > 0 && e.armor === 0);
S = fresh(); t = elite(S, 'archer', 1); const three = [7.6, 8, 8.4].map((d) => foe(S, 'grunt', d)); go(S, 2); ok('Trójstrzał hits three', three.every((x) => x.hp < x.maxHp));
S = fresh(); t = elite(S, 'frost', 1); e = foe(S, 'grunt', 8); go(S, 1); hp = e.hp; G.hurt(S, e, 100, true, null); ok('Kruchy lód +25%', Math.abs(hp - e.hp - 125) < 0.01);
S = fresh(); t = elite(S, 'laser', 0); const two = [7.8, 8.2].map((d) => foe(S, 'grunt', d)); go(S, 2); ok('Pryzmat burns two', two.every((x) => x.hp < x.maxHp));
S = fresh(); t = spot(S, 'alchemist'); e = foe(S, 'brute', 8); go(S, 2.5); ok('poison ticks through armour', e.psnT > 0 && t.dmg > 10); const sh = foe(S, 'shaman', 8.3); e.hp = 1000; G.poison(e, 1, 9, t); go(S, 2.6); ok('poison stops healing', e.hp < 1000);
S = fresh(6); e = foe(S, 'brute', 8, 1000); e.hp = 500; G.poison(e, 0.001, 9, null); go(S, 2); ok('poison stops the undead rule', e.hp <= 500);
S = fresh(); t = elite(S, 'alchemist', 1); e = foe(S, 'brute', 8); go(S, 2.5); ok('Kwas eats armour', G.armorOf(e) === 0);
S = fresh(); t = spot(S, 'archer'); const bn = [[t.c + 1, t.r], [t.c - 1, t.r], [t.c, t.r + 1], [t.c, t.r - 1]].map(([c, r]) => G.build(S, 'banner', c, r)).find((x) => x.id); ok('banner speeds up its neighbour', t.aura === 0.3 && G.haste(t) === 1.3); G.sell(S, bn); const others = S.towers.filter((x) => x.type === 'banner').length; ok('and stops when sold', others > 0 || t.aura === 0);
S = fresh(); t = spot(S, 'archer'); const far = foe(S, 'grunt', 7.5, 50), big = foe(S, 'grunt', 8, 500), lead = foe(S, 'grunt', 8.5, 50); go(S, 0.02); const stt = G.stats(t);
ok('targeting: first / strong / last', [['first', lead], ['strong', big], ['last', far]].every(([m, x]) => { t.mode = m; return G.pickTarget(S, t, stt) === x; }));
S = G.newGame('normal', 0); S.gold = 1e5; ok('Basic: no new towers, no level 4', G.build(S, 'alchemist', 0, 0) === 'locked' && (t = G.build(S, 'archer', 0, 0)) && G.upgrade(S, t) === t && G.upgrade(S, t) === t && G.upgrade(S, t, 0) === 'max' && G.comboList().length === 7);
// ---- maps 11-13
S = fresh(10, 2); const wet = G.build(S, 'archer', 4, 4), dry = G.build(S, 'archer', 7, 4); e = foe(S, 'grunt', 14); go(S, 0.1); ok('tide is out on wave 2', !G.isFlooded(S, wet)); S.wave = 3; const d0 = wet.dmg; go(S, 3); ok('tide shuts blue tiles on wave 3', G.isFlooded(S, wet) && !G.isFlooded(S, dry) && wet.dmg === d0);
const gates = (w) => { const S = G.newGame('normal', 12, { adv: true }); S.wave = w - 1; G.startWave(S); return new Set(S.queue.map((q) => q.p)).size; };
ok('portals open on waves 5 and 9', [1, 4, 5, 8, 9, 12].map(gates).join() === '1,1,2,2,3,3');
G.setMap(11, true); ok('islands: 22 places to build, none on the road', G.MAPS[11].pads.length === 22 && G.MAPS[11].pads.every(([c, r]) => !G.isPath(c, r) && !G.isRock(c, r)));
for (const i of [10, 11, 12]) { G.setMap(i, true); ok(`map ${i + 1}: obstacles and tide tiles are off the road`, [...(G.MAPS[i].rocks || []), ...(G.MAPS[i].flood || [])].every(([c, r]) => !G.isPath(c, r))); }
ok('Basic has ten maps', G.BASIC_MAPS === 10);
// ---- expeditions: switch, caramel, teleport
S = fresh(13, 2); { const f = G.forkAt(), before = foe(S, 'grunt', f - 0.5), past = foe(S, 'grunt', f + 1); before.speed = past.speed = 1; past.pi = 0;
  ok('switch only works during a wave', (S.waveActive = false, G.flipSwitch(S) === 'idle')); S.waveActive = true;
  ok('switch flips once, then recharges', G.flipSwitch(S) === true && G.flipSwitch(S) === 'cooldown'); go(S, 1.5);
  ok('it reroutes those before the fork, not those past it', before.pi === 1 && past.pi === 0 && before.left > past.left + 5); go(S, 7); ok('and swings back by itself', S.route === 0); const late = foe(S, 'grunt', f - 0.3); late.speed = 1; go(S, 1); ok('later enemies take the short road', late.pi === 0); go(S, 11); ok('ready again after 20 s', G.flipSwitch(S) === true);
  ok('the long road is longer', G.G_().PATHS[1].len - G.G_().PATHS[0].len === 8); }
S = fresh(14, 2); { const at = (d, t = 'grunt') => { const e = foe(S, t, d); e.speed = 1; return G.vel(e); }; ok('caramel slows, sugar speeds up, the rest is normal', [at(3), at(8), at(12), at(20), at(25), at(28)].join() === '1,0.55,1.5,1,0.55,1.5'); ok('flyers do not care about sweets', at(6.5, 'gargoyle') === 1); }
S = fresh(15, 2); { const P = G.G_().PATHS[0], j = P.jumps[0], e = foe(S, 'grunt', j - 0.2); e.speed = 1; let far = 0, px = null, warps = 0; for (let i = 0; i < 40; i++) { G.step(S, 1 / 60); for (const ev of S.ev) if (ev.type === 'warp') warps++; S.ev.length = 0; if (px && Math.hypot(e.x - px[0], e.y - px[1]) > 0.1) far++; px = [e.x, e.y]; }
  ok('teleport is one jump, not a walk', far === 1 && warps === 1 && e.d > j); ok('road length counts both pieces', P.len === 29 && G.pathPos(j + 0.01, P).y > 10); ok('low gravity: cannons and rockets reach further', Math.abs(G.stats({ type: 'cannon', level: 1 }).range - 2.4 * 1.3) < 1e-9 && G.stats({ type: 'archer', level: 1 }).range === 2.5); }
for (const i of [13, 14, 15]) { G.setMap(i, true); ok(`map ${i + 1}: obstacles are off the road`, G.MAPS[i].rocks.every(([c, r]) => !G.isPath(c, r))); }
{ const was = { '2026-12-15': 'jaskinie poor+plated archer+cannon+frost+rocket+banner', '2026-12-18': 'bagna poor+drained archer+cannon+tesla+laser+banner', '2026-12-21': 'ruiny plated+fast archer+tesla+laser+rocket+alchemist', '2026-12-22': 'szczyty drained+fast archer+frost+laser+rocket+alchemist' };
  ok('earlier daily challenges did not change', Object.entries(was).every(([d, w]) => { const x = G.dailyFor(d); return [G.MAPS[x.map].id, x.muts.join('+'), x.towers.join('+')].join(' ') === w; })); }
// ---- stars, endless, daily, saving
const { makeBot, ADV_PLAN } = await import('./bot.mjs'), run = makeBot(G), O = { random: 8, combo: 20, spells: true };
ok('every map has a task for the third star', G.MAPS.every((m) => G.GOALS[m.id]));
{ // each task can be done on Średni by a bot that goes for it
  const need = { dolina: { cap: 9 }, wulkan: { cap: 10 }, szczyty: { cap: 11 }, nekropolia: { spells: false } }, bad = [];
  for (const [i, m] of G.MAPS.entries()) {
    const no = (G.GOALS[m.id].text.match(/bez wieży (.+)/) || [])[1], plan = ADV_PLAN.filter((k) => G.TOWERS[k].name !== no);
    let done = 0; for (let r = 0; r < 12; r++) { const S = run(i, 'normal', { ...O, plan, avoid: no, ...(need[m.id] || {}) }, 40 + r * 71, { adv: true }); if (S.over === 'win' && G.starsOf(S)[2]) done++; }
    if (!done) bad.push(m.id); else console.log(`     ${m.id}: ${G.GOALS[m.id].text} (${done}/12)`);
  }
  ok(`all tasks are doable${bad.length ? ': not ' + bad : ''}`, !bad.length);
}
{ const S = run(3, 'normal', O, 7, { adv: true, endless: true }); ok(`endless ends sooner or later (wave ${S.wave})`, S.over === 'lose' && S.wave > 8 && S.wave < 50); }
{ G.newGame('normal', 0, { adv: true }); ok('endless: a boss every fourth wave, growing', [13, 14, 15].every((w) => !G.bossOf(w)) && G.bossOf(16).hp < G.bossOf(20).hp && G.bossOf(12).hp < G.bossOf(16).hp && G.waveDef(16).some((q) => q[0] === 'boss')); }
{ let S; for (let i = 0; i < 30 && !(S && S.over === 'win'); i++) S = run(0, 'easy', O, 3 + i, { adv: true }); ok('a won game can go on', G.playOn(S) && G.startWave(S) && S.wave === 13); }
{ const a = JSON.stringify(G.dailyFor('2026-12-21')), days = Array.from({ length: 60 }, (_, i) => G.dailyFor(new Date(Date.UTC(2026, 11, 21 + i)).toISOString().slice(0, 10)));
  ok('daily: same date, same challenge', a === JSON.stringify(G.dailyFor('2026-12-21')) && new Set(days.map((d) => JSON.stringify([d.map, d.muts, d.towers]))).size > 55);
  ok('daily: five towers, two twists, every map comes up', days.every((d) => d.towers.length === 5 && d.towers.includes('archer') && new Set(d.muts).size === 2) && new Set(days.map((d) => d.map)).size >= 12);
  const w = days.map((d) => { const S = [1, 2].map((s) => run(d.map, 'normal', O, s * 91, { adv: true, endless: true, daily: d })).sort((x, y) => y.wave - x.wave)[0]; return S.wave - 1; }).sort((x, y) => x - y);
  ok(`daily: 60 days in a row are playable (waves held: worst ${w[0]}, median ${w[30]}, best ${w[59]})`, w[0] >= 4); }
{ // stop after wave 6, save, load, and compare with the game that never stopped
  let same = 0; for (const [m, dly] of [[1], [6], [12], [4, '2026-12-25']]) {
    const day = dly ? G.dailyFor(dly) : null, o = { adv: true, endless: !!day, daily: day }, mp = day ? day.map : m;
    const base = run(mp, 'normal', { ...O, waves: 6 }, 77, o); if (base.over) { same++; continue; }
    const finish = (S) => { G.setMap(S.map, true, S.mut.range); const out = []; for (let i = 0; i < 3 && !S.over; i++) { G.startWave(S); while (S.waveActive && !S.over) { G.step(S, 1 / 60); S.ev.length = 0; } out.push(S.gold, S.lives, S.kills, S.towers.map((t) => t.kills).join()); } return out.join('|'); };
    base.shots.length = 0; base.falls.length = 0; for (const t of base.towers) { t.tgt = t.tgt2 = null; t.stun = 0; }
    const copy = G.thaw(JSON.parse(JSON.stringify(G.freeze(base)))), a = finish(base), b = finish(copy); if (a === b) same++; else console.log(a, '\n', b);
  } ok('a saved game plays out exactly like the original', same === 4); }
ok('a damaged save is refused', G.thaw({ v: 1, map: 'nope' }) === null && G.thaw({ v: 2 }) === null);
console.log(fails ? `${fails} FAILED` : 'all good'); process.exit(fails ? 1 : 0);
