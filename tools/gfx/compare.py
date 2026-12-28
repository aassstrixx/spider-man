# the picture as it was beside the picture as it is, from two servers
#   python3 compare.py plan old URL   what was: both of its styles 'light' and 'toon'
#   python3 compare.py plan new URL   what is: the one style
#     each writes $GFX_OUT/compare_<old|new>.json for looks.mjs; add view names to render only those
#   python3 compare.py sheet          composes $GFX_OUT/compare_sheet.png
# (an "old" server: git archive <commit> index.html package.json tsconfig.json src tools/gfx
#  into an empty folder, link node_modules into it, run vite there)
import json, os, sys
base = os.environ.get('GFX_OUT', '/tmp/gfx')
# name, view, time/weather, clock hour or None, title
views = [
    ('spot', [-540, 42, 520, -800, 18, 505], 'night/rain', None, 'Дом у крыши, ночь с дождём (место из круга)'),
    ('spot2', [-700, 45, 1500, -705, 15, 1200], 'night/rain', None, 'Крыши невысоких домов, ночь с дождём'),
    ('far', [-1500, 110, 900, -200, 190, -900], 'day/clear', None, 'Дальний горизонт днём'),
    ('night', [-700, 150, 760, 40, 160, -240], 'night/clear', None, 'Ночной горизонт'),
    ('down', [-260, 260, 640, -200, 0, 520], 'night/clear', None, 'Вид сверху вниз, ночь'),
    ('rain', 'street', 'night/rain', None, 'Дождливая ночная улица'),
    ('dusk', [150, 150, 620, -160, 135, -300], 'sunset/clear', 18.4, 'Розовые сумерки'),
    ('blue', [2700, 75, 5350, 1200, 55, 5650], 'sunset/clear', 19.6, 'Синий час над рекой'),
    ('day', 'avenue', 'day/clear', None, 'День на проспекте'),
    ('fly', 'fly', 'day/clear', None, 'Полёт на паутине'),
]
columns = [('old', 'light', 'было: Комикс + реализм'), ('old', 'toon', 'было: Мультфильм'), ('new', 'light', 'стало: один стиль')]

if sys.argv[1] == 'plan':
    side, url, only = sys.argv[2], sys.argv[3], sys.argv[4:]
    shots = []
    for name, view, cond, hour, _ in views:
        if only and name not in only:
            continue
        for k, (of, style, _) in enumerate(c for c in columns if c[0] == side):
            shot = {'file': f'{name}_{side}_{style}', 'view': view, 'cond': cond, 'style': style}
            if hour is not None:
                shot['hour'] = hour
            if k:
                shot['hold'] = True             # the very same frame, only the style changes
            shots.append(shot)
    out = f'{base}/compare_{side}.json'
    json.dump({'url': url, 'size': [1280, 720], 'out': f'{base}/compare', 'shots': shots}, open(out, 'w'))
    print(out)
    sys.exit()

from PIL import Image, ImageDraw
from sheet import font, label
W, H, gap = 640, 360, 6
rows = [v for v in views if all(os.path.exists(f'{base}/compare/{v[0]}_{s}_{st}.png') for s, st, _ in columns)]
out = Image.new('RGB', (W * 3 + gap * 2, (H + 44 + gap) * len(rows)), (24, 24, 24))
for i, (name, _, _, _, title) in enumerate(rows):
    y = i * (H + 44 + gap)
    ImageDraw.Draw(out).text((12, y + 8), title, fill=(255, 255, 255), font=font(26))
    for j, (side, style, text) in enumerate(columns):
        im = Image.open(f'{base}/compare/{name}_{side}_{style}.png').convert('RGB').resize((W, H), Image.LANCZOS)
        label(im, text, 18)
        out.paste(im, (j * (W + gap), y + 44))
out.save(f'{base}/compare_sheet.png')
out.save(f'{base}/compare_sheet.jpg', quality=92)
print(f'{base}/compare_sheet.jpg')
