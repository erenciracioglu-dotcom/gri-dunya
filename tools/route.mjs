// Lists the grey cells along the road between places, so two towns can be joined:
//   node tools/route.mjs 40.2280,27.2420 40.3440,26.6850 [more points]
// Prints them as x-y,x-y for add.mjs --cells
import fs from 'node:fs';
import path from 'node:path';
import { lon2x, lat2y } from '../src/geo.js';
const pts = process.argv.slice(2).filter(a => /^-?[\d.]+,-?[\d.]+$/.test(a)).map(a => a.split(',').map(Number));
if (pts.length < 2) { console.error('Give at least two points as lat,lon'); process.exit(1); }
const r = await fetch(`https://router.project-osrm.org/route/v1/driving/${pts.map(p => p[1] + ',' + p[0]).join(';')}?overview=full&geometries=geojson`, { headers: { 'User-Agent': 'gri-dunya/0.1' } });
const j = await r.json(); if (j.code !== 'Ok') throw new Error('No route: ' + j.code);
const g = j.routes[0].geometry.coordinates.map(([lo, la]) => [lon2x(lo), lat2y(la)]), out = new Set(), M = 0.12; // cells the road almost touches count too
for (let i = 1; i < g.length; i++) { const [a, b] = [g[i - 1], g[i]], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) * 20) || 1; for (let k = 0; k <= n; k++) { const x = a[0] + ((b[0] - a[0]) * k) / n, y = a[1] + ((b[1] - a[1]) * k) / n; for (const [p, q] of [[0, 0], [M, 0], [-M, 0], [0, M], [0, -M]]) out.add(Math.floor(x + p) + '-' + Math.floor(y + q)); } }
const root = path.resolve(import.meta.dirname, '../cells');
console.log([...out].filter(c => !fs.existsSync(path.join(root, c))).join(','));
console.error(`${(j.routes[0].distance / 1000).toFixed(1)} km`);
