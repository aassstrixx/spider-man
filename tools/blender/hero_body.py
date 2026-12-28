# The hero's body and hands, modelled in Blender.
#
#   npx vite-node tools/blender/hero_rig.ts      (joints and neck, from the game's rig)
#   /opt/blender-venv/bin/python tools/blender/hero_body.py [--preview DIR]
#   npm run models
#
# A lean, long-limbed teenage athlete, the proportions measured as shares of the
# stature (1.75 m) from a turnaround sheet: 7.2 heads, shoulders 0.24 across, a
# waist of 0.10 and hips of 0.12, thin long limbs, ankles of 0.02 and long feet.
#
# Every part is lofted from cross-sections (or is a simple volume), the parts are
# fused by Blender's voxel remesh, smoothed without shrinking, grooved where one
# muscle meets the next, and decimated. Writes tools/blender/hero_body.bin.
# Coordinates are the game's: +Y up, +Z forward, +X the figure's left, metres.

import json
import math
import struct
import sys
from pathlib import Path

import bpy
import bmesh
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

HERE = Path(__file__).resolve().parent
RIG = json.loads((HERE / 'hero_rig.json').read_text())
JOINT = {k: np.array(v, float) for k, v in RIG['joints'].items()}


def joint(name, s):
    p = JOINT[name + 'L'].copy()
    p[0] *= s
    return p


def unit(v):
    v = np.asarray(v, float)
    return v / (np.linalg.norm(v) or 1.0)


def perp(v, *ns):
    v = np.asarray(v, float)
    for n in ns:
        v = v - n * np.dot(v, n)
    return unit(v)


# ---------------------------------------------------------------- shapes
def monotone(ts, vs, at):
    """cubic through the stations that never overshoots between them"""
    n = len(ts)
    if n == 2:
        return vs[0] + (vs[1] - vs[0]) * (at - ts[0]) / (ts[1] - ts[0])
    d = [(vs[i + 1] - vs[i]) / (ts[i + 1] - ts[i]) for i in range(n - 1)]
    m = [d[0] if i == 0 else d[n - 2] if i == n - 1 else 0.0 if d[i - 1] * d[i] <= 0 else 2 * d[i - 1] * d[i] / (d[i - 1] + d[i]) for i in range(n)]
    i = 0
    while i < n - 2 and at > ts[i + 1]:
        i += 1
    h = ts[i + 1] - ts[i]
    t = (at - ts[i]) / h
    t2, t3 = t * t, t * t * t
    return (2 * t3 - 3 * t2 + 1) * vs[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * vs[i + 1] + (t3 - t2) * h * m[i + 1]


def make(name, verts, faces):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([tuple(float(c) for c in v) for v in verts], [], faces)
    mesh.update()
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    return mesh


def loft(origin, u, e1, e2, stations, around=40, step=0.006):
    """stations: [t along u, half width, front, back, offset e1, offset e2, squareness]"""
    ts = [s[0] for s in stations]
    cols = [[s[c] for s in stations] for c in range(7)]
    count = max(2, int(math.ceil((ts[-1] - ts[0]) / step)) + 1)
    rings = []
    for k in range(count):
        t = ts[0] + (ts[-1] - ts[0]) * k / (count - 1)
        rings.append([t] + [monotone(ts, cols[c], t) for c in range(1, 7)])

    def dome(end, way):
        t, w, f, b, x, y, n = end
        reach = min(w, f, b) * 0.6
        return [[t + way * reach * math.sin(a), w * math.cos(a), f * math.cos(a), b * math.cos(a), x, y, n] for a in (0.45, 0.9, 1.3)]

    rings = dome(rings[0], -1)[::-1] + rings + dome(rings[-1], 1)
    verts = []
    for t, w, f, b, x, y, n in rings:
        for i in range(around):
            a = 2 * math.pi * i / around
            c, s = math.cos(a), math.sin(a)
            px = x + w * math.copysign(abs(c) ** (2 / n), c)
            py = y + (f if s >= 0 else b) * math.copysign(abs(s) ** (2 / n), s)
            verts.append(origin + u * t + e1 * px + e2 * py)
    faces = []
    for r in range(len(rings) - 1):
        for i in range(around):
            j = (i + 1) % around
            faces.append((r * around + i, r * around + j, (r + 1) * around + j, (r + 1) * around + i))
    faces.append(tuple(range(around - 1, -1, -1)))
    faces.append(tuple(range((len(rings) - 1) * around, len(rings) * around)))
    return make('loft', verts, faces)


def capsule(a, b, ra, rb, around=24):
    a, b = np.asarray(a, float), np.asarray(b, float)
    u = unit(b - a)
    e1 = perp([1, 0, 0] if abs(u[0]) < 0.9 else [0, 1, 0], u)
    e2 = np.cross(u, e1)
    length = float(np.linalg.norm(b - a))
    rings = []
    for k in range(4, 0, -1):
        q = k / 4 * math.pi / 2
        rings.append((-ra * math.sin(q), ra * math.cos(q) + 1e-4))
    for k in range(9):
        t = k / 8
        rings.append((length * t, ra + (rb - ra) * t))
    for k in range(1, 5):
        q = k / 4 * math.pi / 2
        rings.append((length + rb * math.sin(q), rb * math.cos(q) + 1e-4))
    verts = [a + u * t + (e1 * math.cos(2 * math.pi * i / around) + e2 * math.sin(2 * math.pi * i / around)) * r for t, r in rings for i in range(around)]
    faces = []
    for r in range(len(rings) - 1):
        for i in range(around):
            j = (i + 1) % around
            faces.append((r * around + i, r * around + j, (r + 1) * around + j, (r + 1) * around + i))
    faces.append(tuple(range(around - 1, -1, -1)))
    faces.append(tuple(range((len(rings) - 1) * around, len(rings) * around)))
    return make('capsule', verts, faces)


def ellipsoid(c, r):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=4, radius=1.0)
    for v in bm.verts:
        v.co = Vector((float(c[0] + v.co.x * r[0]), float(c[1] + v.co.y * r[1]), float(c[2] + v.co.z * r[2])))
    mesh = bpy.data.meshes.new('ball')
    bm.to_mesh(mesh)
    bm.free()
    return mesh


# ---------------------------------------------------------------- the body's parts
# The suit lies on a smooth body: no muscle shows. Each part is first blocked
# out from the masses a lean build is made of, then "faired": its outline from
# front and side is measured along its length, evened out, and drawn again as one
# smooth tube. The proportions stay; every bump, furrow and ridge goes.
def fair(raw, origin, u, e1, e2, t0, t1, sigma, n, around=48):
    """one smooth tube along u with the outline the raw masses have, from t0 to t1"""
    obj = fused(raw, 0.0028, 'raw')
    co, tri = arrays(obj.data)
    tree = BVHTree.FromPolygons([Vector(p) for p in co], tri.tolist())
    bpy.data.objects.remove(obj)
    ts = np.arange(t0, t1 + 0.0025, 0.005)
    found = np.zeros((len(ts), 4))
    angles = np.linspace(0, 2 * math.pi, 72, endpoint=False)
    for i, t in enumerate(ts):
        c = origin + u * t
        for a in angles:
            d = e1 * math.cos(a) + e2 * math.sin(a)
            # from outside inwards: the first skin met is the farthest from the axis
            hit = tree.ray_cast(Vector(c + d * 0.3), Vector(-d), 0.3)[0]
            if hit is None:
                continue
            r = float(np.dot(np.array(hit) - c, d))
            x, y = r * math.cos(a), r * math.sin(a)
            found[i] = np.maximum(found[i], (x, -x, y, -y))
    # even it out along the length, mirrored through the ends so they stay put
    all_t = np.concatenate([2 * ts[0] - ts[:0:-1], ts, 2 * ts[-1] - ts[-2::-1]])
    smooth = np.zeros_like(found)
    for k in range(4):
        v = found[:, k]
        all_v = np.concatenate([2 * v[0] - v[:0:-1], v, 2 * v[-1] - v[-2::-1]])
        g = np.exp(-(((all_t[None, :] - ts[:, None]) / sigma) ** 2) / 2)
        smooth[:, k] = (g @ all_v) / g.sum(axis=1)
    count = max(2, int(round((t1 - t0) / 0.03)))
    stations = []
    for i in range(count + 1):
        t = t0 + (t1 - t0) * i / count
        out, inn, front, back = (float(np.interp(t, ts, smooth[:, k])) for k in range(4))
        stations.append((t, max((out + inn) / 2, 0.003), max(front, 0.003), max(back, 0.003), (out - inn) / 2, 0.0, float(n(t))))
    return loft(origin, u, e1, e2, stations, around=around)


def torso_parts():
    # y, half width, front, back, centre z, squareness: the spine's curve is in
    # the centre line (hips back, waist forward, chest back again)
    rows = [
        (0.878, 0.030, 0.030, 0.038, -0.014, 2.0), (0.904, 0.068, 0.052, 0.064, -0.016, 2.2),
        (0.940, 0.091, 0.064, 0.078, -0.016, 2.3), (0.975, 0.092, 0.070, 0.072, -0.012, 2.3),
        (1.012, 0.090, 0.0672, 0.064, -0.005, 2.35), (1.060, 0.093, 0.0700, 0.060, 0.001, 2.4),
        (1.120, 0.102, 0.072, 0.059, 0.002, 2.4), (1.170, 0.115, 0.080, 0.066, 0.000, 2.45),
        (1.220, 0.128, 0.090, 0.076, -0.007, 2.5), (1.282, 0.141, 0.0940, 0.084, -0.014, 2.55),
        (1.340, 0.150, 0.083, 0.084, -0.019, 2.6), (1.390, 0.150, 0.066, 0.072, -0.022, 2.4),
        (1.422, 0.118, 0.052, 0.062, -0.023, 2.1), (1.450, 0.056, 0.036, 0.044, -0.020, 2.0),
        (1.472, 0.031, 0.027, 0.032, -0.015, 2.0),
    ]
    Y, X_, Z = np.array([0.0, 1, 0]), np.array([1.0, 0, 0]), np.array([0.0, 0, 1])
    column = loft(np.zeros(3), Y, X_, Z, [(y, w, f, b, 0.0, z, n) for y, w, f, b, z, n in rows], around=64)
    masses, bridges = [column], []
    for s in (1, -1):
        X = lambda p: np.array([p[0] * s, p[1], p[2]])
        bridges += [
            capsule(X((0.020, 1.446, -0.034)), X((0.162, 1.408, -0.022)), 0.026, 0.022),  # slope of neck to shoulder
            capsule(X((0.080, 1.372, -0.018)), X((0.170, 1.384, -0.012)), 0.037, 0.030),  # the arm's seat in the shoulder
            capsule(X((0.140, 1.320, -0.018)), X((0.112, 1.225, -0.020)), 0.017, 0.007),  # the web under the arm
        ]
        masses += [
            capsule(X((0.108, 1.300, -0.040)), X((0.040, 1.095, -0.032)), 0.027, 0.012),  # the back's taper
            ellipsoid(X((0.064, 1.312, -0.066)), (0.042, 0.064, 0.022)),  # shoulder blade
            ellipsoid(X((0.064, 1.035, 0.008)), (0.022, 0.046, 0.034)),  # obliques
            ellipsoid(X((0.040, 0.942, -0.049)), (0.050, 0.074, 0.052)),  # seat
        ]
    centre = lambda y: float(np.interp(y, [r[0] for r in rows], [r[4] for r in rows]))
    square = lambda y: np.interp(y, [r[0] for r in rows], [r[5] for r in rows])
    # (the axis bends with the spine: fair the outline about it, then lay it back on)
    ys = np.arange(rows[0][0], rows[-1][0] + 0.0025, 0.005)
    def shear(mesh, way):
        for v in mesh.vertices:
            v.co.z += way * centre(v.co.y)
        mesh.update()
        return mesh

    smooth = fair([shear(m, -1) for m in masses], np.zeros(3), Y, X_, Z, rows[0][0], float(ys[-1]) - 0.004, 0.024, square, around=64)
    parts = [shear(smooth, 1)] + bridges
    return parts


def neck_parts():
    """the neck under the collar, from the head's own neck so that they meet"""
    n = RIG['neck']
    a, u = np.array(n['from'], float), unit(n['along'])
    e1 = np.array([1.0, 0, 0])
    e2 = perp([0, 0, 1], u)
    stations = [(s[0], s[1], s[2], s[3], s[4], s[5], s[6]) for s in n['stations']]
    parts = [loft(a, u, e1, e2, stations)]
    return parts


def arm_parts(s):
    sho, elb, wr = joint('upperArm', s), joint('foreArm', s), joint('hand', s)
    u = unit(elb - sho)
    e1 = perp([s, 0, 0], u)
    e2 = perp([0, 0, 1], u, e1)
    L = float(np.linalg.norm(elb - sho))

    def up(t, o, f):
        return sho + u * (t * L) + e1 * o + e2 * f

    fu = unit(wr - elb)
    g1 = perp([s, 0, 0], fu)
    g2 = perp([0, 0, 1], fu, g1)
    F = float(np.linalg.norm(wr - elb))

    def low(t, o, f):
        return elb + fu * (t * F) + g1 * o + g2 * f

    stations = [(t * L, w, f, b, x, y, n) for t, w, f, b, x, y, n in [
        (-0.06, 0.0213, 0.0252, 0.0252, -0.002, 0, 2), (0.02, 0.0404, 0.0460, 0.0469, -0.002, 0, 2), (0.2, 0.0376, 0.0392, 0.0392, 0.001, 0, 2),
        (0.45, 0.0336, 0.0355, 0.0365, 0.001, 0, 2), (0.68, 0.0292, 0.0308, 0.0324, 0, 0.001, 2), (0.87, 0.0278, 0.0278, 0.0301, 0, 0, 2),
        (1.0, 0.0272, 0.0258, 0.0283, 0, 0, 2.1), (1.07, 0.0222, 0.0218, 0.0235, 0, 0, 2),
    ]]
    return [
        loft(sho, u, e1, e2, stations),
        # the shoulder: one rounded cap drawn down to a point a third of the way along
        capsule(up(0.035, 0.003, 0), up(0.36, 0.010, 0.003), 0.041, 0.015),
        ellipsoid(up(0.07, 0.003, 0.014), (0.028, 0.040, 0.027)),
        ellipsoid(up(0.08, 0.003, -0.014), (0.027, 0.040, 0.026)),
        capsule(up(0.37, -0.002, 0.011), up(0.71, 0, 0.010), 0.0216, 0.0162),  # biceps
        capsule(up(0.24, 0.001, -0.014), up(0.64, 0.003, -0.012), 0.0209, 0.0156),  # triceps
        ellipsoid(elb + np.array([0, 0.002, -0.019]), (0.012, 0.017, 0.011)),  # point of the elbow
        forearm(s),
        capsule(low(-0.07, 0.009, 0.005), low(0.38, 0.006, 0.006), 0.0158, 0.0108),  # muscle on the thumb side
        capsule(low(0.08, -0.010, -0.002), low(0.53, -0.005, -0.002), 0.0162, 0.0103),
        ellipsoid(low(1.0 - 0.0262 / F, 0.0158, -0.0108), (0.0062, 0.0080, 0.0062)),  # knob of the wrist
    ]


def forearm(s):
    elb, wr = joint('foreArm', s), joint('hand', s)
    u = unit(wr - elb)
    e1 = perp([s, 0, 0], u)
    e2 = perp([0, 0, 1], u, e1)
    F = float(np.linalg.norm(wr - elb))
    # thick below the elbow where the muscles sit, flat and narrow at the wrist
    stations = [(t * F, w, f, b, x, y, n) for t, w, f, b, x, y, n in [
        (-0.095, 0.0218, 0.0218, 0.0233, 0, 0, 2), (0.0, 0.0260, 0.0248, 0.0272, 0, 0, 2), (0.17, 0.0322, 0.0294, 0.0291, 0.0022, 0.001, 2),
        (0.33, 0.0302, 0.0288, 0.0275, 0.0018, 0.001, 2), (0.555, 0.0231, 0.0246, 0.0230, 0.0004, 0, 2.1), (0.80, 0.0211, 0.0254, 0.0236, 0, 0, 2.3),
        (1.0, 0.0189, 0.0272, 0.0260, 0, 0, 2.4), (1.085, 0.0181, 0.0268, 0.0259, 0, 0, 2.4),
    ]]
    return loft(elb, u, e1, e2, stations)


def leg_parts(s):
    hip, knee, ank = joint('thigh', s), joint('shin', s), joint('foot', s)
    u = unit(knee - hip)
    e1 = perp([s, 0, 0], u)
    e2 = perp([0, 0, 1], u, e1)
    T = float(np.linalg.norm(knee - hip))

    def th(t, o, f):
        return hip + u * (t * T) + e1 * o + e2 * f

    lu = unit(ank - knee)
    g1 = perp([s, 0, 0], lu)
    g2 = perp([0, 0, 1], lu, g1)
    S = float(np.linalg.norm(ank - knee))

    def sh(t, o, f):
        return knee + lu * (t * S) + g1 * o + g2 * f

    thigh = [(t * T, w, f, b, x, y, n) for t, w, f, b, x, y, n in [
        (-0.14, 0.0120, 0.0300, 0.0400, -0.012, 0, 2), (-0.07, 0.0300, 0.0480, 0.0540, -0.014, 0, 2),
        (0.07, 0.0448, 0.0590, 0.0610, -0.017, -0.002, 2), (0.24, 0.0503, 0.0620, 0.0600, -0.009, 0, 2.05),
        (0.46, 0.0535, 0.0630, 0.0550, -0.001, 0.003, 2), (0.67, 0.0453, 0.0540, 0.0470, 0.001, 0.004, 2),
        (0.84, 0.0330, 0.0460, 0.0420, 0, 0.002, 2), (0.98, 0.0265, 0.0470, 0.0430, 0, 0.002, 2.2), (1.04, 0.0260, 0.0420, 0.0390, 0, 0, 2),
    ]]
    shin = [(t * S, w, f, b, x, y, n) for t, w, f, b, x, y, n in [
        (-0.047, 0.0265, 0.0460, 0.0420, 0, 0, 2), (0.0, 0.0278, 0.0485, 0.0445, 0, 0, 2.1), (0.12, 0.0370, 0.0420, 0.0550, 0.001, -0.002, 2),
        (0.28, 0.0450, 0.0390, 0.0665, 0.001, -0.004, 2), (0.45, 0.0395, 0.0350, 0.0555, 0, -0.003, 2), (0.63, 0.0255, 0.0280, 0.0325, 0, -0.001, 2),
        (0.78, 0.0170, 0.0238, 0.0237, 0, 0, 2), (0.865, 0.0155, 0.0237, 0.0250, 0, 0, 2), (1.0, 0.0175, 0.0252, 0.0274, 0, 0, 2),
        (1.055, 0.0160, 0.0235, 0.0250, 0, 0, 2),
    ]]
    x = float(ank[0]) + 0.003 * s
    # z, half width, top, sole, outward offset, centre height, squareness
    foot = [(z, w, t, b, o * s, y, n) for z, w, t, b, o, y, n in [
        (-0.068, 0.0037, 0.006, 0.008, 0, 0.038, 2), (-0.065, 0.0158, 0.023, 0.024, 0, 0.038, 2), (-0.055, 0.0260, 0.040, 0.032, 0, 0.036, 2.4),
        (-0.037, 0.0288, 0.057, 0.032, 0, 0.036, 2.6), (-0.012, 0.0307, 0.068, 0.032, 0, 0.036, 2.5), (0.024, 0.0335, 0.049, 0.032, 0, 0.036, 2.4),
        (0.065, 0.0372, 0.033, 0.030, 0.001, 0.034, 2.5), (0.106, 0.0409, 0.024, 0.027, 0.002, 0.031, 2.7), (0.139, 0.0381, 0.019, 0.023, 0.002, 0.028, 2.6),
        (0.159, 0.0316, 0.015, 0.020, 0.001, 0.027, 2.3), (0.173, 0.0233, 0.011, 0.015, 0.001, 0.027, 2.1), (0.179, 0.0112, 0.006, 0.009, 0, 0.027, 2),
        (0.182, 0.0028, 0.002, 0.003, 0, 0.027, 2),
    ]]
    return [
        loft(hip, u, e1, e2, thigh, around=48),
        capsule(th(0.14, 0.004, 0.034), th(0.70, 0.004, 0.030), 0.0240, 0.0160),  # front of the thigh
        capsule(th(0.24, 0.012, 0.006), th(0.74, 0.012, 0.004), 0.0230, 0.0130),  # outer sweep
        ellipsoid(th(0.80, -0.011, 0.022), (0.018, 0.040, 0.022)),  # the drop-shaped muscle above the knee
        capsule(th(0.16, -0.006, -0.032), th(0.80, -0.008, -0.026), 0.0240, 0.0150),  # hamstrings
        capsule(th(0.20, 0.008, -0.034), th(0.80, 0.008, -0.026), 0.0210, 0.0130),
        capsule(th(0.05, -0.020, 0.002), th(0.48, -0.016, -0.002), 0.0212, 0.0142),  # inner thigh
        loft(knee, lu, g1, g2, shin, around=48),
        ellipsoid(sh(0.27, -0.013, -0.037), (0.028, 0.080, 0.030)),  # calf, the inner head lower
        ellipsoid(sh(0.22, 0.015, -0.035), (0.026, 0.072, 0.028)),
        capsule(sh(0.12, 0.014, 0.024), sh(0.56, 0.007, 0.018), 0.0142, 0.0080),  # beside the shin bone
        capsule(sh(0.54, 0, -0.025), sh(0.95, 0, -0.019), 0.0100, 0.0078),  # heel cord
        ellipsoid(knee + np.array([0, 0.004, 0.029]), (0.016, 0.028, 0.017)),  # kneecap
        ellipsoid(ank + np.array([0.011 * s, 0.002, -0.004]), (0.0072, 0.013, 0.010)),  # ankle bones
        ellipsoid(ank + np.array([-0.010 * s, 0.012, -0.002]), (0.0072, 0.013, 0.010)),
        capsule(ank + np.array([0, 0.04, -0.002]), ank + np.array([0, -0.03, -0.006]), 0.0155, 0.0225),
        loft(np.array([x, 0.0, 0]), np.array([0.0, 0, 1]), np.array([1.0, 0, 0]), np.array([0.0, 1, 0]), foot, around=48, step=0.004),
    ]


# ---------------------------------------------------------------- hands
def hand_frame(s):
    f = RIG['hand']
    flip = lambda v: np.array([v[0] * s, v[1], v[2]], float)
    return flip(f['wrist']), flip(f['d']), flip(f['across']), flip(f['out']), f['scale'], f['narrow']


def hand_point(s, along, across, out=0.0):
    w, d, a, o, k, narrow = hand_frame(s)
    return w + d * (along * k) + a * (across * k * narrow) + o * (out * k)


def palm_parts(s):
    w, d, a, o, k, narrow = hand_frame(s)
    rows = [
        (-0.004, 0.0205, 0.0160, 0.0165, 0, 0, 2), (0.015, 0.0255, 0.0146, 0.0160, 0.001, -0.001, 2.4), (0.040, 0.0330, 0.0124, 0.0140, 0.001, -0.001, 2.8),
        (0.070, 0.0374, 0.0106, 0.0108, 0, 0, 3.1), (0.087, 0.0372, 0.0094, 0.0090, -0.001, 0, 3.1), (0.097, 0.0310, 0.0060, 0.0054, -0.002, -0.001, 2.7),
    ]
    stations = [(t * k, wd * k, f * k, b * k, x * k, y * k, n) for t, wd, f, b, x, y, n in rows]
    out = [
        loft(w, d, a, o, stations, around=40, step=0.003),
        capsule(hand_point(s, 0.022, 0.016, -0.006), hand_point(s, 0.052, 0.040, -0.012), 0.0152, 0.0128),  # ball of the thumb
        capsule(hand_point(s, 0.020, -0.018, -0.006), hand_point(s, 0.070, -0.028, -0.005), 0.0118, 0.0094),  # heel of the hand
        capsule(hand_point(s, 0.052, 0.046, -0.012), hand_point(s, 0.076, 0.029, -0.004), 0.0070, 0.0058),  # web
    ]
    for f in ('index', 'middle', 'ring', 'pinky'):
        a0 = RIG['fingers'][f][0]
        c = hand_point(s, a0[0] - 0.004, a0[1], 0.0052)  # knuckles
        out.append(ellipsoid(c, (0.0082, 0.0082, 0.0070)))
    return out


def finger_parts(s):
    out = []
    for name, joints in RIG['fingers'].items():
        a, b, c = [hand_point(s, *j) for j in joints]
        ra, rb, rc = RIG['radii'][name]
        root = a - unit(b - a) * 0.012
        mid = a + (b - a) * 0.55
        out += [capsule(root, a, ra, ra), capsule(a, mid, ra, ra * 0.86), capsule(mid, b, ra * 0.86, rb), capsule(b, c, rb, rc)]
    return out


# ---------------------------------------------------------------- fusing
def fused(meshes, voxel, name):
    """all the parts as one closed skin"""
    bm = bmesh.new()
    for m in meshes:
        bm.from_mesh(m)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    mesh.remesh_voxel_size = voxel
    mesh.remesh_voxel_adaptivity = 0.0
    bpy.ops.object.voxel_remesh()
    return obj


def arrays(mesh):
    n = len(mesh.vertices)
    co = np.empty(n * 3)
    mesh.vertices.foreach_get('co', co)
    mesh.calc_loop_triangles()
    tri = np.empty(len(mesh.loop_triangles) * 3, dtype=np.int64)
    mesh.loop_triangles.foreach_get('vertices', tri)
    return co.reshape(-1, 3).copy(), tri.reshape(-1, 3)


def put(mesh, co):
    mesh.vertices.foreach_set('co', co.astype(np.float32).ravel())
    mesh.update()


def taubin(obj, rounds, lam=0.55, mu=-0.57, near=None, radius=0.05):
    """
    smoothing that takes the creases out of the joins without shrinking the limbs;
    with `near`, only within `radius` of those points
    """
    co, _ = arrays(obj.data)
    weight = np.ones(len(co))
    if near is not None:
        d = np.min([np.linalg.norm(co - np.array(p), axis=1) for p in near], axis=0)
        weight = np.clip(2 - 2 * d / radius, 0, 1)
    edges = np.empty(len(obj.data.edges) * 2, dtype=np.int64)
    obj.data.edges.foreach_get('vertices', edges)
    a, b = edges[0::2], edges[1::2]
    count = np.bincount(np.concatenate([a, b]), minlength=len(co)).astype(float)
    for _ in range(rounds):
        for k in (lam, mu):
            total = np.zeros_like(co)
            np.add.at(total, a, co[b])
            np.add.at(total, b, co[a])
            co += (k * weight)[:, None] * (total / np.maximum(count, 1)[:, None] - co)
    put(obj.data, co)


def normals(obj):
    co, tri = arrays(obj.data)
    face = np.cross(co[tri[:, 1]] - co[tri[:, 0]], co[tri[:, 2]] - co[tri[:, 0]])
    out = np.zeros_like(co)
    for k in range(3):
        np.add.at(out, tri[:, k], face)
    return out / np.maximum(np.linalg.norm(out, axis=1), 1e-12)[:, None]


def segment_distance(co, a, b):
    ab = b - a
    t = np.clip((co - a) @ ab / (ab @ ab), 0, 1)
    return np.linalg.norm(co - (a + t[:, None] * ab), axis=1), t


def grooves(obj, lines):
    """shallow furrows (depth > 0) where one muscle meets the next"""
    co, _ = arrays(obj.data)
    n = normals(obj)
    move = np.zeros(len(co))
    for points, width, depth, facing in lines:
        points = [np.array(p, float) for p in points]
        d = np.full(len(co), 9.0)
        along = np.zeros(len(co))
        for i, (a, b) in enumerate(zip(points, points[1:])):
            di, t = segment_distance(co, a, b)
            near = di < d
            d[near] = di[near]
            along[near] = (i + t[near]) / (len(points) - 1)
        # the furrow fades out at both ends
        fade = np.clip(np.minimum(along, 1 - along) * 4, 0, 1)
        side = np.clip(n @ unit(facing) * 2, 0, 1)
        move = np.minimum(move, -depth * np.exp(-(d / width) ** 2) * fade * side)
    put(obj.data, co + n * move[:, None])


def body_lines():
    """shallow furrows where one muscle meets the next: back and thighs only, the
    chest and stomach are left quite smooth"""
    lines = [
        ([(0, 1.0, -0.075), (0, 1.09, -0.065), (0, 1.22, -0.09)], 0.010, 0.0030, (0, 0, -1)),  # the spine's furrow
        ([(0, 1.22, -0.09), (0, 1.36, -0.105)], 0.009, 0.0024, (0, 0, -1)),
        ([(0, 0.982, -0.086), (0, 0.932, -0.090), (0, 0.884, -0.060)], 0.010, 0.0022, (0, 0, -1)),
    ]
    for s in (1, -1):
        X = lambda p: (p[0] * s, p[1], p[2])
        # the lower, inner edge of each shoulder blade
        lines.append(([X((0.030, 1.335, -0.098)), X((0.042, 1.280, -0.094)), X((0.082, 1.255, -0.084))], 0.010, 0.0022, (0, 0, -1)))
        hip, knee = joint('thigh', s), joint('shin', s)
        lines.append(([tuple(hip + (knee - hip) * t + np.array([(-0.010 + 0.022 * t) * s, 0, 0.07 - 0.028 * t])) for t in (0.14, 0.45, 0.8)],
                      0.009, 0.0020, (0, 0, 1)))
    return lines


def decimate(obj, target):
    obj.data.calc_loop_triangles()
    mod = obj.modifiers.new('decimate', 'DECIMATE')
    mod.ratio = min(1.0, target / len(obj.data.loop_triangles))
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)


def signed(tree, p):
    hit, normal, _, dist = tree.find_nearest(p)
    return dist if (p - hit).dot(normal) >= 0 else -dist


def tree_of(obj):
    co, tri = arrays(obj.data)
    return BVHTree.FromPolygons([tuple(v) for v in co], [tuple(int(i) for i in t) for t in tri])


def remesh(obj, voxel):
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    obj.data.remesh_voxel_size = voxel
    obj.data.remesh_voxel_adaptivity = 0.0
    bpy.ops.object.voxel_remesh()


def fillet(obj, radius, voxel, steps=3):
    """
    Round every inner corner to `radius`: swell the skin, then draw it back the
    same distance. Forms that stand out keep their size; the joins between them
    fill in, as flesh and a tight suit do.
    """
    for way in (1, -1):
        for _ in range(steps):
            co, _tri = arrays(obj.data)
            put(obj.data, co + normals(obj) * (way * radius / steps))
            remesh(obj, voxel)


#: smooth normals of the fine skin, by part, for the thinned mesh to be lit by
FINE = {}


def keep_fine_normals(obj):
    co, tri = arrays(obj.data)
    FINE[obj.name] = (BVHTree.FromPolygons([Vector(p) for p in co], tri.tolist()), co, tri, normals(obj))


def fine_normals(obj):
    """each vertex lit as the fine skin was where it lies, so no facet of the thinning shows"""
    tree, co, tri, n = FINE[obj.name]
    out = []
    for p in arrays(obj.data)[0]:
        at, _, face, _ = tree.find_nearest(Vector(p))
        a, b, c = co[tri[face]]
        v0, v1, v2 = b - a, c - a, np.array(at) - a
        d00, d01, d11, d20, d21 = v0 @ v0, v0 @ v1, v1 @ v1, v2 @ v0, v2 @ v1
        k = d00 * d11 - d01 * d01
        v = (d11 * d20 - d01 * d21) / k if k > 1e-18 else 0.0
        w = (d00 * d21 - d01 * d20) / k if k > 1e-18 else 0.0
        m = n[tri[face]][0] * (1 - v - w) + n[tri[face]][1] * v + n[tri[face]][2] * w
        out.append(m / max(np.linalg.norm(m), 1e-12))
    return np.array(out)


# the one line the shoulders make, seen from the front: |x|, the height of the top there
YOKE = [(0.06, 1.54), (0.085, 1.480), (0.11, 1.469), (0.15, 1.454), (0.176, 1.442), (0.196, 1.428), (0.212, 1.406), (0.224, 1.376), (0.236, 1.330)]


def ramp(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def yoke(obj):
    """
    the top of the shoulders, from the neck out and over into the arm, as one
    rounded line: whatever stands above it (the cap of the arm) is brought down
    """
    co, _ = arrays(obj.data)
    ax, y, z = np.abs(co[:, 0]), co[:, 1], co[:, 2]
    top = np.interp(ax, [p[0] for p in YOKE], [p[1] for p in YOKE]) - 4 * (z + 0.018) ** 2
    # (eased away towards the neck and down the arm, so that neither gets an edge)
    free = 0.05 * (1 - ramp(0.075, 0.13, ax)) + 0.07 * ramp(1.405, 1.355, y)
    above = y - top - free
    k = 0.010
    h = np.maximum(k - np.abs(above), 0) / k
    over = np.maximum(above, 0) + h * h * k / 4
    on = (ax > 0.06) & (ax < 0.26) & (y > 1.30)
    co[on, 1] -= over[on]
    put(obj.data, co)


def close_up(obj, rounds_off, at, reach):
    """
    fill the grooves within reach of the points `at`: each vertex there is drawn
    out to where the skin lies once every inner corner is rounded to `rounds_off`
    """
    filled = bpy.data.objects.new('filled', obj.data.copy())
    bpy.context.scene.collection.objects.link(filled)
    fillet(filled, rounds_off, 0.0036, 6)
    tree = tree_of(filled)
    co, _ = arrays(obj.data)
    d = np.min([np.linalg.norm((co - np.array(p)) / np.array(reach), axis=1) for p in at], axis=0)
    weight = 1 - ramp(0.55, 1.0, d)
    for i in np.nonzero(weight)[0]:
        near = tree.find_nearest(Vector(co[i]))[0]
        co[i] += weight[i] * (np.array(near) - co[i])
    put(obj.data, co)
    bpy.data.objects.remove(filled)


def shoulder_join(p):
    """how near a point is to where an upper arm runs into the trunk, 0..1"""
    q = math.hypot((abs(p[0]) - 0.105) / 0.085, (p[1] - 1.35) / 0.13, (p[2] + 0.015) / 0.15)
    return float(1 - ramp(0.35, 1.0, q))


def body():
    torso = torso_parts() + neck_parts()
    arms = [arm_parts(1), arm_parts(-1)]
    legs = leg_parts(1) + leg_parts(-1)
    arch = None
    # (the hollow where the slope from the neck meets the arm, filled; this is not
    # part of the trunk as the skin weights know it)
    fill = [capsule(np.array([0.030 * s, 1.448, -0.022]), np.array([0.170 * s, 1.406, -0.016]), 0.018, 0.036) for s in (1, -1)]
    obj = fused(torso + fill + arms[0] + arms[1] + legs, 0.0036, 'body')
    fillet(obj, 0.014, 0.0036)
    taubin(obj, 22)
    # where the arm leaves the trunk the two skins meet at a sharp angle
    taubin(obj, 60, near=[(s * 0.135, 1.30, -0.012) for s in (1, -1)], radius=0.075)
    # the shoulders, one rounded piece from neck to arm
    yoke(obj)
    close_up(obj, 0.05, [(s * 0.145, 1.372, 0.004) for s in (1, -1)], (0.075, 0.095, 0.11))
    taubin(obj, 110, near=[(s * 0.150, 1.368, -0.004) for s in (1, -1)], radius=0.125)
    yoke(obj)
    taubin(obj, 20, near=[(s * 0.15, 1.40, -0.016) for s in (1, -1)], radius=0.09)
    taubin(obj, 40, near=[(s * 0.135, 1.325, 0.045) for s in (1, -1)], radius=0.055)
    grooves(obj, body_lines())
    # the arch of the foot: lift the inner middle of the sole
    co, _ = arrays(obj.data)
    for s in (1, -1):
        x = float(joint('foot', s)[0]) + 0.003 * s
        q = np.linalg.norm((co - np.array([x - 0.036 * s, -0.004, 0.034])) / np.array([0.026, 0.020, 0.05]), axis=1)
        inside = q < 1
        co[inside, 1] += 0.011 * (1 - q[inside] ** 2) * np.clip((0.03 - co[inside, 1]) / 0.02, 0, 1)
    put(obj.data, co)
    taubin(obj, 12)
    keep_fine_normals(obj)
    decimate(obj, 46000)
    # which of each vertex's forms it lies on, for the skin weights
    trunk = tree_of(fused(torso, 0.005, 'trunk'))
    limbs = [tree_of(fused(arms[0], 0.004, 'armL')), tree_of(fused(arms[1], 0.004, 'armR'))]
    co, _ = arrays(obj.data)
    arm = np.zeros(len(co))
    for i, p in enumerate(co):
        v = Vector(p)
        d_arm = min(0.5, signed(limbs[0 if p[0] >= 0 else 1], v))
        if d_arm > 0.035:
            continue
        d_trunk = min(0.5, signed(trunk, v))
        # (handed over broadly where the two run into each other, more so behind,
        # so that the skin stretches evenly when the arm goes up)
        wide = 0.01 + shoulder_join(p) * (0.008 + 0.014 * float(ramp(0.02, -0.055, p[2])))
        arm[i] = 1 / (1 + math.exp(max(-30, min(30, (d_arm - d_trunk) / wide))))
    return obj, arm


def hand(s):
    palm = palm_parts(s)
    obj = fused([forearm(s)] + palm + finger_parts(s), 0.0016, 'hand' + ('L' if s > 0 else 'R'))
    fillet(obj, 0.0024, 0.0016, 2)
    taubin(obj, 4)
    # keep only what will be kept: down from just above the cut of the suit's forearm
    wrist, d = hand_frame(s)[0], hand_frame(s)[1]
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    far = [v for v in bm.verts if (np.array(v.co) - wrist) @ d < -0.045]
    bmesh.ops.delete(bm, geom=far, context='VERTS')
    bm.to_mesh(obj.data)
    bm.free()
    keep_fine_normals(obj)
    decimate(obj, 10500)
    tree = tree_of(fused(palm, 0.002, 'palm'))
    co, _ = arrays(obj.data)
    return obj, np.array([signed(tree, Vector(p)) for p in co])


def write(path, parts):
    head = {'parts': []}
    blobs = []
    for name, obj, extra in parts:
        co, tri = arrays(obj.data)
        head['parts'].append({'name': name, 'verts': len(co), 'tris': len(tri)})
        blobs += [co.astype('<f4').tobytes(), fine_normals(obj).astype('<f4').tobytes(), extra.astype('<f4').tobytes(), tri.astype('<u4').tobytes()]
        print(f'{name}: {len(co)} vertices, {len(tri)} triangles')
    text = json.dumps(head).encode()
    text += b' ' * (-len(text) % 4)
    path.write_bytes(struct.pack('<I', len(text)) + text + b''.join(blobs))


# ---------------------------------------------------------------- a clay look, to judge the shape
def preview(objs, out):
    scene = bpy.context.scene
    for o in list(scene.collection.objects):
        if o not in objs:
            bpy.data.objects.remove(o)
    clay = bpy.data.materials.new('clay')
    clay.use_nodes = True
    bsdf = clay.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = (0.42, 0.4, 0.38, 1)
    bsdf.inputs['Roughness'].default_value = 0.55
    for o in objs:
        o.data.materials.clear()
        o.data.materials.append(clay)
        for p in o.data.polygons:
            p.use_smooth = True
    pivot = bpy.data.objects.new('turn', None)
    scene.collection.objects.link(pivot)
    for o in objs:
        o.parent = pivot
    cam = bpy.data.cameras.new('cam')
    cam.type = 'ORTHO'
    cam.ortho_scale = 1.9
    co = bpy.data.objects.new('cam', cam)
    scene.collection.objects.link(co)
    # the model stands along +Y and faces +Z: look back along Z with Y up
    co.location = (0, 0.9, 5)
    scene.camera = co
    for rot, energy in (((math.radians(-35), math.radians(-40), 0), 3.0), ((math.radians(-10), math.radians(70), 0), 1.2)):
        light = bpy.data.lights.new('sun', 'SUN')
        light.energy = energy
        lo = bpy.data.objects.new('sun', light)
        lo.rotation_euler = rot
        scene.collection.objects.link(lo)
    world = bpy.data.worlds.new('w')
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs['Color'].default_value = (0.55, 0.57, 0.6, 1)
    world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.6
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = 24
    scene.render.resolution_x = 560
    scene.render.resolution_y = 1100
    scene.render.threads_mode = 'FIXED'
    scene.render.threads = 2
    for name, yaw in (('front', 0), ('side', 90), ('back', 180), ('quarter', 40)):
        pivot.rotation_euler = (0, math.radians(yaw), 0)
        scene.render.filepath = str(Path(out) / f'clay_{name}.png')
        bpy.ops.render.render(write_still=True)
    # the trunk and shoulders close up
    cam.ortho_scale = 0.72
    co.location = (0, 1.2, 5)
    for name, yaw in (('chest', 25), ('spine', 155), ('flank', 90)):
        pivot.rotation_euler = (0, math.radians(yaw), 0)
        scene.render.filepath = str(Path(out) / f'close_{name}.png')
        bpy.ops.render.render(write_still=True)


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    suit, arm = body()
    hands = [hand(1), hand(-1)]
    write(HERE / 'hero_body.bin', [('body', suit, arm), ('handL', *hands[0]), ('handR', *hands[1])])
    if '--preview' in sys.argv:
        out = sys.argv[sys.argv.index('--preview') + 1]
        preview([suit, hands[0][0], hands[1][0]], out)


main()
