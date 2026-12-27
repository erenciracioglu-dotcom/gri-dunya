// Is this really the place it claims to be? Compares a cell with the live OpenStreetMap tile of the same spot.
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { U } from '../src/geo.js';
let base = null;
const get = async u => { for (let i = 0; ; i++) { const r = await fetch(u, { headers: { 'User-Agent': 'gri-dunya-check' } }).catch(() => null); if (r?.ok) return r; if (i > 2) throw new Error('OpenStreetMap tiles are not answering'); await new Promise(s => setTimeout(s, 3000)); } };
const mean = r => { let x = 0, y = 0; for (let i = 0; i < r.length; i += 2) { x += r[i]; y += r[i + 1]; } return [(2 * x) / r.length, (2 * y) / r.length]; };
const inside = (r, x, y) => { let c = false; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if ((r[i + 1] > y) !== (r[j + 1] > y) && x < ((r[j] - r[i]) * (y - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) c = !c; return c; };

// Returns { real, found, share }: buildings OpenStreetMap has here, and how many of them the cell has too
export async function compare(cell) {
  base ??= (await (await get('https://tiles.openfreemap.org/planet')).json()).tiles[0];
  const buf = await (await get(base.replace('{z}/{x}/{y}', `14/${cell.x}/${cell.y}`))).arrayBuffer(), real = [];
  const l = buf.byteLength ? new VectorTile(new PbfReader(new Uint8Array(buf))).layers.building : null;
  if (l) for (let i = 0; i < l.length; i++) for (const q of l.feature(i).loadGeometry()) { const k = U / l.extent, m = mean(q.flatMap(p => [p.x * k, p.y * k])); if (m[0] >= 0 && m[1] >= 0 && m[0] < U && m[1] < U) real.push(m); }
  const G = 200, grid = new Map();
  for (const b of cell.b) {
    const r = b[8]; let a = 1e9, c = 1e9, d = -1e9, e = -1e9; for (let i = 0; i < r.length; i += 2) { a = Math.min(a, r[i]); d = Math.max(d, r[i]); c = Math.min(c, r[i + 1]); e = Math.max(e, r[i + 1]); }
    for (let i = Math.floor(a / G); i <= d / G; i++) for (let j = Math.floor(c / G); j <= e / G; j++) { const k = i + ',' + j; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(r); }
  }
  const has = ([x, y]) => { const i = Math.floor(x / G), j = Math.floor(y / G); for (let p = -1; p < 2; p++) for (let q = -1; q < 2; q++) for (const r of grid.get(i + p + ',' + (j + q)) || []) { if (inside(r, x, y)) return true; const m = mean(r); if (Math.hypot(m[0] - x, m[1] - y) < 90) return true; } return false; };
  const found = real.filter(has).length;
  return { real: real.length, found, share: real.length ? found / real.length : 1 };
}
export async function checkTruth(cell) {
  const w = `cells/${cell.x}-${cell.y}`;
  if (cell.b.length + cell.r.length < 5) return [`${w}: almost empty; a cell is only taken when there is something in it`];
  const { real, found, share } = await compare(cell);
  return real >= 8 && share < 0.6 ? [`${w}: OpenStreetMap shows ${real} buildings here and only ${found} of them are in this file`] : [];
}
