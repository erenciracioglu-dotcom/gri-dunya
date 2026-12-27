// Tries to walk and drive into water from many shores, in every direction, on the local build. Prints how often it got wet.
import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--lang=tr'] });
const spots = { 'Biga river': '40.2279,27.2411', 'Canakkale harbour': '40.1525,26.4030', 'Karabiga harbour': '40.4020,27.3040', 'Lapseki shore': '40.3460,26.6830', 'open sea': '40.4700,27.4500' };
try {
  const p = await b.newPage(); await p.setViewport({ width: 900, height: 600 }); const wait = ms => new Promise(r => setTimeout(r, ms));
  p.on('pageerror', e => console.log('PAGE ERROR', e.message));
  for (const [name, at] of Object.entries(spots)) {
    await p.goto('about:blank'); await p.goto((process.env.URL || 'http://localhost:5188/') + `#${at},700,200,40`); await p.waitForFunction('window.__gd && __gd.ready', { timeout: 60000 }).catch(() => console.log('slow'));
    for (const m of ['walk', 'car']) {
      const r = await p.evaluate(async m => {
        const g = __gd, nap = ms => new Promise(r => setTimeout(r, ms)); g.setMove('map'); await nap(150); g.setMove(m); await nap(300);
        if (document.body.dataset.move !== m) return 'not allowed here: ' + document.getElementById('card').innerText.replace(/\n/g, ' ');
        const o = { startsWet: g.wetAt(g.P.x, g.P.z, g.P.y), wetFrames: 0, frames: 0, blocked: 0, metres: 0 }; let lx = g.P.x, lz = g.P.z, still = 0;
        g.keys.add('KeyW'); g.keys.add('ShiftLeft'); const t0 = performance.now(); let turn = t0;
        while (performance.now() - t0 < 14000) {
          await new Promise(requestAnimationFrame); o.frames++; if (g.wetAt(g.P.x, g.P.z, m === 'car' ? g.ride.y : g.P.y)) o.wetFrames++;
          const d = Math.hypot(g.P.x - lx, g.P.z - lz); o.metres += d; lx = g.P.x; lz = g.P.z; still = d < 0.002 ? still + 1 : 0;
          if (still === 12) { o.blocked++; if (m === 'car') { g.keys.delete('KeyW'); g.keys.add('KeyS'); g.keys.add(o.blocked % 2 ? 'KeyA' : 'KeyD'); await nap(1300); g.keys.delete('KeyS'); g.keys.delete('KeyA'); g.keys.delete('KeyD'); g.keys.add('KeyW'); lx = g.P.x; lz = g.P.z; still = 0; } }
          if (m === 'walk' && performance.now() - turn > 1500) { turn = performance.now(); g.keys.add('KeyQ'); await nap(330); g.keys.delete('KeyQ'); }
        }
        g.keys.clear(); o.metres = Math.round(o.metres); return o;
      }, m); console.log(name, m, JSON.stringify(r));
    }
  }
} finally { await b.close(); }
