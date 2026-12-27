// Ground height for scripts that place models: the same open tiles and the same smoothing as the map itself.
//   import { groundAt } from './ground.mjs'; await groundAt(lat, lon)  ->  metres
import zlib from 'node:zlib'; import fs from 'node:fs'; import path from 'node:path';
import { lon2x, lat2y } from '../src/geo.js';
const cache = new Map(), dir = path.resolve(import.meta.dirname, '../.cache/height');
function png(b) { // 8-bit RGB or RGBA, not interlaced
  let o = 8, w, h, bpp, z = []; while (o < b.length) { const n = b.readUInt32BE(o), t = b.toString('latin1', o + 4, o + 8), d = b.subarray(o + 8, o + 8 + n); if (t === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); bpp = d[9] === 6 ? 4 : 3; } if (t === 'IDAT') z.push(d); o += n + 12; }
  const r = zlib.inflateSync(Buffer.concat(z)), s = w * bpp, out = Buffer.alloc(s * h);
  for (let y = 0; y < h; y++) { const f = r[y * (s + 1)]; for (let x = 0; x < s; x++) { const a = x >= bpp ? out[y * s + x - bpp] : 0, u = y ? out[(y - 1) * s + x] : 0, c = x >= bpp && y ? out[(y - 1) * s + x - bpp] : 0, p = a + u - c, pa = Math.abs(p - a), pb = Math.abs(p - u), pc = Math.abs(p - c); out[y * s + x] = r[y * (s + 1) + 1 + x] + [0, a, u, (a + u) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? u : c][f]; } }
  const g = new Float32Array(w * h); for (let i = 0; i < g.length; i++) g[i] = Math.max(0, out[i * bpp] * 256 + out[i * bpp + 1] + out[i * bpp + 2] / 256 - 32768); return g;
}
async function tile(x, y) {
  const k = `12-${x}-${y}`; if (!cache.has(k)) cache.set(k, (async () => { const f = path.join(dir, k + '.png'); if (!fs.existsSync(f)) { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(f, Buffer.from(await (await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/12/${x}/${y}.png`)).arrayBuffer())); } return png(fs.readFileSync(f)); })()); return cache.get(k);
}
export async function groundAt(lat, lon) {
  const S = 64, gx = lon2x(lon) * S, gy = lat2y(lat) * S, i = Math.floor(gx), j = Math.floor(gy), f = gx - i, h = gy - j; // the map's own net: 64 steps per cell
  const node = async (i, j) => { let s = 0; for (let q = -1; q < 2; q++) for (let p = -1; p < 2; p++) { const x = (i / S) * 64 + p * 1.2 - 0.5, y = (j / S) * 64 + q * 1.2 - 0.5, a = Math.floor(x), b = Math.floor(y), u = x - a, v = y - b, at = async (x, y) => (await tile(Math.floor(x / 256), Math.floor(y / 256)))[(y & 255) * 256 + (x & 255)]; s += ((await at(a, b)) * (1 - u) + (await at(a + 1, b)) * u) * (1 - v) + ((await at(a, b + 1)) * (1 - u) + (await at(a + 1, b + 1)) * u) * v; } return s / 9; };
  const [A, B, C, D] = await Promise.all([node(i, j), node(i + 1, j), node(i, j + 1), node(i + 1, j + 1)]);
  return f + h <= 1 ? A + (B - A) * f + (C - A) * h : D + (C - D) * (1 - f) + (B - D) * (1 - h);
}
if (import.meta.filename === process.argv[1]) { const [lat, lon] = (process.argv[2] || '').split(',').map(Number); console.log(Number.isFinite(lon) ? (await groundAt(lat, lon)).toFixed(1) + ' m' : 'Usage: node tools/ground.mjs lat,lon'); }
