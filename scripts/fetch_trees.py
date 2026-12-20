"""Download the UC Davis Grounds tree inventory (public ArcGIS layer) for the map area into data/ucd_trees.json."""
import json, urllib.parse, urllib.request
from pathlib import Path

URL = "https://gis.ucdavis.edu/server/rest/services/Grounds_Tree_Database/FeatureServer/0/query"
BBOX = "-121.7700,38.5280,-121.7390,38.5470"
FIELDS = "OBJECTID,CommonName,Genus,Status,Height_ft,DBH_in,RemovalDate"

feats, offset = [], 0
while True:
    q = urllib.parse.urlencode({"where": "1=1", "geometry": BBOX, "geometryType": "esriGeometryEnvelope",
        "inSR": 4326, "spatialRel": "esriSpatialRelIntersects", "outFields": FIELDS, "outSR": 4326,
        "resultOffset": offset, "resultRecordCount": 4000, "orderByFields": "OBJECTID", "f": "json"})
    req = urllib.request.Request(f"{URL}?{q}", headers={"User-Agent": "aggie-map/0.1"})
    d = json.load(urllib.request.urlopen(req, timeout=120))
    batch = d.get("features", [])
    feats += batch
    print(f"{len(feats)} trees")
    if not batch or not d.get("exceededTransferLimit"):
        break
    offset += len(batch)
out = Path(__file__).resolve().parent.parent / "data" / "ucd_trees.json"
out.write_text(json.dumps([{**f["attributes"], "lon": f["geometry"]["x"], "lat": f["geometry"]["y"]} for f in feats if f.get("geometry")]))
print("saved", out)
