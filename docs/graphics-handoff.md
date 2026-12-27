# Graphics work: handoff (paused 2026-12-27)

Branch `worktree-agent-ab6f2c43ed2eb97a1`. Nothing pushed, nothing merged into
`claude/gifted-hypatia-honqv9`. It already contains the city checkpoint
`7453fc1` (merged in `daf1bee`), which was the head of that branch at the pause.

## State

- `npx tsc --noEmit` passes on the last code commit (`708403c`).
- The game loads. On `708403c` three of the six A views rendered and look
  right (Times Square day and night, residential street).
- Not checked on `708403c`: the river, the rain night and the hero close-up
  (so the hero's new edge of light and soft steps have never been looked at).
  The run was stopped before the harness printed its console errors.
- `npm test` and `tests/e2e.mjs` have **never** been run on this branch.
- Frame rate has never been measured (software rendering only).

## What is done

**Rendering layer** (`src/render/`): selective bloom (alpha mask), half-res
ambient occlusion, light in the air (sun shafts, lamps and screens), planar
mirrors for wet streets and water, a panorama for glass, quality levels
(`quality.ts`).

**Looks** (`look.ts`), chosen by the existing `comic` setting:

| value | menu label | what it is |
|---|---|---|
| `light` | Мягкий | **A, comic + realism. The default.** |
| `off` | Выключен | B, pure realism. Works; not to be polished further. |
| `full` | Полный | the old drawn comic look |

Realism underneath A and B: physically based light on every toon material
(`photoLight.ts`), natural skies per hour (`sky.ts`, `PHOTO_TIMELINE`), ACES
tone curve, photographic hero surfaces (`heroPhoto.ts`), scanned materials from
the city agent with their relief and roughness.

Switches, numbered as they are to be shown to the user:

| # | switch | A | B |
|---|---|---|---|
| 1 | `ink` outlines | 0 | 0 |
| 2 | `halftone` dots and hatching | 0 | 0 |
| 3 | `cel` soft light steps (figures and objects only) | 0.6 | 0 |
| 4 | `offset` colour plates out of register | 0 | 0 |
| 5 | `bloom` | on | on |
| 6 | `volumetric` | on | on |
| 7 | `wet` reflections | on | on |
| 8 | `grading` | on | on |
| 9 | `colour` printed-story colour | 1 | 0 |
| 10 | `rim` edge of light on figures | 1 | 0 |

`Settings.ts` has `rev: 2`: older saves lose their stored `comic` once, so they
get the new default.

## The user's latest requests

1. **Look A, comic + realism, is the game's style.** Default is A. Not done:
   finishing and judging all views; the menu labels are unchanged. Suggested
   (`src/ui/SettingsSheet.ts`, not edited): «Комикс», «Комикс + реализм»,
   «Реализм».
2. **Remove ink outlines.** Off by default for the world and the characters
   (no ink, halo or colour fringe meshes on screen); kept as switch 1. Not
   done: looking at the river at sunset and the hero close-up, where the user
   saw them.
3. **Nothing that reads as pixels.** Halftone, hatching and print offset are off
   by default; screen-wide cel banding is off in A and B; the 12-times-a-second
   boil of the hero's ink line and smear strokes is gone. Not done: zoomed
   crops to look for grain from occlusion, air light, shadow edges, the mirrors
   (0.35 of screen on medium) and the knit on the suit. Asphalt grain, the
   taxi's mottle and distant building models belong to the city agent.
4. **Render sharp.** `resolution.ts`: starts at native pixels within a budget
   (medium about 1440p, high 4K) and follows the frame time, never below the
   window's own size except on low. 4x MSAA on medium, 2x on low, anisotropy 8,
   shadow maps 2048 (medium) and 4096 (high). Not done: any test of the
   governor (the harness drives frames by hand) or of the cost on a real GPU.
5. **No stepped or low-frame-rate effect.** Done for the look. The pose holding
   (`onTwos` in `CharacterModel.ts`) is still there, active only in `full`; the
   hero agent owns it.

Still owed to the coordinator: the A renders of all six views, and the numbered
on/off sheet of the elements.

## Seen in the renders, not yet fixed

- At night in Times Square the man on the bench, the bench and passers-by look
  strongly orange, as if lit from inside (lamp spill in `partMaterial` plus the
  colour grade).
- Lit office windows are still a very regular grid of white blocks.
- Shaded day streets are a little dull.
- The night tree bark leaning mauve (reported earlier) was not checked.

## Edits in files other agents own (for merging)

- `CharacterModel.ts`: import and call of `heroPhoto(surface)`; the cel shading
  wrapped in `if (PHOTO < 0.5)`; halo and ink hidden when off; time removed from
  the ink pen line and fringe strokes. `heroPhoto.ts` calls `suitCut()` and
  `knit()` from there: if the suit work renames them, update it.
- `materials.ts`: reflections hooks, photo branches, `gRough` / `gF0` / `gEnv` /
  `gCel` per material (vehicle paint and glass follow the city agent's
  `vGloss`).
- `Game.ts`: `applyLook()`, `Resolution`.
- `Settings.ts`: default look and `rev`.
- `surfaces.ts`, `textures.ts`: anisotropy 4 to 8.
- `SpeedFX.ts`, `weather.ts`: `userData.noReflect`.

## Cost at medium (960x540 harness)

Scene target 4x MSAA; mirrors two at 0.35 of screen plus a 384x192 panorama with
96px probe faces; 12 full-screen passes (low 6, high 14). Square by day: 366
draw calls, 3.0M triangles; by night 531 and 4.6M (mirror and probe frames);
residential street 303 and 3.7M. These include the city checkpoint's people and
trees.

## How to render and check

```sh
npm install
npx tsc --noEmit
node_modules/.bin/vite --config tools/gfx/vite.gfx.mjs --port 5401 --strictPort &
export GFX_OUT=/tmp/gfx
python3 tools/gfx/a.py  && node tools/gfx/looks.mjs $GFX_OUT/a.json    # six views of A
python3 tools/gfx/ab.py && node tools/gfx/looks.mjs $GFX_OUT/ab.json && python3 tools/gfx/make_ab.py
```

- `looks.mjs` needs Playwright at `/opt/node-tools`. A shot with `hold: true`
  redraws the same frame with other switches.
- `shots.mjs` renders the older fixed views; `probe.mjs` evaluates an
  expression in the loaded game (port 5401).
- `el.py` is out of date: it still compares 8 elements against B. It needs base
  style `light`, rows 9 (`colour`) and 10 (`rim`), and a sheet script.
- Six views take about 3 minutes. The scripts were moved here from a scratch
  folder with their paths changed and have not been run from this place.

## Next steps, in order

1. Start the server, render the six A views, read the console output, and judge
   them with zoomed crops (pixels, outlines, the hero).
2. Fix what that shows, starting with the orange figures at night.
3. Update `el.py`, render and compose the numbered sheet; send both to the
   coordinator.
4. Run `npm test` and `tests/e2e.mjs`; fix what they report.
5. Try the resolution governor in real time (not `manual`).
6. Merge the latest city and hero checkpoints and check the suit still draws.
