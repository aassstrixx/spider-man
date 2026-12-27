# Graphics work: handoff (2026-12-27)

Since this was written a fourth style, «Мультфильм», was added for the user to
judge: see `spiderverse-look.md`.

Branch `worktree-agent-ab6f2c43ed2eb97a1`. Nothing pushed, nothing merged into
`claude/gifted-hypatia-honqv9`: the user has not yet agreed to include these
graphics in the game. It contains main up to `c202435` (merged in `410e6e0`).
`docs/wip/graphics-paused.patch` is main's backup of the earlier pause and is
now out of date.

## State

- `npx tsc --noEmit` passes.
- Tests `line`, `smooth`, `dive`, `hookfaults`, `noassist`, `zip` pass.
- `tests/e2e.mjs` fails the same two checks as main ("hero stands on a high
  roof", "chase can be completed") and then crashes because the chase never
  ended. With the story fights and the wall run (which reads a field the city no
  longer has) left out, the later checks give the same results as main; one of
  them, "chained swings travel far", fails on both. The fights themselves were
  not exercised.
- `vite build --mode single` builds, and the file opens from disk and starts
  free play with no errors.
- Frame rate has never been measured: rendering here is in software. The
  resolution governor (`resolution.ts`) has never run in real time.

## What is done

**Rendering layer** (`src/render/`): selective bloom (alpha mask), half-res
ambient occlusion, light in the air (sun shafts, lamps and screens), planar
mirrors for wet streets and water, a panorama for glass, quality levels
(`quality.ts`).

**Looks** (`look.ts`), chosen by the existing `comic` setting:

| value | menu label | what it is |
|---|---|---|
| `light` | Мягкий | **A, comic + realism. The default.** |
| `off` | Выключен | B, pure realism |
| `full` | Полный | the old drawn comic look |

Suggested labels (`src/ui/SettingsSheet.ts`, not edited): «Комикс»,
«Комикс + реализм», «Реализм».

Switches, numbered as on the sheet for the user:

| # | switch | A | B | visible? |
|---|---|---|---|---|
| 1 | `ink` outlines | 0 | 0 | clearly |
| 2 | `halftone` dots and hatching | 0 | 0 | up close |
| 3 | `cel` soft light steps | 0.6 | 0 | barely |
| 4 | `offset` colour plates out of register | 0 | 0 | barely |
| 5 | `bloom` | on | on | clearly |
| 6 | `volumetric` | on | on | clearly in fog |
| 7 | `wet` reflections | on | on | clearly |
| 8 | `grading` | on | on | moderately |
| 9 | `colour` printed-story colour | 1 | 0 | moderately |
| 10 | `rim` edge of light on figures | 1 | 0 | barely |

`Settings.ts` has `rev: 2`: older saves lose their stored `comic` once, so they
get the new default.

## The hero

Main's suit, anatomy, animation and latex shading are unchanged by day, apart
from the sky and lights around them. After dark, in A and B, `heroAfter()` in
`heroPhoto.ts` adds a dim fill and a broad edge of light to latex and emblem, or
the black suit disappears into the roof. `heroPhoto()` replaces the painted
shading of skin and hair with physical light in A and B.

## Seen in the renders, not fixed

- The hero is still darker at night than on main, and the roofs away from street
  lamps are close to black.
- The noon sky low over the roofs is pale, nearly white.
- Sunset over the river turns the brick blocks a flat orange.
- Lit office windows are still a regular grid of white blocks.
- A thin light edge runs along parts of the latex (main's own gloss and rim).
  The user has rejected outlines, so it is worth asking about.

## Edits in files other agents own (for merging)

- `CharacterModel.ts`: import of `heroPhoto`, `heroAfter`, `PHOTO_SURFACES`;
  `heroPhoto` injected at `emissivemap_fragment`; skin and hair shading wrapped
  in `if (PHOTO < 0.5)`; `heroAfter` after the shading; main's latex rim
  multiplied by the `rim` switch in A and B.
- `materials.ts`: reflection hooks, photo branches, `gRough` / `gF0` / `gEnv` /
  `gCel` per material; in A and B lamp light on people and props comes from above
  and is much weaker (the cause of the orange glow at night); rain rings have a
  fainter crest.
- `Game.ts`: `applyLook()`, `Resolution`.
- `Settings.ts`: default look and `rev`.
- `textures.ts`: anisotropy 4 to 8.
- `PerchMarker.ts`, `SpeedFX.ts`, `weather.ts`: `userData.noReflect`.

## Cost per frame (1280x720, Times Square, software renderer)

Averaged over six frames. Draw calls / triangles in millions / full-screen
passes / render targets; "main" is `c202435`.

| | main | this branch |
|---|---|---|
| low, day | 389 / 2.3 / 1 / 1 | 394 / 2.3 / 6 / 4 |
| low, night rain | 398 / 2.3 / 1 / 1 | 405 / 2.3 / 6 / 4 |
| medium, day | 525 / 3.5 / 6 / 6 | 596 / 4.0 / 12 / 11 |
| medium, night rain | 535 / 3.6 / 6 / 6 | 766 / 5.8 / 12 / 12 |
| high, day | 591 / 3.8 / 8 / 8 | 683 / 4.7 / 14 / 12 |
| high, night rain | 593 / 3.9 / 8 / 8 | 891 / 6.5 / 14 / 14 |

Scene target: low none to 2x MSAA; medium 2x to 4x; high 4x on both. Shadow map:
medium 1024 to 2048, high 2048 to 4096.

Memory of the whole headless browser (sum of process RSS, single-file build,
one run each): peak during load 2.7 GB on main, 3.2 GB here (+0.5); settled at
medium 2.2 to 2.5 GB, at high 2.4 to 2.8 GB. Software rendering keeps textures
and targets in main memory, so on a real GPU part of this is video memory.
Textures 20 to 28, programs 34 to 39 at medium.

## How to render and check

```sh
npm install
npx tsc --noEmit
node_modules/.bin/vite --config tools/gfx/vite.gfx.mjs --port 5401 --strictPort &
export GFX_OUT=/tmp/gfx
python3 tools/gfx/a.py  && node tools/gfx/looks.mjs $GFX_OUT/A.json      # seven views of A
python3 tools/gfx/el.py && node tools/gfx/looks.mjs $GFX_OUT/el.json && python3 tools/gfx/el.py sheet
```

- `looks.mjs` needs Playwright at `/opt/node-tools`. A shot with `hold: true`
  redraws the same frame with other switches.
- `a.py light main` with `GFX_URL` set to a server of another checkout renders
  the same views there.
- `ab.py` and `make_ab.py` (A against B) are from before the outlines were
  removed. `shots.mjs` and `probe.mjs` are older helpers.

## Next steps

1. Show the user the views and the numbered sheet; turn elements on or off.
2. Try it on a real GPU: frame rate, the resolution governor, memory.
3. Fix from the list above what the user cares about.
4. Edit the three menu labels in `SettingsSheet.ts` once names are agreed.
