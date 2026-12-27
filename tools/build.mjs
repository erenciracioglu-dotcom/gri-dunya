// Checks every cell, then builds the site into dist/. With --serve it also opens a local server.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { createHash } from 'node:crypto';
import { build } from 'esbuild';
import { x2lon, y2lat } from '../src/geo.js';
import { B, blockPictures } from './overview.mjs';
import { checkCell, checkDetails, LIMITS } from './rules.mjs';

const ROOT = path.resolve(import.meta.dirname, '..'), DIST = path.join(ROOT, 'dist'), CELLS = path.join(ROOT, 'cells');
const problems = [], cells = {}, places = new Map();
for (const id of fs.existsSync(CELLS) ? fs.readdirSync(CELLS).sort() : []) {
  const dir = path.join(CELLS, id), files = fs.readdirSync(dir);
  for (const f of files) if (f !== 'cell.json' && f !== 'details.json') problems.push(`cells/${id}/${f}: unexpected file`);
  if (!files.includes('cell.json')) { problems.push(`cells/${id}: cell.json is missing`); continue; }
  const raw = fs.readFileSync(path.join(dir, 'cell.json')), h = createHash('sha256').update(raw);
  if (raw.length > LIMITS.cellBytes) problems.push(`cells/${id}: cell.json is too big`);
  const c = JSON.parse(raw), bad = checkCell(c, id); problems.push(...bad); if (bad.length) continue;
  let d = 0;
  if (files.includes('details.json')) {
    const r2 = fs.readFileSync(path.join(dir, 'details.json')), dj = JSON.parse(r2); h.update(r2);
    if (r2.length > LIMITS.detailBytes) problems.push(`cells/${id}: details.json is too big`);
    problems.push(...checkDetails(dj, id)); d = dj.models?.length || (dj.fix?.length ? 1 : 0);
  }
  cells[id] = { place: c.place, by: c.by, ...(c.link && { link: c.link }), added: c.added, n: c.b.length, ...(d && { d }), v: h.digest('hex').slice(0, 8) };
  const key = c.place + '|' + c.by, p = places.get(key) || { name: c.place, by: [], cells: 0, buildings: 0, added: c.added, at: [] };
  if (!p.by.includes(c.by)) p.by.push(c.by); const w = c.b.length ** 2 + 1;
  p.cells++; p.buildings += c.b.length; p.at.push([c.x, c.y, w]); if (c.added < p.added) p.added = c.added; places.set(key, p);
}
if (problems.length) { console.error(problems.slice(0, 40).join('\n')); process.exit(1); }
// A place opens at its most built-up 3x3 cells: the plain average of a town and its long roads would land in a field.
const centre = at => { let best = [0]; for (const [x, y] of at) { let w = 0, sx = 0, sy = 0; for (const [a, b, n] of at) if (Math.abs(a - x) < 2 && Math.abs(b - y) < 2) { w += n; sx += (a + 0.5) * n; sy += (b + 0.5) * n; } if (w > best[0]) best = [w, sx / w, sy / w]; } return { lat: +y2lat(best[2]).toFixed(5), lon: +x2lon(best[1]).toFixed(5) }; };
const openAt = JSON.parse(fs.readFileSync('open-at.json', 'utf8')); // the owner's hand-picked opening points
// Cells of the same place and author share one entry, to keep the index small
const groups = [], packed = {}, gi = new Map(), blocks = new Map();
for (const [id, { n, d, v, ...g }] of Object.entries(cells)) { const k = JSON.stringify(g); if (!gi.has(k)) { gi.set(k, groups.length); groups.push(g); } packed[id] = [gi.get(k), n, v, ...(d ? [d] : [])]; const [x, y] = id.split('-').map(Number), b = Math.floor(x / B) + '-' + Math.floor(y / B); if (!blocks.has(b)) blocks.set(b, []); blocks.get(b).push([x, y, v]); }
const far = Object.fromEntries([...blocks].map(([k, l]) => [k, createHash('sha256').update('3' + l.join()).digest('hex').slice(0, 8)]));
const index = { groups, cells: packed, far, places: [...places.values()].map(({ at, ...p }) => { const o = openAt[p.name + '|' + p.by.join()]; return { ...p, ...(o ? { lat: o[0], lon: o[1] } : centre(at)) }; }).sort((a, b) => (a.added < b.added ? 1 : -1)) };

fs.rmSync(DIST, { recursive: true, force: true }); fs.mkdirSync(DIST, { recursive: true });
await build({ entryPoints: [path.join(ROOT, 'src/main.js')], outfile: path.join(DIST, 'app.js'), bundle: true, minify: true, format: 'esm', target: 'es2022', logLevel: 'warning' });
await build({ entryPoints: [path.join(ROOT, 'src/worker.js')], outfile: path.join(DIST, 'worker.js'), bundle: true, minify: true, format: 'esm', target: 'es2022', logLevel: 'warning' });
await build({ entryPoints: [path.join(ROOT, 'src/app.css')], outfile: path.join(DIST, 'app.css'), bundle: true, minify: true, loader: { '.woff2': 'file' }, assetNames: 'fonts/[name]', logLevel: 'warning' });
fs.copyFileSync(path.join(ROOT, 'src/index.html'), path.join(DIST, 'index.html'));
fs.cpSync(path.join(ROOT, 'public'), DIST, { recursive: true });
if (fs.existsSync(CELLS)) fs.cpSync(CELLS, path.join(DIST, 'cells'), { recursive: true });
// Pictures for the view from high up. Kept in .cache so only changed blocks are drawn again.
const keep = path.join(ROOT, '.cache', 'far'); fs.mkdirSync(keep, { recursive: true }); fs.mkdirSync(path.join(DIST, 'far'));
for (const [k, list] of blocks) {
  const [bx, by] = k.split('-').map(Number), f = path.join(keep, `${k}-${far[k]}`);
  if (!fs.existsSync(f + 's')) { const [a, b] = blockPictures(bx, by, list, (x, y) => JSON.parse(fs.readFileSync(path.join(CELLS, `${x}-${y}`, 'cell.json')))); fs.writeFileSync(f, a); fs.writeFileSync(f + 's', b); }
  fs.copyFileSync(f, path.join(DIST, 'far', k + '.png')); fs.copyFileSync(f + 's', path.join(DIST, 'far', k + 's.png'));
}
fs.writeFileSync(path.join(DIST, 'index.json'), JSON.stringify(index));
console.log(`${Object.keys(cells).length} cells, ${index.places.length} places, ${index.places.reduce((s, p) => s + p.buildings, 0)} buildings. Everything passed.`);

if (process.argv.includes('--serve')) {
  const port = +(process.env.PORT || 5188), types = { html: 'text/html; charset=utf-8', js: 'text/javascript', css: 'text/css', json: 'application/json', svg: 'image/svg+xml', webp: 'image/webp', woff2: 'font/woff2' };
  // Corrections made by clicking a building on this computer: written to details.json, checked like everything else
  const correct = body => {
    const { cell: id, fix, wipe } = JSON.parse(body), dir = path.join(CELLS, String(id)); if (!/^\d+-\d+$/.test(id) || !fs.existsSync(path.join(dir, 'cell.json'))) throw new Error('no such cell');
    const raw = fs.readFileSync(path.join(dir, 'cell.json')), f = path.join(dir, 'details.json'), d = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : { v: 1, by: JSON.parse(raw).by, models: [] };
    d.fix = (d.fix || []).filter(o => o.at.join() !== fix.at.join()); if (!wipe && Object.keys(fix).length > 1) d.fix.push(fix); if (!d.fix.length) delete d.fix;
    const bad = checkDetails(d, id); if (bad.length) throw new Error(bad[0]);
    const empty = !d.fix && !d.models.length && !d.ground, text = JSON.stringify(d), h = createHash('sha256').update(raw); if (empty) { fs.rmSync(f, { force: true }); fs.rmSync(path.join(DIST, 'cells', id, 'details.json'), { force: true }); } else { fs.writeFileSync(f, text); fs.writeFileSync(path.join(DIST, 'cells', id, 'details.json'), text); h.update(text); }
    const v = h.digest('hex').slice(0, 8), n = empty ? 0 : d.models.length || 1, p = path.join(DIST, 'index.json'), x = JSON.parse(fs.readFileSync(p, 'utf8')), e = x.cells[id]; x.cells[id] = [e[0], e[1], v, ...(n ? [n] : [])]; fs.writeFileSync(p, JSON.stringify(x));
    return { v, d: n || undefined };
  };
  http.createServer((q, s) => {
    if (q.url.split('?')[0] === '/fix') {
      if (q.method !== 'POST') { s.writeHead(200); return s.end('ok'); }
      if (![`http://localhost:${port}`, `http://127.0.0.1:${port}`].includes(q.headers.origin)) { s.writeHead(403); return s.end('other site'); } // no other page may write here
      let b = ''; q.on('data', c => { b += c; if (b.length > 1e4) q.destroy(); }); q.on('end', () => { try { const r = JSON.stringify(correct(b)); s.writeHead(200, { 'Content-Type': 'application/json' }); s.end(r); } catch (e) { s.writeHead(400); s.end(e.message); } }); return;
    }
    let f = path.normalize(path.join(DIST, decodeURIComponent(q.url.split('?')[0]))); if (f === DIST || f === DIST + path.sep) f = path.join(DIST, 'index.html');
    if (!f.startsWith(DIST + path.sep) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { s.writeHead(404); return s.end(); }
    s.writeHead(200, { 'Content-Type': types[path.extname(f).slice(1)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); fs.createReadStream(f).pipe(s);
  }).listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}`));
}
