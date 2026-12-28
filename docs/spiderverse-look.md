# The painted look of «Комикс + реализм»

The default style is one picture: realistic materials, light and reflections,
and over them the palette, light and haze of painted comic-book animation, the
Spider-Verse films among it. (For a while the painted look was a style of its
own, «Мультфильм»; a saved choice of it now means «Комикс + реализм».)
«Комикс» and «Реализм» are as before.

It borrows rendering **techniques** and mood only. No frame, artwork,
composition, character, costume, sign, lettering, logo or texture from any film
is recreated, and no pixel of any reference picture is in the game or the
repository. The city, signs and figures are the game's own.

## What the picture does

| | |
|---|---|
| **A hue for every house** | indigo, violet, teal, blue-grey, plum and blue after dark; teal, white, brick red, gold, rose, cyan glass and untinted by day, on stone and on what the glass mirrors |
| **Night** | the sky is blue-violet grey, never black; windows are dashes, clusters and runs, with one habit and one lamp colour to a house and now and then magenta, cyan, lime or amber; a few lit crowns and crimson corner lamps; the foot of the streets glows cool white-cyan; before the dead of night the far windows burn orange |
| **Rain at night** | one side of every street leans magenta, the other cyan, on stone, glass and wet asphalt |
| **Dusk** | dark cool blocks near at hand, the far skyline flat shapes of pink paint under a painted pink sky |
| **Day** | teal shade and dark feet of houses near at hand against a warm washed distance; broad upright reflections down the glass; a broken light stroke on some near edges |
| **Distance** | flat layers, each paler than the one before |
| **The hours of the night** | the city's own habits still hold (see `nyc-night-lighting.md`): offices and homes go dark by the hour, and the lit crowns and floodlights are laid on after the paint, so that they carry far off too |

## What was taken out, and why

The user's complaint was dirt, pixels and buildings bent out of shape in the
distance. None of these is in the default style any more: offset colour plates,
brush displacement of the finished frame, dots round glows, Ben-Day dots and
hatching on surfaces, pen lines, strips dragged across glass reflections, motion
blur. Windows that would be smaller than about three pixels melt into their mean
(`paintCalm`) or, at night, join into larger marks (`paintDashes`), so that a far
wall neither beats against the screen nor boils when the camera moves.

In the rain the two colours lie in patches and in runs of water down the stone,
not evenly, and the glass stays dark and cool, so that no wall turns into one flat
slab of magenta.

Far off, two frames of one view drawn from points a few centimetres apart differ
about half as much by day, and about two fifths as much by night, as in the
default style before this change: there is less for a moving camera to set
boiling. Measured on stills from the software renderer, not in motion on a
graphics card.

## Techniques studied

Taken from search-result summaries of the pages below. The session could not
open `awn.com`, `foundry.com` or `history.siggraph.org` (outside its allowed
network), so none of these pages was read in full, and nothing here is a
studio specification.

| technique, as reported | what the game does with it |
|---|---|
| The comic layer sits on top of a picture grounded in close observation of the real world (Creative Bloq, on the production designer) | realistic materials and light stay; the palette and haze lie over them |
| Out-of-focus areas and print imperfections are shown as offset colour channels (several pages) | not used: the user saw it as distortion |
| Halftone dots and line hatching instead of smooth gradients (several pages) | not used: on a game screen they read as noise and crawl in motion |
| Painterly environments need control of brushwork across depth; depth of field is handled as painting, not as lens blur (interview with a production designer, IndieWire; VFX Voice) | detail falls away with distance into calm flat tone, with no blur |
| Environments were painted directly (Foundry, on Mari) | flat patches of paint in the sky, one tone to a group of floors and bays |
| Bold palettes, one colour leading a scene (interviews with the production designer) | each hour has its own sky and its own two lights |
| Animation held on twos (studio notes) | the game's character animation is not part of this style |

No source was found for how the films build their night skies, windows, layered
distance or the reflections in glass. Those follow the user's own reference
pictures.

Sources:

- https://www.creativebloq.com/advice/7-hidden-design-secrets-from-into-the-spider-verse
- https://www.indiewire.com/features/animation/spider-man-across-the-spider-verse-animated-worlds-interview-1234874269/
- https://vfxvoice.com/diversity-reigns-supreme-in-spider-man-across-the-spider-verse/
- https://www.foundry.com/insights/film-tv/graphic-look-in-comp-spiderman
- https://www.foundry.com/insights/film-tv/across-the-spider-verse-nuke-mari-katana
- https://www.awn.com/print/animationworld/rewriting-visual-rule-book-spider-man-spider-verse
- https://history.siggraph.org/learning/non-photorealistic-compositing-of-the-spider-verse-by-davignon-and-st-clair/
- https://www.cartoonbrew.com/feature-film/spider-man-into-the-spider-verse-production-design-is-about-character-not-style-168137.html

## Where it lives

The shaders read `PAINTED`, which is zero in the other two styles.

| file | what |
|---|---|
| `src/render/look.ts` | the styles; `paint` is this look |
| `src/render/paintFacade.ts` | buildings: hues, windows, reflections, roofs, calm distance |
| `src/render/paintLight.ts` | warm light, cool shade and a coloured rim on every lit material |
| `src/world/sky.ts` | the hours (`PAINTED_TIMELINE`) and the rain's two lights |
| `src/world/atmosphere.ts` | distance in layers, the glow in the streets |
| `src/fx/PostPipeline.ts` | by day, the street near at hand held in shade |

## Rendering and checking

```sh
node_modules/.bin/vite --config tools/gfx/vite.gfx.mjs --port 5401 --strictPort &
export GFX_OUT=/tmp/gfx
node tools/gfx/looks.mjs "$(python3 tools/gfx/compare.py plan new http://localhost:5401/)"
# "old": the same from a server of the commit to compare with, then
python3 tools/gfx/compare.py sheet
# cost of a frame, feature by feature, on the level HIGH
node tools/gfx/bench.mjs http://localhost:5401/ bench.json
```

With the software renderer a view takes 20 to 90 seconds. Pictures and costs
made here come from that renderer. Frame rate on a real GPU has not been
measured.
