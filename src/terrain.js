// Ground heights from the open Terrarium tiles (AWS Terrain Tiles, no key).
const cache = new Map();
const BASE = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium';
function tile(z, x, y) {
  const n = 2 ** z; x = ((x % n) + n) % n;
  const k = `${z}/${x}/${y}`;
  if (!cache.has(k)) {
    if (cache.size > 60) cache.delete(cache.keys().next().value);
    cache.set(k, (async () => {
      const out = new Float32Array(65536);
      if (y < 0 || y >= n) return out;
      let r; for (let i = 0; !r; i++) try { r = await fetch(`${BASE}/${k}.png`); if (r.status >= 500 && i < 4) { r = null; throw 0; } } catch (e) { if (i > 3) throw e; await new Promise(z => setTimeout(z, 400 * (i + 1))); } // without it the land would be flat
      if (!r.ok) return out;
      const bmp = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
      const c = new OffscreenCanvas(256, 256).getContext('2d', { willReadFrequently: true });
      c.drawImage(bmp, 0, 0);
      const d = c.getImageData(0, 0, 256, 256).data;
      for (let i = 0; i < 65536; i++) out[i] = Math.max(0, d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768);
      return out;
    })().catch(() => { cache.delete(k); return new Float32Array(65536); }));
  }
  return cache.get(k);
}
// Heights on an (S+1)x(S+1) grid over the square [x0,x0+w]x[y0,y0+w] in zoom-14 cell units.
export async function heightGrid(x0, y0, w, S, z) {
  const px = 256 * 2 ** (z - 14), a = x0 * px, b = y0 * px, len = w * px, m = 3;
  const tx0 = Math.floor((a - m) / 256), tx1 = Math.floor((a + len + m) / 256), ty0 = Math.floor((b - m) / 256), ty1 = Math.floor((b + len + m) / 256);
  const t = {}, nx = tx1 - tx0 + 1;
  await Promise.all(Array.from({ length: nx * (ty1 - ty0 + 1) }, async (_, i) => {
    const x = tx0 + (i % nx), y = ty0 + Math.floor(i / nx);
    t[x + ',' + y] = await tile(z, x, y);
  }));
  const at = (x, y) => t[Math.floor(x / 256) + ',' + Math.floor(y / 256)][(y & 255) * 256 + (x & 255)];
  const bil = (x, y) => {
    x -= 0.5; y -= 0.5; const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j;
    return (at(i, j) * (1 - f) + at(i + 1, j) * f) * (1 - g) + (at(i, j + 1) * (1 - f) + at(i + 1, j + 1) * f) * g;
  };
  const g = new Float32Array((S + 1) ** 2);
  for (let j = 0; j <= S; j++) for (let i = 0; i <= S; i++) {
    const x = a + (i / S) * len, y = b + (j / S) * len; let s = 0;
    for (let q = -1; q < 2; q++) for (let p = -1; p < 2; p++) s += bil(x + p * 1.2, y + q * 1.2);
    g[j * (S + 1) + i] = s / 9;
  }
  return { S, g, height: slope(S, g) };
}
// Ground that people have levelled since the open height data was measured (details.json, "ground"): inside the outline it lies
// at one height, around it a slope of "edge" metres leads back to the old ground. g is changed in place.
export function level(S, g, list, cm, U) {
  const k = cm / U;
  for (const { p, y, edge } of list) {
    const r = p.map(v => v * k); let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (let i = 0; i < r.length; i += 2) { a = Math.min(a, r[i]); c = Math.max(c, r[i]); b = Math.min(b, r[i + 1]); d = Math.max(d, r[i + 1]); }
    for (let j = 0; j <= S; j++) for (let i = 0; i <= S; i++) {
      const x = (i / S) * cm, z = (j / S) * cm; if (x < a - edge || x > c + edge || z < b - edge || z > d + edge) continue;
      let inside = false, m = 1e9; for (let q = 0, n = r.length, w = n - 2; q < n; w = q, q += 2) {
        if ((r[q + 1] > z) !== (r[w + 1] > z) && x < ((r[w] - r[q]) * (z - r[q + 1])) / (r[w + 1] - r[q + 1]) + r[q]) inside = !inside;
        const dx = r[q] - r[w], dz = r[q + 1] - r[w + 1], t = Math.max(0, Math.min(1, ((x - r[w]) * dx + (z - r[w + 1]) * dz) / (dx * dx + dz * dz || 1))); m = Math.min(m, Math.hypot(x - r[w] - dx * t, z - r[w + 1] - dz * t));
      }
      const o = j * (S + 1) + i; if (inside) g[o] = y; else if (m < edge) g[o] = y + (g[o] - y) * (m / edge);
    }
  }
}
// Streets that cross levelled ground come down gently: where one would fall off an edge, its height is spread over a longer
// stretch, and the land beside it follows. roads = [[kind, width in dm, [x, z, ...]], ...] in cell units
export function ramps(S, g, roads, cm, U, most = 0.09) {
  const k = cm / U, at = slope(S, g), cut = [];
  for (const [kind, wide, q] of roads) {
    if (kind > 1) continue; const p = []; for (let i = 0; i + 3 < q.length; i += 2) { const a = q[i] * k, b = q[i + 1] * k, dx = q[i + 2] * k - a, dz = q[i + 3] * k - b, n = Math.max(1, Math.round(Math.hypot(dx, dz) / 5)); for (let j = 0; j < n; j++) p.push([a + (dx * j) / n, b + (dz * j) / n]); } p.push([q.at(-2) * k, q.at(-1) * k]);
    const h = p.map(([x, z]) => at(x / cm, z / cm)), old = h.slice(), d = p.map((v, i) => (i ? Math.hypot(v[0] - p[i - 1][0], v[1] - p[i - 1][1]) : 0)), out = p.map(([x, z]) => x < 12 || z < 12 || x > cm - 12 || z > cm - 12); let steep = false;
    for (let i = 1; i < h.length; i++) if (Math.abs(h[i] - h[i - 1]) > 0.2 * d[i] && d[i] > 1) steep = true; if (!steep) continue;
    for (let t = 0; t < 900; t++) { let moved = 0; for (let i = 1; i < h.length; i++) { const e = h[i] - h[i - 1], m = most * d[i], x = Math.abs(e) - m; if (x <= 0.002) continue; const c = (Math.sign(e) * x) / 2; moved = Math.max(moved, x); if (!out[i]) h[i] -= out[i - 1] ? c * 2 : c; if (!out[i - 1]) h[i - 1] += out[i] ? c * 2 : c; } if (moved < 0.02) break; }
    h.forEach((v, i) => { if (Math.abs(v - old[i]) > 0.1) cut.push([p[i][0], p[i][1], v, wide / 20 + 5]); });
  }
  if (!cut.length) return; const near = new Float32Array(g.length).fill(1e9), to = new Float32Array(g.length), step = cm / S, R = 26;
  for (const [x, z, y, hw] of cut) for (let j = Math.max(1, Math.ceil((z - hw - R) / step)); j <= Math.min(S - 1, (z + hw + R) / step); j++) for (let i = Math.max(1, Math.ceil((x - hw - R) / step)); i <= Math.min(S - 1, (x + hw + R) / step); i++) { const m = Math.max(0, Math.hypot(i * step - x, j * step - z) - hw), o = j * (S + 1) + i; if (m < near[o] - 0.01) { near[o] = m; to[o] = y; } }
  for (let o = 0; o < g.length; o++) if (near[o] < R) { const t = near[o] / R, e = t * t * (3 - 2 * t); g[o] = to[o] + (g[o] - to[o]) * e; }
}
// Height at u, v in 0..1, on the same triangles the mesh uses
export function slope(S, g) {
  return (u, v) => {
    u = Math.min(Math.max(u, 0), 1) * S; v = Math.min(Math.max(v, 0), 1) * S;
    const i = Math.min(Math.floor(u), S - 1), j = Math.min(Math.floor(v), S - 1), f = u - i, h = v - j, k = j * (S + 1) + i;
    const A = g[k], B = g[k + 1], C = g[k + S + 1], D = g[k + S + 2];
    return f + h <= 1 ? A + (B - A) * f + (C - A) * h : D + (C - D) * (1 - f) + (B - D) * (1 - h);
  };
}
