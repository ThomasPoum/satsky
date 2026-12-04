// Essai manuel après un changement du chargement des tuiles au sol. Environ 20 s par passage.
// node scripts/mesure-mars-rover.cjs <dépôt avant> <dépôt après> [nombre de paires]
// Utilise Chrome installé, à cache froid, avec le processeur ralenti six fois.
// Le relief et les photos des services distants sont simulés aux mêmes tailles et délais pour les deux versions.
const fs = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');
const { chromium, devices } = require('@playwright/test');

async function terrainImages(page) {
  const images = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    return ['base', 'detail', 'photo'].map(kind => {
      const size = kind === 'photo' ? 512 : 210;
      canvas.width = canvas.height = size;
      const pixels = ctx.createImageData(size, size);
      let seed = 113;
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const noise = kind === 'photo' ? (seed >>> 28) - 8 : 0;
        const v = Math.round(128 + 55 * Math.cos(x / 23) * Math.sin(y / 16)) + noise;
        pixels.data.set(kind === 'base' ? [27, v, 0, 255] : [v, v, v, 255], (y * size + x) * 4);
      }
      ctx.putImageData(pixels, 0, 0);
      return canvas.toDataURL(kind === 'photo' ? 'image/png' : 'image/webp').split(',')[1];
    });
  });
  return images.map(data => Buffer.from(data, 'base64'));
}

async function measure(browser, root) {
  const context = await browser.newContext({ ...devices['Pixel 7'], viewport: { width: 360, height: 640 }, deviceScaleFactor: 1.5 });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const [base, detail, photo] = await terrainImages(page);
  const header = Buffer.alloc(8 + 1365 * 12);
  header.write('MRE1');
  header.writeUInt32LE(1365, 4);
  for (let i = 0; i < 1365; i++) {
    const offset = 8 + 12 * i;
    header.writeUInt32LE(header.length + (i ? base.length : 0), offset);
    header.writeUInt32LE(i ? detail.length : base.length, offset + 4);
    header.writeUInt16LE(1, offset + 8);
  }
  const server = http.createServer(async (req, res) => {
    try {
      const file = new URL(req.url, 'http://localhost').pathname.slice(1);
      if (!/^(mars\/|icons\/|menu\.js$)/.test(file)) return res.writeHead(404).end();
      const body = await fs.readFile(path.join(root, file));
      const mime = { '.js': 'text/javascript', '.html': 'text/html', '.json': 'application/json', '.webp': 'image/webp' };
      res.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream' }).end(body);
    } catch { res.writeHead(404).end(); }
  });
  try {
    await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
    await context.route(/astro\.arcgis\.com|\.r2\.dev/, async route => {
      const range = route.request().headers().range;
      const body = !range ? photo : range.startsWith('bytes=0-') ? header
        : range.startsWith('bytes=' + header.length + '-') ? base : detail;
      await new Promise(resolve => setTimeout(resolve, range ? 160 : 240));
      await route.fulfill({ status: range ? 206 : 200, body, contentType: range ? 'application/octet-stream' : 'image/png' });
    });
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
    await page.goto('http://127.0.0.1:' + server.address().port + '/mars/index.html');
    await page.waitForFunction(() => window.mars?.stats.tiles > 0);
    const result = await page.evaluate(async () => {
      const m = window.mars, start = m.clock, gaps = { descente: [], conduite: [], regard: [], reprise: [] };
      const startMs = performance.now();
      let prev = startMs, flipped = false, firstGround = null, maxSpeed = 0;
      m.sun.speed = 0; m.sun.lon = -80;
      m.land(-13.8, -59.2, true);
      while (m.clock - start < 17) {
        const now = await new Promise(requestAnimationFrame), t = m.clock - start;
        const phase = m.walk.trans ? 'descente' : t < 10 ? 'conduite' : t < 13 ? 'regard' : 'reprise';
        if (now > prev) gaps[phase].push(now - prev);
        prev = now;
        if (firstGround === null && !m.walk.trans && m.tileUnder()?.l === 17) firstGround = (now - startMs) / 1000;
        if (m.walk.trans) continue;
        maxSpeed = Math.max(maxSpeed, parseInt(document.querySelector('#hSpeed').textContent) || 0);
        if (t < 6) { m.keys.add('KeyW'); m.keys.add('ShiftLeft'); }
        else if (t < 9.5) { m.keys.delete('KeyW'); m.keys.delete('ShiftLeft'); m.keys.add('KeyS'); }
        else if (t < 13) {
          m.keys.delete('KeyS'); m.keys.add('Space');
          if (!flipped) { m.walkLook(Math.PI, 0); flipped = true; }
        } else if (t < 15) {
          m.keys.delete('Space'); m.keys.add('KeyW'); m.keys.add('ShiftLeft'); m.keys.add('KeyD');
        } else {
          m.keys.delete('KeyW'); m.keys.delete('ShiftLeft'); m.keys.delete('KeyD'); m.keys.add('Space');
        }
      }
      const stats = {};
      for (const [phase, a] of Object.entries(gaps)) {
        a.sort((x, y) => x - y);
        stats[phase] = { images: a.length, p95ms: +a[Math.floor(a.length * .95)].toFixed(1), plusDe25ms: a.filter(v => v > 25).length };
      }
      return { stats, solFinEnSecondes: firstGround, tuileFinale: m.tileUnder(), vitesseMaxKmh: maxSpeed, vitesseFinale: document.querySelector('#hSpeed').textContent };
    });
    if (errors.length || !result.tuileFinale?.ctx || result.vitesseMaxKmh <= 0 || result.vitesseFinale !== '0 km/h') throw Error(JSON.stringify({ result, errors }));
    return result;
  } finally { await context.close(); server.close(); }
}

(async () => {
  const roots = process.argv.slice(2, 4), pairs = Number(process.argv[4] || 1);
  if (!roots.length || !Number.isInteger(pairs) || pairs < 1) throw Error('Indiquer un ou deux dossiers et un nombre de passages positif.');
  const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu'] });
  try {
    for (let i = 0; i < pairs; i++) for (const root of i % 2 ? [...roots].reverse() : roots) {
      console.log(JSON.stringify({ passage: i + 1, dossier: root, ...await measure(browser, path.resolve(root)) }));
    }
  } finally { await browser.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; });
