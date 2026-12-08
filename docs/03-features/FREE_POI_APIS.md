# Free APIs for OSM POI Overlays

Purpose: survey free APIs that can supply water consumables, amenities, landmarks, and outdoor points of interest for rendering as overlays on the app's OpenStreetMap base map.

---

## 1. Overpass API

- **Endpoint:** `https://overpass-api.de/api/interpreter`
- **Auth:** None required
- **Data:** Raw OpenStreetMap elements queried by tag/area/radius
- **Best for:** Precise tag filtering (e.g., `amenity=drinking_water`, `amenity=toilets`, `amenity=shelter`, `amenity=shower`, `amenity=water_point`)
- **Output:** JSON or XML
- **Usage notes:** Public instance is rate-limited; respect the usage policy and set a custom `User-Agent` or `Referer` header identifying the app.
- **Example query pattern:**
  ```text
  [out:json];
  node[amenity=drinking_water](around:1000,48.8566,2.3522);
  out body;
  ```

## 2. TrailSplits API

- **Base:** `https://trailsplits.com`
- **Auth:** None required
- **Data:** Outdoor POIs derived from OSM planet extracts (water sources, huts, shelters, parking, viewpoints, mountain passes, transit stops)
- **Formats:** Vector tile overlay (`.pbf`) and bbox JSON endpoint
- **Endpoints:**
  - `GET /tiles/v1/outdoor-pois/{z}/{x}/{y}.pbf`
  - `GET /pois/v1/bbox?min_lat=...&min_lon=...&max_lat=...&max_lon=...&kind=water,hut,shelter`
- **Usage notes:** Free for non-commercial/hobby/research use; include attribution for TrailSplits and OSM contributors.

## 3. OpenRouteService POI API (public endpoint)

- **Endpoint:** Public `openpoiservice` endpoint
- **Auth:** None required on public instance
- **Data:** Rich POI taxonomy derived from OSM with category IDs and filters
- **Relevant categories:**
  - `drinking_water`, `toilets`, `shelter`, `shower`, `water_point`
  - `fountain`, `bench`, ` picnic_site`, `viewpoint`
- **Output:** GeoJSON FeatureCollection
- **Usage notes:** Designed as a standalone POI service; not all category filters may be available on the public instance.

## 4. LatLng Places API

- **Base:** `https://api.latlng.work/v1`
- **Auth:** Free account required (500 requests/day, no credit card)
- **Data:** OSM-backed POI search with 80+ categories
- **Endpoints:**
  - `GET /places/nearby?lat=...&lon=...&radius=...&category=...`
  - `GET /places/search?q=...`
- **Usage notes:** Good for autosuggest/search-as-you-type UX; max radius 50 km, max 100 results.

## 5. Proximap

- **Package:** `proximap` (npm)
- **Auth:** None required
- **Data:** OSM amenities via Overpass + Nominatim geocoding + Valhalla routing
- **Features:** Nearby amenities ranked by distance or travel time, filters (accessibility, open-now, facets), gap detection, walkability score
- **Usage notes:** Zero-config CLI and library; useful if the project wants computed rankings and travel-time reachability rather than raw POI lists.

## 6. OSRM (keyless routing for the map join)

- **Base:** `https://routing.openstreetmap.de` — the FOSSGIS instances behind openstreetmap.org's own router.
- **Auth:** None. No key, no account, no registration.
- **Profiles:** `routed-foot`, `routed-bike`, `routed-car`. The join uses `routed-foot`, because a join is a walking line.
- **Endpoint used:** `GET /routed-foot/route/v1/driving/{lon},{lat};{lon},{lat}?overview=full&geometries=geojson&alternatives=false&steps=false`
- **Why it is here:** the join line follows ways the app has already downloaded (`js/local-path-snap.mjs`). When the Overpass mirrors are 502 — a whole network can be refused for hours — there is nothing to snap to and the line fell back to a straight chord (user report 2026-12-08). This covers that hole.
- **When it is called:** only after the local snap AND the corridor request failed for a leg. Never the first choice, so free local geometry always wins and the fallback costs a request only where it is the only answer.
- **Courtesy:** one leg per request (a five-stop join is four), one request in flight with a 700 ms gap, answered legs cached for the session, a failure backs off 15 s doubling to five minutes. It is a volunteer service: never batch stops into a burst.
- **Implementation:** `js/components/map-leaflet/overlays.mjs` (`osrmJoinPath`, `osrmLegPath`, `ensureJoinRoute`), drawn leg by leg by `_applyMissingRoutingKey` in `src/panels/MapPanel.mjs`.
- **Offline reuse:** every answered leg is persisted as an Overpass-shaped way under one `osrm:legs` record in the local path store (`js/local-path-store.mjs`), so a later session — offline included — routes over it with no request. The host is in `CONNECT_HOSTS` (`server/security-baseline.js`); the service worker does not cache it (cross-origin, non-tile → `network-only`), so no `CACHE_VERSION` bump is involved.
- **Attribution:** OSM contributors (ODbL), as with every service above.

---

## Recommended approach for Trip Dialer

If the goal is to render water and amenity overlays on the map without adding vendor lock-in:

1. **Primary:** Use **Overpass API** for tag-precise queries. It requires no key and maps exactly to OSM's tagging schema.
2. **Alternative:** Use **TrailSplits** if pre-filtered outdoor POI vector tiles or a simpler bbox JSON endpoint is preferred.
3. **Avoid hardcoding** a commercial provider for data that is openly available; prefer sources that align with the project's existing OSM base map and ODbL attribution requirements.

## Attribution requirements

All of the above are derived from OpenStreetMap data. When displaying overlays, attribute OSM contributors as required by the ODbL. Some services additionally request attribution to the service itself (e.g., TrailSplits).
