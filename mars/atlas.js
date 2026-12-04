// Grille de la mosaïque HiRISE d'Esri, origine nord-ouest, longitudes est.
const base = 'https://astro.arcgis.com/arcgis/rest/services/OnMars/HiRISE/MapServer/tile';
const deg = Math.PI / 180;
const wrap = (v, n) => ((v % n) + n) % n;
const clamp = (v, max) => Math.max(0, Math.min(max, v));

function tileAt(lat, lon, level) {
  const scale = 2 ** level / 180;
  const u = wrap(lon + 180, 360) * scale, v = clamp((90 - lat) * scale, 2 ** level - 1e-10);
  return { x: Math.floor(u), y: Math.floor(v), px: Math.floor(u % 1 * 512), py: Math.floor(v % 1 * 512) };
}

function distanceKey(lat, lon, origin) {
  return Math.sin((lat - origin.lat) * deg / 2) ** 2 +
    Math.cos(lat * deg) * Math.cos(origin.lat * deg) * Math.sin((lon - origin.lon) * deg / 2) ** 2;
}

let rowsPromise;
async function loadRows() {
  const response = await fetch('data/atlas/rows.bin');
  if (!response.ok) throw Error('Carte HD indisponible');
  const data = new Uint16Array(await response.arrayBuffer());
  const [width, height] = data, rows = [];
  let pos = 2;
  for (let y = 0; y < height; y++) {
    const n = data[pos++] * 2;
    rows.push(data.subarray(pos, pos + n)); pos += n;
  }
  if (width !== height * 2 || !height || pos !== data.length) throw Error('Carte HD illisible');
  return { width, height, rows };
}

// Parcours par latitude autour du point. La distance au parallèle borne toutes
// les cases de la rangée, même près des pôles et du méridien de changement de date.
function nearbyTiles({ width, height, rows }, origin) {
  const step = 180 / height, centerY = clamp(Math.floor((90 - origin.lat) / step), height - 1);
  const centerX = wrap(origin.lon + 180, 360) / step - 0.5;
  const best = [];
  function consider(x, lat) {
    const lon = -180 + (x + .5) * step;
    const d = distanceKey(lat, lon, origin);
    if (best.length === 4 && d >= best[3].d) return;
    const t = tileAt(lat, lon, 8);
    const same = best.findIndex(b => b.x === t.x && b.y === t.y);
    if (same >= 0) {
      if (best[same].d <= d) return;
      best.splice(same, 1);
    }
    best.push({ ...t, d }); best.sort((a, b) => a.d - b.d);
    if (best.length > 4) best.pop();
  }
  for (let r = 0; r < height; r++) {
    let visited = false;
    for (const y of r ? [centerY - r, centerY + r] : [centerY]) {
      if (y < 0 || y >= height) continue;
      const lat = 90 - (y + .5) * step;
      if (best.length === 4 && Math.sin((lat - origin.lat) * deg / 2) ** 2 > best[3].d) continue;
      visited = true;
      const row = rows[y];
      for (let i = 0; i < row.length; i += 2) {
        const a = row[i], b = row[i + 1];
        consider(a, lat);
        if (b !== a) consider(b, lat);
        if (centerX > a && centerX < b) consider(Math.round(centerX), lat);
      }
    }
    if (!visited) break;
  }
  return best;
}

async function photo(level, tile, signal) {
  const url = base + '/' + level + '/' + tile.y + '/' + tile.x;
  let response;
  try {
    response = await fetch(url, { signal });
  } catch (error) {
    // Une tuile absente peut revenir sans en-tête CORS. Essayer les bandes voisines,
    // puis signaler l'échec si aucune photo ne peut être confirmée.
    if (signal.aborted) throw error;
    return null;
  }
  if (response.status === 404) return null;
  if (!response.ok) throw Error('Photos HiRISE indisponibles');
  const bmp = await createImageBitmap(await response.blob());
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0); bmp.close();
  return ctx;
}

async function verifyPoint(lat, lon, signal) {
  for (const level of [12, 15]) {
    const tile = tileAt(lat, lon, level), image = await photo(level, tile, signal);
    if (!image) return false;
    const data = image.getImageData(clamp(tile.px - 1, 509), clamp(tile.py - 1, 509), 3, 3).data;
    for (let i = 0; i < data.length; i += 4) if (data[i] < 12 || !data[i + 3]) return false;
  }
  return true;
}

async function closestInTile(tile, origin, signal) {
  const ctx = await photo(8, tile, signal);
  if (!ctx) return null;
  const data = ctx.getImageData(0, 0, 512, 512).data;
  const step = 180 / (256 * 512);
  const west = tile.x * 512 * step - 180, north = 90 - tile.y * 512 * step;
  // Factoriser la distance sphérique : 512 sinus de longitude par tuile suffisent.
  const lonTerm = Float64Array.from({ length: 512 }, (_, x) =>
    Math.sin((west + (x + .5) * step - origin.lon) * deg / 2) ** 2);
  let best = null;
  for (let y = 2; y < 510; y++) {
    const lat = north - (y + .5) * step;
    const latTerm = Math.sin((lat - origin.lat) * deg / 2) ** 2;
    if (best && latTerm > best.d) continue;
    const scale = Math.cos(lat * deg) * Math.cos(origin.lat * deg);
    for (let x = 2; x < 510; x++) {
      const d = latTerm + scale * lonTerm[x];
      if (best && d >= best.d) continue;
      const p = (y * 512 + x) * 4;
      // Deux pixels de marge protègent des bords noirs de la mosaïque.
      if (data[p] < 24 || data[p - 8] < 24 || data[p + 8] < 24 ||
          data[p - 4096] < 24 || data[p + 4096] < 24) continue;
      best = { lat, lon: west + (x + .5) * step, d };
    }
  }
  return best;
}

export async function nearestHD(origin, signal) {
  rowsPromise ??= loadRows().catch(e => { rowsPromise = null; throw e; });
  const tiles = nearbyTiles(await rowsPromise, origin);
  if (signal.aborted) throw new DOMException('Recherche interrompue', 'AbortError');
  const here = tileAt(origin.lat, origin.lon, 8);
  if (tiles.some(t => t.x === here.x && t.y === here.y) && await verifyPoint(origin.lat, origin.lon, signal))
    return { ...origin, here: true };
  const points = (await Promise.all(tiles.map(t => closestInTile(t, origin, signal)))).filter(Boolean);
  for (const p of points.sort((a,b) => a.d - b.d)) {
    if (await verifyPoint(p.lat, p.lon, signal)) return p;
  }
  throw Error('Aucun point confirmé dans les bandes voisines');
}

export function previewAt(lat, lon) {
  const tile = tileAt(lat, lon, 13);
  return base + '/13/' + tile.y + '/' + tile.x;
}
