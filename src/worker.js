import { buildCell, buildFar, picture, land, surface, forget } from './build.js';
const jobs = { cell: buildCell, far: buildFar, picture, land, surface, forget };
const parcels = (v, out = []) => { if (v instanceof ImageBitmap) out.push(v); else if (ArrayBuffer.isView(v)) out.push(v.buffer); else if (v && typeof v === 'object' && !Array.isArray(v)) for (const k in v) if (k !== 'cell' && k !== 'details') parcels(v[k], out); return out; };
onmessage = async ({ data: [id, job, args] }) => { try { const r = await jobs[job](...args); if (id) postMessage([id, r], [...new Set(parcels(r))]); } catch (e) { postMessage([id, null, e.message]); } };
