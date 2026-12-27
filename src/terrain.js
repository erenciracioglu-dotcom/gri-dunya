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
      const r = await fetch(`${BASE}/${k}.png`);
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
// Height at u, v in 0..1, on the same triangles the mesh uses
export function slope(S, g) {
  return (u, v) => {
    u = Math.min(Math.max(u, 0), 1) * S; v = Math.min(Math.max(v, 0), 1) * S;
    const i = Math.min(Math.floor(u), S - 1), j = Math.min(Math.floor(v), S - 1), f = u - i, h = v - j, k = j * (S + 1) + i;
    const A = g[k], B = g[k + 1], C = g[k + S + 1], D = g[k + S + 2];
    return f + h <= 1 ? A + (B - A) * f + (C - A) * h : D + (C - D) * (1 - f) + (B - D) * (1 - h);
  };
}
