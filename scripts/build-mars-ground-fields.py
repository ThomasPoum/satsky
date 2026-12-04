"""Prépare le sol de conduite à partir des photos NASA et de la carte TES citées dans le README.

python3 scripts/build-mars-ground-fields.py dossier-des-sources mars/data
Entrées : PIAxxxxx.jpg et global_ti_60n_50s_8ppd.img. Nécessite Pillow.
"""
import math
import random
import sys
from pathlib import Path

from PIL import Image, ImageChops, ImageFilter, ImageStat


SIZE = 512
OVERLAP = SIZE // 8


def wrap_edges(image):
    """Fond les deux bouts d'une bande avant de la répéter."""
    out = image.crop((0, 0, SIZE, image.height))
    end = image.crop((SIZE, 0, SIZE + OVERLAP, image.height))
    mask = Image.new("L", (OVERLAP, 1))
    mask.putdata([round(127.5 * (1 + math.cos(math.pi * x / (OVERLAP - 1))))
                  for x in range(OVERLAP)])
    out.paste(end, (0, 0), mask.resize(end.size))
    return out


def ground_field(path, corners):
    with Image.open(path) as source:
        # Le bord proche occupe davantage de pixels dans ces prises de vue obliques.
        quad = tuple(n * extent for xy in corners for n, extent in zip(xy, source.size))
        patch = source.convert("L").transform((SIZE + OVERLAP,) * 2, Image.Transform.QUAD,
                                              quad, Image.Resampling.BICUBIC)
    # La couleur et les formes de plusieurs mètres viennent de la tuile du lieu.
    detail = ImageChops.subtract(patch, patch.filter(ImageFilter.GaussianBlur(SIZE / 15)), offset=128)
    gain = 1.0 / max(4.0, ImageStat.Stat(detail).stddev[0])
    detail = detail.point(lambda x: 128 + 90 * math.tanh((x - 128) * gain * .58))
    transpose = Image.Transpose.TRANSPOSE
    return wrap_edges(wrap_edges(detail).transpose(transpose)).transpose(transpose)


def quilt(patches, divisions, seed):
    """Assemble des vues de gravier ou de dalles à leur échelle, avec des bords périodiques."""
    rng = random.Random(seed)
    step = SIZE // divisions
    overlap = max(4, step // 4)
    side = step + overlap
    ramp = [.5 - .5 * math.cos(math.pi * min(x / overlap, 1)) for x in range(side)]
    mask = Image.new("L", (side, side))
    mask.putdata([round(255 * x * y) for y in ramp for x in ramp])
    tiles = []
    for _ in range(divisions ** 2):
        tile = ImageChops.offset(rng.choice(patches), rng.randrange(SIZE), rng.randrange(SIZE))
        tiles.append(tile.resize((side, side), Image.Resampling.LANCZOS).rotate(90 * rng.randrange(4)))
    result = Image.new("L", (SIZE, SIZE))
    for j in range(-1, divisions):
        for i in range(-1, divisions):
            result.paste(tiles[(j % divisions) * divisions + i % divisions], (i * step, j * step), mask)
    return result


def fields(src, out):
    def patch(photo, corners):
        return ground_field(src / f"PIA{photo}.jpg", corners)

    # Le motif rocheux approuvé reste dominant. Certaines plages montrent un second affleurement.
    original_rock = patch(24801, ((.73,.49), (.61,.94), (.98,.93), (.93,.49)))
    outcrop = patch(24689, ((.48,.46), (.32,.68), (.78,.87), (.75,.50)))
    seam = Image.new("L", (SIZE, SIZE))
    seam.putdata([round(255 * max(0, min(1, 2.8 * (math.cos(math.tau * x / SIZE)
                  + .45 * math.sin(math.tau * y / SIZE) - .56)))) for y in range(SIZE) for x in range(SIZE)])
    rock = Image.composite(outcrop, original_rock, seam)
    pebbles = patch(16018, ((.34,.27), (.34,.70), (.61,.70), (.61,.27)))
    gravel = patch(24689, ((.36,.16), (.26,.42), (.70,.45), (.65,.17)))
    gravel = Image.blend(gravel, quilt([pebbles], 8, 16018), .28)

    old_soaker = patch(21262, ((.58,.29), (.35,.79), (.62,.75), (.84,.33)))
    squid_cove = patch(21263, ((.46,.11), (.33,.36), (.57,.44), (.66,.20)))
    plates = quilt([old_soaker, squid_cove], 2, 21262)

    # Les crêtes courent le long du même axe sur les deux prélèvements de sable.
    seitah = patch(24801, ((.14,.28), (.05,.72), (.40,.66), (.34,.30)))
    dunes = patch(26242, ((.13,.37), (.10,.68), (.80,.74), (.62,.45)))
    sand = Image.composite(seitah, dunes, seam)
    Image.merge("RGBA", (gravel, rock, plates, sand)).save(out / "ground-fields-v2.webp", quality=89, method=6)


def thermal_inertia(src, out):
    # NASA/PDS, GLOBAL_TI_60N_50S_8PPD : flottants little-endian, 8 pixels/degré.
    # Les 882 lignes commencent à 60,125° N, les colonnes à 180° O. Zéro indique une lacune.
    raw = (src / "global_ti_60n_50s_8ppd.img").read_bytes()
    if len(raw) != 2880 * 882 * 4:
        raise ValueError("Dimensions incompatibles avec la carte TES à 8 pixels/degré")
    source = Image.frombytes("F", (2880, 882), raw, "raw", "F;32F")
    value = source.point(lambda x: x * (255 / 600)).convert("L")
    valid = source.convert("L").point(lambda x: 255 if x else 0)
    # Conserver valeur et présence séparément pour filtrer les lacunes sans inventer de mesures.
    layers = []
    for layer in (value, valid):
        globe = Image.new("L", (2880, 1440))
        globe.paste(layer, (0, 239))
        layers.append(globe.resize((720, 360), Image.Resampling.BOX))
    Image.merge("RGB", (*layers, layers[1])).save(out / "ground-inertia-v1.webp", lossless=True, method=6)


if __name__ == "__main__":
    sources, destination = map(Path, sys.argv[1:])
    fields(sources, destination)
    thermal_inertia(sources, destination)
