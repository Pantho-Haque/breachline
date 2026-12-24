# Sources: gulshan2

Fetched 2026-11-24 by `tools/maps/fetch.mjs` and `tools/maps/fetch_overture.sh` (centre and radius in `tools/maps/areas.json`).

| File | Source | Licence |
|---|---|---|
| `osm.json.gz` | OpenStreetMap, main API `/api/0.6/map` in 3×3 tiles (Overpass was down) | ODbL 1.0, © OpenStreetMap contributors |
| `overture-building.geojson.gz` | Overture Maps buildings (OSM + Microsoft ML + Google Open Buildings footprints) | ODbL 1.0 |
| `overture-place.geojson.gz` | Overture Maps places (shop / office / mosque points, used to guess building use) | CDLA Permissive 2.0 |
| `overture-segment.geojson.gz`, `overture-infrastructure.geojson.gz` | Overture Maps transportation / infrastructure | ODbL 1.0 |

Not used: GlobalBuildingAtlas heights (not fetched yet; heights fall back to OSM levels, then the area default ± 1 floor);
satellite imagery (licence forbids storing it).
