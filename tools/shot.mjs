// Screenshots of the built site: node tools/shot.mjs name "#40.228,27.242,900,200,35" [walk|car|fly|dusk] [--mobile]
// Needs the local server (npm start) and Chrome. Set CHROME or URL to override.
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
const [name, hash = '', extra = ''] = process.argv.slice(2);
const chrome = process.env.CHROME || ['C:/Program Files/Google/Chrome/Application/chrome.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find(f => fs.existsSync(f));
const b = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--use-angle=default', '--enable-gpu', '--ignore-gpu-blocklist', '--lang=tr'] });
try {
  const p = await b.newPage(), m = process.argv.includes('--mobile');
  await p.setViewport(m ? { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { width: 1600, height: 900 });
  p.on('console', c => { if (/error|warn/.test(c.type())) console.log(c.type(), c.text()); }); p.on('pageerror', e => console.log('PAGE ERROR', e.message)); p.on('requestfailed', r => console.log('failed', r.url().slice(0, 120)));
  await p.goto((process.env.URL || 'http://localhost:5188/') + hash, { waitUntil: 'load' });
  await p.waitForFunction('window.__gd && window.__gd.ready', { timeout: 45000 }).catch(() => console.log('not ready in 45 s'));
  if (/^(walk|car|fly)$/.test(extra)) await p.evaluate(m => __gd.setMove(m), extra); if (extra === 'dusk') await p.evaluate('__gd.setDusk(true)');
  await new Promise(r => setTimeout(r, 1800));
  fs.mkdirSync('shots', { recursive: true }); await p.screenshot({ path: `shots/${name}.jpg`, type: "jpeg", quality: 82 }); console.log(JSON.stringify(await p.evaluate('__gd.info')));
} finally { await b.close(); }
