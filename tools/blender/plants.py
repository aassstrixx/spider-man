"""Everything that grows in the city, and the small things that stand among it,
all of our own design, exported for the game.

    /opt/blender-venv/bin/python tools/blender/plants.py

As in street.py each model stands at the origin facing +z and is tagged with the
name of the prop it stands for. Leaf work ('l_') is tinted by the game, so it is
modelled in greys; anything that keeps its own colour on a tinted plant is 'k_'.
"""
import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import export, mesh, prism, reset, tag  # noqa: E402
from foliage import box, core, leaves, path, tube, turned, unwrap  # noqa: E402
from mathutils import Vector  # noqa: E402

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'src', 'assets', 'models', 'plants.glb')
TAU = math.tau
LEAF = ['ffffff', 'dcdcdc', 'b4b4b4']
PETALS = ['d8405a', 'e8b030', 'f0ece4', '9a5ac0', 'e86a30']


def k(hex6):
    return 'k_' + hex6


def card(shade, centre, u, v, rnd=None):
    """One leaf card with corners centre -u -v .. -u +v."""
    c, u, v = Vector(centre), Vector(u), Vector(v)
    pts = [c - u - v, c + u - v, c + u + v, c - u + v]
    unwrap(mesh('d', 'l_' + shade, [tuple(q) for q in pts], [(0, 1, 2, 3)]), [(0, 0), (1, 0), (1, 1), (0, 1)])


def blade(mat, x, z, h, lean, turn, w=0.03, y=0.0):
    """A grass blade: a narrow bent sliver, two triangles and a tip."""
    dx, dz = math.cos(turn), math.sin(turn)
    px, pz = -dz * w, dx * w
    mid = (x + dx * lean * 0.35, y + h * 0.62, z + dz * lean * 0.35)
    tip = (x + dx * lean, y + h, z + dz * lean)
    verts = [(x - px, y, z - pz), (x + px, y, z + pz), (mid[0] + px * 0.6, mid[1], mid[2] + pz * 0.6),
             (mid[0] - px * 0.6, mid[1], mid[2] - pz * 0.6), tip]
    mesh('d', mat, verts, [(0, 1, 2, 3), (3, 2, 4)])


def flower(x, y, z, r, colour, rnd):
    """A bloom: a small raised four-sided head."""
    a = rnd.random() * TAU
    ring = [(x + math.cos(a + TAU * i / 4) * r, y, z + math.sin(a + TAU * i / 4) * r) for i in range(4)]
    mesh('d', k(colour), ring + [(x, y + r * 0.5, z)], [(0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4)])


def shrub():
    tag('shrub_far')
    core(0, 0.45, 0, 0.62, 'cccccc', random.Random(2), 4, 6, 0.9)
    tag('shrub~leaf')
    leaves_at = [((0, 0.46, 0), 0.5), ((0.28, 0.34, 0.16), 0.32), ((-0.3, 0.36, -0.12), 0.34), ((0.02, 0.66, -0.1), 0.3)]
    rnd = random.Random(3)
    for (cx, cy, cz), r in leaves_at:
        core(cx, cy, cz, r, LEAF[2], rnd, 4, 6, 0.66)
        n = int(62 * r * r / 0.6)
        golden = math.pi * (3 - math.sqrt(5))
        for i in range(n):
            y = 1 - 1.7 * (i + 0.5) / n
            rad = math.sqrt(max(0, 1 - y * y))
            out = Vector((math.cos(i * golden) * rad, y, math.sin(i * golden) * rad))
            at = Vector((cx, cy, cz)) + out * r * (0.8 + rnd.random() * 0.3)
            face = (out + Vector((rnd.random() - 0.5, rnd.random() - 0.3, rnd.random() - 0.5)) * 1.3).normalized()
            u = face.orthogonal().normalized()
            v = face.cross(u)
            s = 0.13 * (0.8 + rnd.random() * 0.5)
            card(LEAF[0] if y > 0.3 else LEAF[1], at, u * s, v * s)


def yew():
    """A clipped evergreen cone."""
    tag('yew_far')
    turned('l_cccccc', 0, 0, [(0.42, 0.05), (0.3, 0.8), (0.02, 1.55)], 6)
    for ob in []:
        pass
    tag('yew~leaf')
    rnd = random.Random(8)
    turned('l_b0b0b0', 0, 0, [(0.05, 0.0), (0.34, 0.2), (0.26, 0.85), (0.02, 1.42)], 8)
    for i in range(96):
        y = 0.12 + 1.38 * (i / 96) ** 1.1
        r = 0.44 * (1 - (y - 0.12) / 1.5) + 0.03
        a = i * 2.39996 + rnd.random() * 0.4
        at = (math.cos(a) * r * 0.86, y, math.sin(a) * r * 0.86)
        u = Vector((-math.sin(a), 0, math.cos(a)))
        v = Vector((math.cos(a) * 0.45, 0.9, math.sin(a) * 0.45)).normalized()
        card(LEAF[0] if i % 3 == 0 else LEAF[1], at, u * 0.12, v * 0.13)


def hedge():
    """A two metre run of clipped hedge."""
    tag('hedge_far')
    box('l_c4c4c4', 0, 0.0, 0, 2.0, 0.74, 0.55)
    tag('hedge')
    rnd = random.Random(5)
    box('l_a8a8a8', 0, 0.0, 0, 1.96, 0.68, 0.46)
    for i in range(150):
        face = i % 5
        x = rnd.random() * 2.0 - 1.0
        if face < 2:
            z = 0.28 if face == 0 else -0.28
            at, u, v = (x, 0.1 + rnd.random() * 0.62, z), (0.12, 0, 0), (0, 0.12, 0.02 if z > 0 else -0.02)
        else:
            at, u, v = (x, 0.74 + rnd.random() * 0.06, rnd.random() * 0.5 - 0.25), (0.12, 0.01, 0), (0, 0.02, 0.12)
        card(LEAF[0] if face >= 2 else LEAF[1], at, u, v)


def bed():
    """A planted bed: dark soil behind a kerb, low leaves and flowers."""
    tag('bed')
    rnd = random.Random(12)
    box(k('8a837a'), 0, 0.0, 0, 1.7, 0.1, 1.0)
    box(k('3a2c22'), 0, 0.02, 0, 1.56, 0.11, 0.86)
    for i in range(30):
        x, z = rnd.random() * 1.4 - 0.7, rnd.random() * 0.72 - 0.36
        a = rnd.random() * TAU
        card(LEAF[i % 3], (x, 0.2 + rnd.random() * 0.07, z), (math.cos(a) * 0.12, 0.02, math.sin(a) * 0.12), (-math.sin(a) * 0.1, 0.07, math.cos(a) * 0.1))
    colours = [PETALS[0], PETALS[2], PETALS[1]]
    for i in range(34):
        x, z = rnd.random() * 1.36 - 0.68, rnd.random() * 0.68 - 0.34
        flower(x, 0.24 + rnd.random() * 0.1, z, 0.045, colours[int((x + 0.7) * 2.1) % 3], rnd)


def bed_wild():
    """A looser bed: ornamental grasses with a few tall flowers."""
    tag('bedwild')
    rnd = random.Random(31)
    box(k('3a2c22'), 0, 0.0, 0, 1.5, 0.07, 0.9)
    for i in range(70):
        x, z = rnd.random() * 1.3 - 0.65, rnd.random() * 0.7 - 0.35
        blade(k(('6a8a3a', '8a9a4a', '4a7a34', 'b0a060')[i % 4]), x, z, 0.3 + rnd.random() * 0.4, rnd.random() * 0.22, rnd.random() * TAU, 0.016, 0.05)
    for i in range(16):
        x, z = rnd.random() * 1.2 - 0.6, rnd.random() * 0.6 - 0.3
        flower(x, 0.42 + rnd.random() * 0.22, z, 0.042, PETALS[3 + i % 2], rnd)


def window_box():
    """A window box on brackets; the wall is at z = 0."""
    tag('winbox')
    rnd = random.Random(17)
    box(k('4a3428'), 0, 0.0, 0.14, 1.1, 0.2, 0.26)
    for x in (-0.42, 0.42):
        path(k('2a2830'), [(x, -0.16, 0.01), (x, 0.0, 0.24)], 0.014, 4)
    for i in range(16):
        x = -0.5 + rnd.random()
        card(LEAF[i % 3], (x, 0.24 + rnd.random() * 0.05, 0.16 + rnd.random() * 0.1), (0.09, 0.02, 0.02), (0.01, 0.08, 0.06))
    for i in range(12):
        flower(-0.48 + rnd.random() * 0.96, 0.28 + rnd.random() * 0.07, 0.14 + rnd.random() * 0.14, 0.04, PETALS[i % 3], rnd)
    for i in range(5):
        x = -0.44 + i * 0.22 + rnd.random() * 0.06
        card(LEAF[1], (x, 0.02 - rnd.random() * 0.16, 0.28), (0.07, 0.0, 0), (0.0, 0.1, 0.01))


def ivy():
    """A sheet of ivy up a wall at z = 0, ragged at the top."""
    tag('ivywall')
    rnd = random.Random(23)
    for i in range(230):
        y = rnd.random() ** 1.25 * 3.9
        wide = 1.45 * (1 - 0.55 * (y / 3.9) ** 2) * (0.75 + 0.35 * math.sin(y * 2.3 + 1.0))
        x = (rnd.random() * 2 - 1) * wide
        a = rnd.random() * TAU
        s = 0.14 + rnd.random() * 0.1
        z = 0.03 + rnd.random() * 0.09
        card(LEAF[i % 3], (x, y + 0.1, z), (math.cos(a) * s, math.sin(a) * s, 0.02), (-math.sin(a) * s, math.cos(a) * s, 0.05))
    for x, lean in ((-0.3, -0.5), (0.25, 0.4), (0.0, 0.05)):
        path(k('4a3c30'), [(x * 0.3, 0.0, 0.03), (x, 1.2, 0.035), (x + lean, 2.6, 0.03), (x + lean * 1.6, 3.4, 0.025)], 0.018, 3)


def planter_box():
    """A long stone planter with a row of shrubs, for plazas and forecourts."""
    tag('planterbox')
    rnd = random.Random(41)
    box(k('aaa298'), 0, 0.0, 0, 1.9, 0.52, 0.7, 0.04)
    box(k('3a2c22'), 0, 0.5, 0, 1.76, 0.05, 0.56)
    for i, x in enumerate((-0.6, 0.0, 0.6)):
        core(x, 0.74, 0, 0.34, LEAF[2], rnd, 4, 6, 0.7)
        for j in range(26):
            a, y = rnd.random() * TAU, rnd.random() * 1.4 - 0.4
            rad = math.sqrt(max(0, 1 - y * y))
            out = Vector((math.cos(a) * rad, y, math.sin(a) * rad))
            u = out.orthogonal().normalized()
            v = out.cross(u)
            card(LEAF[j % 2], Vector((x, 0.76, 0)) + out * 0.33, u * 0.11, v * 0.11)
    for i in range(14):
        flower(rnd.random() * 1.6 - 0.8, 0.62, 0.24 + rnd.random() * 0.06, 0.05, PETALS[i % 3], rnd)


def veg_bed():
    """A raised timber bed of a community garden: rows of greens, canes."""
    tag('vegbed')
    rnd = random.Random(52)
    wood = k('8a6a48')
    for z in (-0.55, 0.55):
        box(wood, 0, 0.0, z, 2.3, 0.3, 0.06)
    for x in (-1.15, 1.15):
        box(wood, x, 0.0, 0, 0.06, 0.3, 1.16)
    box(k('3a2a1c'), 0, 0.0, 0, 2.24, 0.24, 1.04)
    for row, z in enumerate((-0.3, 0.0, 0.3)):
        for i in range(9):
            x = -0.98 + i * 0.245
            h = (0.14, 0.24, 0.1)[row] * (0.8 + rnd.random() * 0.4)
            for j in range(3):
                a = TAU * j / 3 + rnd.random()
                card(LEAF[(row + j) % 3], (x, 0.26 + h * 0.5, z), (math.cos(a) * 0.08, 0, math.sin(a) * 0.08), (math.sin(a) * 0.04, h * 0.6, -math.cos(a) * 0.04))
            if row == 1 and i % 2 == 0:
                flower(x, 0.3 + h, z, 0.035, PETALS[4], rnd)
    for x in (-0.8, 0.8):
        tube(k('b09a60'), (x, 0.2, -0.42), (x, 1.15, -0.42), 0.014, 0.012, 4)


def reeds():
    tag('reeds')
    rnd = random.Random(61)
    for i in range(46):
        a, r = rnd.random() * TAU, rnd.random() ** 0.6 * 0.55
        h = 0.7 + rnd.random() * 0.8
        x, z = math.cos(a) * r, math.sin(a) * r
        blade(k(('8a9a48', 'a89c58', '5a7a38')[i % 3]), x, z, h, 0.1 + rnd.random() * 0.3, a, 0.018)
        if i % 9 == 0:
            tube(k('5a3a24'), (x * 1.3, h * 0.92, z * 1.3), (x * 1.35, h * 0.92 + 0.18, z * 1.35), 0.03, 0.03, 5)


def tuft():
    """A tuft of grass, tinted by the game."""
    tag('tuft')
    rnd = random.Random(71)
    for i in range(11):
        a, r = rnd.random() * TAU, rnd.random() * 0.14
        blade('p_' + ('ffffff', 'dcdcdc', 'c4c4c4')[i % 3], math.cos(a) * r, math.sin(a) * r, 0.14 + rnd.random() * 0.2, 0.03 + rnd.random() * 0.14, a, 0.014)


def pine():
    """A pine: a bare leaning bole under flat tiers of needles."""
    tag('tree3~far')
    turned(k('5a4234'), 0, 0, [(0.2, 0.0), (0.1, 3.0)], 5)
    for y, r, h in ((2.4, 1.5, 1.5), (3.6, 1.15, 1.4), (4.8, 0.75, 1.5)):
        turned('l_bcbcbc', 0, 0, [(r, y), (0.02, y + h)], 7)
    tag('tree3')
    rnd = random.Random(83)
    turned(k('5a4234'), 0, 0, [(0.3, 0.0), (0.18, 0.4), (0.12, 4.6), (0.03, 6.2)], 7)
    tag('tree3~leaf')
    for tier in range(6):
        y = 2.2 + tier * 0.74
        r = 1.75 - tier * 0.24
        turned('l_909090', 0, 0, [(r * 0.55, y), (0.02, y + 0.75)], 8)
        n = int(34 * r)
        for i in range(n):
            a = TAU * i / n + tier * 0.7 + rnd.random() * 0.3
            d = r * (0.45 + rnd.random() * 0.55)
            u = Vector((-math.sin(a), 0, math.cos(a)))
            v = Vector((math.cos(a), -0.35 + rnd.random() * 0.2, math.sin(a))).normalized()
            card(LEAF[0] if i % 3 else LEAF[1], (math.cos(a) * d, y + 0.3 - d * 0.2 + rnd.random() * 0.16, math.sin(a) * d), u * 0.24, v * 0.3)


def willow():
    """A weeping willow: a broad head and long trailing sprays."""
    tag('tree4~far')
    turned(k('6a5a46'), 0, 0, [(0.25, 0.0), (0.12, 3.0)], 5)
    core(0, 4.0, 0, 2.2, 'c4c4c4', random.Random(4), 4, 7, 0.95)
    tag('tree4')
    rnd = random.Random(91)
    turned(k('6a5a46'), 0, 0, [(0.42, 0.0), (0.24, 0.5), (0.2, 2.4)], 8)
    for i in range(5):
        a = TAU * i / 5 + 0.3
        tube(k('6a5a46'), (0, 2.2, 0), (math.cos(a) * 1.1, 4.4, math.sin(a) * 1.1), 0.13, 0.04, 5)
    tag('tree4~leaf')
    core(0, 4.5, 0, 1.75, '989898', rnd, 4, 8, 0.66)
    for i in range(150):
        a, d = rnd.random() * TAU, 0.5 + rnd.random() ** 0.5 * 1.8
        top = 5.4 - (d / 2.3) ** 2 * 1.4 + rnd.random() * 0.3
        x, z = math.cos(a) * d, math.sin(a) * d
        u = Vector((-math.sin(a), 0, math.cos(a))) * 0.2
        card(LEAF[i % 2], (x, top, z), u, (0.0, 0.3, 0.0))
        # the trailing spray beneath
        drop = 0.8 + rnd.random() * 1.5 * (d / 2.3)
        card(LEAF[(i + 1) % 3], (x * 1.06, top - 0.25 - drop / 2, z * 1.06), u * 0.7, (math.cos(a) * 0.05, drop / 2, math.sin(a) * 0.05))


def rock():
    tag('rock')
    rnd = random.Random(101)
    rows, cols = 4, 9
    verts = [(0, -0.2, 0)]
    for i in range(1, rows):
        a = -math.pi / 2 + math.pi * i / rows
        for j in range(cols):
            t = TAU * j / cols + i * 0.35
            r = 0.75 + rnd.random() * 0.45
            verts.append((math.cos(a) * math.cos(t) * r * 1.25, math.sin(a) * r * 0.62 + 0.2, math.cos(a) * math.sin(t) * r))
    verts.append((0.1, 0.78, 0))
    top = len(verts) - 1
    faces = [(0, 1 + j, 1 + (j + 1) % cols) for j in range(cols)]
    for i in range(rows - 2):
        base = 1 + i * cols
        faces += [(base + j, base + cols + j, base + cols + (j + 1) % cols, base + (j + 1) % cols) for j in range(cols)]
    base = 1 + (rows - 2) * cols
    faces += [(base + (j + 1) % cols, base + j, top) for j in range(cols)]
    mesh('d', 'p_8a8680', verts, faces)


reset()
for build in (shrub, yew, hedge, bed, bed_wild, window_box, ivy, planter_box, veg_bed, reeds, tuft, pine, willow, rock):
    build()
export(OUT, normals=True, uvs=True)
print('wrote', OUT, os.path.getsize(OUT), 'bytes')
