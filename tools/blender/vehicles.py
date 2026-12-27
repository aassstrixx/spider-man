"""The city's vehicles, of our own design: rounded bodies, real wheel arches.

    /opt/blender-venv/bin/python tools/blender/vehicles.py

Each model faces +z, stands on y = 0 and is centred on x = 0. Material names:
b_ is the paint that takes each car's colour, p_ fixed paint, g<tenths>_ lamps.
Every model also gets a far version (<name>_far) of a few dozen faces.
Writes src/assets/models/vehicles.glb.
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import export, mesh, reset, rounded, smooth, tag  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))

# b: the car's own paint; s: glass and polished metal; p: matte; g<n>: lamps
BODY, GLASS, TYRE, HUB, TRIM, CHROME = 'b_ffffff', 's_10161c', 'p_121214', 's_b4b8be', 'p_1a1a1c', 's_c8ccd2'
HEAD, TAIL = 'g6_fff2c8', 'g5_ff2038'


def outward(verts, faces):
    """Wind the faces of a closed shape outward."""
    import bmesh
    ob = mesh('d', BODY, verts, faces)
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(ob.data)
    bm.free()
    return ob


def paint(ob, mat):
    from common import material
    ob.data.materials[0] = material(mat)
    ob['group'] = '|'.join(ob['group'].split('|')[:2] + [mat])
    return ob


def side(mat, profile, width, bevel=0.0, segments=2, x=0.0):
    """A side outline [(z, y)] pushed across the car to the given width."""
    n = len(profile)
    verts = [(x - width / 2, y, z) for z, y in profile] + [(x + width / 2, y, z) for z, y in profile]
    faces = [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)] + [tuple(range(n)), tuple(range(n, 2 * n))]
    ob = paint(outward(verts, faces), mat)
    return rounded(ob, bevel, segments) if bevel else ob


def block(mat, x, y, z, w, h, d, bevel=0.0, segments=2):
    ob = side(mat, [(z - d / 2, y - h / 2), (z + d / 2, y - h / 2), (z + d / 2, y + h / 2), (z - d / 2, y + h / 2)], w, 0, 1, x)
    return rounded(ob, bevel, segments) if bevel else ob


def cabin(mat, stations, bevel=0.06):
    """A glass house: stations [(y, z_back, z_front, half_width)] from belt to roof."""
    verts, faces = [], []
    for y, z0, z1, w in stations:
        verts += [(-w, y, z0), (w, y, z0), (w, y, z1), (-w, y, z1)]
    for k in range(len(stations) - 1):
        a, b = k * 4, k * 4 + 4
        faces += [(a + i, a + (i + 1) % 4, b + (i + 1) % 4, b + i) for i in range(4)]
    faces += [(0, 1, 2, 3), tuple(range((len(stations) - 1) * 4, len(stations) * 4))]
    ob = paint(outward(verts, faces), mat)
    return rounded(ob, bevel, 2) if bevel else ob


def wheel(x, z, radius, wide=0.26, sides=18):
    """Tyre with rounded shoulders, a dished hub and a cap."""
    def ring(px, r):
        return [(px, radius + r * math.sin(i * math.tau / sides), z + r * math.cos(i * math.tau / sides)) for i in range(sides)]

    out = 1 if x > 0 else -1
    stations = [(x - out * wide / 2, radius * 0.8), (x - out * wide * 0.36, radius), (x + out * wide * 0.36, radius), (x + out * wide / 2, radius * 0.84),
                (x + out * wide / 2, radius * 0.6)]
    hub = [(x + out * wide / 2, radius * 0.6), (x + out * wide * 0.36, radius * 0.48), (x + out * wide * 0.4, radius * 0.18), (x + out * wide * 0.52, radius * 0.12)]
    for mat, run, cap in ((TYRE, stations, False), (HUB, hub, True)):
        verts, faces = [], []
        for px, r in run:
            verts += ring(px, r)
        for k in range(len(run) - 1):
            a, b = k * sides, (k + 1) * sides
            faces += [(a + i, a + (i + 1) % sides, b + (i + 1) % sides, b + i) for i in range(sides)]
        if cap:
            faces.append(tuple(range((len(run) - 1) * sides, len(run) * sides)))
        else:
            faces.append(tuple(range(sides)))
        smooth(paint(outward(verts, faces), mat))
    # spokes, as dark gaps in the dish
    for k in range(5):
        a = k * math.tau / 5
        cy, cz = radius + radius * 0.34 * math.sin(a), z + radius * 0.34 * math.cos(a)
        block(TRIM, x + out * wide * 0.41, cy, cz, 0.02, radius * 0.14, radius * 0.14)


def arched(front, rear, radius, z_back, z_front, floor, upper):
    """A lower-body outline with round arches cut over both wheels."""
    pts = [(z_back, floor)]
    for c in (rear, front):
        r = radius * 1.2
        a0 = math.asin(max(-1, min(1, (floor - radius) / r)))
        for i in range(9):
            a = math.pi - a0 - (math.pi - 2 * a0) * i / 8
            pts.append((c + r * math.cos(a), radius + r * math.sin(a)))
    pts.append((z_front, floor))
    return pts + upper


def lamps(z_front, z_back, y_front, y_back, half):
    for s in (-1, 1):
        block(HEAD, s * half, y_front, z_front, 0.42, 0.12, 0.07, 0.025)
        block(TAIL, s * half, y_back, z_back, 0.36, 0.13, 0.07, 0.025)


def mirrors(z, y, half):
    for s in (-1, 1):
        block(TRIM, s * (half + 0.06), y - 0.04, z, 0.14, 0.04, 0.08)
        block(BODY, s * (half + 0.18), y, z, 0.16, 0.13, 0.11, 0.045)


def plates(z_front, z_back, y):
    block('p_f2ecd0', 0, y, z_front, 0.42, 0.11, 0.02)
    block('p_f2ecd0', 0, y + 0.16, z_back, 0.42, 0.11, 0.02)


def sedan(kind='sedan'):
    lower = arched(1.42, -1.38, 0.36, -2.3, 2.3, 0.3,
                   [(2.34, 0.62), (2.22, 0.8), (1.9, 0.9), (1.05, 1.0), (-1.35, 1.04), (-2.0, 1.02), (-2.3, 0.94), (-2.36, 0.6)])
    side(BODY, lower, 1.9, 0.14, 3)
    cabin(GLASS, [(0.98, -1.55, 1.12, 0.86), (1.5, -0.98, 0.42, 0.68), (1.58, -0.8, 0.2, 0.62)])
    cabin(BODY, [(1.54, -0.92, 0.34, 0.69), (1.6, -0.82, 0.24, 0.66), (1.66, -0.66, 0.08, 0.55)], 0.04)
    for s in (-1, 1):
        # pillars, a bright line along the flank, door seams and handles
        cabin_pillar = [(-0.36, 1.0), (-0.24, 1.0), (-0.28, 1.56), (-0.38, 1.56)]
        side(BODY, cabin_pillar, 0.05, 0, 1, s * 0.76)
        block(CHROME, s * 0.952, 0.86, 0.02, 0.012, 0.025, 2.5)
        for z in (0.9, -0.18, -1.1):
            block(TRIM, s * 0.953, 0.68, z, 0.008, 0.5, 0.018)
        for z in (0.1, -0.86):
            block(CHROME, s * 0.962, 0.9, z, 0.022, 0.035, 0.17, 0.008)
        block(TRIM, s * 0.9, 0.36, 0.02, 0.14, 0.14, 1.9, 0.04)
    block(TRIM, 0, 0.5, 2.3, 1.62, 0.22, 0.14, 0.07)
    block(TRIM, 0, 0.5, -2.32, 1.62, 0.22, 0.14, 0.07)
    block(TRIM, 0, 0.72, 2.33, 0.72, 0.16, 0.05, 0.02)
    for dy in (-0.04, 0.04):
        block(CHROME, 0, 0.72 + dy, 2.37, 0.66, 0.016, 0.02)
    lamps(2.29, -2.37, 0.73, 0.8, 0.62)
    block(TAIL, 0, 0.82, -2.37, 0.7, 0.035, 0.03)
    mirrors(0.95, 1.08, 0.9)
    plates(2.385, -2.4, 0.5)
    for s in (-1, 1):
        wheel(s * 0.84, 1.42, 0.36)
        wheel(s * 0.84, -1.38, 0.36)
    if kind == 'taxi':
        block('g8_ffe9a0', 0, 1.8, -0.25, 0.62, 0.17, 0.24, 0.05)
        for s in (-1, 1):
            for k in range(8):
                block('p_14121c' if k % 2 else 'p_f2ecd0', s * 0.956, 0.66, -0.9 + k * 0.2, 0.006, 0.09, 0.2)


def suv():
    lower = arched(1.45, -1.4, 0.4, -2.28, 2.28, 0.36,
                   [(2.32, 0.7), (2.22, 0.98), (1.85, 1.1), (1.05, 1.18), (-2.2, 1.2), (-2.34, 1.08), (-2.34, 0.62)])
    side(BODY, lower, 1.98, 0.14, 3)
    cabin(GLASS, [(1.14, -2.18, 1.14, 0.9), (1.78, -2.06, 0.5, 0.76)])
    cabin(BODY, [(1.76, -2.1, 0.56, 0.8), (1.86, -2.02, 0.42, 0.74), (1.9, -1.9, 0.28, 0.66)], 0.05)
    for s in (-1, 1):
        for z in (-0.3, -1.35):
            side(BODY, [(z, 1.16), (z + 0.12, 1.16), (z + 0.1, 1.8), (z, 1.8)], 0.05, 0, 1, s * 0.83)
        block(TRIM, s * 0.99, 0.52, 0.0, 0.05, 0.24, 2.0, 0.02)
        block(CHROME, s * 0.62, 1.96, -0.8, 0.06, 0.05, 1.9, 0.02)
        for z in (0.85, -0.25, -1.3):
            block(TRIM, s * 0.993, 0.85, z, 0.008, 0.56, 0.018)
    block(TRIM, 0, 0.6, 2.3, 1.75, 0.3, 0.16, 0.08)
    block(TRIM, 0, 0.6, -2.34, 1.75, 0.3, 0.16, 0.08)
    block(TRIM, 0, 0.9, 2.3, 0.9, 0.22, 0.05, 0.02)
    lamps(2.28, -2.36, 0.93, 1.04, 0.68)
    mirrors(0.98, 1.28, 0.94)
    plates(2.385, -2.43, 0.6)
    for s in (-1, 1):
        wheel(s * 0.87, 1.45, 0.4, 0.3)
        wheel(s * 0.87, -1.4, 0.4, 0.3)


def van():
    lower = arched(1.55, -1.45, 0.37, -2.35, 2.35, 0.34,
                   [(2.42, 0.7), (2.36, 1.12), (1.92, 1.32), (1.42, 2.24), (1.15, 2.38), (-2.28, 2.4), (-2.4, 2.24), (-2.4, 0.5)])
    side(BODY, lower, 2.04, 0.13, 3)
    for s in (-1, 1):
        side(GLASS, [(0.72, 1.42), (1.82, 1.42), (1.44, 2.14), (0.72, 2.16)], 0.02, 0, 1, s * 1.025)
        for z in (0.55, -0.55, -1.7):
            block(TRIM, s * 1.022, 1.36, z, 0.008, 1.6, 0.02)
        block(CHROME, s * 1.035, 1.24, 0.35, 0.022, 0.04, 0.2, 0.008)
        block('p_e8e4da', s * 1.028, 1.62, -1.1, 0.008, 0.5, 1.9)
        block(TRIM, s * 1.0, 0.44, 0.05, 0.1, 0.18, 2.2, 0.04)
    # the windscreen, leaning back along the nose
    cabin(GLASS, [(1.36, 1.86, 1.95, 0.9), (2.2, 1.4, 1.47, 0.86)], 0)
    block(TRIM, 0, 0.6, 2.36, 1.8, 0.3, 0.14, 0.07)
    block(TRIM, 0, 0.56, -2.4, 1.8, 0.24, 0.14, 0.06)
    block(TRIM, 0, 0.94, 2.4, 0.9, 0.2, 0.04, 0.015)
    lamps(2.4, -2.41, 0.96, 1.0, 0.72)
    mirrors(1.75, 1.55, 1.0)
    plates(2.45, -2.45, 0.6)
    for s in (-1, 1):
        wheel(s * 0.9, 1.55, 0.37, 0.28)
        wheel(s * 0.9, -1.45, 0.37, 0.28)


def truck():
    cab = arched(2.55, -0.0, 0.46, 1.5, 3.6, 0.5, [(3.66, 1.1), (3.58, 1.5), (3.2, 2.5), (2.95, 2.66), (1.5, 2.66)])
    cab = [(1.5, 0.5)] + [p for p in cab if p[0] >= 1.5 and not (p[0] == 1.5 and p[1] == 0.5)]
    side(BODY, cab, 2.2, 0.14, 3)
    for s in (-1, 1):
        side(GLASS, [(2.0, 1.68), (3.42, 1.68), (3.14, 2.4), (2.0, 2.42)], 0.02, 0, 1, s * 1.105)
    cabin(GLASS, [(1.6, 3.5, 3.6, 0.96), (2.46, 3.16, 3.25, 0.94)], 0)
    # the box on its frame
    block('p_e4e2da', 0, 2.1, -1.15, 2.4, 2.4, 5.0, 0.07)
    for z in (-3.0, -2.1, -1.2, -0.3, 0.6):
        for s in (-1, 1):
            block('p_b8b6b0', s * 1.21, 2.1, z, 0.02, 2.3, 0.05)
    block(TRIM, 0, 0.75, -0.6, 1.4, 0.24, 5.9)
    block(TRIM, 0, 0.62, 3.66, 2.16, 0.34, 0.14, 0.06)
    lamps(3.68, -3.66, 0.95, 0.72, 0.8)
    mirrors(3.2, 2.0, 1.08)
    for s in (-1, 1):
        wheel(s * 0.98, 2.55, 0.46, 0.3)
        wheel(s * 0.98, -2.3, 0.46, 0.5)


def bus():
    lower = arched(3.7, -3.3, 0.48, -5.4, 5.4, 0.36, [(5.52, 0.8), (5.5, 2.9), (5.3, 3.1), (-5.3, 3.1), (-5.46, 2.9), (-5.46, 0.7)])
    side(BODY, lower, 2.5, 0.2, 3)
    for s in (-1, 1):
        block(GLASS, s * 1.255, 2.14, -0.1, 0.01, 0.9, 9.7)
        for k in range(8):
            block(BODY, s * 1.264, 2.14, -4.4 + k * 1.3, 0.012, 0.9, 0.09)
        block('p_e8e4da', s * 1.258, 1.32, 0, 0.008, 0.16, 10.4)
        block(TRIM, s * 1.252, 0.52, 0, 0.012, 0.3, 4.6)
    for z in (4.6, 0.3):
        block(GLASS, 1.266, 1.5, z, 0.012, 2.0, 1.0)
        block(TRIM, 1.272, 1.5, z, 0.012, 2.0, 0.05)
    block(GLASS, 0, 2.05, 5.5, 2.2, 1.35, 0.06, 0.02)
    block(GLASS, 0, 2.2, -5.45, 1.9, 0.8, 0.06, 0.02)
    block('g10_ffd060', 0, 2.93, 5.47, 1.3, 0.24, 0.05)
    block('p_c8ccd4', 0, 3.2, -1.5, 1.8, 0.22, 3.6, 0.08)
    block(TRIM, 0, 0.56, 5.46, 2.36, 0.34, 0.14, 0.07)
    block(TRIM, 0, 0.56, -5.44, 2.36, 0.34, 0.14, 0.07)
    lamps(5.52, -5.49, 0.92, 1.0, 0.86)
    mirrors(5.2, 2.3, 1.24)
    for s in (-1, 1):
        wheel(s * 1.1, 3.7, 0.48, 0.32)
        wheel(s * 1.1, -3.3, 0.48, 0.32)


def far(length, wide, low, high, cab_back, cab_front):
    """A car seen from a block away: body, glass house, roof and two axles."""
    block(BODY, 0, 0.3 + (low - 0.3) / 2, 0, wide, low - 0.3, length)
    cabin(GLASS, [(low, cab_back, cab_front, wide / 2 - 0.08), (high - 0.08, cab_back + 0.25, cab_front - 0.5, wide / 2 - 0.22)], 0)
    block(BODY, 0, high - 0.04, (cab_back + cab_front) / 2 - 0.12, wide - 0.44, 0.08, cab_front - cab_back - 0.75)
    for z in (length * 0.31, -length * 0.31):
        block(TYRE, 0, 0.34, z, wide + 0.04, 0.66, 0.66)
    for s in (-1, 1):
        block(HEAD, s * wide * 0.33, low - 0.24, length / 2 + 0.01, 0.4, 0.12, 0.02)
        block(TAIL, s * wide * 0.33, low - 0.2, -length / 2 - 0.01, 0.36, 0.13, 0.02)


reset()
for name, build in (('sedan', sedan), ('taxi', lambda: sedan('taxi')), ('suv', suv), ('van', van), ('truck', truck), ('bus', bus)):
    tag(name)
    build()
for name, args in (('sedan', (4.65, 1.9, 0.98, 1.64, -1.5, 1.1)), ('taxi', (4.65, 1.9, 0.98, 1.64, -1.5, 1.1)), ('suv', (4.66, 1.98, 1.18, 1.9, -2.15, 1.14)),
                   ('van', (4.8, 2.04, 1.35, 2.4, -2.3, 1.9)), ('truck', (7.2, 2.3, 1.6, 3.3, -3.6, 3.4)), ('bus', (10.9, 2.5, 1.6, 3.1, -5.3, 5.4))):
    tag(name + '_far')
    far(*args)
out = os.path.join(ROOT, 'src/assets/models/vehicles.glb')
export(out, normals=True)
print('wrote', out, os.path.getsize(out), 'bytes')
