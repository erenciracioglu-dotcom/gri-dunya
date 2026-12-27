// Draws the coloured cells as seen from high up: one picture per 16x16 cells, in two sizes, so a whole region
// can be shown without loading thousands of cells. No image library needed: polygons are filled here and saved as PNG.
import zlib from 'node:zlib';
import { U, ROOFS, hash } from '../src/geo.js';
import { LAND, ROADC } from '../src/colours.js';

export const B = 16;
const P = 128, W = B * P, K = P / U; // drawn at 128 px per cell, saved at 64 and 16
const rgb = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const memo = new Map(), col = h => { let c = memo.get(h); if (!c) { const [r, g, b] = rgb(h); memo.set(h, (c = (r << 16) | (g << 8) | b)); } return c; };

const canvas = new Uint32Array(W * W);
function fill(rings, ox, oy, c) { // even-odd, clipped to the cell
  let lo = 1e9, hi = -1e9; for (const r of rings) for (let i = 1; i < r.length; i += 2) { lo = Math.min(lo, r[i]); hi = Math.max(hi, r[i]); }
  const y0 = Math.max(0, Math.ceil(lo * K - 0.5)), y1 = Math.min(P - 1, Math.floor(hi * K - 0.5)), xs = [];
  for (let y = y0; y <= y1; y++) {
    const v = (y + 0.5) / K; xs.length = 0;
    for (const r of rings) for (let i = 0, n = r.length, j = n - 2; i < n; j = i, i += 2) if ((r[i + 1] > v) !== (r[j + 1] > v)) xs.push(((r[j] - r[i]) * (v - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]);
    xs.sort((a, b) => a - b);
    for (let q = 0; q + 1 < xs.length; q += 2) { const a = Math.max(0, Math.ceil(xs[q] * K - 0.5)), b = Math.min(P - 1, Math.floor(xs[q + 1] * K - 0.5)), o = (oy + y) * W + ox; if (b >= a) canvas.fill(c, o + a, o + b + 1); }
  }
}
function line(r, w, ox, oy, c) {
  for (let i = 0; i + 3 < r.length; i += 2) {
    const ax = r[i] * K, ay = r[i + 1] * K, dx = r[i + 2] * K - ax, dy = r[i + 3] * K - ay, n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy))));
    for (let k = 0; k <= n; k++) { const x = Math.round(ax + (dx * k) / n - w / 2), y = Math.round(ay + (dy * k) / n - w / 2); for (let q = 0; q < w; q++) for (let p = 0; p < w; p++) if (x + p >= 0 && x + p < P && y + q >= 0 && y + q < P) canvas[(oy + y + q) * W + ox + x + p] = c; }
  }
}
function drawCell(cell, ox, oy) {
  for (let y = 0; y < P; y++) canvas.fill(col(LAND.base), (oy + y) * W + ox, (oy + y) * W + ox + P);
  cell.a.forEach((a, i) => { const f = LAND[a[0]]; if (f && a.length > 1) fill(a.slice(1), ox, oy, col(Array.isArray(f) ? f[Math.floor(hash(a[1][0] + i) * f.length)] : f)); });
  for (const [w, r] of cell.l) if (w >= 80) line(r, w > 200 ? 2 : 1, ox, oy, col(LAND[7]));
  for (const [k, , r] of cell.r) if (k === 1) line(r, 1, ox, oy, col('#bdb8aa'));
  for (const b of cell.b) fill([b[8], ...(b[9] || [])], ox, oy, col(typeof b[6] === 'number' ? ROOFS[b[6]] : b[6]));
  for (const [k, , r] of cell.r) if (k === 0) line(r, 2, ox, oy, col(ROADC[0]));
}
const crcT = Int32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
const chunk = (t, d) => { const b = Buffer.concat([Buffer.from(t, 'latin1'), d]); let c = -1; for (const v of b) c = crcT[(c ^ v) & 255] ^ (c >>> 8); const o = Buffer.alloc(b.length + 8); o.writeUInt32BE(d.length, 0); b.copy(o, 4); o.writeInt32BE(~c, b.length + 4); return o; };
function png(S) {
  const f = W / S, n = f * f, px = new Uint16Array(S * S), hist = new Uint32Array(32768);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { // average, then keep the 256 commonest colours
    let r = 0, g = 0, b = 0; for (let j = 0; j < f; j++) { const o = (y * f + j) * W + x * f; for (let i = 0; i < f; i++) { const c = canvas[o + i]; r += c >> 16; g += (c >> 8) & 255; b += c & 255; } }
    const q = (Math.min(31, Math.round(r / n / 8.226)) << 10) | (Math.min(31, Math.round(g / n / 8.226)) << 5) | Math.min(31, Math.round(b / n / 8.226)); px[y * S + x] = q; hist[q]++;
  }
  const top = [...hist.keys()].filter(i => hist[i]).sort((a, b) => hist[b] - hist[a]).slice(0, 256), map = new Int16Array(32768).fill(-1), three = i => [i >> 10, (i >> 5) & 31, i & 31];
  top.forEach((q, i) => (map[q] = i));
  const near = q => { const [r, g, b] = three(q); let m = 1e9, k = 0; top.forEach((t, i) => { const [x, y, z] = three(t), d = (x - r) ** 2 + (y - g) ** 2 * 1.5 + (z - b) ** 2; if (d < m) { m = d; k = i; } }); return (map[q] = k); };
  const raw = Buffer.alloc(S * (S + 1)); for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const q = px[y * S + x]; raw[y * (S + 1) + 1 + x] = map[q] < 0 ? near(q) : map[q]; }
  const head = Buffer.alloc(13); head.writeUInt32BE(S, 0); head.writeUInt32BE(S, 4); head[8] = 8; head[9] = 3;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('PLTE', Buffer.from(top.flatMap(q => three(q).map(v => Math.round(v * 8.226))))), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
// cells: [[x, y], ...] of one block; read(x, y) gives the cell. Returns the big and the small picture.
export function blockPictures(bx, by, cells, read) {
  canvas.fill(col('#dcdcda'));
  for (const [x, y] of cells) drawCell(read(x, y), (x - bx * B) * P, (y - by * B) * P);
  return [png(W / 2), png(W / 8)];
}
