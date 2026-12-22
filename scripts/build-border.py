# Nepal's outline as the Survey Department publishes it (with Limpiyadhura, Kalapani and Lipulekh), from its map of local units.
# Data: https://opendatanepal.com/dataset/new-political-and-administrative-boundaries-shapefile-of-nepal (local_unit.shp, .shx)
# Run: pip install pyshp shapely; python3 scripts/build-border.py <local_unit.shp> ; then node scripts/bake-border.js
import json, math, sys
import shapefile
from shapely.geometry import Polygon, shape
from shapely.ops import unary_union

# The file is in Nepal's own datum (Everest 1830, 1937 adjustment): move it to WGS 84, which the terrain uses. About 250 m west.
A1, F1, A2, F2, SHIFT = 6377276.345, 1 / 300.8017, 6378137.0, 1 / 298.257223563, (293.17, 726.18, 245.36)
def wgs84(lon, lat):
    e, p, l = F1 * (2 - F1), math.radians(lat), math.radians(lon)
    n = A1 / math.sqrt(1 - e * math.sin(p) ** 2)
    x, y, z = n * math.cos(p) * math.cos(l) + SHIFT[0], n * math.cos(p) * math.sin(l) + SHIFT[1], n * (1 - e) * math.sin(p) + SHIFT[2]
    e, r = F2 * (2 - F2), math.hypot(x, y)
    q = math.atan2(z, r * (1 - e))
    for _ in range(5):
        n = A2 / math.sqrt(1 - e * math.sin(q) ** 2)
        q = math.atan2(z + e * n * math.sin(q), r)
    return math.degrees(math.atan2(y, x)), math.degrees(q)

units = [shape(s.__geo_interface__).buffer(0) for s in shapefile.Reader(sys.argv[1]).iterShapes()]
whole = unary_union(units).buffer(1e-5).buffer(-1e-5)
whole = max(whole.geoms, key=lambda g: g.area) if whole.geom_type == 'MultiPolygon' else whole
ring = Polygon([wgs84(*c) for c in whole.exterior.coords]).simplify(0.0012).exterior.coords  # about 120 m
json.dump([[round(x, 4), round(y, 4)] for x, y in ring], open('scripts/data/nepal-outline-2020.json', 'w'), separators=(',', ':'))
print(len(ring), 'points')
