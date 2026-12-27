# The «Мультфильм» picture style

A fourth style in Settings, beside «Комикс», «Комикс + реализм» (still the
default, unchanged) and «Реализм». It borrows rendering **techniques** from
painted comic-book animation, the Spider-Verse films among them. No frame,
artwork, composition, character, costume, sign, logo or texture from any film is
recreated, and no pixel of any reference picture is in the game or the
repository. The city, signs and figures are the game's own.

## Techniques studied

Taken from search-result summaries of the pages below. The session could not
open `awn.com`, `foundry.com` or `history.siggraph.org` (outside its allowed
network), so none of these pages was read in full, and nothing here is a
studio specification.

| technique, as reported | how sure | what the game does with it |
|---|---|---|
| Out-of-focus areas are not blurred but pushed out of register into offset colour channels | reported by several pages | plates part by under two pixels, only far off and round glows; no blur, no motion blur |
| Halftone (Ben-Day) dots and line hatching in place of smooth gradients | several pages; they disagree on whether dots belong to light or shade | dots where light turns to shade and in near shade, pen strokes on faces turned from the sun, both fixed to surfaces |
| Offsets emulate the imperfect colour plates of printed comics | Foundry, AWN | same plates as above |
| The graphic look is built largely in compositing; painterly nodes work on 3D renders | Foundry; SIGGRAPH talk listing by Davignon and St. Clair | a loose brush in the post pass moves far pixels in dabs anchored to the world |
| Painterly production art led to brush and line tools | motionpictures.org, beforesandafters | brush dabs on surfaces, broken accent strokes on roof edges and corners, flat patches in the sky |
| Bold palettes, one colour leading a scene | interviews with the production designer | each hour has its own two colours (below) |
| Animation held on twos | studio notes | not used: it would fight a game's controls |

Sources:

- https://www.awn.com/print/animationworld/rewriting-visual-rule-book-spider-man-spider-verse
- https://www.foundry.com/insights/film-tv/graphic-look-in-comp-spiderman
- https://foundry.com/insights/film-tv/across-the-spider-verse-nuke-mari-katana
- https://history.siggraph.org/learning/non-photorealistic-compositing-of-the-spider-verse-by-davignon-and-st-clair/
- https://www.cartoonbrew.com/feature-film/if-its-not-broke-break-it-sony-imageworks-renegade-approach-to-spider-man-into-the-spider-verse-167321.html
- https://www.cartoonbrew.com/feature-film/spider-man-into-the-spider-verse-production-design-is-about-character-not-style-168137.html
- https://www.motionpictures.org/2023/06/spider-man-across-the-spider-verse-look-of-picture-supervisor-bret-st-clair-on-spider-punk-mumbattan-more/
- https://beforesandafters.com/2023/06/28/this-was-the-first-cg-animated-movie-ive-ever-heard-of-that-actually-had-a-dedicated-inking-team/
- https://stillslab.com/news/into-the-spider-verse-how-animators-reinvented-cinematography-without-a-camera
- https://en.wikipedia.org/wiki/Ben_Day_process

## Qualities aimed for

From the user's own style references (mood only):

- **Night:** deep ultramarine, nearly one colour; near blocks as dark
  silhouettes, distance fading to lighter blue in layers; windows as small cyan
  specks in runs; small crimson lamps on some roofs.
- **Rainy night:** magenta-red against cyan, each side of a street lit its own
  colour; mirror-wet asphalt with the reflections dragged into strokes.
- **Dusk:** dark cool blocks and roofs near at hand; far skyline as flat pink
  shapes; a painted pink sky.
- **Blue hour:** indigo, with warm window light far off.
- **Day:** dark, saturated foreground (teal shade, some blocks washed orange,
  red or gold) against a warm, washed-out distance.

## Where it lives

Everything is behind the style: the shaders read switches that are zero in the
other three styles.

| file | what |
|---|---|
| `src/render/look.ts` | the style's switches: `dots`, `hatch`, `plates`, `keys`, `brush`, `glowDots`, `lines`, `paint` |
| `src/render/toonSurface.ts` | dots, strokes, brush dabs and coloured key and rim on every lit material |
| `src/render/toonFacade.ts` | buildings: specks at night, flat shapes at dusk, dark foreground by day, roof accents |
| `src/render/toonPrint.ts` | the finished frame: far brush, offset plates, dots round glows, the street held in shade by day |
| `src/world/sky.ts` | the style's own hours (`TOON_TIMELINE`) and the rain's two lights |

Each element can be switched off on its own through its number in `look.ts`
(`lines`, thin creases close by, ships switched off: the user disliked outlines).

## Rendering and checking

```sh
node_modules/.bin/vite --config tools/gfx/vite.gfx.mjs --port 5401 --strictPort &
export GFX_OUT=/tmp/gfx
python3 tools/gfx/toon.py && node tools/gfx/looks.mjs $GFX_OUT/toon_pairs.json && python3 tools/gfx/toon.py sheet
```

Set `GFX_URL` to the server's address if it is not port 5401. With the software
renderer a view takes 20 to 90 seconds, so render a few numbers at a time
(`toon.py 1 2 3`).

Pictures made here come from a software renderer. Frame rate on a real GPU has
not been measured.
