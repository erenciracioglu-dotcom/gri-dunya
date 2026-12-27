// Checks every open pull request, always from the main branch's own copy of this file.
// Contributed files are fetched as plain data; nothing from the pull request is executed.
import fs from 'node:fs';
import path from 'node:path';
import { checkCell, checkDetails, checkScope, LIMITS } from './rules.mjs';

const { GITHUB_TOKEN: token, REPO: repo, OWNER: owner, MAIN: main = '' } = process.env;
const ROOT = path.resolve(import.meta.dirname, '..');
const api = async (url, init = {}) => {
  const r = await fetch(url.startsWith('http') ? url : `https://api.github.com/repos/${repo}/${url}`, { ...init, headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...init.headers } });
  if (!r.ok) throw new Error(`GitHub ${r.status} on ${url}`);
  return r;
};
const stamp = ` (main ${main.slice(0, 7)})`;
const open = await (await api('pulls?state=open&base=main&per_page=100')).json();
for (const { number } of open) await check(number).catch(e => { console.log(`#${number}: ${e.message}`); process.exitCode = 1; });
console.log(`${open.length} open pull requests.`);

async function check(pr) {
const p = await (await api(`pulls/${pr}`)).json(), sha = p.head.sha;
const before = (await (await api(`commits/${sha}/statuses?per_page=100`)).json()).find(t => t.context === 'cell-lock');
if (before?.description?.endsWith(stamp)) return console.log(`#${pr}: already checked`);
const status = (state, description) => api(`statuses/${sha}`, { method: 'POST', body: JSON.stringify({ state, description: description.slice(0, 138 - stamp.length) + stamp, context: 'cell-lock' }) });

let problems = [], ids = [], files = [];
try {
  const mine = p.user.login === owner && p.head.repo?.full_name === repo && !p.title.startsWith('[test]');
  for (let page = 1; page <= 10; page++) { const f = await (await api(`pulls/${pr}/files?per_page=100&page=${page}`)).json(); files.push(...f); if (f.length < 100) break; }
  if (files.length !== p.changed_files) problems.push('Too many files to check');
  if (mine) console.log('Pull request by the map owner: the lock does not apply.');
  else {
    const dir = path.join(ROOT, 'cells'), taken = new Set(fs.existsSync(dir) ? fs.readdirSync(dir) : []);
    const s = checkScope(files, taken); problems.push(...s.problems); ids = s.ids;
  }
  if (!problems.length) for (const f of files) {
    const m = /^cells\/(\d+-\d+)\/(cell|details)\.json$/.exec(f.filename); if (!m || f.status === 'removed') continue;
    const blob = await (await api(`git/blobs/${f.sha}`)).json();
    if (blob.size > (m[2] === 'cell' ? LIMITS.cellBytes : LIMITS.detailBytes)) { problems.push(`${f.filename}: too big`); continue; }
    let d; try { d = JSON.parse(Buffer.from(blob.content, 'base64').toString('utf8')); } catch { problems.push(`${f.filename}: not valid JSON`); continue; }
    problems.push(...(m[2] === 'cell' ? checkCell : checkDetails)(d, m[1]));
  }
} catch (e) { problems.push('The check could not finish: ' + e.message); }

const ok = !problems.length;
await status(ok ? 'success' : 'failure', ok ? 'New cells only, data is valid' : problems[0]);
const plain = s => s.replace(/[`<>@\r\n]/g, ' ').slice(0, 300);
const mark = '<!-- cell-lock -->', body = `${mark}\n${ok ? `**Checks passed.** ${ids.length ? `New cells: ${ids.join(', ')}. ` : ''}The map owner will take a look and merge.` : `**Not ready yet.**\n\n${problems.slice(0, 20).map(q => `- \`${plain(q)}\``).join('\n')}\n\nOnly cells that are still grey can be added. See AGENTS.md.`}`;
const old = (await (await api(`issues/${pr}/comments?per_page=100`)).json()).find(c => c.body?.startsWith(mark) && c.user?.type === 'Bot');
await api(old ? `issues/comments/${old.id}` : `issues/${pr}/comments`, { method: old ? 'PATCH' : 'POST', body: JSON.stringify({ body }) });
console.log(`#${pr}: ${ok ? 'PASS' : problems.join('\n')}`);
}
