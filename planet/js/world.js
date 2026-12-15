// Planet height field: generated once on the CPU (equirectangular), plus a CPU mirror of
// terrain damage so gameplay can ask "how high is the ground here / is this ocean?".
import { makeNoise, rng32 } from './noise.js';

export const R = 10;            // planet radius (world units)
export const W = 1024, H = 512;  // height map resolution
export const STAMP = { CRATER: 0, RAISE: 1, TRENCH: 2, SCORCH: 3, FALLOUT: 4 };

const TAU = Math.PI * 2;
export const uvOf = (x, y, z) => [Math.atan2(z, x) / TAU + 0.5, Math.asin(Math.max(-1, Math.min(1, y))) / Math.PI + 0.5];

export class World {
  constructor() {
    const N = W * H;
    this.dirs = new Float32Array(N * 3);
    for (let j = 0; j < H; j++) {
      const lat = ((j + 0.5) / H) * Math.PI - Math.PI / 2, cl = Math.cos(lat), sl = Math.sin(lat);
      for (let i = 0; i < W; i++) {
        const lon = ((i + 0.5) / W) * TAU - Math.PI, k = (j * W + i) * 3;
        this.dirs[k] = cl * Math.cos(lon); this.dirs[k + 1] = sl; this.dirs[k + 2] = cl * Math.sin(lon);
      }
    }
    this.base = new Float32Array(N);
    this.moist = new Float32Array(N);
    this.dmg = new Float32Array(N);
  }

  generate(seed) {
    const n1 = makeNoise(seed), n2 = makeNoise(seed + 101), n3 = makeNoise(seed + 202);
    const N = W * H, cont = new Float32Array(N), mnt = new Float32Array(N);
    const rr = rng32(seed);
    const ox = rr() * 50, oy = rr() * 50, oz = rr() * 50;
    for (let t = 0; t < N; t++) {
      const x = this.dirs[t * 3] + ox, y = this.dirs[t * 3 + 1] + oy, z = this.dirs[t * 3 + 2] + oz;
      // domain warp
      const wx = n2(x * 0.9, y * 0.9, z * 0.9) * 0.45 + n2(x * 2.1, y * 2.1, z * 2.1) * 0.15;
      const wy = n3(x * 0.9 + 9, y * 0.9, z * 0.9) * 0.45;
      const px = x * 1.15 + wx, py = y * 1.15 + wy, pz = z * 1.15 - wx;
      let s = 0, a = 0.55, f = 1;
      for (let o = 0; o < 5; o++) { s += a * n1(px * f, py * f, pz * f); f *= 2.05; a *= 0.5; }
      cont[t] = s;
      const r1 = 1 - Math.abs(n3(x * 3.3, y * 3.3, z * 3.3)), r2 = 1 - Math.abs(n2(x * 7.1, y * 7.1, z * 7.1));
      mnt[t] = r1 * r1 * 0.75 + r2 * r2 * 0.25;
      this.moist[t] = 0.5 + 0.5 * (n3(x * 1.7 + 4, y * 1.7, z * 1.7) * 0.7 + n2(x * 4.3, y * 4.3, z * 4.3 + 2) * 0.3);
    }
    // sea level so that ~34% of the surface (area-weighted) is land
    const bins = 2048, hist = new Float64Array(bins);
    let lo = Infinity, hi = -Infinity;
    for (let t = 0; t < N; t++) { lo = Math.min(lo, cont[t]); hi = Math.max(hi, cont[t]); }
    let total = 0;
    for (let j = 0; j < H; j++) {
      const w = Math.cos(((j + 0.5) / H) * Math.PI - Math.PI / 2);
      for (let i = 0; i < W; i++) { const b = Math.min(bins - 1, Math.floor(((cont[j * W + i] - lo) / (hi - lo)) * bins)); hist[b] += w; total += w; }
    }
    let acc = 0, thr = hi;
    for (let b = 0; b < bins; b++) { acc += hist[b]; if (acc >= total * 0.66) { thr = lo + ((b + 0.5) / bins) * (hi - lo); break; } }
    const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    for (let t = 0; t < N; t++) {
      const e = cont[t] - thr;
      let h;
      if (e > 0) {
        const mm = sm(0.04, 0.28, e);
        h = 0.006 + 0.1 * sm(0, 0.35, e) + mnt[t] * 0.26 * mm;
      } else {
        h = -0.015 - 0.33 * sm(0, 0.22, -e);
      }
      this.base[t] = h;
    }
    this.dmg.fill(0);
    this.seed = seed;
  }

  // Bilinear sample of base + damage at a unit direction.
  heightAt(x, y, z) {
    const [u, v] = uvOf(x, y, z);
    const fx = u * W - 0.5, fy = Math.max(0, Math.min(H - 1.001, v * H - 0.5));
    const i0 = Math.floor(fx), j0 = Math.floor(fy), tx = fx - i0, ty = fy - j0;
    const a = (i0 + W) % W, b = (i0 + 1 + W) % W, j1 = Math.min(H - 1, j0 + 1);
    const s = (i, j) => this.base[j * W + i] + this.dmg[j * W + i];
    return (s(a, j0) * (1 - tx) + s(b, j0) * tx) * (1 - ty) + (s(a, j1) * (1 - tx) + s(b, j1) * tx) * ty;
  }
  moistAt(x, y, z) {
    const [u, v] = uvOf(x, y, z);
    return this.moist[Math.min(H - 1, Math.floor(v * H)) * W + (Math.floor(u * W) % W)];
  }

  // Same height profile as the GPU stamp shader (heat/scorch only exist on the GPU).
  applyStamp(s) {
    let cx, cy, cz, reach;
    if (s.kind === STAMP.TRENCH) {
      cx = s.a[0] + s.b[0]; cy = s.a[1] + s.b[1]; cz = s.a[2] + s.b[2];
      const l = Math.hypot(cx, cy, cz) || 1; cx /= l; cy /= l; cz /= l;
      const ab = Math.acos(Math.max(-1, Math.min(1, s.a[0] * s.b[0] + s.a[1] * s.b[1] + s.a[2] * s.b[2])));
      reach = ab / 2 + s.r * 1.1;
    } else { [cx, cy, cz] = s.a; reach = s.r * (s.kind === STAMP.CRATER ? 1.7 : 1.05); }
    if (s.kind === STAMP.SCORCH || s.kind === STAMP.FALLOUT) return;
    const lat0 = Math.asin(Math.max(-1, Math.min(1, cy))), lon0 = Math.atan2(cz, cx);
    const j0 = Math.max(0, Math.floor(((lat0 - reach + Math.PI / 2) / Math.PI) * H) - 1);
    const j1 = Math.min(H - 1, Math.ceil(((lat0 + reach + Math.PI / 2) / Math.PI) * H) + 1);
    const cosMax = Math.cos(Math.min(Math.PI / 2 - 0.01, Math.abs(lat0) + reach));
    const dlon = Math.abs(lat0) + reach > Math.PI / 2 - 0.02 ? Math.PI : Math.min(Math.PI, reach / Math.max(cosMax, 0.02));
    const iC = ((lon0 + Math.PI) / TAU) * W, di = Math.ceil((dlon / TAU) * W) + 1;
    let nx = 0, ny = 0, nz = 0;
    if (s.kind === STAMP.TRENCH) {
      nx = s.a[1] * s.b[2] - s.a[2] * s.b[1]; ny = s.a[2] * s.b[0] - s.a[0] * s.b[2]; nz = s.a[0] * s.b[1] - s.a[1] * s.b[0];
      const l = Math.hypot(nx, ny, nz); if (l > 1e-6) { nx /= l; ny /= l; nz /= l; }
    }
    for (let j = j0; j <= j1; j++) {
      for (let ii = Math.floor(iC - di); ii <= Math.ceil(iC + di); ii++) {
        const i = ((ii % W) + W) % W, t = j * W + i;
        const px = this.dirs[t * 3], py = this.dirs[t * 3 + 1], pz = this.dirs[t * 3 + 2];
        let d;
        if (s.kind === STAMP.TRENCH) d = arcDist(px, py, pz, s.a, s.b, nx, ny, nz);
        else d = Math.acos(Math.max(-1, Math.min(1, px * s.a[0] + py * s.a[1] + pz * s.a[2])));
        const x = d / s.r;
        if (s.kind === STAMP.CRATER) {
          if (x > 1.7) continue;
          this.dmg[t] += -s.depth * Math.max(0, 1 - x * x) + s.depth * (s.rim ?? 0.3) * Math.exp(-(((x - 1) / 0.22) ** 2));
        } else if (s.kind === STAMP.RAISE) {
          if (x < 1) this.dmg[t] += s.depth * Math.pow(1 - x, 1.5);
        } else if (s.kind === STAMP.TRENCH) {
          if (x < 1) this.dmg[t] += -s.depth * (1 - x * x);
        }
        if (this.dmg[t] < -0.6) this.dmg[t] = -0.6;
      }
    }
  }
}

// Angular distance from p to the great-circle arc a→b (n = normalized a×b).
export function arcDist(px, py, pz, a, b, nx, ny, nz) {
  if (nx === 0 && ny === 0 && nz === 0) return Math.acos(Math.max(-1, Math.min(1, px * a[0] + py * a[1] + pz * a[2])));
  const dn = px * nx + py * ny + pz * nz;
  let qx = px - nx * dn, qy = py - ny * dn, qz = pz - nz * dn;
  const ql = Math.hypot(qx, qy, qz) || 1; qx /= ql; qy /= ql; qz /= ql;
  // inside the arc if a×q and q×b both point along n
  const s1 = (a[1] * qz - a[2] * qy) * nx + (a[2] * qx - a[0] * qz) * ny + (a[0] * qy - a[1] * qx) * nz;
  const s2 = (qy * b[2] - qz * b[1]) * nx + (qz * b[0] - qx * b[2]) * ny + (qx * b[1] - qy * b[0]) * nz;
  if (s1 >= 0 && s2 >= 0) return Math.asin(Math.min(1, Math.abs(dn)));
  return Math.min(Math.acos(Math.max(-1, Math.min(1, px * a[0] + py * a[1] + pz * a[2]))), Math.acos(Math.max(-1, Math.min(1, px * b[0] + py * b[1] + pz * b[2]))));
}
