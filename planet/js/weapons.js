import * as THREE from 'three';
import { R, arcDist } from './world.js';
import { PT, basis } from './fx.js';
import { NOISE } from '../../src/glsl.js';

const SIZES = ['50 m', '100 m', '300 m', '600 m', '1 km', '2 km', '5 km', '10 km', '25 km', '60 km'];
const YIELD = ['10 kt', '50 kt', '150 kt', '500 kt', '1 Mt', '5 Mt', '20 Mt', '50 Mt', '100 Mt', '500 Mt'];
const YIELD_MT = [0.01, 0.05, 0.15, 0.5, 1, 5, 20, 50, 100, 500];
const plural = (n, one, few, many) => (n === 1 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? few : many);
const KM = 6371 / R; // km per world unit (Earth-sized planet)
const blastRad = (mt) => 0.0085 * Math.cbrt(mt); // radians, game-scaled so it reads on a planet
const falloutLen = (mt) => Math.min(1.2, 0.045 * Math.pow(mt, 0.45));
const km = (rad) => { const v = rad * 6371; return v < 10 ? `${v.toFixed(1)} km` : `${Math.round(v).toLocaleString('pl-PL')} km`; };

// ---- black hole physics (SI)
const Gc = 6.674e-11, Cl = 2.998e8, G0 = 9.81;
const SUP = { '-': '⁻', 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };
export function sci(x, d = 1) {
  if (x === 0) return '0';
  const e = Math.floor(Math.log10(Math.abs(x))), m = x / 10 ** e;
  if (e >= -2 && e <= 3) return (+x.toPrecision(2)).toLocaleString('pl-PL');
  const mm = m.toFixed(d).replace('.', ',').replace(/,0$/, '');
  return `${mm === '1' ? '' : mm + '·'}10${String(e).split('').map((c) => SUP[c]).join('')}`;
}
const pl = (x) => (+x.toPrecision(2)).toLocaleString('pl-PL');
const fmtLen = (m) => (m < 1e-3 ? `${sci(m)} m` : m < 1 ? `${pl(m * 1000)} mm` : m < 1000 ? `${pl(m)} m` : `${sci(m / 1000)} km`);
const fmtLife = (s) => (s < 60 ? `${sci(s)} s` : `${sci(s / 3.156e7)} lat`);
export const BH_TIERS = [
  { M: 1e5, name: '100 ton', kind: 'evap' },
  { M: 1e12, name: 'masa góry', kind: 'ghost' },
  { M: 1e20, name: 'masa planetoidy', kind: 'core' },
  { M: 7.35e22, name: 'masa Księżyca', kind: 'moon' },
  { M: 5.97e24, name: 'masa Ziemi', kind: 'tidal' },
  { M: 1.99e31, name: '10 mas Słońca', kind: 'stellar' },
];
export function bhPhysics(M) {
  return {
    rs: (2 * Gc * M) / (Cl * Cl), // Schwarzschild radius
    rinf: Math.sqrt((Gc * M) / G0), // distance where its pull beats Earth's surface gravity
    life: 8.4e-17 * M ** 3, // Hawking evaporation time
    ledd: 1.26e31 * (M / 1.989e30), // Eddington luminosity, W
    mt: (M * Cl * Cl) / 4.184e15, // rest-mass energy in megatons
  };
}
function bhInfo(p) {
  const T = BH_TIERS[p.mass - 1], ph = bhPhysics(T.M);
  const head = `rₛ ${fmtLen(ph.rs)} · silniejsza od Ziemi do ${fmtLen(ph.rinf)}`;
  const tail = {
    evap: `wyparowuje w ${fmtLife(ph.life)} · E=mc² ≈ ${sci(ph.mt)} Mt`,
    ghost: `za mała, by coś połknąć · żyje ${fmtLife(ph.life)}`,
    core: `opada do jądra · akrecja ~${sci(ph.ledd)} W`,
    moon: 'wyrywa skorupę i zjada planetę od środka',
    tidal: 'rozrywa planetę siłami pływowymi',
    stellar: 'rozrywa planetę z odległości tysięcy km',
  }[T.kind];
  return `${head} · ${tail}`;
}

export const WEAPONS = [
  { id: 'asteroid', name: 'Asteroida', icon: '☄️', hint: 'Stuknij w planetę. Rozmiar i prędkość decydują o kraterze, fali i pyle.',
    params: [{ k: 'size', label: 'Rozmiar', min: 1, max: 10, v: 5, fmt: (v) => SIZES[v - 1] }, { k: 'speed', label: 'Prędkość', min: 1, max: 10, v: 5, fmt: (v) => `${12 + v * 6} km/s` }, { k: 'angle', label: 'Kąt', min: 15, max: 90, step: 5, v: 55, fmt: (v) => `${v}°` }] },
  { id: 'meteors', name: 'Meteory', icon: '🌠', hint: 'Deszcz skał nad wybranym miejscem.',
    params: [{ k: 'count', label: 'Ilość', min: 5, max: 80, step: 5, v: 25, fmt: (v) => `${v}` }, { k: 'spread', label: 'Rozrzut', min: 1, max: 10, v: 4, fmt: (v) => `${v * 150} km` }, { k: 'size', label: 'Rozmiar', min: 1, max: 6, v: 2, fmt: (v) => SIZES[v - 1] }] },
  { id: 'nuke', name: 'Atom', icon: '☢️', hint: 'Podmuch i ogień, potem opad z wiatrem, sadza i głód. Odwet = wojna.',
    params: [{ k: 'yield', label: 'Moc', min: 1, max: 10, v: 5, fmt: (v) => YIELD[v - 1] }, { k: 'heads', label: 'Głowice', min: 1, max: 16, v: 1, fmt: (v) => `×${v}` }, { k: 'spread', label: 'Rozrzut', min: 1, max: 10, v: 3, fmt: (v) => `${v * 60} km` }, { k: 'retal', label: 'Odwet', min: 0, max: 1, v: 0, fmt: (v) => (v ? 'tak ☠️' : 'nie') }],
    info: (p) => { const mt = YIELD_MT[p.yield - 1]; return `ogień ~${km(blastRad(mt) * 2.2)} · opad ~${km(falloutLen(mt))} z wiatrem · sadza → zima nuklearna`; } },
  { id: 'laser', name: 'Laser', icon: '🔴', hint: 'Trzymaj palec i tnij. Kanał przez ląd zaleje ocean.',
    params: [{ k: 'power', label: 'Szerokość', min: 1, max: 10, v: 5, fmt: (v) => `${30 + v * 13} km` }, { k: 'depth', label: 'Głębokość', min: 1, max: 10, v: 5, fmt: (v) => `${v * 300} m/s` }] },
  { id: 'quake', name: 'Trzęsienie', icon: '〰️', hint: 'Na lądzie burzy miasta, w oceanie wywołuje tsunami.',
    params: [{ k: 'mag', label: 'Siła', min: 1, max: 10, v: 6, fmt: (v) => `M ${(5 + v * 0.45).toFixed(1)}` }, { k: 'fault', label: 'Uskok', min: 1, max: 10, v: 5, fmt: (v) => `${v * 120} km` }] },
  { id: 'volcano', name: 'Wulkan', icon: '🌋', hint: 'Wypiętrza górę i wybucha. W oceanie tworzy nową wyspę.',
    params: [{ k: 'size', label: 'Wielkość', min: 1, max: 10, v: 5, fmt: (v) => `${(1.5 + v * 0.9).toFixed(1)} km` }, { k: 'dur', label: 'Erupcja', min: 5, max: 40, step: 5, v: 15, fmt: (v) => `${v} s` }] },
  { id: 'tsunami', name: 'Megafala', icon: '🌊', hint: 'Stuknij w ocean. Podnieś poziom morza, a fala sięgnie dalej.',
    params: [{ k: 'height', label: 'Wysokość', min: 1, max: 10, v: 6, fmt: (v) => `${v * 25} m` }] },
  { id: 'blackhole', name: 'Dziura', icon: '⚫', hint: 'Skutki zależą od masy — od wyparowania po rozerwanie planety.',
    params: [{ k: 'mass', label: 'Masa', min: 1, max: 6, v: 3, fmt: (v) => BH_TIERS[v - 1].name }],
    info: bhInfo },
  { id: 'moon', name: 'Księżyc', icon: '🌑', hint: 'Ściąga Księżyc w wybrany punkt. Planeta zamieni się w magmę.',
    params: [{ k: 'speed', label: 'Prędkość', min: 1, max: 10, v: 5, fmt: (v) => `${v}×` }] },
  { id: 'explode', name: 'Rozsadź', icon: '💥', hint: 'Stuknij gdziekolwiek. ⟲ Napraw składa planetę z powrotem.',
    params: [{ k: 'power', label: 'Moc', min: 1, max: 10, v: 6, fmt: (v) => `${v}×` }] },
];

const rand = (a, b) => a + Math.random() * (b - a);
const V = () => new THREE.Vector3();

function rockGeometry(seed) {
  const g = new THREE.IcosahedronGeometry(1, 3);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n = Math.sin(x * 5.1 + seed) * Math.cos(y * 4.3 - seed) * Math.sin(z * 6.7 + seed * 2) * 0.22 + Math.sin(x * 13 + y * 11 + seed) * 0.05;
    p.setXYZ(i, x * (1 + n), y * (1 + n) * 0.85, z * (1 + n));
  }
  g.computeVertexNormals();
  return g;
}

const DISK_FRAG = /* glsl */ `
uniform float uTime, uA;
varying vec2 vUv;
${NOISE}
void main(){
  vec2 p = vUv - 0.5; float r = length(p) * 2.0; float a = atan(p.y, p.x);
  float ring = smoothstep(0.32, 0.42, r) * smoothstep(1.0, 0.55, r);
  float swirl = 0.6 + 0.4 * snoise(vec3(cos(a) * 3.0, sin(a) * 3.0, r * 6.0 - uTime * 2.5) + vec3(0.0, 0.0, a * 0.5 - uTime));
  vec3 c = mix(vec3(3.0, 1.2, 0.35), vec3(3.5, 2.8, 2.0), smoothstep(0.7, 0.4, r)) * swirl;
  gl_FragColor = vec4(c * ring * uA, 1.0);
}`;

export class Arsenal {
  constructor(g) {
    this.g = g;
    this.proj = [];
    this.events = [];
    this.rocks = Array.from({ length: 6 }, (_, i) => {
      const m = new THREE.Mesh(rockGeometry(i * 1.7 + 0.3), new THREE.MeshStandardMaterial({ color: 0x6a5f55, roughness: 0.95, emissive: 0xff5a10, emissiveIntensity: 0 }));
      m.visible = false; g.scene.add(m);
      return m;
    });
    this.diskU = { uTime: { value: 0 }, uA: { value: 0 } };
    this.disk = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: this.diskU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: DISK_FRAG,
    }));
    this.disk.visible = false; this.disk.renderOrder = 8; g.scene.add(this.disk);
    this.hole = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), new THREE.MeshBasicMaterial({ color: 0x000000 }));
    this.hole.visible = false; this.hole.renderOrder = 9; g.scene.add(this.hole);
    this.bh = null;
    this.laser = { on: false, ndc: new THREE.Vector2(), prev: null, tick: 0, snd: null };
  }

  at(t, fn) { this.events.push({ t: this.g.time + t, fn }); }

  // Surface point (terrain or sea, whichever is higher) for a unit direction.
  surface(dir) {
    const h = this.g.world.heightAt(dir.x, dir.y, dir.z), sea = this.g.planet.uni.uSea.value;
    const top = Math.max(h, sea);
    return { pos: dir.clone().multiplyScalar(R + top), n: dir.clone(), h, ocean: h < sea, depth: sea - h };
  }

  fire(id, dir, p) {
    const g = this.g;
    if (g.shattered && id !== 'explode') { g.toast('Najpierw napraw planetę ⟲'); return; }
    const fn = {
      asteroid: this.asteroid, meteors: this.meteors, nuke: this.nuke, quake: this.quake, volcano: this.volcano,
      tsunami: this.tsunami, blackhole: this.blackhole, moon: this.moonCrash, explode: this.explode,
    }[id];
    fn?.call(this, dir, p);
  }

  // ---------------------------------------------------------------- impacts
  impact(dir, { r, depth, s, mt, heat = 1, quiet = false, lite = false }) {
    const g = this.g, P = g.planet, sf = this.surface(dir);
    P.stamp({ kind: 0, a: dir.toArray(), r, depth, heat: sf.ocean ? 0.4 : heat, scorch: 1, rim: 0.32 });
    g.fx.explosion(sf.pos, sf.n, s, { steam: sf.ocean, ground: !lite || Math.random() < 0.3, fire: lite ? 0.3 : 1, lite });
    if (sf.ocean) {
      const v = V(), [t, b] = basis(sf.n);
      for (let i = 0; i < 20 + s * 30; i++) {
        const a = Math.random() * 6.28, sp = rand(0.1, 0.6) * s;
        v.copy(sf.n).multiplyScalar(rand(0.8, 2.2) * Math.sqrt(s)).addScaledVector(t, Math.cos(a) * sp).addScaledVector(b, Math.sin(a) * sp);
        g.fx.p(PT.STEAM, sf.pos, v, rand(2, 4), s * 0.4, s * 1.6);
      }
      this.tsunami(dir, null, 0.04 + Math.min(0.5, s * 0.12), true);
    } else {
      if (!lite || Math.random() < 0.25) g.fx.fireSite(sf.pos, sf.n, s * 0.8, 5 + s * 3);
    }
    P.ripple(dir, { land: 0.004 + Math.min(0.06, s * 0.02), speed: 3.2, glow: 0 });
    P.ripple(dir, { glow: Math.min(1.5, 0.5 + s * 0.5), speed: 4.5 + s });
    P.flash(sf.pos.clone().addScaledVector(sf.n, s), 2 + s * 5);
    const res = g.cities.destroy(dir, (r + s * 0.4 / R) * 1.2, { outer: 2.6, burn: !sf.ocean });
    g.report(res.fallen);
    g.addEnergy(mt);
    g.addDust(Math.min(0.7, Math.sqrt(mt / 1e8) * 0.7) + (sf.ocean ? 0 : s * 0.004));
    g.shake(Math.min(1.5, 0.1 + s * 0.25), sf.pos);
    if (!quiet) {
      g.sfx.boom(Math.min(3, 0.3 + s * 0.8));
      if (s > 0.6) g.sfx.rumble(2 + s, Math.min(0.9, 0.3 + s * 0.2), 0.1);
      g.buzz(Math.round(30 + s * 120));
    }
    if (s > 1.2) g.flash(Math.min(0.8, s * 0.2));
  }

  _launchRock(target, size, speed, angle, opts = {}) {
    const g = this.g, sf = this.surface(target);
    const [t, b] = basis(sf.n);
    // come in from the screen side so the flight is visible
    const right = g.camRight();
    const az = V().copy(right).addScaledVector(sf.n, -right.dot(sf.n)).normalize();
    if (az.lengthSq() < 0.1) az.copy(t);
    if (opts.jitter) az.applyAxisAngle(sf.n, rand(-0.6, 0.6));
    const th = THREE.MathUtils.degToRad(angle);
    const inc = V().copy(sf.n).multiplyScalar(Math.sin(th)).addScaledVector(az, Math.cos(th)).normalize();
    const dist = opts.dist ?? 26;
    const pos = sf.pos.clone().addScaledVector(inc, dist);
    const mesh = opts.mesh ? this.rocks.find((m) => !m.visible) : null;
    if (mesh) { mesh.visible = true; mesh.scale.setScalar(size); mesh.position.copy(pos); mesh.material.emissiveIntensity = 0; }
    this.proj.push({ kind: opts.kind ?? 'rock', pos, vel: inc.clone().multiplyScalar(-speed), size, mesh, spin: V().set(rand(-2, 2), rand(-2, 2), rand(-2, 2)), onHit: opts.onHit });
    return dist / speed;
  }

  asteroid(dir, p) {
    const size = 0.04 + p.size * 0.035, speed = 7 + p.speed * 2.3;
    const eta = this._launchRock(dir, size, speed, p.angle, {
      mesh: true,
      onHit: (d) => {
        const energy = Math.pow(p.size, 3) * Math.pow(p.speed, 1.5);
        const s = 0.12 + size * 2.2 * (0.75 + p.speed * 0.05);
        const r = (0.008 + size * 0.11) * (0.75 + p.speed * 0.05);
        this.impact(d, { r, depth: Math.min(0.45, 0.03 + size * 0.55), s, mt: 2 * energy * 1000 });
        if (p.size >= 6) this._ejecta(d, r, (p.size - 5) * (0.6 + p.speed * 0.08));
        if (p.size >= 9) { this.g.pop('☄️ WYMIERANIE', 'nuke'); this.g.slowmo(1.5); }
        else if (p.size >= 7) this.g.pop('☄️ WIELKIE UDERZENIE', 'big');
      },
    });
    this.g.sfx.whistle(Math.min(4, eta));
  }

  // Debris thrown out of a big crater rains down far away: fiery secondary impacts.
  _ejecta(dir, r, k) {
    const g = this.g, [t, b] = basis(dir), n = Math.round(10 + k * 14);
    const q = V(), v = V();
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.28, dist = r * (1.6 + Math.random() * (2 + k * 1.6));
      const d = dir.clone().applyAxisAngle(t.clone().applyAxisAngle(dir, a), Math.min(2.6, dist));
      // a glowing streak flying out of the crater
      q.copy(dir).multiplyScalar(R + 0.1);
      v.copy(t).multiplyScalar(Math.cos(a)).addScaledVector(b, Math.sin(a)).multiplyScalar(2 + dist * 4).addScaledVector(dir, 3 + dist * 3);
      g.fx.p(PT.EMBER, q, v, 1.2 + Math.random(), 0.12, 0.05);
      this.at(1.5 + dist * 2.2 + Math.random(), () => {
        const sz = 0.01 + Math.random() * 0.025 * (1 + k * 0.2);
        this.impact(d, { r: 0.006 + sz * 0.4, depth: 0.01 + sz * 0.6, s: 0.08 + sz * 4, mt: sz * 2e5, heat: 0.8, quiet: Math.random() < 0.7, lite: true });
      });
    }
    // global firestorm under the falling ejecta
    this.at(2.5, () => {
      const res = g.cities.destroy(dir, Math.min(2.4, r * (2 + k * 1.2)), { chance: Math.min(0.85, 0.25 + k * 0.08), outer: 1.4 });
      g.report(res.fallen);
      if (res.fallen.length > 4) g.toast('🔥 Ejekta podpalają kontynent');
    });
  }

  meteors(dir, p) {
    const g = this.g, [t, b] = basis(dir), spread = p.spread * 0.012;
    for (let i = 0; i < p.count; i++) {
      const a = Math.random() * 6.28, rr = spread * Math.sqrt(Math.random());
      const d = dir.clone().addScaledVector(t, Math.cos(a) * rr).addScaledVector(b, Math.sin(a) * rr).normalize();
      const size = (0.012 + p.size * 0.012) * rand(0.6, 1.3);
      this.at(i * rand(0.04, 0.12), () => this._launchRock(d, size, rand(10, 16), rand(35, 70), {
        jitter: true, kind: 'meteor',
        onHit: (dd) => this.impact(dd, { r: 0.004 + size * 0.15, depth: 0.01 + size * 0.5, s: 0.05 + size * 3, mt: size * 3e4, quiet: Math.random() < 0.6, lite: true }),
      }));
    }
    g.sfx.whistle(1.5);
  }

  nuke(dir, p) {
    const g = this.g, [t, b] = basis(dir), heads = p.heads;
    const spread = p.spread * 0.005 * Math.sqrt(heads), mt = YIELD_MT[p.yield - 1];
    for (let i = 0; i < heads; i++) {
      const a = (i / heads) * 6.28 + Math.random(), rr = heads === 1 ? 0 : spread * (0.4 + 0.6 * Math.random());
      const d = dir.clone().addScaledVector(t, Math.cos(a) * rr).addScaledVector(b, Math.sin(a) * rr).normalize();
      this._warhead(d, mt, heads, i * 0.22, !!p.retal);
    }
    if (heads > 1) g.pop(`☢ ${heads} ${plural(heads, 'głowica', 'głowice', 'głowic')} w drodze`, 'warn');
  }

  _warhead(d, mt, heads, delay, retal) {
    this.at(delay, () => this._launchRock(d, 0.01, 13, rand(70, 88), {
      kind: 'warhead', dist: 22,
      onHit: (dd) => this._detonateNuke(dd, mt, heads, retal),
    }));
  }

  _detonateNuke(dir, mt, heads = 1, retal = false) {
    const g = this.g, sf = this.surface(dir), C = g.cities;
    const lvl = Math.max(0, YIELD_MT.findIndex((y) => y >= mt));
    const s = 0.05 + (lvl + 1) * 0.028; // visual size
    const pos = sf.pos.clone().addScaledVector(sf.n, s * 0.35);
    g.fx.add.spawn(PT.FLASH, pos.x, pos.y, pos.z, 0, 0, 0, 0.3, s * 4, s * 7);
    g.fx.mushroom(pos, sf.n, s, 6 + s * 4);
    const blast = blastRad(mt), fire = blast * 2.2;
    g.planet.stamp({ kind: 3, a: dir.toArray(), r: fire, heat: 0.35, scorch: 1 });
    if (mt >= 5) g.planet.stamp({ kind: 0, a: dir.toArray(), r: blast * 0.25, depth: 0.004 + s * 0.04, heat: 0.8, scorch: 1 });
    g.planet.ripple(dir, { glow: 1.4, speed: 3 + s * 4 });
    g.planet.ripple(dir, { land: 0.003 + s * 0.01, ocean: sf.ocean ? s * 0.06 : 0, speed: 2.8 });
    g.planet.flash(pos, 3 + s * 12);
    // 1) blast wave flattens buildings, 2) the heat pulse and firestorm kill far beyond it
    const res = C.destroy(dir, blast, { outer: 1.6 });
    const res2 = C.destroy(dir, fire, { outer: 1.3, chance: 0.22 });
    const burned = C.harm(dir, fire, 0.45, 1.4);
    g.report([...res.fallen, ...res2.fallen, ...burned]);
    // burning cities loft soot into the stratosphere -> nuclear winter
    const cityHit = res.buildings + res2.buildings > 4;
    g.addDust(0.004 * Math.cbrt(mt) * (cityHit ? 4 : 1));
    this._fallout(dir, mt, sf.ocean);
    g.addEnergy(mt);
    g.flash((Math.min(0.45, s * 1.1) / Math.sqrt(heads)) * g.visible(pos));
    g.shake(0.15 + s * 0.5, pos);
    g.sfx.boom(Math.min(3, 0.6 + s * 4));
    g.sfx.rumble(3 + s * 6, 0.5, 0.2);
    g.buzz([120, 60, 220]);
    this.warheads = (this.warheads || 0) + 1;
    if (retal && !this.war) this._startWar();
  }

  // Radioactive plume carried by the prevailing wind: westerlies outside the tropics, trade winds inside.
  _fallout(dir, mt, ocean) {
    const g = this.g, n = dir.clone(), Y = new THREE.Vector3(0, 1, 0);
    if (Math.abs(n.y) > 0.97) return;
    const lat = Math.asin(n.y);
    const wind = n.clone().cross(Y).normalize().multiplyScalar(Math.abs(lat) < 0.52 ? -1 : 1).applyAxisAngle(n, rand(-0.45, 0.45));
    const L = falloutLen(mt) * (ocean ? 0.6 : 1), w = L * 0.16 + 0.006;
    const axis = n.clone().cross(wind).normalize();
    const end = n.clone().applyAxisAngle(axis, L);
    const dur = 9;
    // the plume spreads over the map
    for (let k = 1; k <= 6; k++) {
      this.at((k / 6) * dur, () => {
        const f = n.clone().applyAxisAngle(axis, (L * k) / 6);
        g.planet.stamp({ kind: 4, a: n.toArray(), b: f.toArray(), r: w * (0.5 + (0.5 * k) / 6), heat: 0.85 });
      });
    }
    const q = V(), v = V();
    let acc = 0;
    g.fx.emit(dur, (k, dt) => {
      acc += dt * 30;
      while (acc > 1) {
        acc--;
        const f = n.clone().applyAxisAngle(axis, L * k * Math.random()).applyAxisAngle(n, 0);
        const [t] = basis(f);
        q.copy(f).applyAxisAngle(t, rand(-w, w) * 0.6).multiplyScalar(R + 0.06 + Math.random() * 0.12);
        v.copy(wind).multiplyScalar(0.05);
        g.fx.p(PT.FALLOUT, q, v, rand(3, 6), w * R * 0.25, w * R * 0.7);
      }
    });
    // radiation sickness in every city the plume crosses, over the following "weeks"
    const a = n.toArray(), b = end.toArray();
    const C = g.cities;
    let victims = 0;
    C.list.forEach((c, ci) => {
      if (c.dead) return;
      const dd = arcDist(c.x, c.y, c.z, a, b, axis.x, axis.y, axis.z);
      if (dd > w * 1.3) return;
      const along = Math.min(1, Math.acos(Math.min(1, c.x * n.x + c.y * n.y + c.z * n.z)) / L);
      const dose = 0.11 * (1 - dd / (w * 1.3)) * (1 - along * 0.5);
      victims++;
      for (let i = 0; i < 6; i++) this.at(along * dur + i * 0.9, () => g.report(C.harmCity(ci, dose), 'rad'));
    });
    if (g.time > (this.falloutToast || 0)) {
      this.falloutToast = g.time + 6;
      this.at(1.5, () => g.toast(`☢️ Opad dryfuje ${Math.abs(lat) < 0.52 ? 'na zachód' : 'na wschód'} · ~${km(L)}${victims ? ` · ${victims} miast w smudze` : ''}`));
    }
  }

  // Launch on warning: every strike provokes counter-strikes on the largest cities.
  _startWar() {
    const g = this.g;
    this.war = { launched: 0, max: 70, volleys: 0 };
    g.toast('🚨 Wykryto atak — odpalają odwet');
    this.at(3.5, () => this._volley());
  }

  _volley() {
    const g = this.g, W = this.war;
    if (!W) return;
    const alive = g.cities.list.filter((c) => !c.dead).sort((a, b) => b.pop - a.pop);
    if (alive.length < 6) { g.toast('Nie ma już w co strzelać.'); this.war = null; return; }
    const top = alive.slice(0, 50);
    const n = Math.min(W.max - W.launched, 4 + Math.floor(Math.random() * 6) + W.volleys * 2);
    const q = V(), v = V();
    for (let i = 0; i < n; i++) {
      const tgt = top[Math.floor(Math.random() * top.length)], src = alive[Math.floor(Math.random() * alive.length)];
      const td = new THREE.Vector3(tgt.x, tgt.y, tgt.z), sd = new THREE.Vector3(src.x, src.y, src.z);
      // launch plume from the silo
      g.fx.emit(1.2, (k) => {
        q.copy(sd).multiplyScalar(R + src.h + k * 1.5);
        v.copy(sd).multiplyScalar(0.3);
        g.fx.p(PT.PLASMA, q, v, 0.6, 0.06, 0.02);
        if (Math.random() < 0.5) g.fx.p(PT.SMOKE, q, v.multiplyScalar(0.2), 2.5, 0.05, 0.2, 0.8);
      });
      this._warhead(td, YIELD_MT[4 + Math.floor(Math.random() * 3)], 8, 1.4 + i * 0.25, false);
    }
    W.launched += n; W.volleys++;
    g.pop(W.volleys === 1 ? '☢️ WOJNA NUKLEARNA' : `🚀 Kolejna salwa: ${n}`, W.volleys === 1 ? 'nuke' : 'warn');
    g.sfx.rumble(3, 0.4);
    if (W.launched < W.max && Math.random() < 0.85) this.at(rand(4.5, 7), () => this._volley());
    else this.at(6, () => { g.toast(`Cisza. Wystrzelono ${W.launched} ${plural(W.launched, 'głowicę', 'głowice', 'głowic')}.`); this.war = null; });
  }

  quake(dir, p) {
    const g = this.g, P = g.planet, sf = this.surface(dir), m = p.mag;
    const [t] = basis(dir);
    const ax = t.clone().applyAxisAngle(dir, Math.random() * 6.28);
    const half = p.fault * 0.012;
    const a = dir.clone().applyAxisAngle(ax, half), b = dir.clone().applyAxisAngle(ax, -half);
    P.stamp({ kind: 2, a: a.toArray(), b: b.toArray(), r: 0.003 + m * 0.0004, depth: 0.008 + m * 0.002, heat: 0.9, scorch: 0.3 });
    for (let i = 0; i < 3; i++) P.ripple(dir, { land: 0.012 + m * 0.009, speed: 2.4, delay: i * 0.5 });
    const radius = 0.05 + m * 0.035, speed = 2.4;
    let n = 0;
    g.cities.list.forEach((c, ci) => {
      if (c.dead) return;
      const d = Math.acos(Math.min(1, c.x * dir.x + c.y * dir.y + c.z * dir.z));
      if (d > radius) return;
      const chance = Math.min(1, (m * 0.11 + c.size * 0.15) * (1 - d / radius) * 1.6);
      const cd = new THREE.Vector3(c.x, c.y, c.z);
      this.at((d * R) / speed, () => {
        const res = g.cities.destroy(cd, c.rad * 1.3, { chance, outer: 1.2 });
        g.report(res.fallen);
        if (res.buildings > 3) g.fx.fireSite(cd.clone().multiplyScalar(R + c.h), cd, 0.05 + c.size * 0.06, 6);
      });
      n++;
    });
    if (sf.ocean) this.tsunami(dir, null, 0.05 + m * 0.025, true);
    g.addEnergy(Math.pow(10, 1.5 * (5 + m * 0.45) - 9) * 0.00048);
    g.shake(0.3 + m * 0.05, sf.pos);
    g.quakeShake(2 + m * 0.4, 0.04 + m * 0.02);
    g.sfx.rumble(4 + m * 0.5, Math.min(1, 0.4 + m * 0.06));
    g.pop(`〰 M ${(5 + m * 0.45).toFixed(1)}`, 'warn');
    g.buzz([80, 40, 120, 40, 200]);
  }

  // Ocean wave; schedules coastal flooding of cities it can reach.
  tsunami(dir, p, amp, quiet) {
    const g = this.g, sf = this.surface(dir);
    if (!quiet && !sf.ocean) { g.toast('Megafala potrzebuje oceanu — stuknij w wodę 🌊'); return; }
    if (amp == null) amp = 0.06 + p.height * 0.04;
    const speed = 1.4;
    g.planet.ripple(dir, { ocean: amp, speed });
    const sea = g.planet.uni.uSea.value, w = g.world, maxD = 5 + amp * 32;
    let hits = 0, first = Infinity;
    const q = V();
    g.cities.list.forEach((c, ci) => {
      if (c.dead || !c.coast) return;
      const ang = Math.acos(Math.min(1, c.x * dir.x + c.y * dir.y + c.z * dir.z)), d = ang * R;
      if (d > maxD) return;
      const H = (amp * 2.2) / (1 + d * 0.35);
      if (H < c.h - sea + 0.003) return;
      // continents cast a shadow: the wave has to travel over open water
      const cd = new THREE.Vector3(c.x, c.y, c.z);
      let landHits = 0;
      const steps = Math.max(4, Math.ceil(ang / 0.02));
      for (let k = 1; k < steps - 1; k++) {
        q.copy(dir).lerp(cd, k / steps).normalize();
        if (ang - (ang * k) / steps < 0.035) break; // the city's own coast
        if (w.heightAt(q.x, q.y, q.z) > sea) landHits++;
      }
      if (landHits > 1) return;
      const at = d / speed;
      first = Math.min(first, at);
      hits++;
      const chance = Math.min(1, (H - (c.h - sea)) / 0.04);
      this.at(at, () => { const res = g.cities.destroy(cd, c.rad * 1.3, { chance, outer: 1.2, burn: false }); g.report(res.fallen, 'flood'); });
    });
    if (hits) this.at(first, () => g.toast(`🌊 Tsunami dociera do wybrzeży (${hits} miast)`));
    if (!quiet) {
      const v = V(), [t, b] = basis(sf.n);
      for (let i = 0; i < 80; i++) {
        const a = Math.random() * 6.28;
        v.copy(t).multiplyScalar(Math.cos(a) * 1.2).addScaledVector(b, Math.sin(a) * 1.2).addScaledVector(sf.n, rand(0.3, 1.2));
        g.fx.p(PT.STEAM, sf.pos, v, rand(1.5, 3), 0.1, 0.5);
      }
      g.sfx.rumble(5, 0.6); g.sfx.boom(0.8);
      g.pop('🌊 Megafala', 'warn');
    }
  }

  volcano(dir, p) {
    const g = this.g, P = g.planet, sf = this.surface(dir);
    const rc = 0.016 + p.size * 0.006, grow = 2.5;
    // in the ocean the cone also has to climb out of the water: a new island
    const Hh = 0.05 + p.size * 0.024 + (sf.ocean ? sf.depth * 1.05 + 0.03 : 0);
    if (sf.ocean) this.at(grow * 0.9, () => g.toast('🏝️ Z oceanu wyrasta nowa wyspa'));
    const [t, b] = basis(dir);
    g.sfx.rumble(grow + 1, 0.5);
    g.quakeShake(grow, 0.05);
    let raised = 0;
    g.fx.emit(grow, (k, dt) => {
      const target = Hh * Math.min(1, k);
      const dh = target - raised; raised = target;
      if (dh > 0) P.stamp({ kind: 1, a: dir.toArray(), r: rc, depth: dh, heat: 0 });
    });
    P.ripple(dir, { land: 0.02, speed: 2 });
    this.at(grow, () => {
      const top = this.surface(dir);
      P.stamp({ kind: 0, a: dir.toArray(), r: rc * 0.22, depth: Hh * 0.25, heat: 1.5, scorch: 0.5, rim: 0.1 });
      g.fx.explosion(top.pos, top.n, 0.15 + p.size * 0.03, { steam: top.ocean });
      P.ripple(dir, { glow: 0.8, speed: 3 });
      g.sfx.boom(1.4);
      g.pop('🌋 Erupcja!', 'warn');
      const res = g.cities.destroy(dir, rc * 1.6, { outer: 1.8 });
      g.report(res.fallen);
      const v = V(), q = V();
      let flow = 0;
      g.fx.emit(p.dur, (k, dt) => {
        const top2 = this.surface(dir).pos;
        const fade = 1 - k * 0.6;
        for (let i = 0; i < 4 * fade; i++) {
          const a = Math.random() * 6.28, sp = rand(0.2, 0.9) * (0.6 + p.size * 0.08);
          v.copy(sf.n).multiplyScalar(rand(0.8, 1.6) * (0.6 + p.size * 0.08)).addScaledVector(t, Math.cos(a) * sp).addScaledVector(b, Math.sin(a) * sp);
          g.fx.p(PT.EMBER, top2, v, rand(1, 2.2), 0.012, 0.006);
        }
        for (let i = 0; i < 2; i++) {
          q.copy(top2).addScaledVector(t, rand(-0.02, 0.02)).addScaledVector(b, rand(-0.02, 0.02));
          v.copy(sf.n).multiplyScalar(rand(0.35, 0.6) * (0.7 + p.size * 0.06)).addScaledVector(t, 0.04);
          g.fx.p(PT.ASH, q, v, rand(5, 8), 0.05, 0.35 + p.size * 0.04);
        }
        if (Math.random() < 0.5) g.fx.p(PT.FIRE, top2, v.copy(sf.n).multiplyScalar(0.2), 0.6, 0.06, 0.12);
        flow += dt;
        if (flow > 0.45) {
          flow = 0;
          const ang = Math.random() * 6.28, len = rc * (0.4 + 0.9 * Math.min(1, k * 2));
          const end = dir.clone().applyAxisAngle(t.clone().applyAxisAngle(dir, ang), len);
          P.stamp({ kind: 2, a: dir.toArray(), b: end.toArray(), r: 0.0025 + p.size * 0.0003, depth: 0, heat: 1.1, scorch: 0.6 });
          g.addDust(0.0007 * p.size);
          if (Math.random() < 0.3) { const r2 = g.cities.destroy(dir, rc * (1 + k * 1.5), { chance: 0.3, outer: 1.3 }); g.report(r2.fallen); }
        }
        g.planet.flash(top2, 1.2 * fade);
      });
    });
  }

  blackhole(dir, p) {
    const g = this.g, sf = this.surface(dir);
    if (this.bh) this._bhEnd(false);
    const T = BH_TIERS[p.mass - 1], ph = bhPhysics(T.M);
    const rinfU = ph.rinf / 1000 / KM; // world units

    if (T.kind === 'evap') {
      // Hawking radiation: the whole mass turns into energy almost instantly
      this.impact(dir, { r: 0.012 + Math.log10(ph.mt) * 0.004, depth: 0.02, s: 0.12 + Math.log10(ph.mt) * 0.15, mt: ph.mt, heat: 1.5 });
      g.flash(0.6 * g.visible(sf.pos));
      g.pop('✨ Wyparowała', 'big');
      this.at(1, () => g.toast(`Promieniowanie Hawkinga: zniknęła w ${fmtLife(ph.life)}, uwalniając ${sci(ph.mt)} Mt`));
      return;
    }
    const axis = sf.n.clone().applyAxisAngle(basis(sf.n)[0], 0.5).normalize();
    const bh = {
      T, ph, rinfU, kind: T.kind, axis, n: sf.n.clone(), dir: dir.clone(),
      pos: sf.pos.clone().addScaledVector(sf.n, 0.5), vel: V(), prevAlt: 1, crossings: 0, tick: 0, age: 0, state: 'fall',
      m: 0, rs: 0.02, lens: 0.04, holeR: 0.015, diskR: 0.08, damp: 0,
    };
    this.bh = bh;
    if (T.kind === 'ghost') Object.assign(bh, { damp: 0.01 });
    if (T.kind === 'core') Object.assign(bh, { damp: 0.2, m: 0.15, holeR: 0.02, diskR: 0.16, lens: 0.05 });
    if (T.kind === 'moon') Object.assign(bh, { damp: 0.6, m: 2.5, rs: 0.15, holeR: 0.04, diskR: 0.7, lens: 0.25 });
    if (T.kind === 'tidal') Object.assign(bh, { pos: sf.pos.clone().addScaledVector(sf.n, 2.4), m: 6, rs: 0.3, holeR: 0.08, diskR: 1.3, lens: 0.5, state: 'tidal' });
    if (T.kind === 'stellar') {
      // place it beside the planet (as seen from the camera) so both stay in view
      const side = g.camUp().addScaledVector(g.camRight(), -0.25).normalize();
      Object.assign(bh, { pos: side.multiplyScalar(R + 12), m: 30, rs: 0.6, holeR: 0.6, diskR: 3.2, lens: 0.9, state: 'tidal' });
      g.zoomOut(62);
    }
    g.fx.bh = { x: bh.pos.x, y: bh.pos.y, z: bh.pos.z, m: bh.m, rs: bh.rs };
    this.hole.visible = true; this.disk.visible = true;
    this.diskU.uA.value = 0;
    g.pop(`⚫ ${T.name}`, 'warn');
    this.at(0.6, () => g.toast(bhInfo({ mass: p.mass }).split(' · ').slice(0, 2).join(' · ')));

    if (T.kind === 'moon') this._bhTear(bh);
    if (bh.state === 'tidal') {
      // tidal bulge, planet-wide quakes, then the planet comes apart
      const toward = bh.pos.clone().normalize();
      g.planet.stamp({ kind: 1, a: toward.toArray(), r: 0.9, depth: 0.12, heat: 0.6 });
      g.planet.ripple(toward, { land: 0.12, ocean: 0.6, speed: 4, glow: 1.5 });
      g.quakeShake(2.2, 0.35); g.sfx.rumble(6, 1);
      g.fx.emit(1.8, (k) => g.magma(k));
      this.at(1, () => g.pop('🍝 Rozerwanie pływowe', 'nuke'));
      this.at(1.8, () => g.shatter.consume(bh.pos, bh.kind === 'stellar' ? 1400 : 55, bh.axis));
      bh.state = 'consume';
    }
  }

  // Moon-mass hole near the surface: inside ~700 km its pull beats the planet's.
  _bhTear(bh) {
    const g = this.g, d = bh.dir, ang = bh.rinfU / R;
    g.planet.stamp({ kind: 0, a: d.toArray(), r: ang * 0.8, depth: 0.28, heat: 1.5, scorch: 1, rim: 0.15 });
    g.planet.ripple(d, { land: 0.09, speed: 3.5, glow: 0.7 });
    const res = g.cities.destroy(d, ang, { outer: 1.5, burn: false });
    g.report([...res.fallen, ...g.cities.harm(d, ang * 2.5, 0.5, 1.6)]);
    this.tsunami(d, null, 0.4, true);
    g.quakeShake(4, 0.25); g.sfx.rumble(8, 1); g.sfx.boom(2);
    const [t, b] = basis(d), q = V(), v = V();
    for (let i = 0; i < 500; i++) {
      const a = Math.random() * 6.28, rr = ang * Math.sqrt(Math.random());
      q.copy(d).applyAxisAngle(t.clone().applyAxisAngle(d, a), rr).multiplyScalar(R + 0.02);
      v.copy(d).multiplyScalar(rand(0.2, 1));
      g.fx.p(i % 4 ? PT.DUST : PT.FIRE, q, v, rand(2, 5), 0.08, 0.25);
    }
    g.pop('🌪️ Skorupa leci w górę', 'big');
    this.at(1.2, () => g.toast(`W promieniu ${km(ang)} grawitacja dziury przewyższa ziemską`));
  }

  _bhUpdate(dt) {
    const bh = this.bh, g = this.g;
    if (!bh) return;
    bh.age += dt;
    this.diskU.uTime.value = g.time;
    // free fall through a uniform-density planet = harmonic oscillation (period compressed to 14 s)
    if (bh.state === 'fall' || bh.state === 'orbit') {
      const r = bh.pos.length(), w2 = (2 * Math.PI / 14) ** 2;
      const a = r < R ? -w2 : -w2 * (R / r) ** 3;
      bh.vel.addScaledVector(bh.pos, a * dt).multiplyScalar(Math.exp(-dt * bh.damp));
      bh.pos.addScaledVector(bh.vel, dt);
      const dir = bh.pos.clone().normalize();
      const alt = bh.pos.length() - R - Math.max(0, g.world.heightAt(dir.x, dir.y, dir.z));
      if (Math.sign(alt) !== Math.sign(bh.prevAlt)) this._bhCross(bh, dir);
      bh.prevAlt = alt;
      if (bh.kind === 'ghost' && ((bh.crossings >= 3 && bh.age > 12) || bh.age > 40)) {
        g.toast('Osiadła w jądrze. Zjedzenie Ziemi zajęłoby jej dłużej niż wiek Wszechświata.');
        this._bhEnd(false);
        return;
      }
      if (bh.kind === 'core' && bh.pos.length() < 1.2 && bh.vel.length() < 0.6 && bh.crossings > 0) {
        bh.state = 'cook'; bh.cook = 0;
        g.pop('🔥 Akrecja w jądrze', 'warn');
        g.toast(`Moc akrecji ~${sci(bh.ph.ledd)} W — ${sci(bh.ph.ledd / 1.74e17)}× więcej niż światło Słońca na Ziemi`);
      }
      if (bh.kind === 'moon' && bh.crossings >= 1 && !bh.eating) {
        bh.eating = true;
        this.at(2.2, () => {
          if (this.bh !== bh) return;
          g.pop('🕳️ Zjada planetę od środka', 'nuke');
          g.shatter.consume(new THREE.Vector3(), 32, bh.axis);
          bh.state = 'consume';
        });
      }
    } else if (bh.state === 'cook') {
      bh.pos.multiplyScalar(Math.exp(-dt));
      bh.cook = Math.min(1, bh.cook + dt / 35);
      g.magma(Math.min(1, bh.cook * 1.15));
      bh.tick += dt;
      if (bh.tick > 0.5) {
        bh.tick = 0;
        g.addDust(0.012 * bh.cook);
        g.addEnergy(2.5e10 * bh.cook); // boiling the oceans takes ~10¹² Mt
        const heat = bh.cook * bh.cook * 0.05;
        g.report(g.cities.harmAll((c) => heat * (0.7 + Math.random() * 0.6)), 'heat');
        g.planet.ripple(new THREE.Vector3().randomDirection(), { land: 0.01 + bh.cook * 0.03, speed: 3, glow: bh.cook * 0.6 });
        if (bh.cook >= 1 && !bh.cooked) { bh.cooked = true; g.pop('🔥 Planeta ugotowana od środka', 'nuke'); }
      }
    } else if (bh.state === 'consume') {
      if (bh.kind === 'moon') bh.pos.multiplyScalar(Math.exp(-dt * 2));
      const f = g.shatter.consumedFrac;
      g.addEnergy(Math.max(0, f - (bh.lastF || 0)) * 1.3e25); // ~10% of the planet's rest mass radiated away
      bh.lastF = f;
      bh.diskR0 = bh.diskR0 || bh.diskR;
      bh.diskR += (bh.diskR0 * (1 + f * 3) - bh.diskR) * dt;
      bh.m = Math.max(bh.m, 4);
      // relativistic jets along the spin axis
      const v = V();
      for (const sgn of [1, -1]) for (let i = 0; i < 3; i++) {
        v.copy(bh.axis).multiplyScalar(sgn * rand(6, 12)).add(V().randomDirection().multiplyScalar(0.4));
        g.fx.p(PT.JET, bh.pos, v, rand(0.8, 1.6), 0.25 + f * 0.4, 0.05);
      }
    }
    // stream of matter swirling in
    if (bh.m > 0) {
      const t = V().crossVectors(bh.axis, bh.n).normalize();
      const q = V(), v = V();
      for (let i = 0; i < 4; i++) {
        const a = Math.random() * 6.28, rr = bh.diskR * rand(0.8, 1.6);
        q.copy(t).applyAxisAngle(bh.axis, a).multiplyScalar(rr).add(bh.pos);
        v.copy(bh.axis).cross(q.clone().sub(bh.pos)).normalize().multiplyScalar(Math.sqrt(bh.m / rr) * 0.8);
        g.fx.p(Math.random() < 0.5 ? PT.EMBER : PT.DUST, q, v, rand(1, 2.5), bh.diskR * 0.05, bh.diskR * 0.02);
      }
    }
    // visuals
    g.fx.bh && Object.assign(g.fx.bh, { x: bh.pos.x, y: bh.pos.y, z: bh.pos.z, m: bh.m, rs: bh.rs });
    this.hole.position.copy(bh.pos); this.hole.scale.setScalar(bh.holeR);
    this.disk.position.copy(bh.pos);
    this.disk.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), bh.axis);
    this.disk.scale.setScalar(bh.diskR * 2.2);
    this.diskU.uA.value = Math.min(1, bh.age * 2) * (bh.kind === 'ghost' ? 0.35 : 1);
  }

  // The hole punches through the crust (going in or coming out the other side).
  _bhCross(bh, dir) {
    const g = this.g;
    bh.crossings++;
    const sf = this.surface(dir);
    if (bh.kind === 'ghost') {
      g.fx.add.spawn(PT.FLASH, sf.pos.x, sf.pos.y, sf.pos.z, 0, 0, 0, 0.25, 0.08, 0.12);
      if (bh.crossings === 1) g.toast(`Przenika skorupę jak mgłę — rₛ = ${fmtLen(bh.ph.rs)}, mniejsza od protonu`);
      else if (bh.crossings === 2) g.toast('…i wylatuje po drugiej stronie planety. Spada z powrotem.');
      return;
    }
    if (bh.kind === 'core') {
      const r = Math.max(0.006, (bh.rinfU / R) * 4);
      g.planet.stamp({ kind: 0, a: dir.toArray(), r, depth: 0.03, heat: 1.2, scorch: 1, rim: 0.4 });
      g.fx.explosion(sf.pos, sf.n, 0.15, { steam: sf.ocean });
      g.planet.ripple(dir, { land: 0.01, glow: 0.6, speed: 3 });
      const res = g.cities.destroy(dir, r * 1.5, { outer: 1.5 });
      g.report(res.fallen);
      g.sfx.boom(0.8);
      if (bh.crossings === 1) g.toast(`Wpada w skorupę: grawitacja > g tylko w promieniu ${fmtLen(bh.ph.rinf)}`);
      else if (bh.crossings === 2) g.toast('Przeleciała przez jądro i wybija się po drugiej stronie');
      return;
    }
    if (bh.kind === 'moon' && bh.crossings > 1) {
      g.planet.stamp({ kind: 0, a: dir.toArray(), r: bh.rinfU / R * 0.5, depth: 0.2, heat: 1.5, scorch: 1 });
      g.fx.explosion(sf.pos, sf.n, 1.2);
    }
  }

  _bhEnd() {
    const g = this.g;
    if (!this.bh) return;
    this.bh = null; g.fx.bh = null;
    this.hole.visible = false; this.disk.visible = false;
  }

  moonCrash(dir, p) {
    const g = this.g, moon = g.moon;
    if (!moon.visible || this.moonFall) { g.toast('Księżyc już spadł 🌑 — ⟲ Napraw przywraca'); return; }
    const sf = this.surface(dir);
    this.moonFall = { from: moon.position.clone(), to: sf.pos.clone(), dir: dir.clone(), t: 0, dur: 9 - p.speed * 0.6 };
    g.pop('🌑 Księżyc spada…', 'warn');
    g.sfx.rumble(this.moonFall.dur + 2, 0.7);
  }

  _moonUpdate(dt) {
    const mf = this.moonFall, g = this.g;
    if (!mf) return;
    mf.t += dt;
    const k = Math.min(1, mf.t / mf.dur), e = k * k * k;
    const pos = mf.from.clone().lerp(mf.to, e);
    g.moon.position.copy(pos);
    g.moon.rotation.y += dt * 0.5;
    if (pos.length() < R + g.moon.scale.x * 1.2 || k >= 1) {
      this.moonFall = null;
      g.moon.visible = false;
      const d = mf.dir, P = g.planet, sf = this.surface(d);
      P.stamp({ kind: 0, a: d.toArray(), r: 0.42, depth: 0.5, heat: 2, scorch: 1, rim: 0.25 });
      P.ripple(d, { land: 0.22, ocean: 0.5, speed: 2.5, glow: 2.5 });
      P.ripple(d, { glow: 2, speed: 6 });
      g.fx.explosion(sf.pos, sf.n, 3.2, { fire: 3 });
      const v = V();
      for (let i = 0; i < 500; i++) {
        v.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize().multiplyScalar(rand(1, 5)).addScaledVector(sf.n, rand(2, 6));
        g.fx.p(PT.EMBER, sf.pos, v, rand(2, 6), rand(0.05, 0.2), 0.03);
      }
      g.flash(1); g.slowmo(2.5); g.shake(2, sf.pos); g.quakeShake(6, 0.4);
      g.sfx.boom(3); g.sfx.rumble(12, 1, 0.1);
      g.magma(1);
      g.addDust(1);
      g.addEnergy(4e14);
      g.cities.list.forEach((c, ci) => {
        const dd = Math.acos(Math.min(1, c.x * d.x + c.y * d.y + c.z * d.z)) * R;
        this.at(dd / 2.5, () => { g.cities.destroyCity(ci, true); c.cas = Math.max(c.cas, 0.97); g.report([c]); });
      });
      g.pop('🌑 KONIEC ŚWIATA', 'nuke');
      g.buzz([500, 100, 500, 100, 800]);
    }
  }

  explode(dir, p) {
    const g = this.g;
    if (g.shattered) { g.toast('Już rozsadzona 💥 — ⟲ Napraw składa'); return; }
    g.shatter.explode(p.power);
  }

  // ---------------------------------------------------------------- laser
  laserDown(ndc) { this.laser.on = true; this.laser.ndc.copy(ndc); this.laser.prev = null; this.laser.snd?.stop(); this.laser.snd = this.g.sfx.laser(); }
  laserMove(ndc) { this.laser.ndc.copy(ndc); }
  laserUp() { this.laser.on = false; this.laser.prev = null; this.laser.snd?.stop(); this.laser.snd = null; }

  _laserUpdate(dt, p) {
    const g = this.g, L = this.laser, fx = g.fx;
    if (!L.on || g.shattered) { fx.beamU.uOn.value = Math.max(0, fx.beamU.uOn.value - dt * 8); fx.beam.visible = fx.beamU.uOn.value > 0; return; }
    const hit = g.pick(L.ndc);
    if (!hit) { fx.beam.visible = false; L.prev = null; return; }
    const dir = hit.clone().normalize(), sf = this.surface(dir);
    fx.beamU.uOn.value = Math.min(1, fx.beamU.uOn.value + dt * 12);
    fx.beam.visible = true;
    const from = sf.pos.clone().addScaledVector(sf.n, 30).addScaledVector(g.camRight(), 3);
    const r = 0.006 + p.power * 0.0016;
    fx.setBeam(from, sf.pos, r * R * 0.7 * rand(0.85, 1.15));
    const v = V(), [t, b] = basis(sf.n);
    for (let i = 0; i < 4; i++) {
      const a = Math.random() * 6.28;
      v.copy(t).multiplyScalar(Math.cos(a) * rand(0.2, 0.8)).addScaledVector(b, Math.sin(a) * rand(0.2, 0.8)).addScaledVector(sf.n, rand(0.4, 1.2));
      g.fx.p(sf.ocean ? PT.STEAM : PT.SPARK, sf.pos, v, rand(0.5, 1.2), sf.ocean ? 0.05 : 0.02, sf.ocean ? 0.2 : 0.01);
    }
    g.planet.flash(sf.pos.clone().addScaledVector(sf.n, 0.05), 1.5);
    L.tick += dt;
    if (L.tick > 1 / 30) {
      const a = L.prev || dir;
      g.planet.stamp({ kind: 2, a: a.toArray(), b: dir.toArray(), r, depth: (0.002 + p.depth * 0.0016) * (L.tick * 30), heat: 0.9, scorch: 0.8 });
      const res = g.cities.destroy(dir, r * 1.4, { outer: 1.3 });
      g.report(res.fallen);
      L.prev = dir; L.tick = 0;
    }
  }

  // ---------------------------------------------------------------- per frame
  update(dt, params) {
    const g = this.g;
    for (let i = this.events.length - 1; i >= 0; i--) {
      if (this.events[i].t <= g.time) { const e = this.events[i]; this.events.splice(i, 1); e.fn(); }
    }
    const acc = V(), v = V();
    for (let i = this.proj.length - 1; i >= 0; i--) {
      const pr = this.proj[i];
      const rl = pr.pos.length();
      acc.copy(pr.pos).multiplyScalar(-2.5 / (rl * rl * rl) * R);
      if (this.bh) {
        const d = V().subVectors(this.bh.pos, pr.pos), d2 = d.lengthSq() + 0.05;
        acc.addScaledVector(d.normalize(), (this.bh.m * 6) / d2);
        if (d2 < this.bh.rs * this.bh.rs * 4) { pr.mesh && (pr.mesh.visible = false); this.proj.splice(i, 1); continue; }
      }
      pr.vel.addScaledVector(acc, dt);
      pr.pos.addScaledVector(pr.vel, dt);
      const alt = rl - R;
      const inAir = alt < 1.2;
      if (pr.mesh) {
        pr.mesh.position.copy(pr.pos);
        pr.mesh.rotation.x += pr.spin.x * dt; pr.mesh.rotation.y += pr.spin.y * dt;
        pr.mesh.material.emissiveIntensity = inAir ? Math.min(3, (1.2 - alt) * 3) : 0;
      }
      // trail
      const s = pr.kind === 'warhead' ? 0.03 : pr.size;
      if (inAir || pr.kind !== 'rock') {
        v.copy(pr.vel).multiplyScalar(-0.05);
        g.fx.p(PT.PLASMA, pr.pos, v, pr.kind === 'meteor' ? 0.35 : 0.5, s * (inAir ? 2.6 : 1.2), s * 0.6);
        if (inAir && Math.random() < 0.7) g.fx.p(PT.SMOKE, pr.pos, v.multiplyScalar(0.2), rand(1.5, 3), s * 0.8, s * 2.5, 0.6);
      }
      const dir = pr.pos.clone().normalize();
      const sf = Math.max(g.world.heightAt(dir.x, dir.y, dir.z), g.planet.uni.uSea.value);
      if (rl <= R + sf) {
        pr.mesh && (pr.mesh.visible = false);
        this.proj.splice(i, 1);
        pr.onHit?.(dir);
      }
    }
    this._laserUpdate(dt, params.laser);
    this._bhUpdate(dt);
    this._moonUpdate(dt);
  }

  clear() {
    this.proj.forEach((p) => p.mesh && (p.mesh.visible = false));
    this.proj.length = 0; this.events.length = 0;
    this._bhEnd(false);
    this.laserUp();
    this.moonFall = null;
    this.war = null; this.warheads = 0;
  }
}
