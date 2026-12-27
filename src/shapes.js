// A tiny triangle builder: position, normal, colour, and window data per vertex.
import * as THREE from 'three';
import earcut from 'earcut';
const colors = new Map();
export const rgb = h => { if (!colors.has(h)) { const c = new THREE.Color(h); colors.set(h, [c.r, c.g, c.b]); } return colors.get(h); };

export class Builder {
  constructor() { this.p = []; this.n = []; this.c = []; this.w = []; this.items = []; }
  get tris() { return this.p.length / 9; }
  // win: per-vertex [bay, metres above ground, wall height, seed]; null = plain surface
  tri(a, b, c, col, win) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; const l = Math.hypot(x, y, z);
    if (l < 1e-9) return; x /= l; y /= l; z /= l;
    this.p.push(...a, ...b, ...c); this.n.push(x, y, z, x, y, z, x, y, z); this.c.push(...col, ...col, ...col);
    if (win) this.w.push(...win[0], ...win[1], ...win[2]); else this.w.push(0, 99, -1, 0, 0, 99, -1, 0, 0, 99, -1, 0);
  }
  up(a, b, c, col) { // force the face to look upwards
    const y = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
    y >= 0 ? this.tri(a, b, c, col) : this.tri(a, c, b, col);
  }
  walls(r, y0, y1, ground, col, seed, windows) {
    const H = y1 - ground;
    for (let i = 0, n = r.length, j = n - 2; i < n; j = i, i += 2) {
      const ax = r[j], az = r[j + 1], bx = r[i], bz = r[i + 1], L = Math.hypot(bx - ax, bz - az);
      if (L < 0.05) continue;
      const bays = windows && L > 2.4 ? Math.max(1, Math.round(L / 2.9)) : 0, h = bays ? H : -1, s = seed + i * 0.37;
      const A = [ax, y0, az], B = [bx, y0, bz], C = [bx, y1, bz], D = [ax, y1, az], lo = y0 - ground;
      const wa = [0, lo, h, s], wb = [bays, lo, h, s], wc = [bays, H, h, s], wd = [0, H, h, s];
      this.tri(A, C, B, col, [wa, wc, wb]); this.tri(A, D, C, col, [wa, wd, wc]);
    }
  }
  flat(r, y, col) {
    const t = earcut(r), P = i => [r[t[i] * 2], y, r[t[i] * 2 + 1]];
    for (let i = 0; i < t.length; i += 3) this.up(P(i), P(i + 1), P(i + 2), col);
  }
  hipRoof(r, y, o, col) {
    const k = Math.max(0, (o.L - o.W) / 2), rh = Math.min(3.6, o.W * 0.27);
    const top = (x, z) => { const s = Math.max(-k, Math.min(k, (x - o.x) * o.dx + (z - o.z) * o.dz)); return [o.x + o.dx * s, y + rh, o.z + o.dz * s]; };
    for (let i = 0, n = r.length, j = n - 2; i < n; j = i, i += 2) {
      const a = [r[j], y, r[j + 1]], b = [r[i], y, r[i + 1]], pa = top(r[j], r[j + 1]), pb = top(r[i], r[i + 1]);
      this.up(a, b, pb, col); if (Math.hypot(pa[0] - pb[0], pa[2] - pb[2]) > 0.05) this.up(a, pb, pa, col);
    }
  }
  // Primitive with its base centre at (x,y,z), size [w,h,d], turned by deg around the vertical
  part(shape, [x, y, z], [w, h, d], deg, hex, windows, seed = 0) {
    const col = rgb(hex), a = (deg * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
    const P = (px, py, pz) => [x + px * ca + pz * sa, y + py, z - px * sa + pz * ca];
    const W = w / 2, D = d / 2;
    if (shape === 'box') {
      const r = [[-W, -D], [W, -D], [W, D], [-W, D]].flatMap(q => { const v = P(q[0], 0, q[1]); return [v[0], v[2]]; });
      this.walls(r, y, y + h, y, col, seed, windows); this.flat(r, y + h, col); return;
    }
    if (shape === 'gable' || shape === 'hip') {
      const k = shape === 'gable' ? W : Math.max(0, W - D);
      const A = P(-W, 0, -D), B = P(W, 0, -D), C = P(W, 0, D), E = P(-W, 0, D), R = P(-k, h, 0), S = P(k, h, 0);
      this.up(A, B, S, col); this.up(A, S, R, col); this.up(C, E, R, col); this.up(C, R, S, col);
      this.tri(C, B, S, col); this.tri(A, E, R, col); return;
    }
    const n = w > 8 ? 28 : 14, m = shape === 'dome' ? 7 : 1;
    const ring = i => { // radius factor and height at step i
      if (shape === 'cylinder') return [1, i * h];
      if (shape === 'cone') return [1 - i, i * h];
      const t = ((i / m) * Math.PI) / 2; return [Math.cos(t), Math.sin(t) * h];
    };
    const q = (t, r, e) => P(Math.cos(t) * W * r, e, Math.sin(t) * D * r);
    for (let i = 0; i < m; i++) {
      const [r0, h0] = ring(i), [r1, h1] = ring(i + 1);
      for (let j = 0; j < n; j++) {
        const t0 = (j / n) * 2 * Math.PI, t1 = ((j + 1) / n) * 2 * Math.PI;
        this.tri(q(t0, r0, h0), q(t1, r1, h1), q(t1, r0, h0), col);
        if (r1 > 1e-6) this.tri(q(t0, r0, h0), q(t0, r1, h1), q(t1, r1, h1), col);
      }
    }
    if (shape === 'cylinder') this.flat(Array.from({ length: n }, (_, j) => { const v = q((j / n) * 2 * Math.PI, 1, 0); return [v[0], v[2]]; }).flat(), y + h, col);
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.p), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(this.n), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.c), 3));
    g.setAttribute('win', new THREE.BufferAttribute(new Float32Array(this.w), 4));
    this.p = { length: this.p.length }; this.n = this.c = this.w = null;
    return g;
  }
}
// Smallest rectangle around a ring, tried along its own edges
export function box2(r) {
  let best = null;
  for (let i = 0, n = r.length, j = n - 2; i < n; j = i, i += 2) {
    let dx = r[i] - r[j], dz = r[i + 1] - r[j + 1]; const l = Math.hypot(dx, dz); if (l < 0.3) continue; dx /= l; dz /= l;
    let a = 1e9, b = -1e9, c = 1e9, d = -1e9;
    for (let k = 0; k < n; k += 2) { const s = r[k] * dx + r[k + 1] * dz, t = -r[k] * dz + r[k + 1] * dx; a = Math.min(a, s); b = Math.max(b, s); c = Math.min(c, t); d = Math.max(d, t); }
    const A = (b - a) * (d - c); if (best && A >= best.A) continue;
    const s = (a + b) / 2, t = (c + d) / 2, x = s * dx - t * dz, z = s * dz + t * dx;
    best = b - a >= d - c ? { A, L: b - a, W: d - c, x, z, dx, dz } : { A, L: d - c, W: b - a, x, z, dx: -dz, dz: dx };
  }
  return best;
}
