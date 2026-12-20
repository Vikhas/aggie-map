"""Download public-domain aerial imagery (USGS NAIP Plus, The National Map) for the map area into data/aerial.png.

The build uses it only to read each roof's real colour; the image itself is not shipped.
"""
import json, urllib.parse, urllib.request
from pathlib import Path

BBOX = (-121.7700, 38.5280, -121.7390, 38.5470)   # lon/lat, same as the OpenStreetMap download
W, H = 2700, 2000                                  # about 1 m per pixel
URL = "https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer/exportImage"
q = urllib.parse.urlencode({"bbox": ",".join(map(str, BBOX)), "bboxSR": 4326, "imageSR": 4326, "size": f"{W},{H}",
                            "format": "png", "bandIds": "0,1,2", "interpolation": "RSP_BilinearInterpolation", "f": "image"})
out = Path(__file__).resolve().parent.parent / "data"
req = urllib.request.Request(f"{URL}?{q}", headers={"User-Agent": "aggie-map/0.1"})
# The server may widen the box to fit the image shape, so ask for the extent it actually used.
info = json.load(urllib.request.urlopen(urllib.request.Request(f"{URL}?{q.replace('f=image', 'f=json')}", headers={"User-Agent": "aggie-map/0.1"}), timeout=300))
ext = info["extent"]
data = urllib.request.urlopen(urllib.request.Request(info["href"], headers={"User-Agent": "aggie-map/0.1"}), timeout=300).read()
assert data[:8] == b"\x89PNG\r\n\x1a\n", data[:200]
(out / "aerial.png").write_bytes(data)
(out / "aerial.json").write_text(json.dumps({"bbox": [ext["xmin"], ext["ymin"], ext["xmax"], ext["ymax"]], "width": W, "height": H}))
print(f"saved data/aerial.png ({len(data) / 1e6:.1f} MB)")
