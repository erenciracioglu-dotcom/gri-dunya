// Trees where the map says forest, scrub or orchard, and where the water is.
// Every cell keeps a small picture of its land; trees are planted from it in 8x8 pieces, only around the camera.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { hash } from './geo.js';
import { box2 } from './shapes.js';
import { rnd, MASK, FOREST, SCRUB, GARDEN } from './floor.js';

const tint = (q, c) => { q = q.index ? q.toNonIndexed() : q; q.deleteAttribute('uv'); q.setAttribute('color', new THREE.BufferAttribute(new Float32Array(q.attributes.position.count * 3).map((_, i) => c[i % 3]), 3)); return q; };
const rough = (g, up) => { const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const k = 0.85 + 0.3 * hash([p.getX(i), p.getY(i), p.getZ(i)].map(v => v.toFixed(2)).join()); p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 1.15 + up, p.getZ(i) * k); } g.computeVertexNormals(); return g; };
const trunk = (h = 1.1) => tint(new THREE.CylinderGeometry(0.09, 0.13, h, 6, 1, true).translate(0, h / 2 - 0.25, 0), [1.25, 0.5, 0.6]); // reaches a little into the ground
const cone = (r, h, y, n, c = 1) => tint(new THREE.ConeGeometry(r, h, n, 1, true).translate(0, y + h / 2, 0), [c, c, c]);
export const treeGeo = mergeGeometries([tint(rough(new THREE.IcosahedronGeometry(1, 1), 1.5), [1, 1, 1]), trunk()]);
const leafFar = tint(rough(new THREE.IcosahedronGeometry(1.05, 0), 1.4), [1, 1, 1]);
const pineNear = mergeGeometries([cone(1.12, 1.5, 0.45, 9, 0.88), cone(0.86, 1.35, 1.15, 8), cone(0.56, 1.3, 1.9, 7, 1.12), trunk(1).scale(0.7, 1, 0.7)]), pineFar = cone(1.12, 2.8, 0.35, 6);
export const treeMat = new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true, vertexColors: true });

const PART = 8, STEP = 8.5;
// ask(): promise of the picture from landMask (floor.js), made in the background
export function woods(cell, cm, k, H, ask) {
  if (cell.grey || !cell.a.some(a => a[0] === 1 || a[0] === 11 || a[0] === 12)) return null;
  const N = MASK, m = N / cm, side = cm / PART, group = new THREE.Group(), parts = new Map(), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), V = new THREE.Vector3(), S = new THREE.Vector3(), C = new THREE.Color();
  let land = null, rows = null, asked = false;
  const survey = () => {
    // Orchards stand in rows along their longest side
    rows = new Map();
    for (const a of cell.a) if (a[0] === 11) {
      const r = a[1].map(v => v * k), o = box2(r); if (!o) continue; const T = 7;
      for (let i = Math.ceil(-o.L / 2 / T); i <= o.L / 2 / T; i++) for (let j = Math.ceil(-o.W / 2 / T); j <= o.W / 2 / T; j++) {
        const x = o.x + o.dx * i * T - o.dz * j * T, z = o.z + o.dz * i * T + o.dx * j * T; if (x < 0 || z < 0 || x >= cm || z >= cm || at(x, z) !== GARDEN) continue;
        const q = Math.floor(z / side) * PART + Math.floor(x / side); rows.has(q) ? rows.get(q).push(x, z) : rows.set(q, [x, z]);
      }
    }
  };
  const at = (x, z) => land[Math.floor(z * m) * N + Math.floor(x * m)];
  function plant(pi, pj) {
    const leaf = [], pine = [], x0 = pi * side, z0 = pj * side, ox = cell.x * 1000, oz = cell.y * 1000;
    for (let i = Math.floor(x0 / STEP); i * STEP < x0 + side; i++) for (let j = Math.floor(z0 / STEP); j * STEP < z0 + side; j++) {
      const a = ox + i, b = oz + j, x = (i + 0.1 + 0.8 * rnd(a, b, 1)) * STEP, z = (j + 0.1 + 0.8 * rnd(a, b, 2)) * STEP; if (x < x0 || z < z0 || x >= x0 + side || z >= z0 + side || x >= cm || z >= cm) continue;
      const w = at(x, z), t = rnd(a, b, 3); if (w === FOREST ? t > 0.95 : w === SCRUB ? t > 0.3 : true) continue;
      const y = H(x, z), q = rnd(a, b, 4), high = w === FOREST && rnd(a >> 3, b >> 3, 5) * 0.6 + q * 0.4 < 0.28 + Math.min(0.5, y / 1400); // more conifers higher up, in groves
      if (w === SCRUB) leaf.push([x, y, z, 0.8 + q * 1.1, 0.75, 0.18 + q * 0.07, 0.2, 0.4 + q * 0.1, t * 3]);
      else if (high) pine.push([x, y, z, 2.9 + q * 1.9, 1.15 + t * 0.35, 0.27 + q * 0.07, 0.2, 0.29 + t * 0.09, rnd(a, b, 6)]);
      else leaf.push([x, y, z, 3 + q * 1.8, 0.95 + t * 0.3, 0.2 + q * 0.09, 0.24, 0.36 + t * 0.12, rnd(a, b, 6)]);
    }
    const r = rows.get(pj * PART + pi) || []; for (let i = 0; i < r.length; i += 2) { const q = rnd(r[i] * 8, r[i + 1] * 8, 7); if (q > 0.95) continue; const x = r[i] + q - 0.5, z = r[i + 1] + 0.5 - q; leaf.push([x, H(x, z), z, 1.75 + q * 0.6, 0.85, 0.2 + q * 0.05, 0.15, 0.44 + q * 0.1, rnd(r[i] * 8, r[i + 1] * 8, 8)]); }
    const make = (l, near, far) => {
      if (!l.length) return null; l.sort((a, b) => a[8] - b[8]); // in random order, so drawing only the first ones thins the wood evenly
      const o = new THREE.InstancedMesh(far, treeMat, l.length);
      l.forEach((t, i) => { o.setMatrixAt(i, M.compose(V.set(t[0], t[1], t[2]), Q.setFromAxisAngle(Y, t[3] * 40), S.set(t[3], t[3] * t[4], t[3]))); o.setColorAt(i, C.setHSL(t[5], t[6], t[7], THREE.SRGBColorSpace)); });
      o.computeBoundingSphere(); o.near = near; o.far = far; o.all = l.length; o.receiveShadow = true; o.raycast = () => {}; group.add(o); return o;
    };
    return { y: H(Math.min(cm, x0 + side / 2), Math.min(cm, z0 + side / 2)), m: [make(leaf, treeGeo, leafFar), make(pine, pineNear, pineFar)].filter(Boolean) };
  }
  return {
    group,
    // Camera position inside this cell, how far trees are drawn, and until when new ones may be planted. Returns true when the picture changed, 'more' when it did and trees are still missing, 'wait' when only the latter.
    update(x, y, z, R, until) {
      let changed = false; const gap = Math.hypot(Math.max(0, -x, x - cm), Math.max(0, -z, z - cm)); if (gap > R * 1.5 && !parts.size) return false;
      const want = [];
      for (let j = 0; j < PART; j++) for (let i = 0; i < PART; i++) {
        const q = j * PART + i, p = parts.get(q), dx = Math.max(0, i * side - x, x - (i + 1) * side), dz = Math.max(0, j * side - z, z - (j + 1) * side), d = Math.hypot(dx, dz, y - (p ? p.y : H((i + 0.5) * side, (j + 0.5) * side)));
        if (!p) { if (d < R) want.push([d, q, i, j]); continue; }
        if (d > R * 1.5) { for (const o of p.m) { group.remove(o); o.dispose(); } parts.delete(q); changed = true; continue; }
        const share = d < 350 ? 1 : Math.max(0.3, 1 - ((d - 350) / (R - 350)) * 0.7), on = d < R;
        for (const o of p.m) { const g = d < 130 ? o.near : o.far, c = Math.ceil((o.all * Math.round(share * 12)) / 12), s = d < 600; if (o.visible !== on || (on && (o.geometry !== g || o.count !== c || o.castShadow !== s))) { o.visible = on; o.geometry = g; o.count = c; o.castShadow = s; changed = true; } }
      }
      want.sort((a, b) => a[0] - b[0]);
      for (const [, q, i, j] of want) { const rest = changed ? 'more' : 'wait'; if (performance.now() > until) return rest; if (!land) { if (!asked) { asked = true; ask().then(l => { land = l; }).catch(() => {}); } return rest; } if (!rows) survey(); parts.set(q, plant(i, j)); changed = 'more'; }
      return changed;
    }
  };
}
