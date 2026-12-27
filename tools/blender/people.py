"""The townspeople's parts, our own design, exported for the game.

    /opt/blender-venv/bin/python tools/blender/people.py

The game strings them on a jointed figure, so each part is built round its own
joint, facing +z: a torso from the hips up to the neck at 0.56, a head from the
neck, an upper arm from the shoulder down 0.28, a forearm from the elbow down
0.26, a hand from the wrist, a thigh from the hip down 0.43 and a shin with its
shoe from the knee. Material 'p' takes the person's own tint (coat, skin, hair,
trousers); 'u' keeps the colour given here.
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import export, mesh, prism, reset, rounded, smooth, tag  # noqa: E402

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'src', 'assets', 'models', 'people.glb')
TAU = math.tau


def tint(shade='ffffff'):
    return 'p_' + shade


def own(shade):
    return 'u_' + shade


def rings(mat, levels, sides=10, caps=(True, True)):
    """A smooth body from rings [(y, rx, rz, cz)] stacked from the bottom up."""
    verts = []
    for y, rx, rz, cz in levels:
        for j in range(sides):
            a = TAU * j / sides
            verts.append((math.cos(a) * rx, y, cz + math.sin(a) * rz))
    faces = []
    for i in range(len(levels) - 1):
        for j in range(sides):
            c, d = i * sides + j, i * sides + (j + 1) % sides
            faces.append((c, c + sides, d + sides, d))
    if caps[0]:
        faces.append(tuple(range(sides)))
    if caps[1]:
        faces.append(tuple(range(len(levels) * sides - 1, (len(levels) - 1) * sides - 1, -1)))
    ob = mesh('d', mat, verts, faces)
    smooth(ob, 60)
    return ob


def box(mat, x, y, z, w, h, d, bevel=0.0):
    ob = prism(mat, [(x - w / 2, z - d / 2), (x + w / 2, z - d / 2), (x + w / 2, z + d / 2), (x - w / 2, z + d / 2)], y, y + h, False)
    if bevel:
        rounded(ob, bevel, 1)
    return ob


def flat(mat, pts):
    """A thin patch on the front of something (corners going anticlockwise seen from +z)."""
    mesh('d', mat, pts, [tuple(range(len(pts)))])


# ------------------------------------------------------------------- torsos

def upper_body(mat, waist=1.0, chest=1.0):
    rings(mat, [(0.08, 0.135 * waist, 0.095, 0), (0.2, 0.128 * waist, 0.092, 0), (0.34, 0.165 * chest, 0.11, 0.006),
                (0.44, 0.19 * chest, 0.108, 0.004), (0.5, 0.182 * chest, 0.09, 0), (0.545, 0.085, 0.07, 0), (0.565, 0.055, 0.055, 0)], 10)


def coat():
    tag('torso0')
    upper_body(tint(), 1.12, 1.04)
    rings(tint('e8e8e8'), [(-0.3, 0.2, 0.15, 0), (-0.05, 0.175, 0.125, 0), (0.1, 0.15, 0.108, 0)], 10, (False, False))
    rings(own('c8904a'), [(0.505, 0.098, 0.085, 0), (0.575, 0.072, 0.072, 0)], 8, (False, False))
    flat(own('c8904a'), [(0.015, 0.27, 0.118), (0.06, 0.26, 0.116), (0.075, 0.5, 0.1), (0.015, 0.52, 0.102)])
    rings(own('3a2c28'), [(0.085, 0.158, 0.112, 0), (0.135, 0.152, 0.108, 0)], 10, (False, False))
    for y in (0.0, 0.22, 0.32, 0.42):
        box(own('2a2420'), -0.02, y - 0.012, 0.13 if y < 0.1 else 0.115, 0.022, 0.022, 0.014)


def jacket():
    tag('torso1')
    upper_body(tint(), 1.05, 1.08)
    rings(tint('c8c8c8'), [(-0.02, 0.138, 0.105, 0), (0.09, 0.145, 0.108, 0)], 10, (True, False))
    rings(tint('b0b0b0'), [(0.51, 0.09, 0.08, -0.005), (0.6, 0.07, 0.068, -0.005)], 8, (False, False))
    flat(own('2a2a30'), [(-0.006, 0.05, 0.118), (0.006, 0.05, 0.118), (0.006, 0.53, 0.106), (-0.006, 0.53, 0.106)])
    # a backpack with its straps
    rounded(box(own('3c4450'), 0, 0.14, -0.175, 0.26, 0.34, 0.13), 0.045, 2)
    box(own('2c3440'), 0, 0.17, -0.25, 0.2, 0.15, 0.035, 0.012)
    for x in (-0.11, 0.11):
        flat(own('2c3440'), [(x - 0.018, 0.2, 0.118), (x + 0.018, 0.2, 0.118), (x + 0.018, 0.53, 0.092), (x - 0.018, 0.53, 0.092)])


def dress():
    tag('torso2')
    upper_body(tint(), 0.86, 0.94)
    rings(tint(), [(-0.38, 0.26, 0.19, 0), (-0.16, 0.19, 0.14, 0), (0.02, 0.15, 0.108, 0), (0.14, 0.11, 0.084, 0)], 12, (False, False))
    rings(tint('909090'), [(-0.4, 0.262, 0.192, 0), (-0.375, 0.262, 0.192, 0)], 12, (False, False))
    rings(own('3a2a2a'), [(0.13, 0.116, 0.089, 0), (0.175, 0.116, 0.09, 0)], 10, (False, False))
    # a bag on a long strap
    rounded(box(own('8a5a34'), 0.21, -0.06, 0.0, 0.07, 0.16, 0.2), 0.02, 1)
    flat(own('5a3a24'), [(0.195, 0.08, 0.06), (0.215, 0.08, 0.06), (-0.08, 0.545, 0.078), (-0.1, 0.545, 0.078)])


def suit():
    tag('torso3')
    upper_body(tint(), 1.06, 1.1)
    rings(tint(), [(-0.08, 0.152, 0.11, 0), (0.1, 0.14, 0.098, 0)], 10, (True, False))
    flat(own('f0f0ea'), [(-0.014, 0.3, 0.119), (0.014, 0.3, 0.119), (0.05, 0.54, 0.086), (-0.05, 0.54, 0.086)])
    flat(own('8a1c28'), [(0.0, 0.29, 0.124), (0.024, 0.33, 0.122), (0.016, 0.52, 0.092), (-0.016, 0.52, 0.092), (-0.024, 0.33, 0.122)])
    for s in (-1, 1):
        pts = [(s * 0.016, 0.29, 0.123), (s * 0.07, 0.42, 0.119), (s * 0.11, 0.49, 0.102), (s * 0.05, 0.54, 0.092)]
        flat(tint('a8a8a8'), pts if s > 0 else pts[::-1])
    for y in (0.14, 0.22):
        box(own('16141a'), 0.01, y, 0.099, 0.02, 0.02, 0.012)


# ------------------------------------------------------------------- head

def head():
    tag('head')
    skin = tint()
    rings(skin, [(-0.02, 0.05, 0.048, 0), (0.07, 0.043, 0.043, 0.004)], 8, (False, False))
    rings(skin, [(0.058, 0.035, 0.035, 0.038), (0.082, 0.07, 0.07, 0.022), (0.125, 0.094, 0.098, 0.006), (0.17, 0.103, 0.112, 0),
                 (0.22, 0.1, 0.11, -0.004), (0.262, 0.074, 0.084, -0.008), (0.284, 0.03, 0.036, -0.01)], 12)
    # nose, ears, eyes with whites, brows and a mouth
    mesh('d', tint('e8d8d0'), [(0, 0.19, 0.11), (-0.018, 0.14, 0.108), (0.018, 0.14, 0.108), (0, 0.145, 0.138)],
         [(0, 1, 3), (0, 3, 2), (1, 2, 3)])
    for s in (-1, 1):
        box(skin, s * 0.102, 0.145, 0.0, 0.018, 0.055, 0.034)
        x = s * 0.04
        flat(own('f4f0ec'), [(x - 0.016, 0.174, 0.111), (x + 0.016, 0.174, 0.111), (x + 0.019, 0.19, 0.111), (x - 0.019, 0.19, 0.111)])
        flat(own('241a18'), [(x - 0.007, 0.175, 0.1125), (x + 0.007, 0.175, 0.1125), (x + 0.007, 0.189, 0.1125), (x - 0.007, 0.189, 0.1125)])
        flat(own('3a2420'), [(x - 0.022, 0.2, 0.11), (x + 0.022, 0.2, 0.11), (x + 0.022, 0.21, 0.108), (x - 0.022, 0.21, 0.108)])
    flat(own('8a3c3c'), [(-0.018, 0.11, 0.106), (0.018, 0.11, 0.106), (0.026, 0.119, 0.107), (-0.026, 0.119, 0.107)])


def scalp(mat, low, grow=1.0, sides=12, back=0.0):
    """Hair over the crown: from the brow line at the front, lower at the back."""
    levels = [(0.305, 0.04, 0.048), (0.282, 0.082, 0.094), (0.246, 0.105, 0.116), (0.205, 0.11, 0.12)]
    verts = []
    for y, rx, rz in levels:
        for j in range(sides):
            a = TAU * j / sides
            verts.append((math.cos(a) * rx * grow, y, -0.008 + math.sin(a) * rz * grow))
    for j in range(sides):
        a = TAU * j / sides
        front = max(0.0, math.sin(a))
        y = low * (1 - front) + 0.228 * front - back * max(0.0, -math.sin(a))
        verts.append((math.cos(a) * 0.108 * grow, y, -0.012 + math.sin(a) * 0.116 * grow))
    faces = [tuple(range(sides))]
    for i in range(len(levels)):
        for j in range(sides):
            c, d = i * sides + j, i * sides + (j + 1) % sides
            faces.append((c, d, d + sides, c + sides))
    ob = mesh('d', mat, verts, faces)
    smooth(ob, 60)


def hairs():
    tag('hair0')
    scalp(tint(), 0.15, 1.0)
    tag('hair1')
    scalp(tint(), 0.13, 1.06)
    rings(tint('d8d8d8'), [(-0.08, 0.11, 0.045, -0.085), (0.05, 0.13, 0.06, -0.075), (0.18, 0.112, 0.07, -0.06)], 8)
    tag('hair2')
    scalp(tint(), 0.14, 1.02)
    rings(tint('e8e8e8'), [(0.22, 0.04, 0.04, -0.13), (0.26, 0.062, 0.058, -0.135), (0.31, 0.04, 0.04, -0.125)], 8)
    tag('hair3')  # a cap
    scalp(tint('b8b8b8'), 0.19, 1.1)
    box(tint('989898'), 0, 0.232, 0.135, 0.13, 0.018, 0.09)
    scalp(own('2a2220'), 0.16, 0.99)
    tag('hair4')  # a brimmed hat
    rings(tint('8a8a8a'), [(0.226, 0.185, 0.19, 0), (0.24, 0.182, 0.187, 0)], 12)
    rings(tint('8a8a8a'), [(0.24, 0.116, 0.126, -0.004), (0.33, 0.1, 0.112, -0.004), (0.345, 0.075, 0.088, -0.004)], 12)
    rings(own('241c20'), [(0.241, 0.119, 0.129, -0.004), (0.266, 0.114, 0.125, -0.004)], 12, (False, False))
    scalp(own('2a2220'), 0.15, 0.98)


# ------------------------------------------------------------------- limbs

def limbs():
    tag('upper')
    rings(tint(), [(-0.29, 0.042, 0.042, 0), (-0.18, 0.048, 0.05, 0), (-0.06, 0.06, 0.06, 0), (0.012, 0.055, 0.055, 0), (0.035, 0.028, 0.028, 0)], 7)
    tag('fore')
    rings(tint(), [(-0.245, 0.034, 0.032, 0), (-0.12, 0.044, 0.044, 0), (0.01, 0.043, 0.043, 0)], 7)
    rings(tint('c0c0c0'), [(-0.262, 0.037, 0.035, 0), (-0.232, 0.038, 0.036, 0)], 7, (False, False))
    tag('hand')
    rings(tint(), [(-0.085, 0.014, 0.02, 0.004), (-0.055, 0.022, 0.038, 0.004), (-0.015, 0.024, 0.034, 0), (0.008, 0.026, 0.028, 0)], 6)
    box(tint(), 0, -0.05, 0.04, 0.022, 0.04, 0.02)
    tag('thigh')
    rings(tint(), [(-0.44, 0.055, 0.058, 0), (-0.3, 0.064, 0.068, 0), (-0.08, 0.082, 0.088, 0), (0.03, 0.072, 0.075, 0)], 8)
    tag('shin')
    rings(tint(), [(-0.405, 0.04, 0.042, 0), (-0.22, 0.052, 0.058, -0.008), (-0.08, 0.06, 0.062, 0), (0.012, 0.056, 0.058, 0)], 8)
    rings(own('2c2830'), [(-0.465, 0.058, 0.1, 0.035), (-0.43, 0.058, 0.1, 0.035), (-0.4, 0.05, 0.07, 0.012), (-0.385, 0.044, 0.05, 0.0)], 8)
    rings(own('d8d4cc'), [(-0.482, 0.06, 0.106, 0.036), (-0.463, 0.06, 0.106, 0.036)], 8)


reset()
coat()
jacket()
dress()
suit()
head()
hairs()
limbs()
export(OUT, normals=True)
print('wrote', OUT, os.path.getsize(OUT), 'bytes')
