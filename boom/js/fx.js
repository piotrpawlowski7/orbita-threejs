import * as THREE from 'three';
import { NOISE } from '../../src/glsl.js';

// ---------------------------------------------------------------- particles
// CPU-simulated point sprites; one pool is additive (fire, sparks), one alpha-blended (smoke, dust).
const P_VERT = /* glsl */ `
attribute float aSize; attribute vec4 aCol;
uniform float uScale;
varying vec4 vCol; varying float vSeed;
void main(){
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = min(aSize * uScale / max(-mv.z, 0.1), 900.0);
  vCol = aCol; vSeed = fract(position.x * 13.1 + position.z * 7.3);
}`;
const P_FRAG_ADD = /* glsl */ `
varying vec4 vCol;
void main(){
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.0, d);
  gl_FragColor = vec4(vCol.rgb * a * a * vCol.a, 1.0);
}`;
const P_FRAG_SMOKE = /* glsl */ `
varying vec4 vCol; varying float vSeed;
void main(){
  vec2 p = gl_PointCoord - 0.5;
  float d = length(p);
  float a = smoothstep(0.5, 0.0, d);
  a *= a * (0.85 + 0.15 * sin(p.x * 9.0 + vSeed * 40.0) * sin(p.y * 7.0 - vSeed * 23.0));
  gl_FragColor = vec4(vCol.rgb, a * vCol.a * 1.4);
}`;

export const PT = { FIRE: 0, SPARK: 1, SMOKE: 2, DUST: 3, LASER: 4, FLASH: 5, EMBER: 6 };

class Pool {
  constructor(scene, max, additive) {
    this.max = max; this.next = 0;
    this.pos = new Float32Array(max * 3); this.col = new Float32Array(max * 4); this.size = new Float32Array(max);
    this.vel = new Float32Array(max * 3); this.age = new Float32Array(max).fill(1); this.life = new Float32Array(max).fill(1);
    this.s0 = new Float32Array(max); this.s1 = new Float32Array(max); this.type = new Uint8Array(max); this.tone = new Float32Array(max);
    this.alive = 0;
    const g = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.aCol = new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage);
    this.aSize = new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.aPos); g.setAttribute('aCol', this.aCol); g.setAttribute('aSize', this.aSize);
    this.uni = { uScale: { value: 400 } };
    const m = new THREE.ShaderMaterial({
      uniforms: this.uni, vertexShader: P_VERT, fragmentShader: additive ? P_FRAG_ADD : P_FRAG_SMOKE,
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 3 : 2;
    scene.add(this.points);
  }
  spawn(type, x, y, z, vx, vy, vz, life, s0, s1, tone = Math.random()) {
    const i = this.next; this.next = (this.next + 1) % this.max;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.age[i] = 0; this.life[i] = life; this.s0[i] = s0; this.s1[i] = s1; this.type[i] = type; this.tone[i] = tone;
  }
  update(dt) {
    const { pos, vel, col, size, age, life } = this;
    for (let i = 0; i < this.max; i++) {
      if (age[i] >= life[i]) { if (size[i] !== 0) { size[i] = 0; col[i * 4 + 3] = 0; } continue; }
      age[i] += dt;
      const t = Math.min(1, age[i] / life[i]), ty = this.type[i], tn = this.tone[i];
      let drag = 1.2, grav = 0, r = 1, g = 1, b = 1, a = 1;
      if (ty === PT.FIRE) {
        drag = 2.2; grav = -1.2;
        const h = 1 - t;
        r = 3.2 * h + 0.3; g = 2.1 * h * h + 0.05; b = 0.9 * h * h * h; a = Math.pow(h, 1.3);
      } else if (ty === PT.SPARK || ty === PT.EMBER) {
        drag = ty === PT.EMBER ? 0.9 : 0.35; grav = ty === PT.EMBER ? 1.5 : 6.5;
        const h = 1 - t; r = 3.5; g = 1.5 + tn; b = 0.4; a = h;
      } else if (ty === PT.LASER) {
        drag = 0.6; grav = 4; const h = 1 - t; r = 3.5; g = 0.6 + h * 1.5; b = 0.5 + h; a = h;
      } else if (ty === PT.FLASH) {
        drag = 0; const h = 1 - t; r = 4; g = 3.4; b = 2.6; a = h * h;
      } else if (ty === PT.SMOKE) {
        drag = 0.9; grav = -0.5;
        const hot = Math.max(0, 1 - t * 5);
        const gr = 0.07 + tn * 0.08;
        r = gr + hot * 0.9; g = gr + hot * 0.35; b = gr * 1.05 + hot * 0.08;
        a = Math.min(1, t * 10) * (1 - t) * 0.75;
      } else if (ty === PT.DUST) {
        drag = 1.6; grav = -0.15;
        const gr = 0.1 + tn * 0.07;
        r = gr * 1.12; g = gr; b = gr * 0.85; a = Math.min(1, t * 6) * (1 - t) * 0.45;
      }
      const k = Math.exp(-drag * dt);
      vel[i * 3] *= k; vel[i * 3 + 1] = vel[i * 3 + 1] * k - grav * dt; vel[i * 3 + 2] *= k;
      pos[i * 3] += vel[i * 3] * dt; pos[i * 3 + 1] += vel[i * 3 + 1] * dt; pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
      if ((ty === PT.SPARK || ty === PT.EMBER || ty === PT.LASER) && pos[i * 3 + 1] < 0.3) { pos[i * 3 + 1] = 0.3; vel[i * 3 + 1] *= -0.4; }
      size[i] = this.s0[i] + (this.s1[i] - this.s0[i]) * (1 - (1 - t) * (1 - t));
      col[i * 4] = r; col[i * 4 + 1] = g; col[i * 4 + 2] = b; col[i * 4 + 3] = a;
    }
    this.aPos.needsUpdate = this.aCol.needsUpdate = this.aSize.needsUpdate = true;
  }
  clear() { this.age.fill(1); this.life.fill(1); }
}

// ---------------------------------------------------------------- fireball
const FB_VERT = /* glsl */ `
uniform float uT, uSeed, uTime;
varying float vN; varying vec3 vNrm; varying vec3 vView;
${NOISE}
void main(){
  vec3 p = position;
  float n = snoise(p * 1.7 + vec3(uSeed * 10.0, -uTime * 1.1, uSeed * 3.0)) * 0.6 + snoise(p * 4.0 + vec3(0.0, -uTime * 2.0, uSeed)) * 0.3;
  vN = n;
  p *= 1.0 + n * 0.28;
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
  float a = (1.0 - smoothstep(0.55, 1.0, uT)) * smoothstep(0.0, 0.45, rim);
  gl_FragColor = vec4(c, a);
}`;

// ---------------------------------------------------------------- shock ring
const RING_FRAG = /* glsl */ `
uniform float uT; uniform vec3 uColor;
varying vec2 vUv;
void main(){
  float r = length(vUv - 0.5) * 2.0;
  float band = smoothstep(0.7, 0.97, r) * smoothstep(1.0, 0.97, r);
  float a = band * (1.0 - uT) * (1.0 - uT);
  gl_FragColor = vec4(uColor * a * 2.5, 1.0);
}`;
const UV_VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';

const BEAM_VERT = /* glsl */ `
varying vec2 vUv; varying vec3 vN; varying vec3 vV;
void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`;
const BEAM_FRAG = /* glsl */ `
uniform float uTime, uOn; uniform vec3 uColor;
varying vec2 vUv; varying vec3 vN; varying vec3 vV;
void main(){
  float f = abs(dot(vN, vV));
  float core = pow(f, 6.0) * 6.0 + pow(f, 1.5) * 1.4;
  float flick = 0.8 + 0.2 * sin(uTime * 90.0 + vUv.y * 60.0) + 0.15 * sin(uTime * 37.0 - vUv.y * 140.0);
  float fadeTop = smoothstep(1.0, 0.75, vUv.y);
  gl_FragColor = vec4(mix(uColor, vec3(1.0), pow(f, 5.0)) * core * flick * uOn * fadeTop, 1.0);
}`;

const DOME_FRAG = /* glsl */ `
uniform float uT;
varying vec3 vN; varying vec3 vV; varying vec2 vUv;
void main(){
  float f = 1.0 - abs(dot(vN, vV));
  float a = pow(f, 3.0) * (1.0 - uT) * (1.0 - uT);
  gl_FragColor = vec4(vec3(1.4, 1.3, 1.2) * a, 1.0);
}`;

export class FX {
  constructor(scene) {
    this.scene = scene;
    this.add = new Pool(scene, 5000, true);
    this.smoke = new Pool(scene, 3600, false);
    this.time = 0;

    const fbGeo = new THREE.IcosahedronGeometry(1, 14);
    this.fireballs = Array.from({ length: 10 }, () => {
      const u = { uT: { value: 1 }, uSeed: { value: Math.random() }, uTime: { value: 0 }, uHot: { value: 1 } };
      const m = new THREE.Mesh(fbGeo, new THREE.ShaderMaterial({ uniforms: u, vertexShader: FB_VERT, fragmentShader: FB_FRAG, transparent: true, depthWrite: false }));
      m.visible = false; m.renderOrder = 4; scene.add(m);
      return { m, u, age: 0, life: 1, r: 1, rise: 0, y0: 0, on: false };
    });

    const ringGeo = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    this.rings = Array.from({ length: 10 }, () => {
      const u = { uT: { value: 1 }, uColor: { value: new THREE.Color(1, 0.75, 0.45) } };
      const m = new THREE.Mesh(ringGeo, new THREE.ShaderMaterial({ uniforms: u, vertexShader: UV_VERT, fragmentShader: RING_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      m.visible = false; m.renderOrder = 5; scene.add(m);
      return { m, u, age: 0, life: 1, r: 1, on: false };
    });

    this.domeU = { uT: { value: 1 } };
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.ShaderMaterial({ uniforms: this.domeU, vertexShader: BEAM_VERT, fragmentShader: DOME_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.dome.visible = false; scene.add(this.dome);
    this.domeS = { age: 0, life: 1, r: 1 };

    this.lights = Array.from({ length: 3 }, () => {
      const l = new THREE.PointLight(0xff8a3a, 0, 14, 1.6);
      scene.add(l);
      return { l, v: 0, decay: 3 };
    });
    this.lightI = 0;

    // laser beam
    this.beamU = { uTime: { value: 0 }, uOn: { value: 0 }, uColor: { value: new THREE.Color(1.0, 0.12, 0.2) } };
    const bg = new THREE.CylinderGeometry(1, 1, 1, 20, 1, true).translate(0, 0.5, 0);
    this.beam = new THREE.Mesh(bg, new THREE.ShaderMaterial({ uniforms: this.beamU, vertexShader: BEAM_VERT, fragmentShader: BEAM_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    this.beam.visible = false; this.beam.renderOrder = 6; scene.add(this.beam);
    this.laserLight = new THREE.PointLight(0xff3040, 0, 6, 1.5); scene.add(this.laserLight);

    // aim reticles
    const retGeo = new THREE.RingGeometry(0.8, 1, 40).rotateX(-Math.PI / 2);
    this.reticles = Array.from({ length: 24 }, () => {
      const m = new THREE.Mesh(retGeo, new THREE.MeshBasicMaterial({ color: 0xff3355, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending }));
      m.visible = false; m.renderOrder = 7; scene.add(m);
      return { m, on: false, r: 0.3 };
    });
    this.emitters = [];
  }

  setScale(s) { this.add.uni.uScale.value = s; this.smoke.uni.uScale.value = s; }

  fire(...a) { this.add.spawn(PT.FIRE, ...a); }
  spark(...a) { this.add.spawn(PT.SPARK, ...a); }
  ember(...a) { this.add.spawn(PT.EMBER, ...a); }
  laserSpark(...a) { this.add.spawn(PT.LASER, ...a); }
  smokeP(...a) { this.smoke.spawn(PT.SMOKE, ...a); }
  dustP(...a) { this.smoke.spawn(PT.DUST, ...a); }

  fireball(x, y, z, r, life, rise = 0, hot = 1) {
    const f = this.fireballs.find((f) => !f.on) || this.fireballs.reduce((a, b) => (a.age / a.life > b.age / b.life ? a : b));
    Object.assign(f, { age: 0, life, r, rise, y0: y, on: true });
    f.m.position.set(x, y, z); f.m.visible = true; f.u.uSeed.value = Math.random(); f.u.uHot.value = hot;
    return f;
  }
  ring(x, y, z, r, life, color = 0xffc080) {
    const g = this.rings.find((g) => !g.on) || this.rings[0];
    Object.assign(g, { age: 0, life, r, on: true });
    g.m.position.set(x, y, z); g.m.visible = true; g.u.uColor.value.set(color);
  }
  domeBlast(x, y, z, r, life) { this.dome.position.set(x, y, z); this.dome.visible = true; Object.assign(this.domeS, { age: 0, life, r }); }
  light(x, y, z, intensity, decay = 3, color = 0xff8a3a) {
    const L = this.lights[this.lightI]; this.lightI = (this.lightI + 1) % this.lights.length;
    L.l.position.set(x, y, z); L.v = intensity; L.decay = decay; L.l.color.set(color);
  }
  reticle(x, y, z, r) {
    const R = this.reticles.find((R) => !R.on);
    if (!R) return null;
    R.on = true; R.r = r; R.t = 0; R.m.visible = true; R.m.position.set(x, y + 0.03, z);
    return R;
  }
  freeReticle(R) { if (R) { R.on = false; R.m.visible = false; } }
  emit(duration, fn) { this.emitters.push({ t: 0, duration, fn }); }

  setBeam(from, to, width) {
    const d = to.clone().sub(from), len = d.length();
    this.beam.position.copy(to);
    this.beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.negate().normalize());
    this.beam.scale.set(width, len, width);
  }

  // Standard explosion recipe
  explosion(x, y, z, R, power, { ground = true, color = 0xff8a3a } = {}) {
    const p = power;
    this.fireball(x, y + R * 0.15, z, R * 0.95, 1.0 + p * 0.07, R * 0.5);
    this.add.spawn(PT.FLASH, x, y + 0.1, z, 0, 0, 0, 0.18, R * 3.5, R * 5);
    const nf = 14 + p * 5;
    for (let i = 0; i < nf; i++) {
      const a = Math.random() * 6.283, e = Math.random() * 1.3, s = (1 + Math.random() * 2.5) * R;
      this.fire(x, y + 0.05, z, Math.cos(a) * Math.cos(e) * s, Math.sin(e) * s * 1.2 + R, Math.sin(a) * Math.cos(e) * s, 0.4 + Math.random() * 0.6, R * 0.5, R * 1.1);
    }
    const ns = 20 + p * 8;
    for (let i = 0; i < ns; i++) {
      const a = Math.random() * 6.283, e = Math.random() * 1.4, s = 2.5 + Math.random() * 3.5 * (0.6 + p * 0.1);
      this.spark(x, y + 0.05, z, Math.cos(a) * Math.cos(e) * s, Math.sin(e) * s + 1, Math.sin(a) * Math.cos(e) * s, 0.5 + Math.random() * 0.9, 0.06, 0.03);
    }
    const nm = 8 + p * 3;
    for (let i = 0; i < nm; i++) {
      const a = Math.random() * 6.283, s = Math.random() * R;
      this.smokeP(x + Math.cos(a) * s * 0.4, y + Math.random() * R * 0.8, z + Math.sin(a) * s * 0.4,
        Math.cos(a) * s * 0.6, 0.4 + Math.random() * 0.8, Math.sin(a) * s * 0.6, 3 + Math.random() * 3, R * 1.0, R * (2.2 + Math.random()));
    }
    if (ground) {
      const nd = 10 + p * 2;
      for (let i = 0; i < nd; i++) {
        const a = (i / nd) * 6.283 + Math.random() * 0.3, s = R * (2 + Math.random() * 1.5);
        this.dustP(x, 0.4, z, Math.cos(a) * s, 0.15, Math.sin(a) * s, 1.8 + Math.random() * 1.5, R * 0.6, R * 1.6);
      }
      this.ring(x, 0.42, z, R * 3.6, 0.55 + p * 0.03, color);
    }
    this.light(x, y + R * 0.8, z, 25 + p * 12, 2.5);
  }

  dust(x, y, z, n, spread = 0.3) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283, s = 0.3 + Math.random() * 0.9;
      this.dustP(x + (Math.random() - 0.5) * spread, y + Math.random() * spread * 0.5, z + (Math.random() - 0.5) * spread,
        Math.cos(a) * s, 0.2 + Math.random() * 0.5, Math.sin(a) * s, 2 + Math.random() * 2.5, 0.25 + spread * 0.3, 0.8 + spread * 1.2);
    }
  }

  update(dt, t) {
    this.time = t;
    this.add.update(dt); this.smoke.update(dt);
    for (const f of this.fireballs) {
      if (!f.on) continue;
      f.age += dt;
      const k = f.age / f.life;
      if (k >= 1) { f.on = false; f.m.visible = false; continue; }
      const s = f.r * (1 - Math.exp(-f.age * 7)) * (1 + k * 0.35);
      f.m.scale.setScalar(Math.max(0.001, s));
      f.m.position.y = f.y0 + f.rise * k * k;
      f.u.uT.value = k; f.u.uTime.value = t;
    }
    for (const g of this.rings) {
      if (!g.on) continue;
      g.age += dt;
      const k = g.age / g.life;
      if (k >= 1) { g.on = false; g.m.visible = false; continue; }
      g.m.scale.setScalar(g.r * (1 - Math.pow(1 - k, 2.2)) + 0.01);
      g.u.uT.value = k;
    }
    if (this.dome.visible) {
      const s = this.domeS; s.age += dt;
      const k = s.age / s.life;
      if (k >= 1) this.dome.visible = false;
      else { this.dome.scale.setScalar(s.r * (1 - Math.pow(1 - k, 2))); this.domeU.uT.value = k; }
    }
    for (const L of this.lights) { L.v *= Math.exp(-dt * L.decay); L.l.intensity = L.v < 0.05 ? 0 : L.v; }
    for (const R of this.reticles) {
      if (!R.on) continue;
      R.t += dt;
      const s = R.r * (1 + 0.15 * Math.sin(R.t * 14));
      R.m.scale.set(s, 1, s);
      R.m.rotation.y = R.t * 2;
    }
    this.beamU.uTime.value = t;
    for (let i = this.emitters.length - 1; i >= 0; i--) {
      const e = this.emitters[i];
      e.t += dt;
      e.fn(e.t / e.duration, dt);
      if (e.t >= e.duration) this.emitters.splice(i, 1);
    }
  }

  clear() {
    this.add.clear(); this.smoke.clear(); this.emitters.length = 0;
    for (const f of this.fireballs) { f.on = false; f.m.visible = false; }
    for (const g of this.rings) { g.on = false; g.m.visible = false; }
    this.dome.visible = false;
  }
}
