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


def wheel(x, z, radius, wide=0.26, sides=28):
    """A tyre with rounded shoulders, a bright rim lip, five spokes and a brake disc behind them."""
    out = 1 if x > 0 else -1

    def turned(mat, stations, cap=False):
        verts, faces = [], []
        for dx, r in stations:
            verts += [(x + out * dx, radius + r * math.sin(i * math.tau / sides), z + r * math.cos(i * math.tau / sides)) for i in range(sides)]
        for k in range(len(stations) - 1):
            a, b = k * sides, (k + 1) * sides
            faces += [(a + i, a + (i + 1) % sides, b + (i + 1) % sides, b + i) for i in range(sides)]
        if cap:
            faces.append(tuple(range((len(stations) - 1) * sides, len(stations) * sides)))
        smooth(paint(outward(verts, faces), mat), 40)

    w = wide / 2
    turned(TYRE, [(-w, radius * 0.7), (-w, radius * 0.9), (-w * 0.82, radius * 0.985), (-w * 0.5, radius), (-w * 0.42, radius * 0.978), (-w * 0.34, radius),
                  (w * 0.34, radius), (w * 0.42, radius * 0.978), (w * 0.5, radius), (w * 0.82, radius * 0.985), (w, radius * 0.9), (w * 1.02, radius * 0.78),
                  (w * 0.94, radius * 0.69)])
    turned(HUB, [(w * 0.94, radius * 0.69), (w * 1.02, radius * 0.66), (w * 1.0, radius * 0.6), (w * 0.55, radius * 0.56)])
    turned(TRIM, [(w * 0.55, radius * 0.56), (w * 0.3, radius * 0.5), (w * 0.28, radius * 0.1)], True)
    turned(HUB, [(w * 0.7, radius * 0.17), (w * 1.0, radius * 0.14), (w * 1.04, radius * 0.05)], True)
    for k in range(5):
        a = k * math.tau / 5 + 0.3
        c, s = math.cos(a), math.sin(a)

        def at(r, side, dx):
            return (x + out * dx, radius + r * s + side * c, z + r * c - side * s)

        verts = [at(radius * 0.13, -radius * 0.07, w * 0.86), at(radius * 0.13, radius * 0.07, w * 0.86), at(radius * 0.6, radius * 0.045, w * 0.94), at(radius * 0.6, -radius * 0.045, w * 0.94),
                 at(radius * 0.13, -radius * 0.07, w * 0.5), at(radius * 0.13, radius * 0.07, w * 0.5), at(radius * 0.6, radius * 0.045, w * 0.5), at(radius * 0.6, -radius * 0.045, w * 0.5)]
        paint(outward(verts, [(0, 1, 2, 3), (4, 7, 6, 5), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)]), HUB)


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
        block(TRIM, s * (half + 0.05), y - 0.045, z, 0.13, 0.035, 0.07, 0.012)
        block(BODY, s * (half + 0.17), y, z, 0.17, 0.115, 0.1, 0.045, 3)
        block(GLASS, s * (half + 0.17), y, z - 0.052, 0.14, 0.085, 0.008)


def plates(z_front, z_back, y):
    block('p_f2ecd0', 0, y, z_front, 0.42, 0.11, 0.02)
    block('p_f2ecd0', 0, y + 0.16, z_back, 0.42, 0.11, 0.02)


def curve(points, z):
    """A side-view line: height at z along [(z, y)] from tail to nose."""
    if z <= points[0][0]:
        return points[0][1]
    for (z0, y0), (z1, y1) in zip(points, points[1:]):
        if z <= z1:
            return y0 + (y1 - y0) * (z - z0) / max(z1 - z0, 1e-6)
    return points[-1][1]


def shell(k):
    """A car's skin, lofted: a cross-section at every station along it, so that
    bonnet, pillars, roof and glass are one continuous surface.

    k: length, half width, floor, wheels (front z, rear z, radius), top and belt
    lines, the z ranges of the side windows, windscreen and rear window, and
    the z ranges of the posts between the side windows.
    """
    half = k['length'] / 2
    front, rear, radius = k['wheels']
    arch = radius * 1.2

    def floor(z):
        y = k['floor']
        for c in (front, rear):
            if abs(z - c) < arch:
                y = max(y, radius + math.sqrt(arch * arch - (z - c) ** 2))
        return y

    def width(z):
        # the corners drawn in towards nose and tail
        t = max(0.0, (abs(z) - (half - 0.7)) / 0.7)
        return k['width'] * (1 - k.get('taper', 0.13) * t * t)

    def section(z):
        """Ten points from the middle of the floor out, up and over to the middle of the top."""
        w, fl = width(z), floor(z)
        belt = curve(k['belt'], z)
        top = max(curve(k['top'], z), belt + 0.015)
        gh = top - belt
        low = min(fl + 0.09, belt - 0.1)
        pts = [(0.0, fl), (w * 0.8, fl), (w * 0.965, low), (w, max(low + 0.02, min(0.66, belt - 0.09))), (w * 0.985, belt - 0.075), (w * 0.935, belt)]
        flat = [(w * 0.82, belt + 0.012), (w * 0.62, top - 0.008), (w * 0.34, top + 0.004), (0.0, top + 0.01)]
        lean = 0.27 * min(1.0, gh / 0.55)
        high = [(w * 0.9, belt + 0.03), (w * 0.9 - lean, belt + gh * 0.9), ((w * 0.9 - lean) * 0.72, belt + gh * 0.99), (0.0, top + 0.012)]
        t = min(1.0, max(0.0, (gh - 0.02) / 0.12))
        pts.append((flat[0][0], flat[0][1]) if t < 0.5 else high[0])
        pts += [(f[0] + (h[0] - f[0]) * t, f[1] + (h[1] - f[1]) * t) for f, h in zip(flat[1:], high[1:])]
        # nose and tail are rolled over, not cut off square
        roll = max(0.0, (abs(z) - (half - 0.14)) / 0.14)
        if roll:
            pull = 1 - math.sqrt(max(0.0, 1 - roll * roll))
            waist = (fl + belt) / 2
            pts = [(x * (1 - 0.09 * pull), y + (waist - y) * 0.22 * pull) for x, y in pts]
        return pts

    # stations: evenly, and closer where the lines turn
    zs = {-half + i * k['length'] / 30 for i in range(31)}
    zs |= {z for z, _ in k['top'] + k['belt'] if -half <= z <= half}
    zs |= {s * (half - d) for s in (-1, 1) for d in (0.0, 0.025, 0.07, 0.14)}
    for c in (front, rear):
        zs |= {c + arch * math.cos(math.pi * i / 10) for i in range(11)}
    for lo, hi in k['side'] + k.get('screen', []) + k.get('posts', []):
        zs |= {lo, hi}
    ordered = []
    for z in sorted(zs):
        if not ordered or z - ordered[-1] > 0.018:
            ordered.append(z)
    rings = [section(z) for z in ordered]

    def inside(z, ranges):
        return any(lo < z < hi for lo, hi in ranges)

    faces = {}

    def face(mat, pts):
        faces.setdefault(mat, []).append(pts)

    for i in range(len(ordered) - 1):
        z0, z1 = ordered[i], ordered[i + 1]
        mid = (z0 + z1) / 2
        gh = curve(k['top'], mid) - curve(k['belt'], mid)
        for n in range(9):
            mat = BODY
            if n < 2:
                mat = TRIM
            elif gh > 0.09:
                if n == 6 and inside(mid, k['side']) and not inside(mid, k.get('posts', [])):
                    mat = GLASS
                elif n >= 7 and inside(mid, k.get('screen', [])):
                    mat = GLASS
                elif n == 5 and inside(mid, k['side']):
                    mat = CHROME
            for s in (1, -1):
                a, b = rings[i][n], rings[i][n + 1]
                c, d = rings[i + 1][n + 1], rings[i + 1][n]
                quad = [(s * a[0], a[1], z0), (s * b[0], b[1], z0), (s * c[0], c[1], z1), (s * d[0], d[1], z1)]
                face(mat, quad if s > 0 else quad[::-1])
    # the two ends
    for ring, z, turn in ((rings[0], ordered[0], -1), (rings[-1], ordered[-1], 1)):
        # (out along +x, up, and back along -x: seen from ahead, it faces +z)
        loop = [(x, y, z) for x, y in ring] + [(-x, y, z) for x, y in ring[-2:0:-1]]
        face(BODY, loop if turn > 0 else loop[::-1])
    for mat, list_ in faces.items():
        verts, index, out = [], {}, []
        for pts in list_:
            corner = []
            for p in pts:
                key = tuple(round(v, 4) for v in p)
                if key not in index:
                    index[key] = len(verts)
                    verts.append(p)
                if not corner or corner[-1] != index[key]:
                    corner.append(index[key])
            if len(set(corner)) >= 3:
                out.append(tuple(dict.fromkeys(corner)))
        smooth(mesh('d', mat, verts, out), 46)

    # the arches edged in black, the doors' seams and handles
    for c in (front, rear):
        for s in (1, -1):
            pts = []
            for i in range(11):
                z = c + arch * math.cos(math.pi * i / 10)
                y = radius + arch * math.sin(math.pi * i / 10)
                pts.append((z, max(y, k['floor']), s * (width(z) + 0.006)))
            for (za, ya, xa), (zb, yb, xb) in zip(pts, pts[1:]):
                quad = [(xa, ya, za), (xa, ya + 0.055, za), (xb, yb + 0.055, zb), (xb, yb, zb)]
                mesh('d', TRIM, quad if s > 0 else quad[::-1], [(0, 1, 2, 3)])
    for z in k.get('doors', []):
        for s in (1, -1):
            belt = curve(k['belt'], z)
            block(TRIM, s * (width(z) + 0.001), (k['floor'] + 0.12 + belt - 0.09) / 2, z, 0.006, belt - k['floor'] - 0.24, 0.014)
            block(CHROME, s * (width(z) + 0.008), belt - 0.13, z + 0.16, 0.022, 0.03, 0.15, 0.008)
    return width


def nose(width, half, y, lamp_y, tail_y, lamp_w=0.34):
    """Lamps, grille, plates and the bumpers' lower lips."""
    w = width(half)
    for s in (-1, 1):
        block(CHROME, s * (w - 0.33), lamp_y, half - 0.016, lamp_w + 0.03, 0.11, 0.05, 0.035, 3)
        block(HEAD, s * (w - 0.33), lamp_y, half + 0.004, lamp_w - 0.04, 0.07, 0.03, 0.02, 3)
        block(TAIL, s * (width(-half) - 0.24), tail_y, -half - 0.006, 0.3, 0.13, 0.035, 0.018)
    block(TRIM, 0, lamp_y - 0.01, half - 0.004, (w - 0.56) * 2 - 0.06, 0.15, 0.03, 0.01)
    for dy in (-0.035, 0.0, 0.035):
        block(CHROME, 0, lamp_y - 0.01 + dy, half + 0.014, (w - 0.56) * 2 - 0.12, 0.012, 0.012)
    block(TRIM, 0, y, half - 0.02, w * 1.66, 0.17, 0.09, 0.04)
    block(TRIM, 0, y, -half + 0.02, width(-half) * 1.66, 0.17, 0.09, 0.04)
    block('p_f2ecd0', 0, y + 0.02, half + 0.03, 0.36, 0.1, 0.012)
    block('p_f2ecd0', 0, y + 0.2, -half - 0.012, 0.36, 0.1, 0.012)


def sedan(kind='sedan'):
    width = shell({
        'length': 4.7, 'width': 0.945, 'floor': 0.27, 'wheels': (1.43, -1.39, 0.35),
        'top': [(-2.35, 0.88), (-2.24, 1.02), (-1.5, 1.08), (-1.3, 1.17), (-0.86, 1.45), (-0.52, 1.54), (0.02, 1.54), (0.34, 1.47),
                (1.12, 1.03), (1.6, 0.97), (2.05, 0.9), (2.28, 0.82), (2.35, 0.7)],
        'belt': [(-2.35, 0.86), (-2.2, 0.99), (-1.4, 1.04), (1.12, 0.99), (1.9, 0.9), (2.35, 0.69)],
        'side': [(-0.98, 0.72)], 'screen': [(-1.28, -0.66), (0.14, 1.08)], 'posts': [(-0.27, -0.16)],
        'doors': [0.78, -0.21, -1.02],
    })
    nose(width, 2.35, 0.4, 0.6, 0.79)
    mirrors(0.86, 1.07, 0.91)
    for s in (-1, 1):
        wheel(s * 0.83, 1.43, 0.35)
        wheel(s * 0.83, -1.39, 0.35)
    if kind == 'taxi':
        block(TRIM, 0, 1.58, -0.24, 0.5, 0.05, 0.2, 0.015)
        block('g8_ffe9a0', 0, 1.66, -0.24, 0.66, 0.13, 0.22, 0.045)
        for s in (-1, 1):
            for k in range(12):
                z = -0.78 + k * 0.125
                for row in range(2):
                    block('p_121214' if (k + row) % 2 else 'p_f2ecd0', s * (width(z) + 0.004), 0.7 + row * 0.07, z, 0.005, 0.07, 0.125)


def suv():
    width = shell({
        'length': 4.68, 'width': 0.985, 'floor': 0.34, 'wheels': (1.45, -1.4, 0.39), 'taper': 0.1,
        'top': [(-2.34, 1.12), (-2.28, 1.66), (-2.06, 1.84), (-1.0, 1.9), (0.0, 1.88), (0.42, 1.8), (1.18, 1.21), (1.75, 1.14), (2.2, 1.04), (2.34, 0.82)],
        'belt': [(-2.34, 1.1), (-2.2, 1.19), (1.2, 1.18), (1.85, 1.1), (2.34, 0.8)],
        'side': [(-2.02, 0.82)], 'screen': [(-2.3, -2.1), (0.3, 1.14)], 'posts': [(-0.3, -0.18), (-1.34, -1.22)],
        'doors': [0.85, -0.23, -1.27],
    })
    nose(width, 2.34, 0.5, 0.72, 1.06, 0.38)
    mirrors(0.93, 1.27, 0.95)
    for s in (-1, 1):
        block(CHROME, s * 0.62, 1.93, -0.8, 0.045, 0.045, 1.9, 0.018)
        block(TRIM, s * 0.985, 0.42, 0.02, 0.09, 0.09, 1.9, 0.03)
        wheel(s * 0.86, 1.45, 0.39, 0.3)
        wheel(s * 0.86, -1.4, 0.39, 0.3)


def van():
    width = shell({
        'length': 4.84, 'width': 1.02, 'floor': 0.32, 'wheels': (1.55, -1.45, 0.36), 'taper': 0.08,
        'top': [(-2.42, 1.36), (-2.38, 2.24), (-2.18, 2.4), (-1.0, 2.43), (0.9, 2.41), (1.22, 2.3), (1.98, 1.38), (2.28, 1.18), (2.42, 0.8)],
        'belt': [(-2.42, 1.34), (1.6, 1.34), (2.0, 1.28), (2.42, 0.78)],
        'side': [(0.62, 1.86)], 'screen': [(1.28, 1.92)], 'posts': [],
        'doors': [1.78, 0.56, -0.7],
    })
    nose(width, 2.42, 0.46, 0.7, 0.98, 0.3)
    mirrors(1.82, 1.55, 1.0)
    for s in (-1, 1):
        block('p_e8e4da', s * 1.022, 1.58, -0.9, 0.006, 0.42, 1.9)
        block(TRIM, s * 1.02, 0.46, 0.05, 0.06, 0.16, 2.2, 0.03)
        wheel(s * 0.89, 1.55, 0.36, 0.28)
        wheel(s * 0.89, -1.45, 0.36, 0.28)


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
