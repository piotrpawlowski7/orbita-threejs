import * as THREE from 'three';

// Colourful HDR studio environment, prefiltered with PMREM for image-based lighting.
let cached = null;
export function getEnv(renderer) {
  if (cached) return cached;
  const scene = new THREE.Scene();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(50, 48, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec3 vP;
      void main(){
        float y = vP.y;
        vec3 c = mix(vec3(0.015, 0.01, 0.03), vec3(0.09, 0.04, 0.22), smoothstep(-0.3, 1.0, y));
        c += vec3(1.0, 0.25, 0.55) * pow(max(0.0, dot(vP, normalize(vec3(1.0, 0.25, 0.3)))), 10.0) * 2.5;
        c += vec3(0.1, 0.7, 1.0) * pow(max(0.0, dot(vP, normalize(vec3(-1.0, 0.1, -0.4)))), 8.0) * 2.0;
        c += vec3(0.04, 0.02, 0.06) * (1.0 - abs(y));
        gl_FragColor = vec4(c, 1.0);
      }`,
  }));
  scene.add(sky);
  const panel = (color, intensity, pos, sx, sy) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), side: THREE.DoubleSide }));
    m.position.set(...pos); m.scale.set(sx, sy, 1); m.lookAt(0, 0, 0); scene.add(m);
  };
  panel('#ff2d95', 7, [9, 3, 3], 5, 12);
  panel('#00e5ff', 7, [-9, 2, -3], 4, 12);
  panel('#ffffff', 5, [0, 12, 0], 14, 3);
  panel('#7c4dff', 6, [2, -2, -10], 12, 3);
  panel('#ffb347', 5, [-3, 5, 9], 6, 2);
  const pmrem = new THREE.PMREMGenerator(renderer);
  cached = pmrem.fromScene(scene, 0.03).texture;
  pmrem.dispose();
  return cached;
}
