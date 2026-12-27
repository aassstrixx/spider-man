"""The landmarks of the city, modelled with Blender.

    /opt/blender-venv/bin/python tools/blender/landmarks.py

Positions, footprints and heights come from the cooked city pack (open data);
every model is our own work. Old public monuments are suggested simply; where a
modern artwork stands in life there is a piece of our own design instead. No
names, logos or signs. Writes src/assets/models/landmarks.glb.
"""
import gzip
import json
import math
import os
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import Frame, circle, column, cyl, dome, export, figure, loft, panel, prism, reset, tag  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))


def index():
    raw = gzip.decompress(open(os.path.join(ROOT, 'src/assets/city/manhattan.pack'), 'rb').read())
    n = struct.unpack('<I', raw[:4])[0]
    return json.loads(raw[4:4 + n])


HEAD = index()
SIGHTS = {s['id']: s for s in HEAD['index']['sights']}


def place(id):
    """(frame, width, depth): the tightest upright rectangle round the footprint."""
    s = SIGHTS[id]
    ring = s['ring']
    if not ring:
        return Frame(s['x'], s['z']), 30, 30
    best = None
    for i in range(len(ring)):
        (ax, az), (bx, bz) = ring[i], ring[(i + 1) % len(ring)]
        a = math.atan2(bz - az, bx - ax)
        c, n = math.cos(a), math.sin(a)
        us = [x * c + z * n for x, z in ring]
        vs = [-x * n + z * c for x, z in ring]
        size = (max(us) - min(us)) * (max(vs) - min(vs))
        if best is None or size < best[0]:
            u, v = (max(us) + min(us)) / 2, (max(vs) + min(vs)) / 2
            best = (size, u * c - v * n, u * n + v * c, max(us) - min(us), max(vs) - min(vs), math.degrees(a))
    _, x, z, w, d, turn = best
    while turn > 45:
        turn -= 90
        w, d = d, w
    while turn <= -45:
        turn += 90
        w, d = d, w
    return Frame(x, z, turn), w, d


def turned(f):
    return math.degrees(math.atan2(f.s, f.c))


def out_of(g, u=0, v=1):
    """The world direction of a frame's own (u, v)."""
    x, z = g.at(u, v)
    return (x - g.x, z - g.z)


def on(g, u, y, v):
    x, z = g.at(u, v)
    return (x, y, z)


def arched(g, mat, u, v, half, foot, spring, sides=10, depth=0.12, face=1):
    """A round-headed opening standing in the plane v, facing +v (face=1) or -v."""
    pts = [(u - half, foot), (u + half, foot)] + [(u + half * math.cos(math.pi * i / sides), spring + half * math.sin(math.pi * i / sides)) for i in range(sides + 1)]
    panel(mat, [on(g, a, y, v) for a, y in pts], depth, out_of(g, 0, face))


def disc(g, mat, u, y, v, r, sides=24, depth=0.12, face=1):
    panel(mat, [on(g, u + r * math.cos(k * math.tau / sides), y + r * math.sin(k * math.tau / sides), v) for k in range(sides)], depth, out_of(g, 0, face))


WHITE = 'f13_e4e0d2'
STONE = 'p_d2c8b0'
PALE = 'p_e8e2d2'
DARK = 'p_3a3640'
COPPER = 'p_5a9a86'
SLATE = 'p_4c5462'
STEEL = 'p_b8c2cc'
GOLD = 'p_e0b040'
BRONZE = 'p_4a6a5a'
FLAGS = ('p_c8384a', 'p_2a6aa8', 'p_e0b040', 'p_3a8a5a')


def colonnade(f, u0, u1, v, y0, y1, count, r, mat=PALE):
    for i in range(count):
        x, z = f.at(u0 + (u1 - u0) * i / max(1, count - 1), v)
        column(mat, x, z, y0, y1, r)


def steps(f, u, v, wu, run, rise, count=8, mat=STONE):
    """Stairs going down from height `rise` at v to the ground at v + run."""
    for i in range(count):
        depth = run * (count - i) / count
        f.box(mat, u, v + depth / 2, rise * i / count, rise * (i + 1) / count, wu, depth)


def flag(x, z, high, colour, along=(1, 0)):
    cyl(STEEL, x, z, 0, high, 0.14, 0.08, 6, False)
    ax, az = along
    panel(colour, [(x, high - 0.2, z), (x + ax * 3, high - 0.6, z + az * 3), (x + ax * 3, high - 2.4, z + az * 3), (x, high - 2.2, z)], 0.05, (-az, ax))


# ---------------------------------------------------------------- towers

def empire():
    f, w, d = place('empire')
    lime = 'f13_d6ccb4'
    f.box(lime, 0, 0, 0, 24, w, d)
    f.box(STONE, 0, 0, 24, 25, w + 1, d + 1, False)
    f.box(lime, 0, 0, 24, 88, 92, 50)
    f.box(lime, 0, 0, 88, 110, 78, 44)
    f.box(lime, 0, 0, 110, 268, 62, 40)
    for s in (-1, 1):
        f.box(lime, s * 36, 0, 88, 200, 12, 30)
        f.box(STEEL, s * 14, 0, 110, 290, 3, 41.2, False)
        f.box(STEEL, s * 7, 0, 110, 298, 1.2, 40.6, False)
    f.box('f13x_d6ccb4', 0, 0, 268, 300, 50, 34)
    f.box('f13x_d6ccb4', 0, 0, 300, 320, 38, 28)
    f.box(STONE, 0, 0, 320, 327, 26, 22)
    f.cyl('g12_fff0d0', 0, 0, 327, 329, 11, 11, 16, False)
    f.cyl('f12x_c8d0dc', 0, 0, 327, 362, 8, 6.5, 16)
    for a in range(4):
        t = a * math.pi / 2
        x, z = f.at(9 * math.cos(t), 9 * math.sin(t))
        Frame(x, z, turned(f) + a * 90).taper(STEEL, 0, 0, 327, 355, 4, 1.4, 0.4, 1.0, False)
    f.cyl(STEEL, 0, 0, 362, 374, 6.5, 3, 16)
    f.cyl(STEEL, 0, 0, 374, 381, 3, 1.2, 12)
    f.cyl(STEEL, 0, 0, 381, 443, 0.9, 0.18, 8)
    for y in (392, 404, 416, 428):
        f.box(STEEL, 0, 0, y, y + 0.3, 3.2, 0.3, False)
        f.box(STEEL, 0, 0, y + 1, y + 1.3, 0.3, 3.2, False)
    f.cyl('g30_ff5048', 0, 0, 443, 444.5, 0.5, 0.5, 8, False)


def chrysler():
    f, w, d = place('chrysler')
    f.box(WHITE, 0, 0, 0, 62, w, d)
    f.box(WHITE, 0, 0, 62, 100, w * 0.72, d * 0.72)
    shaft = 'f12_cfd2d8'
    f.box(shaft, 0, 0, 100, 232, 30, 30)
    for s in (-1, 1):
        f.box(shaft, s * 17, 0, 100, 168, 6, 20)
        f.box(shaft, 0, s * 17, 100, 168, 20, 6)
    # the winged ornaments at the shoulders, of our own drawing
    for a in (-1, 1):
        for b in (-1, 1):
            f.taper(STEEL, a * 17, b * 17, 196, 201, 1.4, 1.4, 4.2, 4.2, False)
    # the crown: seven tiers of arches, each set in from the one below
    y, half = 232.0, 15.0
    for tier in range(7):
        rise = 12.5 - tier * 0.9
        f.box(STEEL, 0, 0, y, y + rise * 0.5, half * 1.75, half * 1.75)
        for face in range(4):
            g = Frame(f.x, f.z, turned(f) + face * 90)
            v = half * 0.875
            arc = [on(g, half * math.cos(math.pi * k / 12), y + rise * 1.45 * math.sin(math.pi * k / 12), v) for k in range(13)]
            panel(STEEL, arc, 0.5, out_of(g))
            # the lit triangular windows that fan out inside each arch
            for k in range(1, 10, 2):
                t = math.pi * k / 10
                tip = on(g, half * 0.84 * math.cos(t), y + rise * 1.22 * math.sin(t), v + 0.55)
                a0 = on(g, half * 0.42 * math.cos(t - 0.2), y + rise * 0.6 * math.sin(t - 0.2), v + 0.55)
                a1 = on(g, half * 0.42 * math.cos(t + 0.2), y + rise * 0.6 * math.sin(t + 0.2), v + 0.55)
                panel('g14_fff4cc', [a0, a1, tip], 0.08, out_of(g))
        y += rise * 0.78
        half *= 0.8
    f.cyl(STEEL, 0, 0, y, y + 16, half, 1.1, 8)
    f.cyl(STEEL, 0, 0, y + 16, 319, 0.8, 0.1, 6)


def wtc():
    f, w, d = place('wtc')
    half = min(w, d) / 2
    f.box('f14_8aa6c0', 0, 0, 0, 57, half * 2, half * 2)
    f.box(STEEL, 0, 0, 57, 58, half * 2 + 0.6, half * 2 + 0.6, False)
    # the eight long triangles: a square below turns into a square set on its corner above
    low = [f.at(a * half, b * half) for a, b in ((-1, -1), (0, -1), (1, -1), (1, 0), (1, 1), (0, 1), (-1, 1), (-1, 0))]
    r = half * 0.72
    high = [f.at(a, b) for a, b in ((-r / 2, -r / 2), (0, -r), (r / 2, -r / 2), (r, 0), (r / 2, r / 2), (0, r), (-r / 2, r / 2), (-r, 0))]
    loft('f9_7fa4c8', low, 57, high, 406)
    prism(STEEL, high, 406, 417)
    f.cyl(STEEL, 0, 0, 417, 424, 9, 9, 16)
    f.cyl('g20_ffffff', 0, 0, 424, 426, 10, 10, 20, False)
    f.cyl(STEEL, 0, 0, 424, 541, 1.6, 0.25, 8)
    for y in (450, 480, 510):
        f.cyl('g20_ffffff', 0, 0, y, y + 1.2, 1.9 - (y - 450) / 60, None, 8, False)


def flatiron():
    ring = SIGHTS['flatiron']['ring']
    cx, cz = sum(p[0] for p in ring) / len(ring), sum(p[1] for p in ring) / len(ring)

    def grown(by):
        out = []
        for x, z in ring:
            k = 1 + by / max(8, math.hypot(x - cx, z - cz))
            out.append((cx + (x - cx) * k, cz + (z - cz) * k))
        return out

    prism('f10_c8b490', ring, 0, 16)
    prism(STONE, grown(0.7), 16, 17.2, False)
    prism('f1_d0bc98', ring, 16, 70)
    prism(STONE, grown(0.9), 70, 71.4, False)
    prism('f10_d8c8a8', ring, 70, 86)
    prism(STONE, grown(2.2), 86, 87.6, False)
    prism(STONE, grown(1.2), 87.6, 92)


def rockefeller():
    f, w, d = place('rockefeller')
    long = max(w, d)
    lim = 'f12_d2c6ae'
    # a thin slab that steps down toward its west end
    f.box(lim, long * 0.12, 0, 0, 259, long * 0.46, 26)
    f.box(lim, long * 0.12, 0, 0, 238, long * 0.55, 34)
    f.box(lim, -long * 0.2, 0, 0, 196, long * 0.22, 30)
    f.box(lim, -long * 0.34, 0, 0, 150, long * 0.18, 34)
    f.box(lim, 0, 0, 0, 34, long, min(w, d))
    f.box(STONE, long * 0.12, 0, 259, 262, long * 0.46, 27, False)
    f.box('g10_ffe8c0', long * 0.12, 0, 262, 262.6, long * 0.4, 22, False)
    # before it: a golden ornament of our own design, and poles of plain colours
    px, pz = f.at(long / 2 + 18, 0)
    cyl(STONE, px, pz, 0, 1.2, 5, 5, 16)
    for i in range(3):
        r = 2.6 - i * 0.5
        ring = [(px + r * math.cos(k * math.tau / 20), 2.2 + i * 1.3 + r * math.sin(k * math.tau / 20), pz) for k in range(20)]
        panel(GOLD, ring, 0.35, (math.sin(i * 1.1), math.cos(i * 1.1)))
    cyl(GOLD, px, pz, 1.2, 7.5, 0.5, 0.15, 8, False)
    for s in (-1, 1):
        for k in range(6):
            x, z = f.at(long / 2 + 8 + k * 5, s * 15)
            flag(x, z, 14, FLAGS[k % 4])


def woolworth():
    f, w, d = place('woolworth')
    f.box('f13_ddd6c2', 0, 0, 0, 116, w, d)
    f.box(STONE, 0, 0, 116, 118, w + 1.6, d + 1.6, False)
    f.box('f12_ddd6c2', 0, 0, 118, 180, 26, 26)
    f.box('f12_ddd6c2', 0, 0, 180, 198, 21, 21)
    f.box(STONE, 0, 0, 198, 200, 23, 23, False)
    for a in (-1, 1):
        for b in (-1, 1):
            f.cyl(STONE, a * 12, b * 12, 118, 190, 2.2, 2, 8)
            f.cyl(COPPER, a * 12, b * 12, 190, 204, 2.2, 0.1, 8)
            f.cyl(COPPER, a * 9.5, b * 9.5, 198, 211, 1.3, 0.1, 6)
    f.taper(COPPER, 0, 0, 200, 232, 21, 21, 5, 5)
    f.cyl('g12_ffe8b0', 0, 0, 232, 235, 2.6, 2.6, 8, False)
    f.cyl(COPPER, 0, 0, 232, 244, 2.4, 0.1, 8)


def municipal():
    f, w, d = place('municipal')
    long, deep = max(w, d), min(w, d)
    g = Frame(f.x, f.z, turned(f) + (0 if w >= d else 90))
    lim = 'f13_d8d2c0'
    g.box(lim, 0, 0, 0, 100, long * 0.52, deep * 0.6)
    for s in (-1, 1):
        g.box(lim, s * long * 0.36, 0, 0, 100, long * 0.28, deep * 0.9)
    g.box(STONE, 0, 0, 100, 103, long, deep * 0.62, False)
    g.box(lim, 0, 0, 103, 122, 26, 26)
    for k in range(12):
        t = k * math.tau / 12
        x, z = g.at(9 * math.cos(t), 9 * math.sin(t))
        column(PALE, x, z, 122, 136, 0.9, False)
    g.cyl(STONE, 0, 0, 122, 136, 7, 7, 16)
    g.cyl(PALE, 0, 0, 136, 140, 10, 10, 16)
    g.cyl(lim, 0, 0, 140, 156, 5.5, 4.5, 12)
    dome(STONE, g.x, g.z, 156, 4.5, 5, 12, 3)
    figure(GOLD, g.x, 161, g.z, 4.4, arm=(1, 0))


def un():
    f, w, d = place('un')
    L, T = max(w, d), min(w, d)
    g = Frame(f.x, f.z, turned(f) + (0 if w >= d else 90))
    g.box('f14_5a9a9a', 0, 0, 0, 154, L - 3, T)
    for s in (-1, 1):
        g.box(PALE, s * (L / 2 - 0.75), 0, 0, 155.5, 1.5, T + 0.6)
    g.box(STEEL, 0, 0, 154, 157, L * 0.7, T * 0.6)
    # the assembly hall beside it: a long low shell that dips in the middle
    h = Frame(f.x + 8, f.z - 110)
    for k in range(10):
        v = -45 + k * 10
        high = 16 + 9 * (((k - 4.5) / 4.5) ** 2)
        h.box(PALE, 0, v, 0, high, 40 - 6 * math.sin(k / 9 * math.pi), 10)
    dome(STONE, h.x, h.z, 16, 9, 7, 16, 3)
    for k in range(24):
        flag(f.x - 62, f.z - 140 + k * 8, 11, FLAGS[k % 4], (0, 1))


# ---------------------------------------------------------------- halls

def grandcentral():
    f, w, d = place('grandcentral')
    lim = 'p_d8ccae'
    f.box('f1_d4c6a4', 0, -2, 0, 30, w, d - 6)
    # the south front: three great arched windows between paired columns
    front = d / 2 - 2
    wide = min(w, 64)
    f.box(lim, 0, front - 2, 0, 34, wide - 2, 6)
    face = front + 1.05
    for k in (-1, 0, 1):
        u = k * 19
        arched(f, 'g7_ffd890', u, face, 6, 8, 22)
        for m in range(-2, 3):
            f.box(DARK, u + m * 2.4, face + 0.2, 8, 27, 0.22, 0.22, False)
        for y in (13, 18, 23):
            f.box(DARK, u, face + 0.2, y, y + 0.22, 12, 0.22, False)
    for u in (-29, -27, -11, -8.6, 8.6, 11, 27, 29):
        x, z = f.at(u, front + 2)
        column(PALE, x, z, 8, 30, 1.2)
    f.box(lim, 0, front + 0.5, 0, 8, wide, 4, False)
    for k in (-1, 0, 1):
        f.box('g5_ffc878', k * 12, front + 2.55, 0.2, 5, 6, 0.1, False)
    f.box(lim, 0, front, 30, 33, wide, 7)
    # the clock under its figures
    disc(f, GOLD, 0, 36, front + 3.0, 3, depth=0.5)
    disc(f, 'g8_fff4d8', 0, 36, front + 3.55, 2.4, depth=0.05)
    panel(DARK, [on(f, a, y, front + 3.7) for a, y in ((-0.12, 36), (0.12, 36), (0.12, 38), (-0.12, 38))], 0.05, out_of(f))
    panel(DARK, [on(f, a, y, front + 3.7) for a, y in ((0, 35.9), (1.5, 35.9), (1.5, 36.1), (0, 36.1))], 0.05, out_of(f))
    x, z = f.at(0, front + 2.4)
    figure(PALE, x, 39, z, 3.2, arm=(1, 0))
    for s in (-1, 1):
        x, z = f.at(s * 4.5, front + 2.4)
        figure(PALE, x, 33, z, 2.6)
    f.gable(COPPER, 0, -2, 30, 38, w - 16, d - 20)


def library():
    f, w, d = place('library')
    lim = 'f13_e2ddcc'
    f.box(lim, -3, 0, 0, 24, w - 14, d)
    f.box(PALE, -3, 0, 24, 26.5, w - 12, d + 2, False)
    f.box(PALE, -3, 0, 26.5, 30, w - 30, d - 30)
    # it looks east on to the avenue (in g, u runs along the front, v out of it)
    g = Frame(*f.at(w / 2 - 10, 0), turn=turned(f) - 90)
    g.box(lim, 0, 2, 0, 6, 46, 9)
    steps(g, 0, 6.5, 40, 9, 6, 9)
    colonnade(g, -18, 18, 5.6, 6, 20, 10, 0.85)
    g.box(PALE, 0, 3, 20, 23, 42, 8)
    for k in (-1, 0, 1):
        arched(g, 'g6_ffd890', k * 9, 2.2, 3, 6, 14, 8)
    g.gable(PALE, 0, 3, 23, 29, 30, 8)
    # the two lions on their plinths, lying with heads up
    for s in (-1, 1):
        u = s * 24
        tawny = 'p_d8c4a0'
        g.box(STONE, u, 14, 0, 2.2, 3.4, 6)
        g.box(tawny, u, 13.4, 2.2, 3.6, 1.7, 3.6, False)
        g.box(tawny, u, 15.4, 2.8, 4.6, 1.6, 1.4, False)
        x, z = g.at(u, 15.8)
        dome(tawny, x, z, 4.3, 1.05, 1.0, 10, 3, False)
        dome(tawny, x, z, 3.6, 1.3, 1.2, 10, 3, False)
        for p in (-0.5, 0.5):
            g.box(tawny, u + p, 16.4, 2.2, 2.7, 0.55, 2.2, False)


def patrick():
    f, w, d = place('patrick')
    L, T = max(w, d), min(w, d)
    # the nave runs east and west, the doors and spires on the avenue (west)
    g = Frame(f.x, f.z, turned(f) + (0 if w >= d else 90))
    mat = 'f10_e0dccc'
    g.box(mat, 6, 0, 0, 30, L - 16, T * 0.56)
    for s in (-1, 1):
        g.box(mat, 6, s * T * 0.36, 0, 17, L - 16, T * 0.16)
        g.box(mat, 10, s * T * 0.36, 0, 30, 14, T * 0.28)
        for k in range(7):
            u = -L / 2 + 18 + k * (L - 26) / 7
            g.box(PALE, u, s * T * 0.46, 0, 19, 1.1, 2.2, False)
            g.cyl(PALE, u, s * T * 0.46, 19, 25, 0.7, 0.05, 6, False)
    g.gable(SLATE, 6, 0, 30, 46, L - 16, T * 0.58)
    g.gable(SLATE, 10, 0, 30, 46, 14, T, False)
    g.box(mat, -L / 2 + 5, 0, 0, 38, 8, T * 0.5)
    g.gable(PALE, -L / 2 + 5, 0, 38, 50, 8, T * 0.4)
    for s in (-1, 1):
        v = s * T * 0.34
        u = -L / 2 + 6
        g.box(mat, u, v, 0, 52, 10, 10)
        g.cyl(mat, u, v, 52, 66, 5.2, 4.2, 8)
        g.cyl(PALE, u, v, 66, 100, 4.2, 0.1, 8)
        for a in (-1, 1):
            for b in (-1, 1):
                g.cyl(PALE, u + a * 4.4, v + b * 4.4, 52, 62, 0.8, 0.05, 6, False)
    # the rose window and the pointed doors, on the west face
    west = Frame(g.x, g.z, turned(g) + 90)
    disc(west, 'g12_c890ff', 0, 26, L / 2 - 0.95, 4.6, 16)
    for k in range(8):
        a = k * math.pi / 8
        panel(PALE, [on(west, 4.7 * math.cos(a) * s - 0.12 * math.sin(a), 26 + 4.7 * math.sin(a) * s + 0.12 * math.cos(a), L / 2 - 0.78) for s in (-1, 1)]
              + [on(west, 4.7 * math.cos(a) * s + 0.12 * math.sin(a), 26 + 4.7 * math.sin(a) * s - 0.12 * math.cos(a), L / 2 - 0.78) for s in (1, -1)], 0.06, out_of(west))
    for u, wide, high, v in ((0, 3.4, 12, L / 2 - 0.95), (-T * 0.34, 1.8, 7, L / 2 - 0.95), (T * 0.34, 1.8, 7, L / 2 - 0.95)):
        panel('g5_ffc878', [on(west, a, y, v) for a, y in ((u - wide, 0), (u + wide, 0), (u + wide, high * 0.66), (u, high), (u - wide, high * 0.66))], 0.12, out_of(west))


def trinity():
    f, w, d = place('trinity')
    L, T = max(w, d), min(w, d)
    g = Frame(f.x, f.z, turned(f) + (0 if w >= d else 90))
    mat = 'f10_8a5c48'
    brown = 'p_8a5c48'
    g.box(mat, 4, 0, 0, 20, L - 18, T * 0.5)
    for s in (-1, 1):
        g.box(mat, 4, s * T * 0.31, 0, 11, L - 18, T * 0.13)
        for k in range(6):
            u = -L / 2 + 17 + k * (L - 24) / 6
            g.cyl(brown, u, s * T * 0.39, 11, 16, 0.55, 0.05, 6, False)
    g.gable('p_5a3a34', 4, 0, 20, 30, L - 18, T * 0.52)
    u = -L / 2 + 7
    g.box(mat, u, 0, 0, 36, 12, 12)
    g.cyl(mat, u, 0, 36, 50, 6.4, 5, 8)
    g.cyl(brown, u, 0, 50, 85, 4.8, 0.1, 8)
    for a in (-1, 1):
        for b in (-1, 1):
            g.cyl(brown, u + a * 5.4, b * 5.4, 36, 47, 0.9, 0.05, 6, False)
    # the churchyard's old stones
    for i in range(46):
        x, z = g.at(-L / 2 + 8 + (i * 7.3) % (L - 10), (T * 0.56 + (i % 3) * 2.4) * (1 if i % 2 else -1))
        Frame(x, z, (i * 37) % 30 - 15).box('p_8a8890', 0, 0, 0, 0.8 + (i % 3) * 0.25, 0.7, 0.18, False)


def temple(g, wide, depth, cols, high, mat, statue=False):
    """A classical front looking along +v of `g`: steps, columns, architrave, pediment."""
    g.box(mat, 0, -4, 0, high, wide, depth - 8)
    front = depth / 2 - 8
    g.box(STONE, 0, front + 2.5, 0, 4.5, wide * 0.94, 5)
    steps(g, 0, front + 5, wide * 0.94, 4.5, 4.5, 7)
    colonnade(g, -wide * 0.42, wide * 0.42, front + 3, 4.5, high - 3, cols, 0.95)
    g.box(PALE, 0, front + 2.2, high - 3, high, wide * 0.94, 5.4)
    g.gable(PALE, 0, front + 2.2, high, high + 5.5, wide * 0.94, 5.4)
    for k in range(-2, 3):
        g.box('g4_ffd890', k * wide * 0.16, front + 0.05, 5.5, 11, 2.4, 0.2, False)
    if statue:
        g.box(STONE, 0, front + 8.5, 0, 4.6, 2.4, 2.4)
        x, z = g.at(0, front + 8.5)
        figure(BRONZE, x, 4.6, z, 2.6, arm=out_of(g))


def exchange():
    f, w, d = place('exchange')
    # its columns look west down on to the broad street
    g = Frame(f.x, f.z, turned(f) + 90)
    temple(g, d, w, 6, 30, 'f13_e0dccc')
    g.box('f13_c8c4b8', 0, -4, 30, 44, d - 8, w - 14)


def federal():
    f, w, d = place('federal')
    # it faces north up the narrow street in life's grid; the portico turns to the wall street front
    wide, depth = min(w, d), max(w, d)
    g = Frame(f.x, f.z, turned(f) + (0 if d >= w else 90))
    temple(g, wide, depth, 8, 19, 'f13_dcd8ca', statue=True)


def cityhall():
    f, w, d = place('cityhall')
    mat = 'f10_e8e4d8'
    f.box(mat, 0, -3, 0, 18, 30, d - 6)
    for s in (-1, 1):
        f.box(mat, s * (w / 2 - 10), 0, 0, 18, 20, d)
    f.box(PALE, 0, 0, 18, 20, w + 1.6, d + 1.6, False)
    f.box('p_9aa0a8', 0, -2, 20, 22, w - 6, d - 8)
    steps(f, 0, d / 2 - 6, 30, 8, 3, 6)
    colonnade(f, -13, 13, d / 2 - 4, 3, 12, 10, 0.6)
    f.box(PALE, 0, d / 2 - 5, 12, 13.6, 29, 3)
    f.box(mat, 0, 0, 20, 27, 14, 14)
    f.cyl(PALE, 0, 0, 27, 33, 5.6, 5.6, 16)
    for k in range(10):
        x, z = f.at(5.9 * math.cos(k * math.tau / 10), 5.9 * math.sin(k * math.tau / 10))
        column(PALE, x, z, 27, 33, 0.45, False)
    f.cyl(PALE, 0, 0, 33, 36, 3.6, 3.6, 12)
    dome(COPPER, f.x, f.z, 36, 3.6, 3.2, 14, 3)
    figure(PALE, f.x, 39, f.z, 2.2, arm=(0, 1))


def washington():
    s = SIGHTS['washington']
    f = Frame(s['x'], s['z'])
    mat = 'p_e6e0d0'
    for side in (-1, 1):
        f.box(mat, side * 6.6, 0, 0, 14.2, 5.4, 6.4)
        f.box(PALE, side * 6.6, 0, 0, 1.6, 6.0, 7.0, False)
        f.box(PALE, side * 6.6, 3.4, 2.6, 8.8, 2.4, 0.5, False)
        x, z = f.at(side * 6.6, 4.0)
        figure(STONE, x, 2.8, z, 2.8)
    # the round arch between the piers, as voussoirs
    R = 4.0
    pieces = 14
    for i in range(pieces):
        a, b = math.pi * i / pieces, math.pi * (i + 1) / pieces
        pa, pb = (R * math.cos(a), 10 + R * math.sin(a)), (R * math.cos(b), 10 + R * math.sin(b))
        panel(mat, [on(f, u, y, -3.2) for u, y in ((pa[0], pa[1]), (pa[0], 14.3), (pb[0], 14.3), (pb[0], pb[1]))], 6.4, (0, 1))
    f.box(mat, 0, 0, 14.2, 17, 19, 6.6)
    f.box(PALE, 0, 0, 17, 18.2, 20.4, 7.6)
    f.box(mat, 0, 0, 18.2, 22, 18, 6)
    f.box(PALE, 0, 0, 22, 23.4, 19.4, 7)


def met():
    f, w, d = place('met')
    W, D = min(w, 120), min(d, 300)
    mat = 'f10_d8d0ba'
    # the long front looks east across the avenue
    f.box(mat, -6, 0, 0, 22, W - 24, D * 0.96)
    f.box(PALE, -6, 0, 22, 24, W - 22, D * 0.97, False)
    for s in (-1, 1):
        f.box(mat, -6, s * D * 0.36, 22, 27, W * 0.5, D * 0.2)
        f.gable(COPPER, -6, s * D * 0.36, 27, 33, W * 0.5, D * 0.2, False)
    g = Frame(*f.at(W / 2 - 18, 0), turn=turned(f) - 90)
    g.box(mat, 0, 0, 0, 30, 56, 8)
    g.box(STONE, 0, 5.5, 0, 6, 60, 4)
    steps(g, 0, 7.5, 70, 14, 6, 10)
    for k in (-1, 0, 1):
        arched(g, 'g7_ffd890', k * 15, 4.1, 5, 7, 19)
    for u in (-22.5, -20, -7.5, 7.5, 20, 22.5):
        x, z = g.at(u, 5.6)
        column(PALE, x, z, 6, 27, 1.1)
        g.box(PALE, u, 5.6, 27, 31, 2.2, 2.2, False)
    g.box(PALE, 0, 2, 28, 31, 54, 10)
    x, z = f.at(-W / 2 + 10, 0)
    dome('f9_8ab0c0', x, z, 24, 12, 9, 8, 2)


def guggenheim():
    s = SIGHTS['guggenheim']
    f = Frame(s['x'] - 6, s['z'])
    cream = 'p_efe9da'
    # the rotunda: rings that widen as they rise, a band of light between each
    f.box(cream, 4, 4, 0, 4, 40, 34)
    r, y = 13.0, 4.0
    x, z = f.at(0, 6)
    for i in range(5):
        cyl('g5_fff2d0', x, z, y, y + 1.2, r - 1.6, r - 1.4, 28)
        cyl(cream, x, z, y + 1.2, y + 4.4, r, r + 1.0, 28)
        y += 4.4
        r += 1.5
    dome('f9_a8c8d8', x, z, y, 9, 3.5, 12, 2)
    f.cyl(cream, 6, -14, 0, 18, 8, 8, 20)
    f.box('f14_d8d2c4', 17, 4, 0, 36, 10, 30)


def garden():
    f, w, d = place('garden')
    R = min(w, d) / 2 - 2
    x, z = f.x, f.z
    cyl('f10_b0aaa0', x, z, 0, 10, R * 0.96, R * 0.96, 40)
    cyl('f9_a89880', x, z, 10, 36, R * 0.92, R * 0.92, 40)
    for k in range(40):
        t = k * math.tau / 40
        Frame(x + R * 0.945 * math.cos(t), z + R * 0.945 * math.sin(t), math.degrees(t)).box(STONE, 0, 0, 0, 39, 2.4, 2.0, False)
    cyl('g9_ffe0a0', x, z, 36, 37.4, R * 0.96, R * 0.96, 40, False)
    cyl(PALE, x, z, 37.4, 41, R * 0.98, R * 0.98, 40)
    cyl('p_b8b4ac', x, z, 41, 44.5, R * 0.9, R * 0.45, 40)


def ellis():
    f, w, d = place('ellis')
    mat = 'f2_a8503c'
    g = Frame(f.x + 20, f.z - 40, turned(f))
    g.box(mat, 0, 0, 0, 20, 100, 36)
    g.box(PALE, 0, 0, 20, 21.5, 102, 38, False)
    g.gable(COPPER, 0, 0, 21.5, 28, 64, 34)
    for a in (-1, 1):
        for b in (-1, 1):
            u, v = a * 26, b * 17
            g.box(mat, u, v, 0, 34, 9, 9)
            g.box(PALE, u, v, 34, 36, 11, 11)
            x, z = g.at(u, v)
            dome(COPPER, x, z, 36, 4.6, 6.5, 8, 3)
            cyl(COPPER, x, z, 42, 47, 0.8, 0.05, 6, False)
    for k in (-1, 0, 1):
        arched(g, 'g6_ffd890', k * 12, 18.1, 4, 2, 12, 8)
    for s in (-1, 1):
        g.box(mat, s * 66, 8, 0, 13, 34, 26)
        g.gable(COPPER, s * 66, 8, 13, 18, 34, 26)


def liberty():
    f, _, _ = place('liberty')
    x, z = f.x, f.z
    green, fold = 'p_6fc0a4', 'p_5aa890'
    # the star fort, the stepped base and the pedestal
    star = []
    for i in range(22):
        t = i * math.tau / 22
        r = 46 if i % 2 == 0 else 31
        star.append((x + r * math.cos(t), z + r * math.sin(t)))
    for i in range(22):
        prism('p_b8ac94', [(x, z), star[i], star[(i + 1) % 22]], 0, 9)
    cyl('p_8aa870', x, z, 9, 9.4, 25, 25, 22)
    f.box('p_c8bca4', 0, 0, 9, 20, 24, 24)
    f.taper('p_d0c4ac', 0, 0, 20, 41, 19, 19, 15, 15)
    f.box(PALE, 0, 0, 41, 43, 18, 18)
    f.box('p_c8bca4', 0, 0, 43, 47, 13, 13)
    for k in (-1, 1):
        for u in (-4, 0, 4):
            f.box(DARK, u, k * 8.3, 30, 36, 2, 0.4, False)
            f.box(DARK, k * 8.3, u, 30, 36, 0.4, 2, False)
    # the figure: a robe in falling folds, facing south over the harbour
    base = 47
    cyl(green, x, z, base, base + 10, 5.4, 4.2, 14)
    cyl(green, x, z, base + 10, base + 22, 4.2, 3.4, 14)
    cyl(green, x, z, base + 22, base + 27, 3.4, 3.9, 12)
    cyl(green, x, z, base + 27, base + 30, 3.9, 1.6, 12)
    for k in range(11):
        t = k * math.tau / 11
        loft(fold, circle(x + 5 * math.cos(t), z + 5 * math.sin(t), 0.9, 6), base, circle(x + 3 * math.cos(t + 0.5), z + 3 * math.sin(t + 0.5), 0.45, 6), base + 25, False)
    cyl(green, x, z, base + 30, base + 31.6, 1.1, 1.0, 10, False)
    cyl(green, x, z, base + 30.8, base + 33, 1.6, 1.9, 12, False)
    dome(green, x, z, base + 33, 1.9, 1.4, 12, 3, False)
    for k in range(7):
        t = math.pi * (0.08 + 0.84 * k / 6)
        root = (x + 1.8 * math.cos(t), base + 33.2 + 0.9 * math.sin(t), z + 0.4)
        tip = (x + 4.4 * math.cos(t), base + 33.6 + 3.4 * math.sin(t), z + 0.4)
        panel(green, [(root[0] - 0.35, root[1], root[2]), tip, (root[0] + 0.35, root[1], root[2])], 0.3, (0, 1))
    # the raised arm and the torch with its gilded flame
    loft(green, circle(x - 3.0, z, 1.25, 8), base + 28, circle(x - 5.8, z, 0.85, 8), base + 38, False)
    loft(green, circle(x - 5.8, z, 0.85, 8), base + 38, circle(x - 6.6, z, 0.6, 8), base + 43, False)
    cyl(green, x - 6.6, z, base + 43, base + 44.6, 0.7, 1.7, 10, False)
    cyl(green, x - 6.6, z, base + 44.6, base + 45.2, 1.9, 1.9, 12)
    cyl('g18_ffc040', x - 6.6, z, base + 45.2, base + 47.4, 1.0, 1.35, 8, False)
    cyl('g24_ffd060', x - 6.6, z, base + 47.4, base + 49.8, 1.35, 0.1, 8, False)
    # the tablet held in the other arm
    loft(green, circle(x + 3.0, z, 1.1, 8), base + 27, circle(x + 3.6, z + 2.0, 0.7, 8), base + 21, False)
    panel(fold, [(x + 2.6, base + 18, z + 2.4), (x + 6.0, base + 19, z + 1.0), (x + 5.4, base + 27, z + 0.4), (x + 2.0, base + 26, z + 1.8)], 0.8, (0.35, 0.94))


# ---------------------------------------------------------------- in the park

def height(x, z):
    """The park's ground at a point, from its terrain grid."""
    t = HEAD['park']['terrain']
    u, v = (x - t['x0']) / t['cell'], (z - t['z0']) / t['cell']
    i, j = int(u), int(v)
    if i < 0 or j < 0 or i >= t['nx'] - 1 or j >= t['nz'] - 1:
        return 0.0
    fu, fv = u - i, v - j

    def h(a, b):
        return t['h'][b * t['nx'] + a] / 10

    return max(0.0, h(i, j) * (1 - fu) * (1 - fv) + h(i + 1, j) * fu * (1 - fv) + h(i, j + 1) * (1 - fu) * fv + h(i + 1, j + 1) * fu * fv)


def belvedere():
    s = SIGHTS['belvedere']
    f = Frame(s['x'], s['z'])
    y = height(s['x'], s['z'])
    f.box('p_8c8478', 0, 0, 0, y + 3, 26, 20)
    f.box('p_a09888', 2, 1, y + 3, y + 10, 12, 9)
    f.gable(SLATE, 2, 1, y + 10, y + 13.5, 12, 9)
    f.cyl('p_a09888', -7, -4, y + 3, y + 18, 3.6, 3.4, 10)
    f.cyl(SLATE, -7, -4, y + 18, y + 25, 4.2, 0.1, 10)
    for k in range(16):
        u, v = -12.2 + (k % 8) * 24.4 / 7, -9.7 if k < 8 else 9.7
        f.box('p_8c8478', u, v, y + 3, y + 4.2, 1.6, 0.6, False)
    for u in (-1.5, 2, 5.5):
        f.box('g6_ffd890', u, 5.55, y + 5, y + 8, 1.2, 0.1, False)


def bethesda():
    s = SIGHTS['bethesda']
    f = Frame(s['x'], s['z'])
    y = height(s['x'], s['z'])
    x, z = f.x, f.z
    stone = 'p_cbb892'
    cyl('p_a89878', x, z, 0, y + 0.25, 17, 17, 28)
    cyl(stone, x, z, y, y + 1.0, 8.4, 8.6, 24)
    cyl('g3_58c8d8', x, z, y + 0.9, y + 1.08, 7.8, 7.8, 24, False)
    cyl(stone, x, z, y + 1.0, y + 3.2, 1.5, 1.0, 10)
    cyl(stone, x, z, y + 3.2, y + 3.8, 3.4, 3.8, 18)
    cyl('g3_58c8d8', x, z, y + 3.75, y + 3.86, 3.5, 3.5, 18, False)
    cyl(stone, x, z, y + 3.8, y + 5.6, 0.8, 0.6, 8)
    cyl(stone, x, z, y + 5.6, y + 6.0, 1.6, 1.8, 14, False)
    figure(BRONZE, x, y + 6.0, z, 1.9, arm=(0, -1))
    for side in (-1, 1):
        panel(BRONZE, [(x + side * 0.3, y + 8.3, z - 0.2), (x + side * 2.8, y + 10.2, z - 0.5), (x + side * 3.0, y + 8.6, z - 0.5), (x + side * 0.4, y + 7.4, z - 0.2)], 0.14, (0, 1))
    # the carved stair walls up to the drive, to the south
    for side in (-1, 1):
        f.box(stone, side * 14, 22, 0, y + 4.2, 3, 16)
        for k in range(8):
            f.box(stone, side * 10, 16 + k * 1.3, 0, y + 0.55 * (k + 1), 5, 1.3)
        f.cyl(PALE, side * 14, 13, y + 4.2, y + 6, 0.9, 0.5, 8, False)


def bowbridge():
    s = SIGHTS['bowbridge']
    lines = HEAD['park']['lines']
    # its own deck line from the survey, if there is one close by
    deck = None
    for key in ('bridgedeck', 'path'):
        for line in lines.get(key, []):
            p = line['p']
            mx, mz = sum(q[0] for q in p) / len(p), sum(q[1] for q in p) / len(p)
            d = math.hypot(mx - s['x'], mz - s['z'])
            if d < 22 and (deck is None or d < deck[0]):
                deck = (d, p)
        if deck:
            break
    turn = 0.0
    if deck:
        a, b = deck[1][0], deck[1][-1]
        turn = math.degrees(math.atan2(b[1] - a[1], b[0] - a[0]))
    f = Frame(s['x'], s['z'], turn)
    base = height(s['x'], s['z'])
    span, n = 27.0, 18
    iron = 'p_e8e0cc'

    def h(u):
        return base + 0.1 + 2.4 * math.cos(u / span * math.pi)

    for i in range(n):
        u0, u1 = -span / 2 + span * i / n, -span / 2 + span * (i + 1) / n
        mid = (u0 + u1) / 2
        for side in (-1, 1):
            panel(iron, [on(f, u0, h(u0) - 0.7, side * 2.6), on(f, u1, h(u1) - 0.7, side * 2.6), on(f, u1, h(u1), side * 2.6), on(f, u0, h(u0), side * 2.6)], 0.3, out_of(f, 0, side))
            f.box(iron, mid, side * 2.7, h(mid) + 1.0, h(mid) + 1.18, span / n + 0.05, 0.28, False)
            f.box(iron, u0, side * 2.7, h(u0), h(u0) + 1.0, 0.16, 0.2, False)
        f.box('p_8a6a4a', mid, 0, h(mid) - 0.35, h(mid), span / n + 0.02, 5.2)


ALL = [empire, chrysler, wtc, flatiron, rockefeller, woolworth, municipal, un, grandcentral, library, patrick, trinity,
       exchange, federal, cityhall, washington, met, guggenheim, garden, ellis, liberty, belvedere, bethesda, bowbridge]

reset()
for build in ALL:
    tag(build.__name__)
    build()
out = os.path.join(ROOT, 'src/assets/models/landmarks.glb')
os.makedirs(os.path.dirname(out), exist_ok=True)
export(out)
print('wrote', out, os.path.getsize(out), 'bytes')
