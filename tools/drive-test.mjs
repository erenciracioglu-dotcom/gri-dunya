// Drives, walks and flies the local build with real key presses, and writes pictures to shots/.
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--lang=tr'] });
fs.mkdirSync('shots', { recursive: true });
try {
  const p = await b.newPage(); await p.setViewport({ width: 1600, height: 900 }); const wait = ms => new Promise(r => setTimeout(r, ms));
  p.on('console', c => /error|warn/.test(c.type()) && console.log(c.type(), c.text())); p.on('pageerror', e => console.log('PAGE ERROR', e.message));
  await p.goto((process.env.URL || 'http://localhost:5188/') + '#40.2279,27.2411,600,200,40'); await p.waitForFunction('window.__gd && __gd.ready', { timeout: 40000 });
  const at = () => p.evaluate(() => { const g = window.__gd; return { x: +g.P.x.toFixed(1), z: +g.P.z.toFixed(1), kmh: Math.round(g.ride.v * 3.6), cam: g.camera.position.toArray().map(Math.round) }; }), shot = n => p.screenshot({ path: `shots/${n}.jpg`, type: 'jpeg', quality: 80 });
  const cam = async () => (await at()).cam.join();
  let c0 = await cam(); await p.mouse.move(800, 450); await p.mouse.down({ button: 'left' }); await p.mouse.move(1000, 450, { steps: 8 }); await p.mouse.up({ button: 'left' }); await wait(700);
  const h1 = await p.evaluate('location.hash'); console.log('left drag', c0, '->', await cam(), h1);
  c0 = await cam(); await p.mouse.down({ button: 'right' }); await p.mouse.move(800, 450, { steps: 8 }); await p.mouse.up({ button: 'right' }); await wait(1200); console.log('right drag', c0, '->', await cam(), await p.evaluate('location.hash'));
  await p.keyboard.press('Digit4'); await wait(800); console.log('car', await at()); await shot('araba0');
  await p.keyboard.down('KeyW'); await wait(2600); await shot('araba1'); console.log('gas', await at()); await p.keyboard.down('KeyD'); await wait(1500); await p.keyboard.up('KeyD'); await wait(2500); console.log('later', await at()); await shot('araba2'); await p.keyboard.up('KeyW');
  await p.keyboard.press('KeyR'); await p.keyboard.press('KeyV'); await wait(600); await shot('araba3'); await p.keyboard.press('KeyV');
  await p.click('#dusk'); await wait(900); await shot('araba4'); await p.click('#dusk');
  await p.keyboard.press('Digit3'); const w0 = await at(); await p.keyboard.down('KeyW'); await wait(2000); await p.keyboard.up('KeyW'); console.log('walk', w0, await at()); await shot('yuru');
  await p.keyboard.press('Digit2'); await p.keyboard.down('KeyE'); await p.keyboard.down('KeyW'); await wait(2500); await p.keyboard.up('KeyE'); await p.keyboard.up('KeyW'); console.log('fly', await at()); await shot('ucus');
  await p.keyboard.press('Digit1'); await wait(500); console.log('map', await cam(), JSON.stringify(await p.evaluate('__gd.info')));
  const fps = await p.evaluate(() => new Promise(r => { __gd.setMove('car'); __gd.keys.add('KeyW'); let n = 0; const t = performance.now(), f = () => { n++; performance.now() - t < 3000 ? requestAnimationFrame(f) : (__gd.keys.clear(), r(Math.round(n / 3))); }; f(); })); console.log('fps while driving', fps);
} finally { await b.close(); }
