// Shared by the browser viewer and the Node tools. No dependencies.
// The world is cut into web-mercator zoom-14 tiles ("cells", ~1.9 km wide at 40° N).
// Inside a cell, coordinates are integers 0..U, x to the east and y to the south.
export const Z = 14;
export const N = 2 ** Z;
export const U = 16384;

export const lon2x = lon => ((lon + 180) / 360) * N;
export const lat2y = lat => {
  const s = Math.sin((lat * Math.PI) / 180);
  return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * N;
};
export const x2lon = x => (x / N) * 360 - 180;
export const y2lat = y => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / N))) * 180) / Math.PI;
export const cellMeters = lat => (40075016.686 * Math.cos((lat * Math.PI) / 180)) / N;

export const AREA = ['park', 'forest', 'farm', 'grass', 'cemetery', 'industrial', 'residential', 'water', 'pitch', 'sand', 'square', 'orchard', 'scrub', 'cropland'];
export const KIND = ['house', 'mosque', 'church', 'industrial', 'public', 'canopy'];
export const ROAD = ['major', 'street', 'path', 'rail', 'steps'];

// Colour tables. A building stores an index here, or its own "#rrggbb".
export const WALLS = ['#efe6d2', '#f3efe6', '#e9d6a8', '#e6bf9b', '#d9c3b0', '#cfd8d6', '#dfe3da', '#e8cdbd', '#c9b79c', '#b9b2a6', '#b5604a', '#9c8f80', '#d8d2c4', '#a9b7bd'];
export const ROOFS = ['#a35c46', '#93513f', '#ad6e55', '#8f8a84', '#a7a29a', '#7b4a3a', '#6f7478', '#c9c3b8'];
export const PALETTES = {
  anadolu: { walls: [0, 0, 1, 1, 2, 3, 4, 6, 7, 12], roofs: [0, 0, 1, 2] },
  beyaz: { walls: [1, 1, 1, 6, 12], roofs: [7, 7, 4] },
  ege: { walls: [1, 1, 1, 0, 6, 12], roofs: [0, 1, 2, 2] },
  tas: { walls: [8, 9, 11, 12, 0], roofs: [6, 3, 5] },
  tugla: { walls: [10, 10, 4, 8, 11], roofs: [6, 3, 1] }
};

export const ringArea = r => {
  let a = 0;
  for (let i = 0, n = r.length, j = n - 2; i < n; j = i, i += 2) a += r[j] * r[i + 1] - r[i] * r[j + 1];
  return a / 2;
};
export const ringCenter = r => {
  const a = ringArea(r);
  let x = 0, y = 0;
  if (Math.abs(a) < 1) {
    for (let i = 0; i < r.length; i += 2) { x += r[i]; y += r[i + 1]; }
    return [(2 * x) / r.length, (2 * y) / r.length];
  }
  const ox = r[0], oy = r[1];
  for (let i = 0, n = r.length, j = n - 2; i < n; j = i, i += 2) {
    const c = (r[j] - ox) * (r[i + 1] - oy) - (r[i] - ox) * (r[j + 1] - oy);
    x += (r[j] + r[i] - 2 * ox) * c;
    y += (r[j + 1] + r[i + 1] - 2 * oy) * c;
  }
  return [x / (6 * a) + ox, y / (6 * a) + oy];
};
export const hash = s => {
  let h = 2166136261;
  s = String(s);
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  h ^= h >>> 15; h = Math.imul(h, 2246822507); h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
};
