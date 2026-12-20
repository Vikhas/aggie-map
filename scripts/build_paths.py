"""Turn OpenStreetMap streets and paths into data/paths.json, the network the gap planner routes on.

Each edge is [from, to, metres, walk, bike]:
  walk: 1 = both ways
  bike: 0 = no bikes (steps), 1 = ride both ways, 2 = ride from->to only (one-way street), 3 = walk the bike

Map data (c) OpenStreetMap contributors, ODbL.
"""
import json
import math
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LAT0, LON0 = 38.5405, -121.7530  # same origin as build_campus.py
M_PER_LAT = 111_132.0
M_PER_LON = 111_320.0 * math.cos(math.radians(LAT0))

ROADS = {"secondary", "secondary_link", "tertiary", "tertiary_link", "residential", "unclassified", "service", "living_street", "primary"}
PATHS = {"cycleway", "footway", "path", "pedestrian", "track", "steps"}

raw = json.loads((ROOT / "data" / "osm.json").read_text())
nodes = {e["id"]: e for e in raw["elements"] if e["type"] == "node"}


def bike_rule(tags):
    hw, b = tags["highway"], tags.get("bicycle")
    if hw == "steps":
        return 0
    if b in ("no", "dismount"):
        return 3
    if hw in ("footway", "pedestrian"):
        return 1 if b in ("yes", "designated", "permissive") else 3
    one_way = tags.get("oneway") == "yes" and tags.get("oneway:bicycle") != "no" and "opposite" not in tags.get("cycleway", "")
    return 2 if one_way else 1


adj, edges = defaultdict(list), []
for w in raw["elements"]:
    tags = w.get("tags", {})
    if w["type"] != "way" or tags.get("highway") not in ROADS | PATHS or tags.get("area") == "yes":
        continue
    if tags.get("access") in ("private", "no") or tags.get("foot") == "no":
        continue
    rule = bike_rule(tags)
    for a, b in zip(w["nodes"], w["nodes"][1:]):
        if a == b or "lat" not in nodes.get(a, {}) or "lat" not in nodes.get(b, {}):
            continue
        na, nb = nodes[a], nodes[b]
        d = math.hypot((nb["lon"] - na["lon"]) * M_PER_LON, (nb["lat"] - na["lat"]) * M_PER_LAT)
        edges.append((a, b, d, rule))
        adj[a].append(b)
        adj[b].append(a)

# Keep only the main connected network, so nothing snaps to an isolated scrap of path.
seen, main = set(), []
for start in adj:
    if start in seen:
        continue
    group, stack = [], [start]
    seen.add(start)
    while stack:
        n = stack.pop()
        group.append(n)
        for m in adj[n]:
            if m not in seen:
                seen.add(m)
                stack.append(m)
    if len(group) > len(main):
        main = group
index = {n: i for i, n in enumerate(main)}

out = {
    "attribution": "Map data (c) OpenStreetMap contributors, ODbL",
    "nodes": [[round((nodes[n]["lon"] - LON0) * M_PER_LON, 1), round(-(nodes[n]["lat"] - LAT0) * M_PER_LAT, 1)] for n in main],
    "edges": [[index[a], index[b], round(d, 1), 1, r] for a, b, d, r in edges if a in index],
}
path = ROOT / "data" / "paths.json"
path.write_text(json.dumps(out, separators=(",", ":")))
print(f"nodes {len(out['nodes'])} of {len(adj)}  edges {len(out['edges'])}  size {path.stat().st_size / 1e6:.2f} MB")
