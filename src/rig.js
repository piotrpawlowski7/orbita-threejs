import * as THREE from 'three';

const clamp = THREE.MathUtils.clamp;

// Orbit camera with inertia, pinch zoom, auto-rotation and gyroscope parallax.
export class Rig {
  constructor(camera, o = {}) {
    this.camera = camera;
    this.theta = o.theta ?? 0;
    this.phi = o.phi ?? Math.PI / 2;
    this.radius = o.radius ?? 10;
    this.auto = o.auto ?? 0.08;
    this.target = o.target ?? new THREE.Vector3();
    this.minPhi = o.minPhi ?? 0.15;
    this.maxPhi = o.maxPhi ?? Math.PI - 0.15;
    this.minZoom = o.minZoom ?? 0.3;
    this.maxZoom = o.maxZoom ?? 2.2;
    this.zoom = 1; this.zoomT = 1;
    this.vt = 0; this.vp = 0;
    this.gx = 0; this.gy = 0;
  }
  orbit(dx, dy) {
    const k = 0.006;
    this.theta -= dx * k; this.phi = clamp(this.phi - dy * k, this.minPhi, this.maxPhi);
    this.vt = -dx * k * 0.6; this.vp = -dy * k * 0.6;
  }
  pinch(f) { this.zoomT = clamp(this.zoomT / f, this.minZoom, this.maxZoom); }
  // Fit an object of the given radius into a camera with the given aspect.
  fit(objRadius, aspect) {
    const t = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    this.radius = objRadius / (t * Math.min(aspect, 1));
  }
  update(dt, gyro) {
    const decay = Math.exp(-dt * 4);
    this.theta += this.vt + this.auto * dt;
    this.phi = clamp(this.phi + this.vp, this.minPhi, this.maxPhi);
    this.vt *= decay; this.vp *= decay;
    this.zoom += (this.zoomT - this.zoom) * (1 - Math.exp(-dt * 6));
    const g = 1 - Math.exp(-dt * 5);
    this.gx += ((gyro?.x || 0) - this.gx) * g;
    this.gy += ((gyro?.y || 0) - this.gy) * g;
    const th = this.theta + this.gx * 0.6;
    const ph = clamp(this.phi + this.gy * 0.4, 0.05, Math.PI - 0.05);
    const r = this.radius * this.zoom;
    const c = this.camera;
    c.position.set(
      this.target.x + r * Math.sin(ph) * Math.sin(th),
      this.target.y + r * Math.cos(ph),
      this.target.z + r * Math.sin(ph) * Math.cos(th));
    c.lookAt(this.target);
    c.updateMatrixWorld();
  }
}

// Unproject a touch point (NDC) onto a plane through `point` facing the camera.
const _ray = new THREE.Raycaster(), _plane = new THREE.Plane(), _n = new THREE.Vector3();
export function pointerOnPlane(ndc, camera, out, point = new THREE.Vector3(), normal = null) {
  _ray.setFromCamera(ndc, camera);
  if (normal) _n.copy(normal); else camera.getWorldDirection(_n).negate();
  _plane.setFromNormalAndCoplanarPoint(_n, point);
  return _ray.ray.intersectPlane(_plane, out);
}
export function rayFrom(ndc, camera) { _ray.setFromCamera(ndc, camera); return _ray.ray; }
