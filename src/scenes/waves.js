import * as THREE from 'three';
import { NOISE } from '../glsl.js';
import { Rig, pointerOnPlane } from '../rig.js';
import { getEnv } from '../env.js';

// 12 100 instanced PBR columns. Heights are computed per vertex on the GPU from
// noise, touch ripples and the live audio spectrum (uploaded as a texture every frame).
const G = 110, SP = 0.1, COUNT = G * G, RIPS = 10;

const THEMES = [
  { name: 'Neon', c: ['#0a1a4a', '#00e5ff', '#ff2d95'] },
  { name: 'Złoto', c: ['#1a0b3a', '#8a2be2', '#ffd166'] },
  { name: 'Las', c: ['#062a1f', '#1de9b6', '#f9f871'] },
  { name: 'Lawa', c: ['#200400', '#ff3c00', '#ffe08a'] },
  { name: 'Lód', c: ['#0b1b2b', '#7fb8ff', '#ffffff'] },
];

const HEAD = /* glsl */ `
uniform float uTime, uSpecOn, uBeat, uPtrOn;
uniform vec2 uPtr;
uniform vec4 uRip[${RIPS}];
uniform sampler2D tSpec;
varying float vH;
${NOISE}
float heightAt(vec2 p){
  float h = 0.3 + 0.22 * snoise(vec3(p * 0.22, uTime * 0.12));
  vec2 s1 = vec2(sin(uTime * 0.31) * 3.5, cos(uTime * 0.23) * 3.5);
  vec2 s2 = vec2(cos(uTime * 0.17) * 4.0, sin(uTime * 0.27) * 2.5);
  h += 0.09 * sin(length(p - s1) * 2.4 - uTime * 2.2) + 0.07 * sin(length(p - s2) * 3.1 - uTime * 2.7);
  for (int i = 0; i < ${RIPS}; i++){
    vec4 r = uRip[i];
    float age = uTime - r.z;
    if (age < 0.0 || age > 5.0) continue;
    float d = length(p - r.xy), f = age * 3.4;
    h += sin((d - f) * 3.6) * exp(-(d - f) * (d - f) * 0.5) * exp(-age * 0.75) * r.w;
  }
  float rr = length(p);
  float sp = texture2D(tSpec, vec2(clamp(rr / 7.8, 0.0, 1.0) * 0.55 + 0.004, 0.5)).r;
  h += sp * sp * 3.2 * uSpecOn;
  vec2 dp = p - uPtr;
  h += uPtrOn * 1.6 * exp(-dot(dp, dp) * 0.9);
  h *= 1.0 + uBeat * 0.35;
  return max(h, 0.04);
}`;

const FHEAD = /* glsl */ `
uniform vec3 uCa, uCb, uCc;
uniform float uGlow;
varying float vH;
vec3 heightColor(float h){
  float t = clamp(h / 1.5, 0.0, 1.0);
  return t < 0.5 ? mix(uCa, uCb, t * 2.0) : mix(uCb, uCc, (t - 0.5) * 2.0);
}`;

export function createWaves({ renderer, pulse }) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#05040c');
  scene.fog = new THREE.Fog('#05040c', 12, 26);
  const env = getEnv(renderer);
  scene.environment = env;
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
  const rig = new Rig(camera, { phi: 0.95, theta: 0.4, auto: 0.05, target: new THREE.Vector3(0, 0.3, 0), minPhi: 0.12, maxPhi: 1.45 });

  const spec = new THREE.DataTexture(new Uint8Array(256), 256, 1, THREE.RedFormat, THREE.UnsignedByteType);
  spec.magFilter = spec.minFilter = THREE.LinearFilter;
  spec.needsUpdate = true;

  const uni = {
    uTime: { value: 0 }, uSpecOn: { value: 0 }, uBeat: { value: 0 }, uPtrOn: { value: 0 }, uPtr: { value: new THREE.Vector2() },
    uRip: { value: Array.from({ length: RIPS }, () => new THREE.Vector4(0, 0, -100, 0)) }, tSpec: { value: spec },
    uCa: { value: new THREE.Color(THEMES[0].c[0]) }, uCb: { value: new THREE.Color(THEMES[0].c[1]) }, uCc: { value: new THREE.Color(THEMES[0].c[2]) },
    uGlow: { value: 1 },
  };

  const geo = new THREE.BoxGeometry(SP * 0.86, 1, SP * 0.86);
  geo.translate(0, 0.5, 0);
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.65, roughness: 0.3, envMapIntensity: 1.1 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uni);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + HEAD)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float hh = heightAt(vec2(instanceMatrix[3][0], instanceMatrix[3][2]));
        transformed.y *= hh;
        vH = hh * (0.35 + 0.65 * position.y);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FHEAD)
      .replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb = heightColor(vH);')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += heightColor(vH) * smoothstep(0.55, 1.6, vH) * 2.0 * uGlow;`);
  };
  const mesh = new THREE.InstancedMesh(geo, mat, COUNT);
  const m = new THREE.Matrix4();
  for (let i = 0; i < G; i++) for (let j = 0; j < G; j++) {
    m.makeTranslation((i - G / 2 + 0.5) * SP, 0, (j - G / 2 + 0.5) * SP);
    mesh.setMatrixAt(i * G + j, m);
  }
  mesh.frustumCulled = false;
  scene.add(mesh);
  const sun = new THREE.DirectionalLight(0xffffff, 1.2);
  sun.position.set(3, 6, 2);
  scene.add(sun);

  let theme = 0, ripI = 0, time = 0, dragging = false, lastRip = 0, ptrOn = 0, beatLatch = false;
  const tgt = THEMES[0].c.map(c => new THREE.Color(c));
  const hit = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), origin = new THREE.Vector3();
  const addRipple = (x, z, s) => { uni.uRip.value[ripI].set(x, z, time, s); ripI = (ripI + 1) % RIPS; };
  const ground = (ndc) => pointerOnPlane(ndc, camera, hit, origin, up);

  const api = {
    name: 'Fale', scene, camera,
    stat: `${COUNT.toLocaleString('pl-PL')} instancji · PBR · audio→GPU`,
    hint: 'Stuknij — fala · przeciągnij — rysuj · włącz ♫ albo mikrofon',
    actionLabel: THEMES[0].name,
    bloom: { strength: 0.9, radius: 0.5, threshold: 0.7 }, exposure: 1.05, maxDpr: 2,
    onAction() {
      theme = (theme + 1) % THEMES.length;
      THEMES[theme].c.forEach((c, k) => tgt[k].set(c));
      api.actionLabel = THEMES[theme].name;
    },
    onTap(ndc) { if (ground(ndc)) { addRipple(hit.x, hit.z, 1.5); pulse(0.6); navigator.vibrate?.(10); } },
    onDrag(ndc) {
      dragging = true;
      if (ground(ndc)) {
        uni.uPtr.value.set(hit.x, hit.z);
        if (time - lastRip > 0.12) { addRipple(hit.x, hit.z, 0.55); lastRip = time; }
      }
    },
    onDragEnd() { dragging = false; },
    onOrbit(dx, dy) { rig.orbit(dx, dy); },
    onZoom(f) { rig.pinch(f); },
    resize(w, h) { camera.aspect = w / h; camera.updateProjectionMatrix(); rig.fit(3.6, camera.aspect); },
    update(dt, t, { audio, gyro }) {
      time = t;
      rig.update(dt, gyro);
      uni.uTime.value = t;
      ptrOn += ((dragging ? 1 : 0) - ptrOn) * (1 - Math.exp(-dt * 8));
      uni.uPtrOn.value = ptrOn;
      uni.uBeat.value = audio.beat;
      uni.uSpecOn.value += ((audio.mode ? 1 : 0) - uni.uSpecOn.value) * (1 - Math.exp(-dt * 3));
      if (audio.mode || uni.uSpecOn.value > 0.01) { spec.image.data.set(audio.freq); spec.needsUpdate = true; }
      if (audio.mode && audio.beat > 0.9 && !beatLatch) {
        beatLatch = true;
        addRipple((Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8, 0.7);
      }
      if (audio.beat < 0.5) beatLatch = false;
      const k = 1 - Math.exp(-dt * 2.5);
      uni.uCa.value.lerp(tgt[0], k); uni.uCb.value.lerp(tgt[1], k); uni.uCc.value.lerp(tgt[2], k);
    },
  };
  return api;
}
