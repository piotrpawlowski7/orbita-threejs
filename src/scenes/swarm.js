import * as THREE from 'three';
import { GPUComputationRenderer } from 'three/addons/misc/GPUComputationRenderer.js';
import { NOISE, CURL } from '../glsl.js';
import { Rig, pointerOnPlane } from '../rig.js';

// GPGPU particle swarm: 65 536 particles simulated entirely on the GPU
// (ping-pong float render targets, curl-noise flow + spring to target shapes).
const SIZE = 256, N = SIZE * SIZE;

const PALETTES = [
  ['#3a1c9a', '#ff3d8b', '#ffe9a8'],
  ['#0b3a7a', '#18c8ff', '#eaffff'],
  ['#6a1208', '#ff6a00', '#fff1a0'],
  ['#0d4a2a', '#4dff7a', '#f0ffd0'],
  ['#2b0a4a', '#b05cff', '#7ef9ff'],
  ['#4a0a2a', '#ff4d6d', '#ffd6e0'],
  ['#062a4a', '#00ffc8', '#fffbe0'],
];

const VEL = /* glsl */ `
uniform float uTime, uDelta, uMorph, uTurb, uAudio, uBeat, uPointerOn, uShock;
uniform sampler2D tTarget;
uniform vec3 uPointer, uAxis, uShockPos;
${NOISE}
${CURL}
void main(){
  vec2 uv = gl_FragCoord.xy / resolution.xy;
  vec4 p = texture2D(texturePosition, uv);
  vec3 pos = p.xyz;
  vec3 vel = texture2D(textureVelocity, uv).xyz;
  float seed = p.w;
  vec3 acc = curlNoise(pos * 0.18 + vec3(0.0, uTime * 0.07, uTime * 0.03))
           * (uTurb * (1.0 - uMorph * 0.75) + uAudio * 3.0 + uBeat * 5.0);
  vec3 target = texture2D(tTarget, uv).xyz;
  acc += (target - pos) * uMorph * (3.0 + seed * 3.0);
  float r = length(pos);
  acc -= pos * (1.0 - uMorph) * (0.06 + smoothstep(4.5, 9.0, r) * 1.5);
  vec3 d = pos - uPointer; float dl = length(d) + 1e-3;
  float fall = uPointerOn * exp(-dl * dl * 0.16);
  acc += cross(uAxis, d / dl) * 42.0 * fall;
  acc -= (d / dl) * 16.0 * fall;
  vec3 s = pos - uShockPos; float sl = length(s) + 1e-3;
  acc += (s / sl) * uShock * 130.0 * exp(-sl * 0.33) * (0.5 + seed);
  vel += acc * uDelta;
  vel *= exp(-uDelta * (1.1 + uMorph * 2.6));
  gl_FragColor = vec4(vel, 1.0);
}`;

const POS = /* glsl */ `
uniform float uDelta;
void main(){
  vec2 uv = gl_FragCoord.xy / resolution.xy;
  vec4 p = texture2D(texturePosition, uv);
  vec3 v = texture2D(textureVelocity, uv).xyz;
  p.xyz += v * uDelta;
  gl_FragColor = p;
}`;

const RVERT = /* glsl */ `
uniform sampler2D tPos, tVel;
uniform float uSize, uPR, uAudio, uBeat;
uniform vec3 uC1, uC2, uC3;
attribute vec2 reference;
varying vec3 vCol;
void main(){
  vec4 p = texture2D(tPos, reference);
  vec3 v = texture2D(tVel, reference).xyz;
  vec4 mv = modelViewMatrix * vec4(p.xyz, 1.0);
  gl_Position = projectionMatrix * mv;
  float sz = uSize * (0.35 + p.w * 0.9) * (1.0 + uBeat * 0.7 + uAudio * 0.6);
  gl_PointSize = max(sz * uPR * (12.0 / -mv.z), 1.0);
  float t = clamp(length(v) * 0.11 + p.w * 0.4, 0.0, 1.0);
  vCol = mix(uC1, uC2, smoothstep(0.0, 0.45, t));
  vCol = mix(vCol, uC3, smoothstep(0.45, 1.0, t));
  vCol *= 0.32 * (0.45 + 0.55 * p.w) * smoothstep(45.0, 6.0, -mv.z);
}`;

const RFRAG = /* glsl */ `
varying vec3 vCol;
void main(){
  vec2 c = gl_PointCoord - 0.5;
  float d = dot(c, c);
  if (d > 0.25) discard;
  gl_FragColor = vec4(vCol * exp(-d * 14.0), 1.0);
}`;

function randDir(v) {
  const u = Math.random() * 2 - 1, th = Math.random() * Math.PI * 2, s = Math.sqrt(1 - u * u);
  return v.set(s * Math.cos(th), u, s * Math.sin(th));
}
const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 0.75;

function makeShapes() {
  const rnd = Math.random;
  const shapes = [];
  const add = (name, fn, morph = 1) => {
    const d = new Float32Array(N * 4), v = new THREE.Vector3();
    for (let i = 0; i < N; i++) { fn(i, v); d[i * 4] = v.x; d[i * 4 + 1] = v.y; d[i * 4 + 2] = v.z; d[i * 4 + 3] = 1; }
    const tex = new THREE.DataTexture(d, SIZE, SIZE, THREE.RGBAFormat, THREE.FloatType);
    tex.needsUpdate = true;
    shapes.push({ name, tex, morph });
  };

  // Text sampled from a 2D canvas
  const cw = 512, ch = 200, c = document.createElement('canvas');
  c.width = cw; c.height = ch;
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '900 150px system-ui, -apple-system, Helvetica, Arial, sans-serif';
  g.fillText('WOW', cw / 2, ch / 2 + 6);
  const img = g.getImageData(0, 0, cw, ch).data, pts = [];
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) if (img[(y * cw + x) * 4 + 3] > 128) pts.push(x, y);
  const np = pts.length / 2;
  add('WOW', (i, v) => {
    const k = (rnd() * np) | 0;
    v.set((pts[k * 2] + rnd() - cw / 2) / cw * 7, -(pts[k * 2 + 1] + rnd() - ch / 2) / cw * 7 + 1.8, (rnd() - 0.5) * 0.6);
  });

  add('Chaos', (i, v) => v.set(0, 0, 0), 0);

  add('Galaktyka', (i, v) => {
    if (rnd() < 0.14) { randDir(v).multiplyScalar(Math.pow(rnd(), 2) * 1.3); v.y *= 0.6; return; }
    const arm = i % 3, r = 0.3 + Math.pow(rnd(), 0.6) * 5.2;
    const a = arm / 3 * Math.PI * 2 + r * 0.85 + gauss() * 0.3 / (0.4 + r * 0.15);
    v.set(Math.cos(a) * r, gauss() * 0.15 * (1.3 - r / 6), Math.sin(a) * r);
  });

  const R = 2.0, tube = 0.45, P = 2, Q = 3, A = new THREE.Vector3(), B = new THREE.Vector3(),
    T = new THREE.Vector3(), Nn = new THREE.Vector3(), Bn = new THREE.Vector3();
  const curve = (u, o) => {
    const qp = Q / P * u, cs = Math.cos(qp);
    return o.set(R * (2 + cs) * 0.5 * Math.cos(u), R * (2 + cs) * 0.5 * Math.sin(u), R * Math.sin(qp) * 0.5);
  };
  add('Węzeł', (i, v) => {
    const u = rnd() * Math.PI * 2 * P, w = rnd() * Math.PI * 2;
    curve(u, A); curve(u + 0.01, B);
    T.subVectors(B, A); Nn.addVectors(B, A); Bn.crossVectors(T, Nn).normalize(); Nn.crossVectors(Bn, T).normalize();
    const tr = tube * (0.8 + rnd() * 0.2);
    v.copy(A).addScaledVector(Nn, Math.cos(w) * tr).addScaledVector(Bn, Math.sin(w) * tr);
  });

  add('Kula', (i, v) => {
    randDir(v);
    const band = Math.abs(Math.sin(Math.asin(v.y) * 9));
    v.multiplyScalar(3.0 + gauss() * 0.04 + band * 0.12);
  });

  add('Serce', (i, v) => {
    const t = rnd() * Math.PI * 2, s = rnd() < 0.5 ? 0.94 + rnd() * 0.06 : Math.sqrt(rnd());
    const x = 16 * Math.pow(Math.sin(t), 3), y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
    v.set(x * 0.19 * s, y * 0.19 * s + 0.4, (rnd() - 0.5) * 2 * Math.sqrt(Math.max(0, 1 - s * s)) * 1.3);
  });

  add('DNA', (i, v) => {
    const twist = 1.1, rad = 1.6;
    if (rnd() < 0.68) {
      const y = rnd() * 10 - 5, a = y * twist + (i % 2) * Math.PI;
      v.set(Math.cos(a) * rad + gauss() * 0.06, y, Math.sin(a) * rad + gauss() * 0.06);
    } else {
      const y = Math.round((rnd() * 10 - 5) / 0.35) * 0.35, a = y * twist, t = rnd();
      v.set(Math.cos(a) * rad * (1 - 2 * t) + gauss() * 0.03, y + gauss() * 0.03, Math.sin(a) * rad * (1 - 2 * t) + gauss() * 0.03);
    }
  });
  return shapes;
}

export function createSwarm({ renderer, pulse }) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#030208');
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 200);
  const rig = new Rig(camera, { phi: 1.2, auto: 0.05 });

  // --- GPGPU setup
  const gpu = new GPUComputationRenderer(SIZE, SIZE, renderer);
  if (!renderer.extensions.has('EXT_color_buffer_float')) gpu.setDataType(THREE.HalfFloatType);
  const p0 = gpu.createTexture(), v0 = gpu.createTexture();
  const tmp = new THREE.Vector3();
  for (let i = 0; i < N; i++) {
    randDir(tmp).multiplyScalar(6 + Math.random() * 10);
    p0.image.data.set([tmp.x, tmp.y, tmp.z, Math.random()], i * 4);
  }
  const posVar = gpu.addVariable('texturePosition', POS, p0);
  const velVar = gpu.addVariable('textureVelocity', VEL, v0);
  gpu.setVariableDependencies(posVar, [posVar, velVar]);
  gpu.setVariableDependencies(velVar, [posVar, velVar]);
  const shapes = makeShapes();
  const vu = velVar.material.uniforms;
  Object.assign(vu, {
    uTime: { value: 0 }, uDelta: { value: 0 }, uMorph: { value: 1 }, uTurb: { value: 2.2 },
    uAudio: { value: 0 }, uBeat: { value: 0 }, tTarget: { value: shapes[0].tex },
    uPointer: { value: new THREE.Vector3(99, 99, 99) }, uPointerOn: { value: 0 }, uAxis: { value: new THREE.Vector3() },
    uShock: { value: 0 }, uShockPos: { value: new THREE.Vector3() },
  });
  posVar.material.uniforms.uDelta = { value: 0 };
  const err = gpu.init();
  if (err) throw new Error(err);

  // --- Render particles straight from the simulation textures
  const geo = new THREE.BufferGeometry();
  const ref = new Float32Array(N * 2);
  for (let i = 0; i < N; i++) { ref[i * 2] = (i % SIZE + 0.5) / SIZE; ref[i * 2 + 1] = (Math.floor(i / SIZE) + 0.5) / SIZE; }
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
  geo.setAttribute('reference', new THREE.BufferAttribute(ref, 2));
  const rm = new THREE.ShaderMaterial({
    vertexShader: RVERT, fragmentShader: RFRAG,
    uniforms: {
      tPos: { value: null }, tVel: { value: null }, uSize: { value: 2.6 }, uPR: { value: 1 },
      uAudio: { value: 0 }, uBeat: { value: 0 },
      uC1: { value: new THREE.Color(PALETTES[0][0]) }, uC2: { value: new THREE.Color(PALETTES[0][1]) }, uC3: { value: new THREE.Color(PALETTES[0][2]) },
    },
    transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
  });
  const points = new THREE.Points(geo, rm);
  points.frustumCulled = false;
  scene.add(points);

  // Distant static stars for depth
  const sg = new THREE.BufferGeometry(), sp = new Float32Array(1500 * 3);
  for (let i = 0; i < 1500; i++) { randDir(tmp).multiplyScalar(40 + Math.random() * 40); sp.set([tmp.x, tmp.y, tmp.z], i * 3); }
  sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  scene.add(new THREE.Points(sg, new THREE.PointsMaterial({ size: 1.5, sizeAttenuation: false, color: 0x8877bb, transparent: true, opacity: 0.6 })));

  let shapeIdx = 0, morph = 1, morphT = 1, shock = 0, ptrOn = 0, dragging = false, autoT = 0, beatLatch = false;
  const palT = PALETTES[0].map(c => new THREE.Color(c));
  const api = {
    name: 'Rój', scene, camera,
    stat: `${N.toLocaleString('pl-PL')} cząstek · GPGPU`,
    hint: 'Przeciągnij — wir · stuknij — eksplozja · 2 palce — obrót i zoom',
    actionLabel: shapes[0].name,
    bloom: { strength: 0.9, radius: 0.6, threshold: 0.25 }, exposure: 1.0, maxDpr: 2,
    setShape(i) {
      shapeIdx = (i + shapes.length) % shapes.length;
      vu.tTarget.value = shapes[shapeIdx].tex;
      morphT = shapes[shapeIdx].morph;
      PALETTES[shapeIdx % PALETTES.length].forEach((c, k) => palT[k].set(c));
      api.actionLabel = shapes[shapeIdx].name;
      shock = Math.max(shock, 0.35); vu.uShockPos.value.set(0, 0, 0);
    },
    onAction() { autoT = 0; api.setShape(shapeIdx + 1); },
    onDrag(ndc) { dragging = true; pointerOnPlane(ndc, camera, vu.uPointer.value); },
    onDragEnd() { dragging = false; },
    onTap(ndc) {
      pointerOnPlane(ndc, camera, vu.uShockPos.value);
      shock = 1; pulse(1); navigator.vibrate?.(12);
    },
    onOrbit(dx, dy) { rig.orbit(dx, dy); },
    onZoom(f) { rig.pinch(f); },
    resize(w, h, pr) { camera.aspect = w / h; camera.updateProjectionMatrix(); rig.fit(3.7, camera.aspect); rm.uniforms.uPR.value = pr; },
    update(dt, t, { audio, gyro }) {
      rig.update(dt, gyro);
      const d = Math.min(dt, 1 / 30);
      vu.uTime.value = t; vu.uDelta.value = d; posVar.material.uniforms.uDelta.value = d;
      morph += (morphT - morph) * (1 - Math.exp(-dt * 2.5));
      vu.uMorph.value = morph;
      vu.uAudio.value = audio.level; vu.uBeat.value = audio.beat;
      ptrOn += ((dragging ? 1 : 0) - ptrOn) * (1 - Math.exp(-dt * 10));
      vu.uPointerOn.value = ptrOn;
      camera.getWorldDirection(vu.uAxis.value);
      if (audio.mode) {
        if (audio.beat > 0.9 && !beatLatch) { beatLatch = true; if (shock < 0.3) { shock = 0.3; vu.uShockPos.value.set(0, 0, 0); } }
        if (audio.beat < 0.5) beatLatch = false;
        autoT += dt; if (autoT > 15.7) { autoT = 0; api.setShape(shapeIdx + 1); }
      }
      vu.uShock.value = shock; shock *= Math.exp(-dt * 7);
      gpu.compute();
      rm.uniforms.tPos.value = gpu.getCurrentRenderTarget(posVar).texture;
      rm.uniforms.tVel.value = gpu.getCurrentRenderTarget(velVar).texture;
      rm.uniforms.uAudio.value = audio.level; rm.uniforms.uBeat.value = audio.beat;
      const k = 1 - Math.exp(-dt * 2);
      rm.uniforms.uC1.value.lerp(palT[0], k); rm.uniforms.uC2.value.lerp(palT[1], k); rm.uniforms.uC3.value.lerp(palT[2], k);
    },
  };
  return api;
}
