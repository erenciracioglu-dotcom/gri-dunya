// Turns what the background workers built (build.js) into things on the screen.
import * as THREE from 'three';
import { U, hash } from './geo.js';
import { heightGrid, slope } from './terrain.js';
import { buildingMaterial, roofKit } from './facade.js';
import { wear, flowMap, hasWater } from './water.js';
import { streets, roadMesh } from './streets.js';
import { woods, treeGeo, treeMat } from './woods.js';
import { shore } from './floor.js';

export { night } from './facade.js';
const COUNT = matchMedia('(pointer: coarse)').matches ? 2 : Math.max(2, Math.min(4, Math.floor((navigator.hardwareConcurrency || 4) / 3))), waiting = new Map(); let ticket = 0;
const crew = Array.from({ length: COUNT }, () => { const w = new Worker('worker.js', { type: 'module' }); w.onmessage = ({ data: [id, r, error] }) => { const p = waiting.get(id); if (!p) return; waiting.delete(id); error ? p[1](new Error(error)) : p[0](r); }; w.onerror = e => console.warn('worker', e.message); return w; });
const ask = (key, job, ...args) => new Promise((yes, no) => { const id = ++ticket, [x, y] = key.split('-'); waiting.set(id, [yes, no]); crew[(+x + +y * 2) % COUNT].postMessage([id, job, args]); });
const tell = (key, job, ...args) => { const [x, y] = key.split('-'); crew[(+x + +y * 2) % COUNT].postMessage([0, job, args]); };

const photo = image => { const t = new THREE.Texture(image); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.onUpdate = () => { image.close(); t.onUpdate = null; }; t.needsUpdate = true; return t; };
const relief = (S, g, w) => { const geo = new THREE.PlaneGeometry(w, w, S, S); geo.rotateX(-Math.PI / 2); geo.translate(w / 2, 0, w / 2); const p = geo.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, g[i]); geo.computeVertexNormals(); return geo; };

export async function farCell(x, y, info, cm) {
  const { image, g } = await ask(x + '-' + y, 'far', x, y, { v: info.v }, cm), geo = relief(16, g, cm), map = photo(image);
  const group = new THREE.Mesh(geo, wear(new THREE.MeshStandardMaterial({ map, roughness: 1 }), cm));
  return { x, y, group, maps: [map], dispose() { geo.dispose(); map.dispose(); group.material.dispose(); } };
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

// size: how fine the painted ground starts out, in pixels
export async function makeCell(x, y, info, cm, size) {
  const key = x + '-' + y + '-' + ++ticket, r = await ask(key, 'cell', key, x, y, info ? { v: info.v, d: info.d } : null, cm, size), { cell, details, kit, decks, items } = r;
  const group = new THREE.Group(), k = cm / U, height = slope(r.S, r.g), H = (px, pz) => height(px / cm, pz / cm);
  // Ground
  const geo = relief(r.S, r.g, cm), watery = hasWater(cell), flow = watery ? flowMap(cell, U, cm) : null, map = photo(r.image), skin = new THREE.MeshStandardMaterial({ map, roughness: 1 });
  const ground = new THREE.Mesh(geo, watery ? wear(skin, cm, true, flow) : skin); // the grey world keeps its flat grey water
  ground.receiveShadow = true; group.add(ground);
  const way = streets(cell, cm, k, H); for (const w of r.walls) way.solid(w);
  let mesh = null;
  if (r.mesh) {
    const g = new THREE.BufferGeometry(); for (const [n, s] of [['position', 3], ['normal', 3], ['color', 3], ['win', 4], ['face', 1]]) g.setAttribute(n, new THREE.BufferAttribute(r.mesh[n], s));
    mesh = new THREE.Mesh(g, buildingMaterial); mesh.castShadow = mesh.receiveShadow = true; group.add(mesh);
  }
  if (r.trees.length) {
    const T = r.trees, n = T.length / 4, t = new THREE.InstancedMesh(treeGeo, treeMat, n), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const px = T[i * 4], pz = T[i * 4 + 1], q = T[i * 4 + 2], s = T[i * 4 + 3];
      t.setMatrixAt(i, M.compose(new THREE.Vector3(px, H(px, pz), pz), Q.setFromAxisAngle(Y, q * 40), new THREE.Vector3(s, Math.max(s, 1.6 + q) * (1 + q * 0.4), s)));
      t.setColorAt(i, c.setHSL(0.23 + q * 0.06, 0.36, 0.2 + q * 0.1));
    }
    t.castShadow = t.receiveShadow = true; group.add(t);
  }
  const wood = woods(cell, cm, k, H, () => ask(key, 'land', key)); if (wood) group.add(wood.group);
  let sharp = size, surf, roofs, wet, gone = false;
  return {
    x, y, group, info, cell, H, mesh, details, decks, ground, watery, streets: way, wood, maps: [map],
    wet(px, pz) { return (wet ??= shore(cell, cm))(px, pz); },
    kit(on) { // roof furniture, made the first time someone comes close
      if (on && roofs === undefined) { roofs = kit.length ? roofKit(kit) : null; if (roofs) group.add(roofs); return true; }
      if (roofs && roofs.visible !== on) { roofs.visible = on; return true; } return false;
    },
    surface(on, done) { // crisp road surfaces, made the first time someone comes close
      if (on && surf === undefined) { surf = null; ask(key, 'surface', key).then(a => { if (a && !gone) { surf = roadMesh(a); group.add(surf); done(); } }); }
      if (surf && surf.visible !== on) { surf.visible = on; return true; } return false;
    },
    get size() { return cell.grey ? 1e9 : sharp; },
    sharpen(want, done) { // the same ground in another fineness
      sharp = want;
      ask(key, 'picture', key, want).then(p => { if (!p) return done(); if (gone) { p.image.close(); return done(); } const old = ground.material.map; ground.material.map = photo(p.image); old.dispose(); done(); });
    },
    pick(face) { const it = items.find(i => face >= i[0] && face < i[1]); return it ? (it[2] < 0 ? details.models[-1 - it[2]] : it[2]) : null; },
    dispose() {
      gone = true; tell(key, 'forget', key); group.traverse(o => { if (o.isInstancedMesh) o.dispose(); else if (o.geometry) o.geometry.dispose(); });
      ground.material.map.dispose(); ground.material.dispose(); flow?.dispose();
    }
  };
}
