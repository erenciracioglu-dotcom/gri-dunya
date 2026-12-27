import { U } from './geo.js';

// Quick repeatable chance from two whole numbers
export const rnd = (x, z, s) => { let h = Math.imul(x | 0, 374761393) ^ Math.imul(z | 0, 668265263) ^ Math.imul(s, 2147483647); h = Math.imul(h ^ (h >>> 13), 1274126177); h = Math.imul(h ^ (h >>> 16), 2246822519); return ((h ^ (h >>> 15)) >>> 0) / 4294967296; };

// Ground under the trees: seen from far away the wood is only this picture
let floor = null;
export function forestFloor(g, m) {
  if (m < 0.5) return null;
  if (!floor) {
    floor = new OffscreenCanvas(256, 256); const c = floor.getContext('2d'); c.fillStyle = '#61734f'; c.fillRect(0, 0, 256, 256); // 128 m
    for (let i = 0; i < 420; i++) { const x = rnd(i, 1, 1) * 256, y = rnd(i, 1, 2) * 256, r = 5 + rnd(i, 1, 3) * 6, t = rnd(i, 1, 4); for (const [a, b, col] of [[2.5, 2, '#46563b80'], [0, 0, `hsl(${84 + t * 18} ${18 + t * 4}% ${34 + t * 11}%)`]]) for (const u of [-256, 0, 256]) for (const v of [-256, 0, 256]) { c.fillStyle = col; c.beginPath(); c.arc(x + a + u, y + b + v, r, 0, 7); c.fill(); } }
  }
  const p = g.createPattern(floor, 'repeat'); p.setTransform(new DOMMatrix().scale(m / 2)); return p;
}

/* ---------- Small pictures of the land, read back as numbers ---------- */
const trace = (g, r, s, close) => { g.moveTo(r[0] * s, r[1] * s); for (let i = 2; i < r.length; i += 2) g.lineTo(r[i] * s, r[i + 1] * s); if (close) g.closePath(); };
const area = (g, rings, s, c) => { g.fillStyle = c; g.beginPath(); for (const r of rings) trace(g, r, s, true); g.fill('evenodd'); };
const stroke = (g, r, s, w, c) => { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); trace(g, r, s); g.stroke(); };
let sheet = null;
const blank = n => { sheet ??= new OffscreenCanvas(8, 8).getContext('2d', { willReadFrequently: true }); sheet.canvas.width = sheet.canvas.height = n; sheet.fillStyle = '#000'; sheet.fillRect(0, 0, n, n); sheet.lineCap = 'butt'; sheet.lineJoin = 'round'; return sheet; };

// (x, z) in metres => is this water? Roads, paths and rails over water count as dry: they are bridges.
export function shore(cell, cm) {
  const wet = cell.a.filter(a => a[0] === 7); if (!wet.length && !cell.l.length) return () => false;
  const N = 1024, s = N / U, m = N / cm, g = blank(N);
  for (const a of wet) area(g, a.slice(1), s, '#fff');
  for (const [w, r] of cell.l) stroke(g, r, s, Math.max(1.3, (w / 10) * m), '#fff');
  for (const [, w, r] of cell.r) stroke(g, r, s, (Math.max(3, w / 10) + 2.4) * m, '#000');
  const d = g.getImageData(0, 0, N, N).data, bits = new Uint8Array(N * N); for (let i = 0; i < bits.length; i++) bits[i] = d[i * 4] > 127 ? 1 : 0;
  return (x, z) => x >= 0 && z >= 0 && x < cm && z < cm && bits[Math.floor(z * m) * N + Math.floor(x * m)] === 1;
}

// What may grow where, for woods.js
export const MASK = 640, FOREST = 1, SCRUB = 2, GARDEN = 3;
export function landMask(cell, cm, clear = []) {
  const N = MASK, m = N / cm;
  const s = N / U, g = blank(N), paint = { 1: '#f00', 11: '#00f', 12: '#0f0' };
  for (const a of cell.a) if (paint[a[0]]) area(g, a.slice(1), s, paint[a[0]]); else if (a[0] > 6 && a[0] < 11) area(g, a.slice(1), s, '#000'); // satellites see trees inside villages and fields too, those stay
  for (const [w, r] of cell.l) stroke(g, r, s, (w / 10 + 3) * m, '#000');
  for (const [kind, w, r] of cell.r) stroke(g, r, s, (w / 10 + (kind === 0 ? 9 : 5)) * m, '#000');
  g.strokeStyle = '#000'; g.lineWidth = 6 * m; for (const b of cell.b) { area(g, [b[8]], s, '#000'); g.stroke(); }
  g.fillStyle = '#000'; for (let i = 0; i < clear.length; i += 3) { g.beginPath(); g.arc(clear[i] * m, clear[i + 1] * m, clear[i + 2] * m, 0, 7); g.fill(); }
  const d = g.getImageData(0, 0, N, N).data, land = new Uint8Array(N * N); for (let i = 0; i < land.length; i++) land[i] = d[i * 4] > 127 ? FOREST : d[i * 4 + 1] > 127 ? SCRUB : d[i * 4 + 2] > 127 ? GARDEN : 0;
  return land;
}
