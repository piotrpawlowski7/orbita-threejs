import * as THREE from 'three';
import { R } from './world.js';
import { PT, basis } from './fx.js';
import { NOISE } from '../../src/glsl.js';

const SIZES = ['50 m', '100 m', '300 m', '600 m', '1 km', '2 km', '5 km', '10 km', '25 km', '60 km'];
const YIELD = ['10 kt', '50 kt', '150 kt', '500 kt', '1 Mt', '5 Mt', '20 Mt', '50 Mt', '100 Mt', '500 Mt'];
const YIELD_MT = [0.01, 0.05, 0.15, 0.5, 1, 5, 20, 50, 100, 500];

export const WEAPONS = [
  { id: 'asteroid', name: 'Asteroida', icon: '☄️', hint: 'Stuknij w planetę. Rozmiar i prędkość decydują o kraterze, fali i pyle.',
    params: [{ k: 'size', label: 'Rozmiar', min: 1, max: 10, v: 5, fmt: (v) => SIZES[v - 1] }, { k: 'speed', label: 'Prędkość', min: 1, max: 10, v: 5, fmt: (v) => `${12 + v * 6} km/s` }, { k: 'angle', label: 'Kąt', min: 15, max: 90, step: 5, v: 55, fmt: (v) => `${v}°` }] },
  { id: 'meteors', name: 'Meteory', icon: '🌠', hint: 'Deszcz skał nad wybranym miejscem.',
    params: [{ k: 'count', label: 'Ilość', min: 5, max: 80, step: 5, v: 25, fmt: (v) => `${v}` }, { k: 'spread', label: 'Rozrzut', min: 1, max: 10, v: 4, fmt: (v) => `${v * 150} km` }, { k: 'size', label: 'Rozmiar', min: 1, max: 6, v: 2, fmt: (v) => SIZES[v - 1] }] },
  { id: 'nuke', name: 'Atom', icon: '☢️', hint: 'Głowice spadają z orbity. Każda daje błysk, grzyb i falę.',
    params: [{ k: 'yield', label: 'Moc', min: 1, max: 10, v: 5, fmt: (v) => YIELD[v - 1] }, { k: 'heads', label: 'Głowice', min: 1, max: 16, v: 1, fmt: (v) => `×${v}` }, { k: 'spread', label: 'Rozrzut', min: 1, max: 10, v: 3, fmt: (v) => `${v * 60} km` }] },
  { id: 'laser', name: 'Laser', icon: '🔴', hint: 'Trzymaj palec i tnij. Kanał przez ląd zaleje ocean.',
    params: [{ k: 'power', label: 'Szerokość', min: 1, max: 10, v: 5, fmt: (v) => `${30 + v * 13} km` }, { k: 'depth', label: 'Głębokość', min: 1, max: 10, v: 5, fmt: (v) => `${v * 300} m/s` }] },
  { id: 'quake', name: 'Trzęsienie', icon: '〰️', hint: 'Na lądzie burzy miasta, w oceanie wywołuje tsunami.',
    params: [{ k: 'mag', label: 'Siła', min: 1, max: 10, v: 6, fmt: (v) => `M ${(5 + v * 0.45).toFixed(1)}` }, { k: 'fault', label: 'Uskok', min: 1, max: 10, v: 5, fmt: (v) => `${v * 120} km` }] },
  { id: 'volcano', name: 'Wulkan', icon: '🌋', hint: 'Wypiętrza górę i wybucha. W oceanie tworzy nową wyspę.',
    params: [{ k: 'size', label: 'Wielkość', min: 1, max: 10, v: 5, fmt: (v) => `${(1.5 + v * 0.9).toFixed(1)} km` }, { k: 'dur', label: 'Erupcja', min: 5, max: 40, step: 5, v: 15, fmt: (v) => `${v} s` }] },
  { id: 'tsunami', name: 'Megafala', icon: '🌊', hint: 'Stuknij w ocean. Podnieś poziom morza, a fala sięgnie dalej.',
    params: [{ k: 'height', label: 'Wysokość', min: 1, max: 10, v: 6, fmt: (v) => `${v * 25} m` }] },
  { id: 'blackhole', name: 'Dziura', icon: '⚫', hint: 'Czarna dziura pożera teren i wciąga wszystko w pobliżu.',
    params: [{ k: 'mass', label: 'Masa', min: 1, max: 10, v: 4, fmt: (v) => `${v * 10}× Ziemia` }, { k: 'life', label: 'Czas', min: 4, max: 30, step: 2, v: 12, fmt: (v) => `${v} s` }] },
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
    const s = 0.05 + p.yield * 0.028, spread = p.spread * 0.005 * Math.sqrt(heads);
    for (let i = 0; i < heads; i++) {
      const a = (i / heads) * 6.28 + Math.random(), rr = heads === 1 ? 0 : spread * (0.4 + 0.6 * Math.random());
      const d = dir.clone().addScaledVector(t, Math.cos(a) * rr).addScaledVector(b, Math.sin(a) * rr).normalize();
      this.at(i * 0.22, () => this._launchRock(d, 0.01, 13, rand(70, 88), {
        kind: 'warhead', dist: 22,
        onHit: (dd) => this._detonateNuke(dd, s, YIELD_MT[p.yield - 1], heads),
      }));
    }
    if (heads > 1) g.pop(`☢ ${heads} głowic w drodze`, 'warn');
  }

  _detonateNuke(dir, s, mt, heads = 1) {
    const g = this.g, sf = this.surface(dir);
    const pos = sf.pos.clone().addScaledVector(sf.n, s * 0.35);
    g.fx.add.spawn(PT.FLASH, pos.x, pos.y, pos.z, 0, 0, 0, 0.3, s * 4, s * 7);
    g.fx.mushroom(pos, sf.n, s, 6 + s * 4);
    g.planet.stamp({ kind: 3, a: dir.toArray(), r: (s * 2.6) / R, heat: 0.35, scorch: 1 });
    if (s > 0.25) g.planet.stamp({ kind: 0, a: dir.toArray(), r: (s * 0.5) / R, depth: s * 0.08, heat: 0.8, scorch: 1 });
    g.planet.ripple(dir, { glow: 1.4, speed: 3 + s * 4 });
    g.planet.ripple(dir, { land: 0.003 + s * 0.01, ocean: sf.ocean ? s * 0.06 : 0, speed: 2.8 });
    g.planet.flash(pos, 3 + s * 12);
    const res = g.cities.destroy(dir, (s * 1.8) / R, { outer: 2.4 });
    g.report(res.fallen);
    g.addEnergy(mt);
    g.addDust(s * 0.01);
    g.flash((Math.min(0.45, s * 1.1) / Math.sqrt(heads)) * g.visible(pos));
    g.shake(0.15 + s * 0.5, pos);
    g.sfx.boom(Math.min(3, 0.6 + s * 4));
    g.sfx.rumble(3 + s * 6, 0.5, 0.2);
    g.buzz([120, 60, 220]);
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
    if (this.bh) this._bhEnd();
    const rs = 0.035 + p.mass * 0.012;
    const pos = sf.pos.clone().addScaledVector(sf.n, 0.35 + rs * 3);
    this.bh = { pos, n: sf.n.clone(), dir: dir.clone(), rs, m: 0.25 + p.mass * 0.18, life: p.life, age: 0, tick: 0 };
    g.fx.bh = { x: pos.x, y: pos.y, z: pos.z, m: this.bh.m, rs: rs * 1.2 };
    this.hole.visible = true; this.hole.position.copy(pos); this.hole.scale.setScalar(rs);
    this.disk.visible = true; this.disk.position.copy(pos);
    this.disk.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), sf.n.clone().applyAxisAngle(basis(sf.n)[0], 0.35));
    this.disk.scale.setScalar(rs * 4.5);
    g.sfx.rumble(p.life, 0.5);
    g.pop('⚫ Czarna dziura', 'warn');
  }

  _bhUpdate(dt) {
    const bh = this.bh, g = this.g;
    if (!bh) return;
    bh.age += dt;
    const k = bh.age / bh.life;
    this.diskU.uA.value = Math.min(1, bh.age * 2) * (k > 0.9 ? (1 - k) * 10 : 1);
    this.diskU.uTime.value = g.time;
    const [t, b] = basis(bh.n);
    const q = V(), v = V();
    for (let i = 0; i < 6; i++) {
      const a = Math.random() * 6.28, rr = rand(0.3, 1.2) * (0.4 + bh.m * 0.6);
      q.copy(bh.pos).addScaledVector(t, Math.cos(a) * rr).addScaledVector(b, Math.sin(a) * rr).addScaledVector(bh.n, -rand(0.2, 0.5));
      v.copy(t).multiplyScalar(-Math.sin(a) * 0.9).addScaledVector(b, Math.cos(a) * 0.9);
      g.fx.p(Math.random() < 0.6 ? PT.DUST : PT.SPARK, q, v, rand(1, 3), 0.04, 0.02);
    }
    bh.tick += dt;
    if (bh.tick > 0.25) {
      bh.tick = 0;
      const r = (0.012 + bh.m * 0.01) * (0.6 + k);
      g.planet.stamp({ kind: 0, a: bh.dir.toArray(), r, depth: 0.012 * bh.m, heat: 0.3, scorch: 0.8, rim: 0 });
      const res = g.cities.destroy(bh.dir, r * 1.5, { outer: 1.5, burn: false });
      g.report(res.fallen);
      g.addEnergy(bh.m * 50);
    }
    if (k >= 1) this._bhEnd(true);
  }

  _bhEnd(boom) {
    const bh = this.bh, g = this.g;
    if (!bh) return;
    if (boom) {
      g.fx.explosion(bh.pos, bh.n, 0.3 + bh.m * 0.2, { ground: false });
      g.planet.ripple(bh.dir, { glow: 1.2, speed: 5 });
      g.flash(0.35 * g.visible(bh.pos)); g.sfx.boom(1.5);
      g.pop('Wyparowała ✨', 'warn');
    }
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
        if (c.dead) return;
        const dd = Math.acos(Math.min(1, c.x * d.x + c.y * d.y + c.z * d.z)) * R;
        this.at(dd / 2.5, () => { if (g.cities.destroyCity(ci, true)) g.report([c]); });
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
  }
}
