import * as THREE from 'three';
import { NOISE } from '../../src/glsl.js';
import { R } from './world.js';

// Point-sprite particles simulated on the CPU. Gravity points to the planet centre,
// smoke rises along the local "up", and an optional black hole pulls everything in.
const P_VERT = /* glsl */ `
attribute float aSize; attribute vec4 aCol;
uniform float uScale;
varying vec4 vCol; varying float vSeed;
void main(){
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(aSize * uScale / max(-mv.z, 0.01), 0.0, 700.0);
  vCol = aCol; vSeed = fract(position.x * 13.1 + position.z * 7.3);
}`;
const P_ADD = /* glsl */ `
varying vec4 vCol;
void main(){ float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.0, d); gl_FragColor = vec4(vCol.rgb * a * a * vCol.a, 1.0); }`;
const P_SMOKE = /* glsl */ `
varying vec4 vCol; varying float vSeed;
void main(){
  vec2 p = gl_PointCoord - 0.5; float d = length(p);
  float a = smoothstep(0.5, 0.0, d);
  a *= a * (0.85 + 0.15 * sin(p.x * 9.0 + vSeed * 40.0) * sin(p.y * 7.0 - vSeed * 23.0));
  gl_FragColor = vec4(vCol.rgb, a * vCol.a * 1.4);
}`;

export const PT = { FIRE: 0, SPARK: 1, SMOKE: 2, DUST: 3, FLASH: 4, PLASMA: 5, STEAM: 6, EMBER: 7, ASH: 8, FALLOUT: 9, JET: 10 };

class Pool {
  constructor(scene, max, additive) {
    this.max = max; this.next = 0;
    this.pos = new Float32Array(max * 3); this.col = new Float32Array(max * 4); this.size = new Float32Array(max);
    this.vel = new Float32Array(max * 3); this.age = new Float32Array(max).fill(1); this.life = new Float32Array(max).fill(1);
    this.s0 = new Float32Array(max); this.s1 = new Float32Array(max); this.type = new Uint8Array(max); this.tone = new Float32Array(max);
    const g = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.aCol = new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage);
    this.aSize = new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.aPos); g.setAttribute('aCol', this.aCol); g.setAttribute('aSize', this.aSize);
    this.uni = { uScale: { value: 400 } };
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({
      uniforms: this.uni, vertexShader: P_VERT, fragmentShader: additive ? P_ADD : P_SMOKE,
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    }));
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 6 : 5;
    scene.add(this.points);
  }
  spawn(type, x, y, z, vx, vy, vz, life, s0, s1, tone = Math.random()) {
    const i = this.next; this.next = (this.next + 1) % this.max;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.age[i] = 0; this.life[i] = life; this.s0[i] = s0; this.s1[i] = s1; this.type[i] = type; this.tone[i] = tone;
  }
  update(dt, bh, dust) {
    const { pos, vel, col, size, age, life } = this;
    let any = false;
    for (let i = 0; i < this.max; i++) {
      if (age[i] >= life[i]) { if (size[i] !== 0) { size[i] = 0; col[i * 4 + 3] = 0; any = true; } continue; }
      any = true;
      age[i] += dt;
      const t = Math.min(1, age[i] / life[i]), ty = this.type[i], tn = this.tone[i];
      const px = pos[i * 3], py = pos[i * 3 + 1], pz = pos[i * 3 + 2];
      const rl = Math.hypot(px, py, pz) || 1, ux = px / rl, uy = py / rl, uz = pz / rl;
      let drag = 1, g = 0, r = 1, gg = 1, b = 1, a = 1;
      const h = 1 - t;
      switch (ty) {
        case PT.FIRE: drag = 2.2; g = -0.6; r = 3.2 * h + 0.3; gg = 2.1 * h * h + 0.05; b = 0.9 * h * h * h; a = Math.pow(h, 1.3); break;
        case PT.SPARK: drag = 0.25; g = 2.2; r = 3.5; gg = 1.4 + tn; b = 0.4; a = h; break;
        case PT.EMBER: drag = 0.4; g = 1.6; r = 3.0; gg = 0.9 + tn * 0.6; b = 0.2; a = h; break;
        case PT.PLASMA: drag = 1.5; r = 3.0 * h + 1; gg = 1.6 * h + 0.4; b = 0.9 + h; a = h * h; break;
        case PT.FLASH: drag = 0; r = 4; gg = 3.5; b = 2.8; a = h * h; break;
        case PT.SMOKE: {
          drag = 0.8; g = -0.35;
          const hot = Math.max(0, 1 - t * 5), gr = (0.07 + tn * 0.08) * (1 - dust * 0.3);
          r = gr + hot * 0.9; gg = gr + hot * 0.35; b = gr * 1.05 + hot * 0.08; a = Math.min(1, t * 10) * h * 0.75; break;
        }
        case PT.ASH: { drag = 0.6; g = -0.15; const gr = 0.05 + tn * 0.05; r = gr * 1.1; gg = gr; b = gr; a = Math.min(1, t * 6) * h * 0.8; break; }
        case PT.DUST: { drag = 1.4; g = -0.08; const gr = 0.16 + tn * 0.1; r = gr * 1.12; gg = gr; b = gr * 0.82; a = Math.min(1, t * 6) * h * 0.5; break; }
        case PT.FALLOUT: { drag = 0.9; g = -0.02; const gr = 0.12 + tn * 0.06; r = gr * 1.05; gg = gr * 1.2; b = gr * 0.55; a = Math.min(1, t * 4) * h * 0.55; break; }
        case PT.JET: drag = 0; r = 1.2 + h * 2; gg = 1.0 + h * 1.6; b = 2.6 + h; a = h; break;
        case PT.STEAM: { drag = 1.0; g = -0.5; const gr = 0.55 + tn * 0.25; r = gr; gg = gr; b = gr * 1.04; a = Math.min(1, t * 8) * h * 0.45; break; }
      }
      const k = Math.exp(-drag * dt);
      let ax = -ux * g, ay = -uy * g, az = -uz * g;
      if (bh) {
        const dx = bh.x - px, dy = bh.y - py, dz = bh.z - pz, d2 = dx * dx + dy * dy + dz * dz + 0.02, d = Math.sqrt(d2);
        const f = bh.m / d2;
        ax += (dx / d) * f; ay += (dy / d) * f; az += (dz / d) * f;
        if (d < bh.rs) { age[i] = life[i]; continue; } // swallowed
      }
      vel[i * 3] = vel[i * 3] * k + ax * dt; vel[i * 3 + 1] = vel[i * 3 + 1] * k + ay * dt; vel[i * 3 + 2] = vel[i * 3 + 2] * k + az * dt;
      let nx = px + vel[i * 3] * dt, ny = py + vel[i * 3 + 1] * dt, nz = pz + vel[i * 3 + 2] * dt;
      if ((ty === PT.SPARK || ty === PT.EMBER) && Math.hypot(nx, ny, nz) < R) {
        // bounce on the sea-level sphere
        const s = R / Math.hypot(nx, ny, nz); nx *= s; ny *= s; nz *= s;
        const vn = vel[i * 3] * ux + vel[i * 3 + 1] * uy + vel[i * 3 + 2] * uz;
        vel[i * 3] -= 1.4 * vn * ux; vel[i * 3 + 1] -= 1.4 * vn * uy; vel[i * 3 + 2] -= 1.4 * vn * uz;
      }
      pos[i * 3] = nx; pos[i * 3 + 1] = ny; pos[i * 3 + 2] = nz;
      size[i] = this.s0[i] + (this.s1[i] - this.s0[i]) * (1 - h * h);
      col[i * 4] = r; col[i * 4 + 1] = gg; col[i * 4 + 2] = b; col[i * 4 + 3] = a;
    }
    if (any) this.aPos.needsUpdate = this.aCol.needsUpdate = this.aSize.needsUpdate = true;
  }
  clear() { this.age.fill(1); this.life.fill(1); }
}

const FB_VERT = /* glsl */ `
uniform float uT, uSeed, uTime;
varying float vN; varying vec3 vNrm; varying vec3 vView;
${NOISE}
void main(){
  vec3 p = position;
  float n = snoise(p * 1.7 + vec3(uSeed * 10.0, -uTime * 1.1, uSeed * 3.0)) * 0.6 + snoise(p * 4.0 + vec3(0.0, -uTime * 2.0, uSeed)) * 0.3;
  vN = n; p *= 1.0 + n * 0.28;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vNrm = normalize(normalMatrix * normal); vView = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;
const FB_FRAG = /* glsl */ `
uniform float uT, uHot;
varying float vN; varying vec3 vNrm; varying vec3 vView;
void main(){
  float temp = clamp(1.25 - uT * 1.5 + vN * 0.55, 0.0, 1.3) * uHot;
  vec3 c = mix(vec3(0.05, 0.04, 0.04), vec3(0.9, 0.12, 0.02), smoothstep(0.05, 0.4, temp));
  c = mix(c, vec3(2.6, 0.9, 0.15), smoothstep(0.35, 0.75, temp));
  c = mix(c, vec3(4.0, 3.2, 1.8), smoothstep(0.8, 1.15, temp));
  float rim = clamp(dot(vNrm, vView), 0.0, 1.0);
  gl_FragColor = vec4(c, (1.0 - smoothstep(0.55, 1.0, uT)) * smoothstep(0.0, 0.45, rim));
}`;
const BEAM_VERT = /* glsl */ `
varying vec2 vUv; varying vec3 vN; varying vec3 vV;
void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`;
const BEAM_FRAG = /* glsl */ `
uniform float uTime, uOn; uniform vec3 uColor;
varying vec2 vUv; varying vec3 vN; varying vec3 vV;
void main(){
  float f = abs(dot(vN, vV));
  float core = pow(f, 6.0) * 6.0 + pow(f, 1.5) * 1.4;
  float flick = 0.8 + 0.2 * sin(uTime * 90.0 + vUv.y * 60.0);
  gl_FragColor = vec4(mix(uColor, vec3(1.0), pow(f, 5.0)) * core * flick * uOn * smoothstep(1.0, 0.6, vUv.y), 1.0);
}`;

const _up = new THREE.Vector3(0, 1, 0);
export function basis(n) {
  const t = Math.abs(n.y) < 0.99 ? new THREE.Vector3(0, 1, 0).cross(n).normalize() : new THREE.Vector3(1, 0, 0).cross(n).normalize();
  return [t, n.clone().cross(t)];
}

export class FX {
  constructor(scene) {
    this.add = new Pool(scene, 6000, true);
    this.smoke = new Pool(scene, 4500, false);
    this.bh = null; this.dust = 0;
    const fbGeo = new THREE.IcosahedronGeometry(1, 12);
    this.fireballs = Array.from({ length: 14 }, () => {
      const u = { uT: { value: 1 }, uSeed: { value: Math.random() }, uTime: { value: 0 }, uHot: { value: 1 } };
      const m = new THREE.Mesh(fbGeo, new THREE.ShaderMaterial({ uniforms: u, vertexShader: FB_VERT, fragmentShader: FB_FRAG, transparent: true, depthWrite: false }));
      m.visible = false; m.renderOrder = 7; scene.add(m);
      return { m, u, age: 0, life: 1, r: 1, rise: 0, p0: new THREE.Vector3(), up: new THREE.Vector3(), on: false };
    });
    this.beamU = { uTime: { value: 0 }, uOn: { value: 0 }, uColor: { value: new THREE.Color(1, 0.12, 0.2) } };
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 16, 1, true).translate(0, 0.5, 0),
      new THREE.ShaderMaterial({ uniforms: this.beamU, vertexShader: BEAM_VERT, fragmentShader: BEAM_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    this.beam.visible = false; this.beam.renderOrder = 8; scene.add(this.beam);
    this.reticle = new THREE.Mesh(new THREE.RingGeometry(0.82, 1, 48),
      new THREE.MeshBasicMaterial({ color: 0xff4060, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    this.reticle.visible = false; this.reticle.renderOrder = 8; scene.add(this.reticle);
    this.retT = 0;
    this.emitters = [];
  }

  setScale(s) { this.add.uni.uScale.value = s; this.smoke.uni.uScale.value = s; }
  p(type, pos, vel, life, s0, s1, tone) {
    const pool = type === PT.SMOKE || type === PT.DUST || type === PT.STEAM || type === PT.ASH || type === PT.FALLOUT ? this.smoke : this.add;
    pool.spawn(type, pos.x, pos.y, pos.z, vel.x, vel.y, vel.z, life, s0, s1, tone);
  }

  fireball(pos, up, r, life, rise = 0, hot = 1) {
    const f = this.fireballs.find((f) => !f.on) || this.fireballs.reduce((a, b) => (a.age / a.life > b.age / b.life ? a : b));
    Object.assign(f, { age: 0, life, r, rise, on: true });
    f.p0.copy(pos); f.up.copy(up);
    f.m.position.copy(pos); f.m.visible = true; f.u.uSeed.value = Math.random(); f.u.uHot.value = hot;
    return f;
  }
  emit(duration, fn) { this.emitters.push({ t: 0, duration, fn }); if (this.emitters.length > 40) this.emitters.shift(); }

  showReticle(pos, n, r) {
    this.reticle.visible = true;
    this.reticle.position.copy(pos).addScaledVector(n, 0.01);
    this.reticle.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
    this.retR = r;
  }
  hideReticle() { this.reticle.visible = false; }

  setBeam(from, to, width) {
    const d = from.clone().sub(to), len = d.length();
    this.beam.position.copy(to);
    this.beam.quaternion.setFromUnitVectors(_up, d.normalize());
    this.beam.scale.set(width, len, width);
  }

  // Generic explosion at a surface point. s = size in world units.
  explosion(pos, n, s, { fire = 1, ground = true, steam = false, lite = false } = {}) {
    const k = lite ? 0.4 : 1;
    const [t, b] = basis(n);
    const v = new THREE.Vector3(), q = new THREE.Vector3();
    this.fireball(pos, n, s * 1.1, 1.1 + s * 0.4, s * 0.8);
    this.add.spawn(PT.FLASH, pos.x, pos.y, pos.z, 0, 0, 0, 0.2, s * 4, s * 6);
    const nf = Math.round(18 * fire + s * 20);
    for (let i = 0; i < nf; i++) {
      const a = Math.random() * 6.283, e = Math.random() * 1.3, sp = (1 + Math.random() * 2.5) * s;
      v.copy(t).multiplyScalar(Math.cos(a) * Math.cos(e) * sp).addScaledVector(b, Math.sin(a) * Math.cos(e) * sp).addScaledVector(n, Math.sin(e) * sp * 1.2 + s);
      this.p(PT.FIRE, pos, v, 0.4 + Math.random() * 0.7, s * 0.5, s * 1.1);
    }
    const ns = Math.round((26 + s * 40) * k);
    for (let i = 0; i < ns; i++) {
      const a = Math.random() * 6.283, e = 0.3 + Math.random() * 1.1, sp = (1.2 + Math.random() * 2.5) * Math.sqrt(s) * 1.4;
      v.copy(t).multiplyScalar(Math.cos(a) * Math.cos(e) * sp).addScaledVector(b, Math.sin(a) * Math.cos(e) * sp).addScaledVector(n, Math.sin(e) * sp);
      this.p(PT.SPARK, pos, v, 0.8 + Math.random() * 1.4, s * 0.08 + 0.01, s * 0.04 + 0.005);
    }
    const nm = Math.round((8 + s * 10) * k);
    for (let i = 0; i < nm; i++) {
      const a = Math.random() * 6.283, rr = Math.random() * s;
      q.copy(pos).addScaledVector(t, Math.cos(a) * rr * 0.4).addScaledVector(b, Math.sin(a) * rr * 0.4).addScaledVector(n, Math.random() * s * 0.8);
      v.copy(t).multiplyScalar(Math.cos(a) * rr * 0.5).addScaledVector(b, Math.sin(a) * rr * 0.5).addScaledVector(n, 0.2 + Math.random() * 0.5 * s);
      this.p(steam ? PT.STEAM : PT.SMOKE, q, v, 3 + Math.random() * 4, s, s * (2.4 + Math.random()));
    }
    if (ground) {
      const nd = Math.round((12 + s * 6) * k);
      for (let i = 0; i < nd; i++) {
        const a = (i / nd) * 6.283, sp = s * (2.2 + Math.random() * 1.4);
        v.copy(t).multiplyScalar(Math.cos(a) * sp).addScaledVector(b, Math.sin(a) * sp).addScaledVector(n, 0.05);
        this.p(steam ? PT.STEAM : PT.DUST, pos, v, 1.6 + Math.random() * 1.6, s * 0.6, s * 1.7);
      }
    }
  }

  // Mushroom cloud rising along n.
  mushroom(pos, n, s, dur = 7) {
    const [t, b] = basis(n);
    const fb = this.fireball(pos, n, s * 1.1, dur, s * 3.2);
    const q = new THREE.Vector3(), v = new THREE.Vector3();
    this.emit(dur, (k) => {
      const capH = s * 3.2 * k * k;
      for (let i = 0; i < 3; i++) {
        q.copy(pos).addScaledVector(n, Math.random() * capH).addScaledVector(t, (Math.random() - 0.5) * s * 0.3).addScaledVector(b, (Math.random() - 0.5) * s * 0.3);
        v.copy(n).multiplyScalar(s * (0.4 + k * 0.4));
        this.p(PT.SMOKE, q, v, 2.5 + Math.random() * 1.5, s * 0.3, s * 0.7, 0.9);
      }
      const capR = s * (0.6 + k * 0.9);
      for (let i = 0; i < 4; i++) {
        const a = Math.random() * 6.283, rr = capR * (0.6 + Math.random() * 0.5);
        q.copy(fb.m.position).addScaledVector(t, Math.cos(a) * rr).addScaledVector(b, Math.sin(a) * rr).addScaledVector(n, (Math.random() - 0.5) * s * 0.3);
        v.copy(t).multiplyScalar(Math.cos(a) * s * 0.25).addScaledVector(b, Math.sin(a) * s * 0.25).addScaledVector(n, Math.random() * s * 0.2);
        if (k < 0.3 && Math.random() < 0.6) this.p(PT.FIRE, q, v, 0.8 + Math.random() * 0.8, s * 0.4, s * 0.9);
        else this.p(PT.SMOKE, q, v, 3 + Math.random() * 2, s * 0.5, s * 1.3, 0.3 + Math.random() * 0.4);
      }
    });
  }

  // Burning site: fire + smoke for a while.
  fireSite(pos, n, s, dur) {
    const [t, b] = basis(n);
    const q = new THREE.Vector3(), v = new THREE.Vector3();
    let acc = 0, sacc = 0;
    this.emit(dur, (k, dt) => {
      acc += dt * 18 * (1 - k); sacc += dt * 5;
      while (acc > 1) {
        acc--;
        const a = Math.random() * 6.283, rr = Math.random() * s * 0.6;
        q.copy(pos).addScaledVector(t, Math.cos(a) * rr).addScaledVector(b, Math.sin(a) * rr);
        v.copy(n).multiplyScalar(0.15 + Math.random() * 0.3 * s);
        this.p(PT.FIRE, q, v, 0.5 + Math.random() * 0.5, s * 0.25, s * 0.5);
      }
      while (sacc > 1) {
        sacc--;
        q.copy(pos).addScaledVector(t, (Math.random() - 0.5) * s * 0.5).addScaledVector(b, (Math.random() - 0.5) * s * 0.5);
        v.copy(n).multiplyScalar(0.2 + Math.random() * 0.25 * s).addScaledVector(t, 0.05);
        this.p(PT.SMOKE, q, v, 4 + Math.random() * 3, s * 0.5, s * 2.5);
      }
    });
  }

  update(dt, t) {
    this.add.update(dt, this.bh, this.dust); this.smoke.update(dt, this.bh, this.dust);
    for (const f of this.fireballs) {
      if (!f.on) continue;
      f.age += dt;
      const k = f.age / f.life;
      if (k >= 1) { f.on = false; f.m.visible = false; continue; }
      f.m.scale.setScalar(Math.max(0.001, f.r * (1 - Math.exp(-f.age * 7 / Math.max(0.3, f.r))) * (1 + k * 0.35)));
      f.m.position.copy(f.p0).addScaledVector(f.up, f.rise * k * k);
      f.u.uT.value = k; f.u.uTime.value = t;
    }
    if (this.reticle.visible) {
      this.retT += dt;
      this.reticle.scale.setScalar(this.retR * (1 + 0.12 * Math.sin(this.retT * 12)));
    }
    this.beamU.uTime.value = t;
    for (let i = this.emitters.length - 1; i >= 0; i--) {
      const e = this.emitters[i];
      e.t += dt;
      e.fn(Math.min(1, e.t / e.duration), dt);
      if (e.t >= e.duration) this.emitters.splice(i, 1);
    }
  }

  clear() {
    this.add.clear(); this.smoke.clear(); this.emitters.length = 0;
    for (const f of this.fireballs) { f.on = false; f.m.visible = false; }
    this.bh = null;
  }
}
