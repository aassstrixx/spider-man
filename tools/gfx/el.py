# the numbered on/off sheet of the comic elements: the game's look (A) with one switch changed per row
#   python3 el.py            writes $GFX_OUT/el.json for looks.mjs
#   python3 el.py sheet      composes $GFX_OUT/elements_sheet.png from the renders
import json, os, sys
base = os.environ.get('GFX_OUT', '/tmp/gfx')
os.makedirs(base + '/looks/elements', exist_ok=True)
# the switches as look A sets them
A = {'ink': 0, 'halftone': 0, 'cel': 0.6, 'offset': 0, 'bloom': True, 'volumetric': True, 'wet': True, 'grading': True, 'colour': 1, 'rim': 1}
hero = {'angle': 0.55, 'dist': 2.6}
res = [1076, 3.6, -2406.5, 950, 8, -2402]
# file, switch, value on, value off, view, time/weather, name, part of look A?
rows = [
    ('01_ink', 'ink', 1, 0, res, 'day/clear', 'Чернильные контуры', False),
    ('02_halftone', 'halftone', 1, 0, 'square', 'day/clear', 'Растровые точки и штриховка в тенях', False),
    ('03_cel', 'cel', 0.6, 0, 'square', 'day/clear', 'Мягкие ступени света на фигурах и предметах', True),
    ('04_offset', 'offset', 1, 0, 'square', 'day/clear', 'Сдвиг печати (цветные края)', False),
    ('05_bloom', 'bloom', True, False, 'square', 'night/clear', 'Свечение ярких огней', True),
    ('06_volumetric', 'volumetric', True, False, 'street', 'night/fog', 'Объёмный свет в тумане и дожде', True),
    ('07_wet', 'wet', True, False, 'street', 'night/rain', 'Отражения на мокрой дороге', True),
    ('08_grading', 'grading', True, False, 'river', 'sunset/clear', 'Цветокоррекция по времени и погоде', True),
    ('09_colour', 'colour', 1, 0, res, 'day/clear', 'Насыщенный «печатный» цвет', True),
    ('10_rim', 'rim', 1, 0, 'hero', 'night/clear', 'Свет по краю фигуры', True),
]
# where to zoom (x, y, width in the 960x540 frame) for elements the automatic choice misses
ZOOM = {'02_halftone': (796, 372, 160), '03_cel': (718, 384, 132), '04_offset': (0, 150, 100), '10_rim': (410, 110, 160)}
if sys.argv[1:] != ['sheet']:
    shots = []
    for n, key, on, off, view, cond, _, _ in rows:
        shots.append({'file': n + '_on', 'view': view, 'cond': cond, 'style': 'light', 'set': {**A, key: on}, 'hero': hero})
        shots.append({'file': n + '_off', 'view': view, 'cond': cond, 'style': 'light', 'set': {**A, key: off}, 'hold': True})
    json.dump({'url': os.environ.get('GFX_URL', 'http://localhost:5401/'), 'size': [960, 540], 'out': base + '/looks/elements', 'shots': shots}, open(base + '/el.json', 'w'))
    sys.exit()

from PIL import Image, ImageChops, ImageDraw
from sheet import font
W, H, Z, HEAD, GAP = 640, 360, 480, 44, 8
out = Image.new('RGB', (W * 2 + Z * 2 + GAP * 3, (H + HEAD + GAP) * len(rows)), (20, 20, 22))
draw = ImageDraw.Draw(out)
for i, (n, key, on, off, view, cond, name, used) in enumerate(rows):
    y = i * (H + HEAD + GAP)
    a, b = (Image.open(f'{base}/looks/elements/{n}_{s}.png').convert('RGB') for s in ('on', 'off'))
    # zoom where the two differ most
    diff = ImageChops.difference(a, b).convert('L').resize((a.width // 20, a.height // 20), Image.BOX)
    cw, ch = a.width // 4, a.height // 4
    best = max(((x, yy) for x in range(0, diff.width - cw // 20 + 1) for yy in range(0, diff.height - ch // 20 + 1)),
               key=lambda p: sum(diff.crop((p[0], p[1], p[0] + cw // 20, p[1] + ch // 20)).tobytes()))
    box = (best[0] * 20, min(best[1] * 20, a.height - ch), best[0] * 20 + cw, min(best[1] * 20, a.height - ch) + ch)
    if n in ZOOM:
        zx, zy, zw = ZOOM[n]
        box = (zx, zy, zx + zw, zy + zw * 3 // 4)
    draw.text((10, y + 9), f'{i + 1}. {name}  —  сейчас в стиле игры: {"ВКЛЮЧЕНО" if used else "выключено"}', fill=(255, 214, 90) if used else (200, 200, 205), font=font(24))
    x = 0
    for im, w, tag in ((a.resize((W, H), Image.LANCZOS), W, 'с элементом'), (b.resize((W, H), Image.LANCZOS), W, 'без'),
                       (a.crop(box).resize((Z, H), Image.BICUBIC), Z, 'крупно: с'), (b.crop(box).resize((Z, H), Image.BICUBIC), Z, 'крупно: без')):
        out.paste(im, (x, y + HEAD))
        t = draw.textbbox((0, 0), tag, font=font(18))
        draw.rectangle((x, y + HEAD, x + t[2] + 16, y + HEAD + t[3] + 10), fill=(0, 0, 0))
        draw.text((x + 8, y + HEAD + 4), tag, fill=(255, 255, 255), font=font(18))
        x += w + GAP
out.save(base + '/elements_sheet.png')
print(base + '/elements_sheet.png', out.size)
