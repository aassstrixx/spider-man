"""Trees and street furniture, all of our own design, exported for the game.

    /opt/blender-venv/bin/python tools/blender/street.py

Each model is built at the origin facing +z (towards the road) and tagged with
the name of the prop it stands for; leaf work is tagged <name>~leaf so that the
game can light a crown as one soft mass.
"""
import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import cyl, dome, export, loft, mesh, prism, reset, rounded, smooth, tag  # noqa: E402
from mathutils import Vector  # noqa: E402  (comes with bpy, which common loads)

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'src', 'assets', 'models', 'street.glb')
TAU = math.tau


def p(hex6):
    return 'p_' + hex6


def box(mat, x, y, z, w, h, d, bevel=0.0):
    """A box centred at (x, z) standing from y to y + h."""
    ob = prism(mat, [(x - w / 2, z - d / 2), (x + w / 2, z - d / 2), (x + w / 2, z + d / 2), (x - w / 2, z + d / 2)], y, y + h, False)
    if bevel:
        rounded(ob, bevel, 2)
    return ob


def tube(mat, a, b, r0, r1=None, sides=6):
    """A rod from point a to point b."""
    r1 = r0 if r1 is None else r1
    a, b = Vector(a), Vector(b)
    d = (b - a).normalized()
    u = d.orthogonal().normalized()
    v = d.cross(u)
    verts = []
    for centre, r in ((a, r0), (b, r1)):
        for i in range(sides):
            t = TAU * i / sides
            verts.append(tuple(centre + (u * math.cos(t) + v * math.sin(t)) * r))
    faces = [(i, (i + 1) % sides, sides + (i + 1) % sides, sides + i) for i in range(sides)]
    faces += [tuple(range(sides - 1, -1, -1)), tuple(range(sides, 2 * sides))]
    ob = mesh('d', mat, verts, faces)
    smooth(ob, 50)
    return ob


def path(mat, points, r, sides=6):
    for a, b in zip(points, points[1:]):
        tube(mat, a, b, r, r, sides)


def turned(mat, x, z, profile, sides=12):
    """A body of revolution from [(radius, height)] pairs."""
    for (r0, y0), (r1, y1) in zip(profile, profile[1:]):
        ob = cyl(mat, x, z, y0, y1, max(r0, 0.01), max(r1, 0.01), sides, False)
        smooth(ob, 45)


# ------------------------------------------------------------------- foliage

def unwrap(ob, uv):
    """Give every face of `ob` these corners of the leaf picture (x < 0: solid)."""
    layer = ob.data.uv_layers.new()
    for poly in ob.data.polygons:
        for k, loop in enumerate(poly.loop_indices):
            layer.data[loop].uv = uv[k % len(uv)]


def core(cx, cy, cz, r, shade, rnd, rows=5, cols=8, fill=0.54):
    """A lumpy round mass."""
    if True:
        verts = [(cx, cy - r * fill * 0.9, cz)]
        for i in range(1, rows):
            a = -math.pi / 2 + math.pi * i / rows
            for j in range(cols):
                t = TAU * j / cols + i * 0.4
                k = r * (fill + rnd.random() * 0.14)
                verts.append((cx + math.cos(a) * math.cos(t) * k, cy + math.sin(a) * k * 0.85, cz + math.cos(a) * math.sin(t) * k))
        verts.append((cx, cy + r * fill * 0.9, cz))
        top = len(verts) - 1
        faces = [(0, 1 + j, 1 + (j + 1) % cols) for j in range(cols)]
        for i in range(rows - 2):
            base = 1 + i * cols
            faces += [(base + j, base + cols + j, base + cols + (j + 1) % cols, base + (j + 1) % cols) for j in range(cols)]
        base = 1 + (rows - 2) * cols
        faces += [(base + (j + 1) % cols, base + j, top) for j in range(cols)]
        unwrap(mesh('d', 'l_' + shade, verts, faces), [(-1.0, 0.0)])


def leaves(name, clumps, count, size, shades, seed):
    """A crown: sprays of leaves all over a few round masses, on a dim core.
    Beside it, a plain version of a few faces for trees seen from further off."""
    rnd = random.Random(seed)
    tag(name + '~far')
    for (cx, cy, cz), r in clumps[:4]:
        core(cx, cy, cz, r, shades[1], rnd, 4, 6, 0.86)
    tag(name + '~leaf')
    total = sum(r * r for _, r in clumps)
    for (cx, cy, cz), r in clumps:
        # the core that hides the gaps
        core(cx, cy, cz, r, shades[2], rnd)
        # the sprays: square cards, the leaf picture cut out of each
        n = max(6, int(count * 0.42 * r * r / total))
        golden = math.pi * (3 - math.sqrt(5))
        for i in range(n):
            y = 1 - 2 * (i + 0.5) / n
            rad = math.sqrt(1 - y * y)
            t = i * golden + rnd.random()
            out = Vector((math.cos(t) * rad, y, math.sin(t) * rad))
            at = Vector((cx, cy, cz)) + Vector((out.x, out.y * 0.85, out.z)) * r * (0.78 + rnd.random() * 0.34)
            # (tipped well away from the surface of the mass, so no face of it reads as a shell)
            face = (out + Vector((rnd.random() - 0.5, rnd.random() - 0.3, rnd.random() - 0.5)) * 1.5).normalized()
            u = face.orthogonal().normalized()
            v = face.cross(u)
            a = rnd.random() * TAU
            u, v = u * math.cos(a) + v * math.sin(a), v * math.cos(a) - u * math.sin(a)
            s = size * 1.75 * (0.75 + rnd.random() * 0.5)
            pts = [at - u * s - v * s, at + u * s - v * s, at + u * s + v * s, at - u * s + v * s]
            shade = shades[0] if y + rnd.random() * 0.8 > 0.55 else shades[1]
            unwrap(mesh('d', 'l_' + shade, [tuple(q) for q in pts], [(0, 1, 2, 3)]), [(0, 0), (1, 0), (1, 1), (0, 1)])


# ('k': painted its own colour, whatever the tree is tinted. Neutral grey-browns,
# a little on the cool side, so that warm evening light does not turn them olive.)
PLANE = ['k_8a7a66', 'k_b0a38c', 'k_665646']   # a street plane's flaking patches
RIDGE = ['k_847060', 'k_524238']               # furrowed bark: ridge and groove


def stem(height, girth, rnd, plane):
    """The bole: patched and smooth for a plane, ridged for the rest."""
    sides, stack = 12, [(girth * 1.7, 0.0), (girth * 1.15, 0.25), (girth * 1.05, 0.7)]
    for i in range(1, 7):
        y = 0.7 + (height - 0.7) * i / 6
        stack.append((girth * (1.05 - 0.25 * i / 6), y))
    verts = []
    for r, y in stack:
        for j in range(sides):
            a = TAU * j / sides + (0 if plane else math.sin(y * 2.1 + j) * 0.09)
            k = r if plane or j % 2 == 0 else r * 0.82
            verts.append((math.cos(a) * k, y, math.sin(a) * k))
    patches = {}
    for i in range(len(stack) - 1):
        for j in range(sides):
            if plane:
                # patches a few faces across
                key = ((j + (i // 2)) // 2 % 6, i // 2 + (1 if rnd.random() < 0.3 else 0))
                if key not in patches:
                    patches[key] = rnd.choices(PLANE, (0.5, 0.3, 0.2))[0]
                mat = patches[key] if rnd.random() < 0.85 else rnd.choice(PLANE)
            else:
                mat = RIDGE[1] if j % 2 or rnd.random() < 0.15 else RIDGE[0]
            c, d = i * sides + j, i * sides + (j + 1) % sides
            mesh('d', mat, [verts[c], verts[c + sides], verts[d + sides], verts[d]], [(0, 1, 2, 3)])


def trunk(height, girth, limbs, seed, plane=False):
    rnd = random.Random(seed)
    stem(height, girth, rnd, plane)
    limb = PLANE[0] if plane else RIDGE[0]
    for i in range(limbs):
        a = TAU * i / limbs + rnd.random() * 0.6
        start = (0, height * (0.78 + 0.2 * rnd.random()), 0)
        reach = 0.9 + rnd.random() * 0.7
        mid = (math.cos(a) * reach * 0.55, start[1] + 0.8, math.sin(a) * reach * 0.55)
        end = (math.cos(a) * reach, start[1] + 1.5 + rnd.random() * 0.5, math.sin(a) * reach)
        tube(limb, start, mid, girth * 0.55, girth * 0.38, 5)
        tube(limb, mid, end, girth * 0.38, girth * 0.16, 5)


def tree_broad():
    tag('tree~far')
    turned(PLANE[0], 0, 0, [(0.2, 0.0), (0.12, 3.8)], 5)
    tag('tree')
    trunk(3.0, 0.17, 5, 3, plane=True)
    leaves('tree', [((0, 4.9, 0), 1.75), ((1.25, 4.4, 0.4), 1.2), ((-1.15, 4.5, -0.5), 1.25), ((0.2, 4.3, -1.25), 1.05),
                    ((-0.3, 4.2, 1.2), 1.1), ((0.3, 6.0, 0.2), 1.15)], 620, 0.31, ['ffffff', 'dcdcdc', 'b0b0b0'], 11)


def tree_round():
    tag('tree1~far')
    turned(RIDGE[0], 0, 0, [(0.2, 0.0), (0.12, 3.4)], 5)
    tag('tree1')
    trunk(2.6, 0.13, 4, 5)
    leaves('tree1', [((0, 4.1, 0), 1.55), ((0.75, 3.7, -0.5), 0.95), ((-0.8, 3.8, 0.5), 0.95), ((0.0, 5.0, 0.1), 1.0)], 460, 0.26, ['ffffff', 'e0e0e0', 'b4b4b4'], 23)


def tree_tall():
    tag('tree2~far')
    turned(RIDGE[0], 0, 0, [(0.2, 0.0), (0.12, 4.0)], 5)
    tag('tree2')
    trunk(3.2, 0.15, 3, 8)
    leaves('tree2', [((0, 3.9, 0), 1.25), ((0.15, 5.1, 0.1), 1.3), ((-0.1, 6.3, -0.1), 1.05), ((0.05, 7.3, 0), 0.7)], 480, 0.26, ['ffffff', 'dcdcdc', 'acacac'], 37)


def tree_pit():
    tag('treepit')
    iron, soil = p('2c2a30'), p('4a3a30')
    box(soil, 0, 0.0, 0, 1.3, 0.05, 2.0)
    for x in (-0.68, 0.68):
        box(iron, x, 0.36, 0, 0.04, 0.05, 2.08)
        for i in range(7):
            box(iron, x, 0.0, -1.0 + i / 3, 0.025, 0.38, 0.025)
    for z in (-1.02, 1.02):
        box(iron, 0, 0.36, z, 1.4, 0.05, 0.04)
        for i in range(4):
            box(iron, -0.45 + i * 0.3, 0.0, z, 0.025, 0.38, 0.025)


# ------------------------------------------------------------------ furniture

def lamp():
    tag('lamp')
    pole, trim = p('4a4a58'), p('6a6a78')
    turned(pole, 0, 0, [(0.24, 0.0), (0.22, 0.45), (0.13, 0.6), (0.105, 3.4), (0.08, 6.1)], 8)
    turned(trim, 0, 0, [(0.15, 0.55), (0.15, 0.68)], 8)
    path(pole, [(0, 6.1, 0), (0, 6.55, 0.18), (0, 6.75, 0.55), (0, 6.72, 1.2)], 0.055)
    path(pole, [(0, 5.55, 0.08), (0, 6.2, 0.45), (0, 6.68, 0.75)], 0.025, 5)
    rounded(prism(pole, [(-0.16, 1.1), (0.16, 1.1), (0.2, 1.75), (-0.2, 1.75)], 6.62, 6.82, False), 0.06, 2)
    box('g18_ffd890', 0, 6.56, 1.45, 0.24, 0.07, 0.46)


def signal():
    tag('signal')
    pole, case = p('50505c'), p('d8a020')
    turned(pole, 0, 0, [(0.2, 0.0), (0.17, 0.4), (0.11, 0.55), (0.085, 5.6)], 8)
    # the mast arm out over the road (+z), a head at its end and another on the pole,
    # both looking down +x at whoever is coming
    path(pole, [(0, 5.5, 0), (0, 5.75, 3.6)], 0.07, 6)
    path(pole, [(0, 4.7, 0), (0, 5.62, 1.5)], 0.03, 5)
    for y, z in ((4.78, 3.45), (3.2, 0.24)):
        box(case, 0, y, z, 0.3, 0.98, 0.34, 0.05)
        for i in range(3):
            ly = y + 0.19 + i * 0.3
            turned_lens(0.155, ly, z)
            box(case, 0.22, ly + 0.11, z, 0.16, 0.03, 0.26)
    # the walking figure's box
    box(p('2c2c34'), 0.0, 2.5, -0.2, 0.34, 0.34, 0.14, 0.03)


def turned_lens(x, y, z):
    pts = [(x, y + 0.11 * math.sin(TAU * i / 10), z + 0.11 * math.cos(TAU * i / 10)) for i in range(10)]
    mesh('d', p('1c1a22'), pts, [tuple(range(10))])


def hydrant():
    tag('hydrant')
    body, cap = p('ffffff'), p('e8e8e8')
    turned(body, 0, 0, [(0.2, 0.0), (0.2, 0.08), (0.15, 0.1), (0.15, 0.52), (0.19, 0.54), (0.19, 0.6), (0.15, 0.62), (0.11, 0.74), (0.04, 0.78)], 10)
    turned(cap, 0, 0, [(0.035, 0.77), (0.035, 0.84)], 5)
    tube(cap, (-0.24, 0.42, 0), (0.24, 0.42, 0), 0.07, 0.07, 8)
    tube(cap, (0, 0.36, 0.1), (0, 0.36, 0.25), 0.1, 0.1, 8)


def trash():
    tag('trash')
    wire, liner = p('5c6a60'), p('20202a')
    for i in range(16):
        a = TAU * i / 16
        tube(wire, (math.cos(a) * 0.22, 0.04, math.sin(a) * 0.22), (math.cos(a) * 0.31, 0.92, math.sin(a) * 0.31), 0.012, 0.012, 4)
    for y, r in ((0.05, 0.22), (0.5, 0.27), (0.92, 0.31)):
        path(wire, [(math.cos(TAU * i / 12) * r, y, math.sin(TAU * i / 12) * r) for i in range(13)], 0.018, 4)
    turned(liner, 0, 0, [(0.19, 0.06), (0.27, 0.86), (0.28, 0.9)], 10)


def mailbox():
    tag('mailbox')
    blue, dark = p('2a4a8a'), p('20283c')
    for x in (-0.2, 0.2):
        for z in (-0.18, 0.18):
            box(dark, x, 0, z, 0.06, 0.28, 0.06)
    box(blue, 0, 0.26, 0, 0.54, 0.72, 0.48, 0.03)
    # the rounded hood
    n = 8
    ring = [(0.24 * math.cos(math.pi * i / n), 0.98 + 0.24 * math.sin(math.pi * i / n)) for i in range(n + 1)]
    verts = [(-0.27, y, z) for z, y in ring] + [(0.27, y, z) for z, y in ring]
    faces = [(i, i + 1, n + 2 + i, n + 1 + i) for i in range(n)]
    faces += [tuple(range(n, -1, -1)), tuple(range(n + 1, 2 * n + 2))]
    ob = mesh('d', blue, verts, faces)
    smooth(ob, 40)
    box(dark, 0, 0.92, 0.245, 0.34, 0.05, 0.02)
    box(p('e8e4d8'), 0, 0.62, 0.245, 0.4, 0.14, 0.012)


def bench():
    tag('bench')
    wood, iron = p('b87a44'), p('2e2c34')
    for i in range(3):
        box(wood, 0, 0.44, -0.1 + i * 0.15, 1.8, 0.045, 0.12, 0.012)
    for i in range(3):
        box(wood, 0, 0.6 + i * 0.14, -0.25 - i * 0.035, 1.8, 0.11, 0.045, 0.012)
    for x in (-0.82, 0.0, 0.82):
        path(iron, [(x, 0, 0.24), (x, 0.43, 0.24), (x, 0.43, -0.18), (x, 0.98, -0.34)], 0.028, 5)
        tube(iron, (x, 0, -0.2), (x, 0.43, -0.18), 0.028, 0.028, 5)
    for x in (-0.86, 0.86):
        path(iron, [(x, 0.45, 0.22), (x, 0.66, 0.18), (x, 0.66, -0.22)], 0.025, 5)


def bollard():
    tag('bollard')
    steel = p('8a8c98')
    turned(steel, 0, 0, [(0.11, 0.0), (0.1, 0.82), (0.115, 0.84), (0.115, 0.9), (0.08, 0.96), (0.02, 0.98)], 10)
    turned(p('e8c040'), 0, 0, [(0.106, 0.68), (0.106, 0.76)], 10)


def planter():
    tag('planter')
    stone, soil = p('b8b0a4'), p('46362c')
    turned(stone, 0, 0, [(0.5, 0.0), (0.68, 0.5), (0.74, 0.56), (0.74, 0.66), (0.62, 0.66), (0.62, 0.55)], 14)
    turned(soil, 0, 0, [(0.62, 0.55), (0.02, 0.58)], 14)
    leaves('planter', [((0, 0.9, 0), 0.42), ((0.3, 0.78, 0.15), 0.3), ((-0.28, 0.8, -0.18), 0.3)], 130, 0.11, ['6aa83c', '4c8a34', '2c5a2a'], 51)
    tag('planter')
    rnd = random.Random(9)
    for i in range(22):
        a, r = rnd.random() * TAU, 0.22 + rnd.random() * 0.34
        y = 0.72 + rnd.random() * 0.34 - r * 0.3
        box(p(('e0485a', 'f0c030', 'f4f0e8')[i % 3]), math.cos(a) * r, y, math.sin(a) * r, 0.07, 0.05, 0.07)


def cafe():
    tag('cafe')
    metal, cloth = p('9a9ca8'), p('ffffff')
    turned(metal, 0, 0, [(0.26, 0.0), (0.03, 0.04), (0.03, 0.72), (0.4, 0.73), (0.4, 0.76)], 14)
    tube(metal, (0, 0.76, 0), (0, 2.3, 0), 0.022, 0.022, 6)
    # an umbrella of eight gores, every other one paler
    n = 8
    for i in range(n):
        a, b = TAU * i / n, TAU * (i + 1) / n
        ea = (math.cos(a) * 1.15, 2.05, math.sin(a) * 1.15)
        eb = (math.cos(b) * 1.15, 2.05, math.sin(b) * 1.15)
        mat = cloth if i % 2 else p('e4e4e4')
        mesh('d', mat, [(0, 2.42, 0), eb, ea], [(0, 1, 2)])
        mesh('d', p('b0b0b0'), [(0, 2.40, 0), ea, eb], [(0, 1, 2)])
        mesh('d', mat, [ea, eb, (eb[0], 1.93, eb[2]), (ea[0], 1.93, ea[2])], [(0, 1, 2, 3), (3, 2, 1, 0)])
    # two chairs, facing the table
    for side in (-1, 1):
        x = side * 0.72
        box(metal, x, 0.44, 0, 0.42, 0.04, 0.42, 0.01)
        for dx in (-0.18, 0.18):
            for dz in (-0.18, 0.18):
                tube(metal, (x + dx, 0, dz), (x + dx * 0.9, 0.44, dz * 0.9), 0.015, 0.015, 4)
        back = x + side * 0.2
        for dz in (-0.18, 0.18):
            tube(metal, (back, 0.44, dz), (back + side * 0.05, 0.9, dz), 0.017, 0.017, 4)
        for y in (0.68, 0.84):
            box(metal, back + side * 0.035, y, 0, 0.025, 0.07, 0.38)


def cart():
    tag('cart')
    steel, dark, cloth = p('d8dce4'), p('2a2832'), p('ffffff')
    box(steel, 0, 0.45, 0, 1.7, 0.7, 0.85, 0.05)
    box(p('c0c4cc'), 0, 1.15, 0, 1.78, 0.06, 0.93, 0.015)
    box(cloth, 0, 0.55, 0.44, 1.5, 0.42, 0.02)
    for x in (-0.62, 0.62):
        for z in (-0.46, 0.46):
            tube(dark, (x, 0.3, z - 0.06), (x, 0.3, z + 0.06), 0.3, 0.3, 12)
    for i in range(3):
        box(p('a8acb8'), -0.5 + i * 0.4, 1.21, 0.05, 0.3, 0.05, 0.4, 0.01)
    box(dark, 0.62, 1.21, -0.1, 0.3, 0.3, 0.34, 0.03)
    for x in (-0.7, 0.7):
        tube(steel, (x, 1.2, -0.3), (x, 2.25, -0.3), 0.022, 0.022, 5)
    n = 8
    for i in range(n):
        u0, u1 = -0.98 + 1.96 * i / n, -0.98 + 1.96 * (i + 1) / n
        mat = cloth if i % 2 else p('f4e8c8')
        mesh('d', mat, [(u0, 2.42, -0.35), (u1, 2.42, -0.35), (u1, 2.18, 0.72), (u0, 2.18, 0.72)], [(0, 1, 2, 3), (3, 2, 1, 0)])
        mesh('d', mat, [(u0, 2.18, 0.72), (u1, 2.18, 0.72), (u1, 2.02, 0.72), (u0, 2.02, 0.72)], [(0, 1, 2, 3), (3, 2, 1, 0)])
    box('g12_ffd890', 0, 2.1, -0.3, 1.3, 0.05, 0.08)


def busstop():
    tag('busstop')
    steel, roof, glass = p('6a6e7c'), p('3a3e4c'), p('9cc4d8')
    for x in (-1.7, 0.55, 1.7):
        box(steel, x, 0, -0.55, 0.07, 2.45, 0.07)
    box(steel, -1.7, 0, 0.45, 0.07, 2.45, 0.07)
    box(roof, 0, 2.45, -0.05, 3.7, 0.12, 1.5, 0.04)
    for x, w in ((-0.58, 2.15), (1.12, 1.05)):
        for y in (0.5, 1.45, 2.3):
            box(steel, x, y, -0.55, w, 0.035, 0.035)
        for i in range(int(w / 0.4) + 1):
            box(glass, x - w / 2 + 0.2 + i * 0.4, 0.55, -0.55, 0.012, 1.75, 0.012)
    # the lit panel at the far end: our own blocks of colour, no lettering
    box(steel, 1.7, 0.35, -0.05, 0.1, 1.9, 1.05, 0.02)
    box('g11_f4ecd8', 1.63, 0.45, -0.05, 0.02, 1.7, 0.92)
    box('g9_e0485a', 1.615, 1.45, -0.05, 0.015, 0.55, 0.78)
    box('g9_2ab0b8', 1.615, 0.6, -0.25, 0.015, 0.7, 0.36)
    box(p('9a6a3c'), -0.6, 0.45, -0.32, 1.9, 0.05, 0.36, 0.012)
    for x in (-1.4, 0.2):
        box(steel, x, 0, -0.32, 0.05, 0.45, 0.3)


def meter():
    tag('meter')
    steel, dark = p('5a6a80'), p('222430')
    tube(steel, (0, 0, 0), (0, 1.0, 0), 0.04, 0.04, 6)
    box(steel, 0, 1.0, 0, 0.24, 0.44, 0.16, 0.04)
    box(dark, 0, 1.22, 0.082, 0.16, 0.14, 0.01)
    box(p('3ac070'), 0, 1.46, 0, 0.2, 0.05, 0.13, 0.015)


def bikerack():
    tag('bikerack')
    steel = p('9498a4')
    for x in (-0.6, 0.0, 0.6):
        path(steel, [(x, 0, -0.3), (x, 0.68, -0.3), (x, 0.8, -0.18), (x, 0.8, 0.18), (x, 0.68, 0.3), (x, 0, 0.3)], 0.028, 6)


def newsbox():
    tag('newsbox')
    body, glass = p('ffffff'), p('2a3040')
    box(p('2a2832'), 0, 0, 0, 0.1, 0.34, 0.1)
    box(body, 0, 0.32, 0, 0.46, 0.78, 0.4, 0.05)
    box(glass, 0, 0.66, 0.202, 0.34, 0.34, 0.012)
    box(p('e8e4d8'), 0, 0.72, 0.21, 0.26, 0.22, 0.006)
    box(p('c0c4cc'), 0, 0.5, 0.21, 0.22, 0.04, 0.02)


def barrier():
    tag('barrier')
    steel = p('b0b4c0')
    path(steel, [(-1.1, 0.12, 0), (-1.1, 1.05, 0), (1.1, 1.05, 0), (1.1, 0.12, 0)], 0.028, 6)
    tube(steel, (-1.1, 0.3, 0), (1.1, 0.3, 0), 0.022, 0.022, 5)
    for i in range(13):
        x = -0.96 + i * 0.16
        tube(steel, (x, 0.3, 0), (x, 1.04, 0), 0.012, 0.012, 4)
    for x in (-0.85, 0.85):
        tube(steel, (x, 0.04, -0.32), (x, 0.04, 0.32), 0.028, 0.028, 5)
        tube(steel, (x, 0.04, 0), (x, 0.3, 0), 0.022, 0.022, 5)


def cone():
    tag('cone')
    orange, white = p('f06a20'), p('f4f0e8')
    box(p('2a2832'), 0, 0, 0, 0.42, 0.05, 0.42, 0.015)
    turned(orange, 0, 0, [(0.16, 0.05), (0.12, 0.3)], 10)
    turned(white, 0, 0, [(0.12, 0.3), (0.095, 0.45)], 10)
    turned(orange, 0, 0, [(0.095, 0.45), (0.04, 0.78), (0.03, 0.8)], 10)


def kiosk():
    tag('kiosk')
    green, dark, roof = p('2a6a54'), p('1c2a28'), p('20483c')
    box(green, 0, 0, -0.55, 3.0, 2.4, 0.3, 0.04)
    for x in (-1.4, 1.4):
        box(green, x, 0, 0.0, 0.22, 2.4, 1.2, 0.03)
    box(green, 0, 0, 0.45, 2.7, 0.95, 0.3, 0.04)
    box(dark, 0, 0.95, -0.36, 2.6, 1.3, 0.08)
    rnd = random.Random(4)
    for row in range(3):
        for i in range(10):
            box(p(rnd.choice(('e0485a', 'f0c030', '2ab0b8', 'f4f0e8', '8a5ac8', '4aa04c'))), -1.12 + i * 0.25, 1.05 + row * 0.4, -0.3, 0.2, 0.3, 0.04)
    for i in range(9):
        box(p(rnd.choice(('e0485a', 'f0c030', '2ab0b8', 'f4f0e8'))), -1.1 + i * 0.27, 0.96, 0.45, 0.22, 0.09, 0.26, 0.01)
    loft(roof, [(-1.75, -0.85), (1.75, -0.85), (1.75, 1.0), (-1.75, 1.0)], 2.4, [(-1.55, -0.7), (1.55, -0.7), (1.55, 0.75), (-1.55, 0.75)], 2.72, False)
    box('g12_ffd890', 0, 2.28, 0.55, 2.4, 0.08, 0.1)


def subway():
    tag('subway')
    iron, stone, dark = p('2c5a44'), p('8a8690'), p('14121a')
    # a stair down behind a railing, open towards +x
    box(dark, 0, 0.02, 0, 2.7, 0.015, 1.5)
    for i in range(7):
        box(p('5a5662'), 1.2 - i * 0.36, 0.035 + 0.002 * i, 0, 0.1, 0.012, 1.45)
    for z in (-0.82, 0.82):
        box(stone, -0.02, 0, z, 2.86, 0.16, 0.14, 0.02)
        box(iron, -0.02, 1.02, z, 2.86, 0.07, 0.07)
        for i in range(19):
            box(iron, -1.4 + i * 0.156, 0.16, z, 0.03, 0.88, 0.03)
    box(stone, -1.42, 0, 0, 0.14, 0.16, 1.78, 0.02)
    box(iron, -1.42, 1.02, 0, 0.07, 0.07, 1.7)
    for i in range(10):
        box(iron, -1.42, 0.16, -0.72 + i * 0.16, 0.03, 0.88, 0.03)
    for z in (-0.82, 0.82):
        tube(iron, (1.46, 0, z), (1.46, 2.2, z), 0.05, 0.04, 6)
        dome('g16_6ae890', 1.46, z, 2.36, 0.16, 0.17, 10, 3, False)
        turned('g10_6ae890', 1.46, z, [(0.02, 2.18), (0.16, 2.36)], 10)
    box(p('1c1c28'), 1.46, 1.75, 0, 0.06, 0.3, 1.6)
    box('g9_f4f0e8', 1.495, 1.82, 0, 0.012, 0.16, 1.3)


def clockpost():
    tag('clockpost')
    iron, gold = p('28303c'), p('d8a838')
    turned(iron, 0, 0, [(0.34, 0.0), (0.3, 0.2), (0.18, 0.4), (0.12, 1.0), (0.09, 3.4), (0.14, 3.55)], 10)
    turned(gold, 0, 0, [(0.15, 0.95), (0.15, 1.05)], 10)
    for y, r in ((4.15, 0.6), ):
        tube(iron, (0, y, -0.14), (0, y, 0.14), r, r, 20)
        for side in (-1, 1):
            tube(gold, (0, y, side * 0.13), (0, y, side * 0.165), r * 0.95, r * 0.95, 20)
            tube('g8_fbf4e0', (0, y, side * 0.16), (0, y, side * 0.172), r * 0.8, r * 0.8, 20)
            for k in range(12):
                a = TAU * k / 12
                box(iron, math.sin(a) * r * 0.66, y + math.cos(a) * r * 0.66 - 0.02, side * 0.178, 0.035, 0.045, 0.006)
            tube(iron, (0, y, side * 0.19), (side * 0.22, y + 0.16, side * 0.19), 0.02, 0.012, 4)
            tube(iron, (0, y, side * 0.19), (-side * 0.09, y + 0.4, side * 0.19), 0.016, 0.008, 4)
    turned(gold, 0, 0, [(0.16, 4.72), (0.05, 4.9), (0.08, 4.98), (0.01, 5.1)], 8)


def flag():
    """A pole leaning out from a wall (at z = 0) with a flag of stripes and a blue corner."""
    tag('flag')
    pole = p('d8d8e0')
    tube(pole, (0, 0, 0), (0, 1.1, 2.4), 0.045, 0.035, 6)
    dome(p('d8a838'), 0, 2.4, 1.08, 0.08, 0.1, 8, 2, False)
    nu, nv = 8, 7

    def at(i, j):
        u = i / nu
        # along the pole, and hanging from it, rippled
        z = 0.75 + 1.55 * u
        y = 1.1 * z / 2.4 - 0.05 - (j / nv) * 1.0 - 0.12 * u
        x = 0.09 * math.sin(u * 7.0 + j * 0.3) * (0.3 + u)
        return (x, y, z)

    for i in range(nu):
        for j in range(nv):
            mat = p('2a3a7a') if i >= nu - 4 and j < 4 else p('c83040' if j % 2 == 0 else 'f4f0e8')
            quad = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)]
            mesh('d', mat, quad, [(0, 1, 2, 3)])
            mesh('d', mat, quad, [(3, 2, 1, 0)])


reset()
for build in (tree_broad, tree_round, tree_tall, tree_pit, lamp, signal, hydrant, trash, mailbox, bench, bollard, planter, cafe, cart,
              busstop, meter, bikerack, newsbox, barrier, cone, kiosk, subway, clockpost, flag):
    build()
export(OUT, normals=True, uvs=True)
print('wrote', OUT, os.path.getsize(OUT), 'bytes')
