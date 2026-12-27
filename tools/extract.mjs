// For many cells at once: cuts OpenStreetMap data for a region out of a Geofabrik .osm.pbf file, so that add.mjs does
// not have to ask the public Overpass servers. Writes .cache/osm-<box>.json for every 16x16 block touching the box.
//   node --max-old-space-size=20000 tools/extract.mjs file.osm.pbf x0-y0-x1-y1 2026-12-26
import fs from 'node:fs';
import { DuckDBInstance } from '@duckdb/node-api';
import { lon2x, lat2y, x2lon, y2lat } from '../src/geo.js';
const [file, box, date] = process.argv.slice(2), [X0, Y0, X1, Y1] = box.split('-').map(Number), B = 16;
const bx0 = Math.floor(X0 / B), by0 = Math.floor(Y0 / B), bx1 = Math.ceil(X1 / B), by1 = Math.ceil(Y1 / B);
const [w, e, n, s] = [x2lon(bx0 * B), x2lon(bx1 * B), y2lat(by0 * B), y2lat(by1 * B)], t0 = Date.now(), say = m => console.log(((Date.now() - t0) / 1000).toFixed(0) + ' s', m);
const db = '.cache/extract.duckdb'; for (const f of [db, db + '.wal']) fs.rmSync(f, { force: true });
const c = await (await DuckDBInstance.create(db)).connect(); await c.run("install spatial;load spatial;set preserve_insertion_order=false;set memory_limit='40GB'");
const src = `ST_ReadOSM('${file.replaceAll('\\', '/')}')`;
await c.run(`create table near as select id from ${src} where kind='node' and lon between ${w} and ${e} and lat between ${s} and ${n}`); say('nodes in the box');
const T = k => `tags['${k}'] is not null`, want = `(${['building', 'highway', 'waterway', 'landuse', 'leisure', 'amenity'].map(T).join(' or ')} or tags['railway'] in ('rail','tram','light_rail') or tags['natural'] in ('wood','scrub','beach','sand','grassland') or tags['place']='square')`;
await c.run(`create table w0 as select id, tags, refs from ${src} where kind='way' and tags is not null and ${want}`); say('tagged ways');
await c.run(`create table w1 as select * from w0 where id in (select distinct r.id from (select id, unnest(refs) ref from w0) r semi join near on near.id = r.ref)`); await c.run('drop table w0');
await c.run(`create table rel as select id, tags, refs, ref_roles from ${src} where kind='relation' and tags is not null and tags['building'] is not null`);
await c.run(`create table w2 as select id, refs from ${src} where kind='way' and id in (select unnest(refs) from rel) and id not in (select id from w1)`); say('building relations');
await c.run(`create table need as select distinct ref from (select unnest(refs) ref from w1 union all select unnest(refs) ref from w2)`);
await c.run(`create table pos as select id, lon, lat from ${src} where kind='node' and id in (select ref from need)`); say('node positions');
await c.run(`create table geo as select o.id, list({lon: p.lon, lat: p.lat} order by o.i) g from (select id, unnest(refs) ref, generate_subscripts(refs, 1) i from (select id, refs from w1 union all select id, refs from w2)) o join pos p on p.id = o.ref group by o.id`); say('shapes');
const blocks = new Map(), put = (el, a, b, x, y) => { for (let i = Math.max(bx0, Math.floor(lon2x(a) / B)); i <= Math.min(bx1 - 1, Math.floor(lon2x(x) / B)); i++) for (let j = Math.max(by0, Math.floor(lat2y(y) / B)); j <= Math.min(by1 - 1, Math.floor(lat2y(b) / B)); j++) { const k = i + '-' + j; if (!blocks.has(k)) blocks.set(k, []); blocks.get(k).push(el); } };
const bounds = g => { let a = 999, b = 999, x = -999, y = -999; for (const p of g) { a = Math.min(a, p.lon); x = Math.max(x, p.lon); b = Math.min(b, p.lat); y = Math.max(y, p.lat); } return [a, b, x, y]; };
const each = async (q, fn) => { const r = await c.stream(q); for (;;) { const ch = await r.fetchChunk(); if (!ch || !ch.rowCount) break; for (const row of ch.getRows()) fn(row); } };
const tagsOf = m => (typeof m === 'string' ? JSON.parse(m) : Object.fromEntries(m)), shape = v => (typeof v === 'string' ? JSON.parse(v) : v);
await each(`select w1.id, to_json(w1.tags)::varchar, to_json(geo.g)::varchar from w1 join geo using (id)`, ([id, t, g]) => { g = shape(g); put({ type: 'way', id: Number(id), tags: tagsOf(t), geometry: g }, ...bounds(g)); }); say('ways written');
const rels = new Map(); await each(`select r.id, to_json(r.tags)::varchar, r.role, to_json(geo.g)::varchar from (select id, tags, unnest(refs) ref, unnest(ref_roles) role from rel) r join geo on geo.id = r.ref`, ([id, t, role, g]) => { id = Number(id); if (!rels.has(id)) rels.set(id, { type: 'relation', id, tags: tagsOf(t), members: [] }); rels.get(id).members.push({ type: 'way', role: String(role), geometry: shape(g) }); });
for (const r of rels.values()) put(r, ...bounds(r.members.flatMap(m => m.geometry)));
await each(`select id, to_json(tags)::varchar, lon, lat from ${src} where kind='node' and tags is not null and (tags['natural']='tree' or tags['amenity']='place_of_worship') and lon between ${w} and ${e} and lat between ${s} and ${n}`, ([id, t, lon, lat]) => put({ type: 'node', id: Number(id), tags: tagsOf(t), lat, lon }, lon, lat, lon, lat));
for (const [k, elements] of blocks) { const [i, j] = k.split('-').map(Number), f = fs.openSync(`.cache/osm-${[i * B, j * B, i * B + B, j * B + B].join('-')}.json`, 'w'); fs.writeSync(f, `{"date":"${date}","elements":[`); for (let q = 0; q < elements.length; q += 5000) fs.writeSync(f, (q ? ',' : '') + elements.slice(q, q + 5000).map(v => JSON.stringify(v)).join()); fs.writeSync(f, ']}'); fs.closeSync(f); }
say(`${blocks.size} blocks, ${rels.size} building relations. Finished.`); process.exit(0);
