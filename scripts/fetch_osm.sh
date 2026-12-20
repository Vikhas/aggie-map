#!/usr/bin/env bash
# Download UC Davis map data from OpenStreetMap (via an Overpass mirror) into data/osm.json.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p data
QUERY='[out:json][timeout:120][bbox:38.5280,-121.7700,38.5470,-121.7390];
(way["building"];relation["building"];way["highway"];way["landuse"];way["leisure"];way["natural"];
relation["natural"="water"];way["waterway"];way["amenity"="parking"];node["natural"="tree"];node["amenity"];);
out body; >; out skel qt;'
for server in https://overpass-api.de https://maps.mail.ru/osm/tools/overpass https://overpass.kumi.systems; do
  echo "Trying $server"
  if curl -sf -m 200 -A "aggie-map/0.1" "$server/api/interpreter" --data-urlencode "data=$QUERY" -o data/osm.json.tmp \
     && python3 -c "import json,sys; json.load(open('data/osm.json.tmp'))" 2>/dev/null; then
    mv data/osm.json.tmp data/osm.json
    echo "Saved data/osm.json"
    exit 0
  fi
done
echo "All Overpass servers failed; try again in a few minutes." >&2
exit 1
