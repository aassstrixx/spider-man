# the views of the game's own look: python3 a.py [style] [outdir-name]
import json, os, sys
base = os.environ.get('GFX_OUT', '/tmp/gfx')
os.makedirs(base, exist_ok=True)
style = sys.argv[1] if len(sys.argv) > 1 else 'light'
name = sys.argv[2] if len(sys.argv) > 2 else 'A'
url = os.environ.get('GFX_URL', 'http://localhost:5401/')
hero = {'angle': 0.55, 'dist': 3.1}
residential = [1076, 3.6, -2406.5, 950, 8, -2402]
views = [('1_square_day', 'square', 'day/clear'), ('2_square_night', 'square', 'night/clear'),
         ('3_residential_day', residential, 'day/clear'), ('4_river_sunset', 'river', 'sunset/clear'),
         ('5_rain_night', 'street', 'night/rain'), ('6_hero_noon', 'hero', 'day/clear'), ('7_hero_night', 'hero', 'night/clear')]
shots = [{'file': n, 'view': v, 'cond': c, 'style': style, 'hero': hero} for n, v, c in views]
json.dump({'url': url, 'size': [1280, 720], 'out': f'{base}/{name}/raw', 'shots': shots}, open(f'{base}/{name}.json', 'w'))
