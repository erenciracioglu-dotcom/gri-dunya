import * as THREE from 'three';
import { MapControls } from 'three/addons/controls/MapControls.js';
import { lon2x, lat2y, x2lon, y2lat, cellMeters, U } from './geo.js';
import { heightGrid } from './terrain.js';
import { makeCell, farCell, blockMesh, night } from './cell.js';
import { moveWater, skyColours } from './water.js';
import { makeCar } from './car.js';
import { T, lang, setLang } from './text.js';
import { canEdit, panel, mark } from './edit.js';
import { CITIES, HIDDEN } from './cities.js';

const REPO = 'https://github.com/erenciracioglu-dotcom/gri-dunya';
const $ = id => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const nf = n => n.toLocaleString(lang === 'tr' ? 'tr-TR' : 'en-GB');

const renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: true, logarithmicDepthBuffer: false });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.shadowMap.autoUpdate = false;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
let dirty = true, mode = 'globe';
const touch = () => { dirty = true; };

const index = await fetch('index.json', { cache: 'no-cache' }).then(r => r.json());
index.cells = Object.fromEntries(Object.entries(index.cells).map(([k, [g, n, v, d]]) => [k, { ...index.groups[g], n, v, d }]));
const cellList = Object.keys(index.cells).map(k => [k, ...k.split('-').map(Number)]);
const places = index.places; // [{name, by[], cells[], buildings, lat, lon, link?}]

/* ---------- Globe ---------- */
const globe = new THREE.Scene(), gcam = new THREE.PerspectiveCamera(35, 1, 0.1, 20);
globe.background = new THREE.Color('#e4e4e1');
const ball = new THREE.Group(); globe.add(ball);
const v3 = (lat, lon, r = 1) => { const a = (lat * Math.PI) / 180, b = (lon * Math.PI) / 180; return new THREE.Vector3(Math.cos(a) * Math.sin(b) * r, Math.sin(a) * r, Math.cos(a) * Math.cos(b) * r); };
{
  const map = new THREE.TextureLoader().load('globe.webp', touch); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 64), new THREE.MeshStandardMaterial({ map, roughness: 1 })); m.rotation.y = -Math.PI / 2; m.name = 'earth'; ball.add(m);
  globe.add(new THREE.HemisphereLight('#ffffff', '#c9c9c4', 2.2)); const d = new THREE.DirectionalLight('#ffffff', 1.6); d.position.set(-2, 2, 3); globe.add(d);
}
const pinMat = new THREE.MeshBasicMaterial({ color: '#b4583a' });
const lone = []; for (const p of [...places].sort((a, b) => b.buildings - a.buildings)) if (!lone.some(q => v3(q.lat, q.lon).angleTo(v3(p.lat, p.lon)) < 0.05)) lone.push(p); // neighbours share one pin
const pins = lone.map(p => {
  const g = new THREE.Group(), n = v3(p.lat, p.lon);
  const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.0022, 0.0022, 0.07, 6), pinMat); stick.position.y = 0.035;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.013, 16, 12), pinMat); head.position.y = 0.075; g.add(stick, head);
  g.position.copy(n); g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), n); g.userData.p = p; ball.add(g); return g;
});
let gyaw = -(places[0]?.lon ?? 30) * Math.PI / 180 + 0.25, gpitch = 0.55, gdist = 3.9, spin = true;

/* ---------- City ---------- */
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(50, 1, 1, 90000);
const HAZE = { day: new THREE.Color('#dfe3e4'), dusk: new THREE.Color('#6d6f80') };
scene.fog = new THREE.FogExp2(HAZE.day.clone(), 0.000024); scene.background = scene.fog.color;
const sky = new THREE.Mesh(new THREE.SphereGeometry(70000, 32, 16), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { lo: { value: scene.fog.color }, hi: { value: new THREE.Color('#9fb9c8') } },
  vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: 'varying vec3 d; uniform vec3 lo, hi; void main(){ gl_FragColor = vec4(mix(lo, hi, smoothstep(0.02, 0.55, normalize(d).y)), 1.0); \n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n }'
})); sky.frustumCulled = false; scene.add(sky); skyColours(scene.fog.color, sky.material.uniforms.hi.value);
const hemi = new THREE.HemisphereLight('#e8f0f5', '#b7ad98', 1.5), sun = new THREE.DirectionalLight('#fff1da', 3.1);
sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.6; scene.add(hemi, sun, sun.target);
const sunDir = new THREE.Vector3();
const controls = new MapControls(camera, renderer.domElement);
Object.assign(controls, { enableDamping: true, dampingFactor: 0.09, maxPolarAngle: 1.52, minDistance: 12, maxDistance: 160000, zoomToCursor: true, enabled: false, mouseButtons: { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN } });
controls.addEventListener('change', touch);

let O = null; // origin: { x, y (cells), cm, far }
const live = new Map(), busy = new Set(), failed = new Map();
const distant = new Map(), busyFar = new Set(); // coloured cells further out, as pictures only
const dropFar = k => { const c = distant.get(k); if (c) { scene.remove(c.group); c.dispose(); distant.delete(k); } };
const blocks = new Map(), busyBlock = new Set(); // 16x16 cells in one picture, for the view from high up
const dropBlock = k => { const c = blocks.get(k); if (c) { scene.remove(c.group); c.dispose(); blocks.delete(k); } };
const world = (lat, lon) => new THREE.Vector3((lon2x(lon) - O.x) * O.cm, 0, (lat2y(lat) - O.y) * O.cm);
const where = p => [y2lat(p.z / O.cm + O.y), x2lon(p.x / O.cm + O.x)];
const ground = (x, z) => { const cx = x / O.cm + O.x, cy = z / O.cm + O.y, c = live.get(Math.floor(cx) + '-' + Math.floor(cy)); return c ? c.H((cx % 1) * O.cm, (cy % 1) * O.cm) : O.far ? O.far.at(cx, cy) : 0; };

function drop(k) { const c = live.get(k); if (c) { scene.remove(c.group); c.dispose(); live.delete(k); } }
async function setOrigin(lat, lon) {
  for (const k of [...live.keys()]) drop(k); for (const k of [...distant.keys()]) dropFar(k); for (const k of [...blocks.keys()]) dropBlock(k);
  if (O?.mesh) { scene.remove(O.mesh); O.mesh.geometry.dispose(); }
  failed.clear();
  const o = (O = { x: Math.floor(lon2x(lon)), y: Math.floor(lat2y(lat)), cm: cellMeters(lat), id: Math.random() });
  return horizon(o, o.x, o.y);
}
// Distant land, about 60 km around, so there is always a horizon. Rebuilt around the traveller on long trips.
async function horizon(o, hx, hy, wide = false) {
  const S = wide ? 256 : 200, W = wide ? 256 : 64, x0 = hx - W / 2, y0 = hy - W / 2, g = await heightGrid(x0, y0, W, S, wide ? 8 : 10);
  if (O !== o) return false;
  const geo = new THREE.PlaneGeometry(W * o.cm, W * o.cm, S, S); geo.rotateX(-Math.PI / 2); geo.translate((x0 + W / 2 - o.x) * o.cm, 0, (y0 + W / 2 - o.y) * o.cm);
  const p = geo.attributes.position, col = new Float32Array(p.count * 3), land = new THREE.Color('#dcdcda'), sea = new THREE.Color('#bcc5ca');
  for (let i = 0; i < p.count; i++) { const h = g.g[i], c = h < 0.6 ? sea : land; p.setY(i, h); col.set([c.r, c.g, c.b], i * 3); }
  geo.computeVertexNormals(); geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (o.mesh) { scene.remove(o.mesh); o.mesh.geometry.dispose(); }
  o.hx = hx; o.hy = hy; o.wide = wide; o.moving = false; o.farGeo = g; o.mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, polygonOffset: true, polygonOffsetFactor: 4, polygonOffsetUnits: 8 }));
  o.far = { at: (cx, cy) => g.height((cx - x0) / W, (cy - y0) / W) }; scene.add(o.mesh); sink(); return true;
}
// Push the coarse land below the detailed cells
let covers = false;
const sink = () => { covers = true; };
function cover() {
  covers = false; const over = new Set(), n = (x, y) => x * 65536 + y;
  for (const m of [live, distant]) for (const c of m.values()) over.add(n(c.x, c.y));
  for (const b of blocks.values()) b.show((x, y) => !over.has(n(x, y)) && !!index.cells[x + '-' + y]);
  for (const [k, x, y] of cellList) if (blocks.has(Math.floor(x / 16) + '-' + Math.floor(y / 16))) over.add(n(x, y));
  const M = O.wide ? 1 : 0.4, deep = O.wide ? 500 : 70;
  const p = O.mesh.geometry.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const cx = p.getX(i) / O.cm + O.x, cy = p.getZ(i) / O.cm + O.y; let near = false;
    near = over.has(n(Math.floor(cx), Math.floor(cy))) || over.has(n(Math.floor(cx - M), Math.floor(cy - M))) || over.has(n(Math.floor(cx + M), Math.floor(cy - M))) || over.has(n(Math.floor(cx - M), Math.floor(cy + M))) || over.has(n(Math.floor(cx + M), Math.floor(cy + M)));
    p.setY(i, O.farGeo.g[i] - (near ? deep : 2));
  }
  p.needsUpdate = true;
}
// New pieces come onto the screen one per frame: first the shaders and the picture go to the graphics card, a frame later the piece appears.
const line = []; let lastArrival = 0;
const arrive = (c, show) => { line.push([c, show]); touch(); };
function admit() {
  const n = line[0]; if (!n || flight) return; const [c, show] = n;
  if (!n[2]) { n[2] = 1; renderer.compileAsync(c.group, camera, scene).catch(() => {}).then(() => { n[2] = 2; }); return; }
  if (n[2] === 1) return; if (n[2] === 2) { for (const m of c.maps) renderer.initTexture(m); n[2] = 3; return; }
  line.shift(); show(); touch();
}
// Is moving water in sight? Checked a few times a second; without any, the map only draws when something changes.
const calm = matchMedia('(prefers-reduced-motion: reduce)'), fr = new THREE.Frustum(), fm4 = new THREE.Matrix4(), bx = new THREE.Box3();
let waving = false, waveAt = 0, waveT = 20;
function lookForWater(alt) {
  waving = false; if (calm.matches || alt > 5000) return; fr.setFromProjectionMatrix(fm4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  for (const c of live.values()) if (c.watery) { const p = c.group.position; bx.min.set(p.x, -5, p.z); bx.max.set(p.x + O.cm, 900, p.z + O.cm); if (fr.intersectsBox(bx)) { waving = true; return; } }
}
let settled = 0, sharpening = false;
const finer = (c, size) => { sharpening = true; c.sharpen(size, () => { sharpening = false; touch(); }); };
function stream() {
  if (busy.size || busyFar.size || busyBlock.size || O?.moving) settled = performance.now();
  if (mode !== 'city' || !O?.mesh) return;
  const t = controls.target, cx = t.x / O.cm + O.x, cy = t.z / O.cm + O.y, alt = camera.position.distanceTo(t), R = alt > 14000 ? -1 : alt > 9000 ? 1.2 : alt > 3500 ? 3.6 : 2.6, want = [];
  const wide = alt > (O.wide ? 22000 : 26000);
  if (!O.moving && (wide !== !!O.wide || Math.hypot(cx - O.hx, cy - O.hy) > (wide ? 40 : 12))) { O.moving = true; horizon(O, Math.floor(cx), Math.floor(cy), wide).then(touch, () => { O.moving = false; }); }
  const RB = Math.min(150, 12 + alt / 600), small = alt > 60000, wantB = [];
  for (const k in index.far) { const [bx, by] = k.split('-').map(Number), d = Math.hypot(Math.max(bx * 16 - cx, 0, cx - bx * 16 - 16), Math.max(by * 16 - cy, 0, cy - by * 16 - 16)), have = blocks.get(k); if (d < RB && (!have || have.small !== small) && !busyBlock.has(k) && (failed.get('b' + k) || 0) < 3) wantB.push([d, k, bx, by]); else if (have && d > RB + 6) { dropBlock(k); sink(); touch(); } }
  wantB.sort((a, b) => a[0] - b[0]);
  for (const [, k, bx, by] of wantB.slice(0, Math.max(0, 6 - busyBlock.size))) {
    busyBlock.add(k); const o = O;
    blockMesh(bx, by, index.far[k], small, o.cm).then(c => { busyBlock.delete(k); if (O !== o) return c.dispose(); dropBlock(k); c.group.position.set((bx * 16 - o.x) * o.cm, 0, (by * 16 - o.y) * o.cm); blocks.set(k, c); scene.add(c.group); sink(); touch(); stream(); }).catch(() => { busyBlock.delete(k); failed.set('b' + k, (failed.get('b' + k) || 0) + 1); });
  }
  const RF = alt > 9000 ? 0 : 5, far = [];
  for (const [k, x, y] of cellList) { const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy); if (d < RF && !live.has(k) && !distant.has(k) && !busyFar.has(k)) far.push([d, k, x, y]); }
  for (const [k, c] of distant) if (live.has(k) || Math.hypot(c.x + 0.5 - cx, c.y + 0.5 - cy) > RF + 2) { dropFar(k); sink(); touch(); }
  far.sort((a, b) => a[0] - b[0]);
  for (const [, k, x, y] of far.slice(0, Math.max(0, 6 - busyFar.size))) {
    busyFar.add(k); const o = O;
    farCell(x, y, index.cells[k], o.cm).then(c => arrive(c, () => { busyFar.delete(k); if (O !== o || live.has(k)) return c.dispose(); c.group.position.set((x - o.x) * o.cm, 0, (y - o.y) * o.cm); distant.set(k, c); scene.add(c.group); sink(); })).catch(() => busyFar.delete(k));
  }
  for (let y = Math.floor(cy - R); y <= cy + R; y++) for (let x = Math.floor(cx - R); x <= cx + R; x++) {
    const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy), k = x + '-' + y;
    if (d < R + 0.2 && !live.has(k) && !busy.has(k) && (failed.get(k) || 0) < 3) want.push([d - (index.cells[k] ? 1.5 : 0), k, x, y]);
  }
  want.sort((a, b) => a[0] - b[0]);
  for (const [k, c] of live) if (Math.hypot(c.x + 0.5 - cx, c.y + 0.5 - cy) > R + 1.6) { drop(k); sink(); touch(); }
  for (const [, k, x, y] of want.slice(0, Math.max(0, 4 - busy.size))) {
    busy.add(k); const o = O;
    makeCell(x, y, index.cells[k], o.cm, Math.hypot(x + 0.5 - cx, y + 0.5 - cy) < 1.5 ? 2048 : 1024).then(c => arrive(c, () => {
      busy.delete(k); if (O !== o) return c.dispose();
      c.group.position.set((x - o.x) * o.cm, 0, (y - o.y) * o.cm); live.set(k, c); scene.add(c.group); dropFar(k); sink(); lateShadow = true; stream();
    })).catch(e => { busy.delete(k); failed.set(k, (failed.get(k) || 0) + 1); console.warn(k, e.message); });
  }
  $('load').hidden = !busy.size && !busyFar.size && !busyBlock.size; scene.fog.density = 0.000024 * Math.min(1, 5000 / alt); // clearer air the higher you are
  const low = move === 'walk' || move === 'car' || camera.position.y - ground(camera.position.x, camera.position.z) < 260;
  for (const c of live.values()) if (c.surface(low && Math.hypot(c.x + 0.5 - cx, c.y + 0.5 - cy) < 1.3, touch)) touch();
  for (const c of live.values()) if (c.kit(alt < 1500 && Math.hypot(c.x + 0.5 - cx, c.y + 0.5 - cy) < 1.15)) { touch(); shadow = true; }
  if (move === 'map' && !flight && performance.now() - stirred > 700) for (const c of live.values()) if (!sharpening && c.size < 4096 && alt < 1100 && Math.floor(cx) === c.x && Math.floor(cy) === c.y) finer(c, 4096); // the sharpest picture only when the view rests
  if (!sharpening && !busy.size) for (const c of live.values()) { const d = Math.hypot(c.x + 0.5 - cx, c.y + 0.5 - cy); if (c.size < 2048 && d < 1.5 && alt < 6000) { finer(c, 2048); break; } if (c.size === 4096 && d > 1.2) { finer(c, 2048); break; } }
  lookForWater(alt); plate(cx, cy);
}
// Trees around the camera. A few pieces per frame, so planting never holds up the picture.
const small = matchMedia('(pointer: coarse)').matches; let woodAt = 0, woodMore = false; const woodPos = new THREE.Vector3(1e9, 0, 0);
function plantTrees(now) {
  if (!woodMore && now - woodAt < 250) return; if (!woodMore && woodPos.distanceToSquared(camera.position) < 9 && now - woodAt < 1000) return; woodAt = now; woodPos.copy(camera.position); woodMore = false;
  const p = camera.position, until = performance.now() + (move === 'map' ? 6 : 3), R = small ? 900 : 2000; let changed = false;
  for (const c of [...live.values()].filter(c => c.wood).sort((a, b) => Math.hypot(a.group.position.x + O.cm / 2 - p.x, a.group.position.z + O.cm / 2 - p.z) - Math.hypot(b.group.position.x + O.cm / 2 - p.x, b.group.position.z + O.cm / 2 - p.z))) { const r = c.wood.update(p.x - c.group.position.x, p.y, p.z - c.group.position.z, R, until); if (r && r !== 'wait') changed = true; if (r === 'more' || r === 'wait') woodMore = true; }
  if (changed) { lateShadow = true; touch(); }
}
let lateShadow = false, shadowAt = 0, stirred = 0; const lastCam = new THREE.Vector3(); // shadows of new things may wait a moment, so many arrivals cost one drawing
let shadow = true, lastShadow = new THREE.Vector4();
function light() {
  if (lateShadow && performance.now() - shadowAt > 350) shadow = true; if (shadow) { lateShadow = false; shadowAt = performance.now(); }
  const t = controls.target, d = Math.min(2600, Math.max(160, camera.position.distanceTo(t) * 1.1));
  if (!shadow && Math.hypot(t.x - lastShadow.x, t.z - lastShadow.z) < d * 0.12 && Math.abs(d - lastShadow.w) < d * 0.15) return;
  shadow = false; lastShadow.set(t.x, 0, t.z, d); const y = ground(t.x, t.z), c = sun.shadow.camera;
  sun.target.position.set(t.x, y, t.z); sun.position.copy(sunDir).multiplyScalar(4000).add(sun.target.position);
  Object.assign(c, { left: -d, right: d, top: d, bottom: -d, near: 100, far: 9000 }); c.updateProjectionMatrix();
  { const dot = (2 * d) / sun.shadow.mapSize.x; sun.shadow.normalBias = dot * 1.2; sun.shadow.bias = -(dot * 0.8) / (c.far - c.near); } // both follow the size of one shadow dot, in metres: more would pull shadows away from the walls
  renderer.shadowMap.needsUpdate = true;
}
let dusk = false;
function setDusk(v) {
  dusk = v; night.value = v ? 1 : 0; scene.fog.color.copy(v ? HAZE.dusk : HAZE.day);
  sky.material.uniforms.hi.value.set(v ? '#2b3350' : '#9fb9c8');
  sun.color.set(v ? '#ffa368' : '#fff1da'); sun.intensity = v ? 1.1 : 3.1; hemi.intensity = v ? 0.75 : 1.5; hemi.color.set(v ? '#8f9bc4' : '#e8f0f5');
  sunDir.set(v ? -0.86 : -0.52, v ? 0.2 : 0.72, v ? 0.3 : 0.46).normalize(); shadow = true; touch();
}
setDusk(false);

let flight = null;
/* ---------- Moving around: map, flight, walking, driving ---------- */
const keys = new Set(), MOVES = ['map', 'fly', 'walk', 'car'], stick = { x: 0, y: 0 };
addEventListener('keydown', e => {
  if (/INPUT|TEXTAREA/.test(e.target.tagName) || e.ctrlKey || e.metaKey || e.altKey || $('join').open) return;
  if (mode === 'city' && (e.code === 'Space' || e.code.startsWith('Arrow'))) e.preventDefault();
  if (!e.repeat && mode === 'city') {
    if (/^Digit[1-4]$/.test(e.code)) setMove(MOVES[e.code[5] - 1]);
    if (e.code === 'Escape') { $('card').hidden = true; if (canEdit) mark(scene, null); setMove('map'); }
    if (move === 'car' && e.code === 'KeyR') spawn(P.x, P.z);
    if (move === 'car' && e.code === 'KeyV') { inside = !inside; wake(); }
  }
  keys.add(e.code);
});
addEventListener('keyup', e => keys.delete(e.code)); addEventListener('blur', () => keys.clear());
const cellAt = (x, z) => live.get(Math.floor(x / O.cm + O.x) + '-' + Math.floor(z / O.cm + O.y));
const local = (c, x, z) => [x - (c.x - O.x) * O.cm, z - (c.y - O.y) * O.cm];
const roadAt = (x, z) => { const c = cellAt(x, z); return c ? c.streets.road(...local(c, x, z)) : null; };
// Raised roads (bridges). Returns the one at this height (y = null: any height), or null
function deckAt(x, z, y, slack = 0.4) {
  let best = null;
  for (const c of live.values()) if (c.decks?.length) {
    const [lx, lz] = local(c, x, z);
    for (const d of c.decks) for (let i = 0; i + 1 < d.p.length; i++) {
      const a = d.p[i], b = d.p[i + 1], dx = b[0] - a[0], dz = b[2] - a[2], l = Math.hypot(dx, dz), t = Math.max(0, Math.min(1, ((lx - a[0]) * dx + (lz - a[2]) * dz) / (l * l))), px = a[0] + dx * t, pz = a[2] + dz * t, lat = Math.hypot(lx - px, lz - pz), h = a[1] + (b[1] - a[1]) * t;
      if (lat <= d.hw + slack && (y === null || Math.abs(h - y) < 4) && (!best || lat < best.d)) best = { d: lat, hw: d.hw, h, x: px + x - lx, z: pz + z - lz, dx: dx / l, dz: dz / l };
    }
  }
  return best;
}
const foot = (x, z, y) => { const d = deckAt(x, z, y), g = ground(x, z); return d ? (g > d.h && g - d.h < 3 ? g : d.h) : g; };
// Parapets: nobody falls off where the ground is far below
function hold(y, edge) { const d = deckAt(P.x, P.z, y, 8); if (!d || d.d <= d.hw - edge || d.h - ground(P.x, P.z) < 1.5) return false; const k = (d.hw - edge) / d.d; P.x = d.x + (P.x - d.x) * k; P.z = d.z + (P.z - d.z) * k; return true; }
// Water: nobody walks or drives on it. Bridges, and roads that cross a stream, are dry.
const wetAt = (x, z, y) => { const c = cellAt(x, z); return !!c && c.wet(...local(c, x, z)) && !deckAt(x, z, y); };
function dryLand(x, z) { for (let r = 3; r < 3000; r *= 1.12) for (let n = Math.max(12, Math.min(90, Math.round(r / 3))), i = 0; i < n; i++) { const a = (i / n) * 2 * Math.PI, X = x + Math.cos(a) * r, Z = z + Math.sin(a) * r; if (cellAt(X, Z) && !wetAt(X, Z, null) && !pushAt(X, Z, 0.45)) return [X + Math.cos(a) * 2, Z + Math.sin(a) * 2].every((v, q, l) => q || !wetAt(l[0], l[1], null)) ? [X + Math.cos(a) * 2, Z + Math.sin(a) * 2] : [X, Z]; } return null; }
const pushAt = (x, z, r) => { const c = cellAt(x, z); return c ? c.streets.push(...local(c, x, z), r) : null; };

let move = 'map', yaw = 0, pitch = 0, awake = 0, inside = false, flySpeed = 1, carDist = 7.8;
const P = new THREE.Vector3(), vel = new THREE.Vector3(), car = makeCar(), ride = { v: 0, steer: 0, yaw: 0, cam: 0, lx: 0, ly: 0, y: 0 };
car.group.visible = false; scene.add(car.group);
const beam = new THREE.SpotLight('#ffe9c4', 0, 70, 0.62, 0.7, 1.1); beam.position.set(0, 0.75, -1.9); beam.target.position.set(0, 0, -16); const rig = new THREE.Group(); rig.add(beam, beam.target); scene.add(rig); // the headlight is always there, only dark: a light that comes and goes would rebuild every shader
const wake = () => { awake = performance.now(); touch(); };
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

// Put the car on the nearest road, pointing along it
function spawn(x, z) {
  let best = null; const dk = deckAt(x, z, ride.y, 3) || (ground(x, z) < 0.8 ? deckAt(x, z, null, 60) : null);
  if (dk) { let a = Math.atan2(-dk.dx, -dk.dz); if (Math.cos(a - yaw) < 0) a += Math.PI; ride.yaw = a; P.set(dk.x, dk.h, dk.z); Object.assign(ride, { v: 0, steer: 0, cam: a, lx: 0, ly: 0, y: dk.h }); return wake(); }
  for (const c of live.values()) { const [lx, lz] = local(c, x, z); if (Math.abs(lx - O.cm / 2) > O.cm * 1.5 || Math.abs(lz - O.cm / 2) > O.cm * 1.5) continue; const r = c.streets.road(lx, lz, true); if (r && (!best || r.d < best.d)) best = { ...r, x: r.x + x - lx, z: r.z + z - lz }; }
  if (best) { x = best.x; z = best.z; let a = Math.atan2(-best.dx, -best.dz); if (Math.cos(a - yaw) < 0) a += Math.PI; ride.yaw = a; x += Math.cos(a) * Math.min(1.5, best.hw * 0.4); z -= Math.sin(a) * Math.min(1.5, best.hw * 0.4); } else ride.yaw = yaw;
  P.set(x, ground(x, z), z); Object.assign(ride, { v: 0, steer: 0, cam: ride.yaw, lx: 0, ly: 0, y: P.y }); wake();
}
function setMove(m) {
  if (mode !== 'city' || !O?.mesh) return;
  if (m === move) return;
  if ((m === 'walk' || m === 'car') && move !== 'walk' && move !== 'car') { const t = controls.target; if (wetAt(t.x, t.z, null) && !dryLand(t.x, t.z)) return card(T.moves[m], [T.sea]); }
  const was = move, dir = camera.getWorldDirection(new THREE.Vector3()); move = m; flight = null; vel.set(0, 0, 0); $('card').hidden = true;
  if (was === 'map' || was === 'fly') yaw = Math.atan2(-dir.x, -dir.z); if (was === 'car') yaw = ride.yaw;
  controls.enabled = m === 'map'; car.group.visible = m === 'car'; if (m !== 'car') beam.intensity = 0; $('speed').hidden = m !== 'car'; document.body.dataset.move = m;
  const t = controls.target;
  if (m === 'fly') { P.copy(camera.position); pitch = was === 'map' ? Math.asin(dir.y) : -0.25; if (was !== 'map') P.y += 25; }
  if (m === 'walk') { const high = was === 'car' ? ride.y : -99; P.set(t.x, 0, t.z); if (was === 'car') { P.x += Math.cos(yaw) * 2; P.z -= Math.sin(yaw) * 2; } for (let i = 0; i < 6; i++) { const q = pushAt(P.x, P.z, 0.45); if (!q) break; P.x += q[0]; P.z += q[1]; } if (wetAt(P.x, P.z, was === 'car' ? high : null)) { const q = dryLand(P.x, P.z); if (q) { P.x = q[0]; P.z = q[1]; } } pitch = 0; P.y = foot(P.x, P.z, high); }
  if (m === 'car') spawn(t.x, t.z);
  if (m === 'map') { t.y = ground(t.x, t.z); if (was !== 'fly') camera.position.set(t.x + Math.sin(yaw) * 160, t.y + 130, t.z + Math.cos(yaw) * 160); controls.update(); }
  camera.near = m === 'map' || m === 'fly' ? 1 : 0.3; camera.fov = { map: 50, fly: 60, walk: 68, car: 60 }[m]; camera.updateProjectionMatrix();
  for (const b of $('modes').children) b.setAttribute('aria-pressed', b.dataset.m === m); $('hint').textContent = T.hints[m]; shadow = true; stream(); wake();
}
for (const m of MOVES) { const b = el('button'); b.dataset.m = m; b.setAttribute('aria-pressed', m === 'map'); b.onclick = () => { b.blur(); setMove(m); }; $('modes').append(b); }

let drag = null, moved = 0;
const canvas = renderer.domElement, look = () => mode === 'globe' || move !== 'map';
canvas.addEventListener('contextmenu', e => e.preventDefault());
canvas.addEventListener('pointerdown', e => { drag = [e.clientX, e.clientY]; moved = 0; if (look()) canvas.setPointerCapture(e.pointerId); spin = false; });
canvas.addEventListener('pointermove', e => {
  if (!drag) return; const dx = e.clientX - drag[0], dy = e.clientY - drag[1]; drag = [e.clientX, e.clientY]; moved += Math.abs(dx) + Math.abs(dy);
  if (mode === 'globe') { gyaw += dx * 0.0016 * (gdist - 1); gpitch = Math.max(-1.4, Math.min(1.4, gpitch + dy * 0.0016 * (gdist - 1))); touch(); }
  else if (move === 'car') { ride.lx -= dx * 0.005; ride.ly = Math.max(-0.2, Math.min(1.1, ride.ly + dy * 0.004)); wake(); }
  else if (move !== 'map') { const k = e.pointerType === 'touch' ? 0.0035 : -0.0035; yaw += dx * k; pitch = Math.max(-1.45, Math.min(1.45, pitch + dy * k)); wake(); } // mouse: look where it goes; finger: pull the view
});
canvas.addEventListener('pointerup', e => { if (drag && moved < 6 && e.button === 0) click(e); drag = null; });
canvas.addEventListener('pointercancel', () => { drag = null; });
canvas.addEventListener('wheel', e => {
  if (mode === 'globe') { e.preventDefault(); gdist = Math.max(1.6, Math.min(5.5, gdist * (1 + e.deltaY * 0.0007))); spin = false; touch(); }
  else if (move === 'fly') { e.preventDefault(); flySpeed = Math.max(0.2, Math.min(6, flySpeed * (1 - e.deltaY * 0.001))); }
  else if (move === 'car') { e.preventDefault(); carDist = Math.max(4.5, Math.min(18, carDist * (1 + e.deltaY * 0.0008))); wake(); }
}, { passive: false });
{ // Thumb stick for touch screens
  const s = $('stick'), knob = s.firstElementChild; let id = null;
  const set = e => { const r = s.getBoundingClientRect(), R = r.width / 2; let x = (e.clientX - r.left - R) / R, y = (e.clientY - r.top - R) / R; const l = Math.max(1, Math.hypot(x, y)); stick.x = x / l; stick.y = y / l; knob.style.transform = `translate(${stick.x * R * 0.6}px, ${stick.y * R * 0.6}px)`; };
  s.addEventListener('pointerdown', e => { id = e.pointerId; s.setPointerCapture(id); set(e); }); s.addEventListener('pointermove', e => { if (e.pointerId === id) set(e); });
  for (const n of ['pointerup', 'pointercancel']) s.addEventListener(n, () => { id = null; stick.x = stick.y = 0; knob.style.transform = ''; });
}
const on = (...c) => (c.some(k => keys.has(k)) ? 1 : 0);
function steer(dt) {
  const f = Math.max(-1, Math.min(1, on('KeyW', 'ArrowUp') - on('KeyS', 'ArrowDown') - stick.y)), s = Math.max(-1, Math.min(1, on('KeyD', 'ArrowRight') - on('KeyA', 'ArrowLeft') + stick.x)), turn = on('KeyQ') - on('KeyE'), run = on('ShiftLeft', 'ShiftRight');
  if (move === 'fly') return fly(dt, f, s, run); if (move === 'walk') return stroll(dt, f, s, turn, run); if (move === 'car') return drive(dt, f, s);
  if (f || s) {
    const d = controls.target.clone().sub(camera.position), a = Math.hypot(d.x, d.z) || 1, v = Math.max(25, d.length() * 0.7) * (run ? 3 : 1) * dt, m = new THREE.Vector3((d.x / a) * f - (d.z / a) * s, 0, (d.z / a) * f + (d.x / a) * s).multiplyScalar(v);
    camera.position.add(m); controls.target.add(m); touch();
  }
  if (turn) { const d = camera.position.clone().sub(controls.target).applyAxisAngle(new THREE.Vector3(0, 1, 0), turn * dt); camera.position.copy(controls.target).add(d); touch(); }
  controls.update();
  const gy = ground(controls.target.x, controls.target.z), dy = (gy - controls.target.y) * 0.15; if (Math.abs(dy) > 0.02) { controls.target.y += dy; camera.position.y += dy; touch(); }
  const min = ground(camera.position.x, camera.position.z) + 3; if (camera.position.y < min) { camera.position.y = min; touch(); }
}
function fly(dt, f, s, run) {
  const cp = Math.cos(pitch), F = new THREE.Vector3(-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp), h = Math.max(4, P.y - ground(P.x, P.z)), up = on('KeyE', 'Space') - on('KeyQ', 'KeyC');
  const want = F.clone().multiplyScalar(f).add(new THREE.Vector3(Math.cos(yaw) * s, up * 0.8, -Math.sin(yaw) * s)).multiplyScalar(Math.min(900, 14 + h * 0.55) * flySpeed * (run ? 3.5 : 1));
  vel.lerp(want, 1 - Math.exp(-dt * 5)); P.addScaledVector(vel, dt); P.y = Math.max(ground(P.x, P.z) + 1.6, Math.min(12000, P.y));
  if (vel.lengthSq() > 0.01) wake(); camera.position.copy(P); camera.rotation.set(pitch, yaw, 0, 'YXZ');
  const ahead = Math.min(1500, h * (pitch < -0.1 ? Math.min(3, 1 / Math.tan(-pitch)) : 3)), tx = P.x - Math.sin(yaw) * ahead, tz = P.z - Math.cos(yaw) * ahead; controls.target.set(tx, ground(tx, tz), tz);
}
function stroll(dt, f, s, turn, run) {
  if (turn) { yaw += turn * dt * 1.6; wake(); }
  const l = Math.max(1, Math.hypot(f, s)), v = (run ? 9 : 3.2) / l; vel.lerp(new THREE.Vector3((-Math.sin(yaw) * f + Math.cos(yaw) * s) * v, 0, (-Math.cos(yaw) * f - Math.sin(yaw) * s) * v), 1 - Math.exp(-dt * 10));
  const px = P.x, pz = P.z; P.x += vel.x * dt; P.z += vel.z * dt; hold(P.y, 0.7); const q = deckAt(P.x, P.z, P.y) ? null : pushAt(P.x, P.z, 0.45); if (q) { P.x += q[0]; P.z += q[1]; }
  if (wetAt(P.x, P.z, P.y)) { // stop at the shore, or slide along it
    const mx = P.x - px, mz = P.z - pz, free = [0.35, -0.35, 0.7, -0.7, 1.1, -1.1, 1.45, -1.45].map(a => [px + (mx * Math.cos(a) - mz * Math.sin(a)) * Math.cos(a), pz + (mx * Math.sin(a) + mz * Math.cos(a)) * Math.cos(a)]).find(q => !wetAt(q[0], q[1], P.y) && !pushAt(q[0], q[1], 0.45));
    if (free) { P.x = free[0]; P.z = free[1]; } else if (!wetAt(px, pz, P.y)) { P.x = px; P.z = pz; vel.set(0, 0, 0); } else { const d = dryLand(px, pz); if (d) { P.x = d[0]; P.z = d[1]; } }
  }
  if (vel.lengthSq() > 0.001) wake(); P.y += (foot(P.x, P.z, P.y) - P.y) * Math.min(1, dt * 12); camera.position.set(P.x, P.y + 1.8, P.z); camera.rotation.set(pitch, yaw, 0, 'YXZ'); controls.target.copy(P);
}
function drive(dt, f, s) {
  const r = ride, dk = deckAt(P.x, P.z, r.y), road = dk || roadAt(P.x, P.z), onRoad = road && road.d < road.hw + 1.2, top = onRoad ? 38 : 11, brake = on('Space');
  if (f > 0) r.v += (r.v < 0 ? 14 : 7.5 * Math.max(0, 1 - r.v / top)) * f * dt; else if (f < 0) r.v = r.v > 0.4 ? r.v + 13 * f * dt : Math.max(-7, r.v + 4.5 * f * dt); else r.v -= Math.sign(r.v) * Math.min(Math.abs(r.v), (0.7 + Math.abs(r.v) * 0.22) * dt);
  if (brake) r.v -= Math.sign(r.v) * Math.min(Math.abs(r.v), 17 * dt); if (r.v > top) r.v -= (r.v - top) * 1.8 * dt;
  const lim = 0.62 / (1 + (Math.abs(r.v) / 9) ** 1.7); r.steer += (s * lim - r.steer) * Math.min(1, dt * 7);
  const px = P.x, pz = P.z, pyaw = r.yaw; r.yaw -= (r.v / 2.47) * Math.tan(r.steer) * dt; const fx = -Math.sin(r.yaw), fz = -Math.cos(r.yaw); P.x += fx * r.v * dt; P.z += fz * r.v * dt; if (hold(r.y, 1.25)) r.v *= Math.exp(-dt * 0.8);
  if (!road || road.d > road.hw) for (const o of [1.15, -1.15]) { // open data sometimes puts a building across a street, so the road itself is always free
    const q = pushAt(P.x + fx * o, P.z + fz * o, 0.95); if (!q) continue; const l = Math.hypot(...q) || 1; P.x += q[0]; P.z += q[1]; r.v *= 1 - 0.85 * Math.abs((q[0] * fx + q[1] * fz) / l);
  }
  { // The shore stops a car like a kerb; reversing always works. The end that leads decides.
    const o = r.v < 0 ? -1.7 : 1.7, a = -Math.sin(r.yaw) * o, b = -Math.cos(r.yaw) * o;
    if (wetAt(P.x + a, P.z + b, r.y) || wetAt(P.x, P.z, r.y)) { if (wetAt(px, pz, r.y)) { spawn(px, pz); if (wetAt(P.x, P.z, r.y)) { const d = dryLand(px, pz); if (d) P.set(d[0], ground(d[0], d[1]), d[1]); } } else { P.x = px; P.z = pz; r.yaw = pyaw; r.v = 0; } }
  }
  const lift = dk ? 0.02 : onRoad ? 0.13 : 0.02, G = (a, b) => foot(P.x + fx * a - fz * b, P.z + fz * a + fx * b, r.y), hf = G(1.25, 0), hb = G(-1.25, 0), hr = G(0, 0.8), hl = G(0, -0.8);
  P.y = (hf + hb) / 2 + lift; r.y += (P.y - r.y) * Math.min(1, dt * 14); const g = car.group;
  g.position.set(P.x, r.y, P.z); g.rotation.set(Math.atan2(hf - hb, 2.5), r.yaw, Math.atan2(hr - hl, 1.6)); rig.position.copy(g.position); rig.rotation.copy(g.rotation); car.body.rotation.z = r.steer * Math.min(1, Math.abs(r.v) / 12) * 0.09; car.body.rotation.x = (f < 0 && r.v > 1) || brake ? -0.012 * Math.min(1, r.v / 8) : 0.008 * Math.max(0, f);
  for (const w of car.wheels) { w.roll.rotation.x -= (r.v * dt) / 0.32; if (w.front) w.turn.rotation.y = -r.steer; }
  car.tail.emissiveIntensity = (f < 0 && r.v > 0.4) || brake ? 2.4 : dusk ? 0.8 : 0.15; car.lamp.emissiveIntensity = dusk ? 3 : 0.25; beam.intensity = dusk ? 140 : 0;
  if (!drag && Math.abs(r.v) > 1.5) { const e = Math.exp(-dt * 1.6); r.lx *= e; r.ly *= e; }
  r.cam += wrap(r.yaw - r.cam) * (1 - Math.exp(-dt * 4.5)); const cy = r.cam + r.lx; g.visible = !inside;
  if (inside) { camera.position.set(P.x + fx * 0.1, r.y + 1.28, P.z + fz * 0.1); camera.rotation.set(g.rotation.x * 0.8 - r.ly * 0.5, r.yaw + r.lx, 0, 'YXZ'); }
  else { const D = carDist + Math.abs(r.v) * 0.07, up = 0.34 + r.ly, x = P.x + Math.sin(cy) * Math.cos(up) * D, z = P.z + Math.cos(cy) * Math.cos(up) * D; camera.position.set(x, Math.max(r.y + 1 + Math.sin(up) * D, ground(x, z) + 0.7), z); camera.lookAt(P.x + fx * 1.5, r.y + 1.25, P.z + fz * 1.5); }
  const fov = 60 + Math.min(14, Math.abs(r.v) * 0.4); if (Math.abs(fov - camera.fov) > 0.1) { camera.fov = fov; camera.updateProjectionMatrix(); }
  $('speed').firstElementChild.textContent = Math.round(Math.abs(r.v) * 3.6); controls.target.copy(P); if (Math.abs(r.v) > 0.02 || f || s || drag) wake();
}

let token = 0;
async function go(lat, lon, o = {}) {
  const my = ++token; $('fade').classList.add('on'); $('card').hidden = true; setMove('map'); await new Promise(r => setTimeout(r, mode === 'globe' ? 420 : 200));
  if (!O || Math.hypot(lon2x(lon) - O.x, lat2y(lat) - O.y) > 8) { if (!(await setOrigin(lat, lon))) return; }
  if (my !== token) return;
  mode = 'city'; document.body.dataset.mode = 'city'; controls.enabled = true;
  const t = world(lat, lon); t.y = ground(t.x, t.z); const D = o.dist || 1150, a = ((o.dir ?? 200) * Math.PI) / 180, el2 = ((o.tilt ?? 38) * Math.PI) / 180;
  const end = new THREE.Vector3(Math.sin(a) * Math.cos(el2), Math.sin(el2), -Math.cos(a) * Math.cos(el2)).multiplyScalar(D).add(t), start = end.clone().sub(t).multiplyScalar(o.still ? 1 : 2.6).add(t); start.y += o.still ? 0 : D;
  controls.target.copy(t); camera.position.copy(start); controls.update(); flight = o.still ? null : { start, end, t0: performance.now() }; shadow = true; touch(); stream(); $('fade').classList.remove('on');
}
function home() { ++token; setMove('map'); mode = 'globe'; document.body.dataset.mode = 'globe'; controls.enabled = false; $('card').hidden = true; history.replaceState(null, '', location.pathname + location.search); touch(); }

/* ---------- Clicking ---------- */
const ray = new THREE.Raycaster();
function click(e) {
  const m = new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2);
  if (mode === 'globe') {
    ray.setFromCamera(m, gcam); let best = null, bd = 26;
    for (const p of pins) { const w = p.children[1].getWorldPosition(new THREE.Vector3()); if (w.clone().normalize().dot(gcam.position.clone().sub(w).normalize()) < 0) continue; const s = w.project(gcam), d = Math.hypot(((s.x + 1) / 2) * innerWidth - e.clientX, ((1 - s.y) / 2) * innerHeight - e.clientY); if (d < bd) { bd = d; best = p.userData.p; } }
    if (best) return go(best.lat, best.lon);
    const hit = ray.intersectObject(ball.getObjectByName('earth'))[0]; if (!hit) { $('card').hidden = true; return; }
    const q = ball.worldToLocal(hit.point.clone()).normalize(), lat = (Math.asin(q.y) * 180) / Math.PI, lon = (Math.atan2(q.x, q.z) * 180) / Math.PI;
    if (Math.abs(lat) > 84) return;
    const b = el('button', 'solid', T.land); b.onclick = () => go(lat, lon, { dist: 2500 });
    return card(`${lat.toFixed(2)}, ${lon.toFixed(2)}`, [T.landNote], [b]);
  }
  ray.setFromCamera(m, camera); ray.far = 20000;
  const hit = ray.intersectObjects([...live.values()].flatMap(c => (c.mesh ? [c.mesh, c.ground] : [c.ground])))[0]; if (!hit) { $('card').hidden = true; return; }
  const c = [...live.values()].find(c => c.mesh === hit.object); if (!c || c.cell.grey) { $('card').hidden = true; return; }
  const it = c.pick(hit.faceIndex); if (it == null) return;
  if (typeof it === 'object') { card(it.name, [it.note, T.cert[it.certainty], T.by(c.details.by), it.sources.map(s => s.name).join(', ')].filter(Boolean)); return; }
  const b = c.cell.b[it], name = b[7] >= 0 ? c.cell.names[b[7]] : T.kinds[b[3]], h = (b[1] / 10).toLocaleString(lang === 'tr' ? 'tr-TR' : 'en-GB', { maximumFractionDigits: 1 });
  const lines = [T.height(h, b[2]), T.by(c.cell.by)]; if (b[3] === 1 || b[3] === 2) lines.push(T.symbolic); else if (b[3] === 0) lines.push(T.trim);
  let link = null; if (b[0]) { link = el('a', '', T.osm); link.href = `https://www.openstreetmap.org/${{ w: 'way', r: 'relation', n: 'node' }[b[0][0]]}/${b[0].slice(1)}`; link.target = '_blank'; link.rel = 'noopener'; }
  card(name, canEdit ? [] : lines, [...(link ? [link] : []), ...(canEdit ? [panel(c, it, (id, info) => redraw(id, info, it))] : [])]); if (canEdit) mark(scene, c, b, O.cm);
}
// Draws one cell again after a correction and puts it in place of the old one
function redraw(id, info, i) {
  Object.assign(index.cells[id], info); const o = O, [x, y] = id.split('-').map(Number);
  return makeCell(x, y, index.cells[id], o.cm, 2048).then(c => new Promise(yes => arrive(c, () => { if (O !== o) { c.dispose(); return yes(c.cell); } if (live.has(id)) drop(id); c.group.position.set((x - o.x) * o.cm, 0, (y - o.y) * o.cm); live.set(id, c); scene.add(c.group); sink(); lateShadow = true; mark(scene, c, c.cell.b[i], o.cm); stream(); yes(c.cell); })));
}
function card(title, lines, extra = []) { const c = $('card'); if (canEdit) mark(scene, null); c.replaceChildren(el('h2', '', title), ...lines.map(l => el('p', '', l)), ...extra); c.hidden = false; }

/* ---------- Opening screen: cities that unfold ---------- */
// With a mouse a city opens when pointed at, and stays open until the pointer has left the menu: nothing above the pointer
// ever closes, so the button under it never jumps away. Touch and keyboard open one city at a time.
let foldLater = 0;
function cityMenu() {
  const left = new Set(places.filter(p => !HIDDEN.includes(p.name))), take = name => { const p = [...left].find(p => p.name === name); if (p) left.delete(p); return p; };
  const groups = CITIES.map(c => {
    const centre = c.centre && take(c.centre), own = c.places.map(take).filter(Boolean);
    return { name: c.name, items: [...(c.sights || []).map(s => ({ name: s[lang], sight: true, to: s.at })), ...(centre ? [{ name: `${c.name} ${T.centre}`, to: [centre.lat, centre.lon] }] : []), ...own.map(p => ({ name: p.name, to: [p.lat, p.lon] }))] };
  });
  if (left.size) groups.push({ name: T.others, items: [...left].map(p => ({ name: p.name, title: p.by.join(', '), to: [p.lat, p.lon] })) });
  const box = $('cities'), open = (g, on) => { g.classList.toggle('open', on); g.firstChild.setAttribute('aria-expanded', on); g.lastChild.inert = !on; };
  box.replaceChildren(...groups.filter(g => g.items.length).map((g, i) => {
    const d = el('div', 'city'), head = el('button', 'solid'), fold = el('div', 'fold'), row = el('div'); head.type = 'button'; fold.id = 'city' + i; head.setAttribute('aria-controls', fold.id); head.append(el('b', '', g.name), el('span', '', T.spots(g.items.length)));
    for (const p of g.items) { const b = el('button', p.sight ? 'sight' : '', p.name); b.type = 'button'; if (p.title) b.title = p.title; const [lat, lon, dist, dir, tilt] = p.to; b.onclick = () => go(lat, lon, dist ? { dist, dir, tilt } : {}); row.append(b); }
    fold.append(row); d.append(head, fold); let soon = 0, kind = '';
    head.onpointerdown = e => { kind = e.pointerType; };
    head.onclick = () => { const on = kind === 'mouse' || !d.classList.contains('open'); kind = ''; clearTimeout(soon); for (const o of box.children) if (o !== d && on) open(o, false); open(d, on); };
    head.onpointerenter = e => { if (e.pointerType === 'mouse') soon = setTimeout(() => { open(d, true); box.last = d; }, 90); }; head.onpointerleave = () => clearTimeout(soon);
    open(d, false); return d;
  }));
  box.onpointerenter = () => clearTimeout(foldLater);
  box.onpointerleave = e => { if (e.pointerType === 'mouse') foldLater = setTimeout(() => { for (const o of box.children) if (o !== box.last) open(o, false); }, 500); };
}

/* ---------- Plate, places, contribute ---------- */
let plateKey = '';
function plate(cx, cy) {
  const k = Math.floor(cx) + '-' + Math.floor(cy), i = index.cells[k]; if (k + lang === plateKey) return; plateKey = k + lang;
  const p = $('plate'); p.classList.toggle('done', !!i); const b = el('button', i ? '' : 'solid', i ? T.more : T.colour); b.onclick = () => contribute();
  const who = i?.link ? el('a', '', i.by) : el('span', '', i?.by); if (i?.link) { who.href = i.link; who.target = '_blank'; who.rel = 'noopener nofollow'; }
  const line = el('p'); if (i) line.append(T.colouredBy + ' ', who, ' · ' + new Date(i.added).toLocaleDateString(lang === 'tr' ? 'tr-TR' : 'en-GB')); else line.textContent = T.stillGrey;
  p.replaceChildren(el('h2', '', i ? i.place : T.greyTitle), line, b);
}
function contribute() {
  const [lat, lon] = mode === 'city' ? where(controls.target) : [null, null], k = lat == null ? null : Math.floor(lon2x(lon)) + '-' + Math.floor(lat2y(lat)), done = k && index.cells[k];
  $('ask').textContent = T.prompt(REPO, lat == null || done ? null : `${lat.toFixed(4)}, ${lon.toFixed(4)}`, k); $('locked').hidden = !done; $('join').showModal();
}
$('repo').textContent = REPO.replace('https://', '');
$('copyrepo').onclick = async () => { await navigator.clipboard.writeText(REPO); $('copyrepo').textContent = T.copied; setTimeout(() => ($('copyrepo').textContent = T.copyShort), 1600); };
$('copy').onclick = async () => { await navigator.clipboard.writeText($('ask').textContent); $('copy').textContent = T.copied; setTimeout(() => ($('copy').textContent = T.copy), 1600); };
function draw() {
  document.documentElement.lang = lang; for (const e of document.querySelectorAll('[data-t]')) e.textContent = T[e.dataset.t]; for (const e of document.querySelectorAll('[data-l]')) { e.setAttribute('aria-label', T[e.dataset.l]); e.title = T[e.dataset.l]; }
  $('q').placeholder = T.search; $('hint').textContent = T.hints[move]; for (const b of $('modes').children) b.textContent = T.moves[b.dataset.m]; $('count').textContent = T.count(nf(places.length), nf(Object.keys(index.cells).length), nf(places.reduce((s, p) => s + p.buildings, 0)));
  cityMenu(); $('list').replaceChildren(...places.map(p => { const b = el('button'); b.append(el('strong', '', p.name), el('span', '', `${p.by.join(', ')} · ${nf(p.buildings)} ${T.buildings}`)); b.onclick = () => { $('list').parentElement.removeAttribute('open'); go(p.lat, p.lon); }; const li = el('li'); li.append(b); return li; }));
  $('lang').textContent = lang === 'tr' ? 'EN' : 'TR'; plateKey = '';
}
$('lang').onclick = () => { setLang(lang === 'tr' ? 'en' : 'tr'); draw(); stream(); };
$('home').onclick = home; $('join2').onclick = contribute; $('dusk').onclick = () => { $('dusk').blur(); setDusk(!dusk); $('dusk').setAttribute('aria-pressed', dusk); };
$('find').onsubmit = async e => {
  e.preventDefault(); const q = $('q').value.trim(); if (!q) return; const mine = places.filter(p => p.name.toLocaleLowerCase('tr') === q.toLocaleLowerCase('tr')).sort((a, b) => b.buildings - a.buildings)[0]; $('q').blur();
  if (mine) return go(mine.lat, mine.lon);
  try {
    const j = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&accept-language=${lang}&q=${encodeURIComponent(q)}`).then(r => r.json());
    if (!j[0]) return card(q, [T.notFound]); go(+j[0].lat, +j[0].lon);
  } catch { card(q, [T.searchDown]); }
};
draw();

/* ---------- Loop ---------- */
function size() { const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); for (const c of [camera, gcam]) { c.aspect = w / h; c.updateProjectionMatrix(); } touch(); }
addEventListener('resize', size); size(); setInterval(stream, 400);
setInterval(() => {
  if (mode !== 'city' || move !== 'map' || flight || !O) return; const d = camera.position.clone().sub(controls.target), r = d.length(), [lat, lon] = where(controls.target);
  const h = `#${lat.toFixed(5)},${lon.toFixed(5)},${Math.round(r)},${Math.round(((Math.atan2(d.x, -d.z) * 180) / Math.PI + 360) % 360)},${Math.round((Math.asin(d.y / r) * 180) / Math.PI)}`; if (h !== location.hash) history.replaceState(null, '', h);
}, 900);
function fromHash() { const m = location.hash.slice(1).split(',').map(Number); if (m.length >= 2 && m.every(isFinite) && Math.abs(m[0]) < 84) { go(m[0], m[1], { dist: Math.min(160000, Math.max(15, m[2] || 1150)), dir: m[3] ?? 200, tilt: m[4] ?? 38, still: true }); return true; } }
addEventListener('hashchange', fromHash); if (!fromHash()) document.body.dataset.mode = 'globe';
let last = performance.now();
renderer.setAnimationLoop(now => {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (mode === 'globe') {
    if (spin && !matchMedia('(prefers-reduced-motion: reduce)').matches) { gyaw += dt * 0.05; dirty = true; } if (!dirty) return; dirty = false;
    ball.rotation.set(gpitch, 0, 0); ball.children.forEach(() => 0); ball.quaternion.setFromEuler(new THREE.Euler(gpitch, gyaw, 0, 'XYZ'));
    const wide = innerWidth > 820; gcam.position.set(0, 0, gdist); gcam.setViewOffset(innerWidth, innerHeight, wide ? -innerWidth * 0.17 : 0, wide ? 0 : -innerHeight * 0.16, innerWidth, innerHeight); renderer.render(globe, gcam); return;
  }
  if (!O?.mesh) return;
  if (flight) { const k = Math.min(1, (now - flight.t0) / 2600), e = 1 - (1 - k) ** 3; camera.position.lerpVectors(flight.start, flight.end, e); dirty = true; if (k >= 1 || drag || keys.size) flight = null; }
  steer(dt); plantTrees(now); admit(); if (lastCam.distanceToSquared(camera.position) > 0.01) { lastCam.copy(camera.position); stirred = now; } if (lateShadow && now - shadowAt > 350) dirty = true; if (now - awake < 900 || (waving && now - waveAt > 32)) dirty = true; if (!dirty) return; dirty = false; sky.position.copy(camera.position); if (covers && O?.mesh) cover();
  { const alt = camera.position.distanceTo(controls.target), near = alt > 3000 ? alt / 300 : move === 'map' || move === 'fly' ? 1 : 0.3, far = Math.max(90000, alt * 5); if (Math.abs(camera.near / near - 1) > 0.05) { camera.near = near; camera.far = far; camera.updateProjectionMatrix(); sky.scale.setScalar(far / 90000); } }
  if (waving || !waveAt) { waveT += Math.min(0.1, (now - (waveAt || now)) / 1000); waveAt = now; moveWater(renderer, waveT); }
  light(); renderer.render(scene, camera);
});
// For the screenshot test
window.__gd = { get ready() { return (mode === 'globe' && !location.hash) || ((live.size > 2 || (O?.mesh && camera.position.distanceTo(controls.target) > 14000)) && !busy.size && !busyFar.size && !busyBlock.size && !O?.moving && !woodMore && !line.length && !sharpening && performance.now() - settled > 700); }, get info() { return { mode, cells: live.size, coloured: [...live.values()].filter(c => !c.cell.grey).length, failed: [...failed], calls: renderer.info.render.calls, tris: renderer.info.render.triangles }; }, setMove, setDusk, touch, keys, P, ride, spawn, camera, ground, world, deckAt, wetAt };
