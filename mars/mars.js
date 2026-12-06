// Mars en 3D : globe à niveaux de détail, relief MOLA réel, atmosphère poussiéreuse, Soleil.
// Repère : celui de la planète (fixe). Y = pôle nord, longitude 0 sur +X, l'est vers -Z. Unité : le kilomètre.
import * as THREE from './three.module.min.js';

import { createRover } from './rover.js?v=2';
import { createBarge } from './barge.js?v=2';
import { createQuay } from './quay.js';
import { RoverTiles, WHEELS, SCENERY } from './rover-tiles.js';
import { createJet } from './jet.js?v=30';
import { createVehicleDust } from './vehicle-dust.js?v=3';

const R = 3389.5, DEG = Math.PI / 180;
const SEG = 48;            // segments par côté de tuile
const MAXL = 17;           // niveau le plus fin : 0,0014° par tuile (80 m), l'image HiRISE à 16 cm par pixel
const KMIN = 4, KMAX = 12;  // niveaux où l'image CTX (Murray Lab, servie par Esri) affine la couleur
const KREF = 3;             // niveau CTX de référence, à la résolution de la carte couleur (2,6 km par pixel)
// Même découpage que nos tuiles : niveau z = 2^(z+1) x 2^z tuiles de 180/2^z degrés, origine (-180°, 90°).
const CTX_URL = (l, x, y) => `https://astro.arcgis.com/arcgis/rest/services/OnMars/CTX/MapServer/tile/${l}/${y}/${x}`;
// HiRISE (MRO, Université d'Arizona), même découpage, sur les seuls sites photographiés : ailleurs, 404 ou noir.
const IMIN = 13, IMAX = 17;  // niveaux où HiRISE prend le relais de CTX (2,5 m à 16 cm par pixel)
const IREF = 12;             // niveau HiRISE de référence, à la résolution de CTX (5 m par pixel)
const HIRISE_URL = (l, x, y) => `https://astro.arcgis.com/arcgis/rest/services/OnMars/HiRISE/MapServer/tile/${l}/${y}/${x}`;
const CMAX = 3, NMAX = 4;  // niveaux les plus fins des tuiles de couleur et de pentes
const HL = 3;              // niveau des cases d'altitude détaillée
const CPX = 512, NPX = 360, GUT = 4;
const TILT = 25.19 * DEG, SOL = 88775.244;
const DATA = 'data/';

const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const wrap180 = d => d >= -180 && d < 180 ? d : ((d + 180) % 360 + 360) % 360 - 180;   // exact si déjà dans l'intervalle
function dirOf(lat, lon, out = new THREE.Vector3()) {
  const c = Math.cos(lat * DEG);
  return out.set(c * Math.cos(lon * DEG), Math.sin(lat * DEG), -c * Math.sin(lon * DEG));
}
const latOf = v => Math.asin(clamp(v.y / v.length(), -1, 1)) / DEG;
const lonOf = v => Math.atan2(-v.z, v.x) / DEG;

/* ───────────── Altitudes (côté processeur) ───────────── */

// Services extérieurs (Esri, R2) : un réseau qui ne répond plus ne doit pas bloquer l'affichage des tuiles.
// Une plongée vers le sol demande des milliers d'images d'un coup : le navigateur en refuse la plupart
// (ERR_INSUFFICIENT_RESOURCES), et une image refusée reste absente. Chaque serveur a donc sa file, avec au plus
// NET_MAX téléchargements à la fois ; une place reste prise jusqu'à la fin du téléchargement, et l'échéance court
// à partir du vrai départ. Une requête dont plus personne ne veut (tuile quittée entre-temps) est abandonnée sans partir.
// Les demandes d'une même sélection entrent en file avant le départ des téléchargements.
const NET_TIMEOUT = 15000, NET_MAX = 24;
const netPools = new Map();          // hôte -> { busy, queue }
function netFetch(url, opts = {}, wanted = null, at = null) {
  const host = url.split('/')[2];
  let pool = netPools.get(host);
  if (!pool) netPools.set(host, pool = { busy: 0, queue: [], sequence: 0 });
  return new Promise((resolve, reject) => {
    pool.queue.push({ url, opts, wanted, at, resolve, reject, order: pool.sequence++ });
    pool.dirty = true;
    scheduleNet(pool);
  });
}
function scheduleNet(pool) {
  if (pool.scheduled || pool.busy >= NET_MAX || !pool.queue.length) return;
  pool.scheduled = true;
  queueMicrotask(() => { pool.scheduled = false; netPump(pool); });
}
function netNext(pool) {
  const q = pool.queue;
  if (q.length > 1 && (pool.dirty || pool.lat !== camLat || pool.lon !== camLon || pool.frame !== frame && onRover)) {
    for (const job of q) job.rank = job.at ? requestRank(job.at) : -1;
    q.sort((a, b) => b.rank - a.rank || b.order - a.order);
    pool.lat = camLat; pool.lon = camLon; pool.frame = frame; pool.dirty = false;
  }
  return q.pop();
}
/** Un signal qui s'arrête dès que l'un des deux s'arrête : l'échéance, ou l'abandon par la tuile. */
function eitherSignal(a, b) {
  if (!a || !b) return a || b;
  if (typeof AbortSignal.any === 'function') return AbortSignal.any([a, b]);
  const c = new AbortController();
  for (const s of [a, b]) { if (s.aborted) c.abort(s.reason); else s.addEventListener('abort', () => c.abort(s.reason), { once: true }); }
  return c.signal;
}
// Un refus du réseau (r2.dev au-delà de son débit répond 429 sans en-tête CORS : le navigateur n'y voit qu'une erreur)
// met la file de ce serveur en pause : 2 s, puis 4, 8… au plus 30 s. Une réponse reçue remet la pause à zéro.
function netPump(pool) {
  const now = performance.now();
  if (pool.until > now) {
    if (!pool.timer) pool.timer = setTimeout(() => { pool.timer = 0; netPump(pool); }, pool.until - now);
    return;
  }
  // À l’arrêt, la vue a la priorité. Étaler les arrivées évite de décoder tout le paysage dans la même image.
  const capacity = !onRover ? NET_MAX : looking ? 4 : 10;
  while (pool.busy < capacity && pool.queue.length) {
    const job = netNext(pool);
    if ((job.wanted && !job.wanted()) || job.opts.signal?.aborted) { job.reject(Object.assign(new Error('abandonnée'), { dropped: true })); continue; }
    // Garder des places pour les roues et le trajet si la vue change pendant un téléchargement.
    if (onRover && !looking && pool.busy >= 3 && job.at && roverTiles.rank(job.at[0], job.at[1], job.at[2]) === SCENERY) {
      pool.queue.push(job);
      break;
    }
    pool.busy++;
    (async () => {
      const t = typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(NET_TIMEOUT) : null;
      const r = await fetch(job.url, { ...job.opts, signal: eitherSignal(t, job.opts.signal) });
      pool.pause = 0;
      return new Response(await r.arrayBuffer(), { status: r.status, statusText: r.statusText, headers: r.headers });
    })().then(job.resolve, err => {
      if (err && err.name === 'TypeError') { pool.pause = Math.min(30000, (pool.pause || 1000) * 2); pool.until = performance.now() + pool.pause; }
      if (job.opts.signal?.aborted) err = Object.assign(new Error('abandonnée'), { dropped: true });
      job.reject(err);
    }).finally(() => { pool.busy--; netPump(pool); });
  }
}
async function loadBitmap(url, external = false, wanted = null, at = null, signal = null) {
  const r = await (external ? netFetch(url, signal ? { signal } : {}, wanted, at) : fetch(url));
  if (!r.ok) throw new Error(url + ' : ' + r.status);
  return createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
}
const scratch = document.createElement('canvas');
const sctx = scratch.getContext('2d', { willReadFrequently: true });
function pixelsOf(bmp) {
  if (scratch.width !== bmp.width) scratch.width = bmp.width;
  if (scratch.height !== bmp.height) scratch.height = bmp.height;
  sctx.globalCompositeOperation = 'copy';
  sctx.drawImage(bmp, 0, 0);
  const d = sctx.getImageData(0, 0, bmp.width, bmp.height).data;
  bmp.close();
  return d;
}

let low = null;                // Float32Array 1441 x 721, kilomètres
let hiRanges = null;           // [min, max] en mètres par case de niveau 3
const hiTiles = new Map();     // 'x_y' -> { d: Uint8Array 722², lo, span, last } ou Promise
let frame = 0;

function sampleLow(lat, lon) {
  const fx = clamp((wrap180(lon) + 180) * 4, 0, 1440), fy = clamp((90 - lat) * 4, 0, 720);
  const x = Math.min(fx | 0, 1439), y = Math.min(fy | 0, 719), u = fx - x, v = fy - y, i = y * 1441 + x;
  return (low[i] * (1 - u) + low[i + 1] * u) * (1 - v) + (low[i + 1441] * (1 - u) + low[i + 1442] * u) * v;
}
function sampleHi(t, tx, ty, lat, lon) {
  const fx = clamp((lon - (-180 + tx * 22.5)) * 32 + 0.5, 0, 720.999), fy = clamp((90 - ty * 22.5 - lat) * 32 + 0.5, 0, 720.999);
  const x = fx | 0, y = fy | 0, u = fx - x, v = fy - y, i = y * 722 + x, d = t.d;
  return t.lo + t.span * ((d[i] * (1 - u) + d[i + 1] * u) * (1 - v) + (d[i + 722] * (1 - u) + d[i + 723] * u) * v);
}
function hiKey(lat, lon) {
  const tx = clamp(Math.floor((wrap180(lon) + 180) / 22.5), 0, 15), ty = clamp(Math.floor((90 - lat) / 22.5), 0, 7);
  return [tx, ty];
}
function loadHi(tx, ty) {
  const k = tx + '_' + ty, e = hiTiles.get(k);
  if (e) return e instanceof Promise ? e : Promise.resolve(e);
  const p = loadBitmap(`${DATA}h/${k}.webp`).then(bmp => {
    const px = pixelsOf(bmp), d = new Uint8Array(722 * 722);
    for (let i = 0; i < d.length; i++) d[i] = px[i * 4];
    const [lo, hi] = hiRanges[ty * 16 + tx];
    const t = { d, lo: lo / 1000, span: (hi - lo) / 255000, last: frame };
    hiTiles.set(k, t);
    return t;
  }).catch(err => { hiTiles.delete(k); throw err; });
  hiTiles.set(k, p);
  return p;
}
/* ───────────── Relief fin MOLA-HRSC (200 m par point), en paquets sur R2 ─────────────
   Fabriqué par scripts/build-mars-relief.py : un paquet par case de niveau 3, lu par requêtes partielles.
   Niveau 3 : altitude exacte ; niveaux 4 à 8 : écart avec la tuile parente agrandie. Si R2 ne répond pas,
   le relief embarqué (MOLA 1,85 km) reste utilisé. */

const FINE_URL = 'https://pub-29ba919b5ccf42b4af5b2354304970a5.r2.dev/relief/v1/';
const FT = 208, FN = 210, FL0 = 3, FL1 = 8, FCOUNT = 1365;
const FBASE = [0, 1, 5, 21, 85, 341];        // rang de la première tuile de chaque niveau dans un paquet
const packs = new Map();                      // 'rx_ry' -> Promise<DataView> (en-tête)
const fine = new Map();                       // 'L/x/y' -> { h (m), L, x, y, tex, refs, last } ou Promise
const fineStat = { ok: 0, fail: 0, down: 0, t: 0 };
// R2 injoignable (erreurs réseau) : on n'insiste pas, puis on réessaie au bout d'une minute.
function fineOff() {
  if (fineStat.down <= 12 || fineStat.ok > 0) return false;
  if (performance.now() - fineStat.t < 60000) return true;
  fineStat.down = 0;
  return false;
}
const httpError = r => Object.assign(new Error('relief ' + r.status), { status: r.status });
const FUP = [0, 1].map(q => {                 // agrandissement parent -> enfant, comme dans le script
  const i = new Int32Array(FN), u = new Float32Array(FN);
  for (let k = 0; k < FN; k++) { const f = (q * FT + k) / 2 + 0.25; i[k] = Math.floor(f); u[k] = f - i[k]; }
  return { i, u };
});
function packHead(rx, ry) {
  const k = rx + '_' + ry;
  let p = packs.get(k);
  if (!p) {
    p = netFetch(`${FINE_URL}r${k}.bin`, { headers: { Range: `bytes=0-${8 + 12 * FCOUNT - 1}` } }, null, [FL0, rx, ry])
      .then(r => { if (!r.ok) throw httpError(r); return r.arrayBuffer(); })
      .then(b => { const v = new DataView(b); if (v.getUint32(0, true) !== 0x3145524d) throw new Error('relief : en-tête'); return v; });
    // Un paquet absent (404) le reste : on ne le redemande pas. Les autres échecs seront retentés.
    p.catch(e => { if (e.status !== 404 && packs.get(k) === p) packs.delete(k); });
    packs.set(k, p);
  }
  return p;
}
/* Îlots de relief très fin (scripts/build-mars-island.py) : niveaux 9 à 15 (1,6 m par point) sur une petite zone,
   dans la même chaîne d'écarts que les niveaux 4 à 8. Pas en centimètres. Index lu une fois, à l'approche. */
const ISLES = [{ name: 'jezero', lonW: 77.2229, lonE: 77.5840, latS: 18.3068, latN: 18.6693, L1: 15 }];
const ISL1 = Math.max(...ISLES.map(i => i.L1));
const isleOf = (lonW, latN, size) => ISLES.find(i => lonW < i.lonE && lonW + size > i.lonW && latN > i.latS && latN - size < i.latN);
function isleIndex(isle) {
  if (!isle.index) {
    const url = `${FINE_URL}${isle.name}.bin`;
    isle.index = netFetch(url, { headers: { Range: 'bytes=0-11' } })
      .then(r => { if (!r.ok) throw httpError(r); return r.arrayBuffer(); })
      .then(b => {
        const v = new DataView(b);
        if (v.getUint32(0, true) !== 0x3149524d) throw new Error('îlot : en-tête');
        return netFetch(url, { headers: { Range: `bytes=12-${12 + 20 * v.getUint32(4, true) - 1}` } });
      })
      .then(r => { if (!r.ok) throw httpError(r); return r.arrayBuffer(); })
      .then(b => {
        const v = new DataView(b), m = new Map();
        for (let o = 0; o < b.byteLength; o += 20) m.set(`${v.getUint8(o)}/${v.getUint32(o + 4, true)}/${v.getUint32(o + 8, true)}`,
          { url, step: v.getUint16(o + 2, true) / 100, start: v.getUint32(o + 12, true), len: v.getUint32(o + 16, true) });
        return m;
      });
    isle.index.catch(e => { if (e.status !== 404) isle.index = null; });
  }
  return isle.index;
}
/** Relief fin le plus détaillé pour une tuile (l, x, y) : dans un îlot, jusqu'à son niveau maxi ; sinon niveau 8. */
/** Niveau le plus fin de relief qu'une tuile peut recevoir (îlot ou non). */
function fineTop(l, lonW, latN, size) {
  const isle = l > FL1 ? isleOf(lonW, latN, size) : null;
  return Math.min(l, isle ? isle.L1 : FL1);
}
// Cases de relief voulues par les tuiles affichées (et toute leur chaîne de parents) : une requête en file pour une case
// que plus personne ne veut est abandonnée avant le téléchargement.
const fineWant = new Map();
function wantFine(keys, d) {
  for (const k of keys) { const v = (fineWant.get(k) || 0) + d; if (v > 0) fineWant.set(k, v); else fineWant.delete(k); }
}
const fineWanted = key => fineWant.has(key);
let fineGen = 0;                     // compte les arrivées de relief fin : les tuiles affichées revoient alors le leur
async function loadFineFor(l, x, y, lonW, latN, size) {
  const isle = l > FL1 ? isleOf(lonW, latN, size) : null;
  if (isle) {
    const idx = await isleIndex(isle).catch(() => null);
    if (idx) for (let L = Math.min(l, isle.L1); L > FL1; L--) {
      const k = `${L}/${x >> (l - L)}/${y >> (l - L)}`;
      if (idx.has(k)) return loadFine(L, x >> (l - L), y >> (l - L), idx);
    }
  }
  const fl = Math.min(l, FL1);
  return loadFine(fl, x >> (l - fl), y >> (l - fl));
}
async function fetchFine(L, x, y, idx) {
  if (L > FL1) {
    const e = idx.get(`${L}/${x}/${y}`);
    const r = await netFetch(e.url, { headers: { Range: `bytes=${e.start}-${e.start + e.len - 1}` } }, () => fineWanted(`${L}/${x}/${y}`), [L, x, y]);
    if (!r.ok) throw httpError(r);
    const bmp = await createImageBitmap(new Blob([await r.arrayBuffer()], { type: 'image/webp' }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    return { px: pixelsOf(bmp), step: e.step };
  }
  const d = L - FL0, rx = x >> d, ry = y >> d, s = 2 ** d;
  const head = await packHead(rx, ry);
  const o = 8 + 12 * (FBASE[d] + (y - ry * s) * s + (x - rx * s));
  const start = head.getUint32(o, true), len = head.getUint32(o + 4, true), step = head.getUint16(o + 8, true);
  const r = await netFetch(`${FINE_URL}r${rx}_${ry}.bin`, { headers: { Range: `bytes=${start}-${start + len - 1}` } }, () => fineWanted(`${L}/${x}/${y}`), [L, x, y]);
  if (!r.ok) throw httpError(r);
  const blob = new Blob([await r.arrayBuffer()], { type: 'image/webp' });
  const bmp = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  return { px: pixelsOf(bmp), step };
}
function loadFine(L, x, y, idx) {
  const key = `${L}/${x}/${y}`, e = fine.get(key);
  if (e) { if (!(e instanceof Promise)) e.last = frame; return e instanceof Promise ? e : Promise.resolve(e); }
  const p = (async () => {
    // Le parent ne sert qu'au décodage : les deux téléchargements partent ensemble, pas l'un après l'autre.
    const [parent, { px, step }] = await Promise.all([L > FL0 ? loadFine(L - 1, x >> 1, y >> 1, idx) : null, fetchFine(L, x, y, idx)]);
    const h = new Float32Array(FN * FN);
    if (!parent) for (let i = 0; i < h.length; i++) h[i] = px[i * 4] * 256 + px[i * 4 + 1] - 10000;
    else {
      const P = parent.h, X = FUP[x & 1], Y = FUP[y & 1];
      for (let j = 0, k = 0; j < FN; j++) {
        const r0 = Y.i[j] * FN, r1 = r0 + FN, v = Y.u[j];
        for (let i = 0; i < FN; i++, k++) {
          const c = X.i[i], u = X.u[i];
          const up = (P[r0 + c] * (1 - u) + P[r0 + c + 1] * u) * (1 - v) + (P[r1 + c] * (1 - u) + P[r1 + c + 1] * u) * v;
          h[k] = up + (px[k * 4] - 128) * step;
        }
      }
    }
    const size = 180 / 2 ** L;
    const t = { h, L, x, y, lonW: -180 + x * size, latN: 90 - y * size, pitch: size / FT, tex: null, refs: 0, last: frame };
    fine.set(key, t);
    fineStat.ok++; fineGen++;
    return t;
  })();
  p.catch(e => {
    if (!e.dropped) { fineStat.fail++; if (!e.status) { fineStat.down++; fineStat.t = performance.now(); } }
    if (fine.get(key) === p) fine.delete(key);
  });
  fine.set(key, p);
  return p;
}
/** Altitude (m) dans une tuile de relief fin, interpolée. */
function sampleFine(t, lat, lon) {
  const fx = clamp((lon - t.lonW) / t.pitch + 0.5, 0, FN - 1.001), fy = clamp((t.latN - lat) / t.pitch + 0.5, 0, FN - 1.001);
  const x = fx | 0, y = fy | 0, u = fx - x, v = fy - y, i = y * FN + x, h = t.h;
  return (h[i] * (1 - u) + h[i + 1] * u) * (1 - v) + (h[i + FN] * (1 - u) + h[i + FN + 1] * u) * v;
}
// Le code croît avec la pente. Entre deux bornes de même code, on peut éviter la puissance.
const slopeCode = v => Math.round(127.5 + 127 * Math.sign(v) * Math.min(Math.abs(v), 1) ** 0.7);
const slopeCodes = Uint8Array.from({ length: 4097 }, (_, i) => slopeCode(i / 2048 - 1));
function encodeSlope(v) {
  if (v <= -1) return slopeCodes[0];
  if (v >= 1) return slopeCodes[4096];
  const i = Math.floor(v * 2048) + 2048;
  return slopeCodes[i] === slopeCodes[i + 1] ? slopeCodes[i] : slopeCode(v);
}
/** Pentes est et nord de la tuile, codées comme les tuiles de pentes embarquées (puissance 0,7). */
function fineTexture(t) {
  if (t.tex) return t.tex;
  const p = t.pitch, dy = 2 * p * DEG * R * 1000, h = t.h, d = new Uint8Array(FN * FN * 2);
  for (let j = 0, k = 0; j < FN; j++) {
    const lat = t.latN - (j - 0.5) * p, dx = dy * Math.max(Math.cos(lat * DEG), 0.02);
    const jn = Math.max(j - 1, 0) * FN, js = Math.min(j + 1, FN - 1) * FN, row = j * FN;
    for (let i = 0; i < FN; i++, k++) {
      const ie = Math.min(i + 1, FN - 1), iw = Math.max(i - 1, 0);
      d[k * 2] = encodeSlope((h[row + ie] - h[row + iw]) / (dx * (ie - iw) / 2));
      d[k * 2 + 1] = encodeSlope((h[jn + i] - h[js + i]) / (dy * ((js - jn) / FN) / 2));
    }
  }
  const tex = new THREE.DataTexture(d, FN, FN, THREE.RGFormat, THREE.UnsignedByteType);
  tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter; tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return (t.tex = tex);
}
function pruneFine() {
  for (const [k, t] of fine) if (!(t instanceof Promise) && t.refs <= 0 && t.last < frame - 600) {
    if (t.tex) t.tex.dispose();
    fine.delete(k);
  }
}

/** Altitude du sol en km au-dessus de l'aréoïde ; détaillée si la case est déjà chargée. */
function heightAt(lat, lon) {
  lon = wrap180(lon);
  const top = ISLES.some(i => lon >= i.lonW && lon < i.lonE && lat > i.latS && lat <= i.latN) ? ISL1 : FL1;
  for (let L = top; L >= FL0; L--) {          // le relief fin le plus détaillé déjà chargé
    const s = 180 / 2 ** L, x = clamp(Math.floor((lon + 180) / s), 0, 2 ** (L + 1) - 1), y = clamp(Math.floor((90 - lat) / s), 0, 2 ** L - 1);
    const f = fine.get(`${L}/${x}/${y}`);
    if (f && !(f instanceof Promise)) { f.last = frame; return sampleFine(f, lat, lon) / 1000; }
  }
  const [tx, ty] = hiKey(lat, lon), t = hiTiles.get(tx + '_' + ty);
  if (t && !(t instanceof Promise)) { t.last = frame; return sampleHi(t, tx, ty, lat, lon); }
  return sampleLow(lat, lon);
}

/* ───────────── Rendu ───────────── */

const canvas = $('cv');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.autoClear = false;
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;   // les shaders font eux-mêmes la courbe de rendu
const coarse = matchMedia('(pointer:coarse)').matches;
const DETAIL = coarse ? 2.2 : 1.5;                        // taille visée d'un point de donnée à l'écran, en pixels
const scene = new THREE.Scene(), sky = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, 1, 1, 1e5);
const GROUND_CELLS_PER_KM = 500; // cellules de deux mètres, numérotées sur toute la planète
const GROUND_REACH = 2.4;        // km depuis la caméra, borne du calcul pour les grandes formes

const shared = {
  uSun: { value: new THREE.Vector3(1, 0, 0) },
  uCam: { value: new THREE.Vector3() },
  uEx: { value: 1 },
  uHs: { value: 11 },
  uPix: { value: 0.001 },      // angle d'un pixel, en radians
  tGround: { value: null }, uGroundUp: { value: new THREE.Vector3() }, uGroundMix: { value: 0 },
  uGroundAxes: { value: new THREE.Vector3() }, tFields: { value: null }, tGroundNoise: { value: null },
  uGrainReady: { value: 0 }, uFieldsReady: { value: 0 },
  tInertia: { value: null }, uInertiaReady: { value: 0 },
  uTerra: { value: 0 },        // avancement de la terraformation, de 0 à 1
  uSea: { value: -20 },        // niveau de la mer, en km par rapport au niveau zéro
  uWet: { value: 0 },          // humidité : lacs, fleuves, végétation
  uTime: { value: 0 },
  uHD: { value: false }, tHD: { value: null },
  uKGain: { value: 1.6 },        // contraste du détail CTX (exposant sur le rapport de luminance)
};

const ATMO = /* glsl */`
uniform vec3 uSun, uCam;
uniform float uHs, uEx, uTerra;
const float RP = 3389.5;
vec2 hitSphere(vec3 ro, vec3 rd, float r) {
  float b = dot(ro, rd), c = dot(ro, ro) - r * r, h = b * b - c;
  if (h < 0.0) return vec2(1e9, -1e9);
  h = sqrt(h);
  return vec2(-b - h, -b + h);
}
// Poussière en suspension : densité exponentielle, ciel caramel le jour, lueur bleue vers le Soleil bas.
// Renvoie la lumière diffusée (rgb) et la transmission (a) le long du rayon.
vec4 atmosphere(vec3 ro, vec3 rd, float tmax, int steps) {
  vec2 t = hitSphere(ro, rd, RP + 7.0 * uHs);
  float t0 = max(t.x, 0.0), t1 = min(t.y, tmax);
  if (t1 <= t0) return vec4(0.0, 0.0, 0.0, 1.0);
  float dt = (t1 - t0) / float(steps), beta = mix(0.1, 0.13, uTerra) / uHs, od = 0.0;
  float cs = dot(rd, uSun), fwd = max(cs, 0.0);
  float broad = 0.75 + 0.5 * fwd * fwd * fwd, glow = pow(fwd, 60.0) * 2.0 + pow(fwd, 12.0) * 0.22;
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 16; i++) {
    if (i >= steps) break;
    vec3 p = ro + rd * (t0 + (float(i) + 0.5) * dt);
    float r = length(p), h = max(r - RP, -12.0 * uEx);
    float dens = exp(-h / uHs), mu = dot(p, uSun) / r;
    float lit = smoothstep(-0.05, 0.12, mu + sqrt(2.0 * max(h, 0.0) / RP));
    float low = 1.0 - smoothstep(0.0, 0.35, mu);
    vec3 c = mix(vec3(0.80, 0.56, 0.38), vec3(0.20, 0.40, 0.92), uTerra) * broad * mix(1.0, 0.45, low)
      + mix(vec3(0.32, 0.50, 0.95), vec3(1.0, 0.50, 0.22), uTerra) * glow * (0.25 + low);
    od += dens * dt * 0.5;
    sum += exp(-beta * od) * dens * dt * lit * c;
    od += dens * dt * 0.5;
  }
  return vec4(sum * beta * 1.5, exp(-beta * od));
}
vec3 display(vec3 c) { c = 1.0 - exp(-c * 1.25); return pow(c * c * (3.0 - 2.0 * c) * 0.35 + c * 0.65, vec3(1.0 / 2.2)); }
`;

const TERRAIN_NOISE = /* glsl */`
float hash(ivec3 p) {
  uint n = uint(p.x) * 1597334673u ^ uint(p.y) * 3812015801u ^ uint(p.z) * 2798796415u;
  n = (n ^ (n >> 15u)) * 2246822519u; n ^= n >> 13u;
  return float(n >> 8u) / 16777216.0;
}
vec4 noised(vec3 x) {         // bruit de valeur et son gradient
  vec3 i = floor(x), f = x - i, u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0), du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  ivec3 I = ivec3(i);
  float a = hash(I), b = hash(I + ivec3(1, 0, 0)), c = hash(I + ivec3(0, 1, 0)), d = hash(I + ivec3(1, 1, 0));
  float e = hash(I + ivec3(0, 0, 1)), g = hash(I + ivec3(1, 0, 1)), h = hash(I + ivec3(0, 1, 1)), k = hash(I + ivec3(1, 1, 1));
  float k1 = b - a, k2 = c - a, k3 = e - a, k4 = a - b - c + d, k5 = a - c - e + h, k6 = a - b - e + g, k7 = -a + b + c - d + e - g - h + k;
  return vec4(-1.0 + 2.0 * (a + k1 * u.x + k2 * u.y + k3 * u.z + k4 * u.x * u.y + k5 * u.y * u.z + k6 * u.z * u.x + k7 * u.x * u.y * u.z),
    2.0 * du * vec3(k1 + k4 * u.y + k6 * u.z + k7 * u.y * u.z, k2 + k5 * u.z + k4 * u.x + k7 * u.z * u.x, k3 + k6 * u.x + k5 * u.y + k7 * u.x * u.y));
}`;

const terrainVert = /* glsl */`
attribute vec3 aUp;
attribute float aH, aSkirt;
uniform float uEx, uSkirt, uSea;
varying vec2 vUv;
varying vec3 vPos;
varying float vH;
#ifdef GROUND_DETAIL
uniform vec3 uGroundPhase;
uniform sampler2D tInertia, tK;
uniform vec4 uWx, uKx;
uniform float uK;
uniform vec2 uPhotoMeters;
uniform float uEastHalf, uInertiaReady;
uniform vec3 uCam;
uniform float uGroundMix;
varying vec4 vGround;
varying float vDust;
varying vec2 vInertia;
varying vec3 vDeposit;
${TERRAIN_NOISE}
#endif
void main() {
  float h = max(aH, uSea);             // la mer aplatit les fonds
  vH = aH;
  vec3 p = position + aUp * (h * uEx - aSkirt * uSkirt * max(uEx, 1.0));
  vUv = uv;
  vPos = (modelMatrix * vec4(p, 1.0)).xyz;
#ifdef GROUND_DETAIL
  // La partie entière du centre reste dans uGroundCell pour garder la précision sous les roues.
  vGround = vec4(position * ${GROUND_CELLS_PER_KM}.0 + uGroundPhase, 0.0);
  vDust = 0.0; vInertia = vec2(0.0); vDeposit = vec3(0.0);
  vec3 delta = vPos - uCam;
  // Inclure les sommets de toute maille L12 traversée par la limite du rendu.
  if (uGroundMix > 0.0 && dot(delta, delta) < ${(GROUND_REACH + .10) ** 2}) {
    // Des dépôts qui se prolongent sur le trajet et des transitions plus courtes à leurs bords.
    vGround.w = noised(aUp * ${R / .42}).x;
    vDust = noised(aUp * ${R / .055} + 31.7).x;
    if (uInertiaReady > 0.0) {
      vec2 ll = uWx.zw + uv * uWx.xy;
      vInertia = uInertiaReady * textureLod(tInertia, vec2((uEastHalf + ll.x) * .5, ll.y), 0.0).rg;
    }
    if (uK > 0.5) {
      // Le maillage proche suffit pour comparer le dépôt (~20 m) et son voisinage (~100 m).
      vec2 texUV = uKx.zw + uv * uKx.xy;
      float lod = max(0.0, log2(20.0 / uPhotoMeters.x));
      vec2 nearby = textureLod(tK, texUV, lod).rg, area = textureLod(tK, texUV, lod + 2.3).rg;
      float grey = nearby.r / max(nearby.g, .004), mean = area.r / max(area.g, .004);
      // Au bord d'une image CTX, revenir à la teinte orbitale, commune aux tuiles voisines.
      vec2 edge = min(texUV, 1.0 - texUV) * vec2(textureSize(tK, 0));
      float interior = smoothstep(0.0, exp2(lod + 2.3), min(edge.x, edge.y));
      float valid = interior * smoothstep(.3, .8, min(nearby.g, area.g));
      vDeposit = valid * vec3(mean, clamp((grey - mean) / max(mean, .06), -.28, .28), 1.0);
    }
  }
#endif
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;

const terrainFrag = /* glsl */`
precision highp float;
precision highp int;
${ATMO}
uniform sampler2D tColor, tNorm, tK, tK0, tFine, tI, tI0;
uniform vec4 uIx, uI0x;
uniform float uI;
uniform vec4 uFx;             // échelle et décalage vers la tuile de relief fin (210 points, dont 1 de marge)
uniform float uFine;
uniform vec4 uKx, uK0x;       // échelle et décalage vers l'image CTX de la tuile, et vers celle de référence
uniform float uK, uKGain;
uniform vec4 uCx, uNx;        // échelle (xy) et décalage (zw) vers la tuile de couleur / de pentes
uniform float uSmooth, uPix, uSea, uWet, uTime;
uniform sampler2D tRiver, tLake;
uniform vec4 uWx;
uniform sampler2D tHD;
uniform bool uHD;
uniform float uEastHalf;
#ifdef GROUND_DETAIL
uniform sampler2D tGround, tFields;
uniform highp sampler3D tGroundNoise;
uniform vec2 uPhotoMeters; // CTX et HiRISE, selon le niveau réellement affiché
uniform float uGrainReady, uFieldsReady;
uniform vec3 uGroundAxes, uGroundCell;
uniform float uGroundMix;
varying vec4 vGround;
varying float vDust;
varying vec2 vInertia;
varying vec3 vDeposit;

vec4 groundChip(sampler2D source, ivec2 cell, vec2 local, vec2 dx, vec2 dy, bool fields) {
  uint bits = uint(cell.x) * 1597334673u ^ uint(cell.y) * 3812015801u;
  bits = (bits ^ (bits >> 16u)) * 2246822519u;
  bits ^= bits >> 13u;
  float angle = float(bits & 255u) * (6.2831853 / 256.0) - 3.14159;
  vec2 axis = vec2(cos(angle), sin(angle));
  float scale = 0.74 + float((bits >> 8u) & 255u) * (0.52 / 255.0);
  mat2 basis = mat2(axis, vec2(-axis.y, axis.x)) * scale;
  vec2 offset = vec2((bits >> 16u) & 255u, bits >> 24u) / 256.0;
  vec4 sampleValue = textureGrad(source, basis * local + offset, basis * dx, basis * dy);
  if (fields) return sampleValue - 128.0 / 255.0;
  float height = (1.0 - sampleValue.a) * (255.0 / 140.0);
  return vec4(sampleValue.rgb - 128.0 / 255.0, height * height);
}

vec4 groundPlane(sampler2D source, vec2 uv, vec2 origin, vec2 dx, vec2 dy, bool fields) {
  // Mélange par triangles adapté de Mikkelsen, « Practical Real-Time Hex-Tiling » (JCGT, 2022).
  ivec2 cell = ivec2(origin) + ivec2(floor(uv));
  vec2 f = fract(uv);
  vec2 corner = f.x + f.y < 1.0 ? vec2(0.0) : vec2(1.0);
  vec2 edge = abs(f - corner);
  vec3 w = vec3(1.0 - edge.x - edge.y, edge.x, edge.y);
  w *= w;
  vec2 b = vec2(1.0 - corner.x, corner.y), c = b.yx;
  vec4 blend = vec4(0.0);
  if (w.x > .0008) blend += w.x * groundChip(source, cell + ivec2(corner), f - corner, dx, dy, fields);
  if (w.y > .0008) blend += w.y * groundChip(source, cell + ivec2(b), f - b, dx, dy, fields);
  if (w.z > .0008) blend += w.z * groundChip(source, cell + ivec2(c), f - c, dx, dy, fields);
  vec4 contrast = blend * inversesqrt(dot(w, w));
  if (!fields) contrast.a = blend.a / dot(w, vec3(1.0)); // hauteur moyenne des petites pierres
  return contrast;
}
vec4 groundMaterial(sampler2D source, vec3 p, vec3 origin, vec3 dx, vec3 dy, bool fields) {
  vec4 v = vec4(0.0);
  if (uGroundAxes.x > 0.0) v += uGroundAxes.x * groundPlane(source, p.zy, origin.zy, dx.zy, dy.zy, fields);
  if (uGroundAxes.y > 0.0) v += uGroundAxes.y * groundPlane(source, p.xz, origin.xz, dx.xz, dy.xz, fields);
  if (uGroundAxes.z > 0.0) v += uGroundAxes.z * groundPlane(source, p.xy, origin.xy, dx.xy, dy.xy, fields);
  return v;
}

vec4 soilNoise(vec3 lattice) {
  vec3 f = fract(lattice);
  vec3 uvw = (floor(lattice) + f * f * (3.0 - 2.0 * f) + .5) / 32.0;
  return textureLod(tGroundNoise, uvw, 0.0) * 2.0 - 1.0;
}

// Un pixel de la photo doit couvrir plusieurs pixels de l'écran pour appeler du détail.
float missingDetail(float screenMeters, float sourceMeters, vec2 band) {
  return smoothstep(band.x, band.y, sourceMeters)
       * (1.0 - smoothstep(0.35, 1.0, screenMeters / sourceMeters));
}

#endif
varying float vH;
varying vec2 vUv;
varying vec3 vPos;

float bicubic(vec2 p) {       // B-spline en 4 lectures, p en pixels de la texture de pentes
  vec2 q = p - 0.5, i = floor(q), f = q - i, f2 = f * f, f3 = f2 * f;
  vec2 w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0, w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0;
  vec2 w3 = f3 / 6.0, w2 = 1.0 - w0 - w1 - w3;
  vec2 g0 = w0 + w1, g1 = w2 + w3;
  vec2 h0 = i - 0.5 + w1 / g0, h1 = i + 1.5 + w3 / g1, s = vec2(${2 * (NPX + 2 * GUT)}.0, ${NPX + 2 * GUT}.0);
  return g0.y * (g0.x * textureLod(tNorm, vec2(h0.x, h0.y) / s, 0.0).r + g1.x * textureLod(tNorm, vec2(h1.x, h0.y) / s, 0.0).r)
       + g1.y * (g0.x * textureLod(tNorm, vec2(h0.x, h1.y) / s, 0.0).r + g1.x * textureLod(tNorm, vec2(h1.x, h1.y) / s, 0.0).r);
}
float slope(float v) { float e = (v * 255.0 - 127.5) / 127.0; return sign(e) * pow(abs(e), 1.0 / 0.7); }

${TERRAIN_NOISE}

void main() {
  vec3 up = normalize(vPos);
  vec3 east = cross(vec3(0.0, 1.0, 0.0), up);
  east = dot(east, east) < 1e-8 ? vec3(0.0, 0.0, -1.0) : normalize(east);
  vec3 north = cross(up, east);

  vec2 uc = (float(${GUT}) + (uCx.zw + vUv * uCx.xy) * float(${CPX})) / float(${CPX + 2 * GUT});
  vec3 albedo = texture2D(tColor, uc).rgb;
  float orbitalTone = dot(albedo, vec3(0.3, 0.55, 0.15));
  albedo = mix(vec3(dot(albedo, vec3(0.3, 0.55, 0.15))), albedo, 0.9);
  // Image CTX en noir et blanc : son rapport à elle-même vue à 2,6 km par pixel module la carte couleur,
  // qui garde les teintes et les grandes nuances ; CTX n'ajoute que ce qui est plus fin qu'elle.
  float kDet = 0.0;
  if (uK > 0.5) {
    vec2 a = texture2D(tK, uKx.zw + vUv * uKx.xy).rg, a0 = texture2D(tK0, uK0x.zw + vUv * uK0x.xy).rg;
    float g = a.r / max(a.g, 0.004), g0 = a0.r / max(a0.g, 0.004);
    float r = clamp(pow((g + 0.02) / (g0 + 0.02), 2.2 * uKGain), 0.2, 3.5);
    // Trous de la mosaïque : pas de donnée, ni dans l'image ni dans sa référence (canal vert, voir maskedTexture).
    // Vers les pôles, givre et glace font ressortir les écarts de luminosité entre bandes CTX (une par orbite,
    // du nord au sud) : le détail s'efface entre 62° et 75° de latitude.
    kDet = smoothstep(0.3, 0.8, a.g) * smoothstep(0.3, 0.8, a0.g) * (1.0 - smoothstep(0.883, 0.966, abs(up.y)));
    albedo *= mix(1.0, r, kDet);
  }
  // HiRISE, là où il existe : même principe, par rapport à lui-même vu à 5 m par pixel (la finesse de CTX).
  float ctxMask = kDet, photoMask = 0.0;
  if (uI > 0.5) {
    vec2 a = texture2D(tI, uIx.zw + vUv * uIx.xy).rg, a0 = texture2D(tI0, uI0x.zw + vUv * uI0x.xy).rg;
    float g = a.r / max(a.g, 0.004), g0 = a0.r / max(a0.g, 0.004);
    float r = clamp(pow((g + 0.02) / (g0 + 0.02), 2.2 * uKGain), 0.2, 3.5);
    float m = smoothstep(0.3, 0.8, a.g) * smoothstep(0.3, 0.8, a0.g);
    photoMask = m;
    albedo *= mix(1.0, r, m);
    kDet = max(kDet, m);
  }

  vec2 pn = float(${GUT}) + (uNx.zw + vUv * uNx.xy) * float(${NPX});
  vec2 pn2 = pn + vec2(${NPX + 2 * GUT}.0, 0.0), sz = vec2(${2 * (NPX + 2 * GUT)}.0, ${NPX + 2 * GUT}.0);
  float se, sn;
  if (uFine > 0.5) {
    vec2 f = texture2D(tFine, (1.0 + (uFx.zw + vUv * uFx.xy) * ${FT}.0) / ${FN}.0).rg;
    se = slope(f.r); sn = slope(f.g);
  }
  else if (uSmooth > 0.5) { se = slope(bicubic(pn)); sn = slope(bicubic(pn2)); }
  else { se = slope(texture2D(tNorm, pn / sz).r); sn = slope(texture2D(tNorm, pn2 / sz).r); }

  // ── Terraformation : eau dans les creux, végétation selon la latitude, l'altitude et l'humidité ──
  float water = 0.0, ice = 0.0, depthKm = 0.0, cover = 0.0;
  if (uWet > 0.0) {
    vec2 uw = uWx.zw + vUv * uWx.xy;
    float riv = texture2D(tRiver, uw).r, lk = texture2D(tLake, uw).r, sinLat = abs(up.y);
    float coast = noised(vPos / 23.0).x * 0.035;
    float sea = step(vH + coast, uSea);
    float lake = smoothstep(1.0 - 0.72 * uWet, 1.03 - 0.72 * uWet, lk) * step(0.004, lk);
    float thr = mix(0.92, 0.3, uWet), river = smoothstep(thr, thr + 0.1, riv) * (1.0 - smoothstep(6.0, 7.5, vH));
    water = max(sea, max(lake, river));
    depthKm = max(uSea - vH, 0.0) * sea + 0.3 * (1.0 - sea);
    float elev = max(vH - max(uSea, -4.5), 0.0);
    vec4 n1 = noised(vPos / 260.0), n2 = noised(vPos / 70.0 + 9.0);
    float temp = mix(-0.75, 1.05, uTerra) - sinLat * sinLat * 1.25 - elev * 0.085 + 0.08 * n2.x;
    float moist = clamp(0.72 - elev * 0.065 + 0.3 * n1.x + 0.12 * n2.x + riv * 0.5 + lk, 0.0, 1.0) * uWet;
    float bare = smoothstep(0.18, 0.5, length(vec2(se, sn)));
    float green = smoothstep(-0.05, 0.3, temp) * smoothstep(0.2, 0.5, moist) * (1.0 - bare);
    float lum = clamp(dot(albedo, vec3(0.3, 0.55, 0.15)) / 0.22, 0.4, 1.8);
    vec3 veg = mix(vec3(0.20, 0.19, 0.10), vec3(0.15, 0.25, 0.07), smoothstep(0.45, 0.75, uTerra) * smoothstep(0.1, 0.45, temp));     // lichens et toundra, puis prairie
    veg = mix(veg, vec3(0.035, 0.12, 0.04), smoothstep(0.25, 0.6, temp) * smoothstep(0.5, 0.78, moist) * smoothstep(0.55, 0.9, uTerra));   // forêt
    albedo = mix(albedo, veg * (0.5 + 0.55 * lum), green);
    float snow = smoothstep(-0.32, -0.55, temp) * smoothstep(0.25, 0.7, uWet) * (1.0 - smoothstep(9.0, 12.0, vH)) * smoothstep(0.15, 0.4, moist + 0.3);
    albedo = mix(albedo, vec3(0.88, 0.90, 0.93), snow * 0.9 * (1.0 - bare * 0.6));
    cover = max(green, snow * (1.0 - bare * 0.6));
    ice = water * smoothstep(-0.25, -0.45, temp);
    vec3 wcol = mix(vec3(0.04, 0.24, 0.30), vec3(0.008, 0.05, 0.16), smoothstep(0.0, 1.0, depthKm));
    albedo = mix(albedo, mix(wcol, vec3(0.82, 0.88, 0.93), ice), water);
    se *= 1.0 - water; sn *= 1.0 - water;
  }

  // De près, les données (1,85 km par point) ne suffisent plus : un grain fractal prend le relais,
  // plus marqué là où le terrain réel est accidenté. Chaque octave s'efface quand elle devient plus fine qu'un pixel.
  vec3 toCam = uCam - vPos;
  float dist = length(toCam), near = 1.0 - smoothstep(60.0, 900.0, dist);
  float terrainGrade = length(vec2(se, sn)), coarseNoise = 1.0;
#ifdef GROUND_DETAIL
  vec3 dx = dFdx(vGround.xyz), dy = dFdy(vGround.xyz);
  float height = 0.0, weight = 0.0;
  if (uGroundMix > 0.0 && dist < ${GROUND_REACH}) {
    float frost = smoothstep(0.91, 0.99, abs(up.y)) * smoothstep(0.5, 0.8, orbitalTone);
    weight = uGroundMix * (1.0 - smoothstep(.85, ${GROUND_REACH}, dist))
                 * (1.0 - max(frost, max(water, cover)));
    // Les coordonnées de grain sont en cellules de deux mètres. L'aire projetée tient compte de la vue rasante.
    float screenMeters = 2.0 * sqrt(length(cross(dx, dy)));
    vec2 bands = vec2(0.65, 3.2); // formes de conduite, du gravier aux petites plaques
    float fieldMix = mix(1.0, missingDetail(screenMeters, uPhotoMeters.x, bands), ctxMask);
    fieldMix = mix(fieldMix, missingDetail(screenMeters, uPhotoMeters.y, bands), photoMask)
             * (1.0 - smoothstep(.55, 3.2, screenMeters)) * uFieldsReady;
    // CTX décrit déjà les variations de dizaines de mètres. Au sol, garder le travail pour le détail manquant.
    coarseNoise -= weight * ctxMask * fieldMix;
    // Au niveau HiRISE le plus fin, seul le grain sous le décimètre peut encore manquer.
    float grainMix = mix(1.0, missingDetail(screenMeters, uPhotoMeters.x, vec2(.02,.12)), ctxMask);
    grainMix = mix(grainMix, missingDetail(screenMeters, uPhotoMeters.y, vec2(.02,.12)), photoMask)
             * (1.0 - smoothstep(.012,.050,screenMeters)) * uGrainReady;
    if (weight > 0.0 && max(fieldMix, grainMix) > 0.0) {
      float tone = orbitalTone * (1.0 - ctxMask * vDeposit.z) + ctxMask * vDeposit.x;
      float deposit = ctxMask * vDeposit.y;
      // TES situe les grandes régions. Pente et contraste CTX modulent les dépôts à l’intérieur.
      // L’inertie seule ne distingue ni une dalle d’un bloc, ni la poussière du sable fin.
      float estimate = .44 + .90 * min(terrainGrade, .35) + .36 * (.48 - tone);
      float bulk = mix(estimate, vInertia.x / max(.004, vInertia.y), .90 * vInertia.y);
      float surface = bulk + .16 * vGround.w + .042 * vDust + .95 * deposit;
      float sand = (1.0 - smoothstep(.30, .43, surface)) * (1.0 - smoothstep(.09, .23, terrainGrade));
      float bedrock = (1.0 - sand) * smoothstep(.47, .66, surface + .80 * terrainGrade);
      float plates = bedrock * (1.0 - smoothstep(.045, .15, terrainGrade + .045 * vGround.w));
      float rock = bedrock - plates, gravel = max(0.0, 1.0 - sand - bedrock);
      float variation = 0.0;
      if (fieldMix > 0.0) {
        const float span = 8.0; // 16 m : séparer origine et reste pour raccorder les tuiles
        vec3 coords = (vGround.xyz + mod(uGroundCell, span)) / span;
        // Une origine commune aux tuiles porte les variations à 32 m et à 8 m.
        // 512 cellules couvrent une période entière du bruit le plus large.
        vec3 p = vGround.xyz + mod(uGroundCell, 512.0);
        vec4 broad = soilNoise(p / 16.0), local = soilNoise(p / 4.0);
        float photoDetail = 1.0 - smoothstep(.20, .95, screenMeters);
        vec4 f = vec4(0.0);
        if (photoDetail > 0.0) {
          vec3 warp = .44 * broad.rgb + .16 * local.gbr;
          f = photoDetail * groundMaterial(tFields, coords + warp, floor(uGroundCell / span),
                                           dx / span, dy / span, true);
        }
        float field = gravel * (1.48 * f.r - .50 * abs(f.r)) + rock * f.g + plates * f.b;
        if (sand > 0.0) {
          // Des crêtes irrégulières se forment sur les contours d’un bruit étiré par le vent.
          // Les coefficients entiers raccordent ses trois axes à chaque changement d’origine.
          const vec3 wind = vec3(3., 7., -2.) / 8.;
          vec3 bed = vec3(dot(p, wind), dot(p, vec3(2., -1., 1.) / 16.),
                          dot(p, vec3(1., 0., 2.) / 16.)) + 1.7 * broad.brg + .68 * local.grb;
          vec4 drift = soilNoise(bed);
          float trace = abs(drift.r + .32 * drift.g + .25 * local.b);
          float ridge = 1.0 - smoothstep(.012, .35, trace);
          float exposure = smoothstep(-.45, .68, broad.g + .70 * local.a);
          float width = max(abs(dot(dx, wind)), abs(dot(dy, wind))) + .15 * screenMeters;
          float ripple = (ridge - .27) * (1.0 - smoothstep(.20, .95, width));
          field += sand * ((.46 + .18 * local.g) * f.a + (.015 + .21 * exposure) * ripple);
        }
        // Légères variations de dépôt, lisibles là où les petits grains se confondent.
        field += (.055 * local.a + .037 * broad.g) * (1.0 - .65 * photoMask);
        variation += fieldMix * 1.65 * field;
        height += fieldMix * .036 * field;
      }
      if (grainMix > 0.0) {
        vec4 m = groundMaterial(tGround, vGround.xyz, uGroundCell, dx, dy, false);
        float grain = gravel * m.r + bedrock * m.g + sand * .65 * m.b;
        float stones = m.a * (.78 * gravel + rock + .10 * plates);
        variation += grainMix * (1.12 * grain - .24 * smoothstep(.015,.18,stones));
        height += grainMix * (.0012 * grain + .028 * stones);
      }
      albedo *= 1.0 + weight * clamp(variation, -.66, .64);
    }
  }
  // Les quatre pixels voisins calculent leurs dérivées, y compris au bord d'une photo.
  vec2 dh = vec2(dFdx(height), dFdy(height));
  if (weight > 0.0) {
    vec3 tx = cross(dy, up), ty = cross(up, dx);
    float det = dot(dx, tx);
    vec3 g = clamp((dh.x * tx + dh.y * ty) * sign(det) / max(abs(det), 1e-8), -.85, .85);
    se += weight * dot(g, east); sn += weight * dot(g, north);
  }
#endif
  if (near > 0.0 && photoMask < 1.0 && coarseNoise > 0.0) {
    float px = dist * uPix, rough = 0.35 + 5.0 * terrainGrade, wl = 12.0, tone = 0.0, amp = 1.0;
    vec3 g = vec3(0.0);
    for (int i = 0; i < ${coarse ? 7 : 9}; i++) {
      float w = smoothstep(2.0, 6.0, wl / px);
      if (w > 0.0) { vec4 n = noised(vPos / wl + float(i) * 17.3); g += n.yzw * w * amp; tone += n.x * w * amp; }
      wl *= 0.5; amp *= 0.85;
    }
    float k = 0.026 * rough * near * coarseNoise * (1.0 - water) * (1.0 - 0.6 * kDet) * (1.0 - photoMask);
    se += dot(g, east) * k; sn += dot(g, north) * k;
    albedo *= 1.0 + 0.045 * tone * near * coarseNoise * (1.0 - kDet);
  }

  vec3 n = normalize(up - uEx * (se * east + sn * north));
  float geo = dot(up, uSun), shade = smoothstep(-0.03, 0.07, geo);
  float diff = max(dot(n, uSun), 0.0) * shade;
  vec3 sunCol = mix(vec3(1.0, 0.62, 0.40) * 0.75, vec3(1.0, 0.97, 0.93), smoothstep(0.0, 0.4, geo)) * 1.9;
  vec3 skyCol = mix(vec3(0.80, 0.58, 0.42), vec3(0.45, 0.62, 0.95), uTerra);
  vec3 ambient = skyCol * 0.16 * smoothstep(-0.12, 0.25, geo) * (0.6 + 0.4 * dot(n, up)) + vec3(0.004, 0.005, 0.008);
  vec3 col = albedo * (diff * sunCol + ambient);
  vec3 v = toCam / dist;
  if (water > 0.0) {                         // reflet du ciel et éclat du Soleil sur l'eau libre
    float open = water * (1.0 - ice), fres = 0.02 + 0.98 * pow(1.0 - max(dot(up, v), 0.0), 5.0);
    vec3 wn = normalize(up + 0.012 * noised(vPos / 0.9 + uTime * 0.05).yzw + 0.02 * noised(vPos / 6.0).yzw);
    col += open * (skyCol * 0.5 * fres * smoothstep(-0.1, 0.2, geo) + sunCol * pow(max(dot(reflect(-v, wn), uSun), 0.0), 220.0) * 2.5 * shade);
  }
  if (uWet > 0.25) {                         // nuages, vus d'en haut seulement
    float far = smoothstep(120.0, 700.0, dist);
    if (far > 0.0) {
      vec3 q = vPos / 420.0 + vec3(uTime * 0.004, 0.0, uTime * 0.002);
      float c = noised(q).x * 0.55 + noised(q * 2.3 + 4.0).x * 0.28 + noised(q * 5.1 + 9.0).x * 0.17;
      float thr = mix(0.82, 0.57, uWet);
      float cover = smoothstep(thr, thr + 0.16, c * 0.5 + 0.5 + 0.03 * water) * (1.0 - smoothstep(9.0, 13.0, vH));
      col = mix(col, vec3(0.95) * (max(geo, 0.0) * shade * sunCol * 0.85 + skyCol * 0.2 * smoothstep(-0.12, 0.25, geo)), cover * 0.82 * far);
    }
  }

  // Sur 150 m, la densité de l’air varie peu (hauteur caractéristique de 11 km au sol).
  // Un échantillon suffit ici pour la lumière et la transmission, deux sur le premier kilomètre.
  int airSteps = dist < .15 ? 1 : (dist < 1.0 ? 2 : ${coarse ? 6 : 8});
  vec4 a = atmosphere(uCam, -toCam / dist, dist, airSteps);
  vec3 pixel = display(col * a.a + a.rgb);
  if (uHD) {
    vec2 uv = uWx.zw + vUv * uWx.xy;
    float covered = texture2D(tHD, vec2((uEastHalf + uv.x) * .5, uv.y)).r;
    pixel = mix(pixel, vec3(.20,.93,.78), smoothstep(.01,.65,covered) * .78);
  }
  gl_FragColor = vec4(pixel, 1.0);
}`;

function makeTileGrid(segments) {
  const tileSide = segments + 1, vertexCount = tileSide * tileSide + 4 * tileSide;
  const tileUV = new THREE.BufferAttribute(new Float32Array(vertexCount * 2), 2);
  const tileSkirt = new THREE.BufferAttribute(new Uint8Array(vertexCount), 1);
  const edges = [[], [], [], []], indices = [];
  let k = 0;
  for (let j = 0; j < tileSide; j++) for (let i = 0; i < tileSide; i++, k++) {
    tileUV.setXY(k, i / segments, j / segments);
    if (i < segments && j < segments) {
      const b = k + 1, c = k + tileSide, d = c + 1;
      indices.push(k, c, b, b, c, d);
    }
  }
  for (let i = 0; i < tileSide; i++) {
    edges[0].push(i); edges[1].push(segments * tileSide + i);
    edges[2].push(i * tileSide); edges[3].push(i * tileSide + segments);
  }
  // Doubler chaque bord par une jupe qui couvre la jointure entre deux niveaux.
  for (const edge of edges) {
    const start = k;
    for (const v of edge) {
      tileUV.setXY(k, tileUV.getX(v), tileUV.getY(v)); tileSkirt.setX(k++, 1);
    }
    for (let i = 0; i < segments; i++) {
      const a = edge[i], b = edge[i + 1], c = start + i, d = c + 1;
      indices.push(a, b, c, b, d, c, a, c, b, b, c, d);
    }
  }
  const quadIndex = new THREE.BufferAttribute(new Uint16Array(indices), 1);
  return { segments, tileSide, vertexCount, tileUV, tileSkirt, edges, quadIndex };
}
const tileGrids = [makeTileGrid(SEG), makeTileGrid(SEG / 2), makeTileGrid(SEG / 4)];

/* ───────────── Textures, avec compte de références ───────────── */

const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
const groundLayers = [
  { file: 'ground-v2.webp', texture: shared.tGround, blend: shared.uGrainReady },
  { file: 'ground-fields-v2.webp', texture: shared.tFields, blend: shared.uFieldsReady },
  { file: 'ground-inertia-v1.webp', texture: shared.tInertia, blend: shared.uInertiaReady, global: true },
];
function loadGroundPhoto() {
  if (!shared.tGroundNoise.value) {
    // Petit volume partagé entre les terrains, préparé une fois à la descente.
    const data = new Uint8Array(32 ** 3 * 4);
    let seed = 19333;
    for (let i = 0; i < data.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      data[i] = seed >>> 24;
    }
    const noise = new THREE.Data3DTexture(data, 32, 32, 32);
    noise.format = THREE.RGBAFormat;
    noise.minFilter = noise.magFilter = THREE.LinearFilter;
    noise.wrapS = noise.wrapT = noise.wrapR = THREE.RepeatWrapping;
    noise.needsUpdate = true;
    shared.tGroundNoise.value = noise;
  }
  for (const layer of groundLayers) {
    if (layer.pending || layer.texture.value) continue;
    layer.pending = true;
    loadBitmap(DATA + layer.file).then(bmp => {
      const tex = new THREE.Texture(bmp);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = layer.global ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
      if (layer.global) { tex.generateMipmaps = false; tex.minFilter = THREE.LinearFilter; }
      tex.flipY = false; tex.anisotropy = Math.min(coarse ? 2 : 4, maxAniso);
      tex.onUpdate = () => { bmp.close(); tex.onUpdate = null; };
      tex.needsUpdate = true;
      layer.texture.value = tex; layer.readyAt = simT;
    }).catch(() => {}).finally(() => { layer.pending = false; });
  }
}
const texCache = new Map();
let texGen = 0;                      // compte les images reçues : les tuiles affichées revoient alors les leurs
function acquire(kind, l, x, y) {
  const key = `${kind}/${l}/${x}_${y}`;
  let e = texCache.get(key);
  if (!e) {
    const ext = kind === 'k' || kind === 'i';
    e = { key, l, refs: 0, tex: null, dead: false, ctrl: ext ? new AbortController() : null };
    const url = kind === 'k' ? CTX_URL(l, x, y) : kind === 'i' ? HIRISE_URL(l, x, y) : `${DATA}${key}.webp`;
    e.promise = loadBitmap(url, ext, () => !e.dead, [l, x, y, e], e.ctrl && e.ctrl.signal).then(bmp => {
      if (e.dead) { bmp.close(); return e; }
      if (ext) { e.tex = maskedTexture(bmp); texGen++; return e; }
      const t = new THREE.Texture(bmp);
      t.flipY = false; t.generateMipmaps = true;
      t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
      t.anisotropy = maxAniso;
      if (kind === 'c') t.colorSpace = THREE.SRGBColorSpace;
      else { t.format = THREE.RedFormat; t.colorSpace = THREE.NoColorSpace; }
      t.onUpdate = () => { bmp.close(); t.onUpdate = null; };
      t.needsUpdate = true;
      e.tex = t;
      return e;
    });
    // Une image CTX absente ou un service injoignable ne bloque pas la tuile : elle s'affiche sans ce détail.
    if (kind === 'k' || kind === 'i') e.promise = e.promise.catch(() => e);
    e.promise.catch(() => { if (texCache.get(key) === e) texCache.delete(key); });
    texCache.set(key, e);
  }
  e.refs++;
  return e;
}
/** Image CTX ou HiRISE : le noir pur veut dire « pas de donnée » (hors couverture, raccords entre bandes).
    Rouge = luminance, nulle là où il n'y a rien ; vert = présence. Le shader divise l'un par l'autre après filtrage :
    les trous ne débordent pas en liserés sombres, même lissés ou réduits. */
function maskedTexture(bmp) {
  const w = bmp.width, h = bmp.height, px = pixelsOf(bmp), d = new Uint8Array(w * h * 2);
  for (let i = 0, n = w * h; i < n; i++) {
    const v = px[i * 4];
    if (v > 2) { d[i * 2] = v; d[i * 2 + 1] = 255; }
  }
  const t = new THREE.DataTexture(d, w, h, THREE.RGFormat, THREE.UnsignedByteType);
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.anisotropy = maxAniso; t.needsUpdate = true;
  return t;
}
function release(e) {
  if (--e.refs > 0) return;
  e.dead = true;
  if (!e.tex && e.ctrl) e.ctrl.abort();          // plus personne n'en veut : coupée, en file comme en vol
  if (texCache.get(e.key) === e) texCache.delete(e.key);
  if (e.tex) {
    e.tex.image.close?.(); // La tuile a pu quitter la vue avant le premier envoi de l'ImageBitmap à la carte graphique.
    e.tex.dispose();
  }
}

/* ───────────── Fleuves et lacs : deux cartes par hémisphère, chargées au premier usage ───────────── */

const blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); blank.needsUpdate = true;
const hemi = [0, 1].map(() => ({ tRiver: { value: blank }, tLake: { value: blank } }));
const waterState = new Map();        // fichier -> 'loading' | 'done' | heure du prochain essai
function loadWater() {
  hemi.forEach((h, i) => [['tRiver', 'rivers'], ['tLake', 'lakes']].forEach(([u, name]) => {
    const file = `${name}_${'WE'[i]}`, st = waterState.get(file);
    if (st === 'loading' || st === 'done' || st > performance.now()) return;
    waterState.set(file, 'loading');
    loadBitmap(`${DATA}w/${file}.webp`).then(bmp => {
      const t = new THREE.Texture(bmp);
      t.flipY = false; t.format = THREE.RedFormat; t.colorSpace = THREE.NoColorSpace;
      t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = maxAniso;
      t.onUpdate = () => { bmp.close(); };
      t.needsUpdate = true;
      h[u].value = t;
      waterState.set(file, 'done');
    }).catch(() => { waterState.set(file, performance.now() + 5000); });
  }));
}

/* ───────────── Arbre de tuiles ───────────── */

const NONE = 0, LOADING = 1, LOADED = 2, READY = 3;
const buildQueue = [];
const tmpV = new THREE.Vector3(), tmpV2 = new THREE.Vector3();

class Node {
  constructor(l, x, y) {
    this.l = l; this.x = x; this.y = y;
    this.size = 180 / 2 ** l;
    this.lonW = -180 + x * this.size; this.latN = 90 - y * this.size;
    // Le relief global a un point tous les 200 m. Ses petites tuiles partagent une
    // maille de 3 à 7 m, assez fine pour les dépôts CTX. Jezero garde son maillage de 1,7 m.
    const lastFullGrid = coarse ? 15 : 16;
    const extra = l > lastFullGrid && !isleOf(this.lonW, this.latN, this.size) ? l - lastFullGrid : 0;
    this.layout = tileGrids[extra];
    this.latC = this.latN - this.size / 2; this.lonC = this.lonW + this.size / 2;
    this.dir = dirOf(this.latC, this.lonC);
    this.center = this.dir.clone().multiplyScalar(R);
    let r = 0;
    for (const [la, lo] of [[this.latN, this.lonW], [this.latN, this.lonW + this.size], [this.latN - this.size, this.lonW], [this.latN - this.size, this.lonW + this.size]])
      r = Math.max(r, dirOf(la, lo, tmpV).multiplyScalar(R).distanceTo(this.center));
    this.flatR = r;
    this.skirtLen = this.size * DEG * R * 0.03 + 1.5;
    this.ang = Math.asin(Math.min(1, r / (2 * R))) * 2;         // rayon angulaire vu du centre de Mars
    this.sphere = new THREE.Sphere(this.center);
    this.texel = this.size * DEG * R / (l >= KMIN ? 512 : NPX);
    this.hAvg = 0;
    this.state = NONE; this.children = null; this.mesh = null; this.last = 0; this.res = null;
  }
  request() {
    if (this.state !== NONE) return;
    this.state = LOADING;
    const gen = this.gen = (this.gen || 0) + 1;      // une réponse d'un chargement abandonné ne touche pas au suivant
    const cl = Math.min(this.l, CMAX), nl = Math.min(this.l, NMAX);
    this.res = [acquire('c', cl, this.x >> (this.l - cl), this.y >> (this.l - cl)), acquire('n', nl, this.x >> (this.l - nl), this.y >> (this.l - nl))];
    // Seules les données embarquées (servies avec la page, en quelques millisecondes) retiennent la tuile. Les images
    // CTX et HiRISE et le relief fin viennent après, quand elle est affichée (wantNet) ; d'ici là, elle reprend ceux de
    // ses ancêtres (refreshImages, bestFine) : jamais moins nette que son parent.
    const jobs = this.res.map(e => e.promise);
    if (this.l > HL) jobs.push(loadHi(this.x >> (this.l - HL), this.y >> (this.l - HL)));
    return Promise.all(jobs).then(r => {
      if (this.gen !== gen || this.state !== LOADING) return;
      this.hi = this.l > HL ? r[2] : null;
      this.state = LOADED;
    })
      .catch(() => { if (this.gen !== gen || this.state !== LOADING) return; this.dispose(); this.retry = performance.now() + 4000; });
  }
  createMesh() {
    const { segments, tileSide, vertexCount, edges, quadIndex, tileUV, tileSkirt } = this.layout;
    const pos = new Float32Array(vertexCount * 3), up = new Float32Array(vertexCount * 3);
    const sinLon = new Float64Array(tileSide), cosLon = new Float64Array(tileSide);
    for (let i = 0; i < tileSide; i++) {
      const lon = (this.lonW + this.size * i / segments) * DEG;
      sinLon[i] = Math.sin(lon); cosLon[i] = Math.cos(lon);
    }
    let k = 0;
    for (let j = 0; j < tileSide; j++) {
      const lat = (this.latN - this.size * j / segments) * DEG, sinLat = Math.sin(lat), cosLat = Math.cos(lat);
      for (let i = 0; i < tileSide; i++, k++) {
        const x = cosLat * cosLon[i], z = -cosLat * sinLon[i];
        up[k * 3] = x; up[k * 3 + 1] = sinLat; up[k * 3 + 2] = z;
        pos[k * 3] = x * R - this.center.x; pos[k * 3 + 1] = sinLat * R - this.center.y; pos[k * 3 + 2] = z * R - this.center.z;
      }
    }
    for (const e of edges) for (const s of e) {
      pos.copyWithin(k * 3, s * 3, s * 3 + 3); up.copyWithin(k * 3, s * 3, s * 3 + 3); k++;
    }
    const g = new THREE.BufferGeometry();
    g.setIndex(quadIndex);
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aUp', new THREE.BufferAttribute(up, 3));
    g.setAttribute('uv', tileUV);
    g.setAttribute('aSkirt', tileSkirt);
    this.grid = new Float32Array(vertexCount);
    g.setAttribute('aH', new THREE.BufferAttribute(this.grid, 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3());
    const xf = max => xfAt(this, Math.min(this.l, max));
    const centerInCells = this.center.clone().multiplyScalar(GROUND_CELLS_PER_KM);
    const groundCell = centerInCells.clone().floor();
    const m = new THREE.ShaderMaterial({
      vertexShader: terrainVert, fragmentShader: terrainFrag,
      defines: this.l >= 12 ? { GROUND_DETAIL: 1 } : {},
      uniforms: {
        uGroundPhase: { value: centerInCells.sub(groundCell) }, uGroundCell: { value: groundCell },
        uPhotoMeters: { value: new THREE.Vector2(1000, 1000) },
        ...shared, tColor: { value: this.res[0].tex }, tNorm: { value: this.res[1].tex },
        ...hemi[this.x >> this.l], uEastHalf: { value: this.x >> this.l }, uWx: { value: xf(0) },
        tK: { value: blank }, tK0: { value: blank }, tI: { value: blank }, tI0: { value: blank },
        uIx: { value: xf(IMAX) }, uI0x: { value: xf(IREF) }, uI: { value: 0 },
        uKx: { value: xf(KMAX) }, uK0x: { value: xf(KREF) }, uK: { value: 0 },
        tFine: { value: blank }, uFx: { value: xf(FL1) }, uFine: { value: 0 },
        uCx: { value: xf(CMAX) }, uNx: { value: xf(NMAX) }, uSmooth: { value: this.l > NMAX ? 1 : 0 }, uSkirt: { value: this.skirtLen },
      },
    });
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.position.copy(this.center);
    this.mesh.visible = false;
    this.mesh.matrixAutoUpdate = false; this.mesh.updateMatrix();
    scene.add(this.mesh);
  }
  build() {
    if (this.state !== LOADED && !this.rebuild) return;
    const fn = bestFine(this), hi = this.hi;
    // Hors champ, le relief attendu a pu quitter le cache. Garder la grille affichée dans ce cas.
    if (this.rebuild && (!fn || fn === this.fineRef)) { this.rebuild = false; return; }
    if (!this.mesh) this.createMesh();
    const tx = this.x >> Math.max(0, this.l - HL), ty = this.y >> Math.max(0, this.l - HL);
    const { segments, tileSide, edges } = this.layout;
    const hh = this.grid;
    let sum = 0, lowest = Infinity, highest = -Infinity, k = 0;
    for (let j = 0; j < tileSide; j++) {
      const lat = this.latN - this.size * j / segments;
      for (let i = 0; i < tileSide; i++, k++) {
        const lon = this.lonW + this.size * i / segments;
        const h = fn ? sampleFine(fn, lat, lon) / 1000 : hi ? sampleHi(hi, tx, ty, lat, lon) : sampleLow(lat, lon);
        hh[k] = h; sum += h; lowest = Math.min(lowest, h); highest = Math.max(highest, h);
      }
    }
    for (const e of edges) for (const s of e) hh[k++] = hh[s];
    this.hAvg = sum / (tileSide * tileSide);
    this.lowest = lowest; this.highest = highest;
    this.boundsEx = null;
    this.mesh.geometry.attributes.aH.needsUpdate = true;
    this.updateBounds();
    // Les traces du rover suivent le nouveau sol même quand la tuile garde son maillage.
    this.gridRevision = ++terrainRevision;
    if (fn && fn !== this.fineRef) {
      const u = this.mesh.material.uniforms;
      u.tFine.value = fineTexture(fn); u.uFx.value = xfAt(this, fn.L); u.uFine.value = 1;
      fn.refs++; fn.last = frame;
      if (this.fineRef) { this.fineRef.refs--; this.fineRef.last = frame; }
      this.fineRef = fn;
    }
    this.hi = null;
    this.rebuild = false;
    this.state = READY;
  }
  updateBounds() {
    const ex = shared.uEx.value, sea = shared.uSea.value;
    if (this.boundsEx === ex && this.boundsSea === sea) return;
    this.boundsEx = ex; this.boundsSea = sea;
    const lo = Math.max(this.lowest, sea) * ex - this.skirtLen * Math.max(ex, 1);
    const hi = Math.max(this.highest, sea) * ex;
    // Dans le plan tangent, le bord descend de r(1-cos θ) sous le centre.
    // flatR est la corde jusqu'au coin le plus éloigné. Un mètre couvre les arrondis du GPU.
    const bottom = lo - (R + lo) * .5 * (this.flatR / R) ** 2;
    const mid = (bottom + hi) / 2;
    this.halfHeight = (hi - bottom) / 2 + .001;
    this.halfWidth = this.flatR * (1 + hi / R) + .001;
    this.boundCenter ??= new THREE.Vector3();
    this.boundCenter.copy(this.dir).multiplyScalar(R + mid);
    const sphere = this.mesh.geometry.boundingSphere;
    sphere.center.copy(this.dir).multiplyScalar(mid);
    sphere.radius = Math.hypot(this.halfHeight, this.halfWidth);
  }
  extentAlong(normal) {
    const c = this.dir.dot(normal);
    return this.halfHeight * Math.abs(c) + this.halfWidth * Math.sqrt(Math.max(0, 1 - c * c));
  }
  inDrawFrustum() {
    for (const plane of frustum.planes) {
      const d = plane.distanceToPoint(this.boundCenter);
      if (d < 0 && -d > this.extentAlong(plane.normal)) return false;
    }
    return true;
  }
  dispose() {
    this.gen = (this.gen || 0) + 1;
    if (this.children) { for (const c of this.children) c.dispose(); this.children = null; }
    if (this.mesh) {
      const g = this.mesh.geometry;
      // Three libère tous les attributs de la géométrie. Ces trois tampons servent encore aux autres tuiles.
      g.setIndex(null); g.deleteAttribute('uv'); g.deleteAttribute('aSkirt');
      scene.remove(this.mesh); g.dispose(); this.mesh.material.dispose(); this.mesh = null;
    }
    if (this.res) { this.res.forEach(e => e && release(e)); this.res = null; }
    dropNet(this);
    if (this.img) { for (const k in this.img) if (this.img[k]) release(this.img[k]); this.img = null; }
    if (this.fineRef) { this.fineRef.refs--; this.fineRef.last = frame; this.fineRef = null; }
    this.state = NONE; this.hi = null; this.grid = null; this.rebuild = false; this.used = false; this.texGen = this.fineGen = -1;
  }
}

/* ───────────── Données lointaines d'une tuile : demandées une fois affichée, branchées à leur arrivée ───────────── */

/** Échelle et décalage de la tuile n dans une image (ou un relief) de niveau L ≤ n.l. */
function xfAt(n, L) {
  const d = n.l - L, s = 1 / 2 ** d;
  return new THREE.Vector4(s, s, (n.x & (2 ** d - 1)) * s, (n.y & (2 ** d - 1)) * s);
}
const texAt = (n, kind, L) => { const e = texCache.get(`${kind}/${L}/${n.x >> (n.l - L)}_${n.y >> (n.l - L)}`); return e && e.tex ? e : null; };
/** L'image la plus fine déjà reçue pour la tuile, entre les niveaux top et bottom : la sienne ou celle d'un ancêtre. */
function bestTex(n, kind, top, bottom) {
  for (let L = top; L >= bottom; L--) { const e = texAt(n, kind, L); if (e) return e; }
  return null;
}
/** Le relief fin le plus fin déjà reçu qui couvre la tuile : le sien ou celui d'un ancêtre. */
function bestFine(n) {
  if (n.l < FL0) return null;
  for (let L = fineTop(n.l, n.lonW, n.latN, n.size); L >= FL0; L--) {
    const t = fine.get(`${L}/${n.x >> (n.l - L)}/${n.y >> (n.l - L)}`);
    if (t && !(t instanceof Promise)) return t;
  }
  return null;
}
/** La tuile tient (compte de références) les images qu'elle montre. */
function hold(n, slot, e) {
  const cur = n.img[slot];
  if (cur === e) return false;
  if (e) e.refs++;
  if (cur) release(cur);
  n.img[slot] = e;
  return true;
}
/** Une image de plus est arrivée quelque part : la tuile prend la plus fine qui la couvre, si elle a changé. */
function refreshImages(n) {
  if (n.texGen === texGen) return;
  n.texGen = texGen;
  if (!n.img) n.img = { k: null, k0: null, i: null, i0: null };
  let ch = false;
  if (n.l >= KMIN) {
    const k = bestTex(n, 'k', Math.min(n.l, KMAX), KMIN), k0 = k && texAt(n, 'k', KREF);
    ch = hold(n, 'k', k0 ? k : null) || ch; ch = hold(n, 'k0', k0 || null) || ch;
  }
  if (n.l >= IMIN) {
    const i = bestTex(n, 'i', Math.min(n.l, IMAX), IMIN), i0 = i && texAt(n, 'i', IREF);
    ch = hold(n, 'i', i0 ? i : null) || ch; ch = hold(n, 'i0', i0 || null) || ch;
  }
  if (ch) applyImages(n);
}
function applyImages(n) {
  if (!n.mesh || !n.img) return;
  const u = n.mesh.material.uniforms, { k, k0, i, i0 } = n.img;
  u.tK.value = k ? k.tex : blank; u.tK0.value = k0 ? k0.tex : blank; u.uK.value = k && k0 ? 1 : 0;
  if (k) u.uKx.value = xfAt(n, k.l);
  u.tI.value = i ? i.tex : blank; u.tI0.value = i0 ? i0.tex : blank; u.uI.value = i && i0 ? 1 : 0;
  if (i) u.uIx.value = xfAt(n, i.l);
  // Largeur géométrique moyenne d'un pixel sur la sphère, y compris si un parent est encore affiché.
  const tileMeters = n.size * DEG * R * 1000 * Math.sqrt(Math.max(.0001, Math.cos(n.latC * DEG)));
  if (k) u.uPhotoMeters.value.x = tileMeters / (u.uKx.value.x * k.tex.image.width);
  if (i) u.uPhotoMeters.value.y = tileMeters / (u.uIx.value.x * i.tex.image.width);
}
/** Un relief plus fin est arrivé : la tuile sera refaite (sur place, l'ancienne reste affichée jusque-là). */
function refreshFine(n) {
  if (n.fineGen === fineGen || n.state !== READY) return;
  n.fineGen = fineGen;
  const f = bestFine(n);
  if (f && (!n.fineRef || f.L > n.fineRef.L)) n.rebuild = true;
}
/** Tuile voulue à cette distance (affichée, ou prévue par preload) : elle demande ses propres images et son relief fin. */
function wantNet(n) {
  let net = n.net;
  if (!net) {
    net = n.net = { k: null, kc: null, k0: null, i0: null, i: null, fineKeys: null, fineBusy: false, fineDone: false, fineTries: 0, fineNext: 0 };
    if (n.l >= KMIN) {
      const kl = Math.min(n.l, KMAX), kc = Math.max(KMIN, kl - 4);
      net.k = acquire('k', kl, n.x >> (n.l - kl), n.y >> (n.l - kl)); net.k0 = acquire('k', KREF, n.x >> (n.l - KREF), n.y >> (n.l - KREF));
      // Une image quatre niveaux plus grossière couvre 256 tuiles : peu de requêtes, et un sol couvert vite en attendant.
      if (kc < kl) net.kc = acquire('k', kc, n.x >> (n.l - kc), n.y >> (n.l - kc));
    }
    if (n.l >= IMIN) {
      // D'abord la référence à 5 m : sans elle (site non photographié), on ne demande pas l'image fine.
      net.i0 = acquire('i', IREF, n.x >> (n.l - IREF), n.y >> (n.l - IREF));
      const il = Math.min(n.l, IMAX);
      net.i0.promise.then(r => {
        if (n.net === net && r.tex) {
          net.i = acquire('i', il, n.x >> (n.l - il), n.y >> (n.l - il));
          if (n.lookFrame === frame) net.i.lookFrame = frame;
        }
      });
    }
    if (n.l >= FL0) {
      net.fineKeys = [];
      for (let L = fineTop(n.l, n.lonW, n.latN, n.size); L >= FL0; L--) net.fineKeys.push(`${L}/${n.x >> (n.l - L)}/${n.y >> (n.l - L)}`);
      wantFine(net.fineKeys, 1);
    }
  }
  if (looking && net.k && inLandscape(n)) {
    n.lookFrame = frame;
    for (const image of [net.k0, net.kc, net.k, net.i0, net.i]) if (image) image.lookFrame = frame;
  }
  // Relief fin : une demande à la fois, quatre échecs au plus (de plus en plus espacés), tant que la tuile est affichée.
  if (!net.fineKeys || net.fineDone || net.fineBusy || net.fineTries >= 4 || performance.now() < net.fineNext || fineOff()) return;
  net.fineBusy = true;
  loadFineFor(n.l, n.x, n.y, n.lonW, n.latN, n.size).then(() => { net.fineBusy = false; net.fineDone = true; }, e => {
    net.fineBusy = false;
    if (!e || !e.dropped) { net.fineTries++; net.fineNext = performance.now() + 3000 * net.fineTries; }
  });
}
/** La tuile n'est plus affichée : ses demandes en cours sont abandonnées (ce qui est déjà reçu reste dans les caches). */
function dropNet(n) {
  const net = n.net;
  if (!net) return;
  n.net = null;
  for (const e of [net.k, net.kc, net.k0, net.i0, net.i]) if (e) release(e);
  if (net.fineKeys) wantFine(net.fineKeys, -1);
}
function dropIdle(n) {
  if (n.net && !(n.wantedAt >= frame - 30)) dropNet(n);
  if (n.children) for (const c of n.children) dropIdle(c);
}

const roots = [new Node(0, 0, 0), new Node(0, 1, 0)];
const frustum = new THREE.Frustum(), projScreen = new THREE.Matrix4();
let terrainRevision = 0;
let shown = [], camLat = 0, camLon = 0, camDist = 1e4, camAgl = 1e4, focalPx = 1000, horizon = Math.PI;
const roverTiles = new RoverTiles(MAXL, R);
let onRover = false, looking = false, lastMotion = 0;
const landscapePos = new THREE.Vector3();
function updateRoverTiles() {
  const active = driving && !airborneVehicle() && walk.on && walk.trans?.kind !== 'up', wasLooking = looking, plan = roverTiles.version;
  if (active) {
    if (!onRover || walk.trans || Math.abs(activeVehicle.speed) > .3) lastMotion = simT;
    roverTiles.update(walk.up, walk.fwd, activeVehicle.speed);
  }
  const changedVehicle = onRover !== active;
  onRover = active;
  looking = active && simT - lastMotion >= .45;
  if (changedVehicle || wasLooking !== looking || plan !== roverTiles.version) {
    for (const pool of netPools.values()) {
      pool.dirty = true;
      scheduleNet(pool);
    }
  }
}
function roverRank(n) {
  if (!onRover) return SCENERY;
  if (n.planVersion !== roverTiles.version) {
    n.planVersion = roverTiles.version;
    n.planRank = roverTiles.rank(n.l, n.x, n.y);
  }
  return n.planRank;
}
// Le paysage qui se projette devant le joueur, y compris les crêtes au-dessus du centre de l'image.
function inLandscape(n) {
  if (roverRank(n) === WHEELS) return false;
  const h = n.state === READY ? n.hAvg : sampleLow(n.latC, n.lonC);
  const p = landscapePos.copy(n.dir).multiplyScalar(R + h * shared.uEx.value).applyMatrix4(camera.matrixWorldInverse);
  const depth = -p.z, radius = n.flatR;
  if (depth < .4 || depth <= radius) return false;
  const halfHeight = depth / camera.projectionMatrix.elements[5];
  return Math.abs(p.x) < halfHeight * camera.aspect * .8 + radius && Math.abs(p.y) < halfHeight + radius;
}
function netNear([L, x, y]) {        // écart caméra–case, compté en tailles de case ; à égalité, la plus grossière
  const s = 180 / 2 ** L, latN = 90 - y * s, lonW = -180 + x * s;
  const dLat = Math.max(0, latN - s - camLat, camLat - latN), dl = wrap180(camLon - lonW - s / 2);
  const dLon = Math.max(0, Math.abs(dl) - s / 2) * Math.cos(camLat * DEG);
  return Math.hypot(dLat, dLon) / s + L * 1e-6;
}
function requestRank(at) {
  const near = netNear(at);
  if (!onRover) return near;
  const [l, x, y, image] = at;
  const zone = roverTiles.rank(l, x, y);
  const priority = looking && image ? (image.lookFrame === frame ? 0 : zone + 1) : zone;
  return priority + near / (1 + near);
}
function buildRank(n) {
  const near = netNear([n.l, n.x, n.y]);
  if (!onRover) return near;
  // Une première couverture du paysage reste visible pendant l'arrivée du détail.
  if (n.l <= 5) return -1 + n.l / 8;
  // Les quatre enfants doivent être prêts ensemble, même si une seule roue est dans le parent.
  const zone = roverTiles.rank(n.l - 1, n.x >> 1, n.y >> 1);
  return zone + near / (1 + near);
}

const dV = new THREE.Vector3();
function distanceTo(n) {
  const dl = wrap180(camLon - n.lonC), half = n.size / 2;
  if (Math.abs(dl) <= half && camLat <= n.latN && camLat >= n.latN - n.size) return camAgl;
  dirOf(clamp(camLat, n.latN - n.size, n.latN), n.lonC + clamp(dl, -half, half), dV).multiplyScalar(R + shared.uEx.value * n.hAvg);
  return Math.max(dV.distanceTo(camera.position), camAgl);
}
function culled(n) {
  if (n.l === 0) return false;
  // La sphère couvre aussi les descendants encore inconnus, du fond des jupes au sommet d'Olympus.
  n.sphere.radius = n.flatR + Math.max(22, 9 + n.skirtLen) * shared.uEx.value;
  return Math.acos(clamp(n.dir.dot(tmpV2), -1, 1)) - n.ang > horizon || !frustum.intersectsSphere(n.sphere);
}
const wantsSplit = n => n.l < MAXL && n.texel / distanceTo(n) * focalPx > DETAIL;
function kids(n) {
  if (!n.children) n.children = [0, 1, 2, 3].map(i => new Node(n.l + 1, n.x * 2 + (i & 1), n.y * 2 + (i >> 1)));
  return n.children;
}
function queueBuild(n) {
  if ((n.state === LOADED || n.rebuild) && n.queuedAt !== frame) {
    n.queuedAt = frame;
    buildQueue.push(n);
  }
}
// Préparer ces cases en mémoire. La sélection visible garde son détail habituel, même
// quand la caméra regarde à l'opposé du trajet ou se trouve loin derrière le transporteur.
function warmRoverTiles(n) {
  if (roverRank(n) === SCENERY) return;
  n.last = frame;
  if (n.state === NONE && !(n.retry > performance.now())) n.request();
  if (n.l === MAXL) {
    refreshFine(n);
    if (n.wantedAt !== frame) { n.wantedAt = frame; wantNet(n); }
  } else {
    for (const c of kids(n)) warmRoverTiles(c);
  }
  queueBuild(n);
}
// Une tuile pas encore affichable : on lance tout de suite le chargement de toute la chaîne jusqu'au niveau voulu.
function preload(n) {
  n.last = frame;
  if (n.state === NONE && !(n.retry > performance.now())) n.request();
  queueBuild(n);
  if (culled(n)) return;
  if (wantsSplit(n)) for (const c of kids(n)) preload(c);
  else { n.wantedAt = frame; wantNet(n); }      // la tuile qui sera affichée : ses images partent dès maintenant
}
// Les enfants remplacent leur parent quand ils sont tous construits, et, la première fois, pas moins fins que lui en
// relief (le parent reste affiché le temps de leur reconstruction). Déjà en usage, un enfant se refait sur place :
// l'ancien maillage reste jusqu'à l'échange, et revenir au parent ferait sauter tout le sol à un niveau plus grossier.
const caughtUp = c => { refreshFine(c); return c.state === READY && !(c.rebuild && !c.used); };
function visit(n) {
  n.last = frame;
  n.kidsShown = 0;                   // posé à frame seulement si cette sélection descend dans les enfants
  if (culled(n)) return;
  n.used = true;
  const split = wantsSplit(n);
  if (split) {
    const ch = kids(n);
    if (ch.every(caughtUp)) { n.kidsShown = frame; for (const c of ch) visit(c); return; }
    for (const c of ch) preload(c);
  }
  refreshFine(n);
  queueBuild(n);
  refreshImages(n); n.updateBounds();
  n.mesh.visible = true; shown.push(n);
  if (n.lastShown !== frame - 1) { n.shownSince = frame; terrainRevision++; }
  n.lastShown = frame;
  // Ses propres images et son relief : si c'est la tuile voulue à cette distance, ou si ses enfants tardent.
  if (!split || frame - n.shownSince > 30) { n.wantedAt = frame; wantNet(n); }
}
function prune(n) {
  if (!n.children) return;
  if (n.children.every(c => c.last < frame - 240)) { for (const c of n.children) c.dispose(); n.children = null; }
  else for (const c of n.children) prune(c);
}
/** Altitude (km) du sol tel qu'il est dessiné, sous (lat, lon) : la tuile affichée là, et le triangle de son maillage.
    Elle peut différer de heightAt (une tuile construite avant l'arrivée d'un relief plus fin) : au sol, c'est elle
    que les yeux suivent, pour ne jamais passer sous ce qu'on voit. null si rien n'est encore construit. */
function shownNode(lat, lon) {
  lon = wrap180(lon);
  let n = roots[lon < 0 ? 0 : 1];
  const inside = c => lat <= c.latN && lat >= c.latN - c.size && lon >= c.lonW && lon <= c.lonW + c.size;
  // Exactement ce que la dernière sélection a montré (visit) : un parent gardé le temps qu'un enfant se refasse reste
  // le sol, pour la marche comme pour la visée.
  while (n.children && n.kidsShown >= frame - 1 && n.children.every(c => c.state === READY && c.grid)) {
    const c = n.children.find(inside);
    if (!c) break;
    n = c;
  }
  return n.state === READY && n.grid ? n : null;
}
const sA = new THREE.Vector3(), sB = new THREE.Vector3(), sC = new THREE.Vector3(), sN = new THREE.Vector3(), sU = new THREE.Vector3();
/** Rayon (km) du sol tel qu'il est dessiné sous (lat, lon) : le triangle plat du maillage, à l'exagération ex. */
function shownRadius(lat, lon, ex) {
  lon = wrap180(lon);
  const n = shownNode(lat, lon);
  if (!n) return null;
  const { segments, tileSide: N } = n.layout;
  const g = n.grid, sea = shared.uSea.value;
  const fx = clamp((lon - n.lonW) / n.size * segments, 0, segments), fy = clamp((n.latN - lat) / n.size * segments, 0, segments);
  const i = Math.min(fx | 0, segments - 1), j = Math.min(fy | 0, segments - 1);
  const vert = (ii, jj, out) => dirOf(n.latN - n.size * jj / segments, n.lonW + n.size * ii / segments, out).multiplyScalar(R + ex * Math.max(g[jj * N + ii], sea));
  // Mêmes triangles que quadIndex : (a, c, b) et (b, c, d), séparés par la diagonale b–c.
  if ((fx - i) + (fy - j) <= 1) { vert(i, j, sA); vert(i + 1, j, sB); vert(i, j + 1, sC); }
  else { vert(i + 1, j + 1, sA); vert(i + 1, j, sB); vert(i, j + 1, sC); }
  sN.copy(sB).sub(sA).cross(sC.sub(sA));
  dirOf(lat, lon, sU);
  const den = sN.dot(sU);
  return Math.abs(den) < 1e-12 ? null : sN.dot(sA) / den;
}
/** Rayon du sol sous (lat, lon). Au sol, celui qui est dessiné (s'il est construit) : la marche, la visée, les repères
    et la mesure suivent tous ce qu'on voit. Sinon, les données. */
function groundR(lat, lon, ex = shared.uEx.value) {
  const r = walk.on ? shownRadius(lat, lon, ex) : null;
  return r ?? R + ex * surfaceAt(lat, lon);
}
function selectTiles() {
  updateRoverTiles();
  // La vue et le trajet prévu décident quoi construire cette image.
  buildQueue.length = 0;
  const previousCount = shown.length;
  for (const n of shown) n.mesh.visible = false;
  shown = [];
  projScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  frustum.setFromProjectionMatrix(projScreen);
  const ex = shared.uEx.value, rMin = R - 9 * ex;
  horizon = Math.acos(Math.min(1, rMin / camDist)) + Math.acos(rMin / (R + 22 * ex));
  tmpV2.copy(camera.position).normalize();
  for (const r of roots) visit(r);
  if (onRover) for (const r of roots) warmRoverTiles(r);
  if (previousCount !== shown.length) terrainRevision++;
  if (buildQueue.length > 1) {        // le plus proche d'abord, comme la file réseau
    for (const n of buildQueue) n.bk = buildRank(n);
    buildQueue.sort((a, b) => a.bk - b.bk);
  }
  let bi = 0;
  const budgetMs = onRover || onBarge() ? 3 : 7;
  for (const t0 = performance.now(); bi < buildQueue.length && performance.now() - t0 < budgetMs;) buildQueue[bi++].build();
  if (frame % 30 === 0) for (const r of roots) dropIdle(r);
  if (frame % 120 === 0) {
    for (const r of roots) prune(r);
    pruneFine();
    if (hiTiles.size > 40) for (const [k, t] of hiTiles) if (!(t instanceof Promise) && t.last < frame - 600) hiTiles.delete(k);
  }
}

/* ───────────── Ciel : étoiles, Soleil, atmosphère ───────────── */

const skyRoot = new THREE.Group();      // suit la caméra ; tourne avec le Soleil
sky.add(skyRoot);
let stars;
{
  let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const N = 3500, p = new Float32Array(N * 3), s = new Float32Array(N), c = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    const z = rnd() * 2 - 1, a = rnd() * 2 * Math.PI, r = Math.sqrt(1 - z * z), m = rnd() ** 4, t = rnd();
    p.set([r * Math.cos(a), z, r * Math.sin(a)], i * 3);
    s[i] = 1 + 2.2 * m;
    const b = 0.25 + 0.75 * m;
    c.set([b * (0.85 + 0.15 * t), b * 0.92, b * (1 - 0.2 * t)], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  g.setAttribute('aSize', new THREE.BufferAttribute(s, 1));
  g.setAttribute('aCol', new THREE.BufferAttribute(c, 3));
  const m = new THREE.ShaderMaterial({
    uniforms: { uDpr: { value: 1 }, uFade: { value: 1 } },
    vertexShader: `attribute float aSize; attribute vec3 aCol; uniform float uDpr; varying vec3 vC;
      void main(){ vC = aCol; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_PointSize = aSize * uDpr; }`,
    fragmentShader: `varying vec3 vC; uniform float uFade; void main(){ float d = length(gl_PointCoord - 0.5); gl_FragColor = vec4(vC * smoothstep(0.5, 0.1, d) * uFade, 1.0); }`,
    blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, transparent: true,
  });
  stars = new THREE.Points(g, m);
  stars.frustumCulled = false; stars.renderOrder = 0;
  skyRoot.add(stars);
}
const sunMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
  vertexShader: `varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `varying vec2 vP;
    void main(){
      float r = length(vP), fade = max(1.0 - r, 0.0);
      float disc = smoothstep(0.020, 0.014, r) * 30.0;
      float halo = 0.0016 / (r * r + 0.0004) + 0.05 * fade * fade;
      vec3 c = vec3(1.0, 0.95, 0.86) * disc + vec3(1.0, 0.86, 0.66) * halo * fade * fade;
      gl_FragColor = vec4(1.0 - exp(-c), 1.0);
    }`,
  blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, transparent: true,
}));
sunMesh.frustumCulled = false; sunMesh.renderOrder = 1;
sky.add(sunMesh);

const airMesh = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 48), new THREE.ShaderMaterial({
  uniforms: shared,
  vertexShader: `varying vec3 vPos; void main(){ vPos = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `precision highp float;
    ${ATMO}
    varying vec3 vPos;
    void main(){
      vec3 rd = normalize(vPos - uCam);
      vec2 g = hitSphere(uCam, rd, RP - 9.0 * uEx - 2.0);
      if (g.y > 0.0 && g.x < 1e8) discard;      // le sol recouvrira ce pixel
      vec4 a = atmosphere(uCam, rd, 1e9, 16);
      gl_FragColor = vec4(display(a.rgb), 1.0 - a.a);
    }`,
  side: THREE.BackSide, depthTest: false, depthWrite: false, transparent: true,
  blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
}));
airMesh.frustumCulled = false; airMesh.renderOrder = 2;
sky.add(airMesh);

/* ───────────── Caméra ─────────────
   Un pivot (un point de l'espace, d'ordinaire au sol), une distance, une inclinaison.
   Se déplacer garde le pivot à altitude constante : on vole à plat, comme un avion, sans plonger dans les ravins.
   Le pivot ne se recale sur le terrain qu'au début d'un geste, sans jamais faire bouger la caméra. */

// Orientation du « chariot » : son Y est la verticale du pivot, son -Z la direction de visée à plat.
function rigAt(lat, lon, heading = 0) {
  const up = dirOf(lat, lon), east = new THREE.Vector3(0, 1, 0).cross(up);
  if (east.lengthSq() < 1e-10) east.set(0, 0, -1);
  east.normalize();
  const north = up.clone().cross(east);
  const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(east, up, north.negate()));
  return q.multiply(new THREE.Quaternion().setFromAxisAngle(AY, -heading));
}
const AX = new THREE.Vector3(1, 0, 0), AY = new THREE.Vector3(0, 1, 0), AZ = new THREE.Vector3(0, 0, 1);
const HOME = { lat: 2, lon: -92, dist: 11500 };
const view = {
  q: rigAt(HOME.lat, HOME.lon), qGoal: rigAt(HOME.lat, HOME.lon),
  rP: R, rPGoal: R,                  // rayon du pivot, depuis le centre de Mars
  dist: 26000, distGoal: HOME.dist, tilt: 0, tiltGoal: 0, roll: 0, rollGoal: 0, rate: 3,
  vel: new THREE.Vector2(), lat: HOME.lat, lon: HOME.lon, tiltNow: 0, onGround: true, look: false,
};
const MIN_DIST = 0.3, MAX_DIST = 90000, CLEAR = 0.06, ORBIT_MAX = 88 * DEG, LOOK_MAX = 155 * DEG;
const qTmp = new THREE.Quaternion(), mTmp = new THREE.Matrix4();
const autoTilt = d => 78 * DEG * (1 - smooth(Math.log10(8), Math.log10(4000), Math.log10(d)));

function pan(right, fwd, both = false) {     // angles en radians, à altitude constante
  view.qGoal.multiply(qTmp.setFromAxisAngle(AX, -fwd)).multiply(qTmp.setFromAxisAngle(AZ, -right)).normalize();
  if (both) view.q.multiply(qTmp.setFromAxisAngle(AX, -fwd)).multiply(qTmp.setFromAxisAngle(AZ, -right)).normalize();
}
function userMoved() { view.rate = 14; view.snap = null; }
/** Surface sur laquelle on vole : le sol, ou la mer là où elle le recouvre. */
const surfaceAt = (lat, lon) => Math.max(heightAt(lat, lon), shared.uSea.value);
function flyTo(lat, lon, dist, keepHeading = false, heading = 0) {
  if (walk.on) dropGround();             // un vol (nom, repère, vue globale) part de la vue orbitale au-dessus de nous
  if (keepHeading) {
    const up = AY.clone().applyQuaternion(view.qGoal), f = AZ.clone().negate().applyQuaternion(view.qGoal);
    const e = new THREE.Vector3(0, 1, 0).cross(up).normalize(), n = up.clone().cross(e);
    heading = Math.atan2(f.dot(e), f.dot(n));
  }
  view.qGoal.copy(rigAt(lat, lon, heading));
  view.rollGoal = 0;
  if (dist) {
    view.distGoal = clamp(dist, MIN_DIST, MAX_DIST);
    view.rPGoal = R + shared.uEx.value * surfaceAt(lat, lon);
    view.snap = { lat, lon };
    view.tiltGoal = clamp(view.tiltGoal, -autoTilt(view.distGoal), ORBIT_MAX - autoTilt(view.distGoal));
    view.onGround = true;
  }
  view.rate = 2.6; view.vel.set(0, 0);
}

/** Distance du premier point de terrain le long d'un rayon, ou null s'il part dans le ciel. */
function castTerrain(ro, rd, maxT = 2e4) {
  const ex = shared.uEx.value, rTop = R + 22 * ex + 1;
  const b = ro.dot(rd), c = ro.lengthSq() - rTop * rTop, h = b * b - c;
  let t = 0;
  if (c > 0) { if (h < 0 || b > 0) return null; t = -b - Math.sqrt(h); }
  const tEnd = Math.min(maxT, h > 0 ? -b + Math.sqrt(h) : maxT);
  let prev = t;
  for (let i = 0; i < 1500 && t <= tEnd; i++) {
    tmpV.copy(ro).addScaledVector(rd, t);
    const gap = tmpV.length() - groundR(latOf(tmpV), lonOf(tmpV), ex);
    if (gap <= 0) {
      let lo = prev, hi = t;
      for (let k = 0; k < 10; k++) {
        const mid = (lo + hi) / 2; tmpV.copy(ro).addScaledVector(rd, mid);
        if (tmpV.length() - groundR(latOf(tmpV), lonOf(tmpV), ex) > 0) lo = mid; else hi = mid;
      }
      return hi;
    }
    prev = t; t += Math.max(gap * 0.4, 0.02 + t * 0.008);
  }
  return null;
}
const aP = new THREE.Vector3(), aD = new THREE.Vector3(), aX = new THREE.Vector3(), aU = new THREE.Vector3(), aF = new THREE.Vector3(), aO = new THREE.Vector3();
/** Place le pivot en X sans déplacer la caméra (en P, qui regarde vers X). */
function setRig(X, P, upHint, onGround) {
  const rho = Math.max(X.distanceTo(P), 1e-3);
  aU.copy(X).normalize(); aO.copy(P).sub(X).divideScalar(rho);
  const t = Math.acos(clamp(aU.dot(aO), -1, 1));
  aF.copy(aO).addScaledVector(aU, -aU.dot(aO)).negate();
  if (aF.lengthSq() < 1e-12) aF.copy(upHint).addScaledVector(aU, -aU.dot(upHint));
  aF.normalize();
  view.q.setFromRotationMatrix(mTmp.makeBasis(aD.copy(aF).cross(aU), aU, aO.copy(aF).negate()));
  view.qGoal.copy(view.q);
  view.rP = view.rPGoal = X.length();
  view.dist = view.distGoal = rho;
  view.tilt = view.tiltGoal = t - autoTilt(rho);
  view.onGround = onGround; view.vel.set(0, 0);
}
/** Recale le pivot sur ce que la caméra regarde ; s'il n'y a que du ciel, le pivot reste devant elle, en l'air. */
function anchor(dir, screenRotation) {
  aP.copy(camera.position);
  if (!dir) {
    dir = camera.getWorldDirection(aD);
    if (view.roll) screenRotation = camera.quaternion;
  }
  const upHint = aX.copy(AY).applyQuaternion(screenRotation || camera.quaternion).clone();
  const t = castTerrain(aP, dir);
  const rho = t ?? clamp(view.dist, 5, 400);
  setRig(aX.copy(aP).addScaledVector(dir, Math.max(rho, 0.05)), aP, upHint, t !== null);
  if (screenRotation) {
    // Exprimer la droite du pivot dans le repère de l'écran garde le haut de l'image, même à la verticale.
    aX.copy(AX).applyQuaternion(view.q).applyQuaternion(qTmp.copy(screenRotation).invert());
    view.roll = view.rollGoal = Math.atan2(-aX.y, aX.x);
  }
}
/** Tourne la caméra sur place : dx vers la droite, dy vers le bas, en radians. */
const lD = new THREE.Vector3(), lZ = new THREE.Vector3(), lR = new THREE.Vector3();
function lookAround(dx, dy) {
  lZ.copy(camera.position).normalize();
  camera.getWorldDirection(lD);
  lR.copy(lD).cross(lZ);
  if (lR.lengthSq() < 1e-8) lR.set(1, 0, 0).applyQuaternion(camera.quaternion);
  lR.normalize();
  const nadir = Math.acos(clamp(-lD.dot(lZ), -1, 1)), turn = clamp(nadir - dy, 0.02, LOOK_MAX) - nadir;
  lD.applyAxisAngle(lR, turn).applyAxisAngle(lZ, -dx).normalize();
  anchor(lD);
}

function dragLook(dx, dy) {
  // Tourner selon les axes de l'écran, y compris quand on regarde droit vers le sol.
  camera.rotateY(-dx);
  camera.rotateX(-dy);
  lD.set(0, 0, -1).applyQuaternion(camera.quaternion);
  lZ.copy(camera.position).normalize();
  const nadir = Math.acos(clamp(-lD.dot(lZ), -1, 1));
  if (nadir > LOOK_MAX) {
    lR.crossVectors(lD, lZ);
    if (lR.lengthSq() < 1e-12) lR.copy(AX).applyQuaternion(camera.quaternion);
    camera.quaternion.premultiply(qTmp.setFromAxisAngle(lR.normalize(), LOOK_MAX - nadir));
    lD.set(0, 0, -1).applyQuaternion(camera.quaternion);
  }
  anchor(lD, camera.quaternion);
}

const sun = { lon: -52, ls: 70, speed: 1 };
const vUp = new THREE.Vector3(), vFwd = new THREE.Vector3(), vT = new THREE.Vector3();
const keys = new Set();

function flyByKeys(dt) {
  if (!keys.size) return;
  const fast = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 4 : 1;
  const step = clamp(camAgl, 0.4, 4000) * 1.1 * fast * dt;
  const f = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0), r = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
  const u = (keys.has('KeyR') || keys.has('PageUp') || keys.has('Space') ? 1 : 0) - (keys.has('KeyF') || keys.has('PageDown') ? 1 : 0);
  const yaw = (keys.has('ArrowRight') ? 1 : 0) - (keys.has('ArrowLeft') ? 1 : 0), pitch = (keys.has('ArrowDown') ? 1 : 0) - (keys.has('ArrowUp') ? 1 : 0);
  if (yaw || pitch) lookAround(yaw * dt * 0.9, pitch * dt * 0.7);
  if (f || r) { view.vel.set(0, 0); pan(r * step / view.rP, f * step / view.rP, true); }
  if (u) { view.rP = view.rPGoal = Math.max(view.rP + u * step, R - 9 * shared.uEx.value); }
  if (f || r || u || yaw || pitch) userMoved();
}

/* ───────────── Observateur au sol ─────────────
   On désigne un point, la caméra y descend (2 s) et se pose à 1,8 m, à l'horizontale, cap conservé. Au sol, le relief
   est à ×1 ; glisser fait regarder autour, WASD / flèches / joystick font marcher, et toucher le sol y emmène (walkTo).
   « Repartir » remonte en orbite.
   La verticale et le cap sont des vecteurs : la marche reste juste près des pôles. Le pivot orbital (view) n'est pas
   touché pendant ce temps : on le replace au-dessus du point en repartant. */

const EYE = 0.0018, WALK_SPEED = 0.0015, TRANS_S = 2, UP_DIST = 20, PITCH_MAX = 85 * DEG;
const walk = {
  on: false, trans: null, h: EYE, up: new THREE.Vector3(0, 1, 0), fwd: new THREE.Vector3(0, 0, -1), pitch: 0, eye: R,
  prevEx: 1, joy: new THREE.Vector2(),
  dest: null,              // trajet vers un point touché : { to (verticale d'arrivée), d0 (km), t (s), steer }
  last: null,              // dernier trajet achevé : { d (km parcourus), t (s) }, pour les tests
};
const wP = new THREE.Vector3(), wL = new THREE.Vector3(), wR = new THREE.Vector3(), wU = new THREE.Vector3(), wQ = new THREE.Quaternion();
let activeVehicle, driving = false;
const flyingJet = () => driving && activeVehicle.kind === 'jet';
const onBarge = () => driving && activeVehicle.kind === 'barge';
const airborneVehicle = () => flyingJet() || onBarge();
const mouseRay = new THREE.Vector3();
const mouseAxes = new THREE.Quaternion();
function clearFlightAim() { if (flyingJet()) activeVehicle.clearAim(); }
const mouseCanFly = () => flyingJet() && !walk.trans && !activeMenu;
const vehicles = new Map();
const vehiclePref = 'satsky.mars.vehicle';
let quay, lastVehicle='light';
try { lastVehicle=localStorage.getItem(vehiclePref)||lastVehicle; } catch { /* Stockage facultatif. */ }
function getVehicle(type) {
  if (!vehicles.has(type)) {
    const model = type==='jet' ? createJet(scene,R) : type==='barge' ? createBarge(scene,camera,shared.uSun.value) : createRover(scene,type);
    vehicles.set(type,model);
  }
  return vehicles.get(type);
}
function openQuay(lat,lon) {
  land(lat,lon);
  quay ??= createQuay(scene,camera,getVehicle,v=>groundUnder(v,1),()=>terrainRevision,(id,up,heading)=>{
    lastVehicle=id;
    try { localStorage.setItem(vehiclePref,id); } catch { /* Garder le choix pour cette visite. */ }
    land(latOf(up),lonOf(up),id==='foot'?false:id);
    walk.fwd.copy(heading).addScaledVector(walk.up,-heading.dot(walk.up)).normalize();
    canvas.focus({preventScroll:true});
  },()=>{leaveGround();canvas.focus({preventScroll:true});});
  quay.open(walk.up,walk.fwd,lastVehicle);
  syncGround();
}
const groundId = v => (shownNode(latOf(v), lonOf(v))?.gridRevision ?? -1) + shared.uSea.value / 100;
const groundUnder = (v, ex) => groundR(latOf(v), lonOf(v), ex);
const dustSources = [new THREE.Vector3(), new THREE.Vector3()], dustRight = new THREE.Vector3();
let vehicleDust;
function updateVehicleDust(dt) {
  const jet = flyingJet(), barge = onBarge(), speed = activeVehicle.speed;
  let strength = !barge && Math.abs(speed) < .35 ? 0 : 1 - smooth(0, .8, shared.uWet.value);
  if (jet) strength *= (1 - smooth(.060, .110, activeVehicle.clearance)) * .65;
  if (barge) strength *= 1 - smooth(.045,.100,activeVehicle.clearance);
  if (strength && shared.uWet.value && heightAt(latOf(walk.up), lonOf(walk.up)) <= shared.uSea.value) strength = 0;
  if (barge) activeVehicle.setSurfaceDust(strength);
  if (strength) {
    vehicleDust ??= createVehicleDust(scene, coarse);
    if (jet) {
      dustRight.crossVectors(walk.fwd, walk.up).normalize();
      for (let side = 0; side < 2; side++) {
        const p = dustSources[side].copy(walk.up).multiplyScalar(activeVehicle.radius)
          .addScaledVector(walk.fwd, -.010).addScaledVector(dustRight, side ? .005 : -.005);
        p.setLength(groundUnder(p));
      }
    } else activeVehicle.dustContacts(dustSources);
  }
  vehicleDust?.update(dt, dustSources, walk.up, walk.fwd, speed, jet ? 8 : activeVehicle.dustScale,
    barge ? strength*.72 : strength, smooth(-.10, .35, walk.up.dot(shared.uSun.value)),barge);
}
/** Pose au sol (position et orientation) au rayon r, d'après walk.up, walk.fwd, walk.pitch. */
function walkPose(r, outP, outQ) {
  outP.copy(walk.up).multiplyScalar(r);
  wL.copy(walk.fwd).multiplyScalar(Math.cos(walk.pitch)).addScaledVector(walk.up, Math.sin(walk.pitch));
  wR.copy(wL).cross(walk.up).normalize();
  wU.copy(wR).cross(wL);
  return outQ.setFromRotationMatrix(mTmp.makeBasis(wR, wU, wL.negate()));
}
/** Courbe d'approche : la distance restante décroît de façon géométrique, de d0 à presque rien (rem : 1 → 0). */
function remaining(e, d0) {
  const r = Math.min(1, 0.0005 / Math.max(d0, 1e-9));
  return r >= 1 ? 1 - e : (r ** e - r) / (1 - r);
}
function setEx(v) { shared.uEx.value = v; sEx.value = v; syncPanel(); }
/** Se poser au point (lat, lon). */
function land(lat, lon, vehicle = false) {
  quay?.close();
  if (sGroundDetail.checked) loadGroundPhoto();
  closeMenus();
  setCoverage(false);
  destination = null;
  refreshDestinations();
  vehicleDust?.reset();
  activeVehicle?.stop();
  driving = !!vehicle;
  if (driving) {
    const type = ['jet','heavy','barge'].includes(vehicle) ? vehicle : 'light';
    activeVehicle = getVehicle(type);
    activeVehicle.start(); activeVehicle.stableHorizon = $('stableHorizon').checked;
  }
  if (!walk.on) walk.prevEx = shared.uEx.value;
  const up = dirOf(lat, lon);
  camera.getWorldDirection(wL).addScaledVector(up, -up.dot(wL));
  if (wL.lengthSq() < 1e-6) wL.set(0, 1, 0).applyQuaternion(camera.quaternion).addScaledVector(up, -up.dot(wL));
  if (wL.lengthSq() < 1e-6) wL.set(0, 1, 0).cross(up);
  if (wL.lengthSq() < 1e-6) wL.set(1, 0, 0);
  walk.up.copy(up); walk.fwd.copy(wL).normalize(); walk.pitch = 0;
  walk.trans = { kind: 'down', t: 0, from: camera.position.clone(), fromQ: camera.quaternion.clone(), fromEx: shared.uEx.value };
  walk.on = true; walk.joy.set(0, 0); walk.dest = null; keys.clear(); view.vel.set(0, 0);
  syncGround();
}
/** Le pivot orbital au-dessus de l'endroit où l'on est, à UP_DIST km et à l'exagération ex : cap conservé, ou nord en haut. */
function orbitAbove(ex, north = false) {
  const lat = latOf(walk.up), lon = lonOf(walk.up);
  const e = wR.set(0, 1, 0).cross(walk.up);
  if (e.lengthSq() < 1e-10) e.set(0, 0, -1);
  e.normalize();
  const n = wU.copy(walk.up).cross(e);
  view.q.copy(rigAt(lat, lon, north ? 0 : Math.atan2(walk.fwd.dot(e), walk.fwd.dot(n)))); view.qGoal.copy(view.q);
  view.rP = view.rPGoal = R + ex * surfaceAt(lat, lon);
  view.dist = view.distGoal = UP_DIST;
  view.tilt = view.tiltGoal = 0;
  view.roll = view.rollGoal = 0;
  view.onGround = true; view.vel.set(0, 0); view.rate = 3; view.snap = null;
}
/** Repartir : remonte en douceur vers la vue orbitale au-dessus du point, nord en haut, et rend l'exagération d'avant. */
function leaveGround() {
  if (!walk.on || walk.trans?.kind === 'up') return;
  quay?.close();
  vehicleDust?.reset();
  closeMenus(); destination = null;
  driving = false; activeVehicle?.stop();
  orbitAbove(walk.prevEx, true);
  walk.trans = { kind: 'up', t: 0, from: camera.position.clone(), fromQ: camera.quaternion.clone(), fromEx: shared.uEx.value };
  walk.joy.set(0, 0); walk.dest = null; keys.clear();
  syncGround();
}
/** Quitte le sol tout de suite (un vol commence). */
function dropGround() {
  quay?.close();
  vehicleDust?.reset();
  closeMenus(); destination = null;
  driving = false; activeVehicle?.stop();
  orbitAbove(walk.prevEx);
  walk.on = false; walk.trans = null; walk.joy.set(0, 0); walk.dest = null;
  setEx(walk.prevEx);
  syncGround();
}
/** Regarder autour au sol : dx vers la droite, dy vers le bas, en radians. */
function walkLook(dx, dy) {
  if (!walk.on || walk.trans) return;
  if (driving) {
    const flightDeck = airborneVehicle() && activeVehicle.cockpit;
    const yaw = activeVehicle.yaw - dx;
    activeVehicle.yaw = flightDeck ? clamp(yaw, -1.65, 1.65) : yaw;
    const pitch = activeVehicle.pitch + (activeVehicle.cockpit ? -dy : dy);
    if (flyingJet() && !flightDeck) activeVehicle.pitch = clamp(pitch,-1.65,1.10);
    else activeVehicle.pitch = clamp(pitch,flightDeck ? -.85 : -.25,.85);
    return;
  }
  if (walk.dest) walk.dest.steer = false;          // on regarde ailleurs en chemin : le cap n'est plus ramené vers le but
  walk.fwd.applyAxisAngle(walk.up, -dx).normalize();
  walk.pitch = clamp(walk.pitch - dy, -PITCH_MAX, PITCH_MAX);
}
function walkByInput(dt) {
  const has = c => keys.has(c) ? 1 : 0;
  let f = has('KeyW') + has('ArrowUp') - has('KeyS') - has('ArrowDown') + walk.joy.y;
  let r = has('KeyD') + has('ArrowRight') - has('KeyA') - has('ArrowLeft') + walk.joy.x;
  if (driving) {
    const steer = clamp(r, -1, 1), boost = keys.has('ShiftLeft') || keys.has('ShiftRight');
    if (flyingJet()) {
      const climb = Number(keys.has('KeyR') || keys.has('PageUp')) - Number(keys.has('KeyF') || keys.has('PageDown'));
      activeVehicle.fly(dt, walk.up, walk.fwd, groundUnder, clamp(f, -1, 1), steer,
        climb, boost, keys.has('Space'));
    } else activeVehicle.drive(dt, walk.up, walk.fwd, walk.eye, f, steer,
      boost || (onBarge() && walk.joy.y>.85), keys.has('Space'));
    return;
  }
  const len = Math.hypot(f, r);
  if (len < 1e-3) return walkToward(dt);
  walk.dest = null;                                                  // clavier ou joystick : le trajet touché s'arrête
  if (len > 1) { f /= len; r /= len; }
  const fast = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 4 : 1;
  const step = WALK_SPEED * fast * dt * Math.min(len, 1);
  wR.copy(walk.fwd).cross(walk.up);                                  // la droite
  wL.copy(walk.fwd).multiplyScalar(f).addScaledVector(wR, r).normalize();
  wP.copy(walk.up).cross(wL).normalize();                            // axe : on fait rouler la verticale vers l'avant
  wQ.setFromAxisAngle(wP, step / walk.eye);
  walk.up.applyQuaternion(wQ).normalize();
  walk.fwd.applyQuaternion(wQ).addScaledVector(walk.up, -walk.up.dot(walk.fwd)).normalize();
}
/** Aller au point (lat, lon) touché au sol. */
function walkTo(lat, lon) {
  const to = dirOf(lat, lon), d0 = walk.up.angleTo(to) * walk.eye;
  walk.dest = d0 > 0.0003 ? { to, d0, t: 0, steer: true } : null;
}
/* Vitesse du trajet : la marche (1,5 m/s) jusqu'à 5 m ; au-delà, de plus en plus vite, la distance restante
   fondant d’environ 70 % par seconde (1 km en 7 s environ, 20 km en 9 s), et l'on ralentit en arrivant. Départ en 0,4 s. */
const ARRIVE = 0.0002;
function walkToward(dt) {
  const d = walk.dest;
  if (!d) return;
  d.t += dt;
  const rem = walk.up.angleTo(d.to) * walk.eye;
  const k = 1.2 * clamp((d.d0 - 0.005) / 0.025, 0, 1);
  const v = Math.max(WALK_SPEED, rem * k) * Math.min(1, 0.3 + d.t / 0.4);
  const step = Math.min(v * dt, rem);
  wP.copy(walk.up).cross(d.to);
  if (wP.lengthSq() > 1e-20) {
    wQ.setFromAxisAngle(wP.normalize(), step / walk.eye);
    walk.up.applyQuaternion(wQ).normalize();
    walk.fwd.applyQuaternion(wQ);
  }
  if (d.steer && rem > ARRIVE) {                                     // le cap se tourne vers le but
    wL.copy(d.to).addScaledVector(walk.up, -walk.up.dot(d.to));
    if (wL.lengthSq() > 1e-20) walk.fwd.lerp(wL.normalize(), 1 - Math.exp(-dt * 6));
  }
  walk.fwd.addScaledVector(walk.up, -walk.up.dot(walk.fwd)).normalize();
  if (rem - step <= ARRIVE) { walk.last = { d: d.d0, t: d.t }; walk.dest = null; }
}
const tP = new THREE.Vector3(), tQ = new THREE.Quaternion();
/** Caméra en mode sol : transition (descente ou remontée) ou marche. */
function groundCamera(dt) {
  const tr = walk.trans;
  if (!tr) {
    if (quay?.active) { quay.pose(dt,camera.position,camera.quaternion); return; }
    walkByInput(dt);
    if (driving) {
      activeVehicle.pose(walk.up, walk.fwd, groundUnder, camera.position, camera.quaternion, true, dt, terrainRevision, groundId);
      walk.eye = airborneVehicle() ? activeVehicle.radius : groundUnder(walk.up);
      updateVehicleDust(dt);
      return;
    }
    const g = groundUnder(walk.up, shared.uEx.value);
    walk.eye += (g + walk.h - walk.eye) * (1 - Math.exp(-dt * 12));      // un relief plus fin qui arrive ne fait pas sauter la vue
    walk.eye = Math.max(walk.eye, g + 0.0005);
    walkPose(walk.eye, camera.position, camera.quaternion);
    return;
  }
  tr.t += dt;
  const s = clamp(tr.t / TRANS_S, 0, 1), e = s * s * (3 - 2 * s);
  if (tr.kind === 'down') {
    setEx(tr.fromEx + (1 - tr.fromEx) * e);
    const g = groundUnder(walk.up, shared.uEx.value);
    if (quay?.active) quay.pose(dt,tP,tQ);
    else if (driving) activeVehicle.pose(walk.up, walk.fwd, groundUnder, tP, tQ);
    else walkPose(g + walk.h, tP, tQ);
    camera.position.copy(tP).addScaledVector(wP.copy(tr.from).sub(tP), remaining(e, tr.from.distanceTo(tP)));
    camera.quaternion.copy(tr.fromQ).slerp(tQ, e);
    if (s >= 1) { walk.trans = null; walk.eye = airborneVehicle() ? activeVehicle.radius : g + walk.h; syncGround(); }
  } else {
    const ex = tr.fromEx + (walk.prevEx - tr.fromEx) * e;
    setEx(ex);
    view.rP = view.rPGoal = R + ex * surfaceAt(view.lat, view.lon);
    orbitCamera(0);
    tP.copy(camera.position); tQ.copy(camera.quaternion);
    camera.position.copy(tr.from).addScaledVector(wP.copy(tP).sub(tr.from), remaining(1 - e, tr.from.distanceTo(tP)));   // lent au départ, puis de plus en plus vite
    camera.quaternion.copy(tr.fromQ).slerp(tQ, e);
    if (s >= 1) { walk.on = false; walk.trans = null; setEx(walk.prevEx); syncGround(); }
  }
  // Ne jamais passer sous le sol en route (le relief change d'exagération pendant le trajet).
  const g = groundUnder(camera.position, shared.uEx.value), low = g + EYE * 0.5 - camera.position.length();
  if (low > 0) camera.position.setLength(g + EYE * 0.5);
}

function updateCamera(dt) {
  // Vu de loin, c'est Mars qui tourne sous un Soleil fixe ; au sol, c'est le Soleil qui traverse le ciel.
  const spin = dt * sun.speed * 2 * Math.PI / SOL;
  sun.lon = wrap180(sun.lon - spin / DEG);
  if (walk.on) groundCamera(dt);
  else {
    const follow = smooth(400, 3000, view.dist);
    if (follow > 0 && spin && !view.snap?.atlas) {
      qTmp.setFromAxisAngle(AY, -spin * follow);
      view.q.premultiply(qTmp); view.qGoal.premultiply(qTmp);
    }
    if (landingFlight && landingFlight.snap !== view.snap) landingFlight = null;
    flyByKeys(dt);
    // Vol vers un lieu : le pivot vise le sol d'arrivée, recalé à mesure que le relief s'affine. Les reliefs survolés
    // soulèvent la caméra en chemin (plus bas), sans la laisser perchée à l'arrivée. Tout geste y met fin.
    if (view.snap) view.rPGoal = R + shared.uEx.value * surfaceAt(view.snap.lat, view.snap.lon);
    if (view.vel.lengthSq() > 1e-12) {
      pan(view.vel.x * dt, view.vel.y * dt);
      view.vel.multiplyScalar(Math.exp(-dt * 4));
    } else view.vel.set(0, 0);           // élan négligeable : arrêté net
    orbitCamera(dt);
    if (landingFlight && view.dist < 2 && view.q.angleTo(view.qGoal) < .001) {
      const { site, vehicle } = landingFlight;
      landingFlight = null;
      if(vehicle==='quay') openQuay(site.lat,site.lon);
      else land(site.lat, site.lon, vehicle);
    }
  }
  finishCamera();
}

/** Caméra orbitale : le pivot, la distance et l'inclinaison rejoignent leurs cibles. */
function orbitCamera(dt) {
  const k = 1 - Math.exp(-dt * view.rate);
  view.q.slerp(view.qGoal, k);
  view.dist = Math.exp(Math.log(view.dist) + (Math.log(view.distGoal) - Math.log(view.dist)) * k);
  view.tilt += (view.tiltGoal - view.tilt) * k;
  view.roll += (view.rollGoal - view.roll) * k;
  view.rP += (view.rPGoal - view.rP) * k;

  vUp.copy(AY).applyQuaternion(view.q); vFwd.set(0, 0, -1).applyQuaternion(view.q);
  view.lat = latOf(vUp); view.lon = lonOf(vUp);
  const ex = shared.uEx.value;
  vT.copy(vUp).multiplyScalar(view.rP);
  // Avec un pivot dans le ciel, sa verticale diffère de celle de la caméra où le regard a déjà été borné.
  const t = clamp(autoTilt(view.dist) + view.tilt, 0, view.onGround ? LOOK_MAX : Math.PI), ct = Math.cos(t), st = Math.sin(t);
  view.tiltNow = t;
  camera.position.copy(vT).addScaledVector(vUp, view.dist * ct).addScaledVector(vFwd, -view.dist * st);
  camLat = latOf(camera.position); camLon = lonOf(camera.position);
  const ground = R + ex * surfaceAt(camLat, camLon), lift = ground + CLEAR - camera.position.length();
  if (lift > 0) {                    // un relief sur la route : on monte juste ce qu'il faut, et on reste à cette altitude
    camera.position.setLength(ground + CLEAR);
    view.rP += lift; view.rPGoal += lift; vT.addScaledVector(vUp, lift);
  }
  camera.up.copy(vFwd).multiplyScalar(ct).addScaledVector(vUp, st);
  camera.lookAt(vT);
  if (view.roll) camera.rotateZ(view.roll);
}

/* Fin commune : mesures de la caméra, plans de coupe, Soleil et ciel.
   Au sol, near descend à 0,3 m. La précision du tampon de profondeur vaut environ d² / (near × 2²⁴) à la distance d :
   elle dépend de near, presque pas de far (0,2 m à 1 km, mais 2 km à 100 km). Le terrain est donc dessiné en deux
   tranches (voir renderFrame), et far s'arrête là où aucun relief ne peut plus dépasser l'horizon. */
let skyFar = 1e4;
function finishCamera() {
  const ex = shared.uEx.value;
  const flightAngle = airborneVehicle() && !walk.trans ? activeVehicle.fieldOfViewOffset : 0;
  camera.fov = (cssW < cssH ? 55 : 45) + flightAngle;
  focalPx = cssH * renderer.getPixelRatio() / (2 * Math.tan(camera.fov * DEG / 2));
  shared.uPix.value = 1 / focalPx;
  camLat = latOf(camera.position); camLon = lonOf(camera.position);
  camDist = camera.position.length(); camAgl = camDist - (walk.on ? groundUnder(camera.position, ex) : R + ex * surfaceAt(camLat, camLon));
  skyFar = camDist + R * 1.2;
  if (walk.on) {
    const rMin = R - 9 * ex;
    camera.near = clamp(camAgl * 0.12, 0.0003, 3000);
    if (quay?.inspecting && !walk.trans) camera.near = .0003;
    if (airborneVehicle() && (!walk.trans || camAgl < 1)) camera.near = Math.min(camera.near, activeVehicle.cockpit ? .0002 : .003);
    camera.far = Math.min(skyFar, Math.sqrt(Math.max(camDist * camDist - rMin * rMin, 0)) + Math.sqrt((R + 22 * ex) ** 2 - rMin * rMin));
  } else {
    camera.near = clamp(camAgl * 0.12, 0.006, 3000);
    camera.far = skyFar;
  }
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  if (camAgl < 2500) { const [tx, ty] = hiKey(camLat, camLon); loadHi(tx, ty).catch(() => {}); }
  if (!walk.on && view.dist < 2500) { const [tx, ty] = hiKey(view.lat, view.lon); loadHi(tx, ty).catch(() => {}); }

  const dec = Math.asin(Math.sin(TILT) * Math.sin(sun.ls * DEG)) / DEG;
  dirOf(dec, sun.lon, shared.uSun.value);
  shared.uCam.value.copy(camera.position);
  if (walk.on && !shared.uGroundUp.value.equals(walk.up)) {
    shared.uGroundUp.value.copy(walk.up);
    // Une normale suffit à choisir les projections sur les quelques kilomètres visibles au sol.
    const w = shared.uGroundAxes.value.copy(walk.up);
    w.multiply(w); w.multiply(w); w.multiply(w);
    const cut = 0.035 * (w.x + w.y + w.z);
    w.set(Math.max(0, w.x - cut), Math.max(0, w.y - cut), Math.max(0, w.z - cut));
    w.divideScalar(w.x + w.y + w.z);
  }
  shared.uGroundMix.value = walk.on && sGroundDetail.checked && (shared.tFields.value || shared.tGround.value) ? 1 : 0;
  if (shared.uGroundMix.value) for (const layer of groundLayers) {
    if (layer.texture.value && layer.blend.value < 1) layer.blend.value = smooth(0, .35, simT - layer.readyAt);
  }
  shared.uHs.value = 11 * (0.5 + 0.5 * ex);
  const mid = Math.sqrt(camera.near * skyFar);         // la passe du ciel garde son far : l'atmosphère se voit loin
  skyRoot.position.copy(camera.position); skyRoot.scale.setScalar(mid); skyRoot.rotation.y = sun.lon * DEG;
  sunMesh.position.copy(camera.position).addScaledVector(shared.uSun.value, mid);
  sunMesh.quaternion.copy(camera.quaternion); sunMesh.scale.setScalar(mid * 0.42);
  const day = smooth(-0.12, 0.1, camera.position.dot(shared.uSun.value) / camDist);
  stars.material.uniforms.uFade.value = 1 - day * (1 - smooth(2 * shared.uHs.value, 7 * shared.uHs.value, camDist - R));
  airMesh.scale.setScalar((R + 7 * shared.uHs.value) * 1.004);
}

/* ───────────── Gestes ─────────────
   Glisser : se déplacer. Clic droit, Ctrl ou deux doigts : tourner autour du point visé.
   Maj + glisser, ou le mode « Regarder » : tourner la caméra sur place. Molette, pincement : avancer vers le point visé. */

const pointers = new Map();
let freeLook = null, pilotLock = false, pilotDrag = null;
let lockRefused = false;
const pilotHint = $('pilotHint');
function syncPilotHint() {
  pilotHint.hidden = coarse || !mouseCanFly() || !!freeLook || !!pilotDrag || document.pointerLockElement === canvas;
  if (!canvas.requestPointerLock) pilotHint.textContent = 'Glissez avec le bouton gauche pour piloter';
  else if (lockRefused) pilotHint.textContent = 'Glissez pour piloter ou cliquez pour reprendre la souris';
  else pilotHint.textContent = 'Cliquez dans le ciel pour piloter · Échap pour libérer la souris';
}
function endPilotDrag() {
  if (!pilotDrag) return;
  pilotDrag = null;
  syncPilotHint();
}
function releasePilotLock() {
  endPilotDrag();
  if (!pilotLock) return;
  pilotLock=false;
  if (document.pointerLockElement === canvas) document.exitPointerLock();
}
function pilotLockFailed() {
  if (!pilotLock) return;
  pilotLock=false;
  lockRefused=true;
  syncPilotHint();
}
function capturePilotPointer() {
  if (pilotLock || !canvas.requestPointerLock) return;
  pilotLock=true;
  try { canvas.requestPointerLock()?.catch?.(pilotLockFailed); }
  catch { pilotLockFailed(); }
}
function beginFreeLook() {
  if (freeLook) return;
  endPilotDrag();
  activeVehicle.beginLook(walk.up,walk.fwd,camera.quaternion);
  $('flightCenter').hidden = true;
  freeLook = { used:false, start:performance.now(), timer:setTimeout(() => {
    // Sans capture, le mouvement de souris dans la fenêtre fait aussi tourner la vue.
    if (!pilotLock) canvas.requestPointerLock?.()?.catch?.(() => {});
  }, 200) };
  syncPilotHint();
}
function endFreeLook(allowTap=false) {
  if (!freeLook) return;
  const tap = allowTap && !freeLook.used && performance.now()-freeLook.start < 200;
  clearTimeout(freeLook.timer);
  freeLook = null;
  if (!pilotLock && document.pointerLockElement === canvas) document.exitPointerLock();
  if (flyingJet()) activeVehicle.centerView = true;
  $('flightCenter').hidden = !mouseCanFly() || coarse;
  syncPilotHint();
  if (tap && mouseCanFly()) switchRoverView();
}
document.addEventListener('pointerlockerror', pilotLockFailed);
document.addEventListener('pointerlockchange', () => {
  endPilotDrag();
  if (document.pointerLockElement === canvas) {
    lockRefused=false;
    if (!freeLook && !pilotLock) document.exitPointerLock();
  } else {
    pilotLock=false;
    endFreeLook();
  }
  syncPilotHint();
});
document.addEventListener('mousemove', e => {
  if (!(e.movementX || e.movementY)) return;
  if (freeLook) {
    freeLook.used = true;
    const sensitivity = 2*Math.PI / Math.max(480,canvas.clientWidth);
    walkLook(e.movementX*sensitivity,e.movementY*sensitivity);
  } else if (pilotLock && document.pointerLockElement === canvas && mouseCanFly() && !(e.buttons & 6) && !e.ctrlKey) {
    moveFlightAim(e.movementX,e.movementY);
  }
});
let pinch = null, lastTap = 0, tapX = 0, tapY = 0, moved = 0, lastMoveT = 0, lastWheel = 0;
const cssFocal = () => focalPx / renderer.getPixelRatio();
function moveFlightAim(dx, dy) {
  if (!dx && !dy) return;
  const {aim, flightPath} = activeVehicle;
  mouseRay.copy(aim.lengthSq() ? aim : flightPath).applyQuaternion(mouseAxes.copy(camera.quaternion).invert());
  // Après un regard en arrière, laisser revenir la vue avant de déplacer le cercle.
  if (mouseRay.z >= 0) return;
  const focal = cssFocal(), scale = focal / -mouseRay.z;
  const x = mouseRay.x*scale, y = -mouseRay.y*scale;
  if (Math.abs(x) > cssW/2 || Math.abs(y) > cssH/2) return;
  // Le cercle garde une marge au bord. Tout excès est perdu, le geste inverse agit dès le premier pixel.
  const limitX = cssW*.4, limitY = cssH*.4;
  mouseRay.set(clamp(x+dx,-limitX,limitX), -clamp(y+dy,-limitY,limitY), -focal)
    .normalize().applyQuaternion(camera.quaternion);
  activeVehicle.pointAt(mouseRay);
  activeVehicle.centerView = true;
  flightSight.hidden=false;
}
const panScale = () => Math.min(view.dist / (view.rP * cssFocal()), 0.008);
const tmp2 = new THREE.Vector2();
function dragPan(dx, dy, now) {
  const s = panScale(), r = -dx * s, f = dy * s / Math.max(Math.abs(Math.cos(view.tiltNow)), 0.35);
  pan(r, f);
  const dtm = Math.max((now - lastMoveT) / 1000, 0.004);
  view.vel.lerp(tmp2.set(r / dtm, f / dtm), 0.5);
  lastMoveT = now;
}
function orbit(dHeading, dTilt) {
  if (!view.onGround) { lookAround(-dHeading, dTilt); return; }
  view.qGoal.multiply(qTmp.setFromAxisAngle(AY, dHeading)).normalize();
  const base = autoTilt(view.distGoal);
  view.tiltGoal = clamp(view.tiltGoal + dTilt, -base, ORBIT_MAX - base);
}
function rayAt(cx, cy, out) {
  const r = canvas.getBoundingClientRect();
  return out.set((cx - r.left) / r.width * 2 - 1, 1 - (cy - r.top) / r.height * 2, 0.5).unproject(camera).sub(camera.position).normalize();
}
function goTo(cx, cy) {
  const d = rayAt(cx, cy, aD).clone(), t = castTerrain(camera.position, d);
  if (t === null) return;
  const p = d.multiplyScalar(t).add(camera.position);
  flyTo(latOf(p), lonOf(p), Math.max(t * 0.35, 6), true);
}
canvas.addEventListener('pointerdown', e => {
  if (freeLook) return;
  if (mouseCanFly() && e.pointerType === 'mouse' && e.button === 0 && !e.ctrlKey) {
    canvas.focus({preventScroll:true});
    if (document.pointerLockElement !== canvas) pilotDrag = {id:e.pointerId, x:e.clientX, y:e.clientY};
    syncPilotHint();
    capturePilotPointer();
    return;
  }
  if (flyingJet() && e.pointerType === 'touch') flightSight.hidden=true;
  view.snap = null;
  const mode = e.button === 2 || e.button === 1 || e.ctrlKey ? 'orbit' : e.shiftKey || view.look ? 'look' : 'pan';
  if (mouseCanFly() && e.pointerType === 'mouse' && mode === 'orbit') {
    activeVehicle.beginLook(walk.up,walk.fwd,camera.quaternion);
    flightSight.hidden=true;
  } else clearFlightAim();
  if (document.pointerLockElement !== canvas) canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, mode });
  canvas.classList.add('drag'); canvas.focus({ preventScroll: true });
  if (!walk.on) {
    anchor();
    if (mode !== 'look') view.rollGoal = 0;
  }
  moved = 0; lastMoveT = performance.now(); pinch = null;
  userMoved();
});
canvas.addEventListener('pointermove', e => {
  if (freeLook) return;
  const p = pointers.get(e.pointerId);
  if (pilotDrag?.id === e.pointerId) {
    if (e.buttons !== 1 || e.ctrlKey || !mouseCanFly()) { endPilotDrag(); return; }
    if (document.pointerLockElement !== canvas) moveFlightAim(e.clientX-pilotDrag.x,e.clientY-pilotDrag.y);
    pilotDrag.x=e.clientX; pilotDrag.y=e.clientY;
    return;
  }
  if (!p) return;
  const locked = pilotLock && document.pointerLockElement === canvas;
  const dx = locked ? e.movementX : e.clientX-p.x, dy = locked ? e.movementY : e.clientY-p.y;
  p.x = e.clientX; p.y = e.clientY; moved += Math.abs(dx) + Math.abs(dy);
  if (walk.on) {
    if (pointers.size === 1) {
      if (flyingJet()) activeVehicle.beginLook(walk.up,walk.fwd,camera.quaternion);
      walkLook(dx / cssFocal(), dy / cssFocal());
    }
    else if (pointers.size === 2 && driving && !activeVehicle.cockpit && !walk.trans) {
      const [a,b] = pointers.values(), d = Math.max(1, Math.hypot(a.x-b.x,a.y-b.y));
      if (pinch) activeVehicle.zoom(pinch.d/d);
      pinch = {d};
    }
    return;
  }
  if (pointers.size === 1) {
    if (p.mode === 'orbit') orbit(dx * 0.005, -dy * 0.005);
    else if (p.mode === 'look') dragLook(dx / cssFocal(), dy / cssFocal());
    else dragPan(dx, dy, performance.now());
  } else if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(b.x - a.x, b.y - a.y), ang = Math.atan2(b.y - a.y, b.x - a.x), my = (a.y + b.y) / 2;
    if (pinch) {
      view.distGoal = clamp(view.distGoal * pinch.d / Math.max(d, 1), MIN_DIST, MAX_DIST);
      let da = ang - pinch.ang; da = Math.atan2(Math.sin(da), Math.cos(da));
      orbit(da, -(my - pinch.my) * 0.006);
    }
    pinch = { d, ang, my };
  }
});
function pointerEnd(e) {
  if (pilotDrag?.id === e.pointerId) endPilotDrag();
  const p = pointers.get(e.pointerId);
  if (!p) return;
  if (flyingJet() && e.pointerType === 'mouse' && p.mode === 'orbit') {
    activeVehicle.centerView=true;
    flightSight.hidden=!mouseCanFly() || coarse;
  }
  pointers.delete(e.pointerId);
  pinch = null;
  if (!pointers.size) canvas.classList.remove('drag');
  const now = performance.now();
  if (now - lastMoveT > 80) view.vel.set(0, 0);
  if (e.type === 'pointerup' && moved < 8 && !pointers.size && p.mode !== 'orbit') {
    const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    if (!tool && !walk.on && shared.uHD.value) {
      const hit = groundAt(e.clientX, e.clientY);
      if (hit) { openMenu('explore'); searchNear(hit); lastTap = 0; return; }
    }
    if (tool) { toolTap(x, y, e.clientX, e.clientY); lastTap = 0; return; }
    const pin = pinAt(x, y);
    if (pin) { goPin(pin); lastTap = 0; return; }
    const l = labelAt(x, y);
    if (l) { l.go(); lastTap = 0; return; }
    if (walk.on) { if (!walk.trans && !driving) { const g = groundAt(e.clientX, e.clientY); if (g) walkTo(g.lat, g.lon); } return; }   // au sol : y aller
  }
  if (e.type === 'pointerup' && e.pointerType !== 'mouse' && moved < 12 && !pointers.size && !walk.on) {
    if (now - lastTap < 320 && Math.hypot(e.clientX - tapX, e.clientY - tapY) < 30) { goTo(e.clientX, e.clientY); lastTap = 0; }
    else { lastTap = now; tapX = e.clientX; tapY = e.clientY; }
  }
}
canvas.addEventListener('pointerup', pointerEnd);
canvas.addEventListener('pointercancel', e => { clearFlightAim(); pointerEnd(e); });
canvas.addEventListener('pointerleave', e => { if (pilotDrag?.id === e.pointerId) endPilotDrag(); });
canvas.addEventListener('contextmenu', e => e.preventDefault());
canvas.addEventListener('dblclick', e => { if (!tool && !walk.on) goTo(e.clientX, e.clientY); });
canvas.addEventListener('wheel', e => {
  view.snap = null;
  e.preventDefault();
  const d = e.deltaY * (e.deltaMode === 1 ? 16 : 1) * (e.ctrlKey ? 4 : 1);
  if (walk.on) {
    if (flyingJet()) {
      if (!mouseCanFly()) return;
      if (!e.ctrlKey && (activeVehicle.cockpit || e.altKey)) {
        activeVehicle.setSpeed(activeVehicle.targetKmh-clamp(d,-240,240));
        return;
      }
    }
    if (driving && !activeVehicle.cockpit && !walk.trans) activeVehicle.zoom(Math.exp(clamp(d,-300,300)*0.0016));
    return;
  }
  const now = performance.now();
  if (now - lastWheel > 400) anchor();
  lastWheel = now;
  view.distGoal = clamp(view.distGoal * Math.exp(clamp(d, -300, 300) * 0.0014), MIN_DIST, MAX_DIST);
  userMoved();
}, { passive: false });
const FLY_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyR', 'KeyF', 'Space', 'PageUp', 'PageDown', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'ShiftLeft', 'ShiftRight']);
addEventListener('keydown', e => {
  if(quay?.active){quay.keydown(e);return;}
  if (e.key === 'Escape' && !(e.target instanceof HTMLInputElement)) {
    if (freeLook) { endFreeLook(); return; }
    if (pilotLock) { releasePilotLock(); return; }
    if (activeMenu) { const trigger = menuTrigger(); closeMenus(); trigger?.focus(); return; }
  }
  if (e.target instanceof HTMLSelectElement || e.target instanceof HTMLInputElement || e.target instanceof HTMLButtonElement && e.code === 'Space' || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.code === 'KeyV' && driving && !flyingJet() && !walk.trans) {
    if (!e.repeat) activeVehicle.toggleCruise();
    e.preventDefault(); return;
  }
  if (e.code === 'KeyC' && driving && !walk.trans) {
    if (!e.repeat) {
      if (mouseCanFly()) beginFreeLook();
      else switchRoverView();
    }
    e.preventDefault(); return;
  }
  if (driving && !flyingJet() && ['Space','ArrowDown','KeyS'].includes(e.code)) activeVehicle.cruise=0;
  if (FLY_KEYS.has(e.code)) {
    if (!walk.on && !keys.has(e.code) && !e.code.startsWith('Shift') && !e.code.startsWith('Arrow') && !keys.size) anchor();
    if (walk.on && !e.code.startsWith('Shift')) walk.dest = null;   // une touche de marche arrête le trajet touché, même brève
    keys.add(e.code); e.preventDefault();
  } else if (walk.on) return;
  else if (e.key === '+' || e.key === '=') { view.distGoal = Math.max(MIN_DIST, view.distGoal * 0.8); userMoved(); }
  else if (e.key === '-') { view.distGoal = Math.min(MAX_DIST, view.distGoal * 1.25); userMoved(); }
});
addEventListener('keyup', e => {
  keys.delete(e.code);
  if (e.code === 'KeyC') endFreeLook(true);
});
function releaseControls() {
  endFreeLook(); releasePilotLock();
  keys.clear(); clearFlightAim();
  if (driving && !flyingJet()) activeVehicle.cruise=0;
}
addEventListener('blur', releaseControls);
document.addEventListener('visibilitychange', () => { if (document.hidden) releaseControls(); });

/* ───────────── Noms de lieux ───────────── */

// [nom, latitude, longitude est, distance d'apparition en km, site d'atterrissage ?]
const PLACES = [
  ['Olympus Mons', 18.65, -133.8, 1e6], ['Valles Marineris', -13.9, -59.2, 1e6], ['Hellas Planitia', -42.4, 70.5, 1e6],
  ['Tharsis', 1, -105, 1e6], ['Elysium Mons', 25.02, 147.21, 1e6], ['Syrtis Major', 8.4, 69.5, 1e6],
  ['Planum Boreum', 87, 0, 1e6], ['Planum Australe', -84, 160, 1e6], ['Utopia Planitia', 46.7, 117.5, 1e6],
  ['Argyre Planitia', -49.7, -44, 1e6], ['Arabia Terra', 21.3, 5.7, 1e6], ['Acidalia Planitia', 49.8, -20.7, 1e6],
  ['Ascraeus Mons', 11.92, -104.08, 9000], ['Pavonis Mons', 1.48, -112.96, 9000], ['Arsia Mons', -8.35, -120.09, 9000],
  ['Alba Mons', 40.47, -109.6, 9000], ['Isidis Planitia', 12.9, 87, 9000], ['Chryse Planitia', 28.4, -40, 9000],
  ['Noctis Labyrinthus', -6.36, -98.9, 6000], ['Kasei Valles', 24.6, -65, 6000], ['Schiaparelli', -2.71, 16.77, 6000],
  ['Huygens', -13.88, 55.58, 6000], ['Korolev', 72.77, 164.58, 6000], ['Elysium Planitia', 3, 154.7, 9000],
  ['Meridiani Planum', -0.2, -2.5, 9000], ['Amazonis Planitia', 24.8, -164, 9000], ['Terra Sirenum', -39.7, -150, 9000],
  ['Noachis Terra', -45, 10, 9000], ['Terra Cimmeria', -34.7, 145, 9000], ['Coprates Chasma', -13.2, -61.4, 2500],
  ['Hecates Tholus', 32.12, 150.24, 4000], ['Tyrrhenus Mons', -21.36, 105.88, 5000], ['Lyot', 50.8, 29.3, 5000],
  ['Gale · Curiosity', -4.59, 137.44, 7000, 1], ['Jezero · Perseverance', 18.44, 77.45, 7000, 1],
  ['Viking 1', 22.27, -47.95, 5000, 1], ['Viking 2', 47.64, 134.29, 5000, 1], ['InSight', 4.5, 135.62, 3000, 1],
  ['Opportunity', -1.95, -5.53, 5000, 1], ['Gusev · Spirit', -14.57, 175.47, 5000, 1], ['Zhurong', 25.07, 109.93, 5000, 1],
  ['Phoenix', 68.22, -125.75, 5000, 1], ['Pathfinder', 19.13, -33.22, 4000, 1],
];
const labelBox = $('labels');
const labels = PLACES.map(([name, lat, lon, far, site]) => {
  const el = document.createElement('button');
  el.className = 'lb' + (site ? ' site' : ''); el.textContent = name;
  const go = () => flyTo(lat, lon, Math.min(view.distGoal, site ? 250 : 900));
  el.addEventListener('click', go);
  labelBox.appendChild(el);
  const w = el.offsetWidth;
  el.style.display = 'none';
  return { el, lat, lon, far, site: !!site, go, dir: dirOf(lat, lon), on: false, x: 0, y: 0, w };
});
// Noms par famille : sites d'atterrissage (ambre) et reliefs (bleu). Préférence gardée sous sa propre clé, jamais
// sous celle des repères ; les champs qu'on ne connaît pas (une version future) sont gardés tels quels.
const PREF_KEY = 'satsky.mars.prefs';
const names = { sites: true, relief: true };
try {
  const j = JSON.parse(localStorage.getItem(PREF_KEY) || 'null');
  if (j && typeof j === 'object' && !Array.isArray(j)) for (const k of ['sites', 'relief']) if (typeof j[k] === 'boolean') names[k] = j[k];
} catch { /* stockage indisponible ou illisible : noms affichés */ }
function savePrefs() {
  try {
    const raw = localStorage.getItem(PREF_KEY), j = raw ? JSON.parse(raw) : {};
    if (!j || typeof j !== 'object' || Array.isArray(j)) return;       // contenu inattendu : on ne l'écrase pas
    j.sites = names.sites; j.relief = names.relief;
    localStorage.setItem(PREF_KEY, JSON.stringify(j));
  } catch { /* stockage plein, interdit ou illisible : le réglage vaut pour la visite */ }
}
// Priorité dans l'ordre de la liste : un nom qui en chevaucherait un autre déjà placé s'efface.
const byRank = labels;
// Les noms ne captent pas la souris (ils gêneraient les glissers) : un clic bref sur le canevas cherche le nom dessous.
function labelAt(x, y) {
  return byRank.find(l => l.on && x > l.x - 10 && x < l.x + l.w + 4 && Math.abs(y - l.y) < 15) || null;
}
const placed = [];
function updateLabels(w, h) {
  const ex = shared.uEx.value;
  placed.length = 0;
  for (const l of byRank) {
    let on = (l.site ? names.sites : names.relief) && (walk.on ? camAgl : view.dist) < l.far;
    if (on) {
      tmpV.copy(l.dir).multiplyScalar(R + ex * Math.max(sampleLow(l.lat, l.lon), shared.uSea.value));
      on = inSight(tmpV);                                           // devant l'horizon
      if (on) {
        tmpV.project(camera);
        on = tmpV.z < 1 && Math.abs(tmpV.x) < 1.05 && Math.abs(tmpV.y) < 1.05;
      }
      if (on) {
        const x = (tmpV.x + 1) / 2 * w, y = (1 - tmpV.y) / 2 * h;
        on = !placed.some(o => x < o.x + o.w + 6 && x + l.w + 6 > o.x && Math.abs(y - o.y) < 20);
        if (on) { l.x = x; l.y = y; placed.push(l); l.el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translateY(-50%)`; }
      }
    }
    if (on !== l.on) { l.on = on; l.el.style.display = on ? '' : 'none'; }
  }
}

/* ───────────── Réglages et mesures ───────────── */

const nf = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }), nf1 = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const fmtKm = v => (Math.abs(v) < 100 ? nf1.format(v) : nf.format(v)) + ' km';
const fmtPos = (lat, lon) => `${nf1.format(Math.abs(lat))}° ${lat >= 0 ? 'N' : 'S'}, ${nf1.format(Math.abs(lon))}° ${lon >= 0 ? 'E' : 'O'}`;
const hereLon = () => walk.on ? camLon : view.lon;
const localHour = () => ((12 + wrap180(hereLon() - sun.lon) / 15) % 24 + 24) % 24;
const fmtHour = h => `${Math.floor(h)} h ${String(Math.floor(h % 1 * 60)).padStart(2, '0')}`;
const SEASONS = ['printemps au nord', 'été au nord', 'automne au nord', 'hiver au nord'];
const SPEEDS = [[0, 'Rotation arrêtée'], [1, 'Rotation réelle'], [300, 'Rotation ×300'], [3000, 'Rotation ×3000']];

const sEx = $('sEx'), sSun = $('sSun'), sLs = $('sLs');
const sGroundDetail = $('sGroundDetail');
sGroundDetail.addEventListener('change', () => { if (sGroundDetail.checked && walk.on) loadGroundPhoto(); });
function syncPanel() {
  $('vEx').textContent = '×' + nf1.format(shared.uEx.value).replace(',0', '');
  $('vLs').textContent = SEASONS[Math.floor(sun.ls / 90) % 4];
  $('bSpeed').textContent = SPEEDS.find(s => s[0] === sun.speed)[1];
}
sEx.addEventListener('input', () => {
  // Le pivot garde sa hauteur relative au sol : il suit la nouvelle exagération.
  const old = shared.uEx.value, ex = +sEx.value, g = surfaceAt(view.lat, view.lon);
  view.rP += (ex - old) * g; view.rPGoal += (ex - old) * g;
  shared.uEx.value = ex; syncPanel();
});
sLs.addEventListener('input', () => { sun.ls = +sLs.value; syncPanel(); });
// Terraformation. Niveaux de la mer : les deux rivages anciens proposés pour l'océan boréal de Mars
// (Deuteronilus, vers -3,76 km, puis Arabia, vers -2,09 km ; Carr et Head, 2003).
const STAGES = [
  [0.001, 'Mars aujourd’hui'], [0.2, 'Réchauffement : l’air s’épaissit'], [0.4, 'Dégel : mers d’Hellas et du nord'],
  [0.6, 'Océan boréal, lichens et toundra'], [0.85, 'Fleuves, prairies, premières forêts'], [2, 'Mars bleue'],
];
function setTerra(t) {
  shared.uTerra.value = t;
  shared.uWet.value = smooth(0.2, 1, t);
  shared.uSea.value = t < 0.2 ? -20 : t < 0.6 ? -8.3 + (-3.76 + 8.3) * smooth(0.2, 0.6, t) : -3.76 + (-2.09 + 3.76) * (t - 0.6) / 0.4;
  terrainRevision++;
  if (t > 0) loadWater();
  $('vTerra').textContent = STAGES.find(s => t < s[0])[1];
}
const sTerra = $('sTerra');
sTerra.addEventListener('input', () => setTerra(+sTerra.value / 100));
// Un navigateur peut rendre aux curseurs leur position d'avant le rechargement : on part de ce qu'ils affichent.
shared.uEx.value = +sEx.value; sun.ls = +sLs.value;
setTerra(+sTerra.value / 100);
let sunDrag = false;
sSun.addEventListener('input', () => { sun.lon = wrap180(hereLon() - (+sSun.value - 12) * 15); });
sSun.addEventListener('pointerdown', () => { sunDrag = true; });
addEventListener('pointerup', () => { sunDrag = false; });
$('bSpeed').addEventListener('click', () => { sun.speed = SPEEDS[(SPEEDS.findIndex(s => s[0] === sun.speed) + 1) % SPEEDS.length][0]; syncPanel(); });
for (const [id, k] of [['bSites', 'sites'], ['bRelief', 'relief']]) {
  const b = $(id);
  b.setAttribute('aria-pressed', names[k]);
  b.addEventListener('click', () => { names[k] = !names[k]; b.setAttribute('aria-pressed', names[k]); savePrefs(); });
}
const pivotNow = () => { anchor(); const v = tmpV.copy(AY).applyQuaternion(view.qGoal); return [latOf(v), lonOf(v)]; };
$('bGlobe').addEventListener('click', () => { const [la, lo] = pivotNow(); view.tiltGoal = 0; flyTo(la, lo, HOME.dist); });
$('bNorth').addEventListener('click', () => { const [la, lo] = pivotNow(); flyTo(la, lo, 0); if (view.onGround) view.tiltGoal = 0; });
$('bLook').addEventListener('click', e => { view.look = !view.look; e.currentTarget.setAttribute('aria-pressed', view.look); });
const panel = $('panel'), bPanel = $('bPanel');
let activeMenu = null;
const menuButtons = { settings: bPanel, tools: $('bTools'), land: $('bLand'), explore: $('bExplorer'),
  destination: $('bDestination'), camera: $('bCamera'), flight: $('bFlight') };
const menuTrigger = () => walk.on && ['tools','settings'].includes(activeMenu) ? $('bDestination') : menuButtons[activeMenu];
function closeMenus() {
  endFreeLook();
  stopSearch();
  activeMenu = null; tool = null;
  for (const id of ['panel', 'tools', 'atlas', 'cameraPanel', 'flightPanel']) $(id).hidden = true;
  for (const b of Object.values(menuButtons)) b.setAttribute('aria-expanded', 'false');
  for (const id of ['bPin', 'bRuler', 'bLand']) $(id).setAttribute('aria-pressed', 'false');
  canvas.classList.remove('pick');
  syncGround();
}
function openMenu(name) {
  landingFlight = null;
  closeMenus();
  activeMenu = name;
  menuButtons[name].setAttribute('aria-expanded', 'true');
  if (name === 'settings') panel.hidden = false;
  if (name === 'camera') $('cameraPanel').hidden = false;
  if (name === 'flight' && flyingJet()) { $('flightPanel').hidden = false; syncFlightControls(); }
  if (name === 'land' || name === 'tools') {
    tools.hidden = false;
    const landing = name === 'land';
    $('toolsTitle').textContent = landing ? 'Se poser' : 'Outils';
    $('toolGroup').hidden = landing; $('viewTools').hidden = landing || walk.on;
    $('meas').hidden = $('pinBox').hidden = true;
    $('tHint').hidden = !landing;
    if (landing) {
      $('tHint').textContent = 'Touchez un endroit sur Mars pour y rejoindre le quai.';
      tool = 'land'; canvas.classList.add('pick');
      $('bLand').setAttribute('aria-pressed', 'true');
    }
  }
  if (name === 'explore' || name === 'destination') showAtlas(name === 'explore' ? 'home' : 'destination');
  syncGround();
}
for (const [name, button] of Object.entries(menuButtons)) {
  button.onclick = () => { if (activeMenu === name) closeMenus(); else openMenu(name); };
}
$('groundTools').onclick = () => openMenu('tools');
$('groundSettings').onclick = () => openMenu('settings');
for (const b of document.querySelectorAll('[data-close]')) b.onclick = () => {
  const trigger = menuTrigger(); closeMenus(); trigger?.focus();
};

/* ───────────── Repères et mesure de distance ─────────────
   Distances le long du grand cercle, sur la sphère de rayon moyen de Mars (au niveau zéro, sans le relief).
   Repères et tracé sont dessinés sur un calque 2D, recalculés à chaque image : ils suivent le relief et son exagération. */

const PIN_KEY = 'satsky.mars.pins';
/** Distance en km le long de la surface, entre deux points (degrés). */
function gcKm(la1, lo1, la2, lo2) {
  const a = Math.sin((la2 - la1) * DEG / 2) ** 2 + Math.cos(la1 * DEG) * Math.cos(la2 * DEG) * Math.sin((lo2 - lo1) * DEG / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}
// Les repères des utilisateurs ne doivent jamais être perdus : ce qu'on ne sait pas lire (ou pas encore) est
// gardé tel quel et réécrit à l'identique ; les champs inconnus d'un repère aussi. Les coordonnées ne sont
// corrigées que pour l'affichage, jamais dans le stockage.
let pins = [], pinsKept = [], pinsReadable = true;
try {
  const raw = localStorage.getItem(PIN_KEY);
  const j = raw ? JSON.parse(raw) : [];
  if (Array.isArray(j)) for (const p of j) {
    const lat = p && typeof p === 'object' ? Number(p.lat) : NaN, lon = p && typeof p === 'object' ? Number(p.lon) : NaN;
    if (p && typeof p === 'object' && p.lat !== null && p.lon !== null && p.lat !== '' && p.lon !== '' && Number.isFinite(lat) && Number.isFinite(lon))
      pins.push({ raw: p, name: String(p.name || 'Repère'), lat: clamp(lat, -90, 90), lon: wrap180(lon), x: 0, y: 0, on: false });
    else pinsKept.push(p);
  } else pinsReadable = false;              // contenu inattendu : on n'écrira jamais par-dessus
} catch { pinsReadable = false; /* stockage indisponible ou illisible : rien n'est réécrit */ }
const savePins = () => {
  if (!pinsReadable) return;
  try {
    localStorage.setItem(PIN_KEY, JSON.stringify(pins.map(p => p.raw ? { ...p.raw, name: p.name } : { name: p.name, lat: p.lat, lon: p.lon }).concat(pinsKept)));
  } catch { /* stockage plein ou interdit : les repères restent affichés pour la visite */ }
};
const measure = [];                 // points de la mesure en cours : { lat, lon }
let tool = null;                    // null, 'pin', 'ruler' ou 'land'
const tools = $('tools'), bPin = $('bPin'), bRuler = $('bRuler'), pinList = $('pins');
const HINTS = {
  pin: 'Touchez le sol pour poser un repère. Touchez un repère pour le renommer.',
  ruler: 'Touchez deux points ou des repères pour mesurer la distance au sol.',
};
function setTool(t) {
  if (!t) { closeMenus(); return; }
  if (t === 'land' || t === 'rover') {
    openMenu('land');
    return;
  }
  openMenu('tools');
  tool = t;
  bPin.setAttribute('aria-pressed', t === 'pin'); bRuler.setAttribute('aria-pressed', t === 'ruler');
  $('viewTools').hidden = true;
  $('tHint').hidden = false; $('tHint').textContent = HINTS[t];
  $('meas').hidden = t !== 'ruler'; $('pinBox').hidden = t !== 'pin';
  canvas.classList.add('pick'); syncMeasure(); syncGround();
}
bPin.onclick = () => tool === 'pin' ? openMenu('tools') : setTool('pin');
bRuler.onclick = () => tool === 'ruler' ? openMenu('tools') : setTool('ruler');

// Au sol : « Repartir », le joystick (écrans tactiles), et le curseur du relief grisé (il est à ×1 jusqu'au départ).
const groundBar = $('groundBar'), joy = $('joy'), knob = joy.firstElementChild;
function syncGround() {
  groundBar.hidden = !walk.on || walk.trans?.kind === 'up' || !!quay?.active;
  $('dock').hidden = walk.on;
  $('bDestination').hidden = !!walk.trans;
  joy.hidden = !coarse || !walk.on || !!walk.trans || !!activeMenu || !!quay?.active;
  const ready = driving && !walk.trans;
  const airborne = ready && flyingJet();
  if (!airborne || activeMenu) releasePilotLock();
  clearFlightAim();
  canvas.classList.toggle('pilot', airborne && !activeMenu);
  syncPilotHint();
  $('flightCenter').hidden = !airborne || !!activeMenu || coarse;
  $('bCamera').hidden = !ready;
  $('bCruise').hidden = !ready || airborne;
  $('bFlight').hidden = $('flightCameraHelp').hidden = !airborne;
  $('driveHelp').hidden = airborne || onBarge();
  $('bargeHelp').hidden = !onBarge();
  if (!walk.on || walk.trans) $('guideLabel').hidden = $('guide').hidden = true;
  $('hSpeed').hidden = $('hSpeedLabel').hidden = !driving || !!walk.trans;
  $('bRoverView').hidden = !driving || !!walk.trans;
  joy.setAttribute('aria-label', airborne ? 'Piloter le jet' : driving ? 'Conduire' : 'Marcher');
  if (driving) $('bRoverView').textContent = activeVehicle.cockpit ? 'Vue extérieure' : 'Vue cockpit';
  sEx.disabled = walk.on;
  if (joy.hidden) { walk.joy.set(0, 0); knob.style.transform = ''; }
}
function syncFlightControls() {
  if (document.activeElement !== $('flightAltitude')) $('flightAltitude').value = Math.round(activeVehicle.targetAltitude);
  $('flightSpeed').value = Math.round(activeVehicle.targetKmh / 10) * 10;
  $('flightSpeedOut').textContent = Math.round(activeVehicle.targetKmh) + ' km/h';
}
$('flightAltitude').onchange = e => {
  if (!flyingJet()) return;
  if (Number.isFinite(e.target.valueAsNumber)) activeVehicle.setAltitude(e.target.valueAsNumber);
  e.target.value = Math.round(activeVehicle.targetAltitude);
};
$('flightSpeed').oninput = e => { if (flyingJet()) { activeVehicle.setSpeed(+e.target.value); syncFlightControls(); } };
let destination = null;
const destinationList = $('roverDestination'), navDir = new THREE.Vector3(), navRight = new THREE.Vector3();
function refreshDestinations() {
  if (destination && !destination.hd && !pins.includes(destination)) destination = null;
  destinationList.replaceChildren(new Option(pins.length ? 'Aucun' : 'Aucun repère enregistré',''),
    ...pins.map((p,i) => new Option(p.name,String(i))));
  destinationList.value = pins.includes(destination) ? String(pins.indexOf(destination)) : '';
  $('bEndGuide').hidden = !destination;
}
destinationList.onchange = () => {
  destination = destinationList.value === '' ? null : pins[Number(destinationList.value)];
  closeMenus(); canvas.focus();
};
$('stableHorizon').onchange = e => { if (activeVehicle) activeVehicle.stableHorizon=e.target.checked; };
$('bCruise').onclick = () => { activeVehicle.toggleCruise(); canvas.focus(); };
function updateGuidance() {
  $('guideLabel').hidden = $('guide').hidden = !destination;
  if (!destination) return;
  dirOf(destination.lat,destination.lon,navDir);
  const km = R*walk.up.angleTo(navDir);
  const angle = Math.atan2(navDir.dot(navRight.crossVectors(walk.fwd,walk.up)),navDir.dot(walk.fwd));
  $('guideArrow').hidden = km < .003;
  $('guideArrow').style.transform = 'rotate('+angle+'rad)';
  $('guideDistance').textContent = destination.name + ' · ' + (km < .003 ? 'Arrivé' :
    km < 1 ? Math.round(km*1000)+' m' : fmtKm(km));
}
pinList.addEventListener('change',refreshDestinations);
function switchRoverView() {
  activeVehicle.toggle();
  if (activeMenu === 'camera') closeMenus();
  syncGround(); canvas.focus();
}
$('bRoverView').addEventListener('click', switchRoverView);
$('bUp').addEventListener('click', leaveGround);
/* Explorer : seules les actions de l'utilisateur chargent l'index ou interrogent les photos. */
let catalogPromise, searchController, atlasPage, cardFrom, selectedSite, landingFlight;
let coverageTexture;
function stopSearch() {
  const previous = searchController; searchController = null; previous?.abort();
}
function atlasStatus(text) {
  $('atlasStatus').textContent = text; $('atlasStatus').hidden = !text;
}
function showAtlas(page) {
  stopSearch(); atlasStatus(''); atlasPage = page;
  $('atlas').hidden = false;
  $('atlasTitle').textContent = ({ home: 'Explorer', places: 'Les plus beaux sites', destination: 'Destination',
    card: walk.on ? 'Destination' : 'Site HD' })[page];
  for (const [viewName, id] of Object.entries({ home: 'atlasHome', places: 'atlasPlaces', card: 'atlasCard', destination: 'destinationBody' }))
    $(id).hidden = viewName !== page;
  if (page === 'destination') refreshDestinations();
}
function catalog() {
  catalogPromise ??= fetch('data/atlas/sites.json').then(r => {
    if (!r.ok) throw Error('Catalogue indisponible');
    return r.json();
  }).catch(err => { catalogPromise = null; throw err; });
  return catalogPromise;
}
async function browseSites() {
  showAtlas('places'); atlasStatus('Chargement des sites…');
  try {
    const sites = await catalog();
    if (activeMenu !== 'explore' || atlasPage !== 'places') return;
    $('atlasSites').replaceChildren(...sites.map(site => {
      const button = document.createElement('button'), img = document.createElement('img');
      const name = document.createElement('span'), small = document.createElement('small');
      button.className = 'place'; img.src = 'data/atlas/' + site.id + '.webp'; img.alt = '';
      small.textContent = site.id === 'jezero' ? 'Photo et relief détaillés' : 'Photo HiRISE';
      name.append(site.name, small); button.append(img, name);
      button.onclick = () => showSite(site, 'places'); return button;
    }));
    atlasStatus('');
  } catch {
    if (activeMenu === 'explore' && atlasPage === 'places') atlasStatus('Le catalogue est indisponible. Revenez dans Explorer pour réessayer.');
  }
}
function showSite(site, from) {
  showAtlas('card'); selectedSite = site; cardFrom = from;
  if (!walk.on) flyToSite(site, Math.min(view.distGoal, 160));
  $('siteName').textContent = site.name; $('siteDesc').textContent = site.description;
  $('sitePos').textContent = fmtPosFine(site.lat, site.lon);
  const localTerrain = ISLES.find(i => site.lon > i.lonW && site.lon < i.lonE && site.lat > i.latS && site.lat < i.latN);
  $('siteRelief').textContent = localTerrain ? 'Jezero · jusqu’à 1,6 m par point selon le lieu' : 'Carte globale · 200 m par point';
  const img = $('atlasPhoto'); img.hidden = false; img.onerror = () => { img.hidden = true; };
  img.src = site.id ? 'data/atlas/' + site.id + '.webp' : site.image;
  $('bFlySite').hidden = $('bJetSite').hidden = $('bLandSite').hidden = walk.on;
  $('bGuideSite').hidden = !walk.on;
}
const fmtPosFine = (lat, lon) => [ [lat,'N','S'], [lon,'E','O'] ].map(([v,p,n]) =>
  Math.abs(v).toLocaleString('fr-FR',{minimumFractionDigits:3, maximumFractionDigits:3}) + '° ' + (v >= 0 ? p : n)).join(', ');
async function searchNear(origin) {
  const page = walk.on ? 'destination' : 'home';
  showAtlas(page);
  const controller = new AbortController(); searchController = controller;
  const timer = setTimeout(() => {
    controller.abort();
    if (searchController === controller) atlasStatus('Le service photo tarde à répondre. Réessayez « HD la plus proche ».');
  }, 14000);
  atlasStatus('Recherche d’une bande HiRISE et vérification de la photo…');
  try {
    const { nearestHD, previewAt } = await import('./atlas.js');
    const point = await nearestHD(origin, controller.signal);
    if (searchController !== controller || controller.signal.aborted) return;
    const km = gcKm(origin.lat, origin.lon, point.lat, point.lon);
    const distance = km < 1 ? Math.round(km * 1000) + ' m' : fmtKm(km);
    showSite({ ...point, name: point.here ? 'Déjà en zone HD' : 'Zone HiRISE proche',
      description: point.here ? 'Le point choisi est couvert par une photo HiRISE.' : 'Photo vérifiée à ' + distance + ' du point de départ.',
      image: previewAt(point.lat, point.lon) }, page);
  } catch {
    if (controller === searchController) atlasStatus('Impossible de confirmer la photo. Réessayez « HD la plus proche ».');
  } finally { clearTimeout(timer); if (controller === searchController) searchController = null; }
}
async function setCoverage(on) {
  $('coverageToggle').checked = on;
  shared.uHD.value = false; $('coverageKey').hidden = $('coverageTip').hidden = true;
  if (!on) return;
  try {
    coverageTexture ??= loadBitmap('data/atlas/coverage.png').then(bmp => {
      const tex = new THREE.Texture(bmp); tex.flipY = false; tex.needsUpdate = true;
      tex.onUpdate = () => { bmp.close(); tex.onUpdate = null; };
      return tex;
    }).catch(err => { coverageTexture = null; throw err; });
    const tex = await coverageTexture;
    if (!$('coverageToggle').checked || walk.on) return;
    shared.tHD.value = tex; shared.uHD.value = true;
    $('coverageKey').hidden = $('coverageTip').hidden = false;
  } catch {
    if ($('coverageToggle').checked) { $('coverageToggle').checked = false; atlasStatus('Carte indisponible. Réessayez pour afficher les zones HD.'); }
  }
}
$('coverageToggle').onchange = e => setCoverage(e.target.checked);
$('bBrowse').onclick = browseSites;
for (const b of document.querySelectorAll('[data-near]')) b.onclick = () =>
  searchNear(walk.on ? { lat: latOf(walk.up), lon: lonOf(walk.up) } : { lat: view.lat, lon: view.lon });
for (const b of document.querySelectorAll('[data-back]')) b.onclick = () => {
  if (atlasPage === 'card' && cardFrom === 'places') browseSites();
  else showAtlas(walk.on ? 'destination' : 'home');
};
function flyToSite(site, distance) {
  flyTo(site.lat, site.lon, distance);
  view.snap.atlas = true;
}
$('bFlySite').onclick = () => {
  const site = selectedSite; closeMenus(); setCoverage(false);
  flyToSite(site, .6); canvas.focus();
};
$('bLandSite').onclick = () => departFromSite(selectedSite,'quay');
$('bGroundQuay').onclick = () => openQuay(latOf(walk.up),lonOf(walk.up));
function departFromSite(site, vehicle) {
  closeMenus(); setCoverage(false); flyToSite(site, .6);
  landingFlight = { site, vehicle, snap: view.snap }; canvas.focus();
}
$('bJetSite').onclick = () => departFromSite(selectedSite, 'jet');
$('bGuideSite').onclick = () => {
  destination = { ...selectedSite, name: 'Zone HD', hd: true };
  closeMenus(); updateGuidance(); canvas.focus();
};
$('bEndGuide').onclick = () => {
  destination = null; refreshDestinations(); closeMenus(); updateGuidance(); canvas.focus();
};

let joyId = null;
function joyMove(e) {
  const r = joy.getBoundingClientRect(), rad = r.width / 2;
  let x = (e.clientX - r.left - rad) / rad, y = (e.clientY - r.top - rad) / rad;
  const l = Math.hypot(x, y);
  if (l > 1) { x /= l; y /= l; }
  walk.joy.set(x, -y);
  knob.style.transform = `translate(${(x * rad * 0.6).toFixed(1)}px,${(y * rad * 0.6).toFixed(1)}px)`;
}
function joyEnd(e) {
  if (e.pointerId !== joyId) return;
  joyId = null; walk.joy.set(0, 0); knob.style.transform = '';
}
joy.addEventListener('pointerdown', e => { joyId = e.pointerId; joy.setPointerCapture(e.pointerId); joyMove(e); });
joy.addEventListener('pointermove', e => { if (e.pointerId === joyId) joyMove(e); });
joy.addEventListener('pointerup', joyEnd);
joy.addEventListener('pointercancel', joyEnd);
$('bUndo').addEventListener('click', () => { measure.pop(); syncMeasure(); });
$('bClear').addEventListener('click', () => { measure.length = 0; syncMeasure(); });

const fmtAlt = h => (h >= 0 ? '+' : '−') + fmtKm(Math.abs(h));
function renderPins() {
  pinList.replaceChildren(...pins.map(p => {
    const li = document.createElement('li'), name = document.createElement('input'), info = document.createElement('small');
    name.value = p.name; name.maxLength = 60; name.setAttribute('aria-label', 'Nom du repère');
    name.addEventListener('input', () => { p.name = name.value; savePins(); });
    name.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === 'Escape') name.blur(); });
    const go = document.createElement('button'), del = document.createElement('button');
    go.className = del.className = 'b'; go.textContent = 'Aller'; del.textContent = '×';
    del.setAttribute('aria-label', 'Supprimer ' + p.name); del.title = 'Supprimer';
    go.addEventListener('click', () => goPin(p));
    del.addEventListener('click', () => { pins.splice(pins.indexOf(p), 1); savePins(); renderPins(); });
    info.textContent = fmtPos(p.lat, p.lon) + (low ? ' · altitude ' + fmtAlt(heightAt(p.lat, p.lon)) : '');
    p.input = name;
    li.append(name, go, del, info);
    return li;
  }));
  $('pinsEmpty').hidden = pins.length > 0; refreshDestinations();
}
function addPin(lat, lon) {
  const n = pins.reduce((m, p) => Math.max(m, +(/^Repère (\d+)$/.exec(p.name) || [0, 0])[1]), 0) + 1;
  const p = { name: 'Repère ' + n, lat, lon: wrap180(lon), x: 0, y: 0, on: false };
  pins.push(p); savePins(); renderPins();
  return p;
}
function goPin(p) { flyTo(p.lat, p.lon, Math.min(view.distGoal, 250)); }
function pinAt(x, y) {
  let best = null, bd = 16;
  for (const p of pins) if (p.on) { const d = Math.hypot(x - p.x, y - p.y); if (d < bd) { bd = d; best = p; } }
  return best;
}
/** Le point du sol sous un pixel de l'écran, ou null s'il n'y a que du ciel. */
function groundAt(cx, cy) {
  // Pendant le zoom d’ouverture, le globe est encore à plus de 20 000 km.
  const d = rayAt(cx, cy, new THREE.Vector3()), t = castTerrain(camera.position, d, camera.position.length() + R);
  if (t === null) return null;
  const v = d.multiplyScalar(t).add(camera.position);
  return { lat: latOf(v), lon: lonOf(v) };
}
function toolTap(x, y, cx, cy) {
  const pin = pinAt(x, y);
  if (tool === 'pin') {
    if (pin) { pin.input.focus(); pin.input.select(); return; }
    const g = groundAt(cx, cy);
    if (g) addPin(g.lat, g.lon);
  } else if (tool === 'land' || tool === 'rover') {
    const g = groundAt(cx, cy);
    if (g) openQuay(g.lat, g.lon);
  } else {
    const g = pin ? { lat: pin.lat, lon: pin.lon } : groundAt(cx, cy);
    if (g) { measure.push(g); syncMeasure(); }
  }
}
function measureKm() {
  let km = 0;
  for (let i = 1; i < measure.length; i++) km += gcKm(measure[i - 1].lat, measure[i - 1].lon, measure[i].lat, measure[i].lon);
  return km;
}
function syncMeasure() {
  const n = measure.length;
  $('mDist').textContent = n > 1 ? fmtKm(measureKm()) : n ? 'touchez un 2ᵉ point' : '–';
  $('mLeg').textContent = n > 2 ? fmtKm(gcKm(measure[n - 2].lat, measure[n - 2].lon, measure[n - 1].lat, measure[n - 1].lon)) : '–';
  const a = measure[0], b = measure[n - 1];
  $('mRise').textContent = n > 1 ? fmtAlt(heightAt(b.lat, b.lon) - heightAt(a.lat, a.lon)) : '–';
  $('bUndo').disabled = $('bClear').disabled = !n;
}
renderPins(); syncMeasure();

// Calque 2D : projection d'un point du sol, masqué derrière l'horizon ou derrière la caméra.
const ov = $('ov'), octx = ov.getContext('2d');
const oP = new THREE.Vector3(), oV = new THREE.Vector3(), oA = new THREE.Vector3(), oB = new THREE.Vector3();
let ovDirty = false;
/** Le point P est-il en vue ? De haut : devant son horizon (la caméra au-dessus de son plan tangent).
    Au sol : la ligne de visée ne passe pas sous le plus bas des deux, à 2 m près (un repère en montée reste visible). */
function inSight(P) {
  if (!walk.on) return P.dot(oV.copy(camera.position).sub(P)) > 0;
  const C = camera.position, d = oV.copy(P).sub(C), l2 = d.lengthSq();
  const t = l2 > 0 ? clamp(-C.dot(d) / l2, 0, 1) : 0;
  return oV.multiplyScalar(t).add(C).length() >= Math.min(C.length(), P.length()) - 0.002;
}
function project(lat, lon, w, h, out) {
  dirOf(lat, lon, oP).multiplyScalar(groundR(lat, lon));
  if (!inSight(oP)) return false;
  oV.copy(oP).applyMatrix4(camera.matrixWorldInverse);
  if (oV.z > -camera.near) return false;
  oV.applyMatrix4(camera.projectionMatrix);
  out[0] = (oV.x + 1) / 2 * w; out[1] = (1 - oV.y) / 2 * h;
  return true;
}
const sp = [0, 0];
function drawOverlay(w, h) {
  const dpr = renderer.getPixelRatio();
  if (ov.width !== Math.round(w * dpr) || ov.height !== Math.round(h * dpr)) { ov.width = Math.round(w * dpr); ov.height = Math.round(h * dpr); }
  const site = activeMenu === 'explore' && atlasPage === 'card' ? selectedSite : null;
  if (!pins.length && !measure.length && !site) {
    if (ovDirty) { octx.clearRect(0, 0, ov.width, ov.height); ovDirty = false; }
    for (const p of pins) p.on = false;
    return;
  }
  ovDirty = true;
  const c = octx;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, w, h);
  c.lineJoin = c.lineCap = 'round';
  c.font = '600 12px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif';
  c.textBaseline = 'middle';
  if (site && project(site.lat, site.lon, w, h, sp)) {
    c.beginPath(); c.arc(sp[0], sp[1], 7, 0, 2 * Math.PI);
    c.strokeStyle = '#091219'; c.lineWidth = 4; c.stroke();
    c.strokeStyle = '#82f5de'; c.lineWidth = 2; c.stroke();
    tag(c, site.name, sp[0] + 12, sp[1] - 14, '#82f5de');
  }
  // Tracé de la mesure : chaque tronçon suit le grand cercle, échantillonné assez finement pour épouser le relief vu de près.
  if (measure.length) {
    const step = clamp(camAgl * 0.08, 0.5, 40), path = [];
    let open = false;
    for (let i = 1; i < measure.length; i++) {
      const a = measure[i - 1], b = measure[i];
      dirOf(a.lat, a.lon, oA); dirOf(b.lat, b.lon, oB);
      const th = Math.acos(clamp(oA.dot(oB), -1, 1)), st = Math.sin(th);
      const n = st < 1e-9 ? 1 : clamp(Math.ceil(th * R / step), 1, 800);
      for (let k = i === 1 ? 0 : 1; k <= n; k++) {
        const t = k / n;
        if (st < 1e-9) oP.copy(t < 0.5 ? oA : oB);
        else oP.copy(oA).multiplyScalar(Math.sin((1 - t) * th) / st).addScaledVector(oB, Math.sin(t * th) / st);
        const vis = project(latOf(oP), lonOf(oP), w, h, sp);
        if (vis) path.push(open ? 'L' : 'M', sp[0], sp[1]);
        open = vis;
      }
    }
    const line = new Path2D();
    for (let i = 0; i < path.length; i += 3) path[i] === 'M' ? line.moveTo(path[i + 1], path[i + 2]) : line.lineTo(path[i + 1], path[i + 2]);
    c.strokeStyle = 'rgba(0,0,0,.55)'; c.lineWidth = 5; c.stroke(line);
    c.strokeStyle = '#ffcf5c'; c.lineWidth = 2.5; c.stroke(line);
    measure.forEach((m, i) => {
      if (!project(m.lat, m.lon, w, h, sp)) return;
      c.beginPath(); c.arc(sp[0], sp[1], 4.5, 0, 2 * Math.PI);
      c.fillStyle = '#ffcf5c'; c.fill(); c.strokeStyle = '#05070f'; c.lineWidth = 1.5; c.stroke();
      if (i === measure.length - 1 && i > 0) tag(c, fmtKm(measureKm()), sp[0] + 11, sp[1] + 18, '#ffcf5c');      // sous le point : le nom d'un repère est à sa hauteur
    });
  }
  for (const p of pins) {
    p.on = project(p.lat, p.lon, w, h, sp);
    if (!p.on) continue;
    p.x = sp[0]; p.y = sp[1];
    c.beginPath(); c.arc(p.x, p.y, 6, 0, 2 * Math.PI);
    c.fillStyle = '#ff8f70'; c.fill(); c.strokeStyle = '#fff'; c.lineWidth = 2; c.stroke();
    if (p.name) tag(c, p.name, p.x + 11, p.y, '#ff8f70');
  }
}
function tag(c, text, x, y, color) {
  c.lineWidth = 3.5; c.strokeStyle = 'rgba(0,0,0,.8)'; c.strokeText(text, x, y);
  c.fillStyle = color; c.fillText(text, x, y);
}

const flightSight = $('flightCenter'), aimRing = $('flightAim'), pathMark = $('flightPath');
const sightPoint = new THREE.Vector3();
function placeFlightMark(element, direction) {
  sightPoint.copy(direction).transformDirection(camera.matrixWorldInverse);
  element.hidden = sightPoint.z >= 0;
  if (element.hidden) return;
  sightPoint.applyMatrix4(camera.projectionMatrix);
  element.style.left = (sightPoint.x+1)*cssW*.5+'px';
  element.style.top = (1-sightPoint.y)*cssH*.5+'px';
}
function updateFlightSight() {
  if (flightSight.hidden) return;
  const { aim, flightPath } = activeVehicle;
  placeFlightMark(aimRing,aim.lengthSq() ? aim : flightPath);
  placeFlightMark(pathMark,flightPath);
}

let hudT = 0;
function updateHud(now) {
  if (now - hudT < 150) return;
  hudT = now;
  if (walk.on && !walk.trans) updateGuidance();
  if (driving && !walk.trans) {
    $('hSpeed').textContent = Math.round(Math.abs(activeVehicle.speed)*3.6) + ' km/h';
    if (flyingJet()) {
      activeVehicle.refreshInstruments();
      if (activeMenu === 'flight') syncFlightControls();
    } else {
      $('bCruise').setAttribute('aria-pressed',!!activeVehicle.cruise);
      $('bCruise').disabled = !activeVehicle.cruise && activeVehicle.speed < .3;
    }
  }
  const airborne = airborneVehicle() && !walk.trans;
  const agl = airborne ? activeVehicle.clearance : camAgl;
  $('hAlt').textContent = fmtKm((airborne ? walk.eye : camDist) - R);
  $('hAgl').textContent = Math.abs(agl) < 1 ? (Math.abs(agl) < .01 ? nf1 : nf).format(agl * 1000) + ' m' : fmtKm(agl);
  $('hPos').textContent = airborne ? fmtPos(latOf(walk.up), lonOf(walk.up)) : fmtPos(camLat, camLon);
  const lh = localHour();
  $('hTime').textContent = $('vSun').textContent = fmtHour(lh);
  if (!sunDrag) sSun.value = lh;
  if (measure.length > 1) syncMeasure();      // le dénivelé s'affine quand des altitudes plus fines arrivent
}

/* ───────────── Boucle ───────────── */

let cssW = 0, cssH = 0;
function resize() {
  const w = canvas.clientWidth, h = canvas.clientHeight, dpr = Math.min(devicePixelRatio || 1, 2);
  if (w === cssW && h === cssH && dpr === renderer.getPixelRatio()) return;
  cssW = w; cssH = h;
  renderer.setPixelRatio(dpr);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  stars.material.uniforms.uDpr.value = dpr;
}
const setClip = (n, f) => { camera.near = n; camera.far = f; camera.updateProjectionMatrix(); };
const clipDirection = new THREE.Vector3();
/** Ciel, puis terrain. Au sol, le terrain est dessiné en deux tranches de profondeur, le lointain d'abord :
    chacune a sa propre précision (0,16 m au bout de la tranche proche, une trentaine de mètres à 700 km). */
function renderFrame() {
  const near = camera.near, far = camera.far, S = near * 3000;
  renderer.clear();
  setClip(near, skyFar); renderer.render(sky, camera);
  renderer.clearDepth();
  if (walk.on && far > S * 1.5) {
    // Une jupe profonde rend la sphère d'une petite tuile très large. Tester le volume
    // du terrain dessiné évite de soumettre les mêmes triangles aux deux passes au sol.
    camera.getWorldDirection(clipDirection);
    const eyeDepth = camera.position.dot(clipDirection);
    for (const n of shown) {
      const depth = n.boundCenter.dot(clipDirection) - eyeDepth, extent = n.extentAlong(clipDirection);
      const visible = n.inDrawFrustum();
      n.mesh.visible = visible && depth + extent >= S;
      n.nearPass = visible && depth - extent <= S * 1.01;
    }
    setClip(S, far); renderer.render(scene, camera);
    renderer.clearDepth();
    for (const n of shown) n.mesh.visible = n.nearPass;
    setClip(near, S * 1.01); renderer.render(scene, camera);
  } else { setClip(near, far); renderer.render(scene, camera); }
  setClip(near, far);
}
let lastT = 0, running = false;
const stats = { tiles: 0, fps: 0 };
let simT = 0;                          // temps de la page (s) : chaque image compte au plus 0,1 s
function tick(now) {
  if (!running) return;
  requestAnimationFrame(tick);
  const dt = Math.min((now - lastT) / 1000, 0.1) || 0.016; lastT = now; frame++; simT += dt;
  resize();
  updateCamera(dt);
  updateFlightSight();
  shared.uTime.value = now / 1000;
  selectTiles();
  renderFrame();
  if(quay?.active) quay.labels(cssW,cssH);
  else { updateLabels(cssW, cssH); drawOverlay(cssW, cssH); }
  updateHud(now);
  stats.tiles = shown.length; stats.fps += (1 / dt - stats.fps) * 0.05;
}

async function start() {
  const bar = document.querySelector('#bar i');
  let done = 0; const step = () => { bar.style.width = (++done / 4 * 100) + '%'; };
  const lowP = loadBitmap(DATA + 'h/low.webp').then(bmp => {
    const px = pixelsOf(bmp); low = new Float32Array(1441 * 721);
    for (let i = 0; i < low.length; i++) low[i] = (px[i * 4] * 256 + px[i * 4 + 1] - 10000) / 1000;
    step();
  });
  const idxP = fetch(DATA + 'h/index.json').then(r => r.json()).then(j => { hiRanges = j; step(); });
  await Promise.all([lowP, idxP, ...roots.map(r => r.request().then(step))]);
  for (const r of roots) r.build();
  if (roots.some(r => r.state !== READY)) throw new Error('tuiles de base manquantes');
  syncPanel(); renderPins();
  running = true; lastT = performance.now();
  requestAnimationFrame(tick);
  $('load').classList.add('done');
}
start().catch(err => {
  console.error(err);
  $('loadMsg').textContent = 'Impossible de charger Mars. Vérifie la connexion puis recharge la page.';
});
canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); $('loadMsg').textContent = 'L’affichage 3D s’est interrompu. Recharge la page.'; $('load').classList.remove('done'); running = false; });

// Pour les tests et la console.
function probe() {                   // couleur au centre de l'image, juste après un rendu
  renderFrame();
  const gl = renderer.getContext(), px = new Uint8Array(4);
  gl.readPixels(gl.drawingBufferWidth >> 1, gl.drawingBufferHeight >> 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  return [...px];
}
function tileUnder() {                 // la tuile dessinée sous la caméra : niveau, relief fin, images
  const n = shownNode(camLat, camLon), u = n && n.mesh.material.uniforms;
  return n && { l: n.l, fine: n.fineRef ? n.fineRef.L : null, ctx: u.uK.value, hirise: u.uI.value };
}
const onScreen = (lat, lon) => project(lat, lon, innerWidth, innerHeight, [0, 0]);   // le point serait-il dessiné ?
window.mars = { walk, land, leaveGround, walkLook, walkTo, tileUnder, groundR, onScreen, probe, fine: fineStat, pins, measure, gcKm, setTool, get tool() { return tool; }, setTerra, anchor, lookAround, keys, get alt() { return camDist - R; }, levels: () => shown.reduce((a, n) => (a[n.l] = (a[n.l] || 0) + 1, a), {}), view, sun, stats, heightAt, sampleLow, flyTo, shared, camera, get agl() { return camAgl; }, get clock() { return simT; }, get ready() { return running; } };
