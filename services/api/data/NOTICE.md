# Midtown hotel catalog

## Seoul expansion

`osm-seoul.json` contains 30 central-Seoul hotel locations retrieved on 2026-11-23 from https://overpass-api.de/api/interpreter, bounded by latitude 37.550–37.580 and longitude 126.970–127.010. Geography is assigned as Seoul, South Korea (KR). English names are used when supplied by OSM, otherwise the original name is retained. Each record preserves its source URL and retrieval timestamp. Rates, ratings, amenities, and inventory are unknown; no booking availability is implied. The ODbL attribution and center-coordinate caveats below apply. This file is separate from the fictional, bookable Seoul demo seed.

## California and New York expansion

`osm-california-new-york.json` adds 86 records retrieved on 2026-11-11 via the North America Overpass mirror at https://ovp.dresel.systems/api-na/interpreter:

| City | State | Records |
| --- | --- | ---: |
| San Francisco | California | 20 |
| Los Angeles | California | 20 |
| San Diego | California | 20 |
| Buffalo | New York | 18 |
| Albany | New York | 8 |

These are central-city samples using the explicit bounding boxes in `src/catalog-regions.ts`, not complete city or state inventories. City/state are assigned from those boxes. Elements whose returned center falls outside their box are excluded. The attribution, ODbL license, unknown-rate caveat, and source-coordinate limitations below apply to both files.

`osm-midtown.json` contains 60 hotel location records derived from OpenStreetMap via Overpass on 2026-11-10, within latitude 40.740–40.760 and longitude -74.000–-73.970 (Midtown Manhattan). This is a limited sample, not an exhaustive catalog. City/province/country were assigned from this bounding box; point coordinates for ways/relations are the provider's centers, not verified entrances.

© OpenStreetMap contributors. Database licensed under the Open Data Commons Open Database License (ODbL) 1.0:

- https://www.openstreetmap.org/copyright
- https://opendatacommons.org/licenses/odbl/1-0/

Each record retains its source element URL and retrieval time. Preserve this attribution and license information with redistribution. Rate, availability, image, amenity, and room-inventory information has not been supplied; null/empty fields mean unknown. Separate OSM elements can describe the same physical hotel.
