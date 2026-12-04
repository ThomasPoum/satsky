"""Construit à la demande la carte de couverture et les aperçus depuis le service utilisé par SatSky.
Usage : python3 scripts/build-mars-atlas.py /chemin/vers/cache (Pillow).
Source : NASA/JPL/University of Arizona/USGS/Esri, Mars MRO HiRISE Uncontrolled Mosaic, clichés jusqu'en 2018.
"""
import argparse
import io
import json
import math
import struct
import http.client
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from itertools import groupby
from urllib.parse import urlsplit
from pathlib import Path

from PIL import Image, ImageFilter

BASE = 'https://astro.arcgis.com/arcgis/rest/services/OnMars/HiRISE/MapServer/tile'
OUTPUT = Path(__file__).resolve().parents[1] / 'mars/data/atlas'
SITES = [
    ('jezero', 'Delta de Jezero', 18.46, 77.38, 'Les chenaux du delta de Perseverance.'),
    ('gale', 'Dunes de Gale', -4.69, 137.35, 'Les dunes au pied du mont Sharp, sur le parcours de Curiosity.'),
    ('victoria', 'Cratère Victoria', -2.052, -5.505, 'Le bord découpé du cratère exploré par Opportunity.'),
    ('candor', 'Candor Chasma', -6.342545, -75.143051, 'Des couches rocheuses au cœur de Valles Marineris.'),
    ('gusev', 'Collines Columbia', -14.589, 175.52, 'Les collines que Spirit a parcourues dans le cratère Gusev.'),
    ('nili', 'Dunes de Nili Patera', 8.811035, 67.302246, 'Un champ de dunes dans une caldeira de Syrtis Major.'),
    ('olympus', 'Sommet d’Olympus Mons', 18.654785, -133.659668, 'Les dépressions du sommet du grand volcan martien.'),
]


connections = threading.local()


def download(url):
    endpoint = urlsplit(url)
    for attempt in range(3):
        if not getattr(connections, 'http', None):
            connections.http = http.client.HTTPSConnection(endpoint.hostname, timeout=10)
        try:
            connections.http.request('GET', endpoint.path)
            response = connections.http.getresponse()
            data = response.read()
            if response.status == 404:
                return Image.new('L', (512, 512))
            if response.status != 200:
                raise OSError(f'HTTP {response.status} pour {url}')
            return Image.open(io.BytesIO(data)).convert('L')
        except (OSError, http.client.HTTPException):
            connections.http.close()
            connections.http = None
            if attempt == 2:
                raise
            time.sleep(attempt + 1)


def read_tile(cache, z, x, y):
    p = cache / f'{z}-{x}-{y}.png'
    if not p.exists():
        image = download(f'{BASE}/{z}/{y}/{x}')
        if image.size != (512, 512):
            raise ValueError(f'Tuile inattendue : {z}/{y}/{x}')
        image.save(p)
    with Image.open(p) as im:
        return im.convert('L')


def coverage(cache):
    # Un point du masque représente environ 2,6 km à l'équateur. Un intervalle [a,b]
    # par bande de pixels évite de décompresser une image mondiale en mémoire à la recherche.
    width, height = 8192, 4096
    world = Image.new('L', (width, height))
    tiles = [(x, y) for y in range(8) for x in range(16)]

    def load(pos):
        x, y = pos
        return pos, read_tile(cache, 3, x, y)

    with ThreadPoolExecutor(max_workers=3) as pool:
        for (x, y), tile in pool.map(load, tiles):
            world.paste(tile, (512 * x, 512 * y))
    mask = world.point(lambda v: 255 if v >= 24 else 0)
    # Le contraste après réduction rend les bandes fines visibles depuis l'orbite.
    overview = mask.reduce(4).point(lambda v: min(255, v * 3))
    overview.save(OUTPUT / 'coverage.png', optimize=True)
    pixels = mask.tobytes()
    with (OUTPUT / 'rows.bin').open('wb') as f:
        f.write(struct.pack('<HH', width, height))
        for y in range(height):
            row = pixels[y * width:(y + 1) * width]
            runs = []
            x = 0
            for value, group in groupby(row):
                end = x + sum(1 for _ in group)
                if value:
                    runs.extend([x, end - 1])
                x = end
            f.write(struct.pack(f'<{1 + len(runs)}H', len(runs) // 2, *runs))


def site_image(cache, z, lat, lon):
    size = 180 / 2**z
    u, v = (lon + 180) / size, (90 - lat) / size
    tile = read_tile(cache, z, math.floor(u), math.floor(v))
    point = (int((u % 1) * 512), int((v % 1) * 512))
    return tile, point


def sites(cache):
    catalog = []
    for key, name, lat, lon, description in SITES:
        for level in (12, 15):
            tile, point = site_image(cache, level, lat, lon)
            if tile.filter(ImageFilter.MinFilter(5)).getpixel(point) < 12:
                print(f'Site hors image au niveau {level} : {name}', flush=True)
                break
        else:
            preview, (x, y) = site_image(cache, 13, lat, lon)
            # Garder le départ dans le cadre, y compris au bord d'une tuile.
            size = 256
            left = max(0, min(512 - size, x - size // 2))
            top = max(0, min(512 - size, y - size // 2))
            preview = preview.crop((left, top, left + size, top + size))
            preview.save(OUTPUT / f'{key}.webp', quality=78)
            catalog.append(dict(id=key, name=name, lat=lat, lon=lon, description=description))
    if not catalog or catalog[0]['id'] != 'jezero':
        raise ValueError('Départ de Jezero absent')
    (OUTPUT / 'sites.json').write_text(json.dumps(catalog, ensure_ascii=False, indent=2) + '\n')
    print(f'{len(catalog)} départs vérifiés', flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('cache', type=Path)
    args = parser.parse_args()
    args.cache.mkdir(parents=True, exist_ok=True)
    OUTPUT.mkdir(exist_ok=True, parents=True)
    coverage(args.cache)
    sites(args.cache)
