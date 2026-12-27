// What may enter the map. Pure data in, list of problems out. Nothing here ever runs contributed content.
import { U, N, AREA, KIND, ROAD, WALLS, ROOFS } from '../src/geo.js';

export const LIMITS = { cellBytes: 6e6, detailBytes: 1e6, cellsPerPR: 16 };
export const LICENSES = ['ODbL-1.0', 'CC0-1.0', 'CC-BY-4.0', 'CC-BY-3.0', 'CC-BY-SA-4.0', 'CC-BY-SA-3.0', 'PDDL-1.0', 'public-domain', 'own-work'];
export const SHAPES = ['box', 'cylinder', 'cone', 'dome', 'gable', 'hip', 'vault', 'beam'];
const NICK = /^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,38}$/u;
const TEXT = /^[^<>\u0000-\u001f\u202a-\u202e\u2066-\u2069]*$/;
const DATE = /^\d{4}-\d\d-\d\d$/;
const ADDRESS = /https?:|www\.|\.(com|net|org|io|xyz|ru|tr)\b/i; // no advertising in names
const BANNED = /google (maps|earth|street|3d|map tiles)|street ?view|bing maps|apple maps|yandex/i;

const isInt = (v, a, b) => Number.isInteger(v) && v >= a && v <= b;
const isNum = (v, a, b) => typeof v === 'number' && Number.isFinite(v) && v >= a && v <= b;
const text = (v, n) => typeof v === 'string' && v.length <= n && TEXT.test(v);
const color = (v, t) => isInt(v, 0, t.length - 1) || (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v));
const url = v => { try { return typeof v === 'string' && v.length < 300 && TEXT.test(v) && new URL(v).protocol === 'https:'; } catch { return false; } };
const pts = (r, min, a, b) => Array.isArray(r) && r.length >= min && r.length <= 8000 && r.length % 2 === 0 && r.every(v => isInt(v, a, b));
const keys = (o, req, opt, where, out) => {
  if (!o || typeof o !== 'object' || Array.isArray(o)) { out.push(`${where}: not an object`); return false; }
  for (const k of req) if (!(k in o)) out.push(`${where}: "${k}" is missing`);
  for (const k of Object.keys(o)) if (!req.includes(k) && !opt.includes(k)) out.push(`${where}: unknown field "${k.slice(0, 30)}"`);
  return req.every(k => k in o);
};
const checkSources = (s, where, out) => {
  if (!Array.isArray(s) || !s.length || s.length > 12) return out.push(`${where}: at least one source is needed`);
  for (const q of s) {
    if (!keys(q, ['name', 'license'], ['url', 'date', 'note'], where + ' source', out)) continue;
    if (!text(q.name, 160)) out.push(`${where}: bad source name`);
    if (!LICENSES.includes(q.license)) out.push(`${where}: licence "${String(q.license).slice(0, 30)}" is not on the open list`);
    if (q.url !== undefined && !url(q.url)) out.push(`${where}: source address must be https`);
    if (q.date !== undefined && !DATE.test(q.date)) out.push(`${where}: bad source date`);
    if (q.note !== undefined && !text(q.note, 300)) out.push(`${where}: bad source note`);
    if (BANNED.test(`${q.name} ${q.url} ${q.note}`)) out.push(`${where}: closed map services cannot be a source`);
  }
};
const each = (list, max, where, out, ok) => {
  if (!Array.isArray(list) || list.length > max) return out.push(`${where}: list missing or longer than ${max}`);
  for (let i = 0; i < list.length; i++) if (!ok(list[i])) { out.push(`${where}[${i}]: invalid entry`); if (out.length > 30) return; }
};
const parseId = id => { const m = /^(0|[1-9]\d{0,4})-(0|[1-9]\d{0,4})$/.exec(id); return m && +m[1] < N && +m[2] < N ? [+m[1], +m[2]] : null; };

export function checkCell(c, id) {
  const out = [], w = `cells/${id}`;
  if (!keys(c, ['v', 'x', 'y', 'place', 'by', 'added', 'sources', 'names', 'b', 'r', 'a', 'l', 't'], ['link'], w, out)) return out;
  const p = parseId(id);
  if (!p || c.v !== 1 || c.x !== p[0] || c.y !== p[1]) out.push(`${w}: folder name and x/y do not match`);
  if (ADDRESS.test(c.place) || ADDRESS.test(c.by)) out.push(`${w}: no web addresses in the place or the name`);
  if (!text(c.place, 60) || !c.place.trim()) out.push(`${w}: bad place name`);
  if (typeof c.by !== 'string' || !NICK.test(c.by)) out.push(`${w}: "by" must be a simple name, at most 39 characters`);
  if (c.link !== undefined && !url(c.link)) out.push(`${w}: link must be https`);
  if (!DATE.test(c.added)) out.push(`${w}: bad date`);
  checkSources(c.sources, w, out);
  each(c.names, 5000, w + ' names', out, n => text(n, 80));
  const L = -U, H = 2 * U;
  each(c.b, 25000, w + ' b', out, b => Array.isArray(b) && (b.length === 9 || (b.length === 10 && Array.isArray(b[9]) && b[9].length > 0 && b[9].length <= 40 && b[9].every(r => pts(r, 6, L, H)))) && (b[0] === 0 || /^[wrn]\d{1,14}$/.test(b[0])) && isInt(b[1], 10, 9000) && isInt(b[2], 0, 2) && isInt(b[3], 0, KIND.length - 1) && isInt(b[4], 0, 1) && color(b[5], WALLS) && color(b[6], ROOFS) && isInt(b[7], -1, c.names.length - 1) && pts(b[8], 6, L, H) && centred(b[8]));
  each(c.r, 20000, w + ' r', out, r => Array.isArray(r) && r.length === 3 && isInt(r[0], 0, ROAD.length - 1) && isInt(r[1], 5, 600) && pts(r[2], 4, L, H));
  each(c.a, 8000, w + ' a', out, a => Array.isArray(a) && a.length >= 2 && isInt(a[0], 0, AREA.length - 1) && a.slice(1).every(r => pts(r, 6, L, H)));
  each(c.l, 4000, w + ' l', out, l => Array.isArray(l) && l.length === 2 && isInt(l[0], 5, 3000) && pts(l[1], 4, L, H));
  if (!Array.isArray(c.t) || c.t.length > 60000 || c.t.length % 2 || !c.t.every(v => isInt(v, 0, U))) out.push(`${w} t: bad tree list`);
  return out;
}
const centred = r => { let x = 0, y = 0; for (let i = 0; i < r.length; i += 2) { x += r[i]; y += r[i + 1]; } x /= r.length / 2; y /= r.length / 2; return x > -600 && y > -600 && x < U + 600 && y < U + 600; };

export function checkDetails(d, id) {
  const out = [], w = `cells/${id}/details`;
  if (!parseId(id)) out.push(`${w}: bad folder name`);
  if (!keys(d, ['v', 'by', 'models'], ['ground', 'fix'], w, out)) return out;
  if (d.ground !== undefined && !(Array.isArray(d.ground) && d.ground.length <= 20 && d.ground.every(g => g && Object.keys(g).sort().join() === 'edge,p,y' && isNum(g.y, 0, 5000) && isNum(g.edge, 1, 300) && pts(g.p, 6, -U, 2 * U) && g.p.length <= 400))) out.push(`${w}: bad ground`);
  if (d.fix !== undefined && !(Array.isArray(d.fix) && d.fix.length <= 5000)) out.push(`${w}: bad fix`);
  else for (const [i, f] of (d.fix || []).entries()) {
    const k = `${w} fix ${i}`, tint = (v, n) => v === undefined || isInt(v, 0, n - 1) || (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)), yes = v => v === undefined || typeof v === 'boolean'; if (out.length > 30) break;
    if (!keys(f, ['at'], ['floors', 'kind', 'roof', 'wall', 'tiles', 'shop', 'balcony', 'gone', 'name'], k, out)) continue;
    if (!(Array.isArray(f.at) && f.at.length === 2 && f.at.every(v => isInt(v, -600, U + 600)))) out.push(`${k}: "at" is a point inside the building, in cell units`);
    if ((f.floors !== undefined && !isInt(f.floors, 1, 60)) || (f.kind !== undefined && !isInt(f.kind, 0, 5)) || (f.roof !== undefined && !isInt(f.roof, 0, 1)) || !tint(f.wall, 14) || !tint(f.tiles, 8) || !yes(f.shop) || !yes(f.balcony) || !yes(f.gone)) out.push(`${k}: bad value`);
    if (f.name !== undefined && (!text(f.name, 80) || ADDRESS.test(f.name))) out.push(`${k}: bad name`);
  }
  if (d.v !== 1) out.push(`${w}: v must be 1`);
  if (typeof d.by !== 'string' || !NICK.test(d.by)) out.push(`${w}: bad "by"`);
  if (!Array.isArray(d.models) || d.models.length > 400) { out.push(`${w}: at most 400 models`); return out; }
  let parts = 0;
  d.models.forEach((m, i) => {
    const k = `${w} model ${i}`;
    if (!keys(m, ['name', 'at', 'sources', 'certainty', 'parts'], ['turn', 'replaces', 'note', 'drive'], k, out)) return;
    if (ADDRESS.test(m.name) || ADDRESS.test(m.note)) out.push(`${k}: no web addresses in the name or note`);
    if (!text(m.name, 80)) out.push(`${k}: bad name`);
    if (m.note !== undefined && !text(m.note, 400)) out.push(`${k}: bad note`);
    if (!Array.isArray(m.at) || m.at.length !== 2 || !m.at.every(v => isInt(v, 0, U))) out.push(`${k}: "at" must be inside the cell`);
    if (m.turn !== undefined && !isNum(m.turn, -360, 360)) out.push(`${k}: bad turn`);
    if (!['measured', 'photo', 'symbolic'].includes(m.certainty)) out.push(`${k}: certainty is measured, photo or symbolic`);
    if (m.replaces !== undefined && !(Array.isArray(m.replaces) && m.replaces.length < 40 && m.replaces.every(v => /^[wrn]\d{1,14}$/.test(v)))) out.push(`${k}: bad replaces`);
    checkSources(m.sources, k, out);
    if (m.drive !== undefined && !(Array.isArray(m.drive) && m.drive.length <= 20 && m.drive.every(d => d && /^(bare,)?p,w$/.test(Object.keys(d).sort().join()) && (d.bare === undefined || d.bare === true) && isNum(d.w, 3, 40) && Array.isArray(d.p) && d.p.length > 1 && d.p.length <= 400 && d.p.every(q => Array.isArray(q) && q.length === 3 && q.every(v => isNum(v, -1500, 1500)))))) out.push(`${k}: bad drive`);
    if (!Array.isArray(m.parts) || !m.parts.length || m.parts.length > 3000) return out.push(`${k}: 1 to 3000 parts`);
    parts += m.parts.length;
    m.parts.forEach((p, j) => {
      const q = `${k} part ${j}`; if (out.length > 30) return;
      if (!keys(p, ['shape', 'pos', 'size', 'color'], ['turn', 'windows', 'top', 'to', 'glow'], q, out)) return;
      if (p.glow !== undefined && p.glow !== true) out.push(`${q}: glow is true or left out`);
      if ((p.shape === 'beam') !== (p.to !== undefined) || (p.to !== undefined && !(Array.isArray(p.to) && p.to.length === 3 && p.to.every(v => isNum(v, -1500, 1500))))) out.push(`${q}: a beam, and only a beam, needs "to"`);
      if (p.top !== undefined && !((p.shape === 'box' || p.shape === 'cylinder') && isNum(p.top, 0, 3))) out.push(`${q}: bad top`);
      if (!SHAPES.includes(p.shape)) out.push(`${q}: unknown shape`);
      if (!Array.isArray(p.pos) || p.pos.length !== 3 || !p.pos.every(v => isNum(v, -1500, 1500))) out.push(`${q}: bad pos`);
      if (!Array.isArray(p.size) || p.size.length !== 3 || !p.size.every(v => isNum(v, 0.02, 900))) out.push(`${q}: bad size`);
      if (typeof p.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(p.color)) out.push(`${q}: bad color`);
      if (p.turn !== undefined && !isNum(p.turn, -360, 360)) out.push(`${q}: bad turn`);
      if (p.windows !== undefined && typeof p.windows !== 'boolean') out.push(`${q}: windows is true or false`);
    });
  });
  if (parts > 20000) out.push(`${w}: more than 20000 parts`);
  return out;
}

// The lock. `files` = [{filename, status}], `taken` = Set of cell ids already on the map.
export function checkScope(files, taken) {
  const out = [], ids = new Map();
  for (const f of files) {
    const m = /^cells\/((?:0|[1-9]\d{0,4})-(?:0|[1-9]\d{0,4}))\/(cell|details)\.json$/.exec(f.filename);
    if (!m) { out.push(`${f.filename}: outside contributors can only add files under cells/`); continue; }
    if (taken.has(m[1])) { out.push(`${f.filename}: this cell is already on the map and is locked`); continue; }
    if (f.status !== 'added') { out.push(`${f.filename}: only new files are accepted (this one is "${f.status}")`); continue; }
    if (!ids.has(m[1])) ids.set(m[1], new Set()); ids.get(m[1]).add(m[2]);
  }
  for (const [id, s] of ids) if (!s.has('cell')) out.push(`cells/${id}: cell.json is missing`);
  if (ids.size > LIMITS.cellsPerPR) out.push(`At most ${LIMITS.cellsPerPR} cells in one contribution`);
  if (!files.length) out.push('No files');
  return { problems: out, ids: [...ids.keys()] };
}
