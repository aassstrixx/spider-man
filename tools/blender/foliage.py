"""Shapes shared by the scripts that model the street and its greenery: boxes,
rods, turned bodies and leaf work."""
import math
import random

from common import cyl, mesh, prism, rounded, smooth, tag
from mathutils import Vector  # (comes with bpy, which common loads)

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
