"""The harbour's boats, of our own design.

    /opt/blender-venv/bin/python tools/blender/boats.py

Each model has its bow at +z, floats with its waterline on y = 0 and is centred
on x = 0. Material names are those of the vehicles: b_ is the paint that takes
each boat's colour, p_ fixed paint, s_ glass and polished metal, g<tenths>_ lamps.
Writes src/assets/models/boats.glb.
"""
import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common  # noqa: E402
from common import area, cyl, export, loft, mesh, prism, reset, tag  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))

BODY, GLASS, WHITE, DARK, DECK = 'b_ffffff', 's_10202c', 'p_e4e0d4', 'p_1c1c22', 'p_8a7a66'
CHROME, RED, RUST = 's_c8ccd2', 'p_8a2c26', 'p_6a3a28'
LAMP, GREEN, PORT = 'g6_ffe0a8', 'g5_30ff80', 'g5_ff3040'


# the thousands of small boxes are gathered by paint and made into one mesh each
_boxes = {}


class Frame(common.Frame):
    def box(self, mat, u, v, y0, y1, wu, wv, solid=False):
        ring = self.rect(u, v, wu, wv)
        if area(ring) > 0:
            ring = ring[::-1]
        verts, faces = _boxes.setdefault(mat, ([], []))
        k = len(verts)
        verts.extend([(x, y0, z) for x, z in ring] + [(x, y1, z) for x, z in ring])
        faces.extend([(k + i, k + (i + 1) % 4, k + 4 + (i + 1) % 4, k + 4 + i) for i in range(4)])
        faces.extend([(k + 3, k + 2, k + 1, k), (k + 4, k + 5, k + 6, k + 7)])


def flush():
    for mat, (verts, faces) in _boxes.items():
        mesh('d', mat, verts, faces)
    _boxes.clear()


def outline(length, width, bow=0.3, stern=0.9):
    """The plan of a hull: a square-shouldered stern, a pointed bow; `bow` is how much of the length it takes."""
    h, w = length / 2, width / 2
    run = length * bow
    pts = [(-w * stern, -h), (w * stern, -h), (w, -h + length * 0.08)]
    for i in range(6):
        t = i / 6
        pts.append((w * math.cos(t * math.pi / 2) ** 0.8, h - run + run * t))
    pts.append((0.04, h))
    pts.append((-0.04, h))
    for i in range(5, -1, -1):
        t = i / 6
        pts.append((-w * math.cos(t * math.pi / 2) ** 0.8, h - run + run * t))
    pts.append((-w, -h + length * 0.08))
    return pts


def double(length, width):
    """A plan pointed alike at both ends."""
    h, w = length / 2, width / 2
    right = [(w * (1 - abs(i / 6) ** 3 * 0.75), h * i / 6) for i in range(-6, 7)]
    return right + [(-x, z) for x, z in right[::-1]]


def hull(plan, deck, paint, boot=RED, rail=True, sheer=WHITE):
    """Three courses: the bottom below the water, the flaring sides, a rubbing strake."""
    def grown(k, dz=1.0):
        return [(x * k, z * dz) for x, z in plan]

    loft(boot, grown(0.78, 0.95), -0.9, grown(0.93, 0.985), 0.14, False, (True, False))
    loft(paint, grown(0.93, 0.985), 0.14, grown(1.0), deck - 0.22, False, (False, False))
    loft(sheer, grown(1.035, 1.006), deck - 0.22, grown(1.035, 1.006), deck, False)
    loft(DECK, grown(0.96, 0.99), deck, grown(0.96, 0.99), deck + 0.03, False)
    if rail:
        railing(grown(0.97, 0.99), deck, 1.0)


def bar(mat, a, b, y0, y1, t=0.06):
    """A thin upright strip between two points of the plan."""
    dx, dz = b[0] - a[0], b[1] - a[1]
    n = math.hypot(dx, dz) or 1.0
    px, pz = -dz / n * t / 2, dx / n * t / 2
    prism(mat, [(a[0] - px, a[1] - pz), (b[0] - px, b[1] - pz), (b[0] + px, b[1] + pz), (a[0] + px, a[1] + pz)], y0, y1, False)


def railing(ring, y, high=1.0, mat=CHROME, step=1.8):
    for i in range(len(ring)):
        a, b = ring[i], ring[(i + 1) % len(ring)]
        length = math.dist(a, b)
        if length < 0.2:
            continue
        bar(mat, a, b, y + high - 0.07, y + high)
        for k in range(max(1, int(length / step))):
            u = k / max(1, int(length / step))
            x, z = a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u
            Frame(x, z).box(mat, 0, 0, y, y + high, 0.07, 0.07, False)


def house(z, length, width, y, high, wall=WHITE, pane=1.4, roof=WHITE):
    """A deck house with a row of panes all round."""
    f = Frame(0, z)
    f.box(wall, 0, 0, y, y + high * 0.36, width, length, False)
    f.box(wall, 0, 0, y + high * 0.82, y + high, width, length, False)
    f.box(GLASS, 0, 0, y + high * 0.36, y + high * 0.82, width - 0.12, length - 0.12, False)
    for across, run, axis in ((width, length, 0), (length, width, 1)):
        n = max(1, round(run / pane))
        for i in range(n + 1):
            v = -run / 2 + 0.07 + (run - 0.14) * i / n
            for s in (-1, 1):
                u = s * (across / 2 - 0.04)
                if axis == 0:
                    f.box(wall, u, v, y + high * 0.36, y + high * 0.82, 0.1, 0.13, False)
                else:
                    f.box(wall, v, u, y + high * 0.36, y + high * 0.82, 0.13, 0.1, False)
    f.box(roof, 0, 0, y + high, y + high + 0.14, width + 0.5, length + 0.5, False)


def lamp(mat, x, y, z, r=0.1):
    Frame(x, z).box(mat, 0, 0, y - r, y + r, r * 2, r * 2, False)


def mast(x, z, y, high, r=0.09):
    cyl(CHROME, x, z, y, y + high, r, r * 0.6, 8, False)
    Frame(x, z).box(CHROME, 0, 0, y + high * 0.7, y + high * 0.7 + 0.08, 1.6, 0.08, False)
    lamp(LAMP, x, y + high + 0.1, z)


def funnel(x, z, y, high, r, mat=BODY):
    cyl(mat, x, z, y, y + high, r, r * 0.92, 14, False)
    cyl(DARK, x, z, y + high, y + high + r * 0.6, r * 0.95, r * 0.95, 14, False)
    cyl(WHITE, x, z, y + high * 0.55, y + high * 0.72, r * 1.02, r * 1.01, 14, False)


def sidelights(width, y, z):
    lamp(PORT, -width / 2, y, z, 0.14)
    lamp(GREEN, width / 2, y, z, 0.14)


def ring_buoys(xs, y, zs):
    for x in xs:
        for z in zs:
            for k in range(10):
                a = k / 10 * math.tau
                Frame(x, z + 0.32 * math.cos(a)).box('p_e86020' if k % 5 else WHITE, 0, 0, y + 0.32 * math.sin(a) - 0.08, y + 0.32 * math.sin(a) + 0.08, 0.1, 0.18, False)


def benches(width, z0, z1, y):
    z = z0
    while z <= z1:
        for u in (-width / 4, width / 4):
            f = Frame(u, z)
            f.box(BODY, 0, 0, y + 0.36, y + 0.46, width / 2.6, 0.42, False)
            f.box(BODY, 0, -0.2, y + 0.46, y + 0.85, width / 2.6, 0.08, False)
            for s in (-1, 1):
                f.box(DARK, s * width / 6, 0, y, y + 0.36, 0.08, 0.36, False)
        z += 1.3


def ferry():
    """A double-ended passenger ferry with a wheelhouse at each end."""
    tag('ferry')
    hull(double(34, 9.6), 1.7, BODY)
    house(0, 24, 8.2, 1.73, 2.9)
    railing([(-4.3, -12.4), (4.3, -12.4), (4.3, 12.4), (-4.3, 12.4)], 4.77, 1.0)
    house(0, 13, 5.6, 4.77, 2.5)
    for s in (-1, 1):
        house(s * 9.2, 2.8, 3.6, 4.77, 2.3, pane=0.9)
        mast(0, s * 9.2, 7.2, 2.6)
        benches(7.6, s * 12.8 - 0.6, s * 12.8 + 0.8, 1.73)
    for z in (-3, 3):
        funnel(0, z, 7.4, 1.9, 0.62)
    ring_buoys((-4.14, 4.14), 2.7, (-8, -2.7, 2.7, 8))
    sidelights(8.6, 4.4, 11.8)


def tug():
    tag('tug')
    hull(outline(17, 6.8, 0.34, 0.8), 1.5, DARK, rail=False, sheer=BODY)
    railing(outline(16.4, 6.5, 0.34, 0.8), 1.5, 0.7, DARK, 1.2)
    house(-0.5, 6.4, 4.4, 1.53, 2.4, BODY, 1.2)
    house(1.2, 2.8, 3.2, 4.07, 2.2, WHITE, 0.9)
    funnel(0, -2.4, 4.07, 2.6, 0.7)
    mast(0, 1.0, 6.4, 2.8)
    # old tyres slung along her sides
    for s in (-1, 1):
        for k in range(7):
            z = -7 + k * 1.9
            x = s * (3.45 if z < 2.4 else 3.45 - (z - 2.4) * 0.34)
            for i in range(10):
                a = i / 10 * math.tau
                Frame(x, z + 0.55 * math.cos(a)).box(DARK, s * 0.14, 0, 0.75 + 0.55 * math.sin(a) - 0.18, 0.75 + 0.55 * math.sin(a) + 0.18, 0.3, 0.36, False)
    for x in (-1.2, 1.2):
        cyl(CHROME, x, 6.0, 1.5, 2.2, 0.16, 0.16, 8, False)
        cyl(CHROME, x, -6.8, 1.5, 2.2, 0.16, 0.16, 8, False)
    sidelights(3.3, 5.6, 2.6)


def tour():
    """A long white sightseeing boat: two glazed decks and seats on top."""
    tag('tour')
    hull(outline(40, 9.2, 0.26, 0.92), 1.8, WHITE, BODY, sheer=BODY)
    house(-2, 27, 8.2, 1.83, 2.7, pane=1.9)
    house(-4, 20, 7.4, 4.67, 2.5, pane=1.9)
    railing([(-3.7, -13.8), (3.7, -13.8), (3.7, 5.8), (-3.7, 5.8)], 7.31, 1.0)
    benches(6.6, -12.6, 2.2, 7.31)
    house(4.2, 2.6, 3.4, 7.31, 2.2, pane=0.9)
    mast(0, 4.0, 9.6, 3.0)
    funnel(0, -15, 4.67, 3.0, 0.8)
    railing([(-4.2, -15.6), (4.2, -15.6), (4.2, -18.8), (-4.2, -18.8)], 1.83, 1.0)
    benches(7.0, -18.4, -16.4, 1.83)
    ring_buoys((-4.14, 4.14), 3.0, (-12, -4, 4))
    sidelights(8.6, 4.4, 10.8)


def taxi():
    """A low water taxi with a chequered band."""
    tag('taxi')
    hull(outline(15, 5.2, 0.34, 0.88), 1.2, BODY, DARK, rail=False, sheer=DARK)
    railing(outline(14.6, 5.0, 0.34, 0.88), 1.2, 0.8)
    house(-1.0, 8.6, 4.1, 1.23, 2.3, BODY, 1.3, BODY)
    for i in range(26):
        for s in (-1, 1):
            z = -5.2 + i * 0.33
            Frame(s * 2.07, z).box(DARK if i % 2 else WHITE, 0, 0, 1.55, 1.75, 0.05, 0.33, False)
            Frame(s * 2.07, z).box(WHITE if i % 2 else DARK, 0, 0, 1.75, 1.95, 0.05, 0.33, False)
    house(2.0, 1.9, 2.6, 3.67, 1.5, WHITE, 0.85, BODY)
    mast(0, -3.6, 3.65, 1.8, 0.06)
    lamp('g8_ffd040', 0, 5.4, 2.0, 0.16)
    sidelights(4.3, 3.2, 3.2)


def sail():
    tag('sail')
    hull(outline(10, 3.2, 0.42, 0.66), 0.85, WHITE, BODY, rail=False, sheer=BODY)
    house(-0.2, 3.4, 1.9, 0.88, 0.8, WHITE, 0.8)
    cyl(CHROME, 0, 0.8, 0.85, 12.6, 0.08, 0.05, 8, False)
    Frame(0, -1.4).box(CHROME, 0, 0, 1.95, 2.07, 0.09, 4.4, False)
    # the mainsail and the jib, each a thin sheet with a belly to it
    def sheet(foot_z, head_z, head_y, tack_z, y0, belly, n=6):
        rows = []
        for i in range(n + 1):
            t = i / n
            lead, leech = tack_z + (head_z - tack_z) * t, foot_z + (head_z - foot_z) * t + 0.35 * math.sin(math.pi * t)
            y = y0 + (head_y - y0) * t
            rows.append([(belly * math.sin(math.pi * k / 4) * (1 - t), y, lead + (leech - lead) * k / 4) for k in range(5)])
        verts = [v for row in rows for v in row]
        faces = []
        for i in range(n):
            for k in range(4):
                q = (i * 5 + k, i * 5 + k + 1, (i + 1) * 5 + k + 1, (i + 1) * 5 + k)
                faces.append(q)
        mesh('d', 'p_f0e8d4', verts, faces)
        mesh('d', 'p_f0e8d4', [(x - 0.02, y, z) for x, y, z in verts], [f[::-1] for f in faces])

    sheet(-3.5, 0.72, 12.0, 0.72, 2.1, 0.55)
    sheet(1.4, 0.86, 10.4, 4.7, 1.3, 0.45)
    lamp(LAMP, 0, 12.75, 0.8, 0.07)


def speed():
    tag('speed')
    hull(outline(7.4, 2.7, 0.46, 0.9), 0.75, BODY, DARK, rail=False, sheer=WHITE)
    Frame(0, -0.6).box(DARK, 0, 0, 0.62, 0.8, 1.8, 3.2, False)
    for z in (-1.6, -0.2):
        for x in (-0.55, 0.55):
            Frame(x, z).box(WHITE, 0, 0, 0.8, 1.05, 0.75, 0.6, False)
            Frame(x, z).box(WHITE, 0, -0.3, 1.05, 1.55, 0.75, 0.14, False)
    loft(GLASS, [(-1.05, 0.9), (1.05, 0.9), (0.9, 1.25), (-0.9, 1.25)], 0.78,
         [(-0.85, 0.55), (0.85, 0.55), (0.72, 0.62), (-0.72, 0.62)], 1.45, False)
    Frame(0, -3.95).box(DARK, 0, 0, 0.3, 1.25, 0.55, 0.6, False)
    Frame(0, -3.95).box(CHROME, 0, 0, -0.5, 0.3, 0.14, 0.2, False)
    sidelights(1.6, 0.95, 2.2)


BOXES = ['p_b03a2e', 'p_2a5a8a', 'p_c88a20', 'p_2e6e4e', 'p_7a7e86', 'p_8a4a2a', 'p_d8d2c4', 'p_4a3a6a']


def container(x, y, z, mat, length=6.0, ribs=(-1, 1)):
    """One box; corrugations on the sides named in `ribs`, locking bars on the doors."""
    f = Frame(x, z)
    f.box(mat, 0, 0, y, y + 2.5, 2.36, length - 0.1, False)
    for s in ribs:
        for i in range(int(length / 0.75)):
            f.box(mat, s * 1.19, -length / 2 + 0.5 + i * 0.75, y + 0.14, y + 2.36, 0.07, 0.3, False)
    for s in (-1, 1) if ribs else ():
        for u in (-0.45, 0.45):
            f.box(DARK, u, s * (length / 2 - 0.04), y + 0.15, y + 2.35, 0.05, 0.04, False)


def barge():
    tag('barge')
    plan = [(-5.5, -19), (-4.6, -21), (4.6, -21), (5.5, -19), (5.5, 19), (4.6, 21), (-4.6, 21), (-5.5, 19)]
    hull(plan, 1.3, RUST, DARK, rail=False, sheer=DARK)
    rng = random.Random(7)
    for bay in range(5):
        for col in range(4):
            for tier in range(rng.choice((1, 1, 2, 2))):
                container(-3.66 + col * 2.44, 1.33 + tier * 2.52, -15.5 + bay * 6.3, rng.choice(BOXES[:-1] + [BODY]), 6.0, (-1,) if col == 0 else (1,) if col == 3 else ())
    for x in (-5.1, 5.1):
        for z in (-19.4, 19.4):
            cyl(DARK, x * 0.93, z, 1.3, 2.0, 0.2, 0.2, 8, False)


def ship():
    """A small container ship: boxes stacked forward, the house and funnel aft."""
    tag('ship')
    plan = outline(150, 24, 0.2, 0.86)
    hull(plan, 7.0, DARK, rail=False, sheer=BODY)
    railing(outline(147, 23.2, 0.2, 0.86), 7.0, 1.1, WHITE, 5.0)
    rng = random.Random(11)
    for bay in range(15):
        z = -34 + bay * 6.4
        cols = 8 if z < 40 else 6 if z < 50 else 4
        high = rng.choice((2, 3, 3, 4))
        for col in range(cols):
            for tier in range(max(1, high - rng.choice((0, 0, 1)))):
                container(-(cols - 1) * 1.3 + col * 2.6, 7.05 + tier * 2.55, z, rng.choice(BOXES), 6.0, (-1,) if col == 0 else (1,) if col == cols - 1 else ())
    for i in range(5):
        house(-50, 11 - i * 0.5, 19 - i * 0.6, 7.03 + i * 2.8, 2.66, WHITE, 1.6)
    house(-48.6, 6, 22, 21.03, 3.0, WHITE, 1.3)
    mast(0, -48.6, 24.2, 7.0, 0.25)
    funnel(0, -62, 7.0, 16, 2.6)
    mast(0, 66, 7.0, 9.0, 0.2)
    ring_buoys((-9.6, 9.6), 8.4, (-52, -46))
    sidelights(22.4, 23.0, -47)


reset()
for make in (ferry, tug, tour, taxi, sail, speed, barge, ship):
    make()
    flush()
out = os.path.join(ROOT, 'src', 'assets', 'models', 'boats.glb')
export(out, normals=True)
print('wrote', out, os.path.getsize(out), 'bytes')
