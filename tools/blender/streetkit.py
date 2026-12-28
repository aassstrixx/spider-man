"""The kit that gives a street front its depth: shop fronts standing proud of the
wall with their goods behind the glass, stalls and carts, sidewalk sheds, cellar
hatches, pipes and bicycles. All of our own design.

    /opt/blender-venv/bin/python tools/blender/streetkit.py

A wall stands at z = 0 and the street is towards +z. 'p_' is painted and takes
the colour the game gives the whole thing; 'u_' keeps its own colour; 'g<n>_'
glows.
"""
import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import cyl, export, mesh, reset, tag  # noqa: E402
from foliage import box, path, tube, turned  # noqa: E402
from mathutils import Vector  # noqa: E402

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'src', 'assets', 'models', 'streetkit.glb')
TAU = math.tau

FRAME = 'p_ffffff'          # tinted by the game: every shop its own colour
TRIM = 'p_c4c4c4'
DARK = 'u_1e2026'
METAL = 'u_8a8e96'
STEEL = 'u_b8bcc2'
WOOD = 'u_7a5436'
GLASS = 'u_20303c'
GOODS = ['c83c34', 'e8a030', '3a7ac8', '4a9a48', 'e8e2d4', 'a04a9a', 'd86a3a', '2a8a8a', 'f0d060', '8a2a3a']


def u(hex6):
    return 'u_' + hex6


def ball(mat, x, y, z, r):
    """A little eight-faced fruit or bloom."""
    v = [(x + r, y, z), (x - r, y, z), (x, y + r, z), (x, y - r, z), (x, y, z + r), (x, y, z - r)]
    f = [(0, 2, 4), (4, 2, 1), (1, 2, 5), (5, 2, 0), (0, 4, 3), (4, 1, 3), (1, 5, 3), (5, 0, 3)]
    mesh('d', mat, v, f)


def slab(mat, x0, x1, y0, y1, z0, z1):
    box(mat, (x0 + x1) / 2, y0, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0)


# ------------------------------------------------------------------ shop fronts

def surround(door_x):
    """Posts, fascia beam, stall board, window bars and a doorway at door_x (None: no door)."""
    for x in (-1.83, 1.83):
        slab(FRAME, x - 0.11, x + 0.11, 0.0, 3.0, 0.0, 0.2)
        slab(TRIM, x - 0.14, x + 0.14, 0.0, 0.3, 0.0, 0.23)
        slab(TRIM, x - 0.14, x + 0.14, 2.82, 3.0, 0.0, 0.25)
    slab(FRAME, -1.95, 1.95, 3.0, 3.16, 0.0, 0.24)
    slab(TRIM, -1.98, 1.98, 3.16, 3.21, 0.0, 0.3)
    runs = [(-1.72, 1.72)]
    if door_x is not None:
        runs = [(-1.72, door_x - 0.62), (door_x + 0.62, 1.72)]
    for a, b in runs:
        if b - a < 0.2:
            continue
        slab(FRAME, a, b, 0.0, 0.5, 0.0, 0.12)
        slab(TRIM, a + 0.08, b - 0.08, 0.1, 0.4, 0.12, 0.14)
        slab(TRIM, a, b, 0.5, 0.57, 0.0, 0.24)          # the sill, deep enough to hold goods
        slab(FRAME, a, b, 2.62, 2.7, 0.0, 0.1)          # transom
        slab(FRAME, a, b, 2.92, 3.0, 0.0, 0.1)
        n = max(1, round((b - a) / 0.95))
        for i in range(n + 1):
            x = a + (b - a) * i / n
            slab(FRAME, x - 0.025, x + 0.025, 0.55, 2.95, 0.0, 0.07)
    if door_x is not None:
        d = door_x
        for x in (d - 0.62, d + 0.62):
            slab(FRAME, x - 0.07, x + 0.07, 0.0, 2.95, 0.0, 0.22)
        slab(FRAME, d - 0.55, d + 0.55, 2.3, 2.42, 0.0, 0.22)
        slab(u('5a3a2a'), d - 0.52, d + 0.52, 0.04, 2.28, 0.0, 0.04)
        slab(GLASS, d - 0.34, d + 0.34, 0.95, 2.1, 0.04, 0.055)
        slab(u('d8b060'), d + 0.3, d + 0.36, 1.0, 1.12, 0.055, 0.1)
        slab(u('9a948c'), d - 0.6, d + 0.6, 0.0, 0.06, 0.0, 0.34)  # the step


def shop_display():
    """A dry-goods window: stands, boxes, two dress forms."""
    tag('shop_a')
    rnd = random.Random(3)
    surround(1.05)
    for x in (-1.45, -0.55):
        turned(METAL, x, 0.12, [(0.16, 0.57), (0.02, 0.6), (0.02, 1.15)], 6)
        turned(u(rnd.choice(GOODS)), x, 0.12, [(0.13, 1.1), (0.19, 1.45), (0.12, 1.72), (0.17, 1.95), (0.06, 2.06)], 7)
        ball(u('e0c4a8'), x, 2.17, 0.12, 0.09)
    for i in range(9):
        x = -1.62 + i * 0.22 + rnd.random() * 0.06
        h = 0.08 + rnd.random() * 0.2
        slab(u(rnd.choice(GOODS)), x, x + 0.15, 0.57, 0.57 + h, 0.12, 0.23)


def shop_grocer():
    """A grocer's: tins and fruit on the sill, stacked crates, a lit 'open' bar."""
    tag('shop_b')
    rnd = random.Random(5)
    surround(-1.02)
    for row, y in enumerate((0.57, 1.05, 1.5)):
        if row:
            slab(METAL, -0.34, 1.68, y - 0.03, y, 0.02, 0.2)
        for i in range(13):
            x = -0.28 + i * 0.152
            if rnd.random() < 0.55:
                turned(u(rnd.choice(GOODS)), x, 0.13, [(0.055, y), (0.055, y + 0.14 + rnd.random() * 0.08), (0.02, y + 0.24)], 6)
            else:
                for k in range(2):
                    ball(u(rnd.choice(['e88a20', 'c8302c', 'e8d030', '6aa830'])), x, y + 0.06 + 0.1 * k, 0.13 + 0.04 * k, 0.065)
    slab('g24_ff5a3a', 0.45, 1.15, 2.52, 2.72, 0.08, 0.11)
    slab(DARK, 0.4, 1.2, 2.48, 2.76, 0.04, 0.08)


def shop_cafe():
    """A cafe window: a counter with stools, hanging lamps, a chalked board."""
    tag('shop_c')
    surround(1.05)
    slab(WOOD, -1.72, 0.36, 1.02, 1.1, 0.0, 0.34)
    for x in (-1.45, -0.85, -0.25):
        turned(METAL, x, 0.34, [(0.13, 0.0), (0.025, 0.04), (0.025, 0.7)], 7)
        turned(u('8a2a2a'), x, 0.34, [(0.15, 0.7), (0.15, 0.77), (0.05, 0.79)], 8)
    for x in (-1.3, -0.45):
        path(DARK, [(x, 2.95, 0.18), (x, 2.25, 0.18)], 0.008, 3)
        turned(u('2a4a3a'), x, 0.18, [(0.17, 2.1), (0.05, 2.26)], 8)
        ball('g20_ffd890', x, 2.1, 0.18, 0.06)
    for x in (-1.55, -1.1, -0.7, -0.15, 0.15):
        turned(u('e8e2d4'), x, 0.17, [(0.045, 1.1), (0.055, 1.22)], 7)
    slab(u('26302c'), -0.2, 0.32, 1.45, 2.15, 0.07, 0.09)
    for k in range(5):
        slab(u('e0e4dc'), -0.13, -0.13 + 0.2 + (k % 3) * 0.08, 1.98 - k * 0.11, 2.01 - k * 0.11, 0.09, 0.094)


def shop_shutter():
    """A shop shut: its roller shutter down, the box above, a tag of paint."""
    tag('shop_d')
    for x in (-1.83, 1.83):
        slab(FRAME, x - 0.11, x + 0.11, 0.0, 3.0, 0.0, 0.2)
    slab(FRAME, -1.95, 1.95, 3.0, 3.16, 0.0, 0.24)
    slab(STEEL, -1.72, 1.72, 2.62, 3.0, 0.0, 0.24)
    for i in range(22):
        y = 0.04 + i * 0.117
        slab('u_9aa0a8' if i % 2 else 'u_878d96', -1.72, 1.72, y, y + 0.114, 0.02, 0.07 if i % 2 else 0.05)
    slab(DARK, -0.1, 0.1, 0.1, 0.18, 0.07, 0.11)
    for x0, y0, c in ((-1.3, 0.7, '3a9ac8'), (-1.0, 0.9, 'd84a8a'), (-0.65, 0.65, 'e8c030')):
        slab(u(c), x0, x0 + 0.5, y0, y0 + 0.16, 0.072, 0.076)


# ------------------------------------------------------------------ on the pavement

def fruitstand():
    """A sloped bank of fruit crates under the window."""
    tag('fruitstand')
    rnd = random.Random(11)
    fruit = ['e88a20', 'c8302c', 'e8d030', '6aa830', '7a3a8a', 'e86048']
    for tier, (z, y) in enumerate(((0.72, 0.5), (0.42, 0.72), (0.14, 0.94))):
        for x in (-0.96, -0.32, 0.32, 0.96):
            slab(WOOD, x - 0.3, x + 0.3, y - 0.14, y, z - 0.15, z + 0.15)
            c = u(rnd.choice(fruit))
            for i in range(4):
                for j in range(2):
                    ball(c, x - 0.2 + i * 0.135 + rnd.random() * 0.02, y + 0.05, z - 0.07 + j * 0.13, 0.068)
    for x in (-1.24, 0.0, 1.24):
        slab(DARK, x - 0.03, x + 0.03, 0.0, 0.8, 0.1, 0.16)
        slab(DARK, x - 0.03, x + 0.03, 0.0, 0.38, 0.72, 0.78)


def flowerstand():
    """Buckets of cut flowers on steps."""
    tag('flowerstand')
    rnd = random.Random(13)
    blooms = ['e8486a', 'f0c030', 'f4f0f0', '9a5ad0', 'f07a30', 'd82a2a', '6ab0e8']
    for tier, (z, y) in enumerate(((0.75, 0.05), (0.45, 0.3), (0.18, 0.55))):
        slab(WOOD, -1.05, 1.05, y - 0.05, y, z - 0.15, z + 0.15)
        for i in range(6):
            x = -0.88 + i * 0.35
            turned(u('6a7a80'), x, z, [(0.09, y), (0.13, y + 0.26)], 7)
            c = u(rnd.choice(blooms))
            for k in range(8):
                a, rr = TAU * k / 8, rnd.random() * 0.12
                px, pz = x + math.cos(a) * rr, z + math.sin(a) * rr
                top = y + 0.36 + rnd.random() * 0.14
                tube(u('3a7a3a'), (x, y + 0.2, z), (px, top, pz), 0.006, 0.006, 3)
                ball(c, px, top, pz, 0.045)
    for x in (-1.05, 1.05):
        slab(DARK, x - 0.03, x + 0.03, 0.0, 0.55, 0.05, 0.11)


def halal():
    """A food cart in polished steel with a striped awning, a lit menu and pans."""
    tag('halal')
    slab(STEEL, -1.15, 1.15, 0.45, 1.25, -0.55, 0.55)
    slab(METAL, -1.2, 1.2, 1.25, 1.32, -0.6, 0.66)
    for x in (-0.85, 0.85):
        for z in (-0.5, 0.5):
            for k in range(10):
                a = TAU * k / 10
                tube(DARK, (x, 0.24, z), (x + math.cos(a) * 0.22, 0.24 + math.sin(a) * 0.22, z), 0.02, 0.02, 4)
    for x in (-1.1, 1.1):
        for z in (-0.5, 0.5):
            tube(METAL, (x, 1.3, z), (x, 2.3, z), 0.022, 0.022, 5)
    for i in range(10):
        x = -1.3 + i * 0.26
        slab(u('c8302c') if i % 2 else u('f0ece4'), x, x + 0.26, 2.3, 2.38, -0.72, 0.78)
        slab(u('c8302c') if i % 2 else u('f0ece4'), x, x + 0.26, 2.14, 2.3, 0.76, 0.79)
    slab('g16_fff0c8', -0.9, 0.9, 1.9, 2.2, -0.54, -0.5)
    for i, c in enumerate(('c8302c', '3a7a3a', 'e8a030', '2a2a30')):
        slab(u(c), -0.82 + i * 0.44, -0.5 + i * 0.44, 1.98, 2.12, -0.5, -0.49)
    for i in range(4):
        slab(u(('b8702a', 'e8d8a0', '6a9a3a', 'a8382a')[i]), -0.95 + i * 0.5, -0.55 + i * 0.5, 1.32, 1.38, 0.05, 0.45)
    slab(u('e8a030'), -1.16, 1.16, 0.7, 0.98, 0.55, 0.57)


def menuboard():
    tag('menuboard')
    for side in (1, -1):
        verts = [(-0.32, 0.0, 0.26 * side), (0.32, 0.0, 0.26 * side), (0.32, 1.0, 0.02 * side), (-0.32, 1.0, 0.02 * side)]
        mesh('d', u('26302c'), verts, [(0, 1, 2, 3) if side > 0 else (3, 2, 1, 0)])
        for k in range(6):
            y = 0.82 - k * 0.11
            z = (0.26 - 0.24 * y) * side + 0.004 * side
            w = 0.2 + (k * 7 % 3) * 0.07
            mesh('d', u('e8e4d8' if k else 'e8b840'), [(-0.24, y, z), (-0.24 + w, y, z), (-0.24 + w, y + 0.035, z - 0.009 * side), (-0.24, y + 0.035, z - 0.009 * side)],
                 [(0, 1, 2, 3) if side > 0 else (3, 2, 1, 0)])
    for x in (-0.33, 0.33):
        path(WOOD, [(x, 0.0, 0.27), (x, 1.02, 0.0), (x, 0.0, -0.27)], 0.02, 4)


def hatch():
    """Steel cellar doors in the pavement, under a shop window."""
    tag('hatch')
    slab(DARK, -0.75, 0.75, 0.0, 0.025, 0.1, 1.15)
    for x0 in (-0.72, 0.01):
        slab(u('5a5e66'), x0, x0 + 0.71, 0.025, 0.045, 0.13, 1.12)
        for i in range(8):
            z = 0.2 + i * 0.115
            slab(METAL, x0 + 0.06, x0 + 0.65, 0.045, 0.052, z, z + 0.025)
    slab(u('b8b070'), -0.12, -0.04, 0.05, 0.07, 0.55, 0.7)


def shed():
    """A sidewalk shed: the green hoarding and steel legs that stand under any repair."""
    tag('shed')
    green = u('2c5a40')
    for x in (-3.0, 0.0, 3.0):
        for z in (0.35, 2.35):
            tube(METAL, (x, 0.0, z), (x, 2.75, z), 0.06, 0.06, 6)
        tube(METAL, (x, 2.0, 0.35), (x, 2.75, 1.0), 0.03, 0.03, 4)
    for z in (0.35, 2.35):
        tube(METAL, (-3.0, 2.7, z), (3.0, 2.7, z), 0.05, 0.05, 5)
        tube(METAL, (-3.0, 2.7, z), (0.0, 1.9, z), 0.025, 0.025, 4)
        tube(METAL, (3.0, 2.7, z), (0.0, 1.9, z), 0.025, 0.025, 4)
    slab(u('8a6a48'), -3.05, 3.05, 2.75, 2.87, 0.1, 2.5)
    slab(green, -3.05, 3.05, 2.87, 3.85, 2.4, 2.5)
    for i in range(7):
        x = -2.9 + i * 0.93
        slab(u('e8e4d8'), x, x + 0.3, 3.25, 3.55, 2.5, 2.505)
    slab(u('e8b030'), -3.06, 3.06, 2.74, 2.88, 2.5, 2.52)
    for x in (-1.5, 1.5):
        slab('g18_fff0c0', x - 0.2, x + 0.2, 2.68, 2.74, 1.2, 1.4)


def wheel(x, z, r):
    pts = [(x + math.cos(TAU * k / 10) * r, r + math.sin(TAU * k / 10) * r, z) for k in range(11)]
    path(DARK, pts, 0.022, 4)
    for k in range(5):
        a = TAU * k / 10
        tube(METAL, (x - math.cos(a) * r, r - math.sin(a) * r, z), (x + math.cos(a) * r, r + math.sin(a) * r, z), 0.004, 0.004, 3)


def bicycle(z, colour, lean=0.0):
    wheel(-0.52, z, 0.33)
    wheel(0.52, z, 0.33)
    c = u(colour)
    seat, head, crank = (-0.18, 0.82, z + lean), (0.36, 0.84, z + lean), (-0.04, 0.34, z)
    for a, b in ((crank, seat), (crank, head), (seat, head), (crank, (-0.52, 0.33, z)), (seat, (-0.52, 0.33, z)), (head, (0.52, 0.33, z))):
        tube(c, a, b, 0.018, 0.018, 4)
    slab(DARK, -0.3, -0.08, 0.82, 0.87, z + lean - 0.05, z + lean + 0.05)
    path(DARK, [(0.36, 0.84, z + lean), (0.34, 0.98, z + lean)], 0.018, 4)
    path(DARK, [(0.34, 0.98, z + lean - 0.24), (0.34, 0.98, z + lean + 0.24)], 0.016, 4)


def bike():
    """A bicycle leaning at a post."""
    tag('bike')
    bicycle(0.0, 'c8402c')
    tube(METAL, (0.66, 0.0, -0.08), (0.66, 1.0, -0.08), 0.03, 0.03, 6)


def bikedock():
    """A dock of hire bicycles."""
    tag('bikedock')
    slab(u('4a4e56'), -0.2, 0.2, 0.0, 0.08, -2.2, 2.2)
    for i in range(6):
        z = -1.9 + i * 0.76
        slab(u('2a2c34'), 0.52, 0.72, 0.0, 0.66, z - 0.07, z + 0.07)
        slab('g14_60e890', 0.56, 0.68, 0.66, 0.69, z - 0.04, z + 0.04)
        if i != 3:
            bicycle(z, '2a7ac8')
    slab(u('2a2c34'), -0.1, 0.1, 0.0, 1.5, 2.3, 2.55)
    slab('g12_c8e8ff', 0.1, 0.11, 0.9, 1.4, 2.33, 2.52)


def pipes():
    """Down pipes, a meter cabinet and a vent on a blank bit of wall."""
    tag('pipes')
    for x in (-0.28, -0.12):
        path(u('6a6460'), [(x, 0.0, 0.08), (x, 4.6, 0.08), (x + 0.3, 5.0, 0.08), (x + 0.3, 6.5, 0.08)], 0.045, 5)
        for y in (0.6, 2.2, 3.8):
            slab(METAL, x - 0.07, x + 0.07, y, y + 0.05, 0.0, 0.1)
    slab(u('8a8c88'), 0.14, 0.66, 0.9, 1.6, 0.0, 0.16)
    for x in (0.27, 0.52):
        turned(u('c8ccd0'), x, 0.17, [(0.07, 1.2), (0.07, 1.34), (0.02, 1.36)], 8)
    slab(u('9a9a96'), 0.1, 0.8, 2.5, 3.0, 0.0, 0.34)
    for i in range(5):
        slab(DARK, 0.15, 0.75, 2.56 + i * 0.08, 2.59 + i * 0.08, 0.34, 0.345)


def litter():
    """Scraps on the pavement and in the gutter."""
    tag('litter')
    rnd = random.Random(19)
    colours = ['e8e4d8', 'd8d0b8', 'c8302c', 'e8b030', '8a6a48', 'f4f4f0', '3a6a9a']
    for i in range(16):
        x, z = rnd.random() * 2.4 - 1.2, rnd.random() * 1.6 - 0.8
        a, s = rnd.random() * TAU, 0.025 + rnd.random() * 0.055
        pts = [(x + math.cos(a + TAU * k / 4) * s * (1.0 if k % 2 else 1.6), 0.008 + rnd.random() * 0.012, z + math.sin(a + TAU * k / 4) * s * (1.0 if k % 2 else 1.6)) for k in range(4)]
        mesh('d', u(rnd.choice(colours)), pts, [(0, 1, 2, 3), (3, 2, 1, 0)])
    turned(u('b8c0c8'), 0.3, 0.2, [(0.033, 0.0), (0.033, 0.11)], 6)


def freight():
    """Crates and cartons just set down off a van, and a hand truck."""
    tag('freight')
    rnd = random.Random(23)
    for x, y, z, w, h in ((-0.5, 0.0, 0.0, 0.56, 0.42), (0.1, 0.0, 0.08, 0.5, 0.5), (-0.46, 0.42, 0.02, 0.46, 0.36), (0.66, 0.0, -0.1, 0.42, 0.3), (0.12, 0.5, 0.06, 0.36, 0.28)):
        slab(u(rnd.choice(['a8865a', '987248', 'b8966a'])), x - w / 2, x + w / 2, y, y + h, z - w / 2, z + w / 2)
        slab(u('d8c8a0'), x - 0.04, x + 0.04, y + h, y + h + 0.006, z - w / 2, z + w / 2)
    for x in (1.0, 1.28):
        path(METAL, [(x, 0.08, 0.25), (x, 1.2, -0.02), (x, 1.34, -0.16)], 0.022, 4)
    slab(METAL, 0.98, 1.3, 0.06, 0.1, 0.22, 0.52)
    for x in (0.98, 1.3):
        turned(DARK, x, 0.16, [(0.09, 0.02), (0.09, 0.16)], 8)


def areaway():
    """The iron railing round the little front yard of a house: two metres forty of it."""
    tag('areaway')
    iron = u('22242a')
    for x in (-1.18, 1.18):
        slab(iron, x - 0.03, x + 0.03, 0.0, 1.06, -0.03, 0.03)
        ball(iron, x, 1.12, 0.0, 0.055)
    for y in (0.14, 0.86):
        slab(iron, -1.18, 1.18, y, y + 0.035, -0.018, 0.018)
    for i in range(13):
        x = -1.02 + i * 0.17
        slab(iron, x - 0.012, x + 0.012, 0.0, 0.98, -0.012, 0.012)


def binstore():
    """Three lidded bins stood out by the steps."""
    tag('binstore')
    for x, c, lid in ((-0.62, '3a3e46', '2c3038'), (0.0, '2e5a3a', '244a30'), (0.62, '2a4e86', '223f6e')):
        turned(u(c), x, 0.0, [(0.23, 0.02), (0.28, 0.86)], 9)
        turned(u(lid), x, 0.0, [(0.31, 0.86), (0.31, 0.92), (0.06, 0.98)], 9)
        slab(u('15161a'), x - 0.2, x - 0.12, 0.0, 0.14, -0.3, -0.2)


def playset():
    """A climbing tower for children: two decks, a little roof, a slide and a ladder."""
    tag('playset')
    post, red, blue, yellow = u('6a7078'), u('c8402c'), u('2a6ac8'), u('e8b030')
    for x in (-1.6, -0.2, 1.2):
        for z in (-0.7, 0.7):
            tube(post, (x, 0.0, z), (x, 2.0 if x > -1.6 else 2.9, z), 0.06, 0.06, 6)
    slab(u('8a6a48'), -1.66, -0.14, 1.34, 1.44, -0.76, 0.76)
    slab(u('8a6a48'), -0.2, 1.26, 0.94, 1.04, -0.76, 0.76)
    for z in (-0.73, 0.73):
        slab(blue, -1.62, -0.2, 1.9, 1.98, z - 0.03, z + 0.03)
        slab(yellow, -0.2, 1.22, 1.5, 1.58, z - 0.03, z + 0.03)
        for x in (-1.25, -0.9, -0.55, 0.15, 0.5, 0.85):
            low = 1.44 if x < -0.2 else 1.04
            tube(post, (x, low, z), (x, low + 0.5, z), 0.018, 0.018, 4)
    tube(post, (-1.6, 2.0, 0.7), (-1.6, 2.9, 0.7), 0.05, 0.05, 5)
    mesh('d', red, [(-1.85, 2.55, -0.95), (0.05, 2.55, -0.95), (-0.9, 3.2, 0.0), (-1.85, 2.55, 0.95), (0.05, 2.55, 0.95)],
         [(0, 2, 1), (1, 2, 4), (4, 2, 3), (3, 2, 0), (0, 1, 4, 3)])
    for z in (-0.34, 0.34):
        path(red, [(1.2, 1.2, z), (1.45, 1.05, z), (2.5, 0.35, z), (2.95, 0.28, z)], 0.04, 5)
    mesh('d', yellow, [(1.2, 1.02, -0.32), (1.2, 1.02, 0.32), (2.5, 0.22, 0.32), (2.5, 0.22, -0.32), (2.95, 0.2, 0.32), (2.95, 0.2, -0.32)],
         [(0, 1, 2, 3), (3, 2, 4, 5), (3, 2, 1, 0), (5, 4, 2, 3)])
    for i in range(5):
        y = 0.25 + i * 0.27
        tube(post, (-2.05 + i * 0.1, y, -0.3), (-2.05 + i * 0.1, y, 0.3), 0.025, 0.025, 4)
    for z in (-0.3, 0.3):
        tube(post, (-2.15, 0.0, z), (-1.6, 1.44, z), 0.035, 0.035, 5)


def swings():
    """Three swings on a frame."""
    tag('swings')
    frame = u('2c5a40')
    for x in (-2.0, 2.0):
        tube(frame, (x, 0.0, -0.9), (x, 2.5, 0.0), 0.07, 0.07, 6)
        tube(frame, (x, 0.0, 0.9), (x, 2.5, 0.0), 0.07, 0.07, 6)
    tube(frame, (-2.1, 2.5, 0.0), (2.1, 2.5, 0.0), 0.08, 0.08, 7)
    for x, sway in ((-1.2, 0.18), (0.0, -0.05), (1.2, 0.0)):
        for dx in (-0.22, 0.22):
            tube(METAL, (x + dx, 2.45, 0.0), (x + dx, 0.55, sway), 0.012, 0.012, 3)
        slab(u('22242a'), x - 0.28, x + 0.28, 0.5, 0.56, sway - 0.1, sway + 0.1)


reset()
for build in (playset, swings, areaway, binstore, shop_display, shop_grocer, shop_cafe, shop_shutter, fruitstand, flowerstand, halal, menuboard, hatch, shed, bike, bikedock, pipes, litter, freight):
    build()
export(OUT, normals=True, uvs=False)
print('wrote', OUT, os.path.getsize(OUT), 'bytes')
