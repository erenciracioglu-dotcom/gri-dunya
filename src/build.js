// Runs in the background (worker.js): reads a cell, paints its ground and builds its houses, so the map never has to wait.
import { applyFix } from './fix.js';
import * as THREE from 'three';
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { U, WALLS, ROOFS, ringArea, hash } from './geo.js';
import { LAND, ROADC } from './colours.js';
import { heightGrid, level, ramps } from './terrain.js';
import { Builder, box2, rgb } from './shapes.js';
import { SHOP, BALCONY, TILES, METAL, FLAT, GLOW } from './surfaces.js';
import { streets, roadArrays } from './streets.js';
import { forestFloor, landMask } from './floor.js';

const GREY = { base: '#dfdfdd', 1: '#d5d6d3', 0: '#d9dad7', 7: '#c2c9cd' };

function paint(cell, size, cm) {
  const c = new OffscreenCanvas(size, size), g = c.getContext('2d', { alpha: false, willReadFrequently: true }); g.setTransform(1, 0, 0, -1, 0, size); // upside down, the way the graphics card wants it
  const s = size / U, m = size / cm, pal = cell.grey ? GREY : LAND, wood = cell.grey ? null : forestFloor(g, m);
  g.fillStyle = pal.base; g.fillRect(0, 0, size, size); g.lineJoin = g.lineCap = 'round';
  const trace = (r, close) => { g.moveTo(r[0] * s, r[1] * s); for (let i = 2; i < r.length; i += 2) g.lineTo(r[i] * s, r[i + 1] * s); if (close) g.closePath(); };
  const stroke = (r, w, color) => { g.strokeStyle = color; g.lineWidth = w; g.beginPath(); trace(r); g.stroke(); };
  cell.a.forEach((a, i) => {
    const f = pal[a[0]]; if (!f || a.length < 2) return;
    g.fillStyle = a[0] === 1 && wood ? wood : Array.isArray(f) ? f[Math.floor(hash(a[1][0] + i) * f.length)] : f;
    g.beginPath(); for (const r of a.slice(1)) trace(r, true); g.fill('evenodd');
    if (a[0] === 8 && !cell.grey) { g.strokeStyle = '#ffffffb0'; g.lineWidth = Math.max(0.4, 0.3 * m); g.stroke(); }
  });
  for (const [w, r] of cell.l) stroke(r, Math.max(0.8, (w / 10) * m), pal[7]);
  const roads = [...cell.r].sort((p, q) => (p[0] === 0) - (q[0] === 0) || q[0] - p[0]);
  if (cell.grey) { for (const [, w, r] of roads) stroke(r, Math.max(0.7, (w / 10) * m), '#f3f3f2'); return c; }
  for (const pass of [0, 1]) for (const [k, w, r] of roads) {
    if (!pass && k > 1) continue;
    g.setLineDash(k === 3 ? [1.2 * m, 0.8 * m] : k === 4 ? [0.5 * m, 0.4 * m] : []); g.lineCap = k > 2 ? 'butt' : 'round';
    stroke(r, Math.max(0.6, (w / 10 + (pass ? 0 : 2.6)) * m), pass ? ROADC[k] : '#c9c1b0');
  }
  if (m > 0.9) { g.setLineDash([3 * m, 4 * m]); g.lineCap = 'butt'; for (const [k, , r] of roads) if (k === 0) stroke(r, 0.22 * m, '#e9e6da'); }
  return c;
}

const ofm = fetch('https://tiles.openfreemap.org/planet').then(r => r.json()).then(j => j.tiles[0]);
async function greyCell(x, y) {
  const cell = { grey: true, x, y, names: [], b: [], r: [], a: [], l: [], t: [] };
  const res = await fetch((await ofm).replace('{z}/{x}/{y}', `14/${x}/${y}`));
  if (!res.ok || res.status === 204) return cell;
  const buf = await res.arrayBuffer(); if (!buf.byteLength) return cell;
  const vt = new VectorTile(new PbfReader(new Uint8Array(buf)));
  const each = (n, fn) => {
    const l = vt.layers[n]; if (!l) return;
    for (let i = 0; i < l.length; i++) { const f = l.feature(i), k = U / l.extent; fn(f.properties, f.loadGeometry().map(q => q.flatMap(p => [p.x * k, p.y * k])), f.type); }
  };
  each('building', (p, rings) => {
    if (p.hide_3d) return;
    for (const r of rings) {
      if (r[0] === r[r.length - 2] && r[1] === r[r.length - 1]) r.length -= 2;
      if (r.length < 6 || ringArea(r) <= 0) continue; // holes run the other way
      let cx = 0, cy = 0; for (let i = 0; i < r.length; i += 2) { cx += r[i]; cy += r[i + 1]; }
      cx /= r.length / 2; cy /= r.length / 2;
      if (cx >= 0 && cy >= 0 && cx < U && cy < U) cell.b.push([0, Math.max(25, (p.render_height || 5) * 10), 0, 0, 0, 0, 0, -1, r]);
    }
  });
  each('water', (p, rings) => p.brunnel !== 'tunnel' && cell.a.push([7, ...rings]));
  each('landcover', (p, rings) => cell.a.unshift([p.class === 'wood' ? 1 : 0, ...rings]));
  each('waterway', (p, rings, t) => { if (t === 2 && p.brunnel !== 'tunnel') for (const r of rings) cell.l.push([p.class === 'river' ? 120 : 30, r]); });
  const W = { motorway: 140, trunk: 130, primary: 110, secondary: 90, tertiary: 80, minor: 60, service: 35, track: 25, path: 16, rail: 30 };
  each('transportation', (p, rings, t) => { if (t === 2 && W[p.class] && p.brunnel !== 'tunnel') for (const r of rings) if (r.length > 3) cell.r.push([1, W[p.class], r]); });
  return cell;
}

const GW = rgb('#e6e6e4'), GR = rgb('#f2f2f0');
const col = (v, t) => rgb(typeof v === 'number' ? t[v] : v);
const json = u => fetch(u).then(r => { if (!r.ok) throw new Error(u + ' ' + r.status); return r.json(); });

// One outline around a building and its courtyards, joined by a slit of no width: walls then block from both sides
function joined(r, holes) {
  let o = r.slice();
  for (const h of holes) { let m = 1e12, a = 0, b = 0; for (let i = 0; i < o.length; i += 2) for (let j = 0; j < h.length; j += 2) { const d = (o[i] - h[j]) ** 2 + (o[i + 1] - h[j + 1]) ** 2; if (d < m) { m = d; a = i; b = j; } } o = [...o.slice(0, a + 2), ...h.slice(b), ...h.slice(0, b + 2), ...o.slice(a)]; }
  return o;
}


// A coloured cell seen from far away: ground picture with the roofs painted on, no buildings to draw
export async function buildFar(x, y, info, cm) {
  const [cell, land] = await Promise.all([json(`cells/${x}-${y}/cell.json?v=${info.v}`), heightGrid(x, y, 1, 16, 12)]);
  const size = 384, c = paint(cell, size, cm), g = c.getContext('2d'), s = size / U; g.setLineDash([]);
  for (const b of cell.b) { g.fillStyle = typeof b[6] === 'number' ? ROOFS[b[6]] : b[6]; g.beginPath(); for (const r of [b[8], ...(b[9] || [])]) { g.moveTo(r[0] * s, r[1] * s); for (let i = 2; i < r.length; i += 2) g.lineTo(r[i] * s, r[i + 1] * s); g.closePath(); } g.fill('evenodd'); }
  return { image: c.transferToImageBitmap(), g: land.g };
}

const kept = new Map(); // cells on show: their data stays here for sharper pictures and road surfaces
export const forget = key => kept.delete(key);
export const picture = (key, size) => { const k = kept.get(key); return k ? { image: paint(k.cell, size, k.cm).transferToImageBitmap() } : null; };
export const land = key => { const k = kept.get(key); return k ? landMask(k.cell, k.cm, k.clear) : null; };
export const surface = key => { const k = kept.get(key); return k ? roadArrays(k.cell, k.cm, k.cm / U, k.H) : null; };

export async function buildCell(key, x, y, info, cm, size) {
  const rough = heightGrid(x, y, 1, 64, 12), [cell, details] = await Promise.all([
    info ? json(`cells/${x}-${y}/cell.json?v=${info.v}`) : greyCell(x, y),
    info?.d ? json(`cells/${x}-${y}/details.json?v=${info.v}`) : null
  ]);
  if (details?.fix) applyFix(cell, details.fix); // what people on the spot corrected
  let land = await rough;
  if (details?.ground) { // levelled ground needs a finer net; its outer edge still meets the neighbours' coarser one
    const F = 4, S = 64 * F, fine = await heightGrid(x, y, 1, S, 12); for (let i = 0; i <= S; i++) for (const [a, b] of [[i, 0], [i, S], [0, i], [S, i]]) fine.g[b * (S + 1) + a] = land.height(a / S, b / S);
    level(S, fine.g, details.ground, cm, U); ramps(S, fine.g, cell.r, cm, U); land = fine;
  }
  const k = cm / U, H = (px, pz) => land.height(px / cm, pz / cm), way = streets(cell, cm, k, H); kept.set(key, { cell, cm, H, clear: [] });
  // Buildings
  const B = new Builder(), gone = new Set((details?.models || []).flatMap(m => m.replaces || []));
  const angle = o => (-Math.atan2(o.dz, o.dx) * 180) / Math.PI;
  // How built-up each 60 m square is: shops belong where houses stand close together
  const Q = 60, dense = new Map(), qk = (x, z) => Math.floor(x / Q) * 1000 + Math.floor(z / Q), kit = [];
  if (!cell.grey) for (const b of cell.b) { const a = Math.abs(ringArea(b[8])) * k * k, q = qk(b[8][0] * k, b[8][1] * k); dense.set(q, (dense.get(q) || 0) + a / (Q * Q)); }
  cell.b.forEach((b, idx) => {
    if (b.gone || (b[0] && gone.has(b[0]))) return;
    const run = (q, way) => { q = q.map(v => v * k); if (ringArea(q) * way >= 0) return q; const o = []; for (let i = q.length - 2; i >= 0; i -= 2) o.push(q[i], q[i + 1]); return o; };
    const r = run(b[8], 1), yards = (b[9] || []).map(q => run(q, -1)); // courtyards run the other way, so their walls look inwards
    if (b[3] !== 5) way.solid(yards.length ? joined(r, yards) : r);
    // On a slope the ground floor sits at the highest corner; the low side shows its foundation, and whole basement floors where the drop allows
    let lo = 1e9, base = -1e9; for (let i = 0; i < r.length; i += 2) { const y = H(r[i], r[i + 1]); lo = Math.min(lo, y); base = Math.max(base, y); }
    const floor = (ax, az, bx, bz) => base - 3 * Math.max(0, Math.floor((base + 0.4 - Math.max(H(ax, az), H(bx, bz), H((ax + bx) / 2, (az + bz) / 2))) / 3));
    const h = b[1] / 10, top = base + h, seed = hash(b[0] || r[0]), start = B.tris;
    if (cell.grey) { B.walls(r, lo - 3, top, base, GW, seed, false); B.flat(r, top, GR); return; }
    const roof = col(b[6], ROOFS), kind = b[3];
    if (kind === 5) B.flat(r, top, roof, 0, yards);
    else {
      const o = box2(r), area = ringArea(r), big = area > 900 || yards.length > 0, floors = Math.round(h / 3), home = kind === 0 && area > 45, mx = o ? o.x : r[0], mz = o ? o.z : r[1], rd = home && (floors > 1 || b.fix?.shop) ? way.front(mx, mz, 34) : null, crowd = dense.get(qk(mx, mz)) || 0;
      const trade = b.fix?.shop === true ? -1 : b.fix?.shop === false ? 1 : rd && crowd > 0.14 && area < 2500 ? hash(seed + 's') : 1, balconies = b.fix?.balcony ?? (home && !big && floors > 1 && area > 60 && hash(seed + 'b') < 0.72);
      const look = kind === 3 ? () => METAL : !home ? null : (ax, az, bx, bz) => {
        const L = Math.hypot(bx - ax, bz - az); if (L < 3.5) return 0; if (!rd) return balconies && L > 6 ? BALCONY : 0;
        const wx = (ax + bx) / 2, wz = (az + bz) / 2, q = way.front(wx, wz, 15), tx = q ? q[0] - wx : 0, tz = q ? q[1] - wz : 0, face = q && Math.abs((bx - ax) * tz - (bz - az) * tx) / (L * (q[2] || 1)) > 0.6 && (wx - mx) * tx + (wz - mz) * tz > 0; // this side looks at a street
        return (face && trade < (q[3] > 3.6 ? 0.92 : crowd > 0.26 ? Math.min(0.7, crowd * 1.5) : 0) ? SHOP : 0) | (balconies && (face || hash(seed + ax) < 0.3) ? BALCONY : 0);
      };
      B.walls(r, lo - 3, top, kind === 1 || kind === 3 ? base : floor, col(b[5], WALLS), seed, kind !== 3 && kind !== 1, look);
      for (const q of yards) B.walls(q, lo - 3, top, floor, col(b[5], WALLS), seed, kind !== 3);
      if (kind === 1 && o) { // Symbolic mosque: dome and one minaret on the real footprint
        B.flat(r, top, rgb('#d9d6cd'));
        const D = Math.min(o.W * 0.62, 17), lead = '#8b979c', mh = Math.max(20, h * 2.9), q = angle(o), at = (s, t) => [o.x + o.dx * s - o.dz * t, o.z + o.dz * s + o.dx * t];
        B.part('box', [o.x, top, o.z], [D * 1.12, D * 0.1, D * 1.12], q, '#e8e4da'); B.part('cylinder', [o.x, top + D * 0.1, o.z], [D, D * 0.17, D], 0, '#efece3');
        for (let i = 0; i < 12; i++) { const a = (i / 12) * 2 * Math.PI; B.part('box', [o.x + Math.cos(a) * D * 0.492, top + D * 0.13, o.z + Math.sin(a) * D * 0.492], [D * 0.05, D * 0.11, D * 0.09], (-a * 180) / Math.PI, '#5b6b74'); }
        B.part('dome', [o.x, top + D * 0.27, o.z], [D * 0.98, D * 0.44, D * 0.98], 0, lead); B.part('cylinder', [o.x, top + D * 0.7, o.z], [0.16, 1.7, 0.16], 0, '#c9a94f');
        const small = Math.min((o.W - D * 1.12) * 0.42, 6), long = Math.min((o.L - D * 1.12) / 2, 9); if (small > 1.6) for (const s of [-1, 1]) for (const t of [-1, 1]) { const [x, z] = at(s * (D * 0.56 + small * 0.55), t * (o.W / 2 - small * 0.6)); B.part('cylinder', [x, top, z], [small, small * 0.14, small], 0, '#efece3'); B.part('dome', [x, top + small * 0.14, z], [small * 0.96, small * 0.4, small * 0.96], 0, lead); }
        const ax = o.x + o.dx * (o.L / 2 - 0.6) - o.dz * (o.W / 2 + 0.9), az = o.z + o.dz * (o.L / 2 - 0.6) + o.dx * (o.W / 2 + 0.9), g0 = H(ax, az);
        B.part('box', [ax, g0 - 2, az], [3, h * 0.8 + 2 + base - g0, 3], angle(o), '#efece3');
        B.part('cylinder', [ax, g0, az], [2, mh + base - g0, 2], 0, '#f3f0e8');
        B.part('cylinder', [ax, base + mh * 0.72, az], [3.1, 1.1, 3.1], 0, '#e3dfd4');
        B.part('cone', [ax, base + mh, az], [2.3, mh * 0.2, 2.3], 0, lead);
      } else if (yards.length) B.flat(r, top, col(kind === 0 && typeof b[6] === 'number' ? 0 : b[6], ROOFS), TILES, yards);
      else if (b[4] && o && r.length <= 16 && ringArea(r) / o.A > 0.74) {
        B.hipRoof(r, top, o, roof, TILES);
        if (home) { // on the slope that looks south, and near the ridge
          const nz = o.dx < 0 ? -1 : 1, nx = -o.dz * nz, sz = o.dx * nz, kk = Math.max(0, (o.L - o.W) / 2), rh = Math.min(3.6, o.W * 0.27), at = (s, t) => [o.x + o.dx * s * kk + nx * t * o.W, top + rh * (1 - Math.abs(t) * 2), o.z + o.dz * s * kk + sz * t * o.W], a = hash(seed + 'k');
          if (o.W > 5.5 && a < 0.5) { const p = at(hash(seed + 'p') * 1.6 - 0.8, sz > 0.35 ? 0.22 : 0.08); kit.push([0, p[0], p[1] - 0.25, p[2], 0, 1]); }
          if (hash(seed + 'c') < 0.6) { const p = at(hash(seed + 'q') * 1.8 - 0.9, -0.12); kit.push([2, p[0], p[1] - 0.2, p[2], -Math.atan2(o.dz, o.dx), 1]); }
          if (hash(seed + 'd') < 0.45) { const p = at(hash(seed + 'e') * 2 - 1, 0.03); kit.push([1, p[0], p[1] - 0.1, p[2], 0, 1]); }
        }
      } else if (b[4] && o && !yards.length && area > 24 && B.wings(r, top, o, roof, TILES)) {
        if (home && hash(seed + 'd') < 0.45) kit.push([1, o.x, top + Math.min(3.2, o.W * 0.2), o.z, 0, 1]);
      } else {
        const bare = home && !b.fix && !big && hash(seed + 'f') < (b[4] ? 0.2 : 0.6); // not every flat roof is painted tile red
        B.flat(r, top, bare ? rgb(ROOFS[[3, 4, 7][Math.floor(hash(seed + 'g') * 3)]]) : roof, FLAT);
        if (home && !big && o && area / o.A > 0.8 && area > 70) {
          const at = (s, t) => [o.x + o.dx * s * o.L - o.dz * t * o.W, top, o.z + o.dz * s * o.L + o.dx * t * o.W];
          if (bare && floors > 1 && o.W > 8 && hash(seed + 'h') < 0.8) kit.push([3, ...at(0.12, 0), -Math.atan2(o.dz, o.dx), 1]);
          for (let n = Math.min(4, Math.floor(area / 90)), i = 0; i < n; i++) if (hash(seed + 'k' + i) < 0.6) kit.push([0, ...at(-0.32 + (i % 2) * 0.16, -0.25 + Math.floor(i / 2) * 0.45), 0, 1]);
          if (hash(seed + 'd') < 0.6) kit.push([1, ...at(0.36, 0.3), 0, 1.15]);
        }
      }
      if (kind === 2 && o) {
        const tx = o.x + o.dx * (o.L / 2 - 2), tz = o.z + o.dz * (o.L / 2 - 2);
        B.part('box', [tx, lo, tz], [4, top - lo + 8, 4], angle(o), '#e9e2d0'); B.part('cone', [tx, top + 8, tz], [5, 5, 5], 0, '#6f7478');
      }
    }
    B.items.push([start, B.tris, idx]);
  });
  const decks = [];
  for (const m of details?.models || []) {
    const mx = m.at[0] * k, mz = m.at[1] * k, g0 = H(mx, mz), a = ((m.turn || 0) * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a), start = B.tris;
    m.parts.forEach((p, i) => { B.plain = p.glow ? GLOW : 0; B.part(p.shape, [mx + p.pos[0] * ca + p.pos[2] * sa, g0 + p.pos[1], mz - p.pos[0] * sa + p.pos[2] * ca], p.size, (p.turn || 0) + (m.turn || 0), p.color, !!p.windows, i, { top: p.top, to: p.to && [mx + p.to[0] * ca + p.to[2] * sa, g0 + p.to[1], mz - p.to[0] * sa + p.to[2] * ca] }); }); B.plain = 0;
    for (const d of m.drive || []) { const p = d.p.map(q => [mx + q[0] * ca + q[2] * sa, g0 + q[1], mz - q[0] * sa + q[2] * ca]); decks.push({ hw: d.w / 2, p }); if (!d.bare) { B.deck(p, d.w); const clear = kept.get(key).clear; for (let i = 0; i + 1 < p.length; i++) { const l = Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][2] - p[i][2]); for (let s = 0; s < l; s += 6) { const t = s / l, x = p[i][0] + (p[i + 1][0] - p[i][0]) * t, z = p[i][2] + (p[i + 1][2] - p[i][2]) * t; if (p[i][1] + (p[i + 1][1] - p[i][1]) * t - H(x, z) < 16) clear.push(x, z, d.w / 2 + 5); } } } } // and no trees that would grow through a low bridge
    { const clear = kept.get(key).clear, seen = new Set(); for (const p of m.parts) { const w = p.shape === 'beam' ? 0 : Math.max(p.size[0], p.size[2]), x = mx + p.pos[0] * ca + p.pos[2] * sa, z = mz - p.pos[0] * sa + p.pos[2] * ca, q = Math.round(x / 4) + ',' + Math.round(z / 4); if (w > 0.6 && !seen.has(q)) { seen.add(q); clear.push(x, z, w / 2 + 6); } } } // no wild trees on hand-made things
    B.items.push([start, B.tris, -1 - details.models.indexOf(m)]);
  }
  const trees = new Float32Array((cell.t.length ? way.trees(cell.t, k) : []).flatMap(([px, pz, free, id]) => { const q = hash(id); return [px, pz, q, Math.min(1.7 + q * 1.9, Math.max(1.05, free * 1.05))]; }));
  return { cell, details, g: land.g.slice(), S: land.S, image: paint(cell, cell.grey ? 1024 : size, cm).transferToImageBitmap(), walls: way.solids, kit, decks, trees, items: B.items, mesh: B.tris ? B.arrays() : null };
}
