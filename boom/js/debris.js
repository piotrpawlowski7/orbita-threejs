import * as THREE from 'three';
import { SP, VH } from './gen.js';

// Pool of rigid chunks: building voxels that broke off, plus dirt from craters.
const GRAV = 7.5;

export class Debris {
  constructor(scene, N = 2600) {
    this.N = N; this.next = 0;
    this.p = new Float32Array(N * 3); this.v = new Float32Array(N * 3);
    this.r = new Float32Array(N * 3); this.w = new Float32Array(N * 3);
    this.s = new Float32Array(N); this.state = new Uint8Array(N); // 0 free, 1 flying, 2 resting
    this.rest = new Float32Array(N);
    this.heat = new Float32Array(N);
    this.aHeat = new THREE.InstancedBufferAttribute(this.heat, 1).setUsage(THREE.DynamicDrawUsage);
    const geo = new THREE.BoxGeometry(SP * 0.92, VH * 0.92, SP * 0.92);
    geo.setAttribute('aHeat', this.aHeat);
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0.1 });
    mat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aHeat; varying float vHeat;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHeat = aHeat;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vHeat;')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          totalEmissiveRadiance += mix(vec3(0.9, 0.1, 0.02), vec3(3.0, 1.4, 0.4), vHeat * vHeat) * vHeat * 1.6;`);
    };
    this.mesh = new THREE.InstancedMesh(geo, mat, N);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < N; i++) { this.mesh.setMatrixAt(i, this.zero); this.mesh.setColorAt(i, new THREE.Color(1, 1, 1)); }
    scene.add(this.mesh);
    this.m = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.e = new THREE.Euler();
    this.pos = new THREE.Vector3(); this.sc = new THREE.Vector3();
    this.budget = 0;
    this.active = 0;
  }

  // Returns false when this frame's budget is spent (caller turns it into dust instead).
  spawn(x, y, z, vx, vy, vz, color, heat = 0, scale = 1) {
    if (this.budget <= 0) return false;
    this.budget--;
    const i = this.next; this.next = (this.next + 1) % this.N;
    const p = this.p, v = this.v, r = this.r, w = this.w;
    p[i * 3] = x; p[i * 3 + 1] = y; p[i * 3 + 2] = z;
    v[i * 3] = vx; v[i * 3 + 1] = vy; v[i * 3 + 2] = vz;
    r[i * 3] = r[i * 3 + 1] = r[i * 3 + 2] = 0;
    const spin = Math.min(12, 1 + Math.hypot(vx, vy, vz) * 1.5);
    w[i * 3] = (Math.random() - 0.5) * spin; w[i * 3 + 1] = (Math.random() - 0.5) * spin; w[i * 3 + 2] = (Math.random() - 0.5) * spin;
    this.s[i] = scale * (0.75 + Math.random() * 0.3);
    this.state[i] = 1; this.rest[i] = 0; this.heat[i] = Math.min(1, heat);
    this.mesh.setColorAt(i, color);
    this.mesh.instanceColor.needsUpdate = true;
    return true;
  }

  // Shock wave pushes rubble around (also wakes resting chunks).
  impulse(x, y, z, R, power) {
    const p = this.p, v = this.v;
    for (let i = 0; i < this.N; i++) {
      if (!this.state[i]) continue;
      const dx = p[i * 3] - x, dy = p[i * 3 + 1] - y, dz = p[i * 3 + 2] - z;
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 0.01;
      if (d > R) continue;
      const f = (1 - d / R) * power;
      v[i * 3] += (dx / d) * f; v[i * 3 + 1] += 1.5 * f + 0.5; v[i * 3 + 2] += (dz / d) * f;
      this.state[i] = 1; this.rest[i] = 0;
    }
  }

  update(dt, city) {
    this.budget = 420; // new chunks allowed per frame
    const p = this.p, v = this.v, r = this.r, w = this.w;
    let moved = false, hot = false;
    for (let i = 0; i < this.N; i++) {
      const st = this.state[i];
      if (!st) continue;
      if (this.heat[i] > 0) { this.heat[i] = Math.max(0, this.heat[i] - dt * 0.35); hot = true; }
      if (st === 2) {
        this.rest[i] += dt;
        if (this.rest[i] < 18) continue;
        // old rubble sinks away
        p[i * 3 + 1] -= dt * 0.06;
        if (this.rest[i] > 24) { this.state[i] = 0; this.mesh.setMatrixAt(i, this.zero); moved = true; continue; }
      } else {
        v[i * 3 + 1] -= GRAV * dt;
        const k = Math.exp(-0.25 * dt);
        v[i * 3] *= k; v[i * 3 + 2] *= k;
        p[i * 3] += v[i * 3] * dt; p[i * 3 + 1] += v[i * 3 + 1] * dt; p[i * 3 + 2] += v[i * 3 + 2] * dt;
        r[i * 3] += w[i * 3] * dt; r[i * 3 + 1] += w[i * 3 + 1] * dt; r[i * 3 + 2] += w[i * 3 + 2] * dt;
        const hs = VH * 0.42 * this.s[i];
        const floor = city.surfaceAt(p[i * 3], p[i * 3 + 2]);
        const pen = floor - (p[i * 3 + 1] - hs);
        if (pen > 0 && pen > 0.3 + Math.max(0, -v[i * 3 + 1]) * dt * 1.5) {
          // hit a wall from the side: step back and bounce off
          p[i * 3] -= v[i * 3] * dt; p[i * 3 + 2] -= v[i * 3 + 2] * dt;
          v[i * 3] *= -0.3; v[i * 3 + 2] *= -0.3;
        } else if (pen > 0) {
          {
            p[i * 3 + 1] = floor + hs;
            if (v[i * 3 + 1] < 0) v[i * 3 + 1] *= -0.28;
            v[i * 3] *= 0.55; v[i * 3 + 2] *= 0.55;
            w[i * 3] *= 0.5; w[i * 3 + 1] *= 0.5; w[i * 3 + 2] *= 0.5;
            if (Math.abs(v[i * 3 + 1]) < 0.5 && Math.hypot(v[i * 3], v[i * 3 + 2]) < 0.35) {
              this.state[i] = 2; this.rest[i] = 0;
              // settle flat-ish
              r[i * 3] = Math.round(r[i * 3] / 1.5708) * 1.5708; r[i * 3 + 2] = Math.round(r[i * 3 + 2] / 1.5708) * 1.5708;
            }
          }
        }
        if (p[i * 3 + 1] < -4) { this.state[i] = 0; this.mesh.setMatrixAt(i, this.zero); moved = true; continue; }
      }
      this.e.set(r[i * 3], r[i * 3 + 1], r[i * 3 + 2]);
      this.q.setFromEuler(this.e);
      this.pos.set(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]);
      this.sc.setScalar(this.s[i]);
      this.mesh.setMatrixAt(i, this.m.compose(this.pos, this.q, this.sc));
      moved = true;
    }
    if (moved) this.mesh.instanceMatrix.needsUpdate = true;
    if (hot || this._wasHot) this.aHeat.needsUpdate = true;
    this._wasHot = hot;
  }

  clear() {
    this.state.fill(0); this.heat.fill(0);
    for (let i = 0; i < this.N; i++) this.mesh.setMatrixAt(i, this.zero);
    this.mesh.instanceMatrix.needsUpdate = true; this.aHeat.needsUpdate = true;
  }
}
