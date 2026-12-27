import sys; import os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from sheet import pair
base = os.environ.get('GFX_OUT', '/tmp/gfx') + '/looks'
names = [('square_day', 'Times Square, день'), ('square_night', 'Times Square, ночь'), ('residential_day', 'Жилая улица'),
         ('river_sunset', 'Река, закат'), ('rain_night', 'Дождливая ночь'), ('hero_day', 'Герой крупным планом')]
for i, (n, title) in enumerate(names, 1):
    pair(f'{base}/raw/{n}_A.png', f'{base}/raw/{n}_B.png', 'A: комикс + реализм', 'B: чистый реализм', f'{i}. {title}').save(f'{base}/AB_{i}_{n}.png')
