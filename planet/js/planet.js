import * as THREE from 'three';
import { NOISE } from '../../src/glsl.js';
import { R, W, H } from './world.js';

export const RIPS = 16;

// Unit-direction cube sphere (even vertex spacing, no pole pinch).
function cubeSphere(N) {
  const pos = [], idx = [];
  const faces = [
    [[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
    [[0, 1, 0], [1, 0, 0], [0, 0, -1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
    [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
  ];
  for (const [n, u, v] of faces) {
    const base = pos.length / 3;
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
      const a = (i / N) * 2 - 1, b = (j / N) * 2 - 1;
      const x = n[0] + u[0] * a + v[0] * b, y = n[1] + u[1] * a + v[1] * b, z = n[2] + u[2] * a + v[2] * b;
      const x2 = x * x, y2 = y * y, z2 = z * z;
      pos.push(x * Math.sqrt(1 - y2 / 2 - z2 / 2 + (y2 * z2) / 3), y * Math.sqrt(1 - z2 / 2 - x2 / 2 + (z2 * x2) / 3), z * Math.sqrt(1 - x2 / 2 - y2 / 2 + (x2 * y2) / 3));
    }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const a = base + j * (N + 1) + i, b = a + 1, c = a + N + 1, d = c + 1;
      idx.push(a, b, d, a, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), R * 1.2);
  return g;
}

const COMMON = /* glsl */ `
#define PI 3.14159265
uniform sampler2D tBase, tDmg;
uniform float uR, uSea, uTime, uDust, uMagma;
uniform vec3 uSun;
uniform vec4 uRipA[${RIPS}];
uniform vec4 uRipB[${RIPS}];
vec2 uvOf(vec3 d){ return vec2(atan(d.z, d.x) / (2.0 * PI) + 0.5, asin(clamp(d.y, -1.0, 1.0)) / PI + 0.5); }
float hAt(vec3 d){ vec2 uv = uvOf(d); return texture2D(tBase, uv).r + texture2D(tDmg, uv).r; }
// x: land displacement, y: ocean displacement, z: glowing shock front
vec3 ripples(vec3 d){
  vec3 o = vec3(0.0);
  for (int i = 0; i < ${RIPS}; i++) {
    vec4 a = uRipA[i]; vec4 b = uRipB[i];
    float age = uTime - a.w;
    if (age < 0.0 || age > 45.0) continue;
    float dist = acos(clamp(dot(d, a.xyz), -1.0, 1.0)) * uR;
    float x = dist - age * b.z;
    if (x < -6.0 || x > 3.0) continue;
    float fall = 1.0 / (1.0 + dist * 0.18);
    o.x += sin(x * 3.2) * exp(-x * x * 1.2) * exp(-age * 0.45) * b.x * fall;
    o.y += (exp(-x * x * 1.6) - 0.35 * exp(-(x + 1.1) * (x + 1.1) * 1.6)) * b.y * fall * exp(-age * 0.03);
    o.z += exp(-x * x * 10.0) * b.w * exp(-age * 1.1) * fall * 0.7;
  }
  return o;
}
vec3 sunColor(){ return mix(vec3(1.0, 0.96, 0.9), vec3(0.75, 0.52, 0.36), uDust) * (1.0 - uDust * 0.65) * 1.55; }
void tbn(vec3 d, out vec3 t, out vec3 b){ t = normalize(abs(d.y) < 0.99 ? cross(vec3(0.0, 1.0, 0.0), d) : cross(vec3(1.0, 0.0, 0.0), d)); b = cross(d, t); }
`;

const TERRAIN_VERT = /* glsl */ `
${COMMON}
varying vec3 vDir; varying vec3 vPos; varying float vGlow;
void main(){
  vec3 d = normalize(position);
  vec3 rp = ripples(d);
  vec3 p = d * (uR + hAt(d) + rp.x);
  vDir = d; vPos = p; vGlow = rp.z;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const TERRAIN_FRAG = /* glsl */ `
${COMMON}
${NOISE}
uniform float uDetail;
uniform vec4 uFl[4];
varying vec3 vDir; varying vec3 vPos; varying float vGlow;
void main(){
  vec3 d = normalize(vDir);
  vec2 uv = uvOf(d);
  vec4 bs = texture2D(tBase, uv), dm = texture2D(tDmg, uv);
  float h = bs.r + dm.r;
  vec3 t, bt; tbn(d, t, bt);
  float e = 0.0045, k = 1.7 / (e * uR);
  vec3 n = normalize(d - t * (hAt(normalize(d + t * e)) - h) * k - bt * (hAt(normalize(d + bt * e)) - h) * k);
  float dn = 0.0;
  // sub-texel detail so coastlines and biome edges don't show the height map grid
  float cn = snoise(d * uR * 2.6) * 0.6 + snoise(d * uR * 7.0) * 0.4;
  h += cn * 0.012 * smoothstep(0.08, 0.0, abs(h - uSea));
  if (uDetail > 0.0) {
    dn = cn;
    n = normalize(n + (t * snoise(d * uR * 16.0 + 3.0) + bt * snoise(d * uR * 16.0 - 5.0)) * 0.12 * uDetail);
  }
  float above = h - uSea, lat = abs(d.y), m = bs.g + dn * 0.06 * uDetail;
  float temp = 1.0 - lat * 1.18 - max(above, 0.0) * 2.4 + (m - 0.5) * 0.1;
  vec3 col = mix(vec3(0.5, 0.38, 0.22), vec3(0.27, 0.23, 0.1), smoothstep(0.28, 0.45, m));
  col = mix(col, vec3(0.085, 0.2, 0.055), smoothstep(0.42, 0.56, m));
  col = mix(col, vec3(0.035, 0.11, 0.04), smoothstep(0.6, 0.74, m) * smoothstep(0.25, 0.6, temp));
  col = mix(col, vec3(0.28, 0.27, 0.22), smoothstep(0.35, 0.15, temp));
  float slope = 1.0 - dot(n, d);
  col = mix(col, vec3(0.25, 0.22, 0.2), clamp(smoothstep(0.11, 0.2, above) + smoothstep(0.05, 0.16, slope), 0.0, 1.0));
  col = mix(col, vec3(0.86, 0.89, 0.94), smoothstep(0.13, 0.03, temp));
  col = mix(col, vec3(0.62, 0.55, 0.38), smoothstep(0.01, 0.0, above));
  col = mix(col, vec3(0.1, 0.13, 0.12) * (0.55 + 0.45 * smoothstep(-0.35, 0.0, above)), smoothstep(0.0, -0.008, above));
  col *= 1.0 + dn * 0.12 * uDetail;
  col = mix(col, vec3(0.13, 0.11, 0.1), smoothstep(0.004, 0.05, -dm.r));
  col *= 1.0 - clamp(dm.b, 0.0, 1.0) * 0.8;
  col = mix(col, col * vec3(0.75, 0.85, 0.35), clamp(dm.a, 0.0, 1.0) * 0.8);

  vec3 sc = sunColor();
  float ndl = max(dot(n, uSun), 0.0);
  float day = smoothstep(-0.2, 0.12, dot(d, uSun));
  vec3 lit = col * (sc * ndl * day + vec3(0.22, 0.32, 0.55) * 0.2 * day * (1.0 - uDust * 0.6) + vec3(0.006, 0.008, 0.016));
  for (int i = 0; i < 4; i++) {
    vec3 L = uFl[i].xyz - vPos; float dd = dot(L, L);
    lit += col * vec3(1.0, 0.62, 0.32) * uFl[i].w * (0.3 + 0.7 * max(dot(n, normalize(L)), 0.0)) / (1.0 + dd * 6.0);
  }
  float heat = dm.g;
  float cr = 0.5 + 0.5 * snoise(d * uR * 12.0 + uTime * 0.05);
  vec3 em = mix(vec3(0.6, 0.05, 0.01), vec3(3.2, 1.4, 0.35), clamp(heat * cr, 0.0, 1.0)) * clamp(heat, 0.0, 1.5) * (0.35 + cr) * 0.75;
  if (uMagma > 0.0) {
    float crack = 1.0 - smoothstep(0.0, 0.16, abs(snoise(d * 5.0 + uTime * 0.02) + 0.5 * snoise(d * 13.0)));
    lit = mix(lit, lit * 0.15 + vec3(0.02, 0.01, 0.01), uMagma);
    em += (vec3(2.6, 0.7, 0.12) * crack + vec3(0.18, 0.025, 0.0)) * uMagma;
  }
  em += vec3(2.4, 1.7, 1.0) * vGlow;
  em += vec3(0.35, 0.55, 0.08) * clamp(dm.a, 0.0, 1.0) * (0.12 + 0.06 * sin(uTime * 2.0 + d.x * 40.0));
  gl_FragColor = vec4(lit + em, 1.0);
}`;

const OCEAN_VERT = /* glsl */ `
${COMMON}
varying vec3 vDir; varying vec3 vPos; varying float vWave; varying float vGlow;
void main(){
  vec3 d = normalize(position);
  float depth = uSea - hAt(d);
  vec3 rp = ripples(d);
  float w = rp.y * (1.0 + 2.8 * smoothstep(0.14, 0.0, depth));
  vec3 p = d * (uR + uSea + w + rp.x * 0.25);
  vDir = d; vPos = p; vWave = w; vGlow = rp.z;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const OCEAN_FRAG = /* glsl */ `
${COMMON}
${NOISE}
varying vec3 vDir; varying vec3 vPos; varying float vWave; varying float vGlow;
void main(){
  vec3 d = normalize(vDir);
  vec2 uv = uvOf(d);
  vec4 dm = texture2D(tDmg, uv);
  float depth = uSea - (texture2D(tBase, uv).r + dm.r);
  if (depth + vWave < -0.03) discard; // the coastline itself comes from the depth test against the terrain
  vec3 t, bt; tbn(d, t, bt);
  float tt = uTime * 0.25;
  vec3 q = d * uR;
  float nx = snoise(q * 2.5 + vec3(tt, 0.0, 0.0)) + 0.5 * snoise(q * 8.0 - vec3(0.0, tt * 2.0, 0.0));
  float ny = snoise(q * 2.5 + vec3(0.0, 4.0, tt)) + 0.5 * snoise(q * 8.0 + vec3(7.0, tt * 2.0, 0.0));
  vec3 n = normalize(d + (t * nx + bt * ny) * 0.035);
  vec3 v = normalize(cameraPosition - vPos);
  float day = smoothstep(-0.18, 0.1, dot(d, uSun));
  vec3 sc = sunColor();
  vec3 col = mix(vec3(0.003, 0.016, 0.05), vec3(0.015, 0.17, 0.21), exp(-max(depth, 0.0) * 16.0));
  float ndl = max(dot(n, uSun), 0.0);
  col *= sc * ndl * 0.9 + 0.04;
  float fres = 0.02 + 0.98 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
  col = mix(col, vec3(0.3, 0.46, 0.8) * day * (1.0 - uDust * 0.7), fres * 0.55);
  vec3 hv = normalize(uSun + v);
  float sp = pow(max(dot(n, hv), 0.0), 400.0) * 3.0 + pow(max(dot(n, hv), 0.0), 40.0) * 0.03;
  col += sc * sp * day;
  float foam = smoothstep(0.01, 0.0, depth) * (0.55 + 0.45 * sin(uTime * 1.7 + depth * 700.0));
  foam += smoothstep(0.02, 0.1, vWave);
  col = mix(col, vec3(0.85, 0.9, 0.95) * (ndl * sc * 0.45 + 0.03), clamp(foam, 0.0, 1.0) * 0.85);
  col += vec3(1.0, 0.35, 0.08) * clamp(dm.g, 0.0, 1.0) * 0.35;
  col = mix(col, col * vec3(0.8, 1.0, 0.45) + vec3(0.02, 0.035, 0.0), clamp(dm.a, 0.0, 1.0) * 0.6);
  col = mix(col, vec3(0.05, 0.045, 0.045) * (ndl + 0.1), uMagma);
  col += vec3(2.2, 1.6, 1.0) * vGlow;
  gl_FragColor = vec4(col, 1.0);
}`;

const SIMPLE_VERT = /* glsl */ `
varying vec3 vDir; varying vec3 vPos;
void main(){ vDir = normalize(position); vec4 w = modelMatrix * vec4(position, 1.0); vPos = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;

const CLOUD_FRAG = /* glsl */ `
${NOISE}
uniform vec3 uSun; uniform float uTime, uDust, uFade, uMagma;
varying vec3 vDir; varying vec3 vPos;
void main(){
  vec3 d = normalize(vDir);
  float a = uTime * 0.006;
  vec3 q = vec3(d.x * cos(a) - d.z * sin(a), d.y, d.x * sin(a) + d.z * cos(a));
  vec3 w = q + 0.18 * vec3(snoise(q * 1.3), snoise(q * 1.3 + 7.0), 0.0);
  float n = snoise(w * 2.2) * 0.5 + snoise(w * 5.0 + 3.0) * 0.27 + snoise(w * 11.0 - 2.0) * 0.14 + snoise(w * 23.0) * 0.07;
  n += 0.1 * cos(abs(d.y) * 11.0) - 0.04 + uDust * 0.35;
  float c = smoothstep(0.06, 0.42, n);
  float day = smoothstep(-0.12, 0.35, dot(d, uSun));
  vec3 col = vec3(0.92) * (day * 1.05 + 0.012);
  col = mix(col, col * vec3(0.42, 0.36, 0.3), uDust);
  col = mix(col, vec3(0.5, 0.12, 0.03) * (0.4 + day), uMagma);
  gl_FragColor = vec4(col, c * 0.9 * uFade);
}`;

const ATMO_FRAG = /* glsl */ `
uniform vec3 uSun; uniform float uR, uRa, uDust, uMagma, uOn;
varying vec3 vDir; varying vec3 vPos;
vec2 rs(vec3 ro, vec3 rd, float r){ float b = dot(ro, rd), c = dot(ro, ro) - r * r, h = b * b - c; if (h < 0.0) return vec2(-1.0); h = sqrt(h); return vec2(-b - h, -b + h); }
void main(){
  vec3 ro = cameraPosition, rd = normalize(vPos - ro);
  vec2 ta = rs(ro, rd, uRa);
  if (ta.y < 0.0) discard;
  float t0 = max(ta.x, 0.0), t1 = ta.y;
  vec2 tp = rs(ro, rd, uR);
  if (tp.x > 0.0) t1 = min(t1, tp.x);
  float dt = (t1 - t0) / 6.0;
  vec3 sum = vec3(0.0); float od = 0.0;
  for (int i = 0; i < 6; i++) {
    vec3 p = ro + rd * (t0 + dt * (float(i) + 0.5));
    float hh = clamp((length(p) - uR) / (uRa - uR), 0.0, 1.0);
    float dens = exp(-hh * 4.5) * dt;
    float mu = dot(normalize(p), uSun);
    float sunAmt = smoothstep(-0.28, 0.25, mu);
    vec3 tint = mix(vec3(1.0, 0.42, 0.18), vec3(1.0), smoothstep(-0.05, 0.35, mu));
    sum += dens * sunAmt * tint; od += dens;
  }
  vec3 ray = mix(vec3(0.22, 0.48, 1.0), vec3(0.55, 0.42, 0.3), uDust);
  float mie = pow(max(dot(rd, uSun), 0.0), 10.0);
  vec3 col = sum * (ray * 1.25 + vec3(1.0, 0.82, 0.6) * mie * 0.8) * 0.5;
  col += vec3(1.0, 0.22, 0.04) * od * uMagma * 0.35;
  gl_FragColor = vec4(col * uOn, 1.0);
}`;

const STAMP_FRAG = /* glsl */ `
#define PI 3.14159265
uniform sampler2D tPrev; uniform float uDecay, uDecayA; uniform int uCount;
uniform vec4 uSA[8]; uniform vec4 uSB[8]; uniform vec4 uSC[8];
varying vec2 vUv;
float arcDist(vec3 p, vec3 a, vec3 b){
  vec3 n = cross(a, b); float ln = length(n);
  if (ln < 1e-6) return acos(clamp(dot(p, a), -1.0, 1.0));
  n /= ln;
  float dn = dot(p, n);
  vec3 q = normalize(p - n * dn);
  if (dot(cross(a, q), n) >= 0.0 && dot(cross(q, b), n) >= 0.0) return asin(min(1.0, abs(dn)));
  return min(acos(clamp(dot(p, a), -1.0, 1.0)), acos(clamp(dot(p, b), -1.0, 1.0)));
}
void main(){
  vec4 c = texture2D(tPrev, vUv);
  c.g *= uDecay;
  c.a *= uDecayA;
  float lon = (vUv.x - 0.5) * 2.0 * PI, lat = (vUv.y - 0.5) * PI;
  vec3 p = vec3(cos(lat) * cos(lon), sin(lat), cos(lat) * sin(lon));
  for (int i = 0; i < 8; i++) {
    if (i >= uCount) break;
    vec4 A = uSA[i], B = uSB[i], C = uSC[i];
    int kind = int(A.w + 0.5);
    float dist = (kind == 2 || kind == 4) ? arcDist(p, A.xyz, B.xyz) : acos(clamp(dot(p, A.xyz), -1.0, 1.0));
    float x = dist / B.w;
    if (kind == 0) {
      if (x < 1.7) c.r += -C.x * max(0.0, 1.0 - x * x) + C.x * C.w * exp(-pow((x - 1.0) / 0.22, 2.0));
      c.g += C.y * max(0.0, 1.0 - x * x * 0.9);
      c.b = max(c.b, C.z * smoothstep(3.0, 1.0, x));
    } else if (kind == 1) {
      if (x < 1.0) c.r += C.x * pow(1.0 - x, 1.5);
      c.g += C.y * max(0.0, 1.0 - x * 3.0);
    } else if (kind == 2) {
      if (x < 1.0) c.r += -C.x * (1.0 - x * x);
      c.g += C.y * max(0.0, 1.0 - x * x);
      c.b = max(c.b, C.z * smoothstep(2.5, 1.0, x));
    } else if (kind == 4) {
      // radioactive fallout plume (alpha channel)
      c.a = max(c.a, C.y * smoothstep(1.0, 0.15, x));
    } else {
      c.g += C.y * max(0.0, 1.0 - x);
      c.b = max(c.b, C.z * smoothstep(1.0, 0.3, x));
    }
  }
  c.r = max(c.r, -0.6); c.g = clamp(c.g, 0.0, 2.0); c.a = clamp(c.a, 0.0, 1.0);
  gl_FragColor = c;
}`;

export class Planet {
  constructor(renderer, scene, world, { detail = 144 } = {}) {
    this.renderer = renderer; this.world = world;
    this.group = new THREE.Group();
    scene.add(this.group);

    const halfOpts = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.ClampToEdgeWrapping, depthBuffer: false, stencilBuffer: false };
    this.rtA = new THREE.WebGLRenderTarget(W, H, halfOpts);
    this.rtB = new THREE.WebGLRenderTarget(W, H, halfOpts);
    this.baseData = new Uint16Array(W * H * 4);
    this.baseTex = new THREE.DataTexture(this.baseData, W, H, THREE.RGBAFormat, THREE.HalfFloatType);
    Object.assign(this.baseTex, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.ClampToEdgeWrapping, generateMipmaps: false });

    this.uni = {
      tBase: { value: this.baseTex }, tDmg: { value: this.rtA.texture },
      uR: { value: R }, uSea: { value: 0 }, uTime: { value: 0 }, uDust: { value: 0 }, uMagma: { value: 0 },
      uSun: { value: new THREE.Vector3(1, 0.2, 0.3).normalize() },
      uRipA: { value: Array.from({ length: RIPS }, () => new THREE.Vector4(0, 1, 0, -1000)) },
      uRipB: { value: Array.from({ length: RIPS }, () => new THREE.Vector4()) },
      uDetail: { value: 0 },
      uFl: { value: Array.from({ length: 4 }, () => new THREE.Vector4()) },
    };
    this.ripI = 0; this.flI = 0;

    this.terrain = new THREE.Mesh(cubeSphere(detail), new THREE.ShaderMaterial({ uniforms: this.uni, vertexShader: TERRAIN_VERT, fragmentShader: TERRAIN_FRAG }));
    this.terrain.frustumCulled = false;
    this.ocean = new THREE.Mesh(cubeSphere(Math.round(detail * 0.6)), new THREE.ShaderMaterial({ uniforms: this.uni, vertexShader: OCEAN_VERT, fragmentShader: OCEAN_FRAG }));
    this.ocean.frustumCulled = false;
    this.cloudU = { uSun: this.uni.uSun, uTime: this.uni.uTime, uDust: this.uni.uDust, uMagma: this.uni.uMagma, uFade: { value: 1 } };
    this.clouds = new THREE.Mesh(new THREE.SphereGeometry(R + 0.16, 96, 64), new THREE.ShaderMaterial({ uniforms: this.cloudU, vertexShader: SIMPLE_VERT, fragmentShader: CLOUD_FRAG, transparent: true, depthWrite: false }));
    this.clouds.renderOrder = 2;
    this.atmoU = { uSun: this.uni.uSun, uR: { value: R }, uRa: { value: R * 1.05 }, uDust: this.uni.uDust, uMagma: this.uni.uMagma, uOn: { value: 1 } };
    this.atmo = new THREE.Mesh(new THREE.SphereGeometry(R * 1.05, 96, 64), new THREE.ShaderMaterial({ uniforms: this.atmoU, vertexShader: SIMPLE_VERT, fragmentShader: ATMO_FRAG, side: THREE.BackSide, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending }));
    this.atmo.renderOrder = 9;
    this.group.add(this.terrain, this.ocean, this.clouds, this.atmo);

    // fullscreen stamp pass over the damage map
    this.stampU = {
      tPrev: { value: null }, uDecay: { value: 1 }, uDecayA: { value: 1 }, uCount: { value: 0 },
      uSA: { value: Array.from({ length: 8 }, () => new THREE.Vector4()) },
      uSB: { value: Array.from({ length: 8 }, () => new THREE.Vector4()) },
      uSC: { value: Array.from({ length: 8 }, () => new THREE.Vector4()) },
    };
    this.quadScene = new THREE.Scene();
    this.quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quadScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: this.stampU, depthTest: false, depthWrite: false,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: STAMP_FRAG,
    })));
    this.queue = [];
    this.hotUntil = 0; this.radUntil = 0;
  }

  // Upload a freshly generated world and wipe all damage.
  load() {
    const w = this.world, half = THREE.DataUtils.toHalfFloat;
    for (let t = 0; t < W * H; t++) { this.baseData[t * 4] = half(w.base[t]); this.baseData[t * 4 + 1] = half(w.moist[t]); this.baseData[t * 4 + 2] = 0; this.baseData[t * 4 + 3] = 0; }
    this.baseTex.needsUpdate = true;
    this.clearDamage();
  }
  clearDamage() {
    const r = this.renderer, prev = r.getRenderTarget(), cc = r.getClearColor(new THREE.Color()), ca = r.getClearAlpha();
    r.setClearColor(0x000000, 0);
    for (const rt of [this.rtA, this.rtB]) { r.setRenderTarget(rt); r.clear(true, false, false); }
    r.setRenderTarget(prev); r.setClearColor(cc, ca);
    this.world.dmg.fill(0);
    this.queue.length = 0;
    this.hotUntil = 0; this.radUntil = 0;
    this.uni.tDmg.value = this.rtA.texture;
    for (const a of this.uni.uRipA.value) a.w = -1000;
    this.uni.uMagma.value = 0; this.uni.uDust.value = 0;
  }

  // kind: 0 crater, 1 raise, 2 trench (a→b), 3 heat+scorch. Directions are unit vectors (arrays).
  stamp(s) {
    s = { depth: 0, heat: 0, scorch: 0, rim: 0.3, b: s.a, ...s };
    this.world.applyStamp(s);
    this.queue.push(s);
    if (s.heat > 0) this.hotUntil = this.uni.uTime.value + 40;
    if (s.kind === 4) this.radUntil = this.uni.uTime.value + 200;
  }

  ripple(dir, { land = 0, ocean = 0, speed = 3, glow = 0, delay = 0 }) {
    this.uni.uRipA.value[this.ripI].set(dir.x, dir.y, dir.z, this.uni.uTime.value + delay);
    this.uni.uRipB.value[this.ripI].set(land, ocean, speed, glow);
    this.ripI = (this.ripI + 1) % RIPS;
  }

  flash(pos, intensity) {
    this.uni.uFl.value[this.flI].set(pos.x, pos.y, pos.z, intensity);
    this.flI = (this.flI + 1) % 4;
  }

  _pass(decay, decayA = 1) {
    const r = this.renderer, prev = r.getRenderTarget();
    const n = Math.min(8, this.queue.length);
    for (let i = 0; i < n; i++) {
      const s = this.queue[i];
      this.stampU.uSA.value[i].set(s.a[0], s.a[1], s.a[2], s.kind);
      this.stampU.uSB.value[i].set(s.b[0], s.b[1], s.b[2], s.r);
      this.stampU.uSC.value[i].set(s.depth, s.heat, s.scorch, s.rim);
    }
    this.queue.splice(0, n);
    this.stampU.uCount.value = n;
    this.stampU.uDecay.value = decay;
    this.stampU.uDecayA.value = decayA;
    this.stampU.tPrev.value = this.rtA.texture;
    r.setRenderTarget(this.rtB);
    r.render(this.quadScene, this.quadCam);
    r.setRenderTarget(prev);
    [this.rtA, this.rtB] = [this.rtB, this.rtA];
    this.uni.tDmg.value = this.rtA.texture;
  }

  update(dt, t) {
    this.uni.uTime.value = t;
    for (const f of this.uni.uFl.value) f.w *= Math.exp(-dt * 3);
    const hot = t < this.hotUntil || t < this.radUntil;
    if (this.queue.length || hot) {
      this._pass(Math.exp(-dt * 0.12), Math.exp(-dt * 0.012));
      while (this.queue.length) this._pass(1);
    }
  }
}
