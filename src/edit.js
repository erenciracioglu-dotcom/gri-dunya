// Correcting buildings by clicking them. Only on your own computer: the local server (tools/build.mjs --serve) writes the change
// into details.json, the public site has no such server and never shows this.
import * as THREE from 'three';
import { U, WALLS, ROOFS } from './geo.js';
import { anchor } from './fix.js';
import { lang } from './text.js';

export const canEdit = ['localhost', '127.0.0.1'].includes(location.hostname) && await fetch('fix').then(r => r.ok, () => false);
const W = lang === 'tr'
  ? { head: 'Bu binayı düzelt', floors: 'Kat', roof: 'Çatı', kinds: 'Türü', pitched: 'Kiremit', flat: 'Düz', wall: 'Duvar', tiles: 'Çatı rengi', shop: 'Altı dükkân', balcony: 'Balkonlu', gone: 'Burada bina yok', undo: 'İlk hâline döndür', saved: 'Kaydedildi', failed: 'Kaydedilemedi', kind: { 0: 'Ev', 1: 'Cami', 4: 'Okul, kamu', 3: 'Depo, sanayi' }, yes: 'Var', no: 'Yok' }
  : { head: 'Correct this building', floors: 'Floors', roof: 'Roof', kinds: 'Kind', pitched: 'Tiled', flat: 'Flat', wall: 'Wall', tiles: 'Roof colour', shop: 'Shop below', balcony: 'Balconies', gone: 'No building here', undo: 'Back to the original', saved: 'Saved', failed: 'Could not save', kind: { 0: 'House', 1: 'Mosque', 4: 'School, public', 3: 'Warehouse' }, yes: 'Yes', no: 'No' };
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

let ring = null;
export function mark(scene, c, b, cm) { // a line around the building that is being corrected
  if (ring) { ring.removeFromParent(); ring.geometry.dispose(); ring = null; } if (!b) return;
  const k = cm / U, r = b[8], p = []; let top = -1e9; for (let i = 0; i < r.length; i += 2) top = Math.max(top, c.H(r[i] * k, r[i + 1] * k));
  for (const y of [top + 0.3, top + b[1] / 10 + 0.2]) for (let i = 0, n = r.length; i < n; i += 2) { const j = (i + 2) % n; p.push(r[i] * k, y, r[i + 1] * k, r[j] * k, y, r[j + 1] * k); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  ring = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: '#ff5a1f', depthTest: false, transparent: true })); ring.renderOrder = 9; ring.position.copy(c.group.position); scene.add(ring);
}

// The panel on a building's card. change(id, info) redraws the cell; it returns the new building.
export function panel(c, i, change) {
  const box = el('div', 'fix'), id = c.x + '-' + c.y, say = el('small'); let b = c.cell.b[i], timer = 0;
  let f = { ...(b.fix || { at: anchor(b[8]) }) };
  const send = async wipe => {
    const r = await fetch('fix', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cell: id, fix: f, wipe: !!wipe }) }).catch(() => null);
    if (!r?.ok) { say.textContent = W.failed + (r ? ': ' + (await r.text()).slice(0, 120) : ''); return; }
    const info = await r.json(), cell = await change(id, info); b = cell.b[i]; if (wipe) f = { at: anchor(b[8]) }; say.textContent = W.saved; draw();
  };
  const set = (k, v) => { f[k] = v; draw(); clearTimeout(timer); timer = setTimeout(send, 450); };
  const now = { floors: () => f.floors ?? Math.max(1, Math.round(b[1] / 30)), kind: () => f.kind ?? b[3], roof: () => f.roof ?? b[4], wall: () => f.wall ?? b[5], tiles: () => f.tiles ?? b[6] };
  const row = (name, ...kids) => { const d = el('div'); d.append(el('span', '', name), ...kids); return d; };
  const pick = (text, on, go) => { const x = el('button', on ? 'on' : '', text); x.type = 'button'; x.onclick = go; return x; };
  const dots = (list, key) => { const d = el('div', 'dots'); list.forEach((hex, n) => { const x = pick('', now[key]() === n, () => set(key, n)); x.style.background = hex; x.title = hex; d.append(x); }); const own = el('input'); own.type = 'color'; const v = now[key](); own.value = typeof v === 'string' ? v : list[v]; own.onchange = () => set(key, own.value); d.append(own); return d; };
  function draw() {
    const home = now.kind() === 0, n = now.floors();
    box.replaceChildren(el('b', '', W.head),
      row(W.floors, pick('−', false, () => set('floors', Math.max(1, n - 1))), el('i', '', String(n)), pick('+', false, () => set('floors', Math.min(30, n + 1)))),
      row(W.kinds, ...Object.entries(W.kind).map(([k, t]) => pick(t, now.kind() === +k, () => set('kind', +k)))),
      row(W.roof, pick(W.pitched, !!now.roof(), () => set('roof', 1)), pick(W.flat, !now.roof(), () => set('roof', 0))),
      row(W.tiles, dots(ROOFS, 'tiles')), row(W.wall, dots(WALLS, 'wall')),
      ...(home ? [row(W.shop, pick(W.yes, f.shop === true, () => set('shop', true)), pick(W.no, f.shop === false, () => set('shop', false))), row(W.balcony, pick(W.yes, f.balcony === true, () => set('balcony', true)), pick(W.no, f.balcony === false, () => set('balcony', false)))] : []),
      row('', pick(W.gone, !!f.gone, () => set('gone', !f.gone || undefined)), ...(b.fix ? [pick(W.undo, false, () => send(true))] : [])), say);
  }
  draw(); return box;
}
