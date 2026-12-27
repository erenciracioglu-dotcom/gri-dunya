// Turns one cell (coloured data from cells/, or a live grey tile) into meshes.
import * as THREE from 'three';
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { U, WALLS, ROOFS, ringArea, hash } from './geo.js';
import { LAND, ROADC } from './colours.js';
import { heightGrid } from './terrain.js';
import { Builder, box2, rgb } from './shapes.js';
import { buildingMaterial, roofKit, SHOP, BALCONY, TILES, METAL, FLAT } from './facade.js';
import { wear, flowMap, hasWater } from './water.js';
import { streets, roadMesh } from './streets.js';
import { woods, shore, forestFloor, treeGeo, treeMat } from './woods.js';

export { night } from './facade.js';

const GREY = { base: '#dfdfdd', 1: '#d5d6d3', 0: '#d9dad7', 7: '#c2c9cd' };

function paint(cell, size, cm) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'), s = size / U, m = size / cm, pal = cell.grey ? GREY : LAND, wood = cell.grey ? null : forestFloor(g, m);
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

// A coloured cell seen from far away: ground picture with the roofs painted on, no buildings to draw
export async function farCell(x, y, info, cm) {
  const [cell, land] = await Promise.all([json(`cells/${x}-${y}/cell.json?v=${info.v}`), heightGrid(x, y, 1, 16, 12)]);
  const size = 384, c = paint(cell, size, cm), g = c.getContext('2d'), s = size / U; g.setLineDash([]);
  for (const b of cell.b) { g.fillStyle = typeof b[6] === 'number' ? ROOFS[b[6]] : b[6]; g.beginPath(); for (const r of [b[8], ...(b[9] || [])]) { g.moveTo(r[0] * s, r[1] * s); for (let i = 2; i < r.length; i += 2) g.lineTo(r[i] * s, r[i + 1] * s); g.closePath(); } g.fill('evenodd'); }
  const geo = new THREE.PlaneGeometry(cm, cm, 16, 16); geo.rotateX(-Math.PI / 2); geo.translate(cm / 2, 0, cm / 2);
  const p = geo.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, land.g[i]); geo.computeVertexNormals();
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  const group = new THREE.Mesh(geo, wear(new THREE.MeshStandardMaterial({ map, roughness: 1 }), cm));
  return { x, y, group, dispose() { geo.dispose(); map.dispose(); group.material.dispose(); } };
}

// 16x16 cells from far away: one ready-made picture. The mask hides uncoloured cells and those already drawn in detail.
export async function blockMesh(bx, by, v, small, cm) {
  const S = small ? 32 : 64, load = new THREE.TextureLoader().loadAsync(`far/${bx}-${by}${small ? 's' : ''}.png?v=${v}`);
  const [map, land] = await Promise.all([load, heightGrid(bx * 16, by * 16, 16, S, small ? 8 : 10)]);
  const w = cm * 16, geo = new THREE.PlaneGeometry(w, w, S, S); geo.rotateX(-Math.PI / 2); geo.translate(w / 2, 0, w / 2);
  const p = geo.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, land.g[i]); geo.computeVertexNormals();
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  const mask = new THREE.DataTexture(new Uint8Array(1024), 16, 16);
  const group = new THREE.Mesh(geo, wear(new THREE.MeshStandardMaterial({ map, alphaMap: mask, alphaTest: 0.5, roughness: 1 }), w));
  return { bx, by, small, group, show(f) { const d = mask.image.data; for (let j = 0; j < 16; j++) for (let i = 0; i < 16; i++) d.fill(f(bx * 16 + i, by * 16 + j) ? 255 : 0, ((15 - j) * 16 + i) * 4, ((15 - j) * 16 + i) * 4 + 4); mask.needsUpdate = true; }, dispose() { geo.dispose(); map.dispose(); mask.dispose(); group.material.dispose(); } };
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

export async function makeCell(x, y, info, cm) {
  const [cell, details, land] = await Promise.all([
    info ? json(`cells/${x}-${y}/cell.json?v=${info.v}`) : greyCell(x, y),
    info?.d ? json(`cells/${x}-${y}/details.json?v=${info.v}`) : null,
    heightGrid(x, y, 1, 64, 12)
  ]);
  const group = new THREE.Group(), k = cm / U, S = land.S;
  // Ground
  const geo = new THREE.PlaneGeometry(cm, cm, S, S); geo.rotateX(-Math.PI / 2); geo.translate(cm / 2, 0, cm / 2);
  const gp = geo.attributes.position; for (let i = 0; i < gp.count; i++) gp.setY(i, land.g[i]);
  geo.computeVertexNormals();
  const tex = size => { const t = new THREE.CanvasTexture(paint(cell, size, cm)); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
  const watery = hasWater(cell), flow = watery ? flowMap(cell, U, cm) : null, skin = new THREE.MeshStandardMaterial({ map: tex(cell.grey ? 1024 : 2048), roughness: 1 });
  const ground = new THREE.Mesh(geo, watery ? wear(skin, cm, true, flow) : skin); // the grey world keeps its flat grey water
  ground.receiveShadow = true; group.add(ground);
  const H = (px, pz) => land.height(px / cm, pz / cm);
  const way = streets(cell, cm, k, H);
  // Buildings
  const B = new Builder(), gone = new Set((details?.models || []).flatMap(m => m.replaces || []));
  const angle = o => (-Math.atan2(o.dz, o.dx) * 180) / Math.PI;
  // How built-up each 60 m square is: shops belong where houses stand close together
  const Q = 60, dense = new Map(), qk = (x, z) => Math.floor(x / Q) * 1000 + Math.floor(z / Q), kit = [];
  if (!cell.grey) for (const b of cell.b) { const a = Math.abs(ringArea(b[8])) * k * k, q = qk(b[8][0] * k, b[8][1] * k); dense.set(q, (dense.get(q) || 0) + a / (Q * Q)); }
  cell.b.forEach((b, idx) => {
    if (b[0] && gone.has(b[0])) return;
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
      const o = box2(r), area = ringArea(r), big = area > 900 || yards.length > 0, floors = Math.round(h / 3), home = kind === 0 && area > 45, mx = o ? o.x : r[0], mz = o ? o.z : r[1], rd = home && floors > 1 ? way.front(mx, mz, 34) : null, crowd = dense.get(qk(mx, mz)) || 0;
      const trade = rd && crowd > 0.14 && area < 2500 ? hash(seed + 's') : 1, balconies = home && !big && floors > 1 && area > 60 && hash(seed + 'b') < 0.72;
      const look = kind === 3 ? () => METAL : !home ? null : (ax, az, bx, bz) => {
        const L = Math.hypot(bx - ax, bz - az); if (L < 3.5) return 0; if (!rd) return balconies && L > 6 ? BALCONY : 0;
        const wx = (ax + bx) / 2, wz = (az + bz) / 2, q = way.front(wx, wz, 15), tx = q ? q[0] - wx : 0, tz = q ? q[1] - wz : 0, face = q && Math.abs((bx - ax) * tz - (bz - az) * tx) / (L * (q[2] || 1)) > 0.6 && (wx - mx) * tx + (wz - mz) * tz > 0; // this side looks at a street
        return (face && trade < (q[3] > 3.6 ? 0.92 : crowd > 0.26 ? Math.min(0.7, crowd * 1.5) : 0) ? SHOP : 0) | (balconies && (face || hash(seed + ax) < 0.3) ? BALCONY : 0);
      };
      B.walls(r, lo - 3, top, kind === 1 || kind === 3 ? base : floor, col(b[5], WALLS), seed, kind !== 3 && kind !== 1, look);
      for (const q of yards) B.walls(q, lo - 3, top, floor, col(b[5], WALLS), seed, kind !== 3);
      if (kind === 1 && o) { // Symbolic mosque: dome and one minaret on the real footprint
        B.flat(r, top, rgb('#d9d6cd'));
        const D = o.W * 0.8, lead = '#8b979c', mh = Math.max(20, h * 2.9);
        B.part('cylinder', [o.x, top, o.z], [D, D * 0.12, D], 0, '#efece3');
        B.part('dome', [o.x, top + D * 0.12, o.z], [D * 0.97, D * 0.42, D * 0.97], 0, lead);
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
      } else {
        const bare = home && !big && hash(seed + 'f') < 0.6; // not every flat roof is painted tile red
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
    m.parts.forEach((p, i) => B.part(p.shape, [mx + p.pos[0] * ca + p.pos[2] * sa, g0 + p.pos[1], mz - p.pos[0] * sa + p.pos[2] * ca], p.size, (p.turn || 0) + (m.turn || 0), p.color, !!p.windows, i));
    for (const d of m.drive || []) { const p = d.p.map(q => [mx + q[0] * ca + q[2] * sa, g0 + q[1], mz - q[0] * sa + q[2] * ca]); decks.push({ hw: d.w / 2, p }); B.deck(p, d.w); }
    B.items.push([start, B.tris, m]);
  }
  let mesh = null;
  if (B.tris) { mesh = new THREE.Mesh(B.geometry(), buildingMaterial); mesh.castShadow = mesh.receiveShadow = true; group.add(mesh); }
  if (cell.t.length) {
    const trees = way.trees(cell.t, k).map(([px, pz, free, id]) => { const q = hash(id); return [px, pz, q, Math.min(1.7 + q * 1.9, Math.max(1.05, free * 1.05))]; });
    const n = trees.length, t = new THREE.InstancedMesh(treeGeo, treeMat, n), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const [px, pz, q, s] = trees[i];
      t.setMatrixAt(i, M.compose(new THREE.Vector3(px, H(px, pz), pz), Q.setFromAxisAngle(Y, q * 40), new THREE.Vector3(s, Math.max(s, 1.6 + q) * (1 + q * 0.4), s)));
      t.setColorAt(i, c.setHSL(0.24 + q * 0.07, 0.27, 0.3 + q * 0.1));
    }
    t.castShadow = t.receiveShadow = true; group.add(t);
  }
  const wood = woods(cell, cm, k, H); if (wood) group.add(wood.group);
  let sharp = false, surf, roofs, wet;
  return {
    x, y, group, info, cell, H, mesh, details, decks, ground, watery, streets: way, wood,
    wet(px, pz) { return (wet ??= shore(cell, cm))(px, pz); },
    kit(on) { // roof furniture, made the first time someone comes close
      if (on && roofs === undefined) { roofs = kit.length ? roofKit(kit) : null; if (roofs) group.add(roofs); return true; }
      if (roofs && roofs.visible !== on) { roofs.visible = on; return true; } return false;
    },
    surface(on) { // crisp road surfaces, made the first time someone comes close
      if (on && surf === undefined) { surf = roadMesh(cell, cm, k, H); if (surf) group.add(surf); return true; }
      if (surf && surf.visible !== on) { surf.visible = on; return true; } return false;
    },
    sharpen(on) {
      if (on === sharp || cell.grey) return false; sharp = on;
      const old = ground.material.map; ground.material.map = tex(on ? 4096 : 2048); old.dispose(); return true;
    },
    pick(face) { const it = B.items.find(i => face >= i[0] && face < i[1]); return it ? it[2] : null; },
    dispose() {
      group.traverse(o => { if (o.isInstancedMesh) o.dispose(); else if (o.geometry) o.geometry.dispose(); });
      ground.material.map.dispose(); ground.material.dispose(); flow?.dispose();
    }
  };
}
