"""Build Unitrans bus data from the official GTFS schedule.

Writes:
  public/unitrans.json          routes, route shapes and stops for the map (local meters, same origin as campus.json)
  data/unitrans_schedule.json   service calendar and every trip's stop times with distance along its shape,
                                used by the dev server to place buses when no live feed is configured

Schedule: https://unitrans.ucdavis.edu/media/gtfs/Unitrans_GTFS.zip (ASUCD Unitrans)
"""
import csv, io, json, math, urllib.request, zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ZIP = ROOT / "data" / "Unitrans_GTFS.zip"
URL = "https://unitrans.ucdavis.edu/media/gtfs/Unitrans_GTFS.zip"
LAT0, LON0 = 38.5405, -121.7530
M_PER_LAT = 111_132.0
M_PER_LON = 111_320.0 * math.cos(math.radians(LAT0))


def project(lat, lon):
    return ((lon - LON0) * M_PER_LON, -(lat - LAT0) * M_PER_LAT)


if not ZIP.exists():
    print("downloading", URL)
    ZIP.parent.mkdir(exist_ok=True)
    ZIP.write_bytes(urllib.request.urlopen(urllib.request.Request(URL, headers={"User-Agent": "aggie-map/0.1"}), timeout=120).read())

z = zipfile.ZipFile(ZIP)


def table(name):
    if name not in z.namelist():
        return []
    return list(csv.DictReader(io.TextIOWrapper(z.open(name), encoding="utf-8-sig")))


def secs(t):
    if not t:
        return None
    h, m, s = map(int, t.split(":"))
    return h * 3600 + m * 60 + s


feed = (table("feed_info.txt") or [{}])[0]
routes = {r["route_id"]: r for r in table("routes.txt")}
stops = {s["stop_id"]: s for s in table("stops.txt")}
trips = table("trips.txt")

# Shapes: projected polylines with cumulative distance.
raw_shapes = {}
for r in table("shapes.txt"):
    raw_shapes.setdefault(r["shape_id"], []).append((int(r["shape_pt_sequence"]), float(r["shape_pt_lat"]), float(r["shape_pt_lon"])))
shapes, cum = {}, {}
for sid, pts in raw_shapes.items():
    pts.sort()
    line = []
    for _, lat, lon in pts:
        p = project(lat, lon)
        if not line or math.hypot(p[0] - line[-1][0], p[1] - line[-1][1]) > 0.5:
            line.append(p)
    shapes[sid] = line
    c = [0.0]
    for i in range(1, len(line)):
        c.append(c[-1] + math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]))
    cum[sid] = c


def snap(sid, p, start_seg):
    """Distance along the shape of the closest point to p, searching forward from start_seg."""
    line, c = shapes[sid], cum[sid]
    best = (1e18, 0.0, start_seg)
    for i in range(start_seg, len(line) - 1):
        (ax, az), (bx, bz) = line[i], line[i + 1]
        dx, dz = bx - ax, bz - az
        L2 = dx * dx + dz * dz or 1e-9
        t = max(0.0, min(1.0, ((p[0] - ax) * dx + (p[1] - az) * dz) / L2))
        d2 = (ax + dx * t - p[0]) ** 2 + (az + dz * t - p[1]) ** 2
        if d2 < best[0] - 1e-6:
            best = (d2, c[i] + t * math.sqrt(L2), i)
        elif best[0] < 400 and d2 > best[0] + 250_000:
            break   # moved well past a good match
    return best[1], best[2]


stop_times = {}
for r in table("stop_times.txt"):
    stop_times.setdefault(r["trip_id"], []).append(r)

stop_index = {}
stop_list = []
stop_routes = {}
cache = {}
out_trips = []
for t in trips:
    st = sorted(stop_times.get(t["trip_id"], []), key=lambda r: int(r["stop_sequence"]))
    sid = t["shape_id"]
    if len(st) < 2 or sid not in shapes:
        continue
    key = (sid, tuple(r["stop_id"] for r in st))
    if key not in cache:
        dists, seg = [], 0
        for r in st:
            s = stops[r["stop_id"]]
            d, seg = snap(sid, project(float(s["stop_lat"]), float(s["stop_lon"])), seg)
            dists.append(d)
        cache[key] = dists
    dists = cache[key]
    times = [secs(r["arrival_time"] or r["departure_time"]) for r in st]
    # Fill untimed stops by distance between the timed ones.
    known = [i for i, x in enumerate(times) if x is not None]
    for a, b in zip(known, known[1:]):
        span = dists[b] - dists[a]
        for i in range(a + 1, b):
            f = (dists[i] - dists[a]) / span if span > 0 else (i - a) / (b - a)
            times[i] = round(times[a] + f * (times[b] - times[a]))
    rows = []
    for r, tm, d in zip(st, times, dists):
        if tm is None:
            continue
        if r["stop_id"] not in stop_index:
            stop_index[r["stop_id"]] = len(stop_list)
            s = stops[r["stop_id"]]
            x, zz = project(float(s["stop_lat"]), float(s["stop_lon"]))
            stop_list.append({"id": r["stop_id"], "name": s["stop_name"], "x": round(x, 1), "z": round(zz, 1)})
        stop_routes.setdefault(r["stop_id"], set()).add(t["route_id"])
        rows.append([tm, round(d, 1), stop_index[r["stop_id"]]])
    out_trips.append({"id": t["trip_id"], "r": t["route_id"], "s": t["service_id"], "h": t["trip_headsign"],
                      "sh": sid, "b": t.get("block_id") or t["trip_id"], "st": rows})

for s in stop_list:
    s["routes"] = sorted(stop_routes[s["id"]])

used_shapes = sorted({t["sh"] for t in out_trips})
route_shapes = {}
for t in out_trips:
    route_shapes.setdefault(t["r"], set()).add(t["sh"])

public = {
    "feed": {"version": feed.get("feed_version"), "start": feed.get("feed_start_date"), "end": feed.get("feed_end_date")},
    "routes": {rid: {"name": r["route_long_name"], "color": "#" + (r.get("route_color") or "c8102e"),
                     "text": "#" + (r.get("route_text_color") or "ffffff"), "shapes": sorted(route_shapes.get(rid, []))}
               for rid, r in routes.items() if rid in route_shapes},
    "shapes": {sid: [[round(x, 1), round(zz, 1)] for x, zz in shapes[sid]] for sid in used_shapes},
    "stops": stop_list,
}
schedule = {
    "feed": public["feed"],
    "calendar": table("calendar.txt"),
    "calendar_dates": table("calendar_dates.txt"),
    "trips": out_trips,
}
(ROOT / "public" / "unitrans.json").write_text(json.dumps(public, separators=(",", ":")))
(ROOT / "data" / "unitrans_schedule.json").write_text(json.dumps(schedule, separators=(",", ":")))
print(f"feed {feed.get('feed_version')}  routes {len(public['routes'])}  shapes {len(used_shapes)}  stops {len(stop_list)}  trips {len(out_trips)}")
print(f"unitrans.json {(ROOT / 'public' / 'unitrans.json').stat().st_size / 1e6:.2f} MB, schedule {(ROOT / 'data' / 'unitrans_schedule.json').stat().st_size / 1e6:.2f} MB")
