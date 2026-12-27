"""Shared helpers for the model builders (run with Blender's Python module).

Everything is laid out in game metres: x east of the street grid, y up, z south.
Blender is Z-up and the glTF exporter turns (x, y, z) into (x, z, -y), so a game
point (x, y, z) is made in Blender at (x, -z, y).

A material's name says how the game is to paint what wears it:
  f<style>_<rrggbb>    a wall with windows, in one of the city's facade styles
  f<style>x_<rrggbb>   the same, floodlit at night
  p_<rrggbb>           painted plain
  g<tenths>_<rrggbb>   giving light (tenths of its strength)
Parts are joined, per landmark and material, into meshes named s|<tag>|<material>
(solid: every loose piece of it is convex and becomes one collider) or
d|<tag>|<material> (only shows). No normals are exported: the game faces them flat.
"""
import math

import bpy
from mathutils import Vector


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


_materials = {}
_tag = ''


def tag(name):
    """Everything built from here on belongs to `name`."""
    global _tag
    _tag = name


def material(name):
    if name not in _materials or name not in bpy.data.materials:
        m = bpy.data.materials.new(name)
        code = name.split('_')[1]
        m.diffuse_color = tuple(int(code[i:i + 2], 16) / 255 for i in (0, 2, 4)) + (1,)
        _materials[name] = m
    return bpy.data.materials[name]


def mesh(name, mat, verts, faces, parent=None):
    """An object from game-space points and faces wound outward."""
    data = bpy.data.meshes.new(name)
    data.from_pydata([(x, -z, y) for x, y, z in verts], [], faces)
    data.update()
    data.materials.append(material(mat))
    ob = bpy.data.objects.new(name, data)
    ob['group'] = f'{name}|{_tag}|{mat}'
    bpy.context.scene.collection.objects.link(ob)
    return ob


def area(ring):
    return sum(ring[i][0] * ring[(i + 1) % len(ring)][1] - ring[(i + 1) % len(ring)][0] * ring[i][1] for i in range(len(ring))) / 2


def loft(mat, low, y0, high, y1, solid=True, caps=(True, True)):
    """A solid between two outlines [(x, z)] of the same number of corners."""
    n = len(low)
    if area(low) > 0:  # wind so that the sides face outward and the top faces up
        low, high = low[::-1], high[::-1]
    verts = [(x, y0, z) for x, z in low] + [(x, y1, z) for x, z in high]
    faces = [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    if caps[0]:
        faces.append(tuple(range(n - 1, -1, -1)))
    if caps[1]:
        faces.append(tuple(range(n, 2 * n)))
    return mesh('s' if solid else 'd', mat, verts, faces)


def prism(mat, ring, y0, y1, solid=True):
    return loft(mat, ring, y0, ring, y1, solid)


class Frame:
    """A place to build in: u along the frame's first axis, v along its second."""

    def __init__(self, x, z, turn=0.0):
        self.x, self.z = x, z
        a = math.radians(turn)
        self.c, self.s = math.cos(a), math.sin(a)

    def at(self, u, v):
        return (self.x + u * self.c - v * self.s, self.z + u * self.s + v * self.c)

    def rect(self, u, v, wu, wv):
        return [self.at(u + a * wu / 2, v + b * wv / 2) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))]

    def box(self, mat, u, v, y0, y1, wu, wv, solid=True):
        return prism(mat, self.rect(u, v, wu, wv), y0, y1, solid)

    def taper(self, mat, u, v, y0, y1, wu, wv, tu, tv, solid=True):
        return loft(mat, self.rect(u, v, wu, wv), y0, self.rect(u, v, tu, tv), y1, solid)

    def cyl(self, mat, u, v, y0, y1, r0, r1=None, sides=12, solid=True, spin=0.0):
        x, z = self.at(u, v)
        return cyl(mat, x, z, y0, y1, r0, r1, sides, solid, spin)

    def gable(self, mat, u, v, y0, y1, wu, wv, ridge_along_u=True, solid=True):
        """A pitched roof: eaves at y0, the ridge at y1."""
        if ridge_along_u:
            low = self.rect(u, v, wu, wv)
            top = [self.at(u - wu / 2, v - 0.05), self.at(u + wu / 2, v - 0.05), self.at(u + wu / 2, v + 0.05), self.at(u - wu / 2, v + 0.05)]
        else:
            low = self.rect(u, v, wu, wv)
            top = [self.at(u - 0.05, v - wv / 2), self.at(u + 0.05, v - wv / 2), self.at(u + 0.05, v + wv / 2), self.at(u - 0.05, v + wv / 2)]
        return loft(mat, low, y0, top, y1, solid)


def circle(x, z, r, sides, spin=0.0):
    return [(x + r * math.cos(spin + i * math.tau / sides), z + r * math.sin(spin + i * math.tau / sides)) for i in range(sides)]


def cyl(mat, x, z, y0, y1, r0, r1=None, sides=12, solid=True, spin=0.0):
    r1 = r0 if r1 is None else r1
    return loft(mat, circle(x, z, r0, sides, spin), y0, circle(x, z, max(r1, 0.02), sides, spin), y1, solid)


def dome(mat, x, z, y, r, rise, sides=16, rings=4, solid=True):
    for i in range(rings):
        a, b = math.pi / 2 * i / rings, math.pi / 2 * (i + 1) / rings
        cyl(mat, x, z, y + rise * math.sin(a), y + rise * math.sin(b), r * math.cos(a), r * math.cos(b), sides, solid)


def panel(mat, points, depth, out):
    """A thin upright shape: points [(x, y, z)] in one plane, thickened along `out` (x, z)."""
    n = len(points)
    front = [(x + out[0] * depth, y, z + out[1] * depth) for x, y, z in points]
    verts = list(points) + front
    faces = [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    faces += [tuple(range(n - 1, -1, -1)), tuple(range(n, 2 * n))]
    ob = mesh('d', mat, verts, faces)
    # (make the winding agree whichever way the outline was drawn)
    bpy.context.view_layer.objects.active = ob
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(ob.data)
    bm.free()
    return ob


def column(mat, x, z, y0, y1, r, solid=True):
    cyl(mat, x, z, y0 + r, y1 - r, r, r * 0.82, 10, solid)
    Frame(x, z).box(mat, 0, 0, y0, y0 + r, r * 2.8, r * 2.8, False)
    Frame(x, z).box(mat, 0, 0, y1 - r, y1, r * 2.6, r * 2.6, False)


def figure(mat, x, y, z, s=1.0, arm=None, facing=0.0):
    """A plain standing figure of our own design, s times a metre-and-a-half tall."""
    cyl(mat, x, z, y, y + 0.95 * s, 0.34 * s, 0.22 * s, 8, False)
    cyl(mat, x, z, y + 0.95 * s, y + 1.45 * s, 0.22 * s, 0.28 * s, 8, False)
    dome(mat, x, z, y + 1.45 * s, 0.17 * s, 0.28 * s, 8, 2, False)
    if arm is not None:
        dx, dz = arm
        loft(mat, circle(x + dx * 0.25 * s, z + dz * 0.25 * s, 0.09 * s, 6), y + 1.3 * s,
             circle(x + dx * 0.55 * s, z + dz * 0.55 * s, 0.06 * s, 6), y + 2.15 * s, False)


def join():
    """One object for each (solid or not, tag, material): a far smaller file."""
    for ob in bpy.context.scene.collection.objects:
        bpy.context.view_layer.objects.active = ob
        for m in list(ob.modifiers):
            bpy.ops.object.modifier_apply(modifier=m.name)
    groups = {}
    for ob in bpy.context.scene.collection.objects:
        groups.setdefault(ob['group'], []).append(ob)
    for name, obs in groups.items():
        bpy.ops.object.select_all(action='DESELECT')
        for ob in obs:
            ob.select_set(True)
        bpy.context.view_layer.objects.active = obs[0]
        if len(obs) > 1:
            bpy.ops.object.join()
        obs[0].name = name


def rounded(ob, width, segments=2, angle=35.0):
    """Bevel the sharp edges and shade it smooth where it curves."""
    m = ob.modifiers.new('bevel', 'BEVEL')
    m.width, m.segments, m.limit_method, m.angle_limit = width, segments, 'ANGLE', math.radians(angle)
    smooth(ob)
    return ob


def smooth(ob, angle=38.0):
    """Smooth faces, with hard edges where they meet at more than `angle`."""
    for poly in ob.data.polygons:
        poly.use_smooth = True
    ob['smooth'] = math.radians(angle)
    return ob


def export(path, normals=False, uvs=False):
    join_all = [ob for ob in bpy.context.scene.collection.objects if 'smooth' in ob]
    for ob in join_all:
        bpy.context.view_layer.objects.active = ob
        for m in list(ob.modifiers):
            bpy.ops.object.modifier_apply(modifier=m.name)
        ob.data.set_sharp_from_angle(angle=ob['smooth'])
    join()
    bpy.ops.export_scene.gltf(
        filepath=path, export_format='GLB', export_apply=True, export_yup=True,
        export_texcoords=uvs, export_normals=normals, export_materials='EXPORT',
        export_cameras=False, export_lights=False)
