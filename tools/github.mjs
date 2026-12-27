// Small GitHub helper shared by guard.mjs and remove.mjs
export const { GITHUB_TOKEN: token, REPO: repo, OWNER: owner } = process.env;
export async function api(url, method = 'GET', body) {
  const r = await fetch(url.startsWith('../../') ? `https://api.github.com/${url.slice(6)}` : `https://api.github.com/repos/${repo}/${url}`, { method, body: body && JSON.stringify(body), headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' } });
  if (!r.ok) throw new Error(`GitHub ${r.status} on ${method} ${url}: ${(await r.text()).slice(0, 200)}`);
  return r.status === 204 ? null : r.json();
}
export async function filesOf(pr) {
  const all = []; for (let page = 1; page <= 10; page++) { const f = await api(`pulls/${pr}/files?per_page=100&page=${page}`); all.push(...f); if (f.length < 100) break; } return all;
}
// A merge or push made with the workflow's own token does not start other workflows, so the site build is started by hand
export const publish = () => api('actions/workflows/pages.yml/dispatches', 'POST', { ref: 'main' });
