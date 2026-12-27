// Checks every open pull request and publishes the good ones, always from the main branch's own copy of this file.
// Contributed files are fetched as plain data; nothing from a pull request is executed.
import fs from 'node:fs';
import path from 'node:path';
import { checkCell, checkDetails, checkScope, LIMITS } from './rules.mjs';
import { checkTruth } from './truth.mjs';
import { api, filesOf, publish, repo, owner } from './github.mjs';
import { x2lon, y2lat } from '../src/geo.js';

const DAY = 864e5, PER_PERSON = 2, PER_DAY = 12, MIN_AGE = 7, PR_BYTES = 25e6, SITE_BYTES = 700e6;
const { MAIN = '', AUTO_PUBLISH = '' } = process.env, stamp = ` (main ${MAIN.slice(0, 7)})`, site = `https://${owner}.github.io/${repo.split('/')[1]}/`;
const ROOT = path.resolve(import.meta.dirname, '..'), CELLS = path.join(ROOT, 'cells');
const taken = new Set(fs.existsSync(CELLS) ? fs.readdirSync(CELLS) : []), blocked = new Set(JSON.parse(fs.readFileSync(path.join(ROOT, 'blocked.json'), 'utf8')).ids);
const same = s => s.normalize('NFKC').toLocaleLowerCase('en').replace(/[^\p{L}\p{N}]/gu, '');
const nicks = new Map(); let size = 0; // credited name -> login, or one of its cells to look the login up
for (const id of taken) { const f = path.join(CELLS, id, 'cell.json'); size += fs.statSync(f).size; nicks.set(same(JSON.parse(fs.readFileSync(f, 'utf8')).by), { cell: id }); }
const plain = s => String(s).replace(/[`<>@\r\n[\]()]/g, ' ').slice(0, 300);
const holder = async n => {
  const h = nicks.get(same(n)); if (!h) return null;
  if (!h.login) { const c = await api(`commits?path=cells/${h.cell}/cell.json&per_page=100`); h.login = c[c.length - 1]?.author?.login || '?'; }
  return h.login;
};

const open = await api('pulls?state=open&base=main&sort=created&direction=asc&per_page=100');
const recent = (await api('pulls?state=closed&base=main&sort=updated&direction=desc&per_page=100')).filter(p => p.merged_at && Date.now() - new Date(p.merged_at) < DAY && p.user.login !== owner);
let live = 0;
for (const { number } of open) await check(number).catch(e => { console.log(`#${number}: ${e.message}`); process.exitCode = 1; });
if (live) await publish();
console.log(`${open.length} open pull requests, ${live} published.`);

async function check(pr) {
  const p = await api(`pulls/${pr}`), sha = p.head.sha, mine = p.user.login === owner && !p.title.startsWith('[test]');
  const before = (await api(`commits/${sha}/statuses?per_page=100`)).find(t => t.context === 'cell-lock');
  if (before?.state === 'failure' && before.description?.endsWith(stamp)) return console.log(`#${pr}: already checked`);
  let problems = [], ids = [], cells = [], bytes = 0, models = 0;
  const files = await filesOf(pr);
  if (files.length !== p.changed_files) problems.push('Too many files to check');
  if (blocked.has(p.user.id)) problems.push('This account cannot contribute here');
  if (!mine) { const s = checkScope(files, taken); problems.push(...s.problems); ids = s.ids; }
  if (!problems.length) for (const f of files) {
    const m = /^cells\/(\d+-\d+)\/(cell|details)\.json$/.exec(f.filename); if (!m || f.status === 'removed') continue;
    const blob = await api(`git/blobs/${f.sha}`); bytes += blob.size;
    if (blob.size > (m[2] === 'cell' ? LIMITS.cellBytes : LIMITS.detailBytes)) { problems.push(`${f.filename}: too big`); continue; }
    let d; try { d = JSON.parse(Buffer.from(blob.content, 'base64').toString('utf8')); } catch { problems.push(`${f.filename}: not valid JSON`); continue; }
    const bad = (m[2] === 'cell' ? checkCell : checkDetails)(d, m[1]); problems.push(...bad);
    if (bad.length || mine) continue;
    const who = await holder(d.by); if (who && who !== p.user.login) problems.push(`${f.filename}: the name "${d.by}" belongs to another contributor, please pick a different one`);
    if (m[2] === 'details') { models += d.models.length; continue; }
    if (d.link && d.link !== `https://github.com/${p.user.login}`) problems.push(`${f.filename}: link can only be your own GitHub page`);
    problems.push(...await checkTruth(d)); cells.push(d);
  }
  if (bytes > PR_BYTES) problems.push('More than 25 MB in one contribution; please split it');
  const ok = !problems.length, said = `${ok ? 'New cells only, data is valid' : problems[0]}`.slice(0, 138 - stamp.length) + stamp;
  if (before?.description !== said || before.state !== (ok ? 'success' : 'failure')) await api(`statuses/${sha}`, 'POST', { state: ok ? 'success' : 'failure', description: said, context: 'cell-lock' });
  if (mine) return console.log(`#${pr}: owner, ${ok ? 'valid' : problems.join('; ')}`);
  if (!ok) return say(pr, `**Not ready yet.**\n\n${problems.slice(0, 20).map(q => `- \`${plain(q)}\``).join('\n')}\n\nFix the files and push again; it is checked again by itself. See AGENTS.md.`, problems.join('; '));

  const age = (Date.now() - new Date((await api(`../../users/${p.user.login}`)).created_at)) / DAY;
  const wait = AUTO_PUBLISH === 'off' ? 'Automatic publishing is paused at the moment. This goes live when it is switched on again.'
    : age < MIN_AGE ? `Your GitHub account is very new. This goes live by itself when the account is ${MIN_AGE} days old.`
    : recent.filter(r => r.user.id === p.user.id).length >= PER_PERSON ? `${PER_PERSON} contributions per person go live each day. This one follows by itself within a day.`
    : recent.length >= PER_DAY ? 'Many places went live today. This one follows by itself within a day.'
    : size + bytes > SITE_BYTES ? 'The map is nearly full and needs more room first.' : null;
  if (wait) return say(pr, `**Checks passed.** ${wait}`, 'waiting');

  // `sha` makes GitHub refuse if anything was pushed after the files were read above
  const merge = () => api(`pulls/${pr}/merge`, 'PUT', { sha, merge_method: 'squash', commit_title: `Add ${plain(cells[0].place)} (#${pr})`, commit_message: '' });
  try { await merge().catch(async () => { await new Promise(r => setTimeout(r, 6000)); await merge(); }); }
  catch (e) { return say(pr, '**Checks passed, but publishing did not work yet.** It is tried again by itself. If this message stays, please update your branch.', e.message); }
  ids.forEach(i => taken.add(i)); cells.forEach(c => nicks.set(same(c.by), { login: p.user.login })); size += bytes; live++; recent.push(p);
  const big = cells.reduce((a, b) => (b.b.length > a.b.length ? b : a)), at = `${y2lat(big.y + 0.5).toFixed(4)},${x2lon(big.x + 0.5).toFixed(4)}`, n = cells.reduce((s, c) => s + c.b.length, 0);
  await say(pr, `**Published.** ${plain(cells[0].place)}, credited to ${plain(cells[0].by)}: ${ids.length} cells, ${n} buildings${models ? `, ${models} hand-made models` : ''}. It is on the map in a few minutes: ${site}#${at},1500,200,40\n\nThank you!\n\n---\n@${owner} Yeni yer yayınlandı. Uygunsuzsa bu yoruma cevap ver: \`/kaldir\` yeri siler, \`/engelle\` hem siler hem bu kişiyi engeller.`, 'PUBLISHED');
}
async function say(pr, text, note) {
  const mark = '<!-- cell-lock -->', body = `${mark}\n${text}`, old = (await api(`issues/${pr}/comments?per_page=100`)).find(c => c.body?.startsWith(mark) && c.user?.type === 'Bot');
  // A new comment when it goes live, because editing an old one notifies nobody
  if (!old || text.startsWith('**Published')) await api(`issues/${pr}/comments`, 'POST', { body }); else if (old.body !== body) await api(`issues/comments/${old.id}`, 'PATCH', { body });
  console.log(`#${pr}: ${note}`);
}
