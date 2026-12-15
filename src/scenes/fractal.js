import * as THREE from 'three';
import { Rig } from '../rig.js';

// Real-time raymarched 3D fractals: Mandelbulb, quaternion Julia set and a rotating Menger KIFS.
const FRAG = /* glsl */ `
precision highp float;
uniform vec2 uRes;
uniform float uTime, uTanFov, uPower, uAudio, uBeat, uFlash, uPix;
uniform vec3 uCamPos;
uniform mat3 uCamRot, uKRot;
uniform int uType;
uniform vec4 uC;
uniform vec3 uPa, uPb, uPc, uPd;

vec3 pal(float t){ return uPa + uPb * cos(6.28318 * (uPc * t + uPd)); }

float deBulb(vec3 p, out vec4 trap){
  vec3 w = p; float m = dot(w, w); float dz = 1.0;
  trap = vec4(abs(w), m);
  for (int i = 0; i < 6; i++){
    float r = max(sqrt(m), 1e-6);
    dz = uPower * pow(r, uPower - 1.0) * dz + 1.0;
    float th = acos(clamp(w.y / r, -1.0, 1.0)) * uPower;
    float ph = atan(w.x, w.z) * uPower;
    w = p + pow(r, uPower) * vec3(sin(th) * sin(ph), cos(th), sin(th) * cos(ph));
    trap = min(trap, vec4(abs(w), m));
    m = dot(w, w);
    if (m > 16.0) break;
  }
  return 0.25 * log(m) * sqrt(m) / dz;
}

float deJulia(vec3 p, out vec4 trap){
  vec4 z = vec4(p, 0.0);
  float md2 = 1.0, mz2 = dot(z, z);
  trap = vec4(abs(z.xyz), mz2);
  for (int i = 0; i < 11; i++){
    md2 *= 4.0 * mz2;
    z = vec4(z.x * z.x - dot(z.yzw, z.yzw), 2.0 * z.x * z.yzw) + uC;
    mz2 = dot(z, z);
    trap = min(trap, vec4(abs(z.xyz), mz2));
    if (mz2 > 4.0) break;
  }
  return 0.25 * sqrt(mz2 / md2) * log(mz2);
}

float deMenger(vec3 p, out vec4 trap){
  trap = vec4(1e3);
  float s = 1.0;
  for (int i = 0; i < 6; i++){
    p = abs(p);
    if (p.x < p.y) p.xy = p.yx;
    if (p.x < p.z) p.xz = p.zx;
    if (p.y < p.z) p.yz = p.zy;
    p = uKRot * p;
    p = p * 3.0 - vec3(2.0, 2.0, 0.0);
    if (p.z > 1.0) p.z -= 2.0;
    s *= 3.0;
    trap = min(trap, vec4(abs(p), dot(p, p)));
  }
  vec3 q = abs(p) - vec3(1.0);
  return (min(max(q.x, max(q.y, q.z)), 0.0) + length(max(q, 0.0))) / s;
}

float map(vec3 p, out vec4 trap){
  if (uType == 0) return deBulb(p, trap);
  if (uType == 1) return deJulia(p, trap);
  return deMenger(p, trap);
}

vec3 calcNormal(vec3 p, float e){
  vec4 t; vec2 k = vec2(1.0, -1.0);
  return normalize(k.xyy * map(p + k.xyy * e, t) + k.yyx * map(p + k.yyx * e, t) +
                   k.yxy * map(p + k.yxy * e, t) + k.xxx * map(p + k.xxx * e, t));
}

void main(){
  vec2 uv = (gl_FragCoord.xy * 2.0 - uRes) / uRes.y;
  vec3 rd = normalize(uCamRot * vec3(uv * uTanFov, -1.0));
  vec3 ro = uCamPos;
  vec3 bg = mix(vec3(0.012, 0.008, 0.03), pal(0.15) * 0.06, smoothstep(-0.6, 1.0, rd.y));
  bg += pal(0.6) * 0.04 * (1.0 - length(uv) * 0.5);
  vec3 col = bg;
  float glow = 0.0;
  const float R = 1.8;
  float b = dot(ro, rd), c = dot(ro, ro) - R * R, h = b * b - c;
  if (h > 0.0){
    h = sqrt(h);
    float t = max(-b - h, 0.0), tmax = -b + h;
    vec4 trap; float steps = 0.0; bool hit = false;
    for (int i = 0; i < 110; i++){
      float d = map(ro + rd * t, trap);
      glow += exp(-d * 60.0);
      if (d < uPix * t) { hit = true; break; }
      t += d * 0.92;
      steps += 1.0;
      if (t > tmax) break;
    }
    if (hit){
      vec3 p = ro + rd * t;
      vec3 n = calcNormal(p, max(uPix * t * 0.5, 1e-5));
      float ao = pow(clamp(1.0 - steps / 110.0, 0.0, 1.0), 1.6);
      ao *= clamp(0.35 + trap.w * 0.9, 0.0, 1.0);
      vec3 base = pal(trap.w * 0.55 + length(trap.xyz) * 0.25 + uTime * 0.02);
      vec3 L = normalize(vec3(0.6, 0.8, 0.45));
      float dif = clamp(dot(n, L), 0.0, 1.0);
      float sky = 0.5 + 0.5 * n.y;
      vec3 hal = normalize(L - rd);
      float spe = pow(clamp(dot(n, hal), 0.0, 1.0), 40.0) * dif;
      float fre = pow(clamp(1.0 + dot(rd, n), 0.0, 1.0), 3.0);
      col = base * (dif * 1.1 + sky * 0.18) * ao;
      col += vec3(1.0, 0.95, 0.9) * spe * 0.9 * ao;
      col += pal(0.75) * fre * 0.5 * ao;
      col += base * smoothstep(0.015, 0.0, trap.x) * (0.8 + uAudio * 3.0) * ao;
      col += base * uFlash * 0.6;
    }
    col += pal(0.25 + uTime * 0.03) * glow * (0.0025 + uAudio * 0.012 + uBeat * 0.008);
  }
  gl_FragColor = vec4(col, 1.0);
}`;

const PALS = [
  [[0.5, 0.5, 0.5], [0.5, 0.5, 0.5], [1.0, 1.0, 1.0], [0.0, 0.33, 0.67]],
  [[0.5, 0.5, 0.5], [0.5, 0.5, 0.5], [1.0, 0.7, 0.4], [0.0, 0.15, 0.20]],
  [[0.5, 0.5, 0.5], [0.5, 0.5, 0.5], [2.0, 1.0, 0.0], [0.5, 0.2, 0.25]],
  [[0.8, 0.5, 0.4], [0.2, 0.4, 0.2], [2.0, 1.0, 1.0], [0.0, 0.25, 0.25]],
  [[0.5, 0.5, 0.5], [0.5, 0.5, 0.5], [1.0, 1.0, 0.5], [0.8, 0.9, 0.3]],
];
const TYPES = [
  { name: 'Mandelbulb', fit: 1.2 },
  { name: 'Julia 4D', fit: 1.25 },
  { name: 'Menger KIFS', fit: 1.45 },
];

export function createFractal({ pulse }) {
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const view = new THREE.PerspectiveCamera(45, 1, 0.01, 100);
  const rig = new Rig(view, { phi: 1.15, theta: 0.6, auto: 0.12, minZoom: 0.25, maxZoom: 1.8 });
  const u = {
    uRes: { value: new THREE.Vector2(1, 1) }, uTime: { value: 0 }, uTanFov: { value: Math.tan(THREE.MathUtils.degToRad(22.5)) },
    uPower: { value: 8 }, uAudio: { value: 0 }, uBeat: { value: 0 }, uFlash: { value: 0 }, uPix: { value: 0.002 },
    uCamPos: { value: new THREE.Vector3() }, uCamRot: { value: new THREE.Matrix3() }, uKRot: { value: new THREE.Matrix3() },
    uType: { value: 0 }, uC: { value: new THREE.Vector4() },
    uPa: { value: new THREE.Vector3(...PALS[0][0]) }, uPb: { value: new THREE.Vector3(...PALS[0][1]) },
    uPc: { value: new THREE.Vector3(...PALS[0][2]) }, uPd: { value: new THREE.Vector3(...PALS[0][3]) },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms: u, fragmentShader: FRAG,
    vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }',
    depthTest: false, depthWrite: false,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  quad.frustumCulled = false;
  scene.add(quad);

  let type = 0, palI = 0, flash = 0, aspect = 1, powerKick = 0;
  const palT = PALS[0].map(a => new THREE.Vector3(...a));
  const m4 = new THREE.Matrix4(), axis = new THREE.Vector3(1, 0.6, 0.25).normalize();

  const api = {
    name: 'Fraktal', scene, camera,
    stat: 'raymarching · do 110 kroków / piksel',
    hint: 'Przeciągnij — obrót · uszczypnij — zoom · stuknij — kolory',
    actionLabel: TYPES[0].name,
    bloom: { strength: 0.6, radius: 0.4, threshold: 0.75 }, exposure: 1.0, maxDpr: 0.9,
    onAction() {
      type = (type + 1) % TYPES.length; u.uType.value = type;
      api.actionLabel = TYPES[type].name; rig.fit(TYPES[type].fit, aspect); flash = 1;
    },
    onTap() {
      palI = (palI + 1) % PALS.length; PALS[palI].forEach((a, k) => palT[k].set(...a));
      flash = 1; powerKick = 2; pulse(0.8); navigator.vibrate?.(10);
    },
    onDrag(ndc, dx, dy) { rig.orbit(dx, dy); },
    onOrbit(dx, dy) { rig.orbit(dx, dy); },
    onZoom(f) { rig.pinch(f); },
    resize(w, h, pr) {
      aspect = w / h; view.aspect = aspect; view.updateProjectionMatrix();
      rig.fit(TYPES[type].fit, aspect);
      u.uRes.value.set(w * pr, h * pr);
      u.uPix.value = 1.6 * u.uTanFov.value / (h * pr);
    },
    update(dt, t, { audio, gyro }) {
      rig.update(dt, gyro);
      u.uTime.value = t;
      u.uCamPos.value.copy(view.position);
      u.uCamRot.value.setFromMatrix4(view.matrixWorld);
      powerKick *= Math.exp(-dt * 2.5);
      u.uPower.value = 6.5 + 2.5 * Math.sin(t * 0.13) + audio.bass * 1.2 + powerKick;
      const s = 0.15 * t + audio.bass * 0.4;
      u.uC.value.set(
        0.45 * Math.cos(0.5 + s * 1.2) - 0.3, 0.45 * Math.cos(3.9 + s * 1.7),
        0.45 * Math.cos(1.4 + s * 1.3), 0.45 * Math.cos(1.1 + s * 2.5));
      m4.makeRotationAxis(axis, 0.18 * Math.sin(t * 0.21) + audio.bass * 0.12 + powerKick * 0.04);
      u.uKRot.value.setFromMatrix4(m4);
      flash *= Math.exp(-dt * 5); u.uFlash.value = flash;
      u.uAudio.value = audio.level; u.uBeat.value = audio.beat;
      const k = 1 - Math.exp(-dt * 3);
      u.uPa.value.lerp(palT[0], k); u.uPb.value.lerp(palT[1], k); u.uPc.value.lerp(palT[2], k); u.uPd.value.lerp(palT[3], k);
    },
  };
  return api;
}
