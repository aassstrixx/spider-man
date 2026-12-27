#!/usr/bin/env python3
"""Cook the CC0 photo-scanned textures from polyhaven.com into the two sheets
the city's shaders read (src/world/surfaces.ts).

    python3 tools/textures.py <folder of downloads>

The folder holds <name>.Diffuse.jpg, <name>.nor_gl.jpg and <name>.Rough.jpg for
every name below, at 1k. Needs Pillow and numpy.

albedo sheet: the colour as a ratio to the texture's own mean (stored as half the
              ratio), so a building keeps its own tint and gains the grain.
relief sheet: red and green are the normal across and up, blue the roughness.
Layers are stacked top to bottom, each flipped so that v runs up the picture.
"""
import math
import random
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

SIZE = 512
# (name, how much of the photo's own colour is kept, contrast)
LAYERS = [
    ('red_brick_03', 0.55, 1.0),                # 0 brick
    ('brick_wall_006', 0.5, 0.9),               # 1 small old brick
    ('large_sandstone_blocks_01', 0.25, 0.6),   # 2 ashlar
    ('white_sandstone_blocks_02', 0.4, 0.8),    # 3 rough blocks
    ('concrete_wall_007', 0.4, 1.0),            # 4 concrete
    ('painted_plaster_wall', 0.3, 1.3),         # 5 plaster
    ('concrete_pavement', 0.3, 1.0),            # 6 sidewalk flags
    ('asphalt_04', 0.2, 1.2),                   # 7 asphalt
    ('asphalt_02', 0.2, 1.1),                   # 8 cracked asphalt
    ('granite_tile', 0.3, 1.3),                 # 9 granite pavers
    ('leafy_grass', 0.8, 1.0),                  # 10 grass
    ('bark_brown_02', 0.25, 1.0),               # 11 bark
    ('box_profile_metal_sheet', 0.0, 1.0),      # 12 profiled sheet
    ('gravel_floor_02', 0.3, 0.8),              # 13 gravel
    ('weathered_brown_planks', 0.5, 1.0),       # 14 planks
    ('gravel_road', 0.5, 1.4),                  # 15 park path
]


def load(folder: Path, name: str, kind: str, mode: str) -> np.ndarray:
    image = Image.open(folder / f'{name}.{kind}.jpg').convert(mode).resize((SIZE, SIZE), Image.LANCZOS)
    return np.asarray(image.transpose(Image.FLIP_TOP_BOTTOM), dtype=np.float32) / 255.0


def sprig() -> tuple[np.ndarray, np.ndarray]:
    """A spray of leaves on its twigs, drawn here: (colour as a ratio to its
    mean, coverage). It is the one layer with holes in it."""
    rnd = random.Random(19)
    big = SIZE * 2
    colour = Image.new('RGB', (big, big), (128, 128, 128))
    cover = Image.new('L', (big, big), 0)
    ink, mask = ImageDraw.Draw(colour), ImageDraw.Draw(cover)
    middle = big / 2
    for k in range(7):
        a = math.tau * k / 7 + rnd.random() * 0.5
        end = (middle + math.cos(a) * big * 0.33, middle + math.sin(a) * big * 0.33)
        ink.line([(middle, middle), end], fill=(92, 78, 64), width=big // 110)
        mask.line([(middle, middle), end], fill=255, width=big // 110)
    for i in range(210):
        # leaves thick in the middle, ragged at the rim
        r, a = rnd.random() ** 0.62 * big * 0.43, rnd.random() * math.tau
        x, y = middle + math.cos(a) * r, middle + math.sin(a) * r
        turn = a + rnd.uniform(-1.2, 1.2)
        length, wide = big * rnd.uniform(0.05, 0.085), rnd.uniform(0.44, 0.6)
        ax, ay = math.cos(turn), math.sin(turn)
        points = []
        for side in (1, -1):
            for j in (range(0, 13) if side > 0 else range(12, -1, -1)):
                t = j / 12
                w = math.sin(math.pi * t ** 0.8) * length * wide * 0.5 * (1.0 + 0.07 * (j % 2))
                points.append((x + ax * (t - 0.5) * length - ay * w * side, y + ay * (t - 0.5) * length + ax * w * side))
        light = rnd.uniform(0.62, 1.3) * (0.8 + 0.3 * i / 210)
        base = (int(120 * light), int(128 * light), int(108 * light * rnd.uniform(0.7, 1.1)))
        ink.polygon(points, fill=base)
        mask.polygon(points, fill=255)
        rib = tuple(min(255, int(c * 1.22)) for c in base)
        ink.line([(x - ax * length * 0.5, y - ay * length * 0.5), (x + ax * length * 0.4, y + ay * length * 0.4)], fill=rib, width=big // 340)
    rgb = np.asarray(colour.resize((SIZE, SIZE), Image.LANCZOS), dtype=np.float32) / 255.0
    alpha = np.asarray(cover.resize((SIZE, SIZE), Image.LANCZOS), dtype=np.float32) / 255.0
    linear = np.where(rgb <= 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055) ** 2.4)
    ratio = linear / linear[alpha > 0.5].mean(axis=0)
    ratio[alpha < 0.02] = 1.0  # no dark fringe when the sheet is shrunk
    return ratio, alpha


def main() -> None:
    folder = Path(sys.argv[1])
    out = Path(__file__).resolve().parent.parent / 'src' / 'assets' / 'textures'
    out.mkdir(parents=True, exist_ok=True)
    albedo, relief = [], []
    for name, chroma, contrast in LAYERS:
        srgb = load(folder, name, 'Diffuse', 'RGB')
        linear = np.where(srgb <= 0.04045, srgb / 12.92, ((srgb + 0.055) / 1.055) ** 2.4)
        lum = linear @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
        ratio = linear / linear.reshape(-1, 3).mean(axis=0)
        grey = lum / lum.mean()
        ratio = grey[..., None] + (ratio - grey[..., None]) * chroma
        ratio = 1.0 + (ratio - 1.0) * contrast
        albedo.append((np.clip(ratio * 0.5, 0, 1) * 255 + 0.5).astype(np.uint8))
        normal = load(folder, name, 'nor_gl', 'RGB')
        rough = load(folder, name, 'Rough', 'L')
        relief.append((np.dstack([normal[..., 0], normal[..., 1], rough]) * 255 + 0.5).astype(np.uint8))
    ratio, alpha = sprig()                          # 16 leaves (coverage in blue)
    albedo.append((np.clip(ratio * 0.5, 0, 1) * 255 + 0.5).astype(np.uint8))
    flat = np.full((SIZE, SIZE), 0.5, dtype=np.float32)
    relief.append((np.dstack([flat, flat, alpha]) * 255 + 0.5).astype(np.uint8))
    Image.fromarray(np.vstack(albedo)).save(out / 'albedo.jpg', quality=82)
    Image.fromarray(np.vstack(relief)).save(out / 'relief.jpg', quality=86, subsampling=0)
    for f in ('albedo.jpg', 'relief.jpg'):
        print(f, (out / f).stat().st_size // 1024, 'KB')


if __name__ == '__main__':
    main()
