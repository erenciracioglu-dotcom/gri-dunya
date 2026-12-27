// Adds a real place to the map:
//   node tools/add.mjs "Biga, Çanakkale" --name Biga --by eren
// Options: --max 12 (cells), --radius 3 (cells each way), --floors 5 (tallest guessed
// building), --palette anadolu|ege|beyaz|tas|tugla, --at lat,lon, --cells x-y,x-y
//          --box x0-y0-x1-y1 (read data for this whole block, so neighbouring runs share one download)
//          --map file.json (with --cells or alone: {"x-y": ["Place", floors]}, for many places in one run)
//          --osm-only (skip Overture), --rebuild (map owner only: overwrite own cells)
import fs from 'node:fs';
import path from 'node:path';
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { N, U, lon2x, lat2y, x2lon, y2lat, cellMeters, ringArea, ringCenter, hash, PALETTES, AREA } from '../src/geo.js';
import { checkCell } from './rules.mjs';
import { gx, gy, clean, clip, yards, coverAreas, coverSQL, COVER_SOURCE } from './rings.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i < 0 ? d : args[i + 1]; };
const flag = k => args.includes('--' + k);
const query = args[0] && !args[0].startsWith('--') ? args[0] : null;
const by = opt('by');
const map = opt('map') && JSON.parse(fs.readFileSync(opt('map'), 'utf8'));
const name = map ? 'Region' : opt('name', query?.split(',')[0]);
if ((!query && !opt('at') && !opt('cells') && !map) || !by || !name) {
  console.error('Usage: node tools/add.mjs "Place, Region" --name Place --by yourNick');
  process.exit(1);
}
const UA = 'gri-dunya/0.1 (+https://github.com/erenciracioglu-dotcom/gri-dunya)';
const get = async (url, init = {}) => {
  for (let i = 0; ; i++) {
    const r = await fetch(url, { ...init, headers: { 'User-Agent': UA, ...init.headers } }).catch(e => ({ ok: false, status: e.message }));
    if (r.ok) return r;
    if (i > 4) throw new Error(`${url.slice(0, 90)}: ${r.status}`);
    console.log(`  waiting for the server (${r.status})...`);
    await new Promise(s => setTimeout(s, 8000 * (i + 1)));
  }
};
const log = (...a) => console.log(...a);
const has = (x, y) => fs.existsSync(path.join(ROOT, 'cells', `${x}-${y}`));

// An old copy of this script makes poorer places (no forests, no courtyards), so it asks for an update first
{
  const MAKER = 2, now = await fetch('https://raw.githubusercontent.com/erenciracioglu-dotcom/gri-dunya/main/tools/add.mjs', { signal: AbortSignal.timeout(8000) }).then(r => (r.ok ? r.text() : '')).catch(() => ''), latest = +(now.match(/const MAKER = ([0-9]+)/)?.[1] || 0);
  if (latest > MAKER) { console.error('This copy of the tools is out of date. Update it first:'); console.error('  git pull https://github.com/erenciracioglu-dotcom/gri-dunya main && npm ci'); process.exit(1); }
}

// 1. Which cells?
let lat, lon, cells;
if (opt('cells') || map) {
  cells = (opt('cells')?.split(',') || Object.keys(map)).map(c => c.split('-').map(Number));
  lat = y2lat(cells[0][1] + 0.5); lon = x2lon(cells[0][0] + 0.5);
} else {
  if (opt('at')) [lat, lon] = opt('at').split(',').map(Number);
  else {
    const j = await (await get(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(query)}`)).json();
    if (!j[0]) throw new Error('Place not found: ' + query);
    lat = +j[0].lat; lon = +j[0].lon;
    log('Found:', j[0].display_name);
  }
  const R = +opt('radius', 3), cx = Math.floor(lon2x(lon)), cy = Math.floor(lat2y(lat));
  cells = [];
  for (let y = cy - R; y <= cy + R; y++) for (let x = cx - R; x <= cx + R; x++) cells.push([x, y]);
}
const [x0, y0, x1, y1] = opt('box') ? opt('box').split('-').map(Number) : [Math.min(...cells.map(c => c[0])), Math.min(...cells.map(c => c[1])), Math.max(...cells.map(c => c[0])) + 1, Math.max(...cells.map(c => c[1])) + 1];
const box = { w: x2lon(x0), e: x2lon(x1), n: y2lat(y0), s: y2lat(y1) };
const cm = cellMeters(lat), m2u = U / cm;

// 2. Open data
const cache = path.join(ROOT, '.cache'); fs.mkdirSync(cache, { recursive: true });
const cached = async (key, make) => {
  const f = path.join(cache, key + '.json');
  if (fs.existsSync(f) && Date.now() - fs.statSync(f).mtimeMs < 7 * 864e5) return JSON.parse(fs.readFileSync(f, 'utf8'));
  const v = await make(); fs.writeFileSync(f, JSON.stringify(v)); return v;
};
const key = `${x0}-${y0}-${x1}-${y1}`;
log(`Reading OpenStreetMap for ${cells.length} candidate cells...`);
const osm = await cached('osm-' + key, async () => {
  const b = `${box.s},${box.w},${box.n},${box.e}`;
  const q = `[out:json][timeout:300][maxsize:1073741824];(way[building](${b});relation[building](${b});way[highway](${b});way[railway~"^(rail|tram|light_rail)$"](${b});way[waterway](${b});way[landuse](${b});way[leisure](${b});way[natural~"^(wood|scrub|beach|sand|grassland)$"](${b});way[amenity](${b});way["place"="square"](${b});node[natural=tree](${b});node[amenity=place_of_worship](${b}););out tags geom;`;
  const hosts = ['https://overpass-api.de', 'https://overpass.kumi.systems', 'https://overpass.private.coffee']; let j; // public servers, one after the other when one is busy
  const first = +(process.env.OVERPASS || 0);
  for (let i = 0; !j; i++) {
    const h = hosts[(i + first) % hosts.length];
    try {
      const r = await fetch(h + '/api/interpreter', { method: 'POST', body: new URLSearchParams({ data: q }), headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(200000) });
      if (!r.ok) throw new Error(r.status); const v = await r.json(); if (v.remark) throw new Error(v.remark); j = v;
    } catch (e) { if (i > 7) throw new Error('No OpenStreetMap server answered: ' + e.message); console.log(`  ${h.slice(8)} did not answer (${e.message}), trying the next one...`); await new Promise(z => setTimeout(z, 4000 * (i + 1))); }
  }
  return { date: j.osm3s?.timestamp_osm_base, elements: j.elements };
});
let release = null, over = [], cover = () => [];
if (!flag('osm-only')) {
  release = (await cached('overture-release', async () => (await (await get('https://stac.overturemaps.org/catalog.json')).json()).latest));
  log(`Reading Overture ${release} buildings (first time takes 1-3 minutes)...`);
  const duck = async sql => {
    const { DuckDBInstance } = await import('@duckdb/node-api');
    const c = await (await DuckDBInstance.create()).connect();
    await c.run("install spatial;load spatial;install httpfs;load httpfs;set s3_region='us-west-2'");
    const ask = async sql => { // connections drop now and then; a second try nearly always works
      for (let i = 1; ; i++) try { return await c.runAndReadAll(sql); } catch (e) {
        if (i === 5) throw new Error(`Overture did not answer after 5 tries. Try again later, or add --osm-only to use OpenStreetMap alone.\n${e.message.split('\n')[0]}`);
        console.log(`  connection problem, trying again (${i} of 4)...`); await new Promise(s => setTimeout(s, 6000 * i));
      }
    };
    return (await ask(sql)).getRowObjectsJson();
  };
  over = await cached(`ov-${release}-${key}`, () => duck(`select sources[1].dataset ds, sources[1].record_id rid, height h, num_floors f, ST_AsGeoJSON(geometry) g
      from read_parquet('s3://overturemaps-us-west-2/release/${release}/theme=buildings/type=building/*', hive_partitioning=1)
      where bbox.xmin between ${box.w} and ${box.e} and bbox.ymin between ${box.s} and ${box.n}`));
  log('Reading land cover (forest, scrub, fields)...');
  cover = coverAreas(await cached(`cover-${release}-${key}`, () => duck(coverSQL(`read_parquet('s3://overturemaps-us-west-2/release/${release}/theme=base/type=land_cover/*')`, box))), m2u);
}

// 3. To cell units (global integers = cell * U + local)
const geomRing = g => clean(g.flatMap(p => (p ? [gx(p.lon), gy(p.lat)] : [])));
const outers = e => e.type === 'way' ? [geomRing(e.geometry)] : (e.members || []).filter(m => m.role === 'outer' && m.geometry && m.geometry.length > 3).map(m => geomRing(m.geometry));

const tagsOf = new Map(), raw = [];
for (const e of osm.elements) if (e.tags?.building && e.tags.building !== 'no') tagsOf.set(e.type[0] + e.id, e);
const seen = new Set();
for (const o of over) {
  const id = o.ds === 'OpenStreetMap' ? o.rid.split('@')[0] : null;
  if (id) seen.add(id);
  const t = (id && tagsOf.get(id)?.tags) || {};
  const g = JSON.parse(o.g);
  for (const poly of g.type === 'Polygon' ? [g.coordinates] : g.coordinates)
    raw.push({ id, t, h: o.h, f: o.f, ds: o.ds, q: poly.slice(1).map(r => r.flatMap(([a, b]) => [gx(a), gy(b)])), r: clean(poly[0].flatMap(([a, b]) => [gx(a), gy(b)])) });
}
for (const [id, e] of tagsOf) if (!seen.has(id)) for (const r of outers(e)) raw.push({ id, t: e.tags, ds: 'OpenStreetMap', r });

const worship = osm.elements.filter(e => e.tags?.amenity === 'place_of_worship');
const lots = osm.elements.filter(e => e.type === 'way' && e.geometry && e.tags && (e.tags.amenity || e.tags.landuse));
const inside = (r, x, y) => { let c = false; for (let i = 0, n = r.length, j = n - 2; i < n; j = i, i += 2) if ((r[i + 1] > y) !== (r[j + 1] > y) && x < ((r[j] - r[i]) * (y - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) c = !c; return c; };
const lotRings = lots.map(e => ({ t: e.tags, r: geomRing(e.geometry) })).filter(l => l.r.length >= 6)
  .map(l => { const xs = l.r.filter((_, i) => !(i % 2)), ys = l.r.filter((_, i) => i % 2); return { ...l, bb: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] }; });

const list = [];
for (const b of raw) {
  if (b.r.length < 6) continue;
  if (ringArea(b.r) < 0) { const o = []; for (let i = b.r.length - 2; i >= 0; i -= 2) o.push(b.r[i], b.r[i + 1]); b.r = o; }
  b.a = Math.abs(ringArea(b.r)) / (m2u * m2u);
  if (b.a < 12) continue;
  b.c = ringCenter(b.r); b.x = Math.floor(b.c[0] / U); b.y = Math.floor(b.c[1] / U);
  list.push(b);
}
// Same building from two sources: keep the bigger one when centres almost touch
const grid = new Map(), G = 40 * m2u;
const gk = (x, y) => Math.floor(x / G) + ',' + Math.floor(y / G);
list.sort((p, q) => (q.id ? 1 : 0) - (p.id ? 1 : 0) || q.a - p.a);
const kept = list.filter(b => {
  const [x, y] = b.c;
  for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++)
    for (const o of grid.get(gk(x + i * G, y + j * G)) || []) if (Math.hypot(o.c[0] - x, o.c[1] - y) < 3 * m2u || (!b.id && inside(o.r, x, y))) return false;
  const k = gk(x, y); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(b); return true;
});

// 4. Choose cells: built-up ones connected to the centre
const count = {}; for (const b of kept) count[b.x + '-' + b.y] = (count[b.x + '-' + b.y] || 0) + 1;
if (!opt('cells') && !map) {
  const min = +opt('min', 60), max = +opt('max', 12), want = new Set(cells.map(c => c.join('-')));
  let start = [Math.floor(lon2x(lon)), Math.floor(lat2y(lat))];
  const pick = [], queue = [start], done = new Set([start.join('-')]);
  while (queue.length && pick.length < max) {
    queue.sort((a, b) => (count[b.join('-')] || 0) - (count[a.join('-')] || 0));
    const c = queue.shift(); pick.push(c);
    for (const d of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const n = [c[0] + d[0], c[1] + d[1]], k = n.join('-');
      if (!done.has(k) && want.has(k) && (count[k] || 0) >= min) { done.add(k); queue.push(n); }
    }
  }
  cells = pick;
}
const taken = cells.filter(c => has(...c));
if (taken.length && !flag('rebuild')) {
  log('Already on the map, skipped:', taken.map(c => c.join('-')).join(', '));
  cells = cells.filter(c => !has(...c));
}
if (!cells.length) { log('Nothing new to add here.'); process.exit(0); }

// 5. Heights. Real tags first; otherwise a guess from how dense the block is.
const built = new Map(), C = 100 * m2u;
for (const b of kept) { const k = Math.floor(b.c[0] / C) + ',' + Math.floor(b.c[1] / C); built.set(k, (built.get(k) || 0) + b.a); }
const density = ([x, y]) => { let s = 0; const i = Math.floor(x / C), j = Math.floor(y / C); for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) s += built.get(i + a + ',' + (j + b)) || 0; return s / 90000; };
let maxF = +opt('floors', 5), pal = PALETTES[opt('palette', 'anadolu')] || PALETTES.anadolu;
const num = v => { const n = parseFloat(v); return isFinite(n) && n > 0 && n < 900 ? n : null; };
const hex = v => (/^#[0-9a-f]{6}$/i.test(v || '') ? v.toLowerCase() : null);
const finish = b => {
  const t = b.t, seed = b.id || b.c.map(Math.round).join();
  const lot = lotRings.filter(l => b.c[0] > l.bb[0] && b.c[0] < l.bb[2] && b.c[1] > l.bb[1] && b.c[1] < l.bb[3] && inside(l.r, ...b.c)).map(l => l.t);
  const w = worship.find(e => e.type === 'node' ? inside(b.r, gx(e.lon), gy(e.lat)) : 'w' + e.id === b.id);
  const rel = t.religion || w?.tags.religion;
  let kind = 0;
  if (t.building === 'mosque' || ((t.amenity === 'place_of_worship' || w) && rel === 'muslim')) kind = 1;
  else if (/church|cathedral|chapel/.test(t.building || '') || ((t.amenity === 'place_of_worship' || w) && rel === 'christian')) kind = 2;
  else if (/industrial|warehouse|factory|hangar/.test(t.building || '') || lot.some(l => l.landuse === 'industrial')) kind = 3;
  else if (/school|hospital|public|government|university|civic/.test(t.building || '') || lot.some(l => /school|hospital|university|townhall/.test(l.amenity || ''))) kind = 4;
  else if (/roof|carport/.test(t.building || '')) kind = 5;
  let hb = 0, h;
  if (num(t.height) || num(b.h)) { h = num(t.height) || num(b.h); hb = 2; }
  else if (num(t['building:levels']) || num(b.f)) { h = (num(t['building:levels']) || num(b.f)) * 3 + 0.6; hb = 1; }
  else {
    const d = density(b.c), rnd = hash(seed);
    let f = 1 + Math.min(1, d / 0.38) * (maxF - 1.6) + (rnd - 0.5) * 1.6;
    if (b.a < 45) f = Math.min(f, 1.4); else if (b.a < 80) f = Math.min(f, 2.4);
    if (b.a > 700 && kind === 0) f = Math.min(f, 3);
    f = Math.max(1, Math.min(maxF, Math.round(f)));
    if (kind === 1) h = Math.max(5, Math.min(11, Math.sqrt(b.a) * 0.38)); else if (kind === 2) h = 8; else if (kind === 3) h = b.a > 400 ? 7.5 : 4.5; else if (kind === 4) h = Math.min(Math.max(f, 2), 4) * 3.4; else if (kind === 5) h = 4; else h = f * 3 + 0.4;
  }
  const rs = t['roof:shape'];
  const roof = rs ? (rs === 'flat' ? 0 : 1) : kind === 1 || kind === 5 ? 0 : b.a < 650 && h < 22 && kind !== 3 ? 1 : 0;
  const wall = hex(t['building:colour']) ?? pal.walls[Math.floor(hash(seed + 'w') * pal.walls.length)];
  const rc = hex(t['roof:colour']) ?? (roof ? pal.roofs[Math.floor(hash(seed + 'r') * pal.roofs.length)] : [3, 4, 7][Math.floor(hash(seed + 'r') * 3)]);
  return { h: Math.round(h * 10), hb, kind, roof, wall: kind === 1 ? 1 : kind === 3 ? 13 : wall, rc: kind === 3 ? 6 : rc, name: t.name || w?.tags.name || null };
};

// 6. Lines and areas per cell
const near = (x, y, m = 300) => x > -m && y > -m && x < U + m && y < U + m;
const runs = (g, X, Y) => { // pieces of a line that touch the cell
  const out = []; let cur = null;
  for (let i = 0; i + 3 < g.length; i += 2) {
    const a = g[i] - X, b = g[i + 1] - Y, c = g[i + 2] - X, d = g[i + 3] - Y;
    const hit = Math.max(a, c) > -300 && Math.min(a, c) < U + 300 && Math.max(b, d) > -300 && Math.min(b, d) < U + 300;
    if (!hit) { cur = null; continue; }
    if (!cur) out.push((cur = [a, b])); cur.push(c, d);
  }
  return out.map(r => r.map(v => Math.max(-U, Math.min(2 * U, v))));
};
const areaKind = t => {
  if (t.natural === 'wood' || t.landuse === 'forest') return 1;
  if (t.leisure === 'pitch' || t.leisure === 'track') return 8;
  if (/^(park|garden|playground)$/.test(t.leisure || '')) return 0;
  if (t.natural === 'beach' || t.natural === 'sand') return 9;
  if (/^(grass|meadow|village_green|recreation_ground)$/.test(t.landuse || '') || /scrub|grassland/.test(t.natural || '')) return 3;
  if (t.landuse === 'orchard') return 11;
  if (/^(farmland|vineyard|farmyard)$/.test(t.landuse || '')) return 2;
  if (t.landuse === 'cemetery' || t.amenity === 'grave_yard') return 4;
  if (/^(industrial|quarry|railway|construction)$/.test(t.landuse || '')) return 5;
  if (/^(residential|commercial|retail)$/.test(t.landuse || '')) return 6;
  if (t.place === 'square' || t.amenity === 'parking' || t.amenity === 'marketplace') return 10;
  return -1;
};
const roadKind = t => {
  if (t.railway) return [3, 30];
  const h = t.highway; if (!h || t.tunnel === 'yes' || t.area === 'yes' || t['bridge:structure'] === 'suspension') return null; // big bridges hang above the ground, they are modelled by hand
  const big = /^(motorway|trunk|primary|secondary|tertiary)/.test(h), lanes = parseInt(t.lanes);
  // Lane count decides the width when it is known; one side of a divided road is not as wide as a whole road
  if (big && lanes > 0 && lanes < 9) return [/^tertiary/.test(h) ? 1 : 0, Math.round(lanes * 33 + 12)];
  if (big && t.oneway === 'yes') return [/^tertiary/.test(h) ? 1 : 0, /_link/.test(h) ? 50 : /^tertiary/.test(h) ? 60 : 80];
  if (/^(motorway|trunk)/.test(h)) return [0, 130]; if (/^primary/.test(h)) return [0, 110]; if (/^secondary/.test(h)) return [0, 90];
  if (/^tertiary/.test(h)) return [1, 80]; if (/^(residential|unclassified|living_street)/.test(h)) return [1, 60];
  if (h === 'service') return [1, 40]; if (h === 'pedestrian') return [2, 60]; if (h === 'steps') return [4, 25];
  if (/^(footway|path|cycleway|track)$/.test(h)) return [2, h === 'track' ? 28 : 18];
  return null;
};
// Machine-detected buildings (no OpenStreetMap record) that stand in a river, a lake or the sea, or within 6 m of
// a river's edge, are detection errors: bridges, gravel banks, boats. Mapped buildings are never dropped.
const inWater = (b, l, a) => {
  const r = b[8], m = 6 * m2u, rivers = l.filter(q => q[0] >= 80), wet = a.filter(q => q[0] === 7);
  const pts = [ringCenter(r)]; for (let i = 0; i < r.length; i += 2) pts.push([r[i], r[i + 1]]);
  return pts.some(([x, y]) => wet.some(w => w.slice(1).filter(q => inside(q, x, y)).length % 2) || rivers.some(([w, q]) => {
    for (let i = 0; i + 3 < q.length; i += 2) { const dx = q[i + 2] - q[i], dy = q[i + 3] - q[i + 1], t = Math.max(0, Math.min(1, ((x - q[i]) * dx + (y - q[i + 1]) * dy) / (dx * dx + dy * dy || 1))); if (Math.hypot(x - q[i] - dx * t, y - q[i + 1] - dy * t) < (w / 20) * m2u + m) return true; }
    return false;
  }));
};
const order = [6, 5, 2, 11, 1, 3, 9, 0, 4, 10, 8, 7];
const ofm = (await (await get('https://tiles.openfreemap.org/planet')).json()).tiles[0];
for (const e of osm.elements) if (e.type === 'way' && e.geometry && !e.tags?.building) { // once per way, then a quick look decides which cells need it
  e.line = e.geometry.flatMap(p => [gx(p.lon), gy(p.lat)]); let a = 1e12, b = 1e12, c = -1e12, d = -1e12;
  for (let i = 0; i < e.line.length; i += 2) { a = Math.min(a, e.line[i]); c = Math.max(c, e.line[i]); b = Math.min(b, e.line[i + 1]); d = Math.max(d, e.line[i + 1]); } e.bb = [a, b, c, d];
}
const today = new Date().toISOString().slice(0, 10);
const tiles = new Map(), water = (x, y) => { const k = x + '-' + y; if (!tiles.has(k)) tiles.set(k, get(ofm.replace('{z}/{x}/{y}', `14/${x}/${y}`)).then(r => r.arrayBuffer())); return tiles.get(k); };
const todo = new Map(); let total = 0, wrong = 0;
for (const [ci, [x, y]] of cells.entries()) {
  for (const c of cells.slice(ci, ci + 8)) water(...c).catch(() => {}); // a few ahead
  if (map) maxF = map[x + '-' + y][1];
  const X = x * U, Y = y * U, known = new Map(), names = [], b = [], r = [], a = [], l = [], t = [];
  for (const o of kept) if (o.x === x && o.y === y) {
    const f = finish(o); let ni = -1;
    if (f.name) { const nm = f.name.slice(0, 80); if (known.has(nm)) ni = known.get(nm); else if (/[a-zçğıöşü]{3}/i.test(nm)) { ni = names.length; names.push(nm); known.set(nm, ni); } // same name once; house numbers are no names
      todo.set(f.name, [o.id, y2lat(o.c[1] / U).toFixed(6), x2lon(o.c[0] / U).toFixed(6)]); }
    b.push([o.id || 0, f.h, f.hb, f.kind, f.roof, f.wall, f.rc, ni, o.r.map((v, i) => v - (i % 2 ? Y : X))]);
    const q = yards(o.q || [], m2u); if (q.length) b[b.length - 1].push(q.map(r => r.map((v, i) => v - (i % 2 ? Y : X))));
  }
  for (const e of osm.elements) {
    const g = e.tags || {};
    if (e.type === 'node') { if (g.natural === 'tree') { const px = gx(e.lon) - X, py = gy(e.lat) - Y; if (px >= 0 && py >= 0 && px < U && py < U) t.push(px, py); } continue; }
    if (e.type !== 'way' || !e.geometry || g.building) continue;
    if (e.bb[2] < X - 300 || e.bb[0] > X + U + 300 || e.bb[3] < Y - 300 || e.bb[1] > Y + U + 300) continue;
    const line = e.line, rk = g.highway || g.railway ? roadKind(g) : null;
    if (rk) for (const q of runs(line, X, Y)) r.push([rk[0], num(g.width) ? Math.round(Math.min(num(g.width), 40) * 10) : rk[1], q]);
    else if (g.waterway && !/dam|weir|dock/.test(g.waterway) && g.tunnel !== 'yes') for (const q of runs(line, X, Y)) l.push([num(g.width) ? Math.round(Math.min(num(g.width), 200) * 10) : g.waterway === 'river' ? 160 : g.waterway === 'canal' ? 80 : 25, q]);
    const k = areaKind(g);
    if (k >= 0 && line.length >= 8) { const q = clip(geomRing(e.geometry).map((v, i) => v - (i % 2 ? Y : X))); if (q) a.push([k, q]); }
  }
  // Sea, lakes and river surfaces: already clipped to this very cell in OpenFreeMap's tile
  const vt = new VectorTile(new PbfReader(new Uint8Array(await water(x, y))));
  const wl = vt.layers.water;
  if (wl) for (let i = 0; i < wl.length; i++) { const f = wl.feature(i); if (f.properties.brunnel === 'tunnel') continue; a.push([7, ...f.loadGeometry().map(q => q.flatMap(p => [Math.round((p.x * U) / wl.extent), Math.round((p.y * U) / wl.extent)])).filter(q => q.length >= 6)]); }
  a.sort((p, q) => order.indexOf(p[0]) - order.indexOf(q[0]));
  const wild = cover(x, y); a.unshift(...wild); // what satellites see lies under everything that people mapped
  for (let i = b.length - 1; i >= 0; i--) if (!b[i][0] && inWater(b[i], l, a)) { b.splice(i, 1); wrong++; }
  const cell = { v: 1, x, y, place: map ? map[x + '-' + y][0] : name, by, added: today, sources: [
    { name: 'OpenStreetMap contributors', license: 'ODbL-1.0', url: 'https://www.openstreetmap.org/copyright', date: (osm.date || today).slice(0, 10) },
    ...(release ? [{ name: 'Overture Maps Foundation (OpenStreetMap, Microsoft, Google Open Buildings, Esri)', license: 'ODbL-1.0', url: 'https://docs.overturemaps.org/attribution/', date: release.slice(0, 10) }] : []),
    ...(wild.length ? [COVER_SOURCE(release.slice(0, 10))] : [])
  ], names, b, r, a, l, t };
  const bad = checkCell(cell, `${x}-${y}`);
  if (bad.length) { console.error('Rejected by the rules:', bad.slice(0, 5)); process.exit(1); }
  const dir = path.join(ROOT, 'cells', `${x}-${y}`); fs.mkdirSync(dir, { recursive: true });
  const s = JSON.stringify(cell); fs.writeFileSync(path.join(dir, 'cell.json'), s); total += b.length;
  log(`  ${x}-${y}: ${b.length} buildings, ${r.length} roads, ${t.length / 2} trees, ${(s.length / 1024).toFixed(0)} KB`);
}
log(`\n${name}: ${cells.length} cells, ${total} buildings. ${wrong} false detections in water removed.`);
if (todo.size) { log('\nNamed buildings worth modelling by hand (details.json, see AGENTS.md):'); for (const [n, d] of [...todo].slice(0, 60)) log(`  ${n}  [${d[0]}]  ${d[1]},${d[2]}`); }
