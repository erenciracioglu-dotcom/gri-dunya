// A tiny triangle builder: position, normal, colour, and window data per vertex.
import * as THREE from 'three';
import earcut from 'earcut';
const colors = new Map();
export const rgb = h => { if (!colors.has(h)) { const c = new THREE.Color(h); colors.set(h, [c.r, c.g, c.b]); } return colors.get(h); };

export class Builder {
  constructor() { this.plain = 0; this.p = []; this.n = []; this.c = []; this.w = []; this.f = []; this.items = []; }
  get tris() { return this.p.length / 9; }
  // win: per-vertex [bay, metres above ground, wall height, seed]; null = plain surface
  tri(a, b, c, col, win, face = 0) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; const l = Math.hypot(x, y, z);
    if (l < 1e-9) return; x /= l; y /= l; z /= l;
    this.p.push(...a, ...b, ...c); this.n.push(x, y, z, x, y, z, x, y, z); this.c.push(...col, ...col, ...col);
    if (!face) face = this.plain;
    this.f.push(face, face, face); if (win) this.w.push(...win[0], ...win[1], ...win[2]); else this.w.push(0, 99, -1, 0, 0, 99, -1, 0, 0, 99, -1, 0);
  }
  up(a, b, c, col, face = 0) { // force the face to look upwards
    const y = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
    y >= 0 ? this.tri(a, b, c, col, null, face) : this.tri(a, c, b, col, null, face);
  }
  // ground: height of the lowest floor, or a function giving it per wall
  // look(ax, az, bx, bz): what kind of wall this side is (see facade.js)
  walls(r, y0, y1, ground, col, seed, windows, look = null) {
    for (let i = 0, n = r.length, j = n - 2; i < n; j = i, i += 2) {
      const ax = r[j], az = r[j + 1], bx = r[i], bz = r[i + 1], L = Math.hypot(bx - ax, bz - az);
      if (L < 0.05) continue; const zero = typeof ground === 'number' ? ground : ground(ax, az, bx, bz), H = y1 - zero;
      const bays = windows && L > 2.4 ? Math.max(1, Math.round(L / 2.9)) : 0, h = bays ? H : -1, s = seed + i * 0.37;
      const face = look ? look(ax, az, bx, bz) : 0, wide = bays || L / 2.9, A = [ax, y0, az], B = [bx, y0, bz], C = [bx, y1, bz], D = [ax, y1, az], lo = y0 - zero;
      const wa = [0, lo, h, s], wb = [wide, lo, h, s], wc = [wide, H, h, s], wd = [0, H, h, s];
      this.tri(A, C, B, col, [wa, wc, wb], face); this.tri(A, D, C, col, [wa, wd, wc], face);
    }
  }
  flat(r, y, col, face = 0, holes = []) {
    const at = []; for (const h of holes) { at.push(r.length / 2); r = [...r, ...h]; }
    const t = earcut(r, at), P = i => [r[t[i] * 2], y, r[t[i] * 2 + 1]];
    for (let i = 0; i < t.length; i += 3) this.up(P(i), P(i + 1), P(i + 2), col, face);
  }
  hipRoof(r, y, o, col, face = 0) {
    const k = Math.max(0, (o.L - o.W) / 2), rh = Math.min(3.6, o.W * 0.27);
    const top = (x, z) => { const s = Math.max(-k, Math.min(k, (x - o.x) * o.dx + (z - o.z) * o.dz)); return [o.x + o.dx * s, y + rh, o.z + o.dz * s]; };
    for (let i = 0, n = r.length, j = n - 2; i < n; j = i, i += 2) {
      const a = [r[j], y, r[j + 1]], b = [r[i], y, r[i + 1]], pa = top(r[j], r[j + 1]), pb = top(r[i], r[i + 1]);
      const both = Math.abs((b[0] - a[0]) * (pb[2] - a[2]) - (b[2] - a[2]) * (pb[0] - a[0])) < 0.35 * Math.hypot(b[0] - a[0], b[2] - a[2]) * rh; // a step in the outline: upright gable, seen from either side
      this.up(a, b, pb, col, face); if (both) { this.tri(a, b, pb, col, null, face); this.tri(a, pb, b, col, null, face); }
      if (Math.hypot(pa[0] - pb[0], pa[2] - pb[2]) > 0.05) { this.up(a, pb, pa, col, face); if (both) { this.tri(a, pb, pa, col, null, face); this.tri(a, pa, pb, col, null, face); } }
    }
  }
  // Tiled roof over an L, T or stepped outline: a hipped roof on every wing, each as steep as its own width asks. False when the outline has slanted sides
  wings(r, y, o, col, face = 0) {
    const n = r.length / 2, P = [], X = [], Z = []; for (let i = 0; i < n; i++) { const a = r[i * 2] - o.x, b = r[i * 2 + 1] - o.z; P.push([a * o.dx + b * o.dz, -a * o.dz + b * o.dx]); }
    for (let i = 0; i < n; i++) { const a = P[i], b = P[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l > 1.2 && Math.min(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])) > l * 0.27) return false; }
    const lines = (q, out) => { for (const v of P.map(p => p[q]).sort((a, b) => a - b)) if (!out.length || v - out.at(-1) > 0.9) out.push(v); }; lines(0, X); lines(1, Z);
    const I = X.length - 1, J = Z.length - 1; if (I < 1 || J < 1 || I * J > 80) return false;
    const inn = (x, z) => { let c = false; for (let i = 0, j = n - 1; i < n; j = i++) if ((P[i][1] > z) !== (P[j][1] > z) && x < ((P[j][0] - P[i][0]) * (z - P[i][1])) / (P[j][1] - P[i][1]) + P[i][0]) c = !c; return c; };
    const full = []; for (let j = 0; j < J; j++) for (let i = 0; i < I; i++) full.push(inn((X[i] + X[i + 1]) / 2, (Z[j] + Z[j + 1]) / 2));
    const all = []; for (let a = 0; a < I; a++) for (let c = 0; c < J; c++) { let reach = I; for (let d = c; d < J; d++) { let b = a; while (b < reach && full[d * I + b]) b++; reach = b; if (b === a) break; all.push([a, b, c, d + 1]); } }
    const size = (i, j) => (X[i + 1] - X[i]) * (Z[j + 1] - Z[j]), done = new Set();
    for (let w = 0; w < 7; w++) {
      let best = null, gain = 1.5; for (const q of all) { let g = 0, t = 0; for (let j = q[2]; j < q[3]; j++) for (let i = q[0]; i < q[1]; i++) { t += size(i, j); if (!done.has(j * I + i)) g += size(i, j); } if (g > 1.5 && g + t * 0.01 > gain) { gain = g + t * 0.01; best = q; } }
      if (!best) break; for (let j = best[2]; j < best[3]; j++) for (let i = best[0]; i < best[1]; i++) done.add(j * I + i);
      const x0 = X[best[0]], x1 = X[best[1]], z0 = Z[best[2]], z1 = Z[best[3]], at = (s, t) => [o.x + s * o.dx - t * o.dz, o.z + s * o.dz + t * o.dx], L = x1 - x0, W = z1 - z0, [cx, cz] = at((x0 + x1) / 2, (z0 + z1) / 2);
      this.hipRoof([...at(x0, z0), ...at(x1, z0), ...at(x1, z1), ...at(x0, z1)], y, L >= W ? { L, W, x: cx, z: cz, dx: o.dx, dz: o.dz } : { L: W, W: L, x: cx, z: cz, dx: -o.dz, dz: o.dx }, col, face);
    }
    this.flat(r, y, col); return true;
  }
  // Primitive with its base centre at (x,y,z), size [w,h,d], turned by deg around the vertical
  // more: to = the other end of a beam; top = how wide the upper end of a box or cylinder is, compared with its base
  part(shape, [x, y, z], [w, h, d], deg, hex, windows, seed = 0, more = {}) {
    const col = rgb(hex), a = (deg * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
    const P = (px, py, pz) => [x + px * ca + pz * sa, y + py, z - px * sa + pz * ca];
    const W = w / 2, D = d / 2, face = (a, b, c, e, o) => { // a flat piece seen from the side that looks away from the point o
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2], out = (uy * vz - uz * vy) * (a[0] - o[0]) + (uz * vx - ux * vz) * (a[1] - o[1]) + (ux * vy - uy * vx) * (a[2] - o[2]);
      if (out >= 0) { this.tri(a, b, c, col); if (e) this.tri(a, c, e, col); } else { this.tri(a, c, b, col); if (e) this.tri(a, e, c, col); }
    };
    if (shape === 'beam') { // a straight bar from pos to "to": size is [anything, thickness, width]
      const [X, Y, Z] = more.to, l = Math.hypot(X - x, Y - y, Z - z) || 1, dx = (X - x) / l, dy = (Y - y) / l, dz = (Z - z) / l, f = Math.hypot(dx, dz), s = f > 1e-4 ? [-dz / f, 0, dx / f] : [1, 0, 0], u = [dy * s[2] - dz * s[1], dz * s[0] - dx * s[2], dx * s[1] - dy * s[0]];
      const c = (e, i, j) => [0, 1, 2].map(q => [x, y, z][q] + (e ? [dx, dy, dz][q] * l : 0) + s[q] * i * D + u[q] * j * (h / 2)), o = [(x + X) / 2, (y + Y) / 2, (z + Z) / 2];
      for (const [i, j, m, n] of [[-1, -1, 1, -1], [1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1]]) face(c(0, i, j), c(0, m, n), c(1, m, n), c(1, i, j), o);
      for (const e of [0, 1]) face(c(e, -1, -1), c(e, 1, -1), c(e, 1, 1), c(e, -1, 1), o); return;
    }
    if (shape === 'vault') { // an arched hall: w long, h high, d wide
      const n = 18, a = i => { const t = Math.PI * (i / n); return [Math.sin(t) * h, -Math.cos(t) * D]; }, o = P(0, 0, 0);
      for (let i = 0; i < n; i++) { const [y0, z0] = a(i), [y1, z1] = a(i + 1); face(P(-W, y0, z0), P(W, y0, z0), P(W, y1, z1), P(-W, y1, z1), o); for (const e of [-W, W]) face(P(e, 0, 0), P(e, y0, z0), P(e, y1, z1), null, o); }
      return;
    }
    if (shape === 'box' && more.top !== undefined) {
      const q = (i, j, t) => P(i * W * (t ? more.top : 1), t ? h : 0, j * D * (t ? more.top : 1)), o = P(0, h / 2, 0), r = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
      r.forEach(([i, j], n) => { const [m, k] = r[(n + 1) % 4]; face(q(i, j, 0), q(m, k, 0), q(m, k, 1), q(i, j, 1), o); }); face(q(-1, -1, 1), q(1, -1, 1), q(1, 1, 1), q(-1, 1, 1), o); return;
    }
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
      if (shape === 'cylinder') return [i ? (more.top ?? 1) : 1, i * h];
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
    if (shape === 'cylinder') this.flat(Array.from({ length: n }, (_, j) => { const v = q((j / n) * 2 * Math.PI, more.top ?? 1, 0); return [v[0], v[2]]; }).flat(), y + h, col);
  }
  // A raised road: a sloping slab through the points [x, y, z] (y = road surface), w metres wide, with lane marks and parapets
  deck(pts, w) {
    const n = pts.length, top = rgb('#77766f'), side = rgb('#d3d4d1'), mark = rgb('#e9e6da'), rail = rgb('#e6e6e2'), sec = pts.map((p, i) => {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1, nx = -(b[2] - a[2]) / l, nz = (b[0] - a[0]) / l; return (o, y) => [p[0] + nx * o, p[1] + y, p[2] + nz * o];
    });
    const quad = (a, b, c, d, col, nx, ny, nz) => { const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2], s = (uy * vz - uz * vy) * nx + (uz * vx - ux * vz) * ny + (ux * vy - uy * vx) * nz; if (s >= 0) { this.tri(a, b, c, col); this.tri(a, c, d, col); } else { this.tri(a, c, b, col); this.tri(a, d, c, col); } };
    for (let i = 0; i + 1 < n; i++) {
      const A = sec[i], B = sec[i + 1], h = w / 2, o = A(1, 0), q = A(0, 0), nx = o[0] - q[0], nz = o[2] - q[2], T = 2.6, face = (a, ya, b, yb, col, x, y, z) => quad(A(a, ya), B(a, ya), B(b, yb), A(b, yb), col, x, y, z);
      face(-h, 0, h, 0, top, 0, 1, 0); face(-h * 0.8, -T, h * 0.8, -T, side, 0, -1, 0);
      for (const s of [-1, 1]) { face(s * h, 1, s * h * 0.8, -T, side, nx * s, -0.2, nz * s); face(s * (h - 0.3), 0, s * (h - 0.3), 1, rail, -nx * s, 0, -nz * s); face(s * (h - 0.3), 1, s * h, 1, rail, 0, 1, 0); face(s * (h - 0.9) - 0.09, 0.07, s * (h - 0.9) + 0.09, 0.07, mark, 0, 1, 0); }
      const L = Math.hypot(...pts[i + 1].map((v, k) => v - pts[i][k])), at = (o, t) => { const a = A(o, 0.07), b = B(o, 0.07); return a.map((v, k) => v + (b[k] - v) * t); };
      for (let s = 0; s + 4 <= L; s += 12) for (const l of [-1, 1]) { const x = (l * (h - 0.9)) / 3; quad(at(x - 0.09, s / L), at(x - 0.09, (s + 4) / L), at(x + 0.09, (s + 4) / L), at(x + 0.09, s / L), mark, 0, 1, 0); }
    }
  }
  arrays() {
    const o = { position: new Float32Array(this.p), normal: new Float32Array(this.n), color: new Float32Array(this.c), win: new Float32Array(this.w), face: new Uint8Array(this.f) };
    this.p = { length: this.p.length }; this.n = this.c = this.w = this.f = null; return o;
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
