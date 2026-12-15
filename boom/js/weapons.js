import * as THREE from 'three';
import { BASE } from './gen.js';

export const WEAPONS = [
  { id: 'bomb', name: 'Bomba', icon: '💣', hint: 'Stuknij, żeby zrzucić bombę. Przytrzymaj i przesuń, żeby celować.', uses: ['power', 'alt', 'count'] },
  { id: 'cluster', name: 'Kaseta', icon: '🎆', hint: 'Kaseta otwiera się w powietrzu i sypie mini-bombami.', uses: ['power', 'alt', 'count'] },
  { id: 'laser', name: 'Laser', icon: '⚡', hint: 'Trzymaj palec i tnij. Przetnij wieżowiec w połowie!', uses: ['power'] },
  { id: 'quake', name: 'Wstrząs', icon: '〰️', hint: 'Stuknij — fala sejsmiczna przewraca wysokie budynki.', uses: ['power', 'count'] },
  { id: 'nuke', name: 'Atom', icon: '☢️', hint: 'Wybuch w powietrzu. Wysokość = wysokość detonacji.', uses: ['power', 'alt'] },
];

export const KG = [50, 100, 250, 500, 1000, 1500, 2000, 3000, 5000, 10000];
export const KT = [1, 5, 10, 20, 50, 100, 300, 500, 1000, 5000];

const GRAV = 9;
// vibrate only after a real tap (browsers block it otherwise)
const buzz = (p) => { if (navigator.userActivation?.hasBeenActive !== false) navigator.vibrate?.(p); };
const SAT = new THREE.Vector3(0.12, 1, -0.08).normalize();
const DIRT = new THREE.Color(0x3a2a1c);
const rand = (a, b) => a + Math.random() * (b - a);

function bombMesh(body, accent, scale) {
  const g = new THREE.Group();
  const mBody = new THREE.MeshStandardMaterial({ color: body, metalness: 0.6, roughness: 0.35 });
  const mAcc = new THREE.MeshStandardMaterial({ color: accent, emissive: accent, emissiveIntensity: 1.5 });
  const shell = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.16, 4, 12), mBody);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.025, 12), mAcc);
  band.position.y = -0.04;
  const fin1 = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.07, 0.008), mBody);
  fin1.position.y = 0.12;
  const fin2 = fin1.clone(); fin2.rotation.y = Math.PI / 2;
  g.add(shell, band, fin1, fin2);
  g.scale.setScalar(scale);
  g.visible = false;
  return g;
}

export class Arsenal {
  constructor(game) {
    this.g = game;
    this.bombs = [];
    this.events = [];
    this.pool = { bomb: [], bomblet: [], canister: [], nuke: [] };
    this.laserOn = false; this.laserNdc = new THREE.Vector2(); this.laserTick = 0; this.laserRip = 0;
    this.hit = new THREE.Vector3(); this.from = new THREE.Vector3();
    this.up = new THREE.Vector3(0, 1, 0); this.vdir = new THREE.Vector3();
  }

  _mesh(kind) {
    const free = this.pool[kind].find((m) => !m.visible);
    if (free) return free;
    const m = kind === 'nuke' ? bombMesh(0xd8c24a, 0xff2200, 2.6)
      : kind === 'canister' ? bombMesh(0x6e7a6a, 0x44ff88, 1.6)
      : kind === 'bomblet' ? bombMesh(0x9a9a90, 0xffaa00, 0.55)
      : bombMesh(0x3d4a3c, 0xff3344, 1);
    this.g.scene.add(m);
    this.pool[kind].push(m);
    return m;
  }

  at(t, fn) { this.events.push({ t: this.g.time + t, fn }); }

  // ------------------------------------------------------------ firing
  fire(weapon, point, p) {
    const fn = { bomb: this.dropBombs, cluster: this.dropCluster, quake: this.quake, nuke: this.dropNuke }[weapon];
    if (fn) fn.call(this, point, p);
  }

  _spawnBomb(kind, x, z, H, power, extra = {}) {
    const city = this.g.city;
    const top = city.surfaceAt(x, z);
    const b = { kind, x, y: Math.max(top, BASE) + H, z, vx: extra.vx || 0, vy: extra.vy || 0, vz: extra.vz || 0, power, mesh: this._mesh(kind), ...extra };
    b.mesh.visible = true;
    b.mesh.position.set(b.x, b.y, b.z);
    if (kind !== 'bomblet') {
      const fall = Math.sqrt((2 * H) / GRAV);
      b.whistle = this.g.sfx.whistle(Math.max(0.3, fall - 0.05));
      b.ret = this.g.fx.reticle(x, top, z, kind === 'nuke' ? 0.9 : 0.12 + power * 0.025);
    }
    this.bombs.push(b);
    return b;
  }

  dropBombs(pt, { power, alt, count }) {
    const H = 2 + (alt / 3000) * 15;
    const spread = 0.26 * (1 + power * 0.05) * (1 + alt / 6000), scatter = (alt / 3000) * 0.45;
    for (let i = 0; i < count; i++) {
      const r = count === 1 ? 0 : spread * Math.sqrt(i + 0.5) * 1.4, a = i * 2.39996;
      const x = pt.x + Math.cos(a) * r + rand(-scatter, scatter), z = pt.z + Math.sin(a) * r + rand(-scatter, scatter);
      this.at(i * 0.085, () => this._spawnBomb('bomb', x, z, H, power));
    }
  }

  dropCluster(pt, { power, alt, count }) {
    const H = 2.5 + (alt / 3000) * 14;
    const b = this._spawnBomb('canister', pt.x, pt.z, H, power, { n: count * 4 });
    b.openY = this.g.city.surfaceAt(pt.x, pt.z) + Math.max(1.3, Math.min(H * 0.5, 4));
  }

  dropNuke(pt, { power, alt }) {
    const b = this._spawnBomb('nuke', pt.x, pt.z, 16, power, { vy: -9 });
    b.burstY = BASE + 0.25 + (alt / 3000) * 3.5;
    this.g.pop('☢ Atom w drodze…', 'warn');
  }

  // ------------------------------------------------------------ detonations
  detonate(x, y, z, power, { R, crater = true, fires = true, quiet = false } = {}) {
    const { city, fx, debris, sfx } = this.g;
    const gy = city.groundAt(x, z), low = y - gy < R * 1.1;
    fx.explosion(x, y, z, R, power, { ground: low });
    const touched = city.blast(x, y, z, R, power, 0.7);
    if (crater && low) {
      for (const b of city.crater(x, z, R * 0.85, (0.08 + power * 0.045) * (1 - (y - gy) / (R * 1.2)), 1)) touched.add(b);
      const n = 3 + Math.round(power * 0.8);
      for (let i = 0; i < n; i++) {
        const a = Math.random() * 6.283, s = rand(0.5, 1.5) * (1 + power * 0.15);
        debris.spawn(x + Math.cos(a) * R * 0.3, gy + 0.1, z + Math.sin(a) * R * 0.3, Math.cos(a) * s, rand(2.5, 4) + power * 0.35, Math.sin(a) * s, DIRT, 0.7, 0.85);
      }
    }
    city.settle(touched);
    debris.impulse(x, y, z, R * 2.6, 1.2 + power * 0.45);
    city.addRipple(x, z, 0.1 + power * 0.032);
    this.g.shake(0.12 + power * 0.035, x, z);
    if (!quiet) {
      sfx.boom(0.2 + power * 0.09);
      if (touched.size) sfx.crumble(Math.min(1, touched.size * 0.2));
      buzz(Math.round(25 + power * 12));
    }
    if (fires && low) this._fireSite(x, gy, z, R, 3 + power * 0.5);
  }

  // Burning crater: fire + smoke column for a while
  _fireSite(x, y, z, R, dur) {
    const fx = this.g.fx;
    if (fx.emitters.length > 14) fx.emitters.shift();
    let acc = 0, sacc = 0;
    fx.emit(dur, (k, dt) => {
      acc += dt * 26 * (1 - k); sacc += dt * 7 * (1 - k * 0.6);
      while (acc > 1) {
        acc--;
        const a = Math.random() * 6.283, r = Math.random() * R * 0.55;
        fx.fire(x + Math.cos(a) * r, y + 0.05, z + Math.sin(a) * r, rand(-0.1, 0.1), rand(0.4, 1.1), rand(-0.1, 0.1), rand(0.5, 1.0), R * 0.25, R * 0.45);
      }
      while (sacc > 1) {
        sacc--;
        fx.smokeP(x + rand(-R, R) * 0.3, y + 0.3, z + rand(-R, R) * 0.3, rand(-0.1, 0.1) + 0.12, rand(0.5, 0.9), rand(-0.1, 0.1), rand(4, 6), R * 0.5, R * 2.4);
      }
    });
  }

  quake(pt, { power, count }) {
    const { city, fx, sfx } = this.g;
    const amp = 0.55 + power * 0.12, R = 4 + power * 1.3;
    const waves = Math.max(1, Math.min(4, Math.ceil(count / 3)));
    for (let i = 0; i < waves + 2; i++) city.addRipple(pt.x, pt.z, amp * (1 - i * 0.18), i * 0.42);
    sfx.rumble(3.5 + power * 0.4, Math.min(1, 0.45 + power * 0.06));
    this.g.quakeShake(3 + power * 0.2, 0.06 + power * 0.018);
    this.at(0.5, () => city.shakeGround(pt.x, pt.z, R, 0.015 + power * 0.01));
    const evs = city.wave(pt.x, pt.z, 0, R, (d, tall) => Math.min(0.95, Math.max(0, (power * 0.07 + tall * 0.75 - 0.25) * Math.exp(-d / (2 + power * 0.7)) * 1.3)), 0.8, this.g.time);
    for (const e of evs) this.events.push({ t: e.t, fn: () => this._fallBuilding(e.bi, e.push) });
    // dust kicked up by the travelling wave
    fx.emit(R / 6, (k) => {
      const r = k * R;
      for (let i = 0; i < 4; i++) {
        const a = Math.random() * 6.283;
        fx.dustP(pt.x + Math.cos(a) * r, BASE + 0.1, pt.z + Math.sin(a) * r, Math.cos(a) * 0.8, 0.3, Math.sin(a) * 0.8, 1.6, 0.2, 0.7);
      }
    });
    fx.ring(pt.x, BASE + 0.15, pt.z, R, R / 6, 0xb08a60);
    this.g.pop(`Wstrząs M ${(4 + power * 0.5).toFixed(1)}`, 'warn');
    buzz([80, 40, 120, 40, 200]);
  }

  _fallBuilding(bi, push) {
    const { city, sfx, debris } = this.g;
    const b = city.buildings[bi];
    if (!b || b.alive <= 0) return;
    city.collapse(bi, push);
    debris.impulse(b.cx, BASE, b.cz, 0.8, 0.6);
    if (Math.random() < 0.5) sfx.crumble(Math.min(1, b.h / 20));
  }

  nukeDetonate(x, y, z, power) {
    const { city, fx, debris, sfx } = this.g;
    const R = 0.7 + power * 0.18;
    const gy = city.groundAt(x, z), low = y - gy < R;
    this.g.flash(1);
    this.g.slowmo(1.4);
    fx.fireball(x, y, z, R * 1.15, 7.5, 3.2 + power * 0.25);
    fx.domeBlast(x, gy, z, R * 6.5, 1.7);
    fx.ring(x, BASE + 0.15, z, R * 7, 2.6, 0xfff0d0);
    fx.light(x, y + 1, z, 180, 1.8, 0xffe2b8);
    fx.light(x, y + 3, z, 60, 0.7, 0xff6a20);
    fx.add.spawn(5, x, y, z, 0, 0, 0, 0.35, R * 6, R * 9);
    const touched = city.blast(x, y, z, R, 9, 1);
    if (low) for (const b of city.crater(x, z, R * 0.9, 0.45 + power * 0.05, 1)) touched.add(b);
    city.settle(touched);
    city.scorchAll(x, z, R * 4.5, 1);
    city.addRipple(x, z, 1.5 + power * 0.1);
    city.addRipple(x, z, 0.9 + power * 0.06, 0.5);
    debris.impulse(x, y, z, R * 6, 7);
    const evs = city.wave(x, z, 0, R * 3.8, (d, tall) => Math.min(1, Math.max(0, 1.15 - (d - R) / (R * 2.6)) + tall * 0.12), 2.4, this.g.time);
    for (const e of evs) this.events.push({ t: e.t, fn: () => this._fallBuilding(e.bi, e.push) });
    this.g.blackout(5.5);
    sfx.boom(3); sfx.rumble(9, 0.95, 0.15);
    this.g.quakeShake(4, 0.35);
    buzz([400, 100, 300, 100, 600]);
    // mushroom cloud: stem + rolling cap + base surge
    const fb = fx.fireballs.find((f) => f.on && f.life === 7.5);
    fx.emit(7.5, (k, dt) => {
      const capY = fb && fb.on ? fb.m.position.y : y + 3 * k;
      const capR = R * (0.7 + k * 0.9);
      for (let i = 0; i < 3; i++) {
        const h = Math.random() * (capY - gy);
        fx.smokeP(x + rand(-0.25, 0.25) * R * 0.5, gy + h, z + rand(-0.25, 0.25) * R * 0.5, rand(-0.1, 0.1), 1.2 + k, rand(-0.1, 0.1), rand(2.5, 4), R * 0.35, R * 0.8, 0.9);
      }
      for (let i = 0; i < 5; i++) {
        const a = Math.random() * 6.283, rr = capR * rand(0.6, 1.1);
        const fire = k < 0.35 && Math.random() < 0.6;
        const px = x + Math.cos(a) * rr, pz = z + Math.sin(a) * rr, py = capY + rand(-0.4, 0.4) * R * 0.5;
        if (fire) fx.fire(px, py, pz, Math.cos(a) * 0.3, rand(-0.2, 0.4), Math.sin(a) * 0.3, rand(0.8, 1.6), R * 0.4, R * 0.9);
        else fx.smokeP(px, py, pz, Math.cos(a) * 0.35, rand(0.0, 0.5), Math.sin(a) * 0.35, rand(3, 5), R * 0.6, R * 1.4, 0.4 + Math.random() * 0.4);
      }
      if (k < 0.4) {
        const r = (k / 0.4) * R * 6;
        for (let i = 0; i < 3; i++) {
          const a = Math.random() * 6.283;
          fx.dustP(x + Math.cos(a) * r, BASE + 0.15, z + Math.sin(a) * r, Math.cos(a) * 2.5, 0.35, Math.sin(a) * 2.5, rand(2, 3.5), 0.5, 1.4);
        }
      }
    });
    this._fireSite(x, gy, z, R * 1.4, 12);
    this.g.pop('☢ ARMAGEDON', 'nuke');
  }

  // ------------------------------------------------------------ laser
  laserDown(ndc) {
    this.laserOn = true; this.laserNdc.copy(ndc);
    this.laserSnd?.stop(); this.laserSnd = this.g.sfx.laser();
  }
  laserMove(ndc) { this.laserNdc.copy(ndc); }
  laserUp() {
    this.laserOn = false; this.laserSnd?.stop(); this.laserSnd = null;
  }

  _updateLaser(dt, power) {
    const { city, fx } = this.g;
    const beamU = fx.beamU;
    if (!this.laserOn) {
      beamU.uOn.value = Math.max(0, beamU.uOn.value - dt * 8);
      fx.beam.visible = beamU.uOn.value > 0;
      fx.laserLight.intensity = 0;
      return;
    }
    const hit = city.raycast(this.g.ray(this.laserNdc), this.hit);
    if (!hit) { beamU.uOn.value = 0; fx.beam.visible = false; fx.laserLight.intensity = 0; return; }
    beamU.uOn.value = Math.min(1, beamU.uOn.value + dt * 12);
    fx.beam.visible = true;
    this.from.copy(hit).addScaledVector(SAT, 40);
    const width = 0.04 + power * 0.012;
    fx.setBeam(this.from, hit, width * (0.85 + Math.random() * 0.3));
    fx.laserLight.position.set(hit.x, hit.y + 0.25, hit.z);
    fx.laserLight.intensity = 6 + power * 1.5 + Math.random() * 3;
    for (let i = 0; i < 3 + power; i++) {
      const a = Math.random() * 6.283, s = rand(1, 3.5);
      fx.laserSpark(hit.x, hit.y + 0.02, hit.z, Math.cos(a) * s, rand(1, 4), Math.sin(a) * s, rand(0.3, 0.7), 0.05, 0.02);
    }
    fx.add.spawn(5, hit.x, hit.y + 0.05, hit.z, 0, 0, 0, 0.06, 0.4 + power * 0.06, 0.6 + power * 0.08);
    if (Math.random() < 0.5) fx.smokeP(hit.x, hit.y + 0.1, hit.z, rand(-0.1, 0.1), rand(0.4, 0.8), rand(-0.1, 0.1), rand(1.5, 2.5), 0.15, 0.6);
    this.laserTick += dt;
    if (this.laserTick > 1 / 30) {
      this.laserTick = 0;
      const R = 0.1 + power * 0.028;
      const touched = city.blast(hit.x, hit.y, hit.z, R, 0.6, 1);
      if (hit.y - city.groundAt(hit.x, hit.z) < 0.08) for (const b of city.crater(hit.x, hit.z, R * 1.3, 0.025 + power * 0.004, 1)) touched.add(b);
      if (touched.size) { city.settle(touched); this.g.shake(0.03, hit.x, hit.z); }
    }
    this.laserRip += dt;
    if (this.laserRip > 0.3) { this.laserRip = 0; city.addRipple(hit.x, hit.z, 0.06 + power * 0.01); }
  }

  // ------------------------------------------------------------ per frame
  update(dt, params) {
    const { city, fx } = this.g;
    const now = this.g.time;
    for (let i = this.events.length - 1; i >= 0; i--) {
      if (this.events[i].t <= now) { const e = this.events[i]; this.events.splice(i, 1); e.fn(); }
    }
    for (let i = this.bombs.length - 1; i >= 0; i--) {
      const b = this.bombs[i];
      b.vy -= GRAV * dt;
      b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
      b.mesh.position.set(b.x, b.y, b.z);
      this.vdir.set(b.vx, b.vy, b.vz).normalize().negate();
      b.mesh.quaternion.setFromUnitVectors(this.up, this.vdir);
      if (Math.random() < (b.kind === 'nuke' ? 1 : 0.5)) {
        const s = b.kind === 'nuke' ? 0.35 : 0.1;
        fx.smokeP(b.x, b.y + 0.15, b.z, 0, 0.1, 0, b.kind === 'nuke' ? 1.6 : 0.8, s * 0.5, s, 0.8);
      }
      const surf = city.surfaceAt(b.x, b.z);
      let boom = false;
      if (b.kind === 'canister' && b.y <= b.openY) {
        fx.explosion(b.x, b.y, b.z, 0.25, 1, { ground: false });
        this.g.sfx.pop();
        for (let k = 0; k < b.n; k++) {
          const a = Math.random() * 6.283, s = rand(0.4, 1.6) * (0.7 + b.power * 0.06);
          const c = this._spawnBomb('bomblet', b.x, b.z, 0, b.power, { vx: Math.cos(a) * s + b.vx, vy: rand(-1, 1.5) + b.vy * 0.4, vz: Math.sin(a) * s + b.vz });
          c.y = b.y; c.mesh.position.y = b.y;
        }
        boom = true;
      } else if (b.kind === 'nuke' && b.y <= b.burstY) {
        this.nukeDetonate(b.x, b.y, b.z, b.power);
        boom = true;
      } else if (b.y <= surf) {
        if (b.kind === 'bomblet') this.detonate(b.x, surf, b.z, b.power * 0.4, { R: 0.18 + b.power * 0.05, fires: Math.random() < 0.3, quiet: Math.random() < 0.6 });
        else if (b.kind === 'nuke') this.nukeDetonate(b.x, surf, b.z, b.power);
        else {
          const speedBonus = 1 + Math.min(1, -b.vy / 18) * 0.25;
          this.detonate(b.x, surf, b.z, b.power * speedBonus, { R: 0.34 + b.power * 0.13 });
        }
        if (b.kind === 'bomblet' && Math.random() < 0.4) this.g.sfx.boom(0.12 + b.power * 0.03, Math.random() * 0.05);
        boom = true;
      }
      if (boom || b.y < -5) {
        b.whistle?.stop(); fx.freeReticle(b.ret);
        b.mesh.visible = false;
        this.bombs.splice(i, 1);
      }
    }
    this._updateLaser(dt, params.power);
  }

  clear() {
    for (const b of this.bombs) { b.whistle?.stop(); this.g.fx.freeReticle(b.ret); b.mesh.visible = false; }
    this.bombs.length = 0; this.events.length = 0;
    this.laserUp();
  }
}
