import * as THREE from 'three';
import { MapControls } from 'three/addons/controls/MapControls.js';
import { lon2x, lat2y, x2lon, y2lat, cellMeters, U } from './geo.js';
import { heightGrid } from './terrain.js';
import { makeCell, night } from './cell.js';
import { T, lang, setLang } from './text.js';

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
const pins = places.map(p => {
  const g = new THREE.Group(), n = v3(p.lat, p.lon);
  const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.0022, 0.0022, 0.07, 6), pinMat); stick.position.y = 0.035;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.013, 16, 12), pinMat); head.position.y = 0.075; g.add(stick, head);
  g.position.copy(n); g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), n); g.userData.p = p; ball.add(g); return g;
});
let gyaw = -(places[0]?.lon ?? 30) * Math.PI / 180 + 0.25, gpitch = 0.55, gdist = 3.9, spin = true;

/* ---------- City ---------- */
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(50, 1, 1, 90000);
const HAZE = { day: new THREE.Color('#dfe3e4'), dusk: new THREE.Color('#6d6f80') };
scene.fog = new THREE.FogExp2(HAZE.day.clone(), 0.000034); scene.background = scene.fog.color;
const sky = new THREE.Mesh(new THREE.SphereGeometry(70000, 32, 16), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { lo: { value: scene.fog.color }, hi: { value: new THREE.Color('#9fb9c8') } },
  vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: 'varying vec3 d; uniform vec3 lo, hi; void main(){ gl_FragColor = vec4(mix(lo, hi, smoothstep(0.02, 0.55, normalize(d).y)), 1.0); \n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n }'
})); sky.frustumCulled = false; scene.add(sky);
const hemi = new THREE.HemisphereLight('#e8f0f5', '#b7ad98', 1.5), sun = new THREE.DirectionalLight('#fff1da', 3.1);
sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.6; scene.add(hemi, sun, sun.target);
const sunDir = new THREE.Vector3();
const controls = new MapControls(camera, renderer.domElement);
Object.assign(controls, { enableDamping: true, dampingFactor: 0.09, maxPolarAngle: 1.52, minDistance: 12, maxDistance: 9000, zoomToCursor: true, enabled: false });
controls.addEventListener('change', touch);

let O = null; // origin: { x, y (cells), cm, far }
const live = new Map(), busy = new Set(), failed = new Map();
const world = (lat, lon) => new THREE.Vector3((lon2x(lon) - O.x) * O.cm, 0, (lat2y(lat) - O.y) * O.cm);
const where = p => [y2lat(p.z / O.cm + O.y), x2lon(p.x / O.cm + O.x)];
const ground = (x, z) => { const cx = x / O.cm + O.x, cy = z / O.cm + O.y, c = live.get(Math.floor(cx) + '-' + Math.floor(cy)); return c ? c.H((cx % 1) * O.cm, (cy % 1) * O.cm) : O.far ? O.far.at(cx, cy) : 0; };

function drop(k) { const c = live.get(k); if (c) { scene.remove(c.group); c.dispose(); live.delete(k); } }
async function setOrigin(lat, lon) {
  for (const k of [...live.keys()]) drop(k);
  if (O?.mesh) { scene.remove(O.mesh); O.mesh.geometry.dispose(); }
  failed.clear();
  const o = (O = { x: Math.floor(lon2x(lon)), y: Math.floor(lat2y(lat)), cm: cellMeters(lat), id: Math.random() });
  // Distant land, about 60 km around, so there is always a horizon
  const S = 200, W = 64, x0 = o.x - W / 2, y0 = o.y - W / 2, g = await heightGrid(x0, y0, W, S, 10);
  if (O !== o) return false;
  const geo = new THREE.PlaneGeometry(W * o.cm, W * o.cm, S, S); geo.rotateX(-Math.PI / 2); geo.translate((x0 + W / 2 - o.x) * o.cm, 0, (y0 + W / 2 - o.y) * o.cm);
  const p = geo.attributes.position, col = new Float32Array(p.count * 3), land = new THREE.Color('#dcdcda'), sea = new THREE.Color('#bcc5ca');
  for (let i = 0; i < p.count; i++) { const h = g.g[i], c = h < 0.6 ? sea : land; p.setY(i, h); col.set([c.r, c.g, c.b], i * 3); }
  geo.computeVertexNormals(); geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  o.farGeo = g; o.mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, polygonOffset: true, polygonOffsetFactor: 4, polygonOffsetUnits: 8 }));
  o.far = { at: (cx, cy) => g.height((cx - x0) / W, (cy - y0) / W) }; scene.add(o.mesh); sink(); return true;
}
// Push the coarse land below the detailed cells
function sink() {
  const p = O.mesh.geometry.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const cx = p.getX(i) / O.cm + O.x, cy = p.getZ(i) / O.cm + O.y; let near = false;
    for (const c of live.values()) if (cx > c.x - 0.4 && cx < c.x + 1.4 && cy > c.y - 0.4 && cy < c.y + 1.4) { near = true; break; }
    p.setY(i, O.farGeo.g[i] - (near ? 70 : 2));
  }
  p.needsUpdate = true;
}
function stream() {
  if (mode !== 'city' || !O?.mesh) return;
  const t = controls.target, cx = t.x / O.cm + O.x, cy = t.z / O.cm + O.y, alt = camera.position.distanceTo(t), R = alt > 3500 ? 3.6 : 2.6, want = [];
  for (let y = Math.floor(cy - R); y <= cy + R; y++) for (let x = Math.floor(cx - R); x <= cx + R; x++) {
    const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy), k = x + '-' + y;
    if (d < R + 0.2 && !live.has(k) && !busy.has(k) && (failed.get(k) || 0) < 3) want.push([d - (index.cells[k] ? 1.5 : 0), k, x, y]);
  }
  want.sort((a, b) => a[0] - b[0]);
  for (const [k, c] of live) if (Math.hypot(c.x + 0.5 - cx, c.y + 0.5 - cy) > R + 1.6) { drop(k); touch(); }
  for (const [, k, x, y] of want.slice(0, Math.max(0, 4 - busy.size))) {
    busy.add(k); const o = O;
    makeCell(x, y, index.cells[k], o.cm).then(c => {
      busy.delete(k); if (O !== o) return c.dispose();
      c.group.position.set((x - o.x) * o.cm, 0, (y - o.y) * o.cm); live.set(k, c); scene.add(c.group); sink(); shadow = true; touch(); stream();
    }).catch(e => { busy.delete(k); failed.set(k, (failed.get(k) || 0) + 1); console.warn(k, e.message); });
  }
  $('load').hidden = !busy.size;
  for (const c of live.values()) if (c.sharpen(alt < 1100 && Math.floor(cx) === c.x && Math.floor(cy) === c.y)) touch();
  plate(cx, cy);
}
let shadow = true, lastShadow = new THREE.Vector4();
function light() {
  const t = controls.target, d = Math.min(2600, Math.max(160, camera.position.distanceTo(t) * 1.1));
  if (!shadow && Math.hypot(t.x - lastShadow.x, t.z - lastShadow.z) < d * 0.12 && Math.abs(d - lastShadow.w) < d * 0.15) return;
  shadow = false; lastShadow.set(t.x, 0, t.z, d); const y = ground(t.x, t.z), c = sun.shadow.camera;
  sun.target.position.set(t.x, y, t.z); sun.position.copy(sunDir).multiplyScalar(4000).add(sun.target.position);
  Object.assign(c, { left: -d, right: d, top: d, bottom: -d, near: 100, far: 9000 }); c.updateProjectionMatrix();
  sun.shadow.normalBias = d / 900; renderer.shadowMap.needsUpdate = true;
}
let dusk = false;
function setDusk(v) {
  dusk = v; night.value = v ? 1 : 0; scene.fog.color.copy(v ? HAZE.dusk : HAZE.day);
  sky.material.uniforms.hi.value.set(v ? '#2b3350' : '#9fb9c8');
  sun.color.set(v ? '#ffa368' : '#fff1da'); sun.intensity = v ? 1.1 : 3.1; hemi.intensity = v ? 0.75 : 1.5; hemi.color.set(v ? '#8f9bc4' : '#e8f0f5');
  sunDir.set(v ? -0.86 : -0.52, v ? 0.2 : 0.72, v ? 0.3 : 0.46).normalize(); shadow = true; touch();
}
setDusk(false);

/* ---------- Moving around ---------- */
const keys = new Set();
addEventListener('keydown', e => { if (/INPUT|TEXTAREA/.test(e.target.tagName) || e.ctrlKey || e.metaKey) return; keys.add(e.code); if (e.code === 'Escape') { $('card').hidden = true; if (walk) setWalk(false); } });
addEventListener('keyup', e => keys.delete(e.code)); addEventListener('blur', () => keys.clear());
let walk = false, yaw = 0, pitch = 0;
function setWalk(v) {
  if (v === walk) return; walk = v; controls.enabled = !v; $('walk').setAttribute('aria-pressed', v); $('hint').textContent = v ? T.hintWalk : T.hintFly;
  if (v) { const d = controls.target.clone().sub(camera.position); yaw = Math.atan2(-d.x, -d.z); pitch = 0; camera.position.set(controls.target.x, 0, controls.target.z); camera.near = 0.3; }
  else { const t = camera.position.clone(); t.y = ground(t.x, t.z); controls.target.copy(t); camera.position.set(t.x + Math.sin(yaw) * 160, t.y + 130, t.z + Math.cos(yaw) * 160); camera.near = 1; controls.update(); }
  camera.fov = v ? 68 : 50; camera.updateProjectionMatrix(); touch();
}
let drag = null, moved = 0;
const canvas = renderer.domElement;
canvas.addEventListener('pointerdown', e => { drag = [e.clientX, e.clientY]; moved = 0; if (mode === 'globe' || walk) canvas.setPointerCapture(e.pointerId); spin = false; });
canvas.addEventListener('pointermove', e => {
  if (!drag) return; const dx = e.clientX - drag[0], dy = e.clientY - drag[1]; drag = [e.clientX, e.clientY]; moved += Math.abs(dx) + Math.abs(dy);
  if (mode === 'globe') { gyaw += dx * 0.0016 * (gdist - 1); gpitch = Math.max(-1.4, Math.min(1.4, gpitch + dy * 0.0016 * (gdist - 1))); touch(); }
  else if (walk) { yaw += dx * 0.0035; pitch = Math.max(-1.2, Math.min(1.2, pitch + dy * 0.0035)); touch(); }
});
canvas.addEventListener('pointerup', e => { if (drag && moved < 6) click(e); drag = null; });
canvas.addEventListener('pointercancel', () => { drag = null; });
canvas.addEventListener('wheel', e => { if (mode === 'globe') { e.preventDefault(); gdist = Math.max(1.6, Math.min(5.5, gdist * (1 + e.deltaY * 0.0007))); spin = false; touch(); } }, { passive: false });
function steer(dt) {
  const f = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0), s = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
  const turn = (keys.has('KeyQ') ? 1 : 0) - (keys.has('KeyE') ? 1 : 0), fast = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 3 : 1;
  if (walk) {
    if (turn) yaw += turn * dt * 1.4;
    const v = 5 * fast * dt; camera.position.x += (-Math.sin(yaw) * f + Math.cos(yaw) * s) * v; camera.position.z += (-Math.cos(yaw) * f - Math.sin(yaw) * s) * v;
    camera.position.y = ground(camera.position.x, camera.position.z) + 1.7; camera.rotation.set(pitch, yaw, 0, 'YXZ');
    controls.target.set(camera.position.x, camera.position.y, camera.position.z); if (f || s || turn) touch(); return;
  }
  if (f || s) {
    const d = controls.target.clone().sub(camera.position), a = Math.hypot(d.x, d.z) || 1, v = Math.max(25, d.length() * 0.7) * fast * dt, m = new THREE.Vector3((d.x / a) * f - (d.z / a) * s, 0, (d.z / a) * f + (d.x / a) * s).multiplyScalar(v);
    camera.position.add(m); controls.target.add(m); touch();
  }
  if (turn) { const d = camera.position.clone().sub(controls.target).applyAxisAngle(new THREE.Vector3(0, 1, 0), turn * dt); camera.position.copy(controls.target).add(d); touch(); }
  controls.update();
  const gy = ground(controls.target.x, controls.target.z), dy = (gy - controls.target.y) * 0.15; if (Math.abs(dy) > 0.02) { controls.target.y += dy; camera.position.y += dy; touch(); }
  const min = ground(camera.position.x, camera.position.z) + 3; if (camera.position.y < min) { camera.position.y = min; touch(); }
}

let flight = null, token = 0;
async function go(lat, lon, o = {}) {
  const my = ++token; $('fade').classList.add('on'); $('card').hidden = true; if (walk) setWalk(false); await new Promise(r => setTimeout(r, mode === 'globe' ? 420 : 200));
  if (!O || Math.hypot(lon2x(lon) - O.x, lat2y(lat) - O.y) > 8) { if (!(await setOrigin(lat, lon))) return; }
  if (my !== token) return;
  mode = 'city'; document.body.dataset.mode = 'city'; controls.enabled = true;
  const t = world(lat, lon); t.y = ground(t.x, t.z); const D = o.dist || 1150, a = ((o.dir ?? 200) * Math.PI) / 180, el2 = ((o.tilt ?? 38) * Math.PI) / 180;
  const end = new THREE.Vector3(Math.sin(a) * Math.cos(el2), Math.sin(el2), -Math.cos(a) * Math.cos(el2)).multiplyScalar(D).add(t), start = end.clone().sub(t).multiplyScalar(o.still ? 1 : 2.6).add(t); start.y += o.still ? 0 : D;
  controls.target.copy(t); camera.position.copy(start); controls.update(); flight = o.still ? null : { start, end, t0: performance.now() }; shadow = true; touch(); stream(); $('fade').classList.remove('on');
}
function home() { ++token; if (walk) setWalk(false); mode = 'globe'; document.body.dataset.mode = 'globe'; controls.enabled = false; $('card').hidden = true; history.replaceState(null, '', location.pathname + location.search); touch(); }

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
  const lines = [T.height(h, b[2]), T.by(c.cell.by)]; if (b[3] === 1 || b[3] === 2) lines.push(T.symbolic);
  let link = null; if (b[0]) { link = el('a', '', T.osm); link.href = `https://www.openstreetmap.org/${{ w: 'way', r: 'relation', n: 'node' }[b[0][0]]}/${b[0].slice(1)}`; link.target = '_blank'; link.rel = 'noopener'; }
  card(name, lines, link ? [link] : []);
}
function card(title, lines, extra = []) { const c = $('card'); c.replaceChildren(el('h2', '', title), ...lines.map(l => el('p', '', l)), ...extra); c.hidden = false; }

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
$('copy').onclick = async () => { await navigator.clipboard.writeText($('ask').textContent); $('copy').textContent = T.copied; setTimeout(() => ($('copy').textContent = T.copy), 1600); };
function draw() {
  document.documentElement.lang = lang; for (const e of document.querySelectorAll('[data-t]')) e.textContent = T[e.dataset.t]; for (const e of document.querySelectorAll('[data-l]')) { e.setAttribute('aria-label', T[e.dataset.l]); e.title = T[e.dataset.l]; }
  $('q').placeholder = T.search; $('hint').textContent = walk ? T.hintWalk : T.hintFly; $('count').textContent = T.count(nf(places.length), nf(Object.keys(index.cells).length), nf(places.reduce((s, p) => s + p.buildings, 0)));
  $('list').replaceChildren(...places.map(p => { const b = el('button'); b.append(el('strong', '', p.name), el('span', '', `${p.by.join(', ')} · ${nf(p.buildings)} ${T.buildings}`)); b.onclick = () => { $('list').parentElement.removeAttribute('open'); go(p.lat, p.lon); }; const li = el('li'); li.append(b); return li; }));
  $('lang').textContent = lang === 'tr' ? 'EN' : 'TR'; plateKey = '';
}
$('lang').onclick = () => { setLang(lang === 'tr' ? 'en' : 'tr'); draw(); stream(); };
$('home').onclick = home; $('join2').onclick = contribute; $('walk').onclick = () => setWalk(!walk); $('dusk').onclick = () => { setDusk(!dusk); $('dusk').setAttribute('aria-pressed', dusk); };
$('find').onsubmit = async e => {
  e.preventDefault(); const q = $('q').value.trim(); if (!q) return; const mine = places.find(p => p.name.toLocaleLowerCase('tr') === q.toLocaleLowerCase('tr')); $('q').blur();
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
  if (mode !== 'city' || walk || flight || !O) return; const d = camera.position.clone().sub(controls.target), r = d.length(), [lat, lon] = where(controls.target);
  const h = `#${lat.toFixed(5)},${lon.toFixed(5)},${Math.round(r)},${Math.round(((Math.atan2(d.x, -d.z) * 180) / Math.PI + 360) % 360)},${Math.round((Math.asin(d.y / r) * 180) / Math.PI)}`; if (h !== location.hash) history.replaceState(null, '', h);
}, 900);
function fromHash() { const m = location.hash.slice(1).split(',').map(Number); if (m.length >= 2 && m.every(isFinite) && Math.abs(m[0]) < 84) { go(m[0], m[1], { dist: Math.min(9000, Math.max(15, m[2] || 1150)), dir: m[3] ?? 200, tilt: m[4] ?? 38, still: true }); return true; } }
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
  steer(dt); if (!dirty) return; dirty = false; sky.position.copy(camera.position); light(); renderer.render(scene, camera);
});
// For the screenshot test
window.__gd = { get ready() { return (mode === 'globe' && !location.hash) || (live.size > 8 && !busy.size); }, get info() { return { mode, cells: live.size, coloured: [...live.values()].filter(c => !c.cell.grey).length, failed: [...failed], calls: renderer.info.render.calls, tris: renderer.info.render.triangles }; }, setWalk, setDusk, touch };

// x
