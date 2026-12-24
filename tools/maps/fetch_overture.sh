#!/bin/sh
# Step 1b: Overture buildings / places / infrastructure / segments for each area (bbox = centre ± radius).
# Needs the overturemaps CLI: python3 -m venv .venv-ovt && .venv-ovt/bin/pip install overturemaps; OVT=.venv-ovt/bin/overturemaps
set -e
cd "$(dirname "$0")/../.."
OVT=${OVT:-overturemaps}
for id in ${@:-gulshan2 mirpur uttara}; do
  bbox=$(node -e "const a=require('./tools/maps/areas.json')['$id'];const dl=a.radius/110574,dn=a.radius/(111320*Math.cos(a.lat*Math.PI/180));console.log([a.lon-dn,a.lat-dl,a.lon+dn,a.lat+dl].map(v=>v.toFixed(6)).join(','))")
  dir=maps-src/$id/01-raw; mkdir -p "$dir"
  for t in building place infrastructure segment; do
    "$OVT" download --bbox="$bbox" -f geojson -t $t -o "$dir/overture-$t.geojson"
    gzip -9f "$dir/overture-$t.geojson"
  done
  echo "$id: $bbox done"
done
