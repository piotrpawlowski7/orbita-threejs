import * as THREE from 'three';
import { R } from './world.js';
import { PT } from './fx.js';

// The whole planet as ~2000 instanced rocks: crust on the outside, glowing mantle inside.
const N = 2000;

export class Shatter {
  constructor(g) {
    this.g = g;
    const geo = new THREE.IcosahedronGeometry(1, 0);
    this.glow = new Float32Array(N);
    geo.setAttribute('aGlow', new THREE.InstancedBufferAttribute(this.glow, 1));
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, flatShading: true });
    this.heatU = { value: 1 };
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uHeat = this.heatU;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aGlow; varying float vGlow;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = aGlow;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uHeat; varying float vGlow;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.5, 0.42, 0.08) * vGlow * uHeat;');
    };
    this.mesh = new THREE.InstancedMesh(geo, mat, N);
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    g.scene.add(this.mesh);
    this.home = new Float32Array(N * 3); this.pos = new Float32Array(N * 3); this.vel = new Float32Array(N * 3);
    this.size = new Float32Array(N); this.axis = new Float32Array(N * 3); this.spin = new Float32Array(N); this.ang = new Float32Array(N);
    this.from = new Float32Array(N * 3);
    this.eaten = new Uint8Array(N);
    this.state = 'idle'; this.t = 0;
    this.m = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.v = new THREE.Vector3(); this.s = new THREE.Vector3(); this.ax = new THREE.Vector3();
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 96), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 1.6, 0.8), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    this.ring.visible = false; this.ring.renderOrder = 8;
    g.scene.add(this.ring);
  }

  _layout() {
    const w = this.g.world, col = new THREE.Color();
    const ga = Math.PI * (3 - Math.sqrt(5));
    const sea = this.g.planet.uni.uSea.value;
    const shells = [[0.97, 900, 0.62], [0.82, 520, 0.75], [0.62, 330, 0.95], [0.38, 180, 1.2], [0.12, 70, 1.4]];
    let i = 0;
    for (const [rf, n, sz] of shells) {
      for (let k = 0; k < n && i < N; k++, i++) {
        const y = 1 - ((k + 0.5) / n) * 2, rr = Math.sqrt(1 - y * y), th = k * ga + rf * 10;
        const dx = Math.cos(th) * rr, dz = Math.sin(th) * rr;
        const r = R * rf;
        this.home[i * 3] = dx * r; this.home[i * 3 + 1] = y * r; this.home[i * 3 + 2] = dz * r;
        this.size[i] = (R * sz * Math.sqrt(4 / n)) * (0.75 + Math.random() * 0.5);
        if (rf > 0.9) {
          const h = w.heightAt(dx, y, dz);
          if (h < sea) col.setRGB(0.05, 0.12, 0.2);
          else if (Math.abs(y) > 0.82) col.setRGB(0.8, 0.82, 0.86);
          else col.setRGB(0.2 + h, 0.28 + h * 0.3, 0.12);
          this.glow[i] = 0.05;
        } else {
          const k2 = 1 - rf;
          col.setRGB(0.15 + k2 * 0.2, 0.08, 0.05);
          this.glow[i] = 0.25 + k2 * 1.2;
        }
        this.mesh.setColorAt(i, col);
        this.ax.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
        this.axis[i * 3] = this.ax.x; this.axis[i * 3 + 1] = this.ax.y; this.axis[i * 3 + 2] = this.ax.z;
        this.ang[i] = Math.random() * 6.28;
      }
    }
    this.n = i;
    this.mesh.count = i;
    this.mesh.instanceColor.needsUpdate = true;
    this.mesh.geometry.attributes.aGlow.needsUpdate = true;
  }

  explode(power) {
    const g = this.g;
    if (this.state !== 'idle') return;
    this.state = 'charge'; this.t = 0; this.power = power;
    g.pop('💥 Planeta pęka…', 'warn');
    g.sfx.rumble(2.5, 0.9);
    g.quakeShake(1.8, 0.25);
    g.shattered = true;
    for (let i = 0; i < 4; i++) g.planet.ripple(new THREE.Vector3().randomDirection(), { land: 0.06, glow: 1.2, speed: 4, delay: i * 0.3 });
  }

  _burst() {
    const g = this.g, P = this.power;
    this._layout();
    for (let i = 0; i < this.n; i++) {
      const hx = this.home[i * 3], hy = this.home[i * 3 + 1], hz = this.home[i * 3 + 2], r = Math.hypot(hx, hy, hz) || 1;
      const sp = (1.2 + P * 0.7) * (0.5 + (r / R) * 0.9) * (0.6 + Math.random() * 0.8);
      this.pos[i * 3] = hx; this.pos[i * 3 + 1] = hy; this.pos[i * 3 + 2] = hz;
      this.vel[i * 3] = (hx / r) * sp + (Math.random() - 0.5) * 0.6; this.vel[i * 3 + 1] = (hy / r) * sp + (Math.random() - 0.5) * 0.6; this.vel[i * 3 + 2] = (hz / r) * sp + (Math.random() - 0.5) * 0.6;
      this.spin[i] = (Math.random() - 0.5) * 3;
    }
    g.setPlanetVisible(false);
    this.mesh.visible = true;
    this.heatU.value = 1.1;
    const cam = g.camera.position.clone().normalize();
    this.ring.visible = true; this.ring.position.set(0, 0, 0); this.ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), cam); this.ring.scale.setScalar(R);
    this.ring.material.opacity = 1;
    g.fx.fireball(new THREE.Vector3(), cam, R * 1.15, 2.2, 0, 1);
    const v = new THREE.Vector3();
    for (let i = 0; i < 600; i++) {
      v.randomDirection();
      const p = v.clone().multiplyScalar(R * Math.random());
      g.fx.p(i % 3 ? PT.EMBER : PT.FIRE, p, v.multiplyScalar(2 + Math.random() * 6 * (0.5 + P * 0.1)), 2 + Math.random() * 4, i % 3 ? 0.08 : 0.6, i % 3 ? 0.03 : 1.3);
    }
    g.flash(0.8); g.slowmo(2);
    g.sfx.boom(3); g.sfx.boom(2.5, 0.25); g.sfx.rumble(10, 1);
    g.shake(2.2, new THREE.Vector3());
    g.addEnergy(2.5e17 * P);
    g.cities.list.forEach((c, ci) => { g.cities.destroyCity(ci, false); c.cas = 1; });
    g.report(g.cities.list.filter((c) => c.dead && !c.reported));
    g.pop('💥 ROZSADZONA', 'nuke');
    g.buzz([600, 100, 900]);
    this.state = 'flying'; this.t = 0;
  }

  repair() {
    if (this.state === 'consume' || this.state === 'gone') {
      for (let i = 0; i < this.n; i++) if (this.eaten[i]) { this.pos[i * 3] = this.center.x; this.pos[i * 3 + 1] = this.center.y; this.pos[i * 3 + 2] = this.center.z; }
      this.eaten.fill(0);
      this.mesh.visible = true;
    }
    if (this.state === 'flying' || this.state === 'consume' || this.state === 'gone') {
      this.state = 'return'; this.t = 0;
      this.from.set(this.pos);
      this.g.sfx.rumble(3, 0.5);
      return true;
    }
    if (this.state === 'charge') { this.state = 'idle'; this.g.shattered = false; return false; }
    return false;
  }

  // Tidal disruption: the planet breaks up and spirals into a black hole at `center`.
  consume(center, pull, axis) {
    const g = this.g;
    if (this.state !== 'idle') return;
    this._layout();
    this.center = center.clone(); this.pull = pull; this.swirl = axis.clone().normalize();
    this.eaten.fill(0); this.eatenN = 0;
    for (let i = 0; i < this.n; i++) {
      const k = i * 3;
      this.pos[k] = this.home[k]; this.pos[k + 1] = this.home[k + 1]; this.pos[k + 2] = this.home[k + 2];
      this.vel[k] = this.vel[k + 1] = this.vel[k + 2] = 0;
    }
    g.setPlanetVisible(false);
    g.shattered = true;
    this.mesh.visible = true;
    this.heatU.value = 0.9;
    g.cities.list.forEach((c, ci) => { g.cities.destroyCity(ci, false); c.cas = 1; });
    g.report(g.cities.list.filter((c) => c.dead && !c.reported));
    this.state = 'consume'; this.t = 0;
  }

  update(dt) {
    const g = this.g;
    if (this.state === 'idle' || this.state === 'gone') return;
    this.t += dt;
    if (this.state === 'charge') {
      g.magma(Math.min(1, this.t / 1.6));
      if (this.t > 1.8) this._burst();
      return;
    }
    if (this.ring.visible) {
      const k = this.t / 2.5;
      this.ring.scale.setScalar(R * (1 + k * 6));
      this.ring.material.opacity = Math.max(0, 1 - k);
      if (k >= 1) this.ring.visible = false;
    }
    let ret = 0;
    if (this.state === 'return') {
      ret = Math.min(1, this.t / 2.6);
      if (ret >= 1) { this._done(); return; }
    }
    this.heatU.value = this.state === 'return' ? 0.3 + ret * 0.9 : Math.max(0.2, 1.1 * Math.exp(-this.t * 0.18));
    const e = ret * ret * (3 - 2 * ret);
    for (let i = 0; i < this.n; i++) {
      const k = i * 3;
      if (this.state === 'flying') {
        const damp = Math.exp(-dt * 0.06);
        this.vel[k] *= damp; this.vel[k + 1] *= damp; this.vel[k + 2] *= damp;
        if (g.fx.bh) {
          const bh = g.fx.bh, dx = bh.x - this.pos[k], dy = bh.y - this.pos[k + 1], dz = bh.z - this.pos[k + 2], d2 = dx * dx + dy * dy + dz * dz + 0.1, d = Math.sqrt(d2);
          const f = (bh.m * 2) / d2;
          this.vel[k] += (dx / d) * f * dt; this.vel[k + 1] += (dy / d) * f * dt; this.vel[k + 2] += (dz / d) * f * dt;
        }
        this.pos[k] += this.vel[k] * dt; this.pos[k + 1] += this.vel[k + 1] * dt; this.pos[k + 2] += this.vel[k + 2] * dt;
        this.ang[i] += this.spin[i] * dt;
      } else if (this.state === 'consume') {
        if (this.eaten[i]) { this.mesh.setMatrixAt(i, this.m.makeScale(0, 0, 0)); continue; }
        const dx = this.center.x - this.pos[k], dy = this.center.y - this.pos[k + 1], dz = this.center.z - this.pos[k + 2];
        const d2 = dx * dx + dy * dy + dz * dz, d = Math.sqrt(d2) || 1e-3;
        const a = this.pull / (d2 + 3);
        this.ax.set(dx / d, dy / d, dz / d);
        // swirl around the disk axis so the stream winds into an accretion disk
        this.v.copy(this.swirl).cross(this.ax);
        this.vel[k] += (this.ax.x + this.v.x * 0.45) * a * dt;
        this.vel[k + 1] += (this.ax.y + this.v.y * 0.45) * a * dt;
        this.vel[k + 2] += (this.ax.z + this.v.z * 0.45) * a * dt;
        // friction in the debris stream lets matter lose angular momentum and spiral in
        let fr = Math.exp(-dt * 0.9);
        const sp = Math.hypot(this.vel[k], this.vel[k + 1], this.vel[k + 2]);
        if (sp * fr > 30) fr = 30 / sp; // keep the stream readable (and stop tunnelling past the hole)
        this.vel[k] *= fr; this.vel[k + 1] *= fr; this.vel[k + 2] *= fr;
        this.pos[k] += this.vel[k] * dt; this.pos[k + 1] += this.vel[k + 1] * dt; this.pos[k + 2] += this.vel[k + 2] * dt;
        if (d < 0.6 + this.size[i] + sp * fr * dt * 1.5) { this.eaten[i] = 1; this.eatenN++; continue; }
        // spaghettification: stretched along the pull
        const st = Math.min(7, 1 + (this.pull * 0.25) / (d2 * 0.3 + 0.4));
        this.q.setFromUnitVectors(this.up || (this.up = new THREE.Vector3(0, 1, 0)), this.ax);
        this.v.set(this.pos[k], this.pos[k + 1], this.pos[k + 2]);
        this.s.set(this.size[i] / Math.sqrt(st), this.size[i] * st, this.size[i] / Math.sqrt(st));
        this.mesh.setMatrixAt(i, this.m.compose(this.v, this.q, this.s));
        continue;
      } else {
        this.pos[k] = this.from[k] + (this.home[k] - this.from[k]) * e;
        this.pos[k + 1] = this.from[k + 1] + (this.home[k + 1] - this.from[k + 1]) * e;
        this.pos[k + 2] = this.from[k + 2] + (this.home[k + 2] - this.from[k + 2]) * e;
      }
      this.ax.set(this.axis[k], this.axis[k + 1], this.axis[k + 2]);
      this.q.setFromAxisAngle(this.ax, this.ang[i] * (1 - e));
      this.v.set(this.pos[k], this.pos[k + 1], this.pos[k + 2]);
      this.s.setScalar(this.size[i]);
      this.mesh.setMatrixAt(i, this.m.compose(this.v, this.q, this.s));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.state === 'consume' && (this.eatenN >= this.n - 2 || this.t > 40)) {
      this.state = 'gone';
      this.mesh.visible = false;
      g.pop('🕳️ Planeta pochłonięta', 'nuke');
      g.toast('Zostały tylko dysk akrecyjny i dżety · ⟲ Napraw');
    }
  }

  get consumedFrac() { return this.state === 'consume' ? this.eatenN / this.n : this.state === 'gone' ? 1 : 0; }

  _done() {
    const g = this.g;
    this.state = 'idle';
    this.mesh.visible = false; this.ring.visible = false;
    g.shattered = false;
    g.restore(true);
    g.flash(0.7);
    g.sfx.boom(1.2);
    g.pop('🌍 Planeta złożona', 'warn');
  }

  reset() { this.state = 'idle'; this.mesh.visible = false; this.ring.visible = false; }
}
