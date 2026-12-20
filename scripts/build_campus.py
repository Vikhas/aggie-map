"""Turn the raw OpenStreetMap download into public/campus.json for the 3D scene.

Input:  data/osm.json (Overpass download, see README)
Output: public/campus.json, local coordinates in meters (x = east, z = south)

Map data (c) OpenStreetMap contributors, ODbL.
"""
import json
import math
import random
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "data" / "osm.json"
OUT = ROOT / "public" / "campus.json"

# Scene origin: roughly the Memorial Union / Quad area.
LAT0, LON0 = 38.5405, -121.7530
M_PER_LAT = 111_132.0
M_PER_LON = 111_320.0 * math.cos(math.radians(LAT0))

random.seed(7)


def project(lat, lon):
    return (round((lon - LON0) * M_PER_LON, 2), round(-(lat - LAT0) * M_PER_LAT, 2))


# ---------------------------------------------------------------- aerial roof colours

def read_png_rgb(path):
    """Minimal decoder for the 8-bit RGB, non-interlaced PNG that fetch_aerial.py saves."""
    import struct
    data = Path(path).read_bytes()
    pos, idat, w = 8, b"", 0
    while pos < len(data):
        n, typ = struct.unpack(">I4s", data[pos:pos + 8])
        chunk = data[pos + 8:pos + 8 + n]
        if typ == b"IHDR":
            w, h, depth, ctype = struct.unpack(">IIBB", chunk[:10])
            assert depth == 8 and ctype in (2, 6), "expected 8-bit RGB(A)"
            bpp = 3 if ctype == 2 else 4
        elif typ == b"IDAT":
            idat += chunk
        pos += 12 + n
    raw = zlib.decompress(idat)
    stride = w * bpp
    rows, prev = [], bytearray(stride)
    for y in range(h):
        f = raw[y * (stride + 1)]
        line = bytearray(raw[y * (stride + 1) + 1:(y + 1) * (stride + 1)])
        if f == 1:
            for i in range(bpp, stride):
                line[i] = (line[i] + line[i - bpp]) & 255
        elif f == 2:
            for i in range(stride):
                line[i] = (line[i] + prev[i]) & 255
        elif f == 3:
            for i in range(stride):
                line[i] = (line[i] + ((line[i - bpp] if i >= bpp else 0) + prev[i]) // 2) & 255
        elif f == 4:
            for i in range(stride):
                a = line[i - bpp] if i >= bpp else 0
                b, c = prev[i], prev[i - bpp] if i >= bpp else 0
                pa, pb, pc = abs(b - c), abs(a - c), abs(a + b - 2 * c)
                line[i] = (line[i] + (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 255
        rows.append(bytes(line))
        prev = line
    return w, h, bpp, rows


AERIAL = None
_aerial_path = Path(__file__).resolve().parent.parent / "data" / "aerial.png"
if _aerial_path.exists():
    _meta = json.loads(_aerial_path.with_suffix(".json").read_text())
    _w, _h, _bpp, _rows = read_png_rgb(_aerial_path)
    AERIAL = (_meta["bbox"], _w, _h, _bpp, _rows)
    print(f"aerial image {_w}x{_h}")


def unproject(x, z):
    return LAT0 - z / M_PER_LAT, LON0 + x / M_PER_LON


def aerial_roof(outer):
    """Median colour of the roof seen from the air, sampled away from the walls. None if unknown or hidden by trees."""
    if not AERIAL:
        return None
    (lon0, lat0, lon1, lat1), w, h, bpp, rows = AERIAL
    x0, z0, x1, z1 = bbox(outer)
    step = max(1.5, math.sqrt((x1 - x0) * (z1 - z0)) / 14)
    px = []
    z = z0 + step / 2
    while z < z1:
        x = x0 + step / 2
        while x < x1:
            if inside((x, z), outer) and all(seg_dist((x, z), outer[i], outer[(i + 1) % len(outer)]) > 1.8 for i in range(len(outer))):
                lat, lon = unproject(x, z)
                c, r = int((lon - lon0) / (lon1 - lon0) * w), int((lat1 - lat) / (lat1 - lat0) * h)
                if 0 <= c < w and 0 <= r < h:
                    px.append(rows[r][c * bpp:c * bpp + 3])
            x += step
        z += step
    if len(px) < 4:
        return None
    med = [sorted(p[i] for p in px)[len(px) // 2] for i in range(3)]
    green = sum(1 for p in px if p[1] > p[0] + 6 and p[1] > p[2] + 6)
    if green > len(px) * 0.5:
        return None   # mostly tree canopy
    return med


def stylize_roof(rgb, key):
    """Turn a measured roof colour into the map's soft palette while keeping what kind of roof it is."""
    r, g, b = rgb
    lum = (0.3 * r + 0.59 * g + 0.11 * b) / 255
    if r > g * 1.12 and r > b * 1.25 and r - b > 28:
        return pick(ROOF_TILE, key)                 # clay tile
    if r - b > 16 and r >= g:
        return pick(ROOF_WARM, key)                 # brown or weathered tile, common on houses
    if lum < 0.36:
        return pick(ROOF_DARK, key)                 # shingles, dark membrane
    # Light flat roof: keep the measured tint, brightened and warmed slightly.
    k = 0.55 + 0.45 * min(1.0, lum + 0.25)
    mix = lambda v, t: int(min(255, (v / 255 * 0.45 + t * 0.55) * 255 * (0.85 + 0.25 * k)))
    base = [int(c, 16) / 255 for c in (pick(ROOF_FLAT, key)[1:3], pick(ROOF_FLAT, key)[3:5], pick(ROOF_FLAT, key)[5:7])]
    return "#%02x%02x%02x" % (mix(r, base[0]), mix(g, base[1]), mix(b, base[2]))


# ---------------------------------------------------------------- geometry

def area(poly):
    s = 0.0
    for i in range(len(poly)):
        x1, z1 = poly[i]
        x2, z2 = poly[(i + 1) % len(poly)]
        s += x1 * z2 - x2 * z1
    return s / 2.0


def centroid(poly):
    a = area(poly)
    if abs(a) < 1e-6:
        xs = [p[0] for p in poly]
        zs = [p[1] for p in poly]
        return sum(xs) / len(xs), sum(zs) / len(zs)
    cx = cz = 0.0
    for i in range(len(poly)):
        x1, z1 = poly[i]
        x2, z2 = poly[(i + 1) % len(poly)]
        f = x1 * z2 - x2 * z1
        cx += (x1 + x2) * f
        cz += (z1 + z2) * f
    return cx / (6 * a), cz / (6 * a)


def inside(pt, poly):
    x, z = pt
    hit = False
    j = len(poly) - 1
    for i in range(len(poly)):
        xi, zi = poly[i]
        xj, zj = poly[j]
        if (zi > z) != (zj > z) and x < (xj - xi) * (z - zi) / (zj - zi + 1e-12) + xi:
            hit = not hit
        j = i
    return hit


def seg_dist(p, a, b):
    ax, az = a
    bx, bz = b
    dx, dz = bx - ax, bz - az
    L = dx * dx + dz * dz
    t = 0.0 if L == 0 else max(0.0, min(1.0, ((p[0] - ax) * dx + (p[1] - az) * dz) / L))
    qx, qz = ax + t * dx, az + t * dz
    return math.hypot(p[0] - qx, p[1] - qz)


def bbox(poly):
    xs = [p[0] for p in poly]
    zs = [p[1] for p in poly]
    return min(xs), min(zs), max(xs), max(zs)


def clean_ring(ring):
    out = []
    for p in ring:
        if not out or math.hypot(p[0] - out[-1][0], p[1] - out[-1][1]) > 0.05:
            out.append(p)
    if len(out) > 1 and math.hypot(out[0][0] - out[-1][0], out[0][1] - out[-1][1]) < 0.05:
        out.pop()
    return out


def min_rect(poly):
    """Smallest rotated rectangle around a polygon (test each edge direction)."""
    best = None
    for i in range(len(poly)):
        x1, z1 = poly[i]
        x2, z2 = poly[(i + 1) % len(poly)]
        ang = math.atan2(z2 - z1, x2 - x1)
        c, s = math.cos(ang), math.sin(ang)
        us = [p[0] * c + p[1] * s for p in poly]
        vs = [-p[0] * s + p[1] * c for p in poly]
        a = (max(us) - min(us)) * (max(vs) - min(vs))
        if best is None or a < best[0]:
            best = (a, ang, min(us), max(us), min(vs), max(vs))
    _, ang, u0, u1, v0, v1 = best
    c, s = math.cos(ang), math.sin(ang)
    uc, vc = (u0 + u1) / 2, (v0 + v1) / 2
    cx, cz = uc * c - vc * s, uc * s + vc * c
    return {"cx": round(cx, 2), "cz": round(cz, 2), "ang": round(ang, 4),
            "len": round(u1 - u0, 2), "wid": round(v1 - v0, 2)}


class Grid:
    """Bucket index so point tests only look at nearby shapes."""

    def __init__(self, cell=40.0):
        self.cell = cell
        self.cells = {}

    def add(self, box, item):
        x0, z0, x1, z1 = box
        c = self.cell
        for i in range(int(math.floor(x0 / c)), int(math.floor(x1 / c)) + 1):
            for j in range(int(math.floor(z0 / c)), int(math.floor(z1 / c)) + 1):
                self.cells.setdefault((i, j), []).append(item)

    def near(self, pt):
        return self.cells.get((int(math.floor(pt[0] / self.cell)), int(math.floor(pt[1] / self.cell))), [])


# ---------------------------------------------------------------- load

raw = json.loads(SRC.read_text())
nodes = {}
ways = {}
for e in raw["elements"]:
    if e["type"] == "node":
        nodes[e["id"]] = e
    elif e["type"] == "way":
        ways[e["id"]] = e


def way_coords(w):
    pts = []
    for nid in w.get("nodes", []):
        n = nodes.get(nid)
        if n and "lat" in n:
            pts.append(project(n["lat"], n["lon"]))
    return pts


def closed_ring(w):
    nd = w.get("nodes", [])
    if len(nd) < 4 or nd[0] != nd[-1]:
        return None
    ring = clean_ring(way_coords(w))
    return ring if len(ring) >= 3 else None


def stitch(member_ways):
    """Join open way pieces of a multipolygon into closed rings."""
    pieces = [list(w["nodes"]) for w in member_ways if w.get("nodes")]
    rings = []
    while pieces:
        cur = pieces.pop(0)
        changed = True
        while cur[0] != cur[-1] and changed:
            changed = False
            for k, p in enumerate(pieces):
                if p[0] == cur[-1]:
                    cur += p[1:]
                elif p[-1] == cur[-1]:
                    cur += p[::-1][1:]
                elif p[-1] == cur[0]:
                    cur = p + cur[1:]
                elif p[0] == cur[0]:
                    cur = p[::-1] + cur[1:]
                else:
                    continue
                pieces.pop(k)
                changed = True
                break
        if cur[0] == cur[-1]:
            ring = clean_ring([project(nodes[n]["lat"], nodes[n]["lon"]) for n in cur if n in nodes])
            if len(ring) >= 3:
                rings.append(ring)
    return rings


def polygons_of(e):
    """Return [(outer, [holes])] for a closed way or multipolygon relation."""
    if e["type"] == "way":
        r = closed_ring(e)
        return [(r, [])] if r else []
    outers = [ways[m["ref"]] for m in e.get("members", []) if m["type"] == "way" and m.get("role") == "outer" and m["ref"] in ways]
    inners = [ways[m["ref"]] for m in e.get("members", []) if m["type"] == "way" and m.get("role") == "inner" and m["ref"] in ways]
    outer_rings = stitch(outers)
    inner_rings = stitch(inners)
    result = []
    for o in outer_rings:
        holes = [h for h in inner_rings if inside(h[0], o)]
        result.append((o, holes))
    return result


def orient(ring, ccw=True):
    return ring if (area(ring) > 0) == ccw else ring[::-1]


# ---------------------------------------------------------------- buildings

HEIGHT_OVERRIDES = {
    "Sproul Hall": 40, "Mrak Hall": 17, "Peter J. Shields Library": 17, "Shields Library": 17,
    "Memorial Union": 13, "Mondavi Center": 22, "Activities and Recreation Center": 15,
    "Social Sciences and Humanities Building": 20, "Kemper Hall": 20, "Bainer Hall": 18,
    "Genome and Biomedical Sciences Facility": 22, "Tercero": 12, "Rec Pool": 6,
    "University Credit Union Center": 18, "Pavilion Parking Structure": 14,
    "Quad Parking Structure": 12, "Gateway Parking Structure": 15,
}

PITCHED = {"house", "houses", "residential", "semidetached_house", "detached", "terrace", "garage", "shed", "hut", "cabin", "barn", "farm_auxiliary", "bungalow"}

ROOF_FLAT = ["#e6ddcf", "#ddd2c1", "#ebe4d8", "#d5c9b7", "#e2d6c4"]
ROOF_TILE = ["#cf7a52", "#c26a4b", "#d98a5c", "#b8634a", "#de9566"]
ROOF_WARM = ["#b98a70", "#a97c66", "#c4957a", "#b08068"]
ROOF_DARK = ["#8a7f78", "#7c746e", "#968a80"]
WALL_LIGHT = ["#f3e9d8", "#eddcc2", "#f6eee2", "#e9d6b9", "#f0e1cb"]
WALL_BRICK = ["#d0906b", "#c5805f", "#da9f78", "#c27a5a", "#d8a47e"]
WALL_CONCRETE = ["#e3d9ca", "#d9cdbb", "#ebe2d4", "#d4c6b1"]


def pick(seq, key):
    return seq[zlib.crc32(key.encode()) % len(seq)]


def building_height(tags, a):
    name = tags.get("name", "")
    if name in HEIGHT_OVERRIDES:
        return HEIGHT_OVERRIDES[name]
    if "height" in tags:
        try:
            return float(tags["height"].split()[0])
        except ValueError:
            pass
    if "building:levels" in tags:
        try:
            return float(tags["building:levels"]) * 3.6 + 1.2
        except ValueError:
            pass
    kind = tags.get("building", "yes")
    if "Parking Structure" in name:
        return 13
    if kind in ("greenhouse",):
        return 4.5
    if kind in ("roof", "carport"):
        return 4
    if kind in ("garage", "shed", "hut"):
        return 3.2
    if kind in ("house", "houses", "semidetached_house", "detached", "bungalow"):
        return 6.5
    if kind in ("apartments", "residential"):
        return 9 if a < 900 else 11.5
    if kind == "dormitory":
        return 12 if a < 1500 else 15
    if a < 150:
        return 4.5
    if a < 600:
        return 7.5
    if a < 1800:
        return 11
    if a < 5000:
        return 14.5
    return 17


buildings = []
roof_stats = {'tile': 0, 'warm': 0, 'dark': 0, 'flat': 0, 'guessed': 0}
building_grid = Grid(50)
for e in raw["elements"]:
    tags = e.get("tags", {})
    if "building" not in tags or e["type"] not in ("way", "relation"):
        continue
    if tags.get("building") in ("construction", "no"):
        continue
    for outer, holes in polygons_of(e):
        a = abs(area(outer))
        if a < 8:
            continue
        kind = tags.get("building", "yes")
        h = building_height(tags, a)
        key = f'{e["type"]}{e["id"]}'
        name = tags.get("name") or tags.get("official_name")
        pitched = kind in PITCHED or (kind == "yes" and a < 220 and not name)
        if kind == "greenhouse":
            wall, roof = "#e8f0ee", "#dfe9e6"
        elif kind in ("roof", "carport"):
            wall, roof = "#c9c3b9", pick(ROOF_FLAT, key)
        elif pitched:
            wall = pick(WALL_LIGHT, key)
            roof = pick(ROOF_TILE + ROOF_DARK, key)
        else:
            style = zlib.crc32((key + "s").encode()) % 10
            wall = pick(WALL_BRICK, key) if style < 2 else pick(WALL_CONCRETE, key) if style < 6 else pick(WALL_LIGHT, key)
            roof = pick(ROOF_FLAT, key)
        seen = aerial_roof(outer) if kind not in ("greenhouse",) else None
        if seen:
            roof = stylize_roof(seen, key)
            roof_stats[roof in ROOF_TILE and "tile" or roof in ROOF_WARM and "warm" or roof in ROOF_DARK and "dark" or "flat"] += 1
            if (roof in ROOF_TILE or roof in ROOF_WARM) and not pitched:
                wall = pick(WALL_LIGHT, key)      # tile roofs in Davis sit on stucco walls
        else:
            roof_stats["guessed"] += 1
        b = {
            "id": len(buildings),
            "osm": key,
            "kind": kind,
            "h": round(h, 1),
            "wall": wall,
            "roof": roof,
            "outer": orient(outer, True),
            "holes": [orient(hh, False) for hh in holes],
        }
        if name:
            b["name"] = name
        if tags.get("addr:street"):
            b["addr"] = f'{tags.get("addr:housenumber", "")} {tags["addr:street"]}'.strip()
        if pitched and len(outer) <= 12 and a < 600:
            b["pitch"] = min_rect(outer)
        cx, cz = centroid(outer)
        b["c"] = [round(cx, 1), round(cz, 1)]
        b["area"] = round(a)
        if not pitched and a > 700 and kind not in ("greenhouse", "roof", "carport"):
            # A few rooftop equipment boxes on big flat roofs.
            x0, z0, x1, z1 = bbox(outer)
            units = []
            for _ in range(80):
                if len(units) >= min(6, int(a / 600)):
                    break
                p = (random.uniform(x0, x1), random.uniform(z0, z1))
                if inside(p, outer) and all(math.hypot(p[0] - q[0], p[1] - q[1]) > 6 for q in units):
                    if all(seg_dist(p, outer[i], outer[(i + 1) % len(outer)]) > 4 for i in range(len(outer))):
                        units.append((round(p[0], 1), round(p[1], 1), round(random.uniform(2, 5), 1), round(random.uniform(2, 4), 1)))
            if units:
                b["units"] = units
        buildings.append(b)
        building_grid.add(bbox(outer), b)

# ---------------------------------------------------------------- ground areas

AREA_TYPES = {
    ("landuse", "grass"): "grass", ("landuse", "recreation_ground"): "grass", ("landuse", "meadow"): "meadow",
    ("landuse", "farmland"): "farmland", ("landuse", "orchard"): "orchard", ("landuse", "vineyard"): "orchard",
    ("landuse", "forest"): "wood", ("natural", "wood"): "wood", ("natural", "scrub"): "meadow",
    ("natural", "grassland"): "meadow", ("leisure", "park"): "grass", ("leisure", "garden"): "garden",
    ("leisure", "common"): "grass", ("leisure", "pitch"): "pitch", ("leisure", "track"): "track",
    ("leisure", "playground"): "garden", ("leisure", "golf_course"): "grass", ("leisure", "swimming_pool"): "pool",
    ("natural", "water"): "water", ("landuse", "basin"): "water", ("landuse", "reservoir"): "water",
    ("amenity", "parking"): "parking", ("landuse", "allotments"): "garden",
    ("landuse", "construction"): "dirt", ("leisure", "bleachers"): "plaza",
}
AREA_ORDER = ["farmland", "meadow", "orchard", "wood", "grass", "garden", "dirt", "parking", "plaza", "water", "pitch", "track", "pool"]

areas = []
for e in raw["elements"]:
    tags = e.get("tags", {})
    kind = None
    for (k, v), t in AREA_TYPES.items():
        if tags.get(k) == v:
            kind = t
            break
    if not kind or "building" in tags:
        continue
    if tags.get("parking") in ("underground", "multi-storey"):
        continue
    for outer, holes in polygons_of(e):
        if abs(area(outer)) < 10:
            continue
        item = {"t": kind, "outer": orient(outer, True), "holes": [orient(h, False) for h in holes]}
        if kind == "pitch" and tags.get("sport"):
            item["sport"] = tags["sport"]
        areas.append(item)
areas.sort(key=lambda a: AREA_ORDER.index(a["t"]))

# ---------------------------------------------------------------- lines

ROAD_WIDTH = {
    "motorway": 16, "motorway_link": 7, "trunk": 14, "primary": 12, "secondary": 10, "secondary_link": 6,
    "tertiary": 8.5, "tertiary_link": 6, "residential": 7, "unclassified": 7, "service": 4.5,
    "living_street": 6, "pedestrian": 6, "track": 3,
    "cycleway": 3.2, "footway": 2.2, "path": 2.0, "steps": 2.0, "bridleway": 2,
}
lines = []
road_grid = Grid(40)
for w in ways.values():
    tags = w.get("tags", {})
    hw = tags.get("highway")
    ww = tags.get("waterway")
    if hw in ROAD_WIDTH:
        if tags.get("area") == "yes" or tags.get("tunnel") in ("yes", "culvert"):
            continue
        pts = way_coords(w)
        if len(pts) < 2:
            continue
        if hw in ("cycleway",) or (hw in ("path",) and tags.get("bicycle") in ("designated", "yes")):
            cls = "bike"
        elif hw in ("footway", "path", "steps", "pedestrian", "bridleway", "track"):
            cls = "foot"
        else:
            cls = "road"
        width = ROAD_WIDTH[hw]
        if hw == "service" and tags.get("service") in ("parking_aisle", "driveway"):
            width = 3.5
        item = {"c": cls, "w": width, "p": pts}
        if hw in ("motorway", "motorway_link"):
            item["hi"] = 1
        if tags.get("bridge") == "yes":
            item["br"] = 1
        if tags.get("name") and cls == "road":
            item["n"] = tags["name"]
        lines.append(item)
        if cls == "road":
            for i in range(len(pts) - 1):
                road_grid.add(bbox([pts[i], pts[i + 1]]), (pts[i], pts[i + 1], width))
    elif ww in ("stream", "river", "canal", "ditch"):
        pts = way_coords(w)
        if len(pts) >= 2:
            lines.append({"c": "water", "w": 8 if ww != "ditch" else 3, "p": pts})

# ---------------------------------------------------------------- building signs

# Campus buildings get a monument sign beside the wall that faces the nearest path or street.
path_grid = Grid(40)
for ln in lines:
    if ln["c"] in ("foot", "bike", "road") and not ln.get("hi"):
        pts = ln["p"]
        for i in range(len(pts) - 1):
            path_grid.add(bbox([pts[i], pts[i + 1]]), (pts[i], pts[i + 1], ln["w"]))

largest_named = {}
for b in buildings:
    if b.get("name") and b["kind"] not in ("house", "houses", "garage", "roof", "carport", "shed"):
        if b["name"] not in largest_named or largest_named[b["name"]]["area"] < b["area"]:
            largest_named[b["name"]] = b
signs = 0
for b in largest_named.values():
    if b["area"] < 250:
        continue
    outer, best = b["outer"], None
    for i in range(len(outer)):
        (ax, az), (bx, bz) = outer[i], outer[(i + 1) % len(outer)]
        L = math.hypot(bx - ax, bz - az)
        if L < 6:
            continue
        nx, nz = (bz - az) / L, -(bx - ax) / L
        mx, mz = (ax + bx) / 2, (az + bz) / 2
        if inside((mx + nx * 0.5, mz + nz * 0.5), outer):
            nx, nz = -nx, -nz
        for frac in (0.5, 0.3, 0.7):
            q = (ax + (bx - ax) * frac + nx * 5.5, az + (bz - az) * frac + nz * 5.5)
            if any(inside(q, o["outer"]) for o in building_grid.near(q)):
                continue
            gap = 999.0
            for a1, a2, w in path_grid.near(q):
                d = seg_dist(q, a1, a2) - w / 2
                if d < 1.2:
                    gap = -1   # would stand in the path
                    break
                gap = min(gap, d)
            if gap < 0:
                continue
            score = gap - min(L, 40) * 0.05
            if best is None or score < best[0]:
                best = (score, q, math.atan2(nx, nz))
    if best and best[0] < 25:
        b["sign"] = [round(best[1][0], 1), round(best[1][1], 1), round(best[2], 3)]
        signs += 1
print(f"signs {signs}")
sign_points = Grid(30)
for b in buildings:
    if "sign" in b:
        sign_points.add((b["sign"][0] - 5, b["sign"][1] - 5, b["sign"][0] + 5, b["sign"][1] + 5), b["sign"])

# ---------------------------------------------------------------- trees

area_grid = Grid(60)
for a in areas:
    area_grid.add(bbox(a["outer"]), a)

BLOCK = {"water", "parking", "pitch", "track", "pool", "farmland", "dirt", "plaza"}


def blocked(p, road_margin=1.5):
    for b in building_grid.near(p):
        x0, z0, x1, z1 = bbox(b["outer"])
        if x0 - 2 < p[0] < x1 + 2 and z0 - 2 < p[1] < z1 + 2:
            if inside(p, b["outer"]) or any(seg_dist(p, b["outer"][i], b["outer"][(i + 1) % len(b["outer"])]) < 3.0 for i in range(len(b["outer"]))):
                return True
    for a in area_grid.near(p):
        if a["t"] in BLOCK and inside(p, a["outer"]):
            return True
    for s in road_grid.near(p):
        if seg_dist(p, s[0], s[1]) < s[2] / 2 + road_margin:
            return True
    return False


trees = []
tree_grid = {}

# Tree record: [x, z, height m, crown radius m, shape, colour]
# shape 0 broadleaf, 1 conifer, 2 small ornamental, 3 palm
# colour 0 green, 1 dark evergreen, 2 autumn red, 3 autumn yellow
CONIFERS = {"Sequoia", "Sequoiadendron", "Pinus", "Cupressus", "Cedrus", "Calocedrus", "Abies", "Picea", "Juniperus",
            "Taxodium", "Metasequoia", "Podocarpus", "Hesperocyparis", "Cryptomeria", "Thuja", "Araucaria", "Pseudotsuga"}
PALMS = {"Washingtonia", "Phoenix", "Trachycarpus", "Chamaerops", "Butia", "Syagrus", "Brahea"}
SMALL = {"Lagerstroemia", "Cercis", "Prunus", "Pyrus", "Malus", "Chitalpa", "Arbutus", "Rhus", "Olea", "Laurus",
         "Heteromeles", "Callistemon", "Ceanothus", "Citrus", "Punica", "Ficus"}
EVERGREEN = {"Olea", "Eucalyptus", "Magnolia", "Laurus", "Arbutus", "Heteromeles", "Citrus", "Cinnamomum", "Ceratonia"}
AUTUMN_RED = {"Pistacia", "Liquidambar", "Nyssa", "Parrotia", "Lagerstroemia"}
AUTUMN_YELLOW = {"Ginkgo", "Platanus", "Ulmus", "Zelkova", "Fraxinus", "Celtis", "Acer", "Populus", "Betula", "Gleditsia"}
HEIGHT_BINS = {"< 16 Feet": 3.8, "16 - 33 Feet": 7.4, "34 - 50 Feet": 12.8, "51 - 66 Feet": 17.7,
               "67 - 85 Feet": 23.0, ">85 Feet": 28.0, "> 85 Feet": 28.0}


def tree_record(p, h, r, shape, colour):
    return [round(p[0], 1), round(p[1], 1), round(h, 1), round(r, 1), shape, colour]


def inside_building(p):
    for b in building_grid.near(p):
        x0, z0, x1, z1 = bbox(b["outer"])
        if x0 < p[0] < x1 and z0 < p[1] < z1 and inside(p, b["outer"]) and not any(inside(p, hl) for hl in b["holes"]):
            return True
    return False


# 1. The UC Davis Grounds tree inventory: every real tree on campus, with species and height.
covered = set()   # 30 m cells where the inventory is the source of truth
inv_path = Path(__file__).resolve().parent.parent / "data" / "ucd_trees.json"
if inv_path.exists():
    inventory = json.loads(inv_path.read_text())
    for t in inventory:
        p = project(t["lat"], t["lon"])
        cx, cz = int(p[0] // 30), int(p[1] // 30)
        for i in range(cx - 2, cx + 3):
            for j in range(cz - 2, cz + 3):
                covered.add((i, j))
    for t in inventory:
        p = project(t["lat"], t["lon"])
        if inside_building(p) or any(math.hypot(p[0] - q[0], p[1] - q[1]) < 5 for q in sign_points.near(p)):
            continue
        genus = t.get("Genus") or ""
        dbh = t.get("DBH_in") or 0
        h = HEIGHT_BINS.get(t.get("Height_ft"))
        if h is None:
            h = min(25.0, max(3.0, 2.5 + dbh * 0.45))
        h *= 0.9 + 0.2 * random.random()
        if genus in PALMS:
            shape, r = 3, 2.3
        elif genus in CONIFERS:
            shape, r = 1, 0.6 + 0.2 * h
        else:
            shape = 2 if genus in SMALL and h < 10 else 0
            r = min(11.0, max(1.3, 0.8 + 0.3 * h + 0.025 * dbh)) * (1.15 if genus == "Quercus" else 1.0)
        colour = 1 if (genus in EVERGREEN or genus in CONIFERS or genus in PALMS) else 2 if genus in AUTUMN_RED else 3 if genus in AUTUMN_YELLOW else 0
        trees.append(tree_record(p, h, r, shape, colour))
    print(f"inventory trees {len(trees)} of {len(inventory)}")


def in_inventory_area(p):
    return (int(p[0] // 30), int(p[1] // 30)) in covered


def add_tree(p, kind=None, min_gap=5.0):
    if in_inventory_area(p):
        return
    gx, gz = int(p[0] // 6), int(p[1] // 6)
    for i in range(gx - 2, gx + 3):
        for j in range(gz - 2, gz + 3):
            for q in tree_grid.get((i, j), []):
                if math.hypot(p[0] - q[0], p[1] - q[1]) < min_gap:
                    return
    if blocked(p):
        return
    s = random.uniform(0.75, 1.3)
    shape = kind if kind is not None else random.choice([0, 0, 0, 0, 2, 1])
    h = (9 if shape != 2 else 5.5) * s
    r = (1.6 + 0.2 * h) if shape == 1 else (3.6 * s if shape == 0 else 2.4 * s)
    trees.append(tree_record(p, h, r, shape, random.choice([0, 0, 0, 1, 3])))
    tree_grid.setdefault((gx, gz), []).append(p)


# 2. Off campus: trees mapped in OpenStreetMap.
for n in nodes.values():
    if n.get("tags", {}).get("natural") == "tree":
        add_tree(project(n["lat"], n["lon"]), min_gap=3.0)

for w in ways.values():
    if w.get("tags", {}).get("natural") == "tree_row":
        pts = way_coords(w)
        for i in range(len(pts) - 1):
            (ax, az), (bx, bz) = pts[i], pts[i + 1]
            L = math.hypot(bx - ax, bz - az)
            for k in range(int(L // 9) + 1):
                t = k * 9 / max(L, 1e-6)
                add_tree((ax + (bx - ax) * t, az + (bz - az) * t), kind=0)

# 3. Off campus, Davis streets have street trees but OSM rarely maps them: add a sparse, plausible row.
for ln in lines:
    if ln["c"] != "road" or ln.get("hi"):
        continue
    spacing = 16
    offset = ln["w"] / 2 + 3.5
    pts = ln["p"]
    for i in range(len(pts) - 1):
        (ax, az), (bx, bz) = pts[i], pts[i + 1]
        L = math.hypot(bx - ax, bz - az)
        if L < 1:
            continue
        nx, nz = -(bz - az) / L, (bx - ax) / L
        for k in range(int(L // spacing) + 1):
            if random.random() < 0.45:
                continue
            t = (k * spacing + random.uniform(0, spacing * 0.3)) / L
            if t > 1:
                break
            side = random.choice([-1, 1])
            add_tree((ax + (bx - ax) * t + nx * offset * side, az + (bz - az) * t + nz * offset * side), min_gap=9)

# 4. Off campus parks and woods.
DENSITY = {"wood": 1 / 110, "garden": 1 / 400, "grass": 1 / 1100, "orchard": 1 / 70}
for a in areas:
    d = DENSITY.get(a["t"])
    if not d:
        continue
    x0, z0, x1, z1 = bbox(a["outer"])
    count = int(abs(area(a["outer"])) * d)
    for _ in range(count * 3):
        if count <= 0:
            break
        p = (random.uniform(x0, x1), random.uniform(z0, z1))
        if inside(p, a["outer"]) and not any(inside(p, h) for h in a["holes"]):
            before = len(trees)
            add_tree(p, kind=2 if a["t"] == "orchard" else None, min_gap=7 if a["t"] != "wood" else 5)
            if len(trees) > before:
                count -= 1
print(f"trees total {len(trees)}")

# ---------------------------------------------------------------- places

PLACE_KINDS = {
    "restaurant": "food", "cafe": "coffee", "fast_food": "food", "ice_cream": "food", "pub": "food", "bar": "food",
    "library": "study", "bicycle_repair_station": "bike", "bus_station": "bus", "cinema": "fun", "theatre": "fun",
    "drinking_water": "water", "toilets": "toilet", "bank": "money", "atm": "money", "post_office": "service",
    "clinic": "health", "pharmacy": "health", "marketplace": "food",
}
places = []
for n in nodes.values():
    tags = n.get("tags", {})
    am = tags.get("amenity")
    if am in PLACE_KINDS and "lat" in n:
        x, z = project(n["lat"], n["lon"])
        p = {"k": PLACE_KINDS[am], "a": am, "x": x, "z": z}
        for src, dst in (("name", "name"), ("opening_hours", "hours"), ("cuisine", "cuisine"), ("website", "web")):
            if tags.get(src):
                p[dst] = tags[src]
        places.append(p)
for e in raw["elements"]:
    tags = e.get("tags", {})
    if e["type"] == "node" and tags.get("highway") == "bus_stop":
        x, z = project(e["lat"], e["lon"])
        places.append({"k": "bus", "a": "bus_stop", "x": x, "z": z, "name": tags.get("name", "Bus stop")})

# ---------------------------------------------------------------- write

all_x = [p[0] for b in buildings for p in b["outer"]]
all_z = [p[1] for b in buildings for p in b["outer"]]
out = {
    "origin": {"lat": LAT0, "lon": LON0},
    "bounds": [min(all_x), min(all_z), max(all_x), max(all_z)],
    "osm_timestamp": raw.get("osm3s", {}).get("timestamp_osm_base"),
    "attribution": "Map data (c) OpenStreetMap contributors, ODbL",
    "buildings": buildings,
    "areas": areas,
    "lines": lines,
    "trees": trees,
    "places": places,
}
OUT.parent.mkdir(parents=True, exist_ok=True)
OUT.write_text(json.dumps(out, separators=(",", ":")))
print("roofs", roof_stats)
print(f"buildings {len(buildings)} (named {sum('name' in b for b in buildings)}, pitched {sum('pitch' in b for b in buildings)})")
print(f"areas {len(areas)}  lines {len(lines)}  trees {len(trees)}  places {len(places)}")
print(f"bounds {out['bounds']}  size {OUT.stat().st_size / 1e6:.2f} MB")
