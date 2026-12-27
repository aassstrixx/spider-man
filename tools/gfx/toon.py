# the current look beside the animated style, the very same frame twice
#   python3 toon.py [1 2 ..]  writes $GFX_OUT/toon_pairs.json for looks.mjs (the six, or those numbers)
#   python3 toon.py sheet     composes $GFX_OUT/toon_sheet.png (and toon_more.png) and a file per view
import json, os, sys
base = os.environ.get('GFX_OUT', '/tmp/gfx')
os.makedirs(base + '/pairs', exist_ok=True)
hero = {'angle': 0.55, 'dist': 3.1}
# file, view, time/weather, clock hour or None, title
five = [('1_night', [-700, 150, 760, 40, 160, -240], 'night/clear', None, 'Ночь'),
        ('2_rain_night', 'street', 'night/rain', None, 'Дождливая ночная улица'),
        ('3_dusk_pink', [150, 150, 620, -160, 135, -300], 'sunset/clear', 18.4, 'Розовые сумерки'),
        ('4_blue_hour', [2700, 75, 5350, 1200, 55, 5650], 'sunset/clear', 19.6, 'Синий час над рекой'),
        ('5_day_avenue', 'avenue', 'day/clear', None, 'День на проспекте')]
five.append(('6_flight_day', 'fly', 'day/clear', None, 'Полёт на паутине'))
more = [('7_square_day', 'square', 'day/clear', None, 'Таймс-сквер, день'),
        ('8_square_night', 'square', 'night/clear', None, 'Таймс-сквер, ночь'),
        ('9_hero_noon', 'hero', 'day/clear', None, 'Герой, полдень'),
        ('10_hero_night', 'hero', 'night/clear', None, 'Герой, ночь'),
        ('11_flight_sunset', 'fly', 'sunset/clear', None, 'Полёт, закат')]
views = five + more
if sys.argv[1:2] != ['sheet']:
    shots = []
    for n, v, c, hour, _ in views:
        if not any(n.startswith(a + '_') for a in sys.argv[1:] or ['1', '2', '3', '4', '5', '6']):
            continue
        extra = {} if hour is None else {'hour': hour}
        shots.append({'file': n + '_now', 'view': v, 'cond': c, 'style': 'light', 'hero': hero, **extra})
        shots.append({'file': n + '_toon', 'view': v, 'cond': c, 'style': 'toon', 'hold': True, **extra})
    json.dump({'url': os.environ.get('GFX_URL', 'http://localhost:5401/'), 'size': [1280, 720], 'out': base + '/pairs/raw', 'shots': shots}, open(base + '/toon_pairs.json', 'w'))
    sys.exit()
from PIL import Image
from sheet import pair
def sheet(rows, name):
    rows = [r for r in rows if os.path.exists(f'{base}/pairs/raw/{r[0]}_toon.png')]
    if not rows:
        return
    ims = []
    for n, _, _, _, title in rows:
        im = pair(f'{base}/pairs/raw/{n}_now.png', f'{base}/pairs/raw/{n}_toon.png', 'сейчас: Комикс + реализм', 'новый стиль: Мультфильм', title)
        im.save(f'{base}/pairs/{n}.png')
        ims.append(im)
    out = Image.new('RGB', (ims[0].width, sum(i.height + 10 for i in ims)), (24, 24, 24))
    y = 0
    for i in ims:
        out.paste(i, (0, y))
        y += i.height + 10
    out.resize((out.width * 3 // 4, out.height * 3 // 4), Image.LANCZOS).save(f'{base}/{name}.png')
    print(f'{base}/{name}.png')
sheet(five, 'toon_sheet')
sheet(more, 'toon_more')
