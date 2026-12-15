import * as THREE from 'three';
import { G, SP, HALF, VH, BASE, T, K, cellX, cellOf, generate } from './gen.js';

export const RIPS = 16;
export const MAXV = 20000;
const WAVE_SPEED = 6.0;
const FLOOR = BASE - 2.0; // deepest a crater can go

// Shock rings travelling through the ground (the "waves" effect), shared by ground and buildings.
const QUAKE = /* glsl */ `
uniform float uTime, uBuild, uPowerOn;
uniform vec4 uRip[${RIPS}];
float quake(vec2 p){
  float h = 0.0;
  for (int i = 0; i < ${RIPS}; i++) {
    vec4 r = uRip[i];
    float age = uTime - r.z;
    if (age < 0.0 || age > 4.5) continue;
    float x = length(p - r.xy) - age * ${WAVE_SPEED.toFixed(1)};
    h += sin(x * 2.4) * exp(-x * x * 0.4) * exp(-age * 0.85) * r.w;
  }
  return h;
}`;

const hash = (n) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };

export class City {
  constructor(scene, hooks) {
    this.hooks = hooks; // { debris(x,y,z,vx,vy,vz,color,heat) → bool, dust(x,y,z,amount) }
    this.uni = {
      uTime: { value: 0 }, uBuild: { value: 1 }, uPowerOn: { value: 1 },
      uRip: { value: Array.from({ length: RIPS }, () => new THREE.Vector4(0, 0, -100, 0)) },
    };
    this.ripI = 0;
    this._buildGround(scene);
    this._buildVoxels(scene);
    this.colTop = new Float32Array(G * G);
    this.tmpCol = new THREE.Color();
    this.dirtyCols = new Set();
    this.recent = 0;
  }

  // ---------------------------------------------------------------- meshes
  _buildGround(scene) {
    const N = G * G;
    const geo = new THREE.BoxGeometry(SP * 0.96, 1, SP * 0.96);
    geo.translate(0, 0.5, 0);
    this.gH = new Float32Array(N);
    this.gC = new Float32Array(N * 3);
    this.gS = new Float32Array(N * 3); // scorch, heat, lamp
    this.aH = new THREE.InstancedBufferAttribute(this.gH, 1).setUsage(THREE.DynamicDrawUsage);
    this.aS = new THREE.InstancedBufferAttribute(this.gS, 3).setUsage(THREE.DynamicDrawUsage);
    this.aC = new THREE.InstancedBufferAttribute(this.gC, 3);
    geo.setAttribute('aH', this.aH); geo.setAttribute('aS', this.aS); geo.setAttribute('aC', this.aC);
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0.0 });
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.uni);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>
          ${QUAKE}
          attribute float aH; attribute vec3 aC; attribute vec3 aS;
          varying vec3 vC; varying vec3 vS; varying float vY; varying float vDepth; varying vec2 vUv2; varying float vTop;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vec2 gp = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
          float top = aH + quake(gp) * 0.5;
          transformed.y = mix(${(FLOOR - 0.4).toFixed(2)}, top, position.y);
          vC = aC; vS = aS; vY = transformed.y; vDepth = ${BASE.toFixed(2)} - aH; vUv2 = uv; vTop = normal.y;`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
          uniform float uPowerOn;
          varying vec3 vC; varying vec3 vS; varying float vY; varying float vDepth; varying vec2 vUv2; varying float vTop;`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          vec3 gc = mix(vC, vec3(0.20, 0.13, 0.09), smoothstep(0.02, 0.15, vDepth));
          gc *= 1.0 - vS.x * 0.82;
          gc *= 1.0 - smoothstep(${BASE.toFixed(2)}, ${(BASE - 0.9).toFixed(2)}, vY) * 0.65;
          diffuseColor.rgb = gc;`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          float heat = vS.y;
          vec3 lava = mix(vec3(0.8, 0.08, 0.01), vec3(2.8, 1.3, 0.35), heat * heat);
          totalEmissiveRadiance += lava * heat * (0.45 + 0.55 * step(0.5, vTop)) * 1.7;
          float ld = length(vUv2 - 0.5);
          totalEmissiveRadiance += vec3(2.4, 1.6, 0.75) * vS.z * step(0.5, vTop) * smoothstep(0.34, 0.08, ld) * uPowerOn;`);
    };
    const mesh = new THREE.InstancedMesh(geo, mat, N);
    const m = new THREE.Matrix4();
    for (let i = 0; i < G; i++) for (let j = 0; j < G; j++) mesh.setMatrixAt(i * G + j, m.makeTranslation(cellX(i), 0, cellX(j)));
    mesh.frustumCulled = false;
    scene.add(mesh);
    this.ground = mesh;

    // endless ground around the map (a square hole so craters stay visible)
    const shape = new THREE.Shape([new THREE.Vector2(-120, -120), new THREE.Vector2(120, -120), new THREE.Vector2(120, 120), new THREE.Vector2(-120, 120)]);
    shape.holes.push(new THREE.Path([new THREE.Vector2(-HALF, -HALF), new THREE.Vector2(-HALF, HALF), new THREE.Vector2(HALF, HALF), new THREE.Vector2(HALF, -HALF)]));
    const outer = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshStandardMaterial({ color: 0x161c18, roughness: 1 }));
    outer.rotation.x = -Math.PI / 2; outer.position.y = BASE;
    scene.add(outer);
  }

  _buildVoxels(scene) {
    const geo = new THREE.BoxGeometry(SP * 0.97, VH * 0.97, SP * 0.97);
    this.vState = new Float32Array(MAXV * 2); // alive, scorch
    this.vInfo = new Float32Array(MAXV * 3);  // building seed, lit fraction, kind
    this.vCol = new Float32Array(MAXV * 3);
    this.aState = new THREE.InstancedBufferAttribute(this.vState, 2).setUsage(THREE.DynamicDrawUsage);
    this.aInfo = new THREE.InstancedBufferAttribute(this.vInfo, 3);
    this.aCol = new THREE.InstancedBufferAttribute(this.vCol, 3);
    geo.setAttribute('aState', this.aState); geo.setAttribute('aInfo', this.aInfo); geo.setAttribute('aCol', this.aCol);
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.75, metalness: 0.1, envMapIntensity: 0.9 });
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.uni);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>
          ${QUAKE}
          attribute vec2 aState; attribute vec3 aInfo; attribute vec3 aCol;
          varying vec2 vState; varying vec3 vInfo; varying vec3 vCol; varying vec2 vUv2; varying vec3 vObjN; varying vec3 vIP;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
          float q = quake(ip.xz);
          float rise = smoothstep(aInfo.x * 0.6, aInfo.x * 0.6 + 0.4, uBuild);
          float above = ip.y - ${BASE.toFixed(2)};
          transformed.y += q * 0.5 - (1.0 - rise) * (above + ${(VH).toFixed(2)});
          float sway = q * above * 0.09;
          transformed.x += sway * sin(aInfo.x * 41.0);
          transformed.z += sway * cos(aInfo.x * 41.0);
          vState = aState; vInfo = aInfo; vCol = aCol * mix(0.55, 1.0, smoothstep(0.0, 1.0, above)); vUv2 = uv; vObjN = normal; vIP = ip;`)
        .replace('#include <project_vertex>', `#include <project_vertex>
          if (aState.x < 0.5) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
          uniform float uPowerOn, uTime;
          varying vec2 vState; varying vec3 vInfo; varying vec3 vCol; varying vec2 vUv2; varying vec3 vObjN; varying vec3 vIP;
          float h13(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          float isTree = step(2.5, vInfo.z), isGlass = step(0.5, vInfo.z) * step(vInfo.z, 1.5);
          float side = step(abs(vObjN.y), 0.5) * (1.0 - isTree);
          float wx = fract(vUv2.x * 2.0);
          float win = side * step(0.2, wx) * step(wx, 0.8) * step(0.26, vUv2.y) * step(vUv2.y, 0.82);
          win = max(win, side * isGlass * 0.6);
          float wh = h13(vIP * 17.31 + vObjN * 5.7 + floor(vUv2.x * 2.0));
          float lit = step(wh, vInfo.y) * win * (1.0 - step(0.15, vState.y));
          vec3 bc = mix(vCol, vec3(0.03, 0.04, 0.06), win * 0.8);
          bc *= 1.0 - vState.y * 0.85;
          diffuseColor.rgb = bc;`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          roughnessFactor = mix(roughnessFactor, 0.12, win);`)
        .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
          metalnessFactor = mix(metalnessFactor, 0.85, win * (0.4 + 0.6 * isGlass));`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          vec3 wc = mix(vec3(1.0, 0.66, 0.32), vec3(0.62, 0.8, 1.0), step(0.72, fract(wh * 13.7)));
          float flick = 0.85 + 0.15 * step(0.5, fract(sin(uTime * 0.7 + wh * 90.0) * 3.0));
          totalEmissiveRadiance += wc * lit * 1.05 * flick * uPowerOn;`);
    };
    const mesh = new THREE.InstancedMesh(geo, mat, MAXV);
    mesh.frustumCulled = false;
    mesh.count = 0;
    scene.add(mesh);
    this.voxels = mesh;
    this.vx = new Float32Array(MAXV); this.vy = new Float32Array(MAXV); this.vz = new Float32Array(MAXV);
  }

  // ---------------------------------------------------------------- (re)build
  build(seed) {
    const c = generate(seed);
    this.data = c;
    this.buildings = c.buildings;
    const n = Math.min(c.n, MAXV);
    this.n = n;
    this.alive = new Uint8Array(n).fill(1);
    this.total = n; this.destroyed = 0; this.loss = 0;
    this.totalValue = 0;
    const m = new THREE.Matrix4(), col = this.tmpCol;
    for (let v = 0; v < n; v++) {
      const x = cellX(c.vi[v]), y = BASE + (c.vk[v] + 0.5) * VH, z = cellX(c.vj[v]);
      this.vx[v] = x; this.vy[v] = y; this.vz[v] = z;
      this.voxels.setMatrixAt(v, m.makeTranslation(x, y, z));
      const b = c.buildings[c.vb[v]];
      this.vState[v * 2] = 1; this.vState[v * 2 + 1] = 0;
      this.vInfo[v * 3] = b.seed; this.vInfo[v * 3 + 1] = c.vk[v] === 0 ? Math.min(0.75, b.lit + 0.25) : b.lit; this.vInfo[v * 3 + 2] = b.kind;
      col.setHex(c.vcol[v]);
      this.vCol[v * 3] = col.r; this.vCol[v * 3 + 1] = col.g; this.vCol[v * 3 + 2] = col.b;
      this.totalValue += c.vval[v];
    }
    this.voxels.count = n;
    this.voxels.instanceMatrix.needsUpdate = true;
    this.aState.needsUpdate = this.aInfo.needsUpdate = this.aCol.needsUpdate = true;
    for (const b of this.buildings) {
      b.alive = b.count; b.dead = false; b.dx = 0; b.dz = 0;
      b.cx = cellX(b.i0) + (b.w - 1) * SP / 2; b.cz = cellX(b.j0) + (b.d - 1) * SP / 2;
      b.top = BASE + b.h * VH;
    }

    // ground
    this.cellB = new Int32Array(G * G).fill(-1);
    this.buildings.forEach((b, bi) => {
      for (let a = 0; a < b.w; a++) for (let d = 0; d < b.d; d++) this.cellB[(b.i0 + a) * G + b.j0 + d] = bi;
    });
    const colors = { [T.ROAD]: 0x24272e, [T.WALK]: 0x4a4c52, [T.LOT]: 0x3b3a3d, [T.PARK]: 0x2f5a30 };
    for (let i = 0; i < G; i++) for (let j = 0; j < G; j++) {
      const k = i * G + j;
      this.gH[k] = BASE;
      col.setHex(colors[c.cell[k]]).multiplyScalar(0.9 + hash(k) * 0.2);
      // contact shadow next to buildings
      let occ = 0;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const ii = i + di, jj = j + dj;
        if (ii >= 0 && jj >= 0 && ii < G && jj < G && this.cellB[ii * G + jj] >= 0 && this.cellB[k] < 0) occ++;
      }
      col.multiplyScalar(1 - occ * 0.12);
      this.gC[k * 3] = col.r; this.gC[k * 3 + 1] = col.g; this.gC[k * 3 + 2] = col.b;
      this.gS[k * 3] = 0; this.gS[k * 3 + 1] = 0; this.gS[k * 3 + 2] = c.lamp[k];
    }
    this.aH.needsUpdate = this.aS.needsUpdate = this.aC.needsUpdate = true;
    this.hot = false;
    for (let k = 0; k < G * G; k++) this._recalcCol(k);
    this.maxTop = BASE + 32 * VH;
    for (const r of this.uni.uRip.value) r.set(0, 0, -100, 0);
    this.uni.uBuild.value = 0;
  }

  // ---------------------------------------------------------------- queries
  inMap(x, z) { return Math.abs(x) < HALF && Math.abs(z) < HALF; }
  cellAt(x, z) {
    const i = cellOf(x), j = cellOf(z);
    return i < 0 || j < 0 || i >= G || j >= G ? -1 : i * G + j;
  }
  groundAt(x, z) { const c = this.cellAt(x, z); return c < 0 ? BASE : this.gH[c]; }
  surfaceAt(x, z) { const c = this.cellAt(x, z); return c < 0 ? BASE : this.colTop[c]; }

  _recalcCol(c) {
    const bi = this.cellB[c];
    let top = this.gH[c];
    if (bi >= 0) {
      const b = this.buildings[bi], a = Math.floor(c / G) - b.i0, d = (c % G) - b.j0;
      for (let k = b.h - 1; k >= 0; k--) {
        const v = b.grid[(k * b.w + a) * b.d + d];
        if (v >= 0 && v < this.n && this.alive[v]) { top = Math.max(top, BASE + (k + 1) * VH); break; }
      }
    }
    this.colTop[c] = top;
  }

  // March a ray through the height field (ground + buildings).
  raycast(ray, out) {
    const o = ray.origin, d = ray.direction;
    if (d.y > -0.01) return null;
    let t = o.y > this.maxTop ? (this.maxTop - o.y) / d.y : 0;
    const step = SP * 0.35;
    let prev = t;
    for (let n = 0; n < 700; n++) {
      const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t;
      if (y < FLOOR - 1) return null;
      if (y <= this.surfaceAt(x, z)) {
        let lo = prev, hi = t;
        for (let s = 0; s < 6; s++) {
          const mid = (lo + hi) / 2;
          if (o.y + d.y * mid <= this.surfaceAt(o.x + d.x * mid, o.z + d.z * mid)) hi = mid; else lo = mid;
        }
        return out.set(o.x + d.x * hi, o.y + d.y * hi, o.z + d.z * hi);
      }
      prev = t; t += step;
    }
    return null;
  }

  addRipple(x, z, s, delay = 0) {
    this.uni.uRip.value[this.ripI].set(x, z, this.uni.uTime.value + delay, s);
    this.ripI = (this.ripI + 1) % RIPS;
  }

  // ---------------------------------------------------------------- destruction
  _kill(v, vx, vy, vz, heat, quiet) {
    if (!this.alive[v]) return;
    this.alive[v] = 0;
    this.vState[v * 2] = 0;
    this.dirtyV = true;
    this.destroyed++;
    this.loss += this.data.vval[v];
    this.recent += 1;
    const b = this.buildings[this.data.vb[v]];
    b.alive--;
    this.dirtyCols.add(this.data.vi[v] * G + this.data.vj[v]);
    const c = this.tmpCol.setRGB(this.vCol[v * 3], this.vCol[v * 3 + 1], this.vCol[v * 3 + 2]).multiplyScalar(1 - this.vState[v * 2 + 1] * 0.8);
    if (quiet || !this.hooks.debris(this.vx[v], this.vy[v], this.vz[v], vx, vy, vz, c, heat)) {
      if (hash(v * 3.1 + this.destroyed) < 0.35) this.hooks.dust(this.vx[v], this.vy[v], this.vz[v], 1);
    }
  }

  // Destroy voxels inside a sphere and fling them outward. Returns affected buildings.
  blast(x, y, z, R, power, heat = 0.6) {
    const touched = new Set();
    const R2 = R * 1.25;
    this.buildings.forEach((b, bi) => {
      if (b.alive <= 0) return;
      const hx = (b.w * SP) / 2, hz = (b.d * SP) / 2;
      const dx = Math.max(0, Math.abs(x - b.cx) - hx), dz = Math.max(0, Math.abs(z - b.cz) - hz);
      const dy = Math.max(0, y - b.top, BASE - y);
      if (dx * dx + dy * dy + dz * dz > R2 * R2) return;
      let hit = false;
      for (let v = b.start; v < b.start + b.count && v < this.n; v++) {
        if (!this.alive[v]) continue;
        const ex = this.vx[v] - x, ey = (this.vy[v] - y) * 0.85, ez = this.vz[v] - z;
        const d = Math.sqrt(ex * ex + ey * ey + ez * ez) || 0.001;
        const thr = R * (0.8 + 0.4 * hash(v));
        if (d < thr) {
          const f = 1 - d / thr, sp = 0.8 + power * f * 1.3 + Math.random() * 0.8;
          this._kill(v, (ex / d) * sp, (ey / d) * sp * 0.6 + 1.2 + Math.random() * power * 0.35, (ez / d) * sp, heat * (0.4 + f), false);
          hit = true;
        } else if (d < thr * 1.7) {
          const s = 1 - (d - thr) / (thr * 0.7);
          if (s > this.vState[v * 2 + 1]) { this.vState[v * 2 + 1] = Math.min(1, s); this.dirtyV = true; }
        }
      }
      if (hit) { b.dx = b.cx - x; b.dz = b.cz - z; touched.add(bi); }
    });
    return touched;
  }

  // Dig a crater in the ground, heat it up and undermine buildings standing on it.
  crater(x, z, Rc, depth, heat) {
    const touched = new Set();
    const ci = cellOf(x), cj = cellOf(z), rr = Math.ceil((Rc * 1.9) / SP);
    for (let i = ci - rr; i <= ci + rr; i++) for (let j = cj - rr; j <= cj + rr; j++) {
      if (i < 0 || j < 0 || i >= G || j >= G) continue;
      const k = i * G + j, d = Math.hypot(cellX(i) - x, cellX(j) - z);
      if (d < Rc) {
        const f = 1 - (d / Rc) ** 2;
        this.gH[k] = Math.max(FLOOR, this.gH[k] - depth * f * (0.8 + 0.4 * hash(k + depth)));
        this.gS[k * 3 + 1] = Math.max(this.gS[k * 3 + 1], heat * f);
        this.gS[k * 3 + 2] = 0;
        this.hot = true;
      } else if (d < Rc * 1.3) {
        this.gH[k] += depth * 0.12 * (1 - (d - Rc) / (Rc * 0.3)); // raised rim
      }
      if (d < Rc * 1.9) this.gS[k * 3] = Math.max(this.gS[k * 3], Math.min(1, 1.25 - d / (Rc * 1.9)));
      if (d < Rc * 1.3) {
        const bi = this.cellB[k];
        if (bi >= 0 && BASE - this.gH[k] > 0.08) { // undermined: knock out the bottom floor
          const b = this.buildings[bi], a = i - b.i0, dd = j - b.j0, v = b.grid[a * b.d + dd];
          if (v >= 0 && v < this.n && this.alive[v]) { this._kill(v, (cellX(i) - x) * 2, 2, (cellX(j) - z) * 2, 0.3, false); touched.add(bi); }
        }
        this.dirtyCols.add(k);
      }
    }
    this.aH.needsUpdate = this.aS.needsUpdate = true;
    return touched;
  }

  // Ground scorch + random bumps (earthquake fault lines)
  shakeGround(x, z, R, amount) {
    for (let k = 0; k < G * G; k++) {
      const i = Math.floor(k / G), j = k % G, d = Math.hypot(cellX(i) - x, cellX(j) - z);
      if (d > R) continue;
      const f = 1 - d / R;
      this.gH[k] = Math.max(FLOOR, this.gH[k] + (hash(k * 7.7 + amount) - 0.55) * amount * f);
      this.dirtyCols.add(k);
    }
    this.aH.needsUpdate = true;
  }

  // Everything still standing in this building comes down, toppling away from the blast.
  collapse(bi, push = 1, dust = true) {
    const b = this.buildings[bi];
    if (b.alive <= 0) return;
    const len = Math.hypot(b.dx, b.dz) || 1, nx = b.dx / len, nz = b.dz / len;
    const quiet = b.alive > 140 ? 1 - 140 / b.alive : 0;
    for (let v = b.start; v < b.start + b.count && v < this.n; v++) {
      if (!this.alive[v]) continue;
      const k = this.data.vk[v];
      const tip = k * 0.11 * push;
      this._kill(v, nx * tip + (Math.random() - 0.5) * 0.3, -0.2 - Math.random() * 0.4, nz * tip + (Math.random() - 0.5) * 0.3, 0, Math.random() < quiet);
    }
    if (dust) this.hooks.dust(b.cx, BASE + 0.2, b.cz, 8 + Math.min(30, b.count / 6), b.w * SP);
    b.dead = true;
  }

  // Structural check: voxels not connected to an intact ground floor fall.
  settle(set) {
    for (const bi of set) {
      const b = this.buildings[bi];
      if (b.alive <= 0) continue;
      const { w, d, h, grid } = b;
      let base = 0, baseAlive = 0;
      const seen = new Uint8Array(w * d * h), stack = [];
      for (let a = 0; a < w; a++) for (let c = 0; c < d; c++) {
        const v = grid[a * d + c];
        if (v < 0) continue;
        base++;
        if (v < this.n && this.alive[v]) { baseAlive++; seen[a * d + c] = 1; stack.push(a * d + c); }
      }
      if (base > 1 && baseAlive / base < 0.4) { this.collapse(bi, 1.3); continue; }
      while (stack.length) {
        const s = stack.pop(), k = Math.floor(s / (w * d)), a = Math.floor((s % (w * d)) / d), c = s % d;
        const nb = [[a + 1, c, k], [a - 1, c, k], [a, c + 1, k], [a, c - 1, k], [a, c, k + 1], [a, c, k - 1]];
        for (const [na, nc, nk] of nb) {
          if (na < 0 || nc < 0 || nk < 0 || na >= w || nc >= d || nk >= h) continue;
          const id = (nk * w + na) * d + nc;
          if (seen[id]) continue;
          const v = grid[id];
          if (v < 0 || v >= this.n || !this.alive[v]) continue;
          seen[id] = 1; stack.push(id);
        }
      }
      const len = Math.hypot(b.dx, b.dz) || 1, nx = b.dx / len, nz = b.dz / len;
      for (let id = 0; id < grid.length; id++) {
        const v = grid[id];
        if (v < 0 || v >= this.n || !this.alive[v] || seen[id]) continue;
        this._kill(v, nx * 0.4 + (Math.random() - 0.5) * 0.15, -0.1, nz * 0.4 + (Math.random() - 0.5) * 0.15, 0, false);
      }
    }
  }

  // Schedule building-level damage riding the shock wave (quake / nuke).
  wave(x, z, r0, r1, chance, push, t0) {
    const ev = [];
    this.buildings.forEach((b, bi) => {
      if (b.alive <= 0) return;
      const d = Math.hypot(b.cx - x, b.cz - z);
      if (d < r0 || d > r1) return;
      const tall = Math.min(1, b.h / 22);
      const p = chance(d, tall, b);
      if (Math.random() > p) return;
      b.dx = b.cx - x; b.dz = b.cz - z;
      ev.push({ t: t0 + d / WAVE_SPEED, bi, push });
    });
    return ev;
  }

  scorchAll(x, z, R, amount) {
    for (let v = 0; v < this.n; v++) {
      if (!this.alive[v]) continue;
      const d = Math.hypot(this.vx[v] - x, this.vz[v] - z);
      if (d < R) this.vState[v * 2 + 1] = Math.max(this.vState[v * 2 + 1], amount * (1 - d / R));
    }
    for (let k = 0; k < G * G; k++) {
      const d = Math.hypot(cellX(Math.floor(k / G)) - x, cellX(k % G) - z);
      if (d < R) { this.gS[k * 3] = Math.max(this.gS[k * 3], amount * (1 - d / R)); this.gS[k * 3 + 2] *= d / R > 0.6 ? 1 : 0; }
    }
    this.dirtyV = true; this.aS.needsUpdate = true;
  }

  // ---------------------------------------------------------------- per frame
  update(dt, t) {
    this.uni.uTime.value = t;
    if (this.uni.uBuild.value < 1) this.uni.uBuild.value = Math.min(1, this.uni.uBuild.value + dt / 2.4);
    if (this.dirtyCols.size) { for (const c of this.dirtyCols) this._recalcCol(c); this.dirtyCols.clear(); }
    if (this.dirtyV) { this.aState.needsUpdate = true; this.dirtyV = false; }
    if (this.hot) {
      let any = false;
      const f = Math.exp(-dt * 0.22);
      for (let k = 0; k < G * G; k++) {
        const h = this.gS[k * 3 + 1];
        if (h > 0.004) { this.gS[k * 3 + 1] = h * f; any = true; }
      }
      this.aS.needsUpdate = true;
      this.hot = any;
    }
  }
}
