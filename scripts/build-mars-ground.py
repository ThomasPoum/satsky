"""Construit le grain du sol à partir de trois photos de rover (voir README).

python3 scripts/build-mars-ground.py PIA16018.jpg PIA24627.jpg PIA20170.jpg mars/data/ground-v2.webp
Nécessite Pillow. RVB contient le gravier, la roche et le sable. Alpha donne la hauteur des pierres simulées.
"""
import math
import random
import sys

from PIL import Image, ImageChops, ImageFilter, ImageStat


SIZE = 512


def photo_grain(filename, areas, divisions, seed):
    """Prélève des fragments dans les surfaces éclairées. Le carré se raccorde sur les quatre bords."""
    rng = random.Random(seed)
    with Image.open(filename) as source:
        grey = source.convert("L")
    areas = [tuple(round(a * dim) for a, dim in zip(box, grey.size * 2)) for box in areas]
    step = SIZE // divisions
    overlap = step // 3
    side = step + overlap
    ramp = [0.5 - 0.5 * math.cos(math.pi * min(i / overlap, 1)) for i in range(side)]
    mask = Image.new("L", (side, side))
    mask.putdata([round(255 * x * y) for y in ramp for x in ramp])
    tiles = []
    for _ in range(divisions * divisions):
        x0, y0, x1, y1 = rng.choice(areas)
        span = round(rng.uniform(0.48, 0.94) * min(x1 - x0, y1 - y0))
        x, y = rng.randint(x0, x1 - span), rng.randint(y0, y1 - span)
        chip = grey.crop((x, y, x + span, y + span)).resize((side, side), Image.Resampling.LANCZOS)
        chip = chip.rotate(90 * rng.randrange(4))
        # Retirer la lumière du cliché pour garder le grain. Le jeu éclaire le sol avec son propre soleil.
        chip = ImageChops.subtract(chip, chip.filter(ImageFilter.GaussianBlur(side / 17)), offset=128)
        tiles.append(chip)
    result = Image.new("L", (SIZE, SIZE))
    for row in range(-1, divisions):
        for col in range(-1, divisions):
            result.paste(tiles[(row % divisions) * divisions + col % divisions], (col * step, row * step), mask)
    stats = ImageStat.Stat(result)
    mean, deviation = stats.mean[0], max(1, stats.stddev[0])
    return result.point(lambda p: 128 + 66 * math.tanh((p - mean) / (2 * deviation)))


def loose_stones():
    """Hauteurs de pierres irrégulières en petits groupes, avec des intervalles de sol nu."""
    rng = random.Random(57419)
    heights = bytearray(SIZE * SIZE)
    for _ in range(13):
        cx, cy = rng.uniform(0, SIZE), rng.uniform(0, SIZE)
        spread = rng.uniform(12, 72)
        for _ in range(rng.randint(3, 26)):
            x, y = rng.gauss(cx, spread), rng.gauss(cy, spread)
            radius = 1.8 + 22 * rng.random() ** 3
            width = radius * rng.uniform(.45, .90)
            angle = rng.uniform(0, math.tau)
            c, s = math.cos(angle), math.sin(angle)
            height = min(225, 7.5 * radius * rng.uniform(.50, 1.25))
            facet = rng.uniform(-.40, .40)
            skew = rng.uniform(-.36, .36)
            for py in range(math.floor(y - radius), math.ceil(y + radius) + 1):
                for px in range(math.floor(x - radius), math.ceil(x + radius) + 1):
                    u = ((px - x) * c + (py - y) * s) / radius
                    v = ((py - y) * c - (px - x) * s) / width
                    u += skew * v * v
                    faces = max(abs(u), abs(v), .74 * abs(u + v), .71 * abs(u - v))
                    edge = 0.52 * math.hypot(u, v) + 0.48 * faces
                    if edge < 1:
                        h = round(height * (1 - edge * edge) * (1 - .57 * edge)
                                  * (.87 + facet * u - .14 * abs(v)))
                        i = (py % SIZE) * SIZE + px % SIZE
                        heights[i] = max(heights[i], h)
    # Le sol nu est opaque pour conserver le grain RVB jusque dans les petites images filtrées.
    return Image.frombytes("L", (SIZE, SIZE), bytes(heights)).point(
        lambda p: 255 - round(140 * math.sqrt(p / 255)))


if __name__ == "__main__":
    gravel = photo_grain(sys.argv[1], [(.27, .23, .62, .73), (.43, .40, .78, .76)], 4, 16018)
    rock = photo_grain(sys.argv[2], [(.36, .33, .52, .56), (.60, .74, .72, .90),
                                    (.78, .51, .89, .68)], 4, 24627)
    sand = photo_grain(sys.argv[3], [(.30, .473, .45, .668)], 16, 20170)
    Image.merge("RGBA", (gravel, rock, sand, loose_stones())).save(
        sys.argv[4], "WEBP", quality=89, method=6)
