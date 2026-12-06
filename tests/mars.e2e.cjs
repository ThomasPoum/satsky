const { test, expect } = require('@playwright/test');

// Sur GitHub, les contrôles de menus, de repères et de trajectoire lisent des coordonnées, pas des pixels.
if (process.env.CI) test.use({ deviceScaleFactor: .25 });

// Mars en 3D : la page charge ses tuiles locales, affiche la planète et répond au zoom.
test.setTimeout(300_000);
// Sur GitHub, pas de serveurs extérieurs (relief fin sur R2, images chez Esri) : sans carte graphique, leurs tuiles
// arrivent au milieu d'un geste et rendent les tests instables. La page se replie sur ses données embarquées.
// Sur une machine avec carte graphique, les vrais serveurs restent branchés.
test.beforeEach(async ({ page }) => {
  if (!process.env.CI) return;
  await page.route(/r2\.dev|astro\.arcgis\.com/, r => r.abort('internetdisconnected'));
  // Ces contrôles lisent le jeu et ses menus. Le GPU peut écarter les pixels
  // après le calcul des sommets. Les essais qui lisent l'image tournent en local.
  await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => {
    if (!location.pathname.match(/\/mars\/(?:index\.html)?$/)) return;
    const gl=document.getElementById('cv')?.getContext('webgl2');
    gl?.enable(gl.RASTERIZER_DISCARD);
  }));
});
// Les tests qui dessinent Mars en détail ne tournent pas sur GitHub : sans carte graphique, ils y prennent des minutes
// et échouent par moments. Ils tournent sur une machine avec carte graphique (npm run test:e2e) avant chaque fusion.
// Sur GitHub restent le menu et les repères, qui ne doivent jamais se perdre.
const drawsMars = () => test.skip(!!process.env.CI, 'dessine Mars en détail : lancé sur une machine avec carte graphique');

test('Mars : globe affiché, altitudes MOLA exactes, descente au zoom', async ({ page }) => {
  drawsMars();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto('/mars/index.html');
  await page.waitForFunction(() => window.mars && window.mars.ready, null, { timeout: 60_000 });
  await expect(page.locator('#load')).toHaveClass(/done/);

  // Altitudes relues sans perte depuis le PNG (valeurs de la grille MOLA moyennée) : Olympus Mons, Hellas, méridien origine.
  const h = await page.evaluate(() => [[17.5, -133], [-41.5, 68], [0, 0]].map(([la, lo]) => Math.round(window.mars.sampleLow(la, lo) * 1000)));
  expect(h).toEqual([21078, -6832, -1407]);

  // Le centre de l'image est sur Mars, côté jour : orangé, pas noir.
  await page.evaluate(() => { window.mars.sun.speed = 0; window.mars.sun.lon = window.mars.view.lon; });
  await page.waitForFunction(() => window.mars.stats.tiles > 0);
  const [r, g, b] = await page.evaluate(() => window.mars.probe());
  expect(r).toBeGreaterThan(90); expect(r).toBeGreaterThan(b + 30); expect(r).toBeGreaterThan(g);

  // La molette rapproche du sol, et des tuiles plus fines arrivent.
  const before = await page.evaluate(() => window.mars.view.distGoal);
  await page.mouse.move(200, 400);
  // Chrome divise le pas par la densité de l'écran (2,625 sur ce téléphone) : -800 arrive vers -300, le plafond de la page.
  for (let i = 0; i < 12; i++) await page.mouse.wheel(0, -800);
  await expect.poll(() => page.evaluate(() => window.mars.view.distGoal), { timeout: 30_000 }).toBeLessThan(before / 5);
  await page.waitForFunction(() => Object.keys(window.mars.levels()).some(l => +l >= 3), null, { timeout: 60_000 });
  await expect(page.locator('#hAlt')).toContainText('km');
  expect(errors).toEqual([]);
});

test('Mars : se déplacer garde l’altitude, terraformation, clic sur un nom', async ({ page }) => {
  drawsMars();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto('/mars/index.html');
  await page.waitForFunction(() => window.mars && window.mars.ready, null, { timeout: 60_000 });
  // Au bord de Valles Marineris, à basse altitude, cap au sud : le sol va s'effondrer sous la caméra.
  await page.evaluate(() => { const m = window.mars; m.sun.speed = 0; document.getElementById('panel').hidden = true; m.flyTo(-8.6, -70, 30, false, Math.PI); m.view.rate = 60; });
  await page.waitForFunction(() => Math.abs(window.mars.view.dist - 30) < 0.01, null, { timeout: 60_000 });
  const pose = () => page.evaluate(() => ({ alt: window.mars.alt, agl: window.mars.agl, lat: window.mars.view.lat }));
  // À l'arrivée, le pivot se recale encore sur le relief qui se charge, et tout geste arrête ce recalage là où il en
  // est. L'altitude de départ se lit donc après l'appui, avant l'image suivante. Sans carte graphique, une image dure
  // plus de 0,3 s : attendre « que l'altitude ne bouge plus » relisait la même image et croyait l'arrivée finie.
  await page.mouse.move(200, 250); await page.mouse.down();
  const a = await pose();
  await page.mouse.move(200, 600, { steps: 8 }); await page.mouse.up();
  await expect.poll(async () => (await pose()).lat, { timeout: 30_000 }).toBeLessThan(a.lat - 0.3);
  const b = await pose();
  expect(Math.abs(b.alt - a.alt)).toBeLessThan(0.001);        // même altitude au-dessus du niveau zéro
  // Terraformation : les plaines du nord, sous le rivage d'Arabia, deviennent un océan.
  await page.evaluate(() => { const m = window.mars; m.flyTo(62, -30, 6000); m.view.tiltGoal = 0; m.sun.lon = -30; m.sun.ls = 90; m.view.rate = 60; });
  await page.waitForFunction(() => Math.abs(window.mars.view.dist - 6000) < 5, null, { timeout: 30_000 });
  const dry = await page.evaluate(() => window.mars.probe());
  expect(dry[0]).toBeGreaterThan(dry[2] + 20);
  await page.evaluate(() => { window.mars.setTerra(1); window.mars.shared.uWet.value = 0.2; });      // peu d'humidité : pas de nuages devant
  const wet = await page.evaluate(() => window.mars.probe());
  expect(wet[2]).toBeGreaterThan(wet[0] + 20);
  expect(await page.evaluate(() => window.mars.shared.uSea.value)).toBeCloseTo(-2.09, 5);
  await page.evaluate(() => window.mars.setTerra(0));
  // Depuis la vue globale, un clic sur un nom y emmène (et pas chez un voisin).
  await page.evaluate(() => { const m = window.mars; m.flyTo(2, -92, 11500); m.view.rate = 60; });
  const name = page.locator('.lb', { hasText: 'Olympus Mons' });
  await expect(name).toBeVisible({ timeout: 30_000 });
  await page.waitForFunction(() => Math.abs(window.mars.view.dist - 11500) < 5, null, { timeout: 30_000 });
  const box = await name.boundingBox();
  await page.mouse.click(box.x + 20, box.y + box.height / 2);
  await expect.poll(() => page.evaluate(() => window.mars.view.distGoal), { timeout: 30_000 }).toBe(900);
  const goal = await page.evaluate(() => { const m = window.mars, v = new m.camera.position.constructor(0, 1, 0).applyQuaternion(m.view.qGoal); return [Math.asin(v.y) * 57.2958, Math.atan2(-v.z, v.x) * 57.2958]; });
  expect(goal[0]).toBeCloseTo(18.65, 1); expect(goal[1]).toBeCloseTo(-133.8, 1);
  expect(errors).toEqual([]);
});

test('Mars : Regarder suit la souris à droite et à gauche sans déplacer la caméra', async ({ page }) => {
  await page.route('https://**', route => route.abort());
  await page.goto('/mars/');
  await expect(page.locator('#load')).toHaveClass('done');
  await page.getByRole('button', { name: 'Outils', exact: true }).click();
  await page.getByRole('button', { name: 'Regarder', exact: true }).click();
  await page.locator('#tools').getByRole('button', { name: 'Fermer' }).click();
  const pose = () => page.evaluate(() => ({
    position: mars.camera.position.toArray(), rotation: mars.camera.quaternion.toArray(),
  }));
  const motion = before => page.evaluate(async before => {
    await new Promise(requestAnimationFrame);
    const camera = mars.camera, previous = camera.quaternion.clone().fromArray(before.rotation).invert();
    const direction = camera.getWorldDirection(camera.position.clone()).applyQuaternion(previous);
    return {
      x: direction.x, y: direction.y,
      distance: camera.position.distanceTo(camera.position.clone().fromArray(before.position)),
      angle: camera.quaternion.angleTo(camera.quaternion.clone().fromArray(before.rotation)),
    };
  }, before);
  for (const tilt of [0, 0.9]) {
    await page.evaluate(async tilt => {
      mars.sun.speed = 0;
      mars.flyTo(0, 0, 30);
      mars.view.rate = 10000;
      await new Promise(requestAnimationFrame);
      mars.view.tiltGoal += tilt - mars.view.tiltNow;
      await new Promise(requestAnimationFrame);
    }, tilt);
    await page.mouse.move(160, 300);
    await page.mouse.down();
    const start = await pose();
    await page.mouse.move(220, 300, { steps: 3 });
    const right = await motion(start);
    expect(right.x).toBeGreaterThan(0.025);
    expect(right.distance).toBeLessThan(0.01);
    const middle = await pose();
    await page.mouse.move(160, 300);
    const left = await motion(middle);
    expect(left.x).toBeLessThan(-0.025);
    expect(left.distance).toBeLessThan(0.01);
    expect((await motion(start)).angle).toBeLessThan(0.005);
    await page.mouse.move(160, 340);
    expect((await motion(start)).y).toBeLessThan(-0.02);
    await page.mouse.up();
  }
});

test('Menu : on passe des satellites à Mars et retour', async ({ page }) => {
  await page.route('https://**', r => r.abort());
  await page.goto('/index.html');
  await page.getByRole('button', { name: 'Menu' }).click();
  await expect(page.getByRole('link', { name: /Satellites/ })).toHaveAttribute('aria-current', 'page');
  await page.getByRole('link', { name: /Mars en 3D/ }).click();
  await expect(page).toHaveURL(/\/mars\/$/);
  await page.getByRole('button', { name: 'Explorer', exact: true }).click();
  await page.getByRole('button', { name: /Les plus beaux sites/ }).click();
  await page.getByRole('button', { name: /Delta de Jezero/ }).click();
  await expect(page.locator('#siteRelief')).toContainText('1,6 m');
  await expect(page.getByRole('button', { name: 'Voler en jet' })).toBeVisible();
  await page.getByRole('button', { name: 'Se poser ici' }).click();
  // Aller directement au bout du vol orbital pour vérifier le quai sans attendre le trajet.
  await page.evaluate(() => { mars.view.q.copy(mars.view.qGoal); mars.view.dist=mars.view.distGoal; });
  await expect(page.getByRole('heading', { name: 'Le quai' })).toBeVisible();
  await page.getByRole('button', { name: 'Véhicule précédent' }).click();
  await expect(page.locator('#quayName')).toHaveText('Barge');
  await page.getByRole('button', { name: 'Inspecter', exact:true }).click();
  await expect(page.locator('#quayInspect')).toHaveAttribute('aria-pressed','true');
  await page.getByRole('button', { name:'Zoomer', exact:true }).click();
  await page.getByRole('button', { name:'Dézoomer', exact:true }).click();
  await page.getByRole('button', { name: 'Toute la flotte' }).click();
  await expect(page.locator('#quayWide')).toBeDisabled();
  await expect(page.locator('#quayZoom')).toBeHidden();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Menu' }).click();
  await expect(page.getByRole('link', { name: /Mars en 3D/ })).toHaveAttribute('aria-current', 'page');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('link', { name: /Satellites/ })).toBeHidden();
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('link', { name: /Satellites/ }).click();
  await expect(page.locator('#start')).toBeVisible();
});

// Une crête puis une plaine plus basse séparent la garde au sol de l’altitude de consigne.
test('Mars : Alizé suit la souris, franchit la crête et garde son altitude au-dessus de la plaine', async ({ page }) => {
  await page.goto('/mars/jet.js');
  const flight = await page.evaluate(async () => {
    const THREE = await import('./three.module.min.js');
    const {createJet} = await import('./jet.js');
    const mean = 3389.5, jet = createJet(new THREE.Scene(),mean);
    const up = new THREE.Vector3(Math.sin(.001), Math.cos(.001), 0);
    const forward = new THREE.Vector3(-Math.cos(.001), Math.sin(.001), 0);
    const floor = v => {
      const x = v.x/v.length();
      return mean-2 + .32*Math.exp(-(((x-.00045)/.00008)**2)) - .5*THREE.MathUtils.smoothstep(-x,.0006,.0012);
    };
    const pos = new THREE.Vector3(), quat = new THREE.Quaternion();
    jet.start();
    jet.pose(up, forward, floor, pos, quat);
    // Viser l'horizon visible, sous l'horizontale, et garder la consigne au passage de la crête.
    jet.pointAt(forward.clone().addScaledVector(up,-.012).normalize());
    let minHeight = Infinity, minCamera = Infinity, peak = 0, topSpeed = 0, measuredKmh = 0;
    const previous = new THREE.Vector3();
    for (let i = 0; i < 1200; i++) {
      if (i === 600) jet.toggle();
      previous.copy(up);
      jet.fly(.05, up, forward, floor, 0, 0, 0, i < 600, false);
      jet.pose(up, forward, floor, pos, quat, true, .05);
      minHeight = Math.min(minHeight, jet.radius - floor(up));
      peak = Math.max(peak, jet.radius);
      topSpeed = Math.max(topSpeed, jet.speed*3.6);
      if (i === 590) measuredKmh = previous.angleTo(up)*jet.radius*3600/.05;
      minCamera = Math.min(minCamera, pos.length() - floor(pos));
    }
    const ridge = {minHeight, minCamera, peak:peak-mean, topSpeed, measuredKmh, x:up.x,
      endAltitude:(jet.radius-mean)*1000, endHeight:jet.clearance, tangent:up.dot(forward)};
    const flat = () => mean;
    const steps = [], heldCameraErrors = [];
    const lastView = new THREE.Quaternion(), cameraForward = new THREE.Vector3(), delta = new THREE.Vector3();
    let maxCameraRate=0, maxCameraAcceleration=0;
    // Le déplacement entre deux positions doit rejoindre le rayon visé, même souris immobile.
    for (const [kmh,dt] of [[330,1/30],[2400,1/120]]) {
      jet.start();
      up.set(0,1,0); forward.set(0,0,-1);
      jet.pose(up,forward,flat,pos,quat);
      jet.setAltitude(1400); jet.setSpeed(kmh);
      const step = () => jet.fly(dt,up,forward,flat,0,0,0,false,false);
      for (let t=0;t<20;t+=dt) step();
      for (const [yaw,pitch] of [[.62,.25],[-1.12,-.16]]) {
        const direction = forward.clone().applyAxisAngle(up,-yaw).multiplyScalar(Math.cos(pitch)).addScaledVector(up,Math.sin(pitch));
        jet.pointAt(direction);
        const errors = [];
        let lastRate=0;
        for (let i=1;i<=Math.round(1.5/dt);i++) {
          previous.copy(up).multiplyScalar(jet.radius);
          step();
          delta.copy(up).multiplyScalar(jet.radius).sub(previous);
          lastView.copy(quat);
          jet.pose(up,forward,flat,pos,quat,true,dt);
          const rate=lastView.angleTo(quat)/dt;
          maxCameraRate=Math.max(maxCameraRate,rate);
          maxCameraAcceleration=Math.max(maxCameraAcceleration,Math.abs(rate-lastRate)/dt);
          lastRate=rate;
          if (i===Math.round(1.5/dt)) {
            heldCameraErrors.push(cameraForward.set(0,0,-1).applyQuaternion(quat).angleTo(direction));
          }
          if ([.1,.5,1.5].some(t => i===Math.round(t/dt))) errors.push(delta.angleTo(direction));
        }
        steps.push(errors);
      }
    }
    const height=jet.targetAltitude, reached=(jet.radius-mean)*1000, speed=jet.speed*3.6;
    // Reprendre le palier après un piqué volontaire, sans repartir vers la précédente consigne.
    const horizon=forward.clone().addScaledVector(up,-.034).normalize();
    jet.pointAt(horizon);
    jet.fly(.05,up,forward,flat,0,0,0,false,false);
    const entryPitch=jet.flightPath.dot(up);
    for (let i=0;i<30;i++) jet.fly(.05,up,forward,flat,0,0,0,false,false);
    const levelPitch=jet.flightPath.dot(up);
    for (let i=0;i<240;i++) jet.fly(.05,up,forward,flat,0,0,0,false,false);
    const level=(jet.radius-mean)*1000;
    jet.clearAim();
    const side=forward.clone().cross(up).normalize();
    jet.fly(.05,up,forward,flat,0,0,0,false,false);
    const lookDrift=forward.dot(side);
    jet.zoom(20);
    jet.pose(up,forward,flat,pos,quat,true,.05);
    const cameraRange=pos.distanceTo(up.clone().multiplyScalar(jet.radius));
    jet.setSpeed(5000);
    const upper=jet.targetKmh;
    jet.fly(.05,up,forward,flat,-1,-1,-1,false,true);
    const slower=jet.speed*3.6<speed, lowerTarget=jet.targetKmh<upper, descending=jet.targetAltitude<height;
    jet.setSpeed(0);
    const lower=jet.targetKmh;
    let keyTurnLag=0;
    for (const cockpit of [false,true]) {
      jet.start(); up.set(0,1,0); forward.set(0,0,-1);
      if (cockpit) jet.toggle();
      jet.pose(up,forward,flat,pos,quat);
      for (let i=0;i<180;i++) {
        jet.fly(1/30,up,forward,flat,0,1,0,false,false);
        jet.pose(up,forward,flat,pos,quat,true,1/30);
        keyTurnLag=Math.max(keyTurnLag,cameraForward.set(0,0,-1).applyQuaternion(quat).angleTo(forward));
      }
    }
    return {...ridge,steps,heldCameraErrors,maxCameraRate,maxCameraAcceleration,keyTurnLag,level,height,reached,entryPitch,levelPitch,lookDrift,cameraRange,upper,slower,lowerTarget,descending,lower};
  });
  expect(flight.minHeight).toBeGreaterThanOrEqual(.1 - 1e-9);
  expect(flight.minCamera).toBeGreaterThan(.003);
  expect(flight.peak).toBeGreaterThan(-1.6);
  expect(flight.x).toBeLessThan(0);
  expect(flight.endAltitude).toBeCloseTo(-1900, 2);
  expect(flight.endHeight).toBeCloseTo(.6, 3);
  expect(flight.height).toBeCloseTo(flight.reached,2);
  expect(flight.level).toBeCloseTo(flight.reached,2);
  expect(flight.entryPitch).toBeGreaterThan(-.16);
  expect(flight.entryPitch).toBeLessThan(-.015);
  expect(Math.abs(flight.levelPitch)).toBeLessThan(.01);
  expect(flight.maxCameraRate).toBeLessThan(2.76);
  expect(flight.maxCameraAcceleration).toBeLessThan(150);
  expect(flight.keyTurnLag).toBeLessThan(.02);
  for (const error of flight.heldCameraErrors) expect(error).toBeLessThan(.002);
  expect(flight.measuredKmh).toBeCloseTo(2400, 0);
  expect(flight.topSpeed).toBeCloseTo(2400, 4);
  expect(flight.topSpeed).toBeLessThanOrEqual(2400);
  expect(flight.tangent).toBeCloseTo(0, 9);
  expect(flight).toMatchObject({lower:120,upper:2400,slower:true,lowerTarget:true,descending:true});
  for (const [i,[initial,halfSecond,settled]] of flight.steps.entries()) {
    expect(initial).toBeLessThan(i%2 ? 1 : .53);
    expect(halfSecond).toBeLessThan(.16);
    expect(settled).toBeLessThan(.001);
  }
  expect(flight.lookDrift).toBeCloseTo(0, 9);
  expect(flight.cameraRange).toBeCloseTo(.42, 4);
});

test.describe('Alizé à la souris', () => {
  test.use({ isMobile:false, hasTouch:false, deviceScaleFactor:process.env.CI ? .25 : 1, viewport:{width:640,height:400} });

  test('le cercle quitte le bord au premier geste inverse et la souris libre ne pilote plus', async ({ page }) => {
    await page.route('https://**', route => route.abort());
    await page.clock.install({ time:new Date('2026-01-01T12:00:00Z') });
    await page.clock.pauseAt(new Date('2026-01-01T12:00:01Z'));
    await page.goto('/mars/');
    await expect(page.locator('#load')).toHaveClass('done');
    await page.evaluate(() => { mars.land(0,0,'jet'); mars.walk.trans.t=2; });
    await page.clock.runFor(17);
    await page.mouse.click(180,160);
    await expect.poll(() => page.evaluate(() => document.pointerLockElement?.id)).toBe('cv');

    // Dans la même image, pousser au-delà du coin puis revenir de quelques pixels.
    await page.evaluate(() => {
      for (const [dx,dy] of [[4000,-4000],[4000,-4000],[-30,20]]) {
        document.dispatchEvent(new MouseEvent('mousemove',{movementX:dx,movementY:dy}));
      }
    });
    await page.clock.runFor(17);
    const ring = () => page.locator('#flightAim').evaluate(el => [parseFloat(el.style.left), parseFloat(el.style.top)]);
    const [x,y] = await ring();
    expect(x).toBeGreaterThan(535); expect(x).toBeLessThan(550);
    expect(y).toBeGreaterThan(54); expect(y).toBeLessThan(68);

    // Lire la direction dans le paysage, même quand la caméra tourne pour la rejoindre.
    const direction = () => page.evaluate(() => {
      const {style} = document.getElementById('flightAim'), camera = mars.camera;
      return camera.position.clone().set(2*parseFloat(style.left)/innerWidth-1,1-2*parseFloat(style.top)/innerHeight,.5)
        .unproject(camera).sub(camera.position).normalize().toArray();
    });
    const distance = (a,b) => Math.hypot(...a.map((v,i) => v-b[i]));
    const held = await direction();
    await page.keyboard.press('Escape');
    await expect.poll(() => page.evaluate(() => !!document.pointerLockElement)).toBe(false);
    await page.mouse.move(-5,150); await page.mouse.move(610,145);
    await page.clock.runFor(17);
    expect(distance(held,await direction())).toBeLessThan(.0001);

    await page.evaluate(() => {
      const canvas = document.getElementById('cv');
      canvas.requestPointerLock = () => {
        delete canvas.requestPointerLock;
        return Promise.reject(new Error('refus passager'));
      };
    });
    await page.mouse.move(160,150); await page.mouse.down(); await page.mouse.move(120,150); await page.mouse.up();
    await page.clock.runFor(17);
    const dragged = await direction();
    expect(distance(held,dragged)).toBeGreaterThan(.03);
    await page.mouse.move(490,120);
    await page.clock.runFor(17);
    expect(distance(dragged,await direction())).toBeLessThan(.0001);
    await page.mouse.click(180,160);
    await expect.poll(() => page.evaluate(() => document.pointerLockElement?.id)).toBe('cv');
  });
});

test('Mars : repères gardés au rechargement, mesure de distance au clic', async ({ page }) => {
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto('/mars/index.html');
  await page.waitForFunction(() => window.mars && window.mars.ready, null, { timeout: 60_000 });
  // Un quart de méridien : πR/2.
  expect(await page.evaluate(() => window.mars.gcKm(0, 0, 90, 0))).toBeCloseTo(Math.PI * 3389.5 / 2, 3);
  await page.evaluate(() => { const m = window.mars; m.sun.speed = 0; m.flyTo(-5, -70, 4000); m.view.rate = 60; });
  await page.waitForFunction(() => Math.abs(window.mars.view.dist - 4000) < 1, null, { timeout: 30_000 });
  const vp = page.viewportSize(), cx = vp.width / 2, cy = vp.height / 2;

  // Deux repères posés au toucher.
  await page.getByRole('button', { name: 'Outils' }).click();
  await page.getByRole('button', { name: 'Repères' }).click();
  await expect(page.locator('#panel')).toBeHidden();
  await page.mouse.click(cx - 60, cy);
  await page.mouse.click(cx + 60, cy + 30);
  await expect(page.locator('#pins li')).toHaveCount(2);
  await expect(page.locator('#pins input').first()).toHaveValue('Repère 1');
  await page.locator('#pins input').first().fill('Base Alpha');

  // Mesure : on part du premier repère (accroché), puis un point au sol.
  await page.getByRole('button', { name: 'Mesurer' }).click();
  await expect(page.locator('#pinBox')).toBeHidden();
  const pin = await page.evaluate(() => ({ x: window.mars.pins[0].x, y: window.mars.pins[0].y }));
  await page.mouse.click(pin.x + 5, pin.y - 4);
  await page.mouse.click(cx + 80, cy - 120);
  const m = await page.evaluate(() => { const [a, b] = window.mars.measure, p = window.mars.pins[0]; return { a, b, p, km: window.mars.gcKm(a.lat, a.lon, b.lat, b.lon) }; });
  expect(m.a).toEqual({ lat: m.p.lat, lon: m.p.lon });
  expect(m.km).toBeGreaterThan(50);
  const shown = (await page.locator('#mDist').textContent()).replace(/\s/g, '').replace(',', '.');
  expect(parseFloat(shown)).toBeCloseTo(m.km, 0);
  // « Retirer » enlève le dernier point.
  await page.getByRole('button', { name: 'Retirer le dernier point' }).click();
  expect(await page.evaluate(() => window.mars.measure.length)).toBe(1);

  // Les repères survivent au rechargement, avec leur nom.
  await page.reload();
  await page.waitForFunction(() => window.mars && window.mars.ready, null, { timeout: 60_000 });
  expect(await page.evaluate(() => window.mars.pins.map(p => p.name))).toEqual(['Base Alpha', 'Repère 2']);

  // Noms par famille : « Sites » éteint cache les noms jaunes, garde les bleus, et le reste au rechargement,
  // sous sa propre clé (celle des repères ne bouge pas).
  const pinsBefore = await page.evaluate(() => localStorage.getItem('satsky.mars.pins'));
  await page.evaluate(() => { const m = window.mars; m.flyTo(-4.6, 137.4, 4000); m.view.rate = 60; });
  const gale = page.locator('.lb.site', { hasText: 'Gale' });
  await expect(gale).toBeVisible({ timeout: 30_000 });
  if (await page.locator('#panel').isHidden()) await page.getByRole('button', { name: 'Réglages' }).click();
  const sites = page.getByRole('button', { name: 'Sites' });
  await expect(sites).toHaveAttribute('aria-pressed', 'true');
  await sites.click();
  await expect(sites).toHaveAttribute('aria-pressed', 'false');
  await expect(gale).toBeHidden();
  await expect(page.locator('.lb:not(.site):visible')).not.toHaveCount(0);        // les noms bleus restent
  await page.reload();
  await page.waitForFunction(() => window.mars && window.mars.ready, null, { timeout: 60_000 });
  await expect(page.locator('#bSites')).toHaveAttribute('aria-pressed', 'false');       // panneau replié : boutons cachés
  await expect(page.locator('#bRelief')).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('satsky.mars.prefs')))).toEqual({ sites: false, relief: true });
  expect(await page.evaluate(() => localStorage.getItem('satsky.mars.pins'))).toBe(pinsBefore);
  expect(errors).toEqual([]);
});

// Observateur au sol, à Jezero (relief à 1,6 m par point, images HiRISE à 16 cm) : se poser, regarder, marcher, repartir.
test('Mars : se poser à Jezero, regarder autour, marcher, repartir', async ({ page }) => {
  // Essai, pas test : 8 s avec carte graphique, des minutes sans, et il attend le relief fin d'un serveur extérieur.
  // À lancer (npm run essai:mars) sur une machine avec carte graphique avant de fusionner un changement de la marche,
  // du chargement ou du relief.
  test.skip(!process.env.MARS_ESSAI, 'essai lancé à la main : npm run essai:mars');
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  const saved = [{ name: 'Base Alpha', lat: 18.44, lon: 77.45 }, { name: 'Gale', lat: -4.6, lon: 137.4, note: 'gardée' }];
  await page.addInitScript(s => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('satsky.mars.pins', s); sessionStorage.setItem('seeded', '1'); } }, JSON.stringify(saved));
  await page.goto('/mars/index.html');
  await page.waitForFunction(() => window.mars && window.mars.ready, null, { timeout: 60_000 });
  await page.evaluate(() => { const m = window.mars; m.sun.speed = 0; document.getElementById('panel').hidden = true; m.flyTo(18.4447, 77.4508, 20); m.view.rate = 60; });
  await page.waitForFunction(() => Math.abs(window.mars.view.dist - 20) < 0.01, null, { timeout: 30_000 });
  const ex0 = await page.evaluate(() => window.mars.shared.uEx.value);

  // Se poser : on touche le sol au centre de l'écran.
  await page.getByRole('button', { name: 'Se poser' }).click();
  const vp = page.viewportSize();
  await page.mouse.click(vp.width / 2, vp.height / 2);
  await page.getByRole('button', { name: 'Partir à pied' }).click();
  await page.waitForFunction(() => window.mars.walk.on && !window.mars.walk.trans, null, { timeout: 30_000 });
  expect(await page.evaluate(() => window.mars.shared.uEx.value)).toBe(1);
  await expect(page.locator('#sEx')).toBeDisabled();
  await expect.poll(() => page.evaluate(() => window.mars.agl * 1000), { timeout: 30_000 }).toBeCloseTo(1.8, 1);
  // Le sol sous les pieds est le plus fin : tuile au niveau 17 (images à 16 cm), avec le relief à 1,6 m. Les yeux sont à 1,8 m
  // des données elles-mêmes (et pas seulement du calcul qui place la caméra) : à moins de 0,5 m près.
  await expect.poll(() => page.evaluate(() => { const t = window.mars.tileUnder(); return t && t.l >= 17 && t.fine >= 15; }), { timeout: 60_000 }).toBe(true);
  await expect.poll(() => page.evaluate(() => { const m = window.mars, c = m.camera.position, la = Math.asin(c.y / c.length()) * 180 / Math.PI, lo = Math.atan2(-c.z, c.x) * 180 / Math.PI;
    return Math.abs((c.length() - 3389.5 - m.heightAt(la, lo)) * 1000 - 1.8); }), { timeout: 30_000 }).toBeLessThan(0.5);

  // Mesurer au sol : deux points touchés devant soi sont posés sur le sol, à quelques mètres, et dessinés à l'écran.
  await page.evaluate(() => window.mars.setTool('ruler'));
  // Juste au-dessus du panneau des outils, qui couvre le bas de l'écran (plus ou moins haut selon les polices).
  const top = await page.evaluate(() => document.getElementById('tools').getBoundingClientRect().top);
  expect(top).toBeGreaterThan(vp.height / 2 + 50);
  for (const [x, y, n] of [[vp.width / 2, top - 10, 1], [vp.width / 2 + 60, top - 40, 2]]) {
    await page.mouse.click(x, y);
    await expect.poll(() => page.evaluate(() => window.mars.measure.length), { timeout: 10_000 }).toBe(n);
  }
  const ms = await page.evaluate(() => { const m = window.mars, [a, b] = m.measure; return { n: m.measure.length, d: m.gcKm(a.lat, a.lon, b.lat, b.lon) * 1000, on: m.measure.every(p => m.onScreen(p.lat, p.lon)) }; });
  expect(ms.n).toBe(2); expect(ms.d).toBeGreaterThan(0.2); expect(ms.d).toBeLessThan(200); expect(ms.on).toBe(true);
  expect(await page.evaluate(() => window.mars.walk.dest)).toBe(null);      // avec un outil ouvert, toucher le sol ne fait pas marcher
  await page.evaluate(() => { window.mars.measure.length = 0; window.mars.setTool(null); });
  const pos = () => page.evaluate(() => window.mars.camera.position.toArray());
  const dir = () => page.evaluate(() => window.mars.camera.getWorldDirection(new window.mars.camera.position.constructor()).toArray());
  const km = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

  // Regarder autour : glisser tourne le regard, la caméra ne bouge pas.
  const [p0, d0] = [await pos(), await dir()];
  await page.mouse.move(150, 400); await page.mouse.down(); await page.mouse.move(300, 360, { steps: 6 }); await page.mouse.up();
  const [p1, d1] = [await pos(), await dir()];
  expect(km(d0, d1)).toBeGreaterThan(0.1);
  const flat = (a, b) => { const la = Math.hypot(...a), lb = Math.hypot(...b); return km(a.map(v => v / la), b.map(v => v / lb)) * 3389.5; };
  expect(flat(p0, p1)).toBeLessThan(1e-5);                     // moins d'un centimètre le long du sol (les yeux suivent le relief qui s'affine)

  // Marcher : 1,5 m/s, avec W puis avec la flèche du haut ; les yeux restent à 1,8 m du sol.
  for (const key of ['w', 'ArrowUp']) {
    // La vitesse se compte sur l'horloge de la page : sans carte graphique (CI), une image peut durer bien plus de 0,1 s.
    const [a, c0] = [await pos(), await page.evaluate(() => window.mars.clock)];
    await page.keyboard.down(key);
    await page.waitForFunction(c => window.mars.clock - c > 1.5, c0, { timeout: 60_000 });   // 1,5 s de marche sur l'horloge de la page
    await page.keyboard.up(key);
    const [b, c1] = [await pos(), await page.evaluate(() => window.mars.clock)];
    const moved = km(a, b) * 1000;
    expect(moved).toBeGreaterThan(0.1); expect(moved / (c1 - c0)).toBeGreaterThan(1); expect(moved / (c1 - c0)).toBeLessThan(2);
    expect(await page.evaluate(() => window.mars.agl * 1000)).toBeCloseTo(1.8, 0);
  }

  // Toucher le sol (clic court, sans outil) : on y va. Les durées se lisent sur le temps de la page (walk.last.t), jamais sur
  // l'horloge réelle. Loin, c'est rapide ; un clavier qui reprend arrête le trajet. Près, on marche jusqu'au point touché.
  const far = await page.evaluate(() => { const m = window.mars, w = m.walk, p = w.up.clone().multiplyScalar(w.eye).addScaledVector(w.fwd, 1);
    const la = Math.asin(p.y / p.length()) * 180 / Math.PI, lo = Math.atan2(-p.z, p.x) * 180 / Math.PI; m.walkTo(la, lo); return m.camera.position.toArray(); });
  await page.waitForFunction(() => window.mars.walk.dest && window.mars.walk.dest.t > 0.5, null, { timeout: 10_000 });
  await page.keyboard.press('s');
  expect(await page.evaluate(() => window.mars.walk.dest)).toBe(null);
  expect(flat(far, await pos()) * 1000).toBeGreaterThan(30);   // à pied, ce serait 1,5 m
  await page.evaluate(() => { window.mars.walk.pitch = -0.8; return new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); });   // regard vers le sol : le point touché au centre est à 1,7 m
  const a = await pos();
  await page.mouse.click(vp.width / 2, vp.height / 2);
  const goal = await page.evaluate(() => { const d = window.mars.walk.dest; return d && d.d0 * 1000; });
  expect(goal).toBeGreaterThan(1); expect(goal).toBeLessThan(3);
  await page.waitForFunction(() => window.mars.walk.last && !window.mars.walk.dest, null, { timeout: 15_000 });
  const trip = await page.evaluate(() => window.mars.walk.last);
  expect(flat(a, await pos()) * 1000).toBeCloseTo(goal, 0);
  expect(trip.d * 1000 / trip.t).toBeGreaterThan(1); expect(trip.d * 1000 / trip.t).toBeLessThan(1.6);   // le pas de marche
  expect(await page.evaluate(() => window.mars.agl * 1000)).toBeCloseTo(1.8, 0);

  // Repartir : retour à la vue orbitale au-dessus du point, nord en haut, avec l'exagération d'avant.
  await page.evaluate(() => window.mars.walkLook(2, 0));                  // regard tourné vers le sud-ouest avant de repartir
  await page.getByRole('button', { name: 'Repartir' }).click();
  await page.waitForFunction(() => !window.mars.walk.on, null, { timeout: 60_000 });
  const north = await page.evaluate(() => { const m = window.mars, r = Math.PI / 180, la = m.view.lat * r, lo = m.view.lon * r, V = m.camera.position.constructor;
    const n = new V(-Math.sin(la) * Math.cos(lo), Math.cos(la), Math.sin(la) * Math.sin(lo));
    return { side: new V(1, 0, 0).applyQuaternion(m.camera.quaternion).dot(n), ahead: m.camera.getWorldDirection(new V()).dot(n) }; });
  expect(Math.abs(north.side)).toBeLessThan(0.01); expect(north.ahead).toBeGreaterThan(0);   // le regard part vers le nord
  expect(await page.evaluate(() => window.mars.shared.uEx.value)).toBe(ex0);
  expect(await page.evaluate(() => window.mars.agl)).toBeGreaterThan(1);
  await expect(page.locator('#sEx')).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Repartir' })).toBeHidden();

  expect(JSON.parse(await page.evaluate(() => localStorage.getItem('satsky.mars.pins')))).toEqual(saved);
  expect(errors).toEqual([]);
});

// Les repères déjà enregistrés par les utilisateurs (format stocké : [{ name, lat, lon }]) doivent survivre à toute
// mise à jour de la page : relus tels quels, affichés à l'écran, et jamais effacés du stockage.
test('Mars : les repères enregistrés avant une mise à jour sont conservés et affichés', async ({ page }) => {
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  const saved = [{ name: 'Base Alpha', lat: 18.44, lon: 77.45 }, { name: 'Repère 2', lat: -4.6, lon: 137.4 }, { name: 'Olympus', lat: 18.65, lon: -133.8 }];
  await page.addInitScript(s => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('satsky.mars.pins', s); sessionStorage.setItem('seeded', '1'); } }, JSON.stringify(saved));
  await page.goto('/mars/index.html');
  await page.waitForFunction(() => window.mars && window.mars.ready, null, { timeout: 60_000 });
  expect(await page.evaluate(() => window.mars.pins.map(({ name, lat, lon }) => ({ name, lat, lon })))).toEqual(saved);
  await page.getByRole('button', { name: 'Outils' }).click();
  await page.getByRole('button', { name: 'Repères' }).click();
  await expect(page.locator('#pins li')).toHaveCount(3);
  // Vue sur Jezero : le repère y est dessiné à l'écran.
  await page.evaluate(() => { const m = window.mars; m.sun.speed = 0; m.flyTo(18.44, 77.45, 300); m.view.rate = 60; });
  await page.waitForFunction(() => Math.abs(window.mars.view.dist - 300) < 0.1, null, { timeout: 60_000 });
  await expect.poll(() => page.evaluate(() => window.mars.pins[0].on), { timeout: 30_000 }).toBe(true);
  // Rien n'a été retiré du stockage.
  const stored = JSON.parse(await page.evaluate(() => localStorage.getItem('satsky.mars.pins')));
  expect(stored).toEqual(saved);
  expect(errors).toEqual([]);
});

// Repères inhabituels (anciens formats, champs en plus, coordonnées en texte, entrées illisibles) : tous gardés,
// et un renommage ne réécrit que le nom du repère renommé.
test('Mars : un repère modifié ne fait perdre ni changer aucun autre repère', async ({ page }) => {
  const saved = [
    { name: 'Base Alpha', lat: 18.44, lon: 77.45, couleur: 'rouge' },
    { name: 'En texte', lat: '10.5', lon: '20' },
    { name: 'N'.repeat(80), lat: 1, lon: 2 },
    { name: 'Au-delà de 180', lat: 0, lon: 190 },
    null,
    { name: 'Sans coordonnées' },
  ];
  await page.addInitScript(s => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('satsky.mars.pins', s); sessionStorage.setItem('seeded', '1'); } }, JSON.stringify(saved));
  await page.goto('/mars/index.html');
  await page.waitForFunction(() => window.mars && window.mars.ready, null, { timeout: 60_000 });
  await page.getByRole('button', { name: 'Outils' }).click();
  await page.getByRole('button', { name: 'Repères' }).click();
  await expect(page.locator('#pins li')).toHaveCount(4);
  await page.locator('#pins li input').first().fill('Base Alpha renommée');
  const stored = JSON.parse(await page.evaluate(() => localStorage.getItem('satsky.mars.pins')));
  expect(stored).toEqual([{ ...saved[0], name: 'Base Alpha renommée' }, ...saved.slice(1)]);
});

// Vol vers le fond d'un canyon : les reliefs survolés en route ne doivent pas laisser la caméra perchée à l'arrivée.
test('Mars : un vol vers Valles Marineris arrive près du sol', async ({ page }) => {
  // Essai, comme le précédent : il attend les reliefs d'un serveur extérieur. À lancer avec lui (npm run essai:mars)
  // avant de fusionner un changement du vol, du chargement ou du relief.
  test.skip(!process.env.MARS_ESSAI, 'essai lancé à la main : npm run essai:mars');
  await page.goto('/mars/index.html');
  await page.waitForFunction(() => window.mars && window.mars.ready, null, { timeout: 60_000 });
  await page.evaluate(() => { const m = window.mars; m.sun.speed = 0; m.flyTo(-13.8, -59.2, 0.5, false, 1); });
  await page.waitForFunction(() => Math.abs(window.mars.view.dist - 0.5) < 0.02, null, { timeout: 60_000 });
  await expect.poll(() => page.evaluate(() => window.mars.agl), { timeout: 30_000 }).toBeLessThan(1);
});

// Sources externes injoignables : R2 (relief fin) refuse, Esri (images CTX) ne répond jamais. La page garde le relief
// et les images embarqués, sans erreur, et descend au zoom sans attendre les images (l'échéance réseau est de 15 s).
test('Mars : sans relief fin ni images CTX, repli sur les données embarquées', async ({ page }) => {
  drawsMars();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.route(/r2\.dev/, r => r.abort('internetdisconnected'));
  await page.route(/astro\.arcgis\.com/, () => {});
  await page.goto('/mars/index.html');
  await page.waitForFunction(() => window.mars && window.mars.ready, null, { timeout: 60_000 });
  await page.evaluate(() => { const m = window.mars; m.sun.speed = 0; m.flyTo(-9, -71, 40); m.view.rate = 60; });
  await page.waitForFunction(() => Math.abs(window.mars.view.dist - 40) < 0.05, null, { timeout: 60_000 });
  await page.waitForFunction(() => Object.keys(window.mars.levels()).some(l => +l >= 6), null, { timeout: 10_000 });
  const f = await page.evaluate(() => window.mars.fine);
  expect(f.ok).toBe(0);
  expect(f.down).toBeGreaterThan(0);
  const [r, g, b] = await page.evaluate(() => window.mars.probe());
  expect(r).toBeGreaterThan(b);
  expect(errors).toEqual([]);
});
