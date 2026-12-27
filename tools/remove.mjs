// Takes a contribution off the map. Started by the owner's comment on its pull request:
//   /kaldir (or /remove)   removes the cells that pull request added
//   /engelle (or /block)   removes them and stops that account from contributing again
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { api, filesOf, publish, owner } from './github.mjs';
const { PR: pr, COMMENT = '', WHO } = process.env, ROOT = path.resolve(import.meta.dirname, '..');
const word = COMMENT.trim().split(/\s/)[0].toLocaleLowerCase('en').replace('ı', 'i');
const block = word === '/engelle' || word === '/block';
if (WHO !== owner || !/^\d+$/.test(pr || '') || !(block || word === '/kaldir' || word === '/kaldır' || word === '/remove')) { console.log('Not a command from the owner.'); process.exit(0); }
const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8' }).trim();

const p = await api(`pulls/${pr}`), gone = [];
if (p.merged_at) for (const f of await filesOf(pr)) {
  const m = /^cells\/(\d+-\d+)\/cell\.json$/.exec(f.filename); if (!m || f.status !== 'added') continue;
  const dir = path.join(ROOT, 'cells', m[1]); if (fs.existsSync(dir)) { fs.rmSync(dir, { recursive: true }); gone.push(m[1]); }
}
if (block && p.user.login !== owner) { const f = path.join(ROOT, 'blocked.json'), b = JSON.parse(fs.readFileSync(f, 'utf8')); if (!b.ids.includes(p.user.id)) b.ids.push(p.user.id); fs.writeFileSync(f, JSON.stringify(b) + '\n'); }
git('add', '-A', 'cells', 'blocked.json');
if (git('status', '--porcelain')) {
  git('-c', 'user.name=github-actions[bot]', '-c', 'user.email=41898282+github-actions[bot]@users.noreply.github.com', 'commit', '-qm', `Remove contribution #${pr}`);
  // main only takes commits that carry the check, so the commit goes to a side branch first and gets it there
  const sha = git('rev-parse', 'HEAD'), side = `remove-${pr}`;
  git('push', '-q', '--force', 'origin', `HEAD:refs/heads/${side}`);
  await api(`statuses/${sha}`, 'POST', { state: 'success', context: 'cell-lock', description: 'Removal by the map owner' });
  git('push', '-q', 'origin', 'HEAD:refs/heads/main'); git('push', '-q', 'origin', '--delete', side); await publish();
}
if (!p.merged_at && p.state === 'open') await api(`pulls/${pr}`, 'PATCH', { state: 'closed' });
await api(`issues/${pr}/comments`, 'POST', { body: `${gone.length ? `Kaldırıldı: ${gone.length} hücre. Birkaç dakika içinde haritadan silinir.` : 'Haritada bu katkıya ait yer yok.'}${block ? ' Bu hesap artık katkı veremez.' : ''}` });
console.log({ gone, block });
