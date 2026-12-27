# Blender in this game: audit and order of work

Blender runs as a Python module (`/opt/blender-venv/bin/python`, `import bpy`, 5.3).
Every build is a script in `tools/blender/`; its output is a GLB in
`src/assets/models/`. Nothing is edited by hand, and nothing comes from outside:
all models are our own.

The hero, its rig and its animation are out of scope here (another owner).

## Where it applies

| # | Place | What it gains over code-built shapes | Cost | Order |
|---|-------|--------------------------------------|------|-------|
| 1 | Landmarks (26, plus the park's castle, terrace and bridge) | real silhouettes: setbacks, crowns, domes, columns, arches; today most are plain extrusions | ~60k triangles in all, one file, static colliders | first |
| 2 | Vehicles (sedan, taxi, van, bus, truck) | rounded, bevelled bodies, real wheel arches, glass, lights; today stacked boxes | ~900 triangles near, ~120 far, instanced | second |
| 3 | Street furniture and trees (lamp, hydrant, cart, bench, kiosk, subway stair, signal, bin; 4 tree kinds) | curved profiles, bevels, crowns of leaf clumps | 100–900 triangles each, instanced, culled by distance | third |
| 4 | People (walkers, sitters, vendors) | a jointed, rounded body in place of blocks, with clothing variety | ~600 triangles, instanced limbs | fourth, with the crowd behaviour |
| 5 | Facade kits for the real footprints (window surrounds, cornices, shopfronts, fire escapes, water tanks) | relief near the player, where painted windows look flat | the biggest cost: instanced modules only within ~150 m | fifth |
| 6 | Bridges (Brooklyn, Manhattan and the other two) | pointed stone arches, saddles, lattice towers | ~8k triangles each | sixth |
| 7 | Times Square pieces (screen frames, stair wedge, kiosks, beacon) | bevelled frames round the boards, a better beacon | small | with 5 |
| 8 | Far levels of detail and impostors (far trees, far roof clutter, far blocks) | cuts triangles, today 2–4 million a frame | saves cost | with 2–5 |
| 9 | Baked ambient occlusion in vertex colours | contact shading under ledges and arches for free at run time | build time only | in each build |
| 10 | Menu and map art | rendered key art and map icons from our own models | a few hundred KB of images | last |

## Not used

- **Normal maps and texture atlases for the city.** The look is flat cel shading
  with printed dots and hatching drawn by the shaders; baked normal maps would be
  lost in it and would grow the download. Detail goes into geometry and vertex
  colour instead. UVs are therefore not needed.
- **Rigs for people.** Crowds are instanced; limbs are swung in the shader or per
  instance, which is far cheaper than a skeleton each.

## Conventions

- Game metres; x east of the street grid, y up, z south. Blender point (x, -z, y).
- A material name says how the game paints it: `f<style>_<rrggbb>` windowed wall
  (`x` after the style: floodlit), `p_<rrggbb>` paint, `g<tenths>_<rrggbb>` light.
- Objects named `s…` are solid and must be convex (each becomes one collider);
  `d…` only show.
- Positions and dimensions come from the cooked city data (`manhattan.pack`), so a
  rebuild after a new map cook stays in place.

## Frame cost, before

Headless render at high quality, 1280×720 (draw calls / triangles, all passes):

| view | calls | triangles |
|------|-------|-----------|
| start roof | 231 | 3.82 M |
| Times Square, street | 168 | 2.33 M |
| Sixth Avenue | 199 | 2.48 M |
| Midtown from the air | 203 | 2.27 M |
| Harbour | 49 | 0.15 M |
| Grand Central | 180 | 1.86 M |
| Central Park | 89 | 0.30 M |
