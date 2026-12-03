#!/usr/bin/env python3
"""Îlot de relief très fin : prolonge, sur une petite zone, la pyramide de relief de Mars (build-mars-relief.py)
au-delà du niveau 8, jusqu'au niveau 15 (1,6 m par point), à partir d'un modèle de terrain HiRISE à 1 m.

Source pour Jezero (1,8 Go, domaine public, USGS Astrogeology, site d'atterrissage de Mars 2020) :
  https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic/mars2020_trn/HiRISE/
      JEZ_hirise_soc_006_DTM_MOLAtopography_DeltaGeoid_1m_Eqc_latTs0_lon0_blend40.tif
  21400 x 21488 flottants 32 bits petit-boutistes (mètres au-dessus de l'aréoïde MOLA, comme le relief à 200 m),
  données brutes à partir de l'octet 172609 (^IMAGE = 172610 compté depuis 1), équirectangulaire, sphère de
  3396,19 km, 59274,6975 points par degré, coin nord-ouest 77,22293307697142° E, 18,669315006877746° N.
  Hors du terrain mesuré : -3,4e38.

Usage : python3 scripts/build-mars-island.py SOURCE.tif PAQUET_NIVEAU3.bin SORTIE.bin
  PAQUET_NIVEAU3.bin : le paquet r11_3.bin fabriqué par build-mars-relief.py (la case qui contient Jezero).

Chaque tuile des niveaux 9 à 15 est, comme aux niveaux 4 à 8, l'écart avec sa tuile parente agrandie telle que le
navigateur la reconstruit. Le niveau 9 part donc des tuiles de niveau 8 du paquet. Hors du terrain HiRISE, l'écart
est nul ; sur ses 400 derniers mètres, le terrain HiRISE se fond progressivement dans le relief à 200 m.
Pas de l'écart en centimètres (et non en mètres) : à 1,6 m par point, un pas d'un mètre ferait des marches.
Seules les tuiles qui touchent le terrain HiRISE sont fabriquées.

Paquet : 'MRI1', nombre de tuiles (u32), niveau mini (u8), niveau maxi (u8), réserve (u16), puis par tuile :
niveau (u8), réserve (u8), pas en centimètres (u16), x (u32), y (u32), début (u32), longueur (u32).
"""
import importlib.util
import io
import os
import struct
import sys
import time
import numpy as np
from PIL import Image

spec = importlib.util.spec_from_file_location('relief', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'build-mars-relief.py'))
relief = importlib.util.module_from_spec(spec)
spec.loader.exec_module(relief)
T, M, N, upsample, dec_rgb = relief.T, relief.M, relief.N, relief.upsample, relief.dec_rgb
QUALITY = relief.QUALITY

DTM_W, DTM_H, DTM_OFF = 21400, 21488, 172609
DTM_PPD, DTM_LON0, DTM_LAT0 = 59274.69752330622, 77.22293307697142, 18.669315006877746
LA, LB = 9, 15                  # niveaux de l'îlot
FEATHER = 400.0                 # mètres de fondu au bord du terrain HiRISE
MAX_ERR = 0.5                   # écart (m) au-delà duquel une tuile passe sans perte


def read_pack(path):
    """Tuiles de niveau 3 à 8 reconstruites comme le navigateur : {(L, x, y): altitudes}."""
    data = open(path, 'rb').read()
    count = struct.unpack_from('<I', data, 4)[0]
    rx, ry = map(int, os.path.basename(path)[1:-4].split('_'))
    out, i = {}, 0
    for L in range(relief.L0, relief.L1 + 1):
        k = 2 ** (L - relief.L0)
        for ly in range(k):
            for lx in range(k):
                off, n, step, _ = struct.unpack_from('<IIHH', data, 8 + 12 * i)
                px = dec_rgb(data[off:off + n]).astype(np.float32)
                x, y = rx * k + lx, ry * k + ly
                if L == relief.L0:
                    h = px[..., 0] * 256 + px[..., 1] - relief.H_OFFSET
                else:
                    h = upsample(out[(L - 1, x >> 1, y >> 1)], x & 1, y & 1) + (px[..., 0] - 128) * step
                out[(L, x, y)] = h
                i += 1
    assert i == count
    return out


def min3(a):
    b = a.copy()
    b[1:] = np.minimum(b[1:], a[:-1]); b[:-1] = np.minimum(b[:-1], a[1:])
    c = b.copy()
    c[:, 1:] = np.minimum(c[:, 1:], b[:, :-1]); c[:, :-1] = np.minimum(c[:, :-1], b[:, 1:])
    return c


def island_grid(path):
    """Au niveau 15, sur une fenêtre alignée sur les tuiles de niveau 9 : altitude * poids et poids du terrain HiRISE."""
    dtm = np.memmap(path, dtype='<f4', mode='r', offset=DTM_OFF, shape=(DTM_H, DTM_W))
    p = 180 / 2 ** LB / T                     # degrés par point au niveau 15
    al = 2 ** (LB - LA)
    lon1, lat1 = DTM_LON0 + DTM_W / DTM_PPD, DTM_LAT0 - DTM_H / DTM_PPD
    gx0 = int(np.floor(((DTM_LON0 + 180) / p - 2) / al)) * al
    gx1 = int(np.ceil(((lon1 + 180) / p + 2) / al)) * al
    gy0 = int(np.floor(((90 - DTM_LAT0) / p - 2) / al)) * al
    gy1 = int(np.ceil(((90 - lat1) / p + 2) / al)) * al
    nx, ny = gx1 - gx0, gy1 - gy0
    print(f'fenêtre niveau 15 : {nx} x {ny} points', flush=True)
    fx = ((-180 + (np.arange(gx0, gx1) + 0.5) * p) - DTM_LON0) * DTM_PPD - 0.5
    x0 = np.floor(fx).astype(np.int64); ux = (fx - x0).astype(np.float32)
    okx = (x0 >= 0) & (x0 + 1 < DTM_W)
    x0c = np.clip(x0, 0, DTM_W - 2)
    V = np.zeros((ny, nx), np.float32)
    ok = np.zeros((ny, nx), bool)
    for j0 in range(0, ny, 512):
        rows = np.arange(j0, min(j0 + 512, ny))
        fy = (DTM_LAT0 - (90 - (gy0 + rows + 0.5) * p)) * DTM_PPD - 0.5
        y0 = np.floor(fy).astype(np.int64); uy = (fy - y0).astype(np.float32)
        oky = (y0 >= 0) & (y0 + 1 < DTM_H)
        y0c = np.clip(y0, 0, DTM_H - 2)
        lo, hi = int(y0c.min()), int(y0c.max()) + 2
        band = np.array(dtm[lo:hi])
        good = band > -1e30
        band[~good] = 0
        a00, a01 = band[y0c - lo][:, x0c], band[y0c - lo][:, x0c + 1]
        a10, a11 = band[y0c + 1 - lo][:, x0c], band[y0c + 1 - lo][:, x0c + 1]
        g = good[y0c - lo][:, x0c] & good[y0c - lo][:, x0c + 1] & good[y0c + 1 - lo][:, x0c] & good[y0c + 1 - lo][:, x0c + 1]
        g &= oky[:, None] & okx[None, :]
        top = a00 * (1 - ux) + a01 * ux
        bot = a10 * (1 - ux) + a11 * ux
        V[rows] = top * (1 - uy[:, None]) + bot * uy[:, None]
        ok[rows] = g
    # Fondu : distance au bord du terrain mesuré, comptée sur une grille de 16 points (25 m).
    B = 16
    cv = ok.reshape(ny // B, B, nx // B, B).all(axis=(1, 3)).astype(np.float32)
    steps = int(round(FEATHER / (p * B * DEG_M)))
    acc, m = np.zeros_like(cv), cv
    for _ in range(steps):
        m = min3(m)
        acc += m
    t = acc / steps
    wc = t * t * (3 - 2 * t)
    # Retour au niveau 15 (bilinéaire, centres des blocs), puis seulement là où le terrain est mesuré.
    def up_axis(n):
        f = (np.arange(n * B) + 0.5) / B - 0.5
        i = np.clip(np.floor(f).astype(np.int64), 0, n - 2)
        return i, np.clip(f - i, 0, 1).astype(np.float32)
    iy, vy = up_axis(ny // B)
    ix, vx = up_axis(nx // B)
    W = np.empty((ny, nx), np.float32)
    for j0 in range(0, ny, 1024):
        sl = slice(j0, j0 + 1024)
        r0, r1, v = wc[iy[sl]], wc[iy[sl] + 1], vy[sl][:, None]
        W[sl] = (r0[:, ix] * (1 - vx) + r0[:, ix + 1] * vx) * (1 - v) + (r1[:, ix] * (1 - vx) + r1[:, ix + 1] * vx) * v
    W *= ok
    V *= W
    return gx0, gy0, V, W


DEG_M = 3396190 * np.pi / 180


def window(arr, g0x, g0y, x0, y0):
    """Bloc N x N de la grille (indices globaux x0, y0 au coin), zéros hors de la fenêtre."""
    out = np.zeros((N, N), np.float32)
    ny, nx = arr.shape
    ax0, ay0 = x0 - g0x, y0 - g0y
    sx0, sy0 = max(ax0, 0), max(ay0, 0)
    sx1, sy1 = min(ax0 + N, nx), min(ay0 + N, ny)
    if sx1 > sx0 and sy1 > sy0:
        out[sy0 - ay0:sy1 - ay0, sx0 - ax0:sx1 - ax0] = arr[sy0:sy1, sx0:sx1]
    return out


def enc_res_cm(target, up):
    r = target - up
    step = max(1, int(np.ceil(np.abs(r).max() * 100 / 120)))     # centimètres
    s = step / 100
    q = np.clip(np.round(r / s) + 128, 0, 255).astype(np.uint8)
    buf = io.BytesIO()
    Image.fromarray(q, 'L').convert('RGB').save(buf, 'WEBP', quality=QUALITY, method=6)
    data = buf.getvalue()
    got = dec_rgb(data)[..., 0].astype(np.float32)
    lossless = np.abs(got - q).max() * s > MAX_ERR
    if lossless:
        buf = io.BytesIO()
        Image.fromarray(q, 'L').convert('RGB').save(buf, 'WEBP', lossless=True, quality=100, method=4)
        data = buf.getvalue()
        got = dec_rgb(data)[..., 0].astype(np.float32)
    return data, step, up + (got - 128) * s, lossless


def main():
    src, pack, out = sys.argv[1:4]
    t0 = time.time()
    base = read_pack(pack)
    print(f'paquet de niveau 3 relu ({len(base)} tuiles), {time.time() - t0:.0f} s', flush=True)
    gx, gy, V, W = island_grid(src)
    print(f'terrain HiRISE échantillonné, {time.time() - t0:.0f} s', flush=True)
    grids = {LB: (V, W)}
    for L in range(LB - 1, LA - 1, -1):
        v, w = grids[L + 1]
        grids[L] = tuple((a[0::2, 0::2] + a[0::2, 1::2] + a[1::2, 0::2] + a[1::2, 1::2]) * 0.25 for a in (v, w))
    # Écart moyen HiRISE - relief à 200 m, pour contrôle (même référence d'altitude attendue).
    rec = {k[1:]: h for k, h in base.items() if k[0] == LA - 1}
    entries, blobs = [], []
    for L in range(LA, LB + 1):
        v, w = grids[L]
        d = LB - L
        g0x, g0y = gx >> d, gy >> d
        ny, nx = w.shape
        tx0, tx1 = g0x // T, (g0x + nx - 1) // T
        ty0, ty1 = g0y // T, (g0y + ny - 1) // T
        nrec, err, nll, diffs = {}, 0.0, 0, []
        for y in range(ty0, ty1 + 1):
            for x in range(tx0, tx1 + 1):
                x0, y0 = x * T - M, y * T - M
                ww = window(w, g0x, g0y, x0, y0)
                if ww[M:-M, M:-M].max() <= 0:
                    continue
                vv = window(v, g0x, g0y, x0, y0)
                up = upsample(rec[(x >> 1, y >> 1)], x & 1, y & 1)
                target = vv + (1 - ww) * up
                if L == LA:
                    full = ww > 0.999
                    if full.any():
                        diffs.append(float((vv[full] - up[full]).mean()))
                data, step, h, ll = enc_res_cm(target, up)
                nll += ll
                err = max(err, float(np.abs(h - target)[M:-M, M:-M].max()))
                nrec[(x, y)] = h
                entries.append((L, step, x, y, len(data)))
                blobs.append(data)
        rec = nrec
        extra = f', écart HiRISE - 200 m : {np.mean(diffs):+.1f} m' if diffs else ''
        print(f'niveau {L} : {len(nrec)} tuiles ({nll} sans perte), écart max {err:.2f} m{extra}, {time.time() - t0:.0f} s', flush=True)
    head = 12 + 20 * len(entries)
    with open(out, 'wb') as f:
        f.write(b'MRI1' + struct.pack('<IBBH', len(entries), LA, LB, 0))
        pos = head
        for (L, step, x, y, n) in entries:
            f.write(struct.pack('<BBHIIII', L, 0, step, x, y, pos, n))
            pos += n
        for b in blobs:
            f.write(b)
    print(f'{out} : {len(entries)} tuiles, {os.path.getsize(out) / 1e6:.1f} Mo, {time.time() - t0:.0f} s')


if __name__ == '__main__':
    main()
