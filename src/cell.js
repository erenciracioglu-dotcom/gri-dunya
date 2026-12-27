// Turns one cell (coloured data from cells/, or a live grey tile) into meshes.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { U, WALLS, ROOFS, ringArea, hash } from './geo.js';
import { LAND, ROADC } from './colours.js';
import { heightGrid } from './terrain.js';
import { Builder, box2, rgb } from './shapes.js';
import { wear, flowMap, hasWater } from './water.js';
import { streets, roadMesh } from './streets.js';

export const night = { value: 0 };
export const buildingMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0 });
buildingMaterial.onBeforeCompile = s => {
  s.uniforms.uNight = night;
  s.vertexShader = s.vertexShader
    .replace('#include <common>', '#include <common>\nattribute vec4 win; varying vec4 vWin;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWin = win;');
  s.fragmentShader = s.fragmentShader
    .replace('#include <common>', `#include <common>
      varying vec4 vWin; uniform float uNight; float gLit;
      float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }`)
    .replace('#include <color_fragment>', `#include <color_fragment>
      gLit = 0.0;
      if (vWin.z > 0.0) {
        float fl = vWin.y / 3.0; vec2 q = vec2(vWin.x, fl), f = fract(q), w = fwidth(q) + 1e-4;
        float on = step(0.0, vWin.y) * step((floor(fl) + 1.0) * 3.0, vWin.z + 0.5);
        vec2 e = smoothstep(vec2(0.24, 0.30) - w, vec2(0.24, 0.30) + w, f) * (1.0 - smoothstep(vec2(0.76, 0.80) - w, vec2(0.76, 0.80) + w, f));
        float m = mix(e.x * e.y, 0.26, smoothstep(0.35, 0.9, max(w.x, w.y))) * on;
        float r = h21(floor(q) + floor(vWin.w * 97.0));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.10, 0.13, 0.16) + r * 0.05, m * 0.82);
        gLit = m * step(0.52, r);
      }
      diffuseColor.rgb *= mix(0.74, 1.0, smoothstep(-0.5, 5.0, vWin.y));`)
    .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.0, 0.68, 0.34) * gLit * uNight * 1.5;');
};
const treeGeo = (() => {
  const g = new THREE.IcosahedronGeometry(1, 1), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const k = 0.85 + 0.3 * hash([p.getX(i), p.getY(i), p.getZ(i)].map(v => v.toFixed(2)).join());
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 1.15 + 1.5, p.getZ(i) * k);
  }
  g.computeVertexNormals();
  const trunk = new THREE.CylinderGeometry(0.09, 0.13, 1.1, 6, 1, true).toNonIndexed(); trunk.translate(0, 0.3, 0); // reaches a little into the ground
  const tint = (q, c) => { q.deleteAttribute('uv'); q.setAttribute('color', new THREE.BufferAttribute(new Float32Array(q.attributes.position.count * 3).map((_, i) => c[i % 3]), 3)); return q; };
  return mergeGeometries([tint(g.index ? g.toNonIndexed() : g, [1, 1, 1]), tint(trunk, [1.25, 0.5, 0.6])]);
})();
const treeMat = new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true, vertexColors: true });

const GREY = { base: '#dfdfdd', 1: '#d5d6d3', 0: '#d9dad7', 7: '#c2c9cd' };

function paint(cell, size, cm) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'), s = size / U, m = size / cm, pal = cell.grey ? GREY : LAND;
  g.fillStyle = pal.base; g.fillRect(0, 0, size, size); g.lineJoin = g.lineCap = 'round';
  const trace = (r, close) => { g.moveTo(r[0] * s, r[1] * s); for (let i = 2; i < r.length; i += 2) g.lineTo(r[i] * s, r[i + 1] * s); if (close) g.closePath(); };
  const stroke = (r, w, color) => { g.strokeStyle = color; g.lineWidth = w; g.beginPath(); trace(r); g.stroke(); };
  cell.a.forEach((a, i) => {
    const f = pal[a[0]]; if (!f || a.length < 2) return;
    g.fillStyle = Array.isArray(f) ? f[Math.floor(hash(a[1][0] + i) * f.length)] : f;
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
  for (const b of cell.b) { const r = b[8]; g.fillStyle = typeof b[6] === 'number' ? ROOFS[b[6]] : b[6]; g.beginPath(); g.moveTo(r[0] * s, r[1] * s); for (let i = 2; i < r.length; i += 2) g.lineTo(r[i] * s, r[i + 1] * s); g.fill(); }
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
  cell.b.forEach((b, idx) => {
    if (b[0] && gone.has(b[0])) return;
    let r = b[8].map(v => v * k);
    if (ringArea(r) < 0) { const o = []; for (let i = r.length - 2; i >= 0; i -= 2) o.push(r[i], r[i + 1]); r = o; }
    if (b[3] !== 5) way.solid(r);
    let lo = 1e9; for (let i = 0; i < r.length; i += 2) lo = Math.min(lo, H(r[i], r[i + 1]));
    const h = b[1] / 10, top = lo + h, seed = hash(b[0] || r[0]), start = B.tris;
    if (cell.grey) { B.walls(r, lo - 3, top, lo, GW, seed, false); B.flat(r, top, GR); return; }
    const roof = col(b[6], ROOFS), kind = b[3];
    if (kind === 5) B.flat(r, top, roof);
    else {
      B.walls(r, lo - 3, top, lo, col(b[5], WALLS), seed, kind !== 3 && kind !== 1);
      const o = box2(r);
      if (kind === 1 && o) { // Symbolic mosque: dome and one minaret on the real footprint
        B.flat(r, top, rgb('#d9d6cd'));
        const D = o.W * 0.8, lead = '#8b979c', mh = Math.max(20, h * 2.9);
        B.part('cylinder', [o.x, top, o.z], [D, D * 0.12, D], 0, '#efece3');
        B.part('dome', [o.x, top + D * 0.12, o.z], [D * 0.97, D * 0.42, D * 0.97], 0, lead);
        const ax = o.x + o.dx * (o.L / 2 - 0.6) - o.dz * (o.W / 2 + 0.9), az = o.z + o.dz * (o.L / 2 - 0.6) + o.dx * (o.W / 2 + 0.9), g0 = H(ax, az);
        B.part('box', [ax, g0 - 2, az], [3, h * 0.8 + 2, 3], angle(o), '#efece3');
        B.part('cylinder', [ax, g0, az], [2, mh, 2], 0, '#f3f0e8');
        B.part('cylinder', [ax, g0 + mh * 0.72, az], [3.1, 1.1, 3.1], 0, '#e3dfd4');
        B.part('cone', [ax, g0 + mh, az], [2.3, mh * 0.2, 2.3], 0, lead);
      } else if (b[4] && o && r.length <= 16 && ringArea(r) / o.A > 0.74) B.hipRoof(r, top, o, roof);
      else B.flat(r, top, roof);
      if (kind === 2 && o) {
        const tx = o.x + o.dx * (o.L / 2 - 2), tz = o.z + o.dz * (o.L / 2 - 2);
        B.part('box', [tx, lo, tz], [4, h + 8, 4], angle(o), '#e9e2d0'); B.part('cone', [tx, lo + h + 8, tz], [5, 5, 5], 0, '#6f7478');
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
  let sharp = false, surf;
  return {
    x, y, group, info, cell, H, mesh, details, decks, ground, watery, streets: way,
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
