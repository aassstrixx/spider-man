# Sources of data and material

The game, its hero, story, names, brands, adverts, sound, music and art are its own.

## Map data

- Streets, building footprints and heights, parks, water, trees:
  **© OpenStreetMap contributors**, Open Database Licence (ODbL), https://www.openstreetmap.org/copyright
- Roadbed, medians, public plazas and bus lanes: **NYC Open Data**
  (planimetric data of the City of New York), https://opendata.cityofnewyork.us
- Cooked by `tools/map/` into `src/assets/city/`.

The same two credits are shown on the title screen.

## Textures

Photo-scanned materials from **Poly Haven** (https://polyhaven.com), released as CC0:
red_brick_03, brick_wall_006, large_sandstone_blocks_01, white_sandstone_blocks_02,
concrete_wall_007, painted_plaster_wall, concrete_pavement, asphalt_04, asphalt_02,
granite_tile, leafy_grass, bark_brown_02, box_profile_metal_sheet, gravel_floor_02,
weathered_brown_planks, gravel_road. Cooked by `tools/textures.py` into
`src/assets/textures/`, which also draws the spray of leaves itself.

## Models

Trees, planting, street furniture, shop fronts, vehicles, boats, townspeople and landmarks are built by the
scripts in `tools/blender/` (see `docs/blender-pipeline.md`).

## Movement

Two of the hero's moves are re-solved onto his skeleton from animation by
**Quaternius**, released under **CC0 1.0** (public domain;
https://creativecommons.org/publicdomain/zero/1.0/). The licence was read on each
page and in the `License.txt` of each download, 27 December 2026:

- `roll` (landing roll): clip `Roll` of the Universal Animation Library,
  https://opengameart.org/content/universal-animation-library
- `vault` (over low obstacles): clip `ClimbUp_1m_RM` of Universal Animation
  Library 2, https://opengameart.org/content/universal-animation-library-2

Only the derived numbers are in the repository (`tools/mocap/`, made by
`tools/mocap/retarget.mjs`). Every other movement is the game's own.

## Photographs

Used for reference only, never copied into the game: see `docs/references.md`.
