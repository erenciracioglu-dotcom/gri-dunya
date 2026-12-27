// What a driver or walker needs from a cell: solid walls, a road index, and crisp road surfaces.
import * as THREE from 'three';
import { rgb } from './shapes.js';
const BS = 40, key = (i, j) => (i + 60) * 1000 + j + 60;
class Bins {
  constructor() { this.m = new Map(); }
  put(x0, z0, x1, z1, v) { for (let i = Math.floor(x0 / BS); i <= x1 / BS; i++) for (let j = Math.floor(z0 / BS); j <= z1 / BS; j++) { const k = key(i, j); this.m.has(k) ? this.m.get(k).push(v) : this.m.set(k, [v]); } }
  near(x, z, r) { const s = new Set(); for (let i = Math.floor((x - r) / BS); i <= (x + r) / BS; i++) for (let j = Math.floor((z - r) / BS); j <= (z + r) / BS; j++) for (const v of this.m.get(key(i, j)) || []) s.add(v); return s; }
}
const closest = (px, pz, ax, az, bx, bz) => { const dx = bx - ax, dz = bz - az, l = dx * dx + dz * dz, t = l ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l)) : 0; return [ax + dx * t, az + dz * t]; };

export function streets(cell, cm, k, H) {
  const walls = new Bins(), roads = new Bins(), all = [], solids = [];
  for (const [kind, w, r] of cell.r) {
    if (kind > 1 || w < 35) continue;
    for (let i = 0; i + 3 < r.length; i += 2) {
      const s = [r[i] * k, r[i + 1] * k, r[i + 2] * k, r[i + 3] * k, w / 20], x0 = Math.min(s[0], s[2]), x1 = Math.max(s[0], s[2]), z0 = Math.min(s[1], s[3]), z1 = Math.max(s[1], s[3]);
      if (x1 < -40 || z1 < -40 || x0 > cm + 40 || z0 > cm + 40) continue;
      all.push(s); roads.put(Math.max(x0, -60), Math.max(z0, -60), Math.min(x1, cm + 60), Math.min(z1, cm + 60), s);
    }
  }
  return {
    solids,
    solid(r) { solids.push(r); let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (let i = 0; i < r.length; i += 2) { a = Math.min(a, r[i]); c = Math.max(c, r[i]); b = Math.min(b, r[i + 1]); d = Math.max(d, r[i + 1]); } walls.put(a, b, c, d, r); },
    // Nearest drivable road: { d distance, x, z, dx, dz direction, hw half width }
    road(px, pz, wide) {
      let best = null;
      for (const s of wide ? all : roads.near(px, pz, 14)) {
        const [x, z] = closest(px, pz, s[0], s[1], s[2], s[3]); if (wide && (x < 0 || z < 0 || x > cm || z > cm)) continue;
        const d = Math.hypot(px - x, pz - z); if (best && d >= best.d) continue;
        const l = Math.hypot(s[2] - s[0], s[3] - s[1]) || 1; best = { d, x, z, dx: (s[2] - s[0]) / l, dz: (s[3] - s[1]) / l, hw: s[4] };
      }
      return best;
    },
    // The nearest road surface within r metres of a building, as [x, z, distance, half its width], or null. Cheap: looks at one ring of bins.
    front(px, pz, r) {
      let bx = 0, bz = 0, bd = r, hw = 0;
      for (let i = Math.floor((px - r) / BS); i <= (px + r) / BS; i++) for (let j = Math.floor((pz - r) / BS); j <= (pz + r) / BS; j++) for (const s of roads.m.get(key(i, j)) || []) { const [x, z] = closest(px, pz, s[0], s[1], s[2], s[3]), d = Math.hypot(px - x, pz - z); if (d < bd) { bd = d; bx = x; bz = z; hw = s[4]; } }
      return bd < r ? [bx, bz, bd, hw] : null;
    },
    // Trees at the edge of a road move up to 2.6 m onto the verge; those in the middle of it are left out.
    // Returns [x, z, free space to the road, id]
    trees(t, k) {
      const out = [];
      for (let i = 0; i < t.length; i += 2) {
        let x = t[i] * k, z = t[i + 1] * k, r = this.road(x, z), free = r ? r.d - r.hw : 99;
        if (free <= 1.1) {
          if (free < -1.5 || r.d < 0.3) continue;
          const s = (r.hw + 1.2) / r.d; x = r.x + (x - r.x) * s; z = r.z + (z - r.z) * s; r = this.road(x, z); free = r ? r.d - r.hw : 99;
          if (free < 0.9 || this.push(x, z, 0.5)) continue;
        }
        out.push([x, z, free, t[i] + ',' + t[i + 1]]);
      }
      return out;
    },
    // Where a circle of radius r has to move to be clear of the walls, or null
    push(px, pz, r) {
      let hit = false; const x0 = px, z0 = pz;
      for (const w of walls.near(px, pz, r)) {
        let inside = false, bd = 1e9, bx = 0, bz = 0;
        for (let i = 0, n = w.length, j = n - 2; i < n; j = i, i += 2) {
          if ((w[i + 1] > pz) !== (w[j + 1] > pz) && px < ((w[j] - w[i]) * (pz - w[i + 1])) / (w[j + 1] - w[i + 1]) + w[i]) inside = !inside;
          const [x, z] = closest(px, pz, w[j], w[j + 1], w[i], w[i + 1]), d = Math.hypot(px - x, pz - z); if (d < bd) { bd = d; bx = x; bz = z; }
        }
        if (!inside && bd >= r) continue; hit = true;
        const l = bd || 1, s = inside ? -1 : 1; px = bx + ((px - bx) / l) * s * r; pz = bz + ((pz - bz) / l) * s * r;
      }
      return hit ? [px - x0, pz - z0] : null;
    }
  };
}

// Drawn right after the ground, in painter's order (paths, streets, main roads, lane marks) and without writing depth,
// so overlapping pieces can never flicker against each other.
const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -12, depthWrite: false });
const COL = ['#77766f', '#8b8982', '#d6c7a6'];
// Road surfaces as triangles: sharp at eye level, where the painted ground would blur
export function roadArrays(cell, cm, k, H) {
  const p = [], c = [], marks = [];
  const quad = (a, b, d, e, col) => { p.push(...a, ...b, ...d, ...a, ...d, ...e); for (let i = 0; i < 6; i++) c.push(...col); };
  const P = (x, z, y) => [x, H(x, z) + y, z];
  for (const [kind, w, r] of [...cell.r].sort((a, b) => b[0] - a[0])) {
    if (kind > 2) continue; const hw = w / 20, y = cell.grey ? 0.1 : [0.14, 0.1, 0.06][kind], col = rgb(cell.grey ? '#f3f3f2' : COL[kind]); let run = 0;
    for (let i = 0; i + 3 < r.length; i += 2) {
      let ax = r[i] * k, az = r[i + 1] * k, bx = r[i + 2] * k, bz = r[i + 3] * k, dx = bx - ax, dz = bz - az, t0 = 0, t1 = 1, ok = true;
      for (const [q, s] of [[-dx, ax], [dx, cm - ax], [-dz, az], [dz, cm - az]]) { if (!q) { if (s < 0) ok = false; } else { const t = s / q; if (q < 0) t0 = Math.max(t0, t); else t1 = Math.min(t1, t); } }
      const len = Math.hypot(dx, dz); if (!ok || t0 >= t1 || len < 0.05) continue;
      const ux = dx / len, uz = dz / len, nx = -uz * hw, nz = ux * hw, a = t0 * len, b = t1 * len, n = Math.max(1, Math.ceil((b - a) / 5));
      for (let j = 0; j < n; j++) { const s = a + ((b - a) * j) / n, e = a + ((b - a) * (j + 1)) / n, x0 = ax + ux * s, z0 = az + uz * s, x1 = ax + ux * e, z1 = az + uz * e; quad(P(x0 + nx, z0 + nz, y), P(x1 + nx, z1 + nz, y), P(x1 - nx, z1 - nz, y), P(x0 - nx, z0 - nz, y), col); }
      if (t1 === 1 && i + 4 < r.length) for (let j = 0; j < 10; j++) { const u = (j / 10) * 2 * Math.PI, v = ((j + 1) / 10) * 2 * Math.PI; p.push(...P(bx, bz, y), ...P(bx + Math.cos(v) * hw, bz + Math.sin(v) * hw, y), ...P(bx + Math.cos(u) * hw, bz + Math.sin(u) * hw, y)); c.push(...col, ...col, ...col); }
      if (kind === 0 && !cell.grey) { const m = rgb('#e9e6da'), h = 0.08; for (let s = Math.ceil((run + a) / 9) * 9 - run; s + 3 < b; s += 9) { const x0 = ax + ux * s, z0 = az + uz * s, x1 = x0 + ux * 3, z1 = z0 + uz * 3, ex = -uz * h, ez = ux * h; marks.push([P(x0 + ex, z0 + ez, 0.15), P(x1 + ex, z1 + ez, 0.15), P(x1 - ex, z1 - ez, 0.15), P(x0 - ex, z0 - ez, 0.15), m]); } }
      run += len;
    }
  }
  for (const m of marks) quad(...m);
  return p.length ? { position: new Float32Array(p), color: new Float32Array(c) } : null;
}
export function roadMesh(a) {
  const g = new THREE.BufferGeometry(), n = new Float32Array(a.position.length); for (let i = 1; i < n.length; i += 3) n[i] = 1;
  g.setAttribute('position', new THREE.BufferAttribute(a.position, 3)); g.setAttribute('normal', new THREE.BufferAttribute(n, 3)); g.setAttribute('color', new THREE.BufferAttribute(a.color, 3));
  const m = new THREE.Mesh(g, mat); m.receiveShadow = true; m.renderOrder = 1; return m;
}
