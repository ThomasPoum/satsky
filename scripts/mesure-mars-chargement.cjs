// Essai (pas un test) : chargement du détail près du sol à Valles, Gale et Jezero. Dure environ 2 min, dépend du réseau.
// À lancer à la main après un changement du chargement des tuiles (mars/mars.js : Node, netFetch, selectTiles).
// Page servie à la racine du dépôt (python3 -m http.server 8765), puis : node scripts/mesure-mars-chargement.cjs <dossier> <préfixe>
// BASE=http://localhost:8766 pour mesurer une autre copie. Chrome du système, avec carte graphique.
const { chromium, devices } = require('@playwright/test');
const [out, tag] = process.argv.slice(2);
const SITES = [['valles', -13.8, -59.2], ['gale', -4.59, 137.44], ['jezero', 18.4447, 77.4508]];
(async () => {
  const res = {};
  for (const [name, lat, lon] of SITES) {
    const b = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', args: ['--use-angle=metal', '--enable-gpu'] });
    const p = await b.newPage({ ...devices['Pixel 7'] });
    const req = {}, fail = {};
    const host = u => u.includes('arcgis') ? 'esri' : u.includes('r2.dev') ? 'r2' : 'local';
    p.on('request', r => { const h = host(r.url()); req[h] = (req[h] || 0) + 1; });
    p.on('requestfailed', r => { const h = host(r.url()); fail[h] = (fail[h] || 0) + 1; });
    const errors = []; p.on('pageerror', e => errors.push(String(e)));
    await p.goto((process.env.BASE || 'http://localhost:8765') + '/mars/index.html');
    await p.waitForFunction(() => window.mars && window.mars.ready, null, { timeout: 60000 });
    await p.evaluate(([la, lo]) => { const m = window.mars; m.sun.speed = 0; m.sun.lon = lo - 20; m.flyTo(la, lo, 0.4); }, [lat, lon]);
    const tf = Date.now();
    await p.waitForFunction(() => Math.abs(window.mars.view.dist - 0.4) < 0.01, null, { timeout: 60000 });
    const t0 = Date.now(), r = { vol: (t0 - tf) / 1000 };
    for (const s of [3, 10, 30]) {
      await p.waitForTimeout(t0 + s * 1000 - Date.now());
      r[s] = await p.evaluate(() => { const m = window.mars, lv = m.levels(), t = m.tileUnder ? m.tileUnder() : null; return { max: Math.max(...Object.keys(lv).map(Number)), sous: t && t.l, fin: t && t.fine, agl: +m.agl.toFixed(3) }; });
      r[s].req = { ...req }; r[s].fail = { ...fail };
      await p.screenshot({ path: `${out}/${tag}-${name}-${s}s.png` });
    }
    r.errors = errors;
    res[name] = r;
    console.log(name, JSON.stringify(r));
    await b.close();
  }
})();
