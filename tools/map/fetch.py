"""Download the open data the city is built from, into an empty directory.

    python3 -I tools/map/fetch.py <outdir>

Sources (nothing personal is sent, the User-Agent is generic):
  NYC Open Data (data.cityofnewyork.us): building footprints, street centrelines,
    park properties, borough outlines, street trees, park trees, elevation points.
  OpenStreetMap (ODbL, (c) OpenStreetMap contributors): a few small boxes over
    Central Park and Times Square, one request at a time.
"""
import json
import os
import sys
import time
import urllib.parse
import urllib.request

AGENT = 'city-map-converter/1.0'
NYC = 'https://data.cityofnewyork.us/resource'
# the box round Central Park, as within_box wants it: north, west, south, east
PARK = '40.8008,-73.9818,40.7643,-73.9492'


def get(url, path):
    request = urllib.request.Request(url, headers={'User-Agent': AGENT})
    with urllib.request.urlopen(request, timeout=300) as response:
        data = response.read()
    with open(path, 'wb') as f:
        f.write(data)
    print(os.path.basename(path), len(data), flush=True)


def nyc(out, name, dataset, **query):
    args = urllib.parse.urlencode({'$' + k: v for k, v in query.items()})
    get(f'{NYC}/{dataset}.json?{args}', os.path.join(out, name + '.json'))


def inside(x, y, ring):
    odd = False
    for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            odd = not odd
    return odd


def main(out):
    os.makedirs(os.path.join(out, 'osm'), exist_ok=True)
    nyc(out, 'buildings', '5zhs-2jue', select='the_geom,bin,height_roof,ground_elevation,feature_code,construction_year',
        where='bin between 1000000 and 1999999', limit=60000)
    # the far bank, near the bridges only: a backdrop with real outlines
    nyc(out, 'brooklyn', '5zhs-2jue', select='the_geom,bin,height_roof,ground_elevation,feature_code,construction_year',
        where='within_box(the_geom,40.7095,-74.0010,40.6940,-73.9800)', limit=20000)
    nyc(out, 'streets', 'inkn-q76z', select='the_geom,streetwidth,rw_type,trafdir,number_travel_lanes,number_park_lanes,bike_lane,full_street_name,from_level_code,to_level_code',
        where='boroughcode="1"', limit=20000)
    nyc(out, 'parks', 'enfh-gkve', select='signname,typecategory,acres,multipolygon', where='borough="M"', limit=2000)
    nyc(out, 'boroughs', 'gthc-hcne', limit=10)
    nyc(out, 'trees', 'uvpi-gqnh', select='latitude,longitude,tree_dbh,spc_common', where='borocode="1" AND status="Alive"', limit=80000)
    nyc(out, 'cp_trees', 'hn5i-inap', select='location,dbh,genusspecies,tpstructure', where=f'within_box(location,{PARK})', limit=30000)
    nyc(out, 'elevation', '9uxf-ng6q', select='the_geom,elevation,feat_code', where='within_box(the_geom,40.882,-74.020,40.699,-73.906)', limit=200000)

    with open(os.path.join(out, 'parks.json')) as f:
        rows = json.load(f)
    park = max((r for r in rows if r.get('signname') == 'Central Park'), key=lambda r: float(r.get('acres', 0)))
    rings = [p[0] for p in park['multipolygon']['coordinates']]
    step = 0.006
    boxes = []
    for i in range(6):
        for j in range(7):
            w, s = -73.9820 + i * step, 40.7640 + j * step
            samples = [(w + step * a / 8, s + step * b / 8) for a in range(9) for b in range(9)]
            if any(inside(x, y, ring) for x, y in samples for ring in rings):
                boxes.append((f'cp_{i}_{j}', w, s, w + step, s + step))
    boxes += [('ts_0', -73.9905, 40.7550, -73.9855, 40.7610), ('ts_1', -73.9855, 40.7550, -73.9805, 40.7610)]
    for name, w, s, e, n in boxes:
        get(f'https://api.openstreetmap.org/api/0.6/map.json?bbox={w:.4f},{s:.4f},{e:.4f},{n:.4f}', os.path.join(out, 'osm', name + '.json'))
        time.sleep(1.5)


if __name__ == '__main__':
    main(sys.argv[1])
