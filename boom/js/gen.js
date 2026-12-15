// City layout generator. Pure JS (no three.js) so it can be checked in Node.
// The map is a G×G grid of ground cells; buildings are stacks of voxels (one cell wide, one floor high).
export const G = 74, SP = 0.22, HALF = (G * SP) / 2, VH = 0.2, BASE = 0.3;
export const T = { ROAD: 0, WALK: 1, LOT: 2, PARK: 3 };
export const K = { CONCRETE: 0, GLASS: 1, BRICK: 2, TREE: 3 };

export function rng32(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const cellX = (i) => (i + 0.5) * SP - HALF;
export const cellOf = (x) => Math.floor((x + HALF) / SP);

const PAL = {
  [K.CONCRETE]: [0x9a9ca3, 0xb3ab9c, 0x858a93, 0xc2b6a2, 0x7a808a, 0xa7a29a],
  [K.GLASS]: [0x41698a, 0x355a78, 0x5580a0, 0x3d6670, 0x6a7fa8],
  [K.BRICK]: [0x94503d, 0xa8634b, 0x7f4434, 0xb07a55],
};
const VALUE = { [K.CONCRETE]: 1.6, [K.GLASS]: 4.2, [K.BRICK]: 1.1, [K.TREE]: 0.03 }; // mln zł per voxel

const pick = (r, a) => a[Math.floor(r() * a.length)];
const shade = (hex, f) => {
  const c = (s) => Math.max(0, Math.min(255, Math.round(((hex >> s) & 255) * f)));
  return (c(16) << 16) | (c(8) << 8) | c(0);
};

export function generate(seed) {
  const r = rng32(seed);
  const cell = new Uint8Array(G * G);
  const lamp = new Uint8Array(G * G);
  for (let i = 0; i < G; i++) for (let j = 0; j < G; j++) {
    cell[i * G + j] = (i % 9) < 2 || (j % 9) < 2 ? T.ROAD : T.WALK;
    // street lamps along the roads, not on crossings
    const onI = i % 9 === 1 && j % 9 > 1, onJ = j % 9 === 1 && i % 9 > 1;
    if ((onI && j % 3 === 0) || (onJ && i % 3 === 0)) lamp[i * G + j] = 1;
  }

  const buildings = [];
  // Voxel list: flat arrays filled below
  const V = { i: [], j: [], k: [], b: [], col: [], val: [] };

  const addBuilding = (i0, j0, w, d, h, kind, shape) => {
    const b = {
      i0, j0, w, d, h, kind, start: V.i.length, count: 0,
      seed: r(), lit: kind === K.TREE ? 0 : 0.14 + r() * 0.36,
      grid: new Int32Array(w * d * h).fill(-1),
    };
    const base = kind === K.TREE ? 0 : pick(r, PAL[kind]);
    const band = r() < 0.4; // alternating floor shades
    for (let k = 0; k < h; k++) for (let a = 0; a < w; a++) for (let c = 0; c < d; c++) {
      if (!shape(a, c, k)) continue;
      let col;
      if (kind === K.TREE) col = k === 0 ? 0x4a3322 : pick(r, [0x2f7a3a, 0x3a8a3f, 0x2a6a40, 0x4b8a32]);
      else {
        col = band && k % 2 ? shade(base, 0.85) : base;
        if (k === h - 1) col = shade(base, 0.7); // roof rim
        col = shade(col, 0.94 + r() * 0.12);
      }
      b.grid[(k * w + a) * d + c] = V.i.length;
      V.i.push(i0 + a); V.j.push(j0 + c); V.k.push(k); V.b.push(buildings.length); V.col.push(col);
      V.val.push(VALUE[kind] * (k === 0 && kind !== K.TREE ? 1.4 : 1));
      b.count++;
    }
    buildings.push(b);
    for (let a = 0; a < w; a++) for (let c = 0; c < d; c++) cell[(i0 + a) * G + j0 + c] = kind === K.TREE ? T.PARK : T.LOT;
  };

  const full = () => true;
  const nb = Math.floor(G / 9);
  for (let bi = 0; bi < nb; bi++) for (let bj = 0; bj < nb; bj++) {
    const i0 = bi * 9 + 2, j0 = bj * 9 + 2;
    const dist = Math.hypot(cellX(i0 + 3), cellX(j0 + 3));
    const down = Math.exp(-((dist / 4.3) ** 2));
    const roll = r();
    const floors = (lo, hi) => Math.max(1, Math.round(lo + r() * (hi - lo)));
    const tall = () => floors(2 + down * 6, 5 + down * 24);

    if (roll < 0.14 && down < 0.4) {
      // park with trees
      for (let a = 0; a < 7; a++) for (let c = 0; c < 7; c++) cell[(i0 + a) * G + j0 + c] = T.PARK;
      const used = new Set();
      for (let t = 0; t < 10; t++) {
        const a = Math.floor(r() * 7), c = Math.floor(r() * 7);
        if (used.has(a * 7 + c)) continue;
        used.add(a * 7 + c);
        addBuilding(i0 + a, j0 + c, 1, 1, 2, K.TREE, full);
      }
    } else if (down > 0.5 && roll < 0.55) {
      // downtown: podium + tower + spire
      const h = floors(18, 30), pod = floors(2, 4), spire = r() < 0.6;
      addBuilding(i0 + 1, j0 + 1, 5, 5, h, r() < 0.7 ? K.GLASS : K.CONCRETE, (a, c, k) => {
        if (k < pod) return true;
        if (spire && k >= h - 3) return a === 2 && c === 2;
        return a >= 1 && a <= 3 && c >= 1 && c <= 3;
      });
    } else if (roll < 0.75) {
      // four 3×3 lots
      for (const [a, c] of [[0, 0], [4, 0], [0, 4], [4, 4]]) {
        if (r() < 0.08) continue;
        const h = tall();
        const kind = h > 12 ? (r() < 0.6 ? K.GLASS : K.CONCRETE) : r() < 0.35 ? K.BRICK : K.CONCRETE;
        const setback = h > 10 && r() < 0.5 ? Math.floor(h * (0.55 + r() * 0.2)) : 99;
        addBuilding(i0 + a, j0 + c, 3, 3, h, kind, (x, z, k) => k < setback || (x === 1 && z === 1) || (k < setback + 3 && (x === 1 || z === 1)));
      }
    } else {
      // two long slabs
      const rot = r() < 0.5;
      for (const off of [0, 4]) {
        const h = floors(3, 6 + down * 8), kind = r() < 0.4 ? K.BRICK : K.CONCRETE;
        if (rot) addBuilding(i0 + off, j0, 3, 7, h, kind, full);
        else addBuilding(i0, j0 + off, 7, 3, h, kind, full);
      }
    }
  }

  const n = V.i.length;
  return {
    cell, lamp, buildings, n,
    vi: Int16Array.from(V.i), vj: Int16Array.from(V.j), vk: Int16Array.from(V.k),
    vb: Int32Array.from(V.b), vcol: Uint32Array.from(V.col), vval: Float32Array.from(V.val),
  };
}
