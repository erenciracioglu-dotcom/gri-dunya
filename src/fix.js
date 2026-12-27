// What people who know a place say about single buildings (details.json, "fix"). Each entry points into a building's outline
// and overrides what the open data guessed: floors, kind, roof, colours, shop, balconies, a name, or that no building stands there.
import { ringCenter } from './geo.js';

const inside = (r, x, y) => { let c = false; for (let i = 0, n = r.length, j = n - 2; i < n; j = i, i += 2) if ((r[i + 1] > y) !== (r[j + 1] > y) && x < ((r[j] - r[i]) * (y - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) c = !c; return c; };

// A point that surely lies inside the outline, to remember a building by
export function anchor(r) {
  const c = ringCenter(r).map(Math.round); if (inside(r, ...c)) return c;
  for (let i = 0; i < r.length; i += 2) { const a = i, b = (i + 2) % r.length, d = (i + 4) % r.length, x = Math.round((r[a] + r[b] + r[d]) / 3), y = Math.round((r[a + 1] + r[b + 1] + r[d + 1]) / 3); if (inside(r, x, y)) return [x, y]; }
  return c;
}

export function applyFix(cell, list) {
  for (const f of list || []) {
    const b = cell.b.find(b => inside(b[8], f.at[0], f.at[1])); if (!b) continue;
    b.fix = f;
    if (f.gone) b.gone = true;
    if (f.kind !== undefined) b[3] = f.kind;
    if (f.floors) { b[1] = f.floors * 30 + 6; b[2] = 1; }
    if (f.roof !== undefined) b[4] = f.roof;
    if (f.wall !== undefined) b[5] = f.wall;
    if (f.tiles !== undefined) b[6] = f.tiles;
    if (f.name) { b[7] = cell.names.length; cell.names.push(f.name); }
  }
}
