// Outlines to cell units, shared by the tools: cleaning, clipping, courtyards and satellite land cover.
import { U, lon2x, lat2y, x2lon, y2lat, cellMeters, ringArea } from '../src/geo.js';

export const gx = lo => Math.round(lon2x(lo) * U), gy = la => Math.round(lat2y(la) * U);
export const clean = r => { // drop repeats and near-straight points
  const o = [];
  for (let i = 0; i < r.length; i += 2) if (!o.length || Math.hypot(r[i] - o[o.length - 2], r[i + 1] - o[o.length - 1]) > 3) o.push(r[i], r[i + 1]);
  if (o.length > 4 && Math.hypot(o[0] - o[o.length - 2], o[1] - o[o.length - 1]) <= 3) o.length -= 2;
  for (let i = 0; i < o.length && o.length > 8;) {
    const n = o.length, ax = o[(i - 2 + n) % n], ay = o[(i - 1 + n) % n], cx = o[(i + 2) % n], cy = o[(i + 3) % n];
    const d = Math.abs((cx - ax) * (o[i + 1] - ay) - (cy - ay) * (o[i] - ax)) / (Math.hypot(cx - ax, cy - ay) || 1);
    if (d < 2) o.splice(i, 2); else i += 2;
  }
  return o;
};
export const clip = r => { // Sutherland-Hodgman against the cell with a small margin
  const L = -200, H = U + 200;
  for (const [ax, s] of [[0, 1], [0, -1], [1, 1], [1, -1]]) {
    const o = [], lim = s > 0 ? L : -H, v = i => r[i + ax] * s, n = r.length;
    for (let i = 0; i < n; i += 2) {
      const j = (i + n - 2) % n, a = v(j) >= lim, b = v(i) >= lim;
      if (a !== b) { const k = (lim - v(j)) / (v(i) - v(j)); o.push(Math.round(r[j] + (r[i] - r[j]) * k), Math.round(r[j + 1] + (r[i + 1] - r[j + 1]) * k)); }
      if (b) o.push(r[i], r[i + 1]);
    }
    r = o; if (r.length < 6) return null;
  }
  return r;
};
// Courtyards of a building outline: inner rings worth drawing (15 m2 and up)
export const yards = (rings, m2u) => rings.map(clean).filter(r => r.length >= 6 && Math.abs(ringArea(r)) > 15 * m2u * m2u).slice(0, 40);

/* ---------- Land cover: forest, scrub and fields seen from space (ESA WorldCover, through Overture) ---------- */
export const COVER_KIND = { crop: 13, shrub: 12, forest: 1 }; // drawn in this order
export const COVER_SOURCE = date => ({ name: 'ESA WorldCover 2020, contains modified Copernicus Sentinel data, through Overture Maps Foundation', license: 'CC-BY-4.0', url: 'https://esa-worldcover.org', date });
export const coverSQL = (from, box) => `select subtype k, ST_AsGeoJSON(geometry) g from ${from} where subtype in ('crop','shrub','forest') and cartography.min_zoom = 8 and bbox.xmin < ${box.e} and bbox.xmax > ${box.w} and bbox.ymin < ${box.n} and bbox.ymax > ${box.s}`;
const thin = (r, tol) => { // Douglas-Peucker on a closed ring: the data is a staircase of 10 m squares
  const n = r.length / 2; if (n < 5) return r; let far = 0, fd = -1; for (let i = 1; i < n; i++) { const d = (r[i * 2] - r[0]) ** 2 + (r[i * 2 + 1] - r[1]) ** 2; if (d > fd) { fd = d; far = i; } }
  const keep = new Uint8Array(n + 1); keep[0] = keep[far] = keep[n] = 1; const X = i => r[(i % n) * 2], Y = i => r[(i % n) * 2 + 1], todo = [[0, far], [far, n]];
  while (todo.length) {
    const [a, b] = todo.pop(), dx = X(b) - X(a), dy = Y(b) - Y(a), l = Math.hypot(dx, dy) || 1; let m = -1, md = tol;
    for (let i = a + 1; i < b; i++) { const d = Math.abs(dx * (Y(i) - Y(a)) - dy * (X(i) - X(a))) / l; if (d > md) { md = d; m = i; } }
    if (m > 0) { keep[m] = 1; todo.push([a, m], [m, b]); }
  }
  const o = []; for (let i = 0; i < n; i++) if (keep[i]) o.push(r[i * 2], r[i * 2 + 1]); return o;
};
const box4 = r => { let a = 1e12, b = 1e12, c = -1e12, d = -1e12; for (let i = 0; i < r.length; i += 2) { a = Math.min(a, r[i]); c = Math.max(c, r[i]); b = Math.min(b, r[i + 1]); d = Math.max(d, r[i + 1]); } return [a, b, c, d]; };
// rows: [{k, g}]. Returns (x, y) => areas of that cell, to be drawn before everything else
export function coverAreas(rows, m2u) {
  const least = { crop: 9000, shrub: 4000, forest: 2500 }, tol = { crop: 24, shrub: 18, forest: 14 }, polys = [];
  for (const { k, g } of rows) {
    const j = JSON.parse(g); for (const p of j.type === 'Polygon' ? [j.coordinates] : j.type === 'MultiPolygon' ? j.coordinates : []) {
      const rings = p.map((r, i) => { const q = r.slice(0, -1).flatMap(([a, b]) => [gx(a), gy(b)]); return Math.abs(ringArea(q)) < least[k] * m2u * m2u ? null : thin(q, tol[k] * m2u); });
      if (!rings[0] || rings[0].length < 6) continue;
      polys.push({ k, rings: rings.filter(r => r && r.length >= 6).map(r => ({ r, bb: box4(r) })) });
    }
  }
  const M = 200, out = (bb, X, Y) => bb[2] < X - M || bb[0] > X + U + M || bb[3] < Y - M || bb[1] > Y + U + M;
  return (x, y) => {
    const X = x * U, Y = y * U, a = [];
    for (const k in COVER_KIND) for (const p of polys) if (p.k === k && !out(p.rings[0].bb, X, Y)) {
      const q = p.rings.filter(o => !out(o.bb, X, Y)).map(o => clip(o.r.map((v, i) => v - (i % 2 ? Y : X)))); if (!q[0]) continue;
      a.push([COVER_KIND[k], ...q.filter(Boolean)]);
    }
    return a;
  };
}
