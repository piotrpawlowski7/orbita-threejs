import * as THREE from 'three';
import { NOISE } from '../glsl.js';
import { Rig, rayFrom } from '../rig.js';
import { getEnv } from '../env.js';

// Liquid blob: ~140k vertices displaced on the GPU with noise, normals rebuilt in the
// vertex shader, MeshPhysicalMaterial (iridescence, clearcoat) + IBL, touch-driven spikes.
const HEAD = /* glsl */ `
uniform float uTime, uAmp, uFreq, uAudio, uBeat, uTouch, uShockAge;
uniform vec3 uTouchDir, uShockDir;
varying float vDisp;
${NOISE}
float disp(vec3 n){
  float d = snoise(n * uFreq + vec3(0.0, uTime * 0.35, uTime * 0.2)) * uAmp;
  d += snoise(n * uFreq * 1.9 - vec3(uTime * 0.25)) * uAmp * 0.22;
  d *= 1.0 + uAudio * 1.8 + uBeat * 0.9;
  float k = max(dot(n, uTouchDir), 0.0);
  d += pow(k, 22.0) * uTouch + pow(k, 4.0) * uTouch * 0.18;
  float a = acos(clamp(dot(n, uShockDir), -1.0, 1.0));
  float w = a - uShockAge * 2.4;
  d += exp(-w * w * 10.0) * exp(-uShockAge * 1.3) * 0.32 * step(0.0, uShockAge);
  return d;
}`;

const FHEAD = /* glsl */ `
uniform float uLava, uNeon, uTime;
varying float vDisp;
vec3 heat(float d){
  float t = clamp(d * 2.2 + 0.45, 0.0, 1.0);
  return mix(vec3(0.0), mix(vec3(1.2, 0.08, 0.0), vec3(3.0, 1.6, 0.4), smoothstep(0.55, 1.0, t)), smoothstep(0.25, 0.7, t));
}`;

const MODES = [
  { name: 'Chrom', p: { color: '#ffffff', metalness: 1, roughness: 0.06, iridescence: 0, clearcoat: 0, wireframe: false }, lava: 0, neon: 0 },
  { name: 'Perła', p: { color: '#ffffff', metalness: 0.25, roughness: 0.15, iridescence: 1, clearcoat: 1, wireframe: false }, lava: 0, neon: 0 },
  { name: 'Magma', p: { color: '#140604', metalness: 0.2, roughness: 0.6, iridescence: 0, clearcoat: 0, wireframe: false }, lava: 1, neon: 0 },
  { name: 'Neon', p: { color: '#05040a', metalness: 0.5, roughness: 0.4, iridescence: 0, clearcoat: 0, wireframe: true }, lava: 0, neon: 1 },
];

export function createBlob({ renderer, pulse }) {
  const scene = new THREE.Scene();
  const env = getEnv(renderer);
  scene.environment = env;
  scene.background = env;
  scene.backgroundBlurriness = 0.55;
  scene.backgroundIntensity = 0.35;
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
  const rig = new Rig(camera, { phi: 1.35, auto: 0.1 });

  const uni = {
    uTime: { value: 0 }, uAmp: { value: 0.2 }, uFreq: { value: 1.1 }, uAudio: { value: 0 }, uBeat: { value: 0 },
    uTouch: { value: 0 }, uShockAge: { value: -1 }, uTouchDir: { value: new THREE.Vector3(0, 0, 1) },
    uShockDir: { value: new THREE.Vector3(0, 0, 1) }, uLava: { value: 0 }, uNeon: { value: 0 },
  };
  const mat = new THREE.MeshPhysicalMaterial({
    iridescenceIOR: 1.35, iridescenceThicknessRange: [150, 900], clearcoatRoughness: 0.08, envMapIntensity: 1.25,
  });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uni);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + HEAD)
      .replace('#include <beginnormal_vertex>', `
        vec3 bN = normalize(position);
        vec3 bUp = abs(bN.y) > 0.99 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
        vec3 bT = normalize(cross(bN, bUp));
        vec3 bB = cross(bN, bT);
        float bD = disp(bN);
        vec3 bP = bN * (1.0 + bD);
        vec3 nT = normalize(bN + bT * 0.01), nB = normalize(bN + bB * 0.01);
        vec3 bPT = nT * (1.0 + disp(nT));
        vec3 bPB = nB * (1.0 + disp(nB));
        vec3 objectNormal = normalize(cross(bPT - bP, bPB - bP));
        vDisp = bD;`)
      .replace('#include <begin_vertex>', 'vec3 transformed = bP;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FHEAD)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += heat(vDisp) * uLava;
        totalEmissiveRadiance += mix(vec3(0.0, 0.9, 2.2), vec3(2.4, 0.2, 1.4), clamp(vDisp * 2.5 + 0.5, 0.0, 1.0)) * uNeon;`);
  };
  const blob = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 48), mat);
  scene.add(blob);

  // Orbiting chrome satellites (instanced)
  const SAT = 260;
  const sats = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 14, 10),
    new THREE.MeshStandardMaterial({ metalness: 1, roughness: 0.1, color: 0xffffff }), SAT);
  const satData = Array.from({ length: SAT }, (_, i) => ({
    r: 1.9 + Math.random() * 1.6, s: 0.012 + Math.random() ** 3 * 0.06, sp: (0.2 + Math.random() * 0.5) * (i % 2 ? 1 : -1),
    a: Math.random() * Math.PI * 2, tilt: (Math.random() - 0.5) * 0.9, y: (Math.random() - 0.5) * 0.25,
  }));
  scene.add(sats);
  const sm = new THREE.Matrix4(), sq = new THREE.Quaternion(), sv = new THREE.Vector3(), ss = new THREE.Vector3(), ax = new THREE.Vector3(1, 0, 0);

  let mode = 0, dragging = false, touch = 0, touchV = 0, shockAge = -1, aspect = 1;
  const worldDir = new THREE.Vector3(0, 0, 1), inv = new THREE.Quaternion(), sphere = new THREE.Sphere(new THREE.Vector3(), 1.25), hitP = new THREE.Vector3();

  const applyMode = () => {
    const md = MODES[mode];
    mat.color.set(md.p.color); mat.metalness = md.p.metalness; mat.roughness = md.p.roughness;
    mat.iridescence = md.p.iridescence; mat.clearcoat = md.p.clearcoat; mat.wireframe = md.p.wireframe;
    uni.uLava.value = md.lava; uni.uNeon.value = md.neon;
    api.actionLabel = md.name;
  };
  const dirFromNdc = (ndc) => {
    const ray = rayFrom(ndc, camera);
    if (ray.intersectSphere(sphere, hitP)) worldDir.copy(hitP).normalize();
    else { ray.closestPointToPoint(sphere.center, hitP); worldDir.copy(hitP).normalize(); }
  };

  const api = {
    name: 'Ciecz', scene, camera,
    stat: '~140k wierzchołków · PBR · iridescence',
    hint: 'Ciągnij powierzchnię palcem · stuknij — fala uderzeniowa',
    actionLabel: '',
    bloom: { strength: 0.55, radius: 0.45, threshold: 0.85 }, exposure: 1.0, maxDpr: 2,
    onAction() { mode = (mode + 1) % MODES.length; applyMode(); pulse(0.4); },
    onTap(ndc) {
      dirFromNdc(ndc);
      inv.copy(blob.quaternion).invert();
      uni.uShockDir.value.copy(worldDir).applyQuaternion(inv);
      shockAge = 0; pulse(0.9); navigator.vibrate?.(15);
    },
    onDrag(ndc) { dragging = true; dirFromNdc(ndc); },
    onDragEnd() { dragging = false; },
    onOrbit(dx, dy) { rig.orbit(dx, dy); },
    onZoom(f) { rig.pinch(f); },
    resize(w, h) { aspect = w / h; camera.aspect = aspect; camera.updateProjectionMatrix(); rig.fit(1.9, aspect); },
    update(dt, t, { audio, gyro }) {
      rig.update(dt, gyro);
      blob.rotation.y += dt * 0.15; blob.rotation.x = Math.sin(t * 0.2) * 0.3;
      uni.uTime.value = t; uni.uAudio.value = audio.bass * 0.8 + audio.mid * 0.4; uni.uBeat.value = audio.beat;
      uni.uFreq.value = 1.1 + audio.high * 1.2;
      // spring for the touch spike → jiggles after release
      const target = dragging ? 0.85 : 0;
      touchV += ((target - touch) * 90 - touchV * 7) * Math.min(dt, 1 / 30);
      touch += touchV * Math.min(dt, 1 / 30);
      uni.uTouch.value = touch;
      inv.copy(blob.quaternion).invert();
      uni.uTouchDir.value.copy(worldDir).applyQuaternion(inv);
      if (shockAge >= 0) { shockAge += dt; if (shockAge > 3) shockAge = -1; }
      uni.uShockAge.value = shockAge;
      const bs = 1 + audio.beat * 0.8;
      for (let i = 0; i < SAT; i++) {
        const d = satData[i], a = d.a + t * d.sp;
        sv.set(Math.cos(a) * d.r, d.y, Math.sin(a) * d.r).applyAxisAngle(ax, d.tilt);
        ss.setScalar(d.s * bs);
        sm.compose(sv, sq, ss);
        sats.setMatrixAt(i, sm);
      }
      sats.instanceMatrix.needsUpdate = true;
    },
  };
  applyMode();
  return api;
}
