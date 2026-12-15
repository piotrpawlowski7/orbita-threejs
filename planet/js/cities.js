import * as THREE from 'three';
import { R } from './world.js';
import { rng32 } from './noise.js';

const MAXB = 14000;
const LIGHT_VERT = /* glsl */ `
attribute float aSize; attribute vec2 aState;
uniform vec3 uSun; uniform float uScale, uTime, uFade;
varying vec3 vCol; varying float vA;
void main(){
  vec3 d = normalize(position);
  float night = smoothstep(0.08, -0.16, dot(d, uSun));
  float burning = step(0.0, aState.y) * smoothstep(30.0, 0.0, uTime - aState.y);
  float flick = 0.7 + 0.3 * sin(uTime * 13.0 + position.x * 40.0);
  vCol = mix(vec3(1.0, 0.72, 0.36) * 1.3, vec3(2.2, 0.55, 0.12) * flick, burning);
  vA = max(night * aState.x, burning * (0.5 + 0.5 * night)) * uFade;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = vA > 0.01 ? clamp(aSize * uScale / -mv.z, 2.0, 46.0) : 0.0;
}`;
const LIGHT_FRAG = /* glsl */ `
varying vec3 vCol; varying float vA;
void main(){ vec2 p = gl_PointCoord - 0.5; float r = dot(p, p) * 4.0; float a = exp(-r * 5.0) + exp(-r * 40.0) * 0.8; gl_FragColor = vec4(vCol * a * vA, 1.0); }`;

const SYL_A = ['Nowa', 'Stara', 'Port', 'Wielka', 'Górna', 'Dolna', 'San', 'El', 'Nova', 'Bel', 'Kar', 'Mor', 'Wys', 'Zło'];
const SYL = ['ka', 'ra', 'to', 'wi', 'lo', 'mar', 'den', 'sor', 'tal', 'gro', 'bia', 'nia', 'zen', 'ko', 'lin', 'dar', 'vel', 'rok', 'pol', 'sta'];
const END = ['ów', 'owo', 'ia', 'grad', 'burg', 'polis', 'ice', 'sk', 'ville', 'ara', 'ino', 'yn'];
function cityName(r) {
  const pick = (a) => a[Math.floor(r() * a.length)];
  let core = pick(SYL) + (r() < 0.5 ? pick(SYL) : '') + pick(END);
  core = core[0].toUpperCase() + core.slice(1);
  return r() < 0.22 ? `${pick(SYL_A)} ${core}` : core;
}

export class Cities {
  constructor(scene, world, planetUni) {
    this.world = world; this.uni = planetUni;
    const geo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    this.state = new Float32Array(MAXB * 2); // alive, burn start time (-1 = none)
    this.aState = new THREE.InstancedBufferAttribute(this.state, 2).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aState', this.aState);
    const mat = new THREE.MeshStandardMaterial({ color: 0x9a9690, roughness: 0.7, metalness: 0.2 });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uSun = planetUni.uSun; sh.uniforms.uTime = planetUni.uTime;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec2 aState; uniform vec3 uSun; varying vec2 vState; varying float vNight; varying vec3 vLocal;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          if (aState.x < 0.5) transformed.y *= 0.12;
          vState = aState; vLocal = position;
          vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
          vNight = smoothstep(0.1, -0.15, dot(normalize(ip), uSun));`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uTime; varying vec2 vState; varying float vNight; varying vec3 vLocal;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          if (vState.x < 0.5) diffuseColor.rgb *= 0.25;`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          float win = step(0.5, fract(vLocal.y * 9.0)) * step(0.3, fract((vLocal.x + vLocal.z) * 4.0 + 0.2)) * step(0.02, abs(vLocal.x) + abs(vLocal.z) - 0.46);
          totalEmissiveRadiance += vec3(1.0, 0.7, 0.35) * win * vNight * vState.x * 1.4;
          float burn = step(0.0, vState.y) * smoothstep(30.0, 0.0, uTime - vState.y) * (1.0 - vState.x);
          totalEmissiveRadiance += vec3(2.4, 0.6, 0.12) * burn * (0.6 + 0.4 * sin(uTime * 11.0 + vLocal.y * 30.0));`);
    };
    this.mesh = new THREE.InstancedMesh(geo, mat, MAXB);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);

    const lg = new THREE.BufferGeometry();
    this.lPos = new Float32Array(1000 * 3); this.lSize = new Float32Array(1000); this.lState = new Float32Array(1000 * 2);
    this.aLState = new THREE.BufferAttribute(this.lState, 2).setUsage(THREE.DynamicDrawUsage);
    lg.setAttribute('position', new THREE.BufferAttribute(this.lPos, 3));
    lg.setAttribute('aSize', new THREE.BufferAttribute(this.lSize, 1));
    lg.setAttribute('aState', this.aLState);
    this.lightU = { uSun: planetUni.uSun, uTime: planetUni.uTime, uScale: { value: 400 }, uFade: { value: 1 } };
    this.lights = new THREE.Points(lg, new THREE.ShaderMaterial({ uniforms: this.lightU, vertexShader: LIGHT_VERT, fragmentShader: LIGHT_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.lights.frustumCulled = false;
    this.lights.renderOrder = 4;
    scene.add(this.lights);
    this.m = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.v = new THREE.Vector3(); this.s = new THREE.Vector3();
  }

  build(seed) {
    const w = this.world, r = rng32(seed * 7 + 3);
    const cand = [], N = 26000, ga = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < N; i++) {
      const y = 1 - ((i + 0.5) / N) * 2, rr = Math.sqrt(1 - y * y), th = i * ga;
      const x = Math.cos(th) * rr, z = Math.sin(th) * rr;
      if (Math.abs(y) > 0.86) continue;
      const h = w.heightAt(x, y, z);
      if (h < 0.004 || h > 0.12) continue;
      let coast = false;
      for (let k = 0; k < 6 && !coast; k++) {
        const a = k * 1.047, ox = x + Math.cos(a) * 0.03, oy = y + Math.sin(a) * 0.03, l = Math.hypot(ox, oy, z);
        if (w.heightAt(ox / l, oy / l, z / l) < 0) coast = true;
      }
      cand.push({ x, y, z, h, coast, score: r() * 0.7 + w.moistAt(x, y, z) * 0.6 + (coast ? 0.7 : 0) + (h < 0.03 ? 0.3 : 0) - Math.abs(y) * 0.4 });
    }
    cand.sort((a, b) => b.score - a.score);
    this.list = [];
    for (const c of cand) {
      if (this.list.length >= 300) break;
      if (this.list.some((o) => o.x * c.x + o.y * c.y + o.z * c.z > Math.cos(0.045))) continue;
      this.list.push(c);
    }
    // buildings
    let bi = 0;
    this.bCity = new Int32Array(MAXB); this.bDir = new Float32Array(MAXB * 3); this.bH = new Float32Array(MAXB);
    const up = new THREE.Vector3(0, 1, 0);
    this.list.forEach((c, ci) => {
      const size = 0.25 + Math.pow(r(), 2.2) * 1.1;
      c.size = size; c.rad = 0.006 + size * 0.011; c.start = bi; c.alive = 0; c.dead = false;
      const n = new THREE.Vector3(c.x, c.y, c.z);
      const t = Math.abs(c.y) < 0.99 ? new THREE.Vector3(0, 1, 0).cross(n).normalize() : new THREE.Vector3(1, 0, 0).cross(n).normalize();
      const b = n.clone().cross(t);
      const count = Math.round(6 + size * 38);
      for (let k = 0; k < count && bi < MAXB; k++) {
        const a = r() * Math.PI * 2, rr = c.rad * Math.sqrt(r()) * (0.3 + 0.7 * r());
        const d = n.clone().addScaledVector(t, Math.cos(a) * rr).addScaledVector(b, Math.sin(a) * rr).normalize();
        const gh = w.heightAt(d.x, d.y, d.z);
        if (gh < 0.001) continue;
        const centre = Math.exp(-((rr / c.rad) ** 2) * 3);
        const bh = 0.004 + (0.01 + 0.05 * size * centre) * (0.3 + r() * 0.9);
        const fw = 0.005 + r() * 0.007 * (0.6 + size * 0.4);
        this.q.setFromUnitVectors(up, d);
        this.q.multiply(new THREE.Quaternion().setFromAxisAngle(up, r() * 3));
        this.v.copy(d).multiplyScalar(R + gh - 0.002);
        this.s.set(fw, bh, fw * (0.7 + r() * 0.6));
        this.mesh.setMatrixAt(bi, this.m.compose(this.v, this.q, this.s));
        this.state[bi * 2] = 1; this.state[bi * 2 + 1] = -1;
        this.bCity[bi] = ci; this.bH[bi] = gh;
        this.bDir[bi * 3] = d.x; this.bDir[bi * 3 + 1] = d.y; this.bDir[bi * 3 + 2] = d.z;
        bi++; c.alive++;
      }
      c.end = bi; c.total = c.alive;
      c.pop = Math.round((0.05 + Math.pow(size, 2.4) * 6) * 1e6 * (0.6 + r() * 0.8));
      c.name = cityName(r);
      c.cas = 0; // share of the population killed while buildings may still stand (radiation, famine, heat)
      this.lPos[ci * 3] = c.x * (R + c.h + 0.015); this.lPos[ci * 3 + 1] = c.y * (R + c.h + 0.015); this.lPos[ci * 3 + 2] = c.z * (R + c.h + 0.015);
      this.lSize[ci] = c.rad * R * 2.6;
      this.lState[ci * 2] = 1; this.lState[ci * 2 + 1] = -1;
    });
    this.nb = bi;
    this.mesh.count = bi;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.aState.needsUpdate = true;
    this.lights.geometry.setDrawRange(0, this.list.length);
    this.lights.geometry.attributes.position.needsUpdate = true;
    this.lights.geometry.attributes.aSize.needsUpdate = true;
    this.aLState.needsUpdate = true;
    this.totalB = bi; this.aliveB = bi;
  }

  get aliveCities() { return this.list.filter((c) => !c.dead).length; }
  get population() { let p = 0; for (const c of this.list) if (c.total) p += ((c.pop * c.alive) / c.total) * (1 - c.cas); return p; }
  get totalPop() { let p = 0; for (const c of this.list) p += c.pop; return p; }

  _kill(i, burn, t) {
    if (this.state[i * 2] < 0.5) return false;
    this.state[i * 2] = 0;
    this.state[i * 2 + 1] = burn ? t + Math.random() * 2 : -1;
    const c = this.list[this.bCity[i]];
    c.alive--; this.aliveB--;
    this.dirty = true;
    return true;
  }
  _cityCheck(ci, burn, t, out) {
    const c = this.list[ci];
    const f = c.total ? (c.alive / c.total) * (1 - c.cas) : 0;
    this.lState[ci * 2] = f > 0.35 ? f : 0;
    if (burn && this.lState[ci * 2 + 1] < 0) this.lState[ci * 2 + 1] = t;
    if (!c.dead && f < 0.25) { c.dead = true; out?.push(c); }
    this.dirtyL = true;
  }

  // Destroy buildings around a direction. Returns the cities that fell.
  destroy(dir, rad, { outer = 1.8, burn = true, chance = 1 } = {}) {
    const t = this.uni.uTime.value, fallen = [], touched = new Set();
    const cosO = Math.cos(rad * outer);
    let n = 0;
    for (let i = 0; i < this.nb; i++) {
      const dt = this.bDir[i * 3] * dir.x + this.bDir[i * 3 + 1] * dir.y + this.bDir[i * 3 + 2] * dir.z;
      if (dt < cosO) continue;
      const a = Math.acos(Math.min(1, dt));
      const p = a < rad ? chance : chance * (1 - (a - rad) / (rad * (outer - 1)));
      if (Math.random() < p && this._kill(i, burn, t)) { n++; touched.add(this.bCity[i]); }
    }
    for (const ci of touched) this._cityCheck(ci, burn, t, fallen);
    return { buildings: n, fallen };
  }

  destroyCity(ci, burn) {
    const c = this.list[ci], t = this.uni.uTime.value, fallen = [];
    for (let i = c.start; i < c.end; i++) this._kill(i, burn && Math.random() < 0.8, t);
    this._cityCheck(ci, burn, t, fallen);
    return fallen.length;
  }

  // Kill people without (necessarily) touching buildings: radiation, burns, heat.
  harm(dir, rad, amount, outer = 1.5) {
    const t = this.uni.uTime.value, fallen = [], cosO = Math.cos(rad * outer);
    this.list.forEach((c, ci) => {
      if (c.cas >= 1) return; // survivors of fallen cities can still die
      const dt = c.x * dir.x + c.y * dir.y + c.z * dir.z;
      if (dt < cosO) return;
      const a = Math.acos(Math.min(1, dt));
      const k = a < rad ? 1 : 1 - (a - rad) / (rad * (outer - 1));
      c.cas = Math.min(1, c.cas + amount * k);
      this._cityCheck(ci, false, t, fallen);
    });
    return fallen;
  }
  harmCity(ci, amount) {
    const c = this.list[ci], fallen = [];
    if (c.cas >= 1) return fallen;
    c.cas = Math.min(1, c.cas + amount);
    this._cityCheck(ci, false, this.uni.uTime.value, fallen);
    return fallen;
  }
  // Global losses (famine, planet-wide heat). fn(city) gives the share killed this tick.
  harmAll(fn) {
    const t = this.uni.uTime.value, fallen = [];
    this.list.forEach((c, ci) => {
      if (c.cas >= 1 || !c.alive) return;
      c.cas = Math.min(1, c.cas + fn(c));
      this._cityCheck(ci, false, t, fallen);
    });
    return fallen;
  }

  // Buildings below the sea are lost (no fire).
  flood(sea) {
    const t = this.uni.uTime.value, touched = new Set(), fallen = [];
    for (let i = 0; i < this.nb; i++) {
      if (this.state[i * 2] > 0.5 && this.bH[i] < sea - 0.002 && this._kill(i, false, t)) touched.add(this.bCity[i]);
    }
    for (const ci of touched) this._cityCheck(ci, false, t, fallen);
    return fallen;
  }

  update() {
    if (this.dirty) { this.aState.needsUpdate = true; this.dirty = false; }
    if (this.dirtyL) { this.aLState.needsUpdate = true; this.dirtyL = false; }
  }
}
