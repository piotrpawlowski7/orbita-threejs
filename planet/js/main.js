import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { World, R } from './world.js';
import { Planet } from './planet.js';
import { Cities } from './cities.js';
import { FX } from './fx.js';
import { Arsenal, WEAPONS } from './weapons.js';
import { Shatter } from './shatter.js';
import { makeNoise } from './noise.js';
import { Sfx } from '../../boom/js/sfx.js';

const $ = (id) => document.getElementById(id);
const app = $('app'), canvas = $('c');

// ---------------------------------------------------------------- renderer
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
const DPR = Math.min(window.devicePixelRatio || 1, 2);

const FinalShader = {
  uniforms: {
    tDiffuse: { value: null }, uTime: { value: 0 }, uAberr: { value: 0.002 }, uFade: { value: 1 }, uFlash: { value: 0 },
    uRes: { value: new THREE.Vector2(1, 1) }, uBH: { value: new THREE.Vector3(0.5, 0.5, 0) }, uBHa: { value: 0 },
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime, uAberr, uFade, uFlash, uBHa; uniform vec2 uRes; uniform vec3 uBH; varying vec2 vUv;
    void main(){
      vec2 uv = vUv;
      if (uBHa > 0.0) {
        // gravitational lensing around the black hole
        vec2 asp = vec2(uRes.x / uRes.y, 1.0);
        vec2 d = (uv - uBH.xy) * asp; float r = length(d) + 1e-4;
        float rs = uBH.z;
        uv -= (d / r) * (rs * rs * 2.2 / r) * uBHa / asp * smoothstep(rs * 0.9, rs * 1.6, r);
      }
      vec2 c = uv - 0.5; float r2 = dot(c, c);
      vec2 off = c * uAberr * (0.5 + r2 * 3.0);
      vec3 col = vec3(texture2D(tDiffuse, uv + off).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv - off).b);
      if (uBHa > 0.0) {
        vec2 d = (vUv - uBH.xy) * vec2(uRes.x / uRes.y, 1.0);
        col *= mix(1.0, smoothstep(uBH.z * 0.85, uBH.z * 1.05, length(d)), uBHa);
      }
      col *= 1.0 - r2 * 0.8;
      float n = fract(sin(dot(vUv * uRes + fract(uTime) * 91.7, vec2(12.9898, 78.233))) * 43758.5453);
      col += (n - 0.5) * 0.025;
      col = mix(col, vec3(1.0, 0.97, 0.92), uFlash);
      gl_FragColor = vec4(col * (1.0 - uFade), 1.0);
    }`,
};

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 200);
const composer = new EffectComposer(renderer);
const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.55, 0.4, 1.05);
const finalPass = new ShaderPass(FinalShader);
composer.addPass(new RenderPass(scene, camera));
composer.addPass(bloom);
composer.addPass(new OutputPass());
composer.addPass(finalPass);

// ---------------------------------------------------------------- sky: stars, milky way, sun disc
const SKY_FRAG = /* glsl */ `
uniform vec3 uSun; uniform float uDust;
varying vec3 vP;
float h(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
void main(){
  vec3 d = normalize(vP);
  vec3 c = vec3(0.0015, 0.002, 0.005);
  vec3 band = normalize(vec3(0.3, 1.0, 0.45));
  float b = exp(-pow(dot(d, band) * 3.2, 2.0));
  c += vec3(0.035, 0.03, 0.05) * b;
  for (int i = 0; i < 2; i++) {
    float sc = i == 0 ? 90.0 : 200.0;
    vec3 p = d * sc, g = floor(p);
    float s = h(g + float(i) * 7.0);
    float thr = i == 0 ? 0.93 : 0.9 - b * 0.08;
    vec3 jit = vec3(h(g + 1.3), h(g + 2.7), h(g + 4.1)) - 0.5;
    float r = length(p - g - 0.5 - jit * 0.5);
    float pt = exp(-r * r * (i == 0 ? 260.0 : 500.0));
    c += mix(vec3(1.0, 0.85, 0.7), vec3(0.75, 0.85, 1.0), h(g + 5.0)) * step(thr, s) * pt * (0.5 + 2.0 * h(g + 3.1)) * (i == 0 ? 2.2 : 0.9);
  }
  float sd = dot(d, uSun);
  c += vec3(4.0, 3.6, 3.0) * smoothstep(0.99955, 0.9997, sd) * 6.0;
  c += vec3(1.0, 0.75, 0.45) * pow(max(sd, 0.0), 300.0) * 1.5 + vec3(0.5, 0.35, 0.2) * pow(max(sd, 0.0), 18.0) * 0.12;
  gl_FragColor = vec4(c, 1.0);
}`;
const skyU = { uSun: null, uDust: null };
const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), new THREE.ShaderMaterial({
  uniforms: skyU, side: THREE.BackSide, depthWrite: false, depthTest: false,
  vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: SKY_FRAG,
}));
sky.renderOrder = -10; sky.frustumCulled = false;
scene.add(sky);

const sunLight = new THREE.DirectionalLight(0xfff2e0, 2.4);
scene.add(sunLight, sunLight.target);
const hemi = new THREE.HemisphereLight(0x405080, 0x101010, 0.25);
scene.add(hemi);

// ---------------------------------------------------------------- world
const world = new World();
let seed = +new URLSearchParams(location.search).get('seed') || (Math.random() * 1e6) | 0;
world.generate(seed);
const planet = new Planet(renderer, scene, world);
planet.load();
skyU.uSun = planet.uni.uSun; skyU.uDust = planet.uni.uDust;
const cities = new Cities(scene, world, planet.uni);
cities.build(seed);
const fx = new FX(scene);
const sfx = new Sfx();

// moon
const moon = (() => {
  const g = new THREE.IcosahedronGeometry(1, 5), p = g.attributes.position, n = makeNoise(77);
  const cols = [];
  for (let i = 0; i < p.count; i++) {
    const v = new THREE.Vector3().fromBufferAttribute(p, i);
    const k = n(v.x * 3, v.y * 3, v.z * 3) * 0.5 + n(v.x * 8, v.y * 8, v.z * 8) * 0.25;
    const crater = Math.max(0, n(v.x * 5 + 9, v.y * 5, v.z * 5) - 0.45);
    v.multiplyScalar(1 + k * 0.03 - crater * 0.12);
    p.setXYZ(i, v.x, v.y, v.z);
    const c = 0.42 + k * 0.18 - crater * 0.5;
    cols.push(c, c * 0.98, c * 0.95);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
  m.scale.setScalar(2.4);
  scene.add(m);
  return m;
})();
let moonA = 2.2;

// ---------------------------------------------------------------- camera: globe trackball
const cam = {
  q: new THREE.Quaternion(), alt: 80, altT: 80, vx: 0, vy: 0,
  tiltOn: true,
  rotate(dx, dy) {
    const d = this.dist();
    const span = Math.min(3, (2 * d * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / R);
    const k = span / Math.max(300, app.clientHeight);
    this._rot(dx * k, dy * k);
    this.vx = dx * k; this.vy = dy * k;
  },
  _rot(ax, ay) {
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.q), right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.q);
    const q1 = new THREE.Quaternion().setFromAxisAngle(up, -ax), q2 = new THREE.Quaternion().setFromAxisAngle(right, -ay);
    this.q.premultiply(q1).premultiply(q2).normalize();
  },
  dist() { return this.alt; },
  zoom(f) { this.altT = THREE.MathUtils.clamp(this.altT / f, 0.22, 70); },
  lookAt(dir) {
    // keep north roughly up
    const z = dir.clone().normalize(), worldUp = new THREE.Vector3(0, 1, 0);
    const x = worldUp.clone().cross(z); if (x.lengthSq() < 1e-4) x.set(1, 0, 0); x.normalize();
    const y = z.clone().cross(x);
    this.q.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
  },
  update(dt, dragging) {
    if (!dragging) {
      const k = Math.exp(-dt * 4);
      this.vx *= k; this.vy *= k;
      if (Math.abs(this.vx) + Math.abs(this.vy) > 1e-5) this._rot(this.vx * dt * 60, this.vy * dt * 60);
    }
    this.alt += (this.altT - this.alt) * (1 - Math.exp(-dt * 8));
    const n = new THREE.Vector3(0, 0, 1).applyQuaternion(this.q), up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.q);
    const ground = shattered ? 0 : Math.max(world.heightAt(n.x, n.y, n.z), planet.uni.uSea.value);
    const target = n.clone().multiplyScalar(R + (ground > 0 ? ground : 0) * Math.min(1, 3 / (this.alt + 0.5)));
    const tilt = this.tiltOn ? 1.05 * (1 - THREE.MathUtils.smoothstep(this.alt, 0.3, 5)) : 0;
    const off = n.clone().multiplyScalar(Math.cos(tilt)).addScaledVector(up, -Math.sin(tilt)).multiplyScalar(this.alt);
    camera.position.copy(target).add(off);
    camera.up.copy(up.clone().multiplyScalar(Math.cos(tilt)).addScaledVector(n, Math.sin(tilt)));
    camera.lookAt(target);
    // keep the camera above the ground
    const cd = camera.position.clone().normalize(), cr = camera.position.length();
    const gh = R + Math.max(world.heightAt(cd.x, cd.y, cd.z), planet.uni.uSea.value) + 0.05;
    if (!shattered && cr < gh) camera.position.multiplyScalar(gh / cr);
    const d = camera.position.length();
    camera.near = Math.max(0.004, Math.min(1, (d - R - 0.4) * 0.5));
    camera.far = d + R + 80;
    camera.updateProjectionMatrix();
    sky.position.copy(camera.position);
    sky.scale.setScalar(camera.far * 0.9);
  },
};

// ---------------------------------------------------------------- game state + API for the weapon modules
let shakeAmp = 0, quakeAmp = 0, quakeUntil = 0, timeScale = 1, slowUntil = 0, slowToggle = false, flashV = 0, fade = 1;
let shattered = false, dust = 0, magmaV = 0, energy = 0, fallenCount = 0;
const pendingFallen = [];
let popScale = 1;
const raycaster = new THREE.Raycaster();
const g = {
  scene, camera, world, planet, cities, fx, sfx, moon, time: 0,
  get shattered() { return shattered; }, set shattered(v) { shattered = v; },
  toast: showToast, pop,
  report(list, kind) {
    for (const c of list) { if (c.reported) continue; c.reported = true; c.kind = kind; pendingFallen.push(c); fallenCount++; }
  },
  addEnergy(mt) { energy += mt; },
  addDust(v) { dust = Math.min(1.2, dust + v); },
  zoomOut(alt) { cam.altT = Math.max(cam.altT, alt); },
  shake(v, pos) {
    const d = camera.position.distanceTo(pos);
    shakeAmp = Math.min(1.5, shakeAmp + v * (6 / (6 + d)));
  },
  quakeShake(dur, amp) { quakeUntil = g.time + dur; quakeAmp = Math.max(quakeAmp, amp); },
  flash(v) { flashV = Math.max(flashV, v); },
  slowmo(dur) { slowUntil = performance.now() / 1000 + dur; },
  magma(v) { magmaV = Math.max(magmaV, v); },
  buzz(p) { try { if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(p); } catch { /* not supported */ } },
  camRight() { return new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion); },
  camUp() { return new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion); },
  visible(pos) {
    const toCam = camera.position.clone().sub(pos).normalize();
    return pos.clone().normalize().dot(toCam) > -0.05 ? 1 : 0.25;
  },
  pick,
  setPlanetVisible(v) {
    for (const m of [planet.terrain, planet.ocean, planet.clouds, planet.atmo, cities.mesh, cities.lights]) m.visible = v;
    if (v) planet.clouds.visible = cloudsOn;
  },
  restore() { restore(); },
};
const arsenal = new Arsenal(g);
const shatter = new Shatter(g);
g.shatter = shatter;

// Ray against the displaced planet (heightfield march inside a thin shell).
function pick(ndc) {
  raycaster.setFromCamera(ndc, camera);
  const o = raycaster.ray.origin, d = raycaster.ray.direction;
  const sea = planet.uni.uSea.value;
  const hit = (r) => { const b = o.dot(d), c = o.lengthSq() - r * r, h = b * b - c; return h < 0 ? null : [-b - Math.sqrt(h), -b + Math.sqrt(h)]; };
  const outer = hit(R + 0.42);
  if (!outer) return null;
  const inner = hit(R + Math.min(sea, -0.36) - 0.02);
  const t0 = Math.max(0, outer[0]), t1 = inner && inner[0] > 0 ? inner[0] : outer[1];
  const p = new THREE.Vector3();
  const f = (t) => { p.copy(o).addScaledVector(d, t); const l = p.length(); return l - (R + Math.max(sea, world.heightAt(p.x / l, p.y / l, p.z / l))); };
  const steps = 96;
  let prevT = t0, prevF = f(t0);
  for (let i = 1; i <= steps; i++) {
    const t = t0 + ((t1 - t0) * i) / steps, v = f(t);
    if (v <= 0) {
      let a = prevT, b = t;
      for (let k = 0; k < 8; k++) { const m = (a + b) / 2; if (f(m) > 0) a = m; else b = m; }
      return p.copy(o).addScaledVector(d, b).clone();
    }
    prevT = t; prevF = v;
  }
  return null;
}

// ---------------------------------------------------------------- resolution
let quality = 1;
function applyResolution() {
  const w = app.clientWidth, h = app.clientHeight;
  const pr = Math.max(0.5, Math.min(DPR, 1.6) * quality);
  renderer.setPixelRatio(pr);
  renderer.setSize(w, h, false);
  composer.setPixelRatio(pr);
  composer.setSize(w, h);
  finalPass.uniforms.uRes.value.set(w * pr, h * pr);
  camera.aspect = w / h;
  camera.setViewOffset(w, h, 0, h * 0.1, w, h);
  camera.fov = w / h < 0.6 ? 50 : 42;
  camera.updateProjectionMatrix();
  const scale = (h * pr) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
  fx.setScale(scale);
  cities.lightU.uScale.value = scale;
}
new ResizeObserver(applyResolution).observe(app);
applyResolution();

// ---------------------------------------------------------------- UI: weapons + their parameters
const P = {};
for (const w of WEAPONS) { P[w.id] = {}; for (const p of w.params) P[w.id][p.k] = p.v; }
let weapon = 'asteroid';
const wbar = $('weapons');
WEAPONS.forEach((w) => {
  const b = document.createElement('button');
  b.dataset.id = w.id;
  const ic = document.createElement('span');
  ic.textContent = w.icon;
  b.append(ic, document.createTextNode(w.name));
  b.addEventListener('click', () => selectWeapon(w.id));
  wbar.appendChild(b);
});
function buildParams() {
  const w = WEAPONS.find((x) => x.id === weapon), card = $('params');
  card.replaceChildren();
  const info = document.createElement('div');
  info.className = 'info';
  const syncInfo = () => { info.textContent = w.info ? w.info(P[weapon]) : ''; info.hidden = !w.info; };
  for (const p of w.params) {
    const label = document.createElement('label');
    const name = document.createElement('span'); name.textContent = p.label;
    const input = document.createElement('input');
    Object.assign(input, { type: 'range', min: p.min, max: p.max, step: p.step || 1, value: P[weapon][p.k] });
    const val = document.createElement('b');
    const sync = () => {
      P[weapon][p.k] = +input.value;
      input.style.setProperty('--p', `${((input.value - p.min) / (p.max - p.min)) * 100}%`);
      val.textContent = p.fmt(+input.value);
      syncInfo();
    };
    input.addEventListener('input', sync);
    sync();
    label.append(name, input, val);
    card.appendChild(label);
  }
  card.appendChild(info);
  syncInfo();
}
function selectWeapon(id) {
  weapon = id;
  [...wbar.children].forEach((b) => b.classList.toggle('on', b.dataset.id === id));
  wbar.querySelector('.on')?.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: 'smooth' });
  buildParams();
  showHint(WEAPONS.find((w) => w.id === id).hint);
  sfx.click();
}

// world panel
let cloudsOn = true, daySpeed = 2;
const seaEl = $('sea'), dayEl = $('day');
const fmtSea = (v) => { const m = Math.round(v * 25000); return `${m > 0 ? '+' : ''}${Math.abs(m) >= 1000 ? (m / 1000).toFixed(1) + ' km' : m + ' m'}`; };
function syncRange(el) { el.style.setProperty('--p', `${((el.value - el.min) / (el.max - el.min)) * 100}%`); }
seaEl.addEventListener('input', () => {
  const v = +seaEl.value;
  planet.uni.uSea.value = v;
  $('vSea').textContent = fmtSea(v);
  syncRange(seaEl);
});
seaEl.addEventListener('change', () => {
  const v = +seaEl.value;
  const lost = cities.flood(v);
  g.report(lost, 'flood');
  if (v > 0.02) showToast(lost.length ? `🌊 Woda zalała ${lost.length} miast` : '🌊 Poziom morza rośnie');
  else if (v < -0.05) showToast('🏜️ Oceany wysychają — szelf wychodzi na wierzch');
});
dayEl.addEventListener('input', () => { daySpeed = +dayEl.value; $('vDay').textContent = daySpeed === 0 ? 'stop' : `${daySpeed}×`; syncRange(dayEl); });
$('clouds').addEventListener('click', () => { cloudsOn = !cloudsOn; planet.clouds.visible = cloudsOn && !shattered; $('clouds').classList.toggle('on', cloudsOn); sfx.click(); });
$('tilt').addEventListener('click', () => { cam.tiltOn = !cam.tiltOn; $('tilt').classList.toggle('on', cam.tiltOn); sfx.click(); });
$('newp').addEventListener('click', () => {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  world.generate(seed);
  planet.load();
  restore();
  showToast('🌍 Nowa planeta');
});
[seaEl, dayEl].forEach((el) => { el.dispatchEvent(new Event('input')); });

const panels = { params: $('cfg'), worldp: $('wbtn') };
function togglePanel(id) {
  for (const [pid, btn] of Object.entries(panels)) {
    const on = pid === id ? $(pid).classList.contains('hide') : false;
    $(pid).classList.toggle('hide', !on);
    btn.classList.toggle('on', on);
  }
  sfx.click();
}
$('cfg').addEventListener('click', () => togglePanel('params'));
$('wbtn').addEventListener('click', () => togglePanel('worldp'));
$('slow').addEventListener('click', () => { slowToggle = !slowToggle; $('slow').classList.toggle('on', slowToggle); sfx.click(); });
$('snd').addEventListener('click', () => { sfx.setOn(!sfx.on); $('snd').textContent = sfx.on ? '🔊' : '🔇'; });
$('repair').addEventListener('click', () => {
  if (shatter.repair()) { arsenal.clear(); showToast('🧲 Składanie planety…'); return; }
  restore();
  showToast('🌱 Planeta naprawiona');
});

function restore() {
  arsenal.clear(); fx.clear(); shatter.reset();
  planet.clearDamage();
  cities.build(seed);
  popScale = 8.1e9 / cities.totalPop;
  cities.flood(planet.uni.uSea.value);
  for (const c of cities.list) c.reported = c.dead;
  moon.visible = true;
  shattered = false; dust = 0; magmaV = 0; energy = 0; fallenCount = 0; pendingFallen.length = 0; milestones.clear();
  g.setPlanetVisible(true);
  sfx.rumble(2, 0.3);
}

let hintTimer;
function showHint(text) {
  const h = $('hint'); h.textContent = text; h.style.opacity = 0.9;
  clearTimeout(hintTimer); hintTimer = setTimeout(() => (h.style.opacity = 0), 4500);
}
// Toasts queue up so that quick successive messages (physics explanations) can all be read.
let toastTimer, toastShownAt = -1e9;
const toastQ = [];
function showToast(text) {
  if (toastQ.includes(text)) return;
  toastQ.push(text);
  if (toastQ.length > 3) toastQ.shift();
  pumpToast();
}
function pumpToast() {
  const now = performance.now();
  if (!toastQ.length) return;
  if (now - toastShownAt < 2000) { clearTimeout(toastTimer); toastTimer = setTimeout(pumpToast, 2000 - (now - toastShownAt)); return; }
  const t = $('toast'); t.textContent = toastQ.shift(); t.classList.add('show');
  toastShownAt = now;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { if (toastQ.length) pumpToast(); else t.classList.remove('show'); }, 2800);
}
let quietUntil = 0;
function pop(text, cls = '') {
  if (cls !== 'warn') for (const old of $('pops').querySelectorAll('.pop:not(.warn)')) old.remove();
  else for (const old of $('pops').querySelectorAll('.pop.warn')) old.remove();
  if (cls === 'nuke') quietUntil = performance.now() + 2500;
  const el = document.createElement('div');
  el.className = `pop ${cls}`;
  el.textContent = text;
  $('pops').appendChild(el);
  setTimeout(() => el.remove(), 1800);
}

// ---------------------------------------------------------------- score / HUD
const milestones = new Set();
let shownPop = 0, shownE = 0, flushT = 0;
const fmtPop = (p) => (p >= 1e9 ? `${(p / 1e9).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} mld`
  : p >= 1e6 ? `${(p / 1e6).toLocaleString('pl-PL', { maximumFractionDigits: 1 })} mln` : p >= 1000 ? `${Math.round(p / 1000).toLocaleString('pl-PL')} tys.` : '0');
const fmtE = (mt) => {
  if (mt <= 0) return '0 t TNT';
  const u = [[1e24, 'Qt'], [1e21, 'Rt'], [1e18, 'Yt'], [1e15, 'Zt'], [1e12, 'Et'], [1e9, 'Pt'], [1e6, 'Tt'], [1e3, 'Gt'], [1, 'Mt'], [1e-3, 'kt']];
  for (const [v, n] of u) if (mt >= v) return `${(mt / v).toLocaleString('pl-PL', { maximumFractionDigits: mt / v < 10 ? 1 : 0 })} ${n} TNT`;
  return `${Math.round(mt * 1e6)} t TNT`;
};
function updateHud(dt) {
  const popNow = cities.population * popScale, total = cities.totalPop * popScale;
  if (!shownPop) shownPop = popNow;
  shownPop += (popNow - shownPop) * (1 - Math.exp(-dt * 4));
  shownE += (energy - shownE) * (1 - Math.exp(-dt * 4));
  $('popn').textContent = fmtPop(shownPop);
  const pct = total ? (shownPop / total) * 100 : 0;
  $('bar').style.width = `${pct}%`;
  $('ener').textContent = fmtE(shownE);
  $('cities').textContent = `${cities.aliveCities}/${cities.list.length}`;
  flushT += dt;
  if (pendingFallen.length && flushT > 0.9) {
    flushT = 0;
    const list = pendingFallen.splice(0);
    const ICON = { flood: '🌊', rad: '☢️', famine: '🌾', heat: '🔥' };
    const icon = ICON[list[list.length - 1].kind] || '💀';
    if (performance.now() > quietUntil) {
      if (list.length === 1) pop(`${icon} ${list[0].name}`, 'warn');
      else if (list.length < 8) pop(`${icon} ${list.length} ${list.length < 5 ? 'miasta upadły' : 'miast upadło'}`, '');
      else pop(`☠️ ${list.length} MIAST!`, 'big');
    }
  }
  const lost = 100 - (total ? (popNow / total) * 100 : 0);
  for (const [m, text] of [[10, 'Cywilizacja w szoku'], [33, 'Jedna trzecia ludzkości zginęła'], [66, 'Ocalały tylko niedobitki'], [99, 'Ludzkość wymarła · ⟲ Napraw']]) {
    if (lost >= m && !milestones.has(m)) { milestones.add(m); showToast(`${Math.round(lost)}% · ${text}`); }
  }
  if (dust > 0.45 && !milestones.has('dust')) { milestones.add('dust'); showToast('🌫️ Pył i sadza zasłaniają słońce — zima'); }
  climate(dt);
}

// Global aftermath: dust/soot cools the planet, harvests fail, people starve everywhere.
let climT = 0, famineOn = false;
function climate(dt) {
  climT += dt * timeScale;
  if (climT < 0.5) return;
  const step = climT; climT = 0;
  famineOn = dust > 0.3 && !shattered;
  if (famineOn) {
    const rate = (dust - 0.3) * 0.016 * step;
    g.report(cities.harmAll((c) => rate * (0.5 + Math.abs(c.y) * 1.2)), 'famine');
    if (!milestones.has('famine')) { milestones.add('famine'); showToast('🌾 Nieurodzaje — głód zabija na całym świecie'); }
  }
  const st = [];
  if (arsenal.war) st.push('🚀 wojna');
  if (dust > 0.3) st.push('🌫️ zima');
  if (famineOn) st.push('🌾 głód');
  if (g.time < planet.radUntil - 140) st.push('☢️ skażenie');
  if (planet.uni.uMagma.value > 0.3) st.push('🌋 magma');
  if (arsenal.bh) st.push('⚫ dziura');
  $('cond').textContent = st.join(' · ');
}

// ---------------------------------------------------------------- input
// 1 finger: tap = fire, drag = rotate the globe (laser: drag = cut). 2 fingers: rotate + pinch zoom.
const pointers = new Map();
let gesture = null, prevMulti = null, holdTimer = 0, downAt = null;
const ndcOf = (x, y) => {
  const r = canvas.getBoundingClientRect();
  return new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
};
const multi = () => {
  const p = [...pointers.values()];
  if (p.length < 2) return null;
  return { cx: (p[0].x + p[1].x) / 2, cy: (p[0].y + p[1].y) / 2, d: Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) || 1 };
};
function aimRadius(pt) {
  const p = P[weapon];
  switch (weapon) {
    case 'asteroid': { const s = 0.04 + p.size * 0.035; return (0.008 + s * 0.11) * (0.75 + p.speed * 0.05) * R * 1.3; }
    case 'meteors': return p.spread * 0.012 * R + 0.1;
    case 'nuke': { const s = 0.05 + p.yield * 0.028; return s * 1.8 + (p.heads > 1 ? p.spread * 0.005 * Math.sqrt(p.heads) * R : 0); }
    case 'quake': return Math.min(4, (0.05 + p.mag * 0.035) * R);
    case 'volcano': return (0.016 + p.size * 0.006) * R * 1.6;
    case 'blackhole': return 0.3 + p.mass * 0.08;
    case 'moon': return 4.2;
    default: return 0.3;
  }
}
function showAim(ndc) {
  const hit = pick(ndc);
  if (!hit) { fx.hideReticle(); return; }
  fx.showReticle(hit, hit.clone().normalize(), aimRadius());
}
function fireAt(ndc) {
  const hit = pick(ndc);
  if (!hit) return;
  arsenal.fire(weapon, hit.clone().normalize(), P[weapon]);
}

canvas.addEventListener('pointerdown', (e) => {
  sfx.unlock();
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  cam.vx = cam.vy = 0;
  if (e.button === 2 || e.shiftKey) { gesture = 'rotate'; return; }
  if (pointers.size === 1) {
    downAt = { x: e.clientX, y: e.clientY };
    if (weapon === 'laser' && !shattered) { gesture = 'laser'; arsenal.laserDown(ndcOf(e.clientX, e.clientY)); return; }
    gesture = 'pending';
    clearTimeout(holdTimer);
    holdTimer = setTimeout(() => { if (gesture === 'pending') { gesture = 'aim'; showAim(ndcOf(downAt.x, downAt.y)); } }, 280);
  } else {
    if (gesture === 'laser') arsenal.laserUp();
    fx.hideReticle(); clearTimeout(holdTimer);
    gesture = 'multi'; prevMulti = multi();
  }
});
canvas.addEventListener('pointermove', (e) => {
  const p = pointers.get(e.pointerId);
  if (!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  p.x = e.clientX; p.y = e.clientY;
  if (gesture === 'pending' && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 9) { gesture = 'rotate'; clearTimeout(holdTimer); }
  if (gesture === 'rotate') cam.rotate(dx, dy);
  else if (gesture === 'aim') showAim(ndcOf(e.clientX, e.clientY));
  else if (gesture === 'laser') arsenal.laserMove(ndcOf(e.clientX, e.clientY));
  else if (gesture === 'multi') {
    const m = multi();
    if (m && prevMulti) { cam.rotate(m.cx - prevMulti.cx, m.cy - prevMulti.cy); cam.zoom(m.d / prevMulti.d); }
    prevMulti = m;
  }
});
const endPointer = (e) => {
  if (!pointers.has(e.pointerId)) return;
  pointers.delete(e.pointerId);
  clearTimeout(holdTimer);
  if (gesture === 'laser') arsenal.laserUp();
  if ((gesture === 'pending' || gesture === 'aim') && e.type === 'pointerup') fireAt(ndcOf(e.clientX, e.clientY));
  fx.hideReticle();
  if (pointers.size === 0) gesture = null;
  else if (gesture === 'multi') prevMulti = multi();
};
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('wheel', (e) => { e.preventDefault(); cam.zoom(Math.exp(-e.deltaY * 0.0015)); }, { passive: false });
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('dblclick', (e) => e.preventDefault());

// ---------------------------------------------------------------- loop
const perf = { acc: 0, n: 0, fpsAcc: 0, fpsN: 0, warm: -2 };
function perfFrame(dt) {
  perf.fpsAcc += dt; perf.fpsN++;
  if (perf.fpsAcc > 0.5) { $('fps').textContent = `${Math.round(perf.fpsN / perf.fpsAcc)} fps`; perf.fpsAcc = perf.fpsN = 0; }
  if ((perf.warm += dt) < 0) return;
  perf.acc += dt; perf.n++;
  if (perf.acc > 1.5) {
    const fps = perf.n / perf.acc; perf.acc = perf.n = 0;
    if (fps < 40 && quality > 0.5) { quality *= 0.85; applyResolution(); }
  }
}

let last = performance.now(), sunA = 0.9;
const camOff = new THREE.Vector3(), bhV = new THREE.Vector3();
function frame(fixedDt) {
  const now = performance.now();
  const dt = fixedDt ?? Math.min((now - last) / 1000, 0.1); last = now;
  const target = slowToggle ? 0.25 : now / 1000 < slowUntil ? 0.3 : 1;
  timeScale += (target - timeScale) * (1 - Math.exp(-dt * (target < timeScale ? 12 : 3)));
  const gdt = dt * timeScale;
  g.time += gdt;

  // sun + moon
  sunA += gdt * daySpeed * 0.02;
  planet.uni.uSun.value.set(Math.cos(sunA), 0.28, Math.sin(sunA)).normalize();
  sunLight.position.copy(planet.uni.uSun.value).multiplyScalar(60);
  sunLight.intensity = 2.0 * (1 - Math.min(0.85, dust) * 0.7);
  if (moon.visible && !arsenal.moonFall) {
    moonA += gdt * 0.012;
    moon.position.set(Math.cos(moonA) * 58, Math.sin(moonA * 0.7) * 8, Math.sin(moonA) * 58);
    moon.rotation.y = -moonA;
  }

  // slow global processes
  dust = Math.max(0, dust - gdt * 0.006);
  if (shatter.state !== 'charge') magmaV = Math.max(0, magmaV - gdt * 0.006);
  planet.uni.uDust.value += (Math.min(0.85, dust) - planet.uni.uDust.value) * (1 - Math.exp(-dt * 1.5));
  planet.uni.uMagma.value = Math.min(1, magmaV * 1.2);
  planet.uni.uDetail.value = THREE.MathUtils.smoothstep(6 - cam.alt, 0, 3);
  planet.cloudU.uFade.value = THREE.MathUtils.smoothstep(cam.alt, 1.5, 7);
  planet.atmoU.uOn.value = 1;
  fx.dust = planet.uni.uDust.value;

  arsenal.update(gdt, P);
  shatter.update(gdt);
  planet.update(gdt, g.time);
  cities.update();
  fx.update(gdt, g.time);

  cam.update(dt, gesture === 'rotate' || gesture === 'multi');
  if (g.time < quakeUntil) shakeAmp = Math.max(shakeAmp, quakeAmp * Math.min(1, (quakeUntil - g.time) / 1.5));
  else quakeAmp = 0;
  shakeAmp *= Math.exp(-dt * 4);
  if (shakeAmp > 0.002) {
    camOff.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(shakeAmp * 0.04 * (cam.alt + 0.3));
    camera.position.add(camOff);
    camera.updateMatrixWorld();
  }
  flashV *= Math.exp(-dt * 2.2);
  fade = Math.max(0, fade - dt * 1.2);

  // black hole lensing
  const u = finalPass.uniforms;
  if (arsenal.bh && (shattered || arsenal.bh.pos.length() > R + 0.05)) {
    bhV.copy(arsenal.bh.pos).project(camera);
    const dist = camera.position.distanceTo(arsenal.bh.pos);
    const rsScreen = (arsenal.bh.lens / dist) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / 2;
    u.uBH.value.set(bhV.x * 0.5 + 0.5, bhV.y * 0.5 + 0.5, rsScreen * 2.2);
    u.uBHa.value = bhV.z < 1 ? arsenal.diskU.uA.value : 0;
  } else u.uBHa.value = 0;

  updateHud(dt);
  u.uTime.value = now / 1000;
  u.uAberr.value = 0.0015 + Math.min(0.03, shakeAmp * 0.03);
  u.uFlash.value = Math.min(1, flashV);
  u.uFade.value = fade * fade;
  composer.render(dt);
  perfFrame(dt);
}

// altitude at which the whole globe fits the narrow (horizontal) field of view
function fitAlt() {
  const v = THREE.MathUtils.degToRad(camera.fov / 2), hz = Math.atan(Math.tan(v) * camera.aspect);
  return Math.min(60, (R * 1.12) / Math.sin(Math.min(v, hz)) - R);
}

// ---------------------------------------------------------------- start
restore();
const start = cities.list[0];
cam.lookAt(new THREE.Vector3(start.x, start.y, start.z).applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.25));
sunA = Math.atan2(start.z, start.x) + 0.9;
selectWeapon('asteroid');
renderer.setAnimationLoop(() => frame());
$('start').addEventListener('click', () => {
  sfx.unlock();
  $('intro').classList.add('gone');
  cam.altT = fitAlt();
  showHint(WEAPONS[0].hint);
});

// Debug handle (console)
window.planet = {
  renderer, scene, camera, world, planet, cities, fx, arsenal, shatter, cam, P, g,
  step(n = 1, dt = 1 / 60) { for (let i = 0; i < n; i++) frame(dt); },
  fire(id, ndcX = 0, ndcY = 0) { const w = weapon; weapon = id; fireAt(new THREE.Vector2(ndcX, ndcY)); weapon = w; },
  select: selectWeapon, pick,
  daylight() { const c = camera.position; sunA = Math.atan2(c.z, c.x) + 0.5; frame(0); },
};
