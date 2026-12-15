import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Rig, rayFrom } from '../../src/rig.js';
import { City } from './city.js';
import { FX } from './fx.js';
import { Debris } from './debris.js';
import { Sfx } from './sfx.js';
import { Arsenal, WEAPONS, KG, KT } from './weapons.js';

const $ = (id) => document.getElementById(id);
const app = $('app'), canvas = $('c');

// ---------------------------------------------------------------- renderer
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
const DPR = Math.min(window.devicePixelRatio || 1, 2);

const FinalShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uAberr: { value: 0.002 }, uFade: { value: 0 }, uFlash: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime, uAberr, uFade, uFlash; uniform vec2 uRes; varying vec2 vUv;
    void main(){
      vec2 c = vUv - 0.5; float r2 = dot(c, c);
      vec2 off = c * uAberr * (0.5 + r2 * 3.0);
      vec3 col = vec3(texture2D(tDiffuse, vUv + off).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - off).b);
      col *= 1.0 - r2 * 0.9;
      float n = fract(sin(dot(vUv * uRes + fract(uTime) * 91.7, vec2(12.9898, 78.233))) * 43758.5453);
      col += (n - 0.5) * 0.03;
      col = mix(col, vec3(1.0, 0.97, 0.9), uFlash);
      gl_FragColor = vec4(col * (1.0 - uFade), 1.0);
    }`,
};

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, 1, 0.05, 400);
const composer = new EffectComposer(renderer);
const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.75, 0.32, 1.0);
const finalPass = new ShaderPass(FinalShader);
composer.addPass(new RenderPass(scene, camera));
composer.addPass(bloom);
composer.addPass(new OutputPass());
composer.addPass(finalPass);

// ---------------------------------------------------------------- night sky + lighting
const SKY_FRAG = /* glsl */ `
varying vec3 vP;
float h(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
void main(){
  vec3 d = normalize(vP);
  float y = d.y;
  vec3 c = mix(vec3(0.05, 0.035, 0.09), vec3(0.008, 0.012, 0.035), smoothstep(-0.05, 0.6, y));
  c += vec3(0.55, 0.22, 0.12) * exp(-max(y, 0.0) * 9.0) * 0.55;
  vec3 moon = normalize(vec3(-0.5, 0.42, -0.75));
  float md = dot(d, moon);
  c += vec3(0.9, 0.95, 1.1) * smoothstep(0.9985, 0.999, md) * 3.0 + vec3(0.25, 0.3, 0.5) * pow(max(md, 0.0), 60.0) * 0.6;
  vec3 g = floor(d * 220.0);
  float s = h(g);
  c += vec3(0.8, 0.85, 1.0) * step(0.9965, s) * smoothstep(0.02, 0.25, y) * (0.5 + 0.5 * h(g + 3.1)) * 1.6;
  gl_FragColor = vec4(c, 1.0);
}`;
const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: SKY_FRAG,
});
const sky = new THREE.Mesh(new THREE.SphereGeometry(300, 48, 24), skyMat);
sky.renderOrder = -1;
scene.add(sky);
{
  const envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), skyMat));
  envScene.add(new THREE.Mesh(new THREE.CylinderGeometry(40, 40, 4, 32, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.2, 0.55, 0.25), side: THREE.BackSide })));
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(envScene, 0.04).texture;
  pm.dispose();
}
scene.fog = new THREE.FogExp2(0x0b0d1c, 0.02);
scene.add(new THREE.HemisphereLight(0x5a6aa8, 0x2a1a10, 1.1));
const moon = new THREE.DirectionalLight(0xa8b8ff, 1.3);
moon.position.set(-5, 6, -7);
scene.add(moon);

// ---------------------------------------------------------------- game objects
const sfx = new Sfx();
let fx, debris;
const city = new City(scene, {
  debris: (x, y, z, vx, vy, vz, c, heat) => debris.spawn(x, y, z, vx, vy, vz, c, heat),
  dust: (x, y, z, n, spread) => fx.dust(x, y, z, n, spread),
});
fx = new FX(scene);
debris = new Debris(scene);

const rig = new Rig(camera, { phi: 0.95, theta: 0.75, auto: 0, target: new THREE.Vector3(0, 0.7, 0), minPhi: 0.15, maxPhi: 1.38, minZoom: 0.28, maxZoom: 1.6 });

let shakeAmp = 0, quakeAmp = 0, quakeUntil = 0, timeScale = 1, slowUntil = 0, slowToggle = false, powerUntil = 0, flashV = 0, fade = 1;
const game = {
  scene, city, fx, debris, sfx, time: 0,
  ray: (ndc) => rayFrom(ndc, camera),
  shake(v, x, z) {
    const d = Math.hypot(camera.position.x - x, camera.position.z - z);
    shakeAmp = Math.min(1.2, shakeAmp + v * (12 / (8 + d)));
  },
  quakeShake(dur, amp) { quakeUntil = game.time + dur; quakeAmp = Math.max(quakeAmp, amp); },
  flash(v) { flashV = Math.max(flashV, v); },
  slowmo(dur) { slowUntil = performance.now() / 1000 + dur; },
  blackout(dur) { powerUntil = game.time + dur; },
  pop,
};
const arsenal = new Arsenal(game);

let seed = (Math.random() * 1e9) | 0;
city.build(seed);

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
  camera.setViewOffset(w, h, 0, h * 0.12, w, h); // keep the city above the bottom controls
  camera.updateProjectionMatrix();
  rig.fit(5.2, camera.aspect);
  fx.setScale((h * pr) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))));
}
new ResizeObserver(applyResolution).observe(app);

// ---------------------------------------------------------------- UI
const params = { power: 4, alt: 800, count: 1 };
let weapon = 'bomb';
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
function selectWeapon(id) {
  weapon = id;
  const w = WEAPONS.find((w) => w.id === id);
  [...wbar.children].forEach((b) => b.classList.toggle('on', b.dataset.id === id));
  for (const k of ['power', 'alt', 'count']) $(k).closest('label').classList.toggle('off', !w.uses.includes(k));
  showHint(w.hint);
  updateLabels();
  sfx.click();
}
function updateLabels() {
  const p = params.power;
  const L = {
    bomb: ['Ładunek', `${KG[p - 1].toLocaleString('pl-PL')} kg`, 'Wysokość', `${params.alt} m`, 'Ilość', `×${params.count}`],
    cluster: ['Ładunek', `${KG[p - 1].toLocaleString('pl-PL')} kg`, 'Otwarcie z', `${params.alt} m`, 'Mini-bomby', `${params.count * 4} szt.`],
    laser: ['Moc', `${p * 10} MW`, 'Wysokość', '—', 'Ilość', '—'],
    quake: ['Siła', `M ${(4 + p * 0.5).toFixed(1)}`, 'Wysokość', '—', 'Wstrząsy', `×${Math.max(1, Math.min(4, Math.ceil(params.count / 3)))}`],
    nuke: ['Moc', `${KT[p - 1].toLocaleString('pl-PL')} kt`, 'Detonacja', `${params.alt} m`, 'Ilość', '×1'],
  }[weapon];
  $('lPower').textContent = L[0]; $('vPower').textContent = L[1];
  $('lAlt').textContent = L[2]; $('vAlt').textContent = L[3];
  $('lCount').textContent = L[4]; $('vCount').textContent = L[5];
}
for (const k of ['power', 'alt', 'count']) {
  const el = $(k);
  const sync = () => {
    params[k] = +el.value;
    el.style.setProperty('--p', `${((el.value - el.min) / (el.max - el.min)) * 100}%`);
    updateLabels();
  };
  el.addEventListener('input', sync);
  sync();
}

$('cfg').addEventListener('click', () => { $('params').classList.toggle('hide'); $('cfg').classList.toggle('on'); sfx.click(); });
$('slow').addEventListener('click', () => { slowToggle = !slowToggle; $('slow').classList.toggle('on', slowToggle); sfx.click(); });
$('snd').addEventListener('click', () => { sfx.setOn(!sfx.on); $('snd').textContent = sfx.on ? '🔊' : '🔇'; });
$('rebuild').addEventListener('click', () => {
  arsenal.clear(); debris.clear(); fx.clear();
  seed = (seed * 1103515245 + 12345) | 0;
  city.build(seed);
  combo = 0; comboLevel = 0; milestones.clear(); shownLoss = 0; powerUntil = 0;
  sfx.rumble(2.4, 0.35);
  showToast('🏗️ Nowe miasto wyrasta z ziemi');
});

let hintTimer;
function showHint(text) {
  const h = $('hint'); h.textContent = text; h.style.opacity = 0.9;
  clearTimeout(hintTimer); hintTimer = setTimeout(() => (h.style.opacity = 0), 4500);
}
let toastTimer;
function showToast(text) {
  const t = $('toast'); t.textContent = text; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2400);
}
let quietCombosUntil = 0;
function pop(text, cls = '') {
  // a new headline replaces the previous one instead of stacking on top of it
  if (cls !== 'warn') for (const old of $('pops').querySelectorAll('.pop:not(.warn)')) old.remove();
  if (cls === 'nuke') quietCombosUntil = performance.now() + 2500;
  const el = document.createElement('div');
  el.className = `pop ${cls}`;
  el.textContent = text;
  $('pops').appendChild(el);
  setTimeout(() => el.remove(), 1700);
}

// ---------------------------------------------------------------- score
let combo = 0, comboQuiet = 0, comboLevel = 0, shownLoss = 0;
const milestones = new Set();
const COMBOS = [[60, 'BOOM!', ''], [220, 'KABOOM!', ''], [600, 'MEGA DEMOLKA!', 'big'], [1500, 'TOTALNA ZAGŁADA!', 'big']];
const fmtLoss = (mln) => (mln >= 1000
  ? `${(mln / 1000).toLocaleString('pl-PL', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} mld zł`
  : `${Math.round(mln).toLocaleString('pl-PL')} mln zł`);
function updateScore(dt) {
  if (city.recent > 0) { combo += city.recent; comboQuiet = 0; city.recent = 0; }
  else if ((comboQuiet += dt) > 1.3) { combo = 0; comboLevel = 0; }
  // show only the highest combo level reached in this frame
  let shown = null;
  while (comboLevel < COMBOS.length && combo >= COMBOS[comboLevel][0]) shown = COMBOS[comboLevel++];
  if (shown && performance.now() > quietCombosUntil) pop(shown[1], shown[2]);
  const pct = city.total ? (city.destroyed / city.total) * 100 : 0;
  $('pct').textContent = pct < 10 ? pct.toFixed(1) : Math.floor(pct);
  $('bar').style.width = `${pct}%`;
  shownLoss += (city.loss - shownLoss) * (1 - Math.exp(-dt * 5));
  $('loss').textContent = fmtLoss(shownLoss);
  for (const [m, text] of [[25, 'Ćwierć miasta w gruzach'], [50, 'Połowa miasta leży'], [75, 'Zostały ruiny'], [95, 'Miasto zrównane z ziemią! Odbuduj ⟲']]) {
    if (pct >= m && !milestones.has(m)) { milestones.add(m); showToast(`${m}% · ${text}`); }
  }
}

// ---------------------------------------------------------------- input
// 1 finger: use the weapon (tap / hold-and-aim / laser drag). 2 fingers: orbit + pinch zoom.
const pointers = new Map();
let gesture = null, prevMulti = null, aim = null;
const aimNdc = new THREE.Vector2(), hitV = new THREE.Vector3();
const ndcOf = (x, y) => {
  const r = canvas.getBoundingClientRect();
  return new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
};
const multi = () => {
  const p = [...pointers.values()];
  if (p.length < 2) return null;
  return { cx: (p[0].x + p[1].x) / 2, cy: (p[0].y + p[1].y) / 2, d: Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) || 1 };
};
function aimRadius() {
  const p = params.power;
  if (weapon === 'nuke') return 0.7 + p * 0.18;
  if (weapon === 'quake') return 0.6;
  if (weapon === 'cluster') return 0.9 + p * 0.06;
  return 0.3 + p * 0.11 + (params.count > 1 ? 0.3 * Math.sqrt(params.count) : 0);
}
function updateAim(ndc) {
  aimNdc.copy(ndc);
  if (!aim) aim = fx.reticle(0, 0, 0, 0.2);
  if (!aim) return;
  const hit = city.raycast(rayFrom(ndc, camera), hitV);
  aim.m.visible = !!hit;
  if (hit) { aim.m.position.set(hit.x, hit.y + 0.03, hit.z); aim.r = aimRadius(); }
}
function clearAim() { fx.freeReticle(aim); aim = null; }
function cancelSingle() { if (weapon === 'laser') arsenal.laserUp(); clearAim(); }

canvas.addEventListener('pointerdown', (e) => {
  sfx.unlock();
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (e.button === 2 || e.shiftKey) { gesture = 'orbit'; return; }
  if (pointers.size === 1) {
    gesture = 'single';
    const ndc = ndcOf(e.clientX, e.clientY);
    if (weapon === 'laser') arsenal.laserDown(ndc); else updateAim(ndc);
  } else {
    if (gesture === 'single') cancelSingle();
    gesture = 'multi'; prevMulti = multi();
  }
});
canvas.addEventListener('pointermove', (e) => {
  const p = pointers.get(e.pointerId);
  if (!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  p.x = e.clientX; p.y = e.clientY;
  if (gesture === 'single') {
    const ndc = ndcOf(e.clientX, e.clientY);
    if (weapon === 'laser') arsenal.laserMove(ndc); else updateAim(ndc);
  } else if (gesture === 'orbit') rig.orbit(dx, dy);
  else if (gesture === 'multi') {
    const m = multi();
    if (m && prevMulti) { rig.orbit(m.cx - prevMulti.cx, m.cy - prevMulti.cy); rig.pinch(m.d / prevMulti.d); }
    prevMulti = m;
  }
});
const endPointer = (e) => {
  if (!pointers.has(e.pointerId)) return;
  pointers.delete(e.pointerId);
  if (gesture === 'single') {
    if (weapon === 'laser') arsenal.laserUp();
    else if (e.type === 'pointerup') {
      const hit = city.raycast(rayFrom(ndcOf(e.clientX, e.clientY), camera), hitV);
      if (hit) fire(hit);
    }
    clearAim();
    gesture = null;
  } else if (pointers.size === 0) gesture = null;
  else prevMulti = multi();
};
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('wheel', (e) => { e.preventDefault(); rig.pinch(Math.exp(-e.deltaY * 0.0015)); }, { passive: false });
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('dblclick', (e) => e.preventDefault());

function fire(pt) {
  if (weapon === 'nuke' && arsenal.bombs.some((b) => b.kind === 'nuke')) { showToast('Jeden atom naraz 😅'); return; }
  arsenal.fire(weapon, pt.clone(), params);
}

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

let last = performance.now();
const camOff = new THREE.Vector3();
function frame(fixedDt) {
  const now = performance.now();
  const dt = fixedDt ?? Math.min((now - last) / 1000, 0.1); last = now;
  const target = slowToggle ? 0.25 : now / 1000 < slowUntil ? 0.3 : 1;
  timeScale += (target - timeScale) * (1 - Math.exp(-dt * (target < timeScale ? 12 : 3)));
  const gdt = dt * timeScale;
  game.time += gdt;

  debris.update(gdt, city);
  arsenal.update(gdt, params);
  city.update(gdt, game.time);
  fx.update(gdt, game.time);

  // power grid: blackout after the nuke, flickering back on
  const pw = powerUntil - game.time;
  city.uni.uPowerOn.value = pw <= 0 ? 1 : pw < 1.5 ? (Math.random() < 0.5 ? 1 : 0.15) : 0;

  rig.update(dt, null);
  if (game.time < quakeUntil) shakeAmp = Math.max(shakeAmp, quakeAmp * Math.min(1, (quakeUntil - game.time) / 1.5));
  else quakeAmp = 0;
  shakeAmp *= Math.exp(-dt * 5);
  if (shakeAmp > 0.002) {
    camOff.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(shakeAmp * 0.35);
    camera.position.add(camOff);
    camera.updateMatrixWorld();
  }
  flashV *= Math.exp(-dt * 2.2);
  fade = Math.max(0, fade - dt * 1.5);
  if (aim && gesture === 'single') updateAim(aimNdc);

  updateScore(dt);
  finalPass.uniforms.uTime.value = now / 1000;
  finalPass.uniforms.uAberr.value = 0.002 + Math.min(0.03, shakeAmp * 0.03);
  finalPass.uniforms.uFlash.value = Math.min(1, flashV);
  finalPass.uniforms.uFade.value = fade * fade;
  composer.render(dt);
  perfFrame(dt);
}
renderer.setAnimationLoop(() => frame());

// ---------------------------------------------------------------- intro
selectWeapon('bomb');
$('start').addEventListener('click', () => {
  sfx.unlock();
  $('intro').classList.add('gone');
  showHint(WEAPONS[0].hint);
});

// Debug handle (console)
window.boom = {
  renderer, scene, camera, city, fx, debris, arsenal, rig, params, game, bloom,
  step(n = 1, dt = 1 / 60) { for (let i = 0; i < n; i++) frame(dt); },
  fireAt(x, z, w = weapon) { arsenal.fire(w, new THREE.Vector3(x, city.surfaceAt(x, z), z), params); },
  select: selectWeapon,
};
