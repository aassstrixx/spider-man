#!/usr/bin/env python3
"""Paint Niko's spider for the suit: python3 tools/emblem.py

His own mark, a spider put together from shards as if a pane had broken in its
shape: faceted head and body, a crack through the tail, eight jagged legs no two
of which match. Here it is painted by hand, large: brush-worn edges, dry-brush
tails, paint running from its low points, a soft mist of spray and a glow.

Writes src/assets/textures/emblem_{a,b,c}.png, three ways of drawing it for the
chest (the back shows the same one). Each covers the square of the figure at rest
x -0.17..0.17, y 1.07..1.45 m, as seen by someone looking at it, and holds
R paint, G glow, B how deep a red.
"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

OUT = Path(__file__).resolve().parent.parent / 'src/assets/textures'
X0, X1, Y0, Y1 = -0.17, 0.17, 1.07, 1.45
W, H = 768, 858
OVER = 2
PX = W * OVER / (X1 - X0)  # pixels to the metre while painting

xs = X0 + (np.arange(W * OVER) + 0.5) / PX
ys = Y1 - (np.arange(H * OVER) + 0.5) / PX
GX, GY = np.meshgrid(xs.astype(np.float32), ys.astype(np.float32))

# the shards, in units of the emblem's width, y up
SHARDS = [
    ([(-0.02, 0.33), (0.12, 0.22), (0.03, 0.14), (-0.1, 0.21)], False),  # head: a chipped wedge
    ([(-0.12, 0.14), (0.02, 0.11), (-0.02, -0.08), (-0.13, 0.0)], False),  # fore body in two facets
    ([(0.04, 0.11), (0.14, 0.04), (0.09, -0.06), (0.01, -0.07)], True),
    ([(-0.11, -0.1), (0.015, -0.11), (-0.01, -0.33), (-0.05, -0.6), (-0.14, -0.27)], False),  # the tail's long splinter
    ([(0.045, -0.1), (0.14, -0.2), (0.035, -0.44), (0.015, -0.3)], True),  # cracked from a shorter one
]
LEGS = [
    [(-0.06, 0.1), (-0.2, 0.25), (-0.18, 0.3), (-0.33, 0.62)],
    [(-0.1, 0.05), (-0.34, 0.14), (-0.37, 0.09), (-0.58, 0.2)],
    [(-0.11, -0.01), (-0.3, -0.08), (-0.42, -0.2), (-0.44, -0.44)],
    [(-0.08, -0.06), (-0.22, -0.22), (-0.17, -0.3), (-0.26, -0.66)],
    [(0.05, 0.1), (0.22, 0.2), (0.21, 0.29), (0.26, 0.55)],
    [(0.11, 0.05), (0.3, 0.2), (0.38, 0.17), (0.57, 0.36)],
    [(0.11, -0.01), (0.33, -0.02), (0.36, -0.08), (0.55, -0.3)],
    [(0.07, -0.05), (0.24, -0.2), (0.23, -0.34), (0.33, -0.58)],
]


def noise(cell, seed, stretch=1.0, turn=0.0):
    """smooth noise -0.5..0.5 with features `cell` metres across, `stretch` times as long along `turn`"""
    c, s = np.cos(turn), np.sin(turn)
    u = (GX * c + GY * s) / (cell * stretch)
    v = (-GX * s + GY * c) / cell
    table = np.random.default_rng(seed).random((256, 256)).astype(np.float32)
    iu, iv = np.floor(u).astype(np.int32), np.floor(v).astype(np.int32)
    fu, fv = u - iu, v - iv
    fu, fv = fu * fu * (3 - 2 * fu), fv * fv * (3 - 2 * fv)
    at = lambda i, j: table[i & 255, j & 255]
    top = at(iu, iv) * (1 - fu) + at(iu + 1, iv) * fu
    low = at(iu, iv + 1) * (1 - fu) + at(iu + 1, iv + 1) * fu
    return top * (1 - fv) + low * fv - 0.5


# the brush's own unsteadiness: every outline is read through it
WARPX = GX + noise(0.02, 1) * 0.0030 + noise(0.0055, 2) * 0.0016
WARPY = GY + noise(0.02, 3) * 0.0030 + noise(0.0055, 4) * 0.0016


def poly(points):
    """signed distance to a polygon in metres, negative inside"""
    d = np.full(GX.shape, 1e9, np.float32)
    inside = np.zeros(GX.shape, bool)
    n = len(points)
    for i in range(n):
        (xi, yi), (xj, yj) = points[i], points[i - 1]
        ex, ey = xj - xi, yj - yi
        t = np.clip(((WARPX - xi) * ex + (WARPY - yi) * ey) / (ex * ex + ey * ey or 1.0), 0, 1)
        d = np.minimum(d, np.hypot(WARPX - xi - ex * t, WARPY - yi - ey * t))
        if yi != yj:
            inside ^= ((yi > WARPY) != (yj > WARPY)) & (WARPX < (xj - xi) * (WARPY - yi) / (yj - yi) + xi)
    return np.where(inside, -d, d)


def stroke(a, b, ra, rb):
    """a brush stroke from a to b, its half width going from ra to rb"""
    ex, ey = b[0] - a[0], b[1] - a[1]
    t = np.clip(((WARPX - a[0]) * ex + (WARPY - a[1]) * ey) / (ex * ex + ey * ey or 1.0), 0, 1)
    return np.hypot(WARPX - a[0] - ex * t, WARPY - a[1] - ey * t) - (ra + (rb - ra) * t)


def fill(d):
    """a painted edge: a pixel or so soft"""
    return np.clip(0.5 - d * PX * 0.6, 0, 1)


def blur(a, metres):
    im = Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8))
    return np.asarray(im.filter(ImageFilter.GaussianBlur(metres * PX)), np.float32) / 255


class Spider:
    """the shards set down at (cx, cy), `size` metres to the unit"""

    def __init__(self, cx, cy, size, leg=0.1, body=1.18):
        self.at = lambda p: (cx + p[0] * size, cy + p[1] * size)
        light, dark, legs = [], [], []
        for points, deep in SHARDS:
            (dark if deep else light).append(poly([self.at((x * body, y * body if y > -0.12 else y)) for x, y in points]))
        for line in LEGS:
            pts = [self.at(p) for p in line]
            for i in range(len(pts) - 1):
                w = [leg * size / 2 * (1 - 0.62 * k / (len(pts) - 1)) for k in (i, i + 1)]
                legs.append(stroke(pts[i], pts[i + 1], w[0], w[1] if i < len(pts) - 2 else 0.0004))
        # broken apart: a black crack between the shards of the body and its legs
        shards = np.minimum.reduce(light + dark)
        light.append(np.maximum(np.minimum.reduce(legs), 0.0016 - shards))
        self.light = np.minimum.reduce(light)
        self.dark = np.minimum.reduce(dark)
        self.d = np.minimum(self.light, self.dark)

    def bristles(self):
        """hairs of the dry brush running on past each leg's point"""
        out = []
        rng = np.random.default_rng(11)
        for line in LEGS:
            a, b = np.array(self.at(line[-2])), np.array(self.at(line[-1]))
            u = (b - a) / np.linalg.norm(b - a)
            n = np.array([-u[1], u[0]])
            for k in (-1, 0, 1):
                start = b - u * rng.uniform(0.006, 0.014) + n * k * 0.0018
                end = b + u * rng.uniform(0.002, 0.012) + n * k * rng.uniform(0.002, 0.0034)
                out.append(stroke(start, end, 0.0009, 0.0002))
        return np.minimum.reduce(out)

    def drips(self, which):
        """paint that ran: (point in emblem units, length in metres, width)"""
        out = []
        for p, length, wide in which:
            x, y = self.at(p)
            out.append(stroke((x, y + 0.002), (x, y - length), wide, wide * 0.45))
            out.append(stroke((x, y - length), (x, y - length - 0.0012), wide * 0.95, wide * 0.8))
        return np.minimum.reduce(out)


DRIPS = [((-0.05, -0.56), 0.030, 0.0026), ((-0.255, -0.62), 0.017, 0.0022), ((0.32, -0.55), 0.024, 0.0022),
         ((0.035, -0.43), 0.014, 0.0018), ((-0.42, -0.2), 0.022, 0.0019), ((0.36, -0.08), 0.031, 0.0021),
         ((-0.37, 0.09), 0.012, 0.0017)]


def finish(name, paint, deep, glow_from=None):
    """brush marks inside the paint, spray round it, the glow; then down to size"""
    body = paint
    # strokes of a fuller and a thinner brush across the paint
    streak = noise(0.0042, 21, 7.0, 1.05) + 0.6 * noise(0.0018, 22, 9.0, 1.05)
    tone = np.clip(deep + np.clip((streak - 0.14) * 1.7, 0, 0.55), 0, 1)
    # the spray: a soft uneven mist just outside, never specks
    mist = np.clip(blur(body, 0.0046) * 1.7 - 0.05, 0, 1) * np.clip(0.55 + 1.7 * noise(0.016, 23), 0, 1) * 0.5
    red = np.maximum(body, mist * (1 - body))
    glow = np.clip(blur(body if glow_from is None else glow_from, 0.011) * 1.7, 0, 1)
    rgb = np.stack([red, glow, tone], axis=-1)
    im = Image.fromarray((np.clip(rgb, 0, 1) * 255 + 0.5).astype(np.uint8), 'RGB')
    im.resize((W, H), Image.LANCZOS).save(OUT / f'emblem_{name}.png', optimize=True)


def shatter():
    """A: the shard spider itself, as large as the chest allows"""
    s = Spider(0.0, 1.268, 0.212, leg=0.092, body=1.14)
    d = np.minimum.reduce([s.d, s.bristles(), s.drips(DRIPS)])
    paint = fill(d)
    deep = fill(s.dark) * 0.85
    finish('a', paint, deep)


def jag(a, b, rng, rough=0.16, depth=3):
    """a crack from a to b, broken at random"""
    if depth == 0:
        return [a, b]
    a, b = np.array(a, float), np.array(b, float)
    n = np.array([-(b - a)[1], (b - a)[0]])
    m = (a + b) / 2 + n * rng.uniform(-rough, rough)
    return jag(a, m, rng, rough, depth - 1)[:-1] + jag(m, b, rng, rough, depth - 1)


def rift():
    """B: the spider where the pane was struck, cracks running out and splinters coming loose"""
    s = Spider(0.0, 1.265, 0.19, leg=0.092, body=1.14)
    rng = np.random.default_rng(5)
    cracks = []
    # (from, to, half width at the start), in metres
    for a, b, w in [((-0.012, 1.292), (-0.074, 1.418), 0.0030), ((0.013, 1.294), (0.092, 1.405), 0.0028),
                    ((-0.022, 1.262), (-0.140, 1.250), 0.0026), ((0.024, 1.252), (0.138, 1.205), 0.0026),
                    ((0.004, 1.176), (0.034, 1.092), 0.0024), ((-0.010, 1.215), (-0.096, 1.128), 0.0022),
                    ((-0.050, 1.372), (-0.010, 1.408), 0.0016), ((0.058, 1.356), (0.122, 1.352), 0.0016),
                    ((-0.090, 1.254), (-0.118, 1.198), 0.0015), ((0.074, 1.229), (0.096, 1.160), 0.0015)]:
        pts = jag(a, b, rng)
        for i in range(len(pts) - 1):
            r = [w * (1 - 0.9 * k / (len(pts) - 1)) for k in (i, i + 1)]
            cracks.append(stroke(pts[i], pts[i + 1], r[0], max(r[1], 0.0003)))
    loose = []
    for x, y, r, turn in [(-0.104, 1.352, 0.012, 0.4), (-0.040, 1.405, 0.007, 2.0), (0.112, 1.318, 0.010, 1.1), (0.050, 1.392, 0.009, 3.6),
                          (-0.118, 1.218, 0.008, 5.0), (0.108, 1.166, 0.011, 2.6), (-0.052, 1.118, 0.007, 4.2)]:
        pts = [(x + r * k * np.cos(turn + a), y + r * k * np.sin(turn + a)) for a, k in ((0, 1.35), (2.2, 0.75), (4.1, 0.55))]
        loose.append(poly(pts))
    cracks, loose = np.minimum.reduce(cracks), np.minimum.reduce(loose)
    d = np.minimum.reduce([s.d, s.drips(DRIPS[:4]), cracks, loose])
    paint = fill(d)
    deep = np.maximum(fill(s.dark) * 0.85, fill(loose) * 0.35)
    finish('b', paint, deep, glow_from=np.maximum(paint, fill(cracks - 0.0012)))


def slash():
    """C: the spider bursting out of a torn stroke of paint"""
    s = Spider(0.0, 1.268, 0.200, leg=0.092, body=1.14)
    a, b = np.array((-0.122, 1.372)), np.array((0.118, 1.158))
    u = (b - a) / np.linalg.norm(b - a)
    n = np.array([-u[1], u[0]])
    turn = float(np.arctan2(u[1], u[0]))
    along = (GX - a[0]) * u[0] + (GY - a[1]) * u[1]
    across = (GX - a[0]) * n[0] + (GY - a[1]) * n[1]
    length = float(np.linalg.norm(b - a))
    k = np.clip(along / length, 0, 1)
    half = 0.040 * np.sin(np.pi * np.clip(k * 0.86 + 0.07, 0, 1)) ** 0.6
    hair = noise(0.0035, 31, 16.0, turn) + 0.7 * noise(0.0013, 32, 22.0, turn)
    wet = fill(np.abs(across + noise(0.03, 33) * 0.012) - half * (1.0 + hair * 0.9))
    # the dry ends: only some of the bristles still touch
    ends = np.clip((np.abs(k - 0.5) - 0.3) / 0.2, 0, 1)
    ragged = np.clip((hair + 0.34 - ends * 0.62) * 7, 0, 1)
    over = np.maximum(-along, along - length)
    wet *= ragged * np.clip(1 - (over - 0.012 * noise(0.004, 34, 6.0, turn)) / 0.012, 0, 1)
    # black round the spider, so that it stands clear of the stroke behind
    wet *= np.clip((s.d - 0.0034) * PX * 0.6, 0, 1)
    flying = []
    for t, off, r, spin in [(-0.06, 0.030, 0.011, 0.3), (-0.02, -0.036, 0.007, 2.4), (1.04, -0.026, 0.012, 1.0), (1.09, 0.024, 0.008, 4.0), (0.22, -0.062, 0.008, 5.2), (0.80, 0.060, 0.009, 3.0)]:
        c = a + u * length * t + n * off
        flying.append(poly([(c[0] + r * k2 * np.cos(spin + g), c[1] + r * k2 * np.sin(spin + g)) for g, k2 in ((0, 1.5), (2.3, 0.7), (4.0, 0.55))]))
    flying = np.minimum.reduce(flying)
    spider = fill(np.minimum.reduce([s.d, s.bristles(), s.drips(DRIPS[:5])]))
    paint = np.maximum.reduce([spider, wet, fill(flying)])
    deep = np.maximum(wet * (1 - spider) * 0.62, fill(s.dark) * 0.85)
    finish('c', paint, deep, glow_from=np.maximum(spider, fill(flying)))


if __name__ == '__main__':
    shatter()
    rift()
    slash()
