import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { AudioEngine } from './audio.js';
import { createSwarm } from './scenes/swarm.js';
import { createFractal } from './scenes/fractal.js';
import { createWaves } from './scenes/waves.js';
import { createBlob } from './scenes/blob.js';

const $ = (id) => document.getElementById(id);
const app = $('app'), canvas = $('c');

// ---------- Renderer + post-processing
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const DPR = Math.min(window.devicePixelRatio || 1, 2);

const FinalShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uAberr: { value: 0.002 }, uFade: { value: 1 }, uGrain: { value: 0.035 }, uRes: { value: new THREE.Vector2(1, 1) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime, uAberr, uFade, uGrain; uniform vec2 uRes; varying vec2 vUv;
    void main(){
      vec2 c = vUv - 0.5; float r2 = dot(c, c);
      vec2 off = c * uAberr * (0.5 + r2 * 3.0);
      vec3 col = vec3(texture2D(tDiffuse, vUv + off).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - off).b);
      col *= 1.0 - r2 * 0.85;
      float n = fract(sin(dot(vUv * uRes + fract(uTime) * 91.7, vec2(12.9898, 78.233))) * 43758.5453);
      col += (n - 0.5) * uGrain;
      gl_FragColor = vec4(col * (1.0 - uFade), 1.0);
    }`,
};

const composer = new EffectComposer(renderer);
const renderPass = new RenderPass(new THREE.Scene(), new THREE.PerspectiveCamera());
const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 1, 0.5, 0.2);
const finalPass = new ShaderPass(FinalShader);
composer.addPass(renderPass);
composer.addPass(bloom);
composer.addPass(new OutputPass());
composer.addPass(finalPass);

// ---------- Global state
const audio = new AudioEngine();
const gyro = { on: false, x: 0, y: 0, b0: null, g0: null };
let pulseV = 0;
const pulse = (v) => { pulseV = Math.max(pulseV, v); };
const ctx = { renderer, pulse };

const factories = [createSwarm, createFractal, createWaves, createBlob];
const instances = [];
let current = null, currentI = -1, switching = false;

// ---------- Resolution (per-scene cap × adaptive quality)
function applyResolution() {
  const w = app.clientWidth, h = app.clientHeight;
  if (!current) return;
  const pr = Math.max(0.35, Math.min(DPR, current.maxDpr) * (current.quality ?? 1));
  renderer.setPixelRatio(pr);
  renderer.setSize(w, h, false);
  composer.setPixelRatio(pr);
  composer.setSize(w, h);
  finalPass.uniforms.uRes.value.set(w * pr, h * pr);
  current.resize(w, h, pr);
}
new ResizeObserver(applyResolution).observe(app);

// ---------- Fade transitions
let fade = 1, fadeTarget = 1, fadeDone = null;
const fadeTo = (v) => new Promise((r) => { fadeTarget = v; fadeDone = r; });

async function switchTo(i) {
  if (switching || i === currentI) return;
  switching = true;
  setTabs(i);
  if (current) await fadeTo(1);
  current?.onDragEnd?.();
  if (!instances[i]) {
    try { instances[i] = factories[i](ctx); }
    catch (e) { console.error(e); showToast('Ta scena nie działa na tym GPU'); switching = false; setTabs(currentI); fadeTo(0); return; }
  }
  current = instances[i]; currentI = i;
  renderPass.scene = current.scene; renderPass.camera = current.camera;
  bloom.strength = current.bloom.strength; bloom.radius = current.bloom.radius; bloom.threshold = current.bloom.threshold;
  renderer.toneMappingExposure = current.exposure;
  applyResolution();
  try { renderer.compile(current.scene, current.camera); } catch { /* compile lazily */ }
  $('sceneName').textContent = current.name;
  $('stat').textContent = current.stat;
  showHint(current.hint);
  perf.reset();
  await fadeTo(0);
  switching = false;
}

// ---------- UI
const tabs = [...document.querySelectorAll('.tabs button')];
function setTabs(i) { tabs.forEach((b, k) => b.classList.toggle('on', k === i)); }
tabs.forEach((b, k) => b.addEventListener('click', () => switchTo(k)));

const actionBtn = $('action');
actionBtn.addEventListener('click', () => { current?.onAction?.(); navigator.vibrate?.(8); });

let hintTimer;
function showHint(text) {
  const h = $('hint'); h.textContent = text; h.style.opacity = 0.85;
  clearTimeout(hintTimer); hintTimer = setTimeout(() => (h.style.opacity = 0), 5000);
}
let toastTimer;
function showToast(text) {
  const t = $('toast'); t.textContent = text; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
}

function setAudioUI() {
  $('music').classList.toggle('on', audio.mode === 'synth');
  $('mic').classList.toggle('on', audio.mode === 'mic');
}
$('music').addEventListener('click', () => {
  if (audio.mode === 'synth') { audio.stop(); showToast('Muzyka wyłączona'); }
  else { audio.startSynth(); showToast('♫ Generatywna muzyka — scena tańczy do rytmu'); }
  setAudioUI();
});
$('mic').addEventListener('click', async () => {
  if (audio.mode === 'mic') { audio.stop(); setAudioUI(); return; }
  try { await audio.startMic(); showToast('🎤 Mów, klaskaj, puść muzykę'); }
  catch { showToast('Brak dostępu do mikrofonu'); }
  setAudioUI();
});
$('gyro').addEventListener('click', async () => {
  if (gyro.on) { gyro.on = false; gyro.x = gyro.y = 0; $('gyro').classList.remove('on'); return; }
  try {
    if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
      if ((await DeviceOrientationEvent.requestPermission()) !== 'granted') throw new Error('denied');
    }
    gyro.on = true; gyro.b0 = gyro.g0 = null;
    $('gyro').classList.add('on'); showToast('Przechyl telefon');
  } catch { showToast('Żyroskop niedostępny'); }
});
addEventListener('deviceorientation', (e) => {
  if (!gyro.on || e.beta == null) return;
  if (gyro.b0 == null) { gyro.b0 = e.beta; gyro.g0 = e.gamma || 0; }
  gyro.x = THREE.MathUtils.clamp(((e.gamma || 0) - gyro.g0) / 30, -1, 1);
  gyro.y = THREE.MathUtils.clamp((e.beta - gyro.b0) / 30, -1, 1);
});

// Screenshot → native share sheet (or download)
$('snap').addEventListener('click', async () => {
  composer.render(0);
  const url = canvas.toDataURL('image/jpeg', 0.92);
  const flash = $('flash'); flash.classList.remove('go'); void flash.offsetWidth; flash.classList.add('go');
  const bin = atob(url.split(',')[1]), arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  const file = new File([arr], `gpu-lab-${Date.now()}.jpg`, { type: 'image/jpeg' });
  try {
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: 'GPU Lab' }); return; }
  } catch (e) { if (e.name === 'AbortError') return; }
  const a = document.createElement('a'); a.href = url; a.download = file.name; a.click();
});

// ---------- Touch input: 1 finger = scene interaction, 2 fingers = orbit + pinch, tap = action
const pointers = new Map();
let gesture = null, moved = 0, prevMulti = null;
const ndc = (x, y) => {
  const r = canvas.getBoundingClientRect();
  return new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
};
const multi = () => {
  const p = [...pointers.values()];
  if (p.length < 2) return null;
  return { cx: (p[0].x + p[1].x) / 2, cy: (p[0].y + p[1].y) / 2, d: Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) || 1 };
};
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, t: performance.now() });
  if (e.button === 2 || e.shiftKey) { gesture = 'orbit'; return; }
  if (pointers.size === 1) { gesture = 'single'; moved = 0; current?.onDrag?.(ndc(e.clientX, e.clientY), 0, 0); }
  else { if (gesture === 'single') current?.onDragEnd?.(); gesture = 'multi'; prevMulti = multi(); }
});
canvas.addEventListener('pointermove', (e) => {
  const p = pointers.get(e.pointerId);
  if (!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  p.x = e.clientX; p.y = e.clientY;
  if (gesture === 'single') { moved += Math.abs(dx) + Math.abs(dy); current?.onDrag?.(ndc(e.clientX, e.clientY), dx, dy); }
  else if (gesture === 'orbit') current?.onOrbit?.(dx, dy);
  else if (gesture === 'multi') {
    const m = multi();
    if (m && prevMulti) { current?.onOrbit?.(m.cx - prevMulti.cx, m.cy - prevMulti.cy); current?.onZoom?.(m.d / prevMulti.d); }
    prevMulti = m;
  }
});
const endPointer = (e) => {
  const p = pointers.get(e.pointerId);
  if (!p) return;
  pointers.delete(e.pointerId);
  if (gesture === 'single') {
    if (moved < 12 && performance.now() - p.t < 300 && e.type === 'pointerup') current?.onTap?.(ndc(e.clientX, e.clientY));
    current?.onDragEnd?.();
    gesture = null;
  } else if (pointers.size === 0) gesture = null;
  else prevMulti = multi();
};
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('wheel', (e) => { e.preventDefault(); current?.onZoom?.(Math.exp(-e.deltaY * 0.0015)); }, { passive: false });
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('dblclick', (e) => e.preventDefault());

// ---------- Adaptive quality: drop resolution if the GPU can't keep up
const perf = {
  acc: 0, n: 0, tick: 0, fpsAcc: 0, fpsN: 0, slow: 0,
  reset() { this.acc = this.n = this.slow = 0; this.tick = -1.5; },
  frame(dt) {
    this.fpsAcc += dt; this.fpsN++;
    if (this.fpsAcc > 0.5) { $('fps').textContent = `${Math.round(this.fpsN / this.fpsAcc)} fps`; this.fpsAcc = this.fpsN = 0; }
    this.tick += dt; if (this.tick < 0) return;
    this.acc += dt; this.n++;
    if (this.acc > 1.2) {
      const fps = this.n / this.acc; this.acc = this.n = 0;
      if (fps < 42 && (current.quality ?? 1) > 0.45) { current.quality = (current.quality ?? 1) * 0.82; applyResolution(); }
    }
  },
};

// ---------- GPU info for the intro
try {
  const gl = renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info');
  const name = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'WebGL 2';
  $('gpu').textContent = `${name} · WebGL ${renderer.capabilities.isWebGL2 ? 2 : 1} · max tekstura ${renderer.capabilities.maxTextureSize}px`;
} catch { /* ignore */ }

// ---------- Main loop
let last = performance.now(), time = 0, lastLabel = '';
function frame(fixedDt) {
  const now = performance.now();
  const dt = fixedDt ?? Math.min((now - last) / 1000, 0.1); last = now; time += dt;
  audio.update(dt);
  pulseV *= Math.exp(-dt * 5);

  if (fade !== fadeTarget) {
    fade += Math.sign(fadeTarget - fade) * dt * 4.5;
    if ((fadeTarget === 1 && fade >= 1) || (fadeTarget === 0 && fade <= 0)) fade = fadeTarget;
  }
  if (fade === fadeTarget && fadeDone) { const r = fadeDone; fadeDone = null; r(); }

  if (current) {
    current.update(dt, time, { audio, gyro: gyro.on ? gyro : null });
    if (current.actionLabel !== lastLabel) { lastLabel = current.actionLabel; actionBtn.textContent = lastLabel; }
    finalPass.uniforms.uTime.value = time;
    finalPass.uniforms.uAberr.value = 0.0025 + pulseV * 0.02 + audio.beat * 0.006;
    finalPass.uniforms.uFade.value = fade * fade;
    bloom.strength = current.bloom.strength * (1 + audio.beat * 0.5 + pulseV * 0.6);
    composer.render(dt);
    perf.frame(dt);
  }
}
renderer.setAnimationLoop(() => frame());

// ---------- Intro
function start(withMusic) {
  $('intro').classList.add('gone');
  if (withMusic) { audio.startSynth(); setAudioUI(); }
  const swarm = instances[0];
  if (swarm) swarm.setShape(withMusic ? 2 : 1);
  pulse(1);
}
$('startMusic').addEventListener('click', () => start(true));
$('startQuiet').addEventListener('click', () => start(false));

switchTo(0);

// Debug handle (console)
window.lab = { renderer, composer, audio, get scene() { return current; }, switchTo, step(n = 1, dt = 1 / 60) { for (let i = 0; i < n; i++) frame(dt); } };
