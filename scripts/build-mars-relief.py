#!/usr/bin/env python3
"""Fabrique les paquets de relief fin de Mars (à héberger sur R2) à partir du relief MOLA-HRSC à 200 m.

Source (11,4 Go, à télécharger à part, domaine public, USGS Astrogeology) :
  https://planetarymaps.usgs.gov/mosaic/Mars/HRSC_MOLA_Blend/Mars_HRSC_MOLA_BlendDEM_Global_200mp_v2.tif
  ISIS3 « SimpleCylindrical », 106694 x 53347 entiers 16 bits petit-boutistes (mètres), données brutes à partir
  de l'octet 854272 (StartByte 854273 compté depuis 1), 296,3735 points par degré, longitude -180 à 180 vers l'est, latitude 90 à -90.

Usage : python3 scripts/build-mars-relief.py SOURCE.tif DOSSIER_SORTIE [x_y ...]
  sans liste de cases, les 128 cases de niveau 3 sont fabriquées.

Pyramide : même découpage que les autres tuiles (niveau L = 2^(L+1) x 2^L tuiles de 180/2^L degrés).
Chaque tuile fait T x T points (T = 208, la résolution native au niveau 8) plus une marge de 1 point tout autour :
210 x 210 points, centrés sur une grille régulière en degrés.
  niveau 3       : altitude exacte, (mètres + 10000) sur 16 bits, octet fort dans le rouge, faible dans le vert,
                   WebP sans perte.
  niveaux 4 à 8  : écart avec la tuile parente agrandie (bilinéaire), en pas de `step` mètres, décalé de 128,
                   WebP avec perte en niveaux de gris. Le parent utilisé est celui que le navigateur
                   reconstruira lui-même (décodé, pas l'original) : les erreurs ne s'accumulent pas.
Paquets : un fichier `r{x}_{y}.bin` par case de niveau 3, qui contient cette case et ses 4 + 16 + 64 + 256 + 1024
descendantes. En-tête : 'MRE1', nombre de tuiles (u32), puis par tuile : début (u32), longueur (u32),
pas en mètres (u16), réserve (u16). Ordre : niveau par niveau, et dans un niveau par ligne puis par colonne.
Le navigateur lit l'en-tête puis chaque tuile par une requête partielle (Range).
"""
import io
import os
import struct
import sys
import time
import numpy as np
from PIL import Image

SRC_W, SRC_H, SRC_OFF, SRC_PPD = 106694, 53347, 854272, 296.3735   # StartByte ISIS = 854273, compté depuis 1
T, M = 208, 1                 # points utiles par tuile, marge
N = T + 2 * M                 # 210
L0, L1 = 3, 8
H_OFFSET = 10000
QUALITY = int(os.environ.get('MARS_RELIEF_Q', '88'))


def source(path):
    return np.memmap(path, dtype='<i2', mode='r', offset=SRC_OFF, shape=(SRC_H, SRC_W))


def region_grid(src, rx, ry):
    """Altitudes (m, float32) de la case de niveau 3 (rx, ry) au niveau L1, avec la marge du niveau 3 :
    (T * 32 + 2 * 32) points de côté, interpolés (bilinéaire) dans la source."""
    k = 2 ** (L1 - L0)
    n = T * k + 2 * M * k
    size = 180 / 2 ** L1 / T                 # degrés par point au niveau L1
    lon0 = -180 + rx * 22.5 - M * k * size
    lat0 = 90 - ry * 22.5 + M * k * size
    lons = lon0 + (np.arange(n) + 0.5) * size
    lats = lat0 - (np.arange(n) + 0.5) * size
    # Position dans la source, en points (centres des pixels source en (i + 0,5) / ppd).
    fx = (lons + 180) * SRC_PPD - 0.5
    fy = (90 - lats) * SRC_PPD - 0.5
    x0 = np.floor(fx).astype(np.int64); ux = (fx - x0).astype(np.float32)
    y0 = np.floor(fy).astype(np.int64); uy = (fy - y0).astype(np.float32)
    # La longitude boucle ; la dernière colonne de la source (vers +180°) est presque vide (-32768) : on prend sa voisine.
    xs0, xs1 = np.minimum(x0 % SRC_W, SRC_W - 2), np.minimum((x0 + 1) % SRC_W, SRC_W - 2)
    ys0, ys1 = np.clip(y0, 0, SRC_H - 1), np.clip(y0 + 1, 0, SRC_H - 1)   # les pôles se prolongent
    # Lecture des seules colonnes utiles d'une bande de lignes (en 16 bits : quelques centaines de Mo au plus).
    lo, hi = int(min(ys0.min(), ys1.min())), int(max(ys0.max(), ys1.max())) + 1
    cols = np.unique(np.concatenate([xs0, xs1]))
    band = src[lo:hi][:, cols]
    cols0 = band[:, np.searchsorted(cols, xs0)].astype(np.float32)
    cols1 = band[:, np.searchsorted(cols, xs1)].astype(np.float32)
    del band
    a = cols0[ys0 - lo] * (1 - ux) + cols1[ys0 - lo] * ux
    b = cols0[ys1 - lo] * (1 - ux) + cols1[ys1 - lo] * ux
    return a * (1 - uy[:, None]) + b * uy[:, None]


def downsample(g):
    return (g[0::2, 0::2] + g[0::2, 1::2] + g[1::2, 0::2] + g[1::2, 1::2]) * 0.25


# Agrandissement d'un parent vers l'un de ses quatre enfants : le point k de l'enfant (marge comprise) tombe en
# (q * T + k) / 2 + 0,25 dans le tableau du parent (marge comprise). Le navigateur fait le même calcul.
def up_weights(q):
    f = (q * T + np.arange(N)) / 2 + 0.25
    i = np.floor(f).astype(np.int64)
    return i, (f - i).astype(np.float32)


UPW = [up_weights(0), up_weights(1)]


def upsample(parent, qx, qy):
    ix, ux = UPW[qx]
    iy, uy = UPW[qy]
    p0, p1 = parent[iy], parent[iy + 1]
    a = p0[:, ix] * (1 - ux) + p0[:, ix + 1] * ux
    b = p1[:, ix] * (1 - ux) + p1[:, ix + 1] * ux
    return a * (1 - uy[:, None]) + b * uy[:, None]


def enc_abs(h):
    v = np.clip(np.round(h + H_OFFSET), 0, 65535).astype(np.uint16)
    rgb = np.zeros((N, N, 3), np.uint8)
    rgb[..., 0] = v >> 8
    rgb[..., 1] = v & 255
    buf = io.BytesIO()
    Image.fromarray(rgb).save(buf, 'WEBP', lossless=True, quality=100, method=6)
    return buf.getvalue(), v.astype(np.float32) - H_OFFSET


def dec_rgb(data):
    return np.asarray(Image.open(io.BytesIO(data)).convert('RGB'))


def enc_res(target, up):
    r = target - up
    step = max(1, int(np.ceil(np.abs(r).max() / 120)))      # marge sous 127 pour les écarts du codage avec perte
    q = np.clip(np.round(r / step) + 128, 0, 255).astype(np.uint8)
    buf = io.BytesIO()
    Image.fromarray(q, 'L').convert('RGB').save(buf, 'WEBP', quality=QUALITY, method=6)
    data = buf.getvalue()
    got = dec_rgb(data)[..., 0].astype(np.float32)              # ce que lira le navigateur (canal rouge)
    # Falaises : le codage avec perte peut s'écarter de plusieurs pas. Au-delà de 12 m, la tuile passe sans perte
    # (le navigateur la lit de la même façon).
    if np.abs(got - q).max() * step > 12:
        buf = io.BytesIO()
        Image.fromarray(q, 'L').convert('RGB').save(buf, 'WEBP', lossless=True, quality=100, method=4)
        data = buf.getvalue()
        got = dec_rgb(data)[..., 0].astype(np.float32)
    return data, step, up + (got - 128) * step


def build_region(src, rx, ry, out):
    t0 = time.time()
    grids = {L1: region_grid(src, rx, ry)}
    for L in range(L1 - 1, L0 - 1, -1):
        grids[L] = downsample(grids[L + 1])
    entries, blobs, err = [], [], {}
    rec = {}
    for L in range(L0, L1 + 1):
        k = 2 ** (L - L0)
        g, mk = grids[L], 2 ** (L - L0)      # marge de la grille de la case, en points du niveau L
        for ly in range(k):
            for lx in range(k):
                y0, x0 = mk - M + ly * T, mk - M + lx * T
                target = g[y0:y0 + N, x0:x0 + N]
                if L == L0:
                    data, h = enc_abs(target)
                    step = 0
                else:
                    parent = rec[(L - 1, lx >> 1, ly >> 1)]
                    data, step, h = enc_res(target, upsample(parent, lx & 1, ly & 1))
                rec[(L, lx, ly)] = h
                e = np.abs(h - target)[M:-M, M:-M]
                err[L] = max(err.get(L, 0), float(e.max()))
                err.setdefault(('moy', L), []).append(float(e.mean()))
                entries.append((len(data), step))
                blobs.append(data)
        rec ={kk: v for kk, v in rec.items() if kk[0] >= L}    # seul le niveau courant sert de parent au suivant
    head = 8 + 12 * len(entries)
    path = os.path.join(out, f'r{rx}_{ry}.bin')
    with open(path, 'wb') as f:
        f.write(b'MRE1' + struct.pack('<I', len(entries)))
        pos = head
        for (n, step) in entries:
            f.write(struct.pack('<IIHH', pos, n, step, 0))
            pos += n
        for b in blobs:
            f.write(b)
    size = os.path.getsize(path)
    stats = ' '.join(f'L{L}:{err[L]:.0f}/{np.mean(err[("moy", L)]):.1f}m' for L in range(L0, L1 + 1))
    print(f'r{rx}_{ry} {size / 1e6:.1f} Mo, {time.time() - t0:.0f} s, écart max/moyen {stats}', flush=True)
    return size


def main():
    src = source(sys.argv[1])
    out = sys.argv[2]
    os.makedirs(out, exist_ok=True)
    cells = [tuple(map(int, c.split('_'))) for c in sys.argv[3:]] or [(x, y) for y in range(8) for x in range(16)]
    total = 0
    for rx, ry in cells:
        total += build_region(src, rx, ry, out)
    print(f'total {total / 1e6:.0f} Mo')


if __name__ == '__main__':
    main()
